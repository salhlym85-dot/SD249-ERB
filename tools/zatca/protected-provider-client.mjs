// Disabled-by-default reference consumer for Cloudflare outbound mTLS
// binding.fetch. Not imported by any production Worker route or config.
// Worker checks exact scope and digests only; native secp256k1 proof and
// operational provider attestation remain separate gates.
const KIND='LOCAL_GENERIC_CSR_PROOF_ONLY',ROUTE='/v1/local-csr-proof',MAX_RESPONSE=32768;
const fail=code=>{throw Object.assign(new Error(code),{code});};
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
function decode(text,max){
 if(typeof text!=='string'||!text.length||text.length>Math.ceil(max/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(text))fail('INVALID_PUBLIC_PROOF');
 let raw;try{raw=atob(text);}catch{fail('INVALID_PUBLIC_PROOF');}
 if(!raw.length||raw.length>max||btoa(raw)!==text)fail('INVALID_PUBLIC_PROOF');
 return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
async function boundedJson(response){
 const length=response.headers.get('content-length');
 if(length&&(!/^\d+$/.test(length)||Number(length)>MAX_RESPONSE))fail('INVALID_PROVIDER_RESPONSE');
 if(!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||'')||!response.body)fail('INVALID_PROVIDER_RESPONSE');
 const reader=response.body.getReader();let size=0,parts=[];
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
   if(size>MAX_RESPONSE){await reader.cancel();fail('INVALID_PROVIDER_RESPONSE');}parts.push(value);
  }
  const bytes=new Uint8Array(size);let at=0;for(const p of parts){bytes.set(p,at);at+=p.byteLength;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 }catch{fail('INVALID_PROVIDER_RESPONSE');}finally{reader.releaseLock();}
}
export function createLocalProviderProofClient({enabled=false,isolatedTest=false,binding,origin,plan,timeoutMs=5000}={}){
 if(enabled!==true||isolatedTest!==true||typeof binding?.fetch!=='function')fail('PROTECTED_PROVIDER_DISABLED');
 let url;try{url=new URL(origin);}catch{fail('INVALID_PROVIDER_ORIGIN');}
 if(url.protocol!=='https:'||url.origin!==origin||url.username||url.password||url.search||url.hash||url.pathname!=='/')fail('INVALID_PROVIDER_ORIGIN');
 if(!plan||Object.keys(plan).length!==3||!['sandbox','simulation'].includes(plan.environment)||
    typeof plan.egsId!=='string'||!/^[A-Za-z0-9_.-]{1,100}$/.test(plan.egsId)||!uuid(plan.requestId))fail('INVALID_PROVIDER_PLAN');
 if(!Number.isInteger(timeoutMs)||timeoutMs<20||timeoutMs>30000)fail('INVALID_PROVIDER_TIMEOUT');
 const fixed=Object.freeze({environment:plan.environment,egsId:plan.egsId,requestId:plan.requestId});
 const boundFetch=binding.fetch.bind(binding);
 return async function requestProof(...args){
  if(args.length)fail('CALLER_PROOF_OVERRIDE_DENIED');
  const controller=new AbortController();let timer;
  const execute=async()=>{
   let response;try{response=await boundFetch(origin+ROUTE,{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify(fixed),redirect:'manual',signal:controller.signal});}
   catch{fail('PROVIDER_OUTCOME_UNKNOWN');}
   if(!(response instanceof Response))fail('INVALID_PROVIDER_RESPONSE');
   if(response.status!==200){
    if(response.body)response.body.cancel().catch(()=>{});
    fail(response.status===403?'PROVIDER_DENIED':response.status===503?'PROVIDER_UNAVAILABLE':'PROVIDER_OUTCOME_UNKNOWN');
   }
   const v=await boundedJson(response);
   const keys=['version','kind','environment','egsId','requestId','spkiDer','csr','publicKeyFingerprint','csrDerSha256','officialProfileVerified','productionEnabled'];
   if(!v||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k))||
    v.version!==1||v.kind!==KIND||Object.keys(fixed).some(k=>v[k]!==fixed[k])||v.officialProfileVerified!==false||v.productionEnabled!==false||!hex(v.publicKeyFingerprint)||!hex(v.csrDerSha256))fail('INVALID_PROVIDER_RESPONSE');
   const publicKey=decode(v.spkiDer,1024);
   let pem;try{pem=new TextDecoder('utf-8',{fatal:true}).decode(decode(v.csr,20000));}catch{fail('INVALID_PUBLIC_PROOF');}
   const match=/^-----BEGIN CERTIFICATE REQUEST-----\n([A-Za-z0-9+/=\n]+)\n-----END CERTIFICATE REQUEST-----\n$/.exec(pem);
   if(!match)fail('INVALID_PUBLIC_PROOF');
   const lines=match[1].split('\n');
   if(lines.some((line,i)=>!line.length||line.length>64||i<lines.length-1&&(line.length!==64||line.includes('='))))fail('INVALID_PUBLIC_PROOF');
   const der=decode(lines.join(''),16384);
   if(await sha(publicKey)!==v.publicKeyFingerprint||await sha(der)!==v.csrDerSha256)fail('PUBLIC_PROOF_DIGEST_DIFFERS');
   return Object.freeze({...fixed,kind:KIND,spkiDer:v.spkiDer,csr:v.csr,publicKeyFingerprint:v.publicKeyFingerprint,csrDerSha256:v.csrDerSha256,
    signatureVerified:false,protectedProviderVerified:false,requiresIndependentVerifier:true,officialProfileVerified:false,productionEnabled:false});
  };
  try{return await Promise.race([execute(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Object.assign(Error('PROVIDER_OUTCOME_UNKNOWN'),{code:'PROVIDER_OUTCOME_UNKNOWN'}));},timeoutMs);})]);}
  finally{clearTimeout(timer);}
 };
}
