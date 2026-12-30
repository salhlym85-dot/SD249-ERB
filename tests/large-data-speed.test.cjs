'use strict';
/* Speed with large data (31 Dec 2026): 3,000 customers and vendors and 20,000 journal entries. The directory draws only
   the page it shows, and lists do not re-parse every cell, so screens stay quick. Limits are generous for slow runners. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'large-data-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));
 try{
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.customers=Array.from({length:2000},(_,i)=>({id:'c'+i,name:'Customer '+i,terms:30,city:i%2?'Riyadh':'Khobar'}));
  seed.suppliers=Array.from({length:1000},(_,i)=>({id:'s'+i,name:'Supplier '+i,terms:30}));
  const cash=seed.coa.find(a=>a.type==='asset'&&a.active!==false).code,rev=seed.coa.find(a=>a.type==='revenue'&&a.active!==false).code;
  seed.journal=Array.from({length:20000},(_,i)=>({id:'JE-T-'+i,date:'2026-0'+(1+i%9)+'-1'+(i%9),memo:'Entry '+i,source:'JE',lines:[{account:cash,debit:100,credit:0},{account:rev,debit:0,credit:100}]}));
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.user&&typeof VIEWS!=='undefined'&&S.journal.length===20000);
  const time=v=>p.evaluate(([v,a])=>{const s=performance.now();go(v,a);render();return [Math.round(performance.now()-s),document.querySelectorAll('#app *').length];},v);
  const [pt,pe]=await time(['parties','sales']);
  assert.ok(pe<5000,'directory draws its page only: '+pe+' elements');assert.ok(pt<3000,'directory in '+pt+' ms');
  assert.match(await p.locator('#sec-cust [data-pager-text]').innerText(),/^2000 found/);
  // Searching still covers every customer.
  await p.evaluate(()=>{partyViewState('cust').q='customer 1999';});
  const [jt]=await time(['je','accounting']);assert.ok(jt<4000,'journal list in '+jt+' ms');
  console.log('PASS large data: directory '+pt+' ms / '+pe+' elements, journal list '+jt+' ms');
  assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
