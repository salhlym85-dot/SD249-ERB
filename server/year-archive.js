'use strict';
/* Year archive, shared by the Node server and the Cloudflare engine.

   Archiving "through year Y" moves every finished transaction dated on or before 31 December Y
   out of the live company data into a separate archive for Y, so the live data stays small
   (the free deployment holds at most 12 MiB). One summary journal entry, dated 31 December Y,
   replaces the moved journal entries per account and partner, so every balance stays the same.

   Safety rules
   - Only finished records move: paid invoices and bills, payments without an unapplied advance,
     completed orders, approved evidence, and so on. Anything still open stays live, with every
     record linked to it (links are found by record id, number and tax invoice number).
   - Records referenced from data that never moves (stock, HR, master data) stay live.
   - The integrity inspection used on every save runs on the result. A record whose move would
     create a new issue stays live; if issues remain, nothing is archived.
   - restoreYear() puts the archive back exactly, without the summary entry. */
const Integrity=require('./integrity.js');
const Access=require('../public/js/access-policy.js');
const CreditNotes=require('../public/js/credit-note-policy');

const FORMAT='sumou-year-archive';
const MOVABLE=['journal','invoices','creditNotes','bills','payments','advanceApplications','advanceRefunds','invAttachments','billAttachments','payAttachments',
 'quotations','customerPos','salesOrders','deliveryNotes','customerTimesheets','purchaseOrders','poReceipts','supplierTimesheets','rfqs',
 'purchaseRequests','payRequests','logs'];
const FOLLOW=new Set(['invAttachments','billAttachments','payAttachments']);           // move only with their document
const WEAK=new Set(['audit','calendarEvents','calendarFired','hrNotices','lineTags','archivedYears','seq','settings','company',
 'companyProfile2026','controlsVersion','importKeys','indexedDbVerifiedAt','icv','lastHash','fyStart','fyEnd','coa','journals']);
const SUMMARY_SOURCE='ARCHIVE';
const arr=x=>Array.isArray(x)?x:[];
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const num=x=>Number.isFinite(Number(x))?Number(x):0;
const cents=x=>Math.round(num(x)*100);
const r2=x=>Math.round(x*100)/100;
const clone=x=>JSON.parse(JSON.stringify(x));
const lower=s=>String(s||'').toLowerCase();

function validYear(y){return Number.isInteger(y)&&y>=2000&&y<=9999;}
function summaryId(year){return 'ARCH-'+year;}
function recordDate(k,r){
 if(FOLLOW.has(k))return null;
 if(k==='customerTimesheets'||k==='supplierTimesheets')return r.endDate||r.date||'';
 return r.date||r.issueDate||'';
}
const CLOSED={
 salesOrders:['cancelled','rejected','closed','completed'],
 purchaseOrders:['cancelled','rejected','closed','completed'],
 customerPos:['cancelled','rejected','closed','completed','expired'],
 deliveryNotes:['delivered','pod','cancelled','rejected'],
 customerTimesheets:['approved','rejected','cancelled'],
 supplierTimesheets:['approved','rejected','cancelled'],
 purchaseRequests:['ordered','po','rejected','cancelled','closed','completed','done'],
 payRequests:['paid','completed','rejected','cancelled']
};
const aux=l=>/^MOB \/ DEMOB|^Transportation charges/.test(l?.desc||'');
function holdsCost(bill,data){
 if(arr(data.journal).some(j=>j&&j.id===bill.jeId&&j.reversedBy))return false;
 return arr(bill.lines).some((l,i)=>l&&l.stockCost&&num(l.stockQty)-arr(data.invoices).reduce((n,v)=>n+(v&&!v.creditedBy?
  arr(v.costSources).reduce((m,c)=>m+(c.billId===bill.id&&c.billLine===i?num(c.qty):0),0):0),0)>0.00001);
}
// Is the record still open (unpaid, not fully invoiced, awaiting approval...)? Unknown states count as open.
function isOpen(k,r,data,end){
 const status=lower(r.status);
 switch(k){
  case 'invoices':{
   if(r.creditedBy)return r2(num(r.paidTrade)+num(r.paidRet)-num(r.refunded))>0.005;
   const out=r2((num(r.total)-num(r.ret)-num(r.paidTrade))+(num(r.ret)-num(r.paidRet))-CreditNotes.totals(data,r).total+CreditNotes.refunds(r).total);
   return Math.abs(out)>0.005;
  }
  // A bill whose goods are not all invoiced yet still holds the material cost the next invoice needs.
  case 'bills':return r2(num(r.total)-num(r.paid))>0.005||holdsCost(r,data);
  case 'creditNotes':case 'journal':case 'quotations':case 'rfqs':case 'poReceipts':case 'advanceApplications':case 'advanceRefunds':return false;
  case 'payments':return false;                                   // advances are judged per partner below
  case 'salesOrders':case 'purchaseOrders':{
   if(CLOSED[k].includes(status))return false;
   const key=k==='salesOrders'?'invoicedQty':'billedQty';
   return arr(r.lines).some(l=>!aux(l)&&num(l[key])<num(l.qty)-1e-6);
  }
  case 'customerPos':{
   if(CLOSED[k].includes(status))return false;
   if(r.validTo&&r.validTo<=end)return false;
   const used=new Map();
   for(const s of arr(data.salesOrders))if(s&&s.cpoId===r.id&&!['cancelled','rejected'].includes(lower(s.status)))
    for(const l of arr(s.lines))if(l.cpoLineId)used.set(l.cpoLineId,(used.get(l.cpoLineId)||0)+num(l.qty));
   return arr(r.lines).some(l=>(used.get(l.id)||0)<num(l.qty)-1e-6);
  }
  case 'supplierTimesheets':
   if(status==='approved'||!r.status)return !!(r.poId&&!r.billId);
   return !CLOSED[k].includes(status);
  case 'logs':return !r.billedIn&&status!=='rejected';
  default:return CLOSED[k]?!CLOSED[k].includes(status):true;
 }
}

/* ---- graph of linked records ---- */
function buildGraph(data,year){
 const end=year+'-12-31';
 const nodes=[];                                   // {k,i,r,candidate,follow,pinned,dated}
 // A number may be shared on purpose (a document and its journal entry): every record with the
 // same id or number is linked, which can only keep more records live.
 const keyIndex=new Map();
 const addKey=(s,n)=>{if(typeof s!=='string'||s.length<3)return;const list=keyIndex.get(s);if(!list)keyIndex.set(s,[n]);else if(!list.includes(n))list.push(n);};
 for(const k of MOVABLE)arr(data[k]).forEach((r,i)=>{
  if(!obj(r))return;
  const d=recordDate(k,r),follow=FOLLOW.has(k);
  const n={k,i,r,follow,dated:!!d,candidate:follow||(!!d&&d<=end&&!isOpen(k,r,data,end)),pinned:false,id:nodes.length};
  nodes.push(n);
  for(const s of [r.id,r.no,r.irn])addKey(s,n.id);
 });
 const parent=nodes.map((_,i)=>i);
 const find=x=>{while(parent[x]!==x){parent[x]=parent[parent[x]];x=parent[x];}return x;};
 const union=(a,b)=>{a=find(a);b=find(b);if(a!==b)parent[b]=a;};
 const scan=(value,visit,depth=0)=>{
  if(depth>8||value==null)return;
  if(typeof value==='string'){if(value.length<=120)visit(value);return;}
  if(Array.isArray(value)){for(const x of value)scan(x,visit,depth+1);return;}
  if(typeof value==='object')for(const [key,x] of Object.entries(value)){if(key==='xml'||key==='data'||key==='qr')continue;scan(x,visit,depth+1);}
 };
 for(const list of keyIndex.values())for(const m of list.slice(1))union(list[0],m);
 for(const n of nodes)scan(n.r,s=>{const list=keyIndex.get(s);if(list)for(const m of list)if(m!==n.id)union(n.id,m);});
 // Advances belong to the partner, not to one payment: a partner's advance payments, applications and
 // refunds move together, and only once that partner has no unapplied advance left.
 const groups=new Map();
 const linked=p=>arr(p.links).reduce((s,l)=>s+num(l.amount),0);
 for(const n of nodes){
  let key=null,delta=0;
  if(n.k==='payments'&&num(n.r.advance)>0){key=n.r.kind+'|'+n.r.partnerId;delta=num(n.r.advance)-linked(n.r);}
  else if(n.k==='advanceApplications'||n.k==='advanceRefunds'){key=n.r.kind+'|'+n.r.partnerId;delta=-num(n.r.amount);}
  if(!key)continue;
  const g=groups.get(key)||{nodes:[],net:0};g.nodes.push(n);g.net+=delta;groups.set(key,g);
 }
 for(const g of groups.values()){
  for(const n of g.nodes.slice(1))union(g.nodes[0].id,n.id);
  if(r2(g.net)>0.005)for(const n of g.nodes)n.candidate=false;
 }
 // Records referenced from data that never moves stay live.
 for(const [k,v] of Object.entries(data)){
  if(MOVABLE.includes(k)||WEAK.has(k))continue;
  scan(v,s=>{const list=keyIndex.get(s);if(list)for(const m of list)nodes[m].pinned=true;});
 }
 return {nodes,find,keyIndex,end};
}
function components(graph){
 const comps=new Map();
 for(const n of graph.nodes){const c=graph.find(n.id);if(!comps.has(c))comps.set(c,[]);comps.get(c).push(n);}
 return comps;
}

/* ---- live data after moving the chosen records ---- */
function summarize(entries,year){
 const totals=new Map();
 for(const e of entries)for(const l of arr(e.lines)){
  const key=String(l.account)+'\u0000'+(l.partner||'');
  totals.set(key,(totals.get(key)||0)+cents(l.debit)-cents(l.credit));
 }
 const lines=[];
 for(const [key,c] of [...totals].sort(([a],[b])=>a<b?-1:1)){
  if(!c)continue;
  const [account,partner]=key.split('\u0000');
  const line={account,debit:c>0?c/100:0,credit:c<0?-c/100:0,desc:'Balance carried from archived year '+year};
  if(partner)line.partner=partner;
  lines.push(line);
 }
 if(!lines.length)return null;
 return {id:summaryId(year),date:year+'-12-31',memo:'Archived year '+year+' — balances of the moved journal entries',source:SUMMARY_SOURCE,lines,archivedYear:year};
}
function assemble(data,moving,year,meta){
 const live={...data},moved={};
 for(const k of MOVABLE){
  if(!Array.isArray(data[k]))continue;
  const keep=[],go=[];
  data[k].forEach((r,i)=>(moving.has(k+':'+i)?go:keep).push(r));
  if(go.length){live[k]=keep;moved[k]=go;}
 }
 const end=year+'-12-31',movedJe=new Set(arr(moved.journal).map(e=>e.id));
 const summary=summarize(arr(moved.journal),year);
 if(summary)live.journal=[...arr(live.journal),summary];
 const audit=arr(data.audit),stop=(year+1)+'-01-01';
 const oldAudit=audit.filter(a=>String(a?.at||'')<stop);
 if(oldAudit.length)live.audit=audit.filter(a=>!(String(a?.at||'')<stop));
 let tags=null;
 if(obj(data.lineTags)&&movedJe.size){
  const keep={};tags={};
  for(const [key,v] of Object.entries(data.lineTags))(movedJe.has(key.split('|')[0])?tags:keep)[key]=v;
  if(Object.keys(tags).length)live.lineTags=keep;else tags=null;
 }
 const counts=Object.fromEntries(Object.entries(moved).map(([k,v])=>[k,v.length]));
 if(oldAudit.length)counts.audit=oldAudit.length;
 const archive={format:FORMAT,version:1,year,through:end,archivedAt:meta.at,archivedBy:meta.by,fromRev:meta.rev,
  summaryJeId:summary?.id||null,counts,collections:moved,audit:oldAudit,lineTags:tags};
 return {live,archive,summary};
}

/* Integrity issues that exist after but not before, as in the server guard. */
function newIssues(before,after){
 const prior=new Map();for(const x of before){const k=JSON.stringify(x);prior.set(k,(prior.get(k)||0)+1);}
 return after.filter(x=>{const k=JSON.stringify(x),n=prior.get(k)||0;if(n){prior.set(k,n-1);return false}return true});
}
// Map an issue reference ("invoices:ID", "ID:3", "lineId|other"...) to the records it names.
function issueNodes(issue,graph,lineIndex){
 const out=new Set();
 for(const part of String(issue.ref||'').split(/[|]/)){
  for(const piece of [part,...part.split(':')]){
   for(const n of graph.keyIndex.get(piece)||[])out.add(n);
   const l=lineIndex.get(piece);if(l!==undefined)out.add(l);
  }
 }
 return out;
}

function planYear(data,year,{at=new Date().toISOString(),by='',rev=0}={}){
 if(!validYear(year))throw Object.assign(Error('Choose a valid year'),{code:400});
 if(!obj(data)||!Array.isArray(data.journal))throw Object.assign(Error('Company data is not initialized'),{code:409});
 const done=arr(data.archivedYears).map(x=>x.year);
 if(done.some(y=>y>=year))throw Object.assign(Error('Year '+year+' is already included in an archive. Archive later years only.'),{code:409});
 const end=year+'-12-31',lock=data.settings?.lockDate||'';
 if(!lock||lock<end)throw Object.assign(Error('Lock the period through '+end+' first (Settings › Company & data › period locks).'),{code:409});
 if(arr(data.journal).some(e=>e?.id===summaryId(year)))throw Object.assign(Error('An archive summary entry for '+year+' already exists.'),{code:409});
 const graph=buildGraph(data,year);
 const lineIndex=new Map();
 for(const n of graph.nodes)for(const key of ['lines','rows','allocations'])for(const l of arr(n.r[key]))if(obj(l)&&typeof l.id==='string')lineIndex.set(l.id,n.id);
 const comps=components(graph),blocked=new Set();
 const before=Integrity.inspect(data);
 let result=null,issues=[];
 for(let round=0;round<12;round++){
  const moving=new Set();
  for(const [root,members] of comps){
   if(blocked.has(root))continue;
   if(!members.some(n=>n.dated))continue;
   if(!members.every(n=>n.candidate&&!n.pinned))continue;
   for(const n of members)moving.add(n.k+':'+n.i);
  }
  result=assemble(data,moving,year,{at,by,rev});
  issues=newIssues(before,Integrity.inspect(result.live));
  if(!issues.length)break;
  let changed=false;
  for(const issue of issues)for(const n of issueNodes(issue,graph,lineIndex)){const root=graph.find(n);if(!blocked.has(root)){blocked.add(root);changed=true;}}
  if(!changed)break;
 }
 if(issues.length)throw Object.assign(Error('The year cannot be archived without breaking linked records: '+issues.slice(0,3).map(x=>x.ref+' — '+x.detail).join('; ')),{code:422,issues});
 const bytes=x=>new TextEncoder().encode(JSON.stringify(x)).length;
 const liveBefore=bytes(data),liveAfter=bytes(result.live),archiveBytes=bytes(result.archive);
 const kept={},movedRecords=new Set(Object.values(result.archive.collections).flat());
 for(const n of graph.nodes){const d=recordDate(n.k,n.r);if(d&&d<=end&&!movedRecords.has(n.r))kept[n.k]=(kept[n.k]||0)+1;}
 const entry={archiveDigest:require('node:crypto').createHash('sha256').update(JSON.stringify(result.archive),'utf8').digest('hex'),year,through:end,archivedAt:at,archivedBy:by,summaryJeId:result.summary?.id||null,counts:result.archive.counts,kept,
  liveBytesBefore:liveBefore,liveBytesAfter:liveAfter+200,archiveBytes};
 result.live.archivedYears=[...arr(data.archivedYears),entry];
 return {live:result.live,archive:result.archive,entry,movedIds:movedIdSet(result.archive)};
}
function movedIdSet(archive){
 const ids=new Set();
 for(const rows of Object.values(archive.collections||{}))for(const r of arr(rows))for(const s of [r?.id,r?.no,r?.irn])if(s)ids.add(s);
 return ids;
}

function restoreYear(data,archive){
 if(!obj(archive)||archive.format!==FORMAT||!validYear(archive.year))throw Object.assign(Error('This is not a year archive'),{code:400});
 const year=archive.year,list=arr(data.archivedYears);
 if(!list.some(x=>x.year===year))throw Object.assign(Error('Year '+year+' is not archived'),{code:409});
 if(list.some(x=>x.year>year))throw Object.assign(Error('Restore later archived years first.'),{code:409});
 const live={...data};
 for(const [k,rows] of Object.entries(archive.collections||{})){
  if(!MOVABLE.includes(k))throw Object.assign(Error('Unexpected archive collection '+k),{code:400});
  const present=new Set(arr(data[k]).map(r=>r?.id));
  if(arr(rows).some(r=>present.has(r?.id)))throw Object.assign(Error('Archived records already exist in the live data ('+k+')'),{code:409});
  live[k]=[...arr(rows),...arr(data[k])];
 }
 if(archive.summaryJeId)live.journal=arr(live.journal).filter(e=>e?.id!==archive.summaryJeId);
 if(arr(archive.audit).length)live.audit=[...arr(archive.audit),...arr(data.audit)];
 if(obj(archive.lineTags))live.lineTags={...archive.lineTags,...(obj(data.lineTags)?data.lineTags:{})};
 live.archivedYears=list.filter(x=>x.year!==year);
 if(!live.archivedYears.length)delete live.archivedYears;
 return {live,movedIds:movedIdSet(archive)};
}

/* Read-only history view: live data with archived records put back and summaries removed. */
function mergeView(data,archives){
 let view=clone(data);
 for(const archive of [...archives].sort((a,b)=>b.year-a.year)){
  view.archivedYears=arr(view.archivedYears).filter(x=>x.year<=archive.year);
  view=restoreYear(view,archive).live;
 }
 return view;
}

/* Only the collections the user may read leave the server. */
function projectArchive(archive,user,data){
 const view=Access.project({...archive.collections,audit:archive.audit,lineTags:archive.lineTags||{},settings:data?.settings||{}},user)||{};
 const collections=Object.fromEntries(Object.entries(archive.collections||{}).filter(([k])=>Object.hasOwn(view,k)));
 // The audit trail is filtered like the live one: each user sees the events of the sections they may read.
 return {...archive,collections,audit:Array.isArray(view.audit)?view.audit:[],lineTags:Object.hasOwn(view,'lineTags')?archive.lineTags:null};
}

module.exports={FORMAT,MOVABLE,planYear,restoreYear,mergeView,projectArchive,summaryId,validYear};
