'use strict';
// Shared actual isolated accounting engine. Node uses a durable ERP pointer
// and separate fiscal intent/receipt; workerd test uses one SQLite atomic
// commit. Neither adapter activates the live v11 ERP or tax platform.
const {createHash}=require('node:crypto');
const {Buffer}=require('node:buffer');
const Source=require('./zatca-advance-source');
const Advance=require('./zatca-advance-reservation');
const Receipt=require('./zatca-posting-receipt');
const Returned=require('./zatca-returned-artifact');
const Accounting=require('./zatca-accounting-plan');
const Settlement=require('./zatca-advance-settlement-record');
const Posting=require('./zatca-local-posting');
const fail=m=>{throw Error(m);},sha=b=>createHash('sha256').update(b).digest('hex');
function createBoundSettlement(store,{isolatedTest,checkedFinal,invoiceHash,verifyERPBase}={}){
 const db=store.db;
 if(process.env.NODE_ENV!=='test'||isolatedTest!==true||typeof checkedFinal!=='function'||typeof invoiceHash!=='function'||typeof verifyERPBase!=='function'||db.one('SELECT MAX(version) AS version FROM zatca_schema_version')?.version!==12)fail('Verified isolated settlement context required');
 function postingFor(payload,planHash){
  if(payload.linked)return Posting.receiptFor({document_id:payload.settlement.record.documentId,plan_hash:planHash,expected_rev:payload.expectedRevision,invoice_id:payload.invoice.id,journal_id:payload.journal.id},payload.linked);
  return {documentId:payload.settlement.record.documentId,mode:'LOCAL_TEST_ONLY',planHash,erpRevision:payload.expectedRevision+1,invoiceId:payload.invoice.id,journalId:payload.journal.id,invoiceHash:Receipt.invoiceFingerprint(payload.invoice,Receipt.REFUND_SCOPE),invoiceHashScope:Receipt.REFUND_SCOPE,journalHash:Receipt.hash(payload.journal)};
 }
 function prepareSettlement(environment,id,erp,actor){
  if(typeof actor!=='string'||!actor.trim())fail('Isolated actor required');
  return db.tx(()=>{
   const {d,binding,snapshot,manifest,plan}=checkedFinal(environment,id),state=db.one('SELECT status,accounting_state FROM zatca_document_state WHERE document_id=?',id);
   const old=db.one('SELECT * FROM zatca_final_advance_settlement_intents WHERE document_id=?',id);
   if(old)return {documentId:id,planHash:old.plan_hash,officialClearanceVerified:false};
   verifyERPBase(erp);
   if(state?.status!=='CLEARED'||state.accounting_state!=='UNPOSTED')fail('Cleared isolated final document required');
   const last=db.one('SELECT * FROM zatca_submission_attempts WHERE document_id=? ORDER BY attempt_number DESC LIMIT 1',id);
   const files=new Map(db.rows('SELECT * FROM zatca_document_artifacts WHERE document_id=?',id).map(x=>[x.kind,x]));
   if(last?.outcome!=='CLEARED'||JSON.parse(last.response_json||'{}').testOnly!==true||!db.one("SELECT id FROM zatca_validation_results WHERE document_id=? AND validator='SYNTHETIC_CONTRACT_TEST_ONLY' AND json_extract(result_json,'$.officialClearanceVerified')=0",id)||!['CLEARED_XML','RETURNED_QR','OFFICIAL_RESPONSE'].every(k=>files.has(k)&&sha(Buffer.from(files.get(k).bytes))===files.get(k).integrity_hash))fail('Synthetic final clearance evidence required');
   const associated=Returned.inspect(Buffer.from(files.get('CLEARED_XML').bytes),d,invoiceHash);
   if(!Buffer.from(files.get('RETURNED_QR').bytes).equals(Buffer.from(associated.qrPayload,'utf8'))||!Buffer.from(files.get('OFFICIAL_RESPONSE').bytes).equals(Buffer.from(last.response_json,'utf8')))fail('Final cleared artifact association differs');
   const settled=Advance.readVerifiedReservation(store,environment,binding.reservation_id,erp),supply=Source.draft(erp,d.business_id,Source.todaySaudi());
   if(settled.row.plan_hash!==binding.plan_hash||supply.plan.stockAccountingRequired&&!supply.fulfillment)fail('Bound final stock/COGS or changed reservation requires separate verified policy');
   const draft=supply.saved,invoiceId='TEST-'+d.uuid.replace(/-/g,'').slice(0,24),journalId='JE-'+d.uuid.replace(/-/g,'').slice(0,24),p=supply.plan;
   let invoice={id:invoiceId,no:d.business_number,date:p.date,customerId:p.customerId,jeId:journalId,net:Number(p.net),vat:Number(p.vat),total:Number(p.total),ret:Number(p.retention),paidTrade:0,paidRet:0,payments:[],fiscalRefundedTrade:0,fiscalRefundedRet:0,fiscalRefunds:[],lines:(draft.lines||[]).map((l,i)=>({...l,net:Number(snapshot.calculation.lines[i].net),vat:Number(snapshot.calculation.lines[i].vat),total:Number(snapshot.calculation.lines[i].total)})),subtype:'standard',fiscalIssueDate:d.issue_date,localFiscalTestOnly:true};
   let journal={id:journalId,date:p.date,source:'INV',memo:'ISOLATED BOUND FINAL SUPPLY',lines:p.journalLines.map(l=>({...l,debit:Number(l.debit),credit:Number(l.credit)}))};
   let linked=null;
   if(supply.fulfillment){
    const row=db.one('SELECT * FROM zatca_fulfillment_reservations WHERE document_id=?',id),reservation=JSON.parse(row?.plan_json||'{}');
    if(!row||sha(row.plan_json)!==row.plan_hash||Source.stableLinkedDelivery(reservation,supply.stockEvidenceHash)!==supply.linkedDeliveryHash||supply.linkedDeliveryHash!==plan.linkedDeliveryHash||snapshot.fulfillmentReservationHash!==reservation.integrityHash||snapshot.linkedStockEvidenceHash!==supply.stockEvidenceHash)fail('Saved linked delivery changed');
    linked=Posting.buildOriginalPayload({d,erp,p,prepared:supply.prepared,draft,reservation,immutable:snapshot,kind:'so'});
    if(!linked.cogs||linked.moves.length||linked.serialUpdates.length||Object.keys(linked.issuedLines).length||linked.stockEvidenceHash!==supply.stockEvidenceHash)fail('Linked delivery requires one cost journal and no new physical issue');
    invoice=linked.invoice;journal=linked.journal;
   }
   Accounting.reconcileCandidate(p,invoice,journal,erp.data);
   const settlement=Settlement.make({documentId:id,environment,reservationId:binding.reservation_id,planHash:binding.plan_hash,manifest,invoice,erpRevision:erp.meta.rev+1,actor,createdAt:new Date().toISOString()});
   if(Receipt.hash(settlement.journal.lines)!==Receipt.hash(plan.settlementJournalLines.map(l=>({...l,debit:Number(l.debit),credit:Number(l.credit)}))))fail('Settlement journal differs from exact persisted reservation');
   const payload={invoice,journal,settlement,...(linked?{linked}:{}),fiscalXmlHash:d.xml_integrity_hash,clearedXmlHash:files.get('CLEARED_XML').integrity_hash,draftId:d.business_id,expectedRevision:erp.meta.rev},planHash=Receipt.hash(payload);
   db.exec('INSERT INTO zatca_final_advance_settlement_intents VALUES(?,?,?,?,?,?,?,?)',id,'LOCAL_TEST_ONLY',planHash,erp.meta.rev,JSON.stringify(payload),Receipt.hash(settlement.record),Receipt.hash(postingFor(payload,planHash)),new Date().toISOString());
   store.audit(environment,d.egs_id,id,'isolated_final_settlement_prepared',actor,{planHash});
   return {documentId:id,planHash,officialClearanceVerified:false};
  });
 }
 function applySettlement(environment,id,actor,erp,{failAfterPointer=false}={}){
  if(typeof erp?.read!=='function'||typeof erp.commit!=='function')fail('Isolated persistence adapter required');
  const current=erp.read(),intent=db.one('SELECT * FROM zatca_final_advance_settlement_intents WHERE document_id=?',id);
  if(!intent)fail('Durable isolated settlement intent required');
  const {d,binding}=checkedFinal(environment,id),payload=JSON.parse(intent.payload_json),r=payload.settlement.record;
  const cleared=db.one("SELECT bytes,integrity_hash FROM zatca_document_artifacts WHERE document_id=? AND kind='CLEARED_XML'",id);
  if(!cleared||sha(Buffer.from(cleared.bytes))!==cleared.integrity_hash||cleared.integrity_hash!==payload.clearedXmlHash||db.one('SELECT status FROM zatca_document_state WHERE document_id=?',id)?.status!=='CLEARED')fail('Final settlement clearance evidence differs');
  Returned.inspect(Buffer.from(cleared.bytes),d,invoiceHash);
  if(intent.plan_hash!==Receipt.hash(payload)||r.documentId!==id||r.planHash!==binding.plan_hash||payload.fiscalXmlHash!==d.xml_integrity_hash||payload.expectedRevision!==intent.expected_revision)fail('Final settlement intent integrity differs');
  const posting=postingFor(payload,intent.plan_hash);
  if(intent.marker_hash!==Receipt.hash(r)||intent.posting_hash!==Receipt.hash(posting))fail('Final settlement intent digests differ');
  const receipt=db.one('SELECT * FROM zatca_final_advance_settlement_receipts WHERE document_id=?',id);
  const finalize=()=>{
   const existing=db.one('SELECT * FROM zatca_final_advance_settlement_receipts WHERE document_id=?',id);
   if(existing){if(existing.plan_hash!==intent.plan_hash||existing.erp_revision!==posting.erpRevision||existing.marker_hash!==Receipt.hash(r)||existing.posting_hash!==Receipt.hash(posting)||db.one('SELECT accounting_state FROM zatca_document_state WHERE document_id=?',id)?.accounting_state!=='POSTED')fail('Final settlement recovery receipt differs');return;}
   db.exec('INSERT INTO zatca_final_advance_settlement_receipts VALUES(?,?,?,?,?,?)',id,intent.plan_hash,posting.erpRevision,Receipt.hash(r),Receipt.hash(posting),new Date().toISOString());
   db.exec("UPDATE zatca_document_state SET accounting_state='POSTED',updated_at=? WHERE document_id=?",new Date().toISOString(),id);
   store.audit(environment,d.egs_id,id,'isolated_final_settlement_posted',actor,{planHash:intent.plan_hash});
  };
  const marker=Settlement.rows(current.data).find(x=>x.documentId===id),linked=Receipt.rows(current.data).find(x=>x.documentId===id);
  if(marker||linked){
   if(!marker||!linked||Receipt.hash(marker)!==Receipt.hash(r)||Receipt.hash(linked)!==Receipt.hash(posting)||current.meta.rev<posting.erpRevision)fail('Final settlement marker differs');
   Settlement.validate(current.data);Receipt.confirmLinked(current.data,posting);db.tx(finalize);
   return {status:'LOCAL_TEST_SETTLEMENT_ALREADY_POSTED',officialClearanceVerified:false,erpRevision:posting.erpRevision};
  }
  if(receipt||current.meta.rev!==intent.expected_revision)fail('Final settlement revision differs; reconcile');
  verifyERPBase(current);
  const next=structuredClone(current.data);if(payload.linked){Posting.applyOriginalPayload(next,payload.linked);next.journal.push(payload.settlement.journal);}else{next.invoices.push(payload.invoice);next.journal.push(payload.journal,payload.settlement.journal);next.directInvoiceDrafts=next.directInvoiceDrafts.filter(x=>x.id!==payload.draftId);}
  next[Receipt.KEY]=[...Receipt.rows(next),posting];next[Settlement.KEY]=[...Settlement.rows(next),r];
  const permits={fiscalReceiptPermit:Receipt.localPermit(posting),advanceSettlementPermit:Settlement.permit(r)};
  if(erp.atomic){
   erp.commit(next,current,permits,revision=>{if(revision!==posting.erpRevision)fail('Final settlement atomic revision differs');finalize();});
  }else{
   erp.commit(next,current,permits);
   if(failAfterPointer)throw Error('Injected failure after isolated ERP settlement pointer');
   const saved=erp.read();Settlement.validate(saved.data);Receipt.confirmLinked(saved.data,posting);if(saved.meta.rev!==posting.erpRevision)fail('Final settlement committed revision differs');db.tx(finalize);
  }
  return {status:'LOCAL_TEST_SETTLEMENT_POSTED',officialClearanceVerified:false,erpRevision:posting.erpRevision};
 }

 return Object.freeze({postingFor,prepareSettlement,applySettlement});
}
module.exports={createBoundSettlement};
