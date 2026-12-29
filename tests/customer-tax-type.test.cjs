'use strict';
/* Customer tax type (owner, 29 Dec 2026): businesses without a VAT number get a full tax invoice identified by their
   CR; individuals get a simplified invoice; customers without a type are listed for review. Synthetic data. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'customer-type-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port,H={'X-ERP':'1'},pw='UI-test-Sumou-2026';
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 try{
  const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:900}})).newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
  assert.equal((await p.request.fetch('/api/setup',{method:'POST',data:{username:'admin',name:'Admin',password:pw},headers:H})).status(),200);
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
  seed.customers=[{id:'reg',name:'Registered Co',vatNo:'310000000000003',city:'Riyadh',terms:30},{id:'small',name:'Small Est',crn:'1010123456',city:'Riyadh',terms:30},
   {id:'person',name:'Person',city:'Riyadh',terms:0,zatcaProfile:{idScheme:'NAT',idNumber:'1000000001'}},{id:'unknown',name:'Unknown',city:'Riyadh',terms:0}];
  seed.settings={...seed.settings,g1:{deliveredOnly:false}};
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:H})).status(),200);
  await p.goto('/');await p.evaluate(()=>localStorage.setItem('sumou-erp-language','en'));await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  const type=id=>p.evaluate(id=>[customerTaxType(custById(id)),customerInvoiceSubtype(custById(id))],id);
  assert.deepEqual(await type('reg'),['registered','standard']);assert.deepEqual(await type('small'),['establishment','standard']);
  assert.deepEqual(await type('person'),['individual','simplified']);assert.deepEqual(await type('unknown'),['','simplified']);
  const issue=id=>p.evaluate(async id=>{const d=today();let out;atomicRun(()=>{const cpo=createCustomerPO({customerId:id,custPoNo:'E-'+id,date:d,validFrom:d,lines:[{desc:'Steel',account:'4100',cat:'S',unit:'EA',qty:1,price:5000}],acceptTerms:'yes'});cpo.status='confirmed';
    const so=createSalesOrder({cpoId:cpo.id,date:d});so.status='confirmed';
    (S.deliveryNotes=S.deliveryNotes||[]).push({id:uid('dn'),no:nextDnNo(d),date:d,deliveredOn:d,customerId:id,soId:so.id,invId:'',status:'delivered',rows:so.lines.map(l=>({desc:l.desc,unit:l.unit,qty:l.qty,remarks:'',soLineId:l.id})),project:'',location:'',vehicle:'',driver:'',driverId:'',ref:'',notes:'',preparedBy:'',waybill:'',tripNo:'',receivedBy:'',receivedOn:'',podRef:''});
    out=createInvoice({soId:so.id,date:d});});save();return {subtype:out.subtype,xml:out.xml,buyer:out.buyer,chain:chainCheck()};},id);
  const small=await issue('small');
  assert.equal(small.subtype,'standard');assert.match(small.xml,/InvoiceTypeCode name="0100000"/);
  const buyer=/<cac:AccountingCustomerParty>.*?<\/cac:AccountingCustomerParty>/s.exec(small.xml)[0];
  assert.match(buyer,/<cbc:ID schemeID="CRN">1010123456<\/cbc:ID>/);assert.ok(!buyer.includes('PartyTaxScheme'),'no empty VAT number');
  const person=await issue('person');assert.equal(person.subtype,'simplified');
  const reg=await issue('reg');assert.equal(reg.subtype,'standard');assert.deepEqual(Object.keys(reg.buyer),['name','nameAr','vat','city'],'registered buyers unchanged');
  await p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);assert.equal(await p.evaluate(()=>JSON.stringify(ERPCloud.state.conflict)),'null');
  if(process.env.ZATCA_UBL_XSD_DIR){const {makeValidator}=await import('../server/zatca-xsd-node.mjs');const v=makeValidator(process.env.ZATCA_UBL_XSD_DIR);for(const d of [small,person,reg])assert.equal(v(d.xml).status,'PASS');}
  // The customer list flags the unknown one; the form sets its type and checks the entries.
  await p.evaluate(()=>go('parties','sales'));
  const sec=p.locator('#sec-cust');await sec.locator('[data-pf=tax]').selectOption('unset');
  assert.deepEqual(await sec.locator('.directory-record:visible h4').allInnerTexts(),['Unknown']);
  await p.evaluate(()=>{draft.partyEdit_cust='unknown';render();});
  const form=p.locator('#party-form-cust');assert.equal(await form.locator('[name=zatca_customerType]').inputValue(),'');await form.locator('[name=zatca_customerType]').selectOption('registered');await form.getByRole('button',{name:'Save changes'}).click();
  assert.match(await p.locator('#toast').innerText(),/VAT number/);
  await form.locator('[name=zatca_customerType]').selectOption('establishment');await form.getByRole('button',{name:'Save changes'}).click();
  await p.waitForFunction(()=>customerTaxType(custById('unknown'))==='establishment');
  // A tax invoice to a business without VAT and without any identification is refused.
  await assert.rejects(issue('unknown'),/commercial registration/i);
  await p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
  assert.deepEqual(errors,[]);console.log('PASS customer tax type sets the invoice type');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
