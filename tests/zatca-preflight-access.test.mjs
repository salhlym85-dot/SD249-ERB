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
 for(const [username,permissions] of [['salesreader',{sales:'read'}],['hrreader',{hr:'read'}]])assert.equal((await api('users','POST',{username,password,name:username,role:'custom',permissions},admin)).status,200);
 const sales=(await api('login','POST',{username:'salesreader',password})).cookie,hr=(await api('login','POST',{username:'hrreader',password})).cookie;
 const route='zatca/preflight/direct/pfdraft';
 assert.equal((await api(route)).status,401);assert.equal((await api(route,'GET',undefined,hr)).status,403);
 const first=await api(route,'GET',undefined,sales);assert.equal(first.status,200,JSON.stringify(first.body));assert.equal(first.body.status,'LOCAL_PREFLIGHT_PASS_NOT_CLEARANCE');assert.equal(first.body.calculation.total,'1150.00');assert.equal(first.body.revision,saved.body.rev);assert.equal(first.body.transmissionEnabled,false);assert.equal(first.body.structuralValidation,expectedSchema);assert.equal(first.body.canonicalization,expectedSchema);
 assert.equal((await api('zatca/preflight/direct/posted-old','GET',undefined,sales)).status,404);
 assert.notEqual((await api(route,'POST',{fake:true},sales)).status,200);
 let current=await api('data','GET',undefined,admin);assert.equal(current.body.rev,saved.body.rev);assert.equal(current.body.data.journal.length,0);assert.equal(current.body.data.invoices.length,0);
 const next=await api('data','PATCH',{baseRev:current.body.rev,changes:{customers:[{...fixture.customers[0],zatcaProfile:{...p,building:'',vatRegistered:'yes'}}]},remove:[]},admin);assert.equal(next.status,200,JSON.stringify(next.body));
 const invalid=await api(route,'GET',undefined,sales);assert.equal(invalid.body.status,'LOCAL_VALIDATION_FAILED');assert.ok(invalid.body.errors.some(e=>e.field==='buyer.building'));assert.equal(invalid.body.revision,next.body.rev);
 current=await api('data','GET',undefined,admin);assert.equal(current.body.rev,next.body.rev);
 const disabled=await api('data','PATCH',{baseRev:current.body.rev,changes:{settings:{...current.body.data.settings,disabledWorkspaces:['sales']}},remove:[]},admin);assert.equal(disabled.status,200,JSON.stringify(disabled.body));
 assert.equal((await api(route,'GET',undefined,sales)).status,403);
 console.log('PASS '+label+': actual saved draft, salary-only denial, anonymous denial, live revision revalidation, workspace disabled, no fiscal or accounting mutations');
};
let h;
try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/api/';
 await tests((route,method,body,cookie)=>fetch(base+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}),'Node API',existsSync(resolve(process.env.ZATCA_UBL_XSD_DIR||'generated/zatca-runtime/schemas','xsd/maindoc/UBL-Invoice-2.1.xsd'))?'PASS':'NOT_VERIFIED');
 h=harness(join(dir,'free.sqlite'),resolve('public'),token);
 await tests((route,method,body,cookie)=>h.fetch(new Request('https://erp.example.test/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})})),'Worker SQLite adapter','NOT_VERIFIED');
}finally{await new Promise(r=>server.close(r));h?.close?.();rmSync(dir,{recursive:true,force:true});}
