'use strict';
/* Quotations in the sales invoice's record window (owner's request, 22 Dec 2026). Isolated server, synthetic data.
   List without an actions column (filters, sort, late page, back with state, export); each action of the old row in
   its new place per status and role; the existing form inside the window (Discard writes nothing, Save logs line
   changes, a new revision is logged); a customer PO registered from an approved quotation is logged on it; print, Word
   and mail are logged honestly; Arabic phone 360 / 390. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'qt-window-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
// Status is ticked in the search menu.
const pickStatus=async(p,k,v)=>{await p.evaluate(([k,v])=>{const f=lsState(k).f;if(v)f.values.status=[v];else delete f.values.status;render();},[k,v]);};
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 async function session(username,viewport={width:1440,height:1000}){const ctx=await b.newContext({baseURL:base,viewport,acceptDownloads:true}),p=await ctx.newPage();p.on('pageerror',e=>errors.push(username+': '+e.message));p.on('dialog',d=>d.accept());
  await p.addInitScript(()=>{window.print=()=>{};window.open=()=>({document:{write(){},close(){}},focus(){},print(){},close(){}});});
  return {ctx,p,login:async()=>{assert.ok((await p.request.fetch('/api/login',{method:'POST',data:{username,password},headers:{'X-ERP':'1'}})).ok());await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');}};}
 const settle=p=>p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
 const conflict=p=>p.evaluate(()=>ERPCloud.state.conflict?.error||null);
 const btns=async p=>(await p.locator('#app .od-btns button').allInnerTexts()).map(x=>x.trim());
 try{
 const A=await session('faisal'),p=A.p;
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.settings={...seed.settings,terms:'Payment within 30 days of the invoice.'};
 seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30,email:'ap@gulf.example'},{id:'c2',name:'Salmaniya Logistics',terms:30,email:'ap@salm.example'}];
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 for(const [username,name,role,permissions] of [['editor','Sales editor','custom',{sales:'write'}],['reader','Reader','viewer']])
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username,name,role,permissions,password},headers:{'X-ERP':'1'}})).ok());
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const ids=await p.evaluate(async()=>{
  const d0=today(),L=q=>[{desc:'Steel plate',account:'4100',cat:'S',unit:'EA',qty:q,price:1000}];
  for(let i=1;i<=400;i++){const q=createQuotation({customerId:i%2?'c1':'c2',date:d0,qkind:i%3?'EQ':'MT',lines:L(i%5+1)});q.status=['draft','review','approved'][i%3];}
  const mk=st=>{const q=createQuotation({customerId:'c1',date:d0,qkind:'MT',transport:50,subject:'Steel supply',lines:L(10)});q.status=st;return q.id;};
  const out={draft:mk('draft'),review:mk('review'),approved:mk('approved')};
  save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});
  return out;
 });
 assert.equal(await conflict(p),null);
 const open=async(page,id)=>{await page.evaluate(id=>{go('qt','sales');avOpen('qt',id);},id);await page.locator('#app .od-title h1').waitFor();};

 // List.
 await p.evaluate(()=>go('qt','sales'));
 assert.equal((await p.locator('[data-av-list] thead').innerText()).replace(/\s+/g,' ').trim(),'No. Revision Date Customer Valid until Pricing Total Status');
 assert.equal(await p.locator('[data-av-list] tbody button').count(),0,'no buttons on rows');
 assert.equal(await p.locator('details.workspace-settings').count(),1,'print settings and standard terms stay under the list');
 await p.locator('select.av-filter').nth(0).selectOption('c1');
 assert.ok(await p.evaluate(()=>avRows('qt').length===203&&avRows('qt').every(r=>r.rec.customerId==='c1')),'customer filter');
 await p.locator('select.av-filter').nth(0).selectOption('');
 await pickStatus(p,'qt','Approved');await p.locator('select.av-filter').nth(1).selectOption('total');
 const filtered=await p.evaluate(()=>avRows('qt').map(r=>r.id));
 assert.ok(await p.evaluate(ids=>ids.every(id=>{const q=S.quotations.find(x=>x.id===id);return docStatus(q)==='approved';})&&ids.every((id,i)=>!i||S.quotations.find(x=>x.id===ids[i-1]).total>=S.quotations.find(x=>x.id===id).total),filtered));
 await p.evaluate(()=>{avState('qt').page=1;render();});
 const row=p.locator('tr[data-av]').nth(5),rowId=await row.getAttribute('data-av');assert.equal(rowId,filtered[85]);
 await row.focus();await p.keyboard.press('Enter');await p.locator('#app .od-title h1').waitFor();
 assert.match(await p.locator('.od-crumb .od-pager').innerText(),new RegExp('^86 / '+filtered.length));
 await p.locator('.od-crumb button',{hasText:'Quotations'}).click();await p.waitForTimeout(150);
 assert.deepEqual(await p.evaluate(()=>{const s=avState('qt');return [s.page,(lsState('qt').f.values.status||[''])[0],s.sort,document.activeElement?.dataset?.av];}),[1,'Approved','total',rowId]);
 const download=p.waitForEvent('download');await p.locator('.av-toolbar button',{hasText:'Export Excel'}).click();
 const xl=require('./xlsx-read.cjs')(await (await download).path());assert.equal(xl.length,filtered.length+1);
 await p.evaluate(()=>{delete lsState('qt').f.values.status;Object.assign(avState('qt'),{st:'',customer:'',sort:'new',page:0});});
 console.log('PASS list: no actions column, filters and sort, late page, Enter, back with state, export');

 // Actions per status and role.
 const all=['Preview','Print','Email','Word (.docx)','Linked documents'];
 // Mark as lost and Cancel quotation (audit, 24 Dec 2026) need the sales cancel permission.
 const close=['Mark as lost','Cancel quotation'];
 const expect={draft:['Edit','Submit for review',...all,...close],review:['Edit','Approve','Back to draft',...all,...close],approved:['Edit','Register customer PO','Create sales order',...all,...close]};
 for(const [k,list] of Object.entries(expect)){await open(p,ids[k]);assert.deepEqual(await btns(p),list,k);}
 const E=await session('editor');await E.login();await open(E.p,ids.review);
 assert.deepEqual(await btns(E.p),['Edit','Approve',...all],'editor: Approve with sales edit access (owner, 29 Dec 2026); no Back to draft without the cancel right');
 const R=await session('reader');await R.login();await open(R.p,ids.approved);
 assert.deepEqual(await btns(R.p),all,'read-only');assert.ok(await R.p.locator('.act-panel').count());
 console.log('PASS actions per status (draft, review, approved) and role (manager, editor, read-only)');

 // Status changes logged.
 await open(p,ids.draft);await p.locator('.od-btns button',{hasText:'Submit for review'}).click();await settle(p);
 await p.locator('.act-panel',{hasText:'Submitted the quotation for review'}).waitFor();
 await p.locator('.od-btns button',{hasText:'Approve'}).click();await settle(p);await p.locator('.act-panel',{hasText:'Approved the quotation'}).waitFor();
 console.log('PASS submit for review and approve, each logged');

 // Edit inside the window: Discard writes nothing; Save logs the line; a new revision is logged.
 await open(p,ids.review);const rev=await p.evaluate(()=>ERPCloud.state.rev);
 await p.locator('.od-btns button',{hasText:'Edit'}).click();const form=p.locator('form[onsubmit="return saveQT(event)"]');await form.waitFor();
 assert.equal(await form.locator('[name=subject]').inputValue(),'Steel supply','form filled from the saved quotation');
 await form.locator('#qtL .lq').first().fill('12');
 await p.locator('.od-crumb .od-pager button').nth(1).click();await p.locator('#avGuard').waitFor();await p.locator('#avGuard button',{hasText:'Stay'}).click();
 await p.locator('.od-btns button',{hasText:'Discard'}).click();
 assert.equal(await p.evaluate(()=>ERPCloud.state.rev),rev,'discard writes nothing');
 await p.locator('.od-btns button',{hasText:'Edit'}).click();await form.waitFor();
 await form.locator('#qtL .lq').first().fill('12');await form.locator('[name=asRevision]').check();await form.locator('[name=payTerms]').selectOption('45D');
 await form.locator('button[value=review]').click();await settle(p);assert.equal(await conflict(p),null);
 await p.locator('#app .od-title h1').waitFor();assert.equal(await p.evaluate(()=>avState('qt').open),ids.review);
 await p.locator('.act-panel',{hasText:'Saved as a new revision RVS-01'}).waitFor();
 const ev=await p.evaluate(id=>S.audit.filter(e=>e.section==='quotations'&&e.docId===id).at(-1),ids.review);
 assert.ok(ev.changes.some(c=>c.f==='line_qty'&&c.row==='1'&&c.from==='10'&&c.to==='12'));
 console.log('PASS edit in the window: Stay, Discard writes nothing, Save logs the line and the new revision');

 // A customer PO registered from the approved quotation is logged on the quotation.
 await open(p,ids.approved);await p.locator('.od-btns button',{hasText:'Register customer PO'}).click();
 const cpoForm=p.locator('#wfOrderForm');await cpoForm.waitFor();
 assert.equal(await cpoForm.locator('[name=quotationId]').inputValue(),ids.approved);
 await cpoForm.locator('[name=custPoNo]').fill('EXT-FROM-QT');await cpoForm.locator('[name=acceptTerms]').check();
 await cpoForm.locator('button[type=submit]').click();await settle(p);assert.equal(await conflict(p),null);
 await open(p,ids.approved);await p.locator('.act-panel',{hasText:/Customer PO registered: CPO-\S+ \(EXT-FROM-QT\)/}).waitFor();
 await p.locator('.od-tabs button',{hasText:'Linked documents'}).click();await p.locator('.od-tab-body button',{hasText:/CPO-/}).click();
 await p.locator('#app .od-title h1',{hasText:/CPO-/}).waitFor();
 console.log('PASS customer PO from the quotation: prefilled, logged on the quotation, linked document opens');

 // Print, Word and mail logged honestly; the print document is the existing one.
 await open(p,ids.approved);await p.locator('.od-btns button',{hasText:'Print'}).click();
 await p.locator('.act-panel',{hasText:'Requested printing of the document'}).waitFor();
 await p.locator('.od-btns button',{hasText:'Email'}).click();await p.locator('#avSendDlg button',{hasText:'Send'}).click();
 await p.locator('.act-panel',{hasText:'Prepared an email in the mail app to ap@gulf.example'}).waitFor();
 assert.doesNotMatch(await p.locator('.act-panel').innerText(),/\bSent\b|Delivered/);
 assert.match(await p.evaluate(id=>docHtml('qt',id),ids.approved),/QT-MT/);
 if(OUT)await p.screenshot({path:path.join(OUT,'qt-open.png'),fullPage:true});
 console.log('PASS print and mail logged, never "sent"; print document unchanged');

 for(const width of [360,390]){const M=await session('faisal',{width,height:800});await M.login();
  await M.p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await M.p.reload();await M.p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await open(M.p,ids.approved);await M.p.waitForTimeout(300);
  assert.ok(await M.p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no sideways scroll at '+width);
  await M.p.locator('.av-mtabs button').nth(1).click();assert.ok(await M.p.locator('.act-panel').isVisible());
  if(OUT)await M.p.screenshot({path:path.join(OUT,`qt-mobile-ar-${width}.png`),fullPage:true});await M.ctx.close();}
 console.log('PASS Arabic phone 360 and 390: log tab in the window, no sideways scroll');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
