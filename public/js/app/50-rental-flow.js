/* Equipment rental flow (owner's decisions, 24 Dec 2026).
   - A quotation, customer PO or direct sales order line names the machine (code and plate) and its rental rate. The
     hourly rate is fixed from it: rate ÷ the hours of its period, 10 a day, 60 a week, 260 a month or typed for a
     custom period (owner, 27 Dec 2026). The machine and the rate travel with the line to the sales order.
   - When a sales order with a machine is confirmed, its rental contract is created automatically from the data already
     entered: customer, customer PO, sales order, rental period (the customer PO validity), site, machine, plate,
     supplier (from the machine or its supplier PO) and rates. Nothing is typed twice.
   - Rental is billed only through customer timesheets: the customer's signed timesheet is received and attached, the
     month's total hours are entered, and the invoice is hours × hourly rate. The hourly billing screen is gone.
   - Equipment lives in the equipment screens; inventory products are materials. */
const RENTAL_MONTH_HOURS=260;
// Six decimals, so a full month of 260 hours is exactly the monthly rate (owner, 28 Dec 2026): 10,000 ÷ 260 = 38.461538.
const rentalHourRate=month=>r6((Number(month)||0)/RENTAL_MONTH_HOURS);
const rentalT=(en,ar)=>ERPText.language==='ar'?ar:en;
const rentalMachineLabel=u=>[u.code,u.plate,u.category].filter(Boolean).join(' · ');

/* ---- document line: machine and rental rate (quotation, customer PO and direct sales order) ---- */
const RENTAL_BASES=[['hour','per hour','بالساعة'],['day','per day (10 h)','باليوم (10 س)'],['week','per week (60 h)','بالأسبوع (60 س)'],['month','per month (260 h)','بالشهر (260 س)'],['custom','per custom hours','لعدد ساعات محدد']];
const rentalBasisOptions=sel=>RENTAL_BASES.map(([v,en,ar])=>`<option value="${v}" ${v===sel?'selected':''}>${esc(rentalT(en,ar))}</option>`).join('');
const rentalHours=(basis,custom)=>basis==='hour'?1:RENTAL_HOURS[basis]||(basis==='custom'?Number(custom)||0:0);
// The rate of a line, contract machine or vendor price as {basis,amount,hours}, or null when only an hourly price is kept.
function rentalRateOf(l){
  if(l?.rateBasis&&Number(l.rateAmount)>0)return {basis:l.rateBasis,amount:Number(l.rateAmount),hours:rentalHours(l.rateBasis,l.rateHours)};
  return Number(l?.monthRate)>0?{basis:'month',amount:Number(l.monthRate),hours:RENTAL_MONTH_HOURS}:null;
}
function rentalRateText(l){
  const r=rentalRateOf(l);if(!r)return '';
  const per={hour:rentalT('hour','ساعة'),day:rentalT('day','يوم'),week:rentalT('week','أسبوع'),month:rentalT('month','شهر')}[r.basis];
  return `${fmt(r.amount)} / ${per||r.hours+' '+rentalT('h','س')}${r.basis==='hour'||!per?'':` (÷ ${r.hours})`}`;
}
const rentalUnits=keep=>(S.fleet||[]).filter(u=>u.id===keep||u.active!==false&&u.status!=='retired');
const rentalUnitOptions=sel=>`<option value="">${esc(rentalT('Not equipment','ليست معدة'))}</option>`+rentalUnits(sel).map(u=>`<option value="${esc(u.id)}" ${u.id===sel?'selected':''}>${esc(rentalMachineLabel(u))}</option>`).join('');
function rentalMachineField(){
  const f=(cls,label,control)=>`<label class="line-field ${cls}"><span>${esc(label)}</span>${control}</label>`;
  return [
    f('lf-machine',rentalT('Machine (code · plate)','المعدة (الرمز · اللوحة)'),`<select class="lmc" onchange="rentalPickMachine(this)">${rentalUnitOptions('')}</select>`),
    f('lf-month',rentalT('Rental rate (SAR)','سعر التأجير (ر.س)'),`<input class="lmr" type="number" min="0" step="0.01" placeholder="0.00" oninput="rentalRate(this)">`),
    f('lf-basis',rentalT('Rate is','السعر'),`<select class="lrb" onchange="rentalBasis(this)">${rentalBasisOptions('month')}</select>`),
    f('lf-hours',rentalT('Hours in the period','ساعات الفترة'),`<input class="lrh" type="number" min="0.01" step="any" disabled value="${RENTAL_MONTH_HOURS}" oninput="rentalRate(this)">`)];
}
// The same fields on the customer PO and sales order form, under the description. A purchase order keeps them unseen.
function rentalOrderFields(l,k){
  const r=rentalRateOf(l)||{basis:'month',amount:'',hours:RENTAL_MONTH_HOURS};
  if(k==='po'){
    // Equipment on a purchase order (owner, 27 Dec 2026): the vendor's price is typed per month (÷ 260) or per hour, or
    // another period; the order, the supplier timesheet and the vendor bill all work with the hourly price.
    const hourly=!rentalRateOf(l)&&Number(l.price)>0&&wfHourly(l),v=hourly?{basis:'hour',amount:Number(l.price),hours:1}:r;
    return `<span class="rent-line"><span class="rent-rate" data-buy-rate ${l.unitId||r.amount||hourly?'':'hidden'}><label><small>${esc(rentalT('Vendor price (SAR)','سعر المورد (ر.س)'))}</small><input name="rateAmount" type="number" min="0" step="any" value="${esc(v.amount)}" oninput="rentalRate(this)"></label>
    <label><small>${esc(rentalT('Price is','السعر'))}</small><select name="rateBasis" onchange="rentalBasis(this)">${rentalBasisOptions(v.basis)}</select></label>
    <label ${v.basis==='custom'?'':'hidden'}><small>${esc(rentalT('Hours in the period','ساعات الفترة'))}</small><input name="rateHours" type="number" min="0.01" step="any" ${v.basis==='custom'?'':'disabled'} value="${esc(v.hours)}" oninput="rentalRate(this)"></label></span></span>`;
  }
  const mc=(S.fleet||[]).find(u=>u.id===l.unitId);
  return `<span class="rent-line"><label><small>${esc(rentalT('Machine','المعدة'))}</small><select name="unitId" onchange="rentalPickMachine(this)">${rentalUnitOptions(l.unitId)}</select></label>
    <span class="rent-rate" ${l.unitId||r.amount?'':'hidden'}><label><small>${esc(rentalT('Rental rate (SAR)','سعر التأجير (ر.س)'))}</small><input name="rateAmount" type="number" min="0" step="0.01" value="${esc(r.amount)}" oninput="rentalRate(this)"></label>
    <label><small>${esc(rentalT('Rate is','السعر'))}</small><select name="rateBasis" onchange="rentalBasis(this)">${rentalBasisOptions(r.basis)}</select></label>
    <label ${r.basis==='custom'?'':'hidden'}><small>${esc(rentalT('Hours in the period','ساعات الفترة'))}</small><input name="rateHours" type="number" min="0.01" step="any" ${r.basis==='custom'?'':'disabled'} value="${esc(r.hours)}" oninput="rentalRate(this)"></label></span></span>
    ${mc?`<small class="muted" data-line-machine>${esc([ERPText.text('Machine')+': '+[mc.code,mc.plate].filter(Boolean).join(' · '),rentalRateText(l)].filter(Boolean).join(' · '))}</small>`:''}`;
}
// The vendor's price on a line of the new purchase order form.
function rentalBuyField(){
  const f=(label,control,hide)=>`<label class="line-field" ${hide?'hidden':''}><span>${esc(label)}</span>${control}</label>`;
  return `<div class="lf-buy" data-buy-rate hidden>${f(rentalT('Vendor price (SAR)','سعر المورد (ر.س)'),'<input class="lmr" type="number" min="0" step="any" placeholder="0.00" oninput="rentalRate(this)">')}
    ${f(rentalT('Price is','السعر'),`<select class="lrb" onchange="rentalBasis(this)">${rentalBasisOptions('month')}</select>`)}
    ${f(rentalT('Hours in the period','ساعات الفترة'),`<input class="lrh" type="number" min="0.01" step="any" disabled value="${RENTAL_MONTH_HOURS}" oninput="rentalRate(this)">`,true)}
    <small class="muted">${esc(rentalT('The unit price below is the hourly price, for internal use. The printed order shows this price only.','سعر الوحدة أدناه هو سعر الساعة للاستخدام الداخلي. يظهر هذا السعر فقط في الأمر المطبوع.'))}</small></div>`;
}
const RENTAL_FIELD={desc:'.ld,[name=desc]',descAr:'.lda,[name=descAr]',account:'.la,[name=account]',cat:'.lc,[name=cat]',item:'.li,[name=itemId]',unit:'.lu,[name=unit]',qty:'.lq,[name=qty]',price:'.lp,[name=price]',
  machine:'.lmc,select[name=unitId]',amount:'.lmr,[name=rateAmount]',basis:'.lrb,[name=rateBasis]',hours:'.lrh,[name=rateHours]'};
const rentalRow=el=>el.closest('.row,tr'),rentalEl=(row,k)=>row.querySelector(RENTAL_FIELD[k]);
const rentalSet=(row,k,v)=>{const el=rentalEl(row,k);if(el)el.value=v;};
const rentalRateCard=u=>({hour:Number(u?.hourRate)||0,day:Number(u?.dayRate)||0,week:Number(u?.weekRate)||0,month:Number(u?.monthRate)||0,custom:0});
function rentalPickMachine(sel){
  const row=rentalRow(sel),u=(S.fleet||[]).find(x=>x.id===sel.value);if(!row)return;
  const box=row.querySelector('.rent-rate');if(box)box.hidden=!u;
  if(!u){for(const k of ['amount'])rentalSet(row,k,'');return;}
  rentalSet(row,'desc',[u.category,[u.make,u.model].filter(Boolean).join(' ')].filter(Boolean).join(' ')+' · '+[u.code,u.plate].filter(Boolean).join(' · '));
  rentalSet(row,'account',u.account||(typeof CAT_ACCOUNT!=='undefined'?CAT_ACCOUNT[u.category]:'')||'');rentalSet(row,'cat','S');
  // An equipment type already chosen on an order line stays (its default vendor is used); a material is cleared.
  const item=rentalEl(row,'item');if(item&&(item.matches('.li')||prodOf(item.value)?.type==='material'))item.value='';
  rentalSet(row,'unit',typeof commercialUnitLabel==='function'?commercialUnitLabel('HR'):'HR');
  const card=rentalRateCard(u),basis=['month','week','day','hour'].find(b=>card[b]>0)||'month';
  rentalSet(row,'basis',basis);rentalSet(row,'amount',card[basis]||'');rentalBasisHours(row);rentalRate(rentalEl(row,'amount'));
}
// The hours follow the chosen period and are typed only for a custom one.
function rentalBasisHours(row){
  const basis=rentalEl(row,'basis')?.value,h=rentalEl(row,'hours');if(!h)return;
  h.disabled=basis!=='custom';if(h.name==='rateHours'||h.closest('[data-buy-rate]'))h.closest('label').hidden=h.disabled;if(basis==='custom')h.value='';else h.value=rentalHours(basis);
}
function rentalBasis(sel){
  const row=rentalRow(sel),u=(S.fleet||[]).find(x=>x.id===rentalEl(row,'machine')?.value);
  // On a purchase order the typed amount is the vendor's and stays; only its period changes.
  if(row.querySelector('[data-buy-rate]')){rentalBasisHours(row);rentalRate(rentalEl(row,'amount'));return;}
  // The amount typed for another period is not this period's rate: take the machine's own rate, or ask for it.
  rentalSet(row,'amount',rentalRateCard(u)[sel.value]||'');rentalSet(row,'price','');rentalBasisHours(row);rentalRate(rentalEl(row,'amount'));
}
function rentalRate(inp){
  const row=rentalRow(inp);if(!row)return;
  const amount=Number(rentalEl(row,'amount')?.value)||0,basis=rentalEl(row,'basis')?.value||'month',hours=rentalHours(basis,rentalEl(row,'hours')?.value);
  if(!(amount>0)||!(hours>0))return;
  rentalSet(row,'price',r6(amount/hours));rentalSet(row,'unit',typeof commercialUnitLabel==='function'?commercialUnitLabel('HR'):'HR');
  // The quantity starts at one period of hours and is left alone once another number is typed.
  const q=rentalEl(row,'qty');if(q&&basis!=='hour'&&(!Number(q.value)||Number(q.value)===1||q.value===q.dataset.period)){q.value=hours;q.dataset.period=String(hours);}
}
// An hourly price typed by hand replaces the period rate, so the two never disagree.
function rentalPriceTyped(inp){
  const row=rentalRow(inp);if(!(Number(rentalEl(row,'amount')?.value)>0))return;
  rentalSet(row,'basis','hour');rentalBasisHours(row);rentalSet(row,'amount',inp.value);
}
// The vendor price fields belong to an equipment or service order; on a material order they are hidden and empty.
function rentalBuyKind(form){
  const service=['service','equipment'].includes(form.elements.kind?.value);
  for(const box of form.querySelectorAll('[data-buy-rate]')){const row=rentalRow(box);
    box.hidden=!service&&!row.querySelector('[name=unitId]')?.value;if(box.hidden)rentalSet(row,'amount','');}
}
function rentalReadRate(row){
  const basis=rentalEl(row,'basis')?.value||'',amount=Number(rentalEl(row,'amount')?.value)||0;
  if(!(amount>0))return {};
  if(basis==='custom'&&!(Number(rentalEl(row,'hours')?.value)>0))throw Error(rentalT('Enter the hours of the custom rental period','أدخل عدد ساعات فترة التأجير المحددة'));
  return basis==='hour'?{}:{rateBasis:basis,rateAmount:amount,rateHours:rentalHours(basis,rentalEl(row,'hours')?.value)};
}
function rentalFillMachine(row,l){
  const m=row.querySelector('.lmc'),r=rentalRateOf(l);
  if(m&&l.unitId){if(!m.querySelector(`option[value="${CSS.escape(l.unitId)}"]`)){const u=(S.fleet||[]).find(x=>x.id===l.unitId);m.insertAdjacentHTML('beforeend',`<option value="${esc(l.unitId)}">${esc(u?rentalMachineLabel(u):l.unitId)}</option>`);}m.value=l.unitId;}
  if(!r)return;
  rentalSet(row,'basis',r.basis);rentalBasisHours(row);rentalSet(row,'hours',r.hours);
  // A discounted line is edited from its price before the discount, and so is its rate.
  const disc=Number(l.disc)||0;rentalSet(row,'amount',disc&&disc<100&&Math.abs(Number(l.price)-r.amount/r.hours)<0.00006?r2(r.amount/(1-disc/100)):r.amount);
}
/* ---- vendor price of a sub-hired machine (owner, 27 Dec 2026) ---- */
// Kept on the machine, apart from the customer rate; only users with Purchasing access see it (the server removes it).
const rentalSeesVendorPrice=()=>canView('po');
const rentalVendorRate=u=>u?.ownership==='subhire'&&Number(u.vendorRate)>0?{rateBasis:u.vendorBasis||'month',rateAmount:Number(u.vendorRate)}:null;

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
      if(l.rateBasis||cu?.rateBasis)Object.assign(want,{rateBasis:l.rateBasis||'',rateAmount:Number(l.rateAmount)||0,rateHours:Number(l.rateHours)||0});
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
// The rental rate counts as a change of the order, and so does the supplier of its machine, which can come from a
// purchase order made after the order was confirmed.
let rentalSeen=null;
const rentalSnap=()=>{
  const owners=new Map(),supplier=id=>{if(!owners.has(id))owners.set(id,ERPEquipment.owner(S,id)?.supplierId||'');return owners.get(id);};
  return new Map((S.salesOrders||[]).map(so=>[so.id,JSON.stringify([so.status,so.date,so.customerId,so.cpoId,so.site,(so.lines||[]).map(l=>[l.id,l.unitId,l.price,l.monthRate,l.desc,l.rateBasis,l.rateAmount,l.rateHours,l.unitId?supplier(l.unitId):''])])]));
};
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
  return `<h2>${esc(rentalT('Rental billing','فوترة التأجير'))}</h2><div class="card"><p>${esc(rentalT('Rental is billed from customer timesheets: attach the timesheet the customer signed, enter the total hours for the period, and invoice it from the sales order. Hours are billed at the hourly rate (rental rate ÷ its hours: 10 a day, 60 a week, 260 a month).','تُفوتر الإيجارات من تايم شيت العميل: أرفق التايم شيت الذي وقّعه العميل، وأدخل إجمالي الساعات للفترة، ثم أصدر الفاتورة من أمر البيع. تُحسب الساعات بسعر الساعة (سعر التأجير ÷ ساعاته: 10 باليوم و60 بالأسبوع و260 بالشهر).'))}</p>
    ${open.length?`<table class="data"><tr><th>${esc(rentalT('Contract','العقد'))}</th><th>${esc(rentalT('Customer','العميل'))}</th><th>${esc(rentalT('Sales order','أمر البيع'))}</th><th></th></tr>${open.map(c=>`<tr><td>${esc(c.id)}</td><td>${esc(custById(c.customerId)?.name||'')}</td><td>${esc(c.soNo||'—')}</td><td>${c.soId&&canView('cts')?`<button class="ghost" data-contract="${esc(c.id)}" onclick="openContractBilling(this.dataset.contract)">${esc(rentalT('Customer timesheet','تايم شيت العميل'))}</button>`:''}</td></tr>`).join('')}</table>`:''}
    ${canView('cts')?`<div class="actions"><button onclick="go('cts','sales')">${esc(rentalT('Customer timesheets','تايم شيت العملاء'))}</button></div>`:''}</div>`;
};

/* ---- the contract record: its order, machine, plate, supplier and rates ---- */
if(typeof recordTabs==='function'){const rentalTabsBase=recordTabs;recordTabs=function(k,r){
  const tabs=rentalTabsBase.apply(this,arguments);
  if(k!=='contracts'||!r)return tabs;
  const rows=(r.units||[]).map(cu=>{const u=(S.fleet||[]).find(x=>x.id===cu.unitId)||{},sup=(S.suppliers||[]).find(x=>x.id===cu.supplierId);
    return `<tr><td><b>${esc(u.code||cu.unitId)}</b><small style="display:block">${esc([u.category,[u.make,u.model].filter(Boolean).join(' ')].filter(Boolean).join(' · '))}</small></td><td><bdi>${esc(u.plate||'—')}</bdi></td><td>${esc(sup?.name||(u.ownership==='subhire'?'—':rentalT('Company fleet','أسطول الشركة')))}</td><td class="n">${esc(rentalRateText(cu)||'—')}</td><td class="n">${fmt(cu.rate)}</td></tr>`;}).join('');
  const so=r.soId&&(S.salesOrders||[]).find(s=>s.id===r.soId),cts=so?(S.customerTimesheets||[]).filter(t=>t.soId===so.id):[];
  tabs.unshift(['machines','Machines and rates','المعدات والأسعار',()=>`<table class="od-table"><thead><tr><th>${esc(rentalT('Machine','المعدة'))}</th><th>${esc(rentalT('Plate','اللوحة'))}</th><th>${esc(rentalT('Supplier','المورد'))}</th><th class="n">${esc(rentalT('Rental rate','سعر التأجير'))}</th><th class="n">${esc(rentalT('Hourly rate','سعر الساعة'))}</th></tr></thead><tbody>${rows}</tbody></table>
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
  const productCols=prCfg.cols;
  Object.defineProperty(prCfg,'cols',{configurable:true,get(){return view==='eqtypes'?productCols.filter(c=>c[0]!=='Material sale price'&&c[0]!=='Type').map(c=>c[0]==='Product'?['Equipment type','نوع المعدة',...c.slice(2)]:c):productCols;}});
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
