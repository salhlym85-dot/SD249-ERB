// Offline, in-memory schema rehearsal only. Never modifies the source database,
// never writes a production migration, and never activates issuance. The
// candidate version is deliberately newer than the current ERP supports.
import {DatabaseSync} from 'node:sqlite';
import {isDeepStrictEqual} from 'node:util';
import {sqliteAdapter} from '../../server/zatca-local-recovery-backup.mjs';
import Store from '../../server/zatca-store.js';
import Recovery from '../../server/zatca-recovery-checkpoint.js';
import State from '../../server/state.js';
import Receipt from '../../server/zatca-posting-receipt.js';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';
const OLD="CHECK(document_type IN ('388','381','383'))",NEXT="CHECK(document_type IN ('388','381','383','386'))";
const schema=db=>db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type,name").all().map(r=>({...r}));
const quote=s=>{if(!/^zatca_[a-z0-9_]+$/i.test(s))throw Error('Unexpected fiscal table identifier');return '"'+s+'"';};
const rows=(db,name)=>db.prepare('SELECT rowid AS _rehearsal_rowid,* FROM '+quote(name)+' ORDER BY rowid').all();
const fail=m=>{throw Error(m);};
const stages=new WeakSet(),erpAnchors=new WeakMap();
export function isIsolated386Stage(stage){return process.env.NODE_ENV==='test'&&stages.has(stage);}
export function rehearse386Copy(source,{isolatedTest=false}={}){
 if(process.env.NODE_ENV!=='test'||isolatedTest!==true||!(source instanceof DatabaseSync))fail('Isolated in-memory fiscal migration rehearsal only');
 const canonical=new DatabaseSync(':memory:');let target;
 try{
  new Store.FiscalStore(sqliteAdapter(canonical));
  const trusted=schema(canonical),tables=trusted.filter(x=>x.type==='table').map(x=>x.name);
  if(tables.length!==Recovery.allowedBackupTables.length||tables.some(n=>!Recovery.allowedBackupTables.includes(n)))fail('Unrecognized fiscal schema table');
  // Every precheck and row copy observes one coherent read transaction.
  // The source connection is never written and certificate-backed/official
  // evidence cannot enter this local synthetic rehearsal.
  source.exec('BEGIN');let contents;try{
   if(source.prepare('SELECT MAX(version) AS version FROM zatca_schema_version').get().version!==Store.SCHEMA_VERSION||Store.SCHEMA_VERSION!==11)fail('Unexpected source fiscal schema version');
   if(!isDeepStrictEqual(trusted,schema(source)))fail('Source schema differs from reviewed v11 schema');
   if(source.prepare('PRAGMA foreign_key_check').all().length||source.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')fail('Source database integrity check failed');
   if(source.prepare("SELECT 1 FROM zatca_documents WHERE environment='production' LIMIT 1").get()||source.prepare('SELECT 1 FROM zatca_settings WHERE production_enabled<>0 LIMIT 1').get())fail('Live fiscal scope prohibited');
   if(source.prepare('SELECT 1 FROM zatca_certificates LIMIT 1').get())fail('Certificate-backed fiscal rehearsal prohibited');
   if(source.prepare("SELECT 1 FROM zatca_document_state s WHERE s.status='CLEARED' AND NOT EXISTS(SELECT 1 FROM zatca_validation_results v WHERE v.document_id=s.document_id AND v.validator='SYNTHETIC_CONTRACT_TEST_ONLY' AND json_extract(v.result_json,'$.officialClearanceVerified')=0) LIMIT 1").get())fail('Official or unverified cleared evidence prohibited');
   if(source.prepare("SELECT 1 FROM zatca_submission_attempts WHERE outcome<>'STARTED' AND (response_json IS NULL OR COALESCE(json_extract(response_json,'$.testOnly'),0)<>1) LIMIT 1").get())fail('Non-synthetic submission evidence prohibited');
   contents=new Map(tables.map(t=>[t,rows(source,t)]));source.exec('COMMIT');
  }catch(e){source.exec('ROLLBACK');throw e;}
  target=new DatabaseSync(':memory:');target.exec('PRAGMA foreign_keys=ON; BEGIN; PRAGMA defer_foreign_keys=ON;');
  try{
   for(const t of trusted.filter(x=>x.type==='table')){
    let ddl=t.sql;
    if(t.name==='zatca_documents'){
     if(ddl.split(OLD).length!==2)fail('Canonical document type CHECK changed');
     ddl=ddl.replace(OLD,NEXT);
    }
    target.exec(ddl);
   }
   // Populate the empty destination before installing historical write guards.
   // Deferred FK enforcement validates every relationship at commit. No
   // writable_schema, DROP, ALTER, source modification, or production swap.
   for(const name of tables)for(const row of contents.get(name)){
    const cols=Object.keys(row),fields=cols.map(c=>c==='_rehearsal_rowid'?'rowid':'"'+c+'"');
    target.prepare('INSERT INTO '+quote(name)+' ('+fields.join(',')+') VALUES ('+cols.map(()=>'?').join(',')+')').run(...Object.values(row));
   }
   for(const t of trusted.filter(x=>x.type!=='table'))target.exec(t.sql);
   if(target.prepare('PRAGMA foreign_key_check').all().length||target.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')fail('Candidate database integrity check failed');
   for(const name of tables)if(!isDeepStrictEqual(contents.get(name),rows(target,name)))fail('Candidate changed prior fiscal records: '+name);
   const expected=trusted.map(t=>t.name==='zatca_documents'&&t.type==='table'?{...t,sql:t.sql.replace(OLD,NEXT)}:t);
   if(!isDeepStrictEqual(schema(target),expected))fail('Candidate schema object differs from reviewed schema');
   // Current FiscalStore rejects this deliberate version; no accidental route
   // can open the isolated candidate as the normal current fiscal store.
   target.prepare('INSERT INTO zatca_schema_version VALUES(12,?)').run(new Date().toISOString());
   target.exec('COMMIT');
  }catch(e){target.exec('ROLLBACK');throw e;}
  const stage=Object.freeze({db:target,sourceVersion:11,candidateVersion:12,productionEnabled:false,officialClearanceVerified:false,sourceUnchanged:true,tableCount:tables.length});stages.add(stage);return stage;
 }catch(e){target?.close();throw e;}finally{canonical.close();}
}

// A bound stage is based on independently verified persisted Node ERP data,
// not an arbitrary caller-provided object. This is a quiescent local proof,
// not a cross-database production snapshot/cutover primitive.
export function rehearseBound386NodeCopy(source,{isolatedTest,erpDirectory}={}){
 if(process.env.NODE_ENV!=='test'||isolatedTest!==true||typeof erpDirectory!=='string'||!erpDirectory||!(source instanceof DatabaseSync))fail('Isolated Node ERP checkpoint required');
 const options={isolatedTest:true,canonicalHash:invoiceHash},store={db:sqliteAdapter(source)},before=State.loadState(erpDirectory),initial=Recovery.checkpoint(store,before,options);
 const stage=rehearse386Copy(source,{isolatedTest:true});
 try{
  const after=State.loadState(erpDirectory),latest=Recovery.checkpoint(store,after,options);
  if(initial.anchor!==latest.anchor||Receipt.hash(before)!==Receipt.hash(after))fail('Fiscal or ERP source changed while creating bound stage');
  erpAnchors.set(stage,{hash:Receipt.hash(after),anchor:latest.anchor,revision:after.meta.rev});
  return stage;
 }catch(e){stage.db.close();throw e;}
}
export function verifyBoundStageERP(stage,erp){
 const anchor=erpAnchors.get(stage);
 if(!isIsolated386Stage(stage)||!anchor||anchor.revision!==erp?.meta?.rev||anchor.hash!==Receipt.hash(erp))fail('ERP differs from verified persisted staging checkpoint');
 return anchor.anchor;
}
export function hasBoundStageERP(stage){return isIsolated386Stage(stage)&&erpAnchors.has(stage);}
