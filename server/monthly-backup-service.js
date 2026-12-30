'use strict';
const {Buffer}=require('node:buffer');
const {createHash,randomBytes,timingSafeEqual}=require('node:crypto');
const Capture=require('./monthly-backup-capture');
const {receiptMessage}=require('./monthly-backup-receipt');
const SHA=/^[a-f0-9]{64}$/,sha=b=>createHash('sha256').update(b).digest('hex');
const fail=(status,message)=>{throw Object.assign(Error(message),{code:status});};
const nextMonth=m=>{const [y,n]=m.split('-').map(Number);return new Date(Date.UTC(y,n,1)).toISOString().slice(0,7)};
const MAX_DELAY=86400000;
const sigOK=async(c,month,b)=>{try{if(typeof b.signature!=='string'||b.signature.length>1024||!/^[A-Za-z0-9+/]+={0,2}$/.test(b.signature))return false;const key=await crypto.subtle.importKey('spki',Buffer.from(c.public_key,'base64'),{name:'RSA-PSS',hash:'SHA-256'},false,['verify']);return await crypto.subtle.verify({name:'RSA-PSS',saltLength:32},key,Buffer.from(b.signature,'base64'),receiptMessage(month,c.key_fingerprint,b));}catch{return false;}};
const equal=(a,b)=>SHA.test(a||'')&&SHA.test(b||'')&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const monthOK=m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m);
async function publicKey(spki){
 if(typeof spki!=='string'||spki.length>2048||!/^[A-Za-z0-9+/]+={0,2}$/.test(spki))fail(400,'Invalid recipient public key');
 let key;try{key=await crypto.subtle.importKey('spki',Buffer.from(spki,'base64'),{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);}catch{fail(400,'Invalid recipient public key');}
 const a=key.algorithm;if(a.modulusLength<3072||a.modulusLength>4096||Buffer.from(a.publicExponent).toString('hex')!=='010001')fail(400,'RSA-OAEP 3072/4096-bit public key is required');
 return key;
}
class MonthlyBackupService{
 constructor(db,{enabled=false,clock=Date.now,buildId='UNVERIFIED_LOCAL_BUILD'}={}){this.db=db;this.enabled=enabled;this.storage=db.storage;this.clock=clock;this.buildId=buildId;}
 init(){
  Capture.initialize(this.db);
  this.db.exec("CREATE TABLE IF NOT EXISTS monthly_backup_config (id INTEGER PRIMARY KEY CHECK(id=1), public_key TEXT NOT NULL,key_fingerprint TEXT NOT NULL,token_hash TEXT NOT NULL,challenge_hash TEXT NOT NULL,challenge_box TEXT NOT NULL,verified INTEGER NOT NULL CHECK(verified IN(0,1)),active INTEGER NOT NULL CHECK(active IN(0,1)),next_month TEXT,status TEXT NOT NULL,error TEXT NOT NULL,updated_at TEXT NOT NULL)");
  this.db.exec('CREATE TABLE IF NOT EXISTS monthly_backup_health_challenge (month TEXT PRIMARY KEY,nonce TEXT NOT NULL,expires INTEGER NOT NULL,consumed INTEGER NOT NULL)');
  this.db.exec('CREATE TABLE IF NOT EXISTS monthly_backup_health (month TEXT PRIMARY KEY,nonce TEXT NOT NULL,receipt_hash TEXT NOT NULL,signature TEXT NOT NULL,verified_at TEXT NOT NULL)');
  this.db.exec('CREATE TABLE IF NOT EXISTS monthly_backup_missed (month TEXT PRIMARY KEY, detected_at TEXT NOT NULL, reason TEXT NOT NULL)');
  this.db.exec('CREATE TABLE IF NOT EXISTS monthly_backup_delivery_failures (month TEXT PRIMARY KEY,code TEXT NOT NULL,reported_at TEXT NOT NULL,signature TEXT NOT NULL)');
  this.db.exec('CREATE TABLE IF NOT EXISTS monthly_backup_delivery (month TEXT PRIMARY KEY,manifest_hash TEXT NOT NULL,receipt_hash TEXT NOT NULL,verified_at TEXT NOT NULL,recipient_proof TEXT NOT NULL)');
  if(!this.db.rows('PRAGMA table_info(monthly_backup_delivery)').some(r=>r.name==='recipient_proof'))this.db.exec("ALTER TABLE monthly_backup_delivery ADD COLUMN recipient_proof TEXT NOT NULL DEFAULT ''");
  this.db.exec("CREATE TRIGGER IF NOT EXISTS monthly_delivery_no_change BEFORE UPDATE ON monthly_backup_delivery WHEN OLD.recipient_proof<>'' BEGIN SELECT RAISE(ABORT,'Verified backup receipt immutable'); END");
  this.db.exec("CREATE TRIGGER IF NOT EXISTS monthly_delivery_no_delete BEFORE DELETE ON monthly_backup_delivery BEGIN SELECT RAISE(ABORT,'Verified backup receipt immutable'); END");
 }
 exists(){return !!this.db.one("SELECT name FROM sqlite_master WHERE type='table' AND name='monthly_backup_config'");}
 config(){return this.exists()?this.db.one('SELECT * FROM monthly_backup_config WHERE id=1'):null;}
 packages(){
  if(!this.db.one("SELECT name FROM sqlite_master WHERE type='table' AND name='monthly_backup_packages'"))return [];
  return this.db.rows("SELECT p.month,p.captured_at,p.cutoff_at,p.revision,p.manifest_hash,p.byte_count,CASE WHEN d.recipient_proof<>'' THEN d.verified_at END AS verified_at,CASE WHEN d.recipient_proof<>'' THEN d.receipt_hash END AS receipt_hash,r.released_at,h.verified_at AS last_healthy_at FROM monthly_backup_packages p LEFT JOIN monthly_backup_delivery d ON d.month=p.month LEFT JOIN monthly_backup_release r ON r.month=p.month LEFT JOIN monthly_backup_health h ON h.month=p.month ORDER BY p.month DESC");
 }
 status(now=Date.now()){
  const c=this.config(),packages=this.exists()?this.packages():[],dbBytes=this.storage?.sql?.databaseSize;
  return {featureEnabled:this.enabled,active:!!c?.active,recipientVerified:!!c?.verified,recipientKeyFingerprint:c?.key_fingerprint||'',nextMonth:c?.next_month||null,nextCutoff:c?.next_month?new Date(Capture.monthEnd(c.next_month)).toISOString():null,status:c?.status||'NOT_CONFIGURED',error:c?.error||'',overdue:!!(c?.active&&c.next_month&&now>Capture.monthEnd(c.next_month)+MAX_DELAY),pendingDelivery:packages.filter(p=>!p.verified_at).length,missedMonths:this.exists()?this.db.rows('SELECT month,detected_at,reason FROM monthly_backup_missed ORDER BY month DESC'):[],recipientFailures:this.exists()?this.db.rows('SELECT month,code,reported_at FROM monthly_backup_delivery_failures ORDER BY month DESC'):[],pendingDeliveryOverdue:packages.some(p=>!p.verified_at&&now-Date.parse(p.captured_at)>MAX_DELAY),packages,storageBytes:Number.isSafeInteger(dbBytes)?dbBytes:null,metadataBudgetBytes:128*1024*1024,storageSafetyCeilingBytes:850*1024*1024,storageWarning:Number.isSafeInteger(dbBytes)&&dbBytes>=650*1024*1024,protectedCredentialRecoveryIncluded:false,liveRestoreVerified:false};
 }
 gate(){if(!this.enabled)fail(503,'Monthly backup activation is disabled pending administrator setup and verification.');}
 async configure(b,actor){
  this.gate();
  if(b?.confirm!=='CONFIGURE MONTHLY BACKUP'||!SHA.test(b.tokenHash||''))fail(400,'Explicit configuration and recipient token hash required');
  const key=await publicKey(b.publicKey),fp=sha(Buffer.from(b.publicKey,'base64')),code=randomBytes(32);
  const box=Buffer.from(await crypto.subtle.encrypt({name:'RSA-OAEP'},key,code)).toString('base64');
  this.init();
  this.db.tx(()=>{
   const c=this.config();
   if(c?.active)fail(409,'Deactivate the existing recipient first');
   if(this.packages().length&&c?.key_fingerprint!==fp)fail(409,'Existing encrypted monthly evidence requires the original recipient key');
   this.db.exec('INSERT OR REPLACE INTO monthly_backup_config VALUES (1,?,?,?,?,?,0,0,?,?,?,?)',b.publicKey,fp,b.tokenHash,sha(code),box,c?.next_month||null,'AWAITING_LOCAL_PROOF','',new Date().toISOString());
   this.db.audit('monthly_backup_configured',actor,'backup','Recipient public key registered');
  });
  code.fill(0);
  return this.status();
 }
 authorize(header){
  this.gate();
  const c=this.config(),token=/^Bearer ([a-f0-9]{64})$/.exec(header||'')?.[1];
  if(!token||!c||!equal(sha(token),c.token_hash))fail(401,'Backup recipient authorization required');
  return c;
 }
 proof(c,b){
  if(c.verified)return this.status();
  if(!SHA.test(b?.challenge||'')||!equal(sha(Buffer.from(b.challenge,'hex')),c.challenge_hash)||!SHA.test(b.localProbeHash||''))fail(403,'Local recipient proof failed');
  this.db.tx(()=>{this.db.exec("UPDATE monthly_backup_config SET verified=1,challenge_hash='',challenge_box='',status='RECIPIENT_VERIFIED',updated_at=? WHERE id=1",new Date().toISOString());this.db.audit('monthly_backup_recipient_verified','backup-recipient','backup','Recipient reported encrypted local folder probe');});
  return this.status();
 }
 async activate(b,actor,now=Date.now()){
  this.gate();const c=this.config();
  if(!c?.verified||b?.confirm!=='ACTIVATE MONTHLY BACKUP'||typeof this.storage?.setAlarm!=='function')fail(409,'Verified local recipient, explicit activation and server scheduler are required');
  if(c.active)return this.status(now);
  const month=c.next_month||Capture.monthAt(now);
  // Install the alarm first: failure must not advertise active scheduling.
  await this.storage.setAlarm(Math.max(now+1000,Capture.monthEnd(month)));
  this.db.tx(()=>{this.db.exec("UPDATE monthly_backup_config SET active=1,next_month=?,status='SCHEDULED',error='',updated_at=? WHERE id=1",month,new Date(now).toISOString());this.db.audit('monthly_backup_activated',actor,'backup',month);});
  return this.status(now);
 }
 async deactivate(b,actor){
  this.gate();if(b?.confirm!=='DEACTIVATE MONTHLY BACKUP')fail(400,'Explicit deactivation required');
  if(this.config())this.db.tx(()=>{this.db.exec("UPDATE monthly_backup_config SET active=0,status='PAUSED',updated_at=? WHERE id=1",new Date().toISOString());this.db.audit('monthly_backup_paused',actor,'backup','Existing packages and pinned files retained');});
  await this.storage.deleteAlarm?.();return this.status();
 }
 async revoke(b,actor){
  this.gate();if(b?.confirm!=='REVOKE RECIPIENT ACCESS')fail(400,'Explicit recipient access revocation required');
  if(this.config())this.db.tx(()=>{this.db.exec("UPDATE monthly_backup_config SET token_hash='',challenge_hash='',challenge_box='',verified=0,active=0,status='RECIPIENT_REVOKED',updated_at=? WHERE id=1",new Date().toISOString());this.db.audit('monthly_backup_recipient_revoked',actor,'backup','Recipient credential disabled; evidence retained');});
  await this.storage.deleteAlarm?.();return this.status();
 }
 async beforeMutation(){
  if(!this.enabled)return;
  const now=this.clock(),c=this.config();
  if(!c?.active||!c.next_month||now<Capture.monthEnd(c.next_month))return;
  if(c.status==='CAPTURE_FAILED'&&now-Date.parse(c.updated_at)<MAX_DELAY)return;
  try{await this.run(now);}catch{
   try{this.db.exec("UPDATE monthly_backup_config SET status='CAPTURE_FAILED',error='SCHEDULER_UNAVAILABLE',updated_at=? WHERE id=1",new Date(now).toISOString());}catch{}
   // A failed backup does not silently lose or block a business write.
  }
 }
 async run(now=this.clock()){
  if(!this.enabled)return;
  const c=this.config();
  if(!c?.active||!c.verified||!c.next_month)return;
  if(now<Capture.monthEnd(c.next_month)){await this.storage.setAlarm(Capture.monthEnd(c.next_month));return;}
  // Arm an independent retry before attempting potentially expensive capture.
  await this.storage.setAlarm(now+MAX_DELAY);
  let contentKey,due=c.next_month;
  try{
   const latest=Capture.precedingMonth(now);
   if(due<latest){this.db.tx(()=>{let missed=due,guard=0;while(missed<latest){if(++guard>1200)fail(409,'Excessive missed-month range');if(!this.db.one('SELECT month FROM monthly_backup_packages WHERE month=?',missed))this.db.exec('INSERT OR IGNORE INTO monthly_backup_missed VALUES (?,?,?)',missed,new Date(now).toISOString(),'MISSED_CUTOFF');missed=nextMonth(missed);}this.db.exec("UPDATE monthly_backup_config SET next_month=?,status='MISSED_CUTOFF',updated_at=? WHERE id=1",latest,new Date(now).toISOString());});due=latest;}

   contentKey=randomBytes(32);const recipient=await publicKey(c.public_key);
   const wrappedKey=Buffer.from(await crypto.subtle.encrypt({name:'RSA-OAEP'},recipient,contentKey)).toString('base64');
   Capture.capture(this.db,due,{now:Math.max(now,this.clock()),key:contentKey,wrappedKey,keyFingerprint:c.key_fingerprint,buildId:this.buildId});
   const next=nextMonth(due);
   this.db.tx(()=>{this.db.exec("UPDATE monthly_backup_config SET next_month=?,status='CAPTURED_PENDING_DELIVERY',error='',updated_at=? WHERE id=1",next,new Date(now).toISOString());this.db.audit('monthly_backup_captured','scheduler',due,'Encrypted metadata and immutable source pins');});
   await this.storage.setAlarm(Math.max(now+1000,Capture.monthEnd(next)));
  }catch(e){
   // Preserve any previous immutable package. Never delete data or pretend an
   // incomplete/month-late capture is a successful month-end checkpoint.
   const cause=typeof e?.code==='string'&&/^[A-Z0-9_]{1,80}$/.test(e.code)?e.code:'CAPTURE_FAILED';
   this.db.exec("UPDATE monthly_backup_config SET status='CAPTURE_FAILED',error=?,updated_at=? WHERE id=1",cause,new Date(now).toISOString());
   this.db.audit('monthly_backup_failed','scheduler',due,cause);
  }finally{contentKey?.fill(0);}
 }
 manifest(month){
  if(!monthOK(month))fail(400,'Invalid month');
  const r=this.db.one('SELECT manifest,manifest_hash FROM monthly_backup_packages WHERE month=?',month);
  if(!r)fail(404,'Monthly package not found');
  if(sha(r.manifest)!==r.manifest_hash)fail(503,'Monthly manifest integrity failed');
  return r;
 }
 async release(b,actor){
  this.gate();const month=b?.month;
  if(!monthOK(month)||b.confirm!=='RELEASE SERVER COPY '+month||b.twoIndependentCopies!==true)fail(400,'Explicit verified external retention confirmation required');
  const p=this.manifest(month),d=this.db.one('SELECT * FROM monthly_backup_delivery WHERE month=?',month);
  if(this.db.one('SELECT month FROM monthly_backup_delivery_failures WHERE month=?',month))fail(409,'A local backup failure is unresolved; retain the server evidence');
  if(!d||!d.recipient_proof||!equal(b.manifestHash,p.manifest_hash)||!equal(b.receiptHash,d.receipt_hash))fail(409,'Matching trusted local delivery and manifest anchors required');
  const m=JSON.parse(p.manifest),c=this.config(),health=this.db.one('SELECT * FROM monthly_backup_health WHERE month=?',month);
  if(!c||c.key_fingerprint!==m.recipientKeyFingerprint||!health||Date.now()-Date.parse(health.verified_at)>31*MAX_DELAY||health.receipt_hash!==d.receipt_hash||!await sigOK(c,month,{manifestHash:p.manifest_hash,receiptHash:d.receipt_hash,parts:m.parts.length,pins:m.pins.length,rows:Object.values(m.counts).reduce((n,v)=>n+v,0),status:'ENCRYPTED_CONTENT_VERIFIED',nonce:health.nonce,signature:health.signature}))fail(409,'Fresh recipient verification signature required before release');
  return this.db.tx(()=>{
   if(this.db.one('SELECT month FROM monthly_backup_release WHERE month=?',month))return {alreadyReleased:true};
   this.db.exec('INSERT INTO monthly_backup_release VALUES (?,?,?,?,?)',month,p.manifest_hash,d.receipt_hash,actor,new Date().toISOString());
   this.db.exec('DELETE FROM monthly_backup_parts WHERE month=?',month);this.db.exec('DELETE FROM monthly_backup_pins WHERE month=?',month);
   this.db.audit('monthly_backup_server_copy_released',actor,month,'Explicit two independently retained external copies confirmed');
   return {alreadyReleased:false,externalCopiesDeleted:false,primaryRecordsDeleted:false};
  });
 }
 async encryptedPin(month,index,c){
  const plain=this.part(month,index,true),p=JSON.parse(this.manifest(month).manifest).pins[index-1];
  const key=randomBytes(32),iv=randomBytes(12);
  try{
   const recipient=await publicKey(c.public_key),wrapped=Buffer.from(await crypto.subtle.encrypt({name:'RSA-OAEP'},recipient,key));
   const aes=await crypto.subtle.importKey('raw',key,{name:'AES-GCM'},false,['encrypt']);
   const aad=Buffer.from('SUMOU-PIN-DELIVERY-V2|'+month+'|'+index+'|'+p.digest+'|'+p.bytes+'|'+c.key_fingerprint,'utf8');
   const ciphertext=Buffer.from(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},aes,plain));
   return {format:'sumou-pin-delivery-v2',month,index,digest:p.digest,bytes:p.bytes,keyFingerprint:c.key_fingerprint,wrappedKey:wrapped.toString('base64'),iv:iv.toString('base64'),ciphertext:ciphertext.toString('base64')};
  }finally{key.fill(0);plain.fill(0);}
 }
 part(month,index,pinned=false){
  if(this.db.one('SELECT month FROM monthly_backup_release WHERE month=?',month))fail(404,'Temporary server copy was explicitly released; use verified external copies');
  const m=this.manifest(month),manifest=JSON.parse(m.manifest);
  if(!Number.isSafeInteger(index)||index<1)fail(400,'Invalid package part');
  if(pinned){const p=manifest.pins[index-1];if(!p||p.pin!==index)fail(404,'Pinned part not found');const bytes=Capture.readPin(this.db,month,index);if(!bytes)fail(503,'Pinned evidence missing');return bytes;}
  const p=manifest.parts[index-1],row=this.db.one('SELECT value,digest FROM monthly_backup_parts WHERE month=? AND idx=?',month,index);
  if(!p||p.idx!==index||!row)fail(404,'Encrypted part not found');
  const b=Buffer.from(row.value instanceof ArrayBuffer?new Uint8Array(row.value):row.value);
  if(b.length!==p.bytes||sha(b)!==p.digest||row.digest!==p.digest)fail(503,'Package part integrity failed');
  return b;
 }
 healthChallenge(month,c){
  const m=JSON.parse(this.manifest(month).manifest);if(c.key_fingerprint!==m.recipientKeyFingerprint)fail(403,'Recipient key differs');
  const now=Date.now(),old=this.db.one('SELECT * FROM monthly_backup_health_challenge WHERE month=?',month);
  if(old&&!old.consumed&&old.expires>now)return {nonce:old.nonce,expires:old.expires};
  const nonce=randomBytes(32).toString('hex'),expires=now+10*60*1000;
  this.db.exec('INSERT OR REPLACE INTO monthly_backup_health_challenge VALUES (?,?,?,0)',month,nonce,expires);return {nonce,expires};
 }
 fresh(month,nonce){
  const c=this.db.one('SELECT * FROM monthly_backup_health_challenge WHERE month=?',month);
  return SHA.test(nonce||'')&&c?.nonce===nonce&&!c.consumed&&c.expires>Date.now();
 }
 async reportFailure(month,b,c){
  const p=this.manifest(month),m=JSON.parse(p.manifest);
  if(!['LOCAL_PACKAGE_MISSING','LOCAL_PACKAGE_CORRUPT','LOCAL_ANCHOR_UNAVAILABLE'].includes(b?.code)||b.status!=='CLIENT_VERIFICATION_FAILED'||b.manifestHash!==p.manifest_hash||b.receiptHash!==sha(b.code)||b.parts!==m.parts.length||b.pins!==m.pins.length||b.rows!==Object.values(m.counts).reduce((n,v)=>n+v,0)||c.key_fingerprint!==m.recipientKeyFingerprint||!await sigOK(c,month,b))fail(403,'Signed recipient failure report required');
  if(!this.fresh(month,b.nonce))fail(409,'Fresh local health challenge required');
  return this.db.tx(()=>{
   if(!this.fresh(month,b.nonce))fail(409,'Fresh local health challenge required');
   this.db.exec('UPDATE monthly_backup_health_challenge SET consumed=1 WHERE month=?',month);
   this.db.exec('INSERT OR REPLACE INTO monthly_backup_delivery_failures VALUES (?,?,?,?)',month,b.code,new Date().toISOString(),b.signature);
   this.db.audit('monthly_backup_recipient_failed','backup-recipient',month,b.code);return {status:'RECORDED'};
  });
 }
 async ack(month,b,c){
  const p=this.manifest(month),m=JSON.parse(p.manifest);
  if(!equal(b?.manifestHash,p.manifest_hash)||!SHA.test(b.receiptHash||'')||b.parts!==m.parts.length||b.pins!==m.pins.length||b.rows!==Object.values(m.counts).reduce((a,v)=>a+v,0)||b.status!=='ENCRYPTED_CONTENT_VERIFIED')fail(400,'Complete local verification receipt required');
  if(!c||c.key_fingerprint!==m.recipientKeyFingerprint||!await sigOK(c,month,b))fail(403,'Recipient signature invalid or missing');
  return this.db.tx(()=>{
   const existing=this.db.one('SELECT * FROM monthly_backup_delivery WHERE month=?',month),health=this.db.one('SELECT * FROM monthly_backup_health WHERE month=?',month),failure=this.db.one('SELECT * FROM monthly_backup_delivery_failures WHERE month=?',month);
   if(existing&&existing.receipt_hash!==b.receiptHash)fail(409,'Existing local receipt differs');
   if(!this.fresh(month,b.nonce)){
    if(existing&&health?.nonce===b.nonce&&health.receipt_hash===b.receiptHash&&!failure)return {status:'CLIENT_VERIFIED',alreadyRecorded:true};
    fail(409,'Fresh local health challenge required; old receipt cannot clear a newer failure');
   }
   const verifiedAt=new Date().toISOString();
   this.db.exec('UPDATE monthly_backup_health_challenge SET consumed=1 WHERE month=?',month);
   this.db.exec('INSERT OR REPLACE INTO monthly_backup_health VALUES (?,?,?,?,?)',month,b.nonce,b.receiptHash,b.signature,verifiedAt);
   this.db.exec('DELETE FROM monthly_backup_delivery_failures WHERE month=?',month);
   if(existing){if(!existing.recipient_proof)this.db.exec('UPDATE monthly_backup_delivery SET recipient_proof=? WHERE month=?',b.signature,month);return {status:'CLIENT_VERIFIED',alreadyRecorded:true};}
   this.db.exec('INSERT INTO monthly_backup_delivery (month,manifest_hash,receipt_hash,verified_at,recipient_proof) VALUES (?,?,?,?,?)',month,p.manifest_hash,b.receiptHash,verifiedAt,b.signature);
   this.db.audit('monthly_backup_delivered','backup-recipient',month,'Recipient reported verified encrypted local package');return {status:'CLIENT_VERIFIED',alreadyRecorded:false};
  });
 }
}
module.exports={MonthlyBackupService};
