'use strict';
// Offline wire-format gate, not a CSR issuer or signature verifier.
// The official Developer Portal manual v3 Nov 2022, pp.26–27,95 shows
// JSON csr as Base64 of the complete PEM, not raw DER. Current Swagger
// and certificate profile remain separate production gates.
const {Buffer}=require('node:buffer');
const {decodeBase64}=require('./zatca-returned-artifact');
const fail=m=>{throw Object.assign(Error(m),{rule:'ZATCA_CSR_WIRE_LOCAL'});};
const MAX=20000;
// DER framing only: PKCS#10 top-level SEQUENCE has a request-info SEQUENCE,
// AlgorithmIdentifier SEQUENCE and a signature BIT STRING. This does not
// implement ASN.1 profile or signature verification.
function checkFraming(bytes){
 const read=(at,tag,limit)=>{
  if(at+2>limit||bytes[at++]!==tag)fail('CSR DER framing differs');
  let size=bytes[at++];
  if(size>=128){const n=size-128;if(n<1||n>3||at+n>limit||bytes[at]===0)fail('Invalid CSR DER length');size=0;for(let i=0;i<n;i++)size=size*256+bytes[at++];if(size<128)fail('Noncanonical CSR DER length');}
  if(size===0||at+size>limit)fail('Truncated or empty CSR DER field');
  return {start:at,end:at+size};
 };
 const outer=read(0,0x30,bytes.length);if(outer.end!==bytes.length)fail('Trailing CSR DER bytes');
 const info=read(outer.start,0x30,outer.end),algorithm=read(info.end,0x30,outer.end),signature=read(algorithm.end,0x03,outer.end);
 if(signature.end!==outer.end||bytes[signature.start]!==0||signature.end-signature.start<2)fail('CSR signature framing differs');
}
function inspect(wire){
 let pem;try{pem=decodeBase64(wire,MAX);}catch{fail('CSR field must be canonical Base64 of complete PEM');}
 const text=pem.toString('utf8');
 // ASCII PEM label, exactly one public CSR block; no private key, prefix,
 // trailing blocks, or arbitrary raw DER. Preserve original PEM bytes.
 if(!Buffer.from(text,'utf8').equals(pem)||/[^\x0a\x0d\x20-\x7e]/.test(text))fail('Invalid CSR PEM characters');
 const match=/^-----BEGIN CERTIFICATE REQUEST-----\r?\n([A-Za-z0-9+/=\r\n]+)\r?\n-----END CERTIFICATE REQUEST-----(?:\r?\n)?$/.exec(text);
 if(!match)fail('Complete certificate-request PEM required; raw DER is not the wire format');
 const lines=match[1].split(/\r?\n/);
 if(lines.some((line,i)=>!line.length||line.length>64||i<lines.length-1&&(line.length!==64||line.includes('='))))fail('Invalid CSR PEM base64 lines');
 let der;try{der=decodeBase64(lines.join(''),MAX);}catch{fail('Malformed CSR PEM payload');}
 checkFraming(der);
 return {pemBytes:pem,derBytes:der,wireShapeVerified:true,signatureVerified:false,officialProfileVerified:false};
}
function encodePem(pem){
 if(typeof pem!=='string'&&!(pem instanceof Uint8Array))fail('Complete CSR PEM required');
 const wire=Buffer.from(pem).toString('base64');inspect(wire);return wire;
}
function encodeDer(der){
 if(!(der instanceof Uint8Array)||!der.length||der.length>MAX)fail('Public DER CSR candidate required');
 // Standard PEM framing only. The protected provider must independently
 // verify PKCS#10 structure, profile and signature, not infer from this gate.
 const body=Buffer.from(der).toString('base64').match(/.{1,64}/g).join('\n');
 return encodePem('-----BEGIN CERTIFICATE REQUEST-----\n'+body+'\n-----END CERTIFICATE REQUEST-----\n');
}
module.exports={inspect,encodePem,encodeDer};
