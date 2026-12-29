'use strict';
/* Material quotation (owner's request, 29 Dec 2026): a lead time per line; Brand and Lead time print only when entered. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'qt-lead-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 try{
  const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30}];
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  const settle=()=>p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);

  // What prints: column titles of the PDF / preview and of Word, for each combination.
  const printed=await p.evaluate(async()=>{
   const out={};
   for(const [name,extra] of [['none',{}],['brand',{brand:'3M'}],['lead',{leadTime:'1-3 days'}],['both',{brand:'3M',leadTime:'1-3 days'}]]){
    const q=createQuotation({customerId:'c1',date:today(),qkind:'MT',transport:50,lines:[{desc:'Safety helmet',cat:'S',unit:'EA',qty:2,price:10,account:'4100',...extra},{desc:'Gloves',cat:'S',unit:'EA',qty:1,price:5,account:'4100'}]});
    const doc=new DOMParser().parseFromString(qtHtml(q),'text/html'),t=doc.querySelector('table.qt-items');
    out[name]={head:[...t.querySelectorAll('thead th')].map(x=>x.textContent.trim()),
     cells:[...t.tBodies[0].rows].map(r=>r.cells.length),
     width:[...t.querySelectorAll('thead th')].reduce((n,x)=>n+parseFloat(x.style.width),0),
     word:new TextDecoder().decode(await qtDocxBlob(q).arrayBuffer())};
   }
   save();return out;
  });
  const base7=['Sl no.','Product','Quantity','UOM','Price','Total price'];
  const want={none:base7,brand:['Sl no.','Product','Brand','Quantity','UOM','Price','Total price'],lead:['Sl no.','Product','Quantity','UOM','Lead time','Price','Total price'],
   both:['Sl no.','Product','Brand','Quantity','UOM','Lead time','Price','Total price']};
  for(const [name,head] of Object.entries(want)){
   const got=printed[name];assert.deepEqual(got.head,head,name);assert.deepEqual(got.cells,[head.length,head.length,head.length],name+' rows line up');
   assert.equal(Math.round(got.width),100,name+' widths');
   assert.equal(got.word.includes('>Brand<'),head.includes('Brand'),name+' Word brand');
   assert.equal(got.word.includes('>Lead time<'),head.includes('Lead time'),name+' Word lead time');
   assert.equal(got.word.includes('>1-3 days<'),head.includes('Lead time'),name+' Word value');
  }

  // Entered in the form, saved, shown again on Edit and in the record window.
  await settle();
  const id=await p.evaluate(()=>S.quotations.find(q=>!q.lines[0].brand&&!q.lines[0].leadTime).id);
  const open=async()=>{await p.evaluate(id=>{go('qt','sales');avOpen('qt',id);},id);await p.locator('#app .od-title h1').waitFor();};
  const form=p.locator('form[onsubmit="return saveQT(event)"]');
  const edit=async()=>{await p.locator('.od-btns button',{hasText:'Edit'}).click();await form.waitFor();};
  await open();await edit();
  await form.locator('.llt').first().fill('  2 weeks ');
  await form.locator('select[name=payTerms]').selectOption('ADVANCE');
  await form.locator('button[value=review]').click();await settle();
  const line=()=>p.evaluate(id=>S.quotations.find(q=>q.id===id).lines.map(l=>l.leadTime??null),id);
  assert.deepEqual(await line(),['2 weeks',null],'saved trimmed; an empty lead time is not stored');
  await open();assert.match(await p.locator('#app').innerText(),/Lead time: 2 weeks/);
  await p.locator('.act-panel').getByText('View details').first().click();await p.locator('.act-panel',{hasText:'Lead time'}).waitFor();
  await edit();assert.equal(await form.locator('.llt').first().inputValue(),'2 weeks');
  // The box belongs to material quotations only; equipment quotations do not show it.
  const box=form.locator('.llt').first(),kind=form.locator('select[name=qkind]');
  assert.equal(await box.isVisible(),true,'material form shows it');
  await kind.selectOption('EQ');assert.equal(await box.isVisible(),false,'equipment form hides it');
  await kind.selectOption('MT');assert.equal(await box.isVisible(),true);
  assert.deepEqual(errors,[]);
  console.log('PASS quotation lead time and optional Brand / Lead time columns');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
