'use strict';
/* Sales, purchase and invoice update (24 Dec 2026), stage 4: confirming a sales order creates one draft purchase order
   per supplier for its sub-hired machines (no second one later), a supplier price is needed to confirm it, the order
   has the four tabs, Quantity / Billed / To bill, approved supplier hours raise the quantity, the quantity cannot go
   below billed, a vendor bill needs the vendor's file and invoice number, asks when the vendor total differs, refuses
   a duplicate vendor invoice number and keeps its last file, and a purchase order made in Purchase links to one sales
   order and unlinks. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'order-flow-4-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[],dialogs=[];
 /* Sample days reach the middle of the month, so the page clock is moved to at least the 25th: the ERP rightly refuses to bill future work. */
 const day25=new Date();day25.setUTCDate(Math.max(25,day25.getUTCDate()));const bx=await b.newContext({baseURL:base,viewport:{width:1440,height:1000}});await bx.clock.install({time:day25});const p=await bx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>{dialogs.push(d.message());d.accept();});
 const flush=()=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 const toast=()=>p.evaluate(()=>document.getElementById('toast')?.textContent||'');
 const openPo=id=>p.evaluate(id=>{go('po','purchase');poOpen(id);},id);
 try{
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
  seed.customers=[{id:'c1',name:'Al-Robaya Company',terms:30,vatNo:'310000000000003'}];
  seed.suppliers=[{id:'s1',name:'Gulf Hire',terms:15,vatNo:'311111111100003'},{id:'s2',name:'Steel Traders',terms:30}];
  seed.items=[{id:'m1',code:'SA-MT-1',name:'Steel plate',type:'material',salesAccount:'4100',expenseAccount:'5200',inventoryAccount:'1435',payableAccount:'2000',unit:'EA',price:1000,cat:'S'}];
  seed.fleet=[{id:'u1',code:'CR-150-70',category:'Crane',plate:'ABC 1234',status:'available',monthRate:26000,account:'4010',ownership:'subhire',supplierId:'s1'},
   {id:'u2',code:'DZ-01',category:'Bulldozer',plate:'XYZ 9',status:'available',monthRate:20000,account:'4010',ownership:'company'}];
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');

  /* ---- confirming the sales order creates one draft per supplier (the company machine has none) ---- */
  const so=await p.evaluate(()=>{const d0=today(),no=nextNo('SO');
   S.salesOrders.push({id:no,no,date:d0,plannedFrom:d0,customerId:'c1',kind:'service',status:'draft',lines:[
    {id:no+'-L1',desc:'Crane CR-150-70',unitId:'u1',unit:'HR',qty:100,price:100,cat:'S',account:'4010',invoicedQty:0},
    {id:no+'-L2',desc:'Bulldozer DZ-01',unitId:'u2',unit:'HR',qty:50,price:90,cat:'S',account:'4010',invoicedQty:0}],net:14500,vat:2175,total:16675});
   save();wfTransition('so',no,'confirmed');return no;});
  assert.equal(await flush(),null,'order and draft saved');
  const po=await p.evaluate(so=>{const list=S.purchaseOrders.filter(x=>x.soId===so);return {n:list.length,id:list[0]?.id,sup:list[0]?.supplierId,status:list[0]?.status,kind:list[0]?.kind,lines:list[0]?.lines.map(l=>[l.soLineId,l.qty,l.price])};},so);
  assert.equal(po.n,1,'one draft for the one supplier');assert.deepEqual([po.sup,po.status,po.kind],['s1','draft','equipment']);
  assert.deepEqual(po.lines,[[so+'-L1',100,0]],'the sub-hired machine only, at the order quantity, no price yet');
  assert.match(await toast(),/Draft purchase order/);

  /* ---- the purchase order screen ---- */
  await openPo(po.id);
  assert.deepEqual((await p.locator('#app .od-tabs button').allInnerTexts()).map(x=>x.trim()),['Order Lines','Vendor Bills','Supplier Timesheets','Other Info']);
  assert.equal((await p.locator('#app [data-po-type]').innerText()).trim(),'Equipment');
  assert.deepEqual((await p.locator('#app .od-lines thead th').allInnerTexts()).slice(1,4).map(x=>x.trim()),['Quantity','Billed','To bill']);
  // A supplier price is needed to confirm.
  await p.locator('#app [data-po-confirm]').click();await p.waitForTimeout(100);
  assert.match(await toast(),/enter the supplier price before confirming/);
  assert.equal(await p.evaluate(id=>S.purchaseOrders.find(x=>x.id===id).status,po.id),'draft');
  await p.locator('#app [data-po-price]').fill('80');await p.locator('#app [data-po-price]').dispatchEvent('change');await p.waitForTimeout(100);
  await p.locator('#app [data-po-confirm]').click();await p.waitForTimeout(150);
  assert.deepEqual(await p.evaluate(id=>{const x=S.purchaseOrders.find(y=>y.id===id);return [x.status,x.net];},po.id),['confirmed',8000]);
  assert.equal(await flush(),null,'confirmed order accepted by the server');
  // No second draft for the same line later.
  assert.equal(await p.evaluate(so=>{puAutoDrafts(S.salesOrders.find(x=>x.id===so));return S.purchaseOrders.filter(x=>x.soId===so).length;},so),1);
  await p.evaluate(()=>{S=JSON.parse(JSON.stringify(ERPCloud.state.lastLocal));});

  /* ---- approved supplier hours raise the quantity (no customer hours copied) ---- */
  const lid=po.id+'-L1';
  await p.evaluate(({po,lid})=>{const m=today().slice(0,7);(S.supplierTimesheets=S.supplierTimesheets||[]).push({id:'ts1',no:'STS-1',type:'eq',month:m,supplierId:'s1',status:'approved',startDate:m+'-01',endDate:m+'-12',
    rows:[{name:'Crane CR-150-70',days:Array(12).fill(10),overtime:Array(12).fill(null)}],poId:po,poNo:po,poAllocations:[{poLineId:lid,qty:120,regular:120,overtime:0,price:80,basis:'hours'}]});save();},{po:po.id,lid});
  assert.equal(await p.evaluate(lid=>S.purchaseOrders.flatMap(x=>x.lines).find(l=>l.id===lid).qty,lid),120,'approved 120 hours replace the typed 100');
  assert.equal(await flush(),null,'raised quantity accepted by the server (supplier hours beyond the customer quantity)');
  // Allocating a second approved timesheet beyond the quantity raises it first.
  const after=await p.evaluate(({po,lid})=>{const m=today().slice(0,7);S.supplierTimesheets.push({id:'ts2',no:'STS-2',type:'eq',month:m,supplierId:'s1',status:'approved',startDate:m+'-13',endDate:m+'-14',rows:[{name:'Crane CR-150-70',days:[5,5],overtime:[2,null]}]});save();
    const f=document.createElement('form');f.innerHTML=`<input name="id" value="ts2"><input name="poId" value="${po}"><input name="r_${lid}" value="10"><input name="o_${lid}" value="2">`;
    wfSaveSTSPo({preventDefault(){},target:f});return [S.purchaseOrders.flatMap(x=>x.lines).find(l=>l.id===lid).qty,S.supplierTimesheets.find(t=>t.id==='ts2').poId];},{po:po.id,lid});
  assert.deepEqual(after,[132,po.id],'120 + 12 approved hours, overtime at the same rate');
  assert.equal(await flush(),null);
  await openPo(po.id);await p.locator('#app .od-tabs button',{hasText:'Supplier Timesheets'}).click();
  assert.equal(await p.locator('#app [data-po-sts] tbody tr').count(),2);

  /* ---- vendor bill: file and number required, vendor total checked, duplicate refused ---- */
  await p.evaluate(id=>billFrom(id),po.id);await p.waitForTimeout(200);
  const bf=p.locator('form[onsubmit="return saveBill(event)"]');await bf.waitFor();
  await bf.locator('[name=supplierInvNo]').fill('GH-7001');
  // The company bills service hours from the supplier timesheet: the first one, 120 hours.
  await bf.locator('[name=stsId]').selectOption('ts1');await bf.locator(`[name="q_${lid}"]`).fill('120');
  await bf.locator('button[value=finalize]').click();await p.waitForTimeout(150);
  assert.match(await toast(),/Attach the vendor's invoice/);assert.equal(await p.evaluate(()=>S.bills.length),0);
  await bf.locator('[data-bill-file]').setInputFiles({name:'GH-7001.png',mimeType:'image/png',buffer:PNG});
  await bf.locator('[data-vendor-total]').fill('11000');
  dialogs.length=0;await bf.locator('button[value=finalize]').click();
  await p.waitForFunction(()=>S.bills.length===1,null,{timeout:15000});
  assert.ok(dialogs.some(x=>/differs from this bill 11,040\.00/.test(x)),'warned: vendor 11,000 against 11,040 '+dialogs.join(' | '));
  const bill=await p.evaluate(()=>{const b=S.bills[0];return {id:b.id,inv:b.supplierInvNo,total:b.total,files:(S.billAttachments||[]).filter(a=>a.billId===b.id).length,drafts:billDrafts().length};});
  assert.deepEqual([bill.inv,bill.total,bill.files,bill.drafts],['GH-7001',11040,1,0],'posted with the file beside it');
  assert.equal(await flush(),null,'bill accepted by the server');
  // The same vendor invoice number cannot be posted twice.
  const dup=await p.evaluate(({po,lid})=>{try{createBill({poId:po,supplierInvNo:'gh-7001',date:today(),qtys:{[lid]:12},stsId:'ts2'});return 'posted';}catch(e){return e.message;}},{po:po.id,lid});
  assert.match(dup,/already exists/);
  // The last file of a posted bill stays.
  await p.evaluate(id=>removeWorkspaceFile('billAttachments',S.billAttachments.find(a=>a.billId===id).id),bill.id);await p.waitForTimeout(100);
  assert.match(await toast(),/must keep at least one attachment/);assert.equal(await p.evaluate(()=>S.billAttachments.length),1);
  // Bills tab with the total row; quantity cannot go below what is billed.
  await openPo(po.id);await p.locator('#app .od-tabs button',{hasText:'Vendor Bills'}).click();
  assert.equal(await p.locator('#app [data-po-bill-row]').count(),1);assert.match(await p.locator('#app [data-po-bills] tfoot').innerText(),/11,040\.00/);
  assert.match(await p.locator('#app [data-po-bills]').innerText(),/GH-7001/);
  if(OUT)await p.screenshot({path:path.join(OUT,'po-bills.png'),fullPage:true});
  await p.locator('#app .od-tabs button',{hasText:'Order Lines'}).click();
  assert.equal((await p.locator('#app [data-to-bill]').first().innerText()).trim(),'12.00','To bill = 132 − 120');
  await p.locator('#app [data-po-qty]').fill('90');await p.locator('#app [data-po-qty]').dispatchEvent('change');await p.waitForTimeout(100);
  assert.match(await toast(),/cannot go below/);
  if(OUT)await p.screenshot({path:path.join(OUT,'po-lines.png'),fullPage:true});

  /* ---- a purchase order made in Purchase links to one sales order and unlinks ---- */
  const ids=await p.evaluate(()=>{const d0=today(),no=nextNo('SO');S.salesOrders.push({id:no,no,date:d0,customerId:'c1',kind:'materials',status:'confirmed',lines:[{id:no+'-L1',desc:'Steel plate',itemId:'m1',unit:'EA',qty:10,price:1000,cat:'S',account:'4100',invoicedQty:0}],net:10000,vat:1500,total:11500});
   const m=createPurchaseOrder({supplierId:'s2',date:d0,lines:[{desc:'Steel plate',itemId:'m1',unit:'EA',qty:5,price:600,cat:'S',account:''}]});m.status='confirmed';save();return {so:no,po:m.id};});
  assert.equal(await flush(),null);
  await openPo(ids.po);
  assert.equal((await p.locator('#app [data-po-type]').innerText()).trim(),'Material supply');
  await p.locator('#app [data-po-link-so]').selectOption(ids.so);await p.locator('#app [data-po-link]').click();await p.waitForTimeout(150);
  assert.deepEqual(await p.evaluate(id=>{const x=S.purchaseOrders.find(y=>y.id===id);return [x.soId,!!x.lines[0].soLineId];},ids.po),[ids.so,true]);
  assert.equal(await flush(),null,'link accepted by the server');
  assert.equal(await p.locator('#app [data-po-link-so]').count(),0,'one sales order only');
  await p.locator('#app [data-po-unlink]').click();await p.waitForTimeout(150);
  assert.deepEqual(await p.evaluate(id=>{const x=S.purchaseOrders.find(y=>y.id===id);return [x.soId||'',x.lines[0].soLineId||''];},ids.po),['','']);
  assert.equal(await flush(),null);
  // The automatic draft (not linked by hand) offers no unlink.
  await openPo(po.id);assert.equal(await p.locator('#app [data-po-unlink]').count(),0);
  // Sign out and in: the bill file is still there.
  await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  assert.equal(await p.evaluate(id=>(S.billAttachments||[]).filter(a=>a.billId===id).length,bill.id),1);
  assert.deepEqual(errors,[]);
  console.log('PASS stage 4: draft PO on confirmation, price to confirm, tabs, supplier hours raise quantity, vendor bill file and number, total warning, duplicate refused, last file kept, link and unlink');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
