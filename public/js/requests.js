(()=>{
 if(typeof window.addEventListener!=='function')return;
 const t=(en,ar)=>document.documentElement?.lang==='ar'?ar:en;
 let state,dialog,previous,offset=0;
 const kinds=['Exit / re-entry','Iqama renewal','Insurance','Payment','General'];
 const words={'Exit / re-entry':'خروج وعودة','Iqama renewal':'تجديد إقامة',Insurance:'تأمين',Payment:'دفع',General:'عام',approved:'معتمد',pending:'بانتظار الموافقة',completed:'منجز',rejected:'مرفوض',approve:'اعتماد',reject:'رفض',complete:'تنفيذ',create:'إنشاء'};
 Object.assign(words,{checking:'بانتظار المراجعة',second:'بانتظار اعتماد المدير',cancel:'إلغاء الطلب',cancelled:'ملغى',check:'تدقيق',remind:'تذكير',note:'ملاحظة',assign:'تعيين',Payment:'طلب دفع'});
 Object.assign(words,{returned:'أُعيد للتصحيح',return:'إعادة للتصحيح',resubmit:'إعادة الإرسال',reassign:'تغيير الشخص',checker:'المدقق',approver1:'المعتمِد الأول',approver2:'المعتمِد الثاني'});
 const label=k=>esc(t(k,Object.hasOwn(words,k)?words[k]:k));
 async function api(body,after=0,summary=false){
  const r=await fetch('/api/requests?after='+after+(summary?'&summary=1':''),{method:body?'POST':'GET',headers:{'X-ERP':'1','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  const data=await r.json();if(!r.ok)throw Error(data.error||r.status);return data;
 }
 async function load(){
  const s=await api();
  while(s.more){const next=await api(null,s.rows.at(-1).id);s.rows.push(...next.rows);s.more=next.more}
  s.rows.reverse();return s;
 }
 // Named route (package): only the person chosen for the current step; earlier requests keep the manager rule.
 const named=r=>!!r.approver1;
 const current=r=>r.status==='checking'?r.checker:r.status==='pending'?r.approver1:r.status==='second'?r.approver2:'';
 const review=(s,r)=>named(r)?['checking','pending','second'].includes(r.status)&&current(r)===s.me:r.status==='checking'?r.checker===s.me:['pending','second'].includes(r.status)&&s.admin&&s.me!==r.owner&&r.first!==s.me;
 const who=(s,u)=>s.names?.[u]||u;
 const waiting=(s,r)=>{
  if(r.status==='returned')return who(s,r.owner);
  if(named(r)&&['checking','pending','second'].includes(r.status))return who(s,current(r));
  if(r.status==='checking')return who(s,r.checker);
  if(r.status==='approved')return r.officer?who(s,r.officer):t('Assign officer','تعيين منفذ');
  if(['pending','second'].includes(r.status))return s.managers.filter(m=>m!==r.owner&&m!==r.first&&(!r.payment||m!==r.officer)).map(m=>who(s,m)).join(t(' or ',' أو '));
  return '';
 };
 
 async function refresh(full=false){
  const el=document.getElementById('reqCount');if(!el||!window.ERPCloud?.state?.user)return;
  const summary=await api(null,0,true),latest=JSON.stringify(summary);
  el.textContent=t('Requests','الطلبات')+(Number.isInteger(summary?.pending)?' · '+summary.pending:'');
  if(previous&&previous!==latest&&!full){
   const updatedState=await readPage({latest:1});
   const latestRow=updatedState.rows.reduce((a,r)=>!a||r.events.at(-1).at>a.events.at(-1).at?r:a,null);
   if(latestRow){
    const ev=latestRow.events.at(-1);
    if(ev.by.toLowerCase()!==ERPCloud.state.user.username.toLowerCase())window.ERPAlerts?.emit('requests',ref(latestRow)+' · '+t(ev.action,words[ev.action]||ev.action));
    if(dialog?.isConnected&&dialog.querySelector('#rqDetail')?.hidden&&!dialog.querySelector('details[open]')&&!document.querySelector('#rqDecision')){await updatePage()}
   }
  }
  previous=latest;if(full)return readPage();
 }
 const opts=items=>items.map(v=>'<option value="'+esc(v)+'">'+label(v)+'</option>').join('');
 const button=(a,l,id=0)=>'<button type="button" data-do="'+a+'" data-id="'+id+'">'+l+'</button>';
 const paymentInfo=r=>r.payment?'<dl class="rqInfo">'+fields.map(([k,en,ar])=>r.payment[k]!==undefined&&r.payment[k]!==''?'<div><dt>'+t(en,ar)+'</dt><dd><bdi>'+esc(String(r.payment[k]))+'</bdi></dd></div>':'').join('')+'</dl>':'';
 const fields=[['date','Request date','تاريخ الطلب','date'],['payeeType','Payee type','نوع المستفيد',['Supplier','Employee','Government','Other']],['payee','Payee','المستفيد'],['bill','PO / Bill (optional)','مرجع الشراء أو الفاتورة (اختياري)'],['priority','Priority','الأولوية',['Normal','Urgent']],['requiredBy','Required by','مطلوب قبل','date'],['method','Method','طريقة الدفع',['Transfer','Cheque','Cash']],['account','Pay from','حساب الدفع'],['iban','IBAN','آيبان المستفيد'],['net','Net SAR','قبل الضريبة','number'],['rate','VAT %','نسبة الضريبة',['15','0']],['vat','VAT SAR','مبلغ الضريبة']];
 Object.assign(words,{Supplier:'مورد',Employee:'موظف',Government:'جهة حكومية',Other:'أخرى',Normal:'عادي',Urgent:'عاجل',Transfer:'تحويل',Cheque:'شيك',Cash:'نقدًا'});
 const timeline=r=>r.events.map(e=>'<div>'+label(e.action)+' · <bdi>'+esc(e.by)+'</bdi> · <bdi>'+esc(auditRiyadh(e.at))+'</bdi> '+esc([e.step?t(e.step,words[e.step]||e.step)+': '+(state?.names?.[e.from]||e.from)+' → '+(state?.names?.[e.to]||e.to):'',e.reference,e.voucher,e.date,e.account].filter(Boolean).join(' · '))+'</div>').join('');
 const ref=r=>requestReference(r);
 const stageOf=r=>r.status==='returned'?t('Returned for correction','أُعيد للتصحيح'):named(r)&&r.status==='pending'?t('Waiting approver 1','بانتظار المعتمِد الأول'):named(r)&&r.status==='second'?t('Waiting approver 2','بانتظار المعتمِد الثاني'):r.status==='second'?t('Second approval','الاعتماد الثاني'):r.status==='checking'?t('Waiting check','بانتظار المراجعة'):['pending','second'].includes(r.status)?t('Waiting manager approval','بانتظار اعتماد المدير'):r.status==='approved'?(r.payment?t('Approved · ready to pay','معتمد · جاهز للسداد'):t('Approved · with officer','معتمد · لدى المنفذ')):r.status==='completed'&&r.payment?t('Paid','مدفوع'):label(r.status);
 const cancellable=(s,r)=>s.me===r.owner&&['checking','pending','second','returned'].includes(r.status);
 const reassignable=(s,r)=>named(r)&&s.me===r.owner&&['checking','pending','second','returned'].includes(r.status);
 // Buttons for every action the signed-in user may take on one request (list row and detail view).
 function actions(s,r){
  const pending=review(s,r),run=r.status==='approved'&&s.me===r.officer;
  return (r.status==='approved'&&!r.officer&&s.admin?button('assign',t('Assign officer','تعيين منفذ'),r.id):'')+
   (r.status==='approved'&&r.officer&&(s.admin||s.me===r.owner)?button('remind',t('Remind officer','تذكير المنفذ'),r.id):'')+
   (run?button('note',t('Note to requester','ملاحظة لصاحب الطلب'),r.id):'')+
   (r.extension?button('attachment',t('Download attachment','تنزيل المرفق'),r.id):'')+
   (pending?(r.status==='checking'?button('check',t('Check','تدقيق'),r.id):button('approve',r.status==='second'&&named(r)?t('Final approval','الاعتماد النهائي'):t('Approve & sign','اعتماد وتوقيع'),r.id))+(named(r)?button('return',t('Return for correction','إعادة للتصحيح'),r.id):'')+button('reject',label('reject'),r.id):'')+
   (r.status==='returned'&&s.me===r.owner?button('resubmit',t('Correct and resubmit','تصحيح وإعادة الإرسال'),r.id):'')+
   (reassignable(s,r)?button('reassign',t('Change approver','تغيير المعتمِد'),r.id):'')+
   (run?button('complete',r.payment?t('Record payment','تسجيل السداد'):label('complete'),r.id)+(r.kind!=='Payment'?button('pay',t('Request payment','طلب دفع'),r.id):''):'')+
   (cancellable(s,r)?button('cancel',t('Cancel request','إلغاء الطلب'),r.id):'')+
   (['approved','completed'].includes(r.status)?button('preview',t('Signed form / PDF','النموذج الموقّع / PDF'),r.id):'');
 }
 // Prepared → Checked (payments) → Approved → Paid / Done, with who did each step.
 function steps(s,r){
  // After a return for correction the approvals start again: only events since the last resubmission count.
  const since=Math.max(0,r.events.map(e=>e.action).lastIndexOf('resubmit')),live=r.events.slice(since);
  const by=a=>a==='create'?r.events[0]:a==='approve2'?live.filter(e=>e.action==='approve')[1]:live.find(e=>e.action===a),name=u=>s.names?.[String(u).toLowerCase()]||u;
  const list=[['create',t('Prepared','الإعداد'),r.owner]];
  if(r.payment)list.push(['check',t('Checked','المراجعة'),r.checker]);
  // One approval releases a payment; a second step appears only when the request names Approver 2 (or used two before).
  const second=!!r.approver2||r.status==='second'||live.filter(e=>e.action==='approve').length>1;
  if(r.payment)list.push(['approve',second?t('Approval 1','الاعتماد الأول'):t('Approved','الاعتماد'),r.approver1||''],...(second?[['approve2',t('Approval 2','الاعتماد الثاني'),r.approver2||'']]:[]));else list.push(['approve',t('Approved','اعتماد المدير'),'']);
  list.push(['complete',r.payment?t('Paid','السداد'):t('Done','التنفيذ'),r.officer]);
  let open=false;
  return '<ol class="rqSteps">'+list.map(([a,title,who])=>{
   const e=r.status==='returned'&&a!=='create'?null:by(a),state=e?'done':open||['rejected','cancelled','returned'].includes(r.status)?'':'current';
   if(!e)open=true;
   return '<li data-state="'+state+'"><b>'+title+'</b><small><bdi>'+esc(e?name(e.by):who?name(who):waiting(s,r)&&state==='current'?waiting(s,r):'—')+'</bdi>'+(e?' · '+esc(auditRiyadh(e.at)):'')+'</small></li>';
  }).join('')+'</ol>';
 }
 let filters={scope:'all',size:25},sequence=0,debounce;
 const scopes=()=>({all:t('All requests','كل الطلبات'),tasks:t('My actions','المطلوب مني'),reviews:t('My approvals','اعتماداتي'),mine:t('Submitted by me','طلباتي'),service:t('Services','الخدمات'),payment:t('Payments','المدفوعات'),ready:t('Ready to pay','جاهز للدفع'),done:t('Completed','المنجزة')});
 async function readPage(params={...filters,offset}){
  const response=await fetch('/api/requests?'+new URLSearchParams({...params,page:1}),{headers:{'X-ERP':'1'},cache:'no-store'});
  const data=await response.json();if(!response.ok)throw Error(data.error||response.status);
  return data;
 }
 async function updatePage(){
  const ticket=++sequence;
  try{
   const result=await readPage();
   if(ticket!==sequence||!dialog?.isConnected)return;
   state=result;renderList();
  }catch(e){if(ticket===sequence)alert(e.message)}
 }
 const headers=()=>[t('Reference','المرجع'),t('Date','التاريخ'),t('Type','النوع'),t('Requester','مقدم الطلب'),t('Payee','المستفيد'),t('Purpose','الغرض'),t('Amount (SAR)','المبلغ (ر.س)'),t('Status','الحالة'),t('Waiting on','بانتظار'),t('Officer','المنفذ')];
 const dateOf=r=>r.payment?.date||auditRiyadh(r.events[0].at).slice(0,10);
 const cells=r=>[ref(r),dateOf(r),t(r.kind,words[r.kind]||r.kind),state.names[r.owner]||r.owner,r.payment?.payee||'',r.detail,r.amount||'',stageOf(r),waiting(state,r),r.officerName||who(state,r.officer)||''];
 function renderList(){
  const s=state;offset=s.offset;
  dialog.querySelector('#rqTabs').innerHTML=Object.entries(scopes()).map(([k,v])=>'<button type="button" data-do="scope" data-scope="'+k+'" aria-pressed="'+(filters.scope===k)+'">'+v+' <b>'+s.counts[k]+'</b></button>').join('');
  const head=[t('Request / Date','الطلب والتاريخ'),t('Requester / Purpose','مقدم الطلب والغرض'),t('Amount (SAR)','المبلغ (ر.س)'),t('Status','الحالة'),t('Waiting on','بانتظار'),t('Actions','الإجراءات')];
  const body=s.rows.map(r=>{
   const next=waiting(s,r);
   const td=(i,html)=>'<td data-label="'+head[i]+'">'+html+'</td>';
   return '<tr data-status="'+esc(r.status)+'">'+td(0,button('detail',ref(r),r.id)+'<small>'+esc(dateOf(r))+' · '+label(r.kind)+'</small>')+
    td(1,'<strong>'+esc(r.payment?.payee||s.names[r.owner]||r.owner)+'</strong><small class="rqPurpose">'+esc(r.detail)+'</small>')+
    td(2,r.amount?fmt(r.amount):'—')+td(3,'<span class="pill">'+stageOf(r)+'</span>')+td(4,esc(next||'—'))+
    td(5,'<article data-status="'+esc(r.status)+'"><div class="bar">'+button('detail',t('View','عرض'),r.id)+actions(s,r)+'</div></article>')+'</tr>';
  }).join('');
  dialog.querySelector('#rqList').innerHTML=body?'<table><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table>':'<div class="rqEmpty">'+t('No matching requests','لا توجد طلبات مطابقة')+'</div>';
  const pages=Math.ceil(s.total/s.limit);
  dialog.querySelector('#rqPages').innerHTML=(offset?button('first','«')+button('back','‹'):'')+'<bdi>'+(s.total?offset+1:0)+' – '+(offset+s.rows.length)+' / '+s.total+'</bdi>'+(pages>1?'<input aria-label="'+t('Page','الصفحة')+'" type="number" min="1" max="'+pages+'" value="'+(offset/s.limit+1)+'" id="rqJump">':'')+(offset+s.limit<s.total?button('next','›')+button('last','»'):'');
 }
 function detail(r){
  const pane=dialog.querySelector('#rqDetail');
  const s=state,next=waiting(s,r),mine=actions(s,r).replace(/<button[^>]*data-do="preview"[^]*?<\/button>/,'');
  const paid=r.status==='completed'&&r.events.findLast(e=>e.action==='complete');
  const note=next&&!review(s,r)&&!(r.status==='approved'&&s.me===r.officer)?'<p class="rqWait">'+t('Waiting for ','بانتظار ')+'<bdi>'+esc(next)+'</bdi>'+t('. You can view it but not act on it.','. يمكنك الاطلاع عليه فقط.')+'</p>':'';
  pane.innerHTML='<div class="rqFoot">'+button('list',t('Back to requests','عودة للطلبات'))+'<div class="bar">'+mine+button('printOne',t('Print / PDF','طباعة / PDF'),r.id)+'</div></div><section><h2>'+esc(S.company.nameEn)+' · '+ref(r)+'</h2><p class="rqPurposeTitle">'+esc(r.detail)+'</p>'+steps(s,r)+note+
   (paid&&r.payment?'<p class="rqPaid">'+t('Paid ','تم السداد ')+'<bdi>'+esc(paid.date||'')+'</bdi> · '+t('from ','من ')+'<bdi>'+esc(paid.account||'')+'</bdi> · '+t('ref. ','مرجع ')+'<bdi>'+esc(paid.reference||'')+'</bdi> · '+t('by ','بواسطة ')+'<bdi>'+esc(s.names[paid.by?.toLowerCase()]||paid.by)+'</bdi></p>':'')+
   '<dl class="rqInfo">'+cells(r).map((v,i)=>'<div><dt>'+headers()[i]+'</dt><dd>'+esc(String(v||'—'))+'</dd></div>').join('')+'</dl>'+paymentInfo(r)+'<h3>'+t('History','سجل الإجراءات')+'</h3>'+timeline(r)+'</section>';
  pane.hidden=false;pane.scrollIntoView?.({block:'start'});window.scrollTo(0,0);
 }
 async function output(action,control){
  const snapshot={...filters},owner=dialog;
  const popup=action==='print'?window.open('','_blank'):null;
  if(action==='print'&&!popup)throw Error(t('Allow print windows','اسمح بفتح نافذة الطباعة'));
  const title=control.textContent;control.disabled=true;
  try{
   const first=JSON.stringify(await api(null,0,true)),rows=[];
   let cursor=0;
   for(;;){
    const batch=await readPage({...snapshot,batch:1,cursor});
    if(owner!==dialog){popup?.close();return}
    for(const r of batch.rows)rows.push(cells(r));
    control.textContent=String(rows.length);
    if(batch.rows.length<200)break;
    cursor=batch.rows.at(-1).id;
   }
   if(first!==JSON.stringify(await api(null,0,true)))throw Error(t('Records changed. Retry export.','تغيّرت البيانات، أعد التصدير.'));
   if(!rows.length)throw Error(t('No matching requests','لا توجد طلبات مطابقة'));
   const header=headers();
   if(action==='excel'){
    xlsDownload('Sumou-Requests-'+snapshot.scope+'.xlsx',t('Requests','الطلبات'),header,rows.map(row=>row.map((v,i)=>i===6&&v!==''?Number(v):v)),[6],{title:scopes()[snapshot.scope]+' ('+rows.length+')',subtitle:S.company.nameEn});
   }else if(popup){
    const markup='<h2>'+esc(S.company.nameEn)+' · '+scopes()[snapshot.scope]+' ('+rows.length+')</h2><p>'+esc([snapshot.from,snapshot.to,snapshot.status,snapshot.owner,snapshot.officer,snapshot.q].filter(Boolean).join(' · '))+'</p><table><thead><tr>'+header.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+esc(String(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
    reportPrint(markup,false,popup);
   }else{
    const quote=v=>'"'+String(v).replace(/^(?=\s*[=+@-])/,"'").replace(/"/g,'""')+'"';
    const blob=new Blob(['\ufeff',...[header,...rows].map(row=>row.map(quote).join(',')+'\r\n')],{type:'text/csv;charset=utf-8'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='Sumou-Requests-'+snapshot.scope+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
   }
  }catch(e){popup?.close();throw e}
  finally{control.disabled=false;control.textContent=title}
 }
 async function show(){
  const ticket=++sequence,result=await refresh(true);if(!result||sequence!==ticket)return;state=result;
  if(!dialog){
   dialog=document.createElement('section');dialog.id='requestsPanel';document.getElementById('app').after(dialog);window.scrollTo(0,0);
   dialog.close=()=>{clearTimeout(debounce);sequence++;dialog.remove();dialog=null;state=null;offset=0;filters={scope:'all',size:25};window.scrollTo(0,0)};
   dialog.onchange=e=>{
    if(e.target.id==='rqJump'){if(e.target.checkValidity()&&e.target.value){offset=(Number(e.target.value)-1)*state.limit;updatePage()}return}
    if(e.target.dataset.field)filterChanged(e.target);
   };
   dialog.oninput=e=>{if(e.target.dataset.field==='q'){clearTimeout(debounce);debounce=setTimeout(()=>filterChanged(e.target),280)}};
   dialog.onclick=e=>{const b=e.target.closest('[data-do]');if(b)act(b.dataset.do,+b.dataset.id,b).catch(e=>alert(e.message))};
   dialog.onsubmit=e=>{e.preventDefault();submit(e.target).catch(e=>alert(e.message))};
  }
  const s=state;
  const title=t('Requests & approvals','الطلبات والاعتمادات');
  const typeField='<label>'+t('Request type','نوع الطلب')+'<input required name="kind" list="rqKinds" maxlength="70" placeholder="'+t('Choose or type a request','اختر نوعًا أو اكتب طلبًا')+'"></label>';

  const officers='<option value="">'+t('Choose a person','اختر شخصًا')+'</option>'+s.users.map(u=>'<option value="'+esc(u)+'">'+esc(s.names?.[u]&&s.names[u]!==u?s.names[u]+' (@'+u+')':u)+'</option>').join('');
  const payFields=fields.slice(0,-1).map(([key,en,ar,type])=>`<label>${t(en,ar)}${Array.isArray(type)?'<select name="'+key+'">'+opts(type)+'</select>':'<input name="'+key+'" maxlength="150" type="'+(type||'text')+'" '+(type==='number'?'min="0.01" step=".01" inputmode="decimal"':'')+'>'}</label>`).join('');
  // The creator picks the checker and the approver from users holding those rights; a second approver is optional.
  const eligible=right=>s.users.filter(u=>u!==s.me&&s.rights?.[u]?.[right]);
  const chooser=['check','approve1'].every(k=>eligible(k).length);
  const pick=(name,right,en,ar,none='—')=>'<label>'+t(en,ar)+'<select name="'+name+'"><option value="">'+none+'</option>'+eligible(right).map(u=>'<option value="'+esc(u)+'">'+esc(s.names?.[u]||u)+'</option>').join('')+'</select></label>';
  const people=chooser?'<div class="rqFields rqPeople">'+pick('checker','check','Checker','المدقق')+pick('approver1','approve1','Approver','المعتمِد')+(eligible('approve2').length?pick('approver2','approve2','Second approver (optional)','معتمِد ثانٍ (اختياري)',t('None','بدون')):'')+'</div><p class="rqHint">'+t('One approval is enough; add a second approver only when needed. Different people; you cannot choose yourself. Only users with approval rights are listed.','يكفي اعتماد واحد، وأضف معتمِدًا ثانيًا عند الحاجة فقط. أشخاص مختلفون ولا يمكنك اختيار نفسك. تظهر فقط أسماء من لديهم صلاحية الاعتماد.')+'</p>':'';
  const rightsTable='<form data-action="rights"><h4>'+t('Approval rights','صلاحيات الاعتماد')+'</h4><table class="rqRights"><thead><tr><th>'+t('User','المستخدم')+'</th><th>'+t('Can check','مدقق')+'</th><th>'+t('Approver 1','المعتمِد الأول')+'</th><th>'+t('Approver 2','المعتمِد الثاني')+'</th></tr></thead><tbody>'+s.users.map(u=>'<tr><td>'+esc(s.names?.[u]||u)+' <small>@'+esc(u)+'</small></td>'+['check','approve1','approve2'].map(k=>'<td><input type="checkbox" data-user="'+esc(u)+'" data-right="'+k+'" aria-label="'+esc((s.names?.[u]||u)+' · '+k)+'" '+(s.rights?.[u]?.[k]?'checked':'')+'></td>').join('')+'</tr>').join('')+'</tbody></table><button>'+t('Save approval rights','حفظ صلاحيات الاعتماد')+'</button></form>';
  const approverSignature=!s.admin&&(s.rights?.[s.me]?.approve1||s.rights?.[s.me]?.approve2)?'<details class="rqAdmin"><summary>'+t('My signature','توقيعي')+' <small>'+(s.signed?t('Signature saved','التوقيع محفوظ'):t('Needed before you approve','مطلوب قبل الاعتماد'))+'</small></summary><form data-action="signature"><label>'+t('My signature · PNG or JPEG','توقيعي · PNG أو JPEG')+'<input required type="file" name="file" accept="image/png,image/jpeg"></label><button>'+t('Save signature','حفظ التوقيع')+'</button></form></details>':'';
  dialog.setAttribute('aria-label',title);
  dialog.dir=t('ltr','rtl');
  dialog.innerHTML=`
   <header class="rqTop"><h2>${title}</h2><div class="rqTools">
    ${button('reload','↻')}${button('sound',window.ERPAlerts?.sound?'🔔':'🔕')}${button('close','×')}</div></header>
   <div id="rqDetail" hidden></div><div class="rqBody">
   <datalist id="rqKinds">${opts([...new Set([...kinds,...Object.keys(s.routes)])])}</datalist>
   <details id="rqNew"><summary>${t('New request','طلب جديد')}</summary>
    <form data-action="create"><input name="id" type="hidden">
     <div class="rqFields">${typeField}
      <label><span id="rqAmountLabel"></span><input name="amount" type="number" inputmode="decimal" step=".01" min="0" max="10000000000" placeholder="0.00"></label>
     </div>
     <label>${t('Service officer','منفذ الخدمة')}<select name="officer" required>${officers}</select><small id="rqIdentity" aria-live="polite" dir="auto"></small></label>
     <fieldset id="rqPay" hidden disabled><legend>${chooser?t('Payment · accountant → checker → approver 1 → approver 2 → payment recorded','الدفع · المحاسب ← المدقق ← المعتمِد الأول ← المعتمِد الثاني ← تسجيل السداد'):t('Payment · requester → checker → two separate manager approvals → officer pays','الدفع · مقدم الطلب ← المراجع ← اعتماد مديرين مختلفين ← المنفذ يسدد')}</legend><div class="rqFields">${payFields}</div>${people}<label>${t('Attachment · optional · PDF, PNG, JPEG up to 1 MiB','مرفق اختياري · PDF أو صورة حتى 1 ميغابايت')}<input name="attachment" type="file" accept="application/pdf,image/png,image/jpeg"></label></fieldset>
     <label>${t('Employee, purpose and details','الموظف والغرض والتفاصيل')}<textarea maxlength="1200" rows="3" name="detail" required dir="auto" placeholder="${t('Include the employee name, dates and reason','اكتب اسم الموظف والتواريخ وسبب الطلب')}"></textarea></label>
     <div class="rqFoot"><span id="rqOfficer" aria-live="polite"></span>
     <button type="reset" class="ghost">${t('Clear','مسح الحقول')}</button><button>${t('Submit for approval','إرسال للاعتماد')}</button></div>
    </form>
   </details>
   ${s.admin?`<details class="rqAdmin"><summary>${t('Signature & routing','التوقيع وتوجيه الطلبات')} <small>${s.signed?t('Signature saved','التوقيع محفوظ'):t('Signature required','التوقيع مطلوب')}</small></summary>
    <form data-action="signature"><label>${t('My signature · PNG or JPEG','توقيعي · PNG أو JPEG')}<input required type="file" name="file" accept="image/png,image/jpeg"></label><button>${t('Save signature','حفظ التوقيع')}</button></form>
    <form data-action="checker"><label>${t('Payment checker','مدقق طلبات الدفع')}<select required name="officer"><option value="">—</option>${opts(s.users.filter(u=>!s.managers.includes(u)))}</select></label><button>${t('Save checker','حفظ المدقق')}</button></form>
    <form data-action="route"><div class="rqFields">${typeField}<label>${t('Assigned officer','مسؤول التنفيذ')}<select name="officer" required><option value="">${t('Select an officer','اختر المسؤول')}</option>${opts(s.users)}</select></label></div>
     <button>${t('Save assignment','حفظ التوجيه')}</button>
     ${Object.entries(s.routes).map(([k,v])=>'<div class="rqFoot">'+label(k)+'<bdi>'+esc(v)+'</bdi></div>').join('')}
    </form>${rightsTable}</details>`:''}${approverSignature}
   <nav id="rqTabs" aria-label="${title}"></nav>
   <div class="rqFilters">
    <label>${t('Search requests','بحث في الطلبات')}<input type="search" data-field="q" maxlength="150" placeholder="${t('Reference, payee, purpose, PO…','الرقم، المستفيد، الغرض، أمر الشراء…')}"></label>
    <label>${t('Status','الحالة')}<select data-field="status"><option value="">${t('All','الكل')}</option>${opts(['checking','pending','second','returned','approved','completed','rejected','cancelled'])}</select></label>
    <label>${t('Officer','المنفذ')}<select data-field="officer">${officers}</select></label>
    <label>${t('Requester','مقدم الطلب')}<select data-field="owner">${officers}</select></label>
    <label>${t('From','من')}<input type="date" data-field="from"></label>
    <label>${t('To','إلى')}<input type="date" data-field="to"></label>
    ${button('reset',t('Reset','مسح الفلاتر'))}
   </div>
   <div class="rqFoot"><div class="bar"><select data-field="sort" aria-label="${t('Order','الترتيب')}"><option value="new">${t('Newest first','الأحدث أولًا')}</option><option value="old">${t('Oldest first','الأقدم أولًا')}</option></select><select aria-label="${t('Page size','حجم الصفحة')}" data-field="size">${opts(['25','50','100'])}</select></div><div class="bar">${button('excel',t('Export Excel','تصدير Excel'))}${button('csv',t('Export CSV','تصدير CSV'))}${button('print',t('Print / PDF','طباعة / PDF'))}</div></div>
   <div id="rqList"></div><div id="rqPages"></div></div>`;
  const f=dialog.querySelector('#rqNew form');
  const checkerField=dialog.querySelector('[data-action=checker] select');
  if(checkerField)checkerField.value=s.checker;
  // The manager's payment checker stays the default choice on a new request.
  const defaultChecker=dialog.querySelector('#rqPay select[name=checker]');
  if(defaultChecker&&eligible('check').includes(s.defaultChecker))defaultChecker.value=s.defaultChecker;
  const x=f.elements,payBox=f.querySelector('#rqPay');
  const today=new Date(Date.now()+10800000).toISOString().slice(0,10);
  x.date.defaultValue=today;
  if(typeof reconciliationAccounts==='function'&&Array.isArray(S.coa)&&Array.isArray(S.journals)){
   const list=document.createElement('datalist');list.id='rqCash';
   for(const a of reconciliationAccounts()){const o=document.createElement('option');o.value=a.account;o.label=a.name;list.append(o)}
   f.append(list);x.account.setAttribute('list',list.id);
  }
  function calc(){
   const net=Math.round(Number(x.net.value)*100);
   x.amount.value=((net+Math.round(net*Number(x.rate.value)/100))/100).toFixed(2);
   x.iban.required=x.method.value==='Transfer';x.iban.parentElement.hidden=!x.iban.required;
   if(!x.iban.required)x.iban.value='';
   x.requiredBy.min=x.date.value;
  }
  payBox.oninput=calc;payBox.onchange=calc;
  let lookup=0;
  async function showOfficer(){
   const token=++lookup,officer=x.officer.value,out=f.querySelector('#rqIdentity');
   out.textContent='';
   if(!officer||x.kind.value.trim()==='Payment')return;
   out.textContent=t('Loading…','جارٍ التحميل…');
   try{
    const details=await api({action:'officerDetails',officer});
    if(token===lookup)out.textContent=details.officerName+' · '+t('National ID / Iqama','الهوية أو الإقامة')+' · '+(details.officerIdentity||t('Not registered','غير مسجّل'));
   }catch(e){if(token===lookup)out.textContent=e.message}
  }
  x.officer.onchange=showOfficer;
  function syncType(){
   const kind=f.elements.kind.value.trim(),pay=kind==='Payment';
   if(pay!==x.amount.readOnly)x.amount.value='';
   x.amount.readOnly=pay;
   payBox.hidden=payBox.disabled=!pay;
   for(const el of payBox.querySelectorAll('input,select'))el.required=el.name!=='bill';
   x.attachment.required=false;
   if(pay)calc();
   if(Object.hasOwn(s.routes,kind))x.officer.value=s.routes[kind];
   showOfficer();
   f.elements.amount.required=pay;
   f.elements.amount.min=pay?'0.01':'0';
   dialog.querySelector('#rqAmountLabel').textContent=pay?t('Total incl. VAT (SAR)','الإجمالي شامل الضريبة'):t('Amount (SAR) · optional','المبلغ (ر.س) · اختياري');
   dialog.querySelector('#rqOfficer').textContent=t('The officer receives this only after approval','يصل الطلب للمنفذ بعد الاعتماد فقط');
  }
  const choices=document.createElement('select');choices.id='rqChoice';choices.required=true;
  choices.setAttribute('aria-label',t('Choose request type','اختر نوع الطلب'));
  choices.innerHTML='<option value="">'+t('Choose request type','اختر نوع الطلب')+'</option>'+opts([...new Set([...kinds,...Object.keys(s.routes)])])+'<option value="__custom">'+t('Other · specify','أخرى · اكتب النوع')+'</option>';
  choices.onchange=()=>{
   const custom=choices.value==='__custom';
   x.kind.hidden=!custom;x.kind.required=custom;
   x.kind.value=custom?'':choices.value;
   x.officer.value='';
   syncType();
   if(custom)x.kind.focus();
  };
  f.onreset=()=>{choices.disabled=false;x.kind.readOnly=false;x.id.value='';queueMicrotask(()=>{if(!x.id.value)choices.onchange()})};
  x.kind.oninput=syncType;
  x.kind.before(choices);
  choices.onchange();
  for(const [key,name] of Object.entries({close:t('Close','إغلاق'),sound:t('Toggle sound','تبديل الصوت'),reload:t('Refresh','تحديث')})){
   const el=dialog.querySelector('[data-do='+key+']');el.title=name;el.setAttribute('aria-label',name);
  }
  for(const el of dialog.querySelectorAll('[data-field]'))if(filters[el.dataset.field])el.value=filters[el.dataset.field];
  renderList();
 }
 function filterChanged(el){
  if(!dialog?.contains(el))return;clearTimeout(debounce);
  filters[el.dataset.field]=el.value;offset=0;updatePage();
 }
 async function submit(form){
  const data=Object.fromEntries(new FormData(form));data.action=form.dataset.action;
  if(data.action==='rights'){data.rights={};for(const box of form.querySelectorAll('input[data-user]'))(data.rights[box.dataset.user]??={})[box.dataset.right]=box.checked;}
  if(data.attachment?.size){
   if(data.attachment.size>1048576)throw Error(t('File exceeds 1 MiB','حجم المرفق يتجاوز 1 ميغابايت'));
   data.attachment=await new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(data.attachment);
   });
  }else delete data.attachment;
  if(data.file){
   const bmp=await createImageBitmap(data.file),c=document.createElement('canvas'),scale=Math.min(1,520/bmp.width,210/bmp.height);
   c.width=bmp.width*scale;c.height=bmp.height*scale;c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);bmp.close();data.image=c.toDataURL();if(data.image.length>174780)throw Error(t("Choose a smaller signature","اختر صورة توقيع أصغر"));delete data.file;
  }
  if(data.kind==='Payment'&&data.action==='create')data.vat=Number(data.rate);
  const btn=form.querySelector('button:not([type=reset])');if(btn.disabled)return;btn.disabled=true;
  try{await api(data);if(data.action==='create'){offset=0;filters={scope:'all',size:25}}await show()}finally{btn.disabled=false}
 }
 async function act(action,id,control){
  if(action==='list'){const pane=dialog.querySelector('#rqDetail');pane.hidden=true;pane.innerHTML='';return updatePage()}
  if(action==='printOne')return reportPrint(dialog.querySelector('#rqDetail section').outerHTML,true);
  if(action==='excel'&&typeof xlsDownload!=='function')throw Error(t('Excel export unavailable','تصدير Excel غير متاح'));
  if(action==='close')return dialog.close();
  if(action==='reload')return dialog.querySelector('details[open]')?updatePage():show();
  if(action==='sound')return window.ERPAlerts?.settings();
  if(action==='scope'){filters.scope=control.dataset.scope;offset=0;return updatePage()}
  if(action==='reset'){filters={scope:'all',size:25};offset=0;return show()}
  if(['print','csv','excel'].includes(action)){clearTimeout(debounce);filters.q=dialog.querySelector('[data-field=q]').value;return output(action,control)}
  if(['first','last','next','back'].includes(action)){offset=action==='first'?0:action==='last'?state.total:offset+(action==='next'?1:-1)*state.limit;await updatePage();return dialog?.querySelector('#rqList').scrollIntoView({block:'start'})}
  const r=state.rows.find(x=>x.id===id);
  if(action==='detail')return detail(r);
  if(action==='attachment'){
   const {content}=await api({action,id});
   const a=document.createElement('a');a.download=ref(r)+'.'+r.extension;a.href=content;a.click();return;
  }
  if(action==='pay'){
   const d=dialog.querySelector('#rqNew'),f=d.querySelector('form');d.open=true;d.scrollIntoView({block:'start'});f.reset();f.elements.id.value=id;const select=f.querySelector('#rqChoice');select.value='Payment';select.onchange();select.disabled=true;f.elements.kind.oninput();f.elements.kind.readOnly=true;f.elements.amount.value='';f.elements.detail.value=ref(r)+' · '+r.detail;f.elements.officer.focus();return;
  }
  if(action==='preview'){
   const {image,firstImage}=await api({action,id});
   const pane=document.createElement('dialog');pane.style.cssText='width:min(700px,92vw);border:0;border-radius:14px;padding:30px;color:#153955;overflow-wrap:anywhere';
   const company=S.company;
   pane.innerHTML=`<section style="font:14px/1.7 Arial;color:#143957;overflow-wrap:anywhere">
    <header style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;border-bottom:3px solid #05637d;padding-bottom:12px">
     <img src="/login-assets/sumou-logo.png" style="width:100px" alt="Sumou">
     <div><strong>${esc(company.nameEn)}</strong><br>${esc(company.nameAr||'')}<br>${esc([company.street,company.city,company.phone].filter(Boolean).join(' · '))}
     <br>${esc([company.crn&&'CR '+company.crn,company.vatNo&&'VAT '+company.vatNo].filter(Boolean).join(' · '))}</div></header>
    <h2>${label(r.kind)} · <bdi>${ref(r)}</bdi></h2>
    <p>${label(r.status)} · ${t('Requester','مقدم الطلب')}: ${esc(r.owner)} · ${t('Officer','المنفذ')}: ${esc(r.officerName||r.officer||'—')}</p>
    ${r.officerIdentity?'<p>'+t('National ID / Iqama','رقم الهوية أو الإقامة')+' · <bdi>'+esc(r.officerIdentity)+'</bdi></p>':''}
    <p style="white-space:pre-wrap">${esc(r.detail)}</p>${paymentInfo(r)}
    <strong>${r.amount?fmt(r.amount)+' SAR':''}</strong>
    ${r.parent?'<div>'+t('Related request','الطلب المرتبط')+' · '+ref({id:r.parent})+'</div>':''}
    <h3>${t('History','سجل الإجراءات')}</h3>${timeline(r)}
    <div style="display:flex;flex-wrap:wrap;gap:16px;border-top:1px solid #aac3d4;margin-top:16px;break-inside:avoid">
    ${r.events.filter(e=>e.action==='approve').map((e,i)=>'<figure style="margin:12px"><figcaption>'+esc(e.by)+'</figcaption><img style="max-width:160px;max-height:80px" src="'+esc(firstImage&&!i?firstImage:image)+'"></figure>').join('')}</div>
   </section><button>${t('Print / PDF','طباعة / PDF')}</button> <button>${t('Close','إغلاق')}</button>`;
   document.body.append(pane);pane.onclose=()=>pane.remove();pane.lastChild.onclick=()=>pane.close();pane.querySelector('button').onclick=()=>reportPrint(pane.querySelector('section').outerHTML,true);pane.showModal();return;
  }
  if(action==='approve'&&!confirm(t('Sign and approve ','توقيع واعتماد ')+ref(r)+'?'))return;
  if(action!=='approve'){
   const reject=action==='reject'||action==='return',note=action==='note',optional=['remind','check','assign','cancel','resubmit'].includes(action),pane=document.createElement('dialog');
   const stepsOpen={checker:['checking','returned'],approver1:['checking','pending','returned'],approver2:['checking','pending','second','returned']};
   const holders=right=>state.users.filter(u=>u!==r.owner&&state.rights?.[u]?.[right]);
   const extra=action==='resubmit'&&r.payment?'<label>'+t('Purpose and details','الغرض والتفاصيل')+'<textarea name="detail" rows="2" maxlength="1200" dir="auto">'+esc(r.detail)+'</textarea></label><div class="rqFields">'+
     [['payee','Payee','المستفيد'],['bill','PO / Bill (optional)','مرجع الشراء أو الفاتورة (اختياري)'],['requiredBy','Required by','مطلوب قبل','date'],['account','Pay from','حساب الدفع'],['iban','IBAN','آيبان المستفيد'],['net','Net SAR','قبل الضريبة','number']].map(([k,en,ar,type])=>'<label>'+t(en,ar)+'<input name="'+k+'" type="'+(type||'text')+'" '+(type==='number'?'step=".01" min="0.01"':'')+' value="'+esc(String(r.payment[k]??''))+'"></label>').join('')+
     '<label>'+t('VAT %','نسبة الضريبة')+'<select name="vat">'+['15','0'].map(v=>'<option '+(String(r.payment.rate)===v?'selected':'')+'>'+v+'</option>').join('')+'</select></label><label>'+t('Method','طريقة الدفع')+'<select name="method">'+['Transfer','Cheque','Cash'].map(v=>'<option value="'+v+'" '+(r.payment.method===v?'selected':'')+'>'+label(v)+'</option>').join('')+'</select></label></div>'
     :action==='reassign'?'<div class="rqFields"><label>'+t('Step','الخطوة')+'<select name="step" required>'+Object.entries(stepsOpen).filter(([,st])=>st.includes(r.status)).map(([k])=>'<option value="'+k+'">'+label(k)+' · '+esc(state.names?.[r[k]]||r[k])+'</option>').join('')+'</select></label><label>'+t('New person','الشخص الجديد')+'<select name="person" required></select></label></div>':'';
   pane.id='rqDecision';pane.dir=dialog.dir;
   pane.innerHTML=`<form><h3>${label(action)} · <bdi>${ref(r)}</bdi></h3>
    <div>${label(r.kind)} · <bdi>${esc(r.owner)}</bdi> ${r.amount?fmt(r.amount)+' SAR':''}</div>
    ${extra}<label>${action==='assign'?t('Officer','المنفذ'):note?t('Note to requester','ملاحظة لصاحب الطلب'):optional?t('Note (optional)','ملاحظة اختيارية'):action==='return'?t('What needs correcting','المطلوب تصحيحه'):action==='reassign'?t('Reason for the change','سبب التغيير'):reject?t('Reason for rejection','سبب الرفض'):t('Execution or bank reference','مرجع التنفيذ أو التحويل البنكي')}
    ${action==='assign'?'<select required name="officer"><option value="">—</option>'+opts(state.users)+'</select>':'<textarea '+(optional?'':'required')+' rows="3" maxlength="'+(reject||note?500:150)+'" dir="auto"></textarea>'}</label>
    ${action==='complete'&&r.payment?'<label>'+t('Posted payment voucher no.','رقم سند الصرف المرحّل')+'<input name="voucher" required></label><label>'+t('Paid on','تاريخ السداد')+'<input type="date" name="date" required></label><label>'+t('Paid from','حساب السداد')+'<input name="account" required value="'+esc(r.payment.account)+'"></label>':''}<div role="alert"></div><div class="bar"><button type="button" class="ghost">${t('Cancel','إلغاء')}</button><button type="submit">${label(action)}</button></div></form>`;
   document.body.append(pane);
   if(action==='reassign'){
    const step=pane.querySelector('[name=step]'),person=pane.querySelector('[name=person]');
    const fill=()=>{const k=step.value,others=['checker','approver1','approver2'].filter(x=>x!==k).map(x=>r[x]);person.innerHTML='<option value="">—</option>'+holders({checker:'check',approver1:'approve1',approver2:'approve2'}[k]).filter(u=>!others.includes(u)&&u!==r[k]).map(u=>'<option value="'+esc(u)+'">'+esc(state.names?.[u]||u)+'</option>').join('');};
    step.onchange=fill;fill();
   }
   pane.onclose=()=>pane.remove();
   pane.querySelector('button').onclick=()=>pane.close();
   pane.onsubmit=async e=>{
    e.preventDefault();
    const reference=pane.querySelector('textarea:not([name])')?.value.trim()||'',msg=pane.querySelector('[role=alert]');
    if(!optional&&!reference){msg.textContent=t('Enter a reference or reason','أدخل المرجع أو السبب');return}
    const btn=pane.querySelector('[type=submit]');btn.disabled=true;
    try{await api({action,id,reference,...Object.fromEntries(new FormData(e.target))});pane.close();await show()}
    catch(err){if(pane.open)msg.textContent=err.message;else alert(err.message)}
    finally{btn.disabled=false}
   };
   pane.showModal();return;
  }
  await api({action,id,reference:''});await show();

 }
 document.addEventListener('click',e=>{
  if(dialog&&e.target.closest?.('#nav button,#nav a,[onclick*="go("],[data-view],[data-app]')&&!dialog.contains(e.target))dialog.close();
 });
 window.loadRequestHistory=load;
 window.closeRequests=()=>dialog?.close();
 window.openRequests=(settings=false)=>show().then(()=>{
  if(settings==='payment'||settings?.payment){
   const choice=dialog.querySelector('#rqChoice');
   if(choice){dialog.querySelector('#rqNew').open=true;choice.value='Payment';choice.dispatchEvent(new Event('change',{bubbles:true}));choice.focus();if(settings?.payment){const x=choice.form.elements;for(const key of ['payeeType','payee','bill','net','vat','detail'])if(x[key])x[key].value=settings[key];x.net.dispatchEvent(new Event('input',{bubbles:true}))}}
  }
  if(settings===true&&state.admin){
   const section=dialog.querySelector('.rqAdmin');section.open=true;
   section.querySelector('[data-action=checker] select').focus();
  }
 }).catch(e=>alert(e.message));
 window.refreshRequests=()=>refresh().catch(()=>{});
 setInterval(()=>{if(!document.hidden||!window.ERPAlerts?.push)window.refreshRequests()},30000);
 window.addEventListener('load',()=>setTimeout(()=>refresh().catch(()=>{}),1500));
})();
function requestReference(r){return (r.payment?'PRF-'+r.payment.date.slice(0,4)+'-':'REQ-')+String(r.id).padStart(6,'0')}
function reportPrint(html,portrait=false,w=window.open('','_blank')){
 if(!w)return alert('Allow print windows');
 w.opener=null;w.document.write('<!doctype html><html dir="'+document.documentElement.dir+'"><meta charset="utf-8"><style>@page{size:A4 '+(portrait?'portrait':'landscape')+';margin:12mm}dl.rqInfo{display:grid;grid-template-columns:1fr 1fr;gap:6px}dt{color:#546777}dd{margin:0;font-weight:bold}body{font:12px Arial;color:#153955}table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{padding:7px;border:1px solid #adc3d3;overflow-wrap:anywhere}th{background:#e3edf4}thead{display:table-header-group}tr{break-inside:avoid}</style><body>'+html+'</body></html>');w.document.close();Promise.all([...w.document.images].map(i=>i.decode())).then(()=>{w.focus();w.print()});
}
let activityPage=0,requestEvents=[],verifiedEvents=null;
const auditText=(en,ar)=>document.documentElement?.lang==='ar'?ar:en;
function activityPanel(){
 activityPage=0;requestEvents=[];verifiedEvents=null;
 if(window.ERPCloud?.active)setTimeout(async()=>{
  try{
   const response=await fetch('/api/activity',{headers:{'X-ERP':'1'}});
   if(!response.ok)throw Error('Audit unavailable');
   const {events}=await response.json();
   const s=ERPCloud.state.user?.role==='admin'?await window.loadRequestHistory():{rows:[]};
   if(!document.querySelector('#activityTable'))return;
   verifiedEvents=events;requestEvents=s.rows.flatMap(r=>r.events.map(e=>({...e,section:'Requests',ref:requestReference(r),detail:[r.kind,e.reference].filter(Boolean).join(' · ')})));
   activityOutput();
  }catch{const n=document.querySelector('#activityWarning');if(n)n.textContent=auditText('Request history unavailable','تعذر تحميل سجل الطلبات')}
 },0);
 return `<div class="bar" style="flex-wrap:wrap">
 <label>${auditText('Search user, document or action','بحث بالمستخدم أو المستند أو العملية')}<input id="activityQuery" type="search" oninput="activityOutput('reset')"></label>
 <label>${auditText('From','من')}<input type="date" id="activityFrom" onchange="activityOutput('reset')"></label>
 <label>${auditText('To','إلى')}<input type="date" id="activityTo" onchange="activityOutput('reset')"></label>
 <button onclick="activityOutput('print')">${auditText('Print / PDF','طباعة / PDF')}</button></div>
 <p id="activityWarning"></p><div style="overflow:auto" id="activityTable">${activityOutput('initial')}</div>`;
}
function activityOutput(mode){
 const value=id=>mode==='initial'?'':document.getElementById(id)?.value||'';
 const query=value('activityQuery').trim().toLowerCase(),from=value('activityFrom'),to=value('activityTo');
 const H=auditText(['Date','Time (Riyadh)','Username','Section','Action','Reference','Details'],['التاريخ','الوقت (الرياض)','المستخدم','القسم','الإجراء','المرجع','التفاصيل']);
 const names={supplierTimesheets:'Supplier timesheets',customerTimesheets:'Customer timesheets',bills:'Vendor bills',invoices:'Invoices',suppliers:'Suppliers',customers:'Customers',journal:'Journal',employees:'Employees'};
 const rows=[...(verifiedEvents||S.audit||[]),...requestEvents].filter(Boolean).reverse().sort((a,b)=>String(b.at).localeCompare(String(a.at))).flatMap(a=>{
  const [day,time]=auditRiyadh(a.at).split(' ');
  if(from&&day<from||to&&day>to)return [];
  const legacy=a.action==='cloud save',sections=legacy?String(a.detail).split(/,\s*/).filter(k=>!['seq','hrNotices','calendarFired'].includes(k)):[a.section||''];
  if(!sections.length)return [];
  const row=[day,time||'',a.by||'—',sections.map(k=>Object.hasOwn(names,k)?names[k]:k.replace(/([a-z])([A-Z])/g,'$1 $2')).join(', '),legacy?auditText('Saved (legacy)','حفظ سابق'):a.action,a.ref||'',legacy?'':a.detail||''];
  return !query||row.join(' ').toLowerCase().includes(query)?[row]:[];
 });
 const title=auditText('Audit trail','سجل التدقيق')+' · '+rows.length;
 if(mode==='excel')return xlsDownload('audit-'+today()+'.xlsx','Audit',H,rows,[],{title,subtitle:S.company.nameEn});
 const pages=Math.max(1,Math.ceil(rows.length/50));
 activityPage=Math.min(pages-1,Math.max(0,mode==='reset'?0:activityPage+(mode==='next'?1:mode==='prev'?-1:0)));
 const subset=mode==='print'?rows:rows.slice(activityPage*50,activityPage*50+50);
 const table='<table class="data" style="width:100%;white-space:normal"><thead><tr>'+H.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+subset.map(r=>'<tr>'+r.map(c=>'<td style="white-space:normal;overflow-wrap:anywhere">'+esc(String(c??''))+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 if(mode==='print')return reportPrint('<h2>'+esc(S.company.nameEn)+' · '+esc(title)+'</h2>'+table);
 const html=`<div class="bar"><strong>${title}</strong><button onclick="activityOutput('prev')" ${activityPage?'':'disabled'}>‹</button> ${activityPage+1} / ${pages} <button onclick="activityOutput('next')" ${activityPage+1<pages?'':'disabled'}>›</button></div>`+table;
 if(mode==='initial')return html;
 document.querySelector('#activityTable').innerHTML=html;
}
