'use strict';
// Structural association checks for bytes received from a future authoritative
// clearance response. This module deliberately DOES NOT verify the authority's
// signature/certificate trust or classify any HTTP response as CLEARED.
// No production response path may finalize a fiscal document until the current
// official SDK/API and signature validation requirements are verified.
const {DOMParser}=require('@xmldom/xmldom');
const {Buffer}=require('node:buffer');
const {createHash,timingSafeEqual}=require('node:crypto');
const {decimal,rounded}=require('./zatca-money');
const {NS}=require('./zatca-ubl');
const DS='http://www.w3.org/2000/09/xmldsig#';
const fail=(reason)=>{throw Object.assign(Error(reason),{rule:'ZATCA_ARTIFACT_ASSOCIATION'});};
const elements=(n,ns,local)=>Array.from(n?.childNodes||[]).filter(x=>x.nodeType===1&&x.namespaceURI===ns&&x.localName===local);
function exactly(n,ns,local){const x=elements(n,ns,local);if(x.length!==1)fail('Missing or ambiguous '+local);return x[0];}
const basic=(n,name)=>exactly(n,NS.cbc,name).textContent.trim();
const agg=(n,name)=>exactly(n,NS.cac,name);
function decodeBase64(value,max=2000000){
 if(typeof value!=='string'||!value.length||value.length>Math.ceil(max/3)*4||!(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)))fail('Invalid encoded artifact');
 const bytes=Buffer.from(value,'base64');if(!bytes.length||bytes.length>max||bytes.toString('base64')!==value)fail('Invalid encoded artifact');return bytes;
}
function strictBytes(value){
 if(!(value instanceof Uint8Array)&&!(value instanceof ArrayBuffer))fail('Exact cleared XML bytes required');
 const bytes=Buffer.from(value instanceof ArrayBuffer?new Uint8Array(value):value);
 if(!bytes.length||bytes.length>2000000)fail('Invalid cleared XML size');return bytes;
}
function utf8(bytes){try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{fail('Invalid UTF-8 artifact');}}
function tlv(qr){
 // Security Features Implementation Standards v1.2 §§4.1, Table3:
 // QR Base64 up to 700 chars, one-byte tag/length, standard tags 1–8.
 const raw=decodeBase64(qr,525);if(qr.length>700)fail('QR exceeds official size limit');
 const values=new Map();let i=0,expected=1;
 while(i<raw.length){
  if(i+2>raw.length)fail('Truncated QR tag');
  const tag=raw[i++],len=raw[i++];
  if(tag!==expected++||!len||i+len>raw.length)fail('Invalid or duplicate QR field');
  values.set(tag,raw.subarray(i,i+len));i+=len;
 }
 if(values.size!==8)fail('Standard invoice QR must contain tags 1–8');
 if(values.get(6).length!==32)fail('QR invoice hash is not a SHA-256 value');
 return values;
}
function amount(value,label){try{return rounded(decimal(value,label,2));}catch{fail('Invalid monetary amount: '+label);}}
function issueStamp(issueDate,issueTime){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(issueDate)||!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\dZ?$/.test(issueTime))fail('Invalid issue timestamp');
 const millis=Date.parse(issueDate+'T'+issueTime+(issueTime.endsWith('Z')?'':'+03:00'));if(!Number.isFinite(millis))fail('Invalid issue timestamp');return millis;
}
function inspectInner(xmlBytes,expected,canonicalHash,isolatedAdvance=false){
 const bytes=strictBytes(xmlBytes),xml=utf8(bytes);
 if(/<!\s*(DOCTYPE|ENTITY)\b/i.test(xml))fail('Unsafe XML declaration');
 if(typeof canonicalHash!=='function')fail('A verified canonicalization provider is required');
 let doc;try{doc=new DOMParser({onError:(_level,message)=>{throw Error(message);}}).parseFromString(xml,'application/xml');}catch{fail('Malformed cleared XML');}
 const root=doc.documentElement;if(!root||root.namespaceURI!==NS.ubl||root.localName!=='Invoice')fail('Expected a UBL Invoice document');
 const number=basic(root,'ID'),uuid=basic(root,'UUID'),kind=basic(root,'InvoiceTypeCode'),issueDate=basic(root,'IssueDate'),issueTime=basic(root,'IssueTime');
 if(number!==expected.business_number||uuid!==expected.uuid||kind!==expected.document_type||issueDate!==expected.issue_date||issueTime!==expected.issue_time)fail('Returned fiscal identity differs from the submitted document');
 if(!['388','381','383',...(isolatedAdvance?['386']:[])].includes(kind)||!exactly(root,NS.cbc,'InvoiceTypeCode').getAttribute('name').startsWith('01'))fail('Not a supported standard fiscal document');
 const references=elements(root,NS.cac,'AdditionalDocumentReference'),byId=id=>{
  const nodes=references.filter(n=>basic(n,'ID')===id);if(nodes.length!==1)fail('Missing or ambiguous '+id+' reference');return nodes[0];
 };
 const icv=basic(byId('ICV'),'UUID'),pih=basic(agg(byId('PIH'),'Attachment'),'EmbeddedDocumentBinaryObject');
 if(icv!==String(expected.icv)||pih!==expected.pih)fail('Returned sequence or previous hash differs');
 const actualHash=canonicalHash(xml),expectedHash=decodeBase64(expected.invoice_hash,32),actualHashBytes=decodeBase64(actualHash,32);
 if(expectedHash.length!==32||actualHashBytes.length!==32||!timingSafeEqual(expectedHash,actualHashBytes))fail('Returned document hash differs from the submitted document');
 const q=exactly(agg(byId('QR'),'Attachment'),NS.cbc,'EmbeddedDocumentBinaryObject');
 if(q.getAttribute('mimeCode')!=='text/plain')fail('Unexpected QR content type');
 const qr=q.textContent.trim(),tags=tlv(qr);
 if(!timingSafeEqual(tags.get(6),expectedHash))fail('Returned QR refers to a different invoice hash');
 const seller=agg(agg(root,'AccountingSupplierParty'),'Party'),name=basic(agg(seller,'PartyLegalEntity'),'RegistrationName'),vatNo=basic(agg(seller,'PartyTaxScheme'),'CompanyID');
 if(utf8(tags.get(1))!==name||utf8(tags.get(2))!==vatNo)fail('Returned QR seller identity differs');
 const timestamp=utf8(tags.get(3));
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(timestamp)||Date.parse(timestamp)!==issueStamp(issueDate,issueTime))fail('Returned QR timestamp differs');
 const total=basic(agg(root,'LegalMonetaryTotal'),'TaxInclusiveAmount');
 const taxes=elements(root,NS.cac,'TaxTotal').filter(n=>elements(n,NS.cac,'TaxSubtotal').length>0);
 if(taxes.length!==1)fail('Missing or ambiguous invoice VAT total');
 const vat=basic(taxes[0],'TaxAmount');
 if(amount(utf8(tags.get(4)),'QR total')!==amount(total,'XML total')||amount(utf8(tags.get(5)),'QR VAT')!==amount(vat,'XML VAT'))fail('Returned QR financial amounts differ');
 const extension=exactly(root,NS.ext,'UBLExtensions'),signatureValues=Array.from(extension.getElementsByTagNameNS(DS,'SignatureValue'));
 if(signatureValues.length!==1)fail('Missing or ambiguous cryptographic stamp');
 // Only structural presence is confirmed here. Do not compare tag 7/8 bytes
 // with a guessed encoding or claim authenticity; official verification is a separate gate.
 // XML Schema base64Binary allows XML whitespace (e.g. XMLSec line wrapping).
 // Parse the signature value without changing the original returned XML bytes.
 decodeBase64(signatureValues[0].textContent.replace(/[ \t\r\n]/g,''),1024);
 return {xmlBytes:bytes,qrPayload:qr,integrityHash:createHash('sha256').update(bytes).digest('hex'),invoiceHash:actualHash,structuralAssociation:'PASS',signatureVerified:false,officialClearanceVerified:false};
}
function inspect(xmlBytes,expected,canonicalHash){return inspectInner(xmlBytes,expected,canonicalHash);}
function inspectIsolatedAdvance(xmlBytes,expected,canonicalHash){
 if(process.env.NODE_ENV!=='test'||!['sandbox','simulation'].includes(expected?.environment)||expected.document_type!=='386')fail('Advance artifact association is isolated test only');
 const snap=JSON.parse(expected.snapshot_json||'{}');
 if(snap.isolatedTestOnly!==true||snap.officialClearanceVerified!==false||!snap.recognitionBinding?.sourceId||!snap.erpAnchor)fail('Bound isolated advance snapshot required');
 return inspectInner(xmlBytes,expected,canonicalHash,true);
}
module.exports={inspect,inspectIsolatedAdvance,decodeBase64};
