'use strict';
// A single isolated official Developer Sandbox request, not ERP onboarding.
// No live production URL, no user VAT/credentials, no invoice transmission,
// no response body or credential logging, no redirects or retries.
const fs=require('node:fs'),https=require('node:https');
const {createHash,X509Certificate}=require('node:crypto');
const Wire=require('../../server/zatca-csr-wire');
const {prepare}=require('../../server/zatca-api-contract');
const {parseSandboxToken,parse:inspectCertificate}=require('../../server/zatca-certificate-inspection');
const {decodeBase64}=require('../../server/zatca-returned-artifact');
const URL_FIXED='https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal/compliance';
const scope='synthetic-pcsid-binding-diagnostic';

// Independent public-certificate observation only. A parseable mismatched
// certificate is evidence of failure, NEVER a credential to use.
function publicCertificateDiagnostic(token,expectedSPKI){
 const result={outerBase64:false,innerBase64:false,certificateParsed:false,publicKeyMatches:false};
 let outer;try{outer=decodeBase64(token,65536);result.outerBase64=true;}catch{return result;}
 const formats=[];
 try{const inner=outer.toString('ascii');if(Buffer.from(inner,'ascii').equals(outer)){const der=decodeBase64(inner,65536);result.innerBase64=true;formats.push(['DOCUMENTED_NESTED_BASE64',der,true]);}}catch{}
 formats.push(['DIRECT_DER_BASE64',outer,true]);
 if(/^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+\r?\n-----END CERTIFICATE-----\r?\n?$/.test(outer.toString('ascii')))formats.push(['PEM_BASE64',outer,false]);
 for(const [encoding,bytes,der] of formats){
  try{
   const c=new X509Certificate(bytes);if(der&&!c.raw.equals(bytes))continue;
   const key=c.publicKey.export({format:'der',type:'spki'}),start=Date.parse(c.validFrom),end=Date.parse(c.validTo),now=Date.now();
   if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)continue;
   return {...result,certificateParsed:true,encoding,publicKeyMatches:Buffer.from(expectedSPKI).equals(key),keyCurve:c.publicKey.asymmetricKeyDetails?.namedCurve==='secp256k1'?'secp256k1':'OTHER',validity:now<start?'NOT_YET_VALID':now>=end?'EXPIRED':'WITHIN_VALIDITY',certificateFingerprint:createHash('sha256').update(c.raw).digest('hex'),returnedPublicKeyFingerprint:createHash('sha256').update(key).digest('hex'),expectedPublicKeyFingerprint:createHash('sha256').update(expectedSPKI).digest('hex')};
  }catch{}
 }
 return result;
}
// Describe only allowlisted field presence and types. Remote text and unknown
// property keys, tokens, secrets and request IDs are never printed.
const KNOWN_FIELDS=['requestID','requestId','dispositionMessage','binarySecurityToken','secret','tokenType','errors','value','message','result','status'];
const kind=v=>v===null?'null':Array.isArray(v)?'array':typeof v;
function safeShape(value,spki,depth=0){
 const type=kind(value);if(type!=='object')return {kind:type};
 const fields=Object.fromEntries(KNOWN_FIELDS.filter(k=>Object.hasOwn(value,k)).map(k=>[k,kind(value[k])]));
 const id=value.requestID??value.requestId;
 const disposition=['ISSUED','NOT_COMPLIANT','REJECTED'].includes(value.dispositionMessage)?value.dispositionMessage:'NOT_RECOGNIZED';
 const result={kind:type,fields,unknownFieldCount:Object.keys(value).filter(k=>!KNOWN_FIELDS.includes(k)).length,
  requestIdPositiveInteger:Number.isSafeInteger(id)&&id>0,requestIdDecimalString:typeof id==='string'&&/^[1-9]\d{0,15}$/.test(id),
  disposition,secretPresentAscii:typeof value.secret==='string'&&value.secret.length>0&&value.secret.length<=2000&&/^[\x21-\x7e]+$/.test(value.secret),
  certificateObservation:'NOT_VERIFIED'};
 if(typeof value.binarySecurityToken==='string'){
  result.publicCertificateDiagnostic=publicCertificateDiagnostic(value.binarySecurityToken,spki);
  for(const format of ['DOCUMENTED_NESTED_BASE64','DIRECT_DER_BASE64','PEM_BASE64']){
   try{
    let cert;
    if(format==='DOCUMENTED_NESTED_BASE64')cert=parseSandboxToken(value.binarySecurityToken,spki);
    else {
      const bytes=decodeBase64(value.binarySecurityToken,65536);
      if(format==='DIRECT_DER_BASE64'){const parsed=new X509Certificate(bytes);if(!parsed.raw.equals(bytes))continue;}
      else if(!/^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+\r?\n-----END CERTIFICATE-----\r?\n?$/.test(bytes.toString('ascii')))continue;
      cert=inspectCertificate(bytes,spki);
    }
    result.certificateObservation='PUBLIC_KEY_MATCHED';result.certificateEncoding=format;
    result.certificateValidity=cert.validity;result.certificateFingerprint=cert.certificateFingerprint;
    break;
   }catch{}
  }
 }
 if(depth===0&&value.value&&kind(value.value)==='object')result.valueShape=safeShape(value.value,spki,1);
 return result;
}

function classify(status,value,spki){
 const base={httpStatus:status,environment:'sandbox',productionEnabled:false,standardInvoiceComplianceVerified:false,actualClearanceVerified:false,authorityCertificateTrustVerified:false};
 if(status===400){
  const allowed=new Set(['Missing-OTP','Invalid-OTP','Missing-CSR','Invalid-CSR']);
  const codes=Array.isArray(value?.errors)?value.errors.map(x=>x?.code).filter(c=>allowed.has(c)):[];
  return {...base,outcome:'SANDBOX_EXPLICIT_HTTP_REJECTION',documentedErrorCodes:[...new Set(codes)]};
 }
 if(status!==200)return {...base,outcome:'SANDBOX_OUTCOME_UNCERTAIN'};
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['requestID','dispositionMessage','binarySecurityToken','secret','errors'].includes(k))||
  !Number.isSafeInteger(value.requestID)||value.requestID<=0||value.dispositionMessage!=='ISSUED'||Object.hasOwn(value,'errors')&&value.errors!==null||
  typeof value.secret!=='string'||!value.secret.length||value.secret.length>2000||!/^[\x21-\x7e]+$/.test(value.secret))return {...base,outcome:'HTTP_200_UNVERIFIED_RESPONSE'};
 try{
  const inspected=parseSandboxToken(value.binarySecurityToken,spki);
  if(inspected.validity!=='WITHIN_VALIDITY')return {...base,outcome:'HTTP_200_CERTIFICATE_NOT_CURRENT'};
  return {...base,outcome:'SANDBOX_CSID_ISSUED_KEY_MATCHED',requestIdSha256:createHash('sha256').update(String(value.requestID)).digest('hex'),certificateFingerprint:inspected.certificateFingerprint,publicKeyFingerprint:inspected.publicKeyFingerprint,certificateValidity:inspected.validity};
 }catch{return {...base,outcome:'HTTP_200_CERTIFICATE_RESPONSE_UNVERIFIED'};}
}
function sendOnce(prepared){
 if(prepared.url!==URL_FIXED||prepared.method!=='POST'||prepared.operation!=='complianceCsid'||prepared.headers.OTP!=='123345'||prepared.headers.Authorization||Object.keys(prepared.body).join()!=='csr')throw Error('Unexpected sandbox request');
 const body=JSON.stringify(prepared.body);
 return new Promise(resolve=>{
  let settled=false,timer;
  const finish=x=>{if(settled)return;settled=true;clearTimeout(timer);resolve(x);};
  let req;
  try{req=https.request(URL_FIXED,{method:'POST',rejectUnauthorized:true,headers:{...prepared.headers,'Content-Length':Buffer.byteLength(body)}},res=>{
    const status=res.statusCode;let n=0,chunks=[];
    const media=!res.headers['content-type']?'MISSING':/^application\/json(?:\s*;|$)/i.test(res.headers['content-type'])?'JSON':'OTHER';
    if(![200,400].includes(status)||media!=='JSON'){finish({status,value:null,media,jsonParsed:false});res.resume();return;}
    res.on('data',chunk=>{n+=chunk.length;if(n>256*1024){finish({status,value:null,media,jsonParsed:false});res.destroy();}else chunks.push(chunk);});
    res.on('error',()=>finish({status,value:null,media,jsonParsed:false}));
    res.on('end',()=>{let value=null,jsonParsed=false;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));jsonParsed=true;}catch{}finish({status,value,media,jsonParsed,responseBytes:n});});
   });
   req.once('error',()=>finish({status:null,value:null}));
   timer=setTimeout(()=>{finish({status:null,value:null});req.destroy();},20000);
   req.end(body);
  }catch{finish({status:null,value:null});}
 });
}
async function main(){
 const [csrFile,spkiFile,flag,...rest]=process.argv.slice(2);
 if(!csrFile||!spkiFile||rest.length||flag&&flag!=='--submit-sandbox-once')throw Error('Invalid trial arguments');
 process.env.NODE_ENV='test';
 const spki=fs.readFileSync(spkiFile),csr=Wire.encodeDer(fs.readFileSync(csrFile));
 const prepared=prepare('complianceCsid','sandbox',{testOnly:true,egsId:scope,csr,expectedSPKI:spki,otp:123345});
 console.log(JSON.stringify({scope:'SYNTHETIC_SANDBOX_ONLY',csrSignatureVerified:prepared.csrEvidence.signatureVerified,publicKeyMatches:prepared.csrEvidence.publicKeyMatches,csrDerSha256:prepared.csrEvidence.csrDerSha256,officialProfileVerified:false}));
 if(!flag){console.log('LOCAL_PROOF_ONLY_NO_REQUEST');return;}
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REF!=='refs/heads/dot/zatca-sandbox-pcsid-binding-diagnostic-20261229'||process.env.GITHUB_RUN_ATTEMPT!=='1'||process.env.SUMOU_SANDBOX_SINGLE_TRIAL!=='DOCUMENTED_SYNTHETIC_ONLY')throw Error('Authority trial gate denied');
 const r=await sendOnce(prepared);
 const classified=classify(r.status,r.value,spki);
 console.log(JSON.stringify({...classified,responseContentClass:r.media||'NO_RESPONSE',jsonParsed:r.jsonParsed===true,responseBytes:r.responseBytes??null,responseShape:safeShape(r.value,spki)}));
 if(classified.outcome==='SANDBOX_CSID_ISSUED_KEY_MATCHED'){
   const {runStandardSuite}=await import('./sandbox-standard-compliance-trial.mjs');
   await runStandardSuite(r.value,scope,spki);
 }else console.log('STANDARD_TEST_HELD_CSID_NOT_VERIFIED');

}
if(require.main===module)main().catch(()=>{console.error('Sandbox trial blocked; no automatic retry');process.exitCode=1;});
module.exports={classify,safeShape,publicCertificateDiagnostic};
