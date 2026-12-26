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
