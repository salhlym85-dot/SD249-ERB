'use strict';
// Real durable commit/recovery mechanics exercised ONLY in isolated test
// storage; there is no API route or production posting capability. This
// restricted exercise supports direct, non-stock standard invoice candidates.
// Linked sales/fulfillment, inventory, notes and actual official trust remain
// separately blocked. Never use a synthetic clearance in a live ERP.
const {plan,reconcileCandidate}=require('./zatca-accounting-plan');
const {prepare:preflight}=require('./zatca-erp-preflight');
const Receipt=require('./zatca-posting-receipt');
const {COMPANY}=require('./zatca-store');
const fail=(message,code=409)=>{throw Object.assign(Error(message),{code});};
const mode='LOCAL_TEST_ONLY',at=()=>new Date().toISOString();
function requireTest(authorization){
 if(process.env.NODE_ENV!=='test'||authorization?.isolatedTest!==true)fail('Local isolated posting exercise only',403);
}
function doc(store,environment,id){
 if(!['sandbox','simulation'].includes(environment))fail('Production posting not enabled',403);
 const d=store.db.one('SELECT d.*,s.status,s.accounting_state FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id WHERE d.company_id=? AND d.environment=? AND d.id=?',COMPANY,environment,id);
 if(!d||d.status!=='CLEARED'||d.document_type!=='388')fail('Cleared local standard invoice test required');
 const v=store.db.one("SELECT result_json FROM zatca_validation_results WHERE document_id=? AND validator='SYNTHETIC_CONTRACT_TEST_ONLY'",id);
 if(!v||JSON.parse(v.result_json).officialClearanceVerified!==false)fail('Explicit synthetic clearance evidence required');
 return d;
}
const readIntent=(store,id)=>store.db.one('SELECT * FROM zatca_posting_intents WHERE document_id=?',id);
const readReceipt=(store,id)=>store.db.one('SELECT * FROM zatca_posting_receipts WHERE document_id=?',id);
function prepare(store,environment,id,erp,actor,authorization){
 requireTest(authorization);
 return store.db.tx(()=>{
  const d=doc(store,environment,id),old=readIntent(store,id);
  if(old)return {documentId:id,planHash:old.plan_hash,mode,officialClearanceVerified:false};
  if(!erp?.data||!Number.isSafeInteger(erp.meta?.rev)||erp.meta.rev<1)fail('Persisted ERP snapshot required');
  const p=plan(erp.data,'direct',d.business_id,erp.meta.rev);
  if(p.stockAccountingRequired)fail('Stock/COGS posting mapping not enabled for the isolated exercise');
  const immutable=JSON.parse(d.snapshot_json);
  for(const k of ['net','vat','total'])if(String(immutable.calculation?.[k])!==p[k])fail('Fiscal document totals differ from persisted ERP plan');
  // Keep the origin binding even when two different drafts have equal totals.
  const direct=erp.data.directInvoiceDrafts.find(x=>x.id===d.business_id);
  const source=preflight(erp.data,'direct',d.business_id,erp.meta.rev).snapshot;
  if(!direct||!source||['buyer','seller','financial','flags','supplyDate','supplyEndDate'].some(k=>Receipt.hash({v:immutable[k]})!==Receipt.hash({v:source[k]})))fail('Fiscal snapshot differs from saved ERP source');
  const invoiceId='TEST-'+d.uuid.replace(/-/g,'').slice(0,24),journalId='JE-'+d.uuid.replace(/-/g,'').slice(0,24);
  const invoice={id:invoiceId,no:d.business_number,date:p.date,customerId:p.customerId,jeId:journalId,net:Number(p.net),vat:Number(p.vat),total:Number(p.total),ret:Number(p.retention),paidTrade:0,paidRet:0,payments:[],lines:direct.lines.map((l,i)=>({...l,net:Number(immutable.calculation.lines[i].net),vat:Number(immutable.calculation.lines[i].vat),total:Number(immutable.calculation.lines[i].total)})),localFiscalTestOnly:true};
  const journal={id:journalId,date:p.date,source:'INV',memo:'ISOLATED FISCAL POSTING EXERCISE',lines:p.journalLines.map(l=>({...l,debit:Number(l.debit),credit:Number(l.credit)}))};
  reconcileCandidate(p,invoice,journal,erp.data);
  const payload={plan:p,invoice,journal,draftId:d.business_id},planHash=Receipt.hash(payload);
  store.db.exec('INSERT INTO zatca_posting_intents VALUES(?,?,?,?,?,?,?,?)',id,mode,planHash,erp.meta.rev,invoiceId,journalId,JSON.stringify(payload),at());
  store.audit(environment,d.egs_id,id,'local_test_posting_intent',actor,{planHash});
  return {documentId:id,planHash,mode,officialClearanceVerified:false};
 });
}
function receiptFor(intent,payload){
 return {documentId:intent.document_id,mode,planHash:intent.plan_hash,erpRevision:intent.expected_rev+1,invoiceId:intent.invoice_id,journalId:intent.journal_id,invoiceHash:Receipt.hash(payload.invoice),journalHash:Receipt.hash(payload.journal)};
}
function finalizeInside(store,d,intent,receipt,actor){
 const prior=readReceipt(store,d.id);
 if(prior){
  if(prior.plan_hash!==receipt.planHash||prior.erp_rev!==receipt.erpRevision||prior.invoice_hash!==receipt.invoiceHash||prior.journal_hash!==receipt.journalHash)fail('Posting receipt differs from durable marker');
  if(doc(store,d.environment,d.id).accounting_state!=='POSTED')fail('Receipt/state mismatch requires reconciliation');
  return;
 }
 store.db.exec('INSERT INTO zatca_posting_receipts VALUES(?,?,?,?,?,?,?)',d.id,mode,receipt.planHash,receipt.erpRevision,receipt.invoiceHash,receipt.journalHash,at());
 store.db.exec("UPDATE zatca_document_state SET accounting_state='POSTED',updated_at=? WHERE document_id=?",at(),d.id);
 store.audit(d.environment,d.egs_id,d.id,'local_test_posting_receipt',actor,{erpRevision:receipt.erpRevision,planHash:receipt.planHash});
}
function apply(store,environment,id,actor,authorization,erp){
 requireTest(authorization);
 const d=doc(store,environment,id),intent=readIntent(store,id);if(!intent)fail('Durable posting intent required');
 const payload=JSON.parse(intent.payload_json);if(Receipt.hash(payload)!==intent.plan_hash||intent.mode!==mode)fail('Posting intent integrity differs');
 const receipt=receiptFor(intent,payload),current=erp.read();
 const markers=Receipt.rows(current.data).filter(r=>r.documentId===id);
 if(markers.length>1)fail('Duplicate ERP fiscal posting receipt');
 if(markers.length){
  if(Receipt.hash(markers[0])!==Receipt.hash(receipt)||current.meta.rev<receipt.erpRevision)fail('ERP posting marker differs; reconciliation required');
  Receipt.confirmLinked(current.data,receipt);
  // A crash after the Node ERP pointer and before SQLite completion reaches
  // this path. The exact invoice and journal already exist; never repost.
  store.db.tx(()=>finalizeInside(store,d,intent,receipt,actor));
  return {status:'LOCAL_TEST_ALREADY_POSTED',erpRevision:receipt.erpRevision,officialClearanceVerified:false};
 }
 if(readReceipt(store,id)||d.accounting_state==='POSTED')fail('Accounting receipt without ERP marker; reconciliation required');
 if(current.meta.rev!==intent.expected_rev)fail('ERP revision changed; review the durable intent before posting');
 reconcileCandidate(payload.plan,payload.invoice,payload.journal,current.data);
 const next=structuredClone(current.data);
 next.invoices.push(payload.invoice);next.journal.push(payload.journal);
 next.directInvoiceDrafts=next.directInvoiceDrafts.filter(x=>x.id!==payload.draftId);
 next[Receipt.KEY]=[...Receipt.rows(next),receipt];
 const permit=Receipt.localPermit(receipt);
 if(erp.atomic){
  // Worker shares the same SQLite transaction: snapshot, marker, receipt
  // and accounting state commit or roll back together.
  erp.commit(next,current,permit,revision=>{if(revision!==receipt.erpRevision)fail('Unexpected ERP revision');finalizeInside(store,d,intent,receipt,actor);});
 }else{
  erp.commit(next,current,permit);
  // Simulated process death occurs after the actual filesystem pointer
  // succeeds, before the separate fiscal database is finalized.
  if(authorization.failAfterNodeCommit===true)throw Error('Injected crash after ERP pointer commit');
  const saved=erp.read();if(saved.meta.rev!==receipt.erpRevision)fail('ERP revision differs after posting');
  Receipt.confirmLinked(saved.data,receipt);
  store.db.tx(()=>finalizeInside(store,d,intent,receipt,actor));
 }
 return {status:'LOCAL_TEST_POSTED',erpRevision:receipt.erpRevision,officialClearanceVerified:false};
}
function applyNode(store,environment,id,actor,authorization,dir,user){
 requireTest(authorization);const State=require('./state');
 return apply(store,environment,id,actor,authorization,{atomic:false,read:()=>State.loadState(dir),commit:(data,current,permit)=>State.commit(dir,data,current.meta,user,'Local fiscal posting exercise',{fiscalReceiptPermit:permit})});
}
function applyWorker(store,environment,id,actor,authorization,erpStore,user){
 requireTest(authorization);if(store.db!==erpStore)fail('Worker posting requires a shared SQLite transaction');
 return apply(store,environment,id,actor,authorization,{atomic:true,read:()=>erpStore.current(),commit:(data,current,permit,finish)=>erpStore.commit(data,current,user,'Local fiscal posting exercise',{fiscalReceiptPermit:permit,localFiscalFinalize:revision=>{finish(revision);if(authorization.failInsideWorkerCommit===true)throw Error('Injected crash inside Worker transaction');}})});
}
module.exports={prepare,applyNode,applyWorker};
