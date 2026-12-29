import assert from 'node:assert/strict';
import {randomUUID,createHash,createPublicKey,X509Certificate} from 'node:crypto';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import CsrWire from '../server/zatca-csr-wire.js';
import api from '../server/zatca-http-transport.js';
import builder from '../server/zatca-ubl.js';
import store from '../server/zatca-store.js';
import {invoiceHash as canonicalHash} from '../server/zatca-hash-node.mjs';
const {createLocalTransport}=api;
const env='simulation',testOnly=true,uuid=randomUUID(),xml=Buffer.from('<Invoice>synthetic fixture</Invoice>'),invoiceHash=createHash('sha256').update(xml).digest('base64');
const credential={testOnly,environment:env,kind:'PRODUCTION',binarySecurityToken:'synthetic-token',secret:'synthetic-secret'},input={testOnly,uuid,xml,invoiceHash,credential};
const valid={status:'PASS',infoMessages:[],warningMessages:[],errorMessages:[]};
const cleared={clearanceStatus:'CLEARED',clearedInvoice:xml.toString('base64'),validationResults:valid};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
assert.throws(()=>createLocalTransport({isolatedTest:true,fetchFixture:async()=>json(cleared)}));
process.env.NODE_ENV='test';
assert.throws(()=>createLocalTransport({isolatedTest:true}));
let calls=0;const client=createLocalTransport({isolatedTest:true,fetchFixture:async(url,req)=>{
 calls++;assert.equal(url,'https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation/invoices/clearance/single');assert.equal(req.method,'POST');assert.equal(req.redirect,'manual');
 assert.equal(req.headers['Accept-Version'],'V2');assert.deepEqual(JSON.parse(req.body),{invoiceHash,uuid,invoice:xml.toString('base64')});return json(cleared);
}});
await assert.rejects(()=>client('clearance','production',input));assert.equal(calls,0);
const pass=await client('clearance',env,input);assert.equal(calls,1);assert.equal(pass.classification,'CLEARANCE_CANDIDATE');assert.equal(pass.permitsFinalization,false);
const test=async(response,op='clearance',payload=input)=>{
 const c=createLocalTransport({isolatedTest:true,fetchFixture:async()=>response});return c(op,env,payload);
};
for(const status of [301,302,303,307,400,401,413,429,500,503]){const r=await test(new Response(null,{status,headers:{Location:'https://example.invalid'}}));assert.equal(r.permitsFinalization,false);assert.notEqual(r.classification,'CLEARANCE_CANDIDATE');}
assert.equal((await test(new Response('bad',{status:200,headers:{'Content-Type':'text/html'}}))).classification,'OUTCOME_UNKNOWN');
assert.equal((await test(new Response('{}',{status:200,headers:{'Content-Type':'application/json','Content-Length':'5000000'}}))).reason,'INVALID_OR_OVERSIZED_RESPONSE');
assert.equal((await test(new Response('{',{status:200,headers:{'Content-Type':'application/json'}}))).reason,'INVALID_OR_OVERSIZED_RESPONSE');
const huge=new ReadableStream({start(c){c.enqueue(new Uint8Array(4*1024*1024));c.enqueue(new Uint8Array(1));c.close();}});
assert.equal((await test(new Response(huge,{status:200,headers:{'Content-Type':'application/json'}}))).reason,'INVALID_OR_OVERSIZED_RESPONSE');
const csr=CsrWire.encodePem(readFileSync(new URL('./fixtures/zatca-synthetic-public.csr.pem',import.meta.url)));
const oldPublic=spawnSync('openssl',['req','-inform','DER','-pubkey','-noout'],{input:CsrWire.inspect(csr).derBytes});assert.equal(oldPublic.status,0);const oldSPKI=createPublicKey(oldPublic.stdout).export({format:'der',type:'spki'});
const p=await test(json({requestID:123,dispositionMessage:'ISSUED',binarySecurityToken:'synthetic-public-certificate',secret:'synthetic-provisioning-secret'}),'complianceCsid',{testOnly,otp:'000000',csr,expectedSPKI:oldSPKI});
assert.equal(p.classification,'PROVISIONING_CANDIDATE');assert.equal(p.officialOperationVerified,false);assert.ok(!JSON.stringify(p).includes('synthetic-provisioning-secret'));
const reporting=await test(json({reportingStatus:'REPORTED',validationResults:valid}),'reporting',{...input,explicitClearanceDisabledTestEvidence:true});assert.equal(reporting.classification,'REPORTING_CANDIDATE');assert.equal(reporting.permitsFinalization,false);
assert.equal((await test(json({reportingStatus:'REPORTED',validationResults:valid},202),'reporting',{...input,explicitClearanceDisabledTestEvidence:true})).classification,'OUTCOME_UNKNOWN');
const timed=createLocalTransport({isolatedTest:true,timeoutMs:25,fetchFixture:async()=>new Promise(()=>{})});assert.equal((await timed('clearance',env,input)).reason,'NETWORK_TIMEOUT_UNKNOWN');
const net=createLocalTransport({isolatedTest:true,fetchFixture:async()=>{throw Error('sensitive synthetic error never logged')}});const failure=await net('clearance',env,input);assert.equal(failure.reason,'NETWORK_OUTCOME_UNCERTAIN');assert.ok(!JSON.stringify(failure).includes('sensitive'));
const sandboxInput={...input,credential:{...credential,environment:'sandbox'}};
const sandboxClient=body=>createLocalTransport({isolatedTest:true,fetchFixture:async(url,req)=>{assert.equal(url,'https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal/invoices/clearance/single');assert.equal(req.redirect,'manual');return body;}});
const dup=await sandboxClient(json(cleared,208))('clearance','sandbox',sandboxInput);assert.equal(dup.classification,'DUPLICATE_CLEARANCE_CANDIDATE');assert.deepEqual(dup.xmlBytes,xml);assert.equal(dup.officialOperationVerified,false);
assert.equal((await sandboxClient(json({...cleared,clearedInvoice:null},208))('clearance','sandbox',sandboxInput)).classification,'CLEARANCE_UNKNOWN');
assert.equal((await sandboxClient(new Response('not json',{status:208,headers:{'Content-Type':'text/html'}}))('clearance','sandbox',sandboxInput)).reason,'INVALID_OR_OVERSIZED_RESPONSE');
assert.equal((await sandboxClient(json({message:'Clearance is deactiviated. Please use the /invoices/reporting/single endpoint instead.'},303))('clearance','sandbox',sandboxInput)).fallbackCandidate,true);
assert.equal((await sandboxClient(json({message:'redirect'},303))('clearance','sandbox',sandboxInput)).fallbackCandidate,undefined);
assert.equal((await test(json(cleared,208))).classification,'CLEARANCE_UNKNOWN');
console.log('PASS sandbox documented 208 response body retained non-enumerably, strict 303 JSON evidence without redirect, malformed responses unknown; no real transport.');
console.log('PASS bounded isolated transport for documented API contract: exact request bytes/headers, redirect disabled, 303/401/429/5xx unknown, malformed/oversized JSON, timeout, secret redaction, no actual network or official finalization.');
const egsId='EGS-LOCAL-TEST';
const tmp=mkdtempSync(join(tmpdir(),'sumou-sandbox-contract-'));
let expectedSPKI,localCSR,token;
try{
 const key=join(tmp,'synthetic.key'),crt=join(tmp,'synthetic.crt'),req=join(tmp,'synthetic.csr');
 execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:secp256k1','-nodes','-subj','/CN=SYNTHETIC-NOT-ZATCA','-days','1','-keyout',key,'-out',crt],{stdio:'ignore'});
 execFileSync('openssl',['req','-new','-key',key,'-subj','/CN=SYNTHETIC-NOT-ZATCA','-out',req],{stdio:'ignore'});
 const certificate=new X509Certificate(readFileSync(crt));expectedSPKI=certificate.publicKey.export({format:'der',type:'spki'});
 token=Buffer.from(certificate.raw.toString('base64'),'ascii').toString('base64');localCSR=CsrWire.encodePem(readFileSync(req));
}finally{rmSync(tmp,{recursive:true,force:true});}
const scoped={...sandboxInput.credential,egsId,requestID:101,publicKeyFingerprint:createHash('sha256').update(expectedSPKI).digest('hex')},compliance={...scoped,kind:'COMPLIANCE'};
const scope={testOnly,egsId,expectedSPKI},provision={...scope,csr:localCSR,otp:'000000'};
const issuance={...scope,credential:compliance,complianceRequestId:'101'},renewal={...provision,credential:scoped};
const sandReport={...sandboxInput,...scope,credential:scoped,explicitClearanceDisabledTestEvidence:true};
const sandCompliance={...sandboxInput,...scope,credential:compliance};

const issued={requestID:1234567890123,dispositionMessage:'ISSUED',binarySecurityToken:token,secret:'synthetic-private-secret'};
const tlsType='http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-x509-token-profile-1.0#X509v3';
const fixture=(op,body,status=200,payload=provision)=>createLocalTransport({isolatedTest:true,fetchFixture:async(url,request)=>{
 assert.ok(url.startsWith('https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal/'));
 assert.equal(request.redirect,'manual');assert.equal(request.headers['Accept-Version'],'V2');
 if(op==='reporting')assert.equal(request.headers['Clearance-Status'],'0');
 if(op==='renewCsid')assert.equal(request.method,'PATCH');
 return json(body,status);
}})(op,'sandbox',payload);
for(const [op,payload,expectedKind] of [['complianceCsid',provision,'COMPLIANCE'],['productionCsid',issuance,'PRODUCTION'],['renewCsid',renewal,'PRODUCTION']]){
 const body=op==='renewCsid'?{...issued,tokenType:tlsType}:issued;
 const candidate=await fixture(op,body,200,payload);
 assert.equal(candidate.classification,'PROVISIONING_CANDIDATE');assert.equal(candidate.credentialCandidate.kind,expectedKind);
 assert.equal(candidate.credentialCandidate.requestID,issued.requestID);assert.equal(candidate.credentialCandidate.egsId,egsId);
 assert.equal(candidate.permitsCredentialReplacement,false);assert.equal(candidate.certificateTrustVerified,false);
 for(const serialized of [JSON.stringify(candidate),JSON.stringify(candidate.credentialCandidate)]){assert.ok(!serialized.includes(token));assert.ok(!serialized.includes(issued.secret));}
 for(const id of [null,'123',0,-1,1.1,Number.MAX_SAFE_INTEGER+1])assert.equal((await fixture(op,{...body,requestID:id},200,payload)).classification,'OUTCOME_UNKNOWN');
 for(const bad of [{...body,secret:''},{...body,binarySecurityToken:'not/base64!'},{...body,dispositionMessage:'NOT_COMPLIANT'},{...body,errors:[{}]}])assert.equal((await fixture(op,bad,200,payload)).classification,'OUTCOME_UNKNOWN');
 const rejected=await fixture(op,{errors:[{code:op==='productionCsid'?'Missing-ComplianceSteps':'Invalid-OTP',message:'Do not echo '+issued.secret}]},400,payload);
 assert.equal(rejected.classification,'PROVISIONING_REJECTION_CANDIDATE');assert.ok(!JSON.stringify(rejected).includes(issued.secret));
 assert.equal((await fixture(op,{errors:[]},400,payload)).classification,'OUTCOME_UNKNOWN');
 assert.equal((await fixture(op,{...body,errors:[{code:'Invalid-OTP',message:'bad'}]},400,payload)).classification,'OUTCOME_UNKNOWN');
}
// Actual 200 Sandbox response on 29 Dec contained an explicit null errors
// property; preserve the exact signature/credential binding and fail closed for
// non-null errors, unknown fields or other operation schemas.
const observedCsid=await fixture('complianceCsid',{...issued,errors:null},200,provision);
assert.equal(observedCsid.classification,'PROVISIONING_CANDIDATE');
assert.equal(observedCsid.credentialCandidate.kind,'COMPLIANCE');
assert.equal(observedCsid.officialOperationVerified,false);
assert.equal(observedCsid.certificateTrustVerified,false);
assert.ok(!JSON.stringify(observedCsid).includes(issued.secret)&&!JSON.stringify(observedCsid).includes(token));
for(const errors of [[],{},'null',false,[{code:'Invalid-CSR'}]])assert.equal((await fixture('complianceCsid',{...issued,errors},200,provision)).classification,'OUTCOME_UNKNOWN');
assert.equal((await fixture('complianceCsid',{...issued,errors:null,unknown:true},200,provision)).classification,'OUTCOME_UNKNOWN');
assert.equal((await fixture('productionCsid',{...issued,errors:null},200,issuance)).classification,'OUTCOME_UNKNOWN');
// Actual Sandbox PCSID 200 included the known X509 tokenType but returned a
// certificate for a different public key. Accept the observed envelope only
// when the independent expected public key exactly matches; fail closed otherwise.
const actualPcsidShape={...issued,tokenType:tlsType};
const pcMatched=await fixture('productionCsid',actualPcsidShape,200,issuance);
assert.equal(pcMatched.classification,'PROVISIONING_CANDIDATE');assert.equal(pcMatched.permitsCredentialReplacement,false);
assert.equal((await fixture('productionCsid',{...actualPcsidShape,tokenType:'unknown'},200,issuance)).classification,'OUTCOME_UNKNOWN');
const mismatch=await fixture('productionCsid',actualPcsidShape,200,{...issuance,expectedSPKI:oldSPKI});
assert.equal(mismatch.classification,'OUTCOME_UNKNOWN');assert.equal(mismatch.reason,'SANDBOX_CSID_PUBLIC_KEY_MISMATCH');assert.equal(mismatch.credentialCandidate,undefined);assert.equal(mismatch.permitsFinalization,false);
assert.ok(!JSON.stringify(mismatch).includes(issued.secret)&&!JSON.stringify(mismatch).includes(token));

assert.equal((await fixture('renewCsid',issued,200,renewal)).classification,'OUTCOME_UNKNOWN');
await assert.rejects(()=>fixture('complianceCsid',issued,200,{...provision,expectedSPKI:undefined}),/expected CSR public SPKI/);
await assert.rejects(()=>fixture('complianceCsid',issued,200,{...provision,expectedSPKI:Buffer.alloc(88)}),/does not match/);
assert.equal((await fixture('productionCsid',issued,200,{...issuance,credential:{...compliance,publicKeyFingerprint:'not-matching'}})).reason,'COMPLIANCE_KEY_ASSOCIATION_MISMATCH');
assert.equal((await fixture('complianceCsid',{...issued,binarySecurityToken:Buffer.from('arbitrary content').toString('base64')},200,provision)).classification,'OUTCOME_UNKNOWN');
const recheckBody={value:{...issued,dispositionMessage:'NOT_COMPLIANT',tokenType:null,errors:null}};
const recheck=await fixture('renewCsid',recheckBody,428,renewal);
assert.equal(recheck.classification,'RENEWAL_COMPLIANCE_REQUIRED_CANDIDATE');assert.equal(recheck.credentialCandidate.kind,'COMPLIANCE');assert.equal(recheck.priorRequestID,101);assert.equal(recheck.permitsCredentialReplacement,false);
assert.ok(!JSON.stringify(recheck).includes(issued.secret));
for(const bad of [issued,{value:{...recheckBody.value,dispositionMessage:'ISSUED'}},{value:{...recheckBody.value,errors:[]}}])assert.equal((await fixture('renewCsid',bad,428,renewal)).classification,'OUTCOME_UNKNOWN');
const report={reportingStatus:'REPORTED',validationResults:valid},warning={type:'WARNING',code:'TEST',category:'KSA',message:'Warning',status:'WARNING'},error={type:'ERROR',code:'TEST',category:'KSA',message:'Rejected',status:'ERROR'};
assert.equal((await fixture('reporting',report,200,sandReport)).classification,'REPORTING_CANDIDATE');
assert.equal((await fixture('reporting',{...report,validationResults:{...valid,status:'WARNING',warningMessages:[warning]}},202,sandReport)).classification,'REPORTING_CANDIDATE');
const rejectedReport={reportingStatus:'NOT_REPORTED',validationResults:{...valid,status:'ERROR',errorMessages:[error]}};
assert.equal((await fixture('reporting',rejectedReport,400,sandReport)).classification,'REJECTION_CANDIDATE');
for(const bad of [report,{...rejectedReport,reportingStatus:'REPORTED'},{validationResults:rejectedReport.validationResults},{...rejectedReport,validationResults:{...rejectedReport.validationResults,warningMessages:[warning]}}])assert.equal((await fixture('reporting',bad,400,sandReport)).classification,'OUTCOME_UNKNOWN');
const duplicateReport={reportingStatus:'NOT_REPORTED',validationResults:{...valid,status:'ERROR',errorMessages:[{type:'ERROR',code:null,category:null,message:'Invoice was already Reported successfully earlier.',status:'ERROR'}]}};
const reportUnknown=await fixture('reporting',duplicateReport,409,sandReport);assert.equal(reportUnknown.classification,'OUTCOME_UNKNOWN');assert.equal(reportUnknown.reconciliationRequired,true);assert.equal(reportUnknown.permitsFinalization,false);
for(const bad of [report,rejectedReport,{...duplicateReport,reportingStatus:'REPORTED'}])assert.equal((await fixture('reporting',bad,409,sandReport)).reconciliationRequired,undefined);
assert.equal((await fixture('complianceInvoice',report,200,sandCompliance)).reason,'STANDARD_COMPLIANCE_SUCCESS_SCHEMA_NOT_VERIFIED');
assert.equal((await fixture('complianceInvoice',{...rejectedReport,clearanceStatus:null,qrSellertStatus:null,qrBuyertStatus:null},400,sandCompliance)).classification,'REJECTION_CANDIDATE');
assert.equal((await fixture('complianceInvoice',{status:'Not Reported',invoiceHash:'TODO add invoice hash',warnings:null,errors:[error]},400,sandCompliance)).classification,'OUTCOME_UNKNOWN');
assert.equal((await fixture('complianceInvoice',report,202,sandCompliance)).classification,'OUTCOME_UNKNOWN');
const syntheticParty={name:'Synthetic Company',vatNo:'300000000000003',idScheme:'CRN',idNumber:'1093847265',street:'Test Street',building:'1234',additional:'1234',district:'Test District',city:'Riyadh',postal:'12345',region:'Riyadh',country:'SA'};
const buyer={...syntheticParty,name:'Synthetic Buyer',vatNo:'300000000000013',idNumber:'1048276391'};
const flags={thirdParty:false,nominal:false,exported:false,summary:false,selfBilled:false};
const infoMsg={type:'INFO',code:'XSD_ZATCA_VALID',category:'XSD',message:'Validated',status:'PASS'};
const observed={validationResults:{status:'PASS',infoMessages:[infoMsg],warningMessages:[],errorMessages:[]},clearanceStatus:'CLEARED',reportingStatus:null,qrSellertStatus:null,qrBuyertStatus:null};
let previous=store.INITIAL_PIH;let ix=0;
for(const type of ['388','383','381']){
 const candidateUuid=randomUUID(),businessNumber='TEST-'+type;
 const doc=builder.generate({businessNumber,documentType:type,flags,seller:syntheticParty,buyer,supplyDate:'2026-12-29',paymentMeans:'30',financial:{lines:[{description:'Test only',unitCode:'EA',quantity:'1',unitPrice:'100',category:'S',rate:'15'}]},storedTotals:{net:'100.00',vat:'15.00',total:'115.00'},...(type==='388'?{}:{originalNumber:'TEST-388',correctionReason:'Test correction'})},{uuid:candidateUuid,icv:++ix,pih:previous,issueDate:'2026-12-29',issueTime:'11:00:00'}).xml;
 const hash=canonicalHash(doc);previous=hash;
 const validInput={...sandCompliance,uuid:candidateUuid,xml:Buffer.from(doc),invoiceHash:hash};
 const ok=await fixture('complianceInvoice',observed,200,validInput);
 assert.equal(ok.classification,'STANDARD_COMPLIANCE_CANDIDATE');assert.equal(ok.identity.documentType,type);assert.equal(ok.identity.uuid,candidateUuid);assert.equal(ok.identity.invoiceHash,hash);assert.equal(ok.permitsFinalization,false);assert.equal(ok.officialOperationVerified,false);
 const withWarning={...observed,validationResults:{...observed.validationResults,status:'WARNING',warningMessages:[warning]}};
 assert.equal((await fixture('complianceInvoice',withWarning,202,validInput)).classification,'STANDARD_COMPLIANCE_CANDIDATE');
 for(const bad of [{...observed,reportingStatus:'REPORTED'},{...observed,qrBuyertStatus:'PASS'},{...observed,unknown:true},{...observed,clearanceStatus:'NOT_CLEARED'},{...observed,validationResults:{...observed.validationResults,errorMessages:[error]}}])assert.equal((await fixture('complianceInvoice',bad,200,validInput)).classification,'OUTCOME_UNKNOWN');
 assert.equal((await fixture('complianceInvoice',observed,202,validInput)).classification,'OUTCOME_UNKNOWN');
 assert.equal((await fixture('complianceInvoice',withWarning,200,validInput)).classification,'OUTCOME_UNKNOWN');
 const simplified=doc.replace(/name="01[01]{5}"/,'name="0200000"');
 assert.equal((await fixture('complianceInvoice',observed,200,{...validInput,xml:Buffer.from(simplified),invoiceHash:canonicalHash(simplified)})).classification,'OUTCOME_UNKNOWN');
 assert.equal((await fixture('complianceInvoice',observed,200,{...validInput,invoiceHash:Buffer.alloc(32).toString('base64')})).classification,'OUTCOME_UNKNOWN');
 assert.equal((await fixture('complianceInvoice',observed,200,{...validInput,uuid:randomUUID()})).classification,'OUTCOME_UNKNOWN');
}

assert.equal((await fixture('renewCsid',{},406,renewal)).requiresVersionReview,true);
console.log('PASS supplied Sandbox five-operation documentary contract: numeric identity, credential scope/redaction, 428 recheck, strict rejection and 409 unknown, observed standard compliance envelope/identity, explicit PCSID mismatch and no official activation.');

let csrCalls=0;
const csrClient=createLocalTransport({isolatedTest:true,fetchFixture:async()=>{csrCalls++;return json(issued);}});
await assert.rejects(()=>csrClient('complianceCsid','sandbox',{...provision,csr}),/does not match/);
await assert.rejects(()=>csrClient('renewCsid','sandbox',{...renewal,csr}),/does not match/);
await assert.rejects(()=>csrClient('complianceCsid','simulation',{...provision,credential:undefined,csr}),/does not match/);
assert.equal(csrCalls,0);
const verifiedCandidate=await csrClient('complianceCsid','sandbox',provision);
assert.equal(csrCalls,1);assert.equal(verifiedCandidate.csrEvidence.signatureVerified,true);assert.equal(verifiedCandidate.csrEvidence.publicKeyMatches,true);assert.equal(verifiedCandidate.csrEvidence.protectedProviderVerified,false);assert.equal(verifiedCandidate.officialOperationVerified,false);
console.log('PASS invalid CSR requests never reach fixture transport in Sandbox or simulation; exact signed CSR fingerprint and key association carried into response candidate.');
