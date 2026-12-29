import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import State from '../server/state.js';
import Receipt from '../server/zatca-posting-receipt.js';
import {FiscalStore,INITIAL_PIH} from '../server/zatca-store.js';
import Advance from '../server/zatca-advance-reservation.js';
import Recognition from '../server/zatca-local-advance-recognition.js';
import Record from '../server/zatca-advance-recognition-record.js';
import Settlement from '../server/zatca-advance-settlement-record.js';
import Reports from '../public/js/fiscal-note-report.js';
import Recovery from '../server/zatca-recovery-checkpoint.js';
import {exportBackup,restoreBackup,sqliteAdapter} from '../server/zatca-local-recovery-backup.mjs';
import {invoiceHash} from '../server/zatca-hash-node.mjs';
import {rehearse386Copy,rehearseBound386NodeCopy,restoreBoundStageBackup} from '../tools/zatca/local-386-migration-rehearsal.mjs';
import {openBound386Stage} from '../tools/zatca/local-bound-386.mjs';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {DOMParser} from '@xmldom/xmldom';
import UBL from '../server/zatca-ubl.js';
import Returned from '../server/zatca-returned-artifact.js';
import {sqliteStorage} from './free-sqlite-adapter.mjs';
import {ErpStore} from '../worker/engine.mjs';
process.env.NODE_ENV='test';
const folder=mkdtempSync(join(tmpdir(),'sumou-advance-tax-point-')),env='sandbox',user={role:'admin',username:'synthetic',name:'Synthetic administrator'},actor=user.username,auth={isolatedTest:true},options={isolatedTest:true,canonicalHash:invoiceHash};
const classification={kind:'ORDINARY_PRIVATE_DOMESTIC_ONE_OFF_CONSIDERATION',vatBasis:'invoice',refundableDeposit:false,continuousSupply:false,governmentContract:false,previousTaxInvoice:false,supplyPerformedAtReceipt:false,contractReference:'SYNTHETIC-PRIVATE-CONTRACT'};
const fixture=()=>{
 const data=JSON.parse(readFileSync(new URL('../seed/empty-company.json',import.meta.url),'utf8'));
 const profile={street:'Synthetic street',building:'1234',district:'District',postal:'34425',country:'SA',idScheme:'CRN',idNumber:'1234567890'};
 data.fyStart='2026-01-01';data.settings.vatRate=15;data.company={...data.company,nameAr:'شركة اختبار',vatNo:'300000000000003',city:'الخبر',zatcaProfile:profile};
 data.customers=[{id:'C1',name:'Synthetic buyer',vatNo:'300000000000013',city:'الخبر',active:true,zatcaProfile:{...profile,idNumber:'9876543210',vatRegistered:'yes'}}];
 if(!data.coa.some(a=>a.code==='2290'))data.coa.push({code:'2290',name:'Customer advance',type:'liability'});
 data.directInvoiceDrafts=[{id:'D1',no:'D1',date:'2026-12-28',customerId:'C1',lines:[{desc:'One-off synthetic service',qty:1,price:1000,cat:'S',unit:'PCS',account:'4100'}],retPct:0,status:'draft',zatcaDraft:{transaction:'standard',supplyDate:'2026-12-28'}}];
 data.payments=[];for(const [i,date] of ['2026-11-29','2026-11-30'].entries()){
  const id='RCPT-'+(i+1);data.payments.push({id,no:id,kind:'in',date,partnerId:'C1',amount:115,account:'1100',journal:'BANK',jeId:id,allocations:[],advance:115});data.journal.push({id,date,source:'RCPT',journal:'BANK',memo:'Synthetic unallocated receipt',lines:[{account:'1100',debit:115,credit:0},{account:'2290',partner:'C1',debit:0,credit:115}]});}
 return data;
};
const registerInput=(i,rev)=>({draftId:'D1',receiptId:'RCPT-'+i,taxable:'100.00',vat:'15.00',classification,expectedRevision:rev});
const ledger=(data,account)=>data.journal.flatMap(j=>j.lines).filter(l=>l.account===account).reduce((n,l)=>n+Math.round((l.debit-l.credit)*100),0);
const noFiscal=store=>{assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_documents').n,0);assert.ok(store.db.rows('SELECT * FROM zatca_document_sequences').every(s=>s.icv===0&&s.last_hash===INITIAL_PIH));};
const unit=store=>store.registerUnit({environment:env,egsId:'ADV-TEST',serial:'SYNTHETIC'},actor);
const openDb=file=>{const db=new DatabaseSync(file);db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL');return db;};
try{
 const ws=sqliteStorage(join(folder,'worker.sqlite'));
 try{
  const w=new ErpStore(ws);w.commit(fixture(),w.current(),user,'isolated taxable advance receipts',{strict:true});unit(w.zatca);const before=w.current();
  const a=Advance.registerWorker(w.zatca,env,registerInput(1,before.meta.rev),actor,auth,w,user),b=Advance.registerWorker(w.zatca,env,registerInput(2,before.meta.rev),actor,auth,w,user);
  assert.throws(()=>Recognition.prepareWorker(w.zatca,'production',a.sourceId,actor,auth,w,user),/live posting disabled/);
  const conflict=Advance.registerWorker(w.zatca,'simulation',registerInput(1,before.meta.rev),actor,auth,w,user);assert.throws(()=>Recognition.prepareWorker(w.zatca,env,a.sourceId,actor,auth,w,user),/other environment/);Advance.cancelSource(w.zatca,'simulation',{sourceId:conflict.sourceId,reason:'Synthetic conflict relinquished'},actor,auth,user);
  const prepared=Recognition.prepareWorker(w.zatca,env,a.sourceId,actor,auth,w,user);assert.equal(prepared.status,'LOCAL_ADVANCE_RECOGNITION_PREPARED');assert.equal(prepared.fiscalDocumentIssued,false);
  assert.throws(()=>Recognition.prepareWorker(w.zatca,env,b.sourceId,actor,auth,w,user),/earlier advance recognition/);
  assert.throws(()=>Advance.cancelSource(w.zatca,env,{sourceId:a.sourceId,reason:'Synthetic cancellation'},actor,auth,user),/cannot be cancelled/);
  assert.throws(()=>w.commit({...before.data,company:{...before.data.company,email:'other@example.invalid'}},before,user,'unrelated mutation during recognition'),/recovery/);
  assert.throws(()=>Recognition.applyWorker(w.zatca,env,a.sourceId,actor,{...auth,failInsideWorkerCommit:true},w,user),/Injected crash/);assert.equal(w.current().meta.rev,before.meta.rev);assert.equal(Record.rows(w.current().data).length,0);assert.equal(w.zatca.db.one('SELECT COUNT(*) AS n FROM zatca_advance_recognition_receipts').n,0);
  const attempts=await Promise.all(Array.from({length:100},()=>new Promise(resolve=>setImmediate(resolve)).then(()=>Recognition.applyWorker(w.zatca,env,a.sourceId,actor,auth,w,user))));assert.equal(attempts.filter(r=>r.status==='LOCAL_ADVANCE_RECOGNITION_POSTED').length,1);assert.equal(w.current().meta.rev,before.meta.rev+1);
  const first=w.current().data;assert.equal(ledger(first,'1100'),23000);assert.equal(ledger(first,'2290'),-21500);assert.equal(ledger(first,'2100'),-1500);assert.equal(ledger(first,'4100'),0);assert.equal(Receipt.hash(first.payments),Receipt.hash(before.data.payments));
  Recognition.prepareWorker(w.zatca,env,b.sourceId,actor,auth,w,user);Recognition.applyWorker(w.zatca,env,b.sourceId,actor,auth,w,user);
  // Nov VAT recognition can be closed, while December's final supply
  // remains open and uses verified historical tax-point evidence.
  const recognized=w.current(),locked=structuredClone(recognized.data);locked.settings.taxLock='2026-11-30';w.commit(locked,recognized,user,'close November VAT after verified isolated recognition');
  const final=w.current(),rows=Record.validate(final.data);assert.equal(rows.length,2);assert.equal(ledger(final.data,'1100'),23000);assert.equal(ledger(final.data,'2290'),-20000);assert.equal(ledger(final.data,'2100'),-3000);assert.equal(ledger(final.data,'4100'),0);
  const tamperedReport=structuredClone(final.data);tamperedReport.journal=tamperedReport.journal.filter(j=>j.id!==rows[0].journalId);assert.equal(Reports.advanceTaxRows(tamperedReport,'2026-11-01','2026-11-30').invalid.length,1);
  const tax=Reports.advanceTaxRows(final.data,'2026-11-01','2026-11-30');assert.equal(tax.invalid.length,0);assert.equal(tax.valid.reduce((n,r)=>n+r.byCat.S.taxable,0),200);assert.equal(tax.valid.reduce((n,r)=>n+r.byCat.S.vat,0),30);
  const lockedReceipt=structuredClone(final.data);lockedReceipt.payments[0].memo='attempt to alter closed recognized receipt';assert.throws(()=>w.commit(lockedReceipt,final,user,'alter locked receipt'),/recognition|advance|locked/i);
  const reserved=Advance.reserveWorker(w.zatca,env,{requestId:'AFTER-RECOGNITION',draftId:'D1',expectedRevision:final.meta.rev,allocations:[{sourceId:a.sourceId,taxable:'50.00',vat:'7.50'},{sourceId:b.sourceId,taxable:'100.00',vat:'15.00'}]},actor,auth,w,user);
  assert.equal(reserved.plan.currentSupplyVatNet,'127.50');assert.equal(reserved.plan.advanceApplied,'172.50');assert.equal(reserved.plan.remainingAdvanceLiability,'50.00');assert.equal(Receipt.hash(w.current().data),Receipt.hash(final.data));noFiscal(w.zatca);
  const altered=structuredClone(final.data);altered.journal.find(j=>j.id===rows[0].journalId).lines[0].debit=14;assert.throws(()=>w.commit(altered,final,user,'alter isolated recognized VAT'),/recognition|advance VAT/i);
  const reversed=structuredClone(final.data);reversed.journal.find(j=>j.id===rows[0].journalId).reversedBy='FAKE-REVERSE';assert.throws(()=>w.commit(reversed,final,user,'reverse recognized advance VAT'),/recognition|advance VAT/i);
  const forged=structuredClone(final.data);forged.fiscalAdvanceRecognitions.push({...rows[0],id:'FORGED-ADV-REC'});assert.throws(()=>w.commit(forged,final,user,'forge recognized VAT'),/recognition|server-owned/i);
  const diag=w.zatca.diagnostics().environments.find(e=>e.environment===env);assert.equal(diag.localAdvanceRecognized,2);assert.equal(diag.localAdvanceRecognitionPending,0);assert.equal(diag.documentCount,0);
  Recovery.checkpoint(w.zatca,w.current(),options);console.log('PASS actual Worker isolated recognition journal, 100 idempotent retries, atomic rollback, prior-period VAT30/200 basis, unchanged cash/revenue, reserved later settlement without posting or ICV.');
 }finally{ws.close();}
 // Exact zero rounded VAT retains tax-point basis without a zero journal.
 const tinyStorage=sqliteStorage(join(folder,'zero-rounding.sqlite'));
 try{const tiny=fixture();tiny.payments[0].amount=0.03;tiny.payments[0].advance=0.03;tiny.journal[0].lines[0].debit=0.03;tiny.journal[0].lines[1].credit=0.03;
  const w=new ErpStore(tinyStorage);w.commit(tiny,w.current(),user,'tiny isolated receipt',{strict:true});unit(w.zatca);const saved=w.current();const a=Advance.registerWorker(w.zatca,env,{...registerInput(1,1),taxable:'0.03',vat:'0.00'},actor,auth,w,user);
  const p=Recognition.prepareWorker(w.zatca,env,a.sourceId,actor,auth,w,user);assert.equal(p.journalId,null);Recognition.applyWorker(w.zatca,env,a.sourceId,actor,auth,w,user);
  assert.equal(w.current().data.journal.length,saved.data.journal.length);assert.equal(Record.rows(w.current().data)[0].vat,'0.00');const tax=Reports.advanceTaxRows(w.current().data,'2026-11-01','2026-11-30');assert.equal(tax.valid[0].byCat.S.taxable,0.03);assert.equal(tax.valid[0].byCat.S.vat,0);noFiscal(w.zatca);
 }finally{tinyStorage.close();}
 const dir=join(folder,'node');mkdirSync(dir);const nodeFixture=fixture();Object.assign(nodeFixture.payments[1],{account:'1000',journal:'CASH'});Object.assign(nodeFixture.journal[1],{journal:'CASH'});nodeFixture.journal[1].lines[0].account='1000';State.commit(dir,nodeFixture,{rev:0},user,'isolated Node taxable advances',{strict:true});const filename=join(dir,'zatca-fiscal.sqlite');let db=openDb(filename),store=new FiscalStore(sqliteAdapter(db));unit(store);store.registerUnit({environment:env,egsId:'ADV-ALT',serial:'SYNTHETIC-ALT'},actor);const read=()=>State.loadState(dir);
 try{
  const a=Advance.registerNode(store,env,registerInput(1,1),actor,auth,dir,user),b=Advance.registerNode(store,env,registerInput(2,1),actor,auth,dir,user);
  // Reconstruct the populated v10 baseline in the isolated fixture only.
  // Source classifications and a live reservation must survive v11 unchanged.
  Advance.reserveNode(store,env,{requestId:'V10-EXISTING-PLAN',draftId:'D1',expectedRevision:1,allocations:[{sourceId:a.sourceId,taxable:'50.00',vat:'7.50'}]},actor,auth,dir,user);
  const oldTables=store.db.rows("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'zatca_%' AND name<>'zatca_schema_version' AND name NOT LIKE 'zatca_advance_recognition_%' ORDER BY name").map(r=>r.name);
  const oldData=Object.fromEntries(oldTables.map(t=>[t,store.db.rows('SELECT * FROM '+t+' ORDER BY rowid')]));
  for(const r of store.db.rows("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE '%_v11'"))store.db.exec('DROP TRIGGER '+r.name);
  store.db.exec('DROP TABLE zatca_advance_recognition_receipts');store.db.exec('DROP TABLE zatca_advance_recognition_intents');
  store.db.exec('DROP TRIGGER zatca_schema_version_no_delete');store.db.exec('DELETE FROM zatca_schema_version WHERE version=11');
  store.db.exec("CREATE TRIGGER zatca_schema_version_no_delete BEFORE DELETE ON zatca_schema_version BEGIN SELECT RAISE(ABORT,'Immutable fiscal record'); END");
  db.close();db=openDb(filename);store=new FiscalStore(sqliteAdapter(db));assert.equal(store.diagnostics().schemaVersion,11);
  for(const t of oldTables)assert.deepEqual(store.db.rows('SELECT * FROM '+t+' ORDER BY rowid'),oldData[t],t);
  assert.deepEqual(store.db.rows('PRAGMA foreign_key_check'),[]);noFiscal(store);
  for(const t of ['zatca_advance_recognition_intents','zatca_advance_recognition_receipts'])assert.equal(store.db.one('SELECT COUNT(*) AS n FROM '+t).n,0);
  Recognition.prepareNode(store,env,a.sourceId,actor,auth,dir,user);assert.throws(()=>Recognition.applyNode(store,env,a.sourceId,actor,{...auth,failAfterNodeCommit:true},dir,user),/Injected crash/);
  const pointer=read();assert.equal(Record.rows(pointer.data).length,1);assert.throws(()=>Recovery.checkpoint(store,pointer,options),/recovery required/);
  db.close();db=openDb(filename);store=new FiscalStore(sqliteAdapter(db));assert.equal(Recognition.applyNode(store,env,a.sourceId,actor,auth,dir,user).status,'LOCAL_ADVANCE_RECOGNITION_ALREADY_POSTED');assert.equal(read().meta.rev,pointer.meta.rev);
  Recognition.prepareNode(store,env,b.sourceId,actor,auth,dir,user);Recognition.applyNode(store,env,b.sourceId,actor,auth,dir,user);noFiscal(store);
  db.exec('PRAGMA recursive_triggers=OFF');
  for(const t of ['zatca_advance_recognition_intents','zatca_advance_recognition_receipts']){
    const row=store.db.one('SELECT * FROM '+t+' LIMIT 1'),cols=Object.keys(row);
    assert.throws(()=>store.db.exec('INSERT OR REPLACE INTO '+t+' ('+cols.join(',')+') VALUES ('+cols.map(()=>'?').join(',')+')',...Object.values(row)),/replacement prohibited|already has a recognition intent/i);
  }
  // Canonical stage rehearsal on genuinely populated v11 advance state:
  // original classifications, active reservation, durable recognition SQL
  // intents/receipts and audit remain byte-identical; no source ICV consumed.
  const oldPlan=store.db.one("SELECT id FROM zatca_advance_reservations WHERE request_id='V10-EXISTING-PLAN'");
  Advance.cancelReservation(store,env,{reservationId:oldPlan.id,reason:'Isolated allocation change after migration proof'},actor,auth,user);
  const finalPlan=Advance.reserveNode(store,env,{requestId:'BOUND-FINAL',draftId:'D1',expectedRevision:read().meta.rev,allocations:[{sourceId:a.sourceId,taxable:'50.00',vat:'7.50'},{sourceId:b.sourceId,taxable:'100.00',vat:'15.00'}]},actor,auth,dir,user);
  const stage=rehearseBound386NodeCopy(db,{isolatedTest:true,erpDirectory:dir});try{
   const tables=['zatca_advance_sources','zatca_advance_reservations','zatca_advance_allocations','zatca_advance_recognition_intents','zatca_advance_recognition_receipts'];
   for(const table of tables){const old=store.db.rows('SELECT * FROM '+table+' ORDER BY rowid');assert.ok(old.length,table);assert.deepEqual(stage.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all(),old,table);}
   assert.equal(stage.db.prepare('SELECT MAX(version) AS n FROM zatca_schema_version').get().n,12);
   assert.equal(store.diagnostics().schemaVersion,11);noFiscal(store);
   const schemaDir=process.env.ZATCA_UBL_XSD_DIR||resolve('generated/zatca-runtime/schemas');
   const unbound=rehearse386Copy(db,{isolatedTest:true});try{assert.throws(()=>openBound386Stage(unbound,{isolatedTest:true,schemaDir}),/Verified isolated/);}finally{unbound.db.close();}
   assert.throws(()=>openBound386Stage({...stage},{isolatedTest:true,schemaDir}),/Verified isolated/);
   const bound=openBound386Stage(stage,{isolatedTest:true,schemaDir}),savedERP=read(),beforeERP=Receipt.hash(savedERP);
   const issue=(sourceId,extra={},erp=savedERP)=>bound.issue({environment:env,egsId:'ADV-TEST',sourceId,...extra},erp,actor);
   assert.throws(()=>issue(a.sourceId,{environment:'production'}),/Isolated/);
   assert.throws(()=>issue(a.sourceId,{environment:'simulation'}),/scope/);
   const invalid=structuredClone(savedERP);invalid.data.journal=invalid.data.journal.filter(j=>j.id!==Record.rows(invalid.data)[0].journalId);
   assert.throws(()=>issue(a.sourceId,{},invalid),/recognition|journal|checkpoint/i);
   const stale=structuredClone(savedERP);stale.meta.rev--;assert.throws(()=>issue(a.sourceId,{},stale),/checkpoint/);
   const concurrent=await Promise.allSettled(Array.from({length:100},(_,i)=>new Promise(done=>setImmediate(done)).then(()=>issue(a.sourceId,i?{egsId:'ADV-ALT'}:{}))));assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);assert.equal(concurrent.filter(x=>x.status==='rejected'&&/already exists/.test(x.reason.message)).length,99);const first=concurrent[0].value;assert.equal(stage.db.prepare("SELECT icv FROM zatca_document_sequences WHERE egs_id='ADV-ALT'").get().icv,0);assert.equal(first.icv,1);assert.equal(first.officialClearanceVerified,false);assert.equal(first.accountingReposted,false);
   const original=stage.db.prepare('SELECT * FROM zatca_documents WHERE id=?').get(first.id);
   assert.equal(original.document_type,'386');assert.equal(original.pih,INITIAL_PIH);
   const snap=JSON.parse(original.snapshot_json);assert.equal(snap.taxPoint,'2026-11-29');assert.equal(snap.plannedSupplyDate,'2026-12-28');assert.ok(!Buffer.from(original.submitted_xml).toString('utf8').includes('ActualDeliveryDate'));assert.ok(!Buffer.from(original.submitted_xml).toString('utf8').includes('PaymentMeansCode'));assert.equal(snap.calculation.total,'115.00');assert.equal(snap.recognitionBinding.sourceId,a.sourceId);
   assert.equal(invoiceHash(Buffer.from(original.submitted_xml).toString('utf8')),first.invoiceHash);
   assert.throws(()=>issue(a.sourceId),/already exists/);
   assert.equal(bound.recordSynthetic(env,first.id,actor,'REJECTED').status,'REJECTED');
   const intervening=issue(b.sourceId);assert.equal(intervening.icv,2);const cashDoc=stage.db.prepare('SELECT submitted_xml FROM zatca_documents WHERE id=?').get(intervening.id);assert.match(Buffer.from(cashDoc.submitted_xml).toString('utf8'),/<cbc:PaymentMeansCode>10<\/cbc:PaymentMeansCode>/);
   assert.throws(()=>issue(a.sourceId),/latest rejected/);
   const corrected=issue(a.sourceId,{replacesId:first.id});assert.equal(corrected.icv,3);assert.notEqual(corrected.uuid,first.uuid);
   const chain=stage.db.prepare('SELECT id,icv,pih,invoice_hash,replaces_id FROM zatca_documents ORDER BY icv').all();assert.equal(chain[1].pih,chain[0].invoice_hash);assert.equal(chain[2].pih,chain[1].invoice_hash);assert.equal(chain[2].replaces_id,first.id);
   assert.equal(bound.recordSynthetic(env,corrected.id,actor,'UNKNOWN').status,'CLEARANCE_UNKNOWN');assert.throws(()=>issue(a.sourceId,{replacesId:corrected.id}),/uncertain/);
   assert.throws(()=>bound.recordSynthetic(env,intervening.id,actor,'CLEARED'),/Exact cleared XML/);
   stage.db.exec('PRAGMA recursive_triggers=OFF');
   const binding=stage.db.prepare('SELECT * FROM zatca_advance_document_bindings WHERE document_id=?').get(first.id);
   assert.throws(()=>stage.db.prepare('INSERT OR REPLACE INTO zatca_advance_document_bindings VALUES(?,?,?,?,?,?)').run(...Object.values(binding)),/replacement prohibited|scope/);
   assert.throws(()=>stage.db.prepare('UPDATE zatca_advance_document_bindings SET marker_hash=? WHERE document_id=?').run('fake',first.id),/Immutable/);
   // With the true chain tip, a deliberately unbound raw insertion
   // cannot advance the counter even when every ordinary column is valid.
   const forgedId=randomUUID(),forgedUUID=randomUUID(),last=stage.db.prepare('SELECT * FROM zatca_documents WHERE id=?').get(corrected.id),columns=Object.keys(last);
   stage.db.exec('BEGIN IMMEDIATE');try{
    const forged={...last,id:forgedId,uuid:forgedUUID,icv:4,pih:last.invoice_hash};
    stage.db.prepare('INSERT INTO zatca_documents ('+columns.join(',')+') VALUES ('+columns.map(()=>'?').join(',')+')').run(...Object.values(forged));
    assert.throws(()=>stage.db.prepare('INSERT INTO zatca_advance_document_bindings VALUES(?,?,?,?,?,?)').run(forgedId,binding.source_id,binding.source_hash,binding.plan_hash,'fake',binding.receipt_hash),/binding scope/);
    assert.throws(()=>stage.db.prepare("UPDATE zatca_document_sequences SET icv=4,last_hash=? WHERE egs_id='ADV-TEST'").run(forged.invoice_hash),/requires recognition binding/);
   }finally{stage.db.exec('ROLLBACK');}
   assert.equal(stage.db.prepare("SELECT icv FROM zatca_document_sequences WHERE egs_id='ADV-TEST'").get().icv,3);
   const finalIssue=(extra={})=>bound.issueFinal({environment:env,egsId:'ADV-TEST',reservationId:finalPlan.reservationId,...extra},savedERP,actor);
   assert.throws(()=>finalIssue(),/cleared advance/);
   const fixtureXML=id=>{
    const r=stage.db.prepare('SELECT * FROM zatca_documents WHERE id=?').get(id),snapshot=JSON.parse(r.snapshot_json),xml=Buffer.from(r.submitted_xml).toString('utf8');
    const date=new Date(r.issue_date+'T'+r.issue_time+'+03:00').toISOString().replace('.000Z','Z'),vals=[snapshot.seller.name,snapshot.seller.vatNo,date,snapshot.calculation.total,snapshot.calculation.vat,Buffer.from(r.invoice_hash,'base64'),Buffer.from('synthetic signature'),Buffer.from('synthetic public key')];
    const qr=Buffer.concat(vals.map((x,i)=>{const b=Buffer.isBuffer(x)?x:Buffer.from(x);return Buffer.concat([Buffer.from([i+1,b.length]),b]);})).toString('base64');
    const stamp='<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignatureValue>c3ludGhldGlj</ds:SignatureValue></ds:Signature></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>';
    const ref='<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">'+qr+'</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>';
    return Buffer.from(xml.replace('<cbc:ProfileID>',stamp+ref+'<cbc:ProfileID>'));
   };
   const wrong=fixtureXML(intervening.id);assert.throws(()=>bound.recordSynthetic(env,corrected.id,actor,'CLEARED',wrong,{reconcile:true}),/identity differs/);
   const correctedXML=fixtureXML(corrected.id);assert.throws(()=>Returned.inspect(correctedXML,stage.db.prepare('SELECT * FROM zatca_documents WHERE id=?').get(corrected.id),invoiceHash),/Not a supported/);
   assert.equal(bound.recordSynthetic(env,corrected.id,actor,'CLEARED',correctedXML,{reconcile:true}).officialClearanceVerified,false);
   assert.throws(()=>finalIssue(),/cleared advance/);
   assert.equal(bound.recordSynthetic(env,intervening.id,actor,'CLEARED',wrong).status,'CLEARED');
   const finalConcurrent=await Promise.allSettled(Array.from({length:100},()=>new Promise(done=>setImmediate(done)).then(()=>finalIssue())));assert.equal(finalConcurrent.filter(x=>x.status==='fulfilled').length,1);assert.equal(finalConcurrent.filter(x=>x.status==='rejected'&&/already exists/.test(x.reason.message)).length,99);const finalDocument=finalConcurrent[0].value;assert.equal(finalDocument.icv,4);assert.equal(finalDocument.officialClearanceVerified,false);
   const finalRow=stage.db.prepare('SELECT * FROM zatca_documents WHERE id=?').get(finalDocument.id),finalSnap=JSON.parse(finalRow.snapshot_json),manifest=stage.db.prepare('SELECT * FROM zatca_final_advance_bindings WHERE document_id=?').get(finalDocument.id);
   assert.equal(finalRow.pih,corrected.invoiceHash);assert.equal(finalSnap.calculation.prepaid,'172.50');assert.equal(finalSnap.calculation.payable,'977.50');assert.equal(finalSnap.calculation.vat,'150.00');
   assert.equal(finalSnap.privateAllocations.length,2);assert.equal(JSON.parse(manifest.manifest_json).length,2);
   const root=new DOMParser().parseFromString(Buffer.from(finalRow.submitted_xml).toString('utf8'),'application/xml').documentElement;
   const refIds=Array.from(root.getElementsByTagNameNS(UBL.NS.cac,'DocumentReference')).map(x=>x.getElementsByTagNameNS(UBL.NS.cbc,'ID')[0].textContent);
   assert.deepEqual(refIds.sort(),[corrected,intervening].map(x=>stage.db.prepare('SELECT business_number FROM zatca_documents WHERE id=?').get(x.id).business_number).sort());
   assert.throws(()=>finalIssue(),/already exists/);
   assert.throws(()=>stage.db.prepare('INSERT INTO zatca_advance_reservation_cancellations VALUES(?,?,?,?)').run(finalPlan.reservationId,'bad cancellation',new Date().toISOString(),actor),/reconciliation/);
   assert.equal(bound.recordFinalSynthetic(env,finalDocument.id,actor,'REJECTED').status,'REJECTED');const finalCorrected=finalIssue({replacesId:finalDocument.id});assert.equal(finalCorrected.icv,5);
   assert.equal(bound.recordFinalSynthetic(env,finalCorrected.id,actor,'UNKNOWN').status,'CLEARANCE_UNKNOWN');assert.throws(()=>finalIssue({replacesId:finalCorrected.id}),/uncertain/);
   assert.equal(bound.recordFinalSynthetic(env,finalCorrected.id,actor,'CLEARED',fixtureXML(finalCorrected.id),{reconcile:true}).officialClearanceVerified,false);
   assert.throws(()=>stage.db.prepare('INSERT INTO zatca_posting_intents VALUES(?,?,?,?,?,?,?,?)').run(finalCorrected.id,'LOCAL_TEST_ONLY','fake',1,'fake','fake','{}',new Date().toISOString()),/separate settlement/);
   assert.equal(stage.db.prepare("SELECT accounting_state FROM zatca_document_state WHERE document_id=?").get(finalCorrected.id).accounting_state,'UNPOSTED');
   assert.equal(stage.db.prepare("SELECT COUNT(*) AS n FROM zatca_posting_receipts").get().n,0);
   let active=bound,activeStage=stage,recovered,accounting=bound.createAccountingClone(savedERP);try{
    assert.throws(()=>bound.createAccountingClone(savedERP),/Only one/);
    assert.throws(()=>bound.prepareSettlement(env,finalDocument.id,accounting,actor),/Cleared/);
    const intent=bound.prepareSettlement(env,finalCorrected.id,accounting,actor);
    assert.equal(intent.officialClearanceVerified,false);
    assert.throws(()=>stage.db.prepare('INSERT INTO zatca_final_advance_settlement_receipts VALUES(?,?,?,?,?,?)').run(finalCorrected.id,intent.planHash,savedERP.meta.rev+1,'forged','forged',new Date().toISOString()),/receipt differs/);
    assert.throws(()=>bound.applySettlement(env,finalCorrected.id,accounting,actor,{failAfterPointer:true}),/Injected failure/);
    const saved=State.loadState(accounting.directory);assert.equal(saved.meta.rev,savedERP.meta.rev+1);
    assert.equal(stage.db.prepare('SELECT COUNT(*) AS n FROM zatca_final_advance_settlement_receipts').get().n,0);
    // Actual independent process must recover a durable SQL backup and
    // exact ERP pointer, not reuse the original JavaScript capability.
    const recoveryKey=randomBytes(32),backupFile=join(folder,'bound-pending.enc'),nextBackup=join(folder,'bound-posted.enc');
    const backedUp=await bound.exportAccountingBackup(accounting,{key:recoveryKey,output:backupFile});
    const base=rehearseBound386NodeCopy(db,{isolatedTest:true,erpDirectory:dir});openBound386Stage(base,{isolatedTest:true,schemaDir});
    try{
     assert.throws(()=>restoreBoundStageBackup(base,{key:recoveryKey,file:backupFile,trustedAnchor:'f'.repeat(64)}),/trusted latest/);
     assert.throws(()=>restoreBoundStageBackup(base,{key:randomBytes(32),file:backupFile,trustedAnchor:backedUp.anchor}),/authentication failed/);
     const damaged=JSON.parse(readFileSync(backupFile,'utf8')),tag=Buffer.from(damaged.tag,'base64');tag[0]^=1;damaged.tag=tag.toString('base64');const tampered=join(folder,'bound-tampered.enc');writeFileSync(tampered,JSON.stringify(damaged));assert.throws(()=>restoreBoundStageBackup(base,{key:recoveryKey,file:tampered,trustedAnchor:backedUp.anchor}),/authentication failed/);
     const child=spawnSync(process.execPath,[resolve('tests/fixtures/zatca-bound-stage-recover.mjs')],{input:JSON.stringify({key:recoveryKey.toString('hex'),sourceFile:filename,sourceERP:dir,schemaDir,backupFile,trustedAnchor:backedUp.anchor,nextBackup,documentId:finalCorrected.id}),encoding:'utf8',timeout:60000});
     assert.equal(child.status,0,child.stderr);const outcome=JSON.parse(child.stdout.trim().split('\n').at(-1));assert.equal(outcome.status,'LOCAL_TEST_SETTLEMENT_ALREADY_POSTED');assert.equal(outcome.erpRevision,saved.meta.rev);assert.equal(outcome.officialClearanceVerified,false);
     assert.throws(()=>restoreBoundStageBackup(base,{key:recoveryKey,file:backupFile,trustedAnchor:outcome.anchor}),/trusted latest/);
     recovered=restoreBoundStageBackup(base,{key:recoveryKey,file:nextBackup,trustedAnchor:outcome.anchor});
     const reopened=openBound386Stage(recovered.stage,{isolatedTest:true,schemaDir}),restoredAccounting=reopened.recoveredAccountingClone();
     bound.closeAccountingClone(accounting);active=reopened;activeStage=recovered.stage;accounting=restoredAccounting;
    }finally{base.db.close();recoveryKey.fill(0);}
    console.log('PASS independent process restored encrypted v12 fiscal stage and exact pending ERP marker; finalized once, stale anchor and wrong key rejected.');

    const post=await Promise.all(Array.from({length:100},()=>new Promise(done=>setImmediate(done)).then(()=>active.applySettlement(env,finalCorrected.id,accounting,actor))));
    assert.ok(post.every(x=>x.status==='LOCAL_TEST_SETTLEMENT_ALREADY_POSTED'));
    assert.equal(activeStage.db.prepare('SELECT COUNT(*) AS n FROM zatca_final_advance_settlement_receipts').get().n,1);
    assert.equal(activeStage.db.prepare('SELECT accounting_state FROM zatca_document_state WHERE document_id=?').get(finalCorrected.id).accounting_state,'POSTED');
    const state=State.loadState(accounting.directory);assert.equal(state.meta.rev,saved.meta.rev);assert.equal(state.data.invoices.length,1);
    const inv=state.data.invoices[0],rec=Settlement.validate(state.data)[0];assert.equal(inv.paidTrade,0);assert.equal(inv.payments.length,0);assert.equal(rec.appliedGross,'172.50');
    assert.equal(ledger(state.data,'1100')+ledger(state.data,'1000'),23000);assert.equal(ledger(state.data,'2290'),-5000);assert.equal(ledger(state.data,'2100'),-15750);assert.equal(ledger(state.data,'4100'),-100000);assert.equal(ledger(state.data,'1200'),97750);
    assert.equal(Reports.advanceApplied(state.data,inv),172.5);assert.equal(Reports.advanceApplied({...state.data,journal:undefined},inv),172.5);assert.equal(Reports.advanceApplied(state.data,inv,'2026-11-30'),0);
    const taxes=Reports.advanceTaxRows(state.data,'2026-12-01','2026-12-31');assert.equal(taxes.invalid.length,0);assert.equal(taxes.valid.length,1);assert.deepEqual(taxes.valid[0].byCat.S,{taxable:150,vat:22.5});assert.equal(taxes.valid[0].sign,-1);
    const mutated=structuredClone(state.data);mutated.journal.find(j=>j.id===rec.journalId).lines[0].debit=149;assert.throws(()=>State.commit(accounting.directory,mutated,state.meta,user,'mutate settlement'),/settlement journal/i);
    const removed=structuredClone(state.data);removed.fiscalAdvanceSettlements=[];assert.throws(()=>State.commit(accounting.directory,removed,state.meta,user,'remove settlement'),/cannot be removed/i);
    const forged=structuredClone(state.data);forged.fiscalAdvanceSettlements.push({...rec,id:'forged'});assert.throws(()=>State.commit(accounting.directory,forged,state.meta,user,'forge settlement'),/server-owned/i);
    assert.equal(State.loadState(accounting.directory).meta.rev,state.meta.rev);
    console.log('PASS separate actual isolated Node settlement: trade AR977.50, advance liability50, cumulative VAT157.50, cash230 unchanged, 100 idempotent recovery calls after ERP pointer.');
    const req=createRequire(import.meta.url),modulePath=req.resolve('../server/server');process.env.DATA_DIR=accounting.directory;process.env.SECURE_COOKIES='0';const {server:cloneServer}=req(modulePath);let cloneBrowser;
    await new Promise(done=>cloneServer.listen(0,'127.0.0.1',done));
    try{
     const {chromium}=req(process.env.PLAYWRIGHT_MODULE||'playwright');cloneBrowser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
     const page=await cloneBrowser.newPage({baseURL:'http://127.0.0.1:'+cloneServer.address().port,viewport:{width:1440,height:960}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
     const setup=await page.request.post('/api/setup',{headers:{'X-ERP':'1'},data:{username:'taxadmin',name:'Synthetic Admin',password:'Local-only-synthetic-password'}});assert.equal(setup.status(),200);await page.goto('/');await page.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&S?.fiscalAdvanceSettlements?.length===1,{},{timeout:20000});
     const ui=await page.evaluate(()=>{const t=taxDocumentTotals('2026-12-01','2026-12-31'),m=ERPReturnForm.model('2026-12-01','2026-12-31'),nov=ERPReturnForm.model('2026-11-01','2026-11-30'),i=S.invoices[0],calc=invCalc(i),all=SumouSoaLandscape.calculate(soaLandscapeData('cust','C1','all','2026-11-01','2026-12-31')),open=SumouSoaLandscape.calculate(soaLandscapeData('cust','C1','outstanding','','2026-12-31'));return {ar:calc.outTrade,paid:i.paidTrade,liability:partnerAdvanceAvailable('in','C1'),all:all.balance/100,open:open.balance/100,free:open.free/100,ledgerBalance:foPartyLedgerBalance('cust','C1','2026-12-31'),subledger:foPartySubledgerBalance('cust','C1','2026-12-31'),net:t.sales.S.taxable,vat:t.sales.S.vat,unclassified:t.unclassified,ledger:m.ledger,docNet:m.docNet,difference:m.difference,nov:nov.docNet,novDifference:nov.difference};});
     assert.deepEqual(ui,{ar:977.5,paid:0,liability:50,all:927.5,open:927.5,free:50,ledgerBalance:927.5,subledger:927.5,net:850,vat:127.5,unclassified:0,ledger:127.5,docNet:127.5,difference:0,nov:30,novDifference:0});assert.deepEqual(errors,[]);
     const data=await (await page.request.get('/api/data')).json();const edited=structuredClone(data.data.fiscalAdvanceSettlements);edited[0].allocatedVat='1.00';
     const patch=await page.request.patch('/api/data',{headers:{'X-ERP':'1'},data:{baseRev:data.rev,changes:{fiscalAdvanceSettlements:edited},remove:[]}});assert.notEqual(patch.status(),200);
     for(const [username,permissions,visible] of [['settlesales',{sales:'read'},true],['settlehr',{hr:'read'},false]]){const created=await page.request.post('/api/users',{headers:{'X-ERP':'1'},data:{username,name:username,password:'Local-only-synthetic-password',role:'custom',permissions}});assert.equal(created.status(),200);const ctx=await cloneBrowser.newContext({baseURL:'http://127.0.0.1:'+cloneServer.address().port});try{assert.equal((await ctx.request.post('/api/login',{headers:{'X-ERP':'1'},data:{username,password:'Local-only-synthetic-password'}})).status(),200);const projection=await (await ctx.request.get('/api/data')).json();assert.equal(Array.isArray(projection.data.fiscalAdvanceSettlements),visible);const write=await ctx.request.patch('/api/data',{headers:{'X-ERP':'1'},data:{baseRev:data.rev,changes:{fiscalAdvanceSettlements:edited},remove:[]}});assert.notEqual(write.status(),200);}finally{await ctx.close();}}
     assert.equal(State.loadState(accounting.directory).meta.rev,state.meta.rev);
     console.log('PASS authenticated actual Chromium final invoice outstanding AR977.50, free liability50, all/outstanding statements927.50, December VAT127.50 and taxable850, November VAT30, both ledger differences0.');
     // Exercise the real authenticated API, not just UI arithmetic. A valid
     // cash/journal link must not allocate beyond the settled trade amount.
     function paymentChange(cash,applied=cash){
      const n=structuredClone(data.data),i=n.invoices[0],id='SETTLEMENT-CASH-TEST',date='2026-12-29',excess=Math.round((cash-applied)*100)/100;
      const j={id,date,source:'RCPT',journal:'BANK',memo:'Synthetic final cash collection',lines:[{account:'1100',debit:cash,credit:0},{account:'1200',partner:i.customerId,debit:0,credit:applied},...(excess?[{account:'2290',partner:i.customerId,debit:0,credit:excess}]:[])]};
      i.paidTrade=applied;i.payments.push({date,amount:cash,applied,advance:excess,account:'1100',kind:'trade',paymentNo:id,jeId:id});n.payments.push({id,no:id,kind:'in',date,partnerId:i.customerId,amount:cash,account:'1100',journal:'BANK',jeId:id,allocations:[{docId:i.id,docNo:i.no,amount:applied,allocationKind:'trade'}],advance:excess,directInvoice:true});n.journal.push(j);
      return {baseRev:data.rev,changes:{invoices:n.invoices,payments:n.payments,journal:n.journal},remove:[]};
     }
     const over=await page.request.patch('/api/data',{headers:{'X-ERP':'1'},data:paymentChange(977.51)});assert.notEqual(over.status(),200);
     const excess=await page.request.patch('/api/data',{headers:{'X-ERP':'1'},data:paymentChange(977.51,977.50)});assert.notEqual(excess.status(),200);
     assert.equal(State.loadState(accounting.directory).meta.rev,state.meta.rev);
     const exact=await page.request.patch('/api/data',{headers:{'X-ERP':'1'},data:paymentChange(977.5)});assert.equal(exact.status(),200,await exact.text());
     const collected=State.loadState(accounting.directory);assert.equal(ledger(collected.data,'1200'),0);assert.equal(ledger(collected.data,'2290'),-5000);assert.equal(ledger(collected.data,'1100')+ledger(collected.data,'1000'),120750);assert.equal(collected.data.invoices[0].paidTrade,977.5);
     await page.reload();await page.waitForFunction(()=>S?.invoices?.[0]?.paidTrade===977.5);
     const afterPayment=await page.evaluate(()=>({out:invCalc(S.invoices[0]).out,party:foPartyLedgerBalance('cust','C1','2026-12-31'),subLedger:foPartySubledgerBalance('cust','C1','2026-12-31'),vt:ERPReturnForm.model('2026-12-01','2026-12-31').difference}));assert.deepEqual(afterPayment,{out:0,party:-50,subLedger:-50,vt:0});
     assert.equal(active.applySettlement(env,finalCorrected.id,accounting,actor).status,'LOCAL_TEST_SETTLEMENT_ALREADY_POSTED');
     const paidKey=randomBytes(32),paidFile=join(folder,'bound-paid.enc'),paidBackup=await active.exportAccountingBackup(accounting,{key:paidKey,output:paidFile});
     const paidBase=rehearseBound386NodeCopy(db,{isolatedTest:true,erpDirectory:dir});openBound386Stage(paidBase,{isolatedTest:true,schemaDir});let paidRestore,paidAPI,paidClone;
     try{
      assert.throws(()=>restoreBoundStageBackup(paidBase,{key:paidKey,file:nextBackup,trustedAnchor:paidBackup.anchor}),/trusted latest/);
      paidRestore=restoreBoundStageBackup(paidBase,{key:paidKey,file:paidFile,trustedAnchor:paidBackup.anchor});paidAPI=openBound386Stage(paidRestore.stage,{isolatedTest:true,schemaDir});paidClone=paidAPI.recoveredAccountingClone();
      const paid=State.loadState(paidClone.directory);assert.equal(Receipt.hash(paid),Receipt.hash(collected));assert.equal(paidAPI.applySettlement(env,finalCorrected.id,paidClone,actor).status,'LOCAL_TEST_SETTLEMENT_ALREADY_POSTED');assert.equal(State.loadState(paidClone.directory).meta.rev,collected.meta.rev);assert.equal(paidRestore.stage.db.prepare('SELECT COUNT(*) AS n FROM zatca_final_advance_settlement_receipts').get().n,1);
     }finally{if(paidAPI&&paidClone)paidAPI.closeAccountingClone(paidClone);paidRestore?.cleanup();paidBase.db.close();paidKey.fill(0);}
     console.log('PASS encrypted final-stage recovery preserves exact subsequent cash receipt and rejects stale pre-payment anchor.');

     console.log('PASS real API rejects 977.51 over-allocation and excess, accepts exact 977.50 cash receipt, AR zero, remaining advance liability50, no duplicate settlement.');

    }finally{await cloneBrowser?.close();await new Promise(done=>cloneServer.close(done));delete req.cache[modulePath];}

   }finally{active.closeAccountingClone(accounting);recovered?.cleanup();}

   assert.equal(Receipt.hash(read()),beforeERP);noFiscal(store);
   console.log('PASS structurally associated synthetic 386 returns and persisted final reservation: 172.50 prepaid, 977.50 payable, exact source XML references, rejection, uncertainty, and no ordinary accounting posting.');


   assert.deepEqual(stage.db.prepare('PRAGMA foreign_key_check').all(),[]);
   assert.equal(Receipt.hash(read()),beforeERP);noFiscal(store);
   console.log('PASS bound 386 isolated canonical issuance uses persisted advance recognition, exact source totals, rejection/intervening/correction chain, unknown blocks replacement, ERP and source unchanged.');

  }finally{stage.db.close();}
  const saved=read(),key=randomBytes(32),file=join(folder,'recognition.backup'),dest=join(folder,'restored');const exported=await exportBackup({store,db,erpDirectory:dir,output:file,key,options});const restored=restoreBackup({file,destination:dest,trustedAnchor:exported.anchor,key,options});assert.equal(restored.erpRevision,saved.meta.rev);assert.deepEqual(Record.rows(State.loadState(dest).data),Record.rows(saved.data));
  const rdb=openDb(join(dest,'zatca-fiscal.sqlite'));try{const s=new FiscalStore(sqliteAdapter(rdb));assert.equal(Recognition.applyNode(s,env,a.sourceId,actor,auth,dest,user).status,'LOCAL_ADVANCE_RECOGNITION_ALREADY_POSTED');assert.equal(State.loadState(dest).meta.rev,saved.meta.rev);}finally{rdb.close();}
  // Authenticated actual existing reporting code through Chromium on the
  // isolated ERP. The recognition is a local journal, never a tax invoice.
  process.env.DATA_DIR=dir;process.env.SECURE_COOKIES='0';const require=createRequire(import.meta.url);const {server}=require('../server/server');await new Promise(done=>server.listen(0,'127.0.0.1',done));let browser;
  try{
   const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const page=await browser.newPage({baseURL:'http://127.0.0.1:'+server.address().port,viewport:{width:1440,height:960}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
   const setup=await page.request.post('/api/setup',{headers:{'X-ERP':'1'},data:{username:'taxadmin',name:'Synthetic Admin',password:'Local-only-synthetic-password'}});assert.equal(setup.status(),200);await page.goto('/');await page.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&S?.fiscalAdvanceRecognitions?.length===2,{},{timeout:20000});
   const ui=await page.evaluate(()=>{const t=taxDocumentTotals('2026-11-01','2026-11-30'),m=ERPReturnForm.model('2026-11-01','2026-11-30'),ev=partyStatementEvents('cust','C1'),all=SumouSoaLandscape.calculate(soaLandscapeData('cust','C1','all','2026-11-01','2026-11-30')),open=SumouSoaLandscape.calculate(soaLandscapeData('cust','C1','outstanding','','2026-11-30'));return {all:all.balance/100,open:open.balance/100,ledgerBalance:foPartyLedgerBalance('cust','C1','2026-11-30'),subledger:foPartySubledgerBalance('cust','C1','2026-11-30'),net:t.sales.S.taxable,vat:t.sales.S.vat,unclassified:t.unclassified,ledger:m.ledger,docNet:m.docNet,difference:m.difference,statement:ev.reduce((n,e)=>n+e.debit-e.credit,0),recognized:ev.filter(e=>e.jeId&&e.desc.includes('Advance VAT')).length,invoices:S.invoices.length};});
   assert.deepEqual(ui,{all:-200,open:-200,ledgerBalance:-200,subledger:-200,net:200,vat:30,unclassified:0,ledger:30,docNet:30,difference:0,statement:-200,recognized:2,invoices:0});assert.deepEqual(errors,[]);
   const data=await (await page.request.get('/api/data')).json();const altered=structuredClone(data.data.fiscalAdvanceRecognitions);altered[0].vat='14.00';
   const patch=await page.request.patch('/api/data',{headers:{'X-ERP':'1'},data:{baseRev:data.rev,changes:{fiscalAdvanceRecognitions:altered},remove:[]}});assert.notEqual(patch.status(),200);
   const fakeJournal=structuredClone(data.data.journal);fakeJournal.push({...fakeJournal.at(-1),id:'ZADV-REC-FORGED'});
   const forged=await page.request.patch('/api/data',{headers:{'X-ERP':'1'},data:{baseRev:data.rev,changes:{journal:fakeJournal},remove:[]}});assert.notEqual(forged.status(),200);
   const cfg=[['localsales',{sales:'read'},true],['localhr',{hr:'read'},false]];
   for(const [username,permissions,visible] of cfg){const created=await page.request.post('/api/users',{headers:{'X-ERP':'1'},data:{username,name:username,password:'Local-only-synthetic-password',role:'custom',permissions}});assert.equal(created.status(),200);const ctx=await browser.newContext({baseURL:'http://127.0.0.1:'+server.address().port});try{const login=await ctx.request.post('/api/login',{headers:{'X-ERP':'1'},data:{username,password:'Local-only-synthetic-password'}});assert.equal(login.status(),200);const res=await (await ctx.request.get('/api/data')).json();assert.equal(Array.isArray(res.data.fiscalAdvanceRecognitions),visible);const edit=await ctx.request.patch('/api/data',{headers:{'X-ERP':'1'},data:{baseRev:data.rev,changes:{fiscalAdvanceRecognitions:altered},remove:[]}});assert.notEqual(edit.status(),200);}finally{await ctx.close();}}
   assert.equal(State.loadState(dir).meta.rev,data.rev);
  }finally{await browser?.close();await new Promise(done=>server.close(done));}
  console.log('PASS Node pointer/SQLite crash recovery and encrypted restore; authenticated Chromium VAT form 200 basis/30 VAT equals ledger, customer statement -200, no fiscal invoice or ICV.');
 }finally{db.close();}
}finally{rmSync(folder,{recursive:true,force:true});}
