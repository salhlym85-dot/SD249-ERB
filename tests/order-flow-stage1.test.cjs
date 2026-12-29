'use strict';
/* Sales, purchase and invoice update (24 Dec 2026), stage 1: design file linked last, Orders menu with Sales Orders
   in the purchase order (Quotations, Sales Orders, Deliveries, Timesheets, To Invoice) and Sales Team, no Customer POs tab, no Vendor bills tab in Purchase, dashboard rows open the order without
   buttons, "Back to sales order" on a document opened from the order (gone after a menu click), Arabic phone. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'order-flow-1-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 async function session(viewport={width:1440,height:1000}){const ctx=await b.newContext({baseURL:base,viewport}),p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());return p;}
 try{
  const p=await session();
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
  seed.customers=[{id:'c1',name:'Al-Robaya Company',terms:30,vatNo:'310000000000003'}];
  seed.settings={...seed.settings,g1:{deliveredOnly:false,receivedOnly:false,allowDirectSO:true,allowDirectInvoice:true}};
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  const so=await p.evaluate(()=>{const d0=today();const c=createCustomerPO({customerId:'c1',custPoNo:'EXT-1',date:d0,validFrom:d0,kind:'service',lines:[{desc:'Consulting',account:'4100',cat:'S',unit:'EA',qty:2,price:500}],acceptTerms:'yes'});c.status='confirmed';
   const s=createSalesOrder({cpoId:c.id,date:d0});s.status='confirmed';save();return {id:s.id,no:s.no};});
  // Design file is the last stylesheet.
  // Design file is the last stylesheet (served with a release token for browser caching).
  assert.equal(await p.evaluate(()=>[...document.querySelectorAll('link[rel=stylesheet]')].at(-1).getAttribute('href').split('?')[0]),'css/sumou-design.css');
  assert.equal(await p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--brand').trim()),'#0b2342');
  // Menus.
  await p.evaluate(()=>go('sdash','sales'));
  const menu=(await p.locator('#nav .menu > button, #nav .menu .ddtop').allInnerTexts()).map(t=>t.replace(/\s+/g,' ').replace(' ↗','').replace('📦 ','').trim());
  assert.ok(!menu.includes('Customer POs'),'no Customer POs tab: '+menu.join(', '));
  assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('#nav .so-orders-dd .acc-menu-item span:nth-child(2)')].map(x=>x.textContent.trim())),['Quotations','Sales Orders','Deliveries','Timesheets','To Invoice','Credit Notes']);
  await p.evaluate(()=>go('pdash','purchase'));
  assert.doesNotMatch(await p.locator('#nav').innerText(),/Vendor bills/,'no Vendor bills tab in Purchase');
  // Dashboard: no row buttons; the row opens the order.
  await p.evaluate(()=>go('sdash','sales'));
  assert.equal(await p.locator('#app [data-db-recent=sales] tbody button').count(),0);
  await p.locator(`#app [data-db-recent=sales] tr[data-so="${so.id}"]`).click();
  assert.deepEqual(await p.evaluate(()=>[view,soUi.open]),['so',so.id]);
  // A document opened from the order shows the way back.
  await p.evaluate(()=>{createInvoice({soId:soUi.open,date:today()});save();});
  await p.evaluate(()=>render());
  await p.evaluate(()=>{soUi.tab='related';render();});
  await p.locator('#so-rel-inv button').first().click();await p.waitForTimeout(150);
  assert.notEqual(await p.evaluate(()=>view),'so');
  // The Back button returns to the order with its tab (one button on every screen, 27 Dec 2026).
  const back=p.locator('#app [data-back]');await back.waitFor();assert.equal(await back.count(),1);
  if(OUT)await p.screenshot({path:path.join(OUT,'back-to-order.png')});
  await back.click();assert.deepEqual(await p.evaluate(()=>[view,soUi.open,soUi.tab]),['so',so.id,'related']);
  await back.click();assert.equal(await p.evaluate(()=>view),'sdash','then the screen before it');
  // The module name in the path opens the first screen of the module.
  await p.evaluate(()=>go('qt','sales'));await p.locator('.workspace-crumb .crumb-link',{hasText:'Sales'}).click();assert.equal(await p.evaluate(()=>view),'sdash');
  // A form that was saved is skipped.
  await p.evaluate(()=>go('sact','sales'));await p.locator('[data-sa-new]').click();await p.locator('#saForm [name=type]').selectOption('task');await p.locator('#saForm [name=subject]').fill('Call back');await p.locator('#saForm button[type=submit]').click();
  await p.locator('#app .od-title h1').waitFor();await back.click();assert.deepEqual(await p.evaluate(()=>[view,!!saForm,avState('sact').open]),['sact',false,'']);
  // Arabic phone.
  const m=await session({width:390,height:800});assert.ok((await m.request.fetch('/api/login',{method:'POST',data:{username:'faisal',password},headers:{'X-ERP':'1'}})).ok());await m.goto('/');await m.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await m.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await m.reload();await m.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  for(const [v,a] of [['sdash','sales'],['so','sales'],['pdash','purchase'],['dash','accounting']]){await m.evaluate(([v,a])=>go(v,a),[v,a]);await m.waitForTimeout(100);
   assert.ok(await m.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),v+' no sideways scroll on an Arabic phone');}
  await m.evaluate(id=>{go('so','sales');soOpen(id);},so.id);await m.waitForTimeout(100);
  assert.ok(await m.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'open order on an Arabic phone');
  if(OUT)await m.screenshot({path:path.join(OUT,'so-phone-ar.png'),fullPage:true});
  assert.deepEqual(errors,[]);
  console.log('PASS stage 1: design file, menus, dashboard rows, back to sales order, Arabic phone');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
