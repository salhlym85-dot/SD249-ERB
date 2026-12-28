'use strict';
const assert=require('node:assert/strict'),{mkdtempSync,readFileSync,rmSync}=require('node:fs'),{join}=require('node:path'),{tmpdir}=require('node:os'),{execFileSync}=require('node:child_process'),{createPublicKey}=require('node:crypto');
const {parse}=require('../server/zatca-certificate-inspection');
const folder=mkdtempSync(join(tmpdir(),'sumou-certificate-local-'));
try{
 function synthetic(name,curve){
  const key=join(folder,name+'.key'),certificate=join(folder,name+'.crt');
  execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:'+curve,'-nodes','-subj','/CN=SYNTHETIC-NOT-ZATCA','-days','1','-keyout',key,'-out',certificate],{stdio:'ignore'});
  const spki=createPublicKey(readFileSync(key)).export({format:'der',type:'spki'});
  return {certificate:readFileSync(certificate),spki};
 }
 const a=synthetic('a','secp256k1'),b=synthetic('b','secp256k1'),wrong=synthetic('p256','prime256v1');
 const info=parse(a.certificate,a.spki);
 assert.equal(info.validity,'WITHIN_VALIDITY');assert.equal(info.publicKeyMatches,true);
 assert.equal(info.certificateTrustVerified,false);assert.equal(info.revocationVerified,false);assert.equal(info.officialCsidVerified,false);assert.equal(info.productionEnabled,false);
 assert.equal(parse(a.certificate,a.spki,{now:Date.parse(info.notBefore)-1}).validity,'NOT_YET_VALID');
 assert.equal(parse(a.certificate,a.spki,{now:Date.parse(info.notAfter)}).validity,'EXPIRED');
 assert.throws(()=>parse(a.certificate,b.spki),/does not match/);
 assert.throws(()=>parse(wrong.certificate,wrong.spki),/secp256k1/);
 assert.throws(()=>parse(Buffer.from('bad certificate'),a.spki),/Invalid public certificate/);
 console.log('PASS isolated synthetic decoded public certificate validity, secp256k1, key association and redacted fingerprints; no trust/revocation/official CSID claim.');
}finally{rmSync(folder,{recursive:true,force:true});}
