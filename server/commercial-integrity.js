'use strict';
// Shared Node and Worker commercial integrity. Inspect existing records without rewriting them.
const ls=(d,k)=>Array.isArray(d?.[k])?d[k].filter(Boolean):[];
const arr=x=>Array.isArray(x)?x.filter(Boolean):[];
const num=x=>Number.isFinite(Number(x))?Number(x):0;
const qty=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const live=x=>x&&!['cancelled','rejected'].includes(x.status);
const approved=x=>live(x)&&(!x.status||['approved','confirmed','accepted','sent'].includes(x.status));
const validDate=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!isNaN(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const map=(d,k)=>new Map(ls(d,k).map(r=>[r.id,r]));
const aux=l=>/^MOB \/ DEMOB|^Transportation charges/.test(l?.desc||'');
const service=(d,so,l)=>!aux(l)&&(so?.kind==='service'||['HR','DAY','MONTH','HOUR','MO','H','D','MON'].includes(String(l?.unit||'').toUpperCase())||['service','rental','manpower'].includes(ls(d,'items').find(i=>i.id===l?.itemId)?.type));
// An extra invoice line (owner, 27 Dec 2026) is a charge outside the order: marked, naming no order line and no product.
// Every other line of a linked invoice must match its order line.
const extraCharge=l=>l?.extra===true&&!l.soLineId&&!l.itemId&&!!String(l.desc||'').trim()&&qty(l.qty)&&num(l.price)>0;
const {validate:validatePoAttachment}=require('../public/js/order-attachment.js');
const actual=d=>['delivered','pod'].includes(d?.status);
function inspectCommercial(d){
 const bad=[],add=(code,ref,detail)=>bad.push({code,ref:String(ref),detail});
 const cpo=map(d,'customerPos'),so=map(d,'salesOrders'),po=map(d,'purchaseOrders'),dn=map(d,'deliveryNotes'),cts=map(d,'customerTimesheets'),sts=map(d,'supplierTimesheets'),grn=map(d,'poReceipts'),rfq=map(d,'rfqs');
 const pools={cpo:new Map(),so:new Map(),po:new Map(),rfq:new Map()};
 for(const [k,m] of [['cpo',cpo],['so',so],['po',po],['rfq',rfq]])for(const r of m.values())for(const l of arr(r.lines)){
   if(!l.id||!qty(l.qty))add('commercial_line',r.id,'Order line needs stable ID and positive quantity');
   if(pools[k].has(l.id))add('commercial_duplicate_line',l.id,'Duplicate commercial line ID');
   pools[k].set(l.id,{doc:r,line:l});
 }
 // Supplier hours on an equipment line are not limited by the customer's quantity (update file, 24 Dec 2026).
 const sums={cpo:new Map(),soDN:new Map(),soPO:new Map(),soCTS:new Map(),poRec:new Map(),rfq:new Map()};
 const accumulate=(m,key,q)=>m.set(key,(m.get(key)||0)+num(q));
 const link=(pool,key,docId,ref)=>{const x=pool.get(key);if(!x||docId&&x.doc.id!==docId)add('commercial_bad_link',ref,'Source line missing or belongs to another document');return x;};
 for(const s of so.values())if(live(s)&&s.cpoId){
   const c=cpo.get(s.cpoId);if(!c||!approved(c)||c.customerId!==s.customerId)add('commercial_cpo_customer',s.id,'Sales order and customer PO must belong to same customer');
   for(const l of arr(s.lines))if(l.cpoLineId){const x=link(pools.cpo,l.cpoLineId,s.cpoId,s.id);if(x){accumulate(sums.cpo,l.cpoLineId,l.qty);if(num(l.price)!==num(x.line.price))add('commercial_cpo_price',l.id,'Sales order price differs from customer PO');}}
 }
 for(const p of po.values())if(live(p))for(const l of arr(p.lines)){
   if(l.soLineId){const x=link(pools.so,l.soLineId,p.soId,p.id);if(x){if(!approved(x.doc))add('commercial_po_so',l.id,'Supplier PO requires confirmed sales order');accumulate(sums.soPO,l.soLineId,l.qty);}}
   if(l.rfqLineId){const x=link(pools.rfq,l.rfqLineId,p.rfqId,p.id);if(x)accumulate(sums.rfq,l.rfqLineId,l.qty);}
 }
 for(const n of dn.values())if(live(n)&&n.soId){
   const s=so.get(n.soId);if(!s||!live(s)||s.customerId!==n.customerId)add('commercial_dn_customer',n.id,'Delivery customer must match sales order');
   for(const r of arr(n.rows))if(r.soLineId){const x=link(pools.so,r.soLineId,n.soId,n.id);if(x)accumulate(sums.soDN,r.soLineId,r.qty);}
 }
 const dayKeys=new Set();
 for(const t of cts.values())if(live(t)){
   const s=so.get(t.soId);if(!s||s.customerId!==t.customerId||!approved(s))add('commercial_cts_order',t.id,'Customer timesheet requires confirmed sales order and matching customer');
   if(!validDate(t.startDate)||!validDate(t.endDate)||t.startDate>t.endDate||!arr(t.rows).length||t.status==='approved'&&!String(t.ref||'').trim())add('commercial_cts_period',t.id,'Invalid service period or missing acceptance reference');
   if(s?.plannedFrom&&t.startDate<s.plannedFrom||cpo.get(s?.cpoId)?.validTo&&t.endDate>cpo.get(s.cpoId).validTo)add('commercial_cts_validity',t.id,'Service outside order execution validity');
   for(const r of arr(t.rows)){const x=link(pools.so,r.soLineId,t.soId,t.id);if(!x||!service(d,s,x.line)||!validDate(r.day)||r.day<t.startDate||r.day>t.endDate||!qty(r.qty))add('commercial_cts_line',t.id,'Invalid service evidence line');else accumulate(sums.soCTS,r.soLineId,r.qty);const key=t.soId+'|'+r.soLineId+'|'+r.day;if(dayKeys.has(key))add('commercial_cts_overlap',key,'Service day duplicated');dayKeys.add(key);}
 }
 for(const g of grn.values())if(live(g)){const p=po.get(g.poId);if(!p||!live(p)||p.supplierId!==g.supplierId)add('commercial_grn_supplier',g.id,'Receipt must match purchase order supplier');for(const l of arr(g.lines)){const x=link(pools.po,l.poLineId,g.poId,g.id);if(x)accumulate(sums.poRec,l.poLineId,l.qty);}}
 for(const t of sts.values())if(live(t)&&t.poId){
   const p=po.get(t.poId);if(!p||p.supplierId!==t.supplierId||!approved(p))add('commercial_sts_order',t.id,'Supplier timesheet requires approved purchase order and matching supplier');
   let reg=0,ot=0;for(const a of arr(t.poAllocations)){const x=link(pools.po,a.poLineId,t.poId,t.id);if(!x||!qty(a.qty)||num(a.regular)<0||num(a.overtime)<0||(a.basis!=='accepted-unit'||['HR','HOUR','H','HRS','HOURS'].includes(String(x?.line.unit||'').toUpperCase()))&&Math.abs(num(a.regular)+num(a.overtime)-a.qty)>1e-6||num(a.price)!==num(x.line.price))add('commercial_sts_allocation',t.id,'Invalid hours or price allocation');else accumulate(sums.poRec,a.poLineId,a.qty);reg+=num(a.regular);ot+=num(a.overtime);}
   // New-format timesheet arrays are the authoritative daily quantities.
   const rows=arr(t.rows);if(rows.every(r=>Array.isArray(r.days)&&Array.isArray(r.overtime))){const sum=k=>rows.reduce((n,r)=>n+r[k].reduce((a,x)=>a+(typeof x==='number'?x:0),0),0);if(Math.abs(reg-sum('days'))>.001||Math.abs(ot-sum('overtime'))>.001)add('commercial_sts_hours',t.id,'Allocated hours differ from actual daily hours');}
 }
 for(const [name,pool,m] of [['customer_order',pools.cpo,sums.cpo],['delivery',pools.so,sums.soDN],['supplier_order',pools.so,sums.soPO],['service',pools.so,sums.soCTS],['receipt',pools.po,sums.poRec],['rfq_order',pools.rfq,sums.rfq]])for(const [id,n] of m)if(!(name==='supplier_order'&&pool.get(id)?.line?.unitId)&&n>num(pool.get(id)?.line.qty)+1e-6)add('commercial_over_'+name,id,'Allocated quantity exceeds order');
 const invoiced=new Map(),billed=new Map();
 for(const i of ls(d,'invoices'))if(!i.creditedBy&&i.soId){if(!live(so.get(i.soId)))add('commercial_invoice_cancelled_order',i.id,'Posted invoice cannot reference a cancelled order');for(const l of arr(i.lines))if(l.soLineId){const x=link(pools.so,l.soLineId,i.soId,i.id);if(x)accumulate(invoiced,l.soLineId,l.qty);}}
 for(const b of ls(d,'bills'))if(b.poId){if(!live(po.get(b.poId)))add('commercial_bill_cancelled_order',b.id,'Posted bill cannot reference a cancelled order');for(const l of arr(b.lines))if(l.poLineId){const x=link(pools.po,l.poLineId,b.poId,b.id);if(x)accumulate(billed,l.poLineId,l.qty);}}
 for(const [pool,m,key] of [[pools.so,invoiced,'invoicedQty'],[pools.po,billed,'billedQty']])for(const [id,x] of pool){
   const n=m.get(id)||0;if(n>num(x.line.qty)+1e-6)add('commercial_order_overbilled',id,'Posted quantity exceeds order');
   if(Math.abs(num(x.line[key])-n)>1e-6)add('commercial_order_counter',id,'Posted quantity does not agree with linked financial records');
 }
 const evidenceSums=new Map();
 for(const i of ls(d,'invoices'))if(!i.creditedBy&&Array.isArray(i.fulfillment)&&i.soId){
   const s=so.get(i.soId),sum=new Map();
   for(const a of i.fulfillment){const x=pools.so.get(a.lineId),e=a.kind==='dn'?dn.get(a.id):a.kind==='cts'?cts.get(a.id):null;
     const source=e&&e.soId===i.soId&&((a.kind==='dn'&&actual(e)&&!service(d,s,x?.line))||(a.kind==='cts'&&e.status==='approved'&&service(d,s,x?.line)));
     if(!qty(a.qty)||!x||x.doc.id!==i.soId||!source||(e.endDate||e.date)>i.date)add('commercial_invoice_evidence',i.id,'Invoice evidence must be confirmed and linked to same order');
     else {const key=a.kind+'|'+a.id+'|'+a.lineId;accumulate(evidenceSums,key,a.qty);const cap=arr(e.rows).filter(r=>r.soLineId===a.lineId).reduce((n,r)=>n+num(r.qty),0);if(evidenceSums.get(key)>cap+1e-6)add('commercial_evidence_over',key,'Evidence invoiced twice or beyond actual quantity');accumulate(sum,a.lineId,a.qty);}
   }
   if(i.billingBasis!=='order')for(const l of arr(i.lines))if(!aux(l)&&!extraCharge(l)&&Math.abs((sum.get(l.soLineId)||0)-num(l.qty))>1e-6)add('commercial_invoice_unmatched',i.id+'|'+l.soLineId,'Invoice quantities must match confirmed evidence');
 }
 for(const b of ls(d,'bills'))if(b.stsId){const t=sts.get(b.stsId);if(t?.poId){if(t.poId!==b.poId)add('commercial_bill_timesheet_po',b.id,'Bill and timesheet must share purchase order');for(const a of arr(t.poAllocations)){const lines=arr(b.lines).filter(l=>l.poLineId===a.poLineId);if(Math.abs(lines.reduce((n,l)=>n+num(l.qty),0)-a.qty)>1e-6||lines.some(l=>num(l.price)!==num(a.price)))add('commercial_bill_timesheet_hours',b.id,'Bill must match allocated regular and overtime hours and rates');}}}
 return bad;
}
// Keep the explicit legacy rental-rate repair protected even when a client sends a raw patch. This is
// deliberately limited to the old 4-decimal -> current 6-decimal derivation of the same period rate.
const rateRound=(n,places)=>{const f=10**places;return Math.round(Number((n*f).toPrecision(15)))/f;};
function poRentalPeriod(l){
 const basis=l?.rateBasis&&num(l.rateAmount)>0?String(l.rateBasis):num(l?.monthRate)>0?'month':'';
 const amount=num(l?.rateBasis&&num(l.rateAmount)>0?l.rateAmount:l?.monthRate);
 const hours={day:10,week:60,month:260}[basis]||(basis==='custom'?num(l.rateHours):0);
 return basis&&amount>0&&hours>0?{basis,amount,hours}:null;
}
function poLegacyHourlyPrice(l){
 if(!l||l.mobRow||aux(l)||num(l.disc)||!['HR','HOUR','H','HRS','HOURS','HOURLY'].includes(String(l.unit||'').toUpperCase()))return null;
 const r=poRentalPeriod(l);
 if(!r)return null;
 const exact=r.amount/r.hours,prior=rateRound(exact,4),next=rateRound(exact,6);
 return prior!==next&&num(l.price)>0&&num(l.price)===prior?next:null;
}
function poCorrectsLegacyRate(a,b){
 const price=poLegacyHourlyPrice(a);
 return price!==null&&b&&!b.mobRow&&!aux(b)&&!num(b.disc)&&
    ['HR','HOUR','H','HRS','HOURS','HOURLY'].includes(String(b.unit||'').toUpperCase())&&
    same(poRentalPeriod(a),poRentalPeriod(b))&&num(b.price)===price;
}
function poUnexecuted(d,p){
 return p&&!p.approvedAt&&!p.approvedOn&&!p.approvedBy&&!p.approved&&
    !arr(p.lines).some(l=>num(l.billedQty)>0||num(l.receivedQty)>0)&&
    !['bills','billDrafts','poReceipts','supplierTimesheets'].some(k=>ls(d,k).some(doc=>doc.poId===p.id));
}
const poUnusedDraft=(d,p)=>p?.status==='draft'&&poUnexecuted(d,p);
function poAmountsMatch(d,p){
 const cfg=d.settings?.vatRate,n=Number(cfg),rate=cfg===undefined||cfg===null||cfg===''||!(n>=0&&n<=100)?0.15:n/100;
 let net=0,vat=0;
 for(const l of arr(p.lines)){
   if(!['S','Z','E','O'].includes(l.cat)||!Number.isFinite(l.net)||!Number.isFinite(l.vat)||
      !Number.isFinite(l.price)||!Number.isFinite(l.qty))return false;
   const amount=rateRound(l.qty*l.price,2),tax=rateRound(amount*(l.cat==='S'?rate:0),2);
   if(amount!==l.net||tax!==l.vat)return false;
   net+=amount;vat+=tax;
 }
 net=rateRound(net,2);vat=rateRound(vat,2);
 return p.net===net&&p.vat===vat&&p.total===rateRound(net+vat,2);
}
function transitionCommercial(next,old){
 const bad=[],add=(code,ref,detail)=>bad.push({code,ref:String(ref),detail});
 const previousExpenses=map(old,'employeeExpenses');
 for(const x of ls(next,'employeeExpenses')){
   const before=previousExpenses.get(x.id);
   if(!['submitted','approved','posted'].includes(x.status)||!(x.soId||x.projectId||String(x.projectName||'').trim()))continue;
   if(before&&['submitted','approved','posted'].includes(before.status)&&['business','soId','projectId','projectName'].every(k=>before[k]===x[k]))continue;
   if(!['material','rental'].includes(x.business))add('expense_business',x.id,'Choose the business for the linked expense.');
 }
 const oldOrders=map(old,'customerPos');
 for(const order of ls(next,'customerPos')){
   const file=order.sourceAttachment;
   if(file==null||same(file,oldOrders.get(order.id)?.sourceAttachment))continue;
   try{validatePoAttachment(file);}catch{add('commercial_po_attachment',order.id,'Invalid customer PO attachment.');}
 }
 // The customer's signed timesheet attached to a customer timesheet (24 Dec 2026): PDF or picture, size-limited.
 const oldSheets=map(old,'customerTimesheets');
 for(const t of ls(next,'customerTimesheets')){
   const file=t.attachment;
   if(file==null||same(file,oldSheets.get(t.id)?.attachment))continue;
   try{validatePoAttachment(file);}catch{add('commercial_timesheet_attachment',t.id,'Invalid signed timesheet attachment.');}
 }
 if(!old)return bad;
 const previousPOs=map(old,'purchaseOrders');
 for(const p of ls(next,'purchaseOrders')){
   const before=previousPOs.get(p.id);
   if(!before)continue;
   const byLine=new Map(arr(before.lines).map(l=>[l.id,l]));
   // Do not approve an old editable draft with a known, reconcilable rounding difference. As in the
   // UI, return review documents to draft, correct them explicitly, then approve the saved amounts.
   if(['draft','review'].includes(before.status)&&approved(p)&&poUnexecuted(old,before)&&poAmountsMatch(next,p)&&
      arr(p.lines).some(l=>{const price=poLegacyHourlyPrice(l);return price!==null&&rateRound(l.qty*price,2)!==l.net;}))
     add('commercial_po_legacy_rate_before_approval',p.id,'Correct the legacy rental rounding on the draft before approving');
   if(!arr(p.lines).some(l=>poCorrectsLegacyRate(byLine.get(l.id),l)))continue;
   if(!poUnusedDraft(old,before)||!poUnusedDraft(next,p))
     add('commercial_po_legacy_rate_protected',p.id,'Legacy rental rounding can be corrected only on an unexecuted, unapproved draft');
   else if(!poAmountsMatch(old,before)||!poAmountsMatch(next,p))
     add('commercial_po_legacy_rate_amounts',p.id,'Legacy rental rounding correction must reconcile all line, VAT and order totals');
 }
 const customers=map(next,'customers'),quotes=map(next,'quotations');
 for(const order of ls(next,'customerPos')){
   const before=oldOrders.get(order.id);
   const changedCustomer=!before||before.customerId!==order.customerId;
   if(changedCustomer){
     const customer=customers.get(order.customerId);
     if(!customer||customer.active===false)add('commercial_cpo_customer',order.id,'Choose an active registered customer for the customer PO.');
   }
   if(order.quotationId&&(changedCustomer||before.quotationId!==order.quotationId)&&
     quotes.get(order.quotationId)?.customerId!==order.customerId)
       add('commercial_cpo_quotation',order.id,'Quotation must belong to the selected customer');
 }
 const cfg=next.settings?.g1||{},prevInv=map(old,'invoices'),prevBill=map(old,'bills'),so=map(next,'salesOrders'),po=map(next,'purchaseOrders'),dn=map(next,'deliveryNotes');
 const prevDn=map(old,'deliveryNotes');
 for(const note of dn.values()){
   if(!note.soId||!live(note))continue;
   const before=prevDn.get(note.id);
   if(before?.soId===note.soId&&same(before.rows,note.rows))continue;
   const order=so.get(note.soId);
   if(!approved(order)){add('commercial_dn_order',note.id,'Confirm the sales order before preparing a delivery note.');continue;}
   const prior=before?.soId===note.soId?new Set(arr(before.rows).map(row=>row.soLineId)):new Set();
   for(const row of arr(note.rows)){
     const line=arr(order.lines).find(item=>item.id===row.soLineId);
     if(!line||(!prior.has(line.id)&&(aux(line)||service(next,order,line))))
       add('commercial_dn_material',note.id,'Choose a material line from the selected sales order for every delivery row.');
   }
 }
 // Direct exceptions controlled by company policy.
 // A sales order needs no customer PO or quotation (update file, 24 Dec 2026): the PO is entered on the invoice.
 for(const r of ls(next,'invoices'))if(!prevInv.has(r.id)&&!r.soId&&cfg.allowDirectInvoice===false)add('commercial_direct_disabled',r.id,'Direct customer invoicing disabled');
 for(const r of ls(next,'bills'))if(!prevBill.has(r.id)&&!r.poId&&cfg.allowDirectBill===false)add('commercial_direct_disabled',r.id,'Direct supplier billing disabled');
 // Every new linked invoice/bill must pass evidence gate; legacy invoices are not rewritten.
 for(const i of ls(next,'invoices'))if(!prevInv.has(i.id)&&i.soId){
   const s=so.get(i.soId);for(const l of arr(i.lines)){if(extraCharge(l))continue;const x=arr(s?.lines).find(z=>z.id===l.soLineId);if(!x||num(l.price)!==num(x.price))add('commercial_invoice_price',i.id,'Invoice price must match sales order');}if(!approved(s)||s.customerId!==i.customerId)add('commercial_invoice_order',i.id,'Invoice must reference a confirmed order for the same customer');
   if(next.settings?.g1?.deliveredOnly===true&&(!Array.isArray(i.fulfillment)||i.billingBasis!=='evidence'))add('commercial_no_evidence',i.id,'New linked invoice requires fulfillment allocations');
 }
 for(const b of ls(next,'bills'))if(!prevBill.has(b.id)&&b.poId){
   const p=po.get(b.poId);if(!approved(p)||p.supplierId!==b.supplierId){add('commercial_bill_order',b.id,'Bill must reference approved order for same vendor');continue;}
   if(next.settings?.g1?.receivedOnly!==false)for(const l of arr(b.lines)){
     const base=arr(p.lines).find(x=>x.id===l.poLineId);if(!base||num(base.price)!==num(l.price)){add('commercial_bill_price',b.id,'Bill line price must match purchase order');continue;}
     const rec=ls(next,'poReceipts').filter(g=>g.poId===p.id&&live(g)&&g.date<=b.date).flatMap(g=>arr(g.lines)).filter(x=>x.poLineId===l.poLineId).reduce((n,x)=>n+num(x.qty),0);
     const linked=ls(next,'bills').filter(x=>x.poId===p.id).flatMap(x=>arr(x.lines).map(z=>({bill:x,line:z}))).filter(x=>x.line.poLineId===l.poLineId);
     const other=linked.filter(x=>!ls(next,'supplierTimesheets').some(t=>t.id===x.bill.stsId&&t.poId===p.id&&arr(t.poAllocations).some(a=>a.poLineId===l.poLineId))).reduce((n,x)=>n+num(x.line.qty),0);
     if(other>rec+1e-6)add('commercial_bill_unreceived',b.id+'|'+l.poLineId,'Bill exceeds received goods or verified supplier service hours');
   }
 }
 // Protect the immutable evidence actually used by an uncredited posted invoice.
 // Exact same membership test, once per revision instead of scanning/copying
 // the entire invoice collection for every previously issued invoice.
 const stillUncredited=new Set(ls(next,'invoices').filter(x=>!x.creditedBy).map(x=>x.id));
 for(const i of ls(old,'invoices'))if(!i.creditedBy&&stillUncredited.has(i.id))for(const a of arr(i.fulfillment)){
   const prev=ls(old,a.kind==='dn'?'deliveryNotes':'customerTimesheets').find(x=>x.id===a.id),n=ls(next,a.kind==='dn'?'deliveryNotes':'customerTimesheets').find(x=>x.id===a.id);
   const identity=x=>[x?.soId,x?.customerId,arr(x?.rows).map(r=>[r.soLineId,r.qty,r.day,r.desc,r.unit])];
   if(!n||!same(identity(prev),identity(n))||(a.kind==='dn'?!actual(n):n.status!=='approved'))add('commercial_evidence_locked',a.id,'Invoiced evidence cannot be undone or edited');
 }
 return bad;
}
module.exports={extraCharge,inspectCommercial,transitionCommercial};
