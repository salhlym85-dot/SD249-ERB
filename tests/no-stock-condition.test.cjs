'use strict';
/* Owner's decisions of 23 Dec 2026, isolated server and synthetic data:
   - material is delivered before it is invoiced, but stock on hand is not a condition: a delivery and its invoice go
     through with an empty warehouse, and the shortfall shows as negative stock;
   - a sales order made from a quotation or customer PO accepts lines typed without a product. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'no-stock-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 try{
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'Zamil Operations',terms:30}];
 seed.items=[{id:'m1',code:'SA-MT-1',name:'Industrial plug 32A',type:'material',salesAccount:'4100',expenseAccount:'5200',inventoryAccount:'1435',unit:'EA',price:31,cat:'S'}];
 seed.invSettings={...seed.invSettings,costGuard:'warn'}; // these checks are not about purchase cost (material-cost.test.cjs)
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const flush=()=>p.evaluate(async()=>{save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});return ERPCloud.state.conflict?.error||'';});
 // Delivery and invoice of material with an empty warehouse.
 const r=await p.evaluate(()=>{const d0=today();
  const cpo=createCustomerPO({customerId:'c1',custPoNo:'PO-1',date:d0,validFrom:d0,acceptTerms:'yes',lines:[{desc:'Industrial plug 32A',itemId:'m1',account:'4100',cat:'S',unit:'EA',qty:5,price:31}]});cpo.status='confirmed';
  const so=createSalesOrder({cpoId:cpo.id,date:d0});so.status='confirmed';
  const wh=invCfg().defaultWh,onHand=stkQty('m1',wh);
  // Material can be invoiced before the delivery note (update file, 24 Dec 2026).
  let blocked='',inv=null;try{inv=createInvoice({soId:so.id,date:d0});}catch(e){blocked=e.message;}
  const no=nextDnNo(d0),dn={id:uid('dn'),no,date:d0,deliveredOn:d0,stockWh:wh,customerId:'c1',soId:so.id,invId:'',status:'delivered',rows:[{desc:'Industrial plug 32A',unit:'EA',qty:5,remarks:'',soLineId:so.lines[0].id}],project:'',location:'',vehicle:'',driver:'',driverId:'',ref:'',notes:'',preparedBy:'',waybill:'',tripNo:'',receivedBy:'',receivedOn:'',podRef:''};
  materialMove(dn,false);S.deliveryNotes=S.deliveryNotes||[];S.deliveryNotes.push(dn);
  return {onHand,blocked,after:stkQty('m1',wh),inv:inv?.no,physical:!!dn.physicalId};
 });
 assert.equal(r.onHand,0,'the warehouse is empty');
 assert.equal(r.blocked,'','the invoice no longer waits for the delivery');
 assert.equal(r.physical,true,'the delivery moved the material out of the warehouse');
 assert.equal(r.after,-5,'the shortfall shows as negative stock');
 assert.ok(r.inv);assert.equal(await flush(),'','the server accepts the delivery and the invoice');
 console.log('PASS material invoiced before delivery with an empty warehouse; the delivery moves it once');
 // A sales order from a quotation with typed lines (no product).
 const so2=await p.evaluate(()=>{const d0=today();const q=createQuotation({customerId:'c1',date:d0,qkind:'MT',lines:[{desc:'32A 5PIN INDUSTRIAL PLUG (MALE) 415V',account:'4100',cat:'S',unit:'EA',qty:5,price:31}]});q.status='approved';
  ui.newOpen.so=true;go('so','sales');return q.id;});
 assert.equal(await flush(),'');
 const before=await p.evaluate(()=>S.salesOrders.length);
 await p.evaluate(id=>{soUiCreating=true;try{createSOFromQuote({qtId:id,date:today(),custPoNo:'PO_IFM-1',accepted:'yes'});}finally{soUiCreating=false;}},so2);
 assert.equal(await p.evaluate(()=>S.salesOrders.length),before+1);assert.equal(await flush(),'');
 assert.equal(await p.evaluate(()=>S.salesOrders.at(-1).lines[0].itemId||''),'','the typed line keeps no product');
 console.log('PASS sales order from a quotation with typed lines (no product)');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
