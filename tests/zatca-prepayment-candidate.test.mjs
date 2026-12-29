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
assert.equal(lines.length,2);assert.equal(final.adjustmentLineCount,1);assert.equal(final.allocationCount,2);
const adjustment=lines[1];
assert.equal(get(adjustment,'cbc','InvoicedQuantity')[0].textContent,'0.00');
assert.equal(get(adjustment,'cbc','PriceAmount')[0].textContent,'0.00');
assert.equal(get(adjustment,'cbc','LineExtensionAmount')[0].textContent,'0.00');
assert.deepEqual(get(adjustment,'cbc','DocumentTypeCode').map(x=>x.textContent),['386','386']);
assert.deepEqual(get(adjustment,'cac','DocumentReference').map(x=>get(x,'cbc','ID')[0].textContent),['ADV-A','ADV-B']);
assert.equal(get(adjustment,'cbc','TaxableAmount')[0].textContent,'150.00');
assert.equal(get(adjustment,'cbc','TaxAmount')[0].textContent,'0.00');
assert.equal(get(adjustment,'cbc','TaxAmount')[1].textContent,'22.50');
assert.deepEqual(final.privateAllocations.map(x=>[x.invoiceId,x.taxable,x.vat]),[['ADV-A','50.00','7.50'],['ADV-B','100.00','15.00']]);
assert.equal(final.invoiceHash,invoiceHash(final.xml));
assert.equal(final.officialClearanceVerified,false);assert.equal(final.customerDeliveryEnabled,false);assert.equal(final.sequenceConsumed,false);
// Changes to the returned object cannot change stored candidate evidence.
a.calculation.breakdown[0].taxable='999.00';a.xml='changed';
assert.equal(fixture.final(input,identity,allocations).invoiceHash,final.invoiceHash);
 // Independent specialist reproduced future BT-2 dates with an XSD PASS.
 assert.throws(()=>fixture.final(input,{...identity,issueDate:'2099-01-01'},allocations),e=>e.rule==='BR-KSA-04'&&e.field==='issueDate');
 assert.throws(()=>fixture.advance({...aInput,businessNumber:'FUTURE-ADV'},{...id(4),issueDate:'2099-01-01'}),e=>e.rule==='BR-KSA-04'&&e.field==='issueDate');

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
// Two advance invoices separately round 0.03 × 15% to zero VAT.
 // Grouping them would incorrectly create a tax cent; preserve their exact
 // original KSA-31/32 per line rather than changing the gross paid amount.
const tinyA=fixture.advance(source('ADV-TINY-A','386','0.03','0.00','0.03'),id(6));
const tinyB=fixture.advance(source('ADV-TINY-B','386','0.03','0.00','0.03'),id(7,tinyA.invoiceHash));
const tiny=fixture.final(source('FINAL-TINY','388','1.00','0.15','1.15'),id(8,tinyB.invoiceHash),[tinyA,tinyB].map(x=>({advanceId:x.id,category:'S',rate:'15',taxable:'0.03',vat:'0.00'})));
assert.equal(tiny.calculation.prepaid,'0.06');assert.equal(tiny.calculation.payable,'1.09');assert.equal(tiny.adjustmentLineCount,2);
assert.equal(tiny.validation.status,'PASS');
// Historical 5% rate is explicitly illustrated in §9.5. It remains distinct
// from current S15 VAT and appears as a zero-value header category only.
const oldRate=source('ADV-OLD-RATE','386','50.00','2.50','52.50');
oldRate.financial.lines[0].rate='5';oldRate.supplyDate='2020-06-30';
const history=createPrepaymentCandidate(options);
const old=history.advance(oldRate,{...id(1),issueDate:'2020-06-30'});
const subsequent=history.advance(aInput,id(2,old.invoiceHash));
const oldFinal=history.final(input,id(3,subsequent.invoiceHash),[{advanceId:old.id,category:'S',rate:'5',taxable:'50.00',vat:'2.50'},{...allocations[0],advanceId:subsequent.id}]);
assert.equal(oldFinal.calculation.net,'1000.00');assert.equal(oldFinal.calculation.vat,'150.00');assert.equal(oldFinal.calculation.prepaid,'110.00');assert.equal(oldFinal.calculation.payable,'1040.00');
assert.equal(oldFinal.validation.status,'PASS');
const oldDoc=parser.parseFromString(oldFinal.xml,'application/xml');
const rootTotals=Array.from(oldDoc.documentElement.childNodes).filter(n=>n.namespaceURI===NS.cac&&n.localName==='TaxTotal');
const headerSubtotals=get(rootTotals[1],'cac','TaxSubtotal');
const historic=headerSubtotals.find(s=>get(s,'cbc','Percent')[0].textContent==='5.00');
assert.equal(get(historic,'cbc','TaxableAmount')[0].textContent,'0.00');assert.equal(get(historic,'cbc','TaxAmount')[0].textContent,'0.00');
const historicAdjustment=get(oldDoc,'cac','InvoiceLine').find(l=>get(l,'cbc','DocumentReference').length===0&&get(l,'cac','DocumentReference').some(r=>get(r,'cbc','ID')[0].textContent==='ADV-OLD-RATE'));
assert.ok(historicAdjustment);assert.equal(get(historicAdjustment,'cbc','TaxableAmount')[0].textContent,'50.00');assert.equal(get(historicAdjustment,'cbc','TaxAmount')[1].textContent,'2.50');
assert.equal(fixture.final(input,identity,[...allocations].reverse()).invoiceHash,final.invoiceHash);

console.log('PASS offline 386 and 388 prepayment candidates, XSD and exact VAT/payable, source isolation, excessive and invalid allocation denial; no clearance, ledger effect, sequence or delivery.');
