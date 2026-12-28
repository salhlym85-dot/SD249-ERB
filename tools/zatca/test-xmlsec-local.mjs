// Actual local XMLSec/OpenSSL test: generated synthetic CA/CRL/leaf,
// XMLDSig, and QR candidate. These are NOT ZATCA-issued credentials.
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,X509Certificate} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import builder from '../../server/zatca-ubl.js';
import store from '../../server/zatca-store.js';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';
import artifact from '../../server/zatca-returned-artifact.js';
import {verifyLocalStamp} from './xmlsec-local-verifier.mjs';
const xmlsec=process.env.XMLSEC_TEST_EXECUTABLE&&resolve(process.env.XMLSEC_TEST_EXECUTABLE);
if(!xmlsec)throw Error('Set XMLSEC_TEST_EXECUTABLE to verified xmlsec1; no binary is distributed.');
process.env.NODE_ENV='test';
const dir=mkdtempSync(join(tmpdir(),'sumou-xmlsec-local-proof-'));const put=(n,v)=>{const p=join(dir,n);writeFileSync(p,v,{mode:0o600});return p;};
const env={PATH:'/usr/bin:/bin',HOME:dir,LANG:'C.UTF-8',LC_ALL:'C.UTF-8',...(process.env.XMLSEC_TEST_LIBRARY_PATH?{LD_LIBRARY_PATH:process.env.XMLSEC_TEST_LIBRARY_PATH}:{})};
const run=(bin,args,expected=true)=>{const p=spawnSync(bin,args,{cwd:dir,env,encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024});assert.ifError(p.error);if(expected)assert.equal(p.status,0,bin+' '+args[0]+' failed');return p;};
const ssl=(...args)=>run('/usr/bin/openssl',args);
const sha=v=>createHash('sha256').update(v).digest();
const b64=v=>Buffer.from(v).toString('base64');
const DS='http://www.w3.org/2000/09/xmldsig#',XA='http://uri.etsi.org/01903/v1.3.2#',SHA='http://www.w3.org/2001/04/xmlenc#sha256',C14N='http://www.w3.org/2006/12/xml-c14n11';
try{
 mkdirSync(join(dir,'newcerts'));put('index.txt','');put('serial','1000\n');put('crlnumber','1000\n');
 put('ca.cnf',`[ca]
default_ca = local
[local]
dir = .
database = $dir/index.txt
new_certs_dir = $dir/newcerts
certificate = $dir/root.pem
private_key = $dir/root-key.pem
serial = $dir/serial
crlnumber = $dir/crlnumber
default_md = sha256
default_days = 2
default_crl_days = 1
policy = local_policy
x509_extensions = leaf
[local_policy]
commonName = supplied
[leaf]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid,issuer
`);
 ssl('req','-new','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:secp256k1','-noenc','-sha256','-days','2','-subj','/CN=SUMOU SYNTHETIC TEST ROOT','-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign,cRLSign','-keyout','root-key.pem','-out','root.pem');
 ssl('req','-new','-newkey','ec','-pkeyopt','ec_paramgen_curve:secp256k1','-noenc','-sha256','-subj','/CN=SUMOU SYNTHETIC TEST SIGNER','-keyout','leaf-key.pem','-out','leaf.csr');
 ssl('ca','-batch','-config','ca.cnf','-in','leaf.csr','-out','leaf.pem','-notext');
 ssl('ca','-batch','-config','ca.cnf','-gencrl','-out','root.crl');
 const rootPem=readFileSync(join(dir,'root.pem'),'utf8'),leafPem=readFileSync(join(dir,'leaf.pem'),'utf8');
 const rootCert=new X509Certificate(rootPem),leafCert=new X509Certificate(leafPem),chain=[leafCert.raw,rootCert.raw];
 const trust={isolatedTest:true,xmlsec,xmlsecLibraryPath:process.env.XMLSEC_TEST_LIBRARY_PATH,trustAnchorPem:rootPem,trustAnchorSha256:sha(rootCert.raw).toString('hex'),crlPem:readFileSync(join(dir,'root.crl'),'utf8')};
 const party={name:'شركة اختبار التوريد',vatNo:'300000000000003',idScheme:'CRN',idNumber:'1234567890',street:'Synthetic street',building:'1234',district:'Test district',postal:'34425',city:'الخبر',region:'المنطقة الشرقية',country:'SA'};
 const identity={uuid:'12345678-1234-4234-8234-000000000001',icv:1,pih:store.INITIAL_PIH,issueDate:'2026-12-28',issueTime:'12:00:00'};
 const source={businessNumber:'SYNTHETIC-XMLSEC-1',documentType:'388',flags:{thirdParty:false,nominal:false,exported:false,summary:false,selfBilled:false},seller:party,buyer:{...party,name:'Synthetic buyer',vatNo:'300000000000013'},supplyDate:identity.issueDate,paymentMeans:'30',financial:{lines:[{description:'Synthetic rental',unitCode:'HUR',quantity:'100',unitPrice:'850',category:'S',rate:'15'}]},storedTotals:{net:'85000.00',vat:'12750.00',total:'97750.00'}};
 const xml=builder.generate(source,identity).xml,hash=invoiceHash(xml),expected={business_number:source.businessNumber,uuid:identity.uuid,document_type:source.documentType,icv:1,pih:identity.pih,invoice_hash:hash,issue_date:identity.issueDate,issue_time:identity.issueTime};
 const certs=chain.map(v=>'<ds:X509Certificate>'+b64(v)+'</ds:X509Certificate>').join('');
 const digests=chain.map(v=>'<xades:Cert><xades:CertDigest><ds:DigestMethod Algorithm="'+SHA+'"/><ds:DigestValue>'+b64(sha(v))+'</ds:DigestValue></xades:CertDigest></xades:Cert>').join('');
 const policy=b64(sha('Synthetic verification policy only'));
 function signed(name,prefix){
  const now=new Date().toISOString().replace(/\.\d{3}Z$/,'Z');
  const xpaths=['ext:UBLExtensions','cac:Signature',"cac:AdditionalDocumentReference[cbc:ID='QR']"].map(x=>'not('+prefix+'ancestor-or-self::'+x+')');
  const transforms=xpaths.map(x=>'<ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116"><ds:XPath>'+x+'</ds:XPath></ds:Transform>').join('')+'<ds:Transform Algorithm="'+C14N+'"/>';
  const stamp='<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><sig:UBLDocumentSignatures xmlns:sig="urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2" xmlns:sac="urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2"><sac:SignatureInformation><cbc:ID>urn:oasis:names:specification:ubl:signature:1</cbc:ID><ds:Signature xmlns:ds="'+DS+'" Id="signature"><ds:SignedInfo><ds:CanonicalizationMethod Algorithm="'+C14N+'"/><ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"/><ds:Reference Id="invoiceSignedData" URI=""><ds:Transforms>'+transforms+'</ds:Transforms><ds:DigestMethod Algorithm="'+SHA+'"/><ds:DigestValue/></ds:Reference><ds:Reference URI="#xadesSignedProperties" Type="http://uri.etsi.org/01903#SignedProperties"><ds:Transforms><ds:Transform Algorithm="'+C14N+'"/></ds:Transforms><ds:DigestMethod Algorithm="'+SHA+'"/><ds:DigestValue/></ds:Reference></ds:SignedInfo><ds:SignatureValue/><ds:KeyInfo><ds:X509Data>'+certs+'</ds:X509Data></ds:KeyInfo><ds:Object><xades:QualifyingProperties xmlns:xades="'+XA+'" Target="#signature"><xades:SignedProperties Id="xadesSignedProperties"><xades:SignedSignatureProperties><xades:SigningTime>'+now+'</xades:SigningTime><xades:SigningCertificateV2>'+digests+'</xades:SigningCertificateV2><xades:SignaturePolicyIdentifier><xades:SignaturePolicyId><xades:SigPolicyId><xades:Identifier>urn:sumou:synthetic-policy</xades:Identifier></xades:SigPolicyId><xades:SigPolicyHash><ds:DigestMethod Algorithm="'+SHA+'"/><ds:DigestValue>'+policy+'</ds:DigestValue></xades:SigPolicyHash></xades:SignaturePolicyId></xades:SignaturePolicyIdentifier></xades:SignedSignatureProperties><xades:SignedDataObjectProperties><xades:DataObjectFormat ObjectReference="#invoiceSignedData"><xades:MimeType>text/xml</xades:MimeType></xades:DataObjectFormat></xades:SignedDataObjectProperties></xades:SignedProperties></xades:QualifyingProperties></ds:Object></ds:Signature></sac:SignatureInformation></sig:UBLDocumentSignatures></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>';
  const template=put(name+'.template.xml',xml.replace('<cbc:ProfileID>',stamp+'<cbc:ProfileID>'));
  const out=join(dir,name+'.signed.xml');
  run(xmlsec,['--sign','--enabled-reference-uris','empty,same-doc','--id-attr:Id',XA+':SignedProperties','--privkey-pem','leaf-key.pem,leaf.pem','--output',out,template]);
  // Verify the independent library's actual signature for both XPath
  // variants before testing the verifier's independent digest binding.
  const v=run(xmlsec,['--verify','--enabled-reference-uris','empty,same-doc','--id-attr:Id',XA+':SignedProperties','--trusted-pem','root.pem',out]);
  assert.match(v.stderr+v.stdout,/SignedInfo References \(ok\/all\): 2\/2/);
  return readFileSync(out,'utf8');
 }
 put('invoice.hash',Buffer.from(hash,'base64'));
 ssl('pkeyutl','-sign','-inkey','leaf-key.pem','-in','invoice.hash','-pkeyopt','digest:sha256','-out','qr-signature.der');
 const tags=[party.name,party.vatNo,'2026-12-28T09:00:00Z','97750.00','12750.00',Buffer.from(hash,'base64'),readFileSync(join(dir,'qr-signature.der')),leafCert.publicKey.export({type:'spki',format:'der'})];
 const tlv=a=>b64(Buffer.concat(a.map((x,i)=>{const v=Buffer.from(x);return Buffer.concat([Buffer.from([i+1,v.length]),v]);})));
 const qr=tlv(tags);
 function attach(s,q=qr){return s.replace('<cac:AccountingSupplierParty>','<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">'+q+'</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference><cac:AccountingSupplierParty>');}
 const valid=attach(signed('relative',''));
 const verify=(s,o=trust)=>verifyLocalStamp(Buffer.from(s),expected,o);
 assert.deepEqual(verify(valid),{structuralAssociation:'PASS',xmlDsigVerified:true,localCertificatePathVerified:true,localCrlChecked:true,localQrCandidateVerified:true,officialClearanceVerified:false,productionEnabled:false});
 console.log('PASS actual XMLSec signature/references, independent pinned root, signed properties/CRL, and isolated raw digest QR candidate');
 const literal=attach(signed('literal','//'));
 assert.throws(()=>verify(literal),/invoice digest is not/);
 console.log('PASS literal leading // XPath produces empty-document digest despite XMLSec OK; independent hash binding correctly rejects');
 assert.throws(()=>verify(valid.replace(/(<ds:SignatureValue>\s*)([A-Za-z0-9+/])/,(_m,a,b)=>a+(b==='A'?'B':'A'))),/XMLSec signature rejected/);
 assert.throws(()=>verify(valid.replace('SYNTHETIC-XMLSEC-1','OTHER')),/identity differs/);
 const wrongQr=[...tags];wrongQr[6]=Buffer.from(wrongQr[6]);wrongQr[6][wrongQr[6].length-1]^=1;
 assert.throws(()=>verify(valid.replace(qr,tlv(wrongQr))),/QR signature rejected/);
 const wrongPub=[...tags];wrongPub[7]=Buffer.from(wrongPub[7]);wrongPub[7][wrongPub[7].length-1]^=1;
 assert.throws(()=>verify(valid.replace(qr,tlv(wrongPub))),/public key/);
 assert.throws(()=>verify(valid,{...trust,trustAnchorSha256:'0'.repeat(64)}),/trust anchor/);
 assert.throws(()=>verify(valid,{...trust,crlPem:''}),/CRL required/);
 assert.throws(()=>verify(valid.replace('URI="#xadesSignedProperties"','URI="https://invalid.example/"')),/Unexpected Reference URI/);
 // The same certificate is now revoked; a newly signed artifact dated after
 // revocation is rejected by independent OpenSSL certificate/CRL check.
 ssl('ca','-batch','-config','ca.cnf','-revoke','leaf.pem');
 ssl('ca','-batch','-config','ca.cnf','-gencrl','-out','root.crl');
 const revoked=attach(signed('revoked',''));
 assert.throws(()=>verify(revoked,{...trust,crlPem:readFileSync(join(dir,'root.crl'),'utf8')}),/Certificate path\/CRL rejected/);
 console.log('PASS mutated signature, invoice, QR signature/key, trust anchor, external reference and revoked signing cert denied');
 // Optional old SDK diagnostic uses separate synthetic signed file, never
 // an official cleared invoice or source of trust.
 if(process.env.ZATCA_LEGACY_SIGNED_XML&&process.env.ZATCA_LEGACY_ORIGINAL_XML){
  const old=readFileSync(process.env.ZATCA_LEGACY_SIGNED_XML),original=readFileSync(process.env.ZATCA_LEGACY_ORIGINAL_XML,'utf8');
  const {DOMParser}=await import('@xmldom/xmldom'),d=new DOMParser().parseFromString(original,'application/xml'),get=n=>d.documentElement.getElementsByTagName('cbc:'+n)[0].textContent;
  const oldExpected={business_number:get('ID'),uuid:get('UUID'),document_type:get('InvoiceTypeCode'),issue_date:get('IssueDate'),issue_time:get('IssueTime'),icv:1,pih:d.getElementsByTagName('cbc:EmbeddedDocumentBinaryObject')[0].textContent,invoice_hash:invoiceHash(original)};
  assert.equal(invoiceHash(old.toString('utf8')),oldExpected.invoice_hash);
  assert.throws(()=>artifact.inspect(old,oldExpected,invoiceHash),/tags 1–8|QR invoice hash|QR timestamp/);
  console.log('PASS actual SDK 3.0.8 legacy signed fixture rejected by current standard QR structural rules, without weakening them');
 }
 console.log('No official clearance or authority trust verified. Local keys removed.');
}finally{rmSync(dir,{recursive:true,force:true});}
