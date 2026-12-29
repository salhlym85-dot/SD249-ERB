/* Data by year (Settings › Company & data) and the read-only history view.
   The server moves the finished records of a closed year into a separate archive
   (server/year-archive.js). Here the administrator previews and runs that move, and any user
   can open the archived years read-only: the archives are merged back in memory, so every
   screen, report and printout works for those years, and nothing can be saved. */
const YA_LIMIT=12*1024*1024;
const yaT=(en,ar)=>ERPText.language==='ar'?ar:en;
const yaAdmin=()=>window.ERPCloud?.active&&ERPCloud.state.user?.role==='admin';
let yaState={preview:null,year:'',busy:false,error:''};
// Size of the company data. Measured once per saved revision on the cloud (the saved copy matches the screen), as
// serialising several megabytes on every visit to Settings was slow.
const yaSizes=new WeakMap();
const yaBytes=()=>{try{const saved=window.ERPCloud?.active?ERPCloud.state.lastLocal:null;if(saved&&yaSizes.has(saved))return yaSizes.get(saved);
  const n=new Blob([JSON.stringify(S)]).size;if(saved)yaSizes.set(saved,n);return n;}catch{return 0;}};
const yaMb=n=>(n/1048576).toFixed(n<1048576?2:1)+' MB';
async function yaCall(route,method='GET',body){
  const r=await fetch('api/'+route,{method,credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-ERP':'1'},...(body?{body:JSON.stringify(body)}:{})});
  let b={};try{b=await r.json();}catch{}
  if(!r.ok)throw Object.assign(Error(b.error||('HTTP '+r.status)),{status:r.status,issues:b.issues});
  return b;
}
function yaCandidates(){
  const years=new Set();const now=+today().slice(0,4);
  for(const e of S.journal||[])if(/^\d{4}/.test(e.date||''))years.add(+e.date.slice(0,4));
  const done=Math.max(0,...(S.archivedYears||[]).map(x=>x.year));
  return [...years].filter(y=>y<now&&y>done).sort((a,b)=>b-a);
}
function yearArchiveCard(){
  if(!window.ERPCloud?.active)return '';
  const list=(S.archivedYears||[]).slice().sort((a,b)=>b.year-a.year),bytes=yaBytes(),pct=Math.min(100,Math.round(bytes/YA_LIMIT*100));
  const latest=list[0]?.year;
  const sum=o=>Object.values(o||{}).reduce((s,n)=>s+n,0);
  const rows=list.map(x=>`<tr><td><b>${x.year}</b></td><td>${esc(x.through)}</td><td>${esc(String(x.archivedAt||'').slice(0,10))} · ${esc(x.archivedBy||'')}</td><td class="n">${sum(x.counts)}</td><td class="n">${yaMb(Math.max(0,(x.liveBytesBefore||0)-(x.liveBytesAfter||0)))}</td>
    <td class="inline"><button type="button" class="ghost" data-ya-open="${x.year}" onclick="yaOpen(${x.year})">${yaT('Open read-only','عرض للقراءة فقط')}</button>${yaAdmin()?`<button type="button" class="ghost" onclick="yaDownload(${x.year})">${yaT('Download','تنزيل')}</button>`:''}${yaAdmin()&&x.year===latest?`<button type="button" class="ghost" onclick="yaRestore(${x.year})">${yaT('Restore to live data','إعادة إلى البيانات الحالية')}</button>`:''}</td></tr>`).join('');
  const cands=yaCandidates(),lock=S.settings?.lockDate||'';
  const p=yaState.preview;
  const counts=o=>Object.entries(o||{}).filter(([,n])=>n).map(([k,n])=>`<li>${esc(yaLabel(k))}: <b>${n}</b></li>`).join('')||'<li>—</li>';
  const form=yaAdmin()?`<h4 style="margin:14px 0 6px">${yaT('Archive a closed year','أرشفة سنة مقفلة')}</h4>
    <p class="muted">${yaT('Finished records dated on or before 31 December of the chosen year move to its archive: paid invoices and bills, their payments, completed orders, evidence and their journal entries. Anything still open stays here. One summary entry keeps every account and partner balance unchanged. Lock the period through that date first.','تنتقل السجلات المنتهية المؤرخة حتى 31 ديسمبر من السنة المختارة إلى أرشيفها: الفواتير المسددة وفواتير الموردين ومدفوعاتها، والأوامر المكتملة، والإثباتات، وقيودها. كل ما هو مفتوح يبقى هنا. قيد ملخص واحد يُبقي رصيد كل حساب وطرف كما هو. أقفل الفترة حتى ذلك التاريخ أولاً.')}</p>
    ${cands.length?`<div class="bar"><label>${yaT('Year','السنة')}<select id="yaYear" onchange="yaState={preview:null,year:this.value,busy:false,error:''};render()">${cands.map(y=>`<option value="${y}" ${String(y)===String(yaState.year)?'selected':''}>${y}</option>`).join('')}</select></label>
      <span class="muted">${yaT('Global lock date','تاريخ الإقفال العام')}: <b>${esc(lock||yaT('not set','غير محدد'))}</b></span>
      <button type="button" class="ghost" ${yaState.busy?'disabled':''} onclick="yaPreview()">${yaT('Preview','معاينة')}</button></div>`
      :`<p class="muted">${yaT('No earlier year is left to archive.','لا توجد سنة سابقة متبقية للأرشفة.')}</p>`}
    ${yaState.error?`<div class="banner" data-ya-error>${esc(yaState.error)}</div>`:''}
    ${p?`<div class="card" data-ya-preview style="margin-top:8px"><b>${yaT('Year','السنة')} ${p.year} · ${yaT('through','حتى')} ${esc(p.through)}</b>
      <div class="grid" style="margin-top:6px"><div><div class="muted">${yaT('Moves to the archive','ينتقل إلى الأرشيف')}</div><ul>${counts(p.counts)}</ul></div>
      <div><div class="muted">${yaT('Stays live (still open or linked to open records)','يبقى حالياً (مفتوح أو مرتبط بسجلات مفتوحة)')}</div><ul>${counts(p.kept)}</ul></div></div>
      <p>${yaT('Live data','البيانات الحالية')}: <b>${yaMb(p.liveBytesBefore)}</b> → <b>${yaMb(p.liveBytesAfter)}</b></p>
      <div class="actions"><button type="button" ${yaState.busy?'disabled':''} onclick="yaArchive(${p.year})">${yaT('Archive year','أرشفة السنة')} ${p.year}</button></div></div>`:''}`:'';
  return `<div class="card" id="year-archive"><h3>${yaT('Data by year','البيانات حسب السنة')}</h3>
    <p class="muted">${yaT('The free hosting keeps up to 12 MB of live company data. Archived years are stored separately and can be opened read-only at any time. The company backup holds the live data only: download each archived year with your backups.','تحتفظ الاستضافة المجانية بما يصل إلى 12 ميغابايت من بيانات الشركة الحالية. تُخزَّن السنوات المؤرشفة منفصلة ويمكن عرضها للقراءة فقط في أي وقت. النسخة الاحتياطية للشركة تحتوي البيانات الحالية فقط: نزّل كل سنة مؤرشفة مع نسخك الاحتياطية.')}</p>
    <div data-ya-usage style="margin:6px 0 10px"><div class="muted">${yaT('Live data in use','البيانات الحالية المستخدمة')}: <b>${yaMb(bytes)}</b> / 12 MB (${pct}%)</div>
      <div style="height:8px;border-radius:6px;background:#e6ebf0;overflow:hidden;margin-top:4px"><div style="height:100%;width:${pct}%;background:${pct>80?'#b42318':pct>60?'#b54708':'#1f7a4d'}"></div></div></div>
    ${list.length?`<table><tr><th>${yaT('Year','السنة')}</th><th>${yaT('Through','حتى')}</th><th>${yaT('Archived','تاريخ الأرشفة')}</th><th class="n">${yaT('Records','السجلات')}</th><th class="n">${yaT('Freed','المساحة المحررة')}</th><th></th></tr>${rows}</table>`:`<p class="muted">${yaT('No year has been archived yet.','لم تُؤرشف أي سنة بعد.')}</p>`}
    ${form}</div>`;
}
const YA_LABELS={journal:['Journal entries','قيود اليومية'],invoices:['Customer invoices','فواتير العملاء'],creditNotes:['Credit notes','الإشعارات الدائنة'],bills:['Vendor bills','فواتير الموردين'],payments:['Receipts and payments','سندات القبض والصرف'],advanceApplications:['Advance applications','تطبيقات الدفعات المقدمة'],advanceRefunds:['Advance refunds','استردادات الدفعات المقدمة'],invAttachments:['Invoice attachments','مرفقات الفواتير'],billAttachments:['Bill attachments','مرفقات فواتير الموردين'],quotations:['Quotations','عروض الأسعار'],customerPos:['Customer POs','أوامر شراء العملاء'],salesOrders:['Sales orders','أوامر البيع'],deliveryNotes:['Delivery notes','إشعارات التسليم'],customerTimesheets:['Customer timesheets','ساعات عمل العملاء'],purchaseOrders:['Purchase orders','أوامر الشراء'],poReceipts:['Goods receipts','استلام البضاعة'],supplierTimesheets:['Supplier timesheets','ساعات عمل الموردين'],rfqs:['RFQs','طلبات عروض الأسعار'],purchaseRequests:['Purchase requests','طلبات الشراء'],payRequests:['Payment requests','طلبات الدفع'],logs:['Equipment logs','سجلات تشغيل المعدات'],audit:['Activity log entries','أحداث سجل النشاط']};
const yaLabel=k=>{const l=YA_LABELS[k];return l?yaT(l[0],l[1]):k;};
async function yaPreview(){
  const year=document.getElementById('yaYear')?.value||yaState.year;
  yaState={preview:null,year,busy:true,error:''};render();
  try{const r=await yaCall('years/'+year+'/preview');yaState={preview:r.entry,year,busy:false,error:''};}
  catch(e){yaState={preview:null,year,busy:false,error:e.message};}
  render();setTimeout(()=>document.getElementById('year-archive')?.scrollIntoView({block:'start'}),30);
}
async function yaArchive(year){
  if(ERPCloud.state.pending||ERPCloud.state.sending||ERPCloud.state.conflict)return toast(yaT('Wait until all changes are saved.','انتظر حتى تُحفظ كل التغييرات.'),true);
  if(!confirm(yaT(`Archive ${year}? Finished records through 31 December ${year} move to the year archive. You can open them read-only or restore them later.`,`أرشفة ${year}؟ تنتقل السجلات المنتهية حتى 31 ديسمبر ${year} إلى أرشيف السنة، ويمكنك عرضها للقراءة فقط أو إعادتها لاحقاً.`)))return;
  yaState={...yaState,busy:true,error:''};render();
  try{await yaCall('years/'+year+'/archive','POST',{baseRev:ERPCloud.state.rev});location.reload();}
  catch(e){yaState={...yaState,busy:false,error:e.message};render();}
}
async function yaRestore(year){
  if(ERPCloud.state.pending||ERPCloud.state.sending||ERPCloud.state.conflict)return toast(yaT('Wait until all changes are saved.','انتظر حتى تُحفظ كل التغييرات.'),true);
  if(!confirm(yaT(`Restore ${year} to the live data? Its records return and the summary entry is removed.`,`إعادة ${year} إلى البيانات الحالية؟ تعود سجلاتها ويُحذف القيد الملخص.`)))return;
  try{await yaCall('years/'+year+'/restore','POST',{baseRev:ERPCloud.state.rev});location.reload();}catch(e){toast(e.message,true);}
}
async function yaDownload(year){
  try{const a=await yaCall('years/'+year);saveFile(`sumou-year-${year}-archive.json`,new Blob([JSON.stringify(a)],{type:'application/json'}));}catch(e){toast(e.message,true);}
}

/* ---- read-only history view ---- */
function yaMerge(live,archives){
  const view=JSON.parse(JSON.stringify(live));
  for(const a of [...archives].sort((x,y)=>y.year-x.year)){
    for(const [k,rows] of Object.entries(a.collections||{})){const have=new Set((view[k]||[]).map(r=>r?.id));view[k]=[...rows.filter(r=>!have.has(r?.id)),...(view[k]||[])];}
    if(a.summaryJeId)view.journal=(view.journal||[]).filter(e=>e?.id!==a.summaryJeId);
    if(Array.isArray(a.audit)&&a.audit.length)view.audit=[...a.audit,...(view.audit||[])];
    if(a.lineTags)view.lineTags={...a.lineTags,...(view.lineTags||{})};
  }
  view.archivedYears=(view.archivedYears||[]).filter(x=>!archives.some(a=>a.year===x.year));
  return view;
}
async function yaOpen(year){
  if(window.__yearView)return;
  if(ERPCloud.state.pending||ERPCloud.state.sending)return toast(yaT('Wait until all changes are saved.','انتظر حتى تُحفظ كل التغييرات.'),true);
  const years=(S.archivedYears||[]).map(x=>x.year).filter(y=>y>=year);
  try{
    toast(yaT('Opening archived years…','جارٍ فتح السنوات المؤرشفة…'));
    const archives=[];for(const y of years)archives.push(await yaCall('years/'+y));
    const live=S;S=yaMerge(live,archives);
    const commit=commitStorage;
    commitStorage=function(){throw Error(yaT('Archived years are read-only. Close the history view to continue working.','السنوات المؤرشفة للقراءة فقط. أغلق عرض السجل التاريخي لمتابعة العمل.'));};
    window.__yearView={year,live,commit,years};
    go('dash');toast(yaT('History view: read-only','عرض السجل التاريخي: للقراءة فقط'));
  }catch(e){toast(e.message,true);}
}
function yaClose(){
  const v=window.__yearView;if(!v)return;
  S=v.live;commitStorage=v.commit;window.__yearView=null;render();
}
function yaBanner(){
  const app=document.getElementById('app');if(!app)return;
  app.querySelector('[data-ya-banner]')?.remove();
  const v=window.__yearView;
  let html='';
  if(v)html=`<div class="banner" data-ya-banner style="background:#fff4e5;border-color:#f0b34a"><b>${yaT('History view (read-only)','عرض السجل التاريخي (للقراءة فقط)')}</b> · ${yaT('Includes archived years','يشمل السنوات المؤرشفة')} ${v.years.join(', ')}. ${yaT('Nothing can be saved here.','لا يمكن حفظ أي شيء هنا.')} <button type="button" onclick="yaClose()">${yaT('Back to live data','العودة إلى البيانات الحالية')}</button></div>`;
  else if((S.archivedYears||[]).length&&['tbw','pl','bsh','glr','gll','arg','apg','vatr','stm','fincompare','je','inv','bill','vouch'].includes(view)){
    const latest=S.archivedYears.reduce((a,b)=>a.year>b.year?a:b);
    html=`<div class="banner" data-ya-banner>${yaT('Finished records through','السجلات المنتهية حتى')} <b>${esc(latest.through)}</b> ${yaT('are archived; balances are kept in one summary entry per year.','مؤرشفة، والأرصدة محفوظة في قيد ملخص لكل سنة.')} <button type="button" class="ghost" onclick="yaOpen(${Math.min(...S.archivedYears.map(x=>x.year))})">${yaT('Open archived years','عرض السنوات المؤرشفة')}</button></div>`;
  }
  if(html)app.insertAdjacentHTML('afterbegin',html);
}
if(typeof MutationObserver==='function'&&typeof document!=='undefined'){
  const yaStart=()=>{const app=document.getElementById('app');if(!app)return;new MutationObserver(r=>{if(r.some(x=>x.target===app&&[...x.addedNodes].some(n=>!(n.nodeType===1&&n.hasAttribute('data-ya-banner')))))yaBanner();}).observe(app,{childList:true});};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',yaStart);else yaStart();
}
if(typeof VIEWS!=='undefined'&&VIEWS.set){const yaSetBase=VIEWS.set;VIEWS.set=function(){return yaSetBase()+yearArchiveCard();};}
