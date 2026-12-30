/* Start accounting from zero (administrator only, 30 Dec 2026): before the final e-invoicing link the test accounting
   is removed. The server keeps master data and operational documents, refuses while e-invoicing fiscal documents
   exist on the server, checks the full integrity of the result and keeps the previous revision in the backups. */
const arT=(en,ar)=>ERPText.language==='ar'?ar:en;
let arPreview=null;
const AR_LABELS={journal:['Journal entries','القيود'],jeDrafts:['Journal drafts','مسودات القيود'],invoices:['Customer invoices','فواتير العملاء'],invoiceDrafts:['Invoice drafts','مسودات الفواتير'],directInvoiceDrafts:['Direct invoice drafts','مسودات الفواتير المباشرة'],creditNotes:['Credit notes','الإشعارات الدائنة'],creditNoteDrafts:['Credit note drafts','مسودات الإشعارات الدائنة'],invAttachments:['Invoice files','ملفات الفواتير'],bills:['Vendor bills','فواتير الموردين'],billDrafts:['Bill drafts','مسودات فواتير الموردين'],billAttachments:['Bill files','ملفات فواتير الموردين'],payments:['Payments','المدفوعات'],paymentDrafts:['Payment drafts','مسودات المدفوعات'],payAttachments:['Payment files','ملفات المدفوعات'],advanceApplications:['Advance applications','تسويات الدفعات المقدمة'],advanceRefunds:['Advance refunds','مستردات الدفعات المقدمة'],stockMoves:['Stock movements','حركات المخزون'],stockLots:['Stock lots','دفعات المخزون'],stockSerials:['Serial numbers','الأرقام التسلسلية'],stockDocs:['Stock documents','مستندات المخزون'],bankRecons:['Bank reconciliations','التسويات البنكية'],partyRecons:['Party reconciliations','تسويات الحسابات'],partyTxRecons:['Transaction reconciliations','تسويات الحركات'],balConfirmations:['Balance confirmations','مصادقات الأرصدة'],periodCloses:['Period closes','إقفال الفترات'],accountReviews:['Account reviews','مراجعات الحسابات'],assets:['Fixed assets','الأصول الثابتة'],fiscalPostingReceipts:['E-invoicing receipts','إيصالات الفوترة الإلكترونية'],fiscalNoteAdjustments:['E-invoicing note adjustments','تسويات إشعارات الفوترة'],fiscalPhysicalReturns:['E-invoicing returns','مرتجعات الفوترة']};
function accountingResetCard(){
  if(!window.ERPCloud?.active||ERPCloud.state.user?.role!=='admin')return '';
  const rows=arPreview?Object.entries(arPreview.removed||{}).map(([k,n])=>`<tr><td>${esc(arT(...(AR_LABELS[k]||[k,k])))}</td><td class="n">${n}</td></tr>`).join(''):'';
  return `<details class="card workspace-settings" data-accounting-reset ${arPreview?'open':''}><summary><b>${esc(arT('Start accounting from zero','تصفير النظام محاسبياً'))}</b></summary>
    <p class="muted">${esc(arT('Removes every accounting record (invoices, credit notes, vendor bills, payments, journal entries, stock movements, fixed assets, reconciliations) and starts invoice and journal numbers and the e-invoicing counter again. Customers, suppliers, products, the chart of accounts, employees, equipment, settings, users, quotations, orders, deliveries and timesheets stay. Not possible once e-invoicing documents exist on the server. The previous version stays in the backups.','يحذف كل السجلات المحاسبية (الفواتير والإشعارات الدائنة وفواتير الموردين والمدفوعات والقيود وحركات المخزون والأصول الثابتة والتسويات) ويعيد ترقيم الفواتير والقيود وعدّاد الفوترة الإلكترونية من البداية. يبقى العملاء والموردون والمنتجات ودليل الحسابات والموظفون والمعدات والإعدادات والمستخدمون وعروض الأسعار والأوامر والتسليمات والتايم شيت. غير ممكن بعد وجود مستندات فوترة إلكترونية على الخادم. تبقى النسخة السابقة في النسخ الاحتياطية.'))}</p>
    <div class="actions"><button type="button" class="ghost" data-reset-preview onclick="arCheck()">${esc(arT('Show what will be removed','عرض ما سيُحذف'))}</button></div>
    ${arPreview?`${rows?`<table class="od-table" data-reset-counts><thead><tr><th>${esc(arT('Records','السجلات'))}</th><th class="n">${esc(arT('Count','العدد'))}</th></tr></thead><tbody>${rows}</tbody></table>`:`<p>${esc(arT('There are no accounting records.','لا توجد سجلات محاسبية.'))}</p>`}
      <label>${esc(arT('Type RESET ACCOUNTING to confirm','اكتب RESET ACCOUNTING للتأكيد'))}<input data-reset-confirm autocomplete="off" dir="ltr"></label>
      <div class="actions"><button type="button" class="bad" data-reset-go onclick="arGo(this)">${esc(arT('Remove the accounting records','حذف السجلات المحاسبية'))}</button></div>`:''}
  </details>`;
}
async function arCall(body){
  const r=await fetch('api/reset-accounting',{method:'POST',headers:{'Content-Type':'application/json','X-ERP':'1'},body:JSON.stringify(body),cache:'no-store'});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||('HTTP '+r.status));return j;
}
async function arCheck(){
  if(ERPCloud.state.pending||ERPCloud.state.sending)return toast(arT('Wait until the latest changes are saved.','انتظر حتى تُحفظ آخر التعديلات.'),true);
  try{arPreview=await arCall({dryRun:true});render();}catch(e){toast(e.message,true);}
}
async function arGo(btn){
  const typed=btn.closest('[data-accounting-reset]')?.querySelector('[data-reset-confirm]')?.value.trim();
  if(typed!=='RESET ACCOUNTING')return toast(arT('Type RESET ACCOUNTING to confirm','اكتب RESET ACCOUNTING للتأكيد'),true);
  if(!arPreview||!confirm(arT('Remove every accounting record now? This cannot be undone here; the previous version stays in the backups.','حذف كل السجلات المحاسبية الآن؟ لا يمكن التراجع من هنا؛ تبقى النسخة السابقة في النسخ الاحتياطية.')))return;
  btn.disabled=true;
  try{await arCall({confirm:'RESET ACCOUNTING',baseRev:arPreview.rev});toast(arT('Accounting starts from zero. Reloading…','بدأت المحاسبة من الصفر. يُعاد التحميل…'));setTimeout(()=>location.reload(),600);}
  catch(e){btn.disabled=false;toast(e.message,true);}
}
if(typeof VIEWS!=='undefined'&&VIEWS.set){const arSetBase=VIEWS.set;VIEWS.set=function(){return arSetBase()+accountingResetCard();};}
