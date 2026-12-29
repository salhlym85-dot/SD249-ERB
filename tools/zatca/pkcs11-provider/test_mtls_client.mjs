// Actual Node mTLS HTTP binding shim for the disabled Worker client contract.
// Not actual Cloudflare uploaded/bound certificates or Workerd verification.
import assert from 'node:assert/strict';
import https from 'node:https';
import {readFileSync} from 'node:fs';
import {createLocalProviderProofClient} from '../protected-provider-client.mjs';
import Verification from '../../../server/zatca-csr-verification.js';
const [port,ca,cert,key,egsId,requestId]=process.argv.slice(2),origin='https://127.0.0.1:'+port;
const plan={environment:'sandbox',egsId,requestId};
let calls=0,last;
const binding={fetch(url,req){
 calls++;assert.equal(url,origin+'/v1/local-csr-proof');assert.equal(req.redirect,'manual');assert.deepEqual(JSON.parse(req.body),plan);
 return new Promise((resolve,reject)=>{
  const r=https.request(url,{method:req.method,headers:{...req.headers,'Content-Length':Buffer.byteLength(req.body)},ca:readFileSync(ca),cert:readFileSync(cert),key:readFileSync(key),signal:req.signal},res=>{
   const chunks=[];res.on('data',c=>chunks.push(c));res.on('error',reject);
   res.on('end',()=>{const b=Buffer.concat(chunks);last=JSON.parse(b);resolve(new Response(b,{status:res.statusCode,headers:res.headers}));});
  });r.on('error',reject);r.end(req.body);
 });
}};
assert.throws(()=>createLocalProviderProofClient({binding,origin,plan}),/DISABLED/);
assert.throws(()=>createLocalProviderProofClient({enabled:true,isolatedTest:true,binding:undefined,origin,plan}),/DISABLED/);
assert.throws(()=>createLocalProviderProofClient({enabled:true,isolatedTest:true,binding,origin:'http://127.0.0.1:'+port,plan}),/ORIGIN/);
assert.throws(()=>createLocalProviderProofClient({enabled:true,isolatedTest:true,binding,origin,plan:{...plan,environment:'production'}}),/PLAN/);
const options={enabled:true,isolatedTest:true,binding,origin,plan};
const client=createLocalProviderProofClient(options);
await assert.rejects(()=>client({digest:'x'}),/OVERRIDE/);assert.equal(calls,0);
const proof=await client();assert.equal(calls,1);
assert.equal(proof.signatureVerified,false);assert.equal(proof.protectedProviderVerified,false);assert.equal(proof.requiresIndependentVerifier,true);
assert.equal(proof.officialProfileVerified,false);assert.equal(proof.productionEnabled,false);
const checked=Verification.verifySigned(proof.csr,Buffer.from(proof.spkiDer,'base64'));
assert.equal(checked.signatureVerified,true);assert.equal(checked.publicKeyFingerprint,proof.publicKeyFingerprint);
assert.equal(checked.csrDerSha256,proof.csrDerSha256);
const respond=(value,status=200)=>({fetch:async()=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}})});
for(const body of [{...last,requestId:'wrong'},{...last,officialProfileVerified:true},{...last,productionEnabled:true},{...last,spkiDer:'AAAA'},{...last,csrDerSha256:'0'.repeat(64)},{...last,secret:'unexpected'}]){
 await assert.rejects(()=>createLocalProviderProofClient({...options,binding:respond(body)})(),/INVALID_|DIFFERS/);
}
await assert.rejects(()=>createLocalProviderProofClient({...options,binding:respond(last,302)})(),/OUTCOME_UNKNOWN/);
await assert.rejects(()=>createLocalProviderProofClient({...options,binding:respond(last,403)})(),/DENIED/);
await assert.rejects(()=>createLocalProviderProofClient({...options,binding:respond(last,503)})(),/UNAVAILABLE/);
await assert.rejects(()=>createLocalProviderProofClient({...options,binding:respond({oversized:'x'.repeat(40000)})})(),/INVALID_PROVIDER_RESPONSE/);
await assert.rejects(()=>createLocalProviderProofClient({...options,binding:{fetch:()=>new Promise(()=>{})},timeoutMs:25})(),/OUTCOME_UNKNOWN/);
console.log('PASS binding.fetch contract via actual Node mutual TLS to protected host, exact scoped public proof and digests, separate native CSR signature verifier; default disabled, malformed/redirect/timeout/wrong-scope denied.');
