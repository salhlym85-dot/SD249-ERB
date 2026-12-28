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
function confirmLinked(data,r){
 if(!r||r.mode!=='LOCAL_TEST_ONLY'||typeof r.documentId!=='string'||!r.documentId||!Number.isSafeInteger(r.erpRevision)||r.erpRevision<1)fail('Invalid fiscal posting receipt identity');
 const isNote=['381','383'].includes(r.documentType);
 const invoices=(isNote?noteRows(data):(data.invoices||[])).filter(i=>i?.id===r.invoiceId),journals=(data.journal||[]).filter(j=>j?.id===r.journalId);
 if(invoices.length!==1||journals.length!==1||invoices[0].jeId!==r.journalId||invoiceFingerprint(invoices[0],r.invoiceHashScope)!==r.invoiceHash||hash(journals[0])!==r.journalHash)fail('Fiscal receipt invoice/journal missing, mismatched or altered');
 if([CORE_SCOPE,REFUND_SCOPE].includes(r.invoiceHashScope)){if(isNote)fail('Fiscal note fingerprint scope cannot exclude payment fields');if(r.invoiceHashScope===REFUND_SCOPE&&(!Array.isArray(invoices[0].fiscalRefunds)||typeof invoices[0].fiscalRefundedTrade!=='number'||typeof invoices[0].fiscalRefundedRet!=='number'))fail('Fiscal refund operational fields missing');Payments.validate(data,invoices[0]);}
 if(isNote&&(invoices[0].documentType!==r.documentType||invoices[0].originalInvoiceId!==r.originalInvoiceId||!(data.invoices||[]).some(i=>i.id===r.originalInvoiceId)))fail('Fiscal correction original association differs');
 if(r.cogsJournalId){const c=(data.journal||[]).filter(j=>j?.id===r.cogsJournalId);if(c.length!==1||invoices[0].cogsJeId!==r.cogsJournalId||hash(c[0])!==r.cogsJournalHash)fail('Fiscal cost-of-sales journal missing or altered');}
 if(Array.isArray(r.stockMovements))for(const move of r.stockMovements){const m=(data.stockMoves||[]).filter(x=>x?.id===move.id);if(m.length!==1||!(invoices[0].stockMoveIds||[]).includes(move.id)||hash(m[0])!==move.hash)fail('Fiscal stock movement missing or altered');}

 return true;
}
function guard(next,old,permit){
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
 for(const r of b){if(!r||seen.has(r.documentId))fail('Duplicate fiscal posting receipt');seen.add(r.documentId);confirmLinked(next,r);if([CORE_SCOPE,REFUND_SCOPE].includes(r.invoiceHashScope))Payments.guardTransition(next,old,(next.invoices||[]).find(i=>i.id===r.invoiceId));}
}
module.exports={KEY,NOTE_KEY,CORE_SCOPE,REFUND_SCOPE,invoiceFingerprint,hash,rows,noteRows,guard,confirmLinked,localPermit,isPermit};
