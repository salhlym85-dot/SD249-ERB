// Offline verification against the exact SDK archive supplied via the official
// download route. This is an opt-in test, not a production API or approval.
// No SDK binary, certificate, sample key or company data is committed.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import builder from '../../server/zatca-ubl.js';
import store from '../../server/zatca-store.js';
import money from '../../server/zatca-money.js';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';

const root=process.env.ZATCA_SDK_HOME&&resolve(process.env.ZATCA_SDK_HOME);
const java=process.env.ZATCA_SDK_JAVA&&resolve(process.env.ZATCA_SDK_JAVA);
if(!root||!java||!existsSync(java))throw Error('Set ZATCA_SDK_HOME and ZATCA_SDK_JAVA to a separately verified SDK 3.0.8 and Java 11–14.');
const dir=mkdtempSync(join(process.env.ZATCA_SDK_EVIDENCE_DIR||tmpdir(),'sumou-zatca-sdk-'));
const paths={
 jar:'Apps/cli-3.0.8-jar-with-dependencies.jar',
 xsd:'Data/Schemas/xsds/UBL2.1/xsd/maindoc/UBL-Invoice-2.1.xsd',
 en:'Data/Rules/schematrons/CEN-EN16931-UBL.xsl',
 ksa:'Data/Rules/schematrons/20210819_ZATCA_E-invoice_Validation_Rules.xsl'
};
const pinned={
 jar:'e0a250bf8871d085ef616ad9865dae70a19c2d3a83d40517a8808561bf403bf2',
 xsd:'40fae8cb436f3a9506d7acce65ba162caef3b0bed4d5cbc0992b2153ded4edf4',
 en:'50e283515054c95ec5bd03a937e5dd3f5bf09c2a2e9fd1f4b330c6e4856aaec4',
 ksa:'e911003eba9ad2531789dc96cf15c616316fe8da3b54d16c84a4842cbdd828ff'
};
for(const [k,p] of Object.entries(paths)){paths[k]=join(root,p);assert.equal(createHash('sha256').update(readFileSync(paths[k])).digest('hex'),pinned[k],'Unverified SDK input: '+k);}
const home=join(dir,'home');mkdirSync(home,{mode:0o700});
const expectedPIH=join(dir,'expected-pih.txt'),config=join(dir,'config.json');
writeFileSync(config,JSON.stringify({
 xsdPath:paths.xsd,enSchematron:paths.en,zatcaSchematron:paths.ksa,
 // Standard pre-clearance testing needs no real signing credentials.
 certPath:join(root,'Data/Certificates/cert.pem'),privateKeyPath:join(root,'Data/Certificates/ec-secp256k1-priv-key.pem'),
 pihPath:expectedPIH,certPassword:'123456789',inputPath:dir,usagePathFile:join(root,'Configuration/usage.txt')
}),{mode:0o600});
const env={HOME:home,PATH:'/usr/bin:/bin',LANG:'C.UTF-8',LC_ALL:'C.UTF-8',SDK_CONFIG:config,FATOORA_HOME:join(root,'Apps')};
const version=spawnSync(java,['-version'],{env,encoding:'utf8',timeout:15000});
assert.equal(version.status,0);const javaVersion=(version.stderr||'')+(version.stdout||'');assert.match(javaVersion,/version "(11|12|13|14)\./);
function call(action,name,xml,pih){
 const file=join(dir,name+'.xml');writeFileSync(file,xml,{mode:0o600});
 writeFileSync(expectedPIH,pih,{mode:0o600});
 const result=spawnSync(java,['-Dfile.encoding=UTF-8','-Duser.home='+home,'-Djdk.module.illegalAccess=deny','-Djdk.sunec.disableNative=false','-jar',paths.jar,'--globalVersion','3.0.8','-'+action,'-invoice',file],{env,cwd:dir,encoding:'utf8',timeout:45000,maxBuffer:4*1024*1024});
 const log=(result.stdout||'')+(result.stderr||'');writeFileSync(join(dir,name+'.'+action+'.log'),log,{mode:0o600});
 if(result.error)throw result.error;
 assert.equal(result.status,0,action+' process error for '+name);
 assert.match(log,/ZATCA E-Invoice Java SDK 3\.0\.8/);
 return log;
}
const flags={thirdParty:false,nominal:false,exported:false,summary:false,selfBilled:false};
const party={name:'شركة اختبار التوريد',vatNo:'300000000000003',idScheme:'CRN',idNumber:'1012345678',street:'شارع الملك فهد',building:'1234',postal:'34425',district:'الخبر',city:'الخبر',region:'المنطقة الشرقية',country:'SA',additional:'1234'};
const buyer={...party,name:'شركة اختبار العميل',vatNo:'300000000000013',idNumber:'1012345679'};
const line=(quantity,unitPrice,more={})=>({description:'تأجير معدات & توريد مواد',unitCode:'EA',quantity,unitPrice,category:'S',rate:'15',...more});
const std=(name,lines,more={})=>({name,type:'388',financial:{lines},...more});
const cases=[
 std('rental',[line('100','850',{unitCode:'HUR'})],{expected:['85000.00','12750.00','97750.00']}),
 std('material',[line('10','100')],{expected:['1000.00','150.00','1150.00']}),
 {name:'credit',type:'381',financial:{lines:[line('10','850',{unitCode:'HUR'})]},original:'rental',expected:['8500.00','1275.00','9775.00']},
 {name:'debit',type:'383',financial:{lines:[line('1','1000')]},original:'material',expected:['1000.00','150.00','1150.00']},
 std('fraction-discount',[line('2.75','123.4567',{adjustments:[{charge:false,amount:'10.25',reasonCode:'95',reason:'Discount'}]}),line('0.125','1499.90')],{expected:['516.75','77.51','594.26'],legacy:{code:'BR-KSA-DEC-05',contains:'maximum two decimals'}}),
 std('fraction-two-decimal',[line('2.75','123.45',{adjustments:[{charge:false,amount:'10.25',reasonCode:'95',reason:'Discount'}]})],{expected:['329.24','49.39','378.63']}),
 std('tax-inclusive',[line('2','115',{taxInclusive:true})],{expected:['200.00','30.00','230.00']}),
 std('exempt',[line('1','500',{category:'E',rate:'0',reasonCode:'VATEX-SA-29',reason:'Financial services'})],{expected:['500.00','0.00','500.00']}),
 std('zero-rated',[line('1','500',{category:'Z',rate:'0',reasonCode:'VATEX-SA-35',reason:'Medicines and medical equipment'})],{expected:['500.00','0.00','500.00']}),
 std('out-of-scope',[line('1','500',{category:'O',rate:'0',reasonCode:'VATEX-SA-OOS',reason:'Actual out of scope scenario'})],{expected:['500.00','0.00','500.00'],legacy:{code:'BR-O-02',contains:'shall not contain the Seller VAT registration number'}}),
 std('document-adjustment',[line('3','250')],{financial:{lines:[line('3','250')],adjustments:[{charge:false,amount:'5.20',category:'S',rate:15,reason:'Discount',reasonCode:'95'},{charge:true,amount:'12.00',category:'S',rate:15,reason:'Cleaning',reasonCode:'CG'}]},expected:['756.80','113.52','870.32'],legacy:{code:'SaxonApiException',contains:'A sequence of more than one item is not allowed'}}),
 std('document-allowance',[line('3','250')],{financial:{lines:[line('3','250')],adjustments:[{charge:false,amount:'5.20',category:'S',rate:15,reason:'Discount',reasonCode:'95'}]},expected:['744.80','111.72','856.52']}),
 std('document-charge',[line('3','250')],{financial:{lines:[line('3','250')],adjustments:[{charge:true,amount:'12.00',category:'S',rate:15,reason:'Cleaning',reasonCode:'CG'}]},expected:['762.00','114.30','876.30'],legacy:{code:'BR-KSA-F-02',contains:"Allowance Indicator value MUST equal to 'false'"}}),
 std('export',[line('1','1000',{category:'Z',rate:'0',reasonCode:'VATEX-SA-32',reason:'Export of goods'})],{expected:['1000.00','0.00','1000.00'],buyer:{...buyer,vatNo:'',idScheme:'TIN',idNumber:'123456789',country:'AE',city:'Dubai',region:'Dubai',postal:'12345'},flags:{...flags,exported:true}}),
];
const results=[];let previous=store.INITIAL_PIH;let firstXML;
const report=()=>writeFileSync(join(dir,'results.json'),JSON.stringify({sdkVersion:'3.0.8',ksaRules:'2021-08-19',javaVersion:javaVersion.trim(),officialCurrentComplianceVerified:false,productionActivated:false,results},null,2),{mode:0o600});
function parseValidation(log){const global=log.match(/GLOBAL VALIDATION RESULT\s*=\s*(PASSED|FAILED)/g)||[];assert.equal(global.length,1,'SDK global outcome missing or ambiguous');const stages=Object.fromEntries([...log.matchAll(/\[(XSD|EN|KSA|PIH)\] validation result\s*:\s*(PASSED|FAILED)/g)].map(m=>[m[1],m[2]]));return {status:global[0].endsWith('PASSED')?'PASSED':'FAILED',stages,errors:[...log.matchAll(/CODE\s*:\s*([^,\r\n]+),\s*MESSAGE\s*:\s*([^\r\n]*)/g)].map(m=>({code:m[1].trim(),message:m[2].trim()}))};}
for(const [i,c] of cases.entries()){
 const calc=money.calculate(c.financial);
 assert.deepEqual([calc.net,calc.vat,calc.total],c.expected,c.name+' expected ledger totals');
 const input={businessNumber:'SDK-TEST-'+c.name,documentType:c.type,flags:c.flags||flags,seller:party,buyer:c.buyer||buyer,supplyDate:'2026-12-28',paymentMeans:'30',financial:c.financial,storedTotals:{net:calc.net,vat:calc.vat,total:calc.total},...(c.original?{originalNumber:'SDK-TEST-'+c.original,correctionReason:'تصحيح كمية'}:{})};
 const xml=builder.generate(input,{uuid:'12345678-1234-4234-8234-'+String(i+1).padStart(12,'0'),icv:i+1,pih:previous,issueDate:'2026-12-28',issueTime:'12:00:00'}).xml;
 if(!firstXML)firstXML=xml;
 const hashLog=call('generateHash',c.name,xml,previous),matches=[...hashLog.matchAll(/INVOICE HASH\s*=\s*([A-Za-z0-9+/]{43}=)/g)];assert.equal(matches.length,1);
 const sdkHash=matches[0][1],erpHash=invoiceHash(xml);assert.equal(sdkHash,erpHash,c.name+' SDK versus Node UTF-8 canonicalization');
 const validation=parseValidation(call('validate',c.name,xml,previous));
 const knownLegacy=validation.status==='FAILED'&&!!c.legacy&&validation.errors.length===1&&validation.errors[0].code===c.legacy.code&&validation.errors[0].message.includes(c.legacy.contains);
 if(validation.status==='PASSED')assert.deepEqual(validation.stages,{XSD:'PASSED',EN:'PASSED',KSA:'PASSED',PIH:'PASSED'});
 results.push({name:c.name,type:c.type,net:calc.net,vat:calc.vat,total:calc.total,hash:sdkHash,pih:previous,...validation,...(knownLegacy?{classification:'LEGACY_LIMITATION_NOT_CURRENT_VALIDATION'}:{})});report();
 console.log(c.name,validation.status,JSON.stringify(validation.stages),validation.errors.map(e=>e.code).join(','));
 // All later documents use the exact independent previous SDK digest.
 previous=sdkHash;
}
// Prove the SDK and ERP apply the same exclusions in addition to the
// Arabic content and sequential PIH tests. This is a hash-only synthetic
// fixture, never a cryptographic stamp or approved invoice.
const excluded=firstXML.replace('<cbc:ProfileID>','<ext:UBLExtensions><ext:UBLExtension/></ext:UBLExtensions><cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cbc:UUID>ignored</cbc:UUID></cac:AdditionalDocumentReference><cac:Signature><cbc:ID>ignored</cbc:ID></cac:Signature><cbc:ProfileID>');
const excludedLog=call('generateHash','hash-exclusions-only',excluded,store.INITIAL_PIH);
const excludedMatch=excludedLog.match(/INVOICE HASH\s*=\s*([A-Za-z0-9+/]{43}=)/);
assert.ok(excludedMatch);assert.equal(excludedMatch[1],results[0].hash);assert.equal(invoiceHash(excluded),results[0].hash);
results.push({name:'hash-exclusions-only',expected:'HASH_MATCH',status:'HASH_MATCH',hash:excludedMatch[1]});report();
console.log('hash-exclusions-only','MATCH');
for(const [name,xml,pih,expectedCode] of [
 ['wrong-pih',firstXML,previous,'KSA-13'],
 ['missing-postal',firstXML.replace(/<cac:AccountingCustomerParty>.*?<\/cac:AccountingCustomerParty>/,m=>m.replace('<cbc:PostalZone>34425</cbc:PostalZone>','')),store.INITIAL_PIH,['BR-10','BR-KSA-10','BR-KSA-63']],
 ['wrong-payable',firstXML.replace('<cbc:PayableAmount currencyID="SAR">97750.00</cbc:PayableAmount>','<cbc:PayableAmount currencyID="SAR">97751.00</cbc:PayableAmount>'),store.INITIAL_PIH,'BR-CO-16']
]){
 const validation=parseValidation(call('validate',name,xml,pih));
 assert.equal(validation.status,'FAILED',name+' must be rejected');assert.ok(validation.errors.some(e=>[].concat(expectedCode).includes(e.code)),name+' expected error '+expectedCode);
 results.push({name,expected:'FAILED',...validation});report();console.log(name,'REJECTED',expectedCode);
}
const failed=results.filter(x=>!x.expected&&x.status!=='PASSED');
console.log('Evidence directory:',dir);
const limitations=failed.filter(x=>x.classification==='LEGACY_LIMITATION_NOT_CURRENT_VALIDATION');
const unexpected=failed.filter(x=>!x.classification);
console.log('Positive SDK results:',cases.length-failed.length,'/',cases.length,'; negative cases verified:',results.filter(x=>x.expected==='FAILED').length,'; known legacy limitations:',limitations.map(x=>x.name).join(', '));
if(unexpected.length)throw Error('Unexpected SDK validation failures: '+unexpected.map(x=>x.name).join(', '));
if(limitations.length){console.log('Current SDK/Schematron and official API validation remain BLOCKED; legacy limitations are NOT classified as PASS.');process.exitCode=2;}

