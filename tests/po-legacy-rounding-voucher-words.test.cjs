'use strict';
/* Synthetic isolated company: UI/preview/Word totals cannot disagree; old drafts are corrected only by
   an explicit edit, with no posting. Approved orders and linked drafts cannot be auto-repriced.
   Actual voucher and journal print routes use one complete English/Arabic amount in words. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const repo=path.resolve(__dirname,'..');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'po-legacy-rounding-'));
process.env.DATA_DIR=temp;process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--no-sandbox']});
 try{
  const context=await b.newContext({baseURL:base,viewport:{width:1440,height:1000}});
  const p=await context.newPage(),errors=[],dialogs=[];let approveDialog=false;
  p.on('pageerror',e=>errors.push(e.message));p.on('dialog',async d=>{dialogs.push(d.message());if(approveDialog)await d.accept();else await d.dismiss();});
  assert.equal((await p.request.fetch('/api/setup',{method:'POST',data:{username:'admin',name:'Test Admin',password:'UI-test-Sumou-2026'},headers:{'X-ERP':'1'}})).status(),200);
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Synthetic Purchase Company',nameAr:'شركة اختبار',vatNo:'300000000000003',crn:'1010000000',street:'Sample Street',city:'Riyadh',postal:'12345'};
  seed.customers=[{id:'customer',name:'Example customer',terms:30,vatNo:'310000000000003'}];
  seed.suppliers=[{id:'vendor',name:'Example vendor',terms:30,vatNo:'311111111100003'}];
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof poLegacyRatePlan==='function');
  const flush=()=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},30);});return ERPCloud.state.conflict?.error||null;});
  const ids=await p.evaluate(()=>{
   const month=(price)=>({desc:'Monthly rental',account:'5200',cat:'S',unit:'HR',qty:260,price,monthRate:10000});
   const make=(price,status)=>{const p=createPurchaseOrder({supplierId:'vendor',date:today(),vatShow:true,kind:'equipment',lines:[month(price)]});p.status=status;return p.id;};
   const draft=make(38.4615,'draft'),approved=make(38.4615,'approved'),fresh=make(38.461538,'draft');
   // Old and new hourly rates differ by four and six decimals, respectively, in actual constructor output.
   save();return {draft,approved,fresh,journals:S.journal.length,bills:S.bills.length};
  });
  assert.equal(await flush(),null);
  const read=id=>p.evaluate(id=>JSON.parse(JSON.stringify(S.purchaseOrders.find(x=>x.id===id))),id);
  const old=await read(ids.draft),historical=await read(ids.approved),newPO=await read(ids.fresh);
  assert.deepEqual([old.lines[0].price,old.net,old.vat,old.total],[38.4615,9999.99,1500,11499.99]);
  assert.deepEqual([newPO.lines[0].price,newPO.net,newPO.vat,newPO.total],[38.461538,10000,1500,11500]);
  // The Node endpoint and shared (Worker) commercial guard independently reject a forged correction.
  const forged=async(id,corrupt=false)=>{
   const data=await (await p.request.get('/api/data')).json();
   const rows=data.data.purchaseOrders;
   const order=rows.find(x=>x.id===id);
   Object.assign(order.lines[0],{price:38.461538,net:10000,vat:1500});
   Object.assign(order,{net:10000,vat:1500,total:corrupt?11499.99:11500});
   const res=await p.request.fetch('/api/data',{method:'PATCH',data:{baseRev:data.rev,changes:{purchaseOrders:rows},remove:[]},headers:{'X-ERP':'1'}});
   return [res.status(),JSON.stringify(await res.json())];
  };
  const denied=await forged(ids.approved),badTotal=await forged(ids.draft,true);
  assert.equal(denied[0],422);assert.match(denied[1],/commercial_po_legacy_rate_protected/);
  assert.equal(badTotal[0],422);assert.match(badTotal[1],/commercial_po_legacy_rate_amounts/);
  const approvalData=await (await p.request.get('/api/data')).json();approvalData.data.purchaseOrders.find(x=>x.id===ids.draft).status='approved';
  const bypass=await p.request.fetch('/api/data',{method:'PATCH',data:{baseRev:approvalData.rev,changes:{purchaseOrders:approvalData.data.purchaseOrders},remove:[]},headers:{'X-ERP':'1'}});
  assert.equal(bypass.status(),422);assert.match(JSON.stringify(await bypass.json()),/commercial_po_legacy_rate_before_approval/);
  const guard=require(repo+'/server/commercial-integrity').transitionCommercial;
  const corrected=JSON.parse(JSON.stringify(old));Object.assign(corrected.lines[0],{price:38.461538,net:10000,vat:1500});Object.assign(corrected,{net:10000,vat:1500,total:11500});
  for(const key of ['bills','billDrafts','poReceipts','supplierTimesheets']){
   const linked={id:'existing-link',poId:old.id};
   assert.ok(guard({purchaseOrders:[corrected],[key]:[linked]},{purchaseOrders:[old],[key]:[linked]}).some(x=>x.code==='commercial_po_legacy_rate_protected'),key+' blocks direct patch');
  }
  assert.deepEqual(guard({purchaseOrders:[corrected]},{purchaseOrders:[old]}),[]);
  // For a mixed order the stored price already embodies any trade discount, matching calcLines:
  // keep a discounted material and a zero-rated mobilisation charge unchanged by the rental-rate repair.
  const mixed=await p.evaluate(id=>{
   const rec=JSON.parse(JSON.stringify(S.purchaseOrders.find(l=>l.id===id)));
   rec.lines.push({id:'discounted-material',desc:'Discounted material',qty:2,price:45,disc:10,unit:'EA',cat:'S',net:90,vat:13.5},
     {id:'mobilisation',desc:'MOB / DEMOB – equipment',qty:1,price:120,mobRow:true,unit:'LUMP',cat:'Z',net:120,vat:0});
   rec.net=10209.99;rec.vat=1513.5;rec.total=11723.49;
   const plan=poLegacyRatePlan(rec),copy=vendorCopy(rec);
   return {rec,plan,copy};
  },ids.draft);
  assert.equal(mixed.plan.count,1);
  assert.deepEqual(mixed.plan.next.rows.slice(1),mixed.rec.lines.slice(1));
  assert.deepEqual([mixed.plan.next.net,mixed.plan.next.vat,mixed.plan.next.total],[10210,1513.5,11723.5]);
  assert.deepEqual([mixed.copy.net,mixed.copy.vat,mixed.copy.total],[10209.99,1513.5,11723.49]);
  const mixedAfter={...mixed.rec,...{lines:mixed.plan.next.rows,net:mixed.plan.next.net,vat:mixed.plan.next.vat,total:mixed.plan.next.total}};
  assert.deepEqual(guard({purchaseOrders:[mixedAfter]},{purchaseOrders:[mixed.rec]}),[]);
  const open=async id=>{await p.evaluate(()=>go('po','purchase'));if(await p.locator('[data-po-list]').count()===0)await p.evaluate(()=>poBack());await p.locator(`tr[data-po="${id}"]`).click();};
  const summary=()=>p.locator('.od-tot tr').allInnerTexts();
  const preview=async(expected,legacy)=>{
   await p.locator('#app [data-doc-preview]').click();
   const dialog=p.getByRole('dialog',{name:'Document preview'});
   await dialog.waitFor();
   const fr=dialog.frameLocator('iframe'),tot=fr.locator('.doc-summary td:last-child');
   await tot.last().waitFor();
   assert.deepEqual((await tot.allTextContents()).map(t=>t.replace(/[^0-9,.]/g,'')),expected);
   assert.equal(await fr.locator('[data-po-legacy-rate-note]').count(),legacy?1:0);
   if(legacy)assert.match(await fr.locator('[data-po-legacy-rate-note]').innerText(),/-0\.01 SAR/);
   assert.match(await fr.locator('.tbl tbody').innerText(),/Monthly\s+1\s+10,000\.00/);
   await dialog.getByRole('button',{name:'Close'}).click();
  };
  const word=async(id,expected,legacy)=>{
   const dest=path.join(temp,id.replace(/\//g,'_')+'.docx');
   const data=await p.evaluate(async id=>Array.from(new Uint8Array(await poDocxBlob(S.purchaseOrders.find(x=>x.id===id)).arrayBuffer())),id);
   fs.writeFileSync(dest,Buffer.from(data));
   const xml=execFileSync('python3',['-I','-c','import zipfile,sys;sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read("word/document.xml"))',dest]).toString();
   assert.ok(xml.includes('SAR '+expected),id+': Word uses stored amount');
   assert.equal(xml.includes('Legacy hourly-rate rounding:'),legacy);
  };
  await open(ids.draft);
  assert.match((await summary()).join(' '),/9,999\.99 SAR[\s\S]*1,500\.00 SAR[\s\S]*11,499\.99 SAR/);
  assert.match(await p.locator('[data-po-legacy-rate-alert]').innerText(),/11,499\.99[\s\S]*11,500\.00/);
  await preview(['9,999.99','1,500.00','11,499.99'],true);await word(ids.draft,'11,499.99',true);
  assert.deepEqual(await read(ids.draft),old,'read and print are nonmutating');
  await p.locator('[data-po-confirm]').click();assert.equal((await read(ids.draft)).status,'draft','old draft needs explicit correction before approval');
  let fix=p.locator('[data-po-legacy-rate-fix]');
  await fix.click();assert.deepEqual(await read(ids.draft),old,'declining confirmation leaves draft untouched');
  assert.match(dialogs.at(-1),/11,499\.99 SAR → 11,500\.00 SAR/);
  // A supplier bill draft is also a linked financial record, even without a posting.
  assert.equal(await p.evaluate(id=>{const p=S.purchaseOrders.find(x=>x.id===id),prev=S.billDrafts;S.billDrafts=[...(prev||[]),{id:'unposted',poId:id}];try{return puLegacyRateUnused(p)&&puRepairLegacyRates(id);}finally{S.billDrafts=prev;}},ids.draft),false);
  assert.deepEqual(await read(ids.draft),old);
  approveDialog=true;
  await fix.click();assert.equal(await flush(),null);
  const fixed=await read(ids.draft);
  assert.deepEqual([fixed.lines[0].price,fixed.net,fixed.vat,fixed.total],[38.461538,10000,1500,11500]);
  assert.deepEqual([fixed.id,fixed.no,fixed.date,fixed.status,fixed.lines[0].id,fixed.lines[0].qty,fixed.lines[0].monthRate],[old.id,old.no,old.date,'draft',old.lines[0].id,260,10000]);
  assert.equal(fixed.revision,1);assert.match(fixed.notes.at(-1).text,/11,499\.99 → 11,500\.00/);
  assert.ok(await p.evaluate(id=>S.audit.some(a=>a.section==='purchaseOrders'&&a.ref===id&&a.action==='Updated'&&String(a.detail||'').includes('total 11499.99 → 11500')),fixed.no),'server-written audit logs the exact old and new totals');
  assert.deepEqual(await p.evaluate(()=>[S.journal.length,S.bills.length]),[ids.journals,ids.bills],'no accounting or bill posting');
  await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof poLegacyRatePlan==='function');
  await open(ids.draft);assert.equal((await read(ids.draft)).total,11500,'correction persisted through server and reload');
  assert.equal(await p.locator('[data-po-legacy-rate-fix]').count(),0);
  await preview(['10,000.00','1,500.00','11,500.00'],false);await word(ids.draft,'11,500.00',false);
  await open(ids.approved);
  assert.equal(await p.locator('[data-po-legacy-rate-fix]').count(),0);
  assert.equal(await p.evaluate(id=>puRepairLegacyRates(id),ids.approved),false,'direct invocation cannot revise an approved order');
  await preview(['9,999.99','1,500.00','11,499.99'],true);await word(ids.approved,'11,499.99',true);
  assert.deepEqual(await read(ids.approved),historical,'historic order retained exactly');
  await open(ids.fresh);assert.equal(await p.locator('[data-po-legacy-rate-alert]').count(),0);
  await preview(['10,000.00','1,500.00','11,500.00'],false);
  assert.deepEqual(await read(ids.fresh),newPO);
  // Unrelated/repriced/misapplied VAT cases must not qualify.
  assert.deepEqual(await p.evaluate(id=>{
   const rec=S.purchaseOrders.find(x=>x.id===id),clone=()=>JSON.parse(JSON.stringify(rec));
   const bad=clone();bad.lines[0].vat=1499;bad.vat=1499;bad.total=11498.99;
   return [poLegacyRatePlan(bad),poLegacyRatePrice({...rec.lines[0],price:39}),poLegacyRatePrice({...rec.lines[0],unit:'EA'}),poLegacyRatePrice({...rec.lines[0],mobRow:true})];
  },ids.approved),[null,null,null,null]);
  console.log('PASS purchase order UI, preview and Word: old 11,499.99 saved, explicit audited draft correction to 11,500.00, no posting, approved order unchanged');

  // Render the true print routes with isolated synthetic records. Restore temporary in-memory fixtures after
  // generating documents; they are not persisted or posted. Capture the print pop-up with exactly its HTML.
  const vouchers=await p.evaluate(()=>{
   let html='',opened=window.open;const journal=S.journal,payments=S.payments,requests=S.payRequests;
   try{
    window.open=()=>({document:{write(x){html=x;},close(){}}});
    S.payments=[{id:'recv',no:'RCPT-TEST',date:today(),partnerId:'customer',kind:'in',account:'1100',amount:1000,allocations:[],advance:1000},
      {id:'pay',no:'PAY-TEST',date:today(),partnerId:'vendor',kind:'out',account:'1100',amount:1000.25,allocations:[],advance:1000.25}];
    S.journal=[{id:'JV-TEST',date:today(),source:'JE',memo:'Test',lines:[{account:'1100',debit:1000,credit:0},{account:'4000',credit:1000,debit:0}]},
      {id:'CV-TEST',date:today(),source:'PAY',voucher:{kind:'expense',party:'Example',cash:'1100',amount:1000.25,reason:'Synthetic voucher'},lines:[{account:'5200',debit:1000.25,credit:0},{account:'1100',credit:1000.25,debit:0}]}];
    S.payRequests=[{id:'req',no:'PR-TEST',date:today(),supplierId:'vendor',amount:1000,requestedBy:'Synthetic'}];
    const print=(f,id)=>{html='';f(id);return html;};
    return [print(vcPrint,'recv'),print(vcPrint,'pay'),print(jvPrint,'JV-TEST'),print(cvPrint,'CV-TEST'),print(prPrint,'req')];
   }finally{window.open=opened;S.journal=journal;S.payments=payments;S.payRequests=requests;}
  });
  const check=await context.newPage();
  for(const [i,html] of vouchers.entries()){
   assert.ok(html,'actual route produced voucher HTML '+i);
   await check.setContent(html,{waitUntil:'load'});
   const words=await check.locator('.words').innerText();
   assert.equal((words.match(/\bonly\b/gi)||[]).length,1,words);
   assert.equal((words.match(/فقط لا غير/g)||[]).length,1,words);
   assert.match(words,/One Thousand Saudi Riyals(?: and Twenty-Five Halalas)? Only/i);
   assert.match(words,/ألف ريال سعودي(?: وخمسة وعشرون هللة)? فقط لا غير/);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS receipt and payment vouchers, cash and journal vouchers, and payment request print: exactly one English and one Arabic closing phrase');
 }finally{await b.close();server.close();}
})().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1);});
