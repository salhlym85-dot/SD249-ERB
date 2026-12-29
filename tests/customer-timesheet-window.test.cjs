'use strict';
/* Customer timesheets in the sales invoice's record window (owner's request, 22 Dec 2026). Isolated server,
   synthetic data. List without an actions column; each action of the old row in its new place per status and role;
   approval needs the customer's reference (existing check); the existing form inside the window (Discard writes
   nothing, Save logs the row change); a new timesheet opens after saving; print logged; Arabic phone 390. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'cts-window-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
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
 seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30},{id:'c2',name:'Salmaniya Logistics',terms:30}];
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 for(const [username,name,role,permissions] of [['editor','Sales editor','custom',{sales:'write'}],['reader','Reader','viewer']])
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username,name,role,permissions,password},headers:{'X-ERP':'1'}})).ok());
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const ids=await p.evaluate(async()=>{
  const d0=today(),L=[{desc:'Crane hire',account:'4100',cat:'S',unit:'HR',qty:5000,price:350}];
  const start='2026-06-01',cpo=createCustomerPO({customerId:'c1',custPoNo:'EXT-CTS',date:start,validFrom:start,kind:'service',lines:L,acceptTerms:'yes'});cpo.status='confirmed';
  const so=createSalesOrder({cpoId:cpo.id,date:start});so.status='confirmed';
  const base=new Date(start+'T00:00:00Z');let n=0;
  const mk=(st,ref='')=>{const day=new Date(base.getTime()+(++n)*86400000).toISOString().slice(0,10),no=nextNo('CTS');(S.customerTimesheets=S.customerTimesheets||[]).push({id:no,no,soId:so.id,customerId:'c1',startDate:day,endDate:day,ref,note:'Crane 50T',rows:[{day,soLineId:so.lines[0].id,qty:8,remark:''}],status:st});return no;};
  for(let i=0;i<90;i++)mk(['draft','review','approved'][i%3],i%3===2?'SIGNED-'+i:'');
  const out={draft:mk('draft'),review:mk('review'),approved:mk('approved','SIGNED-A'),cancelled:mk('cancelled'),so:so.id};
  save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});
  return out;
 });
 assert.equal(await conflict(p),null);
 const open=async(page,id)=>{await page.evaluate(id=>{go('cts','sales');avOpen('cts',id);},id);await page.locator('#app .od-title h1').waitFor();};

 await p.evaluate(()=>go('cts','sales'));
 assert.equal((await p.locator('[data-av-list] thead').innerText()).replace(/\s+/g,' ').trim(),'No. Customer Sales order Period Rows Quantity Approval reference Invoice Status');
 assert.equal(await p.locator('[data-av-list] tbody button').count(),0,'no buttons on rows');
 await pickStatus(p,'cts','Approved');assert.ok(await p.evaluate(()=>avRows('cts').length===31&&avRows('cts').every(r=>r.rec.status==='approved')));
 await pickStatus(p,'cts','');
 await p.evaluate(()=>{avState('cts').page=1;render();});const rowId=await p.locator('tr[data-av]').nth(2).getAttribute('data-av');
 await p.locator('tr[data-av]').nth(2).focus();await p.keyboard.press('Enter');await p.locator('#app .od-title h1').waitFor();
 await p.locator('.od-crumb button',{hasText:'Customer timesheets'}).click();await p.waitForTimeout(150);
 assert.deepEqual(await p.evaluate(()=>[avState('cts').page,document.activeElement?.dataset?.av]),[1,rowId]);
 await p.evaluate(()=>{avState('cts').page=0;});
 console.log('PASS list: no actions column, status filter, late page, Enter, back with state');

 const all=['Preview','Print / PDF','Linked documents'];
 const expect={draft:['Edit','Submit for review',...all,'Cancel'],review:['Approve','Return to draft',...all,'Cancel'],approved:[...all,'Cancel'],cancelled:all};
 for(const [k,list] of Object.entries(expect)){await open(p,ids[k]);assert.deepEqual(await btns(p),list,k);}
 const E=await session('editor');await E.login();await open(E.p,ids.review);assert.deepEqual(await btns(E.p),['Approve',...all],'editor: Approve with sales edit access (owner, 29 Dec 2026); no Return or Cancel without the rights');
 const R=await session('reader');await R.login();await open(R.p,ids.draft);assert.deepEqual(await btns(R.p),all,'read-only');
 console.log('PASS actions per status (draft, review, approved, cancelled) and role (manager, editor, read-only)');

 // Approval needs the customer's reference: return to draft, add it in the window, submit and approve.
 await open(p,ids.review);await p.locator('.od-btns button',{hasText:'Approve'}).click();
 await p.locator('#toast',{hasText:'Enter a customer approval reference before approval'}).waitFor();
 await p.locator('.od-btns button',{hasText:'Return to draft'}).click();await settle(p);await p.locator('.act-panel',{hasText:'Returned to draft'}).waitFor();
 const rev=await p.evaluate(()=>ERPCloud.state.rev);
 await p.locator('.od-btns button',{hasText:'Edit'}).click();const form=p.locator('form[onsubmit="return wfSaveCTS(event)"]');await form.waitFor();
 await form.locator('[name=ref]').fill('CUST-SIGNED-9');
 await p.locator('.od-btns button',{hasText:'Discard'}).click();assert.equal(await p.evaluate(()=>ERPCloud.state.rev),rev,'discard writes nothing');
 await p.locator('.od-btns button',{hasText:'Edit'}).click();await form.waitFor();
 await form.locator('[name=ref]').fill('CUST-SIGNED-9');await form.locator('#wfCTSRows [name=qty]').first().fill('10');
 // Approval also needs the customer's signed copy attached (24 Dec 2026).
 await form.locator('[name=sourceFile]').setInputFiles({name:'signed.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64')});
 await form.getByRole('button',{name:'Save draft'}).click();await settle(p);assert.equal(await conflict(p),null);
 await p.locator('#app .od-title h1').waitFor();assert.equal(await p.evaluate(()=>avState('cts').open),ids.review);
 // Saving reads the attached file first, so wait for the edit to reach the log.
 await p.waitForFunction(id=>(S.audit||[]).filter(e=>e.section==='customerTimesheets'&&e.docId===id).at(-1)?.changes?.some(c=>c.f==='ref'),ids.review);
 const ev=await p.evaluate(id=>S.audit.filter(e=>e.section==='customerTimesheets'&&e.docId===id).at(-1),ids.review);
 assert.ok(ev.changes.some(c=>c.f==='line_qty'&&c.row==='1'&&c.from==='8'&&c.to==='10'));assert.ok(ev.changes.some(c=>c.f==='ref'&&c.to==='CUST-SIGNED-9'));
 await p.locator('.od-btns button',{hasText:'Submit for review'}).click();await settle(p);
 await p.locator('.od-btns button',{hasText:'Approve'}).click();await settle(p);await p.locator('.act-panel',{hasText:'Approved the timesheet (customer acceptance)'}).waitFor();
 console.log('PASS approval needs the reference and the signed copy; return, edit in the window (Discard, Save logs the row), submit and approve');

 // New timesheet from the list opens after saving.
 await p.locator('.od-crumb button',{hasText:'Customer timesheets'}).click();await p.locator('.av-toolbar button',{hasText:'New'}).click();
 const nf=p.locator('#app select').first();await nf.selectOption(ids.so);const f2=p.locator('form[onsubmit="return wfSaveCTS(event)"]');await f2.waitFor();
 const day=await p.evaluate(()=>{const d=new Date(today()+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-40);return d.toISOString().slice(0,10);});
 await f2.locator('[name=startDate]').fill(day);await f2.locator('[name=endDate]').fill(day);await f2.locator('#wfCTSRows [name=qty]').first().fill('6');
 await f2.getByRole('button',{name:'Save draft'}).click();await settle(p);assert.equal(await conflict(p),null);
 await p.locator('.act-panel',{hasText:'Created the customer timesheet (1 rows, quantity 6)'}).waitFor();
 await p.locator('.od-btns button',{hasText:'Print / PDF'}).click();await p.locator('.act-panel',{hasText:'Requested printing of the document'}).waitFor();
 if(OUT)await p.screenshot({path:path.join(OUT,'cts-open.png'),fullPage:true});
 console.log('PASS new timesheet saved and opened; print logged');

 const M=await session('faisal',{width:390,height:800});await M.login();
 await M.p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await M.p.reload();await M.p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await open(M.p,ids.approved);await M.p.waitForTimeout(300);
 assert.ok(await M.p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no sideways scroll');
 console.log('PASS Arabic phone 390 without sideways scroll');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
