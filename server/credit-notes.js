'use strict';
const P=require('../public/js/credit-note-policy');
const {DOMParser}=require('@xmldom/xmldom');
const NS=['urn:oasis:names:specification:ubl:schema:xsd:Invoice-2','urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2','urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2'];
function verifyXml(n){
 if(typeof n.xml!=='string'||n.xml.length>2000000||/<!\s*(DOCTYPE|ENTITY)\b/i.test(n.xml))throw Error('Unsafe credit note XML');
 const r=new DOMParser({onError:(_l,m)=>{throw Error(m);}}).parseFromString(n.xml,'application/xml').documentElement;
 const all=(x,name,ns)=>Array.from(x?.childNodes||[]).filter(y=>y.nodeType===1&&y.namespaceURI===NS[ns]&&y.localName===name);
 const one=(x,name,ns)=>{const nodes=all(x,name,ns);if(nodes.length!==1)throw Error('Missing credit note XML '+name);return nodes[0];};
 const basic=(x,name)=>one(x,name,1).textContent,agg=(x,name)=>one(x,name,2);
 const equal=(a,b)=>{if(a!==String(b))throw Error('Credit note XML does not match the accounting snapshot');};
 const mon=(a,b)=>{if(cents(Number(a))!==cents(b))throw Error('Credit note XML amounts do not match the accounting snapshot');};
 if(r.localName!=='Invoice'||r.namespaceURI!==NS[0])throw Error('Invalid credit note XML root');
 for(const [k,v] of [['ID',n.irn],['UUID',n.uuid],['IssueDate',n.issueDate],['IssueTime',n.issueTime],['InvoiceTypeCode','381'],['Note',n.reason]])equal(basic(r,k),v);
 equal(one(r,'InvoiceTypeCode',1).getAttribute('name'),n.subtype==='standard'?'0100000':'0200000');
 equal(basic(agg(agg(r,'BillingReference'),'InvoiceDocumentReference'),'ID'),n.origIrn);
 const ad=all(r,'AdditionalDocumentReference',2),ref=id=>{const x=ad.filter(v=>basic(v,'ID')===id);if(x.length!==1)throw Error('Invalid credit note XML sequence reference');return x[0];};
 equal(basic(ref('ICV'),'UUID'),n.icv);equal(basic(agg(ref('PIH'),'Attachment'),'EmbeddedDocumentBinaryObject'),n.pih);equal(basic(agg(ref('QR'),'Attachment'),'EmbeddedDocumentBinaryObject'),n.qr);
 const total=agg(r,'LegalMonetaryTotal');for(const k of ['LineExtensionAmount','TaxExclusiveAmount'])mon(basic(total,k),n.net);for(const k of ['TaxInclusiveAmount','PayableAmount'])mon(basic(total,k),n.total);
 const taxes=all(r,'TaxTotal',2);if(taxes.length!==2)throw Error('Credit note XML VAT is missing');taxes.forEach(t=>mon(basic(t,'TaxAmount'),n.vat));
 const categories=Object.entries(n.byCat).filter(([,v])=>v.taxable||v.vat),subtotals=all(taxes[0],'TaxSubtotal',2);
 if(subtotals.length!==categories.length)throw Error('Credit note XML VAT categories differ');
 for(const [cat,v] of categories){
  const found=subtotals.filter(x=>basic(agg(x,'TaxCategory'),'ID')===cat);if(found.length!==1)throw Error('Credit note XML VAT category missing');
  const x=found[0],tax=agg(x,'TaxCategory');mon(basic(x,'TaxableAmount'),v.taxable);mon(basic(x,'TaxAmount'),v.vat);
  if(Number(basic(tax,'Percent'))!==n.lines.find(l=>l.cat===cat)?.taxPercent)throw Error('Credit note XML VAT rate differs');
 }
 const seller=agg(agg(r,'AccountingSupplierParty'),'Party');equal(basic(agg(seller,'PartyTaxScheme'),'CompanyID'),n.seller.vatNo);equal(basic(agg(seller,'PartyLegalEntity'),'RegistrationName'),n.seller.nameAr||n.seller.nameEn);
 if(n.subtype==='standard'){const buyer=agg(agg(r,'AccountingCustomerParty'),'Party');equal(basic(agg(buyer,'PartyTaxScheme'),'CompanyID'),n.buyer.vat);equal(basic(agg(buyer,'PartyLegalEntity'),'RegistrationName'),n.buyer.nameAr||n.buyer.name);}
 const qr=Buffer.from(n.qr,'base64'),fields=new Map();
 for(let i=0;i<qr.length;){if(i+2>qr.length)throw Error('Invalid credit note QR');const k=qr[i++],len=qr[i++];if(fields.has(k)||i+len>qr.length)throw Error('Invalid credit note QR');fields.set(k,qr.subarray(i,i+len).toString('utf8'));i+=len;}
 if(fields.size!==5)throw Error('Unexpected ordinary credit note QR fields');
 equal(fields.get(1),n.seller.nameAr||n.seller.nameEn);equal(fields.get(2),n.seller.vatNo);equal(fields.get(3),new Date(n.issueDate+'T'+n.issueTime+'+03:00').toISOString().replace('.000Z','Z'));mon(fields.get(4),n.total);mon(fields.get(5),n.vat);
 
 const lines=all(r,'InvoiceLine',2);if(lines.length!==n.lines.length)throw Error('Credit note XML line count differs');
 lines.forEach((x,i)=>{const l=n.lines[i],item=agg(x,'Item'),cat=agg(item,'ClassifiedTaxCategory');equal(basic(x,'InvoicedQuantity'),l.qty);mon(basic(x,'LineExtensionAmount'),l.net);mon(basic(agg(x,'TaxTotal'),'TaxAmount'),l.vat);equal(basic(item,'Name'),l.descAr||l.desc);equal(basic(cat,'ID'),l.cat);if(Number(basic(cat,'Percent'))!==l.taxPercent||Number(basic(agg(x,'Price'),'PriceAmount'))!==l.price)throw Error('Credit note XML tax or price differs');});
}

const arr=(d,k)=>Array.isArray(d?.[k])?d[k]:[];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const cents=x=>Number(P.cents(x));
const byId=(d,k,id)=>arr(d,k).find(x=>x?.id===id);
const financial=n=>n?.correctionMode===P.mode;
function inspect(data){
 const bad=[];
 const add=(ref,detail)=>bad.push({code:'credit_note_correction',ref:String(ref),detail});
 const drafts=arr(data,'creditNoteDrafts'),seen=new Set(),sources=new Set();
 if(data.creditNoteDrafts!==undefined&&!Array.isArray(data.creditNoteDrafts))add('draft','Expected a credit note draft collection');
 for(const d of drafts){
  try{
   const inv=byId(data,'invoices',d.originalInvoiceId);
   if(!d||typeof d.id!=='string'||!d.id||d.id.length>120||Object.keys(d).some(k=>!['id','originalInvoiceId','customerId','date','reason','note','rows'].includes(k))||seen.has(d.id)||sources.has(d.originalInvoiceId)||!inv||inv.customerId!==d.customerId||inv.localFiscalTestOnly||
      !P.date(d.date)||d.date<(inv.date||inv.issueDate)||typeof d.reason!=='string'||d.reason.length>200||typeof d.note!=='string'||d.note.length>500||
      !Array.isArray(d.rows)||d.rows.some(r=>!r||Object.keys(r).some(k=>!['originalLineIndex','qty','price'].includes(k))))throw Error('Invalid or duplicate credit note draft');
   seen.add(d.id);sources.add(d.originalInvoiceId);
  }catch(e){add(d?.id||'draft',e.message);}
 }
 return bad;
}
function normalizeLines(lines){
 return lines.filter(l=>Number(l.debit||0)||Number(l.credit||0)).map(l=>({account:String(l.account),debit:cents(l.debit||0),credit:cents(l.credit||0),partner:l.partner||''})).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
function transition(next,old,{strict=false,archived=null,accountingReset=false,user}={}){
 const bad=[],add=(ref,detail)=>bad.push({code:'credit_note_correction',ref:String(ref),detail});
 if(accountingReset)return bad;
 if(!strict&&user&&!same(arr(next,'creditNoteDrafts'),arr(old,'creditNoteDrafts'))&&!require('../public/js/access-policy').can(user,'accounting','write'))add('draft','Accounting write access is required for credit drafts');
 for(const d of arr(next,'creditNoteDrafts')){
  if(same(d,byId(old,'creditNoteDrafts',d.id))&&!strict)continue;
  // A draft never makes ledger effects, and cannot refer to a foreign/fiscal invoice.
  const inv=byId(next,'invoices',d.originalInvoiceId);
  try{if(user&&!strict&&!require('../public/js/access-policy').can(user,'accounting','write'))throw Error('Accounting write access is required for credit drafts');if(!inv||d.customerId!==inv.customerId)throw Error('Draft does not match the original customer');P.plan(next,inv,d,{allowEmpty:true});}catch(e){add(d.id,e.message);}
 }
 const additions=arr(next,'creditNotes').filter(n=>!byId(old,'creditNotes',n.id)&&!archived?.has(n.id));
 const completed=[...arr(old,'creditNotes')];
 // Process by permanent invoice counter, so multiple documents in a single revision cannot bypass line caps.
 for(const n of additions.sort((a,b)=>(a.icv||0)-(b.icv||0))){
  const orig=arr(next,'invoices').find(i=>i.no===n.origIrn);
  try{
   if(financial(n)&&user&&!strict&&!require('../public/js/access-policy').canAction(user,'accounting','post'))throw Error('Accounting posting permission is required for financial corrections');
   if(!orig||orig.localFiscalTestOnly||arr(next,'fiscalNoteAdjustments').some(x=>x?.originalInvoiceId===orig.id)||arr(next,'fiscalPostingReceipts').some(x=>x?.invoiceId===orig.id))throw Error('Protected original invoice requires the controlled correction workflow');
   if(!financial(n)){
    if(n.correctionMode!==undefined||completed.some(c=>c.origIrn===orig.no))throw Error('Invoice already has a correction; issue only against its remaining amount');
    if(!strict&&n.irn&&(!same(n.lines,orig.lines)||n.net!==orig.net||n.vat!==orig.vat||n.total!==orig.total||n.ret!==orig.ret||orig.creditedBy!==n.id||n.customerId!==orig.customerId))throw Error('Full cancellation must reverse the entire original invoice');
   }else{
    if(n.originalInvoiceId!==orig.id||n.customerId!==orig.customerId||orig.creditedBy||!byId(old,'invoices',orig.id)&&!strict)throw Error('Corrections require a previously issued original invoice');
    if(n.id!==n.no||n.kind!=='CN'||n.date!==n.issueDate||n.subtype!==orig.subtype||!same(n.buyer,orig.buyer)||!same(n.seller,orig.seller)||typeof n.reason!=='string'||!n.reason.trim()||n.reason.length>200||String(n.note||'').length>500||n.cogsJeId||n.localFiscalTestOnly)throw Error('Credit note must use original invoice identity and tax data');
    const originalJournal=byId(next,'journal',orig.jeId);
    const full=P.journal(orig,{rows:orig.lines,vat:orig.vat,total:orig.total,ret:orig.ret||0}).map(l=>({...l,debit:l.credit,credit:l.debit}));
    if(!originalJournal||originalJournal.source!=='INV'||originalJournal.reversedBy||!same(normalizeLines(originalJournal.lines),normalizeLines(full)))throw Error('Original invoice journal must reconcile before a financial correction');
    const previous={...next,creditNotes:completed};
    const p=P.plan(previous,orig,{date:n.date,rows:n.lines.map(l=>({originalLineIndex:l.originalLineIndex,qty:l.qty,price:l.price}))});
    for(const k of ['net','vat','total','ret','retPct','byCat'])if(!same(n[k],p[k]))throw Error('Credit note totals or tax categories do not match original line calculation');
    if(!same(n.lines,p.rows))throw Error('Credit line differs from original invoice');
    const j=byId(next,'journal',n.jeId);
    if(!j||byId(old,'journal',j.id)&&!strict||j.source!=='CN'||j.date!==n.date||!same(normalizeLines(j.lines),normalizeLines(P.journal(orig,p))))throw Error('Credit note requires one matching new receivables, revenue and VAT journal entry');
    if(arr(next,'stockMoves').some(m=>m.ref===n.no||m.src==='CN:'+n.no)||arr(next,'journal').some(x=>x.id!==n.jeId&&x.id.startsWith(n.no+'-')&&x.source==='CN'))throw Error('A financial adjustment cannot move inventory or create a cost reversal');
    if(!n.irn||!n.hash||!n.qr||!n.xml||!Number.isSafeInteger(n.icv)||n.icv<=0)throw Error('Credit note must be issued through the permanent tax document sequence');
    verifyXml(n);
   }
  }catch(e){add(n.id,e.message);}
  completed.push(n);
 }
 // Once an invoice has financial corrections, its legacy single full-credit
 // flag cannot be set independently to suppress receivables or release orders.
 for(const i of arr(next,'invoices')){
  if(i.creditedBy&&arr(next,'creditNotes').some(n=>financial(n)&&n.originalInvoiceId===i.id))add(i.id,'Financial correction cannot cancel or amend the original invoice');
 }
 // Verify new ordinary refund evidence and caps; earlier historical records
 // retain their old representation.
 for(const inv of arr(next,'invoices')){
  if(!P.notes(next,inv).length)continue;
  const prior=byId(old,'invoices',inv.id),base=Array.isArray(prior?.refunds)?prior.refunds:[],current=Array.isArray(inv.refunds)?inv.refunds:[];
  try{
   if(prior&&!strict){const b=P.balance(next,inv);if((Number(inv.paidTrade||0)>Number(prior.paidTrade||0)&&b.trade<-.005)||(Number(inv.paidRet||0)>Number(prior.paidRet||0)&&b.retention<-.005))throw Error('New payment exceeds the adjusted invoice balance');}
   if(!same(base,current.slice(0,base.length)))throw Error('Posted credit refund history cannot be removed or changed');
   for(const r of base.filter(r=>r.mode===P.mode)){const before=byId(old,'journal',r.jeId),after=byId(next,'journal',r.jeId);if(!before||!same(before,after))throw Error('A posted credit refund journal cannot be changed or reversed');}
   const used=new Set(base.map(r=>r.jeId).filter(Boolean));let sum=0;
   const calc={...inv,refunds:[...base]};
   for(const r of current.slice(base.length)){
    if(r.mode!==P.mode||!P.date(r.date)||r.date> P.today()||r.date<inv.date||P.notes(next,inv).some(n=>n.date>r.date)||!r.jeId||used.has(r.jeId))throw Error('Invalid credit refund record');
    const balance=P.balance(next,calc),t=cents(r.trade),ret=cents(r.retention),amount=cents(r.amount);
    if(amount<=0||t+ret!==amount||t>Math.max(0,-Math.round(balance.trade*100))||ret>Math.max(0,-Math.round(balance.retention*100))||amount>Math.max(0,-Math.round(balance.total*100)))throw Error('Refund exceeds the remaining customer credit');
    const bank=arr(next,'journals').find(j=>j.account===r.account&&['bank','cash'].includes(String(j.type||'').toLowerCase()));
    const j=byId(next,'journal',r.jeId);
    const lines=[...(t?[{account:'1200',debit:r.trade,partner:inv.customerId}]:[]),...(ret?[{account:'1210',debit:r.retention,partner:inv.customerId}]:[]),{account:r.account,credit:r.amount}];
    if(!bank||!j||byId(old,'journal',j.id)&&!strict||j.source!=='REF'||j.date!==r.date||!same(normalizeLines(j.lines),normalizeLines(lines)))throw Error('Credit refund must use a new matching bank journal entry');
    used.add(r.jeId);sum+=amount;calc.refunds.push(r);
   }
   if(cents(inv.refunded||0)!==cents(prior?.refunded||0)+sum)throw Error('Credit refund total does not agree with its records');
  }catch(e){add(inv.id,e.message);}
 }
 return bad;
}
module.exports={inspect,transition,financial};
