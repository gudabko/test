import { neon } from '@neondatabase/serverless';
const roles=Object.freeze({
 PUBLIC:['PUBLIC_DATABASE_URL','demoweb_public'],
 CONTACT:['CONTACT_DATABASE_URL','demoweb_contact'],
 REGISTRATION:['REGISTRATION_DATABASE_URL','demoweb_registration'],
 ADMIN:['ADMIN_DATABASE_URL','demoweb_admin'],
 AUDIT:['AUDIT_DATABASE_URL','demoweb_audit']
});
export function database(env,purpose){
 const [secret,role]=roles[purpose]||[];
 const value=secret&&env[secret];
 if(typeof value!=='string'||!value.trim())throw new Error('Missing scoped database connection');
 let url;
 try{url=new URL(value);}catch{throw new Error('Invalid scoped database connection');}
 if(!['postgres:','postgresql:'].includes(url.protocol)||decodeURIComponent(url.username)!==role||!url.password||!url.hostname)throw new Error('Incorrect scoped database role');
 return neon(value);
}
