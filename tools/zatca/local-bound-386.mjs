// Canonical advance issue rehearsal on the isolated v12 copy only. A
// real v11 ERP, direct DB handle, or fabricated stage cannot invoke it.
// No production route, official authority result or customer delivery.
import {randomUUID,createHash} from 'node:crypto';
import {hasBoundStageERP,verifyBoundStageERP,exportBoundStageBackup,restoredBoundStageDirectory} from './local-386-migration-rehearsal.mjs';
import {sqliteAdapter} from '../../server/zatca-local-recovery-backup.mjs';
import Store from '../../server/zatca-store.js';
import Source from '../../server/zatca-advance-source.js';
import Advance from '../../server/zatca-advance-reservation.js';
import Recognition from '../../server/zatca-local-advance-recognition.js';
import Receipt from '../../server/zatca-posting-receipt.js';
import Life from '../../server/zatca-local-lifecycle.js';
import Returned from '../../server/zatca-returned-artifact.js';
import Money from '../../server/zatca-money.js';
import State from '../../server/state.js';
import Accounting from '../../server/zatca-accounting-plan.js';
import Settlement from '../../server/zatca-advance-settlement-record.js';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';
import {createPrepaymentCandidate} from './local-prepayment-xml.mjs';
const fail=m=>{throw Error(m);},sha=b=>createHash('sha256').update(b).digest('hex');
const opened=new WeakSet(),clones=new WeakMap(),envOK=e=>['sandbox','simulation'].includes(e);
const flags={officialClearanceVerified:false,transmissionEnabled:false,customerDeliveryEnabled:false,accountingReposted:false};
function schema(db){
 db.exec("CREATE TABLE zatca_advance_document_bindings(document_id TEXT PRIMARY KEY,source_id TEXT NOT NULL,source_hash TEXT NOT NULL,plan_hash TEXT NOT NULL,marker_hash TEXT NOT NULL,receipt_hash TEXT NOT NULL,FOREIGN KEY(document_id) REFERENCES zatca_documents(id),FOREIGN KEY(source_id) REFERENCES zatca_advance_recognition_receipts(source_id))");
 db.exec('CREATE INDEX zatca_advance_document_bindings_source ON zatca_advance_document_bindings(source_id)');
 for(const op of ['UPDATE','DELETE'])db.exec("CREATE TRIGGER zatca_advance_document_bindings_no_"+op.toLowerCase()+" BEFORE "+op+" ON zatca_advance_document_bindings BEGIN SELECT RAISE(ABORT,'Immutable advance fiscal binding'); END");
 db.exec("CREATE TRIGGER zatca_advance_binding_no_replace BEFORE INSERT ON zatca_advance_document_bindings WHEN EXISTS(SELECT 1 FROM zatca_advance_document_bindings b WHERE b.document_id=NEW.document_id) BEGIN SELECT RAISE(ABORT,'Advance binding replacement prohibited'); END");
 db.exec(`CREATE TRIGGER zatca_advance_binding_scope BEFORE INSERT ON zatca_advance_document_bindings WHEN NOT EXISTS(
 SELECT 1 FROM zatca_documents d JOIN zatca_advance_sources s ON s.id=NEW.source_id JOIN zatca_advance_recognition_intents i ON i.source_id=s.id JOIN zatca_advance_recognition_receipts r ON r.source_id=s.id
 WHERE d.id=NEW.document_id AND d.document_type='386' AND d.company_id=s.company_id AND d.environment=s.environment AND s.source_hash=NEW.source_hash AND i.plan_hash=NEW.plan_hash AND r.marker_hash=NEW.marker_hash AND json_extract(d.snapshot_json,'$.recognitionBinding.receiptHash')=NEW.receipt_hash AND json_extract(d.snapshot_json,'$.recognitionBinding.sourceId')=NEW.source_id
 AND json_extract(d.snapshot_json,'$.recognitionBinding.sourceHash')=NEW.source_hash AND json_extract(d.snapshot_json,'$.recognitionBinding.planHash')=NEW.plan_hash AND json_extract(d.snapshot_json,'$.recognitionBinding.markerHash')=NEW.marker_hash
 AND length(NEW.receipt_hash)=64 AND NEW.receipt_hash NOT GLOB '*[^0-9a-f]*' AND d.business_id='ADV-'||s.id
 AND json_extract(d.snapshot_json,'$.taxPoint')=json_extract(s.source_json,'$.taxPoint')
 AND json_extract(d.snapshot_json,'$.isolatedTestOnly')=1 AND json_extract(d.snapshot_json,'$.officialClearanceVerified')=0
 AND (d.replaces_id IS NULL AND NOT EXISTS(SELECT 1 FROM zatca_advance_document_bindings b WHERE b.source_id=s.id) OR d.replaces_id=(SELECT old.id FROM zatca_advance_document_bindings b JOIN zatca_documents old ON old.id=b.document_id WHERE b.source_id=s.id ORDER BY old.icv DESC LIMIT 1) AND EXISTS(SELECT 1 FROM zatca_documents old JOIN zatca_document_state st ON st.document_id=old.id JOIN zatca_submission_attempts a ON a.document_id=old.id WHERE old.id=d.replaces_id AND old.egs_id=d.egs_id AND st.status='REJECTED' AND a.outcome='REJECTED' AND a.finished_at IS NOT NULL AND json_extract(a.response_json,'$.testOnly')=1))
 AND NOT EXISTS(SELECT 1 FROM zatca_advance_source_cancellations c WHERE c.source_id=s.id)
 AND NOT EXISTS(SELECT 1 FROM zatca_advance_document_bindings b LEFT JOIN zatca_document_state st ON st.document_id=b.document_id WHERE b.source_id=s.id AND COALESCE(st.status,'MISSING')<>'REJECTED')
 ) BEGIN SELECT RAISE(ABORT,'Advance recognition binding scope or active fiscal document differs'); END`);
 db.exec(`CREATE TRIGGER zatca_advance_bound_sequence BEFORE UPDATE ON zatca_document_sequences WHEN EXISTS(SELECT 1 FROM zatca_documents d WHERE d.company_id=NEW.company_id AND d.environment=NEW.environment AND d.egs_id=NEW.egs_id AND d.icv=NEW.icv AND d.document_type='386' AND NOT EXISTS(SELECT 1 FROM zatca_advance_document_bindings b WHERE b.document_id=d.id)) BEGIN SELECT RAISE(ABORT,'Advance fiscal sequence requires recognition binding'); END`);
}
function settlementSchema(db){
 db.exec("CREATE TABLE zatca_final_advance_settlement_intents(document_id TEXT PRIMARY KEY,mode TEXT NOT NULL CHECK(mode='LOCAL_TEST_ONLY'),plan_hash TEXT NOT NULL,expected_revision INTEGER NOT NULL,payload_json TEXT NOT NULL,marker_hash TEXT NOT NULL,posting_hash TEXT NOT NULL,created_at TEXT NOT NULL,FOREIGN KEY(document_id) REFERENCES zatca_final_advance_bindings(document_id))");
 db.exec("CREATE TABLE zatca_final_advance_settlement_receipts(document_id TEXT PRIMARY KEY,plan_hash TEXT NOT NULL,erp_revision INTEGER NOT NULL,marker_hash TEXT NOT NULL,posting_hash TEXT NOT NULL,created_at TEXT NOT NULL,FOREIGN KEY(document_id) REFERENCES zatca_final_advance_settlement_intents(document_id))");
 for(const t of ['zatca_final_advance_settlement_intents','zatca_final_advance_settlement_receipts']){
  for(const op of ['UPDATE','DELETE'])db.exec("CREATE TRIGGER "+t+"_no_"+op.toLowerCase()+" BEFORE "+op+" ON "+t+" BEGIN SELECT RAISE(ABORT,'Immutable final advance settlement'); END");
  db.exec("CREATE TRIGGER "+t+"_no_replace BEFORE INSERT ON "+t+" WHEN EXISTS(SELECT 1 FROM "+t+" x WHERE x.document_id=NEW.document_id) BEGIN SELECT RAISE(ABORT,'Final advance settlement replacement prohibited'); END");
 }
 db.exec("CREATE TRIGGER zatca_final_settlement_intent_scope BEFORE INSERT ON zatca_final_advance_settlement_intents WHEN NOT EXISTS(SELECT 1 FROM zatca_document_state s WHERE s.document_id=NEW.document_id AND s.status='CLEARED' AND s.accounting_state='UNPOSTED') BEGIN SELECT RAISE(ABORT,'Cleared isolated bound final required'); END");
 db.exec("CREATE TRIGGER zatca_final_settlement_receipt_scope BEFORE INSERT ON zatca_final_advance_settlement_receipts WHEN NOT EXISTS(SELECT 1 FROM zatca_final_advance_settlement_intents i WHERE i.document_id=NEW.document_id AND i.plan_hash=NEW.plan_hash AND i.expected_revision+1=NEW.erp_revision AND i.marker_hash=NEW.marker_hash AND i.posting_hash=NEW.posting_hash) BEGIN SELECT RAISE(ABORT,'Final settlement receipt differs from intent'); END");
 // Replace only the ordinary posting-state gate in the isolated v12 stage;
 // ordinary v11 and standard posting receipt schema remain exactly unchanged.
 db.exec('DROP TRIGGER zatca_posting_state_v3');
 db.exec("CREATE TRIGGER zatca_posting_state_v12_test BEFORE UPDATE OF accounting_state ON zatca_document_state WHEN (NEW.accounting_state='POSTED' AND NOT EXISTS(SELECT 1 FROM zatca_posting_receipts r WHERE r.document_id=NEW.document_id) AND NOT EXISTS(SELECT 1 FROM zatca_final_advance_settlement_receipts r WHERE r.document_id=NEW.document_id)) OR (OLD.accounting_state='POSTED' AND NEW.accounting_state<>'POSTED') BEGIN SELECT RAISE(ABORT,'Verified isolated settlement or posting receipt required; posted state immutable'); END");
}
function finalSchema(db){
 db.exec("CREATE TABLE zatca_final_advance_bindings(document_id TEXT PRIMARY KEY,reservation_id TEXT NOT NULL,plan_hash TEXT NOT NULL,manifest_json TEXT NOT NULL,manifest_hash TEXT NOT NULL,FOREIGN KEY(document_id) REFERENCES zatca_documents(id),FOREIGN KEY(reservation_id) REFERENCES zatca_advance_reservations(id))");
 for(const op of ['UPDATE','DELETE'])db.exec("CREATE TRIGGER zatca_final_advance_no_"+op.toLowerCase()+" BEFORE "+op+" ON zatca_final_advance_bindings BEGIN SELECT RAISE(ABORT,'Immutable final advance binding'); END");
 db.exec("CREATE TRIGGER zatca_final_advance_no_replace BEFORE INSERT ON zatca_final_advance_bindings WHEN EXISTS(SELECT 1 FROM zatca_final_advance_bindings b WHERE b.document_id=NEW.document_id) BEGIN SELECT RAISE(ABORT,'Final advance binding replacement prohibited'); END");
 // This is a reviewed, already verified in-memory schema only, not a
 // production v10 trigger modification or migration. Require a persisted
 // reservation at insert; require complete binding before sequence advance.
 db.exec('DROP TRIGGER zatca_advance_document_gate_v10');
 db.exec(`CREATE TRIGGER zatca_advance_document_gate_v12_test BEFORE INSERT ON zatca_documents WHEN NEW.document_type='388' AND EXISTS(SELECT 1 FROM zatca_advance_sources a LEFT JOIN zatca_advance_source_cancellations c ON c.source_id=a.id WHERE a.company_id=NEW.company_id AND a.draft_id=NEW.business_id AND c.source_id IS NULL) AND NOT EXISTS(SELECT 1 FROM zatca_advance_reservations r WHERE r.id=json_extract(NEW.snapshot_json,'$.finalAdvanceBinding.reservationId') AND r.company_id=NEW.company_id AND r.environment=NEW.environment AND r.draft_id=NEW.business_id AND r.plan_hash=json_extract(NEW.snapshot_json,'$.finalAdvanceBinding.planHash') AND NOT EXISTS(SELECT 1 FROM zatca_advance_reservation_cancellations c WHERE c.reservation_id=r.id) AND json_extract(NEW.snapshot_json,'$.isolatedTestOnly')=1 AND json_extract(NEW.snapshot_json,'$.officialClearanceVerified')=0) BEGIN SELECT RAISE(ABORT,'Unissued advance evidence blocks ordinary fiscal issuance'); END`);
 db.exec(`CREATE TRIGGER zatca_final_advance_scope BEFORE INSERT ON zatca_final_advance_bindings WHEN NOT EXISTS(
 SELECT 1 FROM zatca_documents d JOIN zatca_advance_reservations r ON r.id=NEW.reservation_id WHERE d.id=NEW.document_id AND d.document_type='388' AND d.business_id=r.draft_id AND d.company_id=r.company_id AND d.environment=r.environment AND r.plan_hash=NEW.plan_hash AND json_extract(d.snapshot_json,'$.finalAdvanceBinding.reservationId')=r.id AND json_extract(d.snapshot_json,'$.finalAdvanceBinding.planHash')=r.plan_hash AND json_extract(d.snapshot_json,'$.finalAdvanceBinding.manifestHash')=NEW.manifest_hash AND NOT EXISTS(SELECT 1 FROM zatca_advance_reservation_cancellations c WHERE c.reservation_id=r.id)
 AND json_type(NEW.manifest_json)='array' AND json_array_length(NEW.manifest_json)=(SELECT COUNT(*) FROM zatca_advance_allocations a WHERE a.reservation_id=r.id)
 AND json_array_length(NEW.manifest_json)=(SELECT COUNT(DISTINCT json_extract(m.value,'$.sourceId')) FROM json_each(NEW.manifest_json) m)
 AND NOT EXISTS(SELECT 1 FROM json_each(NEW.manifest_json) m WHERE NOT EXISTS(
 SELECT 1 FROM zatca_advance_allocations a JOIN zatca_advance_document_bindings b ON b.source_id=a.source_id JOIN zatca_documents adv ON adv.id=b.document_id JOIN zatca_document_state st ON st.document_id=adv.id JOIN zatca_document_artifacts art ON art.document_id=adv.id AND art.kind='CLEARED_XML'
 WHERE a.reservation_id=r.id AND a.source_id=json_extract(m.value,'$.sourceId') AND b.document_id=json_extract(m.value,'$.documentId') AND adv.uuid=json_extract(m.value,'$.uuid') AND adv.invoice_hash=json_extract(m.value,'$.invoiceHash') AND art.integrity_hash=json_extract(m.value,'$.clearedHash') AND a.net_cents=json_extract(m.value,'$.netCents') AND a.vat_cents=json_extract(m.value,'$.vatCents') AND st.status='CLEARED' AND adv.company_id=d.company_id AND adv.environment=d.environment AND adv.egs_id=d.egs_id AND adv.icv<d.icv))
 AND NOT EXISTS(SELECT 1 FROM zatca_final_advance_bindings b LEFT JOIN zatca_document_state s ON s.document_id=b.document_id WHERE b.reservation_id=r.id AND COALESCE(s.status,'MISSING')<>'REJECTED')
 AND (d.replaces_id IS NULL AND NOT EXISTS(SELECT 1 FROM zatca_final_advance_bindings b WHERE b.reservation_id=r.id) OR d.replaces_id=(SELECT old.id FROM zatca_final_advance_bindings b JOIN zatca_documents old ON old.id=b.document_id WHERE b.reservation_id=r.id ORDER BY old.icv DESC LIMIT 1) AND EXISTS(SELECT 1 FROM zatca_documents old JOIN zatca_document_state st ON st.document_id=old.id WHERE old.id=d.replaces_id AND old.egs_id=d.egs_id AND st.status='REJECTED'))
 ) BEGIN SELECT RAISE(ABORT,'Final advance reservation binding conflicts'); END`);
 db.exec(`CREATE TRIGGER zatca_final_bound_sequence BEFORE UPDATE ON zatca_document_sequences WHEN EXISTS(SELECT 1 FROM zatca_documents d WHERE d.company_id=NEW.company_id AND d.environment=NEW.environment AND d.egs_id=NEW.egs_id AND d.icv=NEW.icv AND d.document_type='388' AND json_extract(d.snapshot_json,'$.finalAdvanceBinding.reservationId') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM zatca_final_advance_bindings b WHERE b.document_id=d.id)) BEGIN SELECT RAISE(ABORT,'Final advance sequence requires binding'); END`);
 db.exec(`CREATE TRIGGER zatca_final_reservation_no_cancel BEFORE INSERT ON zatca_advance_reservation_cancellations WHEN EXISTS(SELECT 1 FROM zatca_final_advance_bindings b LEFT JOIN zatca_document_state s ON s.document_id=b.document_id WHERE b.reservation_id=NEW.reservation_id AND COALESCE(s.status,'MISSING')<>'REJECTED') BEGIN SELECT RAISE(ABORT,'Active bound final document requires reconciliation'); END`);
 db.exec(`CREATE TRIGGER zatca_final_advance_no_correction BEFORE INSERT ON zatca_documents WHEN NEW.original_id IS NOT NULL AND (EXISTS(SELECT 1 FROM zatca_final_advance_bindings b WHERE b.document_id=NEW.original_id) OR EXISTS(SELECT 1 FROM zatca_advance_document_bindings b WHERE b.document_id=NEW.original_id)) BEGIN SELECT RAISE(ABORT,'Bound advance correction policy not enabled'); END`);
 db.exec(`CREATE TRIGGER zatca_final_advance_no_legacy_post BEFORE INSERT ON zatca_posting_intents WHEN EXISTS(SELECT 1 FROM zatca_final_advance_bindings b WHERE b.document_id=NEW.document_id) BEGIN SELECT RAISE(ABORT,'Bound adjusted final requires separate settlement posting'); END`);
}
export function openBound386Stage(stage,{schemaDir,isolatedTest}={}){
 if(!hasBoundStageERP(stage)||isolatedTest!==true||opened.has(stage))fail('Verified isolated v12 fiscal stage required');
 const db=sqliteAdapter(stage.db),restoredDirectory=restoredBoundStageDirectory(stage);
 if(!restoredDirectory)db.tx(()=>{schema(db);finalSchema(db);settlementSchema(db);});opened.add(stage);
 const store={db,audit(environment,egs,doc,action,actor,detail){db.exec('INSERT INTO zatca_audit_logs VALUES(?,?,?,?,?,?,?,?,?)',randomUUID(),Store.COMPANY,environment,egs,doc,action,actor,new Date().toISOString(),JSON.stringify(detail));}};
 const lifecycle=new Life.LocalFiscalLifecycle(store,{canonicalHash:invoiceHash,isolatedTest:true});
 function issue({environment,egsId,sourceId,replacesId=null},erp,actor){
  if(process.env.NODE_ENV!=='test'||!envOK(environment)||typeof actor!=='string'||!actor.trim()||actor.length>100||typeof sourceId!=='string'||typeof egsId!=='string')fail('Isolated advance issuance only');
  return db.tx(()=>{
   // Read every recognition prerequisite from the same fiscal transaction
   // and verify the independently persisted ERP marker and exact journal.
   const erpAnchor=verifyBoundStageERP(stage,erp);Advance.verify(store,erp);Recognition.verify(store,erp,{forWrite:true});
   const r=db.one('SELECT * FROM zatca_advance_sources WHERE id=? AND company_id=? AND environment=?',sourceId,Store.COMPANY,environment);
   if(!r)fail('Advance source scope differs');
   const s=Advance.readSource(r),d=Source.revalidateSource(erp,s);
   const intent=db.one('SELECT * FROM zatca_advance_recognition_intents WHERE source_id=?',sourceId),receipt=db.one('SELECT * FROM zatca_advance_recognition_receipts WHERE source_id=?',sourceId);
   if(!intent||!receipt||receipt.erp_revision>erp.meta.rev)fail('Completed verified advance recognition required');
   const binding={sourceId,sourceHash:r.source_hash,planHash:intent.plan_hash,markerHash:receipt.marker_hash,receiptHash:Receipt.hash(receipt)};
   const prior=db.rows('SELECT d.*,st.status FROM zatca_advance_document_bindings b JOIN zatca_documents d ON d.id=b.document_id JOIN zatca_document_state st ON st.document_id=d.id WHERE b.source_id=? ORDER BY d.icv DESC',sourceId);
   if(prior.some(x=>x.status!=='REJECTED'))fail('Active or uncertain advance fiscal document already exists');
   if(prior.length?prior[0].id!==replacesId||prior.some(x=>x.egs_id!==egsId):replacesId!==null)fail('Explicit latest rejected fiscal document reference required');
   if(prior.length&&!db.one("SELECT id FROM zatca_submission_attempts WHERE document_id=? AND outcome='REJECTED' AND finished_at IS NOT NULL AND json_extract(response_json,'$.testOnly')=1",replacesId))fail('Explicit synthetic rejection history required');
   const seq=db.one("SELECT s.icv,s.last_hash FROM zatca_document_sequences s JOIN zatca_egs_units u ON u.company_id=s.company_id AND u.environment=s.environment AND u.egs_id=s.egs_id WHERE s.company_id=? AND s.environment=? AND s.egs_id=? AND u.status='LOCAL_REGISTERED'",Store.COMPANY,environment,egsId);
   if(!seq)fail('Local EGS sequence unavailable');
   const now=new Date().toISOString(),sa=new Date(Date.parse(now)+10800000).toISOString(),identity={uuid:randomUUID(),icv:seq.icv+1,pih:seq.last_hash,issueDate:sa.slice(0,10),issueTime:sa.slice(11,19)};
   const businessId='ADV-'+sourceId,number='ADV-'+sourceId.slice(-64)+'-'+(prior.length+1);
   const evidence=Source.receiptEvidence(erp.data,s.receiptId,s.customerId,s.supplyDate,Source.todaySaudi(),{allowRecognizedHistory:true});
   const paymentJournal=erp.data.journals.find(j=>j.code===evidence.receipt.journal&&j.account===evidence.receipt.account);
   if(!paymentJournal||!['bank','cash'].includes(paymentJournal.type))fail('Recognized settlement means unavailable');
   const input={businessNumber:number,documentType:'386',flags:d.snapshot.flags,seller:d.snapshot.seller,buyer:d.snapshot.buyer,paymentMeans:paymentJournal.type==='cash'?'10':undefined,financial:{lines:[{description:'Advance consideration / دفعة مقدمة',unitCode:'PCE',quantity:'1',unitPrice:s.net,category:'S',rate:s.rate}]},storedTotals:{net:s.net,vat:s.vat,total:s.gross}};
   const result=createPrepaymentCandidate({isolatedTest:true,environment,schemaDir}).advance(input,identity);
   if(result.validation.status!=='PASS'||result.calculation.net!==s.net||result.calculation.vat!==s.vat||result.calculation.total!==s.gross)fail('Advance XML or exact source totals failed');
   const id=randomUUID(),xml=Buffer.from(result.xml),snapshot={...input,calculation:result.calculation,recognitionBinding:binding,erpAnchor,taxPoint:s.taxPoint,plannedSupplyDate:s.supplyDate,isolatedTestOnly:true,officialClearanceVerified:false};
   db.exec('INSERT INTO zatca_documents VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,Store.COMPANY,environment,egsId,businessId,number,'386',identity.uuid,identity.icv,identity.pih,result.invoiceHash,now,identity.issueDate,identity.issueTime,JSON.stringify(snapshot),xml,sha(xml),replacesId,null,null,actor);
   db.exec('INSERT INTO zatca_advance_document_bindings VALUES(?,?,?,?,?,?)',id,sourceId,binding.sourceHash,binding.planHash,binding.markerHash,binding.receiptHash);
   db.exec('UPDATE zatca_document_sequences SET icv=?,last_hash=?,updated_at=? WHERE company_id=? AND environment=? AND egs_id=?',identity.icv,result.invoiceHash,now,Store.COMPANY,environment,egsId);
   db.exec("INSERT INTO zatca_document_state VALUES(?,'READY_FOR_CLEARANCE','UNPOSTED','PENDING',?)",id,now);
   db.exec("INSERT INTO zatca_outbox VALUES(?,'DISABLED',0,NULL,?)",id,now);
   db.exec('INSERT INTO zatca_validation_results VALUES(?,?,?,?,?)',randomUUID(),id,'ISOLATED_BOUND_386_XSD_ONLY',JSON.stringify({status:'PASS',officialClearanceVerified:false}),now);
   store.audit(environment,egsId,id,'isolated_bound_386_generated',actor,{sourceId,icv:identity.icv});
   return {id,uuid:identity.uuid,icv:identity.icv,invoiceHash:result.invoiceHash,status:'READY_FOR_CLEARANCE',...flags};
  });
 }
 // No transport exists. A synthetic returned document must pass the same
 // structural checks, while the authoritative trust flag remains false.
 function checkedAdvance(environment,id){
  const b=db.one('SELECT * FROM zatca_advance_document_bindings WHERE document_id=?',id),d=db.one('SELECT * FROM zatca_documents WHERE id=?',id);
  if(!b||!d||d.environment!==environment||d.document_type!=='386')fail('Bound advance document required');
  const r=db.one('SELECT * FROM zatca_advance_recognition_receipts WHERE source_id=?',b.source_id),s=JSON.parse(d.snapshot_json),xml=Buffer.from(d.submitted_xml);
  if(!r||Receipt.hash(r)!==b.receipt_hash||Receipt.hash(s.recognitionBinding)!==Receipt.hash({sourceId:b.source_id,sourceHash:b.source_hash,planHash:b.plan_hash,markerHash:b.marker_hash,receiptHash:b.receipt_hash})||sha(xml)!==d.xml_integrity_hash||invoiceHash(xml.toString('utf8'))!==d.invoice_hash)fail('Bound advance document integrity differs');
  return {b,d,s,xml};
 }
 function checkedCleared(environment,id){
  const value=checkedAdvance(environment,id),d=value.d,state=db.one('SELECT * FROM zatca_document_state WHERE document_id=?',id),last=db.one('SELECT * FROM zatca_submission_attempts WHERE document_id=? ORDER BY attempt_number DESC LIMIT 1',id);
  const evidence=db.one("SELECT id FROM zatca_validation_results WHERE document_id=? AND validator='SYNTHETIC_CONTRACT_TEST_ONLY' AND json_extract(result_json,'$.officialClearanceVerified')=0",id);
  const files=new Map(db.rows('SELECT * FROM zatca_document_artifacts WHERE document_id=?',id).map(x=>[x.kind,x]));
  if(state?.status!=='CLEARED'||last?.outcome!=='CLEARED'||JSON.parse(last.response_json||'{}').testOnly!==true||!evidence||!['CLEARED_XML','RETURNED_QR','OFFICIAL_RESPONSE'].every(k=>files.has(k)&&sha(Buffer.from(files.get(k).bytes))===files.get(k).integrity_hash))fail('Structurally associated synthetic advance clearance required');
  const cleared=files.get('CLEARED_XML'),verified=Returned.inspectIsolatedAdvance(Buffer.from(cleared.bytes),d,invoiceHash);
  if(!Buffer.from(files.get('RETURNED_QR').bytes).equals(Buffer.from(verified.qrPayload,'utf8'))||!Buffer.from(files.get('OFFICIAL_RESPONSE').bytes).equals(Buffer.from(last.response_json,'utf8')))fail('Synthetic clearance artifacts differ');
  return {...value,clearedHash:cleared.integrity_hash};
 }
 function recordSynthetic(environment,id,actor,outcome,clearedXml,{reconcile=false}={}){
  if(!['REJECTED','UNKNOWN','CLEARED'].includes(outcome))fail('Only explicit isolated synthetic outcome supported');
  const {d}=checkedAdvance(environment,id);
  if(outcome==='CLEARED')Returned.inspectIsolatedAdvance(clearedXml,d,invoiceHash);
  const result={testOnly:true,outcome,explicitRejection:outcome==='REJECTED',httpStatus:outcome==='REJECTED'?400:outcome==='CLEARED'?200:null,mockAuthorityConfirmed:outcome==='CLEARED',clearedXml,code:'SYNTHETIC_'+outcome};
  if(reconcile)return lifecycle.reconcile(environment,id,{...result,reconciliationEvidence:true},actor);
  lifecycle.queue(environment,id,actor);const a=lifecycle.claim(environment,id,actor);
  return lifecycle.finish(environment,id,a.attemptId,result,actor);
 }
 function issueFinal({environment,egsId,reservationId,replacesId=null},erp,actor){
  if(process.env.NODE_ENV!=='test'||!envOK(environment)||typeof actor!=='string'||!actor.trim()||actor.length>100)fail('Isolated final issuance only');
  return db.tx(()=>{
   const erpAnchor=verifyBoundStageERP(stage,erp);Recognition.verify(store,erp,{forWrite:true});
   const {row:r,plan:p}=Advance.readVerifiedReservation(store,environment,reservationId,erp),d=Source.draft(erp,r.draft_id,Source.todaySaudi());
   const prior=db.rows("SELECT d.*,s.status FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id WHERE d.company_id=? AND d.environment=? AND d.business_id=? AND d.document_type='388' ORDER BY d.icv DESC",Store.COMPANY,environment,r.draft_id);
   if(prior.some(x=>x.status!=='REJECTED'))fail('Active or uncertain final fiscal document already exists');
   if(prior.length?prior[0].id!==replacesId||prior.some(x=>x.egs_id!==egsId||!db.one('SELECT document_id FROM zatca_final_advance_bindings WHERE document_id=? AND reservation_id=?',x.id,reservationId)):replacesId!==null)fail('Explicit latest rejected final document reference required');
   if(prior.length&&!db.one("SELECT id FROM zatca_submission_attempts WHERE document_id=? AND outcome='REJECTED' AND finished_at IS NOT NULL AND json_extract(response_json,'$.testOnly')=1",replacesId))fail('Explicit synthetic rejection history required');
   const seq=db.one("SELECT s.icv,s.last_hash FROM zatca_document_sequences s JOIN zatca_egs_units u ON u.company_id=s.company_id AND u.environment=s.environment AND u.egs_id=s.egs_id WHERE s.company_id=? AND s.environment=? AND s.egs_id=? AND u.status='LOCAL_REGISTERED'",Store.COMPANY,environment,egsId);
   if(!seq)fail('Local EGS sequence unavailable');
   const now=new Date().toISOString(),sa=new Date(Date.parse(now)+10800000).toISOString(),identity={uuid:randomUUID(),icv:seq.icv+1,pih:seq.last_hash,issueDate:sa.slice(0,10),issueTime:sa.slice(11,19)};
   const session=createPrepaymentCandidate({isolatedTest:true,environment,schemaDir}),manifest=[],allocations=[];
   for(const a of p.allocations){
    const refs=db.rows("SELECT b.document_id FROM zatca_advance_document_bindings b JOIN zatca_document_state s ON s.document_id=b.document_id WHERE b.source_id=? AND s.status='CLEARED'",a.sourceId);
    if(refs.length!==1)fail('Exactly one structurally associated synthetic cleared advance required per source');
    const source=checkedCleared(environment,refs[0].document_id),original=source.d;
    // This stage supports same EGS only, to preserve a demonstrably
    // ordered canonical sequence. Cross-EGS reference policy is unverified.
    if(original.egs_id!==egsId||source.s.erpAnchor!==erpAnchor)fail('Advance clearance EGS or staging checkpoint differs');
    const rebuilt=session.advance(source.s,{uuid:original.uuid,icv:original.icv,pih:original.pih,issueDate:original.issue_date,issueTime:original.issue_time});
    if(!Buffer.from(rebuilt.xml).equals(source.xml)||rebuilt.invoiceHash!==original.invoice_hash)fail('Persisted advance XML differs from immutable source snapshot');
    const used=db.rows("SELECT b.manifest_json FROM zatca_final_advance_bindings b JOIN zatca_document_state s ON s.document_id=b.document_id WHERE s.status<>'REJECTED'").flatMap(b=>JSON.parse(b.manifest_json)).filter(x=>x.sourceId===a.sourceId);
    const sourceRow=db.one('SELECT * FROM zatca_advance_sources WHERE id=?',a.sourceId),n=Source.cents(a.taxable),v=Source.cents(a.vat);
    Advance.allocationCheck(BigInt(sourceRow.net_cents),BigInt(sourceRow.vat_cents),BigInt(sourceRow.rate_bp),used.reduce((z,x)=>z+BigInt(x.netCents),0n),used.reduce((z,x)=>z+BigInt(x.vatCents),0n),n,v);
    allocations.push({advanceId:original.uuid,category:'S',rate:source.s.financial.lines[0].rate,taxable:a.taxable,vat:a.vat});
    manifest.push({sourceId:a.sourceId,documentId:original.id,uuid:original.uuid,invoiceHash:original.invoice_hash,clearedHash:source.clearedHash,netCents:Number(n),vatCents:Number(v)});
   }
   const input={...d.snapshot,businessNumber:'FINAL-'+Receipt.hash({reservationId}).slice(0,24)+'-'+(prior.length+1)};
   const final=session.final(input,identity,allocations);
   if(final.validation.status!=='PASS'||final.calculation.net!==p.net||final.calculation.vat!==p.vat||final.calculation.total!==p.total||final.calculation.prepaid!==p.advanceApplied||Source.cents(final.calculation.payable)!==Source.cents(p.total)-Source.cents(p.advanceApplied))fail('Final XML differs from persisted exact settlement plan');
   const manifestHash=Receipt.hash(manifest),snapshot={...input,financial:{...input.financial,prepayments:final.prepayments},calculation:final.calculation,privateAllocations:final.privateAllocations,finalAdvanceBinding:{reservationId,planHash:r.plan_hash,manifestHash},erpAnchor,isolatedTestOnly:true,officialClearanceVerified:false};
   if(Receipt.hash(Money.calculate(snapshot.financial))!==Receipt.hash(snapshot.calculation))fail('Final immutable calculation differs');
   const id=randomUUID(),xml=Buffer.from(final.xml);
   db.exec('INSERT INTO zatca_documents VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,Store.COMPANY,environment,egsId,r.draft_id,input.businessNumber,'388',identity.uuid,identity.icv,identity.pih,final.invoiceHash,now,identity.issueDate,identity.issueTime,JSON.stringify(snapshot),xml,sha(xml),replacesId,null,null,actor);
   db.exec('INSERT INTO zatca_final_advance_bindings VALUES(?,?,?,?,?)',id,reservationId,r.plan_hash,JSON.stringify(manifest),manifestHash);
   db.exec('UPDATE zatca_document_sequences SET icv=?,last_hash=?,updated_at=? WHERE company_id=? AND environment=? AND egs_id=?',identity.icv,final.invoiceHash,now,Store.COMPANY,environment,egsId);
   db.exec("INSERT INTO zatca_document_state VALUES(?,'READY_FOR_CLEARANCE','UNPOSTED','PENDING',?)",id,now);
   db.exec("INSERT INTO zatca_outbox VALUES(?,'DISABLED',0,NULL,?)",id,now);
   db.exec('INSERT INTO zatca_validation_results VALUES(?,?,?,?,?)',randomUUID(),id,'ISOLATED_BOUND_FINAL_XSD_ONLY',JSON.stringify({status:'PASS',officialClearanceVerified:false}),now);
   store.audit(environment,egsId,id,'isolated_bound_final_generated',actor,{reservationId,icv:identity.icv});
   return {id,uuid:identity.uuid,icv:identity.icv,invoiceHash:final.invoiceHash,status:'READY_FOR_CLEARANCE',...flags};
  });
 }
 function checkedFinal(environment,id){
  const d=db.one('SELECT * FROM zatca_documents WHERE id=? AND environment=? AND document_type=?',id,environment,'388'),binding=db.one('SELECT * FROM zatca_final_advance_bindings WHERE document_id=?',id);
  if(!d||!binding)fail('Bound final document required');
  const snapshot=JSON.parse(d.snapshot_json),manifest=JSON.parse(binding.manifest_json),xml=Buffer.from(d.submitted_xml);
  if(Receipt.hash(manifest)!==binding.manifest_hash||snapshot.finalAdvanceBinding?.manifestHash!==binding.manifest_hash||snapshot.finalAdvanceBinding?.planHash!==binding.plan_hash||snapshot.finalAdvanceBinding?.reservationId!==binding.reservation_id||sha(xml)!==d.xml_integrity_hash||invoiceHash(xml.toString('utf8'))!==d.invoice_hash||Receipt.hash(Money.calculate(snapshot.financial))!==Receipt.hash(snapshot.calculation))fail('Final document binding or immutable financial evidence differs');
  const reservation=db.one('SELECT * FROM zatca_advance_reservations WHERE id=?',binding.reservation_id),plan=JSON.parse(reservation?.plan_json||'{}');
  if(!reservation||Receipt.hash(plan)!==binding.plan_hash||reservation.draft_id!==d.business_id||reservation.environment!==d.environment||plan.allocations?.length!==manifest.length||db.one('SELECT reservation_id FROM zatca_advance_reservation_cancellations WHERE reservation_id=?',reservation.id))fail('Final saved reservation differs');
  const session=createPrepaymentCandidate({isolatedTest:true,environment,schemaDir}),allocations=[];
  for(const m of manifest){
   const a=checkedCleared(environment,m.documentId),allocation=plan.allocations.find(x=>x.sourceId===m.sourceId);
   if(!allocation||a.d.uuid!==m.uuid||a.d.invoice_hash!==m.invoiceHash||a.clearedHash!==m.clearedHash||a.b.source_id!==m.sourceId||Source.cents(allocation.taxable)!==BigInt(m.netCents)||Source.cents(allocation.vat)!==BigInt(m.vatCents)||a.d.egs_id!==d.egs_id||a.d.icv>=d.icv)fail('Final advance reference changed');
   const rebuilt=session.advance(a.s,{uuid:a.d.uuid,icv:a.d.icv,pih:a.d.pih,issueDate:a.d.issue_date,issueTime:a.d.issue_time});
   if(!Buffer.from(rebuilt.xml).equals(a.xml))fail('Final advance immutable source XML differs');
   allocations.push({advanceId:a.d.uuid,category:'S',rate:a.s.financial.lines[0].rate,taxable:allocation.taxable,vat:allocation.vat});
  }
  const {prepayments,...baseFinancial}=snapshot.financial;
  const regenerated=session.final({...snapshot,financial:baseFinancial},{uuid:d.uuid,icv:d.icv,pih:d.pih,issueDate:d.issue_date,issueTime:d.issue_time},allocations);
  if(!Buffer.from(regenerated.xml).equals(xml)||Receipt.hash(regenerated.calculation)!==Receipt.hash(snapshot.calculation)||Receipt.hash(regenerated.prepayments)!==Receipt.hash(prepayments)||Receipt.hash(regenerated.privateAllocations)!==Receipt.hash(snapshot.privateAllocations)||regenerated.calculation.prepaid!==plan.advanceApplied)fail('Final XML document references or payable amounts differ from immutable reservation');
  return {d,binding,snapshot,manifest,plan};
 }
 function recordFinalSynthetic(environment,id,actor,outcome,clearedXml,{reconcile=false}={}){
  if(!['REJECTED','UNKNOWN','CLEARED'].includes(outcome))fail('Only explicit isolated synthetic outcome supported');
  const {d}=checkedFinal(environment,id);
  if(outcome==='CLEARED')Returned.inspect(clearedXml,d,invoiceHash);
  const result={testOnly:true,outcome,explicitRejection:outcome==='REJECTED',httpStatus:outcome==='REJECTED'?400:outcome==='CLEARED'?200:null,mockAuthorityConfirmed:outcome==='CLEARED',clearedXml,code:'SYNTHETIC_'+outcome};
  if(reconcile)return lifecycle.reconcile(environment,id,{...result,reconciliationEvidence:true},actor);
  lifecycle.queue(environment,id,actor);const a=lifecycle.claim(environment,id,actor);
  return lifecycle.finish(environment,id,a.attemptId,result,actor);
 }
 let accountingCloneCreated=!!restoredDirectory;
 const recoveredClone=restoredDirectory?Object.freeze({directory:restoredDirectory}):null;
 if(recoveredClone)clones.set(recoveredClone,{stage,dir:restoredDirectory,owned:false});
 function createAccountingClone(erp){
  if(accountingCloneCreated)fail('Only one isolated accounting clone per stage');
  verifyBoundStageERP(stage,erp);const dir=mkdtempSync(join(tmpdir(),'sumou-bound-final-accounting-'));
  try{State.atomicWrite(join(dir,'erp-state.json'),JSON.stringify(erp));const clone=Object.freeze({directory:dir});clones.set(clone,{stage,dir,owned:true});accountingCloneCreated=true;return clone;}catch(e){rmSync(dir,{recursive:true,force:true});throw e;}
 }
 const cloneDir=clone=>{const c=clones.get(clone);if(process.env.NODE_ENV!=='test'||c?.stage!==stage)fail('Verified isolated accounting clone required');return c.dir;};
 function closeAccountingClone(clone){const dir=cloneDir(clone);if(clones.get(clone).owned)rmSync(dir,{recursive:true,force:true});clones.delete(clone);}
 function postingFor(payload,planHash){
  return {documentId:payload.settlement.record.documentId,mode:'LOCAL_TEST_ONLY',planHash,erpRevision:payload.expectedRevision+1,invoiceId:payload.invoice.id,journalId:payload.journal.id,invoiceHash:Receipt.invoiceFingerprint(payload.invoice,Receipt.REFUND_SCOPE),invoiceHashScope:Receipt.REFUND_SCOPE,journalHash:Receipt.hash(payload.journal)};
 }
 function prepareSettlement(environment,id,clone,actor){
  const dir=cloneDir(clone);if(typeof actor!=='string'||!actor.trim())fail('Isolated actor required');
  return db.tx(()=>{
   const {d,binding,snapshot,manifest,plan}=checkedFinal(environment,id),state=db.one('SELECT status,accounting_state FROM zatca_document_state WHERE document_id=?',id);
   const old=db.one('SELECT * FROM zatca_final_advance_settlement_intents WHERE document_id=?',id);
   if(old)return {documentId:id,planHash:old.plan_hash,officialClearanceVerified:false};
   const erp=State.loadState(dir);verifyBoundStageERP(stage,erp);
   if(state?.status!=='CLEARED'||state.accounting_state!=='UNPOSTED')fail('Cleared isolated final document required');
   const last=db.one('SELECT * FROM zatca_submission_attempts WHERE document_id=? ORDER BY attempt_number DESC LIMIT 1',id);
   const files=new Map(db.rows('SELECT * FROM zatca_document_artifacts WHERE document_id=?',id).map(x=>[x.kind,x]));
   if(last?.outcome!=='CLEARED'||JSON.parse(last.response_json||'{}').testOnly!==true||!db.one("SELECT id FROM zatca_validation_results WHERE document_id=? AND validator='SYNTHETIC_CONTRACT_TEST_ONLY' AND json_extract(result_json,'$.officialClearanceVerified')=0",id)||!['CLEARED_XML','RETURNED_QR','OFFICIAL_RESPONSE'].every(k=>files.has(k)&&sha(Buffer.from(files.get(k).bytes))===files.get(k).integrity_hash))fail('Synthetic final clearance evidence required');
   const associated=Returned.inspect(Buffer.from(files.get('CLEARED_XML').bytes),d,invoiceHash);
   if(!Buffer.from(files.get('RETURNED_QR').bytes).equals(Buffer.from(associated.qrPayload,'utf8'))||!Buffer.from(files.get('OFFICIAL_RESPONSE').bytes).equals(Buffer.from(last.response_json,'utf8')))fail('Final cleared artifact association differs');
   const settled=Advance.readVerifiedReservation(store,environment,binding.reservation_id,erp),supply=Source.draft(erp,d.business_id,Source.todaySaudi());
   if(settled.row.plan_hash!==binding.plan_hash||supply.plan.stockAccountingRequired)fail('Bound final stock/COGS or changed reservation requires separate verified policy');
   const draft=erp.data.directInvoiceDrafts.find(x=>x.id===d.business_id),invoiceId='TEST-'+d.uuid.replace(/-/g,'').slice(0,24),journalId='JE-'+d.uuid.replace(/-/g,'').slice(0,24),p=supply.plan;
   const invoice={id:invoiceId,no:d.business_number,date:p.date,customerId:p.customerId,jeId:journalId,net:Number(p.net),vat:Number(p.vat),total:Number(p.total),ret:Number(p.retention),paidTrade:0,paidRet:0,payments:[],fiscalRefundedTrade:0,fiscalRefundedRet:0,fiscalRefunds:[],lines:draft.lines.map((l,i)=>({...l,net:Number(snapshot.calculation.lines[i].net),vat:Number(snapshot.calculation.lines[i].vat),total:Number(snapshot.calculation.lines[i].total)})),subtype:'standard',fiscalIssueDate:d.issue_date,localFiscalTestOnly:true};
   const journal={id:journalId,date:p.date,source:'INV',memo:'ISOLATED BOUND FINAL SUPPLY',lines:p.journalLines.map(l=>({...l,debit:Number(l.debit),credit:Number(l.credit)}))};
   Accounting.reconcileCandidate(p,invoice,journal,erp.data);
   const settlement=Settlement.make({documentId:id,environment,reservationId:binding.reservation_id,planHash:binding.plan_hash,manifest,invoice,erpRevision:erp.meta.rev+1,actor,createdAt:new Date().toISOString()});
   if(Receipt.hash(settlement.journal.lines)!==Receipt.hash(plan.settlementJournalLines.map(l=>({...l,debit:Number(l.debit),credit:Number(l.credit)}))))fail('Settlement journal differs from exact persisted reservation');
   const payload={invoice,journal,settlement,fiscalXmlHash:d.xml_integrity_hash,clearedXmlHash:files.get('CLEARED_XML').integrity_hash,draftId:d.business_id,expectedRevision:erp.meta.rev},planHash=Receipt.hash(payload);
   db.exec('INSERT INTO zatca_final_advance_settlement_intents VALUES(?,?,?,?,?,?,?,?)',id,'LOCAL_TEST_ONLY',planHash,erp.meta.rev,JSON.stringify(payload),Receipt.hash(settlement.record),Receipt.hash(postingFor(payload,planHash)),new Date().toISOString());
   store.audit(environment,d.egs_id,id,'isolated_final_settlement_prepared',actor,{planHash});
   return {documentId:id,planHash,officialClearanceVerified:false};
  });
 }
 function applySettlement(environment,id,clone,actor,{failAfterPointer=false}={}){
  const dir=cloneDir(clone),current=State.loadState(dir),intent=db.one('SELECT * FROM zatca_final_advance_settlement_intents WHERE document_id=?',id);
  if(!intent)fail('Durable isolated settlement intent required');
  const {d,binding}=checkedFinal(environment,id),payload=JSON.parse(intent.payload_json),r=payload.settlement.record;
  const cleared=db.one("SELECT bytes,integrity_hash FROM zatca_document_artifacts WHERE document_id=? AND kind='CLEARED_XML'",id);
  if(!cleared||sha(Buffer.from(cleared.bytes))!==cleared.integrity_hash||cleared.integrity_hash!==payload.clearedXmlHash||db.one('SELECT status FROM zatca_document_state WHERE document_id=?',id)?.status!=='CLEARED')fail('Final settlement clearance evidence differs');
  Returned.inspect(Buffer.from(cleared.bytes),d,invoiceHash);
  if(intent.plan_hash!==Receipt.hash(payload)||r.documentId!==id||r.planHash!==binding.plan_hash||payload.fiscalXmlHash!==d.xml_integrity_hash||payload.expectedRevision!==intent.expected_revision)fail('Final settlement intent integrity differs');
  const posting=postingFor(payload,intent.plan_hash);
  if(intent.marker_hash!==Receipt.hash(r)||intent.posting_hash!==Receipt.hash(posting))fail('Final settlement intent digests differ');
  const receipt=db.one('SELECT * FROM zatca_final_advance_settlement_receipts WHERE document_id=?',id);
  const finalize=()=>db.tx(()=>{
   const existing=db.one('SELECT * FROM zatca_final_advance_settlement_receipts WHERE document_id=?',id);
   if(existing){if(existing.plan_hash!==intent.plan_hash||existing.erp_revision!==posting.erpRevision||existing.marker_hash!==Receipt.hash(r)||existing.posting_hash!==Receipt.hash(posting)||db.one('SELECT accounting_state FROM zatca_document_state WHERE document_id=?',id)?.accounting_state!=='POSTED')fail('Final settlement recovery receipt differs');return;}
   db.exec('INSERT INTO zatca_final_advance_settlement_receipts VALUES(?,?,?,?,?,?)',id,intent.plan_hash,posting.erpRevision,Receipt.hash(r),Receipt.hash(posting),new Date().toISOString());
   db.exec("UPDATE zatca_document_state SET accounting_state='POSTED',updated_at=? WHERE document_id=?",new Date().toISOString(),id);
   store.audit(environment,d.egs_id,id,'isolated_final_settlement_posted',actor,{planHash:intent.plan_hash});
  });
  const marker=Settlement.rows(current.data).find(x=>x.documentId===id),linked=Receipt.rows(current.data).find(x=>x.documentId===id);
  if(marker||linked){
   if(!marker||!linked||Receipt.hash(marker)!==Receipt.hash(r)||Receipt.hash(linked)!==Receipt.hash(posting)||current.meta.rev<posting.erpRevision)fail('Final settlement marker differs');
   Settlement.validate(current.data);Receipt.confirmLinked(current.data,posting);finalize();
   return {status:'LOCAL_TEST_SETTLEMENT_ALREADY_POSTED',officialClearanceVerified:false,erpRevision:posting.erpRevision};
  }
  if(receipt||current.meta.rev!==intent.expected_revision)fail('Final settlement revision differs; reconcile');
  verifyBoundStageERP(stage,current);
  const next=structuredClone(current.data);next.invoices.push(payload.invoice);next.journal.push(payload.journal,payload.settlement.journal);next.directInvoiceDrafts=next.directInvoiceDrafts.filter(x=>x.id!==payload.draftId);
  next[Receipt.KEY]=[...Receipt.rows(next),posting];next[Settlement.KEY]=[...Settlement.rows(next),r];
  State.commit(dir,next,current.meta,{role:'admin',username:actor,name:actor},'Isolated bound final settlement',{fiscalReceiptPermit:Receipt.localPermit(posting),advanceSettlementPermit:Settlement.permit(r)});
  if(failAfterPointer)throw Error('Injected failure after isolated ERP settlement pointer');
  const saved=State.loadState(dir);Settlement.validate(saved.data);Receipt.confirmLinked(saved.data,posting);if(saved.meta.rev!==posting.erpRevision)fail('Final settlement committed revision differs');finalize();
  return {status:'LOCAL_TEST_SETTLEMENT_POSTED',officialClearanceVerified:false,erpRevision:posting.erpRevision};
 }
 function verifyAccountingCheckpoint(clone){
  const erp=State.loadState(cloneDir(clone));Recognition.verify(store,erp);
  const settlements=Settlement.validate(erp.data),postings=Receipt.rows(erp.data);
  for(const p of postings)Receipt.confirmLinked(erp.data,p);
  for(const a of db.rows('SELECT b.document_id,d.environment,s.status FROM zatca_advance_document_bindings b JOIN zatca_documents d ON d.id=b.document_id JOIN zatca_document_state s ON s.document_id=d.id')){
   if(a.status==='CLEARED')checkedCleared(a.environment,a.document_id);else checkedAdvance(a.environment,a.document_id);
  }
  for(const f of db.rows('SELECT b.document_id,d.environment,s.status,s.accounting_state FROM zatca_final_advance_bindings b JOIN zatca_documents d ON d.id=b.document_id JOIN zatca_document_state s ON s.document_id=d.id')){
   const {d}=checkedFinal(f.environment,f.document_id);
   if(f.status==='CLEARED'){
    const a=db.one("SELECT bytes,integrity_hash FROM zatca_document_artifacts WHERE document_id=? AND kind='CLEARED_XML'",d.id);
    if(!a||sha(Buffer.from(a.bytes))!==a.integrity_hash)fail('Final cleared artifact missing in recovery checkpoint');Returned.inspect(Buffer.from(a.bytes),d,invoiceHash);
   }
   const i=db.one('SELECT * FROM zatca_final_advance_settlement_intents WHERE document_id=?',d.id),r=db.one('SELECT * FROM zatca_final_advance_settlement_receipts WHERE document_id=?',d.id),marker=settlements.find(x=>x.documentId===d.id),posting=postings.find(x=>x.documentId===d.id);
   if(!i){if(r||marker||posting||f.accounting_state==='POSTED')fail('Orphan final settlement recovery marker');continue;}
   const payload=JSON.parse(i.payload_json),expected=postingFor(payload,i.plan_hash);
   if(Receipt.hash(payload)!==i.plan_hash||Receipt.hash(payload.settlement.record)!==i.marker_hash||Receipt.hash(expected)!==i.posting_hash)fail('Final settlement recovery intent integrity differs');
   if(marker||posting){if(!marker||!posting||Receipt.hash(marker)!==i.marker_hash||Receipt.hash(posting)!==i.posting_hash||erp.meta.rev<expected.erpRevision)fail('Final settlement checkpoint ERP marker differs');}
   else if(erp.meta.rev!==i.expected_revision||f.accounting_state==='POSTED')fail('Final settlement checkpoint lacks committed ERP marker');
   if(r){if(!marker||f.accounting_state!=='POSTED'||r.plan_hash!==i.plan_hash||r.marker_hash!==i.marker_hash||r.posting_hash!==i.posting_hash||r.erp_revision!==expected.erpRevision)fail('Final settlement checkpoint receipt differs');}
   else if(f.accounting_state==='POSTED')fail('Final settlement state lacks durable receipt');
  }
  return erp;
 }
 async function exportAccountingBackup(clone,{key,output}){return exportBoundStageBackup(stage,{key,output,readERP:()=>verifyAccountingCheckpoint(clone)});}
 function recoveredAccountingClone(){if(!recoveredClone)fail('No restored accounting clone');verifyAccountingCheckpoint(recoveredClone);return recoveredClone;}
 return Object.freeze({issue,recordSynthetic,issueFinal,recordFinalSynthetic,createAccountingClone,closeAccountingClone,prepareSettlement,applySettlement,exportAccountingBackup,recoveredAccountingClone});
}
