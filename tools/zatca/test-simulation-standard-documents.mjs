import assert from 'node:assert/strict';
import {buildStandardDocuments,verifyStandardDocuments} from './simulation-standard-documents.mjs';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';
import store from '../../server/zatca-store.js';
const schema=process.env.ZATCA_UBL_XSD_DIR;
assert.ok(schema,'Pinned schema directory required');
const seller={name:'Synthetic Company',vatNo:'300000000000003',idScheme:'700',idNumber:'7000000001',street:'Imaginary Street',building:'1234',additional:'1234',district:'Imaginary District',city:'Riyadh',postal:'12345',region:'Riyadh',country:'SA'};
const r=buildStandardDocuments(seller,schema);
assert.deepEqual(r.documents.map(x=>x.documentType),['388','383','381']);
assert.deepEqual(r.documents.map(x=>x.total),['97750.00','977.50','9775.00']);
assert.deepEqual(r.documents.map(x=>x.icv),[1,2,3]);
assert.deepEqual(r.documents.map(x=>x.pih),[store.INITIAL_PIH,r.documents[0].invoiceHash,r.documents[1].invoiceHash]);
for(const d of r.documents){
 const xml=Buffer.from(d.invoice,'base64').toString('utf8');
 assert.equal(invoiceHash(xml),d.invoiceHash);
 if(d.documentType!=='388')assert.ok(xml.includes(r.documents[0].businessNumber));
 assert.ok(xml.includes('300000000000013'));
 assert.ok(xml.includes('SIMULATION ONLY'));
}
assert.ok(verifyStandardDocuments(r,seller,schema));
const changed=structuredClone(r);changed.documents[0].invoiceHash=changed.documents[1].invoiceHash;
assert.throws(()=>verifyStandardDocuments(changed,seller,schema));
assert.throws(()=>verifyStandardDocuments(r,{...seller,name:'Other company'},schema));
assert.throws(()=>buildStandardDocuments({...seller,vatNo:'BAD'},schema));
assert.throws(()=>buildStandardDocuments({...seller,bankAccount:'unexpected'},schema));
assert.throws(()=>buildStandardDocuments(seller,schema,{uuid:()=>r.documents[0].uuid}));
console.log('PASS three offline standard capability documents, exact decimal totals, pinned XSD and C14N1.1, note references, ICV/PIH chain and invalid seller/duplicate UUID denial');
