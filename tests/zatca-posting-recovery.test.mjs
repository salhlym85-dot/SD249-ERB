import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,mkdirSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Buffer} from 'node:buffer';
import storage from '../server/zatca-store.js';
import lifecycle from '../server/zatca-local-lifecycle.js';
import posting from '../server/zatca-local-posting.js';
import preflight from '../server/zatca-erp-preflight.js';
import State from '../server/state.js';
import Receipt from '../server/zatca-posting-receipt.js';
import Recovery from '../server/zatca-recovery-checkpoint.js';
import {localIssuer} from '../server/zatca-local-issue.mjs';
import {invoiceHash} from '../server/zatca-hash-node.mjs';
import {ErpStore} from '../worker/engine.mjs';
import {sqliteStorage} from './free-sqlite-adapter.mjs';

process.env.NODE_ENV='test';
const folder=mkdtempSync(join(tmpdir(),'sumou-fiscal-posting-isolated-'));
const date='2026-12-28',environment='sandbox',egsId='LOCAL-EGS',actor='synthetic-test-admin',user={role:'admin',name:'Synthetic administrator',username:actor},auth={isolatedTest:true};
const schemas=process.env.ZATCA_UBL_XSD_DIR||resolve('generated/zatca-runtime/schemas');
const p={street:'Synthetic street',building:'1234',district:'District',postal:'34425',country:'SA',idScheme:'CRN',idNumber:'1234567890'};
function fixture(){
 const data=JSON.parse(readFileSync(new URL('../seed/empty-company.json',import.meta.url),'utf8'));
 data.company={...data.company,nameAr:'شركة اختبار',vatNo:'300000000000003',city:'الخبر',zatcaProfile:p};
 data.customers=[{id:'C1',name:'Synthetic buyer',vatNo:'300000000000013',city:'الخبر',active:true,zatcaProfile:{...p,vatRegistered:'yes'}}];
 data.directInvoiceDrafts=[{id:'draft1',no:'DR-001',date,customerId:'C1',lines:[{desc:'Rental service',qty:100,price:850,cat:'S',unit:'HOURLY',account:'4100'}],retPct:10,status:'draft',zatcaDraft:{transaction:'standard',supplyDate:date}}];
 return data;
}
function adapter(filename){
 const db=new DatabaseSync(filename);db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
 const params=p=>p.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);
 return {db,exec:(q,...p)=>db.prepare(q).run(...params(p)),rows:(q,...p)=>db.prepare(q).all(...params(p)),one:(q,...p)=>db.prepare(q).get(...params(p))||null,tx(fn){db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}}};
}
async function localClear(store,erp,kind='direct',reservation=false){
 store.registerUnit({environment,egsId,serial:'Synthetic serial'},actor);
 const source=preflight.prepare(erp.data,kind,'draft1',erp.meta.rev).snapshot;assert.ok(source);
 const issue=localIssuer(store,schemas),created=await issue({environment,egsId,businessId:'draft1',snapshot:{...source,businessNumber:'TEST-POST-001'},...(reservation?{linkedReservation:{data:erp.data,revision:erp.meta.rev,kind,isolatedTest:true}}:{})},actor);
 markClear(store,created.id,source);return created.id;
}
function markClear(store,id,source){
 const created={id};
 const flow=new lifecycle.LocalFiscalLifecycle(store,{canonicalHash:invoiceHash,isolatedTest:true});
 flow.queue(environment,created.id,actor);const claim=flow.claim(environment,created.id,actor);
 const d=store.db.one('SELECT * FROM zatca_documents WHERE id=?',created.id),xml=Buffer.from(d.submitted_xml).toString('utf8');
 const time=new Date(d.issue_date+'T'+d.issue_time+'+03:00').toISOString().replace('.000Z','Z');
 const values=[source.seller.name,source.seller.vatNo,time,JSON.parse(d.snapshot_json).calculation.total,JSON.parse(d.snapshot_json).calculation.vat,Buffer.from(d.invoice_hash,'base64'),Buffer.from('dummy signature'),Buffer.from('dummy public key')];
 const qr=Buffer.concat(values.map((x,i)=>{const b=Buffer.isBuffer(x)?x:Buffer.from(x);return Buffer.concat([Buffer.from([i+1,b.length]),b]);})).toString('base64');
 const stamp='<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignatureValue>c3ludGhldGlj</ds:SignatureValue></ds:Signature></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>';
 const ref='<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">'+qr+'</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>';
 flow.finish(environment,created.id,claim.attemptId,{testOnly:true,outcome:'CLEARED',code:'SYNTHETIC_CONFIRMED',mockAuthorityConfirmed:true,clearedXml:Buffer.from(xml.replace('<cbc:ProfileID>',stamp+ref+'<cbc:ProfileID>'))},actor);
 return created.id;
}
function assertPosted(store,erp,id){
 assert.equal(erp.data.invoices.length,1);assert.equal(erp.data.journal.length,1);assert.equal(erp.data.directInvoiceDrafts.length,0);
 assert.equal(erp.data.invoices[0].no,'TEST-POST-001');assert.equal(erp.data.invoices[0].total,97750);
 assert.equal(erp.data.journal[0].lines.reduce((s,l)=>s+l.debit,0),97750);
 assert.equal(erp.data.journal[0].lines.reduce((s,l)=>s+l.credit,0),97750);
 assert.equal(Receipt.rows(erp.data).length,1);
 assert.equal(Receipt.rows(erp.data)[0].documentId,id);
 assert.equal(store.db.one('SELECT accounting_state FROM zatca_document_state WHERE document_id=?',id).accounting_state,'POSTED');
 assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_posting_receipts WHERE document_id=?',id).n,1);
 assert.throws(()=>store.customerArtifact(environment,id,'CLEARED_XML'),/delivery disabled/);
}
let sql,workerStorage;
try{
 const dir=join(folder,'node-erp');mkdirSync(dir);
 State.commit(dir,fixture(),{rev:0},user,'isolated synthetic setup',{strict:true});
 const dbPath=join(folder,'fiscal.sqlite');sql=adapter(dbPath);let store=new storage.FiscalStore(sql),id=await localClear(store,State.loadState(dir));
 assert.throws(()=>posting.prepare(store,environment,id,State.loadState(dir),actor,{}),/isolated/);
 assert.throws(()=>posting.prepare(store,'production',id,State.loadState(dir),actor,auth),/Production/);
 posting.prepare(store,environment,id,State.loadState(dir),actor,auth);
 assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_posting_intents').n,1);
 assert.throws(()=>posting.applyNode(store,environment,id,actor,{...auth,failAfterNodeCommit:true},dir,user),/Injected crash/);
 const afterPointer=State.loadState(dir);assert.equal(afterPointer.meta.rev,2);assert.equal(afterPointer.data.invoices.length,1);assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_posting_receipts').n,0);
 assert.throws(()=>Recovery.checkpoint(store,afterPointer,{isolatedTest:true,canonicalHash:invoiceHash}),/Accounting recovery required/);
 sql.db.close();sql=adapter(dbPath);store=new storage.FiscalStore(sql);
 const recovered=await Promise.all(Array.from({length:100},async()=>{await new Promise(r=>setImmediate(r));return posting.applyNode(store,environment,id,actor,auth,dir,user);}));
 assert.ok(recovered.every(x=>x.status==='LOCAL_TEST_ALREADY_POSTED'));
 assertPosted(store,State.loadState(dir),id);
 assert.equal(State.loadState(dir).meta.rev,2);
 const forged=structuredClone(afterPointer.data);forged.fiscalPostingReceipts=[];
 assert.throws(()=>State.commit(dir,forged,afterPointer.meta,user,'forged restore',{strict:true}),/cannot be deleted/);
 const changed=structuredClone(afterPointer.data);changed.journal[0].lines[0].account='1100';
 assert.throws(()=>State.commit(dir,changed,afterPointer.meta,user,'forged adjustment'),/altered/);
 assert.equal(State.loadState(dir).meta.rev,2);
 // Simulate a filesystem-level wrong backup (not ordinary authorized restore)
 // missing the server marker despite a completed SQLite receipt. Do not repost.
 State.atomicWrite(join(dir,'erp-state.json'),JSON.stringify({meta:{...afterPointer.meta,rev:1},data:fixture()}));
 assert.throws(()=>posting.applyNode(store,environment,id,actor,auth,dir,user),/receipt without ERP marker/);
 assert.equal(State.loadState(dir).data.invoices.length,0);
 State.atomicWrite(join(dir,'erp-state.json'),JSON.stringify(afterPointer));
 assertPosted(store,State.loadState(dir),id);
 // Node has two persistent stores. Correct a small amount and simulate
 // process death after the atomic ERP pointer before the fiscal receipt.
 const originalNode=JSON.parse(store.db.one('SELECT snapshot_json FROM zatca_documents WHERE id=?',id).snapshot_json);
 const nodeNote={...originalNode,documentType:'381',businessNumber:'NODE-CREDIT-1',originalNumber:originalNode.businessNumber,correctionReason:'Synthetic one hour credit',paymentMeans:'30',financial:{...originalNode.financial,lines:[{...originalNode.financial.lines[0],quantity:'1',unitPrice:'850'}]},storedTotals:{net:'850.00',vat:'127.50',total:'977.50'}};
 const nodeCurrent=State.loadState(dir),nodeCreated=await localIssuer(store,schemas)({environment,egsId,businessId:'node-credit-1',originalId:id,snapshot:nodeNote,linkedReservation:{note:true,data:nodeCurrent.data,revision:nodeCurrent.meta.rev,accountingDate:date,allocations:[{originalLineIndex:0,basis:'quantity'}],isolatedTest:true}},actor);
 markClear(store,nodeCreated.id,originalNode);posting.prepare(store,environment,nodeCreated.id,nodeCurrent,actor,auth);
 assert.throws(()=>posting.applyNode(store,environment,nodeCreated.id,actor,{...auth,failAfterNodeCommit:true},dir,user),/Injected crash/);
 assert.equal(Receipt.noteRows(State.loadState(dir).data).length,1);assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_posting_receipts WHERE document_id=?',nodeCreated.id).n,0);
 sql.db.close();sql=adapter(dbPath);store=new storage.FiscalStore(sql);
 assert.equal(posting.applyNode(store,environment,nodeCreated.id,actor,auth,dir,user).status,'LOCAL_TEST_ALREADY_POSTED');
 const noteState=State.loadState(dir);assert.equal(noteState.data.journal.length,2);assert.equal(Receipt.noteRows(noteState.data).length,1);assert.equal(Receipt.hash(noteState.data.invoices[0]),Receipt.hash(afterPointer.data.invoices[0]));
 assert.equal(store.db.one('SELECT accounting_state FROM zatca_document_state WHERE document_id=?',nodeCreated.id).accounting_state,'POSTED');
 console.log('PASS Node correction accounting recovery after actual ERP pointer and restart, no duplicate entry or original mutation.');
 workerStorage=sqliteStorage(join(folder,'worker.sqlite'));let worker=new ErpStore(workerStorage);
 worker.commit(fixture(),worker.current(),user,'isolated synthetic setup',{strict:true});
 const wid=await localClear(worker.zatca,worker.current());
 posting.prepare(worker.zatca,environment,wid,worker.current(),actor,auth);
 assert.throws(()=>posting.applyWorker(worker.zatca,environment,wid,actor,{...auth,failInsideWorkerCommit:true},worker,user),/Injected crash/);
 assert.equal(worker.current().meta.rev,1);assert.equal(worker.current().data.invoices.length,0);assert.equal(worker.one('SELECT COUNT(*) AS n FROM zatca_posting_receipts').n,0);
 assert.equal(worker.one('SELECT accounting_state FROM zatca_document_state WHERE document_id=?',wid).accounting_state,'UNPOSTED');
 const parallel=await Promise.all(Array.from({length:100},async()=>{await new Promise(r=>setImmediate(r));return posting.applyWorker(worker.zatca,environment,wid,actor,auth,worker,user);}));
 assert.equal(parallel.filter(x=>x.status==='LOCAL_TEST_POSTED').length,1);
 assert.equal(parallel.filter(x=>x.status==='LOCAL_TEST_ALREADY_POSTED').length,99);
 assertPosted(worker.zatca,worker.current(),wid);
 assert.equal(worker.current().meta.rev,2);
 // Same original, two EGS units, independent note issuance. The
 // exact amount/line claims remain held while outcome is unknown.
 const od=worker.one('SELECT snapshot_json FROM zatca_documents WHERE id=?',wid);
 const os=JSON.parse(od.snapshot_json);let issueNote=localIssuer(worker.zatca,schemas);
 worker.zatca.registerUnit({environment,egsId:'LOCAL-SECOND',serial:'Synthetic second serial'},actor);
 const note=(i,kind='381',quantity=60,price=850)=>{const f={...os.financial,lines:[{...os.financial.lines[0],quantity:String(quantity),unitPrice:String(price)}]};
  const snapshot={...os,documentType:kind,businessNumber:'NOTE-TEST-'+i,originalNumber:os.businessNumber,correctionReason:'Synthetic partial correction',paymentMeans:'30',financial:f,storedTotals:{net:(quantity*price).toFixed(2),vat:(quantity*price*.15).toFixed(2),total:(quantity*price*1.15).toFixed(2)}};
  return {environment,egsId:i%2?egsId:'LOCAL-SECOND',businessId:'note-'+i,originalId:wid,snapshot,linkedReservation:{note:true,data:worker.current().data,revision:worker.current().meta.rev,accountingDate:date,allocations:[{originalLineIndex:0,basis:kind==='381'?'quantity':'price'}],isolatedTest:true}};
 };
 await assert.rejects(()=>{const invalid=note(1000);delete invalid.linkedReservation;return issueNote(invalid,actor);},/requires linked correction/);
 const noteResults=await Promise.allSettled(Array.from({length:100},async(_,i)=>{await new Promise(r=>setImmediate(r));return issueNote(note(i),actor);}));
 const won=noteResults.map((r,i)=>({r,i})).filter(x=>x.r.status==='fulfilled');
 assert.equal(won.length,1);
 assert.equal(noteResults.filter(r=>r.status==='rejected'&&/exceeds|remaining/.test(r.reason.message)).length,99);
 assert.equal(worker.zatca.sequence(environment,egsId).icv+worker.zatca.sequence(environment,'LOCAL-SECOND').icv,2);
 const nr=worker.one('SELECT plan_json FROM zatca_note_reservations WHERE document_id=?',won[0].r.value.id),np=JSON.parse(nr.plan_json);
 assert.equal(np.total,'58650.00');assert.equal(np.retention,'5865.00');assert.equal(np.postingEnabled,false);
 let flow=new lifecycle.LocalFiscalLifecycle(worker.zatca,{canonicalHash:invoiceHash,isolatedTest:true});
 flow.queue(environment,won[0].r.value.id,actor);const nc=flow.claim(environment,won[0].r.value.id,actor);
 flow.finish(environment,won[0].r.value.id,nc.attemptId,{testOnly:true,outcome:'UNKNOWN',code:'SYNTHETIC_TIMEOUT'},actor);
 await assert.rejects(()=>issueNote(note(1001),actor),/exceeds|remaining/);
 workerStorage.close();workerStorage=sqliteStorage(join(folder,'worker.sqlite'));worker=new ErpStore(workerStorage);issueNote=localIssuer(worker.zatca,schemas);flow=new lifecycle.LocalFiscalLifecycle(worker.zatca,{canonicalHash:invoiceHash,isolatedTest:true});
 await assert.rejects(()=>issueNote(note(1001),actor),/exceeds|remaining/);
 flow.reconcile(environment,won[0].r.value.id,{testOnly:true,outcome:'REJECTED',code:'SYNTHETIC_REJECTED',explicitRejection:true,reconciliationEvidence:true,httpStatus:400},actor);
 const replacement=await issueNote(note(1001),actor);assert.ok(replacement.id);assert.equal(worker.current().data.invoices.length,1);assert.equal(worker.current().data.journal.length,1);
 const originalHash=Receipt.hash(worker.current().data.invoices[0]);
 const forgedNote=structuredClone(worker.current().data);forgedNote.fiscalNoteAdjustments=[{id:'FORGED'}];assert.throws(()=>worker.commit(forgedNote,worker.current(),user,'forged fiscal note'),/server-owned/);
 markClear(worker.zatca,replacement.id,os);
 posting.prepare(worker.zatca,environment,replacement.id,worker.current(),actor,auth);
 assert.throws(()=>posting.applyWorker(worker.zatca,environment,replacement.id,actor,{...auth,failInsideWorkerCommit:true},worker,user),/Injected crash/);
 assert.equal(Receipt.noteRows(worker.current().data).length,0);assert.equal(worker.current().data.journal.length,1);
 const noteRetries=await Promise.all(Array.from({length:100},async()=>{await new Promise(r=>setImmediate(r));return posting.applyWorker(worker.zatca,environment,replacement.id,actor,auth,worker,user);}));
 assert.equal(noteRetries.filter(r=>r.status==='LOCAL_TEST_POSTED').length,1);
 assert.equal(Receipt.noteRows(worker.current().data).length,1);assert.equal(Receipt.hash(worker.current().data.invoices[0]),originalHash);
 assert.equal(worker.current().data.journal.length,2);
 const cn=Receipt.noteRows(worker.current().data)[0];assert.equal(cn.total,58650);assert.equal(cn.ret,5865);assert.equal(cn.documentType,'381');
 const cje=worker.current().data.journal.find(j=>j.id===cn.jeId);assert.equal(cje.lines.find(l=>l.account==='1200').credit,52785);assert.equal(cje.lines.find(l=>l.account==='1210').credit,5865);
 const changedNote=structuredClone(worker.current().data);changedNote.fiscalNoteAdjustments[0].total=1;assert.throws(()=>worker.commit(changedNote,worker.current(),user,'altered fiscal note'),/altered|modified/);
 const changedNoteJournal=structuredClone(worker.current().data);changedNoteJournal.journal.find(j=>j.id===cn.jeId).lines[0].account='2100';assert.throws(()=>worker.commit(changedNoteJournal,worker.current(),user,'altered fiscal note journal'),/altered/);
 const debit=await issueNote(note(1002,'383',1,1000),actor);assert.equal(JSON.parse(worker.one('SELECT plan_json FROM zatca_note_reservations WHERE document_id=?',debit.id).plan_json).total,'1150.00');
 markClear(worker.zatca,debit.id,os);posting.prepare(worker.zatca,environment,debit.id,worker.current(),actor,auth);posting.applyWorker(worker.zatca,environment,debit.id,actor,auth,worker,user);
 assert.equal(Receipt.noteRows(worker.current().data).length,2);assert.equal(worker.current().data.journal.length,3);assert.equal(Receipt.hash(worker.current().data.invoices[0]),originalHash);
 const gl=worker.current().data.journal.flatMap(j=>j.lines);const bal=code=>gl.filter(l=>l.account===code).reduce((n,l)=>n+l.debit-l.credit,0);
 assert.equal(bal('1200'),36225);assert.equal(bal('1210'),4025);assert.equal(bal('4100'),-35000);assert.equal(bal('2100'),-5250);
 const workerCheckpoint=Recovery.checkpoint(worker.zatca,worker.current(),{isolatedTest:true,canonicalHash:invoiceHash});assert.equal(workerCheckpoint.erpRevision,worker.current().meta.rev);assert.equal(workerCheckpoint.tableDigests.zatca_posting_receipts.count,3);assert.equal(Recovery.assertRestored(worker.zatca,worker.current(),workerCheckpoint.anchor,{isolatedTest:true,canonicalHash:invoiceHash}).anchor,workerCheckpoint.anchor);
 console.log('PASS actual isolated partial note posting with atomic rollback, 100 retries, original unchanged, debit and credit, balanced AR/retention/VAT/revenue; no report/delivery route.');
 assert.throws(()=>worker.exec('DELETE FROM zatca_note_reservations'),/Immutable correction/);
 console.log('PASS 100 concurrent partial-credit requests across EGS against a posted original, one accepted reservation, unknown holds after restart, rejection releases, debit candidate, immutable plan and isolated correction posting only, no delivery.');
 const stockData=fixture();
 stockData.invSettings={...stockData.invSettings,nonStock:false,defaultWh:'WH1',costing:'fifo'};
 stockData.warehouses=[{id:'WH1',name:'Synthetic warehouse',active:true}];
 stockData.items=[{id:'MAT',name:'Synthetic serialized material',type:'material',unit:'PCS',trackSerial:true,inventoryAccount:'1400',expenseAccount:'5100',salesAccount:'4100'}];
 for(const [code,name,type] of [['1400','Synthetic inventory','asset'],['5100','Synthetic cost of sales','expense']])if(!stockData.coa.some(a=>a.code===code))stockData.coa.push({code,name,type});
 stockData.stockLots=[{id:'LOT1',itemId:'MAT',whId:'WH1',receivedOn:'2026-12-27',unitCost:80}];
 stockData.stockMoves=[{id:'MV1',seq:1,itemId:'MAT',whId:'WH1',lotId:'LOT1',date:'2026-12-27',qty:1,value:80,unitCost:80,type:'opening'}];
 stockData.stockSeq=1;
 stockData.stockSerials=[{id:'SERIAL1',serial:'SYNTHETIC-1',itemId:'MAT',whId:'WH1',lotId:'LOT1',status:'in'}];
 stockData.directInvoiceDrafts=[{id:'draft1',no:'DR-M-1',date,customerId:'C1',whId:'WH1',lines:[{desc:'Synthetic material',itemId:'MAT',qty:1,price:1000,unit:'PCS',cat:'S',account:'4100'}],zatcaDraft:{transaction:'standard',supplyDate:'2026-12-27'}}];
 const ss=sqliteStorage(join(folder,'stock.sqlite'));
 try{
  const w=new ErpStore(ss);w.commit(stockData,w.current(),user,'isolated serialized stock setup',{strict:true});
  const sid=await localClear(w.zatca,w.current(),'direct',true);
  posting.prepare(w.zatca,environment,sid,w.current(),actor,auth);
  assert.throws(()=>posting.applyWorker(w.zatca,environment,sid,actor,{...auth,failInsideWorkerCommit:true},w,user),/Injected crash/);
  assert.equal(w.current().data.stockMoves.length,1);assert.equal(w.current().data.stockSerials[0].status,'in');
  const retries=await Promise.all(Array.from({length:100},async()=>{await new Promise(r=>setImmediate(r));return posting.applyWorker(w.zatca,environment,sid,actor,auth,w,user);}));
  assert.equal(retries.filter(r=>r.status==='LOCAL_TEST_POSTED').length,1);
  const posted=w.current().data;
  assert.equal(posted.invoices.length,1);assert.equal(posted.invoices[0].total,1150);
  assert.equal(posted.journal.length,2);assert.equal(posted.stockMoves.length,2);assert.equal(posted.stockMoves[1].qty,-1);assert.equal(posted.stockMoves[1].value,-80);
  assert.equal(posted.stockSerials[0].status,'out');assert.equal(posted.stockSerials[0].moveOutId,posted.stockMoves[1].id);
  const cogs=posted.journal.find(x=>x.source==='COGS');assert.equal(cogs.lines.reduce((s,l)=>s+l.debit,0),80);assert.equal(cogs.lines.reduce((s,l)=>s+l.credit,0),80);
  assert.equal(w.zatca.activeStockReservations(environment).length,0);
  const altered=structuredClone(posted);altered.stockMoves[1].value=-79;
  assert.throws(()=>w.commit(altered,w.current(),user,'tamper stock'),/altered/);
  console.log('PASS serialized direct material allocation, atomic rollback, 100 posting retries, 1150 receivable, 80 cost of sales and single issue; immutable stock movement.');
 }finally{ss.close();}
 const rentalData=fixture();
 rentalData.directInvoiceDrafts=[];
 rentalData.settings.g1={...rentalData.settings.g1,deliveredOnly:true};
 rentalData.salesOrders=[{id:'SO1',no:'SO-TEST-1',kind:'service',customerId:'C1',status:'confirmed',lines:[{id:'L1',desc:'Rental service',unit:'HOURLY',qty:2,invoicedQty:0,price:1000,cat:'S',account:'4100'}]}];
 rentalData.customerTimesheets=[{id:'CTS1',soId:'SO1',customerId:'C1',status:'approved',ref:'SIGNED-TEST',startDate:'2026-12-27',endDate:'2026-12-27',rows:[{soLineId:'L1',day:'2026-12-27',qty:1}]}];
 rentalData.invoiceDrafts=[{id:'draft1',no:'DR-RENT-1',date,soId:'SO1',qtys:{L1:1},zatcaDraft:{transaction:'standard',supplyDate:'2026-12-27'}}];
 const rs=sqliteStorage(join(folder,'rental.sqlite'));
 try{
  const w=new ErpStore(rs);w.commit(rentalData,w.current(),user,'isolated approved timesheet setup',{strict:true});
  const rid=await localClear(w.zatca,w.current(),'so',true);
  posting.prepare(w.zatca,environment,rid,w.current(),actor,auth);posting.applyWorker(w.zatca,environment,rid,actor,auth,w,user);
  const posted=w.current().data;
  assert.equal(posted.invoices.length,1);assert.equal(posted.invoices[0].total,1150);
  assert.equal(posted.invoices[0].soId,'SO1');assert.equal(posted.invoices[0].fulfillment[0].id,'CTS1');assert.equal(posted.invoices[0].fulfillment[0].qty,1);
  assert.equal(posted.salesOrders[0].lines[0].invoicedQty,1);assert.equal(posted.invoiceDrafts.length,0);assert.equal(posted.journal.length,1);
  assert.equal(w.zatca.activeFulfillmentReservations(environment,'SO1').length,0);
  console.log('PASS linked equipment rental posting, approved timesheet and order counters reconciled; no duplicate stock/ledger movement.');
 }finally{rs.close();}
 const delivered=structuredClone(stockData);
 delivered.items[0].trackSerial=false;delivered.stockSerials=[];
 delivered.directInvoiceDrafts=[];
 delivered.salesOrders=[{id:'SO-M',no:'SO-M-1',kind:'materials',customerId:'C1',status:'confirmed',lines:[{id:'L-M',desc:'Material supply',itemId:'MAT',unit:'PCS',qty:3,invoicedQty:0,price:1000,cat:'S',account:'4100'}]}];
 delivered.settings.g1={...delivered.settings.g1,deliveredOnly:true};
 delivered.stockLots=[{id:'LOT1',itemId:'MAT',whId:'WH1',receivedOn:'2026-12-26',unitCost:33.333333}];
 delivered.stockMoves=[{id:'MV1',seq:1,itemId:'MAT',whId:'WH1',lotId:'LOT1',date:'2026-12-26',qty:3,value:100,unitCost:33.333333,type:'opening'},{id:'MV2',seq:2,itemId:'MAT',whId:'WH1',lotId:'LOT1',date:'2026-12-27',qty:-3,value:-100,unitCost:33.333333,type:'delivery',src:'DN:SD1'}];
 delivered.stockSeq=2;
 delivered.deliveryNotes=[{id:'DN1',soId:'SO-M',customerId:'C1',status:'delivered',date:'2026-12-27',physicalId:'SD1',stockWh:'WH1',rows:[{soLineId:'L-M',qty:3}]}];
 delivered.stockDocs=[{id:'SD1',sourceId:'DN1',type:'delivery',whId:'WH1',date:'2026-12-27',value:100,lines:[{itemId:'MAT',lineId:'L-M',orderQty:3,qty:3,value:100,moves:['MV2']}]}];
 delivered.invoiceDrafts=[{id:'draft1',no:'DR-D-1',date,soId:'SO-M',qtys:{'L-M':1},dnIds:['DN1'],zatcaDraft:{transaction:'standard',supplyDate:'2026-12-27'}}];
 const ds=sqliteStorage(join(folder,'delivered.sqlite'));
 try{
  const w=new ErpStore(ds);w.commit(delivered,w.current(),user,'isolated physically delivered materials setup',{strict:true});
  const did=await localClear(w.zatca,w.current(),'so',true);
  posting.prepare(w.zatca,environment,did,w.current(),actor,auth);posting.applyWorker(w.zatca,environment,did,actor,auth,w,user);
  const posted=w.current().data;
  assert.equal(posted.invoices.length,1);assert.equal(posted.invoices[0].total,1150);assert.equal(posted.invoices[0].fulfillment[0].id,'DN1');
  assert.equal(posted.salesOrders[0].lines[0].invoicedQty,1);assert.equal(posted.stockMoves.length,2);
  assert.equal(posted.journal.length,2);const c=posted.journal.find(x=>x.source==='COGS');assert.equal(c.lines.reduce((s,l)=>s+l.debit,0),33.33);assert.equal(c.lines.reduce((s,l)=>s+l.credit,0),33.33);
  console.log('PASS delivered material invoice with 33.33 cost of sales and no duplicated physical issue.');
 }finally{ds.close();}
 console.log('PASS actual isolated Node JSON pointer + fiscal SQLite restart reconciliation, DO SQLite atomic rollback, 100 overlapping scheduled posting retries each, immutable server receipt, balanced 97,750 / retention, NO official clearance or production posting.');
}finally{try{sql?.db.close()}catch{}workerStorage?.close();rmSync(folder,{recursive:true,force:true});}
