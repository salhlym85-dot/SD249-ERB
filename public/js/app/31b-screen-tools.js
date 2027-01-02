/* Screen tools added after the 2026 end-user audit (docs/SYSTEM_AUDIT_AR.md, phase 1):
   1. Journal voucher print for any posted or draft journal entry.
   2. A search · Excel · Print toolbar on every data table that has none of its own.
   3. Report periods filled by default (fiscal year start → today) with quick period buttons. */

/* ---- 1. Journal voucher ---- */
function jvPrint(id,preview=false){
  const e=[...(S.jeDrafts||[]),...(S.journal||[])].find(x=>x.id===id);
  if(!e)return toast('Journal entry not found',true);
  const lines=e.lines||[],dr=r2(lines.reduce((s,l)=>s+(Number(l.debit)||0),0)),cr=r2(lines.reduce((s,l)=>s+(Number(l.credit)||0),0));
  const draft=e.status==='draft';
  const partner=l=>{try{return jePartnerName({lines:[l]})||'';}catch{return '';}};
  const rows=lines.map((l,i)=>`<tr><td class="c">${i+1}</td><td>${esc(l.account)} · ${esc(acc(l.account)?.name||'')}</td><td>${esc(l.desc||'')}</td><td>${esc(partner(l))}</td><td class="r">${l.debit?fmt(l.debit):''}</td><td class="r">${l.credit?fmt(l.credit):''}</td></tr>`).join('');
  let journal='';try{journal=jrnName(jrnOf(e))||'';}catch{}
  return dxOpen(e.id,`<h1>JOURNAL VOUCHER | سند قيد${draft?' — DRAFT | مسودة':''}</h1>
  ${dxKV([[{k:'Entry no. | رقم القيد'},{v:`<b>${esc(e.id)}</b>`},{k:'Date | التاريخ'},{v:esc(e.date||'')}],
    [{k:'Journal | دفتر اليومية'},{v:esc(journal||e.source||'—')},{k:'Status | الحالة'},{v:draft?'Draft | مسودة':'Posted | مرحّل'}],
    [{k:'Description | البيان'},{v:esc(e.memo||'—'),span:3}]])}
  <table class="grid" style="margin-top:10px"><tr><th class="c">#</th><th>Account | الحساب</th><th>Line description | بيان السطر</th><th>Partner | الطرف</th><th class="r">Debit | مدين</th><th class="r">Credit | دائن</th></tr>
  ${rows||'<tr><td colspan="6">—</td></tr>'}
  <tr><td colspan="4" class="r"><b>Total | الإجمالي</b></td><td class="r"><b>${fmt(dr)}</b></td><td class="r"><b>${fmt(cr)}</b></td></tr></table>
  <div class="words"><b>In words | المبلغ كتابة:</b><br>${dxWords(dr)}</div>
  ${Math.abs(dr-cr)>0.005?'<p class="note"><b>Unbalanced | غير متوازن</b></p>':''}
  ${dxSig(['Prepared by | أعدّه','Reviewed by | راجعه','Approved by | اعتمده'])}`,preview);
}
if(typeof jeDetail==='function'){
  const jeDetailBase=jeDetail;
  jeDetail=function(e){return jeDetailBase(e)+` <button class="ghost noprint" type="button" data-jv-print onclick="event.stopPropagation();jvPrint(${jsAttrString(e.id)})">${ERPText.markupLabel("Print journal voucher")}</button>`;};
}

/* ---- 2. Table toolbar ---- */
const ST_SKIP_VIEWS=new Set(['dash','sdash','pdash','hrdash','discuss','calendar','set','imp','mods']);
const stCellText=td=>(td.innerText||td.textContent||'').replace(/\s+/g,' ').trim();
function stHeaderRow(t){return t.tHead?.rows[0]||[...t.rows].find(r=>r.cells.length&&[...r.cells].every(c=>c.tagName==='TH'))||null;}
function stDataRows(t){const h=stHeaderRow(t);return [...t.rows].filter(r=>r!==h&&!r.dataset.lsHead&&!r.closest('thead')&&!r.closest('tfoot')&&r.cells.length>1&&!r.querySelector('td[colspan] table'));}
function stActionCol(h,i,rows){const head=stCellText(h.cells[i]||{}).toLowerCase();if(/^(actions?|الإجراءات|إجراء)$/.test(head))return true;return rows.length>0&&rows.every(r=>{const c=r.cells[i];return !c||(!stCellText(c)||c.querySelector('button,input,select'))&&!/[0-9a-z\u0600-\u06FF]{3}/i.test([...c.childNodes].filter(n=>n.nodeType===3).map(n=>n.nodeValue).join(''));});}
function stTableData(t){
  // The register's DOM is paginated. Export/print the full filtered result, not just the visible page.
  if(t.matches('.eq-table')&&typeof eqExportRows==='function'){
    const full=t.cloneNode(true);full.tBodies[0].innerHTML=eqExportRows();t=full;
  }
  const h=stHeaderRow(t),rows=stDataRows(t).filter(r=>r.style.display!=='none');
  const n=h?h.cells.length:Math.max(0,...rows.map(r=>r.cells.length));
  const keep=[...Array(n).keys()].filter(i=>!(h&&stActionCol(h,i,rows)));
  const head=h?keep.map(i=>stCellText(h.cells[i]||{})):keep.map(i=>'#'+(i+1));
  const body=rows.filter(r=>r.cells.length>=Math.min(n,2)).map(r=>keep.map(i=>stCellText(r.cells[i]||{})));
  return {head,body,keep};
}
function stTitle(t){
  const card=t.closest('.card,section,details');
  const h=card?.querySelector('h2,h3,summary,.cy-title');
  const page=document.querySelector('#app h2,#app .cy-title');
  return (h?stCellText(h):'')||(page?stCellText(page):'')||'Report';
}
function stExport(btn){
  const t=btn.closest('[data-st-tools]')?.nextElementSibling?.matches('table')?btn.closest('[data-st-tools]').nextElementSibling:btn.closest('[data-st-tools]')?.nextElementSibling?.querySelector('table');
  if(!t)return;
  const {head,body}=stTableData(t);
  const clean=v=>String(v).replace(/SAR|ر\.س|[,\s\u00a0\u20c1\ufdfc]/g,'').replace(/^−/,'-');
  const isNum=v=>/^-?\d+(\.\d+)?$/.test(clean(v));
  const numeric=head.map((_,i)=>body.some(r=>r[i])&&body.every(r=>!r[i]||isNum(r[i])));
  const rows=body.map(r=>r.map((v,i)=>numeric[i]&&v?Number(clean(v)):v));
  const nums=numeric.map((x,i)=>x?i:-1).filter(i=>i>=0);
  const title=stTitle(t);
  xlsDownload(`Sumou-${title.replace(/[^\w\u0600-\u06FF]+/g,'-').slice(0,40)}-${today()}.xlsx`,title.slice(0,30),head,rows,nums,{keepHeaders:true});
}
function stPrint(btn){
  const box=btn.closest('[data-st-tools]'),t=box?.nextElementSibling?.matches('table')?box.nextElementSibling:box?.nextElementSibling?.querySelector('table');
  if(!t)return;
  const {head,body}=stTableData(t),title=stTitle(t),q=box.querySelector('input')?.value.trim();
  const co=S.company||{},ar=document.documentElement.lang==='ar';
  const html=sumouSheet(`<!doctype html><html lang="${ar?'ar':'en'}" dir="${ar?'rtl':'ltr'}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
  @page{size:A4 ${head.length>6?'landscape':'portrait'};margin:10mm}body{font-family:Tahoma,Arial,sans-serif;font-size:11.5px;color:#111}
  img.lh{width:100%;display:block;margin-bottom:8px}h1{font-size:16px;margin:6px 0}.meta{color:#555;margin-bottom:8px}
  table{width:100%;border-collapse:collapse}th,td{border:1px solid #9aa4ae;padding:5px 6px;text-align:start;vertical-align:top}th{background:#eef1f4}
  tr{page-break-inside:avoid}.noprint{margin:6px 0}@media print{.noprint{display:none}}</style></head><body>
  <div class="noprint"><button onclick="window.print()">${ERPText.markupLabel("Print")}</button></div>
  <img class="lh" src="${LETTERHEAD}" alt=""><h1>${esc(title)}</h1>
  <div class="meta">${esc(ar?(co.nameAr||co.nameEn||''):(co.nameEn||co.nameAr||''))} · ${esc(ERPText.text('Printed'))} ${esc(new Date().toLocaleString(ERPText.locale))}${q?' · '+esc(ERPText.text('Filter'))+': '+esc(q):''} · ${body.length} ${esc(ERPText.text('rows'))}</div>
  <table><thead><tr>${head.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${body.map(r=>`<tr>${r.map(x=>`<td>${esc(x)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${head.length}">—</td></tr>`}</tbody></table></body></html>`);
  dpOpen(html,false);
}
function stFilter(input){
  const box=input.closest('[data-st-tools]'),t=box?.nextElementSibling?.matches('table')?box.nextElementSibling:box?.nextElementSibling?.querySelector('table');
  if(!t)return;const q=input.value.trim().toLowerCase();let shown=0;
  for(const r of stDataRows(t)){const ok=!q||stCellText(r).toLowerCase().includes(q);r.style.display=ok?'':'none';if(ok)shown++;}
  const c=box.querySelector('[data-st-count]');if(c)c.textContent=q?shown+' / '+stDataRows(t).length:'';
}
function stOwnTools(t){
  const scope=t.closest('.card,section,details,.cy-card')||t.parentElement;
  const has={search:false,excel:false,print:false};
  if(!scope)return has;
  // Another table's own toolbar in the same card does not count for this one.
  const tables=scope.querySelectorAll('table').length;
  const outside=el=>!el.closest('table')&&(tables<2||el.closest('.bar,.toolbar,.actions,.cy-tools')?.nextElementSibling===t||tables<2);
  if([...scope.querySelectorAll('input[type=search],input[placeholder*="earch" i],input[placeholder*="بحث"]')].some(outside))has.search=true;
  for(const b of scope.querySelectorAll('button,a')){
    if(!outside(b))continue;const x=stCellText(b);
    if(/^(excel|export|csv|تصدير|إكسل)/i.test(x))has.excel=true;
    if(/^(print|طباعة|pdf)/i.test(x)||/print|طباعة/i.test(x)&&/pdf/i.test(x))has.print=true;
  }
  if(scope.querySelector('[data-st-tools]'))has.search=has.excel=has.print=true;
  return has;
}
const stVisible=el=>!!(el.getClientRects().length&&(!el.checkVisibility||el.checkVisibility()));
function stEnhance(){
  if(typeof view==='undefined'||ST_SKIP_VIEWS.has(view)||ui.register||['hrexp','stm'].includes(view))return;
  const app=document.getElementById('app');if(!app)return;
  // Read every table first and add the tool bars afterwards: adding a bar between two visibility checks made the
  // browser lay out the whole screen again for each table.
  const todo=[];
  for(const t of app.querySelectorAll('table')){
    if(t.dataset.stDone||t.closest('[data-st-tools],dialog,.dp-modal,td,.od-sheet,.od-card,.es-form'))continue;
    const h=stHeaderRow(t),rows=stDataRows(t);
    if(!h||h.cells.length<3||rows.length<1||!stVisible(t))continue;
    t.dataset.stDone='1';
    if(rows.some(r=>[...r.querySelectorAll('input:not([type=checkbox]):not([type=radio]),select,textarea')].some(el=>stVisible(el)&&!el.closest('details:not([open]),form'))))continue;
    todo.push(t);
  }
  for(const t of todo){
    // Checked here, after the bars added for earlier tables: a card gets one bar.
    const has=stOwnTools(t);
    if(has.search&&has.excel&&has.print)continue;
    const bar=document.createElement('div');bar.className='st-tools noprint';bar.dataset.stTools='1';
    bar.innerHTML=(has.search?'':`<input type="search" placeholder="${ERPText.markupLabel("Search in this table")}" aria-label="${ERPText.markupLabel("Search in this table")}" oninput="stFilter(this)"><span class="muted" data-st-count></span>`)
      +`<span style="flex:1"></span>`
      +(has.excel?'':`<button type="button" class="ghost" onclick="stExport(this)">${ERPText.markupLabel("Excel")}</button>`)
      +(has.print?'':`<button type="button" class="ghost" onclick="stPrint(this)">${ERPText.markupLabel("Print list")}</button>`);
    const host=t.parentElement&&t.parentElement.children.length===1&&!t.parentElement.matches('.card,section,details,#app')?t.parentElement:t;
    host.before(bar);
  }
}
if(typeof MutationObserver==='function'&&typeof document!=='undefined'){
  const stStart=()=>{const app=document.getElementById('app');if(!app)return;let q=false;new MutationObserver(()=>{if(q)return;q=true;(window.requestAnimationFrame||setTimeout)(()=>{q=false;stEnhance();});}).observe(app,{childList:true,subtree:true});stEnhance();};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',stStart);else stStart();
}

/* ---- 3. Report periods ---- */
function stPeriod(kind){
  const t=today(),y=+t.slice(0,4),m=+t.slice(5,7);
  const pad=n=>String(n).padStart(2,'0'),end=(yy,mm)=>`${yy}-${pad(mm)}-${pad(new Date(yy,mm,0).getDate())}`;
  const fy=S.fyStart||`${y}-01-01`;
  switch(kind){
    case 'month':return [`${y}-${pad(m)}-01`,t];
    case 'lastmonth':{const yy=m===1?y-1:y,mm=m===1?12:m-1;return [`${yy}-${pad(mm)}-01`,end(yy,mm)];}
    case 'quarter':{const q=Math.floor((m-1)/3)*3+1;return [`${y}-${pad(q)}-01`,t];}
    case 'ytd':return [fy<=t?fy:`${y}-01-01`,t];
    case 'lastyear':return [`${y-1}-01-01`,`${y-1}-12-31`];
  }
  return ['',''];
}
function stPeriodInputs(scope){
  const dates=[...scope.querySelectorAll('input[type=date]:not([disabled])')];
  const start=dates.find(d=>/start|from|begin/i.test(d.name||d.id||''))||(dates.length>1?dates[0]:null);
  const finish=dates.find(d=>d!==start&&/end|to$|until/i.test(d.name||d.id||''))||dates.find(d=>d!==start);
  return {start,finish};
}
function stApplyPeriod(btn,kind){
  const bar=btn.closest('[data-st-periods]'),idx=+bar.dataset.stPeriods;
  const all=()=>[...document.querySelectorAll('#app [data-st-periods]')];
  const [from,to]=stPeriod(kind);
  const set=(el,v)=>{if(!el)return;el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));};
  // A change handler may redraw the screen, so look the inputs up again after each one.
  const scope=()=>{const b=all().find(x=>+x.dataset.stPeriods===idx)||bar;return b.parentElement.closest('form,.card')||b.parentElement;};
  const first=stPeriodInputs(scope());
  const keepFinish=first.finish&&first.finish.name;
  set(first.start,from);
  const again=stPeriodInputs(scope());
  set(again.finish||(keepFinish?document.querySelector(`#app input[type=date][name="${keepFinish}"]`):null),to);
}
const ST_PERIOD_VIEWS=new Set(['tbw','pl','bsh','arg','apg','glr','utl','fup','vatr','fincompare','stm','rep','soprofit','gll','cashforecast']);
function stEnhancePeriods(){
  if(typeof view==='undefined'||!ST_PERIOD_VIEWS.has(view))return;
  const app=document.getElementById('app');if(!app)return;
  let n=0;
  const scopes=new Set([...app.querySelectorAll('input[type=date]')].map(d=>d.closest('form,.card,.bar')).filter(Boolean));
  for(const scope of scopes){
    if(scope.querySelector('[data-st-periods]'))continue;
    const {start,finish}=stPeriodInputs(scope);if(!finish)continue;
    const bar=document.createElement('div');bar.className='st-periods noprint';bar.dataset.stPeriods=String(n++);
    bar.innerHTML=`<span class="muted">${ERPText.markupLabel("Quick period")}:</span>`+[['month','This month'],['lastmonth','Last month'],['quarter','This quarter'],['ytd','Year to date'],['lastyear','Last year']].map(([k,l])=>`<button type="button" class="ghost" onclick="stApplyPeriod(this,'${k}')">${ERPText.markupLabel(l)}</button>`).join('');
    const anchor=(start||finish).closest('.tbrow,label,.field')||(start||finish);
    anchor.before(bar);
  }
}
/* Ledger reports open with the fiscal year to date instead of empty dates. */
if(typeof rptView==='function'&&typeof rptOpt!=='undefined'){
  const rptViewBase=rptView;
  rptView=function(kind){if(!rptOpt.show&&!rptOpt.from&&!rptOpt.to){const [f,t]=stPeriod('ytd');rptOpt.from=f;rptOpt.to=t;}return rptViewBase(kind);};
}
if(typeof MutationObserver==='function'&&typeof document!=='undefined'){
  const spStart=()=>{const app=document.getElementById('app');if(!app)return;new MutationObserver(records=>{if(records.some(r=>r.target===app))stEnhancePeriods();}).observe(app,{childList:true});stEnhancePeriods();};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',spStart);else spStart();
}
