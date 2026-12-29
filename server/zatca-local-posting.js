'use strict';
// Real durable commit/recovery mechanics exercised ONLY in isolated test
// storage; there is no API route or production posting capability. This
// restricted exercise supports saved direct and linked standard invoices with
// immutable local fulfillment reservations. Notes, real trust and production
// are separately blocked. Never use a synthetic clearance in a live ERP.
const {plan,reconcileCandidate}=require('./zatca-accounting-plan');
const {prepare:preflight}=require('./zatca-erp-preflight');
const Receipt=require('./zatca-posting-receipt');
const {COMPANY}=require('./zatca-store');
const {createHash}=require('node:crypto');
const {decimal,rounded,money}=require('./zatca-money');
const fail=(message,code=409)=>{throw Object.assign(Error(message),{code});};
const mode='LOCAL_TEST_ONLY',at=()=>new Date().toISOString();
function requireTest(authorization){
 if(process.env.NODE_ENV!=='test'||authorization?.isolatedTest!==true)fail('Local isolated posting exercise only',403);
}
function doc(store,environment,id){
 if(!['sandbox','simulation'].includes(environment))fail('Production posting not enabled',403);
 const d=store.db.one('SELECT d.*,s.status,s.accounting_state FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id WHERE d.company_id=? AND d.environment=? AND d.id=?',COMPANY,environment,id);
 if(!d||d.status!=='CLEARED'||!['388','381','383'].includes(d.document_type))fail('Cleared local standard fiscal document test required');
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
  if(d.document_type!=='388')return prepareNoteInside(store,d,erp,actor);
  const reservationRow=store.db.one('SELECT * FROM zatca_fulfillment_reservations WHERE document_id=?',id);
  let reservation=null;
  if(reservationRow){
   if(createHash('sha256').update(reservationRow.plan_json).digest('hex')!==reservationRow.plan_hash||reservationRow.source_revision!==erp.meta.rev)fail('Fulfillment reservation source changed; reconciliation required');
   reservation=JSON.parse(reservationRow.plan_json);
  }
  const kind=reservation&&!reservation.orderId.startsWith('DIRECT:')?'so':'direct';
  const p=plan(erp.data,kind,d.business_id,erp.meta.rev);
  if(p.stockAccountingRequired&&!reservation)fail('Stock/COGS posting requires a validated isolated reservation');
  const immutable=JSON.parse(d.snapshot_json);
  for(const k of ['net','vat','total'])if(String(immutable.calculation?.[k])!==p[k])fail('Fiscal document totals differ from persisted ERP plan');
  if(reservation&&immutable.fulfillmentReservationHash!==reservation.integrityHash)fail('Fiscal document reservation hash differs');
  // Keep the origin binding even when two different drafts have equal totals.
  const drafts=kind==='so'?erp.data.invoiceDrafts:erp.data.directInvoiceDrafts;
  const draft=drafts.find(x=>x.id===d.business_id),prepared=preflight(erp.data,kind,d.business_id,erp.meta.rev),source=prepared.snapshot;
  if(!draft||!source||['buyer','seller','financial','flags','supplyDate','supplyEndDate'].some(k=>Receipt.hash({v:immutable[k]})!==Receipt.hash({v:source[k]})))fail('Fiscal snapshot differs from saved ERP source');
  const payload=buildOriginalPayload({d,erp,p,prepared,draft,reservation,immutable,kind}),planHash=Receipt.hash(payload),invoiceId=payload.invoice.id,journalId=payload.journal.id;
  store.db.exec('INSERT INTO zatca_posting_intents VALUES(?,?,?,?,?,?,?,?)',id,mode,planHash,erp.meta.rev,invoiceId,journalId,JSON.stringify(payload),at());
  store.audit(environment,d.egs_id,id,'local_test_posting_intent',actor,{planHash});
  return {documentId:id,planHash,mode,officialClearanceVerified:false};
 });
}
// Shared exact linked fulfillment/accounting payload construction. The
// caller retains its own durable fiscal intent, authorization and snapshot
// verification; this function cannot commit or reserve anything.
function buildOriginalPayload({d,erp,p,prepared,draft,reservation,immutable,kind}){
 const source=prepared.snapshot;
  const invoiceId='TEST-'+d.uuid.replace(/-/g,'').slice(0,24),journalId='JE-'+d.uuid.replace(/-/g,'').slice(0,24),cogsId='COGS-'+d.uuid.replace(/-/g,'').slice(0,24);
  const order=kind==='so'?erp.data.salesOrders.find(o=>o.id===prepared.source.orderId):null;
  let extras=0;
  const lines=prepared.source.lines.map((mapped,i)=>{
   const l=kind==='direct'?draft.lines[i]:mapped.isOrderLine?order.lines.find(x=>x.id===mapped.orderLineId):draft.extraLines[extras++];
   if(!l)fail('Fiscal posting source line missing');
   return {...l,...(mapped.isOrderLine?{soLineId:mapped.orderLineId}:{}),qty:Number(source.financial.lines[i].quantity),net:Number(immutable.calculation.lines[i].net),vat:Number(immutable.calculation.lines[i].vat),total:Number(immutable.calculation.lines[i].total)};
  });
  const moves=[],serialUpdates=[],issuedLines={};let seq=Number(erp.data.stockSeq)||0;
  for(const stockPlan of reservation?.stockPlans||[]){
   if(stockPlan.orderLineId)issuedLines[stockPlan.orderLineId]=Number(stockPlan.orderQuantity);
   for(const alloc of stockPlan.allocations){
    const moveId='MV-'+d.uuid.replace(/-/g,'').slice(0,20)+'-'+(moves.length+1);
    const serials=alloc.serialIds.map(id=>{const s=(erp.data.stockSerials||[]).find(x=>x.id===id);if(!s||s.status!=='in'||s.itemId!==alloc.itemId||s.whId!==alloc.warehouseId||serialUpdates.some(x=>x.id===id))fail('Reserved serial not available; reconciliation required');serialUpdates.push({id,moveOutId:moveId});return s.serial;});
    moves.push({id:moveId,seq:++seq,date:p.date,itemId:alloc.itemId,whId:alloc.warehouseId,lotId:alloc.lotId,qty:-Number(alloc.quantity),unitCost:Number(alloc.unitCost),value:-Number(alloc.value),type:'sale',src:'INV:'+invoiceId,ref:invoiceId,serials,serialIds:alloc.serialIds});
   }
  }
  const cogs=reservation?.cogsJournalLines?.length?{id:cogsId,date:p.date,source:'COGS',memo:'ISOLATED COST OF SALES EXERCISE',lines:reservation.cogsJournalLines.map(l=>({...l,debit:Number(l.debit),credit:Number(l.credit)}))}:null;
  const fulfillment=(reservation?.allocations||[]).map(a=>({...a,qty:Number(a.quantity),...(a.stockCost!==undefined?{stockCost:Number(a.stockCost)}:{})}));
  const invoice={id:invoiceId,no:d.business_number,date:p.date,customerId:p.customerId,jeId:journalId,net:Number(p.net),vat:Number(p.vat),total:Number(p.total),ret:Number(p.retention),paidTrade:0,paidRet:0,payments:[],fiscalRefundedTrade:0,fiscalRefundedRet:0,fiscalRefunds:[],lines,subtype:'standard',fiscalIssueDate:d.issue_date,localFiscalTestOnly:true,
   ...(order?{soId:order.id,soNo:order.no||'',billingBasis:erp.data.settings?.g1?.deliveredOnly===true?'evidence':'order',fulfillment,dnIds:[...new Set(fulfillment.filter(x=>x.kind==='dn').map(x=>x.id))],timesheetIds:[...new Set(fulfillment.filter(x=>x.kind==='cts').map(x=>x.id))],issuedLines}:{}),
   ...(moves.length?{stockMoveIds:moves.map(m=>m.id),whId:moves[0].whId}:{}),...(cogs?{cogsJeId:cogs.id}:{})};
  const journal={id:journalId,date:p.date,source:'INV',memo:'ISOLATED FISCAL POSTING EXERCISE',lines:p.journalLines.map(l=>({...l,debit:Number(l.debit),credit:Number(l.credit)}))};
  reconcileCandidate(p,invoice,journal,erp.data);
  const expectedStock={...erp.data,stockMoves:[...(erp.data.stockMoves||[]),...moves],stockSerials:(erp.data.stockSerials||[]).map(s=>{const u=serialUpdates.find(x=>x.id===s.id);return u?{...s,status:'out',moveOutId:u.moveOutId}:s;})};
  const stockEvidenceHash=Receipt.stockEvidence(expectedStock,invoice);
  const payload={plan:p,invoice,journal,cogs,moves,serialUpdates,stockSeq:seq,stockEvidenceHash,invoiceHashScope:Receipt.REFUND_SCOPE,orderClaims:reservation?.orderClaims||[],issuedLines,kind,orderId:order?.id||null,draftId:d.business_id};
 return payload;
}
function prepareNoteInside(store,d,erp,actor){
 const r=store.db.one('SELECT * FROM zatca_note_reservations WHERE document_id=?',d.id);
 if(!r||r.source_revision!==erp.meta.rev||createHash('sha256').update(r.plan_json).digest('hex')!==r.plan_hash)fail('Immutable current correction reservation required');
 const p=JSON.parse(r.plan_json),immutable=JSON.parse(d.snapshot_json),{integrityHash,...body}=p;
 if(integrityHash!==Receipt.hash(body)||immutable.noteAccountingPlanHash!==integrityHash||p.kind!==d.document_type||['net','vat','total'].some(k=>String(immutable.calculation?.[k])!==p[k])||p.postingEnabled!==false)fail('Correction plan integrity differs');
 const markers=Receipt.rows(erp.data).filter(x=>x.documentId===d.original_id);
 if(markers.length!==1||markers[0].invoiceId!==p.originalId)fail('Correction origin receipt missing');Receipt.confirmLinked(erp.data,markers[0]);
 const invoiceId='NOTE-'+d.uuid.replace(/-/g,'').slice(0,24),journalId='JE-'+d.uuid.replace(/-/g,'').slice(0,24);
 if(Receipt.noteRows(erp.data).some(n=>n.no===d.business_number||n.id===invoiceId)||erp.data.journal.some(j=>j.id===journalId))fail('Duplicate correction accounting identity');
 const invoice={id:invoiceId,no:d.business_number,documentType:d.document_type,originalInvoiceId:p.originalId,originalNumber:p.originalNumber,customerId:p.customerId,date:p.date,jeId:journalId,net:Number(p.net),vat:Number(p.vat),total:Number(p.total),ret:Number(p.retention),claims:p.claims,taxBreakdown:p.taxBreakdown,correctionReason:immutable.correctionReason,localFiscalTestOnly:true};
 const journal={id:journalId,date:p.date,source:d.document_type==='381'?'CN':'DN',memo:'ISOLATED FISCAL CORRECTION EXERCISE',lines:p.journalLines.map(l=>({...l,debit:Number(l.debit),credit:Number(l.credit)}))};
 const payload={plan:p,invoice,journal,kind:'note',draftId:null},planHash=Receipt.hash(payload);
 store.db.exec('INSERT INTO zatca_posting_intents VALUES(?,?,?,?,?,?,?,?)',d.id,mode,planHash,erp.meta.rev,invoiceId,journalId,JSON.stringify(payload),at());
 store.audit(d.environment,d.egs_id,d.id,'local_test_note_posting_intent',actor,{planHash});
 return {documentId:d.id,planHash,mode,officialClearanceVerified:false};
}
function receiptFor(intent,payload){
 const related={cogsJournalId:payload.cogs?.id||null,cogsJournalHash:payload.cogs?Receipt.hash(payload.cogs):null,stockMovements:(payload.moves||[]).map(m=>({id:m.id,hash:Receipt.hash(m)})),...(payload.stockEvidenceHash!==undefined?{stockEvidenceHash:payload.stockEvidenceHash}:{})};
 const base={documentId:intent.document_id,mode,planHash:intent.plan_hash,erpRevision:intent.expected_rev+1,invoiceId:intent.invoice_id,journalId:intent.journal_id,invoiceHash:Receipt.invoiceFingerprint(payload.invoice,payload.invoiceHashScope),journalHash:Receipt.hash(payload.journal),...(payload.invoiceHashScope?{invoiceHashScope:payload.invoiceHashScope}:{})};
 // Version 3 intents had no related records. Keep their durable marker exact.
 return payload.kind?{...base,...related,relatedHash:Receipt.hash(related),...(payload.kind==='note'?{documentType:payload.invoice.documentType,originalInvoiceId:payload.invoice.originalInvoiceId}:{})}:base;
}
function finalizeInside(store,d,intent,receipt,actor){
 const prior=readReceipt(store,d.id);
 if(prior){
  if(prior.plan_hash!==receipt.planHash||prior.erp_rev!==receipt.erpRevision||prior.invoice_hash!==receipt.invoiceHash||prior.journal_hash!==receipt.journalHash||prior.related_hash!==(receipt.relatedHash||''))fail('Posting receipt differs from durable marker');
  if(doc(store,d.environment,d.id).accounting_state!=='POSTED')fail('Receipt/state mismatch requires reconciliation');
  return;
 }
 store.db.exec('INSERT INTO zatca_posting_receipts VALUES(?,?,?,?,?,?,?,?)',d.id,mode,receipt.planHash,receipt.erpRevision,receipt.invoiceHash,receipt.journalHash,at(),receipt.relatedHash||'');
 store.db.exec("UPDATE zatca_document_state SET accounting_state='POSTED',updated_at=? WHERE document_id=?",at(),d.id);
 store.audit(d.environment,d.egs_id,d.id,'local_test_posting_receipt',actor,{erpRevision:receipt.erpRevision,planHash:receipt.planHash});
}
// Shared apply operation: no database commit or fiscal state transition.
function applyOriginalPayload(next,payload){
 if(payload.kind==='note')next[Receipt.NOTE_KEY]=[...Receipt.noteRows(next),payload.invoice];else next.invoices.push(payload.invoice);next.journal.push(payload.journal);
 if(payload.cogs)next.journal.push(payload.cogs);
 if(payload.moves?.length){next.stockMoves.push(...payload.moves);next.stockSeq=payload.stockSeq;}
 for(const update of payload.serialUpdates||[]){const serial=next.stockSerials.find(s=>s.id===update.id);if(!serial||serial.status!=='in')fail('Reserved serial changed; reconciliation required');serial.status='out';serial.moveOutId=update.moveOutId;}
 if(payload.kind==='so'){
  const order=next.salesOrders.find(o=>o.id===payload.orderId);if(!order)fail('Reserved sales order missing');
  const addQuantity=(a,b)=>Number(rounded(decimal(a??0,'order quantity',4),4)+rounded(decimal(b,'order quantity',4),4))/10000;
  for(const claim of payload.orderClaims){const l=order.lines.find(x=>x.id===claim.lineId);if(!l)fail('Reserved order line missing');l.invoicedQty=addQuantity(l.invoicedQty,claim.quantity);if(payload.issuedLines[l.id])l.invoiceIssued=addQuantity(l.invoiceIssued,payload.issuedLines[l.id]);}
  next.invoiceDrafts=next.invoiceDrafts.filter(x=>x.id!==payload.draftId);
 }else if(payload.kind!=='note')next.directInvoiceDrafts=next.directInvoiceDrafts.filter(x=>x.id!==payload.draftId);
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
 if(payload.kind!=='note')reconcileCandidate(payload.plan,payload.invoice,payload.journal,current.data);
 const next=structuredClone(current.data);
 applyOriginalPayload(next,payload);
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
 return apply(store,environment,id,actor,authorization,{atomic:false,read:()=>State.loadState(dir),commit:(data,current,permit)=>{require('./zatca-advance-reservation').guard(store,data,current.meta.rev+1);return State.commit(dir,data,current.meta,user,'Local fiscal posting exercise',{fiscalReceiptPermit:permit});}});
}
function applyWorker(store,environment,id,actor,authorization,erpStore,user){
 requireTest(authorization);if(store.db!==erpStore)fail('Worker posting requires a shared SQLite transaction');
 return apply(store,environment,id,actor,authorization,{atomic:true,read:()=>erpStore.current(),commit:(data,current,permit,finish)=>erpStore.commit(data,current,user,'Local fiscal posting exercise',{fiscalReceiptPermit:permit,localFiscalFinalize:revision=>{finish(revision);if(authorization.failInsideWorkerCommit===true)throw Error('Injected crash inside Worker transaction');}})});
}
module.exports={prepare,applyNode,applyWorker,buildOriginalPayload,applyOriginalPayload,receiptFor};
