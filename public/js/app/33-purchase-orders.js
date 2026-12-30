/* Purchase Orders per the Developer Handover, Part A2.3 (vendor side, Odoo-style list and form).
   Same data, numbering, approval, printing, Word download and billing as the existing ERP.
   - List: Reference, Order Deadline, Vendor, Buyer, Source Document, Activities, Total, Billing Status
     (Nothing to Bill, Waiting Bills, Fully Billed).
   - Open order: status bar RFQ / RFQ Sent / Purchase Order, buttons to its vendor bills and sales order,
     tabs Products / Other Information, and the log-note panel. Vendor hours come from the vendor's own
     timesheet; customer hours are never copied here. */
let poUi={open:'',tab:'products',q:'',page:0};
const PO_PAGE=80;
const poSupplier=p=>(S.suppliers||[]).find(x=>x.id===p.supplierId)||{};
const poSO=p=>soArr('salesOrders').find(s=>s.id===p.soId)||soArr('salesOrders').find(s=>(p.lines||[]).some(l=>s.lines.some(x=>x.id===l.soLineId)));
const poBuyer=p=>p.buyer||p.preparedBy||p.createdBy||'';

/* ---- Purchase navigation in the same design as Sales: Dashboard, Orders (with counts), Vendor bills (opens
   Accounting), Products, Vendors, Approvals, Reports. The purchase pages have no workflow bar on top. ---- */
const PO_ORDERS=[['prf','Purchase Requests','طلبات الشراء','📝'],['rfq','RFQs','طلبات عروض الأسعار','📨'],['po','Purchase Orders','أوامر الشراء','📦'],['grn','Receipts','الاستلام','📥'],['sts','Supplier Timesheets','ساعات الموردين','⏱'],['tobill','To Bill','جاهز للفوترة','🧾']];
function poCount(v){
  try{
    switch(v){
      case 'prf':return soArr('purchaseRequests').length;
      case 'rfq':return soArr('rfqs').length;
      case 'po':return soArr('purchaseOrders').length;
      case 'grn':return soArr('poReceipts').length;
      case 'sts':return soArr('supplierTimesheets').length;
      case 'tobill':return soArr('purchaseOrders').filter(o=>wfNotCancelled(o)&&o.lines.some(l=>wfReadyPurchase(o,l)>0)).length;
    }
  }catch{}
  return 0;
}
if(typeof APPS!=='undefined'&&APPS.purchase){
  APPS.purchase.items=[['pdash','Dashboard'],['prf','Purchase Requests'],['rfq','RFQs'],['po','Purchase Orders'],['grn','Receipts'],['tobill','To Bill'],['bill','Vendor bills'],['payreq','Payment requests'],['items','Products'],['parties','Vendors'],['apflow','Approvals'],['prep','Reports'],['pflow','Purchase Workflow']];
}
if(typeof navHtmlCore==='function'){
  const poNavBase=navHtmlCore;
  navHtmlCore=function(){
    const app=appOfView(view);
    if(app!=='purchase')return poNavBase();
    ui.app=app;
    const btn=(v,label)=>canView(v)?`<button class="${v===view?'on':''}" onclick="go('${v}','purchase')">${esc(ERPText.text(label))}</button>`:'';
    const items=PO_ORDERS.filter(([v])=>canView(v));
    const on=items.some(([v])=>v===view);
    const panel=items.map(([v,en,ar,icon])=>`<button class="acc-menu-item ${v===view?'acc-current':''}" onclick="go('${v}','purchase')"><span class="acc-item-icon">${icon}</span><span>${esc(soT(en,ar))}</span><em class="so-dd-n">${poCount(v)}</em><span class="acc-item-chevron">›</span></button>`).join('');
    const orders=items.length?`<div class="dd acc-dd so-orders-dd"><button class="ddtop acc-nav-button${on?' on':''}" type="button" aria-haspopup="true" aria-expanded="false"><span>📦 ${esc(soT('Orders','الطلبات'))}</span><svg class="acc-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button><div class="ddpanel acc-menu-panel"><div class="acc-menu-intro"><span class="acc-menu-icon">📦</span><div><b>${esc(soT('Orders','الطلبات'))}</b><small>${esc(soT('Purchase requests, RFQs, purchase orders, receipts, supplier timesheets and billing','طلبات الشراء وطلبات عروض الأسعار وأوامر الشراء والاستلام وساعات الموردين والفوترة'))}</small></div></div><div class="acc-menu-grid"><section class="acc-menu-section">${panel}</section></div></div></div>`:'';
    // Vendor bills open from the purchase order and To Bill (update file, 24 Dec 2026); the menu tab is gone.
    const bills=canView('bill')?`<button onclick="go('bill','accounting')" title="${esc(soT('Opens in Accounting','تُفتح في المحاسبة'))}">${esc(soT('Vendor bills','فواتير الموردين'))} ↗</button>`:'';
    return `<span class="appname">${esc(ERPText.text(APPS.purchase.name))}</span><div class="menu">${btn('pdash','Dashboard')}${orders}${btn('items','Products')}${btn('parties','Vendors')}${btn('apflow','Approvals')}${btn('prep','Reports')}</div>`;
  };
}
if(typeof cyCurrent==='function'){
  const poCyBase=cyCurrent;
  cyCurrent=function(v){const k=poCyBase(v);return k==='purchase'&&v!=='pflow'?null:k;};
}
function poSource(p){
  const so=poSO(p);if(so)return so.no;
  const prf=soArr('purchaseRequests').find(r=>r.id===p.prfId||r.poId===p.id);if(prf)return prf.no;
  const rfq=soArr('rfqs').find(r=>r.id===p.rfqId);return rfq?.no||'';
}
function poReceived(p,l){try{return r2((typeof g1PoLineReceived==='function'?g1PoLineReceived(l.id):0)+(typeof wfSupplierEvidence==='function'?wfSupplierEvidence(p,l):0));}catch{return 0;}}
function poBillingStatus(p){
  if(!wfNotCancelled(p))return ['Cancelled','ملغى','bad'];
  const lines=(p.lines||[]).filter(l=>soNum(l.qty)>0);
  if(lines.length&&lines.every(l=>soNum(l.billedQty)>=soNum(l.qty)-1e-6))return ['Fully Billed','مفوتر بالكامل','ok'];
  if(wfConfirmed(p)&&lines.some(l=>wfReadyPurchase(p,l)>0))return ['Waiting Bills','بانتظار الفواتير','warn'];
  return ['Nothing to Bill','لا شيء للفوترة','grey'];
}
function poStage(p){const s=docStatus(p);return s==='approved'||s==='confirmed'||wfConfirmed(p)?2:s==='review'||s==='sent'?1:0;}
const poListFields=()=>[['no','Reference','المرجع',p=>p.no],['date','Order Date','تاريخ الأمر',p=>p.date],['vendor','Vendor','المورد',p=>poSupplier(p).name],['buyer','Buyer','المشتري',p=>poBuyer(p)],['source','Source document','المستند المصدر',p=>poSource(p)],['ref','Vendor reference','مرجع المورد',p=>p.supplierRef],['status','Status','الحالة',p=>p.status],['total','Total','الإجمالي',p=>fmt(p.total??poSavedAmounts(p).total)]].map(([id,en,ar,get])=>({id,label:soT(en,ar),get,...(id==='status'?{values:true}:{})}));
function poFound(){return lsList('po',poListFields(),soArr('purchaseOrders').slice().reverse(),p=>[p.no,poSupplier(p).name,poSource(p),poBuyer(p),p.supplierRef].join(' '));}
function poRows(){return poFound().found;}
function poSplitBase(base){
  // The existing screen holds the creation, edit, conditions and document cards; they stay available here.
  const full=base();let html=full;const head=pageHead('Purchase orders','po'),at=html.indexOf(head);if(at>=0)html=html.slice(0,at)+html.slice(at+head.length);
  // An editor or creation form replaces the list (owner's screen): show it as it is.
  const marker='<div class="card">'+searchBox(),cut=html.indexOf(marker);if(cut<0)return {editor:full};
  const end=html.indexOf('</table></div>',cut);
  return {top:html.slice(0,cut),bottom:end>0?html.slice(end+'</table></div>'.length):''};
}
function vPurchaseOrdersList(base){
  const {spec,found:rows}=poFound(),grouped=lsActiveGroups(lsState('po').f,spec).length>0,sig=JSON.stringify(lsState('po').f);
  if(poUi.sig!==undefined&&poUi.sig!==sig)poUi.page=0;poUi.sig=sig;
  const pages=grouped?1:Math.max(1,Math.ceil(rows.length/PO_PAGE));poUi.page=Math.max(0,Math.min(poUi.page,pages-1));
  const slice=grouped?rows:rows.slice(poUi.page*PO_PAGE,(poUi.page+1)*PO_PAGE),from=rows.length?poUi.page*PO_PAGE+1:0,to=poUi.page*PO_PAGE+slice.length;
  const parts=poSplitBase(base);if(parts.editor!=null)return parts.editor;
  const {top,bottom}=parts;
  const line=p=>{const b=poBuyer(p),acts=(p.notes||[]).length;return `<tr class="so-row" tabindex="0" data-po="${esc(p.id)}" onclick="poOpen('${esc(p.id)}')" onkeydown="if(event.key==='Enter')poOpen('${esc(p.id)}')">
    <td class="so-chk" onclick="event.stopPropagation()"><input type="checkbox" aria-label="${esc(p.no)}"></td><td><b>${esc(p.no)}</b></td><td>${esc(p.deliveryDate||p.deadline||p.date||'')}</td><td>${esc(poSupplier(p).name||'')}</td>
    <td>${b?`<span class="so-avatar" style="background:#b02a5b">${esc(soInitials(b))}</span> ${esc(b)}`:'<span class="muted">—</span>'}</td><td>${esc(poSource(p)||'—')}</td><td>🕓${acts?` <small>${acts}</small>`:''}</td>
    <td class="n">${fmt(p.total??poSavedAmounts(p).total)} ${soT('SAR','ر.س')}</td><td>${soPill(poBillingStatus(p))}</td></tr>`;};
  const body=(grouped?lsTree('po',spec,rows).map(x=>x.head!==undefined?lsHeadRow('po',x,9):line(x.record)).join(''):slice.map(line).join(''))||`<tr><td colspan="9" class="muted">${esc(soT('No purchase orders yet','لا توجد أوامر شراء بعد'))}</td></tr>`;
  return `<div class="od-head">${erpModuleWrite('purchase')?`<button type="button" onclick="toggleNew('po')">${esc(showing('po')?soT('Close','إغلاق'):soT('New','جديد'))}</button>`:''}
    <h2>${esc(soT('Purchase Orders','أوامر الشراء'))}</h2>
    ${lsBar('po',spec,soArr('purchaseOrders'),typing=>typing?soListRefresh():render(),soT('Search reference, vendor, source document or buyer','ابحث بالمرجع أو المورد أو المستند المصدر أو المشتري'))}
    <span class="od-pager">${from}-${to} / ${rows.length}<button type="button" class="ghost" ${poUi.page<=0?'disabled':''} onclick="poUi.page--;render()" aria-label="${esc(soT('Previous','السابق'))}">‹</button><button type="button" class="ghost" ${poUi.page+1>=pages?'disabled':''} onclick="poUi.page++;render()" aria-label="${esc(soT('Next','التالي'))}">›</button></span></div>
  ${top}
  <div class="card od-card"><table class="od-table" data-po-list><thead><tr><th class="so-chk"></th><th>${esc(soT('Reference','المرجع'))}</th><th>${esc(soT('Order Deadline','موعد الأمر'))}</th><th>${esc(soT('Vendor','المورد'))}</th><th>${esc(soT('Buyer','المشتري'))}</th><th>${esc(soT('Source Document','المستند المصدر'))}</th><th>${esc(soT('Activities','الأنشطة'))}</th><th class="n">${esc(soT('Total','الإجمالي'))}</th><th>${esc(soT('Billing Status','حالة الفوترة'))}</th></tr></thead><tbody>${body}</tbody></table>
  <p class="muted" style="margin:8px 2px 0">${esc(soT('A vendor PO for sub-hired equipment is created from a rental line of a sales order. Total = vendor-verified hours × vendor rate plus vendor mobilisation, with VAT.','أمر شراء المعدات المستأجرة من الباطن يُنشأ من سطر تأجير في أمر بيع. الإجمالي = ساعات المورد المتحقق منها × سعر المورد + تحريك المورد، شاملاً الضريبة.'))}</p></div>
  ${bottom}`;
}
function poOpen(id){draft.wfRelated=null;draft.wfEdit='';draft.poView='';draft.poEdit='';poUi.open=id;poUi.tab='products';render();window.scrollTo?.(0,0);}
function poBack(){poUi.open='';render();}
function poStep(dir){const ids=poRows().map(p=>p.id),i=ids.indexOf(poUi.open);if(i<0)return;poOpen(ids[(i+dir+ids.length)%ids.length]);}
function poLogNote(id){
  const p=soArr('purchaseOrders').find(x=>x.id===id);if(!p)return;
  const box=document.getElementById('poNoteText'),text=String(box?.value||'').trim();
  if(!text)return toast(soT('Write the note first.','اكتب الملاحظة أولاً.'),true);
  const by=window.ERPCloud?.state?.user?.name||window.ERPCloud?.state?.user?.username||'';
  p.notes=[...(p.notes||[]),{at:new Date().toISOString(),by,text:text.slice(0,2000)}];
  if(save()!==false){toast(soT('Note logged','سُجّلت الملاحظة'));render();}
}
function poChatter(p){
  return soChatter(p,{module:'purchase',fn:'poLogNote',box:'poNoteText'});
}
function vPurchaseOrderOpen(p){
  const ids=poRows().map(x=>x.id),pos=ids.indexOf(p.id)+1,sup=poSupplier(p),so=poSO(p),stage=poStage(p);
  const bills=soArr('bills').filter(b=>b.poId===p.id),receipts=soArr('poReceipts').filter(g=>g.poId===p.id),sheets=soArr('supplierTimesheets').filter(t=>t.poId===p.id);
  const w=erpModuleWrite('purchase'),cancellable=erpModuleAction('purchase','cancel')&&wfNotCancelled(p)&&!(p.lines||[]).some(l=>wfUsage('po',p,l)>0);
  const vat=l=>{try{return (CATRATE[l.cat]??0)*100;}catch{return 15;}};
  const saved=poSavedAmounts(p);
  const lines=saved.lines.map(l=>{const it=typeof prodOf==='function'?prodOf(l.itemId):null,amt=l.net;
    return `<tr><td>${it?`<b>[${esc(it.code||'')}]</b> `:''}${esc(l.desc||it?.name||'')}${l.plate?` <span class="so-pill so-grey">${esc(l.plate)}</span>`:''}${typeof eqPoLineCell==='function'?eqPoLineCell(p,l):''}</td><td class="n">${typeof puQtyCell==='function'?puQtyCell(p,l):fmt(l.qty)}</td><td class="n">${fmt(l.billedQty||0)}</td><td class="n" data-to-bill>${fmt(Math.max(0,q4(soNum(l.qty)-soNum(l.billedQty))))}</td><td><bdi data-no-translate>${esc(l.unit||'')}</bdi></td><td class="n">${fmt(l.price)}</td><td><span class="so-pill so-grey">${vat(l).toFixed(0)}%</span></td><td class="n">${fmt(amt)} ${soT('SAR','ر.س')}</td></tr>`;}).join('');
  const {net,vat:savedVat,total}=saved,billedNet=r2(bills.reduce((n,b)=>n+(b.lines||[]).reduce((a,l)=>a+soNum(l.net),0),0));
  const other=`<table class="od-table so-kv">${[['Payment terms','شروط الدفع',typeof commercialPaymentLabel==='function'?commercialPaymentLabel(p.payTerms):(p.payTerms||'—')],['Approval','الاعتماد',docStatus(p)],['Prepared by','أعدّه',p.preparedBy||'—'],['Reviewed by','راجعه',p.reviewedBy||'—'],['Approved by','اعتمده',p.approvedBy||'—'],['Goods & service receipts','استلام البضائع والخدمات',String(receipts.length)],['Supplier timesheets','ساعات عمل المورد',String(sheets.length)],['Conditions','الشروط',p.conditions||'—'],['Note','ملاحظة',p.note||'—']].map(([en,ar,v])=>`<tr><td class="muted">${esc(soT(en,ar))}</td><td>${esc(v)}</td></tr>`).join('')}</table>`;
  // Tabs of the update file (24 Dec 2026); supplier timesheets only on equipment orders.
  const tabs=[['products','Order Lines','بنود الأمر'],['bills','Vendor Bills','فواتير المورد'],...(typeof puIsEquipment==='function'&&puIsEquipment(p)?[['sts','Supplier Timesheets','ساعات المورد']]:[]),['other','Other Info','معلومات أخرى']];
  const actions=[
    `<button type="button" onclick="openEmailDoc('po','${esc(p.id)}')">${esc(soT('Send PO by Email','إرسال أمر الشراء بالبريد'))}</button>`,
    `<button type="button" class="ghost" onclick="printAny('po','${esc(p.id)}')">${esc(soT('Print PO','طباعة أمر الشراء'))}</button>`,
    erpPreviewButton(`printAny('po','${esc(p.id)}',true)`),
    `<button type="button" class="ghost" onclick="downloadPOWord('${esc(p.id)}')">Word (.docx)</button>`,
    (p.lines||[]).some(l=>wfReadyPurchase(p,l)>0)&&w?`<button type="button" class="ghost" data-po-bill onclick="billFrom('${esc(p.id)}')">${esc(soT('Create Vendor Bill','إنشاء فاتورة مورد'))}</button>`:'',
    typeof puConfirmButton==='function'?puConfirmButton(p):'',docStatusButtons('po',p.id,docStatus(p)),typeof puLinkButtons==='function'?puLinkButtons(p):'',
    w&&wfNotCancelled(p)?`<button type="button" class="ghost" onclick="wfEdit('po','${esc(p.id)}')">${esc(soT('Edit order','تعديل الأمر'))}</button>`:'',
    typeof poWordingWritable==='function'&&poWordingWritable(p)?`<button type="button" class="ghost" onclick="pickDoc('poEdit','${esc(p.id)}')">${esc(soT('Edit conditions','تعديل الشروط'))}</button>`:'',
    `<button type="button" class="ghost" onclick="openPOEditor('${esc(p.id)}')">${esc(soT('Open','فتح'))}</button>`,
    cancellable?`<button type="button" class="ghost" onclick="wfTransition('po','${esc(p.id)}','cancelled')">${esc(soT('Cancel','إلغاء'))}</button>`:''].join('');
  const steps=[['RFQ','طلب عرض سعر'],['RFQ Sent','أُرسل طلب العرض'],['Purchase Order','أمر شراء']];
  return `<div class="od-head od-crumb"><button type="button" class="ghost" onclick="poBack()">${esc(soT('Purchase Orders','أوامر الشراء'))}</button><span>/</span><b>${esc(p.no)}</b>
    <span class="od-smart" style="margin:0 auto">${`<button type="button" class="ghost" onclick="poUi.tab='bills';render()"><b>${bills.length}</b> ${esc(soT('Vendor Bills','فواتير المورد'))}</button>`}${so?`<button type="button" class="ghost" onclick="go('so','sales');soOpen('${esc(so.id)}')"><b>1</b> ${esc(soT('Sales Order','أمر البيع'))}</button>`:''}</span>
    <span class="od-pager" style="margin-inline-start:0">${pos} / ${ids.length}<button type="button" class="ghost" onclick="poStep(-1)" aria-label="${esc(soT('Previous','السابق'))}">‹</button><button type="button" class="ghost" onclick="poStep(1)" aria-label="${esc(soT('Next','التالي'))}">›</button></span></div>
  <div class="od-actions"><div class="od-btns">${actions}</div>
    <ol class="od-steps">${steps.map(([en,ar],i)=>`<li class="${i<stage?'done':''} ${i===stage&&wfNotCancelled(p)?'cur':''}">${esc(soT(en,ar))}</li>`).join('')}</ol></div>
  <div class="od-sheet"><div class="card od-form">
    <div class="od-title"><h1>${esc(p.no)}</h1><div>${soPill(poBillingStatus(p))}</div></div>${typeof dfBar==='function'?dfBar('po',p):''}
    ${typeof puLegacyRateAlert==='function'?puLegacyRateAlert(p):''}
    <div class="od-grid">
     <div><label>${esc(soT('Vendor','المورد'))}</label><b>${esc(sup.name||'')}</b><small>${esc([sup.address,sup.vatNo?soT('VAT','الرقم الضريبي')+' '+sup.vatNo:''].filter(Boolean).join(' · '))}</small></div>
     <div><label>${esc(soT('Order Deadline','موعد الأمر'))}</label><b>${esc(p.deliveryDate||p.deadline||p.date||'')}</b></div>
     <div><label>${esc(soT('Vendor Reference','مرجع المورد'))}</label><b>${esc(p.supplierRef||'—')}</b></div>
     <div><label>${esc(soT('Expected Arrival','الوصول المتوقع'))}</label><b>${esc(p.expected||p.deliveryDate||'—')}</b></div>
     <div><label>${esc(soT('Source Document','المستند المصدر'))}</label><b>${so?`<a href="#" onclick="go('so','sales');soOpen('${esc(so.id)}');return false">${esc(so.no)}</a>`:esc(poSource(p)||'—')}</b></div>
     <div><label>${esc(soT('Buyer','المشتري'))}</label><b>${esc(poBuyer(p)||'—')}</b></div>
     <div><label>${esc(soT('Type','النوع'))}</label><b data-po-type>${esc(typeof puIsEquipment==='function'&&puIsEquipment(p)?soT('Equipment','معدات'):soT('Material supply','توريد مواد'))}</b></div>
     <div><label>${esc(soT('Currency','العملة'))}</label><b>SAR</b></div>
    </div>
    <div class="od-tabs" role="tablist">${tabs.map(([k,en,ar])=>`<button type="button" role="tab" aria-selected="${poUi.tab===k}" class="${poUi.tab===k?'on':''}" onclick="poUi.tab='${k}';render()">${esc(soT(en,ar))}</button>`).join('')}</div>
    <div class="od-tab-body" data-po-tab="${poUi.tab}">${poUi.tab==='other'?other:poUi.tab==='bills'&&typeof puBillsTab==='function'?puBillsTab(p):poUi.tab==='sts'&&typeof puStsTab==='function'?puStsTab(p):`<table class="od-table od-lines"><thead><tr><th>${esc(soT('Product','المنتج'))}</th><th class="n">${esc(soT('Quantity','الكمية'))}</th><th class="n">${esc(soT('Billed','المفوتر'))}</th><th class="n">${esc(soT('To bill','المتبقي للفوترة'))}</th><th>${esc(soT('Unit','الوحدة'))}</th><th class="n">${esc(soT('Unit Price','سعر الوحدة'))}</th><th>${esc(soT('Taxes','الضرائب'))}</th><th class="n">${esc(soT('Amount','المبلغ'))}</th></tr></thead><tbody>${lines}</tbody></table>
      <p class="muted" style="margin:10px 2px">${esc(soT("Vendor hours come from the vendor's own timesheet. Customer hours are never copied here.",'ساعات المورد من كشف ساعاته الخاص، ولا تُنسخ ساعات العميل هنا أبداً.'))}</p>
      <div class="od-foot"><div></div><table class="od-tot"><tr><td>${esc(soT('Untaxed Amount','المبلغ قبل الضريبة'))}:</td><td class="n">${fmt(net)} ${soT('SAR','ر.س')}</td></tr><tr><td>${esc(soT('VAT Taxes','ضريبة القيمة المضافة'))}:</td><td class="n">${fmt(savedVat)} ${soT('SAR','ر.س')}</td></tr><tr class="g"><td>${esc(soT('Total','الإجمالي'))}:</td><td class="n">${fmt(total)} ${soT('SAR','ر.س')}</td></tr><tr class="m"><td>${esc(soT('Billed (excl. VAT)','المفوتر (دون الضريبة)'))}:</td><td class="n">${fmt(billedNet)} ${soT('SAR','ر.س')}</td></tr></table></div>`}</div>
  </div>${poChatter(p)}</div>`;
}
if(typeof VIEWS!=='undefined'&&VIEWS.po){
  const poViewBase=VIEWS.po;
  VIEWS.po=function(){
    if(draft.poView||draft.wfRelated||draft.wfEdit||draft.poEdit)poUi.open='';
    const p=poUi.open&&soArr('purchaseOrders').find(x=>x.id===poUi.open);
    if(p)return vPurchaseOrderOpen(p);
    poUi.open='';
    return vPurchaseOrdersList(poViewBase);
  };
}
if(typeof go==='function'){const poGoBase=go;go=function(v,w){if(v!=='po'||view!=='po')poUi.open='';return poGoBase(v,w);};}
