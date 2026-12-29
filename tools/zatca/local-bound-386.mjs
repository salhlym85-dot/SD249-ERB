// Canonical advance issue rehearsal on the isolated v12 copy only. A
// real v11 ERP, direct DB handle, or fabricated stage cannot invoke it.
// No production route, official authority result or customer delivery.
import {randomUUID,createHash} from 'node:crypto';
import {hasBoundStageERP,verifyBoundStageERP} from './local-386-migration-rehearsal.mjs';
import {sqliteAdapter} from '../../server/zatca-local-recovery-backup.mjs';
import Store from '../../server/zatca-store.js';
import Source from '../../server/zatca-advance-source.js';
import Advance from '../../server/zatca-advance-reservation.js';
import Recognition from '../../server/zatca-local-advance-recognition.js';
import Receipt from '../../server/zatca-posting-receipt.js';
import Life from '../../server/zatca-local-lifecycle.js';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';
import {createPrepaymentCandidate} from './local-prepayment-xml.mjs';
const fail=m=>{throw Error(m);},sha=b=>createHash('sha256').update(b).digest('hex');
const opened=new WeakSet(),envOK=e=>['sandbox','simulation'].includes(e);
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
export function openBound386Stage(stage,{schemaDir,isolatedTest}={}){
 if(!hasBoundStageERP(stage)||isolatedTest!==true||opened.has(stage))fail('Verified isolated v12 fiscal stage required');
 const db=sqliteAdapter(stage.db);
 db.tx(()=>schema(db));opened.add(stage);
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
 // Deliberately cannot record simulated clearance until the 386-specific
 // returned-artifact association and final allocation rules are verified.
 const rejectOrUnknown=(environment,id,actor,outcome)=>{
  if(!['REJECTED','UNKNOWN'].includes(outcome))fail('Only bound synthetic rejection or uncertainty supported');
  const b=db.one('SELECT * FROM zatca_advance_document_bindings WHERE document_id=?',id),d=db.one('SELECT * FROM zatca_documents WHERE id=?',id);
  if(!b||!d||d.environment!==environment||d.document_type!=='386')fail('Bound advance document required');
  const r=db.one('SELECT * FROM zatca_advance_recognition_receipts WHERE source_id=?',b.source_id),s=JSON.parse(d.snapshot_json),xml=Buffer.from(d.submitted_xml);
  if(!r||Receipt.hash(r)!==b.receipt_hash||Receipt.hash(s.recognitionBinding)!==Receipt.hash({sourceId:b.source_id,sourceHash:b.source_hash,planHash:b.plan_hash,markerHash:b.marker_hash,receiptHash:b.receipt_hash})||sha(xml)!==d.xml_integrity_hash||invoiceHash(xml.toString('utf8'))!==d.invoice_hash)fail('Bound advance document integrity differs');
  lifecycle.queue(environment,id,actor);const a=lifecycle.claim(environment,id,actor);
  return lifecycle.finish(environment,id,a.attemptId,{testOnly:true,outcome,explicitRejection:outcome==='REJECTED',httpStatus:outcome==='REJECTED'?400:null,code:'SYNTHETIC_'+outcome},actor);
 };
 return Object.freeze({issue,rejectOrUnknown});
}
