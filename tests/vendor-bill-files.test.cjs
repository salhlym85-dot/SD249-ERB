'use strict';
/* Owner's decision (26 Dec 2026): a vendor bill is posted only with the vendor's invoice file, also a direct bill,
   and the server enforces it: a new bill without a file is refused, a posted bill keeps at least one file. Imported
   history is accepted from the administrator; the company control can turn the rule off. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'bill-files-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
const PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 const flush=()=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(ERPCloud.state.conflict||!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 // Wait for the company data itself: S holds an empty company (with a bills list) until the data has loaded.
 const reload=async()=>{await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined'&&Array.isArray(S.bills));};
 const toast=()=>p.evaluate(()=>document.getElementById('toast')?.textContent||'');
 try{
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
  seed.suppliers=[{id:'s1',name:'Steel Traders',terms:30,vatNo:'311111111100003'}];
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');

  /* ---- the server refuses a new bill without a file ---- */
  await reload();
  const err=await p.evaluate(async()=>{const d={direct:true,supplierId:'s1',supplierInvNo:'ST-1',date:today(),lines:[{desc:'Office supplies',account:S.coa.find(a=>a.type==='expense'&&a.active!==false).code,cat:'S',unit:'EA',qty:1,price:100}]};createBill(d);save();
   await new Promise(r=>{const t=setInterval(()=>{if(ERPCloud.state.conflict||!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||'';});
  assert.match(err,/Attach the vendor's invoice file before posting/,'server refuses: '+err);
  console.log('PASS the server refuses a vendor bill without the vendor file');

  /* ---- the direct bill form needs the file, then posts with it beside the bill ---- */
  await reload();
  await p.evaluate(()=>{go('bill','accounting');ui.newOpen.dbill=true;render();});
  const f=p.locator('form[onsubmit="return saveBillDirect(event)"]');await f.waitFor();
  await f.locator('[name=supplierId]').selectOption('s1');await f.locator('[name=supplierInvNo]').fill('ST-2');
  await p.evaluate(()=>{const box=document.getElementById('dbillL');if(!box.children.length)addLine('dbillL');const r=box.lastElementChild;r.querySelector('.ld').value='Office supplies';r.querySelector('.la').value=S.coa.find(a=>a.type==='expense'&&a.active!==false).code;r.querySelector('.lq').value=1;r.querySelector('.lp').value=100;});
  await f.locator('button[value=finalize]').click();await p.waitForTimeout(200);
  assert.match(await toast(),/Attach the vendor's invoice/);assert.equal(await p.evaluate(()=>S.bills.length),0);
  await f.locator('[data-bill-file]').setInputFiles({name:'ST-2.png',mimeType:'image/png',buffer:Buffer.from(PNG,'base64')});
  await f.locator('button[value=finalize]').click();
  await p.waitForFunction(()=>S.bills.length===1,null,{timeout:15000});
  assert.equal(await flush(),null,'direct bill with its file accepted by the server');
  const bill=await p.evaluate(()=>({id:S.bills[0].id,files:(S.billAttachments||[]).filter(a=>a.billId===S.bills[0].id).length}));
  assert.equal(bill.files,1);
  console.log('PASS a direct vendor bill posts only with its file');

  /* ---- a posted bill keeps its last file, also on the server ---- */
  const kept=await p.evaluate(async id=>{S.billAttachments=S.billAttachments.filter(a=>a.billId!==id);save();
   await new Promise(r=>{const t=setInterval(()=>{if(ERPCloud.state.conflict||!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||'';},bill.id);
  assert.match(kept,/must keep at least one attachment/);
  console.log('PASS the server keeps the last file of a posted bill');

  /* ---- imported history from the administrator; the company control can turn the rule off ---- */
  await reload();
  assert.equal(await p.evaluate(async()=>{atomicRun(()=>{const b=createBill({direct:true,supplierId:'s1',supplierInvNo:'HIST-1',date:today(),lines:[{desc:'Old bill',account:S.coa.find(a=>a.type==='expense'&&a.active!==false).code,cat:'S',unit:'EA',qty:1,price:50}]});S.bills.find(x=>x.id===b.id).imported=true;});
   await new Promise(r=>{const t=setInterval(()=>{if(ERPCloud.state.conflict||!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;}),null,'imported history accepted from the administrator');
  await p.evaluate(()=>{S.settings={...S.settings,g1:{...(S.settings?.g1||{}),billFileRequired:false}};save();});assert.equal(await flush(),null);
  assert.equal(await p.evaluate(async()=>{createBill({direct:true,supplierId:'s1',supplierInvNo:'ST-3',date:today(),lines:[{desc:'Office supplies',account:S.coa.find(a=>a.type==='expense'&&a.active!==false).code,cat:'S',unit:'EA',qty:1,price:10}]});save();
   await new Promise(r=>{const t=setInterval(()=>{if(ERPCloud.state.conflict||!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;}),null,'control off: no file needed');
  console.log('PASS imported history and the company control');
  assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
