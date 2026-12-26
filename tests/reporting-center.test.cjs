'use strict';
/* Reporting center per the Developer Handover (Part B section 13): menu of 11 reports in three groups and quick report
   buttons; one filter card that shows only the filters each report uses; quick dates; start after end refused; journal,
   partner and account filters; drafts with "All entries"; display accounts; View, Export Excel, Export PDF. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'reporting-center-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:1000}}),p=await ctx.newPage();
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 try{
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'admin',name:'Finance Admin',password:'UI-test-Sumou-2026'},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30},{id:'c2',name:'Coast Logistics',terms:30}];
 seed.suppliers=[{id:'s1',name:'Site Fuel Supplies',terms:15,vatNo:'310000000000003'}];
 seed.items=[{id:'m1',code:'SA-MT-1',name:'Steel plate',type:'material',salesAccount:'4100',expenseAccount:'5200',unit:'EA',price:1000,cat:'S'}];
 seed.settings={...seed.settings,g1:{deliveredOnly:false,receivedOnly:false,allowDirectBill:true}};
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await p.evaluate(async()=>{
  const d0=today();
  createInvoice({direct:true,customerId:'c1',date:d0,lines:[{desc:'Steel plate',itemId:'m1',account:'4100',cat:'S',unit:'EA',qty:10,price:1000}]});
  const i2=createInvoice({direct:true,customerId:'c2',date:d0,lines:[{desc:'Steel plate',itemId:'m1',account:'4100',cat:'S',unit:'EA',qty:2,price:1000}]});
  createBill({direct:true,supplierId:'s1',date:d0,supplierInvNo:'SF-1',lines:[{desc:'Diesel',account:'5200',cat:'S',qty:1,price:3000}]});
  // Invoices are issued first; the receipt is a separate save.
  save();await new Promise(r=>setTimeout(r,300));await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});
  recordPartnerPayment('in',{partnerId:'c2',date:d0,amount:i2.total,journal:bankJournals()[0].code,['al_'+i2.id]:i2.total});
  save();await new Promise(r=>setTimeout(r,300));await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});
 });
 assert.equal(await p.evaluate(()=>ERPCloud.state.conflict?.error||null),null,'seed saved');
 const text=async sel=>(await p.locator(sel).innerText()).replace(/\s+/g,' ');

 // Menu of 11 reports in three groups, and the quick report buttons.
 await p.evaluate(()=>{rep.type='is';go('rep','accounting');});
 assert.equal(await p.locator('.rc-chip').count(),11);
 await p.locator('.rc-menu-btn').click();
 assert.match(await text('.rc-menu'),/Financial Trial balance Profit and loss Balance sheet Ledgers and ageing General ledger Receivables ageing Payables ageing Statement of accounts Tax and operations VAT return Equipment utilisation Comparative statements Cash-flow forecast/);
 await p.locator('.rc-menu button',{hasText:'Trial balance'}).click();
 assert.equal(await p.evaluate(()=>rep.type),'tb');
 console.log('PASS reporting center menu and quick report buttons');

 // Each report shows only its filters (package table).
 const shown=async()=>p.evaluate(()=>({moves:!!document.querySelector('#rcFilters [name=moves]'),display:!!document.querySelector('#rcFilters [name=display]'),from:!!document.querySelector('#rcFilters [name=from]'),initial:!!document.querySelector('#rcFilters [name=initial]'),journals:!!document.querySelector('[data-ms=journals]'),accounts:!!document.querySelector('[data-ms=accounts]'),partners:!!document.querySelector('[data-ms=partners]')}));
 assert.deepEqual(await shown(),{moves:true,display:true,from:true,initial:false,journals:true,accounts:false,partners:false},'trial balance');
 await p.locator('.rc-chip',{hasText:'General ledger'}).click();
 assert.deepEqual(await shown(),{moves:true,display:true,from:true,initial:true,journals:true,accounts:true,partners:true},'general ledger');
 await p.locator('.rc-chip',{hasText:'Receivables ageing'}).click();
 assert.deepEqual(await shown(),{moves:true,display:false,from:false,initial:false,journals:true,accounts:false,partners:true},'receivables ageing: as of');
 await p.locator('.rc-chip',{hasText:'Equipment utilisation'}).click();
 assert.deepEqual(await shown(),{moves:false,display:false,from:true,initial:false,journals:false,accounts:false,partners:false},'equipment utilisation');
 console.log('PASS each report shows only the filters it uses');

 // Profit and loss: figures from the ledger, quick dates, start after end refused.
 await p.locator('.rc-chip',{hasText:'Profit and loss'}).click();
 await p.locator('.rc-quick button',{hasText:'Year to date'}).click();await p.locator('#rcFilters button[value=view]').click();
 assert.match(await text('.rc-kpis'),/Revenue 12,000\.00 Expenses 3,000\.00 Net profit 9,000\.00/);
 assert.match(await text('.rc-tiles'),/Action Viewing report Date range .* Target moves Posted entries only Display accounts All Journals All journals/);
 if(OUT)await p.screenshot({path:path.join(OUT,'rc-pl.png'),fullPage:true});
 await p.locator('#rcFilters [name=from]').fill('2030-01-01');await p.locator('#rcFilters button[value=view]').click();
 assert.match(await text('#rcFilters [role=alert]'),/start date is after the end date/);
 assert.match(await text('.rc-kpis'),/Net profit 9,000\.00/,'nothing ran');
 console.log('PASS profit and loss figures, quick dates and date check');

 // Trial balance: balanced; journal filter shows the note; "All" lists zero accounts.
 await p.locator('.rc-chip',{hasText:'Trial balance'}).click();await p.locator('#rcFilters button[value=view]').click();
 assert.match(await text('.rc-kpis'),/Difference 0\.00/);
 const rowsAll=await p.locator('.rc-body tr').count();
 await p.locator('#rcFilters input[name=display][value=nonzero]').check();await p.locator('#rcFilters button[value=view]').click();
 const rowsNonZero=await p.locator('.rc-body tr').count();
 assert.ok(rowsAll>rowsNonZero,'All lists accounts without balance');
 await p.locator('[data-ms=journals]').first().evaluate(x=>x.closest('details').open=true);
 await p.locator('.rc-ms input[type=search]').first().fill('bank');
 await p.locator('[data-ms=journals][value=BANK]').check();await p.locator('#rcFilters button[value=view]').click();
 assert.match(await text('.rc-result'),/totals are not compared with the ledger/);
 assert.match(await text('.rc-tiles'),/Journals BANK/);
 console.log('PASS trial balance, display accounts and journal filter');

 // Drafts are included only with "All entries".
 await p.evaluate(()=>{S.jeDrafts=[...(S.jeDrafts||[]),{id:'DRAFT-1',status:'draft',date:today(),memo:'Accrual draft',lines:[{account:'5200',debit:500,credit:0},{account:'2000',debit:0,credit:500}]}];});
 await p.locator('.rc-chip',{hasText:'Profit and loss'}).click();
 await p.locator('#rcFilters [name=from]').fill(await p.evaluate(()=>stPeriod('ytd')[0]));await p.locator('#rcFilters button[value=view]').click();
 assert.match(await text('.rc-kpis'),/Expenses 3,000\.00/);
 await p.locator('#rcFilters input[name=moves][value=all]').check();await p.locator('#rcFilters button[value=view]').click();
 assert.match(await text('.rc-kpis'),/Expenses 3,500\.00 Net profit 8,500\.00/);
 await p.evaluate(()=>{S.jeDrafts=S.jeDrafts.filter(d=>d.id!=='DRAFT-1');});
 console.log('PASS drafts only with all entries');

 // General ledger: chosen accounts; partners; initial balances.
 await p.locator('.rc-chip',{hasText:'General ledger'}).click();
 await p.locator('[data-ms=accounts]').first().evaluate(x=>x.closest('details').open=true);
 await p.locator('[data-ms=accounts][value="1200"]').check();await p.locator('#rcFilters button[value=view]').click();
 assert.equal(await p.locator('.rc-body .rc-acc').count(),1);assert.match(await text('.rc-body .rc-acc'),/1200/);
 // One continuous table: totals and closing balance as in the ledger; search narrows the lines, not the balance.
 const gl=()=>p.evaluate(()=>{const n=x=>Number(x.textContent.replace(/,/g,'')),t=[...document.querySelectorAll('.rc-acc-total')].map(r=>[...r.querySelectorAll('.n')].map(n)),m=sums(rcState().from,rcState().to)['1200'],all=sums(null,rcState().to);
  return document.querySelectorAll('[data-rc-gl]').length===1&&t[0][0]===m.d&&t[0][1]===m.c&&t[0][2]===balOf(all,'1200');});
 assert.ok(await gl());assert.match(await text('.rc-body'),/Gulf Cranes/);
 await p.locator('#rcFilters [name=q]').fill('coast');await p.locator('#rcFilters button[value=view]').click();
 assert.doesNotMatch(await text('.rc-body'),/Gulf Cranes/);assert.match(await text('.rc-body'),/Coast Logistics/);assert.ok(await gl());
 await p.locator('#rcFilters [name=q]').fill('');await p.locator('#rcFilters button[value=view]').click();
 // Export Excel and Export PDF of the ledger.
 const [gx]=await Promise.all([p.waitForEvent('download'),p.locator('#rcFilters button[value=excel]').click()]);
 assert.match(gx.suggestedFilename(),/^General ledger .*\.xlsx$/);if(OUT)await gx.saveAs(path.join(OUT,'gl.xlsx'));
 assert.match(fs.readFileSync(await gx.path()).toString('utf8'),/General ledger[\s\S]*1200 ·[\s\S]*Gulf Cranes/);
 if(OUT)await p.screenshot({path:path.join(OUT,'gl.png'),fullPage:true});
 await ctx.addInitScript(()=>{window.print=()=>{window.printed=true;};});
 const [gp]=await Promise.all([ctx.waitForEvent('page'),p.locator('#rcFilters button[value=print]').click()]);await gp.waitForFunction(()=>window.printed);
 assert.match(await gp.locator('body').innerText(),/INV-[\s\S]*Gulf Cranes/,'entry numbers stay in the PDF');assert.equal(await gp.locator('td button').count(),0);
 if(OUT)await gp.pdf({path:path.join(OUT,'gl.pdf'),preferCSSPageSize:true,printBackground:true});await gp.close();
 // The ledger is only under Reports; the former addresses and amounts in other reports open it.
 assert.deepEqual(await p.evaluate(()=>ACC_MENU.flatMap(m=>[m.l===undefined?[]:[[m.k,m.l]],(m.items||[]).map(i=>[m.k,i.l])].flat()).filter(x=>/general ledger$/i.test(x[1]||''))),[['rep','General Ledger']]);
 await p.evaluate(()=>go('gll','accounting'));assert.equal(await p.locator('.rc-chip.on').innerText(),'General ledger');
 await p.locator('.rc-chip',{hasText:'Trial balance'}).click();assert.equal(await p.evaluate(()=>rep.type+view),'tbrep');
 await p.evaluate(()=>rptDrill('4100'));assert.match(await text('.rc-body .rc-acc'),/4100/);
 await p.evaluate(()=>rcReset());
 await p.locator('[data-ms=partners]').first().evaluate(x=>x.closest('details').open=true);
 await p.locator('[data-ms=partners][value=c1]').check();await p.locator('#rcFilters button[value=view]').click();
 assert.match(await text('.rc-tiles'),/Partners Gulf Cranes/);
 console.log('PASS general ledger by account and partner');

 // Receivables ageing by partner; Excel and PDF export.
 await p.locator('.rc-chip',{hasText:'Receivables ageing'}).click();
 await p.locator('[data-ms=partners]').first().evaluate(x=>x.closest('details').open=true);
 await p.locator('[data-ms=partners][value=c1]').check();await p.locator('#rcFilters button[value=view]').click();
 assert.match(await text('.rc-body'),/Gulf Cranes/);assert.doesNotMatch(await text('.rc-body'),/Coast Logistics/);
 const [dl]=await Promise.all([p.waitForEvent('download'),p.locator('#rcFilters button[value=excel]').click()]);
 assert.match(fs.readFileSync(await dl.path(),'utf8'),/Receivables ageing[\s\S]*Gulf Cranes/);
 const [pop]=await Promise.all([ctx.waitForEvent('page'),p.locator('#rcFilters button[value=print]').click()]);
 await pop.waitForLoadState();assert.match(await pop.locator('body').innerText(),/Receivables ageing/);await pop.close();
 console.log('PASS receivables ageing by partner, Excel and PDF');

 // VAT return keeps the existing 16-box form; Arabic.
 await p.locator('.rc-chip',{hasText:'VAT return'}).click();await p.locator('#vatPeriodForm').waitFor();
 await p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await p.reload();
 await p.waitForFunction(()=>document.documentElement.lang==='ar'&&window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await p.evaluate(()=>{rep.type='is';go('rep','accounting');});
 assert.match(await text('.rc-chips'),/مركز التقارير[\s\S]*ميزان المراجعة[\s\S]*الأرباح والخسائر/);
 assert.match(await text('#rcFilters'),/القيود المرحّلة فقط[\s\S]*السنة حتى تاريخه/);
 if(OUT)await p.screenshot({path:path.join(OUT,'rc-ar.png'),fullPage:true});
 console.log('PASS VAT return form and Arabic');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
