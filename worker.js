export default {
 async fetch(request, env) {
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
 if(!env.RESEND_API_KEY||!env.CONTACT_TO||!env.TURNSTILE_SECRET_KEY||!env.TURNSTILE_SITE_KEY) return json({error:'Form not configured'},503);
 try {
 const raw=await request.text(); if(raw.length>16000) return json({error:'Too large'},413);
 const data=JSON.parse(raw);
 const {name,email,subject,message,token}=data;
 if(![name,email,subject,message,token].every(v=>typeof v==='string'&&v.trim())||name.length>100||email.length>254||subject.length>150||message.length>5000||token.length>2048||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||/[\r\n]/.test(subject)) return json({error:'Invalid fields'},400);
 const verify=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET_KEY,response:token,remoteip:request.headers.get('CF-Connecting-IP')||''})});
 const check=await verify.json();
 if(!check.success||!['demoweb.demokodika.party','gudabko.github.io','test.igor-gudaba.workers.dev'].includes(check.hostname)||check.action!=='contact') return json({error:'Verification failed'},403);
 const result=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:env.CONTACT_FROM||'Web <kontakt@demoweb.demokodika.party>',to:[env.CONTACT_TO],reply_to:email,subject:'Web: '+subject,text:'Meno: '+name+'\nE-mail: '+email+'\n\n'+message})});
 if(!result.ok) {
 const detail=await result.json().catch(()=>({}));
 const code=typeof detail.name==='string'&&/^[a-z0-9_]{1,80}$/.test(detail.name)?detail.name:'unknown_error';
 console.error('Resend rejected email',{status:result.status,code,message:typeof detail.message==='string'?detail.message.slice(0,500):''});
 return json({error:'Email delivery failed (Resend HTTP '+result.status+', '+code+')'},502);
 }
 return json({ok:true});
 } catch {return json({error:'Request failed'},400);}
 }
};