import { db } from './courses.js';

const origin='https://demoweb.demokodika.party';
const xmlEscape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const entry=(path,lastmod)=>{
 const date=lastmod?new Date(lastmod):null;
 return '<url><loc>'+xmlEscape(origin+path)+'</loc>'+(date&&Number.isFinite(date.getTime())?'<lastmod>'+date.toISOString()+'</lastmod>':'')+'</url>';
};
export async function sitemap(request,env){
 if(request.method!=='GET'&&request.method!=='HEAD')return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
 try{
  const rows=await db(env).query("SELECT slug,updated_at FROM public.courses WHERE status='active' AND ends_at>=now() ORDER BY slug");
  const urls=[entry('/'),entry('/kurzy')];
  for(const row of rows){
   if(typeof row.slug==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug))urls.push(entry('/kurzy/'+encodeURIComponent(row.slug),row.updated_at));
  }
  const body='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+urls.join('\n')+'\n</urlset>\n';
  if(urls.length>50000||new TextEncoder().encode(body).length>50*1024*1024)throw new Error('Sitemap limit');
  return new Response(request.method==='HEAD'?null:body,{headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff'}});
 }catch{
  console.error('Sitemap generation failed');
  return new Response(request.method==='HEAD'?null:'Sitemap temporarily unavailable.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Retry-After':'300'}});
 }
}
