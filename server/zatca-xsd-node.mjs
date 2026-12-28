// Offline UBL 2.1 schema validation. The schema set is the exact pinned OASIS
// release; external schema or entity references are never loaded from invoices.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {XmlDocument,ParseOption,XsdValidator,xmlRegisterInputProvider} from 'libxml2-wasm';
const manifest=JSON.parse(readFileSync(new URL('./zatca-ubl-xsd-manifest.json',import.meta.url),'utf8'));
const ORIGIN='file:///zatca-pinned-ubl-2.1/';
const MAIN='xsd/maindoc/UBL-Invoice-2.1.xsd';
let compiled;
export function makeValidator(folder){
 const data=new Map();
 for(const [relative,hash] of Object.entries(manifest)){
  const b=readFileSync(join(folder,relative));if(createHash('sha256').update(b).digest('hex')!==hash)throw Error('Unverified UBL schema: '+relative);data.set(ORIGIN+relative,b);
 }
 if(!compiled){
  // Only serve the known 14 pinned schema URLs, never file:// or network.
  const handles=new Map();let next=1;
  if(!xmlRegisterInputProvider({match:url=>data.has(url),open(url){if(!data.has(url))return undefined;const fd=next++;handles.set(fd,{bytes:data.get(url),offset:0});return fd;},read(fd,buffer){const handle=handles.get(fd);if(!handle)return -1;const n=Math.min(buffer.byteLength,handle.bytes.length-handle.offset);buffer.set(handle.bytes.subarray(handle.offset,handle.offset+n));handle.offset+=n;return n;},close:fd=>handles.delete(fd)}))throw Error('Unable to install restricted UBL schema loader');
  const schema=XmlDocument.fromString(data.get(ORIGIN+MAIN).toString('utf8'),{url:ORIGIN+MAIN,option:ParseOption.XML_PARSE_NO_XXE|ParseOption.XML_PARSE_NONET});
  try{compiled=XsdValidator.fromDoc(schema);}finally{schema.dispose();}
 }
 return xml=>{
  if(typeof xml!=='string'||Buffer.byteLength(xml,'utf8')>16*1024*1024||/<!\s*(DOCTYPE|ENTITY)\b/i.test(xml))throw Error('Unsafe or oversized invoice XML');
  const doc=XmlDocument.fromString(xml,{option:ParseOption.XML_PARSE_NO_XXE|ParseOption.XML_PARSE_NONET});
  try{compiled.validate(doc);return {validator:'OASIS-UBL-2.1-XSD',status:'PASS'};}finally{doc.dispose();}
 };
}
