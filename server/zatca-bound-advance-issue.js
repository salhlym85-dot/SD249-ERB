'use strict';
// One shared Node/workerd test-only canonical bound issuance transaction.
// No normal v11 startup, network transmission or production route.
const {randomUUID,createHash}=require('node:crypto');
const {Buffer}=require('node:buffer');
const Store=require('./zatca-store');
const Source=require('./zatca-advance-source');
const Advance=require('./zatca-advance-reservation');
const Recognition=require('./zatca-local-advance-recognition');
const Receipt=require('./zatca-posting-receipt');
const AdvanceUBL=require('./zatca-advance-ubl');
const fail=m=>{throw Error(m);},sha=b=>createHash('sha256').update(b).digest('hex');
const envOK=e=>['sandbox','simulation'].includes(e),flags={officialClearanceVerified:false,transmissionEnabled:false,customerDeliveryEnabled:false,accountingReposted:false};
function issueBoundAdvance(store,{environment,egsId,sourceId,replacesId=null},erp,actor,{isolatedTest,erpAnchor,validate,invoiceHash,verifyStageERP}={}){
 const db=store.db;
 if(isolatedTest!==true||typeof erpAnchor!=='string'||!/^[a-f0-9]{64}$/.test(erpAnchor)||typeof validate!=='function'||typeof invoiceHash!=='function'||db.one('SELECT MAX(version) AS version FROM zatca_schema_version')?.version!==12)fail('Verified isolated v12 advance issue context required');
  if(process.env.NODE_ENV!=='test'||!envOK(environment)||typeof actor!=='string'||!actor.trim()||actor.length>100||typeof sourceId!=='string'||typeof egsId!=='string')fail('Isolated advance issuance only');
  return db.tx(()=>{
   // Read every recognition prerequisite from the same fiscal transaction
   // and verify the independently persisted ERP marker and exact journal.
   if(verifyStageERP){if(typeof verifyStageERP!=='function')fail('Invalid isolated stage verifier');verifyStageERP(erp);}else Advance.verify(store,erp);Recognition.verify(store,erp,{forWrite:true});
   const r=db.one('SELECT * FROM zatca_advance_sources WHERE id=? AND company_id=? AND environment=?',sourceId,Store.COMPANY,environment);
   if(!r)fail('Advance source scope differs');
   const s=Advance.readSource(r),d=Source.revalidateSource(erp,s);
   const intent=db.one('SELECT * FROM zatca_advance_recognition_intents WHERE source_id=?',sourceId),receipt=db.one('SELECT * FROM zatca_advance_recognition_receipts WHERE source_id=?',sourceId);
   if(!intent||!receipt||receipt.erp_revision>erp.meta.rev)fail('Completed verified advance recognition required');
   const binding={sourceId,sourceHash:r.source_hash,planHash:intent.plan_hash,markerHash:receipt.marker_hash,receiptHash:Receipt.hash(receipt)};
   const prior=db.rows('SELECT d.*,st.status FROM zatca_advance_document_bindings b JOIN zatca_documents d ON d.id=b.document_id JOIN zatca_document_state st ON st.document_id=d.id WHERE b.source_id=? ORDER BY d.icv DESC',sourceId);
   if(prior.some(x=>x.status!=='REJECTED'))fail('Active or uncertain advance fiscal document already exists');
   if(prior.length?prior[0].id!==replacesId||prior.some(x=>x.egs_id!==egsId):replacesId!==null)fail('Explicit latest rejected fiscal document reference required');
   if(prior.length&&!db.one("SELECT id FROM zatca_submission_attempts WHERE document_id=? AND outcome='REJECTED' AND finished_at IS NOT NULL AND json_extract(response_json,'$.testOnly')=1",replacesId))fail('Explicit synthetic rejection history required');
   const seq=db.one("SELECT s.icv,s.last_hash FROM zatca_document_sequences s JOIN zatca_egs_units u ON u.company_id=s.company_id AND u.environment=s.environment AND u.egs_id=s.egs_id WHERE s.company_id=? AND s.environment=? AND s.egs_id=? AND u.status='LOCAL_REGISTERED'",Store.COMPANY,environment,egsId);
   if(!seq)fail('Local EGS sequence unavailable');
   const now=new Date().toISOString(),sa=new Date(Date.parse(now)+10800000).toISOString(),identity={uuid:randomUUID(),icv:seq.icv+1,pih:seq.last_hash,issueDate:sa.slice(0,10),issueTime:sa.slice(11,19)};
   const businessId='ADV-'+sourceId,number='ADV-'+sourceId.slice(-64)+'-'+(prior.length+1);
   const evidence=Source.receiptEvidence(erp.data,s.receiptId,s.customerId,s.supplyDate,Source.todaySaudi(),{allowRecognizedHistory:true});
   const paymentJournal=erp.data.journals.find(j=>j.code===evidence.receipt.journal&&j.account===evidence.receipt.account);
   if(!paymentJournal||!['bank','cash'].includes(paymentJournal.type))fail('Recognized settlement means unavailable');
   const input={businessNumber:number,documentType:'386',flags:d.snapshot.flags,seller:d.snapshot.seller,buyer:d.snapshot.buyer,paymentMeans:paymentJournal.type==='cash'?'10':undefined,financial:{lines:[{description:'Advance consideration / دفعة مقدمة',unitCode:'PCE',quantity:'1',unitPrice:s.net,category:'S',rate:s.rate}]},storedTotals:{net:s.net,vat:s.vat,total:s.gross}};
   const generated=AdvanceUBL.generateAdvance(input,identity),result={...generated,validation:validate(generated.xml),invoiceHash:invoiceHash(generated.xml)};
   if(result.validation.status!=='PASS'||result.calculation.net!==s.net||result.calculation.vat!==s.vat||result.calculation.total!==s.gross)fail('Advance XML or exact source totals failed');
   const id=randomUUID(),xml=Buffer.from(result.xml),snapshot={...input,calculation:result.calculation,recognitionBinding:binding,erpAnchor,taxPoint:s.taxPoint,plannedSupplyDate:s.supplyDate,isolatedTestOnly:true,officialClearanceVerified:false};
   db.exec('INSERT INTO zatca_documents VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,Store.COMPANY,environment,egsId,businessId,number,'386',identity.uuid,identity.icv,identity.pih,result.invoiceHash,now,identity.issueDate,identity.issueTime,JSON.stringify(snapshot),xml.buffer.slice(xml.byteOffset,xml.byteOffset+xml.byteLength),sha(xml),replacesId,null,null,actor);
   db.exec('INSERT INTO zatca_advance_document_bindings VALUES(?,?,?,?,?,?)',id,sourceId,binding.sourceHash,binding.planHash,binding.markerHash,binding.receiptHash);
   db.exec('UPDATE zatca_document_sequences SET icv=?,last_hash=?,updated_at=? WHERE company_id=? AND environment=? AND egs_id=?',identity.icv,result.invoiceHash,now,Store.COMPANY,environment,egsId);
   db.exec("INSERT INTO zatca_document_state VALUES(?,'READY_FOR_CLEARANCE','UNPOSTED','PENDING',?)",id,now);
   db.exec("INSERT INTO zatca_outbox VALUES(?,'DISABLED',0,NULL,?)",id,now);
   db.exec('INSERT INTO zatca_validation_results VALUES(?,?,?,?,?)',randomUUID(),id,'ISOLATED_BOUND_386_XSD_ONLY',JSON.stringify({status:'PASS',officialClearanceVerified:false}),now);
   store.audit(environment,egsId,id,'isolated_bound_386_generated',actor,{sourceId,icv:identity.icv});
   return {id,uuid:identity.uuid,icv:identity.icv,invoiceHash:result.invoiceHash,status:'READY_FOR_CLEARANCE',...flags};
  });
 }

module.exports={issueBoundAdvance};
