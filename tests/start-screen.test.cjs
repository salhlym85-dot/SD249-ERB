'use strict';
/* Start screen (owner's report, 24 Dec 2026): signing in and reloading open the SUMOU workspace home. The link back
   from user management (/?workspace=settings) opens Settings once, then the address is cleaned so a reload goes home. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'start-screen-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 try{
  const p=await (await b.newContext({baseURL:base})).newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password:'UI-test-Sumou-2026'},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  const state=async()=>{await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');await p.waitForTimeout(300);return p.evaluate(()=>({view,url:location.pathname+location.search}));};
  await p.goto('/');assert.deepEqual(await state(),{view:'home',url:'/'},'sign-in opens home');
  await p.reload();assert.deepEqual(await state(),{view:'home',url:'/'},'reload opens home');
  await p.goto('/?workspace=settings');assert.deepEqual(await state(),{view:'set',url:'/'},'the settings link opens Settings and is cleaned from the address');
  await p.reload();assert.deepEqual(await state(),{view:'home',url:'/'},'a reload after it opens home');
  await p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await p.reload();assert.equal((await state()).view,'home','Arabic reload opens home');
  assert.deepEqual(errors,[]);
  console.log('PASS start screen: sign-in and reload open home; the settings link opens Settings once');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
