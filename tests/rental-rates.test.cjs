'use strict';
/* Sales step 2 (owner, 27 Dec 2026). Isolated server, synthetic data.
   - Rental rates by hour, day (10 h), week (60 h), month (260 h) or typed hours, on a direct sales order, customer PO
     and quotation; lines stay in hours; a price typed by hand drops the rate; a discount lowers the rate.
   - Vendor price on a sub-hired machine: it prices the automatic draft purchase order, before the last purchase price;
     a sub-hired machine without a supplier uses the product's default vendor. Hidden from users without Purchasing.
   - Extra invoice lines from the form and from a draft, with VAT, ledger, print and credit note; the server refuses an
     "extra" line that names a product. No customer PO number: warning, then issued. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'rental-rates-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {inspectCommercial}=require(repo+'/server/commercial-integrity');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[],dialogs=[];let accept=true;
 const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:1000}}),p=await ctx.newPage();
 p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>{dialogs.push(d.message());return accept?d.accept():d.dismiss();});
 const ready=x=>x.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const flush=(x=p)=>x.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},30);});return ERPCloud.state.conflict?.error||null;});
 const toast=()=>p.evaluate(()=>document.getElementById('toast')?.textContent||'');
 const said=re=>p.waitForFunction(x=>new RegExp(x,'i').test(document.getElementById('toast')?.textContent||''),re.source,{timeout:10000});
 const shot=async n=>{if(!OUT)return;await p.setViewportSize({width:1440,height:1500});await p.evaluate(()=>{scrollTo(0,0);const t=document.getElementById('toast');if(t)t.style.display='none';});await p.waitForTimeout(250);await p.screenshot({path:path.join(OUT,n+'.png')});await p.setViewportSize({width:1440,height:1000});};
 const api=(m,u,data)=>p.request.fetch(u,{method:m,data,headers:{'X-ERP':'1'}});
 try{
  await api('POST','/api/setup',{username:'faisal',name:'Faisal',password});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'314858206100003',crn:'7007623759',street:'King Fahd Rd',city:'Al Khobar',postal:'34425'};
  seed.customers=[{id:'c1',name:'Example Customer',terms:30,vatNo:'310000000000003'}];
  seed.suppliers=[{id:'s1',name:'Gulf Hire',terms:15},{id:'s2',name:'Eastern Cranes',terms:15}];
  seed.items=[{id:'r1',code:'SA-EQ-1',name:'Mobile crane hire',type:'rental',incomeAccount:'4010',unit:'HR',cat:'S'},{id:'m1',code:'SA-MT-1',name:'Steel plate',type:'material',salesAccount:'4100',expenseAccount:'5200',inventoryAccount:'1435',payableAccount:'2000',unit:'EA',price:100,cat:'S'}];
  const unit=(id,code,x)=>({id,code,category:'Mobile crane',plate:'ABC '+id,status:'available',account:'4010',hourRate:0,dayRate:0,monthRate:0,...x});
  seed.fleet=[unit('u1','CR-50',{dayRate:1500,ownership:'subhire',supplierId:'s1'}),unit('u2','CR-80',{weekRate:12000,ownership:'subhire',supplierId:''}),unit('u3','EX-20',{monthRate:26000,ownership:'company'}),unit('u4','EX-30',{hourRate:95,ownership:'company'})];
  assert.equal((await api('PUT','/api/data',{baseRev:0,data:seed})).status(),200);
  assert.equal((await api('POST','/api/users',{username:'seller',name:'Seller',role:'custom',permissions:{sales:'write',rental:'write'},password})).status(),200);
  await p.goto('/');await ready(p);

  /* ---- vendor price on the machine, default vendor on the product ---- */
  await p.evaluate(()=>{go('fleet','rental');avOpen('fleet','u1');editFleetUnit('u1');});
  const ff=p.locator('#fleetUnitForm');await ff.locator('[name=vendorRate]').fill('1100');await ff.locator('[name=vendorBasis]').selectOption('day');
  await shot('machine');await ff.locator('button',{hasText:'Save changes'}).click();assert.equal(await flush(),null);
  assert.deepEqual(await p.evaluate(()=>{const u=unitById('u1');return [u.vendorRate,u.vendorBasis,u.dayRate,u.supplierId];}),[1100,'day',1500,'s1']);
  await p.evaluate(()=>{const u=unitById('u3');addUnit({...u,vendorRate:900},u);});
  assert.equal(await p.evaluate(()=>'vendorRate' in unitById('u3')),false,'a company machine has no vendor price');
  await p.evaluate(()=>{go('eqtypes','rental');avOpen('items','r1');});
  // The default vendor is the first vendor price line on the product screen; equipment needs a sales price.
  if(!await p.inputValue('#f-rate'))await p.fill('#f-rate','100');
  await p.evaluate(()=>pdGo('buy'));await p.locator('#pdRoot .vt input[list=l-vend]').first().fill(await p.evaluate(()=>S.suppliers.find(x=>x.id==='s2').name));
  await p.getByRole('button',{name:'Save product',exact:true}).click();
  assert.equal(await flush(),null);assert.equal(await p.evaluate(()=>prodOf('r1').defaultVendorId),'s2');

  /* ---- direct sales order: day, week, custom and hourly rates ---- */
  await p.evaluate(()=>{go('so','sales');wfDirectSO();});
  const of=p.locator('#wfOrderForm');await of.locator('[name=customerId]').selectOption('c1');await of.locator('[name=kind]').selectOption('service');
  const rows=of.locator('#wfLines tr'),row=i=>rows.nth(i),val=(i,n)=>row(i).locator(`[name=${n}]`).inputValue();
  for(let i=0;i<3;i++)await of.getByRole('button',{name:'+ Add line'}).click();
  assert.equal(await row(0).locator('.rent-rate').isHidden(),true,'no rate fields until a machine is chosen');
  await row(0).locator('select[name=unitId]').selectOption('u1');
  assert.deepEqual([await val(0,'rateBasis'),await val(0,'rateAmount'),await val(0,'price'),await val(0,'qty')],['day','1500','150','10'],'1,500 a day ÷ 10 h');
  await row(1).locator('[name=itemId]').selectOption('r1');await row(1).locator('select[name=unitId]').selectOption('u2');
  assert.deepEqual([await val(1,'rateBasis'),await val(1,'price'),await val(1,'qty'),await val(1,'itemId')],['week','200','60','r1'],'12,000 a week ÷ 60 h');
  await row(2).locator('select[name=unitId]').selectOption('u3');
  assert.deepEqual([await val(2,'rateBasis'),await val(2,'price'),await val(2,'qty')],['month','100','260']);
  await row(2).locator('[name=rateBasis]').selectOption('custom');
  assert.deepEqual([await val(2,'rateAmount'),await val(2,'price'),await row(2).locator('[name=rateHours]').isEnabled()],['','',true],'the monthly amount is not used for another period');
  await row(2).locator('[name=rateAmount]').fill('10000');await row(2).locator('[name=rateHours]').fill('150');
  assert.deepEqual([Number(await val(2,'price')),await val(2,'qty')],[66.666667,'150']);
  await row(3).locator('select[name=unitId]').selectOption('u4');
  assert.deepEqual([await val(3,'rateBasis'),await val(3,'price')],['hour','95']);await row(3).locator('[name=qty]').fill('40');
  await row(0).locator('[name=qty]').fill('300');await shot('order');
  await of.locator('button[type=submit]').click();assert.equal(await flush(),null,await toast());
  const so=await p.evaluate(()=>{const s=S.salesOrders.at(-1);return {id:s?.id,lines:s?.lines.map(l=>[l.unitId,l.rateBasis||'',l.rateAmount||0,l.rateHours||0,l.price,l.qty,l.net])};});
  assert.deepEqual(so.lines,[['u1','day',1500,10,150,300,45000],['u2','week',12000,60,200,60,12000],['u3','custom',10000,150,66.666667,150,10000],['u4','',0,0,95,40,3800]],await toast());

  /* ---- confirmation: draft vendor orders with the vendor price ---- */
  await p.evaluate(id=>wfTransition('so',id,'confirmed'),so.id);assert.equal(await flush(),null);
  const pos=await p.evaluate(()=>S.purchaseOrders.map(o=>[o.supplierId,o.status,o.lines[0].price,o.lines[0].rateBasis||'',o.lines[0].rateAmount||0]).sort());
  assert.deepEqual(pos,[['s1','draft',110,'day',1100],['s2','draft',0,'',0]],'vendor price ÷ 10 h; default vendor of the product, price still to be entered');
  await p.evaluate(()=>{go('po','purchase');poOpen(S.purchaseOrders.find(o=>o.supplierId==='s1').id);});
  assert.match(await p.locator('#app [data-po-rate]').innerText(),/1,100\.00 \/ day/);await shot('purchase-order');
  assert.deepEqual(await p.evaluate(()=>S.contracts[0].units.map(u=>[u.unitId,u.rate,rentalRateText(u)])),[['u1',150,'1,500.00 / day (÷ 10)'],['u2',200,'12,000.00 / week (÷ 60)'],['u3',66.666667,'10,000.00 / 150 h'],['u4',95,'']]);
  assert.equal(await p.evaluate(()=>{const n=S.rev;save();return rentalSyncContracts();}),0,'the contract settles');
  // The same hourly price under another period still reaches the contract.
  const relabel=x=>p.evaluate(x=>{Object.assign(S.salesOrders[0].lines[0],x);save();return rentalRateText(S.contracts[0].units[0]);},x);
  assert.equal(await relabel({rateBasis:'week',rateAmount:9000,rateHours:60}),'9,000.00 / week (÷ 60)');
  assert.equal(await relabel({rateBasis:'day',rateAmount:1500,rateHours:10}),'1,500.00 / day (÷ 10)');assert.equal(await flush(),null);

  /* ---- a machine already on hire is refused before saving ---- */
  await p.evaluate(()=>{go('so','sales');wfDirectSO();});
  await of.locator('[name=customerId]').selectOption('c1');await of.locator('[name=kind]').selectOption('service');
  await row(0).locator('select[name=unitId]').selectOption('u1');await of.locator('button[type=submit]').click();await said(/already on/);
  assert.equal(await p.evaluate(()=>S.salesOrders.length),1);assert.equal(await flush(),null);
  await p.evaluate(()=>wfClose());

  /* ---- quotation: basis, discount, price typed by hand ---- */
  const made=await p.evaluate(()=>{
   const L=x=>({desc:'Crane',account:'4010',cat:'S',unit:'HR',qty:10,...x}),q=createQuotation({customerId:'c1',date:today(),qkind:'EQ',lines:[
    L({price:150,rateBasis:'day',rateAmount:1500,rateHours:10,disc:10}),L({price:149,rateBasis:'day',rateAmount:1500}),L({price:115.3846,rateBasis:'month',rateAmount:30000}),L({price:90,rateBasis:'week',rateAmount:5400,rateHours:999})]});
   return q.lines.map(l=>[l.price,l.rateBasis||'',l.rateAmount||0,l.rateHours||0,l.monthRate||0]);});
  assert.deepEqual(made,[[135,'day',1350,10,0],[149,'',0,0,0],[115.3846,'',0,0,30000],[90,'week',5400,60,0]]);
  await p.evaluate(()=>{go('qt','sales');qtNew();});
  const qf=p.locator('form[onsubmit="return saveQT(event)"]'),ql=qf.locator('#qtL .line').first();
  await qf.locator('[name=customerId]').selectOption('c1');await qf.locator('.es-seg button[data-value=EQ]').click();
  await ql.locator('.lmc').selectOption('u1');await ql.locator('.lrb').selectOption('week');await ql.locator('.lmr').fill('7200');
  assert.deepEqual([await ql.locator('.lp').inputValue(),await ql.locator('.lq').inputValue(),await ql.locator('.lrh').inputValue()],['120','60','60']);
  await ql.locator('.lq').fill('75');await ql.locator('.lmr').fill('6000');assert.deepEqual([await ql.locator('.lp').inputValue(),await ql.locator('.lq').inputValue()],['100','75'],'a typed quantity stays');
  await qf.locator('[name=payTerms]').selectOption('30D');await shot('quotation');await qf.locator('button',{hasText:/^Save/}).first().click();assert.equal(await flush(),null);
  const q=await p.evaluate(()=>S.quotations.at(-1));assert.deepEqual([q.lines[0].rateBasis,q.lines[0].rateAmount,q.lines[0].price,q.lines[0].qty],['week',6000,100,75]);
  await p.evaluate(id=>{S.quotations.find(x=>x.id===id).status='approved';save();wfFromQuote(id,'cpo');},q.id);await of.waitFor();
  assert.deepEqual([await val(0,'rateBasis'),await val(0,'rateAmount'),await val(0,'price')],['week','6000','100'],'the rate travels to the customer PO');
  await p.evaluate(()=>wfClose());

  /* ---- invoice: extra lines and no customer PO number ---- */
  await p.evaluate(id=>{const s=S.salesOrders.find(x=>x.id===id);for(const l of s.lines)l.mobDate=today().slice(0,8)+'01';save();invoiceFrom(id);},so.id);
  const inf=p.locator('form[onsubmit="return saveInv(event)"]');await inf.waitFor();
  const qtys=async list=>{const f=inf.locator('input[name^=q_]');for(let i=0;i<await f.count();i++)await f.nth(i).fill(String(list[i]||0));};
  await qtys([100]);await inf.locator('[data-inv-extra-add]').click();await inf.locator('[data-inv-extra-add]').click();await inf.locator('[data-inv-extra-add]').click();
  const xl=inf.locator('[data-inv-extra]');assert.equal(await xl.nth(0).locator('[data-x=account]').inputValue(),'4010',"the order's income account");
  await xl.nth(0).locator('[data-x=desc]').fill('Extra transport');await xl.nth(0).locator('[data-x=price]').fill('750');
  await xl.nth(1).locator('[data-x=desc]').fill('Diesel supply');await xl.nth(1).locator('[data-x=unit]').fill('LTR');await xl.nth(1).locator('[data-x=qty]').fill('200');await xl.nth(1).locator('[data-x=price]').fill('1.5');
  await shot('invoice');
  accept=false;dialogs.length=0;await inf.locator('button[value=finalize]').click();for(let i=0;i<100&&!dialogs.length;i++)await p.waitForTimeout(50);
  assert.match(dialogs.join(),/no customer PO number/);assert.equal(await p.evaluate(()=>S.invoices.length),0,'nothing issued when the warning is refused');
  assert.equal(await xl.nth(0).locator('[data-x=price]').inputValue(),'750','the form keeps what was typed');
  accept=true;await inf.locator('button[value=finalize]').click();await p.waitForFunction(()=>S.invoices.length===1);assert.equal(await flush(),null,'accepted by the server');
  const inv=await p.evaluate(()=>{const i=S.invoices[0],j=S.journal.find(x=>x.id===i.jeId),so=S.salesOrders[0];return {net:i.net,vat:i.vat,total:i.total,po:i.cpoNo,extra:i.lines.filter(l=>l.extra).map(l=>[l.desc,l.net]),
    income:j.lines.filter(l=>String(l.account)==='4010').reduce((n,l)=>n+(l.credit||0),0),invoiced:so.lines.map(l=>l.invoicedQty),html:taxInvHtml(i),profit:pfCompute().find?.(r=>r.so?.id===so.id)?.inv||null};});
  assert.deepEqual([inv.net,inv.vat,inv.total,inv.po],[16050,2407.5,18457.5,'']);assert.deepEqual(inv.extra,[['Extra transport',750],['Diesel supply',300]]);
  assert.equal(inv.income,16050);assert.deepEqual(inv.invoiced,[100,0,0,0]);assert.match(inv.html,/Extra transport/);assert.match(inv.html,/Diesel supply/);
  if(OUT){const w=await ctx.newPage();await w.setViewportSize({width:820,height:1180});await w.setContent(inv.html);await w.screenshot({path:path.join(OUT,'printed.png')});await w.close();}
  // One extra line of quantity 1 keeps the hours columns of the rental invoice.
  const layout=await p.evaluate(()=>{const i=S.invoices[0],one={...i,lines:i.lines.filter(l=>l.desc!=='Diesel supply')};return [SumouInvoicePrint.adapt(one).unitLines,SumouInvoicePrint.adapt(one).lines.map(l=>!!l.charge),SumouInvoicePrint.adapt(i).unitLines];});
  assert.deepEqual(layout,[false,[false,true],true]);

  /* ---- draft with an extra line: kept, edited, printed, issued; credit note ---- */
  await p.evaluate(id=>invoiceFrom(id),so.id);await qtys([50]);await inf.locator('[name=custPoNo]').fill('EXT-1');
  await inf.locator('[data-inv-extra-add]').click();await xl.nth(0).locator('[data-x=desc]').fill('Night shift');
  await inf.locator('button[value=draft]').click();await said(/enter the price/);assert.equal(await p.evaluate(()=>S.invoiceDrafts?.length||0),0);
  await xl.nth(0).locator('[data-x=price]').fill('500');await inf.locator('button[value=draft]').click();assert.equal(await flush(),null);
  const did=await p.evaluate(()=>S.invoiceDrafts[0].id);assert.match(await p.evaluate(id=>dpHtml('so',S.invoiceDrafts.find(d=>d.id===id),'draft'),did),/Night shift/);
  await p.evaluate(id=>{go('inv','sales');editInvDraft(id);},did);assert.equal(await xl.nth(0).locator('[data-x=price]').inputValue(),'500');assert.equal(await inf.locator('[name=custPoNo]').inputValue(),'EXT-1');
  await xl.nth(0).locator('[data-x=price]').fill('600');dialogs.length=0;await inf.locator('button[value=finalize]').click();await p.waitForFunction(()=>S.invoices.length===2);assert.equal(await flush(),null);
  assert.deepEqual(dialogs,[],'no warning with a PO number');assert.equal(await p.evaluate(()=>S.invoices[1].net),8100);
  await p.evaluate(()=>{createCreditNote(S.invoices[1].id,'test');save();});assert.equal(await flush(),null);
  assert.deepEqual(await p.evaluate(()=>[S.creditNotes[0].net,S.salesOrders[0].lines[0].invoicedQty]),[8100,100],'credit note reverses it and frees only the order hours');
  await p.evaluate(({id})=>{createInvoice({soId:id,date:today(),qtys:{},extraLines:[{desc:'Only a charge',qty:1,price:10,cat:'S',account:'4010'}]});save();},so);
  assert.equal(await flush(),null,'an invoice of extra lines only');
  for(const [x,why] of [[{desc:'',qty:1,price:5,account:'4010'},/description/],[{desc:'A',qty:0,price:5,account:'4010'},/quantity/],[{desc:'A',qty:1,price:5,account:'1200'},/revenue/],[{desc:'A',qty:1,price:5,cat:'Z',account:'4010'},/VATEX/]])
   assert.match(await p.evaluate(({id,x})=>{try{planInvoice({soId:id,date:today(),qtys:{},extraLines:[x]});return 'accepted';}catch(e){return e.message;}},{id:so.id,x}),why);
  // Server: strict billing accepts a marked charge, not a product or an unmarked line.
  const strict=l=>inspectCommercial({salesOrders:[{id:'o',customerId:'c1',status:'confirmed',lines:[{id:'l',qty:1,invoicedQty:0}]}],invoices:[{id:'i',soId:'o',date:'2026-12-01',billingBasis:'evidence',fulfillment:[],lines:[l]}]}).map(x=>x.code);
  assert.deepEqual(strict({desc:'Fuel',qty:1,price:5,extra:true}),[]);assert.deepEqual(strict({desc:'Fuel',qty:1,price:5}),['commercial_invoice_unmatched']);assert.deepEqual(strict({desc:'Fuel',qty:1,price:5,extra:true,itemId:'m1'}),['commercial_invoice_unmatched']);

  // A changed price on an order line is still refused, also when the line is marked extra.
  const state=await (await api('GET','/api/data')).json(),bad=JSON.parse(JSON.stringify(state.data)),src=bad.invoices[0];
  bad.invoices.push({...src,id:'INV-X',no:'INV-X',irn:'INV-X',lines:src.lines.map(l=>l.soLineId?{...l,price:1,extra:true}:l)});
  const refused=await api('PATCH','/api/data',{baseRev:state.rev,op:'bad-extra-1',changes:{invoices:bad.invoices},remove:[]});
  assert.notEqual(refused.status(),200);assert.match(await refused.text(),/must match/);

  /* ---- a user without Purchasing access never receives the vendor price, and cannot erase or set it ---- */
  const c2=await b.newContext({baseURL:base}),s=await c2.newPage();s.on('pageerror',e=>errors.push('seller: '+e.message));
  assert.equal((await s.request.fetch('/api/login',{method:'POST',data:{username:'seller',password},headers:{'X-ERP':'1'}})).status(),200);
  await s.goto('/');await ready(s);
  const raw=await (await s.request.fetch('/api/data',{headers:{'X-ERP':'1'}})).text();assert.doesNotMatch(raw,/vendorRate|vendorBasis/);
  await s.evaluate(()=>{go('fleet','rental');avOpen('fleet','u1');editFleetUnit('u1');});assert.equal(await s.locator('#fleetUnitForm [name=vendorRate]').count(),0);
  await s.locator('#fleetUnitForm [name=dayRate]').fill('1600');await s.locator('#fleetUnitForm button',{hasText:'Save changes'}).click();assert.equal(await flush(s),null);
  await s.evaluate(()=>{unitById('u2').vendorRate=5;unitById('u2').vendorBasis='hour';save();});await flush(s);
  const after=await (await api('GET','/api/data')).json(),fl=id=>after.data.fleet.find(u=>u.id===id);
  assert.deepEqual([fl('u1').dayRate,fl('u1').vendorRate,fl('u1').vendorBasis,fl('u2').vendorRate],[1600,1100,'day',undefined]);
  assert.deepEqual(errors,[]);
  console.log('PASS rental rates by hour, day, week, month and custom hours; vendor price and default vendor; extra invoice lines; invoice without a customer PO number');
 }finally{await b.close();server.close();}
})().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1);});
