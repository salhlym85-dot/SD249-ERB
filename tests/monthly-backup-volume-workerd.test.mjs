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
 const r=await fetch(base+route,{signal:AbortSignal.timeout(120000),method,headers:{'Content-Type':'application/json','X-ERP':'1','x-test-token':token,...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
};
try{
 let ready=false;for(let i=0;i<90&&!exited;i++){try{if((await api('status')).status===200){ready=true;break;}}catch{}await delay(500);}assert.ok(ready,'Actual Workerd start failed');
 const login=await api('setup','POST',{username:'admin',name:'Synthetic administrator',password,setupToken:token});assert.equal(login.status,200);const admin=login.cookie;
 const seed=JSON.parse(readFileSync(join(root,'seed/empty-company.json'),'utf8'));seed.customers=[{id:'C',name:'Synthetic volume customer'}];
 seed.invoices=Array.from({length:10000},(_,i)=>({id:'INV-'+i,no:'INV-'+i,customerId:'C',date:'2026-12-01',due:'2026-12-31',total:115,ret:0,paidTrade:0,paidRet:0,jeId:'INV-'+i,lines:[],payments:[]}));
 seed.journal=Array.from({length:10000},(_,i)=>({id:'INV-'+i,date:'2026-12-01',source:'INV',memo:'Synthetic volume invoice '+i,lines:[{account:'1200',debit:115,credit:0,partner:'C'},{account:'4100',debit:0,credit:100},{account:'2100',debit:0,credit:15}]}));
 const seedBytes=Buffer.byteLength(JSON.stringify(seed));let started=performance.now();
 const put=await api('data','PUT',{baseRev:0,data:seed},admin);assert.equal(put.status,200,JSON.stringify(put.body));const saveMs=Math.round(performance.now()-started);
 const side=await fetch(base.replace(/api\/$/,'')+'seed-volume',{method:'POST',headers:{'x-test-token':token}});assert.equal(side.status,200);
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072}),key=randomBytes(32);
 const wrappedKey=publicEncrypt({key:publicKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key).toString('base64');
 const keyFingerprint=createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex');
 started=performance.now();
 const response=await fetch(base.replace(/api\/$/,'')+'capture',{method:'POST',headers:{'Content-Type':'application/json','x-test-token':token},body:JSON.stringify({month:'2026-12',now:Date.UTC(2026,11,31,21),key:key.toString('base64'),wrappedKey,keyFingerprint}),signal:AbortSignal.timeout(120000)});
 const result=await response.json();assert.equal(response.status,200,JSON.stringify(result));const captureMs=Math.round(performance.now()-started),m=result.manifest;
 assert.equal(m.counts.doc_events,10000);assert.ok(m.counts.security>=10000);assert.ok(m.parts.length<200);
 const manifestBytes=Buffer.from(JSON.stringify(m));assert.ok(manifestBytes.length<100000);
 const parts=new Map(),records=[];
 for(const p of m.parts){const r=await fetch(base.replace(/api\/$/,'')+'part?month='+m.month+'&idx='+p.idx,{headers:{'x-test-token':token}});assert.equal(r.status,200);parts.set(p.idx,Buffer.from(await r.arrayBuffer()));}
 const verified=Verify.verify(manifestBytes,{expectedHash:result.manifestHash,privateKey,readPart:i=>parts.get(i),onRecord:r=>{if(r.table==='chunks')records.push(r.row);}});
 const recovered=JSON.parse(gunzipSync(Buffer.concat(records.sort((a,b)=>a.idx-b.idx).map(r=>Buffer.from(r.value.$binary,'base64')))));
 assert.equal(recovered.invoices.length,10000);assert.equal(recovered.journal.length,10000);assert.equal(verified.rows,Object.values(m.counts).reduce((a,b)=>a+b,0));
 console.log('PASS actual Workerd volume: 10,000 invoices + 10,000 balanced journals + '+m.counts.security+' security + 10,000 document events; exact verified counts, '+m.parts.length+' encrypted frames; manifest '+manifestBytes.length+' B, ciphertext '+m.encryptedBytes+' B, seed '+seedBytes+' B; save '+saveMs+' ms, capture '+captureMs+' ms (local runtime, not production quota/CPU proof)');
}catch(e){console.error(log);throw e;}finally{
 if(!exited)try{process.platform==='win32'?child.kill():process.kill(-child.pid,'SIGTERM');}catch(_){}
 for(let i=0;i<20&&!exited;i++)await delay(100);
 if(!exited)try{process.platform==='win32'?child.kill('SIGKILL'):process.kill(-child.pid,'SIGKILL');}catch(_){}
 rmSync(dir,{recursive:true,force:true});
}
