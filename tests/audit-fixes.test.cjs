'use strict';
/* Findings of the 29 Dec 2026 review, and the owner's decisions of the same day. Synthetic data.
   Server: posted bills, VAT-account tax lock, paid amounts and allocations, duplicate payroll and supplier invoice,
   tax hash against XML, archived audit trail, password guessing, host names on local installs, purchase approval
   with an empty or "sent" status, sales confirmed by sales staff, one payment approval with an optional second.
   Browser: half-up VAT, end-of-service years, discounted prices, bank-charge VAT in the return, negative stock
   received, buyer party on simplified invoice XML. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),http=require('node:http');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'audit-fixes-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const I=require(repo+'/server/integrity.js'),Y=require(repo+'/server/year-archive.js'),Access=require(repo+'/public/js/access-policy.js');
const seed=require(repo+'/seed/empty-company.json');
const clone=x=>JSON.parse(JSON.stringify(x)),admin={username:'admin',role:'admin'};
let passed=0;const ok=(c,m)=>{assert.ok(c,m);passed++;};

/* ---- server rules on a save ---- */
function base(){
 const d=clone(seed);
 d.settings.taxLock='2026-03-31';d.settings.purchaseLock='2026-03-31';d.settings.salesLock='2026-03-31';
 d.customers=[{id:'C1',name:'Customer'}];d.suppliers=[{id:'S1',name:'Supplier',vatNo:'300000000000003'}];
 d.journal.push({id:'BILL-1',date:'2026-02-10',source:'BILL',memo:'b',lines:[{account:'5000',debit:1000,credit:0},{account:'1300',debit:150,credit:0},{account:'2000',debit:0,credit:1150,partner:'S1'}]});
 d.bills=[{id:'BILL-1',no:'BILL-1',date:'2026-02-10',supplierId:'S1',supplierInvNo:'X1',lines:[{desc:'x',qty:1,price:1000,net:1000,vat:150,cat:'S',account:'5000'}],net:1000,vat:150,total:1150,byCat:{S:{taxable:1000,vat:150},Z:{taxable:0,vat:0},E:{taxable:0,vat:0},O:{taxable:0,vat:0}},paid:0,payments:[],jeId:'BILL-1'}];
 d.journal.push({id:'BILL-2',date:'2026-05-10',source:'BILL',memo:'b2',lines:[{account:'5000',debit:100,credit:0},{account:'2000',debit:0,credit:100,partner:'S1'}]});
 d.bills.push({id:'BILL-2',no:'BILL-2',date:'2026-05-10',supplierId:'S1',supplierInvNo:'X2',lines:[{desc:'y',qty:1,price:100,net:100,vat:0,cat:'Z',account:'5000'}],net:100,vat:0,total:100,byCat:{S:{taxable:0,vat:0},Z:{taxable:100,vat:0},E:{taxable:0,vat:0},O:{taxable:0,vat:0}},paid:0,payments:[],jeId:'BILL-2'});
 d.journal.push({id:'INV-1',date:'2026-04-10',source:'INV',memo:'i',lines:[{account:'1200',debit:1150,credit:0,partner:'C1'},{account:'4000',debit:0,credit:1000},{account:'2100',debit:0,credit:150}]});
 d.invoices=[{id:'INV-1',no:'INV-1',date:'2026-04-10',customerId:'C1',total:1150,ret:0,paidTrade:0,paidRet:0,payments:[],jeId:'INV-1',creditedBy:null}];
 return d;
}
const codes=(change,user=admin)=>{const old=base(),next=clone(old);change(next);try{I.guard(next,old,{user});return []}catch(e){return (e.issues||[{code:e.message}]).map(x=>x.code)}};
const receipt=(n,id,amount,alloc)=>{n.journal.push({id,date:'2026-04-20',source:'RCPT',memo:id,lines:[{account:'1000',debit:amount,credit:0},{account:'1200',debit:0,credit:amount,partner:'C1'}]});
 (n.payments=n.payments||[]).push({id,no:id,kind:'in',date:'2026-04-20',partnerId:'C1',amount,account:'1000',jeId:id,allocations:[{docId:'INV-1',amount:alloc}],advance:0});};
ok(codes(n=>{n.bills[0].date='2026-04-15';}).includes('posted_bill_immutable'),'a posted bill keeps its date');
ok(codes(n=>{Object.assign(n.bills[0],{vat:300,net:850});n.bills[0].byCat.S={taxable:850,vat:300};}).includes('posted_bill_immutable'),'a posted bill keeps its VAT');
ok(codes(n=>{n.bills.splice(0,1);}).includes('posted_bill_immutable'),'a posted bill is not deleted while its entry exists');
ok(codes(n=>{n.bills.splice(1,1);n.journal=n.journal.filter(j=>j.id!=='BILL-2');}).length===0,'reset to draft in an open period: bill and entry removed together');
ok(codes(n=>{n.bills[1].lines[0].recvBase=1;n.bills[1].lines[0].recvValue=100;}).length===0,'receiving stock against a posted bill line is allowed');
ok(codes(n=>{n.journal.push({id:'JE-9',date:'2026-03-15',source:'JE',memo:'adj',lines:[{account:'2100',debit:500,credit:0},{account:'4000',debit:0,credit:500}]});}).includes('locked_period'),'the tax lock covers manual entries on VAT accounts');
ok(codes(n=>{n.journal.push({id:'JE-8',date:'2026-03-15',source:'JE',memo:'adj',lines:[{account:'5000',debit:5,credit:0},{account:'1000',debit:0,credit:5}]});}).length===0,'entries without VAT lines follow the global lock only');
ok(codes(n=>{n.invoices[0].paidTrade=1150;}).includes('paid_without_payment'),'paid amount needs a receipt');
ok(codes(n=>{n.bills[1].paid=100;}).includes('paid_without_payment'),'bill paid amount needs a payment');
ok(codes(n=>{receipt(n,'R1',1150,1150);n.invoices[0].paidTrade=1150;}).length===0,'a real receipt settles the invoice');
ok(codes(n=>{receipt(n,'R1',1150,1150);receipt(n,'R2',1150,1150);n.invoices[0].paidTrade=2300;}).includes('overallocated_document'),'receipts cannot allocate more than the invoice');
ok(codes(n=>{for(const id of ['PR-1','PR-2']){n.journal.push({id:'J'+id,date:'2026-05-31',source:'PAYROLL',memo:id,lines:[{account:'5020',debit:100,credit:0},{account:'2300',debit:0,credit:100}]});(n.payrolls=n.payrolls||[]).push({id,period:'2026-05',date:'2026-05-31',lines:[],grossTotal:100,netTotal:100,jeId:'J'+id,netPaid:0,gosiPaid:0,payments:[]});}}).includes('duplicate_payroll'),'one payroll per month');
ok(codes(n=>{n.journal.push({id:'BILL-3',date:'2026-05-11',source:'BILL',memo:'b3',lines:[{account:'5000',debit:100,credit:0},{account:'2000',debit:0,credit:100,partner:'S1'}]});n.bills.push({...clone(n.bills[1]),id:'BILL-3',no:'BILL-3',date:'2026-05-11',jeId:'BILL-3'});}).includes('duplicate_supplier_invoice'),'one bill per supplier invoice number');
{const old=base(),next=clone(old),xml='<Invoice><cbc:ID>INV-2</cbc:ID></Invoice>',qr='QQ==';
 next.journal.push({id:'INV-2',date:'2026-04-11',source:'INV',memo:'i2',lines:[{account:'1200',debit:115,credit:0,partner:'C1'},{account:'4000',debit:0,credit:100},{account:'2100',debit:0,credit:15}]});
 next.invoices.push({id:'INV-2',no:'INV-2',irn:'INV-2',icv:1,pih:old.lastHash||'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==',date:'2026-04-11',customerId:'C1',total:115,ret:0,paidTrade:0,paidRet:0,payments:[],jeId:'INV-2',xml,qr,hash:'d3Jvbmc='});
 next.icv=1;next.lastHash='d3Jvbmc=';
 let found=[];try{I.guard(next,old,{user:admin})}catch(e){found=e.issues.map(x=>x.code)}
 ok(found.includes('tax_hash_mismatch'),'the hash of a new tax document must match its XML');}

/* ---- access rules ---- */
const clerk={username:'clerk',role:'custom',permissions:{sales:'write',purchase:'write'},actionPermissions:{}};
ok(Access.canAction(clerk,'sales','approve')&&!Access.canAction(clerk,'sales','post')&&!Access.canAction(clerk,'purchase','approve'),'sales approval comes with sales edit access only');
for(const status of ['',undefined,'sent','approved'])assert.throws(()=>Access.apply({purchaseOrders:[]},clerk,{changes:{purchaseOrders:[{id:'P1',status,lines:[]}]},remove:[]}),/approve/,'purchase order '+status);
ok(true,'a purchase order saved empty, sent or approved needs the approval right');
Access.apply({purchaseOrders:[]},clerk,{changes:{purchaseOrders:[{id:'P1',status:'draft',lines:[]}]},remove:[]});
Access.apply({salesOrders:[]},clerk,{changes:{salesOrders:[{id:'S1',status:'confirmed',lines:[]}]},remove:[]});ok(true,'drafts and sales orders by sales staff');
{const archive={year:2025,collections:{employees:[{id:'e1'}]},audit:[{at:'x',by:'a',section:'employees',action:'Updated'},{at:'y',by:'a',section:'calendarEvents',action:'Created'}]};
 const seen=Y.projectArchive(archive,{username:'cal',role:'custom',permissions:{calendar:'read'}},{settings:{}}).audit;
 ok(seen.length===1&&seen[0].section==='calendarEvents','archived audit trail is filtered by access');}

const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const port=server.address().port,base_='http://127.0.0.1:'+port;
 const pw='UI-test-Sumou-2026';
 const call=async(route,method,body,cookie)=>{const r=await fetch(base_+'/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},body:body&&JSON.stringify(body)});return {status:r.status,body:await r.json().catch(()=>({})),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 // A web page pointing its own domain at this computer gets no answer.
 const host=await new Promise(done=>http.get({host:'127.0.0.1',port,path:'/api/status',headers:{Host:'rebind.example:'+port}},r=>{r.resume();done(r.statusCode);}));
 ok(host===421,'local install refuses unknown host names');
 const a=await call('setup','POST',{username:'admin',name:'Admin',password:pw});
 const data=clone(seed);data.company={...data.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 data.customers=[{id:'c1',name:'Walk-in customer',terms:0}];data.suppliers=[{id:'s1',name:'Supplier',terms:30}];
 data.items=[{id:'m1',code:'M-1',name:'Steel plate',type:'material',salesAccount:'4100',expenseAccount:'5200',inventoryAccount:'1435',unit:'EA',price:100,cost:10,cat:'S'}];
 data.settings={...data.settings,g1:{deliveredOnly:false,receivedOnly:false,allowDirectBill:true,allowDirectInvoice:true,billFileRequired:false}};
 assert.equal((await call('data','PUT',{baseRev:0,data},a.cookie)).status,200);
 for(const [u,role] of [['checker','viewer'],['approver','admin'],['second','admin'],['author','viewer'],['cashier','viewer']])assert.equal((await call('users','POST',{username:u,name:u,role,password:pw},a.cookie)).status,200);
 // Guessing the current password is limited.
 const v=(await call('login','POST',{username:'author',password:pw})).cookie;let last;
 for(let i=0;i<7;i++)last=(await call('password','POST',{current:'wrong-'+i,password:'Another-password-1'},v)).status;
 ok(last===429,'password guessing is throttled');
 // Payment requests: one approval releases the payment; a second approver is optional.
 const login=async u=>(await call('login','POST',{username:u,password:pw})).cookie;
 const s={author:v,checker:await login('checker'),approver:await login('approver'),second:await login('second')};
 const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a7sAAAAASUVORK5CYII=';
 for(const u of ['approver','second'])assert.equal((await call('requests','POST',{action:'signature',image},s[u])).status,200);
 assert.equal((await call('requests','POST',{action:'rights',rights:{checker:{check:true},approver:{approve1:true},second:{approve2:true}}},a.cookie)).status,200);
 const payment={action:'create',kind:'Payment',amount:115,net:100,vat:15,date:'2035-01-01',requiredBy:'2035-01-02',payee:'Supplier',account:'1000',method:'Cash',officer:'cashier',detail:'Fuel',checker:'checker',approver1:'approver'};
 const one=(await call('requests','POST',payment,s.author)).body.id;ok(one>0,'request with one approver');
 const step=async(who,action,id)=>(await call('requests','POST',{action,id,reference:'ok'},s[who])).status;
 assert.equal(await step('checker','check',one),200);assert.equal(await step('approver','approve',one),200);
 const state=async id=>(await call('requests','GET',undefined,a.cookie)).body.rows.find(r=>r.id===id).status;
 ok(await state(one)==='approved','one approval releases the payment');
 const two=(await call('requests','POST',{...payment,approver2:'second'},s.author)).body.id;
 assert.equal(await step('checker','check',two),200);assert.equal(await step('approver','approve',two),200);
 ok(await state(two)==='second','a named second approver adds a step');
 assert.equal(await step('second','approve',two),200);ok(await state(two)==='approved','second approval releases it');
 const later=(await call('requests','POST',payment,s.author)).body.id;
 assert.equal((await call('requests','POST',{action:'reassign',id:later,step:'approver2',person:'second',reference:'Large amount'},s.author)).status,200);
 assert.equal(await step('checker','check',later),200);assert.equal(await step('approver','approve',later),200);
 ok(await state(later)==='second','the requester can add a second approver before approval');
 // Browser calculations.
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 try{
  const p=await (await b.newContext({baseURL:base_})).newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
  await p.request.fetch('/api/login',{method:'POST',data:{username:'admin',password:pw},headers:{'X-ERP':'1'}});
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  const r=await p.evaluate(()=>{
   const out={vat:[calcLines([{qty:1,price:1.5,cat:'S'}]).vat,calcLines([{qty:1,price:6.7,cat:'S'}]).vat],amt:amt(1.005)};
   S.employees=[{id:'e1',name:'Five Years',hireDate:'2021-01-01',status:'active',basic:10000,housing:0,transport:0}];
   const eos=hr43EosCalc('e1','2025-12-31','resignation');out.eos=[eos.serviceYears,eos.factor];
   const doc={kind:'INV',subtype:'simplified',irn:'X',uuid:'u',icv:1,pih:'p',issueDate:'2026-12-29',issueTime:'10:00:00',seller:{...S.company,vatNo:'3000&00'},buyer:{name:'Walk-in'},lines:[{desc:'a',qty:1,price:100,net:100,vat:15,cat:'S',unit:'EA'}],net:100,vat:15,total:115,byCat:{S:{taxable:100,vat:15},Z:{taxable:0,vat:0},E:{taxable:0,vat:0},O:{taxable:0,vat:0}},xmlUnitVersion:2};
   const xml=buildXml(doc,'');out.party=xml.includes('<cac:AccountingCustomerParty>');out.escaped=xml.includes('3000&amp;00');
   return out;});
  ok(r.vat[0]===0.23&&r.vat[1]===1.01&&r.amt==='1.01','VAT rounds half-up on the decimal value');
  ok(r.eos[0]===5&&Math.abs(r.eos[1]-1/3)<1e-9,'five calendar years of service is the one-third band');
  ok(r.party&&r.escaped,'simplified invoice XML has the buyer party and escaped VAT numbers');
  // Negative stock received: the cost difference goes to cost of sales and the warehouse is left without value.
  const stock=await p.evaluate(()=>{
   ensureInventory();const wh=invCfg().defaultWh,it=S.items[0];
   atomicRun(()=>{S.stockMoves.push({id:'mv-x',seq:nextStockSeq(),date:today(),itemId:it.id,whId:wh,lotId:null,qty:-10,unitCost:10,value:-100,type:'delivery',src:'TEST',ref:'T',serials:[],serialIds:[]});
    stkApplyReceipt(it,wh,{qty:10,unitCost:20,date:today(),type:'receipt',ref:'R'});});
   return {qty:stkQty(it.id,wh),value:stkValue(it.id,wh),je:S.journal.filter(j=>j.memo.startsWith('Cost of goods sold before receipt')).map(j=>j.lines.map(l=>[l.account,l.debit,l.credit]))};});
  ok(stock.qty===0&&stock.value===0&&JSON.stringify(stock.je)===JSON.stringify([[['5200',100,0],['1435',0,100]]]),'receipt covering negative stock moves the difference to cost of sales');
  // Bank-charge VAT is in the VAT return.
  const vatr=await p.evaluate(()=>{atomicRun(()=>post(today(),'Input VAT on bank charge – SNB',[{account:'1300',debit:5.75},{account:'1000',credit:5.75}],'IMP'));return taxDocumentTotals(today(),today()).purch.S;});
  ok(vatr.vat===5.75&&vatr.taxable===38.33,'bank-charge VAT counts in the return');
  assert.deepEqual(errors,[]);
 }finally{await b.close()}
 console.log('PASS '+passed+' review findings and owner decisions');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
