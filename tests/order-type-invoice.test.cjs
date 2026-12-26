'use strict';
/* The order type chosen on the sales order (equipment rental or material supply) decides the invoice document, for the
   posted invoice and its draft. The type must be chosen, must fit the lines, and shows on the order. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'order-type-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH}),errors=[];
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 const toast=()=>p.evaluate(()=>document.getElementById('toast')?.textContent||'');
 try{
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'sample',name:'Sample',password:'UI-test-Sumou-2026'},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Al Awael General Contracting Company Ltd.',vatNo:'314858206100003',crn:'7007623759',street:'7681 Prince Fahd Street',city:'Al Khobar',postal:'34425'};
  seed.customers=[{id:'c1',name:'Sample Customer Company',terms:30,vatNo:'310000000000003'}];
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  const order=async(kind,desc,unit,qty,price,rejectedKind)=>{
   await p.evaluate(()=>{go('so','sales');soUi.open=null;ui.wfDirect=true;render();});
   const f=p.locator('#wfOrderForm');await f.waitFor();
   assert.equal(await f.locator('[name=kind]').inputValue(),'','a new order has no type until it is chosen');
   if(OUT&&kind==='service')await p.screenshot({path:path.join(OUT,'order-type-form.png')});
   await f.locator('[name=customerId]').selectOption('c1');
   await f.locator('[name=desc]').fill(desc);await f.locator('[name=unit]').fill(unit);
   await f.locator('[name=qty]').fill(String(qty));await f.locator('[name=price]').fill(String(price));
   await f.locator('button[type=submit]').click();
   assert.equal(await p.evaluate(()=>S.salesOrders.length),order.count,'not saved without a type');
   if(rejectedKind){await f.locator('[name=kind]').selectOption(rejectedKind);await f.locator('button[type=submit]').click();await p.waitForTimeout(200);
    assert.match(await toast(),/Choose the order type Equipment rental/);assert.equal(await p.evaluate(()=>S.salesOrders.length),order.count);}
   await f.locator('[name=kind]').selectOption(kind);await f.locator('button[type=submit]').click();
   await p.waitForFunction(n=>S.salesOrders.length===n,order.count+1);order.count++;
   return p.evaluate(()=>S.salesOrders.at(-1).id);
  };
  order.count=0;
  const invoice=id=>p.evaluate(id=>{
   const so=S.salesOrders.find(x=>x.id===id);so.status='confirmed';
   const qtys=Object.fromEntries(so.lines.map(l=>[l.id,1])),draft=dpHtml('so',{soId:id,date:today(),qtys},'draft');
   const inv={...so,id:'T',irn:'T',soId:id,subtype:'standard',issueDate:today(),buyer:{},seller:S.company};
   return {draft,posted:taxInvHtml(inv)};
  },id);
  const rental=/Rental month[\s\S]*Rental period/,material=/Delivery note no\.[\s\S]*Supply date/;
  const check=async(id,yes,no,head)=>{const r=await invoice(id);for(const h of [r.draft,r.posted]){assert.match(h,yes);assert.doesNotMatch(h,no);assert.match(h,head);}};

  // Hourly, then monthly, equipment: always the rental document; hours columns only when every line is hourly.
  const eq=await order('service','Crane 50T with operator','HR',200,180,'materials');
  await check(eq,rental,material,/>Hours</);
  await check(await order('service','Crane 50T with operator','MONTH',1,30000),rental,material,/>Unit</);
  const mt=await order('materials','Steel pipe 6 inch','EA',40,210);
  await check(mt,material,rental,/>Qty</);
  // The chosen type decides, not the line: the same free-text line on either order.
  await check(await order('service','Steel pipe 6 inch','EA',40,210),rental,material,/>Unit</);
  // A rental order left on the old default still prints as rental.
  await p.evaluate(id=>{S.salesOrders.find(x=>x.id===id).kind='materials';},eq);
  await check(eq,rental,material,/>Hours</);
  await p.evaluate(id=>{S.salesOrders.find(x=>x.id===id).kind='service';},eq);

  for(const [id,label] of [[eq,'Equipment rental'],[mt,'Material supply']]){
   await p.evaluate(id=>{go('so','sales');soOpen(id);},id);assert.equal((await p.locator('#app [data-so-type]').innerText()).trim(),label);
   if(OUT)await p.screenshot({path:path.join(OUT,'order-type-'+label.split(' ')[0].toLowerCase()+'.png')});
  }
  assert.deepEqual(errors,[]);
  console.log('PASS the sales order type decides the equipment or material invoice document');
 }finally{await b.close();server.close();}
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
