import { createRemoteJWKSet, jwtVerify } from 'jose';

let cachedIssuer, cachedKeys;
export async function accessIdentity(request, env) {
 const issuer=String(env.ACCESS_TEAM_DOMAIN||'').trim().replace(/\/$/,'');
 const audience=String(env.ACCESS_AUD||'').trim();
 const csrfSecret=env.ADMIN_CSRF_SECRET;
 if(!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)||!audience||typeof csrfSecret!=='string'||csrfSecret.trim().length<32)return {status:503};
 if(new URL(request.url).origin!=='https://demoweb.demokodika.party')return {status:403,reason:'Administrácia je dostupná iba na hlavnej doméne.'};
 const token=request.headers.get('Cf-Access-Jwt-Assertion');
 if(!token||token.length>16384){console.warn('Access denied: JWT assertion missing or oversized');return {status:401,reason:'Chýba platná hlavička Cf-Access-Jwt-Assertion. Skontrolujte ochranu /admin aj /admin/* v Access aplikácii.'};}
 try {
  if(cachedIssuer!==issuer||!cachedKeys){cachedKeys=createRemoteJWKSet(new URL(issuer+'/cdn-cgi/access/certs'));cachedIssuer=issuer;}
  const {payload}=await jwtVerify(token,cachedKeys,{issuer,audience,algorithms:['RS256'],requiredClaims:['exp','iat','sub','email']});
  if(payload.type!=='app'||typeof payload.sub!=='string'||!payload.sub||typeof payload.email!=='string'||!payload.email.includes('@')||payload.email.length>254)return {status:403,reason:'Token neobsahuje požadovanú identitu používateľa.'};
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',enc.encode(csrfSecret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes=await crypto.subtle.sign('HMAC',key,enc.encode(JSON.stringify(['admin-csrf-user-v1',issuer,audience,payload.sub,payload.email])));
  const csrfKey=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  return {status:200,email:payload.email,csrfKey};
 }catch(error){const code=error?.code||'UNKNOWN';const claim=error?.claim;console.warn('Access JWT verification failed',{code,claim:typeof claim==='string'?claim:undefined});const reason=claim==='aud'?'Nesúhlasí ACCESS_AUD s Access aplikáciou.':claim==='iss'?'Nesúhlasí ACCESS_TEAM_DOMAIN s vydavateľom tokenu.':code==='ERR_JWT_EXPIRED'?'Platnosť prihlásenia vypršala.':code==='ERR_JWKS_NO_MATCHING_KEY'||code==='ERR_JWKS_TIMEOUT'?'Verejný podpisový kľúč Access sa nepodarilo získať.':'Overenie Access JWT zlyhalo ('+String(code).replace(/[^A-Z0-9_]/g,'').slice(0,80)+').';return {status:401,reason};}
}
