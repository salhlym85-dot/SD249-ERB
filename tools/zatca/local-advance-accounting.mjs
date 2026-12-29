// Read-only accounting/tax-point feasibility tied to actual persisted ERP
// receipts and saved supply drafts. Ordinary domestic private, one-off supply,
// invoice-basis VAT only. No ERP journal or fiscal document is posted here.
// Source: ZATCA VAT Implementing Regulations art.20 and Professional Services
// VAT Guideline §§6.1–6.2 (advance tax point and special periodic rules).
import moneyEngine from '../../server/zatca-money.js';
import Receipt from '../../server/zatca-posting-receipt.js';
import {createPrepaymentCandidate} from './local-prepayment-xml.mjs';
const {money}=moneyEngine;
import Source from '../../server/zatca-advance-source.js';
const {fail,cents,line,todaySaudi,draft,receiptEvidence,prepareSource}=Source;
const noExternal=Object.freeze({officialClearanceVerified:false,postingEnabled:false,transmissionEnabled:false,sequenceConsumed:false});
export function createAdvanceAccountingCandidate(options={}){
 if(process.env.NODE_ENV!=='test'||options.isolatedTest!==true||!['sandbox','simulation'].includes(options.environment))fail('Offline synthetic accounting only');
 const xml=createPrepaymentCandidate(options),sources=new Map(),receiptIds=new Set();
 function prepareAdvance(erp,input,identity){
  const today=todaySaudi(),{d,e,result:evidence,rate,net,vat}=prepareSource(erp,input,today);
  if(receiptIds.has(input.receiptId))fail('Duplicate advance recognition candidate');
  if([...sources.values()].some(x=>x.draftId===input.draftId&&x.classification.contractReference!==input.classification.contractReference))fail('Contract reference differs from earlier classified advances');
  if(identity.issueDate<e.receipt.date||identity.issueDate>today)fail('Advance XML issue date cannot precede receipt or be future dated');
  const source={...d.snapshot,businessNumber:input.businessNumber,documentType:'386',supplyDate:e.receipt.date,financial:{lines:[{description:'Synthetic taxable advance',unitCode:'PCE',quantity:'1',unitPrice:money(net),category:'S',rate}]},storedTotals:{net:money(net),vat:money(vat),total:money(e.gross)},paymentMeans:'30'};
  delete source.supplyEndDate;
  const advance=xml.advance(source,identity);
  const result={id:advance.id,environment:options.environment,...evidence,invoiceHash:advance.invoiceHash,integrityHash:advance.integrityHash,...noExternal};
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
