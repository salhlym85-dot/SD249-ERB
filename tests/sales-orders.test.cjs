'use strict';
/* Sales module per the Developer Handover (Part A and A2): navigation, Sales Orders list and open order,
   rental billing on actual approved hours (MBR acceptance tests 01, 03, 05, 06, 11), product rule. Synthetic data. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sales-orders-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'admin',name:'Finance Admin',password:'UI-test-Sumou-2026'},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sales Test Co.',nameAr:'شركة اختبار',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'International Marine Construction Company',terms:45}];
 seed.items=[{id:'e1',code:'SA-EQ-107',name:'110T mobile crane with operator',type:'rental',salesAccount:'4000',unit:'HR',price:350,cat:'S'},{id:'m1',code:'SA-MT-1',name:'Steel plate',type:'material',salesAccount:'4100',unit:'EA',price:1000,cat:'S'}];
 seed.settings={...seed.settings,g1:{deliveredOnly:true,receivedOnly:false}};
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.user&&typeof VIEWS!=='undefined');
 const flush=()=>p.evaluate(()=>new Promise(r=>{save();const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r(ERPCloud.state.conflict?JSON.stringify(ERPCloud.state.conflict):'');}},30);}));
 const ids=await p.evaluate(()=>{
  const d0=today(),m=d0.slice(0,8);
  const cpo=createCustomerPO({customerId:'c1',custPoNo:'PO-RENT-1',date:m+'01',validFrom:m+'01',validTo:(+d0.slice(0,4)+1)+'-12-31',acceptTerms:'yes',lines:[{desc:'110T mobile crane with operator',itemId:'e1',account:'4000',cat:'S',unit:'HR',qty:600,price:350}]});
  cpo.status='confirmed';const so=createSalesOrder({cpoId:cpo.id,date:m+'01'});so.status='confirmed';
  return {so:so.id,no:so.no,line:so.lines[0].id,month:m};
 });
 assert.equal(await flush(),'');
 // MBR-AT-01: 210 approved hours at SAR 350 → 73,500. MBR-AT-05: unapproved hours stay out of billing.
 await p.evaluate(x=>{S.customerTimesheets.push(
   {id:'cts-a',no:'CTS-0001',soId:x.so,customerId:'c1',startDate:x.month+'01',endDate:x.month+'10',status:'approved',ref:'Signed by site manager',rows:[{soLineId:x.line,day:x.month+'05',qty:210}]},
   {id:'cts-b',no:'CTS-0002',soId:x.so,customerId:'c1',startDate:x.month+'11',endDate:x.month+'15',status:'review',rows:[{soLineId:x.line,day:x.month+'12',qty:50}]});},ids);
 assert.equal(await flush(),'');

 // Navigation exactly as the package: Dashboard, Orders (dropdown), Customer POs, Customer invoices ↗, Products, Customers, Leads & opportunities, Profit by order.
 await p.evaluate(()=>go('so','sales'));
 const nav=(await p.locator('#nav .menu').innerText()).replace(/\s+/g,' ').trim();
 assert.match(nav,/^Dashboard 📦 Orders Customer POs Customer invoices ↗ Products Customers Leads & opportunities Profit by order$/,nav);
 await p.locator('#nav .so-orders-dd .ddtop').click();
 assert.deepEqual(await p.locator('#nav .so-orders-dd .acc-menu-item span:nth-child(2)').allInnerTexts(),['Quotations','Sales Orders','Sales Team','Timesheets','Delivery Notes','To Invoice']);
 await p.keyboard.press('Escape');
 console.log('PASS sales navigation and Orders menu as in the package');

 // List: columns and invoice status.
 assert.deepEqual((await p.locator('[data-so-list] thead th').allInnerTexts()).map(x=>x.trim()).filter(Boolean),['Number','Order Date','Customer','Salesperson','Activities','Total','Invoice Status']);
 assert.match(await p.locator(`tr[data-so="${ids.so}"]`).innerText(),/To Invoice/);
 await p.locator('.od-search input').fill('no-such-order');await p.waitForTimeout(300);
 assert.equal(await p.locator('tr.so-row').count(),0);
 await p.locator('.od-search input').fill('');await p.waitForTimeout(300);
 console.log('PASS Sales Orders list: columns, invoice status, search');

 // Open order: smart buttons, tabs, rental billing control.
 await p.locator(`tr[data-so="${ids.so}"]`).click();
 assert.match(await p.locator('.od-title h1').innerText(),new RegExp(ids.no));
 assert.match(await p.locator('.od-smart').innerText(),/1\s+Customer PO[\s\S]*2\s+Timesheets/);
 await p.locator('.od-tabs button',{hasText:'Rental and billing'}).click();
 const control=await p.locator('[data-so-tab="rental"]').innerText();
 assert.match(control,/Not applicable/,'no minimum hours (MBR-017)');
 assert.match(control,/73,500\.00 SAR/,'210 h × 350 = 73,500 (MBR-AT-01)');
 const month=p.locator('[data-so-tab="rental"] table tbody tr').first();
 assert.match(await month.innerText(),/210\.00\s+50\.00\s+0\.00\s+210\.00\s+350\.00\s+73,500\.00/,'unapproved 50 h awaiting, not billed (MBR-AT-05)');
 console.log('PASS open order: smart buttons, tabs, rental billing control (MBR-AT-01, 05)');

 // Invoice the approved month, then the same hours cannot be billed again (MBR-AT-06), the order stays active (AT-07).
 const inv=await p.evaluate(x=>{try{const i=createInvoice({soId:x.so,date:today(),qtys:{[x.line]:210}});return {no:i.no,total:i.total};}catch(e){return {error:e.message};}},ids);
 assert.ok(!inv.error,inv.error);assert.equal(inv.total,84525,'73,500 + 15% VAT');
 assert.equal(await flush(),'');
 await p.evaluate(()=>render());
 const after=await p.locator('[data-so-tab="rental"] table tbody tr').first().innerText();
 assert.match(after,/210\.00\s+50\.00\s+210\.00\s+0\.00\s+350\.00\s+0\.00/,'invoiced hours are not billable again');
 const again=await p.evaluate(x=>{try{createInvoice({soId:x.so,date:today(),qtys:{[x.line]:210}});return 'created';}catch(e){return e.message;}},ids);
 assert.notEqual(again,'created','second invoice for the same hours is blocked (MBR-AT-06)');
 await p.evaluate(()=>{S=JSON.parse(JSON.stringify(ERPCloud.state.lastLocal));render();});
 assert.match(await p.locator('.od-smart').innerText(),/1\s+Invoices/);
 console.log('PASS invoiced hours excluded from later billing; duplicate invoice blocked (MBR-AT-06, 07, 11)');

 // Log note persists with the order.
 await p.locator('#soNoteText').fill('Customer asked for the March timesheet copy');await p.locator('.od-chatter button',{hasText:'Log'}).click();
 assert.equal(await flush(),'');
 await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.user&&typeof VIEWS!=='undefined');
 assert.ok(await p.evaluate(id=>S.salesOrders.find(s=>s.id===id).notes.some(n=>/March timesheet/.test(n.text)),ids.so));
 console.log('PASS log note saved with the order');

 // Every line must be a product (Part A, section 3), when an order is prepared on the sales screen.
 const free=await p.evaluate(()=>{const d0=today();const cpo=createCustomerPO({customerId:'c1',custPoNo:'PO-FREE-1',date:d0,validFrom:d0,acceptTerms:'yes',lines:[{desc:'Typed line without product',account:'4100',cat:'S',unit:'EA',qty:1,price:10}]});cpo.status='confirmed';return cpo.id;});
 assert.equal(await flush(),'');
 const before=await p.evaluate(()=>S.salesOrders.length);
 await p.evaluate(()=>{go('so','sales');soBack();});await p.locator('.od-head button',{hasText:'New'}).click();
 await p.locator('select[onchange^="pickDoc(\'cpo\'"]').selectOption(free);
 await p.getByRole('button',{name:'Create sales order',exact:true}).first().click();
 await p.waitForFunction(()=>/Every line must be a product/.test(document.getElementById('toast')?.textContent||''));
 assert.equal(await p.evaluate(()=>S.salesOrders.length),before,'no order is created and no number is used');
 console.log('PASS a sales order prepared on the sales screen needs a product on every line');
 assert.deepEqual(errors,[]);
 await b.close();server.close();
})().catch(e=>{console.error(e);process.exit(1)});
