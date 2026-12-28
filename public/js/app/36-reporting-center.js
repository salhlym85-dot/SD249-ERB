'use strict';
/* Reports (owner's reports file and window samples, 27 Dec 2026). Every report opens a filter window; View shows it on the
   page with Filters, Print PDF and Export XLSX, and the PDF and the Excel file hold the same rows. A setting that cannot
   affect a report is greyed out in the eight ledger reports; the other reports show only what they use.
   The ledger reports (trial balance, general ledger, profit and loss, balance sheet, partner ledger, cash and bank book,
   VAT summary, journal report) are calculated by report-engine.js from the posted journal; ageing, equipment utilisation,
   comparative statements and the cash forecast keep the existing functions; the statement of accounts and the VAT return
   keep their own screens. */
const RC_GROUPS=[
  ['Financial','القوائم المالية',[['tb','Trial balance','ميزان المراجعة'],['is','Profit and loss','الأرباح والخسائر'],['bs','Balance sheet','الميزانية العمومية'],['fincompare','Comparative statements','القوائم المقارنة']]],
  ['Ledgers','الدفاتر',[['gl','General ledger','دفتر الأستاذ العام'],['pl','Partner ledger','دفتر الأطراف'],['cash','Cash and bank book','دفتر النقد والبنوك'],['jr','Journal report','تقرير اليوميات']]],
  ['Customers and vendors','العملاء والموردون',[['soa','Statement of accounts','كشف حساب'],['ar','Receivables ageing','أعمار الذمم المدينة'],['ap','Payables ageing','أعمار الذمم الدائنة']]],
  ['Tax and operations','الضريبة والعمليات',[['vat','VAT return','إقرار ضريبة القيمة المضافة'],['vatsum','VAT summary','ملخص الضريبة'],['util','Equipment utilisation','استخدام المعدات'],['cashforecast','Cash-flow forecast','توقع التدفق النقدي']]]];
const RC_LIST=RC_GROUPS.flatMap(g=>g[2]);
// Settings that work on each ledger report (section 2.1 of the reports file); "on" is always on.
const RC_ENGINE={
  tb:{display:1,from:1,initial:1,byPartner:1},gl:{sort:1,display:1,from:1,initial:1,byPartner:1,accounts:1,partners:1},is:{display:1,from:1,byPartner:1},bs:{display:1,initial:'on',byPartner:1},
  pl:{sort:1,from:1,initial:1,byPartner:'on',partners:1,ptype:1},cash:{sort:1,display:1,from:1,initial:1,byPartner:1},vatsum:{from:1,byPartner:1},jr:{sort:1,from:1,byPartner:1}};
// The other reports: entries, dates, partners.
const RC_OTHER={ar:{moves:1,partners:'cust'},ap:{moves:1,partners:'sup'},util:{from:1},fincompare:{moves:1,from:1},cashforecast:{moves:1,from:1}};
const RC_ALIAS={gll:'gl',glr:'gl',tbw:'tb',pl:'is',bsh:'bs'};
const rcUi={home:false,win:false,per:{},form:null,shown:{},error:''};
const rcT=(en,ar)=>ERPText.language==='ar'?ar:en;
const rcName=k=>{const r=RC_LIST.find(x=>x[0]===k);return r?rcT(r[1],r[2]):k;};
const rcOwn=k=>k==='soa'||k==='vat';
function rcDefaults(k){
  const from=ReportEngine.yearStart(today(),S.fyStart),next=String(Number(from.slice(0,4))+1)+from.slice(4),end=ReportEngine.dayBefore(next);
  return {from,to:RC_ENGINE[k]?end:today(),moves:'posted',sort:'date',display:'movements',center:'',initial:true,byPartner:k==='gl'||k==='pl',compare:false,accounts:[],partners:[],journals:null,ptype:'',q:''};
}
const rcState=(k=rep.type)=>rcUi.per[k]||(rcUi.per[k]=rcDefaults(k));
// Journals that hold entries are offered as chips; null means every journal, also one added later.
const rcJournals=()=>{const used=new Set([...(S.journal||[]),...(S.jeDrafts||[])].filter(j=>Array.isArray(j.lines)).map(jrnOf));return (S.journals||[]).filter(j=>used.has(j.code)).map(j=>j.code).concat([...used].filter(c=>!(S.journals||[]).some(j=>j.code===c)));};

/* ---- open, close and run ---- */
// Moves to the reports with a given state, from here or from another screen.
function rcShow(state){if(view==='rep'){Object.assign(rcUi,state);render();}else{rcUi.next=state;go('rep','accounting');}}
function rcPick(k){
  if(!RC_LIST.some(r=>r[0]===k))k='tb';
  rep.type=k;const win=!rcOwn(k);rcShow({home:false,win,form:win?JSON.parse(JSON.stringify(rcState(k))):null,error:''});
}
function rcHome(){rcShow({home:true,win:false,form:null,error:''});}
function rcFilters(){rcPick(rep.type);}
// Cancel: back to the report on the page, or to the list of reports when none was run.
function rcCancel(){rcUi.win=false;rcUi.form=null;rcUi.error='';if(!rcUi.shown[rep.type])rcUi.home=true;render();}
function rcReset(){if(rep.type==='soa')stm={kind:'cust',id:'',show:'all',from:S.fyStart,to:today()};rcUi.error='';if(rcUi.win)rcUi.form=rcDefaults(rep.type);else rcUi.per[rep.type]=rcDefaults(rep.type);render();}
// What is typed in the window is kept while it is redrawn.
function rcRead(){
  const f=document.getElementById('rcFilters'),s=rcUi.form;if(!f||!s)return s;const e=f.elements,has=n=>e[n]&&!(e[n] instanceof RadioNodeList?e[n][0].disabled:e[n].disabled);
  for(const n of ['from','to','moves','sort','display','center','ptype','q'])if(has(n))s[n]=e[n].value;
  for(const n of ['initial','byPartner','compare'])if(has(n))s[n]=e[n].checked;
  return s;
}
function rcQuick(kind){const s=rcRead(),[from,to]=kind==='next90'?[today(),addDays(today(),90)]:kind==='year'?[rcDefaults(rep.type).from,rcDefaults(rep.type).to]:kind==='lastyear'?[ReportEngine.yearBefore(rcDefaults('tb').from),ReportEngine.yearBefore(rcDefaults('tb').to)]:stPeriod(kind);s.from=from;s.to=to;render();}
function rcChipAdd(kind,sel){const s=rcRead(),v=sel.value;if(!v)return;const list=kind==='journals'?s.journals||rcJournals():s[kind];if(!list.includes(v))list.push(v);s[kind]=list;if(kind==='journals'&&rcJournals().every(j=>list.includes(j)))s.journals=null;render();}
function rcChipDrop(kind,v){const s=rcRead();s[kind]=(kind==='journals'?s.journals||rcJournals():s[kind]).filter(x=>x!==v);render();}
function rcRun(ev){
  ev.preventDefault();const s=rcRead(),act=ev.submitter?.value||'view',c=RC_ENGINE[rep.type]||RC_OTHER[rep.type]||{};
  const fail=m=>{rcUi.error=m;render();return false;};
  if(!s.to)return fail(rcT('Choose the end date.','اختر تاريخ النهاية.'));
  if(c.from&&!s.from)return fail(rcT('Choose the start date.','اختر تاريخ البداية.'));
  if(c.from&&s.from>s.to)return fail(rcT('The start date is after the end date. Nothing was run.','تاريخ البداية بعد تاريخ النهاية. لم يُشغَّل التقرير.'));
  if(RC_ENGINE[rep.type]&&s.journals&&!s.journals.length)return fail(rcT('Choose at least one journal.','اختر دفتراً واحداً على الأقل.'));
  rcUi.per[rep.type]=s;rcUi.shown[rep.type]=true;rcUi.form=null;rcUi.win=false;rcUi.error='';render();window.scrollTo?.(0,0);
  // The PDF window opens inside the click, so the browser does not block it.
  if(act==='print')rcPrint();
  if(act==='excel')rcExcel();
  return false;
}

/* ---- the filter window ---- */
function rcWindow(){
  const k=rep.type,E=RC_ENGINE[k],c=E||RC_OTHER[k],s=rcUi.form,off=v=>v?'':'disabled';
  const radios=(name,en,ar,on,list)=>`<fieldset ${on?'':'disabled'}><legend>${esc(rcT(en,ar))}</legend>${list.map(([v,a,b])=>`<label class="rw-opt"><input type="radio" name="${name}" value="${v}" ${s[name]===v?'checked':''}> ${esc(rcT(a,b))}</label>`).join('')}</fieldset>`;
  const check=(name,en,ar,on)=>`<label class="rw-opt ${on===1?'':'rw-off'}"><input type="checkbox" name="${name}" ${on==='on'||on===1&&s[name]?'checked':''} ${on===1?'':'disabled'}> ${esc(rcT(en,ar))}</label>`;
  const date=(name,en,ar,on)=>`<label class="rw-field ${on?'':'rw-off'}"><span>${esc(rcT(en,ar))}</span><input type="date" name="${name}" value="${esc(s[name])}" ${off(on)}></label>`;
  const select=(name,en,ar,list)=>`<label class="rw-field"><span>${esc(rcT(en,ar))}</span><select name="${name}">${list.map(([v,l])=>`<option value="${esc(v)}" ${s[name]===v?'selected':''}>${esc(l)}</option>`).join('')}</select></label>`;
  // Chips with an "add" list; empty accounts or partners mean all.
  const chips=(kind,en,ar,chosen,all,addText,note)=>{const label=new Map(all);
    return `<div class="rw-chips" data-rw="${kind}"><b>${esc(rcT(en,ar))}</b><div>${chosen.map(v=>`<span class="rw-chip">${esc(label.get(v)||v)}<button type="button" aria-label="${esc(rcT('Remove ','إزالة ')+(label.get(v)||v))}" onclick="rcChipDrop('${kind}',this.dataset.v)" data-v="${esc(v)}">×</button></span>`).join('')}
      <select aria-label="${esc(addText)}" onchange="rcChipAdd('${kind}',this)"><option value="">${esc(addText)}</option>${all.filter(([v])=>!chosen.includes(v)).map(([v,l])=>`<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>${!chosen.length&&note?`<small>${esc(note)}</small>`:''}</div></div>`;};
  const parties=side=>[...(side==='sup'?[]:S.customers||[]),...(side==='cust'?[]:S.suppliers||[])].map(p=>[p.id,p.name]);
  const quick=[['month','This month','هذا الشهر'],['quarter','Quarter to date','الربع حتى تاريخه'],['year','Financial year','السنة المالية'],['lastyear','Last financial year','السنة المالية الماضية'],...(k==='cashforecast'?[['next90','Next 90 days','الـ90 يوماً القادمة']]:[])];
  const jn=new Map((S.journals||[]).map(j=>[j.code,`${j.code} - ${ERPText.text(j.name)}`])),journals=s.journals||rcJournals();
  return `<div class="rw-back noprint" onclick="if(event.target===this)rcCancel()"><form id="rcFilters" class="rw" role="dialog" aria-modal="true" aria-label="${esc(rcName(k))}" novalidate onsubmit="return rcRun(event)" onkeydown="if(event.key==='Escape'){event.stopPropagation();rcCancel();}">
    <header><h2>${esc(rcName(k))}</h2><button type="button" class="ghost rw-x" aria-label="${esc(rcT('Close','إغلاق'))}" onclick="rcCancel()">×</button></header>
    <div class="rw-body"><div class="rw-path"><button type="button" onclick="rcHome()">${esc(rcT('Accounting Reports','تقارير المحاسبة'))}</button> <span aria-hidden="true">›</span> <b>${esc(rcName(k))}</b></div>
    <div class="rw-cols" data-st-periods="-1"><div>
      ${c.moves||E?radios('moves','Target Moves','القيود المستهدفة',1,[['posted','All Posted Entries','كل القيود المرحّلة'],['all','All Entries (with drafts)','كل القيود (مع المسودات)']]):''}
      ${E?radios('sort','Sort by','الترتيب حسب',E.sort,[['date','Date','التاريخ'],['journal','Journal & Partner','الدفتر والطرف']])+radios('display','Display Account','عرض الحسابات',E.display,[['all','All','الكل'],['movements','With movements','ذات الحركة'],['nonzero','With balance is not equal to 0','ذات رصيد غير صفري']]):''}
    </div><div>
      ${E||c.from?date('from','Start Date','تاريخ البداية',c.from):''}${date('to',E||c.from?'End Date':'As of date',E||c.from?'تاريخ النهاية':'حتى تاريخ',1)}
      <div class="rc-quick">${quick.map(([q,en,ar])=>`<button type="button" class="ghost" onclick="rcQuick('${q}')">${esc(rcT(en,ar))}</button>`).join('')}</div>
      ${E?select('center','Analytic Accounts','الحسابات التحليلية',[['',rcT('All Cost Centers','كل مراكز التكلفة')],...(S.costCenters||[]).map(x=>[x.id,[x.code,x.name].filter(Boolean).join(' · ')])]):''}
      ${E?.ptype?select('ptype','Partner Type','نوع الطرف',[['',rcT('Customers and vendors','العملاء والموردون')],['customer',rcT('Customers','العملاء')],['vendor',rcT('Vendors','الموردون')]]):''}
      ${E?check('initial','Include Initial Balances','إظهار الأرصدة الافتتاحية',E.initial)+check('byPartner','Group by Partner','التجميع حسب الطرف',E.byPartner)+check('compare','Enable Comparison (last year)','المقارنة بالعام الماضي',1):''}
    </div></div>
    ${E?.accounts?chips('accounts','Accounts','الحسابات',s.accounts,(S.coa||[]).map(a=>[a.code,`${a.code} · ${a.name}`]),rcT('+ Add account…','+ إضافة حساب…'),rcT('All accounts','كل الحسابات')):''}
    ${c.partners?chips('partners','Partners','الأطراف',s.partners,parties(c.partners),rcT('+ Add partner…','+ إضافة طرف…'),rcT('All partners','كل الأطراف')):''}
    ${E?chips('journals','Journals','الدفاتر',journals,rcJournals().map(j=>[j,jn.get(j)||j]),rcT('+ Add journal…','+ إضافة دفتر…'),''):''}
    ${k==='gl'?`<label class="rw-field"><span>${esc(rcT('Search in the lines (optional)','بحث في البنود (اختياري)'))}</span><input type="search" name="q" value="${esc(s.q||'')}" placeholder="${esc(rcT('Entry number, partner or description','رقم القيد أو الطرف أو البيان'))}"></label>`:''}
    ${rcUi.error?`<p class="ex-msg ex-bad" role="alert">${esc(rcUi.error)}</p>`:''}</div>
    <footer><button type="button" class="ghost rw-reset" onclick="rcReset()">${esc(rcT('Reset Defaults','استعادة الافتراضي'))}</button><span></span>
      <button type="submit" value="view" class="ghost">${esc(rcT('View','عرض'))}</button><button type="submit" value="print">${esc(rcT('Print PDF','طباعة PDF'))}</button><button type="submit" value="excel" class="ghost">${esc(rcT('Export XLSX','تصدير XLSX'))}</button><button type="button" class="ghost" onclick="rcCancel()">${esc(rcT('Cancel','إلغاء'))}</button></footer></form></div>`;
}

/* ---- the ledger reports: ERP records given to the engine ---- */
function rcData(){
  const names=new Map(),types=new Map();
  for(const [list,type] of [[S.employees,''],[S.suppliers,'vendor'],[S.customers,'customer']])for(const p of list||[]){names.set(p.id,p.name);types.set(p.id,type);}
  const entry=(j,draft)=>({id:j.id,date:j.date,journal:jrnOf(j),memo:j.memo||'',draft,partner:(j.lines||[]).find(l=>l.partner||l.partnerId)?.partner||'',
    lines:(j.lines||[]).map((l,i)=>({account:l.account,debit:l.debit,credit:l.credit,partner:l.partner||l.partnerId||'',desc:l.desc||'',center:S.lineTags?.[j.id+'|'+i]?.costCenter||''}))});
  return {accounts:(S.coa||[]).map(a=>({code:String(a.code),name:a.name,type:a.type})),fyStart:S.fyStart,partners:names,types,journals:new Map((S.journals||[]).map(j=>[j.code,ERPText.text(j.name)])),
    entries:[...(S.journal||[]).map(j=>entry(j,false)),...(S.jeDrafts||[]).filter(j=>Array.isArray(j.lines)&&j.date).map(j=>entry(j,true))],
    cash:reconciliationAccounts().map(a=>String(a.code)),receivable:['1200','1210','2290'],payable:[...payableCodes(),'1450'],vatOut:vatLedgerCodes('output'),vatIn:vatLedgerCodes('input')};
}
function rcOptions(k,st){const E=RC_ENGINE[k];
  return {from:E.from?st.from:'',to:st.to,moves:st.moves,sort:E.sort?st.sort:'date',display:E.display?st.display:'all',center:st.center,initial:E.initial==='on'||(E.initial?st.initial:false),byPartner:E.byPartner==='on'||!!st.byPartner,compare:st.compare,
    accounts:E.accounts?st.accounts:[],partners:E.partners?st.partners:[],ptype:E.ptype?st.ptype:'',journals:st.journals,lang:ERPText.language};}
const rcReport=(k=rep.type,st=rcState(k))=>ReportEngine.run(k,rcData(),rcOptions(k,st));
function rcTable(r,q){
  const n=v=>typeof v==='number'?fmt(v/100):esc(v),num=r.cols.map(c=>c[2]);
  let rows=r.rows;
  // A search keeps the matching lines; opening balances, totals and closing balances stay those of the ledger.
  if(q){const hit=x=>x.c.join(' ').toLowerCase().includes(q);const keep=[];let block=[];for(const x of rows){if(x.k==='head')block=[x];else if(x.k==='total'){if(block.some(y=>y.k==='line'))keep.push(...block.filter((y,i)=>y.k!=='partner'||block[i+1]?.k==='line'),x);block=[];}else if(x.k==='grand')keep.push(x);else if(x.k!=='line'||hit(x))block.push(x);}rows=keep;}
  const cell=(x,v,i)=>x.entry&&i===1?`<button type="button" class="reg-link" data-entry="${esc(x.entry)}" onclick="rcOpenEntry(this.dataset.entry)"><bdi>${esc(v)}</bdi></button>${x.draft?` <small>${esc(rcT('draft','مسودة'))}</small>`:''}`
    :x.account&&i===0&&v?`<button type="button" class="reg-link" data-account="${esc(x.account)}" onclick="rptDrill(this.dataset.account)">${n(v)}</button>`:n(v);
  if(!rows.some(x=>!['section','grand'].includes(x.k)))return `<p class="muted">${esc(rcT('No entries for these filters.','لا توجد قيود لهذه الفلاتر.'))}</p>`;
  return `<div class="regscroll"><table class="od-table rc-table" data-rc="${rep.type}"><thead><tr>${r.cols.map(c=>`<th${c[2]?' class="n"':''}>${esc(rcT(c[0],c[1]))}</th>`).join('')}</tr></thead><tbody>${rows.map(x=>{
    // A title or a total takes the text columns; the amounts stay under their headings.
    const wide=x.k==='section'?r.cols.length:x.c[1]===''&&['head','partner','total','grand'].includes(x.k)?Math.max(1,num.findIndex(Boolean)):1;
    return `<tr class="rc-${x.k}"><td${wide>1?` colspan="${wide}"`:''}>${cell(x,x.c[0],0)}</td>${x.c.slice(wide).map((v,i)=>`<td${num[i+wide]?' class="n"':''}>${cell(x,v,i+wide)}</td>`).join('')}</tr>`;}).join('')}</tbody></table></div>`;
}
// Opens the document behind an entry (invoice, bill, credit note, payment), or the entry itself.
function rcOpenEntry(id){
  const inv=(S.invoices||[]).find(d=>d.jeId===id||d.cogsJeId===id),find=(list,key='jeId')=>(list||[]).find(d=>d[key]===id);
  const hit=[['inv',inv],['cnl',find(S.creditNotes)||find(S.creditNotes,'cogsJeId')],['bill',find(S.bills)],...['payin','payout'].map(r=>[r,(S.payments||[]).find(p=>p.jeId===id&&p.kind===(r==='payin'?'in':'out'))])].find(([r,d])=>d&&canView(r));
  const [route,doc]=hit||['je',{id}];go(route,'accounting');avOpen(route,doc.id);
}
/* The ledger of one account, opened from an account in another report, for the same dates and entries. */
function rptDrill(code){
  const st=rep.type!=='gl'&&RC_ENGINE[rep.type]&&view==='rep'?rcState():null;
  rcUi.per.gl={...rcDefaults('gl'),...(st?{moves:st.moves,center:st.center,journals:st.journals,to:st.to,from:RC_ENGINE[rep.type].from?st.from:ReportEngine.yearStart(st.to,S.fyStart)}:{}),accounts:[String(code)]};
  rcUi.shown.gl=true;rep.type='gl';rcShow({home:false,win:false,form:null,error:''});
}

/* ---- the other reports: the existing functions, with the ledger they read narrowed by the filters ---- */
function rcOther(k,st){
  const keep={journal:S.journal,invoices:S.invoices,bills:S.bills},P=st.partners,from=st.from,to=st.to;
  try{
    if(st.moves==='all')S.journal=[...S.journal,...(S.jeDrafts||[]).filter(d=>Array.isArray(d.lines)&&d.date)];
    if(P.length&&k==='ar')S.invoices=keep.invoices.filter(i=>P.includes(i.customerId));
    if(P.length&&k==='ap')S.bills=keep.bills.filter(b=>P.includes(b.supplierId));
    if(k==='ar'||k==='ap')return rAging(k==='ar',to);
    if(k==='util')return rUtil(from,to);
    if(k==='cashforecast')return finCashForecast();
    // Period A is the year before, period B the chosen period, so a rise shows as a plus.
    finCompareState={aFrom:ReportEngine.yearBefore(from),aTo:ReportEngine.yearBefore(to),bFrom:from,bTo:to};return vFinCompare();
  }finally{Object.assign(S,keep);}
}

/* ---- the report on the page ---- */
function rcNotes(k,st){
  const E=RC_ENGINE[k],out=[st.moves==='all'?rcT('All entries, with drafts','كل القيود مع المسودات'):rcT('Posted entries','القيود المرحّلة')];
  if(!E)return RC_OTHER[k].moves?out:[];
  if(st.center)out.push(rcT('Cost center: ','مركز التكلفة: ')+((S.costCenters||[]).find(x=>x.id===st.center)?.name||st.center));
  if(E.accounts&&st.accounts.length)out.push(rcT('Accounts: ','الحسابات: ')+st.accounts.join(', '));
  if(E.partners&&st.partners.length)out.push(rcT('Partners: ','الأطراف: ')+st.partners.map(id=>[...(S.customers||[]),...(S.suppliers||[])].find(p=>p.id===id)?.name||id).join(', '));
  if(st.journals)out.push(rcT('Journals: ','الدفاتر: ')+st.journals.join(', '));
  if(st.center||st.journals||E.accounts&&st.accounts.length||E.partners&&st.partners.length)out.push(rcT('Totals cover this selection only','الإجماليات لهذا الاختيار فقط'));
  return out;
}
function rcPeriodText(){const k=rep.type,st=rcState(),c=RC_ENGINE[k]||RC_OTHER[k]||{};return c.from?st.from+' — '+st.to:rcT('As of','حتى')+' '+st.to;}
function rcResult(){
  const k=rep.type,st=rcState(k),notes=rcNotes(k,st);let body='',kpis='';
  try{
    if(RC_ENGINE[k]){const r=rcReport(k,st);body=rcTable(r,k==='gl'?String(st.q||'').trim().toLowerCase():'');kpis=r.kpis.map(([en,ar,v])=>`<div><small>${esc(rcT(en,ar))}</small><b>${fmt(v/100)}</b></div>`).join('');
      if(r.check===false&&!st.center)body=`<p class="ex-msg ex-bad" role="alert">${esc(rcT('This report does not balance. Check the journal entries before using it.','هذا التقرير غير متوازن. راجع القيود قبل استخدامه.'))}</p>`+body;}
    else body=rcOther(k,st);
  }catch(e){body=`<p class="ex-msg ex-bad" role="alert">${esc(e.message)}</p>`;}
  return `<section class="card rc-result" id="rcResult"><p class="muted rc-sub"><bdi>${esc(rcPeriodText())}</bdi>${notes.map(n=>' · '+esc(n)).join('')}</p>
    ${kpis?`<div class="ex-flow rc-kpis">${kpis}</div>`:''}<div class="rc-body">${body}</div></section>`;
}
/* The report as it is on the screen, without its controls; links to entries stay as text. */
function rcExportBody(){
  const el=document.querySelector('#rcResult .rc-body');if(!el)return null;
  const body=el.cloneNode(true);
  body.querySelectorAll('.reg-link').forEach(x=>x.replaceWith(x.textContent));
  body.querySelectorAll('button,.noprint,input,select,form').forEach(x=>x.remove());
  return body;
}
/* Print PDF: A4 landscape with the company header, opened in the print window. */
function rcPrint(){
  const body=rcExportBody();if(!body)return;
  const w=window.open('','_blank');if(!w)return toast(rcT('Allow pop-ups to print','اسمح بالنوافذ المنبثقة للطباعة'),true);
  const o=soaSeller(),kpis=document.querySelector('#rcResult .rc-kpis'),rtl=document.documentElement.dir==='rtl',notes=RC_ENGINE[rep.type]||RC_OTHER[rep.type]?rcNotes(rep.type,rcState()):[];
  const fonts=SOA_FONTS.map(f=>`@font-face{font-family:'${f[0]}';font-weight:${f[1]};src:url(data:font/woff2;base64,${f[2]}) format('woff2')}`).join('');
  w.document.write(sumouSheet(`<!doctype html><html lang="${rtl?'ar':'en'}" dir="${rtl?'rtl':'ltr'}"><head><meta charset="utf-8"><title>${esc(rcName(rep.type))} ${esc(rcPeriodText())}</title><style>${fonts}
    ${letterheadSource()==='builtin'?'header>div>*{display:none}':''}
    @page{size:A4 landscape;margin:10mm 10mm 14mm;@bottom-right{content:"Page " counter(page) " of " counter(pages);font:9px Roboto,Arial,sans-serif;color:#1b2430}@bottom-left{content:"${String(o.nameEn||'').replace(/["\\<]/g,'')}";font:9px Roboto,Arial,sans-serif;color:#1b2430}}
    *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;font:11px/1.4 Roboto,'Noto Sans Arabic',Arial,sans-serif;color:#1b2430}
    header{display:flex;justify-content:space-between;align-items:center;gap:20px;border-bottom:1.5px solid #f47206;padding-bottom:8px;margin-bottom:10px}header>div{display:flex;gap:14px;align-items:center}header img{width:130px}
    h1{margin:0;font-size:20px;color:#062e63;text-align:end}h2{margin:0;font-size:13px;color:#062e63}h3{margin:12px 0 4px;font-size:12px;color:#062e63}p{margin:2px 0}header>section{text-align:end}
    table{width:100%;border-collapse:collapse;margin:6px 0}thead{display:table-header-group}tr{break-inside:avoid}th{background:#062e63;color:#fff;font-weight:500;text-align:start;padding:5px 6px}td{border-bottom:1px solid #d5dce6;padding:4px 6px;text-align:start;vertical-align:top;overflow-wrap:anywhere}
    .n{text-align:end;white-space:nowrap;font-variant-numeric:tabular-nums}.tot td,.rc-total td,.rc-grand td{font-weight:700;color:#062e63}.rc-section td{font-weight:700;color:#fff;background:#38557d;break-after:avoid}.rc-head td{background:#e8edf4;font-weight:700;color:#062e63;break-after:avoid}.rc-partner td{font-style:italic;color:#38557d;break-after:avoid}.rc-partner td:first-child{padding-inline-start:18px}.rc-grand td{border-top:1.5px solid #062e63}
    .rc-kpis{display:flex;gap:22px;flex-wrap:wrap;margin-bottom:6px}.rc-kpis small{display:block;color:#5b6b7c}
    .bar{display:flex;justify-content:center;padding:8px;background:#e8edf4;margin-bottom:10px}.bar button{border:0;background:#062e63;color:#fff;padding:9px 18px;border-radius:5px;cursor:pointer}@media print{.bar{display:none}}
    </style></head><body><div class="bar"><button onclick="window.print()">Print / Save as PDF · طباعة / حفظ PDF</button></div>
    <header><div>${o.logo?`<img alt="" src="${esc(o.logo)}">`:''}<section style="text-align:start"><h2>${esc(o.nameEn||'')}</h2><h2 lang="ar" dir="rtl" style="text-align:left">${esc(o.nameAr||'')}</h2><p>C.R. No.: ${esc(o.cr||'')}${o.email?' · '+esc(o.email):''}</p></section></div><section><h1>${esc(rcName(rep.type))}</h1><p>${esc(rcPeriodText())}</p><p>${notes.map(esc).join(' · ')}</p></section></header>
    ${kpis?`<div class="rc-kpis">${kpis.innerHTML}</div>`:''}${body.innerHTML}<script>document.fonts.ready.then(function(){window.focus();window.print()})<\/script></body></html>`));
  w.document.close();
}
/* Export XLSX: what the PDF shows, with amounts as numbers. */
const rxlValue=el=>{const t=el.textContent.replace(/\s+/g,' ').trim(),plain=t.replace(/,/g,'');return (el.classList.contains('n')||/^-?[\d,]+\.\d\d$/.test(t))&&/^-?\d+(\.\d+)?$/.test(plain)?Number(plain):t;};
function rcExcel(){
  const body=rcExportBody();if(!body)return;
  const rows=[],figures=list=>{if(!list.length)return;rows.push({k:'kl',c:list.map(e=>e[0])},{k:'kv',c:list.map(e=>e[1])},{k:'gap',c:[]});};
  const figure=d=>{const l=d.querySelector('small,.l'),v=d.querySelector('b,.v');return l&&v?[l.textContent.trim(),rxlValue(Object.assign(v.cloneNode(true),{className:'n'}))]:null;};
  figures([...document.querySelectorAll('#rcResult .rc-kpis>div')].map(figure).filter(Boolean));
  figures([...body.querySelectorAll('.kpi')].map(figure).filter(Boolean));
  const K={'rc-section':'sec','rc-head':'head','rc-partner':'partner','rc-total':'tot','rc-grand':'grand',tot:'tot'};
  for(const el of body.querySelectorAll('h3,h4,p,tr')){
    if(el.tagName!=='TR'){if(el.closest('tr,.kpi'))continue;const t=el.textContent.trim();if(t)rows.push({k:'label',c:[t]});continue;}
    const cells=[...el.children];
    const kind=cells.every(td=>td.tagName==='TH')?'hdr':Object.entries(K).find(([c])=>el.classList.contains(c))?.[1]||(/^total\b/i.test(cells[0]?.textContent.trim()||'')?'tot':'');
    if(kind==='hdr'&&rows.length&&rows.at(-1).k!=='gap'&&rows.at(-1).k!=='label')rows.push({k:'gap',c:[]});
    const c=cells.map(rxlValue);
    rows.push({k:kind,c,whole:cells.map((td,i)=>typeof c[i]==='number'&&!td.textContent.includes('.')?i:-1).filter(i=>i>=0),span:cells.map(td=>td.colSpan||1)});
  }
  const en=RC_LIST.find(r=>r[0]===rep.type)?.[1]||'Report',st=rcState(),c=RC_ENGINE[rep.type]||RC_OTHER[rep.type]||{};
  reportXlsx(`${en} ${c.from?st.from+' ':''}${st.to}.xlsx`,[{name:en,title:rcName(rep.type),sub:[rcPeriodText(),rcNotes(rep.type,rcState()).join(' · ')],rows}]);
}

/* ---- the screen ---- */
const rcHomeHtml=()=>`<div class="rc"><div class="rc-head"><h2>${esc(rcT('Accounting reports','تقارير المحاسبة'))}</h2></div><div class="rc-home">${RC_GROUPS.map(([en,ar,items])=>`<section class="card"><h3>${esc(rcT(en,ar))}</h3>${items.map(([v,a,b])=>`<button type="button" class="ghost rc-open" data-report="${v}" onclick="rcPick('${v}')">${esc(rcT(a,b))}<span aria-hidden="true">›</span></button>`).join('')}</section>`).join('')}</div></div>`;
function vReportingCenter(){
  if(!RC_LIST.some(r=>r[0]===rep.type))rep.type='tb';
  const k=rep.type;
  if(rcUi.home)return rcHomeHtml()+(rcUi.win?rcWindow():'');
  // A report opened for the first time asks for its filters.
  if(!rcOwn(k)&&!rcUi.shown[k]&&!rcUi.win){rcUi.win=true;rcUi.form=JSON.parse(JSON.stringify(rcState(k)));}
  const actions=rcOwn(k)?(k==='soa'?`<button type="button" class="ghost" onclick="rcReset()">${esc(rcT('Reset Defaults','استعادة الافتراضي'))}</button>`:''):rcUi.shown[k]?`<button type="button" class="ghost" data-rc-filters onclick="rcFilters()">${esc(rcT('Filters','الفلاتر'))}</button><button type="button" data-rc-print onclick="rcPrint()">${esc(rcT('Print PDF','طباعة PDF'))}</button><button type="button" class="ghost" data-rc-excel onclick="rcExcel()">${esc(rcT('Export XLSX','تصدير XLSX'))}</button>`:'';
  const body=k==='soa'?soaScreen():k==='vat'?(typeof VIEWS.vatr==='function'?VIEWS.vatr():''):rcUi.shown[k]?rcResult():'';
  return `<div class="rc"><div class="rc-head"><h2>${esc(rcName(k))}</h2><div class="rc-tools noprint"><button type="button" class="ghost" data-rc-home onclick="rcHome()">${esc(rcT('All reports','كل التقارير'))}</button>${actions}</div></div>${body}</div>${rcUi.win?rcWindow():''}`;
}
if(typeof VIEWS!=='undefined'){
  VIEWS.rep=vReportingCenter;
  // The former addresses of the ledger reports open the same report here.
  for(const route of Object.keys(RC_ALIAS))VIEWS[route]=()=>{rep.type=RC_ALIAS[route];return vReportingCenter();};
}
if(typeof go==='function'){const rcGoBase=go;go=function(v,w){
  if(RC_ALIAS[v])rep.type=RC_ALIAS[v];
  Object.assign(rcUi,{home:false,win:false,form:null,error:''},v==='rep'&&rcUi.next||{});rcUi.next=null;return rcGoBase.apply(this,arguments);};}
// The reports have their own quick dates and export buttons; the general table tools stay off this screen.
if(typeof ST_SKIP_VIEWS!=='undefined')['rep',...Object.keys(RC_ALIAS)].forEach(v=>ST_SKIP_VIEWS.add(v));
