import { neon } from '@neondatabase/serverless';
export const db=env=>neon(env.DATABASE_URL_POOLED||env.DATABASE_URL);
export const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const fmtDate=v=>new Intl.DateTimeFormat('sk-SK',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Bratislava'}).format(new Date(v));
const e=escapeHtml;
const publicFields='id,title,slug,description,image_url,location,starts_at,ends_at,registration_deadline,price,capacity,free_places';
const current="status='active' AND ends_at>=now()";
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const styles='*{box-sizing:border-box}body{margin:0;color:#17243a;font:16px/1.6 system-ui,sans-serif;background:#f4f7fc}main{max-width:1100px;margin:auto;padding:35px 20px}a{color:#155eef}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:20px}.card,form{background:white;border:1px solid #dfe5ed;border-radius:12px;padding:24px}.card img{width:100%;height:180px;object-fit:cover;border-radius:8px}h1,h2,h3{line-height:1.2}.btn,button{display:inline-block;background:#155eef;color:white;border:0;border-radius:8px;padding:12px 20px;font:inherit;text-decoration:none;cursor:pointer}button:disabled{opacity:.5;cursor:not-allowed}form{max-width:720px;display:grid;gap:14px}label{display:grid;gap:5px;font-weight:600}input,textarea{width:100%;font:inherit;padding:10px;border:1px solid #aebbd0;border-radius:6px}input[type=checkbox]{width:auto}.muted{color:#52647a}.description{white-space:pre-wrap;overflow-wrap:anywhere}';
const html=(title,body,status=200)=>new Response('<!doctype html><html lang="sk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+e(title)+' | Studio</title><style>'+styles+'</style></head><body><main><a href="/">← Úvodná stránka</a>'+body+'</main></body></html>',{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','Content-Security-Policy':"default-src 'none'; script-src 'self' https://challenges.cloudflare.com; style-src 'unsafe-inline'; img-src https:; frame-src https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"}});
export function safeImage(v){try{const u=new URL(v);return u.protocol==='https:'?u.href:'';}catch{return '';}}
export function courseCard(c){const image=safeImage(c.image_url);const open=Number(c.free_places)>0&&new Date(c.starts_at)>new Date()&&new Date(c.registration_deadline)>=new Date();return '<article class="card">'+(image?'<img loading="lazy" src="'+e(image)+'" alt="">':'')+'<h3>'+e(c.title)+'</h3><p class="description">'+e(c.description.slice(0,240))+'</p><p>'+e(fmtDate(c.starts_at))+' · '+e(c.location)+'</p><p><strong>'+e(Number(c.price).toFixed(2))+' €</strong> · Voľné miesta: '+e(c.free_places)+' / '+e(c.capacity)+'</p>'+(open?'<a class="btn" href="/kurzy/'+e(c.slug)+'">Prihlásiť sa</a>':'<strong>'+ (Number(c.free_places)===0?'Obsadené':'Prihlasovanie ukončené')+'</strong>')+'</article>';}
export async function handleCourses(request,env){
 const url=new URL(request.url),path=url.pathname,sql=db(env);
 try{
 if(path==='/api/registrations'){
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 if(request.headers.get('Origin')!==url.origin)return json({error:'Forbidden'},403);
 if(!env.TURNSTILE_SECRET_KEY)return json({error:'Registrácia nie je dostupná.'},503);
 const raw=await request.text();if(raw.length>16000)return json({error:'Príliš veľká požiadavka.'},413);
 let d;try{d=JSON.parse(raw);}catch{return json({error:'Neplatné údaje.'},400);}
 const limits={first_name:100,last_name:150,email:254,phone:60,note:2000,course_id:36,token:2048};
 for(const [k,n] of Object.entries(limits)){if(typeof d?.[k]!=='string'||d[k].length>n|| (k!=='note'&&!d[k].trim()))return json({error:'Skontrolujte povinné polia.'},400);}
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())||!uuid(d.course_id)||d.consent!==true)return json({error:'Skontrolujte údaje a potvrďte oboznámenie.'},400);
 const v=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET_KEY,response:d.token})});
 const check=await v.json();
 if(!check.success||check.hostname!==url.hostname||check.action!=='registration')return json({error:'Overenie zlyhalo. Skúste znova.'},403);
 const id=crypto.randomUUID();
 const [r]=await sql.query('SELECT public.register_course($1,$2,$3,$4,$5,$6,$7) AS result',[id,d.course_id,d.first_name.trim(),d.last_name.trim(),d.email.trim(),d.phone.trim(),d.note.trim()]);
 if(r.result!=='ok')return json({error:({closed:'Prihlasovanie je ukončené.',duplicate:'Tento e-mail už je prihlásený.',full:'Kurz je obsadený.'})[r.result]||'Registrácia zlyhala.'},409);
 let accepted=false, resendId=null,error='Chýba konfigurácia e-mailu';
 try{
 const [c]=await sql.query('SELECT title,starts_at,location,price FROM public.courses WHERE id=$1',[d.course_id]);
 if(env.RESEND_API_KEY){
 const res=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'course/'+id},body:JSON.stringify({from:env.CONTACT_FROM||'Web <kontakt@demoweb.demokodika.party>',to:[d.email.trim()],subject:'Potvrdenie prihlásenia – '+c.title,text:'Dobrý deň, '+d.first_name.trim()+',\n\nVaše miesto je rezervované.\nKurz: '+c.title+'\nTermín: '+fmtDate(c.starts_at)+'\nMiesto: '+c.location+'\nCena: '+c.price+' EUR\nČíslo registrácie: '+id+'\n\nTím Studio'})});
 const result=await res.json().catch(()=>({}));accepted=res.ok;resendId=accepted?result.id||null:null;error=accepted?null:'Resend HTTP '+res.status;
 }
 if(env.RESEND_API_KEY&&env.CONTACT_TO){try{await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'course-admin/'+id},body:JSON.stringify({from:env.CONTACT_FROM||'Web <kontakt@demoweb.demokodika.party>',to:[env.CONTACT_TO],subject:'Nová prihláška – '+c.title,text:'Nová prihláška: '+id+'\nPrehľad: https://demoweb.demokodika.party/admin/registrations'})});}catch{}}
 }catch{error='E-mailová požiadavka zlyhala';}
 try{await sql.query('UPDATE public.course_registrations SET confirmation_email_status=$1,resend_id=$2,email_error=$3 WHERE id=$4',[accepted?'accepted':'failed',resendId,error,id]);}catch(err){console.error('Registration email status update failed',err.code);}
 return json({ok:true,id,emailSent:accepted},201);
 }
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 if(path==='/api/courses'){const rows=await sql.query('SELECT '+publicFields+' FROM public.course_availability WHERE '+current+' ORDER BY starts_at,id LIMIT 100');return json({courses:rows});}
 if(path==='/kurzy'||path==='/kurzy/'){const rows=await sql.query('SELECT '+publicFields+' FROM public.course_availability WHERE '+current+' ORDER BY starts_at,id');return html('Aktuálne kurzy','<h1>Aktuálne kurzy</h1><div class="cards">'+(rows.map(courseCard).join('')||'<p>Momentálne nemáme aktuálne kurzy.</p>')+'</div>');}
 const match=/^\/(?:kurzy|api\/courses)\/([a-z0-9-]+)\/?$/.exec(path);
 if(!match)return json({error:'Not found'},404);
 const [c]=await sql.query('SELECT '+publicFields+' FROM public.course_availability WHERE '+current+' AND slug=$1',[match[1]]);
 if(!c)return html('Kurz nenájdený','<h1>Kurz nie je dostupný.</h1><a href="/kurzy">Všetky kurzy</a>',404);
 if(path.startsWith('/api/'))return json({course:c});
 const open=Number(c.free_places)>0&&new Date(c.starts_at)>new Date()&&new Date(c.registration_deadline)>=new Date();
 const image=safeImage(c.image_url);
 return html(c.title,'<p><a href="/kurzy">Všetky kurzy</a></p><h1>'+e(c.title)+'</h1>'+(image?'<img style="max-width:100%;max-height:360px" src="'+e(image)+'" alt="">':'')+'<p class="description">'+e(c.description)+'</p><p>Termín: '+e(fmtDate(c.starts_at))+' – '+e(fmtDate(c.ends_at))+'</p><p>Miesto: '+e(c.location)+' · Cena: '+e(c.price)+' € · Voľné miesta: '+e(c.free_places)+'</p>'+(open&&env.TURNSTILE_SITE_KEY?'<h2>Prihláška</h2><form id="registration" data-course="'+e(c.id)+'" data-sitekey="'+e(env.TURNSTILE_SITE_KEY)+'"><label>Krstné meno<input name="first_name" autocomplete="given-name" required maxlength="100"></label><label>Priezvisko<input name="last_name" autocomplete="family-name" required maxlength="150"></label><label>E-mail<input name="email" type="email" autocomplete="email" required maxlength="254"></label><label>Telefón<input name="phone" type="tel" autocomplete="tel" required maxlength="60"></label><label>Poznámka<textarea name="note" maxlength="2000" rows="3"></textarea></label><p class="muted">Údaje spracúvame na účely registrácie, organizácie kurzu a zaslania potvrdenia. Ukladajú sa do databázy Neon, e-mail posiela Resend.</p><label><span><input type="checkbox" name="consent" required> Oboznámil som sa s informáciami o spracovaní údajov.</span></label><div id="captcha"></div><button disabled>Prihlásiť sa na kurz</button><p id="result" role="status" aria-live="polite"></p></form><script src="/registration.js" defer></script>':'<p>Prihlasovanie nie je momentálne dostupné.</p>'));
 }catch(err){console.error('Courses request failed',err.code||'unknown');return json({error:'Služba je dočasne nedostupná.'},503);}
}
export const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
