/* Equipment rental flow (owner's decisions, 24 Dec 2026).
   - A quotation line names the machine (code and plate) and its monthly rate. The hourly rate is fixed from it:
     monthly rate ÷ 260 (10 hours × 26 days, as in the standard quotation terms). The machine and the monthly rate
     travel with the line to the customer PO and the sales order.
   - When a sales order with a machine is confirmed, its rental contract is created automatically from the data already
     entered: customer, customer PO, sales order, rental period (the customer PO validity), site, machine, plate,
     supplier (from the machine or its supplier PO) and rates. Nothing is typed twice.
   - Rental is billed only through customer timesheets: the customer's signed timesheet is received and attached, the
     month's total hours are entered, and the invoice is hours × hourly rate. The hourly billing screen is gone.
   - Equipment lives in the equipment screens; inventory products are materials. */
const RENTAL_MONTH_HOURS=260;
// Four decimals, so a full month of 260 hours comes back to the monthly rate (owner, 24 Dec 2026): 30,000 ÷ 260 = 115.3846.
const rentalHourRate=month=>r4((Number(month)||0)/RENTAL_MONTH_HOURS);
const rentalT=(en,ar)=>ERPText.language==='ar'?ar:en;
const rentalMachineLabel=u=>[u.code,u.plate,u.category].filter(Boolean).join(' · ');

/* ---- quotation line: machine and monthly rate ---- */
function rentalMachineField(){
  const units=(S.fleet||[]).filter(u=>u.active!==false&&u.status!=='retired');
  const f=(cls,label,control)=>`<label class="line-field ${cls}"><span>${esc(label)}</span>${control}</label>`;
  return [
    f('lf-machine',rentalT('Machine (code · plate)','المعدة (الرمز · اللوحة)'),`<select class="lmc" onchange="rentalPickMachine(this)"><option value="">${esc(rentalT('Not equipment','ليست معدة'))}</option>${units.map(u=>`<option value="${esc(u.id)}">${esc(rentalMachineLabel(u))}</option>`).join('')}</select>`),
    f('lf-month',rentalT('Monthly rate (SAR)','السعر الشهري (ر.س)'),`<input class="lmr" type="number" min="0" step="0.01" placeholder="0.00" oninput="rentalMonthRate(this)" title="${esc(rentalT('Hourly rate = monthly rate ÷ 260','سعر الساعة = السعر الشهري ÷ 260'))}">`)];
}
function rentalPickMachine(sel){
  const row=sel.closest('.row'),u=(S.fleet||[]).find(x=>x.id===sel.value);if(!row||!u)return;
  const set=(c,v)=>{const el=row.querySelector(c);if(el)el.value=v;};
  set('.ld',[u.category,[u.make,u.model].filter(Boolean).join(' ')].filter(Boolean).join(' ')+' · '+[u.code,u.plate].filter(Boolean).join(' · '));
  set('.la',u.account||(typeof CAT_ACCOUNT!=='undefined'?CAT_ACCOUNT[u.category]:'')||'');set('.lc','S');set('.li','');
  set('.lu',typeof commercialUnitLabel==='function'?commercialUnitLabel('HR'):'HR');
  const month=Number(u.monthRate)||0;if(month>0){set('.lmr',month);rentalMonthRate(row.querySelector('.lmr'));}
}
function rentalMonthRate(inp){
  const row=inp.closest('.row'),m=Number(inp.value)||0;if(!row||!(m>0))return;
  const set=(c,v)=>{const el=row.querySelector(c);if(el)el.value=v;};
  set('.lp',rentalHourRate(m));set('.lu',typeof commercialUnitLabel==='function'?commercialUnitLabel('HR'):'HR');
  const q=row.querySelector('.lq');if(q&&(!Number(q.value)||Number(q.value)===1))q.value=RENTAL_MONTH_HOURS;
}
function rentalFillMachine(row,l){
  const m=row.querySelector('.lmc'),r=row.querySelector('.lmr');
  if(m&&l.unitId){if(!m.querySelector(`option[value="${CSS.escape(l.unitId)}"]`)){const u=(S.fleet||[]).find(x=>x.id===l.unitId);m.insertAdjacentHTML('beforeend',`<option value="${esc(l.unitId)}">${esc(u?rentalMachineLabel(u):l.unitId)}</option>`);}m.value=l.unitId;}
  if(r&&l.monthRate)r.value=l.monthRate;
}

/* ---- the contract follows the confirmed sales order ---- */
const rentalLive=d=>!!d&&!['cancelled','closed','rejected','void'].includes(String(d.status||''));
const rentalAux=l=>/^MOB \/ DEMOB|^Transportation charges/.test(l?.desc||'');
function rentalContractFor(so){return (S.contracts||[]).find(c=>c.soId===so.id);}
// A contract is only made or changed when the machine is free for the order's period: a machine also on another
// live order or contract in an overlapping period (old data) is left for the user to resolve, so the server never
// receives a change it refuses (27 Dec 2026: such a change blocked every later save of users with rental rights).
function rentalMachineFree(so,unitId,period){
  const p={from:period.from||so.date||'',to:period.to||''};
  const ov=(a,b)=>typeof ERPEquipment!=='undefined'?ERPEquipment.overlap(a,b):true;
  if((S.contracts||[]).some(c=>c.status==='active'&&c.soId!==so.id&&(c.units||[]).some(u=>u.unitId===unitId&&!(u.offHireDate&&u.offHireDate<p.from))&&ov(p,{from:c.startDate||'',to:c.endDate||''})))return false;
  if(typeof ERPEquipment!=='undefined'&&ERPEquipment.bookings(S).some(b=>b.unitId===unitId&&b.soId!==so.id&&ov(p,b)))return false;
  return true;
}
function rentalSyncContracts(only){
  if(!Array.isArray(S.contracts)||!Array.isArray(S.salesOrders))return 0;
  let changed=0;
  for(const so of S.salesOrders){
    if(only&&!only.has(so.id))continue;
    const machines=(so.lines||[]).filter(l=>l.unitId&&!rentalAux(l));
    const ct=rentalContractFor(so);
    if(!machines.length||!rentalLive(so)||!wfConfirmed(so)){
      // A cancelled order closes its contract; one not yet confirmed has none to keep.
      if(ct&&ct.status==='active'&&(!rentalLive(so)||!machines.length)){ct.status='closed';ct.closedOn=today();changed++;}
      continue;
    }
    const cpo=(S.customerPos||[]).find(c=>c.id===so.cpoId),period=ERPEquipment.period(S,so);
    if(machines.some(l=>!rentalMachineFree(so,l.unitId,period))){if(!ct)console.warn('rental contract not created: a machine of '+so.no+' is booked elsewhere');continue;}
    const head={customerId:so.customerId,site:so.site||cpo?.site||'',po:cpo?.custPoNo||so.cpoNo||'',cpoId:so.cpoId||'',soId:so.id,soNo:so.no,
      startDate:period.from||so.date,endDate:period.to||'',auto:true};
    let c=ct;
    if(!c){c={id:nextNo('CT'),...head,retPct:0,status:'active',units:[]};S.contracts.push(c);changed++;auditLog('rental contract',c.id,'Created from '+so.no);}
    else{for(const [k,v] of Object.entries(head))if(c[k]!==v){c[k]=v;changed++;}if(c.status!=='active'){c.status='active';delete c.closedOn;changed++;}}
    const keep=new Set();
    for(const l of machines){
      keep.add(l.unitId);
      const owner=ERPEquipment.owner(S,l.unitId),want={unitId:l.unitId,soLineId:l.id,basis:'hour',rate:Number(l.price)||0,monthRate:Number(l.monthRate)||0,supplierId:owner?.supplierId||''};
      const cu=c.units.find(x=>x.unitId===l.unitId);
      if(!cu){c.units.push({...want,opRate:0,standbyRate:0,fuelRate:0,mobFee:0,demobFee:0,extraRef:'',overtimeRate:0,breakdownRate:0,mobBilled:true});changed++;}
      else for(const [k,v] of Object.entries(want))if(cu[k]!==v){cu[k]=v;changed++;}
    }
    const before=c.units.length;c.units=c.units.filter(cu=>!cu.soLineId||keep.has(cu.unitId)||cu.offHireDate);if(c.units.length!==before)changed++;
  }
  return changed;
}
// Every change (an atomic change or a save) brings the contracts in line with the sales orders, inside the same
// commit. Contracts belong to Equipment rental, so only a user who may edit them does this; the contracts screen does
// it for anyone else who can.
// Only the sales orders changed since the last look are brought in line, so an unrelated save (a supplier, a
// timesheet) never carries contract changes with it.
let rentalSeen=null;
const rentalSnap=()=>new Map((S.salesOrders||[]).map(so=>[so.id,JSON.stringify([so.status,so.date,so.customerId,so.cpoId,so.site,(so.lines||[]).map(l=>[l.id,l.unitId,l.price,l.monthRate,l.desc])])]));
function rentalChanged(){
  const now=rentalSnap();
  if(!rentalSeen){rentalSeen=now;return null;}
  const ids=new Set();for(const [id,v] of now)if(rentalSeen.get(id)!==v)ids.add(id);
  for(const id of rentalSeen.keys())if(!now.has(id))ids.add(id);
  rentalSeen=now;return ids;
}
// The first screen after the data loads sets the starting point.
if(typeof render==='function'){const rentalRenderBase=render;render=function(){if(!rentalSeen&&Array.isArray(S?.salesOrders))rentalChanged();return rentalRenderBase.apply(this,arguments);};}
const rentalSyncSafe=()=>{const ids=rentalChanged();if(!ids||!ids.size||!erpModuleWrite('rental'))return;try{rentalSyncContracts(ids);}catch(e){console.warn('rental contracts',e);}};
if(typeof atomicFn==='function'){const rentalAtomicBase=atomicFn;atomicFn=function(fn){
  return rentalAtomicBase(function(...args){if(typeof txDepth!=='undefined'&&txDepth===1&&!rentalSeen)rentalChanged();const out=fn.apply(this,args);if(typeof txDepth!=='undefined'&&txDepth===1)rentalSyncSafe();return out;});};}
if(typeof save==='function'){const rentalSaveBase=save;save=function(){
  if(typeof txDepth==='undefined'||txDepth===0)rentalSyncSafe();
  return rentalSaveBase.apply(this,arguments);};}

/* ---- contracts screen: data from the order, billing through customer timesheets ---- */
if(typeof rentalActions==='function'){const rentalActionsBase=rentalActions;rentalActions=function(){
  return rentalActionsBase.apply(this,arguments).replace(/<button[^>]*go\('hbill'[^>]*>[\s\S]*?<\/button>/g,'');};}
function openContractBilling(id){
  const c=(S.contracts||[]).find(x=>x.id===id);
  if(c?.soId&&canView('cts')&&typeof wfTimesheetOpen==='function'){wfTimesheetOpen(c.soId);return;}
  if(canView('contracts')){go('contracts','rental');}
}
if(VIEWS.contracts){const rentalContractsBase=VIEWS.contracts;VIEWS.contracts=function(){
  if(erpModuleWrite('rental')&&rentalSyncContracts())save();
  return rentalContractsBase.apply(this,arguments).replace(/>(Billing|الفوترة)<\/button>/g,'>'+esc(rentalT('Customer timesheet','تايم شيت العميل'))+'</button>');};}
// The hourly billing screen is replaced: an old link lands on a short explanation.
VIEWS.hbill=function(){
  const open=(S.contracts||[]).filter(c=>c.status==='active');
  return `<h2>${esc(rentalT('Rental billing','فوترة التأجير'))}</h2><div class="card"><p>${esc(rentalT('Rental is billed from customer timesheets: attach the timesheet the customer signed, enter the total hours for the period, and invoice it from the sales order. Hours are billed at the hourly rate (monthly rate ÷ 260).','تُفوتر الإيجارات من تايم شيت العميل: أرفق التايم شيت الذي وقّعه العميل، وأدخل إجمالي الساعات للفترة، ثم أصدر الفاتورة من أمر البيع. تُحسب الساعات بسعر الساعة (السعر الشهري ÷ 260).'))}</p>
    ${open.length?`<table class="data"><tr><th>${esc(rentalT('Contract','العقد'))}</th><th>${esc(rentalT('Customer','العميل'))}</th><th>${esc(rentalT('Sales order','أمر البيع'))}</th><th></th></tr>${open.map(c=>`<tr><td>${esc(c.id)}</td><td>${esc(custById(c.customerId)?.name||'')}</td><td>${esc(c.soNo||'—')}</td><td>${c.soId&&canView('cts')?`<button class="ghost" data-contract="${esc(c.id)}" onclick="openContractBilling(this.dataset.contract)">${esc(rentalT('Customer timesheet','تايم شيت العميل'))}</button>`:''}</td></tr>`).join('')}</table>`:''}
    ${canView('cts')?`<div class="actions"><button onclick="go('cts','sales')">${esc(rentalT('Customer timesheets','تايم شيت العملاء'))}</button></div>`:''}</div>`;
};

/* ---- the contract record: its order, machine, plate, supplier and rates ---- */
if(typeof recordTabs==='function'){const rentalTabsBase=recordTabs;recordTabs=function(k,r){
  const tabs=rentalTabsBase.apply(this,arguments);
  if(k!=='contracts'||!r)return tabs;
  const rows=(r.units||[]).map(cu=>{const u=(S.fleet||[]).find(x=>x.id===cu.unitId)||{},sup=(S.suppliers||[]).find(x=>x.id===cu.supplierId);
    return `<tr><td><b>${esc(u.code||cu.unitId)}</b><small style="display:block">${esc([u.category,[u.make,u.model].filter(Boolean).join(' ')].filter(Boolean).join(' · '))}</small></td><td><bdi>${esc(u.plate||'—')}</bdi></td><td>${esc(sup?.name||(u.ownership==='subhire'?'—':rentalT('Company fleet','أسطول الشركة')))}</td><td class="n">${cu.monthRate?fmt(cu.monthRate):'—'}</td><td class="n">${fmt(cu.rate)}</td></tr>`;}).join('');
  const so=r.soId&&(S.salesOrders||[]).find(s=>s.id===r.soId),cts=so?(S.customerTimesheets||[]).filter(t=>t.soId===so.id):[];
  tabs.unshift(['machines','Machines and rates','المعدات والأسعار',()=>`<table class="od-table"><thead><tr><th>${esc(rentalT('Machine','المعدة'))}</th><th>${esc(rentalT('Plate','اللوحة'))}</th><th>${esc(rentalT('Supplier','المورد'))}</th><th class="n">${esc(rentalT('Monthly rate','السعر الشهري'))}</th><th class="n">${esc(rentalT('Hourly rate (÷ 260)','سعر الساعة (÷ 260)'))}</th></tr></thead><tbody>${rows}</tbody></table>
    ${so?`<p class="muted">${esc(rentalT('Created from sales order','أُنشئ من أمر البيع'))} <b>${esc(so.no)}</b>${r.po?' · '+esc(rentalT('Customer PO','أمر شراء العميل'))+' <b>'+esc(r.po)+'</b>':''}</p>`:''}`]);
  if(so)tabs.push(['timesheets','Customer timesheets','تايم شيت العميل',()=>cts.length?`<table class="od-table"><thead><tr><th>${esc(rentalT('Timesheet','التايم شيت'))}</th><th>${esc(rentalT('Period','الفترة'))}</th><th class="n">${esc(rentalT('Hours','الساعات'))}</th><th>${esc(rentalT('Status','الحالة'))}</th></tr></thead><tbody>${cts.map(t=>`<tr><td>${esc(t.no)}</td><td><bdi>${esc(t.startDate)} → ${esc(t.endDate)}</bdi></td><td class="n">${fmt((t.rows||[]).reduce((n,x)=>n+(Number(x.qty)||0),0))}</td><td>${esc(ERPText.text(t.status))}</td></tr>`).join('')}</tbody></table>`:`<p class="muted">${esc(rentalT('No customer timesheets yet.','لا يوجد تايم شيت للعميل بعد.'))}</p>`]);
  return tabs;};}

/* ---- equipment out of the material lists ---- */
// Products lists materials; equipment types (products of type equipment rental) are listed under Equipment rental.
// The route decides which, so the old type filter is gone. Document line pickers keep both: services are stored as
// the equipment type too, and equipment lines name the machine from the fleet.
if(typeof prCfg!=='undefined'&&VIEWS.items){
  Object.defineProperty(prCfg,'title',{configurable:true,get(){return view==='eqtypes'?['Equipment types','أنواع المعدات']:ui.app==='sales'?['Products & Services','المنتجات والخدمات']:['Products','المنتجات'];}});
  prCfg.filters=()=>'';
  const rentalItemsBase=VIEWS.items;
  // Sales shows Products & Services (both types); Inventory shows the materials that enter the store.
  VIEWS.items=function(){avState('items').ptype=view==='eqtypes'?'rental':ui.app==='sales'?'':'material';return rentalItemsBase.apply(this,arguments);};
  VIEWS.eqtypes=function(){return VIEWS.items.apply(this,arguments);};
}

/* ---- materials: a direct purchase bill puts them into stock (owner, 24 Dec 2026) ---- */
// Materials have no supplier link and no timesheet: they are bought on a direct purchase bill and go into the store.
// When stock is tracked, posting a direct bill receives its material lines into the default warehouse in the same step.
// Items tracked by lot or serial still need their lot or serial numbers, so they stay under Receive against bills.
function rentalReceiveDirectBill(bill){
  if(!bill||typeof receiveBill!=='function'||typeof g1NonStock!=='function'||g1NonStock())return null;
  const wh=invCfg().defaultWh;if(!whById(wh))return null;
  const lines=(bill.lines||[]).map((l,idx)=>{const it=itemById(l.itemId);if(!it||it.type!=='material'||it.trackSerial||it.trackLot)return null;
    const left=q4(q4(l.qty*uomFactor(it,l.unit))-q4(l.recvBase||0));return left>0.00001?{idx,qty:left}:null;}).filter(Boolean);
  if(!lines.length)return null;
  return receiveBill(bill.id,{whId:wh,date:bill.date,lines});
}
if(typeof createBill==='function'){const rentalBillBase=createBill;createBill=function(d){
  const bill=rentalBillBase.apply(this,arguments);
  if(d&&d.direct&&bill){try{rentalReceiveDirectBill(bill);}catch(e){console.warn('direct bill receipt',e);toast(rentalT('Bill posted. Receive its materials under Receive against bills: ','رُحّلت الفاتورة. استلم موادها من الاستلام مقابل الفواتير: ')+e.message,true);}}
  return bill;};}

/* ---- fleet: select several machines or all of them, then delete or deactivate (owner, 24 Dec 2026) ---- */
// A machine named on any document, contract or usage log keeps its history: it can be deactivated, not deleted.
function fleetUnitUses(id){
  const out=[];const lines=(list,label)=>{for(const d of S[list]||[])if((d.lines||[]).some(l=>l&&l.unitId===id))out.push(label+' '+(d.no||d.id));};
  lines('quotations','quotation');lines('customerPos','customer PO');lines('salesOrders','sales order');lines('purchaseOrders','purchase order');
  for(const c of S.contracts||[])if((c.units||[]).some(u=>u.unitId===id))out.push('contract '+c.id);
  if((S.logs||[]).some(l=>l.unitId===id))out.push('usage logs');
  return out;
}
const fleetSelected=()=>{ui.fleetSel=ui.fleetSel||{};const live=new Set((S.fleet||[]).map(u=>u.id));for(const id of Object.keys(ui.fleetSel))if(!live.has(id))delete ui.fleetSel[id];return Object.keys(ui.fleetSel);};
function fleetSel(id,on){ui.fleetSel=ui.fleetSel||{};if(on)ui.fleetSel[id]=true;else delete ui.fleetSel[id];render();}
function fleetSelAll(on){
  ui.fleetSel={};
  // All machines that match the current filters and search, on every page.
  if(on)for(const u of (typeof fleetFiltered==='function'?fleetFiltered():S.fleet))ui.fleetSel[u.id]=true;
  render();
}
function deleteFleetUnits(ids){
  if(!erpModuleWrite('rental'))return toast(rentalT('Edit permission required','يلزم صلاحية التعديل'),true);
  const units=ids.map(id=>(S.fleet||[]).find(u=>u.id===id)).filter(Boolean);if(!units.length)return;
  const used=units.filter(u=>fleetUnitUses(u.id).length),free=units.filter(u=>!fleetUnitUses(u.id).length);
  if(!free.length)return toast(rentalT('These machines are used on documents and keep their history. Deactivate them instead: ','هذه المعدات مستخدمة في مستندات وتحتفظ بتاريخها. أوقفها بدلاً من حذفها: ')+used.map(u=>u.code+' ('+fleetUnitUses(u.id).slice(0,2).join(', ')+')').join('; '),true);
  const msg=rentalT(`Delete ${free.length} machine(s): ${free.map(u=>u.code).join(', ')}?`,`حذف ${free.length} معدة: ${free.map(u=>u.code).join('، ')}؟`)+
    (used.length?'\n\n'+rentalT(`${used.length} used machine(s) will be kept: ${used.map(u=>u.code).join(', ')}. Deactivate them instead.`,`ستبقى ${used.length} معدة مستخدمة: ${used.map(u=>u.code).join('، ')}. أوقفها بدلاً من حذفها.`):'');
  if(!confirm(msg))return;
  try{atomicRun(()=>{const gone=new Set(free.map(u=>u.id));S.fleet=S.fleet.filter(u=>!gone.has(u.id));for(const u of free)auditLog('delete',u.id,'Equipment '+u.code);});
    for(const u of free)delete (ui.fleetSel||{})[u.id];
    if(free.some(u=>u.id===avState('fleet').open))avState('fleet').open='';
    save();render();toast(rentalT(`${free.length} machine(s) deleted`,`حُذفت ${free.length} معدة`)+(used.length?' · '+rentalT(`${used.length} kept`,`بقيت ${used.length}`):''));}
  catch(e){toast(e.message,true);}
}
function deactivateFleetUnits(ids){
  if(!erpModuleWrite('rental'))return;
  const units=ids.map(id=>(S.fleet||[]).find(u=>u.id===id)).filter(u=>u&&u.active!==false&&u.status!=='retired');if(!units.length)return toast(rentalT('Nothing to deactivate','لا شيء لإيقافه'),true);
  if(!confirm(rentalT(`Deactivate ${units.length} machine(s) for new contracts?`,`إيقاف ${units.length} معدة عن العقود الجديدة؟`)))return;
  try{atomicRun(()=>{for(const u of units){u.active=false;auditLog('deactivate',u.id,'Equipment '+u.code);}});ui.fleetSel={};render();toast(rentalT(`${units.length} machine(s) deactivated`,`أُوقفت ${units.length} معدة`));}catch(e){toast(e.message,true);}
}
// A machine never used can be deleted from its own window too.
if(typeof fleetRowActions==='function'){const fleetActionsBase=fleetRowActions;fleetRowActions=function(unit){
  const html=fleetActionsBase.apply(this,arguments);
  return fleetUnitUses(unit.id).length?html:html+'<button type="button" class="ghost btn-del" data-id="'+esc(unit.id)+'" onclick="deleteFleetUnits([this.dataset.id])">'+esc(rentalT('Delete','حذف'))+'</button>';};}
// The list gets a tick box per machine, one to tick all, and actions for the ticked ones.
if(typeof workspaceRecordView==='function'){const fleetViewBase=workspaceRecordView;workspaceRecordView=function(k){
  const html=fleetViewBase.apply(this,arguments);
  if(k!=='fleet'||avState('fleet').open||!erpModuleWrite('rental')||!(S.fleet||[]).length)return html;
  const t=document.createElement('template');t.innerHTML=html;
  const rows=[...t.content.querySelectorAll('tr[data-record-id]')];if(!rows.length)return html;
  const sel=new Set(fleetSelected()),table=rows[0].closest('table');
  const head=table.rows[0],th=document.createElement('th');th.innerHTML=`<input type="checkbox" data-fleet-all aria-label="${esc(rentalT('Select all','تحديد الكل'))}" ${(typeof fleetFiltered==='function'?fleetFiltered():S.fleet).every(u=>sel.has(u.id))?'checked':''} onclick="event.stopPropagation()" onchange="fleetSelAll(this.checked)">`;head.prepend(th);
  for(const r of rows){const id=r.dataset.recordId,td=document.createElement('td');r.dataset.fleetRow=id;
    td.setAttribute('onclick','event.stopPropagation()');td.innerHTML=`<input type="checkbox" data-fleet-sel value="${esc(id)}" aria-label="${esc(rentalT('Select','تحديد'))}" ${sel.has(id)?'checked':''} onchange="fleetSel(this.value,this.checked)">`;r.prepend(td);}
  const bar=document.createElement('div');bar.className='actions';bar.dataset.fleetBar='';
  bar.innerHTML=sel.size?`<b>${esc(rentalT(`${sel.size} selected`,`${sel.size} محددة`))}</b><button type="button" class="ghost btn-del" onclick="deleteFleetUnits(fleetSelected())">${esc(rentalT('Delete selected','حذف المحدد'))}</button><button type="button" class="ghost" onclick="deactivateFleetUnits(fleetSelected())">${esc(rentalT('Deactivate selected','إيقاف المحدد'))}</button><button type="button" class="ghost" onclick="ui.fleetSel={};render()">${esc(rentalT('Clear selection','إلغاء التحديد'))}</button>`
    :`<button type="button" class="ghost" data-fleet-select-all onclick="fleetSelAll(true)">${esc(rentalT('Select all','تحديد الكل'))} (${typeof fleetFiltered==='function'?fleetFiltered().length:S.fleet.length})</button><span class="muted">${esc(rentalT('Tick machines to delete or deactivate several at once.','حدّد المعدات لحذف أو إيقاف أكثر من معدة دفعة واحدة.'))}</span>`;
  table.before(bar);
  return t.innerHTML;};}
