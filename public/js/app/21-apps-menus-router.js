/* ---------- apps, rail, launcher and menus ---------- */
const APPS={
  discuss:{name:'Discuss',items:[['discuss','Conversations']]},
  accounting:{name:'Accounting',items:[['dash','Dashboard'],['parties','Customers'],['bill','Vendors'],['je','Accounting'],['vouch','Vouchers'],['vrev','Review'],['fup','Follow-Ups'],['tbw','Reporting'],['coa','Configuration']]},
  sales:{name:'Sales',items:[['sdash','Sales dashboard'],['qt','Quotations'],['cpo','Customer POs'],['so','Sales orders'],['dnote','Delivery notes'],['cts','Customer timesheets'],['toinv','To Invoice'],['inv','Customer invoices'],['items','Products'],['parties','Customers'],['crm','Leads & opportunities'],['sper','Sales persons'],['soprofit','Profit by order']]},
  purchase:{name:'Purchase',items:[['prf','Purchase requests'],['rfq','RFQs & supplier quotes'],['po','Purchase orders'],['grn','Goods receipts'],['sts','Supplier timesheets'],['tobill','To Bill'],['bill','Vendor bills'],['payreq','Payment requests'],['parties','Suppliers']]},
  timesheet:{name:'Timesheet',items:[['logs','Equipment timesheets'],['sts','Supplier timesheets']]},
  inventory:{name:'Inventory',items:[['items','Products'],['invstk','Stock on hand'],['invdoc','Stock documents'],['invrcv','Receive against bills'],['invlot','Lots & expiry'],['invled','Stock ledger'],['invrep','Stock reports'],['invwh','Warehouses & settings']]},
  hr:{name:'HR',items:[['hrdash','HR Dashboard'],['emp','Employee Master'],['sal','Salary Management'],['leave','Leave Management'],['payroll','Payroll'],['edocs','Employee Documents'],['hrrep','HR Reports']]},
  settings:{name:'Settings',items:[['set','Company & data'],['sctl','Sales & purchase controls'],['imp','Import data']]},
  rental:{name:'Equipment rental',items:[['fleet','Fleet & rate cards'],['eqtypes','Equipment types'],['contracts','Rental contracts']]},
  calendar:{name:'Calendar',items:[['calendar','Calendar']]}
};
if(APPS.accounting){APPS.accounting.items.push(['fincompare','Comparative statements'],['cashforecast','Cash-flow forecast']);}
// Inline monochrome SVGs based on the existing module symbols. The provided
// specification refers to original SVG sources but does not contain their paths.
const APP_ACCENT=Object.freeze({apps:'#FFFFFF',discuss:'#3FD9C4',calendar:'#55C2FF',contacts:'#AFC2CF',sales:'#FF7FAE',purchase:'#BC9CFF',inventory:'#86A6FF',accounting:'#5BDD8B',timesheet:'#FF9478',hr:'#B5E361',rental:'#FFBE45',settings:'#AFC2CF'});
const moduleSvg=paths=>'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">'+paths+'</svg>';
const APP_ICON={
  discuss:moduleSvg('<path fill-rule="evenodd" d="M4.2 3h15.6A2.2 2.2 0 0 1 22 5.2v10.6a2.2 2.2 0 0 1-2.2 2.2H11l-6 4v-4H4.2A2.2 2.2 0 0 1 2 15.8V5.2A2.2 2.2 0 0 1 4.2 3ZM6 7v2h12V7H6Zm0 4.5v2h9v-2H6Z"/>'),
  calendar:moduleSvg('<path fill-rule="evenodd" d="M6 1.5h2v3h8v-3h2v3h1.5A2.5 2.5 0 0 1 22 7v13a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2.5 2.5 0 0 1 2.5-2.5H6v-3ZM4 9h16V7H4v2Zm2 3v3h3v-3H6Zm5 0v3h3v-3h-3Zm5 0v3h3v-3h-3ZM6 17v3h3v-3H6Zm5 0v3h3v-3h-3Z"/>'),
  sales:moduleSvg('<rect x="2" y="13" width="5.5" height="9" rx="1.2"/><rect x="9.25" y="7.5" width="5.5" height="14.5" rx="1.2"/><rect x="16.5" y="2" width="5.5" height="20" rx="1.2"/>'),
  purchase:moduleSvg('<path fill-rule="evenodd" d="M7 7V5a5 5 0 0 1 10 0v2h4l-1.6 14H4.6L3 7h4Zm2 0h6V5a3 3 0 1 0-6 0v2Z"/>'),
  inventory:moduleSvg('<path d="m12 1 10 5.6-10 5.6L2 6.6 12 1Z"/><path d="M2 8.4 11 13.5V23l-9-5.2V8.4Z" opacity=".76"/><path d="m13 13.5 9-5.1v9.4L13 23v-9.5Z" opacity=".94"/>'),
  accounting:moduleSvg('<path fill-rule="evenodd" d="M5 2h14a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3Zm6 2.7v1.6c-2.2.3-3.8 1.5-3.8 3.4 0 2.1 1.8 3 4.6 3.8 1.8.5 2.5 1 2.5 1.8 0 .9-.9 1.4-2.3 1.4-1.7 0-3.1-.7-4.2-1.5l-1.3 1.9c1.3 1 2.8 1.6 4.5 1.8v1.4h2v-1.5c2.4-.3 4-1.6 4-3.7 0-2.2-1.8-3.1-4.7-3.9-1.7-.5-2.5-.9-2.5-1.7 0-.8.8-1.3 2.1-1.3 1.4 0 2.6.5 3.7 1.2l1.2-2c-1.1-.7-2.4-1.2-3.8-1.4V4.7h-2Z"/>'),
  timesheet:moduleSvg('<path fill-rule="evenodd" d="M5 1h11a2 2 0 0 1 2 2v9.2a7 7 0 0 0-8.6 9.8H5a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2Zm1 4v2h9V5H6Zm0 4v2h9V9H6Zm0 4v2h4v-2H6Z"/><path fill-rule="evenodd" d="M17 12.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11Zm-1 2.3v4l3.1 1.7 1-1.6-2.1-1.1v-3h-2Z"/>'),
  hr:moduleSvg('<circle cx="8" cy="7" r="4"/><circle cx="17.8" cy="8" r="3.2" opacity=".74"/><path d="M1 22v-3c0-4 3.1-6.5 7-6.5s7 2.5 7 6.5v3H1Z"/><path d="M17 22v-3c0-2.4-.8-4.2-2.2-5.6.9-.4 1.9-.6 3-.6 3 0 5.2 2.4 5.2 5.4V22h-6Z" opacity=".74"/>'),
  rental:moduleSvg('<path fill-rule="evenodd" d="M1 5h14v5h4l4 5v4h-2.2a3.5 3.5 0 0 1-6.6 0H9.8a3.5 3.5 0 0 1-6.6 0H1V5Zm15 7v4h5.2L18 12h-2ZM6.5 17a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm11 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z"/>'),
  settings:moduleSvg('<path fill-rule="evenodd" d="m10 1-.7 3-1.8.8-2.7-1.6-2.9 2.9 1.6 2.7L2.7 10 0 10.7v3.6l2.7.7.8 1.8-1.6 2.7 2.9 2.9 2.7-1.6 1.8.8.7 2.4h4l.7-2.4 1.8-.8 2.7 1.6 2.9-2.9-1.6-2.7.8-1.8 2.7-.7v-3.6L21.3 10l-.8-1.2 1.6-2.7-2.9-2.9-2.7 1.6-1.8-.8L14 1h-4Zm2 7a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Z"/>'),
  contacts:moduleSvg('<path fill-rule="evenodd" d="M5 2h15v20H5V2Zm7.5 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM7.5 17h10v-1a5 5 0 0 0-10 0v1ZM2 5h2v2H2Zm0 5h2v2H2Zm0 5h2v2H2Z"/>')
};
const GRID_ICON=moduleSvg('<rect x="2" y="2" width="8.5" height="8.5" rx="1.5"/><rect x="13.5" y="2" width="8.5" height="8.5" rx="1.5"/><rect x="2" y="13.5" width="8.5" height="8.5" rx="1.5"/><rect x="13.5" y="13.5" width="8.5" height="8.5" rx="1.5"/>');
const RAIL_ORDER=['discuss','calendar','contacts','sales','purchase','inventory','accounting','timesheet','hr','rental','settings'];
// A workspace is explicit context, independent of shared screen identifiers.
let ui={newOpen:{},launcher:false,pay:null,app:null};
const canView=v=>!window.ERPCloud?.active||(v==='home'?Boolean(ERPCloud.state.user):ERPAccess.viewAllowed(ERPCloud.state.user,v));
const railRank=k=>{const i=RAIL_ORDER.indexOf(k);return i<0?RAIL_ORDER.length-1.5:i;};
const appKeys=()=>Object.keys(APPS).sort((a,b)=>railRank(a)-railRank(b)).filter(k=>k==='discuss'?canView('discuss'):k==='timesheet'?canView('logs')||canView('sts'):k==='contacts'?APPS[k].items.some(([v])=>canView(v)):!window.ERPCloud?.active||ERPAccess.can(ERPCloud.state.user,k));
const accountingShared=new Set(['inv','bill','parties','payreq']);
function routeInApp(k,v){
 if(!k||!APPS[k])return false;
 if(v==='sts'||v==='logs')return k==='timesheet';
 if(ERPAccess.routeMap[v]==='settings')return k==='settings';
 return ERPAccess.routeMap[v]===k||APPS[k].items.some(i=>i[0]===v)||(k==='accounting'&&accountingShared.has(v));
}
function appOfView(v,preferred=ui.app){
 const keys=appKeys();
 if(keys.includes(preferred)&&routeInApp(preferred,v))return preferred;
 const owner=v==='discuss'?'discuss':v==='sts'||v==='logs'?'timesheet':ERPAccess.routeMap[v];
 if(owner&&keys.includes(owner))return owner;
 if(v==='parties'){if(keys.includes('sales'))return 'sales';if(keys.includes('purchase'))return 'purchase';}
 return keys.find(k=>routeInApp(k,v))||owner||null;
}
function openSecuritySettings(){
 if(!window.ERPCloud?.active||ERPCloud.state.user?.role!=='admin'||appOfView(view)!=='settings')return toast('Access denied: contact your administrator.',true);
 // The users page opens inside Settings, with the system around it (owner, 31 Dec 2026).
 if(typeof stlShowUsers==='function')return stlShowUsers();
 if((ERPCloud.state.pending||ERPCloud.state.sending)&&!confirm(ERPText.text("Changes are still being saved. Leave this screen?")))return;
 location.href='admin.html';
}
const allowedMenu=it=>{if(it.h||it.off)return true;const m=/ddGo\('([^']+)'/.exec(it.js||'');return m?canView(m[1]):canView('je');};
const ACC_MENU=[
 {k:'dash',l:'Dashboard',v:'dash'},
 {k:'cust',l:'Customers',items:[
   {h:'Sales transactions'},{l:'Invoices',js:"ddGo('inv')"},{l:'Credit Notes',js:"ddGo('inv','sec-cn')"},{l:'Payments',js:"ddGo('payin')"},
   {h:'Customer accounts'},{l:'Customers',js:"ddGo('parties','sec-cust')"}]},
 {k:'vend',l:'Vendors',items:[
   {h:'Supplier transactions'},{l:'Bills',js:"ddGo('bill')"},{l:'Refunds',off:1},{l:'Payments',js:"ddGo('payout')"},{l:'Payment Requests',js:"ddGo('payreq')"},{l:'Employee Expenses',js:"ddGo('hrexp')"},
   {h:'Supplier accounts'},{l:'Vendors',js:"ddGo('parties','sec-sup')"}]},
 {k:'acc',l:'Accounting',items:[
   {h:'Finance operations'},{l:'Finance Operations',js:"ddGo('financeops')"},
   {h:'Transactions'},{l:'Journal Entries',js:"ddGo('je')"},{l:'Receipt / Payment Vouchers',js:"ddGo('vouch')"},{l:'Analytic Items',off:1},
   {h:'Journals'},{l:'Sales',js:"openJournal('INV')"},{l:'Purchases',js:"openJournal('BILL')"},
   {l:'Bank and Cash',js:"openJournal('BANK')"},{l:'Miscellaneous',js:"openJournal('MISC')"},
   
   {h:'Generate Entries'},{l:'Generate Assets Entries',js:"ddGo('fa')"},
   {h:'Bank and Cash'},{l:'Bank Statements',off:1},{l:'Cash Registers',js:"openJournal('CASH')"},
   ]},
 {k:'rev',l:'Review',v:'vrev'},
 {k:'fup',l:'Follow-Ups',v:'fup'},
 {k:'rep',l:'Reporting',items:[
   {h:'Financial'},{l:'Trial Balance',js:"rcPick('tb')"},{l:'Profit and Loss',js:"rcPick('is')"},{l:'Balance Sheet',js:"rcPick('bs')"},{l:'Comparative Statements',js:"rcPick('fincompare')"},
   {h:'Ledgers'},{l:'General Ledger',js:"rcPick('gl')"},{l:'Partner Ledger',js:"rcPick('pl')"},{l:'Cash and Bank Book',js:"rcPick('cash')"},{l:'Journal Report',js:"rcPick('jr')"},
   {h:'Customers and vendors'},{l:'Statement of Accounts',js:"soaOpen(soaState().kind)"},{l:'Receivables Aging',js:"rcPick('ar')"},{l:'Payables Aging',js:"rcPick('ap')"},
   {h:'Tax and operations'},{l:'VAT Return',js:"rcPick('vat')"},{l:'VAT Summary',js:"rcPick('vatsum')"},{l:'Equipment Utilisation',js:"rcPick('util')"},{l:'Cash-flow Forecast',js:"rcPick('cashforecast')"}]},
 {k:'cfg',l:'Configuration',items:[
   {h:'Financial Reports'},{l:'Account Reports',js:"ddGo('rep')"},
   {h:'Accounting'},{l:'Chart of Accounts',js:"ddGo('coa')"},{l:'Journals',js:"ddGo('jrn')"},
   {l:'Currencies',off:1},{l:'Budgetary Positions',off:1},{l:'Fiscal Positions',off:1},{l:'Asset Category',off:1},{l:'Multi-Ledger',off:1},
   {l:'Cash Roundings',off:1},{l:'Account Tags',off:1},{l:'Account Groups',off:1},{l:'Budgets',off:1},{l:'Assets',js:"ddGo('fa')"},
   {h:'Follow-up'},{l:'Follow-up Levels',off:1},
   {h:'Recurring Payment'},{l:'Recurring Payment',off:1},{l:'Recurring Template',off:1},
   {h:'Invoicing'},{l:'Payment Terms',off:1},{l:'Incoterms',off:1},{l:'Product Categories',off:1},
   {h:'Online Payments'},{l:'Payment Providers',off:1},{l:'Payment Methods',off:1},
   {h:'Analytic Accounting'},{l:'Analytic Distribution Models',off:1},{l:'Analytic Accounts',off:1},{l:'Analytic Plans',off:1}]}
];
// The party list and balance confirmations serve both sides; remember which menu opened them.
function ddGo(v,anchor){ if(v==='parties') ui.partyAsk=anchor==='sec-sup'?'sup':'cust'; go(v); if(anchor) setTimeout(()=>document.getElementById(anchor)?.scrollIntoView({block:'start'}),50); }
const ACC_MENU_META={
 dash:['info','Financial overview'],cust:['users','Customer invoices, payments and balances'],vend:['users','Supplier bills, payments and balances'],acc:['file','Journals, entries, ledgers and assets'],rev:['check','Review accounting records and checks'],fup:['message','Outstanding items and follow-ups'],rep:['file','Financial statements and tax returns'],cfg:['settings','Account and journal configuration']
};
const accIcon=(k,cls='')=>window.ERPProfiles?.icon(k,cls)||'';
function accItemIcon(it){const text=it.l.toLowerCase();return /payment|voucher|bill|invoice/.test(text)?'file':/customer|vendor|partner/.test(text)?'users':/journal|ledger|statement|report|return|balance|aging|profit|asset/.test(text)?'file':/config|chart|account/.test(text)?'settings':'info';}
function ddHtml(m,grp){
 const groups=[];let section={name:'Workspace',items:[]};
 for(const it of m.items){if(it.h){if(section.items.length)groups.push(section);section={name:it.h,items:[]};}else if(!it.off&&allowedMenu(it))section.items.push(it);}if(section.items.length)groups.push(section);
 const meta=ACC_MENU_META[m.k]||['info','Open workspace'];
 const html=groups.map(section=>`<section class="acc-menu-section"><div class="acc-menu-section-title">${esc(ERPText.text(section.name))}</div>${section.items.map(it=>{const route=/ddGo\('([^']+)'/.exec(it.js||'')?.[1];return `<button class="acc-menu-item ${route===view?'acc-current':''}" onclick="${it.js}"><span class="acc-item-icon">${accIcon(accItemIcon(it))}</span><span>${esc(ERPText.text(it.l))}</span><span class="acc-item-chevron">›</span></button>`;}).join('')}</section>`).join('');
 const wide=['acc','rep','cfg'].includes(m.k);
 return `<div class="dd acc-dd"><button class="ddtop acc-nav-button${grp===m.k?' on':''}" type="button" aria-haspopup="true" aria-expanded="false">${accIcon(meta[0])}<span>${esc(ERPText.text(m.l))}</span><svg class="acc-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button><div class="ddpanel acc-menu-panel ${wide?'st-dd-wide':''}"><div class="acc-menu-intro"><span class="acc-menu-icon">${accIcon(meta[0])}</span><div><b>${esc(ERPText.text(m.l))}</b><small>${esc(ERPText.text(meta[1]))}</small></div></div><div class="acc-menu-grid ${wide?'acc-menu-wide':''}">${html}</div></div></div>`;
}
function displayedModuleMenu(app,v){if(!appKeys().includes('accounting')||app==='settings'||app==='accounting'||['inv','bill','parties'].includes(v))return true;return !ACC_MENU.some(m=>m.items?.some(it=>!it.off&&allowedMenu(it)&&/ddGo\('([^']+)'/.exec(it.js||'')?.[1]===v));}
function navHtmlCore(){
  if(view==='home')return '<span class="appname">'+ERPText.markupLabel("Apps")+'</span>';
  const app=appOfView(view);ui.app=app;
  if(app==='accounting'){
    const grp=(view==='parties'||view==='balconf')&&ui.partySide==='sup'?'vend':({gll:'rep',fincompare:'rep',cashforecast:'rep'}[view]||ACC_GROUP[view]||view);
    const top=ACC_MENU.filter(m=>m.items?m.items.some(it=>!it.h&&!it.off&&allowedMenu(it)):canView(m.v)).map(m=>m.items?ddHtml(m,grp):`<button class="acc-nav-button ${grp===m.k?'on':''}" onclick="${m.js||`go('${m.v}')`}">${accIcon((ACC_MENU_META[m.k]||['info'])[0])}<span>${esc(ERPText.text(m.l))}</span></button>`).join('');
    return `<span class="appname acc-appname">${ERPText.markupLabel("Accounting")}</span><div class="menu accounting-menu">${top}</div>`;
  }
  const security=app==='settings'&&window.ERPCloud?.active&&ERPCloud.state.user?.role==='admin'?("<button class=\"st-settings-users\" type=\"button\" onclick=\"openSecuritySettings()\">"+ERPText.markupLabel("Users &amp; permissions")+"</button>"):'';
  return `<span class="appname">${esc(ERPText.text(APPS[app]?.name||ERPAccess.modules[app]?.label||'Workspace'))}</span><div class="menu">${(APPS[app]?.items||[]).filter(([v])=>canView(v)&&routeInApp(app,v)&&displayedModuleMenu(app,v)).map(([v,l])=>`<button class="${v===view?'on':''}" onclick="go('${v}','${app}')">${esc(ERPText.text(l))}</button>`).join('')}${security}</div>`;
}
function navHtml(){
  return navHtmlCore()+`<button class="st-global-search" type="button" onclick="stOpenCommand()" title="${ERPText.markupLabel("Search records and actions (Ctrl+K)")}" aria-label="${ERPText.markupLabel("Search records and actions")}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.7" cy="10.7" r="6.2"/><path d="m16 16 4 4"/></svg><span class="search-label">${ERPText.markupLabel("Search workspace")}</span><kbd>Ctrl K</kbd></button>`;
}
const currentRailKey=()=>ui.launcher||view==='home'?'apps':appOfView(view);
const moduleIcon=k=>k==='apps'?GRID_ICON:APP_ICON[k]||GRID_ICON;
const moduleAccent=k=>APP_ACCENT[k]||APP_ACCENT.settings;
function railHtml(){
  const cur=currentRailKey();
  const button=(k,label,handler)=>`<button type="button" data-module="${k}" class="rail-module${k==='apps'?' gridbtn':''}${cur===k?' on':''}" style="--accent:${moduleAccent(k)}" onclick="${handler}" title="${esc(ERPText.text(label))}"${cur===k?' aria-current="page"':''}>${moduleIcon(k)}<span class="rail-label">${esc(ERPText.text(label))}</span></button>`;
  return button('apps','Apps','toggleLauncher(true)')+'<div class="rail-divider" role="separator" aria-hidden="true"></div>'+appKeys().map(k=>button(k,APPS[k].name,`openApp('${k}')`)).join('');
}
function syncRailActive(){
  const cur=currentRailKey();
  document.querySelectorAll('#rail button[data-module]').forEach(btn=>{
    const selected=btn.dataset.module===cur;btn.classList.toggle('on',selected);
    if(selected)btn.setAttribute('aria-current','page');else btn.removeAttribute('aria-current');
  });
}
function refreshRail(){
  const rail=document.getElementById('rail');if(!rail)return;
  // The module bar rarely changes between screens: redraw it only when its content or the language changed.
  const html=railHtml(),key=ERPText.language+'|'+html;
  if(rail.dataset?.drawn===key&&rail.children?.length){syncRailActive();return;}
  const top=rail.scrollTop,left=rail.scrollLeft,focused=document.activeElement?.closest?.('#rail button[data-module]')?.dataset.module;
  rail.innerHTML=html;if(rail.dataset)rail.dataset.drawn=key;
  if(Number.isFinite(top))rail.scrollTop=top;if(Number.isFinite(left))rail.scrollLeft=left;
  if(focused)rail.querySelector(`button[data-module="${focused}"]`)?.focus?.({preventScroll:true});
}
function launcherInner(home=false){
  const close=home?'':`<button class="close" type="button" onclick="toggleLauncher(false)" title="${ERPText.markupLabel("Close")}" aria-label="${ERPText.markupLabel("Close apps")}">×</button>`;
  return `${close}
  <div class="launcher-heading"><h2>${ERPText.markupLabel("SUMOU workspace")}</h2><p>${ERPText.markupLabel("Open a module to manage your daily operations.")}</p></div>
  <input class="search" aria-label="${ERPText.markupLabel("Search apps")}" placeholder="${ERPText.markupLabel("Search apps...")}" oninput="filterApps(this.value,this.parentElement)">
  <div class="tiles">${appKeys().map(k=>`<button type="button" class="tile" data-name="${esc(APPS[k].name+" "+ERPText.text(APPS[k].name))}" style="--accent:${moduleAccent(k)}" onclick="openApp('${k}')"><span class="ic">${moduleIcon(k)}</span><span>${esc(ERPText.text(APPS[k].name))}</span></button>`).join('')}</div>`;
}
function toggleLauncher(open,restoreFocus=true){
  if(open&&view==='home'){document.querySelector('#app .search')?.focus();return;}
  const prev=ui.launcher;ui.launcher=open;
  const el=document.getElementById('launcher'); if(!el) return;
  el.classList.toggle('open',open);syncRailActive();
  if(open){ const q=el.querySelector('.search'); if(q){ q.value=''; filterApps(''); q.focus(); } }
  else if(prev&&restoreFocus)document.querySelector('#rail button[data-module="apps"]')?.focus?.({preventScroll:true});
}
function filterApps(q,root=document.getElementById('launcher')){
  q=String(q).trim().toLowerCase();
  root.querySelectorAll('.tile').forEach(t=>{t.style.display=t.dataset.name.toLowerCase().includes(q)?'':'none';});
}
function openApp(k){ if(!appKeys().includes(k))return toast('Access denied',true); const item=APPS[k].items.find(([v])=>canView(v)&&routeInApp(k,v)); if(!item)return toast('No permitted screens',true); toggleLauncher(false,false); go(item[0],k); const button=document.querySelector(`#rail button[data-module="${k}"]`);button?.scrollIntoView?.({block:'nearest',inline:'nearest'});button?.focus?.({preventScroll:true}); }
function go(v,workspace){
  ui.register=null;
  window.closeRequests?.();
  if(!canView(v))return toast('Access denied: contact your administrator.',true);
  if(v!==view){ if(typeof workspaceRecordExit==='function')workspaceRecordExit(view); ui.newOpen={}; ui.wfDirect=false; billDraftEdit=''; draft={so:'',po:'',cpo:''}; }
  toggleLauncher(false,false); ui.app=appOfView(v,workspace||ui.app); view=v;
  // Each visit shows one directory: the one asked for, else the one belonging to this app.
  if(v==='parties'){ui.partySide=ui.partyAsk||(ui.app==='purchase'?'sup':ui.app==='sales'?'cust':ui.partySide||'cust');delete ui.partyAsk;}
  render();
}
document.addEventListener('keydown',e=>{if(e.key==='Escape') toggleLauncher(false);});

/* ---------- Odoo-inspired universal command palette ---------- */
let commandIndex=null;
function invalidateCommandIndex(){commandIndex=null;}
function buildCommandIndex(){
  const out=[];
  const add=(group,label,meta,viewName,icon='•',side)=>out.push({group:ERPText.text(group),label,meta,viewName,icon,side});
  const routes=[['Dashboard','dash','⌂'],['Calendar','calendar','▦'],['Customers','parties','♙','cust'],['Vendors','parties','♙','sup'],['Customer Invoices','inv','▤'],['Vendor Bills','bill','▧'],['Quotations','qt','◇'],['Monthly Timesheets','sts','?'],['Purchase Orders','po','▣'],['Journal Entries','je','≡'],['General Ledger','gll','≋'],['Trial Balance','tbw','Σ'],['Bank Reconciliation','financeops','▤'],['Finance Operations','financeops','⚙'],['Comparative Statements','fincompare','▤'],['Cash-flow Forecast','cashforecast','↗'],['Fixed Assets','fa','▦'],['VAT & ZATCA','vatr','%'],['Reports','tbw','▥'],['Company & Data','set','⚙']];
  routes.forEach(([label,v,ic,side])=>add('Menus & actions',ERPText.text(label),ERPText.text('Open workspace'),v,ic,side));
  (S.customers||[]).forEach(x=>add('Contacts',x.name||x.code||'Customer',x.phone||x.vatNo||'Customer', 'parties','♙','cust'));
  (S.suppliers||[]).forEach(x=>add('Contacts',x.name||x.code||'Supplier',x.phone||x.vatNo||'Supplier','parties','♙','sup'));
  // Every document: found by its numbers, party, project or amount; a click opens that record (owner, 1 Jan 2027).
  const ar=ERPText.language==='ar';
  const project=x=>(S.projects||[]).find(p=>p.id===x.projectId)?.name||'';
  const doc=(en,arName,kind,x,icon,amount,extra=[])=>{
    const viewName=kind==='payin'||kind==='payout'?kind:kind==='cn'?'inv':kind;
    const party=x.kind==='out'||x.supplierId?supName(x.supplierId||x.partnerId):custName(x.customerId||x.partnerId);
    const money=Number.isFinite(Number(amount))&&amount!==''&&amount!=null?Number(amount):null;
    const no=String(x.no||x.id||''),refs=[x.custPoNo,x.cpoNo,x.supplierInvNo,x.soNo,x.poNo,x.requestNo,...extra].filter(Boolean);
    out.push({group:ar?arName:en,label:no,meta:[party||x.memo,refs[0],x.date,money===null?'':fmt(money)].filter(Boolean).join(' · '),viewName,icon,kind,id:x.id,
      searchText:stSearchText([en,arName,no,party,...refs,x.date,project(x),x.memo,x.subject,money===null?'':money.toFixed(2)].join(' '))});
  };
  const newest=list=>[...(list||[])].reverse();
  newest(S.quotations).forEach(x=>doc('Quotations','عروض الأسعار','qt',x,'◇',x.total));
  newest(S.customerPos).forEach(x=>doc('Customer POs','أوامر شراء العملاء','cpo',x,'▣',x.total));
  newest(S.salesOrders).forEach(x=>doc('Sales orders','أوامر البيع','so',x,'▣',x.total));
  newest(S.invoices).forEach(x=>doc('Customer invoices','فواتير العملاء','inv',x,'▤',x.total));
  newest(S.creditNotes).forEach(x=>doc('Credit notes','إشعارات دائنة','cn',x,'▤',x.total));
  newest(S.purchaseOrders).forEach(x=>doc('Purchase orders','أوامر الشراء','po',x,'▣',x.total));
  newest(S.bills).forEach(x=>doc('Vendor bills','فواتير الموردين','bill',x,'▧',x.total));
  newest(S.payments).forEach(x=>doc(x.kind==='out'?'Payments':'Receipts',x.kind==='out'?'سندات الصرف':'سندات القبض',x.kind==='out'?'payout':'payin',x,'⇄',x.amount,[...(x.allocations||[]),...(x.links||[])].map(l=>l.docNo)));
  newest(S.journal).forEach(x=>doc('Journal entries','قيود اليومية','je',x,'≡',(x.lines||[]).reduce((t,l)=>t+Number(l.debit||0),0)));
  return out.filter(x=>canView(x.viewName)).map(x=>({...x,searchText:x.searchText||stSearchText(x.label+' '+x.meta+' '+x.group)}));
}
// Commas are dropped on both sides, so 12,500 and 12500 find the same amount.
function stSearchText(v){return String(v||'').toLowerCase().replace(/(\d),(?=\d{3})/g,'$1');}
// Every typed word must match. An exact number comes first; each type shows a few, so one type cannot hide the others.
function stCommandItems(query){
  const q=stSearchText(query).trim();
  const index=commandIndex||=buildCommandIndex();
  if(!q)return index.slice(0,18);
  const words=q.split(/\s+/),groups=new Map();
  for(const item of index){
    if(!words.every(w=>item.searchText.includes(w)))continue;
    let list=groups.get(item.group);if(!list)groups.set(item.group,list=[]);
    list.push(item);
  }
  const exact=x=>String(x.label).toLowerCase()===q?0:1,max=groups.size>1?6:35;
  return [...groups.values()].map(list=>{list.sort((a,b)=>exact(a)-exact(b));const shown=list.slice(0,max);shown[shown.length-1]={...shown[shown.length-1],more:list.length-shown.length};return shown;})
    .sort((a,b)=>exact(a[0])-exact(b[0])).flat();
}
function stRenderCommand(q){
  const root=document.getElementById('stCommandResults'); if(!root)return;
  const items=stCommandItems(q); window._stCmdItems=items; if(!items.length){root.innerHTML=("<div class=\"st-cmd-empty\">"+ERPText.markupLabel("No matching menus or records found.")+"</div>");return;}
  let last='';root.innerHTML=items.map((x,i)=>`${x.group!==last?(last=x.group,`<div class="st-cmd-group">${esc(x.group)}</div>`):''}<button class="st-cmd-item" onclick="stChooseCommand(${i})"><span class="st-cmd-icon">${x.icon}</span><span>${esc(x.label)}</span><span class="st-cmd-meta">${esc(x.meta)}</span></button>${x.more?`<div class="st-cmd-empty">${ERPText.language==='ar'?`و${x.more} أخرى، اكتب المزيد للتضييق`:`+${x.more} more, type more to narrow`}</div>`:''}`).join('');
}
function stOpenCommand(){const el=document.getElementById('stCommand');if(!el)return;invalidateCommandIndex();el.classList.add('open');const inp=document.getElementById('stCommandInput');inp.value='';stRenderCommand('');setTimeout(()=>inp.focus(),20);}
function stCloseCommand(){invalidateCommandIndex();window._stCmdItems=[];document.getElementById('stCommand')?.classList.remove('open');}
function stChooseCommand(i){const x=(window._stCmdItems||[])[i];if(!x)return;stCloseCommand();if(x.kind)return stOpenRecord(x.kind,x.id);if(x.side)ui.partyAsk=x.side;go(x.viewName,x.side==='sup'?'purchase':ERPAccess.routeMap[x.viewName]||'sales');}
// Opens the document itself, using the same window its own list opens.
function stOpenRecord(kind,id){
  if(ledgerRegisters[kind])return kind==='po'?(go('po','purchase'),view==='po'&&poOpen(id)):regOpen(kind,id,[]);
  go(kind,'sales');if(view!==kind)return;
  if(kind==='so')soOpen(id);else avOpen(kind,id);
}
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();stOpenCommand();}if(e.key==='Escape')stCloseCommand();});
document.addEventListener('input',e=>{if(e.target&&e.target.id==='stCommandInput')stRenderCommand(e.target.value);});

/* ---------- router ---------- */

/* ---------- Sumou 4.4 finance control enhancements ---------- */
let finCompareState={aFrom:'',aTo:'',bFrom:'',bTo:''};
function finPeriodTotals(from,to){
  const m=sums(from,to), rev=r2(S.coa.filter(a=>a.type==='revenue').reduce((n,a)=>n+balOf(m,a.code),0));
  const exp=r2(S.coa.filter(a=>a.type==='expense').reduce((n,a)=>n+balOf(m,a.code),0));
  const assets=r2(S.coa.filter(a=>a.type==='asset').reduce((n,a)=>n+balOf(m,a.code),0));
  const liabilities=r2(S.coa.filter(a=>a.type==='liability').reduce((n,a)=>n+balOf(m,a.code),0));
  const equity=r2(S.coa.filter(a=>a.type==='equity').reduce((n,a)=>n+balOf(m,a.code),0));
  return {rev,exp,profit:r2(rev-exp),assets,liabilities,equity,trialDr:r2(Object.keys(m).reduce((n,c)=>n+Math.max(0,balOf(m,c)),0)),trialCr:r2(Object.keys(m).reduce((n,c)=>n+Math.max(0,-balOf(m,c)),0))};
}
function finCompareRun(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  ['aFrom','aTo','bFrom','bTo'].forEach(k=>{if(!validDate(f[k]))throw new Error('Enter all four valid period dates');});
  if(f.aFrom>f.aTo||f.bFrom>f.bTo)throw new Error('Each period start must be on or before its end');
  finCompareState={aFrom:f.aFrom,aTo:f.aTo,bFrom:f.bFrom,bTo:f.bTo};render();return false;
}
function finCompareRows(a,b){return [['Revenue',a.rev,b.rev],['Expenses',a.exp,b.exp],['Net profit / (loss)',a.profit,b.profit],['Total assets',a.assets,b.assets],['Total liabilities',a.liabilities,b.liabilities],['Total equity',a.equity,b.equity],['Trial balance debit',a.trialDr,b.trialDr],['Trial balance credit',a.trialCr,b.trialCr]].map(([n,x,y])=>{const d=r2(y-x),pct=Math.abs(x)>.005?(d/Math.abs(x))*100:null;return `<tr><td>${esc(ERPText.text(n))}</td><td class="n">${fmt(x)}</td><td class="n">${fmt(y)}</td><td class="n ${d<-.005?'bad':d>.005?'good':''}">${fmt(d)}</td><td class="n">${pct===null?'—':pct.toFixed(1)+'%'}</td></tr>`;}).join('');}
function vFinCompare(){const q=finCompareState,a=finPeriodTotals(q.aFrom||`${new Date().getFullYear()}-01-01`,q.aTo||today()),b=finPeriodTotals(q.bFrom||`${new Date().getFullYear()}-01-01`,q.bTo||today());
 return `<h2>${ERPText.markupLabel("Comparative financial statements")}</h2><div class="card"><p class="muted">Compare posted ledger results across two date ranges. This is a management comparison, not a substitute for a formally approved financial statement.</p><form class="grid" onsubmit="return finCompareRun(event)"><label>Period A — from<input type="date" name="aFrom" value="${q.aFrom}" required></label><label>Period A — to<input type="date" name="aTo" value="${q.aTo}" required></label><label>Period B — from<input type="date" name="bFrom" value="${q.bFrom}" required></label><label>Period B — to<input type="date" name="bTo" value="${q.bTo}" required></label><button>${ERPText.markupLabel("Compare periods")}</button></form></div><div class="card"><h3>${ERPText.markupLabel("Comparative summary · SAR")}</h3><table><tr><th>${ERPText.markupLabel("Measure")}</th><th class="n">${ERPText.markupLabel("Period A")}</th><th class="n">${ERPText.markupLabel("Period B")}</th><th class="n">${ERPText.markupLabel("Change (B − A)")}</th><th class="n">${ERPText.markupLabel("Change %")}</th></tr>${finCompareRows(a,b)}</table><p class="muted">Period A: ${q.aFrom||'FY start'} ${ERPText.markupLabel("to")} ${q.aTo||today()} · Period B: ${q.bFrom||'FY start'} ${ERPText.markupLabel("to")} ${q.bTo||today()}</p></div>`;
}
function finAssetControl(){const asOf=today(), gl=sums(null,asOf), assets=S.assets.filter(a=>!a.disposal||a.disposal.date>asOf), regCost=r2(assets.reduce((n,a)=>n+Number(a.cost||0),0)),regAccum=r2(assets.reduce((n,a)=>n+Number(a.accum||0),0)),glCost=balOf(gl,'1500'),glAccum=balOf(gl,'1510');
 const rows=assets.map(a=>{const months=Math.max(0,Math.min(a.life*12,((new Date(asOf+'T12:00:00').getFullYear()-new Date(a.date+'T12:00:00').getFullYear())*12)+(new Date(asOf+'T12:00:00').getMonth()-new Date(a.date+'T12:00:00').getMonth())));const expected=r2(Math.min(a.cost-a.salvage,(a.cost-a.salvage)/(a.life*12)*months));const diff=r2(a.accum-expected);return `<tr><td>${esc(a.id)}</td><td>${esc(a.name)}</td><td class="n">${fmt(a.cost)}</td><td class="n">${fmt(a.accum)}</td><td class="n">${fmt(expected)}</td><td class="n ${Math.abs(diff)>.01?'bad':'good'}">${fmt(diff)}</td><td>${(a.runs||[]).length} runs</td></tr>`;}).join('')||'<tr><td colspan="7">No fixed assets recorded</td></tr>';
 return `<div class="card"><h3>${ERPText.markupLabel("Fixed asset control check")}</h3><p class="muted">Read-only comparison as at ${asOf}. Expected depreciation is straight-line by completed months; timing conventions may differ from your approved policy and require review.</p><div class="kpis"><div class="kpi"><span>Register cost</span><b>${foMoney(regCost)}</b></div><div class="kpi"><span>GL cost · 1500</span><b>${foMoney(glCost)}</b></div><div class="kpi"><span>Register accumulated</span><b>${foMoney(regAccum)}</b></div><div class="kpi"><span>GL accumulated · 1510</span><b>${foMoney(glAccum)}</b></div></div><p>Cost variance: <b class="${Math.abs(regCost-glCost)>.01?'bad':'good'}">${foMoney(r2(regCost-glCost))}</b> · Accumulated depreciation variance: <b class="${Math.abs(regAccum-glAccum)>.01?'bad':'good'}">${foMoney(r2(regAccum-glAccum))}</b></p><table><tr><th>${ERPText.markupLabel("Asset")}</th><th>${ERPText.markupLabel("Name")}</th><th class="n">${ERPText.markupLabel("Cost")}</th><th class="n">${ERPText.markupLabel("Recorded accum.")}</th><th class="n">${ERPText.markupLabel("Expected accum.")}</th><th class="n">${ERPText.markupLabel("Difference")}</th><th>${ERPText.markupLabel("Dep. runs")}</th></tr>${rows}</table></div>`;
}
function finCashForecast(){const t=today(),bank=reconciliationAccounts(),m=sums(null,t),cash=r2(bank.reduce((n,j)=>n+balOf(m,j.account),0));
 const ar=S.invoices.map(i=>({date:i.due||i.date,amount:r2(invCalc(i).out),name:i.no||i.id})).filter(x=>x.amount>.005&&x.date>=t).sort((a,b)=>a.date.localeCompare(b.date));
 const ap=S.bills.map(i=>({date:i.due||i.date,amount:r2(i.total-(i.paid||0)),name:i.no||i.id})).filter(x=>x.amount>.005&&x.date>=t).sort((a,b)=>a.date.localeCompare(b.date));
 const pr=S.payrolls.slice().sort((a,b)=>String(b.period).localeCompare(String(a.period)))[0], payroll=r2((pr?.lines||[]).reduce((n,l)=>n+Number(l.net||0),0));
 const assumptions=S.cashForecastAssumptions||{};const vat=Number(assumptions.vat||0),commit=Number(assumptions.commit||0),payDate=assumptions.payDate||'';
 const due=(arr,days)=>r2(arr.filter(x=>x.date<=addDays(t,days)).reduce((n,x)=>n+x.amount,0));
 const horizons=[30,60,90].map(d=>({d,inflow:due(ar,d),outflow:due(ap,d)+(payDate&&payDate<=addDays(t,d)?payroll:0)+(d>=30?vat+commit:0)}));
 return `<h2>${ERPText.markupLabel("Cash-flow forecast")}</h2><div class="card"><p class="muted">Indicative forecast from posted cash/bank balances, open customer invoices, open supplier bills and the latest saved payroll run. VAT and other operating commitments are user-entered assumptions. Confirm expected payment dates before relying on this forecast.</p><div class="kpis"><div class="kpi"><span>Current cash & bank</span><b>${foMoney(cash)}</b></div><div class="kpi"><span>Open receivables</span><b>${foMoney(ar.reduce((n,x)=>n+x.amount,0))}</b></div><div class="kpi"><span>Open payables</span><b>${foMoney(ap.reduce((n,x)=>n+x.amount,0))}</b></div><div class="kpi"><span>Latest payroll net</span><b>${foMoney(payroll)}</b></div></div><form class="grid" onsubmit="return finSaveCashAssumptions(event)"><label>${ERPText.markupLabel("Next payroll payment date")}<input type="date" name="payDate" value="${esc(payDate)}"></label><label>${ERPText.markupLabel("Expected VAT payment / refund (positive = payment)")}<input type="number" step="0.01" name="vat" value="${vat}"></label><label>${ERPText.markupLabel("Other operating commitments within 30 days")}<input type="number" step="0.01" name="commit" value="${commit}"></label><button>${ERPText.markupLabel("Save forecast assumptions")}</button></form><table><tr><th>${ERPText.markupLabel("Horizon")}</th><th class="n">${ERPText.markupLabel("Expected receipts")}</th><th class="n">${ERPText.markupLabel("Expected payments")}</th><th class="n">${ERPText.markupLabel("Indicative closing cash")}</th></tr>${horizons.map(x=>`<tr><td>${x.d} ${ERPText.markupLabel("days")}</td><td class="n">${foMoney(x.inflow)}</td><td class="n">${foMoney(x.outflow)}</td><td class="n">${foMoney(r2(cash+x.inflow-x.outflow))}</td></tr>`).join('')}</table><p class="muted">Forecast excludes unentered purchase commitments, unbilled revenue, financing, tax timing differences and uncertain collections. It does not automatically post journals.</p></div>`;
}
function finSaveCashAssumptions(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));const vat=Number(f.vat||0),commit=Number(f.commit||0);if(!Number.isFinite(vat)||!Number.isFinite(commit)||commit<0) return toast('Enter valid forecast amounts; commitments cannot be negative.',true);S.cashForecastAssumptions={payDate:f.payDate||'',vat,commit,updatedAt:new Date().toISOString()};auditLog('cash forecast','assumptions','updated VAT, payroll date and operating commitments');save();render();toast('Forecast assumptions saved');return false;}
function finSaveReconReview(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));const kind=f.kind,id=f.record,reviewer=String(f.reviewer||'').trim(),evidence=String(f.evidence||'').trim();if(!reviewer) return toast('Enter the reviewer name.',true);const list=kind==='bank'?S.bankRecons:S.partyRecons,rec=list.find(x=>x.id===id);if(!rec)return toast('Reconciliation record not found.',true);rec.review={reviewer,evidence,notes:String(f.notes||'').trim(),reviewedAt:new Date().toISOString()};auditLog('reconciliation review',id,`reviewed by ${reviewer}; evidence ${evidence||'not referenced'}`);save();render();toast('Reviewer sign-off recorded');return false;}
function finReviewPanel(){const opts=[...S.bankRecons.map(x=>({id:x.id,label:`Bank · ${x.account} · ${x.from} to ${x.to}`,kind:'bank',r:x})),...S.partyRecons.map(x=>({id:x.id,label:`${x.kind==='cust'?'Customer':'Supplier'} · ${x.partyName} · ${x.asOf}`,kind:'party',r:x}))];return `<div class="card"><h3>${ERPText.markupLabel("Reconciliation evidence & reviewer sign-off")}</h3><p class="muted">Record an evidence reference (for example, a statement filename in the connected folder) and the independent reviewer's name. This is a manual local record, not authenticated approval.</p><form class="grid" onsubmit="return finSaveReconReview(event)"><label>${ERPText.markupLabel("Reconciliation")}<select name="record" required>${opts.map(x=>`<option value="${x.id}" data-kind="${x.kind}">${esc(x.label)}</option>`).join('')}</select></label><label>${ERPText.markupLabel("Type")}<select name="kind"><option value="bank">${ERPText.markupLabel("Bank")}</option><option value="party">${ERPText.markupLabel("Customer / supplier")}</option></select></label><label>Reviewer name<input name="reviewer" required></label><label>${ERPText.markupLabel("Evidence reference")}<input name="evidence" placeholder="Statement / evidence filename or reference"></label><label>${ERPText.markupLabel("Review notes")}<input name="notes"></label><button ${opts.length?'':'disabled'}>${ERPText.markupLabel("Record reviewer sign-off")}</button></form><table><tr><th>${ERPText.markupLabel("Record")}</th><th>${ERPText.markupLabel("Reviewer")}</th><th>${ERPText.markupLabel("Evidence reference")}</th><th>${ERPText.markupLabel("Reviewed")}</th></tr>${opts.map(x=>`<tr><td>${esc(x.label)}</td><td>${esc(x.r.review?.reviewer||'Pending')}</td><td>${esc(x.r.review?.evidence||'—')}</td><td>${esc(x.r.review?.reviewedAt||'—')}</td></tr>`).join('')||'<tr><td colspan="4">No reconciliation records</td></tr>'}</table></div>`;}

