'use strict';
const fs=require('node:fs'), path=require('node:path'), os=require('node:os'), assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-sidebar-test-'));
process.env.DATA_DIR=temp;process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');
const root=path.join(__dirname,'..');
const order=['apps','discuss','calendar','sales','purchase','inventory','accounting','timesheet','hr','rental','settings'];
const colours=['#FFFFFF','#3FD9C4','#55C2FF','#FF7FAE','#BC9CFF','#86A6FF','#5BDD8B','#FF9478','#B5E361','#FFBE45','#AFC2CF'];
const firstRoutes=['discuss','calendar','sdash','pdash','items','dash','logs','hrdash','fleet','set'];
const args=['--disable-background-networking','--disable-component-update','--disable-sync','--disable-default-apps','--disable-extensions','--disable-breakpad','--disable-crash-reporter','--no-first-run','--no-default-browser-check','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'];
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const password='Local-Synthetic-Sidebar-1234';
 async function api(p,method='GET',body,cookie){const r=await fetch(url+'/api/'+p,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 const admin=await api('setup','POST',{username:'admin',name:'Sidebar Test Administrator',password});assert.equal(admin.status,200);
 const seed=JSON.parse(fs.readFileSync(path.join(root,'seed/empty-company.json'),'utf8'));
 assert.equal((await api('data','PUT',{baseRev:0,data:seed},admin.cookie)).status,200);
 for(const [username,permissions] of [['buyer',{purchase:'read'}],['renter',{rental:'read'}],['seller',{sales:'read'}]])assert.equal((await api('users','POST',{username,name:username,password,role:'custom',permissions},admin.cookie)).status,200);
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args});
 const output=process.env.SIDEBAR_TEST_OUTPUT||path.join(temp,'output');fs.mkdirSync(output,{recursive:true});
 const errors=[];
 async function makePage(){const ctx=await browser.newContext({viewport:{width:1440,height:960},deviceScaleFactor:1});await ctx.route('**/*',route=>{const u=new URL(route.request().url());return u.origin===url||['file:','data:','blob:','about:'].includes(u.protocol)?route.continue():route.abort('blockedbyclient')});const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));return p;}
 async function login(username){const p=await makePage();await p.goto(url);await p.locator('input[name=username]').fill(username);await p.locator('input[name=password]').fill(password);await p.locator('#submit').click();await p.waitForSelector('#clUser');await p.waitForSelector('#rail button[data-module]');return p;}
 const rail=(p,k)=>p.locator('#rail button[data-module="'+k+'"]');
 async function selected(p,k){assert.equal(await p.locator('#rail button[aria-current="page"]').count(),1);assert.equal(await p.locator('#rail button.on').count(),1);assert.equal(await p.locator('#rail button[aria-current="page"]').getAttribute('data-module'),k);}
 try{
  const p=await login('admin');
  assert.deepEqual(await p.locator('#rail button').evaluateAll(es=>es.map(e=>e.dataset.module)),order);
  assert.deepEqual(await p.locator('#rail button').evaluateAll(es=>es.map(e=>e.style.getPropertyValue('--accent'))),colours);
  await rail(p,'rental').click();await selected(p,'rental');
  const dimensions=await p.locator('#rail').evaluate(e=>({w:e.offsetWidth,h:e.offsetHeight,bg:getComputedStyle(e).backgroundColor,rect:e.getBoundingClientRect().toJSON(),items:[...e.querySelectorAll('button')].map(x=>({key:x.dataset.module,w:x.offsetWidth,h:x.offsetHeight,icon:x.querySelector('svg').getBoundingClientRect().width,font:getComputedStyle(x).fontSize,line:getComputedStyle(x).lineHeight,weight:getComputedStyle(x).fontWeight,colour:getComputedStyle(x.querySelector('svg')).color,bottom:x.getBoundingClientRect().bottom,overflow:x.querySelector('.rail-label').scrollWidth>x.querySelector('.rail-label').clientWidth})),divider:e.querySelector('.rail-divider').getBoundingClientRect().toJSON()}));
  assert.equal(dimensions.w,96);assert.equal(dimensions.h,960);assert.equal(dimensions.bg,'rgb(11, 35, 66)');
  assert.equal(dimensions.divider.width,56);assert.equal(dimensions.divider.height,1);
  for(const d of dimensions.items){assert.equal(d.w,84,d.key);assert.equal(d.h,d.key==='rental'?82:68,d.key);assert.equal(d.icon,28,d.key);assert.equal(d.font,'12px');assert.equal(d.line,'14px');assert.equal(d.weight,d.key==='rental'?'600':'500');assert.equal(d.overflow,false,d.key);}
  assert.equal(dimensions.items.at(-1).bottom,952);assert.equal(dimensions.items.find(i=>i.key==='rental').colour,'rgb(255, 190, 69)');
  console.log('PASS exact 96/84/68/82/28 pixel dimensions, all colours, label wrapping, Settings bottom and one active item');
  await p.screenshot({path:path.join(output,'sidebar-desktop.png')});
  for(const [i,k] of order.slice(1).entries()){
    await rail(p,k).click();await selected(p,k);assert.equal(await p.evaluate(()=>appOfView(view)),k,k);assert.equal(await p.evaluate(()=>view),firstRoutes[i],k);
    await rail(p,k).focus();await p.keyboard.press('Tab');await p.keyboard.press('Shift+Tab');
    assert.equal(await rail(p,k).evaluate(e=>e.matches(':focus-visible')),true,k);
    assert.equal(await rail(p,k).evaluate(e=>getComputedStyle(e).outlineWidth),'2px');
    await p.keyboard.press('Enter');await selected(p,k);
  }
  await rail(p,'timesheet').click();assert.equal(await p.evaluate(()=>view),'logs');assert.match(await p.locator('#nav .menu').innerText(),/Equipment timesheets/);await p.getByRole('button',{name:'Supplier timesheets',exact:true}).click();assert.equal(await p.evaluate(()=>view),'sts');await selected(p,'timesheet');
  await rail(p,'rental').click();assert.doesNotMatch(await p.locator('#nav .menu').innerText(),/Usage logs|timesheets/i);assert.match(await p.locator('#nav .menu').innerText(),/Fleet & rate cards/);
  await rail(p,'apps').click();await selected(p,'apps');assert.equal(await p.locator('#launcher').isVisible(),true);assert.equal(await rail(p,'apps').isVisible(),true);
  for(const k of order.slice(1)){const tile=p.locator('#launcher .tile[onclick="openApp(\''+k+'\')"]');assert.equal(await tile.locator('svg').evaluate(e=>e.outerHTML),await rail(p,k).locator('svg').evaluate(e=>e.outerHTML));assert.equal(await tile.locator('.ic').evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)');}
  await p.screenshot({path:path.join(output,'sidebar-launcher.png')});
  await p.keyboard.press('Escape');await selected(p,'rental');assert.equal(await p.locator('#launcher').isVisible(),false);
  await rail(p,'apps').click();await p.locator('#launcher .tile[onclick*="accounting"]').click();await selected(p,'accounting');assert.equal(await p.locator('#launcher').isVisible(),false);
  console.log('PASS mouse and keyboard for all modules, shared inline SVGs, Timesheet routing, launcher selection and Escape');
  await p.setViewportSize({width:1440,height:520});assert.ok(await p.locator('#rail').evaluate(e=>e.scrollHeight>e.clientHeight));await rail(p,'settings').click();await selected(p,'settings');assert.ok(await rail(p,'settings').evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight));
  await p.screenshot({path:path.join(output,'sidebar-short.png')});
  await p.emulateMedia({media:'print'});assert.equal(await p.locator('#rail').isVisible(),false);assert.equal(await p.locator('#launcher').isVisible(),false);await p.emulateMedia({media:'screen'});
  await p.setViewportSize({width:390,height:844});await rail(p,'accounting').click();await selected(p,'accounting');assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));assert.ok(await p.locator('#rail').evaluate(e=>e.scrollWidth>e.clientWidth));await p.screenshot({path:path.join(output,'sidebar-mobile.png')});
  await p.context().close();console.log('PASS short-window scroll, print hiding and narrow-screen navigation');
  for(const [username,key,route] of [['buyer','purchase','sts'],['renter','rental','logs'],['seller','sales',null]]){
    const r=await login(username);assert.equal(await rail(r,key).count(),1);assert.equal(await rail(r,'timesheet').count(),route?1:0);
    if(route){await rail(r,'timesheet').click();assert.equal(await r.evaluate(()=>view),route);await selected(r,'timesheet');const text=await r.locator('#nav .menu').innerText();assert.equal(text.includes('Equipment timesheets'),route==='logs');assert.equal(text.includes('Supplier timesheets'),route==='sts');}
    await r.context().close();
  }
  console.log('PASS Timesheet remains restricted to original rental/purchase grants; no extra access for sales-only user');
  const off=await makePage();await off.goto(pathToFileURL(path.join(root,'dist/ERP_single.html')).href);await off.waitForSelector('#rail button[data-module="discuss"]');await rail(off,'discuss').click();await selected(off,'discuss');assert.match(await off.locator('#app').innerText(),/require the company ERP server/);assert.equal(await off.locator('#discRoot').count(),0);assert.equal(await off.evaluate(()=>ERPCloud.active),false);await off.context().close();
  assert.deepEqual(errors,[]);
  const after=(await api('data','GET',undefined,admin.cookie)).body.data;assert.deepEqual(after.supplierTimesheets||[],seed.supplierTimesheets||[]);assert.deepEqual(after.logs,seed.logs);assert.deepEqual(after.journal,seed.journal);assert.deepEqual(after.company,seed.company);
  console.log('PASS standalone offline Discuss notice, no data changes, no browser errors');
 } finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
