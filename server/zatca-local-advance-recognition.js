'use strict';
// Accounting recognition at the real receipt tax point in an isolated ERP
// exercise. No 386 fiscal document or authority response, no ICV, no posting
// endpoint. One durable intent and exactly one verified ERP journal/marker.
const {COMPANY}=require('./zatca-store');
const Advance=require('./zatca-advance-reservation');
const Source=require('./zatca-advance-source');
const Receipt=require('./zatca-posting-receipt');
const Record=require('./zatca-advance-recognition-record');
const MODE=Record.MODE,fail=(m,code=409)=>{throw Object.assign(Error(m),{code,rule:'LOCAL_ADVANCE_VAT_RECOGNITION'});};
const resultFlags={officialClearanceVerified:false,fiscalDocumentIssued:false,sequenceConsumed:false,transmissionEnabled:false};
const now=()=>new Date().toISOString();
function authorize(env,actor,auth,user){if(process.env.NODE_ENV!=='test'||auth?.isolatedTest!==true||!['sandbox','simulation'].includes(env)||typeof actor!=='string'||!actor||user?.role!=='admin'||user.username!==actor)fail('Isolated administrator advance VAT recognition only; live posting disabled',403);}
const intent=(db,id)=>db.one('SELECT * FROM zatca_advance_recognition_intents WHERE source_id=?',id),receipt=(db,id)=>db.one('SELECT * FROM zatca_advance_recognition_receipts WHERE source_id=?',id);
const sourceRow=(db,env,id)=>{const r=db.one('SELECT * FROM zatca_advance_sources WHERE company_id=? AND environment=? AND id=?',COMPANY,env,id);if(!r||db.one('SELECT source_id FROM zatca_advance_source_cancellations WHERE source_id=?',id))fail('Active isolated advance source required');return r;};
function payloadFor(db,env,i){
 const r=sourceRow(db,env,i.source_id),s=Advance.readSource(r),expected=Record.make(r,s,{erpRevision:i.expected_revision+1,actor:i.created_by,createdAt:i.created_at}),p=JSON.parse(i.plan_json);
 if(i.mode!==MODE||i.source_hash!==r.source_hash||i.plan_hash!==Receipt.hash(p)||Receipt.hash(expected)!==i.plan_hash||(expected.journal?.id||null)!==i.journal_id)fail('Advance recognition intent integrity differs');return p;
}
function checkReceipt(i,p,r){if(!r||r.mode!==MODE||r.plan_hash!==i.plan_hash||r.erp_revision!==p.record.erpRevision||r.marker_hash!==Receipt.hash(p.record)||r.journal_hash!==p.record.journalHash)fail('Advance recognition receipt differs');}
function finalize(db,i,p){
 const old=receipt(db,i.source_id);if(old){checkReceipt(i,p,old);return;}
 db.exec('INSERT INTO zatca_advance_recognition_receipts VALUES(?,?,?,?,?,?,?)',i.source_id,MODE,i.plan_hash,p.record.erpRevision,Receipt.hash(p.record),p.record.journalHash,now());
}
function verify(store,erp,{forWrite=false,permit=null}={}){
 const db=store.db,markers=Record.validate(erp.data),byId=new Map(markers.map(r=>[r.sourceId,r])),seen=new Set();
 for(const i of db.rows('SELECT * FROM zatca_advance_recognition_intents ORDER BY source_id')){
  const row=db.one('SELECT environment FROM zatca_advance_sources WHERE id=? AND company_id=?',i.source_id,COMPANY);if(!row)fail('Orphan advance recognition intent');
  const p=payloadFor(db,row.environment,i),m=byId.get(i.source_id),r=receipt(db,i.source_id);seen.add(i.source_id);
  if(m&&(Receipt.hash(m)!==Receipt.hash(p.record)||m.erpRevision>erp.meta.rev))fail('Advance recognition marker differs from intent');
  if(r){if(!m)fail('Advance recognition receipt without ERP marker');checkReceipt(i,p,r);}
  else if(m){if(!forWrite||!Record.isPermit(permit)||m.erpRevision!==erp.meta.rev)fail('Advance recognition recovery required before ordinary write or checkpoint');}
  else if(forWrite||erp.meta.rev!==i.expected_revision)fail('Pending advance recognition intent requires isolated recovery before changing ERP');
 }
 if(markers.some(m=>!seen.has(m.sourceId))||db.one('SELECT r.source_id FROM zatca_advance_recognition_receipts r LEFT JOIN zatca_advance_recognition_intents i ON i.source_id=r.source_id WHERE i.source_id IS NULL LIMIT 1'))fail('Orphan advance recognition marker or receipt');
}
function prepareInside(store,env,id,actor,erp){
 if(!erp?.data||!Number.isSafeInteger(erp.meta.rev)||erp.meta.rev<1)fail('Persisted ERP revision required');
 const db=store.db,r=sourceRow(db,env,id),s=Advance.readSource(r),old=intent(db,id);
 if(old){const p=payloadFor(db,env,old),posted=receipt(db,id);if(posted)verify(store,erp);return {sourceId:id,planHash:old.plan_hash,status:posted?'LOCAL_ADVANCE_RECOGNITION_POSTED':'LOCAL_ADVANCE_RECOGNITION_PREPARED',journalId:p.record.journalId,...resultFlags};}
 Advance.verify(store,erp);verify(store,erp);Source.revalidateSource(erp,s);
 if(db.one('SELECT a.id FROM zatca_advance_sources a LEFT JOIN zatca_advance_source_cancellations c ON c.source_id=a.id WHERE a.company_id=? AND a.id<>? AND (a.receipt_id=? OR a.receipt_journal_id=?) AND c.source_id IS NULL LIMIT 1',COMPANY,id,s.receiptId,s.receiptJournalId))fail('Cancel conflicting isolated advance classification in the other environment before recognition');
 if(Record.rows(erp.data).some(m=>m.receiptId===s.receiptId||m.receiptJournalId===s.receiptJournalId)||db.one('SELECT i.source_id FROM zatca_advance_recognition_intents i JOIN zatca_advance_sources a ON a.id=i.source_id WHERE a.company_id=? AND (a.receipt_id=? OR a.receipt_journal_id=?)',COMPANY,s.receiptId,s.receiptJournalId))fail('Advance receipt already recognized or reserved for recognition');
 if(db.one('SELECT i.source_id FROM zatca_advance_recognition_intents i LEFT JOIN zatca_advance_recognition_receipts r ON r.source_id=i.source_id WHERE r.source_id IS NULL LIMIT 1'))fail('An earlier advance recognition intent requires recovery');
 const createdAt=now(),p=Record.make(r,s,{erpRevision:erp.meta.rev+1,actor,createdAt}),planHash=Receipt.hash(p);
 db.exec('INSERT INTO zatca_advance_recognition_intents VALUES(?,?,?,?,?,?,?,?,?)',id,MODE,r.source_hash,erp.meta.rev,planHash,JSON.stringify(p),p.journal?.id||null,createdAt,actor);
 store.audit(env,null,null,'local_test_advance_recognition_intent',actor,{sourceId:id,planHash});
 return {sourceId:id,planHash,status:'LOCAL_ADVANCE_RECOGNITION_PREPARED',journalId:p.record.journalId,...resultFlags};
}
function prepareNode(store,env,id,actor,auth,dir,user){authorize(env,actor,auth,user);return store.db.tx(()=>prepareInside(store,env,id,actor,require('./state').loadState(dir)));}
function prepareWorker(store,env,id,actor,auth,erpStore,user){authorize(env,actor,auth,user);if(store.db!==erpStore)fail('Shared Worker SQLite store required');return store.db.tx(()=>prepareInside(store,env,id,actor,erpStore.current()));}
function apply(store,env,id,actor,auth,erp){
 const db=store.db,i=intent(db,id);if(!i)fail('Durable recognition intent required');const p=payloadFor(db,env,i),current=erp.read(),markers=Record.validate(current.data),saved=markers.find(m=>m.sourceId===id),old=receipt(db,id);
 if(saved){if(Receipt.hash(saved)!==Receipt.hash(p.record)||saved.erpRevision>current.meta.rev)fail('Existing advance recognition marker differs');Advance.verify(store,current);if(old)checkReceipt(i,p,old);else db.tx(()=>finalize(db,i,p));return {status:'LOCAL_ADVANCE_RECOGNITION_ALREADY_POSTED',erpRevision:p.record.erpRevision,...resultFlags};}
 if(old||current.meta.rev!==i.expected_revision)fail('Advance recognition intent revision changed or receipt missing; reconcile');
 Advance.verify(store,current);verify(store,current);
 const next=structuredClone(current.data);if(p.journal)next.journal.push(p.journal);next[Record.KEY]=[...Record.rows(next),p.record];
 const permit=Record.permit(p.record);
 if(erp.atomic)erp.commit(next,current,permit,rev=>{if(rev!==p.record.erpRevision)fail('Unexpected recognition revision');finalize(db,i,p);if(auth.failInsideWorkerCommit===true)throw Error('Injected crash inside advance recognition transaction');});
 else{erp.commit(next,current,permit);if(auth.failAfterNodeCommit===true)throw Error('Injected crash after advance recognition ERP pointer');const actual=erp.read();if(actual.meta.rev!==p.record.erpRevision||!Record.validate(actual.data).some(m=>Receipt.hash(m)===Receipt.hash(p.record)))fail('Recognition ERP commit was not verified');db.tx(()=>finalize(db,i,p));}
 return {status:'LOCAL_ADVANCE_RECOGNITION_POSTED',erpRevision:p.record.erpRevision,...resultFlags};
}
function applyNode(store,env,id,actor,auth,dir,user){authorize(env,actor,auth,user);const State=require('./state');return apply(store,env,id,actor,auth,{atomic:false,read:()=>State.loadState(dir),commit:(data,current,permit)=>{Advance.guard(store,data,current.meta.rev+1,permit);return State.commit(dir,data,current.meta,user,'Isolated advance VAT tax point',{advanceRecognitionPermit:permit});}});}
function applyWorker(store,env,id,actor,auth,erpStore,user){authorize(env,actor,auth,user);if(store.db!==erpStore)fail('Shared Worker SQLite store required');return apply(store,env,id,actor,auth,{atomic:true,read:()=>erpStore.current(),commit:(data,current,permit,finish)=>erpStore.commit(data,current,user,'Isolated advance VAT tax point',{advanceRecognitionPermit:permit,localAdvanceFinalize:finish})});}
module.exports={prepareNode,prepareWorker,applyNode,applyWorker,verify};
