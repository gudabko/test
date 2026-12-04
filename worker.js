import { neon } from '@neondatabase/serverless';
import { handleAdmin } from './admin.js';
import { handleCourses } from './courses.js';
import { galleryPublic } from './gallery.js';
import { documentDownload } from './documents.js';
import { sitemap } from './seo.js';

export default {
 async fetch(request, env) {
 const requestPath=new URL(request.url).pathname;
 if(requestPath==='/sitemap.xml')return sitemap(request,env);
 if(requestPath==='/documents'||requestPath.startsWith('/documents/'))return documentDownload(request,env);
 if(requestPath==='/api/gallery'||requestPath.startsWith('/media/gallery/'))return galleryPublic(request,env);
 if(requestPath==='/admin'||requestPath.startsWith('/admin/')) return handleAdmin(request,env);
 if(requestPath==='/kurzy'||requestPath.startsWith('/kurzy/')||requestPath==='/api/courses'||requestPath.startsWith('/api/courses/')||requestPath==='/api/registrations'){
 const response=await handleCourses(request,env);
 if(requestPath==='/api/courses'&&request.headers.get('Origin')==='https://gudabko.github.io'){
 const headers=new Headers(response.headers);headers.set('Access-Control-Allow-Origin','https://gudabko.github.io');headers.set('Vary','Origin');return new Response(response.body,{status:response.status,headers});
 }
 return response;
 }
 const origin=request.headers.get('Origin');
 const allowed=['https://demoweb.demokodika.party','https://gudabko.github.io','https://test.igor-gudaba.workers.dev'];
 const cors={'Vary':'Origin','Access-Control-Allow-Methods':'POST, GET, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Cache-Control':'no-store'};
 if(allowed.includes(origin)) cors['Access-Control-Allow-Origin']=origin;
 const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,'Content-Type':'application/json'}});
 if(origin && !allowed.includes(origin)) return json({error:'Forbidden'},403);
 const path=new URL(request.url).pathname;
 if(path!='/api/contact') return env.ASSETS ? env.ASSETS.fetch(request) : json({error:'Not found'},404);
 if(request.method==='OPTIONS') return new Response(null,{status:204,headers:cors});
 if(request.method==='GET') return json({siteKey:env.TURNSTILE_SITE_KEY||''});
 if(request.method!=='POST') return json({error:'Method not allowed'},405);
 if(!env.TURNSTILE_SECRET_KEY||!env.TURNSTILE_SITE_KEY||!(env.DATABASE_URL_POOLED||env.DATABASE_URL)) return json({error:'Form not configured'},503);
 try {
 const raw=await request.text(); if(raw.length>16000) return json({error:'Too large'},413);
 const data=JSON.parse(raw);
 const {email,subject,message,token}=data;
 const legacy=typeof data.name==='string'?data.name.trim().replace(/\s+/g,' '):'';
 const oldClient=data.first_name===undefined&&data.last_name===undefined&&legacy.length>0;
 const firstName=oldClient?legacy.split(' ')[0]:data.first_name;
 const lastName=oldClient?legacy.split(' ').slice(1).join(' '):data.last_name;
 if(![firstName,email,subject,message,token].every(v=>typeof v==='string'&&v.trim())||typeof lastName!=='string'||(!oldClient&&!lastName.trim())||firstName.length>100||lastName.length>150||email.length>254||subject.length>150||message.length>5000||token.length>2048||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||/[\r\n]/.test(subject)) return json({error:'Invalid fields'},400);
 const name=[firstName.trim(),lastName.trim()].filter(Boolean).join(' ');
 const verify=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET_KEY,response:token,remoteip:request.headers.get('CF-Connecting-IP')||''})});
 const check=await verify.json();
 if(!check.success||!['demoweb.demokodika.party','gudabko.github.io','test.igor-gudaba.workers.dev'].includes(check.hostname)||check.action!=='contact') return json({error:'Verification failed'},403);
 const id=crypto.randomUUID();
 let sql;
 try {
 sql=neon(env.DATABASE_URL_POOLED||env.DATABASE_URL);
 await sql.query('INSERT INTO public.contact_submissions (id,name,first_name,last_name,email,subject,message) VALUES ($1,$2,$3,$4,$5,$6,$7)',[id,name,firstName.trim(),lastName.trim()||null,email.trim(),subject.trim(),message.trim()]);
 } catch(error) {
 console.error('Neon insert failed',{code:error.code||'unknown'});
 return json({error:'Database save failed'},503);
 }
 let emailStatus='failed', resendId=null, emailError='Email configuration missing';
 if(env.RESEND_API_KEY&&env.CONTACT_TO){
 try {
 const result=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:env.CONTACT_FROM||'Web <kontakt@demoweb.demokodika.party>',to:[env.CONTACT_TO],reply_to:email.trim(),subject:'Web: '+subject.trim(),text:'Krstné meno: '+firstName.trim()+'\nPriezvisko: '+lastName.trim()+'\nE-mail: '+email+'\n\n'+message})});
 const detail=await result.json().catch(()=>({}));
 if(result.ok){emailStatus='accepted';resendId=typeof detail.id==='string'?detail.id:null;emailError=null;}
 else {emailError='Resend HTTP '+result.status;console.error('Resend rejected email',{status:result.status});}
 }catch{emailError='Resend request failed';}
 }
 try{await sql.query('UPDATE public.contact_submissions SET email_status=$1,resend_id=$2,email_error=$3 WHERE id=$4',[emailStatus,resendId,emailError,id]);}
 catch(error){console.error('Neon status update failed',{code:error.code||'unknown'});}
 return json({ok:true,saved:true,emailSent:emailStatus==='accepted'});
 } catch {return json({error:'Request failed'},400);}
 }
};