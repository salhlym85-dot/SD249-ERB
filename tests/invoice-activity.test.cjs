'use strict';
/* Invoice activity and correspondence (owner's request, 22 Dec 2026). Isolated server, synthetic data.
   A 451.95 invoice paid in two receipts by two users with the balance before and after each; a receipt linked and then
   reversed; mail: an invalid address makes no attempt, two deliberate attempts in the same minute are both kept, a
   repeated attempt id is stored once, the mail app only "prepares" (never "sent"); the log after reload and from another
   authorised account; a read-only user sees the invoice log; the old correspondence flag shows as undocumented. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'invoice-activity-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 async function session(username){const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:1000}}),p=await ctx.newPage();p.on('pageerror',e=>errors.push(username+': '+e.message));p.on('dialog',d=>d.accept());
  return {ctx,p,login:async()=>{assert.ok((await p.request.fetch('/api/login',{method:'POST',data:{username,password},headers:{'X-ERP':'1'}})).ok());await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');}};}
 const settle=p=>p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
 const conflict=p=>p.evaluate(()=>ERPCloud.state.conflict?.error||null);
 try{
 const F=await session('faisal'),p=F.p;
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30,email:'ap@gulfcranes.example'}];
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 for(const [username,name,role] of [['shafeeq','Shafeeq','admin'],['reader','Reader','viewer']])assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username,name,role,password},headers:{'X-ERP':'1'}})).ok());
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const ids=await p.evaluate(async()=>{
  const L=[{desc:'Service',account:'4100',cat:'S',unit:'EA',qty:1,price:393}];
  const a=createInvoice({direct:true,customerId:'c1',date:today(),lines:L}),b=createInvoice({direct:true,customerId:'c1',date:today(),lines:[{...L[0],price:100}]});
  // An invoice saved before this log with only the old correspondence flag.
  a.sentLog=[{at:'2026-12-01T08:00:00.000Z',by:'Old user',methods:['email'],to:'ap@gulfcranes.example'}];
  save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});
  return {a:a.id,b:b.id,total:a.total};
 });
 assert.equal(ids.total,451.95);assert.equal(await conflict(p),null);
 const open=async(page,id)=>{await page.evaluate(id=>{go('inv','accounting');avOpen('inv',id);},id);await page.locator('#app .od-title h1').waitFor();};

 // Two receipts by two users, with the balance before and after.
 await open(p,ids.a);
 await p.locator('.od-btns button',{hasText:'Pay'}).click();await p.locator('#avPayDlg input[name=amount]').fill('200');await p.locator('#avPayDlg button',{hasText:'Create payment'}).click();await settle(p);
 assert.equal(await conflict(p),null);
 await p.locator('.act-panel',{hasText:/Recorded receipt RCV-\S+ of 200\.00 SAR; balance 451\.95 SAR → 251\.95 SAR/}).waitFor();
 const S2=await session('shafeeq');await S2.login();await open(S2.p,ids.a);
 await S2.p.locator('.od-btns button',{hasText:'Pay'}).click();await S2.p.locator('#avPayDlg button',{hasText:'Create payment'}).click();await settle(S2.p);
 assert.equal(await conflict(S2.p),null);
 await S2.p.locator('.act-panel',{hasText:/Recorded receipt RCV-\S+ of 251\.95 SAR; balance 251\.95 SAR → 0\.00 SAR/}).waitFor();
 const evs=await S2.p.evaluate(id=>S.audit.filter(e=>e.section==='invoices'&&e.docId===id&&e.facts?.payments),ids.a);
 assert.deepEqual(evs.map(e=>[e.by,e.facts.act,e.facts.before,e.facts.after,e.facts.payments[0].amount]),[['faisal','payment',451.95,251.95,200],['shafeeq','paid',251.95,0,251.95]]);
 assert.ok(evs.every(e=>/^[0-9a-f-]{36}$/.test(e.id)&&e.rev&&e.op),'event id, revision and operation');
 assert.doesNotMatch(await S2.p.locator('.act-panel').innerText(),/paidTrade|payments|allocations/,'no storage field names');
 console.log('PASS two receipts by two users with balance before and after');

 // A receipt on the second invoice, then partly reversed by correcting the receipt (the system's reversal path).
 await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const pay=await p.evaluate(async inv=>{const x=recordPartnerPayment('in',{partnerId:'c1',date:today(),amount:115,journal:bankJournals()[0].code,['al_'+inv]:115});save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});return x.id;},ids.b);
 assert.equal(await conflict(p),null);
 await p.evaluate(pid=>{openPayEdit(pid);const f=document.createElement('form');f.innerHTML=`<input name="date" value="${today()}"><input name="amount" value="40"><input name="journal" value="${bankJournals()[0].code}"><input name="memo" value="Customer paid less">`;savePayEdit({preventDefault(){},target:f},'in');},pay);await settle(p);
 assert.equal(await conflict(p),null);
 await open(p,ids.b);
 // The corrected receipt is reissued as a new voucher; the old one is reversed in full.
 await p.locator('.act-panel',{hasText:/Recorded receipt RCV-\S+ of 40\.00 SAR; Reversed receipt RCV-\S+ of 115\.00 SAR; balance 0\.00 SAR → 75\.00 SAR/}).waitFor();
 console.log('PASS receipt reversal with balance before and after');

 // Mail: invalid address makes no attempt; two deliberate attempts kept; a repeated attempt id stored once.
 await open(p,ids.a);
 const mailEvents=()=>p.evaluate(async id=>(await (await fetch('/api/activity?section=invoices&docId='+id,{headers:{'X-ERP':'1'}})).json()).events.filter(e=>e.act==='mail_prepared'),ids.a);
 await p.locator('.od-btns button',{hasText:'Send'}).first().click();
 await p.locator('#avSendDlg input[name=to]').fill('not-an-address');await p.locator('#avSendDlg button',{hasText:'Send'}).click();
 assert.match(await p.locator('#avSendDlg [data-err]').innerText(),/valid email/);assert.equal((await mailEvents()).length,0,'no attempt recorded');
 for(let i=0;i<2;i++){
  if(i)await p.locator('.od-btns button',{hasText:'Send'}).first().click();
  await p.locator('#avSendDlg input[name=to]').fill('ap@gulfcranes.example');await p.locator('#avSendDlg button',{hasText:'Send'}).click();
  await p.locator('#toast',{hasText:'Mail draft prepared in your mail app. Sending is not confirmed.'}).waitFor();
 }
 await p.waitForFunction(async id=>(await (await fetch('/api/activity?section=invoices&docId='+id,{headers:{'X-ERP':'1'}})).json()).events.filter(e=>e.act==='mail_prepared').length===2,ids.a);
 const twice=await p.evaluate(async id=>{const body={section:'invoices',docId:id,act:'mail_prepared',attempt:'repeat-attempt-0001',meta:{to:['ap@gulfcranes.example']}};const send=()=>fetch('/api/activity',{method:'POST',headers:{'X-ERP':'1','Content-Type':'application/json'},body:JSON.stringify(body)}).then(r=>r.json());const [x,y]=await Promise.all([send(),send()]);return [x.event.id,y.event.id];},ids.a);
 assert.deepEqual(twice,['repeat-attempt-0001','repeat-attempt-0001']);
 const mails=await mailEvents();assert.equal(mails.length,3,'two deliberate attempts plus the repeated one once');
 assert.deepEqual(mails.find(e=>e.id!=='repeat-attempt-0001').meta.to,['ap@gulfcranes.example']);
 assert.ok(mails.every(e=>e.by==='faisal'&&e.at),'server stamps user and time');
 await p.locator('#app .od-tabs button',{hasText:'Correspondence'}).click();
 const corr=await p.locator('#app .act-corr').innerText();
 assert.match(corr,/Last status: Mail draft prepared/);assert.match(corr,/The correspondence log changed; the send result is not documented/);assert.doesNotMatch(corr,/\bSent\b|Delivered/);
 if(OUT)await p.screenshot({path:path.join(OUT,'inv-correspondence.png'),fullPage:true});
 console.log('PASS mail attempts: invalid none, two kept, repeated once, never "sent"; old flag undocumented');

 // The same log after reload and from another authorised account; read-only user.
 await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');await open(p,ids.a);
 await p.locator('.act-panel',{hasText:'Prepared an email in the mail app'}).first().waitFor();
 const mine=await p.locator('.act-panel .od-log > li').count();
 await S2.p.reload();await S2.p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');await open(S2.p,ids.a);
 await S2.p.locator('.act-panel',{hasText:'Prepared an email in the mail app'}).first().waitFor();
 assert.equal(await S2.p.locator('.act-panel .od-log > li').count(),mine,'same log for another account');
 const R=await session('reader');await R.login();await open(R.p,ids.a);
 await R.p.locator('.act-panel',{hasText:/Recorded receipt/}).first().waitFor();
 if(OUT)await p.screenshot({path:path.join(OUT,'inv-log.png'),fullPage:true});
 console.log('PASS log after reload, from another account and for a read-only user');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
