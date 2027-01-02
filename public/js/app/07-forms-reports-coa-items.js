/* ---------- product accounts, datalists and document status ---------- */
const prodOf=id=>S.items.find(i=>i.id===id);
function itemAccounts(it){
  const legacy=acc(it.account)?.type;
  return {type:it.type==='material'?'material':'rental',
    income:it.incomeAccount||(legacy==='revenue'?it.account:'')||'',
    sales:it.salesAccount||'', payable:it.payableAccount||'', inventory:it.inventoryAccount||'',
    expense:it.expenseAccount||(legacy==='expense'?it.account:'')||'', cost:Number(it.cost)||0};
}
const acctOpts=types=>`<option value="">${ERPText.markupLabel("— none —")}</option>`+S.coa.filter(a=>types.includes(a.type)&&a.active!==false)
  .map(a=>`<option value="${a.code}">${a.code} · ${esc(a.name)}</option>`).join('');
function acctSummary(it){
  const a=itemAccounts(it);
  return [['Income',a.income],['Sales',a.sales],['Payable',a.payable],['Inventory',a.inventory],['Expense',a.expense]]
    .filter(([,c])=>c).map(([l,c])=>`${l} ${c}`).join(' · ')||'no accounts yet';
}
function fleetLabel(u){return [u.make,u.model].filter(Boolean).join(' ').trim()||u.code||'';}
// Products offered for new lines: archived ones are left out; a line that already uses one keeps it.
function itemsForPick(keepId){return (S.items||[]).filter(i=>!i.archived&&i.active!==false||keepId&&i.id===keepId);}
function ensureLists(){
  const mk=id=>{let el=document.getElementById(id); if(!el){el=document.createElement('datalist'); el.id=id; document.body.appendChild(el);} return el;};
  mk('dlItems').innerHTML=itemsForPick().map(i=>`<option value="${esc(i.name)}">${esc(i.code)}</option>`).join('');
  mk('dlFleet').innerHTML=[...S.fleet.filter(fleetUnitAvailable).map(u=>`<option value="${esc(fleetLabel(u))}">${esc(u.code||'')}</option>`),
    ...itemsForPick().map(i=>`<option value="${esc(i.name)}">${esc(i.code)} · product</option>`)].join('');
}
const DOC_STATUS={draft:'Draft',review:'Submitted for review',approved:'Approved'};
const docStatus=d=>(d&&d.status)||'approved';
const statusFromEvent=e=>(e&&e.submitter&&e.submitter.value==='review')?'review':'draft';
const statusPill=s=>`<span class="pill ${s==='approved'?'paid':s==='review'?'partial':'open'}">${esc(ERPText.text(DOC_STATUS[s]||s))}</span>`;
const erpModuleWrite=m=>!window.ERPCloud?.active||(!ERPCloud.state.locked&&ERPAccess.can(ERPCloud.state.user,m,'write'));
const erpModuleAction=(m,a)=>erpModuleWrite(m)&&(!window.ERPCloud?.active||ERPAccess.canAction(ERPCloud.state.user,m,a));
// May this user post journal entries of this source (job roles post only those of their own work)?
const erpCanPost=source=>!window.ERPCloud?.active||(!ERPCloud.state.locked&&ERPAccess.canPost(ERPCloud.state.user,source));
const docModule=kind=>({qt:'sales',po:'purchase',sts:'purchase'})[kind];
function docTransitionAllowed(kind,from,to){const m=docModule(kind);return !!m&&erpModuleWrite(m)&&(from==='draft'&&to==='review'||from==='review'&&to==='approved'&&erpModuleAction(m,'approve')||from==='review'&&to==='draft'&&erpModuleAction(m,'cancel'));}
function docStatusButtons(kind,id,s){
  if(s==='draft'&&docTransitionAllowed(kind,s,'review')) return `<button class="ghost" onclick="setDocStatus('${kind}','${id}','review')">${ERPText.markupLabel("Submit for review")}</button>`;
  if(s==='review') return (docTransitionAllowed(kind,s,'approved')?`<button onclick="setDocStatus('${kind}','${id}','approved')">${ERPText.markupLabel("Approve")}</button>`:'')+(docTransitionAllowed(kind,s,'draft')?` <button class="ghost" onclick="setDocStatus('${kind}','${id}','draft')">${ERPText.markupLabel("Back to draft")}</button>`:'');
  return '';
}
function docList(kind){return kind==='qt'?S.quotations:kind==='po'?S.purchaseOrders:kind==='sts'?stsList():[];}
function setDocStatus(kind,id,s){
  const d=docList(kind).find(x=>x.id===id); if(!d) return;
  if(!docTransitionAllowed(kind,docStatus(d),s))return toast('You need '+(s==='approved'?'approval':s==='draft'?'cancellation':'edit')+' permission in '+(docModule(kind)||'this module')+'.',true);
  if(kind==='sts'&&d.billId)return toast('Billed timesheet cannot change status.',true);
  try{atomicRun(()=>{if(kind==='qt'&&s==='approved')qtFreezeTerms(d);d.status=s;auditLog('document status',d.no,DOC_STATUS[s]);});render();toast(`${d.no}: ${DOC_STATUS[s]}`);}catch(e){render();toast(e.message,true);}
}
/* ---------- form plumbing ---------- */
function addLine(id){
  const box=document.getElementById(id), type=box.dataset.type;
  const opts=S.coa.filter(a=>(box.dataset.any?true:a.type===type)&&a.active!==false).map(a=>`<option value="${a.code}">${a.code} · ${esc(a.name)}</option>`).join('');
  const itemOpts=itemsForPick().map(it=>`<option value="${it.id}">${esc(it.code)} · ${esc(it.name)}</option>`).join('');
  const r=document.createElement('div'); r.className='row line line-editor';
  const f=(cls,label,control)=>`<label class="line-field ${cls}"><span>${label}</span>${control}</label>`;
  const extra=box.dataset.extra, doc=extra==='po'||extra==='qt';
  r.innerHTML=[
    f('lf-item','Product / service (optional)',`<select class="li" onchange="pickItem(this)"><option value="">Select item…</option>${itemOpts}</select>`),
    f('lf-desc','Description (EN)','<input class="ld" list="dlItems" placeholder="Item description">'),
    f('lf-ar','Description (AR)','<input class="lda" dir="auto" placeholder="الوصف – اختياري">'),
    // Equipment quotations name the machine (code and plate) and its rental rate; the hourly rate comes from it.
    ...(extra==='qt'&&typeof rentalMachineField==='function'?rentalMachineField():[]),
    ...(extra==='po'?[rentalBuyField()]:[]),
    ...(extra==='qt'?[f('lf-brand','Brand (optional)','<input class="lb" placeholder="Brand or manufacturer">'),f('lf-lead','Lead time (material quotation, optional)','<input class="llt" dir="auto" maxlength="60" placeholder="e.g. 1-3 days">'),f('lf-discount','Discount %','<input class="ldisc" type="number" min="0" max="100" step="0.01" placeholder="0">')]:[]),
    ...(doc?[f('lf-uom',ERPText.markupLabel("Unit of measure"),`<input class="lu" type="text" list="commercialUnitChoices" autocomplete="off" dir="auto" placeholder="${esc(ERPText.text('Select or type a unit'))}">`),f('lf-mob','MOB / DEMOB (SAR)','<input class="lm" type="number" min="0" step="0.01" placeholder="N/A">')]:[]),
    ...(id==='dinvL'?[f('lf-uom',ERPText.markupLabel("Unit of measure"),`<input class="lu" type="text" list="commercialUnitChoices" autocomplete="off" dir="auto" placeholder="${esc(ERPText.text('Select or type a unit'))}">`)]:[]),
    f('lf-account','Ledger account',`<select class="la"><option value="">Account (optional)</option>${opts}</select>`),
    f('lf-tax','VAT category',`<select class="lc"><option value="S">S · ${Math.round(vatRate()*100)}%</option><option value="Z">Z · 0%</option><option value="E">${ERPText.markupLabel("E · exempt")}</option><option value="O">${ERPText.markupLabel("O · out of scope")}</option></select>`),
    f('lf-qty','Quantity','<input class="lq" type="number" step="any" min="0" value="1">'),
    f('lf-price','Unit price (excl. VAT)',`<input class="lp" type="number" step="any" min="0" placeholder="0.00" ${doc?'oninput="rentalPriceTyped(this)"':''}>`),
    f('lf-reason','VAT exemption reason','<input class="lr" placeholder="VATEX-… (if not S)">'),
    ("<button type=\"button\" class=\"ghost line-remove\" title=\""+ERPText.markupLabel("Remove line")+"\" aria-label=\""+ERPText.markupLabel("Remove line")+"\" onclick=\"this.parentElement.remove()\">×</button>")
  ].join('');
  box.appendChild(r);
  if(extra==='po')rentalBuyKind(box.closest('form'));
}
// Defaults only apply to a fresh selection, never to copied document lines.
function productLinePrice(it,buy,customerId){
  if(it.type!=='material'||buy)return '';
  return (customerId?g1CustPrice(customerId,it.id):null)??it.price??'';
}
function applyItem(row,it){
  const box=row.closest('.lines'), exp=!!box&&box.dataset.type==='expense';
  const a=itemAccounts(it);
  row.querySelector('.ld').value=it.name; row.querySelector('.lda').value=it.nameAr||'';
  row.querySelector('.la').value=(exp?a.expense:(a.income||a.sales))||'';
  row.querySelector('.lc').value=it.cat; row.querySelector('.lp').value=productLinePrice(it,exp,row.closest('form')?.querySelector('[name=customerId]')?.value); row.querySelector('.lr').value=it.reason||'';

  const u=row.querySelector('.lu');
  if(u)u.value=commercialUnitLabel(it.unit);
  // A monthly or other rate already typed for the line stays.
  if(exp&&Number(row.querySelector('.lmr')?.value)>0)rentalRate(row.querySelector('.lmr'));
}
function pickItem(sel){
  const it=S.items.find(x=>x.id===sel.value); if(!it) return;
  applyItem(sel.closest('.row'),it);
}
function readLines(id){
  const v=(r,s)=>r.querySelector(s).value.trim();
  return [...document.querySelectorAll('#'+id+' .line')].map(r=>{
    const desc=v(r,'.ld'), sel=r.querySelector('.li')?.value||'';
    const it=S.items.find(x=>x.id===sel)||S.items.find(x=>x.name===desc);
    return {desc,descAr:v(r,'.lda'),account:v(r,'.la'),cat:v(r,'.lc'),
      qty:Number(v(r,'.lq'))||0,price:Number(v(r,'.lp'))||0,reason:v(r,'.lr'),
      unit:r.querySelector('.lu')?qtUnitCode(v(r,'.lu')):'',mob:r.querySelector('.lm')?v(r,'.lm'):'',disc:r.querySelector('.ldisc')?v(r,'.ldisc'):'',brand:r.querySelector('.lb')?v(r,'.lb'):'',leadTime:r.querySelector('.llt')?v(r,'.llt'):'',itemId:it?it.id:'',
      ...(r.querySelector('.lmc')?.value?{unitId:r.querySelector('.lmc').value}:{}),...(r.querySelector('.lmr')?rentalReadRate(r):{})};
  }).filter(l=>l.desc||l.price);
}
function addJLine(id){
  const opts=S.coa.map(a=>`<option value="${a.code}">${a.code} · ${esc(a.name)}</option>`).join('');
  const r=document.createElement('div'); r.className='row je';
  r.innerHTML=`<input class="jd" placeholder="${ERPText.markupLabel("Line memo")}"><select class="ja">${opts}</select>
    <input class="jdr" type="number" step="0.01" min="0" placeholder="${ERPText.markupLabel("Debit")}"><input class="jcr" type="number" step="0.01" min="0" placeholder="${ERPText.markupLabel("Credit")}">
    <button type="button" class="ghost" onclick="this.parentElement.remove()">✕</button>`;
  document.getElementById(id).appendChild(r);
}
function readJLines(id){
  return [...document.querySelectorAll('#'+id+' .je')].map(r=>({
    account:r.querySelector('.ja').value,desc:r.querySelector('.jd').value,
    debit:Number(r.querySelector('.jdr').value)||0,credit:Number(r.querySelector('.jcr').value)||0
  }));
}
function paymentRequestField(value=''){
 return '<label>PRF<input name="requestNo" placeholder="PRF-2026-000001" value="'+esc(value||'')+'" maxlength="40"></label>';
}
function payForm(id,kind){
  const item=kind==='inv'?S.invoices.find(x=>x.id===id):S.bills.find(x=>x.id===id);
  const retSel=kind==='inv'&&item.ret>0?`<select name="kind"><option value="trade">Trade</option><option value="ret">${ERPText.markupLabel("Retention")}</option></select>`:'';
  return `<form onsubmit="return doPay(event,${jsAttrString(kind)},${jsAttrString(id)})"><input name="amount" type="number" step="0.01" min="0" placeholder="${ERPText.markupLabel("Amount")}" required>
    <input name="date" type="date" value="${today()}" required>${retSel}${kind==='inv'?'':paymentRequestField()}
    <select name="account">${bankJournals().map(j=>`<option value="${j.account}" ${j.code==='BANK'?'selected':''}>${esc(j.name)}</option>`).join('')}</select><button>${ERPText.markupLabel("Record")}</button></form>`;
}
function doPay(e,kind,id){
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.target));
  try{ if(kind==='inv') receivePayment(id,f); else payBill(id,f); save(); render(); toast('Payment recorded'); }
  catch(err){toast(err.message,true);}
  return false;
}
/* Credit note drafts and financial adjustments against immutable original invoice lines. */
const cnT=(en,ar)=>ERPText.language==='ar'?ar:en;
const cnError=e=>{
 const m=String(e?.message||e);if(ERPText.language!=='ar')return m;
 const messages={
  'Credit quantity or price exceeds original invoice line':'كمية الإشعار أو قيمته للوحدة تتجاوز الفاتورة الأصلية.',
  'Credit quantity exceeds the remaining original quantity':'الكمية تتجاوز الكمية الأصلية المتبقية للإشعار.',
  'Credit exceeds the remaining original line amount':'مبلغ الإشعار يتجاوز الرصيد المتبقي للبند الأصلي.',
  'Credit exceeds the remaining original invoice total':'الإشعار يتجاوز الرصيد المتبقي للفاتورة.',
  'Select at least one original invoice line':'اختر بندًا واحدًا على الأقل من الفاتورة الأصلية.',
  'Credit note date must be between invoice date and today':'يجب أن يكون تاريخ الإشعار بين تاريخ الفاتورة واليوم.',
  'Credit note date precedes an existing correction':'التاريخ يسبق إشعار تصحيح سابق.',
  'Invalid credit quantity, price or monetary amount':'الكمية أو السعر أو المبلغ غير صالح.',
  'Original invoice is not eligible for ordinary financial correction':'الفاتورة غير مؤهلة لهذا التصحيح المالي.',
  'Original VAT rate needs reconciliation before correction':'يلزم مطابقة معدل الضريبة الأصلي قبل التصحيح.',
  'Original invoice totals need reconciliation before correction':'يلزم مطابقة إجماليات الفاتورة الأصلية قبل التصحيح.',
  'Enter a credit reason (up to 200 characters)':'أدخل سبب الإشعار (بحد أقصى 200 حرف).'
 };return messages[m]||m;
};
function cnClose(){document.getElementById('cnWindow')?.remove();}
function cnCanCredit(inv){
  try{return CreditNotePolicy.eligible(S,inv)&&CreditNotePolicy.remaining(S,inv).total>0.005;}catch{return false;}
}
function cnMayPost(){const u=window.ERPCloud?.state?.user;return !window.ERPCloud?.active||!!u&&ERPAccess.canPost(u,'CN')&&ERPAccess.canAction(u,'sales','post')&&ERPAccess.canAction(u,'accounting','post');}
function cnMayCancel(){return cnMayPost()&&(!window.ERPCloud?.active||ERPAccess.canAction(ERPCloud.state.user,'sales','cancel'));}
function cnDrafts(){return S.creditNoteDrafts||[];}
function cnDraftFor(id){return cnDrafts().find(d=>d.originalInvoiceId===id);}
function cnValues(){
  const f=document.querySelector('#cnWindow form');
  return {date:f.date.value,reason:f.reason.value.trim(),note:f.note.value.trim(),
    rows:[...f.querySelectorAll('[data-cn-line]')].map(tr=>({originalLineIndex:Number(tr.dataset.cnLine),qty:Number(tr.querySelector('[data-cn-qty]').value),price:Number(tr.querySelector('[data-cn-price]').value)}))};
}
function cnRowDefault(inv,i,rem){
  const l=inv.lines[i],net=rem.lines[i].net;
  const p=net>=l.net?l.price:Math.min(l.price,Math.floor(net/l.qty*1000000+1e-7)/1000000);
  return {originalLineIndex:i,qty:l.qty,price:p};
}
function cnRowHtml(inv,row,rem){
  const i=row.originalLineIndex,l=inv.lines[i],cap=rem.lines[i];
  return `<tr data-cn-line="${i}"><td class="c">${i+1}</td><td>${esc(l.desc)}${l.descAr?`<small>${esc(l.descAr)}</small>`:''}<small>${cnT('Available before VAT','المتاح قبل الضريبة')}: ${fmt(cap.net)}</small></td>
    <td class="c"><input aria-label="${cnT('Credit quantity','كمية الإشعار')} ${i+1}" type="number" data-cn-qty step="0.0001" min="0.0001" max="${l.qty}" value="${row.qty}" required></td>
    <td class="n"><input aria-label="${cnT('Credit per unit','قيمة الإشعار للوحدة')} ${i+1}" type="number" data-cn-price step="0.000001" min="0.000001" max="${l.price}" value="${row.price}" required></td>
    <td class="n" data-cn-net>—</td><td class="n" data-cn-vat>—</td><td class="n" data-cn-total>—</td>
    <td><button type="button" class="ghost" onclick="cnRemoveLine(this)" aria-label="${cnT('Delete line','حذف البند')} ${i+1}">×</button></td></tr>`;
}
function cnUpdate(){
  const box=document.getElementById('cnWindow');if(!box)return;
  const inv=S.invoices.find(i=>i.id===box.dataset.invId),v=cnValues(),select=box.querySelector('[data-cn-add]'),used=new Set(v.rows.map(r=>r.originalLineIndex));
  try{
    const rem=CreditNotePolicy.remaining(S,inv);
    select.innerHTML='<option value="">'+esc(cnT('Choose original item','اختر بنداً من الفاتورة الأصلية'))+'</option>'+rem.lines.filter(r=>r.net>0&&!used.has(r.index)).map(r=>`<option value="${r.index}">${esc(inv.lines[r.index].desc)} · ${fmt(r.net)}</option>`).join('');
    box.querySelector('[data-cn-add-btn]').disabled=select.options.length===1;
    const p=CreditNotePolicy.plan(S,inv,v,{allowEmpty:true});
    for(const tr of box.querySelectorAll('[data-cn-line]')){
      const l=p.rows.find(r=>r.originalLineIndex===Number(tr.dataset.cnLine));
      tr.querySelector('[data-cn-net]').textContent=fmt(l.net);tr.querySelector('[data-cn-vat]').textContent=fmt(l.vat);tr.querySelector('[data-cn-total]').textContent=fmt(r2(l.net+l.vat));
    }
    for(const k of ['net','vat','total'])box.querySelector('[data-cn-sum='+k+']').textContent=fmt(p[k]);
    box.querySelector('[data-cn-error]').textContent='';
    box.querySelector('[data-cn-preview]').disabled=!p.rows.length;
    box.querySelector('.cn-post').disabled=!p.rows.length||!cnMayPost();
  }catch(e){
    box.querySelector('[data-cn-error]').textContent=cnError(e);
    for(const cell of box.querySelectorAll('[data-cn-net],[data-cn-vat],[data-cn-total],[data-cn-sum]'))cell.textContent='—';
    box.querySelector('[data-cn-preview]').disabled=true;box.querySelector('.cn-post').disabled=true;
  }
}
function cnRemoveLine(btn){btn.closest('[data-cn-line]').remove();cnUpdate();}
function cnAddLine(){
  const box=document.getElementById('cnWindow'),select=box.querySelector('[data-cn-add]');if(select.value==='')return;
  const inv=S.invoices.find(i=>i.id===box.dataset.invId),i=Number(select.value),rem=CreditNotePolicy.remaining(S,inv);
  if(rem.lines[i]?.net>0&&!box.querySelector('[data-cn-line="'+i+'"]'))box.querySelector('tbody').insertAdjacentHTML('beforeend',cnRowHtml(inv,cnRowDefault(inv,i,rem),rem));
  cnUpdate();
}
function promptCN(id){
  const inv=S.invoices.find(i=>i.id===id); if(!inv||!cnCanCredit(inv))return toast(cnT('No credit available, or a controlled correction is required.','لا يوجد مبلغ متاح للإشعار أو يلزم إجراء تصحيح معتمد.'),true);
  if(!erpModuleWrite('accounting'))return toast(cnT('Accounting write access is required.','تلزم صلاحية الكتابة في المحاسبة.'),true);
  cnClose();
  const rem=CreditNotePolicy.remaining(S,inv),d=cnDraftFor(id);
  const initial=d?d.rows:rem.lines.filter(r=>r.net>0).map(r=>cnRowDefault(inv,r.index,rem));
  const rows=initial.map(r=>cnRowHtml(inv,r,rem)).join('');
  const box=document.createElement('dialog');box.id='cnWindow';box.className='cn-window';box.dataset.invId=id;
  box.innerHTML=`<form onsubmit="return cnPost(event,${jsAttrString(id)})">
    <header><h3>${cnT('Credit note','إشعار دائن')}${d?' · '+cnT('Draft','مسودة'):''}</h3><button type="button" class="ghost" aria-label="${cnT('Close','إغلاق')}" onclick="cnClose()">✕</button></header>
    <div class="cn-fields">
      <label>${cnT('Credit note date','تاريخ الإشعار')}<input type="date" name="date" value="${esc(d?.date||today())}" min="${inv.date}" max="${today()}" required></label>
      <label>${cnT('Original invoice','الفاتورة الأصلية')}<input value="${esc(inv.no)}" readonly></label>
      <label>${cnT('Customer','العميل')}<input value="${esc(custName(inv.customerId))}" readonly></label>
      <label>${cnT('Reason (required to post)','السبب (مطلوب للترحيل)')}<input name="reason" value="${esc(d?.reason||'')}" required maxlength="200"></label>
    </div>
    <label>${cnT('Description','الوصف')}<textarea name="note" rows="2" maxlength="500">${esc(d?.note||'')}</textarea></label>
    <p class="muted">${cnT('Financial correction only: it reduces receivables and VAT without moving goods or reopening delivered order quantities. A reduced unit price is the credit PER UNIT, not a replacement sale price.','تصحيح مالي فقط: يُخفض الإشعار الذمم والضريبة دون حركة مخزون أو إعادة فتح الكميات المسلّمة. السعر المخفض هنا هو قيمة الإشعار لكل وحدة وليس سعر البيع الجديد.')}</p>
    <div class="cn-scroll"><table class="od-table"><thead><tr><th class="c">#</th><th>${cnT('Description','الوصف')}</th><th>${cnT('Qty','الكمية')}</th><th>${cnT('Unit price','سعر الوحدة')}</th><th class="n">${cnT('Amount excl. VAT','المبلغ قبل الضريبة')}</th><th class="n">${cnT('VAT amount','مبلغ الضريبة')}</th><th class="n">${cnT('Total amount','الإجمالي')}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="actions cn-add"><select data-cn-add aria-label="${cnT('Original invoice item','بند الفاتورة الأصلي')}"></select><button type="button" class="ghost" data-cn-add-btn onclick="cnAddLine()">${cnT('Add Item','إضافة بند')}</button></div>
    <p class="muted" data-cn-error role="alert"></p>
    <table class="cn-total"><tr><td>${cnT('Remaining credit incl. VAT','المتاح للإشعار شامل الضريبة')}</td><td class="n">${fmt(rem.total)}</td></tr><tr><td>${cnT('Total credit (excl. VAT)','الإشعار قبل الضريبة')}</td><td class="n" data-cn-sum="net"></td></tr><tr><td>${cnT('VAT','الضريبة')}</td><td class="n" data-cn-sum="vat"></td></tr><tr class="g"><td>${cnT('Total credit note','إجمالي الإشعار')}</td><td class="n" data-cn-sum="total"></td></tr></table>
    <footer><button type="button" class="ghost" onclick="cnClose()">${cnT('Cancel','إلغاء')}</button>${d?`<button type="button" class="ghost" onclick="cnDiscard(${jsAttrString(id)})">${cnT('Delete draft','حذف المسودة')}</button>`:''}<button type="button" class="ghost" data-cn-preview onclick="cnPreview(${jsAttrString(id)})">${cnT('Preview','معاينة')}</button><button type="button" class="ghost" onclick="cnSaveDraft(${jsAttrString(id)})">${cnT('Save as Draft','حفظ كمسودة')}</button>${cnMayCancel()&&!CreditNotePolicy.matching(S,inv).length?`<button type="button" class="ghost" onclick="cnFullCancel(${jsAttrString(id)})">${cnT('Cancel entire invoice (return stock if applicable)','إلغاء كامل الفاتورة (وإرجاع المخزون إن وجد)')}</button>`:''}<button class="cn-post">${cnT('Post credit note','ترحيل الإشعار')}</button></footer>
  </form>`;
  document.body.appendChild(box);box.addEventListener('cancel',cnClose);box.addEventListener('input',e=>{if(e.target.matches('[data-cn-qty],[data-cn-price],[name=date]'))cnUpdate();});box.showModal();cnUpdate();
}
function cnSaveDraft(id){
  const inv=S.invoices.find(i=>i.id===id),v=cnValues();
  try{
    CreditNotePolicy.plan(S,inv,v,{allowEmpty:true});
    if(v.reason.length>200||v.note.length>500)throw Error('Credit note text is too long');
    atomicRun(()=>{const old=cnDraftFor(id),row={id:old?.id||uid('cnd'),originalInvoiceId:id,customerId:inv.customerId,...v};S.creditNoteDrafts=[...cnDrafts().filter(d=>d.originalInvoiceId!==id),row];});
    cnClose();render();toast(cnT('Credit note draft saved; no accounting entry posted.','حُفظت المسودة دون ترحيل أي قيد.'));
  }catch(e){toast(cnError(e),true);}
}
function cnDiscard(id){
  if(!confirm(cnT('Delete this credit note draft?','حذف مسودة الإشعار الدائن؟')))return;
  try{atomicRun(()=>{S.creditNoteDrafts=cnDrafts().filter(d=>d.originalInvoiceId!==id);});cnClose();render();}catch(e){toast(cnError(e),true);}
}
// Exact draft snapshot, without identifier, QR or hash.
function cnPreview(id){
  const inv=S.invoices.find(i=>i.id===id),v=cnValues();
  try{const p=CreditNotePolicy.plan(S,inv,v);printDoc({kind:'CN',draft:true,subtype:inv.subtype,irn:'—',origIrn:inv.no,reason:v.reason,note:v.note,issueDate:v.date,issueTime:'',seller:inv.seller,buyer:inv.buyer,lines:p.rows,net:p.net,vat:p.vat,total:p.total,ret:p.ret,retPct:p.retPct},'cn',true);}
  catch(e){toast(cnError(e),true);}
}
function cnFullCancel(id){
  const inv=S.invoices.find(i=>i.id===id),v=cnValues();
  try{
    if(!cnMayCancel())throw Error('Cancellation permission is required');
    if(!inv||CreditNotePolicy.matching(S,inv).length)throw Error('Invoice already has a correction');
    const p=CreditNotePolicy.plan(S,inv,v);
    if(p.total!==inv.total||p.rows.length!==inv.lines.filter(l=>l.net>0).length||p.rows.some(l=>l.qty!==inv.lines[l.originalLineIndex].qty||l.price!==inv.lines[l.originalLineIndex].price))throw Error(cnT('Full cancellation requires all original quantities and prices unchanged.','يتطلب الإلغاء الكامل كامل الكميات والأسعار الأصلية دون تعديل.'));
    if(!v.reason)throw Error(cnT('Enter the credit note reason.','أدخل سبب الإشعار.'));
    if(!confirm(cnT('Cancel this entire invoice and record the full sales reversal and any stock return? Only confirm a material return if the goods actually returned.','إلغاء كامل الفاتورة وتسجيل عكس المبيعات وأي إرجاع مخزني؟ لا تؤكد إرجاع المواد إلا بعد استلامها فعليًا.')))return;
    atomicRun(()=>{createCreditNote(id,v.reason,{date:v.date,note:v.note});if(cnDraftFor(id))S.creditNoteDrafts=cnDrafts().filter(d=>d.originalInvoiceId!==id);});
    cnClose();render();toast(cnT('Credit note issued','تم إصدار الإشعار الدائن'));
  }catch(err){toast(cnError(err),true);}
}
function cnPost(e,id){
  e.preventDefault();const v=cnValues();
  try{
    if(!cnMayPost())throw Error('Accounting posting permission is required');
    atomicRun(()=>{createCreditNote(id,v.reason,v);if(cnDraftFor(id))S.creditNoteDrafts=cnDrafts().filter(d=>d.originalInvoiceId!==id);});
    cnClose();render();toast(cnT('Credit note issued','تم إصدار الإشعار الدائن'));
  }catch(err){toast(cnError(err),true);}
  return false;
}
function invDrafts(){return S.invoiceDrafts||(S.invoiceDrafts=[]);}
function invDraftPlan(d){
  const so=S.salesOrders.find(s=>s.id===d.soId); if(!so) throw new Error('Select an open sales order');
  if(!d.date) throw new Error('Invoice date is required');
  const qtys={}; let n=0;
  so.lines.forEach(l=>{
    const rem=q4(l.qty-(l.invoicedQty||0)), want=Number((d.qtys||{})[l.id]||0);
    if(!(want>0)) return;
    if(!(want<=rem+1e-9)) throw new Error(`${l.desc}: quantity ${want} is more than the ${rem} remaining on ${so.no}`);
    qtys[l.id]=want; n++;
  });
  const extraLines=invExtraLines(d.extraLines);
  if(!n&&!extraLines.length) throw new Error('Enter a quantity to invoice on at least one line');
  return {so,qtys,extraLines};
}
function saveInvDraft(d,status,existingId){
  const {so,qtys,extraLines}=invDraftPlan(d);
  const retPct=Math.min(100,Math.max(0,Number(d.retPct)||0));
  if(status==='review') planInvoice({soId:so.id,date:d.date,retPct,note:d.note,qtys,whId:d.whId,dnIds:d.dnIds,custPoNo:d.custPoNo,extraLines});
  const prev=existingId?invDrafts().find(x=>x.id===existingId):null;
  const rec={id:prev?prev.id:uid('idr'), no:prev?prev.no:nextNo('IDR'), soId:so.id, soNo:so.no, date:d.date, retPct,
    note:String(d.note||''), qtys, dnIds:d.dnIds||[], status, updatedOn:today(), whId:d.whId||'',custPoNo:String(d.custPoNo||'').trim(),custPoDate:d.custPoDate||'',bankId:d.bankId||'',...(extraLines.length?{extraLines}:{})};
  if(d.zatcaDraft)rec.zatcaDraft=d.zatcaDraft;else if(prev?.zatcaDraft)rec.zatcaDraft=prev.zatcaDraft;
  const list=invDrafts(), i=prev?list.indexOf(prev):-1;
  if(i>=0) list[i]=rec; else list.push(rec);
  return rec;
}
function setInvDraftStatus(id,s){
  try{
    const r=invDrafts().find(x=>x.id===id); if(!r) return;
    if(!erpModuleWrite('sales')||!(r.status==='draft'&&s==='review'||r.status==='review'&&s==='draft'&&erpModuleAction('sales','cancel')))throw Error('Sales edit or cancellation permission is required.');
    atomicRun(()=>{if(s==='review') planInvoice({soId:r.soId,date:r.date,retPct:r.retPct,note:r.note,qtys:r.qtys,whId:r.whId,dnIds:r.dnIds,custPoNo:r.custPoNo,extraLines:r.extraLines});r.status=s;});render();toast(`${r.no}: ${DOC_STATUS[s]}`);
  }catch(err){toast(err.message,true);}
}
function finalizeInvDraft(id){
  try{const r=invDrafts().find(x=>x.id===id);if(!r)throw new Error('Invoice draft not found');if(!invPoConfirmed(r))return;
    const inv=atomicRun(()=>{const posted=createInvoice({soId:r.soId,date:r.date,retPct:r.retPct,note:r.note,qtys:r.qtys,whId:r.whId,dnIds:r.dnIds,custPoNo:r.custPoNo,custPoDate:r.custPoDate,extraLines:r.extraLines,bankId:r.bankId});
    S.invoiceDrafts=invDrafts().filter(x=>x.id!==id);if(draft.invEdit===id)draft.invEdit='';return posted;});save();render();toast(`Invoice ${inv.no} finalized and posted`);
  }catch(err){toast(err.message,true);}
}
function approveInvDraft(id){
  try{
    const r=invDrafts().find(x=>x.id===id); if(!r) return;
    if(r.status!=='review') throw new Error('Submit the draft for review before approving it');
    if(!invPoConfirmed(r))return;
    const inv=atomicRun(()=>{const posted=createInvoice({soId:r.soId,date:r.date,retPct:r.retPct,note:r.note,qtys:r.qtys,whId:r.whId,dnIds:r.dnIds,custPoNo:r.custPoNo,custPoDate:r.custPoDate,extraLines:r.extraLines,bankId:r.bankId});
    S.invoiceDrafts=invDrafts().filter(x=>x.id!==id);
    if(draft.invEdit===id) draft.invEdit='';
    return posted;});save(); render(); toast(`Invoice ${inv.no} issued from ${r.no}`);
  }catch(err){toast(err.message,true);}
}
function deleteInvDraft(id){
  const r=invDrafts().find(x=>x.id===id); if(!r) return;
  if(!confirm(`Delete invoice draft ${r.no}? This cannot be undone.`)) return;
  S.invoiceDrafts=invDrafts().filter(x=>x.id!==id);
  if(draft.invEdit===id) draft.invEdit='';
  save(); render(); toast(`Draft ${r.no} deleted`);
}
function editInvDraft(id){
  const r=invDrafts().find(x=>x.id===id); if(!r) return;
  draft.so=r.soId; draft.dnInv=(r.dnIds||[])[0]||''; draft.dnQ=null; draft.invEdit=id; ui.newOpen.inv=true; render(); fillInvDraftForm(r);
}
function fillInvDraftForm(r){
  const f=document.querySelector('form[onsubmit="return saveInv(event)"]'); if(!f) return;
  f.elements.date.value=r.date; f.elements.retPct.value=r.retPct;if(r.bankId&&f.elements.bankId)f.elements.bankId.value=r.bankId; f.elements.note.value=r.note||'';zatcaDraftFill(f,r);
  if(r.custPoNo)f.elements.custPoNo.value=r.custPoNo;if(r.custPoDate)f.elements.custPoDate.value=r.custPoDate;
  f.querySelectorAll('input[name^="q_"]').forEach(inp=>{inp.value=r.qtys[inp.name.slice(2)]||0;});
  for(const l of r.extraLines||[])invExtraAdd(f,l);
  f.scrollIntoView({behavior:'smooth',block:'start'});
}
function invDraftsCard(){
  const rows=invDrafts().slice().reverse().map(r=>{
    const n=Object.values(r.qtys).reduce((s,x)=>s+x,0);
    const act=r.status==='review'
      ?`<button onclick="approveInvDraft('${r.id}')">${ERPText.markupLabel("Approve &amp; issue")}</button> <button class="ghost" onclick="setInvDraftStatus('${r.id}','draft')">${ERPText.markupLabel("Back to draft")}</button>`
      :`<button onclick="finalizeInvDraft('${r.id}')">${ERPText.markupLabel("Finalize &amp; submit")}</button> <button class="ghost" onclick="editInvDraft('${r.id}')">${ERPText.markupLabel("Edit")}</button>`;
    return `<tr><td>${esc(r.no)}</td><td>${esc(r.soNo)}</td><td>${r.date}</td><td class="n">${n}</td><td>${statusPill(r.status)}</td>
      <td class="inline">${act} ${zatcaDraftButton('so',r.id)} ${erpPreviewButton(`printDraftDoc('so','${r.id}','draft',true)`)}<button class="ghost" onclick="printDraftDoc('so','${r.id}','draft')">${ERPText.markupLabel("Print draft")}</button> <button class="ghost" onclick="openEmailDoc('dso','${r.id}','draft')">${ERPText.markupLabel("Email")}</button> <button class="ghost" onclick="printDraftDoc('so','${r.id}','proforma')">${ERPText.markupLabel("Proforma")}</button> <button class="ghost" onclick="openEmailDoc('dso','${r.id}','proforma')">${ERPText.markupLabel("Email")}</button> <button class="ghost" onclick="deleteInvDraft('${r.id}')">${ERPText.markupLabel("Delete")}</button></td></tr>`;
  }).join('');
  if(!rows) return '';
  return `<div class="card"><h3>${ERPText.markupLabel("Invoice drafts")}</h3><p class="muted">Drafts do not post to the ledger. Approving a reviewed draft issues the invoice and posts it.</p>
    <table class="data"><tr><th>${ERPText.markupLabel("No.")}</th><th>${ERPText.markupLabel("Sales order")}</th><th>${ERPText.markupLabel("Date")}</th><th class="n">${ERPText.markupLabel("Qty")}</th><th>${ERPText.markupLabel("Status")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${rows}</table></div>`;
}
function saveInv(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{const action=e.submitter?.value||'draft';if(action==='printdraft'||action==='proforma'){dpOpen(dpHtml('so',{soId:f.soId,date:f.date,retPct:f.retPct,note:f.note,bankId:f.bankId,qtys:qtysFrom(f),custPoNo:f.custPoNo,extraLines:invExtraLines(invExtraRead(e.target))},action==='proforma'?'proforma':'draft'));}else if(action==='finalize'){const extraLines=invExtraRead(e.target);invExtraLines(extraLines);if(!invPoConfirmed(f))return false;const inv=atomicRun(()=>{const posted=createInvoice({soId:f.soId,date:f.date,retPct:f.retPct,note:f.note,bankId:f.bankId,qtys:qtysFrom(f),whId:f.whId,custPoNo:f.custPoNo,custPoDate:f.custPoDate,extraLines:invExtraRead(e.target),dnIds:(draft.dnInv&&draft.so===f.soId)?[draft.dnInv]:(invDrafts().find(x=>x.id===draft.invEdit)?.dnIds||[])});draft.dnInv='';draft.dnQ=null;if(draft.invEdit)S.invoiceDrafts=invDrafts().filter(x=>x.id!==draft.invEdit);draft.so='';draft.invEdit='';ui.newOpen.inv=false;return posted;});save();render();toast(`Invoice ${inv.no} finalized and posted`);}
    else{const st=action==='review'?'review':'draft';const rec=saveInvDraft({soId:f.soId,date:f.date,retPct:f.retPct,note:f.note,bankId:f.bankId,qtys:qtysFrom(f),whId:f.whId,custPoNo:f.custPoNo,custPoDate:f.custPoDate,extraLines:invExtraRead(e.target),zatcaDraft:zatcaDraftFromForm(f,invDrafts().find(x=>x.id===draft.invEdit)?.zatcaDraft),dnIds:draft.dnInv?[draft.dnInv]:(invDrafts().find(x=>x.id===draft.invEdit)?.dnIds||[])},st,draft.invEdit||'');draft.so='';draft.invEdit='';ui.newOpen.inv=false;save();render();toast(st==='review'?`${rec.no} submitted for review`:`${rec.no} saved as draft`);}
  }catch(err){toast(err.message,true);}return false;}
function billDrafts(){return S.billDrafts||(S.billDrafts=[]);}
let billDraftFileId='';
function toggleBillDraftFiles(id){billDraftFileId=billDraftFileId===id?'':id;render();}
function completeBillDraft(id,bill){
  const draft=billDrafts().find(record=>record.id===id);
  if(!draft)throw Error('Bill draft not found');
  const files=(S.billAttachments||[]).filter(file=>file.billId===id);
  if(files.length&&bill.supplierId!==draft.supplierId)throw Error('Remove the draft attachments before changing its supplier.');
  for(const file of files)file.billId=bill.id;
  S.billDrafts=billDrafts().filter(record=>record.id!==id);
  if(billDraftFileId===id)billDraftFileId='';
}
function saveBillDraftData(d,existingId){
  const prev=existingId?billDrafts().find(x=>x.id===existingId):null;
  const supplierId=d.supplierId||S.purchaseOrders.find(order=>order.id===d.poId)?.supplierId||'';
  if(prev&&supplierId!==prev.supplierId&&(S.billAttachments||[]).some(file=>file.billId===prev.id))
    throw Error('Remove the draft attachments before changing its supplier.');
  const rec={id:prev?prev.id:uid('bdr'),no:prev?prev.no:nextNo('BDR'),direct:!!d.direct,poId:d.poId||'',supplierId,supplierInvNo:String(d.supplierInvNo||''),stsId:String(d.stsId||''),date:d.date||today(),note:String(d.note||''),qtys:d.qtys||{},lines:d.lines||[],status:'draft',updatedOn:today(),resetNo:String(d.keepNo!==undefined?d.keepNo:(prev&&prev.resetNo)||'').trim()};
  const list=billDrafts(),idx=prev?list.indexOf(prev):-1;if(idx>=0)list[idx]=rec;else list.push(rec);return rec;
}
function finalizeBillDraft(id){
  try{const r=billDrafts().find(x=>x.id===id);if(!r)throw new Error('Bill draft not found');
    const bill=atomicRun(()=>{const posted=createBill(r.direct?{direct:true,supplierId:r.supplierId,supplierInvNo:r.supplierInvNo,stsId:r.stsId,date:r.date,note:r.note,lines:r.lines,keepNo:r.resetNo}:{poId:r.poId,supplierInvNo:r.supplierInvNo,stsId:r.stsId,date:r.date,note:r.note,qtys:r.qtys,whId:r.whId,keepNo:r.resetNo});
    completeBillDraft(id,posted);return posted;});save();render();toast(`Vendor bill ${bill.no} finalized and posted`);
  }catch(err){toast(err.message,true);}
}
function editBillDraft(id){
  const r=billDrafts().find(x=>x.id===id);if(!r)return;
  billDraftEdit=id;
  if(r.direct){ui.newOpen.dbill=true;render();const f=document.querySelector('form[onsubmit="return saveBillDirect(event)"]');if(!f)return;
    f.elements.supplierId.value=r.supplierId;f.elements.supplierInvNo.value=r.supplierInvNo;f.elements.date.value=r.date;f.elements.note.value=r.note||'';
    fillLineEditor('dbillL',r.lines||[]);if(f.elements.stsId){f.elements.supplierId.dispatchEvent(new Event('change'));f.elements.stsId.value=r.stsId||'';}
  }else{draft.po=r.poId;ui.newOpen.bill=true;render();const f=document.querySelector('form[onsubmit="return saveBill(event)"]');if(!f)return;
    f.elements.supplierInvNo.value=r.supplierInvNo;f.elements.date.value=r.date;f.elements.note.value=r.note||'';if(f.elements.stsId)f.elements.stsId.value=r.stsId||'';
  }
  window.scrollTo({top:0,behavior:'smooth'});
}
function fillLineEditor(id,lines){const box=document.getElementById(id);if(!box)return;box.innerHTML='';(lines||[]).forEach(l=>{addLine(id);const r=box.lastElementChild;
  {const sel=r.querySelector('.li'),it=l.itemId&&(S.items||[]).find(x=>x.id===l.itemId);if(sel&&it&&!sel.querySelector(`option[value="${CSS.escape(it.id)}"]`))sel.insertAdjacentHTML('beforeend',`<option value="${esc(it.id)}">${esc(it.code)} · ${esc(it.name)} (${ERPText.text('archived')})</option>`);}
  r.querySelector('.li').value=l.itemId||'';r.querySelector('.ld').value=l.desc||'';r.querySelector('.lda').value=l.descAr||'';r.querySelector('.la').value=l.account||'';r.querySelector('.lc').value=l.cat||'S';r.querySelector('.lq').value=l.qty??1;r.querySelector('.lp').value=l.price??0;r.querySelector('.lr').value=l.reason||''; if(r.querySelector('.lb')) r.querySelector('.lb').value=l.brand||''; if(r.querySelector('.llt')) r.querySelector('.llt').value=l.leadTime||'';
  if(r.querySelector('.lu'))r.querySelector('.lu').value=l.unit||'';if(r.querySelector('.lm'))r.querySelector('.lm').value=l.mob||'';
  if(typeof rentalFillMachine==='function')rentalFillMachine(r,l);
});}
function deleteBillDraft(id){if((S.billAttachments||[]).some(file=>file.billId===id))return toast('Remove the draft attachments before deleting the draft.',true);if(!confirm('Delete this unposted vendor bill draft?'))return;S.billDrafts=billDrafts().filter(x=>x.id!==id);save();render();toast('Bill draft deleted');}
function billDraftsCard(){const rows=billDrafts().slice().reverse().map(r=>`<tr><td>${esc(r.no)}${r.resetNo?` <span class="muted">(was ${esc(r.resetNo)})</span>`:''}</td><td>${esc(r.supplierInvNo||'—')}</td><td>${r.date}</td><td>${esc(supName(r.supplierId)||S.purchaseOrders.find(p=>p.id===r.poId)?.no||'—')}</td><td><span class="pill open">${ERPText.markupLabel("Draft · not posted")}</span></td><td class="inline"><button onclick="finalizeBillDraft('${r.id}')">${ERPText.markupLabel("Finalize &amp; submit")}</button> <button class="ghost" onclick="editBillDraft('${r.id}')">${ERPText.markupLabel("Edit")}</button> ${erpPreviewButton(`printDraftDoc('bill','${r.id}','draft',true)`)}<button class="ghost" onclick="printDraftDoc('bill','${r.id}','draft')">${ERPText.markupLabel("Print draft")}</button> <button class="ghost" onclick="openEmailDoc('dbill','${r.id}','draft')">${ERPText.markupLabel("Email")}</button> <button class="ghost" onclick="deleteBillDraft('${r.id}')">${ERPText.markupLabel("Delete")}</button> <button type="button" class="ghost" onclick="toggleBillDraftFiles(${jsAttrString(r.id)})">${ERPText.markupLabel("Attachments")}</button></td></tr>${billDraftFileId===r.id?`<tr><td colspan="6">${billAttachHtml(r)}</td></tr>`:''}`).join('');return `<div class="card"><h3>${ERPText.markupLabel("Vendor bill drafts")}</h3><p class="muted">Drafts are saved without creating journal entries, payables or VAT postings. Finalize &amp; submit validates the bill and posts it to the ledger.</p><table class="data"><tr><th>${ERPText.markupLabel("Draft ref.")}</th><th>${ERPText.markupLabel("Supplier invoice")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Supplier / PO")}</th><th>${ERPText.markupLabel("Status")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${rows||'<tr><td colspan="6" class="muted">No vendor bill drafts</td></tr>'}</table></div>`;}
function saveBill(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{const st=e.submitter?.value||'finalize';if(st==='draft'){const rec=saveBillDraftData({...f,qtys:qtysFrom(f)},billDraftEdit||'');billDraftEdit='';draft.po='';ui.newOpen.bill=false;save();render();toast(`${rec.no} saved as draft`);}else{const bill=atomicRun(()=>{const posted=createBill({...f,qtys:qtysFrom(f)});if(billDraftEdit)completeBillDraft(billDraftEdit,posted);billDraftEdit='';draft.po='';ui.newOpen.bill=false;return posted;});save();render();toast('Bill finalized and posted');}}catch(err){toast(err.message,true);}return false;}
function saveQT(e){e.preventDefault();const fd=new FormData(e.target);const f=Object.fromEntries(fd);
  const col=k=>fd.getAll(k);
  const d1=col('tsd'),e1=col('tse'),b1=col('tsb'),q1=col('tsq'),r1=col('tsr'),m1=col('tsm');
  const timesheet=d1.map((_,i)=>({date:d1[i],equipment:e1[i],basis:b1[i],qty:q1[i],rate:r1[i],remarks:m1[i]}));
  const ex=draft.qtEdit?S.quotations.find(q=>q.id===draft.qtEdit):null;
  try{const q=createQuotation({...f,gate:true,contact:qtCfg().contacts[Number(f.contactIdx)]||null,useTimesheet:f.useTs==='yes',timesheet,lines:readLines('qtL'),asRevision:f.asRevision==='yes',status:statusFromEvent(e)},ex);
    if(!ex&&draft.qtLead){linkLeadQuote(draft.qtLead,q);draft.qtLead='';}
    ui.newOpen.qt=false; draft.qtEdit=''; save(); render(); toast(ex?(f.asRevision==='yes'?`Quotation ${q.no} saved as ${revLabel(q)}`:`Quotation ${q.no} updated`):'Quotation saved');}catch(err){toast(err.message,true);}return false;}
function saveCPO(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{createCustomerPO({...f,lines:readLines('cpoL')});ui.newOpen.cpo=false;save();render();toast('Customer PO saved');}catch(err){toast(err.message,true);}return false;}
function saveSO(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{const so=createSalesOrder({...f,gate:true,qtys:qtysFrom(f)});draft.cpo='';ui.newOpen.so=false;save();render();toast(`Sales order ${so.no} created`);}catch(err){toast(err.message,true);}return false;}
function savePO(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{createPurchaseOrder({...f,lines:readLines('poL'),status:statusFromEvent(e)});ui.newOpen.po=false;save();render();toast('Purchase order saved');}catch(err){toast(err.message,true);}return false;}
function saveTerms(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  const t=String(f.terms||'').trim();
  if(!t){toast('Terms cannot be empty',true);return false;}
  S.settings={...S.settings,terms:t}; save(); render(); toast('Terms saved'); return false;}
function saveJE(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{post(f.date,f.memo||'Manual journal',readJLines('jl'),'JE',f.journal||'MISC');save();render();toast('Journal entry posted');}catch(err){toast(err.message,true);}return false;}
function savePartyRecord(kind,fields){
  if(!erpModuleWrite(kind==='cust'?'sales':'purchase'))throw Error('Edit permission required');
  const existing=fields.partyId?partyList(kind).find(p=>p.id===fields.partyId):null;
  if(fields.partyId&&!existing)throw Error('Contact no longer exists');
  return atomicRun(()=>{
    const party=addParty(kind,fields,existing);
    auditLog('contact',party.id,existing?'Contact updated':'Contact added');
    return party;
  });
}
function saveParty(e,kind){
  e.preventDefault();
  try {
    const fields=Object.fromEntries(new FormData(e.target));
    savePartyRecord(kind,fields);
    delete draft['partyEdit_'+kind];
    save(); render(); toast(fields.partyId?'Contact updated':'Contact added');
  } catch(err) { toast(err.message,true); }
  return false;
}
function saveAcc(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{addAccount(f);save();render();toast('Account added');}catch(err){toast(err.message,true);}return false;}
function addAccount(d){
  const code=String(d.code||'').trim();
  if(!/^\d{4,6}$/.test(code)) throw new Error('Account code must be 4–6 digits');
  if(acc(code)) throw new Error('That code already exists');
  if((S.retiredAccounts||[]).includes(code)) throw new Error('That code was deleted earlier and cannot be reused');
  if(!String(d.name||'').trim()) throw new Error('Account name is required');
  const cls=OTYPE_CLASS[d.type]?classFor(d.type,null):(TYPES[d.type]?d.type:null);
  if(!cls) throw new Error('Choose an account type');
  const account={code,name:String(d.name).trim(),nameAr:String(d.nameAr||'').trim(),type:cls,otype:OTYPE_CLASS[d.type]?d.type:undefined,active:d.active!==false};
  S.coa.push(account);
  S.coa.sort((a,b)=>a.code.localeCompare(b.code));
  return account;
}
function saveAsset(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{addAsset(f);save();render();toast('Asset capitalised');}catch(err){toast(err.message,true);}return false;}
function doDep(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{runDep(f.month);save();render();toast('Depreciation posted');}catch(err){toast(err.message,true);}return false;}
function bankFromForm(f,n){const v=k=>String(f['bank'+k+n]||'').trim();return {accName:v('AccName'),accNo:v('AccNo'),bank:v('Name'),iban:v('Iban').replace(/\s+/g,'').toUpperCase()};}
function saveCompany(e){
  e.preventDefault();if(!erpModuleWrite('settings'))return toast('Company settings are read-only.',true);
  const f=Object.fromEntries(new FormData(e.target));
  try{
    const vat=String(f.vatNo||'').trim();
    if(vat&&!validVat(vat)) throw new Error('VAT number must be 15 digits, starting and ending with 3');
    const fs0=f.fyStart||S.fyStart; if(f.fyEnd&&fs0&&f.fyEnd<=fs0) throw new Error('Fiscal year end must be after the fiscal year start');
    S.company={...S.company,nameEn:f.nameEn.trim(),nameAr:f.nameAr.trim(),crn:f.crn.trim(),vatNo:vat,
      street:f.street.trim(),city:f.city.trim(),postal:f.postal.trim(),phone:f.phone.trim(),
      bank:bankFromForm(f,''),banks:[bankFromForm(f,'2'),bankFromForm(f,'3')],defaultBank:['1','2','3'].includes(f.defaultBank)?f.defaultBank:'1'};
    const fiscal=zatcaProfileFromForm(f,S.company.zatcaProfile);if(fiscal)S.company.zatcaProfile=fiscal;
    if(f.fyStart) S.fyStart=f.fyStart;
    if(f.fyEnd!==undefined)S.fyEnd=f.fyEnd||'';
    save();render();toast('Company profile saved');
  }catch(err){toast(err.message,true);}
  return false;
}
function repChange(f){const d=Object.fromEntries(new FormData(f));rep={type:d.type,from:d.from||'',to:d.to||'',acc:d.acc};render();}

/* ---------- reports ---------- */
function rTB(from,to){
  const m=sums(from,to),show=globalThis.rcDisplayMode; let td=0,tc=0,h='';
  S.coa.forEach(a=>{
    if(!m[a.code]&&show!=='all') return;
    const x=m[a.code]||{d:0,c:0},net=r2(x.d-x.c), dr=net>0?net:0, cr=net<0?-net:0;
    if(!dr&&!cr&&show!=='all'&&show!=='movements') return;
    td=r2(td+dr); tc=r2(tc+cr);
    h+=`<tr><td>${a.code}</td><td>${esc(a.name)}</td><td class="n">${dr?fmt(dr):''}</td><td class="n">${cr?fmt(cr):''}</td></tr>`;
  });
  return `<table><tr><th>${ERPText.markupLabel("Code")}</th><th>${ERPText.markupLabel("Account")}</th><th class="n">${ERPText.markupLabel("Debit")}</th><th class="n">${ERPText.markupLabel("Credit")}</th></tr>${h}
    <tr class="tot"><td colspan="2">${ERPText.markupLabel("Total")}</td><td class="n">${fmt(td)}</td><td class="n">${fmt(tc)}</td></tr></table>
    <p>${Math.abs(td-tc)<0.005?'<span class="good">Ledger is in balance ✓</span>':("<span class=\"bad\">"+ERPText.markupLabel("Out of balance by")+" ")+fmt(td-tc)+'</span>'}</p>`;
}
function rIS(from,to){
  const m=sums(from,to), R=accRows(['revenue'],m), E=accRows(['expense'],m), net=r2(R.t-E.t);
  return `<h3>${ERPText.markupLabel("Revenue")}</h3><table>${R.h}<tr class="tot"><td colspan="2">${ERPText.markupLabel("Total revenue")}</td><td class="n">${fmt(R.t)}</td></tr></table>
    <h3>${ERPText.markupLabel("Expenses")}</h3><table>${E.h}<tr class="tot"><td colspan="2">${ERPText.markupLabel("Total expenses")}</td><td class="n">${fmt(E.t)}</td></tr></table>
    <h3>${ERPText.markupLabel("Result")}</h3><table><tr class="tot"><td colspan="2">${ERPText.markupLabel("Net profit / (loss)")}</td><td class="n ${net<0?'bad':'good'}">${fmt(net)}</td></tr></table>`;
}
function rBS(asOf){
  const m=sums(null,asOf), pm=sums(S.fyStart,asOf);
  const A=accRows(['asset','contra'],m), L=accRows(['liability'],m), Q=accRows(['equity'],m);
  const profit=r2(sumType(pm,'revenue')-sumType(pm,'expense'));
  const prior=r2(sumType(m,'revenue')-sumType(m,'expense')-profit);
  const diff=r2(A.t-(L.t+Q.t+prior+profit));
  return `<h3>${ERPText.markupLabel("Assets")}</h3><table>${A.h}<tr class="tot"><td colspan="2">${ERPText.markupLabel("Total assets")}</td><td class="n">${fmt(A.t)}</td></tr></table>
    <h3>${ERPText.markupLabel("Liabilities")}</h3><table>${L.h}<tr class="tot"><td colspan="2">${ERPText.markupLabel("Total liabilities")}</td><td class="n">${fmt(L.t)}</td></tr></table>
    <h3>${ERPText.markupLabel("Equity")}</h3><table>${Q.h}<tr><td colspan="2">${ERPText.markupLabel("Prior-period unclosed earnings")}</td><td class="n">${fmt(prior)}</td></tr>
    <tr><td colspan="2">${ERPText.markupLabel("Profit (Loss) to report")}</td><td class="n">${fmt(profit)}</td></tr>
    <tr class="tot"><td colspan="2">${ERPText.markupLabel("Total equity")}</td><td class="n">${fmt(r2(Q.t+prior+profit))}</td></tr></table>
    <p>${Math.abs(diff)<0.005?'<span class="good">Balanced ✓ (assets = liabilities + equity)</span>':("<span class=\"bad\">"+ERPText.markupLabel("Out of balance by")+" ")+fmt(diff)+'</span>'}</p>`;
}
function rAging(isAR,asOf){
  const list=isAR?S.invoices:S.bills, parties=isAR?S.customers:S.suppliers;
  const rows=list.filter(d=>d.date<=asOf).map(d=>{
    const out=isAR?invCalc(d).out:r2(d.total-d.paid);
    const p=parties.find(x=>x.id===(isAR?d.customerId:d.supplierId));
    return {d,out,name:p?p.name:'—',days:daysBetween(d.due,asOf)};
  }).filter(x=>x.out>0.005);
  const bk=days=>days<=0?'Current':days<=30?'1–30':days<=60?'31–60':days<=90?'61–90':'90+';
  const order=['Current','1–30','31–60','61–90','90+'], B={};
  rows.forEach(x=>{const k=bk(x.days);B[k]=r2((B[k]||0)+x.out);});
  const cards=order.map(k=>`<div class="card kpi"><div class="l">${k} ${ERPText.markupLabel("days")}</div><div class="v">${fmt(B[k]||0)}</div></div>`).join('');
  const body=rows.map(x=>`<tr><td>${esc(x.name)}</td><td>${x.d.no}</td><td>${x.d.date}</td><td>${x.d.due}</td>
    <td class="n">${fmt(x.out)}</td><td class="n">${x.days>0?x.days:0}</td><td>${bk(x.days)}</td></tr>`).join('')
    ||'<tr><td colspan="7" class="muted">Nothing outstanding</td></tr>';
  return `<div class="kpis">${cards}</div><table><tr><th>${ERPText.markupLabel("Party")}</th><th>${ERPText.markupLabel("Document")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Due")}</th>
    <th class="n">${ERPText.markupLabel("Outstanding")}</th><th class="n">${ERPText.markupLabel("Days past due")}</th><th>${ERPText.markupLabel("Bucket")}</th></tr>${body}
    <tr class="tot"><td colspan="4">${ERPText.markupLabel("Total")}</td><td class="n">${fmt(r2(Object.values(B).reduce((s,v)=>s+v,0)))}</td><td colspan="2"></td></tr></table>`;
}
function rVAT(from,to){
  const {sales,purch}=taxDocumentTotals(from,to);
  const outVat=sales.S.vat, inVat=purch.S.vat, net=r2(outVat-inVat);
  const led=sums(from,to), ledNet=vatLedgerNet(code=>[0,0,led[code]?.d||0,led[code]?.c||0]), diff=r2(ledNet-net);
  return `<h3>${ERPText.markupLabel("Sales (output)")}</h3><table>
    <tr><td>Standard-rated sales – taxable value (S)</td><td class="n">${fmt(sales.S.taxable)}</td></tr>
    <tr><td>${ERPText.markupLabel("Output VAT on standard-rated sales")}</td><td class="n">${fmt(outVat)}</td></tr>
    <tr><td>${ERPText.markupLabel("Zero-rated sales (Z)")}</td><td class="n">${fmt(sales.Z.taxable)}</td></tr>
    <tr><td>${ERPText.markupLabel("Exempt sales (E)")}</td><td class="n">${fmt(sales.E.taxable)}</td></tr>
    <tr><td>${ERPText.markupLabel("Out-of-scope sales (O)")}</td><td class="n">${fmt(sales.O.taxable)}</td></tr></table>
    <h3>${ERPText.markupLabel("Purchases (input)")}</h3><table>
    <tr><td>Standard-rated purchases – taxable value</td><td class="n">${fmt(purch.S.taxable)}</td></tr>
    <tr><td>${ERPText.markupLabel("Input VAT recoverable")}</td><td class="n">${fmt(inVat)}</td></tr></table>
    <h3>${ERPText.markupLabel("Result")}</h3><table><tr class="tot"><td>Net VAT ${net>=0?ERPText.text("payable"):'refundable'}</td><td class="n ${net>=0?'bad':'good'}">${fmt(Math.abs(net))}</td></tr></table>
    <p class="muted">Ledger check (${esc(vatLedgerLabel())}): ${fmt(ledNet)} · difference vs documents: <span class="${Math.abs(diff)<0.005?'good':'bad'}">${fmt(diff)}</span>.
    Credit notes are netted by their issue date. Refunds and VAT on fixed-asset purchases must be captured through bills.</p>`;
}
function rGL(code,from,to){
  const a=acc(code); if(!a) return '<p>Choose an account.</p>';
  let run=from?balOf(sums(null,addDays(from,-1)),code):0;
  let h=`<tr class="tot"><td colspan="5">${ERPText.markupLabel("Opening balance")}</td><td class="n">${fmt(run)}</td></tr>`;
  S.journal.filter(j=>inRange(j.date,from,to)).sort(byDate).forEach(j=>j.lines.forEach(l=>{
    if(l.account!==code) return;
    run=r2(run+(isDr(a)?l.debit-l.credit:l.credit-l.debit));
    h+=`<tr><td>${j.date}</td><td>${esc(j.id)}</td><td>${esc(j.memo)}</td><td class="n">${l.debit?fmt(l.debit):''}</td>
        <td class="n">${l.credit?fmt(l.credit):''}</td><td class="n">${fmt(run)}</td></tr>`;
  }));
  return `<h3>${a.code} · ${esc(a.name)}</h3><table><tr><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Entry")}</th><th>${ERPText.markupLabel("Memo")}</th><th class="n">${ERPText.markupLabel("Debit")}</th>
    <th class="n">${ERPText.markupLabel("Credit")}</th><th class="n">${ERPText.markupLabel("Balance")}</th></tr>${h}</table>`;
}

/* ---------- search filter for tables ---------- */
function flt(el){
  const q=el.value.trim().toLowerCase();
  el.closest('.card').querySelectorAll('table tr').forEach((tr,i)=>{
    if(i===0||tr.classList.contains('tot')) return;
    tr.style.display=!q||tr.textContent.toLowerCase().includes(q)?'':'none';
  });
}
const searchBox=(showExport=true)=>`<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px"><input class="search" placeholder="Search…" oninput="flt(this)" style="width:260px">${showExport?`<button type="button" class="ghost" onclick="xlsCard(this)">${ERPText.markupLabel("Excel")}</button>`:''}</div>`;
// Excel export of the table on the current card; only rows the search box leaves visible are exported
function xlsCard(el){
  const card=el.closest('.card'), t=card&&card.querySelector('table');
  if(!t){toast('Nothing to export',true);return;}
  const trs=[...t.querySelectorAll('tr')]; if(!trs.length) return;
  const head=[...trs[0].children];
  const cols=head.map((h,i)=>i).filter(i=>!['actions','print','record payment'].includes(head[i].textContent.trim().toLowerCase()));
  const H=cols.map(i=>head[i].textContent.trim());
  const N=cols.map((i,k)=>head[i].classList.contains('n')?k:-1).filter(k=>k>=0);
  const body=trs.slice(1).filter(tr=>tr.style.display!=='none'&&!tr.dataset.lsHead&&!tr.classList.contains('tot')&&!tr.querySelector('td[colspan]'));
  const rows=body.map(tr=>cols.map((i,k)=>{
    const td=tr.children[i];
    if(!td||td.querySelector('button,select,input,form,a')) return '';
    const s=td.textContent.replace(/\s+/g,' ').trim();
    if(!N.includes(k)) return s;
    const n=Number(s.replace(/[^0-9.\-]/g,''));
    return /\d/.test(s)&&!isNaN(n)?n:s;
  }));
  const title=(card.querySelector('h3')?.textContent||document.querySelector('#app h2')?.textContent||'export').trim();
  const name=title.replace(/[^A-Za-z0-9]+/g,'-').replace(/^-+|-+$/g,'').toLowerCase()||'export';
  xlsDownload(`${name}-${today()}.xlsx`,name.slice(0,31),H,rows,N);
}

/* ---------- chart of accounts (editable) ---------- */
const SYSTEM_ACCOUNTS=['1000','1100','1200','1210','1300','1500','1510','2000','2100','2290','1450','3000','4000','4010','4020','5030'];
// Account types as the Odoo chart names them (the chart sheet). Each Odoo type gives one of the six classes
// above, which still drive posting, VAT and the reports. A contra account stays contra when its label is an asset type.
const OTYPE_CLASS={'Bank and Cash':'asset','Current Assets':'asset','Fixed Assets':'asset','Non-current Assets':'asset','Receivable':'asset',
  'Current Liabilities':'liability','Non-current Liabilities':'liability','Payable':'liability',
  'Equity':'equity','Current Year Earnings':'equity','Income':'revenue','Other Income':'revenue',
  'Expenses':'expense','Cost of Revenue':'expense','Depreciation':'expense'};
const OTYPES=Object.keys(OTYPE_CLASS);
const OTYPE_BY_CLASS={asset:'Current Assets',contra:'Fixed Assets',liability:'Current Liabilities',equity:'Equity',revenue:'Income',expense:'Expenses'};
// the label for each code of the chart sheet (codes are the app's own codes)
const COA_OTYPE={
 "1010":"Bank and Cash",
 "1011":"Bank and Cash",
 "1012":"Bank and Cash",
 "1013":"Bank and Cash",
 "1014":"Bank and Cash",
 "1015":"Bank and Cash",
 "1016":"Bank and Cash",
 "1017":"Bank and Cash",
 "1018":"Bank and Cash",
 "1019":"Bank and Cash",
 "1020":"Bank and Cash",
 "1021":"Bank and Cash",
 "1022":"Bank and Cash",
 "1023":"Bank and Cash",
 "1024":"Bank and Cash",
 "1025":"Bank and Cash",
 "1220":"Receivable",
 "1221":"Receivable",
 "1400":"Current Assets",
 "1401":"Current Assets",
 "1402":"Current Assets",
 "1403":"Current Assets",
 "1404":"Current Assets",
 "1405":"Current Assets",
 "1406":"Current Assets",
 "1407":"Current Assets",
 "1408":"Current Assets",
 "1409":"Current Assets",
 "1410":"Current Assets",
 "1411":"Current Assets",
 "1412":"Current Assets",
 "1413":"Current Assets",
 "1414":"Current Assets",
 "1415":"Current Assets",
 "1416":"Current Assets",
 "1417":"Current Assets",
 "1418":"Current Assets",
 "1419":"Current Assets",
 "1420":"Current Assets",
 "1421":"Current Assets",
 "1422":"Current Assets",
 "1423":"Current Assets",
 "1424":"Current Assets",
 "1425":"Current Assets",
 "1426":"Current Assets",
 "1427":"Current Assets",
 "1428":"Current Assets",
 "1429":"Current Assets",
 "1430":"Current Assets",
 "1431":"Current Assets",
 "1432":"Current Assets",
 "1433":"Current Assets",
 "1434":"Current Assets",
 "1435":"Current Assets",
 "1436":"Current Assets",
 "1437":"Current Assets",
 "1438":"Current Assets",
 "1439":"Current Assets",
 "1440":"Current Assets",
 "1441":"Current Assets",
 "1442":"Current Assets",
 "1443":"Current Assets",
 "1600":"Fixed Assets",
 "1601":"Fixed Assets",
 "1602":"Fixed Assets",
 "1603":"Fixed Assets",
 "1700":"Current Assets",
 "1701":"Current Assets",
 "1702":"Current Assets",
 "1703":"Fixed Assets",
 "1704":"Fixed Assets",
 "1800":"Non-current Assets",
 "2010":"Payable",
 "2400":"Current Liabilities",
 "2401":"Current Liabilities",
 "2402":"Current Liabilities",
 "2403":"Current Liabilities",
 "2404":"Current Liabilities",
 "2405":"Current Liabilities",
 "2406":"Current Liabilities",
 "2407":"Current Liabilities",
 "2408":"Current Liabilities",
 "2409":"Current Liabilities",
 "2410":"Current Liabilities",
 "2411":"Current Liabilities",
 "2412":"Current Liabilities",
 "2413":"Current Liabilities",
 "2414":"Current Liabilities",
 "2415":"Current Liabilities",
 "2416":"Current Liabilities",
 "2417":"Current Liabilities",
 "2600":"Non-current Liabilities",
 "2601":"Non-current Liabilities",
 "2602":"Non-current Liabilities",
 "3000":"Equity",
 "3100":"Equity",
 "3200":"Current Year Earnings",
 "4100":"Income",
 "4101":"Income",
 "4102":"Income",
 "4103":"Income",
 "4104":"Income",
 "4105":"Income",
 "4106":"Income",
 "4107":"Income",
 "4108":"Income",
 "4109":"Income",
 "4110":"Income",
 "4111":"Income",
 "4200":"Other Income",
 "4201":"Other Income",
 "5100":"Expenses",
 "5200":"Cost of Revenue",
 "5201":"Cost of Revenue",
 "5202":"Cost of Revenue",
 "5203":"Cost of Revenue",
 "5204":"Cost of Revenue",
 "5205":"Cost of Revenue",
 "5300":"Depreciation",
 "5301":"Depreciation",
 "5302":"Depreciation",
 "5400":"Expenses",
 "5401":"Expenses",
 "5402":"Expenses",
 "5403":"Expenses",
 "5404":"Expenses",
 "5405":"Expenses",
 "5406":"Expenses",
 "5407":"Expenses",
 "5408":"Expenses",
 "5409":"Expenses",
 "5410":"Expenses",
 "5411":"Expenses",
 "5412":"Expenses",
 "5413":"Expenses",
 "5414":"Expenses",
 "5415":"Expenses",
 "5416":"Expenses",
 "5417":"Expenses",
 "5418":"Expenses",
 "5419":"Expenses",
 "5420":"Expenses",
 "5421":"Expenses",
 "5422":"Expenses",
 "5423":"Expenses",
 "5424":"Expenses",
 "5425":"Expenses",
 "5426":"Expenses",
 "5427":"Expenses",
 "5428":"Expenses",
 "5429":"Expenses",
 "5430":"Expenses",
 "5431":"Expenses",
 "5432":"Expenses",
 "5433":"Expenses",
 "5434":"Expenses",
 "5435":"Expenses",
 "5436":"Expenses",
 "5437":"Expenses",
 "5438":"Expenses",
 "5439":"Expenses",
 "5440":"Expenses",
 "5441":"Expenses",
 "5442":"Expenses",
 "5443":"Expenses",
 "5444":"Expenses",
 "5445":"Expenses",
 "5446":"Expenses",
 "5447":"Expenses",
 "5448":"Expenses",
 "5449":"Expenses",
 "5450":"Expenses",
 "5451":"Expenses",
 "5452":"Expenses",
 "5453":"Expenses",
 "5454":"Expenses",
 "5455":"Expenses",
 "5456":"Expenses",
 "5457":"Expenses",
 "5458":"Expenses",
 "5459":"Expenses",
 "5460":"Expenses",
 "5461":"Expenses",
 "5462":"Expenses",
 "5463":"Expenses",
 "5464":"Expenses",
 "5465":"Expenses",
 "5466":"Expenses",
 "5467":"Expenses",
 "5468":"Expenses",
 "5469":"Expenses",
 "5470":"Expenses",
 "5471":"Expenses"};
const otypeOf=a=>a.otype||COA_OTYPE[a.code]||OTYPE_BY_CLASS[a.type];
const classFor=(label,current)=>{const c=OTYPE_CLASS[label]; return c==='asset'&&current==='contra'?'contra':c;};
const accUsed=code=>S.journal.some(j=>j.lines.some(l=>l.account===String(code)));
// an account can be deleted only when nothing uses it; otherwise the reason is returned
function accReferenced(code){
  const {coa,journal,retiredAccounts,...rest}=S;   // coa and posted lines are checked separately
  return JSON.stringify({...rest,journals:S.journals}).includes(`"${code}"`);
}
function accDeleteBlock(code){
  if(!acc(code)) return 'account not found';
  if(SYSTEM_ACCOUNTS.includes(String(code))) return 'system accounts cannot be deleted or deactivated';
  if(accUsed(code)) return 'it has posted entries; deactivate it instead';
  if(accReferenced(code)) return 'it is used by a journal, item, asset or other setting; change that first';
  return '';
}
function deleteAccount(code){
  const a=acc(code); if(!a) return;
  const why=accDeleteBlock(code);
  if(why){ toast(`Account ${code} cannot be deleted: ${why}`,true); return; }
  if(!confirm(`Delete account ${code} · ${a.name}? The code will not be reused.`)) return;
  S.coa=S.coa.filter(x=>x.code!==code);
  S.retiredAccounts=[...(S.retiredAccounts||[]),code];
  save(); render(); toast('Account deleted');
}
function updateAccount(code,f){
  const a=acc(code); if(!a) throw new Error('Account not found');
  const name=String(f.name||'').trim(); if(!name) throw new Error('Name is required');
  const label=f.type||otypeOf(a), cls=label===otypeOf(a)?a.type:OTYPE_CLASS[label]?classFor(label,a.type):(TYPES[label]?label:null);
  if(!cls) throw new Error('Invalid account type');
  if(cls!==a.type&&(SYSTEM_ACCOUNTS.includes(code)||accUsed(code))) throw new Error(`Account ${code} already has postings, so its class cannot change`);
  const active=f.active!=='no';
  if(!active&&SYSTEM_ACCOUNTS.includes(code)) throw new Error(`Account ${code} is used by the system and cannot be deactivated`);
  a.name=name; a.type=cls; if(OTYPE_CLASS[label]) a.otype=label; a.active=active;
}
function saveAccEdit(e,code){
  e.preventDefault(); const f=Object.fromEntries(new FormData(e.target));
  try{if(!erpModuleWrite('accounting'))throw Error('Edit access required');updateAccount(code,f);if(f.nameAr!==undefined)acc(code).nameAr=f.nameAr.trim();ledgerEditCode='';save();render();toast('Account updated');}catch(err){toast(err.message,true);}
  return false;
}
let ledgerEditCode='';
function openLedgerRow(code){
 if(!erpModuleWrite('accounting'))return;
 ledgerEditCode=code;render();
 const field=document.querySelector('#app input[form][name="name"]');
 if(code&&field){field.scrollIntoView({block:'center'});field.focus()}
}
let coaSort='code';
const COA_SORTS={
  code:(a,b)=>a.code.localeCompare(b.code,'en',{numeric:true}),
  'code-desc':(a,b)=>b.code.localeCompare(a.code,'en',{numeric:true}),
  name:(a,b)=>a.name.localeCompare(b.name,'en')||a.code.localeCompare(b.code,'en',{numeric:true}),
  type:(a,b)=>otypeOf(a).localeCompare(otypeOf(b))||a.code.localeCompare(b.code,'en',{numeric:true})};
function setCoaSort(v){ coaSort=COA_SORTS[v]?v:'code'; render(); }
function vCOA2(){
  const all=sums(null,today());
  const list=[...S.coa].sort(COA_SORTS[coaSort]||COA_SORTS.code);
  const typeOpts=(sel)=>OTYPES.map(k=>`<option value="${k}" ${k===sel?'selected':''}>${esc(ERPText.text(k))}</option>`).join('');
  const forms=list.filter(a=>ledgerEditCode===a.code).map(a=>`<form id="f-${a.code}" onsubmit="return saveAccEdit(event,'${a.code}')"></form>`).join('');
  const rows=list.map(a=>{
    if(!erpModuleWrite('accounting')||ledgerEditCode!==a.code)return `<tr><td>${esc(a.code)}</td><td>${esc(a.name)}${a.nameAr?'<br><bdi dir="rtl">'+esc(a.nameAr)+'</bdi>':''}</td><td>${esc(ERPText.text(otypeOf(a)))}</td><td>${ERPText.markupLabel(a.active===false?'Inactive':'Active')}</td><td class="n">${fmt(balOf(all,a.code))}</td><td>${erpModuleWrite('accounting')?'<button class="ghost" type="button" data-code="'+esc(a.code)+'" onclick="openLedgerRow(this.dataset.code)">'+ERPText.markupLabel("Edit")+'</button>':''}</td></tr>`;
    const sys=SYSTEM_ACCOUNTS.includes(a.code), locked=accUsed(a.code), why=accDeleteBlock(a.code);
    return `<tr class="editing-account"><td>${a.code}</td>
      <td><input form="f-${a.code}" name="name" value="${esc(a.name)}" required style="width:100%"><input form="f-${a.code}" name="nameAr" dir="rtl" aria-label="Arabic name" placeholder="الاسم بالعربية" value="${esc(a.nameAr||'')}" style="width:100%"></td>
      <td><select form="f-${a.code}" name="type" ${locked||sys?"disabled":""}>${typeOpts(otypeOf(a))}</select></td>
      <td><select form="f-${a.code}" name="active" ${sys?'disabled':''}><option value="yes" ${a.active!==false?'selected':''}>${ERPText.markupLabel("Active")}</option><option value="no" ${a.active===false?'selected':''}>${ERPText.markupLabel("Inactive")}</option></select>${sys?'<span class="muted">system</span>':''}</td>
      <td class="n">${fmt(balOf(all,a.code))}</td>
      <td><button form="f-${a.code}">${ERPText.markupLabel("Save")}</button> <button class="ghost" type="button" onclick="openLedgerRow('')">${ERPText.markupLabel("Cancel")}</button> <button class="ghost" type="button" onclick="deleteAccount('${a.code}')" ${why?`disabled title="${esc(why)}"`:''}>${ERPText.markupLabel("Delete")}</button></td></tr>`;
  }).join('');
  const opts=typeOpts('Expenses');
  return `<h2>${ERPText.markupLabel("Chart of accounts")}</h2>${directoryTransferBar('coa')}
  <div class="card"><h3>${ERPText.markupLabel("Add account")}</h3>
    <form class="grid" onsubmit="return saveAcc(event)">
      <label>${ERPText.markupLabel("Code (4–6 digits)")}<input name="code" required pattern="\\d{4,6}"></label>
      <label>${ERPText.markupLabel("Name")}<input name="name" required></label>
      <label>${document.documentElement?.lang==="ar"?"الاسم بالعربية":"Arabic name"}<input name="nameAr" dir="rtl"></label>
      <label>${ERPText.markupLabel("Type")}<select name="type">${opts}</select></label><button>${ERPText.markupLabel("Add account")}</button>
    </form>
    <p class="muted">Accounts used in posted entries can be renamed and deactivated but not re-typed. System accounts cannot be deactivated or deleted. An unused account can be deleted; its code is never reused.</p></div>
  ${forms}
  <div class="card"><p><label>${ERPText.markupLabel("Arrange by")} <select onchange="setCoaSort(this.value)">${[['code','Code (ascending)'],['code-desc','Code (descending)'],['name','Name'],['type','Type']].map(([k,l])=>`<option value="${k}" ${k===coaSort?'selected':''}>${l}</option>`).join('')}</select></label></p>${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("Code")}</th><th>${ERPText.markupLabel("Name")}</th><th>${ERPText.markupLabel("Type")}</th><th>${ERPText.markupLabel("Status")}</th><th class="n">${ERPText.markupLabel("Balance (today)")}</th><th></th></tr>${rows}</table></div>`;
}

/* ---------- items & services catalogue ---------- */
/* Product codes are generated in sequence: SA-EQ-00101, SA-EQ-00102, ... A number is never reused, even after a product is removed. */
const ITEM_CODE_PREFIXES={rental:'SA-EQ-',material:'SA-MT-'}, ITEM_CODE_START=101;
const itemPrefix=type=>ITEM_CODE_PREFIXES[type==='material'?'material':'rental'];
const itemSeqKey=type=>type==='material'?'itemCodeMT':'itemCode';
function itemCodeNumber(type){
  const pf=itemPrefix(type), re=new RegExp('^'+pf+'(\\d+)$');
  const scanned=S.items.reduce((m,i)=>{const x=re.exec(String(i.code||'')); return x?Math.max(m,Number(x[1])):m;},0);
  return Math.max((Number(S.seq?.[itemSeqKey(type)])||ITEM_CODE_START-1),scanned)+1;
}
const nextItemCode=type=>itemPrefix(type)+String(itemCodeNumber(type)).padStart(5,'0');
function itemProductFields(f){
  const material=f.elements.type.value==='material';
  for(const key of ['inventoryAccount','salesAccount','cost','price','minStock','reorderQty','trackLot','trackSerial']){
    f.elements[key].closest('label').hidden=!material;
  }
}
function itemTypeChanged(sel){ const f=sel.form; itemProductFields(f); if(f&&!draft.itemEdit) f.elements.code.value=nextItemCode(sel.value); }
function addItem(d,existing){
  let code=String(d.code||'').trim()||(existing?existing.code:''), genNum=0;
  const codeType=d.type==='material'?'material':'rental';
  if(!code){ genNum=itemCodeNumber(codeType); code=itemPrefix(codeType)+String(genNum).padStart(5,'0'); }
  const name=String(d.name||'').trim();
  if(!code) throw new Error('Item code is required');
  if(S.items.some(i=>i.code===code&&(!existing||i.id!==existing.id))) throw new Error(`Item code ${code} already exists`);
  if(!name) throw new Error('Item name is required');
  const type=d.type==='material'?'material':'rental';
  if(existing&&existing.type!==type&&S.stockMoves?.some(m=>m.itemId===existing.id))throw Error(ERPText.language==='ar'?'لا يمكن تغيير نوع صنف له حركات مخزون':'Cannot change type after stock movements');
  if(type==='rental'&&existing?.type!=='rental'&&!d.keepRates)d={...d,price:0,cost:0,inventoryAccount:'',minStock:0,reorderQty:0,trackLot:false,trackSerial:false};
  const pick=(k,types,label)=>{
    const v=String(d[k]||'').trim(); if(!v) return '';
    const a=acc(v);
    if(!a||a.active===false||!types.includes(a.type)) throw new Error(`${label}: choose an active ${types.join(' or ')} account`);
    return a.code;
  };
  let incomeAccount=pick('incomeAccount',['revenue'],'Income account');
  const salesAccount=pick('salesAccount',['revenue'],'Sales account');
  const payableAccount=pick('payableAccount',['liability'],'Payable account');
  const inventoryAccount=pick('inventoryAccount',['asset'],'Inventory account');
  let expenseAccount=pick('expenseAccount',['expense'],'Expense account');
  if(d.account&&!incomeAccount&&!salesAccount&&!expenseAccount){
    const a=acc(d.account);
    if(!a||a.active===false||!['revenue','expense'].includes(a.type)) throw new Error('Choose an active revenue or expense account');
    if(a.type==='revenue') incomeAccount=a.code; else expenseAccount=a.code;
  }
  const cat=d.cat||'S'; if(!CAT[cat]) throw new Error('Choose a VAT category');
  const reason=String(d.reason||'').trim();
  if(cat!=='S'&&!/^VATEX-[A-Z0-9-]+/.test(reason)) throw new Error('Non-standard VAT category needs a VATEX exemption code');
  // Equipment prices keep six decimals, so 10,000 a month divided into hours comes back as exactly 10,000.
  const money=type==='rental'||d.keepRates?r6:r2;
  const price=money(Number(d.price)||0); if(price<0) throw new Error('Price cannot be negative');
  const cost=money(Number(d.cost)||0); if(cost<0) throw new Error('Standard cost cannot be negative');
  const barcode=String(d.barcode||'').trim();
  if(barcode&&S.items.some(i=>String(i.barcode||'')===barcode&&(!existing||i.id!==existing.id))) throw new Error(`Barcode ${barcode} is already used by another product`);
  const minStock=Math.max(0,Number(d.minStock)||0), reorderQty=Math.max(0,Number(d.reorderQty)||0);
  const baseUnit=String(d.unit||'EA').trim()||'EA';
  const uoms=parseUoms(d.uoms,baseUnit);
  const trackLot=!!d.trackLot&&type==='material', trackSerial=!!d.trackSerial&&type==='material';
  const it={id:existing?existing.id:uid('item'),code,name,nameAr:String(d.nameAr||'').trim(),type,
    incomeAccount,salesAccount,payableAccount,inventoryAccount,expenseAccount,cost,
    // Optional default vendor of an equipment type or material; kept as it is by users who cannot see suppliers.
    ...(d.defaultVendorId!==undefined?{defaultVendorId:(S.suppliers||[]).some(x=>x.id===d.defaultVendorId)?d.defaultVendorId:''}:{}),
    account:incomeAccount||salesAccount||expenseAccount||'',
    ...(d.category!==undefined?{category:String(d.category).trim()}:{}),
    cat,reason:cat==='S'?'':reason,price,unit:baseUnit,barcode,minStock,reorderQty,uoms,trackLot,trackSerial};
  if(existing){Object.assign(existing,it); return existing;}
  if(genNum){ S.seq=S.seq||{}; S.seq[itemSeqKey(codeType)]=genNum; }
  S.items.push(it); return it;
}
function saveItem(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{const ex=draft.itemEdit?S.items.find(i=>i.id===draft.itemEdit):null;
    if(draft.itemEdit&&!ex) throw new Error('That item no longer exists');
    addItem(f,ex); draft.itemEdit=''; save(); render(); toast(ex?'Item updated':'Item added');}catch(err){toast(err.message,true);}return false;}
function deleteItem(id){
  const it=S.items.find(i=>i.id===id); if(!it) return;
  if(S.stockMoves.some(m=>m.itemId===id)){ toast('This product has stock movements and cannot be removed.',true); return; }
  if(!confirm(`Remove item ${it.code}? Posted documents keep their own copy of the line.`)) return;
  S.items=S.items.filter(i=>i.id!==id); if(draft.itemEdit===id) draft.itemEdit=''; save(); render();
}
function editItem(id){ draft.itemEdit=id; render(); fillItemForm(id); document.getElementById('itemForm')?.scrollIntoView({behavior:'smooth',block:'start'}); }
function cancelItemEdit(){ draft.itemEdit=''; render(); }
function fillItemForm(id){
  const it=S.items.find(i=>i.id===id), f=document.getElementById('itemForm'); if(!it||!f) return;
  const a=itemAccounts(it), el=n=>f.elements[n];
  el('code').value=it.code; el('name').value=it.name; el('nameAr').value=it.nameAr||''; el('type').value=a.type; itemProductFields(f);
  el('incomeAccount').value=a.income; el('salesAccount').value=it.salesAccount||''; el('payableAccount').value=a.payable;
  el('inventoryAccount').value=a.inventory; el('expenseAccount').value=a.expense;
  if(el('defaultVendorId'))el('defaultVendorId').value=it.defaultVendorId||'';
  el('cost').value=it.cost||0; el('cat').value=it.cat||'S'; el('reason').value=it.reason||''; el('price').value=it.price; el('unit').value=it.unit||'EA';
  el('category').value=it.category||''; el('barcode').value=it.barcode||''; el('minStock').value=it.minStock||0; el('reorderQty').value=it.reorderQty||0; el('uoms').value=(it.uoms||[]).map(u=>`${u.unit}=${u.factor}`).join(', '); el('trackLot').checked=!!it.trackLot; el('trackSerial').checked=!!it.trackSerial;
}
function vItems(){
  const opts=S.coa.filter(a=>['revenue','expense'].includes(a.type)&&a.active!==false)
    .map(a=>`<option value="${a.code}">${a.code} · ${esc(a.name)}</option>`).join('');
  const rows=S.items.map(i=>`<tr><td>${esc(i.code)}</td><td>${esc(i.name)}<br><span class="muted">${esc(i.nameAr)}</span></td>
    <td>${esc(ERPText.text(i.type==='material'?'Material supply':'Equipment rental'))}<br><span class="muted">${esc(acctSummary(i))}</span></td><td>${i.cat}${i.reason?'<br><span class="muted">'+esc(i.reason)+'</span>':''}</td>
    <td class="n">${fmt(i.price)}</td><td>${esc(i.unit)}</td><td class="inline"><button class="ghost" onclick="editItem('${i.id}')">${ERPText.markupLabel("Edit")}</button> <button class="ghost" onclick="deleteItem('${i.id}')">${ERPText.markupLabel("Remove")}</button></td></tr>`).join('')
    ||'<tr><td colspan="7" class="muted">No items yet. Items speed up invoicing and bills.</td></tr>';
  return `<h2>${ERPText.markupLabel("Items &amp; services")}</h2>${directoryTransferBar('items')}
  <div class="card"><h3>${draft.itemEdit?'Edit item':ERPText.text("New item / service")}</h3>
    <form id="itemForm" onsubmit="return saveItem(event)"><div class="grid">
      <label>${ERPText.markupLabel("Code (automatic)")}<input name="code" required readonly value="${draft.itemEdit?'':nextItemCode('rental')}"></label>
      <label>${ERPText.markupLabel("Name (EN)")}<input name="name" required></label>
      <label>${ERPText.markupLabel("Name (AR)")}<input name="nameAr"></label>
      <label>${ERPText.markupLabel("Type")}<select name="type" onchange="itemTypeChanged(this)"><option value="rental">${ERPText.markupLabel("Equipment rental")}</option><option value="material">${ERPText.markupLabel("Material supply")}</option></select></label>
      <label>${ERPText.markupLabel("Income account (rental)")}<select name="incomeAccount">${acctOpts(['revenue'])}</select></label>
      <label>${ERPText.markupLabel("Sales account (material)")}<select name="salesAccount">${acctOpts(['revenue'])}</select></label>
      <label>${ERPText.markupLabel("Payable account (vendor bills)")}<select name="payableAccount">${acctOpts(['liability'])}</select></label>
      <label>${ERPText.markupLabel("Inventory account (material)")}<select name="inventoryAccount">${acctOpts(['asset'])}</select></label>
      <label>${ERPText.markupLabel("Expense account (material / cost of sales)")}<select name="expenseAccount">${acctOpts(['expense'])}</select></label>
      <label>${ERPText.markupLabel("Default purchase price (material, updated by vendor bills)")}<input name="cost" type="number" step="0.01" min="0" value="0"></label>
      ${canView('po')?`<label>${esc(rentalT('Default vendor (optional)','المورد الافتراضي (اختياري)'))}<select name="defaultVendorId"><option value="">—</option>${(S.suppliers||[]).map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label>`:''}
      <label>${ERPText.markupLabel("VAT category")}<select name="cat"><option value="S">S · ${Math.round(vatRate()*100)}%</option><option value="Z">Z · 0%</option><option value="E">${ERPText.markupLabel("E · exempt")}</option><option value="O">${ERPText.markupLabel("O · out of scope")}</option></select></label>
      <label>${ERPText.markupLabel("VATEX code &amp; reason (if not S)")}<input name="reason" placeholder="VATEX-SA-XX reason"></label>
      <label>${ERPText.markupLabel("Unit price (excl. VAT)")}<input name="price" type="number" step="0.01" min="0" value="0"></label>
      <label>${ERPText.markupLabel("Unit")}<input name="unit" value="EA"></label>
      <label>${ERPText.markupLabel("Product category")}<input name="category" list="itemCategories"></label><datalist id="itemCategories">${[...new Set(S.items.map(i=>i.category).filter(Boolean))].map(c=>`<option value="${esc(c)}">`).join('')}</datalist>
      <label>${ERPText.markupLabel("Barcode (scan or type)")}<input name="barcode"></label>
      <label>${ERPText.markupLabel("Minimum stock (base unit, 0 = no alert)")}<input name="minStock" type="number" min="0" step="any" value="0"></label>
      <label>${ERPText.markupLabel("Reorder quantity")}<input name="reorderQty" type="number" min="0" step="any" value="0"></label>
      <label>${ERPText.markupLabel("Other units (base units per unit, e.g. BOX=12, PALLET=48)")}<input name="uoms" placeholder="BOX=12"></label>
      <label class="inline"><input type="checkbox" name="trackLot"> Track lots and batches with expiry and certificates</label>
      <label class="inline"><input type="checkbox" name="trackSerial"> Track serial numbers (one per unit)</label>
    </div><div class="actions"><button>${draft.itemEdit?ERPText.text("Save changes"):'Add item'}</button>${draft.itemEdit?("<button type=\"button\" class=\"ghost\" onclick=\"cancelItemEdit()\">"+ERPText.markupLabel("Cancel")+"</button>"):''}</div></form></div>
  <div class="card">${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("Code")}</th><th>${ERPText.markupLabel("Name")}</th><th>${ERPText.markupLabel("Type and accounts")}</th><th>${ERPText.markupLabel("VAT")}</th><th class="n">${ERPText.markupLabel("Price")}</th><th>${ERPText.markupLabel("Unit")}</th><th></th></tr>${rows}</table></div>`;
}

