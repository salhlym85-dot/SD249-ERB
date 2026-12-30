/* Files attached to customer invoices, vendor bills, sales orders and purchase orders, stored outside the company data and outside the public folder.
   A file is sent in parts, checked on the server, and only then can a document refer to it. The document's record
   (invAttachments, billAttachments, soAttachments, poAttachments: document, name, type, size and content digest) stays in the company data with its history and
   backups; the content is kept here once per digest. Shared by the Node server and the Cloudflare engine. */
'use strict';
const {Buffer}=require('node:buffer');
const {createHash,randomUUID}=require('node:crypto');
const R=require('../public/js/file-rules');
const {check}=require('./file-check');
const Access=require('../public/js/access-policy');
const DAY=86400000,STORE=4*1024*1024*1024,OPEN=60,PENDING=400*R.MB,KINDS=Object.keys(R.documents),SLOTS=new Set(['timesheet','po','invoicePdf','']);
const err=(code,reason,extra={})=>Object.assign(Error(reason),{code,reason,extra});
const isDigest=d=>typeof d==='string'&&/^[0-9a-f]{64}$/.test(d),key=u=>String(u||'').toLowerCase();
const rows=(d,k)=>Array.isArray(d?.[k])?d[k]:[];
const blob=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
const digestsOf=data=>new Set(KINDS.flatMap(k=>rows(data,k)).map(a=>a?.digest).filter(isDigest));
const digestOf=a=>isDigest(a?.digest)?a.digest:typeof a?.data==='string'?createHash('sha256').update(Buffer.from(a.data,'base64')).digest('hex'):'';
class InvoiceFiles{
 /* data(): current company data; archives(): the archived years, read only when a file is not in the current data */
 constructor(db,{data,archives=()=>[],audit=()=>{},capacity=()=>true,storeLimit=STORE}){
  this.db=db;this.data=data;this.archives=archives;this.audit=audit;this.capacity=capacity;this.storeLimit=storeLimit;this.busy=new Set();this.checked=new Set();
  db.exec('CREATE TABLE IF NOT EXISTS file_uploads (id TEXT PRIMARY KEY, username TEXT NOT NULL, invoice TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, digest TEXT NOT NULL, batch TEXT NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL, purpose TEXT NOT NULL)');
  db.exec('CREATE INDEX IF NOT EXISTS file_upload_user ON file_uploads(username,created)');
  db.exec('CREATE TABLE IF NOT EXISTS file_parts (owner TEXT NOT NULL, idx INTEGER NOT NULL, value BLOB NOT NULL, PRIMARY KEY(owner,idx))');
  db.exec('CREATE TABLE IF NOT EXISTS file_store (digest TEXT PRIMARY KEY, size INTEGER NOT NULL, mime TEXT NOT NULL, created INTEGER NOT NULL)');
  // The revisions in which an invoice refers to a file: from one revision, until another (empty while it still does).
  db.exec('CREATE TABLE IF NOT EXISTS file_uses (digest TEXT NOT NULL, first INTEGER NOT NULL, last INTEGER, PRIMARY KEY(digest,first))');
  db.exec('CREATE TABLE IF NOT EXISTS file_years (year INTEGER NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(year,digest))');
 }
 limits(){return R.limits(this.data()?.settings?.invoiceFiles);}
 stored(digest){return isDigest(digest)?this.db.one('SELECT * FROM file_store WHERE digest=?',digest):null;}
 // Stored digests from earlier releases must pass today's checks before
 // becoming a new attachment. Keep historical records intact and cache only
 // successful checks of immutable, hash-verified bytes in this process.
 remember(digest){if(this.checked.size>=256)this.checked.delete(this.checked.values().next().value);this.checked.add(digest);}
 verified(s,name,size){
  if(s.size!==size||s.mime!==R.types[R.extension(name)])throw err(422,'format');
  if(this.checked.has(s.digest))return;
  const b=this.bytes(s.digest,s.size);
  if(!b||createHash('sha256').update(b).digest('hex')!==s.digest)throw err(422,'interrupted');
  try{if(check(b,name)!==s.mime)throw err(422,'format');}catch(e){throw err(422,e.reason||'storage');}
  this.remember(s.digest);
 }
 /* The rule for a changed attachment record that refers to a stored file. Returns a problem text or ''. */
 recordProblem(file){
  const s=this.stored(file.digest);
  if(!s)return 'The attached file was not uploaded or has not passed the checks.';
  if(s.size!==file.size||s.mime!==file.mime||R.types[R.extension(file.name)]!==s.mime)return 'The attached file does not match its record.';
  if(R.cleanName(file.name)!==file.name||file.name.length>160)return 'The attached file name is not valid.';
  try{this.verified(s,file.name,file.size);}catch{return 'The attached file has not passed the current security checks.';}return '';
 }
 /* Recheck the stored bytes on recovery, never use the upload-check cache. */
 evidenceProblem(file){
  if(!isDigest(file.digest)||!Number.isSafeInteger(file.size)||file.size<1||file.size>R.maximum.fileMB*R.MB)return 'Invalid external attachment reference';
  const s=this.stored(file.digest);
  if(!s)return 'External attachment content is missing';
  if(s.size!==file.size||s.mime!==file.mime||R.types[R.extension(file.name||'')]!==s.mime)return 'External attachment metadata differs';
  const count=this.db.one('SELECT COUNT(*) AS n FROM file_parts WHERE owner=?',s.digest);
  const expected=Math.ceil(s.size/R.PART),h=createHash('sha256');
  if(count?.n!==expected)return 'External attachment parts are missing or duplicated';
  for(let i=0;i<expected;i++){
   const row=this.db.one('SELECT value FROM file_parts WHERE owner=? AND idx=?',s.digest,i);
   if(!row?.value)return 'External attachment part is missing';
   const b=row.value instanceof ArrayBuffer?Buffer.from(row.value):Buffer.from(row.value.buffer,row.value.byteOffset,row.value.byteLength);
   if(b.length!==Math.min(R.PART,s.size-i*R.PART))return 'External attachment part length differs';
   h.update(b);
  }
  return h.digest('hex')===s.digest?'':'External attachment digest differs';
 }
 /* ---- which revisions and archives use which file ---- */
 record(rev,next,old){
  const now=digestsOf(next),was=digestsOf(old);
  for(const d of now)if(!was.has(d))this.db.exec('INSERT OR IGNORE INTO file_uses VALUES (?,?,NULL)',d,rev);
  for(const d of was)if(!now.has(d))this.db.exec('UPDATE file_uses SET last=? WHERE digest=? AND last IS NULL',rev-1,d);
 }
 year(year,archive){
  this.db.exec('DELETE FROM file_years WHERE year=?',year);
  if(archive)for(const d of digestsOf(archive.collections))this.db.exec('INSERT OR IGNORE INTO file_years VALUES (?,?)',year,d);
 }
 /* Removes uploads left unfinished for a day, and files that no kept revision or archive refers to.
    oldest: the kept revisions as a list, or null to keep every file an invoice ever used. */
 sweep(kept=null,now=Date.now()){
  const cut=now-DAY;
  for(const u of this.db.rows('SELECT id FROM file_uploads WHERE created<?',cut)){if(this.busy.has(u.id))continue;this.db.exec('DELETE FROM file_parts WHERE owner=?',u.id);this.db.exec('DELETE FROM file_uploads WHERE id=?',u.id);}
  if(kept)for(const u of this.db.rows('SELECT * FROM file_uses WHERE last IS NOT NULL'))if(!kept.some(r=>r>=u.first&&r<=u.last))this.db.exec('DELETE FROM file_uses WHERE digest=? AND first=?',u.digest,u.first);
  const monthly=this.db.one("SELECT name FROM sqlite_master WHERE type='table' AND name='monthly_backup_pins'");
  for(const f of this.db.rows('SELECT digest FROM file_store WHERE created<? AND NOT EXISTS (SELECT 1 FROM file_uses u WHERE u.digest=file_store.digest) AND NOT EXISTS (SELECT 1 FROM file_years y WHERE y.digest=file_store.digest)'+(monthly?" AND NOT EXISTS (SELECT 1 FROM monthly_backup_pins p WHERE p.source='file_parts' AND json_extract(p.source_key,'$[0]')=file_store.digest)":''),cut)){
   this.checked.delete(f.digest);this.db.exec('DELETE FROM file_parts WHERE owner=?',f.digest);this.db.exec('DELETE FROM file_store WHERE digest=?',f.digest);
  }
 }
 bytes(owner,size){
  const out=Buffer.allocUnsafe(size);let at=0;
  for(let i=0;at<size;i++){
   const row=this.db.one('SELECT value FROM file_parts WHERE owner=? AND idx=?',owner,i);if(!row)return null;
   const b=row.value instanceof ArrayBuffer?Buffer.from(row.value):Buffer.from(row.value.buffer,row.value.byteOffset,row.value.byteLength);
   if(!b.length||at+b.length>size)return null;b.copy(out,at);at+=b.length;
  }
  return out;
 }
 mayWrite(u,kind){if(!Access.keyCan(u,kind,'write'))throw err(403,'permission');}
 /* ---- upload ---- */
 start(u,b){
  const lim=this.limits(),restore=b.purpose==='restore',kind=b.kind??'invAttachments',doc=R.documents[kind];
  if(!KINDS.includes(kind))throw err(400,'interrupted');
  if(restore){if(u.role!=='admin')throw err(403,'permission');}else this.mayWrite(u,kind);
  if(typeof b.name!=='string'||!Number.isSafeInteger(b.size)||b.size<0||!isDigest(b.digest)||typeof b.batch!=='string'||!/^[a-f0-9-]{36}$/.test(b.batch)||!SLOTS.has(b.slot??''))throw err(400,'interrupted');
  const name=R.shorten(R.cleanName(b.name)),bad=R.problem(b.name,b.size,restore?R.maximum:lim);
  if(bad){this.audit('invoice_file_refused',u.username,String(b.invoice||'').slice(0,80),bad+': '+name.slice(0,150));throw err(bad==='size'?413:400,bad,{limit:lim.fileMB});}
  if(restore){if(!this.missing().has(b.digest))throw err(400,'duplicate');}
  else{
   if(!doc.parents.some(p=>rows(this.data(),p).some(i=>i?.id===b.invoice)))throw err(404,'invoice',{kind});
   const same=b.copy===true?null:rows(this.data(),kind).find(a=>a?.[doc.link]===b.invoice&&(a.digest?a.digest===b.digest:a.size===b.size&&digestOf(a)===b.digest));
   if(same)throw err(409,'duplicate',{existing:String(same.name||''),kind});
  }
  const stored=this.stored(b.digest);if(stored)this.verified(stored,name,b.size);
  const me=key(u.username),since=Date.now()-DAY,mine=this.db.rows('SELECT * FROM file_uploads WHERE username=? AND created>=?',me,since);
  // The same file for the same document continues where it stopped, instead of starting again.
  const old=mine.find(x=>x.purpose===(restore?'restore':kind)&&x.invoice===(b.invoice||'')&&x.digest===b.digest&&x.size===b.size&&x.name===name&&x.state!=='failed'&&(x.state==='open'||this.stored(b.digest)));
  if(old)return this.progress(old);
  const batch=mine.filter(x=>x.batch===b.batch&&x.state!=='failed'),open=mine.filter(x=>x.state==='open');
  if(!restore&&batch.length>=lim.files)throw err(400,'count',{limit:lim.files});
  if(!restore&&batch.reduce((n,x)=>n+x.size,b.size)>lim.totalMB*R.MB)throw err(413,'total',{limit:lim.totalMB});
  if(open.length>=OPEN||open.reduce((n,x)=>n+x.size,b.size)>PENDING)throw err(429,'storage');
  if(!stored&&(Number(this.db.one('SELECT COALESCE(SUM(size),0) AS n FROM file_store').n)+b.size>this.storeLimit||!this.capacity(b.size)))throw err(507,'storage');
  const row={id:randomUUID(),username:me,invoice:restore?'':b.invoice,name,size:b.size,digest:b.digest,batch:b.batch,state:this.stored(b.digest)?'ready':'open',created:Date.now(),purpose:restore?'restore':kind};
  this.db.exec('INSERT INTO file_uploads VALUES (?,?,?,?,?,?,?,?,?,?)',row.id,row.username,row.invoice,row.name,row.size,row.digest,row.batch,row.state,row.created,row.purpose);
  return this.progress(row);
 }
 progress(x){
  const s=x.state==='ready'&&this.stored(x.digest);
  return {id:x.id,part:R.PART,parts:Math.ceil(x.size/R.PART),have:s?[]:this.db.rows('SELECT idx FROM file_parts WHERE owner=? ORDER BY idx',x.id).map(p=>p.idx),...(s?{ready:this.ready(x,s)}:{})};
 }
 ready(x,s){return {name:x.name,mime:s.mime,size:s.size,digest:s.digest};}
 own(u,id){const x=this.db.one('SELECT * FROM file_uploads WHERE id=? AND username=?',String(id),key(u.username));if(!x||x.state==='failed')throw err(404,'interrupted');if(x.purpose!=='restore')this.mayWrite(u,x.purpose);return x;}
 part(u,id,idx,raw){
  const x=this.own(u,id);if(x.state!=='open')return this.progress(x);
  const count=Math.ceil(x.size/R.PART),want=idx===count-1?x.size-idx*R.PART:R.PART;
  if(idx>=count||!raw||raw.byteLength!==want)throw err(400,'interrupted');
  if(!this.db.one('SELECT idx FROM file_parts WHERE owner=? AND idx=?',x.id,idx)&&!this.capacity(want))throw err(507,'storage');
  this.db.exec('INSERT OR REPLACE INTO file_parts VALUES (?,?,?)',x.id,idx,blob(raw));
  return {ok:true};
 }
 /* Puts the parts together and checks them. Only a file that passes becomes available. */
 finish(u,id){
  const x=this.own(u,id);let s=this.stored(x.digest);
  if(s)this.verified(s,x.name,x.size);
  if(x.state==='ready'&&s)return {ready:this.ready(x,s)};
  if(!s){
   const have=this.db.rows('SELECT idx FROM file_parts WHERE owner=? ORDER BY idx',x.id);
   if(have.length!==Math.ceil(x.size/R.PART))throw err(409,'interrupted',{have:have.map(p=>p.idx)});
   this.busy.add(x.id);
   try{
    const b=this.bytes(x.id,x.size);
    if(!b||createHash('sha256').update(b).digest('hex')!==x.digest){this.drop(x);throw err(400,'interrupted');}
    let mime;try{mime=check(b,x.name);}catch(e){
     const reason=e.reason||'storage';this.drop(x);
     this.audit(reason==='unsafe'?'invoice_file_blocked':'invoice_file_refused',u.username,x.invoice||'restore',reason+': '+x.name);
     throw err(422,reason);
    }
    this.db.tx(()=>{
     this.db.exec('DELETE FROM file_parts WHERE owner=?',x.digest);
     this.db.exec('UPDATE file_parts SET owner=? WHERE owner=?',x.digest,x.id);
     this.db.exec('INSERT INTO file_store VALUES (?,?,?,?)',x.digest,x.size,mime,Date.now());
    });
    s=this.stored(x.digest);this.remember(x.digest);
   }finally{this.busy.delete(x.id);}
  }else if(s.mime!==R.types[R.extension(x.name)]){this.drop(x);throw err(422,'format');}
  else this.db.exec('DELETE FROM file_parts WHERE owner=?',x.id);
  this.db.exec("UPDATE file_uploads SET state='ready' WHERE id=?",x.id);
  this.audit('invoice_file_uploaded',u.username,x.invoice||'restore',x.name+' · '+x.size+' bytes');
  return {ready:this.ready(x,s)};
 }
 drop(x){this.db.tx(()=>{this.db.exec('DELETE FROM file_parts WHERE owner=?',x.id);this.db.exec("UPDATE file_uploads SET state='failed' WHERE id=?",x.id);});}
 cancel(u,id){const x=this.own(u,id);if(x.state==='open')this.drop(x);return {ok:true};}
 /* ---- reading ---- */
 record_(u,id){
  const may=KINDS.filter(k=>Access.keyCan(u,k));if(!may.length)throw err(403,'permission');
  const find=(d,kinds)=>{for(const k of kinds){const f=rows(d,k).find(a=>a&&a.id===id);if(f)return f;}return null;},hit=d=>find(Access.project(d,u),may);
  const live=hit(this.data());if(live)return live;
  if(find(this.data(),KINDS))throw err(403,'permission');
  for(const a of this.archives()){const f=hit(a?.collections);if(f)return f;}
  throw err(404,'missing');
 }
 download(u,id){
  const f=this.record_(u,id);let b;
  if(isDigest(f.digest)){const s=this.stored(f.digest);b=s&&this.bytes(f.digest,s.size);if(b&&createHash('sha256').update(b).digest('hex')!==f.digest)b=null;}
  else if(typeof f.data==='string')b=Buffer.from(f.data,'base64');
  if(!b)throw err(404,'missing');
  return {name:f.name,bytes:b};
 }
 /* ---- backup: every file that current or archived documents refer to ---- */
 all(){
  const out=new Map(),add=d=>{for(const a of KINDS.flatMap(k=>rows(d,k)))if(isDigest(a?.digest)&&!out.has(a.digest))out.set(a.digest,{digest:a.digest,name:a.name,size:a.size,id:a.id});};
  add(this.data());for(const a of this.archives())add(a?.collections);return out;
 }
 missing(){return new Set([...this.all().values()].filter(f=>!this.stored(f.digest)).map(f=>f.digest));}
 list(u){if(u.role!=='admin')throw err(403,'permission');return {files:[...this.all().values()].map(f=>({...f,available:!!this.stored(f.digest)}))};}
 /* Returns {json} or {file}; raw: the bytes of a part. */
 handle(route,method,b,u,raw){
  if(!u||u.disabled)throw err(401,'session');
  // The company data is read at most once per request.
  const read=this.data;let v,done=false;this.data=()=>{if(!done){v=read();done=true;}return v;};
  try{return this.answer(route,method,b,u,raw);}finally{this.data=read;}
 }
 answer(route,method,b,u,raw){
  if(route==='files'&&method==='GET')return {json:{limits:this.limits()}};
  if(route==='files'&&method==='POST')return {json:this.start(u,b)};
  if(route==='files/backup'&&method==='GET')return {json:this.list(u)};
  let m=/^files\/upload\/([a-f0-9-]{36})(?:\/(\d{1,3}))?$/.exec(route);
  if(m){
   if(m[2]!==undefined&&method==='PUT')return {json:this.part(u,m[1],Number(m[2]),raw)};
   if(m[2]===undefined&&method==='POST')return {json:this.finish(u,m[1])};
   if(m[2]===undefined&&method==='DELETE')return {json:this.cancel(u,m[1])};
   throw err(405,'interrupted');
  }
  m=/^files\/item\/([A-Za-z0-9_.-]{1,80})$/.exec(route);
  if(m&&method==='GET')return {file:this.download(u,m[1])};
  throw err(404,'missing');
 }
 /* The answer to a refused request: a clear message, never a storage detail. */
 static failure(e){
  if(!e?.reason||!Number.isInteger(e.code))return null;
  return {status:e.code,body:{reason:e.reason,error:R.text(e.reason,e.extra?.limit,'en',e.extra?.kind),...e.extra}};
 }
 static headers(name){
  const ascii=R.cleanName(name).replace(/[^\x20-\x7e]/g,'_').replace(/["%]/g,'_');
  return {'Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename=\""+ascii+"\"; filename*=UTF-8''"+encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase()),'Cache-Control':'no-store','Content-Security-Policy':"sandbox; default-src 'none'"};
 }
}
module.exports={InvoiceFiles};
