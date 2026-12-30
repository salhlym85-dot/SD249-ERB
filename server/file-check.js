/* Checks what an uploaded file really is, from its content. Nothing here opens, renders or runs a file.
   Refuses: content that does not match its name, damaged or password-protected files, macros, embedded programs,
   PDF scripts and launch actions, Office files that load outside code, and the standard virus test file.
   This is a structural security check; it does not replace a virus scanner with virus signatures. */
'use strict';
const {Buffer}=require('node:buffer');
const zlib=require('node:zlib');
const {DOMParser}=require('@xmldom/xmldom');
const {types,extension,crc32}=require('../public/js/file-rules');
const no=code=>{throw Object.assign(Error(code),{reason:code});};
const EICAR=['X5O!P%@AP[4\\PZX54(P^)7CC)7}$','EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'].join('');
const program=/\.(?:exe|com|scr|bat|cmd|ps1|vbs?|js|jse|wsf|hta|msi|jar|lnk|dll|sh|apk|docm|xlsm|reg|cpl|pif)$/i;

/* ---- images ---- */
function png(b){
 if(b.length<57||b.readUInt32BE(12)!==0x49484452)no('image');
 let at=8,data=false;
 for(let first=true;;first=false){
  if(at+12>b.length)no('image');
  const n=b.readUInt32BE(at),kind=b.toString('latin1',at+4,at+8);
  if(at+12+n>b.length||!/^[A-Za-z]{4}$/.test(kind)||crc32(b.subarray(at+4,at+8+n))!==b.readUInt32BE(at+8+n))no('image');
  if(first){const w=b.readUInt32BE(at+8),h=b.readUInt32BE(at+12);if(!w||!h||w>30000||h>30000||w*h>2e8)no('image');}
  if(kind==='IDAT')data=true;
  at+=12+n;
  if(kind==='IEND')break;
 }
 if(!data)no('image');
}
function jpeg(b){
 let at=2,frame=false;
 for(;;){
  if(at+4>b.length||b[at]!==255)no('image');
  while(b[at+1]===255)at++;
  const m=b[at+1];
  if(m===1||m>=0xd0&&m<=0xd7){at+=2;continue;}
  if(m===0||m===0xd8||m===0xd9)no('image');
  const n=b.readUInt16BE(at+2);if(n<2||at+2+n>b.length)no('image');
  if(m>=0xc0&&m<=0xcf&&![0xc4,0xc8,0xcc].includes(m)){if(n<9||!b.readUInt16BE(at+7)||b.readUInt16BE(at+5)*b.readUInt16BE(at+7)>2e8)no('image');frame=true;}
  at+=2+n;
  if(m===0xda)break;
 }
 // The picture data has to run to its end mark; a half-finished upload has none.
 if(!frame||b.lastIndexOf(Buffer.from([255,0xd9]))<at)no('image');
}

/* ---- PDF ---- */
const plainNames=s=>s.replace(/#([0-9a-fA-F]{2})/g,(_,h)=>String.fromCharCode(parseInt(h,16)));
function unsafePdf(s){
 s=plainNames(s);
 return /\/(?:JavaScript|JS|Launch|RichMedia)(?![A-Za-z])/.test(s)||[...s.matchAll(/\/U?F\s*\(((?:\\.|[^\\)]){1,300})\)/g)].some(m=>program.test(m[1].replace(/\x00/g,'').trim()));
}
function pdf(b){
 const s=b.toString('latin1'),end=s.lastIndexOf('%%EOF');
 if(s.slice(0,1024).indexOf('%PDF-')<0||end<0||b.length-end>4096)no('pdf');
 const start=/startxref\s+(\d+)\s*$/.exec(s.slice(0,end).slice(-200)),head=s.indexOf('%PDF-');
 if(!start)no('pdf');
 const offset=Number(start[1]);
 const target=[offset,offset+head].map(o=>s.slice(Math.max(0,o),o+40)).find(x=>/^\s*(?:xref\b|\d+\s+\d+\s+obj\b)/.test(x));
 // Everything outside the packed streams: the document's structure and trailers.
 let outline='',at=0;const packed=[];
 for(;;){
  const m=s.indexOf('stream',at);if(m<0){outline+=s.slice(at);break;}
  const chunk=s.slice(at,m),lineBreak=/^(?:\r\n|\n|\r)/.exec(s.slice(m+6,m+8));
  const opens=!!lineBreak&&/>>(?:[\x00\t\f\r\n ]|%[^\r\n]*(?:\r\n|\n|\r))*$/.test(chunk);
  const from=m+6+(lineBreak?.[0].length||0);
  let close=opens?s.indexOf('endstream',from):-1;
  if(close<0){if(opens)no('pdf');outline+=s.slice(at,m+6);at=m+6;continue;}
  outline+=chunk+' ';
  // Names in PDF dictionaries can legally escape bytes with #xx (e.g. Obj#53tm).
  const dict=plainNames(chunk.slice(chunk.lastIndexOf('obj')+3));
  if(/\/ObjStm\b/.test(dict)){
   // Where the length is direct, respect it rather than treating matching bytes
   // inside the compressed stream as its end. For indirect lengths keep the
   // structural end marker and require successful complete decompression.
   const length=/\/Length\s+(\d+)\b(?!\s+\d+\s+R\b)/.exec(dict);
   let to=close;
   if(length){
    to=from+Number(length[1]);if(to>b.length||!/^[\x00\t\f\r\n ]*endstream\b/.test(s.slice(to,to+64)))no('pdf');
    close=s.indexOf('endstream',to);
   }
   packed.push([from,to,dict]);
  }
  at=close+9;
 }
 if(/\/Encrypt(?![A-Za-z])/.test(plainNames(outline)))no('locked');
 let budget=40*1024*1024;
 for(const [from,to,dict] of packed){
  // Object streams contain document structure, including possible actions.
  // Never accept an opaque or incompletely decoded object stream as checked.
  const filter=/\/Filter\b\s*(\[[^\]]*\]|\/[^\s/<>()\[\]{}%]+|\d+\s+\d+\s+R\b)/.exec(dict);
  if(/\/Filter\b/.test(dict)&&!filter)no('unsafe');
  const value=filter?.[1].replace(/[\s\[\]]/g,'')||'';
  if(filter&&!['','/FlateDecode','/Fl'].includes(value))no('unsafe');
  if(/\/Predictor\s+(?:[2-9]|[1-9]\d+)/.test(dict))no('unsafe');
  let raw=b.subarray(from,to);
  if(value){try{raw=zlib.inflateSync(raw,{maxOutputLength:budget});}catch{no('pdf');}}
  budget-=raw.length;if(budget<=0)no('unsafe');
  if(raw.indexOf(EICAR)>=0)no('unsafe');
  outline+=' '+raw.toString('latin1');
 }
 if(!target&&!/\btrailer\b/.test(outline)||!/\/Root\b/.test(outline)&&!/\/Catalog\b/.test(outline)||!/\/Type\s*\/Page(?![A-Za-z])/.test(plainNames(outline)))no('pdf');
 if(unsafePdf(outline))no('unsafe');
}

/* ---- Word and Excel, current format: a ZIP package ---- */
// Relationship types/attributes are XML values, so decode entities and
// character references before checking them. Refuse DTD/entity declarations,
// malformed or excessive metadata rather than silently skipping it.
function metadataXml(bytes){
 if(!bytes.length||bytes.length>4*1024*1024)no('unsafe');
 let s;
 if(bytes[0]===0xff&&bytes[1]===0xfe||bytes[0]===0x3c&&bytes[1]===0)s=bytes.toString('utf16le');
 else if(bytes[0]===0xfe&&bytes[1]===0xff||bytes[0]===0&&bytes[1]===0x3c){
  if(bytes.length%2)no('office');s=Buffer.from(bytes).swap16().toString('utf16le');
 }else s=bytes.toString('utf8');
 s=s.replace(/^\uFEFF/,'');
 if(/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(s))no('unsafe');
 try{return new DOMParser({onError:()=>no('office')}).parseFromString(s,'application/xml').documentElement;}
 catch(e){if(e.reason)throw e;no('office');}
}
function office(b,ext,limit={remaining:250*1024*1024,depth:0}){
 if(limit.depth>3)no('unsafe');
 let end=-1;
 for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(b.readUInt32LE(i)===0x06054b50){end=i;break;}
 if(end<0)no('office');
 const count=b.readUInt16LE(end+10),centralStart=b.readUInt32LE(end+16);let at=centralStart;
 if(!count||count===0xffff||at>=end||centralStart+b.readUInt32LE(end+12)>end)no('office');
 const names=new Set(),read=new Map();
 for(let i=0;i<count;i++){
  if(at+46>end||b.readUInt32LE(at)!==0x02014b50)no('office');
  const flags=b.readUInt16LE(at+8),method=b.readUInt16LE(at+10),sum=b.readUInt32LE(at+16),size=b.readUInt32LE(at+20),full=b.readUInt32LE(at+24);
  const n=b.readUInt16LE(at+28),centralName=b.subarray(at+46,at+46+n),name=centralName.toString('utf8').replace(/\\/g,'/').toLowerCase(),local=b.readUInt32LE(at+42);
  at+=46+n+b.readUInt16LE(at+30)+b.readUInt16LE(at+32);
  if(at>end)no('office');
  if(names.has(name)||name.startsWith('/')||/^[a-z]:|[\x00-\x1f]/i.test(name)||name.split('/').includes('..'))no('unsafe');
  names.add(name);if(flags&1)no('lockedOffice');
  if(local+30>centralStart||b.readUInt32LE(local)!==0x04034b50)no('office');
  const localNameLength=b.readUInt16LE(local+26),from=local+30+localNameLength+b.readUInt16LE(local+28);
  if(b.readUInt16LE(local+6)&1)no('lockedOffice');
  if(from>centralStart||from+size>centralStart||!centralName.equals(b.subarray(local+30,local+30+localNameLength))||
     flags!==b.readUInt16LE(local+6)||method!==b.readUInt16LE(local+8))no('office');
  if(!(flags&8)&&(sum!==b.readUInt32LE(local+14)||size!==b.readUInt32LE(local+18)||full!==b.readUInt32LE(local+22)))no('office');
  if(name.endsWith('/')&&full)no('office');
  const body=b.subarray(from,from+size);
  if(body.length!==size||full>120*1024*1024)no(body.length!==size?'office':'unsafe');
  if(full>limit.remaining)no('unsafe');
  limit.remaining-=full;
  // The limit stops an oversized archive; Cloudflare's decompressor needs room above the exact size.
  let out;try{out=method===0?body:method===8?zlib.inflateRawSync(body,{maxOutputLength:full+262144}):null;}catch{no('office');}
  if(!out||out.length!==full||crc32(out)!==sum)no('office');
  if(out.indexOf(EICAR)>=0)no('unsafe');
  if(/vbaproject|vbadata|\/activex\/|\/macrosheets\/|\/dialogsheets\/|\/oleobject|\.bin$/.test(name)&&!/printersettings|\/customproperty/.test(name))no('unsafe');
  if(/\/embeddings\//.test(name)){
   const embedded=/\.(xlsx|docx|pptx)$/.exec(name);
   if(!embedded||!starts(out,0x50,0x4b,3,4))no('unsafe');
   // Linked charts often contain a real embedded workbook. Validate such
   // packages recursively with one shared extraction budget and bounded depth.
   limit.depth++;try{office(out,'.'+embedded[1],limit);}catch(e){if(e.reason==='lockedOffice')throw e;no('unsafe');}finally{limit.depth--;}
  }
  if(program.test(name))no('unsafe');
  if(name==='[content_types].xml'||name.endsWith('.rels')){
   const root=metadataXml(out);if(!root)no('office');
   if(name==='[content_types].xml'){
    if(root.localName!=='Types')no('office');
    // Check decoded attributes rather than their raw XML spellings.
    for(const el of Array.from(root.getElementsByTagName('*')))if(/macroEnabled|vbaProject|activeX/i.test(el.getAttribute('ContentType')||''))no('unsafe');
    read.set(name,true);
   }else{
    if(root.localName!=='Relationships')no('office');
    for(const el of Array.from(root.getElementsByTagName('*')))if(el.localName==='Relationship'&&
      /^External$/i.test((el.getAttribute('TargetMode')||'').trim())&&
      /relationships\/(?:attachedTemplate|oleObject|frame|subDocument|control)$/i.test((el.getAttribute('Type')||'').trim()))no('unsafe');
   }
  }else if(name==='word/document.xml'||name==='xl/workbook.xml')read.set(name,out.length<40*1024*1024?out.toString('utf8'):'');
 }
 const main={'.docx':'word/document.xml','.xlsx':'xl/workbook.xml','.pptx':'ppt/presentation.xml'}[ext];
 if(!read.get('[content_types].xml')||!main||!names.has(main))no('office');
 if(/\bDDE(?:AUTO)?\b/.test((read.get('word/document.xml')||'').replace(/<(?!\/?w:instrText)[^>]*>/g,'').match(/<w:instrText[^>]*>[^<]*/g)?.join('')||''))no('unsafe');
}

/* ---- Word and Excel 97–2003: a compound file ---- */
function legacy(b,ext){
 const bad=()=>no('office');
 const shift=b.readUInt16LE(30),sector=1<<shift;if(![9,12].includes(shift)||b.length<sector*3)bad();
 const pos=n=>(n+1)*sector,fat=[],limit=Math.ceil(b.length/sector);
 const take=n=>{if(n>=limit||pos(n)+sector>b.length+sector)bad();for(let i=0;i<sector/4;i++){const p=pos(n)+i*4;fat.push(p+4<=b.length?b.readUInt32LE(p):0xffffffff);}};
 let left=b.readUInt32LE(44);if(!left||left>limit)bad();
 for(let i=0;i<109&&left>0;i++,left--)take(b.readUInt32LE(76+i*4));
 for(let d=b.readUInt32LE(68),guard=0;left>0;){
  if(d>=limit||guard++>limit)bad();
  for(let i=0;i<sector/4-1&&left>0;i++,left--)take(b.readUInt32LE(pos(d)+i*4));
  d=b.readUInt32LE(pos(d)+sector-4);
 }
 const chain=(n,size=Infinity)=>{const out=[];let got=0;for(const seen=new Set();n<0xfffffffa&&got<size;n=fat[n]){if(n===undefined||n>=limit||seen.has(n))bad();seen.add(n);const part=b.subarray(pos(n),pos(n)+sector);out.push(part);got+=part.length;}return Buffer.concat(out);};
 const dir=chain(b.readUInt32LE(48)),entries=[];
 for(let i=0;i+128<=dir.length;i+=128){const n=dir.readUInt16LE(i+64);if(n<2||n>64||!dir[i+66])continue;entries.push({kind:dir[i+66],name:dir.toString('utf16le',i,i+n-2),start:dir.readUInt32LE(i+116),size:dir.readUInt32LE(i+120)});}
 const find=(...names)=>entries.find(e=>names.includes(e.name.toLowerCase()));
 if(find('encryptedpackage'))no('lockedOffice');
 if(entries.some(e=>/^(?:macros|_vba_project.*|vba|dir|\x01ole10native|objectpool|mbd[0-9a-f]+)$/i.test(e.name)))no('unsafe');
 const main=ext==='.doc'?find('worddocument'):find('workbook','book');
 if(!main||main.size<32||main.size>b.length)bad();
 // Streams under 4096 bytes are kept together in the root entry's stream, in blocks of 64 bytes.
 const small=()=>{
  const root=entries.find(e=>e.kind===5);if(!root)bad();
  const area=chain(root.start,root.size),map=chain(b.readUInt32LE(60)),out=[];
  for(let n=main.start,left=main.size,guard=0;left>0;left-=64){if(guard++>64||(n+1)*64>area.length+63||n*4+4>map.length)bad();out.push(area.subarray(n*64,n*64+64));n=map.readUInt32LE(n*4);}
  return Buffer.concat(out);
 };
 const data=(main.size<b.readUInt32LE(56)?small():chain(main.start,main.size)).subarray(0,main.size);if(data.length<main.size)bad();
 if(ext==='.doc'){if(data.readUInt16LE(0)!==0xa5ec)bad();if(data.readUInt16LE(10)&0x100)no('lockedOffice');return;}
 if((data.readUInt16LE(0)&0xff)!==9)bad();
 for(let at=0;at+4<=data.length;){
  const id=data.readUInt16LE(at),n=data.readUInt16LE(at+2);if(at+4+n>data.length)bad();
  if(id===0x2f)no('lockedOffice');
  if(id===0x85&&n>=6&&[1,6].includes(data[at+9]))no('unsafe');
  if(id===0x0a)break;
  at+=4+n;
 }
}

const starts=(b,...x)=>b.length>x.length&&x.every((v,i)=>b[i]===v);
function kindOf(b){
 if(starts(b,0x89,0x50,0x4e,0x47,13,10,26,10))return 'png';
 if(starts(b,255,0xd8,255))return 'jpeg';
 if(starts(b,0x50,0x4b,3,4))return 'zip';
 if(starts(b,0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1))return 'ole';
 if(b.subarray(0,1024).indexOf('%PDF-')>=0)return 'pdf';
 return '';
}
/* Returns the file's type, or throws an error with .reason: a message code of file-rules.js. */
function check(bytes,name){
 const b=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength),ext=extension(name);
 if(!Object.hasOwn(types,ext))no('format');
 if(!b.length)no('empty');
 if(b.indexOf(EICAR)>=0)no('unsafe');
 const kind=kindOf(b);
 // A program or script with a document's name.
 if(!kind&&(starts(b,0x4d,0x5a)||starts(b,0x7f,0x45,0x4c,0x46)||/^\s*(?:#!|<\?php|<script|<html|<!doctype|<svg|@echo)/i.test(b.toString('latin1',0,256))))no('unsafe');
 const want={'.pdf':'pdf','.png':'png','.jpg':'jpeg','.jpeg':'jpeg','.docx':'zip','.xlsx':'zip','.doc':'ole','.xls':'ole'}[ext];
 const broken=ext==='.pdf'?'pdf':want==='png'||want==='jpeg'?'image':'office';
 try{
  if(want==='zip'&&kind==='ole'){legacy(b,ext==='.docx'?'.doc':'.xls');no('format');}
  if(kind!==want)no(kind?'format':broken);
  if(kind==='pdf')pdf(b);else if(kind==='png')png(b);else if(kind==='jpeg')jpeg(b);else if(kind==='zip')office(b,ext);else legacy(b,ext);
 }catch(e){if(e.reason)throw e;no(broken);}
 return types[ext];
}
module.exports={check,EICAR};
