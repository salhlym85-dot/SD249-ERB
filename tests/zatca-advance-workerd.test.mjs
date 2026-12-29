import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import Store from '../server/zatca-store.js';
import Receipt from '../server/zatca-posting-receipt.js';
import {sqliteAdapter} from '../server/zatca-local-recovery-backup.mjs';
// Actual pinned Wrangler/workerd SQLite Durable Object, fresh test data only.
// This config never exists in the production deployment; --local is mandatory.
const scenario=process.env.ZATCA_STAGE_CASE;
if(!scenario){
 for(const name of ['independent-customers','same-customer','linked-material']){const run=spawnSync(process.execPath,[import.meta.filename],{stdio:'inherit',env:{...process.env,ZATCA_STAGE_CASE:name}});if(run.error)throw run.error;if(run.status!==0)process.exit(run.status??1);}
 process.exit(0);
}
assert.ok(['independent-customers','same-customer','linked-material'].includes(scenario));const sameCustomer=scenario==='same-customer'||scenario==='linked-material',material=scenario==='linked-material';
const root=resolve(import.meta.dirname,'..'),dir=mkdtempSync(join(tmpdir(),'sumou-zatca-active-runtime-')),token=randomBytes(24).toString('hex');
const home=join(dir,'home');mkdirSync(join(home,'.config'),{recursive:true});
const config=join(dir,'wrangler.json');writeFileSync(config,JSON.stringify({name:'sumou-zatca-recognition-test-only',main:join(root,'tests/fixtures/zatca-advance-workerd.mjs'),compatibility_date:'2026-12-07',workers_dev:false,preview_urls:false,send_metrics:false,define:{'process.env.NODE_ENV':'"test"'},rules:[{type:'Data',globs:['**/*.xsd'],fallthrough:true}],durable_objects:{bindings:[{name:'TEST_DO',class_name:'RecognitionTestObject'},{name:'STAGE_DO',class_name:'StageTestObject'}]},migrations:[{tag:'v1',new_sqlite_classes:['RecognitionTestObject','StageTestObject']}] }));
const command=join(root,'node_modules','wrangler','bin','wrangler.js'),delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let child,exited,base,log='';
async function start(){
 const port=await new Promise(resolvePort=>{const x=createServer().listen(0,'127.0.0.1',()=>{const p=x.address().port;x.close(()=>resolvePort(p));});});
 base='http://127.0.0.1:'+port;
 const args=[command,'dev','--local','--config',config,'--ip','127.0.0.1','--port',String(port),'--persist-to',join(dir,'state'),'--var','ISOLATED_RUNTIME_TEST:'+token,'--show-interactive-dev-session=false'];
 child=spawn(process.execPath,args,{cwd:root,detached:process.platform!=='win32',env:{...process.env,HOME:home,XDG_CONFIG_HOME:join(home,'.config'),WRANGLER_LOG_PATH:join(dir,'logs'),WRANGLER_SEND_METRICS:'false',CI:'1',CLOUDFLARE_CF_FETCH_ENABLED:'false',NO_PROXY:'127.0.0.1,localhost'},stdio:['ignore','pipe','pipe']});exited=false;
 for(const ch of [child.stdout,child.stderr])ch.on('data',d=>log=(log+d).slice(-20000));child.on('exit',()=>exited=true);
 for(let i=0;i<90&&!exited;i++){try{const r=await fetch(base+'/health',{signal:AbortSignal.timeout(1000)});if(r.status===403)return;}catch{}await delay(500);}
 throw Error('Isolated actual runtime failed to start');
}
async function stop(){if(!child)return;if(!exited)try{process.platform==='win32'?child.kill():process.kill(-child.pid,'SIGTERM');}catch{}for(let i=0;i<30&&!exited;i++)await delay(100);if(!exited)try{process.platform==='win32'?child.kill():process.kill(-child.pid,'SIGKILL');}catch{}child=null;}
async function request(path,input){const r=await fetch(base+path,{method:'POST',headers:{'x-test-token':token,'content-type':'application/json'},...(input===undefined?{}:{body:JSON.stringify(input)}),signal:AbortSignal.timeout(60000)});return {status:r.status,body:await r.json()};}
async function call(path,input){const r=await request(path,input);assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
try{
 await start();const prep=await call('/start');assert.equal(prep.status,'PREPARED');assert.notEqual(prep.sourceId,prep.secondSource);
 await stop();await start(); // Pending intent and rolled-back ERP persist through restart.
 const forbidden=await fetch(base+'/retry',{method:'POST'});assert.equal(forbidden.status,403);
 const all=await Promise.all(Array.from({length:100},()=>call('/retry')));assert.equal(all.filter(x=>x.status==='LOCAL_ADVANCE_RECOGNITION_POSTED').length,1);assert.equal(all.filter(x=>x.status==='LOCAL_ADVANCE_RECOGNITION_ALREADY_POSTED').length,99);assert.ok(all.every(x=>x.sequenceConsumed===false&&x.officialClearanceVerified===false));
 const actual=await call('/finish');assert.equal(actual.revision,4);assert.deepEqual(actual.ledger,[230,-200,-30,0]);assert.equal(actual.basis,200);assert.equal(actual.vat,30);
 await stop();await start();assert.deepEqual(await call('/verify'),actual);
 console.log('PASS actual pinned Wrangler/workerd active recognition: atomic rollback and pending-intent restart, 100 concurrent retries exactly one posting, closed-period historical evidence, exact VAT ledger, immutable source, durable restart, no fiscal document or ICV.');
 const trusted=new DatabaseSync(':memory:');let expectedSchema;try{new Store.FiscalStore(sqliteAdapter(trusted));expectedSchema=trusted.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name LIKE 'zatca_%' ORDER BY type,name").all();}finally{trusted.close();}
 const independent=await call('/extend-source',{sameCustomer,material});assert.equal(independent.customerId,sameCustomer?'C1':'C2');assert.equal(independent.revision,actual.revision+2);const snapshot=await call('/export-stage');const revision=independent.revision;assert.equal(snapshot.tables.zatca_documents.length,4);assert.equal(snapshot.tables.zatca_submission_attempts.length,2);assert.equal(snapshot.tables.zatca_document_artifacts.length,3);
 const altered=structuredClone(snapshot);altered.tables.zatca_documents[0].uuid='bad';
 const denied=await request('/stage/import',{snapshot:altered,expectedSchema,trustedSnapshotHash:snapshot.snapshotHash});assert.notEqual(denied.status,200);
 // Independently hashed but internally invalid fixture must fail after
 // entering the actual insert transaction; a fresh valid import still works.
 const corrupt=structuredClone(snapshot);corrupt.tables.zatca_advance_recognition_receipts[0].source_id='missing-source';const {snapshotHash:ignored,...badBody}=corrupt;corrupt.snapshotHash=Receipt.hash(badBody);
 const rolledBack=await request('/stage/import',{snapshot:corrupt,expectedSchema,trustedSnapshotHash:corrupt.snapshotHash});assert.notEqual(rolledBack.status,200);
 const imported=await call('/stage/import',{snapshot,expectedSchema,trustedSnapshotHash:snapshot.snapshotHash});assert.equal(imported.status,'ISOLATED_STAGE_IMPORTED');assert.equal(imported.officialClearanceVerified,false);
 const physicalBefore=material?await call('/stage/probe-material',{}):null;
 if(material){assert.deepEqual({...physicalBefore,stockHash:null},{stockHash:null,stockMoves:2,cogsCount:0,cogs:0,inventory:80,invoicedQty:0,invoiceIssued:0,linkedDrafts:1});const changed=await request('/stage/probe-material',{tamper:true});assert.notEqual(changed.status,200);}

 const attempts=await Promise.all(Array.from({length:100},()=>request('/stage/issue',{sourceId:prep.sourceId,expectedRevision:revision})));assert.equal(attempts.filter(x=>x.status===200).length,1,JSON.stringify(attempts.slice(0,2)));assert.equal(attempts.filter(x=>x.status===409).length,99);
 const firstIssued=attempts.find(x=>x.status===200).body;assert.equal(firstIssued.icv,5);
 assert.equal((await call('/stage/outcome',{documentId:firstIssued.id,outcome:'REJECTED'})).status,'REJECTED');
 const intervening=await call('/stage/issue',{sourceId:prep.secondSource,expectedRevision:revision});assert.equal(intervening.icv,6);
 const corrected=await call('/stage/issue',{sourceId:prep.sourceId,replacesId:firstIssued.id,expectedRevision:revision});assert.equal(corrected.icv,7);assert.notEqual(corrected.uuid,firstIssued.uuid);
 assert.equal((await call('/stage/outcome',{documentId:corrected.id,outcome:'UNKNOWN'})).status,'CLEARANCE_UNKNOWN');
 assert.equal((await request('/stage/issue',{sourceId:prep.sourceId,replacesId:corrected.id,expectedRevision:revision})).status,409);
 const reservationId=snapshot.tables.zatca_advance_reservations[0].id;
 assert.notEqual((await request('/stage/final',{reservationId,expectedRevision:revision})).status,200);
 assert.notEqual((await request('/stage/outcome',{documentId:corrected.id,outcome:'CLEARED',reconcile:true,wrongDocumentId:intervening.id})).status,200);
 assert.equal((await call('/stage/outcome',{documentId:corrected.id,outcome:'CLEARED',reconcile:true})).officialClearanceVerified,false);
 assert.notEqual((await request('/stage/final',{reservationId,expectedRevision:revision})).status,200);
 assert.equal((await call('/stage/outcome',{documentId:intervening.id,outcome:'CLEARED'})).status,'CLEARED');
 const finalAttempts=await Promise.all(Array.from({length:100},()=>request('/stage/final',{reservationId,expectedRevision:revision})));assert.equal(finalAttempts.filter(x=>x.status===200).length,1,JSON.stringify(finalAttempts.slice(0,2)));assert.equal(finalAttempts.filter(x=>x.status===409).length,99);
 const finalIssued=finalAttempts.find(x=>x.status===200).body;assert.equal(finalIssued.icv,8);
 assert.equal((await call('/stage/final-outcome',{documentId:finalIssued.id,outcome:'REJECTED'})).status,'REJECTED');
 const finalCorrected=await call('/stage/final',{reservationId,replacesId:finalIssued.id,expectedRevision:revision});assert.equal(finalCorrected.icv,9);
 assert.equal((await call('/stage/final-outcome',{documentId:finalCorrected.id,outcome:'UNKNOWN'})).status,'CLEARANCE_UNKNOWN');
 assert.equal((await request('/stage/final',{reservationId,replacesId:finalCorrected.id,expectedRevision:revision})).status,409);
 assert.equal((await call('/stage/final-outcome',{documentId:finalCorrected.id,outcome:'CLEARED',reconcile:true})).officialClearanceVerified,false);
 assert.equal((await call('/stage/prepare-settlement',{documentId:finalCorrected.id,expectedRevision:revision})).officialClearanceVerified,false);
 const crash=await request('/stage/apply-settlement',{documentId:finalCorrected.id,injectRollback:true});assert.equal(crash.status,500);assert.match(crash.body.error,/Injected failure/);
 const pending=await call('/stage/check-pending-settlement',{documentId:finalCorrected.id});assert.equal(pending.revision,revision);
 await stop();await start();assert.deepEqual(await call('/stage/check-pending-settlement',{documentId:finalCorrected.id}),pending);
 const postAttempts=await Promise.all(Array.from({length:100},()=>request('/stage/apply-settlement',{documentId:finalCorrected.id})));assert.equal(postAttempts.filter(x=>x.status===200&&x.body.status==='LOCAL_TEST_SETTLEMENT_POSTED').length,1,JSON.stringify(postAttempts.slice(0,2)));assert.equal(postAttempts.filter(x=>x.status===200&&x.body.status==='LOCAL_TEST_SETTLEMENT_ALREADY_POSTED').length,99,JSON.stringify(postAttempts?.slice(0,2)));
 const stage=await call('/stage/verify-multi');assert.equal(stage.icv,9);assert.equal(stage.revision,revision+1);assert.deepEqual(stage.ledger,[460,-250,-187.5,-1000,977.5]);assert.equal(stage.settlements.length,1);assert.equal(stage.settlements[0].appliedGross,'172.50');assert.deepEqual(stage.settlementAmounts,[{prepaid:'172.50',payable:'977.50',refs:2}]);assert.deepEqual(stage.tax,{november:{count:2,taxable:200,vat:30},december:{count:2,taxable:50,vat:7.5}});assert.equal(stage.officialClearanceVerified,false);assert.equal(stage.production,false);assert.equal((await call('/export-stage')).snapshotHash,snapshot.snapshotHash);
 await stop();await start();assert.deepEqual(await call('/stage/verify-multi'),stage);assert.equal((await call('/export-stage')).snapshotHash,snapshot.snapshotHash);
 assert.deepEqual(stage.byCustomer,sameCustomer?[{customerId:'C1',tradeAR:977.5,advanceLiability:250,netStatement:727.5}]:[{customerId:'C1',tradeAR:977.5,advanceLiability:50,netStatement:927.5},{customerId:'C2',tradeAR:0,advanceLiability:200,netStatement:-200}]);assert.deepEqual(stage.combinedTax,{taxable:1050,vat:157.5});
 const probe=await call('/stage/probe-source',{receiptId:'RCPT-3'});assert.deepEqual(probe,{customerId:independent.customerId,sourceLiability:200,customerLiability:sameCustomer?250:200});
 const consumed=await request('/stage/probe-source',{receiptId:'RCPT-1'});assert.notEqual(consumed.status,200);assert.match(consumed.body.error,/Previously settled receipt/);
 const corruptJournal=await request('/stage/probe-source',{receiptId:'RCPT-3',tamperSettlement:true});assert.notEqual(corruptJournal.status,200);assert.match(corruptJournal.body.error,/Settlement journal/i);
 const badLiability=await request('/stage/probe-source',{receiptId:'RCPT-3',tamperLiability:true});assert.notEqual(badLiability.status,200);assert.match(badLiability.body.error,/balance requires reconciliation/);
 assert.deepEqual(await call('/stage/verify-multi'),stage);
 // Generate B's advance at the post-A checkpoint; then collect A, advancing
 // the ERP lineage again. B's final must accept the earlier verified ancestor.
 const secondaryAdvance=await Promise.all(Array.from({length:100},()=>request('/stage/issue',{sourceId:independent.sourceId,expectedRevision:stage.revision})));assert.equal(secondaryAdvance.filter(x=>x.status===200).length,1,JSON.stringify(secondaryAdvance.slice(0,2)));assert.equal(secondaryAdvance.filter(x=>x.status===409).length,99);
 const second=secondaryAdvance.find(x=>x.status===200).body;assert.equal(second.icv,10);
 await call('/stage/outcome',{documentId:second.id,outcome:'CLEARED'});
 const withSecondAdvance=await call('/stage/verify-multi');assert.equal(withSecondAdvance.revision,stage.revision);assert.equal(withSecondAdvance.icv,10);
 const over=await request('/stage/payment',{requestId:'over',documentId:finalCorrected.id,amount:'977.51',expectedRevision:stage.revision});assert.notEqual(over.status,200);assert.deepEqual(await call('/stage/verify-multi'),withSecondAdvance);
 const paid=await Promise.all(Array.from({length:100},()=>request('/stage/payment',{requestId:'exact',documentId:finalCorrected.id,amount:'977.50',expectedRevision:stage.revision})));assert.equal(paid.filter(x=>x.status===200&&x.body.status==='PAYMENT_POSTED').length,1);assert.equal(paid.filter(x=>x.status===200&&x.body.status==='PAYMENT_ALREADY_POSTED').length,99);
 const afterPayment=await call('/stage/verify-multi');assert.deepEqual(afterPayment.ledger,[1437.5,-250,-187.5,-1000,0]);assert.equal(afterPayment.revision,stage.revision+1);assert.equal(afterPayment.hash,withSecondAdvance.hash);
 await stop();await start();assert.deepEqual(await call('/stage/verify-multi'),afterPayment);assert.equal((await call('/export-stage')).snapshotHash,snapshot.snapshotHash);
 // The independent second customer uses the latest trusted ERP checkpoint,
 // not the immutable v11 origin. Reject stale revisions before consuming ICV.
 const stale=await request('/stage/issue',{sourceId:independent.sourceId,expectedRevision:revision});assert.notEqual(stale.status,200);assert.match(stale.body.error,/Stale/);assert.deepEqual(await call('/stage/verify-multi'),afterPayment);
 const rev2=afterPayment.revision;
 const reused=await request('/stage/issue',{sourceId:prep.sourceId,expectedRevision:rev2});assert.notEqual(reused.status,200);assert.deepEqual(await call('/stage/verify-multi'),afterPayment);
 const staleFinal=await request('/stage/final',{reservationId:independent.reservationId,expectedRevision:revision});assert.notEqual(staleFinal.status,200);assert.match(staleFinal.body.error,/Stale/);
 const override=await request('/stage/final',{reservationId:independent.reservationId,expectedRevision:rev2,allocations:[{sourceId:prep.sourceId,taxable:'50.00',vat:'7.50'}]});assert.notEqual(override.status,200);assert.match(override.body.error,/Only persisted reservation/);assert.deepEqual(await call('/stage/verify-multi'),afterPayment);
 const finals2=await Promise.all(Array.from({length:100},()=>request('/stage/final',{reservationId:independent.reservationId,expectedRevision:rev2})));assert.equal(finals2.filter(x=>x.status===200).length,1,JSON.stringify(finals2.slice(0,2)));assert.equal(finals2.filter(x=>x.status===409).length,99);
 const fin2=finals2.find(x=>x.status===200).body;assert.equal(fin2.icv,11);
 await call('/stage/final-outcome',{documentId:fin2.id,outcome:'REJECTED'});
 const corrected2=await call('/stage/final',{reservationId:independent.reservationId,replacesId:fin2.id,expectedRevision:rev2});assert.equal(corrected2.icv,12);
 await call('/stage/final-outcome',{documentId:corrected2.id,outcome:'CLEARED'});
 await call('/stage/prepare-settlement',{documentId:corrected2.id,expectedRevision:rev2});
 const rollback2=await request('/stage/apply-settlement',{documentId:corrected2.id,injectRollback:true});assert.equal(rollback2.status,500);assert.match(rollback2.body.error,/Injected failure/);
 const pending2=await call('/stage/check-pending-settlement',{documentId:corrected2.id});assert.equal(pending2.revision,rev2);
 const beforeSecond=await call('/stage/verify-multi');assert.equal(beforeSecond.revision,rev2);assert.equal(beforeSecond.settlements.length,1);
 if(material)assert.deepEqual(await call('/stage/probe-material',{replaceReservation:true}),physicalBefore);
 await stop();await start();assert.deepEqual(await call('/stage/verify-multi'),beforeSecond);
 const posted2=await Promise.all(Array.from({length:100},()=>request('/stage/apply-settlement',{documentId:corrected2.id})));assert.equal(posted2.filter(x=>x.status===200&&x.body.status==='LOCAL_TEST_SETTLEMENT_POSTED').length,1,JSON.stringify(posted2.slice(0,2)));assert.equal(posted2.filter(x=>x.status===200&&x.body.status==='LOCAL_TEST_SETTLEMENT_ALREADY_POSTED').length,99);
 const done=await call('/stage/verify-multi');assert.equal(done.icv,12);assert.equal(done.revision,rev2+1);assert.equal(done.settlements.length,2);assert.deepEqual(done.ledger,[1437.5,-150,-247.5,-1500,460]);assert.deepEqual(done.settlements[0],afterPayment.settlements[0]);assert.equal(done.postingHashes[0],afterPayment.postingHashes[0]);assert.deepEqual(done.paymentHashes,afterPayment.paymentHashes);assert.equal(done.settlements[1].appliedGross,'115.00');assert.deepEqual(done.settlementAmounts,[{prepaid:'172.50',payable:'977.50',refs:2},{prepaid:'115.00',payable:'460.00',refs:1}]);assert.deepEqual(done.tax,{november:{count:2,taxable:200,vat:30},december:{count:3,taxable:-50,vat:-7.5}});assert.equal(done.checkpoints.length,4);assert.equal(done.officialClearanceVerified,false);assert.equal(done.production,false);
 if(material){
  const physicalAfter=await call('/stage/probe-material',{});assert.deepEqual(physicalAfter,{...physicalBefore,cogsCount:1,cogs:80,inventory:0,invoicedQty:2,linkedDrafts:0});
  const changed=await request('/stage/probe-material',{tamper:true});assert.notEqual(changed.status,200);assert.match(changed.body.error,/stock evidence/i);
  await stop();await start();assert.deepEqual(await call('/stage/probe-material',{}),physicalAfter);
  assert.equal((await call('/stage/apply-settlement',{documentId:corrected2.id})).status,'LOCAL_TEST_SETTLEMENT_ALREADY_POSTED');assert.deepEqual(await call('/stage/probe-material',{}),physicalAfter);
  console.log('PASS linked material: actual delivery evidence before invoice, one invoice-time COGS80, inventory GL zero, no physical movements or delivery edits, quantity posted once and immutable evidence across restart.');
 }
 assert.deepEqual(done.byCustomer,sameCustomer?[{customerId:'C1',tradeAR:460,advanceLiability:150,netStatement:310}]:[{customerId:'C1',tradeAR:0,advanceLiability:50,netStatement:-50},{customerId:'C2',tradeAR:460,advanceLiability:100,netStatement:360}]);assert.deepEqual(done.combinedTax,{taxable:1450,vat:217.5});
 const consumedB=await request('/stage/probe-source',{receiptId:'RCPT-3'});assert.notEqual(consumedB.status,200);assert.match(consumedB.body.error,/Previously settled receipt/);
 const finalBadLiability=await request('/stage/probe-source',{receiptId:'RCPT-3',tamperLiability:true});assert.notEqual(finalBadLiability.status,200);assert.match(finalBadLiability.body.error,/balance requires reconciliation/);assert.deepEqual(await call('/stage/verify-multi'),done);
 await stop();await start();assert.deepEqual(await call('/stage/verify-multi'),done);assert.equal((await call('/export-stage')).snapshotHash,snapshot.snapshotHash);
 assert.equal((await call('/stage/apply-settlement',{documentId:finalCorrected.id})).status,'LOCAL_TEST_SETTLEMENT_ALREADY_POSTED');assert.deepEqual(await call('/stage/verify-multi'),done);
 if(material){
  const exactBefore=await call('/stage/probe-material',{});
  const paidMaterial=await call('/stage/payment',{requestId:'material-partial',documentId:corrected2.id,amount:'100.00',expectedRevision:done.revision});assert.equal(paidMaterial.status,'PAYMENT_POSTED');
  const partial=await call('/stage/verify-multi');assert.equal(partial.revision,done.revision+1);assert.deepEqual(partial.ledger,[1537.5,-150,-247.5,-1500,360]);assert.deepEqual(partial.byCustomer,[{customerId:'C1',tradeAR:360,advanceLiability:150,netStatement:210}]);assert.equal(partial.hash,done.hash);
  const overMaterial=await request('/stage/payment',{requestId:'material-over',documentId:corrected2.id,amount:'360.01',expectedRevision:partial.revision});assert.notEqual(overMaterial.status,200);assert.deepEqual(await call('/stage/verify-multi'),partial);
  await stop();await start();assert.deepEqual(await call('/stage/verify-multi'),partial);assert.deepEqual(await call('/stage/probe-material',{}),exactBefore);
  console.log('PASS linked material partial cash100, exact remaining AR360, overpayment360.01 denied, COGS and physical evidence unchanged.');
 }
 console.log('PASS '+scenario+' (distinct receipts and drafts): stale checkpoint rejected, current lineage retained, B settled after A paid and restart, 100 concurrent second posting retries exactly once with atomic rollback, original A receipt unchanged, B AR460, remaining combined advance liability150.');

 console.log('PASS actual separate workerd SQLite namespace: validated trusted v11 source with rejected/corrected history, exact copy to v12, shared 386 XSD/hash/recognition binding, 100 competing HTTP issuance requests one succeeds, restart retained original source and chain; exact bound final 388 and 100 atomic settlement retries recover once after rollback; exact cash collection, overpayment denial and restart verified.');

}catch(e){await delay(500);console.error(log.replaceAll(token,'[local-token-redacted]'));throw e;}finally{await stop();rmSync(dir,{recursive:true,force:true});}
