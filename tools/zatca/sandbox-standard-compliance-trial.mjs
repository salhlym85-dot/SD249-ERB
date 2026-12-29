// Isolated Developer Sandbox compliance observation. No clearance, PCSIDs,
// ERP data, real customer or seller, production endpoint, retry or persistence.
import https from 'node:https';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import builder from '../../server/zatca-ubl.js';
import store from '../../server/zatca-store.js';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';
import {makeValidator} from '../../server/zatca-xsd-node.mjs';
import contract from '../../server/zatca-api-contract.js';

const URL_FIXED='https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal/compliance/invoices';
const seller={name:'Synthetic Sandbox Company',vatNo:'300000000000003',idScheme:'CRN',idNumber:'1000000001',
 street:'Fictional Sandbox Address',building:'1234',additional:'1234',district:'Synthetic District',city:'Riyadh',postal:'12345',region:'Riyadh',country:'SA'};
const buyer={...seller,name:'Synthetic Sandbox Buyer',vatNo:'300000000000013',idNumber:'1000000002',street:'Fictional Buyer Address',building:'2345',additional:'2345',postal:'23456'};
const flags={thirdParty:false,nominal:false,exported:false,summary:false,selfBilled:false};
export function createStandardCandidate({schemaDir,now=new Date(),uuid=randomUUID()}={}){
 if(!schemaDir)throw Error('Verified UBL schema directory required');
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));
 const issueDate=`${parts.year}-${parts.month}-${parts.day}`,issueTime=`${parts.hour}:${parts.minute}:${parts.second}`;
 const input={businessNumber:'SYNTHETIC-SBX-'+uuid,documentType:'388',flags,seller,buyer,supplyDate:issueDate,paymentMeans:'30',financial:{lines:[{description:'Synthetic equipment rental test only',unitCode:'HUR',quantity:'100',unitPrice:'850',category:'S',rate:'15'}]},storedTotals:{net:'85000.00',vat:'12750.00',total:'97750.00'}};
 const xml=builder.generate(input,{uuid,icv:1,pih:store.INITIAL_PIH,issueDate,issueTime}).xml;
 assert.equal(makeValidator(schemaDir)(xml).status,'PASS');
 // For normal standard documents the authority applies the stamp. Do not
 // imitate an authority stamp, embed example signatures, or generate a QR.
 assert.doesNotMatch(xml,/<(?:ext:UBLExtensions|cac:Signature)\b|<cbc:ID>QR<\/cbc:ID>/);
 const hash=invoiceHash(xml);assert.match(hash,/^[A-Za-z0-9+/]{43}=$/);
 return {uuid,invoiceHash:hash,xml:Buffer.from(xml,'utf8'),net:'85000.00',vat:'12750.00',total:'97750.00',issueDate,issueTime};
}
const enums=new Set(['PASS','WARNING','ERROR','CLEARED','NOT_CLEARED','REPORTED','NOT_REPORTED','NOT_APPLICABLE','SUCCESS','FAILED']);
const safeEnum=v=>v===null?'NULL':v===undefined?'ABSENT':enums.has(v)?v:'UNRECOGNIZED';
export function observeResponse(status,body){
 const base={httpStatus:status,operation:'STANDARD_COMPLIANCE_388',productionEnabled:false,actualClearanceVerified:false,officialStandardComplianceVerified:false};
 const v=body?.validationResults;
 const fields=value=>value&&typeof value==='object'&&!Array.isArray(value)?Object.keys(value).filter(x=>['validationResults','reportingStatus','clearanceStatus','qrSellertStatus','qrBuyertStatus','infoMessages','warningMessages','errorMessages','status','errors'].includes(x)):[];
 const safeMessages=(x)=>Array.isArray(x)?{kind:'array',count:x.length,codes:x.slice(0,100).map(m=>typeof m?.code==='string'&&/^(?:BR-[A-Z0-9-]{1,70}|KSA-[A-Z0-9-]{1,60}|XSD_[A-Z0-9_]{1,64}|[A-Z][A-Z0-9_]{1,60})$/.test(m.code)?m.code:'UNRECOGNIZED')}: {kind:x===null?'null':typeof x,count:null};
 let observed={...base,outcome:'STANDARD_COMPLIANCE_SCHEMA_OBSERVATION_ONLY',bodyKind:body===null?'null':Array.isArray(body)?'array':typeof body,
  knownTopFields:fields(body),unknownTopFieldCount:body&&typeof body==='object'&&!Array.isArray(body)?Object.keys(body).length-fields(body).length:null,
  validationKnownFields:fields(v),validationStatus:safeEnum(v?.status),clearanceStatus:safeEnum(body?.clearanceStatus),reportingStatus:safeEnum(body?.reportingStatus),
  info:safeMessages(v?.infoMessages),warnings:safeMessages(v?.warningMessages),errors:safeMessages(v?.errorMessages)};
 return observed;
}
function sendComplianceOnce(req){
 if(req.url!==URL_FIXED||req.method!=='POST'||req.operation!=='complianceInvoice'||!req.headers.Authorization?.startsWith('Basic ')||req.headers.OTP||req.headers['Clearance-Status']||Object.keys(req.body).sort().join()!=='invoice,invoiceHash,uuid')throw Error('Unexpected compliance request shape');
 const body=JSON.stringify(req.body);
 return new Promise(resolve=>{
  let settled=false,timer,request;
  const finish=x=>{if(settled)return;settled=true;clearTimeout(timer);resolve(x);};
  try{request=https.request(URL_FIXED,{method:'POST',rejectUnauthorized:true,headers:{...req.headers,'Content-Length':Buffer.byteLength(body)}},res=>{
    let n=0,chunks=[];const status=res.statusCode;
    if(!/^application\/json(?:\s*;|$)/i.test(res.headers['content-type']||'')){finish({status,value:null});res.resume();return;}
    res.on('data',chunk=>{n+=chunk.length;if(n>256*1024){finish({status,value:null});res.destroy();}else chunks.push(chunk);});
    res.on('error',()=>finish({status,value:null}));
    res.on('end',()=>{let value=null;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}catch{}finish({status,value});});
   });
   request.once('error',()=>finish({status:null,value:null}));
   timer=setTimeout(()=>{finish({status:null,value:null});request.destroy();},25000);
   request.end(body);
  }catch{finish({status:null,value:null});}
 });
}
export async function runOneStandardCompliance(issued,egsId){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REF!=='refs/heads/dot/zatca-sandbox-standard-invoice-20261229-guard-fixed'||process.env.GITHUB_RUN_ATTEMPT!=='1'||process.env.SUMOU_SANDBOX_SINGLE_TRIAL!=='DOCUMENTED_SYNTHETIC_ONLY'||egsId!=='synthetic-standard-invoice-compliance')throw Error('Standard compliance observation gate denied');
 const {uuid,invoiceHash,xml,net,vat,total}=createStandardCandidate({schemaDir:process.env.ZATCA_UBL_XSD_DIR});
 const credential={testOnly:true,environment:'sandbox',egsId,kind:'COMPLIANCE',requestID:issued.requestID,binarySecurityToken:issued.binarySecurityToken,secret:issued.secret};
 const req=contract.prepare('complianceInvoice','sandbox',{testOnly:true,egsId,credential,uuid,invoiceHash,xml});
 console.log(JSON.stringify({scope:'SYNTHETIC_STANDARD_ONLY',documentType:'388',XSD:'PASS',unsigned:true,invoiceHash,net,vat,total,uuid}));
 const result=await sendComplianceOnce(req);
 console.log(JSON.stringify(observeResponse(result.status,result.value)));
 // Explicit stop after the first standard result. No invoice clearance,
 // production CSID, retries, or authority stamp assumptions.
}
