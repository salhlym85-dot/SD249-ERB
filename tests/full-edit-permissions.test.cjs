'use strict';
/* Owner's rule (27 Dec 2026): a user with full edit works freely on every work screen; only sensitive settings stay
   with the administrator. An editor signs a supplier timesheet with the company stamp and gets the signed copy; a
   buyer without purchase approval cannot sign; an HR approver approves an expense claim; the stamp settings and the
   expense account mapping stay with the administrator. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'full-edit-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');
const PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a7sAAAAASUVORK5CYII=';
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port,password='Local-Synthetic-Permission-1234';
 async function api(p,method='GET',body,cookie){const r=await fetch(url+'/api/'+p,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 const admin=(await api('setup','POST',{username:'admin',name:'Admin',password})).cookie;
 const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
 seed.suppliers=[{id:'s1',name:'Gulf Hire',terms:15}];
 seed.companyApprovalArtwork={signature:'data:image/png;base64,'+PNG,stamp:null};
 seed.supplierTimesheets=[{id:'t1',no:'STS-1',type:'eq',month:'2026-12',supplierId:'s1',status:'approved',startDate:'2026-12-01',endDate:'2026-12-02',rows:[{name:'Crane',days:[5,5],overtime:[null,null]}]},
  {id:'t2',no:'STS-2',type:'eq',month:'2026-12',supplierId:'s1',status:'approved',startDate:'2026-12-01',endDate:'2026-12-02',rows:[{name:'Loader',days:[4,4],overtime:[null,null]}]}];
 seed.employees=[{id:'e1',empNo:'E-1',name:'Ahmed',status:'active',hireDate:'2026-01-01',basic:5000}];
 seed.employeeExpenses=[{id:'X1',date:'2026-12-20',empId:'e1',description:'Fuel for site visit',category:'FUL',amount:250,vat:0,status:'submitted',receipt:{name:'receipt.png',mime:'image/png',data:PNG}}];
 assert.equal((await api('data','PUT',{baseRev:0,data:seed},admin)).status,200);
 for(const [username,role,permissions,actionPermissions] of [['editor','editor'],['buyer','custom',{purchase:'write'},{}],['hrboss','custom',{hr:'write'},{hr:{approve:true}}]])
  assert.equal((await api('users','POST',{username,name:username,password,role,permissions,actionPermissions},admin)).status,200);
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 async function login(username){const ctx=await b.newContext({viewport:{width:1440,height:1000}});const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
  await p.goto(url);await p.locator('input[name=username]').fill(username);await p.locator('input[name=password]').fill(password);await p.locator('#submit').click();await p.waitForSelector('#clUser');
  await p.waitForFunction(()=>window.ERPCloud?.state?.user&&typeof VIEWS!=='undefined'&&(Array.isArray(S.supplierTimesheets)||Array.isArray(S.employeeExpenses)));return p;}
 const settle=p=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},50);});return ERPCloud.state.conflict?.error||null;});
 const stored=async()=>(await api('data','GET',undefined,admin)).body.data;
 try{
  /* ---- the editor signs and gets the signed copy ---- */
  const e=await login('editor');
  await e.evaluate(()=>{go('sts','timesheet');avOpen('sts','t1');});await e.locator('#app .od-title h1').waitFor();
  await e.locator('.od-btns button',{hasText:/^Sign$/}).click();await e.locator('.od-steps .cur',{hasText:'Signed'}).waitFor();
  assert.equal(await settle(e),null,'the server accepts the editor signature');
  assert.match((await stored()).supplierTimesheets.find(t=>t.id==='t1').signed?.digest||'',/^[a-f0-9]{64}$/,'signed by the editor');
  const assets=await e.evaluate(async()=>{const a=await loadPurchaseApproval('sts',S.supplierTimesheets.find(t=>t.id==='t1'));return !!a?.signature;});
  assert.equal(assets,true,'the editor gets the stamp for the signed copy');
  // The stamp settings stay with the administrator.
  assert.equal(await e.evaluate(()=>tsxApprovalSettingsLink()),'');
  // Cancel the signature with a reason.
  await e.evaluate(()=>{window.prompt=()=>'Wrong month';});
  console.log('PASS an editor signs a supplier timesheet and gets the signed copy; stamp settings stay with the admin');

  /* ---- a buyer without purchase approval cannot sign ---- */
  const u=await login('buyer');
  await u.evaluate(()=>{go('sts','timesheet');avOpen('sts','t2');});await u.locator('#app .od-title h1').waitFor();
  const before=(await stored()).supplierTimesheets.find(t=>t.id==='t2').signed;
  await u.evaluate(()=>tsSign('t2'));await u.waitForTimeout(300);
  assert.match(await u.evaluate(()=>document.getElementById('toast')?.textContent||''),/approval permission is required to sign/i);
  assert.equal((await stored()).supplierTimesheets.find(t=>t.id==='t2').signed,before);
  console.log('PASS a buyer without purchase approval cannot sign');

  /* ---- an HR approver approves an expense claim; the account mapping stays with the admin ---- */
  const h=await login('hrboss');
  await h.evaluate(()=>approveHr43Expense('X1'));assert.equal(await settle(h),null,'the server accepts the HR approval');
  assert.equal((await stored()).employeeExpenses.find(x=>x.id==='X1').status,'approved');
  assert.equal(await h.evaluate(()=>expenseSettingsAdmin()),false);
  console.log('PASS an HR approver approves an expense claim; the expense account mapping stays with the admin');
  assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
