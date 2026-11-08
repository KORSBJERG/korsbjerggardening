// Keep the existing interactive features connected to the elements the CMS edits.
export function cmsFrontAdapter(source){
 source=source.replace(/const movie='https:\/\/video\.wixstatic\.com\/[^']+';/,"const movie=document.getElementById('heroVideo').dataset.src;");
 source=source.replace(/const gallery=\[[^\]]+\];/,"const gallery=all('[data-gallery] img').map(image=>image.src);");
 source=source.replace("const link='mailto:Gardening@Korsbjerg.dk?subject='","const contactEmail=document.querySelector('a[href^=\"mailto:\"]')?.getAttribute('href')||'mailto:Gardening@Korsbjerg.dk';const link=contactEmail+'?subject='");
 return source;
}
