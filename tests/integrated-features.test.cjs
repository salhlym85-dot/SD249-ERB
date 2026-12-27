'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-addon-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const password='Local-Feature-test-Password-123';
 async function api(p,method,body,cookie){const r=await fetch(base+'/api/'+p,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 const admin=await api('setup','POST',{username:'admin',name:'Test Admin',password});assert.equal(admin.status,200);
 const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
 seed.suppliers=[{id:'s1',name:'TEST SUPPLIER',vatNo:'300000000000003',terms:30}];
 seed.customers=[{id:'c1',name:'TEST CUSTOMER',vatNo:'300000000000003',terms:30,address:'Test address'}];
 seed.company={...seed.company,nameEn:'TEST COMPANY',nameAr:'TEST COMPANY AR',vatNo:'300000000000003',crn:'1234567890',street:'Test Street',city:'Test City'};
 seed.invSettings={...seed.invSettings,nonStock:true,autoReceive:false};
 seed.supplierTimesheets=[{id:'ts1',no:'TS-TEST',type:'eq',month:'2026-12',supplierId:'s1',status:'approved',startDate:'2026-12-01',endDate:'2026-12-02',holidayDates:['2026-12-02'],rows:[{name:'TEST CRANE',driverName:'TEST DRIVER',days:[8.5,null],overtime:[null,2.5],dayStates:['work','off']}]}];
 // Not a test of vendor bill files: the company control is off here (tests/vendor-bill-files covers it).
 seed.settings={...(seed.settings||{}),g1:{...(seed.settings?.g1||{}),billFileRequired:false}};
 assert.equal((await api('data','PUT',{baseRev:0,data:seed},admin.cookie)).status,200);
 assert.equal((await api('users','POST',{username:'buyer',name:'Test Buyer',password,role:'custom',permissions:{purchase:'write'}},admin.cookie)).status,200);
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--disable-background-networking']});
 try{
  const login=async username=>{const p=await browser.newPage({viewport:{width:1440,height:1000}});await p.goto(base);await p.locator('[name=username]').fill(username);await p.locator('[name=password]').fill(password);await p.locator('#submit').click();await p.waitForSelector('#clUser');await p.waitForFunction(()=>document.querySelector('#nav .appname'));return p;};
  const p=await login('admin'),errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
  const wait=()=>p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
  assert.equal(await p.evaluate(()=>S.invSettings.nonStock),true);assert.equal(await p.locator('#rail button[onclick="openApp(\'inventory\')"]').count(),1);
  await p.evaluate(()=>go('prf'));await p.getByRole('button',{name:'New request',exact:true}).click();
  let form=p.locator('form[onsubmit="return erpPrfSave(event)"]');await form.locator('[name=purpose]').fill('Test procurement');await form.locator('[name=supplierId]').selectOption('s1');
  await form.locator('.pl-desc').first().fill('Test rental service');await form.locator('.pl-qty').first().fill('2');await form.locator('.pl-price').first().fill('10');
  await form.getByRole('button',{name:'Submit for approval'}).click();await p.waitForFunction(()=>S.purchaseRequests?.length===1);await wait();
  // The saved request opens in its record window; its actions are in the action bar.
  await p.locator('#app .od-btns').getByRole('button',{name:'Approve',exact:true}).click();await p.waitForFunction(()=>S.purchaseRequests[0].status==='approved');await wait();
  let popPromise=p.waitForEvent('popup');await p.getByRole('button',{name:'Print / PDF',exact:true}).click();let pop=await popPromise;await pop.waitForFunction(()=>/PURCHASE REQUEST FORM/.test(document.body?.innerText||''));assert.match(await pop.locator('body').innerText(),/PURCHASE REQUEST FORM/);await pop.close();
  await p.getByRole('button',{name:'Raise PO',exact:true}).click();form=p.locator('#prfConv form');await form.locator('[name=a_0]').selectOption('5200');await form.getByRole('button',{name:'Create purchase order'}).click();await p.waitForFunction(()=>S.purchaseRequests[0].status==='ordered');await wait();
  assert.equal(await p.evaluate(()=>S.purchaseOrders[0].prfId),await p.evaluate(()=>S.purchaseRequests[0].id));assert.equal(await p.evaluate(()=>S.purchaseOrders[0].status),'draft');
  console.log('PASS request form, approval, print, draft PO linkage');
  const extraImports=await p.evaluate(()=>{
    const common={date:today(),description:'Test imported rental',quantity:'1',unit_price:'20',vat_category:'S',unit:'HR'};
    const quote={...common,quotation_ref:'TEST-Q-IMPORT',customer:'TEST CUSTOMER',account_code:'4100'};
    const po={...common,po_ref:'TEST-PO-IMPORT',supplier:'TEST SUPPLIER',account_code:'5200'};
    for(const [kind,row] of [['quotations',quote],['purchaseorders',po]]){const v=checkImport(kind,[row]);if(v.errs.length)throw Error(v.errs.join(';'));pendingImport={kind,plan:v.plan};applyImport();if(!checkImport(kind,[row]).errs.length)throw Error('Duplicate import not rejected: '+kind);}
    return {q:S.quotations.find(x=>x.importRef==='TEST-Q-IMPORT'),p:S.purchaseOrders.find(x=>x.importRef==='TEST-PO-IMPORT')};
  });
  assert.equal(extraImports.q.status,'draft');assert.equal(extraImports.p.status,'draft');await wait();
  // Import new-format timesheet with explicit dates, overtime and holiday; no postings.
  const imports=await p.evaluate(()=>{const row={supplier:'TEST SUPPLIER',month:'2026-12',type:'EQ',start_date:'2026-12-03',end_date:'2026-12-04',equipment_or_name:'TEST LOADER',driver_name:'TEST DRIVER',date:'2026-12-03',hours:'8.50',overtime_hours:'2.50',official_holiday:'yes'};const v=checkImport('supts',[row]);if(v.errs.length)throw Error(v.errs.join(';'));pendingImport={kind:'supts',plan:v.plan};applyImport();return {doc:S.supplierTimesheets.at(-1),duplicate:checkImport('supts',[row]).errs};});
  assert.deepEqual(imports.doc.holidayDates,['2026-12-03']);assert.equal(imports.doc.rows[0].overtime[0],2.5);assert.equal(imports.doc.status,'draft');assert.ok(imports.duplicate.length);await wait();
  await p.evaluate(()=>go('invwh'));await p.getByRole('button',{name:'Enable tracked materials'}).click();await p.waitForFunction(()=>S.invSettings.autoReceive===true);await wait();
  const linked=await p.evaluate(()=>{
    const item=addItem({code:'TEST-MAT',name:'TEST MATERIAL',type:'material',cat:'S',unit:'EA',price:20,cost:10});
    const id=(item?.id||S.items.find(x=>x.code==='TEST-MAT').id);
    const bill=createBill({direct:true,supplierId:'s1',supplierInvNo:'TEST-BILL-01',date:today(),stsId:'ts1',lines:[{itemId:id,desc:'TEST MATERIAL',unit:'EA',qty:5,price:10,cat:'S',account:'5210'}]});
    let duplicated=false;try{createBill({direct:true,supplierId:'s1',supplierInvNo:'TEST-BILL-02',date:today(),stsId:'ts1',lines:[{desc:'Test rental',qty:1,price:5,cat:'S',account:'5200'}]});}catch(e){duplicated=/unbilled timesheet/.test(e.message);}
    save();return {bill,ts:S.supplierTimesheets.find(x=>x.id==='ts1'),moves:S.stockMoves.filter(m=>m.src==='BILL:'+bill.id),duplicated,account:S.journal.find(j=>j.id===bill.jeId).lines};
  });
  assert.equal(linked.ts.billId,linked.bill.id);assert.equal(linked.bill.stsId,'ts1');assert.equal(linked.moves.reduce((a,m)=>a+m.qty,0),5);assert.ok(linked.duplicated);assert.ok(linked.account.some(l=>l.account==='1435'&&l.debit===50));await wait();
  assert.equal(await p.evaluate(()=>S.invSettings.allowNegative),false);
  const sales=await p.evaluate(()=>{const item=S.items.find(i=>i.code==='TEST-MAT');const d={direct:true,customerId:'c1',date:today(),lines:[{itemId:item.id,desc:item.name,account:'4112',qty:2,price:20,cat:'S',unit:'EA'}]};const inv=createInvoice(d);let lowStock=false;try{createInvoice({...d,lines:[{...d.lines[0],qty:4}]});}catch(e){lowStock=true;}save();return {inv,lowStock,qty:S.stockMoves.filter(m=>m.itemId===item.id).reduce((n,m)=>n+m.qty,0),cogs:S.journal.find(j=>j.id===inv.cogsJeId).lines};});
  // Stock on hand is not a condition (owner, 23 Dec 2026): invoicing 4 with 3 on hand goes through and stock shows -1.
  assert.equal(sales.lowStock,false);assert.equal(sales.qty,-1);assert.ok(sales.cogs.some(l=>l.account==='5210'&&l.debit===20));await wait();
  await p.evaluate(()=>go('soprofit'));assert.match(await p.locator('#app').innerText(),/Profit by Order & Project/);
  assert.equal(await p.locator('[data-pf-kpi=inv] b').innerText(),'0.00','orders only by default');
  await p.locator('[data-pf-direct]').check();
  assert.equal(await p.locator('[data-pf-kpi=inv] b').innerText(),'120.00');assert.equal(await p.locator('[data-pf-kpi=profit] b').innerText(),'60.00');
  await p.evaluate(()=>go('balconf'));assert.match(await p.locator('#app').innerText(),/Balance confirmations/);
  await p.locator('#app').getByRole('button',{name:'Vendors',exact:true}).click();
  popPromise=p.waitForEvent('popup');await p.locator('button[onclick="erpBcPrint(\'s1\')"]').click();pop=await popPromise;assert.match(await pop.locator('body').innerText(),/BALANCE CONFIRMATION/i);await pop.close();await wait();
  assert.equal(await p.evaluate(()=>S.balConfirmations.length),1);
  const attendance=await p.evaluate(()=>{S.employees.push({id:'emp-test',name:'TEST ATTENDANCE',identityNo:'TEST-ID',status:'active'});const row={identity_no:'TEST-ID',date:today(),check_in:'07:00',check_out:'15:30'};const v=checkImport('attendance',[row]);if(v.errs.length)throw Error(v.errs.join(';'));pendingImport={kind:'attendance',plan:v.plan};applyImport();return S.attendance.find(a=>a.empId==='emp-test');});
  assert.equal(attendance.hours,8.5);await wait();
  const buyer=await login('buyer');await buyer.evaluate(()=>go('prf'));assert.equal(await buyer.evaluate(()=>ERPAccess.viewAllowed(ERPCloud.state.user,'balconf')),false);assert.equal(await buyer.evaluate(()=>ERPAccess.viewAllowed(ERPCloud.state.user,'soprofit')),false);assert.ok(await buyer.evaluate(()=>S.purchaseRequests.length===1));
  const denied=await buyer.evaluate(async()=>{const current=S.purchaseRequests.slice();const r=await fetch('api/data',{method:'PATCH',headers:{'Content-Type':'application/json','X-ERP':'1'},body:JSON.stringify({baseRev:ERPCloud.state.rev,changes:{purchaseRequests:[...current,{id:'illegal-approval',no:'ILLEGAL',status:'approved'}]},remove:[]})});return r.status;});assert.equal(denied,403);
  await buyer.close();assert.deepEqual(errors,[]);
  console.log('PASS updated timesheet import, atomic bill linkage, stock receipt, report routes, balance letter and permissions');
  const rentalCheck=await p.evaluate(()=>{
    const it={id:'roller',type:'rental',price:900,cost:700,unit:'HR'};
    S.items.push(it);
    const po={id:'hire',lines:[{id:'hire-line',itemId:it.id,price:375,qty:8}]};
    S.purchaseOrders.push(po);
    const count=S.stockMoves.length;
    materialMove({poId:po.id,lines:[{poLineId:'hire-line',qty:8}]},true);
    const result=[productLinePrice(it,true),productLinePrice(it,false,'c1'),S.stockMoves.length-count];
    S.purchaseOrders.pop();S.items.pop();
    return result;
  });
  assert.deepEqual(rentalCheck,['','',0]);
  const example=await p.evaluate(()=>{
    const date=today(),it=addItem({code:'COMP',name:'Compressor',type:'material',unit:'EA',cat:'S'});
    const line={itemId:it.id,desc:it.name,qty:3,unit:'EA',cat:'S',price:500};
    const po={id:'PO-C',no:'PO-C',supplierId:'s1',status:'confirmed',date,lines:[{...line,id:'pl'}]};
    const so={id:'SO-C',no:'SO-C',cpoNo:'PO-C',customerId:'c1',status:'confirmed',date,lines:[{...line,qty:2,id:'sl',price:800,account:'4112'}]};
    S.purchaseOrders.push(po);S.salesOrders.push(so);
    const g={id:'g',no:'GR-C',date,poId:po.id,supplierId:'s1',lines:[{poLineId:'pl',qty:3}]};
    const d={id:'d',no:'DN-C',date,soId:so.id,customerId:'c1',status:'delivered',rows:[{soLineId:'sl',qty:2}]};
    const balance=()=>[stkQty(it.id),stkValue(it.id)];
    const n=S.journal.length;
    materialMove(g,true);(S.poReceipts??=[]).push(g);
    const receipt=balance();
    materialMove(d,false);(S.deliveryNotes??=[]).push(d);d.status='pod';materialMove(d,false);
    const pending=materialPendingValues();const shipped=balance(),before=S.journal.length-n;
    const bill=createBillCore({poId:po.id,date,supplierInvNo:'COMP123'});
    const invoices=[1,2].map(()=>createInvoiceCore({soId:so.id,date,qtys:{sl:1},dnIds:[d.id]}));
    const amount=(id,a,side)=>S.journal.find(e=>e.id===id).lines.filter(l=>l.account===a).reduce((n,l)=>n+l[side],0);
    const costs=invoices.map(i=>amount(i.cogsJeId,it.expenseAccount,'debit'));
    const credit=invoices.map(i=>amount(i.cogsJeId,it.inventoryAccount,'credit'));
    const methods=['wac','fifo'].map(costing=>{
      S.invSettings.costing=costing;
      const item=addItem({code:'TEST-'+costing,name:costing,type:'material',unit:'EA',cat:'S'});
      for(const price of [500,700])stkApplyReceipt(item,invCfg().defaultWh,{qty:1,unitCost:price,date});
      return stkIssuePlan(item,invCfg().defaultWh,1).value;
    });
    return {pending,cleared:materialPendingValues(),receipt,shipped,before,after:balance(),costs,credit,methods,received:bill.lines[0].recvBase,inventory:amount(bill.jeId,it.inventoryAccount,'debit')};
  });
  assert.deepEqual(example,{pending:{unbilledIn:1500,unbilledOut:1000},cleared:{unbilledIn:0,unbilledOut:0},receipt:[3,1500],shipped:[1,500],before:0,after:[1,500],costs:[500,500],credit:[500,500],methods:[600,500],received:3,inventory:1500});
  // The sample documents above are complete, so the server accepts them; the next postings need a settled connection.
  await wait();assert.equal(await p.evaluate(()=>ERPCloud.state.conflict?.error||null),null);
  const journalView=await p.evaluate(()=>{
    const it=addItem({code:'SAMPLE-M',name:'Material',type:'material',unit:'EA',cat:'S'});
    const row={itemId:it.id,qty:1,unit:'EA',desc:'Material',cat:'S',price:1000};
    const bill=createBill({direct:true,supplierId:'s1',supplierInvNo:'VIEW-BILL',date:today(),lines:[{...row,account:it.expenseAccount}]});
    const inv=createInvoice({direct:true,customerId:'c1',date:today(),lines:[{...row,price:1500,account:'4112'}]});
    const text=(key,doc)=>{go(key);avOpen(key,doc.id);avState(key).tab='journal';render();return document.querySelector('#app .od-tab-body').innerText;};
    return [text('bill',bill),text('inv',inv)];
  });
  assert.match(journalView[0],/1,150.00/);assert.match(journalView[1],/2,725.00/);
  assert.match(journalView[1],/33.3%/);assert.match(journalView[1],/500.00 SAR/);
  const sample=await p.evaluate(()=>S);
  const physicalIssues=()=>require('../server/integrity').inspect(sample).filter(e=>e.code.startsWith('physical_')||e.code==='orphan_stock');
  assert.deepEqual(physicalIssues(),[]);
  sample.stockMoves.find(m=>m.type==='delivery').value=-10;
  assert.ok(physicalIssues().some(e=>e.code==='physical_quantity'));
  console.log('PASS physical receipt and delivery, POD, vendor bill and two partial sales invoices, WAC and FIFO');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>server.close());
