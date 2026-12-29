// Offline, in-memory schema rehearsal only. Never modifies the source database,
// never writes a production migration, and never activates issuance. The
// candidate version is deliberately newer than the current ERP supports.
import {DatabaseSync} from 'node:sqlite';
import {isDeepStrictEqual} from 'node:util';
import {sqliteAdapter} from '../../server/zatca-local-recovery-backup.mjs';
import Store from '../../server/zatca-store.js';
import Recovery from '../../server/zatca-recovery-checkpoint.js';
const OLD="CHECK(document_type IN ('388','381','383'))",NEXT="CHECK(document_type IN ('388','381','383','386'))";
const schema=db=>db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type,name").all().map(r=>({...r}));
const quote=s=>{if(!/^zatca_[a-z0-9_]+$/i.test(s))throw Error('Unexpected fiscal table identifier');return '"'+s+'"';};
const rows=(db,name)=>db.prepare('SELECT rowid AS _rehearsal_rowid,* FROM '+quote(name)+' ORDER BY rowid').all();
const fail=m=>{throw Error(m);};
export function rehearse386Copy(source,{isolatedTest=false}={}){
 if(process.env.NODE_ENV!=='test'||isolatedTest!==true||!(source instanceof DatabaseSync))fail('Isolated in-memory fiscal migration rehearsal only');
 const canonical=new DatabaseSync(':memory:');let target;
 try{
  new Store.FiscalStore(sqliteAdapter(canonical));
  if(source.prepare('SELECT MAX(version) AS version FROM zatca_schema_version').get().version!==Store.SCHEMA_VERSION||Store.SCHEMA_VERSION!==11)fail('Unexpected source fiscal schema version');
  const trusted=schema(canonical),actual=schema(source);
  if(!isDeepStrictEqual(trusted,actual))fail('Source schema differs from reviewed v11 schema');
  const tables=trusted.filter(x=>x.type==='table').map(x=>x.name);
  if(tables.length!==Recovery.allowedBackupTables.length||tables.some(n=>!Recovery.allowedBackupTables.includes(n)))fail('Unrecognized fiscal schema table');
  if(source.prepare('PRAGMA foreign_key_check').all().length||source.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')fail('Source database integrity check failed');
  if(source.prepare("SELECT 1 FROM zatca_documents WHERE environment='production' LIMIT 1").get()||source.prepare('SELECT 1 FROM zatca_settings WHERE production_enabled<>0 LIMIT 1').get())fail('Live fiscal scope prohibited');
  // Read a coherent snapshot. The source connection is never written.
  source.exec('BEGIN');let contents;try{contents=new Map(tables.map(t=>[t,rows(source,t)]));source.exec('COMMIT');}catch(e){source.exec('ROLLBACK');throw e;}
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
  return {db:target,sourceVersion:11,candidateVersion:12,productionEnabled:false,officialClearanceVerified:false,sourceUnchanged:true,tableCount:tables.length};
 }catch(e){target?.close();throw e;}finally{canonical.close();}
}
