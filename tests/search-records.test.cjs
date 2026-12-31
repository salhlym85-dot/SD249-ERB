'use strict';
/* The main search finds every document by number, reference, party or amount and opens that record (owner, 1 Jan 2027). */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'search-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';let n=0;const ok=m=>console.log('PASS '+(++n)+' '+m);
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 try{
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}});
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 // Display-only records held in the page: nothing is saved.
 await p.evaluate(()=>{const d=today(),line={desc:'Crane rental',qty:1,price:12500,cat:'S',unit:'EA',account:'4100'};
  const base={date:d,lines:[{...line,id:'L1'}],net:12500,vat:1875,total:14375};
  S.customers=[{id:'c1',name:'Sample Customer Co.'}];S.suppliers=[{id:'s1',name:'Sample Vendor Est.'}];
  S.quotations=[{...base,id:'QT-1',no:'QT-1',customerId:'c1',status:'draft',kind:'materials'}];
  S.customerPos=[{...base,id:'CPO-1',no:'CPO-1',custPoNo:'PO-CUST-778',customerId:'c1',status:'open',kind:'materials'}];
  S.salesOrders=[{...base,id:'SO-1',no:'SO-1',customerId:'c1',status:'draft',cpoId:'CPO-1',cpoNo:'PO-CUST-778',kind:'materials'}];
  S.purchaseOrders=[{...base,id:'PO-1',no:'PO-1',supplierId:'s1',status:'draft',kind:'materials'}];
  S.bills=[{...base,id:'BILL-1',no:'BILL-1',supplierId:'s1',supplierInvNo:'VINV-991',paid:0,payments:[]}];
  S.payments=[{id:'RCPT-1',no:'RCPT-1',kind:'in',date:d,partnerId:'c1',amount:500,account:'1100',allocations:[]}];
  for(let i=0;i<10;i++)S.journal.push({id:'JE-T'+i,date:d,memo:'Sample entry',lines:[{account:'1100',debit:14375},{account:'4100',credit:14375}]});
  invalidateCommandIndex();});
 const find=q=>p.evaluate(q=>stCommandItems(q).map(x=>x.kind?x.kind+':'+x.id:x.label),q);
 assert.deepEqual(await find('PO-CUST-778'),['cpo:CPO-1','so:SO-1']);
 assert.deepEqual(await find('vinv-991'),['bill:BILL-1']);
 assert.deepEqual(await find('crane nothing'),[]);
 ok('customer PO number and vendor invoice number are found');
 const byAmount=await find('14,375');
 for(const k of ['qt:QT-1','cpo:CPO-1','so:SO-1','po:PO-1','bill:BILL-1'])assert.ok(byAmount.includes(k),k);
 assert.equal(byAmount.filter(x=>x.startsWith('je:')).length,6);
 assert.equal(await p.evaluate(()=>stCommandItems('14375').find(x=>x.more)?.more),4);
 ok('amount search works with or without commas; a long group shows 6 and says how many more');
 assert.deepEqual(await find('vendor 991'),['bill:BILL-1']);
 ok('every typed word must match');
 for(const [q,route,check] of [['QT-1','qt',()=>avState('qt').open],['CPO-1','cpo',()=>avState('cpo').open],['SO-1','so',()=>soUi.open],['PO-1','po',null],['VINV-991','bill',null],['RCPT-1','payin',null]]){
  await p.evaluate(()=>go('dash'));await p.evaluate(()=>stOpenCommand());await p.fill('#stCommandInput',q);
  await p.locator('#stCommandResults .st-cmd-item').filter({has:p.locator(`span:text-is("${q==='VINV-991'?'BILL-1':q}")`)}).first().click();
  const got=await p.evaluate(()=>({view,text:document.querySelector('#app').innerText}));
  assert.equal(got.view,route,q);if(check)assert.ok(await p.evaluate(check),q+' record open');
  assert.match(got.text,/1 \/ 1/,q+' record window, not the list');
  assert.ok(got.text.includes(q==='VINV-991'?'BILL-1':q),q+' shown');
 }
 await p.evaluate(()=>{const b=S.bills[0];S.invoices=[{...b,id:'INV-1',no:'INV-1',customerId:'c1',supplierId:undefined}];S.creditNotes=[{...b,id:'CN-1',no:'CN-1',customerId:'c1',supplierId:undefined}];
  S.payments.push({id:'PAY-1',no:'PAY-1',kind:'out',date:today(),partnerId:'s1',amount:700,account:'1100',allocations:[]});invalidateCommandIndex();});
 for(const [q,route] of [['INV-1','inv'],['CN-1','cnl'],['PAY-1','payout'],['JE-T3','je']]){
  await p.evaluate(()=>{go('dash');stOpenCommand();});await p.fill('#stCommandInput',q);await p.press('#stCommandInput','Enter');
  const got=await p.evaluate(()=>({view,text:document.querySelector('#app').innerText}));
  assert.equal(got.view,route,q);assert.match(got.text,/\d+ \/ \d+/,q+' record window');assert.ok(got.text.includes(q),q+' shown');
 }
 ok('clicking a result opens that record: quotation, customer PO, sales order, purchase order, vendor bill, receipt, invoice, credit note, payment, journal entry');
 const hidden=await p.evaluate(()=>{const real=ERPCloud.state.user,active=ERPCloud.active;ERPCloud.state.user={role:'custom',permissions:{sales:'read'}};invalidateCommandIndex();
  const r={active,kinds:stCommandItems('14375').map(x=>x.kind)};ERPCloud.state.user=real;invalidateCommandIndex();return r;});
 assert.ok(hidden.active&&hidden.kinds.includes('so')&&!hidden.kinds.some(k=>['po','bill','je','payin','payout'].includes(k)),JSON.stringify(hidden));
 ok('records the user may not view are never listed');
 const ms=await p.evaluate(()=>{const base=S.invoices[0]||{date:today(),customerId:'c1',total:14375,lines:[]};
  S.invoices=Array.from({length:20000},(_,i)=>({...base,id:'INV-S'+i,no:'INV-S'+i,customerId:'c1',total:i+0.5}));invalidateCommandIndex();
  let t=performance.now();stCommandItems('a');const first=performance.now()-t;t=performance.now();for(const q of ['INV-S19999','sample','14375','crane'])stCommandItems(q);return {first,typing:(performance.now()-t)/4};});
 console.log('timing ms',JSON.stringify(ms));assert.ok(ms.first<2500&&ms.typing<300);
 ok('20,000 records: first search and each further keystroke stay fast');
 assert.deepEqual(errors,[]);console.log('All '+n+' checks passed');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
