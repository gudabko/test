import {neon} from '@neondatabase/serverless';
const actions={
 'POST /admin/courses/save':['course.save','Uloženie kurzu'],
 'POST /admin/courses/delete':['course.delete','Odstránenie alebo archivácia kurzu'],
 'POST /admin/registrations/cancel':['registration.cancel','Zrušenie prihlášky'],
 'GET /admin/registrations.csv':['registration.export','Export prihlášok CSV'],
 'POST /admin/gallery/upload':['gallery.upload','Nahratie fotografie'],
 'POST /admin/gallery/delete':['gallery.delete','Odstránenie fotografie'],
 'POST /admin/documents/upload':['document.upload','Nahratie PDF'],
 'POST /admin/documents/delete':['document.delete','Odstránenie PDF'],
 'POST /admin/documents/share':['document.share','Vytvorenie odkazu PDF'],
 'GET /admin/documents/download':['document.download','Stiahnutie PDF'],
 'POST /admin/contacts/summary':['contacts.summary','Zhrnutie správ cez AI']
};
const labels=Object.fromEntries(Object.values(actions));
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const db=env=>neon(env.AUDIT_DATABASE_URL||env.DATABASE_URL_POOLED||env.DATABASE_URL);
export async function audited(request,env,identity,reply,run){
 const path=new URL(request.url).pathname.replace(/\/$/,'');
 const action=actions[request.method+' '+path]?.[0];
 if(!action)return run(identity);
 const requestId=crypto.randomUUID();
 let objectId=null,sql;
 const context={...identity,auditTarget:value=>{if(typeof value==='string'&&/^[a-z0-9-]{36}$/i.test(value))objectId=value;}};
 const write=(phase,status)=>sql.query('INSERT INTO public.admin_audit_log(request_id,actor_email,action,phase,object_id,http_status) VALUES ($1,$2,$3,$4,$5,$6)',[requestId,identity.email,action,phase,objectId,status]);
 try{sql=db(env);await write('started',null);}catch{console.error('Audit start failed',{action,requestId});return reply('Auditný log je nedostupný. Operácia nebola spustená.',503);}
 let response;
 try{response=await run(context);}catch{response=reply('Operácia zlyhala.',503);}
 try{await write('finished',response.status);}catch{console.error('Audit completion failed',{action,requestId,status:response.status});}
 return response;
}
export async function auditHistory(request,env,reply,layout){
 if(request.method!=='GET')return reply('Method not allowed',405,{'Allow':'GET'});
 const url=new URL(request.url),action=url.searchParams.get('action')||'',cursor=url.searchParams.get('before')||'';
 if(action&&!Object.hasOwn(labels,action))return reply('Neplatný filter.',400);
 if(cursor&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(cursor))return reply('Neplatná strana.',400);
 try{
 const sql=db(env);
 const rows=await sql.query("SELECT s.id,s.created_at,s.actor_email,s.action,f.object_id,f.http_status FROM public.admin_audit_log s LEFT JOIN public.admin_audit_log f ON f.request_id=s.request_id AND f.phase='finished' WHERE s.phase='started' AND ($1='' OR s.action=$1) AND ($2::uuid IS NULL OR (s.created_at,s.id)<(SELECT created_at,id FROM public.admin_audit_log WHERE id=$2::uuid)) ORDER BY s.created_at DESC,s.id DESC LIMIT 51",[action,cursor||null]);
 const date=v=>new Intl.DateTimeFormat('sk-SK',{dateStyle:'short',timeStyle:'medium',timeZone:'Europe/Bratislava'}).format(new Date(v));
 const options=Object.entries(labels).map(([k,v])=>'<option value="'+e(k)+'" '+(k===action?'selected':'')+'>'+e(v)+'</option>').join('');
 const body=rows.slice(0,50).map(r=>'<tr><td class="date">'+e(date(r.created_at))+'</td><td>'+e(r.actor_email)+'</td><td>'+e(labels[r.action]||r.action)+'</td><td>'+e(r.object_id||'—')+'</td><td>'+e(r.http_status===null?'Neukončené / výsledok nezaznamenaný':r.http_status<400?'HTTP '+r.http_status+' – odpoveď bez chyby':'HTTP '+r.http_status+' – zamietnuté alebo chyba')+'</td></tr>').join('');
 const next=rows.length>50?'<a href="?'+e(new URLSearchParams({action,before:rows[49].id}).toString())+'">Staršie operácie →</a>':'';
 return reply(layout('História operácií','<p>Audit administrácie · čas Europe/Bratislava · iba na čítanie. HTTP stav vyjadruje výsledok požiadavky, nie potvrdenie každej zmeny údajov.</p><form method="get" action="/admin/audit"><label>Operácia<select name="action"><option value="">Všetky operácie</option>'+options+'</select></label><button>Filtrovať</button></form><div class="panel"><table><thead><tr><th>Čas</th><th>Administrátor</th><th>Operácia</th><th>ID objektu</th><th>Výsledok</th></tr></thead><tbody>'+body+'</tbody></table>'+(body?'':'<p class="empty">Žiadne záznamy.</p>')+'</div><nav class="pager"><a href="?'+e(new URLSearchParams({action}).toString())+'">Najnovšie</a>'+next+'</nav>','/admin/audit'));
 }catch{console.error('Audit history query failed');return reply('História operácií je dočasne nedostupná.',503);}
}
