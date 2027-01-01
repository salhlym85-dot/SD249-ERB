import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {generateKeyPairSync,publicEncrypt,privateDecrypt,randomUUID,randomBytes,createDecipheriv,createHash,constants,sign} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import Verify from '../server/monthly-backup-verify.js';
import Receipt from '../server/monthly-backup-receipt.js';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
// Real local Workers runtime, using only isolated Durable Object state.
// Wrangler is pinned in package-lock.json; --local prohibits real deploy.
const root=resolve(import.meta.dirname,'..'),dir=mkdtempSync(join(tmpdir(),'sumou-zatca-worker-'));
const port=await new Promise(resolvePort=>{const x=createServer().listen(0,'127.0.0.1',()=>{const p=x.address().port;x.close(()=>resolvePort(p));});});
const token='isolated-test-token-never-production-0123456789',password='Synthetic-only-password-1234';
const home=join(dir,'home');mkdirSync(join(home,'.config'),{recursive:true});
const config=join(dir,'wrangler.json');writeFileSync(config,JSON.stringify({name:'sumou-monthly-capture-test-only',main:join(root,'tests/fixtures/monthly-capture-worker.mjs'),compatibility_date:'2026-12-07',workers_dev:false,preview_urls:false,send_metrics:false,durable_objects:{bindings:[{name:'TEST_DO',class_name:'MonthlyCaptureTestObject'}]},migrations:[{tag:'v1',new_sqlite_classes:['MonthlyCaptureTestObject']}] }));
const command=join(root,'node_modules','wrangler','bin','wrangler.js');
const args=[command,'dev','--local','--config',config,'--ip','127.0.0.1','--port',String(port),'--persist-to',join(dir,'state'),'--var','ERP_SETUP_TOKEN:'+token,'--var','TEST_TOKEN:'+token,'--var','MONTHLY_BACKUP_V2_ENABLED:1','--show-interactive-dev-session=false'];
const child=spawn(process.execPath,args,{cwd:root,detached:process.platform!=='win32',env:{...process.env,HOME:home,XDG_CONFIG_HOME:join(home,'.config'),WRANGLER_LOG_PATH:join(dir,'logs'),WRANGLER_SEND_METRICS:'false',CI:'1',CLOUDFLARE_CF_FETCH_ENABLED:'false',NO_PROXY:'127.0.0.1,localhost'},stdio:['ignore','pipe','pipe']});
let log='';for(const channel of [child.stdout,child.stderr])channel.on('data',d=>log=(log+d).slice(-20000));
let exited=false;child.on('exit',()=>exited=true);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const base='http://127.0.0.1:'+port+'/api/';
const api=async(route,method='GET',body,cookie)=>{
 const r=await fetch(base+route,{signal:AbortSignal.timeout(30000),method,headers:{'Content-Type':'application/json','X-ERP':'1','x-test-token':token,...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
};
try{
 let ready=false;for(let i=0;i<90&&!exited;i++){try{if((await api('status')).status===200){ready=true;break;}}catch{}await delay(500);}
 assert.ok(ready,'Isolated Workerd start failed');
 const login=await api('setup','POST',{username:'admin',name:'Synthetic administrator',password,setupToken:token});
 assert.equal(login.status,200,JSON.stringify(login.body));const admin=login.cookie;
 const seed=JSON.parse(readFileSync(join(root,'seed/empty-company.json'),'utf8'));seed.customers=[{id:'test',name:'Synthetic monthly capture'}];
 seed.journal=[{id:'I',date:'2026-12-01',source:'INV',memo:'Synthetic invoice',lines:[{account:'1200',debit:115,credit:0,partner:'test'},{account:'4100',debit:0,credit:100},{account:'2100',debit:0,credit:15}]}];
 seed.invoices=[{id:'I',no:'I',customerId:'test',date:'2026-12-01',due:'2026-12-31',total:115,ret:0,paidTrade:0,paidRet:0,jeId:'I',lines:[],payments:[]}];
 let put=await api('data','PUT',{baseRev:0,data:seed},admin);assert.equal(put.status,200,JSON.stringify(put.body));
 const file=readFileSync(join(root,'tests/fixtures/files/timesheet.pdf')),digest=createHash('sha256').update(file).digest('hex');
 const upload=await api('files','POST',{invoice:'I',slot:'timesheet',name:'fixture.pdf',size:file.length,digest,batch:randomUUID()},admin);assert.equal(upload.status,200,JSON.stringify(upload.body));
 const sent=await fetch(base+'files/upload/'+upload.body.id+'/0',{method:'PUT',headers:{Cookie:admin,'X-ERP':'1','x-test-token':token,'Content-Type':'application/octet-stream'},body:file});assert.equal(sent.status,200);
 const finish=await api('files/upload/'+upload.body.id,'POST',{},admin);assert.equal(finish.status,200,JSON.stringify(finish.body));
 put=await api('data','PATCH',{baseRev:put.body.rev,changes:{invAttachments:[{id:'A',invId:'I',...finish.body.ready}]},remove:[]},admin);assert.equal(put.status,200,JSON.stringify(put.body));
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072}),key=randomBytes(32);
 const wrappedKey=publicEncrypt({key:publicKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key).toString('base64');
 const keyFingerprint=createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex');
 const input={month:'2026-12',now:Date.UTC(2026,11,31,21),key:key.toString('base64'),wrappedKey,keyFingerprint};
 const capture=async b=>{const r=await fetch(base.replace(/api\/$/,'')+'capture',{method:'POST',headers:{'Content-Type':'application/json','x-test-token':token},body:JSON.stringify(b)});return {status:r.status,body:await r.json()};};
 const bearer=randomBytes(32).toString('hex'),enrollment={publicKey:publicKey.export({type:'spki',format:'der'}).toString('base64'),tokenHash:createHash('sha256').update(bearer).digest('hex'),confirm:'CONFIGURE MONTHLY BACKUP'};
 assert.equal((await api('monthly-backup/configure','POST',enrollment,admin)).status,200);
 const delivery=async(path,method='GET',body)=>{const r=await fetch(base+'monthly-backup/delivery/'+path,{method,headers:{'X-ERP':'1','x-test-token':token,Authorization:'Bearer '+bearer,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()};};
 const challenge=await delivery('challenge');assert.equal(challenge.status,200);
 const proof=privateDecrypt({key:privateKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(challenge.body.encryptedChallenge,'base64')).toString('hex');
 assert.equal((await delivery('prove','POST',{challenge:proof,localProbeHash:createHash('sha256').update('synthetic folder proof').digest('hex')})).status,200);
 const activated=await api('monthly-backup/activate','POST',{confirm:'ACTIVATE MONTHLY BACKUP'},admin);assert.equal(activated.status,200,JSON.stringify(activated.body));
 assert.equal((await capture({...input,budget:50})).status,422);
 const result=await capture(input);assert.equal(result.status,200,JSON.stringify(result.body));
 const m=result.body.manifest;assert.equal(m.revision,put.body.rev);assert.equal(m.exactCutoff,true);
 let records=[],segments=[],encryptedParts=new Map(),sealedPins=new Map();
 for(const p of m.parts){
  const r=await fetch(base.replace(/api\/$/,'')+'part?month='+m.month+'&idx='+p.idx,{headers:{'x-test-token':token}});assert.equal(r.status,200);
  const b=Buffer.from(await r.arrayBuffer());encryptedParts.set(p.idx,b);assert.equal(createHash('sha256').update(b).digest('hex'),p.digest);
  const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAAD(Buffer.from('SUMOU-MONTHLY-V1|'+m.month+'|'+m.capturedAt+'|'+p.idx));d.setAuthTag(b.subarray(-16));
  segments.push(d.update(b.subarray(12,-16)),d.final());if(p.end){records.push(...gunzipSync(Buffer.concat(segments)).toString('utf8').trimEnd().split('\n').map(JSON.parse));segments=[];}
 }
 for(const p of m.pins){
  const r=await fetch(base.replace(/api\/$/,'')+'pin?month='+m.month+'&idx='+p.pin,{headers:{'x-test-token':token}});assert.equal(r.status,200);const b=Buffer.from(await r.arrayBuffer());
  sealedPins.set(p.pin,Verify.sealPinned(key,m,p,b));
 }
 assert.ok(m.pins.length);
 for(const p of m.pins){
  const envelope=await delivery(m.month+'/pin/'+p.pin);assert.equal(envelope.status,200,JSON.stringify(envelope.body));
  assert.deepEqual(Verify.decryptDeliveredPin(envelope.body,privateKey,m,p),file);
  assert.throws(()=>Verify.decryptDeliveredPin(envelope.body,generateKeyPairSync('rsa',{modulusLength:2048}).privateKey,m,p));
 }
 assert.equal(Verify.verify(Buffer.from(JSON.stringify(m)),{expectedHash:result.body.manifestHash,privateKey,readPart:i=>encryptedParts.get(i),readPinned:i=>sealedPins.get(i)}).status,'ENCRYPTED_CONTENT_VERIFIED');
 assert.equal(records.filter(r=>r.kind==='row').length,Object.values(m.counts).reduce((a,b)=>a+b,0));
 assert.ok(!JSON.stringify(records.filter(r=>r.table==='users')).includes(password));
 assert.equal((await capture({...input,now:input.now+1000})).body.manifestHash,result.body.manifestHash);
 assert.equal((await api('data','GET',undefined,admin)).body.rev,put.body.rev);
 console.log('PASS actual Workerd encrypted capture, budget rollback, SHA-256 and AES-GCM decrypt all rows, password absence, idempotence and revision retained');
 const sched=(await api('monthly-backup/status','GET',undefined,admin)).body;
 const run=await fetch(base.replace(/api\/$/,'')+'alarm-at',{method:'POST',headers:{'Content-Type':'application/json','x-test-token':token},body:JSON.stringify({now:Date.parse(sched.nextCutoff)+1000})});
 assert.equal(run.status,200);const alarmResult=await run.json();assert.ok(alarmResult.alarm>Date.parse(sched.nextCutoff));/* December 2026 was captured above; a later cutoff captures its own month as a second package. */
 const packages=new Date(Date.parse(sched.nextCutoff)+10800000-1000).toISOString().slice(0,7)==='2026-12'?1:2;assert.equal(alarmResult.status.pendingDelivery,packages);
 assert.equal((await delivery('status')).body.pendingDelivery,packages);
 const verification=Verify.verify(Buffer.from(JSON.stringify(m)),{expectedHash:result.body.manifestHash,privateKey,readPart:i=>encryptedParts.get(i),readPinned:i=>sealedPins.get(i)});
 const receipt={status:verification.status,manifestHash:result.body.manifestHash,parts:verification.parts,pins:verification.pins,rows:verification.rows,receiptHash:createHash('sha256').update(JSON.stringify(verification)).digest('hex')};
 assert.equal((await delivery(m.month+'/ack','POST',receipt)).status,403);
 const nonce=(await delivery(m.month+'/health-challenge')).body.nonce;
 const initialReceipt={...receipt,nonce};
 const signed={...initialReceipt,signature:sign('sha256',Receipt.receiptMessage(m.month,m.recipientKeyFingerprint,initialReceipt),{key:privateKey,padding:constants.RSA_PKCS1_PSS_PADDING,saltLength:32}).toString('base64')};
 assert.equal((await delivery(m.month+'/ack','POST',signed)).status,200);
 assert.equal((await delivery(m.month+'/ack','POST',signed)).body.alreadyRecorded,true);
 console.log('PASS actual Workerd RSA-PSS recipient receipt, bearer-only forgery denied, idempotent retry');
 console.log('PASS actual Workerd recipient RSA proof, admin activation, Durable Object re-armed alarm, pending delivery independent of browser');
}catch(e){console.error(log);throw e;}finally{
 if(!exited)try{process.platform==='win32'?child.kill():process.kill(-child.pid,'SIGTERM');}catch(_){}
 for(let i=0;i<20&&!exited;i++)await delay(100);
 if(!exited)try{process.platform==='win32'?child.kill('SIGKILL'):process.kill(-child.pid,'SIGKILL');}catch(_){}
 rmSync(dir,{recursive:true,force:true});
}
