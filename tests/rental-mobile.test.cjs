'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-design-'));
process.env.DATA_DIR=dir;process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const password='Local-test-Password-1234';
 const api=async(p,body,cookie)=>{const r=await fetch(url+'/api/'+p,{method:p==='data'?'PUT':'POST',headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});return {status:r.status,cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const admin=await api('setup',{username:'admin',name:'Finance Administrator',password});assert.equal(admin.status,200);
 const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
 seed.customers=[{id:'demo-customer',name:'Example Contracting Co.',terms:30}];seed.suppliers=[{id:'demo-supplier',name:'Example Equipment Supplier',terms:30}];
 assert.equal((await api('data',{baseRev:0,data:seed},admin.cookie)).status,200);
 const out=process.env.UI_OUTPUT||path.join(dir,'screenshots');fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--disable-background-networking','--disable-sync','--no-first-run','--disable-default-apps']});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
 await page.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.locator('input[name=username]').fill('admin');await page.locator('input[name=password]').fill(password);await page.locator('#submit').click();await page.waitForSelector('#clUser',{timeout:20000});

 const cid=await page.evaluate(()=>{
  const unit=addUnit({code:'CR-150-70',category:'Bulldozer',hourRate:75});
  const contract=addContract({customerId:'demo-customer',startDate:today()});
  addContractUnit(contract.id,{unitId:unit.id,basis:'hour',rate:75,mobFee:4000});
  go('hbill','rental');return contract.id;
 });
 await page.locator('#app [name=cid]').selectOption(cid);
 const text=()=>page.locator('.rentalPreview').innerText();
 assert.match(await text(),/4,600.00/);
 assert.equal(await page.locator('.rentalPreview button:disabled').count(),1);
 await page.locator('[name=includeMob]').uncheck();
 assert.doesNotMatch(await text(),/4,600.00/);
 await page.getByRole('button',{name:'Undo',exact:true}).click();
 assert.match(await text(),/4,600.00/);
 for(const width of [320,360,390,430,768,1440]){
  await page.setViewportSize({width,height:844});
  for(const route of ['fleet','contracts','logs','hbill']){
   await page.evaluate(v=>go(v),route);
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),route+' overflow '+width);
   if(width===360||width===1440)await page.screenshot({path:path.join(out,route+width+'.png')});
  }
 }
 await page.getByRole('button',{name:'Reset',exact:true}).click();
 assert.equal(await page.locator('#app [name=cid]').inputValue(),'');
 await page.evaluate(()=>go('contracts','rental'));
 await page.locator('#app .record-entry').first().click();
 const editor=page.locator('#app .rateEditor');
 await editor.locator('summary').click();
 await editor.locator('[name=mobFee]').fill('3000');
 await editor.locator('button[type=reset]').click();
 assert.equal(await editor.locator('[name=mobFee]').inputValue(),'4000');
 await editor.locator('summary').click();
 await editor.locator('[name=mobFee]').fill('3000');
 await editor.locator('button:not([type=reset])').click();
 await page.locator('[data-contract]').click();
 assert.match(await text(),/3,450.00/);
 await page.evaluate(()=>{S.contracts[0].units[0].mobBilled=true;go('contracts','rental')});
 await page.locator('#app .record-entry').first().click();
 assert.equal(await editor.count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS transport toggle, undo, reset and rental layout at six widths');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
