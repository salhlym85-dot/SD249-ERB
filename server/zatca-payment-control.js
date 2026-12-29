'use strict';
// Payment state is separate from immutable fiscal content. Scope is only
// locally posted fiscal originals with the new core receipt; prior receipts
// retain their original stronger whole-invoice fingerprint.
const {decimal,rounded}=require('./zatca-money');
const FiscalNoteReport=require('../public/js/fiscal-note-report');
const {isDeepStrictEqual:eq}=require('node:util');
const fail=m=>{throw Object.assign(Error(m),{code:422,rule:'FISCAL_PAYMENT_INTEGRITY'});};
const arr=v=>Array.isArray(v)?v:[];
const cents=(v,f='amount')=>rounded(decimal(v,f,2));
const signed=(v,f='signed amount')=>rounded(decimal(v,f,2,true));
const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'});
const kindOf=a=>a?.allocationKind==='ret'?'ret':'trade';
const pKind=a=>a?.kind==='ret'?'ret':'trade';
const key=(a,p,s)=>JSON.stringify([a,p||'',s]);
function exactJournal(j,expected){
 if(!j||j.reversedBy||j.reversalOf||j.draft||!arr(j.lines).length)fail('Fiscal payment requires an unreversed posted journal');
 const lines=new Map();
 for(const l of j.lines){const d=cents(l.debit??0,'debit'),c=cents(l.credit??0,'credit');if((d===0n)===(c===0n))fail('Fiscal receipt line must have one positive side');const k=key(l.account,l.partner||l.partnerId,d?'D':'C');lines.set(k,(lines.get(k)||0n)+d+c);}
 for(const [k,n] of expected)if(n===0n)expected.delete(k);
 if(lines.size!==expected.size||[...expected].some(([k,n])=>lines.get(k)!==n))fail('Fiscal receipt journal is not the exact linked cash, receivable and advance allocation');
}
function one(rows,predicate,why){const found=arr(rows).filter(predicate);if(found.length!==1)fail(why);return found[0];}
function activeAccount(data,code,type){const a=one(data.coa,x=>x.code===code,'Fiscal payment account missing');if(a.type!==type)fail('Fiscal payment account misclassified');}
function receiptEvent(data,inv,p){
 const r=one(data.payments,x=>(p.jeId&&x.jeId===p.jeId)||(p.paymentNo&&(x.no===p.paymentNo||x.id===p.paymentNo)),'Fiscal payment receipt missing or duplicated');
 if(p.jeId&&p.jeId!==r.jeId||p.paymentNo&&p.paymentNo!==r.no&&p.paymentNo!==r.id||r.kind!=='in'||r.partnerId!==inv.customerId||p.date!==r.date||p.account!==r.account)fail('Fiscal payment receipt identity differs');
 if(!dateOK(r.date)||r.date<inv.date||r.date>today())fail('Invalid fiscal receipt chronology');
 if(!arr(data.journals).some(j=>j.code===r.journal&&j.account===r.account&&['bank','cash'].includes(j.type)))fail('Fiscal receipt must use a bank or cash journal');
 activeAccount(data,r.account,'asset');
 const gross=cents(r.amount,'receipt amount'),advance=cents(r.advance??0,'receipt advance');
 if(gross<=0n)fail('Fiscal receipt amount must be positive');
 if(!Array.isArray(r.allocations))fail('Fiscal receipt allocations must be a list');
 const seen=new Set();let trade=0n,ret=0n,applied=0n;
 for(const a of arr(r.allocations)){
  const k=kindOf(a),n=cents(a.amount,'allocated amount'),id=JSON.stringify([a.docId,k]);
  if(n<=0n||seen.has(id)||a.allocationKind!==undefined&&!['trade','ret'].includes(a.allocationKind))fail('Invalid or duplicate fiscal receipt allocation');
  seen.add(id);const d=one(data.invoices,x=>x.id===a.docId&&x.customerId===inv.customerId,'Fiscal allocation invoice or customer differs');
  if(a.docNo&&a.docNo!==d.no||!dateOK(d.date)||r.date<d.date)fail('Fiscal allocation date or reference differs');
  if(k==='ret')ret+=n;else trade+=n;
  if(a.docId===inv.id&&k===pKind(p))applied+=n;
  // An allocation cannot be left orphaned on another document, even when
  // this receipt also contains a legacy invoice.
  const link=one(d.payments,x=>(x.jeId===r.jeId||x.paymentNo===r.no||x.paymentNo===r.id)&&pKind(x)===k,'Fiscal receipt allocation lacks one linked invoice payment');
  if(cents(link.applied??link.amount,'invoice applied amount')!==n||link.date!==r.date)fail('Fiscal receipt allocation and document payment differ');
 }
 if(trade+ret+advance!==gross)fail('Receipt allocations and unapplied advance do not reconcile to cash');
 const own=cents(p.applied??p.amount,'invoice payment'),ownAdvance=cents(p.advance??0,'invoice advance');
 if(applied!==own||own===0n&&(!r.directInvoice||!ownAdvance)||ownAdvance&&(!r.directInvoice||ownAdvance!==advance)||cents(p.amount,'invoice receipt amount')!==own+ownAdvance)fail('Fiscal invoice allocation or advance differs from receipt');
 if(ret)activeAccount(data,'1210','asset');if(trade)activeAccount(data,'1200','asset');if(advance)activeAccount(data,'2290','liability');
 const j=one(data.journal,x=>x.id===r.jeId&&x.source==='RCPT'&&x.date===r.date&&(!x.journal||x.journal===r.journal),'Fiscal receipt journal missing or wrong source/date');
 exactJournal(j,new Map([[key(r.account,'','D'),gross],[key('1200',r.partnerId,'C'),trade],[key('1210',r.partnerId,'C'),ret],[key('2290',r.partnerId,'C'),advance]]));
 return {id:r.jeId,kind:pKind(p),date:r.date,applied:own,receipt:r,journal:j,advanceApplication:false};
}
function advanceEvent(data,inv,p){
 if(p.kind==='ret'||p.account!=='ADVANCE'||!p.jeId||!dateOK(p.date)||p.date<inv.date||p.date>today())fail('Invalid fiscal advance application');
 const r=one(data.advanceApplications,x=>x.jeId===p.jeId&&x.kind==='in'&&x.partnerId===inv.customerId&&x.docId===inv.id,'Fiscal advance application link missing or duplicated');
 const n=cents(p.applied??p.amount,'advance applied amount');
 if(n<=0n||cents(p.amount,'advance amount')!==n||cents(p.advance??0)!==0n||cents(r.amount)!==n||r.date!==p.date||r.docNo&&r.docNo!==inv.no)fail('Fiscal advance application amount or date differs');
 const j=one(data.journal,x=>x.id===r.jeId&&x.date===r.date&&x.source==='ADJ','Fiscal advance application journal missing');
 activeAccount(data,'1200','asset');activeAccount(data,'2290','liability');
 exactJournal(j,new Map([[key('2290',inv.customerId,'D'),n],[key('1200',inv.customerId,'C'),n]]));
 return {id:r.jeId,kind:'trade',date:r.date,applied:n,receipt:r,journal:j,advanceApplication:true};
}
function refunds(data,inv){
 const present=inv.fiscalRefunds!==undefined||inv.fiscalRefundedTrade!==undefined||inv.fiscalRefundedRet!==undefined;
 if(!present)return {trade:0n,retention:0n,events:[]};
 if(!Array.isArray(inv.fiscalRefunds)||typeof inv.fiscalRefundedTrade!=='number'||typeof inv.fiscalRefundedRet!=='number')fail('Fiscal refund counters or history missing');
 const seen=new Set(),events=[];let trade=0n,retention=0n;
 for(const r of inv.fiscalRefunds){
  if(!r||!r.jeId||seen.has(r.jeId)||!dateOK(r.date)||r.date<inv.date||r.date>today())fail('Invalid fiscal credit refund identity or date');
  seen.add(r.jeId);const t=cents(r.trade,'refund trade'),v=cents(r.retention,'refund retention'),n=cents(r.amount,'refund cash');
  if(n<=0n||t+v!==n||!arr(data.journals).some(j=>j.code===r.journal&&j.account===r.account&&['bank','cash'].includes(j.type)))fail('Fiscal refund amount or bank journal differs');
  activeAccount(data,r.account,'asset');if(t)activeAccount(data,'1200','asset');if(v)activeAccount(data,'1210','asset');
  const j=one(data.journal,x=>x.id===r.jeId&&x.source==='REF'&&x.date===r.date&&(!x.journal||x.journal===r.journal),'Fiscal credit refund journal missing');
  exactJournal(j,new Map([[key('1200',inv.customerId,'D'),t],[key('1210',inv.customerId,'D'),v],[key(r.account,'','C'),n]]));
  trade+=t;retention+=v;events.push({id:r.jeId,date:r.date,trade:t,retention:v,record:r,journal:j});
 }
 if(trade!==cents(inv.fiscalRefundedTrade,'refunded trade')||retention!==cents(inv.fiscalRefundedRet,'refunded retention'))fail('Fiscal refund counters differ from verified journals');
 return {trade,retention,events};
}
function settledAdvance(data,inv,asOf='9999-12-31'){
 const rows=arr(data?.fiscalAdvanceSettlements).filter(x=>x.invoiceId===inv.id);
 if(!rows.length)return 0n;
 require('./zatca-advance-settlement-record').validate(data);
 if(rows.length!==1||rows[0].customerId!==inv.customerId)fail('Fiscal advance settlement source differs');
 return rows[0].date<=asOf?cents(rows[0].appliedGross):0n;
}
function validate(data,inv){
 if(!Array.isArray(inv.payments)||!dateOK(inv.date)||typeof inv.paidTrade!=='number'||typeof inv.paidRet!=='number'||!Number.isFinite(inv.paidTrade)||!Number.isFinite(inv.paidRet))fail('Fiscal invoice payment counters, list or accounting date missing');
 const events=[],seen=new Set();let trade=0n,retention=0n;
 for(const p of inv.payments){
  if(!p||!['trade','ret'].includes(p.kind||'trade'))fail('Invalid fiscal payment type');
  const r=p.advanceApplication===true?advanceEvent(data,inv,p):receiptEvent(data,inv,p),k=JSON.stringify([r.id,r.kind]);
  if(seen.has(k))fail('Fiscal payment allocation duplicated');seen.add(k);events.push(r);
  if(r.kind==='ret')retention+=r.applied;else trade+=r.applied;
 }
 // Reverse lookup: a posted receipt/advance application cannot allocate to
 // a protected invoice while omitting the invoice's own operational record.
 for(const r of arr(data.payments))for(const a of arr(r.allocations)){
  if(r.kind==='in'&&a.docId===inv.id&&!seen.has(JSON.stringify([r.jeId,kindOf(a)])))fail('Fiscal receipt has an orphaned original-invoice allocation');
 }
 for(const r of arr(data.advanceApplications))if(r.kind==='in'&&r.docId===inv.id&&!seen.has(JSON.stringify([r.jeId,'trade'])))fail('Fiscal advance has an orphaned allocation');
 if(trade!==cents(inv.paidTrade??0,'paid trade')||retention!==cents(inv.paidRet??0,'paid retention'))fail('Fiscal payment counters differ from linked allocations');
 // Credits issued after payment may create a genuine customer credit. Only
 // previously posted debit increments may increase the original upper cap.
 const gross=cents(inv.total),ret=cents(inv.ret??0),settled=settledAdvance(data,inv),debit=FiscalNoteReport.forInvoice(data,inv).filter(n=>n.documentType==='383');
 const plusTrade=debit.reduce((n,x)=>n+cents(x.total)-cents(x.ret??0),0n),plusRet=debit.reduce((n,x)=>n+cents(x.ret??0),0n);
 if(trade>gross-ret+plusTrade-settled||retention>ret+plusRet)fail('Fiscal payment exceeds original plus posted debit entitlement');
 if(events.some(e=>e.advanceApplication)&&(advanceBalance(data,inv.customerId,null)<0n||events.filter(e=>e.advanceApplication).some(e=>advanceBalance(data,inv.customerId,e.date)<0n)))fail('A verified fiscal advance application has insufficient backing credit');
 const refund=refunds(data,inv);
 if(settled&&(events.some(e=>e.advanceApplication||cents(e.receipt.advance??0)>0n)||refund.events.length||FiscalNoteReport.forInvoice(data,inv).length))fail('Bound advance requires verified adjustment/refund policy; ordinary cash collection only');
 if(refund.events.some(e=>events.some(p=>p.id===e.id)))fail('Fiscal receipt/refund journal reused');
 return {trade,retention,events,refund};
}
function advanceBalance(data,partner,asOf){
 let result=0n;
 for(const j of arr(data.journal)){if(asOf&&j.date>asOf)continue;for(const l of arr(j.lines))if(l.account==='2290'&&(l.partner||l.partnerId)===partner)result+=cents(l.credit??0)-cents(l.debit??0);}
 return result;
}
function guardTransition(next,old,inv){
 const current=validate(next,inv),prior=arr(old?.invoices).find(x=>x.id===inv.id);
 if(!prior){if(current.events.length||current.refund.events.length)fail('A new protected fiscal original cannot contain operational payments or refunds');return;}
 const before=validate(old,prior);
 if(inv.payments.length<prior.payments.length||prior.payments.some((p,i)=>!eq(p,inv.payments[i])))fail('Protected fiscal payment history cannot be changed or deleted; use authorized recovery');
 for(let i=0;i<before.events.length;i++){
  const a=before.events[i],b=current.events[i];if(!b||!eq(a.receipt,b.receipt)||!eq(a.journal,b.journal))fail('Protected fiscal payment receipt or journal cannot be amended or reversed');
 }
 const oldRefund=before.refund.events,newRefund=current.refund.events;
 if(newRefund.length<oldRefund.length||oldRefund.some((r,i)=>!eq(r.record,newRefund[i].record)||!eq(r.journal,newRefund[i].journal)))fail('Protected fiscal credit refund cannot be changed or deleted');
 if(newRefund.length>oldRefund.length&&current.events.length>before.events.length)fail('Save fiscal receipts and credit refunds as separate operations');
 let trade=before.trade,retention=before.retention;
 const gross=cents(inv.total),ret=cents(inv.ret??0);
 for(const e of current.events.slice(before.events.length)){
  if(arr(old?.journal).some(j=>j.id===e.id)||arr(old?.payments).some(r=>r.jeId===e.id)||arr(old?.advanceApplications).some(r=>r.jeId===e.id))fail('Do not modify an earlier receipt to allocate a protected invoice; use a fresh receipt or verified advance application');
  // Both effective payment date and current posted notes constrain new
  // allocations. Existing payments remain undisturbed after later credits.
  const d=FiscalNoteReport.delta(next,inv,e.date),all=FiscalNoteReport.delta(next,inv);
  const paidRefundTrade=oldRefund.filter(x=>x.date<=e.date).reduce((n,x)=>n+x.trade,0n),paidRefundRet=oldRefund.filter(x=>x.date<=e.date).reduce((n,x)=>n+x.retention,0n);
  const t=gross-ret-trade-settledAdvance(next,inv,e.date)+signed(d.trade)+paidRefundTrade,tAll=gross-ret-trade-settledAdvance(next,inv)+signed(all.trade)+before.refund.trade,r=ret-retention+signed(d.retention)+paidRefundRet,rAll=ret-retention+signed(all.retention)+before.refund.retention;
  const available=e.kind==='ret'?(r<rAll?r:rAll):(t<tAll?t:tAll);
  if(e.applied>(available>0n?available:0n))fail('New fiscal payment exceeds the verified outstanding amount');
  if(!e.advanceApplication&&(!arr(next.journals).some(j=>j.code===e.receipt.journal&&j.account===e.receipt.account&&j.active!==false)||!arr(next.coa).some(a=>a.code===e.receipt.account&&a.active!==false)))fail('New fiscal receipt requires active cash/bank account and journal');
  if(e.advanceApplication){
   const after=advanceBalance(next,inv.customerId,e.date);
   if(after<0n||advanceBalance(next,inv.customerId,null)<0n)fail('Fiscal advance application exceeds verified customer credit');
  }
  if(e.kind==='ret')retention+=e.applied;else trade+=e.applied;
 }
 let processed=[...oldRefund];
 for(const e of newRefund.slice(oldRefund.length)){
  if(arr(old?.journal).some(j=>j.id===e.id)||arr(old?.payments).some(r=>r.jeId===e.id)||arr(old?.advanceApplications).some(r=>r.jeId===e.id))fail('Fiscal refund must use a new independent journal');
  if(!arr(next.journals).some(j=>j.code===e.record.journal&&j.account===e.record.account&&j.active!==false)||!arr(next.coa).some(a=>a.code===e.record.account&&a.active!==false))fail('New fiscal refund requires active cash/bank account and journal');
  const at=(asOf)=>{
   const d=FiscalNoteReport.delta(next,inv,asOf||'9999-12-31');
   const paid=before.events.filter(p=>!asOf||p.date<=asOf),refund=processed.filter(p=>!asOf||p.date<=asOf);
   const t=gross-ret-settledAdvance(next,inv,asOf||'9999-12-31')+signed(d.trade)-paid.filter(p=>p.kind==='trade').reduce((n,p)=>n+p.applied,0n)+refund.reduce((n,p)=>n+p.trade,0n);
   const r=ret+signed(d.retention)-paid.filter(p=>p.kind==='ret').reduce((n,p)=>n+p.applied,0n)+refund.reduce((n,p)=>n+p.retention,0n);
   return {t,r};
  };
  for(const b of [at(e.date),at(null)])if(e.trade>(b.t<0n?-b.t:0n)||e.retention>(b.r<0n?-b.r:0n)||e.trade+e.retention>(b.t+b.r<0n?-(b.t+b.r):0n))fail("Fiscal refund exceeds the customer's verified trade, retention or net credit balance");
  processed.push(e);
 }
}
module.exports={validate,guardTransition};
