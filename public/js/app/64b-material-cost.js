/* Material cost without physical stock (owner, 30 Dec 2026, "option 1"). A vendor bill puts a material into the
   product's inventory account; the customer invoice moves the cost of what it sells to cost of sales, taken from the
   actual vendor bill. No stock quantity or warehouse is involved. Bills posted before this change were booked straight
   to cost, so their goods are never costed a second time. Everything is derived from the posted documents: a credited
   invoice gives its cost back, and nothing on an issued document is rewritten. */
const mcT=(en,ar)=>ERPText.language==='ar'?ar:en;
const mcGuard=()=>S.invSettings?.costGuard==='warn'?'warn':'block';
const mcReversed=b=>!!(S.journal||[]).find(j=>j.id===b.jeId)?.reversedBy;
const mcItem=id=>(S.items||[]).find(i=>i.id===id);
const mcBase=(l,it)=>q4(Number(l.qty)*uomFactor(it,l.unit));
/* cost already taken from one bill line by invoices that still stand */
function mcUsed(billId,line){
  let qty=0,value=0;
  for(const i of S.invoices||[])if(!i.creditedBy)for(const c of i.costSources||[])if(c.billId===billId&&c.billLine===line){qty=q4(qty+c.qty);value=r2(value+c.value);}
  return {qty,value};
}
/* goods on older bills (already booked to cost) that no invoice has sold yet */
function mcOlderLeft(it){
  let bought=0,sold=0;const f=l=>q4(Number(l.qty)*uomFactorOr1(it,l.unit));
  for(const b of S.bills||[])if(!mcReversed(b))for(const l of b.lines||[])if(l.itemId===it.id&&!l.stockCost&&!l.physicalReceipt)bought+=f(l);
  for(const i of S.invoices||[])if(!i.creditedBy){
    for(const l of i.lines||[])if(l.itemId===it.id)sold+=f(l);
    for(const c of i.costSources||[])if(c.itemId===it.id)sold-=c.qty;
  }
  return q4(Math.max(0,bought-Math.max(0,sold)));
}
/* A job without access to a section cannot read or write its records (access-policy.js). */
const mcMay=(m,action)=>!window.ERPCloud?.active||ERPAccess.can(ERPCloud.state.user,m,action);
/* Which bills pay for this quantity: the purchase linked to the sales order first, then the latest purchase. */
function mcPlan(it,line,soId,date,pending){
  if(!mcMay('purchase','read'))throw new Error(mcT('A material invoice takes its cost from vendor bills, and your login cannot open Purchasing. Ask your manager.',
    'تكلفة فاتورة المواد تؤخذ من فواتير الموردين، وحسابك لا يملك صلاحية المشتريات. راجع مديرك.'));
  let left=mcBase(line,it);const sources=[];
  const linked=new Set((S.purchaseOrders||[]).filter(p=>soId&&p.soId===soId).map(p=>p.id));
  const layers=[];
  (S.bills||[]).forEach((b,n)=>{if(b.date>date||mcReversed(b))return;(b.lines||[]).forEach((l,i)=>{if(l.stockCost&&l.itemId===it.id)layers.push({b,l,i,n});});});
  layers.sort((x,y)=>(linked.has(y.b.poId)-linked.has(x.b.poId))||y.b.date.localeCompare(x.b.date)||y.n-x.n);
  for(const {b,l,i} of layers){
    if(left<=0.00001)break;
    const used=mcUsed(b.id,i),key=b.id+'|'+i,held=pending[key]||{qty:0,value:0};
    const room=q4(l.stockQty-used.qty-held.qty);if(room<=0.00001)continue;
    const qty=q4(Math.min(left,room)),taken=r2(used.value+held.value);
    // cumulative share, so the last invoice clears the bill line to the halala
    const value=r2(r2(l.net*(used.qty+held.qty+qty)/l.stockQty)-taken);
    pending[key]={qty:q4(held.qty+qty),value:r2(held.value+value)};
    sources.push({itemId:it.id,billId:b.id,billNo:b.no,billLine:i,supplierId:b.supplierId,billDate:b.date,qty,value,account:l.account});
    left=q4(left-qty);
  }
  if(left>0.00001){
    const k='older|'+it.id,older=q4(mcOlderLeft(it)-(pending[k]||0)),cover=Math.min(left,Math.max(0,older));
    pending[k]=q4((pending[k]||0)+cover);left=q4(left-cover);
  }
  if(left>0.00001&&mcGuard()==='block')throw new Error(mcT(
    `${it.name}: record the vendor bill first. ${left} ${it.unit||'EA'} has no purchase cost dated up to ${date}.`,
    `${it.name}: سجّل فاتورة المورد أولاً. الكمية ${left} ${it.unit||'EA'} بلا تكلفة شراء حتى تاريخ ${date}.`));
  return sources;
}
const mcBilledBy=billId=>(S.invoices||[]).filter(i=>!i.creditedBy&&(i.costSources||[]).some(c=>c.billId===billId));
function mcGuardBill(b){
  const by=b&&mcBilledBy(b.id);
  if(by&&by.length)throw new Error(mcT(`${b.no}: its material cost is on invoice ${by.map(i=>i.no).join(', ')}. Credit that invoice first.`,
    `${b.no}: تكلفة المواد مسجلة في الفاتورة ${by.map(i=>i.no).join('، ')}. أصدر إشعاراً دائناً لها أولاً.`));
}
/* The latest purchase price becomes the product's default purchase cost; each change is on the activity log. */
function mcRemember(bill){
  if(!mcMay('inventory','write'))return; // the product list belongs to Inventory
  for(const l of bill.lines||[]){const it=l.stockCost&&mcItem(l.itemId);if(!it)continue;const cost=r2(l.net/l.stockQty);
    if(cost!==Number(it.cost||0)){auditLog('product cost',it.code,`${it.name}: ${fmt(Number(it.cost)||0)} → ${fmt(cost)} (vendor bill ${bill.no})`);it.cost=cost;}}
}
if(typeof saveItem==='function'){const mcSaveBase=saveItem;saveItem=function(e){
  const before=new Map((S.items||[]).map(i=>[i.id,Number(i.cost)||0]));const out=mcSaveBase.apply(this,arguments);
  let changed=false;for(const i of S.items||[])if(before.has(i.id)&&before.get(i.id)!==(Number(i.cost)||0)){auditLog('product cost',i.code,`${i.name}: ${fmt(before.get(i.id))} → ${fmt(Number(i.cost)||0)} (corrected)`);changed=true;}
  if(changed)save();return out;};}
/* ---- history and reports: read only, from posted bills and invoices ---- */
const mcIsMat=id=>mcItem(id)?.type==='material';
const mcSupplier=id=>(S.suppliers||[]).find(x=>x.id===id)?.name||'—';
const mcCustomer=id=>(S.customers||[]).find(x=>x.id===id)?.name||'—';
function mcPurchases(){return (S.bills||[]).filter(b=>!mcReversed(b)).flatMap(b=>(b.lines||[]).filter(l=>mcIsMat(l.itemId)).map(l=>({date:b.date,no:b.no,party:mcSupplier(b.supplierId),itemId:l.itemId,qty:Number(l.qty),unit:l.unit||'',price:Number(l.price),amount:r2(l.net??l.qty*l.price)})));}
function mcSales(){return (S.invoices||[]).filter(i=>!i.creditedBy).flatMap(i=>{
  const left=[...(i.costSources||[])];
  return (i.lines||[]).filter(l=>mcIsMat(l.itemId)).map(l=>{const amount=r2(l.net??l.qty*l.price),mine=left.filter(c=>c.itemId===l.itemId);
    // the cost of a product is shown once when it is on two lines of one invoice
    for(const c of mine)left.splice(left.indexOf(c),1);const cost=r2(mine.reduce((n,c)=>n+c.value,0));
    return {date:i.date,no:i.no,party:mcCustomer(i.customerId),itemId:l.itemId,qty:Number(l.qty),unit:l.unit||'',price:Number(l.price),amount,cost};});});}
function mcSum(rows,key,label,keys){const m=new Map();for(const r of rows){const k=key(r),a=m.get(k)||{name:label(r),...Object.fromEntries(keys.map(x=>[x,0]))};for(const x of keys)a[x]=r2(a[x]+(r[x]||0));m.set(k,a);}return [...m.values()].sort((a,b)=>b.amount-a.amount);}
const mcName=id=>{const i=mcItem(id);return i?`${i.code} · ${i.name}`:'—';};
const MC_REPORTS={
  purchases:['Purchase history','سجل المشتريات'],sales:['Sales history','سجل المبيعات'],vendors:['Purchases by vendor','المشتريات حسب المورد'],
  customers:['Sales by customer','المبيعات حسب العميل'],profit:['Profit by product','الربح حسب المنتج'],cogs:['Cost of goods sold','تكلفة البضاعة المباعة'],account:['Inventory account movements','حركة حساب المخزون']};
function mcReport(kind,from,to){
  const inside=r=>(!from||r.date>=from)&&(!to||r.date<=to);
  const h=(...x)=>x.map(([en,ar,num])=>({t:mcT(en,ar),num:!!num}));
  const D=['Date','التاريخ'],P=['Product','المنتج'],Q=['Quantity','الكمية',1],A=['Amount','المبلغ',1],C=['Cost','التكلفة',1],R=['Profit','الربح',1];
  if(kind==='purchases')return {head:h(D,['Bill','فاتورة المورد'],['Vendor','المورد'],P,Q,['Unit cost','تكلفة الوحدة',1],A),rows:mcPurchases().filter(inside).map(r=>[r.date,r.no,r.party,mcName(r.itemId),r.qty,r.price,r.amount])};
  if(kind==='sales')return {head:h(D,['Invoice','الفاتورة'],['Customer','العميل'],P,Q,['Unit price','سعر الوحدة',1],A),rows:mcSales().filter(inside).map(r=>[r.date,r.no,r.party,mcName(r.itemId),r.qty,r.price,r.amount])};
  if(kind==='vendors')return {head:h(['Vendor','المورد'],P,Q,A),rows:mcSum(mcPurchases().filter(inside),r=>r.party+'|'+r.itemId,r=>[r.party,mcName(r.itemId)],['qty','amount']).map(r=>[...r.name,r.qty,r.amount])};
  if(kind==='customers')return {head:h(['Customer','العميل'],P,Q,A),rows:mcSum(mcSales().filter(inside),r=>r.party+'|'+r.itemId,r=>[r.party,mcName(r.itemId)],['qty','amount']).map(r=>[...r.name,r.qty,r.amount])};
  if(kind==='profit')return {head:h(P,Q,['Sales','المبيعات',1],C,R),rows:mcSum(mcSales().filter(inside),r=>r.itemId,r=>mcName(r.itemId),['qty','amount','cost']).map(r=>[r.name,r.qty,r.amount,r.cost,r2(r.amount-r.cost)])};
  if(kind==='cogs')return {head:h(D,['Invoice','الفاتورة'],P,['Vendor bill','فاتورة المورد'],Q,C),rows:(S.invoices||[]).filter(i=>!i.creditedBy&&inside(i)).flatMap(i=>(i.costSources||[]).map(c=>[i.date,i.no,mcName(c.itemId),c.billNo,c.qty,c.value]))};
  const accounts=new Set((S.items||[]).filter(i=>i.type==='material'&&i.inventoryAccount).map(i=>i.inventoryAccount));let bal=0;
  const lines=(S.journal||[]).flatMap(j=>(j.lines||[]).filter(l=>accounts.has(String(l.account))).map(l=>({date:j.date,no:j.id,memo:j.memo||'',account:l.account,debit:Number(l.debit)||0,credit:Number(l.credit)||0}))).sort((a,b)=>a.date.localeCompare(b.date));
  const rows=lines.map(l=>{bal=r2(bal+l.debit-l.credit);return [l.date,l.no,l.account,l.memo,l.debit,l.credit,bal];}).filter(r=>inside({date:r[0]}));
  return {head:h(D,['Entry','القيد'],['Account','الحساب'],['Description','البيان'],['Debit','مدين',1],['Credit','دائن',1],['Balance','الرصيد',1]),rows};
}
const mcTable=r=>`<table class="data"><tr>${r.head.map(c=>`<th${c.num?' class="n"':''}>${esc(c.t)}</th>`).join('')}</tr>${r.rows.map(x=>`<tr>${x.map((v,i)=>r.head[i].num?`<td class="n">${fmt(v)}</td>`:`<td><bdi>${esc(String(v??''))}</bdi></td>`).join('')}</tr>`).join('')||`<tr><td colspan="${r.head.length}" class="muted">${esc(mcT('Nothing yet.','لا توجد بيانات بعد.'))}</td></tr>`}</table>`;
const mcState=()=>ui.mcRep||(ui.mcRep={kind:'purchases',from:'',to:''});
function mcSet(k,v){mcState()[k]=v;render();}
function mcExport(){
  const s=mcState(),r=mcReport(s.kind,s.from,s.to);
  const cell=v=>{const t=String(v??'');return '"'+(/^[=+\-@]/.test(t)&&typeof v!=='number'?"'":'')+t.replace(/"/g,'""')+'"';};
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+[r.head.map(c=>c.t),...r.rows].map(x=>x.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  a.download=`material-${s.kind}-${today()}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
if(typeof VIEWS!=='undefined')VIEWS.invrep=function(){
  const s=mcState();
  return `<h2>${esc(mcT('Material reports','تقارير المواد'))}</h2><div class="card"><div class="grid">
    <label>${esc(mcT('Report','التقرير'))}<select onchange="mcSet('kind',this.value)">${Object.entries(MC_REPORTS).map(([k,[en,ar]])=>`<option value="${k}" ${s.kind===k?'selected':''}>${esc(mcT(en,ar))}</option>`).join('')}</select></label>
    <label>${esc(mcT('From','من'))}<input type="date" value="${esc(s.from)}" onchange="mcSet('from',this.value)"></label>
    <label>${esc(mcT('To','إلى'))}<input type="date" value="${esc(s.to)}" onchange="mcSet('to',this.value)"></label></div>
    <div class="actions"><button type="button" class="ghost" onclick="mcExport()">${esc(mcT('Export Excel (CSV)','تصدير Excel (CSV)'))}</button></div>
    ${mcTable(mcReport(s.kind,s.from,s.to))}</div>`;
};
/* the product record: what was bought and sold, with its cost */
function mcProductTab(id){
  const only=kind=>{const r=mcReport(kind,'','');r.rows=r.rows.filter(x=>x[3]===mcName(id));return r;};
  return `<h4>${esc(mcT('Purchases','المشتريات'))}</h4>${mcTable(only('purchases'))}<h4>${esc(mcT('Sales','المبيعات'))}</h4>${mcTable(only('sales'))}`;
}
