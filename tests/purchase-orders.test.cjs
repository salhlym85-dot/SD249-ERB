'use strict';
/* Purchase Orders per the Developer Handover A2.3: list columns, billing status, RFQ / RFQ Sent / Purchase Order bar,
   links to vendor bills and the sales order, products tab and notes. Synthetic data only. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'purchase-orders-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'admin',name:'Finance Admin',password:'UI-test-Sumou-2026'},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Purchase Test Co.',nameAr:'شركة اختبار',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'International Marine Construction Company',terms:45}];
 seed.suppliers=[{id:'s1',name:'BIG CRANE ARABIA COMPANY',terms:30,vatNo:'310000000000003'},{id:'s2',name:'Site Fuel Supplies',terms:15,vatNo:'311111111111113'}];
 seed.items=[{id:'e1',code:'SA-EQ-107',name:'110T mobile crane with operator',type:'rental',salesAccount:'4000',unit:'HR',price:350,cat:'S'}];
 seed.settings={...seed.settings,g1:{deliveredOnly:false,receivedOnly:false}};
 // Not a test of vendor bill files: the company control is off here (tests/vendor-bill-files covers it).
 seed.settings={...(seed.settings||{}),g1:{...(seed.settings?.g1||{}),billFileRequired:false}};
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const flush=()=>p.evaluate(()=>new Promise(r=>{save();const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r(ERPCloud.state.conflict?JSON.stringify(ERPCloud.state.conflict):'');}},30);}));
 const ids=await p.evaluate(()=>{
  const d0=today();
  const draftPo=createPurchaseOrder({supplierId:'s2',date:d0,lines:[{desc:'Diesel',account:'5200',cat:'S',unit:'L',qty:1000,price:2}]});
  const cpo=createCustomerPO({customerId:'c1',custPoNo:'PO-RENT-1',date:d0,validFrom:d0,acceptTerms:'yes',lines:[{desc:'110T mobile crane with operator',itemId:'e1',account:'4000',cat:'S',unit:'HR',qty:600,price:350}]});
  cpo.status='confirmed';const so=createSalesOrder({cpoId:cpo.id,date:d0});so.status='confirmed';
  const vpo=createPurchaseOrder({supplierId:'s1',date:d0,soId:so.id,lines:[{desc:'110T mobile crane (sub-hire)',account:'5200',cat:'S',unit:'HR',qty:205,price:250,soLineId:so.lines[0].id}]});
  // Linked as the supplier-PO-from-sales-order screen links it.
  vpo.soId=so.id;vpo.soNo=so.no;vpo.lines[0].soLineId=so.lines[0].id;vpo.status='approved';
  return {draft:draftPo.id,draftNo:draftPo.no,vpo:vpo.id,vpoNo:vpo.no,so:so.id,soNo:so.no};
 });
 assert.equal(await flush(),'');
 await p.evaluate(x=>{createBill({poId:x.vpo,date:today(),supplierInvNo:'BCA-205'});},ids);
 assert.equal(await flush(),'');

 await p.evaluate(()=>go('po','purchase'));
 assert.deepEqual((await p.locator('[data-po-list] thead th').allInnerTexts()).map(x=>x.trim()).filter(Boolean),['Reference','Order Deadline','Vendor','Buyer','Source Document','Activities','Total','Billing Status']);
 assert.match(await p.locator(`tr[data-po="${ids.vpo}"]`).innerText(),new RegExp(ids.soNo+'[\\s\\S]*Fully Billed'));
 assert.match(await p.locator(`tr[data-po="${ids.draft}"]`).innerText(),/Nothing to Bill/);
 console.log('PASS purchase order list: columns, source document, billing status');

 await p.locator(`tr[data-po="${ids.draft}"]`).click();
 assert.equal(await p.locator('.od-steps li.cur').innerText(),'RFQ','a draft order is an RFQ');
 await p.evaluate(()=>poBack());
 await p.locator(`tr[data-po="${ids.vpo}"]`).click();
 assert.equal(await p.locator('.od-steps li.cur').innerText(),'Purchase Order');
 assert.match(await p.locator('.od-crumb').innerText(),/1\s+Vendor Bills[\s\S]*1\s+Sales Order/);
 const products=await p.locator('[data-po-tab="products"]').innerText();
 // Quantity is typed on a confirmed order (update file, 24 Dec 2026); Billed and To bill follow it.
 assert.equal(await p.locator('[data-po-qty]').first().inputValue(),'205');
 assert.match(products,/205\.00\s+0\.00\s+HR\s+250\.00/,'billed, to bill and vendor rate');
 assert.match(products,/Customer hours are never copied here/);
 assert.match(products,/51,250\.00 SAR/,'205 h × 250 = 51,250 (Part B vendor bill example)');
 console.log('PASS open purchase order: status bar, vendor bills and sales order links, products and totals');

 await p.locator('.od-crumb button',{hasText:'Sales Order'}).click();
 assert.equal(await p.evaluate(()=>[view,soUi.open]).then(x=>x.join('|')),'so|'+ids.so,'the sales order opens from the purchase order');
 await p.evaluate(x=>{go('po','purchase');poOpen(x);},ids.vpo);
 await p.locator('#poNoteText').fill('Vendor confirmed 205 verified hours');await p.locator('.od-chatter button',{hasText:'Log'}).click();
 assert.equal(await flush(),'');
 assert.ok(await p.evaluate(id=>S.purchaseOrders.find(x=>x.id===id).notes.length===1,ids.vpo));
 console.log('PASS sales order link and log note');
 assert.deepEqual(errors,[]);
 await b.close();server.close();
})().catch(e=>{console.error(e);process.exit(1)});
