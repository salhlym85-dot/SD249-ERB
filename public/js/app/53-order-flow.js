/* Sales, purchase and invoice update (24 Dec 2026), stage 1: a document opened from a sales or purchase order shows
   "Back to sales order" / "Back to purchase order". The order is remembered when you leave it for one of its
   documents, and forgotten when you go anywhere else from the menu. */
const ofT=(en,ar)=>ERPText.language==='ar'?ar:en;
let ofBack=null,ofKeep=false;
// A click inside the document area (its buttons, links and tabs) keeps the way back; a menu click does not.
document.addEventListener?.('click',e=>{ofKeep=!!e.target.closest?.('#app');},true);
if(typeof go==='function'){const ofGoBase=go;go=function(v,workspace){
  const fromSo=view==='so'&&soUi?.open,fromPo=view==='po'&&poUi?.open;
  if(fromSo&&v!=='so')ofBack={kind:'so',id:soUi.open};
  else if(fromPo&&v!=='po')ofBack={kind:'po',id:poUi.open};
  else if(!ofKeep)ofBack=null;
  ofKeep=false;
  return ofGoBase.apply(this,arguments);};}
function ofBackGo(){const b=ofBack;ofBack=null;if(!b)return;
  if(b.kind==='so'){go('so','sales');soOpen(b.id);}else{go('po','purchase');poOpen(b.id);}}
function ofBackBar(){
  if(!ofBack||view===ofBack.kind)return '';
  const doc=ofBack.kind==='so'?(S.salesOrders||[]).find(x=>x.id===ofBack.id):(S.purchaseOrders||[]).find(x=>x.id===ofBack.id);
  if(!doc){ofBack=null;return '';}
  return `<div class="back-to-order"><button type="button" class="ghost" data-back-to-order onclick="ofBackGo()">← ${esc(ofBack.kind==='so'?ofT('Back to sales order','العودة إلى أمر البيع'):ofT('Back to purchase order','العودة إلى أمر الشراء'))} <b><bdi>${esc(doc.no)}</bdi></b></button></div>`;
}
if(typeof render==='function'){const ofRenderBase=render;render=function(){
  const out=ofRenderBase.apply(this,arguments);
  const app=document.getElementById('app'),bar=ofBackBar();
  if(app&&bar&&!app.querySelector('[data-back-to-order]'))app.insertAdjacentHTML('afterbegin',bar);
  return out;};}

/* ---- stage 2: material invoiced without a delivery note ---- */
// The invoice issues the undelivered material from stock; the order line keeps that quantity so a later delivery
// note cannot move the same goods again. A credit note on the invoice gives it back.
// Recorded inside the invoice's own transaction: an issued invoice cannot be changed afterwards.
if(typeof createInvoiceCore==='function'){const ofInvBase=createInvoiceCore;createInvoiceCore=function(d){
  const inv=ofInvBase.apply(this,arguments);
  const issued=d&&d._issued;
  if(inv&&issued&&Object.keys(issued).length){
    const so=(S.salesOrders||[]).find(x=>x.id===inv.soId);
    inv.issuedLines={...issued};if(so)for(const l of so.lines)if(issued[l.id])l.invoiceIssued=q4((Number(l.invoiceIssued)||0)+issued[l.id]);
  }
  return inv;};}
if(typeof createCreditNote==='function'){const ofCnBase=createCreditNote;createCreditNote=function(invId){
  const out=ofCnBase.apply(this,arguments);
  const inv=(S.invoices||[]).find(x=>x.id===invId),so=inv&&(S.salesOrders||[]).find(x=>x.id===inv.soId);
  if(inv?.creditedBy&&inv.issuedLines&&so)atomicRun(()=>{for(const l of so.lines)if(inv.issuedLines[l.id])l.invoiceIssued=q4(Math.max(0,(Number(l.invoiceIssued)||0)-inv.issuedLines[l.id]));});
  return out;};}
if(typeof dnRemaining==='function'){const ofDnBase=dnRemaining;dnRemaining=function(line,editId){
  return Math.max(0,q4(ofDnBase.apply(this,arguments)-(Number(line?.invoiceIssued)||0)));};}

/* ---- stage 2: quantity on a confirmed order, To invoice, linked quotation ---- */
// Quantity is the total so far: raise it to invoice next month's work. It cannot go below what is invoiced, below
// customer-approved timesheet hours, or, for material, below what was delivered or issued with an invoice.
function ofApproved(s,l){return q4((S.customerTimesheets||[]).filter(t=>t.soId===s.id&&t.status==='approved').flatMap(t=>t.rows||[]).filter(r=>r.soLineId===l.id).reduce((n,r)=>n+(Number(r.qty)||0),0));}
function ofDeliveredMaterial(s,l){return q4((S.deliveryNotes||[]).filter(n=>n.soId===s.id&&['delivered','pod'].includes(n.status)).flatMap(n=>n.rows||[]).filter(r=>r.soLineId===l.id).reduce((n,r)=>n+(Number(r.qty)||0),0)+(Number(l.invoiceIssued)||0));}
function ofQtyFloor(s,l){
  const it=(S.items||[]).find(i=>i.id===l.itemId),floor=[Number(l.invoicedQty)||0,ofApproved(s,l)];
  if(it?.type==='material')floor.push(ofDeliveredMaterial(s,l));
  return q4(Math.max(...floor));
}
const ofQtyEditable=s=>erpModuleWrite('sales')&&wfConfirmed(s)&&wfNotCancelled(s);
function ofQtyField(s,l){
  if(!ofQtyEditable(s)||wfAux(l))return fmt(l.qty);
  return `<input type="number" data-so-qty="${esc(l.id)}" min="${ofQtyFloor(s,l)}" step="any" value="${Number(l.qty)}" onchange="soSetQty('${esc(s.id)}','${esc(l.id)}',this.value)" style="width:96px;text-align:end">`;
}
function soSetQty(soId,lineId,value){
  const s=(S.salesOrders||[]).find(x=>x.id===soId),l=s?.lines.find(x=>x.id===lineId);if(!s||!l||!ofQtyEditable(s))return;
  const qty=q4(Number(value)),floor=ofQtyFloor(s,l);
  if(!(qty>=0)||!Number.isFinite(qty)){toast(ofT('Enter a valid quantity','أدخل كمية صحيحة'),true);render();return;}
  if(qty<floor-1e-9){toast(ofT(`${l.desc}: the quantity cannot go below ${fmt(floor)} (already invoiced, approved or delivered).`,`${l.desc}: لا يمكن أن تقل الكمية عن ${fmt(floor)} (المفوتر أو المعتمد أو المسلّم).`),true);render();return;}
  if(l.cpoLineId){const c=(S.customerPos||[]).find(x=>x.id===s.cpoId),cl=c?.lines.find(x=>x.id===l.cpoLineId);
    if(cl&&qty>Number(cl.qty)+1e-9){toast(ofT(`${l.desc}: this line comes from customer PO ${c.custPoNo||c.no} for ${fmt(cl.qty)}.`,`${l.desc}: هذا البند من أمر شراء العميل ${c.custPoNo||c.no} بكمية ${fmt(cl.qty)}.`),true);render();return;}}
  if(qty===Number(l.qty))return;
  try{atomicRun(()=>{const before=l.qty;l.qty=qty;const c=calcLines(s.lines);s.net=c.net;s.vat=c.vat;s.total=c.total;auditLog('sales order',s.no,`${l.desc}: quantity ${fmt(before)} → ${fmt(qty)}`);});render();toast(ofT('Quantity saved','حُفظت الكمية'));}
  catch(e){toast(e.message,true);render();}
}
// Approving a customer timesheet adds its hours to the order quantity; cancelling an approved one takes them off.
if(typeof wfCTSStatus==='function'){const ofCtsBase=wfCTSStatus;wfCTSStatus=function(id,to){
  const t=(S.customerTimesheets||[]).find(x=>x.id===id),before=t?.status;
  const out=ofCtsBase.apply(this,arguments);
  const after=(S.customerTimesheets||[]).find(x=>x.id===id)?.status;
  const so=t&&(S.salesOrders||[]).find(x=>x.id===t.soId);
  if(so&&before!==after&&(after==='approved'||before==='approved')){
    const sign=after==='approved'?1:-1;
    try{atomicRun(()=>{for(const r of t.rows||[]){const l=so.lines.find(x=>x.id===r.soLineId);if(l&&!l.cpoLineId)l.qty=q4(Math.max(Number(l.invoicedQty)||0,(Number(l.qty)||0)+sign*(Number(r.qty)||0)));}
      const c=calcLines(so.lines);so.net=c.net;so.vat=c.vat;so.total=c.total;});render();}catch(e){toast(e.message,true);}
  }
  return out;};}
// Linked quotation: optional, for reference only; it must be the same customer's.
function ofQuoteOptions(customerId,sel){return `<option value="">${esc(ofT('— none —','— بلا —'))}</option>`+(S.quotations||[]).filter(q=>!customerId||q.customerId===customerId||q.id===sel).slice().reverse().map(q=>`<option value="${esc(q.id)}" ${q.id===sel?'selected':''}>${esc(q.no+(q.subject?' · '+q.subject:''))}</option>`).join('');}
function ofQuoteField(s){
  const q=(S.quotations||[]).find(x=>x.id===s.quotationId);
  if(!erpModuleWrite('sales')||!wfNotCancelled(s))return `<b>${esc(q?.no||'—')}</b>`;
  return `<select data-so-quote onchange="ofSetQuote('${esc(s.id)}',this.value)">${ofQuoteOptions(s.customerId,s.quotationId)}</select>`;
}
function ofSetQuote(soId,qid){
  const s=(S.salesOrders||[]).find(x=>x.id===soId),q=(S.quotations||[]).find(x=>x.id===qid);if(!s)return;
  if(q&&q.customerId!==s.customerId){toast(ofT('Choose a quotation of the same customer','اختر عرض سعر لنفس العميل'),true);render();return;}
  try{atomicRun(()=>{s.quotationId=q?q.id:'';});render();}catch(e){toast(e.message,true);render();}
}
if(typeof wfOrderForm==='function'){const ofFormBase=wfOrderForm;wfOrderForm=function(k,d){
  const html=ofFormBase.apply(this,arguments);if(k!=='so')return html;const p=d||{};
  return html.replace(/(<label>[^<]*<input name="projectName")/,`<label>${esc(ofT('Linked quotation (reference only)','عرض السعر المرتبط (للمرجع فقط)'))}<select name="quotationLink">${ofQuoteOptions('',p.quotationId)}</select></label>$1`);};}
if(typeof wfSaveOrder==='function'){const ofSaveBase=wfSaveOrder;wfSaveOrder=async function(e,k){
  if(k!=='so')return ofSaveBase.apply(this,arguments);
  const f=e.target,qid=f.elements.quotationLink?.value||'',editId=f.elements.editId?.value||'',before=new Set((S.salesOrders||[]).map(x=>x.id));
  const q=(S.quotations||[]).find(x=>x.id===qid);
  if(q&&q.customerId!==f.elements.customerId?.value){e.preventDefault();toast(ofT('Choose a quotation of the same customer','اختر عرض سعر لنفس العميل'),true);return false;}
  const out=await ofSaveBase.apply(this,arguments);
  const so=(S.salesOrders||[]).find(x=>x.id===editId)||(S.salesOrders||[]).find(x=>!before.has(x.id));
  if(so&&(so.quotationId||'')!==qid)try{atomicRun(()=>{so.quotationId=qid;});}catch(x){toast(x.message,true);}
  return out;};}

/* ---- stage 3: equipment mobilization and demobilization on the order line ---- */
// An equipment line (a line naming a machine) records its mobilization date; there is no end date while it is on
// site. Entering the demobilization date and Close creates the return note; final hours up to that date can still be
// invoiced. Reopen removes a wrong date, and both are recorded. The mobilization date is needed before the first
// invoice of the line (owner's answer), and customer hours cannot fall before the mobilization month or after the
// demobilization month.
const ofEquipLine=(s,l)=>!!l?.unitId&&!wfAux(l);
const ofMonth=d=>String(d||'').slice(0,7);
function ofMobField(s,l){
  if(!ofEquipLine(s,l))return '';
  const w=erpModuleWrite('sales')&&wfNotCancelled(s),id=esc(s.id),lid=esc(l.id);
  if(l.demobDate)return `<small class="of-mob" data-mob="${lid}">${esc(ofT('Mobilized','التحريك'))} <bdi>${esc(l.mobDate||'—')}</bdi> · ${esc(ofT('Demobilized','الإرجاع'))} <bdi>${esc(l.demobDate)}</bdi> · <button type="button" class="reg-link" onclick="ofReturnPrint('${id}','${lid}')">${esc(l.returnNo||'')}</button>${w?` · <button type="button" class="ghost" data-mob-reopen onclick="ofReopen('${id}','${lid}')">${esc(ofT('Reopen','إعادة فتح'))}</button>`:''}</small>`;
  if(!w)return `<small class="of-mob" data-mob="${lid}">${esc(ofT('Mobilized','التحريك'))} <bdi>${esc(l.mobDate||'—')}</bdi></small>`;
  return `<span class="of-mob" data-mob="${lid}"><label><small>${esc(ofT('Mobilization date','تاريخ التحريك'))}</small><input type="date" data-mob-date value="${esc(l.mobDate||'')}" onchange="ofSetMob('${id}','${lid}',this.value)"></label>${l.mobDate?`<label><small>${esc(ofT('Demobilization date','تاريخ الإرجاع'))}</small><input type="date" data-demob-date min="${esc(l.mobDate)}"></label><button type="button" class="ghost" data-mob-close onclick="ofCloseLine('${id}','${lid}',this.previousElementSibling.querySelector('input').value)">${esc(ofT('Close','إغلاق'))}</button>`:''}</span>`;
}
// Close and reopen are written into the order's own history, so they stay after a reload.
function ofHistory(s,text){(s.notes||(s.notes=[])).push({at:new Date().toISOString(),by:window.ERPCloud?.state?.user?.name||window.ERPCloud?.state?.user?.username||'',text});}
const ofLine=(soId,lid)=>{const s=(S.salesOrders||[]).find(x=>x.id===soId);return [s,s?.lines.find(x=>x.id===lid)];};
function ofSetMob(soId,lid,date){
  const [s,l]=ofLine(soId,lid);if(!s||!l||l.demobDate)return;
  if(date&&!validDate(date)){toast(ofT('Enter a valid date','أدخل تاريخاً صحيحاً'),true);render();return;}
  const first=(S.customerTimesheets||[]).filter(t=>t.soId===s.id&&wfNotCancelled(t)).flatMap(t=>t.rows||[]).filter(r=>r.soLineId===l.id).map(r=>r.day).sort()[0];
  if(date&&first&&ofMonth(first)<ofMonth(date)){toast(ofT(`Hours are already recorded in ${ofMonth(first)}, before this mobilization date.`,`توجد ساعات مسجلة في ${ofMonth(first)} قبل تاريخ التحريك هذا.`),true);render();return;}
  try{atomicRun(()=>{const before=l.mobDate||'';l.mobDate=date||'';auditLog('sales order',s.no,`${l.desc}: mobilization ${before||'—'} → ${date||'—'}`);});render();}catch(e){toast(e.message,true);render();}
}
function ofCloseLine(soId,lid,date){
  const [s,l]=ofLine(soId,lid);if(!s||!l||l.demobDate)return;
  if(!l.mobDate)return toast(ofT('Enter the mobilization date first','أدخل تاريخ التحريك أولاً'),true);
  if(!validDate(date))return toast(ofT('Enter the demobilization date','أدخل تاريخ الإرجاع'),true);
  if(date<l.mobDate)return toast(ofT('The demobilization date cannot be before the mobilization date','لا يمكن أن يسبق تاريخ الإرجاع تاريخ التحريك'),true);
  const late=(S.customerTimesheets||[]).filter(t=>t.soId===s.id&&wfNotCancelled(t)).flatMap(t=>t.rows||[]).filter(r=>r.soLineId===l.id&&ofMonth(r.day)>ofMonth(date));
  if(late.length)return toast(ofT('Hours are recorded after the demobilization month','توجد ساعات مسجلة بعد شهر الإرجاع'),true);
  try{atomicRun(()=>{l.demobDate=date;l.returnNo=l.returnNo||nextNo('RN');l.returnOn=today();auditLog('sales order',s.no,`${l.desc}: demobilized ${date} · return note ${l.returnNo}`);ofHistory(s,`${l.desc}: demobilized ${date} · return note ${l.returnNo}`);});render();toast(ofT('Return note ','إشعار الإرجاع ')+l.returnNo);}
  catch(e){toast(e.message,true);render();}
}
function ofReopen(soId,lid){
  const [s,l]=ofLine(soId,lid);if(!s||!l||!l.demobDate)return;
  if(!confirm(ofT(`Remove the demobilization date ${l.demobDate} of ${l.desc}?`,`إزالة تاريخ الإرجاع ${l.demobDate} من ${l.desc}؟`)))return;
  try{atomicRun(()=>{const was=l.demobDate,no=l.returnNo;delete l.demobDate;delete l.returnOn;auditLog('sales order',s.no,`${l.desc}: reopened (demobilization ${was} removed, return note ${no} withdrawn)`);ofHistory(s,`${l.desc}: reopened (demobilization ${was} removed, return note ${no} withdrawn)`);});render();}catch(e){toast(e.message,true);render();}
}
function ofReturnPrint(soId,lid){
  const [s,l]=ofLine(soId,lid);if(!s||!l||!l.demobDate)return;
  const u=(S.fleet||[]).find(x=>x.id===l.unitId)||{},cu=custById(s.customerId)||{};
  dxOpen(l.returnNo,`<h1>EQUIPMENT RETURN NOTE | إشعار إرجاع معدة</h1>${dxKV([
    [{k:'Return note no. | رقم الإشعار'},{v:'<b>'+esc(l.returnNo||'')+'</b>'},{k:'Date | التاريخ'},{v:esc(l.returnOn||l.demobDate)}],
    [{k:'Customer | العميل'},{v:esc(cu.name||'')},{k:'Sales order | أمر البيع'},{v:esc(s.no)}],
    [{k:'Equipment | المعدة'},{v:esc(l.desc||'')},{k:'Plate | اللوحة'},{v:esc(u.plate||'—')}],
    [{k:'Mobilization | التحريك'},{v:esc(l.mobDate||'—')},{k:'Demobilization | الإرجاع'},{v:esc(l.demobDate)}]])}${dxSig(['Released by | سلّمه','Received by | استلمه','Approved by | الاعتماد'])}`,true);
}
// The mobilization date is needed before the first invoice of an equipment line.
if(typeof planInvoice==='function'){const ofPlanBase=planInvoice;planInvoice=function(d){
  const so=!d?.direct&&(S.salesOrders||[]).find(x=>x.id===d.soId);
  if(so)for(const l of so.lines){const want=d.qtys?Number(d.qtys[l.id]||0):q4(l.qty-(l.invoicedQty||0));
    if(want>0&&ofEquipLine(so,l)&&!l.mobDate)throw Error(ofT(`${l.desc}: enter the mobilization date before invoicing`,`${l.desc}: أدخل تاريخ التحريك قبل الفوترة`));}
  return ofPlanBase.apply(this,arguments);};}
// Customer hours stay within the months the machine was on site.
if(typeof wfValidateCTS==='function'){const ofCtsValBase=wfValidateCTS;wfValidateCTS=function(t){
  const out=ofCtsValBase.apply(this,arguments),so=(S.salesOrders||[]).find(x=>x.id===t.soId);
  for(const r of t.rows||[]){const l=so?.lines.find(x=>x.id===r.soLineId);if(!l||!ofEquipLine(so,l))continue;
    if(l.mobDate&&ofMonth(r.day)<ofMonth(l.mobDate))throw Error(ofT(`${l.desc}: hours before the mobilization month (${ofMonth(l.mobDate)})`,`${l.desc}: ساعات قبل شهر التحريك (${ofMonth(l.mobDate)})`));
    if(l.demobDate&&ofMonth(r.day)>ofMonth(l.demobDate))throw Error(ofT(`${l.desc}: hours after the demobilization month (${ofMonth(l.demobDate)})`,`${l.desc}: ساعات بعد شهر الإرجاع (${ofMonth(l.demobDate)})`));}
  return out;};}
// The automatic rental contract follows the line: the return date ends the machine's hire.
if(typeof rentalSyncContracts==='function'){const ofSyncBase=rentalSyncContracts;rentalSyncContracts=function(){
  let n=ofSyncBase.apply(this,arguments)||0;
  for(const c of S.contracts||[]){if(!c.auto||!c.soId)continue;const so=(S.salesOrders||[]).find(x=>x.id===c.soId);if(!so)continue;
    for(const cu of c.units||[]){const l=so.lines.find(x=>x.id===cu.soLineId);if(!l)continue;
      const off=l.demobDate||'',ref=l.demobDate?l.returnNo||'':'';
      if((cu.offHireDate||'')!==off){if(off){cu.offHireDate=off;cu.returnRef=ref;}else{delete cu.offHireDate;delete cu.returnRef;}n++;}}}
  return n;};}
