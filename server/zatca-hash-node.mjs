// Node-only canonicalization provider: the actual Worker runtime does not yet
// have a verified compatible C14N 1.1 provider. Do not use a fallback hash.
import {createHash} from 'node:crypto';
import {XmlDocument,ParseOption,XmlC14NMode} from 'libxml2-wasm';
import ubl from './zatca-ubl.js';
export function canonicalizeInvoice(xml){
 if(typeof xml!=='string'||Buffer.byteLength(xml,'utf8')>16*1024*1024||/<!\s*(DOCTYPE|ENTITY)\b/i.test(xml))throw Error('Unsafe or oversized invoice XML');
 const doc=XmlDocument.fromString(xml,{option:ParseOption.XML_PARSE_NO_XXE|ParseOption.XML_PARSE_NONET});
 try{
  const ns=ubl.NS;if(!doc.get('/ubl:Invoice',ns))throw Error('UBL Invoice root required');
  for(const expression of ['/ubl:Invoice/ext:UBLExtensions','/ubl:Invoice/cac:AdditionalDocumentReference[cbc:ID="QR"]','/ubl:Invoice/cac:Signature'])
   for(const node of doc.find(expression,ns))node.remove();
  return doc.canonicalizeToString({mode:XmlC14NMode.XML_C14N_1_1,withComments:false});
 }finally{doc.dispose();}
}
export function invoiceHash(xml){return createHash('sha256').update(canonicalizeInvoice(xml),'utf8').digest('base64');}
