'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-reliability-'));
process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
process.env.ERP_SETUP_TOKEN='sumou-operational-reliability-fixture-2026';
const {server}=require('./free-http-harness.cjs');
const password='Only-for-Synthetic-ERP-2026';
const company=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
company.controlsVersion=4;
company.company={...company.company,nameEn:'Synthetic ERP Company',nameAr:'شركة الاختبار',vatNo:'300000000000003',crn:'0000000000',street:'Test Road',city:'Test City'};
company.employees=[
 {id:'former',no:'EMP-1',name:'Historical Employee',status:'left',hireDate:'2025-01-01',leftDate:'2026-11-30',iqamaExpiry:'2026-12-14',nationality:'Saudi',gosiCategory:'Audit Scheme',basic:4400,housing:0,other:0,transport:0,gosiEmpPct:2,gosiErPct:0,leaveDays:2,
 salaryHistory:[{effective:'2025-01-01',basic:4000},{effective:'2026-12-01',basic:4400}]},
 {id:'current',no:'EMP-2',name:'New Employee',status:'active',hireDate:'2026-12-01',nationality:'Saudi',basic:5000,housing:0,transport:0,other:0,gosiEmpPct:0,gosiErPct:0,leaveDays:2}
];
company.gosiRules=[{category:'Audit Scheme',effective:'2026-01-01',emp:5,er:0,cap:45000,confirmed:true}];
company.customers=[{id:'buyer',name:'Synthetic Buyer'}];company.suppliers=[{id:'seller',name:'Synthetic Seller'}];
company.employeeLoans=[{id:'loan',empId:'former',kind:'Salary advance',date:'2026-10-31',amount:300,balance:300,monthly:100,status:'active'}];
company.items=[{id:'serial-unit',code:'SER',name:'Serial Unit',type:'material',unit:'EA',cat:'S',inventoryAccount:'1435',trackSerial:true}];
company.warehouses=[{id:'wh-main',name:'Synthetic warehouse',code:'WH',active:true}];
for(const [code,name,type] of [['1435','Test stock','asset'],['3999','Opening stock clearing','equity'],['1019','Alternative bank','asset'],['1254','Staff advance receivable','asset'],['1500','Asset cost','asset'],['1510','Asset accumulated depreciation','contra'],['5030','Asset depreciation expense','expense'],['5099','Test disposal loss','expense']]){
 if(!company.coa.some(a=>a.code===code))company.coa.push({code,name,type,active:true});
}
company.coa=company.coa.filter(a=>a.code!=='3900');
company.journals=company.journals.filter(j=>j.account!=='1019');
company.journals.push({code:'BANKTEST',name:'Alternative bank',type:'bank',account:'1019',active:true});
const sampleDate='2026-12-12';

async function run(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 async function api(route,method='GET',data,cookie){
  const response=await fetch(origin+'/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},body:data===undefined?undefined:JSON.stringify(data)});
  return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
 }
 const setup=await api('setup','POST',{username:'admin',name:'Synthetic Admin',password,setupToken:process.env.ERP_SETUP_TOKEN});
 assert.equal(setup.status,200,JSON.stringify(setup.body));
 const {cookie}=setup;
 const seeded=await api('data','PUT',{baseRev:0,data:company},cookie);
 assert.equal(seeded.status,200,JSON.stringify(seeded.body));
 assert.equal((await api('users','POST',{username:'calendaruser',name:'Calendar user',password,role:'custom',permissions:{calendar:'write'}},cookie)).status,200);
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--no-sandbox','--disable-background-networking','--no-proxy-server']});
 try{
  const errors=[];
  async function login(username,language='en'){
   const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:language==='ar'?'ar-SA':'en-GB',timezoneId:'Asia/Riyadh'});
   await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
   await ctx.addInitScript(lang=>localStorage.setItem('sumou-erp-language',lang),language);
   const p=await ctx.newPage();p.setDefaultTimeout(14000);p.on('pageerror',e=>errors.push(e.message));await p.goto(origin);
   await p.locator('input[name=username]').fill(username);await p.locator('input[name=password]').fill(password);await p.locator('#submit').click();await p.waitForSelector('#clUser');
   await p.waitForFunction(()=>!ERPCloud.state.sending&&!ERPCloud.state.pending);
   return p;
  }
  const page=await login('admin');
  const db=async()=>(await api('data','GET',undefined,cookie)).body;
  const persisted=async(key,callback,p=page)=>{
   const saved=p.waitForResponse(r=>r.url()===origin+'/api/data'&&r.request().method()==='PATCH'&&Object.hasOwn(r.request().postDataJSON()?.changes||{},key));
   await callback();
   const response=await saved;assert.equal(response.status(),200,await response.text());
   await p.waitForFunction(()=>!ERPCloud.state.sending&&!ERPCloud.state.pending);
   return (await db()).data;
  };

  const historical=await page.evaluate(()=>{
   const old=structuredClone(S);
   try{
    const date='2026-11-25',asOf='2026-11-30',later='2026-12-03';
    S.invoices=[{no:'INV-1',id:'i',date,due:'2026-11-27',customerId:'buyer',total:1000,ret:0,paidTrade:1000,paidRet:0,lines:[{desc:'Invoice'}],payments:[{date:later,kind:'trade',amount:1000}]}];
    S.bills=[{no:'BILL-1',date,due:'2026-11-27',supplierId:'seller',total:550,paid:550,payments:[{date:later,amount:550}]}];
    const totals=()=>[rptData('ar',{to:asOf}).rows.at(-1).t[4],rptData('ap',{to:asOf}).rows.at(-1).t[4]];
    const before=totals(), statement=soaData('cust','buyer','',asOf).close;
    S.invoices[0].creditedBy='CN-1';S.creditNotes=[{no:'CN-1',issueDate:later}];
    const laterCredit=totals()[0];S.creditNotes[0].issueDate=asOf;
    return {before,statement,laterCredit,creditedByCutoff:totals()[0],bucketSum:agingSummary('sup','seller',asOf)};
   }finally{S=old;}
  });
  assert.deepEqual(historical.before,[1000,550]);assert.equal(historical.statement,1000);
  assert.equal(historical.laterCredit,1000);assert.equal(historical.creditedByCutoff,0);assert.match(historical.bucketSum,/550\.00/);
  console.log('PASS historical aging respects payment and credit-note dates');

  await page.evaluate(()=>go('invdoc','inventory'));
  assert.equal(await page.locator('select[name=offset] option[value="3900"]').count(),0);
  await persisted('stockDocs',()=>page.evaluate(date=>createStockReceipt({date,whId:'wh-main',offsetAcc:'3999',
    lines:[{itemId:'serial-unit',qty:2,unit:'EA',unitCost:100,serials:['A','B']}]}),sampleDate));
  const old=(await db()).rev;
  const duplicate=await page.evaluate(date=>{
   try{createStockIssue({date,whId:'wh-main',costAcc:'5010',lines:[{itemId:'serial-unit',qty:2,unit:'EA',serials:['A','A']}]});return '';}
   catch(e){return e.message;}
  },sampleDate);
  assert.match(duplicate,/twice/);assert.equal((await db()).rev,old);
  assert.equal((await db()).data.stockMoves.length,1);
  const issue=await persisted('stockDocs',()=>page.evaluate(date=>createStockIssue({date,whId:'wh-main',costAcc:'5010',
    lines:[{itemId:'serial-unit',qty:2,unit:'EA',serials:['A','B']}]}),sampleDate));
  assert.equal(issue.stockMoves.at(-1).qty,-2);
  assert.equal(new Set(issue.stockMoves.at(-1).serialIds).size,2);
  const register=await page.evaluate(()=>{
   const saved=S.stockDocs;try{
    S.stockDocs=Array.from({length:90},(_,i)=>({id:'n'+i,no:i===0?'ARCHIVED-1':'DOC-'+i,date:'2026-11-01',type:'issue',whId:'wh-main',lines:[]}));
    stockRegister.query='ARCHIVED-1';
    return vStockDocs();
   }finally{S.stockDocs=saved;stockRegister.query='';}
  });
  assert.match(register,/ARCHIVED-1/);assert.match(register,/previewStockDocument/);
  console.log('PASS opening stock uses persisted accounts, duplicate serials roll back, and old stock records can be found');

  const accrual=await persisted('payrolls',()=>page.evaluate(()=>atomicRun(()=>createPayroll({
    period:'2026-11',date:'2026-11-30',other:{former:100}
  }))));
  const payroll=accrual.payrolls[0];assert.deepEqual(payroll.lines.map(x=>x.empId),['former']);
  assert.equal(payroll.lines[0].basic,4000);assert.equal(payroll.lines[0].gosiEmp,200);
  assert.match(payroll.lines[0].gosiSource,/Audit Scheme/);assert.equal(payroll.netTotal,3700);
  const paid=await persisted('payrolls',()=>page.evaluate(id=>atomicRun(()=>payPayroll(id,{
    kind:'net',date:'2026-12-01',account:'1019',amount:100
  })),payroll.id));
  assert.equal(paid.payrolls[0].payments[0].account,'1019');

  await persisted('journal',()=>page.evaluate(()=>atomicRun(()=>post('2026-10-31','Synthetic advance',[
    {account:'1254',debit:300,partner:'former'},{account:'1000',credit:300}
  ],'JE'))));
  const settled=await persisted('employeeLoans',()=>page.evaluate(id=>atomicRun(()=>settlePayrollLoan({
    loanId:'loan',payrollId:id,date:'2026-11-30',account:'1254',amount:100
  })),payroll.id));
  assert.equal(settled.employeeLoans[0].balance,200);
  assert.equal(settled.employeeLoans[0].repayments[0].payrollId,payroll.id);
  assert.ok(settled.journal.some(j=>j.id===settled.employeeLoans[0].repayments[0].jeId));
  const slip=await persisted('salarySlips',()=>page.evaluate(()=>generateSalarySlips('2026-11',['former'])));
  assert.equal(slip.salarySlips[0].deduction,100);assert.equal(slip.salarySlips[0].net,3700);assert.equal(slip.employeeLoans[0].balance,200);
  console.log('PASS payroll uses the historical staff, salary and effective GOSI rule; bank selection and loan settlement are linked');

  const leave=await page.evaluate(()=>{
   const prior=structuredClone(S);try{
    requestLeave({empId:'current',type:'annual',from:'2026-12-31',to:'2027-01-01'});
    let rejected=false;
    try{requestLeave({empId:'current',type:'annual',from:'2027-01-03',to:'2027-01-04'});}catch{rejected=true;}
    return {rejected,first:leaveCommitted('current',2026),second:leaveCommitted('current',2027)};
   }finally{S=prior;}
  });
  assert.deepEqual(leave,{rejected:true,first:1,second:1});
  await page.evaluate(()=>go('attendance','hr'));
  const attendance=page.locator('form[onsubmit="return saveHr43Attendance(event)"]');
  await attendance.locator('[name=empId]').selectOption('current');
  await attendance.locator('[name=date]').fill(sampleDate);
  await attendance.locator('[name=checkIn]').fill('08:00');await attendance.locator('[name=checkOut]').fill('17:00');
  await persisted('attendance',()=>attendance.getByRole('button',{name:'Save attendance'}).click());
  await page.locator('tr').filter({hasText:'New Employee'}).getByRole('button',{name:'Edit',exact:true}).click();
  await attendance.locator('[name=checkOut]').fill('18:00');
  const edited=await persisted('attendance',()=>attendance.getByRole('button',{name:'Save attendance'}).click());
  assert.equal(edited.attendance.length,1);assert.equal(edited.attendance[0].hours,10);
  console.log('PASS cross-year annual leave and editing a saved attendance record');

  await page.evaluate(()=>{go('calendar','calendar');cal.settings=true;render();});
  const ics=['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:audit-only-event','DTSTART;TZID=America/New_York:20261214T090000','DTEND;TZID=America/New_York:20261214T100000','RRULE:FREQ=WEEKLY;COUNT=2','SUMMARY:Audit Meeting','END:VEVENT','END:VCALENDAR'].join('\r\n');
  const tap=()=>page.locator('input[accept=".ics,text/calendar"]').setInputFiles({name:'audit-event.ics',mimeType:'text/calendar',buffer:Buffer.from(ics)});
  const imported=await persisted('calendarEvents',tap);
  assert.equal(imported.calendarEvents[0].start,'17:00');assert.equal(imported.calendarEvents[0].repeatCount,2);
  await tap();
  await page.getByText('Calendar import: 0 added, 1 duplicates, 0 unsupported or invalid.',{exact:true}).waitFor();
  const calendar=await page.evaluate(()=>({instances:calExpand('2026-12-14','2027-01-20').map(e=>[e.date,e.start]),
    formerAlert:calSystem('2026-12-01','2026-12-31').some(e=>e.key.startsWith('hr:former'))}));
  assert.deepEqual(calendar.instances,[['2026-12-14','17:00'],['2026-12-21','17:00']]);assert.equal(calendar.formerAlert,false);
  const calendarUser=await login('calendaruser','ar');
  await calendarUser.evaluate(()=>go('calendar','calendar'));
  await calendarUser.locator('#app .gc-top button[onclick^="calSetCfg"]').click();
  assert.equal(await calendarUser.evaluate(()=>calCfg().hijri),true);
  assert.match(await calendarUser.locator('#app .gc-views').innerText(),/الشهر/);
  await calendarUser.reload();await calendarUser.waitForSelector('#clUser');
  assert.equal(await calendarUser.evaluate(()=>calCfg().hijri),true);
  console.log('PASS calendar timezone, recurrence count, duplicate import, active-employee alerts and per-user preference');

  const added=await persisted('assets',()=>page.evaluate(()=>atomicRun(()=>addAsset({
    name:'Asset to retire',date:'2026-10-15',cost:1200,salvage:0,life:1,payFrom:'1000'
  }))));
  const asset=added.assets.at(-1);
  await persisted('assets',()=>page.evaluate(()=>atomicRun(()=>runDep('2026-11'))));
  const disposal=await persisted('assets',()=>page.evaluate(id=>atomicRun(()=>disposeAsset({
    assetId:id,date:'2026-12-11',reference:'Test retirement',proceeds:0,resultAccount:'5099'
  })),asset.id));
  const rec=disposal.assets.find(a=>a.id===asset.id).disposal;
  assert.equal(rec.bookValue,1100);assert.ok(disposal.journal.some(j=>j.id===rec.jeId));
  assert.match(await page.evaluate(()=>{try{runDep('2026-12');return '';}catch(e){return e.message;}}),/No depreciation due/);
  assert.deepEqual(errors,[]);
  console.log('PASS asset disposal posts balanced entries and stops later depreciation');
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());

