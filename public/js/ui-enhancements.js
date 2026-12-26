/* Presentation-only helpers. Never alter ERP data, permissions, or native select options. */
(function(){
  'use strict';
  const SEARCH_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.7" cy="10.7" r="6.2"/><path d="m16 16 4 4"/></svg>';
  const SELECTOR='select.la,select.ja,select[name="account"],select[name="journal"],select[data-party-lookup],select.account-select,select.journal-select';
  const app=document.getElementById('app');
  let lookup=null, scheduled=false, currentRoute=null;
  const create=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=ERPText.text(text);return el;};
  const searchable=s=>!s.multiple&&s.size<=1&&!s.closest('.stg')&&(s.matches(SELECTOR)||s.options.length>18);
  function closeLookup(focus=false){
    if(!lookup)return;
    const {panel,trigger}=lookup;lookup=null;panel.remove();trigger.setAttribute('aria-expanded','false');
    if(focus&&trigger.isConnected)trigger.focus();
  }
  function positionLookup(){
    if(!lookup)return;
    if(!lookup.sel.isConnected){closeLookup();return;}
    const {trigger,panel}=lookup,r=trigger.getBoundingClientRect(),w=panel.offsetWidth,h=panel.offsetHeight;
    panel.style.left=Math.max(8,Math.min(r.left,innerWidth-w-8))+'px';
    panel.style.top=Math.max(8,Math.min(r.bottom+6,innerHeight-h-8))+'px';
  }
  function openLookup(sel,trigger){
    if(sel.disabled)return;
    if(lookup?.sel===sel){closeLookup(true);return}
    closeLookup();
    const panel=create('div','select-lookup-pop');panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Find an option');
    const label=create('label',null,'Find an account or option');
    const input=create('input');input.type='search';input.placeholder='Search code or name…';input.autocomplete='off';label.append(input);
    const results=create('div','select-lookup-results');results.setAttribute('role','listbox');results.setAttribute('aria-label','Matching options');
    const hint=create('div','select-lookup-hint','Choose an option to apply. Esc to cancel.');
    panel.append(label,results,hint);document.body.append(panel);
    trigger.setAttribute('aria-expanded','true');lookup={sel,trigger,panel,input,results,items:[],active:0};
    function mark(){lookup.items.forEach((b,i)=>b.setAttribute('aria-selected',String(i===lookup.active)));const b=lookup.items[lookup.active];if(b){const top=b.offsetTop-results.offsetTop;if(top<results.scrollTop)results.scrollTop=top;else if(top+b.offsetHeight>results.scrollTop+results.clientHeight)results.scrollTop=top+b.offsetHeight-results.clientHeight;}}
    function choose(index,expected){
      const options=sel.options;
      if(options[index]!==expected){refresh();return;}if(!options[index]||options[index].disabled||options[index].parentElement?.disabled)return;
      sel.selectedIndex=index;closeLookup();
      // Same observable behavior as selecting an option with the native dropdown.
      sel.dispatchEvent(new Event('input',{bubbles:true}));
      sel.dispatchEvent(new Event('change',{bubbles:true}));
    }
    function refresh(){
      if(!lookup||lookup.sel!==sel)return;
      const normalize=text=>text.toLowerCase().replace(/[أإآٱ]/g,'ا').replace(/[ـً-ٟ]/g,'');
      const q=normalize(input.value.trim());
      const matches=Array.from(sel.options).map((opt,index)=>({opt,index})).filter(({opt})=>!opt.disabled&&!opt.parentElement?.disabled&&(!q||normalize(opt.text+' '+opt.value+' '+(opt.dataset.optionSearch||'')).includes(q)));
      results.replaceChildren();lookup.items=[];lookup.active=0;
      for(const {opt,index} of matches.slice(0,60)){
        const b=create('button');b.textContent=opt.text||opt.value||ERPText.text('Empty option');b.type='button';b.setAttribute('role','option');b.setAttribute('aria-selected','false');b.addEventListener('click',()=>choose(index,opt));results.append(b);lookup.items.push(b);
      }
      if(!matches.length)results.append(create('p',null,'No matching options.'));
      hint.textContent=matches.length>60?'Showing 60 of '+matches.length+' options. Refine your search.':ERPText.text("Choose an option to apply. Esc to cancel.");
      mark();positionLookup();
    }
    input.addEventListener('input',refresh);
    input.addEventListener('keydown',e=>{
      if(!lookup||lookup.sel!==sel)return;
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeLookup(true);}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const n=lookup.items.length;if(n)lookup.active=(lookup.active+(e.key==='ArrowDown'?1:n-1))%n;mark();}
      if(e.key==='Enter'){e.preventDefault();lookup.items[lookup.active]?.click();}
    });
    refresh();input.focus();
  }
  const disabledObserver=new MutationObserver(records=>{for(const r of records){const s=r.target;s.parentElement?.querySelector('.select-lookup-trigger')?.toggleAttribute('disabled',s.disabled);}});
  function attachSelect(sel){
    if(sel.dataset.lookupReady==='1'){const trigger=sel.parentElement?.querySelector('.select-lookup-trigger');if(trigger)trigger.disabled=sel.disabled;return;}if(!searchable(sel))return;
    sel.dataset.lookupReady='1';
    const wrap=create('span','select-lookup-wrap'),trigger=create('button','select-lookup-trigger');trigger.type='button';trigger.innerHTML=SEARCH_ICON;trigger.title='Search options';trigger.setAttribute('aria-label','Search options for '+(sel.name||sel.title||'this field'));trigger.setAttribute('aria-expanded','false');trigger.setAttribute('aria-haspopup','dialog');
    sel.parentNode.insertBefore(wrap,sel);wrap.append(sel,trigger);
    trigger.addEventListener('click',()=>openLookup(sel,trigger));
    trigger.disabled=sel.disabled;
  }
  function enhanceTable(table){
    if(table.classList.contains('rentalTable')){
      const labels=Array.from(table.rows[0]?.cells||[],cell=>cell.textContent.trim());
      for(const row of Array.from(table.rows).slice(1)){
        if(row.cells.length===labels.length)Array.from(row.cells).forEach((cell,i)=>cell.dataset.mobileLabel=labels[i]);
      }
    }
    wrapTable(table);
  }
  function wrapTable(table){
    if(table.classList.contains('stg')||table.closest('.stwrap,.table-scroll,.st-table-wrap')||table.parentElement?.closest('table'))return;
    const wrap=create('div','table-scroll');table.parentNode.insertBefore(wrap,table);wrap.append(table);
    table.querySelectorAll('td[colspan].muted').forEach(td=>{if(td.parentElement?.cells.length===1&&!td.querySelector('button,input,select,table,form'))td.classList.add('empty-table-cell')});
  }
  const fieldNames={ld:'Description (English)',lda:'Description (Arabic)',lb:'Brand',ldisc:'Discount percent',lu:'Unit of measure',lm:'Mobilization cost',li:'Product or service',la:'Ledger account',lc:'VAT category',lq:'Quantity',lp:'Unit price',lr:'VAT exemption reason',jd:'Line memo',ja:'Ledger account',jdr:'Debit amount',jcr:'Credit amount','sk-q':'Quantity'};
  function enhanceFields(){
    if(!app)return;
    for(const el of app.querySelectorAll('input,textarea,select')){
      if(el.labels?.length||el.hasAttribute('aria-label')||el.type==='hidden')continue;
      const name=Object.keys(fieldNames).find(c=>el.classList.contains(c));
      const label=(name&&fieldNames[name])||el.getAttribute('placeholder')||el.title||(el.name||'').replace(/([A-Z])/g,' $1').replace(/[_-]/g,' ');
      const cell=el.closest('td'),table=cell?.closest('table');
      const column=table?.querySelector('thead tr:last-child')?.cells[cell.cellIndex]||table?.rows[0]?.querySelectorAll('th')[cell.cellIndex];
      const rowLabel=cell?.parentElement?.querySelector('th,[scope=row]')?.textContent.trim();
      const contextual=[rowLabel,column?.textContent.trim()].filter(Boolean).join(' ');
      if(label||contextual)el.setAttribute('aria-label',label||contextual);
    }
  }
  function makeOutline(route){
    if(!['financeops','set','imp'].includes(route))return;
    const sections=[...app.children].filter(e=>e.classList.contains('card')).map(e=>({el:e,title:e.querySelector('h2,h3')?.textContent.trim()})).filter(x=>x.title);
    if(sections.length<4)return;
    const outline=create('details','workspace-outline');outline.append(create('summary',null,'Jump to section · '+sections.length+' sections'));
    const list=create('div','workspace-outline-list');outline.append(list);
    for(const {el,title} of sections){const b=create('button',null,title);b.type='button';b.onclick=()=>el.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});list.append(b)}
    const first=sections[0].el;first.parentNode.insertBefore(outline,first);
  }
  function enhanceWorkspace(){
    scheduled=false;if(!app||!app.children.length)return;
    let route='';try{route=view;}catch{}
    if(lookup&&!lookup.sel.isConnected)closeLookup();
    if(currentRoute!==route){currentRoute=route;window.scrollTo({top:0,behavior:'instant'});}
    const heading=app.querySelector('h2');
    if(!app.querySelector(':scope > .workspace-crumb')){
      const crumbs=create('div','workspace-crumb');
      if(typeof navBack!=='undefined'&&navBack.can()){const b=create('button','ghost nav-back',ERPText.language==='ar'?'→ رجوع':'← Back');b.type='button';b.dataset.back='';b.setAttribute('onclick','navBack.back()');crumbs.append(b);}
      const link=(tag,text,js)=>{const b=create('button','crumb-link');b.type='button';b.setAttribute('onclick',js);b.append(create(tag,null,text));return b;};
      crumbs.append(create('span','crumb-dot'),link('span','Workspace','toggleLauncher(true)'),create('span',null,'/'));
      const module=document.querySelector('#nav .appname')?.textContent||'';
      crumbs.append(module?link('strong',module,'navModule()'):create('strong',null,'SUMOU ERP'));
      if(heading&&heading.textContent.trim()!==module){crumbs.append(create('span',null,'/'),create('span',null,heading.textContent.trim()));}
      app.prepend(crumbs);makeOutline(route);
    }
    app.querySelectorAll('table').forEach(enhanceTable);
    enhanceFields();app.querySelectorAll('select').forEach(attachSelect);
    app.querySelectorAll('tr[onclick],.st-clickable[onclick]').forEach(el=>{if(!el.hasAttribute('tabindex'))el.tabIndex=0;});
  }
  function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(enhanceWorkspace);}}
  if(app){
    // Moving a table takes the cursor out of its fields, so it happens together with the redraw, before anyone can type;
    // one frame later a number being typed was lost without notice.
    new MutationObserver(()=>{app.querySelectorAll('table').forEach(wrapTable);schedule();}).observe(app,{childList:true,subtree:true});disabledObserver.observe(app,{attributes:true,subtree:true,attributeFilter:['disabled']});schedule();}
  // Click/tap menus instead of hover-only dropdowns; clamp to viewport.
  function closeMenus(except=null){document.querySelectorAll('.dd.is-open').forEach(d=>{if(d!==except){d.classList.remove('is-open');d.querySelector('.ddtop')?.setAttribute('aria-expanded','false')}})}
  function openMenu(d){
    closeMenus(d);const btn=d.querySelector('.ddtop'),panel=d.querySelector('.ddpanel'),r=btn.getBoundingClientRect();
    const w=Math.min(panel.classList.contains('acc-menu-panel')?(panel.classList.contains('st-dd-wide')&&innerWidth>760?560:340):(panel.classList.contains('st-dd-wide')&&innerWidth>760?510:260),innerWidth-24);
    d.style.setProperty('--dd-w',w+'px');d.style.setProperty('--dd-x',Math.max(12,Math.min(r.left,innerWidth-w-12))+'px');
    d.style.setProperty('--dd-y',Math.min(r.bottom+6,innerHeight-130)+'px');
    d.style.setProperty('--dd-h',Math.max(115,innerHeight-Math.min(r.bottom+6,innerHeight-130)-12)+'px');
    d.classList.add('is-open');btn.setAttribute('aria-expanded','true');
  }
  document.addEventListener('click',e=>{
    const top=e.target.closest('.ddtop');
    if(top){const d=top.closest('.dd');if(d.classList.contains('is-open'))closeMenus();else openMenu(d);}
    else if(!e.target.closest('.ddpanel'))closeMenus();
    if(lookup&&!lookup.panel.contains(e.target)&&!lookup.trigger.contains(e.target))closeLookup();
  });
  window.addEventListener('resize',()=>{closeMenus();positionLookup()});
  window.addEventListener('scroll',()=>{closeMenus();closeLookup()}, {passive:true});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){closeMenus();if(lookup)closeLookup(true);}
    if((e.key==='Enter'||e.key===' ')&&e.target.matches('tr[onclick],.st-clickable[onclick]')){e.preventDefault();e.target.click();}
    if(e.target.matches('.ddtop')&&e.key==='ArrowDown'){e.preventDefault();openMenu(e.target.closest('.dd'));e.target.closest('.dd').querySelector('.ddpanel button:not(:disabled)')?.focus();}
    const d=e.target.closest('.ddpanel');if(d&&['ArrowDown','ArrowUp'].includes(e.key)){const buttons=[...d.querySelectorAll('button:not(:disabled)')];if(buttons.length){e.preventDefault();buttons[(buttons.indexOf(e.target)+(e.key==='ArrowDown'?1:buttons.length-1))%buttons.length].focus();}}
  });
  const cmd=document.getElementById('stCommandInput');
  if(cmd){
    let cursor=-1;
    const buttons=()=>[...document.querySelectorAll('#stCommandResults .st-cmd-item')];
    function highlight(i){const b=buttons();if(!b.length)return;cursor=(i+b.length)%b.length;b.forEach((x,j)=>x.setAttribute('aria-selected',String(j===cursor)));b[cursor].scrollIntoView({block:'nearest'});}
    cmd.addEventListener('input',()=>{cursor=-1;});
    cmd.addEventListener('keydown',e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();highlight(cursor+(e.key==='ArrowDown'?1:-1));}else if(e.key==='Enter'){e.preventDefault();buttons()[cursor<0?0:cursor]?.click();cursor=-1;}});
    new MutationObserver(()=>{cursor=-1}).observe(document.getElementById('stCommandResults'),{childList:true});
  }
})();
setInterval(calCheckReminders,30000);setTimeout(calCheckReminders,4000);

