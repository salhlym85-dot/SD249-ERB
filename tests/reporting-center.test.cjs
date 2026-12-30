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
 seed.invSettings={...seed.invSettings,costGuard:'warn'}; // these checks are not about purchase cost (material-cost.test.cjs)
 seed.settings={...seed.settings,g1:{deliveredOnly:false,receivedOnly:false,allowDirectBill:true}};
 // Not a test of vendor bill files: the company control is off here (tests/vendor-bill-files covers it).
 seed.settings={...(seed.settings||{}),g1:{...(seed.settings?.g1||{}),billFileRequired:false}};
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

 const run=async(k,set={},act='view')=>{await p.evaluate(k=>{rcUi.per={};rcPick(k);},k);for(const [n,v] of Object.entries(set)){const el=p.locator(`#rcFilters [name=${n}]`);typeof v==='boolean'?await el.setChecked(v):n==='moves'||n==='sort'||n==='display'?await p.locator(`#rcFilters [name=${n}][value=${v}]`).check():n==='center'||n==='ptype'?await el.selectOption(v):await el.fill(v);}await p.locator(`#rcFilters button[value=${act}]`).click();};
 const kpis=()=>text('.rc-kpis'),errorsOf=()=>text('#rcFilters [role=alert]');

 // Menu: every report opens its window; "Reporting center" opens the list.
 await p.evaluate(()=>go('dash','accounting'));
 const reports=()=>p.locator('#nav .acc-nav-button',{hasText:'Reports'}).click();
 const menu=async k=>{await reports();await p.locator('.rc-home [data-report='+k+']').click();};
 for(const [l,k] of [['Trial Balance','tb'],['Profit and Loss','is'],['Balance Sheet','bs'],['General Ledger','gl'],['Partner Ledger','pl'],['Cash and Bank Book','cash'],['Journal Report','jr'],['VAT Summary','vatsum'],['Receivables Aging','ar'],['Payables Aging','ap'],['Equipment Utilisation','util'],['Comparative Statements','fincompare'],['Cash-flow Forecast','cashforecast']]){
  await menu(k);assert.equal(await p.evaluate(()=>rep.type),k,l);assert.equal(await p.locator('#rcFilters[role=dialog]').count(),1,l);await p.locator('#rcFilters footer button',{hasText:'Cancel'}).click();assert.equal(await p.locator('#rcFilters').count(),0);assert.equal(await p.locator('.rc-home').count(),1,'nothing was run: the list of reports');}
 await reports();assert.equal(await p.locator('.rc-open').count(),15);await p.locator('[data-report=soa]').click();await p.locator('#soaForm').waitFor();
 await p.evaluate(()=>{go('dash','accounting');go('tbw','accounting');});assert.deepEqual(await p.evaluate(()=>[view,rep.type]),['tbw','tb'],'the former address');assert.equal(await p.locator('#rcFilters .st-periods').count(),0,'one row of quick dates');const print=p.locator('#rcFilters button[value=print]');assert.deepEqual(await print.evaluate(b=>[getComputedStyle(b).color,getComputedStyle(b).backgroundColor]),['rgb(255, 255, 255)','rgb(11, 35, 66)']);
 console.log('PASS every report opens its filter window, list of reports');

 // Settings that cannot affect a report are greyed out (table 2.1 of the reports file).
 const NAMES=['moves','sort','display','from','to','center','initial','byPartner','compare'],on={tb:'moves display from to center initial byPartner compare',gl:NAMES.join(' ')+' accounts partners',is:'moves display from to center byPartner compare',bs:'moves display to center byPartner compare',pl:'moves sort from to center initial compare partners ptype',cash:NAMES.join(' '),vatsum:'moves from to center byPartner compare',jr:'moves sort from to center byPartner compare'};
 for(const [k,list] of Object.entries(on)){await p.evaluate(k=>{rcUi.per={};rcPick(k);},k);
  assert.equal(await p.evaluate(N=>{const f=document.getElementById('rcFilters');return [...N.filter(n=>{const e=[...f.querySelectorAll(`[name=${n}]`)];return e.length&&!e[0].matches(':disabled');}),...['accounts','partners'].filter(x=>f.querySelector(`[data-rw=${x}]`)),...(f.elements.ptype?['ptype']:[])].join(' ');},NAMES),list,k);
  assert.ok(await p.locator('[data-rw=journals] .rw-chip').count()>1);}
 assert.deepEqual(await p.evaluate(()=>{rcPick('gl');const s=rcState('gl');return [s.from,s.to,s.moves,s.sort,s.display,s.initial,s.byPartner,s.compare,s.journals];}),[await p.evaluate(()=>today().slice(0,4)+'-01-01'),await p.evaluate(()=>today().slice(0,4)+'-12-31'),'posted','date','movements',true,true,false,null]);
 assert.equal(await p.evaluate(()=>rcDefaults('tb').byPartner),false);
 if(OUT)await p.screenshot({path:path.join(OUT,'win-gl.png')});
 console.log('PASS windows follow the table, defaults');

 // Checks before running: dates and at least one journal; the window stays open with what was typed.
 await p.evaluate(()=>rcPick('is'));await p.locator('#rcFilters [name=from]').fill('2030-01-01');await p.locator('#rcFilters button[value=view]').click();
 assert.match(await errorsOf(),/start date is after the end date/);assert.equal(await p.locator('#rcFilters [name=from]').inputValue(),'2030-01-01');
 await p.locator('#rcFilters button',{hasText:'Reset Defaults'}).click();
 while(await p.locator('[data-rw=journals] .rw-chip button').count())await p.locator('[data-rw=journals] .rw-chip button').first().click();
 await p.locator('#rcFilters button[value=view]').click();assert.match(await errorsOf(),/at least one journal/);
 await p.keyboard.press('Escape');

 // Figures: every report agrees with the ledger and with the others.
 const L=await p.evaluate(()=>{const m=sums(null,today()),b=c=>balOf(m,c);return {ar:b('1200'),ap:b('2000'),out:b('2100'),inp:b('1300'),bank:r2(reconciliationAccounts().reduce((n,a)=>n+b(a.code),0)),parties:['c1','c2'].map(c=>foPartyLedgerBalance('cust',c,today())),sup:foPartyLedgerBalance('sup','s1',today())};});
 const model=(k,o={})=>p.evaluate(([k,o])=>{const r=rcReport(k,{...rcDefaults(k),...o});return {check:r.check,profit:r.profit,k:Object.fromEntries(r.kpis.map(x=>[x[0],x[2]/100])),rows:r.rows.map(x=>[x.k,...x.c])};},[k,o]);
 const near=(a,b)=>assert.ok(Math.abs(a-b)<0.005,a+' = '+b);
 await run('is');assert.match(await kpis(),/Income 12,000\.00 Expenses 3,000\.00 Net profit 9,000\.00/);if(OUT)await p.screenshot({path:path.join(OUT,'pl.png')});
 const tb=await model('tb'),bs=await model('bs'),is=await model('is'),pl=await model('pl'),cash=await model('cash'),vs=await model('vatsum'),jr=await model('jr');
 assert.ok(tb.check&&bs.check&&jr.check);near(tb.k['Closing debit'],tb.k['Closing credit']);assert.equal(bs.profit,is.profit);near(bs.k.Assets,bs.k.Liabilities+bs.k.Equity);
 near(pl.k['Due from customers'],L.ar);near(pl.k['Due from customers'],L.parties[0]+L.parties[1]);near(pl.k['Due to vendors'],L.sup);near(cash.k['Closing balance'],L.bank);near(vs.k['Net VAT payable'],L.out-L.inp);near(jr.k.Difference,0);
 await run('tb');assert.match(await kpis(),/Difference 0\.00/);assert.deepEqual(await p.locator('.rc-table th').allInnerTexts(),['Code','Account','Opening debit','Opening credit','Debit','Credit','Closing debit','Closing credit']);if(OUT)await p.screenshot({path:path.join(OUT,'tb.png')});
 for(const [d,n] of [['all',null],['nonzero',null]]){await run('tb',{display:d});}
 const rows=await p.locator('.rc-table tr').count();await run('tb',{display:'all'});assert.ok(await p.locator('.rc-table tr').count()>rows,'All lists every account');
 // A journal chip removed narrows the report and says so.
 await p.evaluate(()=>rcFilters());await p.locator('[data-rw=journals] .rw-chip',{hasText:'BILL'}).locator('button').click();await p.locator('#rcFilters button[value=view]').click();
 assert.match(await text('.rc-sub'),/Totals cover this selection only/);assert.doesNotMatch(await text('.rc-body'),/^2000 /m);
 console.log('PASS trial balance, statements, partner ledger, cash book, VAT summary and journals agree with the ledger');

 // Earlier year: profit restarts, opening balances and comparison; drafts only with all entries.
 await p.evaluate(()=>{const y=ReportEngine.yearBefore(today());S.journal.push({id:'JE-OLD',date:y,journal:'MISC',source:'JE',memo:'Last year sale',lines:[{account:'1100',debit:400,credit:0},{account:'4100',debit:0,credit:400}]});S.jeDrafts=[{id:'DRAFT-1',status:'draft',date:today(),memo:'Accrual draft',lines:[{account:'5200',debit:500,credit:0},{account:'2000',debit:0,credit:500}]}];});
 const is2=await model('is',{compare:true}),bs2=await model('bs',{compare:true}),tb2=await model('tb',{compare:true});
 assert.deepEqual(is2.rows.at(-1),['grand','','Net profit',900000,40000,860000,'2150.0%']);assert.ok(bs2.check&&tb2.check);
 assert.deepEqual(bs2.rows.find(r=>/Earlier years/.test(r[2])).slice(3,5),[40000,0]);assert.deepEqual(bs2.rows.find(r=>/This year/.test(r[2])).slice(3,5),[900000,40000]);
 assert.deepEqual(tb2.rows.find(r=>r[1]==='4100').slice(3,5),[0,0],'income starts again each year');assert.ok(tb2.rows.find(r=>/Earlier years/.test(r[2])));
 assert.equal((await model('is',{moves:'all'})).k.Expenses,3500);assert.equal((await model('is')).k.Expenses,3000);
 // Cost centers narrow the lines.
 await p.evaluate(()=>{S.costCenters=[{id:'cc1',code:'CC1',name:'Jubail'}];const j=S.journal.find(x=>x.source==='BILL'),i=j.lines.findIndex(l=>l.account==='5200');S.lineTags={[j.id+'|'+i]:{costCenter:'cc1',project:''}};});
 await run('is',{center:'cc1'});assert.match(await kpis(),/Income 0\.00 Expenses 3,000\.00/);assert.match(await text('.rc-sub'),/Cost center: Jubail/);
 await run('fincompare');assert.match(await text('.rc-body'),/Revenue 400\.00 12,000\.00 11,600\.00/,'a rise is a plus');
 await p.evaluate(()=>{S.journal=S.journal.filter(j=>j.id!=='JE-OLD');S.jeDrafts=[];S.lineTags={};S.costCenters=[];rcUi.per={};});
 console.log('PASS financial year, comparison, drafts and cost centers');

 // General ledger: chosen account, partner groups, search, exports, and the document behind an entry with Back.
 await p.evaluate(()=>{rcUi.per={};rcPick('gl');});await p.locator('[data-rw=accounts] select').selectOption('1200');await p.locator('#rcFilters button[value=view]').click();
 assert.equal(await p.locator('.rc-table .rc-head').count(),1);assert.equal(await p.locator('.rc-table .rc-partner').count(),2);
 const total=()=>p.evaluate(()=>{const t=[...document.querySelectorAll('.rc-table .rc-total .n')].map(x=>Number(x.textContent.replace(/,/g,''))),m=sums(rcState().from,rcState().to)['1200'];return t[0]===m.d&&t[1]===m.c&&t[2]===balOf(sums(null,rcState().to),'1200');});
 assert.ok(await total());if(OUT)await p.screenshot({path:path.join(OUT,'gl.png')});
 await p.locator('[data-rc-filters]').click();await p.locator('#rcFilters [name=q]').fill('coast');await p.locator('#rcFilters button[value=view]').click();
 assert.doesNotMatch(await text('.rc-body'),/Gulf Cranes/);assert.match(await text('.rc-body'),/Coast Logistics/);assert.ok(await total(),'a search does not change the balance');
 await p.locator('[data-rc-filters]').click();await p.locator('#rcFilters [name=q]').fill('');
 const [gx]=await Promise.all([p.waitForEvent('download'),p.locator('#rcFilters button[value=excel]').click()]);
 assert.match(gx.suggestedFilename(),/^General ledger .*\.xlsx$/);if(OUT)await gx.saveAs(path.join(OUT,'gl.xlsx'));
 assert.match(fs.readFileSync(await gx.path()).toString('utf8'),/General ledger[\s\S]*1200 ·[\s\S]*Gulf Cranes/);
 await ctx.addInitScript(()=>{window.print=()=>{window.printed=true;};});
 const [gp]=await Promise.all([ctx.waitForEvent('page'),p.locator('[data-rc-print]').click()]);await gp.waitForFunction(()=>window.printed);
 assert.match(await gp.locator('body').innerText(),/INV-[\s\S]*Gulf Cranes/);assert.equal(await gp.locator('td button').count(),0);
 if(OUT)await gp.pdf({path:path.join(OUT,'gl.pdf'),preferCSSPageSize:true,printBackground:true});await gp.close();
 await p.locator('.rc-table [data-entry^=INV]').first().click();assert.deepEqual(await p.evaluate(()=>[view,!!avState('inv').open]),['inv',true],'opens the invoice');
 await p.locator('[data-back]').click();assert.deepEqual(await p.evaluate(()=>[view,rep.type,rcState().accounts]),['rep','gl',['1200']]);assert.equal(await p.locator('.rc-table').count(),1,'back to the report as it was');
 await run('tb');await p.locator('.rc-table [data-account="4100"]').click();assert.deepEqual(await p.evaluate(()=>[rep.type,rcState().accounts]),['gl',['4100']]);await p.locator('[data-back]').click();assert.equal(await p.evaluate(()=>rep.type),'tb');
 await run('pl',{ptype:'vendor'});assert.match(await text('.rc-body'),/Site Fuel Supplies/);assert.doesNotMatch(await text('.rc-body'),/Gulf Cranes/);
 await p.evaluate(()=>{rcUi.per={};rcPick('pl');});await p.locator('[data-rw=partners] select').selectOption('c1');await p.locator('#rcFilters button[value=view]').click();if(OUT)await p.screenshot({path:path.join(OUT,'partner.png')});
 assert.match(await kpis(),/Due from customers 11,500\.00 Due to vendors 0\.00/);
 console.log('PASS general ledger, partner ledger, exports, documents and Back');

 // Receivables ageing by partner; Excel and PDF export.
 await p.evaluate(()=>rcPick('ar'));await p.locator('[data-rw=partners] select').selectOption('c1');await p.locator('#rcFilters button[value=view]').click();
 assert.match(await text('.rc-body'),/Gulf Cranes/);assert.doesNotMatch(await text('.rc-body'),/Coast Logistics/);
 const [dl]=await Promise.all([p.waitForEvent('download'),p.locator('[data-rc-excel]').click()]);
 assert.match(fs.readFileSync(await dl.path(),'utf8'),/Receivables ageing[\s\S]*Gulf Cranes/);
 const [pop]=await Promise.all([ctx.waitForEvent('page'),p.locator('[data-rc-print]').click()]);
 await pop.waitForLoadState();assert.match(await pop.locator('body').innerText(),/Receivables ageing/);await pop.close();
 // Statements of all customers in one PDF, each with its own pages.
 await p.evaluate(()=>soaOpen('cust',''));
 const [all]=await Promise.all([ctx.waitForEvent('page'),p.locator('[data-soa-pdf]').click()]);await all.waitForFunction(()=>window.printed);
 const st=await all.locator('body').innerText();assert.match(st,/Gulf Cranes[\s\S]*Coast Logistics/);if(OUT)await all.pdf({path:path.join(OUT,'soa-all.pdf'),preferCSSPageSize:true,printBackground:true});await all.close();
 console.log('PASS ageing, and all statements in one PDF');

 // VAT return keeps the existing 16-box form; Arabic and a phone.
 await p.evaluate(()=>rcPick('vat'));await p.locator('#vatPeriodForm').waitFor();
 await p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await p.reload();
 await p.waitForFunction(()=>document.documentElement.lang==='ar'&&window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await p.evaluate(()=>rcHome());assert.match(await text('.rc-home'),/ميزان المراجعة[\s\S]*دفتر الأطراف[\s\S]*ملخص الضريبة/);
 await p.setViewportSize({width:390,height:844});await p.evaluate(()=>rcPick('gl'));assert.match(await text('#rcFilters'),/كل القيود المرحّلة[\s\S]*كل مراكز التكلفة/);
 const box=await p.locator('#rcFilters').boundingBox();assert.ok(Math.abs(box.y+box.height-844)<2&&box.width===390,'bottom sheet');assert.equal(await p.locator('.rw-reset').isVisible(),false);
 if(OUT)await p.screenshot({path:path.join(OUT,'phone-ar.png')});
 for(const k of Object.keys(on)){await run(k,{compare:true});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1,k+' on a phone');}
 console.log('PASS VAT return form, Arabic and phone');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
