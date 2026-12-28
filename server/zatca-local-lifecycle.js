'use strict';
// Durable fiscal lifecycle for isolated, synthetic contract testing. No live
// network transport exists here. A future verified official API adapter may
// reuse the transaction logic; ordinary ERP users cannot reach these methods.
// The explicit test process gate and non-production scope prevent synthetic
// responses from being mistaken for actual ZATCA clearance.
const {randomUUID,createHash}=require('node:crypto');
const {Buffer}=require('node:buffer');
const {COMPANY}=require('./zatca-store');
const {inspect}=require('./zatca-returned-artifact');
const fail=(message,code=409)=>{throw Object.assign(Error(message),{code});};
const at=()=>new Date().toISOString();
const validActor=x=>typeof x==='string'&&x.trim()&&x.length<=100;
const bcopy=x=>Buffer.from(x instanceof ArrayBuffer?new Uint8Array(x):x);
const blob=x=>x.buffer.slice(x.byteOffset,x.byteOffset+x.byteLength);
const sha=x=>createHash('sha256').update(x).digest('hex');
const testEnv=environment=>['sandbox','simulation'].includes(environment);
const cleanCode=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(s)?s:'';
class LocalFiscalLifecycle{
 constructor(store,{canonicalHash,isolatedTest=false}={}){
  if(process.env.NODE_ENV!=='test'||isolatedTest!==true||typeof canonicalHash!=='function')fail('Official submission transport is not enabled',403);
  this.store=store;this.db=store.db;this.canonicalHash=canonicalHash;
 }
 row(environment,documentId){
  if(!testEnv(environment))fail('Production fiscal transmission is disabled',403);
  const r=this.db.one(`SELECT d.*,s.status,s.accounting_state,s.artifact_state,o.state AS job_state,o.attempts,o.not_before FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id JOIN zatca_outbox o ON o.document_id=d.id WHERE d.company_id=? AND d.environment=? AND d.id=?`,COMPANY,environment,documentId);
  if(!r)fail('Fiscal document not found',404);return r;
 }
 checkWho(who){if(!validActor(who))fail('Authenticated actor required',403);}
 audit(d,action,who,detail={}){this.store.audit(d.environment,d.egs_id,d.id,action,who,{testOnly:true,...detail});}
 queue(environment,id,who){
  this.checkWho(who);
  return this.db.tx(()=>{
   const d=this.row(environment,id);if(d.status==='PENDING_CLEARANCE'&&d.job_state==='QUEUED')return {status:d.status};
   if(d.status!=='READY_FOR_CLEARANCE'||d.job_state!=='DISABLED')fail('Document is not eligible for a new submission');
   const t=at();
   this.db.exec("UPDATE zatca_document_state SET status='PENDING_CLEARANCE',updated_at=? WHERE document_id=?",t,id);
   this.db.exec("UPDATE zatca_outbox SET state='QUEUED',not_before=?,updated_at=? WHERE document_id=?",t,t,id);
   this.audit(d,'local_test_queued',who);return {status:'PENDING_CLEARANCE',testOnly:true};
  });
 }
 claim(environment,id,who){
  this.checkWho(who);
  return this.db.tx(()=>{
   const d=this.row(environment,id),t=at();
   if(!['PENDING_CLEARANCE','RETRY_PENDING'].includes(d.status)||d.job_state!=='QUEUED'||d.not_before&&d.not_before>t)return null;
   const bytes=bcopy(d.submitted_xml);if(sha(bytes)!==d.xml_integrity_hash)fail('Submitted artifact integrity failed');
   const attemptId=randomUUID(),correlationId=randomUUID(),number=d.attempts+1;
   this.db.exec("INSERT INTO zatca_submission_attempts VALUES(?,?,?,?,?,?,?,?)",attemptId,id,number,t,null,correlationId,'STARTED',null);
   this.db.exec("UPDATE zatca_document_state SET status='SUBMITTING',updated_at=? WHERE document_id=?",t,id);
   this.db.exec("UPDATE zatca_outbox SET state='CLAIMED',attempts=?,updated_at=? WHERE document_id=?",number,t,id);
   this.audit(d,'local_test_attempt_started',who,{attemptId,number});
   return {attemptId,correlationId,number,documentId:id,uuid:d.uuid,icv:d.icv,invoiceHash:d.invoice_hash,xml:bytes,testOnly:true};
  });
 }
 // External transport never runs in the database transaction. This method is
 // supplied only with an explicit synthetic outcome by an isolated test harness.
 classify(d,result){
  if(!result||result.testOnly!==true)fail('Explicit isolated contract-test evidence required');
  const outcome=String(result.outcome||''),code=cleanCode(result.code),httpStatus=Number.isInteger(result.httpStatus)&&result.httpStatus>=100&&result.httpStatus<=599?result.httpStatus:null;
  const summary={testOnly:true,outcome,code:code||null,httpStatus};
  if(outcome==='UNKNOWN')return {status:'CLEARANCE_UNKNOWN',job:'RECONCILIATION',attempt:'UNKNOWN',summary};
  if(outcome==='REJECTED'){
   if(!code||result.explicitRejection!==true)fail('Explicit rejection evidence required');
   return {status:'REJECTED',job:'DONE',attempt:'REJECTED',summary};
  }
  if(outcome==='RETRY_PENDING'){
   if(result.safeToRetry!==true||!code||!Number.isInteger(result.delaySeconds)||result.delaySeconds<1||result.delaySeconds>3600)fail('Safe retry evidence and bounded delay required');
   return {status:'RETRY_PENDING',job:'QUEUED',attempt:'RETRY_PENDING',notBefore:new Date(Date.now()+result.delaySeconds*1000).toISOString(),summary};
  }
  if(outcome==='OFFICIAL_FALLBACK'){
   if(httpStatus!==303||result.explicitClearanceDisabled!==true||!code)fail('Documented clearance disablement evidence required');
   return {status:'OFFICIAL_FALLBACK_PENDING',job:'RECONCILIATION',attempt:'OFFICIAL_FALLBACK',summary};
  }
  if(outcome==='CLEARED'){
   if(result.mockAuthorityConfirmed!==true||!code)fail('Synthetic authority result missing');
   const associated=inspect(result.clearedXml,d,this.canonicalHash);
   // The test-only adapter can prove structural association, not official signature trust.
   return {status:'CLEARED',job:'DONE',attempt:'CLEARED',summary,associated};
  }
  fail('Unrecognized isolated response outcome');
 }
 finish(environment,id,attemptId,result,who){
  this.checkWho(who);return this.db.tx(()=>{
   const d=this.row(environment,id),attempt=this.db.one('SELECT * FROM zatca_submission_attempts WHERE document_id=? AND id=?',id,attemptId);
   if(!attempt||attempt.outcome!=='STARTED'||d.status!=='SUBMITTING'||d.job_state!=='CLAIMED'||attempt.attempt_number!==d.attempts)fail('Submission attempt is no longer eligible');
   return this.apply(d,attempt,this.classify(d,result),who);
  });
 }
 apply(d,attempt,decision,who){
  const t=at();
  if(decision.associated){
   const a=decision.associated;
   for(const [kind,bytes] of [['CLEARED_XML',a.xmlBytes],['RETURNED_QR',Buffer.from(a.qrPayload,'utf8')],['OFFICIAL_RESPONSE',Buffer.from(JSON.stringify(decision.summary),'utf8')]]){
    this.db.exec('INSERT INTO zatca_document_artifacts VALUES(?,?,?,?,?,?)',randomUUID(),d.id,kind,blob(bytes),sha(bytes),t);
   }
   // Evidence explicitly identifies the synthetic fixture, not ZATCA verification.
   this.db.exec('INSERT INTO zatca_validation_results VALUES(?,?,?,?,?)',randomUUID(),d.id,'SYNTHETIC_CONTRACT_TEST_ONLY',JSON.stringify({status:'PASS',structuralAssociation:'PASS',officialClearanceVerified:false,signatureVerified:false}),t);
  }
  this.db.exec('UPDATE zatca_submission_attempts SET outcome=?,finished_at=?,response_json=? WHERE id=?',decision.attempt,t,JSON.stringify(decision.summary),attempt.id);
  this.db.exec('UPDATE zatca_document_state SET status=?,updated_at=? WHERE document_id=?',decision.status,t,d.id);
  this.db.exec('UPDATE zatca_outbox SET state=?,not_before=?,updated_at=? WHERE document_id=?',decision.job,decision.notBefore||null,t,d.id);
  this.audit(d,'local_test_attempt_finished',who,{attemptId:attempt.id,outcome:decision.attempt});
  return {status:decision.status,accountingState:d.accounting_state,artifactState:d.artifact_state,testOnly:true,officialClearanceVerified:false};
 }
 // Explicit reconciliation observation after a lost response. No new fiscal
 // document, UUID, ICV or XML is created. A distinct evidence attempt is kept.
 reconcile(environment,id,result,who){
  this.checkWho(who);return this.db.tx(()=>{
   const d=this.row(environment,id);
   if(d.status!=='CLEARANCE_UNKNOWN'||d.job_state!=='RECONCILIATION')fail('Document has no uncertain result to reconcile');
   const decision=this.classify(d,result);
   if(!['CLEARED','REJECTED','RETRY_PENDING'].includes(decision.status))fail('Definitive or retry-authorizing reconciliation evidence required');
   if(result.reconciliationEvidence!==true)fail('Reconciliation evidence required');
   const attempt={id:randomUUID(),attempt_number:d.attempts+1},t=at();
   this.db.exec("INSERT INTO zatca_submission_attempts VALUES(?,?,?,?,?,?,?,?)",attempt.id,id,attempt.attempt_number,t,null,randomUUID(),'STARTED',null);
   this.db.exec('UPDATE zatca_outbox SET attempts=?,updated_at=? WHERE document_id=?',attempt.attempt_number,t,id);
   this.audit(d,'local_test_reconciliation_evidence',who,{attemptId:attempt.id});
   return this.apply(d,attempt,decision,who);
  });
 }
 // A crash after claim represents an unknown external result, not rejection
 // and never a licence to issue another document. Recovery is idempotent.
 recover(environment,{olderThanSeconds=120}={},who){
  this.checkWho(who);if(!testEnv(environment)||!Number.isInteger(olderThanSeconds)||olderThanSeconds<1)fail('Invalid recovery scope');
  const cutoff=new Date(Date.now()-olderThanSeconds*1000).toISOString();
  return this.db.tx(()=>{
   const claims=this.db.rows(`SELECT a.id,a.document_id FROM zatca_submission_attempts a JOIN zatca_documents d ON d.id=a.document_id JOIN zatca_outbox o ON o.document_id=d.id JOIN zatca_document_state s ON s.document_id=d.id WHERE d.company_id=? AND d.environment=? AND a.outcome='STARTED' AND a.started_at<=? AND o.state='CLAIMED' AND s.status='SUBMITTING' AND a.attempt_number=o.attempts`,COMPANY,environment,cutoff);
   for(const claim of claims){const d=this.row(environment,claim.document_id);this.apply(d,claim,{status:'CLEARANCE_UNKNOWN',job:'RECONCILIATION',attempt:'UNKNOWN',summary:{testOnly:true,outcome:'UNKNOWN',code:'ABANDONED_CLAIM'}},who);}
   return claims.length;
  });
 }
}
module.exports={LocalFiscalLifecycle};
