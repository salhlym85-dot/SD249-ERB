'use strict';
// Shared isolated-only canonical advance binding DDL.
function installAdvanceBindingSchema(db){
 if(process.env.NODE_ENV!=='test')throw Error('Isolated advance schema only');
 db.exec("CREATE TABLE zatca_advance_document_bindings(document_id TEXT PRIMARY KEY,source_id TEXT NOT NULL,source_hash TEXT NOT NULL,plan_hash TEXT NOT NULL,marker_hash TEXT NOT NULL,receipt_hash TEXT NOT NULL,FOREIGN KEY(document_id) REFERENCES zatca_documents(id),FOREIGN KEY(source_id) REFERENCES zatca_advance_recognition_receipts(source_id))");
 db.exec('CREATE INDEX zatca_advance_document_bindings_source ON zatca_advance_document_bindings(source_id)');
 for(const op of ['UPDATE','DELETE'])db.exec("CREATE TRIGGER zatca_advance_document_bindings_no_"+op.toLowerCase()+" BEFORE "+op+" ON zatca_advance_document_bindings BEGIN SELECT RAISE(ABORT,'Immutable advance fiscal binding'); END");
 db.exec("CREATE TRIGGER zatca_advance_binding_no_replace BEFORE INSERT ON zatca_advance_document_bindings WHEN EXISTS(SELECT 1 FROM zatca_advance_document_bindings b WHERE b.document_id=NEW.document_id) BEGIN SELECT RAISE(ABORT,'Advance binding replacement prohibited'); END");
 db.exec(`CREATE TRIGGER zatca_advance_binding_scope BEFORE INSERT ON zatca_advance_document_bindings WHEN NOT EXISTS(
 SELECT 1 FROM zatca_documents d JOIN zatca_advance_sources s ON s.id=NEW.source_id JOIN zatca_advance_recognition_intents i ON i.source_id=s.id JOIN zatca_advance_recognition_receipts r ON r.source_id=s.id
 WHERE d.id=NEW.document_id AND d.document_type='386' AND d.company_id=s.company_id AND d.environment=s.environment AND s.source_hash=NEW.source_hash AND i.plan_hash=NEW.plan_hash AND r.marker_hash=NEW.marker_hash AND json_extract(d.snapshot_json,'$.recognitionBinding.receiptHash')=NEW.receipt_hash AND json_extract(d.snapshot_json,'$.recognitionBinding.sourceId')=NEW.source_id
 AND json_extract(d.snapshot_json,'$.recognitionBinding.sourceHash')=NEW.source_hash AND json_extract(d.snapshot_json,'$.recognitionBinding.planHash')=NEW.plan_hash AND json_extract(d.snapshot_json,'$.recognitionBinding.markerHash')=NEW.marker_hash
 AND length(NEW.receipt_hash)=64 AND NEW.receipt_hash NOT GLOB '*[^0-9a-f]*' AND d.business_id='ADV-'||s.id
 AND json_extract(d.snapshot_json,'$.taxPoint')=json_extract(s.source_json,'$.taxPoint')
 AND json_extract(d.snapshot_json,'$.isolatedTestOnly')=1 AND json_extract(d.snapshot_json,'$.officialClearanceVerified')=0
 AND (d.replaces_id IS NULL AND NOT EXISTS(SELECT 1 FROM zatca_advance_document_bindings b WHERE b.source_id=s.id) OR d.replaces_id=(SELECT old.id FROM zatca_advance_document_bindings b JOIN zatca_documents old ON old.id=b.document_id WHERE b.source_id=s.id ORDER BY old.icv DESC LIMIT 1) AND EXISTS(SELECT 1 FROM zatca_documents old JOIN zatca_document_state st ON st.document_id=old.id JOIN zatca_submission_attempts a ON a.document_id=old.id WHERE old.id=d.replaces_id AND old.egs_id=d.egs_id AND st.status='REJECTED' AND a.outcome='REJECTED' AND a.finished_at IS NOT NULL AND json_extract(a.response_json,'$.testOnly')=1))
 AND NOT EXISTS(SELECT 1 FROM zatca_advance_source_cancellations c WHERE c.source_id=s.id)
 AND NOT EXISTS(SELECT 1 FROM zatca_advance_document_bindings b LEFT JOIN zatca_document_state st ON st.document_id=b.document_id WHERE b.source_id=s.id AND COALESCE(st.status,'MISSING')<>'REJECTED')
 ) BEGIN SELECT RAISE(ABORT,'Advance recognition binding scope or active fiscal document differs'); END`);
 db.exec(`CREATE TRIGGER zatca_advance_bound_sequence BEFORE UPDATE ON zatca_document_sequences WHEN EXISTS(SELECT 1 FROM zatca_documents d WHERE d.company_id=NEW.company_id AND d.environment=NEW.environment AND d.egs_id=NEW.egs_id AND d.icv=NEW.icv AND d.document_type='386' AND NOT EXISTS(SELECT 1 FROM zatca_advance_document_bindings b WHERE b.document_id=d.id)) BEGIN SELECT RAISE(ABORT,'Advance fiscal sequence requires recognition binding'); END`);
}
module.exports={installAdvanceBindingSchema};
