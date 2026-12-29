'use strict';
/* Purchase requests (PRF) in the sales invoice's record window (owner's request, 22 Dec 2026). Isolated server,
   synthetic data. List without an actions column (with the old counts); each action of the old row in its new place
   per status and role; submit, approve, reject with reason, raise a purchase order from the card inside the window,
   get quotes and cancel, each logged; the existing form inside the window; print logged; Arabic phone 390. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'prf-window-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
// Status is ticked in the search menu.
const pickStatus=async(p,k,v)=>{await p.evaluate(([k,v])=>{const f=lsState(k).f;if(v)f.values.status=[v];else delete f.values.status;render();},[k,v]);};
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 async function session(username,viewport={width:1440,height:1000}){const ctx=await b.newContext({baseURL:base,viewport,acceptDownloads:true}),p=await ctx.newPage();p.on('pageerror',e=>errors.push(username+': '+e.message));
  p.on('dialog',d=>d.type()==='prompt'?d.accept(/reason/i.test(d.message())?'Price above budget':'Faisal'):d.accept());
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
 seed.suppliers=[{id:'s1',name:'Al Rajhi Steel',terms:30,vatNo:'300000000000003'}];
 const d0=new Date().toISOString().slice(0,10);
 const req=(i,st)=>({id:'prf'+i,no:'PRF-2026/12-'+String(i).padStart(4,'0'),date:d0,requestedBy:'Site engineer',department:'Operations',purpose:'Cement for site '+i,priority:'Normal',lines:[{desc:'Cement',qty:100,estPrice:18,unit:'BAG',remarks:''}],status:st});
 seed.purchaseRequests=[...Array.from({length:90},(_,i)=>req(i+1,['draft','submitted','approved'][i%3])),req(91,'draft'),req(92,'submitted'),req(93,'approved'),req(94,'submitted'),req(95,'approved'),req(96,'rejected'),req(97,'cancelled')];
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 for(const [username,name,role,permissions] of [['buyer','Buyer','custom',{purchase:'write'}],['reader','Reader','viewer']])
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username,name,role,permissions,password},headers:{'X-ERP':'1'}})).ok());
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const open=async(page,id)=>{await page.evaluate(id=>{go('prf','purchase');avOpen('prf',id);},id);await page.locator('#app .od-title h1').waitFor();};

 await p.evaluate(()=>go('prf','purchase'));
 assert.equal((await p.locator('[data-av-list] thead').innerText()).replace(/\s+/g,' ').trim(),'Request Date Requested by Purpose Lines Estimate Needed by PO / RFQ Status');
 assert.equal(await p.locator('[data-av-list] tbody button').count(),0,'no buttons on rows');
 assert.match((await p.locator('.prq-sum').innerText()).replace(/\s+/g,' '),/Waiting approval: 32 57,600\.00 Approved, to order: 32 57,600\.00 Sent for quotes: 0 PO raised: 0/);
 await pickStatus(p,'prf','Waiting approval');assert.ok(await p.evaluate(()=>avRows('prf').length===32));
 await pickStatus(p,'prf','');
 await p.evaluate(()=>{avState('prf').page=1;render();});const rowId=await p.locator('tr[data-av]').nth(4).getAttribute('data-av');
 await p.locator('tr[data-av]').nth(4).focus();await p.keyboard.press('Enter');await p.locator('#app .od-title h1').waitFor();
 await p.locator('.od-crumb button',{hasText:'Purchase requests'}).click();await p.waitForTimeout(150);
 assert.deepEqual(await p.evaluate(()=>[avState('prf').page,document.activeElement?.dataset?.av]),[1,rowId]);
 await p.evaluate(()=>{avState('prf').page=0;});
 console.log('PASS list: no actions column, counts of the old screen, status filter, late page, Enter, back with state');

 const all=['Preview','Print / PDF','Linked documents'];
 const expect={prf91:['Submit','Edit',...all,'Cancel request'],prf92:['Approve','Reject','Edit',...all,'Cancel request'],prf93:['Raise PO','Get quotes',...all,'Cancel request'],prf96:['Edit',...all],prf97:all};
 for(const [id,list] of Object.entries(expect)){await open(p,id);assert.deepEqual(await btns(p),list,id);}
 const B=await session('buyer');await B.login();await open(B.p,'prf92');assert.deepEqual(await btns(B.p),['Edit',...all],'buyer: no approve, reject or cancel without the rights');
 const R=await session('reader');await R.login();await open(R.p,'prf91');assert.deepEqual(await btns(R.p),all,'read-only');
 console.log('PASS actions per status (draft, waiting, approved, rejected, cancelled) and role (manager, buyer, read-only)');

 await open(p,'prf91');await p.locator('.od-btns button',{hasText:'Submit'}).click();await settle(p);await p.locator('.act-panel',{hasText:'Submitted for approval'}).waitFor();
 await p.locator('.od-btns button',{hasText:'Approve'}).click();await settle(p);await p.locator('.act-panel',{hasText:'Approved the request (approver: Faisal)'}).waitFor();
 await open(p,'prf94');await p.locator('.od-btns button',{hasText:'Reject'}).click();await settle(p);await p.locator('.act-panel',{hasText:'Rejected the request: Price above budget'}).waitFor();
 console.log('PASS submit, approve (with approver) and reject (with reason), each logged');

 // Raise a purchase order from the card inside the window.
 await open(p,'prf93');await p.locator('.od-btns button',{hasText:'Raise PO'}).click();
 const conv=p.locator('#prfConv form');await conv.waitFor();assert.equal(await p.locator('.od-tabs button.on').innerText(),'Raise PO');
 await conv.locator('select[name=supplierId]').selectOption('s1');await conv.locator('select[name=a_0]').selectOption({index:1});
 await conv.locator('button',{hasText:'Create purchase order'}).click();await settle(p);assert.equal(await conflict(p),null);
 const poNo=await p.evaluate(()=>S.purchaseOrders.at(-1).no);
 await p.locator('.act-panel',{hasText:'Purchase order raised: '+poNo}).waitFor();
 await p.locator('.od-tabs button',{hasText:'Linked documents'}).click();await p.locator('.od-tab-body button',{hasText:poNo}).click();
 await p.waitForFunction(()=>view==='po');
 await open(p,'prf95');await p.locator('.od-btns button',{hasText:'Get quotes'}).click();await settle(p);await p.locator('.act-panel',{hasText:/Sent for supplier quotes RFQ/}).waitFor();
 console.log('PASS raise PO in the window and get quotes, each logged; the PO opens from linked documents');

 // Edit inside the window; cancel; print.
 await open(p,'prf96');const rev=await p.evaluate(()=>ERPCloud.state.rev);
 await p.locator('.od-btns button',{hasText:'Edit'}).click();const form=p.locator('form[onsubmit="return erpPrfSave(event)"]');await form.waitFor();
 await form.locator('.pl-qty').first().fill('120');
 await p.locator('.od-btns button',{hasText:'Discard'}).click();assert.equal(await p.evaluate(()=>ERPCloud.state.rev),rev,'discard writes nothing');
 await p.locator('.od-btns button',{hasText:'Edit'}).click();await form.waitFor();await form.locator('.pl-qty').first().fill('120');
 await form.locator('button[value=draft]').click();await settle(p);assert.equal(await conflict(p),null);
 await p.locator('#app .od-title h1').waitFor();assert.equal(await p.evaluate(()=>avState('prf').open),'prf96');
 const ev=await p.evaluate(()=>S.audit.filter(e=>e.section==='purchaseRequests'&&e.docId==='prf96').at(-1));
 assert.ok(ev.changes.some(c=>c.f==='line_qty'&&c.row==='1'&&c.from==='100'&&c.to==='120'));
 await open(p,'prf92');await p.locator('.od-btns button',{hasText:'Cancel request'}).click();await settle(p);await p.locator('.act-panel',{hasText:'Cancelled the request'}).waitFor();
 await p.locator('.od-btns button',{hasText:'Print / PDF'}).click();await p.locator('.act-panel',{hasText:'Requested printing of the document'}).waitFor();
 if(OUT)await p.screenshot({path:path.join(OUT,'prf-open.png'),fullPage:true});
 console.log('PASS edit in the window (Discard, Save logs the line), cancel and print logged');

 const M=await session('faisal',{width:390,height:800});await M.login();
 await M.p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await M.p.reload();await M.p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await open(M.p,'prf93');await M.p.waitForTimeout(300);
 assert.ok(await M.p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no sideways scroll');
 console.log('PASS Arabic phone 390 without sideways scroll');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
