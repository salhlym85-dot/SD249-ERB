'use strict';
// Local isolated proof of the first documented Sandbox step, not registered
// CSID issuance. Existing append-only audit table participates in the fiscal
// checkpoint. Only fixed metadata and cryptographic fingerprints are stored.
// No credential, OTP, raw CSR, response body or HTTP headers are persisted.
const {Buffer}=require('node:buffer');
const {COMPANY}=require('./zatca-store');
const {prepare}=require('./zatca-api-contract');
const {createLocalTransport}=require('./zatca-http-transport');
const fail=m=>{throw Object.assign(Error(m),{code:409,rule:'ZATCA_LOCAL_ONBOARDING_PROBE'});};
const ACTION_START='local_csr_probe_started',ACTION_FINISH='local_csr_probe_finished';
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const stopped=(identity,outcome,extra={})=>({...identity,outcome,...extra,testOnly:true,csrSignatureVerified:true,publicKeyMatches:true,protectedProviderVerified:false,officialOnboardingVerified:false,standardCompliancePassed:false,credentialPersisted:false,productionEnabled:false});
function validateStored(row,identity){
 const d=JSON.parse(row.detail_json);
 const isStart=row.action===ACTION_START;
 const permitted=isStart?['OBSERVATION_STARTED']:['STANDARD_COMPLIANCE_SUCCESS_SCHEMA_BLOCKED','DOCUMENTED_REJECTION_CANDIDATE_STOPPED','OBSERVATION_UNKNOWN_NO_RETRY'];
 if(!permitted.includes(d.outcome))fail('Invalid onboarding observation history');
 let extra={};
 if(d.outcome==='STANDARD_COMPLIANCE_SUCCESS_SCHEMA_BLOCKED'){
  if(!Number.isSafeInteger(d.requestID)||d.requestID<=0||!hex(d.certificateFingerprint))fail('Invalid stored onboarding candidate fingerprints');
  extra={requestID:d.requestID,certificateFingerprint:d.certificateFingerprint};
 }
 const exact=stopped(identity,d.outcome,extra);
 if(Object.keys(d).length!==Object.keys(exact).length||Object.entries(exact).some(([k,v])=>d[k]!==v)||row.document_id!==null)fail('Stored onboarding observation differs');
 return exact;
}
function createLocalOnboardingProbe(store,options){
 if(process.env.NODE_ENV!=='test'||options?.isolatedTest!==true)fail('Local onboarding probe only');
 const request=createLocalTransport(options),db=store.db;
 return async function probe({observationId,environment,egsId,csr,expectedSPKI,otp},who){
  if(!uuid(observationId)||environment!=='sandbox'||typeof who!=='string'||!who.trim()||who.length>100)fail('Invalid isolated onboarding observation scope');
  const payload={testOnly:true,egsId,csr,expectedSPKI:expectedSPKI instanceof Uint8Array?Buffer.from(expectedSPKI):null,otp};
  const validated=prepare('complianceCsid',environment,payload);
  const {csrDerSha256,publicKeyFingerprint}=validated.csrEvidence;
  const identity={observationId:observationId.toLowerCase(),environment,egsId,csrDerSha256,publicKeyFingerprint};
  const read=()=>db.rows("SELECT * FROM zatca_audit_logs WHERE company_id=? AND action IN (?,?) AND json_extract(detail_json,'$.observationId')=? ORDER BY at,id",COMPANY,ACTION_START,ACTION_FINISH,identity.observationId);
  const existing=db.tx(()=>{
   const unit=db.one("SELECT status FROM zatca_egs_units WHERE company_id=? AND environment=? AND egs_id=?",COMPANY,environment,egsId);
   if(unit?.status!=='LOCAL_REGISTERED')fail('Registered isolated EGS unit required');
   const rows=read(),started=rows.filter(x=>x.action===ACTION_START),finished=rows.filter(x=>x.action===ACTION_FINISH);
   if(rows.length){
    if(started.length!==1||finished.length>1)fail('Invalid onboarding observation history');
    for(const row of rows){
     const details=JSON.parse(row.detail_json);
     if(row.environment!==environment||row.egs_id!==egsId||Object.keys(identity).some(k=>details[k]!==identity[k]))fail('Onboarding observation identity differs');
    }
    validateStored(started[0],identity);
    return finished.length?validateStored(finished[0],identity):stopped(identity,'OBSERVATION_UNKNOWN_NO_RETRY');
   }
   if(db.one("SELECT id FROM zatca_audit_logs WHERE company_id=? AND environment=? AND egs_id=? AND action=? LIMIT 1",COMPANY,environment,egsId,ACTION_START))fail('Prior onboarding probe requires verified authority reconciliation; no automatic repeat');
   store.audit(environment,egsId,null,ACTION_START,who,stopped(identity,'OBSERVATION_STARTED'));
   return null;
  });
  if(existing)return existing;
  // External work never runs in a transaction; fixture only. A crash leaves
  // a durable started event; retry cannot reissue even in isolated mode.
  const result=await request('complianceCsid',environment,payload);
  const candidate=result.credentialCandidate;
  const matched=result.classification==='PROVISIONING_CANDIDATE'&&candidate?.environment===environment&&candidate.egsId===egsId&&candidate.kind==='COMPLIANCE'&&result.csrEvidence?.csrDerSha256===csrDerSha256&&candidate.publicKeyFingerprint===publicKeyFingerprint&&hex(candidate.certificateFingerprint)&&Number.isSafeInteger(candidate.requestID)&&candidate.requestID>0;
  const observation=matched?stopped(identity,'STANDARD_COMPLIANCE_SUCCESS_SCHEMA_BLOCKED',{requestID:candidate.requestID,certificateFingerprint:candidate.certificateFingerprint}):stopped(identity,result.classification==='PROVISIONING_REJECTION_CANDIDATE'?'DOCUMENTED_REJECTION_CANDIDATE_STOPPED':'OBSERVATION_UNKNOWN_NO_RETRY');
  return db.tx(()=>{
   const rows=read();if(rows.length!==1||rows[0].action!==ACTION_START)fail('Onboarding observation already finished or corrupted');
   store.audit(environment,egsId,null,ACTION_FINISH,who,observation);
   return observation;
  });
 };
}
module.exports={createLocalOnboardingProbe};
