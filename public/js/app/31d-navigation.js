/* Agreed navigation and terminology (specification "ERP Navigation, Terminology and Workflow
   Improvement", section 2). Visual design is unchanged; only names, menu order and the
   purchase dashboard definitions change here. */

/* ---- 2.1 Sales and 2.2 Purchase workflows ---- */
if(typeof CYCLES!=='undefined'){
  Object.assign(CYCLES.sales,{en:'Sales Workflow',ar:'سير عمل المبيعات',
    intro:['Manage the complete sales process from customer enquiry to payment collection.','إدارة عملية البيع كاملة من استفسار العميل حتى تحصيل المبلغ.'],
    stages:[['crm','Leads','العملاء المحتملون'],['qt','Quotations','عروض الأسعار'],['cpo','Customer POs','أوامر شراء العملاء'],['so','Sales Orders','أوامر البيع'],['dnote','Deliveries','التسليمات'],['cts','Timesheets','ساعات العمل'],['toinv','To Invoice','جاهز للفوترة'],['inv','Invoices','الفواتير'],['payin','Receipts','سندات القبض']]});
  Object.assign(CYCLES.purchase,{en:'Purchase Workflow',ar:'سير عمل المشتريات',
    intro:['Manage purchasing from requisition to supplier invoice and payment.','إدارة المشتريات من طلب الشراء حتى فاتورة المورد وسدادها.'],
    stages:[['prf','Purchase Requisitions','طلبات الشراء'],['rfq','RFQs','طلبات عروض الأسعار'],['po','Purchase Orders','أوامر الشراء'],['grn','Goods & Service Receipts','استلام البضائع والخدمات'],['sts','Supplier Timesheets','ساعات عمل الموردين'],['tobill','Pending Supplier Bills','فواتير موردين معلقة'],['bill','Supplier Invoices','فواتير الموردين'],['payout','Supplier Payments','مدفوعات الموردين']]});
  if(CYCLES.payments)Object.assign(CYCLES.payments,{en:'Payments & Receipts',ar:'المدفوعات والمقبوضات'});
  if(CYCLES.expenses)Object.assign(CYCLES.expenses,{en:'Employee Expenses',ar:'مصروفات الموظفين'});
}
if(typeof APPS!=='undefined'){
  const keep=(a,list)=>{if(!APPS[a])return;const have=new Map(APPS[a].items);APPS[a].items=list.filter(([v])=>have.has(v)||['srep','prep','apflow','sflow','pflow','crm'].includes(v));};
  keep('sales',[['sdash','Sales Dashboard'],['sflow','Sales Workflow'],['crm','CRM'],['parties','Customers'],['items','Products'],['sper','Salespersons'],['apflow','Approvals'],['srep','Reports']]);
  keep('purchase',[['pdash','Purchase Dashboard'],['pflow','Purchase Workflow'],['parties','Suppliers'],['apflow','Approvals'],['prep','Reports']]);
  if(APPS.accounting)APPS.accounting.items=[['dash','Dashboard'],['tflow','Transactions'],['parties','Customers'],['bill','Vendors'],['je','General Ledger'],['vrev','Approvals & Review'],['fup','Collections & Follow-Ups'],['tbw','Reports'],['coa','Settings']];
  if(APPS.hr)APPS.hr.items=APPS.hr.items.map(([v,l])=>[v,v==='xflow'?'Employee Expenses':l]);
}

/* ---- 2.3 Accounting & Finance ---- */
if(typeof ACC_MENU!=='undefined'){
  const old=Object.fromEntries(ACC_MENU.map(m=>[m.k,m]));
  const next=[
    {k:'dash',l:'Dashboard',v:'dash'},
    {k:'trx',l:'Transactions',items:[
      {h:'Customers'},{l:'Customer Invoices',js:"ddGo('inv')"},{l:'Customer Receipts',js:"ddGo('payin')"},{l:'Customer Credit Notes',js:"ddGo('inv','sec-cn')"},{l:'Customer Debit Notes',off:1},{l:'Customer Refunds',off:1},
      {h:'Suppliers'},{l:'Supplier Invoices',js:"ddGo('bill')"},{l:'Supplier Payments',js:"ddGo('payout')"},{l:'Supplier Credit Notes',off:1},{l:'Supplier Debit Notes',off:1},{l:'Supplier Refunds',off:1},
      {h:'Employees and requests'},{l:'Employee Expenses',js:"cyGo('xflow','expenses')"},{l:'Employee Advances',js:"go('hrloans','hr')"},{l:'Payment Requests',js:"ddGo('payreq')"},
      {h:'Workflow'},{l:'Payments & Receipts',js:"ddGo('tflow')"}]},
    old.cust,old.vend,
    {k:'acc',l:'General Ledger',items:[
      {h:'Chart of accounts and entries'},{l:'Chart of Accounts',js:"ddGo('coa')"},{l:'Journal Entries',js:"ddGo('je')"},{l:'Receipt / Payment Vouchers',js:"ddGo('vouch')"},
      {h:'Journals'},{l:'Sales',js:"openJournal('INV')"},{l:'Purchases',js:"openJournal('BILL')"},{l:'Bank and Cash',js:"openJournal('BANK')"},{l:'Miscellaneous',js:"openJournal('MISC')"},{l:'Cash Registers',js:"openJournal('CASH')"},
      {h:'Ledger inquiry'},{l:'General Ledger',js:"ddGo('gll')"},{l:'Partner Ledger',js:"ddGo('stm')"},
      {h:'Financial statements'},{l:'Trial Balance',js:"ddGo('tbw')"},{l:'Profit and Loss',js:"ddGo('pl')"},{l:'Balance Sheet',js:"ddGo('bsh')"},
      {h:'Fixed assets'},{l:'Assets and depreciation',js:"ddGo('fa')"}]},
    {k:'rev',l:'Approvals & Review',items:[
      {h:'Approvals'},{l:'Approvals queue',js:"cyGo('apflow','approvals')"},
      {h:'Review'},{l:'Accounting review',js:"ddGo('vrev')"},{l:'Reconciliation & Period Close',js:"ddGo('financeops')"}]},
    {k:'fup',l:'Collections & Follow-Ups',v:'fup'},
    {...old.rep,l:'Reports',items:[{l:'Reporting center',js:"ddGo('rep')"},...(Array.isArray(old.rep.items)?old.rep.items:[])]},
    {...old.cfg,l:'Settings'}
  ].filter(Boolean);
  ACC_MENU.splice(0,ACC_MENU.length,...next);
  if(typeof ACC_MENU_META!=='undefined')Object.assign(ACC_MENU_META,{trx:['file','Customer, supplier and employee transactions'],acc:['file','Chart of accounts, journal entries, ledgers and financial statements'],rev:['check','Approval queue, accounting review, reconciliation and period close'],fup:['users','Collections and customer follow-ups'],rep:['file','Financial, ageing, tax and operational reports'],cfg:['info','Accounting configuration']});
  if(typeof ACC_GROUP!=='undefined')Object.assign(ACC_GROUP,{tflow:'trx',inv:'trx',payin:'trx',bill:'trx',payout:'trx',payreq:'trx',xflow:'trx',vrev:'rev',financeops:'rev',apflow:'rev',coa:'acc',je:'acc',vouch:'acc',gll:'acc',stm:'acc',tbw:'acc',pl:'acc',bsh:'acc',fa:'acc'});
}

/* ---- Purchase Dashboard (2.2) ----
   Outstanding to Invoice (Net): approved purchase order value not yet invoiced, excluding VAT;
     cancelled orders are excluded and amended quantities and prices are used as they stand.
   Verified Supplier Invoices (Net): supplier invoices, excluding VAT, raised from a purchase order
     whose every order line is covered by goods/service receipts or approved supplier timesheets. */
function pdVerifiedBill(b){
  const po=(S.purchaseOrders||[]).find(p=>p.id===b.poId);if(!po)return false;
  const lines=(b.lines||[]).filter(l=>l.poLineId);if(!lines.length)return false;
  return lines.every(l=>{const pl=(po.lines||[]).find(x=>x.id===l.poLineId);if(!pl)return false;
    const evidence=(typeof g1PoLineReceived==='function'?g1PoLineReceived(pl.id):0)+(typeof wfSupplierEvidence==='function'?wfSupplierEvidence(po,pl):0);
    return wfNum(pl.billedQty)<=evidence+1e-6;});
}
const pdNet=b=>r2((b.lines||[]).reduce((s,l)=>s+(Number(l.net)||Number(l.qty)*Number(l.price)||0),0));
function vPurchaseDashboard(){
  const orders=(S.purchaseOrders||[]).filter(wfNotCancelled),active=orders.filter(wfConfirmed);
  const outstanding=active.reduce((n,p)=>n+(p.lines||[]).reduce((s,l)=>s+Math.max(0,wfNum(l.qty)-wfNum(l.billedQty))*wfNum(l.price),0),0);
  const pending=cySafe(()=>cyApprovalItems().filter(x=>x.cycle==='purchase').length,0);
  const verified=(S.bills||[]).filter(pdVerifiedBill);
  const card=(label,value,note,goTo)=>`<div class="kpi st-clickable" role="button" tabindex="0" ${goTo?`onclick="${goTo}" onkeydown="if(event.key==='Enter')${goTo}"`:''} title="${esc(ERPText.text(note))}" style="cursor:pointer"><small>${ERPText.markupLabel(label)}</small><b>${value}</b><div class="muted" style="font-size:11.5px;margin-top:4px">${ERPText.markupLabel(note)}</div></div>`;
  return `<div class="pagehead"><h2>${ERPText.markupLabel("Purchase Dashboard")}</h2></div>
  <div class="kpis" data-purchase-kpis>
   ${card('Total Purchase Orders',orders.length,'Purchase orders in the register, excluding cancelled','go(\'po\')')}
   ${card('Pending Approvals',pending,'Purchase items in the approval queue','cyGo(\'apflow\',\'approvals\')')}
   ${card('Outstanding to Invoice (Net)',fmt(outstanding),'Approved purchase order value not yet invoiced, excluding VAT','go(\'tobill\')')}
   ${card('Verified Supplier Invoices (Net)',fmt(verified.reduce((s,b)=>s+pdNet(b),0)),'Supplier invoices matched to their order and to receipts or approved timesheets, excluding VAT','go(\'bill\')')}
  </div>
  <div class="card"><h3>${ERPText.markupLabel("Purchase Workflow")}</h3><div class="actions">${(CYCLES.purchase.stages||[]).filter(([v])=>canView(v)).map(([v,en,ar])=>`<button class="ghost" onclick="cyGo('${v}','purchase')">${esc(cyT(en,ar))}</button>`).join('')}</div></div>`;
}
if(typeof VIEWS!=='undefined')VIEWS.pdash=vPurchaseDashboard;

/* ---- Sales and Purchase reports ---- */
let rpHub={sales:{by:'customer'},purchase:{by:'supplier'}};
function rpPeriod(kind){const o=rpHub[kind];if(!o.from){const [f,t]=typeof stPeriod==='function'?stPeriod('ytd'):[(S.fyStart||today().slice(0,4)+'-01-01'),today()];o.from=f;o.to=t;}return o;}
function rpSet(kind,key,value){rpHub[kind][key]=value;render();}
function rpRows(kind){
  const o=rpPeriod(kind),inRange=d=>d.date>=o.from&&d.date<=o.to;
  const rows=new Map(),add=(key,label,net,count=1)=>{const r=rows.get(key)||{label,net:0,count:0};r.net+=net;r.count+=count;rows.set(key,r);};
  const month=d=>d.date.slice(0,7);
  if(kind==='sales'){
    const so=id=>(S.salesOrders||[]).find(x=>x.id===id),qt=id=>(S.quotations||[]).find(x=>x.id===id);
    const person=i=>{const o=so(i.soId);const q=o&&qt(o.quotationId||o.qtId);return q?.contact?.name||'—';};
    for(const i of (S.invoices||[]).filter(inRange)){
      const net=r2(Number(i.net)||(i.lines||[]).reduce((s,l)=>s+(Number(l.net)||0),0)),cust=custById(i.customerId);
      if(o.by==='customer')add(i.customerId,cust?.name||i.customerId,net);
      else if(o.by==='salesperson')add(person(i),person(i),net);
      else if(o.by==='division')add(i.division||'—',divisionLabel(i.division),net);
      else if(o.by==='month')add(month(i),month(i),net);
      else for(const l of i.lines||[])add(l.itemId||l.desc,l.desc||l.itemId,Number(l.net)||0);
    }
    for(const n of (S.creditNotes||[]).filter(inRange)){const net=-r2(Number(n.net)||(n.lines||[]).reduce((s,l)=>s+(Number(l.net)||0),0));
      if(o.by==='customer')add(n.customerId,custById(n.customerId)?.name||n.customerId,net,0);else if(o.by==='month')add(month(n),month(n),net,0);else if(o.by==='division')add(n.division||'—',divisionLabel(n.division),net,0);}
  }else{
    for(const b of (S.bills||[]).filter(inRange)){
      const net=pdNet(b),sup=(S.suppliers||[]).find(x=>x.id===b.supplierId);
      if(o.by==='supplier')add(b.supplierId,sup?.name||b.supplierId,net);
      else if(o.by==='division')add(b.division||'—',divisionLabel(b.division),net);
      else if(o.by==='month')add(month(b),month(b),net);
      else for(const l of b.lines||[])add(l.account||'—',(l.account?l.account+' · '+(acc(l.account)?.name||''):'—'),Number(l.net)||0);
    }
  }
  return [...rows.values()].sort((a,b)=>b.net-a.net);
}
const divisionLabel=d=>typeof ERPDivision!=='undefined'?ERPDivision.label(d):(d||'—');
function vReportsHub(kind){
  const o=rpPeriod(kind),rows=rpRows(kind),total=rows.reduce((s,r)=>s+r.net,0);
  const groups=kind==='sales'?[['customer','Customer'],['product','Product'],['salesperson','Salesperson'],['division','Division'],['month','Month']]:[['supplier','Supplier'],['account','Expense account'],['division','Division'],['month','Month']];
  const links=kind==='sales'?[['arg','Receivables ageing'],['soprofit','Profit by order'],['stm','Customer statements'],['balconf','Balance confirmations']]:[['apg','Payables ageing'],['stm','Supplier statements'],['tobill','Pending Supplier Bills']];
  const title=kind==='sales'?'Sales Reports':'Purchase Reports';
  return `<div class="pagehead"><h2>${ERPText.markupLabel(title)}</h2></div>
  <div class="card"><div class="bar">
    <label>${ERPText.markupLabel("From")}<input type="date" name="from" value="${esc(o.from)}" onchange="rpSet('${kind}','from',this.value)"></label>
    <label>${ERPText.markupLabel("To")}<input type="date" name="to" value="${esc(o.to)}" onchange="rpSet('${kind}','to',this.value)"></label>
    <label>${ERPText.markupLabel("Group by")}<select onchange="rpSet('${kind}','by',this.value)">${groups.map(([v,l])=>`<option value="${v}" ${o.by===v?'selected':''}>${ERPText.markupLabel(l)}</option>`).join('')}</select></label></div>
    <p class="muted">${ERPText.markupLabel(kind==='sales'?'Net sales excluding VAT: invoices less credit notes, by invoice date.':'Net purchases excluding VAT: supplier invoices by invoice date.')}</p>
    <table data-report-hub="${kind}"><thead><tr><th>${ERPText.markupLabel(groups.find(g=>g[0]===o.by)?.[1]||'')}</th><th class="n">${ERPText.markupLabel("Documents")}</th><th class="n">${ERPText.markupLabel("Net (SAR)")}</th><th class="n">%</th></tr></thead>
    <tbody>${rows.map(r=>`<tr><td>${esc(r.label)}</td><td class="n">${r.count}</td><td class="n">${fmt(r.net)}</td><td class="n">${total?(r.net/total*100).toFixed(1):'0.0'}</td></tr>`).join('')||`<tr><td colspan="4" class="muted">${ERPText.markupLabel("No documents in this period")}</td></tr>`}</tbody>
    <tfoot><tr class="tot"><td>${ERPText.markupLabel("Total")}</td><td class="n">${rows.reduce((s,r)=>s+r.count,0)}</td><td class="n">${fmt(total)}</td><td></td></tr></tfoot></table></div>
  <div class="card"><h3>${ERPText.markupLabel("Related reports")}</h3><div class="actions">${links.filter(([v])=>canView(v)).map(([v,l])=>`<button class="ghost" onclick="${v==='stm'?`stm={...stm,kind:'${kind==='sales'?'cust':'sup'}',id:'',letters:false};`:''}go('${v}')">${ERPText.markupLabel(l)}</button>`).join('')}</div></div>`;
}
if(typeof VIEWS!=='undefined'){VIEWS.srep=()=>vReportsHub('sales');VIEWS.prep=()=>vReportsHub('purchase');}
