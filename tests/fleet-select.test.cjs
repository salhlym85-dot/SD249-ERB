'use strict';
/* Fleet list (owner, 24 Dec 2026): tick several machines or all, then delete or deactivate them. A machine named on
   a document keeps its history and is only deactivated; one never used is deleted, from the list or its window.
   Read-only users see no tick boxes. Every change is accepted by the server. Arabic phone without sideways scroll. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'fleet-select-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 async function session(username,viewport={width:1440,height:1000}){const ctx=await b.newContext({baseURL:base,viewport}),p=await ctx.newPage();
  p.on('pageerror',e=>errors.push(username+': '+e.message));p.on('dialog',d=>d.accept());
  return {ctx,p,login:async()=>{assert.ok((await p.request.fetch('/api/login',{method:'POST',data:{username,password},headers:{'X-ERP':'1'}})).ok());await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');}};}
 const flush=p=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 const codes=p=>p.evaluate(()=>S.fleet.map(u=>u.code).sort());
 try{
  const A=await session('faisal'),p=A.p;
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30}];
  seed.fleet=['CR-1','CR-2','CR-3','CR-4'].map((code,i)=>({id:'u'+(i+1),code,category:'Mobile crane',plate:'P-'+(i+1),status:'available',ownership:'company'}));
  seed.quotations=[{id:'QT-1',no:'QT-EQ-2026/12-0001',kind:'EQ',date:'2026-12-01',customerId:'c1',status:'draft',lines:[{id:'QT-1-L1',desc:'Crane',unitId:'u1',unit:'HR',qty:260,price:100,cat:'S',account:'4000'}],net:26000,vat:3900,total:29900}];
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username:'reader',name:'Reader',role:'viewer',password},headers:{'X-ERP':'1'}})).ok());
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await p.evaluate(()=>go('fleet','rental'));
  assert.equal(await p.locator('#app [data-fleet-sel]').count(),4,'a tick box per machine');
  // Ticking a box does not open the machine.
  await p.locator('#app [data-fleet-sel][value=u2]').check();
  assert.equal(await p.evaluate(()=>avState('fleet').open),'');
  assert.match(await p.locator('#app [data-fleet-bar]').innerText(),/1 selected/);
  await p.locator('#app [data-fleet-all]').check();
  assert.match(await p.locator('#app [data-fleet-bar]').innerText(),/4 selected/);
  if(OUT)await p.screenshot({path:path.join(OUT,'fleet-selected.png')});
  await p.locator('#app [data-fleet-bar] button',{hasText:'Delete selected'}).click();await p.waitForTimeout(150);
  assert.deepEqual(await codes(p),['CR-1'],'unused machines deleted, the one on a quotation kept');
  assert.match(await p.evaluate(()=>document.getElementById('toast').textContent),/3 machine\(s\) deleted · 1 kept/);
  assert.equal(await flush(p),null,'deletion accepted by the server');
  // The used machine: no Delete in its window; deactivate from the list.
  await p.evaluate(()=>avOpen('fleet','u1'));
  assert.equal(await p.locator('#app .od-btns button, #app .record-actions button').filter({hasText:/^Delete$/}).count(),0);
  await p.evaluate(()=>{avState('fleet').open='';render();});
  await p.locator('#app [data-fleet-sel][value=u1]').check();
  await p.locator('#app [data-fleet-bar] button',{hasText:'Deactivate selected'}).click();await p.waitForTimeout(150);
  assert.equal(await p.evaluate(()=>S.fleet[0].active),false);
  assert.equal(await flush(p),null);
  // A machine never used is deleted from its own window.
  await p.evaluate(()=>{addUnit({code:'EX-9',category:'Excavator',ownership:'company'});save();});assert.equal(await flush(p),null);
  const ex=await p.evaluate(()=>S.fleet.find(u=>u.code==='EX-9').id);
  await p.evaluate(id=>avOpen('fleet',id),ex);
  await p.locator('#app .od-btns button, #app .record-actions button').filter({hasText:/^Delete$/}).first().click();await p.waitForTimeout(150);
  assert.deepEqual(await codes(p),['CR-1']);assert.equal(await p.evaluate(()=>avState('fleet').open),'','back to the list');
  assert.equal(await flush(p),null);
  // Compact list with 41 machines: chips with counts, pages of 25, search over all, owner and type filters.
  await p.evaluate(()=>{S.suppliers=[{id:'s1',name:'Gulf Hire',terms:15},{id:'s2',name:'Najd Cranes',terms:30}];
   for(let i=1;i<=40;i++)addUnit({code:'M-'+String(i).padStart(2,'0'),category:i%2?'Mobile crane':'Excavator',plate:'PL '+i,monthRate:26000,ownership:i%4?'subhire':'company',supplierId:i%4?(i%3?'s1':'s2'):''});
   S.fleet.find(u=>u.code==='M-02').active=false;save();go('fleet','rental');});
  assert.equal(await flush(p),null);
  const chips=await p.evaluate(()=>Object.fromEntries([...document.querySelectorAll('#app [data-fleet-chip]')].map(b=>[b.dataset.fleetChip,Number(b.querySelector('b').textContent)])));
  assert.equal(chips[''],41);assert.equal(chips.inactive,2,'CR-1 and M-02 are inactive');
  assert.equal(await p.locator('#app tr[data-fleet-row]').count(),25,'25 per page');
  assert.match(await p.locator('#app [data-fleet-range]').innerText(),/1–25 of 41/);
  const rowH=await p.evaluate(()=>Math.max(...[...document.querySelectorAll('#app tr[data-fleet-row]')].map(r=>r.getBoundingClientRect().height)));
  assert.ok(rowH<=48,'one short row per machine, not '+rowH+'px');
  if(OUT)await p.screenshot({path:path.join(OUT,'fleet-compact.png')});
  await p.locator('#app button[aria-label=Next]').first().click();
  assert.match(await p.locator('#app [data-fleet-range]').innerText(),/26–41 of 41/);
  await p.locator('#app [data-fleet-q]').fill('PL 37');await p.waitForTimeout(100);
  assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('#app tr[data-fleet-row]')].map(r=>r.dataset.fleetRow).map(id=>S.fleet.find(u=>u.id===id).code)),['M-37'],'search finds a machine on another page');
  assert.equal(await p.evaluate(()=>document.activeElement?.matches('[data-fleet-q]')),true,'the cursor stays in the search box');
  await p.locator('#app [data-fleet-q]').fill('');await p.waitForTimeout(100);
  await p.locator('#app [data-fleet-owner]').selectOption('s2');
  const s2=await p.evaluate(()=>S.fleet.filter(u=>ERPEquipment.owner(S,u.id)?.supplierId==='s2').length);
  assert.match(await p.locator('#app [data-fleet-range]').innerText(),new RegExp('of '+s2+'$'));
  await p.locator('#app [data-fleet-select-all]').click();await p.waitForTimeout(100);
  assert.equal(await p.evaluate(()=>fleetSelected().length),s2,'Select all takes every machine that matches the filter');
  await p.evaluate(()=>{ui.fleetSel={};ui.fleetView={st:'',owner:'',cat:'',q:'',page:0};render();});
  await p.locator('#app [data-fleet-chip=inactive]').click();
  assert.equal(await p.locator('#app tr[data-fleet-row]').count(),2);
  await p.evaluate(()=>{ui.fleetView={st:'',owner:'',cat:'',q:'',page:0};render();});
  // Read-only user.
  const R=await session('reader');await R.login();await R.p.evaluate(()=>go('fleet','rental'));
  assert.equal(await R.p.locator('#app [data-fleet-sel]').count(),0,'no tick boxes for a read-only user');
  await R.ctx.close();
  // Arabic phone.
  const M=await session('faisal',{width:390,height:800});await M.login();
  await M.p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await M.p.reload();await M.p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await M.p.evaluate(()=>{addUnit({code:'EX-10',category:'Excavator',ownership:'company'});go('fleet','rental');});
  // The table head is hidden on a phone, so Select all is also a button in the bar.
  await M.p.locator('#app [data-fleet-select-all]').click();await M.p.waitForTimeout(100);
  assert.match(await M.p.locator('#app [data-fleet-bar]').innerText(),/حذف المحدد/);
  if(OUT)await M.p.screenshot({path:path.join(OUT,'fleet-phone-ar.png')});
  assert.ok(await M.p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no sideways scroll');
  assert.deepEqual(errors,[]);
  console.log('PASS fleet: tick several or all, delete unused, keep and deactivate used, delete from the window, reader, Arabic phone');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
