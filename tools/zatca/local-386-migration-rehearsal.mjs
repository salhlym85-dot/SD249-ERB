// Offline, in-memory schema rehearsal only. Never modifies the source database,
// never writes a production migration, and never activates issuance. The
// candidate version is deliberately newer than the current ERP supports.
import {DatabaseSync,backup} from 'node:sqlite';
import {createHash,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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
const stages=new WeakSet(),erpAnchors=new WeakMap(),restoredDirs=new WeakMap();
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

// Authenticated local candidate backup only. The key and trusted latest
// anchor are supplied independently, not accepted from inside the archive.
const FORMAT='SUMOU_ISOLATED_BOUND_STAGE_V12',MAX=64*1024*1024;
const sha=x=>createHash('sha256').update(x).digest('hex');
const clean=row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,v instanceof Uint8Array?{bytes:v.byteLength,sha256:sha(v)}:v]));
function coreDigest(db){
 if(db.prepare('PRAGMA foreign_key_check').all().length||db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||db.prepare('SELECT MAX(version) AS n FROM zatca_schema_version').get().n!==12||db.prepare('SELECT COUNT(*) AS n FROM zatca_certificates').get().n||db.prepare("SELECT COUNT(*) AS n FROM zatca_documents WHERE environment='production'").get().n||db.prepare("SELECT COUNT(*) AS n FROM zatca_settings WHERE production_enabled<>0").get().n)fail('Invalid isolated stage scope or database integrity');
 const objects=schema(db),tables=objects.filter(x=>x.type==='table').map(x=>x.name),tip=new Map();
 for(const d of db.prepare('SELECT * FROM zatca_documents ORDER BY company_id,environment,egs_id,icv').all()){
  const scope=JSON.stringify([d.company_id,d.environment,d.egs_id]),prior=tip.get(scope)||{icv:0,hash:Store.INITIAL_PIH},xml=Buffer.from(d.submitted_xml);
  if(!['sandbox','simulation'].includes(d.environment)||d.company_id!==Store.COMPANY||d.icv!==prior.icv+1||d.pih!==prior.hash||sha(xml)!==d.xml_integrity_hash||invoiceHash(xml.toString('utf8'))!==d.invoice_hash)fail('Isolated stage fiscal chain or XML integrity differs');
  tip.set(scope,{icv:d.icv,hash:d.invoice_hash});
 }
 const sequences=db.prepare('SELECT * FROM zatca_document_sequences').all(),scopes=new Set(sequences.map(s=>JSON.stringify([s.company_id,s.environment,s.egs_id])));
 if(sequences.length!==db.prepare('SELECT COUNT(*) AS n FROM zatca_egs_units').get().n||[...tip.keys()].some(scope=>!scopes.has(scope)))fail('Isolated stage EGS or sequence scope differs');
 for(const s of sequences){const prior=tip.get(JSON.stringify([s.company_id,s.environment,s.egs_id]))||{icv:0,hash:Store.INITIAL_PIH};if(s.icv!==prior.icv||s.last_hash!==prior.hash)fail('Isolated stage sequence tip differs');}
 const stateJob={READY_FOR_CLEARANCE:'DISABLED',PENDING_CLEARANCE:'QUEUED',SUBMITTING:'CLAIMED',CLEARED:'DONE',REJECTED:'DONE',RETRY_PENDING:'QUEUED',CLEARANCE_UNKNOWN:'RECONCILIATION',OFFICIAL_FALLBACK_PENDING:'RECONCILIATION',REPORTED_UNDER_OFFICIAL_FALLBACK:'DONE'};
 const stateAttempt={SUBMITTING:'STARTED',CLEARED:'CLEARED',REJECTED:'REJECTED',RETRY_PENDING:'RETRY_PENDING',CLEARANCE_UNKNOWN:'UNKNOWN',REPORTED_UNDER_OFFICIAL_FALLBACK:'REPORTED'};
 for(const row of db.prepare("SELECT d.id,s.status,o.state,o.attempts FROM zatca_documents d LEFT JOIN zatca_document_state s ON s.document_id=d.id LEFT JOIN zatca_outbox o ON o.document_id=d.id").all()){
  const attempts=db.prepare('SELECT attempt_number,outcome,finished_at FROM zatca_submission_attempts WHERE document_id=? ORDER BY attempt_number').all(row.id);
  if(!row.status||stateJob[row.status]!==row.state&&!(row.status==='OFFICIAL_FALLBACK_PENDING'&&row.state==='CLAIMED')||row.attempts!==attempts.length||attempts.some((x,i)=>x.attempt_number!==i+1||(x.outcome==='STARTED'?(i!==attempts.length-1||x.finished_at!==null):!x.finished_at))||stateAttempt[row.status]&&attempts.at(-1)?.outcome!==stateAttempt[row.status]||['READY_FOR_CLEARANCE','PENDING_CLEARANCE'].includes(row.status)&&attempts.length)fail('Isolated stage document lifecycle or attempt sequence differs');
 }
 if(db.prepare("SELECT COUNT(*) AS n FROM zatca_submission_attempts WHERE outcome<>'STARTED' AND COALESCE(json_extract(response_json,'$.testOnly'),0)<>1").get().n)fail('Non-synthetic submission found');
 for(const a of db.prepare('SELECT * FROM zatca_document_artifacts').all())if(sha(a.bytes)!==a.integrity_hash)fail('Isolated stage artifact integrity differs');
 return {schemaHash:Receipt.hash(objects),tables:Object.fromEntries(tables.map(n=>[n,Receipt.hash(rows(db,n).map(clean))]))};
}
function readCoherent(db){db.exec('BEGIN');try{const d=coreDigest(db);db.exec('COMMIT');return d;}catch(e){db.exec('ROLLBACK');throw e;}}
function auth(stage,key){if(!hasBoundStageERP(stage)||!Buffer.isBuffer(key)||key.length!==32)fail('Verified isolated stage and independent backup key required');}
export async function exportBoundStageBackup(stage,{key,output,readERP}){
 auth(stage,key);if(typeof readERP!=='function'||typeof output!=='string')fail('Isolated ERP clone reader and output required');
 const before=readERP(),stageBefore=readCoherent(stage.db),dir=mkdtempSync(join(tmpdir(),'sumou-bound-backup-'));
 try{
  const file=join(dir,'stage.sqlite');await backup(stage.db,file);
  const after=readERP(),stageAfter=readCoherent(stage.db);
  if(Receipt.hash(before)!==Receipt.hash(after)||Receipt.hash(stageBefore)!==Receipt.hash(stageAfter))fail('Fiscal or accounting stage changed during backup');
  if(statSync(file).size>MAX)fail('Isolated stage backup exceeds size limit');
  const sqlite=readFileSync(file),erp=JSON.stringify(after),manifest={format:FORMAT,source:erpAnchors.get(stage),stage:stageAfter,sqliteHash:sha(sqlite),erpHash:sha(erp),officialClearanceVerified:false};
  const anchor=Receipt.hash(manifest),body=Buffer.from(JSON.stringify({manifest,sqlite:sqlite.toString('base64'),erp}));
  if(body.length>MAX)fail('Isolated stage backup exceeds size limit');
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(FORMAT+':'+anchor));const encrypted=Buffer.concat([cipher.update(body),cipher.final()]);
  State.atomicWrite(output,JSON.stringify({format:FORMAT,anchor,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:encrypted.toString('base64')}));
  return {anchor,officialClearanceVerified:false};
 }finally{rmSync(dir,{recursive:true,force:true});}
}
export function restoreBoundStageBackup(base,{key,file,trustedAnchor}){
 auth(base,key);if(typeof trustedAnchor!=='string'||!/^[a-f0-9]{64}$/.test(trustedAnchor)||statSync(file).size>MAX*2)fail('Independent latest bound stage checkpoint required');
 const bundle=JSON.parse(readFileSync(file,'utf8'));
 if(bundle.format!==FORMAT||bundle.anchor!==trustedAnchor)fail('Bound stage backup differs from independently trusted latest anchor');
 const iv=Buffer.from(bundle.iv||'','base64'),tag=Buffer.from(bundle.tag||'','base64'),encrypted=Buffer.from(bundle.ciphertext||'','base64');
 if(iv.length!==12||tag.length!==16||!encrypted.length||encrypted.length>MAX)fail('Invalid bound stage backup envelope');
 let payload;try{const decipher=createDecipheriv('aes-256-gcm',key,iv);decipher.setAAD(Buffer.from(FORMAT+':'+trustedAnchor));decipher.setAuthTag(tag);payload=JSON.parse(Buffer.concat([decipher.update(encrypted),decipher.final()]).toString('utf8'));}catch{fail('Bound stage backup authentication failed');}
 const {manifest,erp}=payload,sqlite=Buffer.from(payload.sqlite,'base64');
 if(manifest.format!==FORMAT||manifest.officialClearanceVerified!==false||Receipt.hash(manifest)!==trustedAnchor||Receipt.hash(manifest.source)!==Receipt.hash(erpAnchors.get(base))||sha(sqlite)!==manifest.sqliteHash||sha(erp)!==manifest.erpHash||manifest.stage.schemaHash!==Receipt.hash(schema(base.db)))fail('Bound stage backup source, schema or bytes differ');
 const dir=mkdtempSync(join(tmpdir(),'sumou-bound-recovered-'));let recovered;
 try{
  writeFileSync(join(dir,'stage.sqlite'),sqlite,{mode:0o600,flag:'wx'});State.atomicWrite(join(dir,'erp-state.json'),erp);
  recovered=new DatabaseSync(join(dir,'stage.sqlite'));recovered.exec('PRAGMA foreign_keys=ON; PRAGMA recursive_triggers=OFF');
  if(Receipt.hash(readCoherent(recovered))!==Receipt.hash(manifest.stage)||sha(JSON.stringify(State.loadState(dir)))!==manifest.erpHash)fail('Recovered bound stage or ERP pointer differs from authenticated checkpoint');
  const stage=Object.freeze({...base,db:recovered});stages.add(stage);erpAnchors.set(stage,erpAnchors.get(base));restoredDirs.set(stage,dir);
  return {stage,cleanup(){recovered.close();restoredDirs.delete(stage);stages.delete(stage);rmSync(dir,{recursive:true,force:true});},officialClearanceVerified:false};
 }catch(e){recovered?.close();rmSync(dir,{recursive:true,force:true});throw e;}
}
export function restoredBoundStageDirectory(stage){return isIsolated386Stage(stage)?restoredDirs.get(stage)||null:null;}
