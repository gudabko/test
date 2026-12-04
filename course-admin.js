import {escapeHtml as e,fmtDate,uuid,safeImage} from './courses.js';
import {database} from './database.js';
const states={draft:'Koncept',active:'Aktívny',cancelled:'Zrušený',archived:'Archivovaný'};
const field=(label,name,value='',type='text',extra='')=>'<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+e(value)+'" '+extra+'></label>';
const localDate=v=>{if(!v)return '';const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Bratislava',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(v));const o=Object.fromEntries(p.map(x=>[x.type,x.value]));return o.year+'-'+o.month+'-'+o.day+'T'+o.hour+':'+o.minute;};
async function dateValue(sql,v){if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v))throw Error('date');const [r]=await sql.query("SELECT ($1::timestamp AT TIME ZONE 'Europe/Bratislava') AS value",[v]);return r.value;}
const hidden=(n,v)=>'<input type="hidden" name="'+n+'" value="'+e(v)+'">';
async function csrfToken(password,origin){
 const enc=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',enc.encode(password),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const bytes=await crypto.subtle.sign('HMAC',key,enc.encode('studio-admin-csrf-v1:'+origin));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
const csvCell=v=>{let s=String(v??'');if(/^[\s]*[=+@-]|^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
export async function courseAdmin(request,env,reply,layout,identity){
 const url=new URL(request.url),path=url.pathname.replace(/\/$/,'');
 const csrf=await csrfToken(identity.csrfKey,url.origin);
 const form=(action,body)=>'<form method="post" action="'+action+'">'+hidden('csrf',csrf)+body+'</form>';
 const render=(title,body,status=200)=>reply(layout(title,body,path),status);
 const redirect=path=>reply(null,303,{Location:path});
 try{
 const sql=database(env,'ADMIN');
 if(request.method==='POST'){
 const origin=request.headers.get('Origin');
 const site=request.headers.get('Sec-Fetch-Site');
 if((origin&&origin!=='null'&&origin!==url.origin)||(site&&site!=='same-origin'&&site!=='none')||!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded'))return reply('Zakázaná požiadavka (pôvod).',403);
 const raw=await request.text();if(raw.length>30000)return reply('Príliš veľká požiadavka.',413);
 const f=new URLSearchParams(raw),get=k=>(f.get(k)||'').trim();
 const supplied=get('csrf');
 const retry=path==='/admin/courses/save'?(uuid(get('id'))?'/admin/courses/edit?id='+encodeURIComponent(get('id')):'/admin/courses/new'):path==='/admin/courses/delete'?'/admin/courses/delete?id='+encodeURIComponent(get('id')):'/admin/registrations/cancel?id='+encodeURIComponent(get('id'));
 const csrfFailure=reason=>{
 console.warn('Admin CSRF rejected',{reason,path,originState:origin===url.origin?'same':origin==='null'?'null':origin?'other':'missing',fetchSite:site||'missing'});
 return render('Bezpečnostné overenie', '<p>'+ (reason==='missing'?'Formulár neobsahuje bezpečnostný token. Pravdepodobne bol otvorený pred aktualizáciou.':'Bezpečnostný token nesúhlasí. Otvorte nový formulár.')+'</p><p><a class="btn" href="'+e(retry)+'">Otvoriť nový formulár</a></p>',403);
 };
 if(!supplied)return csrfFailure('missing');
 if(!/^[a-f0-9]{64}$/.test(supplied))return csrfFailure('invalid-format');
 const enc=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',enc.encode(identity.csrfKey),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 const signature=Uint8Array.from(supplied.match(/.{2}/g),h=>parseInt(h,16));
 if(!await crypto.subtle.verify('HMAC',key,signature,enc.encode('studio-admin-csrf-v1:'+url.origin)))return csrfFailure('mismatch');
 if(path==='/admin/courses/save'){
 const id=get('id')||crypto.randomUUID(),title=get('title'),slug=get('slug'),description=get('description'),image=get('image_url'),location=get('location'),price=get('price'),capacity=Number(get('capacity')),status=get('status');
 if(!uuid(id)||!title||title.length>150||/[\r\n]/.test(title)||!location||location.length>250||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)||slug.length>100||description.length>10000||image.length>2000||(image&&!safeImage(image))||!/^\d{1,8}(?:\.\d{1,2})?$/.test(price)||!Number.isInteger(capacity)||capacity<1||capacity>100000||!Object.hasOwn(states,status))return render('Neplatné údaje','<p>Skontrolujte vyplnené polia. <a href="/admin/courses">Späť</a></p>',400);
 const starts=await dateValue(sql,get('starts_at')),ends=await dateValue(sql,get('ends_at')),deadline=await dateValue(sql,get('registration_deadline'));
 if(new Date(ends)<new Date(starts)||new Date(deadline)>new Date(starts))return render('Neplatný termín','<p>Koniec musí byť po začiatku a uzávierka najneskôr pri začiatku. <a href="/admin/courses">Späť</a></p>',400);
 identity.auditTarget?.(id);
 const [r]=await sql.query('SELECT public.save_course($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) AS result',[id,title,slug,description,image,location,starts,ends,deadline,price,capacity,status]);
 if(r.result!=='ok')return render('Kapacita','<p>Kapacitu nemožno znížiť pod počet potvrdených prihlášok. <a href="/admin/courses">Späť</a></p>',409);
 return redirect('/admin/courses');
 }
 if(path==='/admin/courses/delete'&&uuid(get('id'))&&get('confirm')==='yes'){identity.auditTarget?.(get('id'));await sql.query('SELECT public.remove_course($1)',[get('id')]);return redirect('/admin/courses');}
 if(path==='/admin/registrations/cancel'&&uuid(get('id'))&&get('confirm')==='yes'){identity.auditTarget?.(get('id'));await sql.query('SELECT public.cancel_course_registration($1)',[get('id')]);return redirect('/admin/registrations');}
 return reply('Neplatná operácia.',400);
 }
 if(request.method!=='GET')return reply('Method not allowed',405);
 if(path==='/admin/courses'){
 const rows=await sql.query('SELECT * FROM public.course_availability ORDER BY starts_at DESC,id');
 const body=rows.map(c=>'<tr><td>'+e(c.title)+'</td><td>'+e(fmtDate(c.starts_at))+'</td><td>'+e(states[c.status])+'</td><td>'+e(c.registered)+' / '+e(c.capacity)+'</td><td><a href="/admin/courses/edit?id='+e(c.id)+'">Upraviť</a> · <a href="/admin/courses/delete?id='+e(c.id)+'">Odstrániť</a></td></tr>').join('');
 return render('Kurzy','<p><a class="btn" href="/admin/courses/new">+ Pridať kurz</a></p><div class="panel"><table><thead><tr><th>Kurz</th><th>Termín</th><th>Stav</th><th>Obsadenosť</th><th>Akcie</th></tr></thead><tbody>'+body+'</tbody></table>'+(rows.length?'':'<p class="empty">Zatiaľ žiadne kurzy.</p>')+'</div>');
 }
 if(path==='/admin/courses/new'||path==='/admin/courses/edit'){
 let c={status:'draft',capacity:10,price:'0.00'};
 if(path.endsWith('/edit')){const id=url.searchParams.get('id');if(!uuid(id))return reply('Neplatné ID.',400);[c]=await sql.query('SELECT * FROM public.courses WHERE id=$1',[id]);if(!c)return reply('Kurz neexistuje.',404);}
 const body=hidden('id',c.id||'')+field('Názov','title',c.title,'text','required maxlength="150"')+field('URL názov (napr. kurz-pre-zaciatocnikov)','slug',c.slug,'text','required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxlength="100"')+'<label>Popis<textarea name="description" rows="6" maxlength="10000">'+e(c.description)+'</textarea></label>'+field('Fotografia (HTTPS URL)','image_url',c.image_url,'url','maxlength="2000"')+field('Miesto konania','location',c.location,'text','required maxlength="250"')+field('Začiatok (slovenský čas)','starts_at',localDate(c.starts_at),'datetime-local','required')+field('Koniec','ends_at',localDate(c.ends_at),'datetime-local','required')+field('Uzávierka prihlášok','registration_deadline',localDate(c.registration_deadline),'datetime-local','required')+field('Cena (€)','price',c.price,'number','min="0" max="99999999.99" step="0.01" required')+field('Kapacita','capacity',c.capacity,'number','min="1" max="100000" required')+'<label>Stav<select name="status">'+Object.entries(states).map(([k,v])=>'<option value="'+k+'" '+(c.status===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label><button>Uložiť kurz</button>';
 return render(c.id?'Upraviť kurz':'Pridať kurz',form('/admin/courses/save',body));
 }
 if(path==='/admin/courses/delete'||path==='/admin/registrations/cancel'){
 const id=url.searchParams.get('id');if(!uuid(id))return reply('Neplatné ID.',400);
 const course=path.includes('/courses/');
 return render(course?'Odstránenie kurzu':'Zrušenie prihlášky','<p>'+(course?'Kurz s prihláškami sa archivuje. Kurz bez prihlášok sa vymaže.':'Prihláška zostane v histórii a uvoľní sa miesto.')+'</p>'+form(path,hidden('id',id)+hidden('confirm','yes')+'<button>Potvrdiť</button>'));
 }
 if(path==='/admin/registrations'||path==='/admin/registrations.csv'){
 const course=url.searchParams.get('course')||'',q=(url.searchParams.get('q')||'').slice(0,200);
 if(course&&!uuid(course))return reply('Neplatný kurz.',400);
 const params=[course||null,'%'+q+'%'];
 const base="SELECT r.*,c.title FROM public.course_registrations r JOIN public.courses c ON c.id=r.course_id WHERE ($1::uuid IS NULL OR r.course_id=$1) AND (r.first_name||' '||r.last_name||' '||r.email) ILIKE $2 ORDER BY r.created_at DESC,r.id";
 if(path.endsWith('.csv')){
 const rows=await sql.query(base+' LIMIT 10000',params);
 const columns=['created_at','title','first_name','last_name','email','phone','note','status','confirmation_email_status'];
 return reply('\uFEFF'+columns.map(csvCell).join(';')+'\r\n'+rows.map(r=>columns.map(k=>csvCell(r[k])).join(';')).join('\r\n'),200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="prihlasky.csv"'});
 }
 const p=Math.max(1,Math.min(100000,Number.parseInt(url.searchParams.get('page')||'1',10)||1));
 const rows=await sql.query(base+' LIMIT 26 OFFSET $3',[...params,(p-1)*25]);
 const courses=await sql.query('SELECT id,title FROM public.courses ORDER BY title');
 const query=new URLSearchParams({course,q}).toString();
 const filter='<form method="get" action="/admin/registrations"><label>Kurz<select name="course"><option value="">Všetky kurzy</option>'+courses.map(c=>'<option value="'+e(c.id)+'" '+(c.id===course?'selected':'')+'>'+e(c.title)+'</option>').join('')+'</select></label>'+field('Vyhľadávanie','q',q)+'<button>Filtrovať</button></form>';
 const body=rows.slice(0,25).map(r=>'<tr><td>'+e(fmtDate(r.created_at))+'</td><td>'+e(r.title)+'</td><td>'+e(r.first_name)+' '+e(r.last_name)+'</td><td>'+e(r.email)+'<br>'+e(r.phone)+'</td><td class="message">'+e(r.note)+'</td><td>'+e(r.status==='confirmed'?'Platná':'Zrušená')+'</td><td>'+e(r.confirmation_email_status)+'<br>'+e(r.email_error||'')+'</td><td>'+(r.status==='confirmed'?'<a href="/admin/registrations/cancel?id='+e(r.id)+'">Zrušiť</a>':'—')+'</td></tr>').join('');
 return render('Prihlášky',filter+'<p><a href="/admin/registrations.csv?'+e(query)+'">Export CSV (max. 10 000 záznamov)</a></p><div class="panel"><table><thead><tr><th>Dátum</th><th>Kurz</th><th>Účastník</th><th>Kontakt</th><th>Poznámka</th><th>Stav</th><th>E-mail</th><th>Akcia</th></tr></thead><tbody>'+body+'</tbody></table></div><p>'+(p>1?'<a href="?'+e(query)+'&amp;page='+(p-1)+'">Predchádzajúca</a> · ':'')+'Strana '+p+(rows.length>25?' · <a href="?'+e(query)+'&amp;page='+(p+1)+'">Nasledujúca</a>':'')+'</p>');
 }
 return reply('Stránka neexistuje.',404);
 }catch(err){console.error('Course admin failed',err.code||'unknown');return render('Operácia zlyhala','<p>'+(err.code==='23505'?'URL názov kurzu už existuje.':err.message==='date'?'Neplatný dátum.':'Skontrolujte údaje alebo dostupnosť databázy.')+' <a href="/admin/courses">Späť</a></p>',err.code==='23505'?409:400);}
}
