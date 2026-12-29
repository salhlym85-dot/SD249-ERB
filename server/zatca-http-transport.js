'use strict';
// Implement bounded HTTP response mechanics against the documented offline
// contract. A rendered Sandbox clearance Swagger is documented separately;
// live retrieval, trust validation and official credentials are not verified. Only an explicit isolated test transport may run; there is no
// default fetch, real endpoint transmission, implicit retry or redirect.
const {Buffer}=require('node:buffer');
const contract=require('./zatca-api-contract');
const {parseSandboxToken}=require('./zatca-certificate-inspection');
const {DOMParser}=require('@xmldom/xmldom');
const {NS}=require('./zatca-ubl');
const RENEWAL_X509='http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-x509-token-profile-1.0#X509v3';
const MAX_RESPONSE=4*1024*1024;
const fail=m=>{throw Object.assign(Error(m),{code:'ZATCA_TRANSPORT_DISABLED'});};
const candidateBase=Object.freeze({testOnly:true,currentSwaggerVerified:false,officialOperationVerified:false,permitsFinalization:false});
const unknown=(reason,httpStatus=null)=>({...candidateBase,httpStatus,classification:'OUTCOME_UNKNOWN',reason});
const isAscii=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&/^[\x21-\x7e]+$/.test(v);
function parseProvisioning(status,body){
 if(status!==200||body?.dispositionMessage!=='ISSUED'||!isAscii(String(body?.requestID??''),128)||!isAscii(body.binarySecurityToken,12000)||!isAscii(body.secret,2000)||body.binarySecurityToken.includes(':'))return unknown('UNVERIFIED_PROVISIONING_RESPONSE',status);
 // Keep even synthetic credential bytes out of accidental serialization.
 // This candidate is not an authenticated or verified certificate response.
 const result={...candidateBase,httpStatus:status,classification:'PROVISIONING_CANDIDATE'};
 Object.defineProperty(result,'credentialCandidate',{value:Object.freeze({requestID:String(body.requestID),binarySecurityToken:body.binarySecurityToken,secret:body.secret})});
 return Object.freeze(result);
}
// The examples use nested Base64 X509 token encoding. Validate canonical
// bytes, public-key match and validity, not actual authority trust, protected
// provider binding or revocation. Never enumerate token or secret.
function sandboxCredentialCandidate(body,kind,egsId,expectedSPKI){
 if(!body||!contract.requestId(body.requestID)||!isAscii(body.binarySecurityToken,12000)||!isAscii(body.secret,2000))return {reason:'UNVERIFIED_PROVISIONING_RESPONSE'};
 let inspection;try{inspection=parseSandboxToken(body.binarySecurityToken,expectedSPKI);}catch(err){
  // Never expose remote strings, certificate contents, OTP or secrets. An
  // independently verified X509 public-key mismatch is a distinct hard stop.
  return {reason:err?.rule==='ZATCA_CERTIFICATE_LOCAL'&&err.message==='Certificate public key does not match protected key'?'SANDBOX_CSID_PUBLIC_KEY_MISMATCH':'UNVERIFIED_PROVISIONING_RESPONSE'};
 }
 if(inspection.validity!=='WITHIN_VALIDITY')return {reason:'SANDBOX_CSID_CERTIFICATE_NOT_CURRENT'};
 const c={testOnly:true,environment:'sandbox',kind,egsId,requestID:body.requestID,publicKeyFingerprint:inspection.publicKeyFingerprint,certificateFingerprint:inspection.certificateFingerprint};
 Object.defineProperties(c,{binarySecurityToken:{value:body.binarySecurityToken},secret:{value:body.secret}});
 return {credential:Object.freeze(c)};
}
function sandboxCertificateResponse(operation,status,body,input){
 const fail=reason=>unknown(reason,status);
 if(status===400){
  const errors=body?.errors;
  const codes=operation==='productionCsid'?['Missing-ComplianceSteps','Missing-CurrentCCSID','Invalid-CurrentCCSID','Missing-compliance_request_id','Invalid-ComplianceRequestId']:['Missing-OTP','Invalid-OTP','Missing-CSR','Invalid-CSR',...(operation==='renewCsid'?['Missing-currentCSID','Invalid-currentCSID']:[])];
  if(!body||Object.keys(body).length!==1||!Array.isArray(errors)||!errors.length||errors.length>100||errors.some(e=>!e||!codes.includes(e.code)||typeof e.message!=='string'||!e.message.length||e.message.length>4000))return fail('UNVERIFIED_PROVISIONING_REJECTION');
  // Only codes are safe to surface; remote free text can echo secrets.
  return {...fail('DOCUMENTED_CERTIFICATE_REJECTION'),classification:'PROVISIONING_REJECTION_CANDIDATE',errorCodes:errors.map(e=>e.code)};
 }
 const recheck=operation==='renewCsid'&&status===428;
 const value=recheck?body?.value:body;
 // Actual Developer Sandbox CSID HTTP 200 (29 Dec 2026) contains errors:null.
 // Accept only that observed optional null field for compliance issuance; no
 // new interpretation for renewals or production CSID.
 const allowed=['requestID','dispositionMessage','binarySecurityToken','secret',...(['renewCsid','productionCsid'].includes(operation)?['tokenType']:[]),...((recheck||operation==='complianceCsid')?['errors']:[])];
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))return fail('UNVERIFIED_PROVISIONING_RESPONSE');
 if(recheck&&(Object.keys(body||{}).length!==1||value?.dispositionMessage!=='NOT_COMPLIANT'||value.tokenType!==null||value.errors!==null))return fail('UNVERIFIED_RENEWAL_RECHECK');
 if(!recheck&&(status!==200||value?.dispositionMessage!=='ISSUED'||Object.hasOwn(value,'errors')&&value.errors!==null||operation==='renewCsid'&&value.tokenType!==RENEWAL_X509||operation==='productionCsid'&&Object.hasOwn(value,'tokenType')&&value.tokenType!==RENEWAL_X509))return fail('UNVERIFIED_PROVISIONING_RESPONSE');
 const kind=operation==='complianceCsid'||recheck?'COMPLIANCE':'PRODUCTION';
 const {credential,reason}=sandboxCredentialCandidate(value,kind,input.egsId,input.expectedSPKI);
 if(!credential)return fail(reason);
 if(operation==='productionCsid'&&input.credential.publicKeyFingerprint!==credential.publicKeyFingerprint)return fail('COMPLIANCE_KEY_ASSOCIATION_MISMATCH');
 const result={...candidateBase,httpStatus:status,sandboxRenderedSwaggerDocumented:true,classification:recheck?'RENEWAL_COMPLIANCE_REQUIRED_CANDIDATE':'PROVISIONING_CANDIDATE',operation,requestID:credential.requestID,priorRequestID:input?.credential?.requestID??null,certificateTrustVerified:false,permitsCredentialReplacement:false,...(input.csrEvidence?{csrEvidence:input.csrEvidence}:{})};
 Object.defineProperty(result,'credentialCandidate',{value:credential});return Object.freeze(result);
}
// Bind the observed standard-only response to the exact locally submitted bytes,
// UUID and canonical invoice hash. A simplified/unknown XML document must not
// inherit the standard response contract even if the fixture returns 200.
async function standardIdentity(input){
 try{
  const xml=new TextDecoder('utf-8',{fatal:true}).decode(input.xml);
  if(/<!\s*(DOCTYPE|ENTITY)\b/i.test(xml))return null;
  const doc=new DOMParser({onError:(_l,m)=>{throw Error(m);}}).parseFromString(xml,'application/xml'),root=doc.documentElement;
  if(root.namespaceURI!==NS.ubl||root.localName!=='Invoice')return null;
  const one=(name)=>{const rows=Array.from(root.childNodes).filter(n=>n.nodeType===1&&n.namespaceURI===NS.cbc&&n.localName===name);if(rows.length!==1)throw Error('Ambiguous identity');return rows[0];};
  const type=one('InvoiceTypeCode'),uuid=one('UUID').textContent;
  if(!['388','381','383'].includes(type.textContent)||!/^01[01]{5}$/.test(type.getAttribute('name'))||uuid!==input.uuid)return null;
  const {invoiceHash}=await import('./zatca-hash-node.mjs');
  if(invoiceHash(xml)!==input.invoiceHash)return null;
  return Object.freeze({documentType:type.textContent,uuid,invoiceHash:input.invoiceHash,egsId:input.egsId});
 }catch{return null;}
}
function sandboxInvoiceResponse(operation,status,body,context){
 const fail=reason=>unknown(reason,status);
 const allowed=['validationResults','reportingStatus',...(operation==='complianceInvoice'?['clearanceStatus','qrSellertStatus','qrBuyertStatus']:[])];
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!allowed.includes(k)))return fail('UNVERIFIED_VALIDATION_SCHEMA');
 if(operation==='reporting'&&status===409){
  const exact=contract.documentedReportingDuplicate(body);
  return exact?{...fail('DOCUMENTED_DUPLICATE_REPORTING_REQUIRES_RECONCILIATION'),reconciliationRequired:true}:fail('UNVERIFIED_DUPLICATE_REPORTING_RESPONSE');
 }
 // Actual 29 Dec 2026 Sandbox observed 200 PASS for 388/381/383 and
 // 202 WARNING for 388. These are compliance checks, NOT final clearance.
 if(operation==='complianceInvoice'&&[200,202].includes(status)){
  const identity=context?.standardDocument;if(!identity)return fail(status===200?'STANDARD_COMPLIANCE_SUCCESS_SCHEMA_NOT_VERIFIED':'UNVERIFIED_STANDARD_COMPLIANCE_IDENTITY');
  const fields=['validationResults','reportingStatus','clearanceStatus','qrSellertStatus','qrBuyertStatus'];
  if(Object.keys(body).length!==fields.length||fields.some(k=>!Object.hasOwn(body,k))||body.clearanceStatus!=='CLEARED'||body.reportingStatus!==null||body.qrSellertStatus!==null||body.qrBuyertStatus!==null)return fail('UNVERIFIED_STANDARD_COMPLIANCE_RESPONSE');
  const validation=contract.parseValidation(body,{sandboxStrict:true});
  if(!validation||validation.errors.length||!(status===200&&validation.status==='PASS'&&!validation.warnings.length||status===202&&validation.status==='WARNING'&&validation.warnings.length))return fail('INCONSISTENT_STANDARD_COMPLIANCE_RESPONSE');
  return {...candidateBase,httpStatus:status,classification:'STANDARD_COMPLIANCE_CANDIDATE',identity,validation,standardSandboxEnvelopeObserved:true,permitsFinalization:false};
 }
 const v=contract.parseValidation(body,{sandboxStrict:true});
 if(!v)return fail('UNVERIFIED_VALIDATION_SCHEMA');
 if(status===400&&v.status==='ERROR'&&v.errors.length&&!v.warnings.length&&body.reportingStatus==='NOT_REPORTED'&&(operation==='reporting'||body.clearanceStatus===null&&body.qrSellertStatus===null&&body.qrBuyertStatus===null))return {...candidateBase,httpStatus:status,classification:'REJECTION_CANDIDATE',validation:v};
 if(operation==='reporting'&&[200,202].includes(status)&&body.reportingStatus==='REPORTED'&&!v.errors.length&&((status===200&&v.status==='PASS'&&!v.warnings.length)||(status===202&&v.status==='WARNING'&&v.warnings.length)))return {...candidateBase,httpStatus:status,classification:'REPORTING_CANDIDATE',validation:v};
 return fail('INCONSISTENT_RESPONSE_FIELDS');
}
function classify(operation,status,body,environment,input){
 if(operation==='clearance'){const candidate=contract.classifyClearance(status,body,{environment}),result={...candidate,...candidateBase,httpStatus:status};if(candidate.xmlBytes)Object.defineProperty(result,'xmlBytes',{value:candidate.xmlBytes});return result;}
 if(status===303)return unknown('REDIRECT_NOT_FOLLOWED',status);
 if(status===401)return {...unknown('AUTHENTICATION_FAILURE',status),requiresCredentialReview:true};
 if(status===406)return {...unknown('API_VERSION_REVIEW',status),requiresVersionReview:true};
 if(status===429)return {...unknown('RATE_LIMIT_REVIEW',status),retryCandidate:true};
 if(['complianceCsid','productionCsid','renewCsid'].includes(operation))return environment==='sandbox'?sandboxCertificateResponse(operation,status,body,input):parseProvisioning(status,body);
 if(environment==='sandbox')return sandboxInvoiceResponse(operation,status,body,input);
 if(![200,202,400].includes(status))return unknown('NO_DEFINITIVE_OUTCOME',status);
 const validation=contract.parseValidation(body);
 if(!validation)return unknown('UNVERIFIED_VALIDATION_SCHEMA',status);
 if([200,202].includes(status)&&['PASS','WARNING'].includes(validation.status)&&!validation.errors.length){
  if(operation==='reporting'&&body.reportingStatus!=='REPORTED')return unknown('REPORTING_NOT_CONFIRMED',status);
  if((validation.status==='WARNING')!==Boolean(validation.warnings.length)||(status===202)!==(validation.status==='WARNING'))return unknown('INCONSISTENT_WARNING_STATUS',status);
  return {...candidateBase,httpStatus:status,classification:operation==='reporting'?'REPORTING_CANDIDATE':'COMPLIANCE_CANDIDATE',validation};
 }
 if(status===400&&validation.status==='ERROR'&&validation.errors.length)return {...candidateBase,httpStatus:status,classification:'REJECTION_CANDIDATE',validation};
 return unknown('INCONSISTENT_RESPONSE_FIELDS',status);
}
async function boundedJson(response){
 const length=response.headers.get('content-length');
 if(length&&(!/^\d+$/.test(length)||Number(length)>MAX_RESPONSE))throw Error('RESPONSE_TOO_LARGE');
 if(!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||''))throw Error('UNEXPECTED_CONTENT_TYPE');
 if(!response.body)throw Error('EMPTY_RESPONSE');
 const reader=response.body.getReader();let total=0,parts=[];
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;if(total>MAX_RESPONSE){await reader.cancel();throw Error('RESPONSE_TOO_LARGE');}
   parts.push(value);
  }
  if(!total)throw Error('EMPTY_RESPONSE');
  const bytes=new Uint8Array(total);let i=0;for(const p of parts){bytes.set(p,i);i+=p.byteLength;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 }finally{reader.releaseLock();}
}
function createLocalTransport({isolatedTest,fetchFixture,timeoutMs=5000}={}){
 if(process.env.NODE_ENV!=='test'||isolatedTest!==true||typeof fetchFixture!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<20||timeoutMs>30000)fail('Only explicit isolated API transport is enabled');
 return async function request(operation,environment,input){
  const req=contract.prepare(operation,environment,input);
  const context={egsId:input?.egsId,standardDocument:operation==='complianceInvoice'&&environment==='sandbox'?await standardIdentity(input):null,csrEvidence:req.csrEvidence||null,expectedSPKI:req.verifiedSPKI?Buffer.from(req.verifiedSPKI):input?.expectedSPKI instanceof Uint8Array?Buffer.from(input.expectedSPKI):null,credential:input?.credential?{requestID:input.credential.requestID,publicKeyFingerprint:input.credential.publicKeyFingerprint}:null};
  const controller=new AbortController();let timer;
  const execute=async()=>{
   let response;
   try{
    response=await fetchFixture(req.url,{method:req.method,headers:req.headers,body:JSON.stringify(req.body),redirect:'manual',signal:controller.signal});
    if(!(response instanceof Response))return unknown('INVALID_TRANSPORT_RESPONSE');
    const status=response.status;
    // Never follow a redirect or interpret generic HTTP errors as clearance.
    const sandbox=environment==='sandbox';
    const extra=sandbox?(operation==='clearance'?[208,303]:operation==='reporting'?[409]:operation==='renewCsid'?[428]:[]):[];
    if(![200,202,400,...extra].includes(status))return classify(operation,status,null,environment,context);
    let body;try{body=await boundedJson(response);}catch{return unknown('INVALID_OR_OVERSIZED_RESPONSE',status);}
    return classify(operation,status,body,environment,context);
   }catch(_){return unknown('NETWORK_OUTCOME_UNCERTAIN');}
  };
  try{return await Promise.race([execute(),new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(unknown('NETWORK_TIMEOUT_UNKNOWN'));},timeoutMs);})]);}
  finally{clearTimeout(timer);}
 };
}
module.exports={createLocalTransport};
