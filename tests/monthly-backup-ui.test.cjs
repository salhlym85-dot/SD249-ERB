'use strict';
// The feature is intentionally gate-disabled until the administrator's recipient
// and a staged recovery have been verified. Actual Chromium, isolated company.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-monthly-ui-'));
process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server'),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 try{
  const baseURL='http://127.0.0.1:'+server.address().port,headers={'X-ERP':'1'},password='Monthly-UI-Test-Only-2026';
  const p=await browser.newPage({baseURL,viewport:{width:1440,height:900}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
  assert.ok((await p.request.post('/api/setup',{headers,data:{username:'admin',password}})).ok());
  assert.ok((await p.request.put('/api/data',{headers,data:{baseRev:0,data:require('../seed/empty-company.json')}})).ok());
  assert.ok((await p.request.post('/api/users',{headers,data:{username:'reader',name:'Settings reader',password,role:'custom',permissions:{settings:'read'}}})).ok());
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.user&&typeof VIEWS!=='undefined');
  await p.evaluate(()=>go('set'));
  for(const lang of ['en','ar']){
   if(await p.evaluate(()=>document.documentElement.lang)!==lang)await p.locator('#erpLanguage').click();
   await p.waitForFunction(l=>document.documentElement.lang===l,lang);
   await p.setViewportSize({width:lang==='en'?1440:360,height:900});
   const tab=p.locator('.stl-tab[data-stl=data]');if(!await tab.isVisible())await p.locator('.stl-directory-toggle').click();
   await tab.click();
   const panel=p.locator('section').filter({has:p.locator('[data-monthly-status-button]')}).last();
   await panel.locator('[data-monthly-backup-output]').getByText(lang==='ar'?/التفعيل محظور/:/Activation is blocked/).waitFor();
   assert.equal(await p.locator('[data-monthly-status-button]').count(),1);
   assert.equal(await panel.locator('form,textarea,input').count(),0,'no enrollment fields while gate disabled');
   assert.equal(await p.locator('a[href="api/archive"]').count(),1,'existing JSON export retained');
   assert.equal(await p.locator('[onclick*="ivuBackup"]').count(),1,'existing attachment backup retained');
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false,'no clipping in mobile');
   assert.match(await panel.locator('h4').innerText(),lang==='ar'?/النسخ الاحتياطي الشهري المشفر/:/Monthly encrypted backup/);
  }
  const r=await browser.newPage({baseURL,viewport:{width:360,height:900}});
  r.on('pageerror',e=>errors.push(e.message));
  assert.ok((await r.request.post('/api/login',{headers,data:{username:'reader',password}})).ok());
  assert.equal((await r.request.get('/api/monthly-backup/status',{headers})).status(),403);
  await r.goto('/');await r.waitForFunction(()=>window.ERPCloud?.state?.user&&typeof VIEWS!=='undefined');await r.evaluate(()=>go('set'));
  if(!await r.locator('.stl-tab[data-stl=all]').isVisible())await r.locator('.stl-directory-toggle').click();
  await r.locator('.stl-tab[data-stl=all]').click();
  assert.equal(await r.locator('[data-monthly-status-button],a[href="api/archive"]').count(),0,'restricted role never sees backup controls');
  assert.deepEqual(errors,[]);
  console.log('PASS admin-only monthly backup card, gate-disabled status, Arabic phone layout, and existing manual controls kept; no data mutation or activation');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
