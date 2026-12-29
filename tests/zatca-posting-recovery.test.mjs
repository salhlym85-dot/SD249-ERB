import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,mkdirSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Buffer} from 'node:buffer';
import {randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {exportBackup,restoreBackup,sqliteAdapter} from '../server/zatca-local-recovery-backup.mjs';
import storage from '../server/zatca-store.js';
import lifecycle from '../server/zatca-local-lifecycle.js';
import posting from '../server/zatca-local-posting.js';
import preflight from '../server/zatca-erp-preflight.js';
import State from '../server/state.js';
import Receipt from '../server/zatca-posting-receipt.js';
import Recovery from '../server/zatca-recovery-checkpoint.js';
import StockReturn from '../server/zatca-stock-return-candidate.js';
import ReturnRecords from '../server/zatca-stock-return-record.js';
import ReturnPosting from '../server/zatca-local-stock-return.js';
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
  const forgedIssue=structuredClone(posted);forgedIssue.stockMoves.push({...forgedIssue.stockMoves[1],id:'FORGED-ISSUE',seq:++forgedIssue.stockSeq});
  assert.throws(()=>w.commit(forgedIssue,w.current(),user,'duplicate fiscal issue'),/Fiscal stock evidence/);
  const forgedSerial=structuredClone(posted);forgedSerial.stockSerials[0].status='in';delete forgedSerial.stockSerials[0].moveOutId;
  assert.throws(()=>w.commit(forgedSerial,w.current(),user,'re-enable sold serial'),/Fiscal stock evidence/);
  const forgedReturn=structuredClone(posted);forgedReturn.stockMoves.push({...forgedReturn.stockMoves[1],id:'FORGED-RETURN',seq:++forgedReturn.stockSeq,qty:1,value:80,type:'reversal',src:'MANUAL',ref:'',reversalOf:posted.stockMoves[1].id});
  assert.throws(()=>w.commit(forgedReturn,w.current(),user,'return without verified procedure'),/Fiscal stock evidence/);
  const legitimate=structuredClone(posted);legitimate.stockLots.push({id:'LOT2',itemId:'MAT',whId:'WH1',receivedOn:date,unitCost:90});
  legitimate.stockMoves.push({id:'MV-NEW-RECEIPT',seq:++legitimate.stockSeq,itemId:'MAT',whId:'WH1',lotId:'LOT2',date,qty:1,value:90,unitCost:90,type:'opening'});
  legitimate.stockSerials.push({id:'SERIAL2',serial:'SYNTHETIC-2',itemId:'MAT',whId:'WH1',lotId:'LOT2',status:'in'});
  w.commit(legitimate,w.current(),user,'independent serial stock receipt');assert.equal(w.current().data.stockSerials.length,2);
  const oldMarker=structuredClone(posted.fiscalPostingReceipts[0]);delete oldMarker.stockEvidenceHash;
  assert.equal(Receipt.confirmLinked(posted,oldMarker),true);
  console.log('PASS blocked duplicate fiscal stock issue, sold serial reactivation, unverified reversal; unrelated receipt allowed, older receipt remains readable.');
  const stockOriginal=JSON.parse(w.zatca.db.one('SELECT snapshot_json FROM zatca_documents WHERE id=?',sid).snapshot_json),returnSnapshot={...stockOriginal,documentType:'381',businessNumber:'TEST-RETURN-001',originalNumber:stockOriginal.businessNumber,correctionReason:'Synthetic inspected material return',paymentMeans:'30'};
  delete returnSnapshot.fulfillmentReservationHash;
  const credit=await localIssuer(w.zatca,schemas)({environment,egsId,businessId:'return-credit-1',originalId:sid,snapshot:returnSnapshot,linkedReservation:{note:true,data:w.current().data,revision:w.current().meta.rev,accountingDate:date,isolatedTest:true,allocations:[{originalLineIndex:0,basis:'quantity'}]}},actor);
  markClear(w.zatca,credit.id,stockOriginal);posting.prepare(w.zatca,environment,credit.id,w.current(),actor,auth);posting.applyWorker(w.zatca,environment,credit.id,actor,auth,w,user);
  const returnData=w.current().data,postedCredit=Receipt.noteRows(returnData)[0],returnInput={noteId:postedCredit.id,returnDate:date,inspectionId:'WH-INSPECT-001',today:date,allocations:[{movementId:posted.stockMoves[1].id,warehouseId:'WH1',quantity:'1',inspected:true,condition:'resalable',serialIds:['SERIAL1']}]};
  const returnPlan=StockReturn.plan(returnData,returnInput);assert.equal(returnPlan.totalCost,'80.00');assert.equal(returnPlan.postingEnabled,false);assert.deepEqual(returnPlan.journalLines,[{account:'1400',debit:'80.00',credit:'0.00'},{account:'5100',debit:'0.00',credit:'80.00'}]);
  assert.equal(returnData.stockMoves.length,3);assert.equal(returnData.stockSerials[0].status,'out');assert.equal(returnData.journal.length,3);
  for(const change of [{quantity:'2'},{serialIds:['SERIAL2']},{inspected:false},{warehouseId:'OTHER'},{condition:'damaged'}])assert.throws(()=>StockReturn.plan(returnData,{...returnInput,allocations:[{...returnInput.allocations[0],...change}]}),/return|serial|warehouse/i);
  assert.throws(()=>StockReturn.plan(returnData,{...returnInput,inspectionId:''}),/inspection/);
  assert.throws(()=>StockReturn.plan(returnData,{...returnInput,returnDate:'2026-12-29'}),/date/);
  const initialMarker=Receipt.rows(w.current().data).find(r=>r.documentId===sid),initialFingerprint=initialMarker.stockEvidenceHash;
  const priorReturnState=w.current();
  const serialReturn=ReturnPosting.applyWorker(w.zatca,environment,returnInput,actor,auth,w,user);
  assert.equal(serialReturn.status,'LOCAL_TEST_RETURN_POSTED');
  const returned=w.current(),returnRecord=ReturnRecords.rows(returned.data).at(-1),returnedSerial=returned.data.stockSerials.find(x=>x.id==='SERIAL1');
  assert.equal(returnedSerial.status,'in');assert.equal(returnedSerial.moveInId,returnRecord.movementRefs[0].id);assert.equal(returnedSerial.moveOutId,null);
  assert.equal(returnRecord.serialRefs[0].before.status,'out');assert.equal(returnRecord.serialRefs[0].after.status,'in');assert.equal(returnRecord.plan.totalCost,'80.00');
  assert.equal(Receipt.stockEvidence(returned.data,returned.data.invoices[0]),initialFingerprint);assert.equal(Receipt.confirmLinked(returned.data,initialMarker),true);
  assert.equal(returned.data.stockMoves.length,priorReturnState.data.stockMoves.length+1);assert.equal(returned.data.journal.length,priorReturnState.data.journal.length+1);
  assert.equal(ReturnPosting.applyWorker(w.zatca,environment,returnInput,actor,auth,w,user).status,'LOCAL_TEST_RETURN_ALREADY_POSTED');
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,{...returnInput,inspectionId:'SERIAL-DUPLICATE'},actor,auth,w,user),/exceeds|serial/);
  const illicit=structuredClone(returned.data);illicit.stockMoves.push({...illicit.stockMoves.at(-1),id:'FORGED-SERIAL-MOVEMENT',src:'MANUAL',ref:'MANUAL',seq:++illicit.stockSeq});
  assert.throws(()=>w.commit(illicit,returned,user,'unauthorized later serial movement'),/Fiscal stock evidence/);
  const backdated=structuredClone(returned.data);backdated.stockMoves.push({...backdated.stockMoves.at(-1),id:'FORGED-EARLY-MOVEMENT',src:'MANUAL',ref:'MANUAL',seq:posted.stockMoves[1].seq});
  assert.throws(()=>w.commit(backdated,returned,user,'unauthorized backdated serial movement'),/Fiscal stock evidence/);
  const resaleData=structuredClone(returned.data);
  resaleData.directInvoiceDrafts.push({...stockData.directInvoiceDrafts[0],id:'draft2',no:'DR-M-2'});
  w.commit(resaleData,returned,user,'isolated direct resale of returned stock');
  const resaleSource=preflight.prepare(w.current().data,'direct','draft2',w.current().meta.rev).snapshot;
  const resale=await localIssuer(w.zatca,schemas)({environment,egsId,businessId:'draft2',snapshot:{...resaleSource,businessNumber:'TEST-SERIAL-RESALE'},linkedReservation:{data:w.current().data,revision:w.current().meta.rev,kind:'direct',isolatedTest:true}},actor);
  markClear(w.zatca,resale.id,resaleSource);posting.prepare(w.zatca,environment,resale.id,w.current(),actor,auth);posting.applyWorker(w.zatca,environment,resale.id,actor,auth,w,user);
  const resold=w.current().data,resoldInvoice=resold.invoices.at(-1),resoldMove=resold.stockMoves.find(m=>m.id===resoldInvoice.stockMoveIds[0]);
  assert.deepEqual(resoldMove.serialIds,['SERIAL1']);assert.equal(resoldMove.value,-80);assert.equal(resold.stockSerials.find(x=>x.id==='SERIAL1').moveOutId,resoldMove.id);
  assert.equal(Receipt.confirmLinked(resold,initialMarker),true);
  const secondOriginal=JSON.parse(w.zatca.db.one('SELECT snapshot_json FROM zatca_documents WHERE id=?',resale.id).snapshot_json),secondSnapshot={...secondOriginal,documentType:'381',businessNumber:'TEST-SERIAL-SECOND-CREDIT',originalNumber:secondOriginal.businessNumber,correctionReason:'Synthetic second inspected return',paymentMeans:'30'};
  delete secondSnapshot.fulfillmentReservationHash;
  const secondCredit=await localIssuer(w.zatca,schemas)({environment,egsId,businessId:'serial-second-credit',originalId:resale.id,snapshot:secondSnapshot,linkedReservation:{note:true,data:w.current().data,revision:w.current().meta.rev,accountingDate:date,isolatedTest:true,allocations:[{originalLineIndex:0,basis:'quantity'}]}},actor);
  markClear(w.zatca,secondCredit.id,secondOriginal);posting.prepare(w.zatca,environment,secondCredit.id,w.current(),actor,auth);posting.applyWorker(w.zatca,environment,secondCredit.id,actor,auth,w,user);
  const secondReturnInput={noteId:Receipt.noteRows(w.current().data).at(-1).id,returnDate:date,inspectionId:'WH-INSPECT-SERIAL-002',allocations:[{movementId:resoldMove.id,warehouseId:'WH1',quantity:'1',inspected:true,condition:'resalable',serialIds:['SERIAL1']}]};
  ReturnPosting.applyWorker(w.zatca,environment,secondReturnInput,actor,auth,w,user);
  const history=w.current();assert.equal(history.data.stockSerials.find(x=>x.id==='SERIAL1').status,'in');
  assert.equal(ReturnRecords.rows(history.data).length,2);assert.equal(Receipt.confirmLinked(history.data,initialMarker),true);
  for(const marker of Receipt.rows(history.data))assert.equal(Receipt.confirmLinked(history.data,marker),true);
  assert.equal(Recovery.checkpoint(w.zatca,history,{isolatedTest:true,canonicalHash:invoiceHash}).erpRevision,history.meta.rev);
  const protectedReturn=structuredClone(history.data);protectedReturn.fiscalPhysicalReturns[0].serialRefs[0].before.status='in';assert.throws(()=>w.commit(protectedReturn,history,user,'tamper historical sold-state snapshot'),/cannot be deleted or changed/);
  const protectedOriginal=structuredClone(history.data);protectedOriginal.stockMoves[0].value=81;protectedOriginal.stockMoves[0].serialIds=['SERIAL1'];protectedOriginal.stockMoves[0].serials=['SYNTHETIC-1'];
  assert.throws(()=>w.commit(protectedOriginal,history,user,'forge a prior movement mentioning protected serial'),/Fiscal stock evidence/);

  console.log('PASS credit alone does not restock; inspected original serial return, subsequent direct fiscal resale and second inspected return, original fingerprints retained, duplicate or unauthorized/backdated movements denied.');
  console.log('PASS serialized direct material allocation, atomic rollback, 100 posting retries, 1150 receivable, 80 cost of sales and single issue; immutable stock movement.');
 }finally{ss.close();}
 // Nonserialized direct material: one original 3-unit issue costs exactly
 // 100.00. Two separately posted fiscal quantity credits allow returns
 // only once, across three independently inspected physical receipts.
 const bulkData=structuredClone(stockData);
 bulkData.items[0].trackSerial=false;bulkData.stockSerials=[];
 bulkData.stockLots[0].unitCost=33.3333;
 bulkData.stockMoves[0]={...bulkData.stockMoves[0],qty:3,value:100,unitCost:33.3333};
 bulkData.directInvoiceDrafts[0].lines[0].qty=3;
 async function setupBulk(fiscal,read,apply,kind='direct',quantities=[2,1]){
  const id=await localClear(fiscal,read(),kind,true);
  posting.prepare(fiscal,environment,id,read(),actor,auth);apply(id);
  const original=JSON.parse(fiscal.db.one('SELECT snapshot_json FROM zatca_documents WHERE id=?',id).snapshot_json);
  const notes=[];
  for(const n of quantities){
   const number='TEST-BULK-CREDIT-'+n,returnSnapshot={...original,documentType:'381',businessNumber:number,originalNumber:original.businessNumber,correctionReason:'Synthetic inspected material quantity correction',paymentMeans:'30',financial:{...original.financial,lines:[{...original.financial.lines[0],quantity:String(n)}]},storedTotals:{net:(n*1000).toFixed(2),vat:(n*150).toFixed(2),total:(n*1150).toFixed(2)}};
   delete returnSnapshot.fulfillmentReservationHash;
   const credit=await localIssuer(fiscal,schemas)({environment,egsId,businessId:number,originalId:id,snapshot:returnSnapshot,linkedReservation:{note:true,data:read().data,revision:read().meta.rev,accountingDate:date,isolatedTest:true,allocations:[{originalLineIndex:0,basis:'quantity'}]}},actor);
   markClear(fiscal,credit.id,original);posting.prepare(fiscal,environment,credit.id,read(),actor,auth);apply(credit.id);
   notes.push(Receipt.noteRows(read().data).at(-1).id);
  }
  return {id,notes,move:read().data.stockMoves.find(x=>x.type===(kind==='so'?'delivery':'sale'))};
 }
 function returnRequest(bulk,i,inspectionId,quantity='1'){
  return {noteId:bulk.notes[i],returnDate:date,inspectionId,allocations:[{movementId:bulk.move.id,warehouseId:'WH1',quantity,condition:'resalable',inspected:true,serialIds:[]}]};
 }
 const bs=sqliteStorage(join(folder,'bulk-return.sqlite'));
 try{
  const w=new ErpStore(bs);w.commit(bulkData,w.current(),user,'isolated bulk material setup',{strict:true});
  const bulk=await setupBulk(w.zatca,()=>w.current(),id=>posting.applyWorker(w.zatca,environment,id,actor,auth,w,user));
  assert.equal(bulk.move.value,-100);assert.equal(bulk.move.qty,-3);
  const before=w.current(),first=returnRequest(bulk,0,'BULK-INSPECT-1');
  const icv=w.zatca.db.one('SELECT MAX(icv) AS n FROM zatca_documents').n;
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,'production',first,actor,auth,w,user),/live posting disabled/);
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,first,actor,{},w,user),/Isolated administrator/);
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,'simulation',first,actor,auth,w,user),/Matching posted local/);
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,{...first,allocations:[{...first.allocations[0],quantity:'3'}]},actor,auth,w,user),/exceeds/);
  assert.equal(ReturnRecords.rows(w.current().data).length,0);
  bs.failChunk=true;assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,first,actor,auth,w,user),/injected storage failure/);
  assert.equal(w.current().meta.rev,before.meta.rev);assert.equal(Receipt.hash(w.current().data),Receipt.hash(before.data));
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,first,actor,{...auth,failAfterCommit:true},w,user),/Injected crash/);
  const after=w.current();assert.equal(after.meta.rev,before.meta.rev+1);
  assert.equal(ReturnRecords.rows(after.data)[0].plan.totalCost,'33.33');
  const results=await Promise.all(Array.from({length:100},async()=>{await new Promise(r=>setImmediate(r));return ReturnPosting.applyWorker(w.zatca,environment,first,actor,auth,w,user);}));
  assert.ok(results.every(r=>r.status==='LOCAL_TEST_RETURN_ALREADY_POSTED'));assert.equal(w.current().meta.rev,after.meta.rev);
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,{...first,allocations:[{...first.allocations[0],quantity:'0.5'}]},actor,auth,w,user),/inspection already used/);
  const second=returnRequest(bulk,0,'BULK-INSPECT-2');
  ReturnPosting.applyWorker(w.zatca,environment,second,actor,auth,w,user);
  assert.equal(ReturnRecords.rows(w.current().data).at(-1).plan.totalCost,'33.34');
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,returnRequest(bulk,0,'BULK-OVER-CREDIT'),actor,auth,w,user),/exceeds/);
  ReturnPosting.applyWorker(w.zatca,environment,returnRequest(bulk,1,'BULK-INSPECT-3'),actor,auth,w,user);
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,returnRequest(bulk,1,'BULK-OVER-ISSUE'),actor,auth,w,user),/exceeds/);
  const final=w.current(),records=ReturnRecords.rows(final.data);
  assert.deepEqual(records.map(r=>r.plan.totalCost),['33.33','33.34','33.33']);
  const older=structuredClone(final.data);for(const r of older.fiscalPhysicalReturns){delete r.serialRefs;delete r.integrityHash;r.integrityHash=Receipt.hash(r);}
  assert.equal(ReturnRecords.validate(older).length,3);

  assert.equal(final.data.stockMoves.reduce((n,m)=>n+m.qty,0),3);
  assert.equal(final.data.stockMoves.reduce((n,m)=>n+Math.round(m.value*100),0),10000);
  const ledger=(code,d)=>d.journal.flatMap(j=>j.lines).filter(l=>l.account===code).reduce((n,l)=>n+Math.round((l.debit-l.credit)*100),0);
  assert.equal(ledger('1400',final.data),0);assert.equal(ledger('5100',final.data),0);
  for(const code of ['1200','1210','4100','2100'])assert.equal(ledger(code,final.data),ledger(code,before.data));
  assert.equal(Receipt.hash(final.data.invoices),Receipt.hash(before.data.invoices));assert.equal(Receipt.hash(Receipt.noteRows(final.data)),Receipt.hash(Receipt.noteRows(before.data)));
  assert.equal(w.zatca.db.one('SELECT MAX(icv) AS n FROM zatca_documents').n,icv);
  const forged=structuredClone(final.data);forged.fiscalPhysicalReturns.pop();assert.throws(()=>w.commit(forged,final,user,'tamper return marker'),/cannot be deleted/);
  const modified=structuredClone(final.data);modified.stockMoves.find(x=>x.id===records[0].movementRefs[0].id).value+=1;assert.throws(()=>w.commit(modified,final,user,'tamper return stock'),/movement missing or altered/);
  const wrongJournal=structuredClone(final.data);wrongJournal.journal.find(x=>x.id===records[0].journalId).lines[0].account='1100';assert.throws(()=>w.commit(wrongJournal,final,user,'tamper return cost journal'),/journal missing or altered/);
  const extra=structuredClone(final.data);extra.stockMoves.push({...extra.stockMoves.at(-1),id:'FRET-FORGE',seq:++extra.stockSeq});assert.throws(()=>w.commit(extra,final,user,'forge extra return'),/Unapproved fiscal return movement/);
  const legacy=structuredClone(final.data);legacy.stockMoves.push({...legacy.stockMoves.at(-1),id:'OLD-CN-FORGE',src:'CN:'+Receipt.noteRows(final.data)[0].no,ref:Receipt.noteRows(final.data)[0].no,seq:++legacy.stockSeq});assert.throws(()=>w.commit(legacy,final,user,'forge old credit return'),/Legacy automatic stock return/);
  const forgedJournal=structuredClone(final.data);forgedJournal.journal.push({...forgedJournal.journal.at(-1),id:'FRET-FORGED-JOURNAL'});assert.throws(()=>w.commit(forgedJournal,final,user,'forge return journal'),/Unapproved fiscal return journal/);
  const unrelated=structuredClone(final.data);unrelated.stockMoves.push({id:'NEW-INDEPENDENT',seq:++unrelated.stockSeq,itemId:'MAT',whId:'WH1',lotId:'LOT1',date,qty:1,value:12,unitCost:12,type:'receipt'});w.commit(unrelated,final,user,'independent warehouse receipt');
  const check=Recovery.checkpoint(w.zatca,w.current(),{isolatedTest:true,canonicalHash:invoiceHash});assert.equal(check.erpRevision,w.current().meta.rev);
  console.log('PASS isolated Worker physical returns 3 at 33.33 + 33.34 + 33.33 exact 100 COGS; 100 idempotent crash retries, no double return, VAT/AR/revenue/ICV unchanged and marker/movement/journal forgery denied.');
 }finally{bs.close();}
 // Independent Node pointer/SQLite test of serialized return, including
 // encrypted restoration and idempotent same-inspection replay.
 const serialDir=join(folder,'node-serial-return');mkdirSync(serialDir);
 const serialDbFile=join(serialDir,'zatca-fiscal.sqlite');let serialSql=adapter(serialDbFile);
 try{
  const multiSerial=structuredClone(stockData);multiSerial.stockMoves[0].qty=2;multiSerial.stockMoves[0].value=160;
  multiSerial.directInvoiceDrafts[0].lines[0].qty=2;
  multiSerial.stockSerials.push({...multiSerial.stockSerials[0],id:'SERIAL2',serial:'SYNTHETIC-2'});
  State.commit(serialDir,multiSerial,{rev:0},user,'isolated Node multi-unit serialized material setup',{strict:true});
  let fiscal=new storage.FiscalStore(serialSql),read=()=>State.loadState(serialDir),id=await localClear(fiscal,read(),'direct',true);
  posting.prepare(fiscal,environment,id,read(),actor,auth);posting.applyNode(fiscal,environment,id,actor,auth,serialDir,user);
  const source=JSON.parse(fiscal.db.one('SELECT snapshot_json FROM zatca_documents WHERE id=?',id).snapshot_json);
  const snapshot={...source,documentType:'381',businessNumber:'NODE-SERIAL-CREDIT',originalNumber:source.businessNumber,correctionReason:'Synthetic inspected return',paymentMeans:'30',financial:{...source.financial,lines:[{...source.financial.lines[0],quantity:'1'}]},storedTotals:{net:'1000.00',vat:'150.00',total:'1150.00'}};
  delete snapshot.fulfillmentReservationHash;
  const credit=await localIssuer(fiscal,schemas)({environment,egsId,businessId:'NODE-SERIAL-CREDIT',originalId:id,snapshot,linkedReservation:{note:true,data:read().data,revision:read().meta.rev,accountingDate:date,isolatedTest:true,allocations:[{originalLineIndex:0,basis:'quantity'}]}},actor);
  markClear(fiscal,credit.id,source);posting.prepare(fiscal,environment,credit.id,read(),actor,auth);posting.applyNode(fiscal,environment,credit.id,actor,auth,serialDir,user);
  const before=read(),input={noteId:Receipt.noteRows(before.data)[0].id,returnDate:date,inspectionId:'NODE-SERIAL-INSPECT',allocations:[{movementId:before.data.stockMoves.find(x=>x.type==='sale').id,warehouseId:'WH1',quantity:'1',inspected:true,condition:'resalable',serialIds:['SERIAL2']}]};
  assert.throws(()=>ReturnPosting.applyNode(fiscal,environment,{...input,allocations:[{...input.allocations[0],quantity:'2',serialIds:['SERIAL1','SERIAL2']}]},actor,auth,serialDir,user),/exceeds/);
  assert.throws(()=>ReturnPosting.applyNode(fiscal,environment,{...input,allocations:[{...input.allocations[0],serialIds:['WRONG-SERIAL']}]},actor,auth,serialDir,user),/serial/);
  assert.throws(()=>ReturnPosting.applyNode(fiscal,environment,input,actor,{...auth,failAfterCommit:true},serialDir,user),/Injected crash/);
  const revision=read().meta.rev,stored=read().data;serialSql.db.close();serialSql=adapter(serialDbFile);fiscal=new storage.FiscalStore(serialSql);
  assert.equal(ReturnPosting.applyNode(fiscal,environment,input,actor,auth,serialDir,user).status,'LOCAL_TEST_RETURN_ALREADY_POSTED');
  assert.equal(read().meta.rev,revision);assert.equal(stored.stockSerials.find(s=>s.id==='SERIAL1').status,'out');assert.equal(stored.stockSerials.find(s=>s.id==='SERIAL2').status,'in');
  const opts={isolatedTest:true,canonicalHash:invoiceHash},key=randomBytes(32),file=join(folder,'serial-return.enc'),dest=join(folder,'serial-return-restored');
  const exported=await exportBackup({store:fiscal,db:serialSql.db,erpDirectory:serialDir,output:file,key,options:opts});
  const recovered=restoreBackup({file,destination:dest,trustedAnchor:exported.anchor,key,options:opts});assert.equal(recovered.erpRevision,revision);
  const restored=State.loadState(dest).data;assert.deepEqual(restored.stockSerials,stored.stockSerials);assert.deepEqual(ReturnRecords.rows(restored),ReturnRecords.rows(stored));
  const rdb=new DatabaseSync(join(dest,'zatca-fiscal.sqlite'));
  try{const restoredStore=new storage.FiscalStore(sqliteAdapter(rdb));assert.equal(ReturnPosting.applyNode(restoredStore,environment,input,actor,auth,dest,user).status,'LOCAL_TEST_RETURN_ALREADY_POSTED');assert.equal(State.loadState(dest).meta.rev,revision);}finally{rdb.close();}
  console.log('PASS encrypted isolated Node serialized return checkpoint and restore preserve original sold evidence and exact current serial, stock and accounting marker, idempotent after restart.');
  // Authenticated real inventory screens on the isolated persisted ERP. The
  // earlier sold unit stays absent from available serials and the returned
  // unit is actually navigable in existing stock/lot and ledger screens.
  const require=createRequire(import.meta.url),oldDataDir=process.env.DATA_DIR,oldSecure=process.env.SECURE_COOKIES;
  process.env.DATA_DIR=serialDir;process.env.SECURE_COOKIES='0';
  let localServer,browser;
  try{
   ({server:localServer}=require('../server/server'));
   await new Promise(done=>localServer.listen(0,'127.0.0.1',done));
   const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
   browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
   const page=await browser.newPage({baseURL:'http://127.0.0.1:'+localServer.address().port,viewport:{width:1440,height:960}}),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   const setup=await page.request.post('/api/setup',{headers:{'X-ERP':'1'},data:{username:'serialtest',name:'Synthetic serial admin',password:'Local-test-123456'}});
   assert.equal(setup.status(),200);await page.goto('/');
   await page.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined'&&S.fiscalPhysicalReturns?.length===1,{},{timeout:20000});
   await page.evaluate(()=>go('invlot','inventory'));
   const lots=await page.locator('#app').innerText();
   assert.match(lots,/SYNTHETIC-2/);assert.doesNotMatch(lots,/SYNTHETIC-1/);
   const stock=await page.evaluate(()=>({qty:stkQty('MAT','WH1'),value:stkValue('MAT','WH1'),receipts:S.fiscalPhysicalReturns.length,returned:S.stockSerials.find(s=>s.id==='SERIAL2').status,sold:S.stockSerials.find(s=>s.id==='SERIAL1').status}));
   assert.deepEqual(stock,{qty:1,value:80,receipts:1,returned:'in',sold:'out'});
   await page.evaluate(()=>{go('invled','inventory');ui.stkLedItem='MAT';render()});
   const ledger=await page.locator('#app').innerText();assert.match(ledger,/FRET-/);assert.match(ledger,/80\.00/);
   assert.deepEqual(errors,[]);
   assert.equal(Receipt.hash(ReturnRecords.rows(State.loadState(serialDir).data)),Receipt.hash(ReturnRecords.rows(stored)));
   console.log('PASS authenticated isolated inventory lot and movement UI: only exact returned serial available, stock one unit / 80 SAR, unchanged verified receipt.');
  }finally{
   await browser?.close();if(localServer)await new Promise(done=>localServer.close(done));
   if(oldDataDir===undefined)delete process.env.DATA_DIR;else process.env.DATA_DIR=oldDataDir;
   if(oldSecure===undefined)delete process.env.SECURE_COOKIES;else process.env.SECURE_COOKIES=oldSecure;
  }

 }finally{serialSql.db.close();}
 const bulkDir=join(folder,'node-bulk-return');mkdirSync(bulkDir);
 const bulkDbFile=join(folder,'node-bulk-return.sqlite');let bulkSql=adapter(bulkDbFile);
 try{
  State.commit(bulkDir,bulkData,{rev:0},user,'isolated Node bulk material setup',{strict:true});
  let fiscal=new storage.FiscalStore(bulkSql);
  const read=()=>State.loadState(bulkDir),bulk=await setupBulk(fiscal,read,id=>posting.applyNode(fiscal,environment,id,actor,auth,bulkDir,user));
  const input=returnRequest(bulk,0,'NODE-BULK-1');
  assert.throws(()=>ReturnPosting.applyNode(fiscal,environment,input,actor,{...auth,failAfterCommit:true},bulkDir,user),/Injected crash/);
  const revision=read().meta.rev;bulkSql.db.close();bulkSql=adapter(bulkDbFile);fiscal=new storage.FiscalStore(bulkSql);
  assert.equal(ReturnPosting.applyNode(fiscal,environment,input,actor,auth,bulkDir,user).status,'LOCAL_TEST_RETURN_ALREADY_POSTED');
  assert.equal(read().meta.rev,revision);assert.equal(ReturnRecords.rows(read().data)[0].plan.totalCost,'33.33');
  assert.equal(Recovery.checkpoint(fiscal,read(),{isolatedTest:true,canonicalHash:invoiceHash}).erpRevision,revision);
  const options={isolatedTest:true,canonicalHash:invoiceHash},key=randomBytes(32),backupFile=join(folder,'bulk-return.backup'),dest=join(folder,'bulk-restored');
  const exported=await exportBackup({store:fiscal,db:bulkSql.db,erpDirectory:bulkDir,output:backupFile,key,options});
  const restored=restoreBackup({file:backupFile,destination:dest,trustedAnchor:exported.anchor,key,options});
  assert.equal(restored.erpRevision,revision);assert.deepEqual(ReturnRecords.rows(State.loadState(dest).data),ReturnRecords.rows(read().data));
  const restoredDb=new DatabaseSync(join(dest,'zatca-fiscal.sqlite'));
  try{const restoredStore=new storage.FiscalStore(sqliteAdapter(restoredDb));assert.equal(ReturnPosting.applyNode(restoredStore,environment,input,actor,auth,dest,user).status,'LOCAL_TEST_RETURN_ALREADY_POSTED');assert.equal(State.loadState(dest).meta.rev,revision);}finally{restoredDb.close();}

  console.log('PASS actual Node atomic ERP-pointer return crash and recovery with no duplicated movement, ledger or revision.');
 }finally{bulkSql.db.close();}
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
  const changedTimesheet=structuredClone(posted);changedTimesheet.customerTimesheets[0].rows[0].qty=2;
  assert.throws(()=>w.commit(changedTimesheet,w.current(),user,'alter billed service evidence'),/Fiscal stock evidence|Fiscal fulfillment evidence|Invoiced evidence/);
  const resetOrder=structuredClone(posted);resetOrder.salesOrders[0].lines[0].invoicedQty=0;
  assert.throws(()=>w.commit(resetOrder,w.current(),user,'reset billed quantity'),/Fiscal stock evidence|Fiscal fulfillment evidence|Posted quantity does not agree/);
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
  const changedPhysical=structuredClone(posted);changedPhysical.stockMoves[1].value=-99;changedPhysical.stockDocs[0].lines[0].value=99;changedPhysical.stockDocs[0].value=99;
  assert.throws(()=>w.commit(changedPhysical,w.current(),user,'alter original physical evidence and totals'),/Fiscal stock evidence/);
  const evidenceReceipt=posted.fiscalPostingReceipts[0];assert.ok(evidenceReceipt.stockEvidenceHash);
  assert.throws(()=>Receipt.confirmLinked(changedPhysical,evidenceReceipt),/Fiscal stock evidence/);
  console.log('PASS altered pre-existing delivery quantity/cost evidence rejected even if document and movement totals match.');
  console.log('PASS delivered material invoice with 33.33 cost of sales and no duplicated physical issue.');
  // A quantity credit against one billed unit does not establish exclusive
  // physical ownership of the entire three-unit delivery. Reject even if
  // the warehouse inspector requests just one physical unit.
  const original=JSON.parse(w.zatca.db.one('SELECT snapshot_json FROM zatca_documents WHERE id=?',did).snapshot_json);
  const number='TEST-PARTIAL-DELIVERY-CREDIT',snap={...original,documentType:'381',businessNumber:number,originalNumber:original.businessNumber,correctionReason:'Synthetic partial delivery credit',paymentMeans:'30'};
  delete snap.fulfillmentReservationHash;
  const credit=await localIssuer(w.zatca,schemas)({environment,egsId,businessId:number,originalId:did,snapshot:snap,linkedReservation:{note:true,data:w.current().data,revision:w.current().meta.rev,accountingDate:date,isolatedTest:true,allocations:[{originalLineIndex:0,basis:'quantity'}]}},actor);
  markClear(w.zatca,credit.id,original);posting.prepare(w.zatca,environment,credit.id,w.current(),actor,auth);posting.applyWorker(w.zatca,environment,credit.id,actor,auth,w,user);
  const beforeReturn=w.current(),request={noteId:Receipt.noteRows(beforeReturn.data).at(-1).id,returnDate:date,inspectionId:'SHARED-DELIVERY-1',allocations:[{movementId:'MV2',warehouseId:'WH1',quantity:'1',condition:'resalable',inspected:true,serialIds:[]}]};
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,request,actor,auth,w,user),/Complete exclusively invoiced physical delivery/);
  assert.equal(w.current().meta.rev,beforeReturn.meta.rev);assert.equal(Receipt.hash(w.current().data),Receipt.hash(beforeReturn.data));
  console.log('PASS partial delivery credit cannot return physical stock without exclusive ownership.');
 }finally{ds.close();}
 // Full delivery: three units issued before billing; exact original physical
 // cost, no second issue at invoice posting. Separate quantity credits allow
 // independent inspected returns. No fiscal counters, AR, tax or revenue
 // change on the physical warehouse step.
 const fullDelivery=structuredClone(delivered);fullDelivery.invoiceDrafts[0].qtys['L-M']=3;
 const fsStorage=sqliteStorage(join(folder,'exclusive-delivery-return.sqlite'));
 try{
  const w=new ErpStore(fsStorage);w.commit(fullDelivery,w.current(),user,'isolated full physical delivery setup',{strict:true});
  const bulk=await setupBulk(w.zatca,()=>w.current(),id=>posting.applyWorker(w.zatca,environment,id,actor,auth,w,user),'so');
  const before=w.current(),original=before.data.invoices[0],originalReceipt=Receipt.rows(before.data).find(r=>r.invoiceId===original.id),icv=w.zatca.db.one('SELECT MAX(icv) AS n FROM zatca_documents').n;
  assert.equal(original.fulfillment[0].qty,3);assert.equal(original.fulfillment[0].stockCost,100);assert.equal(before.data.stockMoves.length,2);
  const first=returnRequest(bulk,0,'FULL-DELIVERY-INSPECT-1');
  const forged=structuredClone(before.data);forged.invoices.push({...original,id:'OTHER-LEGACY-INVOICE',no:'OTHER-LEGACY-NO',fulfillment:[]});
  assert.throws(()=>StockReturn.plan(forged,first),/Complete exclusively invoiced physical delivery/);
  forged.invoices[1]={id:'OTHER-DIRECT-REFERENCE',stockMoveIds:['MV2']};assert.throws(()=>StockReturn.plan(forged,first),/Complete exclusively invoiced physical delivery/);
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,{...first,allocations:[{...first.allocations[0],quantity:'3'}]},actor,auth,w,user),/exceeds/);
  fsStorage.failChunk=true;assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,first,actor,auth,w,user),/injected storage failure/);assert.equal(w.current().meta.rev,before.meta.rev);
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,first,actor,{...auth,failAfterCommit:true},w,user),/Injected crash/);
  const after=w.current();assert.equal(after.meta.rev,before.meta.rev+1);
  const retries=await Promise.all(Array.from({length:100},async()=>{await new Promise(r=>setImmediate(r));return ReturnPosting.applyWorker(w.zatca,environment,first,actor,auth,w,user);}));
  assert.ok(retries.every(r=>r.status==='LOCAL_TEST_RETURN_ALREADY_POSTED'));assert.equal(w.current().meta.rev,after.meta.rev);
  for(const [i,n] of [[0,2],[1,3]])ReturnPosting.applyWorker(w.zatca,environment,returnRequest(bulk,i,'FULL-DELIVERY-INSPECT-'+n),actor,auth,w,user);
  const final=w.current().data,returns=ReturnRecords.rows(final);assert.deepEqual(returns.map(r=>r.plan.totalCost),['33.33','33.34','33.33']);
  assert.equal(final.stockMoves.reduce((sum,m)=>sum+m.qty,0),3);assert.equal(final.stockMoves.reduce((sum,m)=>sum+m.value,0),100);
  assert.equal(w.zatca.db.one('SELECT MAX(icv) AS n FROM zatca_documents').n,icv);assert.equal(Receipt.hash(final.invoices),Receipt.hash(before.data.invoices));assert.equal(Receipt.hash(Receipt.noteRows(final)),Receipt.hash(Receipt.noteRows(before.data)));
  assert.equal(Receipt.hash(final.stockDocs),Receipt.hash(before.data.stockDocs));assert.equal(Receipt.hash(final.deliveryNotes),Receipt.hash(before.data.deliveryNotes));
  Receipt.confirmLinked(final,originalReceipt);ReturnPosting.verifyLinks(w.zatca,final,w.current().meta.rev);
  const costs=final.journal.filter(j=>j.source==='FRET').flatMap(j=>j.lines);assert.equal(costs.reduce((n,l)=>n+Math.round(l.debit*100),0),10000);assert.equal(costs.reduce((n,l)=>n+Math.round(l.credit*100),0),10000);
  console.log('PASS exclusive linked delivery returns: exact historical 100 cost, 100 idempotent retries, physical stock restored, no original physical document alteration or fiscal chain mutation.');
 }finally{fsStorage.close();}
 // Two separately confirmed, fully billed delivery notes can both belong
 // exclusively to one invoice. Preserve each source lot/cost and the note
 // cap, even when another receipt returns a different source document.
 const multiDelivery=structuredClone(fullDelivery);
 multiDelivery.stockMoves=[multiDelivery.stockMoves[0],{...multiDelivery.stockMoves[1],qty:-1,value:-33.33},{...multiDelivery.stockMoves[1],id:'MV3',seq:3,qty:-2,value:-66.67,src:'DN:SD2'}];multiDelivery.stockSeq=3;
 multiDelivery.deliveryNotes=[{...multiDelivery.deliveryNotes[0],rows:[{soLineId:'L-M',qty:1}]},{...multiDelivery.deliveryNotes[0],id:'DN2',physicalId:'SD2',rows:[{soLineId:'L-M',qty:2}]}];
 multiDelivery.stockDocs=[{...multiDelivery.stockDocs[0],value:33.33,lines:[{...multiDelivery.stockDocs[0].lines[0],orderQty:1,qty:1,value:33.33,moves:['MV2']}]},{...multiDelivery.stockDocs[0],id:'SD2',sourceId:'DN2',value:66.67,lines:[{...multiDelivery.stockDocs[0].lines[0],orderQty:2,qty:2,value:66.67,moves:['MV3']}]}];
 multiDelivery.invoiceDrafts[0].dnIds=['DN1','DN2'];
 const multiStorage=sqliteStorage(join(folder,'multiple-exclusive-delivery-return.sqlite'));
 try{
  const w=new ErpStore(multiStorage);w.commit(multiDelivery,w.current(),user,'isolated multiple physical delivery setup',{strict:true});
  const bulk=await setupBulk(w.zatca,()=>w.current(),id=>posting.applyWorker(w.zatca,environment,id,actor,auth,w,user),'so');
  const before=w.current().data,original=before.invoices[0];assert.equal(original.fulfillment.length,2);assert.deepEqual(original.fulfillment.map(a=>a.stockCost),[33.33,66.67]);
  const first=returnRequest(bulk,0,'MULTI-DN-INSPECT-1');first.allocations.push({...first.allocations[0],movementId:'MV3'});
  const result=ReturnPosting.applyWorker(w.zatca,environment,first,actor,auth,w,user);assert.equal(result.status,'LOCAL_TEST_RETURN_POSTED');
  assert.equal(ReturnRecords.rows(w.current().data)[0].plan.totalCost,'66.67');
  const second=returnRequest(bulk,0,'MULTI-DN-EXCESS');second.allocations[0].movementId='MV3';
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,second,actor,auth,w,user),/exceeds/);
  second.noteId=bulk.notes[1];second.inspectionId='MULTI-DN-INSPECT-2';ReturnPosting.applyWorker(w.zatca,environment,second,actor,auth,w,user);
  const final=w.current().data;assert.deepEqual(ReturnRecords.rows(final).map(r=>r.plan.totalCost),['66.67','33.33']);assert.equal(final.stockMoves.reduce((sum,m)=>sum+m.qty,0),3);assert.equal(Math.round(final.stockMoves.reduce((sum,m)=>sum+m.value,0)*100),10000);
  assert.equal(Receipt.hash(final.stockDocs),Receipt.hash(before.stockDocs));ReturnPosting.verifyLinks(w.zatca,final,w.current().meta.rev);
  console.log('PASS full multi-delivery receipt, per-source cumulative cost and cross-delivery quantity credit cap.');
 }finally{multiStorage.close();}
 // Node JSON-pointer and fiscal SQLite recovery for a linked delivery is
 // bound to the same immutable physical document, accounting receipt and
 // encrypted recovery checkpoint as the Worker implementation.
 const linkedDir=join(folder,'node-linked-return');mkdirSync(linkedDir);
 const linkedDbFile=join(linkedDir,'zatca-fiscal.sqlite');let linkedSql=adapter(linkedDbFile);
 try{
  State.commit(linkedDir,fullDelivery,{rev:0},user,'isolated Node linked full delivery setup',{strict:true});
  let fiscal=new storage.FiscalStore(linkedSql);const read=()=>State.loadState(linkedDir);
  const bulk=await setupBulk(fiscal,read,id=>posting.applyNode(fiscal,environment,id,actor,auth,linkedDir,user),'so');
  const input=returnRequest(bulk,0,'NODE-LINKED-INSPECT-1');
  assert.throws(()=>ReturnPosting.applyNode(fiscal,environment,input,actor,{...auth,failAfterCommit:true},linkedDir,user),/Injected crash/);
  const saved=read();linkedSql.db.close();linkedSql=adapter(linkedDbFile);fiscal=new storage.FiscalStore(linkedSql);
  assert.equal(ReturnPosting.applyNode(fiscal,environment,input,actor,auth,linkedDir,user).status,'LOCAL_TEST_RETURN_ALREADY_POSTED');assert.equal(read().meta.rev,saved.meta.rev);
  const options={isolatedTest:true,canonicalHash:invoiceHash},key=randomBytes(32),file=join(folder,'linked-return.backup'),dest=join(folder,'linked-return-restored');
  const exported=await exportBackup({store:fiscal,db:linkedSql.db,erpDirectory:linkedDir,output:file,key,options});const recovered=restoreBackup({file,destination:dest,trustedAnchor:exported.anchor,key,options});assert.equal(recovered.erpRevision,saved.meta.rev);
  const restored=State.loadState(dest);assert.deepEqual(restored.data.stockDocs,saved.data.stockDocs);assert.deepEqual(restored.data.stockMoves,saved.data.stockMoves);assert.deepEqual(ReturnRecords.rows(restored.data),ReturnRecords.rows(saved.data));
  const rdb=new DatabaseSync(join(dest,'zatca-fiscal.sqlite'));try{const restoredStore=new storage.FiscalStore(sqliteAdapter(rdb));assert.equal(ReturnPosting.applyNode(restoredStore,environment,input,actor,auth,dest,user).status,'LOCAL_TEST_RETURN_ALREADY_POSTED');assert.equal(State.loadState(dest).meta.rev,saved.meta.rev);}finally{rdb.close();}
  console.log('PASS verified Node linked return pointer/SQLite restart and encrypted backup recovery without repeated movement.');
 }finally{linkedSql.db.close();}
 // Full exclusive linked serialized delivery: the original serial ownership
 // is established by the complete billed physical source, not an assumed
 // invoice movement. Return only one specified serial, then independently
 // resell/credit/return it without changing either original receipt.
 const linkedSerial=structuredClone(fullDelivery);
 linkedSerial.items[0].trackSerial=true;linkedSerial.stockLots[0].unitCost=80;
 linkedSerial.stockMoves[0]={...linkedSerial.stockMoves[0],qty:2,value:160,unitCost:80};
 linkedSerial.stockMoves[1]={...linkedSerial.stockMoves[1],qty:-2,value:-160,unitCost:80,serialIds:['SERIAL1','SERIAL2'],serials:['SYNTHETIC-1','SYNTHETIC-2']};
 linkedSerial.stockSerials=[{...stockData.stockSerials[0],status:'out',moveOutId:'MV2'},{...stockData.stockSerials[0],id:'SERIAL2',serial:'SYNTHETIC-2',status:'out',moveOutId:'MV2'}];
 linkedSerial.salesOrders[0].lines[0].qty=2;linkedSerial.deliveryNotes[0].rows[0].qty=2;
 Object.assign(linkedSerial.stockDocs[0],{value:160});Object.assign(linkedSerial.stockDocs[0].lines[0],{orderQty:2,qty:2,value:160});linkedSerial.invoiceDrafts[0].qtys['L-M']=2;
 const linkedSerialStorage=sqliteStorage(join(folder,'exclusive-linked-serial-return.sqlite'));
 try{
  const w=new ErpStore(linkedSerialStorage);w.commit(linkedSerial,w.current(),user,'isolated complete serialized physical delivery setup',{strict:true});
  const bulk=await setupBulk(w.zatca,()=>w.current(),id=>posting.applyWorker(w.zatca,environment,id,actor,auth,w,user),'so',[1]);
  const before=w.current(),original=before.data.invoices[0],initialMarker=Receipt.rows(before.data).find(r=>r.invoiceId===original.id),sourceHash=Receipt.hash(bulk.move),initialIcv=w.zatca.db.one('SELECT MAX(icv) AS n FROM zatca_documents').n;
  const input=returnRequest(bulk,0,'LINKED-SERIAL-INSPECT-1');input.allocations[0].serialIds=['SERIAL2'];
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,{...input,allocations:[{...input.allocations[0],serialIds:['NOT-ISSUED']}]},actor,auth,w,user),/serial/);
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,{...input,allocations:[{...input.allocations[0],quantity:'2',serialIds:['SERIAL1','SERIAL2']}]},actor,auth,w,user),/exceeds/);
  assert.equal(w.current().meta.rev,before.meta.rev);
  assert.throws(()=>ReturnPosting.applyWorker(w.zatca,environment,input,actor,{...auth,failAfterCommit:true},w,user),/Injected crash/);
  const after=w.current(),record=ReturnRecords.rows(after.data)[0];assert.equal(record.plan.totalCost,'80.00');assert.equal(record.serialRefs[0].sourceMovementId,'MV2');
  assert.equal(after.data.stockSerials.find(s=>s.id==='SERIAL1').status,'out');assert.equal(after.data.stockSerials.find(s=>s.id==='SERIAL2').status,'in');
  assert.equal(Receipt.stockEvidence(after.data,original),initialMarker.stockEvidenceHash);assert.equal(Receipt.hash(after.data.stockMoves.find(m=>m.id==='MV2')),sourceHash);
  assert.equal(w.zatca.db.one('SELECT MAX(icv) AS n FROM zatca_documents').n,initialIcv);
  assert.equal(ReturnPosting.applyWorker(w.zatca,environment,input,actor,auth,w,user).status,'LOCAL_TEST_RETURN_ALREADY_POSTED');
  const resaleData=structuredClone(after.data);resaleData.directInvoiceDrafts.push({...stockData.directInvoiceDrafts[0],id:'draft2',no:'DR-LINK-RESALE'});
  w.commit(resaleData,after,user,'isolated direct resale after verified linked serial return');
  const resaleSource=preflight.prepare(w.current().data,'direct','draft2',w.current().meta.rev).snapshot;
  const resale=await localIssuer(w.zatca,schemas)({environment,egsId,businessId:'draft2',snapshot:{...resaleSource,businessNumber:'TEST-LINKED-SERIAL-RESALE'},linkedReservation:{data:w.current().data,revision:w.current().meta.rev,kind:'direct',isolatedTest:true}},actor);
  markClear(w.zatca,resale.id,resaleSource);posting.prepare(w.zatca,environment,resale.id,w.current(),actor,auth);posting.applyWorker(w.zatca,environment,resale.id,actor,auth,w,user);
  const resold=w.current().data,resaleInvoice=resold.invoices.at(-1),resaleMove=resold.stockMoves.find(m=>m.id===resaleInvoice.stockMoveIds[0]);
  assert.deepEqual(resaleMove.serialIds,['SERIAL2']);assert.equal(resaleMove.value,-80);assert.equal(Receipt.confirmLinked(resold,initialMarker),true);
  const resaleOriginal=JSON.parse(w.zatca.db.one('SELECT snapshot_json FROM zatca_documents WHERE id=?',resale.id).snapshot_json),snapshot={...resaleOriginal,documentType:'381',businessNumber:'TEST-LINKED-SECOND-CREDIT',originalNumber:resaleOriginal.businessNumber,correctionReason:'Synthetic inspected resale return',paymentMeans:'30'};delete snapshot.fulfillmentReservationHash;
  const credit=await localIssuer(w.zatca,schemas)({environment,egsId,businessId:'TEST-LINKED-SECOND-CREDIT',originalId:resale.id,snapshot,linkedReservation:{note:true,data:w.current().data,revision:w.current().meta.rev,accountingDate:date,isolatedTest:true,allocations:[{originalLineIndex:0,basis:'quantity'}]}},actor);
  markClear(w.zatca,credit.id,resaleOriginal);posting.prepare(w.zatca,environment,credit.id,w.current(),actor,auth);posting.applyWorker(w.zatca,environment,credit.id,actor,auth,w,user);
  const second={noteId:Receipt.noteRows(w.current().data).at(-1).id,returnDate:date,inspectionId:'LINKED-SERIAL-INSPECT-2',allocations:[{movementId:resaleMove.id,warehouseId:'WH1',quantity:'1',inspected:true,condition:'resalable',serialIds:['SERIAL2']}]};
  ReturnPosting.applyWorker(w.zatca,environment,second,actor,auth,w,user);
  const final=w.current();assert.equal(final.data.stockSerials.find(s=>s.id==='SERIAL1').status,'out');assert.equal(final.data.stockSerials.find(s=>s.id==='SERIAL2').status,'in');
  assert.equal(final.data.stockMoves.reduce((n,m)=>n+m.qty,0),1);assert.equal(final.data.stockMoves.reduce((n,m)=>n+Math.round(m.value*100),0),8000);
  assert.equal(Receipt.hash(final.data.stockDocs),Receipt.hash(before.data.stockDocs));assert.equal(Receipt.hash(final.data.stockMoves.find(m=>m.id==='MV2')),sourceHash);
  for(const marker of Receipt.rows(final.data))assert.equal(Receipt.confirmLinked(final.data,marker),true);
  ReturnPosting.verifyLinks(w.zatca,final.data,final.meta.rev);assert.equal(Recovery.checkpoint(w.zatca,final,{isolatedTest:true,canonicalHash:invoiceHash}).erpRevision,final.meta.rev);
  const illicit=structuredClone(final.data);illicit.stockMoves.push({...illicit.stockMoves.at(-1),id:'FORGED-LINKED-SERIAL',src:'MANUAL',ref:'MANUAL',seq:++illicit.stockSeq});assert.throws(()=>w.commit(illicit,final,user,'unauthorized linked serial movement'),/Fiscal stock evidence/);
  console.log('PASS exclusive linked serialized delivery return, direct resale and second inspected receipt, exact historical serial ownership and original fiscal evidence.');
 }finally{linkedSerialStorage.close();}
 const linkedSerialDir=join(folder,'node-linked-serial-return');mkdirSync(linkedSerialDir);
 const linkedSerialDbFile=join(linkedSerialDir,'zatca-fiscal.sqlite');let linkedSerialSql=adapter(linkedSerialDbFile);
 try{
  State.commit(linkedSerialDir,linkedSerial,{rev:0},user,'isolated Node fully billed linked serial setup',{strict:true});
  let fiscal=new storage.FiscalStore(linkedSerialSql);const read=()=>State.loadState(linkedSerialDir);
  const bulk=await setupBulk(fiscal,read,id=>posting.applyNode(fiscal,environment,id,actor,auth,linkedSerialDir,user),'so',[1]);
  const input=returnRequest(bulk,0,'NODE-LINKED-SERIAL-INSPECT');input.allocations[0].serialIds=['SERIAL2'];
  assert.throws(()=>ReturnPosting.applyNode(fiscal,environment,input,actor,{...auth,failAfterCommit:true},linkedSerialDir,user),/Injected crash/);
  const saved=read();linkedSerialSql.db.close();linkedSerialSql=adapter(linkedSerialDbFile);fiscal=new storage.FiscalStore(linkedSerialSql);
  assert.equal(ReturnPosting.applyNode(fiscal,environment,input,actor,auth,linkedSerialDir,user).status,'LOCAL_TEST_RETURN_ALREADY_POSTED');
  const options={isolatedTest:true,canonicalHash:invoiceHash},key=randomBytes(32),file=join(folder,'linked-serial-return.backup'),dest=join(folder,'linked-serial-return-restored');
  const exported=await exportBackup({store:fiscal,db:linkedSerialSql.db,erpDirectory:linkedSerialDir,output:file,key,options});const recovered=restoreBackup({file,destination:dest,trustedAnchor:exported.anchor,key,options});assert.equal(recovered.erpRevision,saved.meta.rev);
  const restored=State.loadState(dest);assert.deepEqual(restored.data.stockSerials,saved.data.stockSerials);assert.deepEqual(restored.data.stockDocs,saved.data.stockDocs);assert.deepEqual(ReturnRecords.rows(restored.data),ReturnRecords.rows(saved.data));
  const rdb=new DatabaseSync(join(dest,'zatca-fiscal.sqlite'));try{const restoredStore=new storage.FiscalStore(sqliteAdapter(rdb));assert.equal(ReturnPosting.applyNode(restoredStore,environment,input,actor,auth,dest,user).status,'LOCAL_TEST_RETURN_ALREADY_POSTED');assert.equal(State.loadState(dest).meta.rev,saved.meta.rev);}finally{rdb.close();}
  console.log('PASS Node linked serialized return pointer/SQLite restart and encrypted recovery preserve exact serial and original physical receipt.');
 }finally{linkedSerialSql.db.close();}
 console.log('PASS actual isolated Node JSON pointer + fiscal SQLite restart reconciliation, DO SQLite atomic rollback, 100 overlapping scheduled posting retries each, immutable server receipt, balanced 97,750 / retention, NO official clearance or production posting.');
}finally{try{sql?.db.close()}catch{}workerStorage?.close();rmSync(folder,{recursive:true,force:true});}
