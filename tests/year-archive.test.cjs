'use strict';
/* Year archive: finished records of a closed year leave the live data, balances stay identical,
   open items stay live, the archive can be read, and restore puts everything back. Synthetic data only. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'years-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const Y=new Date().getFullYear()-1;
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:1000}});const p=await ctx.newPage();
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'admin',name:'Finance Admin',password:'UI-test-Sumou-2026'},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.fyStart=Y+'-01-01';
 seed.company={...seed.company,nameEn:'Archive Test Co.',nameAr:'شركة اختبار الأرشفة',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'Customer One',terms:30},{id:'c2',name:'Customer Two',terms:30},{id:'c3',name:'Customer Three',terms:30}];
 seed.suppliers=[{id:'s1',name:'Supplier One',terms:30,vatNo:'310000000000003'}];
 seed.items=[{id:'m1',code:'MT-1',name:'Steel plate',type:'material',salesAccount:'4100',expenseAccount:'5200',unit:'EA',price:1000,cat:'S'}];
 seed.invSettings={...seed.invSettings,costGuard:'warn'}; // purchase cost is covered by material-cost.test.cjs
 seed.settings={...seed.settings,g1:{allowDirectInvoice:true,allowDirectBill:true,deliveredOnly:false,receivedOnly:false}};
 // Not a test of vendor bill files: the company control is off here (tests/vendor-bill-files covers it).
 seed.settings={...(seed.settings||{}),g1:{...(seed.settings?.g1||{}),billFileRequired:false}};
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const settle=()=>p.evaluate(()=>new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);}));
 const log=await p.evaluate(async Y=>{
  const out={};
  const flush=async()=>{save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},30);});if(ERPCloud.state.conflict)throw Error(JSON.stringify(ERPCloud.state.conflict));};const d=m=>Y+'-'+m;const bank=bankJournals()[0].code;
  const line=(desc,price)=>[{desc,account:'4100',cat:'S',qty:1,price}];
  const inv=(c,date,price)=>createInvoice({direct:true,customerId:c,date,lines:line('Service '+date,price)});
  const A=inv('c1',d('03-10'),1000);await flush();recordPartnerPayment('in',{partnerId:'c1',date:d('03-20'),amount:A.total,journal:bank,['al_'+A.id]:A.total});
  const B=inv('c1',d('06-01'),2000);
  const C=inv('c2',d('07-01'),3000);await flush();recordPartnerPayment('in',{partnerId:'c2',date:d('07-10'),amount:1000,journal:bank,['al_'+C.id]:1000});
  const D=inv('c2',d('10-01'),400);await flush();createCreditNote(D.id,'Wrong price');
  recordPartnerPayment('in',{partnerId:'c2',date:d('08-01'),amount:500,journal:bank});
  await flush();recordPartnerPayment('in',{partnerId:'c3',date:d('08-05'),amount:750,journal:bank});
  await flush();const X=createBill({direct:true,supplierId:'s1',date:d('04-01'),supplierInvNo:'SX-1',lines:[{desc:'Rent',account:'5200',cat:'S',qty:1,price:2000}]});
  await flush();recordPartnerPayment('out',{partnerId:'s1',date:d('04-15'),amount:X.total,journal:bank,['al_'+X.id]:X.total});
  const Yb=createBill({direct:true,supplierId:'s1',date:d('05-01'),supplierInvNo:'SX-2',lines:[{desc:'Fuel',account:'5200',cat:'S',qty:1,price:700}]});
  post(d('09-01'),'Manual accrual',[{account:'5200',debit:150},{account:'1000',credit:150}],'JE');
  // A full sales chain: customer PO, sales order, invoice, receipt.
  const cpo=createCustomerPO({customerId:'c1',custPoNo:'PO-77',date:d('02-01'),validFrom:d('02-01'),acceptTerms:'yes',lines:[{desc:'Steel plate',itemId:'m1',account:'4100',cat:'S',unit:'EA',qty:2,price:1000}]});
  cpo.status='confirmed';const so=createSalesOrder({cpoId:cpo.id,date:d('02-02')});so.status='confirmed';
  await flush();/* Material is delivered before it is invoiced (rule kept by the owner on 23 Dec 2026). */const deliverAll=(so,date)=>{const no=nextDnNo(date);(S.deliveryNotes=S.deliveryNotes||[]).push({id:uid('dn'),no,date,deliveredOn:date,customerId:so.customerId,soId:so.id,invId:'',status:'delivered',rows:so.lines.filter(l=>prodOf(l.itemId)?.type==='material').map(l=>({desc:l.desc,unit:l.unit,qty:l.qty,remarks:'',soLineId:l.id})),project:'',location:'',vehicle:'',driver:'',driverId:'',ref:'',notes:'',preparedBy:'',waybill:'',tripNo:'',receivedBy:'',receivedOn:'',podRef:''});};deliverAll(so,d('02-04'));const SI=createInvoice({soId:so.id,date:d('02-05')});await flush();recordPartnerPayment('in',{partnerId:'c1',date:d('02-25'),amount:SI.total,journal:bank,['al_'+SI.id]:SI.total});
  const E=inv('c1',(Y+1)+'-01-15',800);
  await flush();S.settings={...S.settings,lockDate:Y+'-12-31'};
  await flush();
  Object.assign(out,{A:A.id,B:B.id,C:C.id,D:D.id,X:X.id,Yb:Yb.id,SI:SI.id,so:so.id,cpo:cpo.id,E:E.id});
  return out;
 },Y);
 await settle();
 const api=async(route,method='GET',data)=>{const r=await p.request.fetch('/api/'+route,{method,data,headers:{'X-ERP':'1'}});return {status:r.status(),body:await r.json()};};
 const snapshot=async()=>(await api('data')).body;
 const tb=data=>{const m=new Map();for(const e of data.journal)for(const l of e.lines){const k=l.account+'|'+(l.partner||'');m.set(k,(m.get(k)||0)+Math.round((l.debit||0)*100)-Math.round((l.credit||0)*100));}return Object.fromEntries([...m].filter(([,v])=>v).sort());};
 const accounts=data=>{const m=new Map();for(const e of data.journal)for(const l of e.lines)m.set(l.account,(m.get(l.account)||0)+Math.round((l.debit||0)*100)-Math.round((l.credit||0)*100));return Object.fromEntries([...m].filter(([,v])=>v).sort());};
 const ids=(data,k)=>new Set((data[k]||[]).map(x=>x.id));
 const before=await snapshot();
 const bytesBefore=JSON.stringify(before.data).length;

 // Preview, then archive.
 const preview=await api(`years/${Y}/preview`);
 assert.equal(preview.status,200,JSON.stringify(preview.body));
 // The administrator archives from Settings: choose the year, preview, confirm.
 await p.evaluate(()=>{go('set');stlOpen('data');});await p.waitForSelector('#year-archive #yaYear');
 await p.locator('#yaYear').selectOption(String(Y));
 await p.locator('#year-archive button',{hasText:'Preview'}).click();
 await p.waitForSelector('[data-ya-preview]');
 assert.match(await p.locator('[data-ya-preview]').innerText(),/Customer invoices: 2/);
 await Promise.all([p.waitForEvent('load'),p.locator('[data-ya-preview] button',{hasText:'Archive year'}).click()]);
 await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined'&&(S.archivedYears||[]).length===1);
 const after=await snapshot();
 assert.deepEqual(accounts(after.data),accounts(before.data),'every account balance is unchanged');
 assert.deepEqual(tb(after.data),tb(before.data),'every account and partner balance is unchanged');
 const inv=ids(after.data,'invoices'),bills=ids(after.data,'bills');
 for(const k of ['A','SI'])assert.ok(!inv.has(log[k]),'finished invoice '+k+' moved');
 // B unpaid, C partly paid, D credited by a credit note issued in the following year, E dated next year.
 for(const k of ['B','C','D','E'])assert.ok(inv.has(log[k]),'open or later invoice '+k+' stays live');
 assert.ok(!bills.has(log.X)&&bills.has(log.Yb),'paid bill moved, unpaid bill stays');
 assert.ok(!ids(after.data,'salesOrders').has(log.so)&&!ids(after.data,'customerPos').has(log.cpo),'completed order chain moved');
 assert.ok(after.data.payments.some(x=>x.partnerId==='c2'&&x.date===Y+'-08-01'),'payment applied to an open invoice stays live with it');
 assert.ok(after.data.payments.some(x=>x.partnerId==='c3'&&x.advance===750),'unapplied customer advance stays live');
 assert.ok(after.data.journal.some(e=>e.id==='ARCH-'+Y&&e.date===Y+'-12-31'),'one summary entry for the year');
 assert.equal(after.data.archivedYears?.[0]?.year,Y);
 const bytesAfter=JSON.stringify(after.data).length;
 assert.ok(bytesAfter<bytesBefore,'live data is smaller');
 console.log(`PASS archive ${Y}: balances identical, open items live, live data ${bytesBefore} → ${bytesAfter} bytes`);

 // The archive is readable, and the app keeps working on the live data.
 const read=await api('years/'+Y);
 assert.equal(read.status,200);assert.ok(read.body.collections.invoices.some(x=>x.id===log.A));
 await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await p.evaluate(Y=>{createInvoice({direct:true,customerId:'c1',date:(Y+1)+'-03-01',lines:[{desc:'After archive',account:'4100',cat:'S',qty:1,price:100}]});save();},Y);
 await settle();
 assert.equal(await p.evaluate(()=>!!ERPCloud.state.conflict),false,'normal saves pass the integrity guard after archiving');
 const list=await api('years');assert.equal(list.body.years[0].stored,true);
 console.log('PASS archive readable; normal saves continue');

 // Settings card and read-only history view.
 await p.evaluate(()=>{go('set');stlOpen('data');});await p.waitForSelector('#year-archive');
 assert.match(await p.locator('#year-archive').innerText(),new RegExp(String(Y)));
 if(process.env.SHOT)await p.locator('#year-archive').screenshot({path:process.env.SHOT});
 const liveInvoices=await p.evaluate(()=>S.invoices.length);
 await p.locator(`[data-ya-open="${Y}"]`).click();
 await p.waitForFunction(()=>window.__yearView&&document.querySelector('[data-ya-banner]'));
 assert.ok(await p.evaluate(id=>S.invoices.some(x=>x.id===id)&&!S.journal.some(e=>e.id.startsWith('ARCH-')),log.A),'history view shows archived records without the summary entry');
 assert.match(await p.evaluate(()=>{try{createInvoice({direct:true,customerId:'c1',date:today(),lines:[{desc:'Not allowed',account:'4100',cat:'S',qty:1,price:1}]});return 'saved';}catch(e){return e.message;}}),/read-only/,'changes are refused in the history view');
 await p.locator('[data-ya-banner] button').click();
 await p.waitForFunction(n=>!window.__yearView&&S.invoices.length===n,liveInvoices);
 assert.equal(await p.evaluate(()=>!!ERPCloud.state.pending||!!ERPCloud.state.conflict),false);
 console.log('PASS settings card and read-only history view');

 // Locked rules: no second archive of the same year, admin only.
 assert.equal((await api(`years/${Y}/archive`,'POST',{baseRev:(await snapshot()).rev})).status,409);

 // Restore puts everything back.
 const now=await snapshot();
 const restored=await api(`years/${Y}/restore`,'POST',{baseRev:now.rev});
 assert.equal(restored.status,200,JSON.stringify(restored.body));
 const back=await snapshot();
 assert.deepEqual(tb(back.data),tb(now.data),'balances unchanged by restore');
 for(const k of ['invoices','bills','payments','creditNotes','salesOrders','customerPos'])
  for(const id of ids(before.data,k))assert.ok(ids(back.data,k).has(id),k+' '+id+' restored');
 assert.ok(!back.data.journal.some(e=>e.id==='ARCH-'+Y),'summary entry removed');
 assert.ok(!back.data.archivedYears,'no archived years after restore');
 for(const e of before.data.journal)assert.ok(back.data.journal.some(x=>x.id===e.id&&JSON.stringify(x)===JSON.stringify(e)),'journal '+e.id+' restored unchanged');
 console.log('PASS restore returns every record unchanged');
 assert.deepEqual(errors,[]);
 await b.close();server.close();
})().catch(e=>{console.error(e);process.exit(1)});
