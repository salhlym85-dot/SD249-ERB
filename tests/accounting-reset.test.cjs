'use strict';
/* Owner (30 Dec 2026): before the final e-invoicing link the test accounting is removed. The administrator removes
   every accounting record from Settings after a preview and a typed confirmation; master data and orders stay, the
   orders' invoiced and billed quantities return to zero, numbering and the e-invoicing counter start again, the result
   passes the full integrity check, and the first new invoice is number one. Other users cannot do it. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'acc-reset-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 async function api(p,method='GET',body,cookie){const r=await fetch(base+'/api/'+p,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json().catch(()=>({})),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 const admin=(await api('setup','POST',{username:'faisal',name:'Faisal',password})).cookie;
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
 seed.customers=[{id:'c1',name:'Zamil Operations',terms:30,vatNo:'310000000000003'}];seed.suppliers=[{id:'s1',name:'Steel Traders',terms:30,vatNo:'311111111100003'}];
 seed.settings={...(seed.settings||{}),g1:{...(seed.settings?.g1||{}),billFileRequired:false}};
 assert.equal((await api('data','PUT',{baseRev:0,data:seed},admin)).status,200);
 assert.equal((await api('users','POST',{username:'editor',name:'Editor',password,role:'editor'},admin)).status,200);
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 const flush=()=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(ERPCloud.state.conflict||!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 const ready=()=>p.waitForFunction(()=>window.ERPCloud?.state?.user&&typeof VIEWS!=='undefined'&&Array.isArray(S.invoices));
 try{
  await p.goto('/');await p.locator('input[name=username]').fill('faisal');await p.locator('input[name=password]').fill(password);await p.locator('#submit').click();await ready();
  // Test accounting: an order invoiced, a vendor bill, a manual journal entry.
  const so=await p.evaluate(()=>{const d0=today(),no=nextNo('SO');S.salesOrders.push({id:no,no,date:d0,customerId:'c1',kind:'service',status:'confirmed',lines:[{id:no+'-L1',desc:'Supervision',unit:'MONTH',qty:2,price:1000,cat:'S',account:'4100',invoicedQty:0}],net:2000,vat:300,total:2300});save();
   createInvoice({soId:no,date:d0,qtys:{[no+'-L1']:1},custPoNo:'PO-1'});
   createBill({direct:true,supplierId:'s1',supplierInvNo:'ST-1',date:d0,lines:[{desc:'Supplies',account:S.coa.find(a=>a.type==='expense'&&a.active!==false).code,cat:'S',unit:'EA',qty:1,price:100}]});save();return no;});
  assert.equal(await flush(),null,'test accounting saved');
  const before=await p.evaluate(()=>({inv:S.invoices.length,icv:S.icv,je:S.journal.length,bills:S.bills.length}));
  assert.ok(before.inv===1&&before.icv>=1&&before.je>=2&&before.bills===1,JSON.stringify(before));

  /* ---- other users cannot; a wrong confirmation is refused ---- */
  const ed=(await api('login','POST',{username:'editor',password})).cookie;
  assert.equal((await api('reset-accounting','POST',{dryRun:true},ed)).status,403,'editor refused');
  const dry=await api('reset-accounting','POST',{dryRun:true},admin);
  assert.equal((await api('reset-accounting','POST',{confirm:'yes',baseRev:dry.body.rev},admin)).status,400,'typed confirmation required');

  /* ---- the administrator previews and removes from Settings ---- */
  await p.evaluate(()=>{go('set');stlOpen('data');});const card=p.locator('#app [data-accounting-reset]');await card.locator('summary').click();
  await card.locator('[data-reset-preview]').click();await card.locator('[data-reset-counts]').waitFor();
  assert.match(await card.locator('[data-reset-counts]').innerText(),/Customer invoices\s+1[\s\S]*Vendor bills\s+1/);
  await card.locator('[data-reset-confirm]').fill('RESET ACCOUNTING');
  await Promise.all([p.waitForEvent('load'),card.locator('[data-reset-go]').click()]);await ready();
  const after=await p.evaluate(so=>({inv:S.invoices.length,cn:S.creditNotes.length,je:S.journal.length,bills:S.bills.length,icv:S.icv,cust:S.customers.length,sup:S.suppliers.length,coa:S.coa.length>0,
   so:S.salesOrders.find(x=>x.id===so)?.lines[0].invoicedQty}),so);
  assert.deepEqual(after,{inv:0,cn:0,je:0,bills:0,icv:0,cust:1,sup:1,coa:true,so:0},'accounting empty, master data and the order kept');
  const integrity=(await api('integrity','GET',undefined,admin)).body;assert.equal(integrity.count,0,'full integrity check: '+JSON.stringify(integrity.issues||[]).slice(0,300));
  console.log('PASS the administrator removes the test accounting; master data and orders stay; integrity holds');

  /* ---- the next invoice starts again at number one ---- */
  await p.evaluate(so=>{createInvoice({soId:so,date:today(),qtys:{[so+'-L1']:1},custPoNo:'PO-1'});save();},so);
  assert.equal(await flush(),null,'first new invoice accepted');
  const first=await p.evaluate(()=>({no:S.invoices[0].no,icv:S.invoices[0].icv,je:S.journal[0]?.id}));
  assert.equal(first.icv,1);assert.match(first.no,/-0001$/);
  console.log('PASS the first new invoice is number one with counter 1: '+first.no);
  // A second reset is refused once the server holds e-invoicing documents (store check), here allowed: still empty store.
  assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
