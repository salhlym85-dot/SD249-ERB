'use strict';
// An isolated coherent checkpoint is a tested recovery prerequisite, NOT
// authorization to restore production documents or replay official requests.
const {createHash}=require('node:crypto');
const {Buffer}=require('node:buffer');
const {COMPANY,INITIAL_PIH,SCHEMA_VERSION}=require('./zatca-store');
const Receipt=require('./zatca-posting-receipt');
const Returned=require('./zatca-returned-artifact');
const {DOMParser}=require('@xmldom/xmldom'),{NS}=require('./zatca-ubl'),{calculate}=require('./zatca-money');
const fail=m=>{throw Object.assign(Error(m),{code:409,rule:'FISCAL_RECOVERY_CHECKPOINT'});};
const sha=b=>createHash('sha256').update(b).digest('hex');
const buf=v=>Buffer.from(v instanceof ArrayBuffer?new Uint8Array(v):v);
const tables={
 zatca_schema_version:'version',zatca_settings:'company_id,environment',zatca_egs_units:'company_id,environment,egs_id',
 zatca_document_sequences:'company_id,environment,egs_id',zatca_documents:'company_id,environment,egs_id,icv',
 zatca_document_state:'document_id',zatca_submission_attempts:'document_id,attempt_number',
 zatca_validation_results:'document_id,id',zatca_document_artifacts:'document_id,kind',zatca_audit_logs:'company_id,environment,id',
 zatca_outbox:'document_id',zatca_posting_intents:'document_id',zatca_posting_receipts:'document_id',
 zatca_fulfillment_reservations:'document_id',zatca_note_reservations:'document_id',zatca_onboarding_profiles:'company_id,environment,egs_id',zatca_local_pdf_attempts:'document_id,attempt_number',zatca_local_pdf_parts:'document_id,part_number',
 zatca_advance_sources:'id',zatca_advance_reservations:'id',zatca_advance_allocations:'reservation_id,source_id',zatca_advance_reservation_cancellations:'reservation_id',zatca_advance_source_cancellations:'source_id',zatca_advance_recognition_intents:'source_id',zatca_advance_recognition_receipts:'source_id'
};
const expectedStates={READY_FOR_CLEARANCE:'DISABLED',PENDING_CLEARANCE:'QUEUED',SUBMITTING:'CLAIMED',CLEARED:'DONE',REJECTED:'DONE',RETRY_PENDING:'QUEUED',CLEARANCE_UNKNOWN:'RECONCILIATION',OFFICIAL_FALLBACK_PENDING:'RECONCILIATION',REPORTED_UNDER_OFFICIAL_FALLBACK:'DONE'};
const scoped=d=>JSON.stringify([d.company_id,d.environment,d.egs_id]);
const envOK=e=>['sandbox','simulation'].includes(e);
function requireTest(options){if(process.env.NODE_ENV!=='test'||options?.isolatedTest!==true||typeof options?.canonicalHash!=='function')fail('Recovery checkpoint is restricted to isolated tests with verified canonicalization');}
function clean(row){return Object.fromEntries(Object.entries(row).map(([k,v])=>[k,v instanceof Uint8Array||v instanceof ArrayBuffer?{byteLength:buf(v).length,sha256:sha(buf(v))}:v]));}
function digest(rows){const h=createHash('sha256');for(const r of rows)h.update(Receipt.hash(clean(r))+'\n');return {count:rows.length,sha256:h.digest('hex')};}
function inspectSubmitted(d,xml,canonicalHash){
 if(xml.length>2000000||sha(xml)!==d.xml_integrity_hash)fail('Submitted XML or byte hash differs');
 const utf=new TextDecoder('utf-8',{fatal:true}).decode(xml);
 if(/<!\s*(DOCTYPE|ENTITY)\b/i.test(utf)||canonicalHash(utf)!==d.invoice_hash)fail('Submitted XML or canonical invoice hash differs');
 const root=new DOMParser({onError:(_level,m)=>{throw Error(m);}}).parseFromString(utf,'application/xml').documentElement;
 if(root.namespaceURI!==NS.ubl||root.localName!=='Invoice')fail('Invalid submitted invoice root');
 const nodes=(n,ns,local)=>Array.from(n?.childNodes||[]).filter(x=>x.nodeType===1&&x.namespaceURI===ns&&x.localName===local);
 const one=(n,ns,k)=>{const results=nodes(n,ns,k);if(results.length!==1)fail('Missing or ambiguous submitted '+k);return results[0];};
 const val=(n,k)=>one(n,NS.cbc,k).textContent.trim();
 const ref=name=>{const r=nodes(root,NS.cac,'AdditionalDocumentReference').filter(x=>val(x,'ID')===name);if(r.length!==1)fail('Invalid submitted fiscal reference');return r[0];};
 if(val(root,'ID')!==d.business_number||val(root,'UUID')!==d.uuid||val(root,'InvoiceTypeCode')!==d.document_type||val(root,'IssueDate')!==d.issue_date||val(root,'IssueTime')!==d.issue_time||val(ref('ICV'),'UUID')!==String(d.icv)||val(one(ref('PIH'),NS.cac,'Attachment'),'EmbeddedDocumentBinaryObject')!==d.pih)fail('Submitted document identity, counter or previous hash differs');
 const snapshot=JSON.parse(d.snapshot_json),calc=calculate(snapshot.financial),money=one(root,NS.cac,'LegalMonetaryTotal'),vat=nodes(root,NS.cac,'TaxTotal').filter(x=>nodes(x,NS.cac,'TaxSubtotal').length);
 if(Receipt.hash(calc)!==Receipt.hash(snapshot.calculation)||val(money,'TaxExclusiveAmount')!==calc.net||val(money,'TaxInclusiveAmount')!==calc.total||val(money,'PrepaidAmount')!==calc.prepaid||val(money,'PayableAmount')!==calc.payable||vat.length!==1||val(vat[0],'TaxAmount')!==calc.vat)fail('Submitted XML and immutable fiscal calculation differ');
}
function verifyReserve(row,d,field){
 if(!d||sha(row.plan_json)!==row.plan_hash)fail('Immutable reservation digest differs');
 const p=JSON.parse(row.plan_json),snap=JSON.parse(d.snapshot_json),{integrityHash,...body}=p;
 const verification=field==='fulfillmentReservationHash'?sha(JSON.stringify(body)):Receipt.hash(body);
 if(verification!==integrityHash||snap[field]!==p.integrityHash||row.company_id!==d.company_id||row.environment!==d.environment)fail('Fiscal reservation scope or immutable fingerprint differs');
}
function unique(rows,field,why){const m=new Map();for(const r of rows){if(!r[field]||m.has(r[field]))fail(why);m.set(r[field],r);}return m;}
function inspectInside(db,erp,canonicalHash){
 if(!erp?.data||!Number.isSafeInteger(erp.meta?.rev)||erp.meta.rev<1)fail('Exact persisted ERP revision required');
 if(db.one('SELECT COUNT(*) AS n FROM zatca_certificates').n!==0)fail('Certificate-backed backups require the protected credential recovery service; no certificate handles may be copied in this local exercise');
 const schema=db.one('SELECT MAX(version) AS version FROM zatca_schema_version')?.version;
 if(schema!==SCHEMA_VERSION)fail('Fiscal database schema differs');
 require('./zatca-local-stock-return').verifyLinks({db},erp.data,erp.meta.rev);
 require('./zatca-advance-reservation').verify({db},erp);
 require('./zatca-local-advance-recognition').verify({db},erp);
 const t={};for(const [table,order] of Object.entries(tables))t[table]=db.rows('SELECT * FROM '+table+' ORDER BY '+order);
 if(t.zatca_settings.some(x=>x.company_id!==COMPANY||x.production_enabled!==0)||t.zatca_egs_units.some(x=>!envOK(x.environment)||x.company_id!==COMPANY))fail('Live or foreign company state cannot enter a local recovery checkpoint');
 const seqs=new Map(t.zatca_document_sequences.map(s=>[scoped(s),s])),tips=new Map(),docById=unique(t.zatca_documents,'id','Duplicate fiscal document');
 const stateById=unique(t.zatca_document_state,'document_id','Duplicate fiscal state'),outById=unique(t.zatca_outbox,'document_id','Duplicate fiscal outbox');
 const intents=unique(t.zatca_posting_intents,'document_id','Duplicate posting intent'),receipts=unique(t.zatca_posting_receipts,'document_id','Duplicate posting receipt'),markers=unique(Receipt.rows(erp.data),'documentId','Duplicate ERP fiscal marker');
 // Every sequence must have a registered EGS; an EGS with no documents has the documented first PIH.
 if(seqs.size!==t.zatca_egs_units.length||t.zatca_egs_units.some(e=>!seqs.has(scoped(e))))fail('EGS or sequence scope differs');
 const reportedSynthetic=new Set(t.zatca_validation_results.filter(v=>v.validator==='SYNTHETIC_REPORTING_TEST_ONLY'&&JSON.parse(v.result_json).officialReportingVerified===false).map(v=>v.document_id));
 const attempts=new Map(),artifacts=new Map(),uuid=new Set(),synthetic=new Set(t.zatca_validation_results.filter(v=>v.validator==='SYNTHETIC_CONTRACT_TEST_ONLY'&&JSON.parse(v.result_json).officialClearanceVerified===false).map(v=>v.document_id));
 const append=(m,k,v)=>{if(!m.has(k))m.set(k,[]);m.get(k).push(v);};
 for(const a of t.zatca_submission_attempts)append(attempts,a.document_id,a);
 for(const a of t.zatca_document_artifacts){
  if(!docById.has(a.document_id)||sha(buf(a.bytes))!==a.integrity_hash)fail('Fiscal artifact bytes differ from stored digest');
  append(artifacts,a.document_id,a);
 }
 for(const d of t.zatca_documents){
  if(d.company_id!==COMPANY||!envOK(d.environment)||uuid.has(d.uuid))fail('Duplicate or foreign fiscal document');uuid.add(d.uuid);
  const s=scoped(d),tip=tips.get(s)||{icv:0,last_hash:INITIAL_PIH};
  if(!seqs.has(s)||d.icv!==tip.icv+1||d.pih!==tip.last_hash)fail('Fiscal hash chain or counter gap detected');
  inspectSubmitted(d,buf(d.submitted_xml),canonicalHash);
  tips.set(s,{icv:d.icv,last_hash:d.invoice_hash});
  const state=stateById.get(d.id),job=outById.get(d.id),a=attempts.get(d.id)||[],files=artifacts.get(d.id)||[];
  if(!state||!job||expectedStates[state.status]!==job.state&&!(state.status==='OFFICIAL_FALLBACK_PENDING'&&job.state==='CLAIMED')||job.attempts!==a.length||a.some((item,i)=>item.attempt_number!==i+1))fail('Fiscal lifecycle/outbox or attempt count differs');
  const last=a.at(-1),lastOutcomes={SUBMITTING:'STARTED',CLEARED:'CLEARED',REJECTED:'REJECTED',RETRY_PENDING:'RETRY_PENDING',CLEARANCE_UNKNOWN:'UNKNOWN',REPORTED_UNDER_OFFICIAL_FALLBACK:'REPORTED'};
  if(lastOutcomes[state.status]&&last?.outcome!==lastOutcomes[state.status]||['READY_FOR_CLEARANCE','PENDING_CLEARANCE'].includes(state.status)&&a.length||a.some((x,i)=>x.outcome==='STARTED'?(i!==a.length-1||x.finished_at!==null):!x.finished_at))fail('Fiscal state lacks matching last attempt');
  const fallback=a.find(x=>x.outcome==='OFFICIAL_FALLBACK'&&JSON.parse(x.response_json||'{}').httpStatus===303);
  if(state.status==='OFFICIAL_FALLBACK_PENDING'&&(!fallback||(job.state==='CLAIMED'?last?.outcome!=='STARTED':!['OFFICIAL_FALLBACK','RETRY_PENDING'].includes(last?.outcome))))fail('Fallback claim lacks explicit 303 or matching attempt');
  if(fallback&&state.status==='CLEARED')fail('Fallback reporting cannot become ordinary clearance');
  if(state.status==='REPORTED_UNDER_OFFICIAL_FALLBACK'){
   const result=JSON.parse(last.response_json||'{}');
   if(!fallback||fallback.attempt_number>=last.attempt_number||result.route!=='REPORTING'||![200,202].includes(result.httpStatus)||result.testOnly!==true||!reportedSynthetic.has(d.id)||files.some(x=>['CLEARED_XML','RETURNED_QR','PDF_A3'].includes(x.kind)))fail('Reported local fallback lacks 303 and reporting evidence or contains false clearance artifacts');
  }

  if(state.status==='CLEARED'){
   const by=new Map(files.map(x=>[x.kind,x]));
   if(!by.has('CLEARED_XML')||!by.has('RETURNED_QR')||!by.has('OFFICIAL_RESPONSE'))fail('Cleared document lacks complete preserved artifacts');
   const result=Returned.inspect(buf(by.get('CLEARED_XML').bytes),d,canonicalHash);
   if(!buf(by.get('RETURNED_QR').bytes).equals(Buffer.from(result.qrPayload,'utf8')))fail('Stored QR differs from cleared XML');
   if(!synthetic.has(d.id))fail('Cleared test result lacks explicit synthetic evidence');
  }
  const pdfAttempts=t.zatca_local_pdf_attempts.filter(x=>x.document_id===d.id),pdfRows=files.filter(x=>x.kind==='PDF_A3'),verified=pdfAttempts.filter(x=>x.outcome==='VERIFIED_LOCAL'),parts=t.zatca_local_pdf_parts.filter(x=>x.document_id===d.id);
  if(pdfAttempts.length){
   const clear=files.find(x=>x.kind==='CLEARED_XML');
   if(!clear||state.status!=='CLEARED'||pdfAttempts.some((x,i)=>x.attempt_number!==i+1||x.mode!=='LOCAL_TEST_ONLY'||x.xml_hash!==clear.integrity_hash)||verified.length>1||verified.length&&verified[0]!==pdfAttempts.at(-1))fail('Local PDF attempt scope or sequence differs');
  }
  if(pdfRows.length||(!verified.length&&parts.length))fail('Official or orphan local PDF artifact');
  if(verified.length){
   const v=verified[0],e=JSON.parse(v.validation_json),digest=createHash('sha256');let size=0;
   for(const [idx,p] of parts.entries()){const bytes=buf(p.bytes);if(p.part_number!==idx+1||!bytes.length||bytes.length>65536||sha(bytes)!==p.integrity_hash)fail('Local PDF part integrity differs');digest.update(bytes);size+=bytes.length;}
   if(!parts.length||e.partCount!==parts.length||e.byteCount!==size||digest.digest('hex')!==v.pdf_hash||e.status!=='LOCAL_PDFA3_VERIFIED_NOT_DELIVERABLE'||e.officialClearanceVerified!==false||e.pdfSha256!==v.pdf_hash||e.xmlSha256!==v.xml_hash||e.failedChecks!==0)fail('Local PDF artifact evidence differs');
  }
  if(d.replaces_id){const p=docById.get(d.replaces_id);if(!p||scoped(p)!==s||p.business_id!==d.business_id||p.document_type!==d.document_type||p.icv>=d.icv||stateById.get(p.id)?.status!=='REJECTED')fail('Corrected rejection history differs');}
  if(d.original_id){const o=docById.get(d.original_id);if(!o||o.company_id!==d.company_id||o.environment!==d.environment||o.document_type!=='388'||stateById.get(o.id)?.status!=='CLEARED')fail('Correction original history differs');}
  const intent=intents.get(d.id),r=receipts.get(d.id),m=markers.get(d.id);
  if(intent&&Receipt.hash(JSON.parse(intent.payload_json))!==intent.plan_hash)fail('Posting intent digest differs');
  if(state.accounting_state==='POSTED'){
   if(state.status!=='CLEARED'||!intent||!r||!m||r.plan_hash!==intent.plan_hash||m.planHash!==r.plan_hash||r.erp_rev!==intent.expected_rev+1||m.erpRevision!==r.erp_rev||m.invoiceId!==intent.invoice_id||m.journalId!==intent.journal_id||m.invoiceHash!==r.invoice_hash||m.journalHash!==r.journal_hash||(m.relatedHash||'')!==r.related_hash||erp.meta.rev<r.erp_rev)fail('Fiscal/accounting durable receipt differs');
   Receipt.confirmLinked(erp.data,m);
  }else if(r||m)fail('Accounting recovery required before checkpoint: ERP marker and fiscal receipt/state are inconsistent');
 }
 if([...t.zatca_local_pdf_attempts,...t.zatca_local_pdf_parts].some(a=>!docById.has(a.document_id)))fail('Orphan local PDF attempt');
 if(stateById.size!==docById.size||outById.size!==docById.size||[...attempts.keys()].some(id=>!docById.has(id))||[...intents.keys()].some(id=>!docById.has(id))||[...markers.keys()].some(id=>!docById.has(id))||[...receipts.keys()].some(id=>!docById.has(id)))fail('Orphan fiscal state, attempt or accounting marker');
 for(const [scope,s] of seqs){const expected=tips.get(scope)||{icv:0,last_hash:INITIAL_PIH};if(s.icv!==expected.icv||s.last_hash!==expected.last_hash)fail('Persisted fiscal sequence tip differs');}
 for(const r of t.zatca_fulfillment_reservations){if(r.source_revision>erp.meta.rev)fail('Reservation belongs to a newer ERP revision');verifyReserve(r,docById.get(r.document_id),'fulfillmentReservationHash');}
 for(const r of t.zatca_note_reservations){if(r.source_revision>erp.meta.rev||docById.get(r.document_id)?.original_id!==r.original_id)fail('Correction reservation origin/revision differs');verifyReserve(r,docById.get(r.document_id),'noteAccountingPlanHash');}
 for(const r of t.zatca_onboarding_profiles){const p=JSON.parse(r.profile_json);if(!seqs.has(scoped(r))||sha(r.profile_json)!==r.profile_hash||p.environment!==r.environment||p.officialOnboardingVerified!==false||r.erp_revision>erp.meta.rev)fail('Saved local profile integrity or revision differs');}
 const schemaRows=db.rows("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name LIKE 'zatca_%' ORDER BY type,name");
 return {format:'SUMOU_LOCAL_FISCAL_CHECKPOINT_V1',company:COMPANY,schema,erpRevision:erp.meta.rev,erpHash:Receipt.hash(erp.data),schemaDigest:digest(schemaRows),tableDigests:Object.fromEntries(Object.entries(t).map(([k,v])=>[k,digest(v)])),sequences:t.zatca_document_sequences.map(x=>({environment:x.environment,egsId:x.egs_id,icv:x.icv,hash:x.last_hash})),requiresReconciliation:t.zatca_document_state.filter(x=>['SUBMITTING','CLEARANCE_UNKNOWN','OFFICIAL_FALLBACK_PENDING'].includes(x.status)).length,officialClearanceVerified:false,productionRecoveryEnabled:false};
}
function checkpoint(store,erp,options){
 requireTest(options);const value=store.db.tx(()=>inspectInside(store.db,erp,options.canonicalHash));return {...value,anchor:Receipt.hash(value)};
}
function assertRestored(store,erp,trustedAnchor,options){
 requireTest(options);
 if(typeof trustedAnchor!=='string'||!/^[a-f0-9]{64}$/.test(trustedAnchor))fail('Trusted independent latest checkpoint required; a backup cannot authorize itself');
 const result=checkpoint(store,erp,options);
 if(result.anchor!==trustedAnchor)fail('Restored fiscal/ERP checkpoint differs from trusted latest anchor; do not issue or replay');
 return result;
}
module.exports={checkpoint,assertRestored,allowedBackupTables:Object.freeze([...Object.keys(tables),'zatca_certificates'])};
