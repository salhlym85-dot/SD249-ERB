'use strict';
// Invoked only by the actual temporary-token integration harness. Receives
// public evidence files; Node cannot attest the provider's operational trust.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {createHash,randomUUID,X509Certificate}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const Wire=require('../../../server/zatca-csr-wire');
const {verifySigned}=require('../../../server/zatca-csr-verification');
const {createLocalOnboardingProbe}=require('../../../server/zatca-local-onboarding-probe');
const {FiscalStore}=require('../../../server/zatca-store');
const {createLocalTransport}=require('../../../server/zatca-http-transport');
const root=process.argv[2],read=name=>readFileSync(join(root,name));
const sha=v=>createHash('sha256').update(v).digest('hex');
const sandboxSPKI=read('sandbox-spki.der'),simulationSPKI=read('simulation-spki.der');
const csr=Wire.encodePem(read('sandbox-generic.csr.pem'));
const env='sandbox',egsId='synthetic-bound-csr';
async function main(){
 process.env.NODE_ENV='test';
 const verified=verifySigned(csr,sandboxSPKI);
 assert.equal(verified.signatureVerified,true);assert.equal(verified.publicKeyMatches,true);
 assert.equal(verified.protectedProviderVerified,false);
 assert.throws(()=>verifySigned(csr,simulationSPKI),/does not match/);
 for(let i=0;i<2;i++){
  const sim=Wire.encodeDer(read('simulation-'+i+'.csr.der'));
  const proof=verifySigned(sim,simulationSPKI);assert.equal(proof.signatureVerified,true);assert.equal(proof.publicKeyMatches,true);
  assert.throws(()=>verifySigned(sim,sandboxSPKI),/does not match/);
 }
 console.log('PASS Node exact PKCS#10 proof for actual token-generated generic Sandbox CSR and two distinct simulation profile hypotheses, wrong cross-environment SPKI refused.');
 const certificate=new X509Certificate(read('synthetic-subject.crt'));
 assert.deepEqual(certificate.publicKey.export({format:'der',type:'spki'}),sandboxSPKI);
 const token=Buffer.from(certificate.raw.toString('base64'),'ascii').toString('base64');
 const secret='SYNTHETIC-FIXTURE-NEVER-PERSIST',otp='987650';
 const payload={observationId:randomUUID(),environment:env,egsId,csr,expectedSPKI:sandboxSPKI,otp};
 let calls=0;
 const fetchFixture=async(_url,req)=>{
  calls++;assert.equal(req.redirect,'manual');assert.equal(JSON.parse(req.body).csr,csr);
  return new Response(JSON.stringify({requestID:1234567890123,dispositionMessage:'ISSUED',binarySecurityToken:token,secret}),{status:200,headers:{'content-type':'application/json'}});
 };
 const opts={isolatedTest:true,fetchFixture};
 // Wrong actual independent token key fails BEFORE even the fixture call.
 const transport=createLocalTransport(opts);
 await assert.rejects(()=>transport('complianceCsid',env,{...payload,testOnly:true,expectedSPKI:simulationSPKI}),/does not match/);
 assert.equal(calls,0);
 let db;
 const file=join(root,'isolated-fiscal.sqlite');
 const sql=()=>{db=new DatabaseSync(file);db.exec('PRAGMA foreign_keys=ON');return {exec(q,...p){return db.prepare(q).run(...p);},one(q,...p){return db.prepare(q).get(...p)||null;},rows(q,...p){return db.prepare(q).all(...p);},tx(fn){db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}}};};
 try{
  let adapter=sql(),store=new FiscalStore(adapter);
  store.registerUnit({environment:env,egsId,serial:'SYNTHETIC-PROTECTED-BINDING'},'synthetic-admin');
  let probe=createLocalOnboardingProbe(store,opts);
  const result=await probe(payload,'synthetic-admin');
  assert.equal(calls,1);assert.equal(result.outcome,'STANDARD_COMPLIANCE_SUCCESS_SCHEMA_BLOCKED');
  assert.equal(result.csrDerSha256,verified.csrDerSha256);
  assert.equal(result.publicKeyFingerprint,sha(sandboxSPKI));assert.equal(result.certificateFingerprint,sha(certificate.raw));
  assert.equal(result.requestID,1234567890123);assert.equal(result.standardCompliancePassed,false);assert.equal(result.officialOnboardingVerified,false);assert.equal(result.protectedProviderVerified,false);assert.equal(result.credentialPersisted,false);
  db.close();db=null;adapter=sql();store=new FiscalStore(adapter);probe=createLocalOnboardingProbe(store,opts);
  assert.deepEqual(await probe(payload,'synthetic-admin'),result);assert.equal(calls,1);
  const records=adapter.rows("SELECT detail_json FROM zatca_audit_logs WHERE action LIKE 'local_csr_probe_%'");
  assert.equal(records.length,2);
  for(const row of records){for(const forbidden of [secret,token,csr,'PRIVATE KEY','Authorization','binarySecurityToken'])assert.ok(!row.detail_json.includes(forbidden));assert.ok(!Object.values(JSON.parse(row.detail_json)).includes(otp));}
  assert.equal(adapter.one('SELECT COUNT(*) AS n FROM zatca_certificates').n,0);
  assert.equal(adapter.one('SELECT COUNT(*) AS n FROM zatca_documents').n,0);
  assert.equal(store.sequence(env,egsId).icv,0);
  console.log('PASS actual token CSR -> matching synthetic issuer certificate -> immutable Sandbox stop observation + restart/idempotence; no credential bytes, activation or fiscal mutation.');
 }finally{if(db)db.close();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
