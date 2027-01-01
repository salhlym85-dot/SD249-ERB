'use strict';
/* A corrected receipt or vendor payment can be reset to draft and posted again with the same number, more than once (owner, 1 Jan 2027). */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'reset-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
let n=0;const ok=m=>console.log('PASS '+(++n)+' '+m);
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 try{
 const p=await (await b.newContext({baseURL:base})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password:'UI-test-Sumou-2026'},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345'};
 seed.settings={...seed.settings,g1:{...seed.settings?.g1,billFileRequired:false}}; // the file rule has its own tests
 seed.customers=[{id:'c1',name:'Sample Customer'},{id:'c2',name:'Other Customer'}];seed.suppliers=[{id:'s1',name:'Sample Vendor',vatNo:'310000000000003'}];
 await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}});
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const flush=()=>p.evaluate(()=>new Promise(r=>{save();const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r(ERPCloud.state.conflict?JSON.stringify(ERPCloud.state.conflict):'');}},30);}));
 for(const kind of ['in','out']){
  const docId=await p.evaluate(kind=>{const line=[{desc:'Sample',account:kind==='in'?'4100':'5200',cat:'S',qty:1,price:1000}];
   const d=kind==='in'?createInvoice({direct:true,customerId:'c1',date:today(),lines:line}):createBill({direct:true,supplierId:'s1',date:today(),supplierInvNo:'V-1',lines:line});
   recordPartnerPayment(kind,{partnerId:kind==='in'?'c1':'s1',date:today(),amount:500,journal:bankJournals()[0].code,['al_'+d.id]:500});return d.id;},kind);
  assert.equal(await flush(),'');
  const state=()=>p.evaluate(({kind,docId})=>{const d=(kind==='in'?S.invoices:S.bills).find(x=>x.id===docId),pm=S.payments.filter(x=>x.kind===kind),tb=S.journal.reduce((n,j)=>n+j.lines.reduce((a,l)=>a+(l.debit||0)-(l.credit||0),0),0);
   const bank=S.journal.reduce((n,j)=>n+j.lines.filter(l=>l.account===pm[0]?.account).reduce((a,l)=>a+(l.debit||0)-(l.credit||0),0),0);
   return {count:pm.length,no:pm[0]?.no,paid:kind==='in'?d.paidTrade:d.paid,history:(d.payments||[]).length,drafts:payDrafts().length,tb:Math.round(tb*100),entries:S.journal.length,bank};},{kind,docId});
  const first=(await state()).no;let amount=500;
  for(let round=1;round<=2;round++){
   amount=500-round*100;
   await p.evaluate(({kind,amount})=>{const x=S.payments.find(x=>x.kind===kind);openPayEdit(x.id);const f=document.createElement('form');f.innerHTML=`<input name="date" value="${today()}"><input name="amount" value="${amount}"><input name="journal" value="${x.journal}"><input name="memo" value="">`;savePayEdit({preventDefault(){},target:f},kind);},{kind,amount});
   assert.equal(await flush(),'');
   const before=await state();
   await p.evaluate(kind=>resetPaymentToDraft(S.payments.find(x=>x.kind===kind).id),kind);assert.equal(await flush(),'');
   assert.deepEqual([(await state()).count,(await state()).paid],[0,0]);
   await p.evaluate(kind=>payDraftPost(kind,payDrafts()[0].id),kind);assert.equal(await flush(),'');
   const after=await state();
   assert.deepEqual([after.count,after.no,after.paid,after.history,after.drafts,after.tb],[1,first,amount,1,0,0],kind+' round '+round+' '+JSON.stringify(after));
   assert.equal(after.entries,before.entries,'correction history is kept');assert.equal(after.bank,before.bank,'bank balance unchanged');
  }
  ok((kind==='in'?'customer receipt':'vendor payment')+': correct, reset, post again with the same number, twice; balances right');
 }
 // Another customer cannot take over the number of a corrected receipt.
 const refused=await p.evaluate(()=>{const no=S.payments.find(x=>x.kind==='in').no;resetPaymentToDraft(no);
  try{recordPartnerPayment('in',{partnerId:'c2',date:today(),amount:10,journal:bankJournals()[0].code,keepNo:no});return '';}catch(e){return e.message;}});
 assert.match(refused,/already used/);ok('the number of a corrected receipt cannot be used for another customer');
 assert.deepEqual(errors,[]);console.log('All '+n+' checks passed');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
