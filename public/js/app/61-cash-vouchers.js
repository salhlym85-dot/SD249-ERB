/* Payments & Receipts vouchers (owner, 29 Dec 2026): money paid or received without a customer invoice or supplier
   bill, and employee advances. Customer receipts and supplier payments stay on their own screens, unchanged.
   One ledger: each voucher is one balanced entry made by post(), and the voucher details live on that entry
   (entry.voucher), so the voucher number is the journal number. A posted voucher is reversed, never removed. */
const cvT=(en,ar)=>ERPText.language==='ar'?ar:en;
const CV_KINDS={
  expense:['Payment without bill','دفعة بدون فاتورة','PAY'],
  receipt:['General receipt','قبض عام','RCPT'],
  allowance:['Employee allowance','بدل موظف','PAY'],
  advance:['Employee advance payment','صرف سلفة موظف','PAY'],
  refund:['Advance refunded','رد سلفة','RCPT'],
  settle:['Advance settled by expenses','تسوية سلفة بمصروفات','JE']};
const CV_ALLOWANCES={Housing:'payroll',Transport:'payroll',Food:'voucher',Mobile:'voucher',Site:'voucher',Other:'voucher'};
const cvRoute=a=>S.settings?.allowanceRoutes?.[a]||CV_ALLOWANCES[a];
const cvMoneyOut=k=>k==='expense'||k==='allowance'||k==='advance';
const cvEntries=()=>(S.journal||[]).filter(j=>j.voucher);
const cvLive=()=>cvEntries().filter(j=>!j.reversedBy);
const cvLoan=id=>(S.employeeLoans||[]).find(l=>l.id===id);
const cvLoanEntries=id=>cvEntries().filter(j=>j.voucher.loanId===id);
const cvPaid=id=>r2(cvLive().filter(j=>j.voucher.kind==='advance'&&j.voucher.loanId===id).reduce((n,j)=>n+j.voucher.amount,0));
// The advance account this employee's money sits in: the one the voucher or the payroll settlement used.
const cvAdvanceAccount=loan=>loan.repaymentAccount||cvLive().find(j=>j.voucher.kind==='advance'&&j.voucher.loanId===loan.id)?.voucher.debit||'';
const cvReceivable=(account,empId)=>r2((S.journal||[]).flatMap(j=>j.lines||[]).filter(l=>l.account===account&&l.partner===empId).reduce((n,l)=>n+(l.debit||0)-(l.credit||0),0));
const cvCashJournal=account=>bankJournals().find(j=>j.account===String(account));
function cvAvailable(account,date){
  const at=r2((S.journal||[]).filter(j=>j.date<=date).flatMap(j=>j.lines||[]).filter(l=>l.account===account).reduce((n,l)=>n+(l.debit||0)-(l.credit||0),0));
  return Math.min(at,balOf(sums(),account));
}
/* Accounts that have their own screen are not offered: cash and bank (transfers), receivables, payables and VAT
   (invoices, bills, payroll), and fixed asset cost (the asset register, which also posts the payment). */
function cvAccounts(kind){
  const money=new Set([...bankJournals().map(j=>j.account),...(S.settings?.extraCashAccounts||[])]);
  const control=new Set(['1200','1210','1220','1221','1300','1439','1500','1600','1601','1602','1603','1800','2000','2010','2100','2300','2310','2413','2600']);
  const all=S.coa.filter(a=>a.active!==false&&!money.has(a.code));
  if(kind==='advance')return all.filter(a=>a.type==='asset'&&!control.has(a.code)&&!/receivable.*(trade|account)|(trade|accounts) receivable|vat/i.test(a.name));
  const types=kind==='receipt'?['revenue','liability','equity','asset']:kind==='expense'?['expense','liability','equity','asset']:['expense'];
  return all.filter(a=>types.includes(a.type)&&!control.has(a.code)&&!/\bvat\b|(trade|accounts) receivable|retention receivable|trade payable|^payables$|(salaries|gosi) payable/i.test(a.name));
}
function cvDefaultAccount(kind){
  const list=cvAccounts(kind),saved=S.settings?.voucherMap?.[kind];
  if(list.some(a=>a.code===saved))return saved;
  const by={advance:/(employee|staff).*(advance|loan)|(advance|loan).*(employee|staff)/i,allowance:/allowance/i}[kind];
  return (by&&list.find(a=>by.test(a.name))?.code)||'';
}
function cvPost(d){
  const kind=d.kind,def=CV_KINDS[kind]; if(!def)throw new Error('Choose a voucher type');
  const source=def[2],date=d.date,amount=r2(Number(d.amount)),reason=String(d.reason||'').trim(),ref=String(d.ref||'').trim();
  const advanceKind=kind==='advance'||kind==='refund'||kind==='settle';
  if(!erpCanPost(source))throw new Error('Posting permission is required');
  if((kind==='refund'||kind==='settle')&&!erpModuleWrite('hr'))throw new Error('HR access is required to change an employee advance');
  if(!validDate(date))throw new Error('Enter the voucher date');
  if(date>today())throw new Error('A voucher records money already moved, so the date cannot be in the future');
  if(!(amount>0)||Math.abs(Number(d.amount)-amount)>0.000001)throw new Error('Enter an amount above zero with at most two decimals');
  const cash=kind==='settle'?null:cvCashJournal(d.cash);
  if(kind!=='settle'&&!cash)throw new Error('Choose the cash or bank account');
  let loan=null,emp=null,counter=String(d.counter||''),party=String(d.party||'').trim(),month='';
  if(advanceKind){
    loan=cvLoan(d.loanId); if(!loan)throw new Error('Choose the employee advance');
    if(date<loan.date)throw new Error('The date cannot be before the advance date');
    emp=S.employees.find(e=>e.id===loan.empId);
  }
  if(kind==='allowance'){
    emp=S.employees.find(e=>e.id===d.empId); if(!emp)throw new Error('Choose the employee');
    if(!Object.hasOwn(CV_ALLOWANCES,d.allowance))throw new Error('Choose the allowance');
    if(cvRoute(d.allowance)==='payroll')throw new Error(`${d.allowance} allowance is paid through payroll, not by voucher`);
    month=String(d.month||''); if(!/^\d{4}-\d{2}$/.test(month))throw new Error('Choose the month the allowance is for');
    if(cvLive().some(j=>j.voucher.kind==='allowance'&&j.voucher.empId===emp.id&&j.voucher.allowance===d.allowance&&j.voucher.month===month))
      throw new Error(`${d.allowance} allowance for ${month} was already paid to this employee`);
    const inPayroll=(S.payrolls||[]).filter(x=>x.period===month).flatMap(x=>x.lines||[]).find(l=>l.empId===emp.id&&Number(l.other)>0);
    if(inPayroll&&!d.confirmPayroll)throw new Error(`Payroll for ${month} already pays ${fmt(inPayroll.other)} of other allowances to this employee. Tick "Not included in payroll" only if this is a different payment.`);
  }
  if(emp)party=emp.name;
  if(!party)throw new Error(kind==='receipt'?'Enter who the money came from':'Enter who was paid');
  if((kind==='expense'||kind==='receipt'||kind==='settle')&&!reason)throw new Error('Enter the reason');
  if(kind==='advance'){
    const paid=cvPaid(loan.id);
    if(loan.status!=='active')throw new Error('This advance is closed');
    if(amount>r2(loan.amount-paid))throw new Error(`Only ${fmt(r2(loan.amount-paid))} of this advance is unpaid`);
    if((loan.repayments||[]).length&&!paid)throw new Error('This advance was already posted: payroll has settled part of it');
    if(!paid&&!d.noPrior)throw new Error('Confirm that no journal entry exists yet for this advance, so it is not posted twice');
  }
  if(kind==='refund'||kind==='settle'){
    const account=cvAdvanceAccount(loan);
    const held=account?cvReceivable(account,loan.empId):0;
    if(amount>Math.min(loan.balance,held))throw new Error(`Outstanding on this advance is ${fmt(Math.max(0,Math.min(loan.balance,held)))}. Post the advance payment first.`);
    if(kind==='refund')counter=account;
  }
  if(kind!=='refund'&&!cvAccounts(kind==='settle'?'expense':kind).some(a=>a.code===counter))throw new Error('Choose an account from the list');
  if(cash&&cash.type==='bank'&&!ref)throw new Error('Enter the bank transaction reference');
  if(ref&&cash&&cvLive().some(j=>j.voucher.cash===cash.account&&j.voucher.ref.toLowerCase()===ref.toLowerCase()))throw new Error('This bank reference is already used on another voucher');
  if(cvLive().some(j=>{const v=j.voucher;return v.kind===kind&&j.date===date&&v.amount===amount&&v.cash===(cash?cash.account:'')&&v.party===party&&v.counter===counter&&v.ref===ref&&(v.loanId||'')===(loan?.id||'')&&(v.month||'')===month;}))
    throw new Error('This voucher was already posted');
  if(cash&&cvMoneyOut(kind)&&amount>cvAvailable(cash.account,date)){
    if(cash.type==='cash')throw new Error(`Not enough cash in ${cash.name}: available ${fmt(cvAvailable(cash.account,date))}`);
    if(!d.confirmShort)throw new Error(`The bank balance of ${cash.name} is ${fmt(cvAvailable(cash.account,date))}. Tick "Pay even if the bank balance is short" to continue.`);
  }
  const partner=advanceKind?loan.empId:'';
  const debit=kind==='receipt'||kind==='refund'?cash.account:counter;
  const credit=kind==='receipt'||kind==='refund'?counter:kind==='settle'?cvAdvanceAccount(loan):cash.account;
  const lines=[{account:debit,debit:amount,partner:kind==='advance'?partner:'',desc:reason},
    {account:credit,credit:amount,partner:kind==='refund'||kind==='settle'?partner:'',desc:reason}];
  const memo=`${def[0]} · ${party}${d.allowance&&kind==='allowance'?` · ${d.allowance} ${month}`:''}${reason?` · ${reason}`:''}`;
  const entry=post(date,memo,lines,source,cash?cash.code:'MISC');
  entry.voucher={kind,amount,cash:cash?cash.account:'',counter,debit,credit,party,reason,ref,
    ...(emp?{empId:emp.id}:{}),...(loan?{loanId:loan.id}:{}),...(month?{month,allowance:d.allowance}:{}),
    ...(cvMoneyOut(kind)&&d.requestNo?{requestNo:String(d.requestNo).trim().toUpperCase()}:{}),
    by:window.ERPCloud?.active?ERPCloud.state.user?.username||'':''};
  if(kind==='refund'||kind==='settle'){loan.balance=r2(loan.balance-amount); if(!loan.balance)loan.status='closed';}
  auditLog('voucher',entry.id,memo+' · '+fmt(amount));
  return entry;
}
function cvReverse(id,why){
  const j=(S.journal||[]).find(x=>x.id===id),v=j?.voucher;
  if(!v)throw new Error('Voucher not found');
  if(j.reversedBy)throw new Error(`Already reversed by ${j.reversedBy}`);
  if(!String(why||'').trim())throw new Error('Enter why the voucher is reversed');
  if(!erpCanPost(CV_KINDS[v.kind][2])||window.ERPCloud?.active&&!ERPAccess.canAction(ERPCloud.state.user,'accounting','cancel'))throw new Error('Cancellation permission is required');
  const loan=v.loanId?cvLoan(v.loanId):null;
  if(v.loanId&&!loan)throw new Error('The advance for this voucher no longer exists');
  if(v.kind==='advance'&&cvReceivable(v.debit,v.empId)<v.amount)throw new Error('Part of this advance was already settled or refunded. Reverse those first.');
  if(!cvMoneyOut(v.kind)&&v.cash&&cvCashJournal(v.cash)?.type==='cash'&&v.amount>cvAvailable(v.cash,today()))throw new Error('Not enough cash to return this receipt');
  const rv=post(today(),`Reversal of ${id} · ${String(why).trim()}`,j.lines.map(l=>({account:l.account,debit:l.credit,credit:l.debit,partner:l.partner})),'REV','',docJournalId(today(),id,'REV'));
  j.reversedBy=rv.id; rv.reversalOf=id; rv.voucherReversal=id;
  if(v.kind==='refund'||v.kind==='settle'){loan.balance=r2(loan.balance+v.amount); loan.status='active';}
  auditLog('voucher reversal',id,`${rv.id} · ${String(why).trim()}`);
  return rv;
}
function cvPrint(id){
  const j=S.journal.find(x=>x.id===id),v=j?.voucher; if(!v)return;
  const inMoney=v.kind==='receipt'||v.kind==='refund';
  const title=inMoney?'RECEIPT VOUCHER | سند قبض':v.kind==='settle'?'SETTLEMENT VOUCHER | سند تسوية':'PAYMENT VOUCHER | سند صرف';
  dxOpen(j.id,`<h1>${title}</h1>
  ${dxKV([[{k:'Voucher no. | رقم السند'},{v:`<b>${esc(j.id)}</b>`},{k:'Date | التاريخ'},{v:j.date}],
    [{k:inMoney?'Received from | استلمنا من':v.kind==='settle'?'Employee | الموظف':'Paid to | صرف إلى'},{v:esc(v.party)},{k:'Account | الحساب'},{v:v.cash?esc(bankJournalName(v.cash)):'—'}],
    [{k:'Type | النوع'},{v:esc(CV_KINDS[v.kind][0]+' | '+CV_KINDS[v.kind][1])},{k:'Reference | المرجع'},{v:esc(v.ref||'—')}],
    [{k:'Reason | البيان'},{v:esc(v.reason||'—'),span:3}],
    [{k:'Journal entry | قيد اليومية'},{v:esc(j.id)},{k:'Status | الحالة'},{v:j.reversedBy?'Reversed | معكوس '+esc(j.reversedBy):'Posted | مرحّل'}],
    ...(v.requestNo?[[{k:'Payment request | طلب الدفع'},{v:esc(v.requestNo),span:3}]]:[])])}
  <div class="amt"><span>Amount | المبلغ</span><b>${SR}${fmt(v.amount)}</b></div>
  <div class="words"><b>In words | المبلغ كتابة:</b><br>${dxWords(v.amount)}</div>
  ${dxSig(['Prepared by | أعدّه','Accountant | المحاسب','Approved by | الاعتماد',inMoney?'Payer signature | توقيع الدافع':'Receiver signature | توقيع المستلم'])}`);
}

/* ---- Screen, inside Accounting → Transactions → Payments & Receipts ---- */
ui.cv=ui.cv||{form:'',loanId:''};
function cvNew(kind,loanId=''){ui.cv={form:kind,loanId};render();document.getElementById('cvForm')?.scrollIntoView({block:'center'});}
function cvSubmit(e){
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.target));
  try{
    const entry=atomicRun(()=>{const x=cvPost(f);
      // Remember the account chosen for this type, so it is preselected next time (only for users who keep settings).
      if(f.counter&&erpModuleWrite('settings')){S.settings.voucherMap={...(S.settings.voucherMap||{}),[f.kind]:f.counter};}
      return x;});
    ui.cv={form:'',loanId:''};save();render();toast(cvT('Voucher posted','تم ترحيل السند')+' · '+(entry?.id||''));
  }catch(err){toast(err.message,true);}
  return false;
}
function cvReverseAsk(id){
  const why=prompt(cvT('Why is this voucher reversed?','ما سبب عكس السند؟'));
  if(why==null)return;
  try{atomicRun(()=>{cvReverse(id,why);});save();render();toast(cvT('Voucher reversed','تم عكس السند'));}catch(err){toast(err.message,true);}
}
function cvOpenEntry(id){go('je','accounting');avOpen('je',id);}
const cvOptions=(list,sel)=>`<option value="">${cvT('Choose…','اختر…')}</option>`+list.map(a=>`<option value="${esc(a.code)}" ${a.code===sel?'selected':''}>${esc(a.code)} · ${esc(a.name)}</option>`).join('');
function cvForm(){
  const kind=ui.cv.form; if(!CV_KINDS[kind])return '';
  const loan=ui.cv.loanId?cvLoan(ui.cv.loanId):null,advanceKind=['advance','refund','settle'].includes(kind);
  if(advanceKind&&!loan)return '';
  const counterKind=kind==='settle'?'expense':kind;
  const unpaid=loan?r2(loan.amount-cvPaid(loan.id)):0;
  const amount=kind==='advance'?unpaid:'';
  const field=(label,input)=>`<label>${label}${input}</label>`;
  return `<form id="cvForm" onsubmit="return cvSubmit(event)"><h3>${esc(cvT(...CV_KINDS[kind]))}${loan?` · ${esc(empName(loan.empId))}`:''}</h3>
   <input type="hidden" name="kind" value="${kind}">${loan?`<input type="hidden" name="loanId" value="${esc(loan.id)}">`:''}<div class="grid">
   ${field(cvT('Date','التاريخ'),`<input type="date" name="date" value="${today()}" max="${today()}" required>`)}
   ${kind==='expense'||kind==='receipt'?field(kind==='receipt'?cvT('Received from','استلمنا من'):cvT('Paid to','صرف إلى'),'<input name="party" maxlength="120" required>'):''}
   ${kind==='allowance'?field(cvT('Employee','الموظف'),`<select name="empId" required><option value="">${cvT('Choose…','اختر…')}</option>${S.employees.filter(e=>e.status!=='inactive').map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select>`)
     +field(cvT('Allowance','البدل'),`<select name="allowance">${Object.keys(CV_ALLOWANCES).filter(a=>cvRoute(a)==='voucher').map(a=>`<option>${a}</option>`).join('')}</select>`)
     +field(cvT('For month','عن شهر'),`<input type="month" name="month" value="${today().slice(0,7)}" required>`):''}
   ${kind!=='settle'?field(cvT('Cash / bank','الصندوق / البنك'),`<select name="cash" required><option value="">${cvT('Choose…','اختر…')}</option>${bankJournals().map(j=>`<option value="${esc(j.account)}">${esc(j.name)}</option>`).join('')}</select>`):''}
   ${kind!=='refund'?field(kind==='advance'?cvT('Advance account','حساب السلف'):kind==='receipt'?cvT('Income / liability account','حساب الإيراد / الالتزام'):cvT('Expense account','حساب المصروف'),`<select name="counter" required>${cvOptions(cvAccounts(counterKind),cvDefaultAccount(counterKind))}</select>`):''}
   ${field(cvT('Amount (SAR)','المبلغ'),`<input type="number" name="amount" step="0.01" min="0.01" value="${amount}" required>`)}
   ${kind!=='settle'?field(cvT('Bank reference','مرجع البنك'),'<input name="ref" maxlength="80">'):''}
   ${cvMoneyOut(kind)&&window.ERPCloud?.active?paymentRequestField():''}
   ${field(cvT('Reason','السبب'),`<input name="reason" maxlength="200" ${['expense','receipt','settle'].includes(kind)?'required':''}>`)}</div>
   ${kind==='advance'&&!cvPaid(loan.id)?`<label class="chk"><input type="checkbox" name="noPrior" value="1" required> ${cvT('No journal entry exists yet for this advance','لا يوجد قيد سابق لهذه السلفة')}</label>`:''}
   ${cvMoneyOut(kind)?`<label class="chk"><input type="checkbox" name="confirmShort" value="1"> ${cvT('Pay even if the bank balance is short (bank only)','الدفع حتى لو رصيد البنك لا يكفي (للبنك فقط)')}</label>`:''}
   ${kind==='allowance'?`<label class="chk"><input type="checkbox" name="confirmPayroll" value="1"> ${cvT('Not included in payroll (only if payroll has other allowances for this month)','غير مشمول في مسير الرواتب')}</label>`:''}
   ${kind==='allowance'?`<p class="muted">${cvT('Housing and Transport are paid through payroll, so they are not listed here.','بدل السكن والنقل يصرفان ضمن الرواتب.')}</p>`:''}
   ${kind==='expense'||kind==='settle'?`<p class="muted">${cvT('No VAT is claimed here. If you have a tax invoice, record it as a supplier invoice or employee expense.','لا تسترد ضريبة هنا. إذا لديك فاتورة ضريبية سجلها كفاتورة مورد أو مصروف موظف.')}</p>`:''}
   <div class="actions"><button type="submit">${cvT('Post voucher','ترحيل السند')}</button><button type="button" class="ghost" onclick="cvNew('')">${cvT('Cancel','إلغاء')}</button></div></form>`;
}
function cvAdvanceRows(){
  return (S.employeeLoans||[]).filter(l=>l.status==='active').map(l=>{
    const paid=cvPaid(l.id),account=cvAdvanceAccount(l),held=account?Math.max(0,cvReceivable(account,l.empId)):0;
    const btn=(k,en,ar)=>`<button type="button" class="ghost" data-cv-loan="${k}" onclick="cvNew('${k}','${esc(l.id)}')">${cvT(en,ar)}</button>`;
    return `<tr><td>${l.date}</td><td>${esc(empName(l.empId))}</td><td class="n">${fmt(l.amount)}</td><td class="n">${fmt(paid)}</td><td class="n">${fmt(l.balance)}</td><td class="inline">${paid<l.amount&&!(l.repayments||[]).length?btn('advance','Pay','صرف'):''}${held>0?btn('refund','Refund','رد')+btn('settle','Settle by expenses','تسوية بمصروفات'):''}</td></tr>`;
  }).join('');
}
function cvSaveRoutes(e){
  e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{atomicRun(()=>{if(!erpModuleWrite('settings'))throw new Error('Settings access is required');
    S.settings.allowanceRoutes=Object.fromEntries(Object.keys(CV_ALLOWANCES).map(a=>[a,f[a]==='voucher'?'voucher':'payroll']));
    auditLog('settings','allowances',Object.entries(S.settings.allowanceRoutes).map(x=>x.join(': ')).join(', '));});
    save();render();toast(cvT('Saved','تم الحفظ'));}catch(err){toast(err.message,true);}
  return false;
}
function cvRouteSettings(){
  if(!erpModuleWrite('settings'))return '';
  return `<details><summary>${cvT('How each allowance is paid','طريقة صرف كل بدل')}</summary><form onsubmit="return cvSaveRoutes(event)"><div class="grid">${Object.keys(CV_ALLOWANCES).map(a=>`<label>${a}<select name="${a}">${[['payroll',cvT('Through payroll','ضمن الرواتب')],['voucher',cvT('By voucher','بسند')]].map(([v,l])=>`<option value="${v}" ${cvRoute(a)===v?'selected':''}>${l}</option>`).join('')}</select></label>`).join('')}</div><div class="actions"><button type="submit">${cvT('Save','حفظ')}</button></div></form></details>`;
}
function cvSection(){
  if(!erpModuleWrite('accounting'))return '';
  const rows=cvEntries().slice().sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:(a.id<b.id?1:-1)).map(j=>{const v=j.voucher;
    return `<tr data-record-id="${esc(j.id)}"><td><button type="button" class="ghost" onclick="cvOpenEntry('${esc(j.id)}')" title="${cvT('Open journal entry','فتح القيد')}">${esc(j.id)}</button></td><td>${j.date}</td><td>${esc(cvT(...CV_KINDS[v.kind]))}</td><td>${esc(v.party)}</td><td>${v.cash?esc(bankJournalName(v.cash)):'—'}</td><td class="n">${fmt(v.amount)}</td><td>${j.reversedBy?`<span class="pill">${cvT('Reversed','معكوس')}</span>`:`<span class="pill paid">${cvT('Posted','مرحّل')}</span>`}</td>
     <td class="inline"><button type="button" class="ghost" onclick="cvPrint('${esc(j.id)}')">${cvT('Print','طباعة')}</button>${j.reversedBy?'':`<button type="button" class="ghost" onclick="cvReverseAsk('${esc(j.id)}')">${cvT('Reverse','عكس')}</button>`}</td></tr>`;}).join('');
  const advances=cvAdvanceRows();
  const add=k=>`<button type="button" data-cv-new="${k}" onclick="cvNew('${k}')">${esc(cvT(...CV_KINDS[k]))}</button>`;
  return `<div class="card cy-card" id="cvCard"><h3>${cvT('Money without an invoice or bill','مبالغ بدون فاتورة')}</h3><p class="muted">${cvT('Each voucher posts one journal entry. Customer receipts and supplier payments stay on their own screens.','كل سند يرحّل قيداً واحداً. مقبوضات العملاء ودفعات الموردين في شاشاتها.')}</p>
   <div class="actions">${add('expense')}${add('receipt')}${add('allowance')}</div>${cvForm()}${cvRouteSettings()}
   ${advances?`<h3>${cvT('Employee advances','سلف الموظفين')}</h3><table class="data"><tr><th>${cvT('Date','التاريخ')}</th><th>${cvT('Employee','الموظف')}</th><th class="n">${cvT('Advance','السلفة')}</th><th class="n">${cvT('Paid by voucher','المصروف بسند')}</th><th class="n">${cvT('Outstanding','المتبقي')}</th><th></th></tr>${advances}</table>`:''}
   <h3>${cvT('Vouchers','السندات')}</h3><table class="data"><tr><th>${cvT('Voucher / journal no.','رقم السند / القيد')}</th><th>${cvT('Date','التاريخ')}</th><th>${cvT('Type','النوع')}</th><th>${cvT('Name','الاسم')}</th><th>${cvT('Cash / bank','الصندوق / البنك')}</th><th class="n">${cvT('Amount','المبلغ')}</th><th>${cvT('Status','الحالة')}</th><th></th></tr>${rows||`<tr><td colspan="8" class="muted">${cvT('No vouchers yet','لا توجد سندات')}</td></tr>`}</table></div>`;
}
{
  const inner=VIEWS.tflow;
  if(typeof inner==='function')VIEWS.tflow=function(){return inner.apply(this,arguments)+cvSection();};
}
