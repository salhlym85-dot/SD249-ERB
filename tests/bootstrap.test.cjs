'use strict';
// Verify the combined startup route against the identical old authorization
// surfaces on both backends. Synthetic isolated data; no production access.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-bootstrap-'));
const token='private-bootstrap-test-only-0000000000000',password='Bootstrap-test-password-12345';
process.env.DATA_DIR=path.join(tmp,'node');process.env.NODE_ENV='production';process.env.ERP_SETUP_TOKEN=token;process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');
const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
seed.company={...seed.company,nameEn:'Synthetic company',nameAr:'شركة اختبارات'};
seed.customers=[{id:'c1',name:'PRIVATE_CUSTOMER'}];
seed.employees=[{id:'emp1',name:'PRIVATE_EMPLOYEE',status:'active',basic:9876}];
seed.settings={...seed.settings,disabledWorkspaces:['purchase']};
async function check(label,api){
 const setup=await api('setup','POST',{username:'admin',name:'Synthetic admin',password,setupToken:token});
 assert.equal(setup.status,200);
 const anonymous=await api('bootstrap'),publicStatus=await api('status');
 assert.equal(anonymous.status,401);assert.deepEqual(anonymous.body,{...publicStatus.body,error:'Please sign in'});assert.equal(anonymous.cache,'no-store');
 const empty=await api('bootstrap','GET',undefined,setup.cookie);
 assert.equal(empty.status,200);assert.equal(empty.body.data,null);assert.equal(empty.body.rev,0);
 const save=await api('data','PUT',{baseRev:0,data:seed},setup.cookie);assert.equal(save.status,200,JSON.stringify(save.body));
 for(const [username,role,permissions,employeeId] of [['sales01','custom',{sales:'read'}],['hr01','custom',{hr:'read'}],['viewer01','viewer'],['staff01','employee',undefined,'emp1'],['none01','custom',{}]]){
  const r=await api('users','POST',{username,name:username,password,role,permissions,employeeId},setup.cookie);
  assert.equal(r.status,200,JSON.stringify(r.body));
 }
 for(const username of ['admin','sales01','hr01','viewer01','staff01','none01']){
  const login=await api('login','POST',{username,password});assert.equal(login.status,200);const cookie=login.cookie;
  const boot=await api('bootstrap','GET',undefined,cookie),oldMe=await api('me','GET',undefined,cookie),status=await api('status','GET',undefined,cookie);
  assert.equal(boot.status,200);assert.equal(boot.cache,'no-store');
  assert.deepEqual(boot.body.user,oldMe.body.user);
  for(const [k,v] of Object.entries(status.body))assert.deepEqual(boot.body[k],v);
  const oldData=await api('data','GET',undefined,cookie);
  if(username==='staff01'){assert.equal(oldData.status,403);assert.ok(!Object.hasOwn(boot.body,'data'));assert.ok(!Object.hasOwn(boot.body,'rev'));}
  else{assert.equal(oldData.status,200);for(const [k,v] of Object.entries(oldData.body))assert.deepEqual(boot.body[k],v);}
  assert.ok(!Object.hasOwn(boot.body.user,'pw'));
  if(username==='sales01')assert.ok(!JSON.stringify(boot.body).includes('PRIVATE_EMPLOYEE'));
  if(username==='hr01')assert.ok(!JSON.stringify(boot.body).includes('PRIVATE_CUSTOMER'));
  assert.ok(boot.body.user.disabledWorkspaces.includes('purchase'));
  await api('logout','POST',undefined,cookie);
  assert.equal((await api('bootstrap','GET',undefined,cookie)).status,401);
 }
 console.log('PASS '+label+': projected bootstrap matches status/me/data for 6 roles; no employee data, no unauthorized/expired session, no caching');
}
function result(r){return r.json().then(body=>({status:r.status,body,cache:r.headers.get('cache-control'),cookie:(r.headers.get('set-cookie')||'').split(';')[0]}));}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port+'/api/';
 const options=(method,body,cookie)=>({method,headers:{'Content-Type':'application/json','X-ERP':'1','cf-connecting-ip':'192.0.2.10',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 try{
  await check('Node',async(route,method='GET',body,cookie)=>result(await fetch(url+route,options(method,body,cookie))));
  const {harness}=await import('./free-sqlite-adapter.mjs'),h=harness(path.join(tmp,'worker.sqlite'),path.join(__dirname,'../public'),token);
  try{await check('Worker/SQLite',async(route,method='GET',body,cookie)=>result(await h.fetch(new Request('https://erp.example.test/api/'+route,options(method,body,cookie)))));}finally{h.close();}
 }finally{server.close();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
