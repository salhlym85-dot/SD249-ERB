'use strict';
const Commercial=require('./commercial-integrity.js');
const CreditNotes=require('./credit-notes.js');
const FiscalPostingReceipt=require('./zatca-posting-receipt');
const {assessSalesChanges}=require('./sales-controls.js');
const {attachmentIssues}=require('./document-attachments.js');
const {closeIssues,quotationApprovalIssues}=require('./closing-controls.js');
const {createHash}=require('node:crypto');
const {validConfig:validApprovalArtwork}=require('./purchase-approval.js');
const Divisions=require('../public/js/divisions.js');
const Equipment=require('../public/js/equipment-links.js');
const {referencedPartyIds,rentalDatesOverlap,validDisabledWorkspaces,validTransactionNumber}=require('../public/js/access-policy.js');
// Server-side validation of accounting facts, independent of the browser.
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const str=x=>typeof x==='string'&&x.trim().length>0;
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const cents=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&Number.isSafeInteger(Math.round(x*100))&&Math.abs(x*100-Math.round(x*100))<0.00001?Math.round(x*100):null;
const list=(d,k)=>Array.isArray(d?.[k])?d[k]:[];
const domains={INV:['salesLock','taxLock'],CN:['salesLock','taxLock'],BILL:['purchaseLock','taxLock'],PAY:['purchaseLock'],COGS:['salesLock'],RCPT:['salesLock'],REF:['salesLock']};
const linked=['invoices','bills','creditNotes','payments'];
const firstTaxHash=Buffer.from(createHash('sha256').update('0').digest('hex'),'ascii').toString('base64');
function fleetAvailabilityChanges(next,old){
  if(!old)return [];
  const disabled=new Set(list(next,'fleet').filter(unit=>unit?.active===false).map(unit=>unit.id));
  if(!disabled.size)return [];
  const oldContracts=new Map(list(old,'contracts').filter(Boolean).map(contract=>[contract.id,contract]));
  const oldLogs=new Map(list(old,'logs').filter(Boolean).map(log=>[log.id,log]));
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'});
  const issues=[];
  for(const contract of list(next,'contracts')){
    if(contract?.status!=='active'||contract.endDate&&contract.endDate<today)continue;
    const previous=oldContracts.get(contract.id);
    const before=new Set((previous?.status==='active'?list(previous,'units'):[]).filter(Boolean).map(unit=>unit.unitId));
    for(const assignment of list(contract,'units')){
      const id=assignment?.unitId;
      if(disabled.has(id)&&!before.has(id))
        issues.push({code:'rental_unit_inactive',ref:contract.id,detail:'Inactive equipment cannot be assigned to an active or upcoming rental contract.'});
    }
  }
  for(const log of list(next,'logs')){
    if(!disabled.has(log?.unitId)||oldLogs.get(log.id)?.unitId===log.unitId)continue;
    const contract=oldContracts.get(log.contractId);
    if(contract?.status!=='active'||!date(log.date)||log.date<contract.startDate||contract.endDate&&log.date>contract.endDate||
      !list(contract,'units').some(unit=>unit?.unitId===log.unitId))
      issues.push({code:'rental_unit_inactive',ref:log.id,detail:'Inactive equipment needs an existing active contract for a new usage log.'});
  }
  return issues;
}
function inspectPhysicalStock(d,add){
 const index=k=>new Map(list(d,k).map(x=>[x.id,x]));
 const docs=index('stockDocs'),moves=index('stockMoves'),items=index('items');
 const reversed=new Set(),claimed=new Set();
 for(const s of docs.values())if(s.reversalOf){
  if(reversed.has(s.reversalOf)||!docs.has(s.reversalOf))add('stock_reversal',s.id,'Invalid or repeated stock reversal');
  reversed.add(s.reversalOf);
 }
 for(const key of ['poReceipts','deliveryNotes']){
  const incoming=key==='poReceipts',orders=index(incoming?'purchaseOrders':'salesOrders');
  for(const r of list(d,key)){
   if(!r.physicalId)continue;
   const s=docs.get(r.physicalId),order=orders.get(incoming?r.poId:r.soId);
   if(!s||!order||s.sourceId!==r.id||s.whId!==r.stockWh||s.type!==(incoming?'grn':'delivery')||s.jeId||reversed.has(s.id)||claimed.has(s.id)||s.date!==(incoming?r.date:r.deliveredOn||r.date)||(!incoming&&!['delivered','pod'].includes(r.status))){
    add('physical_link',r.id,'Invalid receipt or delivery stock link');continue;
   }
   claimed.add(s.id);
   const expected=new Map(),orderLines=new Map(list(order,'lines').map(l=>[l.id,l]));
   for(const l of list(r,incoming?'lines':'rows')){
    const id=incoming?l.poLineId:l.soLineId;
    if(items.get(orderLines.get(id)?.itemId)?.type==='material')expected.set(id,(expected.get(id)||0)+Number(l.qty));
   }
   let total=0;
   for(const l of list(s,'lines')){
    let qty=0,value=0;
    const ol=orderLines.get(l.lineId),count=expected.get(l.lineId);
    for(const id of list(l,'moves')){
     const m=moves.get(id);
     if(!m||m.itemId!==l.itemId||m.whId!==s.whId||m.date!==s.date||m.src!==(incoming?'GRN:':'DN:')+s.id||m.type!==s.type||!(incoming?m.qty>0:m.qty<0)){
      add('physical_move',s.id,'Stock movement does not match its source');continue;
     }
     qty+=m.qty;value+=m.value;
    }
    if(!count||ol?.itemId!==l.itemId||Math.abs(count-l.orderQty)>0.00001||Math.abs(Math.abs(qty)-l.qty)>0.00001||cents(Math.abs(value))!==cents(l.value)||incoming&&Math.round(count*ol.price*100+1e-7)!==cents(l.value))
     add('physical_quantity',s.id,'Check material quantity and value against the source lines');
    expected.delete(l.lineId);total+=l.value;
   }
   if(expected.size||!list(s,'lines').length||cents(total)!==cents(s.value))add('physical_total',s.id,'Incomplete stock movement');
  }
 }
 for(const s of docs.values())if(s.sourceId&&['delivery','grn'].includes(s.type)&&!claimed.has(s.id)&&!reversed.has(s.id))add('orphan_stock',s.id,'Reverse physical movement before removing its source');
}
function inspect(d){
 const issues=[];const add=(code,ref,detail)=>issues.push({code,ref:String(ref),detail});
 if(d?.companyApprovalArtwork!==undefined&&!validApprovalArtwork(d.companyApprovalArtwork))add('approval_artwork','companyApprovalArtwork','Invalid company approval artwork or print size');
 if(d?.settings?.disabledWorkspaces!==undefined&&!validDisabledWorkspaces(d.settings.disabledWorkspaces))add('workspace_config','settings','Invalid company workspace configuration');
 const accounts=new Map(),entries=new Map(),journals=new Set(list(d,'journals').map(j=>j?.code));
 for(const [i,a] of list(d,'coa').entries()){
  if(!obj(a)||!str(a.code)){add('account_code','coa:'+i,'Missing account code');continue}
  if(accounts.has(a.code))add('duplicate_account',a.code,'Duplicate account code');
  accounts.set(a.code,a);
 }
 for(const [i,j] of list(d,'journal').entries()){
  const ref=str(j?.id)?j.id:'journal:'+i;
  if(!obj(j)||!str(j.id)){add('journal_id',ref,'Missing journal entry ID');continue}
  if(!validTransactionNumber(j.id))add('transaction_number',ref,'Transaction numbers must contain 1–40 letters, digits, periods, underscores, slashes or hyphens');
  if(entries.has(j.id))add('duplicate_entry',ref,'Duplicate journal entry ID');
  entries.set(j.id,j);
  if(!date(j.date))add('invalid_date',ref,'Invalid entry date');
  if(j.journal&&journals.size&&!journals.has(j.journal))add('unknown_journal',ref,'Unknown journal '+j.journal);
  if(!Array.isArray(j.lines)||j.lines.length<2){add('entry_lines',ref,'At least two accounting lines are required');continue}
  let dr=0,cr=0;
  j.lines.forEach((l,i)=>{
   if(!obj(l)){add('invalid_line',ref+':'+i,'Invalid accounting line');return}
   if(!accounts.has(l.account))add('unknown_account',ref+':'+i,'Unknown account '+l.account);
   const a=cents(l.debit),b=cents(l.credit);
   if(a===null||b===null||!(a>0&&b===0||b>0&&a===0))add('invalid_amount',ref+':'+i,'Amounts must be nonnegative, two-decimal, and on exactly one side');
   else {dr+=a;cr+=b}
  });
  if(!Number.isSafeInteger(dr)||!Number.isSafeInteger(cr)||dr<=0||dr!==cr)add('unbalanced',ref,'Debit and credit totals must be equal and positive');
 }
 const claimed=new Map();
 const customers=new Set(list(d,'customers').map(r=>r?.id)),suppliers=new Set(list(d,'suppliers').map(r=>r?.id));
 const invoices=new Map(list(d,'invoices').filter(Boolean).map(r=>[r.id,r])),bills=new Map(list(d,'bills').filter(Boolean).map(r=>[r.id,r]));
 const credits=new Map(list(d,'creditNotes').filter(Boolean).map(r=>[r.id,r]));
 for(const [k,m] of [['invoices',invoices],['bills',bills]])for(const r of m.values()){
  if(r.creditedBy&&!credits.has(r.creditedBy))add('missing_credit_note',k+':'+r.id,'Missing credited document');
  for(const p of Array.isArray(r.payments)?r.payments:[])if(p?.jeId&&!entries.has(p.jeId))add('missing_payment_entry',k+':'+r.id,'Missing payment entry '+p.jeId);
 }

 for(const k of linked){
  if(d[k]!==undefined&&!Array.isArray(d[k])){add('collection_type',k,'Expected array');continue}
  const ids=new Set();
  for(const [i,r] of list(d,k).entries()){
   const ref=k+':'+(r?.id||i);
   if(!obj(r)||!str(r.id)){add('document_id',ref,'Missing document ID');continue}
   if(r.no!==undefined&&!validTransactionNumber(r.no))add('transaction_number',ref,'Invalid internal transaction number');
   if(ids.has(r.id))add('duplicate_document',ref,'Duplicate document ID');ids.add(r.id);
   if((k==='invoices'||k==='creditNotes')&&!customers.has(r.customerId))add('missing_customer',ref,'Unknown customer');
   if(k==='bills'&&!suppliers.has(r.supplierId))add('missing_supplier',ref,'Unknown supplier');
   if(k==='creditNotes'&&!list(d,'invoices').some(x=>x?.no===r.origIrn&&(CreditNotes.financial(r)?x.id===r.originalInvoiceId&&x.customerId===r.customerId&&!x.creditedBy:x.creditedBy===r.id)))add('missing_original_invoice',ref,'Missing original invoice / reciprocal credit link');
   if(k==='payments'){
    const incoming=r.kind==='in',outgoing=r.kind==='out',amount=cents(r.amount);
    if(!incoming&&!outgoing||!(incoming?customers:suppliers).has(r.partnerId))add('missing_payment_partner',ref,'Invalid payment kind or partner');
    if(amount===null||amount<=0)add('payment_amount',ref,'Invalid payment amount');
    if(!Array.isArray(r.allocations))add('payment_allocations',ref,'Invalid payment allocation list');
    else {
     let total=0;
     for(const a of r.allocations){
      const doc=(incoming?invoices:bills).get(a?.docId),value=cents(a?.amount);
      if(!doc||(incoming?doc.customerId:doc.supplierId)!==r.partnerId)add('allocation_document',ref,'Allocation document is missing or belongs to another partner');
      if(value===null||value<=0)add('allocation_amount',ref,'Invalid allocated amount');else total+=value;
     }
     const advance=cents(r.advance??0);
     if(advance===null||total+advance!==amount)add('allocation_total',ref,'Allocations plus advance must equal payment amount');
    }
   }
   const j=entries.get(r.jeId);
   if(!j){add('missing_document_entry',ref,'Missing linked journal entry');continue}
   if(claimed.has(r.jeId))add('shared_document_entry',ref,'Entry also linked to '+claimed.get(r.jeId));
   claimed.set(r.jeId,ref);
   const expected={invoices:'INV',bills:'BILL',creditNotes:'CN',payments:r.kind==='in'?'RCPT':r.kind==='out'?'PAY':null}[k];
   // Payment journals may also be posted through other legitimate workflows.
   if(k!=='payments'&&j.source!==expected)add('wrong_document_entry',ref,'Unexpected journal source '+j.source);
   if(k!=='payments'&&cents(r.total)!==null&&Array.isArray(j.lines)){
    const gross=j.lines.reduce((n,l)=>n+(cents(l?.debit)??0),0);
    if(gross!==cents(r.total))add('document_total',ref,'Document total differs from journal debit total');
   }else if(k!=='payments'&&cents(r.total)===null)add('document_amount',ref,'Invalid document total');
   if(k==='payments'&&Array.isArray(j.lines)&&cents(r.amount)!==null){
    const side=r.kind==='in'?'debit':'credit',bank=j.lines.filter(l=>l?.account===r.account).reduce((n,l)=>n+(cents(l[side])??0),0);
    if(bank!==cents(r.amount))add('payment_journal_total',ref,'Payment amount differs from cash/bank journal lines');
   }
   if(r.cogsJeId&&!entries.has(r.cogsJeId))add('missing_cogs_entry',ref,'Missing linked cost-of-sales entry');
  }
 }
 for(const [i,r] of list(d,'payrolls').entries()){
  const ref='payrolls:'+(r?.id||i),j=entries.get(r?.jeId);
  if(!r||!j||j.source!=='PAYROLL')add('missing_payroll_entry',ref,'Missing payroll journal');
  if(j&&cents(r?.grossTotal)!==null&&cents(r?.gosiErTotal)!==null&&Array.isArray(j.lines)){
   const dr=j.lines.reduce((n,l)=>n+(cents(l?.debit)??0),0);
   if(dr!==cents(r.grossTotal)+cents(r.gosiErTotal))add('payroll_total',ref,'Payroll expense and journal are inconsistent');
  }
  for(const p of Array.isArray(r?.payments)?r.payments:[])if(p?.jeId&&!entries.has(p.jeId))add('missing_payroll_payment',ref,'Missing salary payment journal');
 }
 inspectPhysicalStock(d,add);
 for(const move of list(d,'stockMoves')){
  const ids=Array.isArray(move?.serialIds)?move.serialIds:[];
  const numbers=Array.isArray(move?.serials)?move.serials:[];
  if(new Set(ids).size!==ids.length||new Set(numbers).size!==numbers.length){
   add('duplicate_stock_serial',move.id,'A stock movement cannot contain the same serial number twice');
  }
 }
 for(const [k,arr] of [['stockDocs',list(d,'stockDocs')],['advanceApplications',list(d,'advanceApplications')],['advanceRefunds',list(d,'advanceRefunds')],['eosSettlements',list(d,'eosSettlements')],['employeeExpenses',list(d,'employeeExpenses')]])for(const r of arr){
  if(r?.jeId&&!entries.has(r.jeId))add('missing_linked_entry',k+':'+r.id,'Missing linked journal '+r.jeId);
  if(r?.paymentJeId&&!entries.has(r.paymentJeId))add('missing_linked_payment',k+':'+r.id,'Missing linked payment journal');
 }
 for(const asset of list(d,'assets'))if(asset?.disposal?.jeId&&!entries.has(asset.disposal.jeId))
  add('missing_disposal_entry',asset.id,'Missing asset disposal journal');
 for(const loan of list(d,'employeeLoans'))for(const repayment of list(loan,'repayments')){
  if(!entries.has(repayment.jeId))add('missing_loan_settlement',loan.id,'Missing loan settlement journal');
  if(!list(d,'payrolls').some(p=>p.id===repayment.payrollId))add('missing_settlement_payroll',loan.id,'Missing payroll linked to loan settlement');
 }
 for(const j of entries.values()){
  for(const k of ['reversedBy','reversalOf'])if(j[k]&&(!entries.has(j[k])||entries.get(j[k])[k==='reversedBy'?'reversalOf':'reversedBy']!==j.id))add('missing_reversal',j.id,'Missing reciprocal '+k+' journal entry');
 }
 const timesheets=new Map(list(d,'supplierTimesheets').filter(Boolean).map(t=>[t.id,t]));
 for(const [id,t] of timesheets){
  if(t.holidayDates!==undefined&&(!Array.isArray(t.holidayDates)||new Set(t.holidayDates).size!==t.holidayDates.length||t.holidayDates.some(x=>!date(x)||!date(t.startDate)||!date(t.endDate)||x<t.startDate||x>t.endDate)))add('invalid_holidays',id,'Official holiday dates must be unique and within the selected period');
  if(t.billId){const b=bills.get(t.billId);if(!b||b.stsId!==id||b.supplierId!==t.supplierId||(t.status??'approved')!=='approved')add('timesheet_bill_link',id,'Billed timesheet must have one reciprocal bill for its supplier and be approved');}
 }
 for(const [id,b] of bills)if(b.stsId){const t=timesheets.get(b.stsId);if(!t||t.billId!==id||t.supplierId!==b.supplierId)add('bill_timesheet_link',id,'Bill must link to its own supplier and reciprocal timesheet');}
 const bookings=new Map();
 for(const c of list(d,'contracts')){
  if(c?.status!=='active')continue;
  for(const u of list(c,'units')){
   if(!u?.unitId)continue;
   const assigned=bookings.get(u.unitId)||[];
   for(const prior of assigned)if(prior.id!==c.id&&rentalDatesOverlap(prior,c)){
    add('rental_overlapping_contract',u.unitId+'|'+[prior.id,c.id].sort().join('|'),'Equipment cannot be assigned to overlapping rental contracts');
   }
   assigned.push(c);bookings.set(u.unitId,assigned);
  }
 }
 return issues.concat(Commercial.inspectCommercial(d),CreditNotes.inspect(d));
}
/* Checks on records added or changed by a save (historical data is left as it is). */
const live=r=>r&&typeof r==='object'&&!['void','voided','cancelled','canceled','reversed'].includes(String(r.status||'').toLowerCase());
function savedChanges(key,next,old){
 const before=new Map(list(old,key).filter(Boolean).map(r=>[r.id,r]));
 return list(next,key).filter(r=>r&&!eq(before.get(r.id),r)).map(r=>[r,before.get(r.id)]);
}
// A posted vendor bill keeps its accounting facts while its journal entry exists. Resetting it to a draft removes the
// entry in the same save (and the period locks apply to that entry); otherwise the bill cannot be changed or deleted.
const BILL_FACTS=['date','supplierId','supplierInvNo','lines','net','vat','total','byCat','jeId','no'];
// Receiving stock against a bill line records progress on the line; that is not a change to the bill.
const billFact=(b,f)=>f==='lines'?list(b,'lines').map(l=>l&&typeof l==='object'?Object.fromEntries(Object.entries(l).filter(([k])=>!['recvBase','recvValue'].includes(k))):l):b?.[f];
function postedBillIssues(next,old){
 const bad=[],entries=new Set(list(next,'journal').map(j=>j?.id)),now=new Map(list(next,'bills').filter(Boolean).map(b=>[b.id,b]));
 for(const b of list(old,'bills')){
  if(!b?.jeId||!entries.has(b.jeId))continue;
  const c=now.get(b.id);
  if(!c)bad.push({code:'posted_bill_immutable',ref:b.no||b.id,detail:'A posted vendor bill cannot be deleted while its journal entry exists. Reset it to draft instead.'});
  else if(BILL_FACTS.some(f=>!eq(billFact(b,f),billFact(c,f))))bad.push({code:'posted_bill_immutable',ref:b.no||b.id,detail:'A posted vendor bill cannot be changed. Reset it to draft, or record a supplier credit.'});
 }
 return bad;
}
// Paid amounts follow money: a document's paid amount rises only with a new posted entry in the same save, never
// exceeds its total, and receipts or payments cannot allocate more than a document's total.
function settlementIssues(next,old){
 const bad=[],oldIds=new Set(list(old,'journal').map(j=>j?.id)),newEntry=list(next,'journal').some(j=>j&&!oldIds.has(j.id));
 const paidOf=(k,d)=>k==='bills'?(cents(d?.paid??0)??0):(cents(d?.paidTrade??0)??0)+(cents(d?.paidRet??0)??0);
 const touched=new Set();
 for(const k of ['invoices','bills'])for(const [d,p] of savedChanges(k,next,old)){
  touched.add(d.id);
  const paid=paidOf(k,d),total=cents(d.total);
  if(total!==null&&paid>total)bad.push({code:'overpaid_document',ref:d.no||d.id,detail:'Paid amount exceeds the document total'});
  if(paid>paidOf(k,p)&&!newEntry)bad.push({code:'paid_without_payment',ref:d.no||d.id,detail:'Record a receipt or payment to change the paid amount'});
 }
 for(const [pay] of savedChanges('payments',next,old))for(const a of list(pay,'allocations'))if(a?.docId)touched.add(a.docId);
 if(!touched.size)return bad;
 const allocated=new Map();
 for(const pay of list(next,'payments'))if(live(pay))for(const a of list(pay,'allocations'))if(touched.has(a?.docId))allocated.set(a.docId,(allocated.get(a.docId)||0)+(cents(a.amount)??0));
 for(const k of ['invoices','bills'])for(const d of list(next,k))if(d&&allocated.has(d.id)&&cents(d.total)!==null&&allocated.get(d.id)>cents(d.total))
  bad.push({code:'overallocated_document',ref:d.no||d.id,detail:'Receipts or payments allocate more than the document total'});
 return bad;
}
// One payroll per month and one bill per supplier invoice number.
function duplicateIssues(next,old){
 const bad=[];
 const runs=new Map();for(const p of list(next,'payrolls'))if(live(p)&&p.period)runs.set(p.period,(runs.get(p.period)||0)+1);
 for(const [p] of savedChanges('payrolls',next,old))if(live(p)&&runs.get(p.period)>1)bad.push({code:'duplicate_payroll',ref:p.period,detail:'Payroll for this month has already been posted'});
 const invNo=b=>b.supplierId+'|'+String(b.supplierInvNo||'').trim().toLowerCase(),seen=new Map();
 for(const b of list(next,'bills'))if(b&&String(b.supplierInvNo||'').trim())seen.set(invNo(b),(seen.get(invNo(b))||0)+1);
 for(const [b] of savedChanges('bills',next,old))if(String(b.supplierInvNo||'').trim()&&seen.get(invNo(b))>1)bad.push({code:'duplicate_supplier_invoice',ref:b.supplierInvNo,detail:'A bill with this supplier invoice number already exists'});
 return bad;
}
function issuedDocumentChanges(next,old,strict,archived=null,accountingReset=false){
 // The administrator's accounting reset (no fiscal documents on the server) empties every accounting record and starts
 // the counter again; nothing else may remove an issued document or roll the counter back.
 if(accountingReset&&require('./accounting-reset.js').isReset(next))return [];
 const bad=[];
 const additions=[];
 // A division is a reporting classification; it may be assigned to an issued document later.
 const mutable=new Set(['paidTrade','paidRet','paid','payments','creditedBy','refunded','refunds','paymentStatus','division','sentLog','notes']);
 const journals=new Map(list(old,'journal').filter(Boolean).map(row=>[row.id,row]));
 const nextJournals=new Map(list(next,'journal').filter(Boolean).map(row=>[row.id,row]));
 for(const key of ['invoices','creditNotes']){
  const nextDocs=new Map(list(next,key).filter(Boolean).map(row=>[row.id,row]));
  const priorDocs=list(old,key).filter(Boolean), priorIds=new Set(priorDocs.map(row=>row.id));
  for(const doc of nextDocs.values())if(!priorIds.has(doc.id)&&(doc.irn||doc.hash||doc.icv)&&!archived?.has(doc.id))additions.push(doc);
  for(const doc of priorDocs){
   // A verified year archive takes issued documents out of the live data, or puts them back, unchanged.
   if(archived?.has(doc.id)&&!nextDocs.has(doc.id))continue;
   // An explicit backup restore may replace legacy non-fiscal records.
   if(strict&&!doc.irn&&!doc.hash&&!doc.icv)continue;
   const current=nextDocs.get(doc.id);
   const refundScope=doc.localFiscalTestOnly===true&&FiscalPostingReceipt.rows(old).some(r=>r.invoiceId===doc.id&&r.invoiceHashScope===FiscalPostingReceipt.REFUND_SCOPE);
   const mutableField=f=>mutable.has(f)||refundScope&&['fiscalRefunds','fiscalRefundedTrade','fiscalRefundedRet'].includes(f);
   const protectedFields=Object.keys(doc).filter(field=>!mutableField(field));
   if(!current||protectedFields.some(field=>!eq(doc[field],current[field]))||
    Object.keys(current).some(field=>!mutableField(field)&&!Object.hasOwn(doc,field))){
    bad.push({code:'issued_document_immutable',ref:doc.id,detail:'Issued tax documents cannot be deleted or amended. Correct invoices with a credit note.'});
    continue;
   }
   for(const id of [doc.jeId,doc.cogsJeId].filter(Boolean)){
    const previous=journals.get(id), entry=nextJournals.get(id);
    if(previous&&(!entry||['date','source','lines'].some(field=>!eq(previous[field],entry[field]))))
     bad.push({code:'issued_journal_immutable',ref:id,detail:'The journal of an issued tax document cannot be removed, renumbered or changed.'});
   }
  }
 }
 const previousIcv=old?.icv||0;
 if(previousIcv&&((next.icv||0)<previousIcv||next.icv===previousIcv&&!eq(next.lastHash,old.lastHash)))
  bad.push({code:'tax_sequence_history',ref:'ICV',detail:'The issued tax sequence and last hash cannot be rolled back or replaced.'});
 if(old&&!strict&&(additions.length||!eq(next.icv,old.icv)||!eq(next.lastHash,old.lastHash))){
  let number=previousIcv,hash=old.lastHash||firstTaxHash;
  for(const doc of additions.sort((a,b)=>a.icv-b.icv)){
   number++;
   if(doc.icv!==number||doc.pih!==hash||!str(doc.hash)||!str(doc.irn)||doc.no!==doc.irn)
    bad.push({code:'invalid_tax_append',ref:doc.id,detail:'A tax document must extend the current counter and hash chain exactly once.'});
   // The hash in the chain must be the hash of the document's own XML (without its QR code), as the browser computes it.
   if(typeof doc.xml==='string'&&str(doc.qr)){
    const unsigned=doc.xml.replace('<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">'+doc.qr+'</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>','');
    if(Buffer.from(createHash('sha256').update(unsigned,'utf8').digest('hex'),'latin1').toString('base64')!==doc.hash)
     bad.push({code:'tax_hash_mismatch',ref:doc.id,detail:'The document hash does not match its XML.'});
   }
   hash=doc.hash;
  }
  if(next.icv!==number||next.lastHash!==hash)
   bad.push({code:'tax_sequence_history',ref:'ICV',detail:'The counter and last hash must match the new tax documents.'});
 }
 return bad;
}
const ExpensePolicy=require('../public/js/expense-policy.js');
const SalesActivities=require('../public/js/sales-activity-policy.js');
function expenseIssues(next,old,user){
 const issues=[],previous=new Map(list(old,'employeeExpenses').map(x=>[x.id,x]));
 const entries=new Map(list(next,'journal').map(j=>[j.id,j]));
 const prior=new Map(list(old,'journal').map(j=>[j.id,j]));
 const seen=new Set(),used=new Set(),refs=new Set();
 // Approving claims is HR work (owner, 27 Dec 2026); the expense account mapping stays with the admin.
 const allowed=kind=>!user||user.role==='admin'||kind==='approve'&&require('../public/js/access-policy.js').canAction(user,'hr','approve');
 const map=next.settings?.expenseAccounts||{};
 const changed=!eq(map,old?.settings?.expenseAccounts||{});
 if(changed&&old&&!allowed())issues.push({code:'expense_mapping',ref:'settings',detail:'Administrator required'});
 if(!map||typeof map!=='object'||Array.isArray(map)||Object.keys(map).some(k=>!ExpensePolicy.account(next,k)))
  issues.push({code:'expense_mapping',ref:'settings',detail:'Choose active expense accounts'});
 for(const x of list(next,'employeeExpenses')){
  const p=previous.get(x.id);
  const reject=detail=>issues.push({code:'expense',ref:x.id,detail});
  if(seen.has(x.id)||!x.id)reject('Duplicate or missing claim number');
  seen.add(x.id);
  const ref=x.empId+'|'+String(x.reference||'').trim().toLowerCase();
  const duplicate=x.reference&&refs.has(ref);
  if(x.reference&&x.status!=='rejected')refs.add(ref);
  const linked=[x.jeId,x.paymentJeId].filter(Boolean);
  for(const id of linked){
   if(used.has(id))reject('A journal cannot settle two claims');
   used.add(id);
  }
  if(eq(p,x)&&linked.every(id=>eq(entries.get(id),prior.get(id))))continue;
  const company=x.paidBy==='company';
  if(x.receipt){try{require('../public/js/order-attachment.js').validate(x.receipt)}catch{reject('Invalid expense receipt')}}
  else if(old&&!['draft','rejected'].includes(x.status)&&(!p||['draft','submitted','rejected'].includes(p.status)))reject('Receipt required');
  if(company&&!list(next,'journals').some(j=>j.account===x.cash&&['bank','cash'].includes(j.type)))reject('Select company cash or bank');
  const upload=x.status==='draft'&&x.receipt&&!x.empId&&x.amount===0&&x.vat===0;
  if(!upload&&(!date(x.date)||!list(next,'employees').some(e=>e.id===x.empId)||!String(x.description||'').trim()||!(cents(x.amount)>0)||cents(x.vat)===null||x.vat&&(!String(x.reference||'').trim()||cents(x.vat)!==Math.round(cents(x.amount)*.15))||duplicate&&x.status!=='rejected'))reject('Check employee, date, unique receipt and standard VAT');
  if(!Object.hasOwn(ExpensePolicy.categories,x.category))reject('Invalid expense category');
  const historic=p?.status==='posted'||!old;
  const account=historic?(p?.expenseAccount||x.expenseAccount||({travel:'5400',accommodation:'5410',meals:'5420',other:'5490'})[x.category]):ExpensePolicy.account(next,x.category);
  if(x.status==='posted'&&(!account||(!historic&&x.expenseAccount!==account)||(p?.status==='posted'&&p.expenseAccount!==x.expenseAccount)))reject('Assign the category to an active expense account before posting');
  if(old){
   const transitions={draft:['draft','submitted'],submitted:['draft','approved','rejected'],rejected:['draft'],approved:['posted','draft'],posted:['posted']};
   if(!p?!['draft','submitted'].includes(x.status):!transitions[p.status]?.includes(x.status)||p.paid)reject('Invalid claim transition');
   if(p?.status==='submitted'&&x.status==='draft'&&!allowed('approve'))reject('HR approval required to reset a submission');
   // Package A3.3: the manager can reset an approved, unposted claim to draft; the approval is cleared.
   if(p?.status==='approved'&&x.status==='draft'&&(!allowed('approve')||x.approvedBy))reject('HR approval required to reset an approval');
   if(p&&(!['draft','submitted'].includes(x.status)||p.status==='submitted')&&['receipt','cash','paidBy','vendor','amount','vat','date','reference','category','description','empId'].some(k=>!eq(p[k],x[k])))reject('Resubmit changed claims before approval');
   if(['approved','rejected'].includes(x.status)&&!allowed('approve'))reject('HR approval required');
   if(x.status==='posted'&&p?.status==='approved'&&user&&!require('../public/js/access-policy.js').can(user,'accounting','write'))reject('Accounting access required to post expenses');
   if(x.status==='approved'&&user&&x.approvedBy!==user.username)reject('Approval must match the signed-in manager');
   if(p?.approvedBy&&x.status!=='draft'&&x.approvedBy!==p.approvedBy)reject('The approving manager cannot be changed');
   if(x.status==='rejected'&&!String(x.reason||'').trim())reject('Enter a rejection reason');
   if(x.paid&&!company&&p?.status!=='posted')reject('Post the claim before paying');
  }
  if(x.status!=='posted'){if(x.jeId||x.paid||x.paymentJeId)reject('Unposted claim has financial links');continue}
  const gross=cents(x.amount)+cents(x.vat);
  function match(id,source,day,expected){
   const j=entries.get(id);
   if(!j||j.source!==source||j.date!==day||j.reversedBy||!Array.isArray(j.lines)||j.lines.length!==expected.length||
    !expected.every(([code,d,c,partner])=>j.lines.some(l=>l.account===code&&cents(l.debit||0)===d&&cents(l.credit||0)===c&&(!partner||l.partner===partner))))reject('Claim and ledger must match');
  }
  if(p?.jeId&&(p.jeId!==x.jeId||!eq(prior.get(p.jeId),entries.get(x.jeId))))reject('Posted claim entry is protected');
  match(x.jeId,'HR-EXP',x.date,[[account,cents(x.amount),0,x.empId],[company?x.cash:'2350',0,gross,x.empId],...(x.vat?[['1300',cents(x.vat),0]]:[])]);
  if(company){
   if(!x.paid||x.paidDate!==x.date||x.paymentAccount!==x.cash||x.paymentJeId||x.paymentNo!==x.jeId)reject('Company expense must be settled on posting');
  }else if(x.paid){
   if(!date(x.paidDate)||x.paidDate<x.date||x.paymentNo!==x.paymentJeId||!list(next,'journals').some(j=>j.account===x.paymentAccount&&['bank','cash'].includes(j.type)))reject('Invalid reimbursement date, journal or reference');
   match(x.paymentJeId,'PAY',x.paidDate,[['2350',gross,0,x.empId],[x.paymentAccount,0,gross]]);
  }else if(x.paymentJeId)reject('Unexpected payment');
 }
 for(const [id,p] of previous)if(!seen.has(id)&&p.status!=='draft')issues.push({code:'expense_deleted',ref:id,detail:'Only drafts can be deleted'});
 return issues;
}
// Signed supplier timesheets (owner's decision, 22 Dec 2026): only an administrator signs an approved timesheet and the
// signed copy's reference is kept; a signed timesheet is locked; cancelling the signature needs an administrator and a
// written reason; a signed timesheet is never deleted.
function timesheetSignatureIssues(next,old,user){
 if(!old)return [];
 const issues=[],add=(ref,detail)=>issues.push({code:'timesheet_signature',ref,detail});
 const admin=!user||require('../public/js/access-policy.js').canSign(user),before=new Map(list(old,'supplierTimesheets').filter(Boolean).map(t=>[t.id,t]));
 const lockFree=new Set(['billId','billNo','signed','signatureCancel']);
 const core=t=>JSON.stringify(t,(k,v)=>lockFree.has(k)?undefined:v);
 const signed=t=>!!t?.signed?.digest;
 const seen=new Set();
 for(const t of list(next,'supplierTimesheets')){
  if(!t)continue;seen.add(t.id);const p=before.get(t.id);
  if(signed(t)&&!signed(p)){
   if(!admin)add(t.id,'Purchase approval permission is required to sign a timesheet');
   if((t.status??'approved')!=='approved')add(t.id,'Only an approved timesheet can be signed');
   if(!/^[a-f0-9]{64}$/.test(String(t.signed.digest)))add(t.id,'The signed copy reference is missing');
   if(p&&core(p)!==core(t))add(t.id,'Sign the timesheet as it was approved');
  }
  if(signed(p)&&signed(t)&&(core(p)!==core(t)||!eq(p.signed,t.signed)))add(t.id,'A signed timesheet is locked; cancel the signature first');
  if(signed(p)&&!signed(t)){
   if(!admin)add(t.id,'Purchase approval permission is required to cancel a signature');
   if(!String(t.signatureCancel?.reason||'').trim())add(t.id,'Enter the reason for cancelling the signature');
   if(core(p)!==core(t))add(t.id,'Cancel the signature before changing the timesheet');
  }
 }
 for(const [id,p] of before)if(!seen.has(id)&&signed(p))add(id,'A signed timesheet cannot be deleted');
 return issues;
}
// Vendor bill files (owner, 26 Dec 2026): a new vendor bill is posted with the vendor's invoice file, and a posted
// bill keeps at least one file. Company control settings.g1.billFileRequired (on unless turned off); imported history
// is accepted from an administrator. Whole-company replacement and restore are not checked here.
function billFileIssues(next,old,user){
 if(next.settings?.g1?.billFileRequired===false)return [];
 const count=data=>{const m=new Map();for(const a of list(data,'billAttachments'))if(a?.billId)m.set(a.billId,(m.get(a.billId)||0)+1);return m;};
 const now=count(next),before=count(old),prev=new Set(list(old,'bills').map(b=>b?.id)),out=[];
 for(const b of list(next,'bills')){if(!b?.id)continue;
  if(!prev.has(b.id)){if(b.imported===true&&user?.role==='admin')continue;
   if(!now.get(b.id))out.push({code:'bill_file',ref:b.no||b.id,detail:"Attach the vendor's invoice file before posting the vendor bill"});}
  else if(before.get(b.id)&&!now.get(b.id))out.push({code:'bill_file_kept',ref:b.no||b.id,detail:'A posted vendor bill must keep at least one attachment'});
 }
 return out;
}
function guard(next,old,{strict=false,locks=true,accountingReset=false,user,onSalesApprovals,archived=null,storedProblem=null,fiscalReceiptPermit=null,advanceRecognitionPermit=null,advanceSettlementPermit=null}={}){
 require('./zatca-advance-recognition-record').guard(next,old,advanceRecognitionPermit);
 require('./zatca-advance-settlement-record').guard(next,old,advanceSettlementPermit);
 FiscalPostingReceipt.guard(next,old,fiscalReceiptPermit);
 const after=inspect(next);
 // Legacy defects remain visible and may be repaired; a write may never introduce more defects.
 const prior=new Map();
 if(old&&!strict)for(const x of inspect(old)){const k=JSON.stringify(x);prior.set(k,(prior.get(k)||0)+1)}
 const bad=after.filter(x=>{const k=JSON.stringify(x),n=prior.get(k)||0;if(n){prior.set(k,n-1);return false}return true});
 bad.push(...Commercial.transitionCommercial(next,old),...fleetAvailabilityChanges(next,old),...issuedDocumentChanges(next,old,strict,archived,accountingReset),...CreditNotes.transition(next,old,{strict,archived,accountingReset,user}));
 if(old&&!strict){
  for(const key of ['deliveryNotes','poReceipts']){
   if(old[key]===next[key])continue;
   const kept=new Set(list(next,key).map(x=>x.id));
   for(const doc of list(old,key)){
    if(kept.has(doc.id)||archived?.has(doc.id))continue;
    const linked=key==='deliveryNotes'
     ?doc.invId||doc.billedInvId||list(old,'invoices').some(i=>list(i,'dnIds').includes(doc.id)||list(i,'fulfillment').some(f=>f.kind==='dn'&&f.id===doc.id))
     :doc.billId||list(old,'bills').some(b=>b.poId&&b.poId===doc.poId&&list(b,'lines').some(l=>l.poLineId&&list(doc,'lines').some(row=>row.poLineId===l.poLineId)));
    if(linked)bad.push({code:'linked_fulfillment',ref:doc.no||doc.id,detail:'A billed delivery or receipt cannot be deleted.'});
   }
  }
 }
 if(old&&!strict&&!eq(next.payRequests||[],old.payRequests||[]))bad.push({code:'legacy_request',ref:'PRQ',detail:'Use Requests & approvals'});
 bad.push(...expenseIssues(next,strict?null:old,user),...attachmentIssues(next,old,{strict,storedProblem}));
 if(!strict)bad.push(...SalesActivities.issues(next,old));
 if(old&&!strict)bad.push(...billFileIssues(next,old,user));
 if(old&&!strict)bad.push(...postedBillIssues(next,old),...settlementIssues(next,old),...duplicateIssues(next,old));
 bad.push(...timesheetSignatureIssues(next,strict?null:old,user));
 // A product used by a sales order is archived, not deleted, so the orders keep their product.
 if(old&&!strict){const kept=new Set(list(next,'items').map(i=>i?.id)),used=new Set(list(next,'salesOrders').flatMap(so=>list(so,'lines').map(l=>l?.itemId)).filter(Boolean));
  for(const it of list(old,'items'))if(it&&!kept.has(it.id)&&used.has(it.id))bad.push({code:'item_in_use',ref:it.code||it.id,detail:'A product used in a sales order cannot be deleted; archive it instead'});}
 if(!strict)bad.push(...Divisions.issues(next,old));
 // Equipment: one customer at a time, one supplier for good. Existing conflicts stay visible; a write cannot add one.
 bad.push(...(old&&!strict?Equipment.added(old,next):Equipment.issues(next)));
 const mapping=data=>[data?.settings?.vatLedger,data?.settings?.extraCashAccounts];
 const changedMapping=JSON.stringify(mapping(next))!==JSON.stringify(mapping(old));
 if(changedMapping&&old&&!strict&&user&&user.role!=='admin')
  bad.push({code:'mapping_permission',ref:'settings',detail:'Only an administrator can change reconciliation accounts.'});
 const [vat,cash]=mapping(next);
 if(vat||cash){
  const chart=new Map((Array.isArray(next.coa)?next.coa:[]).map(a=>[a?.code,a?.type]));
  const assigned=new Set(['1300','2100']);
  const banks=new Set((Array.isArray(next.journals)?next.journals:[]).filter(j=>['bank','cash'].includes(j?.type)).map(j=>j.account));
  for(const [key,list,type] of [['input',vat?.input,'asset'],['output',vat?.output,'liability'],['cash',cash,'asset']]){
   if(list===undefined)continue;
   if(!Array.isArray(list)||list.some(code=>chart.get(code)!==type||assigned.has(code)||(key!=='cash'&&banks.has(code))))
    bad.push({code:'mapping_account',ref:key,detail:'Check account types, missing accounts and overlapping VAT and cash assignments.'});
   if(Array.isArray(list))for(const code of list)assigned.add(code);
  }
 }
 let approvals=[];
 if(user&&old&&!strict){
  bad.push(...closeIssues(next,old,user),...quotationApprovalIssues(next,old,user));
  const result=assessSalesChanges(next,old,user);
  bad.push(...result.issues);
  approvals=result.approvals;
 }
 if(old){
  const removed=[];
  for(const key of ['customers','suppliers']){
   const currentIds=new Set(list(next,key).map(p=>p?.id));
   for(const p of list(old,key))if(p?.id&&!currentIds.has(p.id))removed.push(p.id);
  }
  if(removed.length){
   const references=new Set([...(strict?[]:referencedPartyIds(old,removed)),...referencedPartyIds(next,removed)]);
   for(const id of references)bad.push({code:'contact_in_use',ref:id,detail:'Contact has linked records. Deactivate it to preserve the history.'});
  }
 }
 if(old&&locks){
  for(const k of ['lockDate','salesLock','purchaseLock','taxLock']){const a=old.settings?.[k]||'',b=next.settings?.[k]||'';if(b&&!date(b)||a&&b<a)bad.push({code:'invalid_lock',ref:k,detail:'Lock date cannot move backwards or be invalid'}); }
  const before=new Map(list(old,'journal').map(j=>[j?.id,j])),now=new Map(list(next,'journal').map(j=>[j?.id,j]));
  const accounts=new Map(list(next,'coa').map(a=>[a?.code,a]));
  // The tax lock covers every entry on a VAT account, whatever posted it (manual entries, expense claims, bank charges).
  const vatAccounts=new Set(['1300','2100',...list(old.settings?.vatLedger,'input'),...list(old.settings?.vatLedger,'output')]);
  const onVat=j=>Array.isArray(j.lines)&&j.lines.some(l=>vatAccounts.has(String(l?.account)));
  for(const id of new Set([...before.keys(),...now.keys()])){
   const a=before.get(id),b=now.get(id);if(eq(a,b))continue;
   for(const j of [a,b].filter(Boolean)){
    const locked=['lockDate',...(domains[j.source]||[]),...(onVat(j)?['taxLock']:[])].find(k=>date(old.settings?.[k])&&j.date<=old.settings[k]);
    if(locked){bad.push({code:'locked_period',ref:id,detail:'Entry falls in a closed period ('+locked+')'});break}
   }
   if(b&&Array.isArray(b.lines)&&!eq(a?.lines,b.lines))for(const l of b.lines)if(accounts.get(l?.account)?.active===false)bad.push({code:'inactive_account',ref:id,detail:'Inactive account '+l.account});
  }
 }
 if(bad.length){const e=Error('Accounting integrity check failed: '+bad.slice(0,4).map(x=>x.ref+' — '+x.detail).join('; '));e.code=422;e.issues=bad;throw e}
 if(approvals.length)onSalesApprovals?.(approvals);
 return after;
}
module.exports={inspect,guard};
