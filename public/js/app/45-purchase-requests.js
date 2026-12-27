'use strict';
/* Purchase requests (PRF) in the sales invoice's record window (shared avList / avSheet), in the Purchase app.
   List without an actions column: New request, Export Excel, Print list, search, status and project filters, sort and
   pages, with the counts that the old screen showed (waiting approval, approved, sent for quotes, PO raised);
   columns Request, Date, Requested by, Purpose, Lines, Estimate, Needed by, PO / RFQ, Status.
   The record keeps every action of the old row with its old condition: Submit (draft), Approve and Reject (waiting
   approval, approval right), Raise PO and Get quotes (approved, approval right), Edit (draft, waiting approval or
   rejected), Preview, Print / PDF and Cancel request (cancel right). The existing request form and the "Raise purchase
   order" card open inside the window. */
const prqT=(en,ar)=>ERPText.language==='ar'?ar:en;
const PRQ_ST={draft:['Draft','مسودة','grey'],submitted:['Waiting approval','بانتظار الاعتماد','warn'],approved:['Approved','معتمد','ok'],rejected:['Rejected','مرفوض','bad'],rfq:['Sent for quotes','أُرسل لعروض الموردين','warn'],ordered:['PO raised','صدر أمر الشراء','ok'],cancelled:['Cancelled','ملغى','grey']};
const PRQ_SORTS={new:['Newest first','الأحدث أولاً'],old:['Oldest first','الأقدم أولاً'],need:['Needed by','حسب تاريخ الحاجة'],total:['Estimate (high to low)','التقدير (من الأعلى)']};
const prqList=()=>S.purchaseRequests||[];
const prqTotal=r=>r2((r.lines||[]).reduce((a,l)=>a+(Number(l.qty)||0)*(Number(l.estPrice)||0),0));
const prqUi=()=>window.erpPrfUi||{};
const prqWrite=()=>erpModuleWrite('purchase');
const prqCfg={
  title:['Purchase requests','طلبات الشراء'],empty:['No purchase requests match.','لا توجد طلبات شراء مطابقة.'],section:'purchaseRequests',
  rows:()=>{const s=avState('prf'),list=prqList().map((r,i)=>({id:r.id,rec:r,i}));
    const by={new:(a,b)=>b.i-a.i,old:(a,b)=>a.i-b.i,need:(a,b)=>String(a.rec.needBy||'9999').localeCompare(String(b.rec.needBy||'9999'))||b.i-a.i,total:(a,b)=>prqTotal(b.rec)-prqTotal(a.rec)||b.i-a.i};
    return list.sort(by[s.sort]||by.new);},
  status:r=>PRQ_ST[r.rec.status]||PRQ_ST.draft,
  text:r=>[r.rec.no,r.rec.requestedBy,r.rec.department,r.rec.purpose,r.rec.site,r.rec.poNo,r.rec.rfqNo].join(' '),
  filterFn:(r,s)=>!s.project||r.rec.projectId===s.project,
  filters:s=>{const ids=[...new Set(prqList().map(r=>r.projectId).filter(Boolean))],pn=id=>{const p=(S.projects||[]).find(x=>x.id===id);return p?(p.code?p.code+' · ':'')+p.name:id;};
    return (ids.length?`<select class="av-filter" aria-label="${esc(prqT('Project','المشروع'))}" onchange="avState('prf').project=this.value;avState('prf').page=0;render()"><option value="">${esc(prqT('All projects','كل المشاريع'))}</option>${ids.map(id=>`<option value="${esc(id)}" ${s.project===id?'selected':''}>${esc(pn(id))}</option>`).join('')}</select>`:'')+
      `<select class="av-filter" aria-label="${esc(prqT('Sort','الفرز'))}" onchange="avState('prf').sort=this.value;avState('prf').page=0;render()">${Object.entries(PRQ_SORTS).map(([k,v])=>`<option value="${k}" ${(s.sort||'new')===k?'selected':''}>${esc(prqT(...v))}</option>`).join('')}</select>`;},
  toolbar:()=>(prqWrite()?`<button type="button" onclick="prqNew()">${esc(prqT('New request','طلب جديد'))}</button>`:'')+`<button type="button" class="ghost" onclick="prqCsv()">${esc(prqT('Export Excel','تصدير Excel'))}</button><button type="button" class="ghost" onclick="prqPrintList()">${esc(prqT('Print list','طباعة القائمة'))}</button>`,
  // The counts of the old screen, over all requests.
  summary:()=>{const L=prqList(),c=k=>L.filter(r=>r.status===k),sum=k=>c(k).reduce((a,r)=>a+prqTotal(r),0);
    return `<div class="av-sum prq-sum"><span>${esc(prqT('Waiting approval','بانتظار الاعتماد'))}: <b>${c('submitted').length}</b> <small>${fmt(sum('submitted'))}</small></span><span>${esc(prqT('Approved, to order','معتمد للطلب'))}: <b>${c('approved').length}</b> <small>${fmt(sum('approved'))}</small></span><span>${esc(prqT('Sent for quotes','أُرسل لعروض الموردين'))}: <b>${c('rfq').length}</b></span><span>${esc(prqT('PO raised','صدر أمر الشراء'))}: <b>${c('ordered').length}</b></span></div>`;},
  cols:[['Request','الطلب',r=>`<b><bdi>${esc(r.rec.no)}</bdi></b>`],['Date','التاريخ',r=>`<bdi>${esc(r.rec.date||'')}</bdi>`],['Requested by','مقدم الطلب',r=>esc(r.rec.requestedBy||'')+(r.rec.department?`<small>${esc(r.rec.department)}</small>`:'')],
    ['Purpose','الغرض',r=>{const p=String(r.rec.purpose||'');return esc(p.length>70?p.slice(0,70)+'…':p)+(r.rec.priority&&r.rec.priority!=='Normal'?` <span class="so-pill so-bad">${esc(ERPText.text(r.rec.priority))}</span>`:'');}],
    ['Lines','البنود',r=>String((r.rec.lines||[]).length),'n'],['Estimate','التقدير',r=>fmt(prqTotal(r.rec)),'n'],['Needed by','مطلوب بتاريخ',r=>`<bdi>${esc(r.rec.needBy||'—')}</bdi>`],
    ['PO / RFQ','أمر الشراء / طلب العروض',r=>`<bdi>${esc(r.rec.poNo||r.rec.rfqNo||'')}</bdi>`]]
};
const PRQ_HEAD=()=>[prqT('Request','الطلب'),prqT('Date','التاريخ'),prqT('Requested by','مقدم الطلب'),prqT('Department','القسم'),prqT('Purpose','الغرض'),prqT('Lines','البنود'),prqT('Estimate','التقدير'),prqT('Needed by','مطلوب بتاريخ'),prqT('PO / RFQ','أمر الشراء / طلب العروض'),prqT('Status','الحالة')];
const prqLine=r=>[r.rec.no,r.rec.date||'',r.rec.requestedBy||'',r.rec.department||'',r.rec.purpose||'',(r.rec.lines||[]).length,prqTotal(r.rec).toFixed(2),r.rec.needBy||'',r.rec.poNo||r.rec.rfqNo||'',prqT(...prqCfg.status(r).slice(0,2))];
function prqCsv(){
  const q=v=>'"'+String(v).replace(/^(?=\s*[=+@-])/,"'").replace(/"/g,'""')+'"';
  const csv='\ufeff'+[PRQ_HEAD(),...avRows('prf').map(prqLine)].map(r=>r.map(q).join(',')).join('\r\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='Purchase-requests.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function prqPrintList(){
  const rows=avRows('prf'),w=window.open('','_blank');if(!w)return toast(prqT('Allow pop-ups to print','اسمح بالنوافذ المنبثقة للطباعة'),true);
  w.document.write(sumouSheet(`<!doctype html><html dir="${document.documentElement.dir||'ltr'}"><head><meta charset="utf-8"><title>${esc(prqT('Purchase requests','طلبات الشراء'))}</title><style>body{font:11px Arial;color:#0b2342;margin:20px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #d9e1ea;padding:4px;text-align:start}th{background:#edf3f8}</style></head><body><h2>${esc(S.company?.nameEn||'')} · ${esc(prqT('Purchase requests','طلبات الشراء'))}</h2><p>${rows.length}</p><table><thead><tr>${PRQ_HEAD().map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${prqLine(r).map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`));
  w.document.close();w.focus();w.print?.();
}
/* ---- the existing form and the "Raise purchase order" card, cut from the old screen's drawing ---- */
function prqPiece(kind){
  const html=window.erpPrfView?window.erpPrfView():'',list=html.indexOf('<div class="ax-card"><div class="ax-ch"><div class="ax-tabs">');
  if(kind==='form'){const i=html.indexOf('<form onsubmit="return erpPrfSave(event)"');if(i<0)return '';const start=html.lastIndexOf('<div class="ax-card">',i),conv=html.indexOf('<div class="ax-card" id="prfConv">');return html.slice(start,conv>start?conv:list).replace(/onclick="erpPrfClose\(\)"/g,'onclick="prqDiscard()"');}
  const i=html.indexOf('<div class="ax-card" id="prfConv">');return i<0?'':html.slice(i,list>i?list:undefined);
}
function prqNew(){avGuard(()=>{avState('prf').open='';window.erpPrfNew();prqWatch();});}
function prqEdit(id){window.erpPrfEdit(id);prqWatch();}
function prqDiscard(){avDirty=null;const u=prqUi();u.open=false;u.edit='';render();}
function prqWatch(){setTimeout(()=>{const f=document.querySelector('form[onsubmit="return erpPrfSave(event)"]');if(!f)return;
  const mark=()=>{avDirty={save:()=>{f.requestSubmit(f.querySelector('button[value=draft]')||undefined);return !document.querySelector('form[onsubmit="return erpPrfSave(event)"]');},discard:()=>{const u=prqUi();u.open=false;u.edit='';}};};
  f.addEventListener('input',mark,{once:true});f.addEventListener('change',mark,{once:true});},0);}
// After saving, the saved request is shown in the window (a new one opens; an edited one stays open).
if(typeof window.erpPrfSave==='function'){const prqSaveBase=window.erpPrfSave;window.erpPrfSave=function(e){
  const before=new Set(prqList().map(x=>x.id)),editing=prqUi().edit;
  const out=prqSaveBase.apply(this,arguments);
  if(!prqUi().open){const now=prqList().find(x=>!before.has(x.id));if(now||editing){avDirty=null;avState('prf').open=now?.id||editing;render();}}
  return out;};}
function prqPrint(id){actPost('purchaseRequests',id,'print_requested',{copy:'normal',document:'Purchase request'});window.erpPrfPrint(id);}
function prqOpenDoc(route,id){if(route==='po'){go('po','purchase');poOpen(id);}else if(route==='so'){go('so','sales');soOpen(id);}else if(route==='rfq'){go('rfq','purchase');}}
const prqLink=(route,doc)=>doc&&canView(route)?`<button type="button" class="reg-link" onclick="prqOpenDoc('${route}','${esc(doc.id)}')"><bdi>${esc(doc.no||doc.id)}</bdi></button>`:doc?`<bdi>${esc(doc.no||doc.id)}</bdi>`:'';
function prqLinked(r){
  const rows=[],add=(route,type,docs)=>{for(const x of docs.filter(Boolean))rows.push(`<tr><td>${esc(type)}</td><td>${prqLink(route,x)}</td><td><bdi>${esc(x.date||'')}</bdi></td><td>${esc(x.status?ERPText.text(x.status):'')}</td></tr>`);};
  add('so',prqT('Sales order','أمر بيع'),[(S.salesOrders||[]).find(s=>s.id===r.soId)]);
  add('rfq',prqT('Request for quotes','طلب عروض الموردين'),[(S.rfqs||[]).find(q=>q.id===r.rfqId)]);
  add('po',prqT('Purchase order','أمر شراء'),[...new Set([...(r.poIds||[]),r.poId].filter(Boolean))].map(id=>(S.purchaseOrders||[]).find(p=>p.id===id)));
  return rows.length?`<table class="od-table"><thead><tr><th>${esc(prqT('Type','النوع'))}</th><th>${esc(prqT('Reference','المرجع'))}</th><th>${esc(prqT('Date','التاريخ'))}</th><th>${esc(prqT('Status','الحالة'))}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
    :`<p class="muted">${esc(prqT('No linked documents yet.','لا توجد مستندات مرتبطة بعد.'))}</p>`;
}
function prqLines(r){
  return `<table class="od-table od-lines"><thead><tr><th>${esc(prqT('Description / specification','الوصف / المواصفات'))}</th><th>${esc(prqT('Unit','الوحدة'))}</th><th class="n">${esc(prqT('Quantity','الكمية'))}</th><th class="n">${esc(prqT('Est. unit price','السعر التقديري'))}</th><th class="n">${esc(prqT('Est. amount','المبلغ التقديري'))}</th><th>${esc(prqT('Remarks','ملاحظات'))}</th></tr></thead><tbody>${(r.lines||[]).map((l,i)=>{const it=l.itemId&&(S.items||[]).find(x=>x.id===l.itemId);
    return `<tr><td><span class="muted">${i+1}.</span> ${it?`<b><bdi>[${esc(it.code)}]</bdi></b> `:''}${esc(l.desc||'')}</td><td><bdi data-no-translate>${esc(l.unit||'')}</bdi></td><td class="n">${fmt(l.qty)}</td><td class="n">${l.estPrice===''||l.estPrice==null?'—':fmt(l.estPrice)}</td><td class="n">${l.estPrice===''||l.estPrice==null?'—':fmt((Number(l.qty)||0)*(Number(l.estPrice)||0))}</td><td>${esc(l.remarks||'')}</td></tr>`;}).join('')}</tbody></table>`
    +avTotals([['Estimated total (excl. VAT)','الإجمالي التقديري (بدون الضريبة)',prqTotal(r),'tot']]);
}
function prqOpen(rr){
  const r=rr.rec,id=esc(r.id),st=r.status||'draft',write=prqWrite(),approve=erpModuleAction('purchase','approve'),cancel=erpModuleAction('purchase','cancel'),u=prqUi();
  const editing=u.open&&u.edit===r.id,converting=u.conv===r.id;
  const set=(label,to,primary)=>avBtn(label,`erpPrfSet('${id}','${to}')`,primary);
  const actions=editing?[`<button type="button" class="ghost" onclick="prqDiscard()">${esc(prqT('Discard','تجاهل'))}</button>`]:[
    write&&st==='draft'?set(prqT('Submit','إرسال'),'submitted',true):'',
    write&&st==='submitted'&&approve?set(prqT('Approve','اعتماد'),'approved',true):'',
    write&&st==='submitted'&&approve?set(prqT('Reject','رفض'),'rejected'):'',
    write&&st==='approved'&&approve?avBtn(prqT('Raise PO','إصدار أمر شراء'),`erpPrfConv('${id}');avState('prf').tab='conv';render()`,'accent'):'',
    write&&st==='approved'&&approve&&typeof g1CreateRfq==='function'?avBtn(prqT('Get quotes','طلب عروض الموردين'),`erpPrfRfq('${id}')`):'',
    write&&['draft','submitted','rejected'].includes(st)?avBtn(prqT('Edit','تعديل'),`prqEdit('${id}')`):'',
    `<button type="button" class="ghost" data-doc-preview data-id="${id}" onclick="erpPrfPrint(this.dataset.id,true)">${esc(prqT('Preview','معاينة'))}</button>`,
    avBtn(prqT('Print / PDF','طباعة / PDF'),`prqPrint('${id}')`),
    avBtn(prqT('Linked documents','المستندات المرتبطة'),`avState('prf').tab='linked';render()`),
    write&&['draft','submitted','approved'].includes(st)&&cancel?set(prqT('Cancel request','إلغاء الطلب'),'cancelled'):''];
  const steps=[['Draft','مسودة'],['Waiting approval','بانتظار الاعتماد'],['Approved','معتمد'],st==='rfq'?['Sent for quotes','أُرسل لعروض الموردين']:['PO raised','صدر أمر الشراء']];
  if(st==='rejected')steps.push(['Rejected','مرفوض']);if(st==='cancelled')steps.push(['Cancelled','ملغى']);
  const proj=(S.projects||[]).find(p=>p.id===r.projectId),sup=(S.suppliers||[]).find(x=>x.id===r.supplierId);
  return avSheet('prf',prqCfg,rr,{title:r.no,steps,current:{draft:0,submitted:1,approved:2,rfq:3,ordered:3}[st]??4,actions,
    fields:[['Requested by','مقدم الطلب',esc(r.requestedBy||'—'),esc(r.department||'')],['Request date','تاريخ الطلب',`<bdi>${esc(r.date||'—')}</bdi>`],['Needed by','مطلوب بتاريخ',`<bdi>${esc(r.needBy||'—')}</bdi>`],
      ['Priority','الأولوية',esc(ERPText.text(r.priority||'Normal'))],['Project','المشروع',esc(proj?(proj.code?proj.code+' · ':'')+proj.name:'—')],['Deliver to / site','موقع التسليم',esc(r.site||'—')],
      ['Suggested supplier','المورد المقترح',esc(sup?.name||prqT('Purchasing to choose','تختاره المشتريات'))],
      ['Approval','الاعتماد',r.approvedBy?esc(r.approvedBy):'—',r.approvedOn?`<bdi>${esc(r.approvedOn)}</bdi>`:''],
      ...(st==='rejected'?[['Reason for rejecting','سبب الرفض',esc(r.rejectReason||'—')]]:[]),
      ['Purpose','الغرض',`<span dir="auto">${esc(r.purpose||'—')}</span>`]],
    tabs:editing?[['form','Edit','تعديل',()=>prqPiece('form')]]:[
      ...(converting?[['conv','Raise PO','إصدار أمر شراء',()=>prqPiece('conv')]]:[]),
      ['lines','Requested items','المواد المطلوبة',()=>prqLines(r)],
      ['linked','Linked documents','المستندات المرتبطة',()=>prqLinked(r)],
      ['mail','Correspondence','المراسلات',()=>actCorrespondence('purchaseRequests',r.id,r)]]});
}
if(typeof AV!=='undefined'){AV.prf=prqCfg;AV_OPEN.prf=prqOpen;}
if(typeof VIEWS!=='undefined'){
  VIEWS.prf=function(){
    const s=avState('prf'),u=prqUi();
    if(u.open&&u.edit&&!s.open)s.open=u.edit;
    if(u.open&&!u.edit)return prqWrite()?`<div class="od-head od-crumb"><button type="button" class="ghost" onclick="avGuard(()=>{prqDiscard()})">${esc(prqT('Purchase requests','طلبات الشراء'))}</button><span>/</span><b>${esc(prqT('New request','طلب جديد'))}</b></div>${prqPiece('form')}`:avList('prf',prqCfg);
    if(u.conv&&!s.open)s.open=u.conv;
    const r=s.open&&prqCfg.rows().find(x=>x.id===s.open);
    if(r)return prqOpen(r);
    s.open='';if(u.open&&u.edit){u.open=false;u.edit='';}if(u.conv)u.conv='';
    return avList('prf',prqCfg);
  };
}
