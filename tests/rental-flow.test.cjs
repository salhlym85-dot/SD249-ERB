'use strict';
/* Equipment rental flow (owner's decisions, 24 Dec 2026). Isolated server, synthetic data.
   - Quotation line: pick the machine (code · plate); its monthly rate fills the hourly rate = monthly ÷ 260, unit HR,
     260 hours. The machine and monthly rate travel to the customer PO (form) and the sales order.
   - Confirming the sales order creates the rental contract automatically: customer, customer PO, sales order,
     period (PO validity), machine, plate, supplier and rates; the contract window shows them.
   - Customer timesheet received: total hours for the period, the customer's reference and the signed copy attached;
     approval refuses without the copy; the invoice is hours × hourly rate.
   - Hourly billing is gone from the menu (an old link explains the new way); Products lists materials and
     Equipment types lists the equipment types; cancelling a sales order closes its contract.
   Every step is accepted by the server. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'rental-flow-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 const ctx=await b.newContext({baseURL:base,viewport:{width:1440,height:1000}}),p=await ctx.newPage();
 p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 const flush=()=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 const toast=()=>p.evaluate(()=>document.getElementById('toast')?.textContent||'');
 try{
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
  seed.customers=[{id:'c1',name:'Al-Robaya Company',terms:30,vatNo:'310000000000003'}];
  seed.suppliers=[{id:'s1',name:'Gulf Hire',terms:15,vatNo:'310000000000003'}];
  seed.items=[{id:'m1',code:'SA-MT-1',name:'Steel plate',type:'material',salesAccount:'4100',expenseAccount:'5200',inventoryAccount:'1435',payableAccount:'2000',unit:'EA',price:1000,cat:'S'},
   {id:'r1',code:'SA-EQ-1',name:'Bulldozer hire',type:'rental',incomeAccount:'4010',unit:'HR',cat:'S'}];
  seed.fleet=[{id:'u1',code:'CR-150-70',category:'Bulldozer',make:'CAT',model:'D8',plate:'ABC 1234',status:'available',monthRate:30000,hourRate:0,dayRate:0,account:'4010',ownership:'subhire',supplierId:'s1'},
   {id:'u2',code:'EX-20',category:'Excavator',plate:'XYZ 9',status:'available',monthRate:26000,account:'4010',ownership:'company'}];
  // Not a test of vendor bill files: the company control is off here (tests/vendor-bill-files covers it).
  seed.settings={...(seed.settings||{}),g1:{...(seed.settings?.g1||{}),billFileRequired:false}};
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');

  /* ---- quotation: machine and monthly rate ---- */
  await p.evaluate(()=>{go('qt','sales');qtNew();});
  const qf=p.locator('form[onsubmit="return saveQT(event)"]');await qf.waitFor();
  await qf.locator('[name=customerId]').selectOption('c1');await qf.locator('.es-seg button[data-value=EQ]').click();
  const row=qf.locator('#qtL .line').first();
  await row.locator('.lmc').selectOption('u1');
  const filled=await row.evaluate(r=>({desc:r.querySelector('.ld').value,unit:r.querySelector('.lu').value,price:r.querySelector('.lp').value,qty:r.querySelector('.lq').value,month:r.querySelector('.lmr').value,account:r.querySelector('.la').value}));
  assert.match(filled.desc,/Bulldozer CAT D8 · CR-150-70 · ABC 1234/);assert.equal(Number(filled.price),115.384615,'30,000 ÷ 260, six decimals for the calculation');
  assert.equal(Number(filled.qty),260);assert.equal(Number(filled.month),30000);assert.equal(filled.account,'4010');assert.match(filled.unit,/HR|Hour/i);
  await row.locator('.lmr').fill('31200');assert.equal(Number(await row.locator('.lp').inputValue()),120,'31,200 ÷ 260 = 120');
  await row.locator('.lmr').fill('30000');
  if(OUT)await p.screenshot({path:path.join(OUT,'rental-quotation-line.png')});
  await qf.locator('[name=payTerms]').selectOption('30D');await qf.locator('button',{hasText:/^Save/}).first().click();await p.waitForTimeout(200);
  const q=await p.evaluate(()=>{const q=S.quotations.at(-1);return {id:q.id,line:q.lines[0]};});
  assert.equal(q.line.unitId,'u1');assert.equal(q.line.monthRate,30000);assert.equal(q.line.price,115.384615);
  await p.evaluate(id=>{S.quotations.find(x=>x.id===id).status='approved';save();},q.id);
  assert.equal(await flush(),null,'quotation saved');

  /* ---- customer PO from the quotation (form) ---- */
  await p.evaluate(id=>wfFromQuote(id,'cpo'),q.id);
  const of=p.locator('#wfOrderForm');await of.waitFor();
  assert.match(await of.locator('[data-line-machine]').first().innerText(),/CR-150-70 · ABC 1234/);
  const d0=await p.evaluate(()=>today());
  await of.locator('[name=custPoNo]').fill('EXT-77');await of.locator('[name=validFrom]').fill(d0.slice(0,8)+'01');
  const end=await p.evaluate(()=>{const d=new Date(today().slice(0,8)+'01T00:00:00');d.setMonth(d.getMonth()+3);d.setDate(0);return d.toISOString().slice(0,10);});
  await of.locator('[name=validTo]').fill(end);
  if(await of.locator('[name=acceptTerms]').count())await of.locator('[name=acceptTerms]').check().catch(()=>of.locator('[name=acceptTerms]').selectOption('yes'));
  await of.locator('button[type=submit],button:not([type])').first().click();await p.waitForTimeout(250);
  let cpo=await p.evaluate(()=>{const c=S.customerPos.at(-1);return c&&{id:c.id,unitId:c.lines[0].unitId,month:c.lines[0].monthRate,mob:c.lines.filter(l=>/^MOB/.test(l.desc)).map(l=>l.unitId||'')};});
  if(!cpo)throw Error('Customer PO was not saved: '+await toast());
  assert.equal(cpo.unitId,'u1');assert.equal(cpo.month,30000);
  await p.evaluate(id=>{const c=S.customerPos.find(x=>x.id===id);c.status='confirmed';save();},cpo.id);
  assert.equal(await flush(),null,'customer PO saved');

  /* ---- sales order confirmed: contract created ---- */
  const so=await p.evaluate(id=>{const s=createSalesOrder({cpoId:id,date:today()});save();return {id:s.id,no:s.no,unitId:s.lines[0].unitId};},cpo.id);
  assert.equal(so.unitId,'u1','machine on the sales order line');
  assert.equal(await p.evaluate(()=>S.contracts.length),0,'no contract while the order is a draft');
  await p.evaluate(id=>wfTransition('so',id,'confirmed'),so.id);
  assert.equal(await flush(),null,'confirmed order and its contract accepted by the server');
  const ct=await p.evaluate(()=>JSON.parse(JSON.stringify(S.contracts[0]||null)));
  assert.ok(ct,'contract created automatically');
  assert.equal(ct.customerId,'c1');assert.equal(ct.soId,so.id);assert.equal(ct.po,'EXT-77');assert.equal(ct.cpoId,cpo.id);
  assert.equal(ct.startDate,d0.slice(0,8)+'01');assert.equal(ct.endDate,end);assert.equal(ct.status,'active');
  assert.equal(ct.units.length,1);assert.deepEqual([ct.units[0].unitId,ct.units[0].rate,ct.units[0].monthRate,ct.units[0].supplierId,ct.units[0].basis],['u1',115.384615,30000,'s1','hour']);
  await p.evaluate(()=>{save();});assert.equal(await p.evaluate(()=>S.contracts.length),1,'saving again does not duplicate it');
  await p.evaluate(id=>{go('contracts','rental');avOpen('contracts',id);},ct.id);
  await p.locator('#app .od-tabs button',{hasText:'Machines and rates'}).click();await p.waitForTimeout(100);
  const sheet=await p.locator('#app .od-sheet').innerText();
  for(const want of ['CR-150-70','ABC 1234','Gulf Hire','30,000.00','115.38',so.no,'EXT-77'])assert.ok(sheet.includes(want),'contract window shows '+want);
  if(OUT)await p.screenshot({path:path.join(OUT,'rental-contract.png')});

  /* ---- customer timesheet received ---- */
  await p.evaluate(id=>openContractBilling(id),ct.id);
  const tf=p.locator('form[onsubmit="return wfSaveCTS(event)"]');await tf.waitFor();
  const first=tf.locator('#wfCTSRows tr').first();
  await first.locator('[name=qty]').fill('200');
  assert.equal(await first.locator('[data-amount]').innerText(),'23,076.92','200 × 115.384615');
  await tf.locator('[name=ref]').fill('AR-TS-DEC');
  assert.equal(await tf.locator('[name=startDate]').inputValue(),d0,'period starts with the order');await tf.locator('[name=endDate]').fill(d0);
  if(OUT)await p.screenshot({path:path.join(OUT,'rental-timesheet.png')});
  await tf.locator('button',{hasText:'Save draft'}).click();await p.waitForTimeout(250);
  let cts=await p.evaluate(()=>{const t=S.customerTimesheets.at(-1);return t&&{id:t.id,rows:t.rows,att:!!t.attachment};});
  assert.ok(cts,'timesheet saved: '+await toast());assert.equal(cts.rows.length,1);assert.equal(cts.rows[0].qty,200);assert.equal(cts.rows[0].day,d0);assert.equal(cts.att,false);
  await p.evaluate(id=>{wfCTSStatus(id,'review');wfCTSStatus(id,'approved');},cts.id);
  assert.match(await toast(),/Attach the customer's signed timesheet/);
  assert.equal(await p.evaluate(id=>S.customerTimesheets.find(x=>x.id===id).status,cts.id),'review');
  await p.evaluate(id=>{wfCTSStatus(id,'draft');wfEditCTS(id);},cts.id);
  const tf2=p.locator('form[onsubmit="return wfSaveCTS(event)"]');await tf2.waitFor();
  assert.equal(await tf2.locator('#wfCTSRows [name=qty]').first().inputValue(),'200','total kept when editing');
  await tf2.locator('[name=sourceFile]').setInputFiles({name:'signed-timesheet.png',mimeType:'image/png',buffer:PNG});
  await tf2.locator('button',{hasText:'Save draft'}).click();await p.waitForTimeout(400);
  assert.equal(await p.evaluate(id=>S.customerTimesheets.find(x=>x.id===id).attachment?.name,cts.id),'signed-timesheet.png');
  await p.evaluate(id=>{wfCTSStatus(id,'review');wfCTSStatus(id,'approved');},cts.id);
  assert.equal(await p.evaluate(id=>S.customerTimesheets.find(x=>x.id===id).status,cts.id),'approved');
  assert.equal(await flush(),null,'timesheet with the signed copy accepted by the server');
  // The machine's mobilization date is needed before its first invoice (update file, 24 Dec 2026).
  await p.evaluate(id=>{const so=S.salesOrders.find(x=>x.id===id);ofSetMob(id,so.lines[0].id,so.date);},so.id);
  const inv=await p.evaluate(id=>{const so=S.salesOrders.find(x=>x.id===id);const i=createInvoice({soId:id,date:today(),qtys:{[so.lines[0].id]:200}});save();return {net:i.net,qty:i.lines[0].qty,price:i.lines[0].price};},so.id);
  assert.deepEqual(inv,{net:23076.92,qty:200,price:115.384615},'invoice = hours × hourly rate');
  // Two decimals on the printout, the exact rate in the e-invoice XML, and a full month is the monthly rate.
  const shown=await p.evaluate(()=>{const i=S.invoices.at(-1),h=taxInvHtml(i);return {print:/115\.38(?!46)/.test(h)&&!/115\.3846/.test(h),xml:/<cbc:PriceAmount currencyID="SAR">115\.384615</.test(i.xml||''),month:calcLines([{qty:260,price:rentalHourRate(30000),cat:'S'}]).net};});
  assert.deepEqual(shown,{print:true,xml:true,month:30000});
  assert.equal(await flush(),null,'invoice accepted by the server');

  /* ---- menus and lists ---- */
  const nav=await p.evaluate(()=>{go('contracts','rental');return document.querySelector('#app')?.closest('body').innerText;});
  assert.ok(!/Hourly billing/.test(nav),'no Hourly billing in the menu');assert.match(nav,/Equipment types/);
  await p.evaluate(()=>go('hbill','rental'));assert.match(await p.locator('#app').innerText(),/billed from customer timesheets/);
  await p.evaluate(()=>go('items','inventory'));
  assert.deepEqual(await p.evaluate(()=>avRows('items').map(r=>r.rec.code)),['SA-MT-1'],'Products: materials only');
  await p.evaluate(()=>go('eqtypes','rental'));
  assert.deepEqual(await p.evaluate(()=>avRows('items').map(r=>r.rec.code)),['SA-EQ-1'],'Equipment types');
  assert.match(await p.locator('#app h2').first().innerText(),/Equipment types/);

  /* ---- a cancelled order closes its contract ---- */
  const so2=await p.evaluate(()=>{const d0=today();const c=createCustomerPO({customerId:'c1',custPoNo:'EXT-78',date:d0,validFrom:d0,kind:'service',lines:[{desc:'Excavator',unitId:'u2',monthRate:26000,account:'4010',cat:'S',unit:'HR',qty:260,price:100}],acceptTerms:'yes'});c.status='confirmed';
   const s=createSalesOrder({cpoId:c.id,date:d0});s.status='confirmed';save();return s.id;});
  assert.equal(await flush(),null);
  assert.equal(await p.evaluate(id=>S.contracts.find(c=>c.soId===id)?.status,so2),'active');
  await p.evaluate(id=>wfTransition('so',id,'cancelled'),so2);
  assert.equal(await p.evaluate(id=>S.contracts.find(c=>c.soId===id)?.status,so2),'closed');
  assert.equal(await flush(),null);

  /* ---- materials: a direct purchase bill puts them into stock ---- */
  const stock=await p.evaluate(()=>{S.invSettings={...invCfg(),nonStock:false};
   const b=createBill({direct:true,supplierId:'s1',date:today(),supplierInvNo:'MAT-1',lines:[{desc:'Steel plate',itemId:'m1',account:'1435',cat:'S',unit:'EA',qty:12,price:700}]});
   save();return {qty:stkQty('m1',invCfg().defaultWh),recv:b.lines[0].recvBase,pending:document.body?1:0};});
  assert.equal(stock.qty,12,'12 plates in the default warehouse');assert.equal(stock.recv,12);
  assert.equal(await flush(),null,'direct bill with its stock receipt accepted by the server');
  /* ---- equipment: a new machine is hired from a supplier unless told otherwise ---- */
  await p.evaluate(()=>go('fleet','rental'));
  const own=await p.evaluate(()=>{const f=document.querySelector('#fleetUnitForm');return f&&{o:f.ownership.value,dis:f.supplierId.disabled};});
  assert.deepEqual(own,{o:'subhire',dis:false});

  /* ---- Arabic ---- */
  await p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await p.evaluate(id=>{go('contracts','rental');avOpen('contracts',id);},ct.id);
  await p.locator('#app .od-tabs button',{hasText:'المعدات والأسعار'}).click();await p.waitForTimeout(100);
  const ar=await p.locator('#app .od-sheet').innerText();assert.match(ar,/سعر الساعة/);assert.match(ar,/ABC 1234/);

  assert.deepEqual(errors,[]);
  console.log('PASS rental flow: machine + monthly rate on the quotation, carried to PO and order, contract created on confirmation, received timesheet with signed copy, invoice = hours × monthly/260, menus, Arabic');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
