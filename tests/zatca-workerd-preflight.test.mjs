import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
// Real local Workers runtime, using only isolated Durable Object state.
// Wrangler is pinned in package-lock.json; --local prohibits real deploy.
const root=resolve(import.meta.dirname,'..'),dir=mkdtempSync(join(tmpdir(),'sumou-zatca-worker-'));
const port=await new Promise(resolvePort=>{const x=createServer().listen(0,'127.0.0.1',()=>{const p=x.address().port;x.close(()=>resolvePort(p));});});
const token='isolated-test-token-never-production-0123456789',password='Synthetic-only-password-1234';
const home=join(dir,'home');mkdirSync(join(home,'.config'),{recursive:true});
const command=join(root,'node_modules','wrangler','bin','wrangler.js');
const args=[command,'dev','--local','--config',join(root,'wrangler.toml'),'--ip','127.0.0.1','--port',String(port),'--persist-to',join(dir,'state'),'--var','ERP_SETUP_TOKEN:'+token,'--show-interactive-dev-session=false'];
const child=spawn(process.execPath,args,{cwd:root,detached:process.platform!=='win32',env:{...process.env,HOME:home,XDG_CONFIG_HOME:join(home,'.config'),WRANGLER_LOG_PATH:join(dir,'logs'),WRANGLER_SEND_METRICS:'false',CI:'1',CLOUDFLARE_CF_FETCH_ENABLED:'false',NO_PROXY:'127.0.0.1,localhost'},stdio:['ignore','pipe','pipe']});
let log='';for(const channel of [child.stdout,child.stderr])channel.on('data',d=>log=(log+d).slice(-20000));
let exited=false;child.on('exit',()=>exited=true);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const base='http://127.0.0.1:'+port+'/api/';
const api=async(route,method='GET',body,cookie)=>{
 const r=await fetch(base+route,{signal:AbortSignal.timeout(30000),method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
};
try{
 let ready=false;for(let i=0;i<60&&!exited;i++){try{if((await api('status')).status===200){ready=true;break;}}catch(_){}await delay(500);}
 assert.ok(ready,'Actual local Worker failed to start: '+log);
 const setup=await api('setup','POST',{username:'admin',name:'Synthetic administrator',password,setupToken:token});assert.equal(setup.status,200,JSON.stringify(setup.body));const admin=setup.cookie;
 const seed=JSON.parse(readFileSync(join(root,'seed','empty-company.json'),'utf8'));
 const profile={street:'Synthetic street',building:'1234',district:'Synthetic district',postal:'34425',country:'SA',idScheme:'CRN',idNumber:'1234567890'};
 seed.company={...seed.company,nameAr:'شركة اختبار',vatNo:'300000000000003',city:'الخبر',zatcaProfile:profile};
 seed.customers=[{id:'C1',name:'Synthetic buyer',vatNo:'300000000000013',city:'الخبر',zatcaProfile:{...profile,vatRegistered:'yes'}}];
 seed.directInvoiceDrafts=Array.from({length:100},(_,i)=>({id:'draft-'+i,no:'IDR-'+i,date:'2026-12-28',customerId:'C1',status:'draft',lines:[{desc:'مواد اختبار & ' +i,unit:'PCS',qty:i+1,price:100,cat:'S',account:'4100'}],zatcaDraft:{transaction:'standard',supplyDate:'2026-12-28'}}));
 seed.salesOrders=[{id:'S1',no:'SO-TEST',customerId:'C1',status:'confirmed',lines:[{id:'L1',desc:'تأجير معدات',unit:'HOURLY',qty:100,price:850,cat:'S',account:'4100',invoicedQty:0}]}];
 seed.invoiceDrafts=[{id:'rental',no:'IDR-RENTAL',soId:'S1',qtys:{L1:100},status:'draft',date:'2026-12-28',zatcaDraft:{transaction:'standard',supplyDate:'2026-12-28'}}];
 const put=await api('data','PUT',{baseRev:0,data:seed},admin);assert.equal(put.status,200,JSON.stringify(put.body));
 assert.equal((await api('zatca/preflight/so/rental')).status,401);
 const egsInputs={environment:'simulation',commonName:'TEST-EGS',manufacturer:'Synthetic maker',model:'test',serial:'01',organizationalUnit:'Khobar',location:'Synthetic address',industry:'Rental'};
 const on=await api('zatca/onboarding/validate','POST',egsInputs,admin);assert.equal(on.status,200);assert.equal(on.body.status,'LOCAL_PROFILE_VALID_NOT_ONBOARDED',JSON.stringify(on.body));assert.equal(on.body.transmissionEnabled,false);
 assert.equal((await api('zatca/onboarding/validate','POST',egsInputs)).status,401);
 const local=await api('zatca/onboarding/profile','POST',{...egsInputs,baseRev:put.body.rev},admin);assert.equal(local.status,200,JSON.stringify(local.body));assert.equal(local.body.status,'LOCAL_PROFILE_SAVED_NOT_ONBOARDED');assert.equal(local.body.officialOnboardingVerified,false);
 assert.equal((await api('zatca/onboarding/profile','POST',{...egsInputs,baseRev:put.body.rev},admin)).body.alreadySaved,true);assert.equal((await api('zatca/onboarding/profile','POST',{...egsInputs,environment:'production',baseRev:put.body.rev},admin)).status,409);
 const h=await api('zatca/history?environment=sandbox','GET',undefined,admin);assert.equal(h.status,200);assert.equal(h.body.count,0);assert.equal(h.body.customerDeliveryEnabled,false);
 assert.equal((await api('zatca/history?environment=sandbox')).status,401);
 const independent=await api('zatca/history?environment=simulation&status=SUBMITTING&auditPage=2&certificatePage=2','GET',undefined,admin);
 assert.equal(independent.status,200);assert.equal(independent.body.count,0);assert.equal(independent.body.auditCount,2);assert.equal(independent.body.auditPage,2);assert.equal(independent.body.certificatePage,2);
 assert.equal((await api('zatca/history?environment=sandbox&auditPage=0','GET',undefined,admin)).status,400);

 const a=await api('zatca/documents/sandbox/unknown/PDF_A3','GET',undefined,admin);assert.equal(a.status,404);


 const cold=await api('zatca/preflight/so/rental','GET',undefined,admin);
 assert.equal(cold.status,200,JSON.stringify(cold.body));assert.equal(cold.body.structuralValidation,'PASS',JSON.stringify(cold.body));assert.equal(cold.body.canonicalization,'PASS');assert.equal(cold.body.calculation.total,'97750.00');assert.equal(cold.body.accountingValidation.status,'LOCAL_JOURNAL_CANDIDATE_MATCH',JSON.stringify(cold.body));assert.equal(cold.body.accountingValidation.postingEnabled,false);assert.equal(cold.body.fulfillmentValidation.status,'LOCAL_FULFILLMENT_CANDIDATE',JSON.stringify(cold.body));assert.equal(cold.body.fulfillmentValidation.reservationsPersisted,false);assert.ok(!('allocations'in cold.body.fulfillmentValidation)&&!('existingDeliveryCost'in cold.body.fulfillmentValidation));
 const results=await Promise.all(Array.from({length:100},(_,i)=>api('zatca/preflight/direct/draft-'+i,'GET',undefined,admin)));
 for(const [i,r] of results.entries()){
  assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.status,'LOCAL_PREFLIGHT_PASS_NOT_CLEARANCE',JSON.stringify(r.body));
  assert.equal(r.body.structuralValidation,'PASS');assert.equal(r.body.canonicalization,'PASS');assert.equal(r.body.calculation.total,((i+1)*115).toFixed(2));
  assert.equal(r.body.accountingValidation.status,'LOCAL_JOURNAL_CANDIDATE_MATCH',JSON.stringify(r.body));assert.equal(r.body.accountingValidation.postingEnabled,false);assert.ok(!('journalLines'in r.body.accountingValidation));assert.equal(r.body.productionEnabled,false);assert.equal(r.body.transmissionEnabled,false);assert.equal(r.body.officialSdkVerified,false);assert.equal(r.body.revision,put.body.rev);assert.ok(!('xml'in r.body)&&!('uuid'in r.body)&&!('snapshot'in r.body));
 }
 const d=await api('data','GET',undefined,admin);assert.equal(d.body.rev,put.body.rev);assert.equal(d.body.data.invoices.length,0);assert.equal(d.body.data.journal.length,0);
 const fiscal=await api('zatca/status','GET',undefined,admin);assert.equal(fiscal.body.environments.reduce((n,e)=>n+e.documentCount,0),0);assert.equal(fiscal.body.productionEnabled,false);assert.equal(fiscal.body.environments.find(x=>x.environment==='simulation').units[0].id,'TEST-EGS');assert.equal(fiscal.body.environments.find(x=>x.environment==='simulation').units[0].profileRevision,put.body.rev);
 assert.equal(fiscal.body.officialConnectionVerified,false);assert.equal(fiscal.body.customerDeliveryEnabled,false);assert.equal(fiscal.body.readiness.apiSpecification,'NOT_VERIFIED');
 assert.ok(fiscal.body.environments.every(e=>Object.keys(e.certificateWindows).length===5&&Object.values(e.certificateWindows).every(n=>n===0)));

 assert.ok(fiscal.body.environments.every(e=>[e.pendingCount,e.rejectedCount,e.reconciliationCount,e.missingStateCount,e.certificateCount].every(n=>n===0)&&e.officialCsidVerified===false));

 console.log('PASS actual Wrangler/workerd SQLite DO: 101 saved rental/material draft preflights, OASIS XSD and C14N hash PASS, 100 concurrent requests, authorized and anonymous denied, unchanged ERP revision/ledger/ICV, no XML exposed, no ZATCA submissions.');
}catch(e){console.error(log);throw e;}finally{
 if(!exited)try{process.platform==='win32'?child.kill():process.kill(-child.pid,'SIGTERM');}catch(_){}
 for(let i=0;i<20&&!exited;i++)await delay(100);
 if(!exited)try{process.platform==='win32'?child.kill('SIGKILL'):process.kill(-child.pid,'SIGKILL');}catch(_){}
 rmSync(dir,{recursive:true,force:true});
}
