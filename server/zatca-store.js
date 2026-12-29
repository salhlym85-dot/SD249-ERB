'use strict';
// Additive fiscal store, independent of the legacy ERP snapshot and its hash
// chain. Both execution environments provide the same synchronous SQL adapter.
// Phase 2 transmission stays disabled; no caller can create a production CSID
// or clearance through this foundation.
const {createHash,randomUUID}=require('node:crypto');
const {Buffer}=require('node:buffer');
const {calculate,decimal,rounded}=require('./zatca-money');
const ENVIRONMENTS=Object.freeze(['sandbox','simulation','production']);
const COMPANY='sumou-company-v1',INITIAL_PIH='NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==';
const UUID4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const envCheck="CHECK(environment IN ('sandbox','simulation','production'))";
const SCHEMA_VERSION=11;
const DDL=[
 "CREATE TABLE IF NOT EXISTS zatca_schema_version (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)",
 `CREATE TABLE IF NOT EXISTS zatca_settings(company_id TEXT NOT NULL, environment TEXT NOT NULL ${envCheck}, production_enabled INTEGER NOT NULL DEFAULT 0 CHECK(production_enabled=0),created_at TEXT NOT NULL, PRIMARY KEY(company_id,environment))`,
 `CREATE TABLE IF NOT EXISTS zatca_egs_units(company_id TEXT NOT NULL,environment TEXT NOT NULL ${envCheck},egs_id TEXT NOT NULL,serial TEXT NOT NULL,capability TEXT NOT NULL CHECK(capability='STANDARD'),status TEXT NOT NULL CHECK(status IN ('LOCAL_REGISTERED','DISABLED')),created_at TEXT NOT NULL,created_by TEXT NOT NULL,PRIMARY KEY(company_id,environment,egs_id),UNIQUE(company_id,environment,serial),FOREIGN KEY(company_id,environment) REFERENCES zatca_settings(company_id,environment))`,
 `CREATE TABLE IF NOT EXISTS zatca_certificates(id TEXT PRIMARY KEY,company_id TEXT NOT NULL,environment TEXT NOT NULL ${envCheck},egs_id TEXT NOT NULL,certificate_kind TEXT NOT NULL CHECK(certificate_kind IN ('COMPLIANCE','PRODUCTION')),certificate_fingerprint TEXT NOT NULL,key_handle TEXT NOT NULL,credential_handle TEXT NOT NULL,not_before TEXT NOT NULL,not_after TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,FOREIGN KEY(company_id,environment,egs_id) REFERENCES zatca_egs_units(company_id,environment,egs_id))`,
 `CREATE TABLE IF NOT EXISTS zatca_document_sequences(company_id TEXT NOT NULL,environment TEXT NOT NULL ${envCheck},egs_id TEXT NOT NULL,icv INTEGER NOT NULL CHECK(icv>=0),last_hash TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(company_id,environment,egs_id),FOREIGN KEY(company_id,environment,egs_id) REFERENCES zatca_egs_units(company_id,environment,egs_id))`,
 `CREATE TABLE IF NOT EXISTS zatca_documents(id TEXT PRIMARY KEY,company_id TEXT NOT NULL,environment TEXT NOT NULL ${envCheck},egs_id TEXT NOT NULL,business_id TEXT NOT NULL,business_number TEXT NOT NULL,document_type TEXT NOT NULL CHECK(document_type IN ('388','381','383')),uuid TEXT NOT NULL UNIQUE,icv INTEGER NOT NULL CHECK(icv>0),pih TEXT NOT NULL,invoice_hash TEXT NOT NULL,issued_at TEXT NOT NULL,issue_date TEXT NOT NULL,issue_time TEXT NOT NULL,snapshot_json TEXT NOT NULL,submitted_xml BLOB NOT NULL,xml_integrity_hash TEXT NOT NULL,replaces_id TEXT,original_id TEXT,accounting_ref TEXT,created_by TEXT NOT NULL,UNIQUE(company_id,environment,egs_id,icv),FOREIGN KEY(company_id,environment,egs_id) REFERENCES zatca_egs_units(company_id,environment,egs_id),FOREIGN KEY(replaces_id) REFERENCES zatca_documents(id),FOREIGN KEY(original_id) REFERENCES zatca_documents(id))`,
 "CREATE INDEX IF NOT EXISTS zatca_business_document ON zatca_documents(company_id,environment,business_id,document_type)",
 "CREATE TABLE IF NOT EXISTS zatca_document_state(document_id TEXT PRIMARY KEY,status TEXT NOT NULL CHECK(status IN ('READY_FOR_CLEARANCE','PENDING_CLEARANCE','SUBMITTING','CLEARED','REJECTED','RETRY_PENDING','CLEARANCE_UNKNOWN','OFFICIAL_FALLBACK_PENDING','REPORTED_UNDER_OFFICIAL_FALLBACK')),accounting_state TEXT NOT NULL CHECK(accounting_state IN ('UNPOSTED','POSTED','FAILED')),artifact_state TEXT NOT NULL CHECK(artifact_state IN ('PENDING','READY','FAILED')),updated_at TEXT NOT NULL,FOREIGN KEY(document_id) REFERENCES zatca_documents(id))",
 "CREATE TABLE IF NOT EXISTS zatca_submission_attempts(id TEXT PRIMARY KEY,document_id TEXT NOT NULL,attempt_number INTEGER NOT NULL CHECK(attempt_number>0),started_at TEXT NOT NULL,finished_at TEXT,correlation_id TEXT NOT NULL,outcome TEXT NOT NULL CHECK(outcome IN ('STARTED','CLEARED','REJECTED','UNKNOWN','RETRY_PENDING','OFFICIAL_FALLBACK','REPORTED')),response_json TEXT,UNIQUE(document_id,attempt_number),FOREIGN KEY(document_id) REFERENCES zatca_documents(id))",
 "CREATE TABLE IF NOT EXISTS zatca_validation_results(id TEXT PRIMARY KEY,document_id TEXT NOT NULL,validator TEXT NOT NULL,result_json TEXT NOT NULL,created_at TEXT NOT NULL,FOREIGN KEY(document_id) REFERENCES zatca_documents(id))",
 "CREATE TABLE IF NOT EXISTS zatca_document_artifacts(id TEXT PRIMARY KEY,document_id TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('CLEARED_XML','RETURNED_QR','PDF_A3','OFFICIAL_RESPONSE')),bytes BLOB NOT NULL,integrity_hash TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(document_id,kind),FOREIGN KEY(document_id) REFERENCES zatca_documents(id))",
 "CREATE TABLE IF NOT EXISTS zatca_audit_logs(id TEXT PRIMARY KEY,company_id TEXT NOT NULL,environment TEXT NOT NULL,egs_id TEXT,document_id TEXT,action TEXT NOT NULL,actor TEXT NOT NULL,at TEXT NOT NULL,detail_json TEXT NOT NULL,FOREIGN KEY(document_id) REFERENCES zatca_documents(id))",
 "CREATE INDEX IF NOT EXISTS zatca_audit_document ON zatca_audit_logs(document_id,at)",
 "CREATE TABLE IF NOT EXISTS zatca_outbox(document_id TEXT PRIMARY KEY,state TEXT NOT NULL CHECK(state IN ('DISABLED','QUEUED','CLAIMED','DONE','RECONCILIATION')),attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0),not_before TEXT,updated_at TEXT NOT NULL,FOREIGN KEY(document_id) REFERENCES zatca_documents(id))",
 "CREATE INDEX IF NOT EXISTS zatca_outbox_due ON zatca_outbox(state,not_before)"
];
const IMMUTABLE=['zatca_schema_version','zatca_documents','zatca_document_artifacts','zatca_validation_results','zatca_audit_logs'];
const text=(v,n)=>typeof v==='string'&&v.trim()&&v.length<=n?v.trim():'';
const stamp=()=>new Date().toISOString();
// Stored metadata dates are not proof of certificate trust or CSID validity.
// Use the same server-controlled observation for summary and page rows.
const certificateWindowSql="CASE WHEN strftime('%Y-%m-%dT%H:%M:%fZ',not_before) IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',not_after) IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',not_before)<>not_before OR strftime('%Y-%m-%dT%H:%M:%fZ',not_after)<>not_after OR not_after<=not_before THEN 'INVALID_DATES' WHEN not_before>? THEN 'NOT_YET_VALID' WHEN not_after<=? THEN 'EXPIRED' WHEN not_after<=? THEN 'EXPIRING_WITHIN_30_DAYS' ELSE 'WITHIN_STORED_DATES' END";
const certificateWindowParams=now=>[now,now,new Date(Date.parse(now)+30*86400000).toISOString()];

const issue=(message,code=422)=>Object.assign(Error(message),{code});
const hashBytes=b=>createHash('sha256').update(b).digest('hex');
const bytes=v=>{if(typeof v==='string')return new TextEncoder().encode(v);if(v instanceof Uint8Array)return v;if(v instanceof ArrayBuffer)return new Uint8Array(v);throw issue('Exact XML bytes are required');};
const blob=v=>v.buffer.slice(v.byteOffset,v.byteOffset+v.byteLength);
const invoiceHash=h=>typeof h==='string'&&/^[A-Za-z0-9+/]{43}=$/.test(h)&&Buffer.from(h,'base64').length===32&&Buffer.from(h,'base64').toString('base64')===h;
function scope(environment){if(!ENVIRONMENTS.includes(environment))throw issue('Unknown ZATCA environment');return [COMPANY,environment];}
function actor(x){const a=text(x,100);if(!a)throw issue('Authenticated actor required',403);return a;}
// Local standard correction guard. This is conservative business protection,
// not a claim that every ZATCA correction scenario is mapped. Uncertain and
// pending credit notes reserve their amounts until an explicit rejection.
function correctionBreakdown(snapshot){
 if(!snapshot?.financial||!snapshot.calculation)throw issue('Verified fiscal calculation required for a correction');
 const c=calculate(snapshot.financial);if(JSON.stringify(c)!==JSON.stringify(snapshot.calculation))throw issue('Correction calculation differs from immutable financial source');
 if(rounded(decimal(c.total,'total',2))<=0n)throw issue('A fiscal correction must have a positive amount');
 const values=new Map();
 for(const b of c.breakdown){
  const k=b.category+'|'+b.rate+'|'+b.reasonCode;
  values.set(k,{net:rounded(decimal(b.taxable,'taxable',2)),vat:rounded(decimal(b.vat,'vat',2))});
 }
 return values;
}
function fiscalPartyIdentity(p){
 if(!p||typeof p!=='object')throw issue('Immutable correction party identity required');
 return [p.country||'',p.vatNo||'',p.idScheme||'',p.idNumber||''].map(x=>String(x).trim()).join('|');
}

class FiscalStore{
 constructor(db){this.db=db;this.migrate();}
 migrate(){
  this.db.tx(()=>{
   this.db.exec(DDL[0]);const current=this.db.one('SELECT MAX(version) AS version FROM zatca_schema_version')?.version||0;
   if(current>SCHEMA_VERSION)throw issue('Fiscal schema is newer than the application',503);
   if(current<1){
    for(const sql of DDL.slice(1))this.db.exec(sql);
    for(const table of IMMUTABLE)for(const op of ['UPDATE','DELETE'])this.db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_no_${op.toLowerCase()} BEFORE ${op} ON ${table} BEGIN SELECT RAISE(ABORT,'Immutable fiscal record'); END`);
    this.db.exec("CREATE TRIGGER IF NOT EXISTS zatca_attempt_no_delete BEFORE DELETE ON zatca_submission_attempts BEGIN SELECT RAISE(ABORT,'Submission history cannot be deleted'); END");
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_attempt_finish BEFORE UPDATE ON zatca_submission_attempts WHEN OLD.outcome<>'STARTED' OR NEW.outcome='STARTED' OR NEW.finished_at IS NULL OR NEW.id<>OLD.id OR NEW.document_id<>OLD.document_id OR NEW.attempt_number<>OLD.attempt_number OR NEW.started_at<>OLD.started_at OR NEW.correlation_id<>OLD.correlation_id BEGIN SELECT RAISE(ABORT,'Invalid submission attempt transition'); END`);
    this.db.exec("CREATE TRIGGER IF NOT EXISTS zatca_state_no_delete BEFORE DELETE ON zatca_document_state BEGIN SELECT RAISE(ABORT,'Fiscal state cannot be deleted'); END");
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_state_transition BEFORE UPDATE OF status ON zatca_document_state WHEN NEW.status<>OLD.status AND NOT ((OLD.status='READY_FOR_CLEARANCE' AND NEW.status='PENDING_CLEARANCE') OR (OLD.status IN ('PENDING_CLEARANCE','RETRY_PENDING') AND NEW.status='SUBMITTING') OR (OLD.status='SUBMITTING' AND NEW.status IN ('CLEARED','REJECTED','CLEARANCE_UNKNOWN','RETRY_PENDING','OFFICIAL_FALLBACK_PENDING')) OR (OLD.status='CLEARANCE_UNKNOWN' AND NEW.status IN ('CLEARED','REJECTED','RETRY_PENDING')) OR (OLD.status='OFFICIAL_FALLBACK_PENDING' AND NEW.status IN ('REPORTED_UNDER_OFFICIAL_FALLBACK','CLEARANCE_UNKNOWN'))) BEGIN SELECT RAISE(ABORT,'Invalid clearance transition'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_cleared_evidence BEFORE UPDATE OF status ON zatca_document_state WHEN NEW.status='CLEARED' AND OLD.status<>'CLEARED' AND (NOT EXISTS(SELECT 1 FROM zatca_document_artifacts a WHERE a.document_id=NEW.document_id AND a.kind='CLEARED_XML') OR NOT EXISTS(SELECT 1 FROM zatca_submission_attempts a WHERE a.document_id=NEW.document_id AND a.outcome='CLEARED' AND a.finished_at IS NOT NULL)) BEGIN SELECT RAISE(ABORT,'Authoritative cleared XML and response required'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_rejected_evidence BEFORE UPDATE OF status ON zatca_document_state WHEN NEW.status='REJECTED' AND OLD.status<>'REJECTED' AND NOT EXISTS(SELECT 1 FROM zatca_submission_attempts a WHERE a.document_id=NEW.document_id AND a.outcome='REJECTED' AND a.finished_at IS NOT NULL) BEGIN SELECT RAISE(ABORT,'Authoritative rejected response required'); END`);
    this.db.exec("CREATE TRIGGER IF NOT EXISTS zatca_sequence_no_delete BEFORE DELETE ON zatca_document_sequences BEGIN SELECT RAISE(ABORT,'Fiscal counter cannot be reset'); END");
    // Exactly one new document must already exist in the same transaction.
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_sequence_advance BEFORE UPDATE ON zatca_document_sequences WHEN NEW.company_id<>OLD.company_id OR NEW.environment<>OLD.environment OR NEW.egs_id<>OLD.egs_id OR NEW.icv<>OLD.icv+1 OR NOT EXISTS(SELECT 1 FROM zatca_documents d WHERE d.company_id=OLD.company_id AND d.environment=OLD.environment AND d.egs_id=OLD.egs_id AND d.icv=NEW.icv AND d.pih=OLD.last_hash AND d.invoice_hash=NEW.last_hash) BEGIN SELECT RAISE(ABORT,'Invalid fiscal counter advancement'); END`);
    this.db.exec("CREATE TRIGGER IF NOT EXISTS zatca_document_chain BEFORE INSERT ON zatca_documents WHEN NOT EXISTS(SELECT 1 FROM zatca_document_sequences s WHERE s.company_id=NEW.company_id AND s.environment=NEW.environment AND s.egs_id=NEW.egs_id AND NEW.icv=s.icv+1 AND NEW.pih=s.last_hash) BEGIN SELECT RAISE(ABORT,'Invalid fiscal hash chain'); END");
    for(const env of ENVIRONMENTS)this.db.exec('INSERT OR IGNORE INTO zatca_settings VALUES(?,?,0,?)',COMPANY,env,stamp());
    this.db.exec('INSERT INTO zatca_schema_version VALUES(?,?)',1,stamp());
   }
   if(current<2){
    // Harden identity and initial status even when SQL is used below the API.
    // No previous fiscal record is rewritten by this additive migration.
    for(const table of ['zatca_egs_units','zatca_certificates','zatca_document_sequences','zatca_documents']){
     this.db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_production_insert_v2 BEFORE INSERT ON ${table} WHEN NEW.environment='production' BEGIN SELECT RAISE(ABORT,'Production fiscal operations disabled'); END`);
     this.db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_production_update_v2 BEFORE UPDATE ON ${table} WHEN NEW.environment='production' OR OLD.environment='production' BEGIN SELECT RAISE(ABORT,'Production fiscal operations disabled'); END`);
    }
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_state_initial_v2 BEFORE INSERT ON zatca_document_state WHEN NEW.status<>'READY_FOR_CLEARANCE' OR NEW.accounting_state<>'UNPOSTED' OR NEW.artifact_state<>'PENDING' BEGIN SELECT RAISE(ABORT,'Invalid initial fiscal state'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_state_identity_v2 BEFORE UPDATE ON zatca_document_state WHEN NEW.document_id<>OLD.document_id BEGIN SELECT RAISE(ABORT,'Fiscal state identity immutable'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_outbox_initial_v2 BEFORE INSERT ON zatca_outbox WHEN NEW.state<>'DISABLED' OR NEW.attempts<>0 OR NEW.not_before IS NOT NULL BEGIN SELECT RAISE(ABORT,'Invalid initial submission job'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_outbox_identity_v2 BEFORE UPDATE ON zatca_outbox WHEN NEW.document_id<>OLD.document_id OR NEW.attempts<OLD.attempts OR NEW.attempts>OLD.attempts+1 BEGIN SELECT RAISE(ABORT,'Invalid submission job identity/count'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_outbox_no_delete_v2 BEFORE DELETE ON zatca_outbox BEGIN SELECT RAISE(ABORT,'Submission job cannot be deleted'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_attempt_initial_v2 BEFORE INSERT ON zatca_submission_attempts WHEN NEW.outcome<>'STARTED' OR NEW.finished_at IS NOT NULL OR NEW.response_json IS NOT NULL OR NOT EXISTS(SELECT 1 FROM zatca_outbox o WHERE o.document_id=NEW.document_id AND NEW.attempt_number=o.attempts+1 AND o.state IN ('QUEUED','RECONCILIATION')) BEGIN SELECT RAISE(ABORT,'Invalid initial submission attempt'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_sequence_initial_v2 BEFORE INSERT ON zatca_document_sequences WHEN NEW.icv<>0 OR NEW.last_hash<>'${INITIAL_PIH}' BEGIN SELECT RAISE(ABORT,'Invalid initial fiscal counter'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_egs_identity_v2 BEFORE UPDATE ON zatca_egs_units WHEN NEW.company_id<>OLD.company_id OR NEW.environment<>OLD.environment OR NEW.egs_id<>OLD.egs_id OR NEW.serial<>OLD.serial OR NEW.capability<>OLD.capability OR NEW.created_at<>OLD.created_at OR NEW.created_by<>OLD.created_by BEGIN SELECT RAISE(ABORT,'EGS fiscal identity immutable'); END`);
    this.db.exec('INSERT INTO zatca_schema_version VALUES(?,?)',2,stamp());
   }
   if(current<3){
    // Immutable work intent and receipt are distinct; a crash between stores
    // cannot claim a posted accounting state without the verified receipt.
    // The only permitted mode is an explicitly isolated local exercise.
    this.db.exec(`CREATE TABLE IF NOT EXISTS zatca_posting_intents(document_id TEXT PRIMARY KEY,mode TEXT NOT NULL CHECK(mode='LOCAL_TEST_ONLY'),plan_hash TEXT NOT NULL,expected_rev INTEGER NOT NULL CHECK(expected_rev>0),invoice_id TEXT NOT NULL UNIQUE,journal_id TEXT NOT NULL UNIQUE,payload_json TEXT NOT NULL,created_at TEXT NOT NULL,FOREIGN KEY(document_id) REFERENCES zatca_documents(id))`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS zatca_posting_receipts(document_id TEXT PRIMARY KEY,mode TEXT NOT NULL CHECK(mode='LOCAL_TEST_ONLY'),plan_hash TEXT NOT NULL,erp_rev INTEGER NOT NULL CHECK(erp_rev>0),invoice_hash TEXT NOT NULL,journal_hash TEXT NOT NULL,created_at TEXT NOT NULL,FOREIGN KEY(document_id) REFERENCES zatca_posting_intents(document_id))`);
    for(const table of ['zatca_posting_intents','zatca_posting_receipts'])for(const op of ['UPDATE','DELETE'])this.db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_no_${op.toLowerCase()} BEFORE ${op} ON ${table} BEGIN SELECT RAISE(ABORT,'Posting intent/receipt immutable'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_posting_intent_scope_v3 BEFORE INSERT ON zatca_posting_intents WHEN NOT EXISTS(SELECT 1 FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id WHERE d.id=NEW.document_id AND d.environment IN ('sandbox','simulation') AND d.document_type='388' AND s.status='CLEARED' AND s.accounting_state='UNPOSTED') BEGIN SELECT RAISE(ABORT,'Local test posting intent requires a cleared test invoice'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_posting_receipt_scope_v3 BEFORE INSERT ON zatca_posting_receipts WHEN NOT EXISTS(SELECT 1 FROM zatca_posting_intents i WHERE i.document_id=NEW.document_id AND i.mode=NEW.mode AND i.plan_hash=NEW.plan_hash AND i.expected_rev+1=NEW.erp_rev) BEGIN SELECT RAISE(ABORT,'Posting receipt does not match the durable intent'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_posting_state_v3 BEFORE UPDATE OF accounting_state ON zatca_document_state WHEN (NEW.accounting_state='POSTED' AND NOT EXISTS(SELECT 1 FROM zatca_posting_receipts r WHERE r.document_id=NEW.document_id)) OR (OLD.accounting_state='POSTED' AND NEW.accounting_state<>'POSTED') BEGIN SELECT RAISE(ABORT,'Verified posting receipt required; posted state immutable'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_artifact_state_v3 BEFORE UPDATE OF artifact_state ON zatca_document_state WHEN NEW.artifact_state='READY' AND OLD.artifact_state<>'READY' BEGIN SELECT RAISE(ABORT,'Final artifact readiness not enabled'); END`);
    this.db.exec('INSERT INTO zatca_schema_version VALUES(?,?)',3,stamp());
   }
   if(current<4){
    // Order/evidence claims belong to the immutable fiscal version, not a
    // browser draft. Active claims are derived from lifecycle state.
    this.db.exec(`CREATE TABLE IF NOT EXISTS zatca_fulfillment_reservations(document_id TEXT PRIMARY KEY,company_id TEXT NOT NULL,environment TEXT NOT NULL ${envCheck},order_id TEXT NOT NULL,source_revision INTEGER NOT NULL CHECK(source_revision>=0),plan_hash TEXT NOT NULL,plan_json TEXT NOT NULL,created_at TEXT NOT NULL,FOREIGN KEY(document_id) REFERENCES zatca_documents(id))`);
    this.db.exec('CREATE INDEX IF NOT EXISTS zatca_fulfillment_order ON zatca_fulfillment_reservations(company_id,environment,order_id)');
    for(const op of ['UPDATE','DELETE'])this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_fulfillment_reservations_no_${op.toLowerCase()} BEFORE ${op} ON zatca_fulfillment_reservations BEGIN SELECT RAISE(ABORT,'Immutable fulfillment reservation'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_fulfillment_scope_v4 BEFORE INSERT ON zatca_fulfillment_reservations WHEN NOT EXISTS(SELECT 1 FROM zatca_documents d WHERE d.id=NEW.document_id AND d.company_id=NEW.company_id AND d.environment=NEW.environment AND d.environment IN ('sandbox','simulation') AND d.document_type='388') BEGIN SELECT RAISE(ABORT,'Local fulfillment reservation scope differs'); END`);
    this.db.exec("ALTER TABLE zatca_posting_receipts ADD COLUMN related_hash TEXT NOT NULL DEFAULT ''");
    this.db.exec('INSERT INTO zatca_schema_version VALUES(?,?)',4,stamp());
   }
   if(current<5){
    this.db.exec(`CREATE TABLE IF NOT EXISTS zatca_note_reservations(document_id TEXT PRIMARY KEY,original_id TEXT NOT NULL,company_id TEXT NOT NULL,environment TEXT NOT NULL ${envCheck},source_revision INTEGER NOT NULL CHECK(source_revision>0),plan_hash TEXT NOT NULL,plan_json TEXT NOT NULL,created_at TEXT NOT NULL,FOREIGN KEY(document_id) REFERENCES zatca_documents(id),FOREIGN KEY(original_id) REFERENCES zatca_documents(id))`);
    this.db.exec('CREATE INDEX IF NOT EXISTS zatca_note_original ON zatca_note_reservations(company_id,environment,original_id)');
    for(const op of ['UPDATE','DELETE'])this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_note_reservations_no_${op.toLowerCase()} BEFORE ${op} ON zatca_note_reservations BEGIN SELECT RAISE(ABORT,'Immutable correction reservation'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_note_scope_v5 BEFORE INSERT ON zatca_note_reservations WHEN NOT EXISTS(SELECT 1 FROM zatca_documents d JOIN zatca_documents o ON o.id=d.original_id JOIN zatca_document_state s ON s.document_id=o.id WHERE d.id=NEW.document_id AND o.id=NEW.original_id AND d.company_id=NEW.company_id AND o.company_id=NEW.company_id AND d.environment=NEW.environment AND o.environment=NEW.environment AND d.environment IN ('sandbox','simulation') AND d.document_type IN ('381','383') AND o.document_type='388' AND s.status='CLEARED' AND s.accounting_state='POSTED') BEGIN SELECT RAISE(ABORT,'Local correction reservation scope differs'); END`);
    this.db.exec('INSERT INTO zatca_schema_version VALUES(?,?)',5,stamp());
   }
   if(current<6){
    // Permit ONLY isolated note intent recovery when its immutable correction
    // reservation exists. This never opens any public posting or live route.
    this.db.exec('DROP TRIGGER IF EXISTS zatca_posting_intent_scope_v3');
    this.db.exec(`CREATE TRIGGER zatca_posting_intent_scope_v6 BEFORE INSERT ON zatca_posting_intents WHEN NOT EXISTS(SELECT 1 FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id WHERE d.id=NEW.document_id AND d.environment IN ('sandbox','simulation') AND s.status='CLEARED' AND s.accounting_state='UNPOSTED' AND (d.document_type='388' OR (d.document_type IN ('381','383') AND EXISTS(SELECT 1 FROM zatca_note_reservations r WHERE r.document_id=d.id)))) BEGIN SELECT RAISE(ABORT,'Local test posting intent requires a cleared test invoice or bound correction'); END`);
    this.db.exec('INSERT INTO zatca_schema_version VALUES(?,?)',6,stamp());
   }
   if(current<7){
    this.db.exec(`CREATE TABLE IF NOT EXISTS zatca_onboarding_profiles(company_id TEXT NOT NULL,environment TEXT NOT NULL ${envCheck},egs_id TEXT NOT NULL,erp_revision INTEGER NOT NULL CHECK(erp_revision>0),profile_hash TEXT NOT NULL,profile_json TEXT NOT NULL,created_at TEXT NOT NULL,created_by TEXT NOT NULL,PRIMARY KEY(company_id,environment,egs_id),FOREIGN KEY(company_id,environment,egs_id) REFERENCES zatca_egs_units(company_id,environment,egs_id))`);
    for(const op of ['UPDATE','DELETE'])this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_onboarding_profiles_no_${op.toLowerCase()} BEFORE ${op} ON zatca_onboarding_profiles BEGIN SELECT RAISE(ABORT,'Immutable local EGS profile'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_onboarding_profile_scope_v7 BEFORE INSERT ON zatca_onboarding_profiles WHEN NEW.environment NOT IN ('sandbox','simulation') OR NOT EXISTS(SELECT 1 FROM zatca_egs_units e JOIN zatca_document_sequences s ON s.company_id=e.company_id AND s.environment=e.environment AND s.egs_id=e.egs_id WHERE e.company_id=NEW.company_id AND e.environment=NEW.environment AND e.egs_id=NEW.egs_id AND e.status='LOCAL_REGISTERED' AND s.icv=0) BEGIN SELECT RAISE(ABORT,'Local draft EGS profile only'); END`);
    this.db.exec('INSERT INTO zatca_schema_version VALUES(?,?)',7,stamp());
   }
   if(current<8){
    // Local validated artifact attempts are append-only. Do not transition
    // the final artifact_state to READY; official trust/delivery is blocked.
    this.db.exec(`CREATE TABLE IF NOT EXISTS zatca_local_pdf_attempts(document_id TEXT NOT NULL,attempt_number INTEGER NOT NULL CHECK(attempt_number>0),mode TEXT NOT NULL CHECK(mode='LOCAL_TEST_ONLY'),outcome TEXT NOT NULL CHECK(outcome IN ('FAILED','VERIFIED_LOCAL')),xml_hash TEXT NOT NULL,pdf_hash TEXT,validation_json TEXT NOT NULL,created_at TEXT NOT NULL,created_by TEXT NOT NULL,PRIMARY KEY(document_id,attempt_number),FOREIGN KEY(document_id) REFERENCES zatca_documents(id),CHECK((outcome='FAILED' AND pdf_hash IS NULL) OR (outcome='VERIFIED_LOCAL' AND pdf_hash IS NOT NULL)))`);
    for(const op of ['UPDATE','DELETE'])this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_local_pdf_attempts_no_${op.toLowerCase()} BEFORE ${op} ON zatca_local_pdf_attempts BEGIN SELECT RAISE(ABORT,'Immutable local PDF attempt'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_local_pdf_attempt_scope_v8 BEFORE INSERT ON zatca_local_pdf_attempts WHEN NEW.attempt_number<>(SELECT COALESCE(MAX(attempt_number),0)+1 FROM zatca_local_pdf_attempts WHERE document_id=NEW.document_id) OR EXISTS(SELECT 1 FROM zatca_local_pdf_attempts WHERE document_id=NEW.document_id AND outcome='VERIFIED_LOCAL') OR NOT EXISTS(SELECT 1 FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id JOIN zatca_document_artifacts a ON a.document_id=d.id AND a.kind='CLEARED_XML' WHERE d.id=NEW.document_id AND d.environment IN ('sandbox','simulation') AND s.status='CLEARED' AND a.integrity_hash=NEW.xml_hash AND EXISTS(SELECT 1 FROM zatca_validation_results v WHERE v.document_id=d.id AND v.validator='SYNTHETIC_CONTRACT_TEST_ONLY')) BEGIN SELECT RAISE(ABORT,'Invalid local PDF attempt scope or sequence'); END`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS zatca_local_pdf_parts(document_id TEXT NOT NULL,part_number INTEGER NOT NULL CHECK(part_number>0),bytes BLOB NOT NULL CHECK(length(bytes)>0 AND length(bytes)<=65536),integrity_hash TEXT NOT NULL,PRIMARY KEY(document_id,part_number),FOREIGN KEY(document_id) REFERENCES zatca_documents(id))`);
    for(const op of ['UPDATE','DELETE'])this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_local_pdf_parts_no_${op.toLowerCase()} BEFORE ${op} ON zatca_local_pdf_parts BEGIN SELECT RAISE(ABORT,'Immutable local PDF part'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_local_pdf_part_scope_v8 BEFORE INSERT ON zatca_local_pdf_parts WHEN NEW.part_number<>(SELECT COALESCE(MAX(part_number),0)+1 FROM zatca_local_pdf_parts WHERE document_id=NEW.document_id) OR NOT EXISTS(SELECT 1 FROM zatca_local_pdf_attempts a WHERE a.document_id=NEW.document_id AND a.outcome='VERIFIED_LOCAL' AND NEW.part_number<=json_extract(a.validation_json,'$.partCount')) BEGIN SELECT RAISE(ABORT,'Invalid local PDF part scope or sequence'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_local_pdf_artifact_scope_v8 BEFORE INSERT ON zatca_document_artifacts WHEN NEW.kind='PDF_A3' BEGIN SELECT RAISE(ABORT,'Official PDF artifact remains disabled; local evidence is separate'); END`);
    this.db.exec('INSERT INTO zatca_schema_version VALUES(?,?)',8,stamp());
   }
   if(current<9){
    // Documented 303 exception only, still isolated in application code.
    // Replace the transition trigger without rewriting any fiscal rows.
    this.db.exec('DROP TRIGGER IF EXISTS zatca_state_transition');
    this.db.exec(`CREATE TRIGGER zatca_state_transition BEFORE UPDATE OF status ON zatca_document_state WHEN NEW.status<>OLD.status AND NOT ((OLD.status='READY_FOR_CLEARANCE' AND NEW.status='PENDING_CLEARANCE') OR (OLD.status IN ('PENDING_CLEARANCE','RETRY_PENDING') AND NEW.status='SUBMITTING') OR (OLD.status='SUBMITTING' AND NEW.status IN ('CLEARED','REJECTED','CLEARANCE_UNKNOWN','RETRY_PENDING','OFFICIAL_FALLBACK_PENDING')) OR (OLD.status='CLEARANCE_UNKNOWN' AND NEW.status IN ('CLEARED','REJECTED','RETRY_PENDING','OFFICIAL_FALLBACK_PENDING','REPORTED_UNDER_OFFICIAL_FALLBACK')) OR (OLD.status='OFFICIAL_FALLBACK_PENDING' AND NEW.status IN ('REPORTED_UNDER_OFFICIAL_FALLBACK','CLEARANCE_UNKNOWN','REJECTED'))) BEGIN SELECT RAISE(ABORT,'Invalid clearance transition'); END`);
    const prior303="EXISTS(SELECT 1 FROM zatca_submission_attempts a WHERE a.document_id=NEW.document_id AND a.outcome='OFFICIAL_FALLBACK' AND a.finished_at IS NOT NULL AND json_extract(a.response_json,'$.httpStatus')=303)";
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_fallback_evidence_v9 BEFORE UPDATE OF status ON zatca_document_state WHEN NEW.status<>OLD.status AND ((NEW.status IN ('OFFICIAL_FALLBACK_PENDING','REPORTED_UNDER_OFFICIAL_FALLBACK') AND NOT ${prior303}) OR (OLD.status='CLEARANCE_UNKNOWN' AND NEW.status IN ('CLEARED','RETRY_PENDING') AND ${prior303}) OR (NEW.status='REPORTED_UNDER_OFFICIAL_FALLBACK' AND NOT EXISTS(SELECT 1 FROM zatca_submission_attempts a WHERE a.document_id=NEW.document_id AND a.outcome='REPORTED' AND a.finished_at IS NOT NULL AND json_extract(a.response_json,'$.route')='REPORTING' AND json_extract(a.response_json,'$.httpStatus') IN (200,202)))) BEGIN SELECT RAISE(ABORT,'Explicit 303 and reporting lifecycle evidence required'); END`);
    // Require the last, not merely any older, attempt to authorize a
    // reporting transition after an uncertain result; prevent SQL-only
    // reclassification of the documented 303 branch.
    const lastAttempt=(outcome,route='REPORTING')=>`EXISTS(SELECT 1 FROM zatca_submission_attempts a WHERE a.document_id=NEW.document_id AND a.attempt_number=(SELECT MAX(b.attempt_number) FROM zatca_submission_attempts b WHERE b.document_id=NEW.document_id) AND a.outcome='${outcome}' AND a.finished_at IS NOT NULL AND json_extract(a.response_json,'$.route')='${route}')`;
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_fallback_latest_attempt_v9 BEFORE UPDATE OF status ON zatca_document_state WHEN NEW.status<>OLD.status AND ((OLD.status='CLEARANCE_UNKNOWN' AND NEW.status='OFFICIAL_FALLBACK_PENDING' AND NOT ${lastAttempt('RETRY_PENDING')}) OR (NEW.status='REPORTED_UNDER_OFFICIAL_FALLBACK' AND NOT ${lastAttempt('REPORTED')}) OR (NEW.status='REJECTED' AND ${prior303} AND NOT ${lastAttempt('REJECTED')})) BEGIN SELECT RAISE(ABORT,'Latest explicit reporting attempt required'); END`);
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS zatca_reported_synthetic_v9 BEFORE UPDATE OF status ON zatca_document_state WHEN NEW.status='REPORTED_UNDER_OFFICIAL_FALLBACK' AND NEW.status<>OLD.status AND NOT EXISTS(SELECT 1 FROM zatca_validation_results v WHERE v.document_id=NEW.document_id AND v.validator='SYNTHETIC_REPORTING_TEST_ONLY' AND json_extract(v.result_json,'$.officialReportingVerified')=0) BEGIN SELECT RAISE(ABORT,'Isolated local reporting evidence required; live reporting disabled'); END`);
    this.db.exec('INSERT INTO zatca_schema_version VALUES(?,?)',9,stamp());
   }
   if(current<10){
    // Additive planning tables only: no canonical document type change,
    // no ICV, actual 386 document or accounting posting.
    require('./zatca-advance-schema').migrate(this.db);
    require('./zatca-sql-immutability').migrate(this.db);
    this.db.exec('INSERT INTO zatca_schema_version VALUES(?,?)',10,stamp());
   }
   if(current<11){
    require('./zatca-advance-recognition-schema').migrate(this.db);
    this.db.exec('INSERT INTO zatca_schema_version VALUES(?,?)',11,stamp());
   }

  });
 }
 audit(env,egs,doc,action,who,detail={}){
  this.db.exec('INSERT INTO zatca_audit_logs VALUES(?,?,?,?,?,?,?,?,?)',randomUUID(),COMPANY,env,egs||null,doc||null,action,actor(who),stamp(),JSON.stringify(detail));
 }
 registerUnit({environment,egsId,serial},who){
  const [company,env]=scope(environment);who=actor(who);if(env==='production')throw issue('Production onboarding is disabled',409);
  egsId=text(egsId,100);serial=text(serial,200);if(!egsId||!serial)throw issue('EGS identifier and serial required');
  return this.db.tx(()=>this.registerUnitInside(company,env,egsId,serial,who));
 }
 registerUnitInside(company,env,egsId,serial,who){
   const old=this.db.one('SELECT * FROM zatca_egs_units WHERE company_id=? AND environment=? AND egs_id=?',company,env,egsId);
   if(old){if(old.serial!==serial)throw issue('EGS serial cannot be reassigned',409);return old;}
   if(this.db.one('SELECT egs_id FROM zatca_egs_units WHERE company_id=? AND environment=? AND serial=?',company,env,serial))throw issue('EGS serial already assigned in this environment',409);
   const at=stamp();this.db.exec('INSERT INTO zatca_egs_units VALUES(?,?,?,?,?,?,?,?)',company,env,egsId,serial,'STANDARD','LOCAL_REGISTERED',at,who);
   this.db.exec('INSERT INTO zatca_document_sequences VALUES(?,?,?,?,?,?)',company,env,egsId,0,INITIAL_PIH,at);
   this.audit(env,egsId,null,'local_egs_registered',who,{capability:'STANDARD'});
   return this.db.one('SELECT * FROM zatca_egs_units WHERE company_id=? AND environment=? AND egs_id=?',company,env,egsId);
 }
 saveLocalProfile(data,input,revision,who){
  who=actor(who);
  const allowed=['environment','commonName','manufacturer','model','serial','organizationalUnit','location','industry','baseRev'];
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!allowed.includes(k)))throw issue('Only local business profile fields are accepted; no credentials or secrets',400);
  if(!Number.isSafeInteger(revision)||revision<1||input.baseRev!==revision)throw issue('Company profile changed; validate the saved revision again',409);
  const prepared=require('./zatca-onboarding-profile').prepareSavedCompany(data,input),result=prepared.output;
  if(result.errors.length)return result;
  const [company,env]=scope(prepared.environment);if(env==='production')throw issue('Production onboarding is disabled',409);
  const egsId=text(prepared.record.commonName,100),serial=text(prepared.egsSerial,200);
  if(!egsId||!serial)throw issue('Local identifier or serial exceeds storage limits',422);
  const profile={business:prepared.record,seller:prepared.seller,environment:env,capability:'STANDARD',officialOnboardingVerified:false};
  const json=JSON.stringify(profile),digest=hashBytes(json);
  return this.db.tx(()=>{
   const old=this.db.one('SELECT * FROM zatca_onboarding_profiles WHERE company_id=? AND environment=? AND egs_id=?',company,env,egsId);
   if(old){
    if(old.profile_hash!==digest||hashBytes(old.profile_json)!==old.profile_hash)throw issue('Saved EGS identity is immutable; do not replace a profile or reset its counter',409);
    return {...result,status:'LOCAL_PROFILE_SAVED_NOT_ONBOARDED',unitId:egsId,environment:env,alreadySaved:true};
   }
   const unit=this.registerUnitInside(company,env,egsId,serial,who);
   if(unit.status!=='LOCAL_REGISTERED'||this.sequence(env,egsId).icv!==0)throw issue('Existing fiscal unit requires formal reconciliation before profile binding',409);
   this.db.exec('INSERT INTO zatca_onboarding_profiles VALUES(?,?,?,?,?,?,?,?)',company,env,egsId,revision,digest,json,stamp(),who);
   this.audit(env,egsId,null,'local_egs_profile_saved',who,{erpRevision:revision,officialOnboardingVerified:false});
   return {...result,status:'LOCAL_PROFILE_SAVED_NOT_ONBOARDED',unitId:egsId,environment:env,alreadySaved:false};
  });
 }
 sequence(environment,egsId){
  const [company,env]=scope(environment),s=this.db.one('SELECT icv,last_hash FROM zatca_document_sequences WHERE company_id=? AND environment=? AND egs_id=?',company,env,egsId);
  if(!s)throw issue('No persistent sequence exists for this EGS',409);return {icv:s.icv,pih:s.last_hash};
 }
 activeFulfillmentReservations(environment,orderId){
  const [c,e]=scope(environment);if(!text(orderId,200))throw issue('Order identifier required');
  return this.db.rows("SELECT r.plan_json,r.plan_hash FROM zatca_fulfillment_reservations r JOIN zatca_document_state s ON s.document_id=r.document_id WHERE r.company_id=? AND r.environment=? AND r.order_id=? AND s.status<>'REJECTED' AND s.accounting_state<>'POSTED' ORDER BY r.document_id",c,e,orderId).map(row=>{
   if(hashBytes(row.plan_json)!==row.plan_hash)throw issue('Fulfillment reservation integrity differs',503);
   return JSON.parse(row.plan_json);
  });
 }
 activeStockReservations(environment){
  const [c,e]=scope(environment);
  return this.db.rows("SELECT r.plan_json,r.plan_hash FROM zatca_fulfillment_reservations r JOIN zatca_document_state s ON s.document_id=r.document_id WHERE r.company_id=? AND r.environment=? AND s.status<>'REJECTED' AND s.accounting_state<>'POSTED' ORDER BY r.document_id",c,e).flatMap(row=>{
   if(hashBytes(row.plan_json)!==row.plan_hash)throw issue('Stock reservation integrity differs',503);
   const p=JSON.parse(row.plan_json);return Array.isArray(p.stockPlans)?p.stockPlans:[];
  });
 }
 // Accept only a prepared, validated fiscal envelope. External operations
 // never take place inside this transaction. An optimistic sequence check
 // prevents a lost race; the caller must regenerate before retrying.
 commitGenerated(input,who,linkedReservation=null){
  const [company,env]=scope(input.environment);who=actor(who);if(env==='production')throw issue('Production fiscal issuance is disabled',409);
  const egs=text(input.egsId,100),business=text(input.businessId,200),number=text(input.businessNumber,200),kind=String(input.documentType);
  const expected=input.expectedCounter,hash=input.invoiceHash,pih=input.pih,uuid=input.uuid;
  if(!egs||!business||!number||!['388','381','383'].includes(kind)||!Number.isSafeInteger(expected)||expected<0||!UUID4.test(uuid||'')||!invoiceHash(hash)||!text(pih,100))throw issue('Invalid fiscal envelope');
  const issueAt=new Date(input.issuedAt);if(!Number.isFinite(+issueAt)||issueAt.toISOString()!==input.issuedAt||Math.abs(Date.now()-+issueAt)>60000)throw issue('Invalid system issuance timestamp');
  const local=new Date(+issueAt+3*3600e3).toISOString();if(input.issueDate!==local.slice(0,10)||input.issueTime!==local.slice(11,19))throw issue('Issuance date/time must use Saudi Arabia time');
  let snapshot=JSON.stringify(input.snapshot);if(!snapshot||snapshot.length>1000000||!input.snapshot||typeof input.snapshot!=='object'||Array.isArray(input.snapshot))throw issue('Immutable fiscal snapshot required');
  const xml=bytes(input.xml);if(!xml.length||xml.length>2000000)throw issue('Invalid XML artifact size');
  // The store does not represent a local check as official SDK validation.
  // It persists the caller's verified validator results as immutable evidence.
  if(!Array.isArray(input.validations)||!input.validations.length||input.validations.some(v=>v.status!=='PASS'||!text(v.validator,100)))throw issue('Successful local validation evidence required');
  return this.db.tx(()=>{
   if(kind==='388'&&this.db.one('SELECT a.id FROM zatca_advance_sources a LEFT JOIN zatca_advance_source_cancellations c ON c.source_id=a.id WHERE a.company_id=? AND a.draft_id=? AND c.source_id IS NULL LIMIT 1',company,business))throw issue('Unissued advance evidence blocks ordinary fiscal issuance; actual 386/388 workflow required',409);
   const seq=this.sequence(env,egs);
   if(seq.icv!==expected||seq.pih!==pih)throw issue('Fiscal sequence advanced; regenerate with the latest counter and hash',409);
   let reservation=null,noteReservation=null;
   if(linkedReservation!==null&&linkedReservation.note!==true){
    if(process.env.NODE_ENV!=='test'||linkedReservation?.isolatedTest!==true||kind!=='388'||!Number.isSafeInteger(linkedReservation.revision)||linkedReservation.revision<0)throw issue('Isolated linked-order reservation only',403);
    const {prepare}=require('./zatca-erp-preflight'),Fulfillment=require('./zatca-fulfillment-candidate'),Receipt=require('./zatca-posting-receipt');
    const sourceKind=linkedReservation.kind||'so';if(!['so','direct'].includes(sourceKind))throw issue('Invalid reservation source');
    const prepared=prepare(linkedReservation.data,sourceKind,business,linkedReservation.revision);
    if(!prepared.snapshot||!prepared.source)throw issue('Saved fiscal order draft not valid');
    for(const k of ['buyer','seller','financial','flags','supplyDate','supplyEndDate'])if(Receipt.hash({v:input.snapshot[k]})!==Receipt.hash({v:prepared.snapshot[k]}))throw issue('Fiscal reservation source differs from generated XML');
    // Compute claims under the same SQLite transaction as the UUID/ICV. Two
    // EGS units cannot reserve the same order/evidence concurrently.
    const reserved=sourceKind==='so'?this.activeFulfillmentReservations(env,prepared.source.orderId):[];
    reservation=Fulfillment.plan(linkedReservation.data,sourceKind,business,linkedReservation.revision,{reserved,stockReserved:this.activeStockReservations(env)});
    if(reservation.status!=='LOCAL_FULFILLMENT_CANDIDATE'||reservation.newStockIssueRequired&&!reservation.stockPlans?.length)throw issue('Validated isolated stock/evidence reservation required');
    snapshot=JSON.stringify({...input.snapshot,fulfillmentReservationHash:reservation.integrityHash});if(snapshot.length>1000000)throw issue('Fiscal snapshot exceeds limit');
   }
   const unit=this.db.one('SELECT status FROM zatca_egs_units WHERE company_id=? AND environment=? AND egs_id=?',company,env,egs);
   if(unit?.status!=='LOCAL_REGISTERED')throw issue('EGS is unavailable',409);
   const prior=this.db.rows('SELECT d.id,d.egs_id,s.status FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id WHERE d.company_id=? AND d.environment=? AND d.business_id=? AND d.document_type=? ORDER BY d.icv DESC',company,env,business,kind);
   if(prior.some(x=>x.status!=='REJECTED'))throw issue('This business document already has a fiscal version',409);
   if(prior.length&&(prior[0].id!==input.replacesId||prior.some(x=>x.egs_id!==egs)||prior[0].status!=='REJECTED'))throw issue('A corrected rejection requires its preceding rejected reference',409);
   if(!prior.length&&input.replacesId)throw issue('There is no rejected document to replace');
   if(kind!=='388'){
    const original=this.db.one('SELECT d.id,d.document_type,d.business_number,d.snapshot_json,s.status FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id WHERE d.id=? AND d.company_id=? AND d.environment=?',input.originalId||'',company,env);
    if(!original||original.document_type!=='388'||original.status!=='CLEARED')throw issue('A cleared original standard invoice is required for a correction',409);
    const oldSnapshot=JSON.parse(original.snapshot_json),note=input.snapshot;
    if(note.originalNumber!==original.business_number||!text(note.correctionReason,2000))throw issue('Correction reason and exact original invoice number required');
    if(fiscalPartyIdentity(note.buyer)!==fiscalPartyIdentity(oldSnapshot.buyer)||fiscalPartyIdentity(note.seller)!==fiscalPartyIdentity(oldSnapshot.seller))throw issue('Correction fiscal parties must match the original invoice');
    const remaining=correctionBreakdown(oldSnapshot),amounts=correctionBreakdown(note);
    for(const key of amounts.keys())if(!remaining.has(key))throw issue('Correction VAT treatment differs from original invoice');
    if(kind==='381'){
     const credits=this.db.rows("SELECT d.snapshot_json FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id WHERE d.original_id=? AND d.company_id=? AND d.environment=? AND d.document_type='381' AND s.status<>'REJECTED'",original.id,company,env);
     for(const previous of credits)for(const [key,used] of correctionBreakdown(JSON.parse(previous.snapshot_json))){
      const bucket=remaining.get(key);if(!bucket)throw issue('Unsupported historical credit-note tax treatment');
      bucket.net-=used.net;bucket.vat-=used.vat;
     }
     for(const [key,amount] of amounts){const left=remaining.get(key);if(amount.net>left.net||amount.vat>left.vat)throw issue('Credit note exceeds unadjusted original taxable amount or VAT',409);}
    }

    if(this.db.one('SELECT document_id FROM zatca_posting_receipts WHERE document_id=?',original.id)&&linkedReservation?.note!==true)throw issue('Posted original requires linked correction reservation');
    if(linkedReservation?.note===true){
     if(process.env.NODE_ENV!=='test'||linkedReservation.isolatedTest!==true||!Number.isSafeInteger(linkedReservation.revision)||linkedReservation.revision<1)throw issue('Isolated correction reservation only',403);
     const Receipt=require('./zatca-posting-receipt'),Note=require('./zatca-note-accounting-plan');
     const posted=this.db.one("SELECT i.invoice_id,r.plan_hash,r.erp_rev,r.invoice_hash,r.journal_hash,r.related_hash FROM zatca_posting_intents i JOIN zatca_posting_receipts r ON r.document_id=i.document_id JOIN zatca_document_state s ON s.document_id=i.document_id WHERE i.document_id=? AND s.accounting_state='POSTED'",original.id);
     const markers=Receipt.rows(linkedReservation.data).filter(x=>x.documentId===original.id);
     if(!posted||markers.length!==1||markers[0].invoiceId!==posted.invoice_id||markers[0].planHash!==posted.plan_hash||markers[0].invoiceHash!==posted.invoice_hash||markers[0].journalHash!==posted.journal_hash||markers[0].erpRevision!==posted.erp_rev||(markers[0].relatedHash||'')!==posted.related_hash||linkedReservation.revision<posted.erp_rev)throw issue('Verified local original accounting receipt required');
     Receipt.confirmLinked(linkedReservation.data,markers[0]);
     const previous=this.db.rows("SELECT d.id,d.snapshot_json,r.plan_json,r.plan_hash FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id LEFT JOIN zatca_note_reservations r ON r.document_id=d.id WHERE d.original_id=? AND d.company_id=? AND d.environment=? AND s.status<>'REJECTED' AND d.document_type IN ('381','383')",original.id,company,env);
     const prior=previous.map(x=>{if(!x.plan_json||hashBytes(x.plan_json)!==x.plan_hash)throw issue('Existing correction requires accounting reconciliation');const p=JSON.parse(x.plan_json);if(p.integrityHash!==JSON.parse(x.snapshot_json).noteAccountingPlanHash)throw issue('Existing correction accounting fingerprint differs');return p;});
     noteReservation=Note.plan(linkedReservation.data,{originalId:posted.invoice_id,originalSnapshot:oldSnapshot,noteSnapshot:note,accountingDate:linkedReservation.accountingDate,allocations:linkedReservation.allocations,prior});
     snapshot=JSON.stringify({...input.snapshot,noteAccountingPlanHash:noteReservation.integrityHash});if(snapshot.length>1000000)throw issue('Fiscal snapshot exceeds limit');
    }
   }else if(input.originalId||linkedReservation?.note===true)throw issue('Unexpected original invoice reference');
   const id=randomUUID(),at=stamp(),icv=expected+1;
   this.db.exec('INSERT INTO zatca_documents VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,company,env,egs,business,number,kind,uuid,icv,pih,hash,input.issuedAt,input.issueDate,input.issueTime,snapshot,blob(xml),hashBytes(xml),input.replacesId||null,input.originalId||null,input.accountingRef||null,who);
   if(reservation){
    const planJson=JSON.stringify(reservation);
    this.db.exec('INSERT INTO zatca_fulfillment_reservations VALUES(?,?,?,?,?,?,?,?)',id,company,env,reservation.orderId,reservation.revision,hashBytes(planJson),planJson,at);
   }
   if(noteReservation){
    const planJson=JSON.stringify(noteReservation);
    this.db.exec('INSERT INTO zatca_note_reservations VALUES(?,?,?,?,?,?,?,?)',id,input.originalId,company,env,linkedReservation.revision,hashBytes(planJson),planJson,at);
   }
   this.db.exec('UPDATE zatca_document_sequences SET icv=?,last_hash=?,updated_at=? WHERE company_id=? AND environment=? AND egs_id=?',icv,hash,at,company,env,egs);
   this.db.exec("INSERT INTO zatca_document_state VALUES(?,'READY_FOR_CLEARANCE','UNPOSTED','PENDING',?)",id,at);
   // Until official onboarding/API is implemented, a durable job exists
   // but is explicitly disabled; no network transmission is scheduled.
   this.db.exec("INSERT INTO zatca_outbox VALUES(?,'DISABLED',0,NULL,?)",id,at);
   for(const v of input.validations)this.db.exec('INSERT INTO zatca_validation_results VALUES(?,?,?,?,?)',randomUUID(),id,v.validator,JSON.stringify(v),at);
   this.audit(env,egs,id,'fiscal_document_generated',who,{uuid,icv});
   return {id,uuid,icv,invoiceHash:hash,status:'READY_FOR_CLEARANCE',transmissionEnabled:false};
  });
 }
 diagnostics(){
  const version=this.db.one('SELECT MAX(version) AS version FROM zatca_schema_version')?.version||0;
  const observedAt=stamp(),certificateParams=certificateWindowParams(observedAt);
  return {schemaVersion:version,productionEnabled:false,transmissionEnabled:false,officialConnectionVerified:false,customerDeliveryEnabled:false,
   observedAt,environments:ENVIRONMENTS.map(environment=>{
    const [c,e]=scope(environment);
    const units=this.db.rows('SELECT u.egs_id AS id,u.serial,u.status,u.capability,p.erp_revision AS profileRevision FROM zatca_egs_units u LEFT JOIN zatca_onboarding_profiles p ON p.company_id=u.company_id AND p.environment=u.environment AND p.egs_id=u.egs_id WHERE u.company_id=? AND u.environment=? ORDER BY u.egs_id',c,e);
    // Aggregate from persisted state, not the paginated history or test results.
    const totals=this.db.one("SELECT COUNT(*) AS documents, COALESCE(SUM(CASE WHEN s.status IN ('READY_FOR_CLEARANCE','PENDING_CLEARANCE','SUBMITTING','RETRY_PENDING','OFFICIAL_FALLBACK_PENDING') THEN 1 ELSE 0 END),0) AS pending, COALESCE(SUM(CASE WHEN s.status='REJECTED' THEN 1 ELSE 0 END),0) AS rejected, COALESCE(SUM(CASE WHEN s.status='CLEARANCE_UNKNOWN' THEN 1 ELSE 0 END),0) AS reconciliation, COALESCE(SUM(CASE WHEN s.status IS NULL THEN 1 ELSE 0 END),0) AS missingState FROM zatca_documents d LEFT JOIN zatca_document_state s ON s.document_id=d.id WHERE d.company_id=? AND d.environment=?",c,e);
    const certificateWindows={INVALID_DATES:0,NOT_YET_VALID:0,EXPIRED:0,EXPIRING_WITHIN_30_DAYS:0,WITHIN_STORED_DATES:0};
    for(const row of this.db.rows('SELECT '+certificateWindowSql+' AS window, COUNT(*) AS n FROM zatca_certificates WHERE company_id=? AND environment=? GROUP BY window',...certificateParams,c,e))certificateWindows[row.window]=Number(row.n);
    const certificateCount=Object.values(certificateWindows).reduce((sum,n)=>sum+n,0);
    const unissuedAdvanceSources=Number(this.db.one('SELECT COUNT(*) AS n FROM zatca_advance_sources s LEFT JOIN zatca_advance_source_cancellations c ON c.source_id=s.id WHERE s.company_id=? AND s.environment=? AND c.source_id IS NULL',c,e).n);
    const unissuedAdvanceReservations=Number(this.db.one('SELECT COUNT(*) AS n FROM zatca_advance_reservations r LEFT JOIN zatca_advance_reservation_cancellations c ON c.reservation_id=r.id WHERE r.company_id=? AND r.environment=? AND c.reservation_id IS NULL',c,e).n);
    const localAdvanceRecognized=Number(this.db.one('SELECT COUNT(*) AS n FROM zatca_advance_recognition_receipts r JOIN zatca_advance_sources s ON s.id=r.source_id WHERE s.company_id=? AND s.environment=?',c,e).n);
    const localAdvanceRecognitionPending=Number(this.db.one('SELECT COUNT(*) AS n FROM zatca_advance_recognition_intents i JOIN zatca_advance_sources s ON s.id=i.source_id LEFT JOIN zatca_advance_recognition_receipts r ON r.source_id=i.source_id WHERE s.company_id=? AND s.environment=? AND r.source_id IS NULL',c,e).n);
    return {environment,units,unissuedAdvanceSources,unissuedAdvanceReservations,localAdvanceRecognized,localAdvanceRecognitionPending,documentCount:Number(totals.documents),pendingCount:Number(totals.pending),rejectedCount:Number(totals.rejected),reconciliationCount:Number(totals.reconciliation),missingStateCount:Number(totals.missingState),certificateCount,certificateWindows,officialCsidVerified:false};
   }),
   readiness:{storage:version===SCHEMA_VERSION?'PASS':'NOT_VERIFIED',sellerBuyerFormats:'IMPLEMENTED_LOCAL',exactCalculation:'IMPLEMENTED_LOCAL',xmlOfficialSdk:'NOT_VERIFIED',credentials:'BLOCKED',apiSpecification:'NOT_VERIFIED',apiClearance:'BLOCKED',accountingPosting:'IMPLEMENTED_LOCAL',advancePlanning:'IMPLEMENTED_LOCAL',advanceTaxRecognition:'IMPLEMENTED_LOCAL',advanceFiscalIssuance:'BLOCKED',pdfA3:'BLOCKED',production:'BLOCKED'}};
 }
 // Read-only administration metadata. Never return raw fiscal XML, QR,
 // snapshots, response bodies, credential handles or key handles here.
 // No local lifecycle outcome represents an actual authority decision.
 history(environment,{page=1,auditPage=page,certificatePage=1,status='ALL'}={}){
  const [c,e]=scope(environment);
  const states=['ALL','READY_FOR_CLEARANCE','PENDING_CLEARANCE','SUBMITTING','CLEARED','REJECTED','RETRY_PENDING','CLEARANCE_UNKNOWN','OFFICIAL_FALLBACK_PENDING','REPORTED_UNDER_OFFICIAL_FALLBACK'];
  if([page,auditPage,certificatePage].some(n=>!Number.isSafeInteger(n)||n<1||n>10000)||!states.includes(status))throw issue('Invalid history filter',400);
  const where='d.company_id=? AND d.environment=?'+(status==='ALL'?'':' AND s.status=?'),bindings=status==='ALL'?[c,e]:[c,e,status];
  const summary=this.db.rows('SELECT s.status,COUNT(*) AS n FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id WHERE d.company_id=? AND d.environment=? GROUP BY s.status',c,e);
  const count=Number(this.db.one('SELECT COUNT(*) AS n FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id WHERE '+where,...bindings).n);
  const documents=this.db.rows('SELECT d.id,d.business_number AS number,d.document_type AS type,d.egs_id AS unitId,d.icv,d.issued_at AS issuedAt,s.status,s.accounting_state AS accountingState,s.artifact_state AS artifactState,s.updated_at AS updatedAt, o.attempts FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id LEFT JOIN zatca_outbox o ON o.document_id=d.id WHERE '+where+' ORDER BY d.issued_at DESC,d.id DESC LIMIT 25 OFFSET ?',...bindings,(page-1)*25);
  const certificateCount=Number(this.db.one('SELECT COUNT(*) AS n FROM zatca_certificates WHERE company_id=? AND environment=?',c,e).n);
  const observedAt=stamp();
  const certificates=this.db.rows('SELECT id,egs_id AS unitId,certificate_kind AS kind,certificate_fingerprint AS fingerprint,not_before AS notBefore,not_after AS notAfter,status, '+certificateWindowSql+' AS storedDateWindow FROM zatca_certificates WHERE company_id=? AND environment=? ORDER BY created_at DESC,id DESC LIMIT 25 OFFSET ?',...certificateWindowParams(observedAt),c,e,(certificatePage-1)*25).map(x=>({...x,officialCsidVerified:false}));
  const auditCount=Number(this.db.one('SELECT COUNT(*) AS n FROM zatca_audit_logs WHERE company_id=? AND environment=?',c,e).n);
  const audits=this.db.rows('SELECT action,actor,at,egs_id AS unitId,document_id AS documentId FROM zatca_audit_logs WHERE company_id=? AND environment=? ORDER BY at DESC,id DESC LIMIT 25 OFFSET ?',c,e,(auditPage-1)*25);
  return {environment,page,pageSize:25,auditPage,auditCount,certificatePage,certificateCount,observedAt,status,count,summary,documents,certificates,audits,officialClearanceVerified:false,transmissionEnabled:false,productionEnabled:false,customerDeliveryEnabled:false};
 }
 // No fiscal artifact is deliverable while official integration is disabled.
 // DO NOT expose this via a legacy invoice's downloadable XML or print route.
 // Local CLEARED is test evidence only. Reaching a future authority-verified
 // production path requires separate implementation and administrator activation.
 customerArtifact(environment,id,kind){
  const [c,e]=scope(environment);
  if(typeof id!=='string'||!id||id.length>100||!['CLEARED_XML','PDF_A3'].includes(kind))throw issue('Invalid fiscal artifact reference',400);
  if(!this.db.one('SELECT d.id FROM zatca_documents d WHERE d.company_id=? AND d.environment=? AND d.id=?',c,e,id))throw issue('Fiscal document not found',404);
  throw issue('Customer delivery disabled until official clearance, trusted artifact validation and activation',409);
 }
 hasDocuments(){return !!this.db.one('SELECT id FROM zatca_documents LIMIT 1');}
 hasAdvancePlans(){
  // Cloudflare Durable Object SQLite limits compound SELECT terms. A single
  // boolean existence query covers every table without a seven-way UNION.
  return !!this.db.one('SELECT 1 AS present WHERE EXISTS(SELECT 1 FROM zatca_advance_sources) OR EXISTS(SELECT 1 FROM zatca_advance_reservations) OR EXISTS(SELECT 1 FROM zatca_advance_allocations) OR EXISTS(SELECT 1 FROM zatca_advance_reservation_cancellations) OR EXISTS(SELECT 1 FROM zatca_advance_source_cancellations) OR EXISTS(SELECT 1 FROM zatca_advance_recognition_intents) OR EXISTS(SELECT 1 FROM zatca_advance_recognition_receipts)');
 }
}
module.exports={FiscalStore,COMPANY,INITIAL_PIH,SCHEMA_VERSION,ENVIRONMENTS};
