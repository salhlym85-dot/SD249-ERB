'use strict';
/* Gaps found by the system audit (23 Dec 2026), closed in the record windows. Isolated server, synthetic data.
   - Receipts and payments: Correct (the original entry is reversed and a corrected one posted), Reset to draft, and
     drafts listed in the payments list with Post and Delete draft. Each step is saved to the server and passes its
     integrity checks; the ledger stays balanced.
   - Quotations: Mark as lost and Cancel quotation (reason required, Edit and order buttons gone), Reopen as draft;
     a quotation with a live customer PO cannot be closed; a read-only user sees none of these.
   - Sales orders: Cancel is offered while nothing is linked to the order. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'record-gaps-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 let promptAnswer='Price too high';
 async function session(username){const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:1000}}),p=await ctx.newPage();
  p.on('pageerror',e=>errors.push(username+': '+e.message));p.on('dialog',d=>d.type()==='prompt'?d.accept(promptAnswer):d.accept());
  return {ctx,p,login:async()=>{assert.ok((await p.request.fetch('/api/login',{method:'POST',data:{username,password},headers:{'X-ERP':'1'}})).ok());await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');}};}
 const flush=p=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 const buttons=async p=>(await p.locator('#app .od-btns button').allInnerTexts()).map(t=>t.trim());
 const click=async(p,label)=>{await p.locator('#app .od-btns button',{hasText:label}).first().click();await p.waitForTimeout(120);};
 try{
  const A=await session('faisal'),p=A.p;
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
  seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30,vatNo:'310000000000003'}];
  seed.suppliers=[{id:'s1',name:'Gulf Hire',terms:15,vatNo:'310000000000003'}];
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username:'reader',name:'Reader',role:'viewer',password},headers:{'X-ERP':'1'}})).ok());
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  const ids=await p.evaluate(()=>{const d0=today(),j=bankJournals()[0];
   const inv=createInvoice({direct:true,customerId:'c1',date:d0,lines:[{desc:'Consulting',account:'4100',cat:'S',unit:'EA',qty:1,price:1000}]});
   const rc=recordPartnerPayment('in',{partnerId:'c1',date:d0,amount:1150,journal:j.code,['al_'+inv.id]:1150});
   const L=[{desc:'Consulting',account:'4100',cat:'S',unit:'EA',qty:2,price:500}];
   const q1=createQuotation({customerId:'c1',date:d0,qkind:'EQ',lines:L});q1.status='approved';
   const q2=createQuotation({customerId:'c1',date:d0,qkind:'EQ',lines:L});q2.status='approved';
   const cpo=createCustomerPO({customerId:'c1',custPoNo:'EXT-9',date:d0,validFrom:d0,quotationId:q2.id,lines:L,acceptTerms:'yes'});cpo.status='confirmed';
   const so=createSalesOrder({cpoId:cpo.id,date:d0});so.status='confirmed';
   save();return {inv:inv.id,rc:rc.id,q1:q1.id,q2:q2.id,so:so.id};});
  assert.equal(await flush(p),null,'sample data saved');

  /* ---- receipt: correct ---- */
  await p.evaluate(id=>{go('payin','accounting');avOpen('payin',id);},ids.rc);
  let bt=await buttons(p);
  for(const want of ['Correct','Reset to draft','Print receipt'])assert.ok(bt.includes(want),'receipt window offers '+want+': '+bt.join(', '));
  await click(p,'Correct');
  await p.locator('#avPayEditDlg input[name=amount]').fill('900');
  await p.locator('#avPayEditDlg input[name=memo]').fill('Bank advice corrected');
  if(OUT)await p.screenshot({path:path.join(OUT,'payment-correct.png')});
  await p.locator('#avPayEditDlg button',{hasText:'Save correction'}).click();await p.waitForTimeout(150);
  const fixed=await p.evaluate(({inv,rc})=>{const pmt=S.payments.find(x=>x.kind==='in');const i=S.invoices.find(x=>x.id===inv);
   const old=S.journal.find(j=>j.id===rc);const tb=S.journal.reduce((n,j)=>n+j.lines.reduce((a,l)=>a+(l.debit||0)-(l.credit||0),0),0);
   return {count:S.payments.filter(x=>x.kind==='in').length,id:pmt.id,amount:pmt.amount,memo:pmt.memo,paid:i.paidTrade,oldReversed:!!old?.reversedBy,open:avState('payin').open,title:document.querySelector('#app .od-title h1')?.textContent,tb:Math.round(tb*100)};},ids);
  assert.equal(fixed.count,1,'still one receipt');assert.equal(fixed.amount,900);assert.equal(fixed.memo,'Bank advice corrected');
  assert.equal(fixed.paid,900,'invoice paid amount follows the correction');assert.ok(fixed.oldReversed,'original entry reversed');
  assert.equal(fixed.id,ids.rc,'from 2027 the corrected receipt keeps its number');assert.equal(fixed.open,fixed.id,'window follows the corrected receipt');
  assert.equal(fixed.title,fixed.id);assert.equal(fixed.tb,0,'ledger balanced');
  assert.equal(await flush(p),null,'correction accepted by the server');
  /* a wrong amount shows the reason in the panel and changes nothing */
  await click(p,'Correct');await p.locator('#avPayEditDlg input[name=amount]').fill('0');
  await p.locator('#avPayEditDlg button',{hasText:'Save correction'}).click();await p.waitForTimeout(120);
  assert.match(await p.locator('#avPayEditDlg [data-err]').innerText(),/positive amount/i);
  assert.equal(await p.evaluate(()=>S.payments.find(x=>x.kind==='in').amount),900);
  await p.locator('#avPayEditDlg button',{hasText:'Cancel'}).click();

  /* ---- receipt: reset to draft, then the draft in the list ---- */
  await click(p,'Reset to draft');
  const drafted=await p.evaluate(inv=>({pays:S.payments.filter(x=>x.kind==='in').length,drafts:payDrafts().length,open:avState('payin').open,paid:S.invoices.find(x=>x.id===inv).paidTrade,title:document.querySelector('#app .od-title h1')?.textContent}),ids.inv);
  assert.equal(drafted.pays,0);assert.equal(drafted.drafts,1);assert.equal(drafted.paid,0,'invoice reopened');
  assert.equal(await p.locator('#cpw').count(),1,'reset opens the draft in the payment window');
  if(OUT)await p.screenshot({path:path.join(OUT,'payment-draft.png')});assert.match(drafted.title,/^Draft/);
  bt=await buttons(p);for(const want of ['Confirm','Save draft','Delete draft'])assert.ok(bt.includes(want),'draft offers '+want+': '+bt.join(', '));
  assert.equal(await flush(p),null,'reset accepted by the server');
  await p.locator('#cpw .od-crumb button').click();
  assert.ok(await p.locator('#app tr[data-av]',{hasText:'Draft'}).count()>=1,'draft listed in Customer payments');
  await p.locator('#app tr[data-av]',{hasText:'Draft'}).first().click();await p.waitForTimeout(100);
  await click(p,'Confirm');
  const posted=await p.evaluate(inv=>({pays:S.payments.filter(x=>x.kind==='in').length,drafts:payDrafts().length,paid:S.invoices.find(x=>x.id===inv).paidTrade,open:avState('payin').open===S.payments.find(x=>x.kind==='in')?.id}),ids.inv);
  assert.deepEqual([posted.pays,posted.drafts,posted.paid,posted.open],[1,0,900,true],'draft confirmed again and shown');
  assert.equal(await flush(p),null);
  /* reset again and delete the draft: the receipt is gone, the invoice open */
  await p.evaluate(()=>avOpen('payin',S.payments.find(x=>x.kind==='in').id));await click(p,'Reset to draft');await click(p,'Delete draft');
  const gone=await p.evaluate(inv=>({pays:S.payments.length,drafts:payDrafts().length,out:invCalc(S.invoices.find(x=>x.id===inv)).out}),ids.inv);
  assert.deepEqual(gone,{pays:0,drafts:0,out:1150});
  assert.equal(await flush(p),null,'discarded receipt accepted by the server');

  /* ---- quotations ---- */
  await p.evaluate(id=>{go('qt','sales');avOpen('qt',id);},ids.q2);
  bt=await buttons(p);
  assert.ok(!bt.includes('Mark as lost')&&!bt.includes('Cancel quotation'),'a quotation with a live customer PO cannot be closed');
  await p.evaluate(id=>avOpen('qt',id),ids.q1);
  bt=await buttons(p);assert.ok(bt.includes('Mark as lost')&&bt.includes('Cancel quotation')&&bt.includes('Edit'),bt.join(', '));
  promptAnswer='';await click(p,'Mark as lost');
  assert.equal(await p.evaluate(id=>S.quotations.find(x=>x.id===id).status,ids.q1),'approved','a reason is required');
  promptAnswer='Price too high';await click(p,'Mark as lost');
  const lost=await p.evaluate(id=>{const q=S.quotations.find(x=>x.id===id);return {st:q.status,why:q.closeReason,by:q.closedBy,text:document.querySelector('#app .od-sheet')?.innerText||''};},ids.q1);
  assert.equal(lost.st,'lost');assert.equal(lost.why,'Price too high');assert.equal(lost.by,'Faisal');assert.match(lost.text,/Reason lost[\s\S]*Price too high/);
  bt=await buttons(p);
  assert.ok(!bt.includes('Edit')&&!bt.includes('Register customer PO')&&!bt.includes('Create sales order'),'closed quotation cannot be edited or ordered: '+bt.join(', '));
  assert.ok(bt.includes('Reopen as draft'));
  if(OUT)await p.screenshot({path:path.join(OUT,'quotation-lost.png')});
  assert.equal(await flush(p),null,'lost quotation accepted by the server');
  await p.evaluate(()=>{avBack('qt');avState('qt').st='Lost';render();});
  assert.equal(await p.locator('#app tr[data-av]').count(),1,'Lost is a list status');
  await p.evaluate(()=>{delete lsState('qt').f.values.status;render();});
  await p.evaluate(id=>avOpen('qt',id),ids.q1);await click(p,'Reopen as draft');
  assert.deepEqual(await p.evaluate(id=>{const q=S.quotations.find(x=>x.id===id);return [q.status,q.closeReason||''];},ids.q1),['draft','']);
  promptAnswer='Customer project postponed';await click(p,'Cancel quotation');
  assert.equal(await p.evaluate(id=>S.quotations.find(x=>x.id===id).status,ids.q1),'cancelled');
  assert.equal(await flush(p),null);
  const log=await p.evaluate(id=>JSON.stringify((S.auditLog||S.audit||[]).filter(a=>a.ref===S.quotations.find(x=>x.id===id).no||a.doc===S.quotations.find(x=>x.id===id).no)),ids.q1);
  // The server activity log records each status change with its reason.
  assert.match(log,/"f":"status","from":"approved","to":"lost"\},\{"f":"closeReason","from":"","to":"Price too high"/);
  assert.match(log,/"to":"cancelled"\},\{"f":"closeReason","from":"","to":"Customer project postponed"/);

  /* ---- sales order: Cancel while nothing is linked ---- */
  await p.evaluate(id=>{go('so','sales');soOpen(id);},ids.so);
  assert.ok((await p.locator('#app .od-btns button',{hasText:/^Cancel$/}).count())===1,'Cancel offered on an order with nothing linked');
  await p.locator('#app .od-btns button',{hasText:/^Cancel$/}).click();await p.waitForTimeout(100);
  assert.equal(await p.evaluate(id=>S.salesOrders.find(x=>x.id===id).status,ids.so),'cancelled');
  assert.equal(await flush(p),null);

  /* ---- read-only user ---- */
  const R=await session('reader');await R.login();
  await R.p.evaluate(()=>{go('qt','sales');avOpen('qt',S.quotations[1].id);});
  bt=await buttons(R.p);assert.ok(!bt.some(t=>/lost|Cancel quotation|Reopen/i.test(t)),'reader: '+bt.join(', '));
  assert.equal(await R.p.evaluate(()=>avRows('payin').length),0);
  await R.ctx.close();

  /* ---- Arabic ---- */
  await p.evaluate(()=>{localStorage.setItem('sumou-erp-language','ar');});await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await p.evaluate(id=>{go('qt','sales');avOpen('qt',id);},ids.q1);
  const ar=await p.locator('#app .od-sheet').innerText();assert.match(ar,/ملغى/);assert.match(ar,/سبب الإلغاء/);
  assert.ok((await buttons(p)).includes('إعادة فتح كمسودة'));
  if(OUT)await p.screenshot({path:path.join(OUT,'quotation-cancelled-ar.png')});

  assert.deepEqual(errors,[]);
  console.log('PASS record gaps: payment correct/reset/draft post/delete, quotation lost/cancel/reopen, SO cancel, reader, Arabic');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
