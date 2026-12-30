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
  seed.company.bank={...seed.company.bank,accNo:'987654321012345'};
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  assert.equal((await p.request.fetch('/api/users',{method:'POST',data:{username:'readsettings',name:'Read Settings',password,role:'custom',permissions:{settings:'read'}},headers:{'X-ERP':'1'}})).status(),200);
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
  await p.locator('#app .stl-tab[data-stl=company]').click();
  assert.equal(await p.locator('.stl-field-section').count(),4);
  for(const [name,section] of [['nameEn',0],['vatNo',0],['street',1],['bankAccName',2],['fyStart',3]])assert.equal(await p.locator('.stl-field-section').nth(section).locator('[name="'+name+'"]').count(),1);
  const search=p.locator('#stl-search-input');
  await search.fill('987654321012345');assert.equal(await p.locator('[data-stl-result]').count(),0,'no sensitive value indexed');
  await search.fill('IBAN');assert.ok(await p.locator('[data-stl-result]').count());await search.press('ArrowDown');await p.keyboard.press('Enter');
  await p.waitForFunction(()=>document.activeElement?.closest('[data-stl-card]'));
  assert.equal(await p.locator('.stl-tab.on').getAttribute('data-stl'),'company');
  await search.fill('backup');assert.ok(await p.locator('[data-stl-result]').count());await search.press('Escape');assert.equal(await search.inputValue(),'');
  const form=p.locator('form[onsubmit*="saveCompany("]');
  const before=await p.evaluate(()=>S.company.vatNo);
  const priorName=await form.locator('[name=nameEn]').inputValue();await form.locator('[name=nameEn]').fill('Unsaved synthetic edit');
  p.once('dialog',d=>d.dismiss());await p.locator('.stl-tab[data-stl=access]').click();
  assert.equal(await form.locator('[name=nameEn]').inputValue(),'Unsaved synthetic edit','dismiss preserves actual edit');
  p.once('dialog',d=>d.accept());await p.locator('.stl-tab[data-stl=access]').click();await p.locator('.stl-tab[data-stl=company]').click();
  assert.equal(await form.locator('[name=nameEn]').inputValue(),priorName,'explicit discard reloads original');
  await form.locator('[name=vatNo]').fill('111');await form.locator('.actions button').click();
  assert.equal(await p.evaluate(()=>S.company.vatNo),before,'invalid VAT rejected');
  await form.locator('[name=vatNo]').fill('300000000000003');await form.locator('[name=nameEn]').fill('Synthetic Saved Company');
  await form.locator('.actions button').click();await p.waitForFunction(()=>S.company.nameEn==='Synthetic Saved Company'&&!ERPCloud.state.sending&&!ERPCloud.state.pending);
  await p.reload();await ready();await p.evaluate(()=>go('set'));
  assert.equal(await p.locator('form[onsubmit*="saveCompany("] [name=nameEn]').inputValue(),'Synthetic Saved Company');
  console.log('PASS grouped field preservation, search and keyboard, no confidential indexing, unsaved edits confirmation, VAT rejection and server-persisted profile save');

  // Arabic on a phone: the menu turns into a row of chips; no sideways scroll.
  const m=await (await b.newContext({baseURL:base,viewport:{width:390,height:800}})).newPage();
  await m.goto('/');await m.locator('input[name=username]').fill('faisal');await m.locator('input[name=password]').fill(password);await m.locator('#submit').click();
  await m.waitForFunction(()=>window.ERPCloud?.state?.user&&typeof VIEWS!=='undefined');
  await m.evaluate(()=>{localStorage.setItem('sumou-erp-language','ar');});await m.reload();await m.waitForFunction(()=>window.ERPCloud?.state?.user&&typeof VIEWS!=='undefined');
  await m.evaluate(()=>go('set'));
  assert.match(await m.locator('#app .stl-tab.on').innerText(),/الشركة/);
  assert.ok(await m.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no sideways scroll on a phone');
  await m.locator('#stl-search-input').fill('الرقم الضريبي');assert.ok(await m.locator('[data-stl-result]').count(),'Arabic label search');await m.locator('#stl-search-input').press('Escape');
  const toggle=m.locator('.stl-directory-toggle');assert.equal(await toggle.getAttribute('aria-expanded'),'false');assert.equal(await m.locator('.stl-nav').isVisible(),false);
  await m.locator('#stl-search-input').fill('النسخ الاحتياطي');await m.locator('[data-stl-result^=data]').first().click();assert.equal(await m.locator('.stl-body').getAttribute('data-stl-body'),'data');assert.equal(await toggle.getAttribute('aria-expanded'),'false');await toggle.click();assert.equal(await m.locator('.stl-nav').isVisible(),true);
  for(const key of tabs){await m.locator('.stl-tab[data-stl="'+key+'"]').click();assert.ok(await m.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'phone '+key);}
  for(const route of ['sctl','imp']){await m.evaluate(v=>go(v,'settings'),route);assert.ok(await m.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'phone '+route);}
  console.log('PASS Arabic label search and phone width across every setting section plus commercial controls and import');
  const r=await (await b.newContext({baseURL:base,viewport:{width:1440,height:900}})).newPage();
  await r.goto('/');await r.locator('input[name=username]').fill('readsettings');await r.locator('input[name=password]').fill(password);await r.locator('#submit').click();await r.waitForFunction(()=>window.ERPCloud?.state?.user&&ERPCloud.state.lastLocal);await r.evaluate(()=>go('set','settings'));
  assert.equal(await r.locator('.stl-tab[data-stl=einvoice]').count(),0);
  await r.locator('.stl-tab[data-stl=all]').click();
  assert.equal(await r.locator('[data-accounting-reset],a[href="api/archive"],[onclick*="openSecuritySettings"]').count(),0);
  await r.locator('#stl-search-input').fill('ZATCA');
  assert.equal(await r.locator('[data-stl-result^=einvoice]').count(),0);
  assert.equal(await r.evaluate(()=>erpModuleWrite('settings')),false);
  const protectedName=await r.evaluate(()=>S.company.nameEn);
  await r.evaluate(()=>{const form=document.querySelector('form[onsubmit*="saveCompany("]');form.querySelector('[name=nameEn]').value='Unauthorized test';saveCompany({preventDefault(){},target:form});});
  assert.equal(await r.evaluate(()=>S.company.nameEn),protectedName);
  console.log('PASS restricted settings search and panels, read-only save guard');

  assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
