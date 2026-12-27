'use strict';
/* Journal entry window (owner, 24 Dec 2026): what can be done with each entry, from its source. Isolated server.
   - Manual entry: Reverse, Reset to draft (then edit and post again), Delete; the reversal can be deleted.
   - Vendor bill entry: Reset bill to draft, Delete bill and entry.
   - Receipt entry: Reset payment to draft, Delete payment and entry.
   - Issued tax invoice entry: no delete or reset, and the window says to use a credit note.
   - Read-only user: none of these. Every change is accepted by the server; the ledger stays balanced. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'journal-actions-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 async function session(username){const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:1000}}),p=await ctx.newPage();
  p.on('pageerror',e=>errors.push(username+': '+e.message));p.on('dialog',d=>d.accept());
  return {ctx,p,login:async()=>{assert.ok((await p.request.fetch('/api/login',{method:'POST',data:{username,password},headers:{'X-ERP':'1'}})).ok());await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');}};}
 const flush=p=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 const btns=async p=>(await p.locator('#app .od-btns button').allInnerTexts()).map(t=>t.trim());
 const click=async(p,label)=>{await p.locator('#app .od-btns button',{hasText:label}).first().click();await p.waitForTimeout(150);};
 const balanced=p=>p.evaluate(()=>Math.round(S.journal.reduce((n,j)=>n+j.lines.reduce((a,l)=>a+(l.debit||0)-(l.credit||0),0),0)*100));
 try{
  const A=await session('faisal'),p=A.p;
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
  seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30,vatNo:'310000000000003'}];seed.suppliers=[{id:'s1',name:'Gulf Hire',terms:15,vatNo:'310000000000003'}];
  seed.settings={...seed.settings,g1:{allowDirectBill:true,allowDirectInvoice:true}};
  // Not a test of vendor bill files: the company control is off here (tests/vendor-bill-files covers it).
  seed.settings={...(seed.settings||{}),g1:{...(seed.settings?.g1||{}),billFileRequired:false}};
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username:'reader',name:'Reader',role:'viewer',password},headers:{'X-ERP':'1'}})).ok());
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  const ids=await p.evaluate(()=>{const d0=today(),j=bankJournals()[0],exp=S.coa.find(a=>a.type==='expense').code;
   const je=post(d0,'Office rent',[{account:exp,debit:500,credit:0},{account:j.account,debit:0,credit:500}],'JE');
   const bill=createBill({direct:true,supplierId:'s1',date:d0,supplierInvNo:'GH-1',lines:[{desc:'Crane hire',account:exp,cat:'S',qty:1,price:1000}]});
   const inv=createInvoice({direct:true,customerId:'c1',date:d0,lines:[{desc:'Consulting',account:'4100',cat:'S',unit:'EA',qty:1,price:800}]});
   save();return {je:je.id,bill:bill.id,billJe:bill.jeId,inv:inv.id,invJe:inv.jeId};});
  assert.equal(await flush(p),null,'sample data saved');
  // The invoice is issued first; the receipt is a separate save.
  Object.assign(ids,await p.evaluate(inv=>{const rc=recordPartnerPayment('in',{partnerId:'c1',date:today(),amount:920,journal:bankJournals()[0].code,['al_'+inv]:920});save();return {rc:rc.id,rcJe:rc.jeId||rc.id};},ids.inv));
  assert.equal(await flush(p),null,'receipt saved');
  const open=id=>p.evaluate(id=>{go('je','accounting');avOpen('je',id);},id);

  /* ---- manual entry ---- */
  await open(ids.je);let bt=await btns(p);
  for(const want of ['Reverse entry','Reset to draft','Delete entry'])assert.ok(bt.includes(want),'manual entry offers '+want+': '+bt.join(', '));
  await click(p,'Reverse entry');
  const rev=await p.evaluate(id=>S.journal.find(j=>j.id===id).reversedBy,ids.je);assert.ok(rev,'reversed');
  assert.equal(await flush(p),null);
  await open(rev);bt=await btns(p);assert.ok(bt.includes('Delete entry'),'reversal can be deleted: '+bt.join(', '));
  await click(p,'Delete entry');
  assert.equal(await p.evaluate(id=>S.journal.some(j=>j.id===id),rev),false,'reversal deleted');
  assert.equal(await p.evaluate(()=>avState('je').open),'','back to the list');
  assert.equal(await flush(p),null);
  await open(ids.je);await click(p,'Reset to draft');
  const drafts=await p.evaluate(id=>({posted:S.journal.some(j=>j.id===id),draft:(S.jeDrafts||[]).some(d=>d.number===id)}),ids.je);
  assert.deepEqual(drafts,{posted:false,draft:true},'manual entry back to draft');
  assert.equal(await flush(p),null);
  const d=await p.evaluate(id=>(S.jeDrafts||[]).find(x=>x.number===id).id,ids.je);
  await p.evaluate(id=>{go('je','accounting');avOpen('je','d:'+id);},d).catch(()=>{});
  await p.evaluate(id=>jePostDraft(id),d);
  assert.ok(await p.evaluate(id=>S.journal.some(j=>j.id===id),ids.je),'posted again with its number');
  assert.equal(await flush(p),null);
  await open(ids.je);await click(p,'Delete entry');
  assert.equal(await p.evaluate(id=>S.journal.some(j=>j.id===id),ids.je),false,'manual entry deleted');
  assert.equal(await flush(p),null);

  /* ---- vendor bill entry ---- */
  await open(ids.billJe);bt=await btns(p);
  for(const want of ['Reset bill to draft','Delete bill and entry','Open source document'])assert.ok(bt.includes(want),'bill entry offers '+want+': '+bt.join(', '));
  await click(p,'Reset bill to draft');
  assert.deepEqual(await p.evaluate(id=>[S.bills.some(x=>x.id===id),billDrafts().length],ids.bill),[false,1],'bill back to draft');
  assert.equal(await flush(p),null);

  /* ---- receipt entry ---- */
  await open(ids.rcJe);bt=await btns(p);
  for(const want of ['Reset payment to draft','Delete payment and entry'])assert.ok(bt.includes(want),'receipt entry offers '+want+': '+bt.join(', '));
  await click(p,'Delete payment and entry');
  assert.deepEqual(await p.evaluate(inv=>[S.payments.length,invCalc(S.invoices.find(x=>x.id===inv)).out],ids.inv),[0,920],'receipt deleted, invoice open again');
  assert.equal(await flush(p),null);

  /* ---- issued tax invoice entry ---- */
  await open(ids.invJe);bt=await btns(p);
  assert.ok(!bt.some(t=>/Delete|Reset|Reverse/.test(t)),'issued invoice entry is permanent: '+bt.join(', '));
  assert.match(await p.locator('[data-je-how]').innerText(),/credit note/);
  assert.equal(await balanced(p),0,'ledger balanced');

  /* ---- read-only user ---- */
  const R=await session('reader');await R.login();
  await R.p.evaluate(id=>{go('je','accounting');avOpen('je',id);},ids.invJe);
  bt=await btns(R.p);assert.ok(!bt.some(t=>/Delete|Reset|Reverse/.test(t)),'reader: '+bt.join(', '));
  await R.ctx.close();

  /* ---- Arabic ---- */
  await p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await open(ids.invJe);assert.match(await p.locator('[data-je-how]').innerText(),/إشعار دائن/);

  assert.deepEqual(errors,[]);
  console.log('PASS journal entry window: manual reverse/reset/delete, bill reset, receipt delete, issued invoice permanent, reader, Arabic');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
