'use strict';
/* Audit phase 1 (docs/SYSTEM_AUDIT_AR.md): letterhead from settings, journal voucher print,
   table tools, report periods, hidden developer screen and the Arabic interface pass. Synthetic data only. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'audit1-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:1000},acceptDownloads:true});const p=await ctx.newPage();
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'admin',name:'Finance Admin',password:'UI-test-Sumou-2026'},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Northern Cranes Trading Co.',nameAr:'شركة الرافعات الشمالية',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'Example Contracting Co.',terms:30}];
 seed.settings={...seed.settings,g1:{allowDirectInvoice:true}};
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await p.evaluate(async()=>{
  const inv=createInvoice({direct:true,customerId:'c1',date:today(),lines:[{desc:'Crane hire',account:'4100',cat:'S',qty:2,price:1000}]});
  recordPartnerPayment('in',{partnerId:'c1',date:today(),amount:1000,journal:bankJournals()[0].code,['al_'+inv.id]:1000});
  const u=addUnit({code:'CR-50T',category:RENT_CATS[0],name:'Mobile crane',hourly:350});
  const ct=addContract({customerId:'c1',startDate:today().slice(0,8)+'01'});
  addContractUnit(ct.id,{unitId:u.id,basis:Object.keys(BASIS)[0],rate:350});addLog({unitId:u.id,date:today(),hours:9});
  save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});
 });

 // 1. Letterhead follows the company profile when its VAT number differs from the built-in image.
 assert.equal(await p.evaluate(()=>letterheadSource()),'generated');
 const invHtml=await p.evaluate(()=>{let h;const o=window.showErpDocument;window.showErpDocument=x=>{h=x};printDoc(S.invoices[0].id,'inv',true);window.showErpDocument=o;return h;});
 assert.ok(await p.evaluate(h=>h.includes(LETTERHEAD)&&!h.includes(LETTERHEAD_BUILTIN),invHtml),'invoice prints the profile letterhead, not the built-in image');
 assert.equal(await p.evaluate(()=>{const v=S.company.vatNo;S.company.vatNo=LETTERHEAD_BUILTIN_VAT;const s=letterheadSource();S.company.vatNo=v;return s;}),'builtin');
 await p.evaluate(()=>go('set'));
 assert.equal(await p.locator('#letterhead-settings [data-letterhead-source]').getAttribute('data-letterhead-source'),'generated');
 const jpg=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=1200;c.height=180;const g=c.getContext('2d');g.fillStyle='#0a3';g.fillRect(0,0,1200,180);return c.toDataURL('image/jpeg',0.9);});
 const jpgFile=path.join(process.env.DATA_DIR,'banner.jpg');fs.writeFileSync(jpgFile,Buffer.from(jpg.split(',')[1],'base64'));
 await p.locator('#letterhead-settings input[name=letterheadFile]').setInputFiles(jpgFile);
 await p.locator('#letterhead-settings input[value=upload]').check();
 await p.locator('#letterhead-settings button',{hasText:'Save letterhead'}).click();
 await p.waitForFunction(()=>letterheadSource()==='upload'&&!ERPCloud.state.pending&&!ERPCloud.state.sending);
 assert.equal(await p.evaluate(()=>{const by=dataUriBytes(LETTERHEAD),dv=new DataView(by.buffer,by.byteOffset);return dv.getUint32(16)+'x'+dv.getUint32(20);}),'1200x180','uploaded JPEG is stored as PNG for Word export');
 await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&ERPCloud.state.rev>0&&typeof VIEWS!=='undefined');
 assert.equal(await p.evaluate(()=>letterheadSource()),'upload','uploaded letterhead is saved with the company');
 console.log('PASS letterhead: profile header on VAT mismatch, built-in on match, upload saved as PNG');

 // 2. Journal voucher print.
 await p.evaluate(()=>go('je'));await p.locator('#app tr.so-row').first().click();
 const [jv]=await Promise.all([p.waitForEvent('popup'),p.locator('#app .od-actions').getByRole('button',{name:'Print journal voucher'}).click()]);await jv.waitForLoadState();
 assert.match(await jv.locator('h1').innerText(),/JOURNAL VOUCHER/);
 const tot=await jv.locator('table.grid tr').last().innerText();const nums=tot.match(/[\d,]+\.\d\d/g);
 assert.ok(nums&&nums.length===2&&nums[0]===nums[1],'voucher debit and credit totals match: '+tot);
 assert.equal(await jv.locator('img.lh').count(),1);await jv.close();
 console.log('PASS journal voucher print');

 // 3. Table tools on a screen that had none.
 await p.evaluate(()=>go('logs'));await p.waitForSelector('#app [data-st-tools]');
 const [dl]=await Promise.all([p.waitForEvent('download'),p.locator('#app [data-st-tools] button',{hasText:'Excel'}).first().click()]);
 assert.match(dl.suggestedFilename(),/\.xlsx$/);
 const [pr]=await Promise.all([p.waitForEvent('popup'),p.locator('#app [data-st-tools] button',{hasText:'Print list'}).first().click()]);await pr.waitForLoadState();
 assert.ok(await pr.locator('tbody tr').count()>=1);assert.equal(await pr.locator('img.lh').count(),1);
 assert.equal(await pr.locator('th',{hasText:/^Actions?$/}).count(),0,'action columns are left out of the printout');await pr.close();
 await p.evaluate(()=>go('contracts'));await p.waitForSelector('#app [data-st-tools]');
 await p.locator('#app [data-st-tools] input[type=search]').fill('no-such-contract');
 assert.equal(await p.evaluate(()=>stDataRows(document.querySelector('#app [data-st-tools]').nextElementSibling.matches('table')?document.querySelector('#app [data-st-tools]').nextElementSibling:document.querySelector('#app [data-st-tools]').nextElementSibling.querySelector('table')).filter(r=>r.style.display!=='none').length),0);
 console.log('PASS table tools: search, Excel and print where a screen had none');

 // 4. Report periods.
 await p.evaluate(()=>go('tbw'));
 const fy=await p.evaluate(()=>[S.fyStart<=today()?S.fyStart:today().slice(0,4)+'-01-01',today()]);
 assert.deepEqual([await p.locator('#app input[name=dfrom]').inputValue(),await p.locator('#app input[name=dto]').inputValue()],fy,'trial balance opens on the fiscal year to date');
 await p.locator('#app [data-st-periods] button',{hasText:'Last month'}).click();
 const lm=await p.evaluate(()=>stPeriod('lastmonth'));
 assert.deepEqual([await p.locator('#app input[name=dfrom]').inputValue(),await p.locator('#app input[name=dto]').inputValue()],lm);
 await p.evaluate(()=>go('gll'));await p.locator('#rcFilters .rc-quick button',{hasText:'This month'}).click();
 assert.equal(await p.evaluate(()=>rep.type),'gl','the former ledger address opens the report');assert.deepEqual([await p.locator('#rcFilters [name=from]').inputValue(),await p.locator('#rcFilters [name=to]').inputValue()],await p.evaluate(()=>stPeriod('month')),'quick period updates the general ledger filter');
 console.log('PASS report periods: fiscal year to date by default, quick period buttons');

 // 5. Developer screen is not in the settings menu.
 await p.evaluate(()=>go('set'));assert.doesNotMatch(await p.locator('#nav').innerText(),/Module coverage/);
 console.log('PASS developer module screen hidden from the menu');

 // 6. Arabic interface pass: main screens show no untranslated interface text and never stall.
 await p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await p.reload();
 await p.waitForFunction(()=>document.documentElement.lang==='ar'&&window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const screens=['dash','sdash','pdash','hrdash','inv','financeops','set','vatr','tbw','contracts','logs','je','cashforecast','fincompare','prf','crm'];
 const leftovers={};
 for(const r of screens){
  const ok=await Promise.race([p.evaluate(r=>{go(r);return true},r),new Promise(x=>setTimeout(()=>x(false),5000))]);
  assert.ok(ok,'screen '+r+' rendered without stalling');
  await p.waitForTimeout(80);
  const left=await p.evaluate(()=>{
   const data=new Set([...S.coa.map(a=>a.name),...S.customers.map(c=>c.name),...(S.suppliers||[]).map(c=>c.name),...(S.journals||[]).map(j=>j.name),...(S.fleet||[]).flatMap(u=>[u.code,u.name]),S.company.nameEn,'English','FA','Finance Admin','Ctrl K','Excel','XML','PDF','PNG','JPEG','CSV','Word (.docx)'].filter(Boolean).map(x=>String(x).toLowerCase()));
   const vis=e=>e.getClientRects().length&&e.checkVisibility();const out=[];
   const w=document.createTreeWalker(document.querySelector('#app'),NodeFilter.SHOW_TEXT);let n;
   while((n=w.nextNode())){
    const s=n.nodeValue.trim().replace(/\s+/g,' '),el=n.parentElement;
    if(!s||!el||!vis(el)||el.closest('td,select,code,textarea,[dir=ltr],.num'))continue;
    if(!/[A-Za-z]{3}/.test(s)||/[\u0600-\u06FF]/.test(s))continue;
    const bare=s.replace(/^[·▸\s]+/,'').toLowerCase();
    if(data.has(bare)||/^[A-Z0-9][A-Z0-9 .\-\/·:()]*$/.test(s)||/^(monday|tuesday|wednesday|thursday|friday|saturday|sunday),/i.test(s)||/^\d/.test(s)&&!/[a-z]{4}/.test(s))continue;
    out.push(s.slice(0,80));
   }
   return [...new Set(out)];
  });
  if(left.length)leftovers[r]=left;
 }
 assert.deepEqual(leftovers,{},'untranslated interface text in Arabic');
 await p.evaluate(()=>go('inv'));
 const pills=await p.evaluate(()=>[...document.querySelectorAll('#app .pill,#app .so-pill')].map(x=>x.className+'='+x.textContent.trim()));assert.ok(pills.length&&pills.every(x=>/[\u0600-\u06FF]/.test(x)),'invoice status badges are translated');
 console.log('PASS Arabic interface: '+screens.length+' main screens fully translated, statuses translated, no stalls');
 assert.deepEqual(errors,[]);
 await b.close();server.close();
})().catch(e=>{console.error(e);process.exit(1)});
