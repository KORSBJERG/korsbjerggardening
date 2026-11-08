const cmsEscape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const cmsEmpty=()=>({baseline:cmsContent.baseline,draft:{},live:{},history:[{id:'original',date:null,author:'Korsbjerg Gardening',action:'Original hjemmeside',overrides:{}}],media:[],review:null,publishedAt:null,publishedBy:null});
async function cmsState(env){
 if(!env.DB)return {data:cmsEmpty(),version:0};
 const row=await query(env,"SELECT * FROM portal_state WHERE id='website-cms'").first();
 return row?{data:JSON.parse(row.data),version:row.version}:{data:cmsEmpty(),version:0};
}
async function cmsWrite(env,u,data,version,action){
 while(new TextEncoder().encode(JSON.stringify(data)).length>1800000&&data.history.length>2)data.history.pop();
 const raw=JSON.stringify(data);if(new TextEncoder().encode(raw).length>1900000)fail('Historikken er fuld. Kontakt administratoren.',413);
 const result=version?await query(env,"UPDATE portal_state SET data=?,version=version+1,updated_at=? WHERE id='website-cms' AND version=?",raw,now(),version).run():await query(env,"INSERT OR IGNORE INTO portal_state (id,data,version,updated_at) VALUES ('website-cms',?,1,?)",raw,now()).run();
 if(result.meta.changes!==1)fail('Anton eller Peter har gemt en nyere version. Genindlæs CMS’et før du gemmer igen. Dine ændringer er stadig i editoren.',409);
 await audit(env,u,'cms.'+action,'website');return {data,version:version+1};
}
function cmsUrl(value,video=false){
 if(/^\/cms-media\/[a-f0-9-]{36}\.(?:jpg|png|webp|gif)$/.test(value))return !video;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&value.length<2000}catch{return false}
}
function cmsValidate(input){
 if(!input||typeof input!=='object'||Array.isArray(input))fail('Ugyldigt indhold.');
 const clean={};for(const [path,values] of Object.entries(input)){
  const page=cmsContent.pages[path];if(!page||!values||typeof values!=='object'||Array.isArray(values))fail('Ukendt side.');
  clean[path]={};for(const [id,value] of Object.entries(values)){
   const field=page.fields.find(f=>f.id===id);if(!field||typeof value!=='string'||value.length>(field.kind==='seo'?320:10000))fail('Et indholdsfelt er ugyldigt.');
   if(['image','video'].includes(field.kind)&&!cmsUrl(value,field.kind==='video'))fail('Brug en gyldig HTTPS-medieadresse eller et billede fra mediebiblioteket.');
   if(field.kind==='link'&&!(/^(?:\/(?!\/)[^\\\s]*|#[A-Za-z0-9_-]+|mailto:[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+|tel:\+?[0-9 ()-]+)$/.test(value)||cmsUrl(value)))fail('Brug et sikkert link, mailadresse eller telefonnummer.');
   if(value!==field.value)clean[path][id]=value;
  }
  if(!Object.keys(clean[path]).length)delete clean[path];
 }
 if(JSON.stringify(clean).length>90000)fail('Kladden er for stor.',413);return clean;
}
function cmsRender(path,overrides,origin,preview=false){
 const page=cmsContent.pages[path];if(!page)return null;const values=overrides?.[path]||{};let document=page.template;
 for(const field of page.fields){
  if(!(field.id in values))continue;const value=cmsEscape(values[field.id]);
  if(field.kind==='text'){
   document=document.replace(new RegExp('(<(h[1-3]|p|li|summary)\\b[^>]*data-cms-text="'+field.id+'"[^>]*>)[\\s\\S]*?(<\\/\\2>)','i'),(_,open,tag,close)=>open+value.replaceAll('\n','<br>')+close);
   document=document.replace(new RegExp('(<a\\b[^>]*data-cms-anchor="'+field.id+'"[^>]*>)[\\s\\S]*?<\\/a>','i'),(_,open)=>open+value+'</a>');
  }else if(field.kind==='link')document=document.replace(new RegExp('<a\\b[^>]*data-cms-link="'+field.id+'"[^>]*>'),tag=>tag.replace(/href="[^"]*"/,()=>'href="'+value+'"'));
  else if(field.kind==='seo'){
   if(field.label.includes('Sidetitel'))document=document.replace(new RegExp('(<title data-cms-title="'+field.id+'">)[\\s\\S]*?<\\/title>'),(_,open)=>open+value+'</title>');
   else document=document.replace(new RegExp('<meta\\b[^>]*data-cms-description="'+field.id+'"[^>]*>'),tag=>tag.replace(/content="[^"]*"/,()=>'content="'+value+'"'));
  }else {
   const marker=field.kind==='alt'?'alt':field.attr==='poster'?'poster':'media',attr=field.kind==='alt'?'alt':field.attr;
   document=document.replace(new RegExp('<(?:img|video)\\b[^>]*data-cms-'+marker+'="'+field.id+'"[^>]*>'),tag=>{let result=tag.replace(new RegExp('(^|\\s)'+attr+'="[^"]*"'),(_,space)=>space+attr+'="'+value+'"');if(attr==='src')result=result.replace(/\s(?:srcset|sizes)="[^"]*"/g,'');return result});
  }
 }
 const title=document.match(/<title[^>]*>([^<]*)<\/title>/)?.[1],description=document.match(/<meta name="description" content="([^"]*)"/)?.[1];
 if(title)document=document.replace(/(<meta property="og:title" content=")[^"]*(")/g,(_,a,b)=>a+title+b);
 if(description)document=document.replace(/(<meta (?:property="og:description"|name="twitter:description") content=")[^"]*(")/g,(_,a,b)=>a+description+b);
 const replacements=new Map(page.fields.filter(f=>['text','seo'].includes(f.kind)&&f.id in values).map(f=>[f.value,values[f.id]]));
 document=document.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,(all,raw)=>{try{const update=value=>typeof value==='string'?(replacements.get(value)??value):Array.isArray(value)?value.map(update):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,v])=>[key,update(v)])):value;return '<script type="application/ld+json">'+JSON.stringify(update(JSON.parse(raw))).replaceAll('<','\\u003c')+'</script>'}catch{return all}});
 document=document.replaceAll('__SITE_ORIGIN__',origin);
 if(!preview)document=document.replace(/\sdata-cms-(?:text|media|poster|alt|title|description|anchor|link)="f\d+"/g,'');
 if(preview)document=document.replace(/<script\b[\s\S]*?<\/script>/gi,'').replace('</head>','<base href="'+cmsEscape(origin)+'/" target="_blank"><style>.reveal{opacity:1!important;transform:none!important}html{scroll-behavior:auto!important}body{pointer-events:none}video{visibility:visible!important}</style></head>');
 return document;
}
function cmsSnapshot(data,u,action){data.history.unshift({id:crypto.randomUUID(),date:now(),author:u.name,action,overrides:structuredClone(data.draft)});data.history=data.history.slice(0,30)}
async function cmsAdmin(request,env){const u=await principal(request,env);if(u.role!=='administrator')fail('Kun Anton og Peter som administratorer kan redigere hjemmesiden.',403);return u}
async function handleCms(request,env){
 const url=new URL(request.url),path=url.pathname;
 if(path.startsWith('/cms-media/')){
  if(!['GET','HEAD'].includes(request.method))return json({error:'Metoden er ikke understøttet.'},405);
  if(!/^\/cms-media\/[a-f0-9-]{36}\.(?:jpg|png|webp|gif)$/.test(path))return new Response('Ikke fundet',{status:404});
  const {data}=await cmsState(env),isPublic=Object.values(data.live).some(fields=>Object.values(fields).includes(path));
  if(!isPublic)await cmsAdmin(request,env);
  const object=await env.BUCKET?.get('website-media/'+path.slice(11));if(!object)return new Response('Ikke fundet',{status:404});
  const ext=path.split('.').at(-1),type={jpg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif'}[ext];
  return new Response(request.method==='HEAD'?null:object.body,{headers:{'Content-Type':type,'Cache-Control':isPublic?'public, max-age=0, must-revalidate':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }
 if(path==='/cms'||path==='/cms/'){
  try{await cmsAdmin(request,env)}catch(error){if(error.status===401)return new Response(null,{status:302,headers:{Location:'/login','Cache-Control':'no-store'}});throw error}
  return new Response(request.method==='HEAD'?null:cmsHtml,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob: https:; frame-src 'self' about:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"}});
 }
 if(!path.startsWith('/api/cms'))return null;
 const u=await cmsAdmin(request,env);if(!['GET','HEAD'].includes(request.method))await writeGuard(request,env,u);else await session(request,env,u);
 let {data,version}=await cmsState(env);
 if(path==='/api/cms'&&request.method==='GET')return json({data,version,baseline:cmsContent.baseline,pages:Object.values(cmsContent.pages).map(({path,name,fields})=>({path,name,fields}))});
 if(path==='/api/cms/preview'&&request.method==='GET'){
  const page=url.searchParams.get('page')||'/';if(!cmsContent.pages[page])fail('Siden findes ikke.',404);
  return new Response(cmsRender(page,data.draft,url.origin,true),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex','Content-Security-Policy':"sandbox allow-same-origin; default-src 'none'; img-src 'self' data: https:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; media-src https:; base-uri 'self'; form-action 'none'"}});
 }
 if(path==='/api/cms/upload'&&request.method==='POST'){
  if(!env.BUCKET)fail('Mediebiblioteket er ikke tilsluttet.',503);if(data.media.length>=100)fail('Mediebiblioteket har nået 100 billeder.',413);
  const reader=request.body?.getReader();if(!reader)fail('Vælg et billede.');const chunks=[];let length=0;while(true){const r=await reader.read();if(r.done)break;length+=r.value.length;if(length>5000000){await reader.cancel();fail('Billedet må højst fylde 5 MB.',413)}chunks.push(r.value)}
  const bytes=new Uint8Array(length);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}
  let ext;if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)ext='jpg';else if([137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))ext='png';else if(new TextDecoder().decode(bytes.slice(0,6)).match(/^GIF8[79]a$/))ext='gif';else if(new TextDecoder().decode(bytes.slice(0,4))==='RIFF'&&new TextDecoder().decode(bytes.slice(8,12))==='WEBP')ext='webp';else fail('Brug JPG, PNG, WebP eller GIF. SVG og andre filer understøttes ikke.',415);
  const id=crypto.randomUUID()+'.'+ext,src='/cms-media/'+id;await env.BUCKET.put('website-media/'+id,bytes);
  const name=decodeURIComponent(request.headers.get('x-file-name')||'Billede').slice(0,120);data.media.unshift({src,name,date:now(),author:u.name,size:length});
  const saved=await cmsWrite(env,u,data,version,'upload');return json({...saved,src});
 }
 if(request.method!=='POST')return json({error:'Metoden er ikke understøttet.'},405);
 const body=await readBody(request,120000);if(Number(body.version)!==version)fail('Der findes en nyere version. Genindlæs CMS’et; dine ændringer bevares i editoren.',409);
 if(data.baseline!==cmsContent.baseline&&Object.keys(data.draft).length)fail('Hjemmesidens skabelon er ændret. Kontakt support før udgivelse.',409);
 if(path==='/api/cms/draft'){
  data.draft=cmsValidate(body.overrides);data.baseline=cmsContent.baseline;data.review=null;cmsSnapshot(data,u,'Kladde gemt');
 }else if(path==='/api/cms/restore'){
  const revision=data.history.find(h=>h.id===body.id);if(!revision)fail('Versionen findes ikke.',404);data.draft=cmsValidate(revision.overrides);data.review=null;cmsSnapshot(data,u,'Historisk version gendannet som kladde');
 }else if(path==='/api/cms/review'){
  data.review={token:secretToken(),hash:await digest(JSON.stringify(data.draft)),user:u.id,date:now()};
 }else if(path==='/api/cms/publish'){
  if(!data.review||body.reviewToken!==data.review.token||data.review.user!==u.id||data.review.hash!==await digest(JSON.stringify(data.draft))||data.review.date+1800000<now())fail('Se først den aktuelle kladde i forhåndsvisningen.',409);
  data.live=structuredClone(data.draft);data.publishedAt=now();data.publishedBy=u.name;data.review=null;cmsSnapshot(data,u,'Publiceret');
 }else fail('Handlingen findes ikke.',404);
 return json(await cmsWrite(env,u,data,version,path.split('/').at(-1)));
}
