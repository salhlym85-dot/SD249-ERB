import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Buffer} from 'node:buffer';
import {createRequire} from 'node:module';
import storage from '../server/zatca-store.js';
import lifecycle from '../server/zatca-local-lifecycle.js';
import posting from '../server/zatca-local-posting.js';
import preflight from '../server/zatca-erp-preflight.js';
import State from '../server/state.js';
import Access from '../public/js/access-policy.js';
import Report from '../public/js/fiscal-note-report.js';
import {localIssuer} from '../server/zatca-local-issue.mjs';
import {invoiceHash} from '../server/zatca-hash-node.mjs';
const require=createRequire(import.meta.url);
const folder=mkdtempSync(join(tmpdir(),'sumou-note-report-isolated-'));
process.env.NODE_ENV='test';process.env.DATA_DIR=folder;process.env.SECURE_COOKIES='0';
let server;
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const environment='sandbox',egsId='NOTE-REPORT-TEST',actor='admin',user={role:'admin',username:actor,name:'Synthetic admin'},auth={isolatedTest:true};
const date=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'});
const prev=new Date(Date.parse(date+'T00:00:00Z')-86400e3).toISOString().slice(0,10);
const schemas=process.env.ZATCA_UBL_XSD_DIR||resolve('generated/zatca-runtime/schemas');
const profile={street:'Synthetic Street',building:'1234',district:'District',postal:'34425',country:'SA',idScheme:'CRN',idNumber:'1234567890'};
let db,browser;
function adapter(){
 db=new DatabaseSync(join(folder,'zatca-fiscal.sqlite'));db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');const params=p=>p.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);
 return {exec:(q,...p)=>db.prepare(q).run(...params(p)),rows:(q,...p)=>db.prepare(q).all(...params(p)),one:(q,...p)=>db.prepare(q).get(...params(p))||null,tx(fn){db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}}};
}
function clear(store,id,seller){
 const flow=new lifecycle.LocalFiscalLifecycle(store,{canonicalHash:invoiceHash,isolatedTest:true});
 flow.queue(environment,id,actor);const cl=flow.claim(environment,id,actor),row=store.db.one('SELECT * FROM zatca_documents WHERE id=?',id),snap=JSON.parse(row.snapshot_json),xml=Buffer.from(row.submitted_xml).toString('utf8');
 const values=[seller.name,seller.vatNo,new Date(row.issue_date+'T'+row.issue_time+'+03:00').toISOString().replace('.000Z','Z'),snap.calculation.total,snap.calculation.vat,Buffer.from(row.invoice_hash,'base64'),Buffer.from('test signature'),Buffer.from('test public key')];
 const qr=Buffer.concat(values.map((x,i)=>{const b=Buffer.isBuffer(x)?x:Buffer.from(x);return Buffer.concat([Buffer.from([i+1,b.length]),b]);})).toString('base64');
 const stamp='<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignatureValue>c3ludGhldGlj</ds:SignatureValue></ds:Signature></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>';
 const ref='<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">'+qr+'</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>';
 flow.finish(environment,id,cl.attemptId,{testOnly:true,outcome:'CLEARED',code:'SYNTHETIC_CONFIRMED',mockAuthorityConfirmed:true,clearedXml:Buffer.from(xml.replace('<cbc:ProfileID>',stamp+ref+'<cbc:ProfileID>'))},actor);
}
try{
 const data=JSON.parse(readFileSync(new URL('../seed/empty-company.json',import.meta.url),'utf8'));
 data.fyStart=prev.slice(0,4)+'-01-01';data.company={...data.company,nameAr:'شركة اختبار',vatNo:'300000000000003',city:'الخبر',zatcaProfile:profile};
 data.customers=[{id:'C1',name:'Synthetic buyer',vatNo:'300000000000013',city:'الخبر',active:true,zatcaProfile:{...profile,vatRegistered:'yes'}}];
 data.directInvoiceDrafts=[{id:'draft1',no:'DR-REPORT',date:prev,customerId:'C1',lines:[{desc:'Rental service',qty:100,price:850,cat:'S',unit:'HOURLY',account:'4100'}],retPct:10,status:'draft',zatcaDraft:{transaction:'standard',supplyDate:prev}}];
 State.commit(folder,data,{rev:0},user,'isolated fixture',{strict:true});
 const store=new storage.FiscalStore(adapter());store.registerUnit({environment,egsId,serial:'Synthetic report serial'},actor);
 const initial=State.loadState(folder),source=preflight.prepare(initial.data,'direct','draft1',initial.meta.rev).snapshot;
 const issue=localIssuer(store,schemas),original=await issue({environment,egsId,businessId:'draft1',snapshot:{...source,businessNumber:'TEST-REPORT-INV'}},actor);
 clear(store,original.id,source.seller);posting.prepare(store,environment,original.id,State.loadState(folder),actor,auth);posting.applyNode(store,environment,original.id,actor,auth,folder,user);
 const os=JSON.parse(store.db.one('SELECT snapshot_json FROM zatca_documents WHERE id=?',original.id).snapshot_json);
 async function note(kind,q,price,id,post=true){
  const snapshot={...os,documentType:kind,businessNumber:id,originalNumber:os.businessNumber,correctionReason:'Synthetic financial correction',paymentMeans:'30',financial:{...os.financial,lines:[{...os.financial.lines[0],quantity:String(q),unitPrice:String(price)}]},storedTotals:{net:(q*price).toFixed(2),vat:(q*price*.15).toFixed(2),total:(q*price*1.15).toFixed(2)}};
  const current=State.loadState(folder),created=await issue({environment,egsId,businessId:id,originalId:original.id,snapshot,linkedReservation:{note:true,data:current.data,revision:current.meta.rev,accountingDate:date,allocations:[{originalLineIndex:0,basis:kind==='381'?'quantity':'price'}],isolatedTest:true}},actor);
  if(post){clear(store,created.id,os.seller);posting.prepare(store,environment,created.id,State.loadState(folder),actor,auth);posting.applyNode(store,environment,created.id,actor,auth,folder,user);}
  return created;
 }
 const cn=await note('381',60,850,'TEST-CREDIT-REPORT'),dn=await note('383',1,1000,'TEST-DEBIT-REPORT');
 const pending=await note('381',1,850,'TEST-PENDING-REPORT',false);
 const state=State.loadState(folder),inv=state.data.invoices[0];
 assert.equal(state.data.fiscalNoteAdjustments.length,2);assert.equal(state.data.journal.length,3);
 assert.equal(Report.delta(state.data,inv).total,-57500);assert.equal(Report.delta(state.data,inv,prev).total,0);
 const rights=(p)=>({role:'custom',permissions:p});
 assert.equal(Access.project(state.data,rights({sales:'read'})).fiscalNoteAdjustments.length,2);
 assert.equal(Access.project(state.data,rights({accounting:'read'})).fiscalNoteAdjustments.length,2);
 assert.equal(Access.project(state.data,rights({hr:'read'})).fiscalNoteAdjustments,undefined);
 assert.equal(Access.project(state.data,rights({sales:'read'})).fiscalPostingReceipts,undefined);
 assert.equal(Access.keyCan(rights({sales:'write'}),'fiscalNoteAdjustments','write'),false);
 assert.equal(Access.keyCan({role:'admin'},'fiscalNoteAdjustments','write'),false);
 const badTax=structuredClone(state.data);badTax.fiscalNoteAdjustments[0].taxBreakdown[0].vat='1.00';
 assert.deepEqual(Report.taxRows(badTax,date,date).invalid,[badTax.fiscalNoteAdjustments[0].id]);
 ({server}=require('../server/server'));
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const context=await browser.newContext({baseURL:base,viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const setup=await page.request.post('/api/setup',{data:{username:'admin',name:'Synthetic admin',password:'Local-test-123456'},headers:{'X-ERP':'1'}});assert.equal(setup.status(),200);
 await page.goto('/');try{await page.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined'&&S.fiscalNoteAdjustments?.length===2,{},{timeout:10000});}catch(e){console.error('UI startup diagnostics',errors,await page.evaluate(()=>({title:document.title,body:document.body.innerText.slice(0,800),cloud:!!window.ERPCloud,notes:typeof S==='undefined'?'undefined':S.fiscalNoteAdjustments?.length,lastLocal:!!window.ERPCloud?.state?.lastLocal})));throw e;}
 const results=await page.evaluate(({prev,date})=>{
  const i=S.invoices[0],c=invCalc(i),before=documentOutstandingAt('cust',i,prev),after=documentOutstandingAt('cust',i,date);
  const ledger=foPartyLedgerBalance('cust','C1',date),sub=foPartySubledgerBalance('cust','C1',date);
  const all=soaLandscapeData('cust','C1','all',prev,date),open=soaLandscapeData('cust','C1','outstanding','',date);
  const a=SumouSoaLandscape.calculate(all),o=SumouSoaLandscape.calculate(open),v=taxDocumentTotals(prev,date),vday=taxDocumentTotals(date,date);
  const form=ERPReturnForm.model(prev,date);
  Object.assign(PF,{direct:true,from:prev,to:date,biz:'both',cust:'',person:'',proj:''});const profit=pfCompute().rows.reduce((n,r)=>n+r.i,0);
  Object.assign(PF,{from:date,to:date});const profitToday=pfCompute().rows.reduce((n,r)=>n+r.i,0);
  return {c,before,after,ledger,sub,all:a.balance/100,open:o.balance/100,openRows:open.openInvoices,types:all.transactions.map(t=>t.type),n:all.transactions.length,vat:v.sales.S,day:vday.sales.S,form:form.rows[1],unclassified:v.unclassified,profit,profitToday};
 },{prev,date});
 assert.deepEqual(results.c,{outTrade:36225,outRet:4025,out:40250,status:'open'});
 assert.equal(results.before,97750);for(const v of [results.after,results.ledger,results.sub,results.all,results.open])assert.equal(v,40250);
 assert.equal(results.openRows[0].amount,40250);assert.equal(results.openRows[0].paid,0);
 assert.deepEqual(results.types,['invoice','credit','debit']);assert.equal(results.n,3);
 assert.deepEqual(results.vat,{taxable:35000,vat:5250});assert.deepEqual(results.day,{taxable:-50000,vat:-7500});assert.deepEqual(results.form,[35000,0,5250]);assert.equal(results.unclassified,0);assert.equal(results.profit,35000);assert.equal(results.profitToday,-50000);
 // Actual screen and report selections. The original fiscal document has no
 // delivery/print action and cannot be rendered through the legacy path.
 await page.evaluate(id=>{go('inv','accounting');avOpen('inv',id);},inv.id);
 assert.match(await page.locator('#app').innerText(),/TEST-REPORT-INV|40,250\.00/);
 assert.match(await page.locator('#app').innerText(),/delivery disabled|Customer delivery is disabled/i);
 const blocks=await page.evaluate(id=>{
  const i=S.invoices.find(x=>x.id===id),blocked=[];
  for(const f of [()=>taxInvHtml(i),()=>emailDocInfo('inv',id),()=>createCreditNote(id,'test bypass')])try{f();}catch(e){blocked.push(e.message);}
  return blocked;
 },inv.id);
 assert.equal(blocks.length,3);
 // Neither pending nor posted synthetic notes expose customer fiscal artifacts.
 for(const x of [cn,dn,pending]){const r=await page.request.get('/api/zatca/documents/sandbox/'+x.id+'/CLEARED_XML');assert.equal(r.status(),409);}
 const attempt=await page.request.post('/api/activity',{data:{section:'invoices',docId:inv.id,attempt:'TEST-SYNTHETIC-PRINT',act:'print_requested'},headers:{'X-ERP':'1'}});assert.equal(attempt.status(),409);
 assert.deepEqual(errors,[]);
 console.log('PASS actual persisted original and 381/383 through Node SQLite, authenticated Chromium UI AR/retention/as-of/customer ledger/subledger/all/open statements/VAT and dated profit reports, read-only role scoping, pending ignored, delivery blocked.');
}finally{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));db?.close();rmSync(folder,{recursive:true,force:true});}
