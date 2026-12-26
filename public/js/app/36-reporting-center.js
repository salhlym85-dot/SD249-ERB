'use strict';
/* Reporting center per the Developer Handover (Part B section 13): a "Reporting center" menu of the 11 reports in three
   groups, a row of quick report buttons, and one filter card shared by all reports that shows only the filters each
   report uses (target moves, display accounts, dates, initial balances, journals, accounts, partners), quick dates,
   searchable multi-selects with Select all and Clear, and Cancel, Export PDF, Export Excel, View (on the page) and Reset filters. The general ledger is only here; its former
   screens open this report.
   The statement of accounts has its own card (09b-statement-of-accounts.js). The figures come from the existing report functions; the filters narrow the ledger those functions read. */
const RC_GROUPS=[
  ['Financial','القوائم المالية',[['tb','Trial balance','ميزان المراجعة'],['is','Profit and loss','الأرباح والخسائر'],['bs','Balance sheet','الميزانية العمومية']]],
  ['Ledgers and ageing','الدفاتر والأعمار',[['gl','General ledger','دفتر الأستاذ العام'],['ar','Receivables ageing','أعمار الذمم المدينة'],['ap','Payables ageing','أعمار الذمم الدائنة'],['soa','Statement of accounts','كشف حساب']]],
  ['Tax and operations','الضريبة والعمليات',[['vat','VAT return','إقرار ضريبة القيمة المضافة'],['util','Equipment utilisation','استخدام المعدات'],['fincompare','Comparative statements','القوائم المقارنة'],['cashforecast','Cash-flow forecast','توقع التدفق النقدي']]]];
const RC_LIST=RC_GROUPS.flatMap(g=>g[2]);
// Package table: target moves, display accounts, dates, initial balances, journals, accounts, partners.
const RC_CFG={tb:[1,1,'range',0,1,0,0],is:[1,1,'range',0,1,0,0],bs:[1,1,'asof',0,1,0,0],gl:[1,1,'range',1,1,1,1],ar:[1,0,'asof',0,1,0,1],ap:[1,0,'asof',0,1,0,1],
  vat:[1,0,'range',0,1,0,0],util:[0,0,'range',0,0,0,0],fincompare:[1,1,'range',0,0,0,0],cashforecast:[1,0,'range',0,1,0,0],soa:[0,0,'range',0,0,0,0]};
const rcUi={menu:false,shown:true,per:{},error:''};
const rcT=(en,ar)=>ERPText.language==='ar'?ar:en;
const rcName=k=>{const r=RC_LIST.find(x=>x[0]===k);return r?rcT(r[1],r[2]):k;};
const rcCfg=k=>{const c=RC_CFG[k]||RC_CFG.tb;return {moves:!!c[0],display:!!c[1],dates:c[2],initial:!!c[3],journals:!!c[4],accounts:!!c[5],partners:!!c[6]};};
function rcDefaults(k){const [from,to]=typeof stPeriod==='function'?stPeriod('ytd'):[today().slice(0,4)+'-01-01',today()];return {from,to,moves:'posted',display:'all',initial:true,journals:[],accounts:[],partners:[]};}
function rcState(k=rep.type){if(!RC_CFG[k])k='tb';return rcUi.per[k]||(rcUi.per[k]=rcDefaults(k));}
function rcPick(k){rep.type=k;rcUi.menu=false;rcUi.error='';rcUi.shown=true;if(view==='rep')render();else go('rep','accounting');}
function rcQuick(kind){
  const f=document.getElementById('rcFilters');if(!f)return;
  const [from,to]=kind==='next90'?[today(),addDays(today(),90)]:stPeriod(kind);
  if(f.from)f.from.value=from;f.to.value=to;
}
function rcRead(f){
  const k=rep.type,c=rcCfg(k),st=rcState(k),get=n=>[...f.querySelectorAll(`input[data-ms="${n}"]:checked`)].map(x=>x.value);
  const next={...st,from:c.dates==='range'?f.from.value:'',to:f.to.value};
  if(c.moves)next.moves=f.moves.value;if(c.display)next.display=f.display.value;if(c.initial)next.initial=f.initial.checked;
  if(c.journals)next.journals=get('journals');if(c.accounts)next.accounts=get('accounts');if(c.partners)next.partners=get('partners');
  if(f.q)next.q=f.q.value;
  return next;
}
function rcView(ev){
  ev.preventDefault();const f=ev.target,next=rcRead(f),act=ev.submitter?.value||'view';
  if(next.from&&next.to&&next.from>next.to){rcUi.error=rcT('The start date is after the end date. Nothing was run.','تاريخ البداية بعد تاريخ النهاية. لم يُشغَّل التقرير.');render();return false;}
  if(!next.to){rcUi.error=rcT('Choose the end date.','اختر تاريخ النهاية.');render();return false;}
  rcUi.error='';rcUi.per[rep.type]=next;rcUi.shown=true;render();
  if(act==='print')setTimeout(rcPrint,50);
  if(act==='excel')setTimeout(rcExcel,50);
  return false;
}
function rcReset(){
  if(rep.type==='soa')stm={kind:'cust',id:'',show:'all',from:S.fyStart,to:today()};
  rcUi.per[rep.type]=rcDefaults(rep.type);rcUi.error='';render();}
function rcMsFilter(input){const q=input.value.trim().toLowerCase();for(const l of input.closest('.rc-ms').querySelectorAll('label[data-name]'))l.hidden=!!q&&!l.dataset.name.includes(q);}
function rcMsAll(btn,on){for(const x of btn.closest('.rc-ms').querySelectorAll('label:not([hidden]) input[type=checkbox]'))x.checked=on;rcMsCount(btn.closest('.rc-ms'));}
function rcMsCount(box){const n=box.querySelectorAll('input[type=checkbox]:checked').length;box.querySelector('summary b').textContent=n?`${n} ${rcT('selected','محدد')}`:box.dataset.none;}
function rcMulti(name,en,ar,items,selected,noneEn,noneAr){
  // items: [value,label,group]
  const groups=[...new Set(items.map(i=>i[2]||''))];
  const none=rcT(noneEn,noneAr);
  return `<details class="rc-ms" data-none="${esc(none)}"><summary>${esc(rcT(en,ar))}: <b>${selected.length?`${selected.length} ${rcT('selected','محدد')}`:esc(none)}</b></summary>
    <div class="rc-ms-panel"><input type="search" placeholder="${esc(rcT('Search…','بحث…'))}" oninput="rcMsFilter(this)" aria-label="${esc(rcT(en,ar))}">
    <div class="rc-ms-tools"><button type="button" class="ghost" onclick="rcMsAll(this,true)">${esc(rcT('Select all','تحديد الكل'))}</button><button type="button" class="ghost" onclick="rcMsAll(this,false)">${esc(rcT('Clear','مسح'))}</button></div>
    ${groups.map(g=>`${g?`<div class="rc-ms-group">${esc(g)}</div>`:''}${items.filter(i=>(i[2]||'')===g).map(([v,l])=>`<label data-name="${esc(String(l).toLowerCase())}"><input type="checkbox" data-ms="${name}" value="${esc(v)}" ${selected.includes(v)?'checked':''} onchange="rcMsCount(this.closest('.rc-ms'))"> ${esc(l)}</label>`).join('')}`).join('')}</div></details>`;
}
function rcCard(){
  const k=rep.type,c=rcCfg(k),st=rcState(k);
  const radio=(name,value,label,cur)=>`<label class="rc-radio"><input type="radio" name="${name}" value="${value}" ${cur===value?'checked':''}> ${esc(label)}</label>`;
  const quick=[['month','This month','هذا الشهر'],['quarter','Quarter to date','الربع حتى تاريخه'],['ytd','Year to date','السنة حتى تاريخه'],['lastyear','Last financial year','السنة المالية الماضية'],...(k==='cashforecast'?[['next90','Next 90 days','الـ90 يوماً القادمة']]:[])];
  const journals=(S.journals||[]).map(j=>[j.code,`${j.code} · ${j.name}`,'']);
  const accounts=(S.coa||[]).map(a=>[a.code,`${a.code} · ${a.name}`,'']);
  const partners=[...(S.customers||[]).map(p=>[p.id,p.name,rcT('Customers','العملاء')]),...(S.suppliers||[]).map(p=>[p.id,p.name,rcT('Vendors','الموردون')])];
  return `<form id="rcFilters" class="card rc-card noprint" novalidate onsubmit="return rcView(event)">
    <div class="rc-grid">
    ${c.moves?`<fieldset><legend>${esc(rcT('Target moves','القيود المستهدفة'))}</legend>${radio('moves','posted',rcT('Posted entries only','القيود المرحّلة فقط'),st.moves)}${radio('moves','all',rcT('All entries (including drafts)','كل القيود (مع المسودات)'),st.moves)}</fieldset>`:''}
    ${c.display?`<fieldset><legend>${esc(rcT('Display accounts','عرض الحسابات'))}</legend><div class="rc-seg">${radio('display','all',rcT('All','الكل'),st.display)}${radio('display','movements',rcT('With movements','ذات الحركة'),st.display)}${radio('display','nonzero',rcT('Non-zero','غير الصفرية'),st.display)}</div></fieldset>`:''}
    </div>
    <fieldset class="rc-dates" data-st-periods="-1"><legend>${esc(c.dates==='asof'?rcT('As of date','حتى تاريخ'):rcT('Date range','الفترة'))}</legend>
      <div class="rc-quick"><small>${esc(rcT('Quick:','سريع:'))}</small>${quick.map(([q,en,ar])=>`<button type="button" class="ghost" onclick="rcQuick('${q}')">${esc(rcT(en,ar))}</button>`).join('')}</div>
      <div class="rc-grid">${c.dates==='range'?`<label>${esc(rcT('Start date','تاريخ البداية'))}<input type="date" name="from" value="${esc(st.from)}"></label>`:''}<label>${esc(c.dates==='asof'?rcT('As of','حتى'):rcT('End date','تاريخ النهاية'))}<input type="date" name="to" value="${esc(st.to)}"></label></div>
      ${c.initial?`<label class="rc-radio"><input type="checkbox" name="initial" ${st.initial?'checked':''}> ${esc(rcT('Include initial balances','إظهار الأرصدة الافتتاحية'))}</label>`:''}
    </fieldset>
    <div class="rc-grid">${c.journals?rcMulti('journals','Journals','الدفاتر',journals,st.journals,'All journals (none selected)','كل الدفاتر (لا تحديد)'):''}${c.accounts?rcMulti('accounts','Accounts','الحسابات',accounts,st.accounts,'Accounts with entries (none selected)','الحسابات ذات الحركة (لا تحديد)'):''}${c.partners?rcMulti('partners','Partners','الأطراف',partners,st.partners,'All partners (none selected)','كل الأطراف (لا تحديد)'):''}</div>
    ${k==='gl'?`<div class="rc-grid"><label>${esc(rcT('Search','بحث'))}<input type="search" name="q" value="${esc(st.q||'')}" placeholder="${esc(rcT('Entry number, partner or description','رقم القيد أو الطرف أو البيان'))}"></label></div>`:''}
    ${rcUi.error?`<p class="ex-msg ex-bad" role="alert">${esc(rcUi.error)}</p>`:''}
    <div class="rc-actions"><button type="button" class="ghost" onclick="rcUi.error='';render()">${esc(rcT('Cancel','إلغاء'))}</button><span></span>
      ${k==='vat'?'':`<button type="submit" value="print" class="ghost">${esc(rcT('Export PDF','تصدير PDF'))}</button><button type="submit" value="excel" class="ghost">${esc(rcT('Export Excel','تصدير Excel'))}</button>`}<button type="submit" value="view">${esc(rcT('View','عرض'))}</button></div>
  </form>`;
}
/* ---- the filters narrow the ledger the existing report functions read ---- */
function rcLedger(st,c,fn){
  const keep={journal:S.journal,invoices:S.invoices,bills:S.bills};
  try{
    let list=[...(S.journal||[])];
    if(c.moves&&st.moves==='all')list=list.concat((S.jeDrafts||[]).filter(d=>Array.isArray(d.lines)&&d.date));
    if(c.journals&&st.journals.length&&!['ar','ap'].includes(rep.type))list=list.filter(j=>st.journals.includes(jrnOf(j)));
    if(c.partners&&st.partners.length&&rep.type==='gl')list=list.map(j=>({...j,lines:j.lines.filter(l=>st.partners.includes(l.partner))})).filter(j=>j.lines.length);
    if(c.initial&&!st.initial&&st.from)list=list.filter(j=>j.date>=st.from);
    S.journal=list;
    // Ageing: receipts and payments are matched to documents whatever the journal filter; partners narrow the documents.
    if(c.partners&&st.partners.length&&rep.type==='ar')S.invoices=keep.invoices.filter(i=>st.partners.includes(i.customerId));
    if(c.partners&&st.partners.length&&rep.type==='ap')S.bills=keep.bills.filter(b=>st.partners.includes(b.supplierId));
    globalThis.rcDisplayMode=c.display?st.display:undefined;
    return fn();
  }finally{Object.assign(S,keep);globalThis.rcDisplayMode=undefined;}
}
function rcBody(k,st){
  const from=st.from||null,to=st.to||today();
  switch(k){
    case 'tb':return rTB(from,to);
    case 'is':return rIS(from,to);
    case 'bs':return rBS(to);
    case 'ar':return rAging(true,to);
    case 'ap':return rAging(false,to);
    case 'vat':return rVAT(from,to);
    case 'util':return rUtil(from||S.fyStart,to);
    case 'gl':return rcLedgerTable(st,from,to);
    case 'fincompare':{
      const y=Number(String(from||to).slice(0,4)),shift=d=>d?String(Number(d.slice(0,4))-1)+d.slice(4):d;
      finCompareState={aFrom:from||`${y}-01-01`,aTo:to,bFrom:shift(from||`${y}-01-01`),bTo:shift(to)};
      return vFinCompare();
    }
    case 'cashforecast':return finCashForecast();
  }
  return '';
}
function rcKpis(k,st){
  const from=st.from||null,to=st.to||today(),m=sums(k==='bs'?null:from,to),tile=(en,ar,v)=>`<div><small>${esc(rcT(en,ar))}</small><b>${fmt(v)}</b></div>`;
  if(k==='is'){const rev=sumType(m,'revenue'),exp=sumType(m,'expense');return tile('Revenue','الإيرادات',rev)+tile('Expenses','المصروفات',exp)+tile('Net profit','صافي الربح',r2(rev-exp));}
  if(k==='tb'){let d=0,c=0;for(const x of Object.values(m)){const n=r2(x.d-x.c);if(n>0)d=r2(d+n);else c=r2(c-n);}return tile('Total debit','إجمالي المدين',d)+tile('Total credit','إجمالي الدائن',c)+tile('Difference','الفرق',r2(d-c));}
  if(k==='bs'){const a=accRows(['asset','contra'],m).t,l=accRows(['liability'],m).t;return tile('Assets','الأصول',a)+tile('Liabilities','الخصوم',l)+tile('Equity incl. profit','حقوق الملكية مع الربح',r2(a-l));}
  if(k==='ar'||k==='ap'){const list=k==='ar'?S.invoices.map(i=>[invCalc(i).out,i.due]):S.bills.map(b=>[r2(b.total-(b.paid||0)),b.due]);const open=list.filter(([o])=>o>0.005);return tile('Total outstanding','إجمالي المستحق',r2(open.reduce((n,[o])=>n+o,0)))+tile('Overdue','المتأخر',r2(open.filter(([,d])=>d&&d<to).reduce((n,[o])=>n+o,0)));}
  return '';
}
function rcResult(){
  const k=rep.type,c=rcCfg(k),st=rcState(k);
  if(!rcUi.shown)return '';
  let body='',kpis='';
  try{body=rcLedger(st,c,()=>rcBody(k,st));kpis=rcLedger(st,c,()=>rcKpis(k,st));}catch(e){body=`<p class="bad">${esc(e.message)}</p>`;}
  const jn=st.journals.length?st.journals.join(', '):rcT('All journals','كل الدفاتر');
  const tile=(en,ar,v)=>`<div><small>${esc(rcT(en,ar))}</small><b>${esc(v)}</b></div>`;
  const filtered=(c.journals&&st.journals.length)||(c.partners&&st.partners.length);
  return `<section class="card rc-result" id="rcResult"><div class="rc-result-head"><h3>${esc(rcName(k))} <span class="so-pill so-ok">● ${esc(rcT('Viewing report','عرض التقرير'))}</span></h3><button type="button" class="ghost noprint" onclick="rcUi.shown=false;render()">${esc(rcT('Dismiss','إخفاء'))}</button></div>
    <div class="rc-tiles">${tile('Action','الإجراء',rcT('Viewing report','عرض التقرير'))}${tile(c.dates==='asof'?'As of':'Date range',c.dates==='asof'?'حتى':'الفترة',c.dates==='asof'?st.to:`${st.from||'…'} to ${st.to}`)}${c.moves?tile('Target moves','القيود المستهدفة',st.moves==='all'?rcT('All entries (including drafts)','كل القيود (مع المسودات)'):rcT('Posted entries only','القيود المرحّلة فقط')):''}${c.display?tile('Display accounts','عرض الحسابات',{all:rcT('All','الكل'),movements:rcT('With movements','ذات الحركة'),nonzero:rcT('Non-zero','غير الصفرية')}[st.display]):''}${c.journals?tile('Journals','الدفاتر',jn):''}${c.partners&&st.partners.length?tile('Partners','الأطراف',st.partners.map(id=>[...S.customers,...S.suppliers].find(p=>p.id===id)?.name||id).join(', ')):''}</div>
    ${kpis?`<div class="ex-flow rc-kpis">${kpis}</div>`:''}
    ${filtered?`<p class="muted">${esc(rcT('A journal or partner filter is on: totals are not compared with the ledger.','يوجد فلتر دفاتر أو أطراف: لا تُقارن الإجماليات بدفتر الأستاذ.'))}</p>`:''}
    <div class="rc-body">${body}</div></section>`;
}
/* The report as it is on the screen, without its controls; links to entries stay as text. */
function rcExportBody(){
  const el=document.querySelector('#rcResult .rc-body');if(!el)return null;
  const body=el.cloneNode(true);
  body.querySelectorAll('.reg-link').forEach(x=>x.replaceWith(x.textContent));
  body.querySelectorAll('button,.noprint,input,select').forEach(x=>x.remove());
  return body;
}
function rcPeriodText(){const c=rcCfg(rep.type),st=rcState();return c.dates==='asof'?rcT('As of','حتى')+' '+st.to:st.from+' — '+st.to;}
/* Export PDF: A4 landscape with the company header, opened in the print window. */
function rcPrint(){
  const body=rcExportBody();if(!body)return;
  const w=window.open('','_blank');if(!w)return toast(rcT('Allow pop-ups to print','اسمح بالنوافذ المنبثقة للطباعة'),true);
  const o=soaSeller(),kpis=document.querySelector('#rcResult .rc-kpis'),rtl=document.documentElement.dir==='rtl';
  const fonts=SOA_FONTS.map(f=>`@font-face{font-family:'${f[0]}';font-weight:${f[1]};src:url(data:font/woff2;base64,${f[2]}) format('woff2')}`).join('');
  w.document.write(`<!doctype html><html lang="${rtl?'ar':'en'}" dir="${rtl?'rtl':'ltr'}"><head><meta charset="utf-8"><title>${esc(rcName(rep.type))} ${esc(rcPeriodText())}</title><style>${fonts}
    @page{size:A4 landscape;margin:10mm 10mm 14mm;@bottom-right{content:"Page " counter(page) " of " counter(pages);font:9px Roboto,Arial,sans-serif;color:#1b2430}@bottom-left{content:"${String(o.nameEn||'').replace(/["\\<]/g,'')}";font:9px Roboto,Arial,sans-serif;color:#1b2430}}
    *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;font:11px/1.4 Roboto,'Noto Sans Arabic',Arial,sans-serif;color:#1b2430}
    header{display:flex;justify-content:space-between;align-items:center;gap:20px;border-bottom:1.5px solid #f47206;padding-bottom:8px;margin-bottom:10px}header>div{display:flex;gap:14px;align-items:center}header img{width:130px}
    h1{margin:0;font-size:20px;color:#062e63;text-align:end}h2{margin:0;font-size:13px;color:#062e63}h3{margin:12px 0 4px;font-size:12px;color:#062e63}p{margin:2px 0}header>section{text-align:end}
    table{width:100%;border-collapse:collapse;margin:6px 0}thead{display:table-header-group}tr{break-inside:avoid}th{background:#062e63;color:#fff;font-weight:500;text-align:start;padding:5px 6px}td{border-bottom:1px solid #d5dce6;padding:4px 6px;text-align:start;vertical-align:top;overflow-wrap:anywhere}
    .n{text-align:end;white-space:nowrap;font-variant-numeric:tabular-nums}.tot td,.rc-acc-total td{font-weight:700;color:#062e63}.rc-acc td{background:#e8edf4;font-weight:700;color:#062e63;break-after:avoid}
    .rc-kpis{display:flex;gap:22px;flex-wrap:wrap;margin-bottom:6px}.rc-kpis small{display:block;color:#5b6b7c}
    .bar{display:flex;justify-content:center;padding:8px;background:#e8edf4;margin-bottom:10px}.bar button{border:0;background:#062e63;color:#fff;padding:9px 18px;border-radius:5px;cursor:pointer}@media print{.bar{display:none}}
    </style></head><body><div class="bar"><button onclick="window.print()">Print / Save as PDF · طباعة / حفظ PDF</button></div>
    <header><div>${o.logo?`<img alt="" src="${esc(o.logo)}">`:''}<section style="text-align:start"><h2>${esc(o.nameEn||'')}</h2><h2 lang="ar" dir="rtl" style="text-align:left">${esc(o.nameAr||'')}</h2><p>C.R. No.: ${esc(o.cr||'')}${o.email?' · '+esc(o.email):''}</p></section></div><section><h1>${esc(rcName(rep.type))}</h1><p>${esc(rcPeriodText())}</p></section></header>
    ${kpis?`<div class="rc-kpis">${kpis.innerHTML}</div>`:''}${body.innerHTML}<script>document.fonts.ready.then(function(){window.focus();window.print()})<\/script></body></html>`);
  w.document.close();
}
/* Export Excel: the same rows, with amounts as numbers. */
function rcExcel(){
  const body=rcExportBody();if(!body)return;
  const rows=[[soaSeller().nameEn||''],[rcName(rep.type)],[rcPeriodText()],[]];
  for(const el of body.querySelectorAll('h3,h4,tr')){
    if(el.tagName!=='TR'){rows.push([el.textContent.trim()]);continue;}
    rows.push([...el.children].flatMap(td=>{
      const t=td.textContent.replace(/\s+/g,' ').trim(),plain=t.replace(/,/g,'');
      return [td.classList.contains('n')&&/^-?\d+(\.\d+)?$/.test(plain)?Number(plain):t,...Array(Math.max(0,(td.colSpan||1)-1)).fill('')];
    }));
  }
  const en=RC_LIST.find(r=>r[0]===rep.type)?.[1]||'Report',st=rcState();
  sheetsXlsx(`${en} ${rcCfg(rep.type).dates==='asof'?'':st.from+' '}${st.to}.xlsx`,[[en.slice(0,31),rows]]);
}
/* General ledger: one continuous table; each account has its opening balance, entries, and totals with the closing balance. */
function rcLedgerTable(st,from,to){
  const chosen=new Set(st.accounts),q=String(st.q||'').trim().toLowerCase(),groups=new Map(),opening=from?sums(null,addDays(from,-1)):{};
  const names=new Map([...(S.customers||[]),...(S.suppliers||[]),...(S.employees||[])].map(p=>[p.id,p.name]));
  for(const j of S.journal.filter(j=>inRange(j.date,from,to)).sort(byDate)){
    let whole;
    for(const l of j.lines){
      const code=String(l.account);if(chosen.size&&!chosen.has(code))continue;
      if(!groups.has(code))groups.set(code,[]);
      groups.get(code).push({j,l,partner:l.partner?names.get(l.partner)||l.partner:(whole??=jePartnerName(j)||'')});
    }
  }
  chosen.forEach(code=>{if(!groups.has(code))groups.set(code,[]);});
  let debit=0,credit=0,html='';
  for(const code of [...groups.keys()].sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))){
    const a=acc(code);if(!a)continue;
    let run=from?balOf(opening,code):0,d=0,c=0,rows='',found=0;const first=run;
    for(const {j,l,partner} of groups.get(code)){
      d=r2(d+(Number(l.debit)||0));c=r2(c+(Number(l.credit)||0));run=r2(run+(isDr(a)?l.debit-l.credit:l.credit-l.debit));
      const memo=l.desc||j.memo||'';
      if(q&&![j.id,partner,memo,j.memo].join(' ').toLowerCase().includes(q))continue;
      found++;rows+=`<tr><td>${esc(j.date)}</td><td>${regLink('je',j)||esc(j.id)}</td><td>${esc(partner)}</td><td>${esc(memo)}</td><td class="n">${l.debit?fmt(l.debit):''}</td><td class="n">${l.credit?fmt(l.credit):''}</td><td class="n">${fmt(run)}</td></tr>`;
    }
    if(q&&!found)continue;
    if(st.display==='movements'&&!d&&!c||st.display==='nonzero'&&Math.abs(run)<0.005)continue;
    debit=r2(debit+d);credit=r2(credit+c);
    html+=`<tr class="rc-acc"><td colspan="6">${esc(code)} · ${esc(a.name)} — ${esc(rcT('Opening balance','الرصيد الافتتاحي'))}</td><td class="n">${fmt(first)}</td></tr>${rows}
      <tr class="rc-acc-total"><td colspan="4">${esc(rcT('Total and closing balance','الإجمالي والرصيد الختامي'))} ${esc(code)}</td><td class="n">${fmt(d)}</td><td class="n">${fmt(c)}</td><td class="n">${fmt(run)}</td></tr>`;
  }
  if(!html)return `<p class="muted">${esc(rcT('No entries in this period.','لا توجد قيود في هذه الفترة.'))}</p>`;
  const heads=[['Date','التاريخ'],['Entry','القيد'],['Partner','الطرف'],['Description','البيان'],['Debit','مدين'],['Credit','دائن'],['Balance','الرصيد']];
  return `<div class="regscroll"><table class="od-table" data-rc-gl><thead><tr>${heads.map(([en,ar],i)=>`<th${i>3?' class="n"':''}>${esc(rcT(en,ar))}</th>`).join('')}</tr></thead><tbody>${html}
    <tr class="tot"><td colspan="4">${esc(rcT('Total','الإجمالي'))}</td><td class="n">${fmt(debit)}</td><td class="n">${fmt(credit)}</td><td></td></tr></tbody></table></div>`;
}
/* The ledger of one account, opened from an amount in another report. */
function rptDrill(code){
  const [from,to]=[rptOpt.from,rptOpt.to];
  rcUi.per.gl={...rcDefaults('gl'),accounts:[String(code)],...(from?{from}:{}),...(to?{to}:{})};rcUi.shown=true;rcUi.error='';rep.type='gl';go('rep','accounting');
}
function vReportingCenter(){
  if(!RC_CFG[rep.type])rep.type='is';
  const k=rep.type;
  const menu=`<div class="rc-menu-wrap"><button type="button" class="rc-menu-btn" aria-expanded="${rcUi.menu}" onclick="rcUi.menu=!rcUi.menu;render()">${esc(rcT('Reporting center','مركز التقارير'))} ▾</button>${rcUi.menu?`<div class="rc-menu" role="menu">${RC_GROUPS.map(([en,ar,items])=>`<div><small>${esc(rcT(en,ar))}</small>${items.map(([v,ien,iar])=>`<button type="button" role="menuitem" class="${v===k?'on':''}" onclick="rcPick('${v}')">${esc(rcT(ien,iar))}</button>`).join('')}</div>`).join('')}</div>`:''}</div>`;
  const chips=RC_LIST.map(([v,en,ar])=>`<button type="button" class="rc-chip ${v===k?'on':''}" onclick="rcPick('${v}')">${esc(rcT(en,ar))}</button>`).join('');
  // The VAT return keeps the existing 16-box form with its own period below the shared card.
  const vat=k==='vat'&&typeof VIEWS.vatr==='function'?VIEWS.vatr():'';
  return `<div class="rc"><div class="rc-head"><h2>${esc(rcName(k))}</h2><button type="button" class="ghost" onclick="rcReset()">${esc(rcT('Reset filters','إعادة ضبط الفلاتر'))}</button></div>
    <div class="rc-chips noprint">${menu}${chips}</div>${k==='soa'?soaScreen():rcCard()+(vat||rcResult())}</div>`;
}
if(typeof VIEWS!=='undefined'){VIEWS.rep=vReportingCenter;VIEWS.gll=VIEWS.glr=()=>{rep.type='gl';return vReportingCenter();};}
// The report card has its own quick dates and export buttons; the general table tools stay off this screen.
if(typeof ST_SKIP_VIEWS!=='undefined')['rep','gll','glr'].forEach(v=>ST_SKIP_VIEWS.add(v));
