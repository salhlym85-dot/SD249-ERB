
'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('node:assert/strict'),{pathToFileURL}=require('url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-timesheet-'));
process.env.DATA_DIR=dir;process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const password='Local-test-Password-1234';
 async function api(p,method,body,cookie){const r=await fetch(url+'/api/'+p,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 const admin=await api('setup','POST',{username:'admin',name:'Test Administrator',password});assert.equal(admin.status,200);
 const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));seed.suppliers=[{id:'supplier-test',name:'TEST LOGISTICS CO.',nameAr:'شركة اختبار'}];
 seed.supplierTimesheets=[{id:'legacy-ts',no:'LEGACY-001',type:'eq',supplierId:'supplier-test',month:'2026-01',status:'approved',rows:[{name:'Legacy equipment',sub:'OLD-PLATE',days:[10,10]}]}];
 assert.equal((await api('data','PUT',{baseRev:0,data:seed},admin.cookie)).status,200);
 assert.equal((await api('users','POST',{username:'purchaseuser',name:'Purchase user',password,role:'custom',permissions:{purchase:'write'}},admin.cookie)).status,200);
 assert.equal((await api('users','POST',{username:'salesuser',name:'Sales user',password,role:'custom',permissions:{sales:'read'}},admin.cookie)).status,200);
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--disable-background-networking']});
 const out=process.env.QUOTE_TEST_OUTPUT||path.join(dir,'output');fs.mkdirSync(out,{recursive:true});
 try{
 const login=async username=>{const p=await browser.newPage({viewport:{width:1440,height:1000}});await p.goto(url);await p.locator('input[name=username]').fill(username);await p.locator('input[name=password]').fill(password);await p.locator('#submit').click();await p.waitForSelector('#clUser');await p.waitForFunction(()=>document.querySelector('#nav .appname'));return p;};
 const page=await login('admin'),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.locator('#rail button[onclick="openApp(\'timesheet\')"]').click();assert.equal(await page.locator('#nav .appname').innerText(),'Timesheet');
 assert.equal(await page.evaluate(()=>appOfView('sts')),'timesheet');
 await page.evaluate(()=>go('po','purchase'));assert.equal(await page.locator('#nav .appname').innerText(),'Purchase');assert.ok(!(await page.locator('#nav .menu').innerText()).includes('Supplier timesheets'));
 await page.evaluate(()=>go('sts'));await page.getByRole('button',{name:'New',exact:true}).click();
 const form=page.locator('#tsxForm');assert.match(await form.locator('[name=startDate]').inputValue(),/^\d{4}-\d{2}-01$/);assert.match(await form.locator('[name=endDate]').inputValue(),/^\d{4}-\d{2}-(28|29|30|31)$/);
 await form.locator('[name=supplierId]').selectOption('supplier-test');await form.locator('[name=month]').fill('2026-12');
 await form.locator('[name=startDate]').fill('2026-11-30');await form.locator('[name=endDate]').fill('2026-12-30');
 await form.locator('.tsx-holidays summary').click(); for(const d of ['2026-12-01','2026-12-04','2026-12-23'])await form.locator('#tsxHolidays input[value="'+d+'"]').check();
 const row=form.locator('.tsx-row').first();assert.equal(await row.locator('.tsx-day').count(),31);assert.equal(await row.locator('.tsx-regular').first().inputValue(),'');
 const day=(d,root=row)=>root.locator('.tsx-day[data-date="'+d+'"]');assert.ok(await day('2026-12-01').evaluate(e=>e.classList.contains('official-holiday')));
 await row.locator('.st-name').fill('TEST BULLDOZER');await row.locator('.tsx-driver').fill('Test Driver One');
 await day('2026-11-30').locator('.tsx-regular').fill('8.50');
 await day('2026-12-01').locator('.tsx-status').selectOption('off');
 await form.locator('[name=overtimeEnabled]').check();
 await day('2026-12-01').locator('.tsx-ot-toggle').check();await day('2026-12-01').locator('.tsx-ot').fill('2.50');
 await day('2026-12-02').locator('.tsx-status').selectOption('breakdown');await day('2026-12-03').locator('.tsx-status').selectOption('breakdown');
 await day('2026-12-04').locator('.tsx-regular').fill('10');
 await day('2026-12-22').locator('.tsx-regular').fill('4.25');
 await row.locator('.tsx-release').fill('2026-12-22');assert.equal(await day('2026-12-23').locator('.tsx-status').inputValue(),'released');assert.equal(await day('2026-12-23').locator('.tsx-regular').isDisabled(),true);
 assert.equal(await row.locator('.tsx-r').innerText(),'22.75');assert.equal(await row.locator('.tsx-o').innerText(),'2.50');
 await form.getByRole('button',{name:'+ Add equipment / manpower'}).click();
 const row2=form.locator('.tsx-row').nth(1);await row2.locator('.st-name').fill('TEST EXCAVATOR');await row2.locator('.st-sub').fill('TEST-PLATE');await row2.locator('.tsx-driver').fill('Test Driver Two');await day('2026-11-30',row2).locator('.tsx-regular').fill('8.50');
 await form.getByRole('button',{name:'+ Add equipment / manpower'}).click();
 const row3=form.locator('.tsx-row').nth(2);await row3.locator('.st-name').fill('TEST LOADER');await row3.locator('.tsx-driver').fill('Test Driver Three');await row3.locator('.tsx-iqama').fill('TEST-IQAMA');await day('2026-12-01',row3).locator('.tsx-regular').fill('1.25');
 await form.locator('[name=preparedBy]').fill('Test Preparer');await form.locator('[name=approvedBy]').fill('Test Approver');
 assert.equal(await form.locator('[data-tsx-total=total]').innerText(),'35.00');for(const width of [390,320]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'mobile timesheet form overflow '+width);}await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:path.join(out,'timesheet-form.png'),fullPage:false});
 // Owner's decision (22 Dec 2026): Draft -> Approved -> Signed; the Review step is no longer offered.
 await form.getByRole('button',{name:'Save as draft',exact:true}).click();await page.waitForFunction(()=>S.supplierTimesheets.some(t=>t.startDate==='2026-11-30')&&!ERPCloud.state.pending&&!ERPCloud.state.sending);
 const doc=await page.evaluate(()=>S.supplierTimesheets.find(t=>t.startDate==='2026-11-30'));assert.deepEqual(doc.holidayDates,['2026-12-01','2026-12-04','2026-12-23']);assert.equal(doc.rows.length,3);assert.equal(doc.rows[0].days[0],8.5);assert.equal(doc.rows[0].overtime[1],2.5);assert.equal(doc.rows[0].dayStates[1],'off');assert.equal(doc.rows[0].dayStates[2],'breakdown');assert.equal(doc.rows[0].dayStates[23],'released');assert.equal(doc.rows[0].days[4],10);assert.equal(doc.rows[0].overtime[4],null);assert.equal(doc.rows[0].sub,'');assert.equal(doc.rows[0].days.slice(23).every(x=>x===null),true);assert.equal(doc.rows[0].iqama,'');assert.equal(doc.rows[1].iqama,'');assert.equal(doc.rows[2].sub,'');
 await page.getByRole('button',{name:'Approve',exact:true}).click();await page.waitForFunction(()=>S.supplierTimesheets.find(t=>t.startDate==='2026-11-30').status==='approved'&&!ERPCloud.state.pending&&!ERPCloud.state.sending);
 console.log('PASS explicit date range, individual 8.50 hours, optional IDs, manual OT, breakdown, release, save and approve');
 // Only synthetic test images: never include actual signatures or seals in this test.
 const fixtures=await page.evaluate(()=>['TEST SIGNATURE ONLY','TEST STAMP ONLY'].map(label=>{const c=document.createElement('canvas');c.width=360;c.height=170;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,360,170);x.strokeStyle='#30507a';x.lineWidth=4;x.strokeRect(10,10,340,150);x.fillStyle='#30507a';x.font='bold 22px Arial';x.fillText(label,25,90);return c.toDataURL('image/png').split(',')[1];}));
 await page.evaluate(()=>{avState('sts').open='';render();});
 await page.getByRole('button',{name:'Manage company stamp & signature'}).click();
 const approval=page.locator('#company-approval-settings');
 await approval.getByText('Live print preview').waitFor();
 await page.locator('input[name=signature]').setInputFiles({name:'test-signature.png',mimeType:'image/png',buffer:Buffer.from(fixtures[0],'base64')});
 await approval.locator('[data-approval-key=signature] [data-approval-source]').getByText('Uploaded image').waitFor();
 await page.locator('input[name=stamp]').setInputFiles({name:'test-stamp.png',mimeType:'image/png',buffer:Buffer.from(fixtures[1],'base64')});
 await approval.locator('[data-approval-key=stamp] [data-approval-source]').getByText('Uploaded image').waitFor();
 await approval.locator('[name=signatureMm]').fill('30');
 await approval.locator('[name=stampMm]').fill('24');
 assert.equal(await approval.locator('[data-approval-preview] img[alt="Company stamp"]').evaluate(i=>i.style.width),'24mm');
 assert.equal(await page.evaluate(()=>S.companyApprovalArtwork),undefined);
 await approval.getByRole('button',{name:'Save stamp & signature',exact:true}).click();
 await approval.getByRole('status').getByText('Saved to company settings.').waitFor();
 // Signing makes the signed copy and keeps its reference; then the signed PDF is available.
 await page.evaluate(()=>{const t=S.supplierTimesheets.find(t=>t.startDate==='2026-11-30');go('sts');avOpen('sts',t.id);});
 await page.locator('.od-btns').getByRole('button',{name:'Sign',exact:true}).click();
 await page.waitForFunction(()=>!!S.supplierTimesheets.find(t=>t.startDate==='2026-11-30').signed?.digest&&!ERPCloud.state.pending&&!ERPCloud.state.sending);
 assert.equal(await page.locator('.od-btns').getByRole('button',{name:'Signed PDF',exact:true}).isEnabled(),true);
 const pdfjs=await import(process.env.PDFJS_MODULE?pathToFileURL(process.env.PDFJS_MODULE).href:'pdfjs-dist/legacy/build/pdf.mjs');
 const html=await page.evaluate(async()=>{const t=S.supplierTimesheets.find(t=>t.startDate==='2026-11-30');return stsHtml(t,{signed:true,assets:await loadPurchaseApproval('sts',t)});});
 const print=await browser.newPage();await print.setContent(html,{waitUntil:'load'});assert.equal(await print.locator('.sign img').count(),2);assert.equal(await print.locator('th.holiday').count(),3);assert.equal(await print.locator('td.holiday').count(),9);assert.equal(await print.locator('th.holiday').first().evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(176, 71, 55)');
 const bytes=await print.pdf({path:path.join(out,'timesheet-sample.pdf'),preferCSSPageSize:true,printBackground:true});const pdf=await pdfjs.getDocument({data:new Uint8Array(bytes),useSystemFonts:true,disableFontFace:true}).promise;
 assert.equal(pdf.numPages,1);const p=await pdf.getPage(1),v=p.getViewport({scale:1});assert.ok(v.width>v.height);const txt=(await p.getTextContent()).items.map(x=>x.str).join(' ');for(const s of ['2026-11-30','2026-12-30','8.50','2.50','BD','REL','TEST-PLATE','TEST-IQAMA','35.00','APPROVED'])assert.ok(txt.includes(s),s+' missing in PDF');assert.ok(!txt.includes('Hours shown per day'));assert.ok(!txt.includes('No regular work'));assert.ok(!txt.includes('= Breakdown'));assert.equal(await print.locator('.legend').count(),0);
 await pdf.destroy();await print.close();
 const buyer=await login('purchaseuser');assert.equal(await buyer.locator('#rail button[onclick="openApp(\'timesheet\')"]').count(),1);
 await buyer.evaluate(()=>go('sts'));assert.equal(await buyer.locator('.tsx-assets').count(),0);assert.equal(await buyer.getByRole('button',{name:'Signed PDF',exact:true}).count(),0);
 assert.equal(await buyer.evaluate(async()=>(await fetch('api/company-approval')).status),403);
 const privateCheck=await buyer.evaluate(async()=>{const r=await fetch('api/data');return (await r.json()).data;});assert.ok(!('timesheetApprovalAssets' in privateCheck));assert.ok(!('companyApprovalArtwork' in privateCheck));assert.equal(privateCheck.supplierTimesheets.length,2);const denied=await buyer.evaluate(async()=>{const res=await fetch('api/data',{method:'PATCH',headers:{'Content-Type':'application/json','X-ERP':'1'},body:JSON.stringify({baseRev:ERPCloud.state.rev,changes:{companyApprovalArtwork:{stamp:null}},remove:[]})});return res.status;});assert.equal(denied,403);await buyer.close();
 const sales=await login('salesuser');assert.equal(await sales.locator('#rail button[onclick="openApp(\'timesheet\')"]').count(),0);await sales.close();
 assert.deepEqual(errors,[]);console.log('PASS A4 landscape PDF, signed test images, private approval asset protection and standalone workspace');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());

