'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-commercial-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port,pw='Test-Commercial-Workflow-2026';
 async function api(p,method='GET',data,cookie){const r=await fetch(url+'/api/'+p,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(data===undefined?{}:{body:JSON.stringify(data)})});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 const admin=(await api('setup','POST',{username:'admin',name:'Test Admin',password:pw})).cookie;
 const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
 seed.company={...seed.company,nameEn:'Synthetic Seller',vatNo:'300000000000003',crn:'0000000000',street:'Test Street',city:'Test City'};
 seed.employees=[{id:'staff1',name:'Test employee',no:'EMP-1',status:'active'}];
 seed.items=[{id:'catalog-1',code:'AUDIT-MAT',name:'Test material',type:'material',salesAccount:'4100',expenseAccount:'5200',unit:'EA',price:100,cat:'S'}];
 seed.customers=[{id:'c1',name:'Test customer',terms:30}];seed.suppliers=[{id:'s1',name:'Test supplier',terms:30}];seed.settings={...seed.settings,g1:{deliveredOnly:true,receivedOnly:true}};
 const set=await api('data','PUT',{baseRev:0,data:seed},admin);assert.equal(set.status,200,JSON.stringify(set.body));
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--disable-background-networking','--disable-component-update','--disable-sync','--disable-default-apps','--disable-extensions','--disable-breakpad','--disable-client-side-phishing-detection','--metrics-recording-only','--no-first-run','--no-default-browser-check','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});const errors=[];
 try{
  const ctx=await browser.newContext({viewport:{width:1600,height:1000}});await ctx.route('**/*',route=>{const u=new URL(route.request().url());return u.origin===url||['data:','blob:','about:'].includes(u.protocol)?route.continue():route.abort();});
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());await p.goto(url);await p.locator('input[name=username]').fill('admin');await p.locator('input[name=password]').fill(pw);await p.locator('#submit').click();await p.waitForSelector('#clUser');
  const wait=async()=>{await p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);assert.equal(await p.evaluate(()=>!!ERPCloud.state.conflict),false);};
  await p.evaluate(()=>go('cpo','sales'));await p.getByRole('button',{name:'New',exact:true}).click();
  const f=p.locator('#wfOrderForm');await f.locator('[name=customerId]').selectOption('c1');await f.locator('[name=custPoNo]').fill('EXT-PO-1');await f.locator('[name=validFrom]').fill(await p.evaluate(()=>addDays(today(),3)));await f.locator('[name=itemId]').selectOption('catalog-1');assert.equal(await f.locator('[name=desc]').inputValue(),'Test material');assert.equal(await f.locator('[name=account]').inputValue(),'4100');assert.equal(await f.locator('[name=price]').inputValue(),'100');await f.locator('[name=qty]').fill('10');await f.locator('[name=price]').fill('100');await f.locator('[name=account]').selectOption('4100');await f.locator('[name=acceptTerms]').check();await f.getByRole('button',{name:'Save draft'}).click();await wait();assert.equal(await p.evaluate(()=>S.customerPos.length),1);
  await p.getByRole('button',{name:'Confirm',exact:true}).click();await wait();await p.getByRole('button',{name:'Edit',exact:true}).click();await p.locator('#wfOrderForm [name=qty]').fill('12');await p.getByRole('button',{name:'Save changes',exact:true}).click();await wait();assert.equal(await p.evaluate(()=>S.customerPos[0].lines[0].qty),12);
  await p.getByRole('button',{name:'Create sales order',exact:true}).click();await p.getByRole('button',{name:'Create sales order',exact:true}).first().click();await wait();assert.ok(await p.evaluate(()=>S.salesOrders[0].plannedFrom>S.salesOrders[0].date));await p.locator('tr.so-row').first().click();await p.getByRole('button',{name:'Confirm',exact:true}).click();await wait();
  console.log('PASS customer PO create, edit, confirm, direct conversion and future planning in actual UI');
  await p.evaluate(()=>go('toinv','sales'));
  assert.match(await p.locator('#app').innerText(),/Confirmed delivery needed/);
  await p.getByRole('button',{name:'Open order',exact:true}).click();
  assert.match(await p.locator('tr.wf-record-focus').innerText(),/SO-/);
  await p.evaluate(()=>go('toinv','sales'));
  await p.getByRole('button',{name:'Record delivery',exact:true}).click();
  assert.equal(await p.evaluate(()=>view), 'dnote');
  assert.equal(await p.evaluate(()=>ui.dn.so),await p.evaluate(()=>S.salesOrders[0].id));
  console.log('PASS invoice queue explains the blocker and opens the exact order and prefilled delivery');
  const result=await p.evaluate(()=>{
    const so=S.salesOrders[0],l=so.lines[0],dt=so.plannedFrom;const reject=(f,re)=>{try{f();return false;}catch(e){return re.test(e.message);}};
    let missing=reject(()=>planInvoice({soId:so.id,date:dt,qtys:{[l.id]:1}}),/deliver|evidence/i);
    const dn={id:'dn1',no:'DN-TEST',customerId:so.customerId,soId:so.id,date:dt,status:'planned',rows:[{soLineId:l.id,desc:l.desc,unit:l.unit,qty:5}]};(S.deliveryNotes||(S.deliveryNotes=[])).push(dn);
    let planned=reject(()=>planInvoice({soId:so.id,date:dt,qtys:{[l.id]:1}}),/deliver|evidence/i);
    dn.status='delivered';const draftRec=saveInvDraft({soId:so.id,date:dt,qtys:{[l.id]:3},dnIds:[dn.id]},'draft');
    let partial=planInvoice({soId:so.id,date:dt,qtys:{[l.id]:3},dnIds:[dn.id]});const inv=createInvoice({soId:so.id,date:dt,qtys:{[l.id]:3},dnIds:[dn.id]});S.invoiceDrafts=S.invoiceDrafts.filter(x=>x.id!==draftRec.id);
    let excess=reject(()=>planInvoice({soId:so.id,date:dt,qtys:{[l.id]:3},dnIds:[dn.id]}),/deliver|evidence/i);
    const ready=wfReadySales(so,l);
    let po=createPurchaseOrder({supplierId:'s1',date:dt,lines:[{desc:'Purchase material',unit:'EA',qty:10,price:50,account:'5200',cat:'O',reason:'VATEX-SA-OOS'}]});po.status='approved';let pl=po.lines[0];
    const noReceipt=reject(()=>planBill({poId:po.id,date:dt,supplierInvNo:'B1',qtys:{[pl.id]:1}}),/received/);
    (S.poReceipts||(S.poReceipts=[])).push({id:'grn1',no:'GRN-TEST',date:dt,poId:po.id,supplierId:'s1',lines:[{poLineId:pl.id,qty:6}]});
    const bill=createBill({poId:po.id,date:dt,supplierInvNo:'B1',qtys:{[pl.id]:4}});
    let excessBill=reject(()=>planBill({poId:po.id,date:dt,supplierInvNo:'B2',qtys:{[pl.id]:3}}),/received/);
    let duplicate=reject(()=>planBill({poId:po.id,date:dt,supplierInvNo:'b1',qtys:{[pl.id]:1}}),/already exists/);
    save();return {missing,planned,excess,ready,ref:inv.dnIds[0],draftRef:draftRec.dnIds[0],noReceipt,excessBill,duplicate,readyBill:wfReadyPurchase(po,pl),bill:bill.no};
  });
  for(const key of ['missing','planned','excess','noReceipt','excessBill','duplicate'])assert.equal(result[key],true,key);assert.equal(result.ready,2);assert.equal(result.ref,'dn1');assert.equal(result.draftRef,'dn1');assert.equal(result.readyBill,2);await wait();
  console.log('PASS delivery actual versus planned, partial invoice evidence, draft reference, missing/partial receipt, duplicate supplier invoices');
  const data=(await api('data','GET',undefined,admin)).body;assert.equal(data.data.invoices.length,1);assert.equal(data.data.bills.length,1);
  await p.evaluate(()=>go('tobill','purchase'));
  const goods=p.locator('tr').filter({hasText:data.data.purchaseOrders[0].no});
  assert.match(await goods.innerText(),/Ready to bill/);
  await goods.getByRole('button',{name:'Record receipt',exact:true}).click();
  assert.equal(await p.locator('form[onsubmit="return g1SaveGrn(event)"] [name=poId]').inputValue(),data.data.purchaseOrders[0].id);
  assert.equal(await p.locator('form[onsubmit="return g1SaveGrn(event)"] input[name^=q_]').first().inputValue(),'4');
  console.log('PASS billing queue continues to the matching receipt form with exact outstanding quantity');
  const fake=structuredClone(data.data);fake.deliveryNotes[0].status='planned';const attack=await api('data','PUT',{baseRev:data.rev,data:fake},admin);assert.equal(attack.status,422,JSON.stringify(attack.body));

  const services=await p.evaluate(()=>{
    const dt=today(),no=nextNo('SO'),so={id:no,no,date:dt,status:'confirmed',kind:'service',customerId:'c1',lines:[{id:no+'-L1',desc:'Rental regular hours',unit:'HR',qty:20,price:100,cat:'S',account:'4100',invoicedQty:0},{id:no+'-L2',desc:'Rental overtime hours',unit:'HR',qty:5,price:150,cat:'S',account:'4100',invoicedQty:0}]};Object.assign(so,calcLines(so.lines));so.lines=so.rows;delete so.rows;S.salesOrders.push(so);
    const cts={id:'cts1',no:'CTS-TEST',soId:so.id,customerId:'c1',startDate:dt,endDate:dt,status:'approved',ref:'TEST-SIGNED',rows:[{day:dt,soLineId:so.lines[0].id,qty:8.5},{day:dt,soLineId:so.lines[1].id,qty:2.5}]};wfValidateCTS(cts);(S.customerTimesheets||(S.customerTimesheets=[])).push(cts);
    const inv=createInvoice({soId:so.id,date:dt,qtys:{[so.lines[0].id]:8.5,[so.lines[1].id]:2.5}});
    let po=createPurchaseOrder({supplierId:'s1',date:dt,kind:'service',lines:[{desc:'Rental regular hours',unit:'HR',qty:20,price:50,cat:'O',reason:'VATEX-SA-OOS',account:'5200'},{desc:'Rental overtime hours',unit:'HR',qty:5,price:75,cat:'O',reason:'VATEX-SA-OOS',account:'5200'}]});po.status='approved';
    let ts={id:'sts-linked',no:'STS-LINKED',supplierId:'s1',month:dt.slice(0,7),startDate:dt,endDate:dt,type:'eq',status:'approved',rows:[{name:'Test loader',driverName:'Test driver',days:[8.5],overtime:[2.5],dayStates:['work']}],poId:po.id,poNo:po.no,poAllocations:[{poLineId:po.lines[0].id,qty:8.5,regular:8.5,overtime:0,price:50},{poLineId:po.lines[1].id,qty:2.5,regular:0,overtime:2.5,price:75}]};(S.supplierTimesheets||(S.supplierTimesheets=[])).push(ts);
    let rejected=false;try{createBill({poId:po.id,stsId:ts.id,supplierInvNo:'STS-INVALID',date:dt,qtys:{[po.lines[0].id]:8,[po.lines[1].id]:2.5}});}catch(e){rejected=/match/.test(e.message);}
    const bill=createBill({poId:po.id,stsId:ts.id,supplierInvNo:'STS-VALID',date:dt,qtys:{[po.lines[0].id]:8.5,[po.lines[1].id]:2.5}});
    const r=g1CreateRfq({date:dt,lines:[{desc:'First item',qty:2,unit:'EA'},{desc:'Second item',qty:3,unit:'EA'}]});r.quotes=[{supplierId:'s1',prices:{[r.lines[0].id]:10}}];g1RfqOrder(r.id,'best');const first=r.status;r.quotes[0].prices[r.lines[1].id]=15;g1RfqOrder(r.id,'best');
    save();return {invoice:inv.timesheetIds,linked:bill.stsId,rejected,first,final:r.status,poCount:r.poIds.length};
  });
  assert.deepEqual(services.invoice,['cts1']);assert.equal(services.linked,'sts-linked');assert.equal(services.rejected,true);assert.equal(services.first,'partial');assert.equal(services.final,'closed');assert.equal(services.poCount,2);await wait();
  console.log('PASS approved customer service billing, exact supplier timesheet hours, RFQ partial conversion and completion');
  const poService=await p.evaluate(()=>{
    const accepted=S.supplierTimesheets.find(t=>t.id==='sts-linked');
    const order=S.purchaseOrders.find(o=>o.id===accepted.poId);
    return {id:order.id,line:order.lines[0].id,result:g1MatchRows().find(x=>x.po.id===order.id&&x.l.id===order.lines[0].id)};
  });
  assert.equal(poService.result.r,0);assert.equal(poService.result.s,8.5);assert.equal(poService.result.b,8.5);
  assert.notEqual(poService.result.st,'Billed above recorded evidence');
  await p.evaluate(id=>wfOpenReceipt(id),poService.id);
  const outstanding=p.locator('input[name="q_'+poService.line+'"]');
  assert.equal(await outstanding.getAttribute('max'),'11.5');
  assert.equal(await outstanding.inputValue(),'11.5');
  await p.evaluate(()=>{
    const approved=S.customerTimesheets.find(t=>t.id==='cts1'),date=addDays(approved.startDate,-1);
    atomicRun(()=>S.customerTimesheets.push({...approved,id:'cts-review',no:'CTS-RETURN-TEST',startDate:date,endDate:date,ref:'',status:'review',rows:[{...approved.rows[0],day:date,qty:1}]}));
    go('cts','sales');
  });
  await wait();
  // Customer timesheets open in the record window; Return to draft and Edit are in its action bar.
  await p.locator('tr').filter({hasText:'CTS-RETURN-TEST'}).first().click();
  const review=p.locator('#app .od-btns');
  await review.getByRole('button',{name:'Return to draft',exact:true}).click();
  await wait();
  await review.getByRole('button',{name:'Edit',exact:true}).click();
  await p.locator('form[onsubmit="return wfSaveCTS(event)"] [name=ref]').fill('SIGNED-RETURN');
  await p.getByRole('button',{name:'Save draft',exact:true}).click();await wait();
  assert.equal((await api('data','GET',undefined,admin)).body.data.customerTimesheets.find(t=>t.id==='cts-review').ref,'SIGNED-RETURN');
  console.log('PASS three-way matching counts approved services, and an incomplete review can return to draft and be corrected');
  const rental=await p.evaluate(()=>atomicRun(()=>{
    const date=today(),unit=addUnit({code:'RENT-AUDIT',category:'Mobile crane',hourRate:75});
    const contract=addContract({customerId:'c1',startDate:date,endDate:date});
    const overlap=addContract({customerId:'c1',startDate:date,endDate:date});
    addContractUnit(contract.id,{unitId:unit.id,basis:'hour',rate:75});
    const log=addLog({unitId:unit.id,date,hours:8});
    approveLogs([log.id]);
    const po=createCustomerPO({customerId:'c1',custPoNo:'RENT-AUDIT-PO',date,validFrom:date,kind:'service',acceptTerms:'yes',lines:[{desc:'Crane operating hours',unit:'HR',qty:10,price:75,account:'4000',cat:'S'}]});
    po.status='confirmed';
    return {cid:contract.id,overlap:overlap.id,unit:unit.id,log:log.id,po:po.id};
  }));
  await wait();
  await p.evaluate(()=>go('contracts','rental'));
  await p.locator('[data-av="'+rental.overlap+'"]').click();
  await p.locator('.od-tabs button',{hasText:'Add unit'}).click();
  const contractForm=p.locator('#ctUnitForm');
  await contractForm.locator('[name=contractId]').selectOption(rental.overlap);
  await contractForm.locator('[name=unitId]').selectOption(rental.unit);
  await contractForm.locator('[name=rate]').fill('150');
  await contractForm.getByRole('button',{name:'Add to contract',exact:true}).click();
  assert.match(await p.locator('#toast').innerText(),/already assigned/);
  const stateBeforeBill=(await api('data','GET',undefined,admin)).body;
  const overlapping=structuredClone(stateBeforeBill.data.contracts);
  overlapping.find(c=>c.id===rental.overlap).units=overlapping.find(c=>c.id===rental.cid).units;
  const refused=await api('data','PATCH',{baseRev:stateBeforeBill.rev,changes:{contracts:overlapping},remove:[]},admin);
  assert.equal(refused.status,422);
  assert.ok(refused.body.issues.some(x=>x.code==='rental_overlapping_contract'));
  await p.evaluate(()=>go('hbill','rental'));
  await p.locator('select[name=cid]').selectOption(rental.cid);
  await p.locator('select[name=cpo]').selectOption(rental.po);
  assert.equal(await p.locator('select[name=poLine]').count(),1);
  assert.equal(await p.locator('input[name=acceptance]').getAttribute('required'),'');
  const months=await p.evaluate(cid=>{
    const c=S.contracts.find(c=>c.id===cid),cu=c.units[0],base=S.logs.length;
    const original=structuredClone(c);
    try{
      c.startDate='2031-01-01';c.endDate='2031-04-30';cu.rate=350;cu.minHours=24;
      const totals=[];
      for(const [month,h] of [['01',210],['02',195],['03',225],['04',0]]){
        for(let i=0;i<15;i++)S.logs.push({id:'sample'+month+i,contractId:cid,unitId:cu.unitId,date:'2031-'+month+'-'+String(i+1).padStart(2,'0'),hours:h/15,approved:h>0});
        totals.push(buildBill(cid,'2031-'+month+'-01',null,false).net);
      }
      cu.offHireDate='2031-03-10';
      totals.push(buildBill(cid,'2031-03-01',null,false).net);
      return totals;
    }finally{S.logs.length=base;Object.assign(c,original)}
  },rental.cid);
  assert.deepEqual(months,[73500,68250,78750,0,52500]);
  await p.locator('input[data-unit]').first().fill('3');
  await p.locator('input[data-unit]').first().press('Tab');
  await p.locator('[name=acceptance]').fill('SIGNED-PART');
  await p.getByRole('button',{name:'Issue invoice from approved logs'}).click();await wait();
  assert.equal(await p.evaluate(()=>S.invoices.at(-1).net),225);
  await p.locator('select[name=cid]').selectOption(rental.cid);
  await p.locator('select[name=cpo]').selectOption(rental.po);
  assert.equal(await p.locator('input[data-unit]').first().inputValue(),'5');
  await p.locator('[name=acceptance]').fill('SIGNED-RENT-AUDIT');
  await p.getByRole('button',{name:'Issue invoice from approved logs'}).click();await wait();
  const finalRental=(await api('data','GET',undefined,admin)).body.data;
  const billedLog=finalRental.logs.find(x=>x.id===rental.log);
  const rentalInvoice=finalRental.invoices.find(i=>i.no===billedLog.billedIn);
  const acceptance=finalRental.customerTimesheets.find(x=>x.soId===rentalInvoice.soId);
  assert.equal(rentalInvoice.net,375);assert.deepEqual(billedLog.hourAllocations.map(x=>x.hours),[3,5]);assert.equal(acceptance.ref,'SIGNED-RENT-AUDIT');
  assert.equal(acceptance.status,'approved');
  assert.ok(finalRental.journal.some(j=>j.id===rentalInvoice.jeId));
  assert.equal(await p.getByRole('button',{name:'Issue invoice from approved logs'}).count(),0);
  console.log('PASS overlapping rentals are rejected, and approved rental hours with customer acceptance post once to a linked invoice and ledger entry');
  await p.evaluate(()=>{const so=S.salesOrders[0];erpPrfFromSO(so.id);});await wait();assert.equal(await p.evaluate(()=>S.purchaseRequests.at(-1).soId),await p.evaluate(()=>S.salesOrders[0].id));console.log('PASS linked internal purchase request from sales order');await p.evaluate(()=>go('sdash','sales'));assert.match(await p.locator('#app').innerText(),/Sales dashboard/);await p.evaluate(()=>go('pdash','purchase'));assert.match(await p.locator('#app').innerText(),/Purchase Dashboard/);await p.evaluate(()=>go('cts','sales'));assert.match(await p.locator('#app').innerText(),/Customer Timesheets/);await p.evaluate(()=>go('tobill','purchase'));assert.match(await p.locator('#app').innerText(),/To Bill/);assert.deepEqual(errors,[]);
  // Employee Expenses screen (package A3): New, fill the form, attach the receipt, Submit to Manager.
  await p.evaluate(()=>{S.settings.expenseAccounts={FUL:S.coa.find(a=>a.type==='expense').code};save();go('hrexp','hr');exNew()});await wait();
  await p.locator('input[name=receipt][form=expenseEntry]').setInputFiles({name:'test.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\\n%%EOF')});
  await p.evaluate(()=>{const f=document.querySelector('#expenseEntry');
   for(const [name,value] of Object.entries({empId:'staff1',category:'FUL',description:'Trip',date:'2026-12-02',total:'115',taxes:'15',reference:'TEST-ONLY'}))f.elements[name].value=value;});
  await p.getByRole('button',{name:'Submit to Manager'}).click();await p.waitForFunction(()=>S.employeeExpenses.length>0);await wait();
  await p.evaluate(()=>approveHr43Expense(S.employeeExpenses.at(-1).id));await wait();
  await p.evaluate(()=>postHr43Expense(S.employeeExpenses.at(-1).id));await wait();
  const expenseResult=await p.evaluate(()=>{
    const x=S.employeeExpenses.at(-1),account=bankJournals()[0].account;
    let blocked=false;try{payHr43Expense(x.id,account,'2026-12-01')}catch{blocked=true}
    payHr43Expense(x.id,account,'2026-12-03');save();
    return {blocked,vat:taxDocumentTotals(x.date,x.date).purch.S.vat};
  });await wait();assert.ok(expenseResult.blocked&&expenseResult.vat>=15);
  const claim=(await api('data','GET',undefined,admin)).body.data.employeeExpenses.at(-1);
  assert.ok(claim.paid&&claim.paymentJeId);
  console.log('PASS submitted, approved, posted and settled employee expense with VAT and early payment rejection');
  await p.evaluate(()=>{
    const account=bankJournals()[0].account;
    const i=S.invoices.find(i=>invCalc(i).outTrade>0);
    const b=S.bills.find(b=>b.total>b.paid);
    receivePayment(i.id,{account,date:i.issueDate||i.date,amount:invCalc(i).outTrade});
    payBill(b.id,{account,date:b.date||b.issueDate,amount:r2(b.total-b.paid)});save();
  });await wait();
  const settled=(await api('data','GET',undefined,admin)).body.data;
  for(const kind of ['in','out'])assert.ok(settled.payments.some(a=>a.kind===kind&&a.allocations.length&&settled.journal.some(j=>j.id===a.jeId)));
  console.log('PASS persisted customer collection and supplier settlement');
  console.log('PASS server rejects tampering with invoiced evidence, new routes and no browser exceptions');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
