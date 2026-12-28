/* Profit by Order & Project, and the sales person and project of a sales order
   (Sumou_Profit_Report_and_Sales_Order_Update, 24 Dec 2026, with the owner's decisions):
   - Project: picked from the company's project list as you type; a new name is added to the list (by a user who may
     edit Accounting; anyone else keeps it as the order's project name). Sales person: the ERP users.
   - Both fields are internal: they never appear on invoices, bills, credit notes, the QR code or e-mails.
   - The report: Invoiced (net of VAT, less credit notes), Vendor bills, Cost of sales (stock cost), Other expenses
     (posted employee expenses that carry the order or project), Total cost, Profit, Margin; Equipment rental and
     Material supply apart or together; by sales order, project or sales person; dates are document dates. */
const pfT=(en,ar)=>ERPText.language==='ar'?ar:en;
const pf2=n=>Math.round((Number(n)||0)*100)/100;

/* ---- project of an order ---- */
const soProjects=()=>(S.projects||[]).filter(p=>p.active!==false);
function soProjectLabel(d){if(!d)return '';const p=d.projectId&&(S.projects||[]).find(x=>x.id===d.projectId);return p?.name||d.projectName||'';}
// A typed name: an existing project (by name or code), a new project when the user may edit Accounting, else text.
function soResolveProject(name){
  const n=String(name||'').trim();if(!n)return {projectId:'',projectName:''};
  const hit=(S.projects||[]).find(p=>String(p.name||'').trim().toLowerCase()===n.toLowerCase()||String(p.code||'').toLowerCase()===n.toLowerCase());
  if(hit)return {projectId:hit.id,projectName:hit.name};
  if(erpModuleWrite('accounting')){
    S.projects=Array.isArray(S.projects)?S.projects:[];
    let k=S.projects.length+1,code;do{code='PRJ-'+String(k++).padStart(3,'0');}while(S.projects.some(p=>p.code===code));
    const p={id:'project-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7),code,name:n,active:true,description:''};
    S.projects.push(p);auditLog('project',code,'created '+n);return {projectId:p.id,projectName:n};
  }
  return {projectId:'',projectName:n};
}
const soProjectList=()=>`<datalist id="soProjectList">${soProjects().map(p=>`<option value="${esc(p.name)}">${esc(p.code||'')}</option>`).join('')}</datalist>`;

/* ---- sales person: the ERP users ---- */
let soPeopleCache=null,soPeopleLoading=false;
function soPeople(){
  if(soPeopleCache)return soPeopleCache;
  const me=window.ERPCloud?.state?.user;
  if(!soPeopleLoading&&window.ERPProfiles?.people&&window.ERPCloud?.active){soPeopleLoading=true;
    ERPProfiles.people().then(list=>{soPeopleCache=(list||[]).filter(p=>p&&p.username).map(p=>({username:p.username,name:p.name||p.username}));render();}).catch(()=>{soPeopleCache=me?[{username:me.username,name:me.name||me.username}]:[];});}
  return me?[{username:me.username,name:me.name||me.username}]:[];
}
const soPersonOptions=(user,name)=>{const list=soPeople().slice();if(name&&!list.some(p=>p.name===name||p.username===user))list.push({username:user||'',name});
  return `<option value="">${esc(pfT('— none —','— بلا —'))}</option>`+list.sort((a,b)=>a.name.localeCompare(b.name)).map(p=>`<option value="${esc(p.username)}" data-name="${esc(p.name)}" ${(user&&p.username===user)||(!user&&name&&p.name===name)?'selected':''}>${esc(p.name)}</option>`).join('');};
const soEditable=s=>erpModuleWrite('sales')&&!['cancelled','rejected'].includes(s.status);
function soPersonField(s){
  if(!soEditable(s))return `<b>${esc(soPerson(s)||'—')}</b>`;
  return `<select data-so-person onchange="soSetPerson('${esc(s.id)}',this)">${soPersonOptions(s.salesPersonUser,s.salesPerson||soPerson(s))}</select>`;
}
function soProjectField(s){
  if(!soEditable(s))return `<b>${esc(soProjectLabel(s)||'—')}</b>`;
  return `<input data-so-project list="soProjectList" value="${esc(soProjectLabel(s))}" placeholder="${esc(pfT('No project','بلا مشروع'))}" onchange="soSetProject('${esc(s.id)}',this.value)">${soProjectList()}`;
}
function soSetPerson(id,sel){
  const s=(S.salesOrders||[]).find(x=>x.id===id);if(!s||!soEditable(s))return;
  const user=sel.value,name=user?(sel.selectedOptions[0]?.dataset.name||sel.selectedOptions[0]?.textContent||user):'';
  if((s.salesPersonUser||'')===user&&(s.salesPerson||'')===name)return;
  try{atomicRun(()=>{s.salesPersonUser=user;s.salesPerson=name;});render();toast(pfT('Sales person saved','حُفظ المندوب'));}catch(e){toast(e.message,true);render();}
}
function soSetProject(id,value){
  const s=(S.salesOrders||[]).find(x=>x.id===id);if(!s||!soEditable(s))return;
  if(String(value||'').trim()===soProjectLabel(s))return;
  try{atomicRun(()=>{const r=soResolveProject(value);s.projectId=r.projectId;s.projectName=r.projectName;});render();toast(pfT('Project saved','حُفظ المشروع'));}catch(e){toast(e.message,true);render();}
}
// The order's log says it in words: "Project changed from A to B".
const SO_CHANGE={salesPerson:['Sales person','المندوب'],projectName:['Project','المشروع']};
function soChangeText(a){
  const c=(a.changes||[]).filter(x=>SO_CHANGE[x.f]&&(x.from||'')!==(x.to||''));if(!c.length)return '';
  return c.map(x=>pfT(`${SO_CHANGE[x.f][0]} changed from ${x.from||'—'} to ${x.to||'—'}`,`تغيّر ${SO_CHANGE[x.f][1]} من ${x.from||'—'} إلى ${x.to||'—'}`)).join(' · ');
}
// New sales order form: project as you type and the sales person.
if(typeof wfOrderForm==='function'){const pfFormBase=wfOrderForm;wfOrderForm=function(k,d){
  const html=pfFormBase.apply(this,arguments);if(k!=='so')return html;
  const p=d||{};
  return html.replace(/<label>Project<select name="projectId">[\s\S]*?<\/select><\/label>/,
    `<label>${esc(pfT('Project','المشروع'))}<input name="projectName" list="soProjectList" value="${esc(soProjectLabel(p))}" placeholder="${esc(pfT('No project','بلا مشروع'))}">${soProjectList()}</label><label>${esc(pfT('Sales person','المندوب'))}<select name="salesPersonUser">${soPersonOptions(p.salesPersonUser,p.salesPerson)}</select></label>`);};}
if(typeof wfSaveOrder==='function'){const pfSaveBase=wfSaveOrder;wfSaveOrder=async function(e,k){
  if(k!=='so')return pfSaveBase.apply(this,arguments);
  const f=e.target,name=f.elements.projectName?.value||'',sel=f.elements.salesPersonUser,user=sel?.value||'',pname=user?(sel.selectedOptions[0]?.dataset.name||user):'';
  const editId=f.elements.editId?.value||'',before=new Set((S.salesOrders||[]).map(x=>x.id));
  const out=await pfSaveBase.apply(this,arguments);
  const so=(S.salesOrders||[]).find(x=>x.id===editId)||(S.salesOrders||[]).find(x=>!before.has(x.id));
  // Only what changed is written, so an empty field does not add a line to the order's log.
  if(so&&(String(name).trim()!==soProjectLabel(so)||(so.salesPersonUser||'')!==user))try{atomicRun(()=>{
    if(String(name).trim()!==soProjectLabel(so)){const r=soResolveProject(name);so.projectId=r.projectId;so.projectName=r.projectName;}
    if((so.salesPersonUser||'')!==user){so.salesPersonUser=user;so.salesPerson=pname;}});render();}catch(x){toast(x.message,true);}
  return out;};}

/* ---- employee expense: the order or project it belongs to, and its business ---- */
function soExpenseLink(f){
  const so=(S.salesOrders||[]).find(x=>x.id===f.soId);
  const r=f.projectName!==undefined?soResolveProject(f.projectName):{projectId:'',projectName:''};
  return {soId:so?so.id:'',projectId:r.projectId||(so?.projectId||''),projectName:r.projectName||(so?soProjectLabel(so):''),business:f.business==='material'?'material':f.business==='rental'?'rental':''};
}
function soExpenseFields(d,edit){
  const fld=(en,ar,html)=>`<div class="ex-row"><label>${esc(pfT(en,ar))}</label><div>${html}</div></div>`;
  const so=(S.salesOrders||[]).find(x=>x.id===d.soId),biz={rental:pfT('Equipment rental','تأجير المعدات'),material:pfT('Material supply','توريد المواد')};
  if(!edit)return (so||d.projectName||d.business)?`<div class="ex-cols"><div>${fld('Sales order','أمر البيع',esc(so?.no||'—'))}${fld('Project','المشروع',esc(d.projectName||'—'))}</div><div>${fld('Business','النشاط',esc(biz[d.business]||'—'))}</div></div>`:'';
  const orders=(S.salesOrders||[]).filter(x=>!['cancelled','rejected'].includes(x.status)||x.id===d.soId).slice().reverse();
  return `<div class="ex-cols" data-ex-links><div>
    ${fld('Sales order','أمر البيع',`<select name="soId"><option value="">${esc(pfT('— none —','— بلا —'))}</option>${orders.map(o=>`<option value="${esc(o.id)}" ${o.id===d.soId?'selected':''}>${esc(o.no+' · '+custName(o.customerId))}</option>`).join('')}</select>`)}
    ${fld('Project','المشروع',`<input name="projectName" list="soProjectList" value="${esc(d.projectName||'')}" placeholder="${esc(pfT('Taken from the order when empty','يؤخذ من الأمر عند تركه فارغاً'))}">${soProjectList()}`)}
    </div><div>${fld('Business','النشاط',`<select name="business"><option value="">${esc(pfT('— choose —','— اختر —'))}</option><option value="rental" ${d.business==='rental'?'selected':''}>${esc(biz.rental)}</option><option value="material" ${d.business==='material'?'selected':''}>${esc(biz.material)}</option></select>`)}</div></div>`;
}

/* ---- the report ---- */
const PF=window.PF||(window.PF={biz:'both',by:'so',proj:'',person:'',cust:'',from:'',to:'',open:''});
const pfAux=l=>/^MOB \/ DEMOB|^Transportation charges/i.test(l?.desc||'');
// A line is Material supply when it is a material product line; everything else (hours, mobilisation) is rental.
function pfBiz(l){if(!l||pfAux(l))return 'rental';const it=(S.items||[]).find(i=>i.id===l.itemId);return it?.type==='material'?'material':'rental';}
// An extra invoice line belongs to the business of its order.
const pfLineBiz=(l,so)=>l?.extra&&so?(wfOrderType(so)==='material'?'material':'rental'):pfBiz(l);
const pfIn=d=>(!PF.from||String(d||'')>=PF.from)&&(!PF.to||String(d||'')<=PF.to);
const pfAccType=code=>(S.coa||[]).find(a=>a.code===code)?.type||'';
function pfCompute(){
  const orders=S.salesOrders||[],soLine=new Map(),lineSo=new Map(),poLineSo=new Map();
  for(const so of orders)for(const l of so.lines||[]){soLine.set(l.id,l);lineSo.set(l.id,so);}
  for(const po of S.purchaseOrders||[])for(const l of po.lines||[]){const so=l.soLineId&&lineSo.get(l.soLineId)||(po.soId&&orders.find(o=>o.id===po.soId));if(so)poLineSo.set(l.id,{so,soLine:l.soLineId&&soLine.get(l.soLineId)});}
  const R=new Map(),zero=()=>({rental:0,material:0,unassigned:0});
  const row=(key,base)=>{if(!R.has(key))R.set(key,{key,...base,inv:zero(),bills:zero(),cogs:zero(),other:zero(),invLines:[],costLines:[]});return R.get(key);};
  const soRow=so=>row('so:'+so.id,{so,no:so.no,date:so.date,customerId:so.customerId,project:soProjectLabel(so),person:soPerson(so)});
  const posted=d=>!['draft','cancelled','canceled','void','voided','rejected','reversed','pending','submitted'].includes(String(d.status||'').toLowerCase())&&!d.cancelled&&!d.voided;
  // Keep unbilled orders visible, but do not manufacture activity in a different period.
  for(const so of orders)if(!['cancelled','rejected','canceled'].includes(so.status)&&pfIn(so.date))soRow(so).showEmpty=true;
  const add=(r,k,biz,amt,line)=>{r[k][biz]=pf2(r[k][biz]+amt);if(line)(k==='inv'?r.invLines:r.costLines).push({...line,biz,amount:pf2(amt)});};
  const cogsOf=id=>{const j=(S.journal||[]).find(x=>x.id===id);return j?(j.lines||[]).filter(l=>pfAccType(l.account)==='expense').reduce((n,l)=>n+(Number(l.debit)||0)-(Number(l.credit)||0),0):0;};
  for(const inv of S.invoices||[]){
    if(!posted(inv))continue;
    const so=orders.find(o=>o.id===inv.soId)||(!inv.soId&&lineSo.get(inv.lines?.[0]?.soLineId));
    if(!so&&(!PF.direct||inv.soId))continue;
    const r=so?soRow(so):row('inv:'+inv.id,{direct:true,no:inv.no,date:inv.date,customerId:inv.customerId,project:soProjectLabel(inv),person:''});
    if(pfIn(inv.date)){for(const l of inv.lines||[])add(r,'inv',pfLineBiz(soLine.get(l.soLineId)||l,so),Number(l.net??(l.qty*l.price))||0,{doc:'inv',docId:inv.id,docNo:inv.no,date:inv.date,desc:l.desc});
      const c=cogsOf(inv.cogsJeId);if(c)add(r,'cogs','material',c,{type:pfT('Cost of sales','تكلفة المبيعات'),doc:'inv',docId:inv.id,docNo:inv.no,party:'',desc:pfT('Stock cost of material invoiced','تكلفة المخزون للمواد المفوترة'),date:inv.date});}
    // A credit note reduces what was invoiced, and returns the cost of the material, on its own date.
    for(const cn of (S.creditNotes||[]).filter(c=>posted(c)&&((inv.creditedBy&&(c.id===inv.creditedBy||c.no===inv.creditedBy))||(inv.no&&c.origIrn===inv.no)))){
    if(cn&&pfIn(cn.date)){for(const l of cn.lines||[])add(r,'inv',pfLineBiz(soLine.get(l.soLineId)||l,so),-(Number(l.net??(l.qty*l.price))||0),{doc:'cnl',docId:cn.id,docNo:cn.no,date:cn.date,desc:pfT('Credit note: ','إشعار دائن: ')+(l.desc||'')});
      const c=cogsOf(cn.cogsJeId);if(c)add(r,'cogs','material',c,{type:pfT('Cost of sales','تكلفة المبيعات'),doc:'cnl',docId:cn.id,docNo:cn.no,party:'',desc:pfT('Cost returned by credit note','تكلفة مردودة بإشعار دائن'),date:cn.date});}}
    // Posted fiscal notes are independent dated adjustments. No stock cost
    // reversal is inferred from a price/quantity credit.
    for(const n of FiscalNoteReport.forInvoice(S,inv).filter(n=>pfIn(n.date))){
      for(const claim of n.claims||[]){const l=(inv.lines||[])[claim.originalLineIndex];if(!l)throw Error('Fiscal note original line missing');
        add(r,'inv',pfLineBiz(soLine.get(l.soLineId)||l,so),FiscalNoteReport.sign(n)*Number(claim.net),{doc:'inv',docId:inv.id,docNo:n.no,date:n.date,desc:pfT(n.documentType==='381'?'Credit note: ':'Debit note: ',n.documentType==='381'?'إشعار دائن: ':'إشعار مدين: ')+(l.desc||'')});}
    }
  }
  for(const b of S.bills||[]){if(!posted(b)||!pfIn(b.date))continue;const sup=(S.suppliers||[]).find(x=>x.id===b.supplierId)?.name||'';
    for(const l of b.lines||[]){
      // Bill lines on an expense account; material bought into stock is counted when it is sold (cost of sales).
      if(pfAccType(l.account)!=='expense')continue;
      const via=l.poLineId&&poLineSo.get(l.poLineId),so=(l.soLineId&&lineSo.get(l.soLineId))||via?.so||(b.soId&&orders.find(o=>o.id===b.soId));if(!so)continue;
      const sl=(l.soLineId&&soLine.get(l.soLineId))||via?.soLine;
      add(soRow(so),'bills',sl?pfBiz(sl):pfBiz(l),Number(l.net??(l.qty*l.price))||0,{type:pfT('Vendor bill','فاتورة مورد'),doc:'bill',docId:b.id,docNo:b.no,party:sup,desc:l.desc,date:b.date});
    }}
  for(const x of S.employeeExpenses||[]){
    if(x.status!=='posted'||!pfIn(x.date))continue;
    const so=x.soId&&orders.find(o=>o.id===x.soId),proj=x.projectName||'';
    if(!so&&!proj)continue;
    const r=so?soRow(so):row('proj:'+proj.toLowerCase(),{projectOnly:true,no:pfT('Project expenses','مصروفات المشروع'),project:proj,person:'',customerId:''});
    add(r,'other',['material','rental'].includes(x.business)?x.business:'unassigned',Number(x.amount)||0,{type:pfT('Employee expense','مصروف موظف'),doc:'hrexp',docId:x.id,docNo:x.reference||pfT('Expense claim','مطالبة مصروف'),party:typeof empName==='function'?empName(x.empId):'',desc:x.description,date:x.date});
  }
  const pick=(o,b)=>b==='both'?pf2(o.rental+o.material+o.unassigned):o[b];
  const rows=[...R.values()].map(r=>{const b=PF.biz,inv=pick(r.inv,b),bills=pick(r.bills,b),cogs=pick(r.cogs,b),other=pick(r.other,b),cost=pf2(bills+cogs+other);
    return {...r,i:inv,b:bills,c:cogs,o:other,cost,profit:pf2(inv-cost),margin:inv?(inv-cost)/inv*100:null,
      lines:{inv:r.invLines.filter(l=>b==='both'||l.biz===b),cost:r.costLines.filter(l=>b==='both'||l.biz===b)}};})
    .filter(r=>r.i||r.cost||r.lines.inv.length||r.lines.cost.length||
      (r.showEmpty&&(PF.biz==='both'||r.so.lines?.some(l=>pfBiz(l)===PF.biz))&&
       !r.invLines.some(l=>PF.biz==='both'||l.biz===PF.biz)))
    .filter(r=>(!PF.proj||(r.project||'').toLowerCase()===PF.proj.toLowerCase())&&(!PF.person||(r.person||'')===PF.person)&&(!PF.cust||r.customerId===PF.cust))
    .sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(b.no).localeCompare(String(a.no)));
  return {rows,all:[...R.values()]};
}
const pfSum=(rows,k)=>pf2(rows.reduce((n,r)=>n+(r[k]||0),0));
const pfMargin=(i,c)=>i?((i-c)/i*100).toFixed(1)+'%':'—';
function pfSplit(all){
  const f=b=>{const rows=all.filter(r=>(!PF.proj||(r.project||'').toLowerCase()===PF.proj.toLowerCase())&&(!PF.person||(r.person||'')===PF.person)&&(!PF.cust||r.customerId===PF.cust));
    const i=pf2(rows.reduce((n,r)=>n+r.inv[b],0)),c=pf2(rows.reduce((n,r)=>n+r.bills[b]+r.cogs[b]+r.other[b],0));return {i,c,p:pf2(i-c)};};
  const r=f('rental'),m=f('material'),u=f('unassigned');return {rental:r,material:m,unassigned:u,total:{i:pf2(r.i+m.i),c:pf2(r.c+m.c+u.c),p:pf2(r.p+m.p+u.p)}};
}
function pfOpenDoc(doc,id){
  if(doc==='hrexp'){go('hrexp','hr');if(typeof exUi!=='undefined'){exUi.open=id;render();}return;}
  go(doc,'accounting');avOpen(doc,id);
}
function pfSet(k,v){PF[k]=v;if(k!=='open')PF.open='';render();}
function pfGroups(rows){
  const key=PF.by==='project'?r=>r.project||pfT('No project','بلا مشروع'):r=>r.person||pfT('No sales person','بلا مندوب');
  const G=new Map();for(const r of rows){const k=key(r);if(!G.has(k))G.set(k,{name:k,rows:[]});G.get(k).rows.push(r);}
  return [...G.values()].map(g=>({...g,i:pfSum(g.rows,'i'),b:pfSum(g.rows,'b'),c:pfSum(g.rows,'c'),o:pfSum(g.rows,'o'),cost:pfSum(g.rows,'cost'),profit:pfSum(g.rows,'profit')})).sort((a,b)=>b.i-a.i);
}
function pfDetail(r){
  const link=l=>`<button type="button" class="reg-link" onclick="event.stopPropagation();pfOpenDoc('${l.doc}','${esc(l.docId)}')"><bdi>${esc(l.docNo)}</bdi></button>`;
  const biz=b=>b==='unassigned'?pfT('Unclassified','غير مصنف'):b==='material'?pfT('Material supply','توريد المواد'):pfT('Equipment rental','تأجير المعدات');
  return `<tr class="pf-detail"><td colspan="12"><div class="pf-detail-grid">
    <div><h4>${esc(pfT('Invoiced to customer','المفوتر للعميل'))}</h4>${r.lines.inv.length?`<table class="od-table"><thead><tr><th>${esc(pfT('Invoice','الفاتورة'))}</th><th>${esc(pfT('Date','التاريخ'))}</th><th>${esc(pfT('Business','النشاط'))}</th><th>${esc(pfT('Description','الوصف'))}</th><th class="n">${esc(pfT('Net amount','المبلغ الصافي'))}</th></tr></thead><tbody>${r.lines.inv.map(l=>`<tr><td>${link(l)}</td><td><bdi>${esc(l.date)}</bdi></td><td>${esc(biz(l.biz))}</td><td>${esc(l.desc||'')}</td><td class="n">${fmt(l.amount)}</td></tr>`).join('')}</tbody></table>`:`<p class="muted">${esc(pfT('Not invoiced yet.','لم يُفوتر بعد.'))}</p>`}</div>
    <div><h4>${esc(pfT('Costs of this order','تكاليف هذا الأمر'))}</h4>${r.lines.cost.length?`<table class="od-table"><thead><tr><th>${esc(pfT('Type','النوع'))}</th><th>${esc(pfT('Business','النشاط'))}</th><th>${esc(pfT('Document','المستند'))}</th><th>${esc(pfT('Vendor / paid to','المورد / المدفوع له'))}</th><th>${esc(pfT('Description','الوصف'))}</th><th class="n">${esc(pfT('Net amount','المبلغ الصافي'))}</th></tr></thead><tbody>${r.lines.cost.map(l=>`<tr><td>${esc(l.type)}</td><td>${esc(biz(l.biz))}</td><td>${link(l)}</td><td>${esc(l.party||'—')}</td><td>${esc(l.desc||'')}</td><td class="n">${fmt(l.amount)}</td></tr>`).join('')}</tbody></table>`:`<p class="muted">${esc(pfT('No costs yet.','لا توجد تكاليف بعد.'))}</p>`}</div></div>
    ${r.so?`<div class="actions"><button type="button" onclick="event.stopPropagation();go('so','sales');soOpen('${esc(r.so.id)}')">${esc(pfT('Open sales order','فتح أمر البيع'))}</button></div>`:''}</td></tr>`;
}
const pfNum=(n,cls='')=>`<td class="n ${cls}">${fmt(n)}</td>`;
function vProfitOrders(){
  const {rows,all}=pfCompute(),I=pfSum(rows,'i'),C=pfSum(rows,'cost'),P=pf2(I-C);
  const cname=id=>custById(id)?.name||'';
  const projects=[...new Set(all.map(r=>r.project).filter(Boolean))].sort(),people=[...new Set(all.map(r=>r.person).filter(Boolean))].sort();
  const custs=[...new Set(all.map(r=>r.customerId).filter(Boolean))].map(id=>[id,cname(id)]).sort((a,b)=>a[1].localeCompare(b[1]));
  const seg=(k,opts)=>`<div class="pf-seg" data-pf-${k}>${opts.map(([v,en,ar])=>`<button type="button" class="${PF[k]===v?'':'ghost'}" onclick="pfSet('${k}','${v}')">${esc(pfT(en,ar))}</button>`).join('')}</div>`;
  const sel=(k,label,list)=>`<label>${esc(label)}<select data-pf-filter="${k}" onchange="pfSet('${k}',this.value)"><option value="">${esc(pfT('All','الكل'))}</option>${list.map(([v,t])=>`<option value="${esc(v)}" ${PF[k]===v?'selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
  const sp=PF.biz==='both'?pfSplit(all):null;
  const split=sp?`<div class="card" data-st-tools><table class="od-table" data-pf-split><thead><tr><th></th><th class="n">${esc(pfT('Invoiced','المفوتر'))}</th><th class="n">${esc(pfT('Total cost','إجمالي التكلفة'))}</th><th class="n">${esc(pfT('Profit','الربح'))}</th><th class="n">${esc(pfT('Margin','الهامش'))}</th></tr></thead><tbody>
    ${[['rental','Equipment rental','تأجير المعدات'],['material','Material supply','توريد المواد'],...(sp.unassigned.c?[['unassigned','Unclassified expenses','مصروفات غير مصنفة']]:[]),['total','Total','الإجمالي']].map(([k,en,ar])=>`<tr${k==='total'?' class="pf-total"':''} data-pf-split-row="${k}"><td><b>${esc(pfT(en,ar))}</b></td>${pfNum(sp[k].i)}${pfNum(sp[k].c)}${pfNum(sp[k].p,sp[k].p<0?'bad':'')}<td class="n">${pfMargin(sp[k].i,sp[k].c)}</td></tr>`).join('')}</tbody></table></div>`:'';
  const head=`<th class="n">${esc(pfT('Invoiced','المفوتر'))}</th><th class="n">${esc(pfT('Vendor bills','فواتير الموردين'))}</th><th class="n">${esc(pfT('Cost of sales','تكلفة المبيعات'))}</th><th class="n">${esc(pfT('Other expenses','مصروفات أخرى'))}</th><th class="n">${esc(pfT('Total cost','إجمالي التكلفة'))}</th><th class="n">${esc(pfT('Profit','الربح'))}</th><th class="n">${esc(pfT('Margin','الهامش'))}</th>`;
  const nums=r=>`${pfNum(r.i)}${pfNum(r.b)}${pfNum(r.c)}${pfNum(r.o)}${pfNum(r.cost)}${pfNum(r.profit,r.profit<0?'bad':'')}<td class="n">${pfMargin(r.i,r.cost)}</td>`;
  const tag=r=>r.so&&!r.lines.inv.length&&!r.i&&!r.invLines.length?` <span class="pill open" data-pf-not-invoiced>${esc(pfT('Not invoiced yet','لم يُفوتر بعد'))}</span>`:'';
  let table;
  if(PF.by==='so'){
    table=`<table class="od-table pf-table" data-pf-table><thead><tr><th>${esc(pfT('Sales order','أمر البيع'))}</th><th>${esc(pfT('Project','المشروع'))}</th><th>${esc(pfT('Customer','العميل'))}</th><th>${esc(pfT('Sales person','المندوب'))}</th>${head}</tr></thead><tbody>
      ${rows.map(r=>`<tr class="pf-row" data-pf-row="${esc(r.key)}" tabindex="0" onclick="pfSet('open','${esc(r.key)}'===PF.open?'':'${esc(r.key)}')"><td><b>${esc(r.no)}</b>${r.direct?` <small class="muted">${esc(pfT('direct invoice','فاتورة مباشرة'))}</small>`:''}${tag(r)}</td><td>${esc(r.project||'—')}</td><td>${esc(cname(r.customerId)||'—')}</td><td>${esc(r.person||'—')}</td>${nums(r)}</tr>${PF.open===r.key?pfDetail(r):''}`).join('')||`<tr><td colspan="11" class="muted">${esc(pfT('Nothing to show for these filters.','لا شيء لعرضه بهذه الفلاتر.'))}</td></tr>`}
      <tr class="pf-total"><td colspan="4"><b>${esc(pfT('Total','الإجمالي'))}</b></td>${nums({i:I,b:pfSum(rows,'b'),c:pfSum(rows,'c'),o:pfSum(rows,'o'),cost:C,profit:P})}</tr></tbody></table>`;
  }else{
    const groups=pfGroups(rows);
    table=`<table class="od-table pf-table" data-pf-table><thead><tr><th>${esc(PF.by==='project'?pfT('Project','المشروع'):pfT('Sales person','المندوب'))}</th><th>${esc(pfT('Sales orders','أوامر البيع'))}</th><th>${esc(pfT('Customers','العملاء'))}</th>${head}</tr></thead><tbody>
      ${groups.map(g=>{const k='g:'+g.name,open=PF.open===k;return `<tr class="pf-row" data-pf-group="${esc(g.name)}" tabindex="0" onclick="pfSet('open','${esc(k)}'===PF.open?'':'${esc(k)}')"><td><b>${esc(g.name)}</b></td><td>${esc(g.rows.map(r=>r.no).join(', '))}</td><td>${esc([...new Set(g.rows.map(r=>cname(r.customerId)).filter(Boolean))].join(', ')||'—')}</td>${nums(g)}</tr>
        ${open?`<tr class="pf-detail"><td colspan="10"><table class="od-table"><tbody>${g.rows.map(r=>`<tr><td>${r.so?`<button type="button" class="reg-link" onclick="go('so','sales');soOpen('${esc(r.so.id)}')">${esc(r.no)}</button>`:esc(r.no)}${tag(r)}</td><td>${esc(cname(r.customerId)||'—')}</td>${nums(r)}</tr>`).join('')}</tbody></table></td></tr>`:''}`;}).join('')||`<tr><td colspan="10" class="muted">${esc(pfT('Nothing to show for these filters.','لا شيء لعرضه بهذه الفلاتر.'))}</td></tr>`}
      <tr class="pf-total"><td colspan="3"><b>${esc(pfT('Total','الإجمالي'))}</b></td>${nums({i:I,b:pfSum(rows,'b'),c:pfSum(rows,'c'),o:pfSum(rows,'o'),cost:C,profit:P})}</tr></tbody></table>`;
  }
  const kpi=(k,en,ar,v,cls='')=>`<div class="card pf-kpi ${cls}" data-pf-kpi="${k}"><small>${esc(pfT(en,ar))}</small><b>${v}</b></div>`;
  return `<div class="od-head"><h2>${esc(pfT('Profit by Order & Project','الربح حسب الأمر والمشروع'))}</h2><span style="flex:1"></span><button type="button" class="ghost" onclick="pfExcel()">Excel</button><button type="button" class="ghost" onclick="pfPrint()">${esc(pfT('Print','طباعة'))}</button></div>
    <p class="muted">${esc(pfT('All amounts are net of VAT. Posted documents only; credit notes reduce what was invoiced.','كل المبالغ قبل الضريبة. المستندات المرحّلة فقط؛ والإشعارات الدائنة تخصم من المفوتر.'))}</p>
    <div class="pf-kpis">${kpi('inv','Invoiced','المفوتر',fmt(I))}${kpi('cost','Total cost','إجمالي التكلفة',fmt(C))}${kpi('profit','Profit','الربح',fmt(P),P<0?'bad':'')}${kpi('margin','Margin','الهامش',pfMargin(I,C))}</div>
    <div class="card pf-controls">${seg('biz',[['rental','Equipment rental','تأجير المعدات'],['material','Material supply','توريد المواد'],['both','Both','الاثنان']])}${seg('by',[['so','Sales order','أمر البيع'],['project','Project','المشروع'],['person','Sales person','المندوب']])}
      <label><input type="checkbox" data-pf-direct ${PF.direct?'checked':''} onchange="pfSet('direct',this.checked)"> ${esc(pfT('Include direct invoices','تضمين الفواتير المباشرة'))}</label>
      <div class="grid pf-filters">${sel('proj',pfT('Project','المشروع'),projects.map(p=>[p,p]))}${sel('person',pfT('Sales person','المندوب'),people.map(p=>[p,p]))}${sel('cust',pfT('Customer','العميل'),custs)}
      <label>${esc(pfT('From','من'))}<input type="date" data-pf-from value="${esc(PF.from)}" onchange="pfSet('from',this.value)"></label><label>${esc(pfT('To','إلى'))}<input type="date" data-pf-to value="${esc(PF.to)}" onchange="pfSet('to',this.value)"></label></div></div>
    ${split}<div class="card pf-card" data-st-tools>${table}</div>`;
}
function pfExportRows(){
  const {rows}=pfCompute(),cname=id=>custById(id)?.name||'';
  return rows.map(r=>[r.no,r.project||'',cname(r.customerId),r.person||'',r.i,r.b,r.c,r.o,r.cost,r.profit,r.i?pf2((r.i-r.cost)/r.i*100):'']);
}
function pfExcel(){
  const H=['Sales order','Project','Customer','Sales person','Invoiced','Vendor bills','Cost of sales','Other expenses','Total cost','Profit','Margin %'];
  xlsDownload('Profit-by-order-'+today()+'.xlsx','Profit',H,pfExportRows(),[4,5,6,7,8,9,10]);
}
function pfPrint(){
  const rows=pfExportRows(),H=[pfT('Sales order','أمر البيع'),pfT('Project','المشروع'),pfT('Customer','العميل'),pfT('Sales person','المندوب'),pfT('Invoiced','المفوتر'),pfT('Vendor bills','فواتير الموردين'),pfT('Cost of sales','تكلفة المبيعات'),pfT('Other expenses','مصروفات أخرى'),pfT('Total cost','إجمالي التكلفة'),pfT('Profit','الربح'),pfT('Margin','الهامش')];
  const biz={rental:pfT('Equipment rental','تأجير المعدات'),material:pfT('Material supply','توريد المواد'),both:pfT('Equipment rental and material supply','تأجير المعدات وتوريد المواد')}[PF.biz];
  dxOpen(pfT('Profit by Order & Project','الربح حسب الأمر والمشروع'),`<h1>${esc(pfT('Profit by Order & Project','الربح حسب الأمر والمشروع'))}</h1><p>${esc(biz)}${PF.from||PF.to?' · '+esc((PF.from||'…')+' → '+(PF.to||'…')):''} · ${esc(pfT('net of VAT','قبل الضريبة'))}</p>
    <table class="grid"><thead><tr>${H.map((h,i)=>`<th${i>3?' class="r"':''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map((v,i)=>`<td${i>3?' class="r"':''}>${esc(i>3&&v!==''?(i===10?v+'%':fmt(v)):String(v||'—'))}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
}
if(typeof VIEWS!=='undefined')VIEWS.soprofit=vProfitOrders;
