'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require('playwright');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-preflight-ui-'));
process.env.DATA_DIR=dir;process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');
(async()=>{
 let browser;
 try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port,password='Local-test-password-123456';
 const api=async(route,method='GET',body,cookie)=>{const response=await fetch(url+'/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]}};
 const setup=await api('setup','POST',{username:'admin',name:'Administrator',password});assert.equal(setup.status,200);const admin=setup.cookie;
 const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
 seed.company={...seed.company,nameAr:'شركة اختبار',vatNo:'300000000000003',crn:'1234567890',city:'الخبر',street:'Original printed street',postal:'34425'};
 seed.customers=[{id:'C1',name:'Synthetic customer',nameAr:'عميل الاختبار',vatNo:'300000000000013',city:'الخبر',crn:'9876543210',address:'Original commercial address',active:true}];
 seed.directInvoiceDrafts=[{id:'D1',no:'IDR-0001',date:'2026-12-28',customerId:'C1',lines:[{desc:'Steel supply',qty:10,price:100,unit:'PCS',cat:'S',account:'4100'}],status:'draft'}];
 assert.equal((await api('data','PUT',{baseRev:0,data:seed},admin)).status,200);
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--disable-background-networking']});
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.locator('input[name=username]').fill('admin');await page.locator('input[name=password]').fill(password);await page.locator('#submit').click();await page.waitForSelector('#clUser',{timeout:20000});await page.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const idle=()=>page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
 const go=route=>page.evaluate(r=>go(r),route);
 await go('set');await page.getByText('Phase 2 fiscal information (ZATCA)',{exact:true}).click();
 for(const [k,v] of Object.entries({street:'Street for XML',building:'3241',district:'District',country:'SA',postal:'34425'}))await page.locator('[name=zatca_'+k+']').fill(v);
 await page.getByRole('button',{name:'Save profile',exact:true}).click();await idle();
 let d=(await api('data','GET',undefined,admin)).body.data;assert.equal(d.company.street,'Original printed street');assert.equal(d.company.zatcaProfile.street,'Street for XML');assert.equal(d.company.zatcaProfile.building,'3241');
 await page.evaluate(()=>stlOpen('einvoice'));
 await page.getByText('Onboarding — local company profile and EGS unit',{exact:true}).click();
 const onboard=page.locator('[data-zatca-onboarding]');
 for(const [k,v] of Object.entries({commonName:'TEST-EGS',manufacturer:'Synthetic manufacturer',model:'test',serial:'TEST-01',organizationalUnit:'Khobar',location:'Synthetic address',industry:'Rental'}))await onboard.locator('[name='+k+']').fill(v);
 await onboard.getByRole('button',{name:'Validate onboarding inputs'}).click();
 await onboard.locator('[data-zatca-onboarding-result]').getByText('Local inputs passed; NOT onboarded with ZATCA.',{exact:true}).waitFor();
 await onboard.locator('[name=serial]').fill('bad|separator');await onboard.getByRole('button',{name:'Validate onboarding inputs'}).click();
 await onboard.locator('[data-zatca-onboarding-result]').getByText('Unique manufacturer serial is invalid.',{exact:true}).waitFor();
 await onboard.locator('[name=serial]').fill('TEST-01');await onboard.getByRole('button',{name:'Save local EGS profile (not ZATCA registration)',exact:true}).click();
 await onboard.locator('[data-zatca-onboarding-result]').getByText('Local unit profile saved; NOT registered with ZATCA: TEST-EGS',{exact:true}).waitFor();
 const status=(await api('zatca/status','GET',undefined,admin)).body;assert.equal(status.environments.find(x=>x.environment==='sandbox').units[0].id,'TEST-EGS');assert.ok(status.environments.every(x=>x.documentCount===0));
 // A profile creates audit entries without any fiscal documents. The original
 // paginator used document count and hid all audit entries beyond page one.
 const profileBase={environment:'sandbox',manufacturer:'Synthetic manufacturer',model:'test',organizationalUnit:'Khobar',location:'Synthetic address',industry:'Rental',baseRev:(await api('data','GET',undefined,admin)).body.rev};
 for(let i=2;i<=15;i++){const r=await api('zatca/onboarding/profile','POST',{...profileBase,commonName:'TEST-EGS-'+i,serial:'TEST-'+i},admin);assert.equal(r.status,200,JSON.stringify(r.body));}

 // Test-only local metadata injected into the isolated database, never a real certificate or API claim.
 const {DatabaseSync}=require('node:sqlite'),{randomUUID}=require('node:crypto'),{COMPANY}=require('../server/zatca-store');
 const localFiscalDb=new DatabaseSync(path.join(dir,'zatca-fiscal.sqlite'));
 const day=d=>new Date(Date.now()+d*86400000).toISOString();
 try{for(const [start,end] of [[day(-30),day(-1)],[day(-1),day(5)]])localFiscalDb.prepare('INSERT INTO zatca_certificates VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(randomUUID(),COMPANY,'sandbox','TEST-EGS','COMPLIANCE','synthetic-fingerprint','synthetic-key-handle','synthetic-secret-handle',start,end,'LOCAL_TEST_ONLY',day(0));}finally{localFiscalDb.close();}
 await page.getByRole('button',{name:'Check readiness',exact:true}).click();
 const matrix=page.locator('[data-zatca-readiness-matrix]');
 await matrix.locator('[data-zatca-gate=apiSpecification]').getByText('Current official API specification — Not verified',{exact:true}).waitFor();
 assert.match(await matrix.locator('[data-zatca-gate=production]').innerText(),/Blocked/);
 assert.match(await matrix.locator('[data-zatca-gate=advanceFiscalIssuance]').innerText(),/386.*Blocked/);
 const envSummary=page.locator('[data-zatca-environment-summary][data-environment=sandbox]');
 assert.match(await envSummary.innerText(),/Unissued local advance sources: 0.*Unissued reservations: 0.*Not fiscal documents/);
 assert.match(await envSummary.innerText(),/Local units: 15/);assert.match(await envSummary.locator('[data-zatca-counts]').innerText(),/Pending: 0.*Rejected: 0.*Needs reconciliation: 0/);
 assert.match(await envSummary.innerText(),/Official CSID not verified/);
 assert.match(await envSummary.locator('[data-zatca-certificate-windows]').innerText(),/Stored expiry passed: 1.*Stored expiry within 30 days: 1/);
 assert.doesNotMatch(await envSummary.innerText(),/synthetic-key-handle|synthetic-secret-handle/);

 // A malformed or unsafe API response must never leave the last successful
 // diagnostic matrix visible as if it were current.
 await page.route('**/api/zatca/status',route=>route.fulfill({status:200,json:{...status,transmissionEnabled:true}}));
 await page.getByRole('button',{name:'Check readiness',exact:true}).click();
 await page.getByText('Could not read readiness. No verified ZATCA connection.',{exact:true}).waitFor();
 assert.equal(await matrix.count(),0);await page.unroute('**/api/zatca/status');
 await page.getByRole('button',{name:'Check readiness',exact:true}).click();await matrix.waitFor();

 const acceptLanguageDialog=dialog=>dialog.accept();page.on('dialog',acceptLanguageDialog);await page.locator('#erpLanguage').click();await page.waitForFunction(()=>document.documentElement.lang==='ar'&&window.ERPCloud?.state?.lastLocal);await go('set');await page.getByRole('button',{name:'فحص الجاهزية',exact:true}).click();
 await matrix.locator('[data-zatca-gate=apiSpecification]').getByText('مواصفات واجهة الربط الرسمية الحالية — غير متحقق',{exact:true}).waitFor();
 assert.match(await matrix.locator('[data-zatca-gate=advanceFiscalIssuance]').innerText(),/386.*غير متاح/);
 assert.match(await envSummary.innerText(),/مصادر الدفعات المقدمة المحلية غير المصدرة: 0.*الحجوزات غير المصدرة: 0.*ليست مستندات ضريبية/);
 assert.match(await envSummary.locator('[data-zatca-counts]').innerText(),/قيد الانتظار: 0.*المرفوضة: 0.*تحتاج تسوية: 0/);
 assert.match(await envSummary.locator('[data-zatca-certificate-windows]').innerText(),/انقضى تاريخ الانتهاء المحفوظ: 1.*تاريخ الانتهاء المحفوظ خلال 30 يومًا: 1/);

 await page.locator('#erpLanguage').click();await page.waitForFunction(()=>document.documentElement.lang==='en'&&window.ERPCloud?.state?.lastLocal);await go('set');page.off('dialog',acceptLanguageDialog);
 const diagnostics=page.getByText('Fiscal history and diagnostics',{exact:true});await diagnostics.click();
 await page.locator('[data-zatca-history-status]').selectOption('REJECTED');
 await page.getByRole('button',{name:'View fiscal history',exact:true}).click();
 const auditNext=page.locator('[data-zatca-history-page=audit]').filter({hasText:'Next'});
 await auditNext.waitFor();assert.equal(await auditNext.isEnabled(),true);
 assert.equal(await page.locator('[data-zatca-history-page=documents]').filter({hasText:'Next'}).isEnabled(),false);
 await auditNext.click();await page.locator('[data-zatca-history-output]').getByText('Page 2 / 2 · 30 records',{exact:true}).waitFor();
 const audit=(await api('zatca/history?environment=sandbox&status=REJECTED&auditPage=2','GET',undefined,admin)).body;
 assert.equal(audit.count,0);assert.equal(audit.auditCount,30);assert.equal(audit.audits.length,5);
 assert.equal(audit.certificateCount,2);assert.equal(audit.certificates.filter(c=>c.storedDateWindow==='EXPIRED').length,1);assert.ok(audit.certificates.every(c=>c.officialCsidVerified===false));
 await page.locator('[data-zatca-history-output]').getByText('Stored expiry passed',{exact:true}).waitFor();

 await page.locator('[data-zatca-history-page=audit]').filter({hasText:'Previous'}).click();await page.locator('[data-zatca-history-output]').getByText('Page 1 / 2 · 30 records',{exact:true}).waitFor();
 await page.locator('[data-zatca-history-env]').selectOption('simulation');
 await page.locator('[data-zatca-history-output]').getByText('Filters changed; load again.',{exact:true}).waitFor();
 assert.equal(await page.locator('[data-zatca-history-page=audit]').count(),0);
 await page.getByRole('button',{name:'View fiscal history',exact:true}).click();
 await page.locator('[data-zatca-history-output]').getByText('Page 1 / 1 · 0 records',{exact:true}).first().waitFor();




 await go('parties');await page.evaluate(()=>openPartyForm('cust',S.customers[0].id));const form=page.locator('#party-form-cust');await form.waitFor();
 await form.getByText('Phase 2 fiscal information (ZATCA)',{exact:true}).click();
 for(const [k,v] of Object.entries({street:'Buyer street',building:'1234',district:'Buyer district',country:'SA',postal:'34425'}))await form.locator('[name=zatca_'+k+']').fill(v);
 await form.locator('[name=zatca_vatRegistered]').selectOption('yes');await form.getByRole('button',{name:'Save changes',exact:true}).click();await idle();
 d=(await api('data','GET',undefined,admin)).body.data;assert.equal(d.customers[0].address,'Original commercial address');assert.equal(d.customers[0].zatcaProfile.street,'Buyer street');
 await go('inv');await page.locator('[data-av="dd:D1"]').click();const chk=page.locator('[data-zatca-id=D1]');await chk.waitFor();await chk.click();
 await page.getByRole('dialog',{name:'ZATCA draft validation'}).waitFor();assert.match(await page.getByRole('dialog').innerText(),/Actual supply date is required/);await page.getByRole('button',{name:'Close',exact:true}).click();
 await page.locator('button[onclick="editDirectInvDraft(\'D1\')"]').click();
 const draft=page.locator('form[onsubmit="return saveInvDirect(event)"]');await draft.waitFor();await draft.getByRole('tab',{name:'Other details'}).click();await draft.getByText('Phase 2 draft validation',{exact:true}).click();
 await draft.locator('[name=zatca_transaction]').selectOption('standard');await draft.locator('[name=zatca_supplyDate]').fill('2026-12-28');
 await draft.getByRole('button',{name:'Save as draft',exact:true}).click();await idle();
 d=(await api('data','GET',undefined,admin)).body.data;assert.equal(d.directInvoiceDrafts[0].zatcaDraft.supplyDate,'2026-12-28');assert.equal(d.invoices.length,0);assert.equal(d.journal.length,0);
 if(!(await page.locator('[data-zatca-id=D1]').count()))await page.locator('[data-av="dd:D1"]').click();
 await page.locator('[data-zatca-id=D1]').click();await page.getByRole('dialog').waitFor();assert.match(await page.getByRole('dialog').innerText(),/Local data and totals passed/);assert.match(await page.getByRole('dialog').innerText(),/1150.00/);assert.match(await page.getByRole('dialog').innerText(),/Local journal candidate balances to the fiscal totals; not posted/);await page.getByRole('button',{name:'Close',exact:true}).click();
 await page.locator('#erpLanguage').click();if(!(await page.locator('[data-zatca-id=D1]').count()))await page.locator('[data-av="dd:D1"]').click();await page.locator('[data-zatca-id=D1]').click();await page.getByRole('dialog').waitFor();assert.match(await page.getByRole('dialog').innerText(),/ليست موافقة/);assert.match(await page.getByRole('dialog').innerText(),/مسودة القيد المحلي متوازنة/);await page.getByRole('button',{name:'إغلاق',exact:true}).click();
 assert.deepEqual(errors,[]);
 console.log('PASS actual company and customer fiscal form edits retained commercial address; saved material draft incomplete check then correct 1150 SAR; Arabic and English diagnostics; no invoice or journal posted');
 }finally{await browser?.close();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
