'use strict';
/* Sales activities and follow-ups (owner's Sales update, step 1, 27 Dec 2026).
   - Its own page in Sales: calls, meetings, visits, e-mail, quotation and order follow-ups and general tasks, in the
     shared list and record window. Overdue, today, next 7 days and completed this month are one click each.
   - The follow-up dates of open leads are listed here too and open the lead, so nothing is entered twice.
   - Complete (with the outcome and, if needed, the next follow-up), Reschedule, Start, Cancel and Reopen each leave a
     line in the activity's history. Cancelled instead of deleted. Overdue comes from the date by itself.
   - Reminders: a number on the menu, a card on the Sales dashboard, the Calendar, and one message a day.
   - The customer, the quotation and the sales order show their own activities. No accounting effect at all. */
const saT=(en,ar)=>ERPText.language==='ar'?ar:en;
const SA=SalesActivityPolicy;
const saList=()=>Array.isArray(S.salesActivities)?S.salesActivities:[];
const saWrite=()=>erpModuleWrite('sales');
const saMe=()=>window.ERPCloud?.state?.user||{};
const saWho=()=>saMe().name||saMe().username||'';
const SA_ST={pending:['Pending','معلّقة','grey'],progress:['In progress','قيد التنفيذ','info'],completed:['Completed','مكتملة','ok'],cancelled:['Cancelled','ملغاة','grey']};
const SA_WHEN={overdue:['Overdue','متأخرة'],today:['Today','اليوم'],week:['Next 7 days','الأيام السبعة القادمة'],done:['Completed this month','المكتملة هذا الشهر']};
const saStatus=a=>SA.overdue(a,today())?['Overdue','متأخرة','bad']:SA_ST[a.status]||SA_ST.pending;
const saType=a=>a.lead?saT('Lead follow-up','متابعة فرصة'):saT(...(SA.types[a.type]||SA.types.task));
const saDay=v=>v?`<bdi>${esc(v)}</bdi>`:'—';
const saEmpty=()=>`<span class="muted">—</span>`;
// Open leads with a follow-up date, shown beside the activities.
const saLeads=()=>(S.leads||[]).filter(l=>l.followUp&&!['won','lost'].includes(l.stage)).map(l=>({id:'lead:'+l.id,lead:true,no:saT('Lead','فرصة'),customerId:l.customerId||'',party:l.name,subject:l.notes||l.name,date:l.followUp,followUp:l.followUp,priority:'',status:'pending',assignedTo:''}));
const saParty=a=>a.party||(a.customerId?custName(a.customerId):'');
const saIn={
  overdue:a=>SA.overdue(a,today()),
  today:a=>SA.open(a)&&SA.due(a)===today(),
  week:a=>SA.open(a)&&SA.due(a)>today()&&SA.due(a)<=addDays(today(),7),
  done:a=>a.status==='completed'&&String(a.completedOn||'').slice(0,7)===today().slice(0,7)
};
// The menu number and the daily message: the user's own and unassigned work; an administrator sees everyone's.
const saMine=a=>saMe().role==='admin'||saMe().role==='editor'||!a.assignedUser||a.assignedUser===saMe().username;
const saWaiting=()=>[...saList(),...saLeads()].filter(a=>saMine(a)&&(saIn.overdue(a)||saIn.today(a)));

/* ---- list ---- */
const saOption=(v,cur,label)=>`<option value="${esc(v)}" ${v===cur?'selected':''}>${esc(label)}</option>`;
const saFilter=(key,s,label,all,options)=>`<select class="av-filter" data-sa-filter="${key}" aria-label="${esc(label)}" onchange="avState('sact').${key}=this.value;avState('sact').page=0;render()"><option value="">${esc(all)}</option>${options.map(([v,l])=>saOption(v,s[key]||'',l)).join('')}</select>`;
const saCfg={
  // The Type, Salesperson and Priority boxes already filter this list.
  plainSearch:true,
  title:['Activities & Follow-ups','الأنشطة والمتابعات'],empty:['No activities match.','لا توجد أنشطة مطابقة.'],section:'salesActivities',
  rows:()=>[...saList(),...saLeads()].sort((a,b)=>SA.open(b)-SA.open(a)||(SA.open(a)?SA.due(a).localeCompare(SA.due(b)):SA.due(b).localeCompare(SA.due(a)))||String(b.no).localeCompare(String(a.no))).map(a=>({id:a.id,rec:a})),
  status:r=>saStatus(r.rec),
  text:r=>{const a=r.rec;return [a.no,saType(a),saParty(a),a.subject,a.description,a.assignedTo,(S.quotations||[]).find(q=>q.id===a.quotationId)?.no,(S.salesOrders||[]).find(o=>o.id===a.soId)?.no].join(' ');},
  filterFn:(r,s)=>(!s.when||saIn[s.when](r.rec))&&(!s.type||(s.type==='lead'?!!r.rec.lead:!r.rec.lead&&r.rec.type===s.type))&&(!s.person||r.rec.assignedTo===s.person)&&(!s.priority||r.rec.priority===s.priority),
  filters:s=>saFilter('type',s,saT('Type','النوع'),saT('All types','كل الأنواع'),[...Object.entries(SA.types).map(([k,v])=>[k,saT(...v)]),['lead',saT('Lead follow-up','متابعة فرصة')]])
    +saFilter('person',s,saT('Salesperson','المندوب'),saT('All salespersons','كل المندوبين'),[...new Set(saList().map(a=>a.assignedTo).filter(Boolean))].sort().map(n=>[n,n]))
    +saFilter('priority',s,saT('Priority','الأولوية'),saT('All priorities','كل الأولويات'),Object.entries(SA.priorities).map(([k,v])=>[k,saT(...v)])),
  toolbar:()=>saWrite()?`<button type="button" data-sa-new onclick="saNew()">${esc(saT('New activity','نشاط جديد'))}</button>`:'',
  summary:()=>saTiles(),
  dim:r=>r.rec.status==='cancelled',
  cols:[['Reference','المرجع',r=>`<b><bdi>${esc(r.rec.no)}</bdi></b>`],['Type','النوع',r=>esc(saType(r.rec))],['Customer','العميل',r=>esc(saParty(r.rec))||saEmpty()],
    ['Subject','الموضوع',r=>`<span class="sa-sub">${esc(r.rec.subject)}</span>`],['Salesperson','المندوب',r=>esc(r.rec.assignedTo)||saEmpty()],
    ['Date','التاريخ',r=>saDay(r.rec.date)],['Next follow-up','المتابعة القادمة',r=>`<span class="${SA.overdue(r.rec,today())?'sa-late':''}">${saDay(r.rec.followUp)}</span>`],
    ['Priority','الأولوية',r=>r.rec.priority?`<span class="sa-pri sa-${esc(r.rec.priority)}">${esc(saT(...(SA.priorities[r.rec.priority]||SA.priorities.medium)))}</span>`:saEmpty()]]
};
function saWhen(k){const s=avState('sact');s.when=s.when===k?'':k;s.page=0;render();}
function saTiles(){
  const s=avState('sact'),all=[...saList(),...saLeads()];
  return `<div class="sa-tiles">${Object.entries(SA_WHEN).map(([k,v])=>`<button type="button" class="ghost sa-tile sa-t-${k}${s.when===k?' on':''}" data-sa-tile="${k}" aria-pressed="${s.when===k}" onclick="saWhen('${k}')"><b>${all.filter(saIn[k]).length}</b><span>${esc(saT(...v))}</span></button>`).join('')}</div>`;
}

/* ---- new and edit ---- */
let saForm=null;
function saNew(preset={}){
  if(!saWrite())return toast(saT('Sales edit access is required.','يلزم إذن تعديل المبيعات.'),true);
  avGuard(()=>{go('sact','sales');saForm={type:'followup',priority:'medium',status:'pending',date:today(),assignedUser:saMe().username||'',assignedTo:saWho(),...preset};
    avState('sact').open='';render();window.scrollTo?.(0,0);});
}
function saEdit(id){const a=saList().find(x=>x.id===id);if(!a||!saWrite())return;saForm={...a};render();}
function saDiscard(){avDirty=null;saForm=null;render();}
const saDocs=(section,customerId,cur)=>(S[section]||[]).filter(d=>d.id===cur||customerId&&d.customerId===customerId&&!['cancelled','lost'].includes(d.status)).slice().reverse();
const saDocOptions=(section,customerId,cur)=>`<option value="">${esc(saT('— none —','— بلا —'))}</option>`+saDocs(section,customerId,cur).map(d=>saOption(d.id,cur||'',[d.no,d.date].filter(Boolean).join(' · '))).join('');
function saCustomer(sel){const f=sel.form;f.elements.quotationId.innerHTML=saDocOptions('quotations',sel.value,'');f.elements.soId.innerHTML=saDocOptions('salesOrders',sel.value,'');}
function saFormHtml(){
  const a=saForm,field=(en,ar,html,cls='')=>`<label class="${cls}">${esc(saT(en,ar))}${html}</label>`;
  const customers=(S.customers||[]).filter(c=>c.active!==false||c.id===a.customerId).slice().sort((x,y)=>String(x.name).localeCompare(String(y.name)));
  return `<div class="card sa-form"><h3>${esc(a.id?saT('Edit activity ','تعديل النشاط ')+a.no:saT('New activity','نشاط جديد'))}</h3>
   <form id="saForm" onsubmit="return saSave(event)" oninput="saDirty()" onchange="saDirty()"><div class="grid">
    ${field('Activity type','نوع النشاط',`<select name="type" required>${Object.entries(SA.types).map(([k,v])=>saOption(k,a.type,saT(...v))).join('')}</select>`)}
    ${field('Customer','العميل',`<select name="customerId" onchange="saCustomer(this)"><option value="">${esc(saT('Choose the customer','اختر العميل'))}</option>${customers.map(c=>saOption(c.id,a.customerId||'',c.name)).join('')}</select>`)}
    ${field('Quotation (optional)','عرض السعر (اختياري)',`<select name="quotationId">${saDocOptions('quotations',a.customerId,a.quotationId)}</select>`)}
    ${field('Sales order (optional)','أمر البيع (اختياري)',`<select name="soId">${saDocOptions('salesOrders',a.customerId,a.soId)}</select>`)}
    ${field('Salesperson','المندوب',`<select name="assignedUser">${soPersonOptions(a.assignedUser,a.assignedTo)}</select>`)}
    ${field('Priority','الأولوية',`<select name="priority">${Object.entries(SA.priorities).map(([k,v])=>saOption(k,a.priority,saT(...v))).join('')}</select>`)}
    ${field('Activity date','تاريخ النشاط',`<input type="date" name="date" required value="${esc(a.date||'')}">`)}
    ${field('Next follow-up date','تاريخ المتابعة القادمة',`<input type="date" name="followUp" value="${esc(a.followUp||'')}">`)}
    ${field('Subject','الموضوع',`<input name="subject" required maxlength="200" value="${esc(a.subject||'')}">`,'sa-wide')}
    ${field('Description','الوصف',`<textarea name="description" rows="4" maxlength="4000">${esc(a.description||'')}</textarea>`,'sa-wide')}
   </div>${a.id?'':`<p class="muted">${esc(saT('Files can be attached after saving. The reference number is given automatically.','يمكن إرفاق الملفات بعد الحفظ. يُعطى رقم المرجع تلقائياً.'))}</p>`}
   <div class="actions"><button type="submit">${esc(saT('Save','حفظ'))}</button><button type="button" class="ghost" onclick="saDiscard()">${esc(saT('Discard','تجاهل'))}</button></div></form></div>`;
}
function saDirty(){avDirty={save:()=>{document.getElementById('saForm')?.requestSubmit();return !saForm;},discard:()=>{saForm=null;}};}
function saLog(a,text){(a.history||(a.history=[])).push({at:new Date().toISOString(),by:saWho(),text});a.updated=today();}
const SA_MSG={'Choose the activity type.':'اختر نوع النشاط.','Enter the subject.':'أدخل الموضوع.','Enter a valid activity date.':'أدخل تاريخ نشاط صحيحاً.','Enter a valid follow-up date.':'أدخل تاريخ متابعة صحيحاً.','The next follow-up cannot be before the activity date.':'لا يمكن أن تسبق المتابعة القادمة تاريخ النشاط.','Choose the customer.':'اختر العميل.','The customer was not found.':'العميل غير موجود.','The quotation was not found.':'عرض السعر غير موجود.','The sales order was not found.':'أمر البيع غير موجود.','The quotation belongs to another customer.':'عرض السعر لعميل آخر.','The sales order belongs to another customer.':'أمر البيع لعميل آخر.'};
function saCheck(a){const p=SA.problems(a,S)[0];if(p)throw Error(saT(p,SA_MSG[p]||p));}
// One change of one activity: checked, saved with its history line, or not saved at all.
function saChange(id,fn,done){
  if(!saWrite())return false;
  try{atomicRun(()=>{const a=saList().find(x=>x.id===id);if(!a)throw Error(saT('The activity was not found.','النشاط غير موجود.'));fn(a);const c={...a};for(const k of ['quotationId','soId'])if(c[k]&&!(S[k==='soId'?'salesOrders':'quotations']||[]).some(d=>d.id===c[k]))delete c[k];saCheck(c);});}
  catch(e){toast(e.message,true);return false;}
  render();if(done)toast(done);return true;
}
function saAdd(data,text){const a={id:uid('act'),no:nextNo('ACT'),status:'pending',...data,created:today(),createdBy:saWho()};saLog(a,text);saCheck(a);(S.salesActivities||(S.salesActivities=[])).push(a);return a;}
const SA_LABEL={type:['Type','النوع'],customerId:['Customer','العميل'],quotationId:['Quotation','عرض السعر'],soId:['Sales order','أمر البيع'],assignedTo:['Salesperson','المندوب'],priority:['Priority','الأولوية'],date:['Activity date','تاريخ النشاط'],followUp:['Next follow-up','المتابعة القادمة'],subject:['Subject','الموضوع'],description:['Description','الوصف']};
function saSave(e){
  e.preventDefault();const f=e.target.elements,v=n=>String(f[n].value||'').trim(),sel=f.assignedUser;
  const data={type:v('type'),customerId:v('customerId'),quotationId:v('quotationId'),soId:v('soId'),assignedUser:sel.value,assignedTo:sel.value||sel.selectedOptions[0]?.dataset.name?(sel.selectedOptions[0].dataset.name||sel.value):'',priority:v('priority'),date:v('date'),followUp:v('followUp'),subject:v('subject'),description:v('description')};
  const id=saForm?.id;let open=id;
  try{atomicRun(()=>{
    if(!saWrite())throw Error(saT('Sales edit access is required.','يلزم إذن تعديل المبيعات.'));
    if(!id){open=saAdd({...data,...(saForm.prevId?{prevId:saForm.prevId}:{})},saT('Created','أُنشئ')).id;return;}
    const a=saList().find(x=>x.id===id);if(!a)throw Error(saT('The activity was not found.','النشاط غير موجود.'));
    const changed=Object.keys(SA_LABEL).filter(k=>String(a[k]||'')!==String(data[k]||''));
    if(!changed.length&&(a.assignedUser||'')===data.assignedUser)return;
    Object.assign(a,data);saLog(a,saT('Edited: ','عُدّل: ')+changed.map(k=>saT(...SA_LABEL[k])).join(saT(', ','، ')));saCheck(a);
  });}catch(err){toast(err.message,true);return false;}
  avDirty=null;saForm=null;avState('sact').open=open;render();window.scrollTo?.(0,0);toast(saT('Activity saved','حُفظ النشاط'));return false;
}

/* ---- actions ---- */
function saPanel(id,kind){
  const a=saList().find(x=>x.id===id);if(!a)return;
  const P={complete:[saT('Complete','إكمال'),saT('Outcome','النتيجة'),saT('What was agreed or done','ما الذي اتُّفق عليه أو أُنجز')],
    reschedule:[saT('Reschedule','إعادة جدولة'),saT('Reason (optional)','السبب (اختياري)'),''],cancel:[saT('Cancel activity','إلغاء النشاط'),saT('Reason','السبب'),'']}[kind];
  const date=kind==='complete'?`<label>${esc(saT('Next follow-up (optional): creates the next activity','المتابعة القادمة (اختياري): تنشئ النشاط التالي'))}<input type="date" name="next" min="${today()}"></label>`
    :kind==='reschedule'?`<label>${esc(saT('New follow-up date','تاريخ المتابعة الجديد'))}<input type="date" name="next" required min="${today()}"></label>`:'';
  avPanel('saPanel',`<form onsubmit="return saDo(event,'${esc(id)}','${kind}')"><h3>${esc(P[0])} · <bdi>${esc(a.no)}</bdi></h3><div class="grid">${date}<label class="sa-wide">${esc(P[1])}<textarea name="text" rows="2" maxlength="2000" placeholder="${esc(P[2])}" ${kind==='reschedule'?'':'required'}></textarea></label></div>
    <div class="actions"><button type="submit">${esc(P[0])}</button><button type="button" class="ghost" onclick="this.closest('.av-panel').remove()">${esc(saT('Close','إغلاق'))}</button></div></form>`);
}
function saDo(e,id,kind){
  e.preventDefault();const f=e.target.elements,text=String(f.text.value||'').trim(),next=f.next?.value||'';
  if(kind!=='reschedule'&&!text){toast(saT('Write a short note.','اكتب ملاحظة قصيرة.'),true);return false;}
  if(next&&next<today()){toast(saT('Choose today or a later date.','اختر اليوم أو تاريخاً لاحقاً.'),true);return false;}
  if(kind==='complete')saChange(id,a=>{if(!SA.open(a))throw Error(saT('This activity is already closed.','هذا النشاط مغلق بالفعل.'));
    a.status='completed';a.completedOn=today();a.outcome=text;let made='';
    if(next){const n=saAdd({type:a.type,customerId:a.customerId,quotationId:a.quotationId,soId:a.soId,assignedUser:a.assignedUser,assignedTo:a.assignedTo,priority:a.priority,date:next,followUp:'',subject:a.subject,description:'',prevId:a.id},saT('Follow-up of ','متابعة ')+a.no);made=n.no;}
    saLog(a,saT('Completed: ','اكتمل: ')+text+(made?saT(' · next activity ',' · النشاط التالي ')+made:''));},saT('Activity completed','اكتمل النشاط'));
  else if(kind==='reschedule')saChange(id,a=>{const was=SA.due(a);if(a.date>next)a.date=next;a.followUp=next;saLog(a,saT(`Rescheduled ${was} → ${next}`,`أُعيدت الجدولة من ${was} إلى ${next}`)+(text?' · '+text:''));},saT('Follow-up rescheduled','أُعيدت جدولة المتابعة'));
  else saChange(id,a=>{a.status='cancelled';saLog(a,saT('Cancelled: ','أُلغي: ')+text);},saT('Activity cancelled','أُلغي النشاط'));
  return false;
}
const saStart=id=>saChange(id,a=>{a.status='progress';saLog(a,saT('Started','بدأ التنفيذ'));},saT('In progress','قيد التنفيذ'));
const saReopen=id=>saChange(id,a=>{a.status='pending';delete a.completedOn;saLog(a,saT('Reopened','أُعيد فتحه'));},saT('Activity reopened','أُعيد فتح النشاط'));

/* ---- the record ---- */
function saLink(route,doc,openJs){return doc?canView(route)?`<button type="button" class="reg-link" onclick="${openJs}"><bdi>${esc(doc.no||doc.name)}</bdi></button>`:`<bdi>${esc(doc.no||doc.name)}</bdi>`:'—';}
function saOpen(r){
  const a=r.rec,id=esc(a.id),open=SA.open(a),w=saWrite();
  const q=(S.quotations||[]).find(x=>x.id===a.quotationId),so=(S.salesOrders||[]).find(x=>x.id===a.soId),prev=saList().find(x=>x.id===a.prevId),next=saList().find(x=>x.prevId===a.id);
  const steps=[['Pending','معلّقة'],['In progress','قيد التنفيذ'],a.status==='cancelled'?['Cancelled','ملغاة']:['Completed','مكتملة']];
  const act=(x,label)=>`<button type="button" class="reg-link" onclick="avOpen('sact','${esc(x.id)}')"><bdi>${esc(x.no)}</bdi></button> <small>${esc(label)}</small>`;
  return avSheet('sact',saCfg,r,{title:a.no,steps,current:a.status==='pending'?0:a.status==='progress'?1:2,
    actions:!w?[]:open?[avBtn(saT('Complete','إكمال'),`saPanel('${id}','complete')`,true),a.status==='pending'?avBtn(saT('Start','بدء'),`saStart('${id}')`):'',avBtn(saT('Reschedule','إعادة جدولة'),`saPanel('${id}','reschedule')`),avBtn(saT('Edit','تعديل'),`saEdit('${id}')`),avBtn(saT('Cancel activity','إلغاء النشاط'),`saPanel('${id}','cancel')`)]
      :[avBtn(saT('Reopen','إعادة فتح'),`saReopen('${id}')`)],
    fields:[['Subject','الموضوع',esc(a.subject)],['Type','النوع',esc(saType(a))],['Customer','العميل',esc(saParty(a))||'—'],['Salesperson','المندوب',esc(a.assignedTo||'—')],
      ['Activity date','تاريخ النشاط',saDay(a.date)],['Next follow-up','المتابعة القادمة',`<span class="${SA.overdue(a,today())?'sa-late':''}">${saDay(a.followUp)}</span>`],
      ['Priority','الأولوية',`<span class="sa-pri sa-${esc(a.priority)}">${esc(saT(...(SA.priorities[a.priority]||SA.priorities.medium)))}</span>`],
      ['Quotation','عرض السعر',saLink('qt',q,`go('qt','sales');avOpen('qt','${esc(q?.id||'')}')`)],['Sales order','أمر البيع',saLink('so',so,`go('so','sales');soOpen('${esc(so?.id||'')}')`)],
      ...(a.completedOn?[['Completed on','اكتمل في',saDay(a.completedOn)]]:[]),...(prev||next?[['Linked activity','النشاط المرتبط',[prev?act(prev,saT('previous','السابق')):'',next?act(next,saT('next','التالي')):''].filter(Boolean).join(' · ')]]:[])],
    tabs:[['details','Details','التفاصيل',()=>`${a.description?`<div class="sa-text" dir="auto">${esc(a.description)}</div>`:`<p class="muted">${esc(saT('No description.','لا يوجد وصف.'))}</p>`}${a.outcome?`<h4>${esc(saT('Outcome','النتيجة'))}</h4><div class="sa-text" dir="auto">${esc(a.outcome)}</div>`:''}${dfBar('sact',a)}`],
      ['history','History','السجل',()=>`<ol class="od-log sa-history">${(a.history||[]).slice().reverse().map(h=>`<li><span class="so-avatar">${esc(soInitials(h.by))}</span><div><b>${esc(h.by||'—')}</b> <small><bdi>${esc(typeof actTime==='function'?actTime(h.at):h.at)}</bdi></small><div dir="auto">${esc(h.text)}</div></div></li>`).join('')}</ol>`]]});
}

/* ---- activities inside the customer, quotation and sales order ---- */
function saRelated(link){
  const [key,id]=Object.entries(link).find(([k])=>k!=='customerId')||Object.entries(link)[0],rows=saCfg.rows().map(r=>r.rec).filter(a=>a[key]===id);
  const preset=esc(JSON.stringify(link));
  return `<div data-sa-related>${saWrite()?`<div class="actions"><button type="button" class="ghost" data-sa-add='${preset}' onclick="saNew(JSON.parse(this.dataset.saAdd))">${esc(saT('New activity','نشاط جديد'))}</button></div>`:''}
   ${rows.length?`<div class="record-scroll"><table class="od-table"><thead><tr>${[['Reference','المرجع'],['Type','النوع'],['Subject','الموضوع'],['Salesperson','المندوب'],['Follow-up','المتابعة'],['Status','الحالة']].map(h=>`<th>${esc(saT(...h))}</th>`).join('')}</tr></thead><tbody>${rows.map(a=>`<tr><td><button type="button" class="reg-link" onclick="saGo('${esc(a.id)}')"><bdi>${esc(a.no)}</bdi></button></td><td>${esc(saType(a))}</td><td>${esc(a.subject)}</td><td>${esc(a.assignedTo||'—')}</td><td>${saDay(SA.due(a))}</td><td>${avPill(saStatus(a))}</td></tr>`).join('')}</tbody></table></div>`:`<p class="muted">${esc(saT('No activities yet.','لا توجد أنشطة بعد.'))}</p>`}</div>`;
}
function saGo(id){avGuard(()=>{go('sact','sales');avOpen('sact',id);});}
const saCount=(key,id)=>saList().filter(a=>a[key]===id&&SA.open(a)).length;

/* ---- reminders ---- */
function saDashCard(){
  if(!canView('sact'))return '';
  const rows=saWaiting().sort((a,b)=>SA.due(a).localeCompare(SA.due(b))),late=rows.filter(saIn.overdue).length;
  return `<div class="card" data-sa-dash><div class="db-sh"><h3>${esc(saT('Follow-ups to do','متابعات مطلوبة'))}</h3><span class="muted">${esc(saT(`${late} overdue · ${rows.length-late} today`,`${late} متأخرة · ${rows.length-late} اليوم`))}</span>
    <button type="button" class="ghost" onclick="go('sact','sales')">${esc(saT('Open activities','فتح الأنشطة'))}</button></div>
    ${rows.length?`<table class="od-table"><tbody>${rows.slice(0,5).map(a=>`<tr><td><button type="button" class="reg-link" onclick="saGo('${esc(a.id)}')"><bdi>${esc(a.no)}</bdi></button></td><td>${esc(saType(a))}</td><td>${esc(saParty(a))||saEmpty()}</td><td>${esc(a.subject)}</td><td>${saDay(SA.due(a))}</td><td>${avPill(saStatus(a))}</td></tr>`).join('')}</tbody></table>`:`<p class="muted">${esc(saT('Nothing is overdue or due today.','لا شيء متأخر أو مستحق اليوم.'))}</p>`}</div>`;
}
// Items for the Calendar, on the follow-up date.
function saCalendar(from,to){
  if(!canView('sact'))return [];
  return [...saList(),...saLeads()].filter(a=>SA.open(a)&&SA.due(a)>=from&&SA.due(a)<=to).map(a=>({key:'sact:'+a.id,kind:'sales',date:SA.due(a),end:SA.due(a),allDay:true,title:`${saType(a)} · ${a.subject}`,detail:[saParty(a),a.assignedTo].filter(Boolean).join(' · '),nav:a.lead?'crm':'sact'}));
}
// One message a day for the user, when something is overdue or due today.
function saRemind(){
  if(!window.ERPCloud?.state?.lastLocal||!canView('sact'))return;
  const key='sumou-sales-followups:'+String(saMe().username||'').toLowerCase();let last='';try{last=localStorage.getItem(key)||'';}catch{return;}
  if(last===today())return;const rows=saWaiting();if(!rows.length)return;
  try{localStorage.setItem(key,today());}catch{return;}
  const late=rows.filter(saIn.overdue).length;
  toast('🔔 '+saT(`Sales follow-ups: ${late} overdue, ${rows.length-late} today`,`متابعات المبيعات: ${late} متأخرة، ${rows.length-late} اليوم`));
}
setInterval(saRemind,60000);setTimeout(saRemind,6000);

/* ---- wiring ---- */
AV.sact=saCfg;AV_OPEN.sact=saOpen;
DF.sact={key:'activityAttachments',module:'sales',link:'activityId',list:saList,label:['Sales activity','نشاط مبيعات']};
workspaceFileRules.activityAttachments={module:'sales',parents:saList,prefix:'aatt',link:'activityId'};
VIEWS.sact=function(){
  const s=avState('sact');
  if(saForm)return `<div class="od-head od-crumb"><button type="button" class="ghost" onclick="avGuard(()=>saDiscard())">${esc(saT(...saCfg.title))}</button><span>/</span><b>${esc(saForm.no||saT('New','جديد'))}</b></div>${saFormHtml()}`;
  const r=s.open&&saCfg.rows().find(x=>x.id===s.open);if(r&&!r.rec.lead)return saOpen(r);
  s.open='';return avList('sact',saCfg);
};
// A lead in the list opens the lead itself.
{const base=avOpen;avOpen=function(k,id){if(k==='sact'&&String(id).startsWith('lead:'))return avGuard(()=>recordJump('crm',String(id).slice(5)));return base.apply(this,arguments);};}
// The menu always leads to the list; a form with unsaved changes asks first.
{const base=go;go=function(v,w){if(!avDirty)saForm=null;return base.apply(this,arguments);};}
