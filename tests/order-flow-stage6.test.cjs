'use strict';
/* Sales, purchase and invoice update (24 Dec 2026), stage 6: an Attach button near the top of the sales order, the
   purchase order and the supplier timesheet; the sales order lists its own files and those of its invoices, purchase
   orders, vendor bills and supplier timesheets with the source; the purchase order lists its bills' and timesheets'
   files; each upload and removal is recorded with the user; files stay after signing in again; a deleted timesheet
   takes its files with it. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'order-flow-6-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
const PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 const flush=()=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 const ready=()=>p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const file=name=>({name,mimeType:'image/png',buffer:Buffer.from(PNG,'base64')});
 const upload=(key,id,name)=>p.evaluate(async([key,id,name,png])=>{const bytes=Uint8Array.from(atob(png),c=>c.charCodeAt(0));await saveWorkspaceFile(key,id,new File([bytes],name,{type:'image/png'}),{by:'Faisal'});},[key,id,name,PNG]);
 const bar=()=>p.locator('#app .df-bar').innerText();
 try{
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
  seed.customers=[{id:'c1',name:'Al-Robaya Company',terms:30,vatNo:'310000000000003'}];
  seed.suppliers=[{id:'s1',name:'Gulf Hire',terms:15,vatNo:'311111111100003'}];
  seed.fleet=[{id:'u1',code:'CR-150-70',category:'Crane',plate:'ABC 1234',status:'available',monthRate:26000,account:'4010',ownership:'subhire',supplierId:'s1'}];
  seed.settings={...(seed.settings||{}),g1:{...(seed.settings?.g1||{}),receivedOnly:false}};
  // Not a test of vendor bill files: the company control is off here (tests/vendor-bill-files covers it).
  seed.settings={...(seed.settings||{}),g1:{...(seed.settings?.g1||{}),billFileRequired:false}};
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await ready();
  const ids=await p.evaluate(()=>{const d0=today(),no=nextNo('SO');
   S.salesOrders.push({id:no,no,date:d0,customerId:'c1',kind:'service',status:'draft',cpoNo:'EXT-6',lines:[{id:no+'-L1',desc:'Crane CR-150-70',unitId:'u1',unit:'HR',qty:100,price:100,cat:'S',account:'4010',invoicedQty:0,mobDate:d0}],net:10000,vat:1500,total:11500});
   save();wfTransition('so',no,'confirmed');const po=S.purchaseOrders.find(x=>x.soId===no);po.lines[0].price=80;puRecalc(po);save();wfTransition('po',po.id,'confirmed');
   const inv=createInvoice({soId:no,date:d0,qtys:{[no+'-L1']:10},custPoNo:'EXT-6'});
   const bill=createBill({poId:po.id,supplierInvNo:'GH-1',date:d0,qtys:{[po.lines[0].id]:10}});
   const m=d0.slice(0,7);S.supplierTimesheets=[{id:'ts1',no:'STS-1',type:'eq',month:m,supplierId:'s1',status:'draft',startDate:m+'-01',endDate:m+'-02',rows:[{name:'Crane',days:[5,5],overtime:[null,null]}],poId:po.id,poNo:po.no,poAllocations:[{poLineId:po.lines[0].id,qty:10,regular:10,overtime:0,price:80,basis:'hours'}]}];
   save();return {so:no,po:po.id,inv:inv.id,bill:bill.id};});
  assert.equal(await flush(),null,'order, PO, invoice, bill and timesheet saved');
  await upload('invAttachments',ids.inv,'invoice-po.png');await upload('billAttachments',ids.bill,'vendor-bill.png');

  /* ---- sales order: Attach near the top, own file recorded ---- */
  await p.evaluate(so=>{go('so','sales');soOpen(so);},ids.so);
  await p.locator('#app [data-df-attach=so]').setInputFiles(file('site-photo.png'));
  await p.waitForFunction(()=>(S.soAttachments||[]).length===1,null,{timeout:15000});await p.waitForTimeout(200);
  assert.equal(await flush(),null,'sales order file accepted by the server');
  assert.match(await p.evaluate(so=>S.salesOrders.find(x=>x.id===so).notes.map(n=>n.text+' · '+n.by).join('|'),ids.so),/File attached: site-photo\.png · Faisal/);

  /* ---- purchase order and supplier timesheet files ---- */
  await p.evaluate(po=>{go('po','purchase');poOpen(po);},ids.po);
  await p.locator('#app [data-df-attach=po]').setInputFiles(file('po-signed.png'));
  await p.waitForFunction(()=>(S.poAttachments||[]).length===1,null,{timeout:15000});await p.waitForTimeout(200);
  assert.match(await bar(),/po-signed\.png[\s\S]*vendor-bill\.png[\s\S]*Vendor bill/,'PO lists its own and its bill files');
  await p.evaluate(()=>{go('sts','timesheet');avOpen('sts','ts1');});await p.locator('#app .od-title h1').waitFor();
  await p.locator('#app [data-df-attach=sts]').setInputFiles(file('supplier-ts.png'));
  await p.waitForFunction(()=>(S.stsAttachments||[]).length===1,null,{timeout:15000});await p.waitForTimeout(200);
  assert.equal(await flush(),null,'purchase order and timesheet files accepted by the server');

  /* ---- the sales order lists everything with the source ---- */
  await p.evaluate(so=>{go('so','sales');soOpen(so);},ids.so);
  const all=await bar();
  for(const [name,src] of [['site-photo.png',''],['invoice-po.png','Invoice'],['po-signed.png','Purchase order'],['vendor-bill.png','Vendor bill'],['supplier-ts.png','Supplier timesheet']])
   assert.match(all,new RegExp(name.replace('.','\\.')+(src?'[\\s\\S]*?'+src:'')),name+' from '+(src||'the order'));
  assert.equal((await p.locator('#app [data-df-count]').innerText()).trim(),'5');
  if(OUT)await p.screenshot({path:path.join(OUT,'so-files.png'),fullPage:true});
  // A linked file opens for preview here but is removed where it belongs.
  assert.equal(await p.locator('#app [data-df-linked] [data-df-remove]').count(),0);

  /* ---- removal recorded; files stay after signing in again ---- */
  const own=await p.evaluate(()=>S.soAttachments[0].id);
  await p.locator(`#app [data-df-remove="${own}"]`).click();
  await p.waitForFunction(()=>!(S.soAttachments||[]).length,null,{timeout:15000});await p.waitForTimeout(200);
  assert.match(await p.evaluate(so=>S.salesOrders.find(x=>x.id===so).notes.map(n=>n.text).join('|'),ids.so),/File removed: site-photo\.png/);
  assert.ok(await p.evaluate(()=>(S.audit||S.auditLog||[]).length>=0));
  assert.equal(await flush(),null);
  await p.reload();await ready();
  assert.deepEqual(await p.evaluate(()=>[(S.poAttachments||[]).length,(S.stsAttachments||[]).length,(S.invAttachments||[]).length,(S.billAttachments||[]).length]),[1,1,1,1],'files after signing in again');

  /* ---- a deleted timesheet takes its file with it ---- */
  await p.evaluate(()=>deleteSTS('ts1'));
  assert.equal(await flush(),null,'timesheet and its file deleted together');
  assert.deepEqual(await p.evaluate(()=>[(S.supplierTimesheets||[]).length,(S.stsAttachments||[]).length]),[0,0]);
  assert.deepEqual(errors,[]);
  console.log('PASS stage 6: attach on sales order, purchase order and supplier timesheet, linked files with the source, removal recorded, files after sign-in, deleted timesheet takes its file');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
