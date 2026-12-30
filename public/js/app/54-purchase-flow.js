/* Sales, purchase and invoice update (24 Dec 2026), stage 4: purchase order and vendor bill.
   - Confirming a sales order creates one draft purchase order per supplier for its equipment lines: the supplier is the
     owner of the machine (owner's rule: material is not tied to a supplier, so material orders are made in Purchase).
     The price is the vendor price saved on the machine (27 Dec 2026), else the last purchase price of the same machine;
     a supplier price is needed to confirm. A sub-hired machine without a supplier uses the product's default vendor.
   - A purchase order made in Purchase can be linked to one sales order (each product needs a free line with the same
     product on the order) and unlinked until a vendor bill is posted, only when it was linked this way.
   - Lines show Quantity, Billed and To bill. On a confirmed order the quantity can be raised by hand; it cannot go below
     what is billed, received or allocated. Approved supplier timesheet hours raise it (they replace typed hours: the
     quantity becomes at least the approved hours, nothing is added twice). Customer hours are never copied here.
   - Tabs: Order Lines, Vendor Bills, Supplier Timesheets (equipment), Other Info.
   - A vendor bill is posted only with the vendor's invoice file and number; the same vendor invoice number cannot be
     posted twice (already enforced); a different vendor total asks before posting; a posted bill keeps one file. */
const puT=(en,ar)=>typeof soT==='function'?soT(en,ar):en;
const puLive=d=>typeof wfNotCancelled==='function'?wfNotCancelled(d):d&&d.status!=='cancelled';
const puSoLine=id=>{for(const s of S.salesOrders||[])for(const l of s.lines||[])if(l.id===id)return [s,l];return [];};
function puIsEquipment(p){return ['equipment','service'].includes(p?.kind)||(p?.lines||[]).some(l=>l.unitId||puSoLine(l.soLineId)[1]?.unitId);}
const puUnitOf=l=>l.unitId||puSoLine(l.soLineId)[1]?.unitId||'';
function puRecalc(p){
  for(const l of p.lines||[]){l.net=r2(soNum(l.qty)*soNum(l.price));l.vat=r2(l.net*(CATRATE[l.cat]??0));}
  p.net=r2((p.lines||[]).reduce((n,l)=>n+l.net,0));p.vat=r2((p.lines||[]).reduce((n,l)=>n+l.vat,0));p.total=r2(p.net+p.vat);
}
function puHistory(p,text){(p.notes||(p.notes=[])).push({at:new Date().toISOString(),by:window.ERPCloud?.state?.user?.name||window.ERPCloud?.state?.user?.username||'',text});}
// Hours of approved supplier timesheets allocated to a line, and everything that already uses the line.
const puApproved=(p,l)=>(S.supplierTimesheets||[]).filter(t=>t.poId===p.id&&puLive(t)&&docStatus(t)==='approved').flatMap(t=>t.poAllocations||[]).filter(a=>a.poLineId===l.id).reduce((n,a)=>n+soNum(a.qty),0);
const puFloor=(p,l)=>q4(Math.max(soNum(l.billedQty),typeof wfUsage==='function'?wfUsage('po',p,l):0,(typeof g1PoLineReceived==='function'?g1PoLineReceived(l.id):0)+puApproved(p,l)));

/* ---- automatic draft purchase orders ---- */
// The last price of a machine from this supplier, with its monthly or other rate when it had one.
function puLastPrice(unitId,supplierId){
  const hits=(S.purchaseOrders||[]).filter(p=>p.supplierId===supplierId&&puLive(p)).flatMap(p=>(p.lines||[]).filter(l=>puUnitOf(l)===unitId&&soNum(l.price)>0).map(l=>({date:p.date||'',price:l.price,...lineRate(l)})));
  const {date,...last}=hits.sort((a,b)=>String(a.date).localeCompare(String(b.date))).at(-1)||{price:0};if(last.monthRate)last.price=r6(last.monthRate/RENTAL_MONTH_HOURS);else if(last.rateAmount)last.price=r6(last.rateAmount/last.rateHours);
  return last;
}
// The machine's vendor price for one unit of the line: hours, or the hours of a day, week or month.
function puVendorPrice(unitId,unit){
  const v=rentalVendorRate((S.fleet||[]).find(x=>x.id===unitId));if(!v)return {price:0};
  const u=String(unit||'HR').toUpperCase(),each={DAY:10,D:10,WEEK:60,WK:60,MONTH:260,MO:260,MON:260}[u]||(wfHourly({unit:u})?1:0);if(!each)return {price:0};
  const price=r6(v.rateAmount/rentalHours(v.rateBasis)*each);
  return each===1?{price,...v}:{price};
}
// Sub-hire cost account for an equipment line: the product's expense account, else "Rental Equipment Cost".
function puSubhireAccount(itemId){
  const it=itemId&&(S.items||[]).find(x=>x.id===itemId),ok=c=>{const a=c&&acc(c);return a&&a.type==='expense'&&a.active!==false?c:'';};
  return ok(it?.expenseAccount)||ok((S.coa||[]).find(a=>/rental equipment cost|sub-?hire/i.test(a.name||''))?.code)||ok('5200')||(S.coa||[]).find(a=>a.type==='expense'&&a.active!==false)?.code||'';
}
const puServed=lineId=>(S.purchaseOrders||[]).some(p=>puLive(p)&&(p.lines||[]).some(l=>l.soLineId===lineId));
function puAutoDrafts(so){
  const groups=new Map();
  for(const l of so.lines||[]){
    if(!l.unitId||(typeof wfAux==='function'&&wfAux(l))||puServed(l.id))continue;
    const own=typeof ERPEquipment!=='undefined'?ERPEquipment.owner(S,l.unitId):null;if(own?.kind!=='supplier')continue;
    const vendor=own.supplierId||prodOf(l.itemId)?.defaultVendorId;if(!vendor||!(S.suppliers||[]).some(x=>x.id===vendor))continue;
    if(!groups.has(vendor))groups.set(vendor,[]);groups.get(vendor).push(l);
  }
  const made=[];
  for(const [supplierId,lines] of groups){
    const po=createPurchaseOrder({supplierId,date:today(),kind:'equipment',note:puT('From sales order ','من أمر البيع ')+so.no,
      lines:lines.map(l=>({desc:l.desc,descAr:l.descAr||'',itemId:l.itemId||'',unit:l.unit||'HR',qty:soNum(l.qty)||1,...(v=>v.price>0?v:puLastPrice(l.unitId,supplierId))(puVendorPrice(l.unitId,l.unit)),cat:l.cat||'S',reason:l.reason||'',account:puSubhireAccount(l.itemId),unitId:l.unitId}))});
    po.lines.forEach((pl,i)=>{pl.soLineId=lines[i].id;});
    Object.assign(po,{soId:so.id,kind:'equipment',autoFromSo:true,projectId:so.projectId||'',site:so.site||''});
    puHistory(po,puT(`Draft created when ${so.no} was confirmed`,`أُنشئت المسودة عند اعتماد ${so.no}`));
    auditLog('purchase order',po.no,'draft from '+so.no);made.push(po);
  }
  return made;
}
if(typeof wfTransition==='function'){const puTransBase=wfTransition;wfTransition=function(k,id,to){
  if(k==='po'&&(to==='confirmed')){const p=(S.purchaseOrders||[]).find(x=>x.id===id);const miss=p&&puMissingPrice(p);if(miss)return toast(miss,true);}
  const before=k==='so'?(S.salesOrders||[]).find(x=>x.id===id)?.status:'';
  const out=puTransBase.apply(this,arguments);
  const so=k==='so'&&to==='confirmed'&&(S.salesOrders||[]).find(x=>x.id===id);
  if(so&&before!=='confirmed'&&so.status==='confirmed'){
    if(!erpModuleWrite('purchase')){if((so.lines||[]).some(l=>l.unitId&&ERPEquipment.owner(S,l.unitId)?.kind==='supplier'))toast(puT('Ask Purchasing to create the supplier purchase order for the sub-hired machines.','اطلب من المشتريات إنشاء أمر شراء المورد للمعدات المستأجرة.'));return out;}
    try{const made=atomicRun(()=>puAutoDrafts(so));if(made.length){render();toast(puT('Draft purchase order ','مسودة أمر شراء ')+made.map(p=>p.no).join(', '));}}catch(e){toast(e.message,true);}
  }
  return out;};}

/* ---- confirmation needs a supplier price ---- */
function puMissingPrice(p){
  const l=(p.lines||[]).find(x=>!x.mobRow&&!(soNum(x.price)>0));
  if(l)return puT(`${l.desc}: enter the supplier price before confirming`,`${l.desc}: أدخل سعر المورد قبل الاعتماد`);
  if(['draft','review'].includes(String(p.status||''))&&puLegacyRateUnused(p)&&poLegacyRatePlan(p))return puT('Correct the legacy rental rate on the draft before approving.','صحح سعر التأجير القديم في المسودة قبل الاعتماد.');
  return '';
}
// A rate repair is a deliberate revision of an unexecuted, unapproved draft, never a page-load migration
// or an amendment of an approved order. Any existing receipt, bill (even a draft) or supplier timesheet blocks it.
function puLegacyRateUnused(p){
  return p&&!p.approvedAt&&!p.approvedOn&&!p.approvedBy&&!p.approved&&
    !(p.lines||[]).some(l=>wfUsage('po',p,l)>0||soNum(l.receivedQty)>0)&&
    !['bills','billDrafts','poReceipts','supplierTimesheets'].some(k=>(S[k]||[]).some(r=>r.poId===p.id));
}
function puLegacyRateAlert(p){
  const note=poLegacyRateNote(poSavedAmounts(p));
  if(!note)return '';
  const plan=poLegacyRatePlan(p),editable=p.status==='draft'&&erpModuleWrite('purchase')&&puLegacyRateUnused(p)&&plan;
  const button=editable?` <button type="button" class="ghost" data-po-legacy-rate-fix onclick="puRepairLegacyRates(this.dataset.id)" data-id="${esc(p.id)}">${esc(puT('Correct draft rental rounding','تصحيح تقريب التأجير في المسودة'))}</button>`:'';
  const state=editable?puT(`Saved total: ${fmt(p.total)} SAR. Corrected total: ${fmt(plan.next.total)} SAR. Confirm the correction before approval.`,`الإجمالي المحفوظ: ${fmt(p.total)} ر.س. الإجمالي بعد التصحيح: ${fmt(plan.next.total)} ر.س. أكد التصحيح قبل الاعتماد.`):puT('No historical amount will be changed automatically.','لن يُغيّر أي مبلغ تاريخي تلقائياً.');
  return `<div class="muted" data-po-legacy-rate-alert role="status"><p>${esc(note)} ${esc(state)}${button}</p></div>`;
}
function puRepairLegacyRates(id){
  const p=(S.purchaseOrders||[]).find(x=>x.id===id);
  const eligible=x=>x?.status==='draft'&&erpModuleWrite('purchase')&&puLegacyRateUnused(x)&&poLegacyRatePlan(x);
  const plan=eligible(p);
  if(!plan){toast(puT('This order is not an eligible unexecuted draft.','هذا الأمر ليس مسودة غير منفذة مؤهلة للتصحيح.'),true);return false;}
  const detail=puT(`Correct ${p.no}: ${fmt(p.total)} SAR → ${fmt(plan.next.total)} SAR? This updates only its old hourly-rate rounding.`,`تصحيح ${p.no}: ${fmt(p.total)} ر.س → ${fmt(plan.next.total)} ر.س؟ سيُعدّل تقريب سعر الساعة القديم فقط.`);
  if(!confirm(detail))return false;
  try{atomicRun(()=>{
    const currentPlan=eligible(p);
    if(!currentPlan||!wfSame(plan.next,currentPlan.next))throw Error('The draft changed; review the rate and try again.');
    const before=p.total,n=currentPlan.next;
    p.lines=n.rows;p.net=n.net;p.vat=n.vat;p.total=n.total;
    p.revision=(Number(p.revision)||0)+1;p.updatedOn=today();
    const text=`Legacy rental rounding: ${fmt(before)} → ${fmt(n.total)} SAR (${currentPlan.count} line(s))`;
    auditLog('purchase order rounding correction',p.no,text);puHistory(p,text);
  });render();toast(puT('Draft rental rounding corrected','تم تصحيح تقريب التأجير في المسودة'));return true;}
  catch(e){render();toast(e.message,true);return false;}
}
if(typeof setDocStatus==='function'){const puDocBase=setDocStatus;setDocStatus=function(kind,id,s){
  if(kind==='po'&&s==='approved'){const p=(S.purchaseOrders||[]).find(x=>x.id===id);const miss=p&&puMissingPrice(p);if(miss)return toast(miss,true);}
  return puDocBase.apply(this,arguments);};}
function puConfirmButton(p){
  if(!['draft','review'].includes(String(p.status||''))||!erpModuleAction('purchase','approve'))return '';
  return `<button type="button" data-po-confirm onclick="wfTransition('po','${esc(p.id)}','confirmed')">${esc(puT('Confirm','اعتماد'))}</button>`;
}
// Price typed on a draft line (the automatic draft has no price when the machine was never bought before).
function puSetPrice(poId,lineId,v,basis='hour'){
  const p=(S.purchaseOrders||[]).find(x=>x.id===poId),l=p?.lines.find(x=>x.id===lineId);if(!p||!l||!['draft','review'].includes(String(p.status||'')))return;
  const n=Number(v);if(!(n>=0)){toast(puT('Enter a valid price','أدخل سعراً صحيحاً'),true);render();return;}
  try{atomicRun(()=>{const was=l.price,hours=rentalHours(basis,l.rateHours)||1;l.price=r6(n/hours);
    for(const k of ['rateBasis','rateAmount','rateHours','monthRate'])delete l[k];
    if(basis!=='hour'&&n>0)Object.assign(l,lineRate({price:l.price,rateBasis:basis,rateAmount:n,rateHours:hours}));puRecalc(p);auditLog('purchase order',p.no,`${l.desc}: price ${fmt(was)} → ${fmt(l.price)}`);});render();}catch(e){toast(e.message,true);render();}
}

/* ---- quantity on the order line ---- */
function puQtyCell(p,l){
  const w=erpModuleWrite('purchase')&&puLive(p)&&!l.mobRow,draftPo=['draft','review'].includes(String(p.status||''));
  // An hourly line takes the price per month (÷ 260), hour or another period; the order keeps the hourly price.
  const rate=rentalRateOf(l)||{basis:'hour',amount:l.price??'',hours:1},hourly=wfHourly(l);
  const set=`puSetPrice('${esc(p.id)}','${esc(l.id)}',this.closest('.pf-price').querySelector('input').value,this.closest('.pf-price').querySelector('select')?.value)`;
  const basis=hourly?`<select data-po-basis aria-label="${esc(puT('Price is','السعر'))}" onchange="${set}">${RENTAL_BASES.filter(b=>b[0]!=='custom'||rate.basis==='custom').map(([v,en,ar])=>`<option value="${v}" ${v===rate.basis?'selected':''}>${esc(puT(en,ar))}</option>`).join('')}</select>`:'';
  const price=draftPo&&w?`<small class="pf-price"><label>${esc(puT('Supplier price','سعر المورد'))} <input type="number" min="0" step="any" data-po-price="${esc(l.id)}" value="${esc(String(hourly?rate.amount:l.price??''))}" onchange="${set}"></label>${basis}${rentalRateOf(l)?`<span class="muted" data-po-rate>${esc(rentalRateText(l))} = ${esc(String(l.price))} / ${esc(puT('hour','ساعة'))}</span>`:''}</small>`
    :rentalRateOf(l)?`<small class="pf-price"><span class="muted" data-po-rate>${esc(rentalRateText(l))} = ${esc(String(l.price))} / ${esc(puT('hour','ساعة'))}</span></small>`:'';
  if(!w||!wfConfirmed(p))return fmt(l.qty)+price;
  const monthly=puIsEquipment(p)&&wfHourly(l);
  const month=today().slice(0,7);
  const picker=monthly?`<label class="pu-monthly"><small>${esc(puT('Month of change','شهر التعديل'))}</small><input type="month" value="${esc(month)}" onchange="this.closest('td').querySelector('[data-po-qty]').focus()"></label>`:'';
  return picker+`<input type="number" class="so-qty" min="0" step="any" data-po-qty="${esc(l.id)}" value="${esc(String(q4(soNum(l.qty))))}" onchange="puSetQty('${esc(p.id)}','${esc(l.id)}',this.value,this.closest('td').querySelector('input[type=month]')?.value)">`+price;
}
function puSetQty(poId,lineId,v,month){
  const p=(S.purchaseOrders||[]).find(x=>x.id===poId),l=p?.lines.find(x=>x.id===lineId);if(!p||!l||!wfConfirmed(p)||!erpModuleWrite('purchase'))return;
  const n=q4(Number(v)),floor=puFloor(p,l);
  if(!(n>0)){toast(puT('Enter a quantity','أدخل الكمية'),true);render();return;}
  if(n<floor-1e-9){toast(puT(`The quantity cannot go below ${fmt(floor)} (billed, received or on timesheets)`,`لا يمكن أن تقل الكمية عن ${fmt(floor)} (مفوتر أو مستلم أو في ساعات العمل)`),true);render();return;}
  try{atomicRun(()=>{const was=l.qty;
    if(puIsEquipment(p)&&wfHourly(l))puTrackTotal(p,l,month||today().slice(0,7),n);
    l.qty=n;puRecalc(p);auditLog('purchase order',p.no,`${l.desc}: quantity ${fmt(was)} → ${fmt(n)}`);puHistory(p,`${l.desc}: ${puT('quantity','الكمية')} ${fmt(was)} → ${fmt(n)}`);});render();toast(puT('Quantity saved','حُفظت الكمية'));}
  catch(e){toast(e.message,true);render();}
}
// Approved supplier hours raise the quantity to at least those hours (they replace typed hours, never add to them).
function puSyncQty(only){
  let n=0;
  for(const p of S.purchaseOrders||[]){if(!wfConfirmed(p)||only&&!only.has(p.id))continue;let changed=false;
    for(const l of p.lines||[]){const monthly=!!l.manualHoursByMonth;
      // Never below what is already billed: the server refuses a bill above its order.
      const need=Math.max(soNum(l.billedQty),monthly?puMonthTotal(p,l):q4((typeof g1PoLineReceived==='function'?g1PoLineReceived(l.id):0)+puApproved(p,l)));
      if(monthly?need>0&&Math.abs(need-soNum(l.qty))>1e-9:need>soNum(l.qty)+1e-9){l.qty=need;changed=true;}}
    if(changed){puRecalc(p);n++;}}
  return n;
}
// Only purchase orders whose timesheets, receipts or lines changed since the last look are brought in line, so an
// unrelated save never carries purchase order changes with it (27 Dec 2026).
let puSeen=null;
const puSnap=()=>{const m=new Map();const put=(id,x)=>{if(id)m.set(id,(m.get(id)||'')+x);};
  for(const p of S.purchaseOrders||[])put(p.id,JSON.stringify([p.status,(p.lines||[]).map(l=>[l.id,l.manualHoursByMonth||null])]));
  for(const t of S.supplierTimesheets||[])put(t.poId,JSON.stringify([t.id,t.status,t.poAllocations||[]]));
  for(const g of S.poReceipts||[])put(g.poId,JSON.stringify([g.id,g.status,(g.lines||[]).map(l=>[l.poLineId,l.qty])]));
  return m;};
function puChanged(){const now=puSnap();if(!puSeen){puSeen=now;return null;}const ids=new Set();for(const [id,v] of now)if(puSeen.get(id)!==v)ids.add(id);puSeen=now;return ids;}
if(typeof render==='function'){const puRenderBase=render;render=function(){if(!puSeen&&Array.isArray(S?.purchaseOrders))puChanged();return puRenderBase.apply(this,arguments);};}
const puSyncSafe=()=>{const ids=puChanged();if(!ids||!ids.size||!erpModuleWrite('purchase'))return;try{puSyncQty(ids);}catch(e){console.warn('purchase quantities',e);}};
if(typeof atomicFn==='function'){const puAtomicBase=atomicFn;atomicFn=function(fn){
  return puAtomicBase(function(...args){if(typeof txDepth!=='undefined'&&txDepth===1&&!puSeen)puChanged();const out=fn.apply(this,args);if(typeof txDepth!=='undefined'&&txDepth===1)puSyncSafe();return out;});};}
if(typeof save==='function'){const puSaveBase=save;save=function(){if(typeof txDepth==='undefined'||txDepth===0)puSyncSafe();return puSaveBase.apply(this,arguments);};}
// Allocating an approved timesheet beyond the typed quantity raises the quantity first.
if(typeof wfSaveSTSPo==='function'){const puStsBase=wfSaveSTSPo;wfSaveSTSPo=function(e){
  const f=Object.fromEntries(new FormData(e.target)),t=(S.supplierTimesheets||[]).find(x=>x.id===f.id),p=(S.purchaseOrders||[]).find(x=>x.id===f.poId);
  if(!t||!p||docStatus(t)!=='approved'||!wfConfirmed(p))return puStsBase.apply(this,arguments);
  let ok=false;
  try{atomicRun(()=>{
    for(const l of p.lines||[]){const r=Number(f['r_'+l.id]||0),o=Number(f['o_'+l.id]||0),q=typeof wfHourly==='function'&&wfHourly(l)?q4(r+o):Number(f['b_'+l.id]||0);if(!(q>0))continue;
      const other=(S.supplierTimesheets||[]).filter(x=>x.id!==t.id&&x.poId===p.id&&puLive(x)).flatMap(x=>x.poAllocations||[]).filter(a=>a.poLineId===l.id).reduce((n,a)=>n+soNum(a.qty),0);
      const need=q4(q+other+(typeof g1PoLineReceived==='function'?g1PoLineReceived(l.id):0));if(need>soNum(l.qty))l.qty=need;}
    puRecalc(p);puStsBase.call(this,e);
    ok=t.poId===p.id&&(t.poAllocations||[]).length>0;if(!ok)throw Error('pu-rollback');});}
  catch(x){if(x.message!=='pu-rollback')toast(x.message,true);}
  return false;};}

/* ---- link and unlink a sales order ---- */
function puMatch(p,so){
  const used=new Set(),map={};
  for(const l of p.lines||[]){if(l.mobRow)continue;
    const unit=l.unitId||'',hit=(so.lines||[]).find(x=>!used.has(x.id)&&!puServed(x.id)&&!(typeof wfAux==='function'&&wfAux(x))&&(unit?x.unitId===unit:(l.itemId?x.itemId===l.itemId&&!x.unitId:false))&&(unit||soNum(l.qty)<=soNum(x.qty)+1e-9));
    if(!hit)return null;used.add(hit.id);map[l.id]=hit.id;}
  return Object.keys(map).length?map:null;
}
function puLinkable(p){return (S.salesOrders||[]).filter(so=>wfConfirmed(so)&&puMatch(p,so));}
function puLinkButtons(p){
  if(!erpModuleWrite('purchase')||!puLive(p))return '';
  if(p.soId){if(!p.linkedSo||(S.bills||[]).some(b=>b.poId===p.id))return '';
    return `<button type="button" class="ghost" data-po-unlink onclick="puUnlink('${esc(p.id)}')">${esc(puT('Unlink sales order','فك الربط بأمر البيع'))}</button>`;}
  const opts=puLinkable(p);if(!opts.length)return '';
  return `<span class="pf-link"><select data-po-link-so aria-label="${esc(puT('Sales order','أمر البيع'))}"><option value="">${esc(puT('Link to sales order…','ربط بأمر بيع…'))}</option>${opts.map(s=>`<option value="${esc(s.id)}">${esc(s.no)} · ${esc(custName(s.customerId))}</option>`).join('')}</select><button type="button" class="ghost" data-po-link onclick="puLink('${esc(p.id)}',this.previousElementSibling.value)">${esc(puT('Link','ربط'))}</button></span>`;
}
function puLink(poId,soId){
  const p=(S.purchaseOrders||[]).find(x=>x.id===poId),so=(S.salesOrders||[]).find(x=>x.id===soId);
  if(!p||!so)return toast(puT('Choose the sales order','اختر أمر البيع'),true);
  if(p.soId)return toast(puT('This purchase order is already linked to a sales order','أمر الشراء مرتبط بأمر بيع بالفعل'),true);
  const map=puMatch(p,so);if(!map)return toast(puT('Each product on the purchase order needs a free line with the same product on the sales order','كل منتج في أمر الشراء يحتاج بنداً حراً بالمنتج نفسه في أمر البيع'),true);
  try{atomicRun(()=>{for(const l of p.lines)if(map[l.id])l.soLineId=map[l.id];Object.assign(p,{soId:so.id,linkedSo:true,projectId:p.projectId||so.projectId||''});
    auditLog('purchase order',p.no,'linked to '+so.no);puHistory(p,puT('Linked to ','رُبط بأمر البيع ')+so.no);});render();toast(puT('Linked to ','رُبط بـ ')+so.no);}
  catch(e){toast(e.message,true);render();}
}
function puUnlink(poId){
  const p=(S.purchaseOrders||[]).find(x=>x.id===poId);if(!p||!p.soId||!p.linkedSo)return;
  if((S.bills||[]).some(b=>b.poId===p.id))return toast(puT('A vendor bill is posted: the link stays','صدرت فاتورة مورد: يبقى الربط'),true);
  const so=(S.salesOrders||[]).find(x=>x.id===p.soId);
  if(!confirm(puT(`Unlink ${p.no} from ${so?.no||p.soId}?`,`فك ربط ${p.no} من ${so?.no||p.soId}؟`)))return;
  try{atomicRun(()=>{for(const l of p.lines)delete l.soLineId;delete p.soId;delete p.linkedSo;auditLog('purchase order',p.no,'unlinked from '+(so?.no||''));puHistory(p,puT('Unlinked from ','فُك الربط بـ ')+(so?.no||''));});render();}
  catch(e){toast(e.message,true);render();}
}

/* ---- tabs ---- */
const puFileRequired=()=>(typeof g1Cfg==='function'?g1Cfg().billFileRequired:true)!==false;
const puFiles=billId=>(S.billAttachments||[]).filter(a=>a.billId===billId);
function puBillsTab(p){
  const bills=(S.bills||[]).filter(b=>b.poId===p.id).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  const period=b=>{const t=b.stsId&&(S.supplierTimesheets||[]).find(x=>x.id===b.stsId);return t?`${t.startDate||t.month||''} → ${t.endDate||''}`:String(b.date||'').slice(0,7);};
  const qty=b=>(b.lines||[]).reduce((n,l)=>n+soNum(l.qty),0);
  const rows=bills.map(b=>{const files=puFiles(b.id),paid=soNum(b.paid)>=soNum(b.total)-0.005;
    return `<tr data-po-bill-row><td><a href="#" onclick="go('bill','accounting');avOpen('bill','${esc(b.id)}');return false">${esc(b.no)}</a></td><td><bdi>${esc(b.supplierInvNo||'—')}</bdi></td><td>${esc(period(b))}</td><td class="n">${fmt(qty(b))}</td><td class="n">${fmt(b.net)}</td><td class="n">${fmt(b.vat)}</td><td class="n">${fmt(b.total)}</td>
      <td>${files.length?files.map(f=>`<button type="button" class="reg-link" onclick="previewBillAttachment('${esc(f.id)}')">📎 ${esc(f.name)}</button>`).join(' '):`<span class="so-warn">${esc(puT('No file','لا يوجد ملف'))}</span>`}</td>
      <td>${soPill(paid?['Paid','مدفوعة','ok']:['Posted','مرحّلة','info'])}</td></tr>`;}).join('');
  const sum=k=>r2(bills.reduce((n,b)=>n+soNum(b[k]),0));
  return `<table class="od-table" data-po-bills><thead><tr><th>${esc(puT('Bill','الفاتورة'))}</th><th>${esc(puT('Vendor invoice no.','رقم فاتورة المورد'))}</th><th>${esc(puT('Period','الفترة'))}</th><th class="n">${esc(puT('Quantity','الكمية'))}</th><th class="n">${esc(puT('Untaxed','قبل الضريبة'))}</th><th class="n">${esc(puT('VAT','الضريبة'))}</th><th class="n">${esc(puT('Total','الإجمالي'))}</th><th>${esc(puT('Attachment','المرفق'))}</th><th>${esc(puT('Status','الحالة'))}</th></tr></thead>
    <tbody>${rows||`<tr><td colspan="9" class="muted">${esc(puT('No vendor bill yet','لا توجد فاتورة مورد بعد'))}</td></tr>`}</tbody>
    ${bills.length?`<tfoot><tr class="g"><td colspan="3"><b>${esc(puT('Total','الإجمالي'))}</b></td><td class="n">${fmt(r2(bills.reduce((n,b)=>n+qty(b),0)))}</td><td class="n">${fmt(sum('net'))}</td><td class="n">${fmt(sum('vat'))}</td><td class="n"><b>${fmt(sum('total'))}</b></td><td colspan="2"></td></tr></tfoot>`:''}</table>`;
}
function puStsTab(p){
  const list=(S.supplierTimesheets||[]).filter(t=>t.poId===p.id);
  const hours=t=>(t.poAllocations||[]).reduce((a,x)=>({r:a.r+soNum(x.regular),o:a.o+soNum(x.overtime)}),{r:0,o:0});
  const rows=list.map(t=>{const h=hours(t),bill=t.billId&&(S.bills||[]).find(b=>b.id===t.billId);
    return `<tr><td><a href="#" onclick="go('sts','timesheet');${typeof avOpen==='function'?`avOpen('sts','${esc(t.id)}');`:''}return false">${esc(t.no)}</a></td><td>${esc((t.startDate||t.month||'')+(t.endDate?' → '+t.endDate:''))}</td><td class="n">${fmt(h.r)}</td><td class="n">${fmt(h.o)}</td><td class="n">${fmt(h.r+h.o)}</td><td>${statusPill(docStatus(t))}</td><td>${esc(bill?.no||'—')}</td></tr>`;}).join('');
  return `<table class="od-table" data-po-sts><thead><tr><th>${esc(puT('Timesheet','الكشف'))}</th><th>${esc(puT('Period','الفترة'))}</th><th class="n">${esc(puT('Regular','العادية'))}</th><th class="n">${esc(puT('Overtime','الإضافية'))}</th><th class="n">${esc(puT('Total hours','مجموع الساعات'))}</th><th>${esc(puT('Status','الحالة'))}</th><th>${esc(puT('Billed on','فُوتر في'))}</th></tr></thead>
    <tbody>${rows||`<tr><td colspan="7" class="muted">${esc(puT('No supplier timesheet linked yet','لا يوجد كشف ساعات مورد مرتبط بعد'))}</td></tr>`}</tbody></table>
    <p class="muted" style="margin:10px 2px">${esc(puT('Hours count after the timesheet is approved. Overtime is paid at the same hourly rate.','تُحتسب الساعات بعد اعتماد الكشف، والساعات الإضافية بسعر الساعة نفسه.'))}</p>`;
}

/* ---- vendor bill: file and vendor invoice number required to post ---- */
if(typeof saveBill==='function'){const puBillBase=saveBill;saveBill=function(e){
  if((e.submitter?.value||'finalize')==='draft')return ivuDraftBill(e.target,()=>puBillBase.apply(this,arguments));
  e.preventDefault();
  const form=e.target,f=Object.fromEntries(new FormData(form)),files=[...(form.elements.billFile?.files||[])],file=files[0];
  const had=billDraftEdit?puFiles(billDraftEdit).length:0;
  if(!String(f.supplierInvNo||'').trim()){toast(puT("Enter the vendor's invoice number",'أدخل رقم فاتورة المورد'),true);return false;}
  if(!file&&!had&&puFileRequired()){toast(puT("Attach the vendor's invoice (PDF or photo) before posting",'أرفق فاتورة المورد (PDF أو صورة) قبل الترحيل'),true);return false;}
  const d={...f,qtys:qtysFrom(f)};let plan;try{plan=planBill(d);}catch(x){toast(x.message,true);return false;}
  const vt=Number(f.vendorTotal);
  if(String(f.vendorTotal||'').trim()&&Math.abs(vt-plan.c.total)>0.01&&!confirm(puT(`The vendor's invoice total ${fmt(vt)} differs from this bill ${fmt(plan.c.total)}. Post anyway?`,`إجمالي فاتورة المورد ${fmt(vt)} يختلف عن هذه الفاتورة ${fmt(plan.c.total)}. هل تريد الترحيل؟`)))return false;
  if(!file)return puBillBase.apply(this,arguments);
  const edited=billDraftEdit||'';
  ivuPostBill(form,files,()=>saveBillDraftData(d,edited),()=>{billDraftEdit='';draft.po='';ui.newOpen.bill=false;});
  return false;};}
if(typeof finalizeBillDraft==='function'){const puFinalBase=finalizeBillDraft;finalizeBillDraft=function(id){
  const r=billDrafts().find(x=>x.id===id);
  if(ivuActive(id))return toast(puT('Wait until the files of this bill are uploaded.','انتظر حتى ينتهي رفع ملفات هذه الفاتورة.'),true);
  if(r&&puFileRequired()&&!puFiles(id).length)return toast(puT("Attach the vendor's invoice (PDF or photo) before posting",'أرفق فاتورة المورد (PDF أو صورة) قبل الترحيل'),true);
  return puFinalBase.apply(this,arguments);};}
// A posted bill keeps at least one file.
function puLastFile(id){
  const a=(S.billAttachments||[]).find(x=>x.id===id),last=!!a&&(S.bills||[]).some(b=>b.id===a.billId)&&puFiles(a.billId).length<=1;
  if(last)toast(puT('A posted vendor bill must keep at least one attachment','يجب أن تبقى في فاتورة المورد المرحّلة مرفق واحد على الأقل'),true);
  return last;
}
if(typeof removeWorkspaceFile==='function'){const puRemoveBase=removeWorkspaceFile;removeWorkspaceFile=function(key,id){
  if(key==='billAttachments'&&puLastFile(id))return;
  return puRemoveBase.apply(this,arguments);};}

/* A draft keeps a selection only. The link and the change to Confirmed commit together. */
function puAvailable(){
  if(!erpModuleWrite('purchase'))return [];
  return (S.purchaseOrders||[]).filter(p=>puLive(p)&&!p.soId&&p.lines?.some(l=>!l.mobRow)&&
    !p.lines.some(l=>l.soLineId)&&!(S.bills||[]).some(b=>b.poId===p.id));
}
function puSalesMatch(p,s){
  const map=puMatch(p,s);
  if(!map)return null;
  for(const l of p.lines){
    if(l.mobRow)continue;
    const line=s.lines.find(x=>x.id===map[l.id]);
    if(!line)return null;
    if(line.unitId){
      const owner=ERPEquipment.owner(S,line.unitId);
      if(owner?.kind!=='supplier'||owner.supplierId!==p.supplierId)return null;
    }
  }
  return map;
}
function puOptions(list){
  return list.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.no+' · '+((S.suppliers||[]).find(x=>x.id===p.supplierId)?.name||'')+' · '+p.lines.filter(l=>!l.mobRow).map(l=>l.desc).join(', '))+'</option>').join('');
}
function puNewChoice(){
  const opts=puOptions(puAvailable());if(!opts)return '';
  return '<label>'+esc(puT('Existing purchase order (link on confirmation)','أمر شراء موجود (يربط عند التأكيد)'))+'<select name="existingPurchase"><option value="">—</option>'+opts+'</select></label>';
}
function puSalesChoice(s,l){
  if(!puLive(s)||!erpModuleWrite('purchase')||!erpModuleWrite('sales')||puServed(l.id))return '';
  const pending=s.pendingPurchaseIds||[];
  const choices=puAvailable().filter(p=>Object.values(puSalesMatch(p,s)||{}).includes(l.id));
  if(!choices.length&&!pending.length)return '';
  const select=document.createElement('select');
  select.className='pu-existing';
  select.setAttribute('aria-label',puT('Existing purchase order','أمر شراء موجود'));
  select.setAttribute('onchange','puSelectExisting('+JSON.stringify(s.id)+',this.value)');
  select.innerHTML='<option value="">'+esc(puT('Link purchase order…','ربط أمر شراء…'))+'</option>'+puOptions(choices.filter(p=>!pending.includes(p.id)));
  for(const id of pending){
    const opt=document.createElement('option');opt.value='remove:'+id;
    opt.textContent=puT('Remove selection: ','إلغاء اختيار ')+((S.purchaseOrders||[]).find(x=>x.id===id)?.no||id);select.append(opt);
  }
  return select.outerHTML;
}
function puSelectExisting(id,value){
  const s=(S.salesOrders||[]).find(x=>x.id===id);
  if(!value||!s||!puLive(s)||!erpModuleWrite('sales')||!erpModuleWrite('purchase'))return;
  try{atomicRun(()=>{
    const ids=s.pendingPurchaseIds||[];
    if(value.startsWith('remove:'))s.pendingPurchaseIds=ids.filter(x=>x!==value.slice(7));
    else{
      const p=puAvailable().find(x=>x.id===value);
      if(!p||!puSalesMatch(p,s))throw Error(puT('Order no longer matches','لم يعد الأمر مطابقًا'));
      s.pendingPurchaseIds=[...new Set([...ids,value])];
      if(wfConfirmed(s))puApplyPending(s);
    }
    auditLog('sales order',s.no,'Purchase order selection: '+value);
  });render();}catch(e){toast(e.message,true);render();}
}
function puApplyPending(s){
  for(const id of s.pendingPurchaseIds||[]){
    const p=puAvailable().find(x=>x.id===id),map=p&&puSalesMatch(p,s);
    if(!map)throw Error(puT('Review the selected purchase orders before confirming.','راجع أوامر الشراء المختارة قبل التأكيد.'));
    for(const l of p.lines)if(map[l.id])l.soLineId=map[l.id];
    Object.assign(p,{soId:s.id,linkedSo:true,projectId:p.projectId||s.projectId||''});
    puHistory(p,puT('Linked to ','رُبط بأمر البيع ')+s.no);
    auditLog('purchase order',p.no,'linked to '+s.no);
  }
  delete s.pendingPurchaseIds;
}

/* Record the change to the cumulative total against the selected month.
   Existing orders without a monthly breakdown are untouched until edited. */
function puMonthlyApproved(p,l){
  const hours={};
  for(const t of S.supplierTimesheets||[]){
    if(t.poId!==p.id||!puLive(t)||docStatus(t)!=='approved')continue;
    const key=String(t.month||t.startDate||'undated').slice(0,7);
    for(const a of t.poAllocations||[])if(a.poLineId===l.id&&soNum(a.qty)>0)
      hours[key]=q4((hours[key]||0)+soNum(a.qty));
  }
  return hours;
}
function puMonthTotal(p,l){
  const hours={...l.manualHoursByMonth,...puMonthlyApproved(p,l)};
  return q4(Math.max(puFloor(p,l),Object.values(hours).reduce((sum,h)=>sum+soNum(h),0)));
}
function puTrackTotal(p,l,month,n){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error(puT('Choose a month','حدد الشهر'));
  const approved=puMonthlyApproved(p,l);
  if(approved[month])throw Error(puT('Approved hours already cover this month. Select another month.','يوجد كشف معتمد لهذا الشهر. اختر شهرًا آخر.'));
  const entries={...l.manualHoursByMonth};
  delete entries[month];
  const other=Object.values({...entries,...approved}).reduce((sum,h)=>sum+soNum(h),0);
  if(n<other-1e-9)throw Error(puT('Change the month containing the manual hours.','اختر شهر الساعات اليدوية المطلوب تخفيضها.'));
  entries[month]=q4(n-other);
  l.manualHoursByMonth=entries;l.lastManualMonth=month;
}
// Direct vendor bills (material bought without a purchase order) follow the same rule (owner, 26 Dec 2026).
if(typeof saveBillDirect==='function'){const puDirectBase=saveBillDirect;saveBillDirect=function(e){
  if((e.submitter?.value||'finalize')==='draft')return ivuDraftBill(e.target,()=>puDirectBase.apply(this,arguments));
  if(!puFileRequired()&&!e.target.elements.billFile?.files?.length)return puDirectBase.apply(this,arguments);
  e.preventDefault();
  const form=e.target,f=Object.fromEntries(new FormData(form)),files=[...(form.elements.billFile?.files||[])],file=files[0];
  const had=billDraftEdit?puFiles(billDraftEdit).length:0;
  if(!String(f.supplierInvNo||'').trim()){toast(puT("Enter the vendor's invoice number",'أدخل رقم فاتورة المورد'),true);return false;}
  if(!file&&!had){toast(puT("Attach the vendor's invoice (PDF or photo) before posting",'أرفق فاتورة المورد (PDF أو صورة) قبل الترحيل'),true);return false;}
  if(!file)return puDirectBase.apply(this,arguments);
  let lines;try{lines=readLines('dbillL');}catch(x){toast(x.message,true);return false;}
  const edited=billDraftEdit||'';
  ivuPostBill(form,files,()=>saveBillDraftData({...f,direct:true,lines},edited),()=>{billDraftEdit='';ui.newOpen.dbill=false;});
  return false;};}
