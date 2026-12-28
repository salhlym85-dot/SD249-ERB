// Actual Node SQLite online backup + matching ERP state, only for isolated
// test recovery. The independent trusted latest anchor must come from an
// authorized channel, not from the archive itself. No live restore route.
import {DatabaseSync,backup} from 'node:sqlite';
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import storeModule from './zatca-store.js';
import recovery from './zatca-recovery-checkpoint.js';
import State from './state.js';
const MAX=64*1024*1024,FORMAT='SUMOU_LOCAL_ENCRYPTED_FISCAL_BACKUP_V1';
const fail=m=>{throw Error(m);};
function auth(key,options){if(process.env.NODE_ENV!=='test'||options?.isolatedTest!==true||!Buffer.isBuffer(key)||key.length!==32)fail('Isolated recovery with a protected 256-bit key required');}
const params=p=>p.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);
export function sqliteAdapter(db){
 return {exec:(q,...p)=>db.prepare(q).run(...params(p)),rows:(q,...p)=>db.prepare(q).all(...params(p)),one:(q,...p)=>db.prepare(q).get(...params(p))||null,tx(fn){db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}}};
}
function seal(bytes,anchor,key){
 if(bytes.length>MAX)fail('Local backup exceeds isolated size bound');
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(Buffer.from(FORMAT+':'+anchor));
 const encrypted=Buffer.concat([c.update(bytes),c.final()]);
 return JSON.stringify({format:FORMAT,anchor,iv:iv.toString('base64'),tag:c.getAuthTag().toString('base64'),ciphertext:encrypted.toString('base64')});
}
function unseal(bundle,anchor,key){
 if(bundle.format!==FORMAT||bundle.anchor!==anchor||typeof anchor!=='string'||!/^[0-9a-f]{64}$/.test(anchor))fail('Backup does not match the independently protected latest anchor');
 const iv=Buffer.from(bundle.iv||'','base64'),tag=Buffer.from(bundle.tag||'','base64'),encrypted=Buffer.from(bundle.ciphertext||'','base64');
 if(iv.length!==12||tag.length!==16||!encrypted.length||encrypted.length>MAX)fail('Invalid encrypted backup envelope');
 const d=createDecipheriv('aes-256-gcm',key,iv);d.setAAD(Buffer.from(FORMAT+':'+anchor));d.setAuthTag(tag);
 try{return JSON.parse(Buffer.concat([d.update(encrypted),d.final()]).toString('utf8'));}catch{fail('Backup authentication failed; no recovery files written');}
}
export async function exportBackup({store,db,erpDirectory,output,key,options}){
 auth(key,options);
 const dir=mkdtempSync(join(tmpdir(),'sumou-fiscal-backup-stage-'));
 try{
  if(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().some(r=>!recovery.allowedBackupTables.includes(r.name)))fail('Unrecognized table in local fiscal database; do not copy unrelated records');
  const before=State.loadState(erpDirectory),anchor=recovery.checkpoint(store,before,options).anchor,file=join(dir,'fiscal.sqlite');
  // SQLite backup includes the consistent WAL view; never copy only live main db bytes.
  await backup(db,file);
  const after=State.loadState(erpDirectory);
  if(recovery.checkpoint(store,after,options).anchor!==anchor)fail('ERP or fiscal state changed when taking backup; retry only on a quiescent system');
  const copy=new DatabaseSync(file);
  try{recovery.assertRestored(new storeModule.FiscalStore(sqliteAdapter(copy)),before,anchor,options);}finally{copy.close();}
  if(statSync(file).size>MAX)fail('Local fiscal database exceeds isolated backup size');
  const value=Buffer.from(JSON.stringify({erp:before,sqlite:readFileSync(file).toString('base64')}),'utf8');
  writeFileSync(output,seal(value,anchor,key),{flag:'wx',mode:0o600});return {anchor,officialClearanceVerified:false,productionRecoveryEnabled:false};
 }finally{rmSync(dir,{recursive:true,force:true});}
}
export function restoreBackup({file,destination,trustedAnchor,key,options}){
 auth(key,options);if(statSync(file).size>Math.ceil(MAX/3)*4+4096)fail('Encrypted backup size exceeds limit');
 let bundle;try{bundle=JSON.parse(readFileSync(file,'utf8'));}catch{fail('Invalid backup envelope');}
 const value=unseal(bundle,trustedAnchor,key),bytes=Buffer.from(value.sqlite||'','base64');
 if(!bytes.length||!State.validData(value.erp?.data)||!Number.isSafeInteger(value.erp?.meta?.rev))fail('Invalid restored company/SQLite payload');
 // Must be a fresh local test directory; never overwrite original data.
 mkdirSync(destination,{recursive:false,mode:0o700});let db;
 try{
  writeFileSync(join(destination,'zatca-fiscal.sqlite'),bytes,{flag:'wx',mode:0o600});
  State.atomicWrite(join(destination,'erp-state.json'),JSON.stringify(value.erp));
  db=new DatabaseSync(join(destination,'zatca-fiscal.sqlite'));db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
  const store=new storeModule.FiscalStore(sqliteAdapter(db)),result=recovery.assertRestored(store,State.loadState(destination),trustedAnchor,options);
  db.close();return result;
 }catch(e){try{db?.close()}catch{}rmSync(destination,{recursive:true,force:true});throw e;}
}
