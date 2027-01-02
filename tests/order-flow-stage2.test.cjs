'use strict';
/* Sales, purchase and invoice update (24 Dec 2026), stage 2: a sales order without a customer PO, quantity as the
   total so far (invoice 100, raise to 200, 100 left), lower limits, To invoice, the linked quotation, the customer PO
   number required on the invoice and filled from the last invoice, material invoiced without a delivery note (stock
   issued and cost of sale posted once, no second delivery), approved customer hours added to the quantity. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'order-flow-2-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 const flush=()=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 const toast=()=>p.evaluate(()=>document.getElementById('toast')?.textContent||'');
 try{
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
  seed.customers=[{id:'c1',name:'Al-Robaya Company',terms:30,vatNo:'310000000000003'}];
  seed.items=[{id:'m1',code:'SA-MT-1',name:'Steel plate',type:'material',salesAccount:'4100',expenseAccount:'5200',inventoryAccount:'1435',payableAccount:'2000',unit:'EA',price:1000,cat:'S'},
   {id:'r1',code:'SA-EQ-1',name:'Crane hire',type:'rental',incomeAccount:'4000',unit:'HR',cat:'S'}];
  seed.invSettings={costing:'wac',defaultWh:'wh-main',allowNegative:true,expiryDays:30,nonStock:false};
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await p.evaluate(()=>{createStockReceipt({date:today(),whId:invCfg().defaultWh,offsetAcc:S.coa.find(a=>a.type==='equity'&&a.active!==false).code,lines:[{itemId:'m1',qty:50,unitCost:600}]});
   const q=createQuotation({customerId:'c1',date:today(),qkind:'EQ',lines:[{desc:'Crane hire',itemId:'r1',account:'4000',cat:'S',unit:'HR',qty:100,price:100}]});q.status='approved';save();});
  assert.equal(await flush(),null);

  /* ---- new order without a customer PO, with a linked quotation ---- */
  await p.evaluate(()=>go('so','sales'));
  await p.locator('#app [data-so-new]').click();
  const f=p.locator('#wfOrderForm');await f.waitFor();await f.locator('[name=kind]').selectOption('materials');
  await f.locator('[name=customerId]').selectOption('c1');
  const qid=await p.evaluate(()=>S.quotations[0].id);await f.getByRole('tab',{name:'Linked documents'}).click();await f.locator('[name=quotationLink]').selectOption(qid);
  await p.evaluate(()=>{const tb=document.querySelector('#wfLines');tb.innerHTML=wfRow({desc:'Crane hire',itemId:'r1',unit:'HR',qty:100,price:100,account:'4000',cat:'S'},'so')+wfRow({desc:'Steel plate',itemId:'m1',unit:'EA',qty:10,price:1000,account:'4100',cat:'S'},'so');});
  await f.locator('button[type=submit]').click();await p.waitForTimeout(300);
  const so=await p.evaluate(()=>{const s=S.salesOrders.at(-1);return {id:s.id,no:s.no,cpo:s.cpoId||'',qid:s.quotationId,rent:s.lines[0].id,mat:s.lines[1].id};});
  assert.equal(so.cpo,'','no customer PO');assert.equal(so.qid,qid,'quotation linked for reference');
  await p.evaluate(id=>wfTransition('so',id,'confirmed'),so.id);
  assert.equal(await p.evaluate(id=>S.salesOrders.find(x=>x.id===id).status,so.id),'confirmed','confirmed without a customer PO');
  assert.equal(await flush(),null,'order saved on the server');
  await p.evaluate(id=>soOpen(id),so.id);
  const steps=await p.locator('#app .od-steps').innerText();assert.doesNotMatch(steps,/Quotation|Customer PO/);
  assert.doesNotMatch(await p.locator('#app .od-smart').innerText(),/Customer PO|Quotation|Journal|Purchase|Vendor bills/,'sales documents only');
  assert.doesNotMatch(await p.locator('#app .od-tabs').innerText(),/Rental and billing/);
  assert.deepEqual((await p.locator('#app .od-lines thead th').allInnerTexts()).slice(1,4).map(x=>x.trim()),['Quantity','Invoiced','To invoice']);

  /* ---- invoice: the customer PO number is optional (owner, 27 Dec 2026), with a warning on the form ---- */
  await p.evaluate(({id})=>{try{createInvoice({soId:id,date:today(),qtys:{}});}catch(e){window.__err=e.message;}},so);
  assert.equal(await p.evaluate(({id,rent})=>{try{return planInvoice({soId:id,date:today(),qtys:{[rent]:100}}).custPoNo||'none';}catch(e){return e.message;}},so),'none');
  // Invoice 100 hours with the PO number from the invoice form.
  await p.evaluate(id=>invoiceFrom(id),so.id);await p.waitForTimeout(200);
  const ff=p.locator('form[onsubmit="return saveInv(event)"]');await ff.waitFor();
  assert.equal(await ff.locator('[name=custPoNo]').inputValue(),'','first invoice: nothing to fill from');
  await ff.locator('[name=custPoNo]').fill('EXT-901');
  await p.evaluate(({rent,mat})=>{for(const i of document.querySelectorAll('form[onsubmit="return saveInv(event)"] input[name^=q_]'))i.value=i.name==='q_'+rent?'100':'0';},so);
  await ff.locator('button[value=finalize]').click();await p.waitForTimeout(300);
  const inv1=await p.evaluate(()=>{const i=S.invoices.at(-1);return {no:i.no,po:i.cpoNo,net:i.net};});
  assert.deepEqual([inv1.po,inv1.net],['EXT-901',10000],'invoice carries the customer PO number: '+await toast());
  assert.equal(await flush(),null,'invoice accepted by the server');

  /* ---- quantity: raise to 200, only 100 left; cannot go below invoiced ---- */
  await p.evaluate(id=>{go('so','sales');soOpen(id);},so.id);
  const qty=p.locator(`#app [data-so-qty="${so.rent}"]`);
  await qty.fill('50');await qty.dispatchEvent('change');await p.waitForTimeout(100);
  assert.match(await toast(),/cannot go below 100/);
  await p.locator(`#app [data-so-qty="${so.rent}"]`).fill('200');await p.locator(`#app [data-so-qty="${so.rent}"]`).dispatchEvent('change');await p.waitForTimeout(150);
  assert.equal(await p.evaluate(({id,rent})=>{const s=S.salesOrders.find(x=>x.id===id);return wfReadySales(s,s.lines.find(l=>l.id===rent));},so),100,'only 100 offered after raising to 200');
  assert.equal(await flush(),null,'raised quantity saved');
  if(OUT)await p.screenshot({path:path.join(OUT,'so-lines.png'),fullPage:true});
  // The next invoice is filled with the last PO number.
  await p.evaluate(id=>invoiceFrom(id),so.id);await p.waitForTimeout(200);
  assert.equal(await p.locator('form[onsubmit="return saveInv(event)"] [name=custPoNo]').inputValue(),'EXT-901','filled from the last invoice');

  /* ---- material invoiced without a delivery note ---- */
  const mat=await p.evaluate(({id,mat})=>{const before=stkQty('m1',invCfg().defaultWh);const i=createInvoice({soId:id,date:today(),qtys:{[mat]:10}});save();
   const s=S.salesOrders.find(x=>x.id===id),l=s.lines.find(x=>x.id===mat);
   return {stock:[before,stkQty('m1',invCfg().defaultWh)],cogs:!!i.cogsJeId,issued:l.invoiceIssued,dnLeft:typeof dnRemaining==='function'?dnRemaining(l):null};},so);
  assert.deepEqual(mat.stock,[50,40],'10 plates leave stock with the invoice');assert.ok(mat.cogs,'cost of sale posted with the invoice');
  assert.equal(mat.issued,10);assert.equal(mat.dnLeft,0,'no second delivery of the same goods');
  assert.equal(await flush(),null,'material invoice accepted by the server');
  // Material quantity cannot go below what left stock.
  await p.evaluate(id=>{go('so','sales');soOpen(id);},so.id);
  await p.locator(`#app [data-so-qty="${so.mat}"]`).fill('5');await p.locator(`#app [data-so-qty="${so.mat}"]`).dispatchEvent('change');await p.waitForTimeout(100);
  assert.match(await toast(),/cannot go below 10/);

  /* ---- approved customer hours fill the quantity ---- */
  const hours=await p.evaluate(({id,rent})=>{const d0=today(),no=nextNo('CTS');(S.customerTimesheets=S.customerTimesheets||[]).push({id:no,no,soId:id,customerId:'c1',startDate:d0,endDate:d0,ref:'TS-1',note:'',rows:[{day:d0,soLineId:rent,qty:30,remark:''}],status:'review',attachment:{name:'ts.png',mime:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='}});
   wfCTSStatus(no,'approved');const s=S.salesOrders.find(x=>x.id===id);return s.lines.find(l=>l.id===rent).qty;},so);
  assert.equal(hours,230,'200 + 30 approved hours');
  assert.equal(await flush(),null);

  assert.deepEqual(errors,[]);
  console.log('PASS stage 2: order without customer PO, quotation link, To invoice, raise to 200 with 100 left, limits, invoice PO number filled from the last, material without delivery, approved hours');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
