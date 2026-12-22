/* Activity log, document events and the signed-timesheet lock on the free Cloudflare engine (SQLite harness).
   Synthetic data only. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { harness } from './free-sqlite-adapter.mjs';
const ROOT=path.resolve(import.meta.dirname,'..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-activity-free-'));
const token='test-private-setup-token-64-characters-not-for-deployment-0000000000',password='Test-protected-password-2026';
const h=harness(path.join(tmp,'free.sqlite'),path.join(ROOT,'public'),token);
async function api(route,method='GET',body,cookie){
 const r=await h.fetch(new Request('https://erp.example.test/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1','cf-connecting-ip':'192.0.2.12',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}));
 return {status:r.status,body:await r.json().catch(()=>null),cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
const seed=JSON.parse(fs.readFileSync(path.join(ROOT,'seed/empty-company.json'),'utf8'));
seed.suppliers=[{id:'S1',name:'Fixture supplier'}];
const days=Array.from({length:30},()=>8),ot=Array.from({length:30},(_,i)=>i===23?6:null);
seed.supplierTimesheets=[{id:'T1',no:'STSM-EQ-2026-11-0001',type:'eq',supplierId:'S1',month:'2026-11',startDate:'2026-11-01',endDate:'2026-11-30',status:'approved',holidayDates:[],overtimeEnabled:true,rows:[{name:'Excavator',sub:'ABC 1247',driverName:'Driver',iqama:'2100000001',releaseDate:'',days,overtime:ot,dayStates:Array(30).fill('work')}]}];
try{
 let r=await api('setup','POST',{username:'admin',name:'Admin',password,setupToken:token});assert.equal(r.status,200);const admin=r.cookie;
 r=await api('data','PUT',{baseRev:0,data:seed},admin);assert.equal(r.status,200,JSON.stringify(r.body));
 let cur=(await api('data','GET',undefined,admin)).body;
 const edit=JSON.parse(JSON.stringify(cur.data.supplierTimesheets));edit[0].rows[0].overtime[23]=8;
 r=await api('data','PATCH',{baseRev:cur.rev,op:'op-test-1',changes:{supplierTimesheets:edit},remove:[]},admin);assert.equal(r.status,200,JSON.stringify(r.body));
 const ev=r.body.events.find(e=>e.section==='supplierTimesheets');
 assert.deepEqual([ev.docId,ev.by,ev.op,ev.rev,ev.facts.totalFrom,ev.facts.totalTo],['T1','admin','op-test-1',cur.rev+1,246,248]);
 assert.ok(ev.changes.some(c=>c.f==='overtime'&&c.day==='2026-11-24'&&c.from===6&&c.to===8&&c.row==='ABC 1247'));
 console.log('PASS worker: the save returns the server event with day change, totals, revision and operation');
 // Document events: one attempt id is stored once; the document view merges both kinds of event.
 const body={section:'supplierTimesheets',docId:'T1',act:'print_requested',attempt:'attempt-free-0001',meta:{copy:'normal',attachment:'STSM.pdf'}};
 const [a,b]=await Promise.all([api('activity','POST',body,admin),api('activity','POST',body,admin)]);
 assert.equal(a.status,200);assert.equal(b.body.event.id,'attempt-free-0001');
 r=await api('activity','POST',{...body,attempt:'attempt-free-0002'},admin);assert.equal(r.status,200);
 r=await api('activity','POST',{...body,docId:'missing',attempt:'attempt-free-0003'},admin);assert.equal(r.status,404);
 r=await api('activity?section=supplierTimesheets&docId=T1','GET',undefined,admin);
 assert.equal(r.body.events.filter(e=>e.act==='print_requested').length,2,'two deliberate attempts, the repeat stored once');
 assert.ok(r.body.events.some(e=>e.id===ev.id),'data event in the document view');
 console.log('PASS worker: print and mail events with duplicate guard, merged document view');
 // Signed timesheet: locked on the server.
 cur=(await api('data','GET',undefined,admin)).body;
 const signed=JSON.parse(JSON.stringify(cur.data.supplierTimesheets));signed[0].signed={digest:'a'.repeat(64),version:String(cur.rev),copy:'signed'};
 r=await api('data','PATCH',{baseRev:cur.rev,changes:{supplierTimesheets:signed},remove:[]},admin);assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.events.find(e=>e.section==='supplierTimesheets').facts.act,'signed');
 cur=(await api('data','GET',undefined,admin)).body;
 const tamper=JSON.parse(JSON.stringify(cur.data.supplierTimesheets));tamper[0].rows[0].days[0]=1;
 r=await api('data','PATCH',{baseRev:cur.rev,changes:{supplierTimesheets:tamper},remove:[]},admin);assert.equal(r.status,422);assert.match(r.body.error,/locked/);
 const cancel=JSON.parse(JSON.stringify(cur.data.supplierTimesheets));delete cancel[0].signed;
 r=await api('data','PATCH',{baseRev:cur.rev,changes:{supplierTimesheets:cancel},remove:[]},admin);assert.equal(r.status,422,'reason required');
 cancel[0].signatureCancel={reason:'Re-check overtime'};
 r=await api('data','PATCH',{baseRev:cur.rev,changes:{supplierTimesheets:cancel},remove:[]},admin);assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.events.find(e=>e.section==='supplierTimesheets').facts.reason,'Re-check overtime');
 console.log('PASS worker: signed timesheet locked; cancellation needs a reason');
 console.log('SUCCESS: activity log on the free engine');
}finally{h.close?.();}
