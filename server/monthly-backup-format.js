'use strict';
// Shared wire-format inventory and Riyadh calendar; built-ins only.
const DAY=86400000,RIYADH=3*3600000;
const iso=t=>new Date(t).toISOString();
const err=code=>Object.assign(Error(code),{code});
const TABLES=Object.freeze([
 'meta','snapshots','chunks','packed_snapshots','snapshot_attachments','attachment_blobs','daily','year_archives','year_chunks',
 'file_store','file_parts','file_uses','file_years','doc_events','security','users',
 'req_signatures','req_forms','req_routes','req_settlements','req_config','req_files','req_rights',
 'disc_identity','disc_personal','disc_prefs','disc_delivered','disc_mentions','disc_reactions','disc_saved','disc_forwards','disc_groups','disc_members','disc_messages','disc_files','disc_direct','disc_profiles',
 'zatca_schema_version','zatca_settings','zatca_egs_units','zatca_certificates','zatca_document_sequences','zatca_documents','zatca_document_state','zatca_submission_attempts','zatca_validation_results','zatca_document_artifacts','zatca_audit_logs','zatca_outbox','zatca_posting_intents','zatca_posting_receipts','zatca_fulfillment_reservations','zatca_note_reservations','zatca_onboarding_profiles','zatca_local_pdf_attempts','zatca_local_pdf_parts','zatca_advance_sources','zatca_advance_reservations','zatca_advance_allocations','zatca_advance_reservation_cancellations','zatca_advance_source_cancellations','zatca_advance_recognition_intents','zatca_advance_recognition_receipts','zatca_advance_document_bindings','zatca_final_advance_bindings','zatca_final_advance_settlement_intents','zatca_final_advance_settlement_receipts'
]);
function monthEnd(month){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw err('INVALID_MONTH');
 const [year,m]=month.split('-').map(Number);
 if(year<2000||year>9998)throw err('INVALID_MONTH');
 return Date.UTC(year,m,1)-RIYADH;
}
function monthAt(now){return iso(now+RIYADH).slice(0,7);}
function precedingMonth(now){const d=new Date(now+RIYADH);return iso(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-1,1)).slice(0,7);}
module.exports={TABLES,monthEnd,monthAt,precedingMonth,DAY};
