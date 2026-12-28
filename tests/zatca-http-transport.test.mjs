import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import CsrWire from '../server/zatca-csr-wire.js';
import api from '../server/zatca-http-transport.js';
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
const p=await test(json({requestID:123,dispositionMessage:'ISSUED',binarySecurityToken:'synthetic-public-certificate',secret:'synthetic-provisioning-secret'}),'complianceCsid',{testOnly,otp:'000000',csr});
assert.equal(p.classification,'PROVISIONING_CANDIDATE');assert.equal(p.officialOperationVerified,false);assert.ok(!JSON.stringify(p).includes('synthetic-provisioning-secret'));
const reporting=await test(json({reportingStatus:'REPORTED',validationResults:valid}),'reporting',{...input,explicitClearanceDisabledTestEvidence:true});assert.equal(reporting.classification,'REPORTING_CANDIDATE');assert.equal(reporting.permitsFinalization,false);
assert.equal((await test(json({reportingStatus:'REPORTED',validationResults:valid},202),'reporting',{...input,explicitClearanceDisabledTestEvidence:true})).classification,'OUTCOME_UNKNOWN');
const timed=createLocalTransport({isolatedTest:true,timeoutMs:25,fetchFixture:async()=>new Promise(()=>{})});assert.equal((await timed('clearance',env,input)).reason,'NETWORK_TIMEOUT_UNKNOWN');
const net=createLocalTransport({isolatedTest:true,fetchFixture:async()=>{throw Error('sensitive synthetic error never logged')}});const failure=await net('clearance',env,input);assert.equal(failure.reason,'NETWORK_OUTCOME_UNCERTAIN');assert.ok(!JSON.stringify(failure).includes('sensitive'));
console.log('PASS bounded isolated transport for documented API contract: exact request bytes/headers, redirect disabled, 303/401/429/5xx unknown, malformed/oversized JSON, timeout, secret redaction, no actual network or official finalization.');
