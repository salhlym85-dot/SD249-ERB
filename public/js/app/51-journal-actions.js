/* Journal entry window: what can be done with each entry, from its source (owner, 24 Dec 2026).
   The rules are the existing ones; this only brings them into the window, as the old journal screen had them.
   - Manual entry: Reverse, Reset to draft (edit and post again), Delete.
   - Reversal of a manual entry: Delete (the original becomes open again).
   - Vendor bill entry: Reset bill to draft, Delete the bill and its entry.
   - Receipt or payment entry: Reset the payment to draft, Delete it.
   - Issued tax invoice or credit note, stock, fixed assets, depreciation, payroll and loan settlements: the entry is
     changed from its source document; the window says how.
   Every action asks for confirmation and keeps an audit record; period locks apply as before. */
const jeT=(en,ar)=>ERPText.language==='ar'?ar:en;
function jeKind(e){
  if(e.voucher||e.voucherReversal)return {kind:'voucher'};
  if(e.status==='draft')return {kind:'draft'};
  if(typeof issuedTaxJournal==='function'&&issuedTaxJournal(e.id))return {kind:'tax'};
  const bill=(S.bills||[]).find(b=>b.jeId===e.id);if(bill)return {kind:'bill',bill};
  const pay=(S.payments||[]).find(p=>p.jeId===e.id||p.id===e.id);if(pay)return {kind:'pay',pay};
  if((S.stockDocs||[]).some(d=>d.jeId===e.id)||e.source==='STK')return {kind:'stock'};
  if(e.source==='DEP'||e.source==='FA'||(S.assets||[]).some(a=>a.jeId===e.id||a.disposal?.jeId===e.id))return {kind:'asset'};
  if((S.employeeLoans||[]).some(l=>(l.repayments||[]).some(p=>p.jeId===e.id)))return {kind:'loan'};
  if(e.source==='PAYROLL')return {kind:'payroll'};
  if(e.source==='JE')return {kind:'manual'};
  if(e.source==='REV'&&e.reversalOf){const o=(S.journal||[]).find(x=>x.id===e.reversalOf);if(o?.source==='JE')return {kind:'reversal'};}
  return {kind:'other'};
}
const JE_HOW={
  voucher:['This is a posted voucher. Reverse it from Accounting → Transactions → Payments & Receipts.','هذا سند مرحّل. اعكسه من المحاسبة ← المعاملات ← المدفوعات والمقبوضات.'],
  tax:['Issued tax invoices and credit notes are permanent. Correct an invoice with a credit note.','الفواتير الضريبية والإشعارات الدائنة المصدرة ثابتة. صحّح الفاتورة بإشعار دائن.'],
  stock:['This entry belongs to a stock document. Correct it with a stock counter-document.','هذا القيد تابع لمستند مخزون. صحّحه بمستند مخزون معاكس.'],
  asset:['This entry belongs to the fixed asset register. Change it from the asset.','هذا القيد تابع لسجل الأصول الثابتة. عدّله من الأصل.'],
  loan:['This entry settles an employee advance. Change it from Advances & loans.','هذا القيد تسوية لسلفة موظف. عدّله من السلف والقروض.'],
  payroll:['This entry belongs to a posted payroll. Payroll corrections are made in the next payroll.','هذا القيد تابع لمسير رواتب مرحّل. تُعمل تصحيحات الرواتب في المسير التالي.'],
  other:['This entry was posted by another document. Change it from that document.','رُحّل هذا القيد من مستند آخر. عدّله من ذلك المستند.']};
// Runs an action, then returns to the list if the entry is gone (deleted or reset to draft).
function jeAct(fn,id){
  fn();
  if(!(S.journal||[]).some(j=>j.id===id)&&avState('je').open===id){avState('je').open='';render();}
}
if(typeof AV_OPEN!=='undefined'&&typeof avJeOpen==='function'){
  const jeOpenBase=avJeOpen;
  AV_OPEN.je=function(r){
    const html=jeOpenBase(r),e=r.rec;
    if(e.status==='draft'||!erpModuleWrite('accounting'))return html;
    const k=jeKind(e),id=esc(e.id),extra=[];
    if(k.kind==='manual'||k.kind==='reversal')extra.push(avBtn(jeT('Delete entry','حذف القيد'),`jeAct(()=>deleteJE('${id}'),'${id}')`));
    if(k.kind==='bill'){
      extra.push(avBtn(jeT('Reset bill to draft','إعادة فاتورة المورد إلى مسودة'),`jeAct(()=>resetBillToDraft('${esc(k.bill.id)}'),'${id}')`));
      extra.push(avBtn(jeT('Delete bill and entry','حذف الفاتورة والقيد'),`jeAct(()=>deleteJE('${id}'),'${id}')`));
    }
    if(k.kind==='pay'){
      extra.push(avBtn(jeT('Reset payment to draft','إعادة السند إلى مسودة'),`jeAct(()=>resetPaymentToDraft('${esc(k.pay.id)}'),'${id}')`));
      extra.push(avBtn(jeT('Delete payment and entry','حذف السند والقيد'),`jeAct(()=>deleteJE('${id}'),'${id}')`));
    }
    const how=JE_HOW[k.kind];
    let out=html;
    if(extra.length)out=out.replace(/(<div class="od-btns">)/,'$1'+extra.join(''));
    if(how)out=out.replace(/(<div class="od-actions">)/,`<p class="muted" data-je-how style="margin:0 0 8px">${esc(jeT(...how))}</p>$1`);
    return out;
  };
}
