import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,mkdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {createAdvanceAccountingCandidate} from '../tools/zatca/local-advance-accounting.mjs';
import State from '../server/state.js';
import Receipt from '../server/zatca-posting-receipt.js';
import store from '../server/zatca-store.js';
import moneyEngine from '../server/zatca-money.js';
const {decimal,rounded,money}=moneyEngine,cents=v=>rounded(decimal(v,'amount',2,true));
const schemaDir=process.env.ZATCA_UBL_XSD_DIR||resolve('generated/zatca-runtime/schemas'),options={isolatedTest:true,environment:'sandbox',schemaDir};
process.env.NODE_ENV='production';assert.throws(()=>createAdvanceAccountingCandidate(options),/Offline synthetic/);
process.env.NODE_ENV='test';assert.throws(()=>createAdvanceAccountingCandidate({...options,environment:'production'}),/Offline synthetic/);
const fixture=createAdvanceAccountingCandidate(options),dir=mkdtempSync(join(tmpdir(),'sumou-advance-accounting-'));
try{
 const data=JSON.parse(readFileSync(new URL('../seed/empty-company.json',import.meta.url),'utf8'));
 const profile={street:'Synthetic street',building:'1234',district:'District',postal:'34425',country:'SA',idScheme:'CRN',idNumber:'1234567890'};
 data.fyStart='2026-01-01';data.settings.vatRate=15;
 data.company={...data.company,nameAr:'شركة اختبار',vatNo:'300000000000003',city:'الخبر',zatcaProfile:profile};
 data.customers=[{id:'C1',name:'Synthetic buyer',vatNo:'300000000000013',city:'الخبر',active:true,zatcaProfile:{...profile,idNumber:'9876543210',vatRegistered:'yes'}}];
 if(!data.coa.some(a=>a.code==='2290'))data.coa.push({code:'2290',name:'Customer advance',type:'liability'});
 data.directInvoiceDrafts=[{id:'D1',no:'D1',date:'2026-12-28',customerId:'C1',lines:[{desc:'One-off synthetic service',qty:1,price:1000,cat:'S',unit:'PCS',account:'4100'}],retPct:0,status:'draft',zatcaDraft:{transaction:'standard',supplyDate:'2026-12-28'}}];
 data.payments=[];for(const [i,date] of ['2026-11-29','2026-11-30'].entries()){
  const id='RCPT-'+(i+1);data.payments.push({id,no:id,kind:'in',date,partnerId:'C1',amount:115,account:'1100',journal:'BANK',jeId:id,allocations:[],advance:115});
  data.journal.push({id,date,source:'RCPT',journal:'BANK',memo:'Synthetic unallocated receipt',lines:[{account:'1100',debit:115,credit:0},{account:'2290',partner:'C1',debit:0,credit:115}]});
 }
 const user={role:'admin',username:'synthetic',name:'Synthetic account'},saved=State.commit(dir,data,{rev:0},user,'Synthetic actual receipt state',{strict:true}).state;
 const before=Receipt.hash(saved.data),read=()=>State.loadState(dir);
 const classification={kind:'ORDINARY_PRIVATE_DOMESTIC_ONE_OFF_CONSIDERATION',vatBasis:'invoice',refundableDeposit:false,continuousSupply:false,governmentContract:false,previousTaxInvoice:false,supplyPerformedAtReceipt:false,contractReference:'SYNTHETIC-PRIVATE-CONTRACT'};
 const identity=(icv,issueDate,pih=store.INITIAL_PIH)=>({uuid:randomUUID(),icv,pih,issueDate,issueTime:'12:00:00'});
 const input=(i)=>({draftId:'D1',receiptId:'RCPT-'+i,businessNumber:'ADVANCE-'+i,taxable:'100.00',vat:'15.00',classification});
 const a=fixture.prepareAdvance(read(),input(1),identity(1,'2026-11-29'));
 const b=fixture.prepareAdvance(read(),input(2),identity(2,'2026-11-30',a.advance.invoiceHash));
 assert.equal(a.accounting.taxPoint,'2026-11-29');assert.equal(b.accounting.taxPoint,'2026-11-30');
 assert.equal(a.accounting.remainingAdvanceLiability,'100.00');
 assert.deepEqual(a.accounting.recognitionJournalLines,[{account:'2290',partner:'C1',debit:'15.00',credit:'0.00'},{account:'2100',partner:'',debit:'0.00',credit:'15.00'}]);
 const finalInput={draftId:'D1',businessNumber:'FINAL-ONE-OFF',allocations:[{advanceId:a.advance.id,taxable:'50.00',vat:'7.50'},{advanceId:b.advance.id,taxable:'100.00',vat:'15.00'}]};
 const finalId=identity(3,'2026-12-28',b.advance.invoiceHash),final=fixture.prepareFinal(read(),finalInput,finalId);
 assert.throws(()=>fixture.prepareFinal(read(),finalInput,{...finalId,issueDate:'2099-01-01'}),e=>e.rule==='BR-KSA-04'&&e.field==='issueDate');

 assert.equal(final.final.calculation.total,'1150.00');assert.equal(final.final.calculation.payable,'977.50');
 assert.deepEqual(final.balances,{advanceApplied:'172.50',tradeReceivable:'977.50',retentionReceivable:'0.00',advanceTaxPreviouslyRecognized:'22.50',currentSupplyVatNet:'127.50',remainingAdvanceLiability:'50.00'});
 assert.deepEqual(final.taxEvents.map(x=>[x.date,x.taxable,x.vat]),[['2026-11-29','100.00','15.00'],['2026-11-30','100.00','15.00'],['2026-12-28','850.00','127.50']]);
 // Project the non-posted journals to verify no double cash, revenue or VAT:
 // assets=230+977.50=1207.50, liability=50+157.50, revenue=1000.
 const evidence=[...read().data.journal.flatMap(j=>j.lines),...a.accounting.recognitionJournalLines,...b.accounting.recognitionJournalLines,...final.fullSupplyJournalLines,...final.settlementJournalLines];
 const bal=code=>money(evidence.filter(l=>l.account===code).reduce((n,l)=>n+cents(l.debit)-cents(l.credit),0n));
 for(const [code,value] of Object.entries({'1100':'230.00','1200':'977.50','2290':'-50.00','2100':'-157.50','4100':'-1000.00'}))assert.equal(bal(code),value);
 assert.equal(evidence.reduce((n,l)=>n+cents(l.debit)-cents(l.credit),0n),0n);
 assert.equal(final.postingEnabled,false);assert.equal(final.sequenceConsumed,false);assert.equal(final.officialClearanceVerified,false);
 assert.equal(Receipt.hash(read().data),before);assert.equal(read().meta.rev,saved.meta.rev);
 const partial=fixture.prepareFinal(read(),{...finalInput,allocations:[finalInput.allocations[0]]},finalId);
 assert.equal(partial.balances.remainingAdvanceLiability,'150.00');assert.equal(partial.taxEvents.length,3);
 assert.throws(()=>fixture.prepareAdvance(read(),input(1),identity(4,'2026-11-29')),/Duplicate/);
 assert.throws(()=>fixture.prepareFinal(read(),{...finalInput,allocations:[...finalInput.allocations,finalInput.allocations[0]]},finalId),/Duplicate/);
 const bad=(change,regexp)=>{const d=structuredClone(read());change(d.data);assert.throws(()=>fixture.prepareFinal(d,finalInput,finalId),regexp)};
 bad(d=>d.payments[0].memo='changed',/changed/);
 bad(d=>d.journal[0].lines[0].account='1011',/Exact cash/);
 bad(d=>d.journal[0].reversedBy='REVERSED-TEST',/Unreversed/);
 bad(d=>d.journal.push({id:'FISCAL-ADVANCE-OTHER',source:'JE',date:'2026-11-30',lines:[{account:'2290',partner:'C1',debit:1,credit:0},{account:'1100',debit:0,credit:1}]}),/reconciliation/);
 bad(d=>d.advanceApplications=[{id:'X',kind:'in',partnerId:'C1',amount:1}],/reconciliation/);
 bad(d=>d.settings.taxLock='2026-11-30',/open period/);
 bad(d=>d.settings.vatRate=5,/rate changed/);
 bad(d=>d.directInvoiceDrafts[0].retPct=90,/trade receivable/);
 const newFixture=()=>createAdvanceAccountingCandidate(options);
 for(const change of [{refundableDeposit:true},{continuousSupply:true},{governmentContract:true},{vatBasis:'cash'},{previousTaxInvoice:true}])assert.throws(()=>newFixture().prepareAdvance(read(),{...input(1),classification:{...classification,...change}},identity(1,'2026-11-29')),/Explicit eligible/);
 assert.throws(()=>newFixture().prepareAdvance(read(),{...input(1),vat:'14.99'},identity(1,'2026-11-29')),/amount differ/);
 assert.throws(()=>newFixture().prepareAdvance(read(),input(1),identity(1,'2026-11-28')),/cannot precede/);
 const sameDir=join(dir,'same-period');mkdirSync(sameDir);
 const sameData=structuredClone(data);for(const [i,date] of ['2026-12-26','2026-12-27'].entries()){sameData.payments[i].date=date;sameData.journal[i].date=date;}
 State.commit(sameDir,sameData,{rev:0},user,'Synthetic same-period receipt state',{strict:true});
 const sameFixture=newFixture(),sa=sameFixture.prepareAdvance(State.loadState(sameDir),input(1),identity(1,'2026-12-26')),sb=sameFixture.prepareAdvance(State.loadState(sameDir),input(2),identity(2,'2026-12-27',sa.advance.invoiceHash));
 const sameFinal=sameFixture.prepareFinal(State.loadState(sameDir),{...finalInput,allocations:[{...finalInput.allocations[0],advanceId:sa.advance.id},{...finalInput.allocations[1],advanceId:sb.advance.id}]},identity(3,'2026-12-28',sb.advance.invoiceHash));
 assert.ok(sameFinal.taxEvents.every(t=>t.date.startsWith('2026-12')));assert.equal(money(sameFinal.taxEvents.reduce((n,t)=>n+cents(t.vat),0n)),'157.50');
 assert.deepEqual(sameFinal.balances,final.balances);
 console.log('PASS actual persisted ERP customer receipts and direct supply draft; isolated 386 tax-point and final 388 accounting projections reconcile prior-period 30 VAT, current-period 127.50, AR 977.50 and remaining advance liability 50.00, no duplicate cash/revenue/VAT, no ledger or fiscal mutation.');
}finally{rmSync(dir,{recursive:true,force:true});}
