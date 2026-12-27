'use strict';
/* 27 Dec 2026: old data where a machine is on two confirmed orders in overlapping periods. The automatic rental
   contract (and purchase quantity) sync used to ride along with every save; the server refused its change, so no
   save of a user with rental or purchase rights went through (suppliers, timesheets). Every user saves now. */
const assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const repo=require('node:path').resolve(__dirname,'..');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
if(!process.env.PHASE){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'legacy-save-'));
 execFileSync(process.execPath,[__filename],{env:{...process.env,PHASE:'1',KEEP_DIR:dir},stdio:'inherit'});
 const f=path.join(dir,'erp-state.json'),st=JSON.parse(fs.readFileSync(f,'utf8'));st.data.salesOrders=JSON.parse(fs.readFileSync(path.join(dir,'legacy.json'),'utf8'));fs.writeFileSync(f,JSON.stringify(st));
 process.env.PHASE='2';process.env.KEEP_DIR=dir;
}
process.env.DATA_DIR=process.env.KEEP_DIR;process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port,password='Local-Synthetic-Permission-1234';
 async function api(p,method='GET',body,cookie){const r=await fetch(url+'/api/'+p,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 let admin;if(process.env.PHASE==='1'){admin=(await api('setup','POST',{username:'admin',name:'Admin',password})).cookie;}else{admin=(await api('login','POST',{username:'admin',password})).cookie;}
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.suppliers=[{id:'s1',name:'Gulf Hire',terms:15,vatNo:'311111111100003'}];
 seed.customers=[{id:'c1',name:'Cust A',terms:30}];
 seed.fleet=[{id:'u1',code:'CR-1',category:'Crane',plate:'P1',status:'available',monthRate:26000,account:'4010',ownership:'subhire',supplierId:'s1'}];
 const legacy=[{id:'SO-A',no:'SO-A',date:'2026-06-01',customerId:'c1',kind:'service',status:'confirmed',lines:[{id:'SO-A-L1',desc:'Crane',unitId:'u1',unit:'HR',qty:100,price:100,cat:'S',account:'4010',invoicedQty:0}],net:10000,vat:1500,total:11500},{id:'SO-B',no:'SO-B',date:'2026-11-01',customerId:'c1',kind:'service',status:'confirmed',lines:[{id:'SO-B-L1',desc:'Crane',unitId:'u1',unit:'HR',qty:100,price:100,cat:'S',account:'4010',invoicedQty:0}],net:10000,vat:1500,total:11500}];
 seed.contracts=[];
 seed.supplierTimesheets=[{id:'ts1',no:'STS-1',type:'eq',month:'2026-12',supplierId:'s1',status:'draft',startDate:'2026-12-01',endDate:'2026-12-02',rows:[{name:'Crane',days:[5,5],overtime:[null,null]}]}];
 if(process.env.PHASE==='1'){{const r=await api('data','PUT',{baseRev:0,data:seed},admin);console.log('seed',r.status);}
 for(const [u,role,perm] of [['editor','editor'],['buyer','custom',{purchase:'write'}]])console.log('user',u,(await api('users','POST',{username:u,name:u,password,role,permissions:perm},admin)).status);
 server.close();fs.writeFileSync(path.join(process.env.KEEP_DIR,'legacy.json'),JSON.stringify(legacy));return;}
 {const g=(await api('data','GET',undefined,admin)).body.data;console.log('legacy orders',g.salesOrders.length,'contracts',(g.contracts||[]).length);}
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 for(const u of ['admin','editor','buyer']){
  const ctx=await b.newContext({viewport:{width:1440,height:1000}});const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());
  p.on('response',async r=>{if(r.url().includes('/api/data')&&r.request().method()!=='GET'&&r.status()!==200){try{console.log('  server',r.status(),(await r.text()).slice(0,400));}catch{}}});
  await p.goto(url);await p.locator('input[name=username]').fill(u);await p.locator('input[name=password]').fill(password);await p.locator('#submit').click();await p.waitForSelector('#clUser');
  await p.waitForFunction(()=>window.ERPCloud?.state?.user&&typeof VIEWS!=='undefined'&&S.suppliers?.length);
  const flush=()=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);setTimeout(()=>{clearInterval(t);r();},10000);});return JSON.stringify({conflict:ERPCloud.state.conflict?.error||ERPCloud.state.conflict||null,locked:ERPCloud.state.locked||null,offline:ERPCloud.state.offline||null});});
  const r1=await p.evaluate(u=>{try{const s=S.suppliers[0];s.phone='0500'+u.length;const out=save();return 'save='+out;}catch(e){return 'ERR '+e.message;}},u);
  const c1=await flush();console.log(u,'supplier',r1,c1);assert.equal(JSON.parse(c1).conflict,null,u+': supplier save refused');
  const r2=await p.evaluate(u=>{try{const t=S.supplierTimesheets[0];t.rows[0].days=[6,6];const out=save();return 'save='+out;}catch(e){return 'ERR '+e.message;}},u);
  const c2=await flush();console.log(u,'timesheet',r2,c2);assert.equal(JSON.parse(c2).conflict,null,u+': timesheet save refused');
  const g=(await api('data','GET',undefined,admin)).body.data;assert.deepEqual(g.supplierTimesheets[0].rows[0].days,[6,6]);assert.ok(g.suppliers[0].phone);console.log('  stored phone',g.suppliers[0].phone,'days',JSON.stringify(g.supplierTimesheets[0].rows[0].days),'errors',errs.join('|').slice(0,200));
  await ctx.close();
 }
 await b.close();server.close();
 console.log('PASS old double-booked machine data: admin, editor and buyer all save suppliers and timesheets');
})().catch(e=>{console.error(e);process.exit(1);});
