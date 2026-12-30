'use strict';
/* Settings > Templates (owner, 30 Dec 2026): six document sections, saves, previews, Arabic and phone width. Isolated server. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'settings-templates-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';let n=0;const check=(v,l)=>{assert.ok(v,l);console.log('PASS '+(++n)+' '+l);};
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 try{
  const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:900}}),p=await ctx.newPage();
  p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',bank:{accName:'Sumou',accNo:'000111',bank:'Sample Bank',iban:'SA-SAMPLE'}};
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof lsBar==='function');
  const open=async()=>{await p.evaluate(()=>{go('set');});await p.waitForTimeout(500);await p.evaluate(()=>stlOpen('templates'));await p.waitForTimeout(300);};
  await open();
  const keys=await p.evaluate(()=>[...document.querySelectorAll('.stl-body [data-settings-template]')].filter(c=>c.offsetParent).map(c=>c.dataset.settingsTemplate).join());
  check(keys==='qt,so,po,inv,cn,pv','six template sections in order: '+keys);
  check(!(await p.evaluate(()=>document.body.innerText.includes('Customer PO terms'))),'Customer PO terms box removed');
  check(await p.locator('[data-settings-template] [data-doc-preview]').count()===0,'no preview offered when there is no document');
  const snap=()=>p.evaluate(()=>JSON.stringify([qtCfg().terms,qtCfg().materialTerms||QT_MT_TERMS,qtCfg().quickClauses||'',poWording(),S.settings.terms||'']));
  for(const k of ['qt','po']){const before=await snap();await p.click(`[data-settings-template="${k}"] summary`);await p.click(`[data-settings-template="${k}"] form button`);await p.waitForTimeout(400);
   check(before===await snap(),k+': saving unchanged text changes nothing');check(await p.evaluate(k=>document.querySelector(`[data-settings-template="${k}"]`).open,k),k+': section stays open after save');}
  await p.fill('[data-settings-template="qt"] textarea[name=quickClauses]','Water: provided by us');await p.click('[data-settings-template="qt"] form button');await p.waitForTimeout(400);
  check(await p.evaluate(()=>qtCfg().quickClauses)==='Water: provided by us','quick clause saved');
  await p.evaluate(()=>{const d=today(),line={id:'l1',desc:'Crane',unit:'Hour',qty:10,price:100,net:1000,vat:150,total:1150,cat:'S'};
   const base={date:d,issueDate:d,due:d,lines:[line],net:1000,vat:150,total:1150,ret:0};
   (S.customers||=[]).push({id:'c1',name:'Sample Customer'});(S.suppliers||=[]).push({id:'s1',name:'Sample Vendor'});
   (S.quotations||=[]).push({...base,id:'q1',no:'QT-T1',customerId:'c1',status:'draft'});(S.salesOrders||=[]).push({...base,id:'so1',no:'SO-T1',customerId:'c1'});
   (S.purchaseOrders||=[]).push({...base,id:'po1',no:'PO-T1',supplierId:'s1'});save();render();});
  await p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);assert.equal(await p.evaluate(()=>ERPCloud.state.conflict?.error||null),null,'samples saved');
  // Only needed on screen for their previews; not saved.
  await p.evaluate(()=>{const d=today(),line={id:'l1',desc:'Crane',unit:'Hour',qty:10,price:100,net:1000,vat:150,total:1150,cat:'S'};
   const base={date:d,issueDate:d,due:d,lines:[line],net:1000,vat:150,total:1150,ret:0};
   (S.invoices||=[]).push({...base,id:'i1',no:'INV-T1',irn:'INV-T1',customerId:'c1',subtype:'standard'});
   (S.creditNotes||=[]).push({...base,id:'n1',cn:'CN-T1',no:'CN-T1',irn:'CN-T1',origIrn:'INV-T1',origId:'i1',reason:'Test',customerId:'c1'});
   (S.payments||=[]).push({id:'v1',no:'PV-T1',kind:'out',partnerId:'s1',date:d,amount:100,allocations:[],method:'bank'});render();});
  await p.waitForTimeout(400);
  for(const k of ['qt','so','po','inv','cn','pv']){await p.evaluate(k=>{window.__shown=0;if(!window.__real){window.__real=showErpDocument;showErpDocument=function(){window.__shown++;return window.__real.apply(this,arguments);};}
     const c=document.querySelector(`[data-settings-template="${k}"]`);c.open=true;},k);
   await p.click(`[data-settings-template="${k}"] [data-doc-preview]`);await p.waitForTimeout(2500);
   check(await p.evaluate(()=>window.__shown)===1&&await p.locator('dialog[open] iframe').count()===1,k+': preview opens the latest document');await p.evaluate(()=>document.querySelectorAll('dialog[open]').forEach(d=>{d.close();d.remove();}));await open();}
  await p.setViewportSize({width:390,height:800});await open();
  check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no sideways scrolling on a phone');
  await p.evaluate(()=>document.getElementById('erpLanguage').click());await p.waitForTimeout(800);await open();
  check(await p.evaluate(()=>document.querySelector('[data-settings-template="qt"] summary').textContent.includes('شروط وأحكام عرض السعر')),'Arabic headings');
  if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/tpl-ar-phone.png'});
  assert.deepEqual(errors,[]);check(true,'no page errors');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
