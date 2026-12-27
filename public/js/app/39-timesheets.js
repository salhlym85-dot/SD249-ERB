'use strict';
/* Supplier timesheets in the record window of the sales invoice (the shared avList / avSheet component).
   List without an action column: New, CSV for Excel, Print list, Company stamp and signature; search by number or
   supplier, month and supplier filters; record count, overtime and total hours over all filtered results.
   Record: Draft -> Approved -> Signed (owner's decision, 22 Dec 2026). The Review step is no longer used (older
   "review" records show as Draft and can be approved). Signing makes the signed copy from the company stamp and
   signature, keeps its fingerprint as the reference, and only then saves "Signed". A signed timesheet is locked
   (no edit, delete or PO re-link); an administrator can cancel the signature with a written reason, which returns it
   to Approved. Create and edit use the existing timesheet form; linking a PO uses the existing allocation card. */
const tsT=(en,ar)=>ERPText.language==='ar'?ar:en;
const tsSigned=t=>!!t?.signed?.digest;
const tsPhase=t=>tsSigned(t)?'signed':docStatus(t)==='approved'?'approved':'draft';
const TS_ST={draft:['Draft','مسودة','grey'],approved:['Approved','معتمد','blue'],signed:['Signed','موقّع','ok']};
function tsHours(t){let reg=0,ot=0;for(const r of t.rows||[]){const h=tsxRowData(t,r),z=tsxTotals(h.regular,h.overtime);reg+=z.regular;ot+=z.ot;}return {reg:stsR(reg),ot:stsR(ot),total:stsR(reg+ot)};}
const tsH=v=>stsR(v).toFixed(2);
const tsCfg={
  title:['Timesheets','التايم شيت'],empty:['No timesheets match.','لا توجد تايم شيت مطابقة.'],section:'supplierTimesheets',
  rows:()=>stsList().slice().reverse().map(t=>({id:t.id,rec:t})),
  status:r=>TS_ST[tsPhase(r.rec)],
  text:r=>[r.rec.no,supName(r.rec.supplierId),r.rec.poNo].join(' '),
  filterFn:(r,s)=>(!s.month||r.rec.month===s.month)&&(!s.supplier||r.rec.supplierId===s.supplier),
  filters:s=>`<input type="month" class="av-filter" aria-label="${esc(tsT('Month','الشهر'))}" value="${esc(s.month||'')}" onchange="avState('sts').month=this.value;avState('sts').page=0;render()">
    <select class="av-filter" aria-label="${esc(tsT('Supplier','المورد'))}" onchange="avState('sts').supplier=this.value;avState('sts').page=0;render()"><option value="">${esc(tsT('All suppliers','كل الموردين'))}</option>${(S.suppliers||[]).map(x=>`<option value="${esc(x.id)}" ${s.supplier===x.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select>`,
  summary:rows=>{let ot=0,total=0;for(const r of rows){const h=tsHours(r.rec);ot+=h.ot;total+=h.total;}
    return `<div class="ex-flow ts-sum"><div><b>${rows.length}</b><span>${esc(tsT('Timesheets','سجلات'))}</span></div><div><b>${tsH(ot)}</b><span>${esc(tsT('Overtime hours','الساعات الإضافية'))}</span></div><div><b>${tsH(total)}</b><span>${esc(tsT('Total hours','إجمالي الساعات'))}</span></div></div>`;},
  toolbar:()=>[tsxWritable()?`<button type="button" onclick="tsNew()">${esc(tsT('New','جديد'))}</button>`:'',`<button type="button" class="ghost" onclick="tsCsv()">${esc(tsT('Export CSV (Excel)','تصدير CSV (Excel)'))}</button>`,`<button type="button" class="ghost" onclick="tsPrintList()">${esc(tsT('Print list','طباعة القائمة'))}</button>`,tsxAdmin()?`<button type="button" class="ghost" onclick="tsxOpenApprovalSettings()">${esc(tsT('Manage company stamp & signature','إدارة ختم الشركة والتوقيع'))}</button>`:''].join(''),
  cols:[['Document no.','رقم المستند',r=>`<b>${esc(r.rec.no)}</b>${r.rec.billId?`<small class="tsx-billed">${esc(tsT('Billed: ','مفوتر: '))}${esc(r.rec.billNo||r.rec.billId)}</small>`:''}`],['Supplier','المورد',r=>esc(supName(r.rec.supplierId))],['Month','الشهر',r=>`<bdi>${esc(r.rec.month||'')}</bdi>`],
    ['Period','الفترة',r=>{const p=tsxPeriod(r.rec);return `<bdi>${esc(p.start)}</bdi> → <bdi>${esc(p.end)}</bdi>`;}],['Type','النوع',r=>stsTypeLabel(r.rec.type)],['Rows','الصفوف',r=>String((r.rec.rows||[]).length),'n'],
    ['Regular','عادي',r=>tsH(tsHours(r.rec).reg),'n'],['Overtime','إضافي',r=>tsH(tsHours(r.rec).ot),'n'],['Total','الإجمالي',r=>`<b>${tsH(tsHours(r.rec).total)}</b>`,'n']]
};
/* ---- list tools: CSV for Excel and printed list, same rows and order as the screen ---- */
const tsListRows=()=>avRows('sts',tsCfg);
const TS_HEAD=()=>[tsT('Document no.','رقم المستند'),tsT('Supplier','المورد'),tsT('Month','الشهر'),tsT('Period','الفترة'),tsT('Type','النوع'),tsT('Rows','الصفوف'),tsT('Regular','عادي'),tsT('Overtime','إضافي'),tsT('Total','الإجمالي'),tsT('Status','الحالة')];
const tsLine=r=>{const t=r.rec,p=tsxPeriod(t),h=tsHours(t);return [t.no,supName(t.supplierId),t.month,`${p.start} - ${p.end}`,ERPText.text(t.type==='mp'?'Manpower':'Equipment'),(t.rows||[]).length,tsH(h.reg),tsH(h.ot),tsH(h.total),tsT(...TS_ST[tsPhase(t)].slice(0,2))];};
function tsCsv(){
  const q=v=>'"'+String(v).replace(/^(?=\s*[=+@-])/,"'").replace(/"/g,'""')+'"';
  const csv='\ufeff'+[TS_HEAD(),...tsListRows().map(tsLine)].map(r=>r.map(q).join(',')).join('\r\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='Timesheets.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function tsPrintList(){
  const rows=tsListRows(),w=window.open('','_blank');if(!w)return toast(tsT('Allow pop-ups to print','اسمح بالنوافذ المنبثقة للطباعة'),true);
  let ot=0,total=0;for(const r of rows){const h=tsHours(r.rec);ot+=h.ot;total+=h.total;}
  w.document.write(sumouSheet(`<!doctype html><html dir="${document.documentElement.dir||'ltr'}"><head><meta charset="utf-8"><title>${esc(tsT('Timesheets','التايم شيت'))}</title><style>body{font:11px Arial;color:#0b2342;margin:20px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #d9e1ea;padding:4px;text-align:start}th{background:#edf3f8}.n{text-align:end}</style></head><body><h2>${esc(S.company?.nameEn||'')} · ${esc(tsT('Timesheets','التايم شيت'))}</h2><p>${rows.length} · ${esc(tsT('Overtime hours','الساعات الإضافية'))} ${tsH(ot)} · ${esc(tsT('Total hours','إجمالي الساعات'))} ${tsH(total)}</p><table><thead><tr>${TS_HEAD().map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+tsLine(r).map((v,i)=>`<td class="${i>=5&&i<=8?'n':''}">${esc(String(v))}</td>`).join('')+'</tr>').join('')}</tbody></table></body></html>`));
  w.document.close();w.focus();w.print?.();
}
/* ---- create and edit use the existing form, inside the window ---- */
// Same fields and checks; the Review step is no longer offered, and Discard returns to the record without writing.
const tsForm=t=>tsxForm(t).replace(/<button value="review">[\s\S]*?<\/button>/,'').replace(`onclick="toggleNew('sts')"`,`onclick="tsDiscard()"`);
function tsNew(){avGuard(()=>{draft.stsEdit='';ui.newOpen.sts=true;avState('sts').open='';render();tsWatchForm();});}
function tsEdit(id){const t=stsList().find(x=>x.id===id);if(!t||tsSigned(t))return toast(tsT('A signed timesheet is locked. Cancel the signature first.','التايم شيت الموقّع مقفل. ألغِ التوقيع أولاً.'),true);editSTS(id);tsWatchForm();}
function tsDiscard(){avDirty=null;draft.stsEdit='';ui.newOpen.sts=false;render();}
// Unsaved edits: Save, Discard or Stay before leaving; discarding restores the saved values without writing.
function tsWatchForm(){
  setTimeout(()=>{const f=document.getElementById('tsxForm');if(!f)return;tsxUpdate(f);
    f.addEventListener('input',()=>{avDirty={save:()=>{const b=f.querySelector('button[type=submit]:not([value=draft])')||f.querySelector('button[type=submit],button:not([type])');f.requestSubmit(b||undefined);return !document.getElementById('tsxForm');},discard:()=>{draft.stsEdit='';ui.newOpen.sts=false;}};},{once:true});},0);
}
/* ---- status: approve, sign, cancel signature ---- */
function tsApprove(id){
  const t=stsList().find(x=>x.id===id);if(!t||tsPhase(t)!=='draft')return;
  if(!tsxAction('approve'))return toast(tsT('Approval permission required.','يلزم صلاحية الاعتماد.'),true);
  if(t.billId)return toast(tsT('Billed timesheet cannot change status.','لا يمكن تغيير حالة تايم شيت مفوتر.'),true);
  try{atomicRun(()=>{t.status='approved';});save();render();toast(tsT('Timesheet approved','اعتُمد التايم شيت'));}catch(e){render();toast(e.message,true);}
}
async function tsDigest(text){const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');}
// The signed copy is made first; "Signed" is saved only when the copy was produced and its reference is kept.
async function tsSign(id){
  const t=stsList().find(x=>x.id===id);if(!t||tsPhase(t)!=='approved')return toast(tsT('Only an approved timesheet can be signed.','لا يُوقّع إلا تايم شيت معتمد.'),true);
  if(!tsxAdmin())return toast(tsT('Purchase approval permission is required to sign.','يلزم صلاحية اعتماد المشتريات للتوقيع.'),true);
  if(ERPCloud.state.pending||ERPCloud.state.sending||ERPCloud.state.offline||ERPCloud.state.conflict)return toast(tsT('Wait until the latest changes are saved.','انتظر حتى تُحفظ آخر التعديلات.'),true);
  let html;
  try{
    const assets=await loadPurchaseApproval('sts',t);
    if(!assets?.signature&&!assets?.stamp)throw Error(tsT('Add the company stamp or signature first; nothing was signed.','أضف ختم الشركة أو التوقيع أولاً؛ لم يُوقّع شيء.'));
    html=stsHtml(t,{signed:true,assets});
    if(!html||html.length<200)throw Error(tsT('The signed copy could not be produced; nothing was signed.','تعذّر إنشاء النسخة الموقّعة؛ لم يُوقّع شيء.'));
  }catch(e){return toast(e.message,true);}
  const digest=await tsDigest(html);
  t.signed={digest,version:String(ERPCloud.state.rev||''),copy:'signed'};delete t.signatureCancel;
  if(save()===false){delete t.signed;return;}
  render();toast(tsT('Timesheet signed; the signed copy reference is saved.','وُقّع التايم شيت وحُفظ مرجع النسخة الموقّعة.'));
}
function tsCancelSignature(id){
  const t=stsList().find(x=>x.id===id);if(!t||!tsSigned(t)||!tsxAdmin())return;
  avPanel('tsCancelSig',`<form onsubmit="return tsCancelSignatureGo(event,'${esc(id)}')"><h3>${esc(tsT('Cancel signature','إلغاء التوقيع'))} · ${esc(t.no)}</h3><p class="muted">${esc(tsT('The timesheet returns to Approved for correction and a new signature.','يعود التايم شيت إلى «معتمد» للتصحيح ثم التوقيع من جديد.'))}</p>
    <label>${esc(tsT('Reason (required)','السبب (مطلوب)'))}<textarea name="reason" rows="2" maxlength="300" required></textarea></label><p class="av-err" data-err></p>
    <div class="actions"><button>${esc(tsT('Cancel signature','إلغاء التوقيع'))}</button><button type="button" class="ghost" onclick="this.closest('.av-panel').remove()">${esc(tsT('Keep signed','إبقاء التوقيع'))}</button></div></form>`);
}
function tsCancelSignatureGo(e,id){
  e.preventDefault();const t=stsList().find(x=>x.id===id),reason=e.target.reason.value.trim();
  if(!reason){e.target.querySelector('[data-err]').textContent=tsT('Enter the reason.','أدخل السبب.');return false;}
  const keep=t.signed;delete t.signed;t.signatureCancel={reason};
  if(save()===false){t.signed=keep;delete t.signatureCancel;return false;}
  render();toast(tsT('Signature cancelled; the timesheet is Approved.','أُلغي التوقيع؛ التايم شيت معتمد.'));return false;
}
/* ---- delete: confirmed in the window, after checking links ---- */
function tsDelete(id){
  const t=stsList().find(x=>x.id===id);if(!t)return;
  const block=t.billId?tsT('It is billed on ','مفوتر في ')+(t.billNo||t.billId):tsSigned(t)?tsT('It is signed. Cancel the signature first.','موقّع. ألغِ التوقيع أولاً.'):(!tsxWritable()||docStatus(t)!=='draft'&&!tsxAction('cancel'))?tsT('You do not have permission to delete it.','ليست لديك صلاحية الحذف.'):'';
  avPanel('tsDel',`<div><h3>${esc(tsT('Delete ','حذف '))}${esc(t.no)}</h3>${block?`<p class="av-err">${esc(block)}</p><div class="actions"><button type="button" class="ghost" onclick="this.closest('.av-panel').remove()">${esc(tsT('Close','إغلاق'))}</button></div>`:
    `<p>${esc(t.poId?tsT('Its allocation to purchase order ','سيُزال توزيعه على أمر الشراء ')+(t.poNo||'')+tsT(' is removed with it.',' معه.'):tsT('This cannot be undone. The deletion stays in the authorised audit trail.','لا يمكن التراجع. يبقى أثر الحذف في سجل التدقيق المصرح به.'))}</p>
    <div class="actions"><button type="button" class="bad" onclick="tsDeleteGo('${esc(id)}')">${esc(tsT('Delete','حذف'))}</button><button type="button" class="ghost" onclick="this.closest('.av-panel').remove()">${esc(tsT('Cancel','إلغاء'))}</button></div>`}</div>`);
}
function tsDeleteGo(id){
  const before=stsList(),t=before.find(x=>x.id===id);if(!t||t.billId||tsSigned(t))return;
  S.supplierTimesheets=before.filter(x=>x.id!==id);
  if(save()===false){S.supplierTimesheets=before;return;}
  avState('sts').open='';render();toast(tsT('Timesheet deleted','حُذف التايم شيت'));
}
/* ---- printing: request is logged; the browser cannot prove the paper print ---- */
function tsPrint(id,signed,preview){
  const t=stsList().find(x=>x.id===id);if(!t)return;
  if(signed&&!tsSigned(t))return toast(tsT('Sign the timesheet first.','وقّع التايم شيت أولاً.'),true);
  tsxPrint(id,!!signed,!!preview);
  if(!preview&&typeof actPost==='function')actPost('supplierTimesheets',id,'print_requested',{copy:signed?'signed':'normal',attachment:`${t.no}.pdf`,version:String(ERPCloud?.state?.rev||''),document:'Timesheet'});
}
/* ---- the record ---- */
function tsDaily(t){
  const p=tsxPeriod(t),dates=tsxDates(p.start,p.end),hol=new Set(t.holidayDates||[]);
  const st={work:'',off:tsT('Standby','استعداد'),breakdown:tsT('Breakdown','تعطل'),released:tsT('Released','مُرجع')};
  const head=dates.map(d=>`<th class="n${hol.has(d)?' ts-hol':''}" title="${hol.has(d)?esc(tsT('Holiday','عطلة')):''}"><bdi>${esc(d.slice(8))}</bdi></th>`).join('');
  const body=(t.rows||[]).map(r=>{const h=tsxRowData(t,r);return `<tr><td><b>${esc(r.name||'')}</b>${r.sub?` <small><bdi>${esc(r.sub)}</bdi></small>`:''}</td>${dates.map((d,i)=>{const reg=h.regular[i],ot=h.overtime[i],s=h.states[i];return `<td class="n${hol.has(d)?' ts-hol':''}">${reg!=null?tsH(reg):''}${ot!=null?`<small class="ts-ot">+${tsH(ot)}</small>`:''}${st[s]?`<small class="so-warn">${esc(st[s])}</small>`:''}</td>`;}).join('')}</tr>`;}).join('');
  return `<div class="ts-daily"><table class="od-table"><thead><tr><th>${esc(tsT('Equipment / worker','المعدة / العامل'))}</th>${head}</tr></thead><tbody>${body}</tbody></table></div><p class="muted">${esc(tsT('+ = overtime. Shaded days are holidays.','+ = ساعات إضافية. الأيام المظللة عطلات.'))}</p>`;
}
function tsDetails(t){
  const mp=t.type==='mp',showId=tsxWritable();
  const rows=(t.rows||[]).map(r=>{const h=tsxRowData(t,r),z=tsxTotals(h.regular,h.overtime);return `<tr><td><b>${esc(r.name||'')}</b></td><td><bdi>${esc(r.sub||'—')}</bdi></td>${mp?'':`<td>${esc(r.driverName||'—')}</td>${showId?`<td><bdi>${esc(r.iqama||'—')}</bdi></td>`:''}<td><bdi>${esc(r.releaseDate||'—')}</bdi></td>`}<td class="n">${tsH(z.regular)}</td><td class="n">${tsH(z.ot)}</td><td class="n"><b>${tsH(z.total)}</b></td></tr>`;}).join('');
  return `<table class="od-table"><thead><tr><th>${esc(mp?tsT('Worker','العامل'):tsT('Equipment','المعدة'))}</th><th>${esc(mp?tsT('ID / trade','الهوية / المهنة'):tsT('Plate','اللوحة'))}</th>${mp?'':`<th>${esc(tsT('Driver','السائق'))}</th>${showId?`<th>${esc(tsT('Driver ID','هوية السائق'))}</th>`:''}<th>${esc(tsT('Released','تاريخ الإرجاع'))}</th>`}<th class="n">${esc(tsT('Regular','عادي'))}</th><th class="n">${esc(tsT('Overtime','إضافي'))}</th><th class="n">${esc(tsT('Total','الإجمالي'))}</th></tr></thead><tbody>${rows}</tbody></table>`;
}
function tsLinked(t){
  const po=(S.purchaseOrders||[]).find(p=>p.id===t.poId),bill=(S.bills||[]).find(b=>b.id===t.billId);
  const row=(en,ar,v)=>`<tr><td class="muted">${esc(tsT(en,ar))}</td><td>${v}</td></tr>`;
  return `<table class="od-table so-kv">${row('Purchase order','أمر الشراء',po?`<button type="button" class="reg-link" onclick="go('po','purchase');poOpen('${esc(po.id)}')">${esc(po.no)}</button>`:'—')}${row('Vendor bill','فاتورة المورد',bill?`<button type="button" class="reg-link" onclick="regOpen('bill','${esc(bill.id)}')">${esc(bill.no)}</button>`:'—')}${row('Signed copy reference','مرجع النسخة الموقّعة',t.signed?.digest?`<bdi>${esc(t.signed.digest.slice(0,16))}…</bdi>`:'—')}${t.signatureCancel?.reason?row('Last signature cancelled','آخر إلغاء توقيع',esc(t.signatureCancel.reason)):''}</table>`;
}
function tsOpen(r){
  const t=r.rec,ph=tsPhase(t),h=tsHours(t),w=tsxWritable(),admin=tsxAdmin(),id=esc(t.id),po=(S.purchaseOrders||[]).find(p=>p.id===t.poId);
  const form=(draft.stsEdit===t.id&&ui.newOpen.sts)?tsForm(t):'';
  const linkCard=draft.wfSTS===t.id&&typeof wfStsCard==='function'?wfStsCard():'';
  return avSheet('sts',tsCfg,r,{title:t.no,steps:[['Draft','مسودة'],['Approved','معتمد'],['Signed','موقّع']],current:{draft:0,approved:1,signed:2}[ph],
    actions:[
      form?`<button type="button" class="ghost" onclick="tsDiscard()">${esc(tsT('Discard','تجاهل'))}</button>`:'',
      !form&&w&&tsxCanEdit(t)&&!tsSigned(t)?avBtn(tsT('Edit','تعديل'),`tsEdit('${id}')`):'',
      ph==='draft'&&w&&tsxAction('approve')&&!t.billId?avBtn(tsT('Approve','اعتماد'),`tsApprove('${id}')`,true):'',
      ph==='approved'&&admin?avBtn(tsT('Sign','توقيع'),`tsSign('${id}')`,true):ph==='draft'?avOff(tsT('Sign','توقيع'),tsT('Approve the timesheet first','اعتمد التايم شيت أولاً')):'',
      ph==='signed'&&admin?avBtn(tsT('Cancel signature','إلغاء التوقيع'),`tsCancelSignature('${id}')`):'',
      w&&!t.billId&&!tsSigned(t)?avBtn(t.poId?tsT('Change PO link','تغيير ربط أمر الشراء'):tsT('Link PO','ربط أمر الشراء'),`wfLinkSTS('${id}')`):'',
      erpPreviewButton(`tsPrint('${id}',${ph==='signed'},true)`),avBtn(tsT('Print / PDF','طباعة / PDF'),`tsPrint('${id}',false,false)`),
      ph==='signed'?avBtn(tsT('Signed PDF','PDF موقّع'),`tsPrint('${id}',true,false)`):avOff(tsT('Signed PDF','PDF موقّع'),tsT('Sign the timesheet first','وقّع التايم شيت أولاً')),
      avBtn(tsT('Email','البريد'),`avSend('sts','${id}')`),
      w?avBtn(tsT('Delete','حذف'),`tsDelete('${id}')`):''],
    fields:[['Supplier','المورد',esc(supName(t.supplierId))],['Month','الشهر',`<bdi>${esc(t.month||'')}</bdi>`],['Period','الفترة',`<bdi>${esc(tsxPeriod(t).start)}</bdi> → <bdi>${esc(tsxPeriod(t).end)}</bdi>`],['Type','النوع',stsTypeLabel(t.type)],
      ['Purchase order','أمر الشراء',po?`<button type="button" class="reg-link" onclick="go('po','purchase');poOpen('${esc(po.id)}')">${esc(po.no)}</button>`:esc(t.poNo||'—')],['Total hours','إجمالي الساعات',`${tsH(h.total)} <small>(${tsH(h.reg)} + ${tsH(h.ot)})</small>`]],
    tabs:form?[['form','Edit','تعديل',()=>form]]:[
      ['details',t.type==='mp'?'Workers':'Equipment',t.type==='mp'?'العمالة':'المعدات',()=>linkCard+tsDetails(t)+avTotals([['Regular hours','الساعات العادية',h.reg],['Overtime hours','الساعات الإضافية',h.ot],['Total hours','إجمالي الساعات',h.total,'g']]).replace(/ ر\.س| SAR/g,'')],
      ['daily','Daily details','التفاصيل اليومية',()=>tsDaily(t)],
      ['linked','Linked documents','المستندات المرتبطة',()=>tsLinked(t)]]});
}
/* ---- wiring ---- */
if(typeof AV!=='undefined'){AV.sts=tsCfg;AV_OPEN.sts=tsOpen;}
if(typeof AV_SEND!=='undefined'){AV_SEND.sts={list:()=>stsList(),label:['Timesheet','تايم شيت'],party:r=>(S.suppliers||[]).find(x=>x.id===r.supplierId),doc:(r,p)=>tsxPrint(r.id,false,p)};AV_SEND_SECTION.sts='supplierTimesheets';}
if(typeof VIEWS!=='undefined'){
  VIEWS.sts=function(){
    const s=avState('sts');
    // New timesheet: the existing form on its own page, with the list tools hidden.
    if(ui.newOpen?.sts&&!draft.stsEdit)return `<div class="od-head od-crumb"><button type="button" class="ghost" onclick="avGuard(()=>{ui.newOpen.sts=false;render()})">${esc(tsT('Timesheets','التايم شيت'))}</button><span>/</span><b>${esc(tsT('New','جديد'))}</b></div>${tsForm(null)}`;
    const r=s.open&&tsCfg.rows().find(x=>x.id===s.open);
    if(r)return tsOpen(r);
    s.open='';if(draft.stsEdit){draft.stsEdit='';ui.newOpen.sts=false;}
    return avList('sts',tsCfg,draft.wfSTS&&typeof wfStsCard==='function'?wfStsCard():'');
  };
}
// After saving the existing form, show the saved record in the window.
if(typeof saveSTS==='function'){const tsSaveBase=saveSTS;saveSTS=function(e){const before=new Set(stsList().map(x=>x.id)),editing=draft.stsEdit;const out=tsSaveBase.apply(this,arguments);
  const created=stsList().find(x=>!before.has(x.id));if(created||editing&&!draft.stsEdit){avDirty=null;avState('sts').open=created?.id||editing;ui.newOpen.sts=false;draft.stsEdit='';render();}return out;};}
