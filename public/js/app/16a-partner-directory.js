/* Customers & vendors page: totals, balances from the ledger, filters, card/table views and pages. */
const partyViews={};
const partyL=(en,ar)=>ERPText.language==='ar'?ar:en;
function partyViewState(kind){
  return partyViews[kind]||(partyViews[kind]={view:'cards',q:'',status:'',city:'',terms:'',vat:'',tax:'',balance:'',sort:'name',size:12,page:1});
}
// Balances are ledger figures, so they are shown only to users who may read accounting.
const partyMoneyAllowed=()=>!window.ERPCloud?.active||ERPAccess.can(ERPCloud.state.user,'accounting');
// One pass over the journal: balance (same accounts as the party ledger) and last transaction date.
function partyLedgerSummary(kind){
  const codes=new Set(kind==='cust'?['1200','1210','2290']:[...payableCodes(),'1450']),out=new Map();
  for(const j of S.journal)for(const l of j.lines||[]){
    const id=l.partner||l.partnerId;if(!id)continue;
    const row=out.get(id)||{balance:0,last:''};
    if(codes.has(String(l.account))){row.balance+=(Number(l.debit||0)-Number(l.credit||0))*(kind==='cust'?1:-1);if(j.date>row.last)row.last=j.date;}
    out.set(id,row);
  }
  for(const row of out.values())row.balance=r2(row.balance);
  return out;
}
// Filters, sorts and pages plain row data; used for the first drawing and for live changes.
function partyPick(rows,v){
  const q=v.q.trim().toLowerCase();
  const found=rows.filter(r=>(!q||r.text.includes(q))&&(!v.status||r.status===v.status)&&(!v.city||r.city===v.city)&&
    (v.terms===''||r.terms===v.terms)&&(!v.vat||r.vat===v.vat)&&(!v.tax||r.tax===v.tax)&&(!v.balance||(v.balance==='open')===(Math.abs(Number(r.balance))>0.005)));
  const byName=(a,b)=>a.name.localeCompare(b.name);
  found.sort(v.sort==='balance'?(a,b)=>Number(b.balance)-Number(a.balance)||byName(a,b):v.sort==='last'?(a,b)=>b.last.localeCompare(a.last)||byName(a,b):byName);
  const pages=Math.max(1,Math.ceil(found.length/v.size));v.page=Math.min(Math.max(1,v.page),pages);
  return {found,pages,ids:found.slice((v.page-1)*v.size,v.page*v.size).map(r=>r.id)};
}
const partyPagerText=(v,pick)=>partyL(`${pick.found.length} found · page ${v.page} of ${pick.pages}`,`${pick.found.length} نتيجة · صفحة ${v.page} من ${pick.pages}`);
function partyApply(section,page){
  const v=partyViewState(section.dataset.party),val=n=>section.querySelector(`[data-pf="${n}"]`)?.value??'';
  for(const k of ['status','city','terms','vat','tax','balance','sort'])v[k]=val(k);
  v.q=val('q');v.size=Number(val('size'))||12;v.page=page;
  const nodes=new Map([...section.querySelectorAll('.directory-grid .directory-record')].map(n=>[n.dataset.id,n]));
  const pick=partyPick([...nodes.values()].map(n=>({...n.dataset,text:n.dataset.text})),v),shown=new Set(pick.ids);
  const grid=section.querySelector('.directory-grid');
  for(const r of pick.found)grid.append(nodes.get(r.id));
  for(const [id,n] of nodes)n.hidden=!shown.has(id);
  section.querySelector('[data-directory-empty]').hidden=pick.found.length>0;
  section.querySelector('[data-pager-text]').textContent=partyPagerText(v,pick);
  const [prev,next]=section.querySelectorAll('[data-pager]');prev.disabled=v.page<=1;next.disabled=v.page>=pick.pages;
}
function partyPage(button,step){
  const section=button.closest('.directory-section');
  partyApply(section,partyViewState(section.dataset.party).page+step);
}
function partySetView(kind,view){partyViewState(kind).view=view;render();}
function partyDirectory(kind,label,linked){
  const module=kind==='cust'?'sales':'purchase';
  if(window.ERPCloud?.active&&!ERPAccess.can(ERPCloud.state.user,module))return '';
  const list=partyList(kind),writable=erpModuleWrite(module),editId=draft['partyEdit_'+kind];
  const editing=editId?list.find(p=>p.id===editId):undefined,v=partyViewState(kind),money=partyMoneyAllowed();
  const ledger=money?partyLedgerSummary(kind):new Map(),isCust=kind==='cust',table=v.view==='table';
  const one=isCust?partyL('customer','عميل'):partyL('vendor','مورد');
  const balanceLabel=isCust?partyL('Receivable balance','رصيد المستحق'):partyL('Payable balance','رصيد الدائن');
  const lastLabel=partyL('Last transaction','آخر معاملة'),limit=p=>p.creditLimit?'SAR '+fmt(p.creditLimit):partyL('No limit','بلا حد');
  const days=t=>t==null||t===''?'':t+' '+partyL('days','يوم');
  const rows=list.map(p=>{const l=ledger.get(p.id)||{balance:0,last:''};return {p,id:p.id,name:String(p.name||''),status:p.active===false?'inactive':'active',
    city:String(p.city||'').trim(),terms:p.terms==null?'':String(p.terms),vat:p.vatNo?'yes':'no',tax:isCust?customerTaxType(p)||'unset':'',balance:l.balance,last:l.last,
    text:[p.name,p.nameAr,p.crn,p.unifiedNo,p.vatNo,p.attention,p.phone,p.email,p.city].filter(Boolean).join(' ').toLowerCase()};});
  if(!money&&(v.sort!=='name'||v.balance)){v.sort='name';v.balance='';}
  const cities=[...new Set(rows.map(r=>r.city).filter(Boolean))].sort(),termList=[...new Set(rows.map(r=>r.terms).filter(x=>x!==''))].sort((a,b)=>a-b);
  if(v.city&&!cities.includes(v.city))v.city='';if(v.terms&&!termList.includes(v.terms))v.terms='';
  const pick=partyPick([...rows],v),shown=new Set(pick.ids),order=new Map(pick.found.map((r,i)=>[r.id,i]));
  rows.sort((a,b)=>(order.get(a.id)??1e9)-(order.get(b.id)??1e9));
  const options=(current,items)=>items.map(([value,text])=>`<option value="${esc(value)}" ${String(current)===String(value)?'selected':''}>${esc(text)}</option>`).join('');
  const select=(name,text,items,extra='')=>`<label>${esc(text)}<select data-pf="${name}" ${extra} onchange="filterDirectory(this)">${options(v[name],items)}</select></label>`;
  const all=[['',partyL('All','الكل')]];
  const active=rows.filter(r=>r.status==='active').length,total=r2(rows.reduce((n,r)=>n+r.balance,0));
  const tile=(text,value)=>`<div class="party-tile"><span>${esc(text)}</span><b>${esc(value)}</b></div>`;
  const cell=(text,value,cls='')=>`<span class="${cls}" data-label="${esc(text)}" dir="auto">${esc(value)||'—'}</span>`;
  const columns=[[isCust?partyL('Customer','العميل'):partyL('Vendor','المورد')],[partyL('City','المدينة')],[partyL('Terms','السداد')],...(isCust?[[partyL('Credit limit','حد الائتمان')]]:[]),...(money?[[balanceLabel,'n'],[lastLabel]]:[]),[partyL('Status','الحالة')]];
  const record=r=>{
    const p=r.p,on=r.status==='active',pill=`<span class="pill ${on?'paid':'credited'}">${on?partyL('Active','نشط'):partyL('Inactive','غير نشط')}</span>`;
    const review=isCust&&r.tax==='unset'?`<p><span class="pill credited">${esc(partyL('Set the customer type','حدّد نوع العميل'))}</span></p>`:'';
    const names=`<h4 dir="auto">${esc(p.name)}</h4>${p.nameAr?`<p class="muted" dir="auto">${esc(p.nameAr)}</p>`:''}${review}`;
    const actions=(writable?`<button type="button" class="ghost" onclick="manageParty(this,'edit')">${ERPText.markupLabel("Edit")}</button>`:'')+
      (money?`<button type="button" class="ghost" onclick="soaOpen(this.closest('.directory-record').dataset.kind,this.closest('.directory-record').dataset.id)">${esc(partyL('Statement','كشف الحساب'))}</button>`:'')+
      (writable?`<button type="button" class="ghost" onclick="manageParty(this,'toggle')">${on?ERPText.text("Deactivate"):ERPText.text("Reactivate")}</button>`+
      (linked.has(p.id)?'':`<button type="button" class="ghost btn-danger" onclick="manageParty(this,'delete')">${ERPText.markupLabel("Delete")}</button>`):'');
    const body=table?`<div class="party-name">${names}</div>${cell(partyL('City','المدينة'),p.city)}${cell(partyL('Terms','السداد'),days(p.terms))}${isCust?cell(partyL('Credit limit','حد الائتمان'),limit(p)):''}${money?cell(balanceLabel,fmt(r.balance),'n')+cell(lastLabel,r.last):''}<span>${pill}</span>`
      :`<header class="directory-record-head"><div>${names}</div>${pill}</header>
        ${money?`<div class="party-money"><div><span>${esc(balanceLabel)}</span><b>SAR ${fmt(r.balance)}</b></div><div><span>${esc(lastLabel)}</span><b>${esc(r.last)||'—'}</b></div></div>`:''}
        ${directoryDetails([['Commercial registration',p.crn],['Unified number',p.unifiedNo],['VAT number',p.vatNo],...(isCust&&r.tax!=='unset'?[[partyL('Customer type','نوع العميل'),customerTaxTypeLabel(r.tax)]]:[]),['City',p.city],['Payment terms',days(p.terms)],['Contact person',p.attention],...(isCust?[['Credit limit',limit(p)]]:[]),['Address',p.address]])}`;
    return `<article class="directory-record" data-kind="${kind}" data-id="${esc(p.id)}" data-status="${r.status}" data-name="${esc(r.name)}" data-city="${esc(r.city)}" data-terms="${esc(r.terms)}" data-vat="${r.vat}" data-tax="${r.tax}" data-balance="${r.balance}" data-last="${esc(r.last)}" data-text="${esc(r.text)}" ${shown.has(r.id)?'':'hidden'}>${body}${actions?`<footer class="directory-record-actions">${actions}</footer>`:''}</article>`;
  };
  const viewButton=(name,text)=>`<button type="button" class="${v.view===name?'':'ghost'}" aria-pressed="${v.view===name}" onclick="partySetView('${kind}','${name}')">${esc(text)}</button>`;
  return `<section class="card directory-section" id="sec-${kind}" data-party="${kind}">
    <header class="directory-section-head"><h3>${esc(label)}</h3>${writable?`<button type="button" onclick="openPartyForm('${kind}')">${esc(partyL('Add ','إضافة ')+one)}</button>`:''}</header>
    <div class="party-tiles">${tile(isCust?partyL('Total customers','إجمالي العملاء'):partyL('Total vendors','إجمالي الموردين'),rows.length)}${tile(partyL('Active','نشط'),active)}${tile(partyL('Inactive','غير نشط'),rows.length-active)}${money?tile(isCust?partyL('Total receivables','إجمالي المستحقات'):partyL('Total payables','إجمالي الدائنين'),'SAR '+fmt(total)):''}</div>
    ${writable&&editId!==undefined?partyForm(kind,editing,`${editing?'Edit':'Add'} ${isCust?'customer':'supplier'}`):''}
    ${directoryTransferBar(isCust?'customers':'suppliers')}
    <div class="directory-filters">
      <label>${esc(partyL('Search name, CR, VAT, contact','بحث بالاسم أو السجل أو الضريبة'))}<input type="search" data-directory-search data-pf="q" value="${esc(v.q)}" oninput="filterDirectory(this)"></label>
      ${select('status',partyL('Status','الحالة'),[...all,['active',partyL('Active','نشط')],['inactive',partyL('Inactive','غير نشط')]],'data-directory-status')}
      ${select('city',partyL('City','المدينة'),[...all,...cities.map(c=>[c,c])])}
      ${select('terms',partyL('Payment terms','شروط السداد'),[...all,...termList.map(t=>[t,days(t)])])}
      ${isCust?select('vat',partyL('VAT registered','مسجل ضريبياً'),[...all,['yes',partyL('Yes','نعم')],['no',partyL('No','لا')]]):''}
      ${isCust?select('tax',partyL('Customer type','نوع العميل'),[...all,...CUSTOMER_TAX_TYPES.map(([x])=>[x,customerTaxTypeLabel(x)]),['unset',customerTaxTypeLabel('')]]):''}
      ${money?select('balance',partyL('Balance','الرصيد'),[...all,['open',partyL('Outstanding','قائم')],['zero',partyL('Zero','صفر')]]):''}
      ${select('sort',partyL('Sort by','ترتيب حسب'),[['name',partyL('Name','الاسم')],...(money?[['balance',partyL('Highest balance','أعلى رصيد')],['last',lastLabel]]:[])])}
      <div class="party-viewswitch">${viewButton('cards',partyL('Cards','بطاقات'))}${viewButton('table',partyL('Table','جدول'))}</div>
    </div>
    <div class="${table?'party-table-wrap':''}">${table?`<div class="party-head ${isCust?'cust':''} ${money?'':'nomoney'}">${columns.map(([t,c])=>`<span class="${c||''}">${esc(t)}</span>`).join('')}</div>`:''}
    <div class="directory-grid ${table?'party-table':''} ${isCust?'cust':''} ${money?'':'nomoney'}">${rows.map(record).join('')}</div></div>
    <p class="muted" data-directory-empty ${pick.found.length?'hidden':''}>${esc(partyL(`No ${isCust?'customers':'vendors'} to display.`,'لا توجد سجلات للعرض.'))}</p>
    <div class="party-pager"><span data-pager-text>${esc(partyPagerText(v,pick))}</span>
      <label>${esc(partyL('Per page','لكل صفحة'))}<select data-pf="size" onchange="filterDirectory(this)">${options(v.size,[[12,'12'],[24,'24'],[48,'48']])}</select></label>
      <button type="button" class="ghost" data-pager ${v.page<=1?'disabled':''} onclick="partyPage(this,-1)">${esc(partyL('Previous','السابق'))}</button>
      <button type="button" class="ghost" data-pager ${v.page>=pick.pages?'disabled':''} onclick="partyPage(this,1)">${esc(partyL('Next','التالي'))}</button></div>
  </section>`;
}
function vParties(){
  const linked=ERPAccess.referencedPartyIds(S,[...S.customers,...S.suppliers].map(p=>p.id));
  return `<h2>${esc(partyL('Customers & vendors','العملاء والموردون'))}</h2>${partyDirectory('cust',partyL('Customers','العملاء'),linked)}${partyDirectory('sup',partyL('Vendors','الموردون'),linked)}`;
}
