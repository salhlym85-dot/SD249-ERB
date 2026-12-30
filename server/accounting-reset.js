'use strict';
/* Start accounting from zero (owner, 30 Dec 2026), before the final e-invoicing link.
   Removes every accounting record: customer invoices and credit notes, vendor bills, payments and advances, journal
   entries and drafts, stock movements, fixed assets, reconciliations and period closes, with their files. Master data
   stays (customers, suppliers, products, chart of accounts, journals, employees, equipment, settings, users), and so do
   the operational documents (quotations, sales and purchase orders, deliveries, receipts, timesheets): their invoiced and
   billed quantities and their links to removed documents are cleared. Invoice numbers, journal numbers and the
   e-invoicing counter (ICV and hash chain) start again from the beginning.
   The server refuses while the e-invoicing fiscal store holds documents, and commits the result only when the full
   integrity check passes; the previous revision stays in the backups. */
const arr=x=>Array.isArray(x)?x:[];
const clone=x=>JSON.parse(JSON.stringify(x));
const CLEARED=['journal','jeDrafts','invoices','invoiceDrafts','directInvoiceDrafts','creditNoteDrafts','creditNotes','invAttachments','bills','billDrafts',
 'billAttachments','payments','paymentDrafts','payAttachments','advanceApplications','advanceRefunds','stockMoves','stockLots','stockSerials','stockDocs',
 'bankRecons','partyRecons','partyTxRecons','balConfirmations','periodCloses','accountReviews','assets',
 // Local e-invoicing receipts of the removed documents (the server store must be empty for a reset).
 'fiscalPostingReceipts','fiscalNoteAdjustments','fiscalPhysicalReturns'];
const GENESIS_HASH='NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==';
// Numbering that is kept in counters (the others follow the remaining documents and start again by themselves).
const resetSeq=k=>/^(?:CN|JE|PAY|RCV|PDR|DRF|FA)$|^Y-(?:CN|INV|BILL|JE|PAY|RCV)-/.test(k);
const POSTING_LINKS=['jeId','paymentJeId','cogsJeId','reversalJeId','settlementJeId','postedJeId','physicalId','invId','invNo','billId','billNo',
 'billedOn','billedInvId','invoiceId','invoiceNo','invoicedOn'];
function counts(data){return Object.fromEntries(CLEARED.map(k=>[k,arr(data?.[k]).length]).filter(([,n])=>n>0));}
function plan(data){
  const d=clone(data||{}),before=counts(d);
  for(const k of CLEARED)if(Array.isArray(d[k]))d[k]=[];
  if(d.stockSeq&&typeof d.stockSeq==='object')d.stockSeq={};
  d.icv=0;d.lastHash=GENESIS_HASH;
  if(d.seq&&typeof d.seq==='object')for(const k of Object.keys(d.seq))if(resetSeq(k))delete d.seq[k];
  const unlink=r=>{if(r&&typeof r==='object')for(const k of POSTING_LINKS)delete r[k];};
  // Sales side: nothing is invoiced any more.
  for(const so of arr(d.salesOrders))for(const l of arr(so.lines)){l.invoicedQty=0;delete l.invoiceIssued;}
  for(const p of arr(d.customerPos))for(const l of arr(p.lines))if('invoicedQty' in l)l.invoicedQty=0;
  for(const n of arr(d.deliveryNotes)){unlink(n);if(n.status==='invoiced')n.status='delivered';}
  for(const t of arr(d.customerTimesheets)){unlink(t);delete t.invoiceIds;}
  // Purchase side: nothing is billed any more; receipts and timesheets stay.
  for(const p of arr(d.purchaseOrders))for(const l of arr(p.lines)){l.billedQty=0;}
  for(const g of arr(d.poReceipts))unlink(g);
  for(const t of arr(d.supplierTimesheets))unlink(t);
  // Rental logs billed through the old hourly billing.
  for(const l of arr(d.logs))unlink(l);
  // Employee claims, payroll and loans lose their postings; a posted or paid claim goes back to approved.
  for(const x of arr(d.employeeExpenses)){unlink(x);if(x.status==='posted')x.status='approved';delete x.paid;delete x.paidOn;}
  for(const k of ['payrolls','salarySlips','employeeLoans','eosSettlements'])for(const r of arr(d[k]))unlink(r);
  return {data:d,removed:before};
}
// The permit the integrity guard accepts: everything accounting is empty and the counter starts again.
function isReset(next){return CLEARED.every(k=>arr(next?.[k]).length===0)&&(next?.icv||0)===0&&next?.lastHash===GENESIS_HASH;}
module.exports={plan,counts,isReset,CLEARED,GENESIS_HASH};
