'use strict';
/* Sales, purchase and invoice update (24 Dec 2026), stage 5: the customer invoice. One paperclip for supporting files (27 Dec 2026). Before that: two file slots (customer
   timesheet, customer PO) from the invoice form and beside the posted invoice, the PO file carried to the next invoice
   of the order, the system's own invoice document beside the posted invoice with the history below, Print / Save as
   PDF prints only the invoice, Send by Post prints and records it in the order history, uploads and removals are
   recorded, files are still there after signing in again, Arabic shows the same window. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'order-flow-5-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const PDF=fs.readFileSync(path.join(__dirname,'fixtures/files/timesheet.pdf'));
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 const flush=()=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 const toast=()=>p.evaluate(()=>document.getElementById('toast')?.textContent||'');
 const ready=()=>p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const openInv=async id=>{await p.evaluate(id=>{go('inv','accounting');avOpen('inv',id);},id);await p.locator('#app .od-title h1').waitFor();};
 const files=id=>p.evaluate(id=>(S.invAttachments||[]).filter(a=>a.invId===id).map(a=>a.name).sort(),id);
 try{
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
  seed.customers=[{id:'c1',name:'Al-Robaya Company',terms:30,vatNo:'310000000000003'}];
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await ready();
  const so=await p.evaluate(()=>{const d0=today(),no=nextNo('SO');S.salesOrders.push({id:no,no,date:d0,customerId:'c1',kind:'service',status:'confirmed',lines:[{id:no+'-L1',desc:'Site supervision',unit:'MONTH',qty:3,price:10000,cat:'S',account:'4100',invoicedQty:0}],net:30000,vat:4500,total:34500});save();return no;});
  assert.equal(await flush(),null);

  /* ---- first invoice with both files from the form ---- */
  await p.evaluate(id=>invoiceFrom(id),so);await p.waitForTimeout(200);
  const f=p.locator('form[onsubmit="return saveInv(event)"]');await f.waitFor();
  await f.locator('[name=custPoNo]').fill('EXT-55');await f.locator('[name=custPoDate]').fill('2026-12-01');
  assert.equal(await f.locator('input[type=file]').count(),1,'one attachment field');
  await f.locator('[data-inv-file]').setInputFiles([{name:'customer-po.pdf',mimeType:'application/pdf',buffer:PDF},{name:'timesheet-dec.png',mimeType:'image/png',buffer:PNG}]);
  await p.evaluate(()=>{for(const i of document.querySelectorAll('form[onsubmit="return saveInv(event)"] input[name^=q_]'))i.value='1';});
  await f.locator('button[value=finalize]').click();
  await p.waitForFunction(()=>(S.invAttachments||[]).length===2,null,{timeout:15000});
  const inv1=await p.evaluate(()=>S.invoices.at(-1).id);
  assert.deepEqual(await files(inv1),['customer-po.pdf','timesheet-dec.png'],'both files from the one field');
  assert.equal(await flush(),null,'invoice and files accepted by the server');

  /* ---- the posted invoice: document beside it, slots, history below ---- */
  await openInv(inv1);
  assert.equal(await p.locator('#app [data-inv-doc] iframe.av-doc').count(),1,'invoice document beside the invoice');
  const doc=await p.locator('#app [data-inv-doc] iframe.av-doc').getAttribute('srcdoc');assert.match(doc,/TAX INVOICE/);
  assert.equal(await p.locator('#app [data-inv-doc] .ivf-clip input[type=file]').count(),1,'one paperclip');
  assert.equal(await p.locator('#app [data-inv-doc] [data-inv-page]').innerText(),'1 / 3','the invoice, then one page for each file');
  assert.equal(await p.locator('#app .av-below .od-chatter').count(),1,'messages and history below the document');
  assert.ok(await p.locator('#app .od-btns button',{hasText:'Print / Save as PDF'}).count());
  if(OUT)await p.screenshot({path:path.join(OUT,'invoice-side.png'),fullPage:true});
  // Print prints only the invoice.
  const printed=await p.evaluate(id=>taxInvHtml(S.invoices.find(x=>x.id===id)),inv1);
  assert.match(printed,/TAX INVOICE/);assert.match(printed,/CUSTOMER PO \| أمر شراء العميل[\s\S]*EXT-55 · 01\/12\/2026/,'customer PO number and date on the printed invoice');assert.doesNotMatch(printed,/customer-po\.pdf|timesheet-dec\.png|Log note/);
  // Send by Post prints and records it in the order history.
  await p.evaluate(()=>{window.showErpDocument=()=>{};});
  await p.locator('#app .od-btns button',{hasText:'Send by Post'}).click();await p.waitForTimeout(150);
  assert.match(await toast(),/sent by post/);
  assert.ok(await p.evaluate(so=>S.salesOrders.find(x=>x.id===so).notes.some(n=>/Sent by post/.test(n.text)),so),'in the order history');
  assert.equal(await flush(),null);
  // Remove the timesheet file: recorded; attach a new one beside the invoice.
  const tsId=await p.evaluate(id=>S.invAttachments.find(a=>a.invId===id&&a.name==='timesheet-dec.png').id,inv1);
  const next=p.locator('#app [data-inv-turn="1"]');for(let i=0;i<2&&!await p.locator(`#app [data-inv-remove="${tsId}"]`).count();i++)await next.click();
  await p.locator(`#app [data-inv-remove="${tsId}"]`).click();await p.waitForFunction(id=>!(S.invAttachments||[]).some(a=>a.id===id),tsId,{timeout:15000});
  await p.waitForTimeout(200);
  await p.locator('#app [data-inv-attach]').setInputFiles({name:'timesheet-signed.png',mimeType:'image/png',buffer:PNG});
  await p.waitForFunction(id=>(S.invAttachments||[]).some(a=>a.invId===id&&a.name==='timesheet-signed.png'),inv1,{timeout:15000});
  await p.waitForTimeout(200);assert.equal(await flush(),null);
  const notes=await p.evaluate(so=>S.salesOrders.find(x=>x.id===so).notes.map(n=>n.text+' · '+n.by),so);
  assert.ok(notes.some(n=>/File removed: timesheet-dec\.png · Faisal/.test(n)),'removal recorded with the user '+notes.join(' | '));
  assert.ok(notes.some(n=>/File attached: timesheet-signed\.png/.test(n)),'upload recorded');

  /* ---- sign in again: files stay; the next invoice carries the PO file and number ---- */
  await p.reload();await ready();
  assert.deepEqual(await files(inv1),['customer-po.pdf','timesheet-signed.png'],'files after signing in again');
  await p.evaluate(id=>invoiceFrom(id),so);await p.waitForTimeout(200);
  assert.equal(await f.locator('[name=custPoNo]').inputValue(),'EXT-55');assert.equal(await f.locator('[name=custPoDate]').inputValue(),'2026-12-01','PO date filled from the last invoice');
  await p.evaluate(()=>{for(const i of document.querySelectorAll('form[onsubmit="return saveInv(event)"] input[name^=q_]'))i.value='1';});
  await f.locator('button[value=finalize]').click();
  await p.waitForFunction(()=>S.invoices.length===2,null,{timeout:15000});
  const inv2=await p.evaluate(()=>S.invoices[1].id);
  assert.deepEqual(await files(inv2),[],'each invoice keeps its own files');
  assert.equal(await flush(),null);

  /* ---- Arabic ---- */
  await p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await p.reload();await ready();
  await openInv(inv2);
  assert.equal(await p.locator('#app [data-inv-doc] .ivf-clip input[type=file]').count(),1);
  assert.ok(await p.locator('#app .od-btns button',{hasText:'إرسال بالبريد'}).count());
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no sideways scroll in Arabic');
  if(OUT)await p.screenshot({path:path.join(OUT,'invoice-side-ar.png'),fullPage:true});
  assert.deepEqual(errors,[]);
  console.log('PASS stage 5: one paperclip, document beside the invoice, history below, print only the invoice, send by post recorded, uploads and removals recorded, files after sign-in, Arabic');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
