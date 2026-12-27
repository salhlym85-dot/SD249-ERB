'use strict';
/* Material delivery notes in the sales invoice's record window (the shared avList / avSheet component).
   List without an actions column: New, Export Excel, Print list, search, status and customer filters, sort and pages;
   columns No., Date, Customer, Sales order, Project, Vehicle, Quantity, Invoice, Status. A row (or Enter) opens the note
   by its id; Back returns to the same page, filters, sort, scroll position and row.
   The record keeps every action of the old row with its old condition (dnActions): Edit (the existing form inside the
   window), Change status (the same statuses and checks, proof of delivery included), Create invoice (delivered notes of
   a sales order with quantity left), Preview, Print and Delete (administrator, notes not invoiced). */
const dnT=(en,ar)=>ERPText.language==='ar'?ar:en;
const DN_ST={planned:['Planned','مخطط','grey'],loaded:['Loaded','محمّل','warn'],transit:['In transit','في الطريق','warn'],delivered:['Delivered','مسلّم','ok'],pod:['POD received','استُلم إثبات التسليم','ok'],cancelled:['Cancelled','ملغى','bad']};
const DN_SORTS={new:['Newest first','الأحدث أولاً'],old:['Oldest first','الأقدم أولاً'],customer:['Customer','العميل']};
const dnQtyOf=d=>(d.rows||[]).reduce((n,r)=>n+(Number(r.qty)||0),0);
const dnSo=d=>(S.salesOrders||[]).find(x=>x.id===d.soId);
const dnInvoices=d=>(S.invoices||[]).filter(i=>i.id===d.invId||i.id===d.billedInvId||i.dnIds?.includes(d.id)||i.fulfillment?.some(f=>f.kind==='dn'&&f.id===d.id));
const dnCfg={
  title:['Delivery notes','إشعارات التسليم'],empty:['No delivery notes match.','لا توجد إشعارات تسليم مطابقة.'],section:'deliveryNotes',
  rows:()=>{const s=avState('dnote'),list=(S.deliveryNotes||[]).map((d,i)=>({id:d.id,rec:d,i}));
    const by={new:(a,b)=>b.i-a.i,old:(a,b)=>a.i-b.i,customer:(a,b)=>String(custName(a.rec.customerId)).localeCompare(String(custName(b.rec.customerId)))||b.i-a.i};
    return list.sort(by[s.sort]||by.new);},
  status:r=>DN_ST[g1DnSt(r.rec)]||DN_ST.planned,
  text:r=>[r.rec.no,custName(r.rec.customerId),dnSo(r.rec)?.no,r.rec.project,r.rec.vehicle,r.rec.waybill,r.rec.tripNo,r.rec.ref].join(' '),
  filterFn:(r,s)=>!s.customer||r.rec.customerId===s.customer,
  filters:s=>{const ids=[...new Set((S.deliveryNotes||[]).map(d=>d.customerId))];
    return `<select class="av-filter" aria-label="${esc(dnT('Customer','العميل'))}" onchange="avState('dnote').customer=this.value;avState('dnote').page=0;render()"><option value="">${esc(dnT('All customers','كل العملاء'))}</option>${ids.map(id=>`<option value="${esc(id)}" ${s.customer===id?'selected':''}>${esc(custName(id))}</option>`).join('')}</select>
      <select class="av-filter" aria-label="${esc(dnT('Sort','الفرز'))}" onchange="avState('dnote').sort=this.value;avState('dnote').page=0;render()">${Object.entries(DN_SORTS).map(([k,v])=>`<option value="${k}" ${(s.sort||'new')===k?'selected':''}>${esc(dnT(...v))}</option>`).join('')}</select>`;},
  toolbar:()=>(erpModuleWrite('sales')?`<button type="button" onclick="dnWinNew()">${esc(dnT('New','جديد'))}</button>`:'')+`<button type="button" class="ghost" onclick="dnCsv()">${esc(dnT('Export Excel','تصدير Excel'))}</button><button type="button" class="ghost" onclick="dnPrintList()">${esc(dnT('Print list','طباعة القائمة'))}</button>`,
  cols:[['No.','الرقم',r=>`<b><bdi>${esc(r.rec.no)}</bdi></b>${r.rec.waybill?`<small>WB <bdi>${esc(r.rec.waybill)}</bdi></small>`:''}`],['Date','التاريخ',r=>`<bdi>${esc(r.rec.date||'')}</bdi>`],['Customer','العميل',r=>esc(custName(r.rec.customerId))],
    ['Sales order','أمر البيع',r=>`<bdi>${esc(dnSo(r.rec)?.no||'')}</bdi>`],['Project','المشروع',r=>esc(r.rec.project||'')],['Vehicle','المركبة',r=>`<bdi>${esc(r.rec.vehicle||'')}</bdi>${r.rec.tripNo?`<small>${esc(dnT('Trip ','رحلة '))}<bdi>${esc(r.rec.tripNo)}</bdi></small>`:''}`],
    ['Quantity','الكمية',r=>fmt(dnQtyOf(r.rec)),'n'],['Invoice','الفاتورة',r=>`<bdi>${esc(dnInvoices(r.rec).map(i=>i.no).join(', ')||r.rec.billedInvNo||'')}</bdi>`]]
};
/* ---- list export and print: the filtered results in their order ---- */
const DN_HEAD=()=>[dnT('No.','الرقم'),dnT('Date','التاريخ'),dnT('Customer','العميل'),dnT('Sales order','أمر البيع'),dnT('Project','المشروع'),dnT('Vehicle','المركبة'),dnT('Quantity','الكمية'),dnT('Invoice','الفاتورة'),dnT('Status','الحالة')];
const dnLine=r=>[r.rec.no,r.rec.date||'',custName(r.rec.customerId),dnSo(r.rec)?.no||'',r.rec.project||'',r.rec.vehicle||'',dnQtyOf(r.rec),dnInvoices(r.rec).map(i=>i.no).join(' ')||r.rec.billedInvNo||'',dnT(...dnCfg.status(r).slice(0,2))];
function dnCsv(){
  const q=v=>'"'+String(v).replace(/^(?=\s*[=+@-])/,"'").replace(/"/g,'""')+'"';
  const csv='\ufeff'+[DN_HEAD(),...avRows('dnote').map(dnLine)].map(r=>r.map(q).join(',')).join('\r\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='Delivery-notes.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function dnPrintList(){
  const rows=avRows('dnote'),w=window.open('','_blank');if(!w)return toast(dnT('Allow pop-ups to print','اسمح بالنوافذ المنبثقة للطباعة'),true);
  w.document.write(sumouSheet(`<!doctype html><html dir="${document.documentElement.dir||'ltr'}"><head><meta charset="utf-8"><title>${esc(dnT('Delivery notes','إشعارات التسليم'))}</title><style>body{font:11px Arial;color:#0b2342;margin:20px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #d9e1ea;padding:4px;text-align:start}th{background:#edf3f8}.n{text-align:end}</style></head><body><h2>${esc(S.company?.nameEn||'')} · ${esc(dnT('Delivery notes','إشعارات التسليم'))}</h2><p>${rows.length}</p><table><thead><tr>${DN_HEAD().map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${dnLine(r).map((v,i)=>`<td class="${i===6?'n':''}">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`));
  w.document.close();w.focus();w.print?.();
}
/* ---- create and edit: the existing form inside the window ---- */
function dnFormHtml(){
  const html=vDN(),start=html.indexOf('<div class="card"><h3>'),end=html.indexOf('<div class="card">'+searchBox());
  return start>=0&&end>start?html.slice(start,end).replace(/onclick="dnCloseForm\(\)"/g,'onclick="dnWinDiscard()"'):'';
}
function dnWinNew(){avGuard(()=>{avState('dnote').open='';dnNew();dnWatch();});}
function dnWinEdit(id){dnEdit(id);dnWatch();}
function dnWinDiscard(){avDirty=null;dnCloseForm();}
function dnWatch(){setTimeout(()=>{const f=document.getElementById('deliveryNoteForm');if(!f)return;
  const mark=()=>{avDirty={save:()=>{f.requestSubmit();return !document.getElementById('deliveryNoteForm');},discard:()=>{ui.newOpen.dn=false;ui.dn=dnDraft();}};};
  f.addEventListener('input',mark,{once:true});f.addEventListener('change',mark,{once:true});},0);}
// After saving, the saved note is shown in the window (a new one opens; an edited one stays open).
if(typeof dnSave==='function'){const dnSaveBase=dnSave;dnSave=function(e){
  const before=new Set((S.deliveryNotes||[]).map(x=>x.id)),editing=ui.dn?.edit;
  const out=dnSaveBase.apply(this,arguments);
  if(!ui.newOpen.dn){const now=(S.deliveryNotes||[]).find(x=>!before.has(x.id));if(now||editing){avDirty=null;avState('dnote').open=now?.id||editing;render();}}
  return out;};}
/* ---- actions ---- */
function dnWinPrint(id){actPost('deliveryNotes',id,'print_requested',{copy:'normal',document:'Delivery note'});dnPrint(id);}
function dnOpenDoc(route,id){
  if(route==='so'){go('so','sales');soOpen(id);}else if(route==='inv'){go('inv');avOpen('inv',id);}else if(route==='cpo'){go('cpo','sales');avOpen('cpo',id);}
}
const dnLink=(route,doc)=>doc&&canView(route)?`<button type="button" class="reg-link" onclick="dnOpenDoc('${route}','${esc(doc.id)}')"><bdi>${esc(doc.no||doc.id)}</bdi></button>`:doc?`<bdi>${esc(doc.no||doc.id)}</bdi>`:'';
function dnLinked(d){
  const so=dnSo(d),cpo=so&&(S.customerPos||[]).find(x=>x.id===so.cpoId),rows=[];
  const add=(route,type,docs)=>{for(const x of docs.filter(Boolean))rows.push(`<tr><td>${esc(type)}</td><td>${dnLink(route,x)}</td><td><bdi>${esc(x.date||'')}</bdi></td><td>${esc(x.status?ERPText.text(x.status):'')}</td></tr>`);};
  add('cpo',dnT('Customer PO','أمر شراء العميل'),[cpo]);add('so',dnT('Sales order','أمر بيع'),[so]);add('inv',dnT('Customer invoice','فاتورة عميل'),dnInvoices(d));
  return rows.length?`<table class="od-table"><thead><tr><th>${esc(dnT('Type','النوع'))}</th><th>${esc(dnT('Reference','المرجع'))}</th><th>${esc(dnT('Date','التاريخ'))}</th><th>${esc(dnT('Status','الحالة'))}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
    :`<p class="muted">${esc(dnT('No linked documents yet.','لا توجد مستندات مرتبطة بعد.'))}</p>`;
}
function dnLines(d){
  return `<table class="od-table od-lines"><thead><tr><th>${esc(dnT('Description','الوصف'))}</th><th>${esc(dnT('Unit','الوحدة'))}</th><th class="n">${esc(dnT('Quantity','الكمية'))}</th><th>${esc(dnT('Remarks','ملاحظات'))}</th></tr></thead><tbody>${(d.rows||[]).map((r,i)=>`<tr><td><span class="muted">${i+1}.</span> ${esc(r.desc||'')}</td><td><bdi data-no-translate>${esc(r.unit||'')}</bdi></td><td class="n">${fmt(r.qty)}</td><td>${esc(r.remarks||'')}</td></tr>`).join('')}</tbody></table>
  <div class="od-foot"><div></div><table class="od-tot"><tr class="tot"><td>${esc(dnT('Total quantity','إجمالي الكمية'))}:</td><td class="n">${fmt(dnQtyOf(d))}</td></tr></table></div>`;
}
// Change status: the same statuses and checks as the old row (g1DnStatus); cancelling is not offered once invoiced.
function dnStatusControl(d){
  const linked=deliveryBilled(d);
  return `<select class="av-filter" aria-label="${esc(dnT('Change status','تغيير الحالة'))}" onchange="if(this.value)g1DnStatus('${esc(d.id)}',this.value)"><option value="">${esc(dnT('Change status…','تغيير الحالة…'))}</option>${G1_DN_ST.filter(x=>x[0]!==g1DnSt(d)&&(!linked||x[0]!=='cancelled')).map(([k])=>`<option value="${k}">${esc(dnT(...DN_ST[k].slice(0,2)))}</option>`).join('')}</select>`;
}
function dnOpen(r){
  const d=r.rec,id=esc(d.id),st=g1DnSt(d),write=erpModuleWrite('sales'),editing=showing('dn')&&ui.dn?.edit===d.id,linked=deliveryBilled(d);
  const actions=editing?[`<button type="button" class="ghost" onclick="dnWinDiscard()">${esc(dnT('Discard','تجاهل'))}</button>`]:[
    write?avBtn(dnT('Edit','تعديل'),`dnWinEdit('${id}')`,['planned','loaded','transit'].includes(st)):'',
    write?dnStatusControl(d):'',
    write&&d.soId&&['delivered','pod'].includes(st)&&wfDnReady(d)>0?avBtn(dnT('Create invoice','إنشاء فاتورة'),`g1DnInvoice('${id}')`,'accent'):'',
    `<button type="button" class="ghost" data-doc-preview data-id="${id}" onclick="dnPrint(this.dataset.id,true)">${esc(dnT('Preview','معاينة'))}</button>`,
    avBtn(dnT('Print','طباعة'),`dnWinPrint('${id}')`),
    avBtn(dnT('Linked documents','المستندات المرتبطة'),`avState('dnote').tab='linked';render()`),
    write&&!linked&&canDeleteShipment()?avBtn(dnT('Delete','حذف'),`dnDelete('${id}')`):''];
  const steps=[['Planned','مخطط'],['Loaded','محمّل'],['In transit','في الطريق'],['Delivered','مسلّم'],['POD received','إثبات التسليم']];if(st==='cancelled')steps.push(['Cancelled','ملغى']);
  const so=dnSo(d);
  return avSheet('dnote',dnCfg,r,{title:d.no,steps,current:{planned:0,loaded:1,transit:2,delivered:3,pod:4,cancelled:5}[st]??0,actions,
    fields:[['Customer','العميل',esc(custName(d.customerId))],['Delivery date','تاريخ التسليم',`<bdi>${esc(d.date||'—')}</bdi>`],
      ['Sales order','أمر البيع',so?dnLink('so',so):'—'],['Project / site','المشروع / الموقع',esc(d.project||'—')],['Delivery location','موقع التسليم',esc(d.location||'—')],
      ['Vehicle no.','رقم المركبة',`<bdi>${esc(d.vehicle||'—')}</bdi>`],['Driver','السائق',esc(d.driver||'—')],
      ['Waybill / trip','البوليصة / الرحلة',`<bdi>${esc([d.waybill,d.tripNo].filter(Boolean).join(' · ')||'—')}</bdi>`],['Customer reference','مرجع العميل',`<bdi>${esc(d.ref||'—')}</bdi>`],
      ['Proof of delivery','إثبات التسليم',d.receivedBy?esc(d.receivedBy):'—',d.receivedOn?`<bdi>${esc(d.receivedOn)}</bdi>${d.podRef?' · <bdi>'+esc(d.podRef)+'</bdi>':''}`:''],
      ['Prepared by','أعدّه',esc(d.preparedBy||'—')],['Notes','الملاحظات',esc(d.notes||'—')]],
    tabs:editing?[['form','Edit','تعديل',()=>dnFormHtml()]]:[
      ['lines','Delivered lines','البنود المسلّمة',()=>dnLines(d)],
      ['linked','Linked documents','المستندات المرتبطة',()=>dnLinked(d)],
      ['mail','Correspondence','المراسلات',()=>actCorrespondence('deliveryNotes',d.id,d)]]});
}
/* ---- wiring ---- */
if(typeof AV!=='undefined'){AV.dnote=dnCfg;AV_OPEN.dnote=dnOpen;}
if(typeof VIEWS!=='undefined'){
  VIEWS.dnote=function(){
    const s=avState('dnote');
    if(showing('dn')&&ui.dn?.edit&&!s.open)s.open=ui.dn.edit;
    if(showing('dn')&&!ui.dn?.edit)return `<div class="od-head od-crumb"><button type="button" class="ghost" onclick="avGuard(()=>{dnCloseForm()})">${esc(dnT('Delivery notes','إشعارات التسليم'))}</button><span>/</span><b>${esc(dnT('New','جديد'))}</b></div>${dnFormHtml()}`;
    const r=s.open&&dnCfg.rows().find(x=>x.id===s.open);
    if(r)return dnOpen(r);
    s.open='';if(showing('dn')&&ui.dn?.edit){ui.newOpen.dn=false;ui.dn=dnDraft();}
    return avList('dnote',dnCfg);
  };
}
// "Record customer timesheet" from a new note whose order has no material lines: there is nothing to save, so the
// unsaved-changes question is not asked.
if(typeof wfTimesheetOpen==='function'){const dnTsBase=wfTimesheetOpen;wfTimesheetOpen=function(){if(document.getElementById('deliveryNoteForm')&&!(ui.dn?.rows||[]).some(r=>String(r.desc||'').trim()||Number(r.qty)))avDirty=null;return dnTsBase.apply(this,arguments);};}
