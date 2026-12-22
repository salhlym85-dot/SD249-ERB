'use strict';
/* Sales and Purchase dashboards per "Sumou ERP – Update: Sales, Purchase and Finance dashboards" (22 Dec 2026), on live
   data only. Owner's decisions of 22 Dec 2026: the Sales dashboard's recent orders keep their three row buttons
   (Invoice, View, Download); the Purchase dashboard is analytical, with the file's six cards plus pending approvals and
   the amount due to suppliers, spend by vendor, billing status, needs attention, quick access to every purchase section
   and the recent purchase orders. Both dashboards have a period filter; trends compare with the previous period of the
   same length. Nothing here posts or changes a document. */
const dbT=(en,ar)=>ERPText.language==='ar'?ar:en;
const dbUi={sales:{p:'30d',tab:'all',q:''},purchase:{p:'30d',tab:'all',q:''}};
const DB_PERIODS={'30d':['Last 30 days','آخر 30 يوماً'],month:['This month','هذا الشهر'],quarter:['This quarter','هذا الربع'],ytd:['Year to date','منذ بداية السنة'],all:['All time','كل الفترات']};
const dbYmd=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
function dbRange(p){
  const t=today(),now=new Date(t+'T00:00:00');let from;
  if(p==='30d'){const d=new Date(now);d.setDate(d.getDate()-29);from=dbYmd(d);}
  else if(p==='month')from=t.slice(0,8)+'01';
  else if(p==='quarter'){const m=Math.floor(now.getMonth()/3)*3;from=dbYmd(new Date(now.getFullYear(),m,1));}
  else if(p==='ytd')from=S.fyStart||t.slice(0,4)+'-01-01';
  else from='';
  const days=from?Math.round((new Date(t+'T00:00:00')-new Date(from+'T00:00:00'))/86400000)+1:0;
  const pTo=from?dbYmd(new Date(new Date(from+'T00:00:00').getTime()-86400000)):'',pFrom=from?dbYmd(new Date(new Date(from+'T00:00:00').getTime()-days*86400000)):'';
  return {from,to:t,days,pFrom,pTo,in:d=>!!d&&(!from||d>=from)&&d<=t,prev:d=>!!d&&!!from&&d>=pFrom&&d<=pTo};
}
const dbSum=(xs,f)=>r2(xs.reduce((n,x)=>n+(Number(f(x))||0),0));
// Change against the previous period of the same length; nothing is shown for "All time" or without a base.
function dbTrend(now,before,r){
  if(!r.from||!(before>0))return '';
  const pct=Math.round((now-before)/before*1000)/10,up=pct>=0;
  return `<span class="db-trend ${up?'up':'down'}">${up?'▲':'▼'} ${Math.abs(pct)}%</span> <small>${esc(dbT('vs previous period','مقارنة بالفترة السابقة'))}</small>`;
}
// Sparkline: the period split into 12 equal parts.
function dbSpark(items,dateOf,valueOf,r){
  if(!r.from)return '';
  const start=new Date(r.from+'T00:00:00').getTime(),span=Math.max(1,r.days),b=Array(12).fill(0);
  for(const x of items){const d=dateOf(x);if(!r.in(d))continue;const i=Math.min(11,Math.floor((new Date(d+'T00:00:00').getTime()-start)/86400000/span*12));b[i]+=Number(valueOf(x))||0;}
  const max=Math.max(...b);if(!(max>0))return '';
  const pts=b.map((v,i)=>`${(i/11*100).toFixed(1)},${(28-v/max*26).toFixed(1)}`).join(' ');
  return `<svg class="db-spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}
const dbRing=(done,total)=>{const p=total?done/total:0,c=2*Math.PI*15;return `<svg class="db-ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" fill="none" stroke="#e7edf3" stroke-width="5"/><circle cx="18" cy="18" r="15" fill="none" stroke="#18794e" stroke-width="5" stroke-dasharray="${(p*c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 18 18)"/></svg>`;};
function dbCard({label,value,sub='',trend='',spark='',to='',tone='',extra='',test=''}){
  const act=to?` role="button" tabindex="0" onclick="${to}" onkeydown="if(event.key==='Enter')${to}"`:'';
  return `<div class="db-card ${to?'st-clickable':''} ${tone}"${act}${test?` data-db="${test}"`:''}><div class="db-l">${esc(label)}</div><div class="db-v">${value}</div>${trend?`<div class="db-t">${trend}</div>`:''}${spark}${extra}${sub?`<div class="db-s">${sub}</div>`:''}</div>`;
}
const dbBar=(label,value,max,right,to='',color='')=>`<div class="db-bar${to?' st-clickable':''}"${to?` role="button" tabindex="0" onclick="${to}" onkeydown="if(event.key==='Enter')${to}"`:''}><span class="db-bl">${label}</span><span class="db-bt"><i style="width:${max>0?Math.max(value>0?2:0,value/max*100):0}%;${color?'background:'+color:''}"></i></span><span class="db-br">${right}</span></div>`;
function dbHead(kind,title,actions){
  const u=dbUi[kind];
  return `<div class="db-head"><div><h2>${esc(title)}</h2><p class="muted">${esc(dbT('Live figures from the ERP for the selected period.','أرقام حية من النظام للفترة المختارة.'))}</p></div>
    <div class="db-actions"><select class="av-filter" data-db-period aria-label="${esc(dbT('Period','الفترة'))}" onchange="dbUi.${kind}.p=this.value;render()">${Object.entries(DB_PERIODS).map(([k,v])=>`<option value="${k}" ${u.p===k?'selected':''}>${esc(dbT(...v))}</option>`).join('')}</select>${actions}</div></div>`;
}
const dbMoney=v=>`<bdi>${fmt(v)}</bdi> <small>${esc(dbT('SAR','ر.س'))}</small>`;

/* ================= Sales dashboard ================= */
function dbSalesDelivered(o){return /pill paid/.test(soDeliveryPill(o));}
function vSalesDashboard(){
  const u=dbUi.sales,r=dbRange(u.p),leads=crmList(),open=leads.filter(l=>!['won','lost'].includes(l.stage)),won=leads.filter(l=>l.stage==='won'),lost=leads.filter(l=>l.stage==='lost');
  const sos=(S.salesOrders||[]).filter(wfNotCancelled),sosIn=sos.filter(o=>r.in(o.date)),sosPrev=sos.filter(o=>r.prev(o.date));
  const qts=(S.quotations||[]).filter(q=>r.in(q.date));
  const receipts=(S.payments||[]).filter(p=>p.kind==='in'),rIn=receipts.filter(p=>r.in(p.date)),rPrev=receipts.filter(p=>r.prev(p.date));
  const invs=(S.invoices||[]).filter(i=>!i.creditedBy),t=today();
  const outstanding=dbSum(invs,i=>invCalc(i).outTrade),overdue=invs.filter(i=>i.due&&i.due<t&&invCalc(i).outTrade>0.005),overdueAmt=dbSum(overdue,i=>invCalc(i).outTrade);
  const ready=sos.filter(o=>soToBill(o)>0),readyAmt=dbSum(ready,soToBill);
  const dns=(S.deliveryNotes||[]).filter(d=>g1DnSt(d)!=='cancelled'&&r.in(d.date)),dnDone=dns.filter(d=>['delivered','pod'].includes(g1DnSt(d))).length;
  const wonIn=won.filter(l=>r.in(l.updated||l.created)),wonPrev=won.filter(l=>r.prev(l.updated||l.created));
  const newLeads=leads.filter(l=>r.in(l.created)),prevLeads=leads.filter(l=>r.prev(l.created));
  const winRate=won.length+lost.length?Math.round(100*won.length/(won.length+lost.length)):null;
  const write=erpModuleWrite('sales');
  const cards=[
    dbCard({label:dbT('Open pipeline','الفرص المفتوحة'),value:dbMoney(dbSum(open,l=>l.value)),sub:dbT(`${open.length} open opportunities`,`${open.length} فرص مفتوحة`),trend:dbTrend(dbSum(newLeads,l=>l.value),dbSum(prevLeads,l=>l.value),r),spark:dbSpark(leads,l=>l.created,l=>l.value,r),to:"go('crm','sales')",test:'pipeline'}),
    dbCard({label:dbT('Won leads','الفرص المكسوبة'),value:dbMoney(dbSum(wonIn,l=>l.value)),sub:winRate===null?dbT('No closed leads yet','لا فرص مغلقة بعد'):dbT(`Win rate ${winRate}%`,`نسبة الفوز ${winRate}%`),trend:dbTrend(dbSum(wonIn,l=>l.value),dbSum(wonPrev,l=>l.value),r),tone:'good',to:"go('crm','sales')",test:'won'}),
    dbCard({label:dbT('Sales orders','أوامر البيع'),value:dbMoney(dbSum(sosIn,o=>o.total)),sub:dbT(`${sosIn.length} orders · ${qts.length} quotations`,`${sosIn.length} أوامر · ${qts.length} عروض أسعار`),trend:dbTrend(dbSum(sosIn,o=>o.total),dbSum(sosPrev,o=>o.total),r),spark:dbSpark(sos,o=>o.date,o=>o.total,r),to:"go('so','sales')",test:'orders'}),
    dbCard({label:dbT('Ready to invoice','جاهز للفوترة'),value:dbMoney(readyAmt),sub:dbT(`${ready.length} orders (incl. VAT)`,`${ready.length} أوامر (شامل الضريبة)`),tone:'warn',to:"go('toinv','sales')",test:'ready'}),
    dbCard({label:dbT('Collected','المحصّل'),value:dbMoney(dbSum(rIn,p=>p.amount)),sub:dbT(`${rIn.length} customer receipts`,`${rIn.length} سندات قبض`),trend:dbTrend(dbSum(rIn,p=>p.amount),dbSum(rPrev,p=>p.amount),r),spark:dbSpark(receipts,p=>p.date,p=>p.amount,r),tone:'good',to:"go('payin','accounting')",test:'collected'}),
    dbCard({label:dbT('Outstanding','المستحق'),value:dbMoney(outstanding),sub:dbT(`Overdue ${fmt(overdueAmt)} · ${overdue.length} invoices`,`متأخر ${fmt(overdueAmt)} · ${overdue.length} فواتير`),tone:overdue.length?'bad':'',to:"go('arg','accounting')",test:'outstanding'}),
    dbCard({label:dbT('Deliveries','التسليمات'),value:`<bdi>${dnDone} / ${dns.length}</bdi>`,extra:dbRing(dnDone,dns.length),sub:dbT('delivery notes delivered in the period','إشعارات تسليم مسلّمة في الفترة'),to:"go('dnote','sales')",test:'deliveries'})];
  // Funnel and conversion: all leads by stage, with the share of the funnel value.
  const stages=CRM_STAGES.map(([k,en])=>{const xs=leads.filter(l=>l.stage===k);return {k,label:ERPText.text(en),value:dbSum(xs,l=>l.value),n:xs.length};}),fTot=dbSum(stages,x=>x.value),fMax=Math.max(1,...stages.map(x=>x.value));
  const qConv=qts.length?Math.round(100*qts.filter(q=>(S.customerPos||[]).some(o=>o.quotationId===q.id)||(S.salesOrders||[]).some(o=>(o.quotationId||o.qtId)===q.id)).length/qts.length):null;
  // Top products and equipment: sales order lines of the period, excluding VAT.
  const prod=new Map();for(const o of sosIn)for(const l of o.lines||[]){const it=l.itemId&&(S.items||[]).find(x=>x.id===l.itemId),k=it?it.id:String(l.desc||'').trim();if(!k)continue;const x=prod.get(k)||{label:it?`${it.code} · ${it.name}`:k,value:0,qty:0};x.value+=(Number(l.qty)||0)*(Number(l.price)||0);x.qty+=Number(l.qty)||0;prod.set(k,x);}
  const top=[...prod.values()].sort((a,b)=>b.value-a.value).slice(0,6),tMax=Math.max(1,...top.map(x=>x.value));
  // Recent sales orders: tabs, search, and the three row buttons (owner's decision).
  const tabs=[['all','All','الكل',()=>true],['pending','Pending invoice','بانتظار الفوترة',o=>soToBill(o)>0],['delivered','Delivered','مسلّمة',dbSalesDelivered],['draft','Draft','مسودة',o=>!wfConfirmed(o)]];
  const q=u.q.trim().toLowerCase(),tab=tabs.find(x=>x[0]===u.tab)||tabs[0];
  const list=(S.salesOrders||[]).slice().reverse().filter(o=>tab[3](o)&&(!q||[o.no,custName(o.customerId),o.cpoNo].join(' ').toLowerCase().includes(q))).slice(0,10);
  const rows=list.map(o=>{const st=soStatus(o);return `<tr data-so="${esc(o.id)}"><td><b><bdi>${esc(o.no)}</bdi></b></td><td>${esc(custName(o.customerId))}</td><td><bdi>${esc(o.date||'')}</bdi></td><td class="n">${fmt(o.total)}</td><td>${soDeliveryPill(o)}</td><td><span class="pill ${docPill(st)}">${esc(ERPText.text(st))}</span></td>
    <td class="inline">${write&&soToBill(o)>0?`<button type="button" class="ghost" onclick="invoiceFrom('${esc(o.id)}')">${esc(dbT('Invoice','فاتورة'))}</button>`:''}<button type="button" class="ghost" onclick="go('so','sales');soOpen('${esc(o.id)}')">${esc(dbT('View','عرض'))}</button><button type="button" class="ghost" onclick="printAny('so','${esc(o.id)}')">${esc(dbT('Download','تنزيل'))}</button></td></tr>`;}).join('')||`<tr><td colspan="7" class="muted">${esc(dbT('No sales orders here.','لا توجد أوامر بيع هنا.'))}</td></tr>`;
  return `<div class="db">${dbHead('sales',dbT('Sales dashboard','لوحة المبيعات'),write?`<button type="button" onclick="go('so','sales');toggleNew('so')">${esc(dbT('New sales order','أمر بيع جديد'))}</button>`:'')}
    <div class="db-cards">${cards.join('')}</div>
    <div class="db-grid">
      <div class="card"><div class="db-sh"><h3>${esc(dbT('Sales funnel & conversion','مسار المبيعات والتحويل'))}</h3><span class="muted">${esc(dbT('Total','الإجمالي'))} ${dbMoney(fTot)}</span></div>
        ${stages.map(x=>dbBar(esc(x.label),x.value,fMax,`${fmt(x.value)} · ${x.n} · ${fTot>0?Math.round(x.value/fTot*100):0}%`,"go('crm','sales')")).join('')}
        <div class="db-kv"><span>${esc(dbT('Win rate (won ÷ closed)','نسبة الفوز (مكسوبة ÷ مغلقة)'))}<b>${winRate===null?'—':winRate+'%'}</b></span><span>${esc(dbT('Quotations converted in the period','عروض الفترة المحوّلة إلى أوامر'))}<b>${qConv===null?'—':qConv+'%'}</b></span></div></div>
      <div class="card"><div class="db-sh"><h3>${esc(dbT('Top products / equipment','أعلى المنتجات / المعدات'))}</h3><span class="muted">${esc(dbT('Sales orders of the period, excl. VAT','أوامر بيع الفترة، دون الضريبة'))}</span></div>
        ${top.length?top.map(x=>dbBar(esc(x.label),x.value,tMax,fmt(x.value))).join(''):`<p class="muted">${esc(dbT('No sales order lines in this period.','لا توجد بنود أوامر بيع في هذه الفترة.'))}</p>`}</div>
    </div>
    <div class="card"><div class="db-sh"><h3>${esc(dbT('Recent sales orders','أحدث أوامر البيع'))}</h3>
      <div class="db-tabs">${tabs.map(x=>`<button type="button" class="${x===tab?'on':''}" onclick="dbUi.sales.tab='${x[0]}';render()">${esc(dbT(x[1],x[2]))} <em>${(S.salesOrders||[]).filter(x[3]).length}</em></button>`).join('')}</div>
      <label class="od-search">🔍<input type="search" value="${esc(u.q)}" placeholder="${esc(dbT('Search','بحث'))}" oninput="dbUi.sales.q=this.value;dbRefresh(this)"></label></div>
      <table class="od-table" data-db-recent="sales"><thead><tr><th>${esc(dbT('No.','الرقم'))}</th><th>${esc(dbT('Customer','العميل'))}</th><th>${esc(dbT('Date','التاريخ'))}</th><th class="n">${esc(dbT('Total','الإجمالي'))}</th><th>${esc(dbT('Delivery','التسليم'))}</th><th>${esc(dbT('Billing','الفوترة'))}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}

/* ================= Purchase dashboard ================= */
const dbPoNet=p=>dbSum(p.lines||[],l=>(Number(l.qty)||0)*(Number(l.price)||0));
const dbPoLeft=p=>dbSum(p.lines||[],l=>Math.max(0,wfNum(l.qty)-wfNum(l.billedQty))*wfNum(l.price));
const dbPoBilled=p=>dbSum(p.lines||[],l=>Math.min(wfNum(l.qty),wfNum(l.billedQty))*wfNum(l.price));
// Billing status of a purchase order: Draft (not approved, or approved with nothing to bill), Waiting bills, Fully billed.
function dbPoState(p){if(!wfConfirmed(p))return 'draft';const left=dbPoLeft(p),billed=dbPoBilled(p);return left>0.005?'waiting':billed>0.005?'billed':'draft';}
const DB_PO_ST={draft:['Draft','مسودة','grey'],waiting:['Waiting bills','بانتظار الفواتير','warn'],billed:['Fully billed','مفوتر بالكامل','ok']};
function dbRefresh(input){const pos=input.selectionStart;render();const el=document.querySelector(`input[oninput="${input.getAttribute('oninput')}"]`);if(el){el.focus();try{el.setSelectionRange(pos,pos);}catch{}}}
function vPurchaseDashboardV2(){
  const u=dbUi.purchase,r=dbRange(u.p),t=today(),pos=(S.purchaseOrders||[]).filter(wfNotCancelled);
  const posIn=pos.filter(p=>r.in(p.date)),posPrev=pos.filter(p=>r.prev(p.date));
  const waiting=pos.filter(p=>dbPoState(p)==='waiting'),drafts=pos.filter(p=>!wfConfirmed(p));
  const bills=(S.bills||[]),billsIn=bills.filter(b=>r.in(b.date)),billsPrev=bills.filter(b=>r.prev(b.date));
  const open=bills.map(b=>({b,left:r2((Number(b.total)||0)-(Number(b.paid)||0))})).filter(x=>x.left>0.005),due=dbSum(open,x=>x.left),od=open.filter(x=>(x.b.due||x.b.dueDate)&&(x.b.due||x.b.dueDate)<t);
  const sts=(typeof stsList==='function'?stsList():S.supplierTimesheets||[]).filter(x=>r.in(x.endDate||x.startDate||(x.month?x.month+'-01':'')));
  const hours=s=>typeof tsHours==='function'?tsHours(s).total:0,hTot=dbSum(sts,hours),hBilled=dbSum(sts.filter(x=>x.billId),hours);
  // Margin on sub-hire: purchase order lines bought for a sales order line, sales value of the bought quantity less vendor cost.
  let saleV=0,costV=0;for(const p of posIn)for(const l of p.lines||[]){if(!l.soLineId)continue;const sl=typeof findSOLine==='function'?findSOLine(l.soLineId):null;if(!sl)continue;saleV+=(Number(l.qty)||0)*(Number(sl.price)||0);costV+=(Number(l.qty)||0)*(Number(l.price)||0);}
  const margin=r2(saleV-costV),mPct=saleV>0?Math.round(margin/saleV*1000)/10:null;
  const approvals=typeof cyApprovalItems==='function'?cySafe(()=>cyApprovalItems().filter(x=>x.cycle==='purchase').length,0):0;
  const cards=[
    dbCard({label:dbT('Vendor POs (net)','أوامر شراء الموردين (صافي)'),value:dbMoney(dbSum(posIn,dbPoNet)),sub:dbT(`${posIn.length} orders in the period, excl. VAT`,`${posIn.length} أمر في الفترة، دون الضريبة`),trend:dbTrend(dbSum(posIn,dbPoNet),dbSum(posPrev,dbPoNet),r),spark:dbSpark(pos,p=>p.date,dbPoNet,r),to:"go('po','purchase')",test:'pos'}),
    dbCard({label:dbT('Waiting for bills','بانتظار فواتير الموردين'),value:dbMoney(dbSum(waiting,dbPoLeft)),sub:dbT(`${waiting.length} approved orders not fully billed`,`${waiting.length} أوامر معتمدة لم تُفوتر بالكامل`),tone:'warn',to:"go('tobill','purchase')",test:'waiting'}),
    dbCard({label:dbT('Billed by vendors (net)','فواتير الموردين (صافي)'),value:dbMoney(dbSum(billsIn,b=>b.net)),sub:dbT(`${billsIn.length} vendor bills in the period`,`${billsIn.length} فاتورة مورد في الفترة`),trend:dbTrend(dbSum(billsIn,b=>b.net),dbSum(billsPrev,b=>b.net),r),spark:dbSpark(bills,b=>b.date,b=>b.net,r),to:"go('bill','accounting')",test:'billed'}),
    dbCard({label:dbT('Draft POs','أوامر شراء مسودة'),value:`<bdi>${drafts.length}</bdi>`,sub:dbT(`${fmt(dbSum(drafts,dbPoNet))} SAR awaiting approval`,`${fmt(dbSum(drafts,dbPoNet))} ر.س بانتظار الاعتماد`),to:"go('po','purchase')",test:'drafts'}),
    dbCard({label:dbT('Vendor hours','ساعات الموردين'),value:`<bdi>${fmt(hTot)}</bdi> <small>${esc(dbT('h','س'))}</small>`,sub:dbT(`${fmt(hBilled)} h billed · ${sts.length} timesheets`,`${fmt(hBilled)} س مفوترة · ${sts.length} تايم شيت`),to:"go('sts','timesheet')",test:'hours'}),
    dbCard({label:dbT('Margin on sub-hire','هامش التأجير من الباطن'),value:dbMoney(margin),sub:saleV>0?dbT(`Sales ${fmt(saleV)} − vendor cost ${fmt(costV)} (${mPct}%)`,`مبيعات ${fmt(saleV)} − تكلفة الموردين ${fmt(costV)} (${mPct}%)`):dbT('No orders bought for a sales order in the period','لا أوامر شراء لأوامر بيع في الفترة'),tone:margin<0?'bad':'good',to:"go('soprofit','sales')",test:'margin'}),
    dbCard({label:dbT('Pending approvals','الاعتمادات المعلقة'),value:`<bdi>${approvals}</bdi>`,sub:dbT('Purchase items in the approval queue','بنود المشتريات في قائمة الاعتمادات'),tone:approvals?'warn':'',to:"cyGo('apflow','approvals')",test:'approvals'}),
    dbCard({label:dbT('Due to suppliers','المستحق للموردين'),value:dbMoney(due),sub:dbT(`${open.length} open bills · ${od.length} overdue (${fmt(dbSum(od,x=>x.left))})`,`${open.length} فواتير مفتوحة · ${od.length} متأخرة (${fmt(dbSum(od,x=>x.left))})`),tone:od.length?'bad':'',to:"go('apg','accounting')",test:'due'})];
  // Where the purchase money goes: spend by vendor in the period, and billing status of all orders.
  const byV=new Map();for(const p of posIn)byV.set(p.supplierId,(byV.get(p.supplierId)||0)+dbPoNet(p));
  const vend=[...byV.entries()].sort((a,b)=>b[1]-a[1]).slice(0,8),vMax=Math.max(1,...vend.map(x=>x[1])),vTot=dbSum(posIn,dbPoNet);
  const stCount=k=>pos.filter(p=>dbPoState(p)===k),stMax=Math.max(1,...Object.keys(DB_PO_ST).map(k=>stCount(k).length));
  // Needs attention: open work across the purchase sections, each a shortcut.
  const prf=S.purchaseRequests||[],rfqs=S.rfqs||[],tsx=typeof stsList==='function'?stsList():[];
  const recv=pos.filter(p=>wfConfirmed(p)&&(p.lines||[]).some(l=>!wfService(p,l)&&wfReceiptRemaining(p,l)>0));
  const attention=[
    [dbT('Purchase requests waiting approval','طلبات شراء بانتظار الاعتماد'),prf.filter(x=>x.status==='submitted').length,"go('prf','purchase');avState('prf').st='Waiting approval';render()"],
    [dbT('Approved requests to order','طلبات معتمدة للطلب'),prf.filter(x=>x.status==='approved').length,"go('prf','purchase');avState('prf').st='Approved';render()"],
    [dbT('RFQs waiting for supplier prices','طلبات عروض بانتظار الأسعار'),rfqs.filter(x=>x.status==='sent'||x.status==='request').length,"go('rfq','purchase')"],
    [dbT('Purchase orders awaiting approval','أوامر شراء بانتظار الاعتماد'),drafts.length,"go('po','purchase')"],
    [dbT('Orders waiting for goods receipt','أوامر بانتظار استلام البضائع'),recv.length,"go('tobill','purchase')"],
    [dbT('Supplier timesheets to approve','تايم شيت موردين للاعتماد'),tsx.filter(x=>typeof tsPhase==='function'?tsPhase(x)==='draft':x.status!=='approved').length,"go('sts','timesheet')"],
    [dbT('Vendor bills awaiting approval (Accounting)','فواتير موردين بانتظار الاعتماد (المحاسبة)'),(typeof billDrafts==='function'?billDrafts():[]).filter(b=>b.status==='review').length,"go('bill','accounting')"],
    [dbT('Overdue vendor bills','فواتير موردين متأخرة'),od.length,"go('apg','accounting')"],
    [dbT('Expense claims awaiting approval','مطالبات مصروفات بانتظار الاعتماد'),(S.employeeExpenses||[]).filter(x=>x.status==='submitted').length,"go('xflow','hr')"]].filter(x=>canView(x[2].match(/go\('([a-z]+)'/)[1]));
  // Quick access to every purchase section, with live counts.
  const quick=[['prf','📝',dbT('Purchase requests','طلبات الشراء'),prf.filter(x=>['draft','submitted','approved'].includes(x.status)).length],['rfq','📨',dbT('RFQs','طلبات العروض'),rfqs.filter(x=>x.status!=='closed').length],['po','📦',dbT('Purchase orders','أوامر الشراء'),pos.length],['grn','🚚',dbT('Receipts','الاستلام'),(S.poReceipts||[]).length],['sts','⏱',dbT('Supplier timesheets','تايم شيت الموردين'),tsx.length],['tobill','🧾',dbT('To bill','للفوترة'),waiting.length],['bill','📥',dbT('Vendor bills','فواتير الموردين'),bills.length],['payout','💸',dbT('Vendor payments','مدفوعات الموردين'),(S.payments||[]).filter(p=>p.kind==='out').length],['payreq','✍',dbT('Payment requests','طلبات الدفع'),(S.payRequests||[]).length],['parties','🏢',dbT('Vendors','الموردون'),(S.suppliers||[]).length],['items','🏷',dbT('Products','المنتجات'),(S.items||[]).length],['apflow','✔',dbT('Approvals','الاعتمادات'),approvals],['prep','📊',dbT('Reports','التقارير'),''],['pflow','⇢',dbT('Purchase workflow','سير عمل المشتريات'),'']].filter(x=>canView(x[0]));
  const appOf={bill:'accounting',payout:'accounting',sts:'timesheet',apflow:'approvals'};
  // Recent purchase orders: tabs and search; a row opens the order.
  const tabs=[['all','All','الكل',()=>true],['draft','Draft','مسودة',p=>dbPoState(p)==='draft'],['waiting','Waiting bills','بانتظار الفواتير',p=>dbPoState(p)==='waiting'],['billed','Fully billed','مفوتر بالكامل',p=>dbPoState(p)==='billed']];
  const q=u.q.trim().toLowerCase(),tab=tabs.find(x=>x[0]===u.tab)||tabs[0];
  const list=pos.slice().reverse().filter(p=>tab[3](p)&&(!q||[p.no,supName(p.supplierId),p.soNo,p.prfNo].join(' ').toLowerCase().includes(q))).slice(0,10);
  const rows=list.map(p=>{const st=DB_PO_ST[dbPoState(p)];return `<tr class="so-row" tabindex="0" data-po="${esc(p.id)}" onclick="go('po','purchase');poOpen('${esc(p.id)}')" onkeydown="if(event.key==='Enter'){go('po','purchase');poOpen('${esc(p.id)}')}"><td><b><bdi>${esc(p.no)}</bdi></b></td><td>${esc(supName(p.supplierId))}</td><td><bdi>${esc(p.date||'')}</bdi></td><td class="n">${fmt(dbPoNet(p))}</td><td class="n">${fmt(dbPoBilled(p))}</td><td class="n">${fmt(dbPoLeft(p))}</td><td><span class="so-pill so-${st[2]}">● ${esc(dbT(st[0],st[1]))}</span></td></tr>`;}).join('')||`<tr><td colspan="7" class="muted">${esc(dbT('No purchase orders here.','لا توجد أوامر شراء هنا.'))}</td></tr>`;
  const write=erpModuleWrite('purchase');
  return `<div class="db">${dbHead('purchase',dbT('Purchase Dashboard','لوحة المشتريات'),(write?`<button type="button" onclick="go('prf','purchase');prqNew()">${esc(dbT('New request','طلب شراء جديد'))}</button><button type="button" class="ghost" onclick="go('po','purchase');toggleNew('po')">${esc(dbT('New purchase order','أمر شراء جديد'))}</button>`:''))}
    <div class="db-cards">${cards.join('')}</div>
    <div class="card db-quick"><div class="db-sh"><h3>${esc(dbT('Quick access','الوصول السريع'))}</h3><span class="muted">${esc(dbT('Every purchase section, with live counts','كل أقسام المشتريات مع أعدادها الحية'))}</span></div>
      <div class="db-quick-grid">${quick.map(([v,ic,l,n])=>`<button type="button" class="db-q" data-db-quick="${v}" onclick="go('${v}','${appOf[v]||'purchase'}')"><span class="db-qi">${ic}</span><span>${esc(l)}</span>${n!==''?`<em>${n}</em>`:''}</button>`).join('')}</div></div>
    <div class="db-grid">
      <div class="card"><div class="db-sh"><h3>${esc(dbT('Where the purchase money goes','أين تذهب أموال المشتريات'))}</h3><span class="muted">${esc(dbT('Spend by vendor in the period, excl. VAT','الإنفاق حسب المورد في الفترة، دون الضريبة'))} · ${dbMoney(vTot)}</span></div>
        ${vend.length?vend.map(([sid,v])=>dbBar(esc(supName(sid)||'—'),v,vMax,`${fmt(v)} · ${vTot>0?Math.round(v/vTot*100):0}%`)).join(''):`<p class="muted">${esc(dbT('No purchase orders in this period.','لا توجد أوامر شراء في هذه الفترة.'))}</p>`}
        <h4>${esc(dbT('PO billing status','حالة فوترة أوامر الشراء'))}</h4>
        ${Object.entries(DB_PO_ST).map(([k,st])=>{const xs=stCount(k);return dbBar(esc(dbT(st[0],st[1])),xs.length,stMax,`${xs.length} · ${fmt(dbSum(xs,dbPoNet))}`,`dbUi.purchase.tab='${k}';render()`,{grey:'#94a3b8',warn:'#e5a13a',ok:'#18794e'}[st[2]]);}).join('')}</div>
      <div class="card"><div class="db-sh"><h3>${esc(dbT('Needs attention','يحتاج انتباهاً'))}</h3></div>
        ${attention.map(([l,n,to])=>`<div class="st-priority-row st-clickable" role="button" tabindex="0" onclick="${to}" onkeydown="if(event.key==='Enter'){${to}}"><span>${esc(l)}</span><b class="${n?'warn':'good'}">${n}</b></div>`).join('')}</div>
    </div>
    <div class="card"><div class="db-sh"><h3>${esc(dbT('Recent purchase orders','أحدث أوامر الشراء'))}</h3>
      <div class="db-tabs">${tabs.map(x=>`<button type="button" class="${x===tab?'on':''}" onclick="dbUi.purchase.tab='${x[0]}';render()">${esc(dbT(x[1],x[2]))} <em>${pos.filter(x[3]).length}</em></button>`).join('')}</div>
      <label class="od-search">🔍<input type="search" value="${esc(u.q)}" placeholder="${esc(dbT('Search','بحث'))}" oninput="dbUi.purchase.q=this.value;dbRefresh(this)"></label></div>
      <table class="od-table" data-db-recent="purchase"><thead><tr><th>${esc(dbT('No.','الرقم'))}</th><th>${esc(dbT('Vendor','المورد'))}</th><th>${esc(dbT('Date','التاريخ'))}</th><th class="n">${esc(dbT('Net','الصافي'))}</th><th class="n">${esc(dbT('Billed','المفوتر'))}</th><th class="n">${esc(dbT('To bill','للفوترة'))}</th><th>${esc(dbT('Status','الحالة'))}</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
if(typeof VIEWS!=='undefined'){VIEWS.sdash=vSalesDashboard;VIEWS.pdash=vPurchaseDashboardV2;}
