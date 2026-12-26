'use strict';
/* Sales activities and follow-ups (owner's Sales update, step 1, 27 Dec 2026). Isolated server, synthetic data: the menu
   stays in Sales, create, edit, reschedule, complete with the next follow-up, cancel and reopen, filters and tiles, leads
   in the same list, the customer, quotation and order tabs, attachment, reminders, the server's rules, permissions, and
   everything is still there after signing in again. Arabic and a 390 px phone without sideways scroll. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sales-act-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const Policy=require('../public/js/sales-activity-policy.js');
const password='UI-test-Sumou-2026';
const t0=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'}),day=n=>{const d=new Date(t0+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 async function session(username,viewport={width:1440,height:1000}){const ctx=await b.newContext({baseURL:base,viewport}),p=await ctx.newPage();p.on('pageerror',e=>errors.push(username+': '+e.message));
  return {ctx,p,login:async()=>{assert.ok((await p.request.fetch('/api/login',{method:'POST',data:{username,password},headers:{'X-ERP':'1'}})).ok());await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');}};}
 const flush=p=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 const shot=async(p,n)=>{if(OUT)await p.screenshot({path:path.join(OUT,n+'.png')});};
 try{
 const A=await session('shafeeq'),p=A.p;
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'shafeeq',name:'Shafeeq',password},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Al Khobar',postal:'34425',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30},{id:'c2',name:'Salmaniya Logistics',terms:30}];
 const doc=(id,no,customerId)=>({id,no,date:t0,customerId,status:'draft',lines:[{id:id+'-L1',desc:'Crane',qty:1,price:100,unit:'HR',cat:'S',account:'4000',invoicedQty:0,net:100,vat:15}],net:100,vat:15,total:115});
 seed.quotations=[{...doc('q1','QT-1','c1'),validUntil:day(30)},{...doc('q2','QT-2','c2'),validUntil:day(30)}];seed.salesOrders=[doc('so1','SO-00001','c1')];seed.seq={...seed.seq,SO:1};
 seed.leads=[{id:'l1',name:'New Port Project',stage:'contacted',value:1000,followUp:day(-1),created:day(-9)},{id:'l2',name:'Closed One',stage:'won',value:5,followUp:day(-5),created:day(-9)}];
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 for(const [username,permissions] of [['seller',{sales:'write'}],['reader',{sales:'read'}],['buyer',{purchase:'write'}]])
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username,name:username,role:'custom',permissions,password},headers:{'X-ERP':'1'}})).ok());
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');

 // Menu: the page is in Sales, without the arrow; Sales Team is outside Orders; Credit Notes opens inside Sales.
 await p.evaluate(()=>go('sdash','sales'));
 await p.locator('#nav .menu > button',{hasText:'Activities & Follow-ups'}).click();
 assert.deepEqual(await p.evaluate(()=>[view,ui.app]),['sact','sales']);
 assert.ok(!(await p.locator('#nav').innerText()).includes('↗'));
 assert.equal(await p.locator('#nav .sa-badge').innerText(),'1','the overdue lead is counted');
 await p.locator('#nav .menu > button',{hasText:'Sales Team'}).click();assert.deepEqual(await p.evaluate(()=>[view,ui.app]),['sper','sales']);
 for(const [label,route] of [['Quotations','qt'],['Sales Orders','so'],['Deliveries','dnote'],['Timesheets','cts'],['To Invoice','toinv'],['Credit Notes','cnl']]){
  await p.locator('#nav .so-orders-dd .ddtop').click();await p.locator('#nav .so-orders-dd .acc-menu-item',{hasText:label}).first().click();
  assert.deepEqual(await p.evaluate(()=>[view,ui.app]),[route,'sales'],label);}
 console.log('PASS menu: Activities stays in Sales, every Orders option opens its page, Sales Team outside');

 await p.evaluate(()=>go('sact','sales'));await p.locator('[data-sa-new]').click();await p.locator('#nav .menu > button',{hasText:'Activities & Follow-ups'}).click();assert.equal(await p.locator('#saForm').count(),0,'the menu returns to the list');
 // Create: quotations and orders of the chosen customer only; number given automatically.
 await p.evaluate(()=>go('sact','sales'));await p.locator('[data-sa-new]').click();
 const form=p.locator('#saForm');
 await form.locator('[name=subject]').fill('Send the crane offer');await form.locator('button[type=submit]').click();
 assert.equal(await p.evaluate(()=>(S.salesActivities||[]).length),0,'a customer is needed');
 await form.locator('[name=type]').selectOption('quotation');await form.locator('[name=customerId]').selectOption('c1');
 assert.deepEqual(await form.locator('[name=quotationId] option').evaluateAll(x=>x.map(o=>o.value)),['','q1']);
 assert.deepEqual(await form.locator('[name=soId] option').evaluateAll(x=>x.map(o=>o.value)),['','so1']);
 await form.locator('[name=quotationId]').selectOption('q1');await form.locator('[name=soId]').selectOption('so1');
 await form.locator('[name=date]').fill(day(-3));await form.locator('[name=followUp]').fill(day(-5));await form.locator('button[type=submit]').click();
 assert.equal(await p.evaluate(()=>(S.salesActivities||[]).length),0,'the follow-up cannot be before the activity');
 await form.locator('[name=followUp]').fill(day(-1));await form.locator('[name=priority]').selectOption('high');await form.locator('[name=description]').fill('Crane 50T, two months');
 await form.locator('button[type=submit]').click();await p.locator('#app .od-title h1').waitFor();
 assert.equal(await p.locator('#app .od-title h1').innerText(),'ACT-00001');
 assert.match(await p.locator('#app .od-title').innerText(),/Overdue/,'overdue from the date');
 assert.equal(await p.evaluate(()=>S.salesActivities[0].status),'pending','overdue is not saved');
 assert.equal(await flush(p),null);await shot(p,'activity');

 // Attachment, then reschedule, start and edit; each leaves a history line.
 await p.locator('[data-df-attach=sact]').setInputFiles({name:'offer.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==','base64')});
 await p.waitForFunction(()=>(S.activityAttachments||[]).length===1,null,{timeout:15000});await p.locator('[data-df-own]').waitFor();await p.waitForTimeout(400);assert.equal(await flush(p),null);
 await p.locator('.od-btns button',{hasText:'Reschedule'}).click();await p.locator('#saPanel [name=next]').fill(day(0));await p.locator('#saPanel button[type=submit]').click();
 await p.locator('.od-btns button',{hasText:'Start'}).click();
 assert.match(await p.locator('#app .od-title').innerText(),/In progress/);
 await p.locator('.od-btns button',{hasText:'Edit'}).click();await p.locator('#saForm [name=subject]').fill('Send the revised crane offer');await p.locator('#saForm button[type=submit]').click();
 // Complete with the next follow-up.
 await p.locator('.od-btns button',{hasText:'Complete'}).click();await p.locator('#saPanel [name=text]').fill('Customer accepted the price');await p.locator('#saPanel [name=next]').fill(day(4));await p.locator('#saPanel button[type=submit]').click();
 const two=await p.evaluate(()=>S.salesActivities.map(a=>({no:a.no,status:a.status,date:a.date,prevId:a.prevId||'',q:a.quotationId,h:a.history.length,out:a.outcome||''})));
 assert.equal(two.length,2);assert.deepEqual([two[0].status,two[0].out,two[0].h],['completed','Customer accepted the price',5]);
 assert.deepEqual([two[1].no,two[1].status,two[1].date,two[1].q],['ACT-00002','pending',day(4),'q1']);
 assert.equal(await flush(p),null);
 await p.locator('.od-tabs button',{hasText:'History'}).click();const hist=await p.locator('.sa-history').innerText();
 for(const x of ['Created','Rescheduled','Started','Edited: Subject','Completed: Customer accepted the price'])assert.ok(hist.includes(x),x);
 console.log('PASS create, attach, reschedule, start, edit, complete with the next follow-up, history');

 // Tiles, filters and search; the lead opens the lead.
 await p.evaluate(()=>{const add=d=>atomicRun(()=>saAdd({type:'call',customerId:'c2',priority:'low',date:today(),subject:'Call',assignedTo:'Mona',assignedUser:'seller',...d},'Created'));add({});add({subject:'Visit the site',type:'visit',date:addDays(today(),-4)});add({subject:'Prepare price list',type:'task',customerId:'',date:addDays(today(),20)});avState('sact').open='';render();});
 assert.equal(await flush(p),null);
 const tile=k=>p.locator(`[data-sa-tile=${k}]`),rows=()=>p.locator('[data-av-list=sact] tbody tr[data-av]');
 assert.deepEqual(await Promise.all(['overdue','today','week','done'].map(async k=>+(await tile(k).locator('b').innerText()))),[2,1,1,1]);
 assert.equal(await rows().count(),6);await shot(p,'list');
 await tile('overdue').click();assert.equal(await rows().count(),2);assert.match(await rows().first().innerText(),/Visit the site/);await tile('overdue').click();
 await p.locator('[data-sa-filter=person]').selectOption('Mona');assert.equal(await rows().count(),3);
 await p.locator('[data-sa-filter=type]').selectOption('visit');assert.equal(await rows().count(),1);
 await p.locator('[data-sa-filter=type]').selectOption('');await p.locator('[data-sa-filter=person]').selectOption('');
 await p.locator('.od-search input').fill('QT-1');await p.waitForTimeout(400);assert.equal(await rows().count(),2,'found by the quotation number');
 await p.locator('.od-search input').fill('');await p.waitForTimeout(400);
 await rows().filter({hasText:'New Port Project'}).click();assert.deepEqual(await p.evaluate(()=>[view,avState('crm').open]),['crm','l1']);

 // The same activities inside the customer, the quotation and the sales order; a new one starts with its links.
 await p.evaluate(()=>{go('qt','sales');avOpen('qt','q1');});await p.locator('.od-tabs button',{hasText:'Activities'}).click();assert.equal(await p.locator('[data-sa-related] tbody tr').count(),2);
 await p.evaluate(()=>{go('so','sales');soOpen('so1');});await p.locator('.od-tabs button',{hasText:'Activities'}).click();assert.equal(await p.locator('[data-sa-related] tbody tr').count(),2);
 await p.locator('[data-sa-add]').click();assert.deepEqual(await p.evaluate(()=>[view,...['customerId','soId'].map(n=>document.querySelector(`#saForm [name=${n}]`).value)]),['sact','c1','so1']);
 await p.locator('#saForm button',{hasText:'Discard'}).click();
 await p.evaluate(()=>go('parties','sales'));await p.locator('#app [data-av]',{hasText:'Salmaniya Logistics'}).first().click();await p.locator('.od-tabs button',{hasText:'Activities'}).click();assert.equal(await p.locator('[data-sa-related] tbody tr').count(),2);
 console.log('PASS tiles, filters, search, lead, and the customer, quotation and order tabs');

 // Reminders: dashboard card, calendar and the daily message.
 await p.evaluate(()=>go('sdash','sales'));assert.match(await p.locator('[data-sa-dash]').innerText(),/2 overdue · 1 today/);await shot(p,'dashboard');
 assert.equal(await p.evaluate(()=>calItems(addDays(today(),-10),addDays(today(),30)).filter(e=>e.kind==='sales').length),5);
 assert.equal(await p.evaluate(()=>{localStorage.removeItem('sumou-sales-followups:shafeeq');const seen=[],k=toast;toast=m=>seen.push(m);saRemind();saRemind();toast=k;return seen.join('|');}),'🔔 Sales follow-ups: 2 overdue, 1 today','once a day');

 // Cancel and reopen; the server refuses deletion, a changed history, another customer's quotation and a bad status.
 const id=await p.evaluate(()=>S.salesActivities.find(a=>a.subject==='Visit the site').id);
 await p.evaluate(id=>saGo(id),id);await p.locator('.od-btns button',{hasText:'Cancel activity'}).click();await p.locator('#saPanel [name=text]').fill('Site closed');await p.locator('#saPanel button[type=submit]').click();
 assert.equal(await p.evaluate(id=>S.salesActivities.find(a=>a.id===id).status,id),'cancelled');
 await p.locator('.od-btns button',{hasText:'Reopen'}).click();assert.equal(await flush(p),null);
 const data=(await (await p.request.get('/api/data')).json()),put=async fn=>{const d=JSON.parse(JSON.stringify(data.data));fn(d.salesActivities,d);const r=await p.request.fetch('/api/data',{method:'PATCH',data:{baseRev:data.rev,changes:{salesActivities:d.salesActivities},remove:[]},headers:{'X-ERP':'1'}});return [r.status(),JSON.stringify(await r.json())];};
 for(const [fn,code] of [[a=>a.pop(),'sales_activity_deleted'],[a=>{a[0].history[0].text='x';},'sales_activity_history'],[a=>{a[1].quotationId='q2';},'sales_activity'],[a=>{a[1].status='overdue';},'sales_activity'],[a=>{a[1].no='ACT-00009';},'sales_activity_number'],[a=>{a[1].date='2026-02-31';},'sales_activity']]){
  const [status,body]=await put(fn);assert.ok(status>=400&&body.includes(code),code+': '+status+' '+body.slice(0,200));}
 // An archived order does not block later changes.
 const kept={salesActivities:[{id:'a',no:'ACT-00001',type:'call',priority:'low',status:'pending',subject:'x',date:t0,customerId:'c1',soId:'gone',history:[]}],customers:[{id:'c1'}]};
 assert.deepEqual(Policy.issues({...kept,salesActivities:[{...kept.salesActivities[0],subject:'y'}]},kept),[]);
 console.log('PASS reminders, cancel and reopen, server rules');

 // Permissions, and the data is there after signing in again.
 await A.login();await p.evaluate(()=>go('sact','sales'));assert.equal(await rows().count(),6);assert.equal(await p.evaluate(()=>S.activityAttachments[0].name),'offer.png');
 const R=await session('reader');await R.login();await R.p.evaluate(id=>saGo(id),id);await R.p.locator('#app .od-title h1').waitFor();
 assert.equal(await R.p.locator('.od-btns button').count(),0);await R.p.evaluate(()=>avBack('sact'));assert.equal(await R.p.locator('[data-sa-new]').count(),0);
 const U=await session('buyer');await U.login();assert.deepEqual(await U.p.evaluate(()=>[canView('sact'),'salesActivities' in S]),[false,false]);
 const E=await session('seller',{width:390,height:844});await E.login();await E.p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await E.p.reload();await E.p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await E.p.evaluate(()=>go('sact','sales'));assert.match(await E.p.locator('#app').innerText(),/الأنشطة والمتابعات/);await shot(E.p,'phone-ar');
 const wide=()=>E.p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);assert.ok(await wide()<=1,'list on a phone');
 await E.p.locator('[data-sa-new]').click();assert.ok(await wide()<=1,'form on a phone');await shot(E.p,'phone-form-ar');
 await E.p.locator('#saForm [name=type]').selectOption('task');await E.p.locator('#saForm [name=subject]').fill('مهمة');await E.p.locator('#saForm button[type=submit]').click();
 assert.equal(await flush(E.p),null,'a sales user can add');
 console.log('PASS permissions, saved after signing in again, Arabic phone');
 assert.deepEqual(errors,[]);
 }finally{await b.close();}
})().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1);});
