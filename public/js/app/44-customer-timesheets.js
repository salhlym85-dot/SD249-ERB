'use strict';
/* Customer timesheets (service acceptance) in the sales invoice's record window (shared avList / avSheet).
   List without an actions column: New, Export Excel, Print list, search, status and customer filters, sort and pages;
   columns No., Customer, Sales order, Period, Rows, Quantity, Approval reference, Invoice, Status.
   The record keeps every action of the old row with its old condition (wfCTSView): Edit and Submit for review (draft,
   sales write), Approve (under review, approval right), Return to draft (under review) and Cancel (cancel right, not
   invoiced), Preview and Print / PDF. The existing form opens inside the window. */
const ctT=(en,ar)=>ERPText.language==='ar'?ar:en;
const CT_ST={draft:['Draft','مسودة','grey'],review:['Under review','قيد المراجعة','warn'],approved:['Approved','معتمد','ok'],cancelled:['Cancelled','ملغى','bad']};
const CT_SORTS={new:['Newest first','الأحدث أولاً'],old:['Oldest first','الأقدم أولاً'],customer:['Customer','العميل']};
const ctSo=t=>(S.salesOrders||[]).find(s=>s.id===t.soId);
const ctQty=t=>(t.rows||[]).reduce((n,r)=>n+(Number(r.qty)||0),0);
const ctInvoices=t=>(S.invoices||[]).filter(i=>i.fulfillment?.some(f=>f.kind==='cts'&&f.id===t.id));
const ctCfg={
  title:['Customer Timesheets','تايم شيت العملاء'],empty:['No customer timesheets match.','لا يوجد تايم شيت عملاء مطابق.'],section:'customerTimesheets',
  rows:()=>{const s=avState('cts'),list=(S.customerTimesheets||[]).map((t,i)=>({id:t.id,rec:t,i}));
    const by={new:(a,b)=>b.i-a.i,old:(a,b)=>a.i-b.i,customer:(a,b)=>String(custName(a.rec.customerId)).localeCompare(String(custName(b.rec.customerId)))||b.i-a.i};
    return list.sort(by[s.sort]||by.new);},
  status:r=>CT_ST[r.rec.status]||CT_ST.draft,
  text:r=>[r.rec.no,custName(r.rec.customerId),ctSo(r.rec)?.no,r.rec.ref,r.rec.note].join(' '),
  filterFn:(r,s)=>!s.customer||r.rec.customerId===s.customer,
  filters:s=>{const ids=[...new Set((S.customerTimesheets||[]).map(t=>t.customerId))];
    return `<select class="av-filter" aria-label="${esc(ctT('Customer','العميل'))}" onchange="avState('cts').customer=this.value;avState('cts').page=0;render()"><option value="">${esc(ctT('All customers','كل العملاء'))}</option>${ids.map(id=>`<option value="${esc(id)}" ${s.customer===id?'selected':''}>${esc(custName(id))}</option>`).join('')}</select>
      <select class="av-filter" aria-label="${esc(ctT('Sort','الفرز'))}" onchange="avState('cts').sort=this.value;avState('cts').page=0;render()">${Object.entries(CT_SORTS).map(([k,v])=>`<option value="${k}" ${(s.sort||'new')===k?'selected':''}>${esc(ctT(...v))}</option>`).join('')}</select>`;},
  toolbar:()=>(erpModuleWrite('sales')?`<button type="button" onclick="ctNew()">${esc(ctT('New','جديد'))}</button>`:'')+`<button type="button" class="ghost" onclick="ctCsv()">${esc(ctT('Export Excel','تصدير Excel'))}</button><button type="button" class="ghost" onclick="ctPrintList()">${esc(ctT('Print list','طباعة القائمة'))}</button>`,
  cols:[['No.','الرقم',r=>`<b><bdi>${esc(r.rec.no)}</bdi></b>`],['Customer','العميل',r=>esc(custName(r.rec.customerId))],['Sales order','أمر البيع',r=>`<bdi>${esc(ctSo(r.rec)?.no||'')}</bdi>`],
    ['Period','الفترة',r=>`<bdi>${esc(r.rec.startDate||'')} → ${esc(r.rec.endDate||'')}</bdi>`],['Rows','الصفوف',r=>String((r.rec.rows||[]).length),'n'],['Quantity','الكمية',r=>fmt(ctQty(r.rec)),'n'],
    ['Approval reference','مرجع الاعتماد',r=>`<bdi>${esc(r.rec.ref||'')}</bdi>`],['Invoice','الفاتورة',r=>`<bdi>${esc(ctInvoices(r.rec).map(i=>i.no).join(', '))}</bdi>`]]
};
const CT_HEAD=()=>[ctT('No.','الرقم'),ctT('Customer','العميل'),ctT('Sales order','أمر البيع'),ctT('Start','البداية'),ctT('End','النهاية'),ctT('Rows','الصفوف'),ctT('Quantity','الكمية'),ctT('Approval reference','مرجع الاعتماد'),ctT('Invoice','الفاتورة'),ctT('Status','الحالة')];
const ctLine=r=>[r.rec.no,custName(r.rec.customerId),ctSo(r.rec)?.no||'',r.rec.startDate||'',r.rec.endDate||'',(r.rec.rows||[]).length,ctQty(r.rec),r.rec.ref||'',ctInvoices(r.rec).map(i=>i.no).join(' '),ctT(...ctCfg.status(r).slice(0,2))];
function ctCsv(){
  const q=v=>'"'+String(v).replace(/^(?=\s*[=+@-])/,"'").replace(/"/g,'""')+'"';
  const csv='\ufeff'+[CT_HEAD(),...avRows('cts').map(ctLine)].map(r=>r.map(q).join(',')).join('\r\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='Customer-timesheets.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function ctPrintList(){
  const rows=avRows('cts'),w=window.open('','_blank');if(!w)return toast(ctT('Allow pop-ups to print','اسمح بالنوافذ المنبثقة للطباعة'),true);
  w.document.write(sumouSheet(`<!doctype html><html dir="${document.documentElement.dir||'ltr'}"><head><meta charset="utf-8"><title>${esc(ctT('Customer timesheets','تايم شيت العملاء'))}</title><style>body{font:11px Arial;color:#0b2342;margin:20px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #d9e1ea;padding:4px;text-align:start}th{background:#edf3f8}</style></head><body><h2>${esc(S.company?.nameEn||'')} · ${esc(ctT('Customer timesheets','تايم شيت العملاء'))}</h2><p>${rows.length}</p><table><thead><tr>${CT_HEAD().map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${ctLine(r).map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`));
  w.document.close();w.focus();w.print?.();
}
/* ---- create and edit: the existing form inside the window ---- */
function ctNew(){avGuard(()=>{draft.ctsEdit='';draft.ctsSO='';ui.newOpen.cts=true;avState('cts').open='';render();ctWatch();});}
function ctEdit(id){wfEditCTS(id);ctWatch();}
function ctDiscard(){avDirty=null;draft.ctsEdit='';draft.ctsSO='';ui.newOpen.cts=false;render();}
const ctFormHtml=()=>wfTimesheetForm().replace(/onclick="wfClose\(\)"/g,'onclick="ctDiscard()"');
function ctWatch(){setTimeout(()=>{const f=document.querySelector('form[onsubmit="return wfSaveCTS(event)"]');if(!f)return;
  const mark=()=>{avDirty={save:()=>{f.requestSubmit();return !document.querySelector('form[onsubmit="return wfSaveCTS(event)"]');},discard:()=>{draft.ctsEdit='';ui.newOpen.cts=false;}};};
  f.addEventListener('input',mark,{once:true});f.addEventListener('change',mark,{once:true});},0);}
if(typeof wfSaveCTS==='function'){const ctSaveBase=wfSaveCTS;wfSaveCTS=function(e){
  const before=new Set((S.customerTimesheets||[]).map(x=>x.id)),editing=draft.ctsEdit;
  const after=()=>{if(!ui.newOpen.cts){const now=(S.customerTimesheets||[]).find(x=>!before.has(x.id));if(now||editing){avDirty=null;avState('cts').open=now?.id||editing;render();}}};
  const out=ctSaveBase.apply(this,arguments);
  // Saving reads the attached signed timesheet first, so it may finish later.
  if(out&&typeof out.then==='function')out.then(after);else after();
  return false;};}
/* ---- actions ---- */
function ctPrint(id){actPost('customerTimesheets',id,'print_requested',{copy:'normal',document:'Customer timesheet'});wfCTSPrint(id);}
function ctOpenDoc(route,id){if(route==='so'){go('so','sales');soOpen(id);}else if(route==='inv'){go('inv');avOpen('inv',id);}else if(route==='cpo'){go('cpo','sales');avOpen('cpo',id);}}
const ctLink=(route,doc)=>doc&&canView(route)?`<button type="button" class="reg-link" onclick="ctOpenDoc('${route}','${esc(doc.id)}')"><bdi>${esc(doc.no||doc.id)}</bdi></button>`:doc?`<bdi>${esc(doc.no||doc.id)}</bdi>`:'';
function ctLinked(t){
  const so=ctSo(t),cpo=so&&(S.customerPos||[]).find(x=>x.id===so.cpoId),rows=[];
  const add=(route,type,docs)=>{for(const x of docs.filter(Boolean))rows.push(`<tr><td>${esc(type)}</td><td>${ctLink(route,x)}</td><td><bdi>${esc(x.date||'')}</bdi></td><td>${esc(x.status?ERPText.text(x.status):'')}</td></tr>`);};
  add('cpo',ctT('Customer PO','أمر شراء العميل'),[cpo]);add('so',ctT('Sales order','أمر بيع'),[so]);add('inv',ctT('Customer invoice','فاتورة عميل'),ctInvoices(t));
  return rows.length?`<table class="od-table"><thead><tr><th>${esc(ctT('Type','النوع'))}</th><th>${esc(ctT('Reference','المرجع'))}</th><th>${esc(ctT('Date','التاريخ'))}</th><th>${esc(ctT('Status','الحالة'))}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
    :`<p class="muted">${esc(ctT('No linked documents yet.','لا توجد مستندات مرتبطة بعد.'))}</p>`;
}
function ctLines(t){
  const so=ctSo(t);
  return `<table class="od-table od-lines"><thead><tr><th>${esc(ctT('Service','الخدمة'))}</th><th>${esc(ctT('Date','التاريخ'))}</th><th>${esc(ctT('Unit','الوحدة'))}</th><th class="n">${esc(ctT('Quantity','الكمية'))}</th><th>${esc(ctT('Remarks','ملاحظات'))}</th></tr></thead><tbody>${(t.rows||[]).map((r,i)=>{const l=so?.lines.find(x=>x.id===r.soLineId);
    return `<tr><td><span class="muted">${i+1}.</span> ${esc(l?.desc||'')}</td><td><bdi>${esc(r.day||'')}</bdi></td><td><bdi data-no-translate>${esc(l?.unit||'')}</bdi></td><td class="n">${fmt(r.qty)}</td><td>${esc(r.remark||'')}</td></tr>`;}).join('')}</tbody></table>
  <div class="od-foot"><div></div><table class="od-tot"><tr class="tot"><td>${esc(ctT('Total quantity','إجمالي الكمية'))}:</td><td class="n">${fmt(ctQty(t))}</td></tr></table></div>`;
}
function ctOpen(r){
  const t=r.rec,id=esc(t.id),st=t.status||'draft',write=erpModuleWrite('sales'),editing=showing('cts')&&draft.ctsEdit===t.id,used=wfEvidenceUsed('cts',t.id);
  const tr=(label,to,primary)=>avBtn(label,`wfCTSStatus('${id}','${to}')`,primary);
  const actions=editing?[`<button type="button" class="ghost" onclick="ctDiscard()">${esc(ctT('Discard','تجاهل'))}</button>`]:[
    write&&st==='draft'?avBtn(ctT('Edit','تعديل'),`ctEdit('${id}')`,true):'',
    write&&st==='draft'?tr(ctT('Submit for review','إرسال للمراجعة'),'review'):'',
    write&&st==='review'&&erpModuleAction('sales','approve')?tr(ctT('Approve','اعتماد'),'approved',true):'',
    write&&!used&&st==='review'&&erpModuleAction('sales','cancel')?tr(ctT('Return to draft','إعادة إلى مسودة'),'draft'):'',
    `<button type="button" class="ghost" data-doc-preview data-id="${id}" onclick="wfCTSPrint(this.dataset.id,true)">${esc(ctT('Preview','معاينة'))}</button>`,
    avBtn(ctT('Print / PDF','طباعة / PDF'),`ctPrint('${id}')`),
    avBtn(ctT('Linked documents','المستندات المرتبطة'),`avState('cts').tab='linked';render()`),
    write&&!used&&st!=='cancelled'&&erpModuleAction('sales','cancel')?tr(ctT('Cancel','إلغاء'),'cancelled'):''];
  const steps=[['Draft','مسودة'],['Under review','قيد المراجعة'],['Approved','معتمد']];if(st==='cancelled')steps.push(['Cancelled','ملغى']);
  const so=ctSo(t);
  return avSheet('cts',ctCfg,r,{title:t.no,steps,current:{draft:0,review:1,approved:2,cancelled:3}[st]??0,actions,
    fields:[['Customer','العميل',esc(custName(t.customerId))],['Sales order','أمر البيع',so?ctLink('so',so):'—'],
      ['Period','الفترة',`<bdi>${esc(t.startDate||'')} → ${esc(t.endDate||'')}</bdi>`],['Client approval reference','مرجع اعتماد العميل',`<bdi>${esc(t.ref||'—')}</bdi>`],
      ['Equipment / operator / service details','تفاصيل المعدة أو المشغّل أو الخدمة',esc(t.note||'—')],['Invoiced','مفوتر',used?esc(ctT('Yes','نعم')):esc(ctT('No','لا'))]],
    tabs:editing?[['form','Edit','تعديل',()=>ctFormHtml()]]:[
      ['lines','Service rows','صفوف الخدمة',()=>ctLines(t)],
      ['linked','Linked documents','المستندات المرتبطة',()=>ctLinked(t)],
      ['mail','Correspondence','المراسلات',()=>actCorrespondence('customerTimesheets',t.id,t)]]});
}
if(typeof AV!=='undefined'){AV.cts=ctCfg;AV_OPEN.cts=ctOpen;}
if(typeof VIEWS!=='undefined'){
  VIEWS.cts=function(){
    const s=avState('cts');
    if(showing('cts')&&draft.ctsEdit&&!s.open)s.open=draft.ctsEdit;
    if(showing('cts')&&!draft.ctsEdit)return erpModuleWrite('sales')?`<div class="od-head od-crumb"><button type="button" class="ghost" onclick="avGuard(()=>{ui.newOpen.cts=false;render()})">${esc(ctT('Customer timesheets','تايم شيت العملاء'))}</button><span>/</span><b>${esc(ctT('New','جديد'))}</b></div>${ctFormHtml()}`:avList('cts',ctCfg);
    const r=s.open&&ctCfg.rows().find(x=>x.id===s.open);
    if(r)return ctOpen(r);
    s.open='';if(showing('cts')&&draft.ctsEdit){draft.ctsEdit='';ui.newOpen.cts=false;}
    return avList('cts',ctCfg);
  };
}
