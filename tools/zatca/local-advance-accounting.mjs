// Read-only accounting/tax-point feasibility tied to actual persisted ERP
// receipts and saved supply drafts. Ordinary domestic private, one-off supply,
// invoice-basis VAT only. No ERP journal or fiscal document is posted here.
// Source: ZATCA VAT Implementing Regulations art.20 and Professional Services
// VAT Guideline §§6.1–6.2 (advance tax point and special periodic rules).
import moneyEngine from '../../server/zatca-money.js';
import preflight from '../../server/zatca-erp-preflight.js';
import accounting from '../../server/zatca-accounting-plan.js';
import Receipt from '../../server/zatca-posting-receipt.js';
import {createPrepaymentCandidate} from './local-prepayment-xml.mjs';
const {decimal,rounded,money}=moneyEngine;
const fail=m=>{throw Object.assign(Error(m),{rule:'LOCAL_ADVANCE_ACCOUNTING_CANDIDATE'});};
const arr=v=>Array.isArray(v)?v:[];
const cents=(v,f='amount')=>rounded(decimal(v,f,2));
const validDate=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const one=(list,id,label)=>{const a=arr(list).filter(x=>x?.id===id);if(a.length!==1)fail(label+' missing or duplicated');return a[0];};
const line=(account,partner,debit=0n,credit=0n)=>({account,partner,debit:money(debit),credit:money(credit)});
const todaySaudi=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'});
const noExternal=Object.freeze({officialClearanceVerified:false,postingEnabled:false,transmissionEnabled:false,sequenceConsumed:false});
function key(account,partner,side){return JSON.stringify([account,partner||'',side]);}
function exactLines(lines,expected){
 const out=new Map();
 for(const l of arr(lines)){
  const d=cents(l.debit??0,'debit'),c=cents(l.credit??0,'credit');
  if((d===0n)===(c===0n))fail('Receipt journal contains invalid signed sides');
  const k=key(l.account,l.partner||l.partnerId,d?'D':'C');out.set(k,(out.get(k)||0n)+d+c);
 }
 if(out.size!==expected.size||[...expected].some(([k,n])=>out.get(k)!==n))fail('Exact cash and customer advance receipt journal required');
}
function account(data,code,type){
 const a=arr(data.coa).filter(x=>x?.code===code);if(a.length!==1||a[0].type!==type||a[0].active===false)fail('Active '+type+' account '+code+' required');
}
function scope(classification){
 if(!classification||classification.kind!=='ORDINARY_PRIVATE_DOMESTIC_ONE_OFF_CONSIDERATION'||classification.vatBasis!=='invoice'||classification.refundableDeposit!==false||classification.continuousSupply!==false||classification.governmentContract!==false||classification.previousTaxInvoice!==false||classification.supplyPerformedAtReceipt!==false||typeof classification.contractReference!=='string'||!classification.contractReference.trim()||classification.contractReference.length>120)fail('Explicit eligible contractual advance and tax policy required; review other cases separately');
}
function draft(erp,draftId,today){
 if(!erp?.data||!Number.isSafeInteger(erp.meta?.rev)||erp.meta.rev<1)fail('Persisted ERP revision required');
 const p=preflight.prepare(erp.data,'direct',draftId,erp.meta.rev);
 if(!p.snapshot||!p.source||p.output.errors.length||p.snapshot.flags?.exported)fail('Saved ordinary domestic direct supply draft required');
 const plan=accounting.plan(erp.data,'direct',draftId,erp.meta.rev,{today});
 if(!validDate(p.snapshot.supplyDate)||p.snapshot.supplyEndDate||p.source.accountingDate!==p.snapshot.supplyDate)fail('This one-off workflow requires accounting date equal to actual supply date');
 if(p.snapshot.financial.lines.some(l=>l.category!=='S'||l.rate!==p.snapshot.financial.lines[0].rate))fail('Only a single standard VAT rate is supported by this accounting candidate');
 return {snapshot:p.snapshot,plan,customerId:p.source.customerId,supplyDate:p.snapshot.supplyDate};
}
function receiptEvidence(data,id,customerId,supplyDate,today){
 const r=one(data.payments,id,'Posted customer advance receipt');
 if(r.kind!=='in'||r.partnerId!==customerId||!validDate(r.date)||r.date>=supplyDate||r.date>today||r.date<data.fyStart||['lockDate','salesLock','taxLock'].some(k=>data.settings?.[k]&&r.date<=data.settings[k]))fail('Receipt must belong to the customer and precede supply in an open period');
 if(!Array.isArray(r.allocations)||r.allocations.length||r.directInvoice||arr(r.links).length||cents(r.advance,'advance')!==cents(r.amount,'amount')||cents(r.amount)<=0n)fail('Unallocated whole customer receipt required');
 if(arr(data.advanceApplications).some(x=>x.partnerId===customerId)||arr(data.advanceRefunds).some(x=>x.partnerId===customerId))fail('Earlier advance activity requires allocation reconciliation');
 const j=one(data.journal,r.jeId,'Posted customer advance journal');
 if(j.source!=='RCPT'||j.date!==r.date||j.reversedBy||j.reversalOf||j.draft||arr(data.journal).some(x=>x.reversalOf===j.id))fail('Unreversed actual receipt journal required');
 if(!arr(data.journals).some(x=>x.code===r.journal&&x.account===r.account&&x.active!==false&&['bank','cash'].includes(x.type)))fail('Bank or cash receipt journal required');
 account(data,r.account,'asset');account(data,'2290','liability');account(data,'2100','liability');account(data,'1200','asset');
 const gross=cents(r.amount);exactLines(j.lines,new Map([[key(r.account,'','D'),gross],[key('2290',customerId,'C'),gross]]));
 // Existing 2290 liability must reconcile to the available generic advances.
 // This restricted policy never guesses how opening balances, refunds or
 // historical allocations were consumed.
 const accountLiability=arr(data.journal).flatMap(x=>arr(x.lines)).filter(l=>l.account==='2290'&&(l.partner||l.partnerId)===customerId).reduce((n,l)=>n+cents(l.credit??0)-cents(l.debit??0),0n);
 const unallocated=arr(data.payments).filter(x=>x.kind==='in'&&x.partnerId===customerId).reduce((n,x)=>n+cents(x.advance??0),0n);
 if(accountLiability!==unallocated||gross>accountLiability)fail('Customer advance balance requires reconciliation');
 return {receipt:r,journal:j,gross};
}
export function createAdvanceAccountingCandidate(options={}){
 if(process.env.NODE_ENV!=='test'||options.isolatedTest!==true||!['sandbox','simulation'].includes(options.environment))fail('Offline synthetic accounting only');
 const xml=createPrepaymentCandidate(options),sources=new Map(),receiptIds=new Set();
 function prepareAdvance(erp,input,identity){
  scope(input?.classification);
  const today=todaySaudi(),d=draft(erp,input.draftId,today),e=receiptEvidence(erp.data,input.receiptId,d.customerId,d.supplyDate,today);
  if(receiptIds.has(input.receiptId))fail('Duplicate advance recognition candidate');
  if([...sources.values()].some(x=>x.draftId===input.draftId&&x.classification.contractReference!==input.classification.contractReference))fail('Contract reference differs from earlier classified advances');
  const rate=d.snapshot.financial.lines[0].rate,net=cents(input.taxable,'taxable'),vat=cents(input.vat,'VAT');
  if(net<=0n||net+vat!==e.gross||vat!==rounded({n:net*cents(rate,'rate'),d:10000n},0))fail('Receipt and exact taxable/VAT amount differ');
  if(identity.issueDate<e.receipt.date||identity.issueDate>today)fail('Advance XML issue date cannot precede receipt or be future dated');
  const source={...d.snapshot,businessNumber:input.businessNumber,documentType:'386',supplyDate:e.receipt.date,financial:{lines:[{description:'Synthetic taxable advance',unitCode:'PCE',quantity:'1',unitPrice:money(net),category:'S',rate}]},storedTotals:{net:money(net),vat:money(vat),total:money(e.gross)},paymentMeans:'30'};
  delete source.supplyEndDate;
  const advance=xml.advance(source,identity);
  const recognitionJournalLines=vat?[line('2290',d.customerId,vat,0n),line('2100','',0n,vat)]:[];
  const result={id:advance.id,environment:options.environment,receiptId:e.receipt.id,receiptHash:Receipt.hash(e.receipt),receiptJournalId:e.journal.id,receiptJournalHash:Receipt.hash(e.journal),draftId:input.draftId,customerId:d.customerId,partyHash:Receipt.hash({seller:d.snapshot.seller,buyer:d.snapshot.buyer}),sourceRevision:erp.meta.rev,classification:structuredClone(input.classification),taxPoint:e.receipt.date,supplyDate:d.supplyDate,rate,net:money(net),vat:money(vat),gross:money(e.gross),remainingAdvanceLiability:money(net),recognitionJournalLines,invoiceHash:advance.invoiceHash,integrityHash:advance.integrityHash,...noExternal};
  receiptIds.add(input.receiptId);sources.set(advance.id,structuredClone(result));
  return {status:'LOCAL_ADVANCE_TAX_POINT_CANDIDATE',advance,accounting:structuredClone(result)};
 }
 function prepareFinal(erp,{draftId,allocations,businessNumber},identity){
  const today=todaySaudi(),d=draft(erp,draftId,today),seen=new Set();
  if(!Array.isArray(allocations)||!allocations.length)fail('Explicit previously recognized advances required');
  const bound=[...sources.values()].filter(x=>x.draftId===draftId);
  for(const source of bound){
   if(source.customerId!==d.customerId||source.supplyDate!==d.supplyDate||source.partyHash!==Receipt.hash({seller:d.snapshot.seller,buyer:d.snapshot.buyer})||erp.meta.rev<source.sourceRevision)fail('Advance supply or party binding changed');
   const e=receiptEvidence(erp.data,source.receiptId,d.customerId,d.supplyDate,today);
   if(Receipt.hash(e.receipt)!==source.receiptHash||Receipt.hash(e.journal)!==source.receiptJournalHash)fail('Previously classified receipt or journal changed');
   if(source.rate!==d.snapshot.financial.lines[0].rate)fail('VAT rate changed; prior VAT settlement accounting requires review');
  }
  const used=allocations.map(a=>{
   const source=bound.find(x=>x.id===a.advanceId);
   if(!source||seen.has(source.id))fail('Duplicate or unrelated advance tax point');
   seen.add(source.id);return {advanceId:source.id,category:'S',rate:source.rate,taxable:a.taxable,vat:a.vat};
  });
  const final=xml.final({...d.snapshot,businessNumber,documentType:'388'},identity,used);
  const allocationNet=used.reduce((n,a)=>n+cents(a.taxable),0n),allocationVat=used.reduce((n,a)=>n+cents(a.vat),0n),gross=allocationNet+allocationVat;
  if(gross!==cents(final.calculation.prepaid)||gross>cents(d.plan.total)-cents(d.plan.retention))fail('Advance exceeds exact trade receivable; retention stays untouched');
  const settlementJournalLines=[line('2290',d.customerId,allocationNet,0n),...(allocationVat?[line('2100','',allocationVat,0n)]:[]),line('1200',d.customerId,0n,gross)];
  const taxEvents=[
   ...bound.map(p=>({date:p.taxPoint,kind:'ADVANCE_RECOGNITION_CANDIDATE',receiptId:p.receiptId,taxable:p.net,vat:p.vat})),
   {date:d.supplyDate,kind:'FINAL_SUPPLY_NET_OF_APPLIED_ADVANCES_CANDIDATE',taxable:money(cents(d.plan.net)-allocationNet),vat:money(cents(d.plan.vat)-allocationVat)}
  ];
  const balances={advanceApplied:money(gross),tradeReceivable:money(cents(d.plan.total)-cents(d.plan.retention)-gross),retentionReceivable:d.plan.retention,advanceTaxPreviouslyRecognized:money(allocationVat),currentSupplyVatNet:money(cents(d.plan.vat)-allocationVat),remainingAdvanceLiability:money(bound.reduce((n,p)=>n+cents(p.net),0n)-allocationNet)};
  return {status:'LOCAL_ADVANCE_SETTLEMENT_ACCOUNTING_CANDIDATE',final,fullSupplyJournalLines:d.plan.journalLines,settlementJournalLines,taxEvents,balances,...noExternal};
 }
 return Object.freeze({prepareAdvance,prepareFinal});
}
