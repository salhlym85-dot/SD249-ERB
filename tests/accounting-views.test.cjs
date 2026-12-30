'use strict';
/* Accounting open views per the Developer Handover (Part B, sections 17-22): lists, open invoice, Pay panel,
   Send panel (by Email and by Post), related documents, Request payment on bills, one open view for register links,
   Arabic. Synthetic data. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'accounting-views-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());p.on('popup',w=>w.close().catch(()=>{}));
 try{
 const pw='UI-test-Sumou-2026';
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'admin',name:'Finance Admin',password:pw},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30,vatNo:'300000000000003'},{id:'c2',name:'Coast Logistics',terms:30}];
 seed.suppliers=[{id:'s1',name:'Site Fuel Supplies',terms:15,vatNo:'310000000000003'}];
 seed.items=[{id:'m1',code:'SA-MT-1',name:'Steel plate',type:'material',salesAccount:'4100',expenseAccount:'5200',unit:'EA',price:1000,cat:'S'}];
 seed.invSettings={...seed.invSettings,costGuard:'warn'}; // these checks are not about purchase cost (material-cost.test.cjs)
 seed.settings={...seed.settings,g1:{deliveredOnly:false,receivedOnly:false,allowDirectBill:true}};
 // Not a test of vendor bill files: the company control is off here (tests/vendor-bill-files covers it).
 seed.settings={...(seed.settings||{}),g1:{...(seed.settings?.g1||{}),billFileRequired:false}};
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const ids=await p.evaluate(async()=>{
  const d0=today(),L=(q,price)=>[{desc:'Steel plate',itemId:'m1',account:'4100',cat:'S',unit:'EA',qty:q,price}];
  const so=[];for(const [i,c] of [[1,'c1'],[2,'c2']]){const cpo=createCustomerPO({customerId:c,custPoNo:'EXT-'+i,date:d0,validFrom:d0,lines:L(10,1000),acceptTerms:'yes'});cpo.status='confirmed';const s=createSalesOrder({cpoId:cpo.id,date:d0});s.status='confirmed';so.push(s);}
  /* Material is delivered before it is invoiced (rule kept by the owner on 23 Dec 2026). */const deliverAll=(so,date)=>{const no=nextDnNo(date);(S.deliveryNotes=S.deliveryNotes||[]).push({id:uid('dn'),no,date,deliveredOn:date,customerId:so.customerId,soId:so.id,invId:'',status:'delivered',rows:so.lines.filter(l=>prodOf(l.itemId)?.type==='material').map(l=>({desc:l.desc,unit:l.unit,qty:l.qty,remarks:'',soLineId:l.id})),project:'',location:'',vehicle:'',driver:'',driverId:'',ref:'',notes:'',preparedBy:'',waybill:'',tripNo:'',receivedBy:'',receivedOn:'',podRef:''});};deliverAll(so[0],d0);deliverAll(so[1],d0);
  const inv1=createInvoice({soId:so[0].id,date:d0});
  const inv2=createInvoice({soId:so[1].id,date:d0,qtys:{[so[1].lines[0].id]:4}});
  recordPartnerPayment('in',{partnerId:'c1',date:d0,amount:inv1.total/2,journal:bankJournals()[0].code,['al_'+inv1.id]:inv1.total/2});
  createCreditNote(inv1.id,'Damaged item');
  const po=createPurchaseOrder({supplierId:'s1',date:d0,lines:[{desc:'Diesel',account:'5200',cat:'S',unit:'L',qty:1000,price:2}]});po.status='approved';
  const bill=createBill({poId:po.id,date:d0,supplierInvNo:'SF-881'});
  save();await new Promise(r=>setTimeout(r,300));
  await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});
  return {inv2:inv2.id,inv2No:inv2.no,bill:bill.id,po:po.no,so:so[1].no,conflict:ERPCloud.state.conflict};
 });
 assert.equal(ids.conflict,null,'seed saved');

 // Lists: one row per document, Odoo columns, status badges; no buttons on rows.
 const heads={inv:/Number\s+Customer\s+Invoice Date\s+Due Date\s+Total\s+Amount Due\s+Status/,cnl:/Number\s+Customer\s+Original invoice/,payin:/Date\s+Number\s+Journal\s+Payment method\s+Customer\s+Amount\s+Status/,bill:/Number\s+Vendor\s+Vendor invoice\s+Bill Date/,je:/Date\s+Number\s+Partner\s+Reference\s+Journal/};
 for(const [v,re] of Object.entries(heads)){
  await p.evaluate(v=>go(v,'accounting'),v);
  const list=p.locator('[data-av-list]');assert.match(await list.innerText(),re,v+' list columns');
  assert.ok(await list.locator('tr.so-row').count()>0,v+' has rows');
  assert.equal(await list.locator('tr.so-row button').count(),0,v+' rows carry no buttons');
 }
 console.log('PASS lists: invoices, credit notes, payments, bills and journal entries');

 // Open invoice: action bar, status steps, related documents.
 await p.evaluate(()=>go('inv','accounting'));await p.locator(`tr[data-av="${ids.inv2}"]`).click();
 // The XML button is hidden from the system (owner, 24 Dec 2026).
 assert.match(await p.locator('#app .od-btns').innerText(),/Send\s+Print \/ Save as PDF\s+Send by Post\s+Pay\s+Preview\s+Credit note\s+Debit note\s+Details/);assert.doesNotMatch(await p.locator('#app').innerText(),/\bXML\b/);
 assert.match(await p.locator('#app .od-steps').innerText(),/Draft\s+Posted\s+Paid/);
 assert.match(await p.locator('#app .av-related').innerText(),new RegExp(ids.so));

 // Pay panel opens inline under the action bar and refuses more than the amount due.
 await p.locator('#app .od-btns button',{hasText:'Pay'}).click();
 assert.ok(await p.evaluate(()=>document.querySelector('#app .od-actions').nextElementSibling?.id==='avPayDlg'),'pay panel under the action bar');
 await p.locator('#avPayDlg input[name=amount]').fill('999999');await p.locator('#avPayDlg button',{hasText:'Create payment'}).click();
 assert.match(await p.locator('#avPayDlg [data-err]').innerText(),/cannot be more than the amount due/);
 await p.locator('#avPayDlg input[name=amount]').fill('1000');await p.locator('#avPayDlg button',{hasText:'Create payment'}).click();
 await p.waitForFunction(()=>!document.getElementById('avPayDlg'));
 assert.match(await p.locator('#app .od-title').innerText(),/Partly paid/);
 assert.match(await p.locator('#app .av-related').innerText(),/RCV-/,'the receipt is linked');
 console.log('PASS open invoice, Pay panel validation and partial payment');

 // Send panel: email needs an address; by Post requests printing. Nothing claims "sent" without proof.
 await p.locator('#app .od-btns button',{hasText:'Send'}).first().click();
 await p.locator('#avSendDlg input[name=to]').fill('');await p.locator('#avSendDlg button',{hasText:'Send'}).click();
 assert.match(await p.locator('#avSendDlg [data-err]').innerText(),/email address/);
 await p.locator('#avSendDlg input[name=byEmail]').uncheck();await p.locator('#avSendDlg input[name=byPost]').check();
 await p.locator('#avSendDlg button',{hasText:'Send'}).click();
 await p.locator('#toast',{hasText:'Print requested for posting'}).waitFor();
 assert.equal(await p.locator('#app .av-ribbon').count(),0,'no "sent" ribbon without proof');
 await p.locator('#app .od-tabs button',{hasText:'Correspondence'}).click();
 await p.locator('#app .act-corr',{hasText:'Print requested for posting'}).waitFor();
 assert.match(await p.locator('#app .act-corr').innerText(),/Last status: Print requested/);
 await p.locator('#app .act-panel',{hasText:'Requested printing'}).waitFor();
 assert.doesNotMatch(await p.locator('#app .act-panel').innerText(),/\bSent\b/);
 console.log('PASS Send panel: email validation and by Post');

 // Vendor bill: Pay, Request payment, attachments tab and the PO link open the same views.
 await p.evaluate(id=>regOpen('bill',id),ids.bill);
 assert.match(await p.locator('#app .od-btns').innerText(),/Pay[\s\S]*Request payment/);
 assert.match(await p.locator('#app .od-tabs').innerText(),/Attachments/);
 await p.locator('#app .av-related .reg-link',{hasText:ids.po}).click();
 await p.locator('#app .od-title h1',{hasText:ids.po}).waitFor();
 assert.equal(await p.locator('.reg-sheet').count(),0,'one open view per document');
 console.log('PASS vendor bill actions and links between documents');

 // Arabic.
 await p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await p.reload();
 await p.waitForFunction(()=>document.documentElement.lang==='ar'&&window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await p.evaluate(id=>regOpen('inv',id),ids.inv2);
 assert.match(await p.locator('#app .od-btns').innerText(),/إرسال[\s\S]*سداد/);
 assert.match(await p.locator('#app .od-steps').innerText(),/مسودة/);
 console.log('PASS Arabic open view');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
