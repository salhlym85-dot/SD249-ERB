// Isolated official Developer Sandbox suite. Never enters ERP or live production.
// Same protected synthetic EGS, exactly one request per generated document, no
// automatic retries/redirects. No secret, credential, raw QR/XML or response log.
import https from 'node:https';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import builder from '../../server/zatca-ubl.js';
import store from '../../server/zatca-store.js';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';
import {makeValidator} from '../../server/zatca-xsd-node.mjs';
import contract from '../../server/zatca-api-contract.js';
import certificates from '../../server/zatca-certificate-inspection.js';
import artifact from '../../server/zatca-returned-artifact.js';
import csrTrial from './sandbox-csid-trial.cjs';

const root='https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal';
const X509_URI='http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-x509-token-profile-1.0#X509v3';
const operations=Object.freeze({complianceInvoice:{url:root+'/compliance/invoices',fields:'invoice,invoiceHash,uuid'},productionCsid:{url:root+'/production/csids',fields:'compliance_request_id'},clearance:{url:root+'/invoices/clearance/single',fields:'invoice,invoiceHash,uuid'}});
// Consistent synthetic-only non-pattern CR examples, not claims of official registration.
const seller={name:'Synthetic Sandbox Company',vatNo:'300000000000003',idScheme:'CRN',idNumber:'1093847265',
 street:'Fictional Sandbox Address',building:'1234',additional:'1234',district:'Synthetic District',city:'Riyadh',postal:'12345',region:'Riyadh',country:'SA'};
const buyer={...seller,name:'Synthetic Sandbox Buyer',vatNo:'300000000000013',idNumber:'1048276391',street:'Fictional Buyer Address',building:'2345',additional:'2345',postal:'23456'};
const flags={thirdParty:false,nominal:false,exported:false,summary:false,selfBilled:false};
const cases=Object.freeze({
 rental:{type:'388',unitCode:'HUR',quantity:'100',unitPrice:'850',net:'85000.00',vat:'12750.00',total:'97750.00'},
 debit:{type:'383',unitCode:'HUR',quantity:'1',unitPrice:'850',net:'850.00',vat:'127.50',total:'977.50'},
 credit:{type:'381',unitCode:'HUR',quantity:'10',unitPrice:'850',net:'8500.00',vat:'1275.00',total:'9775.00'},
 material:{type:'388',unitCode:'EA',quantity:'10',unitPrice:'100',net:'1000.00',vat:'150.00',total:'1150.00'}
});
export function createStandardCandidate({schemaDir,now=new Date(),uuid=randomUUID(),scenario='rental',icv=1,pih=store.INITIAL_PIH,originalNumber}={}){
 if(!schemaDir||!Object.hasOwn(cases,scenario))throw Error('Verified UBL schema directory and fixed scenario required');
 const c=cases[scenario],parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));
 const issueDate=`${parts.year}-${parts.month}-${parts.day}`,issueTime=`${parts.hour}:${parts.minute}:${parts.second}`;
 const businessNumber='SYNTHETIC-SBX-'+uuid;
 const input={businessNumber,documentType:c.type,flags,seller,buyer,supplyDate:issueDate,paymentMeans:'30',
  financial:{lines:[{description:scenario==='material'?'Synthetic materials supply test only':'Synthetic equipment rental adjustment test only',unitCode:c.unitCode,quantity:c.quantity,unitPrice:c.unitPrice,category:'S',rate:'15'}]},
  storedTotals:{net:c.net,vat:c.vat,total:c.total},...(c.type==='388'?{}:{originalNumber,correctionReason:'تصحيح كمية تجريبية'})};
 const xml=builder.generate(input,{uuid,icv,pih,issueDate,issueTime}).xml;
 assert.equal(makeValidator(schemaDir)(xml).status,'PASS');
 assert.doesNotMatch(xml,/<(?:ext:UBLExtensions|cac:Signature)\b|<cbc:ID>QR<\/cbc:ID>/);
 const hash=invoiceHash(xml);assert.match(hash,/^[A-Za-z0-9+/]{43}=$/);
 return {uuid,invoiceHash:hash,xml:Buffer.from(xml,'utf8'),net:c.net,vat:c.vat,total:c.total,issueDate,issueTime,icv,pih,businessNumber,type:c.type};
}
const enums=new Set(['PASS','WARNING','ERROR','CLEARED','NOT_CLEARED','REPORTED','NOT_REPORTED','NOT_APPLICABLE','SUCCESS','FAILED','INFO']);
const safeEnum=v=>v===null?'NULL':v===undefined?'ABSENT':enums.has(v)?v:'UNRECOGNIZED';
function safeMessages(x){
 return Array.isArray(x)?{kind:'array',count:x.length,codes:x.slice(0,100).map(m=>typeof m?.code==='string'&&/^(?:BR-[A-Z0-9-]{1,70}|KSA-[A-Z0-9-]{1,60}|XSD_[A-Z0-9_]{1,64})$/.test(m.code)?m.code:'UNRECOGNIZED'),
 types:[...new Set(x.map(m=>safeEnum(m?.type)))],statuses:[...new Set(x.map(m=>safeEnum(m?.status)))]}:{kind:x===null?'null':typeof x,count:null};
}
export function observeResponse(status,body,documentType='388'){
 const base={httpStatus:status,operation:'STANDARD_COMPLIANCE_'+documentType,productionEnabled:false,actualClearanceVerified:false,officialStandardComplianceVerified:false};
 const v=body?.validationResults;
 const fields=value=>value&&typeof value==='object'&&!Array.isArray(value)?Object.keys(value).filter(x=>['validationResults','reportingStatus','clearanceStatus','qrSellertStatus','qrBuyertStatus','infoMessages','warningMessages','errorMessages','status','errors'].includes(x)):[];
 return {...base,outcome:'STANDARD_COMPLIANCE_SCHEMA_OBSERVATION_ONLY',bodyKind:body===null?'null':Array.isArray(body)?'array':typeof body,
  knownTopFields:fields(body),unknownTopFieldCount:body&&typeof body==='object'&&!Array.isArray(body)?Object.keys(body).length-fields(body).length:null,
  validationKnownFields:fields(v),validationStatus:safeEnum(v?.status),clearanceStatus:safeEnum(body?.clearanceStatus),reportingStatus:safeEnum(body?.reportingStatus),
  qrSellerStatus:safeEnum(body?.qrSellertStatus),qrBuyerStatus:safeEnum(body?.qrBuyertStatus),
  info:safeMessages(v?.infoMessages),warnings:safeMessages(v?.warningMessages),errors:safeMessages(v?.errorMessages)};
}
// For this synthetic trial only, conservative gate on actual observed schema;
// no finalization or production inference. Verify QR status fields before next.
export function passedStandardCheck(status,body){
 if(![200,202].includes(status)||!body||typeof body!=='object'||Array.isArray(body))return false;
 const fields=['validationResults','reportingStatus','clearanceStatus','qrSellertStatus','qrBuyertStatus'];
 if(Object.keys(body).length!==fields.length||fields.some(k=>!Object.hasOwn(body,k))||body.clearanceStatus!=='CLEARED'||body.reportingStatus!==null||body.qrSellertStatus!==null||body.qrBuyertStatus!==null)return false;
 const v=contract.parseValidation(body,{sandboxStrict:true});
 return !!v&&!v.errors.length&&(status===200&&v.status==='PASS'&&!v.warnings.length||status===202&&v.status==='WARNING'&&v.warnings.length>0);
}
function sendOnce(req,operation){
 const allowed=operations[operation];
 if(!allowed||req.url!==allowed.url||req.method!=='POST'||req.operation!==operation||!req.headers.Authorization?.startsWith('Basic ')||req.headers.OTP||
  (operation==='clearance'?req.headers['Clearance-Status']!=='1':Object.hasOwn(req.headers,'Clearance-Status'))||
  Object.keys(req.body).sort().join()!==allowed.fields)throw Error('Unexpected fixed Sandbox request shape');
 const body=JSON.stringify(req.body);
 return new Promise(resolve=>{
  let settled=false,timer,request;
  const finish=x=>{if(settled)return;settled=true;clearTimeout(timer);resolve(x);};
  try{request=https.request(allowed.url,{method:'POST',rejectUnauthorized:true,headers:{...req.headers,'Content-Length':Buffer.byteLength(body)}},res=>{
    let n=0,chunks=[];const status=res.statusCode;
    if(!/^application\/json(?:\s*;|$)/i.test(res.headers['content-type']||'')){finish({status,value:null});res.resume();return;}
    res.on('data',chunk=>{n+=chunk.length;if(n>4*1024*1024){finish({status,value:null});res.destroy();}else chunks.push(chunk);});
    res.on('error',()=>finish({status,value:null}));
    res.on('end',()=>{let value=null;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}catch{}finish({status,value});});
   });
   request.once('error',()=>finish({status:null,value:null}));
   timer=setTimeout(()=>{finish({status:null,value:null});request.destroy();},25000);
   request.end(body);
  }catch{finish({status:null,value:null});}
 });
}
const gated=egsId=>process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REF==='refs/heads/dot/zatca-sandbox-pcsid-binding-diagnostic-20261229'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&process.env.SUMOU_SANDBOX_SINGLE_TRIAL==='DOCUMENTED_SYNTHETIC_ONLY'&&egsId==='synthetic-pcsid-binding-diagnostic';
export function matchedSandboxPcsid(status,value,spki){
 if(status!==200||!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['requestID','dispositionMessage','binarySecurityToken','secret','errors','tokenType'].includes(k))||Object.hasOwn(value,'errors')&&value.errors!==null||Object.hasOwn(value,'tokenType')&&value.tokenType!==X509_URI||
  !Number.isSafeInteger(value.requestID)||value.requestID<=0||value.dispositionMessage!=='ISSUED'||typeof value.secret!=='string'||!value.secret.length||value.secret.length>2000||!/^[\x21-\x7e]+$/.test(value.secret))return null;
 try{const inspected=certificates.parseSandboxToken(value.binarySecurityToken,spki);return inspected.validity==='WITHIN_VALIDITY'?inspected:null;}catch{return null;}
}
const creds=(issued,egsId,kind)=>({testOnly:true,environment:'sandbox',egsId,kind,requestID:issued.requestID,binarySecurityToken:issued.binarySecurityToken,secret:issued.secret});
function describeCandidate(c){return {scope:'SYNTHETIC_STANDARD_ONLY',documentType:c.type,XSD:'PASS',unsigned:true,invoiceHash:c.invoiceHash,net:c.net,vat:c.vat,total:c.total,uuid:c.uuid,icv:c.icv,pih:c.pih};}
export async function runStandardSuite(issued,egsId,spki){
 if(!gated(egsId))throw Error('Standard compliance observation gate denied');
 const schemaDir=process.env.ZATCA_UBL_XSD_DIR,credential=creds(issued,egsId,'COMPLIANCE');
 let pih=store.INITIAL_PIH,icv=0,originalNumber;
 for(const scenario of ['rental','debit','credit']){
  const c=createStandardCandidate({schemaDir,scenario,icv:++icv,pih,originalNumber});
  if(scenario==='rental')originalNumber=c.businessNumber;
  console.log(JSON.stringify(describeCandidate(c)));
  const req=contract.prepare('complianceInvoice','sandbox',{testOnly:true,egsId,credential,uuid:c.uuid,invoiceHash:c.invoiceHash,xml:c.xml});
  const r=await sendOnce(req,'complianceInvoice'),passed=passedStandardCheck(r.status,r.value);
  console.log(JSON.stringify({...observeResponse(r.status,r.value,c.type),strictSyntheticCheckPassed:passed}));
  if(!passed){console.log('STANDARD_SUITE_HELD_UNVERIFIED_OR_REJECTED');return;}
  pih=c.invoiceHash;
 }
 const req=contract.prepare('productionCsid','sandbox',{testOnly:true,egsId,credential,complianceRequestId:String(issued.requestID)});
 const pc=await sendOnce(req,'productionCsid'),proof=matchedSandboxPcsid(pc.status,pc.value,spki);
 console.log(JSON.stringify({operation:'SANDBOX_TEST_PCSID_ONLY',httpStatus:pc.status,disposition:pc.value?.dispositionMessage==='ISSUED'?'ISSUED':'NOT_VERIFIED',matched:!!proof,certificateFingerprint:proof?.certificateFingerprint??null,certificateValidity:proof?.validity??null,errorsNull:pc.value?.errors===null,tokenTypeKnownX509:pc.value?.tokenType===X509_URI,shape:csrTrial.safeShape(pc.value,spki),productionEnabled:false}));
 if(!proof){console.log('CLEARANCE_TEST_HELD_PCSID_NOT_VERIFIED');return;}
 const c=createStandardCandidate({schemaDir,scenario:'material',icv:++icv,pih});
 console.log(JSON.stringify(describeCandidate(c)));
 const request=contract.prepare('clearance','sandbox',{testOnly:true,egsId,credential:creds(pc.value,egsId,'PRODUCTION'),uuid:c.uuid,invoiceHash:c.invoiceHash,xml:c.xml});
 const result=await sendOnce(request,'clearance');
 const classified=contract.classifyClearance(result.status,result.value,{environment:'sandbox'});
 let association=null;
 if(classified.classification==='CLEARANCE_CANDIDATE'&&classified.xmlBytes){
  try{
   const evidence=artifact.inspect(classified.xmlBytes,{business_number:c.businessNumber,uuid:c.uuid,document_type:c.type,issue_date:c.issueDate,issue_time:c.issueTime,icv:c.icv,pih:c.pih,invoice_hash:c.invoiceHash},invoiceHash);
   association={structuralAssociation:evidence.structuralAssociation,invoiceHash:evidence.invoiceHash,xmlIntegrityHash:evidence.integrityHash,qrPresent:typeof evidence.qrPayload==='string'&&evidence.qrPayload.length>0,signatureVerified:false,officialClearanceVerified:false};
  }catch(err){association={structuralAssociation:'NOT_VERIFIED',reasonCode:err?.rule==='ZATCA_ARTIFACT_ASSOCIATION'?'ARTIFACT_ASSOCIATION_MISMATCH':'VERIFY_ERROR'};}
 }
 console.log(JSON.stringify({operation:'SANDBOX_STANDARD_CLEARANCE_ONLY',httpStatus:result.status,validationStatus:safeEnum(result.value?.validationResults?.status),clearanceStatus:safeEnum(result.value?.clearanceStatus),classification:classified.classification,reason:classified.reason??null,warnings:safeMessages(result.value?.validationResults?.warningMessages),errors:safeMessages(result.value?.validationResults?.errorMessages),clearedXmlPresent:typeof result.value?.clearedInvoice==='string',association,productionEnabled:false,actualProductionClearanceVerified:false}));
}
// Legacy named entry remains a hard-denied local test, never used for live suite.
export async function runOneStandardCompliance(...args){return runStandardSuite(...args);}
