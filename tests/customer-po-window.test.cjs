'use strict';
/* Customer POs in the sales invoice's record window (owner's request, 22 Dec 2026). Isolated server, synthetic data.
   Covers the list (no actions column, filters, sort, late page, export, back with state), each action of the old row
   in its new place per status and role (manager, editor without approval, read-only), the in-window edit with
   Discard / Save / Stay, the original PO upload, the sales order from the balance and the way back, the second
   sales order refused for the same balance, save failure, two users, rapid navigation, print and mail events, and
   Arabic on a 360 / 390 phone. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'cpo-window-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
// Status is ticked in the search menu.
const pickStatus=async(p,k,v)=>{await p.evaluate(([k,v])=>{const f=lsState(k).f;if(v)f.values.status=[v];else delete f.values.status;render();},[k,v]);};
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
 seed.settings={...seed.settings,terms:'Payment within 30 days of the invoice.'};
 seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30,email:'ap@gulf.example'},{id:'c2',name:'Salmaniya Logistics',terms:30,email:'ap@salm.example'}];
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 for(const [username,name,role,permissions] of [['shafeeq','Shafeeq','admin'],['editor','Sales editor','custom',{sales:'write'}],['reader','Reader','viewer']])
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username,name,role,permissions,password},headers:{'X-ERP':'1'}})).ok());
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 // 1000 orders: draft, under review, confirmed and cancelled in turn, for two customers; then four named cases.
 const ids=await p.evaluate(async()=>{
  const d0=today(),L=q=>[{desc:'Steel plate',account:'4100',cat:'S',unit:'EA',qty:q,price:1000}];
  for(let i=1;i<=1000;i++){const o=createCustomerPO({customerId:i%2?'c1':'c2',custPoNo:'EXT-'+i,date:d0,validFrom:d0,lines:L(i%7+1),acceptTerms:'yes'});o.status=['draft','review','confirmed','cancelled'][i%4];}
  const mk=(n,st)=>{const o=createCustomerPO({customerId:'c1',custPoNo:n,date:d0,validFrom:d0,lines:L(10),acceptTerms:'yes'});o.status=st;return o;};
  const draftOne=mk('CASE-DRAFT','draft'),full=mk('CASE-FULL','confirmed'),part=mk('CASE-PART','confirmed'),used=mk('CASE-USED','confirmed');
  createSalesOrder({cpoId:part.id,date:d0,qtys:{[part.lines[0].id]:4}});createSalesOrder({cpoId:used.id,date:d0});
  save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});
  return {draft:draftOne.id,full:full.id,part:part.id,used:used.id,review:S.customerPos.find(o=>o.status==='review').id,cancelled:S.customerPos.find(o=>o.status==='cancelled').id};
 });
 assert.equal(await conflict(p),null);
 const open=async(page,id)=>{await page.evaluate(id=>{go('cpo','sales');avOpen('cpo',id);},id);await page.locator('#app .od-title h1').waitFor();};

 // List: no actions column, filters, sort, late page, Enter, position, next, back with the same state, export.
 await p.evaluate(()=>go('cpo','sales'));
 assert.equal((await p.locator('[data-av-list] thead').innerText()).replace(/\s+/g,' ').trim(),'System no. Customer PO no. Customer Validity Total Sales orders Status');
 assert.equal(await p.locator('[data-av-list] tbody button').count(),0,'no buttons on rows');
 await pickStatus(p,'cpo','Confirmed');await p.locator('select.av-filter').nth(0).selectOption('c2');await p.locator('select.av-filter').nth(1).selectOption('old');
 const filtered=await p.evaluate(()=>avRows('cpo').map(r=>r.id));assert.equal(filtered.length,250);
 assert.ok(await p.evaluate(ids=>ids.every(id=>{const o=S.customerPos.find(x=>x.id===id);return o.customerId==='c2'&&wfConfirmed(o);}),filtered));
 await p.evaluate(()=>{avState('cpo').page=2;render();});
 const row=p.locator('tr[data-av]').nth(30),rowId=await row.getAttribute('data-av');assert.equal(rowId,filtered[190]);
 await row.focus();await p.keyboard.press('Enter');await p.locator('#app .od-title h1').waitFor();
 assert.match(await p.locator('.od-crumb .od-pager').innerText(),/^191 \/ 250/);
 await p.locator('.od-crumb .od-pager button').nth(1).click();assert.equal(await p.evaluate(()=>avState('cpo').open),filtered[191]);
 await p.locator('.od-crumb button',{hasText:'Customer POs'}).click();await p.waitForTimeout(150);
 assert.deepEqual(await p.evaluate(()=>{const s=avState('cpo');return [s.page,(lsState('cpo').f.values.status||[''])[0],s.customer,s.sort,document.activeElement?.dataset?.av];}),[2,'Confirmed','c2','old',filtered[191]]);
 const download=p.waitForEvent('download');await p.locator('.av-toolbar button',{hasText:'Export Excel'}).click();
 const xl=require('./xlsx-read.cjs')(await (await download).path());
 assert.equal(xl.length,251);assert.equal(xl[1][0],await p.evaluate(id=>S.customerPos.find(x=>x.id===id).no,filtered[0]));
 if(OUT)await p.screenshot({path:path.join(OUT,'cpo-list.png')});
 await p.evaluate(()=>{Object.assign(avState('cpo'),{st:'',customer:'',sort:'new',page:0});});
 console.log('PASS list: 1000 orders, no actions column, filters and sort, late page, Enter, next, back with state, export in order');

 // Each action of the old row, in the window, per status and role.
 const expect={
  draft:['Edit','Submit for review','Confirm','Preview system document','Print','Email','Linked documents','Cancel order'],
  review:['Confirm','Back to draft','Preview system document','Print','Email','Linked documents','Cancel order'],
  full:['Edit','Create sales order','Preview system document','Print','Email','Linked documents','Cancel order'],
  part:['Edit','Create sales order','Preview system document','Print','Email','Linked documents'],
  used:['Edit','Preview system document','Print','Email','Linked documents'],
  cancelled:['Preview system document','Print','Email','Linked documents']};
 for(const [k,list] of Object.entries(expect)){await open(p,ids[k]);assert.deepEqual(await btns(p),list,k);}
 const E=await session('editor');await E.login();await open(E.p,ids.draft);
 // Sales staff confirm customer POs themselves (owner, 29 Dec 2026); cancelling still needs its own right.
 assert.deepEqual(await btns(E.p),['Edit','Submit for review','Confirm','Preview system document','Print','Email','Linked documents'],'editor: Confirm with sales edit access, no Cancel without the right');
 const R=await session('reader');await R.login();await open(R.p,ids.part);
 assert.deepEqual(await btns(R.p),['Preview system document','Print','Email','Linked documents'],'read-only');
 assert.ok(await R.p.locator('.act-panel').count(),'read-only user sees the log');
 console.log('PASS actions per status (draft, review, full, partial, used up, cancelled) and role (manager, editor, read-only)');

 // Status changes, with Arabic wording for Confirm.
 await open(p,ids.draft);await p.locator('.od-btns button',{hasText:'Submit for review'}).click();await settle(p);
 await p.locator('.act-panel',{hasText:'Submitted the order for review'}).waitFor();
 assert.match(await p.locator('.act-panel').innerText(),/Submitted for review · saved/);
 await p.evaluate(()=>{ERPText.setLanguage?ERPText.setLanguage('ar'):localStorage.setItem('sumou-erp-language','ar');});
 if(!(await p.evaluate(()=>ERPText.language==='ar'))){await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');await open(p,ids.draft);}else await p.evaluate(()=>render());
 assert.ok((await btns(p)).includes('تأكيد'),'Confirm is تأكيد in Arabic');
 await p.locator('.od-btns button',{hasText:'تأكيد'}).click();await settle(p);await p.locator('.act-panel',{hasText:'أكّد الأمر'}).waitFor();
 await p.evaluate(()=>localStorage.setItem('sumou-erp-language','en'));await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 console.log('PASS submit for review and confirm (تأكيد), each logged');

 // Edit inside the window: Discard writes nothing; Stay keeps the edit; Save logs the line change.
 await open(p,ids.full);const rev=await p.evaluate(()=>ERPCloud.state.rev);
 await p.locator('.od-btns button',{hasText:'Edit'}).click();await p.locator('#wfOrderForm').waitFor();
 await p.locator('#wfLines [name=qty]').first().fill('12');
 await p.locator('.od-btns button',{hasText:'Discard'}).click();
 assert.equal(await p.evaluate(()=>ERPCloud.state.rev),rev,'discard writes nothing');
 await p.locator('.od-btns button',{hasText:'Edit'}).click();await p.locator('#wfLines [name=qty]').first().fill('12');
 await p.locator('.od-crumb .od-pager button').nth(1).click();await p.locator('#avGuard').waitFor();
 await p.locator('#avGuard button',{hasText:'Stay'}).click();assert.equal(await p.locator('#wfOrderForm').count(),1,'Stay keeps the edit');
 await p.locator('#wfOrderForm button[type=submit]').click();await settle(p);assert.equal(await conflict(p),null);
 await p.locator('#app .od-title h1').waitFor();assert.equal(await p.evaluate(()=>avState('cpo').open),ids.full);
 await p.locator('.act-panel',{hasText:'Edited the order'}).first().waitFor();
 const ev=await p.evaluate(id=>S.audit.filter(e=>e.section==='customerPos'&&e.docId===id).at(-1),ids.full);
 assert.ok(ev.changes.some(c=>c.f==='line_qty'&&c.row==='1'&&c.from==='10'&&c.to==='12'));assert.deepEqual([ev.facts.totalFrom,ev.facts.totalTo],[11500,13800]);
 await p.locator('.act-panel li[data-event] .act-more').first().click();
 assert.match(await p.locator('.act-panel .act-details').first().innerText(),/Line 1 · Quantity: 10 → 12/);
 console.log('PASS edit in the window: Discard, Stay, Save with line, field and totals in the log');

 // The customer's original: upload, then its own preview; the system document preview is separate.
 await p.locator('.od-btns button',{hasText:'Edit'}).click();
 await p.locator('#wfOrderForm input[name=sourceFile]').setInputFiles({name:'customer-po.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')});
 await p.locator('#wfOrderForm button[type=submit]').click();await settle(p);assert.equal(await conflict(p),null);
 await p.locator('.act-panel',{hasText:'Original attached: customer-po.pdf'}).waitFor();
 assert.ok((await btns(p)).includes("Preview customer's original"));
 await p.locator('.od-tabs button',{hasText:'Original PO'}).click();assert.match(await p.locator('.od-tab-body').innerText(),/customer-po\.pdf/);
 console.log("PASS original attached and logged; its preview appears only with a file");

 // Sales order from the balance, the way back, and no second order for the same balance.
 await open(p,ids.part);await p.locator('.od-btns button',{hasText:'Create sales order'}).click();
 await p.locator('.av-return',{hasText:'Back to customer PO'}).waitFor();
 const so=await p.evaluate(async id=>{const s=createSalesOrder({cpoId:id,date:today()});save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});return s.no;},ids.part);
 assert.equal(await conflict(p),null);
 await p.locator('.av-return button').click();await p.locator('#app .od-title h1').waitFor();assert.equal(await p.evaluate(()=>avState('cpo').open),ids.part);
 await p.locator('.act-panel',{hasText:'Sales order created: '+so}).waitFor();
 assert.ok(!(await btns(p)).includes('Create sales order'),'balance used up');
 assert.match(await p.evaluate(id=>{try{createSalesOrder({cpoId:id,date:today()});return 'created';}catch(e){return e.message;}},ids.part),/Enter a quantity|more than/);
 await p.evaluate(id=>{const o=S.customerPos.find(x=>x.id===id),s=S.salesOrders.find(x=>x.cpoId===id);S.salesOrders.push({...JSON.parse(JSON.stringify(s)),id:'SO-DUP',no:'SO-DUP',lines:s.lines.map(l=>({...l,id:'SO-DUP-'+l.id}))});save();},ids.part);await settle(p);
 assert.ok(await conflict(p),'the server refuses a second order for the same balance');
 await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 assert.equal(await p.evaluate(()=>S.salesOrders.some(s=>s.id==='SO-DUP')),false);
 console.log('PASS sales order from the balance, way back, second order for the same balance refused (client and server)');

 // Save failure and two users: nothing recorded as done.
 await p.waitForFunction(()=>Array.isArray(S.audit)&&S.audit.length>0);
 const before=await p.evaluate(id=>S.audit.filter(e=>e.docId===id).length,ids.used);
 await p.evaluate(id=>{const o=S.customerPos.find(x=>x.id===id);o.lines[0].qty=1;save();},ids.used);await settle(p);
 assert.ok(await conflict(p),'reducing below the ordered quantity is refused');
 await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await p.waitForFunction(()=>Array.isArray(S.audit)&&S.audit.length>0);
 assert.equal(await p.evaluate(id=>S.audit.filter(e=>e.docId===id).length,ids.used),before,'no event for a refused save');
 const T=await session('shafeeq');await T.login();await open(T.p,ids.full);await open(p,ids.full);
 for(const [page,q] of [[T.p,'13'],[p,'14']]){await page.locator('.od-btns button',{hasText:'Edit'}).click();await page.locator('#wfLines [name=qty]').first().fill(q);}
 await T.p.locator('#wfOrderForm button[type=submit]').click();await settle(T.p);assert.equal(await conflict(T.p),null);
 await p.locator('#wfOrderForm button[type=submit]').click();await settle(p);
 assert.ok(await conflict(p),'the second user\'s stale save is refused');
 console.log('PASS refused save leaves no event; stale save of a second user refused');

 // Rapid navigation: the log always belongs to the order on screen.
 await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');await open(p,ids.full);
 for(let i=0;i<6;i++)await p.locator('.od-crumb .od-pager button').nth(1).click();
 await p.waitForTimeout(400);
 const shown=await p.evaluate(()=>[avState('cpo').open,document.querySelector('.act-panel')?.dataset.act,document.querySelector('#app .od-title h1').textContent]);
 assert.equal(shown[1],'customerPos|'+shown[0]);assert.equal(shown[2],await p.evaluate(id=>S.customerPos.find(x=>x.id===id).no,shown[0]));
 console.log('PASS rapid navigation keeps the log with its order');

 // Print request and mail draft are logged honestly; the print document is the existing one.
 await open(p,ids.full);await p.locator('.od-btns button',{hasText:'Print'}).click();
 await p.locator('.act-panel',{hasText:'Requested printing of the document'}).waitFor();
 await p.locator('.od-btns button',{hasText:'Email'}).click();await p.locator('#avSendDlg button',{hasText:'Send'}).click();
 await p.locator('.act-panel',{hasText:'Prepared an email in the mail app to ap@gulf.example'}).waitFor();
 assert.doesNotMatch(await p.locator('.act-panel').innerText(),/\bSent\b|Delivered|sentLog|paidTrade/);
 assert.match(await p.evaluate(id=>docHtml('cpo',id),ids.full),/Customer PO no\. \| رقم أمر الشراء للعميل/);
 if(OUT)await p.screenshot({path:path.join(OUT,'cpo-open.png'),fullPage:true});
 console.log('PASS print request and mail draft logged, never "sent"; print document unchanged');

 // Arabic phone 360 / 390: the log in the same window, no sideways scroll.
 for(const width of [360,390]){const M=await session('faisal',{width,height:800});await M.login();
  await M.p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await M.p.reload();await M.p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await open(M.p,ids.full);await M.p.waitForTimeout(300);
  assert.ok(await M.p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no sideways scroll at '+width);
  await M.p.locator('.av-mtabs button').nth(1).click();assert.ok(await M.p.locator('.act-panel').isVisible());
  if(OUT)await M.p.screenshot({path:path.join(OUT,`cpo-mobile-ar-${width}.png`),fullPage:true});await M.ctx.close();}
 console.log('PASS Arabic phone 360 and 390: log tab in the window, no sideways scroll');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
