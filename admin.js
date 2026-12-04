import { neon } from '@neondatabase/serverless';
import { courseAdmin } from './course-admin.js';
import { galleryAdmin } from './gallery.js';
import { documentAdmin } from './documents.js';

const headers = {
 'Content-Type':'text/html; charset=utf-8',
 'Cache-Control':'private, no-store, max-age=0',
 'CDN-Cache-Control':'no-store',
 'Vary':'Authorization',
 'X-Content-Type-Options':'nosniff',
 'X-Frame-Options':'DENY',
 'Referrer-Policy':'same-origin',
 'X-Robots-Tag':'noindex, nofollow, noarchive',
 'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
};
const reply=(body,status=200,extra={})=>new Response(body,{status,headers:{...headers,...extra}});
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function equal(a,b){
 const encode=new TextEncoder();
 const [x,y]=await Promise.all([crypto.subtle.digest('SHA-256',encode.encode(a)),crypto.subtle.digest('SHA-256',encode.encode(b))]);
 return crypto.subtle.timingSafeEqual(x,y);
}
async function authorized(request,password){
 const auth=request.headers.get('Authorization')||'';
 const match=/^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(auth);
 if(!match||match[1].length>4096)return false;
 try{
 const decoded=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(match[1]),c=>c.charCodeAt(0)));
 const i=decoded.indexOf(':');
 if(i<0)return false;
 return await equal(decoded,'admin:'+password);
 }catch{return false;}
}
const css=`
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,sans-serif;background:#f4f6fa;color:#17243a}aside{width:240px;background:#17243a;color:white;padding:28px 18px;position:fixed;inset:0 auto 0 0}aside h2{margin:0 10px 24px;font-size:21px}aside a{display:block;color:white;text-decoration:none;padding:12px;border-radius:8px;background:#294262}main{margin-left:240px;padding:36px;max-width:1800px}h1{font-size:30px;margin:0 0 6px}p{color:#52647a}.meta{margin:0 0 24px}.panel{background:white;border:1px solid #dfe5ed;border-radius:12px;overflow:auto}table{border-collapse:collapse;width:100%;min-width:850px}th,td{text-align:left;padding:14px;vertical-align:top;border-bottom:1px solid #e6ebf2}th{background:#edf2f8;font-size:13px;white-space:nowrap}td{overflow-wrap:anywhere;max-width:420px}.message{white-space:pre-wrap;min-width:220px}.date{white-space:nowrap}.status{display:inline-block;border-radius:6px;padding:4px 8px;background:#eef2f6;font-size:12px}.accepted{color:#17643b;background:#e6f4eb}.failed{color:#9e2626;background:#fbe9e9}.pager{display:flex;gap:12px;align-items:center;margin-top:20px;flex-wrap:wrap}.pager a{background:white;border:1px solid #cbd5e1;border-radius:6px;padding:8px 14px;text-decoration:none;color:#155eef}.empty{padding:24px}.sub{font-size:12px;color:#52647a;margin-top:6px}@media(max-width:750px){aside{position:static;width:auto;padding:16px}aside h2{margin:0 0 12px}main{margin:0;padding:20px}h1{font-size:25px}}
`;
function layout(title,body,path){
 const links=[['/admin/contacts','Kontaktné správy'],['/admin/courses','Kurzy'],['/admin/registrations','Prihlášky'],['/admin/gallery','Galéria'],['/admin/documents','Dokumenty']];
 return '<!doctype html><html lang="sk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+esc(title)+' | Administrácia</title><style>'+css+'aside a{background:transparent}aside a[aria-current]{background:#294262}form{display:grid;gap:14px;max-width:760px;background:white;padding:20px;border-radius:10px}label{display:grid;gap:5px;font-weight:600}input,textarea,select{width:100%;padding:10px;font:inherit;border:1px solid #aebbd0;border-radius:6px}button,.btn{background:#155eef;color:white;border:0;border-radius:7px;padding:10px 18px;font:inherit;text-decoration:none;cursor:pointer;width:max-content}</style></head><body><aside><h2>Administrácia</h2><nav>'+links.map(([href,label])=>'<a href="'+href+'" '+(path.startsWith(href)?'aria-current="page"':'')+'>'+label+'</a>').join('')+'</nav></aside><main><h1>'+esc(title)+'</h1>'+body+'</main></body></html>';
}
function page(rows,pageNumber,hasNext){
 const date=value=>{try{return new Intl.DateTimeFormat('sk-SK',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Bratislava'}).format(new Date(value));}catch{return '—';}};
 const statuses={accepted:'Prijaté Resend',failed:'E-mail zlyhal',pending:'Čaká'};
 const body=rows.map(r=>'<tr><td class="date">'+esc(date(r.created_at))+'</td><td>'+esc(r.first_name)+'</td><td>'+esc(r.last_name||'—')+'</td><td>'+esc(r.email)+'</td><td>'+esc(r.subject)+'</td><td class="message">'+esc(r.message)+'</td><td><span class="status '+(r.email_status==='accepted'?'accepted':r.email_status==='failed'?'failed':'')+'">'+esc(statuses[r.email_status]||'Neznámy')+'</span>'+(r.email_error?'<div class="sub">'+esc(r.email_error)+'</div>':'')+'</td></tr>').join('');
 const table=rows.length?'<table><thead><tr><th>Dátum a čas</th><th>Krstné meno</th><th>Priezvisko</th><th>E-mail</th><th>Predmet</th><th>Správa</th><th>Stav e-mailu</th></tr></thead><tbody>'+body+'</tbody></table>':'<div class="empty">Žiadne správy na tejto strane.</div>';
 return '<!doctype html><html lang="sk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Kontaktné správy | Administrácia</title><style>'+css+'</style></head><body><aside><h2>Administrácia</h2><nav aria-label="Administrácia"><a href="/admin/contacts" aria-current="page">Kontaktné správy</a><a href="/admin/courses">Kurzy</a><a href="/admin/registrations">Prihlášky</a><a href="/admin/gallery">Galéria</a><a href="/admin/documents">Dokumenty</a></nav></aside><main><h1>Kontaktné správy</h1><p class="meta">Prijaté odpovede z formulára · Len na čítanie · Čas Europe/Bratislava</p><div class="panel">'+table+'</div><nav class="pager" aria-label="Stránkovanie">'+(pageNumber>1?'<a href="/admin/contacts?page='+(pageNumber-1)+'">Predchádzajúca</a>':'')+'<span>Strana '+pageNumber+'</span>'+(hasNext?'<a href="/admin/contacts?page='+(pageNumber+1)+'">Nasledujúca</a>':'')+'</nav></main></body></html>';
}
export async function handleAdmin(request,env){
 if(typeof env.ADMIN_PASSWORD!=='string'||!env.ADMIN_PASSWORD.trim())return reply('Administrácia nie je dostupná.',503);
 if(new URL(request.url).protocol!=='https:')return reply('HTTPS required',403);
 if(!await authorized(request,env.ADMIN_PASSWORD))return reply('Vyžaduje sa prihlásenie.',401,{'WWW-Authenticate':'Basic realm="Studio Admin", charset="UTF-8"'});
 const route=new URL(request.url).pathname;
 if(route==='/admin/documents'||route.startsWith('/admin/documents/'))return documentAdmin(request,env,reply,layout);
 if(route==='/admin/gallery'||route.startsWith('/admin/gallery/'))return galleryAdmin(request,env,reply,layout);
 if(/^\/admin\/(?:courses|registrations)(?:\/|\.|$)/.test(route))return courseAdmin(request,env,reply,layout);
 if(request.method!=='GET'&&request.method!=='HEAD')return reply('Method not allowed',405,{'Allow':'GET, HEAD'});
 const url=new URL(request.url);
 if(!['/admin','/admin/','/admin/contacts','/admin/contacts/'].includes(url.pathname))return reply('Stránka neexistuje.',404);
 if(request.method==='HEAD')return reply(null);
 const param=url.searchParams.get('page')||'1';
 if(!/^[1-9][0-9]{0,5}$/.test(param))return reply('Neplatná strana.',400);
 const pageNumber=Number(param),limit=25;
 try{
 const sql=neon(env.DATABASE_URL_POOLED||env.DATABASE_URL);
 const rows=await sql.query('SELECT created_at, first_name, last_name, email, subject, message, email_status, email_error FROM public.contact_submissions_view ORDER BY created_at DESC, id DESC LIMIT $1 OFFSET $2',[limit+1,(pageNumber-1)*limit]);
 return reply(page(rows.slice(0,limit),pageNumber,rows.length>limit));
 }catch(error){console.error('Admin contact query failed',{code:error.code||'unknown'});return reply('Databáza je dočasne nedostupná.',503);}
}
