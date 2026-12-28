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
 assert.throws(()=>store.commitGenerated(make('sandbox','A','UUID-DUP',store.sequence('sandbox','A'),{uuid:first.uuid}),actor),/UNIQUE/);
 assert.equal(store.sequence('sandbox','A').icv,1,'failed transaction does not consume counter');
 const stale=make('sandbox','A','STALE', {icv:0,pih:INITIAL_PIH});assert.throws(()=>store.commitGenerated(stale,actor),/sequence advanced/);
 assert.throws(()=>adapter.exec('DELETE FROM zatca_documents WHERE id=?',first.id),/Immutable/);
 assert.throws(()=>adapter.exec('UPDATE zatca_documents SET invoice_hash=? WHERE id=?','x',first.id),/Immutable/);
 assert.throws(()=>adapter.exec('DELETE FROM zatca_document_sequences'),/cannot be reset/);
 assert.throws(()=>adapter.exec("UPDATE zatca_document_state SET status='CLEARED' WHERE document_id=?",first.id),/Invalid clearance transition|Authoritative cleared XML/);
 assert.throws(()=>adapter.exec('UPDATE zatca_settings SET production_enabled=1'),/CHECK/);
 assert.throws(()=>store.commitGenerated(make('sandbox','A','BAD-CN',store.sequence('sandbox','A'),{documentType:'381',originalId:first.id}),actor),/cleared original/);
 // 100 requests begin from stale optimistic observations. A losing request
 // must regenerate; no counter is consumed until the successful commit.
 const concurrent=Array.from({length:100},(_,i)=>(async()=>{
  for(;;){const seq=store.sequence('sandbox','A'),envelope=make('sandbox','A','CON-'+i,seq);await new Promise(r=>setImmediate(r));try{return store.commitGenerated(envelope,actor);}catch(e){if(e.code!==409||!/sequence advanced/.test(e.message))throw e;}}
 })());
 const out=await Promise.all(concurrent);assert.equal(new Set(out.map(x=>x.uuid)).size,100);assert.equal(new Set(out.map(x=>x.icv)).size,100);
 const rows=adapter.rows("SELECT * FROM zatca_documents WHERE company_id=? AND environment='sandbox' AND egs_id='A' ORDER BY icv",COMPANY);
 assert.equal(rows.length,101);let prev=INITIAL_PIH;for(const [i,d] of rows.entries()){assert.equal(d.icv,i+1);assert.equal(d.pih,prev);prev=d.invoice_hash;assert.equal(createHash('sha256').update(d.submitted_xml).digest('hex'),d.xml_integrity_hash);}
 assert.equal(store.sequence('sandbox','A').pih,prev);assert.equal(store.sequence('sandbox','B').icv,0);assert.equal(store.sequence('simulation','A').icv,0);
 const restored=new FiscalStore(adapter);assert.equal(restored.sequence('sandbox','A').icv,101,'migration is idempotent and does not reset the counter');assert.equal(restored.diagnostics().productionEnabled,false);
 assert.equal(adapter.one("SELECT COUNT(*) AS n FROM zatca_outbox WHERE state='DISABLED'").n,101);
 console.log('PASS additive migration, isolated environments/EGS, immutability, production disabled, sequence rollback/restart and 100 concurrent optimistic issuance requests');
 db.close();
})().catch(e=>{console.error(e);process.exitCode=1});
