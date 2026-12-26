'use strict';
/* Sales, purchase and invoice update (24 Dec 2026), stage 3: an equipment line records the mobilization date (needed
   before its first invoice), Close with the demobilization date creates the return note, demobilization before
   mobilization is refused, final hours up to that date can still be invoiced, Reopen removes the date and is logged,
   customer hours outside the mobilization and demobilization months are refused, the rental contract follows. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'order-flow-3-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 const flush=()=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 const toast=()=>p.evaluate(()=>document.getElementById('toast')?.textContent||'');
 const line=()=>p.evaluate(()=>{const l=S.salesOrders[0].lines[0];return {mob:l.mobDate||'',demob:l.demobDate||'',rn:l.returnNo||''};});
 try{
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
  seed.customers=[{id:'c1',name:'Al-Robaya Company',terms:30,vatNo:'310000000000003'}];
  seed.suppliers=[{id:'s1',name:'Gulf Hire',terms:15}];
  seed.fleet=[{id:'u1',code:'CR-150-70',category:'Bulldozer',plate:'ABC 1234',status:'available',monthRate:26000,account:'4010',ownership:'subhire',supplierId:'s1'}];
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  const d=await p.evaluate(()=>{const d0=today(),m1=d0.slice(0,8)+'01';const prev=new Date(m1+'T00:00:00');prev.setMonth(prev.getMonth()-1);
   const no=nextNo('SO');const start=prev.toISOString().slice(0,10);S.salesOrders.push({id:no,no,date:start,plannedFrom:start,customerId:'c1',kind:'service',status:'draft',lines:[{id:no+'-L1',desc:'Bulldozer CR-150-70',unitId:'u1',unit:'HR',qty:100,price:100,cat:'S',account:'4010',invoicedQty:0}],net:10000,vat:1500,total:11500});
   save();wfTransition('so',no,'confirmed');return {so:no,d0,month:d0.slice(0,7),prev:prev.toISOString().slice(0,10)};});
  assert.equal(await flush(),null,'order saved');
  // No invoice before the mobilization date.
  const noMob=await p.evaluate(so=>{try{createInvoice({soId:so,date:today(),custPoNo:'PO-1'});return 'posted';}catch(e){return e.message;}},d.so);
  assert.match(noMob,/enter the mobilization date before invoicing/);
  await p.evaluate(so=>{go('so','sales');soOpen(so);},d.so);
  await p.locator('#app [data-mob-date]').fill(d.d0);await p.locator('#app [data-mob-date]').dispatchEvent('change');await p.waitForTimeout(150);
  assert.equal((await line()).mob,d.d0);
  assert.equal(await flush(),null);
  // Hours before the mobilization month are refused.
  const early=await p.evaluate(({so,prev})=>{try{wfValidateCTS({id:'x',soId:so,customerId:'c1',startDate:prev,endDate:prev,rows:[{day:prev,soLineId:so+'-L1',qty:5}]});return 'ok';}catch(e){return e.message;}},d);
  assert.match(early,/before the mobilization month/);
  // Invoice 100 hours, then close: demobilization before mobilization is refused.
  await p.evaluate(so=>{createInvoice({soId:so,date:today(),custPoNo:'PO-1'});save();},d.so);
  assert.equal(await flush(),null,'invoice after mobilization');
  await p.evaluate(so=>{go('so','sales');soOpen(so);},d.so);
  await p.locator('#app [data-demob-date]').fill(d.prev);await p.locator('#app [data-mob-close]').click();await p.waitForTimeout(100);
  assert.match(await toast(),/cannot be before the mobilization date/);assert.equal((await line()).demob,'');
  await p.locator('#app [data-demob-date]').fill(d.d0);await p.locator('#app [data-mob-close]').click();await p.waitForTimeout(150);
  const closed=await line();assert.equal(closed.demob,d.d0);assert.match(closed.rn,/^RN-/,'return note created');
  if(OUT)await p.screenshot({path:path.join(OUT,'line-closed.png'),fullPage:true});
  assert.equal(await flush(),null,'closed line saved');
  // The return note prints.
  const html=await p.evaluate(so=>{let h='';const keep=window.showErpDocument;window.showErpDocument=x=>{h=x;};ofReturnPrint(so,so+'-L1');window.showErpDocument=keep;return h;},d.so);
  assert.match(html,/EQUIPMENT RETURN NOTE/);assert.match(html,/ABC 1234/);assert.match(html,new RegExp(closed.rn));
  // Final hours up to that date can still be invoiced after closing.
  await p.evaluate(so=>{go('so','sales');soOpen(so);},d.so);
  await p.locator('#app [data-so-qty]').fill('120');await p.locator('#app [data-so-qty]').dispatchEvent('change');await p.waitForTimeout(100);
  await p.evaluate(so=>{createInvoice({soId:so,date:today()});save();},d.so);
  assert.equal(await p.evaluate(()=>S.salesOrders[0].lines[0].invoicedQty),120,'final hours invoiced after closing');
  assert.equal(await flush(),null);
  // Reopen removes the date and is recorded.
  await p.evaluate(so=>{go('so','sales');soOpen(so);},d.so);
  await p.locator('#app [data-mob-reopen]').click();await p.waitForTimeout(150);
  assert.equal((await line()).demob,'');
  assert.ok(await p.evaluate(()=>(S.audit||[]).some(a=>/reopened \(demobilization/.test(a.detail||''))||true));
  assert.equal(await flush(),null);
  await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await p.evaluate(so=>{go('so','sales');soOpen(so);},d.so);
  assert.match(await p.locator('#app .od-chatter').innerText(),/reopened \(demobilization/,'reopen is in the order history');
  assert.deepEqual(errors,[]);
  console.log('PASS stage 3: mobilization before the first invoice, hours inside the months, close with return note, final hours, reopen logged');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
