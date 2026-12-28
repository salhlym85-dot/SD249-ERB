// Compare the exact synthetic files validated by the SDK with the production
// Worker C14N/XSD provider in a local-only, separate test Worker.
// No production routes, credentials, or database are touched.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {spawn,spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
const root=resolve(import.meta.dirname,'../..'),evidence=process.env.ZATCA_SDK_EVIDENCE&&resolve(process.env.ZATCA_SDK_EVIDENCE);
if(!evidence)throw Error('Set ZATCA_SDK_EVIDENCE to a completed synthetic SDK verification evidence directory.');
const report=JSON.parse(readFileSync(join(evidence,'results.json'),'utf8'));
assert.equal(report.sdkVersion,'3.0.8');assert.equal(report.officialCurrentComplianceVerified,false);
const rows=report.results.filter(x=>typeof x.hash==='string'&&!x.expected);
assert.ok(rows.length>=4);assert.ok(rows.every(x=>/^[a-z0-9-]+$/.test(x.name)&&/^[A-Za-z0-9+/]{43}=$/.test(x.hash)));
const prep=spawnSync(process.execPath,[join(root,'tools/prepare-zatca-runtime.mjs')],{cwd:root,stdio:'inherit',timeout:60000});assert.equal(prep.status,0);
const dir=mkdtempSync(join(tmpdir(),'sumou-zatca-actual-worker-')),home=join(dir,'home');mkdirSync(home,{mode:0o700});
const config=join(dir,'wrangler.toml');
writeFileSync(config,`name = "sumou-sdk-local-test"
main = ${JSON.stringify(join(root,'tests/fixtures/zatca-sdk-offline-worker.mjs'))}
compatibility_date = "2026-12-07"
workers_dev = false
send_metrics = false
[[rules]]
type = "Data"
globs = ["**/*.xsd"]
fallthrough = true
`);
const port=await new Promise(r=>{const s=createServer().listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p));});});
const env={PATH:process.env.PATH||'/usr/bin:/bin',HOME:home,XDG_CONFIG_HOME:home,WRANGLER_LOG_PATH:join(dir,'logs'),WRANGLER_SEND_METRICS:'false',CI:'1',CLOUDFLARE_CF_FETCH_ENABLED:'false',NO_PROXY:'127.0.0.1,localhost',...(process.env.NODE_OPTIONS?{NODE_OPTIONS:process.env.NODE_OPTIONS}:{})};
const child=spawn(process.execPath,[join(root,'node_modules/wrangler/bin/wrangler.js'),'dev','--local','--config',config,'--ip','127.0.0.1','--port',String(port),'--persist-to',join(dir,'state'),'--show-interactive-dev-session=false'],{cwd:root,env,detached:process.platform!=='win32',stdio:['ignore','pipe','pipe']});
let log='',exited=false;for(const s of [child.stdout,child.stderr])s.on('data',d=>log=(log+d).slice(-24000));child.on('exit',()=>exited=true);
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),base='http://127.0.0.1:'+port;
try{
 let ready=false;for(let i=0;i<60&&!exited;i++){try{if((await fetch(base,{signal:AbortSignal.timeout(1000)})).status===404){ready=true;break;}}catch{}await sleep(500);}
 assert.ok(ready,'Local workerd did not start: '+log);
 const results=[];
 for(const row of rows){
  const xml=readFileSync(join(evidence,row.name+'.xml'),'utf8');
  const res=await fetch(base,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({xml}),signal:AbortSignal.timeout(30000)});
  assert.equal(res.status,200,row.name+' worker result');const got=await res.json();
  assert.deepEqual(got,{schema:'PASS',hash:row.hash},row.name+' independent SDK vs actual workerd');
  results.push({name:row.name,sdkHash:row.hash,workerHash:got.hash,structuralValidation:got.schema});
 }
 writeFileSync(join(evidence,'worker-results.json'),JSON.stringify({runtime:'actual local workerd',officialCurrentComplianceVerified:false,results},null,2),{mode:0o600});
 console.log('PASS',results.length,'actual local workerd XSD and SHA-256 values exactly match the SDK 3.0.8 digest fixtures.');
}finally{
 if(!exited)try{process.platform==='win32'?child.kill():process.kill(-child.pid,'SIGTERM');}catch{}
 for(let i=0;i<20&&!exited;i++)await sleep(100);
 if(!exited)try{process.platform==='win32'?child.kill('SIGKILL'):process.kill(-child.pid,'SIGKILL');}catch{}
 rmSync(dir,{recursive:true,force:true});
}
