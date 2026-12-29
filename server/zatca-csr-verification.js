'use strict';
// Isolated, exact PKCS#10 verification. DER framing only is implemented here;
// public-key validation and ECDSA verification use maintained Node/OpenSSL.
// This does not establish ZATCA profile acceptance, secure key provenance,
// certificate trust, or nonexportability.
const {Buffer}=require('node:buffer');
const {createPublicKey,createHash,verify}=require('node:crypto');
const Wire=require('./zatca-csr-wire');
const fail=m=>{throw Object.assign(Error(m),{rule:'ZATCA_CSR_SIGNATURE_LOCAL'});};
const sha=v=>createHash('sha256').update(v).digest('hex');
const ECDSA_SHA256=Buffer.from('06082a8648ce3d040302','hex');
const EC_K1_ALG=Buffer.from('06072a8648ce3d020106052b8104000a','hex');
// Strict bounded DER TLV, no indefinite lengths, nonminimal lengths, or
// high-tag forms for the specific PKCS#10 envelope fields.
function field(b,at,tag,limit){
 const start=at;
 if(at+2>limit||b[at++]!==tag)fail('CSR DER field differs');
 let n=b[at++];
 if(n>=128){
  const count=n-128;if(count<1||count>3||at+count>limit||b[at]===0)fail('CSR DER length invalid');
  n=0;for(let i=0;i<count;i++)n=n*256+b[at++];
  if(n<128)fail('CSR DER length noncanonical');
 }
 if(at+n>limit)fail('CSR DER field truncated');
 return {start,content:at,end:at+n};
}
const bytes=(b,f)=>b.subarray(f.start,f.end);
function exactField(b,f,expected){return bytes(b,f).equals(expected);}
// Bound nested DER framing of the signed Name and Attributes. This is
// structural inspection, not a ZATCA subject/SAN profile validator.
function inspectConstructed(b,parent,state={depth:0,nodes:0}){
 if(state.depth>=32)fail('CSR DER nesting too deep');
 for(let at=parent.content;at<parent.end;){
  if(++state.nodes>4096)fail('CSR DER node limit exceeded');
  const tag=b[at];
  if(!tag||(tag&31)===31)fail('CSR DER nested tag invalid');
  const child=field(b,at,tag,parent.end);
  if(tag&32){state.depth++;inspectConstructed(b,child,state);state.depth--;}
  at=child.end;
 }
}
function inspectOid(b,oid){
 const v=b.subarray(oid.content,oid.end);
 if(!v.length||v[v.length-1]&128)fail('CSR DER object identifier invalid');
 for(let i=0;i<v.length;i++)if((i===0||!(v[i-1]&128))&&v[i]===128)fail('CSR DER object identifier noncanonical');
}
function inspectNameAndAttributes(b,subject,attrs){
 inspectConstructed(b,subject);inspectConstructed(b,attrs);
 for(let at=subject.content;at<subject.end;){
  const set=field(b,at,0x31,subject.end);if(set.content===set.end)fail('CSR empty relative distinguished name');
  for(let i=set.content;i<set.end;){
   const seq=field(b,i,0x30,set.end),oid=field(b,seq.content,6,seq.end);inspectOid(b,oid);
   const value=field(b,oid.end,b[oid.end],seq.end);
   if(value.end!==seq.end)fail('Trailing CSR subject attribute fields');
   i=seq.end;
  }
  at=set.end;
 }
 for(let at=attrs.content;at<attrs.end;){
  const attr=field(b,at,0x30,attrs.end),oid=field(b,attr.content,6,attr.end);inspectOid(b,oid);
  const values=field(b,oid.end,0x31,attr.end);
  if(values.end!==attr.end||values.content===values.end)fail('CSR request attribute framing invalid');
  at=attr.end;
 }
}
function verifySigned(wire,expectedSPKI){
 const {derBytes:b}=Wire.inspect(wire);
 if(!(expectedSPKI instanceof Uint8Array)||!expectedSPKI.length||expectedSPKI.length>1024)fail('Independent expected CSR public SPKI required');
 const outer=field(b,0,0x30,b.length);
 const info=field(b,outer.content,0x30,outer.end);
 const alg=field(b,info.end,0x30,outer.end);
 const sig=field(b,alg.end,0x03,outer.end);
 if(outer.end!==b.length||sig.end!==outer.end||b[sig.content]!==0||sig.end<=sig.content+1)fail('CSR DER signature envelope differs');
 if(!b.subarray(alg.content,alg.end).equals(ECDSA_SHA256))fail('CSR signature algorithm must be ECDSA SHA-256');
 const version=field(b,info.content,0x02,info.end);
 if(!exactField(b,version,Buffer.from([2,1,0])))fail('CSR PKCS#10 version must be 0');
 const subject=field(b,version.end,0x30,info.end);
 const spki=field(b,subject.end,0x30,info.end);
 const attrs=field(b,spki.end,0xa0,info.end);
 if(attrs.end!==info.end)fail('Trailing CSR request-info fields');
 inspectNameAndAttributes(b,subject,attrs);
 const keyAlg=field(b,spki.content,0x30,spki.end);
 const point=field(b,keyAlg.end,0x03,spki.end);
 if(!b.subarray(keyAlg.content,keyAlg.end).equals(EC_K1_ALG)||point.end!==spki.end||b[point.content]!==0||point.end<=point.content+1)fail('CSR public-key algorithm must be named secp256k1');
 const actual=bytes(b,spki),expected=Buffer.from(expectedSPKI);
 if(!actual.equals(expected))fail('CSR public key does not match independent expected SPKI');
 let key;
 try{key=createPublicKey({key:actual,format:'der',type:'spki'});}catch{fail('CSR public key malformed');}
 if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails?.namedCurve!=='secp256k1'||!key.export({format:'der',type:'spki'}).equals(actual))fail('CSR public key is not exact canonical secp256k1 SPKI');
 const sigDer=field(b,sig.content+1,0x30,sig.end);
 const r=field(b,sigDer.content,0x02,sigDer.end),s=field(b,r.end,0x02,sigDer.end);
 if(sigDer.end!==sig.end||s.end!==sigDer.end)fail('Trailing CSR signature DER fields');
 for(const i of [r,s]){
  const v=b.subarray(i.content,i.end);
  if(!v.length||v.length>33||v[0]&128||v.length>1&&v[0]===0&&!(v[1]&128)||v.every(x=>x===0))fail('CSR signature integer framing invalid');
 }
 let valid=false;try{valid=verify('sha256',bytes(b,info),{key,dsaEncoding:'der'},bytes(b,sigDer));}catch{}
 if(!valid)fail('CSR self-signature verification failed');
 return Object.freeze({csrDerSha256:sha(b),publicKeyFingerprint:sha(actual),curve:'secp256k1',signatureAlgorithm:'ECDSA-SHA256',signatureVerified:true,publicKeyMatches:true,officialProfileVerified:false,protectedProviderVerified:false,productionEnabled:false});
}
module.exports={verifySigned};
