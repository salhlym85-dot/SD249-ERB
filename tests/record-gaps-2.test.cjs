'use strict';
/* Remaining gaps from the system audit (24 Dec 2026). Isolated server, synthetic data.
   - RFQs: Cancel request (reason required; a linked purchase request goes back to Approved), Close the rest of a
     partly ordered request (the purchase request counts as ordered); closed requests refuse prices and orders.
   - Warehouses: Edit code and name (unique code); an emptied warehouse can be deactivated, one with stock cannot.
   - Advances / loans: Edit and Delete while nothing is repaid; after a repayment only type, reference and monthly
     deduction change and Delete is gone.
   Every step is accepted by the server; a read-only user sees none of these actions. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'record-gaps-2-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 let promptAnswer='Supplier prices too high';
 async function session(username){const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:1000}}),p=await ctx.newPage();
  p.on('pageerror',e=>errors.push(username+': '+e.message));p.on('dialog',d=>d.type()==='prompt'?d.accept(promptAnswer):d.accept());
  return {ctx,p,login:async()=>{assert.ok((await p.request.fetch('/api/login',{method:'POST',data:{username,password},headers:{'X-ERP':'1'}})).ok());await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');}};}
 const flush=p=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 const toast=p=>p.evaluate(()=>document.getElementById('toast')?.textContent||'');
 const sheetButtons=async p=>(await p.locator('#app .od-btns button, #app .record-actions button').allInnerTexts()).map(t=>t.trim());
 const click=async(p,label)=>{await p.locator('#app .od-btns button, #app .record-actions button').filter({hasText:label}).first().click();await p.waitForTimeout(150);};
 try{
  const A=await session('faisal'),p=A.p;
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
  seed.suppliers=[{id:'s1',name:'Al Rajhi Steel',terms:30,vatNo:'300000000000003'},{id:'s2',name:'Gulf Hire',terms:15,vatNo:'310000000000003'}];
  seed.items=[{id:'m1',code:'SA-MT-1',name:'Steel plate',type:'material',salesAccount:'4100',expenseAccount:'5200',inventoryAccount:'1435',payableAccount:'2000',unit:'EA',price:1000,cat:'S'}];
  seed.employees=[{id:'e1',no:'EMP-1',name:'Omar Ali',status:'active',hireDate:'2024-01-01',nationality:'Pakistan',basic:4000,housing:1000,transport:400,other:0,gosiEmpPct:0,gosiErPct:2,leaveDays:21}];
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username:'reader',name:'Reader',role:'viewer',password},headers:{'X-ERP':'1'}})).ok());
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  const ids=await p.evaluate(()=>{const d0=today();
   (S.purchaseRequests=S.purchaseRequests||[]).push({id:'prf1',no:'PRF-2026/12-0001',date:d0,requestedBy:'Site',department:'Ops',purpose:'Cement',priority:'Normal',lines:[{desc:'Cement',qty:100,estPrice:18,unit:'BAG'}],status:'approved',approvedBy:'Faisal',approvedOn:d0});
   erpPrfRfq('prf1');
   const r1=S.rfqs.at(-1);
   const r2=g1CreateRfq({date:d0,requestedBy:'Store',lines:[{desc:'Bolts',unit:'EA',qty:10},{desc:'Nuts',unit:'EA',qty:10}]});
   r2.quotes=[{supplierId:'s1',prices:{[r2.lines[0].id]:5},lead:'',note:'',date:d0}];r2.status='sent';
   const wh=createWarehouse({code:'DMM',name:'Dammam yard'});
   S.employeeLoans=[{id:'ln1',empId:'e1',kind:'Salary advance',date:d0,amount:1500,balance:1500,monthly:500,status:'active',reference:'ADV-1'},
     {id:'ln2',empId:'e1',kind:'Employee loan',date:d0,amount:3000,balance:2500,monthly:500,status:'active',reference:'LN-2'}];
   // A legacy salary receipt already deducted 500 from the second loan.
   S.salarySlips=[{id:'SLP-1',empId:'e1',month:d0.slice(0,7),date:d0,status:'issued',deductions:[{loanId:'ln2',amount:500}]}];
   save();return {r1:r1.id,r2:r2.id,wh:wh.id};});
  assert.equal(await flush(p),null,'sample data saved');

  /* ---- RFQ from a purchase request: cancel ---- */
  await p.evaluate(id=>{go('rfq','purchase');avOpen('rfq',id);},ids.r1);
  let bt=await sheetButtons(p);assert.ok(bt.includes('Cancel request')&&!bt.includes('Close the rest'),bt.join(', '));
  promptAnswer='';await click(p,'Cancel request');
  assert.notEqual(await p.evaluate(id=>S.rfqs.find(x=>x.id===id).status,ids.r1),'cancelled','a reason is required');
  promptAnswer='Project postponed';await click(p,'Cancel request');
  const c1=await p.evaluate(id=>{const r=S.rfqs.find(x=>x.id===id),q=S.purchaseRequests.find(x=>x.id==='prf1');return {st:r.status,why:r.closeReason,prf:q.status,rfqId:q.rfqId||'',text:document.querySelector('#app .od-sheet')?.innerText||''};},ids.r1);
  assert.equal(c1.st,'cancelled');assert.equal(c1.why,'Project postponed');assert.equal(c1.prf,'approved','purchase request back to Approved');assert.equal(c1.rfqId,'');
  assert.match(c1.text,/Reason cancelled[\s\S]*Project postponed/);
  if(OUT)await p.screenshot({path:path.join(OUT,'rfq-cancelled.png')});
  bt=await sheetButtons(p);assert.ok(!bt.includes('Cancel request'));
  assert.equal(await p.locator('#app .od-sheet select[onchange*="g1RfqAddSupplier"]').count(),0,'no Add supplier on a cancelled request');
  await p.evaluate(id=>g1RfqAddSupplier(id,'s1'),ids.r1);assert.match(await toast(p),/already closed/);
  await p.evaluate(id=>g1RfqOrder(id,'best'),ids.r1);assert.match(await toast(p),/cancelled/);
  assert.equal(await flush(p),null,'cancelled request accepted by the server');
  // The purchase request can be sent for quotes again.
  assert.equal(await p.evaluate(()=>{erpPrfRfq('prf1');return S.purchaseRequests.find(x=>x.id==='prf1').status;}),'rfq');
  assert.equal(await flush(p),null);

  /* ---- partly ordered RFQ: close the rest ---- */
  await p.evaluate(id=>{g1RfqOrder(id,'best');avState('rfq').open='';avOpen('rfq',id);},ids.r2);
  assert.equal(await p.evaluate(id=>S.rfqs.find(x=>x.id===id).status,ids.r2),'partial');
  bt=await sheetButtons(p);assert.ok(bt.includes('Close the rest')&&!bt.includes('Cancel request'),bt.join(', '));
  assert.equal(await p.evaluate(id=>{rfqClose(id,'cancelled');return S.rfqs.find(x=>x.id===id).status;},ids.r2),'partial','cannot cancel once ordered');
  promptAnswer='Nuts bought locally';await click(p,'Close the rest');
  assert.deepEqual(await p.evaluate(id=>{const r=S.rfqs.find(x=>x.id===id);return [r.status,r.closeReason];},ids.r2),['closed','Nuts bought locally']);
  assert.equal(await flush(p),null);

  /* ---- warehouses ---- */
  await p.evaluate(id=>{go('invwh','inventory');avOpen('invwh',id);},ids.wh);
  bt=await sheetButtons(p);assert.ok(bt.includes('Edit')&&bt.includes('Deactivate'),bt.join(', '));
  await click(p,'Edit');
  await p.locator('#whEdit input[name=code]').fill('MAIN');await p.locator('#whEdit button',{hasText:'Save'}).click();await p.waitForTimeout(100);
  assert.match(await p.locator('#whEdit [data-err]').innerText(),/already exists/);
  if(OUT)await p.screenshot({path:path.join(OUT,'warehouse-edit.png')});
  await p.locator('#whEdit input[name=code]').fill('dmm2');await p.locator('#whEdit input[name=name]').fill('Dammam yard 2');
  await p.locator('#whEdit button',{hasText:'Save'}).click();await p.waitForTimeout(150);
  assert.deepEqual(await p.evaluate(id=>{const w=S.warehouses.find(x=>x.id===id);return [w.code,w.name];},ids.wh),['DMM2','Dammam yard 2']);
  assert.equal(await flush(p),null);
  // Stock in, then out: emptied warehouse can be deactivated; with stock it cannot.
  await p.evaluate(id=>{toggleWh(id);toggleWh(id);createStockReceipt({date:today(),whId:id,offsetAcc:S.coa.find(a=>a.type==='equity'&&a.active!==false).code,lines:[{itemId:'m1',qty:5,unitCost:100}]});},ids.wh);
  assert.equal(await p.evaluate(id=>stkQty('m1',id),ids.wh),5);
  await p.evaluate(id=>toggleWh(id),ids.wh);assert.match(await toast(p),/still holds stock of 1 product/);
  assert.notEqual(await p.evaluate(id=>S.warehouses.find(x=>x.id===id).active,ids.wh),false);
  await p.evaluate(id=>{createStockIssue({date:today(),whId:id,costAcc:S.coa.find(a=>a.type==='expense'&&a.active!==false).code,lines:[{itemId:'m1',qty:5}]});},ids.wh);
  assert.equal(await p.evaluate(id=>stkQty('m1',id),ids.wh),0);
  await p.evaluate(id=>toggleWh(id),ids.wh);
  assert.equal(await p.evaluate(id=>S.warehouses.find(x=>x.id===id).active,ids.wh),false,'emptied warehouse deactivated');
  assert.equal(await flush(p),null);

  /* ---- advances and loans ---- */
  await p.evaluate(()=>{go('hrloans','hr');avOpen('hrloans','ln1');});
  bt=await sheetButtons(p);assert.ok(bt.includes('Edit')&&bt.includes('Delete'),bt.join(', '));
  await click(p,'Edit');
  const form=p.locator('form[onsubmit*="saveLoanEdit"]');assert.equal(await form.count(),1,'edit form inside the open loan');
  await form.locator('input[name=amount]').fill('2000');await form.locator('input[name=monthly]').fill('400');await form.locator('input[name=reference]').fill('ADV-1A');
  await form.locator('button',{hasText:'Save changes'}).click();await p.waitForTimeout(150);
  assert.deepEqual(await p.evaluate(()=>{const l=S.employeeLoans.find(x=>x.id==='ln1');return [l.amount,l.balance,l.monthly,l.reference];}),[2000,2000,400,'ADV-1A']);
  assert.equal(await flush(p),null);
  await p.evaluate(()=>avOpen('hrloans','ln2'));
  bt=await sheetButtons(p);assert.ok(bt.includes('Edit')&&!bt.includes('Delete'),'repaid loan: no Delete: '+bt.join(', '));
  await click(p,'Edit');
  assert.ok(await p.locator('form[onsubmit*="saveLoanEdit"] input[name=amount]').isDisabled(),'amount locked after repayments');
  if(OUT)await p.screenshot({path:path.join(OUT,'loan-edit-locked.png')});
  await p.locator('form[onsubmit*="saveLoanEdit"] input[name=monthly]').fill('250');
  await p.locator('form[onsubmit*="saveLoanEdit"] button',{hasText:'Save changes'}).click();await p.waitForTimeout(150);
  assert.deepEqual(await p.evaluate(()=>{const l=S.employeeLoans.find(x=>x.id==='ln2');return [l.amount,l.balance,l.monthly];}),[3000,2500,250]);
  await p.evaluate(()=>deleteLoan('ln2'));assert.match(await toast(p),/cannot be deleted/);
  await p.evaluate(()=>avOpen('hrloans','ln1'));await click(p,'Delete');
  assert.deepEqual(await p.evaluate(()=>S.employeeLoans.map(l=>l.id)),['ln2']);
  assert.equal(await flush(p),null,'loan changes accepted by the server');

  /* ---- read-only user ---- */
  const R=await session('reader');await R.login();
  await R.p.evaluate(id=>{go('rfq','purchase');avOpen('rfq',id);},ids.r1);
  bt=await sheetButtons(R.p);assert.ok(!bt.some(t=>/Cancel request|Close the rest/.test(t)),'reader rfq: '+bt.join(', '));
  await R.p.evaluate(()=>{go('hrloans','hr');avOpen('hrloans','ln2');});
  bt=await sheetButtons(R.p);assert.ok(!bt.includes('Edit')&&!bt.includes('Delete'),'reader loan: '+bt.join(', '));
  await R.ctx.close();

  /* ---- Arabic ---- */
  await p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await p.evaluate(id=>{go('rfq','purchase');avOpen('rfq',id);},ids.r1);
  const ar=await p.locator('#app .od-sheet').innerText();assert.match(ar,/ملغى/);assert.match(ar,/سبب الإلغاء/);

  assert.deepEqual(errors,[]);
  console.log('PASS record gaps 2: RFQ cancel/close with PRF, warehouse edit/deactivate, loan edit/delete, reader, Arabic');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
