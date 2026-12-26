'use strict';
/* Equipment links (owner's rule): a product is a type; each sales-order rental line names the machine. One machine has
   one customer at a time (no overlapping sales orders or rental contracts) and one supplier for good (company machines
   never on a supplier PO; a sub-hired machine stays with its first supplier). The server refuses a bypass. The
   equipment register shows each machine with its sales order, supplier PO, timesheets and contracts. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'equipment-links-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 const settle=()=>p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
 const conflict=()=>p.evaluate(()=>ERPCloud.state.conflict?.error||null);
 const reload=async()=>{await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');};
 try{
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'admin',name:'Finance Admin',password:'UI-test-Sumou-2026'},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30},{id:'c2',name:'Coast Logistics',terms:30}];
 seed.suppliers=[{id:'s1',name:'Sudhir Rental',terms:30,vatNo:'310000000000003'},{id:'s2',name:'Atlas Equipment',terms:30,vatNo:'310000000000013'}];
 seed.items=[{id:'crane',code:'SA-EQ-00001',name:'Mobile crane 50T',type:'rental',salesAccount:'4000',expenseAccount:'5200',unit:'HR',price:350,cat:'S'}];
 seed.fleet=[{id:'u1',code:'CR-1',category:'Mobile crane',plate:'ABC 1234',status:'available'},{id:'u2',code:'CR-2',category:'Mobile crane',plate:'XYZ 9876',status:'available',ownership:'subhire'},{id:'u3',code:'CR-3',category:'Mobile crane',plate:'KLM 5555',status:'available',ownership:'subhire',supplierId:'s2'}];
 seed.settings={...seed.settings,g1:{deliveredOnly:false,receivedOnly:false,allowDirectBill:true}};
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const ids=await p.evaluate(async()=>{
  const L=[{desc:'Mobile crane 50T with operator',itemId:'crane',account:'4000',cat:'S',unit:'HR',qty:200,price:350}];
  const make=(c,no,from,to)=>{const cpo=createCustomerPO({customerId:c,custPoNo:no,date:from,validFrom:from,validTo:to,lines:L.map(l=>({...l})),acceptTerms:'yes'});cpo.status='confirmed';const so=createSalesOrder({cpoId:cpo.id,date:from});so.status='confirmed';return so;};
  const a=make('c1','EXT-1','2026-12-01','2027-03-31'),bb=make('c2','EXT-2','2027-01-15','2027-02-28'),c=make('c2','EXT-3','2027-05-01','2027-06-30'),d=make('c1','EXT-4','2027-08-01','2027-09-30');
  save();await new Promise(r=>setTimeout(r,300));await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});
  return {a:a.id,b:bb.id,c:c.id,d:d.id,line:x=>x};
 });
 assert.equal(await conflict(),null,'seed saved');
 const lineOf=so=>p.evaluate(id=>S.salesOrders.find(s=>s.id===id).lines[0].id,so);
 const pick=async(so,unit)=>{await p.evaluate(id=>{go('so','sales');soOpen(id);},so);await p.locator('.eq-machine select').first().selectOption(unit);await settle();};
 const machineOf=so=>p.evaluate(id=>S.salesOrders.find(s=>s.id===id).lines[0].unitId||'',so);

 // One customer at a time.
 await pick(ids.a,'u1');assert.equal(await machineOf(ids.a),'u1');assert.equal(await conflict(),null);
 if(OUT)await p.screenshot({path:path.join(OUT,'eq-so-line.png'),fullPage:true});
 await pick(ids.b,'u1');
 assert.match(await p.locator('#toast').innerText(),/CR-1 is already on/);assert.equal(await machineOf(ids.b),'','overlap refused');
 await pick(ids.c,'u1');assert.equal(await machineOf(ids.c),'u1','a later period is allowed');assert.equal(await conflict(),null);
 console.log('PASS one machine, one customer at a time');

 // The server refuses a bypass.
 await p.evaluate(id=>{S.salesOrders.find(s=>s.id===id).lines[0].unitId='u1';save();},ids.b);await settle();
 assert.match(await conflict(),/already on/);await reload();
 assert.equal(await machineOf(ids.b),'');
 console.log('PASS the server refuses an overlapping machine');

 // A company-owned machine cannot be on a supplier PO: refused before saving, and by the server.
 const lineC=await lineOf(ids.c);
 const makePo=(supplier,so,line,date)=>p.evaluate(([supplier,so,line,date])=>{try{atomicRun(()=>g1MakePO(supplier,date,'',[{desc:'Sub-hire crane',itemId:'crane',unit:'HR',qty:200,price:250,cat:'S',soLineId:line}],{soId:so,soNo:S.salesOrders.find(s=>s.id===so).no}));save();return 'ok';}catch(e){return e.message;}},[supplier,so,line,date]);
 assert.match(await makePo('s1',ids.c,lineC,'2027-05-01'),/company-owned/);
 assert.equal(await p.evaluate(()=>S.purchaseOrders.length),0,'nothing kept');
 await p.evaluate(([so,line])=>{const po=createPurchaseOrder({supplierId:'s1',date:'2027-05-01',lines:[{desc:'Sub-hire crane',account:'5200',cat:'S',unit:'HR',qty:200,price:250}]});po.soId=so;po.lines[0].soLineId=line;save();},[ids.c,lineC]);await settle();
 assert.match(await conflict(),/company-owned/);await reload();
 console.log('PASS company machine refused on a supplier PO (browser and server)');

 // A sub-hired machine stays with its first supplier.
 await pick(ids.c,'u2');assert.equal(await machineOf(ids.c),'u2');
 assert.equal(await makePo('s1',ids.c,lineC,'2027-05-01'),'ok');await settle();
 assert.equal(await conflict(),null,'first supplier PO sets the owner');
 assert.deepEqual(await p.evaluate(()=>ERPEquipment.owner(S,'u2')),{kind:'supplier',supplierId:'s1'});
 await pick(ids.d,'u2');
 const lineD=await lineOf(ids.d);
 assert.match(await makePo('s2',ids.d,lineD,'2027-08-01'),/belongs to another supplier/);
 console.log('PASS a sub-hired machine stays with its first supplier');

 // Equipment register and machine card.
 await p.evaluate(()=>go('equip','rental'));
 assert.match(await p.locator('.eq-table thead').innerText(),/Machine\s+Plate\s+Category\s+Owner\s+Customer\s+Sales order \/ contract\s+Rental period\s+Supplier PO\s+Timesheets\s+Status/);
 const row=async code=>(await p.locator('tr[data-unit]').filter({hasText:code}).innerText()).replace(/\s+/g,' ');
 assert.match(await row('CR-1'),/Company fleet Gulf Cranes SO-\d+/);
 assert.match(await row('CR-2'),/Sub-hired · Sudhir Rental[\s\S]*PO-/);
 assert.match(await row('CR-3'),/Sub-hired · Atlas Equipment[\s\S]*Available/);
 await p.locator('tr[data-unit=u1]').click();
 assert.match((await p.locator('.od-form').innerText()).replace(/\s+/g,' '),/Sales orders 1 SO-[\s\S]*Gulf Cranes[\s\S]*Supplier purchase orders 0/);
 if(OUT)await p.screenshot({path:path.join(OUT,'eq-card.png'),fullPage:true});
 console.log('PASS equipment register and machine card');

 // A rental contract cannot take a machine that a sales order has for the same period.
 const blocked=await p.evaluate(()=>{const ct=addContract({customerId:'c2',startDate:'2027-01-01',site:'Yard',po:'EXT-9',retPct:0});try{addContractUnit(ct.id,{unitId:'u1',basis:Object.keys(BASIS)[0],rate:300});return 'added';}catch(e){return e.message;}});
 assert.match(blocked,/on sales order/);
 console.log('PASS rental contract refuses a machine on a sales order');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
