/* Settings directory: groups are determined by existing form/handler IDs to preserve all rendered controls
   in both languages, including future cards (Other). Search only labels, never company field values. */
const stlT=(en,ar)=>ERPText.language==='ar'?ar:en;
const STL_GROUPS=[
  ['company','🏢','Company','الشركة','Profile, letterhead, stamp and taxes','البيانات والترويسة والختم والضرائب'],
  ['access','👥','Access & workspaces','الوصول ومساحات العمل','User administration and request routing','إدارة المستخدمين وتوجيه الطلبات'],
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
let stlTab='company',stlUsers=false,stlIndex=[],stlCollapsed=typeof window.matchMedia==='function'&&window.matchMedia('(max-width: 1000px)').matches;
// Confirm navigation only after an actual editable field differs from its form's initial state.
function stlMayLeave(){
  const controls=document.querySelectorAll('#app[data-view=set] .stl-body form :is(input,select,textarea)');
  // Approval artwork is an asynchronous editor whose controls are populated dynamically.
  // Compare its in-memory draft with the last confirmed server state, not HTML defaults.
  const approvalForm=document.querySelector('#app[data-view=set] .stl-body form[onsubmit*="saveCompanyApproval"]');
  const draft=approvalForm&&typeof approvalEditors!=='undefined'?approvalEditors.get(approvalForm)?.draft:null;
  const confirmed=window.ERPCloud?.state?.remote?.companyApprovalArtwork||{};
  const artworkDirty=draft&&[...new Set([...Object.keys(draft),...Object.keys(confirmed)])].some(key=>draft[key]!==confirmed[key]);
  const dirty=artworkDirty||[...controls].some(el=>{
    if(approvalForm&&el.form===approvalForm)return false;
    // The ZATCA diagnostics/onboarding inputs have their own result and save lifecycle.
    if(el.form?.hasAttribute('data-zatca-onboarding'))return false;
    if(el.disabled||el.readOnly||['button','submit','reset','hidden'].includes(el.type))return false;
    if(el.type==='file')return el.files.length>0;
    if(['checkbox','radio'].includes(el.type))return el.checked!==el.defaultChecked;
    if(el.tagName==='SELECT'){
      const options=[...el.options], defaults=options.filter(o=>o.defaultSelected);
      if(!el.multiple&&!defaults.length)return el.selectedIndex!==options.findIndex(o=>!o.disabled);
      return options.some(o=>o.selected!==o.defaultSelected);
    }
    return el.value!==el.defaultValue;
  });
  return !dirty||confirm(stlT('You have unsaved settings changes. Leave this section without saving?','لديك تعديلات غير محفوظة. هل تريد مغادرة القسم دون حفظها؟'));
}
function stlOpen(k){
  if(k===stlTab&&!stlUsers)return true;
  if(!stlMayLeave())return false;
  stlTab=k;stlUsers=false;render();window.scrollTo?.({top:0});return true;
}
function stlShowUsers(){if(!stlMayLeave())return;stlTab='access';stlUsers=true;if(view!=='set')go('set','settings');else render();window.scrollTo?.({top:0});}
// Keep the index limited to rendered, authorized cards and their labels, never field values.
const stlIcons={company:'M4 21V7l8-4 8 4v14M9 21v-5h6v5M8 9h1m6 0h1M8 13h1m6 0h1',access:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m7-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8m12 10v-2a4 4 0 0 0-3-4m-2-12a4 4 0 0 1 0 8',accounting:'M5 3h14v18H5zM8 7h8M8 11h3m2 0h3M8 15h3m2 0h3',einvoice:'M6 3h9l4 4v14H6zM14 3v5h5M9 12h6m-6 4h6',templates:'M4 4h16v16H4zM4 9h16M10 9v11',data:'M4 7c0-5 16-5 16 0v10c0 5-16 5-16 0zM4 7c0 5 16 5 16 0m-16 5c0 5 16 5 16 0',other:'M4 12h16M12 4v16',all:'M4 5h16M4 12h16M4 19h16'};
function stlIcon(k){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+stlIcons[k]+'"/></svg>';}
function stlNormalize(v){return String(v||'').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').trim();}
function stlLabels(card){return [...card.querySelectorAll('label')].flatMap(l=>{
  const label=[...l.childNodes].filter(n=>n.nodeType===3||n.nodeType===1&&!n.matches('input,select,textarea,button')&&!n.querySelector('input,select,textarea,button')).map(n=>n.textContent).join(' ').trim();
  return [label,ERPText.arabic(label)];
}).join(' ');}
function stlGroupCompany(card){
  const grid=card.querySelector('form[onsubmit*="saveCompany("] > .grid');if(!grid)return;
  const sections=[
    ['Legal identity','الهوية النظامية',['nameEn','nameAr','crn','vatNo']],
    ['Registered address & contact','العنوان والتواصل',['street','city','postal','phone']],
    ['Bank details on invoices','البيانات البنكية في الفواتير',['bankAccName','bankAccNo','bankName','bankIban','bankAccName2','bankAccNo2','bankName2','bankIban2','bankAccName3','bankAccNo3','bankName3','bankIban3','defaultBank']],
    ['Fiscal year','السنة المالية',['fyStart','fyEnd']]
  ];
  const wrap=document.createElement('div');wrap.className='stl-fields';
  for(const [en,ar,names] of sections){
    const section=document.createElement('section');section.className='stl-field-section';
    const h=document.createElement('h4');h.textContent=stlT(en,ar);section.append(h);
    const row=document.createElement('div');row.className='grid';
    for(const name of names){const field=grid.querySelector('[name="'+name+'"]')?.closest('label');if(field){if(['street','bankAccName'].includes(name))field.classList.add('stl-wide');row.append(field);}}
    section.append(row);wrap.append(section);
  }
  if(grid.children.length){grid.before(wrap);}else grid.replaceWith(wrap);
}
function stlSearch(input){
  const target=document.querySelector('[data-stl-results]');if(!target)return;
  const q=stlNormalize(input.value),words=q.split(/\s+/).filter(Boolean);
  if(!q){target.hidden=true;target.textContent='';return;}
  const results=stlIndex.filter(x=>words.every(w=>x.search.includes(w)));
  target.hidden=false;
  target.innerHTML='<p class="stl-search-status">'+esc(stlT(results.length+' matches',results.length+' نتائج'))+'</p>'+results.map(x=>'<button type="button" data-stl-result="'+x.id+'" onclick="stlFocus(\''+x.group+'\',\''+x.id+'\')"><span>'+esc(x.title)+'</span><small>'+esc(x.groupTitle)+'</small></button>').join('');
}
function stlFocus(group,id){if(!stlOpen(group))return;const input=document.querySelector('#stl-search-input');if(input){input.value='';stlSearch(input);}requestAnimationFrame(()=>{const card=document.querySelector('[data-stl-card="'+id+'"]');if(!card)return;if(card.tagName==='DETAILS')card.open=true;const heading=card.querySelector('h3,summary')||card;heading.tabIndex=-1;heading.focus({preventScroll:true});card.scrollIntoView({block:'start'});});}
function stlToggleDirectory(button){
  stlCollapsed=!stlCollapsed;
  button.setAttribute('aria-expanded',String(!stlCollapsed));
  button.closest('.stl-sidebar').dataset.stlCollapsed=String(stlCollapsed);
}
function stlSearchKeys(event){if(event.key==='Escape'){event.target.value='';stlSearch(event.target);}else if(event.key==='ArrowDown'){event.preventDefault();document.querySelector('[data-stl-results] button')?.focus();}}
// The users page (its own page with its own checks) shown inside Settings.
function stlUsersPanel(){
  return `<header class="stl-head"><h3>${esc(stlT('Users & permissions','المستخدمون والصلاحيات'))}</h3><p class="muted">${esc(stlT('Accounts, access rights, security log, backups and integrity.','الحسابات والصلاحيات وسجل الأمان والنسخ الاحتياطية والسلامة.'))}</p></header>
    <div class="actions"><button type="button" class="ghost" onclick="stlOpen('access')">${esc(stlT('Back to settings','العودة للإعدادات'))}</button><a class="ghost" href="admin.html" target="_blank" rel="noopener">${esc(stlT('Open in a new tab','فتح في تبويب جديد'))}</a></div>
    <iframe class="stl-users" data-stl-users title="${esc(stlT('Users & permissions','المستخدمون والصلاحيات'))}" src="admin.html?embed=1"></iframe>`;
}
function stlLayout(html){
  const tpl=document.createElement('template');tpl.innerHTML=html;
  const root=tpl.content,cards=[...root.children].filter(e=>e.classList?.contains('card'));
  if(!cards.length)return html;
  const groups=new Map(STL_GROUPS.map(g=>[g[0],[]]));
  stlIndex=[];
  for(const c of cards){
    const k=stlGroupOf(c),g=STL_GROUPS.find(x=>x[0]===k);
    const rawTitle=(c.querySelector('h3,summary')||c.querySelector('button'))?.textContent.trim()||stlT(g[2],g[3]);
    const title=ERPText.text(rawTitle);
    const id=k+'-'+groups.get(k).length;
    c.dataset.stlCard=id;c.dataset.stlCategory=k;
    if(c.hasAttribute('data-accounting-reset'))c.classList.add('stl-danger');
    if(c.querySelector('a[href="api/archive"]')){const caution=document.createElement('p');caution.className='stl-caution';caution.textContent=stlT('Restoring an archive replaces company data. Verify a current backup before restoring.','استعادة الأرشيف تستبدل بيانات الشركة. تأكد من وجود نسخة احتياطية حالية قبل الاستعادة.');c.querySelector('.actions')?.before(caution);}
    if(c.querySelector('[onclick*="openRequests(true)"]')&&!c.querySelector('h3')){const h=document.createElement('h3');h.textContent=stlT('Request routing','توجيه الطلبات');c.prepend(h);}
    stlIndex.push({id,group:k,title,groupTitle:stlT(g[2],g[3]),search:stlNormalize([title,rawTitle,stlLabels(c),...g.slice(2)].join(' '))});
    stlGroupCompany(c);groups.get(k).push(c);
  }
  const used=STL_GROUPS.filter(g=>groups.get(g[0]).length);
  if(stlTab!=='all'&&!used.some(g=>g[0]===stlTab))stlTab=used[0][0];
  const head=[...root.children].filter(e=>!e.classList?.contains('card')&&!e.classList?.contains('workspace-outline'));
  // "All settings" shows every group on one page, for browsing or searching the page.
  const navAll=`<button type="button" class="stl-tab stl-all${stlTab==='all'?' on':''}" data-stl="all" aria-current="${stlTab==='all'?'page':'false'}" onclick="stlOpen('all')"><span class="stl-icon" aria-hidden="true">${stlIcon('all')}</span><span><b>${esc(stlT('All settings','كل الإعدادات'))}</b><small>${esc(stlT('Every group on one page','كل المجموعات في صفحة واحدة'))}</small></span><em>${cards.length}</em></button>`;
  const nav=used.map(([k,icon,en,ar,den,dar])=>`<button type="button" class="stl-tab${k===stlTab?' on':''}" data-stl="${k}" aria-current="${k===stlTab?'page':'false'}" onclick="stlOpen('${k}')"><span class="stl-icon" aria-hidden="true">${stlIcon(k)}</span><span><b>${esc(stlT(en,ar))}</b><small>${esc(stlT(den,dar))}</small></span><em>${groups.get(k).length}</em></button>`).join('');
  const box=document.createElement('div');box.className='stl';
  box.innerHTML=`<aside class="stl-sidebar" data-stl-collapsed="${stlCollapsed}"><div class="stl-sidebar-heading">${esc(stlT('Settings directory','دليل الإعدادات'))}</div><div class="stl-search"><label for="stl-search-input">${esc(stlT('Find a setting','البحث عن إعداد'))}</label><input id="stl-search-input" type="search" autocomplete="off" placeholder="${esc(stlT('e.g. VAT, approval, backup','مثال: الضريبة، الاعتماد، النسخ الاحتياطي'))}" oninput="stlSearch(this)" onkeydown="stlSearchKeys(event)"><div data-stl-results hidden role="region" aria-live="polite"></div></div><button type="button" class="stl-directory-toggle" aria-expanded="${!stlCollapsed}" aria-controls="stl-directory-nav" onclick="stlToggleDirectory(this)"><span>${esc(stlTab==='all'?stlT('All settings','كل الإعدادات'):stlT(STL_GROUPS.find(g=>g[0]===stlTab)[2],STL_GROUPS.find(g=>g[0]===stlTab)[3]))}</span><span class="stl-directory-toggle-show">${esc(stlT('Show sections','عرض الأقسام'))}</span><span class="stl-directory-toggle-hide">${esc(stlT('Hide sections','إخفاء الأقسام'))}</span></button><nav id="stl-directory-nav" class="stl-nav" aria-label="${esc(stlT('Settings sections','أقسام الإعدادات'))}">${nav}${navAll}</nav><p class="stl-sidebar-note">${esc(stlT('Each panel is saved independently.','يتم حفظ كل قسم بصورة مستقلة.'))}</p></aside><section class="stl-body" data-stl-body="${stlTab}"></section>`;
  const body=box.querySelector('.stl-body');
  if(stlUsers){body.innerHTML=stlUsersPanel();const out0=document.createElement('div');for(const h of head)out0.append(h);out0.append(box);return out0.innerHTML;}
  for(const g of stlTab==='all'?used:[STL_GROUPS.find(x=>x[0]===stlTab)]){
    body.insertAdjacentHTML('beforeend',`<header class="stl-head" data-stl-group="${g[0]}"><div class="stl-head-title"><h3>${esc(stlT(g[2],g[3]))}</h3><span class="stl-count">${groups.get(g[0]).length} ${esc(stlT("sections","أقسام"))}</span></div><p class="muted">${esc(stlT(g[4],g[5]))}</p></header>`);
    for(const c of groups.get(g[0]))body.append(c);
  }
  const out=document.createElement('div');for(const h of head)out.append(h);out.append(box);
  return out.innerHTML;
}
if(typeof VIEWS!=='undefined'&&VIEWS.set){const stlBase=VIEWS.set;VIEWS.set=function(){const html=stlBase.apply(this,arguments);try{return stlLayout(html);}catch(e){console.warn('settings layout',e);return html;}};}

if(typeof go==='function'){const stlGoBase=go;go=function(v){if(v!=='set'&&view==='set'&&!stlMayLeave())return;if(v!=='set')stlUsers=false;return stlGoBase.apply(this,arguments);};}
