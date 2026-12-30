'use strict';
// Optional synthetic, isolated end-to-end benchmark (never run against production).
// CHROME_PATH=/path/to/chromium node tests/benchmark-large-company.cjs 10000
// PERF_BACKEND=worker PERF_API_DELAY_MS=75 CHROME_PATH=... node tests/benchmark-large-company.cjs 10000
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const N=Number(process.argv[2]||1000);
assert.ok(Number.isSafeInteger(N)&&N>0&&N<=15000,'bounded benchmark within free company snapshot capacity');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-perf-synth-'));
process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
process.env.ERP_SETUP_TOKEN='synthetic-only-setup-token-for-perf-local-test-0000000000';
const {server}=require(process.env.PERF_BACKEND==='worker'?'./free-http-harness.cjs':'../server/server'),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
const date='2026-12-01',due='2027-01-01',pw='Synthetic-perf-only-2026';
seed.company={...seed.company,nameEn:'Synthetic performance company',nameAr:'شركة اختبار الأداء',vatNo:'300000000000003',crn:'1010000000',street:'Example road',city:'Riyadh',postal:'12345'};
seed.customers=Array.from({length:Math.min(2000,N)},(_,i)=>({id:'c'+i,name:'Synthetic customer '+i,nameAr:'عميل '+i,terms:30,city:'Riyadh'}));
seed.invoices=Array.from({length:N},(_,i)=>({id:'i'+i,no:`INV-SYN-${String(i).padStart(5,'0')}`,irn:`INV-SYN-${String(i).padStart(5,'0')}`,customerId:'c'+i%seed.customers.length,date,issueDate:date,issueTime:'12:00:00',due,total:115,net:100,vat:15,ret:0,paidTrade:0,paidRet:0,jeId:'i'+i,subtype:'standard',buyer:{name:seed.customers[i%seed.customers.length].name},lines:[{desc:'Synthetic rental line',qty:1,price:100,net:100,vat:15,cat:'S',unit:'EA',account:'4100'}],payments:[]}));
seed.journal=Array.from({length:N},(_,i)=>({id:'i'+i,date,memo:'Synthetic invoice '+i,source:'INV',lines:[{account:'1200',debit:115,credit:0,partner:'c'+i%seed.customers.length},{account:'4100',debit:0,credit:100},{account:'2100',debit:0,credit:15}]}));
const H={'X-ERP':'1','Content-Type':'application/json'};
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port,b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const err=[],snap={backend:process.env.PERF_BACKEND||'node',apiDelayMs:Number(process.env.PERF_API_DELAY_MS)||0,N,rawBytes:Buffer.byteLength(JSON.stringify(seed))};
 const ms=()=>performance.now(),round=n=>Math.round(n);
 try{
  const setup=await fetch(base+'/api/setup',{method:'POST',headers:H,body:JSON.stringify({username:'benchmark',name:'Synthetic benchmark admin',password:pw,setupToken:process.env.ERP_SETUP_TOKEN})});assert.equal(setup.status,200);
  const cookie=setup.headers.get('set-cookie').split(';')[0];
  const api={put:(route,opts)=>fetch(base+route,{method:'PUT',headers:{...opts.headers,Cookie:cookie},body:JSON.stringify(opts.data)}).then(r=>({ok:()=>r.ok,text:()=>r.text()})),get:(route,opts)=>fetch(base+route,{headers:{...opts.headers,Cookie:cookie}})};
  let t=ms();let r=await api.put('/api/data',{headers:H,data:{baseRev:0,data:seed}});assert.ok(r.ok(),await r.text());snap.seedPut=round(ms()-t);
  t=ms();let get=await api.get('/api/data',{headers:H});const data=await get.json();snap.getAndDecode=round(ms()-t);assert.equal(data.data.invoices.length,N);assert.equal(data.data.journal.length,N);
  const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:900}})).newPage();p.on('pageerror',e=>err.push(e.message));p.on('dialog',d=>d.accept());
  const calls=[];p.on('request',r=>{const path=new URL(r.url()).pathname;if(/^\/api\/(bootstrap|me|status|data)$/.test(path)&&r.method()==='GET')calls.push(path);});
  if(snap.apiDelayMs)await p.route('**/api/**',async route=>{await new Promise(r=>setTimeout(r,snap.apiDelayMs));await route.continue();});
  t=ms();await p.goto('/');await p.locator('#submit').waitFor({state:'visible'});await p.waitForFunction(()=>!document.getElementById('submit').disabled);snap.loginPage=round(ms()-t);
  await p.locator('[name=username]').fill('benchmark');await p.locator('[name=password]').fill(pw);calls.length=0;t=ms();await p.locator('#submit').click();await p.waitForFunction(n=>window.ERPCloud?.state?.user&&window.ERPCloud?.state?.lastLocal&&typeof S!=='undefined'&&S.invoices.length===n,N,{timeout:90000});snap.loginToReady=round(ms()-t);snap.startupReads=calls.slice();
  snap.navigation=await p.evaluate(()=>performance.getEntriesByType('navigation').map(n=>({ttfb:Math.round(n.responseStart),dom:Math.round(n.domContentLoadedEventEnd),load:Math.round(n.loadEventEnd),bytes:n.transferSize})));
  const timings=await p.evaluate(async n=>{
    const next=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    let out={};const check=async(key,v,w)=>{const t=performance.now();go(v,w);await next();out[key]=Math.round(performance.now()-t);return document.querySelectorAll('#app *').length;};
    out.invNodes=await check('invoices','inv','accounting');out.invRows=document.querySelectorAll('[data-av-list=inv] tr[data-av]').length;out.invPager=document.querySelector('#app .od-pager')?.textContent;
    const t=performance.now();const q=document.querySelector('[data-ls-key=inv][data-ls-q]');q.value='INV-SYN-'+String(0).padStart(5,'0');q.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,180));await next();out.invoiceSearch=Math.round(performance.now()-t);out.searchRows=document.querySelectorAll('[data-av-list=inv] tr[data-av]').length;
    // open and immediately render the actual business invoice preview.
    const ts=performance.now();avOpen('inv','i0');await next();out.invoiceOpen=Math.round(performance.now()-ts);out.preview=!!document.querySelector('iframe.av-doc');
    const tp=performance.now();const html=taxInvHtml(S.invoices[0]);out.printHtml=Math.round(performance.now()-tp);out.printChars=html.length;out.printTotal=html.includes('115.00');
    avState('inv').open='';lsState('inv').f.q='';
    out.journalNodes=await check('journals','je','accounting');out.journalRows=document.querySelectorAll('[data-av-list=je] tr[data-av]').length;
    out.customerNodes=await check('customers','parties','sales');
    out.dashNodes=await check('dashboard','dash','accounting');
    // Directly time the shared invoice math over the whole actual seed; no mutation.
    const a=performance.now();let sum=0;for(const i of S.invoices)sum+=invCalc(i).out;out.invCalcAll=Math.round(performance.now()-a);out.expectedDue=sum;
    return out;
  },N);Object.assign(snap,timings);
  assert.equal(snap.invRows,Math.min(N,80));assert.equal(snap.searchRows,1);assert.equal(snap.expectedDue,N*115);assert.equal(snap.printTotal,true);
  t=ms();await p.evaluate(()=>{S.customers[0].city='Synthetic changed city';save();});await p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending&&!ERPCloud.state.conflict,{timeout:90000});snap.singleCustomerSave=round(ms()-t);
  const last=await (await api.get('/api/data',{headers:H})).json();assert.equal(last.data.customers[0].city,'Synthetic changed city');assert.equal(last.data.invoices.length,N);assert.equal(last.data.journal.length,N);
  // Arabic route changes and fresh payment/credit status are tested by the regular suite.
  assert.deepEqual(err,[]);console.log(JSON.stringify(snap));
 }finally{await b.close();server.close();fs.rmSync(process.env.DATA_DIR,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
