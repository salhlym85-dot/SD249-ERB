'use strict';
/* Owner (30 Dec 2026): settings were one long page of thirteen cards. A side menu of groups shows one group at a time;
   every card has its group (none left in "Other"), "All settings" shows everything, Arabic and phone widths work. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'settings-layout-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:1000}});const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
 const ready=()=>p.waitForFunction(()=>window.ERPCloud?.state?.user&&typeof VIEWS!=='undefined');
 try{
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await ready();await p.evaluate(()=>go('set'));
  const tabs=await p.locator('#app .stl-tab').evaluateAll(x=>x.map(b=>b.dataset.stl));
  assert.deepEqual(tabs,['company','access','accounting','einvoice','templates','data','all'],'groups, nothing left in Other');
  assert.equal(await p.locator('#app .stl-tab.on').getAttribute('data-stl'),'company');
  assert.ok(await p.locator('#app form[onsubmit*="saveCompany("]').count(),'company profile in the first group');
  assert.equal(await p.locator('#app #year-archive').count(),0,'other groups are not shown');
  await p.locator('#app .stl-tab[data-stl=data]').click();
  assert.ok(await p.locator('#app #year-archive').count());assert.equal(await p.locator('#app form[onsubmit*="saveCompany("]').count(),0);
  await p.locator('#app .stl-tab[data-stl=all]').click();
  const all=await p.locator('#app .stl-body > .card').count();assert.ok(all>=12,'all cards on one page: '+all);
  assert.equal(await p.locator('#app .workspace-outline').count(),0,'no second jump list');
  console.log('PASS settings groups: one at a time, all on one page, every card in a group');
  // Arabic on a phone: the menu turns into a row of chips; no sideways scroll.
  const m=await (await b.newContext({baseURL:base,viewport:{width:390,height:800}})).newPage();
  await m.goto('/');await m.locator('input[name=username]').fill('faisal');await m.locator('input[name=password]').fill(password);await m.locator('#submit').click();
  await m.waitForFunction(()=>window.ERPCloud?.state?.user&&typeof VIEWS!=='undefined');
  await m.evaluate(()=>{localStorage.setItem('sumou-erp-language','ar');});await m.reload();await m.waitForFunction(()=>window.ERPCloud?.state?.user&&typeof VIEWS!=='undefined');
  await m.evaluate(()=>go('set'));
  assert.match(await m.locator('#app .stl-tab.on').innerText(),/الشركة/);
  assert.ok(await m.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no sideways scroll on a phone');
  console.log('PASS Arabic and phone width');
  assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
