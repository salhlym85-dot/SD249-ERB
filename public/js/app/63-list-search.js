/* One search bar for every list (owner, 29 Dec 2026: "same as Odoo"): search, Filters, Group By and Favorites.
   It only changes what a list shows. Nothing here saves, posts or changes a record.
   Two kinds of list use it:
     data lists  (the record-window lists, sales and purchase orders, expenses, equipment register): their own rows
                 function asks lsKeep() which records to show, and lsRows() draws the groups;
     table lists (every other screen with a search box): the rows of the table on screen are hidden or regrouped.
   Favorites are kept in this browser, per user and per list. */
const lsT=(en,ar)=>ERPText.language==='ar'?ar:en;
const lsStates={},lsReg={};
const lsFresh=()=>({q:'',text:[],values:{},periods:{},presets:[],custom:[],group:[]});
const lsUserName=()=>window.ERPCloud?.state?.user?.username||window.ERPCloud?.state?.user?.name||'';
const lsFavKey=key=>'sumou-search:'+lsUserName()+':'+key;
function lsFavs(key){try{const v=JSON.parse(localStorage.getItem(lsFavKey(key))||'[]');return Array.isArray(v)?v:[];}catch{return [];}}
function lsStoreFavs(key,list){try{localStorage.setItem(lsFavKey(key),JSON.stringify(list));return true;}catch{return false;}}
const lsCopy=f=>JSON.parse(JSON.stringify({q:f.q,text:f.text,values:f.values,periods:f.periods,presets:f.presets,custom:f.custom,group:f.group}));
function lsState(key){
  let s=lsStates[key];
  if(!s){s=lsStates[key]={f:lsFresh(),menu:false,open:new Set(),sub:'',adding:false};const d=lsFavs(key).find(x=>x.def);if(d)s.f={...lsFresh(),...JSON.parse(JSON.stringify(d.f))};}
  return s;
}

/* ---- values ---- */
const LS_DATE=/^\d{4}-\d{2}-\d{2}/;
const lsBlank=v=>v===''||v==null||v==='—';
const lsNumber=v=>{const t=String(v).replace(/−/g,'-').replace(/[^0-9.\-]/g,'');return /\d/.test(t)?Number(t):NaN;};
const LS_NUM=/^[\s\-−]*[\d,]+(\.\d+)?\s*(SAR|ر\.س|⃁)?$/;
function lsTypeOf(values){
  const v=values.filter(x=>!lsBlank(x));
  if(v.length&&v.every(x=>LS_DATE.test(x)))return 'date';
  if(v.length&&v.every(x=>LS_NUM.test(x)))return 'num';
  return 'text';
}
// Plain text of a cell drawn as HTML.
// Speed with large data (31 Dec 2026): text without tags or entities needs no parsing, and parsed cells are kept, so a
// list of tens of thousands of records is not re-parsed by the browser on every draw.
const lsPlain=(()=>{let box;const seen=new Map(),MAX=60000;return html=>{
  const s=String(html??'');
  if(!/[<&]/.test(s))return s.replace(/\s+/g,' ').trim();
  const hit=seen.get(s);if(hit!==undefined)return hit;
  box=box||document.createElement('template');box.innerHTML=s;const out=box.content.textContent.replace(/\s+/g,' ').trim();
  if(seen.size>=MAX)seen.clear();seen.set(s,out);return out;};})();
// columns: [{id,label,get(record),type?}] -> spec with the type of each column worked out from the records.
function lsSpec(records,columns,{presets=[],text}={}){
  const cache=new Map(),val=(r,c)=>{let m=cache.get(r);if(!m){m={};cache.set(r,m);}return c.id in m?m[c.id]:(m[c.id]=String(c.get(r)??'').trim());};
  // Infer the type only when a custom filter or group/menu actually uses it.
  // Default pagination must not compute every cell in the entire company.
  const fields=columns.map(c=>{let type=c.type;return {...c,get type(){return type||(type=lsTypeOf(records.map(r=>val(r,c))));}};});
  const by=Object.fromEntries(fields.map(f=>[f.id,f]));
  return {fields,by,presets,value:(r,id)=>by[id]?val(r,by[id]):'',text:r=>((text?text(r)+' ':'')+fields.map(f=>val(r,f)).join(' ')).toLowerCase()};
}

/* ---- periods ---- */
function lsPeriodList(){
  const t=today(),y=+t.slice(0,4),m=+t.slice(5,7),out=[],pad=n=>String(n).padStart(2,'0');
  const month=(yy,mm)=>new Intl.DateTimeFormat(ERPText.language==='ar'?'ar-SA-u-ca-gregory-nu-latn':'en-GB',{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(yy,mm-1,1)));
  for(let i=0;i<3;i++){const d=new Date(Date.UTC(y,m-1-i,1)),yy=d.getUTCFullYear(),mm=d.getUTCMonth()+1;out.push([`${yy}-${pad(mm)}`,month(yy,mm)+(yy===y?'':' '+yy)]);}
  for(let q=4;q>=1;q--)out.push([`${y}-Q${q}`,'Q'+q]);
  for(let i=0;i<3;i++)out.push([String(y-i),String(y-i)]);
  return out;
}
function lsInPeriod(date,p){
  if(!LS_DATE.test(date))return false;
  const q=/^(\d{4})-Q([1-4])$/.exec(p);
  if(q)return date.slice(0,4)===q[1]&&Math.ceil(+date.slice(5,7)/3)===+q[2];
  return date.startsWith(p);
}
const lsPeriodLabel=p=>(lsPeriodList().find(x=>x[0]===p)?.[1]||p)+(/-Q/.test(p)?' '+p.slice(0,4):'');

/* ---- matching ---- */
const LS_OPS={text:[['has','contains','يحتوي'],['not','does not contain','لا يحتوي'],['is','is exactly','يساوي'],['set','is filled','معبأ'],['unset','is empty','فارغ']],
  num:[['is','=','='],['gt','more than','أكبر من'],['lt','less than','أقل من']],
  date:[['is','is','يساوي'],['ge','on or after','من تاريخ'],['le','on or before','إلى تاريخ']]};
function lsTestCustom(value,type,op,want){
  if(op==='set')return !lsBlank(value);
  if(op==='unset')return lsBlank(value);
  if(type==='num'){const a=lsNumber(value),b=lsNumber(want);return !isNaN(a)&&!isNaN(b)&&(op==='gt'?a>b:op==='lt'?a<b:Math.abs(a-b)<0.005);}
  if(type==='date'){const a=value.slice(0,10);return !!a&&!lsBlank(a)&&(op==='ge'?a>=want:op==='le'?a<=want:a===want);}
  const a=value.toLowerCase(),b=String(want).toLowerCase();
  return op==='not'?!a.includes(b):op==='is'?a===b:a.includes(b);
}
function lsMatch(f,spec,r){
  const q=f.q.trim().toLowerCase();
  if(q||f.text.length){const all=spec.text(r);
    if(q&&!all.includes(q))return false;
    if(f.text.length&&!f.text.some(t=>all.includes(t.toLowerCase())))return false;
  }
  // Within one field any ticked value will do; different fields must all agree (as Odoo does).
  for(const [id,list] of Object.entries(f.values))if(list.length&&spec.by[id]&&!list.includes(spec.value(r,id)))return false;
  for(const [id,list] of Object.entries(f.periods))if(list.length&&spec.by[id]&&!list.some(p=>lsInPeriod(spec.value(r,id),p)))return false;
  const groups={};
  for(const id of f.presets){const p=spec.presets.find(x=>x.id===id);if(p)(groups[p.group||p.id]=groups[p.group||p.id]||[]).push(p);}
  for(const list of Object.values(groups))if(!list.some(p=>p.test(r)))return false;
  return f.custom.every(c=>!spec.by[c.field]||lsTestCustom(spec.value(r,c.field),spec.by[c.field].type,c.op,c.value));
}

/* ---- grouping ---- */
const lsActiveGroups=(f,spec)=>f.group.filter(g=>spec.by[g.field]);
function lsGroupValue(spec,r,g){
  const v=spec.value(r,g.field);
  if(!g.by)return lsBlank(v)?lsT('None','بدون'):v;
  if(!LS_DATE.test(v))return lsT('None','بدون');
  return g.by==='year'?v.slice(0,4):g.by==='quarter'?v.slice(0,4)+'-Q'+Math.ceil(+v.slice(5,7)/3):g.by==='day'?v.slice(0,10):v.slice(0,7);
}
// Sum of each amount column of a group.
function lsSums(spec,records){
  // Only money is added up (two decimals); account codes, counts and years are not.
  return spec.fields.filter(x=>x.type==='num'&&x.sum!==false&&records.some(r=>/\.\d{2}(?!\d)/.test(spec.value(r,x.id)))).map(x=>[x.label,r2(records.reduce((n,r)=>n+(lsNumber(spec.value(r,x.id))||0),0))]);
}
// Flat list of what to draw: group heads and, under an opened head, its records.
function lsTree(key,spec,records){
  const s=lsState(key),groups=lsActiveGroups(s.f,spec),out=[];
  const walk=(list,depth,path)=>{
    if(depth===groups.length){for(const r of list)out.push({record:r});return;}
    const g=groups[depth],map=new Map();
    for(const r of list){const v=lsGroupValue(spec,r,g);(map.get(v)||map.set(v,[]).get(v)).push(r);}
    const keys=[...map.keys()];if(g.by)keys.sort().reverse();else keys.sort((a,b)=>a.localeCompare(b));
    for(const v of keys){const p=path+'\u001f'+g.field+'='+v,open=s.open.has(p);
      out.push({head:v,path:p,depth,open,count:map.get(v).length,sums:lsSums(spec,map.get(v))});
      if(open)walk(map.get(v),depth+1,p);}
  };
  walk(records,0,'');
  return out;
}
const lsHeadRow=(key,h,cols)=>`<tr class="ls-group" data-ls-head="1"><td colspan="${cols}"><button type="button" data-ls="open" data-ls-key="${esc(key)}" data-v="${esc(h.path)}" aria-expanded="${h.open}" style="padding-inline-start:${8+h.depth*22}px"><span class="ls-caret">${h.open?'▾':'▸'}</span><b><bdi>${esc(h.head)}</bdi></b> <span class="ls-count">(${h.count})</span>
  <span class="ls-sums">${h.sums.map(([l,v])=>`<span>${esc(l)}: <bdi>${fmt(v)}</bdi></span>`).join('')}</span></button></td></tr>`;

/* ---- the bar ---- */
const lsIcon=d=>`<svg class="ls-ico" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${d}</svg>`;
const LS_SEARCH='<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',LS_SLIDERS='<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>';
const lsLine=(label,body)=>`<div class="ls-line"><span class="ls-lab">${esc(label)}</span><div class="ls-set">${body}</div></div>`;
function lsChips(key,spec,f){
  const chips=[],add=(label,kind,v)=>chips.push(`<span class="ls-chip"><bdi>${esc(label)}</bdi><button type="button" data-ls="drop" data-ls-key="${esc(key)}" data-kind="${kind}" data-v="${esc(v)}" aria-label="${esc(lsT('Remove','إزالة'))} ${esc(label)}">×</button></span>`);
  const or=' '+lsT('or','أو')+' ';
  const groups={},shown=new Set(lsQuick(spec,[],f).map(x=>x.id));for(const id of f.presets){const p=spec.presets.find(x=>x.id===id);if(p&&!shown.has(id))(groups[p.group||p.id]=groups[p.group||p.id]||[]).push(p.label);}
  for(const [g,l] of Object.entries(groups))add(l.join(or),'presets',g);
  const statusShown=!spec.presets.length&&spec.by.status;
  for(const [id,l] of Object.entries(f.values))if(l.length&&spec.by[id]&&!(id==='status'&&statusShown&&l.length===1))add(spec.by[id].label+': '+l.join(or),'values',id);
  for(const [id,l] of Object.entries(f.periods))if(l.length&&spec.by[id])add(spec.by[id].label+': '+l.map(lsPeriodLabel).join(or),'periods',id);
  f.custom.forEach((c,i)=>{const fl=spec.by[c.field];if(!fl)return;const op=LS_OPS[fl.type].find(o=>o[0]===c.op);add(`${fl.label} ${op?lsT(op[1],op[2]):''} ${c.value||''}`.trim(),'custom',i);});
  if(f.text.length)add(f.text.join(or),'text','');
  const g=lsActiveGroups(f,spec);
  if(g.length)add(lsT('Arranged by ','مرتبة حسب ')+g.map(x=>spec.by[x.field].label+(x.by?' ('+lsByName(x.by)+')':'')).join(' › '),'group','');
  return chips.join('');
}
// The most used filters, one tap each.
function lsQuick(spec,records,f){
  if(spec.presets.length){const due=spec.presets.some(x=>x.id==='topay');
    return spec.presets.filter(p=>!['review','partly','credited'].includes(p.id)&&!(due&&p.id==='posted')).map(p=>({id:p.id,label:p.label,act:'preset',a:p.id,v:'',on:f.presets.includes(p.id)}));}
  if(!spec.by.status)return [];
  const seen=[...new Set(records.map(r=>spec.value(r,'status')).filter(v=>!lsBlank(v)))];
  return seen.length<2||seen.length>6?[]:seen.sort().map(v=>({id:v,label:v,act:'value',a:'status',v,on:(f.values.status||[]).includes(v)}));
}
const LS_BY=[['year','Year','السنة'],['quarter','Quarter','الربع'],['month','Month','الشهر'],['day','Day','اليوم']];
const lsByName=b=>lsT(...LS_BY.find(x=>x[0]===b).slice(1));
function lsPanelHtml(key,spec,records){
  const s=lsState(key),f=s.f;
  const item=(on,label,act,a,b='',extra='')=>`<button type="button" class="ls-item${on?' on':''}" role="menuitemcheckbox" aria-checked="${on}" data-ls="${act}" data-ls-key="${esc(key)}" data-a="${esc(a)}" data-v="${esc(b)}"><span class="ls-tick">${on?'✓':''}</span><bdi>${esc(label)}</bdi>${extra}</button>`;
  const parts=[];
  // Ready-made filters of this list, one labelled row per kind.
  const titles={state:lsT('Document','المستند'),pay:lsT('Payment','السداد'),free:lsT('Allocation','التخصيص')},rows=new Map();
  const tabbed=lsQuick(spec,records,f),inTabs=(act,a)=>tabbed.some(x=>x.act===act&&x.a===a);
  for(const p of spec.presets){if(inTabs('preset',p.id))continue;const g=p.group||p.id;rows.set(g,(rows.get(g)||'')+item(f.presets.includes(p.id),p.label,'preset',p.id));}
  for(const [g,body] of rows)parts.push(lsLine(titles[g]||lsT('Show','عرض'),body));
  // Columns with few different values are offered as ticks.
  for(const x of spec.fields){
    if(x.type!=='text'||x.values===false||inTabs('value',x.id))continue;
    const seen=[...new Set(records.map(r=>spec.value(r,x.id)).filter(v=>!lsBlank(v)))];
    if(!x.values&&(seen.length<2||seen.length>8||seen.length>=records.length||seen.some(v=>v.length>40)))continue;
    if(!seen.length)continue;
    parts.push(lsLine(x.label,seen.sort().map(v=>item((f.values[x.id]||[]).includes(v),v,'value',x.id,v)).join('')));
  }
  const dates=spec.fields.filter(x=>x.type==='date');
  const periods=dates.map(x=>{const open=s.sub==='p:'+x.id,sel=f.periods[x.id]||[];
    return `<button type="button" class="ls-item ls-more${sel.length?' on':''}" aria-expanded="${open}" data-ls="sub" data-ls-key="${esc(key)}" data-a="p:${esc(x.id)}"><span class="ls-tick">${sel.length?'✓':''}</span><bdi>${esc(x.label)}</bdi><span class="ls-caret">${open?'▴':'▾'}</span></button>`
      +(open?`<div class="ls-sub">${lsPeriodList().map(([v,l])=>item(sel.includes(v),l,'period',x.id,v)).join('')}</div>`:'');}).join('');
  if(periods)parts.push(lsLine(lsT('Date','التاريخ'),periods));
  const first=spec.fields[0],pick=spec.by[s.addField]||first;
  const form=s.adding&&pick?`<div class="ls-custom">
    <select data-ls-field data-ls-key="${esc(key)}" aria-label="${esc(lsT('Field','الحقل'))}">${spec.fields.map(x=>`<option value="${esc(x.id)}"${x===pick?' selected':''}>${esc(x.label)}</option>`).join('')}</select>
    <select data-ls-op aria-label="${esc(lsT('Condition','الشرط'))}">${LS_OPS[pick.type].map(o=>`<option value="${o[0]}">${esc(lsT(o[1],o[2]))}</option>`).join('')}</select>
    <input data-ls-value type="${pick.type==='date'?'date':'text'}" ${pick.type==='num'?'inputmode="decimal"':''} aria-label="${esc(lsT('Value','القيمة'))}">
    <button type="button" data-ls="addcustom" data-ls-key="${esc(key)}">${esc(lsT('Apply','تطبيق'))}</button></div>`:'';
  parts.push(lsLine(lsT('Other','أخرى'),`<button type="button" class="ls-item ls-more" data-ls="adding" data-ls-key="${esc(key)}"><span class="ls-tick"></span>${esc(lsT('Custom filter…','تصفية مخصصة…'))}</button>${form}`));
  const filters=parts.join('');
  const groupable=spec.fields.filter(x=>x.type!=='num'&&x.group!==false);
  const gset=g=>f.group.some(y=>y.field===g);
  const group=groupable.filter(x=>x.type==='text').map(x=>item(gset(x.id),x.label,'group',x.id)).join('')
    +groupable.filter(x=>x.type==='date').map(x=>{const open=s.sub==='g:'+x.id,cur=f.group.find(y=>y.field===x.id);
      return `<button type="button" class="ls-item ls-more${cur?' on':''}" aria-expanded="${open}" data-ls="sub" data-ls-key="${esc(key)}" data-a="g:${esc(x.id)}"><span class="ls-tick">${cur?'✓':''}</span><bdi>${esc(x.label)}</bdi><span class="ls-caret">${open?'▴':'▾'}</span></button>`
        +(open?`<div class="ls-sub">${LS_BY.map(([b])=>item(cur?.by===b,lsByName(b),'group',x.id,b)).join('')}</div>`:'');}).join('');
  const favs=lsFavs(key);
  const favorites=favs.map((v,i)=>`<div class="ls-fav">${item(false,v.name+(v.def?' ★':''),'fav',i)}<button type="button" class="ls-del" data-ls="delfav" data-ls-key="${esc(key)}" data-a="${i}" aria-label="${esc(lsT('Delete favorite','حذف المفضلة'))} ${esc(v.name)}">×</button></div>`).join('')
    +`<div class="ls-save"><label>${esc(lsT('Save current search','حفظ البحث الحالي'))}<input data-ls-name placeholder="${esc(lsT('Name','الاسم'))}" maxlength="60"></label><label class="ls-check"><input type="checkbox" data-ls-def> ${esc(lsT('Use by default','استخدمه تلقائياً'))}</label><button type="button" data-ls="save" data-ls-key="${esc(key)}">${esc(lsT('Save','حفظ'))}</button></div>`;
  const col=(cls,title,body)=>`<section class="ls-col ${cls}"><h4>${esc(title)}</h4>${body}</section>`;
  const shown=records.filter(r=>lsMatch(f,spec,r)).length;
  return `<div class="ls-panel" role="menu">${col('ls-filters',lsT('Show only','إظهار فقط'),filters)}${groupable.length?col('ls-groups',lsT('Arrange by','ترتيب حسب'),`<div class="ls-set">${group}</div>`):''}${col('ls-favs',lsT('Saved searches','عمليات البحث المحفوظة'),`<div class="ls-set">${favorites}</div>`)}
    <footer class="ls-foot"><span><bdi>${shown}</bdi> ${esc(lsT('of','من'))} <bdi>${records.length}</bdi> ${esc(lsT('records','سجل'))}</span><button type="button" class="ls-clear" data-ls="clear" data-ls-key="${esc(key)}">${esc(lsT('Clear all','مسح الكل'))}</button><button type="button" class="ls-done" data-ls="menu" data-ls-key="${esc(key)}">${esc(lsT('Done','تم'))}</button></footer></div>`;
}
// refresh(typing): redraws the list after a change.
function lsBar(key,spec,records,refresh,placeholder){
  const s=lsState(key);lsReg[key]={spec,records,refresh,placeholder};
  const f=s.f,quick=lsQuick(spec,records,f),used=f.presets.length+f.custom.length+Object.values(f.values).reduce((n,l)=>n+l.length,0)+Object.values(f.periods).reduce((n,l)=>n+l.length,0)+lsActiveGroups(f,spec).length;
  const count=x=>{const p=x.act==='preset'?spec.presets.find(p=>p.id===x.a):null;let n=0;for(const r of records)if(p?p.test(r):spec.value(r,x.a)===x.v)n++;return n;};
  const all=!f.presets.length&&!f.values.status;
  const tabs=quick.length?`<div class="ls-quick" role="group" aria-label="${esc(lsT('Quick filters','تصفية سريعة'))}"><button type="button" class="ls-all${all?' on':''}" data-ls="all" data-ls-key="${esc(key)}">${esc(lsT('All','الكل'))}<span class="ls-num">${records.length}</span></button>${quick.map(x=>`<button type="button" aria-pressed="${x.on}" data-ls="${x.act}" data-ls-key="${esc(key)}" data-a="${esc(x.a)}" data-v="${esc(x.v)}">${esc(x.label)}<span class="ls-num">${count(x)}</span></button>`).join('')}</div>`:'';
  return `<div class="ls" data-ls-bar="${esc(key)}"><div class="ls-row"><div class="od-search ls-box">${lsIcon(LS_SEARCH)}${lsChips(key,spec,f)}<input type="search" data-ls-q data-ls-key="${esc(key)}" value="${esc(f.q)}" placeholder="${esc(placeholder||lsT('Search…','بحث…'))}" aria-label="${esc(placeholder||lsT('Search','بحث'))}" autocomplete="off"></div>${spec.plain?'':`<button type="button" class="ls-toggle" data-ls="menu" data-ls-key="${esc(key)}" aria-haspopup="menu" aria-expanded="${s.menu}">${lsIcon(LS_SLIDERS)}${esc(lsT('Filters','تصفية'))}${used?` <span class="ls-n">${used}</span>`:''}</button>`}</div>${tabs}${s.menu&&!spec.plain?lsPanelHtml(key,spec,records):''}</div>`;
}

/* ---- clicks and typing ---- */
function lsFlip(map,id,v){const l=map[id]||[];map[id]=l.includes(v)?l.filter(x=>x!==v):[...l,v];if(!map[id].length)delete map[id];}
const lsFocus=key=>document.querySelector(`[data-ls-bar="${CSS.escape(key)}"] [data-ls-q]`);
function lsAct(btn){
  const key=btn.dataset.lsKey,reg=lsReg[key];if(!reg)return;
  const s=lsState(key),f=s.f,act=btn.dataset.ls,a=btn.dataset.a,v=btn.dataset.v;
  if(act==='menu'){s.menu=!s.menu;for(const [k,o] of Object.entries(lsStates))if(k!==key)o.menu=false;}
  else if(act==='all'){f.presets=[];delete f.values.status;}
  else if(act==='clear'){s.f=lsFresh();s.open.clear();s.sub='';s.adding=false;}
  else if(act==='preset')f.presets=f.presets.includes(a)?f.presets.filter(x=>x!==a):[...f.presets,a];
  else if(act==='value')lsFlip(f.values,a,v);
  else if(act==='period')lsFlip(f.periods,a,v);
  else if(act==='sub')s.sub=s.sub===a?'':a;
  else if(act==='adding')s.adding=!s.adding;
  else if(act==='addcustom'){
    const box=btn.closest('.ls-custom'),field=box.querySelector('[data-ls-field]').value,op=box.querySelector('[data-ls-op]').value,value=box.querySelector('[data-ls-value]').value.trim();
    if(!value&&op!=='set'&&op!=='unset')return toast(lsT('Enter a value','أدخل قيمة'),true);
    f.custom.push({field,op,value:op==='set'||op==='unset'?'':value});s.adding=false;
  }
  else if(act==='group'){const cur=f.group.find(g=>g.field===a);f.group=f.group.filter(g=>g.field!==a);if(!cur||v&&cur.by!==v)f.group.push(v?{field:a,by:v}:{field:a});s.open.clear();}
  else if(act==='drop'){
    const kind=btn.dataset.kind;
    if(kind==='presets')f.presets=f.presets.filter(id=>{const p=reg.spec.presets.find(x=>x.id===id);return p&&(p.group||p.id)!==v;});
    else if(kind==='custom')f.custom.splice(Number(v),1);
    else if(kind==='text')f.text=[];
    else if(kind==='group'){f.group=[];s.open.clear();}
    else delete f[kind][v];
  }
  else if(act==='open'){if(s.open.has(v))s.open.delete(v);else s.open.add(v);}
  else if(act==='save'){
    const panel=btn.closest('.ls-save'),name=panel.querySelector('[data-ls-name]').value.trim();
    if(!name)return toast(lsT('Give the search a name','اكتب اسماً للبحث'),true);
    const def=panel.querySelector('[data-ls-def]').checked,list=lsFavs(key).filter(x=>x.name!==name).map(x=>def?{...x,def:false}:x);
    list.push({name,def,f:lsCopy(f)});
    if(!lsStoreFavs(key,list))return toast(lsT('This browser does not allow saving','المتصفح لا يسمح بالحفظ'),true);
    toast(lsT('Search saved','حُفظ البحث'));
  }
  else if(act==='fav'){const fav=lsFavs(key)[Number(a)];if(fav){s.f={...lsFresh(),...JSON.parse(JSON.stringify(fav.f))};s.menu=false;s.open.clear();}}
  else if(act==='delfav'){const list=lsFavs(key);list.splice(Number(a),1);lsStoreFavs(key,list);}
  const top=btn.closest('.ls-panel')?.scrollTop||0;
  reg.refresh(false);
  const panel=document.querySelector(`[data-ls-bar="${CSS.escape(key)}"] .ls-panel`);if(panel)panel.scrollTop=top;
}
function lsCloseMenus(){
  for(const [key,s] of Object.entries(lsStates))if(s.menu){s.menu=false;const bar=document.querySelector(`[data-ls-bar="${CSS.escape(key)}"]`);
    bar?.querySelector('.ls-panel')?.remove();const t=bar?.querySelector('.ls-toggle');t?.setAttribute('aria-expanded','false');}
}
if(typeof document!=='undefined'&&document.addEventListener){
  document.addEventListener('click',e=>{const b=e.target.closest?.('[data-ls]');if(b){e.preventDefault();lsAct(b);return;}if(!e.target.closest?.('.ls')&&e.target.isConnected)lsCloseMenus();});
  document.addEventListener('input',e=>{const i=e.target.closest?.('[data-ls-q]');if(!i)return;const key=i.dataset.lsKey,s=lsState(key);s.f.q=i.value;lsReg[key]?.refresh(true);});
  document.addEventListener('change',e=>{const sel=e.target.closest?.('[data-ls-field]');if(!sel)return;const key=sel.dataset.lsKey,reg=lsReg[key],s=lsState(key);s.addField=sel.value;reg?.refresh(false);});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){lsCloseMenus();return;}
    if(e.key!=='Enter')return;
    const q=e.target.closest?.('[data-ls-q]');
    // Enter keeps the typed words as a tag, so a second word can be added.
    if(q){e.preventDefault();const key=q.dataset.lsKey,s=lsState(key),v=q.value.trim();if(!v)return;if(!s.f.text.includes(v))s.f.text.push(v);s.f.q='';lsReg[key]?.refresh(false);lsFocus(key)?.focus();return;}
    const c=e.target.closest?.('.ls-custom,.ls-save');if(c){e.preventDefault();c.querySelector('[data-ls="addcustom"],[data-ls="save"]')?.click();}
  });
}

/* ---- table lists: the rows on screen ---- */
const lsMounted=new WeakMap();
const lsCell=td=>{if(!td)return '';const sel=td.querySelector('select');return (sel?sel.selectedOptions[0]?.textContent:td.textContent||'').replace(/\s+/g,' ').trim();};
const lsRowsOf=t=>stDataRows(t).filter(r=>!r.dataset.lsHead&&!r.classList.contains('tot')&&!(r.cells.length===1));
function lsTableApply(key){
  const reg=lsReg[key],s=lsState(key);if(!reg?.table?.isConnected)return;
  const {spec,records,table}=reg,body=table.tBodies[0],f=s.f;
  const active=!!(f.q.trim()||f.text.length||f.custom.length||f.presets.length||Object.keys(f.values).length||Object.keys(f.periods).length||lsActiveGroups(f,spec).length);
  if(!active&&!table.dataset.lsTouched)return;if(active)table.dataset.lsTouched='1';else delete table.dataset.lsTouched;
  table.querySelectorAll('tr[data-ls-head]').forEach(r=>r.remove());
  records.forEach(r=>body.append(r));
  const shown=records.filter(r=>lsMatch(s.f,spec,r)),set=new Set(shown);
  for(const r of records)r.style.display=set.has(r)?'':'none';
  if(lsActiveGroups(s.f,spec).length){
    for(const r of records)r.style.display='none';
    const cols=records[0]?.cells.length||1,box=document.createElement('tbody');
    for(const item of lsTree(key,spec,shown)){
      if(item.head!==undefined){box.innerHTML=lsHeadRow(key,item,cols);body.append(box.rows[0]);}
      else{item.record.style.display='';body.append(item.record);}
    }
  }
  // Total lines stay at the end, and are hidden while the list is filtered so they are not read as its total.
  const filtered=shown.length<records.length||!!lsActiveGroups(s.f,spec).length;
  table.querySelectorAll('tr.tot').forEach(r=>{if(r.closest('tfoot'))return;r.parentElement.append(r);r.style.display=filtered?'none':'';});
  // Further tables of the same card follow the typed words.
  for(const t of reg.others)for(const r of lsRowsOf(t)){const all=r.textContent.toLowerCase();r.style.display=(!f.q||all.includes(f.q.trim().toLowerCase()))&&(!f.text.length||f.text.some(w=>all.includes(w.toLowerCase())))?'':'none';}
}
function lsDraw(key){
  const reg=lsReg[key],host=reg?.host;if(!host?.isConnected)return;
  host.innerHTML=lsBar(key,reg.spec,reg.records,reg.refresh,reg.placeholder);
  Object.assign(lsReg[key],{host,table:reg.table,others:reg.others,refresh:reg.refresh});
}
function lsMount(input,tables){
  const table=tables[0],head=table&&stHeaderRow(table),rows=table?lsRowsOf(table):[];
  if(!head||!table.tBodies[0]||rows.some(r=>r.parentElement!==table.tBodies[0]))return false;
  const names=[...head.cells].map(c=>c.textContent.replace(/\s+/g,' ').trim());
  const cols=names.map((label,i)=>({label,i})).filter(c=>c.label&&!stActionCol(head,c.i,rows));
  if(!cols.length)return false;
  const key='t:'+view+':'+cols.map(c=>c.label).join('|');
  const spec=lsSpec(rows,cols.map(c=>({id:'c'+c.i,label:c.label,get:r=>lsCell(r.cells[c.i])})),{text:r=>r.textContent.replace(/\s+/g,' ')});
  // Sales Reports already has its own Group by box.
  spec.plain=!!table.dataset.reportHub;
  const host=document.createElement('span');host.className='ls-host';input.replaceWith(host);
  const refresh=typing=>{
    if(!typing){lsDraw(key);}
    lsTableApply(key);
  };
  lsReg[key]={spec,records:rows,refresh,table,others:tables.slice(1),host};
  host.innerHTML=lsBar(key,spec,rows,refresh);
  Object.assign(lsReg[key],{host,table,others:tables.slice(1)});
  lsTableApply(key);
  return true;
}
function lsEnhance(){
  const app=document.getElementById('app');if(!app)return;
  for(const input of app.querySelectorAll('input.search')){
    if(lsMounted.has(input))continue;lsMounted.set(input,1);
    const card=input.closest('.card');if(card&&!input.closest('dialog,.dp-modal'))lsMount(input,[...card.querySelectorAll('table')]);
  }
  for(const input of app.querySelectorAll('.st-tools input[type=search]')){
    if(input.dataset.lsQ!==undefined||lsMounted.has(input))continue;lsMounted.set(input,1);
    const box=input.closest('[data-st-tools]'),next=box?.nextElementSibling,t=next?.matches('table')?next:next?.querySelector('table');
    if(t&&lsMount(input,[t]))box.querySelector('[data-st-count]')?.remove();
  }
}
if(typeof MutationObserver==='function'&&typeof document!=='undefined'){
  const lsStart=()=>{const app=document.getElementById('app');if(!app)return;let q=false;new MutationObserver(()=>{if(q)return;q=true;(window.requestAnimationFrame||setTimeout)(()=>{q=false;lsEnhance();});}).observe(app,{childList:true,subtree:true});lsEnhance();};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',lsStart);else lsStart();
}

/* ---- data lists ---- */
// The record-window lists take their fields from their own columns, so every list gets the same menu.
function lsAvSpec(k,cfg,records){
  const cols=cfg.cols.map((c,i)=>({id:'c'+i,label:avT(c[0],c[1]),get:r=>lsPlain(c[2](r)),...(c[3]==='n'?{type:'num'}:{})}));
  cols.push({id:'status',label:avT('Status','الحالة'),values:!cfg.presets,get:r=>{const st=cfg.status(r);return st[0]?avT(st[0],st[1]):'';}});
  for(const x of cfg.more||[])cols.push({id:x.id,label:avT(x.en,x.ar),get:x.get,...(x.type?{type:x.type}:{})});
  return lsSpec(records,cols,{presets:(cfg.presets||[]).map(p=>({...p,label:avT(p.en,p.ar)})),text:cfg.text});
}
// Lists with their own search box (sales orders, purchase orders, expenses, equipment register).
function lsList(key,columns,records,text){const spec=lsSpec(records,columns,{text});return {spec,found:records.filter(r=>lsMatch(lsState(key).f,spec,r))};}
