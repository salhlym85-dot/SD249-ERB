import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {classifyHttp,probe,TARGETS} from '../tools/zatca/check-sandbox-network.mjs';
for(const [status,expected] of [[200,'HTTP_RESPONSE_ONLY'],[405,'HTTP_RESPONSE_ONLY'],[401,'HTTP_RESPONSE_ONLY'],[303,'REDIRECT_NOT_FOLLOWED'],[429,'RATE_LIMITED'],[503,'SERVER_OR_NETWORK_GATEWAY_ERROR'],[null,'NO_HTTP_RESPONSE']])assert.equal(classifyHttp(status),expected);
assert.throws(()=>probe('production'),/Unknown/);
assert.throws(()=>probe('developer-sandbox',{timeoutMs:99999}),/timeout/);
function fixture(status,err){
 return (url,options,cb)=>{
  assert.equal(url.href,TARGETS['developer-sandbox']);
  assert.equal(options.method,'HEAD');assert.equal(options.rejectUnauthorized,true);
  assert.deepEqual(Object.keys(options.headers).sort(),['Accept','User-Agent']);
  const req=new EventEmitter();req.end=()=>queueMicrotask(()=>err?req.emit('error',err):cb({statusCode:status,resume(){}}));req.destroy=()=>{};return req;
 };
}
for(const status of [200,303,401,405,503]){
 const result=await probe('developer-sandbox',{request:fixture(status)});
 assert.equal(result.status,status);assert.equal(result.classification,classifyHttp(status));assert.equal(result.officialComplianceVerified,false);
}
const failed=await probe('developer-sandbox',{request:fixture(null,{code:'CERT_HAS_EXPIRED',message:'secret mock message'})});
assert.equal(failed.errorCode,'CERT_HAS_EXPIRED');assert.equal(failed.officialComplianceVerified,false);assert.ok(!JSON.stringify(failed).includes('secret'));
const timed=await probe('developer-sandbox',{timeoutMs:100,request:()=>{const req=new EventEmitter();req.end=()=>{};req.destroy=()=>{};return req;}});
assert.equal(timed.classification,'TIMEOUT');assert.equal(timed.officialComplianceVerified,false);
console.log('PASS fixed endpoints, non-transmitting HEAD only, TLS verification, no redirect or secrets, status classification and hard timeout');
