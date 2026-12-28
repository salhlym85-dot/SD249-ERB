import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {DOMParser} from '@xmldom/xmldom';
import {createPrepaymentCandidate} from '../tools/zatca/local-prepayment-xml.mjs';
import store from '../server/zatca-store.js';
import builder from '../server/zatca-ubl.js';
import {invoiceHash} from '../server/zatca-hash-node.mjs';
const schemaDir=process.env.ZATCA_UBL_XSD_DIR||resolve('generated/zatca-runtime/schemas');
const options={isolatedTest:true,environment:'sandbox',schemaDir};
process.env.NODE_ENV='production';
assert.throws(()=>createPrepaymentCandidate(options),/synthetic test only/);
process.env.NODE_ENV='test';
assert.throws(()=>createPrepaymentCandidate({...options,environment:'production'}),/synthetic test only/);
assert.throws(()=>createPrepaymentCandidate({...options,isolatedTest:false}),/synthetic test only/);
const fixture=createPrepaymentCandidate(options);
const flags={thirdParty:false,nominal:false,exported:false,summary:false,selfBilled:false};
const seller={name:'شركة اختبار',vatNo:'300000000000003',idScheme:'CRN',idNumber:'1012345678',street:'شارع الاختبار',building:'1234',postal:'34425',district:'الخبر',city:'الخبر',country:'SA'};
const buyer={...seller,name:'عميل اختبار',vatNo:'311000000000013',idNumber:'1023456789'};
const source=(num,type,net,vat,total)=>({businessNumber:num,documentType:type,flags,seller,buyer,supplyDate:'2026-12-28',paymentMeans:'30',financial:{lines:[{description:'Synthetic equipment rental',unitCode:'HUR',quantity:'1',unitPrice:net,category:'S',rate:'15'}]},storedTotals:{net,vat,total}});
const id=(icv,pih=store.INITIAL_PIH)=>({uuid:randomUUID(),icv,pih,issueDate:'2026-12-28',issueTime:'12:00:00'});
const aInput=source('ADV-A','386','100.00','15.00','115.00');
const aIdentity=id(1);
const a=fixture.advance(aInput,aIdentity);
const b=fixture.advance(source('ADV-B','386','100.00','15.00','115.00'),id(2,a.invoiceHash));
assert.equal(a.validation.status,'PASS');assert.equal(b.validation.status,'PASS');assert.equal(a.invoiceHash,invoiceHash(a.xml));
const input=source('FINAL-1','388','1000.00','150.00','1150.00'),identity=id(3,b.invoiceHash);
const allocations=[{advanceId:a.id,category:'S',rate:'15.00',taxable:'50.00',vat:'7.50'},{advanceId:b.id,category:'S',rate:'15.00',taxable:'100.00',vat:'15.00'}];
const final=fixture.final(input,identity,allocations);
assert.equal(final.validation.status,'PASS');assert.equal(final.calculation.prepaid,'172.50');assert.equal(final.calculation.payable,'977.50');
assert.equal(final.calculation.net,'1000.00');assert.equal(final.calculation.vat,'150.00');assert.equal(final.calculation.total,'1150.00');
assert.deepEqual(final.prepayments.map(x=>x.amount),['57.50','115.00']);
const parser=new DOMParser(),{NS}=builder;
const get=(p,ns,name)=>Array.from(p.getElementsByTagNameNS(NS[ns],name));
assert.equal(get(parser.parseFromString(a.xml,'application/xml'),'cbc','InvoiceTypeCode')[0].textContent,'386');
const doc=parser.parseFromString(final.xml,'application/xml'),lines=get(doc,'cac','InvoiceLine');
assert.equal(lines.length,3);
for(const [i,line] of lines.slice(1).entries()){
 assert.equal(get(line,'cbc','InvoicedQuantity')[0].textContent,'0.00');
 assert.equal(get(line,'cbc','PriceAmount')[0].textContent,'0.00');
 assert.equal(get(line,'cbc','LineExtensionAmount')[0].textContent,'0.00');
 assert.equal(get(line,'cbc','DocumentTypeCode')[0].textContent,'386');
 assert.equal(get(line,'cac','DocumentReference')[0].getElementsByTagNameNS(NS.cbc,'ID')[0].textContent,['ADV-A','ADV-B'][i]);
 assert.equal(get(line,'cbc','TaxableAmount')[0].textContent,allocations[i].taxable);
 assert.equal(get(line,'cbc','TaxAmount')[0].textContent,'0.00');
 assert.equal(get(line,'cbc','TaxAmount')[1].textContent,allocations[i].vat);
}
assert.equal(final.invoiceHash,invoiceHash(final.xml));
assert.equal(final.officialClearanceVerified,false);assert.equal(final.customerDeliveryEnabled,false);assert.equal(final.sequenceConsumed,false);
// Changes to the returned object cannot change stored candidate evidence.
a.calculation.breakdown[0].taxable='999.00';a.xml='changed';
assert.equal(fixture.final(input,identity,allocations).invoiceHash,final.invoiceHash);
assert.throws(()=>fixture.final(input,identity,[{...allocations[0],taxable:'101.00',vat:'15.15'}]),/excessive/);
assert.throws(()=>fixture.final(input,identity,[{...allocations[0],vat:'7.49'}]),/VAT allocation/);
assert.throws(()=>fixture.final(input,identity,[{...allocations[0],rate:'5.00'}]),/mismatched/);
assert.throws(()=>fixture.final(input,identity,[{...allocations[0],advanceId:randomUUID()}]),/Unknown/);
assert.throws(()=>fixture.final(input,identity,[allocations[0],allocations[0]]),/Duplicate/);
assert.throws(()=>fixture.final({...input,buyer:{...buyer,vatNo:'322000000000023'}},identity,allocations),/parties differ/);
assert.throws(()=>fixture.final(input,{...identity,icv:2},allocations),/must precede/);
assert.throws(()=>fixture.final(input,{...identity,issueTime:'11:59:59'},allocations),/must precede/);
assert.throws(()=>fixture.final(source('SMALL','388','100.00','15.00','115.00'),identity,allocations),/exceed final/);
assert.throws(()=>createPrepaymentCandidate({...options,environment:'simulation'}).final(input,identity,allocations),/cross-environment/);
assert.throws(()=>fixture.advance(aInput,{...id(4)}),/Duplicate/);
assert.throws(()=>fixture.advance({...aInput,documentType:'388'},id(4)),/standard test/);
assert.throws(()=>builder.generate(aInput,aIdentity),/Unsupported standard document/);
assert.throws(()=>builder.generate({...input,financial:{...input.financial,prepayments:final.prepayments}},identity),/not enabled/);
// Mixed taxable and zero-rated advance, with exact category eligibility.
const mixed=structuredClone(source('ADV-MIX','386','100.00','7.50','107.50'));
mixed.financial.lines=[
 {...mixed.financial.lines[0],unitPrice:'50.00'},
 {...mixed.financial.lines[0],unitPrice:'50.00',category:'Z',rate:'0',reasonCode:'VATEX-SA-35'}
];
const m=fixture.advance(mixed,id(4));
const mixedFinal=structuredClone(mixed);
mixedFinal.businessNumber='FINAL-MIX';mixedFinal.documentType='388';
const mx=fixture.final(mixedFinal,id(5,m.invoiceHash),[
 {advanceId:m.id,category:'S',rate:'15',taxable:'25.00',vat:'3.75'},
 {advanceId:m.id,category:'Z',rate:'0',taxable:'25.00',vat:'0.00'}
]);
assert.equal(mx.validation.status,'PASS');assert.equal(mx.calculation.prepaid,'53.75');assert.equal(mx.calculation.payable,'53.75');assert.equal(mx.prepayments.length,1);
assert.throws(()=>fixture.final(mixedFinal,id(5),[{advanceId:m.id,category:'Z',rate:'0.00',taxable:'25.00',vat:'0.01'}]),/VAT allocation/);
console.log('PASS offline 386 and 388 prepayment candidates, XSD and exact VAT/payable, source isolation, excessive and invalid allocation denial; no clearance, ledger effect, sequence or delivery.');
