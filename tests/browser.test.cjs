'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-erp-ui-'));
process.env.DATA_DIR=tmp;process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const free=process.env.ERP_TEST_FREE==='1';if(free)process.env.ERP_SETUP_TOKEN='test-private-setup-token-for-browser-tests-only';
const {server}=free?require('./free-http-harness.cjs'):require('../server/server');
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const password='Test-password-12345',seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
 seed.company={...seed.company,nameEn:'Synthetic Seller',vatNo:'300000000000003',crn:'0000000000',street:'Test Street',city:'Test City'};
 seed.customers=[{id:'private-customer',name:'Test Customer',terms:30}];seed.suppliers=[{id:'supplier-test',name:'Test Supplier',terms:30,vatNo:'310000000000003'}];seed.employees=[{id:'private-hr',name:'Sensitive HR Test',salary:12345,basic:3000,housing:500,transport:200,other:0,gosiEmpPct:0,gosiErPct:2,status:'active'}];
 async function api(p,method,body,cookie){const r=await fetch(url+'/api/'+p,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 const admin=await api('setup','POST',{username:'admin',name:'Test Admin',password,...(free?{setupToken:process.env.ERP_SETUP_TOKEN}:{})});
 // Not a test of vendor bill files: the company control is off here (tests/vendor-bill-files covers it).
 seed.settings={...(seed.settings||{}),g1:{...(seed.settings?.g1||{}),billFileRequired:false}};
 assert.equal(admin.status,200);assert.equal((await api('data','PUT',{baseRev:0,data:seed},admin.cookie)).status,200);
 assert.equal((await api('users','POST',{username:'hrtest',name:'HR Viewer',password,role:'custom',permissions:{hr:'read'}},admin.cookie)).status,200);
 const unauthorized=await fetch(url+'/js/app/00-letterhead-constants.js');assert.equal(unauthorized.status,401);console.log('PASS protected application assets before sign-in');
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--no-sandbox']});
 try{
 const page=await b.newPage();let errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message)});
 await page.goto(url);await page.locator('input[name=username]').fill('admin');await page.locator('input[name=password]').fill(password);await page.locator('#submit').click();await page.waitForURL(url+'/');await page.waitForSelector('#clUser',{timeout:20000});assert.match(await page.locator('#clUser').textContent(),/Test Admin/);console.log('PASS admin secure sign-in + ERP render');
 await page.evaluate(()=>{go('set');stlOpen('accounting');});
 const mapping=page.locator('form[onsubmit*="saveLedgerMapping"]');
 await mapping.locator('[name=input]').selectOption('1439');
 await mapping.locator('[name=cash]').selectOption(['1010','1014']);
 await mapping.locator('button').click();
 await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
 const mapped=await page.evaluate(async()=>({settings:(await (await fetch('/api/data')).json()).data.settings,accounts:reconciliationAccounts().map(a=>a.account)}));
 assert.deepEqual(mapped.settings.vatLedger.input,['1439']);
 for(const code of ['1010','1014'])assert.equal(mapped.accounts.filter(c=>c===code).length,1);
 console.log('PASS administrator saved VAT and cash mapping through Settings');
 const requester=await api('login','POST',{username:'hrtest',password});
 assert.equal((await api('requests','POST',{action:'create',kind:'Visa',officer:'admin',detail:'Approval test'},requester.cookie)).status,200);
 await page.locator('#reqOpen').click();
 await page.locator('#requestsPanel .rqAdmin').locator('summary').click();
 const signature=await page.evaluate(()=>{const c=document.createElement('canvas');c.getContext('2d').fillRect(10,10,20,20);return c.toDataURL().split(',')[1]});
 await page.locator('#requestsPanel [data-action=signature] input[type=file]').setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from(signature,'base64')});
 await page.locator('#requestsPanel form[data-action=signature] button').click();
 await page.waitForSelector('#requestsPanel .rqAdmin:not([open])');
 page.once('dialog',d=>d.accept());
 await page.locator('#requestsPanel [data-do=approve]').click();
 await page.locator('#requestsPanel [data-do=preview]').click();
 await page.waitForFunction(()=>document.querySelector('dialog section img')?.naturalWidth>0);
 await page.locator('dialog:has(section img) button').last().click();
 console.log('PASS individual signature upload, approval and signed preview');
 await page.locator('#rqNew summary').click();
 const rq=page.locator('#rqNew form');
 await rq.locator('#rqChoice').selectOption('Payment');
 await rq.locator('[name=net]').fill('85000');
 assert.equal(await rq.locator('[name=amount]').inputValue(),'97750.00');
 for(const width of [360,390,768,1440]){
  await page.setViewportSize({width,height:800});
  for(const dir of ['rtl','ltr']){
   await page.locator('#requestsPanel').evaluate((p,d)=>p.dir=d,dir);
   assert.ok(await page.locator('#requestsPanel').evaluate(p=>p.scrollWidth<=p.clientWidth+1),'Payment layout '+width+' '+dir);
  }
 }
 await rq.locator('#rqChoice').selectOption('General');
 assert.ok(await rq.locator('#rqPay').isHidden());
 console.log('PASS responsive payment form and VAT');
 await page.locator('#requestsPanel [data-do=close]').click();
 await page.evaluate(()=>go('vrev'));
 await page.waitForSelector('#activityTable');
 await page.waitForFunction(()=>document.querySelector('#activityTable').textContent.includes('REQ-000001'));
 const counts=await page.evaluate(async()=>{
   const original=S.audit,oldVerified=verifiedEvents,oldRequests=requestEvents;requestEvents=[];verifiedEvents=null;try{
    S.audit=Array.from({length:1201},(_,i)=>({at:'2026-01-01T22:30:00Z',by:'user'+i,section:'suppliers',action:'Updated',ref:'ref'+i,detail:'status'}));
    activityOutput('reset');
    const count=document.querySelectorAll('#activityTable tbody tr').length;
    const oldSave=saveFile,oldPrint=reportPrint;
    let file,printed;
    try{
     saveFile=(name,blob)=>{file=blob};reportPrint=html=>{printed=html};
     activityOutput('excel');activityOutput('print');
    }finally{saveFile=oldSave;reportPrint=oldPrint}
    if(!printed.includes('user1200')||!printed.includes('user0<')||!file.size)throw Error('Missing export records');
    activityOutput('next');
    const second=document.querySelector('#activityTable tbody tr').textContent;
    document.querySelector('#activityQuery').value='user1200';activityOutput('reset');
    const filtered=document.querySelector('#activityTable tbody').textContent;
    const xml=new TextDecoder().decode(await file.arrayBuffer());
    if(!xml.includes('user1200')||!xml.includes('user0<'))throw Error('Incomplete worksheet');
    return {count,second,filtered};
   }finally{S.audit=original;verifiedEvents=oldVerified;requestEvents=oldRequests}
 });
 assert.equal(counts.count,50);assert.match(counts.second,/user1150/);assert.match(counts.filtered,/2026-01-02.*user1200/);
 console.log('PASS requests panel and 1201 audit records with pagination, search and Riyadh date');
 const routeChecks=await page.evaluate(()=>Object.keys(VIEWS).map(k=>{try{go(k);return {route:k,ok:view===k&&document.querySelector('#app').textContent.trim().length>0};}catch(e){return {route:k,ok:false,error:e.message};}}));assert.deepEqual(routeChecks.filter(x=>!x.ok),[]);console.log('PASS all '+routeChecks.length+' registered admin screens render');
 await page.evaluate(()=>{go('je');post(today(),'Browser verified manual entry',[{account:'1000',debit:100},{account:'4100',credit:100}],'JE');});
 await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);assert.equal(await page.evaluate(()=>!!ERPCloud.state.conflict),false);
 let savedPosting=await page.evaluate(async()=>{const r=await fetch('/api/data',{credentials:'same-origin'});if(!r.ok)throw Error('API '+r.status);return r.json()});assert.ok(savedPosting.data.journal.some(j=>j.memo==='Browser verified manual entry'));console.log('PASS actual browser journal posts to server with no local folder');
 const invId=await page.evaluate(()=>{go('inv');return createInvoice({direct:true,customerId:'private-customer',date:today(),retPct:0,note:'Browser invoice test',lines:[{desc:'Test service',account:'4100',cat:'S',qty:2,price:100,unit:'EA'}]}).id;});
 await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);assert.equal(await page.evaluate(()=>!!ERPCloud.state.conflict),false);
 savedPosting=await page.evaluate(async()=>{const r=await fetch('/api/data',{credentials:'same-origin'});if(!r.ok)throw Error('API '+r.status);return r.json()});const inv=savedPosting.data.invoices.find(i=>i.id===invId);assert.ok(inv&&inv.total===230&&savedPosting.data.journal.some(j=>j.id===inv.jeId));console.log('PASS actual sales invoice and journal persisted');
 await page.evaluate(id=>{go('payin');receivePayment(id,{amount:100,date:today(),account:bankJournals()[0].account,kind:'trade'});},invId);
 await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);assert.equal(await page.evaluate(()=>!!ERPCloud.state.conflict),false);
 savedPosting=await page.evaluate(async()=>{const r=await fetch('/api/data',{credentials:'same-origin'});if(!r.ok)throw Error('API '+r.status);return r.json()});assert.equal(savedPosting.data.invoices.find(i=>i.id===invId).paidTrade,100);assert.ok(savedPosting.data.payments.length);console.log('PASS actual receipt and invoice allocation persisted');
 await page.evaluate(id=>{go('inv');createCreditNote(id,'Browser test credit');},invId);
 await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);assert.equal(await page.evaluate(()=>!!ERPCloud.state.conflict),false);
 savedPosting=await page.evaluate(async()=>{const r=await fetch('/api/data',{credentials:'same-origin'});if(!r.ok)throw Error('API '+r.status);return r.json()});assert.ok(savedPosting.data.creditNotes[0].jeId&&savedPosting.data.journal.some(j=>j.id===savedPosting.data.creditNotes[0].jeId));console.log('PASS credit note linked to reversal journal');
 await page.evaluate(()=>{go('bill');return createBill({direct:true,supplierId:'supplier-test',supplierInvNo:'TEST-01',date:today(),note:'Browser bill',lines:[{desc:'Test service expense',account:'5000',cat:'S',qty:1,price:100,unit:'EA'}]}).id;});
 await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);assert.equal(await page.evaluate(()=>!!ERPCloud.state.conflict),false);
 savedPosting=await page.evaluate(async()=>{const r=await fetch('/api/data',{credentials:'same-origin'});if(!r.ok)throw Error('API '+r.status);return r.json()});assert.ok(savedPosting.data.bills[0].jeId&&savedPosting.data.journal.some(j=>j.id===savedPosting.data.bills[0].jeId));console.log('PASS actual vendor bill and journal persisted');
 assert.match(await page.evaluate(async id=>saveWorkspaceFile('billAttachments',id,new File(['%PDF-1.4\n%%EOF'],'receipt.pdf',{type:'application/pdf'})).then(()=>'',e=>e.message),savedPosting.data.bills[0].id),/Unable to open this PDF/);
 await page.evaluate(async([id,pdf])=>{
   await saveWorkspaceFile('billAttachments',id,new File([Uint8Array.from(atob(pdf),c=>c.charCodeAt(0))],'receipt.pdf',{type:'application/pdf'}));
 },[savedPosting.data.bills[0].id,fs.readFileSync(path.join(__dirname,'fixtures/files/timesheet.pdf')).toString('base64')]);
 page.once('dialog',d=>d.accept());
 await page.evaluate(id=>resetBillToDraft(id),savedPosting.data.bills[0].id);
 await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
 const draftLink=await page.evaluate(()=>ERPCloud.state.remote.billAttachments[0].billId);
 assert.ok(await page.evaluate(id=>ERPCloud.state.remote.billDrafts.some(d=>d.id===id),draftLink));
 await page.evaluate(id=>finalizeBillDraft(id),draftLink);
 await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
 savedPosting=await page.evaluate(async()=>await (await fetch('/api/data')).json());
 assert.equal(savedPosting.data.billAttachments[0].billId,savedPosting.data.bills[0].id);
 assert.equal(savedPosting.data.billAttachments[0].data,undefined);
 assert.equal(await page.evaluate(async id=>btoa(String.fromCharCode(...new Uint8Array(await (await fetch('/api/files/item/'+id)).arrayBuffer()))),savedPosting.data.billAttachments[0].id),fs.readFileSync(path.join(__dirname,'fixtures/files/timesheet.pdf')).toString('base64'));
 console.log('PASS vendor file persists through reset and repost');
 await page.evaluate(id=>{go('payout');payBill(id,{amount:50,date:today(),account:bankJournals()[0].account});},savedPosting.data.bills[0].id);
 await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);assert.equal(await page.evaluate(()=>!!ERPCloud.state.conflict),false);savedPosting=await page.evaluate(async()=>{const r=await fetch('/api/data',{credentials:'same-origin'});if(!r.ok)throw Error('API '+r.status);return r.json()});assert.equal(savedPosting.data.bills[0].paid,50);console.log('PASS actual vendor payment persisted');
 const payrollId=await page.evaluate(()=>{go('payroll');return createPayroll({period:today().slice(0,7),date:today()}).id;});
 await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);assert.equal(await page.evaluate(()=>!!ERPCloud.state.conflict),false);savedPosting=await page.evaluate(async()=>{const r=await fetch('/api/data',{credentials:'same-origin'});if(!r.ok)throw Error('API '+r.status);return r.json()});assert.ok(savedPosting.data.payrolls.some(p=>p.id===payrollId&&savedPosting.data.journal.some(j=>j.id===p.jeId)));console.log('PASS actual payroll accrual and journal persisted together');
 await page.evaluate(id=>{go('payroll');payPayroll(id,{kind:'net',amount:100,date:today(),account:'1000'});},payrollId);
 await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);assert.equal(await page.evaluate(()=>!!ERPCloud.state.conflict),false);savedPosting=await page.evaluate(async()=>{const r=await fetch('/api/data',{credentials:'same-origin'});if(!r.ok)throw Error('API '+r.status);return r.json()});const pr=savedPosting.data.payrolls.find(p=>p.id===payrollId);assert.equal(pr.netPaid,100);assert.ok(pr.payments[0].jeId&&savedPosting.data.journal.some(j=>j.id===pr.payments[0].jeId));console.log('PASS actual salary payment linked to journal');
 assert.equal((await page.evaluate(async()=>{const r=await fetch('/api/integrity',{credentials:'same-origin'});if(!r.ok)throw Error('API '+r.status);return r.json()})).count,0);console.log('PASS server integrity after full accounting cycle');

 await page.goto(url+'/admin.html');await page.waitForSelector('#users tr');assert.match(await page.locator('#users').textContent(),/admin/);console.log('PASS admin user table');await page.locator('[data-tab=integrity]').click();await page.waitForFunction(()=>document.querySelector('#integritySummary').textContent.includes('No issues'));console.log('PASS administrator integrity report renders clean results');await page.locator('[data-tab=users]').click();
 await page.locator('#userForm [name=username]').fill('salestest');await page.locator('#userForm [name=name]').fill('Sales Test');await page.locator('#userForm [name=password]').fill(password);await page.locator('#userForm [name=role]').selectOption('custom');await page.locator('[data-module=sales]').selectOption('write');await page.locator('[data-am=sales][data-action=approve]').check();await page.locator('#saveUser').click();await page.waitForFunction(()=>document.querySelector('#users').textContent.includes('salestest'));console.log('PASS new user via custom permission form');const configured=await page.evaluate(async()=>{const r=await fetch('/api/users',{credentials:'same-origin'});if(!r.ok)throw Error('API '+r.status);return r.json()});assert.equal(configured.users.find(u=>u.username==='salestest').actionPermissions.sales.approve,true);assert.equal(configured.users.find(u=>u.username==='salestest').actionPermissions.sales.post,false);console.log('PASS independent action grants persisted from admin UI');
 await page.locator('#lang').click();assert.equal(await page.locator('html').getAttribute('dir'),'rtl');assert.match(await page.locator('#title').textContent(),/الصلاحيات/);console.log('PASS Arabic RTL admin interface');
 await page.locator('#logout').click();await page.waitForSelector('#login');await page.locator('input[name=username]').fill('salestest');await page.locator('input[name=password]').fill(password);await page.locator('#submit').click();await page.waitForSelector('#clUser',{timeout:20000});
 const rail=await page.locator('#rail').textContent();assert.match(rail,/المبيعات/);assert.doesNotMatch(rail,/Accounting|HR|Purchase|Inventory/);assert.equal(await page.evaluate(()=>S.employees.length),0);assert.equal(await page.evaluate(()=>S.journal.length),0);console.log('PASS sales-only navigation and no HR or ledger data');
 await page.evaluate(()=>go('payroll'));assert.notEqual(await page.evaluate(()=>view),'payroll');console.log('PASS direct navigation blocked');
 await page.evaluate(()=>localStorage.setItem('sumou-erp-language','en'));await page.reload();await page.waitForSelector('#clUser');
 await page.evaluate(()=>go('parties'));await page.waitForSelector('#sec-cust');assert.equal(await page.locator('#sec-sup').count(),0);
 await page.getByRole('button',{name:'Add customer',exact:true}).click();
 await page.locator('#party-form-cust input[name=name]').fill('New Customer Test');await page.locator('#party-form-cust').getByRole('button',{name:'Add',exact:true}).click();
 await page.waitForFunction(()=>S.customers.some(c=>c.name==='New Customer Test'));await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);assert.equal(await page.evaluate(()=>ERPCloud.state.locked),false);
 const saved=await page.evaluate(async()=>{const r=await fetch('/api/data',{credentials:'same-origin'});if(!r.ok)throw Error('API '+r.status);return r.json()});assert.ok(saved.data.customers.some(c=>c.name==='New Customer Test'));assert.equal(saved.data.employees,undefined);console.log('PASS sales customer creation persisted; suppliers hidden');
 await page.goto(url+'/admin.html');await page.waitForSelector('#passwordPanel:not([hidden])');assert.equal(await page.locator('#usersPanel:not([hidden])').count(),0);console.log('PASS non-admin password page only');
 const hrpage=await b.newPage();hrpage.on('pageerror',e=>errors.push(e.message));await hrpage.goto(url);await hrpage.locator('input[name=username]').fill('hrtest');await hrpage.locator('input[name=password]').fill(password);await hrpage.locator('#submit').click();await hrpage.waitForSelector('#clUser');assert.match(await hrpage.locator('#rail').textContent(),/HR/);assert.doesNotMatch(await hrpage.locator('#rail').textContent(),/Accounting|Sales|Purchase/);assert.equal(await hrpage.evaluate(()=>S.customers.length),0);assert.equal(await hrpage.evaluate(()=>S.employees[0].name),'Sensitive HR Test');
 for(const route of ['attendance','hrloans','hrgosi','hreos','hrexp','salaryslips']){await hrpage.evaluate(r=>go(r),route);assert.equal(await hrpage.evaluate(()=>view),route);}console.log('PASS six HR extension screens accessible by HR viewer');await hrpage.evaluate(()=>go('emp'));assert.match(await hrpage.locator('#app').textContent(),/View-only workspace/);const denied=await hrpage.evaluate(()=>{S.employees=[];try{commitStorage();return false;}catch(e){return S.employees.length===1;}});assert.equal(denied,true);console.log('PASS HR viewer receives HR only and local writes roll back');
 await api('users/hrtest','PATCH',{disabled:true},admin.cookie);await hrpage.waitForSelector('#clModal',{timeout:free?65000:18000});assert.match(await hrpage.locator('#clModal').textContent(),/Session ended/);console.log('PASS active user session locked following administrator disable');
 assert.deepEqual(errors,[]);console.log('SUCCESS: browser workflows tested with no uncaught page errors.');
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{server.close();const safe=path.resolve(tmp);if(path.dirname(safe)===path.resolve(os.tmpdir())&&path.basename(safe).startsWith('sumou-erp-ui-')){try{fs.rmSync(safe,{recursive:true,force:true});}catch(err){if(!['EPERM','EACCES','EBUSY'].includes(err.code))throw err;console.warn('Test workspace cleanup unavailable:',err.code);}};});
