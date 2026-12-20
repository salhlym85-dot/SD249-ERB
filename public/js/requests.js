(()=>{
 if(typeof window.addEventListener!=='function')return;
 const t=(en,ar)=>document.documentElement?.lang==='ar'?ar:en;
 let state,dialog,previous,offset=0;
 const kinds=['Exit / re-entry','Iqama renewal','Insurance','Payment','General'];
 const words={'Exit / re-entry':'خروج وعودة','Iqama renewal':'تجديد إقامة',Insurance:'تأمين',Payment:'دفع',General:'عام',approved:'معتمد',pending:'بانتظار الموافقة',completed:'منجز',rejected:'مرفوض',approve:'اعتماد',reject:'رفض',complete:'تنفيذ',create:'إنشاء'};
 Object.assign(words,{checking:'بانتظار التدقيق',second:'بانتظار المدير الثاني',check:'تدقيق',remind:'تذكير',note:'ملاحظة',assign:'تعيين',Payment:'طلب دفع'});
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
 const review=(s,r)=>r.status==='checking'?r.checker===s.me:['pending','second'].includes(r.status)&&s.admin&&s.me!==r.owner&&r.first!==s.me;
 const waiting=(s,r)=>{
  if(r.status==='checking')return r.checker;
  if(r.status==='approved')return r.officer||t('Assign officer','تعيين منفذ');
  if(['pending','second'].includes(r.status))return s.managers.filter(m=>m!==r.owner&&m!==r.first&&(!r.payment||m!==r.officer)).join(t(' or ',' أو '));
  return '';
 };
 const task=(s,r)=>review(s,r)||r.status==='approved'&&r.officer===s.me;
 async function refresh(full=false){
  const el=document.getElementById('reqCount');if(!el||!window.ERPCloud?.state?.user)return;
  const summary=await api(null,0,true),latest=JSON.stringify(summary);
  el.textContent=t('Requests','الطلبات')+' · '+summary.pending;
  if(previous&&previous!==latest&&!full){
   const updatedState=await load();
   const latestRow=updatedState.rows.reduce((a,r)=>!a||r.events.at(-1).at>a.events.at(-1).at?r:a,null);
   if(latestRow){
    const ev=latestRow.events.at(-1);
    if(ev.by.toLowerCase()!==ERPCloud.state.user.username.toLowerCase())window.ERPAlerts?.emit('requests',ref(latestRow)+' · '+t(ev.action,words[ev.action]||ev.action));
    if(dialog?.open&&!dialog.querySelector('details[open]')&&!document.querySelector('#rqDecision')){state=updatedState;renderList()}
   }
  }
  previous=latest;if(full)return load();
 }
 const opts=items=>items.map(v=>'<option value="'+esc(v)+'">'+label(v)+'</option>').join('');
 const button=(a,l,id=0)=>'<button type="button" data-do="'+a+'" data-id="'+id+'">'+l+'</button>';
 const paymentInfo=r=>r.payment?'<dl class="rqInfo">'+fields.map(([k,en,ar])=>r.payment[k]!==undefined&&r.payment[k]!==''?'<div><dt>'+t(en,ar)+'</dt><dd><bdi>'+esc(String(r.payment[k]))+'</bdi></dd></div>':'').join('')+'</dl>':'';
 const fields=[['date','Request date','تاريخ الطلب','date'],['payeeType','Payee type','نوع المستفيد',['Supplier','Employee','Government','Other']],['payee','Payee','المستفيد'],['bill','PO / Bill (optional)','مرجع الشراء أو الفاتورة (اختياري)'],['priority','Priority','الأولوية',['Normal','Urgent']],['requiredBy','Required by','مطلوب قبل','date'],['method','Method','طريقة الدفع',['Transfer','Cheque','Cash']],['account','Pay from','حساب الدفع'],['iban','IBAN','آيبان المستفيد'],['net','Net SAR','قبل الضريبة','number'],['rate','VAT %','نسبة الضريبة',['15','0']],['vat','VAT SAR','مبلغ الضريبة']];
 Object.assign(words,{Supplier:'مورد',Employee:'موظف',Government:'جهة حكومية',Other:'أخرى',Normal:'عادي',Urgent:'عاجل',Transfer:'تحويل',Cheque:'شيك',Cash:'نقدًا'});
 const timeline=r=>r.events.map(e=>'<div>'+label(e.action)+' · <bdi>'+esc(e.by)+'</bdi> · <bdi>'+esc(auditRiyadh(e.at))+'</bdi> '+esc([e.reference,e.date,e.account].filter(Boolean).join(' · '))+'</div>').join('');
 const ref=r=>requestReference(r);
 function renderList(){
  const s=state,filter=dialog.querySelector('#rqScope').value;
  const all=s.rows.filter(r=>(!dialog.querySelector('#rqTasks').checked||task(s,r))&&
    (filter==='all'||filter==='payment'&&r.kind==='Payment'||filter==='ready'&&r.kind==='Payment'&&r.status==='approved'||filter==='reviews'&&review(s,r)));
  if(offset>=all.length)offset=0;
  dialog.querySelector('#rqList').innerHTML=all.slice(offset,offset+25).map(r=>{
   const pending=review(s,r),run=r.status==='approved'&&s.me===r.officer;
   const next=waiting(s,r);
   const stage=r.payment&&r.status==='pending'?t('Waiting for first approval','بانتظار الاعتماد الأول'):r.status==='second'?t('Waiting for second approval','بانتظار الاعتماد الثاني'):r.status==='checking'?t('Waiting for check','بانتظار التدقيق'):r.payment&&r.status==='approved'?t('Ready to pay','جاهز للسداد'):label(r.status);
   return '<article data-status="'+esc(r.status)+'"><strong>'+ref(r)+' · '+label(r.kind)+'</strong> <span class="pill">'+stage+'</span>'+(next?'<div class="rqWait">'+t('Waiting on','بانتظار')+' · <bdi>'+esc(next)+'</bdi></div>':'')+'<div class="rqOwner">'+t('Requested by','مقدم الطلب')+' · <bdi>'+esc(r.owner)+'</bdi></div><p>'+esc(r.detail)+'</p>'+(r.amount?fmt(r.amount)+' SAR · ':'')+t('Officer','المنفذ')+' · '+esc(r.officerName||r.officer||t('Management','الإدارة'))+(r.parent?' · '+ref({id:r.parent}):'')+paymentInfo(r)+'<details class="rqLog"><summary>'+t('History','سجل الإجراءات')+' ('+r.events.length+')</summary>'+timeline(r)+'</details><div class="bar">'+
    (r.status==='approved'&&!r.officer&&s.admin?button('assign',t('Assign officer','تعيين منفذ'),r.id):'')+
    (r.status==='approved'&&r.officer&&(s.admin||s.me===r.owner)?button('remind',t('Remind officer','تذكير المنفذ'),r.id):'')+
    (run?button('note',t('Note to requester','ملاحظة لصاحب الطلب'),r.id):'')+
    (r.extension?button('attachment',t('Download attachment','تنزيل المرفق'),r.id):'')+
    (pending?(r.status==='checking'?button('check',t('Check','تدقيق'),r.id):button('approve',t('Approve & sign','اعتماد وتوقيع'),r.id))+button('reject',label('reject'),r.id):'')+
    (run?button('complete',r.payment?t('Record payment','تسجيل السداد'):label('complete'),r.id)+(r.kind!=='Payment'?button('pay',t('Request payment','طلب دفع'),r.id):''):'')+
    (['approved','completed'].includes(r.status)?button('preview',t('Signed form / PDF','النموذج الموقّع / PDF'),r.id):'')+'</div></article>';
  }).join('')||'<div class="rqEmpty">'+(dialog.querySelector('#rqTasks').checked?t('No actions pending','لا توجد إجراءات مطلوبة منك'):t('No requests yet','لا توجد طلبات حتى الآن'))+'</div>';
  dialog.querySelector('#rqPages').innerHTML=all.length<=25?'':(offset?button('back','‹'):'')+' '+(all.length?offset+1:0)+'–'+Math.min(all.length,offset+25)+' / '+all.length+' '+(offset+25<all.length?button('next','›'):'');
 }
 async function show(){
  state=await refresh(true);if(!state)return;
  if(!dialog){
   dialog=document.createElement('dialog');dialog.id='requestsPanel';document.body.append(dialog);
   dialog.onclick=e=>{const b=e.target.closest('[data-do]');if(b)act(b.dataset.do,+b.dataset.id).catch(e=>alert(e.message))};
   dialog.onsubmit=e=>{e.preventDefault();submit(e.target).catch(e=>alert(e.message))};
  }
  const s=state;
  const title=t('Requests & approvals','الطلبات والاعتمادات');
  const typeField='<label>'+t('Request type','نوع الطلب')+'<input required name="kind" list="rqKinds" maxlength="70" placeholder="'+t('Choose or type a request','اختر نوعًا أو اكتب طلبًا')+'"></label>';
  const pendingCount=s.rows.filter(r=>task(s,r)).length;
  const officers='<option value="">'+t('Choose a person','اختر شخصًا')+'</option>'+s.users.map(u=>'<option value="'+esc(u)+'">'+esc(s.names?.[u]&&s.names[u]!==u?s.names[u]+' (@'+u+')':u)+'</option>').join('');
  const payFields=fields.slice(0,-1).map(([key,en,ar,type])=>`<label>${t(en,ar)}${Array.isArray(type)?'<select name="'+key+'">'+opts(type)+'</select>':'<input name="'+key+'" maxlength="150" type="'+(type||'text')+'" '+(type==='number'?'min="0.01" step=".01" inputmode="decimal"':'')+'>'}</label>`).join('');
  dialog.setAttribute('aria-label',title);
  dialog.dir=t('ltr','rtl');
  dialog.innerHTML=`
   <header class="rqTop"><h2>${title}</h2><div class="rqTools">
    ${button('reload','↻')}${button('sound',window.ERPAlerts?.sound?'🔔':'🔕')}${button('close','×')}</div></header>
   <div class="rqBody">
   <datalist id="rqKinds">${opts([...new Set([...kinds,...Object.keys(s.routes)])])}</datalist>
   <details id="rqNew"><summary>${t('New request','طلب جديد')}</summary>
    <form data-action="create"><input name="id" type="hidden">
     <div class="rqFields">${typeField}
      <label><span id="rqAmountLabel"></span><input name="amount" type="number" inputmode="decimal" step=".01" min="0" max="10000000000" placeholder="0.00"></label>
     </div>
     <label>${t('Service officer','منفذ الخدمة')}<select name="officer" required>${officers}</select><small id="rqIdentity" aria-live="polite" dir="auto"></small></label>
     <fieldset id="rqPay" hidden disabled><legend>${t('Payment · check → two approvals → payment','الدفع · تدقيق ثم اعتماد مديرين ثم سداد')}</legend><div class="rqFields">${payFields}</div><label>${t('Attachment · optional · PDF, PNG, JPEG up to 1 MiB','مرفق اختياري · PDF أو صورة حتى 1 ميغابايت')}<input name="attachment" type="file" accept="application/pdf,image/png,image/jpeg"></label></fieldset>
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
    </form></details>`:''}
   <div class="rqFoot"><h3>${t('Request history','سجل الطلبات')} (${s.rows.length})</h3>
   <label class="rqFilter"><input type="checkbox" id="rqTasks"> ${t('My pending actions','المطلوب مني')} (${pendingCount})</label></div>
   <label class="rqScope">${t('Show','عرض')} <select id="rqScope">
    <option value="all">${t('All requests','جميع الطلبات')}</option><option value="payment">${t('Payment requests','طلبات الدفع')}</option>
    <option value="reviews">${t('My approvals','بانتظار اعتمادي')}</option><option value="ready">${t('Ready to pay','جاهز للسداد')}</option></select></label>
   <div id="rqList"></div><div id="rqPages"></div></div>`;
  const f=dialog.querySelector('#rqNew form');
  const checkerField=dialog.querySelector('[data-action=checker] select');
  if(checkerField)checkerField.value=s.checker;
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
  dialog.querySelector('#rqScope').onchange=dialog.querySelector('#rqTasks').onchange=()=>{offset=0;renderList()};
  renderList();if(!dialog.open)dialog.showModal();

 }
 async function submit(form){
  const data=Object.fromEntries(new FormData(form));data.action=form.dataset.action;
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
  try{await api(data);await show()}finally{btn.disabled=false}
 }
 async function act(action,id){
  if(action==='close')return dialog.close();
  if(action==='reload')return show();
  if(action==='sound')return window.ERPAlerts?.settings();
  if(['next','back'].includes(action)){offset+=action==='next'?25:-25;return renderList()}
  const r=state.rows.find(x=>x.id===id);
  if(action==='attachment'){
   const {content}=await api({action,id});
   const a=document.createElement('a');a.download=ref(r)+'.'+r.extension;a.href=content;a.click();return;
  }
  if(action==='pay'){
   const d=dialog.querySelector('#rqNew'),f=d.querySelector('form');d.open=true;f.reset();f.elements.id.value=id;const select=f.querySelector('#rqChoice');select.value='Payment';select.onchange();select.disabled=true;f.elements.kind.oninput();f.elements.kind.readOnly=true;f.elements.amount.value='';f.elements.detail.value=ref(r)+' · '+r.detail;f.elements.officer.focus();return;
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
   const reject=action==='reject',note=action==='note',optional=['remind','check','assign'].includes(action),pane=document.createElement('dialog');
   pane.id='rqDecision';pane.dir=dialog.dir;
   pane.innerHTML=`<form><h3>${label(action)} · <bdi>${ref(r)}</bdi></h3>
    <div>${label(r.kind)} · <bdi>${esc(r.owner)}</bdi> ${r.amount?fmt(r.amount)+' SAR':''}</div>
    <label>${action==='assign'?t('Officer','المنفذ'):note?t('Note to requester','ملاحظة لصاحب الطلب'):optional?t('Note (optional)','ملاحظة اختيارية'):reject?t('Reason for rejection','سبب الرفض'):t('Execution or bank reference','مرجع التنفيذ أو التحويل البنكي')}
    ${action==='assign'?'<select required name="officer"><option value="">—</option>'+opts(state.users)+'</select>':'<textarea '+(optional?'':'required')+' rows="3" maxlength="'+(reject||note?500:150)+'" dir="auto"></textarea>'}</label>
    ${action==='complete'&&r.payment?'<label>'+t('Paid on','تاريخ السداد')+'<input type="date" name="date" required></label><label>'+t('Paid from','حساب السداد')+'<input name="account" required value="'+esc(r.payment.account)+'"></label>':''}<div role="alert"></div><div class="bar"><button type="button" class="ghost">${t('Cancel','إلغاء')}</button><button type="submit">${label(action)}</button></div></form>`;
   document.body.append(pane);
   pane.onclose=()=>pane.remove();
   pane.querySelector('button').onclick=()=>pane.close();
   pane.onsubmit=async e=>{
    e.preventDefault();
    const reference=pane.querySelector('textarea')?.value.trim()||'',msg=pane.querySelector('[role=alert]');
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
 window.loadRequestHistory=load;
 window.openRequests=(settings=false)=>show().then(()=>{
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
function reportPrint(html,portrait=false){
 const w=window.open('','_blank');if(!w)return alert('Allow print windows');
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
