'use strict';
/* Uploading several checked files to a vendor bill (on the form, on a draft and on the posted bill), a sales order and
   a purchase order: results beside each file, a failed file never posts the bill, one draft only, retry, duplicate,
   the bill shown beside the record, removal, rights, earlier small files, Arabic. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'',F=n=>path.join(__dirname,'fixtures/files',n);if(OUT)fs.mkdirSync(OUT,{recursive:true});
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'doc-files-ui-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026',buf=(name,from,edit=b=>b)=>({name,mimeType:'application/octet-stream',buffer:edit(fs.readFileSync(F(from)))});
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[],H={headers:{'X-ERP':'1'}};let first=true;
 const signIn=async username=>{const c=await b.newContext({baseURL:base,viewport:{width:1440,height:1000},acceptDownloads:true}),p=await c.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(username+': '+e.message));p.on('dialog',d=>d.accept());
  assert.ok((await p.request.fetch('/api/'+(first?'setup':'login'),{method:'POST',data:{username,name:'Faisal',password},...H})).ok());first=false;return p;};
 const ready=p=>p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const idle=p=>p.waitForFunction(()=>![...ivuQueue.keys()].some(ivuActive)&&!ivuPosting&&!ERPCloud.state.pending&&!ERPCloud.state.sending);
 const toast=(p,re)=>p.waitForFunction(re=>new RegExp(re).test(document.getElementById('toast')?.textContent||''),re);
 try{
  const p=await signIn('faisal'),seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
  seed.customers=[{id:'c1',name:'Al-Robaya Company'}];seed.suppliers=[{id:'s1',name:'Gulf Hire',terms:30,vatNo:'311111111100003'}];
  const line=x=>({id:x+'-L1',desc:'Mobile crane 100T',unit:'HR',qty:260,price:100,net:26000,vat:3900,cat:'S',account:x==='SO-1'?'4100':seed.coa.find(a=>a.type==='expense'&&a.active!==false).code});
  seed.salesOrders=[{id:'SO-1',no:'SO-1',date:'2026-12-01',customerId:'c1',kind:'service',status:'draft',lines:[{...line('SO-1'),invoicedQty:0}],net:26000,vat:3900,total:29900}];
  seed.purchaseOrders=[{id:'PO-1',no:'PO-1',date:'2026-12-01',supplierId:'s1',kind:'service',status:'draft',lines:[{...line('PO-1'),billedQty:0}],net:26000,vat:3900,total:29900}];
  seed.poAttachments=[{id:'old1',poId:'PO-1',name:'Earlier.png',mime:'image/png',size:fs.statSync(F('site.png')).size,data:fs.readFileSync(F('site.png')).toString('base64'),uploadedOn:'2026-12-01'}];
  const put=await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},...H});assert.equal(put.status(),200,await put.text());
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username:'sara',name:'Sara',password,role:'custom',permissions:{accounting:'read',purchase:'read',sales:'read'}},...H})).ok());
  await p.goto('/');await ready(p);

  /* ---- vendor bill form ---- */
  const form=p.locator('form[onsubmit="return saveBillDirect(event)"]'),fill=async(p,no,edit)=>{if(!edit)await p.evaluate(()=>{go('bill','accounting');toggleNew('dbill');});await form.waitFor();
   await form.locator('[name=supplierId]').selectOption('s1');await form.locator('[name=supplierInvNo]').fill(no);
   await p.evaluate(()=>{const box=document.getElementById('dbillL');if(!box.children.length)addLine('dbillL');const r=box.lastElementChild;r.querySelector('.ld').value='Office supplies';r.querySelector('.la').value=S.coa.find(a=>a.type==='expense'&&a.active!==false).code;r.querySelector('.lq').value=1;r.querySelector('.lp').value=100;});};
  const counts=()=>p.evaluate(()=>[S.bills.length,(S.billDrafts||[]).length,(S.billAttachments||[]).length]),choose=files=>form.locator('[data-bill-file]').setInputFiles(files),post=()=>form.locator('button[value=finalize]').click();
  await fill(p,'V-1');assert.match(await form.innerText(),/Vendor's invoice file, required to post[\s\S]*PDF, Word, Excel, JPG or PNG\. Up to 25 MB each/);
  await choose([buf('Vendor bill.pdf','timesheet.pdf'),buf('Locked.pdf','locked.pdf')]);await post();await form.getByText('This PDF is password-protected. Please upload an unlocked copy.').waitFor();await idle(p);
  assert.deepEqual(await counts(),[0,0,0],'a wrong file: nothing is saved or posted');assert.equal(await form.locator('[name=supplierInvNo]').inputValue(),'V-1','the form keeps what was typed');if(OUT)await form.screenshot({path:path.join(OUT,'bill-form.png')});
  let cut=true;await p.route('**/api/files/upload/*/*',r=>cut?r.abort('internetdisconnected'):r.continue());
  await choose([buf('Vendor bill.pdf','timesheet.pdf'),buf('Hours.xlsx','excel.xlsx')]);await post();await form.getByText('Connection lost. Your file was not successfully uploaded.').waitFor();await toast(p,'kept as a draft and was not posted');await idle(p);
  assert.deepEqual(await counts(),[0,1,0]);cut=false;await post();await p.waitForFunction(()=>S.bills.length===1);await idle(p);assert.deepEqual(await counts(),[1,0,2],'the same draft was used and posted with both files');await p.unroute('**/api/files/upload/*/*');
  console.log('PASS vendor bill form: several files; a wrong or interrupted file never posts the bill, and the second try uses the same draft');
  /* ---- a kept draft is not overwritten by a new bill; its files can be added while saving a draft ---- */
  await p.route('**/api/files/upload/*/*',r=>r.abort('internetdisconnected'));await fill(p,'V-2');await choose([buf('Two.pdf','timesheet.pdf',x=>Buffer.concat([x,Buffer.from('\n')]))]);await post();await toast(p,'kept as a draft');await idle(p);await p.unroute('**/api/files/upload/*/*');
  await form.getByRole('button',{name:'Discard'}).click();await fill(p,'V-3');await choose([buf('Three.docx','word.docx')]);await form.locator('button[value=draft]').click();await p.waitForFunction(()=>S.billAttachments.some(a=>a.name==='Three.docx'));await idle(p);
  assert.deepEqual(await p.evaluate(()=>S.billDrafts.map(d=>[d.supplierInvNo,S.billAttachments.filter(a=>a.billId===d.id).length])),[['V-2',0],['V-3',1]]);
  console.log('PASS a new bill does not overwrite the kept draft; files are saved with a draft');
  /* ---- the posted bill ---- */
  const bill=await p.evaluate(()=>S.bills[0].id),open=async(p,tab=true)=>{await p.evaluate(id=>{go('bill','accounting');avOpen('bill',id);},bill);if(tab)await p.locator('#app').getByRole('button',{name:'Attachments',exact:true}).or(p.locator('#app').getByRole('tab',{name:'Attachments',exact:true})).first().click();};
  await p.reload();await ready(p);await open(p);await p.locator('#app [data-ivu-panel] canvas').first().waitFor();if(OUT)await p.screenshot({path:path.join(OUT,'bill-open.png')});
  const add=files=>p.locator('#app form[onsubmit^="return saveBillAttachment"] input[type=file]').setInputFiles(files).then(()=>p.getByRole('button',{name:'Attach file'}).click()),item=n=>p.locator('#app .ivu-list li').filter({hasText:n});
  await add([buf('Photo.jpg','site.jpg'),buf('Again.pdf','timesheet.pdf'),buf('Script.pdf','script.pdf')]);await item('Script.pdf').getByText('Upload blocked because the file failed security validation.').waitFor();
  await item('Again.pdf').getByText('This file is already attached to this vendor bill. (Vendor bill.pdf)').waitFor();await item('Photo.jpg').getByText('Uploaded successfully').waitFor();if(OUT)await p.screenshot({path:path.join(OUT,'bill-attachments.png')});
  await idle(p);await p.locator('#app tr').filter({hasText:'Photo.jpg'}).getByRole('button',{name:'Remove'}).click();await p.waitForFunction(()=>!S.billAttachments.some(a=>a.name==='Photo.jpg'));await idle(p);await p.waitForTimeout(150);
  await p.locator('#app tr').filter({hasText:'Hours.xlsx'}).getByRole('button',{name:'Remove'}).click();await p.waitForFunction(()=>!S.billAttachments.some(a=>a.name==='Hours.xlsx'));await idle(p);await p.waitForTimeout(150);
  await p.locator('#app tr').filter({hasText:'Vendor bill.pdf'}).getByRole('button',{name:'Remove'}).click();await toast(p,'must keep at least one attachment');
  await p.reload();await ready(p);await open(p);const log=await p.locator('#app .od-log').allInnerTexts();assert.match(log.join(),/File attached: Photo\.jpg/);assert.match(log.join(),/File removed: Photo\.jpg/);
  let d=p.waitForEvent('download');await p.locator('#app tr').filter({hasText:'Vendor bill.pdf'}).getByRole('button',{name:'Download'}).click();assert.deepEqual(fs.readFileSync(await (await d).path()),fs.readFileSync(F('timesheet.pdf')));
  console.log('PASS posted bill: shown beside the record, duplicate and unsafe files explained, the last file stays, history recorded');
  /* ---- sales order and purchase order ---- */
  for(const [kind,id,view,app,fn,key] of [['so','SO-1','so','sales','soOpen','soAttachments'],['po','PO-1','po','purchase','poOpen','poAttachments']]){
   await p.evaluate(([v,a,f,id])=>{go(v,a);window[f]?window[f](id):eval(f)(id);},[view,app,fn,id]);const bar=p.locator('#app .df-bar');await bar.waitFor();assert.match(await bar.innerText(),/Up to 25 MB each, 20 files/);
   await bar.locator('input[type=file]').setInputFiles([buf('Signed order.pdf','timesheet.pdf'),buf('Rates.xlsx','excel.xlsx'),buf('Cut.pdf','timesheet.pdf',x=>x.subarray(0,400))]);
   await bar.getByText('2 of 3 files uploaded').waitFor();assert.match(await bar.innerText(),/Unable to open this PDF/);if(OUT)await bar.screenshot({path:path.join(OUT,kind+'-files.png')});await idle(p);
   assert.equal(await p.evaluate(k=>S[k].filter(a=>a.digest).length,key),2);
   await p.waitForTimeout(150);await bar.locator('li').filter({hasText:'Rates.xlsx'}).getByRole('button',{name:'Remove'}).click();await p.waitForFunction(k=>S[k].filter(a=>a.digest).length===1,key);await bar.locator('li').filter({hasText:'Rates.xlsx'}).getByRole('button',{name:'Remove'}).waitFor({state:'detached'});await p.waitForFunction(([l,id])=>S[l].find(x=>x.id===id).notes?.some(n=>/File removed/.test(n.text)),[kind==='so'?'salesOrders':'purchaseOrders',id]);await idle(p);
   assert.match(await p.evaluate(([l,id])=>S[l].find(x=>x.id===id).notes.map(n=>n.text).join('|'),[kind==='so'?'salesOrders':'purchaseOrders',id]),/File attached: Signed order\.pdf[\s\S]*File removed: Rates\.xlsx/);
  }
  await p.locator('#app .df-bar').getByRole('button',{name:'Earlier.png'}).click();await p.locator('.erp-doc-preview img').waitFor();await p.locator('.erp-doc-preview').getByRole('button',{name:'Close'}).click();
  console.log('PASS sales order and purchase order: several files, own result, removal, history; an earlier file still opens');
  /* ---- read only, Arabic ---- */
  const q=await signIn('sara');await q.addInitScript(()=>localStorage.setItem('sumou-erp-language','ar'));await q.goto('/');await ready(q);
  await q.evaluate(()=>{go('po','purchase');poOpen('PO-1');});const bar=q.locator('#app .df-bar');await bar.waitFor();assert.equal(await bar.locator('input[type=file],[data-df-remove]').count(),0);await bar.getByRole('button',{name:'Signed order.pdf'}).click();await q.locator('.erp-doc-preview canvas').first().waitFor();
  await p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await p.reload();await ready(p);await p.evaluate(()=>{go('so','sales');soOpen('SO-1');});await p.locator('#app .df-bar input[type=file]').setInputFiles([buf('مكرر.pdf','timesheet.pdf')]);await p.locator('#app .df-bar').getByText('هذا الملف مرفق بأمر البيع هذا مسبقًا.').waitFor();
  console.log('PASS a read-only user opens files only; Arabic');
  assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();server.closeAllConnections?.();}
})().catch(e=>{console.error(e);process.exit(1);});
