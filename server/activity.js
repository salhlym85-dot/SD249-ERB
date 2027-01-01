'use strict';
/* Business activity log, written by the server inside the same revision as the change it describes.
   The browser never writes it (the audit key is ignored on save). Each event carries a unique id, server time, the
   signed-in user, the revision and the operation reference, and is tied to the document's stable id and type.
   One event per document per save, with the changed fields (previous and new values) under one title.
   Timesheets, customer invoices (with their receipts and credit notes), customer purchase orders (with the sales
   orders made from them), quotations (with their revisions and the orders made from them), delivery notes (with their
   invoices), customer timesheets, purchase requests, supplier quote
   requests, goods receipts and products get business wording;
   other sections keep the generic description. */
const uuid=()=>globalThis.crypto?.randomUUID?globalThis.crypto.randomUUID():require('node:crypto').randomUUID();
const safeValue=v=>['string','number','boolean'].includes(typeof v)?String(v).slice(0,65):'';
const fields=new Set('name nameEn nameAr status active total amount paid price qty hours rate date dueDate startDate endDate terms creditLimit unit account'.split(' '));
const arr=v=>Array.isArray(v)?v:[];
const num=v=>Number.isFinite(Number(v))?Number(v):0;
const r2=v=>Math.round(num(v)*100)/100;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const SECRET=/password|token|secret|image|data|signature|stamp|base64|receipt|attachment|file/i;

/* ---- timesheets: the day grid (same rules as the timesheet screen) ---- */
function tsDates(t){
 let start=t?.startDate||'',end=t?.endDate||'';
 if(!start&&!end){const [y,m]=String(t?.month||'').split('-').map(Number);if(y&&m>=1&&m<=12){start=t.month+'-01';end=t.month+'-'+String(new Date(Date.UTC(y,m,0)).getUTCDate()).padStart(2,'0');}}
 const a=Date.parse(start+'T00:00:00Z'),b=Date.parse(end+'T00:00:00Z');if(!Number.isFinite(a)||!Number.isFinite(b)||a>b)return [];
 const out=[];for(let d=a;d<=b&&out.length<62;d+=86400000)out.push(new Date(d).toISOString().slice(0,10));return out;
}
function tsGrid(t,r){
 const dates=tsDates(t),reg=[],ot=[];
 dates.forEach((d,i)=>{const v=r?.days?.[i]??null;if(Array.isArray(r?.overtime)){reg.push(v);ot.push(r.overtime[i]??null);}else{const fri=new Date(d+'T00:00:00Z').getUTCDay()===5;reg.push(fri?null:v);ot.push(fri?v:null);}});
 return {dates,reg,ot};
}
const tsTotal=t=>r2(arr(t?.rows).reduce((n,r)=>{const g=tsGrid(t,r);return n+g.reg.reduce((s,x)=>s+num(x),0)+g.ot.reduce((s,x)=>s+num(x),0);},0));
const tsRowName=r=>String(r?.sub||r?.plate||r?.name||r?.equipment||r?.driverName||'').slice(0,60);
const tsStatus=t=>t?.signed?.digest?'signed':(t?.status||'approved')==='approved'?'approved':'draft';
function timesheetEvent(a,b){
 const changes=[],facts={};
 if(!a){facts.act='created';facts.total=tsTotal(b);facts.rows=arr(b.rows).length;return {facts,changes};}
 if(!b){facts.act='deleted';facts.total=tsTotal(a);return {facts,changes};}
 const sa=tsStatus(a),sb=tsStatus(b);
 if(sa!==sb){facts.act=sb==='signed'?'signed':sa==='signed'?'signature_cancelled':sb==='approved'?'approved':'status';changes.push({f:'status',from:sa,to:sb});if(sa==='signed'&&b.signatureCancel?.reason)facts.reason=String(b.signatureCancel.reason).slice(0,300);}
 if((a.poId||'')!==(b.poId||'')){facts.act=facts.act||(b.poId?'po_linked':'po_unlinked');changes.push({f:'po',from:a.poNo||a.poId||'',to:b.poNo||b.poId||''});}
 for(const k of ['supplierId','month','startDate','endDate','type'])if(!same(a[k],b[k]))changes.push({f:k,from:safeValue(a[k]),to:safeValue(b[k])});
 // Rows: added, removed, and day-by-day hour changes. Rows match by id, else by position.
 const key=(r,i)=>r?.id||'#'+i,ra=new Map(arr(a.rows).map((r,i)=>[key(r,i),r])),rb=new Map(arr(b.rows).map((r,i)=>[key(r,i),r]));
 for(const [k,r] of rb)if(!ra.has(k))changes.push({f:'row_added',to:tsRowName(r)});
 for(const [k,r] of ra)if(!rb.has(k))changes.push({f:'row_removed',from:tsRowName(r)});
 for(const [k,rB] of rb){
  const rA=ra.get(k);if(!rA)continue;
  const gA=tsGrid(a,rA),gB=tsGrid(b,rB),idx=new Map(gA.dates.map((d,i)=>[d,i]));
  gB.dates.forEach((d,i)=>{const j=idx.get(d);for(const [f,x,y] of [['regular',j==null?null:gA.reg[j],gB.reg[i]],['overtime',j==null?null:gA.ot[j],gB.ot[i]]])if(num(x)!==num(y)||(x==null)!==(y==null)&&num(y))changes.push({f,row:tsRowName(rB),day:d,from:x==null?'':num(x),to:y==null?'':num(y)});});
  for(const f of ['name','sub','driverName','releaseDate'])if(!same(rA[f],rB[f]))changes.push({f:'row_'+f,row:tsRowName(rB),from:safeValue(rA[f]),to:safeValue(rB[f])});
  // The driver's ID number is personal data: the log says it changed, without the values.
  if(!same(rA.iqama,rB.iqama))changes.push({f:'row_iqama',row:tsRowName(rB)});
  if(!same(rA.dayStates,rB.dayStates))changes.push({f:'day_states',row:tsRowName(rB)});
 }
 if(!same(a.holidayDates,b.holidayDates))changes.push({f:'holidays',from:arr(a.holidayDates).length,to:arr(b.holidayDates).length});
 const ta=tsTotal(a),tb=tsTotal(b);if(ta!==tb){facts.totalFrom=ta;facts.totalTo=tb;}
 if(!facts.act)facts.act=changes.length?'edited':'updated';
 return {facts,changes};
}

/* ---- customer invoices, with their receipts and credit notes ---- */
const CreditNotes=require('../public/js/credit-note-policy');
const due=(i,d)=>i?.creditedBy?0:r2(num(i?.total)-num(i?.paidTrade)-num(i?.paidRet)-(i?CreditNotes.totals(d,i).total:0)+(i?CreditNotes.refunds(i).total:0));
const allocations=p=>[...arr(p?.allocations),...arr(p?.links)];
function invoiceEvents(old,next,emit){
 const ia=new Map(arr(old.invoices).map(i=>[i.id,i])),ib=new Map(arr(next.invoices).map(i=>[i.id,i]));
 const pa=new Map(arr(old.payments).map(p=>[p.id,p])),pb=new Map(arr(next.payments).map(p=>[p.id,p]));
 const cna=new Set(arr(old.creditNotes).map(c=>c.id));
 const touched=new Map();const add=(id,item)=>{if(!touched.has(id))touched.set(id,[]);touched.get(id).push(item);};
 // Receipts allocated to invoices: new, increased, reversed.
 // A corrected receipt keeps its number: one line with the old and new amount, not a reversal of the difference.
 const changed=new Set();
 for(const [id,p] of pb){
  const prior=pa.get(id);if(p?.kind!=='in'||!prior||!p.jeId||prior.jeId===p.jeId)continue;
  const before=new Map(allocations(prior).map(x=>[x.docId,num(x.amount)]));
  for(const x of allocations(p)){const was=before.get(x.docId)||0,now=num(x.amount);if(was>0.004&&now>0.004&&Math.abs(now-was)>0.004){changed.add(id+'|'+x.docId);add(x.docId,{type:'payment_changed',voucher:p.no||p.id,payId:p.id,from:r2(was),amount:r2(now),date:p.date||''});}}
 }
 for(const [id,p] of pb){
  if(p?.kind!=='in')continue;const before=new Map(allocations(pa.get(id)).map(x=>[x.docId,num(x.amount)]));
  for(const x of allocations(p)){if(changed.has(id+'|'+x.docId))continue;const was=before.get(x.docId)||0;if(r2(num(x.amount)-was)>0.004)add(x.docId,{type:'payment',voucher:p.no||p.id,payId:p.id,amount:r2(num(x.amount)-was),date:p.date||''});}
 }
 for(const [id,p] of pa){
  if(p?.kind!=='in')continue;const now=pb.get(id),after=new Map(allocations(now).map(x=>[x.docId,num(x.amount)]));
  for(const x of allocations(p)){if(changed.has(id+'|'+x.docId))continue;const left=after.get(x.docId)||0;if(r2(num(x.amount)-left)>0.004)add(x.docId,{type:'payment_reversed',voucher:p.no||p.id,payId:p.id,amount:r2(num(x.amount)-left),reason:now?.reversalReason||now?.reason||''});}
 }
 for(const c of arr(next.creditNotes))if(!cna.has(c.id)){const inv=arr(next.invoices).find(i=>i.no===c.origIrn||i.creditedBy===c.id);if(inv)add(inv.id,{type:'credit_note',cn:c.no||c.id,cnId:c.id,amount:r2(c.total),reason:safeValue(c.reason)});}
 // Files attached to or removed from an invoice, with the slot they belong to.
 const fa=new Map(arr(old.invAttachments).map(f=>[f?.id,f])),fb=new Map(arr(next.invAttachments).map(f=>[f?.id,f]));
 const slot=f=>({timesheet:'timesheet',po:'po',invoicePdf:'pdf'})[f?.slot]||'';
 for(const [id,f] of fb)if(!fa.has(id)&&f?.invId&&ib.has(f.invId))add(f.invId,{type:'file_added',name:attName(f),slot:slot(f)});
 for(const [id,f] of fa)if(!fb.has(id)&&f?.invId&&ib.has(f.invId))add(f.invId,{type:'file_removed',name:attName(f),slot:slot(f)});
 const ids=new Set([...ia.keys(),...ib.keys(),...touched.keys()]);
 for(const id of ids){
  const a=ia.get(id),b=ib.get(id),links=touched.get(id)||[];
  if(same(a,b)&&!links.length)continue;
  const changes=[],facts={};
  if(!a&&b){facts.act='created';facts.total=r2(b.total);facts.journal=b.jeId||'';}
  else if(a&&!b){facts.act='deleted';}
  else{
   for(const k of ['date','due','note','terms','custPoNo','customerId'])if(!same(a[k],b[k]))changes.push({f:k,from:safeValue(a[k]),to:safeValue(b[k])});
   if(!same(a.creditedBy,b.creditedBy)&&b.creditedBy)facts.credited=true;
  }
  const pays=links.filter(x=>x.type==='payment'),revs=links.filter(x=>x.type==='payment_reversed'),cns=links.filter(x=>x.type==='credit_note'),edits=links.filter(x=>x.type==='payment_changed'),files=links.filter(x=>/^file_/.test(x.type));
  for(const f of files)changes.push(f.type==='file_added'?{f:'file_added',to:f.name,slot:f.slot}:{f:'file_removed',from:f.name,slot:f.slot});
  if(pays.length||revs.length||edits.length){facts.act=facts.act||(edits.length?'payment_changed':revs.length?'payment_reversed':due(b,next)<=0.005?'paid':'payment');facts.before=due(a,old);facts.after=due(b,next);facts.payments=[...edits,...pays,...revs].map(x=>({...x,amount:r2(x.amount)}));}
  if(cns.length){facts.act=facts.act||'credit_note';facts.creditNotes=cns;}
  if(files.length&&!facts.act&&changes.length===files.length)facts.act='files';
  if(!facts.act)facts.act=changes.length?'edited':'updated';
  emit('invoices',b||a,a,b,facts,changes);
 }
}

/* ---- files attached to or removed from a vendor bill, in the log of the bill ---- */
function billFileEvents(old,next,emit){
 const bills=d=>new Map([...arr(d.billDrafts),...arr(d.bills)].map(b=>[b?.id,b])),files=d=>new Map(arr(d.billAttachments).map(f=>[f?.id,f]));
 const now=bills(next),fa=files(old),fb=files(next),touched=new Map(),add=(f,x)=>{if(now.has(f?.billId))touched.set(f.billId,[...(touched.get(f.billId)||[]),x]);};
 for(const [id,f] of fb)if(!fa.has(id))add(f,{f:'file_added',to:attName(f)});
 for(const [id,f] of fa)if(!fb.has(id))add(f,{f:'file_removed',from:attName(f)});
 for(const [id,changes] of touched)emit('bills',now.get(id),changes);
}

/* ---- products ---- */
const ITEM_FIELDS=['name','nameAr','type','price','unit','cat','reason','cost','incomeAccount','salesAccount','expenseAccount','inventoryAccount','payableAccount','barcode','minStock','reorderQty','archived'];
function itemEvent(a,b){
 const changes=[],facts={};
 if(!a){facts.act=b.copyOf?'duplicated':'created';if(b.copyOf)facts.copyOf=safeValue(b.copyOfCode||b.copyOf);return {facts,changes};}
 if(!b){facts.act='deleted';return {facts,changes};}
 for(const k of ITEM_FIELDS)if(!same(a[k],b[k]))changes.push({f:k,from:safeValue(a[k]),to:safeValue(b[k])});
 facts.act=!a.archived&&b.archived?'archived':a.archived&&!b.archived?'restored':changes.length?'edited':'updated';
 return {facts,changes};
}

/* ---- customer purchase orders, with the sales orders made from them ---- */
const CPO_FIELDS=['custPoNo','date','validFrom','validTo','customerId','quotationId','projectId','site','payTerms','note','conditions','kind'];
const CPO_LINE=['desc','descAr','itemId','unit','qty','price','cat','reason','account'];
const cpoTotal=o=>r2(o?.total);
const attName=a=>a?String(a.name||a.fileName||'attachment').slice(0,120):'';
const fnv=t=>{let h=2166136261;for(let i=0;i<t.length;i++){h^=t.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(16);};
const attKey=a=>a?[a.name,a.mime,a.sha256||a.hash||a.ref||a.id||fnv(String(a.data||''))].join('|'):'';
function cpoEvents(old,next,emit){
 const A=new Map(arr(old.customerPos).map(o=>[o.id,o])),B=new Map(arr(next.customerPos).map(o=>[o.id,o]));
 // Sales orders made from (or cancelled on) a customer PO are recorded on that PO too.
 const sa=new Map(arr(old.salesOrders).map(o=>[o.id,o])),links=new Map();
 const link=(id,x)=>{if(!links.has(id))links.set(id,[]);links.get(id).push(x);};
 for(const so of arr(next.salesOrders)){if(!so?.cpoId)continue;const was=sa.get(so.id);
  if(!was)link(so.cpoId,{f:'sales_order_created',to:safeValue(so.no||so.id),total:r2(so.total)});
  else if(was.status!=='cancelled'&&so.status==='cancelled')link(so.cpoId,{f:'sales_order_cancelled',from:safeValue(so.no||so.id)});}
 for(const id of new Set([...A.keys(),...B.keys(),...links.keys()])){
  const a=A.get(id),b=B.get(id),extra=links.get(id)||[];
  if(same(a,b)&&!extra.length)continue;
  const changes=[],facts={};
  if(!a&&b){facts.act='created';facts.total=cpoTotal(b);facts.lines=arr(b.lines).length;if(b.sourceAttachment)facts.attachment=attName(b.sourceAttachment);}
  else if(a&&!b)facts.act='deleted';
  else if(a&&b){
   if((a.status||'draft')!==(b.status||'draft')){const t=b.status||'draft',f=a.status||'draft';facts.act=t==='review'?'submitted':t==='confirmed'?'confirmed':t==='cancelled'?'cancelled':f==='review'&&t==='draft'?'returned_to_draft':'status';changes.push({f:'status',from:f,to:t});}
   for(const k of CPO_FIELDS)if(!same(a[k]??'',b[k]??''))changes.push({f:k,from:safeValue(a[k]),to:safeValue(b[k])});
   const la=new Map(arr(a.lines).map(l=>[l.id,l]));
   arr(b.lines).forEach((l,i)=>{const row=String(i+1),was=la.get(l.id);
    if(!was){changes.push({f:'line_added',row,to:safeValue(l.desc)+' · '+num(l.qty)+' × '+r2(l.price)});return;}
    for(const k of CPO_LINE)if(!same(was[k]??'',l[k]??''))changes.push({f:'line_'+k,row,from:safeValue(was[k]),to:safeValue(l[k])});});
   const ids=new Set(arr(b.lines).map(l=>l.id));arr(a.lines).forEach((l,i)=>{if(!ids.has(l.id))changes.push({f:'line_removed',row:String(i+1),from:safeValue(l.desc)});});
   const xa=a.sourceAttachment,xb=b.sourceAttachment;
   if(attKey(xa)!==attKey(xb))changes.push(xa&&xb?{f:'attachment_replaced',from:attName(xa),to:attName(xb)}:xb?{f:'attachment_added',to:attName(xb)}:{f:'attachment_removed',from:attName(xa)});
   if(cpoTotal(a)!==cpoTotal(b)){facts.totalFrom=cpoTotal(a);facts.totalTo=cpoTotal(b);}
   if(num(a.revision)!==num(b.revision))facts.revision=num(b.revision);
  }
  changes.push(...extra);
  if(!facts.act)facts.act=extra.length&&changes.length===extra.length?(extra[0].f==='sales_order_created'?'sales_order':'sales_order_cancelled'):changes.some(c=>/^attachment_/.test(c.f))&&changes.length===1?'attachment':changes.length?'edited':'updated';
  emit('customerPos',b||a,a,b,facts,changes);
 }
}

/* ---- quotations, with the customer POs and sales orders made from them ---- */
const QT_FIELDS=['customerId','kind','date','validUntil','attention','subject','payTerms','vatShow','note','conditions','transport','useTimesheet','closeReason'];
const QT_LINE=['desc','descAr','itemId','brand','leadTime','unit','qty','listPrice','disc','price','mob','cat','reason','account'];
const qtStatus=q=>q?.status||'approved';
function qtEvents(old,next,emit){
 const A=new Map(arr(old.quotations).map(o=>[o.id,o])),B=new Map(arr(next.quotations).map(o=>[o.id,o]));
 const links=new Map(),link=(id,x)=>{if(!id)return;if(!links.has(id))links.set(id,[]);links.get(id).push(x);};
 const was=k=>new Set(arr(old[k]).map(o=>o?.id));
 const oldCpo=was('customerPos'),oldSo=was('salesOrders');
 for(const o of arr(next.customerPos))if(o?.quotationId&&!oldCpo.has(o.id))link(o.quotationId,{f:'customer_po_created',to:safeValue(o.no||o.id),ref:safeValue(o.custPoNo)});
 for(const o of arr(next.salesOrders)){const q=o?.quotationId||o?.qtId;if(q&&!oldSo.has(o.id))link(q,{f:'sales_order_created',to:safeValue(o.no||o.id),total:r2(o.total)});}
 for(const id of new Set([...A.keys(),...B.keys(),...links.keys()])){
  const a=A.get(id),b=B.get(id),extra=links.get(id)||[];
  if(same(a,b)&&!extra.length)continue;
  if(!b&&!a)continue;
  const changes=[],facts={};
  if(!a){facts.act='created';facts.total=r2(b.total);facts.lines=arr(b.lines).length;facts.revision=num(b.rev);}
  else if(!b)facts.act='deleted';
  else{
   const sa=qtStatus(a),sb=qtStatus(b);
   if(sa!==sb){facts.act=sb==='review'?'submitted':sb==='approved'?'approved':sa==='review'&&sb==='draft'?'returned_to_draft':'status';changes.push({f:'status',from:sa,to:sb});}
   if(num(a.rev)!==num(b.rev)){facts.act=facts.act&&facts.act!=='status'?facts.act:'revised';facts.revision=num(b.rev);changes.push({f:'revision',from:'RVS-'+String(num(a.rev)).padStart(2,'0'),to:'RVS-'+String(num(b.rev)).padStart(2,'0')});}
   for(const k of QT_FIELDS)if(!same(a[k]??'',b[k]??''))changes.push({f:k,from:safeValue(a[k]),to:safeValue(b[k])});
   if(!same(a.contact?.name||'',b.contact?.name||''))changes.push({f:'contact',from:safeValue(a.contact?.name),to:safeValue(b.contact?.name)});
   const la=arr(a.lines),lb=arr(b.lines);
   lb.forEach((l,i)=>{const row=String(i+1),w=la[i];if(!w){changes.push({f:'line_added',row,to:safeValue(l.desc)+' · '+num(l.qty)+' × '+r2(l.price)});return;}
    for(const k of QT_LINE)if(!same(w[k]??'',l[k]??''))changes.push({f:'line_'+k,row,from:safeValue(w[k]),to:safeValue(l[k])});});
   la.slice(lb.length).forEach((l,j)=>changes.push({f:'line_removed',row:String(lb.length+j+1),from:safeValue(l.desc)}));
   if(!same(a.timesheet,b.timesheet))changes.push({f:'timesheet_rows',from:arr(a.timesheet).length,to:arr(b.timesheet).length});
   if(r2(a.total)!==r2(b.total)){facts.totalFrom=r2(a.total);facts.totalTo=r2(b.total);}
  }
  changes.push(...extra);
  if(!facts.act)facts.act=extra.length&&changes.length===extra.length?(extra[0].f==='customer_po_created'?'customer_po':'sales_order'):changes.length?'edited':'updated';
  emit('quotations',b||a||{id},a,b,facts,changes);
 }
}

/* ---- material delivery notes, with the invoices made from them ---- */
const DN_FIELDS=['date','customerId','soId','invId','project','location','vehicle','driver','ref','notes','preparedBy','waybill','tripNo','receivedBy','receivedOn','podRef'];
const DN_ROW=['desc','unit','qty','remarks'];
const dnSt=d=>d?.status==='issued'||!d?.status?'planned':d.status;
const dnQty=d=>r2(arr(d?.rows).reduce((n,r)=>n+num(r.qty),0));
function dnEvents(old,next,emit){
 const A=new Map(arr(old.deliveryNotes).map(o=>[o.id,o])),B=new Map(arr(next.deliveryNotes).map(o=>[o.id,o]));
 const links=new Map(),link=(id,x)=>{if(!id)return;if(!links.has(id))links.set(id,[]);links.get(id).push(x);};
 const oldInv=new Set(arr(old.invoices).map(i=>i?.id));
 for(const i of arr(next.invoices)){if(!i||oldInv.has(i.id))continue;const ids=new Set([...arr(i.dnIds),...arr(i.fulfillment).filter(f=>f?.kind==='dn').map(f=>f.id),i.dnId].filter(Boolean));for(const id of ids)link(id,{f:'invoice_created',to:safeValue(i.no||i.id),total:r2(i.total)});}
 for(const id of new Set([...A.keys(),...B.keys(),...links.keys()])){
  const a=A.get(id),b=B.get(id),extra=links.get(id)||[];
  if(same(a,b)&&!extra.length)continue;
  if(!a&&!b)continue;
  const changes=[],facts={};
  if(!a){facts.act='created';facts.rows=arr(b.rows).length;facts.qty=dnQty(b);facts.status=dnSt(b);}
  else if(!b)facts.act='deleted';
  else{
   const sa=dnSt(a),sb=dnSt(b);
   if(sa!==sb){facts.act=sb==='cancelled'?'cancelled':sb==='pod'?'pod':sb==='delivered'?'delivered':'status';changes.push({f:'status',from:sa,to:sb});}
   for(const k of DN_FIELDS)if(!same(a[k]??'',b[k]??''))changes.push({f:k,from:safeValue(a[k]),to:safeValue(b[k])});
   // The driver's ID is personal data: the log says it changed, without the values.
   if(!same(a.driverId??'',b.driverId??''))changes.push({f:'driverId'});
   const ra=arr(a.rows),rb=arr(b.rows);
   rb.forEach((r,i)=>{const row=String(i+1),w=ra[i];if(!w){changes.push({f:'line_added',row,to:safeValue(r.desc)+' · '+num(r.qty)+' '+safeValue(r.unit)});return;}
    for(const k of DN_ROW)if(!same(w[k]??'',r[k]??''))changes.push({f:'line_'+k,row,from:safeValue(w[k]),to:safeValue(r[k])});});
   ra.slice(rb.length).forEach((r,j)=>changes.push({f:'line_removed',row:String(rb.length+j+1),from:safeValue(r.desc)}));
   if(!a.billedInvId&&b.billedInvId&&!extra.some(x=>x.f==='invoice_created'))extra.push({f:'invoice_linked',to:safeValue(b.billedInvNo||b.billedInvId)});
   if(dnQty(a)!==dnQty(b)){facts.qtyFrom=dnQty(a);facts.qtyTo=dnQty(b);}
  }
  for(const x of extra)if(!changes.some(c=>c.f===x.f&&c.to===x.to))changes.push(x);
  if(!facts.act)facts.act=extra.length&&changes.length===extra.length?'invoiced':changes.length?'edited':'updated';
  emit('deliveryNotes',b||a,a,b,facts,changes);
 }
}

/* ---- customer timesheets (service acceptance), with the invoices made from them ---- */
function ctsEvents(old,next,emit){
 const A=new Map(arr(old.customerTimesheets).map(o=>[o.id,o])),B=new Map(arr(next.customerTimesheets).map(o=>[o.id,o]));
 const links=new Map(),link=(id,x)=>{if(!id)return;if(!links.has(id))links.set(id,[]);links.get(id).push(x);};
 const oldInv=new Set(arr(old.invoices).map(i=>i?.id));
 for(const i of arr(next.invoices)){if(!i||oldInv.has(i.id))continue;for(const id of new Set(arr(i.fulfillment).filter(f=>f?.kind==='cts').map(f=>f.id)))link(id,{f:'invoice_created',to:safeValue(i.no||i.id),total:r2(i.total)});}
 const qty=t=>r2(arr(t?.rows).reduce((n,r)=>n+num(r.qty),0));
 for(const id of new Set([...A.keys(),...B.keys(),...links.keys()])){
  const a=A.get(id),b=B.get(id),extra=links.get(id)||[];
  if(same(a,b)&&!extra.length||!a&&!b)continue;
  const changes=[],facts={};
  if(!a){facts.act='created';facts.rows=arr(b.rows).length;facts.qty=qty(b);}
  else if(!b)facts.act='deleted';
  else{
   const sa=a.status||'draft',sb=b.status||'draft';
   if(sa!==sb){facts.act=sb==='review'?'submitted':sb==='approved'?'approved':sb==='cancelled'?'cancelled':sa==='review'&&sb==='draft'?'returned_to_draft':'status';changes.push({f:'status',from:sa,to:sb});}
   for(const k of ['soId','startDate','endDate','ref','note'])if(!same(a[k]??'',b[k]??''))changes.push({f:k,from:safeValue(a[k]),to:safeValue(b[k])});
   const ra=arr(a.rows),rb=arr(b.rows);
   rb.forEach((r,i)=>{const row=String(i+1),w=ra[i];if(!w){changes.push({f:'line_added',row,to:safeValue(r.day)+' · '+num(r.qty)});return;}
    for(const k of ['day','soLineId','qty','remark'])if(!same(w[k]??'',r[k]??''))changes.push({f:'line_'+k,row,from:safeValue(w[k]),to:safeValue(r[k])});});
   ra.slice(rb.length).forEach((r,j)=>changes.push({f:'line_removed',row:String(rb.length+j+1),from:safeValue(r.day)}));
   if(qty(a)!==qty(b)){facts.qtyFrom=qty(a);facts.qtyTo=qty(b);}
  }
  changes.push(...extra);
  if(!facts.act)facts.act=extra.length&&changes.length===extra.length?'invoiced':changes.length?'edited':'updated';
  emit('customerTimesheets',b||a,a,b,facts,changes);
 }
}

/* ---- purchase requests (PRF): approval, quotes and the purchase orders made from them ---- */
const PRF_FIELDS=['date','needBy','requestedBy','department','projectId','site','supplierId','priority','purpose'];
const PRF_LINE=['itemId','desc','unit','qty','estPrice','remarks'];
function prfEvents(old,next,emit){
 const A=new Map(arr(old.purchaseRequests).map(o=>[o.id,o])),B=new Map(arr(next.purchaseRequests).map(o=>[o.id,o]));
 const total=r=>r2(arr(r?.lines).reduce((n,l)=>n+num(l.qty)*num(l.estPrice),0));
 for(const id of new Set([...A.keys(),...B.keys()])){
  const a=A.get(id),b=B.get(id);
  if(same(a,b))continue;
  const changes=[],facts={};
  if(!a){facts.act='created';facts.lines=arr(b.lines).length;facts.total=total(b);facts.submitted=b.status==='submitted';}
  else if(!b)facts.act='deleted';
  else{
   const sa=a.status||'draft',sb=b.status||'draft';
   if(sa!==sb){facts.act={submitted:'submitted',approved:'approved',rejected:'rejected',cancelled:'cancelled',rfq:'rfq',ordered:'po_raised'}[sb]||'status';changes.push({f:'status',from:sa,to:sb});
    if(sb==='approved'||sb==='rejected')facts.by=safeValue(b.approvedBy);if(sb==='rejected')facts.reason=String(b.rejectReason||'').slice(0,300);if(sb==='rfq')facts.rfq=safeValue(b.rfqNo);}
   for(const k of PRF_FIELDS)if(!same(a[k]??'',b[k]??''))changes.push({f:k,from:safeValue(a[k]),to:safeValue(b[k])});
   const la=arr(a.lines),lb=arr(b.lines);
   lb.forEach((l,i)=>{const row=String(i+1),w=la[i];if(!w){changes.push({f:'line_added',row,to:safeValue(l.desc)+' · '+num(l.qty)+' '+safeValue(l.unit)});return;}
    for(const k of PRF_LINE)if(!same(w[k]??'',l[k]??''))changes.push({f:'line_'+k,row,from:safeValue(w[k]),to:safeValue(l[k])});});
   la.slice(lb.length).forEach((l,j)=>changes.push({f:'line_removed',row:String(lb.length+j+1),from:safeValue(l.desc)}));
   const pa=new Set(arr(a.poIds)),added=arr(b.poIds).filter(x=>!pa.has(x));
   if(added.length){const nos=added.map(x=>safeValue(arr(next.purchaseOrders).find(p=>p.id===x)?.no||x));changes.push({f:'po_raised',to:nos.join(', ')});facts.act=facts.act==='status'||!facts.act||facts.act==='po_raised'?'po_raised':facts.act;facts.po=nos.join(', ');}
   if(total(a)!==total(b)){facts.totalFrom=total(a);facts.totalTo=total(b);}
  }
  if(!facts.act)facts.act=changes.length?'edited':'updated';
  emit('purchaseRequests',b||a,a,b,facts,changes);
 }
}

/* ---- requests for supplier quotes (RFQ): suppliers, prices and the purchase orders made from them ---- */
const supName=(d,id)=>safeValue(arr(d.suppliers).find(x=>x?.id===id)?.name||id);
function rfqEvents(old,next,emit){
 const A=new Map(arr(old.rfqs).map(o=>[o.id,o])),B=new Map(arr(next.rfqs).map(o=>[o.id,o]));
 for(const id of new Set([...A.keys(),...B.keys()])){
  const a=A.get(id),b=B.get(id);
  if(same(a,b))continue;
  const changes=[],facts={};
  if(!a){facts.act='created';facts.lines=arr(b.lines).length;facts.so=safeValue(b.soNo);}
  else if(!b)facts.act='deleted';
  else{
   const qa=new Map(arr(a.quotes).map(q=>[q.supplierId,q])),qb=new Map(arr(b.quotes).map(q=>[q.supplierId,q]));
   for(const [sid] of qb)if(!qa.has(sid))changes.push({f:'supplier_added',to:supName(next,sid)});
   for(const [sid] of qa)if(!qb.has(sid))changes.push({f:'supplier_removed',from:supName(old,sid)});
   for(const [sid,q] of qb){const w=qa.get(sid);if(!w)continue;
    arr(b.lines).forEach((l,i)=>{const x=w.prices?.[l.id],y=q.prices?.[l.id];if(!same(x??'',y??''))changes.push({f:'quote_price',row:String(i+1),supplier:supName(next,sid),from:x==null?'':String(x),to:y==null?'':String(y)});});
    if(!same(w.lead??'',q.lead??''))changes.push({f:'quote_lead',supplier:supName(next,sid),from:safeValue(w.lead),to:safeValue(q.lead)});}
   const pa=new Set(arr(a.poIds)),added=arr(b.poIds).filter(x=>!pa.has(x));
   if(added.length){const nos=added.map(x=>safeValue(arr(next.purchaseOrders).find(p=>p.id===x)?.no||x));changes.push({f:'po_raised',to:nos.join(', ')});facts.po=nos.join(', ');}
   if((a.status||'')!==(b.status||''))changes.push({f:'status',from:safeValue(a.status),to:safeValue(b.status)});
   if(!same(a.closeReason??'',b.closeReason??''))changes.push({f:'closeReason',from:safeValue(a.closeReason),to:safeValue(b.closeReason)});
   facts.act=added.length?'ordered':changes.some(c=>c.f==='quote_price'||c.f==='quote_lead')?'prices':changes.some(c=>c.f==='supplier_added')?'supplier_added':changes.some(c=>c.f==='supplier_removed')?'supplier_removed':changes.length?'edited':'updated';
  }
  emit('rfqs',b||a,a,b,facts,changes);
 }
}

/* ---- goods receipts against purchase orders ---- */
function grnEvents(old,next,emit){
 const A=new Map(arr(old.poReceipts).map(o=>[o.id,o])),B=new Map(arr(next.poReceipts).map(o=>[o.id,o]));
 const qty=g=>r2(arr(g?.lines).reduce((n,l)=>n+num(l.qty),0));
 for(const id of new Set([...A.keys(),...B.keys()])){
  const a=A.get(id),b=B.get(id);
  if(same(a,b))continue;
  const changes=[],facts={};
  if(!a){facts.act='created';facts.po=safeValue(b.poNo);facts.qty=qty(b);facts.direct=!!b.direct;}
  else if(!b){facts.act='deleted';facts.po=safeValue(a.poNo);facts.qty=qty(a);}
  else{for(const k of ['date','ref','dnNo','note','direct'])if(!same(a[k]??'',b[k]??''))changes.push({f:k,from:safeValue(a[k]),to:safeValue(b[k])});
   arr(b.lines).forEach((l,i)=>{const w=arr(a.lines)[i];if(w&&!same(w.qty,l.qty))changes.push({f:'line_qty',row:String(i+1),from:safeValue(w.qty),to:safeValue(l.qty)});});
   if(!a.billId&&b.billId)changes.push({f:'bill_linked',to:safeValue(b.billNo||b.billId)});
   facts.act=changes.length?'edited':'updated';}
  emit('poReceipts',b||a,a,b,facts,changes);
 }
}

// Only scalar business fields; never include uploaded content or personal identifiers.
const recordAuditSections=new Set('fleet contracts logs assets employeeLoans eosSettlements employeeDocs payrolls leaves employees suppliers customers leads stockDocs warehouses payments salesOrders salesActivities'.split(' '));
const recordAuditFields='active status date startDate endDate hours rate amount name total terms creditLimit hourRate dayRate weekRate monthRate standbyRate fuelRate opRate serviceInterval meter approved balance monthly grossTotal netTotal netPaid gosiPaid from to days stage followUp value cost accum life salesPerson projectName'.split(' ');
const salesActivityFields='status type date followUp priority assignedTo subject completedOn'.split(' ');
function activity(old,next,changed,user,opts={}){
 const at=new Date().toISOString(),events=[],base={at,by:user.username,byName:safeValue(user.name||user.username),rev:opts.rev??null,op:safeValue(opts.op||'')};
 const emit=(section,doc,a,b,facts,changes)=>events.push({...base,id:uuid(),v:2,section,kind:section,docId:String(doc?.id||doc?.code||''),ref:safeValue(doc?.no||doc?.code||doc?.name||doc?.id),
  action:!a?'Created':!b?'Deleted':'Updated',facts,changes:changes.slice(0,200),detail:''});
 const special=new Set(['supplierTimesheets','invoices','invAttachments','items','customerPos','quotations','deliveryNotes','customerTimesheets','purchaseRequests','rfqs','poReceipts']);
 for(const section of changed){
  if(['audit','seq','hrNotices','calendarFired','indexedDbVerifiedAt'].includes(section))continue;
  if(section==='supplierTimesheets'||section==='items'){
   const by=v=>new Map(arr(v).map((r,i)=>[r?.id||r?.code||i,r])),A=by(old[section]),B=by(next[section]);
   for(const id of new Set([...A.keys(),...B.keys()])){const a=A.get(id),b=B.get(id);if(same(a,b))continue;const {facts,changes}=(section==='items'?itemEvent:timesheetEvent)(a,b);emit(section,b||a,a,b,facts,changes);}
   continue;
  }
  if(special.has(section))continue;
  const group=value=>Array.isArray(value)?new Map(value.map((r,i)=>[r?.id||r?.code||r?.no||i,r])):new Map([[section,value]]);
  const before=group(old[section]),after=group(next[section]);
  let count=0;
  for(const id of new Set([...before.keys(),...after.keys()])){
   const a=before.get(id),b=after.get(id);
   if(same(a,b))continue;
   if(++count>100)continue;
   const record=b||a||{},ref=safeValue(record.no||record.code||record.name||id);
   const detail=[];
   for(const k of new Set([...Object.keys(a&&typeof a==='object'?a:{}),...Object.keys(b&&typeof b==='object'?b:{})])){
    if(same(a?.[k],b?.[k])||SECRET.test(k))continue;
    if(fields.has(k))detail.push(k+' '+(a?safeValue(a[k])+' → ':'')+safeValue(b?.[k]));
    else if(a&&b)detail.push(k.slice(0,40));
   }
   const changes=[];
   if(recordAuditSections.has(section)&&a&&b){
    for(const f of section==='salesActivities'?salesActivityFields:recordAuditFields){
     if(!same(a[f],b[f])&&[a[f],b[f]].every(v=>v==null||['string','boolean','number'].includes(typeof v)))
      changes.push({f,from:safeValue(a[f]),to:safeValue(b[f])});
    }
   }
   events.push({...base,id:uuid(),v:2,section,kind:section,...(changes.length?{changes}:{}),docId:String(record.id||record.code||id),action:a===undefined?'Created':b===undefined?'Deleted':'Updated',ref,detail:detail.slice(0,8).join(' · ').slice(0,400)});
  }
  if(count>100)events.push({...base,id:uuid(),v:2,section,action:'Batch',ref:'',detail:'Additional records: '+(count-100)});
 }
 // Invoices change through their own section and through receipts and credit notes.
 if(changed.some(s=>['invoices','payments','creditNotes','invAttachments'].includes(s)))invoiceEvents(old,next,emit);
 if(changed.includes('billAttachments'))billFileEvents(old,next,(section,doc,changes)=>events.push({...base,id:uuid(),v:2,section,kind:section,docId:String(doc.id),ref:safeValue(doc.no||doc.id),action:'Updated',changes,detail:changes.map(c=>(c.f==='file_added'?'File attached: ':'File removed: ')+(c.to||c.from)).join(' · ').slice(0,400)}));
 if(changed.some(s=>s==='customerPos'||s==='salesOrders'))cpoEvents(old,next,emit);
 if(changed.some(s=>['quotations','customerPos','salesOrders'].includes(s)))qtEvents(old,next,emit);
 if(changed.some(s=>s==='deliveryNotes'||s==='invoices'))dnEvents(old,next,emit);
 if(changed.some(s=>s==='customerTimesheets'||s==='invoices'))ctsEvents(old,next,emit);
 if(changed.includes('purchaseRequests'))prfEvents(old,next,emit);
 if(changed.includes('rfqs'))rfqEvents(old,next,emit);
 if(changed.includes('poReceipts'))grnEvents(old,next,emit);
 return [...(Array.isArray(old.audit)?old.audit:[]),...events];
}
activity.events=(old,next,changed,user,opts)=>activity(old,next,changed,user,opts).slice(arr(old.audit).length);
module.exports=activity;
