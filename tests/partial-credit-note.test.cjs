'use strict';
/* Ordinary, non-Phase-2 credit corrections: a real browser + Node save, followed
 * by the same save through the Worker SQLite engine. Synthetic accounts only. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'partial-cn-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server'),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const P=require('../public/js/credit-note-policy'),Integrity=require('../server/integrity');
const password='Local-only-partial-credit-password-2026';let n=0;const ok=m=>console.log('PASS '+(++n)+' '+m);
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port,b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH}),errors=[];
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Synthetic Co',nameAr:'شركة اختبار',vatNo:'300000000000003',crn:'1010000000',street:'Test Street',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'Synthetic company',vatNo:'300000000100003',terms:30}];
 seed.suppliers=[{id:'s1',name:'Synthetic supplier',vatNo:'300000000200003'}];
 seed.items=[{id:'m1',name:'Synthetic material',code:'MT-1',type:'material',unit:'EA',salesAccount:'4100',expenseAccount:'5200',inventoryAccount:'1435',payableAccount:'2000',cat:'S'}];
 seed.settings={...seed.settings,g1:{...seed.settings.g1,allowDirectBill:true,allowDirectInvoice:true,billFileRequired:false,deliveredOnly:false}};
 const headers={'X-ERP':'1'},api=(route,method,body)=>p.request.fetch(route,{method,headers,...(body?{data:body}:{})});
 const settle=async()=>{await p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);assert.equal(await p.evaluate(()=>ERPCloud.state.conflict?.error||null),null);};
 const get=async()=>await (await api('/api/data','GET')).json();
 const open=async id=>{await p.evaluate(id=>{go('inv','accounting');avOpen('inv',id);render();},id);await p.locator('.od-title h1').waitFor();};
 try{
 assert.equal((await api('/api/setup','POST',{username:'admin',name:'Admin',password})).status(),200);
 assert.equal((await api('/api/data','PUT',{baseRev:0,data:seed})).status(),200);
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const ids=await p.evaluate(()=>{
  createBill({direct:true,supplierId:'s1',supplierInvNo:'TEST-BILL',date:today(),lines:[{itemId:'m1',desc:'Material cost',cat:'S',unit:'EA',qty:10,price:30}]});
  const i=createInvoice({direct:true,customerId:'c1',date:today(),retPct:10,lines:[
   {desc:'Rental service',account:'4100',cat:'S',unit:'HUR',qty:4,price:100},
   {desc:'Synthetic material',itemId:'m1',account:'4100',cat:'S',unit:'EA',qty:5,price:50},
   {desc:'Exempt line',cat:'E',reason:'VATEX-SA-29 Exempt',account:'4100',unit:'EA',qty:1,price:20}]});
  const x=createInvoice({direct:true,customerId:'c1',date:today(),lines:[{desc:'Paid rental',account:'4100',cat:'S',unit:'HUR',qty:1,price:100}]});
  save();
  return {i:i.id,x:x.id,total:i.total};
 });
 await settle();await p.evaluate(id=>receivePayment(id,{amount:115,date:today(),account:'1100'}),ids.x);await settle();assert.equal(ids.total,767.5);
 const initial=(await get()).data,orig=initial.invoices.find(i=>i.id===ids.i),cogs=initial.journal.find(j=>j.id===orig.cogsJeId);
 assert.ok(cogs);assert.equal(cogs.lines.find(l=>l.account==='5200').debit,150);
 await open(ids.i);await p.locator('.od-btns button',{hasText:/^Credit note$/}).click();
 const modal=p.locator('#cnWindow');await modal.waitFor();
 await modal.locator('[data-cn-line="2"] button').click();
 await modal.locator('[data-cn-line="1"] button').click();
 await modal.locator('[data-cn-qty]').fill('2');await modal.locator('[data-cn-price]').fill('80');
 assert.equal(await modal.locator('[data-cn-sum=total]').innerText(),'184.00');
 // Add Item only offers original lines. Re-add/remove the exempt line.
 await modal.locator('[data-cn-add]').selectOption('2');await modal.locator('[data-cn-add-btn]').click();
 assert.equal(await modal.locator('[data-cn-sum=total]').innerText(),'204.00');
 await modal.locator('[data-cn-line="2"] button').click();
 await modal.locator('[name=reason]').fill('Rental rate corrected');
 await modal.getByRole('button',{name:'Save as Draft',exact:true}).click();await settle();
 const before=await get();
 assert.equal(before.data.creditNoteDrafts.length,1);assert.equal(before.data.journal.length,initial.journal.length);assert.equal(before.data.icv,initial.icv);assert.equal(before.data.creditNotes.length,0);
 ok('editable quantity/price, remove, re-add original item and save draft without posting');
 await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await p.evaluate(()=>go('cnl','accounting'));
 assert.match(await p.locator('[data-av-list]').innerText(),/Draft/);
 await p.locator('[data-av-list] tr.so-row').first().click();
 await p.locator('.od-btns button',{hasText:'Edit draft'}).click();
 await modal.waitFor();
 assert.equal(await modal.locator('[data-cn-qty]').inputValue(),'2');assert.equal(await modal.locator('[data-cn-price]').inputValue(),'80');
 await modal.getByRole('button',{name:'Preview',exact:true}).click();
 const preview=p.frameLocator('iframe[title="Document preview"]');
 await preview.locator('h1').waitFor();assert.match(await preview.locator('h1').innerText(),/DRAFT CREDIT NOTE/);
 assert.match(await preview.locator('body').innerText(),/184\.00/);assert.equal(await preview.locator('.inv-qr svg').count(),0);
 // Preview is an HTML dialog. Close it, then explicitly post the correction.
 await p.locator('dialog.erp-doc-preview button',{hasText:/^Close$/}).click();
 await modal.getByRole('button',{name:'Post credit note',exact:true}).click();await settle();
 const after=await get(),posted=after.data.creditNotes.find(n=>n.origIrn===orig.no);
 assert.equal(after.data.creditNoteDrafts.length,0);assert.deepEqual(after.data.invoices.find(i=>i.id===ids.i),orig);
 assert.equal(posted.net,160);assert.equal(posted.vat,24);assert.equal(posted.total,184);assert.equal(posted.ret,18.4);
 assert.equal(posted.cogsJeId,null);assert.deepEqual(after.data.stockMoves,initial.stockMoves);
 const je=after.data.journal.find(j=>j.id===posted.jeId);assert.deepEqual(je.lines.map(l=>[l.account,l.debit,l.credit]),[['4100',160,0],['2100',24,0],['1200',0,165.6],['1210',0,18.4]]);
 assert.equal(after.data.icv,initial.icv+1);assert.equal(posted.pih,initial.lastHash);
 assert.equal(await p.evaluate(id=>invCalc(S.invoices.find(i=>i.id===id)).out,ids.i),583.5);
 // A preparer can access the draft window, but never gets a post action.
 assert.ok((await api('/api/users','POST',{username:'draftonly',role:'custom',permissions:{accounting:'write',sales:'write'},actionPermissions:{},password})).ok());
 const prep=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();
 assert.ok((await prep.request.fetch('/api/login',{method:'POST',headers,data:{username:'draftonly',password}})).ok());
 await prep.goto('/');await prep.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 await prep.evaluate(id=>{go('inv','accounting');avOpen('inv',id);render();},ids.i);
 await prep.locator('.od-btns button',{hasText:/^Credit note$/}).click();
 assert.ok(await prep.locator('#cnWindow .cn-post').isDisabled());
 assert.ok(await prep.locator('#cnWindow button',{hasText:'Save as Draft'}).isEnabled());
 await prep.context().close();
 assert.equal(Integrity.inspect(after.data).length,0);
 ok('persisted draft reload and exact preview; explicit posting creates correct VAT/AR/retention without stock movement');
 // Forged draft excess, edited issued note, altered posted journal, new-note XML mismatch rejection.
 const patch=async(changes,rev=after.rev)=>api('/api/data','PATCH',{baseRev:rev,changes,remove:[]});
 const mal={id:'bad',originalInvoiceId:orig.id,customerId:orig.customerId,date:orig.date,reason:'bad',note:'',rows:[{originalLineIndex:0,qty:4,price:100}]};
 assert.equal((await patch({creditNoteDrafts:[mal]})).status(),422);
 assert.equal((await patch({creditNotes:[{...posted,net:161}]})).status(),422);
 assert.equal((await patch({journal:after.data.journal.map(j=>j.id===posted.jeId?{...j,lines:j.lines.map(l=>({...l,account:l.account==='4100'?'4200':l.account}))}:j)})).status(),422);
 assert.equal((await get()).rev,after.rev);ok('server rejects over-credit drafts and posted alterations atomically');
 // Worker cross-runtime accepts same legitimate posting and rejects stale revisions / over-credit.
 const {harness}=await import('./free-sqlite-adapter.mjs');
 const token='test-private-setup-token-for-credit-notes-only-000000000000000000000';
 const h=harness(path.join(process.env.DATA_DIR,'worker.sqlite'),path.join(repo,'public'),token);
 const wapi=async(route,method='GET',body,cookie)=>{const res=await h.fetch(new Request('https://erp.example.test/api/'+route,{method,headers:{'X-ERP':'1','Content-Type':'application/json','cf-connecting-ip':'192.0.2.42',...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})}));return {status:res.status,body:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};};
 let w=await wapi('setup','POST',{username:'admin',password,setupToken:token});assert.equal(w.status,200,JSON.stringify(w.body));const cookie=w.cookie;
 w=await wapi('data','PUT',{baseRev:0,data:before.data},cookie);assert.equal(w.status,200,JSON.stringify(w.body));
 const changes=Object.fromEntries(['creditNoteDrafts','journal','creditNotes','icv','lastHash','seq'].map(k=>[k,after.data[k]]));
 const corrupt=structuredClone(changes),cn=corrupt.creditNotes[0];
 cn.xml=cn.xml.replace('<cbc:PayableAmount currencyID="SAR">184.00</cbc:PayableAmount>','<cbc:PayableAmount currencyID="SAR">190.00</cbc:PayableAmount>');
 const unsigned=cn.xml.replace('<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">'+cn.qr+'</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>','');
 cn.hash=Buffer.from(require('node:crypto').createHash('sha256').update(unsigned,'utf8').digest('hex'),'latin1').toString('base64');corrupt.lastHash=cn.hash;
 assert.notEqual(cn.xml,changes.creditNotes[0].xml);
 assert.equal((await wapi('data','PATCH',{baseRev:w.body.rev,changes:corrupt,remove:[]},cookie)).status,422);
 w=await wapi('data','PATCH',{baseRev:w.body.rev,changes,remove:[]},cookie);assert.equal(w.status,200,JSON.stringify(w.body));
 const wrev=w.body.rev;assert.equal((await wapi('data','PATCH',{baseRev:wrev-1,changes,remove:[]},cookie)).status,409);
 assert.equal((await wapi('data','PATCH',{baseRev:wrev,changes:{creditNoteDrafts:[mal]},remove:[]},cookie)).status,422);
 ok('Cloudflare Worker same correction persists; duplicate revision and excessive credit rejected');
 // More than one correction, cumulative amount, use historical original rate.
 await p.evaluate(id=>{const i=S.invoices.find(x=>x.id===id);atomicRun(()=>createCreditNote(id,'Additional credit',{date:today(),rows:[{originalLineIndex:0,qty:2,price:100}]}));},ids.i);await settle();
 let current=(await get()).data,inv=current.invoices.find(i=>i.id===ids.i);
 assert.equal(P.remaining(current,inv).lines[0].net,40);assert.equal(P.remaining(current,inv).lines[0].vat,6);
 const fail=await p.evaluate(id=>{const before=JSON.stringify(S);try{createCreditNote(id,'Over-credit',{date:today(),rows:[{originalLineIndex:0,qty:1,price:50}]});return false;}catch(e){return JSON.stringify(S)===before;}},ids.i);assert.equal(fail,true);
 // Full financial correction on the paid service produces credit and correctly apportioned cash refund.
 await p.evaluate(id=>{createCreditNote(id,'Price adjustment after payment',{date:today(),rows:[{originalLineIndex:0,qty:1,price:75}]});},ids.x);await settle();
 assert.equal(await p.evaluate(id=>creditRefundable(S.invoices.find(i=>i.id===id)),ids.x),86.25);
 await p.evaluate(id=>refundCredit(id,{amount:86.25,date:today(),account:'1100'}),ids.x);await settle();
 assert.equal(await p.evaluate(id=>invCalc(S.invoices.find(i=>i.id===id)).out,ids.x),0);
 current=(await get()).data;assert.equal(Integrity.inspect(current).length,0);
 const tied=await p.evaluate(()=>['all','outstanding'].map(mode=>{const d=soaLandscapeData('cust','c1',mode,today(),today());return [d.ledgerBalance,SumouSoaLandscape.calculate(d).balance/100];}));
 assert.deepEqual(tied,[[353.5,353.5],[353.5,353.5]]);
 ok('multiple credits cap remaining value, failed posting rolls back and paid correction refunds verified customer credit');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
