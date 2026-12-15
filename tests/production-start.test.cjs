'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),net=require('net'),assert=require('assert/strict'),{spawn,spawnSync}=require('child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-prod-start-')),serverPath=path.join(__dirname,'../server/server.js');
const baseEnv={...process.env,DATA_DIR:dir,NODE_ENV:'production',SECURE_COOKIES:'1',HOST:'127.0.0.1',ERP_SETUP_TOKEN:'production-fixture-private-token-only'};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const insecure=spawnSync(process.execPath,[serverPath],{env:{...baseEnv,SECURE_COOKIES:'0'},encoding:'utf8',timeout:5000});assert.equal(insecure.status,1);assert.match(insecure.stderr,/SECURE_COOKIES=1/);console.log('PASS production process refuses insecure cookie configuration');
 const free=net.createServer();await new Promise(r=>free.listen(0,'127.0.0.1',r));const port=free.address().port;await new Promise(r=>free.close(r));const url='http://127.0.0.1:'+port;
 let child;
 async function start(){child=spawn(process.execPath,[serverPath],{env:{...baseEnv,PORT:String(port),PUBLIC_ORIGIN:'https://erp.example.test'},windowsHide:true,stdio:['ignore','pipe','pipe']});let logs='';child.stderr.on('data',b=>logs+=b);for(let i=0;i<100;i++){if(child.exitCode!==null)throw Error(logs);try{const r=await fetch(url+'/api/status');if(r.ok)return}catch{}await delay(100)}throw Error('Server startup timeout '+logs)}
 async function stop(){if(child&&child.exitCode===null){child.kill();await new Promise(r=>child.once('exit',r))}child=null}
 async function api(route,method='GET',body,cookie){const r=await fetch(url+'/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
 try{
  await start();const username='admin',password='Fixture-password-12345';const a=await api('setup','POST',{username,password,name:'Fixture',setupToken:baseEnv.ERP_SETUP_TOKEN});assert.equal(a.status,200);
  const record={coa:[{code:'1000'}],journal:[],customers:[{name:'Restart fixture'}]};assert.equal((await api('data','PUT',{baseRev:0,data:record},a.cookie)).status,200);
  await stop();await start();assert.equal((await api('me','GET',undefined,a.cookie)).status,401);const login=await api('login','POST',{username,password});assert.equal(login.status,200);const d=await api('data','GET',undefined,login.cookie);assert.equal(d.body.rev,1);assert.deepEqual(d.body.data,record);console.log('PASS actual production Node process restarts with saved account/data and invalidates old session');
 }finally{await stop()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{const safe=path.resolve(dir);if(path.dirname(safe)===path.resolve(os.tmpdir())&&path.basename(safe).startsWith('sumou-prod-start-'))fs.rmSync(safe,{recursive:true,force:true})});

