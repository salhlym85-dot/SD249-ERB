'use strict';
/* Employee Expenses per the Developer Handover (Part A3): one screen inside the ERP with My Expenses, To Approve,
   To Post and Pay, Reports and Categories; the expense form and its status flow Draft > Submitted > Approved >
   Posted > Paid (Refused, Reset); reached from HR and from Accounting. Synthetic data. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'employee-expenses-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.type()==='prompt'?d.accept('Receipt is not legible'):d.accept());
 const shot=async n=>{if(OUT)await p.screenshot({path:path.join(OUT,n+'.png'),fullPage:true});};
 const settle=()=>p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
 const noConflict=async what=>{await settle();assert.equal(await p.evaluate(()=>ERPCloud.state.conflict?.error||null),null,what);};
 const receipt={name:'fuel-receipt.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64')};
 try{
 const pw='UI-test-Sumou-2026';
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'admin',name:'Finance Admin',password:pw},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.employees=[{id:'E1',no:'EMP-1',name:'Sabir Mohammad Ali',status:'active'},{id:'E2',no:'EMP-2',name:'Shafeeq M Ali',status:'active'}];
 seed.settings={...seed.settings,expenseAccounts:{FUL:'5010','MOB & DEMOB':'5050'}};
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');

 // One screen inside the ERP: the same Employee Expenses screen from HR and from Accounting > Transactions.
 await p.evaluate(()=>go('hrdash','hr'));
 await p.locator('#nav').getByRole('button',{name:'Employee Expenses',exact:true}).click();
 assert.equal(await p.evaluate(()=>view),'hrexp');
 assert.match(await p.locator('.ex-sections').innerText(),/My Expenses\s+To Approve\s+To Post and Pay\s+Reports\s+Categories/);
 assert.equal(await p.locator('.cy-bar,.cy-flow').count(),0,'no separate cycle bar on the expense screen');
 assert.match(await p.locator('.ex-flow').innerText(),/To Submit[\s\S]*Waiting Approval[\s\S]*Waiting Reimbursement/);
 assert.match(await p.locator('.ex-table thead').innerText(),/Employee\s+Description\s+Expense Date\s+Category\s+Paid By\s+Activities\s+Total\s+Status/);
 console.log('PASS one Employee Expenses screen with its sections, reached from HR');

 // New expense: Submit shows what is missing (A3.3).
 await p.getByRole('button',{name:'New',exact:true}).first().click();
 const form=p.locator('#expenseEntry');
 await form.locator('[name=description]').fill('Fuel- 6437 HTR');
 await p.getByRole('button',{name:'Submit to Manager'}).click();
 assert.match(await p.locator('.ex-msg').innerText(),/Cannot submit yet\. It needs the employee, a total above zero, the receipt/);
 await form.locator('[name=empId]').selectOption('E1');await form.locator('[name=category]').selectOption('FUL');
 await form.locator('[name=total]').fill('115');await form.getByRole('button',{name:'15% VAT'}).click();
 assert.equal(await form.locator('[name=taxes]').inputValue(),'15.00');
 await p.getByRole('button',{name:'Submit to Manager'}).click();
 assert.match(await p.locator('.ex-msg').innerText(),/bill reference[\s\S]*receipt/);
 await form.locator('[name=reference]').fill('INV-77812');
 await p.locator('input[name=receipt][form=expenseEntry]').setInputFiles(receipt);
 await shot('expense-new');
 await p.getByRole('button',{name:'Submit to Manager'}).click();
 await p.locator('.ex-msg',{hasText:'Submitted to the manager'}).waitFor();await noConflict('claim submitted');
 const id=await p.evaluate(()=>S.employeeExpenses.at(-1).id);
 assert.deepEqual(await p.evaluate(()=>{const x=S.employeeExpenses.at(-1);return [x.status,x.amount,x.vat,x.category,!!x.receipt];}),['submitted',100,15,'FUL',true]);
 assert.match(await p.locator('.od-steps .cur').innerText(),/Submitted/);
 assert.match(await p.locator('.ex-log').innerText(),/Finance Admin|admin/);
 console.log('PASS new expense: missing fields listed, VAT included, receipt attached, submitted');

 // Manager: To Approve queue, Approve, Reset (A3.3), approve again; Refuse on another claim.
 await p.evaluate(()=>exGo('approve'));
 assert.equal(await p.locator('.ex-table tbody tr.so-row').count(),1);
 await p.locator('.ex-table tbody tr.so-row').first().click();
 await p.getByRole('button',{name:'Approve',exact:true}).click();await noConflict('approved');
 assert.match(await p.locator('.od-btns').innerText(),/Post Journal Entries\s+Reset/);
 await p.getByRole('button',{name:'Reset',exact:true}).click();await noConflict('reset from approved');
 assert.equal(await p.evaluate(id=>S.employeeExpenses.find(x=>x.id===id).status,id),'draft');
 await p.getByRole('button',{name:'Submit to Manager'}).click();await p.locator('.ex-msg',{hasText:'Submitted to the manager'}).waitFor();await noConflict('submitted again');
 await p.getByRole('button',{name:'Approve',exact:true}).click();await noConflict('approved again');
 console.log('PASS approve, reset from approved and approve again');

 // Accounts: To Post and Pay, Post Journal Entries, Register Payment (employee reimbursed).
 await p.evaluate(()=>exGo('post'));await p.locator(`tr[data-exp="${id}"]`).click();
 await p.getByRole('button',{name:'Post Journal Entries'}).click();await noConflict('posted');
 assert.match(await p.locator('.ex-msg').innerText(),/waits for reimbursement/);
 assert.match(await p.locator('.od-smart').innerText(),/1\s+Journal Entry/);
 await p.getByRole('button',{name:'Register Payment'}).click();
 await p.locator('#exPayDlg select[name=account]').selectOption('1021');
 await p.locator('#exPayDlg button',{hasText:'Create payment'}).click();await noConflict('reimbursed');
 assert.match(await p.locator('.od-steps .cur').innerText(),/Paid/);
 assert.match(await p.locator('.od-btns').innerText(),/Nothing left to do/);
 assert.match(await p.locator('.od-smart').innerText(),/2\s+Journal Entry/);
 await shot('expense-paid');
 await p.locator('.od-smart button').click();await p.locator('#app .od-title h1').waitFor();
 assert.equal(await p.evaluate(()=>view),'je','the journal entry opens in the accounting view');
 console.log('PASS post, register payment and journal entry link');

 // Company-paid claim: posting also marks it Paid. A third claim is refused and reset.
 await p.evaluate(()=>go('hrexp','hr'));
 for(const [desc,paid,total] of [['Car Wash-1658 VBS','company','40'],['Taxi fare to site','employee','70']]){
  await p.evaluate(()=>exGo('mine'));await p.getByRole('button',{name:'New',exact:true}).first().click();
  await form.locator('[name=description]').fill(desc);await form.locator('[name=empId]').selectOption('E2');await form.locator('[name=category]').selectOption('MOB & DEMOB');
  await form.locator('[name=total]').fill(total);await form.locator(`[name=paidBy][value=${paid}]`).check();
  if(paid==='company')await form.locator('[name=cash]').selectOption('1016');
  await p.locator('input[name=receipt][form=expenseEntry]').setInputFiles({...receipt,name:desc+'.png'});
  await p.getByRole('button',{name:'Submit to Manager'}).click();await p.locator('.ex-msg',{hasText:'Submitted to the manager'}).waitFor();await noConflict('submitted '+desc);
 }
 const [cw,tx]=await p.evaluate(()=>S.employeeExpenses.slice(-2).map(x=>x.id));
 await p.evaluate(id=>exOpen(id),cw);await p.getByRole('button',{name:'Approve',exact:true}).click();await noConflict('approve company');
 await p.getByRole('button',{name:'Post Journal Entries'}).click();await noConflict('post company');
 assert.match(await p.locator('.ex-msg').innerText(),/Posted and paid from the company/);
 await p.evaluate(id=>exOpen(id),tx);await p.getByRole('button',{name:'Refuse',exact:true}).click();await noConflict('refused');
 assert.match(await p.locator('.od-form').innerText(),/Refused[\s\S]*Receipt is not legible/);
 await p.getByRole('button',{name:'Reset',exact:true}).click();await noConflict('reset refused');
 assert.equal(await p.evaluate(id=>S.employeeExpenses.find(x=>x.id===id).status,tx),'draft');
 await p.getByRole('button',{name:'Delete',exact:true}).click();await noConflict('draft deleted');
 assert.equal(await p.evaluate(id=>S.employeeExpenses.some(x=>x.id===id),tx),false);
 console.log('PASS company-paid posting marks Paid; refuse, reset and delete a draft');

 // Upload creates a draft with the receipt attached.
 await p.evaluate(()=>exGo('mine'));await p.locator('#claimUpload').setInputFiles({...receipt,name:'petty-cash-bill.png'});
 await p.locator('.ex-msg',{hasText:'Draft created with the receipt'}).waitFor();await noConflict('upload draft');
 assert.match(await p.locator('.ex-receipt').innerText(),/petty-cash-bill\.png/);
 console.log('PASS upload creates a draft with the receipt');

 // Reports and Categories.
 await p.evaluate(()=>exGo('report'));
 assert.match(await p.locator('.ex-flow').innerText(),/155\.00[\s\S]*Total expenses \(3\)[\s\S]*Paid/);
 await p.locator('.ex-filter select[name=by]').selectOption('cat');
 assert.match(await p.locator('.ex-report').innerText(),/\[FUL\] Fuel\s+1\s+115\.00[\s\S]*Total\s+3\s+155\.00/);
 const [dl]=await Promise.all([p.waitForEvent('download'),p.getByRole('button',{name:'Download Excel'}).click()]);
 const xl=require('./xlsx-read.cjs')(await dl.path());assert.deepEqual(xl[0].slice(1,3),['Employee','Description']);assert.ok(xl.some(r=>r.join(' ').includes('Fuel- 6437 HTR')));
 await shot('expense-report');
 await p.evaluate(()=>exGo('cats'));
 assert.match(await p.locator('#expenseAccounts').innerText(),/Code\s+Category\s+Expense account\s+Expenses\s+Total/);
 await p.locator('#expenseAccounts select[name=WSH]').selectOption('5090');
 await p.locator('#expenseAccounts button[type=submit]').click();await noConflict('category accounts');
 assert.equal(await p.evaluate(()=>S.settings.expenseAccounts.WSH),'5090');
 assert.equal(await p.evaluate(()=>S.settings.expenseAccounts.FUL),'5010','other mappings kept');
 console.log('PASS reports with grouping and Excel; categories with accounts');

 // Accounting > Transactions > Employee Expenses opens the same screen; Arabic.
 await p.evaluate(()=>go('dash','accounting'));
 await p.evaluate(()=>{const it=ACC_MENU.flatMap(m=>m.items||[]).find(i=>i.l==='Employee Expenses');eval(it.js);});
 assert.equal(await p.evaluate(()=>[view,ui.app].join()),'hrexp,accounting');
 await p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await p.reload();
 await p.waitForFunction(()=>document.documentElement.lang==='ar'&&window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await p.evaluate(()=>go('hrexp','hr'));
 assert.match(await p.locator('.ex-sections').innerText(),/مصروفاتي[\s\S]*بانتظار الاعتماد[\s\S]*الفئات/);
 await shot('expense-ar');
 console.log('PASS Accounting entry and Arabic');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
