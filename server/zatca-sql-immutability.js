'use strict';
// SQLite REPLACE can implicitly delete a row without firing its DELETE
// trigger when recursive_triggers is off. Protect every fiscal identity at
// BEFORE INSERT; existing authorized UPDATE transitions remain unchanged.
const scoped='x.company_id=NEW.company_id AND x.environment=NEW.environment';
const egs=scoped+' AND x.egs_id=NEW.egs_id';
const keys={
 zatca_schema_version:'x.version=NEW.version',
 zatca_settings:scoped,
 zatca_egs_units:scoped+' AND (x.egs_id=NEW.egs_id OR x.serial=NEW.serial)',
 zatca_certificates:'x.id=NEW.id',
 zatca_document_sequences:egs,
 zatca_documents:'x.id=NEW.id OR x.uuid=NEW.uuid OR ('+egs+' AND x.icv=NEW.icv)',
 zatca_document_state:'x.document_id=NEW.document_id',
 zatca_submission_attempts:'x.id=NEW.id OR (x.document_id=NEW.document_id AND x.attempt_number=NEW.attempt_number)',
 zatca_validation_results:'x.id=NEW.id',
 zatca_document_artifacts:'x.id=NEW.id OR (x.document_id=NEW.document_id AND x.kind=NEW.kind)',
 zatca_audit_logs:'x.id=NEW.id',
 zatca_outbox:'x.document_id=NEW.document_id',
 zatca_posting_intents:'x.document_id=NEW.document_id OR x.invoice_id=NEW.invoice_id OR x.journal_id=NEW.journal_id',
 zatca_posting_receipts:'x.document_id=NEW.document_id',
 zatca_fulfillment_reservations:'x.document_id=NEW.document_id',
 zatca_note_reservations:'x.document_id=NEW.document_id',
 zatca_onboarding_profiles:egs,
 zatca_local_pdf_attempts:'x.document_id=NEW.document_id AND x.attempt_number=NEW.attempt_number',
 zatca_local_pdf_parts:'x.document_id=NEW.document_id AND x.part_number=NEW.part_number',
 zatca_advance_sources:'x.id=NEW.id OR ('+scoped+' AND (x.receipt_id=NEW.receipt_id OR x.receipt_journal_id=NEW.receipt_journal_id))',
 zatca_advance_reservations:'x.id=NEW.id OR ('+scoped+' AND x.request_id=NEW.request_id)',
 zatca_advance_allocations:'x.reservation_id=NEW.reservation_id AND x.source_id=NEW.source_id',
 zatca_advance_reservation_cancellations:'x.reservation_id=NEW.reservation_id',
 zatca_advance_source_cancellations:'x.source_id=NEW.source_id'
};
function migrate(db){for(const [table,condition] of Object.entries(keys))db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_no_replace_v10 BEFORE INSERT ON ${table} WHEN EXISTS(SELECT 1 FROM ${table} x WHERE ${condition}) BEGIN SELECT RAISE(ABORT,'Duplicate fiscal identity / replacement prohibited'); END`);}
module.exports={migrate};
