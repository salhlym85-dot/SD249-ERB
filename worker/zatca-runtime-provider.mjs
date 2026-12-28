import {createHash} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {XmlDocument,ParseOption,XmlC14NMode,XsdValidator,xmlRegisterInputProvider} from '../generated/zatca-runtime/vendor/index.mjs';
import {xsdEntries} from '../generated/zatca-runtime/schemas.mjs';
const ORIGIN='file:///zatca-pinned-ubl-2.1/';
const MAIN='xsd/maindoc/UBL-Invoice-2.1.xsd';
const NS=Object.freeze({ubl:'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',cbc:'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',cac:'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',ext:'urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2'});
let compiled,failed;
const ensureSafe=xml=>{if(typeof xml!=='string'||Buffer.byteLength(xml,'utf8')>16*1024*1024||/<!\s*(DOCTYPE|ENTITY)\b/i.test(xml))throw Error('Unsafe or oversized invoice XML');};
export function prepareValidator(){
 if(compiled)return;
 if(failed)throw Error('UBL validator initialization failed');
 try{
 const data=new Map();
 for(const [relative,hash,src] of xsdEntries){const b=new Uint8Array(src);if(createHash('sha256').update(b).digest('hex')!==hash)throw Error('Unverified UBL schema: '+relative);data.set(ORIGIN+relative,b);}
 const handles=new Map();let next=1;
 if(!xmlRegisterInputProvider({match:url=>data.has(url),open(url){if(!data.has(url))return undefined;const fd=next++;handles.set(fd,{bytes:data.get(url),offset:0});return fd;},read(fd,buffer){const handle=handles.get(fd);if(!handle)return -1;const n=Math.min(buffer.byteLength,handle.bytes.length-handle.offset);buffer.set(handle.bytes.subarray(handle.offset,handle.offset+n));handle.offset+=n;return n;},close:fd=>handles.delete(fd)}))throw Error('Unable to install restricted UBL schema loader');
 const schema=XmlDocument.fromString(new TextDecoder().decode(data.get(ORIGIN+MAIN)),{url:ORIGIN+MAIN,option:ParseOption.XML_PARSE_NO_XXE|ParseOption.XML_PARSE_NONET});
 try{compiled=XsdValidator.fromDoc(schema);}finally{schema.dispose();}
 }catch(e){failed=true;throw e;}
}
export function validate(xml){
 ensureSafe(xml);prepareValidator();
 const doc=XmlDocument.fromString(xml,{option:ParseOption.XML_PARSE_NO_XXE|ParseOption.XML_PARSE_NONET});
 try{compiled.validate(doc);return {validator:'OASIS-UBL-2.1-XSD',status:'PASS'};}finally{doc.dispose();}
}
export function canonicalizeInvoice(xml){
 ensureSafe(xml);const doc=XmlDocument.fromString(xml,{option:ParseOption.XML_PARSE_NO_XXE|ParseOption.XML_PARSE_NONET});
 try{
  if(!doc.get('/ubl:Invoice',NS))throw Error('UBL Invoice root required');
  for(const expression of ['/ubl:Invoice/ext:UBLExtensions','/ubl:Invoice/cac:AdditionalDocumentReference[cbc:ID="QR"]','/ubl:Invoice/cac:Signature'])
   for(const node of doc.find(expression,NS))node.remove();
  return doc.canonicalizeToString({mode:XmlC14NMode.XML_C14N_1_1,withComments:false});
 }finally{doc.dispose();}
}
export function invoiceHash(xml){return createHash('sha256').update(canonicalizeInvoice(xml),'utf8').digest('base64');}
