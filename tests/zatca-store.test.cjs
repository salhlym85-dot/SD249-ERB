'use strict';
const assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),{createHash,randomUUID}=require('node:crypto');
const {FiscalStore,COMPANY,INITIAL_PIH}=require('../server/zatca-store');
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON;');
const fix=a=>a.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);
const adapter={exec(q,...p){return db.prepare(q).run(...fix(p))},rows(q,...p){return db.prepare(q).all(...fix(p))},one(q,...p){return db.prepare(q).get(...fix(p))||null},tx(fn){db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v}catch(e){db.exec('ROLLBACK');throw e}}};
const store=new FiscalStore(adapter),actor='test-admin';
const unit=(environment,egsId)=>store.registerUnit({environment,egsId,serial:'TEST-'+egsId},actor);
unit('sandbox','A');unit('simulation','A');unit('sandbox','B');assert.equal(store.sequence('sandbox','A').pih,INITIAL_PIH);assert.equal(store.sequence('simulation','A').icv,0);
assert.throws(()=>unit('production','A'),/disabled/);
const make=(environment,egsId,businessId,seq,other={})=>{const issuedAt=new Date().toISOString(),local=new Date(Date.parse(issuedAt)+10800000).toISOString(),xml='<Invoice>test-only '+businessId+'</Invoice>';return {environment,egsId,businessId,businessNumber:businessId,documentType:'388',uuid:randomUUID(),expectedCounter:seq.icv,pih:seq.pih,invoiceHash:createHash('sha256').update('fixture:'+xml+':'+seq.pih).digest('base64'),issuedAt,issueDate:local.slice(0,10),issueTime:local.slice(11,19),snapshot:{testOnly:true,businessId},xml,validations:[{validator:'synthetic test only',status:'PASS'}],...other};};
(async()=>{
 const first=store.commitGenerated(make('sandbox','A','INV-1',store.sequence('sandbox','A')),actor);assert.equal(first.icv,1);assert.equal(first.transmissionEnabled,false);
 assert.throws(()=>store.commitGenerated(make('sandbox','A','INV-1',store.sequence('sandbox','A')),actor),/already has/);
 assert.throws(()=>store.commitGenerated(make('sandbox','A','UUID-DUP',store.sequence('sandbox','A'),{uuid:first.uuid}),actor),/replacement prohibited/);
 assert.equal(store.sequence('sandbox','A').icv,1,'failed transaction does not consume counter');
 const stale=make('sandbox','A','STALE', {icv:0,pih:INITIAL_PIH});assert.throws(()=>store.commitGenerated(stale,actor),/sequence advanced/);
 assert.throws(()=>adapter.exec('DELETE FROM zatca_documents WHERE id=?',first.id),/Immutable/);
 assert.throws(()=>adapter.exec('UPDATE zatca_documents SET invoice_hash=? WHERE id=?','x',first.id),/Immutable/);
 assert.throws(()=>adapter.exec('DELETE FROM zatca_document_sequences'),/cannot be reset/);
 assert.throws(()=>adapter.exec("UPDATE zatca_document_state SET status='CLEARED' WHERE document_id=?",first.id),/Invalid clearance transition|Authoritative cleared XML/);
 assert.throws(()=>adapter.exec('UPDATE zatca_settings SET production_enabled=1'),/CHECK/);
 assert.throws(()=>adapter.exec("UPDATE zatca_document_state SET accounting_state='POSTED' WHERE document_id=?",first.id),/Verified posting receipt/);
 assert.throws(()=>adapter.exec("UPDATE zatca_document_state SET artifact_state='READY' WHERE document_id=?",first.id),/Final artifact readiness not enabled/);
 // Direct SQL must not bypass the disabled production environment.
 assert.throws(()=>adapter.exec("INSERT INTO zatca_egs_units VALUES(?,?,?,?,?,?,?,?)",COMPANY,'production','P','P','STANDARD','LOCAL_REGISTERED',new Date().toISOString(),actor),/Production fiscal operations disabled/);
 assert.throws(()=>adapter.exec("UPDATE zatca_egs_units SET serial='new-serial' WHERE environment='sandbox' AND egs_id='A'"),/identity immutable/);
 assert.throws(()=>adapter.exec("UPDATE zatca_document_state SET document_id='OTHER' WHERE document_id=?",first.id),/identity immutable/);
 assert.throws(()=>adapter.exec("UPDATE zatca_outbox SET attempts=5 WHERE document_id=?",first.id),/identity\/count/);
 assert.throws(()=>adapter.exec("DELETE FROM zatca_outbox WHERE document_id=?",first.id),/cannot be deleted/);
 assert.throws(()=>adapter.exec("INSERT INTO zatca_submission_attempts VALUES(?,?,?,?,?,?,?,?)",randomUUID(),first.id,1,new Date().toISOString(),new Date().toISOString(),randomUUID(),'CLEARED','{}'),/Invalid initial submission attempt/);
 assert.throws(()=>adapter.exec("INSERT INTO zatca_document_state VALUES(?,'CLEARED','POSTED','READY',?)",randomUUID(),new Date().toISOString()),/Invalid initial fiscal state/);

 assert.throws(()=>store.commitGenerated(make('sandbox','A','BAD-CN',store.sequence('sandbox','A'),{documentType:'381',originalId:first.id}),actor),/cleared original/);
 // 100 requests begin from stale optimistic observations. A losing request
 // must regenerate; no counter is consumed until the successful commit.
 const concurrent=Array.from({length:100},(_,i)=>(async()=>{
  for(;;){const seq=store.sequence('sandbox','A'),envelope=make('sandbox','A','CON-'+i,seq);await new Promise(r=>setImmediate(r));try{return store.commitGenerated(envelope,actor);}catch(e){if(e.code!==409||!/sequence advanced/.test(e.message))throw e;}}
 })());
 const out=await Promise.all(concurrent);assert.equal(new Set(out.map(x=>x.uuid)).size,100);assert.equal(new Set(out.map(x=>x.icv)).size,100);
 const rows=adapter.rows("SELECT * FROM zatca_documents WHERE company_id=? AND environment='sandbox' AND egs_id='A' ORDER BY icv",COMPANY);
 assert.equal(rows.length,101);let prev=INITIAL_PIH;for(const [i,d] of rows.entries()){assert.equal(d.icv,i+1);assert.equal(d.pih,prev);prev=d.invoice_hash;assert.equal(createHash('sha256').update(d.submitted_xml).digest('hex'),d.xml_integrity_hash);}
 const history=store.history('sandbox'),secondPage=store.history('sandbox',{page:2});
 assert.equal(history.count,101);assert.equal(history.documents.length,25);assert.equal(secondPage.documents.length,25);
 assert.equal(new Set([...history.documents,...secondPage.documents].map(d=>d.id)).size,50);
 assert.equal(history.customerDeliveryEnabled,false);assert.equal(history.officialClearanceVerified,false);
 assert.equal(history.summary.find(x=>x.status==='READY_FOR_CLEARANCE').n,101);
 assert.equal(store.history('simulation').count,0);assert.equal(store.history('production').count,0);
 assert.ok(history.documents.every(d=>!('submitted_xml'in d)&&!('snapshot_json'in d)&&!('uuid'in d)));
 assert.ok(history.audits.every(a=>!('detail_json'in a)));
 assert.equal(store.history('sandbox',{status:'REJECTED'}).count,0);
 // No documents match REJECTED, but audit history remains independently reachable.
 const auditSecond=store.history('sandbox',{page:1,auditPage:2,status:'REJECTED'});
 assert.equal(auditSecond.count,0);assert.equal(auditSecond.documents.length,0);assert.equal(auditSecond.auditPage,2);
 assert.equal(auditSecond.auditCount,103);assert.equal(auditSecond.audits.length,25);
 assert.deepEqual(auditSecond.audits,secondPage.audits);
 assert.equal(store.history('simulation').auditCount,1);assert.equal(store.history('production').auditCount,0);
 const currentDate=new Date().toISOString();
 for(let i=0;i<106;i++)adapter.exec('INSERT INTO zatca_certificates VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',randomUUID(),COMPANY,'sandbox','A','COMPLIANCE','synthetic-fingerprint-'+i,'private-handle-'+i,'secret-handle-'+i,currentDate,currentDate,'LOCAL_TEST_ONLY',currentDate);
 const cert=store.history('sandbox',{certificatePage:5,auditPage:2});
 assert.equal(cert.certificateCount,106);assert.equal(cert.certificatePage,5);assert.equal(cert.certificates.length,6);
 assert.ok(cert.certificates.every(c=>c.officialCsidVerified===false&&!('key_handle'in c)&&!('credential_handle'in c)));
 assert.equal(store.history('simulation').certificateCount,0);
 const diag=store.diagnostics(),sandbox=diag.environments.find(x=>x.environment==='sandbox');
 assert.equal(sandbox.documentCount,101);assert.equal(sandbox.pendingCount,101);assert.equal(sandbox.certificateCount,106);assert.equal(sandbox.rejectedCount,0);assert.equal(sandbox.reconciliationCount,0);assert.equal(sandbox.missingStateCount,0);
 assert.equal(sandbox.officialCsidVerified,false);assert.equal(diag.officialConnectionVerified,false);assert.equal(diag.customerDeliveryEnabled,false);
 assert.ok(diag.environments.filter(x=>x.environment!=='sandbox').every(x=>x.documentCount===0&&x.pendingCount===0&&x.certificateCount===0));
 assert.doesNotMatch(JSON.stringify(diag),/private-handle|secret-handle|synthetic-fingerprint/);
 assert.equal(diag.readiness.xmlOfficialSdk,'NOT_VERIFIED');assert.equal(diag.readiness.apiSpecification,'NOT_VERIFIED');assert.equal(diag.readiness.apiClearance,'BLOCKED');assert.equal(diag.readiness.production,'BLOCKED');
 assert.deepEqual(sandbox.certificateWindows,{INVALID_DATES:106,NOT_YET_VALID:0,EXPIRED:0,EXPIRING_WITHIN_30_DAYS:0,WITHIN_STORED_DATES:0});
 const dateOffset=d=>new Date(Date.now()+d*86400000).toISOString();
 // These are intentionally synthetic database metadata, not valid certs.
 for(const [idx,start,end] of [[1,dateOffset(-60),dateOffset(-1)],[2,dateOffset(1),dateOffset(90)],[3,dateOffset(-1),dateOffset(7)],[4,dateOffset(-1),dateOffset(90)],[5,'2026-02-30T00:00:00.000Z',dateOffset(90)],[6,dateOffset(2),dateOffset(1)]])
  adapter.exec('INSERT INTO zatca_certificates VALUES(?,?,?,?,?,?,?,?,?,?,?,?)','WINDOW-'+idx,COMPANY,'sandbox','A','COMPLIANCE','synthetic-fingerprint-'+idx,'private-handle-'+idx,'secret-handle-'+idx,start,end,'LOCAL_TEST_ONLY',dateOffset(1));
 const after=store.diagnostics().environments.find(x=>x.environment==='sandbox');
 assert.equal(after.certificateCount,112);assert.deepEqual(after.certificateWindows,{INVALID_DATES:108,NOT_YET_VALID:1,EXPIRED:1,EXPIRING_WITHIN_30_DAYS:1,WITHIN_STORED_DATES:1});
 const recent=store.history('sandbox').certificates.filter(x=>x.id.startsWith('WINDOW-'));
 assert.equal(recent.length,6);assert.equal(recent.find(x=>x.id==='WINDOW-1').storedDateWindow,'EXPIRED');assert.equal(recent.find(x=>x.id==='WINDOW-2').storedDateWindow,'NOT_YET_VALID');assert.equal(recent.find(x=>x.id==='WINDOW-3').storedDateWindow,'EXPIRING_WITHIN_30_DAYS');assert.equal(recent.find(x=>x.id==='WINDOW-4').storedDateWindow,'WITHIN_STORED_DATES');assert.equal(recent.find(x=>x.id==='WINDOW-5').storedDateWindow,'INVALID_DATES');assert.ok(recent.every(x=>x.officialCsidVerified===false));


 assert.throws(()=>store.history('sandbox',{auditPage:0}),/filter/);assert.throws(()=>store.history('sandbox',{certificatePage:1.5}),/filter/);

 assert.throws(()=>store.history('sandbox',{page:0}),/filter/);assert.throws(()=>store.history('sandbox',{status:"' OR 1=1"}),/filter/);
 assert.throws(()=>store.customerArtifact('sandbox',first.id,'CLEARED_XML'),/Customer delivery disabled/);
 assert.throws(()=>store.customerArtifact('simulation',first.id,'CLEARED_XML'),/not found/);
 assert.equal(store.sequence('sandbox','A').pih,prev);assert.equal(store.sequence('sandbox','B').icv,0);assert.equal(store.sequence('simulation','A').icv,0);
 const restored=new FiscalStore(adapter);assert.equal(restored.sequence('sandbox','A').icv,101,'migration is idempotent and does not reset the counter');assert.equal(restored.diagnostics().productionEnabled,false);
 assert.equal(adapter.one("SELECT COUNT(*) AS n FROM zatca_outbox WHERE state='DISABLED'").n,101);
 // Reconstruct a version-1 metadata snapshot only inside the isolated test
 // database, then run the real forward migration and assert no record changed.
 const before=adapter.rows('SELECT id,icv,invoice_hash,xml_integrity_hash FROM zatca_documents ORDER BY icv');
 // Reconstruct v9 only in this populated isolated SQLite fixture. The real
 // additive v10 migration must leave ALL prior fiscal table rows untouched.
 const advanceTables=[...require('../server/zatca-advance-schema').TABLES,'zatca_advance_recognition_intents','zatca_advance_recognition_receipts'];
 const existing=adapter.rows("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'zatca_%' AND name<>'zatca_schema_version' ORDER BY name").map(r=>r.name).filter(n=>!advanceTables.includes(n));
 const v9Rows=Object.fromEntries(existing.map(n=>[n,adapter.rows('SELECT * FROM '+n+' ORDER BY rowid')]));
 for(const r of adapter.rows("SELECT name FROM sqlite_master WHERE type='trigger' AND (name LIKE '%_v10' OR name LIKE '%_v11')"))adapter.exec('DROP TRIGGER '+r.name);
 for(const table of [...advanceTables].reverse())adapter.exec('DROP TABLE '+table);
 adapter.exec('DROP TRIGGER zatca_schema_version_no_delete');adapter.exec('DELETE FROM zatca_schema_version WHERE version>=10');
 adapter.exec("CREATE TRIGGER zatca_schema_version_no_delete BEFORE DELETE ON zatca_schema_version BEGIN SELECT RAISE(ABORT,'Immutable fiscal record'); END");
 const upgradedV9=new FiscalStore(adapter);assert.equal(upgradedV9.diagnostics().schemaVersion,11);assert.equal(upgradedV9.hasAdvancePlans(),false);
 for(const n of existing)assert.deepEqual(adapter.rows('SELECT * FROM '+n+' ORDER BY rowid'),v9Rows[n],n);
 assert.equal(upgradedV9.sequence('sandbox','A').icv,101);assert.equal(adapter.rows('PRAGMA foreign_key_check').length,0);
 // SQLite REPLACE with recursive_triggers=OFF cannot implicitly remove or
 // reset historical fiscal identity even if the inserted row is otherwise valid.
 db.exec('PRAGMA recursive_triggers=OFF');
 for(const table of ['zatca_schema_version','zatca_settings','zatca_egs_units','zatca_document_sequences','zatca_documents','zatca_document_state','zatca_outbox','zatca_validation_results','zatca_audit_logs']){
  const existing=adapter.one('SELECT * FROM '+table+' LIMIT 1');assert.ok(existing,table);const cols=Object.keys(existing);assert.throws(()=>adapter.exec('INSERT OR REPLACE INTO '+table+' ('+cols.join(',')+') VALUES ('+cols.map(()=>'?').join(',')+')',...Object.values(existing)),/replacement prohibited|Invalid fiscal hash chain|Invalid initial fiscal counter/,table);
 }
 assert.equal(upgradedV9.sequence('sandbox','A').icv,101);assert.deepEqual(adapter.rows('SELECT id,icv,invoice_hash,xml_integrity_hash FROM zatca_documents ORDER BY icv'),before);
 // Reconstruct the v5 trigger/metadata and prove the real v6 migration keeps
 // the committed XML, hash chain and reservation tables intact.
 adapter.exec('DROP TRIGGER zatca_posting_intent_scope_v6');adapter.exec('DROP TABLE zatca_onboarding_profiles');
 adapter.exec("CREATE TRIGGER zatca_posting_intent_scope_v3 BEFORE INSERT ON zatca_posting_intents WHEN NOT EXISTS(SELECT 1 FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id WHERE d.id=NEW.document_id AND d.environment IN ('sandbox','simulation') AND d.document_type='388' AND s.status='CLEARED' AND s.accounting_state='UNPOSTED') BEGIN SELECT RAISE(ABORT,'Local test posting intent requires a cleared test invoice'); END");
 adapter.exec('DROP TRIGGER zatca_schema_version_no_delete');adapter.exec('DELETE FROM zatca_schema_version WHERE version>=6');
 adapter.exec("CREATE TRIGGER zatca_schema_version_no_delete BEFORE DELETE ON zatca_schema_version BEGIN SELECT RAISE(ABORT,'Immutable fiscal record'); END");
 assert.equal(new FiscalStore(adapter).diagnostics().schemaVersion,11);
 assert.deepEqual(adapter.rows('SELECT id,icv,invoice_hash,xml_integrity_hash FROM zatca_documents ORDER BY icv'),before);
 assert.equal(adapter.one("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='zatca_note_reservations'").n,1);

 for(const r of adapter.rows("SELECT name FROM sqlite_master WHERE type='trigger' AND (name LIKE '%_v3' OR name LIKE '%_v4' OR name LIKE '%_v5' OR name LIKE '%_v6' OR name LIKE '%_v7')"))adapter.exec('DROP TRIGGER '+r.name);
 adapter.exec('DROP TABLE zatca_onboarding_profiles');adapter.exec('DROP TABLE zatca_note_reservations');adapter.exec('DROP TABLE zatca_fulfillment_reservations');adapter.exec('DROP TABLE zatca_posting_receipts');adapter.exec('DROP TABLE zatca_posting_intents');
 adapter.exec('DROP TRIGGER zatca_schema_version_no_delete');adapter.exec('DELETE FROM zatca_schema_version WHERE version>=3');
 adapter.exec("CREATE TRIGGER zatca_schema_version_no_delete BEFORE DELETE ON zatca_schema_version BEGIN SELECT RAISE(ABORT,'Immutable fiscal record'); END");
 const upgradedV2=new FiscalStore(adapter);assert.equal(upgradedV2.diagnostics().schemaVersion,11);
 assert.deepEqual(adapter.rows('SELECT id,icv,invoice_hash,xml_integrity_hash FROM zatca_documents ORDER BY icv'),before);
 assert.equal(upgradedV2.sequence('sandbox','A').icv,101);

 for(const r of adapter.rows("SELECT name FROM sqlite_master WHERE type='trigger' AND (name LIKE '%_v2' OR name LIKE '%_v3' OR name LIKE '%_v4' OR name LIKE '%_v5' OR name LIKE '%_v6' OR name LIKE '%_v7')"))adapter.exec('DROP TRIGGER '+r.name);
 adapter.exec('DROP TABLE zatca_onboarding_profiles');adapter.exec('DROP TABLE zatca_note_reservations');adapter.exec('DROP TABLE zatca_fulfillment_reservations');adapter.exec('DROP TABLE zatca_posting_receipts');adapter.exec('DROP TABLE zatca_posting_intents');
 adapter.exec('DROP TRIGGER zatca_schema_version_no_delete');
 adapter.exec('DELETE FROM zatca_schema_version WHERE version>=2');
 adapter.exec("CREATE TRIGGER zatca_schema_version_no_delete BEFORE DELETE ON zatca_schema_version BEGIN SELECT RAISE(ABORT,'Immutable fiscal record'); END");
 const migrated=new FiscalStore(adapter);assert.equal(migrated.diagnostics().schemaVersion,11);
 assert.deepEqual(adapter.rows('SELECT id,icv,invoice_hash,xml_integrity_hash FROM zatca_documents ORDER BY icv'),before);
 assert.equal(migrated.sequence('sandbox','A').icv,101);
 assert.throws(()=>adapter.exec("DELETE FROM zatca_outbox WHERE document_id=?",first.id),/cannot be deleted/);

 console.log('PASS additive migration, isolated environments/EGS, immutability, production disabled, sequence rollback/restart and 100 concurrent optimistic issuance requests');
 db.close();
})().catch(e=>{console.error(e);process.exitCode=1});
