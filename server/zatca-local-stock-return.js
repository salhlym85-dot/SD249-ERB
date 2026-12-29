'use strict';
// Isolated physical stock receipt for an already-posted quantity credit note.
// Committing the warehouse receipt, immutable marker and cost reversal in the
// same ERP revision makes repetitions and recovery idempotent. No API route.
const {COMPANY}=require('./zatca-store');
const Receipt=require('./zatca-posting-receipt');
const Records=require('./zatca-stock-return-record');
const Candidate=require('./zatca-stock-return-candidate');
const fail=(m,code=409)=>{throw Object.assign(Error(m),{code,rule:'FISCAL_PHYSICAL_RETURN'});};
function authorize(authorization,environment,actor,user){
 if(process.env.NODE_ENV!=='test'||authorization?.isolatedTest!==true||!['sandbox','simulation'].includes(environment)||typeof actor!=='string'||!actor||user?.role!=='admin'||user.username!==actor)fail('Isolated administrator physical return only; live posting disabled',403);
}
function fiscalLink(store,environment,record){
 for(const [documentId,receiptHash,type] of [[record.noteDocumentId,record.noteMarkerHash,'381'],[record.originalDocumentId,record.originalMarkerHash,'388']]){
  const row=store.db.one(`SELECT d.id,d.original_id,d.document_type,s.status,s.accounting_state,r.mode,r.plan_hash,r.erp_rev,r.invoice_hash,r.journal_hash,r.related_hash,i.invoice_id,i.journal_id
   FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id
   JOIN zatca_posting_receipts r ON r.document_id=d.id JOIN zatca_posting_intents i ON i.document_id=d.id
   WHERE d.company_id=? AND d.environment=? AND d.id=?`,COMPANY,environment,documentId);
  const marker=Receipt.rows(record.data).find(r=>r.documentId===documentId);
  const validation=store.db.one("SELECT result_json FROM zatca_validation_results WHERE document_id=? AND validator='SYNTHETIC_CONTRACT_TEST_ONLY'",documentId);
  if(!row||row.document_type!==type||row.status!=='CLEARED'||row.accounting_state!=='POSTED'||row.mode!==Records.MODE||type==='381'&&row.original_id!==record.originalDocumentId||!marker||Receipt.hash(marker)!==receiptHash||
     marker.planHash!==row.plan_hash||marker.erpRevision!==row.erp_rev||marker.invoiceHash!==row.invoice_hash||marker.journalHash!==row.journal_hash||(marker.relatedHash||'')!==(row.related_hash||'')||marker.invoiceId!==row.invoice_id||marker.journalId!==row.journal_id||
     !validation||JSON.parse(validation.result_json).officialClearanceVerified!==false)fail('Matching posted local fiscal note and original receipts required');
 }
}
function verifyLinks(store,data,maxRevision){
 for(const record of Records.validate(data)){
  if(record.erpRevision>maxRevision)fail('Physical return belongs to a newer ERP revision');
  fiscalLink(store,record.environment,{...record,data});
 }
}
function apply(store,environment,input,actor,authorization,user,erp){
 authorize(authorization,environment,actor,user);
 const request=Records.normalize(input),current=erp.read();
 if(!current?.data||!Number.isSafeInteger(current.meta?.rev)||current.meta.rev<1)fail('Current persisted ERP revision required');
 verifyLinks(store,current.data,current.meta.rev);
 const existing=Records.rows(current.data).find(r=>Records.inspectionKey(r.request.inspectionId)===Records.inspectionKey(request.inspectionId));
 if(existing){
  if(existing.environment!==environment||Receipt.hash(existing.request)!==Receipt.hash(request))fail('Warehouse inspection already used with different return data');
  return {status:'LOCAL_TEST_RETURN_ALREADY_POSTED',returnId:existing.id,erpRevision:existing.erpRevision,officialClearanceVerified:false};
 }
 const plan=Candidate.plan(current.data,request);
 const prepared=Records.make(current.data,{environment,request,plan,erpRevision:current.meta.rev+1,actor,createdAt:new Date().toISOString()});
 fiscalLink(store,environment,{...prepared.record,data:current.data});
 const next=structuredClone(current.data);
 next[Records.KEY]=[...Records.rows(next),prepared.record];next.stockMoves.push(...prepared.moves);next.stockSeq=prepared.stockSeq;
 for(const ref of prepared.record.serialRefs){
  const index=next.stockSerials.findIndex(s=>s.id===ref.serialId);
  if(index<0||Receipt.hash(next.stockSerials[index])!==Receipt.hash(ref.before))fail('Original sold serial changed before return commit');
  next.stockSerials[index]=ref.after;
 }
 if(prepared.journal)next.journal.push(prepared.journal);
 const permit=Records.permit(prepared.record);
 erp.commit(next,current,permit);
 if(authorization.failAfterCommit===true)throw Error('Injected crash after physical return commit');
 const saved=erp.read();
 if(saved.meta.rev!==prepared.record.erpRevision||!Records.rows(saved.data).some(r=>Receipt.hash(r)===Receipt.hash(prepared.record)))fail('Physical return commit not verified');
 verifyLinks(store,saved.data,saved.meta.rev);
 return {status:'LOCAL_TEST_RETURN_POSTED',returnId:prepared.record.id,erpRevision:prepared.record.erpRevision,officialClearanceVerified:false};
}
function applyNode(store,environment,input,actor,authorization,dir,user){
 authorize(authorization,environment,actor,user);
 const State=require('./state');
 return apply(store,environment,input,actor,authorization,user,{
  read:()=>State.loadState(dir),commit:(data,current,permit)=>{require('./zatca-advance-reservation').guard(store,data,current.meta.rev+1);return State.commit(dir,data,current.meta,user,'Isolated inspected material return',{fiscalReceiptPermit:permit});}
 });
}
function applyWorker(store,environment,input,actor,authorization,erpStore,user){
 authorize(authorization,environment,actor,user);
 if(store.db!==erpStore)fail('Worker return requires shared SQLite fiscal/ERP store');
 return apply(store,environment,input,actor,authorization,user,{
  read:()=>erpStore.current(),commit:(data,current,permit)=>erpStore.commit(data,current,user,'Isolated inspected material return',{fiscalReceiptPermit:permit})
 });
}
module.exports={applyNode,applyWorker,verifyLinks};
