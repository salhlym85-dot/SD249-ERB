
'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-workspace-nav-'));
process.env.DATA_DIR=dir;process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const password='Local-test-Password-1234';
 const api=async(p,body,cookie,method='POST')=>{const r=await fetch(url+'/api/'+p,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const admin=await api('setup',{username:'admin',name:'Finance Administrator',password});assert.equal(admin.status,200);
 const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
 assert.equal((await api('data',{baseRev:0,data:seed},admin.cookie,'PUT')).status,200);
 for(const [username,permissions] of [['salesuser',{sales:'read'}],['purchaseuser',{purchase:'read'}],['settingsuser',{settings:'read'}]])
  assert.equal((await api('users',{username,name:username,password,role:'custom',permissions},admin.cookie)).status,200);
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--disable-background-networking']});
 try{
 const login=async username=>{const page=await browser.newPage({viewport:{width:1440,height:900}});await page.goto(url);await page.locator('input[name=username]').fill(username);await page.locator('input[name=password]').fill(password);await page.locator('#submit').click();await page.waitForSelector('#clUser',{timeout:20000});await page.waitForFunction(()=>document.querySelector('#nav .appname'));return page;};
 const page=await login('admin'),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const home=async p=>{
  await p.waitForSelector('#app .workspace-home .tile',{timeout:6000});
  assert.equal(await p.evaluate(()=>view),'home');
  assert.equal(await p.locator('#app .launcher-heading h2').evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)');
  assert.equal(await p.locator('#rail [aria-current="page"]').getAttribute('data-module'),'apps');
  assert.equal(await p.locator('#app .close,#launcher .tile').count(),0);
  assert.deepEqual(await p.locator('#app .tile').allTextContents(),await p.locator('#rail [data-module]:not([data-module="apps"]) .rail-label').allTextContents());
 };
 await home(page);
 await page.locator('#app .search').fill('sales');
 assert.equal(await page.locator('#app .tile:visible').count(),1);
 await page.locator('#app .tile:visible').click();
 assert.equal(await page.evaluate(()=>view),'sdash');
 await page.reload();await home(page);
 await page.setViewportSize({width:390,height:844});
 await page.locator('#erpLanguage').click();
 await page.waitForSelector('html[dir=rtl] .workspace-home');
 await home(page);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.locator('#app .tile[onclick*="accounting"]').click();
 assert.equal(await page.evaluate(()=>view),'dash');
 await page.locator('#erpLanguage').click();
 await page.waitForSelector('html[dir=ltr] #nav .acc-appname');
 await page.setViewportSize({width:1440,height:900});
 console.log('PASS home, search, sales, reload, Arabic phone, accounting and language route');
 const app=()=>page.locator('#nav .appname').innerText();
 const menu=()=>page.locator('#nav .menu').innerText();
 const open=async k=>{await page.locator('#rail button[onclick="openApp(\''+k+'\')"]').click();};
 const check=async(k,expected)=>{assert.equal(await app(),expected,k);assert.equal(await page.evaluate(()=>appOfView(view)),k);};
 await open('settings');await check('settings','Settings');assert.match(await menu(),/Company & data/);assert.match(await menu(),/Users & permissions/);assert.doesNotMatch(await menu(),/Quotations|Payroll|Trial Balance|Customer POs/);
 assert.equal(await page.locator('#clUser a').count(),0);
 // The users page opens inside Settings with the system around it (31 Dec 2026).
 await page.locator('#nav .st-settings-users').click();await page.frameLocator('#app iframe[data-stl-users]').locator('#tabs button[data-tab="users"]').waitFor();
 assert.equal(await page.locator('#nav .appname').count(),1,'menus stay');
 await page.locator('#app .stl-body button',{hasText:'Back to settings'}).click();await page.waitForSelector('#nav .appname');await check('settings','Settings');
 await open('sales');await check('sales','Sales');assert.match(await menu(),/Orders/);assert.doesNotMatch(await menu(),/Customer POs/);assert.match(await menu(),/Profit by Order & Project/);assert.doesNotMatch(await menu(),/Users & permissions|Payroll|Import data/);
 for(const v of ['parties','inv','items']){await page.evaluate(v=>go(v,'sales'),v);await check('sales','Sales');}
 await open('purchase');await check('purchase','Purchase');
 for(const v of ['bill','parties','payreq']){await page.evaluate(v=>go(v,'purchase'),v);await check('purchase','Purchase');}
 assert.doesNotMatch(await menu(),/Quotations|Payroll|Users & permissions/);
 await open('accounting');await check('accounting','Accounting');assert.doesNotMatch(await menu(),/Quotations|Payroll|Users & permissions|Import data/);
 await page.evaluate(()=>go('inv','accounting'));await check('accounting','Accounting');
 await page.evaluate(()=>go('bill','accounting'));await check('accounting','Accounting');
 await page.evaluate(()=>go('set'));await check('settings','Settings');
 // Real authenticated diagnostics; no fake connection or activation controls.
 await page.evaluate(()=>stlOpen('einvoice'));
 await page.getByRole('button',{name:'Check readiness'}).click();
 await page.waitForFunction(()=>document.querySelector('[data-zatca-readiness]')?.textContent.includes('Developer sandbox'));
 const ready=page.locator('[data-zatca-readiness]');assert.match(await ready.innerText(),/transmission disabled/i);
 assert.match(await ready.innerText(),/Simulation/);assert.match(await ready.innerText(),/Production/);
 await page.getByText('Fiscal history and diagnostics',{exact:true}).click();
 await page.locator('[data-zatca-history-env]').selectOption('simulation');
 await page.getByRole('button',{name:'View fiscal history',exact:true}).click();
 const history=page.locator('[data-zatca-history-output]');
 await history.getByText('Local records: 0 | Customer delivery disabled.',{exact:true}).waitFor();
 assert.match(await history.innerText(),/Local documents/);
 assert.match(await history.innerText(),/Certificate metadata/);
 assert.match(await history.innerText(),/Local audit events/);

 await page.locator('#erpLanguage').click();
 await page.getByRole('button',{name:'فحص الجاهزية'}).click();
 await page.waitForFunction(()=>document.querySelector('[data-zatca-readiness]')?.textContent.includes('بيئة المطور'));
 assert.match(await ready.innerText(),/الإرسال معطل/);
 await page.locator('#erpLanguage').click();
 console.log('PASS authentic bilingual read-only ZATCA diagnostics, isolated environments and no activation');

 await open('hr');await check('hr','HR');assert.match(await menu(),/Payroll/);assert.doesNotMatch(await menu(),/Quotations|Users & permissions|Trial Balance/);
 // Seed diagnostic alerts in the in-memory test data; do not touch production records.
 await page.evaluate(()=>{S.hrNotices=[{id:'test-notice',ack:false,type:'iqama'}];S.journals.push({code:'TEST-MISSING',name:'Test missing',type:'bank',account:'999999999'});});
 const alerts=async(k,hr,fin)=>{await open(k);const text=await page.locator('#app > .banner').allTextContents();assert.equal(text.some(x=>x.includes('Iqama or exit/re-entry')),hr,k+' HR alert');assert.equal(text.some(x=>x.includes('Journal account configuration:')),fin,k+' finance alert');};
 await alerts('hr',true,false);await alerts('accounting',false,false);await page.evaluate(()=>go('jrn','accounting'));assert.match(await page.locator('#app > .banner').allTextContents().then(x=>x.join(' ')),/Journal account configuration/);await page.locator('.notice-dismiss').click();assert.ok(!(await page.locator('#app > .banner').allTextContents()).some(x=>x.includes('Journal account configuration')));await alerts('sales',false,false);await alerts('purchase',false,false);await alerts('settings',false,false);await alerts('rental',false,false);await alerts('calendar',false,false);
 console.log('PASS admin workspace context, shared routes, Settings-only user management, and isolated HR / finance alerts');
 for(const [user,k,label,v] of [['salesuser','sales','Sales','parties'],['purchaseuser','purchase','Purchase','parties'],['settingsuser','settings','Settings','set']]){
  const p=await login(user);await home(p);
  assert.equal(await p.locator('#app .tile[onclick*="accounting"]').count(),0);
  await p.locator('#app .tile[onclick*="'+k+'"]').click();assert.equal(await p.locator('#nav .appname').innerText(),label);
  await p.evaluate(v=>go(v),v);assert.equal(await p.locator('#nav .appname').innerText(),label);
  assert.equal(await p.locator('#nav .st-settings-users').count(),0);
  assert.equal(await p.locator('[data-zatca-readiness]').count(),0);
  assert.ok(!(await p.locator('#clUser').innerText()).includes('Users & permissions'));
  await p.goto(url+'/admin.html');await p.waitForSelector('#tabs button[data-tab="password"]');assert.equal(await p.locator('#tabs button[data-tab="users"]').count(),0);await p.close();
  console.log('PASS restricted '+k+' workspace and admin UI denial');
 }
 assert.deepEqual(errors,[]);await page.close();
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
