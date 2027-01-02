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
 // Sign-in opens the Sumou workspace with the permitted apps (commit 0fc0b61); the accounting dashboard is one click away.
 assert.equal(await page.evaluate(()=>view),'home');
 await page.evaluate(()=>go('dash','accounting'));await page.waitForFunction(()=>view==='dash');
 await page.locator('.ddtop').filter({hasText:'Journals'}).click();
 assert.equal(await page.locator('.dd.is-open').count(),1);
 await page.locator('.acc-nav-button').filter({hasText:'Reports'}).click();
 await page.locator('.rc-home [data-report=tb]').click();
 assert.deepEqual(await page.evaluate(()=>[view,rep.type]),['rep','tb']);await page.locator('#rcFilters button[value=view]').click();console.log('PASS click navigation and menu selection');
 await page.locator('.st-global-search').click();await page.locator('#stCommandInput').fill('Quotations');
 await page.locator('#stCommandInput').press('Enter');assert.equal(await page.evaluate(()=>view),'qt');console.log('PASS keyboard workspace search');
 await page.evaluate(()=>newJournalEntry(''));await page.waitForSelector('.select-lookup-trigger');
 const field=page.locator('select[onchange*="account"]').first();
 const initial=await field.inputValue(), count=await field.locator('option').count();
 const trigger=field.locator('..').locator('.select-lookup-trigger');
 await trigger.click();await page.locator('.select-lookup-pop input').fill('4100');
 assert.equal(await field.inputValue(),initial);assert.equal(await field.locator('option').count(),count);
 await page.locator('.select-lookup-pop input').press('Escape');assert.equal(await field.inputValue(),initial);
 await trigger.click();await page.locator('.select-lookup-pop input').fill('4100');
 await page.locator('.select-lookup-pop input').press('Enter');assert.equal(await field.inputValue(),'4100');
 assert.equal(await field.locator('option').count(),count);console.log('PASS account lookup preserves selection and option list until deliberate selection');
 await page.screenshot({path:path.join(out,'journal-editor.png')});
 await page.evaluate(()=>{jeMode='list';go('qt');toggleNew('qt')});await page.waitForTimeout(100);
 await page.screenshot({path:path.join(out,'quotation-form.png')});
 await page.locator('select[name=customerId]').selectOption('demo-customer');
 await page.locator('#qtL .ld').fill('Test equipment rental');
 await page.locator('#qtL .lq').fill('2');await page.locator('#qtL .lp').fill('100');
 await page.getByRole('button',{name:/^Columns/}).click();await page.getByRole('checkbox',{name:'Account'}).check();await page.locator('#qtL .la').selectOption('4100');await page.locator('form[onsubmit="return saveQT(event)"] [name=payTerms]').selectOption('30D');
 await page.getByRole('button',{name:'+ Add line',exact:true}).click();
 assert.equal(await page.locator('#qtL .line-editor').count(),2);
 await page.locator('#qtL .line-remove').last().click();assert.equal(await page.locator('#qtL .line-editor').count(),1);
 assert.equal(await page.evaluate(()=>readLines('qtL')[0].qty),2);
 await page.locator('button[value=draft]').click();
 await page.waitForFunction(()=>S.quotations.some(q=>q.lines?.some(l=>l.desc==='Test equipment rental'))&&!ERPCloud.state.sending&&!ERPCloud.state.pending);
 const persisted=await page.evaluate(async()=>{const r=await fetch('api/data',{credentials:'same-origin'});return (await r.json()).data});
 assert.equal(persisted.quotations[0].total,230);assert.equal(persisted.journal.length,0);
 console.log('PASS quotation form add/remove, draft save, correct VAT total and no ledger posting');
 await page.evaluate(()=>{ui.newOpen={};go('dash')});
 for(const route of ['dash','financeops','qt','je','hrdash','calendar','coa']){
  await page.evaluate(r=>go(r),route);await page.waitForTimeout(150);await page.screenshot({path:path.join(out,route+'.png')});
 }
 const routes=await page.evaluate(()=>Object.keys(VIEWS));
 const overs=[];
 for(const width of [1440,390,320]){
   await page.setViewportSize({width,height:900});
   for(const route of routes){
     const result=await page.evaluate(async r=>{go(r);await new Promise(res=>requestAnimationFrame(()=>requestAnimationFrame(res)));return {route:r,width:innerWidth,scroll:document.documentElement.scrollWidth,appScroll:document.querySelector('#app').scrollWidth,appWidth:document.querySelector('#app').clientWidth,visible:document.querySelector('#app').textContent.trim().length>0,offenders:[...document.querySelectorAll('#app *')].filter(e=>e.getBoundingClientRect().right>innerWidth+2&&!e.closest('.table-scroll,.stwrap,.st-table-wrap,.crm-board,.gc-card')&&getComputedStyle(e).display!=='none').slice(0,5).map(e=>({tag:e.tagName,cls:e.className.toString().substring(0,80),x:Math.round(e.getBoundingClientRect().right)}))}},route);
     assert.ok(result.visible,route);
     if(result.scroll>width+2)overs.push(result);
   }
   await page.evaluate(()=>{go('qt');ui.newOpen.qt=true;render()});await page.waitForTimeout(100);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'quotation form overflow at '+width);
   console.log('PASS rendering '+routes.length+' screens and open quotation form at '+width+'px');
 }
 console.log('Overflow:',JSON.stringify(overs));
 await page.setViewportSize({width:390,height:844});await page.evaluate(()=>go('dash'));await page.waitForTimeout(150);await page.screenshot({path:path.join(out,'mobile-dashboard.png')});
 await page.evaluate(()=>go('qt'));await page.waitForTimeout(150);await page.screenshot({path:path.join(out,'mobile-quotations.png')});
 await page.evaluate(()=>{go('qt');ui.newOpen.qt=true;render()});await page.waitForTimeout(150);await page.screenshot({path:path.join(out,'mobile-quotation-form.png')});
 await page.setViewportSize({width:1440,height:1000});
 await page.goto(url+'/admin.html');await page.waitForSelector('#users tr');await page.screenshot({path:path.join(out,'admin.png')});
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(100);await page.screenshot({path:path.join(out,'mobile-admin.png')});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'admin mobile overflow');
 await page.locator('#lang').click();assert.equal(await page.locator('html').getAttribute('dir'),'rtl');await page.screenshot({path:path.join(out,'mobile-admin-ar.png')});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'admin RTL mobile overflow');
 console.log('Screenshots:',out);assert.deepEqual(errors,[]);assert.deepEqual(overs,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{server.close();if(process.env.UI_OUTPUT&&path.dirname(dir)===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('sumou-design-')){try{fs.rmSync(dir,{recursive:true,force:true});}catch(err){if(!['EPERM','EACCES','EBUSY'].includes(err.code))throw err;console.warn('Test workspace cleanup unavailable:',err.code);}};});

