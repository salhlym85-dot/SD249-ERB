'use strict';
// Server-owned immutable receipt marker for the isolated accounting recovery
// exercise. Browser/API JSON cannot create the out-of-band local test permit.
const {createHash}=require('node:crypto');
const Payments=require('./zatca-payment-control');
const permits=new WeakMap(),KEY='fiscalPostingReceipts',NOTE_KEY='fiscalNoteAdjustments';
const fail=m=>{throw Object.assign(Error(m),{code:422,rule:'FISCAL_POSTING_RECEIPT'});};
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const CORE_SCOPE='FISCAL_CORE_V1',REFUND_SCOPE='FISCAL_CORE_V2';
function invoiceFingerprint(invoice,scope){
 if(scope===undefined)return hash(invoice);
 if(![CORE_SCOPE,REFUND_SCOPE].includes(scope))fail('Unknown fiscal invoice fingerprint scope');
 const {paidTrade,paidRet,payments,...core}=invoice||{};
 if(scope===REFUND_SCOPE){const {fiscalRefundedTrade,fiscalRefundedRet,fiscalRefunds,...fiscalCore}=core;return hash(fiscalCore);}
 return hash(core);
}
const rows=data=>{const r=data?.[KEY];if(r===undefined)return [];if(!Array.isArray(r))fail('Fiscal posting receipt collection must be an array');return r;};
const isPermit=p=>p&&typeof p==='object'&&permits.has(p)&&process.env.NODE_ENV==='test';
function localPermit(receipt){
 if(process.env.NODE_ENV!=='test'||receipt?.mode!=='LOCAL_TEST_ONLY')fail('Local test receipt permit only');
 const p=Object.freeze({});permits.set(p,hash(receipt));return p;
}
const noteRows=data=>{const r=data?.[NOTE_KEY];if(r===undefined)return [];if(!Array.isArray(r))fail('Fiscal note adjustment collection must be an array');return r;};
// Fiscal stock issue / cost evidence may not be duplicated, reversed, or
// silently changed by the ordinary inventory JSON API. Price corrections
// have no physical effect; a separate authorized return workflow is required.
function stockEvidence(data,invoice){
 const reject=m=>fail('Fiscal stock evidence: '+m),arr=x=>Array.isArray(x)?x:[];
 const allMoves=arr(data.stockMoves),docs=arr(data.stockDocs),serials=arr(data.stockSerials);
 const unique=(list,id,what)=>{const matches=list.filter(x=>x?.id===id);if(matches.length!==1)reject(what+' missing or duplicated');return matches[0];};
 const direct=arr(invoice.stockMoveIds);
 if(new Set(direct).size!==direct.length)reject('duplicate invoice movement reference');
 const linked=allMoves.filter(m=>m&&(m.src==='INV:'+invoice.id||m.ref===invoice.id));
 if(linked.length!==direct.length||linked.some(m=>!direct.includes(m.id)))reject('unapproved movement against fiscal invoice');
 const protectedIds=new Set(direct),physicalDocs=new Set(),evidence=[];
 for(const id of direct){const move=unique(allMoves,id,'invoice movement');if(move.src!=='INV:'+invoice.id||move.type!=='sale'||!(move.qty<0))reject('invalid original issue');}
 for(const a of arr(invoice.fulfillment).filter(x=>x?.kind==='dn'&&x.stockDocId)){
  const delivery=unique(arr(data.deliveryNotes),a.id,'delivery');
  if(delivery.physicalId!==a.stockDocId||!['delivered','pod'].includes(delivery.status)||delivery.soId!==invoice.soId||delivery.customerId!==invoice.customerId)reject('delivery link differs');
  const stock=unique(docs,a.stockDocId,'physical document');
  if(stock.type!=='delivery'||stock.sourceId!==delivery.id||stock.whId!==delivery.stockWh)reject('physical delivery association differs');
  if(!physicalDocs.has(stock.id)){
   physicalDocs.add(stock.id);evidence.push({type:'delivery',id:delivery.id,hash:hash({id:delivery.id,soId:delivery.soId,customerId:delivery.customerId,date:delivery.date,physicalId:delivery.physicalId,stockWh:delivery.stockWh,rows:delivery.rows})},{type:'physical',id:stock.id,hash:hash(stock)});
   for(const line of arr(stock.lines))for(const id of arr(line.moves)){if(protectedIds.has(id))reject('duplicate physical movement reference');const move=unique(allMoves,id,'physical movement');if(move.src!=='DN:'+stock.id||move.type!=='delivery'||!(move.qty<0))reject('invalid physical issue');protectedIds.add(id);}
  }
 }
 if(docs.some(x=>x?.reversalOf&&physicalDocs.has(x.reversalOf)))reject('physical delivery reversal requires explicit verified return');
 const protectedSerials=new Set();
 for(const id of [...protectedIds].sort()){
  const m=unique(allMoves,id,'protected movement');
  if(allMoves.some(x=>x?.reversalOf===id))reject('movement reversal requires explicit verified return');
  evidence.push({type:'movement',id,hash:hash(m)});
  const ids=arr(m.serialIds),numbers=arr(m.serials);
  if(ids.length!==numbers.length||new Set(ids).size!==ids.length||new Set(numbers).size!==numbers.length)reject('invalid original serial identities');
  for(const sid of ids){
   if(protectedSerials.has(sid))reject('duplicate protected serial');
   protectedSerials.add(sid);
   const serial=unique(serials,sid,'sold serial');
   if(serial.status!=='out'||serial.moveOutId!==m.id||serial.itemId!==m.itemId||serial.whId!==m.whId||serial.lotId!==m.lotId||!numbers.includes(serial.serial)||serials.filter(x=>x?.serial===serial.serial&&x?.itemId===serial.itemId).length!==1)reject('sold serial must remain out until verified return');
   if(allMoves.some(x=>x?.id!==id&&Number(x.seq)>Number(m.seq)&&(arr(x.serialIds).includes(sid)||x.itemId===serial.itemId&&arr(x.serials).includes(serial.serial))))reject('sold serial has an unapproved subsequent movement');
   evidence.push({type:'serial',id:sid,hash:hash(serial)});
  }
 }
 return hash(evidence.sort((a,b)=>a.type.localeCompare(b.type)||a.id.localeCompare(b.id)));
}
function confirmLinked(data,r){
 if(!r||r.mode!=='LOCAL_TEST_ONLY'||typeof r.documentId!=='string'||!r.documentId||!Number.isSafeInteger(r.erpRevision)||r.erpRevision<1)fail('Invalid fiscal posting receipt identity');
 const isNote=['381','383'].includes(r.documentType);
 const invoices=(isNote?noteRows(data):(data.invoices||[])).filter(i=>i?.id===r.invoiceId),journals=(data.journal||[]).filter(j=>j?.id===r.journalId);
 if(invoices.length!==1||journals.length!==1||invoices[0].jeId!==r.journalId||invoiceFingerprint(invoices[0],r.invoiceHashScope)!==r.invoiceHash||hash(journals[0])!==r.journalHash)fail('Fiscal receipt invoice/journal missing, mismatched or altered');
 if([CORE_SCOPE,REFUND_SCOPE].includes(r.invoiceHashScope)){if(isNote)fail('Fiscal note fingerprint scope cannot exclude payment fields');if(r.invoiceHashScope===REFUND_SCOPE&&(!Array.isArray(invoices[0].fiscalRefunds)||typeof invoices[0].fiscalRefundedTrade!=='number'||typeof invoices[0].fiscalRefundedRet!=='number'))fail('Fiscal refund operational fields missing');Payments.validate(data,invoices[0]);}
 if(isNote&&(invoices[0].documentType!==r.documentType||invoices[0].originalInvoiceId!==r.originalInvoiceId||!(data.invoices||[]).some(i=>i.id===r.originalInvoiceId)))fail('Fiscal correction original association differs');
 if(r.cogsJournalId){const c=(data.journal||[]).filter(j=>j?.id===r.cogsJournalId);if(c.length!==1||invoices[0].cogsJeId!==r.cogsJournalId||hash(c[0])!==r.cogsJournalHash)fail('Fiscal cost-of-sales journal missing or altered');}
 if(Array.isArray(r.stockMovements))for(const move of r.stockMovements){const m=(data.stockMoves||[]).filter(x=>x?.id===move.id);if(m.length!==1||!(invoices[0].stockMoveIds||[]).includes(move.id)||hash(m[0])!==move.hash)fail('Fiscal stock movement missing or altered');}

 if(!isNote){const evidence=stockEvidence(data,invoices[0]);if(r.stockEvidenceHash!==undefined&&r.stockEvidenceHash!==evidence)fail('Fiscal stock evidence: original fulfillment or stock record was altered');}
 return true;
}
function guard(next,old,permit){
 require('./zatca-stock-return-record').guard(next,old,permit);
 const a=rows(old),b=rows(next);
 if(b.length<a.length||a.some((r,i)=>hash(r)!==hash(b[i])))fail('Fiscal posting receipts cannot be deleted or modified');
 if(b.length!==a.length){
  if(b.length!==a.length+1||!isPermit(permit)||permits.get(permit)!==hash(b.at(-1)))fail('Fiscal posting receipt is server-owned; ordinary edits/imports are prohibited');
 }
 const prevNotes=noteRows(old),notes=noteRows(next);
 if(notes.length<prevNotes.length||prevNotes.some((r,i)=>hash(r)!==hash(notes[i])))fail('Fiscal note adjustments cannot be deleted or modified');
 if(notes.length!==prevNotes.length&&(notes.length!==prevNotes.length+1||!isPermit(permit)||!b.some(r=>r.invoiceId===notes.at(-1).id&&['381','383'].includes(r.documentType)&&permits.get(permit)===hash(r))))fail('Fiscal note adjustment is server-owned');
 for(const inv of next.invoices||[])if(inv&&(inv.localFiscalTestOnly===true||inv.fiscalRefunds!==undefined||inv.fiscalRefundedTrade!==undefined||inv.fiscalRefundedRet!==undefined||inv.fiscalIssueDate!==undefined)){
  if(b.filter(r=>r.invoiceId===inv.id&&r.mode==='LOCAL_TEST_ONLY'&&!r.documentType).length!==1)fail('Fiscal original requires one server-owned posting receipt');
 }
 const seen=new Set();
 for(const r of b){if(!r||seen.has(r.documentId))fail('Duplicate fiscal posting receipt');seen.add(r.documentId);confirmLinked(next,r);if(!r.documentType&&a.some(x=>x.documentId===r.documentId)){const priorInvoice=(old.invoices||[]).find(i=>i.id===r.invoiceId),currentInvoice=(next.invoices||[]).find(i=>i.id===r.invoiceId);if(stockEvidence(old,priorInvoice)!==stockEvidence(next,currentInvoice))fail('Fiscal stock evidence: previously posted evidence cannot be altered');}if([CORE_SCOPE,REFUND_SCOPE].includes(r.invoiceHashScope))Payments.guardTransition(next,old,(next.invoices||[]).find(i=>i.id===r.invoiceId));}
}
module.exports={KEY,NOTE_KEY,CORE_SCOPE,REFUND_SCOPE,invoiceFingerprint,hash,stockEvidence,rows,noteRows,guard,confirmLinked,localPermit,isPermit};
