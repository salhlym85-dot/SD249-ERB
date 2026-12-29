'use strict';
// Shared isolated Node/workerd final 388 issue and artifact association.
// All inputs must be from the verified local stage; no live transport.
const {randomUUID,createHash}=require('node:crypto');
const {Buffer}=require('node:buffer');
const Store=require('./zatca-store');
const Source=require('./zatca-advance-source');
const Advance=require('./zatca-advance-reservation');
const Recognition=require('./zatca-local-advance-recognition');
const Receipt=require('./zatca-posting-receipt');
const Life=require('./zatca-local-lifecycle');
const Returned=require('./zatca-returned-artifact');
const Money=require('./zatca-money');
const Prepayment=require('./zatca-prepayment-candidate');
const fail=m=>{throw Error(m);},sha=b=>createHash('sha256').update(b).digest('hex');
const envOK=e=>['sandbox','simulation'].includes(e),flags={officialClearanceVerified:false,transmissionEnabled:false,customerDeliveryEnabled:false,accountingReposted:false};
function createBoundFinal(store,{isolatedTest,validate,invoiceHash}={}){
 const db=store.db;
 if(process.env.NODE_ENV!=='test'||isolatedTest!==true||typeof validate!=='function'||typeof invoiceHash!=='function'||db.one('SELECT MAX(version) AS version FROM zatca_schema_version')?.version!==12)fail('Verified isolated v12 final issue context required');
 const lifecycle=new Life.LocalFiscalLifecycle(store,{canonicalHash:invoiceHash,isolatedTest:true});
 function checkedAdvance(environment,id){
  const b=db.one('SELECT * FROM zatca_advance_document_bindings WHERE document_id=?',id),d=db.one('SELECT * FROM zatca_documents WHERE id=?',id);
  if(!b||!d||d.environment!==environment||d.document_type!=='386')fail('Bound advance document required');
  const r=db.one('SELECT * FROM zatca_advance_recognition_receipts WHERE source_id=?',b.source_id),s=JSON.parse(d.snapshot_json),xml=Buffer.from(d.submitted_xml);
  if(!r||Receipt.hash(r)!==b.receipt_hash||Receipt.hash(s.recognitionBinding)!==Receipt.hash({sourceId:b.source_id,sourceHash:b.source_hash,planHash:b.plan_hash,markerHash:b.marker_hash,receiptHash:b.receipt_hash})||sha(xml)!==d.xml_integrity_hash||invoiceHash(xml.toString('utf8'))!==d.invoice_hash)fail('Bound advance document integrity differs');
  return {b,d,s,xml};
 }
 function checkedCleared(environment,id){
  const value=checkedAdvance(environment,id),d=value.d,state=db.one('SELECT * FROM zatca_document_state WHERE document_id=?',id),last=db.one('SELECT * FROM zatca_submission_attempts WHERE document_id=? ORDER BY attempt_number DESC LIMIT 1',id);
  const evidence=db.one("SELECT id FROM zatca_validation_results WHERE document_id=? AND validator='SYNTHETIC_CONTRACT_TEST_ONLY' AND json_extract(result_json,'$.officialClearanceVerified')=0",id);
  const files=new Map(db.rows('SELECT * FROM zatca_document_artifacts WHERE document_id=?',id).map(x=>[x.kind,x]));
  if(state?.status!=='CLEARED'||last?.outcome!=='CLEARED'||JSON.parse(last.response_json||'{}').testOnly!==true||!evidence||!['CLEARED_XML','RETURNED_QR','OFFICIAL_RESPONSE'].every(k=>files.has(k)&&sha(Buffer.from(files.get(k).bytes))===files.get(k).integrity_hash))fail('Structurally associated synthetic advance clearance required');
  const cleared=files.get('CLEARED_XML'),verified=Returned.inspectIsolatedAdvance(Buffer.from(cleared.bytes),d,invoiceHash);
  if(!Buffer.from(files.get('RETURNED_QR').bytes).equals(Buffer.from(verified.qrPayload,'utf8'))||!Buffer.from(files.get('OFFICIAL_RESPONSE').bytes).equals(Buffer.from(last.response_json,'utf8')))fail('Synthetic clearance artifacts differ');
  return {...value,clearedHash:cleared.integrity_hash};
 }
 function recordSynthetic(environment,id,actor,outcome,clearedXml,{reconcile=false}={}){
  if(!['REJECTED','UNKNOWN','CLEARED'].includes(outcome))fail('Only explicit isolated synthetic outcome supported');
  const {d}=checkedAdvance(environment,id);
  if(outcome==='CLEARED')Returned.inspectIsolatedAdvance(clearedXml,d,invoiceHash);
  const result={testOnly:true,outcome,explicitRejection:outcome==='REJECTED',httpStatus:outcome==='REJECTED'?400:outcome==='CLEARED'?200:null,mockAuthorityConfirmed:outcome==='CLEARED',clearedXml,code:'SYNTHETIC_'+outcome};
  if(reconcile)return lifecycle.reconcile(environment,id,{...result,reconciliationEvidence:true},actor);
  lifecycle.queue(environment,id,actor);const a=lifecycle.claim(environment,id,actor);
  return lifecycle.finish(environment,id,a.attemptId,result,actor);
 }
 function issueFinal({environment,egsId,reservationId,replacesId=null},erp,actor,{isolatedTest,erpAnchor,isAncestor}={}){
  if(process.env.NODE_ENV!=='test'||isolatedTest!==true||typeof erpAnchor!=='string'||!/^[a-f0-9]{64}$/.test(erpAnchor)||!envOK(environment)||typeof actor!=='string'||!actor.trim()||actor.length>100)fail('Isolated final issuance only');
  return db.tx(()=>{
   Recognition.verify(store,erp,{forWrite:true});
   const {row:r,plan:p}=Advance.readVerifiedReservation(store,environment,reservationId,erp),d=Source.draft(erp,r.draft_id,Source.todaySaudi());
   const prior=db.rows("SELECT d.*,s.status FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id WHERE d.company_id=? AND d.environment=? AND d.business_id=? AND d.document_type='388' ORDER BY d.icv DESC",Store.COMPANY,environment,r.draft_id);
   if(prior.some(x=>x.status!=='REJECTED'))fail('Active or uncertain final fiscal document already exists');
   if(prior.length?prior[0].id!==replacesId||prior.some(x=>x.egs_id!==egsId||!db.one('SELECT document_id FROM zatca_final_advance_bindings WHERE document_id=? AND reservation_id=?',x.id,reservationId)):replacesId!==null)fail('Explicit latest rejected final document reference required');
   if(prior.length&&!db.one("SELECT id FROM zatca_submission_attempts WHERE document_id=? AND outcome='REJECTED' AND finished_at IS NOT NULL AND json_extract(response_json,'$.testOnly')=1",replacesId))fail('Explicit synthetic rejection history required');
   const seq=db.one("SELECT s.icv,s.last_hash FROM zatca_document_sequences s JOIN zatca_egs_units u ON u.company_id=s.company_id AND u.environment=s.environment AND u.egs_id=s.egs_id WHERE s.company_id=? AND s.environment=? AND s.egs_id=? AND u.status='LOCAL_REGISTERED'",Store.COMPANY,environment,egsId);
   if(!seq)fail('Local EGS sequence unavailable');
   const now=new Date().toISOString(),sa=new Date(Date.parse(now)+10800000).toISOString(),identity={uuid:randomUUID(),icv:seq.icv+1,pih:seq.last_hash,issueDate:sa.slice(0,10),issueTime:sa.slice(11,19)};
   const session=Prepayment.createPrepaymentCandidate({isolatedTest:true,environment,validate,invoiceHash}),manifest=[],allocations=[];
   for(const a of p.allocations){
    const refs=db.rows("SELECT b.document_id FROM zatca_advance_document_bindings b JOIN zatca_document_state s ON s.document_id=b.document_id WHERE b.source_id=? AND s.status='CLEARED'",a.sourceId);
    if(refs.length!==1)fail('Exactly one structurally associated synthetic cleared advance required per source');
    const source=checkedCleared(environment,refs[0].document_id),original=source.d;
    // This stage supports same EGS only, to preserve a demonstrably
    // ordered canonical sequence. Cross-EGS reference policy is unverified.
    if(original.egs_id!==egsId||(source.s.erpAnchor!==erpAnchor&&!(typeof isAncestor==='function'&&isAncestor(source.s.erpAnchor,erpAnchor))))fail('Advance clearance EGS or staging checkpoint differs');
    const rebuilt=session.advance(source.s,{uuid:original.uuid,icv:original.icv,pih:original.pih,issueDate:original.issue_date,issueTime:original.issue_time});
    if(!Buffer.from(rebuilt.xml).equals(source.xml)||rebuilt.invoiceHash!==original.invoice_hash)fail('Persisted advance XML differs from immutable source snapshot');
    const used=db.rows("SELECT b.manifest_json FROM zatca_final_advance_bindings b JOIN zatca_document_state s ON s.document_id=b.document_id WHERE s.status<>'REJECTED'").flatMap(b=>JSON.parse(b.manifest_json)).filter(x=>x.sourceId===a.sourceId);
    const sourceRow=db.one('SELECT * FROM zatca_advance_sources WHERE id=?',a.sourceId),n=Source.cents(a.taxable),v=Source.cents(a.vat);
    Advance.allocationCheck(BigInt(sourceRow.net_cents),BigInt(sourceRow.vat_cents),BigInt(sourceRow.rate_bp),used.reduce((z,x)=>z+BigInt(x.netCents),0n),used.reduce((z,x)=>z+BigInt(x.vatCents),0n),n,v);
    allocations.push({advanceId:original.uuid,category:'S',rate:source.s.financial.lines[0].rate,taxable:a.taxable,vat:a.vat});
    manifest.push({sourceId:a.sourceId,documentId:original.id,uuid:original.uuid,invoiceHash:original.invoice_hash,clearedHash:source.clearedHash,netCents:Number(n),vatCents:Number(v)});
   }
   let linked=null;
   if(d.fulfillment){
    const active=db.rows("SELECT r.plan_json,r.plan_hash FROM zatca_fulfillment_reservations r JOIN zatca_document_state s ON s.document_id=r.document_id WHERE r.company_id=? AND r.order_id=? AND s.status<>'REJECTED' AND s.accounting_state<>'POSTED'",Store.COMPANY,d.fulfillment.orderId).map(r=>{if(sha(r.plan_json)!==r.plan_hash)fail('Fulfillment reservation integrity differs');return JSON.parse(r.plan_json);});
    linked=Source.linkedDelivery(erp.data,d.prepared,d.plan,active);
    if(linked.linkedDeliveryHash!==p.linkedDeliveryHash)fail('Linked delivery reservation differs from immutable advance plan');
   }else if(p.linkedDeliveryHash)fail('Missing linked delivery source');
   const input={...d.snapshot,businessNumber:'FINAL-'+Receipt.hash({reservationId}).slice(0,24)+'-'+(prior.length+1)};
   const final=session.final(input,identity,allocations);
   if(final.validation.status!=='PASS'||final.calculation.net!==p.net||final.calculation.vat!==p.vat||final.calculation.total!==p.total||final.calculation.prepaid!==p.advanceApplied||Source.cents(final.calculation.payable)!==Source.cents(p.total)-Source.cents(p.advanceApplied))fail('Final XML differs from persisted exact settlement plan');
   const manifestHash=Receipt.hash(manifest),snapshot={...input,financial:{...input.financial,prepayments:final.prepayments},calculation:final.calculation,privateAllocations:final.privateAllocations,finalAdvanceBinding:{reservationId,planHash:r.plan_hash,manifestHash},erpAnchor,...(linked?{fulfillmentReservationHash:linked.fulfillment.integrityHash,linkedStockEvidenceHash:linked.stockEvidenceHash}:{}),isolatedTestOnly:true,officialClearanceVerified:false};
   if(Receipt.hash(Money.calculate(snapshot.financial))!==Receipt.hash(snapshot.calculation))fail('Final immutable calculation differs');
   const id=randomUUID(),xml=Buffer.from(final.xml);
   db.exec('INSERT INTO zatca_documents VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,Store.COMPANY,environment,egsId,r.draft_id,input.businessNumber,'388',identity.uuid,identity.icv,identity.pih,final.invoiceHash,now,identity.issueDate,identity.issueTime,JSON.stringify(snapshot),xml,sha(xml),replacesId,null,null,actor);
   db.exec('INSERT INTO zatca_final_advance_bindings VALUES(?,?,?,?,?)',id,reservationId,r.plan_hash,JSON.stringify(manifest),manifestHash);
   if(linked){const json=JSON.stringify(linked.fulfillment);db.exec('INSERT INTO zatca_fulfillment_reservations VALUES(?,?,?,?,?,?,?,?)',id,Store.COMPANY,environment,linked.fulfillment.orderId,linked.fulfillment.revision,sha(json),json,now);}
   db.exec('UPDATE zatca_document_sequences SET icv=?,last_hash=?,updated_at=? WHERE company_id=? AND environment=? AND egs_id=?',identity.icv,final.invoiceHash,now,Store.COMPANY,environment,egsId);
   db.exec("INSERT INTO zatca_document_state VALUES(?,'READY_FOR_CLEARANCE','UNPOSTED','PENDING',?)",id,now);
   db.exec("INSERT INTO zatca_outbox VALUES(?,'DISABLED',0,NULL,?)",id,now);
   db.exec('INSERT INTO zatca_validation_results VALUES(?,?,?,?,?)',randomUUID(),id,'ISOLATED_BOUND_FINAL_XSD_ONLY',JSON.stringify({status:'PASS',officialClearanceVerified:false}),now);
   store.audit(environment,egsId,id,'isolated_bound_final_generated',actor,{reservationId,icv:identity.icv});
   return {id,uuid:identity.uuid,icv:identity.icv,invoiceHash:final.invoiceHash,status:'READY_FOR_CLEARANCE',...flags};
  });
 }
 function checkedFinal(environment,id){
  const d=db.one('SELECT * FROM zatca_documents WHERE id=? AND environment=? AND document_type=?',id,environment,'388'),binding=db.one('SELECT * FROM zatca_final_advance_bindings WHERE document_id=?',id);
  if(!d||!binding)fail('Bound final document required');
  const snapshot=JSON.parse(d.snapshot_json),manifest=JSON.parse(binding.manifest_json),xml=Buffer.from(d.submitted_xml);
  if(Receipt.hash(manifest)!==binding.manifest_hash||snapshot.finalAdvanceBinding?.manifestHash!==binding.manifest_hash||snapshot.finalAdvanceBinding?.planHash!==binding.plan_hash||snapshot.finalAdvanceBinding?.reservationId!==binding.reservation_id||sha(xml)!==d.xml_integrity_hash||invoiceHash(xml.toString('utf8'))!==d.invoice_hash||Receipt.hash(Money.calculate(snapshot.financial))!==Receipt.hash(snapshot.calculation))fail('Final document binding or immutable financial evidence differs');
  const reservation=db.one('SELECT * FROM zatca_advance_reservations WHERE id=?',binding.reservation_id),plan=JSON.parse(reservation?.plan_json||'{}');
  if(!reservation||Receipt.hash(plan)!==binding.plan_hash||reservation.draft_id!==d.business_id||reservation.environment!==d.environment||plan.allocations?.length!==manifest.length||db.one('SELECT reservation_id FROM zatca_advance_reservation_cancellations WHERE reservation_id=?',reservation.id))fail('Final saved reservation differs');
  const linkedRow=db.one('SELECT * FROM zatca_fulfillment_reservations WHERE document_id=?',id);
  if(plan.linkedDeliveryHash){
   const f=JSON.parse(linkedRow?.plan_json||'{}'),{integrityHash,...body}=f;
   if(!linkedRow||linkedRow.company_id!==d.company_id||linkedRow.environment!==d.environment||linkedRow.order_id!==f.orderId||linkedRow.source_revision!==f.revision||f.draftId!==d.business_id||sha(linkedRow.plan_json)!==linkedRow.plan_hash||integrityHash!==sha(JSON.stringify(body))||snapshot.fulfillmentReservationHash!==integrityHash||Source.stableLinkedDelivery(f,snapshot.linkedStockEvidenceHash)!==plan.linkedDeliveryHash||f.newStockIssueRequired||f.stockPlans?.length)fail('Immutable linked fulfillment reservation differs');
  }else if(linkedRow||snapshot.fulfillmentReservationHash)fail('Unexpected linked fulfillment reservation');
  const session=Prepayment.createPrepaymentCandidate({isolatedTest:true,environment,validate,invoiceHash}),allocations=[];
  for(const m of manifest){
   const a=checkedCleared(environment,m.documentId),allocation=plan.allocations.find(x=>x.sourceId===m.sourceId);
   if(!allocation||a.d.uuid!==m.uuid||a.d.invoice_hash!==m.invoiceHash||a.clearedHash!==m.clearedHash||a.b.source_id!==m.sourceId||Source.cents(allocation.taxable)!==BigInt(m.netCents)||Source.cents(allocation.vat)!==BigInt(m.vatCents)||a.d.egs_id!==d.egs_id||a.d.icv>=d.icv)fail('Final advance reference changed');
   const rebuilt=session.advance(a.s,{uuid:a.d.uuid,icv:a.d.icv,pih:a.d.pih,issueDate:a.d.issue_date,issueTime:a.d.issue_time});
   if(!Buffer.from(rebuilt.xml).equals(a.xml))fail('Final advance immutable source XML differs');
   allocations.push({advanceId:a.d.uuid,category:'S',rate:a.s.financial.lines[0].rate,taxable:allocation.taxable,vat:allocation.vat});
  }
  const {prepayments,...baseFinancial}=snapshot.financial;
  const regenerated=session.final({...snapshot,financial:baseFinancial},{uuid:d.uuid,icv:d.icv,pih:d.pih,issueDate:d.issue_date,issueTime:d.issue_time},allocations);
  if(!Buffer.from(regenerated.xml).equals(xml)||Receipt.hash(regenerated.calculation)!==Receipt.hash(snapshot.calculation)||Receipt.hash(regenerated.prepayments)!==Receipt.hash(prepayments)||Receipt.hash(regenerated.privateAllocations)!==Receipt.hash(snapshot.privateAllocations)||regenerated.calculation.prepaid!==plan.advanceApplied)fail('Final XML document references or payable amounts differ from immutable reservation');
  return {d,binding,snapshot,manifest,plan};
 }
 function recordFinalSynthetic(environment,id,actor,outcome,clearedXml,{reconcile=false}={}){
  if(!['REJECTED','UNKNOWN','CLEARED'].includes(outcome))fail('Only explicit isolated synthetic outcome supported');
  const {d}=checkedFinal(environment,id);
  if(outcome==='CLEARED')Returned.inspect(clearedXml,d,invoiceHash);
  const result={testOnly:true,outcome,explicitRejection:outcome==='REJECTED',httpStatus:outcome==='REJECTED'?400:outcome==='CLEARED'?200:null,mockAuthorityConfirmed:outcome==='CLEARED',clearedXml,code:'SYNTHETIC_'+outcome};
  if(reconcile)return lifecycle.reconcile(environment,id,{...result,reconciliationEvidence:true},actor);
  lifecycle.queue(environment,id,actor);const a=lifecycle.claim(environment,id,actor);
  return lifecycle.finish(environment,id,a.attemptId,result,actor);
 }

 return Object.freeze({checkedAdvance,checkedCleared,checkedFinal,issueFinal,recordSynthetic,recordFinalSynthetic});
}
module.exports={createBoundFinal};
