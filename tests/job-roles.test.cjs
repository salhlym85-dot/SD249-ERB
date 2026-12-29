'use strict';
/* Job roles (owner, 29 Dec 2026): manager, accountant, marketing (sales and purchasing) and HR each finish their own
   work alone in the browser, through the server's checks, and cannot reach the others' work. Synthetic data. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'job-roles-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port,pw='UI-test-Sumou-2026';
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 try{
  const boss=(await b.newContext({baseURL:base})).request,H={'X-ERP':'1'};
  const api=async(route,method='GET',data)=>{const r=await boss.fetch('/api/'+route,{method,data,headers:H});return {status:r.status(),body:await r.json().catch(()=>({}))};};
  assert.equal((await api('setup','POST',{username:'manager',name:'Manager',password:pw})).status,200);
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
  seed.customers=[{id:'c1',name:'Customer One',nameAr:'عميل',terms:30,vatNo:'310000000000003',city:'Riyadh'}];
  seed.suppliers=[{id:'s1',name:'Supplier One',terms:30,vatNo:'320000000000003',city:'Riyadh'}];
  seed.settings={...seed.settings,g1:{deliveredOnly:false,receivedOnly:false,allowDirectBill:true,billFileRequired:false}};
  assert.equal((await api('data','PUT',{baseRev:0,data:seed})).status,200);
  for(const role of ['accountant','marketing','hr'])assert.equal((await api('users','POST',{username:role+'.user',name:role,role,password:pw})).status,200,role);
  const server_=async()=>(await api('data')).body.data;

  const errors=[];
  const open=async user=>{
   const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:900}})).newPage();
   p.on('pageerror',e=>errors.push(user+': '+e.message));p.on('dialog',d=>d.accept());
   assert.equal((await p.request.fetch('/api/login',{method:'POST',data:{username:user,password:pw},headers:H})).status(),200);
   await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');return p;};
  const run=async(p,fn)=>{
   const out=await p.evaluate(async f=>{const r=(0,eval)('('+f+')')();save();return r;},fn.toString());
   await p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
   assert.equal(await p.evaluate(()=>JSON.stringify(ERPCloud.state.conflict)),'null',fn.toString().slice(0,60));return out;};
  const everyScreen=async p=>p.evaluate(()=>Object.keys(VIEWS).filter(v=>canView(v)&&v!=='discuss').map(v=>{go(v);return v;}));

  // Marketing: quotation of the sales cycle to an issued invoice, and a purchase order to a posted bill, alone.
  const m=await open('marketing.user');
  const inv=await run(m,()=>atomicFn(()=>{const d=today();
   const cpo=createCustomerPO({customerId:'c1',custPoNo:'EXT-1',date:d,validFrom:d,lines:[{desc:'Steel plate',account:'4100',cat:'S',unit:'EA',qty:2,price:100}],acceptTerms:'yes'});cpo.status='confirmed';
   const so=createSalesOrder({cpoId:cpo.id,date:d});so.status='confirmed';
   S.deliveryNotes=S.deliveryNotes||[];S.deliveryNotes.push({id:uid('dn'),no:nextDnNo(d),date:d,deliveredOn:d,customerId:'c1',soId:so.id,invId:'',status:'delivered',rows:so.lines.map(l=>({desc:l.desc,unit:l.unit,qty:l.qty,remarks:'',soLineId:l.id})),project:'',location:'',vehicle:'',driver:'',driverId:'',ref:'',notes:'',preparedBy:'',waybill:'',tripNo:'',receivedBy:'',receivedOn:'',podRef:''});
   return createInvoice({soId:so.id,date:d}).id;})());
  await run(m,()=>atomicFn(()=>{const d=today(),po=createPurchaseOrder({supplierId:'s1',date:d,lines:[{desc:'Diesel',account:'5200',cat:'S',unit:'L',qty:10,price:2}]});po.status='approved';return createBill({poId:po.id,date:d,supplierInvNo:'SI-1'}).id;})());
  let data=await server_();
  assert.equal(data.invoices.length,1);assert.equal(data.bills.length,1);assert.ok(data.journal.some(j=>j.source==='BILL'));

  // HR: employee, payroll posting and HR settings, alone.
  const h=await open('hr.user');
  await run(h,()=>atomicFn(()=>{addEmployee({name:'Employee One',iqama:'2000000001',identityType:'iqama',identityNo:'2000000001',iqamaExpiry:'2030-01-01',mobile:'0500000000',nationality:'Indian',hireDate:'2024-01-01',basic:5000,housing:1000,transport:500,department:'Operations',jobTitle:'Operator'});
   createPayroll({period:today().slice(0,7),date:today()});S.settings={...S.settings,annualLeaveDays:30};})());
  data=await server_();
  assert.equal(data.payrolls.length,1);assert.equal(data.settings.annualLeaveDays,30);assert.equal(data.settings.g1.allowDirectBill,true,'other settings kept');
  await h.evaluate(()=>go('payroll'));
  assert.equal(await h.locator('form[onsubmit^="return doPayroll"]').count(),0,'salaries are paid by the accountant');

  // Accountant: receipt from the customer, manual entry and the salary payment.
  const a=await open('accountant.user');
  await run(a,()=>atomicFn(()=>{const d=today(),i=S.invoices[0],bank=bankJournals()[0];
   recordPartnerPayment('in',{partnerId:'c1',date:d,amount:i.total,journal:bank.code,['al_'+i.id]:i.total});
   post(d,'Accrual',[{account:'5200',debit:50},{account:bank.account,credit:50}],'JE');
   payPayroll(S.payrolls[0].id,{kind:'net',amount:100,date:d,account:bank.account});})());
  data=await server_();
  assert.equal(data.invoices.find(i=>i.id===inv).paidTrade,data.invoices[0].total);assert.equal(data.payrolls[0].netPaid,100);
  assert.equal(await a.evaluate(()=>erpModuleWrite('hr')),false,'the accountant does not edit employees');

  // Each job sees only its own entries; the others keep a number and a date.
  const m2=await open('marketing.user'),seen=await m2.evaluate(()=>({emps:(S.employees||[]).length,pay:(S.payrolls||[]).length,j:S.journal.map(j=>[j.source,!!j.restricted,j.lines.length])}));
  assert.equal(seen.emps,0);assert.equal(seen.pay,0);
  assert.equal(seen.j.length,data.journal.length);
  assert.ok(!seen.j.some(([s])=>['PAYROLL','JE'].includes(s)),'no payroll or manual entries for marketing');
  assert.ok(seen.j.some(([s])=>s==='RCPT'),'receipts from customers are visible');
  assert.equal(await m2.evaluate(()=>['je','tbw','payroll','emp','set'].some(v=>canView(v))),false);
  // Numbers continue past the hidden entries, and hidden entries come back unchanged after another save.
  const before=JSON.stringify(data.journal);
  await run(m2,()=>atomicFn(()=>{S.customers[0].city='Dammam';const d=today(),po=createPurchaseOrder({supplierId:'s1',date:d,lines:[{desc:'Oil',account:'5200',cat:'S',unit:'L',qty:1,price:2}]});po.status='approved';createBill({poId:po.id,date:d,supplierInvNo:'SI-2'});})());
  data=await server_();
  assert.equal(JSON.stringify(data.journal.slice(0,-1)),before,'other entries unchanged');assert.equal(new Set(data.journal.map(j=>j.id)).size,data.journal.length);

  // Refused on the server too.
  const patch=async(p,changes)=>{const {rev}=(await (await p.request.fetch('/api/data',{headers:H})).json());return (await p.request.fetch('/api/data',{method:'PATCH',headers:H,data:{baseRev:rev,changes,remove:[]}})).status();};
  assert.equal(await patch(m2,{employees:[]}),403);assert.equal(await patch(m2,{journal:[]}),403);assert.equal(await patch(m2,{payments:[]}),403);
  assert.equal(await patch(h,{invoices:[]}),403);assert.equal(await patch(h,{settings:{taxLock:'2030-01-01'}}),403);
  assert.equal(await patch(a,{employees:[]}),403);assert.equal(await patch(a,{settings:{}}),403);
  for(const p of [a,m2,h]){assert.equal((await p.request.fetch('/api/users',{headers:H})).status(),403);const v=await everyScreen(p);assert.ok(v.length>5);}
  assert.equal(await m2.locator('#app .banner',{hasText:'Restricted access'}).count(),0);

  // The users page offers the jobs in both languages and saves them.
  const p=await open('manager');await p.goto('/admin.html');await p.waitForSelector('#users tr');
  await p.selectOption('#userForm [name=role]','marketing');assert.equal(await p.locator('#roleHint').isVisible(),true);assert.equal(await p.locator('#custom').isVisible(),false);
  await p.fill('#userForm [name=username]','sales.two');await p.fill('#userForm [name=name]','Sales Two');await p.fill('#userForm [name=password]',pw);await p.click('#saveUser');
  await p.waitForFunction(()=>document.querySelector('#users').innerText.includes('sales.two'));
  assert.equal((await api('users')).body.users.find(u=>u.username==='sales.two').role,'marketing');
  assert.deepEqual(errors,[]);
  console.log('PASS manager, accountant, marketing and HR job roles');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
