'use strict';
/* RFQs and goods receipts in the sales invoice's record window (owner's request, 22 Dec 2026). Isolated server,
   synthetic data. RFQ: list without row buttons; the price comparison card inside the window (invite a supplier,
   enter prices, order at the best price), each step logged; preview and print. Receipts: list without row buttons;
   the existing form inside the window from New and from the To Bill queue; the saved receipt opens and is logged;
   delete only for an administrator before billing; three-way match stays under the list; Arabic phone 390. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'rfq-grn-window-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 async function session(username,viewport={width:1440,height:1000}){const ctx=await b.newContext({baseURL:base,viewport,acceptDownloads:true}),p=await ctx.newPage();p.on('pageerror',e=>errors.push(username+': '+e.message));p.on('dialog',d=>d.accept());
  await p.addInitScript(()=>{window.print=()=>{};window.open=()=>({document:{write(){},close(){}},focus(){},print(){},close(){}});});
  return {ctx,p,login:async()=>{assert.ok((await p.request.fetch('/api/login',{method:'POST',data:{username,password},headers:{'X-ERP':'1'}})).ok());await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');}};}
 const settle=p=>p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
 const conflict=p=>p.evaluate(()=>ERPCloud.state.conflict?.error||null);
 const btns=async p=>(await p.locator('#app .od-btns button').allInnerTexts()).map(x=>x.trim());
 try{
 const A=await session('faisal'),p=A.p;
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.suppliers=[{id:'s1',name:'Al Rajhi Steel',terms:30,vatNo:'300000000000003'},{id:'s2',name:'Gulf Cement',terms:30,vatNo:'310000000000003'}];
 seed.settings={...seed.settings,g1:{deliveredOnly:false,receivedOnly:false,allowDirectBill:true}};
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 for(const [username,name,role,permissions] of [['buyer','Buyer','custom',{purchase:'write'}],['reader','Reader','viewer']])
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username,name,role,permissions,password},headers:{'X-ERP':'1'}})).ok());
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const ids=await p.evaluate(async()=>{
  const d0=today();
  for(let i=0;i<85;i++)g1CreateRfq({date:d0,lines:[{desc:'Cement '+i,unit:'BAG',qty:10+i}]});
  const r=g1CreateRfq({date:d0,requestedBy:'Site engineer',note:'For site A',lines:[{desc:'Cement',unit:'BAG',qty:100},{desc:'Steel bar',unit:'TON',qty:2}]});
  const po=createPurchaseOrder({supplierId:'s1',date:d0,lines:[{desc:'Steel plate',account:'5200',cat:'S',unit:'EA',qty:20,price:700}]});po.status='approved';
  const g=[];for(let i=0;i<3;i++){S.poReceipts=S.poReceipts||[];const no=nextNo('GRN');S.poReceipts.push({id:uid('grn'),no,date:d0,poId:po.id,poNo:po.no,supplierId:'s1',ref:'WB-'+i,direct:false,dnNo:'',note:'',lines:[{poLineId:po.lines[0].id,qty:1}]});g.push(S.poReceipts.at(-1).id);}
  save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});
  return {rfq:r.id,po:po.id,grn:g[0]};
 });
 assert.equal(await conflict(p),null);
 const open=async(page,route,id)=>{await page.evaluate(([route,id])=>{go(route,'purchase');avOpen(route,id);},[route,id]);await page.locator('#app .od-title h1').waitFor();};

 // RFQ list and record.
 await p.evaluate(()=>go('rfq','purchase'));
 assert.equal((await p.locator('[data-av-list] thead').innerText()).replace(/\s+/g,' ').trim(),'No. Date Sales order Lines Suppliers Purchase orders Status');
 assert.equal(await p.locator('[data-av-list] tbody button').count(),0,'no buttons on rows');
 await p.evaluate(()=>{avState('rfq').page=1;render();});const rowId=await p.locator('tr[data-av]').nth(1).getAttribute('data-av');
 await p.locator('tr[data-av]').nth(1).focus();await p.keyboard.press('Enter');await p.locator('#app .od-title h1').waitFor();
 await p.locator('.od-crumb button',{hasText:'RFQs'}).click();await p.waitForTimeout(150);
 assert.deepEqual(await p.evaluate(()=>[avState('rfq').page,document.activeElement?.dataset?.av]),[1,rowId]);
 await p.evaluate(()=>{avState('rfq').page=0;});
 console.log('PASS RFQ list: no row buttons, late page, Enter, back with state');

 // Cancel request (audit, 24 Dec 2026) is offered until a purchase order is raised from the request.
 await open(p,'rfq',ids.rfq);assert.deepEqual(await btns(p),['Preview','Print','Linked documents','Cancel request']);
 const tab=p.locator('.od-tab-body');
 await tab.locator('select').selectOption('s1');await settle(p);await p.locator('.act-panel',{hasText:'Supplier invited: Al Rajhi Steel'}).waitFor();
 await tab.locator('select').selectOption('s2');await settle(p);
 const lines=await p.evaluate(id=>S.rfqs.find(r=>r.id===id).lines.map(l=>l.id),ids.rfq);
 await tab.locator(`[name="p_s1_${lines[0]}"]`).fill('18');await tab.locator(`[name="p_s2_${lines[0]}"]`).fill('16.5');
 await tab.locator(`[name="p_s1_${lines[1]}"]`).fill('2500');await tab.locator('[name=lead_s1]').fill('7 days');
 await tab.locator('button',{hasText:'Save prices'}).click();await settle(p);assert.equal(await conflict(p),null);
 await p.locator('.act-panel',{hasText:'Saved supplier prices (3 prices changed)'}).waitFor();
 await p.locator('.act-panel li[data-event] .act-more').first().click();
 assert.match(await p.locator('.act-panel .act-details').first().innerText(),/Line 1 · price from Gulf Cement: — → 16\.5/);
 await tab.locator('button',{hasText:'Create PO(s) at best price per line'}).click();await settle(p);assert.equal(await conflict(p),null);
 const made=await p.evaluate(id=>S.rfqs.find(r=>r.id===id).poIds.map(x=>S.purchaseOrders.find(p=>p.id===x).no),ids.rfq);assert.equal(made.length,2);
 await p.locator('.act-panel',{hasText:'Purchase order(s) created: '+made.join(', ')}).waitFor();
 assert.match(await p.locator('.od-title').innerText(),/Ordered/);
 await p.locator('.od-btns button',{hasText:'Print'}).click();await p.locator('.act-panel',{hasText:'Requested printing of the document'}).waitFor();
 if(OUT)await p.screenshot({path:path.join(OUT,'rfq-open.png'),fullPage:true});
 console.log('PASS RFQ window: invite suppliers, prices (logged per line and supplier), POs at best price, print');

 // Receipts.
 await p.evaluate(()=>go('grn','purchase'));
 assert.equal((await p.locator('[data-av-list] thead').innerText()).replace(/\s+/g,' ').trim(),'No. Date PO Supplier Supplier ref. Delivered to Quantity Status');
 assert.equal(await p.locator('[data-av-list] tbody button').count(),0,'no buttons on rows');
 assert.match(await p.locator('#app').innerText(),/Three-way match/);
 await open(p,'grn',ids.grn);assert.deepEqual(await btns(p),['Preview','Linked documents','Delete']);
 const B=await session('buyer');await B.login();await open(B.p,'grn',ids.grn);assert.deepEqual(await btns(B.p),['Preview','Linked documents'],'buyer: delete is for an administrator');
 const R=await session('reader');await R.login();await open(R.p,'grn',ids.grn);assert.deepEqual(await btns(R.p),['Preview','Linked documents'],'read-only');
 await p.locator('.od-btns button',{hasText:'Delete'}).click();await settle(p);assert.equal(await conflict(p),null);
 assert.equal(await p.evaluate(id=>S.poReceipts.some(g=>g.id===id),ids.grn),false);
 assert.ok(await p.evaluate(id=>S.audit.some(e=>e.section==='poReceipts'&&e.docId===id&&e.facts?.act==='deleted'),ids.grn),'deletion kept in the log');
 console.log('PASS receipt list and record: no row buttons, three-way match under the list, delete per role and logged');

 // New receipt from the To Bill queue's "Record receipt": the form opens with the order chosen, the saved receipt opens.
 await p.evaluate(id=>wfOpenReceipt(id),ids.po);const form=p.locator('form[onsubmit="return g1SaveGrn(event)"]');await form.waitFor();
 await form.locator('[name=ref]').fill('WB-NEW');await form.locator(`input[name^="q_"]`).first().fill('5');
 await form.locator('button',{hasText:'Save receipt'}).click();await settle(p);assert.equal(await conflict(p),null);
 await p.locator('#app .od-title h1').waitFor();
 await p.locator('.act-panel',{hasText:/Recorded the receipt against PO-\S+ \(quantity 5\)/}).waitFor();
 await p.locator('.od-tabs button',{hasText:'Linked documents'}).click();await p.locator('.od-tab-body button',{hasText:/PO-/}).click();await p.waitForFunction(()=>view==='po');
 console.log('PASS record receipt from the queue: form in the window, saved receipt opens and is logged, PO opens from it');

 const M=await session('faisal',{width:390,height:800});await M.login();
 await M.p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await M.p.reload();await M.p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await open(M.p,'rfq',ids.rfq);await M.p.waitForTimeout(300);
 assert.ok(await M.p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no sideways scroll');
 console.log('PASS Arabic phone 390 without sideways scroll');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
