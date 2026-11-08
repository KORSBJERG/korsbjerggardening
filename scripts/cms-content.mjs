import {createHash} from 'node:crypto';
const text=s=>s.replace(/<br\s*\/?\s*>/gi,'\n').replace(/<[^>]+>/g,'').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').trim();
export function prepareCms(documents){
 const pages={};
 for(const [path,document] of Object.entries(documents)){
  const fields=[];let count=0;
  const add=(kind,value,label,attr)=>{const id='f'+count++;fields.push({id,kind,value,label:label||value.slice(0,62),...(attr?{attr}:{})});return id};
  let template=document.split(/(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)/gi).map(part=>/^<(script|style)\b/i.test(part)?part:part.replace(/<(h[1-3]|p|li|summary)\b([^>]*)>([\s\S]*?)<\/\1>/gi,(all,tag,attrs,inner)=>{
   if(/<(?:a|button|input|img|svg|ul|ol)\b/i.test(inner)||!text(inner)||/id="(?:formFeedback|serviceBody|confirmText)"/.test(attrs))return all;
   const value=text(inner),id=add('text',value,tag.toUpperCase()+' · '+value.slice(0,55));return '<'+tag+attrs+' data-cms-text="'+id+'">'+inner+'</'+tag+'>';
  }).replace(/<a\b([^>]*\shref="([^"]*)"[^>]*)>([\s\S]*?)<\/a>/gi,(all,attrs,href,inner)=>{
   if(!/^(?:https:\/\/|mailto:|tel:|\/|#)/.test(href)||href.startsWith('//'))return all;
   const id=add('link',href,'Link · '+(text(inner)||href).slice(0,55),'href');let marker=' data-cms-link="'+id+'"';
   if(!/<[^>]+>/.test(inner)&&text(inner))marker+=' data-cms-anchor="'+add('text',text(inner),'Linktekst · '+text(inner).slice(0,45))+'"';
   return '<a'+attrs+marker+'>'+inner+'</a>';
  }).replace(/<(img|video)\b([^>]*)>/gi,(all,tag,attrs)=>{
   const attr=tag==='video'?'data-src':'src',match=attrs.match(new RegExp('(?:^|\\s)'+attr+'="([^"]+)"'));if(!match||match[1].startsWith('/brand-logo'))return all;
   const id=add(tag==='video'?'video':'image',match[1],tag==='video'?'Videosekvens':'Billede '+(fields.filter(f=>f.kind==='image').length+1),attr);
   let extra=' data-cms-media="'+id+'"';const alt=attrs.match(/\salt="([^"]*)"/);if(tag==='img'&&alt)extra+=' data-cms-alt="'+add('alt',text(alt[1]),'Billedbeskrivelse')+'"';
   const poster=attrs.match(/\sposter="([^"]+)"/);if(tag==='video'&&poster)extra+=' data-cms-poster="'+add('image',poster[1],'Forsidebillede til video','poster')+'"';return '<'+tag+attrs+extra+'>';
  })).join('');
  template=template.replace(/<title>([^<]*)<\/title>/i,(all,value)=>'<title data-cms-title="'+add('seo',text(value),'SEO · Sidetitel')+'">'+value+'</title>');
  template=template.replace(/<meta\s+name="description"\s+content="([^"]*)"[^>]*>/i,(all,value)=>all.replace('>',' data-cms-description="'+add('seo',text(value),'SEO · Beskrivelse')+'">'));
  pages[path]={path,name:path==='/'?'Forside':text(document.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||path),fields,template};
 }
 return {pages,baseline:createHash('sha256').update(JSON.stringify(Object.values(pages).map(p=>p.fields))).digest('hex')};
}
