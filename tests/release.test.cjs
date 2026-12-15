'use strict';
const assert=require('assert/strict'),fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto'),{spawnSync}=require('child_process');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-release-test-'));
process.env.DATA_DIR=tmp;process.env.NODE_ENV='production';process.env.SECURE_COOKIES='1';process.env.PUBLIC_ORIGIN='https://erp.example.test';process.env.ERP_SETUP_TOKEN='private-token-for-release-test-only';
const State=require('../server/state');
(async()=>{
 const pw='Example-test-password-12345',salt=crypto.randomBytes(16).toString('hex'),old='scrypt$'+salt+'$'+crypto.scryptSync(pw,salt,64,{N:16384,r:8,p:1}).toString('hex');
 const usersPath=path.join(tmp,'users.json');fs.writeFileSync(usersPath,JSON.stringify([{username:'admin',name:'Test Admin',role:'admin',pw:old,createdAt:new Date().toISOString()}]));
 const data={coa:[{code:'1000',name:'Fixture'}],journal:[],customers:[{name:'Fixture'}]};
 fs.writeFileSync(path.join(tmp,'erp-data.json'),JSON.stringify(data));fs.writeFileSync(path.join(tmp,'erp-meta.json'),JSON.stringify({rev:7,savedBy:'fixture',savedAt:'2026-01-01'}));
 const {server}=require('../server/server');await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 try{
  let n=0;const check=(v,label)=>{assert.ok(v,label);console.log('PASS '+(++n)+' '+label)};
  async function api(route,method='GET',body,cookie,origin){const res=await fetch(url+'/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{}),...(origin?{Origin:origin}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});return {status:res.status,body:await res.json(),cookie:res.headers.get('set-cookie')}}
  const login=await fetch(url);check(login.ok&&login.headers.get('content-security-policy')?.includes("script-src 'self'")&&login.headers.get('x-robots-tag')?.includes('noindex'),'Login has strict CSP and private search indexing header');
  for(const asset of ['/login-assets/login.js','/login-assets/login.css','/login-assets/sumou-logo.png'])check((await fetch(url+asset)).status===200,'Public login asset '+asset);
  check((await fetch(url+'/js/app/00-letterhead-constants.js')).status===401,'App assets denied before login');
  check((await fetch(url+'/erp-state.json')).status===401,'Database not publicly served');
  check((await api('login','POST',{username:'admin',password:pw},undefined,'https://untrusted.example')).status===403,'Foreign origin denied');
  check((await api('login','POST',{username:'admin',password:'x'.repeat(17000)})).status===413,'Auth body limited');
  const result=await api('login','POST',{username:'admin',password:pw},undefined,'https://erp.example.test');
  check(result.status===200&&/^__Host-erp_sid=/.test(result.cookie)&&/HttpOnly/.test(result.cookie)&&/SameSite=Strict/.test(result.cookie)&&/; Secure/.test(result.cookie)&&!/Domain=/.test(result.cookie),'Production cookie is Secure, HttpOnly, SameSite, host-only');
  const cookie=result.cookie.split(';')[0];
  check(JSON.parse(fs.readFileSync(usersPath))[0].pw.startsWith('scrypt$v2$'),'Legacy password upgraded on successful sign-in');
  const loaded=await api('data','GET',undefined,cookie);check(loaded.body.rev===7&&loaded.body.data.customers[0].name==='Fixture','Legacy company data migrated with unchanged revision and records');
  const saved=await api('data','PATCH',{baseRev:7,changes:{customers:[{name:'Updated fixture'}]},remove:[]},cookie,'https://erp.example.test');
  check(saved.status===200&&saved.body.rev===8,'Atomic new revision committed');
  fs.writeFileSync(path.join(tmp,'erp-meta.json'),JSON.stringify({rev:7,savedBy:'stale mirror'}));fs.writeFileSync(path.join(tmp,'erp-data.json'),JSON.stringify(data));
  const reloaded=State.loadState(tmp);check(reloaded.meta.rev===8&&reloaded.data.customers[0].name==='Updated fixture','Restart would load authoritative atomic state instead of stale compatibility mirror');
  const hist=await api('history','GET',undefined,cookie);check(hist.body.revisions.includes('rev-00000008.json.gz'),'Saved revision available for backup');
  const newer=await api('data','PATCH',{baseRev:8,changes:{customers:[{name:'Newer fixture'}]},remove:[]},cookie,'https://erp.example.test');assert.equal(newer.body.rev,9);
  const restore=await api('restore','POST',{file:'rev-00000008.json.gz'},cookie,'https://erp.example.test');check(restore.status===200&&restore.body.rev===10,'Restore creates a new monotonic revision');
  const restored=await api('data','GET',undefined,cookie);check(restored.body.data.customers[0].name==='Updated fixture'&&restored.body.rev===10,'Restored data matches selected backup');
  for(let i=0;i<8;i++){const wrong=await api('login','POST',{username:'unknown-test',password:'bad-password'});assert.equal(wrong.status,401)}
  check((await api('login','POST',{username:'unknown-test',password:'bad-password'})).status===429,'Repeated wrong sign-in is rate limited');
  check((await api('logout','POST',{},cookie,'https://erp.example.test')).status===200&&(await api('me','GET',undefined,cookie)).status===401,'Logout invalidates server session');
  let resultCli=spawnSync(process.execPath,[path.join(__dirname,'../server/manage.js'),'check'],{encoding:'utf8',env:process.env});check(resultCli.status===0&&JSON.parse(resultCli.stdout).revision===10,'CLI check reads authoritative state');
  console.log('SUCCESS: '+n+' production safeguards verified.');
 }finally{await new Promise(r=>server.close(r))}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{const safe=path.resolve(tmp);if(path.dirname(safe)===path.resolve(os.tmpdir())&&path.basename(safe).startsWith('sumou-release-test-'))fs.rmSync(safe,{recursive:true,force:true})});

