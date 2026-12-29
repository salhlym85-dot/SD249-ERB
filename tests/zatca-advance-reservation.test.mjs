import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,mkdirSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import State from '../server/state.js';
import Receipt from '../server/zatca-posting-receipt.js';
import {FiscalStore,COMPANY,INITIAL_PIH} from '../server/zatca-store.js';
import Advance from '../server/zatca-advance-reservation.js';
import Recovery from '../server/zatca-recovery-checkpoint.js';
import {exportBackup,restoreBackup,sqliteAdapter} from '../server/zatca-local-recovery-backup.mjs';
import {invoiceHash} from '../server/zatca-hash-node.mjs';
import {localIssuer} from '../server/zatca-local-issue.mjs';
import preflight from '../server/zatca-erp-preflight.js';
import {sqliteStorage,harness} from './free-sqlite-adapter.mjs';
import {ErpStore} from '../worker/engine.mjs';
process.env.NODE_ENV='test';
const folder=mkdtempSync(join(tmpdir(),'sumou-unissued-advance-')),env='sandbox',user={role:'admin',username:'synthetic',name:'Synthetic administrator'},actor=user.username,auth={isolatedTest:true};
const classification={kind:'ORDINARY_PRIVATE_DOMESTIC_ONE_OFF_CONSIDERATION',vatBasis:'invoice',refundableDeposit:false,continuousSupply:false,governmentContract:false,previousTaxInvoice:false,supplyPerformedAtReceipt:false,contractReference:'SYNTHETIC-PRIVATE-CONTRACT'};
const fixture=(amounts=[115,115])=>{
 const data=JSON.parse(readFileSync(new URL('../seed/empty-company.json',import.meta.url),'utf8'));
 const profile={street:'Synthetic street',building:'1234',district:'District',postal:'34425',country:'SA',idScheme:'CRN',idNumber:'1234567890'};
 data.fyStart='2026-01-01';data.settings.vatRate=15;
 data.company={...data.company,nameAr:'شركة اختبار',vatNo:'300000000000003',city:'الخبر',zatcaProfile:profile};
 data.customers=[{id:'C1',name:'Synthetic buyer',vatNo:'300000000000013',city:'الخبر',active:true,zatcaProfile:{...profile,idNumber:'9876543210',vatRegistered:'yes'}}];
 if(!data.coa.some(a=>a.code==='2290'))data.coa.push({code:'2290',name:'Customer advance',type:'liability'});
 data.directInvoiceDrafts=[{id:'D1',no:'D1',date:'2026-12-28',customerId:'C1',lines:[{desc:'One-off synthetic service',qty:1,price:1000,cat:'S',unit:'PCS',account:'4100'}],retPct:0,status:'draft',zatcaDraft:{transaction:'standard',supplyDate:'2026-12-28'}}];
 data.payments=[];for(const [i,amount] of amounts.entries()){
  const id='RCPT-'+(i+1),date='2026-11-29';data.payments.push({id,no:id,kind:'in',date,partnerId:'C1',amount,account:'1100',journal:'BANK',jeId:id,allocations:[],advance:amount});
  data.journal.push({id,date,source:'RCPT',journal:'BANK',memo:'Synthetic unallocated receipt',lines:[{account:'1100',debit:amount,credit:0},{account:'2290',partner:'C1',debit:0,credit:amount}]});
 }
 return data;
};
const registerInput=(i,rev,taxable='100.00',vat='15.00')=>({draftId:'D1',receiptId:'RCPT-'+i,taxable,vat,classification,expectedRevision:rev});
const reservation=(requestId,rev,allocations)=>({requestId,draftId:'D1',expectedRevision:rev,allocations});
const alloc=(source,taxable='50.00',vat='7.50')=>({sourceId:source.sourceId,taxable,vat});
const openDb=file=>{const db=new DatabaseSync(file);db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL');return db;};
function noFiscal(store){assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_documents').n,0);assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_outbox').n,0);assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_posting_receipts').n,0);assert.ok(store.db.rows('SELECT * FROM zatca_document_sequences').every(s=>s.icv===0&&s.last_hash===INITIAL_PIH));}
function unit(store){store.registerUnit({environment:env,egsId:'EGS1',serial:'TEST-1'},actor);store.registerUnit({environment:env,egsId:'EGS2',serial:'TEST-2'},actor);store.registerUnit({environment:'simulation',egsId:'EGS1',serial:'SIM-1'},actor);}
const options={isolatedTest:true,canonicalHash:invoiceHash};
try{
 const dir=join(folder,'node');mkdirSync(dir);State.commit(dir,fixture(),{rev:0},user,'isolated actual advance receipts',{strict:true});const read=()=>State.loadState(dir),baseline=read();
 const filename=join(dir,'zatca-fiscal.sqlite');let db=openDb(filename),store=new FiscalStore(sqliteAdapter(db));unit(store);
 try{
  const register=(i,rev=read().meta.rev,taxable,vat)=>Advance.registerNode(store,env,registerInput(i,rev,taxable,vat),actor,auth,dir,user);
  const reserve=p=>Advance.reserveNode(store,env,p,actor,auth,dir,user);
  assert.throws(()=>Advance.registerNode(store,'production',registerInput(1,1),actor,auth,dir,user),/live posting disabled/);
  assert.throws(()=>Advance.registerNode(store,env,registerInput(1,1),actor,{},dir,user),/Isolated administrator/);
  assert.throws(()=>Advance.registerNode(store,env,registerInput(1,1),actor,auth,dir,{...user,role:'editor'}),/Isolated administrator/);
  assert.throws(()=>register(1,2),/revision changed/);
  const a=register(1),b=register(2);assert.equal(a.status,'UNISSUED_SOURCE_REGISTERED');assert.equal(register(1).sourceId,a.sourceId);assert.equal(register(1).status,'UNISSUED_SOURCE_ALREADY_REGISTERED');
  assert.throws(()=>register(1,1,'101.00','15.15'),/amount differ|different/);
  const other=Advance.registerNode(store,'simulation',registerInput(1,1),actor,auth,dir,user);assert.notEqual(other.sourceId,a.sourceId);
  assert.throws(()=>reserve(reservation('FOREIGN',1,[alloc(other)])),/outside draft/);
  // Test-only direct SQL cannot label an advance source as production or insert a VAT amount inconsistent with the integer source formula.
  const raw=db.prepare('SELECT * FROM zatca_advance_sources WHERE id=?').get(a.sourceId);
  const insert='INSERT INTO zatca_advance_sources VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)';
  assert.throws(()=>db.prepare(insert).run(...Object.values({...raw,id:'ILLICIT-PROD',environment:'production',receipt_id:'P',receipt_journal_id:'P'})),/CHECK/);
  assert.throws(()=>db.prepare(insert).run(...Object.values({...raw,id:'ILLICIT-VAT',receipt_id:'BADVAT',receipt_journal_id:'BADVAT',net_cents:6,vat_cents:0,gross_cents:6})),/CHECK/);
  assert.throws(()=>reserve(reservation('EXCESS',1,[alloc(a,'101.00','15.15')])),/exceeds/);
  assert.throws(()=>reserve(reservation('DUPLICATE',1,[alloc(a),alloc(a)])),/Duplicate/);
  assert.throws(()=>reserve(reservation('BADVAT',1,[alloc(a,'50.00','7.49')])),/BR-KSA-79/);
  const input=reservation('FINAL-1',1,[alloc(a),alloc(b,'100.00','15.00')]),first=reserve(input);assert.equal(first.status,'UNISSUED_RESERVED');assert.equal(first.plan.advanceApplied,'172.50');assert.equal(first.plan.tradeReceivable,'977.50');assert.equal(first.plan.remainingAdvanceLiability,'50.00');assert.equal(first.plan.currentSupplyVatNet,'127.50');
  assert.deepEqual(first.plan.settlementJournalLines,[{account:'2290',partner:'C1',debit:'150.00',credit:'0.00'},{account:'2100',partner:'',debit:'22.50',credit:'0.00'},{account:'1200',partner:'C1',debit:'0.00',credit:'172.50'}]);
  assert.equal(first.officialClearanceVerified,false);assert.equal(first.sequenceConsumed,false);assert.equal(first.postingEnabled,false);
  assert.throws(()=>db.prepare('INSERT INTO zatca_advance_allocations VALUES(?,?,?,?)').run(first.reservationId,other.sourceId,100,15),/manifest|scope|source|Allocation/);
  assert.throws(()=>db.prepare('INSERT INTO zatca_advance_source_cancellations VALUES(?,?,?,?)').run(a.sourceId,'forged cancellation',new Date().toISOString(),actor),/Cancel active/);
  assert.equal(reserve({...input,allocations:input.allocations.slice().reverse()}).status,'UNISSUED_ALREADY_RESERVED');
  assert.throws(()=>reserve({...input,allocations:[alloc(a,'40.00','6.00')]}),/different data/);
  assert.throws(()=>reserve(reservation('ANOTHER',1,[alloc(a)])),/already exists/);
  assert.throws(()=>Advance.cancelSource(store,env,{sourceId:a.sourceId,reason:'Review synthetic source'},actor,auth,user),/Cancel active/);
  for(const [table,col] of [['zatca_advance_sources','source_json'],['zatca_advance_reservations','plan_json'],['zatca_advance_allocations','net_cents']]){
   assert.throws(()=>db.exec('UPDATE '+table+' SET '+col+'='+col),/Immutable/);assert.throws(()=>db.exec('DELETE FROM '+table),/Immutable/);
  }
  const altered=structuredClone(read().data);altered.payments[0].memo='attempted mutation';assert.throws(()=>Advance.guard(store,altered,2),/cancelled or reconciled/);
  const draftChanged=structuredClone(read().data);draftChanged.directInvoiceDrafts[0].lines[0].price=1100;assert.throws(()=>Advance.guard(store,draftChanged,2),/cancelled or reconciled/);
  const valid=structuredClone(read().data);valid.company.email='synthetic@example.invalid';Advance.guard(store,valid,2);
  const normalSource=preflight.prepare(read().data,'direct','D1',read().meta.rev).snapshot;for(const environment of [env,'simulation'])await assert.rejects(()=>localIssuer(store,resolve('generated/zatca-runtime/schemas'))({environment,egsId:'EGS1',businessId:'D1',snapshot:{...normalSource,businessNumber:'SYNTHETIC-NORMAL-ISSUE'}},actor),/Unissued advance evidence blocks ordinary fiscal issuance/);
  noFiscal(store);assert.equal(Receipt.hash(read().data),Receipt.hash(baseline.data));assert.equal(read().meta.rev,baseline.meta.rev);
  const diag=store.diagnostics();const sandboxDiag=diag.environments.find(e=>e.environment===env);assert.equal(sandboxDiag.unissuedAdvanceSources,2);assert.equal(sandboxDiag.unissuedAdvanceReservations,1);assert.equal(sandboxDiag.documentCount,0);assert.equal(diag.readiness.advanceFiscalIssuance,'BLOCKED');
  const checkpoint=Recovery.checkpoint(store,read(),options);assert.equal(checkpoint.tableDigests.zatca_advance_sources.count,3);assert.equal(checkpoint.tableDigests.zatca_advance_allocations.count,2);
  const key=randomBytes(32),file=join(folder,'advance.backup'),dest=join(folder,'advance-restored');const backup=await exportBackup({store,db,erpDirectory:dir,output:file,key,options});const restored=restoreBackup({file,destination:dest,trustedAnchor:backup.anchor,key,options});assert.equal(restored.erpRevision,read().meta.rev);
  const rdb=openDb(join(dest,'zatca-fiscal.sqlite'));try{const rs=new FiscalStore(sqliteAdapter(rdb));assert.equal(Advance.reserveNode(rs,env,input,actor,auth,dest,user).status,'UNISSUED_ALREADY_RESERVED');noFiscal(rs);}finally{rdb.close();}
  db.close();db=openDb(filename);store=new FiscalStore(sqliteAdapter(db));assert.equal(reserve(input).status,'UNISSUED_ALREADY_RESERVED');
  // Actual ordinary authenticated Node HTTP mutation/replacement protection.
  const require=createRequire(import.meta.url);process.env.DATA_DIR=dir;process.env.SECURE_COOKIES='0';const {server}=require('../server/server');
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  try{
   const base='http://127.0.0.1:'+server.address().port+'/api/';
   const call=(route,method,body,cookie)=>fetch(base+route,{method,headers:{'X-ERP':'1','Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});
   const setup=await call('setup','POST',{username:'nodeadmin',name:'Synthetic Admin',password:'Local-only-synthetic-password'});assert.equal(setup.status,200,await setup.text());const cookie=setup.headers.get('set-cookie').split(';')[0];
   const current=await (await call('data','GET',null,cookie)).json();
   const status=await (await call('zatca/status','GET',null,cookie)).json();assert.equal(status.environments.find(x=>x.environment===env).unissuedAdvanceReservations,1);assert.equal(status.environments.find(x=>x.environment===env).documentCount,0);
   const payments=structuredClone(current.data.payments);payments[0].memo='ordinary patch must not change classified source';
   const changed=await call('data','PATCH',{baseRev:current.rev,changes:{payments},remove:[]},cookie);assert.equal(changed.status,422,await changed.text());
   const replacement=await call('data','PUT',{baseRev:current.rev,data:current.data},cookie);assert.equal(replacement.status,409,await replacement.text());
   const fresh=await (await call('data','GET',null,cookie)).json();assert.equal(fresh.rev,current.rev);assert.equal(Receipt.hash(fresh.data.payments),Receipt.hash(current.data.payments));
  }finally{await new Promise(done=>server.close(done));}
  const cancelled=Advance.cancelReservation(store,env,{reservationId:first.reservationId,reason:'Synthetic pre-issuance cancellation'},actor,auth,user);assert.equal(cancelled.status,'UNISSUED_CANCELLED');assert.equal(Advance.cancelReservation(store,env,{reservationId:first.reservationId,reason:'Synthetic pre-issuance cancellation'},actor,auth,user).status,'UNISSUED_ALREADY_CANCELLED');assert.equal(reserve(input).status,'UNISSUED_RESERVATION_CANCELLED');
  const retry2=reserve(reservation('FINAL-2',1,[alloc(a,'100.00','15.00')]));assert.equal(retry2.status,'UNISSUED_RESERVED');
  assert.throws(()=>Advance.cancelReservation(store,env,{reservationId:first.reservationId,reason:'Changed'},actor,auth,user),/different evidence/);
  Advance.cancelReservation(store,env,{reservationId:retry2.reservationId,reason:'Cancel test'},actor,auth,user);Advance.cancelSource(store,env,{sourceId:a.sourceId,reason:'Reviewed classification'},actor,auth,user);
  assert.throws(()=>reserve(reservation('CANCELLED-SOURCE',1,[alloc(a)])),/outside draft/);assert.throws(()=>register(1),/cancelled/);
  db.exec('PRAGMA recursive_triggers=OFF');
  for(const table of ['zatca_advance_sources','zatca_advance_reservations','zatca_advance_allocations','zatca_advance_reservation_cancellations','zatca_advance_source_cancellations']){
   const row=db.prepare('SELECT * FROM '+table+' LIMIT 1').get(),cols=Object.keys(row);
   assert.throws(()=>db.prepare('INSERT OR REPLACE INTO '+table+' ('+cols.join(',')+') VALUES ('+cols.map(()=>'?').join(',')+')').run(...Object.values({...row,...(row.reason?{reason:'Forged cancellation'}:{})})),/replacement prohibited|scope differs|active unissued reservation|Active unissued/);
  }
  assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_advance_reservation_cancellations').n,2);noFiscal(store);
  console.log('PASS durable isolated Node unissued source/reservations, actual authenticated HTTP protection, SQLite restart and encrypted backup/restore, cancellation/audit, unchanged ERP and zero fiscal documents/ICV.');
 }finally{db.close();}
 // Defensive orphan-header detection uses all v10 tables, not just sources.
 const orphanStorage=sqliteStorage(join(folder,'orphan-advance.sqlite'));
 try{const w=new ErpStore(orphanStorage);w.commit(fixture(),w.current(),user,'synthetic orphan test fixture',{strict:true});assert.equal(w.zatca.hasAdvancePlans(),false);
  w.exec('INSERT INTO zatca_advance_reservations VALUES(?,?,?,?,?,?,?,?,?,?,?,?)','ORPHAN',COMPANY,env,'LOCAL_TEST_ONLY','ORPHAN','D1',1,'fake','{}','fake',new Date().toISOString(),actor);
  assert.equal(w.zatca.hasAdvancePlans(),true);assert.throws(()=>w.commit({...w.current().data,company:{...w.current().data.company,email:'blocked@example.invalid'}},w.current(),user,'orphan guard'),/cancelled or reconciled/);
  assert.throws(()=>Recovery.checkpoint(w.zatca,w.current(),options),/advance|allocation/i);
 }finally{orphanStorage.close();}
 const workerStorage=sqliteStorage(join(folder,'worker.sqlite'));
 try{
  const w=new ErpStore(workerStorage);w.commit(fixture(),w.current(),user,'isolated Worker actual advance receipts',{strict:true});unit(w.zatca);const before=w.current();
  const a=Advance.registerWorker(w.zatca,env,registerInput(1,before.meta.rev),actor,auth,w,user);
  const b=Advance.registerWorker(w.zatca,env,registerInput(2,before.meta.rev),actor,auth,w,user);
  // Abort precisely the second allocation after the header/first allocation
  // inserts, then validate that the entire actual SQLite transaction rolled back.
  const lastSource=[a.sourceId,b.sourceId].sort().at(-1);w.exec("CREATE TRIGGER test_advance_rollback BEFORE INSERT ON zatca_advance_allocations WHEN NEW.source_id='"+lastSource+"' BEGIN SELECT RAISE(ABORT,'Injected second allocation failure'); END");
  assert.throws(()=>Advance.reserveWorker(w.zatca,env,reservation('ROLLBACK',before.meta.rev,[alloc(a),alloc(b)]),actor,auth,w,user),/Injected second allocation/);
  assert.equal(w.zatca.db.one('SELECT COUNT(*) AS n FROM zatca_advance_reservations').n,0);assert.equal(w.zatca.db.one('SELECT COUNT(*) AS n FROM zatca_advance_allocations').n,0);w.exec('DROP TRIGGER test_advance_rollback');
  const attempts=await Promise.allSettled(Array.from({length:100},(_,i)=>new Promise(resolve=>setImmediate(resolve)).then(()=>Advance.reserveWorker(w.zatca,env,reservation('RACE-'+i,before.meta.rev,[alloc(a)]),actor,auth,w,user))));
  assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);assert.ok(attempts.filter(r=>r.status==='rejected').every(r=>/already exists/.test(r.reason.message)));assert.equal(w.zatca.db.one('SELECT COUNT(*) AS n FROM zatca_advance_reservations').n,1);
  const winner=attempts.findIndex(r=>r.status==='fulfilled');assert.equal(Advance.reserveWorker(w.zatca,env,reservation('RACE-'+winner,before.meta.rev,[alloc(a)]),actor,auth,w,user).status,'UNISSUED_ALREADY_RESERVED');
  const modified=structuredClone(before.data);modified.payments[0].memo='changed';assert.throws(()=>w.commit(modified,before,user,'ordinary patch classified receipt'),/cancelled or reconciled/);
  assert.equal(w.current().meta.rev,before.meta.rev);assert.equal(Receipt.hash(w.current().data),Receipt.hash(before.data));noFiscal(w.zatca);
  assert.equal(Recovery.checkpoint(w.zatca,w.current(),options).tableDigests.zatca_advance_reservations.count,1);
  w.exec('PRAGMA recursive_triggers=OFF');const actual=w.one('SELECT * FROM zatca_advance_sources WHERE id=?',a.sourceId),cols=Object.keys(actual);
  assert.throws(()=>w.exec('INSERT OR REPLACE INTO zatca_advance_sources ('+cols.join(',')+') VALUES ('+cols.map(()=>'?').join(',')+')',...Object.values(actual)),/replacement prohibited/);
  const chosen=w.one('SELECT id FROM zatca_advance_reservations');Advance.cancelReservation(w.zatca,env,{reservationId:chosen.id,reason:'Synthetic Worker cancel'},actor,auth,user);
  const event=w.one('SELECT * FROM zatca_advance_reservation_cancellations WHERE reservation_id=?',chosen.id);assert.throws(()=>w.exec('INSERT OR REPLACE INTO zatca_advance_reservation_cancellations VALUES(?,?,?,?)',event.reservation_id,'Forged replacement',event.created_at,event.created_by),/replacement prohibited/);
  assert.equal(w.one('SELECT reason FROM zatca_advance_reservation_cancellations WHERE reservation_id=?',chosen.id).reason,'Synthetic Worker cancel');
  console.log('PASS actual Worker SQLite 100 competing unissued reservations, one winner, protected source, no ledger/ICV/ERP mutation.');
 }finally{workerStorage.close();}
 // Actual authenticated Worker API against the same underlying SQLite store.
 const h=harness(join(folder,'worker-api.sqlite'),resolve('public'),'local-advance-setup-token-1234567890123456');
 try{
  const call=(route,method,body,cookie)=>h.fetch(new Request('https://local.invalid/api/'+route,{method,headers:{'X-ERP':'1','Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})}));
  const setup=await call('setup','POST',{username:'workeradmin',name:'Synthetic Worker Admin',password:'Local-only-synthetic-password',setupToken:'local-advance-setup-token-1234567890123456'});assert.equal(setup.status,200,await setup.text());const cookie=setup.headers.get('set-cookie').split(';')[0];
  const init=await call('data','PUT',{baseRev:0,data:fixture()},cookie);assert.equal(init.status,200,await init.text());
  const w=h.engine.store,rev=w.current().meta.rev,workerUser={role:'admin',username:'workeradmin'},workerActor=workerUser.username;
  unit(w.zatca);const src=Advance.registerWorker(w.zatca,env,registerInput(1,rev),workerActor,auth,w,workerUser);Advance.reserveWorker(w.zatca,env,reservation('API-WORKER',rev,[alloc(src)]),workerActor,auth,w,workerUser);
  const status=await (await call('zatca/status','GET',null,cookie)).json();assert.equal(status.environments.find(x=>x.environment===env).documentCount,0);assert.equal(status.environments.find(x=>x.environment===env).unissuedAdvanceReservations,1);
  const payments=structuredClone(w.current().data.payments);payments[0].memo='ordinary Worker API mutation';
  const patch=await call('data','PATCH',{baseRev:rev,changes:{payments},remove:[]},cookie);assert.equal(patch.status,422,await patch.text());
  const put=await call('data','PUT',{baseRev:rev,data:w.current().data},cookie);assert.equal(put.status,409,await put.text());assert.equal(w.current().meta.rev,rev);noFiscal(w.zatca);
  console.log('PASS actual authenticated Worker API blocks advance-source edits and standalone company replacement; diagnostics count unissued plans separately.');
  const active=w.zatca.db.one('SELECT id FROM zatca_advance_reservations');Advance.cancelReservation(w.zatca,env,{reservationId:active.id,reason:'Synthetic pre-issuance review'},workerActor,auth,workerUser);Advance.cancelSource(w.zatca,env,{sourceId:src.sourceId,reason:'Synthetic source correction'},workerActor,auth,workerUser);
  const candidate=preflight.prepare(w.current().data,'direct','D1',rev).snapshot;const issued=await localIssuer(w.zatca,resolve('generated/zatca-runtime/schemas'))({environment:env,egsId:'EGS1',businessId:'D1',snapshot:{...candidate,businessNumber:'SYNTHETIC-ORDINARY-AFTER-CANCEL'}},workerActor);assert.equal(issued.icv,1);
  assert.throws(()=>Advance.registerWorker(w.zatca,env,registerInput(2,rev),workerActor,auth,w,workerUser),/Existing fiscal document/);
  console.log('PASS ordinary fiscal issuance remains blocked while advance evidence is active, permitted after explicit cancellation, and no retroactive classification after generated 388.');
 }finally{h.close();}
 const roundingStorage=sqliteStorage(join(folder,'rounding.sqlite'));
 try{
  const w=new ErpStore(roundingStorage);w.commit(fixture([0.07,0.03,0.03]),w.current(),user,'synthetic advance rounding receipt state',{strict:true});unit(w.zatca);const rev=w.current().meta.rev;
  const register=(i,n,v)=>Advance.registerWorker(w.zatca,env,registerInput(i,rev,n,v),actor,auth,w,user),reserve=p=>Advance.reserveWorker(w.zatca,env,p,actor,auth,w,user);
  const a=register(1,'0.06','0.01'),b=register(2,'0.03','0.00'),c=register(3,'0.03','0.00');
  assert.throws(()=>reserve(reservation('BAD-REMAINDER',rev,[alloc(a,'0.03','0.00')])),/nonrepresentable VAT-cent remainder/);
  assert.throws(()=>reserve(reservation('BAD-GROUPING',rev,[alloc(b,'0.03','0.00'),alloc(c,'0.03','0.00')])),/Combined same-category/);
  assert.equal(w.zatca.db.one('SELECT COUNT(*) AS n FROM zatca_advance_reservations').n,0);
  const okay=reserve(reservation('REPRESENTABLE',rev,[alloc(a,'0.02','0.00')]));assert.equal(okay.plan.advanceApplied,'0.02');
  Advance.allocationCheck(6n,1n,1500n,2n,0n,4n,1n);assert.throws(()=>Advance.allocationCheck(6n,1n,1500n,2n,0n,2n,0n),/nonrepresentable VAT-cent/);
  Advance.cancelReservation(w.zatca,env,{reservationId:okay.reservationId,reason:'Synthetic rounding review'},actor,auth,user);
  assert.equal(reserve(reservation('WHOLE',rev,[alloc(a,'0.06','0.01')])).plan.advanceApplied,'0.07');noFiscal(w.zatca);
  console.log('PASS 6-cent basis/15% cumulative remainder, representable partial and whole allocation, incompatible source grouping denied without inventing a VAT halala.');
 }finally{roundingStorage.close();}
}finally{rmSync(folder,{recursive:true,force:true});}
