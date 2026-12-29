import assert from 'node:assert/strict';
import {createStandardCandidate,observeResponse,runOneStandardCompliance} from '../tools/zatca/sandbox-standard-compliance-trial.mjs';
const schema=process.env.ZATCA_UBL_XSD_DIR||'generated/zatca-runtime/schemas';
const c=createStandardCandidate({schemaDir:schema,now:new Date('2026-12-29T08:00:00Z'),uuid:'39b535bd-fb42-4c6c-aaa9-c87023283ac2'});
assert.equal(c.issueTime,'11:00:00');assert.equal(c.total,'97750.00');assert.equal(c.vat,'12750.00');assert.match(c.invoiceHash,/^[A-Za-z0-9+/]{43}=$/);
assert.ok(c.xml.includes(Buffer.from('300000000000003')));assert.doesNotMatch(c.xml.toString(),/<(?:ext:UBLExtensions|cac:Signature)\b|<cbc:ID>QR<\/cbc:ID>/);
const secret='MY-PRIVATE-TEST-TEXT';
const obs=observeResponse(200,{validationResults:{status:'PASS',infoMessages:[{code:'BR-KSA-01',message:secret}],warningMessages:[],errorMessages:[]},reportingStatus:null,clearanceStatus:'CLEARED',[secret]:secret});
assert.equal(obs.officialStandardComplianceVerified,false);assert.equal(obs.actualClearanceVerified,false);assert.equal(obs.validationStatus,'PASS');assert.deepEqual(obs.info.codes,['BR-KSA-01']);assert.equal(obs.unknownTopFieldCount,1);assert.doesNotMatch(JSON.stringify(obs),/MY-PRIVATE-TEST-TEXT/);
const previous=process.env.GITHUB_ACTIONS;
try{process.env.GITHUB_ACTIONS='false';await assert.rejects(()=>runOneStandardCompliance({},'synthetic-standard-invoice-compliance'),/gate denied/);}
finally{if(previous===undefined)delete process.env.GITHUB_ACTIONS;else process.env.GITHUB_ACTIONS=previous;}
console.log('PASS actual XSD/strict generated unsigned 388, Saudi time, exact totals/hash, bounded non-secret schema observation and no network from local tests');
