import { Client } from 'pg';
import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const directory = new URL('./db/migrations/', import.meta.url);
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('Missing build secret DATABASE_URL');
  process.exit(1);
}
const client = new Client({ connectionString, connectionTimeoutMillis: 15000 });
let connected = false;
try {
  const files = (await readdir(directory)).filter(f => f.endsWith('.sql')).sort();
  if (!files.length || files.some(f => !/^\d{3}_[a-z0-9_]+\.sql$/.test(f))) throw new Error('Invalid migration filenames');
  if (new Set(files.map(f => f.slice(0,3))).size !== files.length) throw new Error('Duplicate migration numbers');
  await client.connect(); connected = true;
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL lock_timeout = '30s'");
    await client.query("SET LOCAL statement_timeout = '120s'");
    await client.query('SELECT pg_advisory_xact_lock(183726491, 12032026)');
    await client.query(`CREATE TABLE IF NOT EXISTS public.schema_migrations (
      version TEXT PRIMARY KEY, checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    const { rows } = await client.query('SELECT version, checksum FROM public.schema_migrations ORDER BY version');
    const applied = new Map(rows.map(r => [r.version,r.checksum]));
    for (const version of applied.keys()) if (!files.includes(version)) throw new Error('Missing applied migration: '+version);
    const latest = rows.at(-1)?.version;
    for (const file of files) {
      const sql = await readFile(new URL(file,directory),'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      if (applied.has(file)) {
        if (applied.get(file)!==checksum) throw new Error('Applied migration modified: '+file);
        console.log('SKIP '+file); continue;
      }
      if (latest && file < latest) throw new Error('Out-of-order migration: '+file);
      await client.query(sql);
      await client.query('INSERT INTO public.schema_migrations(version,checksum) VALUES ($1,$2)',[file,checksum]);
      console.log('APPLY '+file);
    }
    await client.query('COMMIT');
    console.log('Database migrations committed successfully.');
  } catch(error) {
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  }
} catch(error) {
  // Avoid logging credentials or data from database errors.
  console.error('Migration failed:', error.code || (error.message.startsWith('Missing applied migration:')||error.message.startsWith('Applied migration modified:')||error.message.startsWith('Out-of-order migration:')||error.message.startsWith('Invalid migration')||error.message.startsWith('Duplicate migration')?error.message:'Check database connection, privileges and migration SQL'));
  process.exitCode = 1;
} finally {
  if (connected) await client.end();
}
