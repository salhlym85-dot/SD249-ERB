import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import artifact from '../server/zatca-returned-artifact.js';
import builder from '../server/zatca-ubl.js';
import storage from '../server/zatca-store.js';
import {invoiceHash} from '../server/zatca-hash-node.mjs';
// Explicit synthetic fixture testing structural association only.
// The dummy stamp and QR signature are NOT official clearance evidence.
const identity={uuid:randomUUID(),icv:1,pih:storage.INITIAL_PIH,issueDate:'2026-12-28',issueTime:'12:00:00'};
const p={name:'شركة اختبار',vatNo:'300000000000003',idScheme:'CRN',idNumber:'1234567890',street:'Synthetic street',building:'1234',district:'Test district',postal:'34425',city:'الخبر',country:'SA'};
const source={businessNumber:'TEST-ARTIFACT',documentType:'388',flags:{thirdParty:false,nominal:false,exported:false,summary:false,selfBilled:false},seller:p,buyer:p,supplyDate:'2026-12-28',financial:{lines:[{description:'Synthetic rental',unitCode:'HUR',quantity:'100',unitPrice:'850',category:'S',rate:'15'}]},storedTotals:{net:'85000.00',vat:'12750.00',total:'97750.00'}};
const xml=builder.generate(source,identity).xml,hash=invoiceHash(xml);
const expected={business_number:source.businessNumber,uuid:identity.uuid,document_type:source.documentType,icv:1,pih:identity.pih,invoice_hash:hash,issue_date:identity.issueDate,issue_time:identity.issueTime};
const tlv=values=>Buffer.concat(values.map((x,i)=>{const b=Buffer.isBuffer(x)?x:Buffer.from(x,'utf8');return Buffer.concat([Buffer.from([i+1,b.length]),b])})).toString('base64');
const fixture=['شركة اختبار',p.vatNo,'2026-12-28T09:00:00Z','97750.00','12750.00',Buffer.from(hash,'base64'),Buffer.from('dummy signature'),Buffer.from('dummy public key')];
const stamp='<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignatureValue>c3ludGhldGlj</ds:SignatureValue></ds:Signature></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>';
const ref=qr=>'<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">'+qr+'</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>';
const qr=tlv(fixture),returned=xml.replace('<cbc:ProfileID>',stamp+ref(qr)+'<cbc:ProfileID>'),bytes=Buffer.from(returned,'utf8');
assert.equal(invoiceHash(returned),hash);
const result=artifact.inspect(bytes,expected,invoiceHash);
assert.equal(result.structuralAssociation,'PASS');assert.deepEqual(result.xmlBytes,bytes);assert.equal(result.qrPayload,qr);assert.equal(result.invoiceHash,hash);assert.equal(result.integrityHash,createHash('sha256').update(bytes).digest('hex'));assert.equal(result.signatureVerified,false);assert.equal(result.officialClearanceVerified,false);
assert.deepEqual(artifact.decodeBase64(bytes.toString('base64')),bytes);
const wrapped=Buffer.from(returned.replace('c3ludGhldGlj','c3lu\n  dGhl\r\n dGlj'));
assert.deepEqual(artifact.inspect(wrapped,expected,invoiceHash).xmlBytes,wrapped);
assert.throws(()=>artifact.decodeBase64('c3lu\n dGhldGlj'),/Invalid encoded/);
const inspect=x=>artifact.inspect(Buffer.from(x),expected,invoiceHash);
assert.throws(()=>inspect(xml),/Missing or ambiguous QR/);
assert.throws(()=>inspect(returned.replace(stamp,'')),/Missing or ambiguous UBLExtensions/);
assert.throws(()=>inspect(returned.replace('TEST-ARTIFACT','OTHER')),/identity differs/);
assert.throws(()=>inspect(returned.replace('85000.00','85001.00')),/hash differs/);
assert.throws(()=>inspect(returned.replace(ref(qr),ref(qr)+ref(qr))),/ambiguous QR/);
for(const [i,value] of [[0,'Different seller'],[1,'300000000000013'],[2,'2026-12-28T10:00:00Z'],[3,'97750.01'],[4,'12750.01'],[5,Buffer.alloc(32)]]){
 const changed=[...fixture];changed[i]=value;assert.throws(()=>inspect(returned.replace(qr,tlv(changed))),/differ/);
}
assert.throws(()=>inspect(returned.replace(qr,tlv([...fixture,'unexpected tag9']))),/tags 1–8/);
assert.throws(()=>inspect(returned.replace(qr,Buffer.from([1,255,2]).toString('base64'))),/Invalid or duplicate QR/);
assert.throws(()=>inspect('<!DOCTYPE a [<!ENTITY a SYSTEM "file:///etc/passwd">]><a>&a;</a>'),/Unsafe XML/);
assert.throws(()=>artifact.decodeBase64('not base64'),/Invalid encoded/);
console.log('PASS synthetic returned XML structure/association checks, exact bytes, QR extraction and antitampering; no claim of signature or official clearance validation.');
