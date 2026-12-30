'use strict';
/* Material cost without physical stock (owner, 30 Dec 2026, option 1). Isolated server, synthetic data. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'matcost-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';let n=0;const ok=m=>console.log('PASS '+(++n)+' '+m);
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 try{
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'Zamil Operations',terms:30}];seed.suppliers=[{id:'s1',name:'Plug Vendor A',vatNo:'300000000100003'},{id:'s2',name:'Plug Vendor B',vatNo:'300000000200003'}];
 const item=(id,code,name)=>({id,code,name,type:'material',salesAccount:'4100',expenseAccount:'5200',inventoryAccount:'1435',payableAccount:'2000',unit:'EA',price:50,cat:'S'});
 seed.items=[item('m1','MT-1','Plug 32A'),item('m2','MT-2','Cable'),item('m3','MT-3','Old stock item'),item('m4','MT-4','Never bought')];
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const flush=()=>p.evaluate(async()=>{save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});return ERPCloud.state.conflict?.error||'';});
 await p.evaluate(()=>{S.settings={...(S.settings||{}),g1:{...(S.settings?.g1||{}),allowDirectBill:true,allowDirectInvoice:true,allowDirectSO:true,billFileRequired:false,deliveredOnly:false}};
  window.T={
   bill:(supplierId,itemId,qty,price,ref)=>createBill({direct:true,supplierId,supplierInvNo:ref,date:today(),lines:[{itemId,desc:ref,cat:'S',unit:'EA',qty,price}]}),
   inv:(itemId,qty,price=50)=>createInvoice({direct:true,customerId:'c1',date:today(),lines:[{itemId,desc:'Sale',account:'4100',cat:'S',unit:'EA',qty,price}]}),
   lines:id=>S.journal.find(j=>j.id===id).lines.map(l=>[l.account,r2(l.debit||0),r2(l.credit||0)]),
   bal:a=>r2(S.journal.flatMap(j=>j.lines).filter(l=>l.account===a).reduce((n,l)=>n+(l.debit||0)-(l.credit||0),0)),
   fail:f=>{try{f();return '';}catch(e){return e.message;}}
  };});
 assert.equal(await flush(),'');

 let r=await p.evaluate(()=>{const b=T.bill('s1','m1',10,30,'A-1');return {id:b.id,lines:T.lines(b.jeId),cost:S.items.find(i=>i.id==='m1').cost,je:S.journal.length};});
 assert.deepEqual(r.lines,[['1435',300,0],['1300',45,0],['2000',0,345]]);assert.equal(r.cost,30);
 assert.equal(await flush(),'','server accepts the bill');const billA=r.id;
 ok('vendor bill: Dr Inventory, Dr Input VAT, Cr Trade payable; default purchase price updated');

 r=await p.evaluate(()=>{const i=T.inv('m1',4);return {id:i.id,sale:T.lines(i.jeId),cogs:T.lines(i.cogsJeId),src:i.costSources.map(c=>[c.billNo,c.qty,c.value]),inv:T.bal('1435')};});
 assert.deepEqual(r.sale,[['1200',230,0],['4100',0,200],['2100',0,30]]);
 assert.deepEqual(r.cogs,[['5200',120,0],['1435',0,120]]);assert.equal(r.inv,180);assert.equal(r.src[0][2],120);
 assert.equal(await flush(),'','server accepts the invoice and its cost entry');const inv1=r.id;
 ok('invoice: sale at selling price; COGS and Inventory at purchase cost, traced to the bill');

 r=await p.evaluate(billA=>({reset:(()=>{const before=S.bills.length;resetBillToDraft(billA);return S.bills.length===before;})(),
  rev:(()=>{const j=S.bills.find(b=>b.id===billA).jeId;try{jeReverse(j);}catch(e){}return !S.journal.find(x=>x.id===j).reversedBy;})()}),billA);
 assert.equal(r.reset,true,'a sold bill cannot be reset');assert.equal(r.rev,true,'a sold bill entry cannot be reversed');
 ok('a bill whose cost is on an invoice cannot be reset or reversed');

 r=await p.evaluate(id=>{createCreditNote(id,'Goods returned');return {inv:T.bal('1435'),cogs:T.bal('5200')};},inv1);
 assert.deepEqual(r,{inv:300,cogs:0});assert.equal(await flush(),'');
 r=await p.evaluate(()=>{const i=T.inv('m1',10);return {cogs:T.lines(i.cogsJeId),inv:T.bal('1435')};});
 assert.deepEqual(r,{cogs:[['5200',300,0],['1435',0,300]],inv:0});assert.equal(await flush(),'');
 ok('credit note returns the cost; re-invoicing uses it once and Inventory clears to zero');

 r=await p.evaluate(()=>({none:T.fail(()=>T.inv('m1',1)),never:T.fail(()=>T.inv('m4',1)),je:S.journal.length}));
 assert.match(r.none,/record the vendor bill first/);assert.match(r.never,/record the vendor bill first/);
 ok('nothing left to sell, or never bought: stopped, so no cost is taken twice');

 r=await p.evaluate(()=>{T.bill('s1','m2',3,10,'C-1');T.bill('s2','m2',3,10.01,'C-2');
  const one=T.inv('m2',2),two=T.inv('m2',4);return {a:one.costSources.map(c=>[c.qty,c.value]),b:two.costSources.map(c=>[c.qty,c.value]),inv:T.bal('1435')};});
 assert.deepEqual(r.a,[[2,20.02]]);assert.deepEqual(r.b,[[1,10.01],[3,30]]);assert.equal(r.inv,0);assert.equal(await flush(),'');
 ok('latest purchase price first, different vendors, rounding leaves no halalas behind');

 r=await p.evaluate(()=>{const d=today();
  // a bill posted before this change went straight to cost
  atomicRun(()=>{const je=post(d,'Old vendor bill',[{account:'5200',debit:100},{account:'1300',debit:15},{account:'2000',credit:115,partner:'s1'}],'BILL');
   S.bills.push({id:'old1',no:'BILL-OLD',supplierId:'s1',supplierInvNo:'O-1',date:d,lines:[{itemId:'m3',desc:'Old',qty:5,price:20,net:100,vat:15,total:115,account:'5200',cat:'S',unit:'EA'}],payments:[],paid:0,net:100,vat:15,total:115,jeId:je.id});});
  const je=S.journal.length,i=T.inv('m3',5);const more=T.fail(()=>T.inv('m3',1));
  return {cogs:i.cogsJeId,added:S.journal.length-je,more};});
 assert.equal(r.cogs,null);assert.equal(r.added,1);assert.match(r.more,/record the vendor bill first/);assert.equal(await flush(),'');
 ok('goods on older bills are not costed a second time');

 r=await p.evaluate(()=>{S.invSettings={...(S.invSettings||{}),costGuard:'warn'};const i=T.inv('m4',1);S.invSettings.costGuard='block';return i.cogsJeId;});
 assert.equal(r,null);assert.equal(await flush(),'');ok('the warn setting allows the invoice with no cost posted');

 r=await p.evaluate(async()=>{const tb=S.journal.every(j=>Math.abs(j.lines.reduce((n,l)=>n+(l.debit||0)-(l.credit||0),0))<0.001);
  const reps=Object.keys(MC_REPORTS).map(k=>[k,mcReport(k,'','').rows.length]);
  ui.mcRep={kind:'profit',from:'',to:''};go('invrep','inventory');const html=document.body.innerText;
  await new Promise(z=>setTimeout(z,500));return {tb,reps,profit:mcReport('profit','','').rows,title:html.includes('Material reports'),audit:(S.audit||[]).some(a=>a.ref==='MT-1'&&(a.changes||[]).some(c=>c.f==='cost'))};});
 assert.equal(r.tb,true);assert.equal(r.title,true);assert.equal(r.audit,true);
 for(const [k,c] of r.reps)assert.ok(c>0,k+' report has rows');
 ok('every entry balances; seven reports fill; cost changes are on the activity log');
  // year archive: a bill still holding goods not yet invoiced must stay live
 const archive=require(repo+'/server/year-archive');
 const holder=qty=>archive.planYear({settings:{lockDate:'2001-12-31'},bills:[{id:'billx',no:'BILLX',date:'2001-01-05',total:100,paid:100,jeId:'JE-x',lines:[{stockCost:true,stockQty:5}]}],
  journal:[{id:'JE-x',date:'2001-01-05',source:'BILL',lines:[]}],invoices:[{id:'invx',no:'INVX',date:'2001-02-01',total:0,ret:0,paidTrade:0,paidRet:0,costSources:[{billId:'billx',billLine:0,qty}]}]},2001);
 assert.equal((holder(3).archive.counts.bills)||0,0);assert.equal(holder(5).archive.counts.bills,1);
 ok('year archive keeps a bill until all of its goods are invoiced');
 // a purchasing login without Inventory rights can still post a material bill
 await p.request.fetch('/api/users',{method:'POST',headers:{'X-ERP':'1'},data:{username:'buyer',name:'Buyer',password,role:'custom',permissions:{purchase:'write',inventory:'read',accounting:'write'},actionPermissions:{purchase:{post:true,approve:true},accounting:{post:true}}}}).then(async x=>assert.equal(x.status(),200,await x.text()));
 const q=await (await b.newContext({baseURL:base})).newPage();q.on('pageerror',e=>errors.push(e.message));q.on('dialog',d=>d.accept());
 await q.request.fetch('/api/login',{method:'POST',headers:{'X-ERP':'1'},data:{username:'buyer',password}});await q.goto('/');await q.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const bought=await q.evaluate(async()=>{const bill=createBill({direct:true,supplierId:'s1',supplierInvNo:'B-9',date:today(),lines:[{itemId:'m2',desc:'Cable',cat:'S',unit:'EA',qty:1,price:77}]});save();
  await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});return {no:bill.no,error:ERPCloud.state.conflict?.error||''};});
 assert.equal(bought.error,'');ok('a purchasing login without Inventory rights posts a material bill');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
