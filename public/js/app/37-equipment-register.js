'use strict';
/* Equipment register and machine links (owner's rule, 22 Dec 2026). A product is a type of equipment; each sales-order
   rental line names the actual machine from the fleet. The register shows every machine with its owner (company fleet
   or the supplier it is sub-hired from), its customer and sales order, its supplier purchase order, timesheets,
   rental contracts, invoices and bills, so each machine's documents are in one place. The rules themselves are in
   equipment-links.js and are checked again on the server. */
const eqUi={open:'',q:''};
const eqT=(en,ar)=>ERPText.language==='ar'?ar:en;
const eqArr=k=>Array.isArray(S[k])?S[k]:[];
const eqUnit=id=>eqArr('fleet').find(u=>u.id===id);
const eqSupplierName=id=>eqArr('suppliers').find(x=>x.id===id)?.name||'';
const eqCustomerName=id=>eqArr('customers').find(x=>x.id===id)?.name||'';
const eqLabel=u=>u?[u.code,u.plate,eqT(u.category,ERPText.text(u.category))].filter(Boolean).join(' · '):'';
function eqOwnerText(u){
  if(!u)return '';
  const o=ERPEquipment.owner(S,u.id);
  if(o.kind==='company')return eqT('Company fleet','أسطول الشركة');
  return o.supplierId?eqT('Sub-hired · ','مستأجر من · ')+eqSupplierName(o.supplierId):eqT('Sub-hired · supplier set by the first PO','مستأجر · يُحدد المورد بأول أمر شراء');
}
// Problems a change would add; nothing is saved when there is one.
function eqTry(change,undo,what){
  const before=ERPEquipment.issues(S).map(x=>JSON.stringify(x));
  change();
  const left=[...before],fresh=ERPEquipment.issues(S).filter(x=>{const k=JSON.stringify(x),i=left.indexOf(k);if(i>=0){left.splice(i,1);return false;}return true;});
  if(fresh.length){undo();toast(fresh[0].detail,true);render();return false;}
  auditLog('equipment link',what.ref,what.detail);save();render();return true;
}
/* ---- sales-order rental line: pick the machine ---- */
function eqSoLineCell(s,l){
  const u=eqUnit(l.unitId),editable=erpModuleWrite('sales')&&ERPEquipment.live(s);
  if(!editable)return u?`<small class="eq-machine">🚜 ${esc(eqLabel(u))}</small>`:'';
  const busy=new Map(ERPEquipment.bookings(S).filter(b=>!(b.soId===s.id&&b.lineId===l.id)).map(b=>[b.unitId,b.soNo]));
  const opts=eqArr('fleet').filter(x=>x.active!==false||x.id===l.unitId).map(x=>`<option value="${esc(x.id)}" ${x.id===l.unitId?'selected':''}>${esc(eqLabel(x))}${busy.has(x.id)?' — '+esc(eqT('on ','على '))+esc(busy.get(x.id)):''}${x.ownership==='subhire'?' · '+esc(eqT('sub-hired','مستأجر')):''}</option>`).join('');
  return `<label class="eq-machine" onclick="event.stopPropagation()">🚜 ${esc(eqT('Machine','المعدة'))}<select aria-label="${esc(eqT('Machine','المعدة'))}" onchange="eqSetMachine('${esc(s.id)}','${esc(l.id)}',this.value)"><option value="">${esc(eqT('Choose the machine','اختر المعدة'))}</option>${opts}</select></label>`;
}
function eqSetMachine(soId,lineId,unitId){
  const s=eqArr('salesOrders').find(x=>x.id===soId),l=s?.lines?.find(x=>x.id===lineId);
  if(!l||!erpModuleWrite('sales'))return;
  const prev=l.unitId;
  eqTry(()=>{if(unitId)l.unitId=unitId;else delete l.unitId;},()=>{if(prev)l.unitId=prev;else delete l.unitId;},{ref:s.no||s.id,detail:(l.desc||'')+' → '+(eqUnit(unitId)?.code||'—')});
}
/* ---- supplier PO line: the machine comes from the sales-order line, or is named on the line ---- */
function eqPoLineCell(p,l){
  const soLine=eqArr('salesOrders').flatMap(s=>s.lines||[]).find(x=>x.id===l.soLineId);
  const id=l.unitId||soLine?.unitId,u=eqUnit(id);
  if(u||l.soLineId||!erpModuleWrite('purchase')||!ERPEquipment.live(p))return u?`<small class="eq-machine">🚜 ${esc(eqLabel(u))} · ${esc(eqOwnerText(u))}</small>`:'';
  const opts=eqArr('fleet').filter(x=>x.ownership==='subhire'&&x.active!==false&&(!x.supplierId||x.supplierId===p.supplierId)).map(x=>`<option value="${esc(x.id)}">${esc(eqLabel(x))}</option>`).join('');
  return opts?`<label class="eq-machine">🚜 ${esc(eqT('Machine','المعدة'))}<select aria-label="${esc(eqT('Machine','المعدة'))}" onchange="eqSetPoMachine('${esc(p.id)}','${esc(l.id)}',this.value)"><option value="">${esc(eqT('Not a machine line','ليس سطر معدة'))}</option>${opts}</select></label>`:'';
}
function eqSetPoMachine(poId,lineId,unitId){
  const p=eqArr('purchaseOrders').find(x=>x.id===poId),l=p?.lines?.find(x=>x.id===lineId);
  if(!l||!erpModuleWrite('purchase'))return;
  const prev=l.unitId;
  eqTry(()=>{if(unitId)l.unitId=unitId;else delete l.unitId;},()=>{if(prev)l.unitId=prev;else delete l.unitId;},{ref:p.no||p.id,detail:(l.desc||'')+' → '+(eqUnit(unitId)?.code||'—')});
}
/* ---- the register ---- */
// History and current occupancy are separate. Closed/cancelled orders remain visible in the record.
function eqHistory(){
  const index=new Map(eqArr('fleet').map(u=>[u.id,{so:[],po:[],cts:[],sts:[],contracts:[],invoices:[],bills:[]}]));
  const soLines=new Map(),poLines=new Map(),day=today(),add=(id,k,x)=>index.get(id)?.[k].push(x);
  for(const so of eqArr('salesOrders'))for(const l of so.lines||[])if(l.unitId){
    if(l.id)soLines.set(l.id,l.unitId);add(l.unitId,'so',{unitId:l.unitId,soId:so.id,soNo:so.no||so.id,lineId:l.id,customerId:so.customerId,status:so.status,live:ERPEquipment.live(so),...ERPEquipment.period(S,so)});
  }
  for(const p of eqArr('purchaseOrders'))for(const l of p.lines||[]){
    const id=l.unitId||soLines.get(l.soLineId);if(!id)continue;
    if(l.id)poLines.set(l.id,id);add(id,'po',{unitId:id,poId:p.id,poNo:p.no||p.id,lineId:l.id,supplierId:p.supplierId,date:p.date||'',status:p.status,live:ERPEquipment.live(p)});
  }
  for(const c of eqArr('contracts'))for(const u of c.units||[])if(u.unitId){
    const to=[c.endDate,u.offHireDate].filter(Boolean).sort()[0]||'';
    add(u.unitId,'contracts',{unitId:u.unitId,contractId:c.id,customerId:c.customerId,soId:c.soId||'',from:c.startDate||'',to,status:c.status,live:c.status==='active'});
  }
  const attach=(key,field,lineKey,links)=>{for(const doc of eqArr(key)){
    const ids=new Set((doc[field]||[]).map(l=>l.unitId||(l[lineKey]?links.get(l[lineKey]):'')).filter(Boolean));
    for(const id of ids)add(id,key==='customerTimesheets'?'cts':key==='supplierTimesheets'?'sts':key,doc);
  }};
  attach('customerTimesheets','rows','soLineId',soLines);
  attach('supplierTimesheets','poAllocations','poLineId',poLines);
  attach('invoices','lines','soLineId',soLines);
  attach('bills','lines','poLineId',poLines);
  for(const d of index.values()){
    // A contract generated for a sales order is the same booking. Its actual return date
    // determines availability; an independent closed sales order never reserves a machine.
    const actual=d.so.filter(x=>x.live).map(x=>{
      const c=d.contracts.find(c=>c.soId===x.soId);
      return c?{...x,from:c.from||x.from,to:c.to||x.to,live:c.live}:x;
    }).concat(d.contracts.filter(c=>!d.so.some(x=>x.live&&x.soId===c.soId)));
    const live=actual.filter(x=>x.live);
    d.now=live.find(x=>(!x.from||x.from<=day)&&(!x.to||day<=x.to));
    d.next=live.filter(x=>x.from>day&&(!x.to||x.to>=x.from)).sort((a,b)=>a.from.localeCompare(b.from))[0];
  }
  return index;
}
function eqDocs(u){return eqHistory().get(u.id);}
function eqState(u,d){
  if(u.active===false||u.status==='retired')return 'inactive';
  if(d.now)return 'hire';
  if(d.next)return 'booked';
  if(serviceDue(u))return 'service';
  return 'available';
}
function eqStatus(u,d){
  return {inactive:['Inactive','غير نشطة','grey'],hire:['On hire','مؤجرة','warn'],booked:['Booked','محجوزة','blue'],service:['Service due','تحتاج صيانة','bad'],available:['Available','متاحة','ok']}[eqState(u,d)];
}
const EQ_PAGE=25;
function eqPage(n){eqUi.page=n;render();}
function eqRefresh(typing){eqUi.page=0;typing?soListRefresh():render();}
let eqExportRows=null;
function eqMaintenance(u,d){return serviceDue(u)&&eqState(u,d)!=='service'&&eqState(u,d)!=='inactive'?'<small class="eq-service-note">'+esc(eqT('Service due','تحتاج صيانة'))+'</small>':'';}
const eqPeriod=x=>x?`${x.from||'…'} → ${x.to||eqT('open','مفتوحة')}`:'—';
function eqList(){
    const all=eqArr('fleet').slice().sort((a,b)=>String(a.code).localeCompare(String(b.code))),docs=eqHistory();
  const cur=u=>docs.get(u.id).now||docs.get(u.id).next;
  const spec=lsSpec(all,[['code','Machine','المعدة',u=>u.code],['plate','Plate','اللوحة',u=>u.plate],['cat','Category','الفئة',u=>ERPText.text(u.category||'')],['owner','Owner','المالك',u=>eqOwnerText(u)],['cust','Customer','العميل',u=>cur(u)?eqCustomerName(cur(u).customerId):''],['status','Status','الحالة',u=>lsPlain(soPill(eqStatus(u,docs.get(u.id))))]].map(([id,en,ar,get])=>({id,label:eqT(en,ar),get,...(id==='status'?{values:true}:{})})));
  const f=lsState('equip').f,rows=all.filter(u=>lsMatch(f,spec,u)),grouped=lsActiveGroups(f,spec).length>0;
  const pageCount=Math.max(1,Math.ceil(rows.length/EQ_PAGE));eqUi.page=Math.min(pageCount-1,Math.max(0,eqUi.page||0));
  const displayed=grouped?rows:rows.slice(eqUi.page*EQ_PAGE,(eqUi.page+1)*EQ_PAGE);
  const line=u=>{const d=docs.get(u.id),cur=d.now||d.next,soNo=canView('so')?cur?.soNo||'':'',customer=cur?eqCustomerName(cur.customerId):'';
    return `<tr class="so-row" tabindex="0" data-unit="${esc(u.id)}" onclick="eqUi.open='${esc(u.id)}';render()" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();eqUi.open='${esc(u.id)}';render()}">
      <td><b>${esc(u.code)}</b></td><td>${esc(u.plate||'—')}</td><td>${esc(ERPText.text(u.category||''))}</td><td>${esc(eqOwnerText(u))}</td>
      <td>${esc(customer||'—')}</td><td>${esc(soNo||(canView('contracts')?cur?.contractId||'—':'—'))}</td><td>${esc(eqPeriod(cur))}</td><td>${esc((canView('po')?d.po.filter(x=>x.live).map(x=>x.poNo).join(', '):'')||'—')}</td>
      <td class="n">${(canView('cts')?d.cts.length:0)+(canView('sts')?d.sts.length:0)}</td><td>${soPill(eqStatus(u,d))}${eqMaintenance(u,d)}</td></tr>`;};
  eqExportRows=()=>rows.map(line).join('');
  const body=(grouped?lsTree('equip',spec,rows).map(x=>x.head!==undefined?lsHeadRow('equip',x,10):line(x.record)).join(''):displayed.map(line).join(''))
    ||`<tr><td colspan="10" class="muted">${esc((all.length?eqT('No machines match this search.','لا توجد معدات مطابقة للبحث.'):eqT('No machines in the fleet yet.','لا توجد معدات في الأسطول بعد.')))}</td></tr>`;
  return `<div class="od-head eq-heading"><h2>${esc(eqT('Equipment register','سجل المعدات'))}</h2></div>
    <div class="eq-list-tools">${lsBar('equip',spec,all,eqRefresh,eqT('Search machine, plate, category or owner','ابحث بالمعدة أو اللوحة أو الفئة أو المالك'))}
    <div class="eq-pagination"><span data-eq-range>${grouped?rows.length:rows.length?((eqUi.page*EQ_PAGE+1)+'–'+Math.min(rows.length,(eqUi.page+1)*EQ_PAGE)):0} ${esc(eqT('of','من'))} ${rows.length} ${esc(eqT('matching machines','معدات مطابقة'))}</span>
    ${grouped?'':`<button type="button" class="ghost" data-eq-prev onclick="eqPage(${eqUi.page-1})" ${eqUi.page?'':'disabled'} aria-label="${esc(eqT('Previous','السابق'))}">‹</button><button type="button" class="ghost" data-eq-next onclick="eqPage(${eqUi.page+1})" ${eqUi.page<pageCount-1?'':'disabled'} aria-label="${esc(eqT('Next','التالي'))}">›</button>`}</div></div>
    <p class="muted">${esc(eqT('Each machine has one customer at a time and, if sub-hired, one supplier. Pick the machine on each sales-order rental line.','لكل معدة عميل واحد في الوقت نفسه، ومورد واحد إن كانت مستأجرة. اختر المعدة في كل سطر تأجير بأمر البيع.'))}</p>
    <table class="od-table eq-table"><thead><tr><th>${esc(eqT('Machine','المعدة'))}</th><th>${esc(eqT('Plate','اللوحة'))}</th><th>${esc(eqT('Category','الفئة'))}</th><th>${esc(eqT('Owner','المالك'))}</th><th>${esc(eqT('Customer','العميل'))}</th><th>${esc(eqT('Sales order / contract','أمر البيع / العقد'))}</th><th>${esc(eqT('Rental period','فترة التأجير'))}</th><th>${esc(eqT('Supplier PO','أمر شراء المورد'))}</th><th class="n">${esc(eqT('Timesheets','الساعات'))}</th><th>${esc(eqT('Status','الحالة'))}</th></tr></thead><tbody>${body}</tbody></table>`;
}
function eqCard(u){
  const d=eqDocs(u),sec=(en,ar,items)=>`<section class="so-rel"><h4>${esc(eqT(en,ar))} <span class="so-n">${items.length}</span></h4>${items.length?`<table class="od-table"><tbody>${items.join('')}</tbody></table>`:`<p class="muted">${esc(eqT('No linked documents','لا توجد مستندات مرتبطة'))}</p>`}</section>`;
  const link=(label,js,target="")=>`<button data-target="${esc(target)}" type="button" class="reg-link" onclick="${js}">${esc(label)}</button>`;
  return `<div class="od-head od-crumb"><button type="button" class="ghost" onclick="eqUi.open='';render()">${esc(eqT('Equipment register','سجل المعدات'))}</button><span>/</span><b>${esc(eqLabel(u))}</b></div>
  <div class="card od-form eq-record"><div class="od-title"><h1>${esc(u.code)}</h1><div>${soPill(eqStatus(u,d))}${eqMaintenance(u,d)}</div></div>
    <div class="od-grid">${[['Plate','اللوحة',u.plate||'—'],['Category','الفئة',ERPText.text(u.category||'')],['Owner','المالك',eqOwnerText(u)],...(rentalSeesVendorPrice()&&rentalVendorRate(u)?[['Vendor price','سعر المورد',rentalRateText(rentalVendorRate(u))]]:[]),['Customer now','العميل الحالي',d.now?eqCustomerName(d.now.customerId)||'—':'—'],['Rental period','فترة التأجير',eqPeriod(d.now||d.next)],['Make / model','الصنع / الطراز',[u.make,u.model,u.capacity].filter(Boolean).join(' ')||'—']].map(([en,ar,v])=>`<div><label>${esc(eqT(en,ar))}</label><b>${esc(v)}</b></div>`).join('')}</div>
    ${canView('so')?sec('Sales orders','أوامر البيع',d.so.map(b=>`<tr><td>${link(b.soNo,`go('so','sales');soOpen('${esc(b.soId)}')`)}</td><td>${esc(eqCustomerName(b.customerId))}</td><td>${esc(eqPeriod(b))}</td><td>${esc(ERPText.text(b.status||''))}</td></tr>`)):''}
    ${canView('po')?sec('Supplier purchase orders','أوامر شراء الموردين',d.po.map(x=>`<tr><td>${link(x.poNo,`go('po','purchase');poOpen('${esc(x.poId)}')`)}</td><td>${esc(eqSupplierName(x.supplierId))}</td><td>${esc(x.date)}</td><td>${esc(ERPText.text(x.status||''))}</td></tr>`)):''}
    ${canView('cts')?sec('Customer timesheets','ساعات العميل',d.cts.map(t=>`<tr><td>${link(t.no||t.id,`go('cts','sales');avOpen('cts',this.dataset.target)`,t.id)}</td><td>${esc([t.startDate,t.endDate].filter(Boolean).join(' → '))}</td><td>${esc(t.status||'')}</td></tr>`)):''}
    ${canView('sts')?sec('Supplier timesheets','ساعات المورد',d.sts.map(t=>`<tr><td>${link(t.no||t.id,`go('sts','timesheet');avOpen('sts',this.dataset.target)`,t.id)}</td><td>${esc([t.startDate,t.endDate].filter(Boolean).join(' → '))}</td><td>${esc(t.status||'')}</td></tr>`)):''}
    ${canView('contracts')?sec('Rental contracts','عقود التأجير',d.contracts.map(c=>`<tr><td>${link(c.contractId,`go('contracts','rental');avOpen('contracts',this.dataset.target)`,c.contractId)}</td><td>${esc(eqCustomerName(c.customerId))}</td><td>${esc(eqPeriod(c))}</td><td>${esc(ERPText.text(c.status||''))}</td></tr>`)):''}
    ${canView('inv')?sec('Customer invoices','فواتير العملاء',d.invoices.map(i=>`<tr><td>${link(i.no,`regOpen('inv','${esc(i.id)}')`)}</td><td>${esc(i.date||'')}</td><td class="n">${fmt(i.total)}</td></tr>`)):''}
    ${canView('bill')?sec('Vendor bills','فواتير الموردين',d.bills.map(b=>`<tr><td>${link(b.no,`regOpen('bill','${esc(b.id)}')`)}</td><td>${esc(b.date||'')}</td><td class="n">${fmt(b.total)}</td></tr>`)):''}
  </div>`;
}
function vEquipmentRegister(){const u=eqUi.open&&eqUnit(eqUi.open);if(!u)eqUi.open='';if(!u)return eqList();
 const html=eqCard(u),start=html.indexOf('<div class="card od-form eq-record">');
 const fleet=canView('fleet')?'<button class="ghost" data-unit="'+esc(u.id)+'" onclick="recordJump(&quot;fleet&quot;,this.dataset.unit)">'+esc(eqT('Fleet & rate cards','الأسطول والأسعار'))+'</button>':'';
 return html.slice(0,start).replace(/<\/div>\s*$/,fleet+'</div>')+'<div class="od-sheet">'+html.slice(start)+actPanel('fleet',u.id)+'</div>';}
if(typeof VIEWS!=='undefined')VIEWS.equip=vEquipmentRegister;
if(typeof APPS!=='undefined'&&APPS.rental&&!APPS.rental.items.some(i=>i[0]==='equip'))APPS.rental.items.splice(1,0,['equip','Equipment register']);
if(typeof go==='function'){const eqGoBase=go;go=function(v,w){if(v!=='equip'||view!=='equip')eqUi.open='';return eqGoBase(v,w);};}
// A rental contract in the equipment-rental module cannot take a machine that a sales order has for the same period.
if(typeof addContractUnit==='function'){
  const eqContractBase=addContractUnit;
  addContractUnit=function(ctId,d,...rest){
    const c=eqArr('contracts').find(x=>x.id===ctId),unitId=d?.unitId;
    if(c&&unitId){const k={from:c.startDate||'',to:c.endDate||''},hit=ERPEquipment.bookings(S).find(b=>b.unitId===unitId&&ERPEquipment.overlap(b,k));
      if(hit)throw Error(eqT('This machine is on sales order ','هذه المعدة على أمر البيع ')+hit.soNo+eqT(' in an overlapping period.',' في فترة متداخلة.'));}
    return eqContractBase.call(this,ctId,d,...rest);
  };
}
// A supplier PO made from a sales order is checked before it is saved: company machines and other suppliers' machines are refused.
if(typeof g1MakePO==='function'){
  const eqMakePoBase=g1MakePO;
  g1MakePO=function(...args){
    const before=ERPEquipment.issues(S).map(x=>JSON.stringify(x)),po=eqMakePoBase.apply(this,args);
    const fresh=ERPEquipment.issues(S).filter(x=>{const k=JSON.stringify(x),i=before.indexOf(k);if(i>=0){before.splice(i,1);return false;}return true;});
    if(fresh.length)throw Error(fresh[0].detail);
    return po;
  };
}
