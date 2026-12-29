import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {randomBytes} from 'node:crypto';
// Actual pinned Wrangler/workerd SQLite Durable Object, fresh test data only.
// This config never exists in the production deployment; --local is mandatory.
const root=resolve(import.meta.dirname,'..'),dir=mkdtempSync(join(tmpdir(),'sumou-zatca-active-runtime-')),token=randomBytes(24).toString('hex');
const home=join(dir,'home');mkdirSync(join(home,'.config'),{recursive:true});
const config=join(dir,'wrangler.json');writeFileSync(config,JSON.stringify({name:'sumou-zatca-recognition-test-only',main:join(root,'tests/fixtures/zatca-advance-workerd.mjs'),compatibility_date:'2026-12-07',workers_dev:false,preview_urls:false,send_metrics:false,define:{'process.env.NODE_ENV':'"test"'},durable_objects:{bindings:[{name:'TEST_DO',class_name:'RecognitionTestObject'}]},migrations:[{tag:'v1',new_sqlite_classes:['RecognitionTestObject']}] }));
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
async function call(path){const r=await fetch(base+path,{method:'POST',headers:{'x-test-token':token},signal:AbortSignal.timeout(60000)}),body=await r.json();assert.equal(r.status,200,JSON.stringify(body));return body;}
try{
 await start();const prep=await call('/start');assert.equal(prep.status,'PREPARED');assert.notEqual(prep.sourceId,prep.secondSource);
 await stop();await start(); // Pending intent and rolled-back ERP persist through restart.
 const forbidden=await fetch(base+'/retry',{method:'POST'});assert.equal(forbidden.status,403);
 const all=await Promise.all(Array.from({length:100},()=>call('/retry')));assert.equal(all.filter(x=>x.status==='LOCAL_ADVANCE_RECOGNITION_POSTED').length,1);assert.equal(all.filter(x=>x.status==='LOCAL_ADVANCE_RECOGNITION_ALREADY_POSTED').length,99);assert.ok(all.every(x=>x.sequenceConsumed===false&&x.officialClearanceVerified===false));
 const actual=await call('/finish');assert.equal(actual.revision,4);assert.deepEqual(actual.ledger,[230,-200,-30,0]);assert.equal(actual.basis,200);assert.equal(actual.vat,30);
 await stop();await start();assert.deepEqual(await call('/verify'),actual);
 console.log('PASS actual pinned Wrangler/workerd active recognition: atomic rollback and pending-intent restart, 100 concurrent retries exactly one posting, closed-period historical evidence, exact VAT ledger, immutable source, durable restart, no fiscal document or ICV.');
}catch(e){await delay(500);console.error(log.replaceAll(token,'[local-token-redacted]'));throw e;}finally{await stop();rmSync(dir,{recursive:true,force:true});}
