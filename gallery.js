import { neon } from '@neondatabase/serverless';
const db=env=>neon(env.DATABASE_URL_POOLED||env.DATABASE_URL);
const max=5*1024*1024;
const pattern=/^\/media\/gallery\/[0-9a-f-]{36}\.(jpg|png|webp|gif)$/;
const types={jpg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif'};
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function imageType(b){
 const has=(at,...seq)=>seq.every((v,i)=>b[at+i]===v);
 if(b.length>=4&&has(0,255,216,255)&&has(b.length-2,255,217))return 'jpg';
 if(b.length>=33&&has(0,137,80,78,71,13,10,26,10)&&has(12,73,72,68,82))return 'png';
 if(b.length>=16&&has(0,82,73,70,70)&&has(8,87,69,66,80)&&(has(12,86,80,56,32)||has(12,86,80,56,76)||has(12,86,80,56,88)))return 'webp';
 if(b.length>=14&&(has(0,71,73,70,56,55,97)||has(0,71,73,70,56,57,97))&&b[b.length-1]===59)return 'gif';
 return null;
}
async function csrf(password,origin){
 const enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(password),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('gallery-csrf-v1:'+origin)));
}
const hex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
async function boundedBody(request,limit){
 const reader=request.body?.getReader();if(!reader)return null;
 const chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit){await reader.cancel();return null;}chunks.push(value);}}
 finally{reader.releaseLock();}
 const out=new Uint8Array(total);let offset=0;for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.length;}return out;
}
export async function galleryAdmin(request,env,reply,layout,identity){
 const url=new URL(request.url),path=url.pathname.replace(/\/$/,'');
 const render=(body,status=200)=>reply(layout('Galéria',body,path),status);
 const fail=(msg,status=400)=>render('<p>'+e(msg)+'</p><p><a href="/admin/gallery">Späť do galérie</a></p>',status);
 if(!env.GALLERY_BUCKET)return fail('R2 binding GALLERY_BUCKET nie je nastavený.',503);
 try{
 const sql=db(env),token=await csrf(identity.csrfKey,url.origin);
 if(request.method==='POST'){
 const origin=request.headers.get('Origin'),site=request.headers.get('Sec-Fetch-Site');
 if((origin&&origin!=='null'&&origin!==url.origin)||(site&&site!=='same-origin'&&site!=='none'))return fail('Zakázaná požiadavka.',403);
 const ct=request.headers.get('Content-Type')||'';
 if(!ct.startsWith('multipart/form-data;'))return fail('Neplatný formulár.');
 const bytes=await boundedBody(request,max+65536);
 if(!bytes)return fail('Súbor je príliš veľký. Maximum je 5 MB.',413);
 const data=await new Response(bytes,{headers:{'Content-Type':ct}}).formData();
 const supplied=data.get('csrf');
 if(typeof supplied!=='string'||!/^[a-f0-9]{64}$/.test(supplied)||!crypto.subtle.timingSafeEqual(token,Uint8Array.from(supplied.match(/.{2}/g),h=>parseInt(h,16))))return fail('Bezpečnostné overenie zlyhalo. Otvorte nový formulár.',403);
 if(path==='/admin/gallery/upload'){
 const f=data.get('photo');
 if(!(f instanceof File)||!f.size||f.size>max)return fail('Vyberte obrázok do 5 MB.',413);
 const content=new Uint8Array(await f.arrayBuffer()),ext=imageType(content);
 if(!ext){
 const header=Array.from(content.subarray(0,16),b=>b.toString(16).padStart(2,'0')).join(' ');
 const brand=String.fromCharCode(...content.subarray(8,12));
 const isHeif=String.fromCharCode(...content.subarray(4,8))==='ftyp'&&['heic','heix','hevc','hevx','mif1','msf1','avif','avis'].includes(brand);
 console.warn('Gallery format rejected',{size:content.length,mime:f.type,header});
 return fail((isHeif?'Súbor je HEIC/HEIF alebo AVIF. Exportujte ho ako JPG alebo WebP.':'Súbor nemá platnú hlavičku JPG, PNG, WebP alebo GIF.')+' Prijatá veľkosť: '+content.length+' B; MIME: '+(f.type||'nezadaný')+'; hlavička: '+header,415);
 }
 const key='gallery/'+crypto.randomUUID()+'.'+ext,link='/media/'+key;
 identity.auditTarget?.(key.slice('gallery/'.length).split('.')[0]);
 await env.GALLERY_BUCKET.put(key,content,{httpMetadata:{contentType:types[ext]}});
 try{await sql.query('INSERT INTO public.gallery_images(image_url) VALUES ($1)',[link]);}
 catch(err){console.error('Gallery DB insert failed',err.code||'unknown');throw err;}
 return reply(null,303,{Location:'/admin/gallery'});
 }
 if(path==='/admin/gallery/delete'){
 const link=data.get('image_url');if(typeof link!=='string'||!pattern.test(link))return fail('Neplatný obrázok.');
 identity.auditTarget?.(link.slice('/media/gallery/'.length).split('.')[0]);
 const rows=await sql.query('DELETE FROM public.gallery_images WHERE image_url=$1 RETURNING image_url',[link]);
 if(rows.length){try{await env.GALLERY_BUCKET.delete(link.slice('/media/'.length));}catch{console.error('Gallery R2 cleanup failed');return fail('Fotka je odstránená z galérie, ale súbor v R2 sa nepodarilo vymazať.',503);}}
 return reply(null,303,{Location:'/admin/gallery'});
 }
 return fail('Neplatná operácia.',404);
 }
 if(request.method!=='GET'||path!=='/admin/gallery')return fail('Stránka neexistuje.',404);
 const p=Math.max(1,Math.min(100000,parseInt(url.searchParams.get('page')||'1',10)||1));
 const rows=await sql.query('SELECT image_url FROM public.gallery_images ORDER BY created_at DESC,image_url LIMIT 31 OFFSET $1',[(p-1)*30]);
 const hidden='<input type="hidden" name="csrf" value="'+hex(token)+'">';
 const form='<form action="/admin/gallery/upload" method="post" enctype="multipart/form-data">'+hidden+'<label>Fotografia (JPG, PNG, WebP, GIF; max. 5 MB)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp,image/gif" required></label><button>Nahrať fotografiu</button></form>';
 const cards=rows.slice(0,30).filter(r=>pattern.test(r.image_url)).map(r=>'<article style="background:white;padding:12px;border:1px solid #dfe5ed;border-radius:10px"><a href="'+e(r.image_url)+'" target="_blank" rel="noopener"><img src="'+e(r.image_url)+'" loading="lazy" alt="Fotografia" style="width:100%;height:180px;object-fit:cover;border-radius:7px"></a><form action="/admin/gallery/delete" method="post" enctype="multipart/form-data" style="padding:8px 0">'+hidden+'<input type="hidden" name="image_url" value="'+e(r.image_url)+'"><button>Odstrániť</button></form></article>').join('');
 return render(form+'<h2>Nahraté fotografie</h2><p>Fotografie sú po nahratí verejné. <a href="/#galeria">Otvoriť galériu</a></p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:16px">'+(cards||'<p>Zatiaľ žiadne fotografie.</p>')+'</div><p>'+(p>1?'<a href="?page='+(p-1)+'">Predchádzajúca</a> · ':'')+'Strana '+p+(rows.length>30?' · <a href="?page='+(p+1)+'">Nasledujúca</a>':'')+'</p>');
 }catch(err){console.error('Gallery admin failed',err.code||'unknown');return fail('Operácia zlyhala. Skontrolujte databázu a R2.',503);}
}
export async function galleryPublic(request,env){
 const path=new URL(request.url).pathname;
 const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
 if(request.method!=='GET'&&request.method!=='HEAD')return new Response(null,{status:405,headers});
 try{
 if(path==='/api/gallery'){
 const p=Math.max(1,Math.min(100000,parseInt(new URL(request.url).searchParams.get('page')||'1',10)||1));
 const rows=await db(env).query('SELECT image_url FROM public.gallery_images ORDER BY created_at DESC,image_url LIMIT 31 OFFSET $1',[(p-1)*30]);
 if(request.headers.get('Origin')==='https://gudabko.github.io'){headers['Access-Control-Allow-Origin']='https://gudabko.github.io';headers.Vary='Origin';}
 return Response.json({images:rows.slice(0,30).filter(r=>pattern.test(r.image_url)).map(r=>r.image_url),hasMore:rows.length>30},{headers});
 }
 if(!pattern.test(path))return new Response(null,{status:404,headers});
 if(!env.GALLERY_BUCKET)return new Response(null,{status:503,headers});
 const rows=await db(env).query('SELECT 1 FROM public.gallery_images WHERE image_url=$1',[path]);
 if(!rows.length)return new Response(null,{status:404,headers});
 const key=path.slice('/media/'.length),obj=request.method==='HEAD'?await env.GALLERY_BUCKET.head(key):await env.GALLERY_BUCKET.get(key);
 if(!obj)return new Response(null,{status:404,headers});
 headers['Content-Type']=types[path.split('.').pop()];headers['Content-Length']=String(obj.size);headers['Content-Security-Policy']="default-src 'none'; sandbox";headers.ETag=obj.httpEtag;
 return new Response(request.method==='HEAD'?null:obj.body,{headers});
 }catch(err){console.error('Gallery public failed',err.code||'unknown');return new Response(null,{status:503,headers});}
}
