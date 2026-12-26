'use strict';
/* Supplier timesheets in the invoice record window, with the server activity log (owner's request, 22 Dec 2026).
   Isolated server and synthetic data. Covers: 1000 records with filters, totals over all filtered results, opening a
   record from a late page, previous/next, back with search, filters, page and focus kept, CSV with the same rows and
   order; edit, discard and save with the day change in the log; overtime without regular hours; approve, sign, the
   signed lock on the server, signature cancellation with a reason; signing that cannot produce the signed copy; a PO
   of another supplier; two users editing; a read-only user; the unsaved-changes guard; mobile 360/390 Arabic and English. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'timesheet-window-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const errors=[];
 async function session(username,viewport={width:1440,height:1000}){
  const ctx=await b.newContext({baseURL:base,viewport}),p=await ctx.newPage();
  p.on('pageerror',e=>errors.push(username+': '+e.message));p.on('dialog',d=>d.accept());
  return {ctx,p,login:async()=>{const r=await p.request.fetch('/api/login',{method:'POST',data:{username,password},headers:{'X-ERP':'1'}});assert.ok(r.ok(),'login '+username);await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');}};
 }
 const settle=p=>p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
 const conflict=p=>p.evaluate(()=>ERPCloud.state.conflict?.error||null);
 try{
 const A=await session('faisal');
 await A.p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.suppliers=[{id:'s1',name:'Sudhir Rental',terms:30,vatNo:'310000000000003'},{id:'s2',name:'Atlas Equipment',terms:30,vatNo:'310000000000013'}];
 const nov=30,dayOf=i=>`2026-11-${String(i+1).padStart(2,'0')}`;
 const row=(plate,reg)=>({name:'Excavator',sub:plate,driverName:'Driver',iqama:'2100000001',releaseDate:'',days:Array.from({length:nov},(_,i)=>reg),overtime:Array.from({length:nov},(_,i)=>i===23?6:null),dayStates:Array(nov).fill('work')});
 seed.supplierTimesheets=Array.from({length:1000},(_,n)=>({id:'t'+(n+1),no:'STSM-EQ-2026-11-'+String(n+1).padStart(4,'0'),type:'eq',supplierId:n%2?'s2':'s1',month:n%4<2?'2026-11':'2026-10',startDate:n%4<2?'2026-11-01':'2026-10-01',endDate:n%4<2?'2026-11-30':'2026-10-30',status:'draft',holidayDates:[],overtimeEnabled:true,preparedBy:'Site',rows:[row(n===0?'ABC 1247':'KLM '+(1000+n),n%3?8:10)]}));
 seed.purchaseOrders=[{id:'po2',no:'PO-2026/11-0002',supplierId:'s2',date:'2026-11-01',status:'approved',lines:[{id:'pl2',desc:'Excavator hire',unit:'HR',qty:300,price:100,cat:'S'}],net:30000,vat:4500,total:34500}];
 // The company's own signature image (synthetic 1x1 PNG); the system ships none.
 seed.companyApprovalArtwork={signature:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a7sAAAAASUVORK5CYII=',stamp:null};
 assert.equal((await A.p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 for(const [username,name,role] of [['shafeeq','Shafeeq','admin'],['reader','Reader','viewer']])assert.ok((await A.p.request.fetch('/api/users',{method:'POST',data:{username,name,role,password},headers:{'X-ERP':'1'}})).ok());
 await A.p.goto('/');await A.p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const p=A.p;

 // 1. 1000 records: filters, totals over all filtered results, late page, previous/next, back, CSV.
 await p.evaluate(()=>go('sts','timesheet'));
 assert.equal(await p.locator('[data-av-list] thead').innerText().then(t=>t.replace(/\s+/g,' ').trim()),'Document no. Supplier Month Period Type Rows Regular Overtime Total Status');
 assert.equal(await p.locator('[data-av-list] tbody button').count(),0,'no buttons on rows');
 await p.locator('select.av-filter').nth(1).selectOption('s2');
 const expected=seed.supplierTimesheets.filter(t=>t.supplierId==='s2'),hours=t=>t.rows[0].days.reduce((n,x)=>n+(x||0),0)+6;
 assert.match((await p.locator('.ts-sum').innerText()).replace(/\s+/g,' '),new RegExp(`^${expected.length} Timesheets 3,?000\\.00 Overtime hours`));
 assert.match((await p.locator('.ts-sum').innerText()).replace(/\s+/g,' '),new RegExp(String(expected.reduce((n,t)=>n+hours(t),0).toFixed(2)).replace(/\B(?=(\d{3})+(?!\d))/g,',?')));
 for(let i=0;i<4;i++)await p.locator('.od-head .od-pager button').last().click();
 assert.match(await p.locator('.od-head .od-pager').innerText(),/321-400 \/ 500/);
 const late=await p.locator('[data-av-list] tbody tr').nth(2).getAttribute('data-av');
 await p.locator(`tr[data-av="${late}"]`).click();
 assert.match(await p.locator('.od-crumb .od-pager').innerText(),/323 \/ 500/,'position within the filtered results');
 await p.locator('.od-crumb .od-pager button').last().click();
 const next=await p.evaluate(()=>avState('sts').open);assert.notEqual(next,late);
 assert.equal(await p.evaluate(id=>S.supplierTimesheets.find(t=>t.id===id).supplierId,next),'s2','next stays within the filter');
 await p.locator('.od-crumb button.ghost').first().click();
 assert.match(await p.locator('.od-head .od-pager').innerText(),/321-400 \/ 500/,'page kept');
 assert.equal(await p.locator('select.av-filter').nth(1).inputValue(),'s2','filter kept');
 await p.waitForFunction(id=>document.activeElement?.dataset?.av===id,next,{timeout:3000}).catch(()=>{});
 assert.equal(await p.evaluate(()=>document.activeElement?.dataset?.av),next,'focus on the last record');
 const [dl]=await Promise.all([p.waitForEvent('download'),p.getByRole('button',{name:'Export CSV (Excel)'}).click()]);
 const lines=fs.readFileSync(await dl.path(),'utf8').replace(/^\uFEFF/,'').trim().split('\r\n');
 assert.equal(lines.length,501,'CSV holds all filtered rows');
 assert.equal(lines[1].split(',')[0],'"'+expected.slice().reverse()[0].no+'"','CSV order matches the list');
 console.log('PASS 1000 records: filters, totals, late page, previous/next, back with state, CSV');

 // 2. Edit, discard (nothing written), save: the day change and new total in the log.
 const open=async id=>{await p.evaluate(id=>{go('sts','timesheet');avOpen('sts',id);},id);await p.locator('#app .od-title h1').waitFor();};
 await open('t1');
 const before=await p.evaluate(()=>[JSON.stringify(S.supplierTimesheets.find(t=>t.id==='t1')),ERPCloud.state.rev]);
 await p.locator('.od-btns button',{hasText:'Edit'}).click();
 await p.locator('#tsxForm [aria-label="Regular hours 2026-11-24"]').fill('3');
 await p.locator('#tsxForm button',{hasText:'Discard'}).click();
 assert.deepEqual(await p.evaluate(()=>[JSON.stringify(S.supplierTimesheets.find(t=>t.id==='t1')),ERPCloud.state.rev]),before,'discard writes nothing');
 await p.locator('.od-btns button',{hasText:'Edit'}).click();
 await p.locator('#tsxForm [aria-label="Overtime hours 2026-11-24"]').fill('8');
 if(OUT)await p.screenshot({path:path.join(OUT,'ts-edit.png'),fullPage:true});
 await p.locator('#tsxForm button[value=draft]').click();await settle(p);
 assert.equal(await conflict(p),null);
 const ev=await p.evaluate(()=>S.audit.filter(e=>e.section==='supplierTimesheets'&&e.docId==='t1').at(-1));
 assert.deepEqual([ev.by,ev.byName,ev.facts.totalFrom,ev.facts.totalTo],['faisal','Faisal',306,308]);
 assert.ok(ev.changes.some(c=>c.f==='overtime'&&c.day==='2026-11-24'&&c.from===6&&c.to===8&&c.row==='ABC 1247'));
 assert.match(ev.id,/^[0-9a-f-]{36}$/);assert.ok(ev.rev>1&&ev.op);
 await p.locator('.act-panel',{hasText:'Overtime for ABC 1247 on 2026-11-24: 6 h → 8 h; total 306 h → 308 h'}).waitFor();
 assert.match(await p.locator('.act-panel').innerText(),/Faisal @faisal \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/);
 // Overtime on a day without regular hours.
 await p.locator('.od-btns button',{hasText:'Edit'}).click();
 await p.locator('#tsxForm [aria-label="Day status 2026-11-25"]').selectOption('off');
 await p.locator('#tsxForm .tsx-day[data-date="2026-11-25"] .tsx-ot-toggle').check();
 await p.locator('#tsxForm [aria-label="Overtime hours 2026-11-25"]').fill('4.5');
 await p.locator('#tsxForm button[value=draft]').click();await settle(p);assert.equal(await conflict(p),null);
 assert.deepEqual(await p.evaluate(()=>{const t=S.supplierTimesheets.find(t=>t.id==='t1');return [t.rows[0].days[24],t.rows[0].overtime[24]];}),[null,4.5]);
 console.log('PASS edit: discard writes nothing; save logs the day change and totals; overtime without regular hours');

 // 3. Approve, sign (signed copy reference), locked on the server, signature cancellation with a reason.
 await p.locator('.od-btns button',{hasText:'Approve'}).click();await settle(p);
 assert.match(await p.locator('.od-steps .cur').innerText(),/Approved/);
 await p.locator('.od-btns button',{hasText:/^Sign$/}).click();await p.locator('.od-steps .cur',{hasText:'Signed'}).waitFor();await settle(p);
 assert.match(await p.evaluate(()=>S.supplierTimesheets.find(t=>t.id==='t1').signed.digest),/^[a-f0-9]{64}$/);
 assert.equal(await p.locator('.od-btns button',{hasText:/^Edit$/}).count(),0,'signed is locked in the window');
 await p.evaluate(()=>{S.supplierTimesheets.find(t=>t.id==='t1').rows[0].days[0]=1;save();});await settle(p);
 assert.match(await conflict(p),/signed timesheet is locked/);
 await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');await open('t1');
 await p.locator('.od-btns button',{hasText:'Cancel signature'}).click();
 await p.locator('#tsCancelSig button',{hasText:'Cancel signature'}).click();
 assert.equal(await p.evaluate(()=>!!S.supplierTimesheets.find(t=>t.id==='t1').signed),true,'reason required');
 await p.locator('#tsCancelSig textarea').fill('Overtime on 24 Nov must be re-checked');
 await p.locator('#tsCancelSig button',{hasText:'Cancel signature'}).click();await settle(p);assert.equal(await conflict(p),null);
 assert.match(await p.locator('.od-steps .cur').innerText(),/Approved/);
 await p.locator('.act-panel',{hasText:'Cancelled the signature: Overtime on 24 Nov must be re-checked'}).waitFor();
 await p.locator('.act-panel',{hasText:'Signed the timesheet'}).waitFor();
 console.log('PASS approve, sign with saved reference, server lock, signature cancellation with reason');

 // 4. The signed copy cannot be produced: nothing is signed.
 await p.evaluate(()=>{S.companyApprovalArtwork={signature:null,stamp:null,signatureMm:40,stampMm:40};save();});await settle(p);
 await p.locator('.od-btns button',{hasText:/^Sign$/}).click();
 await p.locator('#toast',{hasText:'nothing was signed'}).waitFor();
 assert.equal(await p.evaluate(()=>!!S.supplierTimesheets.find(t=>t.id==='t1').signed),false);
 await p.evaluate(()=>{delete S.companyApprovalArtwork;save();});await settle(p);
 console.log('PASS signing refused when the signed copy cannot be produced');

 // 5. A PO of another supplier is not offered and is refused.
 await p.locator('.od-btns button',{hasText:'Link PO'}).click();
 assert.equal(await p.locator('#app option',{hasText:'PO-2026/11-0002'}).count(),0,'only eligible POs');
 const refused=await p.evaluate(()=>{const f=document.createElement('form');f.innerHTML='<input name="id" value="t1"><input name="poId" value="po2">';let msg='';const keep=toast;toast=(m)=>{msg=m};try{wfSaveSTSPo({preventDefault(){},target:f});}finally{toast=keep;}return msg;});
 assert.match(refused,/Invalid timesheet or purchase order/);
 console.log('PASS PO of another supplier refused');

 // 6. Two users: the later save of an old copy is refused.
 const B=await session('shafeeq');await B.login();
 await B.p.evaluate(()=>{go('sts','timesheet');avOpen('sts','t3');});
 await open('t3');await p.locator('.od-btns button',{hasText:'Approve'}).click();await settle(p);
 await B.p.locator('.od-btns button',{hasText:'Approve'}).click();await settle(B.p);
 assert.match(await conflict(B.p),/Newer data/);
 console.log('PASS two users: the stale save is refused');

 // 7. Read-only user: list and record, no changing actions, the log is visible.
 const R=await session('reader');await R.login();
 await R.p.evaluate(()=>{go('sts','timesheet');avOpen('sts','t1');});await R.p.locator('#app .od-title h1').waitFor();
 const actions=await R.p.locator('.od-btns').innerText();
 for(const a of ['Edit','Approve','Delete','Link PO'])assert.doesNotMatch(actions,new RegExp('\\b'+a+'\\b'),a);
 await R.p.locator('.act-panel',{hasText:'Signed the timesheet'}).waitFor();
 console.log('PASS read-only user');

 // 8. Unsaved changes: leaving asks Save, Discard or Stay.
 await open('t5');await p.locator('.od-btns button',{hasText:'Edit'}).click();
 await p.locator('#tsxForm [aria-label="Regular hours 2026-11-03"]').fill('9');
 await p.locator('.od-crumb button.ghost').first().click();
 await p.locator('#avGuard button',{hasText:'Stay'}).click();assert.equal(await p.locator('#tsxForm').count(),1,'stay keeps the form');
 await p.locator('.od-crumb button.ghost').first().click();await p.locator('#avGuard button',{hasText:'Discard'}).click();
 await p.locator('[data-av-list]').waitFor();
 assert.equal(await p.evaluate(()=>S.supplierTimesheets.find(t=>t.id==='t5').rows[0].days[2]),8,'discarded');
 console.log('PASS unsaved-changes guard');

 // 9. Print request logged (the browser cannot prove the paper print).
 await open('t1');
 const [pop]=await Promise.all([A.ctx.waitForEvent('page'),p.locator('.od-btns button',{hasText:'Print / PDF'}).click()]);await pop.close();
 await p.locator('.act-panel',{hasText:'Requested printing'}).waitFor();
 console.log('PASS print request logged');

 // 10. Mobile 360 and 390, Arabic and English: no page scroll sideways, More menu, log tab with the count.
 for(const [lang,width] of [['en',390],['ar',390],['ar',360],['en',360]]){
  const M=await session('faisal',{width,height:800});await M.login();
  await M.p.evaluate(l=>localStorage.setItem('sumou-erp-language',l),lang);await M.p.reload();await M.p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await M.p.evaluate(()=>{go('sts','timesheet');avOpen('sts','t1');});await M.p.locator('#app .od-title h1').waitFor();await M.p.waitForTimeout(400);
  assert.ok(await M.p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),`no sideways scroll ${lang} ${width}`);
  assert.ok(await M.p.locator('.av-more').isVisible());assert.ok(await M.p.locator('.av-mtabs').isVisible());
  if(OUT)await M.p.screenshot({path:path.join(OUT,`ts-mobile-${lang}-${width}.png`),fullPage:true});
  await M.p.locator('.av-mtabs button').nth(1).click();assert.ok(await M.p.locator('.act-panel').isVisible());
  assert.match(await M.p.locator('[data-act-count]').innerText(),/^\d+$/);
  if(OUT)await M.p.screenshot({path:path.join(OUT,`ts-mobile-log-${lang}-${width}.png`),fullPage:true});
  await M.ctx.close();
 }
 if(OUT){await p.evaluate(()=>{go('sts','timesheet');});await p.screenshot({path:path.join(OUT,'ts-list.png'),fullPage:false});await open('t1');await p.screenshot({path:path.join(OUT,'ts-open.png'),fullPage:true});}
 console.log('PASS mobile 360/390 Arabic and English');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
