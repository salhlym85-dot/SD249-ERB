'use strict';
/* Requests for supplier quotes (RFQ) and goods receipts in the sales invoice's record window (avList / avSheet).
   RFQs: the list loses its row buttons (Preview, Open); a row opens the request, whose price comparison card (invite
   suppliers, enter prices, print the RFQ per supplier, order at the best price or from one supplier) is the existing
   card, now a tab of the window. Preview and Print are in the action bar.
   Receipts: the list loses its row buttons (Preview, Delete); a row opens the receipt with Preview and Delete
   (administrator, receipt not billed) in the action bar. New opens the existing "Record a receipt" form inside the
   window; the three-way match card stays under the list. */
const rgT=(en,ar)=>ERPText.language==='ar'?ar:en;
const rgCsvSave=(name,head,rows)=>{const q=v=>'"'+String(v).replace(/^(?=\s*[=+@-])/,"'").replace(/"/g,'""')+'"';const csv='\ufeff'+[head,...rows].map(r=>r.map(q).join(',')).join('\r\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);};
const rgPrintList=(title,head,rows)=>{const w=window.open('','_blank');if(!w)return toast(rgT('Allow pop-ups to print','اسمح بالنوافذ المنبثقة للطباعة'),true);
  w.document.write(sumouSheet(`<!doctype html><html dir="${document.documentElement.dir||'ltr'}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:11px Arial;color:#0b2342;margin:20px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #d9e1ea;padding:4px;text-align:start}th{background:#edf3f8}</style></head><body><h2>${esc(S.company?.nameEn||'')} · ${esc(title)}</h2><p>${rows.length}</p><table><thead><tr>${head.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`));
  w.document.close();w.focus();w.print?.();};
const rgSup=id=>(S.suppliers||[]).find(s=>s.id===id)?.name||'';
const rgLinkBtn=(fn,route,doc)=>doc&&canView(route)?`<button type="button" class="reg-link" onclick="${fn}('${route}','${esc(doc.id)}')"><bdi>${esc(doc.no||doc.id)}</bdi></button>`:doc?`<bdi>${esc(doc.no||doc.id)}</bdi>`:'';
function rgOpenDoc(route,id){if(route==='po'){go('po','purchase');poOpen(id);}else if(route==='so'){go('so','sales');soOpen(id);}else if(route==='prf'){go('prf','purchase');avOpen('prf',id);}else if(route==='bill'){go('bill');avOpen('bill',id);}}
const rgLinkedTable=rows=>rows.length?`<table class="od-table"><thead><tr><th>${esc(rgT('Type','النوع'))}</th><th>${esc(rgT('Reference','المرجع'))}</th><th>${esc(rgT('Date','التاريخ'))}</th><th>${esc(rgT('Status','الحالة'))}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`:`<p class="muted">${esc(rgT('No linked documents yet.','لا توجد مستندات مرتبطة بعد.'))}</p>`;
const rgLinkRow=(type,route,x)=>`<tr><td>${esc(type)}</td><td>${rgLinkBtn('rgOpenDoc',route,x)}</td><td><bdi>${esc(x.date||'')}</bdi></td><td>${esc(x.status?ERPText.text(x.status):'')}</td></tr>`;

/* ================= RFQs ================= */
const RFQ_ST={request:['Request','طلب','grey'],sent:['Waiting for prices','بانتظار الأسعار','warn'],partial:['Partially ordered','طُلب جزئياً','warn'],closed:['Ordered','تم الطلب','ok'],cancelled:['Cancelled','ملغى','bad']};
const rfqPos=r=>(r.poIds||[]).map(id=>(S.purchaseOrders||[]).find(p=>p.id===id)).filter(Boolean);
const rfqCfg={
  title:['RFQs & supplier quotes','طلبات عروض الموردين'],empty:['No requests for quotes match.','لا توجد طلبات عروض مطابقة.'],section:'rfqs',
  rows:()=>(S.rfqs||[]).map((r,i)=>({id:r.id,rec:r,i})).reverse(),
  status:r=>RFQ_ST[r.rec.status]||RFQ_ST.request,
  text:r=>[r.rec.no,r.rec.soNo,r.rec.prfNo,r.rec.requestedBy,r.rec.note,...(r.rec.quotes||[]).map(q=>rgSup(q.supplierId)),...rfqPos(r.rec).map(p=>p.no)].join(' '),
  toolbar:()=>(erpModuleWrite('purchase')?`<button type="button" onclick="rfqNew()">${esc(rgT('New','جديد'))}</button>`:'')+`<button type="button" class="ghost" onclick="rfqCsv()">${esc(rgT('Export Excel','تصدير Excel'))}</button><button type="button" class="ghost" onclick="rfqPrintList()">${esc(rgT('Print list','طباعة القائمة'))}</button>`,
  cols:[['No.','الرقم',r=>`<b><bdi>${esc(r.rec.no)}</bdi></b>`],['Date','التاريخ',r=>`<bdi>${esc(r.rec.date||'')}</bdi>`],['Sales order','أمر البيع',r=>`<bdi>${esc(r.rec.soNo||'—')}</bdi>`],
    ['Lines','البنود',r=>String((r.rec.lines||[]).length),'n'],['Suppliers','الموردون',r=>String((r.rec.quotes||[]).length),'n'],['Purchase orders','أوامر الشراء',r=>`<bdi>${esc(rfqPos(r.rec).map(p=>p.no).join(', ')||'—')}</bdi>`]]
};
const RFQ_HEAD=()=>[rgT('No.','الرقم'),rgT('Date','التاريخ'),rgT('Sales order','أمر البيع'),rgT('Lines','البنود'),rgT('Suppliers','الموردون'),rgT('Purchase orders','أوامر الشراء'),rgT('Status','الحالة')];
const rfqLine=r=>[r.rec.no,r.rec.date||'',r.rec.soNo||'',(r.rec.lines||[]).length,(r.rec.quotes||[]).length,rfqPos(r.rec).map(p=>p.no).join(' '),rgT(...rfqCfg.status(r).slice(0,2))];
function rfqCsv(){rgCsvSave('RFQs.csv',RFQ_HEAD(),avRows('rfq').map(rfqLine));}
function rfqPrintList(){rgPrintList(rgT('RFQs & supplier quotes','طلبات عروض الموردين'),RFQ_HEAD(),avRows('rfq').map(rfqLine));}
// The existing new-request form, and the existing price comparison card of one request.
function rfqFormHtml(){const html=vRFQ(),i=html.indexOf('<div class="card"><h3>');if(i<0)return '';const end=html.indexOf('<div class="card">',i+10);return html.slice(i,end).replace(`onclick="ui.newOpen.rfq=false;render()"`,'onclick="rfqDiscard()"');}
function rfqCompareHtml(r){const keep=ui.newOpen.rfq;ui.newOpen.rfq=false;ui.rfq.open=r.id;const html=vRFQ();ui.newOpen.rfq=keep;
  const start=html.indexOf('<div class="card"><h3>'+esc(r.no));if(start<0)return '';const end=html.indexOf('<div class="card">'+searchBox(),start);
  return html.slice(start,end).replace(/<div class="actions"><button type="button" class="ghost" onclick="ui\.rfq\.open='';render\(\)">[\s\S]*?<\/button><\/div>/,'');}
function rfqNew(){avGuard(()=>{avState('rfq').open='';ui.rfq.rows=[{desc:'',unit:'EA',qty:''}];ui.newOpen.rfq=true;render();rfqWatch();});}
function rfqDiscard(){avDirty=null;ui.newOpen.rfq=false;ui.rfq.rows=[{desc:'',unit:'EA',qty:''}];render();}
function rfqWatch(){setTimeout(()=>{const f=document.querySelector('form[onsubmit="return g1SaveRfq(event)"]');if(!f)return;
  const mark=()=>{avDirty={save:()=>{f.requestSubmit();return !document.querySelector('form[onsubmit="return g1SaveRfq(event)"]');},discard:()=>{ui.newOpen.rfq=false;}};};
  f.addEventListener('input',mark,{once:true});f.addEventListener('change',mark,{once:true});},0);}
// A request made from a sales order or saved from the form opens in the window.
if(typeof g1SaveRfq==='function'){const b0=g1SaveRfq;g1SaveRfq=function(){const out=b0.apply(this,arguments);if(!ui.newOpen.rfq&&ui.rfq.open){avDirty=null;avState('rfq').open=ui.rfq.open;render();}return out;};}
if(typeof g1RfqFromSO==='function'){const b1=g1RfqFromSO;g1RfqFromSO=function(){const out=b1.apply(this,arguments);if(view==='rfq'&&ui.rfq.open){avState('rfq').open=ui.rfq.open;render();}return out;};}
function rfqPrint(id){actPost('rfqs',id,'print_requested',{copy:'normal',document:'Request for quotation'});g1RfqPrint(id,null);}
function rfqItems(r){
  return `<table class="od-table od-lines"><thead><tr><th>${esc(rgT('Description','الوصف'))}</th><th>${esc(rgT('Unit','الوحدة'))}</th><th class="n">${esc(rgT('Quantity','الكمية'))}</th></tr></thead><tbody>${(r.lines||[]).map((l,i)=>`<tr><td><span class="muted">${i+1}.</span> ${esc(l.desc||'')}</td><td><bdi data-no-translate>${esc(l.unit||'')}</bdi></td><td class="n">${fmt(l.qty)}</td></tr>`).join('')}</tbody></table>`;
}
/* Cancel a request no purchase order was raised from, or close the rest of a partly ordered one (audit, 24 Dec 2026).
   A reason is required. A purchase request (PRF) sent for these quotes goes back to Approved when the request is
   cancelled, so it can be sent again or ordered directly; when the rest is closed it counts as ordered. */
const rfqLivePos=r=>rfqPos(r).filter(wfNotCancelled);
function rfqClose(id,to){
  const r=(S.rfqs||[]).find(x=>x.id===id);if(!r)return;
  if(!erpModuleWrite('purchase')||r.prfId&&!erpModuleAction('purchase','approve'))return toast(rgT('Purchase approval permission is required for requests linked to a purchase request.','يلزم صلاحية اعتماد المشتريات للطلبات المرتبطة بطلب شراء.'),true);
  if(['closed','cancelled'].includes(r.status))return;
  if(to==='cancelled'&&rfqLivePos(r).length)return toast(rgT('Purchase orders were raised from this request. Close the rest instead, or cancel those orders first.','صدرت أوامر شراء من هذا الطلب. أغلق المتبقي بدلاً من ذلك، أو ألغِ تلك الأوامر أولاً.'),true);
  if(to==='closed'&&!rfqLivePos(r).length)return;
  const reason=prompt(to==='cancelled'?rgT('Reason for cancelling this request','سبب إلغاء الطلب'):rgT('Why are the remaining lines not ordered?','لماذا لن تُطلب البنود المتبقية؟'),'');
  if(reason===null)return;const why=String(reason).trim();if(!why)return toast(rgT('A reason is required.','السبب مطلوب.'),true);
  try{atomicRun(()=>{
    r.status=to;r.closeReason=why;r.closedOn=today();r.closedBy=ERPCloud?.state?.user?.name||ERPCloud?.state?.user?.username||'';
    const req=r.prfId&&(S.purchaseRequests||[]).find(x=>x.id===r.prfId);
    if(req&&req.status==='rfq'&&req.rfqId===r.id){
      if(to==='cancelled'){req.status='approved';delete req.rfqId;delete req.rfqNo;}
      else req.status='ordered';
    }
    auditLog('purchase request',r.no,(to==='cancelled'?'Cancelled: ':'Rest closed: ')+why);
  });save();render();toast(r.no+': '+rgT(...RFQ_ST[to].slice(0,2)));}catch(e){render();toast(e.message,true);}
}
function rfqOpen(rr){
  const r=rr.rec,id=esc(r.id),best=g1RfqBest(r),bestTot=r2((r.lines||[]).reduce((a,l)=>a+(best[l.id]?best[l.id].p*l.qty:0),0));
  const so=(S.salesOrders||[]).find(s=>s.id===r.soId),prf=(S.purchaseRequests||[]).find(x=>x.id===r.prfId);
  const steps=[['Request','طلب'],['Waiting for prices','بانتظار الأسعار'],['Ordered','تم الطلب']];if(r.status==='cancelled')steps.push(['Cancelled','ملغى']);
  return avSheet('rfq',rfqCfg,rr,{title:r.no,steps,current:{request:0,sent:1,partial:1,closed:2,cancelled:3}[r.status]??0,
    actions:[`<button type="button" class="ghost" data-doc-preview data-id="${id}" onclick="g1RfqPrint(this.dataset.id,null,true)">${esc(rgT('Preview','معاينة'))}</button>`,
      avBtn(rgT('Print','طباعة'),`rfqPrint('${id}')`),avBtn(rgT('Linked documents','المستندات المرتبطة'),`avState('rfq').tab='linked';render()`),
      ...(erpModuleWrite('purchase')&&(!r.prfId||erpModuleAction('purchase','approve'))&&!['closed','cancelled'].includes(r.status)?
        (rfqLivePos(r).length?[avBtn(rgT('Close the rest','إغلاق المتبقي'),`rfqClose('${id}','closed')`)]:[avBtn(rgT('Cancel request','إلغاء الطلب'),`rfqClose('${id}','cancelled')`)]):[])],
    fields:[['Request date','تاريخ الطلب',`<bdi>${esc(r.date||'—')}</bdi>`],['Needed by','مطلوب بتاريخ',`<bdi>${esc(r.needBy||'—')}</bdi>`],['Requested by','مقدم الطلب',esc(r.requestedBy||'—')],
      ['Sales order','أمر البيع',so?rgLinkBtn('rgOpenDoc','so',so):'—'],['Purchase request','طلب الشراء',prf?rgLinkBtn('rgOpenDoc','prf',prf):'—'],
      ['Suppliers invited','الموردون المدعوون',String((r.quotes||[]).length)],['Best-price total','إجمالي أفضل الأسعار',fmt(bestTot)+' '+rgT('SAR','ر.س')],['Note','الملاحظة',esc(r.note||'—')],
      ...(r.closeReason?[[r.status==='cancelled'?'Reason cancelled':'Reason closed',r.status==='cancelled'?'سبب الإلغاء':'سبب الإغلاق',esc(r.closeReason),esc([r.closedOn,r.closedBy].filter(Boolean).join(' · '))]]:[])],
    tabs:[['compare','Price comparison','مقارنة الأسعار',()=>rfqCompareHtml(r)],['items','Items requested','المواد المطلوبة',()=>rfqItems(r)],
      ['linked','Linked documents','المستندات المرتبطة',()=>rgLinkedTable([...(prf?[rgLinkRow(rgT('Purchase request','طلب شراء'),'prf',prf)]:[]),...(so?[rgLinkRow(rgT('Sales order','أمر بيع'),'so',so)]:[]),...rfqPos(r).map(p=>rgLinkRow(rgT('Purchase order','أمر شراء'),'po',p))])],
      ['mail','Correspondence','المراسلات',()=>actCorrespondence('rfqs',r.id,r)]]});
}

/* ================= Goods receipts ================= */
const grnPo=g=>(S.purchaseOrders||[]).find(p=>p.id===g.poId);
const grnQty=g=>(g.lines||[]).reduce((a,l)=>a+(Number(l.qty)||0),0);
const grnCfg={
  title:['Receipts against PO','الاستلام مقابل أوامر الشراء'],empty:['No receipts match.','لا توجد استلامات مطابقة.'],section:'poReceipts',
  rows:()=>(S.poReceipts||[]).map((g,i)=>({id:g.id,rec:g,i})).reverse(),
  status:r=>receiptBilled(r.rec)?['Billed','مفوتر','ok']:['Received','مستلم','grey'],
  text:r=>[r.rec.no,r.rec.poNo,rgSup(r.rec.supplierId),r.rec.ref,r.rec.dnNo,r.rec.note].join(' '),
  toolbar:()=>(erpModuleWrite('purchase')?`<button type="button" onclick="grnNew()">${esc(rgT('New','جديد'))}</button>`:'')+`<button type="button" class="ghost" onclick="grnCsv()">${esc(rgT('Export Excel','تصدير Excel'))}</button><button type="button" class="ghost" onclick="grnPrintList()">${esc(rgT('Print list','طباعة القائمة'))}</button>`,
  cols:[['No.','الرقم',r=>`<b><bdi>${esc(r.rec.no)}</bdi></b>`],['Date','التاريخ',r=>`<bdi>${esc(r.rec.date||'')}</bdi>`],['PO','أمر الشراء',r=>`<bdi>${esc(r.rec.poNo||'')}</bdi>`],['Supplier','المورد',r=>esc(rgSup(r.rec.supplierId))],
    ['Supplier ref.','مرجع المورد',r=>`<bdi>${esc(r.rec.ref||'')}</bdi>`],['Delivered to','مكان التسليم',r=>esc(r.rec.direct?rgT('Customer site','موقع العميل'):rgT('Our yard','ساحتنا'))],['Quantity','الكمية',r=>fmt(grnQty(r.rec)),'n']]
};
const GRN_HEAD=()=>[rgT('No.','الرقم'),rgT('Date','التاريخ'),rgT('PO','أمر الشراء'),rgT('Supplier','المورد'),rgT('Supplier ref.','مرجع المورد'),rgT('Delivered to','مكان التسليم'),rgT('Quantity','الكمية'),rgT('Status','الحالة')];
const grnLine=r=>[r.rec.no,r.rec.date||'',r.rec.poNo||'',rgSup(r.rec.supplierId),r.rec.ref||'',r.rec.direct?rgT('Customer site','موقع العميل'):rgT('Our yard','ساحتنا'),grnQty(r.rec),rgT(...grnCfg.status(r).slice(0,2))];
function grnCsv(){rgCsvSave('Receipts.csv',GRN_HEAD(),avRows('grn').map(grnLine));}
function grnPrintList(){rgPrintList(rgT('Receipts against PO','الاستلام مقابل أوامر الشراء'),GRN_HEAD(),avRows('grn').map(grnLine));}
// The existing "Record a receipt" form, and the three-way match card that stays under the list.
function grnPieces(){const html=vGRN(),a=html.indexOf('<div class="card"><h3>'),b=html.indexOf('<div class="card"><h3>',a+10),c=html.lastIndexOf('<div class="card"><h3>');return {form:a>=0&&b>a?html.slice(a,b):'',match:c>b?html.slice(c):''};}
function grnNew(){avGuard(()=>{avState('grn').open='';ui.grn={poId:''};ui.newOpen.grn=true;render();});}
function grnDiscard(){avDirty=null;ui.newOpen.grn=false;ui.grn={poId:''};render();}
if(typeof g1SaveGrn==='function'){const b2=g1SaveGrn;g1SaveGrn=function(){const before=new Set((S.poReceipts||[]).map(x=>x.id));const out=b2.apply(this,arguments);const now=(S.poReceipts||[]).find(x=>!before.has(x.id));if(now){avDirty=null;ui.newOpen.grn=false;avState('grn').open=now.id;render();}return out;};}
function grnOpen(rr){
  const g=rr.rec,id=esc(g.id),po=grnPo(g),billed=receiptBilled(g),so=po&&(S.salesOrders||[]).find(s=>s.id===po.soId);
  const bills=(S.bills||[]).filter(b=>b.poId&&b.poId===g.poId);
  return avSheet('grn',grnCfg,rr,{title:g.no,steps:[['Received','مستلم'],['Billed','مفوتر']],current:billed?1:0,
    actions:[`<button type="button" class="ghost" data-doc-preview data-id="${id}" onclick="previewGoodsReceipt(this.dataset.id)">${esc(rgT('Preview','معاينة'))}</button>`,
      avBtn(rgT('Linked documents','المستندات المرتبطة'),`avState('grn').tab='linked';render()`),
      erpModuleWrite('purchase')&&canDeleteShipment()&&!billed?avBtn(rgT('Delete','حذف'),`g1DeleteGrn('${id}')`):''],
    fields:[['Purchase order','أمر الشراء',po?rgLinkBtn('rgOpenDoc','po',po):esc(g.poNo||'—')],['Supplier','المورد',esc(rgSup(g.supplierId)||'—')],['Receipt date','تاريخ الاستلام',`<bdi>${esc(g.date||'—')}</bdi>`],
      ['Supplier delivery note / waybill','إشعار تسليم المورد / البوليصة',`<bdi>${esc(g.ref||'—')}</bdi>`],['Delivered to','مكان التسليم',esc(g.direct?rgT('Customer site','موقع العميل'):rgT('Our yard','ساحتنا'))],
      ['Our delivery note no.','رقم إشعار التسليم لدينا',`<bdi>${esc(g.dnNo||'—')}</bdi>`],['Note','الملاحظة',esc(g.note||'—')]],
    tabs:[['lines','Received lines','البنود المستلمة',()=>`<table class="od-table od-lines"><thead><tr><th>${esc(rgT('Line','البند'))}</th><th>${esc(rgT('Unit','الوحدة'))}</th><th class="n">${esc(rgT('Ordered','المطلوب'))}</th><th class="n">${esc(rgT('Received in this receipt','المستلم في هذا الاستلام'))}</th></tr></thead><tbody>${(g.lines||[]).map((l,i)=>{const pl=po?.lines.find(x=>x.id===l.poLineId);return `<tr><td><span class="muted">${i+1}.</span> ${esc(pl?.desc||l.desc||'')}</td><td><bdi data-no-translate>${esc(pl?.unit||'')}</bdi></td><td class="n">${pl?fmt(pl.qty):'—'}</td><td class="n">${fmt(l.qty)}</td></tr>`;}).join('')}</tbody></table>
      <div class="od-foot"><div></div><table class="od-tot"><tr class="tot"><td>${esc(rgT('Total received','إجمالي المستلم'))}:</td><td class="n">${fmt(grnQty(g))}</td></tr></table></div>`],
      ['linked','Linked documents','المستندات المرتبطة',()=>rgLinkedTable([...(po?[rgLinkRow(rgT('Purchase order','أمر شراء'),'po',po)]:[]),...(so?[rgLinkRow(rgT('Sales order','أمر بيع'),'so',so)]:[]),...bills.map(b=>rgLinkRow(rgT('Vendor bill','فاتورة مورد'),'bill',b))])],
      ['mail','Correspondence','المراسلات',()=>actCorrespondence('poReceipts',g.id,g)]]});
}

/* ---- wiring ---- */
if(typeof AV!=='undefined'){AV.rfq=rfqCfg;AV_OPEN.rfq=rfqOpen;AV.grn=grnCfg;AV_OPEN.grn=grnOpen;}
if(typeof VIEWS!=='undefined'){
  VIEWS.rfq=function(){
    const s=avState('rfq');
    if(ui.newOpen.rfq)return erpModuleWrite('purchase')?`<div class="od-head od-crumb"><button type="button" class="ghost" onclick="avGuard(()=>{rfqDiscard()})">${esc(rgT('RFQs & supplier quotes','طلبات عروض الموردين'))}</button><span>/</span><b>${esc(rgT('New','جديد'))}</b></div>${rfqFormHtml()}`:avList('rfq',rfqCfg);
    const r=s.open&&rfqCfg.rows().find(x=>x.id===s.open);
    if(r){ui.rfq.open=r.id;return rfqOpen(r);}
    s.open='';ui.rfq.open='';
    return avList('rfq',rfqCfg);
  };
  VIEWS.grn=function(){
    const s=avState('grn');
    // "Record receipt" from a purchase order or the To Bill queue opens the form with that order chosen.
    if(ui.newOpen.grn||ui.grn?.poId){const {form}=grnPieces();return `<div class="od-head od-crumb"><button type="button" class="ghost" onclick="avGuard(()=>{grnDiscard()})">${esc(rgT('Receipts against PO','الاستلام مقابل أوامر الشراء'))}</button><span>/</span><b>${esc(rgT('New','جديد'))}</b></div>${form}<div class="actions"><button type="button" class="ghost" onclick="grnDiscard()">${esc(rgT('Discard','تجاهل'))}</button></div>`;}
    const r=s.open&&grnCfg.rows().find(x=>x.id===s.open);
    if(r)return grnOpen(r);
    s.open='';
    return avList('grn',grnCfg)+grnPieces().match;
  };
}
