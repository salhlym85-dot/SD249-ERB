import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import storage from '../server/zatca-store.js';
import lifecycle from '../server/zatca-local-lifecycle.js';
import Recovery from '../server/zatca-recovery-checkpoint.js';
import {localIssuer} from '../server/zatca-local-issue.mjs';
import {invoiceHash} from '../server/zatca-hash-node.mjs';
const folder=mkdtempSync(join(tmpdir(),'sumou-zatca-local-lifecycle-'));
const filename=join(folder,'fiscal.sqlite');
process.env.NODE_ENV='test';
let db;
const dbAdapter=()=>{db=new DatabaseSync(filename);db.exec('PRAGMA foreign_keys=ON');const a=p=>p.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);return {exec:(q,...p)=>db.prepare(q).run(...a(p)),rows:(q,...p)=>db.prepare(q).all(...a(p)),one:(q,...p)=>db.prepare(q).get(...a(p))||null,tx(fn){db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}}};};
const schemas=process.env.ZATCA_UBL_XSD_DIR||resolve('generated/zatca-runtime/schemas');
let adapter=dbAdapter(),store=new storage.FiscalStore(adapter);
const actor='synthetic-test-operator',environment='sandbox',egsId='TEST-EGS';
store.registerUnit({environment,egsId,serial:'synthetic-egs'},actor);
assert.throws(()=>new lifecycle.LocalFiscalLifecycle(store,{canonicalHash:invoiceHash}),/not enabled/);
let flow=new lifecycle.LocalFiscalLifecycle(store,{canonicalHash:invoiceHash,isolatedTest:true});
let issue=localIssuer(store,schemas);
const p={name:'شركة اختبار',vatNo:'300000000000003',idScheme:'CRN',idNumber:'1234567890',street:'Synthetic street',building:'1234',district:'Test district',postal:'34425',city:'الخبر',country:'SA'};
const source=number=>({businessNumber:number,documentType:'388',flags:{thirdParty:false,nominal:false,exported:false,summary:false,selfBilled:false},seller:p,buyer:p,supplyDate:'2026-12-28',financial:{lines:[{description:'Synthetic rental',unitCode:'HUR',quantity:'100',unitPrice:'850',category:'S',rate:'15'}]},storedTotals:{net:'85000.00',vat:'12750.00',total:'97750.00'}});
const create=(number,more={})=>issue({environment,egsId,businessId:number,snapshot:source(number),...more},actor);
const unknown={testOnly:true,outcome:'UNKNOWN',code:'SYNTHETIC_TIMEOUT'};
const rejection={testOnly:true,outcome:'REJECTED',explicitRejection:true,code:'SYNTHETIC_REJECTION',httpStatus:400};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const enqueue=id=>flow.queue(environment,id,actor),claim=id=>flow.claim(environment,id,actor),finish=(id,a,r)=>flow.finish(environment,id,a.attemptId,r,actor);
const drow=id=>adapter.one('SELECT * FROM zatca_documents WHERE id=?',id);
function mockReturned(id){
 const d=drow(id),xml=Buffer.from(d.submitted_xml).toString('utf8');
 const time=new Date(d.issue_date+'T'+d.issue_time+'+03:00').toISOString().replace('.000Z','Z');
 const values=[p.name,p.vatNo,time,'97750.00','12750.00',Buffer.from(d.invoice_hash,'base64'),Buffer.from('dummy signature'),Buffer.from('dummy public key')];
 const qr=Buffer.concat(values.map((x,i)=>{const b=Buffer.isBuffer(x)?x:Buffer.from(x);return Buffer.concat([Buffer.from([i+1,b.length]),b]);})).toString('base64');
 const stamp='<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignatureValue>c3ludGhldGlj</ds:SignatureValue></ds:Signature></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>';
 const ref='<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">'+qr+'</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>';
 return Buffer.from(xml.replace('<cbc:ProfileID>',stamp+ref+'<cbc:ProfileID>'));
}
try{
 const first=await create('TEST-1');
 assert.throws(()=>flow.queue('production',first.id,actor),/disabled/);
 assert.equal(enqueue(first.id).status,'PENDING_CLEARANCE');assert.equal(enqueue(first.id).status,'PENDING_CLEARANCE');
 const claimed=claim(first.id);assert.ok(claimed);assert.equal(claim(first.id),null,'duplicate claim denied');
 assert.throws(()=>finish(first.id,claimed,{outcome:'CLEARED'}),/isolated/);
 assert.equal(finish(first.id,claimed,unknown).status,'CLEARANCE_UNKNOWN');
 const counters=()=>store.diagnostics().environments.find(x=>x.environment===environment);
 assert.equal(counters().reconciliationCount,1);assert.equal(counters().pendingCount,0);assert.equal(counters().rejectedCount,0);

 assert.equal(claim(first.id),null);assert.throws(()=>enqueue(first.id),/not eligible/);
 await assert.rejects(()=>create('TEST-1'),/already has/);
 await assert.rejects(()=>create('TEST-1'),/already has/);
 const retry={testOnly:true,outcome:'RETRY_PENDING',code:'SYNTHETIC_SAFE_RETRY',safeToRetry:true,delaySeconds:1,reconciliationEvidence:true};
 assert.throws(()=>flow.reconcile(environment,first.id,{...retry,safeToRetry:false},actor),/Safe retry/);
 assert.equal(flow.reconcile(environment,first.id,retry,actor).status,'RETRY_PENDING');
 assert.equal(claim(first.id),null);await pause(1050);
 const again=claim(first.id);assert.ok(again);const old=drow(first.id);assert.equal(again.uuid,old.uuid);assert.equal(again.icv,old.icv);assert.deepEqual(again.xml,Buffer.from(old.submitted_xml));assert.equal(again.invoiceHash,old.invoice_hash);
 assert.throws(()=>finish(first.id,again,{testOnly:true,outcome:'REJECTED',httpStatus:500,explicitRejection:true,code:'SYNTHETIC_5XX'}),/Explicit rejection evidence/);
 assert.equal(finish(first.id,again,rejection).status,'REJECTED');
 assert.equal(counters().reconciliationCount,0);assert.equal(counters().rejectedCount,1);

 assert.throws(()=>finish(first.id,again,rejection),/no longer eligible/);
 const interleaved=await create('TEST-2');const revised=await create('TEST-1',{replacesId:first.id});
 assert.equal(revised.icv,interleaved.icv+1);assert.equal(drow(revised.id).pih,interleaved.invoiceHash);assert.notEqual(revised.uuid,old.uuid);
 enqueue(revised.id);const corrected=claim(revised.id);
 assert.throws(()=>finish(revised.id,corrected,{testOnly:true,outcome:'OFFICIAL_FALLBACK',httpStatus:503,explicitClearanceDisabled:true,code:'SYNTHETIC_NOT_303'}),/disablement/);
 assert.throws(()=>finish(revised.id,corrected,{testOnly:true,outcome:'OFFICIAL_FALLBACK',httpStatus:303,code:'SYNTHETIC_REDIRECT'}),/disablement/);
 assert.equal(finish(revised.id,corrected,{testOnly:true,outcome:'OFFICIAL_FALLBACK',httpStatus:303,explicitClearanceDisabled:true,code:'SYNTHETIC_OFFICIAL_DISABLEMENT'}).status,'OFFICIAL_FALLBACK_PENDING');
 assert.equal(counters().documentCount,3);assert.equal(counters().pendingCount,2);assert.equal(counters().rejectedCount,1);

 assert.equal(claim(revised.id),null);
 // Official documented 303 is a distinct route. Only exact same persisted
 // bytes, never another fiscal invoice; no fake QR or clearance artifacts.
 const fallback=flow.claimFallback(environment,revised.id,actor);
 assert.equal(fallback.uuid,revised.uuid);assert.equal(fallback.icv,revised.icv);assert.deepEqual(fallback.xml,Buffer.from(drow(revised.id).submitted_xml));assert.equal(fallback.invoiceHash,revised.invoiceHash);
 assert.equal(flow.claimFallback(environment,revised.id,actor),null);
 assert.equal(flow.claimFallback(environment,interleaved.id,actor),null);
 const recoveryOptions={isolatedTest:true,canonicalHash:invoiceHash},erp={data:{},meta:{rev:1}};
 assert.equal(Recovery.checkpoint(store,erp,recoveryOptions).requiresReconciliation,1);
 const reported={testOnly:true,outcome:'REPORTED',code:'SYNTHETIC_REPORTED',httpStatus:202,response:{reportingStatus:'REPORTED',validationResults:{status:'WARNING',infoMessages:[],warningMessages:[{code:'TEST',message:'Synthetic warning',status:'WARNING'}],errorMessages:[]}}};
 assert.throws(()=>flow.finishFallback(environment,revised.id,fallback.attemptId,{...reported,httpStatus:500},actor),/inconsistent/);
 assert.throws(()=>flow.finishFallback(environment,revised.id,fallback.attemptId,{...reported,response:{...reported.response,reportingStatus:'NOT_REPORTED'}},actor),/inconsistent/);
 assert.throws(()=>finish(revised.id,fallback,{...reported,outcome:'CLEARED'}),/no longer eligible/);
 assert.equal(flow.finishFallback(environment,revised.id,fallback.attemptId,unknown,actor).status,'CLEARANCE_UNKNOWN');
 assert.throws(()=>adapter.exec("UPDATE zatca_document_state SET status='OFFICIAL_FALLBACK_PENDING' WHERE document_id=?",revised.id),/Latest explicit reporting attempt/);
 assert.throws(()=>adapter.exec("UPDATE zatca_document_state SET status='REPORTED_UNDER_OFFICIAL_FALLBACK' WHERE document_id=?",revised.id),/reporting evidence|reporting lifecycle|reporting attempt/);

 assert.throws(()=>flow.reconcile(environment,revised.id,{...rejection,reconciliationEvidence:true},actor),/separate reporting/);
 assert.throws(()=>flow.reconcileFallback(environment,revised.id,reported,actor),/reconciliation evidence/);
 assert.equal(flow.reconcileFallback(environment,revised.id,{...retry,reconciliationEvidence:true},actor).status,'OFFICIAL_FALLBACK_PENDING');
 assert.equal(flow.claimFallback(environment,revised.id,actor),null);await pause(1050);
 const secondFallback=flow.claimFallback(environment,revised.id,actor);
 assert.deepEqual(secondFallback.xml,fallback.xml);assert.equal(secondFallback.uuid,fallback.uuid);
 await pause(1050);assert.equal(flow.recover(environment,{olderThanSeconds:1},actor),1);
 assert.equal(flow.reconcileFallback(environment,revised.id,{...reported,reconciliationEvidence:true},actor).status,'REPORTED_UNDER_OFFICIAL_FALLBACK');
 assert.equal(flow.claimFallback(environment,revised.id,actor),null);assert.equal(claim(revised.id),null);
 assert.equal(adapter.one("SELECT COUNT(*) AS n FROM zatca_document_artifacts WHERE document_id=?",revised.id).n,0);
 assert.equal(adapter.one("SELECT COUNT(*) AS n FROM zatca_validation_results WHERE document_id=? AND validator='SYNTHETIC_REPORTING_TEST_ONLY'",revised.id).n,1);
 assert.equal(Recovery.checkpoint(store,erp,recoveryOptions).requiresReconciliation,0);
 assert.throws(()=>store.customerArtifact(environment,revised.id,'CLEARED_XML'),/Customer delivery disabled/);

 enqueue(interleaved.id);claim(interleaved.id);await pause(1050);
 db.close();adapter=dbAdapter();store=new storage.FiscalStore(adapter);flow=new lifecycle.LocalFiscalLifecycle(store,{canonicalHash:invoiceHash,isolatedTest:true});issue=localIssuer(store,schemas);
 assert.equal(flow.recover(environment,{olderThanSeconds:1},actor),1);assert.equal(flow.recover(environment,{olderThanSeconds:1},actor),0);assert.equal(claim(interleaved.id),null);
 const returned=mockReturned(interleaved.id);
 const mock={testOnly:true,outcome:'CLEARED',code:'SYNTHETIC_CONFIRMED',mockAuthorityConfirmed:true,reconciliationEvidence:true,clearedXml:returned};
 assert.throws(()=>flow.reconcile(environment,interleaved.id,{...mock,clearedXml:Buffer.from('not XML')},actor),/Malformed|root|Expected/);
 const done=flow.reconcile(environment,interleaved.id,mock,actor);assert.equal(done.status,'CLEARED');assert.equal(done.officialClearanceVerified,false);assert.equal(done.accountingState,'UNPOSTED');assert.equal(done.artifactState,'PENDING');
 const artifact=adapter.one("SELECT bytes FROM zatca_document_artifacts WHERE document_id=? AND kind='CLEARED_XML'",interleaved.id);assert.deepEqual(Buffer.from(artifact.bytes),returned);
 assert.equal(adapter.one("SELECT COUNT(*) AS n FROM zatca_validation_results WHERE document_id=? AND validator='SYNTHETIC_CONTRACT_TEST_ONLY'",interleaved.id).n,1);
 assert.equal(claim(interleaved.id),null);assert.equal(store.sequence(environment,egsId).icv,3);
 // Concurrent pending partial credits reserve the remaining exact tax-category
 // amounts. A rejected credit is released; a network-unknown credit is not.
 const note=(number,amount,kind='381',extra={})=>({...source(number),documentType:kind,originalNumber:'TEST-2',correctionReason:'Partial synthetic correction',paymentMeans:'30',financial:{lines:[{description:'Synthetic corrected rental amount',unitCode:'HUR',quantity:'1',unitPrice:String(amount),category:'S',rate:'15'}]},storedTotals:{net:amount.toFixed(2),vat:(amount*0.15).toFixed(2),total:(amount*1.15).toFixed(2)},...extra});
 const createNote=(snapshot,businessId=snapshot.businessNumber,more={})=>issue({environment,egsId,businessId,originalId:interleaved.id,snapshot,...more},actor);
 await assert.rejects(()=>createNote(note('BADREF',1000,'381',{originalNumber:'WRONG'})),/exact original/);
 await assert.rejects(()=>createNote(note('BADBUYER',1000,'381',{buyer:{...p,vatNo:'311000000000013'}})),/fiscal parties/);
 const [partial,excess]=await Promise.allSettled([createNote(note('CREDIT-1',50000)),createNote(note('CREDIT-2',40000))]);
 assert.equal(partial.status,'fulfilled');assert.equal(excess.status,'rejected');assert.match(excess.reason.message,/exceeds/);
 enqueue(partial.value.id);const creditClaim=claim(partial.value.id);finish(partial.value.id,creditClaim,unknown);
 await assert.rejects(()=>createNote(note('UNKNOWN-EXCESS',40000)),/exceeds/);
 flow.reconcile(environment,partial.value.id,{...rejection,reconciliationEvidence:true},actor);
 const second=await createNote(note('CREDIT-2',40000));assert.ok(second.id);
 const creditRest=await createNote(note('CREDIT-3',45000));assert.ok(creditRest.id);
 await assert.rejects(()=>createNote(note('CREDIT-OVER',1)),/exceeds/);
 const debit=await createNote(note('DEBIT-1',1000,'383'));assert.ok(debit.id);
 assert.equal(drow(debit.id).original_id,interleaved.id);
 assert.equal(drow(debit.id).document_type,'383');
 const history=store.history(environment,{status:'CLEARED'});
 assert.ok(history.documents.some(d=>d.id===interleaved.id));assert.equal(history.officialClearanceVerified,false);assert.equal(history.customerDeliveryEnabled,false);
 assert.throws(()=>store.customerArtifact(environment,interleaved.id,'CLEARED_XML'),/Customer delivery disabled/);
 assert.throws(()=>store.customerArtifact(environment,interleaved.id,'PDF_A3'),/Customer delivery disabled/);
 const rejectedFallback=await create('TEST-FALLBACK-REJECT');
 enqueue(rejectedFallback.id);const rc=claim(rejectedFallback.id);
 finish(rejectedFallback.id,rc,{testOnly:true,outcome:'OFFICIAL_FALLBACK',httpStatus:303,explicitClearanceDisabled:true,code:'SYNTHETIC_303'});
 const rf=flow.claimFallback(environment,rejectedFallback.id,actor);
 const rejectReport={testOnly:true,outcome:'REJECTED',code:'SYNTHETIC_REPORT_REJECT',httpStatus:400,explicitRejection:true,response:{reportingStatus:'NOT_REPORTED',validationResults:{status:'ERROR',infoMessages:[],warningMessages:[],errorMessages:[{code:'TEST',message:'Synthetic error',status:'ERROR'}]}}};
 assert.throws(()=>flow.finishFallback(environment,rejectedFallback.id,rf.attemptId,{...rejectReport,httpStatus:503},actor),/inconsistent/);
 assert.equal(flow.finishFallback(environment,rejectedFallback.id,rf.attemptId,rejectReport,actor).status,'REJECTED');
 const correctedReport=await create('TEST-FALLBACK-REJECT',{replacesId:rejectedFallback.id});
 assert.equal(correctedReport.icv,rejectedFallback.icv+1);assert.notEqual(correctedReport.uuid,rejectedFallback.uuid);
 assert.equal(drow(correctedReport.id).pih,rejectedFallback.invoiceHash);
 assert.ok(Recovery.checkpoint(store,erp,recoveryOptions).anchor);



 // Documentary reporting 409 is never a success, even if the caller
 // supplies an old synthetic outcome or retry flag. Existing synthetic 303
 // fixture permits rehearsing the hold; documentary 303 itself remains blocked.
 const reportDup=await create('SANDBOX-REPORT-DUPLICATE');
 enqueue(reportDup.id);const orig=claim(reportDup.id);
 finish(reportDup.id,orig,{testOnly:true,outcome:'OFFICIAL_FALLBACK',httpStatus:303,explicitClearanceDisabled:true,code:'SYNTHETIC_303'});
 const reportClaim=flow.claimFallback(environment,reportDup.id,actor),reportSaved=drow(reportDup.id),reportCounter=store.sequence(environment,egsId);
 const reportIdentity={environment,egsId,uuid:reportSaved.uuid,invoiceHash:reportSaved.invoice_hash,xmlIntegrityHash:reportSaved.xml_integrity_hash};
 const duplicateReporting={testOnly:true,outcome:'REPORTED',httpStatus:409,code:'SYNTHETIC_DUPLICATE',requestIdentity:reportIdentity,response:{reportingStatus:'NOT_REPORTED',validationResults:{status:'ERROR',infoMessages:[],warningMessages:[],errorMessages:[{type:'ERROR',code:null,category:null,message:'Invoice was already Reported successfully earlier.',status:'ERROR'}]}}};
 assert.equal(flow.finishFallback(environment,reportDup.id,reportClaim.attemptId,duplicateReporting,actor).status,'CLEARANCE_UNKNOWN');
 const saved409=JSON.parse(adapter.one('SELECT response_json FROM zatca_submission_attempts WHERE id=?',reportClaim.attemptId).response_json);
 assert.equal(saved409.reason,'DOCUMENTED_DUPLICATE_REPORTING_REQUIRES_RECONCILIATION');assert.deepEqual(saved409.requestIdentity,reportIdentity);assert.equal(saved409.officialReportingVerified,false);
 assert.equal(flow.claimFallback(environment,reportDup.id,actor),null);
 await assert.rejects(()=>create('SANDBOX-REPORT-DUPLICATE',{replacesId:reportDup.id}),/reject|replac|issu|already has a fiscal version/i);
 db.close();adapter=dbAdapter();store=new storage.FiscalStore(adapter);flow=new lifecycle.LocalFiscalLifecycle(store,{canonicalHash:invoiceHash,isolatedTest:true});issue=localIssuer(store,schemas);
 assert.equal(flow.claimFallback(environment,reportDup.id,actor),null);
 for(const fabricated of [reported,retry,rejectReport])assert.throws(()=>flow.reconcileFallback(environment,reportDup.id,{...fabricated,reconciliationEvidence:true},actor),/409 requires verified authority/);
 assert.equal(flow.reconcileFallback(environment,reportDup.id,{...duplicateReporting,requestIdentity:{...reportIdentity,uuid:'wrong'},reconciliationEvidence:true},actor).status,'CLEARANCE_UNKNOWN');
 assert.equal(flow.reconcileFallback(environment,reportDup.id,{...duplicateReporting,reconciliationEvidence:true},actor).status,'CLEARANCE_UNKNOWN');
 assert.equal(adapter.one("SELECT COUNT(*) AS n FROM zatca_submission_attempts WHERE document_id=? AND outcome='UNKNOWN'",reportDup.id).n,3);
 assert.deepEqual(store.sequence(environment,egsId),reportCounter);
 assert.equal(adapter.one("SELECT COUNT(*) AS n FROM zatca_document_artifacts WHERE document_id=?",reportDup.id).n,0);
 assert.throws(()=>store.customerArtifact(environment,reportDup.id,'CLEARED_XML'),/Customer delivery disabled/);
 console.log('PASS persisted Sandbox documentary 409 unknown/immutable reconciliation, no retry/rejection/replacement or delivery from conflicting duplicate evidence.');

 // User-provided rendered Sandbox Swagger 2.1.0 response shapes. All
 // returned XML below is synthetic, not an actual authority stamp.
 const exact=await create('SANDBOX-DUPLICATE'),other=await create('SANDBOX-OTHER'),saved=drow(exact.id),beforeSequence=store.sequence(environment,egsId);
 const identity={environment,egsId,uuid:saved.uuid,invoiceHash:saved.invoice_hash,xmlIntegrityHash:saved.xml_integrity_hash};
 const goodBody={clearanceStatus:'CLEARED',clearedInvoice:mockReturned(exact.id).toString('base64'),validationResults:{status:'PASS',infoMessages:[{type:'INFO',category:'XSD validation',code:'XSD_ZATCA_VALID',message:'Synthetic pass',status:'PASS'}],warningMessages:[],errorMessages:[]}};
 const observation=(httpStatus,body,extra={})=>({testOnly:true,requestIdentity:identity,sandboxResponse:{httpStatus,body},...extra});
 enqueue(exact.id);const exactAttempt=claim(exact.id);
 assert.equal(finish(exact.id,exactAttempt,observation(208,goodBody)).status,'CLEARANCE_UNKNOWN','first 208 requires reconciliation');
 assert.equal(adapter.one('SELECT COUNT(*) AS n FROM zatca_document_artifacts WHERE document_id=?',exact.id).n,0);
 const reconcile=body=>flow.reconcile(environment,exact.id,observation(208,body,{reconciliationEvidence:true}),actor);
 for(const body of [{...goodBody,clearedInvoice:null},{...goodBody,clearedInvoice:mockReturned(other.id).toString('base64')},{...goodBody,clearedInvoice:Buffer.from(mockReturned(exact.id).toString('utf8').replace(/<ds:SignatureValue>[^<]+<\/ds:SignatureValue>/,'')).toString('base64')},{...goodBody,clearedInvoice:Buffer.from(mockReturned(exact.id).toString('utf8').replace('<cbc:ID>QR</cbc:ID>','<cbc:ID>WRONG</cbc:ID>')).toString('base64')}])assert.equal(reconcile(body).status,'CLEARANCE_UNKNOWN');
 assert.equal(flow.reconcile(environment,exact.id,observation(208,goodBody,{reconciliationEvidence:true,requestIdentity:{...identity,invoiceHash:'wrong'}}),actor).status,'CLEARANCE_UNKNOWN');
 await assert.rejects(()=>create('SANDBOX-DUPLICATE',{replacesId:exact.id}),/already has/);
 assert.equal(reconcile(goodBody).status,'CLEARED');assert.deepEqual(Buffer.from(adapter.one("SELECT bytes FROM zatca_document_artifacts WHERE document_id=? AND kind='CLEARED_XML'",exact.id).bytes),mockReturned(exact.id));
 const last=adapter.one('SELECT * FROM zatca_submission_attempts WHERE document_id=? ORDER BY attempt_number DESC LIMIT 1',exact.id),evidence=JSON.parse(last.response_json);
 assert.equal(evidence.httpStatus,208);assert.equal(evidence.classification,'DUPLICATE_CLEARANCE_CANDIDATE');assert.equal(evidence.signatureVerified,false);assert.equal(evidence.officialClearanceVerified,false);assert.deepEqual(evidence.requestIdentity,identity);assert.equal(evidence.validation.status,'PASS');assert.equal(last.outcome,'CLEARED');
 assert.deepEqual(store.sequence(environment,egsId),beforeSequence);assert.equal(drow(exact.id).uuid,saved.uuid);assert.equal(drow(exact.id).icv,saved.icv);assert.deepEqual(Buffer.from(drow(exact.id).submitted_xml),Buffer.from(saved.submitted_xml));
 assert.throws(()=>reconcile(goodBody),/uncertain/);assert.throws(()=>adapter.exec('UPDATE zatca_submission_attempts SET response_json=? WHERE id=?','{}',last.id),/attempt transition/);assert.throws(()=>store.customerArtifact(environment,exact.id,'CLEARED_XML'),/Customer delivery disabled/);
 assert.equal(adapter.one('SELECT COUNT(*) AS n FROM zatca_posting_receipts WHERE document_id=?',exact.id).n,0);
 assert.equal(adapter.one('SELECT accounting_state FROM zatca_document_state WHERE document_id=?',exact.id).accounting_state,'UNPOSTED');
 // Fresh 400 explicit not cleared is rejection; generic redirect and even
 // documented 303 remain held pending separate authority/reporting evidence.
 const rejected=await create('SANDBOX-400');const makeIdentity=id=>{const d=drow(id);return {environment,egsId,uuid:d.uuid,invoiceHash:d.invoice_hash,xmlIntegrityHash:d.xml_integrity_hash};};
 enqueue(rejected.id);const a400=claim(rejected.id),error={type:'ERROR',category:'KSA',code:'BR-TEST',message:'Synthetic rejection',status:'ERROR'};
 assert.equal(finish(rejected.id,a400,{testOnly:true,requestIdentity:makeIdentity(rejected.id),sandboxResponse:{httpStatus:400,body:{clearanceStatus:'NOT_CLEARED',clearedInvoice:null,validationResults:{status:'ERROR',infoMessages:[],warningMessages:[],errorMessages:[error]}}}}).status,'REJECTED');
 for(const [n,message] of [['SANDBOX-303-GENERIC','generic'],['SANDBOX-303-DOCUMENTED','Clearance is deactiviated. Please use the /invoices/reporting/single endpoint instead.']]){
  const d=await create(n);enqueue(d.id);assert.equal(finish(d.id,claim(d.id),{testOnly:true,requestIdentity:makeIdentity(d.id),sandboxResponse:{httpStatus:303,body:{message}}}).status,'CLEARANCE_UNKNOWN');assert.equal(flow.claimFallback(environment,d.id,actor),null);
 }
 const warned=await create('SANDBOX-202');enqueue(warned.id);const warning={type:'WARNING',category:'KSA',code:'BR-WARN',message:'Synthetic warning',status:'WARNING'};
 assert.equal(finish(warned.id,claim(warned.id),{testOnly:true,requestIdentity:makeIdentity(warned.id),sandboxResponse:{httpStatus:202,body:{...goodBody,clearedInvoice:mockReturned(warned.id).toString('base64'),validationResults:{...goodBody.validationResults,status:'WARNING',warningMessages:[warning]}}}}).status,'CLEARED');
 assert.equal(JSON.parse(adapter.one('SELECT response_json FROM zatca_submission_attempts WHERE document_id=?',warned.id).response_json).validation.warnings[0].code,'BR-WARN');
 assert.ok(Recovery.checkpoint(store,erp,recoveryOptions).anchor);
 console.log('PASS test-only documented Sandbox 208 reconciliation exact original XML and identity, mismatches stay unknown, immutable attempts/warnings, no counter reuse, no duplicate posting/customer delivery, 303 held and explicit 400 rejection.');
 console.log('PASS isolated test lifecycle only: partial credit reservations, excessive credit denial, debit reference, duplicate claim, timeout/unknown, no replacement, safe same-byte retry, explicit rejection and corrected hash chain, 303-only reporting fallback, same-byte retry, reporting rejection/reconciliation, no false clearance, checkpoint and crash/restart unknown, synthetic structural clearance and immutable returned bytes; no official clearance or accounting/PDF claimed.');
}finally{db.close();rmSync(folder,{recursive:true,force:true});}
