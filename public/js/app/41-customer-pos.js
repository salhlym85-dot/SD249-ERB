'use strict';
/* Customer purchase orders in the sales invoice's record window (the shared avList / avSheet component).
   List without an actions column: New, search, status and customer filters, sort, Excel (CSV) and print of the list,
   and pages; columns System no., Customer PO no., Customer, Validity, Total, Sales orders, Status. A row (or Enter)
   opens the order by its stable id; Back returns to the same page, order, filters, scroll position and row.
   The record keeps the order's own statuses and actions (from wfActions and the old row): Linked documents, Edit,
   Submit for review, Confirm, Back to draft, Cancel, Preview of the system document, Preview of the customer's original
   (only when one is attached), Print, Email and Create sales order, with the same permissions and checks. The existing
   create, analyse and upload form opens inside the window. No accounting action of the invoice is added here. */
const cpT=(en,ar)=>ERPText.language==='ar'?ar:en;
const CP_ST={draft:['Draft','مسودة','grey'],review:['Under review','قيد المراجعة','warn'],confirmed:['Confirmed','مؤكد','ok'],cancelled:['Cancelled','ملغى','bad']};
const cpPhase=d=>!wfNotCancelled(d)?'cancelled':wfConfirmed(d)?'confirmed':wfStatus(d)==='review'?'review':'draft';
const cpSos=d=>(S.salesOrders||[]).filter(s=>s.cpoId===d.id);
const cpOrdered=(d,l)=>wfUsage('cpo',d,l);
// Balance left for sales orders: full (nothing ordered yet), partial, or used up.
function cpBalance(d){
  const lines=d.lines||[],qty=lines.reduce((n,l)=>n+(Number(l.qty)||0),0),left=lines.reduce((n,l)=>n+Math.max(0,cpoRemaining(l)),0);
  const value=r2(lines.reduce((n,l)=>n+Math.max(0,cpoRemaining(l))*(Number(l.price)||0),0));
  const state=left<=1e-9?'used':left>=qty-1e-9?'full':'partial';
  return {state,value,label:{full:['Full balance available','الرصيد كامل'],partial:['Partly ordered','رصيد جزئي'],used:['Balance used up','الرصيد مستنفد']}[state]};
}
const CP_SORTS={new:['Newest first','الأحدث أولاً'],old:['Oldest first','الأقدم أولاً'],total:['Total (high to low)','الإجمالي (من الأعلى)'],customer:['Customer','العميل']};
const cpCfg={
  title:['Customer POs','أوامر شراء العملاء'],empty:['No customer POs match.','لا توجد أوامر شراء مطابقة.'],section:'customerPos',
  rows:()=>{const s=avState('cpo'),list=(S.customerPos||[]).map((p,i)=>({id:p.id,rec:p,i}));
    const by={new:(a,b)=>b.i-a.i,old:(a,b)=>a.i-b.i,total:(a,b)=>(Number(b.rec.total)||0)-(Number(a.rec.total)||0)||b.i-a.i,customer:(a,b)=>String(custName(a.rec.customerId)).localeCompare(String(custName(b.rec.customerId)))||b.i-a.i};
    return list.sort(by[s.sort]||by.new);},
  status:r=>CP_ST[cpPhase(r.rec)],
  text:r=>[r.rec.no,r.rec.custPoNo,custName(r.rec.customerId),...cpSos(r.rec).map(s=>s.no)].join(' '),
  filterFn:(r,s)=>!s.customer||r.rec.customerId===s.customer,
  filters:s=>{const ids=[...new Set((S.customerPos||[]).map(p=>p.customerId))];
    return `<select class="av-filter" aria-label="${esc(cpT('Customer','العميل'))}" onchange="avState('cpo').customer=this.value;avState('cpo').page=0;render()"><option value="">${esc(cpT('All customers','كل العملاء'))}</option>${ids.map(id=>`<option value="${esc(id)}" ${s.customer===id?'selected':''}>${esc(custName(id))}</option>`).join('')}</select>
      <select class="av-filter" aria-label="${esc(cpT('Sort','الفرز'))}" onchange="avState('cpo').sort=this.value;avState('cpo').page=0;render()">${Object.entries(CP_SORTS).map(([k,v])=>`<option value="${k}" ${(s.sort||'new')===k?'selected':''}>${esc(cpT(...v))}</option>`).join('')}</select>`;},
  toolbar:()=>(erpModuleWrite('sales')?`<button type="button" onclick="cpNew()">${esc(cpT('New','جديد'))}</button>`:'')+`<button type="button" class="ghost" onclick="cpCsv()">${esc(cpT('Export Excel','تصدير Excel'))}</button><button type="button" class="ghost" onclick="cpPrintList()">${esc(cpT('Print list','طباعة القائمة'))}</button>`,
  cols:[['System no.','رقم النظام',r=>`<b><bdi>${esc(r.rec.no)}</bdi></b>`],['Customer PO no.','رقم أمر العميل',r=>`<bdi>${esc(r.rec.custPoNo||'')}</bdi>`],['Customer','العميل',r=>esc(custName(r.rec.customerId))],
    ['Validity','الصلاحية',r=>`<bdi>${esc(r.rec.validFrom||'')} → ${esc(r.rec.validTo||cpT('open','مفتوحة'))}</bdi>`],['Total','الإجمالي',r=>fmt(r.rec.total),'n'],
    ['Sales orders','أوامر البيع',r=>`<bdi>${esc(cpSos(r.rec).filter(wfNotCancelled).map(s=>s.no).join(', '))}</bdi>`]]
};
/* ---- list export and print: the filtered results in their order ---- */
const CP_HEAD=()=>[cpT('System no.','رقم النظام'),cpT('Customer PO no.','رقم أمر العميل'),cpT('Customer','العميل'),cpT('Valid from','صالح من'),cpT('Valid to','صالح إلى'),cpT('Total','الإجمالي'),cpT('Sales orders','أوامر البيع'),cpT('Status','الحالة')];
const cpLine=r=>[r.rec.no,r.rec.custPoNo||'',custName(r.rec.customerId),r.rec.validFrom||'',r.rec.validTo||'',(Number(r.rec.total)||0).toFixed(2),cpSos(r.rec).filter(wfNotCancelled).map(s=>s.no).join(' '),cpT(...CP_ST[cpPhase(r.rec)].slice(0,2))];
function cpCsv(){
  const q=v=>'"'+String(v).replace(/^(?=\s*[=+@-])/,"'").replace(/"/g,'""')+'"';
  const csv='\ufeff'+[CP_HEAD(),...avRows('cpo').map(cpLine)].map(r=>r.map(q).join(',')).join('\r\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='Customer-POs.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function cpPrintList(){
  const rows=avRows('cpo'),w=window.open('','_blank');if(!w)return toast(cpT('Allow pop-ups to print','اسمح بالنوافذ المنبثقة للطباعة'),true);
  const total=rows.reduce((n,r)=>n+(Number(r.rec.total)||0),0);
  w.document.write(sumouSheet(`<!doctype html><html dir="${document.documentElement.dir||'ltr'}"><head><meta charset="utf-8"><title>${esc(cpT('Customer POs','أوامر شراء العملاء'))}</title><style>body{font:11px Arial;color:#0b2342;margin:20px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #d9e1ea;padding:4px;text-align:start}th{background:#edf3f8}.n{text-align:end}</style></head><body><h2>${esc(S.company?.nameEn||'')} · ${esc(cpT('Customer POs','أوامر شراء العملاء'))}</h2><p>${rows.length} · ${esc(cpT('Total','الإجمالي'))} ${fmt(total)}</p><table><thead><tr>${CP_HEAD().map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${cpLine(r).map((v,i)=>`<td class="${i===5?'n':''}">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`));
  w.document.close();w.focus();w.print?.();
}
/* ---- create and edit: the existing form (fields, analysis, upload and checks) inside the window ---- */
function cpNew(){avGuard(()=>{draft.wfEdit='';ui.newOpen.cpo=true;avState('cpo').open='';render();cpWatch();});}
function cpEdit(id){const d=(S.customerPos||[]).find(x=>x.id===id);if(!d||!erpModuleWrite('sales')||!wfNotCancelled(d)||wfStatus(d)==='review')return;draft.wfEdit=id;ui.newOpen.cpo=false;render();cpWatch();}
function cpWatch(){setTimeout(()=>{const f=document.getElementById('wfOrderForm');if(!f)return;
  f.addEventListener('input',()=>{avDirty={save:async()=>{await wfSaveOrder({preventDefault(){},target:f},'cpo');return !document.getElementById('wfOrderForm');},discard:()=>{draft.wfEdit='';ui.newOpen.cpo=false;}};},{once:true});
  f.addEventListener('change',()=>{if(!avDirty)f.dispatchEvent(new Event('input'));},{once:true});},0);}
if(typeof wfClose==='function'){const cpCloseBase=wfClose;wfClose=function(){avDirty=null;return cpCloseBase.apply(this,arguments);};}
// After saving, the saved order is shown in the window (a new one opens; an edited one stays open).
if(typeof wfSaveOrder==='function'){const cpSaveBase=wfSaveOrder;wfSaveOrder=async function(e,k){
  if(k!=='cpo')return cpSaveBase.apply(this,arguments);
  const before=new Set((S.customerPos||[]).map(x=>x.id)),editing=draft.wfEdit;
  const out=await cpSaveBase.apply(this,arguments);
  const created=(S.customerPos||[]).find(x=>!before.has(x.id));
  if(created||editing&&!draft.wfEdit){avDirty=null;ui.newOpen.cpo=false;avState('cpo').open=created?.id||editing;render();}
  return out;};}
/* ---- actions ---- */
function cpPrint(id){actPost('customerPos',id,'print_requested',{copy:'normal',document:'Customer PO'});printAny('cpo',id);}
function cpCreateSO(id){ui.cpoReturn=id;wfOpenSO(id);}
function cpOpenDoc(route,id){ui.cpoReturn=avState('cpo').open;
  if(route==='so'){go('so','sales');soOpen(id);}else if(route==='po'){go('po','purchase');poOpen(id);}
  else if(['inv','payin'].includes(route)){go(route);avOpen(route,id);}
  else if(route==='qt'){const q=(S.quotations||[]).find(x=>x.id===id);wfOpenRegister('qt',q?.no||id);}
  else{const list={dnote:S.deliveryNotes,cts:S.customerTimesheets}[route]||[];wfOpenRegister(route,list.find(x=>x.id===id)?.no||id);}}
const cpLink=(route,doc)=>doc&&canView(route)?`<button type="button" class="reg-link" onclick="cpOpenDoc('${route}','${esc(doc.id)}')"><bdi>${esc(doc.no||doc.id)}</bdi></button>`:doc?`<bdi>${esc(doc.no||doc.id)}</bdi>`:'';
function cpLinked(d){
  const so=cpSos(d),ids=new Set(so.map(s=>s.id)),inv=(S.invoices||[]).filter(i=>ids.has(i.soId)),invIds=new Set(inv.map(i=>i.id));
  const pos=(S.purchaseOrders||[]).filter(p=>ids.has(p.soId)),q=(S.quotations||[]).find(x=>x.id===d.quotationId);
  const rows=[];const add=(route,type,docs,date=x=>x.date||x.endDate||'',st=x=>x.status||'')=>{for(const x of docs)rows.push(`<tr><td>${esc(type)}</td><td>${cpLink(route,x)}</td><td><bdi>${esc(date(x))}</bdi></td><td>${esc(st(x)?ERPText.text(st(x)):'')}</td></tr>`);};
  if(q)add('qt',cpT('Quotation','عرض السعر'),[q]);
  add('so',cpT('Sales order','أمر بيع'),so);
  add('dnote',cpT('Delivery note','إشعار تسليم'),(S.deliveryNotes||[]).filter(x=>ids.has(x.soId)));
  add('cts',cpT('Customer timesheet','تايم شيت العميل'),(S.customerTimesheets||[]).filter(x=>ids.has(x.soId)));
  add('inv',cpT('Customer invoice','فاتورة عميل'),inv);
  add('payin',cpT('Collection','تحصيل'),(S.payments||[]).filter(p=>p.kind==='in'&&[...(p.allocations||[]),...(p.links||[])].some(a=>invIds.has(a.docId))));
  add('po',cpT('Supplier PO','أمر شراء مورد'),pos);
  return rows.length?`<table class="od-table"><thead><tr><th>${esc(cpT('Type','النوع'))}</th><th>${esc(cpT('Reference','المرجع'))}</th><th>${esc(cpT('Date','التاريخ'))}</th><th>${esc(cpT('Status','الحالة'))}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
    :`<p class="muted">${esc(cpT('No linked documents yet.','لا توجد مستندات مرتبطة بعد.'))}</p>`;
}
function cpLines(d){
  const lines=d.lines||[];
  return `<table class="od-table od-lines"><thead><tr><th>${esc(cpT('Description','الوصف'))}</th><th>${esc(cpT('Unit','الوحدة'))}</th><th class="n">${esc(cpT('Quantity','الكمية'))}</th><th class="n">${esc(cpT('In sales orders','في أوامر البيع'))}</th><th class="n">${esc(cpT('Remaining','المتبقي'))}</th><th class="n">${esc(cpT('Rate','السعر'))}</th><th>${esc(cpT('Taxes','الضرائب'))}</th><th class="n">${esc(cpT('Amount','المبلغ'))}</th></tr></thead><tbody>${lines.map((l,i)=>{const it=l.itemId&&(S.items||[]).find(x=>x.id===l.itemId);
    return `<tr><td><span class="muted">${i+1}.</span> ${it?`<b><bdi>[${esc(it.code)}]</bdi></b> `:''}${esc(l.desc||'')}${l.descAr?`<small dir="rtl">${esc(l.descAr)}</small>`:''}</td><td><bdi data-no-translate>${esc(l.unit||'')}</bdi></td><td class="n">${fmt(l.qty)}</td><td class="n">${fmt(cpOrdered(d,l))}</td><td class="n">${fmt(Math.max(0,cpoRemaining(l)))}</td><td class="n">${fmt(l.price)}</td><td>${esc(l.cat||'S')}${l.reason?` <small>${esc(l.reason)}</small>`:''}</td><td class="n">${fmt(r2((Number(l.qty)||0)*(Number(l.price)||0)))}</td></tr>`;}).join('')}</tbody></table>`
    +avTotals([['Untaxed Amount','المبلغ قبل الضريبة',d.net],['VAT','الضريبة',d.vat],['Total','الإجمالي',d.total,'tot']]);
}
function cpTerms(d){
  return avKv([['Conditions','الشروط الخاصة',d.conditions?`<div dir="auto" style="white-space:pre-wrap">${esc(d.conditions)}</div>`:'—'],
    ['Saved terms','الشروط المحفوظة',d.terms?`<div dir="auto" style="white-space:pre-wrap;max-height:260px;overflow:auto">${esc(d.terms)}</div>`:'—'],
    ['Terms reference','مرجع الشروط',`<bdi>${esc(d.termsRef||'—')}</bdi>`],['Accepted by the customer on','قبِلها العميل في',`<bdi>${esc(d.termsAcceptedOn||'—')}</bdi>`]]);
}
function cpOriginal(d){
  const a=d.sourceAttachment;
  if(!a)return `<p class="muted">${esc(cpT("No original customer PO is attached.","لا يوجد أصل مرفق لأمر شراء العميل."))}</p>`;
  return avKv([['File','الملف',`<bdi dir="auto">${esc(a.name||'')}</bdi>`],['Type','النوع',esc(a.mime||'')]])+`<div class="actions"><button type="button" class="ghost" onclick="wfOpenAttachment('${esc(d.id)}')">${esc(cpT("Preview customer's original","معاينة أصل العميل"))}</button></div>`;
}
function cpOpen(r){
  const d=r.rec,id=esc(d.id),ph=cpPhase(d),write=erpModuleWrite('sales'),approve=erpModuleAction('sales','approve'),cancel=erpModuleAction('sales','cancel');
  const editing=draft.wfEdit===d.id,used=(d.lines||[]).some(l=>cpOrdered(d,l)>0),bal=cpBalance(d),q=(S.quotations||[]).find(x=>x.id===d.quotationId);
  const tr=(label,to,primary)=>avBtn(label,`wfTransition('cpo','${id}','${to}')`,primary);
  const live=write&&ph!=='cancelled';
  const actions=editing?[`<button type="button" class="ghost" onclick="wfClose()">${esc(cpT('Discard','تجاهل'))}</button>`]:[
    live&&ph!=='review'?avBtn(cpT('Edit','تعديل'),`cpEdit('${id}')`,ph==='draft'):'',
    live&&ph==='draft'?tr(cpT('Submit for review','إرسال للمراجعة'),'review'):'',
    live&&['draft','review'].includes(ph)&&approve?tr(cpT('Confirm','تأكيد'),'confirmed',true):'',
    live&&ph==='review'&&cancel?tr(cpT('Back to draft','إعادة إلى مسودة'),'draft'):'',
    write&&cpoHasOpen(d)?avBtn(cpT('Create sales order','إنشاء أمر بيع'),`cpCreateSO('${id}')`,'accent'):'',
    `<button type="button" class="ghost" data-doc-preview data-id="${id}" onclick="printAny('cpo',this.dataset.id,true)">${esc(cpT('Preview system document','معاينة مستند النظام'))}</button>`,
    d.sourceAttachment&&canView('cpo')?avBtn(cpT("Preview customer's original","معاينة أصل العميل"),`wfOpenAttachment('${id}')`):'',
    avBtn(cpT('Print','طباعة'),`cpPrint('${id}')`),
    avBtn(cpT('Email','بريد'),`avSend('cpo','${id}')`),
    avBtn(cpT('Linked documents','المستندات المرتبطة'),`avState('cpo').tab='linked';render()`),
    live&&cancel&&!used?avBtn(cpT('Cancel order','إلغاء الأمر'),`wfTransition('cpo','${id}','cancelled')`):''];
  const steps=[['Draft','مسودة'],['Under review','قيد المراجعة'],['Confirmed','مؤكد']];if(ph==='cancelled')steps.push(['Cancelled','ملغى']);
  return avSheet('cpo',cpCfg,r,{title:d.no,steps,current:{draft:0,review:1,confirmed:2,cancelled:3}[ph],actions,
    fields:[['Customer','العميل',esc(custName(d.customerId)),esc(custById(d.customerId)?.vatNo?cpT('VAT ','الرقم الضريبي ')+custById(d.customerId).vatNo:'')],
      ['Customer PO no.','رقم أمر العميل',`<bdi>${esc(d.custPoNo||'—')}</bdi>`],['Document date','تاريخ المستند',`<bdi>${esc(d.date||'—')}</bdi>`],
      ['Validity','الصلاحية',`<bdi>${esc(d.validFrom||'')} → ${esc(d.validTo||cpT('open','مفتوحة'))}</bdi>`],
      ['Quotation','عرض السعر',q?cpLink('qt',q):'—'],['Project','المشروع',esc((S.projects||[]).find(p=>p.id===d.projectId)?.name||'—')],
      ['Site','الموقع',esc(d.site||'—')],['Payment terms','شروط الدفع',esc(d.payTerms?(typeof commercialPaymentLabel==='function'?commercialPaymentLabel(d.payTerms):d.payTerms):'—')],
      ['Activity','النشاط',esc(d.kind==='service'?cpT('Equipment / manpower / services','معدات / عمالة / خدمات'):cpT('Materials','مواد'))],
      ['Sales order balance','رصيد أوامر البيع',esc(cpT(...bal.label)),fmt(bal.value)+' '+cpT('SAR','ر.س')],
      ['Reference / notes','المرجع / الملاحظات',esc(d.note||'—')]],
    tabs:editing?[['form','Edit','تعديل',()=>wfOrderForm('cpo',d)]]:[
      ['lines','Order lines','بنود الأمر',()=>cpLines(d)],
      ['terms','Terms','الشروط',()=>cpTerms(d)],
      ['original','Original PO','الأصل المرفوع',()=>cpOriginal(d)],
      ['linked','Linked documents','المستندات المرتبطة',()=>cpLinked(d)],
      ['mail','Correspondence','المراسلات',()=>actCorrespondence('customerPos',d.id,d)]]});
}
/* ---- wiring ---- */
if(typeof AV!=='undefined'){AV.cpo=cpCfg;AV_OPEN.cpo=cpOpen;}
if(typeof AV_SEND!=='undefined'){AV_SEND.cpo={list:()=>S.customerPos||[],label:['Customer PO','أمر شراء العميل'],party:r=>custById(r.customerId),doc:(r,p)=>printAny('cpo',r.id,p)};AV_SEND_SECTION.cpo='customerPos';}
if(typeof VIEWS!=='undefined'){
  VIEWS.cpo=function(){
    const s=avState('cpo');
    if(showing('cpo')&&!draft.wfEdit)return `<div class="od-head od-crumb"><button type="button" class="ghost" onclick="avGuard(()=>{ui.newOpen.cpo=false;render()})">${esc(cpT('Customer POs','أوامر شراء العملاء'))}</button><span>/</span><b>${esc(cpT('New','جديد'))}</b></div>${wfOrderForm('cpo')}`;
    const r=s.open&&cpCfg.rows().find(x=>x.id===s.open);
    if(r)return cpOpen(r);
    s.open='';if(draft.wfEdit&&(S.customerPos||[]).some(x=>x.id===draft.wfEdit))draft.wfEdit='';
    return avList('cpo',cpCfg);
  };
  // A sales order or linked document opened from a customer PO offers the way back to that order.
  if(VIEWS.so){const cpSoBase=VIEWS.so;VIEWS.so=function(){const html=cpSoBase.apply(this,arguments),d=ui.cpoReturn&&(S.customerPos||[]).find(x=>x.id===ui.cpoReturn);
    return d?`<div class="av-return"><button type="button" class="reg-link" onclick="cpReturn()">↩ ${esc(cpT('Back to customer PO','العودة إلى أمر شراء العميل'))} <bdi>${esc(d.no)}</bdi></button></div>`+html:html;};}
}
function cpReturn(){const id=ui.cpoReturn;ui.cpoReturn='';go('cpo','sales');avState('cpo').open=id;render();}
// The way back is kept while the user stays on the sales order; any other route forgets it.
if(typeof go==='function'){const cpGoBase=go;go=function(v){if(v!=='so'&&v!=='cpo'&&ui.cpoReturn&&!['inv','payin','po','qt','dnote','cts'].includes(v))ui.cpoReturn='';return cpGoBase.apply(this,arguments);};}
