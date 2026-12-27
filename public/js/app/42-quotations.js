'use strict';
/* Quotations in the sales invoice's record window (the shared avList / avSheet component).
   List without an actions column: New, Export Excel, Print list, search, status and customer filters, sort and pages;
   columns No., Revision, Date, Customer, Valid until, Pricing, Total, Status. A row (or Enter) opens the quotation by its
   id; Back returns to the same page, filters, sort, scroll position and row.
   The record keeps every action of the old row with its old condition: Submit for review, Approve, Back to draft
   (docStatusButtons), Register customer PO and Create sales order (approved quotations, sales write), Edit (the existing
   form inside the window, with Discard and the unsaved-changes guard), Preview, Print, Email (send panel as on the
   invoice) and Word (.docx). The print settings and standard terms card stays under the list. No accounting action. */
const qtT=(en,ar)=>ERPText.language==='ar'?ar:en;
const QT_ST={draft:['Draft','مسودة','grey'],review:['Submitted for review','قيد المراجعة','warn'],approved:['Approved','معتمد','ok'],accepted:['Accepted','مقبول','ok'],sent:['Marked as sent','مُعلَّم كمرسل','ok'],lost:['Lost','خاسر','bad'],cancelled:['Cancelled','ملغى','bad']};
const qtSt=q=>QT_ST[docStatus(q)]||[docStatus(q),docStatus(q),'grey'];
const QT_DONE=['approved','accepted','sent'];
const QT_SORTS={new:['Newest first','الأحدث أولاً'],old:['Oldest first','الأقدم أولاً'],total:['Total (high to low)','الإجمالي (من الأعلى)'],customer:['Customer','العميل']};
const qtCpos=q=>(S.customerPos||[]).filter(o=>o.quotationId===q.id);
const qtSos=q=>(S.salesOrders||[]).filter(o=>(o.quotationId||o.qtId)===q.id);
const qtCfgAv={
  title:['Quotations','عروض الأسعار'],empty:['No quotations match.','لا توجد عروض أسعار مطابقة.'],section:'quotations',
  rows:()=>{const s=avState('qt'),list=(S.quotations||[]).map((q,i)=>({id:q.id,rec:q,i}));
    const by={new:(a,b)=>b.i-a.i,old:(a,b)=>a.i-b.i,total:(a,b)=>(Number(b.rec.total)||0)-(Number(a.rec.total)||0)||b.i-a.i,customer:(a,b)=>String(custName(a.rec.customerId)).localeCompare(String(custName(b.rec.customerId)))||b.i-a.i};
    return list.sort(by[s.sort]||by.new);},
  status:r=>qtSt(r.rec),
  text:r=>[r.rec.no,custName(r.rec.customerId),r.rec.subject,r.rec.attention,revLabel(r.rec)].join(' '),
  filterFn:(r,s)=>!s.customer||r.rec.customerId===s.customer,
  filters:s=>{const ids=[...new Set((S.quotations||[]).map(q=>q.customerId))];
    return `<select class="av-filter" aria-label="${esc(qtT('Customer','العميل'))}" onchange="avState('qt').customer=this.value;avState('qt').page=0;render()"><option value="">${esc(qtT('All customers','كل العملاء'))}</option>${ids.map(id=>`<option value="${esc(id)}" ${s.customer===id?'selected':''}>${esc(custName(id))}</option>`).join('')}</select>
      <select class="av-filter" aria-label="${esc(qtT('Sort','الفرز'))}" onchange="avState('qt').sort=this.value;avState('qt').page=0;render()">${Object.entries(QT_SORTS).map(([k,v])=>`<option value="${k}" ${(s.sort||'new')===k?'selected':''}>${esc(qtT(...v))}</option>`).join('')}</select>`;},
  toolbar:()=>(erpModuleWrite('sales')?`<button type="button" onclick="qtNew()">${esc(qtT('New','جديد'))}</button>`:'')+`<button type="button" class="ghost" onclick="qtCsv()">${esc(qtT('Export Excel','تصدير Excel'))}</button><button type="button" class="ghost" onclick="qtPrintList()">${esc(qtT('Print list','طباعة القائمة'))}</button>`,
  cols:[['No.','الرقم',r=>`<b><bdi>${esc(r.rec.no)}</bdi></b>`],['Revision','المراجعة',r=>r.rec.rev?`<bdi>${esc(revLabel(r.rec))}</bdi>`:'<span class="muted">—</span>'],['Date','التاريخ',r=>`<bdi>${esc(r.rec.date||'')}</bdi>`],
    ['Customer','العميل',r=>esc(custName(r.rec.customerId))],['Valid until','صالح حتى',r=>`<bdi>${esc(r.rec.validUntil||'')}</bdi>`],
    ['Pricing','التسعير',r=>r.rec.useTimesheet?esc(qtT('Timesheet','تايم شيت')):`<span class="muted">${esc(qtT('Lines','بنود'))}</span>`],['Total','الإجمالي',r=>fmt(r.rec.total),'n']]
};
/* ---- list export and print: the filtered results in their order ---- */
const QT_HEAD=()=>[qtT('No.','الرقم'),qtT('Revision','المراجعة'),qtT('Date','التاريخ'),qtT('Customer','العميل'),qtT('Valid until','صالح حتى'),qtT('Pricing','التسعير'),qtT('Total','الإجمالي'),qtT('Status','الحالة')];
const qtLine=r=>[r.rec.no,r.rec.rev?revLabel(r.rec):'',r.rec.date||'',custName(r.rec.customerId),r.rec.validUntil||'',r.rec.useTimesheet?qtT('Timesheet','تايم شيت'):qtT('Lines','بنود'),(Number(r.rec.total)||0).toFixed(2),qtT(...qtSt(r.rec).slice(0,2))];
function qtCsv(){
  const q=v=>'"'+String(v).replace(/^(?=\s*[=+@-])/,"'").replace(/"/g,'""')+'"';
  const csv='\ufeff'+[QT_HEAD(),...avRows('qt').map(qtLine)].map(r=>r.map(q).join(',')).join('\r\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='Quotations.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function qtPrintList(){
  const rows=avRows('qt'),w=window.open('','_blank');if(!w)return toast(qtT('Allow pop-ups to print','اسمح بالنوافذ المنبثقة للطباعة'),true);
  const total=rows.reduce((n,r)=>n+(Number(r.rec.total)||0),0);
  w.document.write(sumouSheet(`<!doctype html><html dir="${document.documentElement.dir||'ltr'}"><head><meta charset="utf-8"><title>${esc(qtT('Quotations','عروض الأسعار'))}</title><style>body{font:11px Arial;color:#0b2342;margin:20px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #d9e1ea;padding:4px;text-align:start}th{background:#edf3f8}.n{text-align:end}</style></head><body><h2>${esc(S.company?.nameEn||'')} · ${esc(qtT('Quotations','عروض الأسعار'))}</h2><p>${rows.length} · ${esc(qtT('Total','الإجمالي'))} ${fmt(total)}</p><table><thead><tr>${QT_HEAD().map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${qtLine(r).map((v,i)=>`<td class="${i===6?'n':''}">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`));
  w.document.close();w.focus();w.print?.();
}
/* ---- create and edit: the existing form inside the window ---- */
// The form card of the existing quotation screen, unchanged (fields, revision choice and checks).
function qtFormHtml(){
  const html=vQT(),start=html.indexOf('<div class="card"><h3>'),end=html.indexOf('<div class="card">'+searchBox());
  return start>=0&&end>start?html.slice(start,end).replace(`onclick="toggleNew('qt')"`,'onclick="qtDiscard()"'):'';
}
// The settings card (print settings and standard terms) that the old screen showed under the list.
function qtSettingsCard(){const html=vQT(),i=html.indexOf('<details class="card workspace-settings">');return i>=0?html.slice(i):'';}
function qtNew(){avGuard(()=>{draft.qtEdit='';draft.qtLead='';ui.newOpen.qt=true;avState('qt').open='';render();qtWatch();});}
function qtEdit(id){if(!erpModuleWrite('sales'))return;editQuotation(id);qtWatch();}
function qtDiscard(){avDirty=null;draft.qtEdit='';ui.newOpen.qt=false;render();}
function qtWatch(){setTimeout(()=>{const f=document.querySelector('form[onsubmit="return saveQT(event)"]');if(!f)return;
  const mark=()=>{avDirty={save:()=>{f.requestSubmit(f.querySelector('button[value=draft]')||undefined);return !document.querySelector('form[onsubmit="return saveQT(event)"]');},discard:()=>{draft.qtEdit='';ui.newOpen.qt=false;}};};
  f.addEventListener('input',mark,{once:true});f.addEventListener('change',mark,{once:true});},0);}
// After saving, the saved quotation is shown in the window (a new one opens; an edited one stays open).
if(typeof saveQT==='function'){const qtSaveBase=saveQT;saveQT=function(e){
  const before=new Set((S.quotations||[]).map(x=>x.id)),editing=draft.qtEdit,at=editing?(S.quotations||[]).findIndex(x=>x.id===editing):-1;
  const out=qtSaveBase.apply(this,arguments);
  if(!draft.qtEdit&&!ui.newOpen.qt){const now=(S.quotations||[]).find(x=>!before.has(x.id))||(at>=0?S.quotations[at]:null);
    if(now){avDirty=null;avState('qt').open=now.id;render();}}
  return out;};}
/* ---- actions ---- */
/* Close a quotation the customer declined (lost) or that should no longer be used (cancelled), and reopen it.
   Only quotations with no live customer PO or sales order can be closed. Closing needs the sales cancel permission. */
const QT_CLOSED=['lost','cancelled'];
const qtUsed=q=>[...qtCpos(q),...qtSos(q)].some(wfNotCancelled);
function qtClose(id,to){
  const q=(S.quotations||[]).find(x=>x.id===id);if(!q)return;
  if(!erpModuleAction('sales','cancel'))return toast(qtT('Cancellation permission in Sales is required.','يلزم صلاحية الإلغاء في المبيعات.'),true);
  if(to==='draft'){if(!QT_CLOSED.includes(docStatus(q)))return;}
  else{
    if(QT_CLOSED.includes(docStatus(q)))return;
    if(qtUsed(q))return toast(qtT('This quotation has a customer PO or sales order. Cancel those first.','لهذا العرض أمر شراء عميل أو أمر بيع. ألغِهما أولاً.'),true);
  }
  let reason='';
  if(to!=='draft'){
    reason=prompt(to==='lost'?qtT('Why was the quotation lost? (price, delivery time, competitor…)','لماذا خسرنا العرض؟ (السعر، مدة التوريد، منافس…)'):qtT('Reason for cancelling this quotation','سبب إلغاء عرض السعر'),'');
    if(reason===null)return;reason=String(reason).trim();
    if(!reason)return toast(qtT('A reason is required.','السبب مطلوب.'),true);
  }
  try{atomicRun(()=>{
    q.status=to;
    if(to==='draft'){delete q.closeReason;delete q.closedOn;delete q.closedBy;}
    else{q.closeReason=reason;q.closedOn=today();q.closedBy=ERPCloud?.state?.user?.name||ERPCloud?.state?.user?.username||'';}
    auditLog('document status',q.no,to==='draft'?'Reopened as draft':(to==='lost'?'Lost':'Cancelled')+': '+reason);
  });save();render();toast(q.no+': '+qtT(QT_ST[to]?.[0]||to,QT_ST[to]?.[1]||to));}catch(e){render();toast(e.message,true);}
}
function qtPrint(id){actPost('quotations',id,'print_requested',{copy:'normal',document:'Quotation'});printAny('qt',id);}
function qtWord(id){actPost('quotations',id,'print_requested',{copy:'word',document:'Quotation (.docx)'});downloadQuoteWord(id);}
function qtOpenDoc(route,id){
  if(route==='cpo'){go('cpo','sales');avOpen('cpo',id);}
  else if(route==='so'){go('so','sales');soOpen(id);}
  else if(route==='crm'){go('crm','sales');}
}
const qtLink=(route,doc,label)=>doc&&canView(route)?`<button type="button" class="reg-link" onclick="qtOpenDoc('${route}','${esc(doc.id)}')"><bdi>${esc(label||doc.no||doc.id)}</bdi></button>`:doc?`<bdi>${esc(label||doc.no||doc.id)}</bdi>`:'';
function qtLinked(q){
  const rows=[],add=(route,type,docs,date=x=>x.date||'',st=x=>x.status||'')=>{for(const x of docs)rows.push(`<tr><td>${esc(type)}</td><td>${qtLink(route,x)}</td><td><bdi>${esc(date(x))}</bdi></td><td>${esc(st(x)?ERPText.text(st(x)):'')}</td></tr>`);};
  add('crm',qtT('Lead','عميل محتمل'),(S.leads||[]).filter(l=>l.quoteNo===q.no).map(l=>({...l,no:l.name||l.company||l.id})),l=>l.created||'',l=>l.stage||'');
  add('cpo',qtT('Customer PO','أمر شراء العميل'),qtCpos(q));
  add('so',qtT('Sales order','أمر بيع'),qtSos(q));
  return rows.length?`<table class="od-table"><thead><tr><th>${esc(qtT('Type','النوع'))}</th><th>${esc(qtT('Reference','المرجع'))}</th><th>${esc(qtT('Date','التاريخ'))}</th><th>${esc(qtT('Status','الحالة'))}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
    :`<p class="muted">${esc(qtT('No linked documents yet.','لا توجد مستندات مرتبطة بعد.'))}</p>`;
}
function qtLines(q){
  const body=q.useTimesheet
    ?`<table class="od-table od-lines"><thead><tr><th>${esc(qtT('Equipment','المعدة'))}</th><th>${esc(qtT('Date','التاريخ'))}</th><th>${esc(qtT('Basis','الأساس'))}</th><th class="n">${esc(qtT('Quantity','الكمية'))}</th><th class="n">${esc(qtT('Rate','السعر'))}</th><th>${esc(qtT('Remarks','ملاحظات'))}</th></tr></thead><tbody>${(q.timesheet||[]).map(r=>`<tr><td>${esc(r.equipment||'')}</td><td><bdi>${esc(r.date||'')}</bdi></td><td>${esc(ERPText.text(r.basis||''))}</td><td class="n">${fmt(r.qty)}</td><td class="n">${fmt(r.rate)}</td><td>${esc(r.remarks||'')}</td></tr>`).join('')}</tbody></table>`
    :`<table class="od-table od-lines"><thead><tr><th>${esc(qtT('Description','الوصف'))}</th><th>${esc(qtT('Unit','الوحدة'))}</th><th class="n">${esc(qtT('Quantity','الكمية'))}</th><th class="n">${esc(qtT('Price','السعر'))}</th><th class="n">${esc(qtT('Discount','الخصم'))}</th><th class="n">${esc(qtT('MOB / DEMOB','التحريك والإرجاع'))}</th><th>${esc(qtT('Taxes','الضرائب'))}</th><th class="n">${esc(qtT('Amount','المبلغ'))}</th></tr></thead><tbody>${(q.lines||[]).map((l,i)=>{const it=l.itemId&&(S.items||[]).find(x=>x.id===l.itemId);
      return `<tr><td><span class="muted">${i+1}.</span> ${it?`<b><bdi>[${esc(it.code)}]</bdi></b> `:''}${esc(l.desc||'')}${l.brand?` <small>${esc(l.brand)}</small>`:''}${l.descAr?`<small dir="rtl">${esc(l.descAr)}</small>`:''}</td><td><bdi data-no-translate>${esc(l.unit||'')}</bdi></td><td class="n">${fmt(l.qty)}</td><td class="n">${fmt(l.listPrice??l.price)}</td><td class="n">${l.disc?esc(String(l.disc))+'%':'—'}</td><td class="n">${l.mob?fmt(l.mob):'—'}</td><td>${esc(l.cat||'S')}${l.reason?` <small>${esc(l.reason)}</small>`:''}</td><td class="n">${fmt(l.net??r2((Number(l.qty)||0)*(Number(l.price)||0)))}</td></tr>`;}).join('')}</tbody></table>`;
  return body+avTotals([['Untaxed Amount','المبلغ قبل الضريبة',q.net],...(q.transport?[['Transportation charges','رسوم النقل',q.transport]]:[]),['VAT','الضريبة',q.vat],['Total','الإجمالي',q.total,'tot']]);
}
function qtTerms(q){
  const c=qtCfg(),std=q.kind==='MT'?(c.materialTerms||(typeof QT_MT_TERMS!=='undefined'?QT_MT_TERMS:'')):c.terms;
  return avKv([['Conditions printed on the quotation','الشروط المطبوعة على العرض',q.conditions?`<div dir="auto" style="white-space:pre-wrap">${esc(q.conditions)}</div>`:'—'],
    ['Standard terms','الشروط القياسية',std?`<div dir="auto" style="white-space:pre-wrap;max-height:260px;overflow:auto">${esc(std)}</div>`:'—']]);
}
function qtOpen(r){
  const q=r.rec,id=esc(q.id),st=docStatus(q),write=erpModuleWrite('sales'),editing=draft.qtEdit===q.id&&showing('qt');
  const tr=(label,to,primary)=>docTransitionAllowed('qt',st,to)?avBtn(label,`setDocStatus('qt','${id}','${to}')`,primary):'';
  const actions=editing?[`<button type="button" class="ghost" onclick="qtDiscard()">${esc(qtT('Discard','تجاهل'))}</button>`]:[
    write&&!QT_CLOSED.includes(st)?avBtn(qtT('Edit','تعديل'),`qtEdit('${id}')`,st==='draft'):'',
    st==='draft'?tr(qtT('Submit for review','إرسال للمراجعة'),'review'):'',
    st==='review'?tr(qtT('Approve','اعتماد'),'approved',true):'',
    st==='review'?tr(qtT('Back to draft','إعادة إلى مسودة'),'draft'):'',
    write&&QT_DONE.includes(st)?avBtn(qtT('Register customer PO','تسجيل أمر شراء العميل'),`wfFromQuote('${id}','cpo')`,'accent'):'',
    write&&QT_DONE.includes(st)?avBtn(qtT('Create sales order','إنشاء أمر بيع'),`wfFromQuote('${id}','so')`):'',
    `<button type="button" class="ghost" data-doc-preview data-id="${id}" onclick="printAny('qt',this.dataset.id,true)">${esc(qtT('Preview','معاينة'))}</button>`,
    avBtn(qtT('Print','طباعة'),`qtPrint('${id}')`),
    avBtn(qtT('Email','بريد'),`avSend('qt','${id}')`),
    avBtn(qtT('Word (.docx)','Word (.docx)'),`qtWord('${id}')`),
    avBtn(qtT('Linked documents','المستندات المرتبطة'),`avState('qt').tab='linked';render()`),
    ...(erpModuleAction('sales','cancel')?(QT_CLOSED.includes(st)?[avBtn(qtT('Reopen as draft','إعادة فتح كمسودة'),`qtClose('${id}','draft')`)]
      :qtUsed(q)?[]:[avBtn(qtT('Mark as lost','تسجيل كخاسر'),`qtClose('${id}','lost')`),avBtn(qtT('Cancel quotation','إلغاء العرض'),`qtClose('${id}','cancelled')`)]):[])];
  const steps=[['Draft','مسودة'],['Submitted for review','قيد المراجعة'],['Approved','معتمد']];if(QT_CLOSED.includes(st))steps.push(QT_ST[st]);
  const contact=q.contact?.name?esc(q.contact.name)+(q.contact.email?` <small><bdi>${esc(q.contact.email)}</bdi></small>`:''):'—';
  return avSheet('qt',qtCfgAv,r,{title:q.no,steps,current:QT_CLOSED.includes(st)?3:st==='draft'?0:st==='review'?1:2,actions,
    fields:[['Customer','العميل',esc(custName(q.customerId)),esc(custById(q.customerId)?.vatNo?qtT('VAT ','الرقم الضريبي ')+custById(q.customerId).vatNo:'')],
      ['Quotation type','نوع العرض',esc(q.kind==='MT'?qtT('Material supply','توريد مواد'):qtT('Equipment rental','تأجير معدات'))],
      ['Quotation date','تاريخ العرض',`<bdi>${esc(q.date||'—')}</bdi>`],['Valid until','صالح حتى',`<bdi>${esc(q.validUntil||'—')}</bdi>`],
      ['Revision','المراجعة',`<bdi>${esc(revLabel(q))}</bdi>`,q.revisedOn?`<bdi>${esc(q.revisedOn)}</bdi>`:''],
      ['Attention','عناية',esc(q.attention||'—')],['Subject','الموضوع',esc(q.subject||'—')],['Contact person','مسؤول التواصل',contact],
      ['Payment terms','شروط الدفع',esc(q.payTerms?(typeof commercialPaymentLabel==='function'?commercialPaymentLabel(q.payTerms):q.payTerms):'—')],
      ['Pricing','التسعير',esc(q.useTimesheet?qtT('By timesheet','بالتايم شيت'):qtT('By lines','بالبنود'))],
      ...(QT_CLOSED.includes(st)?[[st==='lost'?'Reason lost':'Reason cancelled',st==='lost'?'سبب الخسارة':'سبب الإلغاء',esc(q.closeReason||'—'),esc([q.closedOn,q.closedBy].filter(Boolean).join(' · '))]]:[]),
      ['VAT on the print','الضريبة في المطبوع',esc(q.vatShow?qtT('Shown separately','منفصلة'):qtT('Included in the totals','ضمن الإجماليات'))],
      ['Note','الملاحظة',esc(q.note||'—')]],
    tabs:editing?[['form','Edit','تعديل',()=>qtFormHtml()]]:[
      ['lines',q.useTimesheet?'Timesheet':'Quotation lines',q.useTimesheet?'التايم شيت':'بنود العرض',()=>qtLines(q)],
      ['terms','Terms','الشروط',()=>qtTerms(q)],
      ['linked','Linked documents','المستندات المرتبطة',()=>qtLinked(q)],
      ...(canView('sact')?[['activities','Activities','الأنشطة',()=>saRelated({customerId:q.customerId,quotationId:q.id})]]:[]),
      ['mail','Correspondence','المراسلات',()=>actCorrespondence('quotations',q.id,q)]]});
}
/* ---- wiring ---- */
if(typeof AV!=='undefined'){AV.qt=qtCfgAv;AV_OPEN.qt=qtOpen;}
if(typeof AV_SEND!=='undefined'){AV_SEND.qt={list:()=>S.quotations||[],label:['Quotation','عرض سعر'],party:r=>custById(r.customerId),doc:(r,p)=>printAny('qt',r.id,p)};AV_SEND_SECTION.qt='quotations';}
if(typeof VIEWS!=='undefined'){
  VIEWS.qt=function(){
    const s=avState('qt');
    if(showing('qt')&&draft.qtEdit&&!s.open)s.open=draft.qtEdit;
    if(showing('qt')&&!draft.qtEdit)return `<div class="od-head od-crumb"><button type="button" class="ghost" onclick="avGuard(()=>{ui.newOpen.qt=false;render()})">${esc(qtT('Quotations','عروض الأسعار'))}</button><span>/</span><b>${esc(qtT('New','جديد'))}</b></div>${qtFormHtml()}`;
    const r=s.open&&qtCfgAv.rows().find(x=>x.id===s.open);
    if(r){
      // The edit form is filled from the saved quotation each time it is drawn afresh.
      if(draft.qtEdit===r.id&&showing('qt'))setTimeout(()=>{const f=document.querySelector('form[onsubmit="return saveQT(event)"]');if(f&&!f.dataset.filled){f.dataset.filled='1';fillQuotationForm(r.id);}},0);
      return qtOpen(r);
    }
    s.open='';if(draft.qtEdit){draft.qtEdit='';ui.newOpen.qt=false;}
    return avList('qt',qtCfgAv)+qtSettingsCard();
  };
}
// Mark the form once filled, so a redraw fills it again only when it is drawn afresh.
if(typeof fillQuotationForm==='function'){const qtFillBase=fillQuotationForm;fillQuotationForm=function(id){const out=qtFillBase.apply(this,arguments);const f=document.querySelector('form[onsubmit="return saveQT(event)"]');if(f)f.dataset.filled='1';return out;};}
