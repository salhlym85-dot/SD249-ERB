// Offline single Simulation-only standard clearance candidate. No network,
// no credentials, no ERP data/posting. Continue the same test EGS chain.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import builder from '../../server/zatca-ubl.js';
import artifact from '../../server/zatca-returned-artifact.js';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';
import {makeValidator} from '../../server/zatca-xsd-node.mjs';
import {verifyStandardDocuments} from './simulation-standard-documents.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const flags={thirdParty:false,nominal:false,exported:false,summary:false,selfBilled:false};
const buyer=Object.freeze({name:'Synthetic Sandbox Buyer',vatNo:'300000000000013',idScheme:'CRN',idNumber:'1048276391',street:'Fictional Buyer Address',building:'2345',
 additional:'2345',district:'Synthetic District',city:'Riyadh',postal:'23456',region:'Riyadh',country:'SA'});
export function buildClearanceDocument(seller,priorSuite,schemaDir,{now=new Date(),uuid=randomUUID}={}){
 if(!verifyStandardDocuments(priorSuite,seller,schemaDir))throw Error('Exact prior capability chain required');
 if(now.getTime()>Date.now()+1000)throw Error('Invalid issue time');
 const date=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));
 const issueDate=date.year+'-'+date.month+'-'+date.day,issueTime=date.hour+':'+date.minute+':'+date.second;
 const id=uuid(),prior=priorSuite.documents.at(-1);
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)||priorSuite.documents.some(d=>d.uuid===id))throw Error('Fresh unique UUID required');
 if(Date.parse(issueDate+'T'+issueTime+'+03:00')<Date.parse(prior.issueDate+'T'+prior.issueTime+'+03:00'))throw Error('Clearance issue time before prior chain');
 const businessNumber='SIMULATION-ONLY-CLEARANCE-'+id,icv=4,pih=prior.invoiceHash;
 const input={businessNumber,documentType:'388',flags,seller,buyer,supplyDate:issueDate,paymentMeans:'30',
  financial:{lines:[{description:'SIMULATION ONLY - Synthetic material supply / توريد تجريبي فقط',unitCode:'EA',quantity:'10',unitPrice:'100',category:'S',rate:'15'}]},storedTotals:{net:'1000.00',vat:'150.00',total:'1150.00'}};
 const xml=builder.generate(input,{uuid:id,icv,pih,issueDate,issueTime}).xml;
 if(makeValidator(schemaDir)(xml).status!=='PASS'||/<(?:ext:UBLExtensions|cac:Signature)\b|<cbc:ID>QR<\/cbc:ID>/.test(xml))throw Error('Unsigned standard XSD gate failed');
 const hash=invoiceHash(xml),bytes=Buffer.from(xml,'utf8');
 return {environment:'simulation',purpose:'ISOLATED_STANDARD_CLEARANCE_TEST_ONLY',schema:'OASIS-UBL-2.1-XSD-PASS',document:{
  documentType:'388',uuid:id,icv,pih,invoiceHash:hash,xmlSha256:sha(bytes),invoice:bytes.toString('base64'),businessNumber,issueDate,issueTime,net:'1000.00',vat:'150.00',total:'1150.00'}};
}
export function verifyClearanceDocument(candidate,seller,priorSuite,schemaDir){
 const doc=candidate?.document;
 if(!doc||candidate.environment!=='simulation'||candidate.purpose!=='ISOLATED_STANDARD_CLEARANCE_TEST_ONLY')throw Error('Exact isolated document required');
 const instant=new Date(doc.issueDate+'T'+doc.issueTime+'+03:00');
 if(!Number.isFinite(instant.getTime())||instant.getTime()>Date.now()+1000)throw Error('Invalid issue time');
 if(!isDeepStrictEqual(buildClearanceDocument(seller,priorSuite,schemaDir,{now:instant,uuid:()=>doc.uuid}),candidate))throw Error('Exact clearance candidate differs');
 return true;
}
export function associateClearanceArtifact(candidate,returnedXmlBase64,seller,priorSuite,schemaDir){
 verifyClearanceDocument(candidate,seller,priorSuite,schemaDir);
 const d=candidate.document,bytes=artifact.decodeBase64(returnedXmlBase64),xml=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 if(makeValidator(schemaDir)(xml).status!=='PASS')throw Error('Returned artifact fails pinned XSD');
 const expected={business_number:d.businessNumber,uuid:d.uuid,document_type:d.documentType,icv:d.icv,pih:d.pih,invoice_hash:d.invoiceHash,issue_date:d.issueDate,issue_time:d.issueTime};
 const result=artifact.inspect(bytes,expected,invoiceHash);
 if(result.structuralAssociation!=='PASS'||!result.xmlBytes.equals(bytes))throw Error('Returned XML differs');
 // QR goes only to protected local IPC for byte-exact preservation.
 // Structural association is NOT signature/authority validation.
 return {structuralAssociation:'PASS',schema:'OASIS-UBL-2.1-XSD-PASS',xmlSha256:result.integrityHash,invoiceHash:result.invoiceHash,qrPayload:result.qrPayload,
  qrPayloadSha256:sha(Buffer.from(result.qrPayload,'utf8')),signatureVerified:false,officialClearanceVerified:false,productionEnabled:false};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
 try{
  if(process.argv.length!==4||!['build','verify','associate'].includes(process.argv[3])||process.stdin.isTTY||process.stdout.isTTY)throw Error('Protected offline pipe required');
  const raw=fs.readFileSync(0);if(raw.length>4000000)throw Error('Input exceeds limit');
  const v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)),schema=process.argv[2];
  const out=process.argv[3]==='build'?buildClearanceDocument(v.seller,v.priorSuite,schema):process.argv[3]==='verify'?verifyClearanceDocument(v.candidate,v.seller,v.priorSuite,schema):associateClearanceArtifact(v.candidate,v.returnedXmlBase64,v.seller,v.priorSuite,schema);
  process.stdout.write(JSON.stringify(out));
 }catch{process.stderr.write('SIMULATION_CLEARANCE_ARTIFACT_OR_DOCUMENT_BLOCKED\n');process.exitCode=1;}
}
