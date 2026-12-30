'use strict';
/* Payment Request Form per the Developer Handover (Part B section 12 and Part C): approval rights per user set by an
   administrator; the creator picks the checker, Approver 1 and Approver 2 from users holding those rights; strictly in
   order and only the named person acts; return for correction restarts the approvals; the creator changes a person on
   a step not yet done with a written reason; the old route keeps working for earlier requests. */
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-prf-named-'));
process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');
(async()=>{
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
 try{
  const errors=[],password='UI-test-Sumou-2026',OUT=process.env.UI_OUTPUT||'';
  async function actor(username,admin=false){
   const page=await browser.newPage({baseURL:base,viewport:{width:1280,height:900}});
   page.setDefaultTimeout(12000);
   page.on('pageerror',e=>errors.push(e.message));
   page.on('dialog',async d=>{if(d.type()!=='confirm')errors.push(d.message());await d.accept()});
   const call=async(route,data,method='POST')=>{const r=await page.request.fetch('/api/'+route,{method,data,headers:{'X-ERP':'1'}});return {status:r.status(),body:await r.json().catch(()=>({}))};};
   const api=async(route,data,method='POST')=>{const r=await call(route,data,method);assert.ok(r.status<300,route+' '+r.status+' '+JSON.stringify(r.body));return r.body;};
   await api(admin?'setup':'login',{username,password});
   return {page,api,call,open:async()=>{await page.goto('/');await page.locator('#reqOpen').click();await page.waitForSelector('section#requestsPanel');}};
  }
  const mgr=await actor('manager',true);
  const seed=require('../seed/empty-company.json');
  await mgr.api('data',{baseRev:0,data:{...seed,suppliers:[{id:'S1',name:'Sudhir Rental Equipment Company'}],journal:[],payments:[]}},'PUT');
  const people={accountant:'Accountant',chk:'Checker',ap1:'Approver One',ap1b:'Approver Alternate',ap2:'Approver Two',cashier:'Cashier'};
  for(const [username,name] of Object.entries(people))await mgr.api('users',{username,name,role:'viewer',password});
  const a={};for(const u of Object.keys(people))a[u]=await actor(u);
  const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a7sAAAAASUVORK5CYII=';

  // 1. Approval rights: three ticks per user, edited only by an administrator.
  assert.equal((await a.chk.call('requests',{action:'rights',rights:{chk:{check:true}}})).status,403,'only an administrator edits rights');
  await mgr.open();
  await mgr.page.click('.rqAdmin summary');
  for(const [u,k] of [['chk','check'],['ap1','approve1'],['ap1b','approve1'],['ap2','approve2']])await mgr.page.locator(`input[data-user="${u}"][data-right="${k}"]`).check();
  await mgr.page.locator('[data-action=rights] button').click();
  await mgr.page.waitForSelector('section#requestsPanel');
  const rights=(await a.accountant.api('requests',undefined,'GET')).rights;
  assert.deepEqual(rights.ap1,{check:false,approve1:true,approve2:false});
  assert.deepEqual(rights.chk,{check:true,approve1:false,approve2:false});
  console.log('PASS approval rights per user, set by the administrator');

  // Approvers who are not administrators can save their own signature.
  for(const u of ['ap1','ap1b','ap2'])await a[u].api('requests',{action:'signature',image});
  assert.equal((await a.cashier.call('requests',{action:'signature',image})).status,403);

  // 2. Server rules for the chosen people.
  const base_={action:'create',kind:'Payment',amount:13800,net:12000,vat:15,date:'2026-12-20',requiredBy:'2026-12-30',payee:'Sudhir Rental Equipment Company',payeeType:'Supplier',account:'1000',method:'Cash',officer:'cashier',detail:'Manlift 46m hire – December',priority:'Normal'};
  const bad=async(extra,re)=>{const r=await a.accountant.call('requests',{...base_,...extra});assert.equal(r.status,409,JSON.stringify(r.body));assert.match(r.body.error,re);};
  await bad({checker:'chk',approver1:'ap1',approver2:'ap1'},/approval rights|three different/);
  await bad({checker:'chk',approver1:'ap1',approver2:'cashier'},/approval rights/);
  await bad({checker:'chk',approver1:'ap1b',approver2:'ap2',officer:'ap2'},/payment officer/);
  console.log('PASS rules: rights required, three different people, officer excluded');

  // 3. The accountant creates the request and picks the people.
  const ac=a.accountant;await ac.open();
  await ac.page.click('#rqNew summary');
  const f=ac.page.locator('#rqNew form');
  await f.locator('#rqChoice').selectOption('Payment');
  await f.locator('[name=officer]').selectOption('cashier');await f.locator('[name=method]').selectOption('Cash');
  // Match the fixed business-date fixture instead of the wall clock. The
  // previous test stopped working on 31 Dec when today's default exceeded
  // the fixed required-by date. Preserve and explicitly test date validation.
  await f.locator('[name=date]').fill(base_.date);
  await f.locator('[name=requiredBy]').fill('2026-12-19');
  assert.equal(await f.locator('[name=requiredBy]').evaluate(e=>e.validity.rangeUnderflow),true);
  await f.locator('[name=requiredBy]').fill(base_.requiredBy);
  assert.equal(await f.locator('[name=requiredBy]').evaluate(e=>e.validity.valid),true);
  for(const [name,value] of Object.entries({payee:'Sudhir Rental Equipment Company',bill:'PO-2026/12-0007',net:'12000',requiredBy:'2026-12-30',account:'1000',detail:'Two manlifts for KJO, as per PO'}))await f.locator('[name='+name+']').fill(value);
  assert.deepEqual(await f.locator('[name=approver1] option').allInnerTexts(),['—','Approver One','Approver Alternate']);
  await f.locator('[name=checker]').selectOption('chk');await f.locator('[name=approver1]').selectOption('ap1');await f.locator('[name=approver2]').selectOption('ap2');
  if(OUT)await ac.page.screenshot({path:path.join(OUT,'prf-new.png'),fullPage:true});
  await f.locator('button:not([type=reset])').click();
  await ac.page.waitForSelector('article[data-status=checking]');
  const id=(await ac.api('requests',undefined,'GET')).rows.at(-1).id;
  console.log('PASS the creator picks checker, approver 1 and approver 2');

  // 4. Strictly in order; only the named person acts.
  assert.equal((await a.ap1.call('requests',{action:'approve',id})).status,403,'approver 1 waits for the checker');
  assert.equal((await mgr.call('requests',{action:'check',id})).status,403,'an administrator cannot act on a named step');
  await a.chk.open();await a.chk.page.click('[data-do=check]');await a.chk.page.click('#rqDecision [type=submit]');
  await a.chk.page.waitForSelector('#rqList');
  assert.equal((await a.ap2.call('requests',{action:'approve',id})).status,403,'approver 2 waits for approver 1');
  assert.equal((await (await a.ap1.page.request.fetch('/api/requests?summary=1',{headers:{'X-ERP':'1'}})).json()).pending,1,'approver 1 sees it in the bell count');

  // 5. Return for correction restarts the approvals.
  await a.ap1.open();await a.ap1.page.click('[data-do=detail]');
  assert.match(await a.ap1.page.locator('#rqDetail .rqSteps').innerText(),/Checked[\s\S]*Checker[\s\S]*Approval 1[\s\S]*Approver One[\s\S]*Approval 2[\s\S]*Approver Two/);
  if(OUT)await a.ap1.page.screenshot({path:path.join(OUT,'prf-approver1.png'),fullPage:true});
  await a.ap1.page.click('#rqDetail [data-do=return]');
  await a.ap1.page.locator('#rqDecision textarea:not([name])').fill('Attach the signed PO and correct the amount');
  await a.ap1.page.click('#rqDecision [type=submit]');await a.ap1.page.waitForSelector('#rqList');
  let row=(await ac.api('requests',undefined,'GET')).rows.find(r=>r.id===id);
  assert.equal(row.status,'returned');

  // 6. The creator changes Approver 1 with a reason, then corrects and resubmits.
  await ac.open();
  await ac.page.locator(`article[data-status=returned] [data-do=reassign]`).click();
  await ac.page.locator('#rqDecision [name=step]').selectOption('approver1');
  await ac.page.locator('#rqDecision [name=person]').selectOption('ap1b');
  await ac.page.locator('#rqDecision textarea:not([name])').fill('Approver One is on leave');
  await ac.page.click('#rqDecision [type=submit]');await ac.page.waitForSelector('article[data-status=returned]');
  await ac.page.locator(`article[data-status=returned] [data-do=resubmit]`).click();
  await ac.page.locator('#rqDecision [name=net]').fill('11000');
  await ac.page.click('#rqDecision [type=submit]');await ac.page.waitForSelector('article[data-status=checking]');
  row=(await ac.api('requests',undefined,'GET')).rows.find(r=>r.id===id);
  assert.deepEqual([row.status,row.approver1,row.amount],['checking','ap1b',12650]);
  const change=row.events.find(e=>e.action==='reassign');
  assert.deepEqual([change.step,change.from,change.to,change.reference],['approver1','ap1','ap1b','Approver One is on leave']);
  console.log('PASS return for correction, change of approver with reason, resubmission');

  // 7. Approvals again from the start, then payment can be recorded.
  await a.chk.api('requests',{action:'check',id});
  assert.equal((await a.ap1.call('requests',{action:'approve',id})).status,403,'the replaced approver can no longer act');
  await a.ap1b.api('requests',{action:'approve',id});
  assert.equal((await a.ap1b.call('requests',{action:'approve',id})).status,403,'nobody acts twice');
  await a.ap2.api('requests',{action:'approve',id});
  row=(await ac.api('requests',undefined,'GET')).rows.find(r=>r.id===id);
  assert.equal(row.status,'approved');
  await a.cashier.open();await a.cashier.page.locator('[data-scope=ready]').click();
  await a.cashier.page.waitForSelector('article[data-status=approved] [data-do=complete]');
  console.log('PASS checker → approver 1 → approver 2 in order; ready to pay');

  // 8. Rejection needs a reason and ends the request.
  const second=await a.accountant.api('requests',{...base_,checker:'chk',approver1:'ap1',approver2:'ap2'});
  assert.equal((await a.chk.call('requests',{action:'reject',id:second.id,reference:''})).status,400);
  await a.chk.api('requests',{action:'reject',id:second.id,reference:'Duplicate of an earlier request'});
  assert.equal((await ac.api('requests',undefined,'GET')).rows.find(r=>r.id===second.id).status,'rejected');
  console.log('PASS rejection with reason');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
