'use strict';
// Implement bounded HTTP response mechanics against the documented offline
// contract. A rendered Sandbox clearance Swagger is documented separately;
// live retrieval, trust validation and official credentials are not verified. Only an explicit isolated test transport may run; there is no
// default fetch, real endpoint transmission, implicit retry or redirect.
const contract=require('./zatca-api-contract');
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
function classify(operation,status,body,environment){
 if(operation==='clearance'){const candidate=contract.classifyClearance(status,body,{environment}),result={...candidate,...candidateBase,httpStatus:status};if(candidate.xmlBytes)Object.defineProperty(result,'xmlBytes',{value:candidate.xmlBytes});return result;}
 if(status===303)return unknown('REDIRECT_NOT_FOLLOWED',status);
 if(status===401)return {...unknown('AUTHENTICATION_FAILURE',status),requiresCredentialReview:true};
 if(status===429)return {...unknown('RATE_LIMIT_REVIEW',status),retryCandidate:true};
 if(['complianceCsid','productionCsid','renewCsid'].includes(operation))return parseProvisioning(status,body);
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
  const controller=new AbortController();let timer;
  const execute=async()=>{
   let response;
   try{
    response=await fetchFixture(req.url,{method:req.method,headers:req.headers,body:JSON.stringify(req.body),redirect:'manual',signal:controller.signal});
    if(!(response instanceof Response))return unknown('INVALID_TRANSPORT_RESPONSE');
    const status=response.status;
    // Never follow a redirect or interpret generic HTTP errors as clearance.
    const sandboxClearance=operation==='clearance'&&environment==='sandbox';
    if(![200,202,400,...(sandboxClearance?[208,303]:[])].includes(status))return classify(operation,status,null,environment);
    let body;try{body=await boundedJson(response);}catch{return unknown('INVALID_OR_OVERSIZED_RESPONSE',status);}
    return classify(operation,status,body,environment);
   }catch(_){return unknown('NETWORK_OUTCOME_UNCERTAIN');}
  };
  try{return await Promise.race([execute(),new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(unknown('NETWORK_TIMEOUT_UNKNOWN'));},timeoutMs);})]);}
  finally{clearTimeout(timer);}
 };
}
module.exports={createLocalTransport};
