'use strict';
// Server-owned immutable receipt marker for the isolated accounting recovery
// exercise. Browser/API JSON cannot create the out-of-band local test permit.
const {createHash}=require('node:crypto');
const permits=new WeakMap(),KEY='fiscalPostingReceipts';
const fail=m=>{throw Object.assign(Error(m),{code:422,rule:'FISCAL_POSTING_RECEIPT'});};
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const rows=data=>{const r=data?.[KEY];if(r===undefined)return [];if(!Array.isArray(r))fail('Fiscal posting receipt collection must be an array');return r;};
const isPermit=p=>p&&typeof p==='object'&&permits.has(p)&&process.env.NODE_ENV==='test';
function localPermit(receipt){
 if(process.env.NODE_ENV!=='test'||receipt?.mode!=='LOCAL_TEST_ONLY')fail('Local test receipt permit only');
 const p=Object.freeze({});permits.set(p,hash(receipt));return p;
}
function confirmLinked(data,r){
 if(!r||r.mode!=='LOCAL_TEST_ONLY'||typeof r.documentId!=='string'||!r.documentId||!Number.isSafeInteger(r.erpRevision)||r.erpRevision<1)fail('Invalid fiscal posting receipt identity');
 const invoices=(data.invoices||[]).filter(i=>i?.id===r.invoiceId),journals=(data.journal||[]).filter(j=>j?.id===r.journalId);
 if(invoices.length!==1||journals.length!==1||invoices[0].jeId!==r.journalId||hash(invoices[0])!==r.invoiceHash||hash(journals[0])!==r.journalHash)fail('Fiscal receipt invoice/journal missing, mismatched or altered');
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
 const seen=new Set();
 for(const r of b){if(!r||seen.has(r.documentId))fail('Duplicate fiscal posting receipt');seen.add(r.documentId);confirmLinked(next,r);}
}
module.exports={KEY,hash,rows,guard,confirmLinked,localPermit,isPermit};
