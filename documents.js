import { sanitizePdf } from './pdf-security.js';
const MAX=20*1024*1024;
const prefix='documents/';
const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const enc=new TextEncoder();
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hex=v=>Array.from(new Uint8Array(v),b=>b.toString(16).padStart(2,'0')).join('');
const unhex=v=>Uint8Array.from(v.match(/../g),s=>parseInt(s,16));
const signingSecret=env=>typeof env.DOCUMENT_SIGNING_KEY==='string'&&env.DOCUMENT_SIGNING_KEY.trim().length>=32?env.DOCUMENT_SIGNING_KEY:null;
async function hmac(secret,text){const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',key,enc.encode(text)));}
async function verify(secret,text,sig){if(typeof sig!=='string'||!/^[a-f0-9]{64}$/.test(sig))return false;const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);return crypto.subtle.verify('HMAC',key,unhex(sig),enc.encode(text));}
const payload=(origin,id,expiry)=>'document-download-v1\n'+origin+'\n'+id+'\n'+expiry;
const csrfText=origin=>'documents-csrf-v1:'+origin;
const keyFor=id=>prefix+id+'.pdf';
const validKey=k=>k.startsWith(prefix)&&k.endsWith('.pdf')&&idPattern.test(k.slice(prefix.length,-4));
const date=v=>new Intl.DateTimeFormat('sk-SK',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Bratislava'}).format(new Date(v));
const size=v=>v<1024?v+' B':v<1048576?(v/1024).toFixed(1)+' KiB':(v/1048576).toFixed(2)+' MiB';
function filename(v){return (String(v||'dokument.pdf').replace(/[\x00-\x1f\x7f/\\]/g,'_').slice(0,180)||'dokument.pdf');}
function disposition(v){const name=filename(v);return "attachment; filename=\"document.pdf\"; filename*=UTF-8''"+encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());}
const downloadHeaders={'Cache-Control':'private, no-store, max-age=0','CDN-Cache-Control':'no-store','Cloudflare-CDN-Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; sandbox",'X-Frame-Options':'DENY'};
const deny=(status=403)=>new Response('Dokument nie je dostupný.',{status,headers:{...downloadHeaders,'Content-Type':'text/plain; charset=utf-8'}});
async function streamDocument(request,env,id){
 const obj=request.method==='HEAD'?await env.DOCUMENTS_BUCKET.head(keyFor(id)):await env.DOCUMENTS_BUCKET.get(keyFor(id));
 if(!obj)return deny(404);
 return new Response(request.method==='HEAD'?null:obj.body,{headers:{...downloadHeaders,'Content-Type':'application/pdf','Content-Disposition':disposition(obj.customMetadata?.filename),'Content-Length':String(obj.size)}});
}
async function bounded(request,limit){
 const reader=request.body?.getReader();if(!reader)return null;
 const chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit){await reader.cancel();return null;}chunks.push(value);}}
 finally{reader.releaseLock();}
 const bytes=new Uint8Array(total);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}return bytes;
}
function isPdf(bytes){if(bytes.length<16)return false;const h=new TextDecoder().decode(bytes.subarray(0,8));const end=new TextDecoder().decode(bytes.subarray(Math.max(0,bytes.length-2048)));return /^%PDF-[12]\.\d$/.test(h)&&/%%EOF[\x00\t\n\r\f ]*$/.test(end);}
export async function documentDownload(request,env){
 const url=new URL(request.url),match=/^\/documents\/download\/([^/]+)$/.exec(url.pathname);
 if(url.protocol!=='https:'||!match||!idPattern.test(match[1]))return deny();
 if(request.method!=='GET'&&request.method!=='HEAD')return deny(405);
 const secret=signingSecret(env);if(!secret||!env.DOCUMENTS_BUCKET)return deny(503);
 const exp=url.searchParams.get('exp'),sig=url.searchParams.get('sig');
 if(url.searchParams.getAll('exp').length!==1||url.searchParams.getAll('sig').length!==1||!/^[0-9]{1,12}$/.test(exp||''))return deny();
 const expiry=Number(exp),now=Math.floor(Date.now()/1000);
 if(expiry<=now||expiry>now+86400)return deny();
 try{if(!await verify(secret,payload(url.origin,match[1],exp),sig))return deny();return await streamDocument(request,env,match[1]);}catch{console.error('Document download failed');return deny(503);}
}
export async function documentAdmin(request,env,reply,layout,identity){
 const url=new URL(request.url),path=url.pathname.replace(/\/$/,'');
 const render=(body,status=200)=>reply(layout('Dokumenty',body,path),status,{'Referrer-Policy':'no-referrer'});
 const fail=(msg,status=400)=>render('<p>'+esc(msg)+'</p><p><a href="/admin/documents">Späť na dokumenty</a></p>',status);
 if(!env.DOCUMENTS_BUCKET)return fail('R2 binding DOCUMENTS_BUCKET nie je nastavený.',503);
 try{
 const token=await hmac(identity.csrfKey,csrfText(url.origin));
 const hidden='<input type="hidden" name="csrf" value="'+token+'">';
 if(request.method==='POST'){
 const origin=request.headers.get('Origin'),site=request.headers.get('Sec-Fetch-Site');
 if((origin&&origin!=='null'&&origin!==url.origin)||(site&&site!=='same-origin'&&site!=='none'))return fail('Zakázaná požiadavka.',403);
 const ct=request.headers.get('Content-Type')||'';
 const upload=path==='/admin/documents/upload';
 if(upload?!ct.startsWith('multipart/form-data;'):!ct.startsWith('application/x-www-form-urlencoded'))return fail('Neplatný formulár.');
 const bytes=await bounded(request,upload?MAX+65536:8192);if(!bytes)return fail('Súbor alebo požiadavka je príliš veľká.',413);
 const data=upload?await new Response(bytes,{headers:{'Content-Type':ct}}).formData():new URLSearchParams(new TextDecoder().decode(bytes));
 if(!await verify(identity.csrfKey,csrfText(url.origin),data.get('csrf')))return fail('Neplatné bezpečnostné overenie. Otvorte nový formulár.',403);
 if(upload){
 const f=data.get('pdf');if(!(f instanceof File)||!f.size||f.size>MAX)return fail('Vyberte PDF do 20 MiB.',413);
 const content=new Uint8Array(await f.arrayBuffer());if(!isPdf(content))return fail('Povolené sú len PDF dokumenty s platnou hlavičkou a koncom súboru.',415);
 const checked=await sanitizePdf(content,MAX);
 if(!checked.ok)return fail(checked.reason,422);
 const id=crypto.randomUUID();
 identity.auditTarget?.(id);
 await env.DOCUMENTS_BUCKET.put(keyFor(id),checked.bytes,{httpMetadata:{contentType:'application/pdf'},customMetadata:{filename:filename(f.name),pdfCheck:'static-v1'}});
 return reply(null,303,{Location:'/admin/documents'});
 }
 const id=data.get('id');if(typeof id!=='string'||!idPattern.test(id))return fail('Neplatný dokument.');
 identity.auditTarget?.(id);
 if(path==='/admin/documents/share'){
 const secret=signingSecret(env);if(!secret)return fail('Nastavte Secret DOCUMENT_SIGNING_KEY (min. 32 znakov).',503);
 const obj=await env.DOCUMENTS_BUCKET.head(keyFor(id));if(!obj)return fail('Dokument neexistuje.',404);
 const expiry=String(Math.floor(Date.now()/1000)+86400),sig=await hmac(secret,payload(url.origin,id,expiry));
 const link=url.origin+'/documents/download/'+id+'?exp='+expiry+'&sig='+sig;
 return render('<p><strong>'+esc(obj.customMetadata?.filename||'Dokument')+'</strong></p><p>Odkaz platí do '+esc(date(Number(expiry)*1000))+' (slovenský čas). Každý, kto má odkaz, môže dokument stiahnuť.</p><label>Podpísaný odkaz<textarea readonly rows="4">'+esc(link)+'</textarea></label><p><a href="'+esc(link)+'" rel="noreferrer">Otvoriť odkaz</a> · <a href="/admin/documents">Späť na dokumenty</a></p>');
 }
 if(path==='/admin/documents/delete'&&data.get('confirm')==='yes'){await env.DOCUMENTS_BUCKET.delete(keyFor(id));return reply(null,303,{Location:'/admin/documents'});}
 return fail('Neplatná operácia.',404);
 }
 if(request.method!=='GET'&&request.method!=='HEAD')return fail('Nepovolená metóda.',405);
 if(path==='/admin/documents/download'){
 const id=url.searchParams.get('id');if(!idPattern.test(id||''))return fail('Neplatný dokument.');
 identity.auditTarget?.(id);
 return await streamDocument(request,env,id);
 }
 if(request.method==='HEAD')return reply(null);
 if(path==='/admin/documents/delete'){
 const id=url.searchParams.get('id');if(!idPattern.test(id||''))return fail('Neplatný dokument.');
 const obj=await env.DOCUMENTS_BUCKET.head(keyFor(id));if(!obj)return fail('Dokument neexistuje.',404);
 return render('<p>Odstrániť '+esc(obj.customMetadata?.filename||'dokument')+'? Všetky jeho odkazy prestanú fungovať.</p><form method="post" action="/admin/documents/delete">'+hidden+'<input type="hidden" name="id" value="'+id+'"><input type="hidden" name="confirm" value="yes"><button>Potvrdiť odstránenie</button></form><p><a href="/admin/documents">Zrušiť</a></p>');
 }
 if(path!=='/admin/documents')return fail('Stránka neexistuje.',404);
 const cursor=url.searchParams.get('cursor')||undefined;
 const list=await env.DOCUMENTS_BUCKET.list({prefix,limit:50,include:['customMetadata'],...(cursor?{cursor}:{})});
 const rows=list.objects.filter(o=>validKey(o.key)).map(o=>{
 const id=o.key.slice(prefix.length,-4);
 return '<tr><td>'+esc(o.customMetadata?.filename||'Dokument.pdf')+'</td><td>'+esc(size(o.size))+'</td><td>'+esc(date(o.uploaded))+'</td><td>'+ (o.customMetadata?.pdfCheck==='static-v1'?'Statická kontrola':'Starší – nekontrolované')+'</td><td><a href="/admin/documents/download?id='+id+'">Stiahnuť</a><form method="post" action="/admin/documents/share" style="padding:6px 0">'+hidden+'<input type="hidden" name="id" value="'+id+'"><button '+(signingSecret(env)?'':'disabled')+'>Zdieľať na 24 hodín</button></form><a href="/admin/documents/delete?id='+id+'">Odstrániť</a></td></tr>';
 }).join('');
 const warning=signingSecret(env)?'':'<p>Na zdieľanie nastavte Secret DOCUMENT_SIGNING_KEY (min. 32 znakov).</p>';
 return render('<p>Privátne PDF dokumenty v samostatnom R2 úložisku. Na verejnej stránke sa nezobrazujú.</p>'+warning+'<form method="post" action="/admin/documents/upload" enctype="multipart/form-data">'+hidden+'<label>Statické PDF (max. 20 MiB; bez formulárov, odkazov a aktívneho obsahu)<input type="file" name="pdf" accept=".pdf,application/pdf" required></label><button>Nahrať PDF</button></form><h2>Dokumenty</h2><div class="panel"><table><thead><tr><th>Názov</th><th>Veľkosť</th><th>Nahraté</th><th>Kontrola PDF</th><th>Akcie</th></tr></thead><tbody>'+rows+'</tbody></table>'+(rows?'':'<p class="empty">Zatiaľ žiadne dokumenty.</p>')+'</div><p>'+(cursor?'<a href="/admin/documents">Prvá strana</a> · ':'')+(list.truncated?'<a href="?cursor='+esc(encodeURIComponent(list.cursor))+'">Nasledujúca strana</a>':'')+'</p>');
 }catch{console.error('Documents admin failed');return fail('Operácia zlyhala. Skontrolujte R2.',503);}
}
