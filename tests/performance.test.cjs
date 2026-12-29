'use strict';
/* Speed features: language changes in place (no reload) and screens read the same as a fresh load in that language;
   app files carry a release token and may be kept by the browser while the page is never cached; large answers are
   compressed; saves send row patches for large lists, the server rebuilds them exactly, and falls back to whole lists
   when its copy differs from the browser's. Synthetic data. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'performance-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 try{
  const pw='UI-test-Sumou-2026',errors=[];
  const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:900}});const p=await ctx.newPage();
  p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'admin',name:'Finance Admin',password:pw},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
  seed.customers=Array.from({length:80},(_,i)=>({id:'c'+i,name:'Customer '+i,terms:30,city:'Riyadh'}));
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);

  // Caching: the page is not cached; its files carry the token and may be kept; others stay uncached.
  const page=await p.request.fetch('/');const html=await page.text();
  assert.equal(page.headers()['cache-control'],'no-store');
  const script=/src="(js\/app\/01-helpers-sha256\.js\?v=[0-9a-f]{16})"/.exec(html);assert.ok(script,'versioned script address');
  assert.match((await p.request.fetch('/'+script[1])).headers()['cache-control'],/immutable/);
  assert.equal((await p.request.fetch('/js/app/01-helpers-sha256.js')).headers()['cache-control'],'no-store');
  assert.equal((await p.request.fetch('/js/app/01-helpers-sha256.js?v=old')).headers()['cache-control'],'no-store');
  const css=await (await p.request.fetch('/'+/href="(css\/app\.css\?v=[0-9a-f]{16})"/.exec(html)[1])).text();
  assert.ok(!/url\((?!['"]?(?:data:|https?:))[^)?]+\)/.test(css),'style sheet references carry the token');
  const raw=await fetch(base+'/api/data',{headers:{'X-ERP':'1','Accept-Encoding':'gzip',Cookie:(await ctx.cookies()).map(c=>c.name+'='+c.value).join('; ')}});
  assert.equal(raw.headers.get('content-encoding'),'gzip');

  // Language: switching redraws in place, without loading the page again.
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await p.evaluate(()=>{window.__sameDocument=true;localStorage.setItem('sumou-erp-language','en');});
  // Compared without the request counter (filled later) and the Back button (depends on the pages visited).
  const views=['inv','je','parties','set','coa','vatr'];
  const text=()=>p.evaluate(()=>['.workspace-chrome','#rail','#app'].map(s=>document.querySelector(s)?.innerText||'').join('\n').split('\n').map(x=>x.trim()).filter(x=>x&&!x.startsWith('📋')&&!/^(→ رجوع|← Back)$/.test(x)).join('\n'));
  const switched={};
  for(const v of views){await p.evaluate(v=>go(v),v);await p.click('#erpLanguage');await p.waitForFunction(()=>document.documentElement.lang==='ar'&&document.documentElement.dir==='rtl');
   await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>setTimeout(r,30))));switched[v]=await text();
   await p.click('#erpLanguage');await p.waitForFunction(()=>document.documentElement.lang==='en');}
  assert.equal(await p.evaluate(()=>window.__sameDocument),true,'no page reload');
  assert.equal(await p.evaluate(()=>localStorage.getItem('sumou-erp-language')),'en');
  const fresh=await (await b.newContext({baseURL:base,viewport:{width:1440,height:900}})).newPage();
  await fresh.request.fetch('/api/login',{method:'POST',data:{username:'admin',password:pw},headers:{'X-ERP':'1'}});
  await fresh.goto('/');await fresh.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await fresh.reload();
  await fresh.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  for(const v of views){await fresh.evaluate(v=>go(v),v);await fresh.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>setTimeout(r,30))));
   const got=await fresh.evaluate(()=>['.workspace-chrome','#rail','#app'].map(s=>document.querySelector(s)?.innerText||'').join('\n').split('\n').map(x=>x.trim()).filter(x=>x&&!x.startsWith('📋')&&!/^(→ رجوع|← Back)$/.test(x)).join('\n'));
   if(got!==switched[v]){const a=got.split('\n'),c=switched[v].split('\n');console.log(v,'fresh-only',a.filter(x=>!c.includes(x)).slice(0,8),'switch-only',c.filter(x=>!a.includes(x)).slice(0,8));}
   assert.equal(got,switched[v],'screen '+v+' after switching reads like a fresh Arabic load');}

  // Saves: row patches for large lists, exact result on the server, and a full send when the server copy differs.
  const bodies=[];p.on('request',r=>{if(r.method()==='PATCH'&&r.url().endsWith('/api/data'))bodies.push(JSON.parse(r.postData()));});
  const statuses=[];p.on('response',r=>{if(r.request().method()==='PATCH'&&r.url().endsWith('/api/data'))statuses.push(r.status());});
  const idle=()=>p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
  await p.evaluate(()=>{atomicRun(()=>{S.customers[3].city='Dammam';S.customers.push({id:'c-new',name:'New customer',terms:30});});save();});await idle();
  const first=bodies.at(-1);
  assert.ok(first.rows?.customers&&!first.changes.customers,'customers sent as a row patch');
  assert.deepEqual(first.rows.customers.upsert.map(c=>c.id),['c3','c-new']);
  // The server's list changed outside this page (here: directly on disk through a second session's full save).
  const other=await (await b.newContext({baseURL:base})).request;
  await other.fetch('/api/login',{method:'POST',data:{username:'admin',password:pw},headers:{'X-ERP':'1'}});
  const current=await (await other.fetch('/api/data',{headers:{'X-ERP':'1'}})).json();
  const changed=current.data.customers.map(c=>c.id==='c7'?{...c,city:'Abha'}:c);
  assert.equal((await other.fetch('/api/data',{method:'PATCH',data:{baseRev:current.rev,changes:{customers:changed},remove:[]},headers:{'X-ERP':'1'}})).status(),200);
  // This page now saves on top of a newer revision: a conflict, not a silent overwrite.
  await p.evaluate(()=>{atomicRun(()=>{S.customers[5].city='Jeddah';});save();});await p.waitForFunction(()=>ERPCloud.state.conflict);
  assert.equal(statuses.at(-1),409);
  // A row patch whose base differs from the server copy is refused with rows_base and never applied.
  const fresh2=await (await other.fetch('/api/data',{headers:{'X-ERP':'1'}})).json();
  const refused=await other.fetch('/api/data',{method:'PATCH',data:{baseRev:fresh2.rev,changes:{},remove:[],rows:{customers:{base:'0'.repeat(64),upsert:[{id:'c1',name:'Changed',terms:30}],drop:[]}}},headers:{'X-ERP':'1'}});
  assert.equal(refused.status(),409);assert.equal((await refused.json()).code,'rows_base');
  assert.equal((await (await other.fetch('/api/data',{headers:{'X-ERP':'1'}})).json()).data.customers.find(c=>c.id==='c1').name,'Customer 1');
  // A fresh page saves a row patch that the server rebuilds into exactly the browser's list.
  const q=await (await b.newContext({baseURL:base})).newPage();q.on('pageerror',e=>errors.push(e.message));
  await q.request.fetch('/api/login',{method:'POST',data:{username:'admin',password:pw},headers:{'X-ERP':'1'}});
  await q.goto('/');await q.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await q.evaluate(()=>{atomicRun(()=>{S.customers.splice(10,1);S.customers[20].terms=45;});save();});
  await q.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending&&!ERPCloud.state.conflict);
  const local=await q.evaluate(()=>JSON.stringify(S.customers));
  assert.equal(JSON.stringify((await (await other.fetch('/api/data',{headers:{'X-ERP':'1'}})).json()).data.customers),local,'server list equals the browser list');
  assert.deepEqual(errors,[]);
  console.log('PASS language in place, cached app files, compression and row patches');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
