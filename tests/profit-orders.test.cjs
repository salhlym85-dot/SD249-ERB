'use strict';
/* Profit by Order & Project and the sales person and project of a sales order (24 Dec 2026). Isolated server.
   Reproduces the sample order SO-00011 of the update file with real documents: rental invoiced 78,500, material
   25,000; vendor bill 55,250; stock cost 18,000; employee expense 850 → total cost 74,100, profit 29,400, 28.4%.
   Checks the Sales menu, the order's sales person and project (typed project added to the list, change in words in
   the log, nothing on the invoice), the expense form links, the business split, the three views, filters, the
   drill-down, a credit note reducing the figures, the date filter, Excel, read-only and Arabic. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'profit-orders-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64').toString('base64');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 async function session(username,viewport={width:1440,height:1000}){const ctx=await b.newContext({baseURL:base,viewport,acceptDownloads:true}),p=await ctx.newPage();
  p.on('pageerror',e=>errors.push(username+': '+e.message));p.on('dialog',d=>d.accept());
  return {ctx,p,login:async()=>{assert.ok((await p.request.fetch('/api/login',{method:'POST',data:{username,password},headers:{'X-ERP':'1'}})).ok());await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');}};}
 const flush=p=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 const kpis=p=>p.evaluate(()=>Object.fromEntries([...document.querySelectorAll('#app [data-pf-kpi]')].map(k=>[k.dataset.pfKpi,k.querySelector('b').textContent])));
 try{
  const A=await session('faisal'),p=A.p;
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
  seed.customers=[{id:'c1',name:'Al-Robaya Company',terms:30,vatNo:'310000000000003'}];
  seed.suppliers=[{id:'s1',name:'Gulf Hire',terms:15,vatNo:'310000000000003'}];
  seed.items=[{id:'m1',code:'SA-MT-1',name:'Steel plate',type:'material',salesAccount:'4100',expenseAccount:'5200',inventoryAccount:'1435',payableAccount:'2000',unit:'EA',price:1000,cat:'S'},
   {id:'r1',code:'SA-EQ-1',name:'Crane hire',type:'rental',incomeAccount:'4000',unit:'HR',cat:'S'}];
  seed.employees=[{id:'e1',no:'EMP-1',name:'Ahmed Saleh',status:'active',hireDate:'2023-03-01',nationality:'Saudi',basic:9000,housing:0,transport:0,other:0,gosiEmpPct:9.75,gosiErPct:11.75,leaveDays:21}];
  seed.settings={...seed.settings,g1:{deliveredOnly:false,receivedOnly:false,allowDirectBill:true,allowDirectInvoice:true}};
  seed.invSettings={costing:'wac',defaultWh:'wh-main',allowNegative:true,expiryDays:30,nonStock:false};
  // Not a test of vendor bill files: the company control is off here (tests/vendor-bill-files covers it).
  seed.settings={...(seed.settings||{}),g1:{...(seed.settings?.g1||{}),billFileRequired:false}};
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username:'mona',name:'Mona Sales',role:'admin',password},headers:{'X-ERP':'1'}})).ok());
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username:'reader',name:'Reader',role:'viewer',password},headers:{'X-ERP':'1'}})).ok());
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  // Stock at 720, then the order with a rental line and a material line.
  const ids=await p.evaluate(()=>{const d0=today();
   createStockReceipt({date:d0,whId:invCfg().defaultWh,offsetAcc:S.coa.find(a=>a.type==='equity'&&a.active!==false).code,lines:[{itemId:'m1',qty:25,unitCost:720}]});
   const cpo=createCustomerPO({customerId:'c1',custPoNo:'EXT-11',date:d0,validFrom:d0,lines:[{desc:'Crane hire',itemId:'r1',account:'4000',cat:'S',unit:'LUMP',qty:1,price:78500},{desc:'Steel plate',itemId:'m1',account:'4100',cat:'S',unit:'EA',qty:25,price:1000}],acceptTerms:'yes'});cpo.status='confirmed';
   const so=createSalesOrder({cpoId:cpo.id,date:d0});so.status='confirmed';
   save();return {so:so.id,soNo:so.no,rent:so.lines[0].id,mat:so.lines[1].id};});
  assert.equal(await flush(p),null,'order saved');

  /* ---- Sales menu ---- */
  await p.evaluate(()=>go('so','sales'));
  const menu=(await p.locator('#nav .menu > button, #nav .menu .ddtop').allInnerTexts()).map(t=>t.replace(/\s+/g,' ').replace(' ↗','').replace('📦 ','').trim());
  assert.deepEqual(menu,['Dashboard','Orders','Products & Services','Customers','Leads & Opportunities','Activities & Follow-ups','Sales Team','Profit by Order & Project','Sales Reports'],'Sales menu without Customer invoices and Customer POs');

  /* ---- sales person and project on the order ---- */
  await p.evaluate(id=>soOpen(id),ids.so);
  await p.waitForFunction(()=>document.querySelectorAll('#app [data-so-person] option').length>=3,null,{timeout:10000});
  await p.locator('#app [data-so-person]').selectOption('mona');await p.waitForTimeout(150);
  await p.locator('#app [data-so-project]').fill('Jubail Port');await p.locator('#app [data-so-project]').dispatchEvent('change');await p.waitForTimeout(150);
  const so1=await p.evaluate(id=>{const s=S.salesOrders.find(x=>x.id===id);return {person:s.salesPerson,user:s.salesPersonUser,pid:s.projectId,pname:s.projectName,projects:S.projects.map(x=>x.name)};},ids.so);
  assert.deepEqual([so1.person,so1.user,so1.pname],['Mona Sales','mona','Jubail Port']);assert.ok(so1.pid&&so1.projects.includes('Jubail Port'),'typed project added to the list');
  assert.equal(await flush(p),null,'order fields saved on the server');
  await p.locator('#app [data-so-project]').fill('Ras Tanura');await p.locator('#app [data-so-project]').dispatchEvent('change');await p.waitForTimeout(150);
  assert.equal(await flush(p),null);
  await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');await p.evaluate(id=>{go('so','sales');soOpen(id);},ids.so);
  await p.waitForFunction(()=>/Project changed from Jubail Port to Ras Tanura/.test(document.querySelector('#app .od-chatter')?.innerText||''),null,{timeout:10000});
  if(OUT)await p.screenshot({path:path.join(OUT,'so-header.png')});
  await p.evaluate(()=>{go('so','sales');soUi.open='';render();});
  assert.match(await p.locator('#app [data-so-list]').innerText(),/Ras Tanura/,'Project column in the list');

  /* ---- documents: invoice, vendor bill, employee expense ---- */
  await p.evaluate(png=>{window.__png=png;},PNG);
  await p.evaluate(({so,mat})=>{const d0=today(),s=S.salesOrders.find(x=>x.id===so);
   const dn={id:uid('dn'),no:nextDnNo(d0),date:d0,deliveredOn:d0,stockWh:invCfg().defaultWh,customerId:'c1',soId:so,invId:'',status:'delivered',rows:[{desc:'Steel plate',unit:'EA',qty:25,remarks:'',soLineId:mat}],project:'',location:'',vehicle:'',driver:'',driverId:'',ref:'',notes:'',preparedBy:'',waybill:'',tripNo:'',receivedBy:'',receivedOn:'',podRef:''};
   materialMove(dn,false);S.deliveryNotes=S.deliveryNotes||[];S.deliveryNotes.push(dn);
   // The rental line is billed from the customer's signed timesheet.
   const no=nextNo('CTS');(S.customerTimesheets=S.customerTimesheets||[]).push({id:no,no,soId:so,customerId:'c1',startDate:d0,endDate:d0,ref:'SIGNED-11',note:'',rows:[{day:d0,soLineId:s.lines[0].id,qty:1,remark:''}],status:'approved',attachment:{name:'ts.png',mime:'image/png',data:window.__png}});save();},ids);
  assert.equal(await flush(p),null);
  await p.evaluate(({so})=>{createInvoice({soId:so,date:today()});save();},ids);
  assert.equal(await flush(p),null,'invoice saved');
  const inv=await p.evaluate(()=>{const i=S.invoices.at(-1);return {id:i.id,html:taxInvHtml(i),xml:i.xml||''};});
  assert.ok(!/Ras Tanura|Mona Sales/.test(inv.html+inv.xml),'sales person and project are not on the invoice');
  await p.evaluate(({so,rent})=>{const d0=today(),exp=S.coa.find(a=>a.type==='expense'&&a.code!=='5200').code;
   const po=createPurchaseOrder({supplierId:'s1',date:d0,lines:[{desc:'Crane sub-hire',account:exp,cat:'S',unit:'LUMP',qty:1,price:55250}]});po.status='approved';
   // As the Supplier PO button of the sales order does: the PO line serves the order line.
   po.soId=so;po.lines[0].soLineId=rent;
   createBill({poId:po.id,date:d0,supplierInvNo:'GH-11',qtys:{[po.lines[0].id]:1}});save();},ids);
  assert.equal(await flush(p),null,'vendor bill saved');
  // Employee expense through its form: the order, the project and the business.
  await p.evaluate(()=>{const ea=S.coa.find(a=>a.type==='expense').code;S.settings.expenseAccounts=Object.fromEntries(Object.keys(ExpensePolicy.categories).map(k=>[k,ea]));save();go('hrexp','hr');exNew();});await p.waitForTimeout(200);
  const ef=p.locator('#expenseEntry');
  assert.equal(await ef.locator('[data-ex-links] [name=soId]').count(),1,'the expense form asks for the sales order');
  await ef.locator('[name=description]').fill('Fuel for crane site visit');await ef.locator('[name=total]').fill('850');await ef.locator('[name=taxes]').fill('0');
  await ef.locator('[name=empId]').selectOption('e1');await ef.locator('[name=soId]').selectOption(ids.so);await ef.locator('[name=business]').selectOption('rental');
  await p.locator('input[name=receipt][form=expenseEntry]').setInputFiles({name:'receipt.png',mimeType:'image/png',buffer:Buffer.from(PNG,'base64')});
  await p.evaluate(()=>document.querySelector('#expenseEntry').requestSubmit());await p.waitForTimeout(400);
  const ex=await p.evaluate(()=>S.employeeExpenses.at(-1));
  assert.deepEqual([ex.soId,ex.projectName,ex.business,ex.amount],[ids.so,'Ras Tanura','rental',850],'expense carries the order, its project and the business');
  await p.evaluate(id=>{approveHr43Expense(id);postHr43Expense(id);},ex.id);
  assert.equal(await p.evaluate(id=>S.employeeExpenses.find(x=>x.id===id).status,ex.id),'posted');
  assert.equal(await flush(p),null,'expense posted');

  /* ---- the report ---- */
  await p.evaluate(()=>go('soprofit','sales'));
  const row=()=>p.evaluate(()=>[...document.querySelectorAll('#app [data-pf-row]')].map(r=>[...r.cells].map(c=>c.textContent.replace(/\s+/g,' ').trim())));
  assert.deepEqual(await kpis(p),{inv:'103,500.00',cost:'74,100.00',profit:'29,400.00',margin:'28.4%'});
  assert.deepEqual((await row())[0].slice(1),['Ras Tanura','Al-Robaya Company','Mona Sales','103,500.00','55,250.00','18,000.00','850.00','74,100.00','29,400.00','28.4%']);
  const split=await p.evaluate(()=>Object.fromEntries([...document.querySelectorAll('#app [data-pf-split-row]')].map(r=>[r.dataset.pfSplitRow,[...r.cells].slice(1).map(c=>c.textContent.trim())])));
  assert.deepEqual(split,{rental:['78,500.00','56,100.00','22,400.00','28.5%'],material:['25,000.00','18,000.00','7,000.00','28.0%'],total:['103,500.00','74,100.00','29,400.00','28.4%']},'rental + material = both');
  if(OUT)await p.screenshot({path:path.join(OUT,'profit-both.png'),fullPage:true});
  await p.locator('#app [data-pf-biz] button',{hasText:'Material supply'}).click();
  assert.deepEqual(await kpis(p),{inv:'25,000.00',cost:'18,000.00',profit:'7,000.00',margin:'28.0%'});
  await p.locator('#app [data-pf-biz] button',{hasText:'Equipment rental'}).click();
  assert.deepEqual(await kpis(p),{inv:'78,500.00',cost:'56,100.00',profit:'22,400.00',margin:'28.5%'});
  await p.locator('#app [data-pf-biz] button',{hasText:'Both'}).click();
  // Drill-down.
  await p.locator('#app [data-pf-row]').first().click();
  const det=await p.locator('#app .pf-detail').innerText();
  for(const want of ['Invoiced to customer','Costs of this order','Gulf Hire','55,250.00','18,000.00','850.00','Ahmed Saleh','Open sales order'])assert.ok(det.includes(want),'drill-down shows '+want);
  if(OUT)await p.screenshot({path:path.join(OUT,'profit-detail.png'),fullPage:true});
  // Project and sales person views.
  await p.locator('#app [data-pf-by] button',{hasText:'Project'}).click();
  assert.match(await p.locator('#app [data-pf-group="Ras Tanura"]').innerText(),new RegExp(ids.soNo));
  await p.locator('#app [data-pf-by] button',{hasText:'Sales person'}).click();
  assert.equal(await p.locator('#app [data-pf-group="Mona Sales"]').count(),1);
  await p.locator('#app [data-pf-by] button',{hasText:'Sales order'}).click();
  // Filters.
  await p.locator('#app [data-pf-filter=person]').selectOption('Mona Sales');assert.equal((await kpis(p)).inv,'103,500.00');
  await p.locator('#app [data-pf-filter=person]').selectOption('');
  const tomorrow=await p.evaluate(()=>addDays(today(),1));
  await p.locator('#app [data-pf-from]').fill(tomorrow);await p.locator('#app [data-pf-from]').dispatchEvent('change');
  assert.equal((await kpis(p)).inv,'0.00','date filter by document date');
  await p.locator('#app [data-pf-from]').fill('');await p.locator('#app [data-pf-from]').dispatchEvent('change');
  // Quick period buttons fill From and To.
  await p.locator('#app [data-st-periods] button',{hasText:'This month'}).click();await p.waitForTimeout(150);
  assert.equal(await p.evaluate(()=>PF.from),await p.evaluate(()=>today().slice(0,8)+'01'));assert.equal((await kpis(p)).inv,'103,500.00');
  await p.evaluate(()=>{PF.from='';PF.to='';render();});
  assert.equal(await p.locator('#app .pf-card .st-tools').count(),0,'no extra table tools; the screen has its own Excel and Print');
  // Excel.
  const dl=p.waitForEvent('download');await p.locator('#app button',{hasText:'Excel'}).first().click();assert.match((await dl).suggestedFilename(),/Profit-by-order/);
  // A credit note reduces what was invoiced and returns the stock cost.
  await p.evaluate(id=>{createCreditNote(id,'Returned');save();},inv.id);
  assert.equal(await flush(p),null);
  await p.evaluate(()=>render());
  const after=await kpis(p);assert.equal(after.inv,'0.00');assert.equal(after.cost,'56,100.00','bill and expense stay, the stock cost is returned');

  /* ---- read-only and Arabic ---- */
  const R=await session('reader');await R.login();await R.p.evaluate(id=>{go('so','sales');soOpen(id);},ids.so);
  assert.equal(await R.p.locator('#app [data-so-person]').count(),0,'read-only: no editing');
  await R.ctx.close();
  await p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await p.evaluate(()=>go('soprofit','sales'));assert.match(await p.locator('#app').innerText(),/الربح حسب الأمر والمشروع/);
  assert.deepEqual(errors,[]);
  console.log('PASS profit by order & project: menu, order sales person and project, expense links, sample figures, split, views, filters, drill-down, credit note, Excel, read-only, Arabic');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
