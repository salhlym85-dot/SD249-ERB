import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import Store from '../server/zatca-store.js';
import Receipt from '../server/zatca-posting-receipt.js';
import {sqliteAdapter} from '../server/zatca-local-recovery-backup.mjs';
// Actual pinned Wrangler/workerd SQLite Durable Object, fresh test data only.
// This config never exists in the production deployment; --local is mandatory.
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
 const snapshot=await call('/export-stage');assert.equal(snapshot.tables.zatca_documents.length,4);assert.equal(snapshot.tables.zatca_submission_attempts.length,2);assert.equal(snapshot.tables.zatca_document_artifacts.length,3);
 const altered=structuredClone(snapshot);altered.tables.zatca_documents[0].uuid='bad';
 const denied=await request('/stage/import',{snapshot:altered,expectedSchema,trustedSnapshotHash:snapshot.snapshotHash});assert.notEqual(denied.status,200);
 // Independently hashed but internally invalid fixture must fail after
 // entering the actual insert transaction; a fresh valid import still works.
 const corrupt=structuredClone(snapshot);corrupt.tables.zatca_advance_recognition_receipts[0].source_id='missing-source';const {snapshotHash:ignored,...badBody}=corrupt;corrupt.snapshotHash=Receipt.hash(badBody);
 const rolledBack=await request('/stage/import',{snapshot:corrupt,expectedSchema,trustedSnapshotHash:corrupt.snapshotHash});assert.notEqual(rolledBack.status,200);
 const imported=await call('/stage/import',{snapshot,expectedSchema,trustedSnapshotHash:snapshot.snapshotHash});assert.equal(imported.status,'ISOLATED_STAGE_IMPORTED');assert.equal(imported.officialClearanceVerified,false);
 const attempts=await Promise.all(Array.from({length:100},()=>request('/stage/issue',{sourceId:prep.sourceId})));assert.equal(attempts.filter(x=>x.status===200).length,1,JSON.stringify(attempts.slice(0,2)));assert.equal(attempts.filter(x=>x.status===409).length,99);
 const firstIssued=attempts.find(x=>x.status===200).body;assert.equal(firstIssued.icv,5);
 assert.equal((await call('/stage/outcome',{documentId:firstIssued.id,outcome:'REJECTED'})).status,'REJECTED');
 const intervening=await call('/stage/issue',{sourceId:prep.secondSource});assert.equal(intervening.icv,6);
 const corrected=await call('/stage/issue',{sourceId:prep.sourceId,replacesId:firstIssued.id});assert.equal(corrected.icv,7);assert.notEqual(corrected.uuid,firstIssued.uuid);
 assert.equal((await call('/stage/outcome',{documentId:corrected.id,outcome:'UNKNOWN'})).status,'CLEARANCE_UNKNOWN');
 assert.equal((await request('/stage/issue',{sourceId:prep.sourceId,replacesId:corrected.id})).status,409);
 const reservationId=snapshot.tables.zatca_advance_reservations[0].id;
 assert.notEqual((await request('/stage/final',{reservationId})).status,200);
 assert.notEqual((await request('/stage/outcome',{documentId:corrected.id,outcome:'CLEARED',reconcile:true,wrongDocumentId:intervening.id})).status,200);
 assert.equal((await call('/stage/outcome',{documentId:corrected.id,outcome:'CLEARED',reconcile:true})).officialClearanceVerified,false);
 assert.notEqual((await request('/stage/final',{reservationId})).status,200);
 assert.equal((await call('/stage/outcome',{documentId:intervening.id,outcome:'CLEARED'})).status,'CLEARED');
 const finalAttempts=await Promise.all(Array.from({length:100},()=>request('/stage/final',{reservationId})));assert.equal(finalAttempts.filter(x=>x.status===200).length,1,JSON.stringify(finalAttempts.slice(0,2)));assert.equal(finalAttempts.filter(x=>x.status===409).length,99);
 const finalIssued=finalAttempts.find(x=>x.status===200).body;assert.equal(finalIssued.icv,8);
 assert.equal((await call('/stage/final-outcome',{documentId:finalIssued.id,outcome:'REJECTED'})).status,'REJECTED');
 const finalCorrected=await call('/stage/final',{reservationId,replacesId:finalIssued.id});assert.equal(finalCorrected.icv,9);
 assert.equal((await call('/stage/final-outcome',{documentId:finalCorrected.id,outcome:'UNKNOWN'})).status,'CLEARANCE_UNKNOWN');
 assert.equal((await request('/stage/final',{reservationId,replacesId:finalCorrected.id})).status,409);
 assert.equal((await call('/stage/final-outcome',{documentId:finalCorrected.id,outcome:'CLEARED',reconcile:true})).officialClearanceVerified,false);
 assert.equal((await call('/stage/prepare-settlement',{documentId:finalCorrected.id})).officialClearanceVerified,false);
 const crash=await request('/stage/apply-settlement',{documentId:finalCorrected.id,injectRollback:true});assert.equal(crash.status,500);assert.match(crash.body.error,/Injected failure/);
 const pending=await call('/stage/check-pending-settlement',{documentId:finalCorrected.id});assert.equal(pending.revision,actual.revision);
 await stop();await start();assert.deepEqual(await call('/stage/check-pending-settlement',{documentId:finalCorrected.id}),pending);
 const postAttempts=await Promise.all(Array.from({length:100},()=>request('/stage/apply-settlement',{documentId:finalCorrected.id})));assert.equal(postAttempts.filter(x=>x.status===200&&x.body.status==='LOCAL_TEST_SETTLEMENT_POSTED').length,1,JSON.stringify(postAttempts.slice(0,2)));assert.equal(postAttempts.filter(x=>x.status===200&&x.body.status==='LOCAL_TEST_SETTLEMENT_ALREADY_POSTED').length,99);
 const stage=await call('/stage/verify');assert.equal(stage.icv,9);assert.equal(stage.revision,actual.revision+1);assert.deepEqual(stage.ledger,[230,-50,-157.5,-1000,977.5]);assert.equal(stage.prepaid,'172.50');assert.equal(stage.payable,'977.50');assert.equal(stage.officialClearanceVerified,false);assert.equal(stage.production,false);assert.equal((await call('/export-stage')).snapshotHash,snapshot.snapshotHash);
 await stop();await start();assert.deepEqual(await call('/stage/verify'),stage);assert.equal((await call('/export-stage')).snapshotHash,snapshot.snapshotHash);
 const over=await request('/stage/payment',{requestId:'over',amount:'977.51'});assert.notEqual(over.status,200);assert.deepEqual(await call('/stage/verify'),stage);
 const paid=await Promise.all(Array.from({length:100},()=>request('/stage/payment',{requestId:'exact',amount:'977.50'})));assert.equal(paid.filter(x=>x.status===200&&x.body.status==='PAYMENT_POSTED').length,1);assert.equal(paid.filter(x=>x.status===200&&x.body.status==='PAYMENT_ALREADY_POSTED').length,99);
 const afterPayment=await call('/stage/verify');assert.deepEqual(afterPayment.ledger,[1207.5,-50,-157.5,-1000,0]);assert.equal(afterPayment.revision,stage.revision+1);assert.equal(afterPayment.hash,stage.hash);
 await stop();await start();assert.deepEqual(await call('/stage/verify'),afterPayment);assert.equal((await call('/export-stage')).snapshotHash,snapshot.snapshotHash);
 console.log('PASS actual separate workerd SQLite namespace: validated trusted v11 source with rejected/corrected history, exact copy to v12, shared 386 XSD/hash/recognition binding, 100 competing HTTP issuance requests one succeeds, restart retained original source and chain; exact bound final 388 and 100 atomic settlement retries recover once after rollback; exact cash collection, overpayment denial and restart verified.');

}catch(e){await delay(500);console.error(log.replaceAll(token,'[local-token-redacted]'));throw e;}finally{await stop();rmSync(dir,{recursive:true,force:true});}
