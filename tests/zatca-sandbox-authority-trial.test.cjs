'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process'),{X509Certificate}=require('node:crypto');
const {classify,safeShape}=require('../tools/zatca/sandbox-csid-trial.cjs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-synthetic-csid-response-'));
const exe=(...a)=>{const r=spawnSync('openssl',a,{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout;};
try{
 const key=path.join(root,'key.pem'),pem=path.join(root,'cert.pem'),csr=path.join(root,'request.der'),spkiPath=path.join(root,'spki.der');
 exe('ecparam','-name','secp256k1','-genkey','-noout','-out',key);
 exe('req','-new','-x509','-key',key,'-sha256','-days','1','-subj','/CN=Synthetic response','-out',pem);
 exe('req','-new','-key',key,'-sha256','-subj','/CN=Synthetic response','-outform','DER','-out',csr);
 const cert=new X509Certificate(fs.readFileSync(pem)),spki=cert.publicKey.export({type:'spki',format:'der'});fs.writeFileSync(spkiPath,spki);
 const syntheticToken=Buffer.from(cert.raw.toString('base64'),'ascii').toString('base64'),secret='NOT_A_REAL_SECRET';
 const sample={requestID:123,dispositionMessage:'ISSUED',binarySecurityToken:syntheticToken,secret};
 const candidate=classify(200,sample,spki);
 assert.equal(candidate.outcome,'SANDBOX_CSID_ISSUED_KEY_MATCHED');assert.equal(candidate.authorityCertificateTrustVerified,false);assert.equal(candidate.productionEnabled,false);assert.equal(candidate.standardInvoiceComplianceVerified,false);
 assert.ok(!JSON.stringify(candidate).includes(secret)&&!JSON.stringify(candidate).includes(syntheticToken));
 const shape=safeShape({...sample,requestID:'123',tokenType:'arbitrary remote text',errors:null,[secret]:secret},spki);
 assert.equal(shape.requestIdDecimalString,true);assert.equal(shape.disposition,'ISSUED');
 assert.equal(shape.certificateObservation,'PUBLIC_KEY_MATCHED');assert.equal(shape.certificateEncoding,'DOCUMENTED_NESTED_BASE64');
 assert.equal(shape.unknownFieldCount,1);assert.ok(!JSON.stringify(shape).includes(secret)&&!JSON.stringify(shape).includes(syntheticToken)&&!JSON.stringify(shape).includes('arbitrary remote text'));
 assert.equal(safeShape({...sample,binarySecurityToken:cert.raw.toString('base64')},spki).certificateEncoding,'DIRECT_DER_BASE64');
 assert.equal(safeShape({...sample,binarySecurityToken:fs.readFileSync(pem).toString('base64')},spki).certificateEncoding,'PEM_BASE64');
 assert.equal(safeShape(sample,Buffer.from('unrelated')).certificateObservation,'NOT_VERIFIED');

 assert.equal(classify(200,{...sample,secret:''},spki).outcome,'HTTP_200_UNVERIFIED_RESPONSE');
 assert.equal(classify(200,{...sample,binarySecurityToken:'a'},spki).outcome,'HTTP_200_CERTIFICATE_RESPONSE_UNVERIFIED');
 assert.equal(classify(200,{...sample,unexpected:'secret'},spki).outcome,'HTTP_200_UNVERIFIED_RESPONSE');
 assert.equal(classify(200,sample,Buffer.from('wrong')).outcome,'HTTP_200_CERTIFICATE_RESPONSE_UNVERIFIED');
 const rejected=classify(400,{errors:[{code:'Invalid-CSR',message:secret},{code:secret,message:secret}]},spki);
 assert.deepEqual(rejected.documentedErrorCodes,['Invalid-CSR']);assert.ok(!JSON.stringify(rejected).includes(secret));
 for(const s of [null,302,401,429,500,503])assert.equal(classify(s,sample,spki).outcome,'SANDBOX_OUTCOME_UNCERTAIN');
 const script=path.resolve(__dirname,'../tools/zatca/sandbox-csid-trial.cjs');
 const dry=spawnSync(process.execPath,[script,csr,spkiPath],{encoding:'utf8'});assert.equal(dry.status,0);assert.match(dry.stdout,/LOCAL_PROOF_ONLY_NO_REQUEST/);
 const denied=spawnSync(process.execPath,[script,csr,spkiPath,'--submit-sandbox-once'],{encoding:'utf8',env:{...process.env,GITHUB_ACTIONS:'false',GITHUB_RUN_ATTEMPT:'2'}});
 assert.equal(denied.status,1);assert.match(denied.stderr,/blocked/);assert.doesNotMatch(denied.stdout,/SANDBOX_CSID_ISSUED_KEY_MATCHED/);
 console.log('PASS local-only default, actual key-matched fixture, incorrect response/key denial, response redaction, no source of live outcomes, one-shot gate denied outside runner');
}finally{fs.rmSync(root,{recursive:true,force:true});}
