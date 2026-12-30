'use strict';
/* Uploading invoice files in the browser: several at once, each with its own result, wrong files, duplicates, a lost
   connection with retry, rights, preview, download, removal, log, limits, backup and restore, Arabic. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'',F=n=>path.join(__dirname,'fixtures/files',n);if(OUT)fs.mkdirSync(OUT,{recursive:true});
const DATA=process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'invoice-files-ui-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026',buf=(name,from,edit=b=>b)=>({name,mimeType:'application/octet-stream',buffer:edit(fs.readFileSync(F(from)))});
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 const signIn=async(username,opt={})=>{const c=await b.newContext({baseURL:base,viewport:{width:1440,height:1000},acceptDownloads:true,...opt}),p=await c.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(username+': '+e.message));p.on('dialog',d=>d.accept());
  assert.ok((await p.request.fetch('/api/'+(username==='faisal'&&!signIn.done?'setup':'login'),{method:'POST',data:{username,name:'Faisal',password},headers:{'X-ERP':'1'}})).ok());signIn.done=true;return p;};
 const ready=p=>p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const open=async(p,id='i1')=>{await p.evaluate(id=>{go('inv','accounting');avOpen('inv',id);},id);await p.locator('#app [data-inv-doc]').waitFor();};
 const shot=(p,n)=>OUT?p.locator('#app [data-inv-doc]').screenshot({path:path.join(OUT,n+'.png')}):null;
 try{
  const p=await signIn('faisal'),H={headers:{'X-ERP':'1'}};
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};seed.customers=[{id:'c1',name:'Al-Robaya Company'}];
  seed.journal=[{id:'i1',date:'2026-12-01',memo:'i1',source:'INV',lines:[{account:'1200',debit:115,credit:0,partner:'c1'},{account:'4100',debit:0,credit:100},{account:'2100',debit:0,credit:15}]}];
  seed.invoices=[{id:'i1',no:'SA-INV-0101',customerId:'c1',date:'2026-12-01',due:'2026-12-31',total:115,net:100,vat:15,ret:0,paidTrade:0,paidRet:0,jeId:'i1',lines:[{desc:'Crane 100T',qty:1,price:100,net:100,vat:15,cat:'S'}],payments:[]}];
  const put=await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},...H});assert.equal(put.status(),200,await put.text());
  for(const [u,x] of [['sara','read'],['omar','write']])assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username:u,name:u,password,role:'custom',permissions:{accounting:'read',sales:x}},...H})).ok());
  await p.goto('/');await ready(p);await open(p);
  const box=(q=p)=>q.locator('#app [data-inv-doc]'),pick=list=>box().locator('[data-inv-attach]').setInputFiles(list),item=name=>box().locator('.ivu-list li').filter({hasText:name}),hint=(q=p)=>box(q).locator('.ivf-clip').getAttribute('title');
  /* turn the pages until the named file is on screen */
  const see=async(name,q=p)=>{const turn=n=>box(q).locator(`[data-inv-turn="${n}"]`),row=box(q).locator('.ivf-file').filter({hasText:name});while(await turn(-1).isEnabled())await turn(-1).click();while(!await row.count())await turn(1).click();return row;};
  const files=()=>p.evaluate(()=>(S.invAttachments||[]).map(a=>a.name).sort());
  assert.match(await hint(),/PDF, Word, Excel, JPG or PNG\. Up to 25 MB each, 20 files and 100 MB at once\./);assert.equal(await box().locator('input[type=file]').count(),1,'one paperclip');assert.equal(await box().locator('[data-inv-turn]').count(),0,'no pages before a file is attached');assert.equal(await box().locator('iframe.av-doc').count(),1);
  /* ---- several files, each with its own result ---- */
  await pick([buf('Customer Timesheet.pdf','timesheet.pdf'),buf('Work Details.xlsx','excel.xlsx'),{name:'Site Confirmation.jpg',mimeType:'image/jpeg',buffer:Buffer.alloc(26*1024*1024,1)},buf('Locked.pdf','locked.pdf'),buf('Cut.pdf','timesheet.pdf',b=>b.subarray(0,400)),buf('run.exe','site.png'),buf('Script.pdf','script.pdf'),buf('Letter.doc','word.doc')]);
  await box().locator('.ivu-sum').waitFor({timeout:40000});
  const text=async n=>(await item(n).locator('.ivu-state').innerText()).trim();
  assert.deepEqual(await Promise.all(['Customer Timesheet.pdf','Work Details.xlsx','Site Confirmation.jpg','Locked.pdf','Cut.pdf','run.exe','Script.pdf','Letter.doc'].map(text)),['Uploaded successfully','Uploaded successfully','Failed: File exceeds the maximum allowed size of 25 MB.','Failed: This PDF is password-protected. Please upload an unlocked copy.','Failed: Unable to open this PDF. Please upload a valid document.','Failed: This file format is not supported.','Failed: Upload blocked because the file failed security validation.','Uploaded successfully']);
  assert.equal(await box().locator('.ivu-sum').innerText(),'3 of 8 files uploaded');assert.deepEqual(await files(),['Customer Timesheet.pdf','Letter.doc','Work Details.xlsx']);await shot(p,'results');
  console.log('PASS several files at once: each has its own result and one failure does not stop the others');
  /* ---- after a refresh, preview, download ---- */
  await p.reload();await ready(p);await open(p);
  assert.equal(await box().locator('[data-inv-page]').innerText(),'1 / 4');assert.equal(await box().locator('iframe.av-doc').count(),1,'the invoice comes first');
  await box().locator('[data-inv-turn="1"]').click();assert.equal(await box().locator('[data-inv-page]').innerText(),'2 / 4');assert.equal(await box().locator('iframe.av-doc').count(),0);await box().locator('.ivf-page canvas').first().waitFor();await shot(p,'page-pdf');
  await p.evaluate(()=>render());assert.equal(await box().locator('[data-inv-page]').innerText(),'2 / 4','a redraw keeps the page');await open(p);assert.equal(await box().locator('[data-inv-page]').innerText(),'1 / 4','opening again shows the invoice');await shot(p,'page-invoice');
  await see('Customer Timesheet.pdf');
  await box().getByRole('button',{name:'Customer Timesheet.pdf'}).click();const view=p.locator('.erp-doc-preview');await view.locator('canvas').waitFor();assert.match(await view.innerText(),/1 \/ 2/);await view.getByRole('button',{name:'Close'}).click();
  await (await see('Work Details.xlsx')).getByRole('button',{name:'Work Details.xlsx'}).click();await view.getByText('Word and Excel files open in their own app').waitFor();await view.getByRole('button',{name:'Close'}).click();
  let d=p.waitForEvent('download');await (await see('Work Details.xlsx')).getByRole('button',{name:'Download'}).click();d=await d;assert.equal(d.suggestedFilename(),'Work Details.xlsx');assert.deepEqual(fs.readFileSync(await d.path()),fs.readFileSync(F('excel.xlsx')));
  console.log('PASS files stay after a refresh; PDF preview and download');
  /* ---- duplicate ---- */
  await pick([buf('Same content.pdf','timesheet.pdf')]);await item('Same content.pdf').getByText('This file is already attached to this invoice. (Customer Timesheet.pdf)').waitFor();await shot(p,'duplicate');
  await item('Same content.pdf').getByRole('button',{name:'Cancel'}).click();assert.equal(await item('Same content.pdf').count(),0);assert.equal((await files()).length,3);
  await pick([buf('Same content.pdf','timesheet.pdf')]);await item('Same content.pdf').getByRole('button',{name:'Upload as a separate copy'}).click();await p.waitForFunction(()=>S.invAttachments.length===4);
  console.log('PASS duplicate: warning with the existing name, cancel, or a separate copy');
  /* ---- connection lost in the middle, retry continues ---- */
  const crc=require(repo+'/public/js/file-rules').crc32,photo=(()=>{const x=fs.readFileSync(F('site.png')),pad=Buffer.alloc(4*1024*1024,5),h=Buffer.alloc(8),c=Buffer.alloc(4);h.writeUInt32BE(pad.length,0);h.write('teSt',4);c.writeUInt32BE(crc(h.subarray(4),pad),0);return Buffer.concat([x.subarray(0,33),h,pad,c,x.subarray(33)]);})();
  let sent=[],cut=true;await p.route('**/api/files/upload/*/*',r=>{const i=Number(r.request().url().split('/').pop());if(cut&&i>=2)return r.abort('internetdisconnected');sent.push(i);return r.continue();});
  await pick([{name:'Site photo.png',mimeType:'image/png',buffer:photo},buf('Second.png','site.png')]);
  const row=item('Site photo.png');await row.getByText('Connection lost. Your file was not successfully uploaded.').waitFor();assert.match(await row.innerText(),/Retry available/);
  await p.waitForFunction(()=>S.invAttachments.some(a=>a.name==='Second.png'),null,{timeout:15000});assert.ok(!(await files()).includes('Site photo.png'),'no broken record');await shot(p,'retry');
  cut=false;await item('Site photo.png').getByRole('button',{name:'Retry'}).click();await p.waitForFunction(()=>S.invAttachments.some(a=>a.name==='Site photo.png'),null,{timeout:20000});
  assert.deepEqual(sent.sort(),[0,0,1,2,3,4],'only the missing parts were sent again');assert.equal((await files()).filter(x=>x==='Site photo.png').length,1);await p.unroute('**/api/files/upload/*/*');
  console.log('PASS a lost connection shows the error beside the file; Retry sends only what is missing');
  /* ---- removal: refused without a connection, blocked during an upload, recorded ---- */
  const idle=()=>p.waitForFunction(()=>!ivuActive('i1')&&!ERPCloud.state.pending&&!ERPCloud.state.sending);await idle();await p.waitForTimeout(150);
  const remove=async()=>(await see('Letter.doc')).getByRole('button',{name:'Remove'}).click();
  await p.route('**/api/files',r=>r.abort('internetdisconnected'));await remove();await p.waitForFunction(()=>/The file was not removed\. Connection lost\./.test(document.getElementById('toast').textContent));assert.ok((await files()).includes('Letter.doc'));await p.unroute('**/api/files');
  // Keep the upload genuinely in flight until the removal guard has been observed.
  // A fixed network delay races slower CI machines and can finish before the click.
  let releaseSlow;const heldSlow=new Promise(resolve=>{releaseSlow=resolve;});
  await p.route('**/api/files/upload/*/*',async r=>{await heldSlow;return r.continue();});
  try{await pick([buf('Slow.jpg','site.jpg')]);await item('Slow.jpg').getByText('Uploading').waitFor();await remove();await p.waitForFunction(()=>/Wait until the upload/.test(document.getElementById('toast').textContent));}finally{releaseSlow();}
  await p.waitForFunction(()=>S.invAttachments.some(a=>a.name==='Slow.jpg'));await p.unroute('**/api/files/upload/*/*');await idle();await p.waitForTimeout(150);
  await remove();await p.waitForFunction(()=>!S.invAttachments.some(a=>a.name==='Letter.doc'));await p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
  await p.reload();await ready(p);await open(p);const log=p.locator('#app .av-below');await log.getByText('File removed: Letter.doc').waitFor();await log.getByText('File attached: Site photo.png').waitFor();
  if(OUT)await log.screenshot({path:path.join(OUT,'log.png')});
  console.log('PASS removal needs a connection and a finished upload; uploads and removals are in the invoice Log');
  /* ---- too many files ---- */
  await pick(Array.from({length:21},(_,i)=>buf('n'+i+'.jpg','site.jpg')));await box().getByText('Maximum 20 files can be uploaded at once.').waitFor();
  /* ---- a user who may only read ---- */
  const q=await signIn('sara');await q.goto('/');await ready(q);await open(q);assert.equal(await box(q).locator('input[type=file], [data-inv-remove]').count(),0);
  await (await see('Customer Timesheet.pdf',q)).getByRole('button').first().click();await q.locator('.erp-doc-preview canvas').waitFor();
  assert.equal((await q.request.fetch('/api/files',{method:'POST',data:{},...H})).status(),403);
  console.log('PASS the number limit; a read-only user can open files but not add or remove them');
  /* ---- limits in the controls screen ---- */
  await p.evaluate(()=>go('sctl'));const f=p.locator('form[onsubmit="return g1SaveCfg(event)"]');assert.equal(await f.locator('[name=if_fileMB]').inputValue(),'25');if(OUT)await f.screenshot({path:path.join(OUT,'limits.png')});
  await f.locator('[name=if_fileMB]').fill('3');await f.getByRole('button',{name:'Save controls'}).click();await p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending&&S.settings.invoiceFiles.fileMB===3);
  await open(p);assert.match(await hint(),/Up to 3 MB each/);await pick([{name:'Four MB.png',mimeType:'image/png',buffer:photo}]);await item('Four MB.png').getByText('File exceeds the maximum allowed size of 3 MB.').waitFor();
  console.log('PASS the administrator changes the limits');
  /* ---- backup and restore ---- */
  await p.evaluate(()=>{go('set');stlOpen('data');});const card=p.locator('.card').filter({hasText:'Export attached files (partial ZIP)'}).last();d=p.waitForEvent('download');await card.getByRole('button',{name:'Export attached files (partial ZIP)'}).click();const zip=await (await d).path();
  assert.ok(fs.statSync(zip).size>4*1024*1024);const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(path.join(DATA,'files.sqlite')),all=db.prepare('SELECT digest FROM file_store').all().length;db.exec('PRAGMA busy_timeout=3000;DELETE FROM file_parts;DELETE FROM file_store');
  await open(p);await (await see('Customer Timesheet.pdf')).getByRole('button',{name:'Download'}).click();await p.waitForFunction(()=>/This file is not available/.test(document.getElementById('toast').textContent));
  await p.evaluate(()=>go('set'));await card.locator('input[accept^=".zip"]').setInputFiles({name:'b.zip',mimeType:'application/zip',buffer:fs.readFileSync(zip)});await card.getByText(/\d+ files restored/).waitFor({timeout:30000});
  assert.ok(db.prepare('SELECT digest FROM file_store').all().length>=all-1);db.close();
  await open(p);d=p.waitForEvent('download');await (await see('Site photo.png')).getByRole('button',{name:'Download'}).click();assert.deepEqual(fs.readFileSync(await (await d).path()),photo);
  console.log('PASS backup of all invoice files as a ZIP, and restore after the files were lost');
  /* ---- session ended, Arabic ---- */
  const o=await signIn('omar');await o.addInitScript(()=>localStorage.setItem('sumou-erp-language','ar'));await o.goto('/');await ready(o);await open(o);assert.match(await hint(o),/حتى 3 ميجابايت للملف/);
  await box(o).locator('[data-inv-attach]').setInputFiles([buf('عقد.pdf','timesheet.pdf',x=>x.subarray(0,300)),buf('صورة الموقع.jpg','site.jpg',x=>Buffer.concat([x,Buffer.from([0])]))]);await box(o).locator('.ivu-sum').waitFor();
  assert.match(await box(o).locator('.ivu-list').innerText(),/تعذّر فتح ملف PDF[\s\S]*تم الرفع بنجاح/);await shot(o,'arabic');
  await o.context().clearCookies();await box(o).locator('[data-inv-attach]').setInputFiles([buf('late.docx','word.docx')]);await box(o).locator('.ivu-list').getByText('انتهت جلستك').waitFor();
  console.log('PASS Arabic messages; an ended session is explained');
  assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();server.closeAllConnections?.();}
})().catch(e=>{console.error(e);process.exit(1);});
