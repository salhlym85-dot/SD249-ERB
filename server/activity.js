'use strict';
/* Business activity log, written by the server inside the same revision as the change it describes.
   The browser never writes it (the audit key is ignored on save). Each event carries a unique id, server time, the
   signed-in user, the revision and the operation reference, and is tied to the document's stable id and type.
   One event per document per save, with the changed fields (previous and new values) under one title.
   Timesheets, customer invoices (with their receipts and credit notes), customer purchase orders (with the sales
   orders made from them) and products get business wording;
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
const due=i=>i?.creditedBy?0:r2(num(i?.total)-num(i?.paidTrade)-num(i?.paidRet));
const allocations=p=>[...arr(p?.allocations),...arr(p?.links)];
function invoiceEvents(old,next,emit){
 const ia=new Map(arr(old.invoices).map(i=>[i.id,i])),ib=new Map(arr(next.invoices).map(i=>[i.id,i]));
 const pa=new Map(arr(old.payments).map(p=>[p.id,p])),pb=new Map(arr(next.payments).map(p=>[p.id,p]));
 const cna=new Set(arr(old.creditNotes).map(c=>c.id));
 const touched=new Map();const add=(id,item)=>{if(!touched.has(id))touched.set(id,[]);touched.get(id).push(item);};
 // Receipts allocated to invoices: new, increased, reversed.
 for(const [id,p] of pb){
  if(p?.kind!=='in')continue;const before=new Map(allocations(pa.get(id)).map(x=>[x.docId,num(x.amount)]));
  for(const x of allocations(p)){const was=before.get(x.docId)||0;if(r2(num(x.amount)-was)>0.004)add(x.docId,{type:'payment',voucher:p.no||p.id,payId:p.id,amount:r2(num(x.amount)-was),date:p.date||''});}
 }
 for(const [id,p] of pa){
  if(p?.kind!=='in')continue;const now=pb.get(id),after=new Map(allocations(now).map(x=>[x.docId,num(x.amount)]));
  for(const x of allocations(p)){const left=after.get(x.docId)||0;if(r2(num(x.amount)-left)>0.004)add(x.docId,{type:'payment_reversed',voucher:p.no||p.id,payId:p.id,amount:r2(num(x.amount)-left),reason:now?.reversalReason||now?.reason||''});}
 }
 for(const c of arr(next.creditNotes))if(!cna.has(c.id)){const inv=arr(next.invoices).find(i=>i.no===c.origIrn||i.creditedBy===c.id);if(inv)add(inv.id,{type:'credit_note',cn:c.no||c.id,cnId:c.id,amount:r2(c.total),reason:safeValue(c.reason)});}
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
  const pays=links.filter(x=>x.type==='payment'),revs=links.filter(x=>x.type==='payment_reversed'),cns=links.filter(x=>x.type==='credit_note');
  if(pays.length||revs.length){facts.act=facts.act||(revs.length?'payment_reversed':due(b)<=0.005?'paid':'payment');facts.before=due(a);facts.after=due(b);facts.payments=[...pays,...revs].map(x=>({...x,amount:r2(x.amount)}));}
  if(cns.length){facts.act=facts.act||'credit_note';facts.creditNotes=cns;}
  if(!facts.act)facts.act=changes.length?'edited':'updated';
  emit('invoices',b||a,a,b,facts,changes);
 }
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

function activity(old,next,changed,user,opts={}){
 const at=new Date().toISOString(),events=[],base={at,by:user.username,byName:safeValue(user.name||user.username),rev:opts.rev??null,op:safeValue(opts.op||'')};
 const emit=(section,doc,a,b,facts,changes)=>events.push({...base,id:uuid(),v:2,section,kind:section,docId:String(doc?.id||doc?.code||''),ref:safeValue(doc?.no||doc?.code||doc?.name||doc?.id),
  action:!a?'Created':!b?'Deleted':'Updated',facts,changes:changes.slice(0,200),detail:''});
 const special=new Set(['supplierTimesheets','invoices','items','customerPos']);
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
   events.push({...base,id:uuid(),v:2,section,kind:section,docId:String(record.id||record.code||id),action:a===undefined?'Created':b===undefined?'Deleted':'Updated',ref,detail:detail.slice(0,8).join(' · ').slice(0,400)});
  }
  if(count>100)events.push({...base,id:uuid(),v:2,section,action:'Batch',ref:'',detail:'Additional records: '+(count-100)});
 }
 // Invoices change through their own section and through receipts and credit notes.
 if(changed.some(s=>['invoices','payments','creditNotes'].includes(s)))invoiceEvents(old,next,emit);
 if(changed.some(s=>s==='customerPos'||s==='salesOrders'))cpoEvents(old,next,emit);
 return [...(Array.isArray(old.audit)?old.audit:[]),...events];
}
activity.events=(old,next,changed,user,opts)=>activity(old,next,changed,user,opts).slice(arr(old.audit).length);
module.exports=activity;
