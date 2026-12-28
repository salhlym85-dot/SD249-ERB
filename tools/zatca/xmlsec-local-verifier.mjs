// Isolated proof of independent XMLDSig/chain/CRL verification. Not an
// official ZATCA authority-trust verifier or a production code path.
// Exact current cleared-XML samples, authority trust anchors, revocation
// transport and QR signature/public-key wire encoding remain mandatory gates.
import {DOMParser} from '@xmldom/xmldom';
import {X509Certificate,createHash,timingSafeEqual} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import artifact from '../../server/zatca-returned-artifact.js';
import ubl from '../../server/zatca-ubl.js';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';
const DS='http://www.w3.org/2000/09/xmldsig#',XA='http://uri.etsi.org/01903/v1.3.2#';
const C14N='http://www.w3.org/2006/12/xml-c14n11',SHA='http://www.w3.org/2001/04/xmlenc#sha256',ECDSA='http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256',XPATH='http://www.w3.org/TR/1999/REC-xpath-19991116';
const fail=m=>{throw Error('Local stamp verification: '+m);};
const children=(n,ns,local)=>Array.from(n?.childNodes||[]).filter(x=>x.nodeType===1&&x.namespaceURI===ns&&x.localName===local);
function one(n,ns,name){const a=children(n,ns,name);if(a.length!==1)fail('Missing or ambiguous '+name);return a[0];}
const all=(n,ns,name)=>Array.from(n.getElementsByTagNameNS(ns,name));
const text=n=>n.textContent.trim();
const sha=b=>createHash('sha256').update(b).digest();
const eq=(a,b)=>a.length===b.length&&timingSafeEqual(a,b);
const attr=(n,k,v)=>{if(n.getAttribute(k)!==v)fail('Unexpected '+n.localName+' '+k);};
const pem=b=>'-----BEGIN CERTIFICATE-----\n'+b.toString('base64').match(/.{1,64}/g).join('\n')+'\n-----END CERTIFICATE-----\n';
function run(command,args,opts,stage){
 const r=spawnSync(command,args,{cwd:opts.cwd,env:opts.env,encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024});
 if(r.error||r.status!==0)fail(stage+' rejected');
 return (r.stdout||'')+(r.stderr||'');
}
function parseStamp(xml,expectedHash){
 const doc=new DOMParser({onError:(l,m)=>{throw Error(l+': '+m);}}).parseFromString(xml,'application/xml');
 const root=doc.documentElement,extension=one(root,ubl.NS.ext,'UBLExtensions');
 const signatures=all(root,DS,'Signature');
 if(signatures.length!==1||!all(extension,DS,'Signature').includes(signatures[0]))fail('Exactly one embedded XML signature required');
 const s=signatures[0],info=one(s,DS,'SignedInfo');
 attr(one(info,DS,'CanonicalizationMethod'),'Algorithm',C14N);attr(one(info,DS,'SignatureMethod'),'Algorithm',ECDSA);
 const refs=children(info,DS,'Reference');if(refs.length!==2)fail('Exactly two constrained references required for this local profile');
 const [inv,propsRef]=refs;attr(inv,'URI','');attr(inv,'Id','invoiceSignedData');
 attr(propsRef,'URI','#xadesSignedProperties');attr(propsRef,'Type','http://uri.etsi.org/01903#SignedProperties');
 for(const ref of refs){attr(one(ref,DS,'DigestMethod'),'Algorithm',SHA);if(artifact.decodeBase64(text(one(ref,DS,'DigestValue')),32).length!==32)fail('Digest is not raw SHA-256');}
 if(text(one(inv,DS,'DigestValue'))!==expectedHash)fail('Signed invoice digest is not the independently recomputed invoice hash');
 const transforms=children(one(inv,DS,'Transforms'),DS,'Transform');
 if(transforms.length!==4)fail('Unexpected invoice reference transformations');
 const expressions=['ext:UBLExtensions','cac:Signature',"cac:AdditionalDocumentReference[cbc:ID='QR']"];
 for(let i=0;i<3;i++){
  attr(transforms[i],'Algorithm',XPATH);
  const expression=text(one(transforms[i],DS,'XPath')).replace(/\s+/g,'');
  if(!['not(ancestor-or-self::'+expressions[i]+')','not(//ancestor-or-self::'+expressions[i]+')'].includes(expression))fail('Unsupported invoice XPath transform');
 }
 attr(transforms[3],'Algorithm',C14N);
 const propTransforms=children(propsRef,DS,'Transforms');
 if(propTransforms.length!==1||children(propTransforms[0],DS,'Transform').length!==1)fail('Unverified SignedProperties transform');
 attr(one(propTransforms[0],DS,'Transform'),'Algorithm',C14N);
 // Stop XML wrapping/remote retrieval before XMLSec receives any bytes.
 if(all(root,DS,'Manifest').length||all(root,DS,'RetrievalMethod').length||all(root,DS,'KeyValue').length)fail('Untrusted signature object or retrieval method');
 const ids=new Set();
 for(const node of Array.from(root.getElementsByTagName('*')).concat([root]))for(const a of Array.from(node.attributes||[])){
  if(a.localName.toLowerCase()!=='id'||a.namespaceURI&&a.namespaceURI!=='http://www.w3.org/XML/1998/namespace')continue;
  if(ids.has(a.value))fail('Duplicate XML ID');ids.add(a.value);
 }
 const signedProps=all(s,XA,'SignedProperties');if(signedProps.length!==1||all(root,XA,'SignedProperties').length!==1)fail('Missing or ambiguous XAdES signed properties');
 attr(signedProps[0],'Id','xadesSignedProperties');
 const q=one(one(s,DS,'Object'),XA,'QualifyingProperties');attr(s,'Id','signature');attr(q,'Target','#signature');
 if(one(q,XA,'SignedProperties')!==signedProps[0])fail('SignedProperties target differs');
 const signProperties=one(signedProps[0],XA,'SignedSignatureProperties');
 const when=text(one(signProperties,XA,'SigningTime'));
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(when)||!Number.isFinite(Date.parse(when)))fail('Unverified signing time format');
 const xp=one(signProperties,XA,'SignaturePolicyIdentifier');
 if(text(one(one(one(xp,XA,'SignaturePolicyId'),XA,'SigPolicyId'),XA,'Identifier'))!=='urn:sumou:synthetic-policy')fail('Only explicit local synthetic policy permitted');
 const format=one(one(signedProps[0],XA,'SignedDataObjectProperties'),XA,'DataObjectFormat');
 attr(format,'ObjectReference','#invoiceSignedData');if(text(one(format,XA,'MimeType'))!=='text/xml')fail('Unexpected signed MIME type');
 const certs=children(one(one(s,DS,'KeyInfo'),DS,'X509Data'),DS,'X509Certificate').map(n=>artifact.decodeBase64(text(n).replace(/\s/g,''),16000));
 if(certs.length<2||certs.length>5)fail('Local signing certificate path required');
 const certRefs=children(one(signProperties,XA,'SigningCertificateV2'),XA,'Cert');
 if(certRefs.length!==certs.length)fail('SigningCertificateV2 path length differs');
 for(let i=0;i<certRefs.length;i++){
  const certDigest=one(certRefs[i],XA,'CertDigest');attr(one(certDigest,DS,'DigestMethod'),'Algorithm',SHA);
  if(!eq(artifact.decodeBase64(text(one(certDigest,DS,'DigestValue')),32),sha(certs[i])))fail('Signed certificate digest differs');
 }
 return {certs,when};
}
function qrFields(payload){const b=artifact.decodeBase64(payload,525),m=new Map();let i=0;while(i<b.length){const t=b[i++],n=b[i++];m.set(t,b.subarray(i,i+n));i+=n;}return m;}
export function verifyLocalStamp(xmlBytes,expected,{isolatedTest=false,xmlsec,openssl='/usr/bin/openssl',xmlsecLibraryPath,trustAnchorPem,trustAnchorSha256,crlPem,now=new Date()}={}){
 if(process.env.NODE_ENV!=='test'||isolatedTest!==true)fail('Only isolated local test execution is permitted');
 if(typeof xmlsec!=='string'||!xmlsec.startsWith('/')||typeof openssl!=='string'||!openssl.startsWith('/'))fail('Verified absolute executable paths required');
 if(typeof trustAnchorPem!=='string'||typeof crlPem!=='string'||!crlPem.includes('BEGIN X509 CRL')||!/^[0-9a-f]{64}$/.test(trustAnchorSha256||''))fail('Independent trust anchor and signed CRL required');
 const association=artifact.inspect(xmlBytes,expected,invoiceHash),xml=association.xmlBytes.toString('utf8'),s=parseStamp(xml,association.invoiceHash);
 const anchor=new X509Certificate(trustAnchorPem);
 if(sha(anchor.raw).toString('hex')!==trustAnchorSha256||!eq(anchor.raw,s.certs.at(-1)))fail('Embedded path does not terminate at configured trust anchor');
 const leaf=new X509Certificate(s.certs[0]);
 if(leaf.publicKey.asymmetricKeyType!=='ec'||leaf.publicKey.asymmetricKeyDetails?.namedCurve!=='secp256k1')fail('Unexpected local ECDSA curve');
 const signedAt=Date.parse(s.when);
 if(!Number.isFinite(now.getTime())||signedAt>now.getTime()+5000)fail('Signing time is in the future');
 const cwd=mkdtempSync(join(tmpdir(),'sumou-stamp-verify-'));const env={PATH:'/usr/bin:/bin',HOME:cwd,LANG:'C.UTF-8',LC_ALL:'C.UTF-8',...(xmlsecLibraryPath?{LD_LIBRARY_PATH:xmlsecLibraryPath}:{})};
 const opts={cwd,env},put=(n,v)=>{const p=join(cwd,n);writeFileSync(p,v,{mode:0o600});return p;};
 try{
  const root=put('root.pem',trustAnchorPem),crl=put('root.crl',crlPem),signer=put('signer.pem',pem(s.certs[0])),doc=put('signed.xml',association.xmlBytes);
  const intermediates=s.certs.slice(1,-1);const chain=intermediates.length?put('intermediates.pem',intermediates.map(pem).join('')):null;
  run(openssl,['verify','-no-CApath','-no-CAstore','-CAfile',root,'-CRLfile',crl,'-crl_check_all','-attime',String(Math.floor(signedAt/1000)),...(chain?['-untrusted',chain]:[]),signer],opts,'Certificate path/CRL');
  const out=run(xmlsec,['--verify','--enabled-reference-uris','empty,same-doc','--id-attr:Id',XA+':SignedProperties','--trusted-pem',root,...(chain?['--untrusted-pem',chain]:[]),'--verification-gmt-time',s.when.replace('T',' ').replace('Z',''),doc],opts,'XMLSec signature');
  if(!/SignedInfo References \(ok\/all\): 2\/2/.test(out)||!/\bOK\b/.test(out))fail('XMLSec reference validation not verified');
  // Local candidate QR encoding ONLY: raw DER ECDSA signature over the
  // established SHA256 digest and DER SPKI. Current authority QR encoding
  // has not been independently observed, so never enable a production path.
  const tags=qrFields(association.qrPayload),spki=leaf.publicKey.export({type:'spki',format:'der'});
  if(!eq(tags.get(8),spki))fail('Local QR public key does not match signing certificate');
  const pub=put('pub.pem',leaf.publicKey.export({type:'spki',format:'pem'})),hash=put('invoice.hash',artifact.decodeBase64(association.invoiceHash,32)),signature=put('qr.sig',tags.get(7));
  run(openssl,['pkeyutl','-verify','-pubin','-inkey',pub,'-in',hash,'-sigfile',signature,'-pkeyopt','digest:sha256'],opts,'Local QR signature');
  return {structuralAssociation:'PASS',xmlDsigVerified:true,localCertificatePathVerified:true,localCrlChecked:true,localQrCandidateVerified:true,officialClearanceVerified:false,productionEnabled:false};
 }finally{rmSync(cwd,{recursive:true,force:true});}
}
