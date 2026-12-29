'use strict';
// Durable fiscal lifecycle for isolated, synthetic contract testing. No live
// network transport exists here. A future verified official API adapter may
// reuse the transaction logic; ordinary ERP users cannot reach these methods.
// The explicit test process gate and non-production scope prevent synthetic
// responses from being mistaken for actual ZATCA clearance.
const {randomUUID,createHash}=require('node:crypto');
const {Buffer}=require('node:buffer');
const {COMPANY}=require('./zatca-store');
const {inspect,inspectIsolatedAdvance}=require('./zatca-returned-artifact');
const {parseValidation,classifyClearance,documentedReportingDuplicate}=require('./zatca-api-contract');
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
  if(result.sandboxResponse!==undefined)return this.classifySandbox(d,result);
  const outcome=String(result.outcome||''),code=cleanCode(result.code),httpStatus=Number.isInteger(result.httpStatus)&&result.httpStatus>=100&&result.httpStatus<=599?result.httpStatus:null;
  const summary={testOnly:true,outcome,code:code||null,httpStatus};
  if(outcome==='UNKNOWN')return {status:'CLEARANCE_UNKNOWN',job:'RECONCILIATION',attempt:'UNKNOWN',summary};
  if(outcome==='REJECTED'){
   if(!code||result.explicitRejection!==true||httpStatus!==400)fail('Explicit rejection evidence required');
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
   if(result.mockAuthorityConfirmed!==true||!code||httpStatus!==null&&![200,202].includes(httpStatus))fail('Synthetic authority result missing');
   const associated=d.document_type==='386'?inspectIsolatedAdvance(result.clearedXml,d,this.canonicalHash):inspect(result.clearedXml,d,this.canonicalHash);
   // The test-only adapter can prove structural association, not official signature trust.
   return {status:'CLEARED',job:'DONE',attempt:'CLEARED',summary,associated};
  }
  fail('Unrecognized isolated response outcome');
 }
 // A distinct synthetic Sandbox response path uses the supplied rendered
 // Swagger contract, not caller-selected status strings. No real access,
 // signature verification or production authorization is implied.
 classifySandbox(d,result){
  if(d.environment!=='sandbox'||process.env.NODE_ENV!=='test'||result.testOnly!==true)fail('Sandbox contract fixture only');
  const response=result.sandboxResponse,identity=result.requestIdentity,httpStatus=Number.isInteger(response?.httpStatus)&&response.httpStatus>=100&&response.httpStatus<=599?response.httpStatus:null;
  const summary={testOnly:true,sandboxRenderedSwaggerDocumented:true,officialClearanceVerified:false,outcome:'UNKNOWN',code:'SYNTHETIC_SANDBOX_RESPONSE',httpStatus};
  const unknown=reason=>({status:'CLEARANCE_UNKNOWN',job:'RECONCILIATION',attempt:'UNKNOWN',summary:{...summary,reason}});
  const expected={environment:d.environment,egsId:d.egs_id,uuid:d.uuid,invoiceHash:d.invoice_hash,xmlIntegrityHash:d.xml_integrity_hash};
  if(!identity||Object.keys(expected).some(k=>identity[k]!==expected[k])||Object.keys(identity).length!==Object.keys(expected).length||sha(bcopy(d.submitted_xml))!==d.xml_integrity_hash||result.outcome!==undefined)return unknown('SAVED_REQUEST_IDENTITY_DIFFERS');
  summary.requestIdentity=expected;
  const candidate=classifyClearance(httpStatus,response?.body,{environment:'sandbox'});
  summary.classification=candidate.classification;if(candidate.validation)summary.validation=candidate.validation;
  if(candidate.fallbackCandidate)summary.fallbackCandidate=true;
  if(candidate.classification==='REJECTION_CANDIDATE'){
   // A fresh explicit invalid request may be rejected. An earlier uncertain
   // submission is not proven never-cleared merely by a later 400 response.
   if(d.status==='CLEARANCE_UNKNOWN')return unknown('PRIOR_UNCERTAIN_REQUIRES_POSITIVE_RECONCILIATION');
   return {status:'REJECTED',job:'DONE',attempt:'REJECTED',summary:{...summary,outcome:'REJECTED'}};
  }
  if(!['CLEARANCE_CANDIDATE','DUPLICATE_CLEARANCE_CANDIDATE'].includes(candidate.classification))return unknown(candidate.reason||'NON_DEFINITIVE_SANDBOX_RESPONSE');
  if(httpStatus===208&&(d.status!=='CLEARANCE_UNKNOWN'||result.reconciliationEvidence!==true||!this.db.one("SELECT id FROM zatca_submission_attempts WHERE document_id=? AND outcome='UNKNOWN' AND finished_at IS NOT NULL LIMIT 1",d.id)))return unknown('DUPLICATE_REQUIRES_PRIOR_UNCERTAIN_SAVED_REQUEST');
  let associated;
  try{associated=d.document_type==='386'?inspectIsolatedAdvance(candidate.xmlBytes,d,this.canonicalHash):inspect(candidate.xmlBytes,d,this.canonicalHash);}
  catch{return unknown('RETURNED_ARTIFACT_ASSOCIATION_FAILED');}
  return {status:'CLEARED',job:'DONE',attempt:'CLEARED',summary:{...summary,outcome:'CLEARED',returnedXmlIntegrityHash:sha(associated.xmlBytes),signatureVerified:false},associated};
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
  if(decision.localReporting)this.db.exec('INSERT INTO zatca_validation_results VALUES(?,?,?,?,?)',randomUUID(),d.id,'SYNTHETIC_REPORTING_TEST_ONLY',JSON.stringify({status:'PASS',officialReportingVerified:false,officialClearanceVerified:false}),t);
  this.db.exec('UPDATE zatca_submission_attempts SET outcome=?,finished_at=?,response_json=? WHERE id=?',decision.attempt,t,JSON.stringify(decision.summary),attempt.id);
  this.db.exec('UPDATE zatca_document_state SET status=?,updated_at=? WHERE document_id=?',decision.status,t,d.id);
  this.db.exec('UPDATE zatca_outbox SET state=?,not_before=?,updated_at=? WHERE document_id=?',decision.job,decision.notBefore||null,t,d.id);
  this.audit(d,'local_test_attempt_finished',who,{attemptId:attempt.id,outcome:decision.attempt});
  return {status:decision.status,accountingState:d.accounting_state,artifactState:d.artifact_state,testOnly:true,officialClearanceVerified:false,officialReportingVerified:false};
 }
 // Explicit reconciliation observation after a lost response. No new fiscal
 // document, UUID, ICV or XML is created. A distinct evidence attempt is kept.
 reconcile(environment,id,result,who){
  this.checkWho(who);return this.db.tx(()=>{
   const d=this.row(environment,id);
   if(d.status!=='CLEARANCE_UNKNOWN'||d.job_state!=='RECONCILIATION')fail('Document has no uncertain result to reconcile');
   if(this.hasFallbackEvidence(d))fail('Use separate reporting reconciliation after explicit 303');
   const decision=this.classify(d,result);
   if(!['CLEARED','REJECTED','RETRY_PENDING'].includes(decision.status)&&!(decision.status==='CLEARANCE_UNKNOWN'&&decision.summary.sandboxRenderedSwaggerDocumented===true))fail('Definitive or retry-authorizing reconciliation evidence required');
   if(result.reconciliationEvidence!==true)fail('Reconciliation evidence required');
   const attempt={id:randomUUID(),attempt_number:d.attempts+1},t=at();
   this.db.exec("INSERT INTO zatca_submission_attempts VALUES(?,?,?,?,?,?,?,?)",attempt.id,id,attempt.attempt_number,t,null,randomUUID(),'STARTED',null);
   this.db.exec('UPDATE zatca_outbox SET attempts=?,updated_at=? WHERE document_id=?',attempt.attempt_number,t,id);
   this.audit(d,'local_test_reconciliation_evidence',who,{attemptId:attempt.id});
   return this.apply(d,attempt,decision,who);
  });
 }

 // The authority's explicit 303 allows the same standard document to enter
 // reporting. A separate local claim and attempt never creates a replacement
 // UUID/ICV/hash and never manufactures clearance stamps or a QR.
 hasFallbackEvidence(d){
  return !!this.db.one("SELECT id FROM zatca_submission_attempts WHERE document_id=? AND outcome='OFFICIAL_FALLBACK' AND finished_at IS NOT NULL AND json_extract(response_json,'$.httpStatus')=303 LIMIT 1",d.id);
 }
 claimFallback(environment,id,who){
  this.checkWho(who);return this.db.tx(()=>{
   const d=this.row(environment,id),t=at();
   if(d.status!=='OFFICIAL_FALLBACK_PENDING'||d.job_state!=='RECONCILIATION'||d.not_before&&d.not_before>t)return null;
   if(!this.hasFallbackEvidence(d))fail('Explicit 303 evidence required');
   const bytes=bcopy(d.submitted_xml);if(sha(bytes)!==d.xml_integrity_hash)fail('Submitted artifact integrity failed');
   const attemptId=randomUUID(),correlationId=randomUUID(),number=d.attempts+1;
   this.db.exec("INSERT INTO zatca_submission_attempts VALUES(?,?,?,?,?,?,?,?)",attemptId,id,number,t,null,correlationId,'STARTED',null);
   this.db.exec("UPDATE zatca_outbox SET state='CLAIMED',attempts=?,updated_at=? WHERE document_id=?",number,t,id);
   this.audit(d,'local_test_reporting_started',who,{attemptId,number});
   return {attemptId,correlationId,number,documentId:id,uuid:d.uuid,icv:d.icv,invoiceHash:d.invoice_hash,xml:bytes,testOnly:true,route:'REPORTING'};
  });
 }
 classifyFallback(d,result){
  if(!this.hasFallbackEvidence(d)||!result||result.testOnly!==true)fail('Explicit isolated reporting evidence required');
  const outcome=String(result.outcome||''),code=cleanCode(result.code),httpStatus=Number.isInteger(result.httpStatus)&&result.httpStatus>=100&&result.httpStatus<=599?result.httpStatus:null;
  const summary={testOnly:true,outcome,code:code||null,httpStatus,route:'REPORTING'};
  // The 409 documentary body contradicts its description. Keep the same
  // original document and immutable observation; never promote to reported,
  // rejected, retry-authorized or replaceable from this code alone.
  const priorDuplicate=this.db.one("SELECT id FROM zatca_submission_attempts WHERE document_id=? AND outcome='UNKNOWN' AND finished_at IS NOT NULL AND json_extract(response_json,'$.route')='REPORTING' AND json_extract(response_json,'$.httpStatus')=409 LIMIT 1",d.id);
  if(httpStatus===409){
   const expected={environment:d.environment,egsId:d.egs_id,uuid:d.uuid,invoiceHash:d.invoice_hash,xmlIntegrityHash:d.xml_integrity_hash},identity=result.requestIdentity;
   const exact=d.environment==='sandbox'&&identity&&Object.keys(identity).length===Object.keys(expected).length&&Object.keys(expected).every(k=>identity[k]===expected[k])&&sha(bcopy(d.submitted_xml))===d.xml_integrity_hash&&documentedReportingDuplicate(result.response);
   const evidence={...summary,outcome:'UNKNOWN',code:'SYNTHETIC_REPORTING_DUPLICATE_UNKNOWN',reason:exact?'DOCUMENTED_DUPLICATE_REPORTING_REQUIRES_RECONCILIATION':'UNVERIFIED_DUPLICATE_REPORTING_RESPONSE',reconciliationRequired:true,officialReportingVerified:false};
   if(exact)evidence.requestIdentity=expected;
   return {status:'CLEARANCE_UNKNOWN',job:'RECONCILIATION',attempt:'UNKNOWN',summary:evidence};
  }
  if(priorDuplicate)fail('Reporting 409 requires verified authority reconciliation; no synthetic retry, replacement or success permitted');
  if(outcome==='UNKNOWN')return {status:'CLEARANCE_UNKNOWN',job:'RECONCILIATION',attempt:'UNKNOWN',summary};
  if(outcome==='RETRY_PENDING'){
   if(!code||result.safeToRetry!==true||!Number.isInteger(result.delaySeconds)||result.delaySeconds<1||result.delaySeconds>3600)fail('Safe reporting retry evidence required');
   return {status:'OFFICIAL_FALLBACK_PENDING',job:'RECONCILIATION',attempt:'RETRY_PENDING',notBefore:new Date(Date.now()+result.delaySeconds*1000).toISOString(),summary};
  }
  const validation=parseValidation(result.response);
  if(outcome==='REPORTED'&&code&&[200,202].includes(httpStatus)&&result.response?.reportingStatus==='REPORTED'&&validation&&['PASS','WARNING'].includes(validation.status)&&!validation.errors.length&&(validation.status==='WARNING')===Boolean(validation.warnings.length)&&(httpStatus===202)===(validation.status==='WARNING')){
   summary.status=validation.status;summary.warningCount=validation.warnings.length;
   return {status:'REPORTED_UNDER_OFFICIAL_FALLBACK',job:'DONE',attempt:'REPORTED',summary,localReporting:true};
  }
  if(outcome==='REJECTED'&&code&&httpStatus===400&&result.explicitRejection===true&&validation?.status==='ERROR'&&validation.errors.length&&result.response?.reportingStatus==='NOT_REPORTED'&&validation.warnings.length===0){
   if(d.status==='CLEARANCE_UNKNOWN')fail('Prior uncertain reporting requires positive reconciliation, not a later rejection');
   summary.errorCount=validation.errors.length;
   return {status:'REJECTED',job:'DONE',attempt:'REJECTED',summary};
  }
  fail('Unverified or inconsistent synthetic reporting outcome');
 }
 finishFallback(environment,id,attemptId,result,who){
  this.checkWho(who);return this.db.tx(()=>{
   const d=this.row(environment,id),attempt=this.db.one('SELECT * FROM zatca_submission_attempts WHERE document_id=? AND id=?',id,attemptId);
   if(!attempt||attempt.outcome!=='STARTED'||d.status!=='OFFICIAL_FALLBACK_PENDING'||d.job_state!=='CLAIMED'||attempt.attempt_number!==d.attempts)fail('Reporting attempt is no longer eligible');
   return this.apply(d,attempt,this.classifyFallback(d,result),who);
  });
 }
 reconcileFallback(environment,id,result,who){
  this.checkWho(who);return this.db.tx(()=>{
   const d=this.row(environment,id);
   if(d.status!=='CLEARANCE_UNKNOWN'||d.job_state!=='RECONCILIATION'||result?.reconciliationEvidence!==true)fail('Explicit reporting reconciliation evidence required');
   const decision=this.classifyFallback(d,result);if(decision.status==='CLEARANCE_UNKNOWN'&&decision.summary.httpStatus!==409)fail('Reporting reconciliation must reach a definite or safe-retry outcome');
   const attempt={id:randomUUID(),attempt_number:d.attempts+1},t=at();
   this.db.exec("INSERT INTO zatca_submission_attempts VALUES(?,?,?,?,?,?,?,?)",attempt.id,id,attempt.attempt_number,t,null,randomUUID(),'STARTED',null);
   this.db.exec("UPDATE zatca_outbox SET attempts=?,updated_at=? WHERE document_id=?",attempt.attempt_number,t,id);
   this.audit(d,'local_test_reporting_reconciled',who,{attemptId:attempt.id});
   return this.apply(d,attempt,decision,who);
  });
 }
 // A crash after claim represents an unknown external result, not rejection
 // and never a licence to issue another document. Recovery is idempotent.
 recover(environment,{olderThanSeconds=120}={},who){
  this.checkWho(who);if(!testEnv(environment)||!Number.isInteger(olderThanSeconds)||olderThanSeconds<1)fail('Invalid recovery scope');
  const cutoff=new Date(Date.now()-olderThanSeconds*1000).toISOString();
  return this.db.tx(()=>{
   const claims=this.db.rows(`SELECT a.id,a.document_id FROM zatca_submission_attempts a JOIN zatca_documents d ON d.id=a.document_id JOIN zatca_outbox o ON o.document_id=d.id JOIN zatca_document_state s ON s.document_id=d.id WHERE d.company_id=? AND d.environment=? AND a.outcome='STARTED' AND a.started_at<=? AND o.state='CLAIMED' AND s.status IN ('SUBMITTING','OFFICIAL_FALLBACK_PENDING') AND a.attempt_number=o.attempts`,COMPANY,environment,cutoff);
   for(const claim of claims){const d=this.row(environment,claim.document_id);this.apply(d,claim,{status:'CLEARANCE_UNKNOWN',job:'RECONCILIATION',attempt:'UNKNOWN',summary:{testOnly:true,outcome:'UNKNOWN',code:'ABANDONED_CLAIM',...(d.status==='OFFICIAL_FALLBACK_PENDING'?{route:'REPORTING'}:{})}},who);}
   return claims.length;
  });
 }
}
module.exports={LocalFiscalLifecycle};
