'use strict';
/* One New invoice screen (owner, 2 Jan 2027): the sales order is optional, with a notice when none is linked.
   Also the New button on Credit notes. Isolated server, made-up data. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'invoice-screen-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2027';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 try{
 const p=await(await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const settle=()=>p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
 const customer=await p.evaluate(()=>{Object.assign(S.company,{nameEn:'Test Co',nameAr:'شركة اختبار',vatNo:'300000000000003',crn:'1010101010',street:'Street 1',city:'Khobar'});
  savePartyRecord('cust',{name:'Sample Customer A'});const c=partyList('cust')[0].id;
  S.salesOrders=[{id:'so1',no:'SO-2027-0001',customerId:c,date:today(),status:'confirmed',kind:'service',cpoNo:'PO-77',lines:[{id:'l1',desc:'Mobile crane',unit:'HR',qty:260,price:100,cat:'S',invoicedQty:0,account:'4010'}],net:0,vat:0,total:0}];save();return c;});
 await settle();
 const form=kind=>p.locator(`#app form[data-es=${kind}]`);
 // Totals redraw on the next screen frame, so wait for the figure.
 const total=(kind,text)=>form(kind).locator('.es-tots').getByText(text).first().waitFor();
 const open=async()=>{await p.evaluate(()=>{go('inv','sales');toggleNew('inv');});await form('dinv').waitFor();};
 const fill=async()=>{const f=form('dinv');await f.locator('[name=customerId]').evaluate((s,c)=>{s.value=c;},customer);await f.locator('.ld').first().fill('Site service');await f.locator('.lq').first().fill('2');await f.locator('.lp').first().fill('500');await f.locator('.es-c-acc select').first().selectOption('4010');};

 await open();
 assert.equal(await p.locator('#app form.es-form').count(),1,'one invoice form');
 assert.ok(await p.locator('[data-inv-no-so]').isVisible(),'notice when no order is linked');
 assert.doesNotMatch(await p.locator('#app').innerText(),/direct/i);
 await fill();await total('dinv',/1,150\.00/);
 await form('dinv').locator('button[value=finalize]').click();await p.waitForFunction(()=>S.invoices.length===1);await settle();
 assert.equal(await p.evaluate(()=>S.invoices[0].total),1150);
 assert.equal(await p.locator('#app form.es-form').count(),0,'screen closes after posting');

 await open();await p.selectOption('#app select[data-inv-so]','so1');await form('inv').waitFor();
 assert.equal(await p.locator('#app form.es-form').count(),1);assert.equal(await p.locator('[data-inv-no-so]').count(),0);
 await total('inv',/29,900\.00/);
 await p.waitForTimeout(400);assert.equal(await form('inv').locator('.st-tools').count(),0,'no list toolbar inside the form');
 await p.selectOption('#app select[onchange^="pickDoc"]','');await form('dinv').waitFor();
 assert.equal(await p.locator('#app form.es-form').count(),1,'back to no order');
 await p.selectOption('#app select[data-inv-so]','so1');await form('inv').waitFor();
 await form('inv').locator('button[value=draft]').click();await p.waitForFunction(()=>S.invoiceDrafts.length===1);await settle();
 assert.equal(await p.locator('#app form.es-form').count(),0);
 await p.evaluate(()=>editInvDraft(S.invoiceDrafts[0].id));await form('inv').waitFor();
 assert.match(await form('inv').locator('h1').innerText(),/Edit invoice draft/);
 await form('inv').locator('button[onclick="toggleNew(\'inv\')"]').click();
 assert.equal(await p.locator('#app form.es-form').count(),0,'discard closes');

 await open();await fill();await form('dinv').locator('button[value=draft]').click();await p.waitForFunction(()=>S.directInvoiceDrafts.length===1);await settle();
 await p.evaluate(()=>editDirectInvDraft(S.directInvoiceDrafts[0].id));await form('dinv').waitFor();
 assert.equal(await form('dinv').locator('.lp').first().inputValue(),'500');
 await form('dinv').locator('button[onclick="toggleNew(\'dinv\')"]').click();
 assert.equal(await p.locator('#app form.es-form').count(),0);

 await p.evaluate(()=>go('cnl','accounting'));
 await p.getByRole('button',{name:'New',exact:true}).click();
 const id=await p.evaluate(()=>S.invoices[0].id);await p.selectOption('[data-cn-invoice]',id);
 await p.locator('#cnWindow[data-inv-id] [name=date]').waitFor();
 assert.deepEqual(errors,[]);
 console.log('PASS one New invoice screen: posts without a sales order, optional order with notice, drafts reopen, discard closes; Credit notes New opens the existing window');
 }finally{await b.close();await new Promise(r=>server.close(r));fs.rmSync(process.env.DATA_DIR,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
