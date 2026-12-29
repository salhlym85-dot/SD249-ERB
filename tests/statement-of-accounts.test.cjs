'use strict';
/* Statement of accounts, receivable and payable (owner's specification, 26 Dec 2026): the samples and acceptance tests of the
   specification, the balance against the ledger for every kind of posting, and the screen under Accounting › Reports. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'soa-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const {PDFDocument}=require('pdf-lib');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH}),errors=[];
 const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:1000}}),p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 const flush=()=>p.evaluate(async()=>{save();await new Promise(r=>setTimeout(r,300));await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});return ERPCloud.state.conflict?.error||null;});
 const doc=async html=>{const q=await ctx.newPage();await q.setContent(html);await q.evaluate(()=>document.fonts.ready);return q;};
 try{
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'admin',name:'Admin',password:'UI-test-Sumou-2026'},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Al Awael General Contracting Company Ltd.',vatNo:'314858206100003',crn:'7007623759',street:'7681 Prince Fahd Street',city:'Al Khobar',postal:'34425'};
  seed.customers=[{id:'c1',name:'Gulf Cranes',nameAr:'رافعات الخليج',terms:30,vatNo:'310000000000003',crn:'2050000000',attention:'Accounts',address:'Dammam'},{id:'c2',name:'Coast Logistics',terms:30},{id:'c3',name:'No Activity Co',terms:30}];
  seed.suppliers=[{id:'s1',name:'Site Fuel Supplies',terms:15,vatNo:'310000000000003'}];
  seed.settings={...seed.settings,g1:{deliveredOnly:false,receivedOnly:false,allowDirectBill:true}};
  // Not a test of vendor bill files: the company control is off here (tests/vendor-bill-files covers it).
  seed.settings={...(seed.settings||{}),g1:{...(seed.settings?.g1||{}),billFileRequired:false}};
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');

  /* ---- acceptance tests 1, 2, 8, 9 and 10 of the specification ---- */
  const T=(date,type,reference,amount,dueDate)=>({date,type,reference,amount,dueDate}),customer={nameEn:'[Customer]',vat:'[VAT]',cr:'[CR]'};
  const all={mode:'all',from:'2023-01-01',to:'2023-12-31',openingBalance:91250,ledgerBalance:-91250,customer,transactions:[
   T('2023-01-17','payment','007',91250),T('2023-01-27','invoice','008',91250,'2023-01-27'),T('2023-02-02','payment','008',91250),T('2023-02-28','invoice','009',91250,'2023-02-28'),
   T('2023-03-03','payment','009',91250),T('2023-03-31','invoice','010',102169.92,'2023-03-31'),T('2023-04-11','payment','010',102169.92),T('2023-04-30','invoice','011',91250,'2023-04-30'),
   T('2023-05-11','payment','011',91250),T('2023-06-07','payment','',91250)]};
  const open={mode:'outstanding',from:'2023-01-01',to:'2023-12-31',ledgerBalance:243750,customer,openInvoices:[
   {date:'2023-08-31',reference:'015',dueDate:'2023-09-30',amount:91250,paid:40000},{date:'2023-10-31',reference:'017',dueDate:'2023-11-30',amount:102500,paid:0},{date:'2023-12-10',reference:'019',dueDate:'2024-01-09',amount:115000,paid:25000}]};
  const html=d=>p.evaluate(d=>SumouSoaLandscape.html({...d,seller:soaSeller()}),d);
  let q=await doc(await html(all)),text=(await q.locator('#soa').innerText()).replace(/\s+/g,' ');
  assert.equal(await q.locator('.sl-page').count(),1);assert.match(text,/SAR 375,919\.92/);assert.match(text,/SAR 558,419\.92/);assert.match(text,/SAR -91,250\.00/);assert.match(text,/in excess payments/);assert.match(text,/Invoice 008/);assert.match(text,/Payment Received/);assert.equal(await q.locator('.sl-age').count(),0,'ageing is off unless chosen');
  assert.doesNotMatch(text,/314858206100003|Prince Fahd|IBAN/,'no Sumou VAT number, address or bank');
  assert.ok(await q.evaluate(()=>[400,500,700].every(w=>document.fonts.check(w+" 13px 'Noto Sans Arabic'",'ا')&&document.fonts.check(w+' 13px Roboto','A'))));
  const pdf=await PDFDocument.load(await q.pdf({preferCSSPageSize:true,printBackground:true})),size=pdf.getPage(0).getSize();
  assert.equal(pdf.getPageCount(),1);assert.ok(size.width>size.height,'A4 landscape');await q.close();
  q=await doc(await html(open));text=(await q.locator('#soa').innerText()).replace(/\s+/g,' ');
  assert.match(text,/92 days overdue/);assert.match(text,/SAR 308,750\.00/);assert.match(text,/SAR 243,750\.00/);assert.doesNotMatch(text,/Amount Paid|Credit/);assert.match(text,/51,250\.00/);await q.close();
  await assert.rejects(html({...all,ledgerBalance:1}),/does not match the customer ledger/);
  const many={...all,openingBalance:0,ledgerBalance:3000,transactions:Array.from({length:30},(_,i)=>T('2023-02-'+String(i%28+1).padStart(2,'0'),'invoice','N'+i,100,'2023-03-01'))};
  q=await doc(await html(many));assert.equal(await q.locator('.sl-page').count(),3);
  const carry=await q.locator('.sl-carry td:last-child').allInnerTexts();assert.equal(carry.length,4);assert.equal(carry[0],carry[1]);assert.equal(carry[2],carry[3]);
  assert.ok(await q.evaluate(()=>[...document.querySelectorAll('.sl-page')].every(x=>x.scrollHeight<=x.clientHeight+1)),'nothing cut');
  assert.equal((await PDFDocument.load(await q.pdf({preferCSSPageSize:true,printBackground:true}))).getPageCount(),3);await q.close();
  q=await doc(await html({...open,openInvoices:[],ledgerBalance:0}));assert.match(await q.locator('#soa').innerText(),/No outstanding invoices/);await q.close();

  /* ---- every kind of posting: both options tie to the ledger (acceptance tests 3 to 7) ---- */
  const tie=label=>p.evaluate(label=>{const from=S.fyStart,to=today(),ledger=foPartyLedgerBalance('cust','c1',to);
   const a=SumouSoaLandscape.calculate(soaLandscapeData('cust','c1','all',from,to)),o=SumouSoaLandscape.calculate(soaLandscapeData('cust','c1','outstanding','',to));
   if(a.balance!==Math.round(ledger*100)||o.balance!==a.balance)throw Error(label+': '+a.balance+' / '+o.balance+' / ledger '+ledger);return ledger;},label);
  await p.evaluate(()=>{window.L=price=>[{desc:'Crane hire',account:'4000',cat:'S',unit:'EA',qty:1,price}];
   window.i1=createInvoice({direct:true,customerId:'c1',date:today(),lines:L(1000)}).id;window.i2=createInvoice({direct:true,customerId:'c1',date:today(),lines:L(500)}).id;window.i3=createInvoice({direct:true,customerId:'c1',date:today(),retPct:10,lines:L(200)}).id;});
  assert.equal(await tie('invoices'),1955);assert.equal(await flush(),null);
  await p.evaluate(()=>receivePayment(i1,{amount:1300,date:today(),account:'1100'}));assert.equal(await tie('receipt with an excess of 150'),655);assert.equal(await flush(),null);
  await p.evaluate(()=>applyPartnerAdvance('in','c1',i2,150,today()));assert.equal(await tie('advance applied, counted once'),655);
  assert.deepEqual(await p.evaluate(()=>soaLandscapeData('cust','c1','outstanding','',today()).openInvoices.map(i=>[i.amount,i.paid])),[[575,150],[230,0]],'paid invoice left out, part-paid shown in full');
  await p.evaluate(()=>recordPartnerPayment('in',{partnerId:'c1',date:today(),amount:1000,journal:bankJournals()[0].code,['al_'+i2]:425}));assert.equal(await tie('excess on the Payments screen'),-345);assert.equal(await flush(),null);
  await p.evaluate(()=>refundPartnerAdvance('in','c1',100,today(),'1100'));assert.equal(await tie('advance refund'),-245);
  assert.match(await p.evaluate(()=>JSON.stringify(SumouSoaLandscape.calculate(soaLandscapeData('cust','c1','outstanding','',today())).rows)),/Unapplied Payments/);
  await p.evaluate(()=>{createCreditNote(i2,'Test');refundCredit(i2,{amount:575,date:today(),account:'1100'});});assert.equal(await tie('credit note on a paid invoice, refunded'),-245);
  await p.evaluate(()=>receivePayment(i3,{amount:23,date:today(),account:'1100',kind:'ret'}));await tie('retention released');
  await p.evaluate(()=>post(today(),'Opening balance',[{account:'1200',debit:5000,partner:'c1'},{account:'3000',credit:5000}],'JE'));
  await tie('opening balance entered by journal');
  assert.equal(await p.evaluate(()=>SumouSoaLandscape.calculate(soaLandscapeData('cust','c1','outstanding','',today())).adjust),500000);
  assert.equal(await flush(),null,'accepted by the server');
  // An invoice from before "From" is still listed when it is unpaid; the period then opens with it.
  await p.evaluate(()=>{const d=addDays(today(),-40);window.i4=createInvoice({direct:true,customerId:'c1',date:d,lines:L(300)}).id;});await tie('older invoice');
  assert.ok(await p.evaluate(()=>{const from=addDays(today(),-5),d=soaLandscapeData('cust','c1','all',from,today());return d.openingBalance===345&&!d.transactions.some(t=>t.reference===i4)&&soaLandscapeData('cust','c1','outstanding',from,today()).openInvoices.some(i=>i.reference===i4);}));
  // Balance on an earlier date.
  assert.ok(await p.evaluate(()=>{const to=addDays(today(),-1);return SumouSoaLandscape.calculate(soaLandscapeData('cust','c1','outstanding','',to)).balance===34500;}));
  // Supplier statements: an advance counts once there too.
  assert.deepEqual(await p.evaluate(()=>{const bl=createBill({direct:true,supplierId:'s1',date:today(),supplierInvNo:'SF-1',lines:[{desc:'Diesel',account:'5200',cat:'S',qty:1,price:1000}]});
   recordPartnerPayment('out',{partnerId:'s1',date:today(),amount:400,journal:bankJournals()[0].code,...{}});const one=foPartySubledgerBalance('sup','s1',today());
   recordPartnerPayment('out',{partnerId:'s1',date:today(),amount:1000,journal:bankJournals()[0].code});const bill2=createBill({direct:true,supplierId:'s1',date:today(),supplierInvNo:'SF-2',lines:[{desc:'Diesel',account:'5200',cat:'S',qty:1,price:500}]});
   applyPartnerAdvance('out','s1',(bill2||S.bills.at(-1)).id,250,today());return [one,foPartySubledgerBalance('sup','s1',today()),foPartyLedgerBalance('sup','s1',today())];}),[750,325,325]);

  // Payable: both options tie to the ledger after bills, a part payment, an advance, its use, its refund and a journal.
  const supplier=await p.evaluate(()=>{recordPartnerPayment('out',{partnerId:'s1',date:today(),amount:425,journal:bankJournals()[0].code});refundPartnerAdvance('out','s1',50,today(),'1100');post(today(),'Supplier opening balance',[{account:'3000',debit:80},{account:'2000',credit:80,partner:'s1'}],'JE');
   const bills=createBill({direct:true,supplierId:'s1',date:addDays(today(),-40),supplierInvNo:'SF-0',lines:[{desc:'Diesel',account:'5200',cat:'S',qty:1,price:200}]});
   const ledger=foPartyLedgerBalance('sup','s1',today()),a=SumouSoaLandscape.calculate(soaLandscapeData('sup','s1','all',S.fyStart,today())),d=soaLandscapeData('sup','s1','outstanding','',today(),true),o=SumouSoaLandscape.calculate(d),ages=SumouSoaLandscape.ages(d,o);
   return {ledger,all:a.balance/100,open:o.balance/100,ages:ages.slice(0,-1).reduce((n,x)=>n+x[2],0)/100,overdue:ages[1][2]/100,refs:d.openInvoices.map(i=>i.reference)};});
  assert.deepEqual([supplier.all,supplier.open,supplier.ages],[supplier.ledger,supplier.ledger,supplier.ledger],'payable ties to the ledger');
  assert.equal(supplier.ledger,325-425+50+80+230);assert.equal(supplier.overdue,230);assert.ok(supplier.refs.includes('SF-0'),"the supplier's own bill number");

  /* ---- the screen: Accounting › Reports › Statement of accounts ---- */
  assert.equal(await flush(),null);
  assert.ok(await p.evaluate(()=>RC_LIST.some(r=>r[0]==='soa')&&ACC_MENU.find(m=>m.k==='rep').js==='rcHome()'&&!ACC_MENU.some(m=>m.k==='trx')&&!ACC_MENU.filter(m=>m.k==='cust'||m.k==='vend').some(m=>m.items.some(i=>/statement/i.test(i.l||'')))));
  await p.evaluate(()=>{stm={kind:'cust',id:'',from:S.fyStart,to:today()};soaOpen();});
  assert.equal(await p.locator('.rc-head h2').innerText(),'Statement of accounts');
  assert.equal(await p.locator('[data-soa-pdf]').innerText(),'Print all (PDF)','without a customer: every statement in one PDF');
  assert.match(await p.locator('[data-soa-list]').innerText(),/Gulf Cranes/);assert.doesNotMatch(await p.locator('[data-soa-list]').innerText(),/No Activity/);
  assert.ok(await p.evaluate(()=>statementModel({id:'',from:'',to:today(),only:true}).every(x=>r2(x.age.slice(1,-1).reduce((n,v)=>n+v,0))===x.age.at(-1)&&x.age.at(-1)===foPartyLedgerBalance('cust',x.p.id,today()))),'the ageing row adds up to the ledger balance');
  if(OUT)await p.screenshot({path:path.join(OUT,'soa-customers.png')});
  await p.locator('[data-soa-list] button').first().click();
  // View is a page of the ERP, not the A4 document.
  const view=p.locator('[data-soa-view]');await view.waitFor();assert.equal(await p.locator('#app iframe').count(),0);
  assert.match(await view.innerText(),/Gulf Cranes[\s\S]*Accounts[\s\S]*Dammam[\s\S]*310000000000003[\s\S]*2050000000/);
  const same=()=>p.evaluate(()=>{const s=soaState(),c=SumouSoaLandscape.calculate(soaCurrent()),rows=[...document.querySelectorAll('[data-soa-rows] tbody tr')],last=r=>r.lastElementChild.textContent.replace(/[^\d.-]/g,'');
   return rows.length===c.rows.length+(c.open?1:2)&&Number(last(rows.at(-1)))===foPartyLedgerBalance(s.kind,s.id,s.to)&&c.rows.every((x,i)=>Number(last(rows[i+(c.open?0:1)]))===x.run/100);});
  assert.ok(await same(),'the rows and balance on the screen');
  if(OUT)await p.screenshot({path:path.join(OUT,'soa-all.png'),fullPage:true});
  await p.locator('#soaForm [name=show]').selectOption('outstanding');assert.equal(await p.locator('#soaForm [name=from]').count(),0,'From is hidden');
  assert.match(await view.innerText(),/Outstanding invoices as at/);assert.equal(await p.locator('[data-soa-rows] th').count(),5,'no Credit column');assert.ok(await same());
  await p.locator('[data-soa-show]').click();assert.ok(await same(),'View');
  if(OUT)await p.screenshot({path:path.join(OUT,'soa-outstanding.png'),fullPage:true});
  // Export Excel: the statement on the screen.
  const [file]=await Promise.all([p.waitForEvent('download'),p.locator('[data-soa-excel]').click()]);assert.match(file.suggestedFilename(),/^Statement of Accounts - Gulf Cranes - .*\.xlsx$/);
  if(OUT)await file.saveAs(path.join(OUT,'soa.xlsx'));
  const sheet=fs.readFileSync(await file.path()).toString('utf8');assert.match(sheet,/Balance Due[\s\S]*Unapplied Payments/);assert.match(sheet,/<v>5077<\/v>/);
  await ctx.addInitScript(()=>{window.print=()=>{window.printed=true;};});
  const [w]=await Promise.all([ctx.waitForEvent('page'),p.locator('[data-soa-pdf]').click()]);await w.locator('.sl-page').first().waitFor();
  assert.equal(await w.locator('.sl-due').count(),1,'Export PDF opens the A4 statement');await w.waitForFunction(()=>window.printed);await w.close();
  // A difference from the ledger: a message, and nothing prints.
  await p.evaluate(()=>{window.keepLedger=foPartyLedgerBalance;foPartyLedgerBalance=()=>999999;render();});
  await p.locator('[data-soa-error]').waitFor();const pages=ctx.pages().length;await p.locator('[data-soa-pdf]').click();await p.waitForTimeout(300);assert.equal(ctx.pages().length,pages);
  await p.evaluate(()=>{foPartyLedgerBalance=keepLedger;render();});
  // The old route opens the same report.
  await p.evaluate(()=>{stm={...stm,kind:'cust'};go('stm','accounting');});assert.equal(await p.locator('#soaForm').count(),1);
  // Ageing is a tick: on the screen, in Excel and in the PDF.
  assert.equal(await p.locator('[data-soa-ageing]').count(),0);await p.locator('#soaForm [name=ageing]').check();
  const aged=async()=>p.evaluate(()=>{const v=[...document.querySelectorAll('[data-soa-ageing] tbody td')].map(x=>Number(x.textContent.replace(/,/g,''))),s=soaState();return v.length>5&&r2(v.slice(0,-1).reduce((a,b)=>a+b,0))===v.at(-1)&&v.at(-1)===foPartyLedgerBalance(s.kind,s.id,s.to);});
  assert.ok(await aged());
  // Payable: the supplier list, then a statement with bills in Credit.
  await p.locator('#soaForm [name=kind]').selectOption('sup');assert.equal(await p.locator('#soaForm [name=id]').inputValue(),'','the customer is cleared');
  assert.match(await p.locator('[data-soa-list]').innerText(),/Supplier[\s\S]*Site Fuel Supplies/);await p.locator('[data-soa-list] button').first().click();
  assert.ok(await aged(),'ageing stays chosen');await p.locator('#soaForm [name=show]').selectOption('all');
  assert.ok(await same());assert.match(await view.innerText(),/Payment Made/);
  const billRow=await p.locator('[data-soa-rows] tbody tr',{hasText:'SF-1 -'}).locator('td').allInnerTexts();assert.deepEqual(billRow.slice(3,5),['','1,150.00'],'a bill is in Credit');
  if(OUT)await p.screenshot({path:path.join(OUT,'soa-payable.png'),fullPage:true});
  const [w2]=await Promise.all([ctx.waitForEvent('page'),p.locator('[data-soa-pdf]').click()]);await w2.waitForFunction(()=>window.printed);
  assert.match(await w2.locator('.sl-cust').innerText(),/SUPPLIER[\s\S]*Site Fuel Supplies/);assert.equal(await w2.locator('.sl-age').count(),1);
  if(OUT)await w2.pdf({path:path.join(OUT,'soa-payable.pdf'),preferCSSPageSize:true,printBackground:true});await w2.close();
  const [f2]=await Promise.all([p.waitForEvent('download'),p.locator('[data-soa-excel]').click()]);assert.match(fs.readFileSync(await f2.path()).toString('utf8'),/Supplier[\s\S]*Ageing[\s\S]*61-90 days/);
  await p.locator('#soaForm [name=id]').selectOption('');const [f3]=await Promise.all([p.waitForEvent('download'),p.locator('[data-soa-excel]').click()]);assert.equal(f3.suggestedFilename(),'Supplier-statements.xlsx');
  // Letters, and back.
  await p.locator('#soaForm button',{hasText:'Letters'}).click();assert.equal(await p.locator('#app textarea[name=body]').count(),1);await p.locator('.pagehead button').first().click();assert.equal(await p.locator('#soaForm').count(),1);
  assert.deepEqual(errors,[]);
  console.log('PASS statement of accounts: samples, ledger ties, pages, report screen');
 }finally{await b.close();server.close();}
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
