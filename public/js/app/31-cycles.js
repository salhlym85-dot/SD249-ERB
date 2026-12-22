/* ---------- Business cycles: one screen per cycle ----------
   Each cycle (sales, purchasing, expenses, payments, approvals) has one screen. Its stages are shown as a
   connected flow at the top; every stage opens inside the same cycle screen, so the user follows one document
   chain instead of jumping between many menu items. The stage screens themselves are the existing screens:
   no posting, approval or permission rule is duplicated here. */
const cyT=(en,ar)=>(document.documentElement?.lang||globalThis.ERPText?.language)==='ar'?ar:en;
const cyN=v=>Number(v)||0;
const cyArr=k=>Array.isArray(S?.[k])?S[k]:[];
const cyFn=name=>typeof globalThis[name]==='function'?globalThis[name]:null;
const cyLive=d=>!!d&&!['cancelled','rejected','void'].includes(d.status);
const cyMoney=v=>typeof fmt==='function'?fmt(cyN(v)):cyN(v).toFixed(2);
const cySafe=(f,fallback=0)=>{try{return f();}catch{return fallback;}};

/* ---- open-item rules per stage (what still needs someone to act) ---- */
const cyInvOut=i=>cySafe(()=>invCalc(i).out,0);
const cyBillOut=b=>Math.max(0,Math.round((cyN(b.total)-cyN(b.paid))*100)/100);
const cySoReady=so=>cySafe(()=>(so.lines||[]).reduce((n,l)=>n+wfReadySales(so,l),0),0);
const cySoOpenQty=so=>(so.lines||[]).some(l=>cyN(l.invoicedQty)+1e-9<cyN(l.qty));
const cyPoReady=po=>cySafe(()=>(po.lines||[]).reduce((n,l)=>n+wfReadyPurchase(po,l),0),0);
const cyPoReceived=(po,l)=>cySafe(()=>g1PoLineReceived(l.id),0)+cySafe(()=>wfSupplierEvidence(po,l),0);
const cyPoToReceive=po=>wfConfirmed?.(po)&&(po.lines||[]).some(l=>cyPoReceived(po,l)+1e-9<cyN(l.qty));
const cyQtConverted=q=>cyArr('salesOrders').some(s=>s.quotationId===q.id&&cyLive(s))||cyArr('customerPos').some(c=>c.quotationId===q.id&&cyLive(c));
const cyOpen={
 crm:()=>cyArr('leads').filter(l=>!/won|lost|closed|cancel/i.test(String(l.stage||l.status||''))),
 qt:()=>cyArr('quotations').filter(q=>['draft','review','sent'].includes(q.status||'draft')&&!cyQtConverted(q)),
 cpo:()=>cyArr('customerPos').filter(c=>cyLive(c)&&!cyArr('salesOrders').some(s=>s.cpoId===c.id&&cyLive(s))),
 so:()=>cyArr('salesOrders').filter(s=>s.status==='draft'),
 dnote:()=>cyArr('deliveryNotes').filter(d=>!['delivered','pod','cancelled'].includes(cySafe(()=>g1DnSt(d),d.status))),
 cts:()=>cyArr('customerTimesheets').filter(t=>['draft','review'].includes(t.status)),
 toinv:()=>cyArr('salesOrders').filter(s=>cySoReady(s)>0),
 inv:()=>cyArr('invoices').filter(i=>cyInvOut(i)>0.005),
 payin:()=>cyArr('payments').filter(p=>p.kind==='in'&&cySafe(()=>pmFree(p),0)>0.005),
 prf:()=>cyArr('purchaseRequests').filter(r=>['draft','submitted','approved'].includes(r.status)),
 rfq:()=>cyArr('rfqs').filter(r=>cyLive(r)&&r.status!=='closed'&&!(r.poIds||[]).length),
 po:()=>cyArr('purchaseOrders').filter(p=>['draft','review'].includes(p.status)),
 grn:()=>cyArr('purchaseOrders').filter(cyPoToReceive),
 sts:()=>cyArr('supplierTimesheets').filter(t=>['draft','review'].includes(t.status)),
 tobill:()=>cyArr('purchaseOrders').filter(p=>cyPoReady(p)>0),
 bill:()=>cyArr('bills').filter(b=>cyBillOut(b)>0.005),
 payreq:()=>cyArr('payRequests').filter(r=>!r.paymentId&&!['paid','cancelled','void'].includes(r.status)),
 payout:()=>cyArr('payments').filter(p=>p.kind==='out'&&cySafe(()=>pmFree(p),0)>0.005),
 hrexp:()=>cyArr('employeeExpenses').filter(x=>x.status!=='rejected'&&!x.paid),
 vouch:()=>[],
 financeops:()=>[],
 je:()=>cyArr('jeDrafts')
};

/* ---- the cycles ---- */
const CYCLES={
 sales:{flow:'sflow',home:['sales'],en:'Sales cycle',ar:'دورة المبيعات',
  intro:['From the first enquiry to the customer’s payment. Each step opens below without leaving this screen.','من أول استفسار حتى تحصيل المبلغ من العميل. كل مرحلة تفتح هنا دون مغادرة الشاشة.'],
  stages:[['crm','Leads','الفرص'],['qt','Quotations','عروض الأسعار'],['cpo','Customer POs','أوامر شراء العملاء'],['so','Sales orders','أوامر البيع'],['dnote','Deliveries','التسليم'],['cts','Timesheets','ساعات العمل'],['toinv','To invoice','جاهز للفوترة'],['inv','Invoices','الفواتير'],['payin','Receipts','التحصيل']]},
 purchase:{flow:'pflow',home:['purchase'],en:'Purchasing cycle',ar:'دورة المشتريات',
  intro:['From the internal request to paying the supplier.','من الطلب الداخلي حتى سداد المورد.'],
  stages:[['prf','Requests','طلبات الشراء'],['rfq','RFQs','طلبات عروض الأسعار'],['po','Purchase orders','أوامر الشراء'],['grn','Receipts','الاستلام'],['sts','Supplier timesheets','ساعات الموردين'],['tobill','To bill','جاهز للفوترة'],['bill','Vendor bills','فواتير الموردين'],['payout','Payments','السداد']]},
 expenses:{flow:'xflow',home:['accounting','hr'],en:'Expenses cycle',ar:'دورة المصروفات',
  intro:['Employee expense claims and supplier expense bills: submit, approve, post and pay.','مطالبات مصروفات الموظفين وفواتير مصروفات الموردين: تقديم، اعتماد، ترحيل، ثم سداد.'],
  stages:[['hrexp','Expense claims','مطالبات المصروفات'],['bill','Expense bills','فواتير المصروفات'],['payout','Payments','السداد'],['vouch','Vouchers','السندات']]},
 payments:{flow:'tflow',home:['accounting'],en:'Payments cycle',ar:'دورة الدفع والتحصيل',
  intro:['Payment requests, supplier payments, customer receipts and bank reconciliation in one place.','طلبات الدفع وسداد الموردين وتحصيل العملاء ومطابقة البنك في مكان واحد.'],
  stages:[['payout','Supplier payments','سداد الموردين'],['payin','Customer receipts','تحصيل العملاء'],['vouch','Vouchers','السندات'],['financeops','Bank & reconciliation','البنك والمطابقة']]},
 approvals:{flow:'apflow',home:[],en:'Approvals',ar:'الاعتمادات',
  intro:['Everything waiting for your approval, from every cycle. Approve here or open the document.','كل ما ينتظر اعتمادك من جميع الدورات. اعتمد من هنا أو افتح المستند.'],
  stages:[]}
};
const CY_HOME_FLOW={sales:'sales',purchase:'purchase',accounting:'payments',hr:'expenses'};
const cyFlowKey=v=>Object.keys(CYCLES).find(k=>CYCLES[k].flow===v)||null;

/* Which cycle frames the current screen: the one the user opened, otherwise the workspace's own cycle. */
function cyCurrent(v){
 const app=typeof appOfView==='function'?appOfView(v):null;
 if(ui.cycleApp!==app){ui.cycle=null;ui.cycleApp=app;}
 const flow=cyFlowKey(v);if(flow){ui.cycle=flow;return flow;}
 const inside=k=>k&&CYCLES[k]?.stages.some(s=>s[0]===v);
 if(inside(ui.cycle))return ui.cycle;
 const home=Object.keys(CYCLES).find(k=>CYCLES[k].home.includes(app)&&inside(k));
 return home||null;
}
function cyGo(v,cycle){if(cycle)ui.cycle=cycle;go(v,ui.app);}

/* ---- the flow bar shown on top of every stage of a cycle ---- */
function cyBar(k,current){
 const c=CYCLES[k];
 const stages=c.stages.filter(([v])=>canView(v));
 const step=(v,label,count,extra='')=>`<li><button type="button" class="cy-step${v===current?' on':''}${count?' due':''}" onclick="cyGo('${v}','${k}')"${v===current?' aria-current="step"':''}><span class="cy-label">${esc(label)}</span>${count===null?'':`<span class="cy-count" title="${esc(cyT('Waiting for action','بانتظار إجراء'))}">${count}</span>`}${extra}</button></li>`;
 const pending=cyApprovalCount();
 return `<section class="cy-shell" aria-label="${esc(cyT(c.en,c.ar))}">
  <div class="cy-head"><div><span class="cy-kicker">${esc(cyT('Cycle','الدورة'))}</span><h2 class="cy-title">${esc(cyT(c.en,c.ar))}</h2><p class="cy-intro">${esc(cyT(...c.intro))}</p></div>
   <div class="cy-tools">${k!=='approvals'&&canView('apflow')?`<button type="button" class="ghost" onclick="cyGo('apflow','approvals')">${esc(cyT('Approvals','الاعتمادات'))}${pending?` <b class="cy-badge">${pending}</b>`:''}</button>`:''}${window.ERPCloud?.active&&typeof openRequests==='function'&&['payments','expenses','purchase'].includes(k)?`<button type="button" class="ghost" onclick="openRequests()">${esc(cyT('Payment requests (PRF)','طلبات الدفع'))}</button>`:''}</div></div>
  ${stages.length?`<ol class="cy-flow">${step(c.flow,cyT('Overview','نظرة عامة'),null)}${stages.map(([v,en,ar])=>step(v,cyT(en,ar),cyOpen[v]?cyOpen[v]().length:null)).join('')}</ol>`:''}
 </section>`;
}

/* ---- shared table helpers ---- */
const cyStore={};
function cyTable(id,head,rows,empty){
 cyStore[id]={head,rows:rows.map(r=>r.cells)};
 const q=(ui.cyQuery?.[id]||'').toLowerCase();
 const shown=q?rows.filter(r=>r.cells.join(' ').toLowerCase().includes(q)):rows;
 return `<div class="cy-tablebar"><input type="search" class="cy-search" placeholder="${esc(cyT('Search…','بحث…'))}" value="${esc(ui.cyQuery?.[id]||'')}" oninput="cySearch('${id}',this.value)" aria-label="${esc(cyT('Search','بحث'))}"><span class="cy-tablebtns"><button type="button" class="ghost" onclick="cyExport('${id}')">${esc(cyT('Export CSV','تصدير CSV'))}</button><button type="button" class="ghost" onclick="cyPrint('${id}')">${esc(cyT('Print / PDF','طباعة / PDF'))}</button></span></div>
 <div class="cy-scroll"><table class="data cy-table" data-cy="${id}"><thead><tr>${head.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${shown.map(r=>`<tr data-state="${r.state||''}">${r.html.map((c,i)=>`<td data-label="${esc(head[i])}">${c}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${head.length}" class="muted">${esc(empty)}</td></tr>`}</tbody></table></div>`;
}
let cySearchTimer;
function cySearch(id,value){(ui.cyQuery||(ui.cyQuery={}))[id]=value;clearTimeout(cySearchTimer);cySearchTimer=setTimeout(()=>{render();const el=document.querySelector(`table[data-cy="${id}"]`)?.closest('.card')?.querySelector('.cy-search');if(el){el.focus();el.setSelectionRange(el.value.length,el.value.length);}},250);}
function cyExport(id){const t=cyStore[id];if(!t)return;const q=v=>'"'+String(v??'').replace(/^(?=\s*[=+@-])/,"'").replace(/"/g,'""')+'"';
 const blob=new Blob(['\ufeff',...[t.head,...t.rows].map(r=>r.map(q).join(',')+'\r\n')],{type:'text/csv;charset=utf-8'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='Sumou-'+id+'-'+today()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);}
function cyPrint(id){const t=cyStore[id];if(!t||typeof reportPrint!=='function')return;reportPrint('<h2>'+esc(S.company?.nameEn||'')+' · '+esc(document.querySelector(`table[data-cy="${id}"]`)?.closest('.card')?.querySelector('h3')?.textContent||id)+'</h2><table><thead><tr>'+t.head.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+t.rows.map(r=>'<tr>'+r.map(c=>'<td>'+esc(String(c??''))+'</td>').join('')+'</tr>').join('')+'</tbody></table>');}
const cyStep=(label,v,cycle,kind='')=>canView(v)?`<button type="button" class="cy-next ${kind}" onclick="cyGo('${v}','${cycle}')">${esc(label)} ›</button>`:`<span class="muted">${esc(label)}</span>`;
const cyDone=()=>`<span class="pill paid">${esc(cyT('Completed','مكتملة'))}</span>`;
const cyKpis=list=>`<div class="kpis cy-kpis">${list.map(([l,v,sub,go,cycle])=>`<button type="button" class="kpi cy-kpi" ${go?`onclick="cyGo('${go}','${cycle}')"`:'disabled'}><span>${esc(l)}</span><b>${v}</b>${sub?`<small>${esc(sub)}</small>`:''}</button>`).join('')}</div>`;
const cyPartyName=(list,id)=>esc((S[list]||[]).find(x=>x.id===id)?.name||id||'—');

/* ---- Sales cycle overview: one row per order, following it to cash ---- */
function vSalesFlow(){
 const k='sales';
 const orders=cyArr('salesOrders').filter(cyLive).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.no).localeCompare(String(a.no)));
 const rows=orders.map(so=>{
  const invs=cyArr('invoices').filter(i=>i.soId===so.id&&!i.creditedBy);
  const invoiced=invs.reduce((n,i)=>n+cyN(i.total),0),outstanding=invs.reduce((n,i)=>n+cyInvOut(i),0),collected=invoiced-outstanding;
  const dns=cyArr('deliveryNotes').filter(d=>d.soId===so.id&&cySafe(()=>g1DnSt(d),'')!=='cancelled'),ts=cyArr('customerTimesheets').filter(t=>t.soId===so.id&&cyLive(t));
  const service=so.kind==='service';
  let next,state='open';
  if(so.status==='draft')next=cyStep(cyT('Confirm order','تأكيد الأمر'),'so',k);
  else if(cySoReady(so)>0)next=cyStep(cyT('Create invoice','إصدار فاتورة'),'toinv',k,'go');
  else if(cySoOpenQty(so))next=cyStep(service?cyT('Record timesheet','تسجيل ساعات العمل'):cyT('Deliver','تسليم'),service?'cts':'dnote',k);
  else if(outstanding>0.005)next=cyStep(cyT('Collect payment','تحصيل المبلغ'),'payin',k,'go');
  else{next=cyDone();state='done';}
  const cust=cyPartyName('customers',so.customerId);
  return {state,cells:[so.no,so.date,(S.customers||[]).find(x=>x.id===so.customerId)?.name||'',so.quotationNo||'',so.cpoNo||'',service?ts.length+' TS':dns.length+' DN',cyN(so.total).toFixed(2),invoiced.toFixed(2),collected.toFixed(2),outstanding.toFixed(2)],
   html:[`<b>${esc(so.no)}</b><small>${esc(so.date||'')}</small>`,cust,esc(so.quotationNo||'—'),esc(so.cpoNo||'—'),service?`${ts.length} ${esc(cyT('timesheet(s)','كشف ساعات'))}`:`${dns.length} ${esc(cyT('delivery note(s)','إشعار تسليم'))}`,
    `<span class="n">${cyMoney(so.total)}</span>`,`<span class="n">${cyMoney(invoiced)}</span>`,`<span class="n">${cyMoney(collected)}</span>`,`<span class="n ${outstanding>0.005?'bad':''}">${cyMoney(outstanding)}</span>`,next]};
 });
 const filter=ui.cyFilter?.sales||'open';
 const shown=filter==='all'?rows:rows.filter(r=>filter==='done'?r.state==='done':r.state!=='done');
 const quotes=cyOpen.qt().slice().reverse().map(q=>({cells:[q.no,q.date,(S.customers||[]).find(x=>x.id===q.customerId)?.name||'',q.status||'draft',cyN(q.total).toFixed(2)],
  html:[`<b>${esc(q.no)}</b><small>${esc(q.date||'')}</small>`,cyPartyName('customers',q.customerId),`<span class="pill ${q.status==='review'?'partial':'open'}">${esc(cyT(q.status==='review'?'Waiting approval':q.status==='sent'?'Sent':'Draft',q.status==='review'?'بانتظار الاعتماد':q.status==='sent'?'مرسل':'مسودة'))}</span>`,`<span class="n">${cyMoney(q.total)}</span>`,cyStep(q.status==='review'?cyT('Approve','اعتماد'):cyT('Customer PO / order','أمر العميل / البيع'),q.status==='review'?'apflow':'cpo',q.status==='review'?'approvals':k)]}));
 const ready=cyOpen.toinv().reduce((n,s)=>n+cySafe(()=>(s.lines||[]).reduce((m,l)=>m+wfReadySales(s,l)*cyN(l.price),0),0),0);
 const receivable=cyArr('invoices').reduce((n,i)=>n+cyInvOut(i),0);
 return `<div class="card cy-card">${cyKpis([
  [cyT('Open quotations','عروض أسعار مفتوحة'),cyOpen.qt().length,cyMoney(cyOpen.qt().reduce((n,q)=>n+cyN(q.total),0))+' SAR','qt',k],
  [cyT('Orders to confirm','أوامر بانتظار التأكيد'),cyOpen.so().length,'','so',k],
  [cyT('Ready to invoice','جاهز للفوترة'),cyOpen.toinv().length,cyMoney(ready)+' SAR '+cyT('excl. VAT','قبل الضريبة'),'toinv',k],
  [cyT('To collect','بانتظار التحصيل'),cyOpen.inv().length,cyMoney(receivable)+' SAR','inv',k]])}</div>
 <div class="card cy-card"><div class="cy-cardhead"><h3>${esc(cyT('Orders and where each one stands','أوامر البيع ومرحلة كل أمر'))}</h3>${cyFilterTabs('sales',filter)}</div>
 ${cyTable('sales-orders',[cyT('Order','الأمر'),cyT('Customer','العميل'),cyT('Quotation','العرض'),cyT('Customer PO','أمر العميل'),cyT('Delivery / timesheets','التسليم / الساعات'),cyT('Order total','قيمة الأمر'),cyT('Invoiced','المفوتر'),cyT('Collected','المحصّل'),cyT('Outstanding','المتبقي'),cyT('Next step','الخطوة التالية')],shown,cyT('No sales orders in this view','لا توجد أوامر بيع'))}</div>
 <div class="card cy-card"><h3>${esc(cyT('Quotations not yet ordered','عروض أسعار لم تتحول لأوامر'))}</h3>${cyTable('sales-quotes',[cyT('Quotation','العرض'),cyT('Customer','العميل'),cyT('Status','الحالة'),cyT('Total','الإجمالي'),cyT('Next step','الخطوة التالية')],quotes,cyT('No open quotations','لا توجد عروض مفتوحة'))}</div>`;
}
function cyFilterTabs(key,cur){return `<div class="cy-filter" role="group">${[['open',cyT('In progress','قيد التنفيذ')],['done',cyT('Completed','المكتملة')],['all',cyT('All','الكل')]].map(([v,l])=>`<button type="button" class="${cur===v?'':'ghost'}" aria-pressed="${cur===v}" onclick="(ui.cyFilter||(ui.cyFilter={}))['${key}']='${v}';render()">${esc(l)}</button>`).join('')}</div>`;}

/* ---- Purchasing cycle overview ---- */
function vPurchaseFlow(){
 const k='purchase';
 const pos=cyArr('purchaseOrders').filter(cyLive).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.no).localeCompare(String(a.no)));
 const rows=pos.map(po=>{
  const bills=cyArr('bills').filter(b=>b.poId===po.id),billed=bills.reduce((n,b)=>n+cyN(b.total),0),due=bills.reduce((n,b)=>n+cyBillOut(b),0);
  const req=cyArr('purchaseRequests').find(r=>(r.poIds||[]).includes(po.id)||(po.rfqId&&r.rfqId===po.rfqId));
  const grns=cyArr('poReceipts').filter(g=>g.poId===po.id).length,sts=cyArr('supplierTimesheets').filter(t=>t.poId===po.id&&cyLive(t)).length;
  let next,state='open';
  const fullyBilled=(po.lines||[]).every(l=>cyN(l.billedQty)+1e-9>=cyN(l.qty));
  if(['draft','review'].includes(po.status))next=cyStep(po.status==='review'?cyT('Approve PO','اعتماد الأمر'):cyT('Submit PO','إرسال للاعتماد'),po.status==='review'?'apflow':'po',po.status==='review'?'approvals':k);
  else if(cyPoReady(po)>0)next=cyStep(cyT('Enter bill','تسجيل الفاتورة'),'tobill',k,'go');
  else if(fullyBilled&&due>0.005)next=cyStep(cyT('Pay supplier','سداد المورد'),'payout',k,'go');
  else if(cyPoToReceive(po))next=cyStep(cyT('Receive','استلام'),sts||!grns&&(po.lines||[]).every(l=>/HR|HOUR|DAY|MONTH|MO|H|D/i.test(String(l.unit||'')))?'sts':'grn',k);
  else if(due>0.005)next=cyStep(cyT('Pay supplier','سداد المورد'),'payout',k,'go');
  else{next=cyDone();state='done';}
  return {state,cells:[po.no,po.date,(S.suppliers||[]).find(x=>x.id===po.supplierId)?.name||'',req?.no||'',po.rfqNo||'',grns+sts,cyN(po.total).toFixed(2),billed.toFixed(2),(billed-due).toFixed(2),due.toFixed(2)],
   html:[`<b>${esc(po.no)}</b><small>${esc(po.date||'')}</small>`,cyPartyName('suppliers',po.supplierId),esc(req?.no||'—'),esc(po.rfqNo||'—'),`${grns} ${esc(cyT('receipt(s)','استلام'))}${sts?` · ${sts} ${esc(cyT('timesheet(s)','كشف ساعات'))}`:''}`,
    `<span class="n">${cyMoney(po.total)}</span>`,`<span class="n">${cyMoney(billed)}</span>`,`<span class="n">${cyMoney(billed-due)}</span>`,`<span class="n ${due>0.005?'bad':''}">${cyMoney(due)}</span>`,next]};
 });
 const filter=ui.cyFilter?.purchase||'open';
 const shown=filter==='all'?rows:rows.filter(r=>filter==='done'?r.state==='done':r.state!=='done');
 const reqs=cyOpen.prf().slice().reverse().map(r=>({cells:[r.no,r.date,r.requestedBy||'',r.purpose||'',r.status],
  html:[`<b>${esc(r.no)}</b><small>${esc(r.date||'')}</small>`,esc(r.requestedBy||'—'),esc(r.purpose||'—'),`<span class="pill ${r.status==='approved'?'paid':r.status==='submitted'?'partial':'open'}">${esc(cyT({draft:'Draft',submitted:'Waiting approval',approved:'Approved'}[r.status]||r.status,{draft:'مسودة',submitted:'بانتظار الاعتماد',approved:'معتمد'}[r.status]||r.status))}</span>`,
   r.status==='approved'?cyStep(cyT('RFQ / purchase order','طلب عرض / أمر شراء'),'prf',k,'go'):r.status==='submitted'?cyStep(cyT('Approve','اعتماد'),'apflow','approvals'):cyStep(cyT('Submit','إرسال'),'prf',k)]}));
 const payable=cyArr('bills').reduce((n,b)=>n+cyBillOut(b),0);
 return `<div class="card cy-card">${cyKpis([
  [cyT('Open purchase requests','طلبات شراء مفتوحة'),cyOpen.prf().length,'','prf',k],
  [cyT('POs to approve','أوامر بانتظار الاعتماد'),cyOpen.po().length,'','po',k],
  [cyT('To receive','بانتظار الاستلام'),cyOpen.grn().length,'','grn',k],
  [cyT('Ready to bill','جاهز للفوترة'),cyOpen.tobill().length,'','tobill',k],
  [cyT('To pay','بانتظار السداد'),cyOpen.bill().length,cyMoney(payable)+' SAR','payout',k]])}</div>
 <div class="card cy-card"><div class="cy-cardhead"><h3>${esc(cyT('Purchase orders and where each one stands','أوامر الشراء ومرحلة كل أمر'))}</h3>${cyFilterTabs('purchase',filter)}</div>
 ${cyTable('purchase-orders',[cyT('PO','أمر الشراء'),cyT('Supplier','المورد'),cyT('Request','الطلب'),cyT('RFQ','طلب العرض'),cyT('Received','الاستلام'),cyT('PO total','قيمة الأمر'),cyT('Billed','المفوتر'),cyT('Paid','المسدد'),cyT('Due','المستحق'),cyT('Next step','الخطوة التالية')],shown,cyT('No purchase orders in this view','لا توجد أوامر شراء'))}</div>
 <div class="card cy-card"><h3>${esc(cyT('Purchase requests not yet ordered','طلبات شراء لم تتحول لأوامر'))}</h3>${cyTable('purchase-requests',[cyT('Request','الطلب'),cyT('Requested by','مقدم الطلب'),cyT('Purpose','الغرض'),cyT('Status','الحالة'),cyT('Next step','الخطوة التالية')],reqs,cyT('No open purchase requests','لا توجد طلبات مفتوحة'))}</div>`;
}

/* ---- Expenses cycle overview ---- */
function vExpenseFlow(){
 const k='expenses';
 const claims=cyArr('employeeExpenses').slice().reverse().map(x=>{
  const st=x.paid?'paid':x.status;
  const next=x.status==='draft'?cyStep(cyT('Continue','متابعة'),'hrexp',k,'go'):x.status==='submitted'?cyStep(cyT('Approve','اعتماد'),'apflow','approvals'):x.status==='approved'?cyStep(cyT('Post to ledger','ترحيل للقيود'),'hrexp',k,'go'):x.status==='posted'&&!x.paid?cyStep(cyT('Pay','سداد'),'hrexp',k,'go'):x.status==='rejected'?`<span class="pill over">${esc(cyT('Rejected','مرفوض'))}</span>`:cyDone();
  const name=cySafe(()=>empName(x.empId),x.empId);
  return {state:x.paid||x.status==='rejected'?'done':'open',cells:[x.date,name,x.description,x.category,cyN(x.amount).toFixed(2),st],
   html:[esc(x.date||''),esc(name||'—'),esc(x.description||''),esc(x.category||''),`<span class="n">${cyMoney(x.amount)}</span>`,`<span class="pill ${x.paid?'paid':x.status==='submitted'?'partial':'open'}">${esc(cyT({submitted:'Waiting approval',approved:'Approved',posted:'Posted',paid:'Paid',rejected:'Rejected'}[st]||st,{submitted:'بانتظار الاعتماد',approved:'معتمد',posted:'مرحّل',paid:'مدفوع',rejected:'مرفوض'}[st]||st))}</span>`,next]};
 });
 const expenseBills=cyArr('bills').filter(b=>!b.poId&&cyBillOut(b)>0.005).slice().sort((a,b)=>String(a.due||a.date).localeCompare(String(b.due||b.date))).map(b=>({cells:[b.no,b.date,b.due||'',(S.suppliers||[]).find(x=>x.id===b.supplierId)?.name||'',cyN(b.total).toFixed(2),cyBillOut(b).toFixed(2)],
  html:[`<b>${esc(b.no)}</b><small>${esc(b.date||'')}</small>`,`<span class="${(b.due||'')<today()?'bad':''}">${esc(b.due||'—')}</span>`,cyPartyName('suppliers',b.supplierId),`<span class="n">${cyMoney(b.total)}</span>`,`<span class="n bad">${cyMoney(cyBillOut(b))}</span>`,wfDocumentButton('requestBillPayment',b.id,cyT('Request payment','طلب سداد'))]}));
 const filter=ui.cyFilter?.expenses||'open';
 const shown=filter==='all'?claims:claims.filter(r=>filter==='done'?r.state==='done':r.state!=='done');
 return `<div class="card cy-card">${cyKpis([
  [cyT('Claims to approve','مطالبات بانتظار الاعتماد'),cyArr('employeeExpenses').filter(x=>x.status==='submitted').length,'','apflow','approvals'],
  [cyT('Approved, not posted','معتمدة غير مرحّلة'),cyArr('employeeExpenses').filter(x=>x.status==='approved').length,'','hrexp',k],
  [cyT('Posted, not paid','مرحّلة غير مدفوعة'),cyArr('employeeExpenses').filter(x=>x.status==='posted'&&!x.paid).length,'','hrexp',k],
  [cyT('Expense bills due','فواتير مصروفات مستحقة'),expenseBills.length,cyMoney(cyArr('bills').filter(b=>!b.poId).reduce((n,b)=>n+cyBillOut(b),0))+' SAR','payout',k]])}</div>
 <div class="card cy-card"><div class="cy-cardhead"><h3>${esc(cyT('Employee expense claims','مطالبات مصروفات الموظفين'))}</h3>${cyFilterTabs('expenses',filter)}</div>
 ${cyTable('expense-claims',[cyT('Date','التاريخ'),cyT('Employee','الموظف'),cyT('Description','البيان'),cyT('Category','التصنيف'),cyT('Amount','المبلغ'),cyT('Status','الحالة'),cyT('Next step','الخطوة التالية')],shown,cyT('No expense claims in this view','لا توجد مطالبات'))}</div>
 <div class="card cy-card"><h3>${esc(cyT('Supplier expense bills to pay (not linked to a PO)','فواتير مصروفات للموردين بانتظار السداد (غير مرتبطة بأمر شراء)'))}</h3>${cyTable('expense-bills',[cyT('Bill','الفاتورة'),cyT('Due','الاستحقاق'),cyT('Supplier','المورد'),cyT('Total','الإجمالي'),cyT('Outstanding','المتبقي'),cyT('Next step','الخطوة التالية')],expenseBills,cyT('No unpaid expense bills','لا توجد فواتير مصروفات مستحقة'))}</div>`;
}

/* ---- Payments cycle overview: what to pay, what to collect, cash position ---- */
function vPaymentsFlow(){
 const k='payments',t=today();
 const cash=cySafe(()=>{const m=sums(null,t);return reconciliationAccounts().reduce((n,j)=>n+balOf(m,j.account),0);},0);
 const pay=cyArr('bills').filter(b=>cyBillOut(b)>0.005).slice().sort((a,b)=>String(a.due||a.date).localeCompare(String(b.due||b.date))).map(b=>({cells:[b.no,b.due||b.date,(S.suppliers||[]).find(x=>x.id===b.supplierId)?.name||'',cyBillOut(b).toFixed(2)],
  html:[`<b>${esc(b.no)}</b>`,`<span class="${(b.due||b.date)<t?'bad':''}">${esc(b.due||b.date||'')}</span>`,cyPartyName('suppliers',b.supplierId),`<span class="n">${cyMoney(cyBillOut(b))}</span>`,cyStep(cyT('Pay','سداد'),'payout',k,'go')]}));
 const collect=cyArr('invoices').filter(i=>cyInvOut(i)>0.005).slice().sort((a,b)=>String(a.due||a.issueDate||a.date).localeCompare(String(b.due||b.issueDate||b.date))).map(i=>{const due=i.due||i.issueDate||i.date||'';return {cells:[i.no||i.irn||i.id,due,i.buyer?.name||(S.customers||[]).find(x=>x.id===i.customerId)?.name||'',cyInvOut(i).toFixed(2)],
  html:[`<b>${esc(i.no||i.irn||i.id)}</b>`,`<span class="${due<t?'bad':''}">${esc(due)}</span>`,esc(i.buyer?.name||(S.customers||[]).find(x=>x.id===i.customerId)?.name||'—'),`<span class="n">${cyMoney(cyInvOut(i))}</span>`,cyStep(cyT('Receive','تحصيل'),'payin',k,'go')]};});
 const overdue=a=>a.filter(r=>String(r.cells[1])<t).length;
 const prf=window.ERPCloud?.active&&typeof openRequests==='function'?`<div class="card cy-card cy-prf"><div><h3>${esc(cyT('Payment requests (PRF)','طلبات الدفع'))}</h3><p class="muted">${esc(cyT('Requester → checker → manager approval → the chosen officer pays. Approved requests appear under “Ready to pay”.','مقدم الطلب ← المراجع ← اعتماد الإدارة ← المنفذ المحدد يسدد. الطلبات المعتمدة تظهر في «جاهز للدفع».'))}</p></div><button type="button" onclick="openRequests()">${esc(cyT('Open payment requests','فتح طلبات الدفع'))}</button></div>`:'';
 return `<div class="card cy-card">${cyKpis([
  [cyT('Cash & bank','النقد والبنك'),cyMoney(cash),'SAR','financeops',k],
  [cyT('Bills to pay','فواتير للسداد'),pay.length,overdue(pay)+' '+cyT('overdue','متأخرة'),'payout',k],
  [cyT('Invoices to collect','فواتير للتحصيل'),collect.length,overdue(collect)+' '+cyT('overdue','متأخرة'),'payin',k]])}</div>${prf}
 <div class="cy-two"><div class="card cy-card"><h3>${esc(cyT('To pay, by due date','للسداد حسب الاستحقاق'))}</h3>${cyTable('pay-due',[cyT('Bill','الفاتورة'),cyT('Due','الاستحقاق'),cyT('Supplier','المورد'),cyT('Outstanding','المتبقي'),''],pay,cyT('Nothing to pay','لا يوجد ما يُسدد'))}</div>
 <div class="card cy-card"><h3>${esc(cyT('To collect, by due date','للتحصيل حسب الاستحقاق'))}</h3>${cyTable('collect-due',[cyT('Invoice','الفاتورة'),cyT('Due','الاستحقاق'),cyT('Customer','العميل'),cyT('Outstanding','المتبقي'),''],collect,cyT('Nothing to collect','لا يوجد ما يُحصّل'))}</div></div>`;
}

/* ---- Approvals inbox: every pending approval in one list, approve in place ---- */
function cyApprovalItems(){
 const out=[],can=(kind,from)=>cySafe(()=>docTransitionAllowed(kind,from,'approved'),false);
 const add=(type,ref,party,amount,date,approve,open,cycle)=>out.push({type,ref,party,amount,date,approve,open,cycle});
 if(canView('qt'))for(const q of cyArr('quotations').filter(q=>q.status==='review'))add(cyT('Quotation','عرض سعر'),q.no,(S.customers||[]).find(x=>x.id===q.customerId)?.name||'',q.total,q.date,can('qt','review')?['setDocStatus','qt',q.id,'approved']:null,'qt','sales');
 if(canView('po'))for(const p of cyArr('purchaseOrders').filter(p=>p.status==='review'))add(cyT('Purchase order','أمر شراء'),p.no,(S.suppliers||[]).find(x=>x.id===p.supplierId)?.name||'',p.total,p.date,can('po','review')?['setDocStatus','po',p.id,'approved']:null,'po','purchase');
 if(canView('prf'))for(const r of cyArr('purchaseRequests').filter(r=>r.status==='submitted'))add(cyT('Purchase request','طلب شراء'),r.no,r.requestedBy||'',(r.lines||[]).reduce((n,l)=>n+cyN(l.qty)*cyN(l.estPrice),0),r.date,typeof erpPrfSet==='function'?['erpPrfSet',r.id,'approved']:null,'prf','purchase');
 if(canView('sts'))for(const t of cySafe(()=>stsList(),cyArr('supplierTimesheets')).filter(t=>t.status==='review'))add(cyT('Supplier timesheet','كشف ساعات مورد'),t.no,(S.suppliers||[]).find(x=>x.id===t.supplierId)?.name||'',t.total||'',t.endDate||t.month||'',can('sts','review')?['setDocStatus','sts',t.id,'approved']:null,'sts','purchase');
 if(canView('cts'))for(const t of cyArr('customerTimesheets').filter(t=>t.status==='review'))add(cyT('Customer timesheet','كشف ساعات عميل'),t.no,(S.customers||[]).find(x=>x.id===t.customerId)?.name||'',t.total||'',t.endDate||'',null,'cts','sales');
 if(canView('hrexp')&&expenseManager())for(const x of cyArr('employeeExpenses').filter(x=>x.status==='submitted'))add(cyT('Expense claim','مطالبة مصروفات'),x.description||x.id,cySafe(()=>empName(x.empId),x.empId),x.amount,x.date,typeof approveHr43Expense==='function'?['approveHr43Expense',x.id]:null,'hrexp','expenses');
 if(canView('leave'))for(const l of cyArr('leaves').filter(l=>l.status==='requested'))add(cyT('Leave request','طلب إجازة'),l.id,cySafe(()=>empName(l.empId),l.empId),'',l.from,null,'leave','');
 if(canView('je'))for(const d of cyArr('jeDrafts'))add(cyT('Journal draft','مسودة قيد'),d.no||d.id,d.memo||'',(d.lines||[]).reduce((n,l)=>n+cyN(l.debit||l.dr),0),d.date,null,'je','');
 return out;
}
function cyApprovalCount(){return cySafe(()=>cyApprovalItems().filter(x=>x.approve).length,0)+(window.cyCloudPending||0);}
function vApprovalsFlow(){
 const items=cyApprovalItems();
 cyStore.approvalActions=items.map(x=>x.approve);
 const rows=items.map((x,i)=>({cells:[x.type,x.ref,x.party,x.amount===''?'':cyN(x.amount).toFixed(2),x.date],
  html:[esc(x.type),`<b>${esc(x.ref||'—')}</b>`,esc(x.party||'—'),x.amount===''?'—':`<span class="n">${cyMoney(x.amount)}</span>`,esc(x.date||''),`<span class="cy-actions">${x.approve?`<button type="button" onclick="cyApprove(${i})">${esc(cyT('Approve','اعتماد'))}</button>`:''}${canView(x.open)?`<button type="button" class="ghost" onclick="cyGo('${x.open}','${x.cycle}')">${esc(cyT('Open','فتح'))}</button>`:''}</span>`]}));
 const cloud=window.ERPCloud?.active&&typeof openRequests==='function'?`<div class="card cy-card cy-prf"><div><h3>${esc(cyT('Requests & payment requests','الطلبات وطلبات الدفع'))}</h3><p class="muted">${esc(cyT('Signed requests (PRF, services) are approved in their own panel so each approval carries the manager’s signature.','الطلبات الموقّعة (الدفع والخدمات) تُعتمد من لوحتها الخاصة ليُرفق توقيع المدير بكل اعتماد.'))}</p></div><button type="button" onclick="openRequests()">${esc(cyT('Open requests','فتح الطلبات'))}${window.cyCloudPending?` <b class="cy-badge">${window.cyCloudPending}</b>`:''}</button></div>`:'';
 if(window.ERPCloud?.active&&typeof fetch==='function')cyRefreshCloudPending();
 return cloud+`<div class="card cy-card"><h3>${esc(cyT('Waiting for approval','بانتظار الاعتماد'))} · ${items.length}</h3>
 ${cyTable('approvals',[cyT('Type','النوع'),cyT('Reference','المرجع'),cyT('Party / employee','الطرف / الموظف'),cyT('Amount','المبلغ'),cyT('Date','التاريخ'),cyT('Action','الإجراء')],rows,cyT('Nothing is waiting for approval','لا يوجد ما ينتظر الاعتماد'))}</div>`;
}
// Approval runs the document's own approve action, which checks permissions and records the audit entry.
const CY_APPROVERS=new Set(['setDocStatus','erpPrfSet','approveHr43Expense']);
function cyApprove(i){
 const [name,...args]=cyStore.approvalActions?.[i]||[];
 const fn=CY_APPROVERS.has(name)?cyFn(name):null;if(fn)fn(...args);
}
let cyCloudBusy=false;
async function cyRefreshCloudPending(){
 if(cyCloudBusy)return;cyCloudBusy=true;
 try{const r=await fetch('/api/requests?summary=1',{headers:{'X-ERP':'1'}});if(r.ok){const n=(await r.json()).pending||0;if(n!==window.cyCloudPending){window.cyCloudPending=n;if(view==='apflow')render();}}}catch{}
 finally{setTimeout(()=>{cyCloudBusy=false;},20000);}
}

/* ---- wiring: flow views, stage frames and simplified menus ---- */
Object.assign(VIEWS,{sflow:vSalesFlow,pflow:vPurchaseFlow,xflow:vExpenseFlow,tflow:vPaymentsFlow,apflow:vApprovalsFlow});
for(const v of new Set(Object.values(CYCLES).flatMap(c=>[c.flow,...c.stages.map(s=>s[0])]))){
 const inner=VIEWS[v];if(typeof inner!=='function')continue;
 VIEWS[v]=function(){const k=cyCurrent(v);return (k&&CYCLES[k].flow===v?cyBar(k,v):'')+inner.apply(this,arguments);};
}
{
 const stages=k=>new Set(CYCLES[k].stages.map(s=>s[0]));
 const slim=(app,k,label,keep)=>{const a=APPS[app];if(!a)return;const s=stages(k);const first=a.items.findIndex(([v])=>s.has(v));
  a.items=a.items.filter(([v])=>!s.has(v)||keep.includes(v));a.items.splice(Math.max(0,Math.min(first,a.items.length)),0,[CYCLES[k].flow,label]);a.items.push(['apflow','Approvals']);};
 slim('sales','sales','Sales cycle',[]);
 slim('purchase','purchase','Purchasing cycle',[]);
 if(APPS.hr){const i=APPS.hr.items.findIndex(([v])=>v==='hrexp');APPS.hr.items.splice(i<0?APPS.hr.items.length:i,i<0?0:1,['xflow','Expenses cycle']);APPS.hr.items.push(['apflow','Approvals']);}
 if(typeof ACC_MENU!=='undefined'){
  ACC_MENU.splice(1,0,{k:'cyc',l:'Cycles',items:[{h:'One screen per cycle'},{l:'Payments cycle',js:"ddGo('tflow')"},{l:'Expenses cycle',js:"cyGo('xflow','expenses')"},{l:'Approvals',js:"cyGo('apflow','approvals')"}]});
  if(typeof ACC_MENU_META!=='undefined')ACC_MENU_META.cyc=['check','Payments, expenses and approvals, each on one screen'];
 }
}
// The nav highlights the cycle while one of its stages is open.
const cyNavMark=()=>{const k=typeof view!=='undefined'?cyCurrent(view):null;if(!k)return;const flow=CYCLES[k].flow;document.querySelectorAll('#nav .menu button').forEach(b=>{if((b.getAttribute('onclick')||'').includes(`'${flow}'`))b.classList.add('on');});};
if(typeof MutationObserver==='function'&&document.getElementById?.('nav'))new MutationObserver(cyNavMark).observe(document.getElementById('nav'),{childList:true});
