import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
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
import Receipt from '../server/zatca-posting-receipt.js';
import Payments from '../server/zatca-payment-control.js';
import Recovery from '../server/zatca-recovery-checkpoint.js';
import {exportBackup,restoreBackup,sqliteAdapter} from '../server/zatca-local-recovery-backup.mjs';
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
 // Record real receipts through the normal authenticated UI functions and
 // wait for each revision to save before proceeding.
 const persist=async action=>{
  const old=State.loadState(folder).meta.rev;await page.evaluate(action);
  await page.waitForFunction(rev=>ERPCloud.state.rev>rev&&!ERPCloud.state.pending&&!ERPCloud.state.sending,old,{timeout:15000});
  const saved=State.loadState(folder);assert.ok(saved.meta.rev>old);assert.equal(await page.evaluate(()=>ERPCloud.state.conflict?.error||null),null);return saved;
 };
 const core=Receipt.invoiceFingerprint(inv,Receipt.REFUND_SCOPE);
 await persist(()=>{receivePayment(S.invoices[0].id,{amount:10000,date:today(),account:'1100',kind:'trade'});save();});
 await persist(()=>{const i=S.invoices[0];recordPartnerPayment('in',{partnerId:i.customerId,date:today(),amount:26225,journal:bankJournals().find(j=>j.account==='1100').code,['al_'+i.id]:12225,memo:'Synthetic receipt with surplus'});save();});
 await persist(()=>{const i=S.invoices[0];applyPartnerAdvance('in',i.customerId,i.id,14000,today());save();});
 const paid=await persist(()=>{receivePayment(S.invoices[0].id,{amount:4025,date:today(),account:'1100',kind:'ret'});save();});
 const valid=Payments.validate(paid.data,paid.data.invoices[0]);assert.equal(valid.trade,3622500n);assert.equal(valid.retention,402500n);
 assert.equal(paid.data.invoices[0].payments.length,4);assert.equal(Receipt.invoiceFingerprint(paid.data.invoices[0],Receipt.REFUND_SCOPE),core);
 assert.equal(await page.evaluate(()=>invCalc(S.invoices[0]).out),0);
 assert.equal(await page.evaluate(()=>foPartyLedgerBalance('cust','C1',today())),0);
 const forged=structuredClone(paid.data.invoices);forged[0].paidTrade+=1;
 const missing=structuredClone(paid.data.invoices);delete missing[0].paidTrade;assert.throws(()=>Payments.validate({...paid.data,invoices:missing},missing[0]),/counters/);
 const deny=await page.request.patch('/api/data',{data:{baseRev:paid.meta.rev,changes:{invoices:forged},remove:[]},headers:{'X-ERP':'1'}});assert.equal(deny.status(),422);
 const forgedJ=structuredClone(paid.data.journal);const rj=forgedJ.find(j=>j.id===paid.data.invoices[0].payments[0].jeId);rj.lines.find(l=>l.account==='1200').account='1300';
 const denyJ=await page.request.patch('/api/data',{data:{baseRev:paid.meta.rev,changes:{journal:forgedJ},remove:[]},headers:{'X-ERP':'1'}});assert.equal(denyJ.status(),422);
 // Close API to release its cached company snapshot. Then the private
 // isolated worker issues a credit against the actual fully paid invoice.
 await browser.close();browser=null;await new Promise(r=>server.close(r));server=null;
 const flow=new lifecycle.LocalFiscalLifecycle(store,{canonicalHash:invoiceHash,isolatedTest:true});flow.queue(environment,pending.id,actor);const pc=flow.claim(environment,pending.id,actor);flow.finish(environment,pending.id,pc.attemptId,{testOnly:true,outcome:'REJECTED',code:'SYNTHETIC_REJECTED',explicitRejection:true,httpStatus:400},actor);
 const paidCredit=await note('381',10,850,'TEST-PAID-CREDIT',true);
 const creditState=State.loadState(folder),ci=creditState.data.invoices[0],credit=creditState.data.fiscalNoteAdjustments.at(-1);
 assert.equal(credit.total,9775);assert.equal(credit.ret,977.5);assert.equal(Receipt.invoiceFingerprint(ci,Receipt.REFUND_SCOPE),core);
 const final=creditState.data.journal.flatMap(j=>j.lines),bal=code=>final.filter(l=>l.account===code).reduce((n,l)=>n+l.debit-l.credit,0);
 assert.equal(bal('1200'),-8797.5);assert.equal(bal('1210'),-977.5);assert.equal(bal('2290'),0);
 assert.equal(Payments.validate(creditState.data,ci).trade,3622500n);
 // A fabricated but internally balanced new receipt must still fail the
 // outstanding-control guard; it is not a legitimate advance.
 const over=structuredClone(creditState.data),oi=over.invoices[0],jid='FAKE-OVER-1',bank=over.journals.find(j=>j.account==='1100');
 oi.paidTrade+=1;oi.payments.push({jeId:jid,paymentNo:jid,date,amount:1,applied:1,advance:0,account:'1100',kind:'trade'});
 over.payments.push({id:jid,no:jid,jeId:jid,date,kind:'in',partnerId:oi.customerId,amount:1,advance:0,account:'1100',journal:bank.code,allocations:[{docId:oi.id,docNo:oi.no,amount:1,allocationKind:'trade'}]});
 over.journal.push({id:jid,date,source:'RCPT',journal:bank.code,lines:[{account:'1100',debit:1,credit:0},{account:'1200',debit:0,credit:1,partner:oi.customerId}]});
 assert.throws(()=>State.commit(folder,over,creditState.meta,user,'overpayment forge'),/exceeds the verified outstanding/);
 const orphan=structuredClone(creditState.data);orphan.invoices[0].payments.shift();orphan.invoices[0].paidTrade-=10000;
 assert.throws(()=>State.commit(folder,orphan,creditState.meta,user,'orphan forge'),/orphaned|cannot be changed/);
 const oldMarker=structuredClone(state.data.fiscalPostingReceipts.find(r=>r.documentId===original.id));delete oldMarker.invoiceHashScope;oldMarker.invoiceHash=Receipt.hash(inv);
 assert.equal(Receipt.confirmLinked(state.data,oldMarker),true);assert.throws(()=>Receipt.confirmLinked(paid.data,oldMarker),/altered/);
 assert.equal(State.loadState(folder).meta.rev,creditState.meta.rev);
 // Reopen a fresh Node API instance so its authoritative cache reflects the
 // posted credit. Refund through the usual UI action, split by the exact
 // negative trade/retention controls, not by guessed original gross.
 delete require.cache[require.resolve('../server/server')];({server}=require('../server/server'));
 await new Promise(done=>server.listen(0,'127.0.0.1',done));const base2='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const ctx2=await browser.newContext({baseURL:base2,viewport:{width:1440,height:1000}}),p2=await ctx2.newPage();
 p2.on('pageerror',e=>errors.push(e.message));
 const log=await p2.request.post('/api/login',{data:{username:'admin',password:'Local-test-123456'},headers:{'X-ERP':'1'}});assert.equal(log.status(),200);
 await p2.goto('/');await p2.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&S.fiscalNoteAdjustments?.length===3);
 assert.equal(await p2.evaluate(()=>creditRefundable(S.invoices[0])),9775);
 const beforeRefund=await p2.evaluate(()=>{const c=SumouSoaLandscape.calculate(soaLandscapeData('cust','C1','outstanding','',today()));return {balance:c.balance/100,unapplied:c.free/100,credit:c.adjust/100};});assert.deepEqual(beforeRefund,{balance:-9775,unapplied:0,credit:-9775});
 const refund=async n=>{const rev=State.loadState(folder).meta.rev;await p2.evaluate(amount=>{refundCredit(S.invoices[0].id,{amount,date:today(),account:'1100'});save();},n);
  try{await p2.waitForFunction(rev=>ERPCloud.state.rev>rev&&!ERPCloud.state.pending&&!ERPCloud.state.sending,rev,{timeout:10000});}catch(e){console.error('refund save failure',await p2.evaluate(()=>({rev:ERPCloud.state.rev,conflict:ERPCloud.state.conflict?.error,pending:!!ERPCloud.state.pending,sending:!!ERPCloud.state.sending,toast:document.getElementById('toast')?.textContent})));throw e;}assert.equal(await p2.evaluate(()=>ERPCloud.state.conflict?.error||null),null);return State.loadState(folder);};
 const rf1=await refund(5000);assert.equal(rf1.data.invoices[0].fiscalRefundedTrade,5000);assert.equal(rf1.data.invoices[0].fiscalRefundedRet,0);
 assert.equal(await p2.evaluate(()=>creditRefundable(S.invoices[0])),4775);
 const rf2=await refund(4775),ri=rf2.data.invoices[0];
 assert.equal(ri.fiscalRefundedTrade,8797.5);assert.equal(ri.fiscalRefundedRet,977.5);assert.equal(ri.fiscalRefunds.length,2);
 assert.equal(Receipt.invoiceFingerprint(ri,Receipt.REFUND_SCOPE),core);
 const v1=structuredClone(paid.data.fiscalPostingReceipts.find(r=>r.documentId===original.id));v1.invoiceHashScope=Receipt.CORE_SCOPE;v1.invoiceHash=Receipt.invoiceFingerprint(paid.data.invoices[0],Receipt.CORE_SCOPE);assert.equal(Receipt.confirmLinked(paid.data,v1),true);assert.throws(()=>Receipt.confirmLinked(rf2.data,v1),/altered/);
 const rv=Payments.validate(rf2.data,ri);assert.equal(rv.refund.trade,879750n);assert.equal(rv.refund.retention,97750n);
 const end=await p2.evaluate(()=>{const i=S.invoices[0],a=invCalc(i),ledger=foPartyLedgerBalance('cust','C1',today()),sub=foPartySubledgerBalance('cust','C1',today()),all=SumouSoaLandscape.calculate(soaLandscapeData('cust','C1','all',S.fyStart,today())),open=SumouSoaLandscape.calculate(soaLandscapeData('cust','C1','outstanding','',today()));return {a,ledger,sub,all:all.balance/100,open:open.balance/100,refund:creditRefundable(i)};});
 assert.deepEqual(end,{a:{outTrade:0,outRet:0,out:0,status:'paid'},ledger:0,sub:0,all:0,open:0,refund:0});
 const overRefund=structuredClone(rf2.data),oi2=overRefund.invoices[0],fakeRef='FORGED-REF-1',bj=overRefund.journals.find(j=>j.account==='1100');
 oi2.fiscalRefundedTrade+=1;oi2.fiscalRefunds.push({date,amount:1,trade:1,retention:0,account:'1100',journal:bj.code,jeId:fakeRef});overRefund.journal.push({id:fakeRef,date,source:'REF',journal:bj.code,lines:[{account:'1200',partner:oi2.customerId,debit:1,credit:0},{account:'1100',debit:0,credit:1}]});
 assert.throws(()=>State.commit(folder,overRefund,rf2.meta,user,'overrefund forge'),/refund exceeds/);
 const changedRefund=structuredClone(rf2.data);changedRefund.invoices[0].fiscalRefunds[0].date=prev;assert.throws(()=>State.commit(folder,changedRefund,rf2.meta,user,'refund date forge'),/refund.*journal|refund.*changed/);
 assert.deepEqual(errors,[]);
 await browser.close();browser=null;await new Promise(r=>server.close(r));server=null;
 const recoveryOptions={isolatedTest:true,canonicalHash:invoiceHash},backupKey=randomBytes(32),oldFile=join(folder,'old.enc'),latestFile=join(folder,'latest.enc');
 const oldAnchor=(await exportBackup({store,db,erpDirectory:folder,output:oldFile,key:backupKey,options:recoveryOptions})).anchor;
 const candidate=await note('381',1,850,'TEST-AFTER-REFUND',false);
 const candidatePlan=JSON.parse(store.db.one('SELECT plan_json FROM zatca_note_reservations WHERE document_id=?',candidate.id).plan_json);
 assert.equal(candidatePlan.customerCreditExposure,'977.50');assert.equal(State.loadState(folder).meta.rev,rf2.meta.rev);
 const lost=new lifecycle.LocalFiscalLifecycle(store,{canonicalHash:invoiceHash,isolatedTest:true});lost.queue(environment,candidate.id,actor);const lostClaim=lost.claim(environment,candidate.id,actor);lost.finish(environment,candidate.id,lostClaim.attemptId,{testOnly:true,outcome:'UNKNOWN',code:'SYNTHETIC_TIMEOUT'},actor);
 const profileState=State.loadState(folder),profileInput={environment:'simulation',commonName:'RESTORE-LOCAL-EGS',manufacturer:'Synthetic',model:'ERP-TEST',serial:'RESTORE-001',organizationalUnit:'Synthetic branch',location:'Synthetic address',industry:'Equipment',baseRev:profileState.meta.rev};
 const profileResult=store.saveLocalProfile(profileState.data,profileInput,profileState.meta.rev,actor);assert.equal(profileResult.status,'LOCAL_PROFILE_SAVED_NOT_ONBOARDED');assert.equal(profileResult.officialOnboardingVerified,false);
 assert.equal(store.sequence('simulation','RESTORE-LOCAL-EGS').icv,0);
 const fallbackDoc=await issue({environment,egsId,businessId:'TEST-FALLBACK-BACKUP',snapshot:{...source,businessNumber:'TEST-FALLBACK-BACKUP'}},actor);
 lost.queue(environment,fallbackDoc.id,actor);const fc=lost.claim(environment,fallbackDoc.id,actor);
 lost.finish(environment,fallbackDoc.id,fc.attemptId,{testOnly:true,outcome:'OFFICIAL_FALLBACK',code:'SYNTHETIC_303',httpStatus:303,explicitClearanceDisabled:true},actor);
 const fr=lost.claimFallback(environment,fallbackDoc.id,actor);assert.deepEqual(fr.xml,fc.xml);
 lost.finishFallback(environment,fallbackDoc.id,fr.attemptId,{testOnly:true,outcome:'REPORTED',code:'SYNTHETIC_REPORT',httpStatus:200,response:{reportingStatus:'REPORTED',validationResults:{status:'PASS',infoMessages:[],warningMessages:[],errorMessages:[]}}},actor);
 assert.equal(State.loadState(folder).meta.rev,profileState.meta.rev);
 const latest=await exportBackup({store,db,erpDirectory:folder,output:latestFile,key:backupKey,options:recoveryOptions});
 assert.notEqual(latest.anchor,oldAnchor);
 const current=Recovery.checkpoint(store,State.loadState(folder),recoveryOptions);assert.equal(current.anchor,latest.anchor);assert.equal(current.requiresReconciliation,1);
 const noDest=join(folder,'stale-denied');assert.throws(()=>restoreBackup({file:oldFile,destination:noDest,trustedAnchor:latest.anchor,key:backupKey,options:recoveryOptions}),/latest anchor/);assert.equal(existsSync(noDest),false);
 assert.throws(()=>restoreBackup({file:latestFile,destination:join(folder,'wrong-key'),trustedAnchor:latest.anchor,key:randomBytes(32),options:recoveryOptions}),/authentication failed/);
 const bad=JSON.parse(readFileSync(latestFile,'utf8'));bad.ciphertext=(bad.ciphertext[0]==='A'?'B':'A')+bad.ciphertext.slice(1);const badFile=join(folder,'bad.enc');writeFileSync(badFile,JSON.stringify(bad));
 assert.throws(()=>restoreBackup({file:badFile,destination:join(folder,'bad-backup'),trustedAnchor:latest.anchor,key:backupKey,options:recoveryOptions}),/authentication failed/);
 assert.throws(()=>restoreBackup({file:latestFile,destination:folder,trustedAnchor:latest.anchor,key:backupKey,options:recoveryOptions}),/EEXIST/);
 const dest=join(folder,'isolated-restored'),restored=restoreBackup({file:latestFile,destination:dest,trustedAnchor:latest.anchor,key:backupKey,options:recoveryOptions});
 assert.equal(restored.anchor,current.anchor);assert.equal(restored.requiresReconciliation,1);
 const copydb=new DatabaseSync(join(dest,'zatca-fiscal.sqlite')),copy=new storage.FiscalStore(sqliteAdapter(copydb));
 assert.deepEqual(copy.sequence(environment,egsId),store.sequence(environment,egsId));
 assert.deepEqual(copy.sequence('simulation','RESTORE-LOCAL-EGS'),store.sequence('simulation','RESTORE-LOCAL-EGS'));
 assert.deepEqual(copy.db.one('SELECT * FROM zatca_onboarding_profiles WHERE egs_id=?','RESTORE-LOCAL-EGS'),store.db.one('SELECT * FROM zatca_onboarding_profiles WHERE egs_id=?','RESTORE-LOCAL-EGS'));
 assert.equal(restored.tableDigests.zatca_onboarding_profiles.count,1);
 assert.throws(()=>copy.db.exec("UPDATE zatca_onboarding_profiles SET profile_json='{}'"),/Immutable local EGS profile/);
 copydb.exec('DROP TRIGGER zatca_onboarding_profiles_no_update');const savedProfile=copy.db.one('SELECT profile_json FROM zatca_onboarding_profiles WHERE egs_id=?','RESTORE-LOCAL-EGS');
 copydb.prepare("UPDATE zatca_onboarding_profiles SET profile_json='{}' WHERE egs_id=?").run('RESTORE-LOCAL-EGS');
 assert.throws(()=>Recovery.checkpoint(copy,State.loadState(dest),recoveryOptions),/local profile integrity/);
 copydb.prepare('UPDATE zatca_onboarding_profiles SET profile_json=? WHERE egs_id=?').run(savedProfile.profile_json,'RESTORE-LOCAL-EGS');
 console.log('PASS local simulation EGS profile recovered exactly with zero counter, immutable profile and tamper rejection, no credentials.');

 assert.equal(copy.db.one('SELECT status FROM zatca_document_state WHERE document_id=?',candidate.id).status,'CLEARANCE_UNKNOWN');
 assert.equal(copy.db.one('SELECT status FROM zatca_document_state WHERE document_id=?',fallbackDoc.id).status,'REPORTED_UNDER_OFFICIAL_FALLBACK');
 assert.deepEqual(copy.db.rows('SELECT * FROM zatca_submission_attempts WHERE document_id=? ORDER BY attempt_number',fallbackDoc.id),store.db.rows('SELECT * FROM zatca_submission_attempts WHERE document_id=? ORDER BY attempt_number',fallbackDoc.id));
 assert.equal(copy.db.one('SELECT COUNT(*) AS n FROM zatca_document_artifacts WHERE document_id=?',fallbackDoc.id).n,0);

 assert.equal(copy.db.one('SELECT COUNT(*) AS n FROM zatca_submission_attempts WHERE document_id=?',candidate.id).n,1);
 assert.equal(Receipt.hash(State.loadState(dest).data),Receipt.hash(State.loadState(folder).data));
 // Tamper only the independent replica, never the original store.
 copydb.exec('DROP TRIGGER zatca_documents_no_update');copydb.prepare('UPDATE zatca_documents SET submitted_xml=? WHERE id=?').run(Buffer.from('<bad/>'),original.id);
 assert.throws(()=>Recovery.checkpoint(copy,State.loadState(dest),recoveryOptions),/Submitted XML/);copydb.close();
 assert.equal(Recovery.checkpoint(store,State.loadState(folder),recoveryOptions).anchor,latest.anchor);
 console.log('PASS real encrypted SQLite + ERP revision backup and isolated restore, latest independent checkpoint required, same ICV/hash/bytes/accounting, unknown preserved, stale backup, wrong key, tamper and overwrite denied.');

 console.log('PASS actual authenticated refund of paid-original fiscal credit: two cash refunds 5,000 and 4,775 split trade 8,797.50/retention 977.50, exact ledger and statements zero, original core unchanged, over-refund and changed refund denied.');


 assert.equal(store.db.one('SELECT accounting_state FROM zatca_document_state WHERE document_id=?',paidCredit.id).accounting_state,'POSTED');
 console.log('PASS actual authorized direct trade and retention receipts, multi/advance receipt and advance application persisted via API, immutable fiscal core, counterfeit counter/journal denied, fully paid original partial credit creates exact separate 9,775 exposure.');
 console.log('PASS actual persisted original and 381/383 through Node SQLite, authenticated Chromium UI AR/retention/as-of/customer ledger/subledger/all/open statements/VAT and dated profit reports, read-only role scoping, pending ignored, delivery blocked.');
}finally{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));db?.close();rmSync(folder,{recursive:true,force:true});}
