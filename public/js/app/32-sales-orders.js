/* Sales module per the Developer Handover, Part A and A2 (Odoo-style list and open order).
   Data, numbering, printing, sending and posting use the existing ERP functions; this file only
   adds the agreed navigation and screens, and the product-on-every-line rule.
   - Sales nav: Dashboard, Orders (Quotations, Sales Orders, Deliveries, Timesheets, To Invoice, Credit Notes),
     Products, Customers, Leads & opportunities, Activities & Follow-ups, Sales Team, Profit by order, Reports.
   - Sales Orders list: Number, Order Date, Customer, Salesperson, Activities, Total, Invoice Status.
   - Open order: status bar, related-document buttons, tabs Order Lines / Rental and billing control /
     Related documents / Margin / Other info, and a message panel with the audit trail. */
const soT=(en,ar)=>ERPText.language==='ar'?ar:en;
// Orders menu (24 Dec 2026): delivery notes, timesheets, returns and invoicing open from inside the sales order.
// Same order as the purchase menu (owner, 26 Dec 2026): Quotation, Sales order, Delivery, Timesheet, To invoice.
const SO_ORDERS=[['qt','Quotations','عروض الأسعار','📝'],['so','Sales Orders','أوامر البيع','📦'],['dnote','Deliveries','التسليم','🚚'],['cts','Timesheets','ساعات العمل','⏱'],['toinv','To Invoice','جاهز للفوترة','🧾'],['cnl','Credit Notes','إشعارات دائنة','↩️']];
let soUi={open:'',tab:'lines',q:'',page:0};
const SO_PAGE=80;
const soArr=k=>Array.isArray(S[k])?S[k]:[];
const soNum=x=>Number(x)||0;
function soCount(v){
  try{
    switch(v){
      case 'qt':return soArr('quotations').length;
      case 'so':return soArr('salesOrders').length;
      case 'cnl':return soArr('creditNotes').length;
      case 'cts':return soArr('customerTimesheets').length;
      case 'dnote':return soArr('deliveryNotes').length;
      case 'toinv':return soArr('salesOrders').filter(soHasOpen).filter(s=>s.lines.some(l=>wfReadySales(s,l)>0)).length;
    }
  }catch{}
  return 0;
}

/* ---- navigation ---- */
if(typeof APPS!=='undefined'&&APPS.sales){
  APPS.sales.items=[['sdash','Dashboard'],['qt','Quotations'],['so','Sales Orders'],['sper','Sales Team'],['cts','Timesheets'],['dnote','Delivery Notes'],['toinv','To Invoice'],['cnl','Credit Notes'],['sact','Activities & Follow-ups'],['cpo','Customer POs'],['items','Products'],['parties','Customers'],['crm','Leads & opportunities'],['soprofit','Profit by order'],['srep','Reports'],['sflow','Sales Workflow'],['apflow','Approvals']];
}
if(typeof navHtmlCore==='function'){
  const soNavBase=navHtmlCore;
  navHtmlCore=function(){
    const app=appOfView(view);
    if(app!=='sales')return soNavBase();
    ui.app=app;
    const btn=(v,label)=>canView(v)?`<button class="${v===view?'on':''}" onclick="go('${v}','sales')">${esc(ERPText.text(label))}</button>`:'';
    const items=SO_ORDERS.filter(([v])=>canView(v));
    const on=items.some(([v])=>v===view);
    const panel=items.map(([v,en,ar,icon])=>`<button class="acc-menu-item ${v===view?'acc-current':''}" onclick="go('${v}','sales')"><span class="acc-item-icon">${icon}</span><span>${esc(soT(en,ar))}</span><em class="so-dd-n">${soCount(v)}</em><span class="acc-item-chevron">›</span></button>`).join('');
    const orders=items.length?`<div class="dd acc-dd so-orders-dd"><button class="ddtop acc-nav-button${on?' on':''}" type="button" aria-haspopup="true" aria-expanded="false"><span>📦 ${esc(soT('Orders','الطلبات'))}</span><svg class="acc-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button><div class="ddpanel acc-menu-panel"><div class="acc-menu-intro"><span class="acc-menu-icon">📦</span><div><b>${esc(soT('Orders','الطلبات'))}</b><small>${esc(soT('Quotations, sales orders, sales team, timesheets, deliveries and invoicing','عروض الأسعار وأوامر البيع وفريق المبيعات وساعات العمل والتسليمات والفوترة'))}</small></div></div><div class="acc-menu-grid"><section class="acc-menu-section">${panel}</section></div></div></div>`:'';
    // Sales menu (27 Dec 2026): activities and follow-ups have their own page in Sales; the number is what is overdue or due today.
    const due=canView('sact')&&typeof saWaiting==='function'?saWaiting().length:0;
    const sact=canView('sact')?`<button class="${view==='sact'?'on':''}" onclick="go('sact','sales')">${esc(soT('Activities & Follow-ups','الأنشطة والمتابعات'))}${due?` <em class="sa-badge" aria-label="${esc(soT('overdue or due today','متأخرة أو مستحقة اليوم'))}">${due}</em>`:''}</button>`:'';
    return `<span class="appname">${esc(ERPText.text(APPS.sales.name))}</span><div class="menu">${btn('sdash','Dashboard')}${orders}${btn('items','Products & Services')}${btn('parties','Customers')}${btn('crm','Leads & Opportunities')}${sact}${btn('sper','Sales Team')}${btn('soprofit','Profit by Order & Project')}${btn('srep','Sales Reports')}</div>`;
  };
}
// The package's sales screens have no workflow bar on top.
if(typeof cyCurrent==='function'){
  const soCyBase=cyCurrent;
  cyCurrent=function(v){const k=soCyBase(v);return k==='sales'&&v!=='sflow'?null:k;};
}

/* ---- helpers ---- */
const soQuote=s=>soArr('quotations').find(q=>q.id===(s.quotationId||s.qtId));
const soCpo=s=>soArr('customerPos').find(c=>c.id===s.cpoId);
// The sales person chosen on the order comes first (24 Dec 2026); the quotation contact is the fallback.
const soPerson=s=>s.salesPerson||soQuote(s)?.contact?.name||'';
const soInitials=n=>String(n||'?').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'?';
function soCategory(s){
  const lines=(s.lines||[]).filter(l=>!wfAux(l));
  const rental=lines.some(l=>wfService(s,l)),trading=lines.some(l=>!wfService(s,l));
  return rental&&trading?['Mixed','مختلط']:rental?['Equipment Rental','تأجير معدات']:['Material Supply (Trading)','توريد مواد (تجارة)'];
}
function soInvoiceStatus(s){
  if(!wfNotCancelled(s))return ['Cancelled','ملغى','bad'];
  if(!wfConfirmed(s))return ['Nothing to Invoice','لا شيء للفوترة','grey'];
  const st=soStatus(s);
  if(st==='fully invoiced')return ['Fully Invoiced','مفوتر بالكامل','ok'];
  if(s.lines.some(l=>wfReadySales(s,l)>0))return ['To Invoice','للفوترة','warn'];
  if(st==='partly invoiced')return ['Billed to date','مفوتر حتى تاريخه','ok'];
  return ['Nothing to Invoice','لا شيء للفوترة','grey'];
}
const soPill=([en,ar,kind])=>`<span class="so-pill so-${kind}">● ${esc(soT(en,ar))}</span>`;
const soNet=s=>r2((s.lines||[]).reduce((n,l)=>n+soNum(l.qty)*soNum(l.price),0));
function soDelivered(s,l){
  const dn=soArr('deliveryNotes').filter(n=>n.soId===s.id&&['delivered','pod'].includes(n.status)).flatMap(n=>n.rows||[]).filter(r=>r.soLineId===l.id).reduce((a,r)=>a+soNum(r.qty),0);
  const ts=soArr('customerTimesheets').filter(t=>t.soId===s.id&&t.status==='approved').flatMap(t=>t.rows||[]).filter(r=>r.soLineId===l.id).reduce((a,r)=>a+soNum(r.qty),0);
  return r2(dn+ts);
}
function soRelated(s){
  const invoices=soArr('invoices').filter(i=>i.soId===s.id);
  const invIds=new Set(invoices.map(i=>i.id));
  const pos=soArr('purchaseOrders').filter(p=>p.soId===s.id||(p.lines||[]).some(l=>s.lines.some(x=>x.id===l.soLineId)));
  const poIds=new Set(pos.map(p=>p.id));
  const bills=soArr('bills').filter(b=>poIds.has(b.poId));
  const billIds=new Set(bills.map(b=>b.id));
  const payments=soArr('payments').filter(p=>[...(p.allocations||[]),...(p.links||[])].some(a=>(p.kind==='in'?invIds:billIds).has(a.docId)));
  const jeIds=new Set([...invoices,...bills,...payments].flatMap(d=>[d.jeId,d.cogsJeId]).filter(Boolean));
  const q=soQuote(s),c=soCpo(s);
  return {cpo:c?[c]:[],quote:q?[q]:[],dn:soArr('deliveryNotes').filter(n=>n.soId===s.id),cts:soArr('customerTimesheets').filter(t=>t.soId===s.id),po:pos,bills,invoices,payments,journal:soArr('journal').filter(j=>jeIds.has(j.id))};
}

/* ---- list ---- */
const soListFields=()=>[['no','Number','الرقم',s=>s.no],['date','Order Date','تاريخ الأمر',s=>s.date],['cust','Customer','العميل',s=>custName(s.customerId)],['cpo','Customer PO','أمر شراء العميل',s=>s.cpoNo],['person','Salesperson','المندوب',s=>soPerson(s)],['project','Project','المشروع',s=>(S.projects||[]).find(p=>p.id===s.projectId)?.name],['status','Status','الحالة',s=>s.status],['total','Total','الإجمالي',s=>fmt(s.total)]].map(([id,en,ar,get])=>({id,label:soT(en,ar),get,...(id==='status'?{values:true}:{})}));
function soFound(){return lsList('so',soListFields(),soArr('salesOrders').slice().reverse(),s=>[s.no,custName(s.customerId),s.cpoNo,soPerson(s)].join(' '));}
function soRows(){return soFound().found;}
function vSalesOrdersList(base){
  const {spec,found:rows}=soFound(),grouped=lsActiveGroups(lsState('so').f,spec).length>0,sig=JSON.stringify(lsState('so').f);
  if(soUi.sig!==undefined&&soUi.sig!==sig)soUi.page=0;soUi.sig=sig;
  const pages=grouped?1:Math.max(1,Math.ceil(rows.length/SO_PAGE));soUi.page=Math.max(0,Math.min(soUi.page,pages-1));
  const slice=grouped?rows:rows.slice(soUi.page*SO_PAGE,(soUi.page+1)*SO_PAGE);
  const from=rows.length?soUi.page*SO_PAGE+1:0,to=soUi.page*SO_PAGE+slice.length;
  let form=(draft.wfEdit||ui.wfDirect?wfOrderForm('so',soArr('salesOrders').find(x=>x.id===draft.wfEdit)):'')+(typeof g1SoPOCard==='function'?g1SoPOCard():'')+(typeof wfRelatedCard==='function'?wfRelatedCard():'');
  if(showing('so')&&!draft.wfEdit&&!ui.wfDirect)form=base();
  if(form)return `<div class="od-head"><button onclick="ui.newOpen.so=false;ui.wfDirect=false;ui.g1po=null;draft.wfEdit='';draft.wfRelated=null;render()">← ${soT('Sales Orders','أوامر البيع')}</button>${showing('so')&&!ui.wfDirect&&!draft.wfEdit&&g1Cfg().allowDirectSO&&erpModuleWrite('sales')?'<button class="ghost" onclick="wfDirectSO()">'+ERPText.text('New direct sales order')+'</button>':''}</div>${form}`;
  const line=s=>{
    const person=soPerson(s),acts=typeof saCount==='function'?saCount('soId',s.id):0;
    return `<tr class="so-row" tabindex="0" data-so="${esc(s.id)}" onclick="soOpen('${esc(s.id)}')" onkeydown="if(event.key==='Enter')soOpen('${esc(s.id)}')">
      <td class="so-chk" onclick="event.stopPropagation()"><input type="checkbox" aria-label="${esc(s.no)}"></td><td><b>${esc(s.no)}</b></td><td>${esc(s.date||'')}</td><td>${esc(custName(s.customerId))}</td><td>${esc((typeof soProjectLabel==='function'?soProjectLabel(s):'')||'—')}</td>
      <td>${person?`<span class="so-avatar">${esc(soInitials(person))}</span> ${esc(person)}`:'<span class="muted">—</span>'}</td>
      <td title="${esc(soT('Open activities','الأنشطة المفتوحة'))}">🕓${acts?` <small>${acts}</small>`:''}</td><td class="n">${fmt(s.total)} ${soT('SAR','ر.س')}</td><td>${soPill(soInvoiceStatus(s))}</td></tr>`;
  };
  const body=(grouped?lsTree('so',spec,rows).map(x=>x.head!==undefined?lsHeadRow('so',x,9):line(x.record)).join(''):slice.map(line).join(''))||`<tr><td colspan="9" class="muted">${esc(soT('No sales orders yet','لا توجد أوامر بيع بعد'))}</td></tr>`;
  return `<div class="od-head">
    ${erpModuleWrite('sales')?`<button type="button" data-so-new onclick="ui.wfDirect=!ui.wfDirect;draft.wfEdit='';ui.newOpen.so=false;render()">${esc(ui.wfDirect?soT('Close','إغلاق'):soT('New','جديد'))}</button>`:''}
    <h2>${esc(soT('Sales Orders','أوامر البيع'))}</h2>
    ${lsBar('so',spec,soArr('salesOrders'),typing=>typing?soListRefresh():render(),soT('Search number, customer, customer PO or salesperson','ابحث بالرقم أو العميل أو أمر شراء العميل أو المندوب'))}
    <span class="od-pager">${from}-${to} / ${rows.length}<button type="button" class="ghost" ${soUi.page<=0?'disabled':''} onclick="soUi.page--;render()" aria-label="${esc(soT('Previous','السابق'))}">‹</button><button type="button" class="ghost" ${soUi.page+1>=pages?'disabled':''} onclick="soUi.page++;render()" aria-label="${esc(soT('Next','التالي'))}">›</button></span></div>
  ${form}
  <div class="card od-card"><table class="od-table" data-so-list><thead><tr><th class="so-chk"></th><th>${esc(soT('Number','الرقم'))}</th><th>${esc(soT('Order Date','تاريخ الأمر'))}</th><th>${esc(soT('Customer','العميل'))}</th><th>${esc(soT('Project','المشروع'))}</th><th>${esc(soT('Salesperson','المندوب'))}</th><th>${esc(soT('Activities','الأنشطة'))}</th><th class="n">${esc(soT('Total','الإجمالي'))}</th><th>${esc(soT('Invoice Status','حالة الفوترة'))}</th></tr></thead><tbody>${body}</tbody></table>
  <p class="muted" style="margin:8px 2px 0">${esc(soT('Total = ordered materials plus approved rental hours plus mobilisation, with VAT.','الإجمالي = المواد المطلوبة + ساعات التأجير المعتمدة + التحريك، شاملاً الضريبة.'))}</p></div>`;
}
let soRefreshTimer=null;
function soListRefresh(){clearTimeout(soRefreshTimer);soRefreshTimer=setTimeout(()=>{const box=document.querySelector('.od-search input');const pos=box?.selectionStart;render();const again=document.querySelector('.od-search input');if(again){again.focus();try{again.setSelectionRange(pos,pos);}catch{}}},150);}
function soOpen(id){draft.wfRelated=null;draft.wfEdit='';ui.wfDirect=false;ui.g1po=null;soUi.open=id;soUi.tab='lines';render();window.scrollTo?.(0,0);}
function soBack(){soUi.open='';render();}
function soStep(dir){const ids=soRows().map(s=>s.id),i=ids.indexOf(soUi.open);if(i<0)return;const n=ids[(i+dir+ids.length)%ids.length];soOpen(n);}

/* ---- open order ---- */
function soLogNote(id){
  const s=soArr('salesOrders').find(x=>x.id===id);if(!s)return;
  const box=document.getElementById('soNoteText'),text=String(box?.value||'').trim();
  if(!text)return toast(soT('Write the note first.','اكتب الملاحظة أولاً.'),true);
  const by=window.ERPCloud?.state?.user?.name||window.ERPCloud?.state?.user?.username||'';
  s.notes=[...(s.notes||[]),{at:new Date().toISOString(),by,text:text.slice(0,2000)}];
  if(save()!==false){toast(soT('Note logged','سُجّلت الملاحظة'));render();}
}
function soChatter(s,o={module:'sales',fn:'soLogNote',box:'soNoteText'}){
  const audit=soArr('audit').filter(a=>a&&(a.ref===s.no||a.ref===s.id)).map(a=>({at:a.at,by:a.by||'',text:typeof soChangeText==='function'&&soChangeText(a)||[ERPText.text(a.action||''),a.detail||''].filter(Boolean).join(' · ')}));
  const notes=(s.notes||[]).map(n=>({...n,note:true}));
  const items=[...audit,...notes].sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  return `<aside class="od-chatter"><div class="od-chatter-tabs"><span class="on">${esc(soT('Log note','تسجيل ملاحظة'))}</span><span>${esc(soT('Activity','النشاط'))}</span></div>
    ${erpModuleWrite(o.module)?`<textarea id="${o.box}" rows="2" placeholder="${esc(soT('Log an internal note…','سجّل ملاحظة داخلية…'))}"></textarea><button type="button" onclick="${o.fn}('${esc(s.id)}')">${esc(soT('Log','تسجيل'))}</button>`:''}
    <ol class="od-log">${items.map(x=>`<li><span class="so-avatar">${esc(soInitials(x.by))}</span><div><b>${esc(x.by||'—')}</b> <small>${esc(String(x.at||'').replace('T',' ').slice(0,16))}</small><div>${x.note?'📝 ':''}${esc(x.text)}</div></div></li>`).join('')||`<li class="muted">${esc(soT('No activity yet','لا يوجد نشاط بعد'))}</li>`}</ol></aside>`;
}
function soLinesTab(s){
  const vat=l=>{try{return (CATRATE[l.cat]??0)*100;}catch{return 15;}};
  const rows=(s.lines||[]).map(l=>{
    const aux=wfAux(l),it=prodOf?.(l.itemId),unit=(S.fleet||[]).find(u=>u.id===it?.unitId||u.code===it?.code);
    const amt=r2(soNum(l.qty)*soNum(l.price)),mob=aux&&/MOB/i.test(l.desc||'')?amt:0;
    return `<tr><td>${it?`<b>[${esc(it.code||'')}]</b> `:''}${esc(l.desc||it?.name||'')}${unit?.plate?`<small>${esc(soT('Plate','اللوحة'))} ${esc(unit.plate)}</small>`:''}${!l.itemId&&!aux?`<small class="so-warn">${esc(soT('No product on this line','لا يوجد منتج في هذا السطر'))}</small>`:''}${!aux&&wfService(s,l)&&typeof eqSoLineCell==='function'?eqSoLineCell(s,l):''}${typeof ofMobField==='function'?ofMobField(s,l):''}${typeof puSalesChoice==='function'&&!aux?puSalesChoice(s,l):''}</td>
      <td class="n">${typeof ofQtyField==='function'?ofQtyField(s,l):fmt(l.qty)}</td><td class="n">${fmt(l.invoicedQty||0)}</td><td class="n" data-to-invoice>${fmt(Math.max(0,soNum(l.qty)-soNum(l.invoicedQty)))}</td><td><bdi data-no-translate>${esc(l.unit||'')}</bdi></td><td class="n">${fmt(l.price)}</td><td class="n">${mob?fmt(mob):'0.00'}</td><td class="n">0.00</td><td>${vat(l).toFixed(0)}%</td><td class="n">${fmt(amt)}</td></tr>`;
  }).join('');
  const net=soNet(s),total=soNum(s.total),tax=r2(total-net);
  return `<table class="od-table od-lines"><thead><tr><th>${esc(soT('Product','المنتج'))}</th><th class="n">${esc(soT('Quantity','الكمية'))}</th><th class="n">${esc(soT('Invoiced','المفوتر'))}</th><th class="n">${esc(soT('To invoice','للفوترة'))}</th><th>${esc(soT('Unit','الوحدة'))}</th><th class="n">${esc(soT('Unit Price','سعر الوحدة'))}</th><th class="n">${esc(soT('Mobilization','التحريك'))}</th><th class="n">${esc(soT('Demobilization','الإرجاع'))}</th><th>${esc(soT('Taxes','الضرائب'))}</th><th class="n">${esc(soT('Amount','المبلغ'))}</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="od-foot"><div class="muted">${esc(soT('Quantity is the total so far: raise it to invoice the next month. To invoice = Quantity − Invoiced. Customer-approved timesheet hours are added to the quantity.','الكمية هي الإجمالي حتى الآن: ارفعها لفوترة الشهر التالي. للفوترة = الكمية − المفوتر. ساعات التايم شيت المعتمدة من العميل تُضاف إلى الكمية.'))}</div>
    <table class="od-tot"><tr><td>${esc(soT('Untaxed Amount','المبلغ قبل الضريبة'))}:</td><td class="n">${fmt(net)} ${soT('SAR','ر.س')}</td></tr><tr><td>${esc(soT('VAT Taxes','ضريبة القيمة المضافة'))}:</td><td class="n">${fmt(tax)} ${soT('SAR','ر.س')}</td></tr><tr class="g"><td>${esc(soT('Total','الإجمالي'))}:</td><td class="n">${fmt(total)} ${soT('SAR','ر.س')}</td></tr></table></div>`;
}
/* Rental and billing control: actual customer-approved hours per month (MBR-016 to MBR-023). */
function soMonths(s){
  const months=new Map(),key=d=>String(d||'').slice(0,7);
  const invoiced=new Map();
  for(const i of soArr('invoices').filter(i=>i.soId===s.id&&!i.creditedBy))for(const f of i.fulfillment||[])if(f.kind==='cts')invoiced.set(f.id+'|'+f.lineId,(invoiced.get(f.id+'|'+f.lineId)||0)+soNum(f.qty));
  for(const t of soArr('customerTimesheets').filter(t=>t.soId===s.id)){
    for(const r of t.rows||[]){
      const line=s.lines.find(l=>l.id===r.soLineId);if(!line||!wfService(s,line))continue;
      const m=key(r.day||t.startDate),k=m+'|'+line.id,o=months.get(k)||{lineId:line.id,equipment:line.desc,month:m,approved:0,pending:0,invoiced:0,amount:0,rate:soNum(line.price),docs:new Set()};
      if(t.status==='approved')o.approved+=soNum(r.qty);else if(['draft','review'].includes(t.status))o.pending+=soNum(r.qty);
      o.docs.add(t.no||t.id);months.set(k,o);
    }
    for(const l of s.lines){const v=invoiced.get(t.id+'|'+l.id);if(v){let left=v;for(const row of t.rows.filter(x=>x.soLineId===l.id).sort((a,b)=>a.day.localeCompare(b.day))){
        const o=months.get(key(row.day||t.startDate)+'|'+l.id),qty=Math.min(left,soNum(row.qty));if(o)o.invoiced+=qty;left-=qty;
      }}}
  }
  const sums=new Map();
  return [...months.values()].sort((a,b)=>a.month.localeCompare(b.month)).map(o=>{const cum=(sums.get(o.lineId)||0)+o.approved;sums.set(o.lineId,cum);const now=Math.max(0,r2(o.approved-o.invoiced));return {...o,cum:r2(cum),toInvoice:now,amount:r2(now*o.rate)};});
}
function soVendorMonths(s){
  const out=new Map();
  const pos=soArr('purchaseOrders').filter(p=>(p.lines||[]).some(l=>s.lines.some(x=>x.id===l.soLineId)));
  for(const p of pos)for(const t of soArr('supplierTimesheets').filter(t=>t.poId===p.id&&t.status==='approved')){
    for(const a of t.poAllocations||[]){const pl=(p.lines||[]).find(l=>l.id===a.poLineId);if(!pl||!pl.soLineId)continue;
      const m=String(t.endDate||t.startDate||'').slice(0,7)+'|'+pl.soLineId,o=out.get(m)||{hours:0,amount:0};o.hours+=soNum(a.qty);o.amount+=soNum(a.qty)*soNum(pl.price);out.set(m,o);}
  }
  return out;
}
function soRentalTab(s){
  const rental=(s.lines||[]).filter(l=>wfService(s,l));
  if(!rental.length)return `<p class="muted">${esc(soT('This order has no equipment rental lines.','لا يحتوي هذا الأمر على أسطر تأجير معدات.'))}</p>`;
  const c=soCpo(s),months=soMonths(s),vendor=soVendorMonths(s);
  const panels=rental.map(l=>`<div class="so-plate"><div><small>${esc(soT('Equipment','المعدة'))}</small><b>${esc(l.desc||'')}</b></div><div><small>${esc(soT('Rate basis','أساس السعر'))}</small><b>${esc(soT('Actual approved hours','الساعات الفعلية المعتمدة'))}</b></div><div><small>${esc(soT('Customer rate','سعر العميل'))}</small><b>${fmt(l.price)} / ${esc(l.unit||'h')}</b></div><div><small>${esc(soT('Rental start','بداية التأجير'))}</small><b>${esc(s.plannedFrom||c?.validFrom||'—')}</b></div><div><small>${esc(soT('Contract end','نهاية العقد'))}</small><b>${esc(c?.validTo||'—')}</b></div><div><small>${esc(soT('Minimum hours','الحد الأدنى للساعات'))}</small><b>${esc(soT('Not applicable','لا ينطبق'))}</b></div></div>`).join('');
  const unbilled=months.reduce((a,m)=>a+m.amount,0);
  const rows=months.map(m=>{const v=vendor.get(m.month+"|"+m.lineId);return `<tr><td>${esc(m.month)}<br><small>${esc(m.equipment)}</small></td><td class="n">${fmt(m.approved)}</td><td class="n">${fmt(m.pending)}</td><td class="n">${fmt(m.invoiced)}</td><td class="n"><b>${fmt(m.toInvoice)}</b></td><td class="n">${fmt(m.rate)}</td><td class="n"><b>${fmt(m.amount)}</b></td><td class="n muted">${fmt(m.cum)}</td><td class="n">${v?fmt(v.hours)+"<br>"+fmt(v.amount)+" SAR":'—'}</td><td class="n">${v?fmt(r2(m.approved-v.hours)):'—'}</td></tr>`;}).join('')||`<tr><td colspan="10" class="muted">${esc(soT('No customer timesheets for this order yet.','لا توجد ساعات عمل للعميل لهذا الأمر بعد.'))}</td></tr>`;
  return `${panels}
  <div class="so-billbox"><div><small>${esc(soT('Approved hours not yet invoiced (before VAT)','ساعات معتمدة لم تُفوتر بعد (قبل الضريبة)'))}</small><b>${fmt(unbilled)} ${soT('SAR','ر.س')}</b></div>
   ${unbilled>0.005&&erpModuleWrite('sales')?`<button type="button" onclick="invoiceFrom('${esc(s.id)}')">${esc(soT('Create invoice in Accounting','إنشاء فاتورة في المحاسبة'))}</button>`:''}</div>
  <h4>${esc(soT('Monthly rental billing control','التحكم الشهري بفوترة التأجير'))}</h4>
  <table class="od-table"><thead><tr><th>${esc(soT('Billing month','شهر الفوترة'))}</th><th class="n">${esc(soT('Approved hours','الساعات المعتمدة'))}</th><th class="n">${esc(soT('Awaiting approval','بانتظار الاعتماد'))}</th><th class="n">${esc(soT('Invoiced hours','الساعات المفوترة'))}</th><th class="n">${esc(soT('To invoice now','للفوترة الآن'))}</th><th class="n">${esc(soT('Hourly rate','سعر الساعة'))}</th><th class="n">${esc(soT('Amount (before VAT)','المبلغ (قبل الضريبة)'))}</th><th class="n">${esc(soT('Cumulative (monitoring only)','التراكمي (للمتابعة فقط)'))}</th><th class="n">${esc(soT('Vendor hours','ساعات المورد'))}</th><th class="n">${esc(soT('Customer − vendor','العميل − المورد'))}</th></tr></thead><tbody>${rows}</tbody></table>
  <ul class="so-rules">${[['Only the month’s customer-approved hours are billed; unapproved hours never are.','تُفوتر الساعات المعتمدة من العميل للشهر فقط، ولا تُفوتر غير المعتمدة أبداً.'],['No minimum guaranteed hours and no minimum monthly charge.','لا حد أدنى مضمون للساعات ولا حد أدنى للفاتورة الشهرية.'],['Hours already invoiced are never billed again; cumulative hours are for monitoring only.','الساعات المفوترة لا تُفوتر مرة أخرى، والتراكمي للمتابعة فقط.'],['Vendor hours come from the vendor’s own approved timesheet; differences are reported only.','ساعات المورد من كشف ساعاته المعتمد، والفروقات للعرض فقط.']].map(([en,ar])=>`<li>${esc(soT(en,ar))}</li>`).join('')}</ul>`;
}
function soRelatedTab(s,rel){
  const stPill=v=>v?`<span class="pill">${esc(v)}</span>`:'';
  const sec=(key,en,ar,list,cols,open)=>`<section class="so-rel" id="so-rel-${key}"><h4>${esc(soT(en,ar))} <span class="so-n">${list.length}</span></h4>${list.length?`<table class="od-table"><tbody>${list.map(d=>`<tr>${cols(d).map(x=>`<td>${x}</td>`).join('')}<td>${['inv','bill','po','je','pay','payments','bills'].includes(key)?regLink(({bills:'bill',payments:d.kind==='in'?'payin':'payout',pay:d.kind==='in'?'payin':'payout'})[key]||key,d):open?`<button type="button" class="ghost" onclick="${open(d)}">${esc(soT('Open','فتح'))}</button>`:''}</td></tr>`).join('')}</tbody></table>`:`<p class="muted">—</p>`}</section>`;
  return sec('cpo','Customer PO','أمر شراء العميل',rel.cpo,d=>[esc(d.custPoNo||d.no||''),esc(d.date||''),stPill(d.status)],()=>"go('cpo','sales')")
   +sec('quote','Quotation (reference only)','عرض السعر (للمرجع فقط)',rel.quote,d=>[esc(d.no||''),esc(d.date||''),fmt(d.total)],()=>"go('qt','sales')")
   +sec('dn','Delivery / mobilisation notes','إشعارات التسليم والتحريك',rel.dn,d=>[esc(d.no||''),esc(d.date||''),stPill(d.status)],()=>"go('dnote','sales')")
   +sec('cts','Timesheets','ساعات العمل',rel.cts,d=>[esc(d.no||''),esc((d.startDate||'')+' → '+(d.endDate||'')),stPill(d.status)],()=>"go('cts','sales')")
   +sec('po','Vendor POs','أوامر شراء الموردين',rel.po,d=>[esc(d.no||''),esc(d.date||''),fmt(d.total),stPill(d.status)],()=>"go('po','purchase')")
   +sec('bills','Vendor bills','فواتير الموردين',rel.bills,d=>[esc(d.no||''),esc(d.date||''),fmt(d.total)],()=>"go('bill','accounting')")
   +sec('inv','Customer invoices','فواتير العملاء',rel.invoices,d=>[esc(d.no||''),esc(d.date||''),fmt(d.total)],d=>`invOpen='${esc(d.id)}';go('inv','accounting')`)
   +sec('pay','Payments','المدفوعات',rel.payments,d=>[esc(d.no||''),esc(d.date||''),fmt(d.amount)],()=>"go('payin','accounting')")
   +sec('je','Journal entries','القيود',rel.journal,d=>[esc(d.id||''),esc(d.date||''),esc(d.memo||'')],d=>`jeOpen='${esc(d.id)}';go('je','accounting')`);
}
function soMarginTab(s,rel){
  const rows=(s.lines||[]).map(l=>{
    const sale=r2(soNum(l.qty)*soNum(l.price));
    const cost=r2(rel.po.flatMap(p=>(p.lines||[]).filter(x=>x.soLineId===l.id)).reduce((a,x)=>a+soNum(x.qty)*soNum(x.price),0));
    const m=r2(sale-cost);
    return `<tr><td>${esc(l.desc||'')}</td><td class="n">${fmt(sale)}</td><td class="n">${cost?fmt(cost):`<span class="muted">${esc(soT('Pending vendor cost','بانتظار تكلفة المورد'))}</span>`}</td><td class="n">${fmt(m)}</td><td class="n">${sale?(m/sale*100).toFixed(1):'0.0'}%</td></tr>`;
  }).join('');
  const invoicedNet=r2(rel.invoices.reduce((a,i)=>a+soNum(i.net??(i.total-(i.vat||0)))-CreditNotePolicy.totals(S,i).net,0)),billedNet=r2(rel.bills.reduce((a,b)=>a+(b.lines||[]).reduce((n,l)=>n+soNum(l.net),0),0));
  return `<table class="od-table"><thead><tr><th>${esc(soT('Line','السطر'))}</th><th class="n">${esc(soT('Sales (net)','المبيعات (صافي)'))}</th><th class="n">${esc(soT('Vendor cost (net)','تكلفة المورد (صافي)'))}</th><th class="n">${esc(soT('Margin','الهامش'))}</th><th class="n">%</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="so-billbox"><div><small>${esc(soT('Margin billed to date (invoiced − vendor bills, before VAT)','الهامش المفوتر حتى تاريخه (الفواتير − فواتير الموردين، قبل الضريبة)'))}</small><b>${fmt(r2(invoicedNet-billedNet))} ${soT('SAR','ر.س')}</b></div></div>`;
}
function soOtherTab(s){
  const c=soCpo(s),q=soQuote(s),cu=custById(s.customerId)||{};
  const row=(en,ar,v)=>`<tr><td class="muted">${esc(soT(en,ar))}</td><td>${v}</td></tr>`;
  return `<table class="od-table so-kv">${row('Category','الفئة',esc(soT(...soCategory(s))))}${row('Division','القطاع',esc(typeof ERPDivision!=='undefined'?ERPDivision.label(s.division,ERPText.language):(s.division||'—')))}${row('Customer PO','أمر شراء العميل',esc([c?.custPoNo||s.cpoNo,c?.date].filter(Boolean).join(' · ')||'—'))}${row('Quotation (reference only)','عرض السعر (للمرجع فقط)',esc(q?.no||'—'))}${row('Payment terms','شروط الدفع',esc(cu.terms?cu.terms+' '+soT('days','يوماً'):'—'))}${row('Salesperson','المندوب',esc(soPerson(s)||'—'))}${row('Execution from','بداية التنفيذ',esc(s.plannedFrom||c?.validFrom||'—'))}${row('Note','ملاحظة',esc(s.note||'—'))}</table>`;
}
const safeDn=s=>{try{return typeof dnAvailableLines==='function'&&dnAvailableLines(s).length>0;}catch{return false;}};
function vSalesOrderOpen(s){
  const rel=soRelated(s),ids=soRows().map(x=>x.id),pos=ids.indexOf(s.id)+1,cu=custById(s.customerId)||{},c=soCpo(s),q=soQuote(s);
  const confirmed=wfConfirmed(s),status=soInvoiceStatus(s);
  // Update file (24 Dec 2026): no quotation or customer PO step; the customer PO is entered on the invoice.
  const steps=[['Draft','مسودة',true],['Sales Order','أمر البيع',confirmed]];
  // Sales documents only (owner, 26 Dec 2026): purchase orders and vendor bills stay in Purchase.
  const smart=[['dn','Delivery','التسليم',rel.dn.length],['cts','Timesheets','ساعات العمل',rel.cts.length],['inv','Invoices','الفواتير',rel.invoices.length],['pay','Payments','المدفوعات',rel.payments.length]];
  const write=erpModuleWrite('sales');
  const ready=s.lines.some(l=>wfReadySales(s,l)>0);
  const tabs=[['lines','Order Lines','أسطر الأمر'],['related','Related documents','المستندات المرتبطة'],['margin','Margin','الهامش'],...(canView('sact')?[['activities','Activities','الأنشطة']]:[]),['other','Other Info','معلومات أخرى']];
  const body={lines:()=>soLinesTab(s),rental:()=>soRentalTab(s),related:()=>soRelatedTab(s,rel),margin:()=>soMarginTab(s,rel),activities:()=>saRelated({customerId:s.customerId,soId:s.id}),other:()=>soOtherTab(s)}[soUi.tab]||(()=>soLinesTab(s));
  return `<div class="od-head od-crumb"><button type="button" class="ghost" onclick="soBack()">${esc(soT('Sales Orders','أوامر البيع'))}</button><span>/</span><b>${esc(s.no)}</b>
    <span class="od-pager">${pos} / ${ids.length}<button type="button" class="ghost" onclick="soStep(-1)" aria-label="${esc(soT('Previous','السابق'))}">‹</button><button type="button" class="ghost" onclick="soStep(1)" aria-label="${esc(soT('Next','التالي'))}">›</button></span></div>
  <div class="od-actions">
    <div class="od-btns"><button type="button" onclick="openEmailDoc('so','${esc(s.id)}')">${esc(soT('Send','إرسال'))}</button>${erpPreviewButton(`printAny('so','${esc(s.id)}',true)`)}<button type="button" class="ghost" onclick="printAny('so','${esc(s.id)}')">${esc(soT('Print','طباعة'))}</button>${ready&&write?`<button type="button" class="ghost" onclick="invoiceFrom('${esc(s.id)}')">${esc(soT('Create invoice','إنشاء فاتورة'))}</button>`:''}${write&&safeDn(s)?`<button type="button" class="ghost" onclick="soNewDelivery('${esc(s.id)}')">${esc(soT('Delivery note','إشعار تسليم'))}</button>`:''}${write&&confirmed&&s.lines.some(l=>wfService(s,l))?`<button type="button" class="ghost" onclick="wfTimesheetOpen('${esc(s.id)}')">${esc(soT('Timesheet','ساعات العمل'))}</button>`:''} ${wfActions('so',s)}</div>
    <ol class="od-steps">${steps.map(([en,ar,done],i)=>`<li class="${done?'done':''} ${i===steps.length-1&&confirmed||(!confirmed&&i===steps.length-1)?'cur':''}">${esc(soT(en,ar))}</li>`).join('')}</ol></div>
  <div class="od-smart">${smart.map(([k,en,ar,n])=>`<button type="button" class="ghost" onclick="soUi.tab='related';render();setTimeout(()=>document.getElementById('so-rel-${k}')?.scrollIntoView({block:'start'}),30)"><b>${n}</b> ${esc(soT(en,ar))}</button>`).join('')}</div>
  <div class="od-sheet">
   <div class="card od-form">
    <div class="od-title"><small>${esc(soT('Sales Order','أمر البيع'))}</small><h1>${esc(s.no)}</h1><div>${soPill([...soCategory(s),'grey'])} ${soPill(status)}</div></div>${typeof dfBar==='function'?dfBar('so',s):''}
    <div class="od-grid">
     <div><label>${esc(soT('Customer','العميل'))}</label><b>${esc(cu.name||'')}</b><small>${esc([cu.address,cu.vatNo?soT('VAT','الرقم الضريبي')+' '+cu.vatNo:''].filter(Boolean).join(' · '))}</small></div>
     <div><label>${esc(soT('Order Date','تاريخ الأمر'))}</label><b>${esc(s.date||'')}</b></div>
     ${c||s.cpoNo?`<div><label>${esc(soT('Customer PO','أمر شراء العميل'))}</label><b>${esc(c?.custPoNo||s.cpoNo||'—')}</b><small>${esc(c?.date||'')}</small></div>`:''}
     <div><label>${esc(soT('Linked quotation','عرض السعر المرتبط'))}</label>${typeof ofQuoteField==='function'?ofQuoteField(s):`<b>${esc(q?.no||'—')}</b>`}<small>${esc(soT('reference only','للمرجع فقط'))}</small></div>
     <div><label>${esc(soT('Payment Terms','شروط الدفع'))}</label><b>${esc(cu.terms?cu.terms+' '+soT('days','يوماً'):'—')}</b></div>
     <div><label>${esc(soT('Salesperson','المندوب'))}</label>${typeof soPersonField==='function'?soPersonField(s):`<b>${esc(soPerson(s)||'—')}</b>`}</div>
     <div><label>${esc(soT('Order type','نوع الأمر'))}</label><b data-so-type>${esc(wfOrderTypeLabel(wfOrderType(s)==='rental'?'service':'materials'))}</b></div>
     <div><label>${esc(soT('Project','المشروع'))}</label>${typeof soProjectField==='function'?soProjectField(s):'—'}</div>
    </div>
    <div class="od-tabs" role="tablist">${tabs.map(([k,en,ar])=>`<button type="button" role="tab" aria-selected="${soUi.tab===k}" class="${soUi.tab===k?'on':''}" onclick="soUi.tab='${k}';render()">${esc(soT(en,ar))}</button>`).join('')}</div>
    <div class="od-tab-body" data-so-tab="${soUi.tab}">${body()}</div>
   </div>
   ${soChatter(s)}
  </div>`;
}
if(typeof VIEWS!=='undefined'&&VIEWS.so){
  const soViewBase=VIEWS.so;
  VIEWS.so=function(){
    if(draft.wfEdit||ui.wfDirect||ui.g1po||draft.wfRelated)soUi.open='';
    const s=soUi.open&&soArr('salesOrders').find(x=>x.id===soUi.open);
    if(s)return vSalesOrderOpen(s);
    soUi.open='';
    return vSalesOrdersList(soViewBase);
  };
}
// Leaving the screen closes the open order, so the menu always lands on the list.
if(typeof go==='function'){const soGoBase=go;go=function(v,w){if(v!=='so'||view!=='so')soUi.open='';return soGoBase(v,w);};}

/* ---- product on every line: no longer required ----
   Part A, section 3 asked for a product on every line. The owner decided on 23 Dec 2026 that a line typed without a
   product (and stock in the warehouse) is not a condition for a sales order: such lines are accepted as they are,
   and lines that do name a product keep it. Kept as a hook so the flows below stay unchanged. */
function soRequireProducts(){}
// Applies to orders prepared on the sales screens; internal flows such as billing approved equipment
// logs keep their own checks. Checked before the order is created, so no number is used up.
let soUiCreating=false;
for(const h of ['saveSO','g1SaveSOFromQt']){
  if(typeof globalThis[h]!=='function')continue;
  const base=globalThis[h];
  globalThis[h]=function(...args){soUiCreating=true;try{return base.apply(this,args);}finally{soUiCreating=false;}};
}
if(typeof createSalesOrder==='function'){
  const soCreateBase=createSalesOrder;
  createSalesOrder=function(d,...rest){
    const po=soUiCreating&&soArr('customerPos').find(p=>p.id===d?.cpoId);
    if(po){const picked=(po.lines||[]).filter(l=>d.qtys?soNum(d.qtys[l.id])>0:cpoRemaining(l)>0);soRequireProducts(picked);}
    if(soUiCreating&&Array.isArray(d?.lines))soRequireProducts(d.lines);
    return soCreateBase.call(this,d,...rest);
  };
}
if(typeof createSOFromQuote==='function'){
  const soQuoteBase=createSOFromQuote;
  createSOFromQuote=function(d,...rest){const q=soUiCreating&&soArr('quotations').find(x=>x.id===d?.qtId);if(q)soRequireProducts(q.lines);return soQuoteBase.call(this,d,...rest);};
}
