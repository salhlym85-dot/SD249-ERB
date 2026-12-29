import assert from 'node:assert/strict';
import {createStandardCandidate,observeResponse,runOneStandardCompliance,passedStandardCheck,matchedSandboxPcsid} from '../tools/zatca/sandbox-standard-compliance-trial.mjs';
const schema=process.env.ZATCA_UBL_XSD_DIR||'generated/zatca-runtime/schemas';
const c=createStandardCandidate({schemaDir:schema,now:new Date('2026-12-29T08:00:00Z'),uuid:'39b535bd-fb42-4c6c-aaa9-c87023283ac2'});
assert.equal(c.issueTime,'11:00:00');assert.equal(c.total,'97750.00');assert.equal(c.vat,'12750.00');assert.match(c.invoiceHash,/^[A-Za-z0-9+/]{43}=$/);
assert.ok(c.xml.includes(Buffer.from('300000000000003')));assert.doesNotMatch(c.xml.toString(),/<(?:ext:UBLExtensions|cac:Signature)\b|<cbc:ID>QR<\/cbc:ID>/);
const debit=createStandardCandidate({schemaDir:schema,scenario:'debit',icv:2,pih:c.invoiceHash,originalNumber:c.businessNumber});
const credit=createStandardCandidate({schemaDir:schema,scenario:'credit',icv:3,pih:debit.invoiceHash,originalNumber:c.businessNumber});
const material=createStandardCandidate({schemaDir:schema,scenario:'material',icv:4,pih:credit.invoiceHash});
assert.equal(debit.total,'977.50');assert.equal(credit.total,'9775.00');assert.equal(material.total,'1150.00');
assert.equal(new Set([c.uuid,debit.uuid,credit.uuid,material.uuid]).size,4);
assert.ok(debit.xml.includes(Buffer.from(c.businessNumber)));assert.ok(credit.xml.includes(Buffer.from(c.businessNumber)));
const good={validationResults:{status:'PASS',infoMessages:[{type:'INFO',status:'PASS',code:'XSD_ZATCA_VALID',category:'XSD',message:'valid'}],warningMessages:[],errorMessages:[]},clearanceStatus:'CLEARED',reportingStatus:null,qrSellertStatus:null,qrBuyertStatus:null};
assert.equal(passedStandardCheck(200,good),true);assert.equal(passedStandardCheck(202,good),false);
assert.equal(passedStandardCheck(200,{...good,qrSellertStatus:'UNEXPECTED'}),false);
assert.equal(matchedSandboxPcsid(200,{requestID:1,dispositionMessage:'ISSUED',binarySecurityToken:'invalid',secret:'test'},Buffer.alloc(5)),null);
const secret='MY-PRIVATE-TEST-TEXT';
const obs=observeResponse(200,{validationResults:{status:'PASS',infoMessages:[{code:'BR-KSA-01',message:secret}],warningMessages:[],errorMessages:[]},reportingStatus:null,clearanceStatus:'CLEARED',[secret]:secret});
assert.equal(obs.officialStandardComplianceVerified,false);assert.equal(obs.actualClearanceVerified,false);assert.equal(obs.validationStatus,'PASS');assert.deepEqual(obs.info.codes,['BR-KSA-01']);assert.equal(obs.unknownTopFieldCount,1);assert.doesNotMatch(JSON.stringify(obs),/MY-PRIVATE-TEST-TEXT/);
const previous=process.env.GITHUB_ACTIONS;
try{process.env.GITHUB_ACTIONS='false';await assert.rejects(()=>runOneStandardCompliance({},'synthetic-pcsid-association-compliance'),/gate denied/);}
finally{if(previous===undefined)delete process.env.GITHUB_ACTIONS;else process.env.GITHUB_ACTIONS=previous;}
console.log('PASS actual XSD/strict generated unsigned 388, Saudi time, exact totals/hash, bounded non-secret schema observation and no network from local tests');
