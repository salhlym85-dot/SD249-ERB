/* ================= Sumou 4.3 — HR & payroll extensions =================
   These additions are additive. Existing employee, salary, leave and payroll
   records remain in the same finance-erp-data.json archive.
*/
function hr43Init(){
  S.attendance=Array.isArray(S.attendance)?S.attendance:[];
  S.employeeLoans=Array.isArray(S.employeeLoans)?S.employeeLoans:[];
  S.employeeExpenses=Array.isArray(S.employeeExpenses)?S.employeeExpenses:[];
  S.eosSettlements=Array.isArray(S.eosSettlements)?S.eosSettlements:[];
  S.gosiRules=Array.isArray(S.gosiRules)?S.gosiRules:[];
}
function hr43EmployeeOptions(selected=''){
  return ("<option value=\"\">"+ERPText.markupLabel("Select employee…")+"</option>")+S.employees.filter(e=>e.status==='active').map(e=>
    `<option value="${esc(e.id)}" ${e.id===selected?'selected':''}>${esc(e.no)} · ${esc(e.name)}</option>`).join('');
}
function hr43Status(s){
  const cls=s==='approved'?'approved':s==='posted'?'posted':'pending';
  return `<span class="hr43-status ${cls}">${esc(s||'draft')}</span>`;
}
function hr43AttendanceHours(a){
  if(!a.checkIn||!a.checkOut) return 0;
  const [ih,im]=a.checkIn.split(':').map(Number),[oh,om]=a.checkOut.split(':').map(Number);
  let mins=(oh*60+om)-(ih*60+im); if(mins<0) mins+=1440;
  return Math.round(mins/60*100)/100;
}
const hrAttendanceView={edit:'',from:'',to:'',empId:''};
function hrAttendanceRows(){
  const {from,to,empId}=hrAttendanceView;
  return S.attendance.filter(a=>inRange(a.date,from,to)&&(!empId||a.empId===empId)).slice().sort((a,b)=>b.date.localeCompare(a.date));
}
function hrFilterAttendance(event){
  event.preventDefault();
  const f=Object.fromEntries(new FormData(event.target));
  if(f.from&&f.to&&f.from>f.to){toast('End date cannot be before the start date',true);return false;}
  Object.assign(hrAttendanceView,f);render();return false;
}
function hrAttendanceEdit(id){
  if(!erpModuleWrite('hr'))return;
  hrAttendanceView.edit=id;render();
}
function hrAttendanceDelete(id){
  if(!erpModuleWrite('hr')||!erpModuleAction('hr','cancel'))return;
  const row=S.attendance.find(a=>a.id===id);
  if(!row||!confirm(ERPText.text('Delete this attendance record?')))return;
  try{
    atomicRun(()=>{S.attendance=S.attendance.filter(a=>a.id!==id);auditLog('attendance deleted',id,empName(row.empId)+' · '+row.date);});
    if(hrAttendanceView.edit===id)hrAttendanceView.edit='';
    render();toast('Attendance deleted');
  }catch(err){toast(err.message,true);}
}
function saveHr43Attendance(ev){
  ev.preventDefault();
  try{
    if(!erpModuleWrite('hr'))throw new Error('Permission denied');
    const f=Object.fromEntries(new FormData(ev.target)), old=S.attendance.find(a=>a.id===f.id);
    if(f.id&&!old)throw new Error('Attendance record not found');
    if(!S.employees.some(e=>e.id===f.empId&&(e.status==='active'||old?.empId===e.id))||!validDate(f.date)||
      ![f.checkIn,f.checkOut].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))throw new Error('Employee, date, check-in and check-out are required.');
    if(S.attendance.some(a=>a.id!==old?.id&&a.empId===f.empId&&a.date===f.date))
      throw new Error('An attendance record already exists for this employee and date.');
    const hours=hr43AttendanceHours(f), standard=Math.max(1,Number(S.settings?.shiftHours)||8);
    const rec={...old,id:old?.id||uid('att'),empId:f.empId,date:f.date,checkIn:f.checkIn,checkOut:f.checkOut,hours,
      overtimeHours:Math.max(0,r2(hours-standard)),status:old?.status||'recorded',note:String(f.note||'').trim()};
    atomicRun(()=>{
      if(old)S.attendance[S.attendance.indexOf(old)]=rec;else S.attendance.push(rec);
      auditLog(old?'attendance corrected':'attendance recorded',rec.id,(old?old.date+' '+old.checkIn+'–'+old.checkOut+' → ':'')+rec.date+' '+rec.checkIn+'–'+rec.checkOut);
    });
    hrAttendanceView.edit='';render();toast('Attendance saved');
  }catch(e){toast(e.message,true);}
  return false;
}
function vHr43Attendance(){
  const writable=erpModuleWrite('hr'), mayDelete=writable&&erpModuleAction('hr','cancel'), edit=S.attendance.find(a=>a.id===hrAttendanceView.edit);
  const option=(e,selected)=>`<option value="${esc(e.id)}" ${e.id===selected?'selected':''}>${esc(e.name)}</option>`;
  const rows=hrAttendanceRows().map(a=>
    `<tr><td>${esc(a.date)}</td><td>${esc(empName(a.empId))}</td><td>${esc(a.checkIn)}</td><td>${esc(a.checkOut)}</td><td class="n">${fmt(a.hours)}</td><td class="n">${fmt(a.overtimeHours)}</td><td>${esc(a.note||'')}</td><td class="inline">
    ${writable?`<button type="button" class="ghost" data-id="${esc(a.id)}" onclick="hrAttendanceEdit(this.dataset.id)">${ERPText.markupLabel("Edit")}</button>`:''}
    ${mayDelete?`<button type="button" class="ghost" data-id="${esc(a.id)}" onclick="hrAttendanceDelete(this.dataset.id)">${ERPText.markupLabel("Delete")}</button>`:''}</td></tr>`).join('')
    ||'<tr><td colspan="8" class="muted">'+ERPText.markupLabel("No matching attendance records")+'</td></tr>';
  return `<h2>${ERPText.markupLabel("Attendance & overtime")}</h2>
    ${writable?`<div class="card"><h3>${ERPText.markupLabel(edit?"Edit attendance":"Record attendance")}</h3><form onsubmit="return saveHr43Attendance(event)">
      <input type="hidden" name="id" value="${esc(edit?.id||'')}"><div class="grid">
      <label>${ERPText.markupLabel("Employee")}<select name="empId" required><option value="">${ERPText.markupLabel("Select employee.")}</option>${S.employees.filter(e=>e.status==='active'||e.id===edit?.empId).map(e=>option(e,edit?.empId)).join('')}</select></label>
      <label>${ERPText.markupLabel("Date")}<input type="date" name="date" value="${esc(edit?.date||today())}" required></label>
      <label>${ERPText.markupLabel("Check in")}<input type="time" name="checkIn" value="${esc(edit?.checkIn||'')}" required></label>
      <label>${ERPText.markupLabel("Check out")}<input type="time" name="checkOut" value="${esc(edit?.checkOut||'')}" required></label>
      <label>${ERPText.markupLabel("Note")}<input name="note" maxlength="180" value="${esc(edit?.note||'')}"></label></div>
      <div class="actions"><button>${ERPText.markupLabel("Save attendance")}</button>${edit?`<button type="button" class="ghost" onclick="hrAttendanceEdit('')">${ERPText.markupLabel("Cancel")}</button>`:''}</div></form></div>`:''}
    <div class="card"><div class="pagehead"><h3>${ERPText.markupLabel("Attendance register")}</h3><button class="ghost" onclick="exportHr43Attendance()">${ERPText.markupLabel("Export Excel")}</button></div>
      <form class="bar" onsubmit="return hrFilterAttendance(event)">
      <label>${ERPText.markupLabel("From")}<input name="from" type="date" value="${esc(hrAttendanceView.from)}"></label>
      <label>${ERPText.markupLabel("To")}<input name="to" type="date" value="${esc(hrAttendanceView.to)}"></label>
      <label>${ERPText.markupLabel("Employee")}<select name="empId"><option value="">${ERPText.markupLabel("All")}</option>${S.employees.map(e=>option(e,hrAttendanceView.empId)).join('')}</select></label>
      <button>${ERPText.markupLabel("Filter")}</button></form>
      <table class="data"><tr><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Employee")}</th><th>${ERPText.markupLabel("Check in")}</th><th>${ERPText.markupLabel("Check out")}</th><th class="n">${ERPText.markupLabel("Hours")}</th><th class="n">${ERPText.markupLabel("Overtime hours")}</th><th>${ERPText.markupLabel("Note")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${rows}</table></div>`;
}
function exportHr43Attendance(){
  const H=['Date','Employee code','Employee name','Check in','Check out','Hours','Overtime hours','Note'];
  const rows=hrAttendanceRows().map(a=>{const e=S.employees.find(x=>x.id===a.empId)||{};return [a.date,e.no||'',e.name||'',a.checkIn,a.checkOut,a.hours,a.overtimeHours,a.note||''];});
  xlsDownload('attendance-'+today()+'.xlsx','Attendance',H,rows,[5,6]);
}
function saveHr43Loan(ev){
  ev.preventDefault(); const f=Object.fromEntries(new FormData(ev.target));
  try{
    const amount=r2(Number(f.amount)), monthly=r2(Number(f.monthly));
    if(!f.empId||!validDate(f.date)||!(amount>0)||!(monthly>0)||monthly>amount) throw new Error('Enter an employee, date, positive amount and monthly deduction not exceeding the amount.');
    const rec={id:uid('loan'),empId:f.empId,date:f.date,kind:f.kind,reference:String(f.reference||'').trim(),amount,balance:amount,monthly,status:'active'};
    S.employeeLoans.push(rec); auditLog('employee loan',rec.id,`${rec.kind} of SAR ${fmt(amount)} recorded for ${empName(rec.empId)}`);
    save(); render(); toast('Advance / loan recorded');
  }catch(e){toast(e.message,true);} return false;
}
/* Edit or delete an advance / loan (audit, 24 Dec 2026). Recording one posts nothing to the ledger, so a loan that
   nothing has been repaid on (no payroll settlement, no salary receipt deduction) can be corrected in full or deleted.
   Once repayments exist, only the type, reference and planned monthly deduction can change. */
const loanTouched=l=>(l.repayments||[]).length>0||(S.journal||[]).some(j=>j.voucher?.loanId===l.id)||(S.salarySlips||[]).some(s=>s.status!=='void'&&(s.deductions||[]).some(d=>d.loanId===l.id));
function loanEditOpen(id){
  const l=(S.employeeLoans||[]).find(x=>x.id===id);if(!l||!erpModuleWrite('hr'))return;
  draft.loanEdit=id;render();document.getElementById('loanEditForm')?.scrollIntoView({block:'center'});
}
function loanEditForm(){
  const l=draft.loanEdit&&(S.employeeLoans||[]).find(x=>x.id===draft.loanEdit);if(!l||!erpModuleWrite('hr'))return '';
  const locked=loanTouched(l),kinds=['Salary advance','Employee loan','Other receivable'];
  const dis=locked?' disabled':'';
  return `<div class="card" id="loanEditForm"><h3>${ERPText.markupLabel("Edit advance / loan")} · ${esc(empName(l.empId))}</h3>
    ${locked?`<p class="muted">${ERPText.markupLabel("Repayments exist, so the employee, date and amount are locked.")}</p>`:''}
    <form onsubmit="return saveLoanEdit(event)"><div class="grid">
    <label>${ERPText.markupLabel("Employee")}<select name="empId" required${dis}>${hr43EmployeeOptions(l.empId)}${S.employees.some(e=>e.id===l.empId&&e.status==='active')?'':`<option value="${esc(l.empId)}" selected>${esc(empName(l.empId))}</option>`}</select></label>
    <label>${ERPText.markupLabel("Type")}<select name="kind">${kinds.map(k=>`<option ${k===l.kind?'selected':''}>${k}</option>`).join('')}</select></label>
    <label>${ERPText.markupLabel("Date")}<input type="date" name="date" value="${esc(l.date)}" required${dis}></label>
    <label>${ERPText.markupLabel("Amount (SAR)")}<input type="number" name="amount" min="0.01" step="0.01" value="${esc(l.amount)}" required${dis}></label>
    <label>${ERPText.markupLabel("Planned monthly deduction (SAR)")}<input type="number" name="monthly" min="0.01" step="0.01" value="${esc(l.monthly)}" required></label>
    <label>${ERPText.markupLabel("Reference")}<input name="reference" maxlength="80" value="${esc(l.reference||'')}"></label></div>
    <div class="actions"><button>${ERPText.markupLabel("Save changes")}</button><button type="button" class="ghost" onclick="draft.loanEdit='';render()">${ERPText.markupLabel("Cancel")}</button></div></form></div>`;
}
function editLoan(id,f){
  const l=(S.employeeLoans||[]).find(x=>x.id===id);if(!l)throw Error('Advance / loan not found');
  const locked=loanTouched(l),monthly=r2(Number(f.monthly));
  const amount=locked?l.amount:r2(Number(f.amount)),date=locked?l.date:String(f.date||''),empId=locked?l.empId:String(f.empId||'');
  if(!empId||!S.employees.some(e=>e.id===empId)||!validDate(date)||!(amount>0)||!(monthly>0)||monthly>amount)
    throw Error('Enter an employee, date, positive amount and monthly deduction not exceeding the amount.');
  const before=`${l.kind} ${fmt(l.amount)} / ${fmt(l.monthly)}`;
  Object.assign(l,{kind:String(f.kind||l.kind),reference:String(f.reference||'').trim(),monthly});
  if(!locked)Object.assign(l,{empId,date,amount,balance:amount});
  auditLog('employee loan',l.id,`Edited: ${before} → ${l.kind} ${fmt(l.amount)} / ${fmt(l.monthly)}`);
  return l;
}
function saveLoanEdit(e){
  e.preventDefault();
  try{atomicRun(()=>editLoan(draft.loanEdit,Object.fromEntries(new FormData(e.target))));draft.loanEdit='';save();render();toast('Advance / loan updated');}
  catch(x){toast(x.message,true);}
  return false;
}
function deleteLoan(id){
  const l=(S.employeeLoans||[]).find(x=>x.id===id);if(!l||!erpModuleWrite('hr'))return;
  if(loanTouched(l))return toast('Repayments exist on this advance / loan, so it cannot be deleted.',true);
  if(!confirm(`Delete the ${l.kind.toLowerCase()} of ${fmt(l.amount)} for ${empName(l.empId)}?`))return;
  try{atomicRun(()=>{S.employeeLoans=S.employeeLoans.filter(x=>x!==l);auditLog('employee loan',l.id,`Deleted ${l.kind} of SAR ${fmt(l.amount)} for ${empName(l.empId)}`);});
    if(draft.loanEdit===id)draft.loanEdit='';save();render();toast('Advance / loan deleted');}catch(x){toast(x.message,true);}
}
function payrollLoanSettlements(payrollId,employeeId){
  return (S.employeeLoans||[]).filter(l=>l.empId===employeeId)
    .flatMap(l=>(l.repayments||[]).filter(r=>r.payrollId===payrollId).map(r=>({...r,loanId:l.id})));
}
function loanPayrollAvailable(run,employeeId){
  const line=run.lines.find(x=>x.empId===employeeId);
  return Math.max(0,r2((line?.otherDed||0)-payrollLoanSettlements(run.id,employeeId).reduce((total,r)=>total+r.amount,0)));
}
const loanCanSettle=()=>erpModuleWrite('hr')&&erpCanPost('PAYROLL')&&erpModuleAction('hr','post');
function openLoanSettlement(id){
  if(!loanCanSettle())return;
  draft.loanSettlement=id;
  render();
}
function settlePayrollLoan(d){
  if(!loanCanSettle())throw new Error('Payroll settlement requires HR and accounting posting access');
  const loan=S.employeeLoans.find(l=>l.id===d.loanId&&l.status==='active');
  const run=S.payrolls.find(p=>p.id===d.payrollId);
  const amount=r2(Number(d.amount));
  if(!loan||!run||!S.journal.some(j=>j.id===run.jeId&&j.source==='PAYROLL'))throw new Error('Choose an active loan and posted payroll');
  if((S.salarySlips||[]).some(s=>s.empId===loan.empId&&s.month===run.period&&s.status!=='void'&&!s.usesPostedRepayments&&
    (s.deductions||[]).some(line=>line.loanId===loan.id)))
    throw new Error('A legacy salary receipt already reduced this loan for this month');
  if(!Number.isFinite(amount)||!(amount>0)||amount>Math.min(loan.balance,loanPayrollAvailable(run,loan.empId)))
    throw new Error('Enter an amount within the loan balance and unallocated payroll deduction');
  const account=acc(d.account);
  if(!account||account.active===false||account.type!=='asset'||loan.repaymentAccount&&loan.repaymentAccount!==account.code)
    throw new Error('Select the employee advance receivable account');
  if(!validDate(d.date)||d.date<run.date||d.date<loan.date)throw new Error('Settlement date must be on or after the payroll and loan dates');
  const balance=r2(S.journal.filter(j=>j.date<=d.date).flatMap(j=>j.lines||[])
    .filter(l=>l.account===account.code&&l.partner===loan.empId).reduce((sum,l)=>sum+(l.debit||0)-(l.credit||0),0));
  if(amount>balance)throw new Error('The employee receivable ledger balance does not cover this settlement');
  const journal=post(d.date,'Payroll loan settlement '+run.period+' · '+loan.id,
    [{account:'5020',debit:amount},{account:account.code,credit:amount,partner:loan.empId}],'PAYROLL','',docJournalId(d.date,run.id,'LOAN'));
  loan.repayments=loan.repayments||[];
  loan.repayments.push({payrollId:run.id,period:run.period,date:d.date,amount,account:account.code,jeId:journal.id});
  loan.repaymentAccount=account.code;
  loan.balance=r2(loan.balance-amount);
  if(!loan.balance)loan.status='closed';
  auditLog('payroll loan settlement',loan.id,journal.id+' · '+run.id);
  return journal;
}
function saveLoanSettlement(event){
  event.preventDefault();
  try{atomicRun(()=>settlePayrollLoan(Object.fromEntries(new FormData(event.target))));
    draft.loanSettlement='';render();toast('Loan settlement posted');}
  catch(err){toast(err.message,true);}
  return false;
}
function loanSettlementForm(){
  const loan=loanCanSettle()&&S.employeeLoans.find(l=>l.id===draft.loanSettlement&&l.status==='active');
  if(!loan)return '';
  const runs=S.payrolls.filter(p=>loanPayrollAvailable(p,loan.empId)>0);
  const accounts=S.coa.filter(a=>a.type==='asset'&&a.active!==false&&(!cvAdvanceAccount(loan)||a.code===cvAdvanceAccount(loan)));
  return `<div class="card"><h3>${ERPText.markupLabel("Settle from posted payroll")} · ${esc(empName(loan.empId))}</h3>
    <p class="muted">${ERPText.markupLabel("Select the receivable account already debited for this employee advance. Settlement allocates a deduction from a posted payroll run.")}</p>
    <form onsubmit="return saveLoanSettlement(event)"><input type="hidden" name="loanId" value="${esc(loan.id)}"><div class="grid">
    <label>${ERPText.markupLabel("Payroll")}<select name="payrollId" required><option value="">${ERPText.markupLabel("Select.")}</option>
    ${runs.map(r=>`<option value="${esc(r.id)}">${esc(r.period)} · ${fmt(loanPayrollAvailable(r,loan.empId))}</option>`).join('')}</select></label>
    <label>${ERPText.markupLabel("Receivable account")}<select name="account" required><option value="">${ERPText.markupLabel("Select.")}</option>
    ${accounts.map(a=>`<option value="${esc(a.code)}">${esc(a.code)} · ${esc(a.name)}</option>`).join('')}</select></label>
    <label>${ERPText.markupLabel("Date")}<input type="date" name="date" value="${today()}" required></label>
    <label>${ERPText.markupLabel("Amount (SAR)")}<input type="number" name="amount" min=".01" max="${loan.balance}" step=".01" required></label></div>
    <div class="actions"><button>${ERPText.markupLabel("Post settlement")}</button><button type="button" class="ghost" onclick="openLoanSettlement('')">${ERPText.markupLabel("Cancel")}</button></div></form></div>`;
}
function vHr43Loans(){
  const rows=S.employeeLoans.slice().reverse().map(l=>`<tr data-record-id="${esc(l.id)}"><td>${esc(l.date)}</td><td>${esc(empName(l.empId))}</td><td>${esc(l.kind)}</td><td>${esc(l.reference||'')}</td><td class="n">${fmt(l.amount)}</td><td class="n">${fmt(l.balance)}</td><td class="n">${fmt(l.monthly)}</td><td>${esc(l.status)}${(l.repayments||[]).map(r=>`<small style="display:block">${esc(r.period)} · ${fmt(r.amount)} · ${esc(r.jeId)}</small>`).join('')}</td><td>${loanCanSettle()&&l.status==='active'?`<button type="button" class="ghost" data-id="${esc(l.id)}" onclick="openLoanSettlement(this.dataset.id)">${ERPText.markupLabel("Settle from posted payroll")}</button>`:''}${erpModuleWrite('hr')?`<button type="button" class="ghost" data-id="${esc(l.id)}" onclick="loanEditOpen(this.dataset.id)">${ERPText.markupLabel("Edit")}</button>`:''}${erpModuleWrite('hr')&&!loanTouched(l)?`<button type="button" class="ghost btn-del" data-id="${esc(l.id)}" onclick="deleteLoan(this.dataset.id)">${ERPText.markupLabel("Delete")}</button>`:''}</td></tr>`).join('')
    ||'<tr><td colspan="9" class="muted">No employee advances or loans recorded.</td></tr>';
  return `<h2>${ERPText.markupLabel("Employee advances & loans")}</h2><div class="hr43-note">${ERPText.markupLabel('Record approved deductions in payroll, then allocate them here to settle the corresponding advance.')}</div>
    <div class="card"><h3>${ERPText.markupLabel("Record advance / loan")}</h3><form onsubmit="return saveHr43Loan(event)"><div class="grid">
      <label>${ERPText.markupLabel("Employee")}<select name="empId" required>${hr43EmployeeOptions()}</select></label>
      <label>${ERPText.markupLabel("Type")}<select name="kind"><option>Salary advance</option><option>Employee loan</option><option>Other receivable</option></select></label>
      <label>${ERPText.markupLabel("Date")}<input type="date" name="date" value="${today()}" required></label>
      <label>${ERPText.markupLabel("Amount (SAR)")}<input type="number" name="amount" min="0.01" step="0.01" required></label>
      <label>Planned monthly deduction (SAR)<input type="number" name="monthly" min="0.01" step="0.01" required></label>
      <label>${ERPText.markupLabel("Reference")}<input name="reference" maxlength="80"></label></div><div class="actions"><button>${ERPText.markupLabel("Save advance / loan")}</button></div></form></div>
    ${loanEditForm()}${loanSettlementForm()}<div class="card"><div class="pagehead"><h3>${ERPText.markupLabel("Outstanding balances")}</h3><button class="ghost" onclick="exportHr43Loans()">${ERPText.markupLabel("Export Excel")}</button></div>
      <table class="data"><tr><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Employee")}</th><th>${ERPText.markupLabel("Type")}</th><th>${ERPText.markupLabel("Reference")}</th><th class="n">${ERPText.markupLabel("Original")}</th><th class="n">${ERPText.markupLabel("Balance")}</th><th class="n">${ERPText.markupLabel("Monthly plan")}</th><th>${ERPText.markupLabel("Status")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${rows}</table></div>`;
}
function exportHr43Loans(){
  const H=['Date','Employee','Type','Reference','Original amount','Outstanding balance','Monthly plan','Status'];
  const rows=S.employeeLoans.map(l=>[l.date,empName(l.empId),l.kind,l.reference||'',l.amount,l.balance,l.monthly,l.status]);
  xlsDownload(`employee-loans-${today()}.xlsx`,'Employee loans',H,rows,[4,5,6]);
}
function saveHr43GosiRule(ev){
  ev.preventDefault(); const f=Object.fromEntries(new FormData(ev.target));
  try{
    if(!erpModuleWrite('hr')||f.confirmed==='yes'&&!erpModuleAction('hr','approve'))throw new Error('HR approval permission is required to confirm a contribution rule');
    const emp=Number(f.emp),er=Number(f.er),cap=Number(f.cap);
    if(!f.category||!validDate(f.effective)||!Number.isFinite(emp)||!Number.isFinite(er)||emp<0||er<0||emp>100||er>100||!(cap>0)) throw new Error('Enter a category, effective date, valid contribution rates and a positive wage cap.');
    const category=String(f.category||'').trim();
    if(!category)throw new Error('Enter an employee category');
    if(f.confirmed==='yes'&&S.gosiRules.some(r=>r.confirmed&&gosiCategoryKey(r.category)===gosiCategoryKey(category)&&r.effective===f.effective))throw new Error('A confirmed rule already exists for this category and date');
    const rule={id:uid('gosi'),category,effective:f.effective,emp,er,cap,source:String(f.source||'').trim(),confirmed:f.confirmed==='yes'};
    atomicRun(()=>{S.gosiRules.push(rule);S.gosiRules.sort((a,b)=>a.effective.localeCompare(b.effective));
      auditLog('GOSI rule',rule.id,`${rule.category} rates set to employee ${emp}% / employer ${er}% from ${rule.effective}`);});
    render();toast('GOSI rule saved');
  }catch(e){toast(e.message,true);} return false;
}
function vHr43Gosi(){
  const rows=S.gosiRules.slice().sort((a,b)=>b.effective.localeCompare(a.effective)).map(r=>
    `<tr><td>${esc(r.category)}</td><td>${esc(r.effective)}</td><td class="n">${fmt(r.emp)}%</td><td class="n">${fmt(r.er)}%</td><td class="n">${fmt(r.cap)}</td><td>${r.confirmed?("<span class=\"pill paid\">"+ERPText.markupLabel("Confirmed")+"</span>"):'<span class="pill open">Unconfirmed</span>'}</td><td>${esc(r.source||'')}</td></tr>`).join('')
    ||'<tr><td colspan="7" class="muted">No configurable GOSI rules saved. Existing employee-level rates continue to be used.</td></tr>';
  return `<h2>${ERPText.markupLabel("GOSI contribution settings")}</h2><div class="hr43-note"><b>Compliance control:</b> Rates vary by applicable insurance scheme, employee cohort, nationality and effective date. This screen stores your approved settings; it does not certify statutory rates. Verify each rule against the employee’s GOSI registration and current official guidance before payroll.</div>
    <div class="card"><h3>${ERPText.markupLabel("Add effective-dated rule")}</h3><form onsubmit="return saveHr43GosiRule(event)"><div class="grid">
      <label>Employee category<input name="category" placeholder="e.g. Saudi – applicable scheme" required></label>
      <label>${ERPText.markupLabel("Effective from")}<input type="date" name="effective" required></label>
      <label>Employee rate (%)<input type="number" name="emp" min="0" max="100" step="0.001" required></label>
      <label>Employer rate (%)<input type="number" name="er" min="0" max="100" step="0.001" required></label>
      <label>Contribution wage cap (SAR)<input type="number" name="cap" min="1" step="0.01" value="45000" required></label>
      <label>Source / confirmation reference<input name="source" maxlength="180"></label>
      <label style="flex-direction:row;align-items:center"><input type="checkbox" name="confirmed" value="yes" ${erpModuleAction('hr','approve')?'':'disabled'}> ${ERPText.markupLabel("Confirmed against official GOSI record")}</label></div><div class="actions"><button>${ERPText.markupLabel("Save GOSI rule")}</button></div></form></div>
    <div class="card"><h3>${ERPText.markupLabel("Saved GOSI rules")}</h3><table class="data"><tr><th>${ERPText.markupLabel("Category")}</th><th>${ERPText.markupLabel("Effective from")}</th><th class="n">${ERPText.markupLabel("Employee")}</th><th class="n">Employer</th><th class="n">Wage cap</th><th>Verification</th><th>${ERPText.markupLabel("Reference")}</th></tr>${rows}</table>
    <p class="muted">${ERPText.markupLabel('Payroll uses the confirmed rule effective for the employee category and date. Individual rates apply when no confirmed rule matches.')}</p></div>`;
}
function hr43EosCalc(empId,endDate,reason){
  const e=S.employees.find(x=>x.id===empId); if(!e) throw new Error('Employee not found');
  if(!validDate(e.hireDate)||!validDate(endDate)||endDate<e.hireDate) throw new Error('Check the joining date and termination date.');
  const wage=r2(empMonthly(currentSalary(e)));
  // Service counted in calendar years (Article 84/85): whole years from the joining date to the day after the last day,
  // and the part year as a share of that year. Dividing days by 365 let leap days push 5 years past the 5-year band.
  const anniversary=n=>{const [y,m,d]=e.hireDate.split('-').map(Number),t=new Date(Date.UTC(y+n,m-1,d));if(t.getUTCMonth()!==m-1)t.setUTCDate(0);return t.getTime();};
  const stop=Date.parse(endDate+'T00:00:00Z')+86400000;
  let whole=0;while(anniversary(whole+1)<=stop)whole++;
  const years=whole+(stop-anniversary(whole))/(anniversary(whole+1)-anniversary(whole));
  const first=Math.min(years,5),later=Math.max(0,years-5);
  const full=r2(wage*(0.5*first+later));
  let factor=1, note='Full award basis';
  if(reason==='resignation'){
    if(years<2){factor=0;note='Resignation under 2 years: no award under the general Article 85 rule';}
    else if(years<=5){factor=1/3;note='Resignation: one-third entitlement band';}
    else if(years<10){factor=2/3;note='Resignation: two-thirds entitlement band';}
    else note='Resignation: full entitlement band';
  }
  return {empId,employee:e.name,hireDate:e.hireDate,endDate,serviceYears:years,wage,fullAward:full,factor,amount:r2(full*factor),reason,note};
}
function saveHr43Eos(ev){
  ev.preventDefault();const f=Object.fromEntries(new FormData(ev.target));
  try{
    const c=hr43EosCalc(f.empId,f.endDate,f.reason);
    if(S.eosSettlements.some(x=>x.empId===c.empId&&x.endDate===c.endDate)) throw new Error('An EOS calculation already exists for this employee and date.');
    const rec={...c,id:uid('eos'),status:'draft',createdAt:new Date().toISOString()};
    S.eosSettlements.push(rec);auditLog('EOS calculation',rec.id,`${c.employee}: SAR ${fmt(c.amount)} (${c.note})`);
    save();render();toast('EOS calculation saved as draft');
  }catch(e){toast(e.message,true);}return false;
}
function vHr43Eos(){
  const rows=S.eosSettlements.slice().reverse().map(x=>`<tr data-record-id="${esc(x.id)}"><td>${esc(x.employee)}</td><td>${esc(x.hireDate)}</td><td>${esc(x.endDate)}</td><td>${esc(x.reason)}</td><td class="n">${fmt(x.serviceYears)}</td><td class="n">${fmt(x.wage)}</td><td class="n">${fmt(x.amount)}</td><td>${hr43Status(x.status)}</td></tr>`).join('')
    ||'<tr><td colspan="8" class="muted">No EOS calculations yet.</td></tr>';
  return `<h2>${ERPText.markupLabel("End of service settlements")}</h2><div class="hr43-note">Draft estimate based on the general Article 84 award structure and Article 85 resignation bands. Special cases, contract terms, wage components, exclusions and legal amendments require HR/legal review before settlement. The estimate uses current monthly salary components in the employee master as a proxy for last wage; confirm the legally applicable wage before approval.</div>
    <div class="card"><h3>${ERPText.markupLabel("Calculate EOS estimate")}</h3><form onsubmit="return saveHr43Eos(event)"><div class="grid">
      <label>${ERPText.markupLabel("Employee")}<select name="empId" required>${hr43EmployeeOptions()}</select></label>
      <label>Termination date<input type="date" name="endDate" value="${today()}" required></label>
      <label>${ERPText.markupLabel("Reason")}<select name="reason"><option value="termination">Employer / other termination</option><option value="resignation">Employee resignation</option><option value="force majeure">Force majeure (review required)</option></select></label></div><div class="actions"><button>${ERPText.markupLabel("Calculate and save draft")}</button></div></form></div>
    <div class="card"><h3>${ERPText.markupLabel("Saved EOS drafts")}</h3><table class="data"><tr><th>${ERPText.markupLabel("Employee")}</th><th>Joining</th><th>${ERPText.markupLabel("End date")}</th><th>${ERPText.markupLabel("Reason")}</th><th class="n">Service years</th><th class="n">Monthly wage</th><th class="n">Estimated EOS (SAR)</th><th>${ERPText.markupLabel("Status")}</th></tr>${rows}</table></div>`;
}
function hr43WpsCsv(pr){
  const H=['Employee ID','Employee Name','IBAN','Basic Salary','Housing Allowance','Other Earnings','Deductions','Net Salary','Payroll Month'];
  const rows=pr.lines.map(l=>{
    const e=S.employees.find(x=>x.id===l.empId)||{};
    return [e.no||'',e.name||'',e.iban||'',l.basic||0,l.housing||0,r2((l.transport||0)+(l.other||0)+(l.overtime||0)),r2((l.absence||0)+(l.otherDed||0)+(l.gosiEmp||0)),l.net||0,pr.period];
  });
  const cell=v=>{const text=String(v??'');const z=typeof v==='string'&&/^(?:\s*[=+@-]|[\t\r\n])/.test(text)?"'"+text:text;return /[",\r\n]/.test(z)?'"'+z.replace(/"/g,'""')+'"':z;};
  return [H,...rows].map(r=>r.map(cell).join(',')).join('\r\n');
}
function exportHr43Wps(id){
  const pr=S.payrolls.find(p=>p.id===id);if(!pr)return toast('Payroll run not found',true);
  if(pr.lines.some(l=>!S.employees.find(e=>e.id===l.empId)?.iban)) return toast('Add a bank IBAN to every employee in the employee master before preparing this file.',true);
  const blob=new Blob(['\ufeff'+hr43WpsCsv(pr)],{type:'text/csv;charset=utf-8'});
  saveFile(`WPS-preparation-${pr.period}.csv`,blob);
  auditLog('WPS export',pr.id,`CSV preparation file generated for ${pr.period}`);save();
}
async function saveHr43Expense(ev){
  ev.preventDefault();const f=Object.fromEntries(new FormData(ev.target));
  try{
    const amount=r2(Number(f.amount)),vat=r2(Number(f.vat));
    if(!f.empId||!validDate(f.date)||!String(f.description||'').trim()||!(amount>0)||vat<0) throw new Error('Enter employee, date, description, positive amount and valid VAT.');
    const previous=S.employeeExpenses.find(x=>x.id===ev.target.dataset.edit);
    if(ev.target.dataset.edit&&(!previous||previous.status!=='draft'))throw Error('Reopen the current claim before editing.');
    const isDraft=ev.submitter?.value==='draft';
    if(!isDraft&&(f.soId||String(f.projectName||'').trim())&&!['material','rental'].includes(f.business))
      throw Error(soT('Choose the business for this expense.','اختر نشاط المصروف المرتبط بالأمر أو المشروع.'));
    const receipt=f.receipt?.size?await ERPPoAttachment.fromFile(f.receipt):previous?.receipt;
    if(!receipt&&!isDraft)throw Error('Attach receipt before submission');
    if(f.paidBy==='company'&&!bankJournals().some(j=>j.account===f.cash))throw Error('Select the paying company journal');
    if(previous&&!['draft','submitted','rejected'].includes(previous.status))throw Error('Claim already processed');
    if(vat&&(!f.reference.trim()||Math.round(amount*100*.15)!==Math.round(vat*100)))throw Error('Enter a receipt reference and standard recoverable VAT only');
    if(f.reference.trim()&&S.employeeExpenses.some(x=>x!==previous&&x.empId===f.empId&&x.status!=='rejected'&&x.reference?.trim().toLowerCase()===f.reference.trim().toLowerCase()))throw Error('Receipt already submitted');
    const rec={id:previous?.id||uid('exp'),empId:f.empId,date:f.date,description:String(f.description).trim(),category:f.category,
      amount,vat,receipt,paidBy:f.paidBy,cash:f.cash||'',vendor:f.vendor||'',reference:String(f.reference||'').trim(),status:isDraft?'draft':'submitted',jeId:'',
      // The sales order or project the expense belongs to and its business, for Profit by Order & Project (24 Dec 2026).
      ...(typeof soExpenseLink==='function'?soExpenseLink(f):{})};
    if(previous)Object.assign(previous,rec,{reason:""});else S.employeeExpenses.push(rec);auditLog('expense claim',rec.id,`${empName(rec.empId)} ${rec.status} ${rec.description} for SAR ${fmt(amount+vat)}`);
    save();render();toast(isDraft?'Draft saved':'Expense claim submitted');
  }catch(e){toast(e.message,true);}return false;
}

// Approves claims: the admin or a user with HR approval (owner, 27 Dec 2026). The account mapping stays with the admin.
function expenseManager(){return window.ERPCloud?.state?.user?.role==='admin'||erpModuleAction('hr','approve')}
function expenseSettingsAdmin(){return window.ERPCloud?.state?.user?.role==='admin'}
async function uploadExpenseDraft(input){
 const file=input.files[0];if(!file||!erpModuleWrite('hr'))return;
 try{
  const receipt=await ERPPoAttachment.fromFile(file);
  const x={id:uid('exp'),empId:'',description:file.name.slice(0,160),date:today(),category:'EXP_GEN',amount:0,vat:0,reference:'',receipt,status:'draft',paidBy:'employee',cash:'',vendor:'',jeId:''};
  S.employeeExpenses.push(x);auditLog('expense draft uploaded',x.id,file.name);
  Object.assign(exFilter,{page:0,status:'draft',from:'',to:'',q:'',group:''});
  if(save()!==false){render();reviseExpense(x.id,false)}
 }catch(e){toast(e.message,true)}
}
function deleteExpenseDraft(id){
 const record=S.employeeExpenses.find(x=>x.id===id);
 if(record?.status!=='draft'||!erpModuleWrite('hr')||!confirm(soT('Delete this draft?','حذف المسودة؟')))return;
 S.employeeExpenses=S.employeeExpenses.filter(x=>x!==record);
 auditLog('expense draft deleted',id,record.description);save();render();
}
function expenseSettings(){
 if(!expenseSettingsAdmin())return '';
 const accounts=S.coa.filter(ExpensePolicy.eligible);
 return `<details class="card" id="expenseAccounts"><summary>${soT('Expense categories & accounts','فئات المصروفات وحساباتها')}</summary><form onsubmit="return assignExpenseAccounts(event)"><div class="grid">${Object.entries(ExpensePolicy.categories).map(([key,label])=>`<label>[${esc(key)}] ${soT(...label)}<select name="${esc(key)}"><option value="">—</option>${accounts.map(a=>`<option value="${esc(a.code)}" ${S.settings?.expenseAccounts?.[key]===a.code?'selected':''}>${esc(a.code)} · ${esc(a.name)}</option>`).join('')}</select></label>`).join('')}</div><button type="submit">${ERPText.text('Save')}</button></form></details>`;
}
function assignExpenseAccounts(e){
 e.preventDefault();if(!expenseSettingsAdmin())return false;
 const map=Object.fromEntries([...new FormData(e.target)].filter(([,v])=>v));
 if(Object.keys(map).some(k=>!ExpensePolicy.account({settings:{expenseAccounts:map},coa:S.coa},k)))return false;
 S.settings.expenseAccounts=map;auditLog('expense account mapping','settings',JSON.stringify(map));save();render();return false;
}
function approveHr43Expense(id){
  const x=S.employeeExpenses.find(a=>a.id===id);if(!x||x.status!=='submitted')return;
  if(!x.receipt)return toast('Receipt required',true);
  if(!expenseManager())return toast('Approval permission required',true);
  x.status='approved';x.approvedBy=ERPCloud.state.user.username;x.approvedAt=new Date().toISOString();auditLog('expense approved',id,`approved SAR ${fmt(x.amount+x.vat)}`);save();render();toast('Expense approved');
}
function postHr43Expense(id){
  const x=S.employeeExpenses.find(a=>a.id===id);if(!x||x.status!=='approved')return toast('Only approved expense claims can be posted.',true);
  try{
    const expAcc=ExpensePolicy.account(S,x.category);
    if(!expAcc)throw Error(soT('Ask an administrator to assign this expense category to an active account.','يجب ربط فئة المصروف بحساب نشط بواسطة المدير.'));
    if(!erpModuleWrite('accounting'))throw Error('Accounting access required');
    atomicRun(()=>{
    x.expenseAccount=expAcc;
    ensureAccounts([['2350','Employee expense payable','liability'],['1300','Input VAT','asset']]);
      const lines=[{account:expAcc,debit:x.amount,credit:0,desc:x.description,partner:x.empId}];
      if(x.vat) lines.push({account:'1300',debit:x.vat,credit:0,desc:'Input VAT'});
      const company=x.paidBy==='company';
      lines.push({account:company?x.cash:'2350',debit:0,credit:r2(x.amount+x.vat),desc:company?'Petty cash':'Employee expense payable',partner:x.empId});
      const je=post(x.date,`Employee expense ${x.id} – ${x.description}`,lines,'HR-EXP','',docJournalId(x.date,x.id));
      if(company)Object.assign(x,{paid:true,paidDate:x.date,paymentAccount:x.cash,paymentNo:je.id});
      x.jeId=je.id;x.status='posted';x.postedAt=new Date().toISOString();
      auditLog('expense posted',x.id,`posted to ${je.id}`);
    });
    save();render();toast('Expense posted to accounting');
  }catch(e){toast(e.message,true);}
}
function payHr43Expense(id,account,date,requestNo){
  const x=S.employeeExpenses.find(a=>a.id===id); if(!x||x.status!=='posted'||x.paid) throw new Error('Only posted, unpaid expense claims can be paid');
  if(!validDate(date)||date<x.date) throw new Error('Payment cannot precede the claim');
  const jr=bankJournals().find(j=>j.account===String(account)); if(!jr) throw new Error('Choose a valid bank or cash journal');
  const amount=r2(x.amount+x.vat); const no=nextJournalId('PAY',date,jr.code);
  const je=post(date,`Expense payment ${no} – ${x.id} ${x.description}`,[{account:'2350',debit:amount,partner:x.empId},{account:jr.account,credit:amount}],'PAY',jr.code);
  x.paid=true; x.paidDate=date; x.paymentAccount=jr.account; x.paymentNo=je.id; x.paymentJeId=je.id;x.requestNo=requestNo;
  auditLog('expense paid',x.id,`Paid ${fmt(amount)} via ${jr.name}; ${no}`);
}
function payHr43ExpenseForm(e,id){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));try{payHr43Expense(id,f.account,f.date,f.requestNo);save();render();toast('Expense payment recorded');}catch(err){toast(err.message,true);}return false;}
function requestExpensePayment(id){
 const x=S.employeeExpenses.find(r=>r.id===id);
 if(!x||x.paid||x.status!=='posted')return;
 openRequests({payment:true,payeeType:'Employee',payee:empName(x.empId),bill:x.id,net:x.amount,vat:x.vat?15:0,detail:x.description});
}
function resetSubmittedExpense(id){
 const x=S.employeeExpenses.find(r=>r.id===id);
 if(!x||!(x.status==='submitted'&&expenseManager()||x.status==='rejected'&&erpModuleWrite('hr')))return;
 x.status='draft';auditLog('expense returned to draft',id,x.description);save();render();
}
function reviseExpense(id,reject){
 const x=S.employeeExpenses.find(r=>r.id===id);
 if(!x||x.status==='posted')return;
 if(reject){
   if(!expenseManager()||!(x.status==='submitted'))return;
   const reason=prompt('Reason for rejection')?.trim();if(!reason)return;
   x.status='rejected';x.reason=reason;auditLog('expense rejected',id,reason);save();render();return;
 }
 const f=document.querySelector('#expenseEntry');f.dataset.edit=id;
 for(const name of ['empId','date','description','category','amount','vat','reference','vendor','paidBy','cash'])f.elements[name].value=x[name]??(name==='paidBy'?'employee':'');
 f.closest('details').open=true;f.elements.description.focus();
}
function expenseReport(mode){
 const headers=['Date','Employee','Description','Reference','Net','VAT','Total','Status','Journal','Voucher'];
 const rows=exFilter.filtered.map(x=>[x.date,empName(x.empId),x.description,x.reference||'',x.amount,x.vat,r2(x.amount+x.vat),x.paid?'Paid':x.status,x.jeId||'',x.paymentJeId||'']);
 if(exFilter.group){
  const g=groupedClaims(exFilter);
  if(mode==='excel')return saveFile('Expense-summary.xlsx',xlsxBlob('Expenses',g.headers,g.rows,[2,3]));
  return dxOpen('Expense summary','<h1>'+ERPText.text('Expense summary')+'</h1>'+regTable(g.headers,g.rows),true);
 }
 if(mode==='excel')return saveFile('Employee-expenses.xlsx',xlsxBlob('Expenses',headers,rows,[4,5,6]));
 const row=(arr,tag)=>'<tr>'+arr.map(v=>'<'+tag+'>'+esc(String(v))+'</'+tag+'>').join('')+'</tr>';
 return dxOpen('Employee expenses','<style>td,th{padding:4px;border:1px solid #ccd5df;overflow-wrap:anywhere;font-size:9px}tr{break-inside:avoid}th{background:#edf2f6}</style><h1>Employee expenses · SAR</h1><table><thead>'+row(headers,'th')+'</thead><tbody>'+rows.map(r=>row(r.map(v=>typeof v==='number'?fmt(v):v),'td')).join('')+'</tbody></table>',true);
}
function claimDetail(x){
 const journal=S.journal.find(j=>j.id===x.jeId);
 const details=[['Employee',empName(x.empId)],['Expense date',x.date],['Manager',x.approvedBy],['Approved',x.approvedAt],['Category',x.category],['Vendor',x.vendor],
 ['Reference',x.reference],['Paid by',x.paidBy||'employee'],['Account',journal?.lines.find(l=>l.debit>0&&l.account!=='1300')?.account||ExpensePolicy.account(S,x.category)],['Net',fmt(x.amount)],['VAT',fmt(x.vat)],['Total',fmt(r2(x.amount+x.vat))+' SAR'],['Reason',x.reason]];
 return `<div class="reg"><div class="regbar"><button onclick="exFilter.detail=null;render()">← ${ERPText.text('Back')}</button>${journal?regLink('je',journal):''}<span class="pill">${hr43Status(x.paid?'paid':x.status)}</span></div>
 <div class="reg-pair"><article class="card"><small>${ERPText.text('Description')}</small><h2>${esc(x.description)}</h2>${regFields(details.map(([k,v])=>[ERPText.text(k),v]))}</article>
 <aside class="card"><h3>${ERPText.text('Receipt')}</h3>${x.receipt?`<button data-id="${esc(x.id)}" onclick="previewOriginalPo(S.employeeExpenses.find(x=>x.id===this.dataset.id).receipt)">${esc(x.receipt.name)}</button>${claimImage(x.receipt)}`:'—'}</aside></div></div>`;
}
function claimImage(file){
 try{
  ERPPoAttachment.validate(file);
  if(['image/jpeg','image/png'].includes(file.mime))return '<img style="display:block;width:100%;object-fit:contain;max-height:65vh" alt="Receipt" src="data:'+file.mime+';base64,'+file.data+'">';
 }catch{}
 return '';
}
function vHr43Expenses(){
 const selected=exFilter.detail&&S.employeeExpenses.find(x=>x.id===exFilter.detail);
 if(selected)return claimDetail(selected);

  const rows=expensePageRows().map(x=>`<tr><td>${esc(x.date)}</td><td>${esc(empName(x.empId))}</td><td><button class="reg-link" data-id="${esc(x.id)}" onclick="exFilter.detail=this.dataset.id;render()">${esc(x.description)}</button></td><td>${esc(x.category)}</td><td class="n">${fmt(x.amount)}</td><td class="n">${fmt(x.vat)}</td><td>${x.receipt?'<button type="button" class="ghost" data-id="'+esc(x.id)+'" onclick="previewOriginalPo(S.employeeExpenses.find(x=>x.id===this.dataset.id).receipt)">Receipt</button>':''}${x.jeId?regLink('je',S.journal.find(j=>j.id===x.jeId)):''}${hr43Status(x.status)}${x.paid?' · Paid':''}</td><td>${x.status==='rejected'?`<button data-id="${esc(x.id)}" onclick="resetSubmittedExpense(this.dataset.id)">${soT('Reset to draft','إعادة للمسودة')}</button>`:x.status==='draft'?`<button data-id="${esc(x.id)}" onclick="deleteExpenseDraft(this.dataset.id)">${ERPText.text('Delete')}</button><button data-id="${esc(x.id)}" onclick="reviseExpense(this.dataset.id,false)">Edit</button>`:''}${expenseManager()&&(x.status==='submitted')?`<button data-id="${esc(x.id)}" onclick="reviseExpense(this.dataset.id,true)">Reject</button>`:esc(x.reason||'')}${x.status==='submitted'&&expenseManager()?`<button data-id="${esc(x.id)}" onclick="resetSubmittedExpense(this.dataset.id)">${soT('Return to draft','إعادة للمسودة')}</button><button data-id="${esc(x.id)}" onclick="approveHr43Expense(this.dataset.id)">${ERPText.markupLabel("Approve")}</button>`:x.status==='approved'&&erpModuleWrite('accounting')?`<button data-id="${esc(x.id)}" onclick="postHr43Expense(this.dataset.id)">Post to GL</button>`:x.status==='posted'&&!x.paid?`<button data-id="${esc(x.id)}" onclick="requestExpensePayment(this.dataset.id)">Request payment</button><form class="bar" data-id="${esc(x.id)}" onsubmit="return payHr43ExpenseForm(event,this.dataset.id)"><input type="date" name="date" min="${esc(x.date)}" value="${today()}" required><select name="account">${bankJournals().map(j=>`<option value="${j.account}">${esc(j.name)}</option>`).join('')}</select>${paymentRequestField()}<button>Pay expense</button></form>`:esc(x.paymentNo||x.jeId||'')}</td></tr>`).join('')
    ||'<tr><td colspan="8" class="muted">No employee expense claims yet.</td></tr>';
  return `<h2>${ERPText.markupLabel("Employee expense claims")}</h2>${erpModuleWrite('hr')?'<button onclick="document.getElementById(\'claimUpload\').click()">'+soT('Upload receipt','رفع إيصال')+'</button><input hidden id="claimUpload" type="file" accept="image/jpeg,image/png,application/pdf" onchange="uploadExpenseDraft(this)">':''}${expenseMetrics()}${expenseSettings()}
    <details class="card" id="expenseNew"><summary>＋ ${soT('New expense','مصروف جديد')}</summary><form id="expenseEntry" onsubmit="saveHr43Expense(event);return false"><div class="grid">
      <label>${ERPText.markupLabel("Employee")}<select name="empId" required>${hr43EmployeeOptions()}</select></label><label>${ERPText.markupLabel("Date")}<input type="date" name="date" value="${today()}" required></label>
      <label>${ERPText.markupLabel("Description")}<input name="description" required maxlength="160"></label>
      <label>${ERPText.markupLabel("Category")}<select name="category">${Object.entries(ExpensePolicy.categories).map(([code,label])=>'<option value="'+esc(code)+'">['+esc(code)+'] '+soT(...label)+'</option>').join('')}</select></label>
      <label>Net amount (SAR)<input type="number" name="amount" min="0.01" step="0.01" required></label>
      <label>VAT amount (SAR)<input type="number" name="vat" min="0" step="0.01" value="0"></label>
      <label>Receipt / reference<input name="reference" maxlength="100"></label><label>Receipt<input name="receipt" type="file" accept="application/pdf,image/jpeg,image/png"></label><label>Vendor<input name="vendor" maxlength="120"></label><label>Paid by<select name="paidBy"><option value="employee">Employee</option><option value="company">Company</option></select></label><label>Company journal<select name="cash"><option value="">—</option>${bankJournals().map(j=>`<option value="${esc(j.account)}">${esc(j.name)}</option>`).join("")}</select></label></div><div class="actions"><button>Submit claim</button><button value="draft" class="ghost">Save draft</button><button type="button" class="ghost" onclick="render()">Cancel</button></div></form></details>
    <div class="card"><h3>${ERPText.markupLabel("Claims register")}</h3><div class="bar"><button class="ghost" onclick="expenseReport(\'excel\')">Excel</button><button class="ghost" onclick="expenseReport()">Preview / PDF</button></div><table class="data"><tr><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Employee")}</th><th>${ERPText.markupLabel("Description")}</th><th>${ERPText.markupLabel("Category")}</th><th class="n">Net</th><th class="n">${ERPText.markupLabel("VAT")}</th><th>${ERPText.markupLabel("Status")}</th><th>Action / Journal</th></tr>${rows}</table></div>`;
}
function vHr43GosiRef(){return vHr43Gosi();}
function hr43Install(){
  hr43Init();
  const hr=APPS.hr.items;
  const additions=[['attendance','Attendance'],['hrloans','Advances & loans'],['hrgosi','GOSI settings'],['hreos','EOS settlements'],['hrexp','Expense claims']];
  additions.forEach(x=>{if(!hr.some(y=>y[0]===x[0]))hr.push(x);});
  VIEWS.attendance=vHr43Attendance;VIEWS.hrloans=vHr43Loans;VIEWS.hrgosi=vHr43Gosi;VIEWS.hreos=vHr43Eos;VIEWS.hrexp=vHr43Expenses;
  // Add WPS preparation to each existing payroll run without changing existing payroll calculation.
  const oldPayrollView=VIEWS.payroll;
  VIEWS.payroll=function(){
    let out=oldPayrollView();
    const links=S.payrolls.slice().reverse().map(p=>`<button class="ghost" onclick="exportHr43Wps('${p.id}')">Prepare WPS CSV · ${esc(p.period)}</button>`).join(' ');
    if(links) out=out.replace('</div></div>',`<div class="card"><h3>${ERPText.markupLabel("WPS / Mudad file preparation")}</h3><p class="muted">Creates a review CSV only. It is not a certified bank or Mudad upload format and does not submit wages to Mudad. Confirm the required bank/Mudad layout before upload.</p><div class="hr43-actions">${links}</div></div></div>`);
    return out;
  };
}

hr43Install();

/* ---- Monthly salary receipts (advance slips) ---- */
function slipInit(){ S.salarySlips=Array.isArray(S.salarySlips)?S.salarySlips:[]; }
function slipLoanPlan(employeeId,month){
  const run=S.payrolls.find(p=>p.period===month);
  return run?payrollLoanSettlements(run.id,employeeId):[];
}
function slipAmounts(employee,month){
  const run=S.payrolls.find(p=>p.period===month);
  const line=run?.lines.find(l=>l.empId===employee.id);
  const cashBasis=line||payrollWages(employee,month);
  const gross=r2(empMonthly(cashBasis)+(line?.overtime||0)), net=line?.net??gross;
  const plan=slipLoanPlan(employee.id,month);
  return {gross,net,plan,ded:r2(plan.reduce((total,l)=>total+l.amount,0)),payrollId:run?.id||''};
}
function slipFor(empId,m){ return (S.salarySlips||[]).find(x=>x.empId===empId&&x.month===m&&x.status!=='void'); }
function slipAdvOf(empId){ return Number((draft.slipAdv||{})[empId])||0; }
function setSlipAdv(empId,v){ draft.slipAdv=draft.slipAdv||{}; draft.slipAdv[empId]=r2(Number(v)||0); const el=document.getElementById('slipBank_'+empId); if(el) el.textContent=(()=>{ const e=S.employees.find(x=>x.id===empId); if(!e) return ''; const net=slipAmounts(e,draft.slipMonth||today().slice(0,7)).net; return fmt(r2(net-slipAdvOf(empId))); })(); }
function vSalarySlips(){
  slipInit();
  const m=draft.slipMonth||today().slice(0,7);
  const emps=payrollEmployees(m);
  const pending=emps.filter(e=>!slipFor(e.id,m)).length;
  const rows=emps.map(e=>{
    const s=slipFor(e.id,m), {gross,ded:plan,net}=slipAmounts(e,m);
    const act=s?`${erpPreviewButton(`printSalarySlip('${s.id}',true)`)}<button class="ghost" onclick="printSalarySlip('${s.id}')">${ERPText.markupLabel("Print")}</button> <button class="ghost" onclick="voidSalarySlip('${s.id}')">Void</button>`:`<button class="ghost" onclick="generateSalarySlips('${m}',['${e.id}'])">${ERPText.markupLabel("Generate")}</button>`;
    const chk=s?'':`<input type="checkbox" aria-label="Select salary receipt for ${esc(e.name)}" ${(draft.slipSel||{})[e.id]?'checked':''} onchange="slipToggle('${e.id}',this.checked)">`;
    const advCell=s?`<td class="n">${fmt(s.advancePaid||0)}</td>`:`<td class="n"><input type="number" min="0" step="0.01" style="width:110px;text-align:right" value="${slipAdvOf(e.id)||''}" aria-label="Advance amount for ${esc(e.name)}" oninput="setSlipAdv('${e.id}',this.value)"></td>`;
    const bankCell=s?fmt(s.bankAmount!=null?s.bankAmount:s.net):`<span id="slipBank_${e.id}">${fmt(r2(net-slipAdvOf(e.id)))}</span>`;
    return `<tr><td>${chk}</td><td>${esc(e.no||'')}</td><td>${esc(e.name)}</td><td>${esc(e.identityNo||'')}</td><td class="n">${fmt(gross)}</td><td class="n">${fmt(s?s.deduction:plan)}</td>${advCell}<td class="n">${bankCell}</td><td>${s?'<span class="pill paid">Issued</span>':("<span class=\"pill open\">"+ERPText.markupLabel("Pending")+"</span>")}</td><td>${act}</td></tr>`;
  }).join('')||'<tr><td colspan="10" class="muted">No active employees.</td></tr>';
  const nSel=slipSelIds(m).length;
  return `<h2>${ERPText.markupLabel("Monthly salary receipts (advance slips)")}</h2>
    <div class="hr43-note">Each receipt shows the monthly salary less the advance repayment, the advance paid in cash before the bank transfer, and the remaining amount to transfer to the employee's bank account. The receipt shows advance settlements already posted from payroll. Enter the cash advance per employee, then generate for the employees you select, or for all.</div>
    <div class="card"><div class="pagehead"><div><label>Salary month <input type="month" aria-label="Salary receipt month" value="${m}" onchange="draft.slipMonth=this.value;render()"></label></div>
      <div class="hr43-actions"><button onclick="generateSalarySlips('${m}',slipSelIds('${m}'))" ${nSel?'':'disabled'}>Generate selected (${nSel})</button> <button class="ghost" onclick="generateSalarySlips('${m}')" ${pending?'':'disabled'}>Generate all ${pending} ${ERPText.markupLabel("pending")}</button></div></div>
      <p class="muted">Tick the employees who took an advance and press <b>Generate selected</b>, or use <b>${ERPText.markupLabel("Generate")}</b> on a single row. Employees you do not select get no receipt.</p>
      <table class="data"><tr><th><input type="checkbox" title="Select all pending" onchange="slipToggleAll('${m}',this.checked)" ${pending&&nSel===pending?'checked':''}></th><th>${ERPText.markupLabel("No.")}</th><th>${ERPText.markupLabel("Employee")}</th><th>${ERPText.markupLabel("ID / Iqama")}</th><th class="n">${ERPText.markupLabel("Original")}</th><th class="n">Advance repayment</th><th class="n">Advance paid (cash)</th><th class="n">Remaining to bank</th><th>${ERPText.markupLabel("Status")}</th><th></th></tr>${rows}</table></div>`;
}
function slipSelIds(m){ const sel=draft.slipSel||{}; return payrollEmployees(m).filter(e=>sel[e.id]&&!slipFor(e.id,m)).map(e=>e.id); }
function slipToggle(id,on){ draft.slipSel=draft.slipSel||{}; if(on) draft.slipSel[id]=true; else delete draft.slipSel[id]; render(); }
function slipToggleAll(m,on){ draft.slipSel={}; if(on) payrollEmployees(m).filter(e=>!slipFor(e.id,m)).forEach(e=>{draft.slipSel[e.id]=true;}); render(); }
function generateSalarySlips(m,ids){
  try{
    slipInit();
    payrollMonth(m);
    if(!erpModuleWrite('hr'))throw new Error('Permission denied');
    const made=[], skipped=[];
    if(Array.isArray(ids)&&!ids.length) throw new Error('Select at least one employee');
    payrollEmployees(m).filter(e=>!ids||ids.includes(e.id)).forEach(e=>{
      if(slipFor(e.id,m)) return;
      const {gross,plan,ded,net,payrollId}=slipAmounts(e,m), adv=slipAdvOf(e.id);
      if(!(gross>0)||net<0){ skipped.push(e.name+' (repayment exceeds salary)'); return; }
      if(adv<0||adv>net){ skipped.push(e.name+' (cash advance exceeds net salary)'); return; }
      const bank=r2(net-adv);
      const slip={id:uid('slip'),empId:e.id,month:m,date:today(),purpose:'Cash salary',gross,deduction:ded,net,advancePaid:adv,advanceMethod:'Cash',bankAmount:bank,deductions:plan,payrollId,usesPostedRepayments:true,status:'issued'};
      S.salarySlips.push(slip); made.push(slip);
      if(draft.slipAdv) delete draft.slipAdv[e.id]; if(draft.slipSel) delete draft.slipSel[e.id];
    });
    if(made.length) auditLog('salary receipts',m,`${made.length} receipt(s) generated for ${m}; cash advances ${fmt(r2(made.reduce((a,s)=>a+s.advancePaid,0)))}`);
    save(); render();
    toast(`${made.length} receipt(s) generated${skipped.length?` · skipped: ${skipped.join(', ')}`:''}`);
  }catch(err){ toast(err.message,true); }
}
function voidSalarySlip(id){
  try{
    const s=(S.salarySlips||[]).find(x=>x.id===id); if(!s||s.status==='void') throw new Error('Receipt not found');
    if(!confirm(ERPText.text('Void this salary receipt?')))return;
    if(!s.usesPostedRepayments)(s.deductions||[]).forEach(p=>{ const L=S.employeeLoans.find(l=>l.id===p.loanId); if(L){ L.balance=r2(L.balance+p.amount); if(L.status==='closed'&&L.balance>0) L.status='active'; } });
    s.status='void'; s.voidedOn=today();
    auditLog('salary receipt void',s.id,`Voided ${s.month} receipt`);
    save(); render(); toast('Salary receipt voided');
  }catch(err){ toast(err.message,true); }
}
function printSalarySlip(id,preview=false){
  const s=(S.salarySlips||[]).find(x=>x.id===id); if(!s){ toast('Receipt not found',true); return; }
  return dpOpen(salarySlipHtml(s),preview);
}
function salarySlipHtml(s){
  const e=S.employees.find(x=>x.id===s.empId)||{};
  const [yy,mm]=String(s.month).split('-');
  const monthName=new Date(Number(yy),Number(mm)-1,1).toLocaleString('en-GB',{month:'long',year:'numeric'});
  const monthAr=new Date(Number(yy),Number(mm)-1,1).toLocaleString('ar-SA-u-ca-gregory-nu-latn',{month:'long',year:'numeric'});
  const adv=Number(s.advancePaid)||0, bank=s.bankAmount!=null?s.bankAmount:r2(s.net-adv);
  const recNo=`SR-${yy}${mm}-${esc(e.no||String(s.id).slice(-4))}`;
  const isExp=e.identityType==='iqama';
  const B=(en,ar)=>`<span class="en">${en}</span><span class="ar" dir="rtl">${ar}</span>`;
  const R=(en,ar)=>`<div class="row2"><span>${en}</span><span class="ar2" dir="rtl">${ar}</span></div>`;
  const loanRows=(s.deductions||[]).map(p=>{ const L=S.employeeLoans.find(l=>l.id===p.loanId)||{};
    return `<tr><td>${esc(L.kind||'Advance')}${L.reference?' · '+esc(L.reference):''}</td><td class="r">${fmt(L.amount||0)}</td><td class="r">${fmt(p.amount)}</td><td class="r">${fmt(L.balance||0)}</td></tr>`; }).join('');
  return sumouSheet(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Salary receipt ${recNo} ${esc(e.name||'')}</title><style>
  @page{size:A4 portrait;margin:12mm 12mm 16mm;@bottom-center{content:"This is a system generated salary receipt. | إيصال راتب صادر من النظام.";font-size:8.5px;color:#657383;font-family:Calibri,Arial,sans-serif}}
  *{box-sizing:border-box} body{font-family:Calibri,Carlito,Arial,sans-serif;color:#263442;font-size:12px;margin:0;padding:0 6px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .bar{display:flex;justify-content:space-between;align-items:center;margin:8px 0;padding:8px 10px;background:#f2f5f8;border-radius:6px;font-size:12px;color:#5b6876}
  .bar button{padding:6px 14px;background:#173B63;color:#fff;border:0;border-radius:4px;cursor:pointer}
  .lh{width:100%;display:block} .rule{height:3px;background:#173B63;margin-top:6px}
  .head{display:flex;justify-content:space-between;align-items:flex-end;margin-top:12px}
  .ptitle{font-size:26px;font-weight:bold;color:#173B63;letter-spacing:.4px;line-height:1}
  .ptitle-ar{font-size:15px;color:#173B63;margin-top:3px}
  .chip{display:inline-block;background:#EAF4EA;color:#2E6B33;border:1px solid #B9D8BC;border-radius:12px;padding:2px 10px;font-size:10.5px;font-weight:bold;letter-spacing:.3px;margin-top:6px}
  table{border-collapse:collapse;width:100%}
  table.meta{width:300px} table.meta td{border:1px solid #DCE5EE;padding:4px 7px;font-size:11px}
  td.lab,th.lab{background:#EEF2F6;color:#173B63;font-weight:bold;font-size:10.5px;letter-spacing:.3px;text-align:left}
  .row2{display:flex;justify-content:space-between;gap:12px;align-items:baseline} .ar2{font-size:11.5px;color:#4B6684} tr.bank .ar2{color:#C9D7E6;font-size:13px} th .ar2{font-size:10.5px}
  .en{display:block} .ar{display:block;font-weight:normal;font-size:10px;color:#4B6684}
  .sec{display:flex;justify-content:space-between;background:#173B63;color:#fff;font-weight:bold;font-size:11.5px;letter-spacing:.4px;padding:5px 10px;margin-top:16px}
  table.emp td{border:1px solid #DCE5EE;padding:6px 8px;font-size:11.5px;vertical-align:middle} table.emp td.lab{width:19%} table.emp td.v{width:31%}
  table.calc th{background:#DCE5EE;color:#173B63;font-size:11px;padding:6px 8px;text-align:left;border:1px solid #DCE5EE}
  table.calc td{border:1px solid #DCE5EE;padding:7px 8px;font-size:12px;vertical-align:middle}
  table.calc td.r,table.loans td.r,table.loans th.r{text-align:right;white-space:nowrap}
  table.calc tr.minus td.r{color:#A23B2A} table.calc tr.sub td{background:#F4F7FB;font-weight:bold;color:#173B63}
  table.calc tr.bank td{background:#173B63;color:#fff;font-weight:bold;font-size:14px;border-color:#173B63} table.calc tr.bank .ar{color:#C9D7E6}
  table.loans th{background:#EEF2F6;color:#173B63;font-size:10.5px;padding:5px 8px;border:1px solid #DCE5EE;text-align:left} table.loans td{border:1px solid #DCE5EE;padding:5px 8px;font-size:11px}
  .words{border:1px solid #DCE5EE;border-top:0;background:#F8FAFC;padding:6px 9px;font-size:10.5px;line-height:1.55;color:#173B63}
  .ack{border:1px solid #DCE5EE;padding:8px 10px;margin-top:14px;font-size:10.5px;line-height:1.5;display:flex;gap:16px} .ack div{flex:1}
  .sigs{display:flex;gap:12px;margin-top:16px;break-inside:avoid}
  .sigs .sb{flex:1;border:1px solid #DCE5EE;padding:7px 9px;min-height:110px;display:flex;flex-direction:column;font-size:10.5px;color:#173B63}
  .sigs .t{font-weight:bold} .sigs .ln{margin-top:auto;border-bottom:1px solid #173B63;height:40px}
  .sigs .nm{font-size:10px;color:#4B6684;margin-top:3px;min-height:13px}
  .sigs .stp{margin-top:auto;height:70px;border:1px dashed #9AAABF;color:#8A97A8;font-size:9px;display:flex;align-items:center;justify-content:center;text-align:center}
  @media print{.noprint{display:none!important}}</style></head><body>
  <div class="noprint bar"><span>Salary receipt ${recNo}</span><button onclick="window.print()">${ERPText.markupLabel("Print / Save as PDF")}</button></div>
  <img class="lh" src="${LETTERHEAD}" alt="${ERPText.markupLabel("Company letterhead")}"><div class="rule"></div>
  <div class="head">
    <div><div class="ptitle">SALARY RECEIPT</div><div class="ptitle-ar" dir="rtl">إيصال استلام راتب</div><div class="chip">${esc(monthName)} · <span dir="rtl">${esc(monthAr)}</span></div></div>
    <table class="meta"><tr><td class="lab">${B('RECEIPT NO.','رقم الإيصال')}</td><td><b>${recNo}</b></td></tr>
      <tr><td class="lab">${B('DATE','التاريخ')}</td><td>${qtDMY(s.date)}</td></tr>
      </table>
  </div>
  <div class="sec"><span>EMPLOYEE DETAILS</span><span dir="rtl">بيانات الموظف</span></div>
  <table class="emp">
    <tr><td class="lab">${B('Employee name','اسم الموظف')}</td><td class="v"><b>${esc(e.name||'')}</b>${e.nameAr?`<div dir="rtl">${esc(e.nameAr)}</div>`:''}</td><td class="lab">${B('Employee code','رقم الموظف')}</td><td class="v">${esc(e.no||'')}</td></tr>
    <tr><td class="lab">${B(isExp?'Iqama number':'National ID','رقم الهوية / الإقامة')}</td><td class="v">${esc(e.identityNo||'')}</td><td class="lab">${B('Nationality','الجنسية')}</td><td class="v">${esc(e.nationality||'')}</td></tr>
    <tr><td class="lab">${B('Designation','المسمى الوظيفي')}</td><td class="v">${esc(e.jobTitle||'')}</td><td class="lab">${B('Department','القسم')}</td><td class="v">${esc(e.department||'')}</td></tr>
    <tr><td class="lab">${B('Bank IBAN','رقم الآيبان')}</td><td class="v" colspan="3">${esc(e.iban||'—')}</td></tr>
  </table>
  <div class="sec"><span>PAYMENT SUMMARY</span><span dir="rtl">ملخص الدفع</span></div>
  <table class="calc">
    <tr><th>${R('Description','البيان')}</th><th style="text-align:right;width:28%">${B('Amount (SAR)','المبلغ (ريال)')}</th></tr>
    <tr><td>${R('Monthly salary (original amount)','الراتب الشهري (المبلغ الأصلي)')}</td><td class="r">${fmt(s.gross)}</td></tr>
    <tr class="minus"><td>${R('Less: advance / loan repayment','يخصم: سداد السلفة / القرض')}</td><td class="r">(${fmt(s.deduction)})</td></tr>
    <tr class="sub"><td>${R('Net salary due for the month','صافي الراتب المستحق للشهر')}</td><td class="r">${fmt(s.net)}</td></tr>
    <tr class="minus"><td>${R('Less: advance paid in cash','يخصم: السلفة المدفوعة نقداً')}</td><td class="r">(${fmt(adv)})</td></tr>
    <tr class="bank"><td>${R('REMAINING TO PAY IN BANK','المتبقي للتحويل البنكي')}</td><td class="r">${fmt(bank)}</td></tr>
  </table>
  <div class="words"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:4px 14px;flex-wrap:wrap"><span><b>Bank transfer in words:</b> ${esc(amountWordsEN(bank))}</span><span dir="rtl"><b>المبلغ بالكلمات:</b> ${esc(amountWordsAR(bank))}</span></div>${adv>0?`<div style="margin-top:3px"><b>Cash advance in words:</b> ${esc(amountWordsEN(adv))}</div>`:''}</div>
  ${loanRows?`<div class="sec"><span>ADVANCE / LOAN STATUS</span><span dir="rtl">حالة السلف والقروض</span></div>
  <table class="loans"><tr><th>${B('Advance / loan','السلفة / القرض')}</th><th class="r">${B('Original','الأصل')}</th><th class="r">${B('Deducted this month','المخصوم هذا الشهر')}</th><th class="r">${B('Balance remaining','الرصيد المتبقي')}</th></tr>${loanRows}</table>`:''}
  <div class="ack"><div><b>Employee acknowledgment</b><br>I acknowledge receipt of the cash advance stated above, and that the remaining amount will be transferred to my bank account for the stated salary month.</div>
    <div dir="rtl"><b>إقرار الموظف</b><br>أقرّ باستلام السلفة النقدية الموضحة أعلاه، وأن المبلغ المتبقي سيُحوّل إلى حسابي البنكي عن شهر الراتب المحدد.</div></div>
  <div class="sigs">
    <div class="sb"><div class="t">${B('Prepared by','أعده')}</div><div class="ln"></div><div class="nm">${ERPText.markupLabel("Name &amp; signature")}</div></div>
    <div class="sb"><div class="t">${B('Approved by','اعتمده')}</div><div class="ln"></div><div class="nm">${ERPText.markupLabel("Name &amp; signature")}</div></div>
    <div class="sb"><div class="t">${B('Employee signature','توقيع الموظف')}</div><div class="ln"></div><div class="nm">${esc(e.name||'')}</div></div>
    <div class="sb"><div class="t">${B('Company stamp','ختم الشركة')}</div><div class="stp">${ERPText.markupLabel("Stamp")}</div></div>
  </div>
  </body></html>`);
}
function salarySlipsInstall(){
  slipInit();
  const hr=APPS.hr.items;
  if(!hr.some(x=>x[0]==='salaryslips')) hr.push(['salaryslips','Salary receipts (advance slips)']);
  VIEWS.salaryslips=vSalarySlips;
}
salarySlipsInstall();

function backfillLegacyPaymentRegister(){
  S.payments=S.payments||[]; let added=0;
  const locateJe=(kind,doc,h)=>{
    const direct=h.jeId||h.paymentNo;
    if(direct){const hit=S.journal.find(j=>j.id===direct);if(hit)return hit;}
    const source=kind==='in'?'RCPT':'PAY', amount=r2(Number(h.amount)||0);
    const candidates=S.journal.filter(j=>j.source===source&&j.date===h.date&&
      String(j.memo||'').includes(String(doc.no||''))&&
      Math.abs(j.lines.reduce((n,l)=>n+(kind==='in'?l.debit:l.credit),0)-amount)<0.005);
    return candidates.length===1?candidates[0]:null;
  };
  const add=(kind,doc,h)=>{
    if(h.advanceApplication) return;
    const je=locateJe(kind,doc,h); if(!je) return;
    const applied=r2(Number(h.applied??h.amount)||0);
    const allocKind=kind==='in'&&h.kind==='ret'?'ret':'';
    const existing=S.payments.find(x=>x.jeId===je.id);
    // One receipt or payment can cover several documents: add this document to the register row that already exists.
    if(existing){
      if(applied>0&&!(existing.allocations||[]).some(a=>a.docId===doc.id)&&(existing.allocationKind||'')===allocKind){
        existing.allocations=[...(existing.allocations||[]),{docId:doc.id,docNo:doc.no,amount:applied,...(allocKind?{allocationKind:'ret'}:{})}];
        existing.advance=r2(Math.max(0,(Number(existing.amount)||0)-existing.allocations.reduce((n,a)=>n+(Number(a.amount)||0),0)));
        h.paymentNo=je.id;h.jeId=je.id;added++;
      }
      return;
    }
    const jr=(S.journals||[]).find(x=>x.code===je.journal);
    const amount=r2(Number(h.amount)||0);
    const rec={id:je.id,no:je.id,kind,date:h.date,partnerId:kind==='in'?doc.customerId:doc.supplierId,
      amount,account:h.account||((jr||{}).account)||'',journal:je.journal,memo:'',jeId:je.id,
      allocations:applied>0?[{docId:doc.id,docNo:doc.no,amount:applied,...(kind==='in'&&h.kind==='ret'?{allocationKind:'ret'}:{})}]:[],
      advance:r2(Number(h.advance)||Math.max(0,amount-applied)),
      ...(kind==='in'&&h.kind==='ret'?{allocationKind:'ret'}:{})};
    S.payments.push(rec); h.paymentNo=je.id;h.jeId=je.id;added++;
  };
  (S.invoices||[]).forEach(doc=>(doc.payments||[]).forEach(h=>add('in',doc,h)));
  (S.bills||[]).forEach(doc=>(doc.payments||[]).forEach(h=>add('out',doc,h)));
  if(added) auditLog('payment register migration','legacy',`${added} directly recorded invoice/bill payments linked to the central payment register`);
  return added;
}
