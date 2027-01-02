'use strict';
/* Products in the invoice record window (owner's request, 22 Dec 2026). Isolated server, synthetic data.
   List without row buttons and with the type filter; a product used by a sales order shows the order and its machine;
   edit with Discard (nothing written) and Save (field change in the log); Duplicate with a new code and "copy";
   Archive (not offered on new lines, the order keeps its product) and Restore; Delete refused when a sales order uses
   it (also on the server) with "Archive instead"; Delete of an unused product; read-only user; mobile 390. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'product-window-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 async function session(username,viewport={width:1440,height:1000}){const ctx=await b.newContext({baseURL:base,viewport}),p=await ctx.newPage();p.on('pageerror',e=>errors.push(username+': '+e.message));p.on('dialog',d=>d.accept());
  return {ctx,p,login:async()=>{assert.ok((await p.request.fetch('/api/login',{method:'POST',data:{username,password},headers:{'X-ERP':'1'}})).ok());await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');}};}
 const settle=p=>p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
 const conflict=p=>p.evaluate(()=>ERPCloud.state.conflict?.error||null);
 try{
 const A=await session('faisal');const p=A.p;
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30}];
 seed.items=[{id:'i1',code:'SA-EQ-00001',name:'Mobile crane 50T',type:'rental',unit:'HR',price:350,cat:'S',incomeAccount:'4000'},{id:'i2',code:'SA-MT-00001',name:'Steel plate',type:'material',unit:'EA',price:1000,cost:700,cat:'S',salesAccount:'4100',expenseAccount:'5200',inventoryAccount:'1400'}];
 seed.fleet=[{id:'u1',code:'CR-1',category:'Mobile crane',plate:'ABC 1234',status:'available'}];
 seed.salesOrders=[{id:'so1',no:'SO-00001',customerId:'c1',date:'2026-12-01',status:'confirmed',kind:'service',lines:[{id:'l1',itemId:'i1',desc:'Mobile crane 50T',unit:'HR',qty:200,price:350,cat:'S',unitId:'u1'}],net:70000,vat:10500,total:80500}];
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username:'reader',name:'Reader',role:'viewer',password},headers:{'X-ERP':'1'}})).ok());
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 // Products lists materials; equipment types are under Equipment rental (24 Dec 2026).
 const open=async id=>{await p.evaluate(id=>{const it=S.items.find(x=>x.id===id);if(it?.type==='rental')go('eqtypes','rental');else go('items','sales');avDirty=null;avOpen('items',id);},id);await p.locator('#pdRoot #f-nameEn').waitFor();};

 // List.
 await p.evaluate(()=>go('items','sales'));
 assert.equal((await p.locator('[data-av-list] thead').innerText()).replace(/\s+/g,' ').trim(),'Code Product Type Use Unit Material sale price Status');
 assert.equal(await p.locator('[data-av-list] tbody button').count(),0);
 assert.deepEqual(await p.evaluate(()=>avRows('items').map(r=>r.rec.id).sort()),['i1','i2'],'Sales: Products & Services lists both');
 await p.evaluate(()=>go('items','inventory'));
 assert.deepEqual(await p.evaluate(()=>avRows('items').map(r=>r.rec.id)),['i2'],'Inventory: materials only');
 if(OUT)await p.screenshot({path:path.join(OUT,'pr-list.png')});
 await p.evaluate(()=>go('eqtypes','rental'));
 assert.deepEqual(await p.evaluate(()=>avRows('items').map(r=>r.rec.id)),['i1'],'Equipment types');
 await p.evaluate(()=>go('items','sales'));
 console.log('PASS list: columns, no row buttons, materials and equipment types apart');

 // Record: sales orders and machines.
 await open('i1');
 await p.locator('.od-tabs button',{hasText:'Sales orders'}).click();
 assert.match((await p.locator('.od-form').innerText()).replace(/\s+/g,' '),/Used in 1 sales orders\. SO-00001 Gulf Cranes/);
 await p.locator('.od-tabs button',{hasText:'Machines'}).click();assert.match(await p.locator('.od-tab-body').innerText(),/CR-1\s+ABC 1234/);
 if(OUT)await p.screenshot({path:path.join(OUT,'pr-open.png'),fullPage:true});
 console.log('PASS record: sales orders and machines');

 // Edit: discard writes nothing; save logs the field change.
 const before=await p.evaluate(()=>[JSON.stringify(S.items),ERPCloud.state.rev]);
 await p.locator('.od-tabs button',{hasText:'General Information'}).click();
 await p.locator('#f-nameEn').fill('Discard test');
 await p.locator('.od-btns button',{hasText:'Discard'}).click();
 assert.deepEqual(await p.evaluate(()=>[JSON.stringify(S.items),ERPCloud.state.rev]),before,'discard writes nothing');
 await p.locator('#f-nameEn').fill('Mobile crane 60T');
 await p.getByRole('button',{name:'Save product',exact:true}).click();await p.waitForTimeout(300);await settle(p);assert.equal(await conflict(p),null);
 await p.locator('#pdRoot #f-nameEn').waitFor();
 const ev=await p.evaluate(()=>S.audit.filter(e=>e.section==='items'&&e.docId==='i1').at(-1));
 assert.equal(ev.facts.act,'edited');assert.ok(ev.changes.some(c=>c.f==='name'&&c.from==='Mobile crane 50T'&&c.to==='Mobile crane 60T'));
 await p.locator('.act-panel',{hasText:'Edited the product'}).waitFor();
 console.log('PASS edit: discard writes nothing; save logs the name change');

 // Duplicate.
 await p.locator('.od-btns button',{hasText:'Duplicate'}).click();await settle(p);
 const copy=await p.evaluate(()=>S.items.at(-1));
 assert.notEqual(copy.code,'SA-EQ-00001');assert.match(copy.name,/\(copy\)$/);
 await p.locator('.act-panel',{hasText:'Created as a copy of SA-EQ-00001'}).waitFor();
 console.log('PASS duplicate with a new code');

 // Archive and restore.
 await open('i1');await p.locator('.od-btns button',{hasText:'Archive'}).click();await settle(p);assert.equal(await conflict(p),null);
 assert.equal(await p.evaluate(()=>itemsForPick().some(i=>i.id==='i1')),false,'not offered on new lines');
 assert.equal(await p.evaluate(()=>itemsForPick('i1').some(i=>i.id==='i1')),true,'kept where already used');
 assert.equal(await p.evaluate(()=>S.salesOrders[0].lines[0].itemId),'i1','the order keeps its product');
 await p.locator('.act-panel',{hasText:'Archived the product'}).waitFor();
 await p.locator('.od-btns button',{hasText:'Restore'}).click();await settle(p);
 assert.equal(await p.evaluate(()=>itemsForPick().some(i=>i.id==='i1')),true);
 console.log('PASS archive and restore');

 // Delete: refused when used (also on the server), allowed for the unused copy.
 await p.locator('.od-btns button',{hasText:'Delete'}).click();
 assert.match(await p.locator('#prDel').innerText(),/used in 1 sales orders[\s\S]*Archive instead/);
 await p.locator('#prDel button',{hasText:'Close'}).click();
 await p.evaluate(()=>{S.items=S.items.filter(i=>i.id!=='i1');save();});await settle(p);
 assert.match(await conflict(p),/cannot be deleted; archive it instead/);
 await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await open(copy.id);await p.locator('.od-btns button',{hasText:'Delete'}).click();await p.locator('#prDel button',{hasText:'Delete'}).click();await settle(p);
 assert.equal(await conflict(p),null);assert.equal(await p.evaluate(id=>S.items.some(i=>i.id===id),copy.id),false);
 assert.ok(await p.evaluate(id=>S.audit.some(e=>e.section==='items'&&e.docId===id&&e.facts?.act==='deleted'),copy.id),'deletion kept in the log');
 console.log('PASS delete refused when used; unused copy deleted and logged');

 // Read-only user and mobile.
 const R=await session('reader');await R.login();
 await R.p.evaluate(()=>{go('items','sales');avOpen('items','i1');});await R.p.locator('#pdRoot #f-nameEn').waitFor();
 assert.equal(await R.p.locator('#pdRoot .od-actions button').count(),0,'no changing actions for read-only');
 assert.ok(await R.p.locator('#f-nameEn').isDisabled());
 const M=await session('faisal',{width:390,height:800});await M.login();
 await M.p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await M.p.reload();await M.p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await M.p.evaluate(()=>{go('items','sales');avOpen('items','i1');});await M.p.locator('#pdRoot #f-nameEn').waitFor();await M.p.waitForTimeout(300);
 assert.ok(await M.p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no sideways scroll');
 if(OUT)await M.p.screenshot({path:path.join(OUT,'pr-mobile-ar.png'),fullPage:true});
 console.log('PASS read-only user and mobile');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
