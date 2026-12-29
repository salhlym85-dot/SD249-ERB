'use strict';
// Offline API contract tests only. The published FATOORA manual (pp.30–31)
// identifies the endpoints and Developer Portal manual (Nov 2022, 2.3.10)
// documents request shapes. A user-supplied rendered Sandbox clearance
// Swagger (release 2.1.0) provides documentary evidence for six operations;
// actual live retrieval, simulation and production remain unverified.
// Do not enable any network transport on the strength of these examples.
const {Buffer}=require('node:buffer');
const {decodeBase64}=require('./zatca-returned-artifact');
const {verifySigned}=require('./zatca-csr-verification');
const SANDBOX_ROOT='https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal';
const SANDBOX_DEACTIVATION='Clearance is deactiviated. Please use the /invoices/reporting/single endpoint instead.';
const ROOT=Object.freeze({
 simulation:'https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation',
 production:'https://gw-fatoora.zatca.gov.sa/e-invoicing/core'
});
const OPERATIONS=Object.freeze({
 complianceCsid:{method:'POST',path:'/compliance',otp:true,body:'csr'},
 complianceInvoice:{method:'POST',path:'/compliance/invoices',credential:'COMPLIANCE',body:'invoice'},
 productionCsid:{method:'POST',path:'/production/csids',credential:'COMPLIANCE',body:'request'},
 renewCsid:{method:'PATCH',path:'/production/csids',credential:'PRODUCTION',otp:true,body:'csr'},
 clearance:{method:'POST',path:'/invoices/clearance/single',credential:'PRODUCTION',body:'invoice',clearance:true},
 reporting:{method:'POST',path:'/invoices/reporting/single',credential:'PRODUCTION',body:'invoice'}
});
const fail=message=>{throw Object.assign(Error(message),{code:'ZATCA_OFFLINE_CONTRACT'});};
const goodAscii=(s,max)=>typeof s==='string'&&s.length>0&&s.length<=max&&/^[\x21-\x7e]+$/.test(s);
const uuid4=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(s);
const ops=Object.keys(OPERATIONS);
const requestId=v=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const decimalRequestId=v=>typeof v==='string'&&/^[1-9][0-9]{0,15}$/.test(v)&&requestId(Number(v));
// This old documented hostname is descriptive evidence only. It is not
// admitted to the transport contract pending current official Sandbox Swagger.
function describeHistoricalSandboxCompliance(){
 return Object.freeze({method:'POST',url:'https://gw-apic-gov.gazt.gov.sa/e-invoicing/developer-portal/compliance',documentationVersion:'November 2022',historicalExampleOnly:true,liveEnabled:false,currentSwaggerVerified:false});
}
function describe(operation,environment){
 if(environment==='sandbox'){if(!ops.includes(operation))fail('Sandbox operation documentation not verified');return {method:OPERATIONS[operation].method,url:SANDBOX_ROOT+OPERATIONS[operation].path,liveEnabled:false,currentSwaggerVerified:false,sandboxRenderedSwaggerDocumented:true,sandboxRelease:'2.1.0'};}
 if(!ops.includes(operation)||!Object.hasOwn(ROOT,environment))fail('Unknown or unverified operation/environment');
 const o=OPERATIONS[operation];
 return {method:o.method,url:ROOT[environment]+o.path,liveEnabled:false,currentSwaggerVerified:false};
}
// Non-enumerable request data avoids incidental JSON logging; callers of an
// eventual transport must still protect credentials. Only isolated test input
// can build these offline examples; no request is ever sent by this module.
function prepare(operation,environment,input={}){
 if(process.env.NODE_ENV!=='test'||input.testOnly!==true||!['simulation','sandbox'].includes(environment))fail('Live and production API contract execution disabled');
 const meta=describe(operation,environment),o=OPERATIONS[operation];
 if(environment==='sandbox'&&operation!=='clearance'&&!goodAscii(input.egsId,128))fail('Isolated EGS identity required');
 const language=input.language||'en';if(!['en','ar'].includes(language))fail('Unsupported response language');
 const headers={'Accept-Version':'V2','Accept-Language':language,'Content-Type':'application/json',Accept:'application/json'};
 if(o.otp){if(environment==='sandbox'){
  // Compliance calls document integer OTP; renewal documents string OTP.
  // HTTP headers are strings. Preserve leading zeros rather than coerced numbers.
  if(operation==='complianceCsid'&&Number.isSafeInteger(input.otp)&&input.otp>=100000&&input.otp<=999999)headers.OTP=String(input.otp);
  else if(typeof input.otp==='string'&&/^\d{6}$/.test(input.otp))headers.OTP=input.otp;
  else fail('Invalid sandbox OTP input');
 }else{if(!goodAscii(input.otp,64))fail('Invalid OTP input');headers.OTP=input.otp;}}
 if(o.credential){
  const c=input.credential;
  if(!c||c.testOnly!==true||c.environment!==environment||c.kind!==o.credential||!goodAscii(c.binarySecurityToken,12000)||c.binarySecurityToken.includes(':')||!goodAscii(c.secret,2000))fail('Isolated matching credential required');
  if(environment==='sandbox'&&(operation!=='clearance'||c.egsId!==undefined)&&(c.egsId!==input.egsId||!requestId(c.requestID)))fail('Credential EGS identity must match request');
  headers.Authorization='Basic '+Buffer.from(c.binarySecurityToken+':'+c.secret,'utf8').toString('base64');
 }
 let body,csrEvidence,verifiedSPKI;
 if(o.body==='csr'){
  const suppliedKey=input.expectedSPKI,submittedCsr=input.csr;
  verifiedSPKI=suppliedKey instanceof Uint8Array?Buffer.from(suppliedKey):null;
  csrEvidence=verifySigned(submittedCsr,verifiedSPKI);body={csr:submittedCsr};
 }
 else if(o.body==='request'){if(!goodAscii(input.complianceRequestId,128))fail('Invalid compliance request ID');
  if(environment==='sandbox'&&(!decimalRequestId(input.complianceRequestId)||!requestId(input.credential.requestID)||String(input.credential.requestID)!==input.complianceRequestId))fail('Compliance request ID must match scoped credential');
  body={compliance_request_id:input.complianceRequestId};}
 else {
  if(!uuid4(input.uuid)||decodeBase64(input.invoiceHash,32).length!==32)fail('Invalid fiscal identity');
  if(!(input.xml instanceof Uint8Array)||!input.xml.length||input.xml.length>2000000)fail('Exact submitted XML bytes required');
  body={invoiceHash:input.invoiceHash,uuid:input.uuid,invoice:Buffer.from(input.xml).toString('base64')};
 }
 if(o.clearance)headers['Clearance-Status']='1';
 if(operation==='reporting'){
  if(input.explicitClearanceDisabledTestEvidence!==true)fail('Standard reporting fallback requires explicit authority disablement evidence');
  if(environment==='sandbox')headers['Clearance-Status']='0';
 }
 if(operation==='renewCsid'&&environment==='sandbox'&&!requestId(input.credential.requestID))fail('Renewal requires scoped prior Production CSID identity');
 const request={...meta,operation,testOnly:true,...(csrEvidence?{csrEvidence}: {})};
 Object.defineProperties(request,{headers:{value:Object.freeze(headers)},body:{value:Object.freeze(body)},...(verifiedSPKI?{verifiedSPKI:{value:verifiedSPKI}}:{})});
 return Object.freeze(request);
}
function messages(value,strictType=null){
 if(!Array.isArray(value)||value.length>1000)return null;
 if(value.some(x=>!x||typeof x!=='object'||typeof x.code!=='string'||!x.code||x.code.length>200||typeof x.message!=='string'||x.message.length>4000||typeof x.status!=='string'||strictType&&(x.type!==strictType||x.status!==(strictType==='INFO'?'PASS':strictType)||typeof x.category!=='string'||!x.category||x.category.length>200)))return null;
 return value.map(x=>({code:x.code,message:x.message,status:x.status,type:typeof x.type==='string'?x.type:null,category:typeof x.category==='string'?x.category:null}));
}
function parseValidation(body,{sandboxStrict=false}={}){
 const v=body?.validationResults;if(!v||!['PASS','WARNING','ERROR'].includes(v.status)||sandboxStrict&&(Array.isArray(v)||Object.hasOwn(v,'erroMessages')||Object.hasOwn(v,'erros')))return null;
 const info=messages(v.infoMessages,sandboxStrict?'INFO':null),warnings=messages(v.warningMessages,sandboxStrict?'WARNING':null),errors=messages(v.errorMessages,sandboxStrict?'ERROR':null);
 if(!info||!warnings||!errors||sandboxStrict&&JSON.stringify({info,warnings,errors}).length>256*1024)return null;
 return {status:v.status,info,warnings,errors};
}
function classifyClearance(httpStatus,body,{environment}={}){
 // A documented success candidate is NOT official evidence. The caller must
 // authenticate transport, validate current response schema and verify the
 // returned XML association and trust. No state transition is authorized here.
 const sandbox=environment==='sandbox';
 const base={officialClearanceVerified:false,currentSwaggerVerified:false,permitsFinalization:false,...(sandbox?{sandboxRenderedSwaggerDocumented:true}: {})};
 const unknown=reason=>({...base,classification:'CLEARANCE_UNKNOWN',reason});
 if(httpStatus===303)return sandbox&&body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===1&&body.message===SANDBOX_DEACTIVATION?{...unknown('SANDBOX_DOCUMENTED_DISABLEMENT_REQUIRES_AUTHORITY_VERIFICATION'),fallbackCandidate:true}:unknown('UNVERIFIED_CLEARANCE_DISABLEMENT');
 if(httpStatus===401)return {...unknown('AUTHENTICATION_FAILURE'),requiresCredentialReview:true};
 if(httpStatus===429)return {...unknown('RATE_LIMIT_REVIEW'),retryCandidate:true};
 if(![200,202,400,...(sandbox?[208]:[])].includes(httpStatus))return unknown('NO_DEFINITIVE_OFFICIAL_OUTCOME');
 const validation=parseValidation(body,{sandboxStrict:sandbox});
 if(!validation)return unknown('UNVERIFIED_RESPONSE_SCHEMA');
 if([200,202,...(sandbox?[208]:[])].includes(httpStatus)&&body.clearanceStatus==='CLEARED'&&['PASS','WARNING'].includes(validation.status)&&!validation.errors.length){
  if((validation.status==='WARNING')!==Boolean(validation.warnings.length)||(httpStatus===202)!==(validation.status==='WARNING'))return unknown('INCONSISTENT_WARNING_STATUS');
  let xmlBytes;try{xmlBytes=decodeBase64(body.clearedInvoice);}catch{return unknown('MISSING_OR_INVALID_CLEARED_XML');}
  const candidate={...base,classification:httpStatus===208?'DUPLICATE_CLEARANCE_CANDIDATE':'CLEARANCE_CANDIDATE',warnings:validation.warnings,validation};
  Object.defineProperty(candidate,'xmlBytes',{value:xmlBytes});return candidate;
 }
 if(httpStatus===400&&validation.status==='ERROR'&&validation.errors.length&&body.clearanceStatus==='NOT_CLEARED'&&body.clearedInvoice===null&&!validation.warnings.length)
  return {...base,classification:'REJECTION_CANDIDATE',validation};
 return unknown('INCONSISTENT_RESPONSE_FIELDS');
}
function documentedReportingDuplicate(body){
 if(!body||Object.keys(body).length!==2||!Object.hasOwn(body,'validationResults')||!Object.hasOwn(body,'reportingStatus'))return false;
 const v=body.validationResults,e=v?.errorMessages;
 return body.reportingStatus==='NOT_REPORTED'&&v?.status==='ERROR'&&Object.keys(v).length===4&&Array.isArray(v.infoMessages)&&!v.infoMessages.length&&Array.isArray(v.warningMessages)&&!v.warningMessages.length&&Array.isArray(e)&&e.length===1&&e[0]&&Object.keys(e[0]).length===5&&e[0].type==='ERROR'&&e[0].status==='ERROR'&&e[0].code===null&&e[0].category===null&&e[0].message==='Invoice was already Reported successfully earlier.';
}
module.exports={documentedReportingDuplicate,describe,describeHistoricalSandboxCompliance,prepare,classifyClearance,parseValidation,SANDBOX_DEACTIVATION,requestId};
