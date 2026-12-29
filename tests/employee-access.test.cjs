'use strict';
// Employee self-service logins: the same checks run against the Node server and the Cloudflare engine.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-erp-emp-'));
process.env.DATA_DIR=path.join(tmp,'node');process.env.NODE_ENV='production';process.env.ERP_SETUP_TOKEN='private-test-token-never-use-in-production-000000000000000000';process.env.SECURE_COOKIES='0';
const A=require('../public/js/access-policy'),{server}=require('../server/server');
const pw='Test-password-12345',token=process.env.ERP_SETUP_TOKEN;
const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'..','seed','empty-company.json'),'utf8'));
seed.employees=[
 {id:'e1',no:'EMP-1',name:'Manager One',status:'active',basic:9000,iban:'SA000MANAGERIBAN',identityType:'nid',identityNo:'1111111111'},
 {id:'e2',no:'EMP-2',name:'Staff Two',status:'active',managerId:'e1',basic:4321,iban:'SA000STAFFIBAN',identityType:'iqama',identityNo:'2222222222',iqamaExpiry:'2027-05-01'},
 {id:'e3',no:'EMP-3',name:'Staff Three',status:'active',basic:7777,identityType:'nid',identityNo:'1333333333'}];
let n=0;const check=(v,label)=>{assert.ok(v,label);console.log('PASS '+(++n)+' '+label);};

async function scenario(name,api){
 const C=(v,l)=>check(v,name+': '+l);
 const setup=await api('setup','POST',{username:'admin',name:'Admin',password:pw,setupToken:token});assert.equal(setup.status,200,JSON.stringify(setup.body));const admin=setup.cookie;
 let r=await api('data','PUT',{baseRev:0,data:seed},admin);assert.equal(r.status,200,JSON.stringify(r.body));
 const add=body=>api('users','POST',{password:pw,...body},admin);
 C((await add({username:'staff2',role:'employee'})).status===400,'Employee login needs an employee record');
 C((await add({username:'staff2',role:'employee',employeeId:'nobody'})).status===400,'Unknown employee refused');
 C((await add({username:'staff2',role:'employee',employeeId:'e2'})).status===200,'Employee login created');
 C((await add({username:'other',role:'employee',employeeId:'e2'})).status===400,'One employee cannot have two logins');
 C((await add({username:'hr01',role:'custom',permissions:{hr:'write'}})).status===200,'HR account created');
 const list=await api('users','GET',undefined,admin);
 C(list.body.employees.length===3&&!JSON.stringify(list.body.employees).includes('4321')&&list.body.users.find(u=>u.username==='staff2').employeeId==='e2','Admin sees employee choices without salaries');
 const me=(await api('login','POST',{username:'staff2',password:pw}));const staff=me.cookie;
 C(me.status===200&&Object.values(me.body.user.permissions).every(v=>v==='none'),'Employee signs in with no module access');
 r=await api('self/profile','GET',undefined,staff);const text=JSON.stringify(r.body);
 C(r.status===200&&r.body.employee.name==='Staff Two'&&r.body.employee.manager==='Manager One','Employee sees own profile and manager name');
 C(!/4321|9000|7777|IBAN|Staff Three|1111111111|1333333333/.test(text),'No salary, bank or other people in the profile');
 for(const [route,method,body] of [['data','GET'],['data','PATCH',{baseRev:1,changes:{},remove:[]}],['data','PUT',{baseRev:1,data:seed}],['rev','GET'],['users','GET'],['users','POST',{}],['history','GET'],['archive','GET'],['security-log','GET'],['integrity','GET'],['activity','GET'],['activity','POST',{}],['requests','GET'],['files','GET'],['files/abc','GET'],['discuss/directory','GET'],['discuss/conversations','GET'],['company-approval','GET'],['purchase-approval','GET'],['years','GET'],['zatca/status','GET'],['zatca/history','GET'],['call-config','GET'],['restore','POST',{}]]){
  const res=await api(route,method,body,staff);C(res.status===403,method+' '+route+' refused to an employee ('+res.status+')');
 }
 const hr=(await api('login','POST',{username:'hr01',password:pw})).cookie;
 C((await api('data','GET',undefined,hr)).body.data.employees.length===3,'HR still sees every employee');
 const rev=(await api('data','GET',undefined,admin)).body.rev;
 const circle=seed.employees.map(e=>e.id==='e1'?{...e,managerId:'e2'}:e);
 r=await api('data','PATCH',{baseRev:rev,changes:{employees:circle},remove:[]},admin);
 C(r.status===403&&/circle/.test(r.body.error),'Circular reporting line refused');
 r=await api('data','PATCH',{baseRev:rev,changes:{employees:seed.employees.map(e=>e.id==='e3'?{...e,managerId:'e3'}:e)},remove:[]},admin);
 C(r.status===403&&/own manager/.test(r.body.error),'Self as manager refused');
 r=await api('data','PATCH',{baseRev:rev,changes:{employees:seed.employees.map(e=>e.id==='e3'?{...e,managerId:'e1'}:e)},remove:[]},hr);
 C(r.status===200,'HR can assign a manager');
 const pdf=Buffer.from('%PDF-1.4 sample').toString('base64');
 const day=(id,empId,date)=>({id,empId,date,checkIn:'07:00',checkOut:'18:00',hours:11,overtimeHours:1,status:'recorded',note:'HR-ONLY-NOTE'});
 const file=(id,empId,docType)=>({id,empId,docType,name:id+'.pdf',mime:'application/pdf',data:pdf,size:15,uploadedOn:'2026-12-01',expiry:'',note:'HR-ONLY-NOTE'});
 r=await api('data','PATCH',{baseRev:r.body.rev,changes:{attendance:[day('a1','e2','2026-12-01'),day('a2','e3','2026-12-02'),day('a3','e2','2026-12-03')],employeeDocs:[file('doc-own','e2','Iqama'),file('doc-hr','e2','Other'),file('doc-colleague','e3','Passport')]},remove:[]},admin);
 assert.equal(r.status,200,JSON.stringify(r.body));
 let own=await api('self/attendance','GET',undefined,staff);
 C(own.status===200&&own.body.rows.map(x=>x.date).join()==='2026-12-03,2026-12-01'&&!JSON.stringify(own.body).includes('HR-ONLY'),'Own attendance only, newest first, without HR notes');
 own=await api('self/documents','GET',undefined,staff);
 C(own.status===200&&own.body.documents.map(x=>x.id).join()==='doc-own'&&!JSON.stringify(own.body).includes('HR-ONLY')&&!JSON.stringify(own.body).includes(pdf),'Own document list hides Other, notes and file content');
 own=await api('self/documents/doc-own','GET',undefined,staff);C(own.status===200&&own.body.data===pdf,'Employee downloads own document');
 for(const id of ['doc-colleague','doc-hr','nothing'])C((await api('self/documents/'+id,'GET',undefined,staff)).status===404,'Refused: '+id);
 C((await api('self/documents/doc-own','DELETE',undefined,staff)).status===403,'Employee cannot delete a document');
 C((await api('self/documents/doc-own')).status===401,'Signed-out request refused');
 r=await api('data','PATCH',{baseRev:r.body.rev,changes:{employees:seed.employees.map(e=>e.id==='e2'?{...e,status:'inactive'}:e)},remove:[]},hr);assert.equal(r.status,200,JSON.stringify(r.body));
 r=await api('self/profile','GET',undefined,staff);C(r.body.active===false&&!r.body.employee,'A leaver sees no record');
 C((await api('self/attendance','GET',undefined,staff)).body.rows.length===0&&(await api('self/documents','GET',undefined,staff)).body.documents.length===0&&(await api('self/documents/doc-own','GET',undefined,staff)).status===404,'A leaver gets no attendance or documents');
 C((await api('users/staff2','PATCH',{disabled:true},admin)).status===200&&(await api('self/profile','GET',undefined,staff)).status===401,'Disabling the login ends access at once');
}

(async()=>{
 const staff={role:'employee'};
 check(!!new (require('node:vm').Script)(fs.readFileSync(path.join(__dirname,'..','public','js','self-service.js'),'utf8')),'The employee screen script loads without a syntax error');
 check(!['dash','hrdash','emp','sal','payroll','discuss','apflow','set'].some(v=>A.viewAllowed(staff,v))&&Object.keys(A.project(seed,staff)).length===0,'Policy gives an employee no screen and no data');

 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port+'/api/';
 await scenario('Node',async(p,method='GET',body,cookie)=>{const r=await fetch(origin+p,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});let b={};try{b=await r.json()}catch{}return {status:r.status,body:b,cookie:(r.headers.get('set-cookie')||'').split(';')[0]};});

 const {harness}=await import('./free-sqlite-adapter.mjs');
 const h=harness(path.join(tmp,'free.sqlite'),path.join(__dirname,'..','public'),token);
 await scenario('Cloudflare',async(p,method='GET',body,cookie)=>{const r=await h.fetch(new Request('https://erp.example.test/api/'+p,{method,headers:{'Content-Type':'application/json','X-ERP':'1','cf-connecting-ip':'192.0.2.10',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}));let b={};try{b=await r.json()}catch{}return {status:r.status,body:b,cookie:(r.headers.get('set-cookie')||'').split(';')[0]};});
 console.log('SUCCESS: '+n+' employee-access checks.');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{server.close();fs.rmSync(tmp,{recursive:true,force:true});setTimeout(()=>process.exit(),200);});
