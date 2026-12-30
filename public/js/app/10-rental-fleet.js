/* ---------- rental: fleet, contracts, usage logs, hourly billing ---------- */
const RENT_CATS=['Mobile crane','Rough-terrain crane','Crawler crane','Bulldozer','Motor grader','Vibratory roller','Excavator','Wheel loader','Skid steer loader','Backhoe loader','Water tanker','Diesel tanker','Trailer','Dump truck','Truck','Forklift','Manlift','Air compressor','Generator','Other'];
const CAT_ACCOUNT={'Mobile crane':'4000','Rough-terrain crane':'4000','Crawler crane':'4000','Bulldozer':'4010','Motor grader':'4010','Vibratory roller':'4010','Excavator':'4010','Wheel loader':'4010','Skid steer loader':'4010','Backhoe loader':'4010','Water tanker':'4020','Diesel tanker':'4020','Trailer':'4020','Dump truck':'4020','Truck':'4020','Forklift':'4030','Manlift':'4030','Air compressor':'4030','Generator':'4030','Other':'4030'};
const BASIS={hour:'Hourly',day:'Daily',month:'Monthly (pro-rata by days ÷ 30)'};
const unitById=id=>S.fleet.find(u=>u.id===id);
const custById=id=>S.customers.find(c=>c.id===id);
const contractCovers=(c,date)=>c.status==='active'&&date>=c.startDate&&(!c.endDate||date<=c.endDate);
function activeContractFor(unitId,date){
  const matches=S.contracts.filter(c=>contractCovers(c,date)&&c.units.some(cu=>cu.unitId===unitId));
  if(matches.length>1)throw Error('This unit is assigned to overlapping contracts: '+matches.map(c=>c.id).join(', '));
  return matches[0];
}
const shiftHours=()=>Number(S.settings?.shiftHours)||10;

/* ---------- fleet ---------- */
const fleetUnitAvailable=unit=>!!unit&&unit.active!==false&&unit.status!=='retired';
const fleetBooking=(id,date=today())=>S.contracts.find(contract=>contract.status==='active'&&
  (!contract.endDate||contract.endDate>=date)&&contract.units.some(unit=>unit.unitId===id));
function addUnit(d,existing){
  const code=String(d.code||'').trim();
  if(!code)throw Error('Unit code is required');
  if(S.fleet.some(u=>u.id!==existing?.id&&String(u.code||'').toLowerCase()===code.toLowerCase()))
    throw Error('This equipment code already exists.');
  if(!RENT_CATS.includes(d.category))throw Error('Choose an equipment category');
  const n=value=>{
    const number=Number(value||0);
    if(!Number.isFinite(number)||number<0)throw Error('Equipment rates, meter and service interval must be non-negative numbers.');
    return r2(number);
  };
  const unit={...existing,id:existing?.id||uid('unit'),code,category:d.category,
    make:String(d.make||'').trim(),model:String(d.model||'').trim(),capacity:String(d.capacity||'').trim(),
    plate:String(d.plate||'').trim(),serial:String(d.serial||'').trim(),
    hourRate:n(d.hourRate),dayRate:n(d.dayRate),weekRate:n(d.weekRate??existing?.weekRate),monthRate:n(d.monthRate),
    opRate:n(d.opRate),standbyRate:n(d.standbyRate),fuelRate:n(d.fuelRate),mobFee:n(d.mobFee),
    account:existing?.category===d.category?(existing.account||CAT_ACCOUNT[d.category]):CAT_ACCOUNT[d.category],
    serviceInterval:n(d.serviceInterval),meter:n(d.meter),status:existing?.status||'available',
    // Ownership: company fleet, or sub-hired from one supplier for good (set here or by the first supplier PO).
    ownership:(d.ownership??existing?.ownership)==='subhire'?'subhire':'company',supplierId:(d.ownership??existing?.ownership)==='subhire'?String(d.supplierId??existing?.supplierId??''):''};
  if(unit.supplierId&&!(S.suppliers||[]).some(x=>x.id===unit.supplierId))throw Error('Choose the supplier who owns this machine.');
  // Vendor price: what the supplier charges us, optional, apart from the customer's rental rates.
  const vendorRate=unit.ownership==='subhire'?n(d.vendorRate??existing?.vendorRate):0,vendorBasis=d.vendorBasis??existing?.vendorBasis;
  delete unit.vendorRate;delete unit.vendorBasis;
  if(vendorRate>0)Object.assign(unit,{vendorRate,vendorBasis:['hour','day','week','month'].includes(vendorBasis)?vendorBasis:'month'});
  if(existing){
    const latest=S.logs.reduce((max,log)=>log.unitId===unit.id&&Number.isFinite(log.meterEnd)?Math.max(max,log.meterEnd):max,0);
    if(unit.meter<latest&&unit.meter!==existing.meter)throw Error('Meter cannot be below an existing usage log reading.');
  }
  unit.nextService=unit.serviceInterval?
    (existing?.serviceInterval===unit.serviceInterval&&existing.nextService>0?existing.nextService:r2(unit.meter+unit.serviceInterval)):0;
  if(existing){delete existing.vendorRate;delete existing.vendorBasis;Object.assign(existing,unit);}
  else S.fleet.push(unit);
  return unit;
}
function editFleetUnit(id){
  if(!erpModuleWrite('rental')||!unitById(id))return;
  draft.fleetEdit=id;
  render();
  const form=document.getElementById('fleetUnitForm');
  form?.scrollIntoView({block:'start',behavior:'smooth'});
  form?.elements.code.focus({preventScroll:true});
}
function closeFleetUnitEdit(){draft.fleetEdit='';render();}
function toggleFleetUnit(id){
  if(!erpModuleWrite('rental'))return toast('Edit permission required',true);
  const unit=unitById(id);
  if(!unit||unit.status==='retired')return;
  const enabling=unit.active===false;
  const booking=!enabling&&fleetBooking(id);
  const prompt=enabling?'Reactivate equipment {0}?':booking?'Deactivate equipment {0} for new contracts? Existing contract {1} will continue.':'Deactivate equipment {0}?';
  if(!confirm(ERPText.phrase(prompt,unit.code,booking?.id)))return;
  try{
    atomicRun(()=>{
      unit.active=enabling;
      auditLog(enabling?'reactivate':'deactivate',unit.id,'Equipment '+unit.code);
    });
    render();
    toast(enabling?'Equipment reactivated':'Equipment deactivated');
  }catch(error){toast(error.message,true);}
}
function serviceDone(id){
  const u=unitById(id); if(!erpModuleWrite('rental')||!fleetUnitAvailable(u))return;
  u.nextService=u.serviceInterval?u.meter+u.serviceInterval:0;
  save(); render(); toast('Service recorded');
}

/* ---------- contracts (EPC / subcontractor rental agreements) ---------- */
function addContract(d){
  const cust=custById(d.customerId); if(!cust) throw new Error('Select a customer');
  checkPartyActive(cust);
  if(!validDate(d.startDate)||d.endDate&&!validDate(d.endDate))throw Error('Enter valid contract dates');
  if(d.endDate&&d.endDate<d.startDate) throw new Error('End date is before start date');
  const retPct=Math.min(100,Math.max(0,Number(d.retPct)||0));
  const ct={id:nextNo('CT'),customerId:cust.id,site:String(d.site||'').trim(),po:String(d.po||'').trim(),
    startDate:d.startDate,endDate:d.endDate||'',retPct,status:'active',units:[]};
  S.contracts.push(ct); return ct;
}
function addContractUnit(cid,d){
  const ct=S.contracts.find(c=>c.id===cid); if(!ct) throw new Error('Contract not found');
  const unit=unitById(d.unitId); if(!unit) throw new Error('Choose a unit');
  if(!fleetUnitAvailable(unit))throw Error('Inactive equipment cannot be assigned to a contract.');
  if(ct.status!=='active')throw Error('Select an active contract');
  if(ct.units.some(cu=>cu.unitId===unit.id)) throw new Error('This unit is already on the contract');
  const conflict=S.contracts.find(other=>other.id!==ct.id&&ERPAccess.rentalDatesOverlap(ct,other)&&other.units.some(cu=>cu.unitId===unit.id));
  if(conflict)throw Error(unit.code+' is already assigned to '+conflict.id+' during the selected period');
  if(!BASIS[d.basis]) throw new Error('Choose a billing basis');
  const rate=r2(Number(d.rate)); if(!(rate>0)) throw new Error('Rate must be positive');
  const n=v=>r2(Number(v)||0);
  ct.units.push({unitId:unit.id,basis:d.basis,rate,opRate:n(d.opRate),
    standbyRate:n(d.standbyRate),fuelRate:n(d.fuelRate),mobFee:n(d.mobFee),demobFee:n(d.demobFee),extraRef:String(d.extraRef||"").trim(),overtimeRate:n(d.overtimeRate),breakdownRate:n(d.breakdownRate),mobBilled:false});
}

/* ---------- usage logs (timesheets from site) ---------- */
function addLog(d,opt){
  const unit=unitById(d.unitId); if(!unit) throw new Error('Choose a unit');
  if(unit.status==='retired')throw Error('Retired equipment cannot be selected for a usage log.');
  if(!d.date) throw new Error('Date is required');
  const ct=activeContractFor(unit.id,d.date);
  if(!ct) throw new Error(`${unit.code} has no active contract on ${d.date}`);
  const assignment=ct.units.find(x=>x.unitId===unit.id);
  if(assignment?.offHireDate&&d.date>assignment.offHireDate)throw Error('Equipment already returned');
  const ms=d.meterStart===''||d.meterStart===undefined?null:r2(Number(d.meterStart));
  const me=d.meterEnd===''||d.meterEnd===undefined?null:r2(Number(d.meterEnd));
  let hours;
  if(ms!==null&&me!==null){
    if(me<ms) throw new Error('Meter end is lower than meter start');
    hours=r2(me-ms);
  }else hours=r2(Number(d.hours)||0);
  const standby=r2(Number(d.standbyHours)||0), fuel=r2(Number(d.fuelLiters)||0);
  if(hours<0||standby<0||fuel<0) throw new Error('Hours and fuel cannot be negative');
  const overtime=r2(Number(d.overtimeHours)||0),breakdown=r2(Number(d.breakdownHours)||0);
  if(overtime<0||breakdown<0||hours+standby+overtime+breakdown>24) throw new Error('More than 24 hours in one day – split the log');
  if(!(hours+overtime+breakdown+standby>0)) throw new Error('Enter hours worked or standby hours');
  if(!(opt&&opt.editing)&&me!==null&&unit.meter&&me<unit.meter-0.01) throw new Error(`Meter ${me} is below the last recorded meter ${unit.meter}`);
  const log={id:uid('log'),date:d.date,unitId:unit.id,contractId:ct.id,hours,meterStart:ms,meterEnd:me,
    standbyHours:standby,overtimeHours:overtime,breakdownHours:breakdown,fuelLiters:fuel,operator:d.operator==='yes'||d.operator===true,approved:false,billedIn:null,note:String(d.note||'').trim()};
  if(me!==null) unit.meter=Math.max(unit.meter||0,me);
  S.logs.push(log); return log;
}
function approveLogs(ids){
  let n=0; S.logs.forEach(l=>{if(ids.includes(l.id)&&!l.approved&&!l.billedIn){l.approved=true;n++;}});
  return n;
}

/* ---------- hourly billing: preview, then issue ---------- */
function remainingRentalHours(log){
 return r2(log.hours-(log.hourAllocations||[]).reduce((n,a)=>n+a.hours,0));
}
function buildBill(cid,from,to,includeMob=true,limits={}){
  const ct=S.contracts.find(c=>c.id===cid); if(!ct) throw new Error('Contract not found');
  if(ct.status!=='active')throw Error('Choose an active contract');
  const first=(from||to||today()).slice(0,7)+'-01';
  const last=new Date(Date.UTC(+first.slice(0,4),+first.slice(5,7),0)).toISOString().slice(0,10);
  from=from||[ct.startDate,first].sort().at(-1);
  to=to||[ct.endDate||last,last].sort()[0];
  if(!validDate(from)||!validDate(to)||from.slice(0,7)!==to.slice(0,7)||from<ct.startDate||ct.endDate&&to>ct.endDate)throw Error('Choose a single month within the contract');
  const cust=custById(ct.customerId);
  const lines=[], logIds=[], mobUnits=[], returns=[], allocations=[], available=[];
  if(from&&to&&from>to)throw Error('Invalid billing period');
  const period=`${from||ct.startDate} to ${to||'today'}`;
  ct.units.forEach(cu=>{
    const unit=unitById(cu.unitId); if(!unit) return;
    const logs=S.logs.filter(l=>l.contractId===ct.id&&l.unitId===cu.unitId&&!l.billedIn&&l.approved&&inRange(l.date,from,to));
    if(cu.offHireDate&&from>cu.offHireDate)return;
    const days={},extra={overtime:0,breakdown:0};
    const eligible=logs.filter(l=>!cu.offHireDate||l.date<=cu.offHireDate).sort((a,b)=>a.date.localeCompare(b.date));
    const max=r2(eligible.reduce((n,l)=>n+remainingRentalHours(l),0));
    let left=cu.basis==='hour'&&Object.hasOwn(limits,unit.id)?Number(limits[unit.id]):max;
    if(!Number.isFinite(left)||left<0||left>max||r2(left)!==left)throw Error('Check billable hours for '+unit.code);
    if(max>0&&cu.basis==='hour')available.push({id:unit.id,code:unit.code,max,hours:left});
    eligible.forEach(l=>{
      const hours=Math.min(remainingRentalHours(l),left);
      if(!hours&&(remainingRentalHours(l)>0||!cu.extraRef||!(cu.overtimeRate*l.overtimeHours>0||cu.breakdownRate*l.breakdownHours>0||cu.standbyRate*l.standbyHours>0)))return;
      if(hours===remainingRentalHours(l)&&cu.extraRef){
        extra.overtime=r2(extra.overtime+(l.overtimeHours||0));extra.breakdown=r2(extra.breakdown+(l.breakdownHours||0));
      }
      left=r2(left-hours);allocations.push({id:l.id,hours});
      const x=days[l.date]||(days[l.date]={h:0,sb:0,fuel:0,op:false});
      x.h=r2(x.h+hours); if(hours===remainingRentalHours(l)){x.sb=r2(x.sb+(l.standbyHours||0)); x.fuel=r2(x.fuel+(l.fuelLiters||0));}
      x.op=x.op||l.operator; logIds.push(l.id);
    });
    const keys=Object.keys(days);
    const mob=includeMob&&cu.mobFee>0&&!cu.mobBilled&&inRange(ct.startDate,from,to);
    const back=includeMob&&cu.demobFee>0&&!cu.demobBilled&&cu.offHireDate&&inRange(cu.offHireDate,from,to);
    if(!keys.length&&!mob&&!back) return;
    const label=`${unit.code} ${unit.category}${unit.make?' '+unit.make:''}`;
    const tot={billable:0,op:0,sb:0,fuel:0};
    keys.forEach(k=>{
      const x=days[k], bh=x.h;
      tot.billable=r2(tot.billable+bh); if(x.op) tot.op=r2(tot.op+bh);
      tot.sb=r2(tot.sb+x.sb); tot.fuel=r2(tot.fuel+x.fuel);
    });
    if(keys.length){
      let qty,desc;
      if(cu.basis==='hour'){qty=tot.billable;desc=`${label} – ${qty} hrs @ ${fmt(cu.rate)}/hr`;}
      else if(cu.basis==='day'){qty=keys.length;desc=`${label} – ${qty} day(s) @ ${fmt(cu.rate)}/day`;}
      else {qty=Number((keys.length/30).toFixed(4));desc=`${label} – ${keys.length} day(s) of monthly rate`;}
      if(qty>0)lines.push({desc:`${desc} (${period})`,account:unit.account,cat:'S',qty,unit:cu.basis==='hour'?'HR':cu.basis==='day'?'DAY':'MONTH',price:cu.rate,reason:''});
      if(cu.opRate>0&&tot.op>0) lines.push({desc:`${label} – operator hrs (${period})`,account:'4030',cat:'S',qty:tot.op,unit:'HR',price:cu.opRate,reason:''});
      if(cu.extraRef&&cu.standbyRate>0&&tot.sb>0) lines.push({desc:`${label} – standby hrs (${period})`,account:unit.account,cat:'S',qty:tot.sb,unit:'HR',price:cu.standbyRate,reason:''});
      if(cu.fuelRate>0&&tot.fuel>0) lines.push({desc:`${label} – fuel recharge, litres (${period})`,account:'4030',cat:'S',qty:tot.fuel,unit:'LTR',price:cu.fuelRate,reason:''});
    }
    for(const [key,qty] of Object.entries(extra))if(qty&&cu[key+'Rate']>0)lines.push({desc:label+' - '+key,account:unit.account,cat:'S',qty,unit:'HR',price:cu[key+'Rate'],reason:''});
    if(back){
      lines.push({desc:label+' - demobilisation',account:'4020',cat:'S',qty:1,unit:'LUMP',price:cu.demobFee,reason:''});
      returns.push(cu.unitId);
    }
    if(mob){
      lines.push({desc:`${label} – mobilisation`,account:'4020',cat:'S',qty:1,unit:'LUMP',price:cu.mobFee,reason:''});
      mobUnits.push(cu.unitId);
    }
  });
  const c=calcLines(lines.map(l=>({...l,account:l.account})));
  return {ct,cust,lines,logIds,mobUnits,returns,allocations,available,period,net:c.net,vat:c.vat,total:c.total};
}
const rentalBillUnit=value=>({H:'HR',HOUR:'HR',HOURS:'HR',HRS:'HR',D:'DAY',MO:'MONTH',MON:'MONTH',L:'LTR',LITRE:'LTR',LITER:'LTR'}[String(value||'').toUpperCase()]||String(value||'').toUpperCase());
function rentalBillOrderLines(po,line){
  return po.lines.filter(x=>rentalBillUnit(x.unit)===rentalBillUnit(line.unit)&&String(x.account)===String(line.account)&&x.cat===line.cat&&Math.abs(Number(x.price)-line.price)<1e-8&&cpoRemaining(x)>=line.qty-1e-8);
}
function rentalBillingAllowed(){
  return erpModuleWrite('rental')&&erpModuleAction('sales','approve')&&erpModuleAction('sales','post')&&erpCanPost('INV');
}
function issueBill(cid,from,to,invDate,cpoId,mapping,reference,includeMob=true,limits={}){
  if(!rentalBillingAllowed())throw Error('Rental editing and Sales approval, Sales posting and Accounting posting grants are required.');
  if(!validDate(invDate)||from&&to&&from>to)throw Error('Enter a valid billing period and invoice date.');
  const accepted=String(reference||'').trim();
  if(!accepted)throw Error('Enter the customer acceptance reference.');
  return atomicRun(()=>{
    const billing=buildBill(cid,from,to,includeMob,limits);
    if(!billing.lines.length)throw Error('Nothing approved and unbilled in this period');
    const po=S.customerPos.find(p=>p.id===cpoId&&p.customerId===billing.ct.customerId&&p.kind==='service'&&cpoHasOpen(p));
    if(!po)throw Error('Choose a confirmed customer service PO with quantity left.');
    const qtys={};
    billing.lines.forEach((line,i)=>{
      const pick=rentalBillOrderLines(po,line).find(x=>x.id===mapping[i]);
      if(!pick)throw Error('Choose a matching customer PO line for '+line.desc);
      qtys[pick.id]=q4((qtys[pick.id]||0)+line.qty);
    });
    for(const line of po.lines)if(qtys[line.id]>cpoRemaining(line)+1e-8)throw Error(line.desc+': the combined quantity exceeds the customer PO balance.');
    const dates=S.logs.filter(l=>billing.logIds.includes(l.id)).map(l=>l.date).sort();
    const serviceFrom=dates[0]||from||invDate;
    const serviceTo=dates.at(-1)||to||invDate;
    if(serviceTo>invDate)throw Error('Invoice date cannot precede the approved service period.');
    const note='Rental contract '+billing.ct.id+' / Customer acceptance '+accepted;
    const so=createSalesOrder({cpoId:po.id,date:serviceFrom,qtys,note});
    so.status='confirmed';
    const no=nextNo('CTS');
    const timesheet={id:no,no,soId:so.id,customerId:so.customerId,startDate:serviceFrom,endDate:serviceTo,
      ref:accepted,note,status:'approved',rows:so.lines.map(l=>({day:serviceTo,soLineId:l.id,qty:l.qty,remark:'Approved rental billing'}))};
    wfValidateCTS(timesheet);
    (S.customerTimesheets||(S.customerTimesheets=[])).push(timesheet);
    const inv=createInvoice({soId:so.id,date:invDate,retPct:billing.ct.retPct,note});
    for(const part of billing.allocations){
      const log=S.logs.find(l=>l.id===part.id);
      (log.hourAllocations||=[]).push({hours:part.hours,invoice:inv.no});
      if(!remainingRentalHours(log))log.billedIn=inv.no;
    }
    billing.ct.units.forEach(cu=>{if(billing.returns.includes(cu.unitId))cu.demobBilled=true;if(billing.mobUnits.includes(cu.unitId))cu.mobBilled=true;});
    auditLog('rental billing',inv.no,billing.ct.id+' / '+timesheet.no);
    return inv;
  });
}

/* ---------- utilisation ---------- */
function utilRows(from,to){
  const f=from||S.fyStart, t=to||today();
  const days=Math.round((new Date(t+'T00:00:00')-new Date(f+'T00:00:00'))/86400000)+1;
  const avail=days*shiftHours();
  return S.fleet.map(u=>{
    const logs=S.logs.filter(l=>l.unitId===u.id&&inRange(l.date,f,t));
    const used=r2(logs.reduce((s,l)=>s+l.hours,0));
    const onDays=new Set(logs.map(l=>l.date)).size;
    return {u,used,onDays,avail,util:avail?used/avail:0,unbilled:logs.filter(l=>!l.billedIn).length};
  });
}

/* ---------- rental: status helpers & dashboard card ---------- */
const onRentUnit=u=>{const c=S.contracts.find(x=>contractCovers(x,today())&&x.units.some(cu=>cu.unitId===u.id));return c?c.id:'';};
const serviceDue=u=>u.serviceInterval&&u.nextService&&u.meter>=u.nextService-0.01;
function rentalCard(){
  const t=today(), units=S.fleet.length, onRent=S.fleet.filter(u=>onRentUnit(u)).length;
  const first=(()=>{const d=new Date(t+'T00:00:00');d.setDate(1);return ymd(d);})();
  const ut=utilRows(first,t);
  const avgUtil=ut.length?ut.reduce((s,r)=>s+r.util,0)/ut.length:0;
  const unbilled=S.logs.filter(l=>!l.billedIn);
  const unApproved=unbilled.filter(l=>!l.approved).length;
  const due=S.fleet.filter(u=>fleetUnitAvailable(u)&&serviceDue(u)).length;
  const kpi=(l,v,c='',to='',sub='')=>`<div class="card kpi${to?' st-clickable':''}"${to?` role="button" tabindex="0" onclick="${to}" onkeydown="if(event.key==='Enter')${to}"`:''}><div class="l">${l}</div><div class="v ${c}">${v}</div>${sub?`<div class="st-kpi-sub">${sub}</div>`:''}</div>`;
  return `<h3>${ERPText.markupLabel("Rental & Trading Operations")}</h3><div class="kpis">
    ${kpi('Units on hire today',`${onRent} / ${units}`,'',"go('fleet','rental')",units?(onRent/units*100).toFixed(1)+'%':'')}
    ${kpi('Utilisation (month to date)',(avgUtil*100).toFixed(1)+'%','',"go('logs','rental')")}
    ${kpi('Logs awaiting approval',unApproved,unApproved?'bad':'',"go('logs','rental')")}
    ${kpi('Services due',due,due?'bad':'',"go('fleet','rental')")}
  </div>`;
}

/* ---------- fleet ---------- */
function saveUnit(event){
  event.preventDefault();
  if(!erpModuleWrite('rental'))return toast('Edit permission required',true);
  const fields=Object.fromEntries(new FormData(event.target));
  try{
    const existing=fields.unitId?unitById(fields.unitId):null;
    if(fields.unitId&&!existing)throw Error('Equipment unit not found.');
    atomicRun(()=>{
      const unit=addUnit(fields,existing);
      auditLog(existing?'edit':'create',unit.id,'Equipment '+unit.code);
    });
    draft.fleetEdit='';
    render();
    toast(existing?'Equipment updated':'Unit added');
  }catch(error){toast(error.message,true);}
  return false;
}
function fleetRowActions(unit){
  const id=esc(unit.id);
  const button=(handler,label)=>'<button type="button" class="ghost" data-id="'+id+'" onclick="'+handler+'(this.dataset.id)">'+esc(ERPText.text(label))+'</button>';
  return button('editFleetUnit','Edit')+
    (unit.status==='retired'?'':button('toggleFleetUnit',unit.active===false?'Reactivate':'Deactivate'))+
    (fleetUnitAvailable(unit)&&unit.serviceInterval?button('serviceDone','Service done'):'');
}
const FLEET_PAGE=25;
const FLEET_ST={available:['Available','متاحة','paid'],hire:['On hire','مؤجرة','partial'],booked:['Booked','محجوزة','open'],service:['Service due','تحتاج صيانة','bad'],inactive:['Inactive','موقوفة','open']};
const fleetView=()=>(ui.fleetView=ui.fleetView||{st:'',owner:'',cat:'',q:'',page:0});
// The customer a machine is with today: an active contract, or a live sales order line in its rental period.
function fleetHire(u,index){
  const d=(index||eqHistory()).get(u.id),b=d?.now||d?.next;
  return b?{customer:custById(b.customerId)?.name||'',to:b.to||'',future:!d.now}:null;
}
function fleetState(u,index){return eqState(u,(index||eqHistory()).get(u.id));}
function fleetCounts(index=eqHistory()){const n={'':S.fleet.length};for(const u of S.fleet){const k=fleetState(u,index);n[k]=(n[k]||0)+1;if(k!=='service'&&k!=='inactive'&&serviceDue(u))n.service=(n.service||0)+1;}return n;}
function fleetFiltered(index=eqHistory()){
  const fv=fleetView(),q=String(fv.q||'').trim().toLowerCase();
  return S.fleet.filter(u=>{
    if(fv.st==='service'){if(!fleetUnitAvailable(u)||!serviceDue(u))return false;}else if(fv.st&&fleetState(u,index)!==fv.st)return false;
    if(fv.cat&&u.category!==fv.cat)return false;
    const own=ERPEquipment.owner(S,u.id);
    if(fv.owner&&(fv.owner==='company'?own?.kind!=='company':fv.owner==='@subhire'?own?.kind!=='supplier':fv.owner==='@unassigned'?(own?.kind!=='supplier'||!!own.supplierId):own?.supplierId!==fv.owner))return false;
    if(!q)return true;
    const sup=own?.supplierId&&(S.suppliers||[]).find(x=>x.id===own.supplierId),hire=fleetHire(u,index);
    return [u.code,u.plate,u.serial,u.category,ERPText.text(u.category),u.make,u.model,u.capacity,sup?.name,hire?.customer].join(' ').toLowerCase().includes(q);
  }).sort((a,b)=>String(a.code).localeCompare(String(b.code)));
}
function fleetFilter(k,v){const fv=fleetView();fv[k]=k==='page'?Math.max(0,Number(v)||0):v;if(k!=='page'){fv.page=0;ui.fleetSel={};}render();}
// Search re-draws the list on each key and keeps the cursor in the box.
function fleetSearch(inp){const fv=fleetView(),pos=inp.selectionStart;if(fv.q!==inp.value)ui.fleetSel={};fv.q=inp.value;fv.page=0;render();
  const box=document.querySelector('#app [data-fleet-q]');if(box){box.focus();try{box.setSelectionRange(pos,pos);}catch{}}}
function vFleet(){
  const edit=unitById(draft.fleetEdit);
  const writable=erpModuleWrite('rental');
  const val=(key,fallback='')=>esc(edit?.[key]??fallback);
  const catOpts=RENT_CATS.map(c=>`<option value="${esc(c)}" ${edit?.category===c?'selected':''}>${esc(ERPText.text(c))}</option>`).join('');
  // Compact list (owner, 24 Dec 2026): one short row per machine, status chips with counts, owner and type filters,
  // a search over all machines and pages of 25.
  const index=eqHistory(),fv=fleetView(),list=fleetFiltered(index),pages=Math.max(1,Math.ceil(list.length/FLEET_PAGE));if(fv.page>=pages)fv.page=pages-1;
  const shown=list.slice(fv.page*FLEET_PAGE,(fv.page+1)*FLEET_PAGE),t=(en,ar)=>ERPText.language==='ar'?ar:en;
  const rows=shown.map(u=>{
    const st=fleetState(u,index),hire=fleetHire(u,index),own=ERPEquipment.owner(S,u.id),sup=own?.supplierId&&(S.suppliers||[]).find(x=>x.id===own.supplierId);
    const actions=writable?fleetRowActions(u):'';
    const type=[ERPText.text(u.category),[u.make,u.model,u.capacity].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
    const svc=u.serviceInterval?`<small class="muted"> · ${esc(t('meter','العداد'))} ${fmt(u.meter)} / ${fmt(u.nextService)}</small>`:'';
    return `<tr data-record-id="${esc(u.id)}"><td><b>${esc(u.code)}</b>${u.plate?` <small class="muted">· <bdi>${esc(u.plate)}</bdi></small>`:''}</td><td>${esc(type)}${svc}</td>
      <td>${esc(sup?sup.name:own?.kind==='company'?t('Company fleet','أسطول الشركة'):t('Supplier not set','المورد غير محدد'))}</td>
      <td>${hire?`${esc(hire.customer)}${hire.to?` <small class="muted">${esc(hire.future?t('booked until','محجوزة حتى'):t('until','حتى'))} <bdi>${esc(hire.to)}</bdi></small>`:''}`:'<span class="muted">—</span>'}</td>
      <td class="n">${u.monthRate?`${fmt(u.monthRate)}/${esc(t('mo','شهر'))} <small class="muted">(${fmt((Number(u.monthRate)||0)/260)}/${esc(t('h','س'))})</small>`:u.weekRate?esc(rentalRateText({rateBasis:'week',rateAmount:u.weekRate})):u.dayRate?esc(rentalRateText({rateBasis:'day',rateAmount:u.dayRate})):u.hourRate?`${fmt(u.hourRate)}/${esc(t('h','س'))}`:'—'}</td>
      <td><span class="pill ${FLEET_ST[st][2]}">${esc(t(FLEET_ST[st][0],FLEET_ST[st][1]))}</span>${eqMaintenance(u,index.get(u.id))}</td>
      <td><div class="inline">${actions}</div></td></tr>`;
  }).join('')||("<tr><td colspan=\"7\" class=\"muted\">"+(S.fleet.length?esc(t('No machines match.','لا توجد معدات مطابقة.')):ERPText.markupLabel("No units yet"))+"</td></tr>");
  const counts=fleetCounts(index),chip=(k,en,ar)=>`<button type="button" class="${fv.st===k?'':'ghost'}" data-fleet-chip="${k}" onclick="fleetFilter('st','${k}')">${esc(t(en,ar))} <b>${counts[k]||0}</b></button>`;
  const owners=[['','All owners','كل الملاك'],['company','Company fleet','أسطول الشركة'],['@subhire','All sub-hired','كل المعدات المستأجرة'],['@unassigned','Supplier not set','المورد غير محدد'],...[...new Set(S.fleet.map(u=>ERPEquipment.owner(S,u.id)?.supplierId).filter(Boolean))].map(id=>[id,(S.suppliers||[]).find(x=>x.id===id)?.name||id,(S.suppliers||[]).find(x=>x.id===id)?.name||id])];
  const cats=[...new Set(S.fleet.map(u=>u.category).filter(Boolean))].sort();
  const tools=`<div class="fleet-tools"><div class="actions" data-fleet-chips>${chip('','All','الكل')}${chip('available','Available','متاحة')}${chip('hire','On hire','مؤجرة')}${chip('booked','Booked','محجوزة')}${chip('service','Service alerts','تنبيهات الصيانة')}${chip('inactive','Inactive','موقوفة')}</div>
    <div class="actions"><input type="search" data-fleet-q value="${esc(fv.q)}" placeholder="${esc(t('Search code, plate, type, owner or customer','ابحث بالرمز أو اللوحة أو النوع أو المالك أو العميل'))}" oninput="fleetSearch(this)" style="min-width:260px">
    <select data-fleet-owner onchange="fleetFilter('owner',this.value)">${owners.map(([v,en,ar])=>`<option value="${esc(v)}" ${fv.owner===v?'selected':''}>${esc(t(en,ar))}</option>`).join('')}</select>
    <select data-fleet-cat onchange="fleetFilter('cat',this.value)"><option value="">${esc(t('All types','كل الأنواع'))}</option>${cats.map(c=>`<option value="${esc(c)}" ${fv.cat===c?'selected':''}>${esc(ERPText.text(c))}</option>`).join('')}</select>
    <span class="muted" data-fleet-range>${list.length?`${fv.page*FLEET_PAGE+1}–${Math.min(list.length,(fv.page+1)*FLEET_PAGE)} ${esc(t('of','من'))} ${list.length}`:'0'}</span>
    <button type="button" class="ghost" ${fv.page?'':'disabled'} onclick="fleetFilter('page',${fv.page-1})" aria-label="${esc(t('Previous','السابق'))}">‹</button><button type="button" class="ghost" ${fv.page<pages-1?'':'disabled'} onclick="fleetFilter('page',${fv.page+1})" aria-label="${esc(t('Next','التالي'))}">›</button></div></div>`;
  return `<h2>${ERPText.markupLabel("Fleet &amp; rate cards")}</h2>${rentalActions()}${typeof directoryIsAllowed==='function'&&directoryIsAllowed('fleet','write')?`<div class="directory-transfer-bar" data-transfer-directory="fleet"><button type="button" class="ghost" onclick="openDirectoryImport('fleet')">${directoryText('Import from file')}</button></div>`:''}
  ${writable?`<div class="card"><h3>${ERPText.text(edit?"Edit equipment unit":"Add equipment unit")}</h3>
    <form id="fleetUnitForm" onsubmit="return saveUnit(event)"><input type="hidden" name="unitId" value="${val("id")}"><div class="grid">
      <label>${ERPText.markupLabel("Unit code")}<input name="code" required placeholder="CR-150-01" value="${val("code")}"></label>
      <label>${ERPText.markupLabel("Category")}<select name="category">${catOpts}</select></label>
      <label>${ERPText.markupLabel("Make")}<input name="make" value="${val("make")}"></label><label>${ERPText.markupLabel("Model")}<input name="model" value="${val("model")}"></label>
      <label>${ERPText.markupLabel("Capacity")}<input name="capacity" placeholder="150 t" value="${val("capacity")}"></label>
      <label>${ERPText.markupLabel("Plate no.")}<input name="plate" value="${val("plate")}"></label><label>${ERPText.markupLabel("Serial no.")}<input name="serial" value="${val("serial")}"></label>
      <label>${ERPText.markupLabel("Ownership")}<select name="ownership" onchange="this.form.supplierId.disabled=this.value!=='subhire';this.form.querySelectorAll('[data-vendor-price]').forEach(x=>x.disabled=this.value!=='subhire')"><option value="company" ${edit&&edit.ownership!=='subhire'?'selected':''}>${ERPText.markupLabel("Company fleet")}</option><option value="subhire" ${!edit||edit.ownership==='subhire'?'selected':''}>${ERPText.markupLabel("Sub-hired from a supplier")}</option></select></label>
      <label>${ERPText.markupLabel("Supplier (owner)")}<select name="supplierId" ${!edit||edit.ownership==='subhire'?'':'disabled'}><option value="">${ERPText.markupLabel("Set by the first supplier PO")}</option>${(S.suppliers||[]).map(x=>`<option value="${esc(x.id)}" ${edit?.supplierId===x.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label>${ERPText.markupLabel("Current hour meter")}<input name="meter" type="number" step=".01" min="0" value="${val("meter", "0")}"></label>
      <h4 class="rentalSection">${rentalText("Rental rates · SAR","أسعار التأجير · ر.س")}</h4>
      <label>${ERPText.markupLabel("Hourly rate")}<input name="hourRate" type="number" step="0.01" min="0" value="${val("hourRate")}"></label>
      <label>${esc(rentalText('Daily rate (10 h)','السعر اليومي (10 س)'))}<input name="dayRate" type="number" step="0.01" min="0" value="${val("dayRate")}"></label>
      <label>${esc(rentalText('Weekly rate (60 h)','السعر الأسبوعي (60 س)'))}<input name="weekRate" type="number" step="0.01" min="0" value="${val("weekRate")}"></label>
      <label>${esc(rentalText('Monthly rate (260 h)','السعر الشهري (260 س)'))}<input name="monthRate" type="number" step="0.01" min="0" value="${val("monthRate")}"></label>
      ${rentalSeesVendorPrice()?`<h4 class="rentalSection">${rentalText('Vendor price · SAR (sub-hired machine, optional)','سعر المورد · ر.س (معدة مستأجرة، اختياري)')}</h4>
      <label>${esc(rentalText('Vendor price','سعر المورد'))}<input name="vendorRate" data-vendor-price type="number" step="0.01" min="0" ${!edit||edit.ownership==='subhire'?'':'disabled'} value="${val('vendorRate')}"></label>
      <label>${esc(rentalText('Vendor price is','سعر المورد'))}<select name="vendorBasis" data-vendor-price ${!edit||edit.ownership==='subhire'?'':'disabled'}>${rentalBasisOptions(edit?.vendorBasis||'month').replace(/<option value="custom".*?<\/option>/,'')}</select></label>`:''}

      <h4 class="rentalSection">${rentalText("Additional charges","الرسوم الإضافية")}</h4>
      <label>${ERPText.markupLabel("Operator rate / hr")}<input name="opRate" type="number" step="0.01" min="0" value="${val("opRate", "0")}"></label>
      <label>${ERPText.markupLabel("Standby rate / hr")}<input name="standbyRate" type="number" step="0.01" min="0" value="${val("standbyRate", "0")}"></label>
      <label>${ERPText.markupLabel("Fuel recharge / litre")}<input name="fuelRate" type="number" step="0.01" min="0" value="${val("fuelRate", "0")}"></label>
      <label>${ERPText.markupLabel("Mobilisation fee")}<input name="mobFee" type="number" step="0.01" min="0" value="${val("mobFee", "0")}"></label>
      <label>${ERPText.markupLabel("Service every (hours)")}<input name="serviceInterval" type="number" step="1" min="0" value="${val("serviceInterval", "250")}"></label>
    </div><div class="actions"><button>${ERPText.text(edit?"Save changes":"Add unit")}</button>
    ${edit?`<button type="button" class="ghost" onclick="closeFleetUnitEdit()">${ERPText.text("Cancel")}</button>`:''}</div></form></div>`:''}
  <div class="card">${tools}<table class="data rentalTable fleet-compact"><tr><th>${esc(t('Machine · plate','المعدة · اللوحة'))}</th><th>${esc(t('Type','النوع'))}</th><th>${esc(t('Owner','المالك'))}</th><th>${esc(t('With customer','لدى العميل'))}</th>
    <th class="n">${esc(t('Rental rate','سعر التأجير'))}</th><th>${ERPText.markupLabel("Status")}</th><th>${ERPText.text("Actions")}</th></tr>${rows}</table></div>`;
}

/* ---------- contracts ---------- */
function saveContract(e){e.preventDefault();if(!erpModuleWrite('rental'))return false;const f=Object.fromEntries(new FormData(e.target));
  try{addContract(f);save();render();toast('Contract created');}catch(err){toast(err.message,true);}return false;}
function saveContractUnit(e){e.preventDefault();if(!erpModuleWrite('rental'))return false;const f=Object.fromEntries(new FormData(e.target));
  try{atomicRun(()=>addContractUnit(f.contractId,f));render();toast('Unit added to contract');}catch(err){toast(err.message,true);}return false;}
function pickUnit(form){
  const u=unitById(form.unitId.value); if(!u) return;
  form.rate.value='';
  form.opRate.value=u.opRate; form.standbyRate.value=u.standbyRate;
  form.fuelRate.value=u.fuelRate; form.mobFee.value=u.mobFee;
}
function rentalRateEditable(c,cu){
 return erpModuleWrite('rental')&&c.status==='active'&&!cu.mobBilled&&!S.logs.some(l=>l.contractId===c.id&&l.unitId===cu.unitId&&l.billedIn);
}
const rentalRateFields=[
 ['rate','Rate','السعر'],
 ['opRate','Operator / hr','المشغل بالساعة'],['standbyRate','Standby / hr','الانتظار بالساعة'],
 ['fuelRate','Fuel / litre','الوقود باللتر'],['mobFee','Transport','النقل']
];
function rentalRateEditor(c,cu){
 if(!rentalRateEditable(c,cu))return '';
 return `<details class="rateEditor"><summary>${rentalText('Edit rates','تعديل الأسعار')}</summary>
 <form data-cid="${esc(c.id)}" data-unit="${esc(cu.unitId)}" onsubmit="return saveRentalRates(event)">
 ${rentalRateFields.map(([key,en,ar])=>`<label>${rentalText(en,ar)}<input type="number" min="${key==='rate'?0.01:0}" step="0.01" required name="${key}" value="${esc(cu[key]??0)}"></label>`).join('')}
 <div class="actions"><button>${ERPText.markupLabel('Save')}</button><button type="reset" class="ghost" onclick="this.closest('details').open=false">${ERPText.markupLabel('Cancel')}</button></div></form></details>`;
}
function saveRentalRates(e){
 e.preventDefault();
 const form=e.target,{cid,unit}=form.dataset;
 try{
  atomicRun(()=>{
   const c=S.contracts.find(x=>x.id===cid),cu=c?.units.find(x=>x.unitId===unit);
   if(!cu||!rentalRateEditable(c,cu))throw Error(rentalText('Rates locked','الأسعار مقفلة'));
   const values=Object.fromEntries(new FormData(form)),changes=[];
   for(const [key,en] of rentalRateFields){
    const v=r2(Number(values[key]));
    if(!Number.isFinite(v)||v<0||key==='rate'&&!v)throw Error(en);
    if(v!==cu[key])changes.push(en+' '+(cu[key]??0)+' → '+v);
    cu[key]=v;
   }
   if(changes.length)auditLog('rental rates',cid,unit+' · '+changes.join(', '));
  });
  render();toast(rentalText('Rates saved','تم حفظ الأسعار'));
 }catch(err){toast(err.message,true)}
 return false;
}
function returnEquipment(e){
 e.preventDefault();const f=e.target,{cid,unit}=f.dataset;
 const c=S.contracts.find(x=>x.id===cid),cu=c?.units.find(x=>x.unitId===unit);
 const date=f.elements.end.value,ref=f.elements.ref.value.trim();
 if(!cu||cu.offHireDate||!erpModuleWrite('rental')||!ref||!validDate(date)||date<c.startDate||date>today()||c.endDate&&date>c.endDate||S.logs.some(l=>l.contractId===cid&&l.unitId===unit&&l.date>date))return toast('Check return date, reference and later logs',true);
 cu.offHireDate=date;cu.returnRef=ref;auditLog('equipment returned',cid,unit+' '+date+' '+ref);save();render();
}
function vContracts(){
  const custOpts=partySelectOptions('cust');
  const ctOpts=S.contracts.filter(c=>c.status==='active').map(c=>`<option value="${c.id}">${c.id} · ${esc(custById(c.customerId)?.name||'')}</option>`).join('');
  const unitOpts=S.fleet.filter(fleetUnitAvailable).map(u=>`<option value="${u.id}">${esc(u.code)} · ${esc(u.category)}</option>`).join('');
  const rows=S.contracts.slice().reverse().map(c=>`<tr data-record-id="${esc(c.id)}"><td>${c.id}</td><td>${esc(custById(c.customerId)?.name||'')}</td><td>${esc(c.site)}</td>
    <td>${esc(c.soNo||c.po)||'—'}</td><td><bdi>${c.startDate}</bdi> → ${c.endDate?`<bdi>${c.endDate}</bdi>`:ERPText.text("open")}</td><td class="n">${c.retPct==null?'—':esc(c.retPct)+'%'}</td>
    <td>${c.units.map(cu=>{const u=unitById(cu.unitId);return `<div class="ct-unit"><b>${esc(u?.code)}</b>${u?.plate?` <small class="muted">${esc(u.plate)}</small>`:''} <span class="ct-rate">${rentalRateOf(cu)?esc(rentalRateText(cu).replace(/ \(÷ \d+\)$/,'')):esc(BASIS[cu.basis]+' '+fmt(cu.rate))}</span></div>${rentalRateEditor(c,cu)}${cu.offHireDate?esc(cu.offHireDate+' · '+cu.returnRef):erpModuleWrite('rental')&&c.status==='active'?`<details><summary>${rentalText('Off-hire','إنهاء التأجير')}</summary><form data-cid="${esc(c.id)}" data-unit="${esc(cu.unitId)}" onsubmit="returnEquipment(event);return false"><label>${rentalText('Return date','تاريخ الإرجاع')}<input name="end" type="date" required></label><label>${rentalText('Return note','سند الإرجاع')}<input name="ref" required></label><button>${rentalText('Confirm return','تأكيد الإرجاع')}</button></form></details>`:''}`;}).join('<br>')||'<span class="muted">no units</span>'}</td>
    <td><span class="pill ${c.status==='active'?'paid':'open'}">${esc(rentalText(c.status==='active'?'Active':c.status==='closed'?'Closed':String(c.status),c.status==='active'?'نشط':c.status==='closed'?'مغلق':String(c.status)))}</span>${canView('hbill')?`<button class="ghost" data-contract="${esc(c.id)}" onclick="openContractBilling(this.dataset.contract)">${rentalText('Billing','الفوترة')}</button>`:''}</td></tr>`).join('')
    ||'<tr><td colspan="8" class="muted">No contracts yet</td></tr>';
  return `<h2>${ERPText.markupLabel("Rental contracts")}</h2>${rentalActions()}
  ${erpModuleWrite('rental')?`<div class="card"><h3>${ERPText.markupLabel("New contract")}</h3>
    <form onsubmit="return saveContract(event)"><div class="grid">
      <label>${ERPText.markupLabel("Customer")}<select name="customerId" required><option value="">${ERPText.markupLabel("Select…")}</option>${custOpts}</select></label>
      <label>${ERPText.markupLabel("Site / project")}<input name="site" placeholder="Project or site name"></label>
      <label>${ERPText.markupLabel("PO / reference")}<input name="po" placeholder="${ERPText.markupLabel("Customer PO no.")}"></label>
      <label>${ERPText.markupLabel("Start date")}<input type="date" name="startDate" value="${today()}" required></label>
      <label>${ERPText.markupLabel("End date (blank = open)")}<input type="date" name="endDate"></label>
      <label>${ERPText.markupLabel("Retention %")}<input type="number" name="retPct" value="0" min="0" max="100" step="0.5"></label>
    </div><div class="actions"><button>${ERPText.markupLabel("Create contract")}</button></div></form></div>
  <div class="card"><h3>${ERPText.markupLabel("Add unit to contract")}</h3>
    <form id="ctUnitForm" onsubmit="return saveContractUnit(event)"><div class="grid">
      <label>${ERPText.markupLabel("Contract")}<select name="contractId" required><option value="">${ERPText.markupLabel("Select…")}</option>${ctOpts}</select></label>
      <label>${ERPText.markupLabel("Unit")}<select name="unitId" required onchange="pickUnit(this.form)"><option value="">${ERPText.markupLabel("Select…")}</option>${unitOpts}</select></label>
      <label>${ERPText.markupLabel("Billing basis")}<select name="basis" onchange="pickUnit(this.form)">${Object.entries(BASIS).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>${ERPText.markupLabel("Rate")}<input name="rate" type="number" step="0.01" min="0" required></label>

      <label>${ERPText.markupLabel("Operator rate / hr")}<input name="opRate" type="number" step="0.01" min="0" value="0"></label>
      <label>${ERPText.markupLabel("Standby rate / hr")}<input name="standbyRate" type="number" step="0.01" min="0" value="0"></label>
      <label>${ERPText.markupLabel("Fuel recharge / litre")}<input name="fuelRate" type="number" step="0.01" min="0" value="0"></label>
      <label>${rentalText('Demobilisation fee','رسوم الإرجاع')}<input name="demobFee" type="number" min="0" step=".01"></label>
      <label>${rentalText('Approved contract clause for extra hours','شرط العقد المعتمد للساعات الإضافية')}<input name="extraRef"></label>
      <label>${rentalText('Overtime / hr','الإضافي لكل ساعة')}<input name="overtimeRate" type="number" min="0" step=".01"></label>
      <label>${rentalText('Breakdown / hr','العطل لكل ساعة')}<input name="breakdownRate" type="number" min="0" step=".01"></label>
      <label>${ERPText.markupLabel("Mobilisation fee")}<input name="mobFee" type="number" step="0.01" min="0" value="0"></label>
    </div><div class="actions"><button>${ERPText.markupLabel("Add to contract")}</button></div></form></div>`:''}
  <div class="card"><table class="rentalTable"><tr><th>${ERPText.markupLabel("Contract")}</th><th>${ERPText.markupLabel("Customer")}</th><th>${ERPText.markupLabel("Site")}</th><th>${rentalText("Sales order / PO","أمر البيع / الشراء")}</th><th>${ERPText.markupLabel("Period")}</th><th class="n">${ERPText.markupLabel("Retention")}</th><th>${ERPText.markupLabel("Units &amp; rates")}</th><th>${ERPText.markupLabel("Status")}</th></tr>${rows}</table></div>`;
}

/* ---------- usage logs (equipment timesheets) ---------- */
function saveLog(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{ if(draft.logEdit){ let l; atomicRun(()=>{ l=updateLog(draft.logEdit,f); }); draft.logEdit=''; save(); render(); toast(`Log updated (${l.hours} hrs, ${l.contractId}) – approve it again before billing`); return false; }
    const l=addLog(f);save();render();toast(`Log saved (${l.hours} hrs, ${l.contractId})`);}catch(err){toast(err.message,true);}return false;}
/* Edit or delete a usage log that is not billed yet. An edited log must be approved again. */
function updateLog(id,d){
  const old=S.logs.find(x=>x.id===id); if(!old) throw new Error('Log not found');
  if(old.billedIn||old.hourAllocations?.length) throw new Error(`This log is already billed on ${old.billedIn} and cannot be changed`);
  const unitOld=unitById(old.unitId), wasLatest=unitOld&&old.meterEnd!=null&&Math.abs((unitOld.meter||0)-old.meterEnd)<0.01;
  S.logs.splice(S.logs.indexOf(old),1);
  if(wasLatest){ const others=S.logs.filter(l=>l.unitId===old.unitId&&l.meterEnd!=null).map(l=>l.meterEnd); unitOld.meter=others.length?Math.max(...others):(old.meterStart??unitOld.meter); }
  const l=addLog(d,{editing:true}); l.id=old.id; l.approved=false;
  auditLog('usage log',old.id,`Edited: ${old.date} ${old.hours}h → ${l.date} ${l.hours}h${old.approved?' (approval reset)':''}`);
  return l;
}
function editLog(id){ const l=S.logs.find(x=>x.id===id); if(!l) return; if(l.billedIn||l.hourAllocations?.length){ toast('This log is already billed and cannot be changed',true); return; }
  draft.logEdit=id; render(); document.getElementById('logForm')?.scrollIntoView({behavior:'smooth',block:'start'}); }
function cancelLogEdit(){ draft.logEdit=''; render(); }
function deleteLog(id){ const l=S.logs.find(x=>x.id===id); if(!l) return; if(l.billedIn||l.hourAllocations?.length){ toast('This log is already billed and cannot be deleted',true); return; }
  if(!confirm(`Delete the usage log of ${l.date} (${l.hours} hrs)?`)) return;
  atomicRun(()=>{ const u=unitById(l.unitId); S.logs.splice(S.logs.indexOf(l),1);
    if(u&&l.meterEnd!=null&&Math.abs((u.meter||0)-l.meterEnd)<0.01){ const others=S.logs.filter(x=>x.unitId===l.unitId&&x.meterEnd!=null).map(x=>x.meterEnd); u.meter=others.length?Math.max(...others):(l.meterStart??u.meter); }
    auditLog('usage log',l.id,`Deleted: ${l.date} ${l.hours}h`); });
  if(draft.logEdit===id) draft.logEdit=''; save(); render(); toast('Log deleted'); }
function approveOne(id){const n=approveLogs([id]);if(n){save();render();}}
// Filters on the operation logs (31 Dec 2026): status, machine and month, with the search.
let logPage=0,logTerm='',logF={st:'',unit:'',month:''};
function logResults(){
 const cust=l=>custById((S.contracts||[]).find(c=>c.id===l.contractId)?.customerId)?.name||'';
 return S.logs.filter(l=>!l.billedIn&&(!logTerm||[l.contractId,l.date,l.note,unitById(l.unitId)?.code,unitById(l.unitId)?.plate,cust(l)].join(' ').toLowerCase().includes(logTerm))
  &&(!logF.st||(logF.st==='approved')===!!l.approved)&&(!logF.unit||l.unitId===logF.unit)&&(!logF.month||String(l.date||'').startsWith(logF.month)))
  .map((l,i)=>[l,i]).sort((a,b)=>String(b[0].date).localeCompare(String(a[0].date))||b[1]-a[1]).map(x=>x[0]);
}
function approveAllVisible(){
  const ids=logResults().slice(logPage*50,logPage*50+50).filter(l=>!l.approved).map(l=>l.id);
  if(!ids.length||!confirm(rentalText('Approve visible logs','اعتماد السجلات الظاهرة')+' ('+ids.length+')?'))return;
  const n=approveLogs(ids); save(); render(); toast(`${n} log(s) approved`);
}
function vLogs(){
  const edU=draft.logEdit?(S.logs.find(x=>x.id===draft.logEdit)||{}).unitId:'';
  const unitOpts=S.fleet.filter(u=>fleetUnitAvailable(u)||u.id===edU||u.active===false&&u.status!=='retired'&&fleetBooking(u.id)).map(u=>`<option value="${u.id}" ${u.id===edU?'selected':''}>${esc(u.code)} · ${esc(u.category)}</option>`).join('');
  const list=logResults();logPage=Math.min(logPage,Math.max(0,Math.ceil(list.length/50)-1));
  const rows=list.slice(logPage*50,logPage*50+50).map(l=>{
    const u=unitById(l.unitId), c=S.contracts.find(x=>x.id===l.contractId);
    return `<tr data-record-id="${esc(l.id)}"><td><bdi>${l.date}</bdi></td><td><b>${esc(u?.code)}</b>${u?.plate?`<small class="muted" style="display:block">${esc(u.plate)}</small>`:''}</td><td>${esc(custById(c?.customerId)?.name||'—')}<small class="muted" style="display:block">${esc(l.contractId||'')}</small></td>
      <td class="n">${fmt(l.hours)}</td><td class="n">${l.overtimeHours?fmt(l.overtimeHours):''}</td><td class="n">${l.standbyHours?fmt(l.standbyHours):''}</td><td class="n">${l.fuelLiters?fmt(l.fuelLiters):''}</td>
      <td>${l.operator?ERPText.text("Yes"):ERPText.text("No")}</td><td>${esc(l.note)}</td>
      <td>${l.approved?("<span class=\"pill paid\">"+ERPText.markupLabel("Approved")+"</span>"):'<button class="ghost" onclick="approveOne(\''+l.id+'\')">Approve</button>'}</td>
      <td class="inline"><button class="ghost" onclick="editLog('${l.id}')">${ERPText.markupLabel("Edit")}</button> <button class="ghost btn-del" onclick="deleteLog('${l.id}')">${ERPText.markupLabel("Delete")}</button></td></tr>`;
  }).join('')||'<tr><td colspan="11" class="muted">No unbilled logs</td></tr>';
  const ed=draft.logEdit?S.logs.find(x=>x.id===draft.logEdit&&!x.billedIn):null;
  const V=k=>ed&&ed[k]!=null&&ed[k]!==0?esc(String(ed[k])):'';
  return `<h2>${ERPText.markupLabel("Equipment Timesheets")}</h2>${rentalActions()}
  <div class="card" id="logForm"><h3>${ed?'Edit usage log of '+esc(ed.date):ERPText.text("Log daily usage")}</h3>
    <form onsubmit="return saveLog(event)"><div class="grid">
      <label>${ERPText.markupLabel("Date")}<input type="date" name="date" value="${ed?ed.date:today()}" required></label>
      <label>${ERPText.markupLabel("Unit")}<select name="unitId" required><option value="">${ERPText.markupLabel("Select…")}</option>${unitOpts}</select></label>
      <label>${ERPText.markupLabel("Hour meter start")}<input name="meterStart" type="number" step="0.1" min="0" value="${ed&&ed.meterStart!=null?ed.meterStart:''}"></label>
      <label>${ERPText.markupLabel("Hour meter end")}<input name="meterEnd" type="number" step="0.1" min="0" value="${ed&&ed.meterEnd!=null?ed.meterEnd:''}"></label>
      <label>…or hours worked<input name="hours" type="number" step="0.5" min="0" value="${ed&&ed.meterStart==null?V('hours'):''}"></label>
      <label>${rentalText('Overtime hours','الساعات الإضافية')}<input type="number" name="overtimeHours" min="0" step=".01" value="${V('overtimeHours')}"></label>
      <label>${rentalText('Breakdown hours','ساعات التعطل')}<input type="number" name="breakdownHours" min="0" step=".01" value="${V('breakdownHours')}"></label>
      <label>${ERPText.markupLabel("Standby hours")}<input name="standbyHours" type="number" step="0.5" min="0" value="${V('standbyHours')}"></label>
      <label>${ERPText.markupLabel("Fuel issued (litres)")}<input name="fuelLiters" type="number" step="0.1" min="0" value="${V('fuelLiters')}"></label>
      <label>${ERPText.markupLabel("Operator provided?")}<select name="operator"><option value="no">${ERPText.markupLabel("No")}</option><option value="yes" ${ed&&ed.operator?'selected':''}>${ERPText.markupLabel("Yes")}</option></select></label>
      <label>${ERPText.markupLabel("Note")}<input name="note" value="${ed?esc(ed.note||''):''}"></label>
    </div><div class="actions"><button>${ed?ERPText.text("Save changes"):'Save log'}</button>${ed?("<button type=\"button\" class=\"ghost\" onclick=\"cancelLogEdit()\">"+ERPText.markupLabel("Cancel")+"</button><span class=\"muted\"></span>"):''}</div></form></div>
  <div class="card">${(()=>{const all=logResults(),sum=k=>all.reduce((n,l)=>n+(Number(l[k])||0),0),pend=all.filter(l=>!l.approved).length;
    return `<div class="log-sum"><span><b>${all.length}</b> ${rentalText('logs','سجل')}</span><span><b>${fmt(sum('hours'))}</b> ${rentalText('hours','ساعة')}</span><span><b>${fmt(sum('overtimeHours'))}</b> ${rentalText('overtime','إضافي')}</span><span><b>${fmt(sum('standbyHours'))}</b> ${rentalText('standby','انتظار')}</span><span><b>${fmt(sum('fuelLiters'))}</b> ${rentalText('fuel L','وقود لتر')}</span><span class="${pend?'log-pend':''}"><b>${pend}</b> ${rentalText('awaiting approval','بانتظار الاعتماد')}</span></div>`;})()}
    <div class="bar log-bar">
    <input type="search" onchange="logTerm=this.value.trim().toLowerCase();logPage=0;render()" value="${esc(logTerm)}" placeholder="${rentalText('Search machine, customer, contract or note','ابحث بالمعدة أو العميل أو العقد أو الملاحظة')}">
    <select aria-label="${rentalText('Status','الحالة')}" onchange="logF.st=this.value;logPage=0;render()"><option value="">${rentalText('All statuses','كل الحالات')}</option><option value="pending" ${logF.st==='pending'?'selected':''}>${rentalText('Awaiting approval','بانتظار الاعتماد')}</option><option value="approved" ${logF.st==='approved'?'selected':''}>${rentalText('Approved','معتمد')}</option></select>
    <select aria-label="${rentalText('Machine','المعدة')}" onchange="logF.unit=this.value;logPage=0;render()"><option value="">${rentalText('All machines','كل المعدات')}</option>${[...new Set(S.logs.map(l=>l.unitId))].map(id=>unitById(id)).filter(Boolean).map(u=>`<option value="${esc(u.id)}" ${logF.unit===u.id?'selected':''}>${esc(u.code)}${u.plate?' · '+esc(u.plate):''}</option>`).join('')}</select>
    <input type="month" aria-label="${rentalText('Month','الشهر')}" value="${esc(logF.month)}" onchange="logF.month=this.value;logPage=0;render()">
    <button class="ghost" onclick="approveAllVisible()">${rentalText("Approve visible logs","اعتماد السجلات الظاهرة")}</button>
    <button class="ghost" onclick="logPage--;render()" ${logPage?'':'disabled'}>‹</button>
    <bdi>${logPage+1} / ${Math.max(1,Math.ceil(list.length/50))}</bdi>
    <button class="ghost" onclick="logPage++;render()" ${(logPage+1)*50>=list.length?'disabled':''}>›</button></div>
    <table class="data rentalTable"><tr><th>${ERPText.markupLabel("Date")}</th><th>${rentalText("Machine","المعدة")}</th><th>${rentalText("Customer / contract","العميل / العقد")}</th><th class="n">${ERPText.markupLabel("Hours")}</th><th class="n">${rentalText("Overtime","إضافي")}</th><th class="n">${ERPText.markupLabel("Standby")}</th><th class="n">${ERPText.markupLabel("Fuel L")}</th><th>${ERPText.markupLabel("Operator")}</th><th>${ERPText.markupLabel("Note")}</th><th>${rentalText("Status","الحالة")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${rows}</table></div>`;
}

/* ---------- hourly billing: preview and issue ---------- */
const rentalText=(en,ar)=>document.documentElement?.lang==='ar'?ar:en;
const emptyRentalBill=()=>({cid:'',from:'',to:'',date:'',cpo:'',includeMob:true});
let billSel=emptyRentalBill(),billUndo=[];
function changeRentalPeriod(next){
 billUndo.push(billSel);if(billUndo.length>20)billUndo.shift();
 billSel=next;render();
}
function billChange(f,target){
 if(target?.name==='date'&&target.value&&validDate(target.value)){
  billUndo.push(billSel);if(billUndo.length>20)billUndo.shift();
  billSel={...billSel,date:target.value};return;
 }
 const d=Object.fromEntries(new FormData(f)),changed=billSel.cid!==d.cid;
 changeRentalPeriod({limits:changed||['from','to'].includes(target?.name)?{}:billSel.limits,cid:d.cid||'',from:d.from||'',to:d.to||'',date:d.date||today(),cpo:changed?'':d.cpo||'',includeMob:changed||!f.elements.includeMob||f.elements.includeMob.checked});
}
function openContractBilling(id){
 billUndo=[];billSel={...emptyRentalBill(),cid:id};go('hbill','rental');
}
function rentalActions(){
 // The rental screens are reached from the menu; the extra links above each list (and the obsolete customer PO link)
 // were removed (owner, 31 Dec 2026).
 return '';
 const t=rentalText;
 return '<div class="actions rentalActions">'+[['fleet','Fleet','المعدات'],['contracts','Rental contracts','عقود التأجير'],['logs','Equipment timesheets','سجلات التشغيل'],['cpo','Customer POs','أوامر العميل'],['hbill','Hourly billing','الفوترة بالساعة']].filter(([key])=>canView(key)&&key!==view&&(!['contracts','fleet','hbill'].includes(view)||['logs','cpo'].includes(key))).map(([key,en,ar])=>`<button type="button" class="ghost" onclick="go('${key}')">${t(en,ar)}</button>`).join('')+'</div>';
}
function issueBillNow(e){
  e.preventDefault();
  const f=new FormData(e.target);
  try{const inv=issueBill(billSel.cid,billSel.from||null,billSel.to||null,billSel.date||today(),billSel.cpo,f.getAll('poLine'),f.get('acceptance'),billSel.includeMob,billSel.limits);billUndo=[];billSel=emptyRentalBill();
    render();toast(`Invoice ${inv.no} issued`);}catch(err){toast(err.message,true);}
  return false;
}
function vBilling(){
  const t=rentalText;
  const ctOpts=S.contracts.map(c=>`<option value="${c.id}" ${c.id===billSel.cid?'selected':''}>${c.id} · ${esc(custById(c.customerId)?.name||'')}</option>`).join('');
  const billCt=S.contracts.find(c=>c.id===billSel.cid);
  const cpoBillOpts=billCt?S.customerPos.filter(p=>p.customerId===billCt.customerId&&p.kind==='service'&&cpoHasOpen(p))
    .map(p=>`<option value="${p.id}" ${p.id===billSel.cpo?'selected':''}>${esc(p.custPoNo)} (${p.no})</option>`).join(''):'';
  const po=S.customerPos.find(p=>p.id===billSel.cpo&&p.customerId===billCt?.customerId&&p.kind==='service'&&cpoHasOpen(p));
  let preview='',submit='',status=t('Select contract','اختر العقد');
  if(billSel.cid){
    try{
      const b=buildBill(billSel.cid,billSel.from||null,billSel.to||null,billSel.includeMob,billSel.limits);
      const mapped=rentalBillingAllowed()&&po&&b.lines.length;
      const options=b.lines.map(line=>mapped?rentalBillOrderLines(po,line):[]);
      const ready=mapped&&options.every(list=>list.length);
      const rows=b.lines.map((l,i)=>`<tr><td>${esc(l.desc)}</td><td>${l.account}</td><td class="n">${fmt(l.qty)} ${esc(l.unit)}</td><td class="n">${fmt(l.price)}</td><td class="n">${fmt(l.qty*l.price)}</td>${mapped?`<td><select name="poLine" aria-label="Customer PO line for ${esc(l.desc)}" required><option value="">${ERPText.markupLabel("Select…")}</option>${options[i].map(x=>`<option value="${esc(x.id)}" ${options[i].length===1?'selected':''}>${esc(x.desc)} (${fmt(cpoRemaining(x))} remaining)</option>`).join('')}</select></td>`:''}</tr>`).join('')
        ||'<tr><td colspan="5" class="muted">Nothing approved and unbilled in this period.</td></tr>';
      preview=b.available.map(x=>`<label>${esc(x.code)} · ${t('Hours to invoice','ساعات الفوترة')} / ${fmt(x.max)}<input type="number" step="0.01" min="0" max="${x.max}" value="${x.hours}" data-unit="${esc(x.id)}" onchange="if(this.reportValidity())changeRentalPeriod({...billSel,limits:{...billSel.limits,[this.dataset.unit]:Number(this.value)}})"></label>`).join('')+`<table class="rentalTable"><tr><th>${ERPText.markupLabel("Line")}</th><th>${ERPText.markupLabel("Account")}</th><th class="n">${ERPText.markupLabel("Qty")}</th><th class="n">${ERPText.markupLabel("Rate")}</th><th class="n">${ERPText.markupLabel("Amount")}</th>${mapped?("<th>"+ERPText.markupLabel("Customer PO line")+"</th>"):''}</tr>${rows}
        <tr class="tot"><td colspan="4">${ERPText.markupLabel("Subtotal (excl. VAT)")}</td><td class="n">${fmt(b.net)}</td></tr>
        <tr class="tot"><td colspan="4">VAT 15%</td><td class="n">${fmt(b.vat)}</td></tr>
        <tr class="tot"><td colspan="4">${ERPText.markupLabel("Total")}</td><td class="n">${fmt(b.total)}</td></tr></table>
        <div class="rentalTotals"><span>${t('Approved logs','السجلات المعتمدة')} <b>${b.logIds.length}</b></span><span>${t('Transport fees','رسوم النقل')} <b>${b.mobUnits.length+b.returns.length}</b></span></div>`;
      status=!rentalBillingAllowed()?t('View only','عرض فقط'):!b.lines.length?t('No billable items','لا توجد بنود للفوترة'):!po?(cpoBillOpts?t('Select service PO','اختر أمر الخدمات'):t('No open service PO','لا يوجد أمر خدمات مفتوح')):!ready?t('Unmatched PO lines','بنود غير مطابقة للأمر'):t('Ready for acceptance','جاهز لإدخال القبول');
      if(ready)submit=`<div class="actions"><label>${ERPText.markupLabel('Customer acceptance reference')}<input name="acceptance" required maxlength="120"></label><button>${b.logIds.length?ERPText.markupLabel("Issue invoice from approved logs"):t("Invoice transport fees","فوترة رسوم النقل")}</button></div>`;
      else submit=`<button disabled>${t('Issue invoice','إصدار الفاتورة')}</button>`;
    }catch(err){status=t("Invalid period","فترة غير صالحة");preview=`<p class="bad">${esc(err.message)}</p>`;}
  }
  return `<h2>${ERPText.markupLabel("Hourly billing")}</h2>
  ${rentalActions()}
  ${billCt&&canView('contracts')?`<button class="ghost" data-id="${esc(billCt.id)}" onclick="recordJump('contracts',this.dataset.id)">${esc(t('Open contract','فتح العقد'))} · ${esc(billCt.id)}</button>`:''}
  <div class="card rentalBill"><div class="bar"><h3>${ERPText.markupLabel("Bill period")}</h3><span class="pill">${status}</span><button class="ghost" onclick="billSel=billUndo.pop();render()" ${billUndo.length?'':'disabled'}>${t('Undo','تراجع')}</button><button class="ghost" onclick="changeRentalPeriod(emptyRentalBill())">${t('Reset','إعادة ضبط')}</button></div>
    <form class="grid" onsubmit="return false" onchange="billChange(this,event.target)">
      <label>${ERPText.markupLabel("Contract")}<select name="cid"><option value="">${ERPText.markupLabel("Select…")}</option>${ctOpts}</select></label>
      <label>${ERPText.markupLabel("Customer PO (required)")}<select name="cpo" ${cpoBillOpts?'':'disabled'}><option value="">${cpoBillOpts?ERPText.text('Select…'):'—'}</option>${cpoBillOpts}</select></label>
      <label>${ERPText.markupLabel("From")}<input type="date" name="from" value="${billSel.from}"></label>
      <label>${ERPText.markupLabel("To")}<input type="date" name="to" value="${billSel.to}"></label>
      <label>${ERPText.markupLabel("Invoice date")}<input type="date" name="date" value="${billSel.date||today()}"></label>
      ${billCt?.units.some(u=>u.mobFee>0&&!u.mobBilled||u.demobFee>0&&!u.demobBilled)?`<label class="rentalCheck"><input type="checkbox" name="includeMob" ${billSel.includeMob?'checked':''}>${t('Include transport fees','تضمين رسوم النقل')}</label>`:''}
    </form></div>
  ${billCt?`<div class="card rentalPreview"><h3>${ERPText.markupLabel("Preview")}</h3><form onsubmit="return issueBillNow(event)"><div class="rentalScroll">${preview}</div>${submit}</form></div>`:''}`;
}

/* ---------- lock date & rental report helpers ---------- */
function lockCard(){
  const s=S.settings||{};
  const f=(n,l,v)=>`<label>${l}<input type="date" name="${n}" value="${v||''}"></label>`;
  return `<div class="card" id="sec-locks"><h3>${ERPText.markupLabel("Period locks")}</h3>
    <form onsubmit="return saveLock(event)"><div class="grid">
      ${f('lockDate','Global lock – all entries on or before',s.lockDate)}
      ${f('salesLock','Sales lock – invoices, credit notes',s.salesLock)}
      ${f('purchaseLock','Purchase lock – bills and supplier payments',s.purchaseLock)}
      ${f('taxLock','Tax return lock – invoices, credit notes, bills',s.taxLock)}
    </div><div class="actions"><button>${ERPText.markupLabel("Save locks")}</button></div>
    <p class="muted">Blank = no lock. A lock blocks new postings of its type dated on or before its date.</p></form></div>`;
}
function saveLock(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{ atomicRun(()=>{ const old=S.settings||{}; const next={lockDate:f.lockDate||'',salesLock:f.salesLock||'',purchaseLock:f.purchaseLock||'',taxLock:f.taxLock||''};
    const names={lockDate:'Global lock',salesLock:'Sales lock',purchaseLock:'Purchase lock',taxLock:'Tax lock'};
    Object.keys(names).forEach(k=>{ if(old[k]&&next[k]<old[k]) throw new Error(`${names[k]} cannot move back from ${old[k]} to ${next[k]||'nothing'}; periods can only be locked further forward`); });
    S.settings={...S.settings,...next}; auditLog('lock','settings',JSON.stringify(next)); });
    save(); render(); toast('Locks saved'); }catch(err){toast(err.message,true);}
  return false;}
function rUtil(from,to){
  const rows=utilRows(from,to).map(r=>`<tr><td>${esc(r.u.code)}</td><td>${esc(r.u.category)}</td><td class="n">${fmt(r.used)}</td>
    <td class="n">${r.onDays}</td><td class="n">${fmt(r.avail)}</td><td class="n">${(r.util*100).toFixed(1)}%</td><td class="n">${r.unbilled}</td></tr>`).join('')
    ||'<tr><td colspan="7" class="muted">No units</td></tr>';
  return `<table><tr><th>${ERPText.markupLabel("Unit")}</th><th>${ERPText.markupLabel("Category")}</th><th class="n">${ERPText.markupLabel("Hours used")}</th><th class="n">${ERPText.markupLabel("Days on hire")}</th>
    <th class="n">${ERPText.markupLabel("Available hours")}</th><th class="n">${ERPText.markupLabel("Utilisation")}</th><th class="n">${ERPText.markupLabel("Unbilled logs")}</th></tr>${rows}</table>
    <p class="muted">Available hours = days in period × shift hours per day (${shiftHours()} h, set in Company &amp; data).</p>`;
}

/* ---------- module coverage (from the Odoo module list supplied) ---------- */
const MODULE_MAP=[
 ['account','Invoicing','Included','Sales invoices (tax & simplified), credit notes, receipts, supplier bills, journal, VAT return.'],
 ['om_account_accountant / base_accounting_kit','Accounting, financial reports, follow-up, fixed assets','Partly','Core ledger and reports plus Finance Operations: CSV bank reconciliation, customer/supplier statement comparison, clickable report drill-down, Excel exports and audit trail export. Finance Operations includes a staged close-pack workflow with preparer, independent review, manager approval and period lock. Cloud close approvals use authenticated role separation.'],
 ['accounting_excel_reports / om_dynamic_reports','Excel & PDF accounting reports','Included','Trial balance, income statement, balance sheet and general ledger can be printed or exported as XLSX; table-level Excel exports are also available where supported.'],
 ['sale_management','Quotations to invoices','Included','Equipment and material quotations, customer POs, sales orders, delivery and service evidence, and invoicing.'],
 ['purchase','Purchase orders','Included','Requests, RFQs, supplier orders, receipts, timesheets, supplier bills and payments.'],
 ['contacts','Address book','Included','Customers and suppliers with VAT numbers, terms and statements.'],
 ['timesheet_grid','Time & cost tracking','Included','Equipment usage logs with hour meters, standby hours, fuel and approval before billing.'],
 ['maintenance','Equipment maintenance','Partly','Service due alerts by hour meter. Maintenance request workflow not yet.'],
 ['zatca_integration','ZATCA e-invoicing','Partly','UBL XML, hash chain, Phase 1 QR. Fatoora onboarding, clearance and reporting not built.'],
 ['odoie_sar_symbol','SAR currency','Included','All amounts in SAR.'],
 ['saq / saq_invoice','Report header and footer','Included','Your letterhead on invoices, credit notes, statements and letters.'],
 ['odoo_custom_dashboard / custom_seasafe_dashboard','Dashboards','Included','Finance and rental KPIs on the dashboard.'],
 ['project','Projects','Partly','Project records and manual journal-line analytic tagging are included, with budget-vs-actual reporting. Task management and automated allocation rules are not included.'],
 ['stock / repair','Inventory: multi-warehouse & bin tracking','Partly','Several warehouses with stock by location, default warehouse per sales invoice, transfers between warehouses. Bin or shelf locations within a warehouse are not modelled.'],
 ['stock / repair','Inventory: units of measure (UoM) conversion','Included','Alternate units per product (for example BOX = 12 base units) used on receipts, issues, transfers, counts, bills and invoices.'],
 ['stock / repair','Inventory: batch, lot & serial tracking','Included','Lot or batch numbers with expiry dates, serial numbers per unit, and MTC / SDS / CoC certificate type and number recorded per lot. Certificate files are referenced, not stored.'],
 ['stock / repair','Inventory: barcode & mobile scanning','Partly','Barcode per product with USB or Bluetooth scanner entry (type then Enter) and camera scanning in Chrome or Edge. No native mobile app.'],
 ['stock / repair','Inventory: valuation & reorder alerts','Included','Weighted-average or FIFO costing, minimum stock with suggested order quantity, expiry alerts, and a reconciliation of stock value to the ledger.'],
 ['hr_expense','Staff expenses','Included','Employee expense claims and payment tracking.'],
 ['crm','Leads & opportunities','Partly','Pipeline of leads and opportunities with stages, follow-up dates and links to customers and quotations. No automatic email or call logging.'],
 ['industry_fsm / taqnix_field_service','Field service','Not yet','Planned: site visits and technician jobs.'],
 ['hr_payroll / hr_payroll_community / om_hr_payroll','Payroll','Included','Payroll and salary payments, GOSI configuration, WPS review export and end-of-service estimates.'],
];
const MODULE_OUT_OF_SCOPE='Not needed for a rental finance system: '+[
 'Website, eCommerce, Point of Sale and restaurant POS, mass mailing, SMS marketing, live chat, events, eLearning, surveys, social marketing, marketing automation, marketing card, email marketing, lunch, Discuss, Calendar, To-Do, Knowledge, Sign, Helpdesk, Subscriptions, Appointments, Planning, Manufacturing, PLM, quality control, Amazon connector, cash-on-delivery, Umrah marketplace, real estate (3 modules), RTO exam preparation, NEETPrep, Taqnix app builder / app designs / app studio / mobile API / gateway / WhatsApp widget / resume builder, B2B logistics marketplace, Owl tutorial, training, JobMaster, MahirFix, data recycle, Spiffy backend theme, Studio, timesheets Uninstallable core modules.'
].join('');
const MODULE_HR='Staff modules (not part of this build): HR, attendance, time off, recruitment, skills, appraisal, employee transfer, HR reminders, resignations, HR dashboard, Open HRMS core, loans, Odoo Employees, expenses for HR.';
function vModules(){
  const badge=s=>`<span class="pill ${s==='Included'?'paid':s==='Partly'?'partial':'open'}">${s}</span>`;
  const rows=MODULE_MAP.map(([m,f,s,n])=>`<tr><td>${esc(m)}</td><td>${esc(f)}</td><td>${badge(s)}</td><td>${esc(n)}</td></tr>`).join('');
  return `<h2>${ERPText.markupLabel("Module coverage")}</h2>
  <div class="card"><table class="data"><tr><th>Odoo module(s)</th><th>${ERPText.markupLabel("Function")}</th><th>Status here</th><th>${ERPText.markupLabel("Notes")}</th></tr>${rows}</table></div>
  <div class="card"><p class="muted">${esc(MODULE_OUT_OF_SCOPE)}</p><p class="muted">${esc(MODULE_HR)}</p></div>`;
}

