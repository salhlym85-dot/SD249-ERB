'use strict';
/* Payments & Receipts vouchers for money without an invoice or bill, and employee advances (owner, 29 Dec 2026).
   One balanced journal entry per posted voucher, in the existing ledger. Posted entries are reversed, never removed.
   Cash cannot go below zero; an old advance is paid only after confirming it has no journal entry. Isolated server. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'cash-vouchers-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const Access=require(repo+'/public/js/access-policy');
const password='UI-test-Sumou-2026';let n=0;const check=(v,l)=>{assert.ok(v,l);console.log('PASS '+(++n)+' '+l);};
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 try{
  const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:1000}}),p=await ctx.newPage();
  p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.employees=[{id:'e1',no:'EMP-1',name:'Staff One',status:'active',basic:5000,other:250,hireDate:'2020-01-01',identityType:'nid',identityNo:'1111111111'}];
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
  seed.coa.push({code:'1460',name:'Employee Advances',type:'asset'});
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof cvPost==='function');
  const flush=()=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
  const run=(fn,arg)=>p.evaluate(([src,a])=>{try{const r=atomicRun(()=>eval(src)(a));save();return {ok:r===undefined?true:r};}catch(e){return {error:e.message};}},[fn.toString(),arg]);
  const post=v=>run(v=>{const e=cvPost(v);return {id:e.id,source:e.source,lines:e.lines.map(l=>[l.account,l.debit,l.credit,l.partner])};},v);
  const d=await p.evaluate(()=>today());
  // Money in the till first (owner capital).
  const cap=await post({kind:'receipt',date:d,cash:'1000',counter:'3000',party:'Owner',amount:10000,reason:'Capital'});
  check(cap.ok&&cap.ok.source==='RCPT'&&/^RCV-/.test(cap.ok.id),'General receipt posts one receipt-numbered entry '+JSON.stringify(cap));
  check(JSON.stringify(cap.ok.lines)===JSON.stringify([['1000',10000,0,''],['3000',0,10000,'']]),'Receipt: cash debit, selected account credit');
  const exp=await post({kind:'expense',date:d,cash:'1000',counter:'5090',party:'Grocery',amount:200,reason:'Office supplies, no bill'});
  check(exp.ok&&exp.ok.source==='PAY'&&/^PAY-/.test(exp.ok.id)&&exp.ok.lines.every(l=>!['1300','1439','1800'].includes(l[0])),'Payment without bill: expense debit, cash credit, no VAT');
  check((await post({kind:'expense',date:d,cash:'1000',counter:'5090',party:'Grocery',amount:200,reason:'again'})).error?.includes('already'),'Same payment twice is refused');
  check((await post({kind:'expense',date:d,cash:'1000',counter:'5090',party:'X',amount:999999,reason:'too much'})).error?.includes('cash'),'Cash cannot go below zero');
  check((await post({kind:'expense',date:d,cash:'1100',counter:'5090',party:'X',amount:50,reason:'bank'})).error?.includes('reference'),'Bank payment needs a transaction reference');
  check((await post({kind:'expense',date:d,cash:'1100',counter:'5090',party:'X',amount:50,reason:'bank',ref:'TT-1'})).error?.includes('bank'),'Short bank balance needs confirmation');
  check((await post({kind:'expense',date:d,cash:'1100',counter:'5090',party:'X',amount:50,reason:'bank',ref:'TT-1',confirmShort:true})).ok,'Confirmed short bank payment posts');
  check((await post({kind:'receipt',date:d,cash:'1100',counter:'4111',party:'Y',amount:5,reason:'r',ref:'TT-1'})).error?.includes('reference'),'A bank reference is used once');
  for(const code of ['1200','2000','1100','1500'])check((await post({kind:'expense',date:d,cash:'1000',counter:code,party:'X',amount:10,reason:'r'})).error,'Control account '+code+' cannot be chosen');
  check((await post({kind:'expense',date:'2099-01-01',cash:'1000',counter:'5090',party:'X',amount:10,reason:'r'})).error?.includes('future'),'Future date refused');
  // Employee advance: recorded in HR, then paid, partly refunded and settled by expenses.
  await run(a=>{S.employeeLoans.push({id:'L1',empId:'e1',date:a,kind:'Salary advance',reference:'',amount:1000,balance:1000,monthly:100,status:'active'});},d);
  check((await post({kind:'advance',date:d,cash:'1000',counter:'1460',loanId:'L1',amount:1000})).error?.includes('journal'),'Old advance: must confirm it has no journal entry');
  const pay=await post({kind:'advance',date:d,cash:'1000',counter:'1460',loanId:'L1',amount:1000,noPrior:true});
  check(pay.ok&&JSON.stringify(pay.ok.lines)===JSON.stringify([['1460',1000,0,'e1'],['1000',0,1000,'']]),'Advance paid: Employee Advances debit, cash credit '+JSON.stringify(pay));
  check((await post({kind:'advance',date:d,cash:'1000',counter:'1460',loanId:'L1',amount:1,noPrior:true})).error,'Cannot pay more than the advance');
  const ref=await post({kind:'refund',date:d,cash:'1000',loanId:'L1',amount:300});
  check(ref.ok&&JSON.stringify(ref.ok.lines)===JSON.stringify([['1000',300,0,''],['1460',0,300,'e1']]),'Refund: cash debit, advance credit');
  const set=await post({kind:'settle',date:d,counter:'5419',loanId:'L1',amount:400,reason:'Receipts handed in'});
  check(set.ok&&JSON.stringify(set.ok.lines)===JSON.stringify([['5419',400,0,''],['1460',0,400,'e1']]),'Settlement: expense debit, advance credit');
  check(await p.evaluate(()=>S.employeeLoans[0].balance===300),'Advance balance follows refund and settlement');
  check((await post({kind:'settle',date:d,counter:'5419',loanId:'L1',amount:301,reason:'x'})).error,'Cannot settle more than outstanding');
  check(await p.evaluate(()=>loanTouched(S.employeeLoans[0])),'A paid advance cannot be deleted or re-dated');
  check((await run(id=>{cvReverse(id,'wrong');},pay.ok.id)).error,'A used advance payment cannot be reversed first');
  const rv=await run(id=>cvReverse(id,'entered twice').id,set.ok.id);
  check(rv.ok&&await p.evaluate(id=>{const o=S.journal.find(j=>j.id===id);return !!o&&!!o.reversedBy&&S.employeeLoans[0].balance===700;},set.ok.id),'Reversal keeps the original and restores the balance');
  check((await run(id=>{cvReverse(id,'again');},set.ok.id)).error,'Reverse only once');
  // Allowances: payroll or direct voucher, never both.
  check((await post({kind:'allowance',allowance:'Housing',date:d,month:d.slice(0,7),cash:'1000',counter:'5406',empId:'e1',amount:100})).error?.includes('payroll'),'Housing goes through payroll');
  check((await post({kind:'allowance',allowance:'Food',date:d,month:d.slice(0,7),cash:'1000',counter:'5406',empId:'e1',amount:100})).ok,'Food allowance paid by voucher');
  check((await post({kind:'allowance',allowance:'Food',date:d,month:d.slice(0,7),cash:'1000',counter:'5406',empId:'e1',amount:120})).error?.includes('already'),'Same allowance and month refused');
  const pr=await run(a=>{createPayroll({period:a.slice(0,7),date:a});},d);assert.ok(pr.ok,JSON.stringify(pr));
  assert.equal(await flush(),null,'payroll sample saved');
  const site={kind:'allowance',allowance:'Site',date:d,month:d.slice(0,7),cash:'1000',counter:'5406',empId:'e1',amount:90};
  check((await post(site)).error?.includes('Payroll'),'Allowance already in payroll needs confirmation');
  const conf=await post({...site,confirmPayroll:'1'});check(conf.ok,'Confirmed separate allowance posts '+JSON.stringify(conf));
  await run(()=>{S.settings.allowanceRoutes={Site:'payroll'};});
  const routed=await post({...site,month:'2026-01'});check(routed.error?.includes('through payroll'),'Company setting can route an allowance to payroll '+JSON.stringify(routed));
  assert.equal(await flush(),null,'server accepted every voucher');
  check(await p.evaluate(()=>Math.round(S.journal.reduce((n,j)=>n+j.lines.reduce((a,l)=>a+l.debit-l.credit,0),0)*100)===0),'Trial balance stays balanced');
  // Posted vouchers cannot be removed or rewritten, on screen or through the server.
  await p.evaluate(id=>deleteJE(id),exp.ok.id);
  check(await p.evaluate(id=>S.journal.some(j=>j.id===id),exp.ok.id),'Delete is refused for a voucher entry');
  const server_=await (await p.request.fetch('/api/data')).json();
  const without=server_.data.journal.filter(j=>j.id!==exp.ok.id);
  let denied='';try{Access.apply(server_.data,{role:'admin',username:'faisal'},{changes:{journal:without},remove:[]});}catch(e){denied=e.message;}
  check(/reverse/i.test(denied),'Server refuses removing a posted voucher '+denied);
  // With payment-request control on, a voucher paying money out needs an approved request, like a supplier payment.
  {const {DatabaseSync}=require('node:sqlite'),R=require(repo+'/server/requests');const q=new DatabaseSync(':memory:');
   const db={exec:s=>q.exec(s),one:(s,...a)=>q.prepare(s).get(...a),rows:(s,...a)=>q.prepare(s).all(...a),run:(s,...a)=>q.prepare(s).run(...a)};
   db.exec("CREATE TABLE req_config (name TEXT PRIMARY KEY,value TEXT)");db.exec("INSERT INTO req_config VALUES('checker','checker')");
   db.exec("CREATE TABLE req_forms (id INTEGER PRIMARY KEY, owner TEXT, officer TEXT, status TEXT, payload TEXT, signature TEXT)");
   const entry=no=>({id:'PAY-CSH-2027-0001',date:'2027-01-05',source:'PAY',lines:[{account:'5090',debit:80},{account:'1000',credit:80}],voucher:{kind:'expense',amount:80,cash:'1000',party:'Grocery',...(no?{requestNo:no}:{})}});
   const fails=(a,b)=>{try{R.protectVouchers(db,a,b);return '';}catch(e){return e.message;}};
   check(/request number/.test(fails({journal:[]},{journal:[entry('')]})),'Payment voucher without an approved request is refused when control is on');
   db.run('INSERT INTO req_forms VALUES(1,?,?,?,?,?)','a','c','approved',JSON.stringify({amount:80,payment:{date:'2027-01-02',account:'1000',payee:'Grocery'}}),'sig');
   const ok=entry('PRF-2027-000001');
   check(fails({journal:[]},{journal:[ok]})==='','Approved request with same payee, account and amount allows the voucher');
   check(/name, account and amount/.test(fails({journal:[]},{journal:[{...ok,voucher:{...ok.voucher,party:'Someone else'}}]})),'Different payee than the approved request is refused');
  }
  // Screen: list, form, journal link.
  await p.evaluate(()=>{go('tflow','accounting');});
  await p.waitForSelector('#cvCard');
  const text=await p.locator('#cvCard').innerText();
  check(text.includes(exp.ok.id)&&/Reversed/.test(text),'Vouchers are listed with their status');
  await p.locator('#cvCard button[data-cv-new="expense"]').click();
  await p.fill('#cvForm [name=party]','Screen payee');await p.selectOption('#cvForm [name=cash]','1000');await p.selectOption('#cvForm [name=counter]','5090');
  await p.fill('#cvForm [name=amount]','75');await p.fill('#cvForm [name=reason]','From the screen');await p.locator('#cvForm button[type=submit]').click();
  await p.waitForFunction(()=>S.journal.some(j=>j.voucher?.party==='Screen payee'));
  check(true,'Voucher entered on screen posts');
  assert.equal(await flush(),null);
  check(!errors.length,'No page errors '+errors.join(';'));
  console.log('SUCCESS: '+n+' cash voucher checks.');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
