'use strict';
/* Up to three company bank accounts, one chosen per invoice (owner, 31 Dec 2026). Isolated server, synthetic data. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'invbank-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';let n=0;const ok=m=>console.log('PASS '+(++n)+' '+m);
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 try{
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000',
  bank:{accName:'Sumou Sample',accNo:'111',bank:'First Sample Bank',iban:'SA0000000000000000001111'}};
 seed.customers=[{id:'c1',name:'Sample Customer',terms:30}];
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const flush=()=>p.evaluate(async()=>{save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});return ERPCloud.state.conflict?.error||'';});

 assert.equal(await p.evaluate(()=>bankSelectField()),'');
 ok('one bank only: no extra choice on the invoice form');

 await p.evaluate(()=>go('set'));await p.waitForSelector('[name=bankName2]',{state:'attached'});
 await p.evaluate(()=>{const f=document.querySelector('form[onsubmit*="saveCompany("]');
  const set=(k,v)=>{f.elements[k].value=v;};
  set('bankAccName2','Sumou Sample');set('bankAccNo2','222');set('bankName2','Second Sample Bank');set('bankIban2','SA00 0000 0000 0000 0000 2222');
  set('bankAccName3','Sumou Sample');set('bankAccNo3','333');set('bankName3','Third Sample Bank');set('bankIban3','SA0000000000000000003333');
  set('defaultBank','2');f.requestSubmit();});
 let r=await p.evaluate(()=>({slots:bankSlots().map(x=>x.bank),def:bankOf().bank,field:bankSelectField()}));
 assert.deepEqual(r.slots,['First Sample Bank','Second Sample Bank','Third Sample Bank']);assert.equal(r.def,'Second Sample Bank');
 assert.match(r.field,/value="2" selected/);assert.equal(await flush(),'');
 ok('three banks saved from Settings; Bank 2 is the default and pre-selected');

 r=await p.evaluate(()=>{S.settings={...(S.settings||{}),g1:{...(S.settings?.g1||{}),allowDirectInvoice:true,deliveredOnly:false}};
  go('inv');ui.newOpen.dinv=true;render();
  const make=bankId=>createInvoice({direct:true,customerId:'c1',date:today(),bankId,lines:[{desc:'Service',account:'4100',cat:'S',unit:'EA',qty:1,price:100}]});
  const a=make('3'),d=make(undefined);return {a:a.seller,d:d.seller.bank.bank,html:dpHtml('direct',{customerId:'c1',date:today(),bankId:'1',lines:[{desc:'Service',account:'4100',cat:'S',unit:'EA',qty:1,price:100}]},'proforma'),id:a.id};});
 assert.equal(r.a.bank.bank,'Third Sample Bank');assert.equal(r.a.banks,undefined);assert.equal(r.d,'Second Sample Bank');assert.equal(await flush(),'');
 ok('the invoice keeps only the chosen bank; no choice means the default');
 assert.match(JSON.stringify(r.html),/First Sample Bank/);assert.doesNotMatch(JSON.stringify(r.html),/Third Sample Bank/);
 ok('preview of an unsaved invoice shows the bank chosen on the form');

 const form=await p.evaluate(()=>{go('inv');ui.newOpen.dinv=true;render();const f=document.querySelector('form[onsubmit="return saveInvDirect(event)"]');
  return f?[...(f.elements.bankId?.options||[])].map(o=>o.value):null;});
 assert.deepEqual(form,['1','2','3']);
 const printed=await p.evaluate(id=>{const d=S.invoices.find(i=>i.id===id);let html='';const open=window.open;window.open=()=>({document:{write:h=>{html+=h;},close(){},open(){}},focus(){},print(){},addEventListener(){},setTimeout(){}});
  try{printDoc(d);}finally{window.open=open;}return {html:html||document.body.innerHTML,direct:docBank(d.seller).bank};},r.id);
 assert.equal(printed.direct,'Third Sample Bank');
 ok('invoice form offers all three accounts; the issued invoice prints its own');

 const Access=require(repo+'/public/js/access-policy');
 const data={company:{nameEn:'S',bank:{bank:'A'},banks:[{bank:'B'}],defaultBank:'2',zatcaProfile:{x:1}}};
 const seen=permissions=>Object.keys(Access.project(data,{role:'custom',permissions}).company||{});
 assert.deepEqual(seen({sales:'write'}),['nameEn','bank','banks','defaultBank']);
 assert.deepEqual(seen({accounting:'read'}),['nameEn','bank','banks','defaultBank']);
 assert.deepEqual(seen({inventory:'write'}),['nameEn']);
 ok('staff with sales or accounting access receive the bank accounts; others do not');

 assert.deepEqual(errors,[]);console.log('All '+n+' checks passed');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
