import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {harness} from './free-sqlite-adapter.mjs';
const dir=mkdtempSync(join(tmpdir(),'sumou-fiscal-preflight-')),password='Local-only-test-password-1234',token='local-only-setup-token-012345678901234567890';
process.env.DATA_DIR=join(dir,'node');process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {default:nodeModule}=await import('../server/server.js');const server=nodeModule.server||nodeModule;
const fixture=JSON.parse(readFileSync(new URL('../seed/empty-company.json',import.meta.url),'utf8'));
const p={street:'شارع افتراضي',building:'1234',district:'Test district',postal:'34425',country:'SA',idScheme:'CRN',idNumber:'1234567890'};
fixture.company={...fixture.company,nameAr:'شركة اختبار',vatNo:'300000000000003',city:'الخبر',zatcaProfile:p};
fixture.customers=[{id:'C1',name:'Synthetic buyer',vatNo:'300000000000013',city:'الخبر',zatcaProfile:{...p,vatRegistered:'yes'}}];
fixture.directInvoiceDrafts=[{id:'pfdraft',no:'IDR-TEST',date:'2026-12-28',customerId:'C1',lines:[{desc:'Synthetic materials',qty:10,price:100,unit:'PCS',cat:'S',account:'4100'}],status:'draft',zatcaDraft:{transaction:'standard',supplyDate:'2026-12-28'}}];
const tests=async(raw,label,expectedSchema)=>{
 const api=async(route,method='GET',body,cookie)=>{const response=await raw(route,method,body,cookie);return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]}};
 const setup=await api('setup','POST',{username:'admin',name:'Local admin',password,setupToken:token});assert.equal(setup.status,200,JSON.stringify(setup.body));const admin=setup.cookie;
 const saved=await api('data','PUT',{baseRev:0,data:fixture},admin);assert.equal(saved.status,200,JSON.stringify(saved.body));
 const fakeReceipt={mode:'LOCAL_TEST_ONLY',documentId:'forged',erpRevision:2,invoiceId:'fake',journalId:'fake'};
 const unauthorizedMarker=await api('data','PATCH',{baseRev:saved.body.rev,changes:{fiscalPostingReceipts:[fakeReceipt]},remove:[]},admin);assert.notEqual(unauthorizedMarker.status,200);
 const unauthorizedImport=await api('data','PUT',{baseRev:saved.body.rev,data:{...fixture,fiscalPostingReceipts:[fakeReceipt]}},admin);assert.notEqual(unauthorizedImport.status,200);
 const fakeReturn={id:'FRET-FORGED',mode:'LOCAL_TEST_ONLY'};
 assert.notEqual((await api('data','PATCH',{baseRev:saved.body.rev,changes:{fiscalPhysicalReturns:[fakeReturn]},remove:[]},admin)).status,200);
 assert.notEqual((await api('data','PUT',{baseRev:saved.body.rev,data:{...fixture,fiscalPhysicalReturns:[fakeReturn]}},admin)).status,200);
 const unchanged=await api('data','GET',undefined,admin);assert.equal(unchanged.body.rev,saved.body.rev);assert.ok(!unchanged.body.data.fiscalPostingReceipts?.length);

 for(const [username,permissions] of [['salesreader',{sales:'read'}],['hrreader',{hr:'read'}]])assert.equal((await api('users','POST',{username,password,name:username,role:'custom',permissions},admin)).status,200);
 const sales=(await api('login','POST',{username:'salesreader',password})).cookie,hr=(await api('login','POST',{username:'hrreader',password})).cookie;
 const onboarding='zatca/onboarding/validate',egs={environment:'simulation',commonName:'Synthetic EGS',manufacturer:'Synthetic developer',model:'test',serial:'TEST-001',organizationalUnit:'Khobar branch',location:'Synthetic branch',industry:'Rental'};
 assert.equal((await api(onboarding,'POST',egs)).status,401);assert.equal((await api(onboarding,'POST',egs,sales)).status,403);
 const on=await api(onboarding,'POST',egs,admin);assert.equal(on.status,200,JSON.stringify(on.body));assert.equal(on.body.status,'LOCAL_PROFILE_VALID_NOT_ONBOARDED',JSON.stringify(on.body));assert.equal(on.body.officialOnboardingVerified,false);
 const onBad=await api(onboarding,'POST',{...egs,serial:'bad|separator'},admin);assert.equal(onBad.body.status,'LOCAL_PROFILE_VALIDATION_FAILED');assert.ok(onBad.body.errors.some(e=>e.field==='serial'));
 assert.equal((await api('zatca/status')).status,401);assert.equal((await api('zatca/status','GET',undefined,sales)).status,403);
 const status=await api('zatca/status','GET',undefined,admin);assert.ok(status.body.environments.every(e=>e.units.length===0&&e.documentCount===0));
 assert.equal(status.body.officialConnectionVerified,false);assert.equal(status.body.customerDeliveryEnabled,false);
 assert.equal(status.body.readiness.apiSpecification,'NOT_VERIFIED');assert.ok(status.body.environments.every(e=>[e.pendingCount,e.rejectedCount,e.reconciliationCount,e.missingStateCount,e.certificateCount].every(n=>n===0)&&e.officialCsidVerified===false));

 const saveProfile='zatca/onboarding/profile',profile={...egs,baseRev:saved.body.rev};
 assert.equal((await api(saveProfile,'POST',profile)).status,401);assert.equal((await api(saveProfile,'POST',profile,sales)).status,403);
 assert.equal((await api(saveProfile,'POST',{...profile,baseRev:0},admin)).status,409);
 assert.equal((await api(saveProfile,'POST',{...profile,otp:'SYNTHETIC-MUST-NOT-ACCEPT'},admin)).status,400);
 assert.equal((await api(saveProfile,'POST',{...profile,environment:'production'},admin)).status,409);
 const invalidProfile=await api(saveProfile,'POST',{...profile,serial:'bad|separator'},admin);assert.equal(invalidProfile.body.status,'LOCAL_PROFILE_VALIDATION_FAILED');
 const profileSaved=await api(saveProfile,'POST',profile,admin);assert.equal(profileSaved.status,200,JSON.stringify(profileSaved.body));assert.equal(profileSaved.body.status,'LOCAL_PROFILE_SAVED_NOT_ONBOARDED');assert.equal(profileSaved.body.officialOnboardingVerified,false);assert.equal(profileSaved.body.alreadySaved,false);
 const repeat=await api(saveProfile,'POST',profile,admin);assert.equal(repeat.body.alreadySaved,true);
 assert.equal((await api(saveProfile,'POST',{...profile,industry:'Changed industry'},admin)).status,409);
 assert.equal((await api(saveProfile,'POST',{...profile,commonName:'Another local unit'},admin)).status,409);
 const sandbox=await api(saveProfile,'POST',{...profile,environment:'sandbox'},admin);assert.equal(sandbox.status,200);assert.equal(sandbox.body.status,'LOCAL_PROFILE_SAVED_NOT_ONBOARDED');
 const scoped=await api('zatca/status','GET',undefined,admin);assert.equal(scoped.body.environments.find(x=>x.environment==='simulation').units.length,1);assert.equal(scoped.body.environments.find(x=>x.environment==='sandbox').units.length,1);assert.equal(scoped.body.environments.find(x=>x.environment==='production').units.length,0);
 assert.ok(scoped.body.environments.every(e=>e.documentCount===0));assert.equal(scoped.body.environments.find(x=>x.environment==='simulation').units[0].profileRevision,saved.body.rev);
 assert.equal((await api('data','GET',undefined,admin)).body.rev,saved.body.rev);

 const history='zatca/history?environment=simulation';
 assert.equal((await api(history)).status,401);assert.equal((await api(history,'GET',undefined,sales)).status,403);
 const h=await api(history,'GET',undefined,admin);assert.equal(h.status,200);assert.equal(h.body.count,0);assert.equal(h.body.customerDeliveryEnabled,false);
 assert.equal((await api('zatca/history?environment=unknown','GET',undefined,admin)).status,422);
 assert.equal((await api(history+'&page=0','GET',undefined,admin)).status,400);
 const emptyPage=await api(history+'&status=SUBMITTING&auditPage=2&certificatePage=2','GET',undefined,admin);
 assert.equal(emptyPage.status,200);assert.equal(emptyPage.body.auditPage,2);assert.equal(emptyPage.body.certificatePage,2);assert.equal(emptyPage.body.auditCount,2);assert.equal(emptyPage.body.certificateCount,0);
 assert.equal((await api(history+'&auditPage=0','GET',undefined,admin)).status,400);
 assert.equal((await api(history+'&certificatePage=abc','GET',undefined,admin)).status,400);

 const artifact='zatca/documents/simulation/unknown/CLEARED_XML';assert.equal((await api(artifact,'GET',undefined,sales)).status,403);assert.equal((await api(artifact,'GET',undefined,admin)).status,404);

 const route='zatca/preflight/direct/pfdraft';
 assert.equal((await api(route)).status,401);assert.equal((await api(route,'GET',undefined,hr)).status,403);
 const first=await api(route,'GET',undefined,sales);assert.equal(first.status,200,JSON.stringify(first.body));assert.equal(first.body.status,'LOCAL_PREFLIGHT_PASS_NOT_CLEARANCE');assert.equal(first.body.calculation.total,'1150.00');assert.equal(first.body.revision,saved.body.rev);assert.equal(first.body.transmissionEnabled,false);assert.equal(first.body.accountingValidation.status,'LOCAL_JOURNAL_CANDIDATE_MATCH',JSON.stringify(first.body));assert.equal(first.body.accountingValidation.postingEnabled,false);assert.ok(!('journalLines'in first.body.accountingValidation));assert.equal(first.body.fulfillmentValidation.status,'DIRECT_NOT_APPLICABLE');assert.ok(!('existingDeliveryCost'in first.body.fulfillmentValidation));assert.equal(first.body.structuralValidation,expectedSchema);assert.equal(first.body.canonicalization,expectedSchema);
 assert.equal((await api('zatca/preflight/direct/posted-old','GET',undefined,sales)).status,404);
 assert.notEqual((await api(route,'POST',{fake:true},sales)).status,200);
 let current=await api('data','GET',undefined,admin);assert.equal(current.body.rev,saved.body.rev);assert.equal(current.body.data.journal.length,0);assert.equal(current.body.data.invoices.length,0);
 const next=await api('data','PATCH',{baseRev:current.body.rev,changes:{customers:[{...fixture.customers[0],zatcaProfile:{...p,building:'',vatRegistered:'yes'}}]},remove:[]},admin);assert.equal(next.status,200,JSON.stringify(next.body));
 assert.equal((await api(saveProfile,'POST',profile,admin)).status,409);
 const invalid=await api(route,'GET',undefined,sales);assert.equal(invalid.body.status,'LOCAL_VALIDATION_FAILED');assert.ok(invalid.body.errors.some(e=>e.field==='buyer.building'));assert.equal(invalid.body.revision,next.body.rev);
 current=await api('data','GET',undefined,admin);assert.equal(current.body.rev,next.body.rev);
 const disabled=await api('data','PATCH',{baseRev:current.body.rev,changes:{settings:{...current.body.data.settings,disabledWorkspaces:['sales']}},remove:[]},admin);assert.equal(disabled.status,200,JSON.stringify(disabled.body));
 assert.equal((await api(route,'GET',undefined,sales)).status,403);
 console.log('PASS '+label+': actual saved draft, salary-only denial, anonymous denial, live revision revalidation, workspace disabled, isolated profile save/read only; no fiscal documents or accounting mutations');
};
let h;
try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/api/';
 await tests((route,method,body,cookie)=>fetch(base+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}),'Node API',existsSync(resolve(process.env.ZATCA_UBL_XSD_DIR||'generated/zatca-runtime/schemas','xsd/maindoc/UBL-Invoice-2.1.xsd'))?'PASS':'NOT_VERIFIED');
 h=harness(join(dir,'free.sqlite'),resolve('public'),token);
 await tests((route,method,body,cookie)=>h.fetch(new Request('https://erp.example.test/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})})),'Worker SQLite adapter','NOT_VERIFIED');
}finally{await new Promise(r=>server.close(r));h?.close?.();rmSync(dir,{recursive:true,force:true});}
