// Offline Simulation capability documents. Uses the ERP's exact UBL,
// decimal, canonicalization and pinned XSD stack. No credentials/network.
// No ERP database access, no production output, no actual customer records.
import fs from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import builder from '../../server/zatca-ubl.js';
import store from '../../server/zatca-store.js';
import validate from '../../server/zatca-validation.js';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';
import {makeValidator} from '../../server/zatca-xsd-node.mjs';

const flags={thirdParty:false,nominal:false,exported:false,summary:false,selfBilled:false};
const sha=b=>createHash('sha256').update(b).digest('hex');
// Exact dummy buyer from the prior successful official Developer Sandbox
// suite (fixture only; no real customer and no registration claim).
const buyer=Object.freeze({name:'Synthetic Sandbox Buyer',vatNo:'300000000000013',
 idScheme:'CRN',idNumber:'1048276391',street:'Fictional Buyer Address',building:'2345',
 additional:'2345',district:'Synthetic District',city:'Riyadh',postal:'23456',region:'Riyadh',country:'SA'});
const cases=Object.freeze([
 {type:'388',description:'SIMULATION ONLY - Synthetic equipment rental',quantity:'100',unitPrice:'850',net:'85000.00',vat:'12750.00',total:'97750.00'},
 {type:'383',description:'SIMULATION ONLY - Synthetic rental debit note',quantity:'1',unitPrice:'850',net:'850.00',vat:'127.50',total:'977.50'},
 {type:'381',description:'SIMULATION ONLY - Synthetic rental credit note',quantity:'10',unitPrice:'850',net:'8500.00',vat:'1275.00',total:'9775.00'}
]);
export function buildStandardDocuments(seller,schemaDir,{now=new Date(),uuid=randomUUID}={}){
 if(!seller||typeof seller!=='object'||Array.isArray(seller)||!schemaDir)throw Error('Seller and verified pinned UBL schema required');
 const fields=['name','vatNo','idScheme','idNumber','street','building','additional','district','city','postal','region','country'];
 if(Object.keys(seller).sort().join()!==fields.sort().join()||Object.values(seller).some(v=>typeof v!=='string')||
    validate.checkSeller(seller).length||seller.country!=='SA'||seller.vatNo===buyer.vatNo)throw Error('Exact validated company seller required');
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));
 const issueDate=parts.year+'-'+parts.month+'-'+parts.day,issueTime=parts.hour+':'+parts.minute+':'+parts.second;
 const xsd=makeValidator(schemaDir),unique=new Set,docs=[];
 let last=store.INITIAL_PIH,originalNumber;
 for(const c of cases){
  const id=uuid();if(unique.has(id))throw Error('Duplicate synthetic UUID');unique.add(id);
  const businessNumber='SIMULATION-ONLY-'+id,icv=docs.length+1;
  const input={businessNumber,documentType:c.type,flags,seller,buyer,supplyDate:issueDate,paymentMeans:'30',
   financial:{lines:[{description:c.description,unitCode:'HUR',quantity:c.quantity,unitPrice:c.unitPrice,category:'S',rate:'15'}]},
   storedTotals:{net:c.net,vat:c.vat,total:c.total},...(c.type==='388'?{}:{originalNumber,correctionReason:'SIMULATION ONLY - Synthetic adjustment'})};
  const xml=builder.generate(input,{uuid:id,icv,pih:last,issueDate,issueTime}).xml;
  if(xsd(xml).status!=='PASS'||/<(?:ext:UBLExtensions|cac:Signature)\b|<cbc:ID>QR<\/cbc:ID>/.test(xml))throw Error('Unsigned standard XSD/structure gate failed');
  const hash=invoiceHash(xml),bytes=Buffer.from(xml,'utf8');
  if(!/^[A-Za-z0-9+/]{43}=$/.test(hash))throw Error('Invoice hash missing');
  docs.push({documentType:c.type,uuid:id,icv,pih:last,invoiceHash:hash,xmlSha256:sha(bytes),invoice:bytes.toString('base64'),
   businessNumber,issueDate,issueTime,net:c.net,vat:c.vat,total:c.total});
  last=hash;if(c.type==='388')originalNumber=businessNumber;
 }
 return {environment:'simulation',purpose:'ISOLATED_STANDARD_CAPABILITY_TEST_ONLY',schema:'OASIS-UBL-2.1-XSD-PASS',documents:docs};
}

export function verifyStandardDocuments(candidate,seller,schemaDir){
 if(!candidate||!Array.isArray(candidate.documents)||candidate.documents.length!==3)throw Error('Exact three-document suite required');
 const first=candidate.documents[0],instant=new Date(first.issueDate+'T'+first.issueTime+'+03:00');
 if(!Number.isFinite(instant.getTime())||instant.getTime()>Date.now()+1000)throw Error('Invalid suite issue time');
 let i=0;const rebuilt=buildStandardDocuments(seller,schemaDir,{now:instant,uuid:()=>candidate.documents[i++].uuid});
 if(!isDeepStrictEqual(rebuilt,candidate))throw Error('Exact deterministic suite differs');
 return true;
}

// CLI is offline. stdin/stdout are intended for the protected parent IPC;
// never print the generated documents in ordinary logs or shell output.
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
 try{
  if(![3,4].includes(process.argv.length)||process.argv.length===4&&process.argv[3]!=='verify'||process.stdin.isTTY||process.stdout.isTTY)throw Error('Protected noninteractive pipe and schema directory required');
  const input=fs.readFileSync(0);
  if(input.length>1000000)throw Error('Invalid seller input');
  const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(input));
  const result=process.argv[3]==='verify'?verifyStandardDocuments(value.candidate,value.seller,process.argv[2]):buildStandardDocuments(value,process.argv[2]);
  process.stdout.write(JSON.stringify(result));
 }catch{process.stderr.write('STANDARD_SIMULATION_DOCUMENT_PREPARATION_BLOCKED\n');process.exitCode=1;}
}
