'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-prf-'));
process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');
(async()=>{
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
 try{
  const errors=[],password='UI-test-Sumou-2026';
  async function actor(username,admin=false){
   const page=await browser.newPage({baseURL:base,viewport:{width:390,height:850}});
   page.setDefaultTimeout(12000);
   page.on('pageerror',e=>errors.push(e.message));
   page.on('dialog',async d=>{if(d.type()!=='confirm')errors.push(d.message());await d.accept()});
   const api=async(route,data,method='POST')=>{
    const r=await page.request.fetch('/api/'+route,{method,data,headers:{'X-ERP':'1'}});
    assert.ok(r.ok(),route+' '+r.status());return r.json();
   };
   await api(admin?'setup':'login',{username,password});
   return {page,api,open:async()=>{
    await page.goto('/');
    await page.locator('#reqOpen').click();
    await page.waitForSelector('section#requestsPanel');
   }};
  }
  const mgr=await actor('manager',true);
  await mgr.api('data',{baseRev:0,data:{...require('../seed/empty-company.json'),coa:[...require('../seed/empty-company.json').coa,{code:'1450',name:'Supplier advances',type:'asset'}],suppliers:[{id:'S1',name:'Sample company'}],journal:[],payments:[]}},'PUT');
  for(const username of ['second','checker','author','cashier'])
   await mgr.api('users',{username,name:username,role:username==='second'?'admin':'viewer',password});
  const second=await actor('second'),checker=await actor('checker'),author=await actor('author'),cashier=await actor('cashier');
  const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a7sAAAAASUVORK5CYII=';
  for(const m of [mgr,second])await m.api('requests',{action:'signature',image});
  await mgr.api('discuss/profile/cashier',{version:'',identityNumber:'2000000001'},'PATCH');
  await mgr.open();
  await mgr.page.click('.rqAdmin summary');
  await mgr.page.selectOption('[data-action=checker] select','checker');
  await mgr.page.click('[data-action=checker] button');
  await mgr.page.waitForSelector('.rqAdmin:not([open])');
  await author.open();
  const p=author.page;
  await p.click('#rqNew summary');
  const f=p.locator('#rqNew form');
  await f.locator('#rqChoice').selectOption('__custom');
  await f.locator('[name=kind]').fill('Statement');
  await f.locator('[name=officer]').selectOption('cashier');
  await f.locator('#rqIdentity').filter({hasText:'2000000001'}).waitFor();
  assert.match(await f.locator('#rqIdentity').innerText(),/cashier/);
  await f.locator('#rqChoice').selectOption('Payment');
  assert.equal(await f.locator('#rqIdentity').innerText(),'');
  await f.locator('[name=officer]').selectOption('cashier');
  await f.locator('[name=method]').selectOption('Cash');
  for(const [name,value] of Object.entries({payee:'Sample company',net:'85000',requiredBy:'2035-01-01',account:'1000',detail:'Monthly hire'}))
   await f.locator('[name='+name+']').fill(value);
  assert.equal(await f.locator('[name=amount]').inputValue(),'97750.00');
  await f.locator('button:not([type=reset])').click();
  await p.waitForSelector('article[data-status=checking]');
  await checker.open();
  await checker.page.click('[data-do=check]');
  await checker.page.click('#rqDecision [type=submit]');
  await checker.page.waitForSelector('#rqList .rqEmpty');
  await mgr.page.click('[data-do=reload]');
  await mgr.page.click('[data-do=approve]');
  await mgr.page.waitForSelector('article[data-status=second]');
  const voucher={baseRev:1,changes:{journal:[{id:'PAY-1',date:'2035-01-01',source:'PAY',lines:[{account:'1450',debit:97750,credit:0,partner:'S1'},{account:'1000',credit:97750,debit:0}]}],payments:[{id:'PAY-1',no:'PAY-1',requestNo:'PRF-'+new Date().toISOString().slice(0,4)+'-000001',jeId:'PAY-1',date:'2035-01-01',account:'1000',amount:97750,advance:97750,partnerId:'S1',kind:'out',allocations:[]}]},remove:[]};
  await assert.rejects(mgr.api('data',voucher,'PATCH'),/422/);
  await cashier.open();
  await cashier.page.waitForSelector('#rqList .rqEmpty');
  await second.open();
  await second.page.click('[data-do=detail]');
  await second.page.waitForSelector('#rqDetail .rqSteps li[data-state=current]');
  await second.page.click('#rqDetail [data-do=approve]');
  await second.page.waitForSelector('article[data-status=approved]');
  await mgr.api('data',voucher,'PATCH');
  await cashier.page.click('[data-do=reload]');
  await cashier.page.click('[data-do=preview]');
  await cashier.page.waitForSelector('dialog section figure img');
  assert.equal(await cashier.page.locator('dialog section figure').count(),2);
  await cashier.page.keyboard.press('Escape');
  await cashier.page.click('[data-do=complete]');
  await cashier.page.fill('#rqDecision [name=voucher]','PAY-1');
  await cashier.page.fill('#rqDecision textarea','TEST-REFERENCE');
  await cashier.page.fill('#rqDecision input[type=date]','2035-01-01');
  await cashier.page.click('#rqDecision [type=submit]');
  await cashier.page.waitForSelector('article[data-status=completed]');
  await cashier.page.click('article[data-status=completed] [data-do=detail]');
  await cashier.page.locator('#rqDetail .rqPaid').filter({hasText:'TEST-REFERENCE'}).waitFor();
  assert.equal(await cashier.page.locator('#rqDetail .rqSteps li[data-state=done]').count(),5);
  await cashier.page.click('[data-do=list]');
  const cancelled=await author.api('requests',{action:'create',kind:'Payment',amount:100,net:100,vat:0,date:'2035-01-01',requiredBy:'2035-01-02',payee:'Cancel test',account:'1000',method:'Cash',officer:'cashier',detail:'Cancel'});
  await author.page.click('[data-do=reload]');
  await author.page.click('[data-do=cancel][data-id="'+cancelled.id+'"]');
  await author.page.click('#rqDecision [type=submit]');
  await author.page.waitForSelector('article[data-status=cancelled]');
  const service=await author.api('requests',{action:'create',kind:'Statement',detail:'Summary',officer:'cashier'});
  await mgr.api('requests',{action:'approve',id:service.id});
  for(const actor of [author,mgr,cashier]){
   await actor.page.click('[data-do=reload]');
   await actor.page.locator('article[data-status=approved] [data-do=preview]').click();
   await actor.page.locator('dialog[open] section bdi').filter({hasText:'2000000001'}).waitFor();
   await actor.page.keyboard.press('Escape');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS five separate sessions, checker routing, two manager approvals, privacy, payment completion, cancellation');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
