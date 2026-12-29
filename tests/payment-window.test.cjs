'use strict';
/* Customer and vendor payment window (owner, 29 Dec 2026). One entry screen; posting stays in the existing code.
   Both sides: allocation, advances, pay without bill, drafts, reset, slips, controls, Arabic and phone. Isolated server. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),shots=process.env.SHOTS||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'payment-window-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';let n=0;const check=(v,l)=>{assert.ok(v,l);console.log('PASS '+(++n)+' '+l);};
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 try{
  const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:1000}}),p=await ctx.newPage();
  p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',bank:{accName:'Sumou',accNo:'SA0000000000000000000001',bank:'Sample Bank'}};
  seed.settings={...seed.settings,g1:{...seed.settings?.g1,billFileRequired:false}};
  seed.customers=[{id:'c1',name:'Sample Customer One'},{id:'c2',name:'Sample Customer Two'}];
  seed.suppliers=[{id:'s1',name:'Sample Vendor One'},{id:'s2',name:'Sample Vendor Two'}];
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof cpwConfirm==='function');
  const flush=()=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
  // Sample invoices and bills, posted with the ERP's own entry function.
  await p.evaluate(()=>{atomicRun(()=>{const d=(n)=>{const x=new Date(today()+'T00:00:00Z');x.setUTCDate(x.getUTCDate()-n);return x.toISOString().slice(0,10);};
   const inv=(id,cust,no,age,total)=>{const je=post(d(age),'Invoice '+no,[{account:'1200',debit:total,credit:0,partner:cust},{account:'4111',debit:0,credit:total}],'INV');S.invoices.push({id,no,customerId:cust,date:d(age),due:d(age-30),total,ret:0,paidTrade:0,paidRet:0,payments:[],jeId:je.id,lines:[]});};
   const bill=(id,sup,no,age,total)=>{const je=post(d(age),'Bill '+no,[{account:'5090',debit:total,credit:0},{account:'2000',debit:0,credit:total,partner:sup}],'BILL');S.bills.push({id,no,supplierId:sup,date:d(age),due:d(age-30),total,paid:0,payments:[],jeId:je.id,lines:[]});};
   inv('i1','c1','INV-S-001',60,1000);inv('i2','c1','INV-S-002',20,500);bill('b1','s1','BILL-S-001',60,800);bill('b2','s1','BILL-S-002',20,300);});save();});
  assert.equal(await flush(),null,'samples saved');
  const open=async(view)=>{await p.evaluate(v=>{avState(v).open='';avState(v).creating=true;go(v,'accounting');render();},view);await p.waitForSelector('#cpw');};
  const party=name=>p.fill('#cpwParty',name),amount=v=>p.fill('#cpwAmount',String(v));
  const btn=t=>p.click(`#cpw .od-btns button:has-text("${t}")`);
  const state=()=>p.evaluate(()=>({pay:(S.payments||[]).map(x=>({id:x.id,kind:x.kind,amount:x.amount,adv:x.advance,method:x.method,req:x.requestNo,al:(x.allocations||[]).map(a=>[a.docNo,a.amount])})),drafts:(S.paymentDrafts||[]).map(x=>({id:x.id,picks:x.picks,mode:x.allocationMode,num:x.number,req:x.requestNo,method:x.method})),
   je:S.journal.length,out:[...openDocsFor('in','c1'),...openDocsFor('out','s1')].map(d=>[d.no,d.out]),balanced:Math.round(S.journal.reduce((n,j)=>n+j.lines.reduce((a,l)=>a+l.debit-l.credit,0),0)*100)===0}));
  const alloc=()=>p.$$eval('#cpw tbody tr[data-cpw] input[type=number]',els=>els.map(e=>Number(e.value)||0));
  const lines=no=>p.evaluate(no=>{const x=S.payments.find(y=>y.no===no),j=S.journal.find(v=>v.id===x.jeId);return j.lines.map(l=>[l.account,l.debit,l.credit]);},no);

  for(const [side,view,docs,name,adv,ctl] of [['in','payin',['INV-S-001','INV-S-002'],'Sample Customer One','2290','1200'],['out','payout',['BILL-S-001','BILL-S-002'],'Sample Vendor One','1450','2000']]){
   const total=side==='in'?1500:1100,word=side==='in'?'Customer':'Vendor';
   await open(view);
   check(await p.$$eval('#cpw input[name=cpwKind]:checked',e=>e[0].value)===side,word+': the menu opens the window on the right type');
   await party(name);await amount(total);
   check(JSON.stringify(await alloc())===JSON.stringify(side==='in'?[1000,500]:[800,300]),word+': amount fills the oldest documents first');
   await amount(total-100);
   check((await alloc())[1]===(side==='in'?400:200),word+': allocation follows the amount while untouched');
   await p.click('#cpw button:has-text("'+(side==='in'?'Receive without invoice':'Pay without bill')+'")');
   check((await alloc()).every(v=>v===0),word+': pay without a document clears every line');
   await amount(total+1);check((await alloc()).every(v=>v===0),word+': cleared lines are not refilled');
   check((await p.$eval('#cpw .cpw-note',e=>e.textContent)).includes('Advance tax invoice')===(side==='in'),word+': VAT reminder is for customer advances only');
   // Too much on one line, then over the payment total.
   await p.fill('#cpw tr[data-cpw] input[type=number]','9999');
   let s=await state();await btn('Confirm');
   check((await p.$eval('#cpw .cpw-alert',e=>e.textContent)).includes('more than')&&(await state()).je===s.je,word+': more than the amount due is refused and nothing posts');
   await p.click('#cpw button:has-text("Oldest first")');await amount(total);
   await p.fill('#cpw tr[data-cpw] input[type=number]',String(side==='in'?1000:800));await amount(100);
   await btn('Confirm');check((await p.$eval('#cpw .cpw-alert',e=>e.textContent)).includes('only')&&(await state()).je===s.je,word+': allocating more than the payment is refused');
   // Nothing ticked stays a full advance through draft, confirm and reset.
   await p.click('#cpw button:has-text("'+(side==='in'?'Receive without invoice':'Pay without bill')+'")');await amount(250);
   await btn('Save draft');await p.waitForSelector('#cpw',{state:'detached'});
   s=await state();const draft=s.drafts[0];check(s.drafts.length===1&&draft.mode==='manual'&&Object.keys(draft.picks).length===0&&s.je===(await state()).je,word+': draft keeps "nothing ticked" and posts nothing');
   await p.evaluate(([v,id])=>{avState(v).open='d:'+id;render();},[view,draft.id]);await p.waitForSelector('#cpw');
   check((await alloc()).every(v=>v===0)&&await p.$eval('#cpw input[name=cpwKind]',e=>e.disabled),word+': saved draft reopens unchanged in the same window');
   await btn('Confirm');await p.waitForSelector('#cpw',{state:'detached'});
   s=await state();let last=s.pay.at(-1);check(last.adv===250&&!last.al.length&&!s.drafts.length,word+': confirmed draft is a full advance');
   let id=await p.evaluate(()=>S.payments.at(-1).id);const no=await p.evaluate(()=>S.payments.at(-1).no);
   let l=await lines(no);check(l.some(x=>x[0]===adv&&(side==='in'?x[2]:x[1])===250)&&!l.some(x=>x[0]===ctl),word+': advance is posted to '+adv+' only');
   assert.equal(await flush(),null,'server accepted the advance');
   await p.evaluate(id=>resetPaymentToDraft(id),id);s=await state();
   check(s.drafts.length===1&&s.drafts[0].mode==='manual'&&!Object.keys(s.drafts[0].picks).length&&s.drafts[0].num===no&&s.balanced,word+': reset to draft keeps the advance choice and the number');
   await p.evaluate(([v,id])=>{avState(v).open='d:'+id;render();},[view,s.drafts[0].id]);await p.waitForSelector('#cpw');
   await btn('Confirm');await p.waitForSelector('#cpw',{state:'detached'});
   s=await state();last=s.pay.at(-1);check(await p.evaluate(()=>S.payments.at(-1).no)===no&&last.adv===250,word+': reconfirm keeps the number and stays an advance');
   // Apply the advance later: money does not move again.
   const bankBefore=await p.evaluate(()=>S.journal.reduce((n,j)=>n+j.lines.filter(x=>x.account==='1100').reduce((a,x)=>a+x.debit-x.credit,0),0));
   await p.evaluate(([k,pid,doc])=>{applyPartnerAdvance(k,pid,doc,250,today());save();},[side,side==='in'?'c1':'s1',side==='in'?'i1':'b1']);
   const bankAfter=await p.evaluate(()=>S.journal.reduce((n,j)=>n+j.lines.filter(x=>x.account==='1100').reduce((a,x)=>a+x.debit-x.credit,0),0));
   check(bankBefore===bankAfter,word+': applying the advance later moves no money');
   // Hand split and part payment, double click, cash journal.
   await open(view);await party(name);await amount(200);
   await p.selectOption('#cpwJournal','CASH');
   check(await p.$eval('#cpwMethod',e=>e.value)==='Cash'&&(await p.$eval('#cpwBank',e=>e.textContent)).includes('Cash box'),word+': cash journal sets the method and shows the cash box');
   await p.selectOption('#cpwJournal','BANK');check((await p.$eval('#cpwBank',e=>e.textContent)).includes('SA0000000000000000000001'),word+': bank journal shows the company account from Settings');
   const boxes=await p.$$('#cpw tr[data-cpw] input[type=number]');await boxes[0].fill('50');await boxes[1].fill('120');
   await p.click('#cpw .od-tabs button:has-text("Journal items")');
   const preview=await p.$$eval('#cpw .od-tab-body tbody tr',r=>r.map(x=>x.textContent));
   check(preview.length===3&&preview.some(x=>x.startsWith(adv))&&preview.some(x=>x.startsWith(ctl)),word+': journal preview shows bank, control and advance lines');
   const before=(await state()).pay.length;await p.evaluate(()=>{cpwConfirm();cpwConfirm();});await p.waitForSelector('#cpw',{state:'detached'});
   s=await state();last=s.pay.at(-1);check(s.pay.length===before+1&&last.adv===30&&JSON.stringify(last.al.map(a=>a[1]))==='[50,120]'&&s.balanced,word+': hand split posts once, remainder is the advance');
   l=await lines(await p.evaluate(()=>S.payments.at(-1).no));
   const sum=rows=>JSON.stringify(Object.entries(rows.reduce((m,[a,d,c])=>(m[a]=(m[a]||0)+Math.round((d-c)*100),m),{})).sort());
  const want=side==='in'?[['1100',200,0],['1200',0,170],['2290',0,30]]:[['2000',170,0],['1450',30,0],['1100',0,200]];
   check(sum(l)===sum(want),word+': the posted entry has the accounts and amounts of the preview '+JSON.stringify(l));
   assert.equal(await flush(),null,'server accepted the split payment');
   // Slip attached to the confirmed payment, listed and kept through a reset.
   id=await p.evaluate(()=>S.payments.at(-1).id);
   await open(view);await party(name);await amount(10);
   await p.setInputFiles('#cpwFile',{name:'slip-'+side+'.pdf',mimeType:'application/pdf',buffer:fs.readFileSync(repo+'/tests/fixtures/files/timesheet.pdf')});
   await btn('Confirm');await p.waitForTimeout(4000);await p.waitForFunction(()=>(S.payAttachments||[]).some(a=>a.payId===S.payments.at(-1).id),null,{timeout:20000});
   assert.equal(await flush(),null,'server accepted the attached slip');
   check(true,word+': slip chosen in the window is saved with the payment');
   id=await p.evaluate(()=>S.payments.at(-1).id);
   await p.evaluate(id=>resetPaymentToDraft(id),id);
   check(await p.evaluate(()=>S.payAttachments.at(-1).payId===S.paymentDrafts.at(-1).id),word+': the slip stays with the draft after reset');
   await p.evaluate(([k])=>payDraftPost(k,S.paymentDrafts.at(-1).id),[side]);
   check(await p.evaluate(()=>S.payAttachments.at(-1).payId===S.payments.at(-1).id),word+': and returns to the payment when posted again');
   assert.equal(await flush(),null,'server accepted the slip move');
   // The confirmed record: steps, note, advance tax invoice number.
   await p.evaluate(([v,id])=>{avState(v).open=id;avState(v).tab='';render();},[view,await p.evaluate(()=>S.payments.at(-1).id)]);
   await p.fill('#pwNote','Checked with bank');await p.click('button:has-text("Log note")');
   check(await p.evaluate(()=>S.payments.at(-1).notes[0].text==='Checked with bank'),word+': a note is saved on the payment');
   if(side==='in'){await p.evaluate(()=>{avState('payin').open=S.payments.find(x=>x.kind==='in'&&x.advance>0).id;render();});await p.fill('#pwAdvNo','ADV-TAX-1');await p.click('button:has-text("Save number")');
    check(await p.evaluate(()=>S.payments.some(x=>x.advanceInvoiceNo==='ADV-TAX-1')),'Customer: the advance tax invoice number clears the reminder');}
   assert.equal(await flush(),null,'server accepted the note');
   // A party with no unpaid documents.
   await open(view);await party(side==='in'?'Sample Customer Two':'Sample Vendor Two');await amount(40);
   check((await p.$eval('#cpw .cpw-empty',e=>e.textContent)).includes('no unpaid'),word+': no unpaid documents, full advance is explained');
   await p.evaluate(()=>cpwClose());
  }
  // Find by number, as listed in the customer's payment breakdown.
  const find=async text=>{await p.fill('#cpwFind',text);await p.press('#cpwFind','Enter');return p.$eval('#cpw .cpw-find p',e=>e.textContent);};
  await open('payin');await party('Sample Customer One');await amount(500);
  await p.fill('#cpwFind','002');check(await p.locator('#cpw tr[data-cpw]:visible').count()===1,'Typing part of a number shows only that invoice');
  let msg=await find('002');
  check(msg.includes('INV-S-002'),'Found invoice replaces the automatic filling '+msg);
  check((await alloc())[0]===0&&(await alloc())[1]===380&&await p.locator('#cpw tr[data-cpw]:visible').count()===2,'Only the invoice from the breakdown is paid and the list is whole again');
  msg=await find('inv-s-001, INV-S-002 999');
  if(shots)await p.screenshot({path:path.join(shots,'find-en.png'),fullPage:true});
  check(msg.includes('INV-S-001')&&msg.includes('999')&&JSON.stringify(await alloc())==='[120,380]','Pasted numbers are added up to the amount; unknown ones are named '+msg);
  check((await find('INV-S-')).includes('Not found'),'A part that is not the end of a number adds nothing');
  await p.evaluate(()=>cpwClose());await open('payin');await party('Sample Customer One');
  await find('INV-S-001 INV-S-002');
  check(await p.$eval('#cpwAmount',e=>e.value)===String(await p.evaluate(()=>r2(openDocsFor('in','c1').reduce((n,d)=>n+d.out,0)))),'With no amount typed, the amount is the total of the found invoices');
  await p.evaluate(()=>cpwClose());await open('payin');await party('Sample Customer One');
  msg=await find('INV-S-002  1,380.00  450.5');
  check(msg==='Added: INV-S-002','Amounts pasted with the numbers are ignored '+msg);
  check((await find('01')).includes('INV-S-001'),'The last part of a number is enough, with or without leading zeros');
  await p.evaluate(()=>cpwClose());await open('payout');await party('Sample Vendor One');await amount(100);
  check((await find('BILL-S-002')).includes('BILL-S-002')&&JSON.stringify(await alloc())==='[0,100]','Vendor bills are found the same way');
  await p.evaluate(()=>cpwClose());
  // Payment request: typed number stored and kept on reset.
  await open('payout');await party('Sample Vendor One');await amount(15);await p.fill('#cpwRequest','PRF-2026-000007');
  await btn('Confirm');await p.waitForSelector('#cpw',{state:'detached'});
  check(await p.evaluate(()=>S.payments.at(-1).requestNo==='PRF-2026-000007'),'Vendor: payment request number is stored');
  await p.evaluate(()=>resetPaymentToDraft(S.payments.at(-1).id));
  check(await p.evaluate(()=>S.paymentDrafts.at(-1).requestNo==='PRF-2026-000007'),'Vendor: reset to draft keeps the request number');
  await p.evaluate(()=>{S.paymentDrafts.at(-1).memo='x';});
  // Switching the type on a new payment clears the party and allocation; leaving asks.
  await open('payin');await party('Sample Customer One');await amount(5);await p.check('#cpw input[name=cpwKind][value=out]');await p.waitForSelector('#cpw input[name=cpwKind][value=out]:checked');
  
  check(await p.$eval('#cpwParty',e=>e.value)===''&&await p.$eval('#cpwAmount',e=>e.value)==='5','Switching to Send clears the party but keeps the amount');
  await p.evaluate(()=>avGuard(()=>go('jrn','accounting')));
  check(await p.locator('button[data-g=save]').count()===1,'Leaving with unsaved changes asks first');
  await p.click('button[data-g=discard]');
  check(await p.locator('#cpw').count()===0&&await p.evaluate(()=>view==='jrn'&&!avDirty),'Discard leaves without saving');
  await open('payin');await p.evaluate(()=>go('jrn','accounting'));await p.evaluate(()=>go('payin','accounting'));
  check(await p.locator('#cpw').count()===0,'Returning to the menu shows the list, not an old empty window');
  await p.evaluate(()=>go('jrn','accounting'));await open('payin');await party('Sample Customer One');await amount(7);
  await p.getByRole('button',{name:'← Back'}).click();await p.waitForTimeout(300);
  check(await p.locator('button[data-g=save]').count()===1,'The ERP Back button asks before losing an unsaved payment');await p.click('button[data-g=discard]');await p.waitForTimeout(300);
  await p.evaluate(()=>go('jrn','accounting'));await p.evaluate(()=>go('payin','accounting'));
  check(await p.locator('#cpw').count()===0,'After discarding, the menu shows the list');
  // Locked period.
  await open('payin');await party('Sample Customer One');await amount(5);
  await p.evaluate(()=>{S.settings.lockDate=today();});
  let c=(await state()).je;await btn('Confirm');check((await p.$eval('#cpw .cpw-alert',e=>e.textContent)).length>0&&(await state()).je===c,'Locked period: refused, nothing posted');
  await p.evaluate(()=>{S.settings.lockDate='';cpwClose();});
  assert.equal(await flush(),null,'server accepted everything');
  const end=await state();check(end.balanced,'Ledger stays balanced');
  const soa=await p.evaluate(()=>{const bal=(a,p)=>r2(S.journal.reduce((n,j)=>n+j.lines.filter(l=>l.account===a&&l.partner===p).reduce((s,l)=>s+l.debit-l.credit,0),0));
   return {c:bal('1200','c1'),cdoc:r2(openDocsFor('in','c1').reduce((s,d)=>s+d.out,0)),s:-bal('2000','s1'),sdoc:r2(openDocsFor('out','s1').reduce((s,d)=>s+d.out,0))};});
  check(soa.c===soa.cdoc&&soa.s===soa.sdoc,'Party balances match the unpaid documents '+JSON.stringify(soa));
  // Without accounting write permission the window does not open.
  await p.evaluate(()=>{window.__w=window.__w||ERPAccess.can;ERPAccess.can=(u,m,a)=>m==='accounting'&&a==='write'?false:__w(u,m,a);avState('payin').creating=true;go('payin','accounting');render();});
  check(await p.locator('#cpw').count()===0,'No permission: no entry window');
  await p.evaluate(()=>{ERPAccess.can=__w;avState('payin').creating=false;});
  // Pictures: desktop, Arabic and phone.
  const shot=async name=>{if(shots)await p.screenshot({path:path.join(shots,name+'.png'),fullPage:true});};
  await open('payin');await party('Sample Customer One');await amount(900);await shot('in-en');
  await p.evaluate(()=>cpwClose());await open('payout');await party('Sample Vendor One');await amount(900);await shot('out-en');
  await p.evaluate(()=>{cpwClose();});
  await p.evaluate(()=>{avState('payin').open=S.payments.find(x=>x.kind==='in'&&x.advance>0).id;go('payin','accounting');render();});await shot('confirmed-en');
  await p.evaluate(()=>avState('payin').open='');
  await p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof cpwConfirm==='function');
  await open('payin');await party('Sample Customer One');await amount(900);
  check(await p.evaluate(()=>document.documentElement.dir==='rtl'&&document.querySelector('#cpw h1').textContent==='دفعة جديدة'),'Arabic: right to left with Arabic wording');await shot('in-ar');
  await p.setViewportSize({width:390,height:844});
  for(const [view,who,nm] of [['payin','Sample Customer One','phone-in-ar'],['payout','Sample Vendor One','phone-out-ar']]){
   await p.evaluate(()=>cpw&&cpwClose());await open(view);await party(who);await amount(900);
   check(await p.evaluate(()=>document.documentElement.scrollWidth<=390),view+': phone width without sideways scroll');
   check(await p.locator('#cpw .od-btns button:visible').count()===3,view+': all three buttons show on a phone');await shot(nm);}
  assert.deepEqual(errors,[],'page errors');check(true,'No page errors');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
