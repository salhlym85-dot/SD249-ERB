import {Alerts} from './alerts.mjs';
import FileRules from '../public/js/file-rules.js';
import activity from '../server/activity.js';
import DocEvents from '../server/doc-events.js';
import Requests from '../server/requests.js';
import { Buffer } from 'node:buffer';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash, pbkdf2Sync, scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import Access from '../public/js/access-policy.js';
import Integrity from '../server/integrity.js';
import Discuss from '../server/discuss.js';
import Live from '../server/live.js';
import purchaseApproval from '../server/purchase-approval.js';
import attachments from '../server/document-attachments.js';
import Files from '../server/invoice-files.js';
import YearArchive from '../server/year-archive.js';
import RestoreEvidence from '../server/restore-evidence.js';
import MonthlyBackup from '../server/monthly-backup-service.js';
import AccountingReset from '../server/accounting-reset.js';
import ZatcaStore from '../server/zatca-store.js';
import ZatcaAdvanceReservation from '../server/zatca-advance-reservation.js';
import ZatcaAdvanceRecognitionRecord from '../server/zatca-advance-recognition-record.js';
import ZatcaPreflight from '../server/zatca-erp-preflight.js';
import ZatcaPreflightXml from '../server/zatca-preflight-xml.js';
import ZatcaAccounting from '../server/zatca-accounting-plan.js';
import ZatcaFulfillment from '../server/zatca-fulfillment-candidate.js';
import ZatcaOnboarding from '../server/zatca-onboarding-profile.js';
import FiscalPostingReceipt from '../server/zatca-posting-receipt.js';

export const LIMITS=Object.freeze({dataBytes:12*1024*1024,bodyBytes:16*1024*1024,authBytes:16*1024,historyBytes:256*1024*1024,revisions:300,daily:400,sessions:8,securityLogs:10000,rateKeys:15000,users:250});
const SESSION_MS=12*3600e3, WINDOW_MS=15*60e3, COOKIE='__Host-erp_sid';
const KDF_ITERATIONS=600000, CHUNK=1024*1024;
const SCRYPT_OPTIONS=Object.freeze({N:32768,r:8,p:3,maxmem:48*1024*1024});
const BASE_META=Object.freeze({rev:0,savedBy:'',savedAt:''});
export const SEC_HEADERS=Object.freeze({'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','X-Frame-Options':'SAMEORIGIN','Permissions-Policy':'camera=(self), microphone=(self), geolocation=()','X-Robots-Tag':'noindex, nofollow, noarchive','Cross-Origin-Resource-Policy':'same-origin','Strict-Transport-Security':'max-age=31536000'});
export const LOGIN_CSP="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const response=(status,data,extra={})=>new Response(JSON.stringify(data),{status,headers:{...SEC_HEADERS,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...extra}});
const fail=(status,error,extra={})=>response(status,{error,...extra});
const problem=(code,message)=>Object.assign(new Error(message),{code});
const cookie=(id,seconds)=>COOKIE+'='+id+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+Math.floor(seconds);
const validUsername=u=>typeof u==='string'&&/^[A-Za-z0-9._-]{3,40}$/.test(u);
const validPassword=p=>typeof p==='string'&&p.length>=10&&p.length<=200;
const validData=d=>d&&typeof d==='object'&&!Array.isArray(d)&&Array.isArray(d.coa)&&Array.isArray(d.journal);
const publicUser=u=>({employeeId:u.employeeId||'',username:u.username,name:u.name,role:u.role,disabledWorkspaces:u.disabledWorkspaces||[],permissions:Access.permissions(u),actionPermissions:Access.actionPermissions(u),disabled:!!u.disabled,createdAt:u.createdAt,lastLogin:u.lastLogin||''});
const digest=x=>createHash('sha256').update(x).digest('hex');
const safeEqual=(a,b)=>typeof a==='string'&&typeof b==='string'&&timingSafeEqual(Buffer.from(digest(a),'hex'),Buffer.from(digest(b),'hex'));
const stamp=()=>new Date().toISOString();
const userKey=x=>String(x??'').toLowerCase();
const revName=r=>'rev-'+String(r).padStart(8,'0')+'.json.gz';
const blobBytes=b=>b instanceof ArrayBuffer?Buffer.from(b):Buffer.from(b);
const asBlob=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);

export function hashPassword(password){
 const salt=randomBytes(16),derived=scryptSync(password,salt,32,SCRYPT_OPTIONS);
 return 'scrypt-32768-8-3$'+salt.toString('hex')+'$'+derived.toString('hex');
}
export function verifyPassword(password,stored){
 const m=typeof stored==='string'&&/^scrypt-32768-8-3\$([a-f0-9]{32})\$([a-f0-9]{64})$/.exec(stored);
 const legacy=typeof stored==='string'&&/^pbkdf2\$sha256\$600000\$([a-f0-9]{32})\$([a-f0-9]{64})$/.exec(stored);
 const match=m||legacy,salt=match?Buffer.from(match[1],'hex'):Buffer.alloc(16);
 const expected=match?Buffer.from(match[2],'hex'):Buffer.alloc(32);
 const valid=typeof password==='string'&&password.length<=200,pw=valid?password:'invalid-password';
 // Legacy hashes remain usable on a runtime supporting that PBKDF2 work factor.
 // Never silently lower the configured work factor or store a weak hash.
 const result=legacy?pbkdf2Sync(pw,salt,KDF_ITERATIONS,32,'sha256'):scryptSync(pw,salt,32,SCRYPT_OPTIONS);
 return !!(match&&valid&&timingSafeEqual(result,expected));
}

async function body(req,limit=LIMITS.bodyBytes){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))throw problem(415,'Content-Type must be application/json');
 const length=Number(req.headers.get('content-length')||0);if(Number.isFinite(length)&&length>limit)throw problem(413,'Request exceeds the free hosting size limit');
 if(!req.body)return {};
 const reader=req.body.getReader();const chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw problem(413,'Request exceeds the free hosting size limit');}chunks.push(value)}}finally{reader.releaseLock();}
 let b;try{b=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}')}catch{throw problem(400,'Request is not valid JSON')}
 if(!b||typeof b!=='object'||Array.isArray(b))throw problem(400,'JSON object required');
 return b;
}
async function backupBody(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))throw problem(415,'Content-Type must be application/json');
 if(Number(req.headers.get('content-length')||0)>LIMITS.authBytes)throw problem(413,'Backup request too large');
 if(!req.body)return {};
 const reader=req.body.getReader(),parts=[];let size=0,timer,timedOut=false;
 const stop=new Promise((_,reject)=>{timer=setTimeout(()=>{timedOut=true;reader.cancel().catch(()=>{});reject(problem(408,'Backup request body timed out'));},5000);});
 try{for(;;){const {done,value}=await Promise.race([reader.read(),stop]);if(timedOut)throw problem(408,'Backup request body timed out');if(done)break;size+=value.length;if(size>LIMITS.authBytes){await reader.cancel();throw problem(413,'Backup request too large');}parts.push(value);}const b=JSON.parse(Buffer.concat(parts).toString('utf8')||'{}');if(!b||typeof b!=='object'||Array.isArray(b))throw problem(400,'JSON object required');return b;}
 catch(e){throw e?.code?e:problem(400,'Invalid backup request body');}finally{clearTimeout(timer);reader.releaseLock();}
}
async function rawBody(req,limit){
 if(!req.body)return Buffer.alloc(0);
 const reader=req.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw problem(413,'Too large');}chunks.push(value);}}finally{reader.releaseLock();}
 return Buffer.concat(chunks);
}
export function hardenRequest(req){
 const method=req.method,origin=req.headers.get('origin'),site=req.headers.get('sec-fetch-site');
 if(method!=='GET'&&method!=='HEAD'){
  if(origin&&origin!==new URL(req.url).origin)return fail(403,'Origin not allowed');
  if(site&&site!=='same-origin'&&site!=='none')return fail(403,'Cross-site request denied');
  if(req.headers.get('x-erp')!=='1')return fail(403,'Missing request header');
 }
 return null;
}

// The same SQL store is exercised in tests using a real SQLite database.
// Every company revision and its history are committed in one synchronous transaction.
export class ErpStore{
 constructor(storage){
  this.storage=storage;this.sql=storage.sql;
  this.tx(()=>{
   this.exec('CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY CHECK(id=1), rev INTEGER NOT NULL, savedBy TEXT NOT NULL, savedByUser TEXT NOT NULL, savedAt TEXT NOT NULL, bytes INTEGER NOT NULL)');
   this.exec("INSERT OR IGNORE INTO meta VALUES (1,0,'','','',0)");
   this.exec('CREATE TABLE IF NOT EXISTS doc_events (id TEXT PRIMARY KEY, at TEXT NOT NULL, section TEXT NOT NULL, doc_id TEXT NOT NULL, payload TEXT NOT NULL)');
   this.exec('CREATE INDEX IF NOT EXISTS doc_events_doc ON doc_events(section,doc_id)');
   this.exec('CREATE TABLE IF NOT EXISTS snapshots (rev INTEGER PRIMARY KEY, savedAt TEXT NOT NULL, savedBy TEXT NOT NULL, savedByUser TEXT NOT NULL, bytes INTEGER NOT NULL, storedBytes INTEGER NOT NULL, digest TEXT NOT NULL, note TEXT NOT NULL)');
   this.exec('CREATE TABLE IF NOT EXISTS chunks (rev INTEGER NOT NULL, idx INTEGER NOT NULL, value BLOB NOT NULL, PRIMARY KEY(rev,idx))');
   this.exec('CREATE TABLE IF NOT EXISTS attachment_blobs (digest TEXT PRIMARY KEY, bytes INTEGER NOT NULL, value BLOB NOT NULL)');
   this.exec('CREATE TABLE IF NOT EXISTS packed_snapshots (rev INTEGER PRIMARY KEY, bytes INTEGER NOT NULL)');
   this.exec('CREATE TABLE IF NOT EXISTS snapshot_attachments (rev INTEGER NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(rev,digest))');
   this.exec('CREATE INDEX IF NOT EXISTS attachment_snapshot_lookup ON snapshot_attachments(digest)');
   this.exec('CREATE TABLE IF NOT EXISTS daily (day TEXT PRIMARY KEY, rev INTEGER NOT NULL)');
   this.exec('CREATE TABLE IF NOT EXISTS year_archives (year INTEGER PRIMARY KEY, archivedAt TEXT NOT NULL, bytes INTEGER NOT NULL, digest TEXT NOT NULL)');
   this.exec('CREATE TABLE IF NOT EXISTS year_chunks (year INTEGER NOT NULL, idx INTEGER NOT NULL, value BLOB NOT NULL, PRIMARY KEY(year,idx))');
   this.exec('CREATE TABLE IF NOT EXISTS users (key TEXT PRIMARY KEY, payload TEXT NOT NULL)');
   this.exec('CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, username TEXT NOT NULL, exp INTEGER NOT NULL)');
   this.exec('CREATE INDEX IF NOT EXISTS session_user ON sessions(username,exp)');
   this.exec('CREATE INDEX IF NOT EXISTS session_exp ON sessions(exp)');
   this.exec('CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)');
   this.exec('CREATE INDEX IF NOT EXISTS attempts_exp ON attempts(until)');
   this.exec('CREATE TABLE IF NOT EXISTS security (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, action TEXT NOT NULL, actor TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL)');
  });
  // Invoice files are kept beside the company data, which has its own size limit.
  this.files=new Files.InvoiceFiles(this,{storeLimit:850*1024*1024,capacity:bytes=>{
   const physical=this.storage.sql.databaseSize;
   return !Number.isSafeInteger(physical)||physical+bytes+1024*1024<=850*1024*1024;
  },data:()=>this.current().data,archives:()=>this.rows('SELECT year FROM year_archives ORDER BY year DESC').map(r=>this.loadYear(r.year)),audit:(...a)=>this.audit(...a)});
  this.zatca=new ZatcaStore.FiscalStore(this);
 }
 exec(sql,...args){return this.sql.exec(sql,...args)}
 rows(sql,...args){return this.exec(sql,...args).toArray()}
 one(sql,...args){return this.rows(sql,...args)[0]??null}
 tx(fn){return this.storage.transactionSync(fn)}
 meta(){const {id,...m}=this.one('SELECT * FROM meta WHERE id=1');return m.rev===0?{...BASE_META}:m}
 snapshot(revision){
  const s=this.one('SELECT * FROM snapshots WHERE rev=?',revision);if(!s)return null;
  const chunks=this.rows('SELECT value FROM chunks WHERE rev=? ORDER BY idx',revision);
  if(!chunks.length)throw problem(503,'Stored company data is incomplete; contact the administrator');
  const encoding=this.one('SELECT bytes FROM packed_snapshots WHERE rev=?',revision);
  try{
   const limit=encoding?LIMITS.bodyBytes:LIMITS.dataBytes;
   const text=gunzipSync(Buffer.concat(chunks.map(x=>blobBytes(x.value))),{maxOutputLength:limit});
   if(text.length!==(encoding?.bytes??s.bytes)||digest(text)!==s.digest)throw Error('Snapshot checksum mismatch');
   let result=JSON.parse(text.toString('utf8'));
   if(encoding){
    result=attachments.unpackFiles(result,id=>{
     const row=this.one('SELECT b.value FROM attachment_blobs AS b JOIN snapshot_attachments AS a ON a.digest=b.digest WHERE a.rev=? AND b.digest=?',revision,id);
     return row?blobBytes(row.value):null;
    });
    if(Buffer.byteLength(JSON.stringify(result),'utf8')!==s.bytes)throw Error('Snapshot size mismatch');
   }
   if(!validData(result))throw Error('Invalid snapshot format');
   return result;
  }catch{throw problem(503,'Stored company data failed integrity verification');}
 }
 current(){const meta=this.meta();if(!meta.rev)return {meta,data:null};const data=this.snapshot(meta.rev);if(!data)throw problem(503,'Company revision is missing');return {meta,data}}
 removeSnapshot(rev){
  this.exec('DELETE FROM daily WHERE rev=?',rev);
  this.exec('DELETE FROM snapshot_attachments WHERE rev=?',rev);
  this.exec('DELETE FROM packed_snapshots WHERE rev=?',rev);
  this.exec('DELETE FROM chunks WHERE rev=?',rev);
  this.exec('DELETE FROM snapshots WHERE rev=?',rev);
 }
 pruneUnusedAttachments(){
  const monthly=this.one("SELECT name FROM sqlite_master WHERE type='table' AND name='monthly_backup_pins'");
  this.exec('DELETE FROM attachment_blobs WHERE NOT EXISTS (SELECT 1 FROM snapshot_attachments AS a WHERE a.digest=attachment_blobs.digest)'+(monthly?" AND NOT EXISTS (SELECT 1 FROM monthly_backup_pins p WHERE p.source='attachment_blobs' AND p.source_key=json_array(attachment_blobs.digest))":""));
 }
 storageBytes(){
  const snapshots=Number(this.one('SELECT COALESCE(SUM(storedBytes),0) AS n FROM snapshots').n);
  const physicalFiles=Number(this.one('SELECT COALESCE(SUM(bytes),0) AS n FROM attachment_blobs').n);
  const files=Number(this.one('SELECT COALESCE(SUM(bytes),0) AS n FROM attachment_blobs WHERE EXISTS(SELECT 1 FROM snapshot_attachments a WHERE a.digest=attachment_blobs.digest)').n);
  return {total:snapshots+files,files,pinnedExclusiveBytes:physicalFiles-files};
 }
 prune(rev){
  this.exec('DELETE FROM daily WHERE day NOT IN (SELECT day FROM daily ORDER BY day DESC LIMIT ?)',LIMITS.daily);
  for(const x of this.rows('SELECT rev FROM snapshots WHERE rev NOT IN (SELECT rev FROM snapshots ORDER BY rev DESC LIMIT ?) AND rev NOT IN (SELECT rev FROM daily)',LIMITS.revisions))this.removeSnapshot(x.rev);
  this.pruneUnusedAttachments();
  let total=this.storageBytes().total;
  if(total>LIMITS.historyBytes){
   for(const x of this.rows('SELECT rev FROM snapshots WHERE rev<>? ORDER BY rev',rev)){
    if(total<=LIMITS.historyBytes)break;
    this.removeSnapshot(x.rev);
    this.pruneUnusedAttachments();
    total=this.storageBytes().total;
   }
  }
 }
 /* Year archives: written before the live data changes, removed if that change fails. */
 saveYear(year,archive){
  const text=Buffer.from(JSON.stringify(archive),'utf8'),zipped=gzipSync(text,{level:6});
  this.tx(()=>{
   this.exec('DELETE FROM year_chunks WHERE year=?',year);this.exec('DELETE FROM year_archives WHERE year=?',year);
   this.exec('INSERT INTO year_archives VALUES (?,?,?,?)',year,stamp(),text.length,digest(text));this.files.year(year,archive);
   for(let start=0,i=0;start<zipped.length;start+=CHUNK,i++)this.exec('INSERT INTO year_chunks VALUES (?,?,?)',year,i,asBlob(zipped.subarray(start,start+CHUNK)));
  });
 }
 loadYear(year){
  const row=this.one('SELECT * FROM year_archives WHERE year=?',year);if(!row)return null;
  const chunks=this.rows('SELECT value FROM year_chunks WHERE year=? ORDER BY idx',year);
  const text=gunzipSync(Buffer.concat(chunks.map(x=>blobBytes(x.value))));
  if(text.length!==row.bytes||digest(text)!==row.digest)throw problem(503,'The stored year archive failed integrity verification');
  return JSON.parse(text.toString('utf8'));
 }
 hasYear(year){return !!this.one('SELECT year FROM year_archives WHERE year=?',year);}
 deleteYear(year){this.tx(()=>{this.exec('DELETE FROM year_chunks WHERE year=?',year);this.exec('DELETE FROM year_archives WHERE year=?',year);this.files.year(year,null);});}
 commit(data,old,user,note,{strict=false,accountingReset=false,event='save',locks=!strict,guardUser=user,archived=null,fiscalReceiptPermit=null,localFiscalFinalize=null,advanceRecognitionPermit=null,localAdvanceFinalize=null}={}){
  if(localAdvanceFinalize&&(!ZatcaAdvanceRecognitionRecord.isPermit(advanceRecognitionPermit)||typeof localAdvanceFinalize!=='function'||localFiscalFinalize))throw problem(403,'Local advance recognition test permit required');
  if(localFiscalFinalize&&(!FiscalPostingReceipt.isPermit(fiscalReceiptPermit)||typeof localFiscalFinalize!=='function'))throw problem(403,'Local fiscal test permit required');
  if(!validData(data))throw problem(400,'Not valid ERP data (chart of accounts or journal missing)');
  let salesApprovals=[];
  Requests.protectVouchers(this,old.data,data);
  ZatcaAdvanceReservation.guard(this.zatca,data,old.meta.rev+1,advanceRecognitionPermit);
  Integrity.guard(data,old.data,{strict,accountingReset,locks,storedProblem:f=>this.files.recordProblem(f),user:guardUser,archived,fiscalReceiptPermit,advanceRecognitionPermit,onSalesApprovals:records=>{salesApprovals=records;}});
  const raw=Buffer.from(JSON.stringify(data),'utf8');if(raw.length>LIMITS.dataBytes)throw problem(413,'Company data exceeds the 12 MiB free deployment limit. Export a verified backup before migrating to a larger host.');
  const packed=attachments.packFiles(data);
  const payload=packed.files.size?Buffer.from(JSON.stringify(packed.snapshot),'utf8'):raw;
  if(payload.length>LIMITS.bodyBytes)throw problem(413,'Company data exceeds the snapshot storage limit');
  const zipped=gzipSync(payload,{level:6}),sum=digest(payload);
  const meta={rev:old.meta.rev+1,savedBy:user.name||user.username,savedByUser:user.username,savedAt:stamp(),bytes:raw.length};
  // A concurrent revision is never written over, including during restore.
  if(this.meta().rev!==old.meta.rev)throw problem(409,'Newer data exists on the server');
  this.tx(()=>{
   this.exec('INSERT INTO snapshots VALUES (?,?,?,?,?,?,?,?)',meta.rev,meta.savedAt,meta.savedBy,meta.savedByUser,meta.bytes,zipped.length,sum,String(note||'').slice(0,1500));
   if(packed.files.size){
    this.exec('INSERT INTO packed_snapshots VALUES (?,?)',meta.rev,payload.length);
    for(const [id,bytes] of packed.files){
     if(!this.one('SELECT digest FROM attachment_blobs WHERE digest=?',id))
      this.exec('INSERT INTO attachment_blobs VALUES (?,?,?)',id,bytes.length,asBlob(bytes));
     this.exec('INSERT INTO snapshot_attachments VALUES (?,?)',meta.rev,id);
    }
   }
   this.files.record(meta.rev,data,old.data);
   for(let start=0,i=0;start<zipped.length;start+=CHUNK,i++)this.exec('INSERT INTO chunks VALUES (?,?,?)',meta.rev,i,asBlob(zipped.subarray(start,start+CHUNK)));
   this.exec('INSERT OR REPLACE INTO daily VALUES (?,?)',meta.savedAt.slice(0,10),meta.rev);
   this.exec('UPDATE meta SET rev=?,savedBy=?,savedByUser=?,savedAt=?,bytes=? WHERE id=1',meta.rev,meta.savedBy,meta.savedByUser,meta.savedAt,meta.bytes);
   this.prune(meta.rev);
   if(Date.now()-(this.swept||0)>3600e3){this.swept=Date.now();this.files.sweep(this.rows('SELECT rev FROM snapshots').map(r=>r.rev));}
   this.audit(event,user.username,'company','revision '+meta.rev);
   if(localFiscalFinalize)localFiscalFinalize(meta.rev);
   if(localAdvanceFinalize)localAdvanceFinalize(meta.rev);
   for(const record of salesApprovals)this.audit('sales_control_override',user.username,record.ref,`${record.kind}: ${record.checks.join(', ')}; revision ${meta.rev}`);
  });
  return meta;
 }
 user(name){const r=this.one('SELECT payload FROM users WHERE key=?',userKey(name));return r?JSON.parse(r.payload):null}
 users(){return this.rows('SELECT payload FROM users ORDER BY key').map(r=>JSON.parse(r.payload))}
 countUsers(){return Number(this.one('SELECT COUNT(*) AS n FROM users').n)}
 saveUser(u){this.exec('INSERT OR REPLACE INTO users VALUES (?,?)',userKey(u.username),JSON.stringify(u))}
 audit(action,actor,target,detail=''){
  this.exec('INSERT INTO security(at,action,actor,target,detail) VALUES (?,?,?,?,?)',stamp(),String(action).slice(0,80),String(actor).slice(0,80),String(target).slice(0,100),String(detail).slice(0,2000));
  const last=this.one('SELECT MAX(id) AS id FROM security').id||0;
  if(last>LIMITS.securityLogs)this.exec('DELETE FROM security WHERE id<=?',last-LIMITS.securityLogs);
 }
 newSession(username){
  const now=Date.now();this.exec('DELETE FROM sessions WHERE exp<=?',now);
  const old=this.rows('SELECT hash FROM sessions WHERE username=? ORDER BY exp DESC',username);
  for(const x of old.slice(LIMITS.sessions-1))this.exec('DELETE FROM sessions WHERE hash=?',x.hash);
  const id=randomBytes(32).toString('hex');this.exec('INSERT INTO sessions VALUES (?,?,?)',digest(id),username,now+SESSION_MS);return id;
 }
 session(req){
  const m=new RegExp('(?:^|;\\s*)'+COOKIE+'=([a-f0-9]{64})(?:;|$)').exec(req.headers.get('cookie')||'');if(!m)return null;
  const hash=digest(m[1]),s=this.one('SELECT * FROM sessions WHERE hash=?',hash);if(!s||s.exp<=Date.now())return null;
  const u=this.user(s.username);if(!u||u.disabled)return null;return {u,hash};
 }
 revoke(username,except=''){this.exec('DELETE FROM sessions WHERE username=? AND hash<>?',username,except)}
 loginRate(keys){
  const now=Date.now();let allowed=true;this.tx(()=>{
   this.exec('DELETE FROM attempts WHERE until<=?',now);
   const count=Number(this.one('SELECT COUNT(*) AS n FROM attempts').n);
   const rows=keys.map(([k,limit])=>[k,limit,this.one('SELECT n,until FROM attempts WHERE key=?',k)]);
   if(rows.some(([,limit,r])=>r&&r.n>=limit)||count+rows.filter(([, ,r])=>!r).length>LIMITS.rateKeys){allowed=false;return}
   for(const [k,,r] of rows)this.exec('INSERT OR REPLACE INTO attempts VALUES (?,?,?)',k,(r?.n||0)+1,r?.until??now+WINDOW_MS);
  });return allowed;
 }
 clearRate(keys){for(const k of keys)this.exec('DELETE FROM attempts WHERE key=?',k)}
 history(){
  const revisions=this.rows('SELECT rev FROM snapshots ORDER BY rev DESC LIMIT 200').map(x=>revName(x.rev));
  const daily=this.rows('SELECT day FROM daily ORDER BY day DESC LIMIT 120').map(x=>x.day+'.json.gz');
  const log=this.rows('SELECT rev,savedAt AS at,savedByUser AS user,bytes,note FROM snapshots ORDER BY rev DESC LIMIT 500');
  const usage=this.storageBytes();
  return {current:this.meta(),revisions,daily,log,storage:{maxDataBytes:LIMITS.dataBytes,historyBytes:usage.total,attachmentBytes:usage.files,pinnedExclusiveBytes:usage.pinnedExclusiveBytes,maxHistoryBytes:LIMITS.historyBytes,freeHosting:true}};
 }
 backup(name){
  if(/^rev-\d{8}\.json\.gz$/.test(name))return this.snapshot(Number(name.slice(4,12)));
  if(/^\d{4}-\d{2}-\d{2}\.json\.gz$/.test(name)){const row=this.one('SELECT rev FROM daily WHERE day=?',name.slice(0,10));return row?this.snapshot(row.rev):null}
  return null;
 }
}

// Only this engine handles /api requests. All checks run on the trusted server.
export class ErpEngine{
 // Short per-user bursts for routes that add stored records (kept in memory; reset when the object sleeps).
 burst(key,limit,ms=60e3){const now=Date.now(),map=this.bursts||=new Map();let b=map.get(key);if(!b||now-b.t>=ms)b={n:0,t:now};b.n++;if(map.size>20000&&!map.has(key))map.delete(map.keys().next().value);map.set(key,b);return b.n>limit;}
 constructor(storage,env,background=promise=>void promise){this.background=background;this.store=new ErpStore(storage);this.discuss=new Discuss.DiscussService(this.store,()=>this.store.users(),(...a)=>this.store.audit(...a));this.env=env;this.monthly=new MonthlyBackup.MonthlyBackupService(this.store,{enabled:env.MONTHLY_BACKUP_V2_ENABLED==='1',buildId:String(env.CF_VERSION_METADATA?.id||'UNVERIFIED_LOCAL_BUILD').replace(/[^a-zA-Z0-9_.-]/g,'').slice(0,80)||'UNVERIFIED_LOCAL_BUILD'});this.tail=Promise.resolve();this.largeReads=0;
  // Open live connections; the Durable Object replaces this list with its own.
  this.sockets=()=>[];
  this.live=this.discuss.connect(new Live.LiveHub(()=>this.sockets(),d=>this.liveUser(d)));
 }
 liveUser(data){
  const s=this.store.one('SELECT username,exp FROM sessions WHERE hash=?',String(data.session||''));if(!s||s.exp<=Date.now())return null;
  const u=this.store.user(s.username);
  return u&&!u.disabled&&Access.discussionRouteEnabled(this.workspaceUser(u),'discuss/live')?u:null;
 }
 /* Checks a request for a live connection; accept(data) completes it. */
 openLive(req,accept){
  if(req.method!=='GET'||String(req.headers.get('upgrade')).toLowerCase()!=='websocket')return fail(400,'A live connection is required');
  // A WebSocket is not covered by the usual cross-site checks, so the page's own address is required.
  if(req.headers.get('origin')!==new URL(req.url).origin)return fail(403,'Origin not allowed');
  const s=this.store.session(req);if(!s)return fail(401,'Please sign in');
  const data={username:s.u.username,session:s.hash};
  if(!this.liveUser(data))return fail(403,'Discussion is disabled for this company');
  return accept(data);
 }
 async alarm(){
  const queued=this.tail.then(()=>this.monthly.run());this.tail=queued.catch(()=>{});return queued;
 }
 async delivery(req,parsed={}){
  try{
   const invalid=hardenRequest(req);if(invalid)return invalid;
   const c=this.monthly.authorize(req.headers.get('authorization'));
   const path=new URL(req.url).pathname.replace(/^\/api\/monthly-backup\/delivery\//,'');
   const method=req.method;
   if(path==='challenge'&&method==='GET')return response(200,{verified:!!c.verified,encryptedChallenge:c.challenge_box||'',keyFingerprint:c.key_fingerprint});
   if(path==='prove'&&method==='POST')return response(200,this.monthly.proof(c,parsed));
   if(!c.verified)return fail(403,'Recipient verification required');
   if(path==='status'&&method==='GET')return response(200,this.monthly.status());
   const m=/^(\d{4}-\d{2})\/(manifest|part|pin|ack|failure|health-challenge)(?:\/(\d{1,6}))?$/.exec(path);
   if(!m)return fail(404,'Unknown backup delivery route');
   if(m[2]==='health-challenge'&&method==='GET'&&!m[3])return response(200,this.monthly.healthChallenge(m[1],c));
   if(m[2]==='manifest'&&method==='GET'&&!m[3]){const p=this.monthly.manifest(m[1]);return new Response(p.manifest,{headers:{...SEC_HEADERS,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Backup-Manifest-SHA256':p.manifest_hash}});}
   if(m[2]==='pin'&&method==='GET'&&m[3])return response(200,await this.monthly.encryptedPin(m[1],Number(m[3]),c));
   if(m[2]==='part'&&method==='GET'&&m[3]){const bytes=this.monthly.part(m[1],Number(m[3]),false);return new Response(bytes,{headers:{...SEC_HEADERS,'Content-Type':'application/octet-stream','Cache-Control':'no-store'}});}
   if(m[2]==='failure'&&method==='POST'&&!m[3])return response(200,await this.monthly.reportFailure(m[1],parsed,c));
   if(m[2]==='ack'&&method==='POST'&&!m[3])return response(200,await this.monthly.ack(m[1],parsed,c));
   return fail(405,'Method not allowed');
  }catch(e){return fail([400,401,403,404,405,409,413,415,503].includes(e?.code)?e.code:503,[400,401,403,404,405,409,413,415,503].includes(e?.code)?e.message:'Monthly package unavailable or integrity failure');}
 }
 async fetch(req){
  if(new URL(req.url).pathname.startsWith('/api/monthly-backup/delivery/')){
   let parsed={};
   const invalid=hardenRequest(req);if(invalid)return invalid;
   if(req.method==='POST'){
    try{this.monthly.authorize(req.headers.get('authorization'));}catch(e){return fail(e.code||403,e.message);}
    if(!/^\/api\/monthly-backup\/delivery\/(prove|\d{4}-\d{2}\/(ack|failure))$/.test(new URL(req.url).pathname))return fail(404,'Unknown backup delivery route');
    if((this.backupReads||0)>=2)return fail(429,'Too many backup delivery requests');this.backupReads=(this.backupReads||0)+1;
    try{parsed=await backupBody(req);}catch(e){return fail(e.code||400,e.message);}finally{this.backupReads--;}
   }
   const queued=this.tail.then(()=>this.delivery(req,parsed));this.tail=queued.catch(()=>{});return queued;
  }
  // Read bounded request bodies before queueing; a slow upload must not block the company object.
  // Authorization is checked again after parsing and inside the serialized mutation stage.
  let parsed={};const path=new URL(req.url).pathname,method=req.method;
  if(path.startsWith('/api/')&&method!=='GET'&&method!=='HEAD'){
   const invalid=hardenRequest(req);if(invalid)return invalid;
   const session=this.store.session(req),large=path==='/api/data'&&['PUT','PATCH'].includes(method),discussion=path.startsWith('/api/discuss/'),upload=discussion&&method==='POST'&&/\/messages\/?$/.test(path),bounded=large||upload;
   if(path!=='/api/setup'&&path!=='/api/login'&&path!=='/api/logout'&&!session)return fail(401,'Please sign in');
   if(large&&method==='PUT'&&session?.u.role!=='admin')return fail(403,'Administrator only');
   if(large&&method==='PATCH'&&!Object.keys(Access.modules).some(m=>Access.can(session?.u,m,'write')))return fail(403,'View-only users cannot save changes');
   if(bounded&&this.largeReads>=2)return fail(503,'Server is processing uploads; retry shortly');if(bounded)this.largeReads++;
   if(method==='PUT'&&/^\/api\/files\/upload\//.test(path)){
    // One part of an invoice file, as plain bytes.
    try{parsed={raw:await rawBody(req,FileRules.PART)}}catch(e){return fail(e?.code===413?413:400,FileRules.text('interrupted'),{reason:'interrupted'})}finally{if(bounded)this.largeReads--}
   }else try{if(path!=='/api/logout')parsed=await body(req,path==='/api/requests'?1500000:large?LIMITS.bodyBytes:upload?Discuss.LIMITS.bodyBytes:discussion&&method==='PATCH'&&path.startsWith('/api/discuss/profile/')?Discuss.LIMITS.profileBodyBytes:discussion?80*1024:LIMITS.authBytes)}
   catch(e){return fail([400,413,415].includes(e?.code)?e.code:400,e?.message||'Invalid request')}finally{if(bounded)this.largeReads--}
  }
  const queued=this.tail.then(async()=>{
   if(this.monthly.enabled&&method!=='GET'&&method!=='HEAD'&&!path.startsWith('/api/monthly-backup/')&&this.store.session(req)){
    await this.monthly.beforeMutation();
   }
   return this.handle(req,parsed);
  });this.tail=queued.catch(()=>{});return queued;
 }
 workspaceUser(user){
  if(!user)return user;
  const revision=this.store.meta().rev;
  if(this.workspaceRevision!==revision){
   this.workspaceConfig=Access.disabledWorkspaces(this.store.current().data);
   this.workspaceRevision=revision;
  }
  return {...user,disabledWorkspaces:this.workspaceConfig};
 }
 async handle(req,parsed){
  const S=this.store,url=new URL(req.url),method=req.method,route=url.pathname.slice(5).replace(/\/+$/,'');let me,phase='request',setupDiagnostic=false;
  try{
   if(url.pathname==='/__erp_internal_session')return new Response(null,{status:S.session(req)?204:401,headers:{'Cache-Control':'no-store'}});
   if(!url.pathname.startsWith('/api/'))return fail(404,'Not found');
   const invalid=hardenRequest(req);if(invalid)return invalid;
   let sess=S.session(req);me=sess?.u;
   if(me?.role==='employee'&&!Access.employeeRoute(method,route))return fail(403,'Not available to employee logins');
   if(route==='self/profile'&&method==='GET'){if(!me)return fail(401,'Please sign in');return response(200,Access.selfProfile(S.current().data,me));}
   if((route==='self/attendance'||route==='self/documents')&&method==='GET'){if(!me)return fail(401,'Please sign in');return response(200,(route==='self/attendance'?Access.selfAttendance:Access.selfDocuments)(S.current().data,me));}
   if(route.startsWith('self/documents/')&&method==='GET'){if(!me)return fail(401,'Please sign in');const id=route.slice(15),doc=Access.selfDocument(S.current().data,me,id);if(!doc)return fail(404,'Document not found');S.audit('employee_document_download',me.username,id);return response(200,doc);}
   const need=role=>!me?fail(401,'Please sign in'):role==='admin'&&me.role!=='admin'?fail(403,'Administrator only'):role==='edit'&&!Object.keys(Access.modules).some(m=>Access.can(me,m,'write'))?fail(403,'View-only users cannot save changes'):null;
   const ip=String(req.headers.get('cf-connecting-ip')||'unknown').slice(0,64);
   const logged=u=>response(200,{user:publicUser(u)},{'Set-Cookie':cookie(S.newSession(u.username),SESSION_MS/1000)});
   const input=()=>parsed;
   const recheck=()=>{const fresh=S.session(req);if(!fresh)throw problem(401,'Session expired');return fresh.u};
   if(route==='monthly-backup/status'&&method==='GET'){const denied=need('admin');return denied||response(200,this.monthly.status());}
   if(['monthly-backup/configure','monthly-backup/activate','monthly-backup/deactivate','monthly-backup/release','monthly-backup/revoke'].includes(route)&&method==='POST'){
    const denied=need('admin');if(denied)return denied;const admin=recheck();
    const task=route.slice('monthly-backup/'.length);
    return response(200,await this.monthly[task](parsed,admin.username));
   }
   const zDraft=/^zatca\/preflight\/(so|direct)\/([A-Za-z0-9_.-]{1,200})$/.exec(route);
   if(zDraft&&method==='GET'){
    const denied=need();if(denied)return denied;
    const company=S.current();
    if(!Access.can(Access.workspaceUser(recheck(),company.data),'sales'))return fail(403,'Sales access required');
    try{
     const prepared=ZatcaPreflight.prepare(company.data,zDraft[1],zDraft[2],company.meta.rev);
     prepared.output.accountingValidation=ZatcaAccounting.diagnostic(company.data,prepared);
     prepared.output.fulfillmentValidation=ZatcaFulfillment.diagnostic(company.data,prepared);
     const out=await ZatcaPreflightXml.validate(prepared,this.zatcaVerifier);
     const latest=S.current();if(!Access.can(Access.workspaceUser(recheck(),latest.data),'sales'))return fail(403,'Sales access required');
     if(latest.meta.rev!==out.revision)return fail(409,'Draft changed during validation; check again');
     return response(200,out);
    }
    catch(e){if([400,404].includes(e.code))return fail(e.code,e.message);throw e;}
   }
   if(route==='zatca/onboarding/validate'&&method==='POST'){
    const denied=need('admin');if(denied)return denied;if(recheck().role!=='admin')return fail(403,'Administrator only');
    return response(200,ZatcaOnboarding.validateSavedCompany(S.current().data,input()));
   }
   if(route==='zatca/onboarding/profile'&&method==='POST'){
    const denied=need('admin');if(denied)return denied;const actor=recheck();if(actor.role!=='admin')return fail(403,'Administrator only');
    const draft=input(),company=S.current();
    try{return response(200,S.zatca.saveLocalProfile(company.data,draft,company.meta.rev,actor.username));}catch(e){if([400,409,422].includes(e.code))return fail(e.code,e.message);throw e;}
   }
   if(route==='zatca/history'&&method==='GET'){
    const denied=need('admin');if(denied)return denied;if(recheck().role!=='admin')return fail(403,'Administrator only');
    try{return response(200,S.zatca.history(url.searchParams.get('environment'),{page:Number(url.searchParams.get('page')||1),auditPage:Number(url.searchParams.get('auditPage')||url.searchParams.get('page')||1),certificatePage:Number(url.searchParams.get('certificatePage')||1),status:url.searchParams.get('status')||'ALL'}));}catch(e){if([400,422].includes(e.code))return fail(e.code,e.message);throw e;}
   }
   const fiscalArtifact=/^zatca\/documents\/(sandbox|simulation|production)\/([A-Za-z0-9_.-]{1,100})\/(CLEARED_XML|PDF_A3)$/.exec(route);
   if(fiscalArtifact&&method==='GET'){
    const denied=need('admin');if(denied)return denied;if(recheck().role!=='admin')return fail(403,'Administrator only');
    try{return response(409,S.zatca.customerArtifact(fiscalArtifact[1],fiscalArtifact[2],fiscalArtifact[3]));}catch(e){if([400,404,409,422].includes(e.code))return fail(e.code,e.message);throw e;}
   }
   if(route==='zatca/status'&&method==='GET'){const x=need('admin');if(x)return x;if(recheck().role!=='admin')return fail(403,'Administrator only');return response(200,S.zatca.diagnostics());}
   const startupStatus=()=>({cloud:true,version:2,needsSetup:S.countUsers()===0,setupTokenRequired:true,freeHosting:true,authKdf:'scrypt-32768-8-3',pollAfterMs:45000,maxDataBytes:LIMITS.dataBytes});
   if(route==='status'&&method==='GET')return response(200,startupStatus());
   // A single actor-serialized snapshot supplies both permissions and data. Never send
   // company data to the employee portal or to an unauthenticated browser.
   if(route==='bootstrap'&&method==='GET'){
    if(!me)return response(401,{...startupStatus(),error:'Please sign in'});
    const old=S.current(),user=Access.workspaceUser(recheck(),old.data);
    return response(200,{...startupStatus(),user:publicUser(user),...(user.role==='employee'?{}:{rev:old.meta.rev,data:Access.project(old.data,user),savedBy:old.meta.savedBy,savedAt:old.meta.savedAt})});
   }
   if(route==='setup'&&method==='POST'){
    phase='setup.check-existing';
    if(S.countUsers())return fail(409,'Administrator already exists. Please sign in.');
    const b=await input(),token=this.env.ERP_SETUP_TOKEN;
    phase='setup.verify-token';
    setupDiagnostic=typeof token==='string'&&token.length>=32&&safeEqual(b.setupToken,token);
    phase='setup.rate-limit';
    if(!S.loginRate([['setup:'+digest(ip),8]]))return fail(429,'Too many failed attempts. Try again in 15 minutes.');
    if(!setupDiagnostic){S.audit('setup_failed','anonymous','setup');return fail(403,'Setup requires the private server setup token');}
    if(!validUsername(b.username)||!validPassword(b.password))return fail(400,'A valid user name and password (10–200 characters) are required');
    phase='setup.password-hash';
    const u={username:b.username,name:String(b.name||b.username).slice(0,80),role:'admin',pw:hashPassword(b.password),createdAt:stamp(),lastLogin:stamp(),disabled:false};
    phase='setup.save-user';
    S.tx(()=>{if(S.countUsers())throw problem(409,'Administrator already exists');S.saveUser(u);S.audit('setup',u.username,u.username);S.clearRate(['setup:'+digest(ip)])});
    phase='setup.create-session';return logged(u);
   }
   if(route==='login'&&method==='POST'){
    const b=await input(),key='account:'+digest(userKey(b.username).slice(0,40)),ik='ip:'+digest(ip);
    if(!S.loginRate([[key,8],[ik,30]]))return fail(429,'Too many failed attempts. Try again in 15 minutes.');
    const u=S.user(String(b.username??'').slice(0,40)),stored=u&&!u.disabled&&validUsername(b.username)?u.pw:null;
    if(!verifyPassword(b.password,stored)||!u||u.disabled){S.audit('login_failed','anonymous',String(b.username||'').slice(0,40));return fail(401,'Wrong user name or password')}
    if(stored.startsWith('pbkdf2$'))u.pw=hashPassword(b.password);
    u.lastLogin=stamp();S.tx(()=>{S.saveUser(u);S.clearRate([key]);S.exec('UPDATE attempts SET n=MAX(0,n-1) WHERE key=?',ik);S.audit('login',u.username,u.username)});return logged(u);
   }
   if(route==='logout'&&method==='POST'){if(sess)S.tx(()=>{S.exec('DELETE FROM sessions WHERE hash=?',sess.hash);S.audit('logout',me.username,me.username)});this.live.sweep();return response(200,{ok:true},{'Set-Cookie':cookie('',0)})}
   if(route==='me'&&method==='GET'){const x=need();return x||response(200,{user:publicUser(this.workspaceUser(me))})}
   if(route==='password'&&method==='POST'){
    const x=need();if(x)return x;const b=await input();me=recheck();
    const key='password:'+digest(userKey(me.username));if(!S.loginRate([[key,8],['password-ip:'+digest(ip),30]]))return fail(429,'Too many failed attempts. Try again in 15 minutes.');
    if(!verifyPassword(b.current,me.pw))return fail(400,'Current password is wrong');
    if(!validPassword(b.password))return fail(400,'New password must be at least 10 characters');
    me.pw=hashPassword(b.password);S.tx(()=>{S.saveUser(me);S.revoke(me.username,sess.hash);S.clearRate([key]);S.audit('password_changed',me.username,me.username)});this.live.sweep();return response(200,{ok:true});
   }
   if(route==='call-config'&&method==='GET'){
    const x=need();if(x)return x;
    if(!Access.discussionRouteEnabled(this.workspaceUser(recheck()),'discuss/call'))return fail(403,'Discussion disabled');
    const {TURN_KEY_ID:id,TURN_KEY_API_TOKEN:token}=this.env;
    const fallback={iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]};
    if(!id||!token)return response(200,fallback);
    try{
     const res=await fetch('https://rtc.live.cloudflare.com/v1/turn/keys/'+encodeURIComponent(id)+'/credentials/generate-ice-servers',{
      method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({ttl:3600}),signal:AbortSignal.timeout(4000)
     });
     if(res.ok){
      const {iceServers}=await res.json();
      if(Array.isArray(iceServers)&&iceServers.length)return response(200,{iceServers},{'Cache-Control':'no-store'});
     }
    }catch{}
    return response(200,fallback);
   }
   if(route==='alerts'){
    const x=need();if(x)return x;
    const alerts=new Alerts(S,url.origin);
    if(method==='GET')return response(200,{publicKey:(await alerts.keys()).publicKey});
    if(method==='POST'){
     if(parsed?.test){
      if(!S.loginRate([['alert-test:'+sess.hash,5]]))return fail(429,'Wait before testing again');
      const accepted=await alerts.dispatch(new Set([me.username.toLowerCase()]),'test',sess.hash);
      return response(200,{accepted});
     }
     if(parsed?.events)return response(200,{topics:alerts.events(sess.hash)});
     try{return response(200,alerts.configure(sess.hash,parsed))}catch{return fail(400,'Unsupported push subscription')}
    }
    return fail(405,'Method not allowed');
   }
   const notify=(topic,recipients,kind=()=>topic)=>{
    try{
     const names=new Set(recipients.filter(Boolean).map(n=>n.toLowerCase()));
     names.delete(me.username.toLowerCase());
     for(const n of names)if(!this.discuss.wants(n,kind(n)))names.delete(n);
     if(names.size)this.background(new Alerts(S,url.origin).dispatch(names,topic).catch(()=>console.warn('Notification delivery failed')));
    }catch{console.warn('Notification queue unavailable')}
   };
   if(route==='requests'){
    const x=need();if(x)return x;
    if(method==='POST'&&parsed?.action==='create'&&this.burst('request:'+String(recheck().username).toLowerCase(),30))return fail(429,'Too many requests. Try again in a minute.');
    const result=Requests.handle(this.discuss,method,method==='GET'?Object.fromEntries(url.searchParams):parsed,this.workspaceUser(recheck()),()=>S.current().data);
    if(method==='POST'&&result.id&&['create','approve','reject','check','assign','note','complete','remind','return','resubmit','reassign'].includes(parsed.action)){
     const row=S.one('SELECT * FROM req_forms WHERE id=?',result.id);
     if(row){
      const payload=JSON.parse(row.payload);
      const recipients=S.users().filter(u=>!u.disabled&&u.role==='admin').map(u=>u.username);
      recipients.push(row.owner);
      if(row.status==='checking')recipients.push(payload.checker);
      // Named route: the person whose step it is now, and the old and new person after a change.
      if(row.status==='pending'&&payload.approver1)recipients.push(payload.approver1);
      if(row.status==='second'&&payload.approver2)recipients.push(payload.approver2);
      const last=payload.events?.at(-1);if(last?.action==='reassign')recipients.push(last.from,last.to);
      if(['approved','completed'].includes(row.status))recipients.push(row.officer);
      notify('requests',recipients);
     }
    }
    return response(200,result);
   }
   if(route.startsWith('discuss/')){const x=need();if(x)return x;me=this.workspaceUser(recheck());if(!Access.discussionRouteEnabled(me,route))return fail(403,'Discussion is disabled for this company');const result=this.discuss.handle(route,method,parsed,me,url.searchParams);
    if(method==='POST'){
     const message=/^discuss\/groups\/([^/]+)\/messages$/.exec(route);
     const sent=message?[{gid:message[1],id:result.id}]:result.sent||[];
     for(const m of sent)if(!m.duplicate&&!result.duplicate)notify('messages',this.discuss.memberNames(m.gid),n=>this.discuss.alertKind(m.gid,m.id,n));
     if(route==='discuss/call'&&parsed.action==='offer')notify('calls',[S.one('SELECT peer FROM disc_calls WHERE id=?',result.call.id)?.peer]);
    }
    return response(200,result);
   }
   if(route==='files'||route.startsWith('files/')){
    if(!me)return fail(401,FileRules.text('session'),{reason:'session'});
    try{
     const out=S.files.handle(route,method,parsed,this.workspaceUser(recheck()),parsed?.raw);
     return out.file?new Response(out.file.bytes,{status:200,headers:{...SEC_HEADERS,...Files.InvoiceFiles.headers(out.file.name)}}):response(200,out.json);
    }catch(e){
     const f=Files.InvoiceFiles.failure(e);if(f)return fail(f.status,f.body.error,f.body);
     if(e?.code===401)return fail(401,FileRules.text('session'),{reason:'session'});
     console.error('Invoice file request failed',String(e?.message||e).slice(0,200));return fail(503,FileRules.text('storage'),{reason:'storage'});
    }
   }
   if(route==='company-approval'&&method==='GET'){
    const x=need('admin');return x||response(200,{defaults:purchaseApproval.defaults()});
   }
   if(route==='purchase-approval'&&method==='GET'){
    const x=need();if(x)return x;
    const result=purchaseApproval(S.current().data,this.workspaceUser(me),url.searchParams);
    return response(result.status,result.body);
   }
   if(route==='rev'&&method==='GET'){const x=need();return x||response(200,{...S.meta(),user:publicUser(this.workspaceUser(me))})}
   if(route==='activity'&&method==='GET'){const x=need();if(x)return x;const old=S.current(),audit=Access.project(old.data,me).audit||[],section=url.searchParams.get('section'),docId=url.searchParams.get('docId');
    if(!section||!docId)return response(200,{events:audit});
    const docs=S.rows('SELECT payload FROM doc_events WHERE section=? AND doc_id=? ORDER BY at DESC,id DESC',section,docId).map(r=>JSON.parse(r.payload));
    return response(200,{events:DocEvents.forDocument(audit,Access.keyCan(Access.workspaceUser(me,old.data),section)?docs:[],section,docId)})}
   if(route==='activity'&&method==='POST'){const x=need();if(x)return x;me=recheck();if(this.burst('activity:'+String(me.username).toLowerCase(),120))return fail(429,'Too many requests. Try again in a minute.');const old=S.current();let ev;try{ev=DocEvents.build(parsed,me,old.data,Access)}catch(e){return fail(e.code||400,e.message)}
    S.exec('INSERT OR IGNORE INTO doc_events VALUES (?,?,?,?,?)',ev.id,ev.at,ev.section,ev.docId,JSON.stringify(ev));
    return response(200,{event:JSON.parse(S.one('SELECT payload FROM doc_events WHERE id=?',ev.id).payload)})}
   if(route==='data'&&method==='GET'){const x=need();if(x)return x;const old=S.current();return response(200,{rev:old.meta.rev,data:Access.project(old.data,me),savedBy:old.meta.savedBy,savedAt:old.meta.savedAt})}
   if(route==='data'&&['PUT','PATCH'].includes(method)){
    if(method==='PUT'&&(S.zatca.hasDocuments()||S.zatca.hasAdvancePlans())){const denied=need('admin');if(denied)return denied;return fail(409,'Fiscal documents or unissued advance evidence exist. Full company replacement requires a verified fiscal recovery procedure.');}
    const x=need(method==='PUT'?'admin':'edit');if(x)return x;const b=parsed;me=recheck();
    if(method==='PUT'&&me.role!=='admin')return fail(403,'Administrator only');
    const old=S.current();
    if(!Number.isSafeInteger(b.baseRev)||b.baseRev!==old.meta.rev)return fail(409,'Newer data exists on the server',old.meta);
    if(method==='PUT'){RestoreEvidence.verify(b.data,old.data,{readYear:y=>S.loadYear(y),files:S.files});const m=S.commit(b.data,old,me,b.note,{strict:true,event:'company_data_replaced'});return response(200,{rev:m.rev,savedAt:m.savedAt})}
    if(!old.data)return fail(409,'Company must be initialized by an administrator');
    let patch;try{patch=Access.expandRows(b.rows?Access.project(old.data,me):null,b,text=>createHash('sha256').update(text).digest('hex'))}catch(e){return e.rowsBase?response(409,{error:e.message,code:'rows_base'}):fail(400,e.message)}
    let result;try{result=Access.apply(old.data,me,patch)}catch(e){S.audit('write_denied',me.username,'company',e.message);return fail(403,e.message)}
    const {next,changed}=result;if(!validData(next))return fail(400,'Invalid ERP data');
    if(!changed.length)return response(200,{rev:old.meta.rev,savedAt:old.meta.savedAt});
    next.audit=activity(old.data,next,changed,me,{rev:old.meta.rev+1,op:typeof b.op==='string'?b.op:''});
    const events=next.audit.slice(Array.isArray(old.data.audit)?old.data.audit.length:0);
    const m=S.commit(next,old,me,'Changed: '+changed.join(', '));return response(200,{rev:m.rev,savedAt:m.savedAt,events:Access.projectEvents(events,me,next)});
   }
   const ym=/^years(?:\/(\d{4})(?:\/(preview|archive|restore))?)?$/.exec(route);
   if(ym){
    const year=ym[1]?Number(ym[1]):null,act=ym[2]||'';
    const x=need(act?'admin':undefined);if(x)return x;
    const old=S.current();
    if(!year&&method==='GET')return response(200,{rev:old.meta.rev,years:(old.data?.archivedYears||[]).map(y=>({...y,stored:S.hasYear(y.year)}))});
    if(year&&!act&&method==='GET'){
     if(!(old.data?.archivedYears||[]).some(y=>y.year===year))return fail(404,'This year is not archived');
     const archive=S.loadYear(year);if(!archive)return fail(404,'The archive for this year is missing');
     return response(200,YearArchive.projectArchive(archive,this.workspaceUser(me),old.data));
    }
    if(act==='preview'&&method==='GET'){const plan=YearArchive.planYear(old.data,year,{by:me.username,rev:old.meta.rev});return response(200,{rev:old.meta.rev,entry:plan.entry});}
    if((act==='archive'||act==='restore')&&method==='POST'){
     const b=parsed;me=recheck();if(me.role!=='admin')return fail(403,'Administrator only');
     if(!Number.isSafeInteger(b.baseRev)||b.baseRev!==old.meta.rev)return fail(409,'Newer data exists on the server',old.meta);
     if(act==='archive'){
      const plan=YearArchive.planYear(old.data,year,{by:me.username,rev:old.meta.rev});
      S.saveYear(year,plan.archive);
      let m;try{m=S.commit(plan.live,old,me,'Archived year '+year,{event:'year_archived',locks:false,guardUser:null,archived:plan.movedIds});}
      catch(e){S.deleteYear(year);throw e;}
      return response(200,{rev:m.rev,entry:plan.entry});
     }
     const archive=S.loadYear(year);if(!archive)return fail(404,'The archive for this year is missing');
     RestoreEvidence.verify(old.data,old.data,{readYear:y=>y===year?archive:S.loadYear(y),files:S.files});
     const {live,movedIds}=YearArchive.restoreYear(old.data,archive);
     const m=S.commit(live,old,me,'Restored archived year '+year,{event:'year_restored',locks:false,guardUser:null,archived:movedIds});
     S.deleteYear(year);
     return response(200,{rev:m.rev});
    }
    return fail(405,'Method not allowed');
   }
   if(route==='archive'&&method==='GET'){
    const x=need('admin');if(x)return x;
    const old=S.current();if(!old.data)return fail(404,'Company data not initialized');
    return response(200,old.data,{'Content-Disposition':'attachment; filename="sumou-company-archive.json"'});
   }
   if(route==='integrity'&&method==='GET'){const x=need('admin');if(x)return x;const old=S.current(),issues=old.data?Integrity.inspect(old.data):[];return response(200,{rev:old.meta.rev,initialized:!!old.data,count:issues.length,issues})}
   if(route==='users'&&method==='GET'){const x=need('admin');return x||response(200,{employees:Access.employeeChoices(S.current().data),users:S.users().map(publicUser)})}
   if(route==='users'&&method==='POST'){
    const x=need('admin');if(x)return x;const b=await input();me=recheck();
    if(me.role!=='admin')return fail(403,'Administrator only');
    if(!validUsername(b.username)||!validPassword(b.password))return fail(400,'A valid user name and password (10–200 characters) are required');
    if(!Access.roles.includes(b.role)||b.role==='custom'&&!Access.validPermissions(b.permissions)||b.actionPermissions!==undefined&&!Access.validActionPermissions(b.actionPermissions))return fail(400,'Invalid role or permissions');
    if(S.user(b.username))return fail(409,'That user name already exists');
    if(S.countUsers()>=LIMITS.users)return fail(409,'Free deployment account limit reached');
    const bad=Access.linkError(S.current().data,S.users(),b.username,b.employeeId,b.role);if(bad)return fail(400,bad);
    const u={employeeId:b.employeeId||undefined,username:b.username,name:String(b.name||b.username).slice(0,80),role:b.role,permissions:b.role==='custom'?Access.permissions(b):undefined,actionPermissions:['editor','custom'].includes(b.role)?Access.actionPermissions(b):undefined,pw:hashPassword(b.password),createdAt:stamp(),disabled:false};
    S.tx(()=>{S.saveUser(u);S.audit('user_created',me.username,u.username,JSON.stringify(Access.permissions(u)))});return response(200,{user:publicUser(u)});
   }
   const um=/^users\/([A-Za-z0-9._-]{3,40})$/.exec(route);
   if(um&&method==='PATCH'){
    const x=need('admin');if(x)return x;const b=await input();me=recheck();if(me.role!=='admin')return fail(403,'Administrator only');
    const u=S.user(um[1]);if(!u)return fail(404,'No such user');
    const role=b.role??u.role,perms=b.permissions===undefined?u.permissions:b.permissions;
    if(!Access.roles.includes(role)||b.disabled!==undefined&&typeof b.disabled!=='boolean'||b.password!==undefined&&!validPassword(b.password)||(role==='custom'&&!Access.validPermissions(perms))||(b.permissions!==undefined&&role!=='custom')||b.actionPermissions!==undefined&&!Access.validActionPermissions(b.actionPermissions))return fail(400,'Invalid role, account status or permissions');
    const next={...u,role,disabled:b.disabled===undefined?!!u.disabled:b.disabled,permissions:role==='custom'?Access.permissions({role,permissions:perms}):undefined,actionPermissions:['editor','custom'].includes(role)?Access.actionPermissions({role,permissions:perms,actionPermissions:b.actionPermissions??(u.role===role?u.actionPermissions:{})}):undefined};
    if(b.employeeId!==undefined)next.employeeId=b.employeeId||undefined;
    if(b.employeeId!==undefined&&b.employeeId!==(u.employeeId||'')||role!==u.role){const bad=Access.linkError(S.current().data,S.users(),u.username,next.employeeId,role);if(bad)return fail(400,bad);}
    if(b.name!==undefined)next.name=String(b.name).slice(0,80);if(b.password!==undefined)next.pw=hashPassword(b.password);
    if(userKey(u.username)===userKey(me.username)&&(next.role!=='admin'||next.disabled))return fail(400,'You cannot disable or demote your own administrator account');
    if(![...S.users().filter(o=>userKey(o.username)!==userKey(u.username)),next].some(o=>o.role==='admin'&&!o.disabled))return fail(400,'Keep at least one active administrator');
    S.tx(()=>{S.saveUser(next);S.revoke(u.username);S.audit('user_updated',me.username,u.username,JSON.stringify({role:next.role,disabled:next.disabled,permissions:Access.permissions(next),actionPermissions:Access.actionPermissions(next),passwordReset:b.password!==undefined}))});this.live.sweep();
    return response(200,{user:publicUser(next)});
   }
   if(route==='security-log'&&method==='GET'){const x=need('admin');return x||response(200,{log:S.rows('SELECT at,action,actor,target,detail FROM security ORDER BY id DESC LIMIT 500')})}
   if(route==='history'&&method==='GET'){const x=need('admin');return x||response(200,S.history())}
   const hm=/^history\/((?:rev-\d{8}|\d{4}-\d{2}-\d{2})\.json\.gz)$/.exec(route);
   if(hm&&method==='GET'){
    const x=need('admin');if(x)return x;const data=S.backup(hm[1]);if(!data)return fail(404,'Not found');
    return new Response(JSON.stringify(data),{status:200,headers:{...SEC_HEADERS,'Content-Type':'application/json','Content-Disposition':'attachment; filename="'+hm[1].replace('.gz','')+'"','Cache-Control':'no-store'}})
   }
   // Start accounting from zero (administrator, typed confirmation, no fiscal documents on the server).
   if(route==='reset-accounting'&&method==='POST'){
    const x=need('admin');if(x)return x;const b=await input();me=recheck();if(me.role!=='admin')return fail(403,'Administrator only');
    if(S.zatca.hasDocuments()||S.zatca.hasAdvancePlans())return fail(409,'E-invoicing fiscal documents exist on the server. The accounting reset is not possible.');
    const old=S.current();if(!old.data)return fail(404,'Company data not initialized');
    const p=AccountingReset.plan(old.data);
    if(b.dryRun===true)return response(200,{rev:old.meta.rev,removed:p.removed});
    if(!Number.isSafeInteger(b.baseRev)||b.baseRev!==old.meta.rev)return fail(409,'Newer data exists. Reload and try again.',old.meta);
    if(b.confirm!=='RESET ACCOUNTING')return fail(400,'Type RESET ACCOUNTING to confirm');
    const m=S.commit(p.data,old,me,'accounting reset',{strict:true,accountingReset:true,event:'accounting_reset'});return response(200,{rev:m.rev,removed:p.removed});
   }
   if(route==='restore'&&method==='POST'){
    if((S.zatca.hasDocuments()||S.zatca.hasAdvancePlans())){const denied=need('admin');if(denied)return denied;return fail(409,'Fiscal documents or unissued advance evidence exist. Backup restoration requires a verified fiscal recovery procedure.');}
    const x=need('admin');if(x)return x;const b=await input();me=recheck();if(me.role!=='admin')return fail(403,'Administrator only');
    const old=S.current();if(!Number.isSafeInteger(b.baseRev)||b.baseRev!==old.meta.rev)return fail(409,'Newer data exists. Refresh the backup list before restoring.',old.meta);
    const name=String(b.file||''),data=S.backup(name);if(!data)return fail(404,'Backup not found');
    RestoreEvidence.verify(data,old.data,{readYear:y=>S.loadYear(y),files:S.files});
    const m=S.commit(data,old,me,'restored from '+name,{strict:true,event:'restore'});return response(200,{rev:m.rev,restoredFrom:name});
   }
   return fail(404,'Unknown API route');
  }catch(e){
   if(e?.code===422){try{S.audit('integrity_denied',me?.username||'anonymous','company',e.message)}catch{}return fail(422,e.message,{issues:e.issues})}
   if([400,401,403,404,405,409,413,415,429,503].includes(e?.code))return fail(e.code,e.message);
   let detail=String(e?.message||e);
   for(const secret of [parsed?.password,parsed?.setupToken,parsed?.current])if(typeof secret==='string'&&secret)detail=detail.split(secret).join('[redacted]');
   detail=detail.replace(/[a-f0-9]{24,}/gi,'[redacted]').slice(0,300);
   console.error('ERP request failed',phase,detail);
   const extra=route==='setup'?{reference:phase,...(setupDiagnostic?{diagnostic:detail}:{})}:{};
   return fail(500,'Server operation failed; no uncommitted data was saved. Retry or contact the administrator.',extra);
  }
 }
}
