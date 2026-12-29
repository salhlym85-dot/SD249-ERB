'use strict';
/* Employee Expenses per the Developer Handover (Part A3): one screen inside the ERP, reached from HR and from
   Accounting > Transactions, with the sections My Expenses, To Approve, To Post and Pay, Reports and Categories,
   and the expense form (status bar Draft, Submitted, Approved, Posted, Paid).
   Saving, approval, refusal, posting and payment use the existing expense functions and server rules. */
const exUi={sec:'mine',q:'',page:0,open:'',creating:false,msg:null,rp:{from:'',to:'',by:'emp'}};
const EX_PAGE=25;
const EX_SECTIONS=[['mine','My Expenses','مصروفاتي'],['approve','To Approve','بانتظار الاعتماد'],['post','To Post and Pay','للترحيل والسداد'],['report','Reports','التقارير'],['cats','Categories','الفئات']];
const EX_ST={draft:['To Submit','بانتظار الإرسال','grey'],submitted:['Submitted','مُرسلة','warn'],approved:['Approved','معتمدة','blue'],posted:['Posted','مرحّلة','blue'],paid:['Paid','مدفوعة','ok'],refused:['Refused','مرفوضة','bad']};
const EX_PACKAGE_CATS=['MOB & DEMOB','WSH','EXP_GEN','CLN','OE','FUL'];
const exList=()=>S.employeeExpenses||[];
const exState=x=>x.status==='rejected'?'refused':x.status==='posted'&&x.paid?'paid':x.status||'draft';
const exTotal=x=>r2(Number(x.amount||0)+Number(x.vat||0));
const exMoney=v=>`${fmt(v)} ${soT('SAR','ر.س')}`;
const exCatName=c=>{const l=ExpensePolicy.categories[c];return l?`[${c}] ${soT(...l)}`:(c||'—');};
const exEmp=x=>x.empId?empName(x.empId):soT('Not set','غير محدد');
const exPaidBy=x=>x.paidBy==='company'?soT('Company','الشركة'):soT('Employee','الموظف');
const exLog=x=>(S.audit||[]).filter(a=>a&&a.ref===x.id);
const exSum=f=>r2(exList().filter(f).reduce((a,x)=>a+exTotal(x),0));
const exCanHr=()=>erpModuleWrite('hr');
const exCanAcc=()=>erpModuleWrite('accounting');
const exListFields=()=>[['date','Date','التاريخ',x=>x.date],['emp','Employee','الموظف',x=>exEmp(x)],['desc','Description','الوصف',x=>x.description],['cat','Category','الفئة',x=>exCatName(x.category)],['vendor','Vendor','المورد',x=>x.vendor],['ref','Reference','المرجع',x=>x.reference],['paid','Paid by','دفع بواسطة',x=>x.paidBy],['status','Status','الحالة',x=>x.status],['total','Total','الإجمالي',x=>fmt(exTotal(x))]].map(([id,en,ar,get])=>({id,label:soT(en,ar),get,...(id==='status'||id==='paid'?{values:true}:{})}));
function exFound(sec=exUi.sec){
  const pick={mine:()=>true,approve:x=>x.status==='submitted',post:x=>x.status==='approved'||x.status==='posted'&&!x.paid}[sec]||(()=>true);
  const all=exList().filter(pick).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.id).localeCompare(String(a.id)));
  return lsList('ex',exListFields(),all,x=>[exEmp(x),x.description,exCatName(x.category),x.reference,x.vendor].join(' '));
}
function exRows(sec=exUi.sec){return exFound(sec).found;}
function exGo(sec){exUi.sec=sec;exUi.page=0;exUi.open='';exUi.creating=false;exUi.msg=null;render();window.scrollTo?.(0,0);}
function exOpen(id){exUi.open=id;exUi.creating=false;exUi.msg=null;render();window.scrollTo?.(0,0);}
function exNew(){exUi.open='';exUi.creating=true;exUi.msg=null;render();window.scrollTo?.(0,0);}
function exBack(){exUi.open='';exUi.creating=false;exUi.msg=null;render();}
function exFlash(kind,text){exUi.msg=[kind,text];}
const exPill=x=>soPill(EX_ST[exState(x)]);
function exShow(kind,text){
  // Shows the message without redrawing, so what the user typed stays in the form.
  exUi.msg=null;const el=document.createElement('div');el.className=`ex-msg ex-${kind}`;el.setAttribute('role','status');el.textContent=text;
  document.querySelector('#app .ex-msg')?.remove();const at=document.querySelector('#app .od-actions');if(at)at.after(el);else document.querySelector('#app .ex-sections')?.after(el);
}

/* ---- sections bar (part of the same screen) ---- */
function exSections(){
  return `<nav class="od-tabs ex-sections" role="tablist" aria-label="${esc(soT('Employee Expenses','مصروفات الموظفين'))}">${EX_SECTIONS.map(([k,en,ar])=>{
    const n=k==='approve'?exRows('approve').length:k==='post'?exRows('post').length:0;
    return `<button type="button" role="tab" aria-selected="${exUi.sec===k}" class="${exUi.sec===k?'on':''}" onclick="exGo('${k}')">${esc(soT(en,ar))}${n?` <span class="so-dd-n">${n}</span>`:''}</button>`;}).join('')}</nav>`;
}
const exMsg=()=>{if(!exUi.msg)return '';const [k,t]=exUi.msg;return `<div class="ex-msg ex-${k}" role="status">${esc(t)}</div>`;};

/* ---- lists: My Expenses and the two queues ---- */
function exTable(rows,groups){
  const line=x=>{const acts=exLog(x).length;return `<tr class="so-row" tabindex="0" data-exp="${esc(x.id)}" onclick="exOpen('${esc(x.id)}')" onkeydown="if(event.key==='Enter')exOpen('${esc(x.id)}')">
    <td class="so-chk" onclick="event.stopPropagation()"><input type="checkbox" aria-label="${esc(x.description||x.id)}"></td>
    <td><span class="so-avatar">${esc(soInitials(exEmp(x)))}</span> ${esc(exEmp(x))}</td><td>${esc(x.description||'')}</td><td>${esc(x.date||'')}</td><td>${esc(exCatName(x.category))}</td><td>${esc(exPaidBy(x))}</td>
    <td>🕓${acts?` <small>${acts}</small>`:''}</td><td>${x.receipt?'📎<sup>1</sup>':''}</td><td class="n">${exMoney(exTotal(x))}</td><td>${exPill(x)}</td></tr>`;};
  const body=(groups?groups.map(g=>g.head!==undefined?lsHeadRow('ex',g,10):line(g.record)).join(''):rows.map(line).join(''))
    ||`<tr><td colspan="10" class="muted">${esc(soT('Nothing here.','لا يوجد شيء هنا.'))}</td></tr>`;
  return `<table class="od-table ex-table"><thead><tr><th class="so-chk"><input type="checkbox" aria-label="${esc(soT('Select all','تحديد الكل'))}"></th><th>${esc(soT('Employee','الموظف'))}</th><th>${esc(soT('Description','الوصف'))}</th><th>${esc(soT('Expense Date','تاريخ المصروف'))}</th><th>${esc(soT('Category','الفئة'))}</th><th>${esc(soT('Paid By','الدفع بواسطة'))}</th><th>${esc(soT('Activities','الأنشطة'))}</th><th></th><th class="n">${esc(soT('Total','الإجمالي'))}</th><th>${esc(soT('Status','الحالة'))}</th></tr></thead><tbody>${body}</tbody></table>`;
}
function exListHead(title,showNew,rows,spec){
  const pages=Math.max(1,Math.ceil(rows.length/EX_PAGE));exUi.page=Math.min(exUi.page,pages-1);
  const from=rows.length?exUi.page*EX_PAGE+1:0,to=Math.min(rows.length,(exUi.page+1)*EX_PAGE);
  return `<div class="od-head">${showNew&&exCanHr()?`<button type="button" onclick="document.getElementById('claimUpload').click()">${esc(soT('Upload','رفع'))}</button><input hidden id="claimUpload" type="file" accept="image/jpeg,image/png,application/pdf" onchange="exUpload(this)"><button type="button" onclick="exNew()">${esc(soT('New','جديد'))}</button>`:''}
    <h2>${esc(title)}</h2>
    ${lsBar('ex',spec,exList(),typing=>typing?soListRefresh():render(),soT('Search expenses','بحث في المصروفات'))}
    <span class="od-pager">${from}-${to} / ${rows.length}<button type="button" class="ghost" ${exUi.page<=0?'disabled':''} onclick="exUi.page--;render()" aria-label="${esc(soT('Previous','السابق'))}">‹</button><button type="button" class="ghost" ${exUi.page+1>=pages?'disabled':''} onclick="exUi.page++;render()" aria-label="${esc(soT('Next','التالي'))}">›</button></span></div>`;
}
function exListPage(){
  const sec=exUi.sec,{spec,found:rows}=exFound(sec),grouped=lsActiveGroups(lsState('ex').f,spec).length>0,sig=sec+JSON.stringify(lsState('ex').f);
  if(exUi.sig!==undefined&&exUi.sig!==sig)exUi.page=0;exUi.sig=sig;
  const slice=rows.slice(exUi.page*EX_PAGE,(exUi.page+1)*EX_PAGE),groups=grouped?lsTree('ex',spec,rows):null;
  const title=soT(...EX_SECTIONS.find(s=>s[0]===sec).slice(1));
  let top='';
  if(sec==='mine'){
    const ts=exSum(x=>x.status==='draft'),wa=exSum(x=>x.status==='submitted'),wr=exSum(x=>x.paidBy!=='company'&&(x.status==='approved'||x.status==='posted'&&!x.paid));
    top=`<div class="ex-flow"><div><b>${exMoney(ts)}</b><span>${esc(soT('To Submit','بانتظار الإرسال'))}</span></div><i>›</i><div><b>${exMoney(wa)}</b><span>${esc(soT('Waiting Approval','بانتظار الاعتماد'))}</span></div><i>›</i><div><b>${exMoney(wr)}</b><span>${esc(soT('Waiting Reimbursement','بانتظار التعويض'))}</span></div></div>`;
  }else{
    const total=r2(rows.reduce((a,x)=>a+exTotal(x),0));
    top=`<p class="muted ex-note">${esc(sec==='approve'?soT('Submitted expenses waiting for the manager.','مصروفات مُرسلة بانتظار المدير.'):soT('Approved expenses waiting for Accounts to post, then to pay or reimburse.','مصروفات معتمدة بانتظار الحسابات للترحيل ثم السداد أو التعويض.'))} ${esc(soT('Open an expense to act on it.','افتح المصروف لاتخاذ الإجراء.'))} ${esc(soT('Total','الإجمالي'))}: <b>${exMoney(total)}</b> ${esc(soT('in','في'))} ${rows.length} ${esc(soT('expense(s).','مصروف.'))}</p>`;
  }
  return exListHead(title,sec==='mine',rows,spec)+exMsg()+top+exTable(slice,groups);
}

/* ---- Upload creates a draft with the receipt attached (A3.3) ---- */
async function exUpload(input){
  const file=input.files[0];if(!file||!exCanHr())return;
  try{
    const receipt=await ERPPoAttachment.fromFile(file);
    const x={id:uid('exp'),empId:'',description:file.name.slice(0,160),date:today(),category:'EXP_GEN',amount:0,vat:0,reference:'',receipt,status:'draft',paidBy:'employee',cash:'',vendor:'',jeId:''};
    S.employeeExpenses.push(x);auditLog('expense draft uploaded',x.id,file.name);
    if(save()!==false){exUi.open=x.id;exUi.creating=false;exFlash('ok',soT('Draft created with the receipt. Complete it and submit to the manager.','أُنشئت مسودة بالإيصال. أكملها وأرسلها للمدير.'));render();}
  }catch(e){toast(e.message,true);}
}

/* ---- the expense form ---- */
function exVatFor(total){
  // Standard VAT included in a total: net x 15% must match to the halala, as the posting rules require.
  const t=r2(Number(total)||0);if(!(t>0))return 0;
  for(const d of [0,-0.01,0.01]){const net=r2(r2(t/1.15)+d),vat=r2(t-net);if(Math.round(Math.round(net*100)*.15)===Math.round(vat*100))return vat;}
  return null;
}
function exFillVat(btn){const f=btn.form,v=exVatFor(f.total.value);if(v===null)return toast(soT('Enter the total first.','أدخل الإجمالي أولاً.'),true);f.taxes.value=v.toFixed(2);}
function exMissing(f,x){
  const total=r2(Number(f.total.value)),taxes=r2(Number(f.taxes.value||0)),m=[];
  if(!String(f.description.value||'').trim())m.push(soT('a description','الوصف'));
  if(!f.empId.value)m.push(soT('the employee','الموظف'));
  if(!(total>0))m.push(soT('a total above zero','إجمالي أكبر من صفر'));
  if(taxes<0||taxes>total)m.push(soT('included taxes not above the total','ضريبة لا تزيد عن الإجمالي'));
  else if(taxes>0&&Math.round(Math.round(r2(total-taxes)*100)*.15)!==Math.round(taxes*100))m.push(soT('included taxes equal to the standard 15% VAT','ضريبة تساوي ضريبة القيمة المضافة القياسية 15%'));
  if(taxes>0&&!String(f.reference.value||'').trim())m.push(soT('the bill reference (tax invoice number)','رقم الفاتورة الضريبية'));
  return m;
}
async function exSave(ev){
  ev.preventDefault();const f=ev.target,submit=ev.submitter?.value!=='draft',x=exList().find(r=>r.id===f.dataset.edit);
  const m=exMissing(f,x);
  if(submit&&(f.elements.soId?.value||f.elements.projectName?.value.trim())&&!f.elements.business?.value)
    m.push(soT('the business (equipment rental or material supply)','النشاط (تأجير المعدات أو توريد المواد)'));
  if(submit&&!x?.receipt&&!f.receipt.files?.length)m.push(soT('the receipt (petty cash bill)','الإيصال (فاتورة العهدة)'));
  if(m.length){exShow('bad',(submit?soT('Cannot submit yet. It needs ','لا يمكن الإرسال بعد. يلزم '):soT('Cannot save yet. It needs ','لا يمكن الحفظ بعد. يلزم '))+m.join(soT(', ','، '))+'.');return false;}
  const total=r2(Number(f.total.value)),taxes=r2(Number(f.taxes.value||0));
  f.amount.value=r2(total-taxes).toFixed(2);f.vat.value=taxes.toFixed(2);
  const before=new Set(exList().map(r=>r.id)),snap=x&&JSON.stringify(x);
  await saveHr43Expense(ev);
  const rec=x||exList().find(r=>!before.has(r.id));
  if(rec&&(rec!==x||JSON.stringify(x)!==snap)){
    exUi.open=rec.id;exUi.creating=false;
    exFlash('ok',rec.status==='submitted'?soT('Submitted to the manager for approval.','أُرسل إلى المدير للاعتماد.'):soT('Draft saved.','حُفظت المسودة.'));render();
  }
  return false;
}
function exDelete(id){const n=exList().length;deleteExpenseDraft(id);if(exList().length<n){exUi.open='';exFlash('ok',soT('Draft expense deleted.','حُذفت مسودة المصروف.'));render();}}
function exApprove(id){approveHr43Expense(id);if(exList().find(x=>x.id===id)?.status==='approved'){exFlash('ok',soT('Approved. Accounts can post it now.','اعتُمد. يمكن للحسابات ترحيله الآن.'));render();}}
function exRefuse(id){reviseExpense(id,true);if(exList().find(x=>x.id===id)?.status==='rejected'){exFlash('bad',soT('Expense refused. The employee can correct it after Reset.','رُفض المصروف. يمكن للموظف تصحيحه بعد الإعادة.'));render();}}
function exReset(id){
  const x=exList().find(r=>r.id===id);if(!x)return;
  if(x.status==='approved'){
    if(!expenseManager())return toast(soT('Approval permission required','يلزم صلاحية الاعتماد'),true);
    x.status='draft';delete x.approvedBy;delete x.approvedAt;auditLog('expense returned to draft',id,x.description);save();
  }else resetSubmittedExpense(id);
  if(exList().find(r=>r.id===id)?.status==='draft'){exFlash('ok',soT('Reset to draft.','أُعيد إلى مسودة.'));render();}
}
function exPost(id){postHr43Expense(id);const x=exList().find(r=>r.id===id);if(x?.status==='posted'){exFlash('ok',x.paid?soT('Posted and paid from the company.','رُحّل ودُفع من الشركة.'):soT('Posted. It now waits for reimbursement to the employee.','رُحّل. ينتظر الآن تعويض الموظف.'));render();}}
function exPay(id){
  const x=exList().find(r=>r.id===id);if(!x)return;
  avPanel('exPayDlg',`<form novalidate onsubmit="return exPayGo(event,'${esc(id)}')"><h3>${esc(soT('Register Payment','تسجيل السداد'))} · ${esc(x.description||'')}</h3>
    <div class="grid"><label>${esc(soT('Journal','الدفتر'))}<select name="account">${bankJournals().map(j=>`<option value="${esc(j.account)}">${esc(j.name)}</option>`).join('')}</select></label>
    <label>${esc(soT('Amount','المبلغ'))}<input value="${fmt(exTotal(x))}" readonly></label>
    <label>${esc(soT('Payment date','تاريخ الدفع'))}<input name="date" type="date" value="${today()}" required></label>
    <label>${esc(soT('Payment request (PRF) no.','رقم طلب الدفع'))}<input name="requestNo" maxlength="60"></label></div>
    <p class="av-err" data-err></p>
    <div class="actions"><button>${esc(soT('Create payment','إنشاء الدفعة'))}</button><button type="button" class="ghost" onclick="this.closest('.av-panel').remove()">${esc(soT('Cancel','إلغاء'))}</button></div></form>`);
}
function exPayGo(e,id){
  e.preventDefault();const f=e.target;
  try{payHr43Expense(id,f.account.value,f.date.value,f.requestNo.value.trim());save();exFlash('ok',soT('Payment registered. The employee is reimbursed.','سُجّل السداد وعُوّض الموظف.'));render();}
  catch(err){f.querySelector('[data-err]').textContent=err.message;}
  return false;
}
function exReceipt(x,edit){
  const file=x?.receipt;let view='';
  if(file){try{ERPPoAttachment.validate(file);view=file.mime==='application/pdf'?`<iframe class="ex-doc" sandbox title="${esc(file.name)}" src="data:application/pdf;base64,${file.data}"></iframe>`:['image/png','image/jpeg'].includes(file.mime)?`<img class="ex-doc" alt="${esc(soT('Receipt','الإيصال'))}" src="data:${file.mime};base64,${file.data}">`:'';}catch{view='';}}
  return `<aside class="od-chatter ex-receipt"><div class="od-chatter-tabs"><span class="on">${esc(soT('Receipt','الإيصال'))}</span></div>${file?`<button type="button" class="ghost" onclick="previewOriginalPo(S.employeeExpenses.find(r=>r.id==='${esc(x.id)}').receipt)">📎 ${esc(file.name)}</button>${view}`
    :`<p><b>${esc(soT('No receipt attached','لا يوجد إيصال مرفق'))}</b></p><p class="muted">${esc(soT('A receipt is required to submit a petty cash bill.','الإيصال مطلوب لإرسال فاتورة العهدة.'))}</p>`}
    ${edit?`<label class="ex-attach">${esc(soT('Attach Receipt','إرفاق الإيصال'))}<input type="file" name="receipt" form="expenseEntry" accept="application/pdf,image/jpeg,image/png"></label>`:''}</aside>`;
}
function exFormPage(){
  const x=exUi.creating?null:exList().find(r=>r.id===exUi.open);
  if(!exUi.creating&&!x){exUi.open='';return exListPage();}
  const st=x?exState(x):'draft',edit=!x||x.status==='draft'&&exCanHr();
  const d=x||{id:'',empId:'',date:today(),description:'',category:'EXP_GEN',amount:0,vat:0,reference:'',vendor:'',paidBy:'employee',cash:'',status:'draft'};
  const rows=exRows(),pos=x?rows.findIndex(r=>r.id===x.id):-1;
  const step=(dir)=>pos<0?'':`onclick="exOpen('${esc(rows[(pos+dir+rows.length)%rows.length].id)}')"`;
  const id=esc(d.id),mgr=expenseManager();
  const btns=!x?[`<button type="submit" form="expenseEntry" value="submit">${esc(soT('Submit to Manager','إرسال إلى المدير'))}</button>`,`<button type="submit" form="expenseEntry" value="draft" class="ghost">${esc(soT('Save','حفظ'))}</button>`,`<button type="button" class="ghost" onclick="exBack()">${esc(soT('Discard','تجاهل'))}</button>`]
    :x.status==='draft'?(exCanHr()?[`<button type="submit" form="expenseEntry" value="submit">${esc(soT('Submit to Manager','إرسال إلى المدير'))}</button>`,`<button type="submit" form="expenseEntry" value="draft" class="ghost">${esc(soT('Save','حفظ'))}</button>`,`<button type="button" class="ghost" onclick="exDelete('${id}')">${esc(soT('Delete','حذف'))}</button>`]:[])
    :x.status==='submitted'?(mgr?[`<button type="button" onclick="exApprove('${id}')">${esc(soT('Approve','اعتماد'))}</button>`,`<button type="button" class="ghost" onclick="exRefuse('${id}')">${esc(soT('Refuse','رفض'))}</button>`,`<button type="button" class="ghost" onclick="exReset('${id}')">${esc(soT('Reset','إعادة'))}</button>`]:[])
    :x.status==='approved'?[exCanAcc()?`<button type="button" onclick="exPost('${id}')">${esc(soT('Post Journal Entries','ترحيل القيود'))}</button>`:'',mgr?`<button type="button" class="ghost" onclick="exReset('${id}')">${esc(soT('Reset','إعادة'))}</button>`:'']
    :x.status==='posted'&&!x.paid?[exCanAcc()?`<button type="button" onclick="exPay('${id}')">${esc(soT('Register Payment','تسجيل السداد'))}</button>`:'',exCanAcc()&&typeof requestExpensePayment==='function'?`<button type="button" class="ghost" onclick="requestExpensePayment('${id}')">${esc(soT('Request payment','طلب سداد'))}</button>`:'']
    :x.status==='rejected'?(exCanHr()?[`<button type="button" class="ghost" onclick="exReset('${id}')">${esc(soT('Reset','إعادة'))}</button>`]:[])
    :[`<span class="muted">${esc(soT('Nothing left to do','لا يوجد إجراء متبقٍ'))}</span>`];
  const cur={draft:0,submitted:1,approved:2,posted:3,paid:4,refused:0}[st];
  const steps=[['Draft','مسودة'],['Submitted','مُرسلة'],['Approved','معتمدة'],['Posted','مرحّلة'],['Paid','مدفوعة']];
  const jes=x?[x.jeId,x.paymentJeId].filter(Boolean).map(j=>S.journal.find(e=>e.id===j)).filter(Boolean):[];
  const account=x?.expenseAccount||ExpensePolicy.account(S,d.category);
  const accName=account?`${account} · ${acc(account)?.name||''}`:soT('Set on the category','يُحدد في الفئة');
  const journals=bankJournals();
  const method=d.paidBy==='company'?(journals.find(j=>j.account===d.cash)?.name||'—'):x?.paid?(journals.find(j=>j.account===x.paymentAccount)?.name||'—'):soT('Chosen when the payment is registered','تُحدد عند تسجيل السداد');
  const fld=(en,ar,html)=>`<div class="ex-row"><label>${esc(soT(en,ar))}</label><div>${html}</div></div>`;
  const total=exTotal(d),title=d.description||'';
  const formBody=edit?`<form id="expenseEntry" ${x?`data-edit="${id}"`:''} novalidate onsubmit="return exSave(event)">
      <input type="hidden" name="amount"><input type="hidden" name="vat">
      <label class="muted">${esc(soT('Description','الوصف'))}</label><input class="ex-title" name="description" maxlength="160" value="${esc(title)}" placeholder="${esc(soT('e.g. Fuel- 6437 HTR','مثال: وقود - 6437 HTR'))}">
      <div class="ex-cols"><div>
        ${fld('Category','الفئة',`<select name="category">${Object.keys(ExpensePolicy.categories).filter(k=>EX_PACKAGE_CATS.includes(k)||k===d.category).map(k=>`<option value="${esc(k)}" ${k===d.category?'selected':''}>${esc(exCatName(k))}</option>`).join('')}</select>`)}
        ${fld('Total','الإجمالي',`<input name="total" type="number" min="0" step="0.01" value="${total||''}" placeholder="0.00"> ${esc(soT('SAR','ر.س'))}`)}
        ${fld('Included taxes','الضريبة المشمولة',`<input name="taxes" type="number" min="0" step="0.01" value="${Number(d.vat||0).toFixed(2)}"> ${esc(soT('SAR','ر.س'))} <button type="button" class="ghost" onclick="exFillVat(this)">${esc(soT('15% VAT','ضريبة 15%'))}</button>`)}
        ${fld('Employee','الموظف',`<select name="empId">${hr43EmployeeOptions(d.empId)}</select>`)}
        ${fld('Paid By','الدفع بواسطة',`<label class="chk"><input type="radio" name="paidBy" value="employee" ${d.paidBy!=='company'?'checked':''} onchange="this.form.cash.disabled=true"> ${esc(soT('Employee (to reimburse)','الموظف (يُعوَّض)'))}</label><label class="chk"><input type="radio" name="paidBy" value="company" ${d.paidBy==='company'?'checked':''} onchange="this.form.cash.disabled=false"> ${esc(soT('Company (petty cash)','الشركة (العهدة)'))}</label>`)}
      </div><div>
        ${fld('Expense Date','تاريخ المصروف',`<input name="date" type="date" value="${esc(d.date||today())}">`)}
        ${fld('Manager','المدير',esc(soT('Administrator','المسؤول')))}
        ${fld('Vendor','المورد',`<input name="vendor" maxlength="120" value="${esc(d.vendor||'')}">`)}
        ${fld('Bill Reference','رقم الفاتورة',`<input name="reference" maxlength="100" value="${esc(d.reference||'')}" placeholder="${esc(soT('Required when taxes are included','مطلوب عند وجود ضريبة'))}">`)}
        ${fld('Account','الحساب',esc(accName))}
        ${fld('Payment Method','طريقة الدفع',`<select name="cash" ${d.paidBy==='company'?'':'disabled'}>${journals.map(j=>`<option value="${esc(j.account)}" ${j.account===d.cash?'selected':''}>${esc(j.name)}</option>`).join('')}</select>`)}
      </div></div>${typeof soExpenseFields==='function'?soExpenseFields(d,true):''}</form>`
    :`<label class="muted">${esc(soT('Description','الوصف'))}</label><h1 class="ex-h1">${esc(title)}</h1>
      <div class="ex-cols"><div>
        ${fld('Category','الفئة',esc(exCatName(d.category)))}${fld('Total','الإجمالي',exMoney(total))}${fld('Included taxes','الضريبة المشمولة',exMoney(d.vat||0))}
        ${fld('Employee','الموظف',`<span class="so-avatar">${esc(soInitials(exEmp(d)))}</span> ${esc(exEmp(d))}`)}${fld('Paid By','الدفع بواسطة',esc(d.paidBy==='company'?soT('Company (petty cash)','الشركة (العهدة)'):soT('Employee (to reimburse)','الموظف (يُعوَّض)')))}
      </div><div>
        ${fld('Expense Date','تاريخ المصروف',esc(d.date||''))}${fld('Manager','المدير',esc(d.approvedBy||soT('Administrator','المسؤول')))}${fld('Vendor','المورد',esc(d.vendor||'—'))}${fld('Bill Reference','رقم الفاتورة',esc(d.reference||'—'))}
        ${fld('Account','الحساب',esc(accName))}${fld('Payment Method','طريقة الدفع',esc(method))}${d.reason?fld('Reason','السبب',esc(d.reason)):''}
      </div></div>${typeof soExpenseFields==='function'?soExpenseFields(d,false):''}`;
  const log=x?exLog(x).slice().reverse():[];
  const chatter=`<div class="card ex-log"><div class="od-chatter-tabs"><span class="on">${esc(soT('Log','السجل'))}</span></div><ol class="od-log">${log.map(a=>`<li><span class="so-avatar">${esc(soInitials(a.by))}</span><div><b>${esc(a.by||'—')}</b> <small>${esc(String(a.at||'').replace('T',' ').slice(0,16))}</small><div>${esc([ERPText.text(a.action||''),a.detail||''].filter(Boolean).join(' · '))}</div></div></li>`).join('')||`<li class="muted">${esc(soT('No activity yet','لا يوجد نشاط بعد'))}</li>`}</ol></div>`;
  const secTitle=soT(...EX_SECTIONS.find(s=>s[0]===exUi.sec).slice(1));
  return `<div class="od-head od-crumb">${exCanHr()?`<button type="button" onclick="exNew()">${esc(soT('New','جديد'))}</button>`:''}<button type="button" class="ghost" onclick="exBack()">${esc(secTitle)}</button><span>/</span><b>${esc(title?(title.length>48?title.slice(0,48)+'…':title):soT('New','جديد'))}</b>
    ${jes.length?`<div class="od-smart"><button type="button" class="ghost" onclick="regOpen('je','${esc(jes[0].id)}')"><b>${jes.length}</b> ${esc(soT('Journal Entry','قيد اليومية'))}</button></div>`:''}
    ${pos>=0?`<span class="od-pager">${pos+1} / ${rows.length}<button type="button" class="ghost" ${step(-1)} aria-label="${esc(soT('Previous','السابق'))}">‹</button><button type="button" class="ghost" ${step(1)} aria-label="${esc(soT('Next','التالي'))}">›</button></span>`:''}</div>
  <div class="od-actions"><div class="od-btns">${btns.filter(Boolean).join('')}</div><ol class="od-steps">${steps.map((s,i)=>`<li class="${i<cur?'done':''} ${i===cur?'cur':''}">${esc(soT(...s))}</li>`).join('')}</ol></div>
  ${exMsg()}
  <div class="od-sheet ex-sheet"><div><div class="card od-form">${st==='refused'?`<div>${exPill(d)}</div>`:''}${formBody}</div>${chatter}</div>${exReceipt(x,edit)}</div>`;
}

/* ---- Reports (A3.2) ---- */
function exReportRows(){
  const r=exUi.rp;if(!r.to)r.to=today();if(!r.from)r.from=r.to.slice(0,4)+'-01-01';
  return exList().filter(x=>x.status!=='rejected'&&x.date>=r.from&&x.date<=r.to);
}
const EX_GROUPS={emp:['Employee','الموظف',x=>exEmp(x)],cat:['Category','الفئة',x=>exCatName(x.category)],month:['Month','الشهر',x=>String(x.date).slice(0,7)],status:['Status','الحالة',x=>soT(...EX_ST[exState(x)].slice(0,2))],paid:['Paid by','الدفع بواسطة',x=>x.paidBy==='company'?soT('Company (petty cash)','الشركة (العهدة)'):soT('Employee (to reimburse)','الموظف (يُعوَّض)')]};
function exGrouped(){
  const rows=exReportRows(),key=EX_GROUPS[exUi.rp.by][2],g=new Map();
  for(const x of rows){const k=key(x),o=g.get(k)||{n:0,t:0};o.n++;o.t=r2(o.t+exTotal(x));g.set(k,o);}
  const total=r2(rows.reduce((a,x)=>a+exTotal(x),0));
  return {rows,total,groups:[...g].sort((a,b)=>b[1].t-a[1].t)};
}
function exReportPage(){
  const {rows,total,groups}=exGrouped(),mx=Math.max(1,...groups.map(([,o])=>o.t)),r=exUi.rp;
  const sumBy=f=>r2(rows.filter(f).reduce((a,x)=>a+exTotal(x),0));
  return `<div class="od-head"><h2>${esc(soT('Expense Reports','تقارير المصروفات'))}</h2><span class="od-pager"><button type="button" class="ghost" onclick="exXlsx()">${esc(soT('Download Excel','تنزيل Excel'))}</button></span></div>
  <form class="card bar ex-filter" onchange="exUi.rp={from:this.from.value,to:this.to.value,by:this.by.value};render()" onsubmit="return false">
    <label>${esc(soT('From','من'))}<input type="date" name="from" value="${esc(r.from)}"></label><label>${esc(soT('To','إلى'))}<input type="date" name="to" value="${esc(r.to)}"></label>
    <label>${esc(soT('Group by','تجميع حسب'))}<select name="by">${Object.entries(EX_GROUPS).map(([k,[en,ar]])=>`<option value="${k}" ${r.by===k?'selected':''}>${esc(soT(en,ar))}</option>`).join('')}</select></label></form>
  <div class="ex-flow"><div><b>${exMoney(total)}</b><span>${esc(soT('Total expenses','إجمالي المصروفات'))} (${rows.length})</span></div><i></i><div><b>${exMoney(sumBy(x=>x.paid))}</b><span>${esc(soT('Paid','مدفوعة'))}</span></div><i></i><div><b>${exMoney(sumBy(x=>['submitted','approved'].includes(x.status)||x.status==='posted'&&!x.paid))}</b><span>${esc(soT('In approval or payment','قيد الاعتماد أو السداد'))}</span></div><i></i><div><b>${exMoney(sumBy(x=>x.paidBy!=='company'&&(x.status==='approved'||x.status==='posted'&&!x.paid)))}</b><span>${esc(soT('To reimburse','للتعويض'))}</span></div></div>
  <table class="od-table ex-report"><thead><tr><th>${esc(soT(...EX_GROUPS[r.by].slice(0,2)))}</th><th class="n">${esc(soT('Expenses','المصروفات'))}</th><th class="n">${esc(soT('Total (SAR)','الإجمالي (ر.س)'))}</th><th class="n">${esc(soT('Share','النسبة'))}</th><th class="ex-barcol"></th></tr></thead><tbody>
  ${groups.map(([k,o])=>`<tr><td><b>${esc(k)}</b></td><td class="n">${o.n}</td><td class="n">${fmt(o.t)}</td><td class="n">${total?(o.t/total*100).toFixed(1):'0.0'}%</td><td><div class="ex-bar"><i style="width:${(o.t/mx*100).toFixed(1)}%"></i></div></td></tr>`).join('')||`<tr><td colspan="5" class="muted">${esc(soT('No expenses in this period.','لا توجد مصروفات في هذه الفترة.'))}</td></tr>`}
  <tr class="ex-tot"><td><b>${esc(soT('Total','الإجمالي'))}</b></td><td class="n"><b>${rows.length}</b></td><td class="n"><b>${fmt(total)}</b></td><td class="n">100%</td><td></td></tr></tbody></table>
  <p class="muted">${esc(soT('Refused expenses are left out. Dates follow the expense date.','المصروفات المرفوضة مستبعدة. التواريخ بحسب تاريخ المصروف.'))}</p>`;
}
function exReportLines(){return exReportRows().map(x=>[x.id,exEmp(x),x.description||'',x.date,exCatName(x.category),x.paidBy==='company'?'Company':'Employee',exTotal(x),r2(Number(x.vat||0)),EX_ST[exState(x)][0]]);}
const EX_REPORT_HEAD=['No','Employee','Description','Date','Category','Paid by','Total','Taxes','Status'];
function exXlsx(){const r=exUi.rp;return saveFile(`Expense report ${r.from} to ${r.to}.xlsx`,xlsxBlob('Expenses',EX_REPORT_HEAD,exReportLines(),[6,7]));}

/* ---- Categories (A3.2): code, name, expense account, count and total ---- */
function exCatsPage(){
  const mgr=typeof expenseSettingsAdmin==='function'?expenseSettingsAdmin():expenseManager(),accounts=(S.coa||[]).filter(ExpensePolicy.eligible),map=S.settings?.expenseAccounts||{};
  const keys=Object.keys(ExpensePolicy.categories).filter(k=>EX_PACKAGE_CATS.includes(k)||map[k]||exList().some(x=>x.category===k));
  const rows=keys.map(k=>{const r=exList().filter(x=>x.category===k),code=ExpensePolicy.account(S,k);
    return `<tr><td><b>${esc(k)}</b></td><td>${esc(soT(...ExpensePolicy.categories[k]))}</td><td>${mgr?`<select name="${esc(k)}" aria-label="${esc(k)}"><option value="">${esc(soT('Not mapped yet','غير مربوط بعد'))}</option>${accounts.map(a=>`<option value="${esc(a.code)}" ${map[k]===a.code?'selected':''}>${esc(a.code)} · ${esc(a.name)}</option>`).join('')}</select>`:code?esc(`${code} · ${acc(code)?.name||''}`):`<span class="muted">${esc(soT('Not mapped yet. An administrator assigns the account.','غير مربوط بعد. يربط المسؤول الحساب.'))}</span>`}</td><td class="n">${r.length}</td><td class="n">${fmt(r2(r.reduce((a,x)=>a+exTotal(x),0)))}</td></tr>`;}).join('');
  return `<div class="od-head"><h2>${esc(soT('Expense Categories','فئات المصروفات'))}</h2></div>
  <form id="expenseAccounts" onsubmit="return assignExpenseAccounts(event)"><table class="od-table"><thead><tr><th>${esc(soT('Code','الرمز'))}</th><th>${esc(soT('Category','الفئة'))}</th><th>${esc(soT('Expense account','حساب المصروف'))}</th><th class="n">${esc(soT('Expenses','المصروفات'))}</th><th class="n">${esc(soT('Total (SAR)','الإجمالي (ر.س)'))}</th></tr></thead><tbody>${rows}</tbody></table>
  ${mgr?`<div class="actions"><button type="submit">${esc(soT('Save accounts','حفظ الحسابات'))}</button></div>`:''}</form>
  <p class="muted">${esc(soT('Each category needs an active expense account before its expenses can be posted.','تحتاج كل فئة إلى حساب مصروف نشط قبل ترحيل مصروفاتها.'))}</p>`;
}

/* ---- the screen ---- */
function vEmployeeExpenses(){
  const sec=exUi.sec;
  const body=exUi.creating||exUi.open?exFormPage():sec==='report'?exReportPage():sec==='cats'?exCatsPage():exListPage();
  return `<div class="ex-screen"><h1 class="ex-app">${esc(soT('Employee Expenses','مصروفات الموظفين'))}</h1>${exSections()}${body}</div>`;
}
if(typeof VIEWS!=='undefined')VIEWS.hrexp=vEmployeeExpenses;

/* ---- one screen, reached from HR and from Accounting > Transactions ---- */
if(typeof accountingShared!=='undefined')accountingShared.add('hrexp');
if(typeof APPS!=='undefined'&&APPS.hr){
  APPS.hr.items=APPS.hr.items.map(([v,l])=>v==='xflow'?['hrexp','Employee Expenses']:[v,l]).filter(([v],i,a)=>v!=='hrexp'||a.findIndex(([w])=>w==='hrexp')===i);
  for(const it of APPS.hr.items)if(it[0]==='hrexp')it[1]='Employee Expenses';
}
if(typeof ACC_MENU!=='undefined')for(const m of ACC_MENU)for(const it of m.items||[])if(it.l==='Employee Expenses')it.js="ddGo('hrexp')";
if(typeof ACC_GROUP!=='undefined')ACC_GROUP.hrexp='vend';
// The HR menu normally hides screens that the Accounting menu also lists; this screen belongs to both.
if(typeof displayedModuleMenu==='function'){const exMenuBase=displayedModuleMenu;displayedModuleMenu=function(app,v){return v==='hrexp'||exMenuBase(app,v);};}
if(typeof cyCurrent==='function'){const exCyBase=cyCurrent;cyCurrent=function(v){return v==='hrexp'?null:exCyBase(v);};}
if(typeof go==='function'){const exGoBase=go;go=function(v,w){if(v!=='hrexp'||view!=='hrexp'){exUi.open='';exUi.creating=false;exUi.msg=null;}return exGoBase(v,w);};}
