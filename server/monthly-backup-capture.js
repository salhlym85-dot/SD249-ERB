'use strict';
/* Server-side encrypted, transaction-consistent monthly checkpoint.
 * No network routes, timers or automatic activation are exposed by this module.
 * Wiring delivery and independently verifying a staged restore are separate gates.
 */
const {Buffer}=require('node:buffer');
const {createHash,createCipheriv,randomBytes}=require('node:crypto');
const {gzipSync}=require('node:zlib');
const Restore=require('./restore-evidence');
const PART=512*1024,MAX_PACKAGE=128*1024*1024;
const {TABLES,monthEnd,monthAt,precedingMonth,DAY}=require('./monthly-backup-format');
const EXCLUDED=Object.freeze({
 sessions:'session authentication secrets',attempts:'temporary login rate limits',file_uploads:'unfinished, uncommitted uploads',
 disc_presence:'ephemeral presence',disc_calls:'ephemeral WebRTC exchanges',alert_keys:'private push signing key',alert_device:'session-bound push subscription endpoint',alert_event:'ephemeral notification queue',
 monthly_backup_packages:'previous backup artifacts, stored separately',monthly_backup_parts:'previous backup artifacts, stored separately',monthly_backup_pins:'immutable retained source parts',monthly_backup_config:'recipient and delivery authorization settings',monthly_backup_delivery:'delivery status, stored separately',monthly_backup_release:'administrator-confirmed temporary server copy release',monthly_backup_missed:'missed cutoff history',monthly_backup_delivery_failures:'recipient local package failure reports',monthly_backup_health_challenge:'ephemeral receipt challenges',monthly_backup_health:'signed local package health checkpoints',
 sqlite_sequence:'autoincrement values exported separately',__miniflare_do_name:'local runtime metadata'
});
const PIN_TABLES=Object.freeze({
 attachment_blobs:{id:['digest'],blob:'value'},
 file_parts:{id:['owner','idx'],blob:'value'}
});
const userFields=['employeeId','username','name','role','disabledWorkspaces','permissions','actionPermissions','disabled','createdAt','lastLogin'];
const certFields=['id','company_id','environment','egs_id','certificate_kind','certificate_fingerprint','not_before','not_after','status','created_at'];
const hash=v=>createHash('sha256').update(v).digest('hex');
const err=code=>Object.assign(Error(code),{code});
const quote=t=>'"'+t.replace(/"/g,'""')+'"';
const iso=t=>new Date(t).toISOString();
function initialize(db){
 db.exec('CREATE TABLE IF NOT EXISTS monthly_backup_packages (month TEXT PRIMARY KEY, captured_at TEXT NOT NULL, cutoff_at TEXT NOT NULL, revision INTEGER NOT NULL, manifest TEXT NOT NULL, manifest_hash TEXT NOT NULL, byte_count INTEGER NOT NULL)');
 db.exec('CREATE TABLE IF NOT EXISTS monthly_backup_parts (month TEXT NOT NULL, idx INTEGER NOT NULL, value BLOB NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(month,idx))');
 db.exec('CREATE TABLE IF NOT EXISTS monthly_backup_pins (month TEXT NOT NULL, pin INTEGER NOT NULL, source TEXT NOT NULL, source_key TEXT NOT NULL, bytes INTEGER NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(month,pin))');
 db.exec('CREATE INDEX IF NOT EXISTS monthly_backup_pin_source ON monthly_backup_pins(source,source_key)');
 db.exec('CREATE TABLE IF NOT EXISTS monthly_backup_release (month TEXT PRIMARY KEY, manifest_hash TEXT NOT NULL,receipt_hash TEXT NOT NULL,actor TEXT NOT NULL,released_at TEXT NOT NULL)');
 for(const [table,def] of Object.entries(PIN_TABLES)){
  const oldKey='json_array('+def.id.map(k=>'OLD.'+k).join(',')+')';
  for(const op of ['UPDATE','DELETE'])db.exec("CREATE TRIGGER IF NOT EXISTS monthly_pin_"+table+"_"+op.toLowerCase()+" BEFORE "+op+" ON "+table+" WHEN EXISTS (SELECT 1 FROM monthly_backup_pins WHERE source='"+table+"' AND source_key="+oldKey+") BEGIN SELECT RAISE(ABORT,'Monthly backup source is pinned'); END");
 }
 for(const table of ['monthly_backup_packages','monthly_backup_parts','monthly_backup_pins','monthly_backup_release']){
  for(const op of ['UPDATE','DELETE']){
   const releaseAllowed=op==='DELETE'&&['monthly_backup_parts','monthly_backup_pins'].includes(table)?' WHEN NOT EXISTS (SELECT 1 FROM monthly_backup_release WHERE month=OLD.month)':'';
   db.exec('CREATE TRIGGER IF NOT EXISTS '+table+'_no_'+op.toLowerCase()+' BEFORE '+op+' ON '+table+releaseAllowed+" BEGIN SELECT RAISE(ABORT,'Monthly backup evidence is immutable'); END");
  }
 }
}
function encoded(v){
 if(v instanceof ArrayBuffer||ArrayBuffer.isView(v)){
  const b=v instanceof ArrayBuffer?Buffer.from(v):Buffer.from(v.buffer,v.byteOffset,v.byteLength);
  return {$binary:b.toString('base64')};
 }
 if(v===null||typeof v==='string'||typeof v==='number'&&Number.isFinite(v))return v;
 throw err('UNSUPPORTED_SQL_VALUE');
}
function fields(row,allowed){return Object.fromEntries(allowed.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]));}
function projected(table,row){
 if(table==='users')return {key:row.key,payload:JSON.stringify(fields(JSON.parse(row.payload),userFields))};
 if(table==='zatca_certificates')return fields(row,certFields);
 return Object.fromEntries(Object.entries(row).map(([k,v])=>[k,encoded(v)]));
}
/* RSA key wrap is caller-owned (WebCrypto or protected provider), done before
   serial capture. The 32-byte key is ephemeral, never written to SQLite.
   The caller must authenticate the recipient key through a separate activation flow. */
function capture(db,month,{now=Date.now(),key,wrappedKey,keyFingerprint,budget=MAX_PACKAGE,buildId='UNVERIFIED_LOCAL_BUILD'}={}){
 const cutoff=monthEnd(month);
 if(!Number.isFinite(now)||now<cutoff)throw err('MONTH_NOT_COMPLETE');
 if(!Buffer.isBuffer(key)||key.length!==32||typeof wrappedKey!=='string'||wrappedKey.length<256||wrappedKey.length>2048||!/^[A-Za-z0-9+/]+={0,2}$/.test(wrappedKey)||typeof keyFingerprint!=='string'||!/^[a-f0-9]{64}$/.test(keyFingerprint))throw err('RECIPIENT_KEY_NOT_CONFIGURED');
 if(!Number.isSafeInteger(budget)||budget<1||budget>MAX_PACKAGE)throw err('CAPTURE_BUDGET_INVALID');
 initialize(db);
 return db.tx(()=>{
  const previous=db.one('SELECT * FROM monthly_backup_packages WHERE month=?',month);
  if(previous)return {alreadyCaptured:true,manifest:JSON.parse(previous.manifest),manifestHash:previous.manifest_hash};
  const current=db.current();
  if(!current.data||!current.meta.rev)throw err('COMPANY_NOT_INITIALIZED');
  Restore.verify(current.data,current.data,{readYear:y=>db.loadYear(y),files:db.files});
  const names=db.rows("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").map(r=>r.name);
  for(const name of names)if(!TABLES.includes(name)&&!Object.hasOwn(EXCLUDED,name)&&!name.startsWith('_cf_'))throw err('UNREVIEWED_PERSISTENT_TABLE');
  // Conservative storage ceiling: no retention deletion and no burst beyond Free
  // tier's 1GB SQLite DO limit. Unavailable database size must fail closed.
  const dbBytes=db.storage?.sql?.databaseSize;
  if(!Number.isSafeInteger(dbBytes)||dbBytes<0||dbBytes+budget>850*1024*1024)throw err('CAPTURE_STORAGE_LIMIT');
  // A complete monthly business checkpoint contains the current state, all
  // active historical year archives and their linked files, not every redundant
  // edit revision. Normal revision retention remains independent.
  const activeFiles=new Set(),R=require('../public/js/file-rules');
  const addFiles=data=>{for(const k of Object.keys(R.documents))for(const f of data?.[k]||[])if(f?.digest)activeFiles.add(f.digest);};
  addFiles(current.data);for(const entry of current.data.archivedYears||[])addFiles(db.loadYear(entry.year).collections);
  const activeYears=new Set((current.data.archivedYears||[]).map(y=>y.year));
  const inlineDigests=new Set(db.rows('SELECT digest FROM snapshot_attachments WHERE rev=?',current.meta.rev).map(r=>r.digest));
  const selected=(table,r)=>{
   if(['snapshots','chunks','packed_snapshots','snapshot_attachments','daily'].includes(table))return r.rev===current.meta.rev;
   if(table==='attachment_blobs')return inlineDigests.has(r.digest);
   if(table==='file_store'||table==='file_uses')return activeFiles.has(r.digest);
   if(table==='file_parts')return activeFiles.has(r.owner);
   if(table==='file_years')return activeFiles.has(r.digest)&&activeYears.has(r.year);
   if(table==='year_archives'||table==='year_chunks')return activeYears.has(r.year);
   return true;
  };
  // Validate fiscal binary evidence independently of the SQL row digest.
  for(const t of ['zatca_documents','zatca_document_artifacts','zatca_local_pdf_parts']){
   const field=t==='zatca_documents'?'submitted_xml':'bytes',digestField=t==='zatca_documents'?'xml_integrity_hash':'integrity_hash';
   let cursor=0;
   for(;;){
    const row=db.one('SELECT rowid AS pos,'+field+' AS content,'+digestField+' AS hash FROM '+t+' WHERE rowid>? ORDER BY rowid LIMIT 1',cursor);
    if(!row)break;
    if(hash(Buffer.from(row.content instanceof ArrayBuffer?new Uint8Array(row.content):row.content))!==row.hash)throw err('FISCAL_ARTIFACT_INTEGRITY_FAILED');cursor=row.pos;
   }
  }
  if(typeof buildId!=='string'||!/^[a-zA-Z0-9_.-]{1,80}$/.test(buildId))throw err('INVALID_BUILD_ID');
  const captureTime=iso(now),parts=[],pins=[],counts={},prefix=randomBytes(8);
  let used=0,index=0,plainBytes=0,frameBytes=0;const frame=[];
  const flush=()=>{
   if(!frameBytes)return;
   const raw=Buffer.concat(frame,frameBytes);frame.length=0;frameBytes=0;
   // Compression for large histories reduces the storage tax; each ciphertext
   // part is independent while all parts are authenticated to month and index.
   const compressed=gzipSync(raw,{level:3});
   for(let off=0;off<compressed.length;off+=PART){
    index++;
    if(index>100000)throw err('CAPTURE_PART_LIMIT');
    const iv=Buffer.alloc(12);prefix.copy(iv);iv.writeUInt32BE(index,8);
    const aad=Buffer.from('SUMOU-MONTHLY-V1|'+month+'|'+captureTime+'|'+index,'utf8');
    const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(aad);
    const chunk=Buffer.concat([iv,cipher.update(compressed.subarray(off,off+PART)),cipher.final(),cipher.getAuthTag()]);
    used+=chunk.length;
    if(used>budget)throw err('CAPTURE_STORAGE_LIMIT');
    const digest=hash(chunk);
    db.exec('INSERT INTO monthly_backup_parts VALUES (?,?,?,?)',month,index,chunk,digest);
    parts.push({idx:index,bytes:chunk.length,digest,end:off+PART>=compressed.length});
   }
  };
  const write=record=>{
   const raw=Buffer.from(JSON.stringify(record)+'\n','utf8');
   if(raw.length>32*1024*1024)throw err('CAPTURE_RECORD_LIMIT');
   plainBytes+=raw.length;
   if(frameBytes+raw.length>256*1024)flush();
   frame.push(raw);frameBytes+=raw.length;
   if(frameBytes>=256*1024)flush();
  };
  const schema=db.rows("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type,name")
   .filter(r=>TABLES.includes(r.tbl_name));
  const schemaHash=hash(JSON.stringify(schema));
  write({kind:'schema',schema,buildId,schemaHash,excluded:EXCLUDED,scope:'Current authoritative ERP revision, all active historical year archives, referenced files and all business side tables; superseded edit snapshots and abandoned uploads are not business-record backups.',absent:TABLES.filter(t=>!names.includes(t)),credentialPolicy:'Account and certificate metadata only; protected keys and credentials require separate recovery.'});
  if(names.includes('sqlite_sequence'))write({kind:'sequences',rows:db.rows('SELECT * FROM sqlite_sequence ORDER BY name').filter(r=>TABLES.includes(r.name))});
  for(const table of TABLES){
   if(!names.includes(table))continue;
   counts[table]=0;
   const condition=table==='file_parts'?' AND owner IN (SELECT digest FROM file_store)':'';let scanned=0;
   const expected=db.one('SELECT COUNT(*) AS n FROM '+quote(table)+(condition?' WHERE '+condition.slice(5):'')).n;
   let last=null;
   for(;;){
    const filter=last===null?'WHERE 1=1':'WHERE rowid>?';
    const batchSize=['security','doc_events'].includes(table)?64:1;
    const rows=db.rows('SELECT rowid AS _backup_rowid,* FROM '+quote(table)+' '+filter+condition+' ORDER BY rowid LIMIT ?',...(last===null?[]:[last]),batchSize);
    if(!rows.length)break;
    for(const row of rows){
    const {_backup_rowid,...record}=row;last=_backup_rowid;
    if(!Number.isSafeInteger(last))throw err('INVALID_SQL_ROWID');scanned++;if(!selected(table,record))continue;
    if(PIN_TABLES[table]){
     const def=PIN_TABLES[table],sourceKey=JSON.stringify(def.id.map(k=>record[k]));
     const value=Buffer.from(record[def.blob] instanceof ArrayBuffer?new Uint8Array(record[def.blob]):record[def.blob]);
     if(!value.length||value.length>2*1024*1024)throw err('PINNED_SOURCE_SIZE_INVALID');
     const pin=pins.length+1,digest=hash(value),bytes=value.length;
     db.exec('INSERT INTO monthly_backup_pins VALUES (?,?,?,?,?,?)',month,pin,table,sourceKey,bytes,digest);
     pins.push({pin,bytes,digest});
     delete record[def.blob];
     const row=projected(table,record);row[def.blob]={$pin:pin};
     write({kind:'row',table,row});
    }else write({kind:'row',table,row:projected(table,record)});
    counts[table]++;
    }
   }
   if(scanned!==expected)throw err('CAPTURE_ROW_COUNT_MISMATCH');
   if(table==='file_store'&&counts[table]!==activeFiles.size)throw err('REFERENCED_FILE_COUNT_MISMATCH');
   if(table==='year_archives'&&(counts[table]!==activeYears.size||scanned!==activeYears.size))throw err('REFERENCED_ARCHIVE_COUNT_MISMATCH');
  }
  flush();
  const manifest={format:'sumou-monthly-encrypted-v2',recordFrames:'ndjson-gzip-v1',month,cutoffAt:iso(cutoff),capturedAt:captureTime,lateByMs:now-cutoff,exactCutoff:now===cutoff,revision:current.meta.rev,buildId,schemaHash,recipientKeyFingerprint:keyFingerprint,wrappedKey,algorithm:'RSA-OAEP-SHA256/AES-256-GCM',parts,pins,counts,plainBytes,encryptedBytes:used,pinnedBytes:pins.reduce((n,p)=>n+p.bytes,0),delivery:'PENDING_LOCAL_VERIFICATION',recoveryVerified:false,credentialRecoveryIncluded:false,historicalArchiveDependenciesVerified:true,supersededRevisionHistoryIncluded:false};
  const json=JSON.stringify(manifest),manifestHash=hash(json);
  if(Buffer.byteLength(json)>1500000)throw err('CAPTURE_MANIFEST_LIMIT');
  db.exec('INSERT INTO monthly_backup_packages VALUES (?,?,?,?,?,?,?)',month,captureTime,iso(cutoff),current.meta.rev,json,manifestHash,used);
  return {alreadyCaptured:false,manifest,manifestHash};
 });
}
function readPin(db,month,pin){
 if(!Number.isSafeInteger(pin)||pin<1)throw err('INVALID_PIN');
 const p=db.one('SELECT * FROM monthly_backup_pins WHERE month=? AND pin=?',month,pin);
 if(!p)return null;
 const def=PIN_TABLES[p.source];if(!def)throw err('INVALID_PIN');
 const keys=JSON.parse(p.source_key);
 if(keys.length!==def.id.length)throw err('INVALID_PIN');
 const row=db.one('SELECT '+def.blob+' AS value FROM '+p.source+' WHERE '+def.id.map(k=>k+'=?').join(' AND '),...keys);
 if(!row)throw err('PINNED_SOURCE_MISSING');
 const bytes=Buffer.from(row.value instanceof ArrayBuffer?new Uint8Array(row.value):row.value);
 if(bytes.length!==p.bytes||hash(bytes)!==p.digest)throw err('PINNED_SOURCE_INTEGRITY_FAILED');
 return bytes;
}
function pinned(db,table,sourceKey){
 return !!db.one("SELECT name FROM sqlite_master WHERE type='table' AND name='monthly_backup_pins'")&&!!db.one('SELECT pin FROM monthly_backup_pins WHERE source=? AND source_key=? LIMIT 1',table,sourceKey);
}
module.exports={TABLES,EXCLUDED,initialize,capture,readPin,pinned,monthEnd,monthAt,precedingMonth,DAY};
