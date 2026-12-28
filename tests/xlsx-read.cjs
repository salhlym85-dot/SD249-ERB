// Rows of a downloaded list (.xlsx) from its headings down, as text.
const fs=require('node:fs'),zlib=require('node:zlib');
function entry(buf,name){
  for(let i=buf.indexOf('PK\x01\x02');i>=0;i=buf.indexOf('PK\x01\x02',i+4)){
    const n=buf.readUInt16LE(i+28),at=buf.readUInt32LE(i+42);
    if(buf.toString('utf8',i+46,i+46+n)!==name)continue;
    const start=at+30+buf.readUInt16LE(at+26)+buf.readUInt16LE(at+28),data=buf.subarray(start,start+buf.readUInt32LE(i+20));
    return (buf.readUInt16LE(i+10)?zlib.inflateRawSync(data):data).toString('utf8');
  }
  throw Error(name+' not found');
}
const unxml=s=>s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&amp;/g,'&');
module.exports=file=>{
  const buf=fs.readFileSync(file),head=Number(/name="SumouListHeader"[^>]*>(\d+)</.exec(entry(buf,'xl/workbook.xml'))[1]);
  return [...entry(buf,'xl/worksheets/sheet1.xml').matchAll(/<row r="(\d+)"[^>]*>(.*?)<\/row>/g)].filter(m=>Number(m[1])>=head)
    .map(m=>[...m[2].matchAll(/<c [^>]*?(?:\/>|>(.*?)<\/c>)/g)].map(c=>unxml((/<(?:t|v)[^>]*>([^<]*)</.exec(c[1]||'')||[])[1]||'')));
};
