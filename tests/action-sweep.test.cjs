'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-design-'));
process.env.DATA_DIR=dir;process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const password='Local-test-Password-1234';
 const api=async(p,body,cookie)=>{const r=await fetch(url+'/api/'+p,{method:p==='data'?'PUT':'POST',headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});return {status:r.status,cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const admin=await api('setup',{username:'admin',name:'Finance Administrator',password});assert.equal(admin.status,200);
 const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
 seed.customers=[{id:'demo-customer',name:'Example Contracting Co.',terms:30}];seed.suppliers=[{id:'demo-supplier',name:'Example Equipment Supplier',terms:30}];
 assert.equal((await api('data',{baseRev:0,data:seed},admin.cookie)).status,200);
 const out=process.env.UI_OUTPUT||path.join(dir,'screenshots');fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--disable-background-networking','--disable-sync','--no-first-run','--disable-default-apps']});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
 await page.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.locator('input[name=username]').fill('admin');await page.locator('input[name=password]').fill(password);await page.locator('#submit').click();await page.waitForSelector('#clUser',{timeout:20000});
 await page.evaluate(()=>go('imp'));
 let downloads=0;
 for(const kind of await page.evaluate(()=>Object.keys(IMPORT_LABEL))){
  // Chromium blocks the 11th automatic download from one page; a reload resets that count.
  if(downloads&&downloads%8===0){await page.reload();await page.waitForSelector('#clUser',{timeout:20000});await page.evaluate(()=>go('imp'));}
  downloads++;
  await page.locator('#impKind').selectOption(kind);
  const downloaded=page.waitForEvent('download',{timeout:5000});
  await page.locator('button[onclick^="downloadTemplate"]').click();
  const file=await downloaded;
  assert.equal(file.suggestedFilename(),'template-'+kind+'.csv');
  const csv=fs.readFileSync(await file.path(),'utf8').replace(/^\uFEFF/,'');
  const missing=await page.evaluate(({kind,csv})=>{
   const headers=parseCsv(csv)[0];
   return IMPORT_FIELDS[kind].filter(([key,,required])=>required&&!headers.includes(key)).map(x=>x[0]);
  },{kind,csv});
  assert.deepEqual(missing,[],kind+' required headers missing: '+missing.join(','));
 }
 console.log('PASS import template downloads and required columns');
 await page.evaluate(()=>go('coa'));
 const editAccount=page.locator('#app button[data-code="1000"]');
 const before=await page.evaluate(()=>[acc('1000').name,acc('1000').type,S.journal.length]);
 await editAccount.click();
 const editRow=page.locator('.editing-account');
 await editRow.locator('[name=name]').fill('Discarded');
 await editRow.getByRole('button',{name:'Cancel'}).click();
 assert.equal(await page.evaluate(()=>acc('1000').name),before[0]);
 await editAccount.click();
 await editRow.locator('[name=nameAr]').fill('نقدية تجريبية');
 await editRow.getByRole('button',{name:'Save'}).click();
 await page.waitForFunction(()=>!ERPCloud.state.sending&&!ERPCloud.state.pending);
 const saved=await page.evaluate(async()=>{const {data}=await (await fetch('/api/data')).json();const a=data.coa.find(x=>x.code==='1000');return [a.name,a.type,data.journal.length,a.nameAr]});
 assert.deepEqual(saved,[...before,'نقدية تجريبية']);
 console.log('PASS ledger edit, cancel and persisted Arabic name');
 let context='';
 page.removeAllListeners('pageerror');
 page.on('pageerror',e=>errors.push([context,e.stack?.slice(0,260)||e.message]));
 page.on('dialog',d=>d.dismiss());
 page.on('popup',p=>p.close().catch(()=>{}));
 await page.evaluate(()=>{
  window.print=()=>{};
  window.open=()=>null;
  window.confirm=()=>false;
  window.prompt=()=>null;
  window.alert=()=>{};
  window.buttons=()=>Array.from(document.querySelectorAll('#app button:not(:disabled)')).filter(el=>el.checkVisibility()&&el.getClientRects().length);
  window.actionKey=b=>[b.getAttribute("form"),b.getAttribute('onclick'),b.getAttribute('aria-label'),b.innerText.trim(),b.title,b.type].join('|');
  window.prepare=(v,newForm)=>{
   document.querySelectorAll('dialog[open]').forEach(d=>d.close());
   // Settings shows one group at a time; the sweep works on all of them together.
   if(typeof stlTab!=='undefined')stlTab='all';
   ui.jrnEdit='';ui.newOpen={};if(typeof lsStates!=='undefined')for(const k of Object.keys(lsStates))delete lsStates[k];if(typeof cpw!=='undefined'&&cpw)cpwClear(cpw.kind);ui.wfDirect=false;ui.g1po=null;draft={so:'',po:'',cpo:''};
   // Start each click from the list: no open record, customer statements on the customer side.
   if(typeof soUi!=='undefined')soUi.open='';if(typeof poUi!=='undefined')poUi.open='';if(typeof avState==='function')for(const k of Object.keys(AV))avState(k).open='';
   if(typeof stm!=='undefined')stm={...stm,kind:'cust',letters:false};
   // Reports start from their filter window.
   if(typeof rcUi!=='undefined')Object.assign(rcUi,{home:false,win:false,form:null,shown:{},per:{},error:''});if(v==='rep')rep.type='tb';
   if(typeof exUi!=='undefined')Object.assign(exUi,{sec:'mine',open:'',creating:false,msg:null});
   ui.prNew=false;draft.itemEdit='';draft.stsEdit='';draft.wfSTS='';if(window.erpPrfUi)Object.assign(erpPrfUi,{open:false,edit:'',conv:''});draft.ctsEdit='';draft.qtEdit='';if(typeof avDirty!=='undefined')avDirty=null;document.querySelectorAll('.av-panel').forEach(x=>x.remove());
   go(v);
   if(newForm)document.querySelector('#app button[onclick^="toggleNew("],#app button[onclick^="togglePay("]')?.click();
  };
 });
 const log=[],skip=[];
 for(const v of await page.evaluate(()=>Object.keys(VIEWS))){
  const actions=await page.evaluate(v=>{
   prepare(v,false);
   const all=new Map(buttons().map(b=>[actionKey(b),false]));
   if(document.querySelector('#app button[onclick^="toggleNew("],#app button[onclick^="togglePay("]')){
    prepare(v,true);
    for(const b of buttons())if(!all.has(actionKey(b)))all.set(actionKey(b),true);
   }
   const priority=k=>/jeDiscard|jeDelLine|stk.*type/i.test(k)?2:/Post receipt|jeAddLine/i.test(k)?0:1;
   return [...all].sort(([x],[y])=>priority(x)-priority(y));
  },v);

  const seen=new Set();
  for(const [key,newForm] of actions){
   const family=key.replace(/^f-\d+/, "f-CODE").replace(/'\d{4,6}'/g,"'CODE'");
   if(v==='coa'&&seen.has(family))continue;
   seen.add(family);
   context=v+' '+key.slice(0,100);
   if(!(v==='discuss'&&key==='|||Archive||button')&&/sign out|logout|reset.*company|restore|scan with camera|password|openSecuritySettings|archive|delete company/i.test(key)){skip.push(context);continue}
   const hit=await page.evaluate(async({v,key,newForm})=>{
    prepare(v,newForm);
    const b=buttons().find(b=>actionKey(b)===key);
    if(!b&&v==='je'&&/jeDiscard|jeDelLine|jeAddLine/.test(key)){newJournalEntry('');const action=buttons().find(x=>actionKey(x)===key);if(action){action.click();return true}}
    if(!b)return false;
    b.click();
    await new Promise(r=>setTimeout(r,10));
    return true;
   },{v,key,newForm});
   (hit?log:skip).push(context);
  }
 }
 await page.evaluate(()=>{
  go('invdoc');
  window.BarcodeDetector=class {async detect(){return []}};
  // The stock document form is folded under "New" in the shared record view (commit a62b61c).
  document.querySelectorAll('#app details.record-create').forEach(d=>d.open=true);
 });
 await page.locator('[onclick*="stkCamScan"]').first().click();
 await page.waitForFunction(()=>document.querySelector('body > div > video')?.srcObject?.active);
 await page.evaluate(()=>{const video=document.querySelector('body > div > video');window.scanTracks=video.srcObject.getTracks();video.parentElement.querySelector('button').click()});
 assert.ok(await page.evaluate(()=>scanTracks.every(t=>t.readyState==='ended')));
 await page.evaluate(()=>{window.BarcodeDetector=class {constructor(){throw Error('No decoder')}}});
 await page.evaluate(()=>document.querySelectorAll('#app details.record-create').forEach(d=>d.open=true));
 await page.locator('[onclick*="stkCamScan"]').first().click();
 await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Camera scanning unavailable'));
 assert.equal(await page.locator('body > div > video').count(),0);
 await page.evaluate(()=>{go('set');stlOpen('access');});
 await page.locator('#app button[onclick="openSecuritySettings()"]').click();
 // The users page opens inside Settings (31 Dec 2026).
 await page.frameLocator('#app iframe[data-stl-users]').locator('#users tr').first().waitFor();
 assert.ok(await page.locator('#nav').count(),'the system menus stay around the users page');
 console.log('PASS synthetic scanner cancellation, decoder failure cleanup and user administration navigation');
 // The camera button sits in the folded "New" stock document form (commit a62b61c), so the sweep does not reach it; it is tested above.
 // The settings group menu has a "Data & backups" item whose text mentions the archive; it only changes the group shown.
 assert.deepEqual(skip.map(x=>x.split("|")[1]).filter(x=>x!=="stkCamScan(this)"&&!/^stlOpen\(/.test(x)),["openSecuritySettings()"]);
 console.log('Clicked',log.length,'tested separately',skip.length,'errors',errors.length);
 fs.writeFileSync(path.join(out,'actions.json'),JSON.stringify({log,skip,errors}));
 console.log(errors.slice(0,5));assert.equal(errors.length,0);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
