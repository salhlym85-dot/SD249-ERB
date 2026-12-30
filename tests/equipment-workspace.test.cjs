'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),password='UI-test-Sumou-2026';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'equipment-workspace-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server'),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const ctx=await browser.newContext({baseURL:'http://127.0.0.1:'+server.address().port,viewport:{width:1440,height:960}}),p=await ctx.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 try{
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'admin',name:'Test Admin',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.customers=[{id:'c1',name:'Test Customer',terms:30}];
  seed.suppliers=[{id:'sup1',name:'Test Supplier',terms:30}];
  seed.fleet=Array.from({length:60},(_,i)=>({id:'u'+i,code:'M-'+String(i).padStart(2,'0'),category:i<30?'Mobile crane':'Excavator',plate:'PL-'+i,ownership:'company',status:i===0?'retired':'available',monthRate:26000}));
  seed.items=[{id:'e1',code:'E-1',name:'Test equipment type',type:'rental',unit:'HR',price:100},{id:'m1',code:'M-1',name:'Test material product',type:'material',unit:'EA',price:25}];
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username:'reader',name:'Reader',role:'viewer',password},headers:{'X-ERP':'1'}})).ok());
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username:'rentalonly',name:'Rental only',role:'custom',permissions:{rental:'read'},password},headers:{'X-ERP':'1'}})).ok());
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  // In-memory synthetic history only; no invalid fixture is ever saved.
  await p.evaluate(()=>{
   const date=today(),previous='2001-01-01',next='2099-12-31';
   S.salesOrders=[{id:'closed',no:'HISTORY-SO',customerId:'c1',status:'closed',date:previous,lines:[{id:'oldline',unitId:'u2'}]}];
   S.purchaseOrders=[{id:'oldpo',no:'HISTORY-PO',supplierId:'sup1',status:'closed',date:previous,lines:[{id:'oldpoline',soLineId:'oldline'}]}];
   S.contracts=[{id:'returned',customerId:'c1',status:'active',startDate:previous,units:[{unitId:'u2',offHireDate:previous}]},{id:'future',customerId:'c1',status:'active',startDate:next,units:[{unitId:'u3'}]},{id:'actual',customerId:'c1',status:'active',startDate:previous,units:[{unitId:'u4'}]}];
   Object.assign(S.fleet[4],{serviceInterval:250,nextService:250,meter:300});
   S.customerTimesheets=[{id:'ts',no:'HISTORY-TS',rows:[{soLineId:'oldline'}]}];
   go('equip','rental');
  });
  assert.equal(await p.locator('.eq-table tr[data-unit]').count(),25);
  assert.match(await p.locator('[data-eq-range]').innerText(),/1–25 of 60/);
  assert.equal(await p.evaluate(()=>stTableData(document.querySelector('.eq-table')).body.length),60,'all matching records exported');
  assert.match(await p.locator('tr[data-unit=u0]').innerText(),/Inactive/);
  assert.match(await p.locator('tr[data-unit=u2]').innerText(),/Available/);
  assert.match(await p.locator('tr[data-unit=u3]').innerText(),/Booked/);
  assert.match(await p.locator('tr[data-unit=u4]').innerText(),/On hire[\s\S]*Service due/);
  await p.locator('tr[data-unit=u2]').click();
  const record=await p.locator('.eq-record').innerText();
  assert.match(record,/HISTORY-SO/);assert.match(record,/HISTORY-PO/);assert.match(record,/HISTORY-TS/);
  await p.evaluate(()=>{eqUi.open='';render()});
  await p.locator('[data-eq-next]').click();assert.equal(await p.locator('.eq-table tr[data-unit]').count(),25);
  await p.locator('tr[data-unit=u45]').click();await p.locator('button[data-unit=u45]').click();
  assert.equal(await p.evaluate(()=>avState('fleet').open),'u45','cross-page register link works');
  await p.evaluate(()=>{avState('fleet').open='';render()});
  assert.equal(await p.evaluate(()=>fleetCounts().service),1,'on-hire maintenance is independently counted');
  await p.locator('[data-fleet-chip=service]').click();assert.equal(await p.locator('tr[data-fleet-row]').count(),1);
  await p.locator('[data-fleet-chip=""]').click();
  await p.locator('[data-fleet-select-all]').click();
  await p.locator('[data-fleet-q]').fill('PL-59');
  assert.equal(await p.evaluate(()=>fleetSelected().length),0,'hidden selection is cleared');
  await p.evaluate(()=>go('equip','rental'));
  await p.locator('[data-ls-bar=equip] input[type=search]').fill('Excavator');await p.waitForTimeout(250);
  assert.match(await p.locator('[data-eq-range]').innerText(),/1–25 of 30/);
  assert.equal(await p.evaluate(()=>stTableData(document.querySelector('.eq-table')).body.length),30);
  await p.evaluate(()=>{lsState('equip').f.group=[{field:'cat'}];render()});
  assert.equal(await p.evaluate(()=>stTableData(document.querySelector('.eq-table')).body.length),30,'collapsed groups do not truncate export');
  await p.evaluate(()=>go('eqtypes','rental'));
  assert.match(await p.locator('[data-av-list=items] thead').innerText(),/Equipment type/);
  assert.doesNotMatch(await p.locator('[data-av-list=items] thead').innerText(),/Material sale price/);
  assert.equal(await p.locator('[data-av-list=items] tbody tr[data-av]').count(),1);
  // Read-only user and Arabic 390px with the original persisted fixture.
  const rc=await browser.newContext({baseURL:'http://127.0.0.1:'+server.address().port,viewport:{width:390,height:800}}),r=await rc.newPage();
  r.on('pageerror',e=>errors.push(e.message));
  assert.ok((await r.request.fetch('/api/login',{method:'POST',data:{username:'reader',password},headers:{'X-ERP':'1'}})).ok());
  await r.goto('/');await r.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await r.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await r.reload();await r.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  for(const v of ['equip','fleet','eqtypes','contracts']){
   await r.evaluate(v=>go(v,'rental'),v);
   assert.ok(await r.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),v+' fits Arabic phone viewport');
  }
  assert.equal(await r.locator('form[onsubmit*="saveContract"]').count(),0);
  const sc=await browser.newContext({baseURL:'http://127.0.0.1:'+server.address().port}),restricted=await sc.newPage();
  assert.ok((await restricted.request.fetch('/api/login',{method:'POST',data:{username:'rentalonly',password},headers:{'X-ERP':'1'}})).ok());
  await restricted.goto('/');await restricted.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  assert.equal(await restricted.evaluate(()=>canView('equip')&&!canView('so')&&!canView('po')&&!canView('inv')&&!canView('bill')),true);
  // Even if cross-module arrays exist in a stale local view, the register never renders restricted refs.
  await restricted.evaluate(()=>{S.salesOrders=[{id:'secret',no:'SECRET-SO',status:'active',date:'2001-01-01',lines:[{id:'secret-line',unitId:'u2'}]}];S.purchaseOrders=[{id:'secretpo',no:'SECRET-PO',status:'active',lines:[{id:'secret-po-line',unitId:'u2'}]}];go('equip','rental');});
  assert.doesNotMatch(await restricted.locator('#app').innerText(),/SECRET-SO|SECRET-PO/);
  await restricted.locator('tr[data-unit=u2]').click();
  assert.doesNotMatch(await restricted.locator('.eq-record').innerText(),/SECRET-SO|SECRET-PO|Customer invoices|Vendor bills|Supplier purchase orders|Sales orders/);
  assert.deepEqual(errors,[]);
  console.log('PASS equipment workspace: 60 units, paginated/filter/group exports, historical/returned/future/retired/due states, cross-page record links, safe selection, equipment-only types, Arabic mobile and read-only contracts');
 } finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
