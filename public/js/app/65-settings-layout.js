/* Settings layout (owner, 30 Dec 2026): the settings page was one long column of thirteen cards. It is now a side menu
   of groups; one group shows at a time. The cards themselves (their fields, buttons and checks) do not change. A card
   is placed by what it does (its form, id or button), not by its title, so the grouping is the same in Arabic and
   English; a card not listed here goes to "Other", so a new card never disappears. */
const stlT=(en,ar)=>ERPText.language==='ar'?ar:en;
const STL_GROUPS=[
  ['company','🏢','Company','الشركة','Profile, letterhead, stamp and taxes','البيانات والترويسة والختم والضرائب'],
  ['access','👥','Users & access','المستخدمون والصلاحيات','Users, workspaces and request routing','المستخدمون ومساحات العمل وتوجيه الطلبات'],
  ['accounting','📒','Accounting','المحاسبة','Period locks and reconciliation accounts','إقفال الفترات وحسابات التسوية'],
  ['einvoice','🧾','E-invoicing','الفوترة الإلكترونية','ZATCA readiness and onboarding','جاهزية وربط هيئة الزكاة'],
  ['templates','📝','Templates','القوالب','Document terms and letterheads','شروط المستندات والترويسات'],
  ['data','💾','Data & backups','البيانات والنسخ الاحتياطي','Archive, data by year, start from zero','الأرشيف والبيانات حسب السنة والتصفير'],
  ['other','⚙️','Other','أخرى','Other settings','إعدادات أخرى']
];
// Where each card goes, by what it does.
function stlGroupOf(el){
  const has=sel=>!!el.matches?.(sel)||!!el.querySelector?.(sel);
  if(has('[onsubmit*="saveCompany("]')||el.id==='letterhead-settings'||el.id==='company-approval-settings'||el.id==='sec-vat')return 'company';
  if(has('[onclick*="openSecuritySettings"]')||has('[onsubmit*="saveCompanyWorkspaces"]')||has('[onclick*="openRequests(true)"]'))return 'access';
  if(el.id==='sec-locks'||has('[onsubmit*="saveLedgerMapping"]'))return 'accounting';
  if(has('[onclick*="loadZatcaReadiness"],[onsubmit*="zatca"]'))return 'einvoice';
  if(el.hasAttribute?.('data-settings-template'))return 'templates';
  if(has('[onclick*="ivuBackup"]')||el.id==='year-archive'||el.hasAttribute?.('data-accounting-reset'))return 'data';
  return 'other';
}
let stlTab='company',stlUsers=false;
function stlOpen(k){stlTab=k;stlUsers=false;render();window.scrollTo?.({top:0});}
function stlShowUsers(){stlTab='access';stlUsers=true;if(view!=='set')go('set','settings');else render();window.scrollTo?.({top:0});}
// The users page (its own page with its own checks) shown inside Settings.
function stlUsersPanel(){
  return `<header class="stl-head"><h3>${esc(stlT('Users & permissions','المستخدمون والصلاحيات'))}</h3><p class="muted">${esc(stlT('Accounts, access rights, security log, backups and integrity.','الحسابات والصلاحيات وسجل الأمان والنسخ الاحتياطية والسلامة.'))}</p></header>
    <div class="actions"><button type="button" class="ghost" onclick="stlOpen('access')">${esc(stlT('Back to settings','العودة للإعدادات'))}</button><a class="ghost" href="admin.html" target="_blank" rel="noopener">${esc(stlT('Open in a new tab','فتح في تبويب جديد'))}</a></div>
    <iframe class="stl-users" data-stl-users title="${esc(stlT('Users & permissions','المستخدمون والصلاحيات'))}" src="admin.html?embed=1"></iframe>`;
}
function stlLayout(html){
  const tpl=document.createElement('template');tpl.innerHTML=html;
  const root=tpl.content,cards=[...root.children].filter(e=>e.classList?.contains('card'));
  if(cards.length<4)return html;
  const groups=new Map(STL_GROUPS.map(g=>[g[0],[]]));
  for(const c of cards)groups.get(stlGroupOf(c)).push(c);
  const used=STL_GROUPS.filter(g=>groups.get(g[0]).length);
  if(stlTab!=='all'&&!used.some(g=>g[0]===stlTab))stlTab=used[0][0];
  const head=[...root.children].filter(e=>!e.classList?.contains('card')&&!e.classList?.contains('workspace-outline'));
  // "All settings" shows every group on one page, for browsing or searching the page.
  const navAll=`<button type="button" class="stl-tab stl-all${stlTab==='all'?' on':''}" data-stl="all" aria-current="${stlTab==='all'?'page':'false'}" onclick="stlOpen('all')"><span class="stl-icon" aria-hidden="true">☰</span><span><b>${esc(stlT('All settings','كل الإعدادات'))}</b><small>${esc(stlT('Every group on one page','كل المجموعات في صفحة واحدة'))}</small></span><em>${cards.length}</em></button>`;
  const nav=used.map(([k,icon,en,ar,den,dar])=>`<button type="button" class="stl-tab${k===stlTab?' on':''}" data-stl="${k}" aria-current="${k===stlTab?'page':'false'}" onclick="stlOpen('${k}')"><span class="stl-icon" aria-hidden="true">${icon}</span><span><b>${esc(stlT(en,ar))}</b><small>${esc(stlT(den,dar))}</small></span><em>${groups.get(k).length}</em></button>`).join('');
  const box=document.createElement('div');box.className='stl';
  box.innerHTML=`<nav class="stl-nav" aria-label="${esc(stlT('Settings sections','أقسام الإعدادات'))}">${nav}${navAll}</nav><section class="stl-body" data-stl-body="${stlTab}"></section>`;
  const body=box.querySelector('.stl-body');
  if(stlUsers){body.innerHTML=stlUsersPanel();const out0=document.createElement('div');for(const h of head)out0.append(h);out0.append(box);return out0.innerHTML;}
  for(const g of stlTab==='all'?used:[STL_GROUPS.find(x=>x[0]===stlTab)]){
    body.insertAdjacentHTML('beforeend',`<header class="stl-head" data-stl-group="${g[0]}"><h3>${esc(stlT(g[2],g[3]))}</h3><p class="muted">${esc(stlT(g[4],g[5]))}</p></header>`);
    for(const c of groups.get(g[0]))body.append(c);
  }
  const out=document.createElement('div');for(const h of head)out.append(h);out.append(box);
  return out.innerHTML;
}
if(typeof VIEWS!=='undefined'&&VIEWS.set){const stlBase=VIEWS.set;VIEWS.set=function(){const html=stlBase.apply(this,arguments);try{return stlLayout(html);}catch(e){console.warn('settings layout',e);return html;}};}

if(typeof go==='function'){const stlGoBase=go;go=function(v){if(v!=='set')stlUsers=false;return stlGoBase.apply(this,arguments);};}
