/* Offline, isolated evidence materialization. Never serves HTTP nor enables
   fiscal operations. Backup-supplied SQL is recorded as data, never executed. */
import {DatabaseSync} from 'node:sqlite';
import {Buffer} from 'node:buffer';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {ErpEngine} from '../worker/engine.mjs';
import Requests from './requests.js';
import Capture from './monthly-backup-capture.js';
import Verify from './monthly-backup-verify.js';
import Restore from './restore-evidence.js';
import Year from './year-archive.js';
import Fiscal from './zatca-store.js';
import Integrity from './integrity.js';
const dbName=t=>'"'+t.replace(/"/g,'""')+'"',sha=b=>createHash('sha256').update(b).digest('hex');
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
function isolatedEngine(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 const storage={sql:{exec(query,...args){const stmt=sql.prepare(query),params=args.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);const rows=/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)?stmt.all(...params):(stmt.run(...params),[]);return {toArray:()=>rows};}},transactionSync(fn){sql.exec('BEGIN IMMEDIATE');try{const v=fn();sql.exec('COMMIT');return v;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const engine=new ErpEngine(storage,{}),store=engine.store;
 Requests.handle({db:store,listUsers:()=>[]},'GET',{summary:'1'},{role:'admin',username:'isolated-recovery'},()=>null);
 return {sql,store};
}
function report(d){
 const trial={},customers={},vendors={};const vatInputCodes=new Set(['1300',...(d.settings?.vatLedger?.input||[])]),vatOutputCodes=new Set(['2100',...(d.settings?.vatLedger?.output||[])]);
 const custCodes=new Set(['1200','1210','2290']),vendorCodes=new Set(['2000','1450',...(d.bills||[]).flatMap(b=>(b.lines||[]).map(l=>String(l.payable||'')).filter(Boolean))]);
 const customerIds=new Set((d.customers||[]).map(x=>x.id)),vendorIds=new Set((d.suppliers||[]).map(x=>x.id));
 let debit=0,credit=0,vatOutput=0,vatInput=0;
 const add=(o,k,v)=>{o[k]=(o[k]||0)+v;};
 for(const j of d.journal)for(const l of j.lines){const dr=Math.round(Number(l.debit||0)*100),cr=Math.round(Number(l.credit||0)*100),n=dr-cr;debit+=dr;credit+=cr;add(trial,l.account,n);if(vatOutputCodes.has(String(l.account)))vatOutput-=n;if(vatInputCodes.has(String(l.account)))vatInput+=n;for(const id of new Set([l.partner,l.partnerId])){if(customerIds.has(id)&&custCodes.has(String(l.account)))add(customers,id,n);if(vendorIds.has(id)&&vendorCodes.has(String(l.account)))add(vendors,id,-n);}}
 return {unit:'SAR minor units',ledgerDiagnosticsOnly:true,appReportParityVerified:false,trial,debit,credit,vatOutput,vatInput,customers,vendors,invoiceCount:d.invoices?.length||0,invoiceTotal:(d.invoices||[]).reduce((n,i)=>n+Math.round(Number(i.total||0)*100),0),billCount:d.bills?.length||0,billTotal:(d.bills||[]).reduce((n,i)=>n+Math.round(Number(i.total||0)*100),0)};
}
function validateRelations(stage,trusted,tables){
 const present=new Set(tables);
 for(const table of tables){
  const groups=new Map();for(const r of trusted.prepare('PRAGMA foreign_key_list('+dbName(table)+')').all()){if(!groups.has(r.id))groups.set(r.id,[]);groups.get(r.id).push(r);}
  for(const group of groups.values()){
   const parent=group[0].table,from=group.map(x=>'c.'+dbName(x.from)),notNull=from.map(c=>c+' IS NOT NULL').join(' AND ');
   if(!present.has(parent)){assert(stage.prepare('SELECT COUNT(*) AS n FROM '+dbName(table)+' c WHERE '+notNull).get().n===0,'Missing relational parent table '+parent);continue;}
   const match=group.map((r,i)=>'p.'+dbName(r.to)+'='+from[i]).join(' AND ');
   assert(stage.prepare('SELECT COUNT(*) AS n FROM '+dbName(table)+' c WHERE '+notNull+' AND NOT EXISTS(SELECT 1 FROM '+dbName(parent)+' p WHERE '+match+')').get().n===0,'Broken relational reference in '+table);
  }
 }
 for(const [child,key,parent,pk] of [['req_files','id','req_forms','id'],['req_settlements','request_id','req_forms','id'],['disc_files','messageId','disc_messages','id'],['disc_members','groupId','disc_groups','id'],['disc_messages','groupId','disc_groups','id']]){
  if(!present.has(child))continue;
  assert(present.has(parent)||stage.prepare('SELECT COUNT(*) AS n FROM '+child).get().n===0,'Missing side-record parent '+parent);
  if(present.has(parent))assert(stage.prepare('SELECT COUNT(*) AS n FROM '+child+' c WHERE c.'+key+' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM '+parent+' p WHERE p.'+pk+'=c.'+key+')').get().n===0,'Broken side-record reference '+child);
 }
 if(present.has('zatca_schema_version'))assert(stage.prepare('SELECT MAX(version) AS n FROM zatca_schema_version').get().n===trusted.prepare('SELECT MAX(version) AS n FROM zatca_schema_version').get().n,'Fiscal schema version differs from trusted runtime');
 if(present.has('zatca_settings'))assert(stage.prepare('SELECT COUNT(*) AS n FROM zatca_settings WHERE production_enabled<>0').get().n===0,'Production-enabled fiscal data requires separate authorized recovery; stage refuses');
 if(present.has('zatca_documents')){
  for(const s of stage.prepare('SELECT * FROM zatca_document_sequences').all()){
   const docs=stage.prepare('SELECT * FROM zatca_documents WHERE company_id=? AND environment=? AND egs_id=? ORDER BY icv').all(s.company_id,s.environment,s.egs_id);
   let tip=Fiscal.INITIAL_PIH;
   for(const [i,d] of docs.entries()){assert(d.icv===i+1&&d.pih===tip&&sha(Buffer.from(d.submitted_xml))===d.xml_integrity_hash,'Fiscal document chain/hash mismatch');tip=d.invoice_hash;}
   assert(s.icv===docs.length&&s.last_hash===tip,'Fiscal sequence tip mismatch');
  }
  assert(stage.prepare('SELECT COUNT(*) AS n FROM zatca_documents d WHERE NOT EXISTS(SELECT 1 FROM zatca_document_sequences s WHERE s.company_id=d.company_id AND s.environment=d.environment AND s.egs_id=d.egs_id)').get().n===0,'Missing fiscal sequence');
 }
 for(const t of ['zatca_document_artifacts','zatca_local_pdf_parts'])if(present.has(t))for(const a of stage.prepare('SELECT bytes,integrity_hash FROM '+t).iterate())assert(sha(Buffer.from(a.bytes))===a.integrity_hash,'Fiscal artifact bytes differ');
}
export function stageMonthlyBackup(manifestBytes,options,{output=':memory:',isolatedProtectedStorage=false,protectedVolumeVerified=false}={}){
 assert(output===':memory:'||isolatedProtectedStorage===true&&protectedVolumeVerified===true&&String(output).endsWith('.evidence.sqlite'),'Explicit isolated protected staging storage required');
 if(output!==':memory:'){assert(!fs.existsSync(output),'Stage output already exists; refusing overwrite');fs.closeSync(fs.openSync(output,'wx',0o600));}
 const stage=new DatabaseSync(output),trusted=isolatedEngine();let accepted=false;
 try{
  stage.exec('BEGIN IMMEDIATE');
  stage.exec('CREATE TABLE recovery_schema_evidence (payload TEXT NOT NULL); CREATE TABLE recovery_sequence_evidence (payload TEXT NOT NULL); CREATE TABLE recovery_checkpoint (payload TEXT NOT NULL)');
  const counts={},schemaInfo={},m=JSON.parse(manifestBytes.toString('utf8'));
  const verification=Verify.verify(manifestBytes,{...options,onRecord:r=>{
   if(r.kind==='schema'){
    for(const t of Object.keys(m.counts)){
     assert(Capture.TABLES.includes(t),'Table outside allowlist');
     const cols=trusted.sql.prepare('PRAGMA table_info('+dbName(t)+')').all();
     assert(cols.length,'Table not present in trusted runtime schema: '+t);
     schemaInfo[t]=new Set(cols.map(c=>c.name));counts[t]=0;
     const typed=cols.map(c=>dbName(c.name)+' '+(/^(INTEGER|TEXT|BLOB|REAL|NUMERIC)$/i.test(c.type)?c.type:'BLOB'));
     stage.exec('CREATE TABLE '+dbName(t)+' ('+typed.join(',')+')');
    }
    stage.prepare('INSERT INTO recovery_schema_evidence VALUES (?)').run(JSON.stringify(r));return;
   }
   if(r.kind==='sequences'){stage.prepare('INSERT INTO recovery_sequence_evidence VALUES (?)').run(JSON.stringify(r.rows));return;}
   const keys=Object.keys(r.row);
   assert(keys.length&&schemaInfo[r.table]&&keys.every(k=>schemaInfo[r.table].has(k)),'Unexpected column in captured table');
   // Only account/certificate metadata intentionally omits protected fields.
   const expected=[...schemaInfo[r.table]];
   const omitted=expected.filter(k=>!keys.includes(k));
   assert(!omitted.length||r.table==='zatca_certificates'&&omitted.every(k=>['key_handle','credential_handle'].includes(k)),'Incomplete trusted row schema');
   const vals=keys.map(k=>{const v=r.row[k];if(v&&typeof v==='object'){assert(typeof v.$binary==='string'&&Object.keys(v).length===1,'Invalid typed binary value');return Buffer.from(v.$binary,'base64');}return v;});
   stage.prepare('INSERT INTO '+dbName(r.table)+' ('+keys.map(dbName).join(',')+') VALUES ('+keys.map(()=>'?').join(',')+')').run(...vals);counts[r.table]++;
  }});
  for(const [table,n] of Object.entries(m.counts))assert(counts[table]===n&&stage.prepare('SELECT COUNT(*) AS n FROM '+dbName(table)).get().n===n,'Staged table row count differs: '+table);
  validateRelations(stage,trusted.sql,Object.keys(counts));
  // Reconstitute the primary state in the actual trusted runtime for exact
  // snapshot/archived-file integrity and report reconciliation, separately
  // from the complete read-only evidence database.
  const primary=['meta','snapshots','chunks','packed_snapshots','snapshot_attachments','attachment_blobs','daily','year_archives','year_chunks','file_store','file_parts','file_uses','file_years'];
  trusted.sql.exec('DELETE FROM meta');
  for(const t of primary)if(Object.hasOwn(counts,t))for(const r of stage.prepare('SELECT * FROM '+dbName(t)).iterate()){
   const keys=Object.keys(r);trusted.sql.prepare('INSERT INTO '+dbName(t)+' ('+keys.map(dbName).join(',')+') VALUES ('+keys.map(()=>'?').join(',')+')').run(...Object.values(r));
  }
  const current=trusted.store.current();assert(current.meta.rev===m.revision,'ERP checkpoint revision differs');
  Restore.verify(current.data,current.data,{readYear:y=>trusted.store.loadYear(y),files:trusted.store.files});
  const merged=Year.mergeView(current.data,(current.data.archivedYears||[]).map(y=>trusted.store.loadYear(y.year)));
  const totals=report(merged),issues=Integrity.inspect(merged);
  const result={status:'ISOLATED_EVIDENCE_MATERIALIZED',revision:current.meta.rev,buildId:verification.buildId,schemaHash:verification.schemaHash,manifestHash:verification.manifestHash,tableCounts:counts,relationalIntegrity:'PASS',primaryDataIntegrity:'PASS',businessIntegrityStatus:issues.length?'REVIEW_REQUIRED':'PASS',businessIntegrityIssues:issues,totals,credentialResetRequired:true,certificateVaultRecoveryRequired:true,liveRestoreVerified:false,productionEnabled:false};
  stage.prepare('INSERT INTO recovery_checkpoint VALUES (?)').run(JSON.stringify(result));
  stage.exec('COMMIT');stage.exec('PRAGMA query_only=ON');accepted=true;
  return {result,close:()=>stage.close(),stage};
 }finally{
  trusted.sql.close();
  if(!accepted){try{stage.exec('ROLLBACK');}catch{}stage.close();if(output!==':memory:')try{fs.unlinkSync(output);}catch{}}
 }
}
