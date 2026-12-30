'use strict';
/* Business cycles: one screen per cycle, with stages, document tracking and an approvals inbox. Synthetic data only. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const repo=require('node:path').resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'cyc-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port,pw='UI-test-Sumou-2026';
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:1000}});const p=await ctx.newPage();
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 const r=await p.request.fetch('/api/setup',{method:'POST',data:{username:'admin',name:'Finance Admin',password:pw},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'BIG CRANE ARABIA',terms:30},{id:'c2',name:'Salmaniya Logistics',terms:30}];
 seed.suppliers=[{id:'s1',name:'Al Rajhi Steel',terms:30,vatNo:'300000000000003'},{id:'s2',name:'Site Fuel Supplies',terms:15,vatNo:'310000000000003'}];
 seed.items=[{id:'m1',code:'SA-MT-1',name:'Steel plate',type:'material',salesAccount:'4100',expenseAccount:'5200',unit:'EA',price:1000,cat:'S'}];
 seed.invSettings={...seed.invSettings,costGuard:'warn'}; // these checks are not about purchase cost (material-cost.test.cjs)
 seed.employees=[{id:'E1',name:'Ahmed Saleh',status:'active'},{id:'E2',name:'Omar Ali',status:'active'}];
 seed.settings={...seed.settings,g1:{deliveredOnly:false,receivedOnly:false,allowDirectBill:true}};
 // Not a test of vendor bill files: the company control is off here (tests/vendor-bill-files covers it).
 seed.settings={...(seed.settings||{}),g1:{...(seed.settings?.g1||{}),billFileRequired:false}};
 const put=await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}});if(put.status()!==200)throw Error('seed '+put.status());
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const log=await p.evaluate(async()=>{
  const out=[];const step=(n,f)=>{try{const v=f();out.push(n+': ok');return v;}catch(e){out.push(n+': '+e.message);}};
  const d0=today(),L=(q,price)=>[{desc:'Steel plate',itemId:'m1',account:'4100',cat:'S',unit:'EA',qty:q,price}];
  const q1=step('qt review',()=>createQuotation({customerId:'c1',date:d0,qkind:'MT',lines:L(5,1000),status:'review'}));
  step('qt draft',()=>createQuotation({customerId:'c2',date:d0,qkind:'MT',lines:L(2,1500)}));
  const sos=[];
  for(const [i,cid] of [[1,'c1'],[2,'c2'],[3,'c1']].map(x=>x)){
   const cpo=step('cpo'+i,()=>createCustomerPO({customerId:cid,custPoNo:'EXT-'+i,date:d0,validFrom:d0,lines:L(10,1000).map(l=>({...l})),acceptTerms:'yes'}));
   if(cpo){cpo.status='confirmed';const so=step('so'+i,()=>createSalesOrder({cpoId:cpo.id,date:d0}));if(so)sos.push(so);}
  }
  if(sos[0])sos[0].status='confirmed';if(sos[1])sos[1].status='confirmed';
  /* Material is delivered before it is invoiced (rule kept by the owner on 23 Dec 2026). */const deliverAll=(so,date)=>{const no=nextDnNo(date);(S.deliveryNotes=S.deliveryNotes||[]).push({id:uid('dn'),no,date,deliveredOn:date,customerId:so.customerId,soId:so.id,invId:'',status:'delivered',rows:so.lines.filter(l=>prodOf(l.itemId)?.type==='material').map(l=>({desc:l.desc,unit:l.unit,qty:l.qty,remarks:'',soLineId:l.id})),project:'',location:'',vehicle:'',driver:'',driverId:'',ref:'',notes:'',preparedBy:'',waybill:'',tripNo:'',receivedBy:'',receivedOn:'',podRef:''});};if(sos[0])deliverAll(sos[0],d0);if(sos[1])deliverAll(sos[1],d0);
  const inv=sos[0]&&step('inv',()=>createInvoice({soId:sos[0].id,date:d0}));
  const inv2=sos[1]&&step('inv2',()=>createInvoice({soId:sos[1].id,date:d0,qtys:{[sos[1].lines[0].id]:4}}));
  const j=bankJournals()[0];
  if(inv)step('receipt',()=>recordPartnerPayment('in',{partnerId:'c1',date:d0,amount:inv.total,journal:j.code,['al_'+inv.id]:inv.total}));
  const po1=step('po1',()=>createPurchaseOrder({supplierId:'s1',date:d0,lines:[{desc:'Steel plate',itemId:'m1',account:'5200',cat:'S',unit:'EA',qty:20,price:700}],status:'review'}));
  const po2=step('po2',()=>createPurchaseOrder({supplierId:'s2',date:d0,lines:[{desc:'Diesel',account:'5200',cat:'S',unit:'L',qty:1000,price:2}]}));
  if(po2){po2.status='approved';step('bill',()=>createBill({poId:po2.id,date:d0,supplierInvNo:'SF-881'}));}
  step('direct bill',()=>createBill({direct:true,supplierId:'s2',date:d0,supplierInvNo:'SF-990',lines:[{desc:'Office rent',account:'5200',cat:'S',qty:1,price:5000}]}));
  (S.purchaseRequests||(S.purchaseRequests=[])).push({id:'prf1',no:'PRQ-0001',date:d0,requestedBy:'Site engineer',purpose:'Cement for KJO',status:'submitted',lines:[{desc:'Cement',qty:100,estPrice:18,unit:'BAG'}]});
  // Claims follow the expense rules: receipt and category on submission, approval as a separate step by the signed-in manager.
  const receipt={name:'receipt.png',mime:'image/png',data:btoa('\x89PNG\r\n\x1a\n0000')};
  S.employeeExpenses=[{id:'X1',date:d0,empId:'E1',description:'Fuel for site visit',category:'FUL',amount:250,vat:0,status:'submitted',receipt},{id:'X2',date:d0,empId:'E2',description:'Hotel – Jubail',category:'travel',amount:900,vat:0,status:'submitted',receipt:{...receipt,name:'hotel.png'}}];
  const settle=async()=>{save();await new Promise(r=>setTimeout(r,300));await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});};
  await settle();
  Object.assign(S.employeeExpenses[1],{status:'approved',approvedBy:ERPCloud.state.user.username});
  await settle();
  if(ERPCloud.state.conflict)out.push('save: '+ERPCloud.state.conflict.error);
  return out;
 });
 if(log.some(x=>!x.endsWith(': ok')))throw Error('Seed failed: '+log.join('; '));
 const assert=require('node:assert/strict');
 const nav=async()=>p.locator('#nav .menu').innerText();
 // Sales navigation follows the developer package (Orders menu); the workflow overview stays available.
 await p.evaluate(()=>go('sdash','sales'));assert.match(await nav(),/Orders/);
 await p.evaluate(()=>go('sflow','sales'));
 assert.equal(await p.locator('.cy-flow .cy-step.on').innerText(),'Overview');
 assert.equal(await p.locator('table[data-cy="sales-orders"] tbody tr').count(),2,'two orders in progress');
 assert.match(await p.locator('table[data-cy="sales-orders"]').innerText(),/Confirm order[\s\S]*Create invoice/);
 await p.locator('.cy-flow').getByRole('button',{name:/^Quotations/}).click();
 assert.equal(await p.evaluate(()=>view),'qt');
 await p.evaluate(()=>go('sflow','sales'));
 await p.locator('table[data-cy="sales-orders"]').getByRole('button',{name:/Create invoice/}).click();
 assert.equal(await p.evaluate(()=>view),'toinv');
 await p.evaluate(()=>go('pdash','purchase'));assert.match(await nav(),/Dashboard\s+📦 Orders[\s\S]*Vendors\s+Approvals\s+Reports/,'purchase menu in the sales design');await p.evaluate(()=>go('pflow','purchase'));
 assert.match(await p.locator('table[data-cy="purchase-orders"]').innerText(),/Approve PO/);
 await p.locator('#nav').getByRole('button',{name:'Approvals',exact:true}).click();
 assert.equal(await p.locator('table[data-cy="approvals"] tbody tr').count(),4);
 const row=p.locator('table[data-cy="approvals"] tbody tr').filter({hasText:'PO-'});
 await row.getByRole('button',{name:'Approve',exact:true}).click();
 await p.waitForFunction(()=>S.purchaseOrders.some(x=>x.status==='approved'&&x.supplierId==='s1'));
 assert.equal(await p.locator('table[data-cy="approvals"] tbody tr').count(),3,'approved in place');
 await p.evaluate(()=>go('tflow','accounting'));assert.equal(await p.locator('table[data-cy="pay-due"] tbody tr').count(),2);
 await p.evaluate(()=>go('hrexp','hr'));assert.match(await nav(),/Employee Expenses/);assert.equal(await p.locator('.ex-table tbody tr.so-row').count(),2);
 await p.locator('#erpLanguage').click();await p.waitForFunction(()=>document.documentElement.lang==='ar'&&window.ERPCloud?.state?.lastLocal);
 await p.evaluate(()=>go('sflow','sales'));assert.equal(await p.locator('.cy-title').innerText(),'سير عمل المبيعات');assert.match(await nav(),/الطلبات/);
 await p.setViewportSize({width:360,height:800});await p.evaluate(()=>go('sflow','sales'));
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no horizontal page scroll on mobile');
 assert.deepEqual(errors,[]);
 console.log('PASS one screen per cycle: flow bar, document tracking, next steps, approvals in place, Arabic and mobile');
 await b.close();server.close();
})().catch(e=>{console.error(e);process.exit(1)});
