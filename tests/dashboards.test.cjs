'use strict';
/* Sales, Purchase and Finance dashboards per the update file of 22 Dec 2026. Isolated server, synthetic data. Every
   figure is checked against the documents behind it; buttons, tabs, search and the period filter are exercised;
   Working capital follows IAS 1 (current assets − current liabilities by the chart's account types); "By activity"
   classifies the document lines automatically; Arabic phone 390 without sideways scroll. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'dashboards-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 async function session(username,viewport={width:1440,height:1000}){const ctx=await b.newContext({baseURL:base,viewport}),p=await ctx.newPage();p.on('pageerror',e=>errors.push(username+': '+e.message));p.on('dialog',d=>d.accept());
  await p.addInitScript(()=>{window.print=()=>{};window.open=()=>({document:{write(){},close(){}},focus(){},print(){},close(){}});});
  return {ctx,p,login:async()=>{assert.ok((await p.request.fetch('/api/login',{method:'POST',data:{username,password},headers:{'X-ERP':'1'}})).ok());await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');}};}
 const card=async(p,k)=>(await p.locator(`[data-db="${k}"]`).innerText()).replace(/\s+/g,' ');
 try{
 const A=await session('faisal'),p=A.p;
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30},{id:'c2',name:'Salmaniya Logistics',terms:30}];
 seed.suppliers=[{id:'s1',name:'Al Rajhi Steel',terms:30,vatNo:'300000000000003'},{id:'s2',name:'Gulf Hire Co',terms:15,vatNo:'310000000000003'}];
 seed.items=[{id:'m1',code:'SA-MT-1',name:'Steel plate',type:'material',salesAccount:'4100',expenseAccount:'5200',unit:'EA',price:1000,cat:'S'},{id:'e1',code:'SA-EQ-1',name:'Mobile crane 50T',type:'rental',incomeAccount:'4000',unit:'HR',price:350,cat:'S'}];
 seed.invSettings={...seed.invSettings,costGuard:'warn'}; // these checks are not about purchase cost (material-cost.test.cjs)
 const d0=new Date().toISOString().slice(0,10),ago=n=>{const d=new Date(d0+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-n);return d.toISOString().slice(0,10);};
 seed.leads=[{id:'l1',name:'Site A',stage:'quoted',value:120000,created:ago(5)},{id:'l2',name:'Site B',stage:'won',value:90000,created:ago(40),updated:ago(3)},{id:'l3',name:'Site C',stage:'new',value:45000,created:ago(2)},{id:'l4',name:'Site D',stage:'lost',value:30000,created:ago(45),updated:ago(35)},{id:'l5',name:'Site E',stage:'new',value:80000,created:ago(40)}];
 seed.settings={...seed.settings,g1:{deliveredOnly:false,receivedOnly:false,allowDirectBill:true}};
 // Not a test of vendor bill files: the company control is off here (tests/vendor-bill-files covers it).
 seed.settings={...(seed.settings||{}),g1:{...(seed.settings?.g1||{}),billFileRequired:false}};
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const ids=await p.evaluate(async()=>{const d0=today();
  const L=(q,pr,it)=>[{desc:it==='m1'?'Steel plate':'Mobile crane 50T',itemId:it,account:it==='m1'?'4100':'4000',cat:'S',unit:it==='m1'?'EA':'HR',qty:q,price:pr}];
  const sos=[];for(const [i,cid,it] of [[1,'c1','m1'],[2,'c2','e1'],[3,'c1','e1']]){const c=createCustomerPO({customerId:cid,custPoNo:'EXT-'+i,date:d0,validFrom:d0,kind:it==='e1'?'service':'materials',lines:L(it==='m1'?10:100,it==='m1'?1000:350,it),acceptTerms:'yes'});c.status='confirmed';const so=createSalesOrder({cpoId:c.id,date:d0});so.status='confirmed';sos.push(so);}
  /* Material is delivered before it is invoiced (rule kept by the owner on 23 Dec 2026). */const deliverAll=(so,date)=>{const no=nextDnNo(date);(S.deliveryNotes=S.deliveryNotes||[]).push({id:uid('dn'),no,date,deliveredOn:date,customerId:so.customerId,soId:so.id,invId:'',status:'delivered',rows:so.lines.filter(l=>prodOf(l.itemId)?.type==='material').map(l=>({desc:l.desc,unit:l.unit,qty:l.qty,remarks:'',soLineId:l.id})),project:'',location:'',vehicle:'',driver:'',driverId:'',ref:'',notes:'',preparedBy:'',waybill:'',tripNo:'',receivedBy:'',receivedOn:'',podRef:''});};deliverAll(sos[0],d0);
  const inv=createInvoice({soId:sos[0].id,date:d0});
  recordPartnerPayment('in',{partnerId:'c1',date:d0,amount:5000,journal:bankJournals()[0].code,['al_'+inv.id]:5000});
  createQuotation({customerId:'c1',date:d0,qkind:'MT',lines:L(5,1000,'m1')});
  const po1=createPurchaseOrder({supplierId:'s1',date:d0,lines:[{desc:'Steel plate',account:'5200',cat:'S',unit:'EA',qty:20,price:700}]});po1.status='approved';
  const po2=g1MakePO('s2',d0,'Sub-hire',[{desc:'Mobile crane 50T',unit:'HR',cat:'S',account:'5200',soLineId:sos[1].lines[0].id,qty:100,price:250}],{soId:sos[1].id,soNo:sos[1].no});po2.status='approved';
  createPurchaseOrder({supplierId:'s2',date:d0,lines:[{desc:'Diesel',account:'5200',cat:'S',unit:'L',qty:1000,price:2}]});
  createBill({poId:po1.id,date:d0,supplierInvNo:'AR-1',qtys:{[po1.lines[0].id]:8}});
  (S.purchaseRequests=S.purchaseRequests||[]).push({id:'prf1',no:'PRF-2026/12-0001',date:d0,requestedBy:'Site',purpose:'Cement',lines:[{desc:'Cement',qty:100,estPrice:18,unit:'BAG'}],status:'submitted'});
  save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});
  return {sos:sos.map(s=>s.id),po2:po2.id,conflict:ERPCloud.state.conflict?.error||null};
 });
 assert.equal(ids.conflict,null);

 // Sales dashboard.
 await p.evaluate(()=>go('sdash','sales'));
 assert.match(await card(p,'pipeline'),/Open pipeline 245,000\.00 SAR ▼ 17\.5% vs previous period 3 open opportunities/,'open leads 120k+45k+80k; leads created 165k in the last 30 days against 200k in the 30 days before');
 assert.match(await card(p,'won'),/Won leads 90,000\.00 SAR.*Win rate 50%/);
 assert.match(await card(p,'orders'),/Sales orders 92,000\.00 SAR.*3 orders · 1 quotations/);
 assert.match(await card(p,'ready'),/Ready to invoice 80,500\.00 SAR.*2 orders/);
 assert.match(await card(p,'collected'),/Collected 5,000\.00 SAR.*1 customer receipts/);
 assert.match(await card(p,'outstanding'),/Outstanding 6,500\.00 SAR/);
 assert.match((await p.locator('.db-grid').first().innerText()).replace(/\s+/g,' '),/Total 365,000\.00 SAR.*Quoted 120,000\.00 · 1 · 33%.*SA-EQ-1 · Mobile crane 50T 70,000\.00.*SA-MT-1 · Steel plate 10,000\.00/);
 const salesRows=()=>p.locator('[data-db-recent=sales] tbody tr');
 assert.equal(await salesRows().count(),3);
 await p.locator('.db-tabs button',{hasText:'Pending invoice'}).click();assert.equal(await salesRows().count(),2);
 assert.equal(await salesRows().first().locator('button').count(),0,'no row buttons (update file, 24 Dec 2026): the row opens the order');
 await p.locator('.db-tabs button',{hasText:'All'}).click();
 await p.locator('#app .db .od-search input').fill('Salmaniya');await p.waitForTimeout(100);assert.equal(await salesRows().count(),1);
 await p.evaluate(()=>{dbUi.sales.q='';render();});
 await p.locator(`[data-db-recent=sales] tr[data-so="${ids.sos[0]}"]`).click();await p.waitForFunction(id=>view==='so'&&soUi.open===id,ids.sos[0]);
 // Invoicing starts from the order itself now (update file, 24 Dec 2026).
 await p.evaluate(id=>{go('sdash','sales');invoiceFrom(id);},ids.sos[1]);
 assert.deepEqual(await p.evaluate(()=>[view,draft.so]),['inv',ids.sos[1]]);
 await p.evaluate(()=>{go('sdash','sales');});await p.locator('[data-db-period]').selectOption('all');assert.doesNotMatch(await card(p,'pipeline'),/previous period/,'no comparison for all time');
 await p.locator('.db-actions button',{hasText:'New sales order'}).click();await p.waitForFunction(()=>view==='so'&&ui.newOpen.so);
 if(OUT){await p.evaluate(()=>go('sdash','sales'));await p.screenshot({path:path.join(OUT,'sales-dashboard.png'),fullPage:true});}
 console.log('PASS sales dashboard: 7 cards from the documents, funnel and top products, tabs, search, row buttons, period, new order');

 // Purchase dashboard.
 await p.evaluate(()=>{dbUi.purchase.p='30d';go('pdash','purchase');});
 assert.match(await card(p,'pos'),/Vendor POs \(net\) 41,000\.00 SAR.*3 orders/);
 assert.match(await card(p,'waiting'),/Waiting for bills 33,400\.00 SAR.*2 approved orders/,'14,000−5,600 + 25,000');
 assert.match(await card(p,'billed'),/Billed by vendors \(net\) 5,600\.00 SAR.*1 vendor bills/);
 assert.match(await card(p,'drafts'),/Draft POs 1.*2,000\.00 SAR awaiting approval/);
 assert.match(await card(p,'margin'),/Margin on sub-hire 10,000\.00 SAR.*Sales 35,000\.00 − vendor cost 25,000\.00 \(28\.6%\)/);
 assert.match(await card(p,'approvals'),/Pending approvals \d+/);
 assert.match(await card(p,'due'),/Due to suppliers 6,440\.00 SAR.*1 open bills · 0 overdue/);
 const att=(await p.locator('.db-grid .card').nth(1).innerText()).replace(/\s+/g,' ');
 assert.match(att,/Purchase requests waiting approval 1.*Purchase orders awaiting approval 1.*Orders waiting for goods receipt 1/);
 assert.match((await p.locator('.db-grid .card').first().innerText()).replace(/\s+/g,' '),/Gulf Hire Co 27,000\.00 · 66%.*Al Rajhi Steel 14,000\.00 · 34%/);
 const poRows=()=>p.locator('[data-db-recent=purchase] tbody tr');
 assert.equal(await poRows().count(),3);await p.locator('.db-tabs button',{hasText:'Waiting bills'}).click();assert.equal(await poRows().count(),2);
 await p.locator(`[data-db-recent=purchase] tr[data-po="${ids.po2}"]`).click();await p.waitForFunction(id=>view==='po'&&poUi.open===id,ids.po2);
 const quick=['bill','payout','payreq','pflow'];
 await p.evaluate(()=>go('pdash','purchase'));assert.equal(await p.locator('[data-db-quick]').count(),4,'only what the top menu does not list');
 for(const v of quick){await p.evaluate(()=>go('pdash','purchase'));await p.locator(`[data-db-quick="${v}"]`).click();assert.equal(await p.evaluate(()=>view),v,'quick access '+v);}
 await p.evaluate(()=>go('pdash','purchase'));await p.locator('.st-priority-row',{hasText:'Purchase requests waiting approval'}).click();
 assert.deepEqual(await p.evaluate(()=>[view,lsState('prf').f.values.status]),['prf',['Waiting approval']]);
 if(OUT){await p.evaluate(()=>{dbUi.purchase.tab='all';go('pdash','purchase');});await p.screenshot({path:path.join(OUT,'purchase-dashboard.png'),fullPage:true});}
 console.log('PASS purchase dashboard: 8 cards from the documents, spend by vendor, needs attention, 4 quick-access sections, tabs, row opens the PO');

 // Finance dashboard: Working capital by IAS 1, the receivables bar, the new queue rows, By activity.
 await p.evaluate(()=>go('dash','accounting'));
 const wc=await p.evaluate(()=>{const all=sums(null,today());return dashWorkingCapital(all);});
 assert.deepEqual(wc,{ca:12340,cl:7940,value:4400},'cash 5,000 + receivables 6,500 + VAT input 840 − (payables 6,440 + VAT output 1,500)');
 const kpis=(await p.locator('.st-kpi-grid').innerText()).replace(/\s+/g,' ');
 assert.match(kpis,/Working capital 4,400\.00 Current assets 12,340\.00 − current liabilities 7,940\.00/);
 assert.match(kpis,/Receivables balance 6,500\.00 100% current/);
 assert.match((await p.locator('.st-priority').innerText()).replace(/\s+/g,' '),/Vendor bills awaiting approval 0.*Unreconciled bank statement lines 0.*VAT return · net VAT on the ledger 660\.00 SAR/);
 // By activity: classified from the document lines with the system's service rule; nothing to enter.
 await p.locator('.st-seg button',{hasText:'By activity'}).click();
 assert.match((await p.locator('[data-activity-chart]').innerText()).replace(/\s+/g,' '),/Equipment rental & services 0\.00.*100% Material supply 10,000\.00.*General 0\.00/,'invoice of the materials order is material supply; the bill without an order is general');
 await p.locator('[data-activity-chart] .st-month').nth(1).hover();assert.match(await p.locator('[data-activity-chart] .st-month').nth(1).locator('.st-tip').innerText(),/Material supply[\s\S]*Margin: 100%/);
 await p.locator('[data-activity-chart] .st-month').nth(2).hover();assert.match(await p.locator('[data-activity-chart] .st-month').nth(2).locator('.st-tip').innerText(),/General[\s\S]*Expenses: 5,600\.00/);
 if(OUT)await p.screenshot({path:path.join(OUT,'finance-dashboard.png'),fullPage:true});
 console.log('PASS finance dashboard: working capital (IAS 1), receivables bar, new queue rows, by activity with tooltip');

 const M=await session('faisal',{width:390,height:800});await M.login();
 await M.p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await M.p.reload();await M.p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 for(const [v,a] of [['sdash','sales'],['pdash','purchase'],['dash','accounting']]){await M.p.evaluate(([v,a])=>go(v,a),[v,a]);await M.p.waitForTimeout(300);
  assert.ok(await M.p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no sideways scroll on '+v);
  if(OUT)await M.p.screenshot({path:path.join(OUT,`${v}-mobile-ar.png`),fullPage:true});}
 assert.match(await M.p.evaluate(()=>{go('pdash','purchase');return document.querySelector('#app h2').textContent;}),/لوحة المشتريات/);
 console.log('PASS Arabic phone 390: three dashboards without sideways scroll');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
