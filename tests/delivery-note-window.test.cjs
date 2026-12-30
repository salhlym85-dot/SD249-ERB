'use strict';
/* Delivery notes in the sales invoice's record window (owner's request, 22 Dec 2026). Isolated server, synthetic data.
   List without an actions column; each action of the old row in its new place per status and role; status change and
   proof of delivery logged; the existing form inside the window (Discard writes nothing, Save logs the line change);
   Create invoice from a delivered note and the invoice logged on the note; print logged; Arabic phone 390. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'dn-window-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
// Status is ticked in the search menu.
const pickStatus=async(p,k,v)=>{await p.evaluate(([k,v])=>{const f=lsState(k).f;if(v)f.values.status=[v];else delete f.values.status;render();},[k,v]);};
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 async function session(username,viewport={width:1440,height:1000}){const ctx=await b.newContext({baseURL:base,viewport,acceptDownloads:true}),p=await ctx.newPage();p.on('pageerror',e=>errors.push(username+': '+e.message));
  p.on('dialog',d=>d.type()==='prompt'?d.accept(/received by/i.test(d.message())?'Site keeper':/Received on/i.test(d.message())?d.defaultValue():'POD-77'):d.accept());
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
 seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30},{id:'c2',name:'Salmaniya Logistics',terms:30}];
 seed.items=[{id:'m1',code:'SA-MT-1',name:'Steel plate',type:'material',salesAccount:'4100',expenseAccount:'5200',unit:'EA',price:1000,cat:'S'}];
 seed.invSettings={...seed.invSettings,costGuard:'warn'}; // these checks are not about purchase cost (material-cost.test.cjs)
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 for(const [username,name,role,permissions] of [['editor','Sales editor','custom',{sales:'write'}],['reader','Reader','viewer']])
  assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username,name,role,permissions,password},headers:{'X-ERP':'1'}})).ok());
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const ids=await p.evaluate(async()=>{
  const d0=today(),L=[{desc:'Steel plate',itemId:'m1',account:'4100',cat:'S',unit:'EA',qty:500,price:1000}];
  ensureInventory();stkApplyReceipt(itemById('m1'),invCfg().defaultWh,{qty:10,unitCost:500,date:d0,ref:'Opening'});
  const cpo=createCustomerPO({customerId:'c1',custPoNo:'EXT-DN',date:d0,validFrom:d0,lines:L,acceptTerms:'yes'});cpo.status='confirmed';
  const so=createSalesOrder({cpoId:cpo.id,date:d0});so.status='confirmed';
  const mk=(qty,st,extra={})=>{const no=nextDnNo(d0),d={id:uid('dn'),no,date:d0,customerId:'c1',soId:so.id,invId:'',project:'Site A',location:'Jubail',vehicle:'TRK 1',driver:'Ali',driverId:'2100000001',ref:'',notes:'',preparedBy:'',rows:[{desc:'Steel plate',unit:'EA',qty,remarks:'',soLineId:so.lines[0].id}],waybill:'',tripNo:'',status:st,receivedBy:'',receivedOn:'',podRef:'',deliveredOn:st==='delivered'?d0:'',...extra};(S.deliveryNotes=S.deliveryNotes||[]).push(d);return d.id;};
  for(let i=0;i<120;i++)mk(1,['planned','loaded','transit'][i%3]);
  const out={planned:mk(5,'planned'),delivered:mk(6,'delivered'),cancelled:mk(1,'cancelled'),so:so.id};
  save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});
  return out;
 });
 assert.equal(await conflict(p),null);
 const open=async(page,id)=>{await page.evaluate(id=>{go('dnote','sales');avOpen('dnote',id);},id);await page.locator('#app .od-title h1').waitFor();};

 // List.
 await p.evaluate(()=>go('dnote','sales'));
 assert.equal((await p.locator('[data-av-list] thead').innerText()).replace(/\s+/g,' ').trim(),'No. Date Customer Sales order Project Vehicle Quantity Invoice Status');
 assert.equal(await p.locator('[data-av-list] tbody button,[data-av-list] tbody select').count(),0,'no buttons on rows');
 await pickStatus(p,'dnote','Loaded');
 assert.ok(await p.evaluate(()=>avRows('dnote').length===40&&avRows('dnote').every(r=>g1DnSt(r.rec)==='loaded')));
 await pickStatus(p,'dnote','');
 await p.evaluate(()=>{avState('dnote').page=1;render();});const rowId=await p.locator('tr[data-av]').nth(3).getAttribute('data-av');
 await p.locator('tr[data-av]').nth(3).focus();await p.keyboard.press('Enter');await p.locator('#app .od-title h1').waitFor();
 await p.locator('.od-crumb button',{hasText:'Delivery notes'}).click();await p.waitForTimeout(150);
 assert.deepEqual(await p.evaluate(()=>[avState('dnote').page,document.activeElement?.dataset?.av]),[1,rowId]);
 const download=p.waitForEvent('download');await p.locator('.av-toolbar button',{hasText:'Export Excel'}).click();
 assert.equal(require('./xlsx-read.cjs')(await (await download).path()).length,124);
 await p.evaluate(()=>{avState('dnote').page=0;});
 console.log('PASS list: no actions column, status filter, late page, Enter, back with state, export');

 // Actions per status and role.
 await open(p,ids.planned);assert.deepEqual(await btns(p),['Edit','Preview','Print','Linked documents','Delete']);assert.equal(await p.locator('.od-btns select').count(),1,'status control');
 await open(p,ids.delivered);assert.deepEqual(await btns(p),['Edit','Create invoice','Preview','Print','Linked documents','Delete']);
 await open(p,ids.cancelled);assert.ok(!(await btns(p)).includes('Create invoice'));
 const E=await session('editor');await E.login();await open(E.p,ids.planned);
 assert.deepEqual(await btns(E.p),['Edit','Preview','Print','Linked documents'],'editor: no Delete (administrator only)');
 const R=await session('reader');await R.login();await open(R.p,ids.planned);
 assert.deepEqual(await btns(R.p),['Preview','Print','Linked documents'],'read-only');assert.equal(await R.p.locator('.od-btns select').count(),0);
 console.log('PASS actions per status (planned, delivered, cancelled) and role (manager, editor, read-only)');

 // Status change and proof of delivery, each logged.
 await open(p,ids.planned);await p.locator('.od-btns select').selectOption('delivered');await settle(p);
 await p.locator('.act-panel',{hasText:'Marked as delivered (from Planned)'}).waitFor();
 await p.locator('.od-btns select').selectOption('pod');await settle(p);
 await p.locator('.act-panel',{hasText:'Proof of delivery received from Site keeper'}).waitFor();
 assert.equal(await p.evaluate(()=>stkQty('m1')),5);
 assert.equal(await p.evaluate(()=>stkValue('m1')),2500);
 assert.equal(await conflict(p),null);
 console.log('PASS status change and proof of delivery logged, single physical issue');

 // Edit inside the window.
 await open(p,ids.delivered);const rev=await p.evaluate(()=>ERPCloud.state.rev);
 await p.locator('.od-btns button',{hasText:'Edit'}).click();const form=p.locator('#deliveryNoteForm');await form.waitFor();
 await form.locator('#dnRows [name=qty]').first().fill('7');
 await p.locator('.od-btns button',{hasText:'Discard'}).click();assert.equal(await p.evaluate(()=>ERPCloud.state.rev),rev,'discard writes nothing');
 await p.locator('.od-btns button',{hasText:'Edit'}).click();await form.waitFor();
 await form.locator('#dnRows [name=qty]').first().fill('7');await form.locator('#dnRows [name=qty]').first().dispatchEvent('change');
 await form.locator('button[type=submit],button:not([type])').first().click();await settle(p);assert.equal(await conflict(p),null);
 await p.locator('#app .od-title h1').waitFor();assert.equal(await p.evaluate(()=>avState('dnote').open),ids.delivered);
 await p.locator('.act-panel',{hasText:'Edited the delivery note'}).first().waitFor();
 const ev=await p.evaluate(id=>S.audit.filter(e=>e.section==='deliveryNotes'&&e.docId===id).at(-1),ids.delivered);
 assert.ok(ev.changes.some(c=>c.f==='line_qty'&&c.row==='1'&&c.from==='6'&&c.to==='7'));
 console.log('PASS edit in the window: Discard writes nothing, Save logs the line change');

 // Create invoice from the delivered note; the invoice is logged on the note.
 await p.locator('.od-btns button',{hasText:'Create invoice'}).click();
 assert.deepEqual(await p.evaluate(()=>[view,draft.dnInv]),['inv',ids.delivered]);
 const invNo=await p.evaluate(async([soId,id])=>{const dn=S.deliveryNotes.find(x=>x.id===id),inv=createInvoice({soId,date:today(),dnIds:[id],qtys:{[dn.rows[0].soLineId]:7}});save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});return inv.no;},[ids.so,ids.delivered]);
 assert.equal(await conflict(p),null);
 await open(p,ids.delivered);await p.locator('.act-panel',{hasText:'Invoice: '+invNo}).waitFor();
 assert.ok(!(await btns(p)).includes('Create invoice'),'nothing left to invoice');assert.ok(!(await btns(p)).includes('Delete'),'invoiced note cannot be deleted');
 await p.locator('.od-tabs button',{hasText:'Linked documents'}).click();assert.match(await p.locator('.od-tab-body').innerText(),new RegExp(invNo.replace(/[/]/g,'\\/')));
 console.log('PASS create invoice from the delivered note; invoice logged on the note; delete no longer offered');

 // Print logged; the printed note is the existing document.
 await p.locator('.od-btns button',{hasText:'Print'}).click();await p.locator('.act-panel',{hasText:'Requested printing of the document'}).waitFor();
 if(OUT)await p.screenshot({path:path.join(OUT,'dn-open.png'),fullPage:true});
 const M=await session('faisal',{width:390,height:800});await M.login();
 await M.p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await M.p.reload();await M.p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await open(M.p,ids.delivered);await M.p.waitForTimeout(300);
 assert.ok(await M.p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no sideways scroll');
 if(OUT)await M.p.screenshot({path:path.join(OUT,'dn-mobile-ar.png'),fullPage:true});
 console.log('PASS print logged; Arabic phone 390 without sideways scroll');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
