'use strict';
// Inspect decoded public certificate bytes from a trusted provider. No API
// token decoding assumption, private key access, network, or trust claim.
// The actual ZATCA chain/revocation/CSR profile remain production gates.
const {X509Certificate,createHash,timingSafeEqual,createPublicKey}=require('node:crypto');
const {Buffer}=require('node:buffer');
function fail(message){throw Object.assign(Error(message),{rule:'ZATCA_CERTIFICATE_LOCAL'});}
function sha(v){return createHash('sha256').update(v).digest('hex');}
function parse(publicCertificate,expectedSPKI,{now=Date.now()}={}){
 if(!(publicCertificate instanceof Uint8Array)||!publicCertificate.length||publicCertificate.length>65536)fail('Decoded public certificate bytes required');
 if(!(expectedSPKI instanceof Uint8Array)||!expectedSPKI.length||expectedSPKI.length>1024)fail('Expected protected-key public SPKI required');
 if(!Number.isFinite(now))fail('Invalid certificate check time');
 let cert,expected;try{cert=new X509Certificate(Buffer.from(publicCertificate));expected=createPublicKey({key:Buffer.from(expectedSPKI),format:'der',type:'spki'});}catch{fail('Invalid public certificate or SPKI');}
 if(cert.publicKey.asymmetricKeyType!=='ec'||expected.asymmetricKeyType!=='ec'||cert.publicKey.asymmetricKeyDetails?.namedCurve!=='secp256k1'||expected.asymmetricKeyDetails?.namedCurve!=='secp256k1')fail('Certificate does not identify required secp256k1 public key');
 const actual=cert.publicKey.export({format:'der',type:'spki'}),wanted=expected.export({format:'der',type:'spki'});
 if(actual.length!==wanted.length||!timingSafeEqual(actual,wanted))fail('Certificate public key does not match protected key');
 const start=Date.parse(cert.validFrom),end=Date.parse(cert.validTo);
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)fail('Certificate validity period invalid');
 const validity=now<start?'NOT_YET_VALID':now>=end?'EXPIRED':'WITHIN_VALIDITY';
 return {certificateFingerprint:sha(cert.raw),publicKeyFingerprint:sha(actual),notBefore:new Date(start).toISOString(),notAfter:new Date(end).toISOString(),validity,
  secondsUntilExpiry:Math.floor((end-now)/1000),curve:'secp256k1',publicKeyMatches:true,certificateTrustVerified:false,revocationVerified:false,officialCsidVerified:false,productionEnabled:false};
}
module.exports={parse};
