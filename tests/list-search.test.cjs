'use strict';
/* One search bar for every list (owner, 29 Dec 2026): search, Filters, Group By, Favorites. Isolated server. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),shots=process.env.SHOTS||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'list-search-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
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
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof lsBar==='function');
  const flush=()=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
  // Sample invoices and bills, posted with the ERP's own entry function.
  await p.evaluate(()=>{atomicRun(()=>{const d=(n)=>{const x=new Date(today()+'T00:00:00Z');x.setUTCDate(x.getUTCDate()-n);return x.toISOString().slice(0,10);};
   const inv=(id,cust,no,age,total)=>{const je=post(d(age),'Invoice '+no,[{account:'1200',debit:total,credit:0,partner:cust},{account:'4111',debit:0,credit:total}],'INV');S.invoices.push({id,no,customerId:cust,date:d(age),due:d(age-30),total,ret:0,paidTrade:0,paidRet:0,payments:[],jeId:je.id,lines:[]});};
   const bill=(id,sup,no,age,total)=>{const je=post(d(age),'Bill '+no,[{account:'5090',debit:total,credit:0},{account:'2000',debit:0,credit:total,partner:sup}],'BILL');S.bills.push({id,no,supplierId:sup,date:d(age),due:d(age-30),total,paid:0,payments:[],jeId:je.id,lines:[]});};
   inv('i1','c1','INV-S-001',60,1000);inv('i2','c1','INV-S-002',20,500);bill('b1','s1','BILL-S-001',60,800);bill('b2','s1','BILL-S-002',20,300);});save();});
  assert.equal(await flush(),null,'samples saved');
  const show=async(v,ws)=>{await p.evaluate(([v,ws])=>{if(typeof cpwClose==='function'&&window.cpw)cpwClose();if(typeof avState==='function')avState(v).open='';go(v,ws);render();},[v,ws]);await p.waitForSelector('#app [data-ls-bar]');};
  const rows=()=>p.$$eval('#app table tbody tr:not(.ls-group)',l=>l.filter(r=>r.offsetParent&&!r.querySelector('th')&&!r.querySelector('td[colspan]')&&!r.classList.contains('tot')).length);
  const heads=()=>p.$$eval('#app tr.ls-group',l=>l.map(r=>r.textContent.replace(/\s+/g,' ').trim()));
  const menu=()=>p.click('#app [data-ls-bar] .ls-toggle');
  const item=(col,text)=>p.click(`#app .ls-panel .${col} .ls-item:has-text("${text}")`);
  const type=async t=>{await p.fill('#app [data-ls-q]',t);await p.waitForTimeout(400);};
  const chips=()=>p.$$eval('#app .ls-chip bdi',l=>l.map(x=>x.textContent));
  const dropAll=async()=>{while(await p.locator('#app .ls-quick button[aria-pressed=true]').count()){await p.click('#app .ls-quick button[aria-pressed=true] >> nth=0');await p.waitForTimeout(200);}while(await p.locator('#app .ls-chip button').count()){await p.click('#app .ls-chip button >> nth=0');await p.waitForTimeout(200);}await type('');};
  const shot=async name=>{if(shots)await p.screenshot({path:path.join(shots,name+'.png')});};
  const before=await p.evaluate(()=>JSON.stringify([S.invoices,S.bills,S.journal]));
  await show('inv','accounting');
  check(await rows()===2,'Invoices: both rows listed');
  await type('s-002');check(await rows()===1,'Typing filters the list');
  check(await p.evaluate(()=>document.activeElement?.matches('[data-ls-q]')),'The search box keeps the cursor while typing');
  await p.press('#app [data-ls-q]','Enter');check((await chips()).join()==='s-002','Enter keeps the words as a tag');
  await p.fill('#app [data-ls-q]','s-001');await p.press('#app [data-ls-q]','Enter');check(await rows()===2,'Two tags show either one');
  await dropAll();check(await rows()===2&&!(await chips()).length,'Removing tags shows everything');
  await menu();check(await p.locator('#app .ls-panel h4').count()===3,'Panel has Show only, Arrange by and Saved searches');
  check(await p.locator('#app .ls-filters .ls-item',{hasText:/^Overdue$|^To pay$|^Draft$|^Paid$/}).count()===0,'The panel does not repeat the quick tabs');
  await p.click('#app h2');await p.click('#app .ls-quick button:has-text("Overdue")');await menu();check(await rows()===1,'The Overdue tab filters');
  check(await p.locator('#app .ls-panel').count()===1,'The menu stays open while ticking');
  await item('ls-filters','Posted');check(await rows()===1,'Filters of different kinds must all match');
  await p.click('#app h2');await p.click('#app .ls-quick .ls-all');await menu();await item('ls-filters','Posted');
  await p.click('#app h2');await p.click('#app .ls-quick button:has-text("Overdue")');check(await rows()===1,'One tap on a quick button filters');await p.click('#app .ls-quick .ls-all');check(await rows()===2,'All shows everything again');await p.click('#app .ls-quick button:has-text("Overdue")');await p.click('#app .ls-quick button:has-text("Overdue")');await menu();
  await item('ls-filters','Invoice Date');await p.click('#app .ls-panel .ls-sub .ls-item >> nth=0');
  const month=await p.evaluate(()=>S.invoices.filter(i=>i.date.startsWith(today().slice(0,7))).length);
  check(await rows()===month,'Invoice Date: this month ('+month+')');
  await p.click('#app .ls-panel .ls-sub .ls-item >> nth=0');
  await item('ls-filters','Custom filter');await p.selectOption('#app [data-ls-field]',{label:'Total'});
  await p.selectOption('#app [data-ls-op]','gt');await p.fill('#app [data-ls-value]','600');await p.click('#app [data-ls="addcustom"]');
  check(await rows()===1,'Custom filter: total more than 600');
  await p.fill('#app [data-ls-name]','Big ones');await p.check('#app [data-ls-def]');await p.click('#app [data-ls="save"]');
  await p.click('#app h2');check(await p.locator('#app .ls-panel').count()===0,'Clicking outside closes the menu');
  await menu();await p.click('#app .ls-clear');check(await rows()===2&&!(await chips()).length,'Clear all empties the search');await p.click('#app .ls-done');check(await p.locator('#app .ls-panel').count()===0,'Done closes the panel');
  await dropAll();await menu();await item('ls-favs','Big ones');check(await rows()===1,'A saved search brings its filters back');
  await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof lsBar==='function');await show('inv','accounting');
  check(await rows()===1,'The default favorite is applied after reload');
  await menu();await p.click('#app [data-ls="delfav"]');await p.click('#app h2');await dropAll();
  await menu();await item('ls-groups','Customer');let h=await heads();
  check(h.length===1&&h[0].includes('Sample Customer One')&&h[0].includes('(2)')&&h[0].includes('1,500.00')&&await rows()===0,'Group By customer: one closed group with count and totals '+h);
  await item('ls-groups','Invoice Date');await p.click('#app .ls-panel .ls-sub .ls-item:has-text("Month")');await p.click('#app h2');
  await p.click('#app tr.ls-group button >> nth=0');h=await heads();check(h.length===3,'Second level: months inside the customer');
  await p.click('#app tr.ls-group button >> nth=1');check(await rows()===1,'Opening a group shows its records');
  await p.click('#app table tbody tr.so-row');await p.waitForSelector('#app .od-sheet');check(true,'A record opens from a group');
  await p.evaluate(()=>avBack('inv'));await p.waitForSelector('#app [data-ls-bar]');await dropAll();
  for(const [v,ws,name] of [['bill','accounting','Vendor bills'],['je','accounting','Journal entries']]){
   await show(v,ws);const all=await rows();await menu();await item('ls-filters','Posted');check(await rows()===all&&all>1,name+': Posted filter');
   await item('ls-groups','Status');h=await heads();check(h.length>=1&&h.reduce((n,x)=>n+Number(x.match(/\((\d+)\)/)[1]),0)===all,name+': Group By status, counts add up '+h);await p.click('#app h2');await dropAll();}
  for(const [v,ws] of [['cnl','accounting'],['payin','accounting'],['payout','accounting'],['qt','sales'],['cpo','sales'],['dnote','sales'],['cts','sales'],['prf','purchase'],['rfq','purchase'],['grn','purchase'],['items','inventory'],['sts','timesheet'],['so','sales'],['po','purchase'],['equip','rental'],['hrexp','hr']]){
   await show(v,ws);await menu();check(await p.locator('#app .ls-panel h4').count()===3,v+': has the menu');await p.click('#app .ls-panel .ls-toggle, #app [data-ls-bar] .ls-toggle');}
  // A screen with a plain table search box.
  await show('coa','accounting');const total=await rows();await type('Bank');const hit=await rows();
  check(hit>0&&hit<total,'Table list (chart of accounts): typing filters the rows');await type('');
  await menu();await p.click('#app .ls-panel .ls-groups .ls-item >> nth=2');h=await heads();
  check(h.length>0&&await rows()===0&&!h.join().includes('Code:'),'Table list: Group By makes closed groups, codes are not added up');
  await p.keyboard.press('Escape');await p.click('#app tr.ls-group button >> nth=0');check(await rows()>0,'Table list: a group opens');await dropAll();
  check(await rows()===total&&!(await heads()).length,'Table list: removing the group restores the table');
  await show('parties','sales');const cards=()=>p.locator('#sec-cust article.directory-record:visible').count(),n=await cards();
  await p.fill('#sec-cust [data-ls-q]','zzz-nothing');await p.waitForTimeout(400);check(n>0&&await cards()===0,'Customers & vendors: typing filters the cards');
  await p.fill('#sec-cust [data-ls-q]','');await p.waitForTimeout(400);check(await cards()===n,'Customers & vendors: cleared');
  await p.click('#sec-cust .ls-toggle');await p.click('#sec-cust .ls-groups .ls-item:has-text("City")');await p.keyboard.press('Escape');
  check(await p.locator('#sec-cust .ls-cardgroup').count()>0&&await cards()===0,'Customers: arranged by city, closed headings');
  await p.click('#sec-cust .ls-cardgroup button >> nth=0');check(await cards()>0,'Customers: a heading opens');await shot('parties');
  await p.locator('#sec-cust article.directory-record:visible').first().click();await p.waitForSelector('#app .od-sheet');check(true,'A customer card still opens its record');
  await p.evaluate(()=>{avState('parties').open='';});
  await show('crm','sales');check(await p.locator('#app .ls .ls-toggle').count()===1&&await p.locator('#app input[type=search]').count()===1,'CRM leads: one search bar');
  await p.click('#app .ls-toggle');check(await p.locator('#app .ls-panel h4').count()===2,'CRM: Show only and Saved searches');await p.keyboard.press('Escape');
  check(await p.evaluate(()=>JSON.stringify([S.invoices,S.bills,S.journal]))===before,'Searching changes no records');
  await show('inv','accounting');await menu();await shot('menu-en');await item('ls-filters','Posted');await item('ls-groups','Customer');await p.click('#app h2');await p.click('#app tr.ls-group button >> nth=0');await shot('grouped-en');await dropAll();await p.click('#app .ls-quick button:has-text("To pay")');await shot('quick-en');await dropAll();
  await p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof lsBar==='function');
  await show('bill','accounting');await menu();check(await p.locator('#app .ls-panel h4:has-text("إظهار فقط")').count()===1,'Arabic wording');await shot('menu-ar');
  await p.click('#app h2');await p.setViewportSize({width:390,height:844});await show('bill','accounting');await menu();
  check(await p.evaluate(()=>document.documentElement.scrollWidth<=390),'Phone: no sideways scroll');await shot('menu-phone');
  assert.deepEqual(errors,[],'page errors');check(true,'No page errors');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
