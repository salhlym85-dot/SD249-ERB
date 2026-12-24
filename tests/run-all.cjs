'use strict';
/* Runs every test file in tests/ (*.test.cjs and *.test.mjs), a few at a time, and fails if any fails.
     node tests/run-all.cjs                 all tests, TEST_JOBS at a time (default 2)
     TEST_SHARD=2/4 node tests/run-all.cjs  the second quarter of them (used by CI to split the work)
     node tests/run-all.cjs hr dashboards   only the files whose names contain one of the words
   Browser tests under parallel load can time out. A test that fails is run once more on its own; it counts as passed
   only if that run passes, and the summary names it as retried so a real slow-down is still visible.
   Each test's output is written to TEST_LOG_DIR (default test-logs/) and printed when it fails. */
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const dir=__dirname,logs=path.resolve(process.env.TEST_LOG_DIR||path.join(dir,'..','test-logs'));
const jobs=Math.max(1,Number(process.env.TEST_JOBS)||2),timeoutMs=(Number(process.env.TEST_TIMEOUT_MIN)||15)*60000;
const words=process.argv.slice(2);
let files=fs.readdirSync(dir).filter(f=>/\.test\.(cjs|mjs)$/.test(f)).sort();
if(words.length)files=files.filter(f=>words.some(w=>f.includes(w)));
const shard=/^(\d+)\/(\d+)$/.exec(process.env.TEST_SHARD||'');
if(shard){const i=Number(shard[1]),n=Number(shard[2]);files=files.filter((_,k)=>k%n===i-1);}
fs.mkdirSync(logs,{recursive:true});
function run(file,tag){
 return new Promise(done=>{
  const started=Date.now(),log=path.join(logs,file+(tag?'.'+tag:'')+'.log'),out=fs.createWriteStream(log);
  const child=spawn(process.execPath,[path.join(dir,file)],{env:process.env,stdio:['ignore','pipe','pipe']});
  child.stdout.pipe(out,{end:false});child.stderr.pipe(out,{end:false});
  const timer=setTimeout(()=>{out.write('\n[run-all] timed out after '+timeoutMs/60000+' min\n');child.kill('SIGKILL');},timeoutMs);
  child.on('close',code=>{clearTimeout(timer);out.end(()=>done({file,code,seconds:Math.round((Date.now()-started)/1000),log}));});
 });
}
async function pool(list,limit){
 const results=[];let next=0;
 await Promise.all(Array.from({length:Math.min(limit,list.length)},async()=>{
  while(next<list.length){const file=list[next++];const r=await run(file);results.push(r);
   console.log((r.code===0?'ok  ':'FAIL')+'  '+file+'  ('+r.seconds+' s)');}
 }));
 return results;
}
(async()=>{
 if(!files.length){console.log('No test files selected.');return;}
 console.log('Running '+files.length+' test file(s), '+jobs+' at a time'+(shard?', shard '+shard[0]:'')+'.');
 const first=await pool(files,jobs),failed=first.filter(r=>r.code!==0),retried=[],broken=[];
 for(const r of failed){
  console.log('retry '+r.file+' on its own');
  const again=await run(r.file,'retry');
  if(again.code===0)retried.push(r.file);
  else{broken.push(again);console.log('\n===== '+r.file+' (first run) =====\n'+fs.readFileSync(r.log,'utf8').slice(-4000)+'\n===== '+r.file+' (retry) =====\n'+fs.readFileSync(again.log,'utf8').slice(-4000));}
 }
 const summary=['Passed: '+(files.length-broken.length)+' of '+files.length,
  retried.length?'Passed only when retried on its own: '+retried.join(', '):'',
  broken.length?'Failed: '+broken.map(r=>r.file).join(', '):''].filter(Boolean).join('\n');
 console.log('\n'+summary);
 if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'### Tests'+(shard?' (shard '+shard[0]+')':'')+'\n\n'+summary.split('\n').map(l=>'- '+l).join('\n')+'\n');
 process.exitCode=broken.length?1:0;
})();
