#!/usr/bin/env node
/* =====================================================================
   ERP cloud server — no external packages (Node.js 18 or newer)
   ---------------------------------------------------------------------
   • Serves the ERP web app from ../public
   • Accounts: administrator / editor / viewer, scrypt-hashed passwords,
     HttpOnly session cookies, sign-in rate limit
   • One shared company database (JSON) with a revision number:
     a save is accepted only if it was based on the latest revision,
     so two users can never overwrite each other silently
   • Every save is kept in history (gzip) + one snapshot per day,
     an administrator can download or restore any of them
   Settings (environment variables):
     PORT=8080  HOST=0.0.0.0  DATA_DIR=./data  SECURE_COOKIES=1 (when served over HTTPS)
     SESSION_HOURS=12  MAX_BODY_MB=80  HISTORY_KEEP=300  DAILY_KEEP=400  TRUST_PROXY=1
   ===================================================================== */
'use strict';
const http=require('http'), fs=require('fs'), fsp=require('fs/promises'), path=require('path'), crypto=require('crypto'), zlib=require('zlib');

const ROOT=path.resolve(__dirname,'..');
const PUB=path.resolve(process.env.PUBLIC_DIR||path.join(ROOT,'public'));
const DATA=path.resolve(process.env.DATA_DIR||path.join(ROOT,'data'));
const PORT=Number(process.env.PORT||8080), HOST=process.env.HOST||(process.env.NODE_ENV==='production'?'0.0.0.0':'127.0.0.1');
const SECURE=process.env.SECURE_COOKIES==='1';
const SESSION_MS=(Number(process.env.SESSION_HOURS)||12)*3600e3;
const MAX_BODY=(Number(process.env.MAX_BODY_MB)||80)*1024*1024;
const HISTORY_KEEP=Number(process.env.HISTORY_KEEP)||300, DAILY_KEEP=Number(process.env.DAILY_KEEP)||400;
const TRUST_PROXY=process.env.TRUST_PROXY==='1';
const Access=require('../public/js/access-policy');
const DocEvents=require('./doc-events');
let docEventStore=null;
// Print and mail events, append-only; the first record of an attempt id wins.
function docEvents(){if(docEventStore)return docEventStore;docEventStore=new Map();try{for(const line of fs.readFileSync(path.join(DATA,'doc-events.jsonl'),'utf8').split('\n'))if(line.trim()){const e=JSON.parse(line);if(!docEventStore.has(e.id))docEventStore.set(e.id,e);}}catch(e){if(e.code!=='ENOENT')throw e}return docEventStore;}
const Passwords=require('./passwords'), State=require('./state');
const ROLES=Access.roles;
const PROD=SECURE||process.env.NODE_ENV==='production';
const SETUP_TOKEN=process.env.ERP_SETUP_TOKEN||'';
const PUBLIC_ORIGIN=(process.env.PUBLIC_ORIGIN||'').replace(/\/$/,'');
const COOKIE_NAME=SECURE?'__Host-erp_sid':'erp_sid';
const PUBLIC_LOGIN=new Set(['/manifest.webmanifest','/alerts-sw.js','/login-assets/login.css','/login-assets/login.js','/login-assets/sumou-logo.png','/js/language.js']);
const LOGIN_CSP="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

const F={users:path.join(DATA,'users.json'),db:path.join(DATA,'erp-data.json'),meta:path.join(DATA,'erp-meta.json'),
  hist:path.join(DATA,'history'),daily:path.join(DATA,'daily'),log:path.join(DATA,'save-log.jsonl'),security:path.join(DATA,'security-log.jsonl')};
for(const d of [DATA,F.hist,F.daily]) fs.mkdirSync(d,{recursive:true,mode:0o700});

/* ---------- small file helpers (atomic writes) ---------- */
const readJSON=State.readJSON;

/* ---------- users and passwords ---------- */
let users=readJSON(F.users,[]);
function saveUsers(){State.atomicWrite(F.users,JSON.stringify(users,null,2));}
function security(action,actor,target,detail=''){try{fs.appendFileSync(F.security,JSON.stringify({at:new Date().toISOString(),action,actor,target,detail})+'\n',{mode:0o600});}catch(e){console.error('Security audit write failed:',e.message)}}
function revoke(username,except){for(const [id,s] of sessions)if(s.username===username&&id!==except)sessions.delete(id);liveHub.sweep();}
const hashPw=Passwords.hashPassword,checkPw=Passwords.verifyPassword;
const Integrity=require('./integrity');
const YearArchive=require('./year-archive');
const RestoreEvidence=require('./restore-evidence');
function readRestoreYear(y){const p=path.join(DATA,'years',y+'.json.gz');return fs.existsSync(p)?JSON.parse(zlib.gunzipSync(fs.readFileSync(p)).toString('utf8')):null;}
const {FiscalStore}=require('./zatca-store');
const ZatcaPreflight=require('./zatca-erp-preflight');
const ZatcaPreflightXml=require('./zatca-preflight-xml');
const ZatcaAccounting=require('./zatca-accounting-plan');
const ZatcaFulfillment=require('./zatca-fulfillment-candidate');
const ZatcaOnboarding=require('./zatca-onboarding-profile');
let fiscalStore;
function zatcaFiscalStore(){
 if(fiscalStore)return fiscalStore;
 const filename=path.join(DATA,'zatca-fiscal.sqlite'),{DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(filename);
 fs.chmodSync(filename,0o600);db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
 const fix=p=>p.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);
 const adapter={exec(q,...p){return db.prepare(q).run(...fix(p))},rows(q,...p){return db.prepare(q).all(...fix(p))},one(q,...p){return db.prepare(q).get(...fix(p))||null},tx(fn){db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v}catch(e){db.exec('ROLLBACK');throw e}}};
 server.once('close',()=>{db.close();fiscalStore=null});fiscalStore=new FiscalStore(adapter);return fiscalStore;
}

const purchaseApproval=require('./purchase-approval');
const Discuss=require('./discuss');
let discussionStore;
function discussService(){
 if(discussionStore)return discussionStore;
 const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(path.join(DATA,'discussions.sqlite'));
 db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
 const adapter={exec(q,...p){return db.prepare(q).run(...p)},rows(q,...p){return db.prepare(q).all(...p)},one(q,...p){return db.prepare(q).get(...p)||null},tx(fn){db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v}catch(e){db.exec('ROLLBACK');throw e}}};
 server.once("close",()=>{db.close();discussionStore=null});
 discussionStore=new Discuss.DiscussService(adapter,()=>users,security);liveHub.service=null;discussionStore.connect(liveHub);return discussionStore;
}
/* Live connections: the browser is told at once about a new message or call. */
const {LiveHub}=require('./live');
let liveSockets=()=>[];
const liveHub=new LiveHub(()=>liveSockets(),d=>{const s=sessions.get(d.session);if(!s||s.exp<Date.now())return null;const u=users.find(x=>x.username===s.username&&!x.disabled);return u&&Access.discussionRouteEnabled(Access.workspaceUser(u,committed.data),'discuss/live')?u:null;});
/* Invoice files: a database of their own, outside the public folder and outside the company data. */
const FileRules=require('../public/js/file-rules');
const {InvoiceFiles}=require('./invoice-files');
let fileStore=null,lastSweep=0;
function invoiceFiles(){
 if(fileStore)return fileStore;
 const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(path.join(DATA,'files.sqlite'));
 db.exec('PRAGMA journal_mode=WAL;');
 const fix=p=>p.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);
 const adapter={exec(q,...p){return db.prepare(q).run(...fix(p))},rows(q,...p){return db.prepare(q).all(...fix(p))},one(q,...p){return db.prepare(q).get(...fix(p))||null},tx(fn){db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v}catch(e){db.exec('ROLLBACK');throw e}}};
 server.once('close',()=>{db.close();fileStore=null});
 const yearDir=path.join(DATA,'years');
 fileStore=new InvoiceFiles(adapter,{data:()=>committed.data,audit:security,archives:()=>(committed.data?.archivedYears||[]).map(y=>path.join(yearDir,y.year+'.json.gz')).filter(f=>fs.existsSync(f)).map(f=>JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString('utf8')))});
 return fileStore;
}
function readRaw(req,limit){return new Promise((resolve,reject)=>{const ch=[];let n=0;req.on('data',c=>{n+=c.length;if(n<=limit)ch.push(c);});req.on('end',()=>n>limit?reject(Error('Too large')):resolve(Buffer.concat(ch)));req.on('error',reject);req.on('aborted',()=>reject(Error('Aborted')));});}
const pub=u=>({employeeId:u.employeeId||'',username:u.username,name:u.name,role:u.role,disabledWorkspaces:u.disabledWorkspaces||[],permissions:Access.permissions(u),actionPermissions:Access.actionPermissions(u),disabled:!!u.disabled,createdAt:u.createdAt,lastLogin:u.lastLogin||''});
function validUsername(u){ return typeof u==='string'&&/^[A-Za-z0-9._-]{3,40}$/.test(u); }
function validPassword(p){ return typeof p==='string'&&p.length>=10&&p.length<=200; }

/* ---------- sessions (memory; a restart signs everyone out) ---------- */
const sessions=new Map();
function newSession(username){const active=[...sessions].filter(([,s])=>s.username===username);while(active.length>=8)sessions.delete(active.shift()[0]);const id=crypto.randomBytes(32).toString('hex');sessions.set(id,{username,exp:Date.now()+SESSION_MS});return id;}
function cookie(id,maxAge){ return `${COOKIE_NAME}=${id}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(maxAge)}${SECURE?'; Secure':''}`; }
function sessionUser(req){
  const m=new RegExp('(?:^|;\\s*)'+COOKIE_NAME+'=([a-f0-9]{64})(?:;|$)').exec(req.headers.cookie||''); if(!m) return null;
  const s=sessions.get(m[1]); if(!s||s.exp<Date.now()){ sessions.delete(m[1]); return null; }
  const u=users.find(x=>x.username===s.username&&!x.disabled); if(!u){ sessions.delete(m[1]); return null; }
  return {u,sid:m[1]};
}
setInterval(()=>{ const t=Date.now(); for(const [k,s] of sessions) if(s.exp<t) sessions.delete(k); },600e3).unref();

/* ---------- sign-in rate limit ---------- */
const fails=new Map(),WINDOW=15*60e3;
function ipOf(req){return (TRUST_PROXY&&String(req.headers['x-forwarded-for']||'').split(',').at(-1).trim())||req.socket.remoteAddress||'?'}
function limited(key,limit=8){const f=fails.get(key);return !!(f&&f.n>=limit&&Date.now()-f.t<WINDOW)}
// Short bursts per signed-in user for routes that add stored records (print/e-mail events, requests).
const bursts=new Map();
function burst(key,limit,ms=60e3){const now=Date.now();let b=bursts.get(key);if(!b||now-b.t>=ms)b={n:0,t:now};b.n++;if(bursts.size>20000&&!bursts.has(key))bursts.delete(bursts.keys().next().value);bursts.set(key,b);return b.n>limit;}
function unfail(key){const f=fails.get(key);if(f&&f.n>0)f.n--;}
function failed(key){let f=fails.get(key);if(!f||Date.now()-f.t>=WINDOW)f={n:0,t:Date.now()};f.n++;if(fails.size>20000&&!fails.has(key))fails.delete(fails.keys().next().value);fails.set(key,f)}
setInterval(()=>{for(const [k,v] of fails)if(Date.now()-v.t>=WINDOW)fails.delete(k)},600e3).unref();
function loginKeys(req,username){return ['account:'+String(username||'').slice(0,40).toLowerCase(),'ip:'+ipOf(req)]}
const sameToken=(a,b)=>typeof a==='string'&&typeof b==='string'&&crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(),crypto.createHash('sha256').update(b).digest());

/* ---------- company data with revisions ---------- */
let committed=State.loadState(DATA),meta=committed.meta;
let writing=Promise.resolve();const validData=State.validData;
async function storeData(data,user,note,strict=false,extra={}){
 if(discussionStore||fs.existsSync(path.join(DATA,"discussions.sqlite")))try{require("./requests").protectVouchers(discussService().db,committed.data,data)}
 catch(e){if(e.code===409)e.code=422;throw e}
 if(fiscalStore||fs.existsSync(path.join(DATA,'zatca-fiscal.sqlite')))require('./zatca-advance-reservation').guard(zatcaFiscalStore(),data,(meta?.rev||0)+1);
 const previous=committed.data,result=State.commit(DATA,data,meta,user,note,{before:previous,strict,locks:!strict,storedProblem:f=>invoiceFiles().recordProblem(f),...extra});
 committed=result.state;meta=committed.meta;
 if(fileStore||fs.existsSync(path.join(DATA,'files.sqlite')))try{invoiceFiles().record(meta.rev,data,previous);if(Date.now()-lastSweep>3600e3){lastSweep=Date.now();invoiceFiles().sweep();}}catch(e){console.error('Invoice file index warning:',e.message)}
 for(const record of result.salesApprovals)security('sales_control_override',user.username,record.ref,`${record.kind}: ${record.checks.join(', ')}; revision ${meta.rev}`);
 prune(F.hist,HISTORY_KEEP);prune(F.daily,DAILY_KEEP);return meta;
}
function prune(dir,keep){ try{ const n=fs.readdirSync(dir).filter(x=>x.endsWith('.json.gz')).sort(); while(n.length>keep) fs.unlinkSync(path.join(dir,n.shift())); }catch(e){ console.error('prune',e.message); } }

/* ---------- HTTP plumbing ---------- */
const SEC_HEADERS={'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','X-Frame-Options':'SAMEORIGIN','Permissions-Policy':'camera=(self), microphone=(self), geolocation=()','X-Robots-Tag':'noindex, nofollow, noarchive','Cross-Origin-Resource-Policy':'same-origin'};
function send(res,code,obj,extra){ const b=JSON.stringify(obj),head={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...SEC_HEADERS,...(extra||{})};
  // Company data can be several megabytes of JSON: compress large answers (fast level) when the browser accepts it.
  if(b.length>8192&&res.req&&/\bgzip\b/.test(String(res.req.headers['accept-encoding']||''))&&!head['Content-Encoding']){
    return zlib.gzip(b,{level:1},(err,z)=>{ if(res.headersSent||res.writableEnded)return; if(err){res.writeHead(code,head);return res.end(b);}
      res.writeHead(code,{...head,'Content-Encoding':'gzip','Vary':'Accept-Encoding'});res.end(z); });
  }
  res.writeHead(code,head); res.end(b); }
function readBody(req,limit=MAX_BODY){ return new Promise((resolve,reject)=>{ let n=0; const ch=[];
  req.on('data',c=>{n+=c.length;if(n>limit){reject(Object.assign(Error('Request is larger than the allowed limit'),{code:413}));ch.length=0;}else ch.push(c);});
  req.on('end',()=>{ try{ const value=ch.length?JSON.parse(Buffer.concat(ch).toString('utf8')):{};if(!value||typeof value!=='object'||Array.isArray(value))throw Error('JSON object required');resolve(value); }catch(e){ reject(Object.assign(new Error('Request is not valid JSON'),{code:400})); } }); req.on('error',reject); }); }
const MIME={'.webmanifest':'application/manifest+json','.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml','.ico':'image/x-icon','.webp':'image/webp','.woff2':'font/woff2'};
/* Static files. The page is rewritten so the browser can keep scripts, styles and images (see asset-cache.js),
   and text files are sent gzip-compressed when the browser accepts it. */
const AssetCache=require('./asset-cache');
let assetToken={at:0,value:''};
function releaseToken(){
  if(Date.now()-assetToken.at<2000)return assetToken.value;
  const h=crypto.createHash('sha256');
  const walk=dir=>{for(const e of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){
    const f=path.join(dir,e.name);if(e.isDirectory())walk(f);else if(e.isFile()){const st=fs.statSync(f);h.update(path.relative(PUB,f)+'|'+st.size+'|'+st.mtimeMs+'\n');}}};
  try{walk(PUB);assetToken={at:Date.now(),value:h.digest('hex').slice(0,16)};}catch(e){assetToken={at:Date.now(),value:''};}
  return assetToken.value;
}
const staticMemo=new Map();
function acceptsGzip(req){return /\bgzip\b/.test(String(req.headers['accept-encoding']||''));}
async function serveStatic(req,res,urlPath){
  const [pathPart,search='']=urlPath.split('?');
  let rel=decodeURIComponent(pathPart); if(rel.endsWith('/')) rel+='index.html';
  const file=path.resolve(PUB,'.'+rel);
  if(!file.startsWith(PUB+path.sep)&&file!==PUB) return send(res,403,{error:'Forbidden'});
  if(path.basename(file).startsWith('__')) return send(res,404,{error:'Not found'});
  try{ const st=await fsp.stat(file); if(!st.isFile()) throw 0;
    const ext=path.extname(file).toLowerCase(),type=MIME[ext]||'application/octet-stream',token=releaseToken();
    const page=ext==='.html';
    const head={'Content-Type':type,'Cache-Control':page?'no-store':AssetCache.cacheControl(search,token),...SEC_HEADERS,...(rel==='/login.html'?{'Content-Security-Policy':LOGIN_CSP}:{})};
    if(!AssetCache.compressible(type)){res.writeHead(200,head);if(req.method==='HEAD')return res.end();return fs.createReadStream(file).pipe(res);}
    const key=file+'|'+st.mtimeMs+'|'+st.size+'|'+token;
    let entry=staticMemo.get(file);
    if(!entry||entry.key!==key){
      let text=await fsp.readFile(file,'utf8');
      if(page)text=AssetCache.versionPage(text,token);else if(ext==='.css')text=AssetCache.versionStyles(text,token);
      const raw=Buffer.from(text,'utf8');entry={key,raw,gz:raw.length>1024?zlib.gzipSync(raw,{level:9}):null};staticMemo.set(file,entry);
    }
    const gz=entry.gz&&acceptsGzip(req);
    res.writeHead(200,{...head,'Vary':'Accept-Encoding',...(gz?{'Content-Encoding':'gzip'}:{}),'Content-Length':(gz?entry.gz:entry.raw).length});
    if(req.method==='HEAD')return res.end();res.end(gz?entry.gz:entry.raw);
  }catch(e){ send(res,404,{error:'Not found'}); }
}

/* ---------- API ---------- */
async function api(req,res,route){
  const method=req.method;
  if(method!=='GET'&&req.headers.origin&&req.headers.origin!==(PUBLIC_ORIGIN||((SECURE?'https':'http')+'://'+req.headers.host)))return send(res,403,{error:'Origin not allowed'});
  if(method!=='GET'&&req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'&&req.headers['sec-fetch-site']!=='none')return send(res,403,{error:'Cross-site request denied'});
  if(method!=='GET'&&req.headers['x-erp']!=='1') return send(res,403,{error:'Missing request header'}); // stops cross-site form posts
  const sess=sessionUser(req), me=sess&&sess.u;
  if(me?.role==='employee'&&!Access.employeeRoute(method,route))return send(res,403,{error:'Not available to employee logins'});
  if(route==='self/profile'&&method==='GET'){if(!me)return send(res,401,{error:'Please sign in'});await writing;const fresh=sessionUser(req);if(!fresh)return send(res,401,{error:'Session expired'});return send(res,200,Access.selfProfile(committed.data,fresh.u));}
  if(route.startsWith('self/')&&method==='GET'){if(!me)return send(res,401,{error:'Please sign in'});await writing;const fresh=sessionUser(req);if(!fresh)return send(res,401,{error:'Session expired'});
    if(route==='self/attendance'||route==='self/documents')return send(res,200,(route==='self/attendance'?Access.selfAttendance:Access.selfDocuments)(committed.data,fresh.u));
    if(route.startsWith('self/documents/')){const id=route.slice(15),doc=Access.selfDocument(committed.data,fresh.u,id);if(!doc)return send(res,404,{error:'Document not found'});security('employee_document_download',fresh.u.username,id);return send(res,200,doc);}
    return send(res,404,{error:'Not found'});}
  const need=role=>{ if(!me){ send(res,401,{error:'Please sign in'}); return false; }
    if(role==='edit'&&!Object.keys(Access.modules).some(m=>Access.can(me,m,'write'))){ send(res,403,{error:'View-only users cannot save changes'}); return false; }
    if(role==='admin'&&me.role!=='admin'){ send(res,403,{error:'Administrator only'}); return false; } return true; };

  const zDraft=/^zatca\/preflight\/(so|direct)\/([A-Za-z0-9_.-]{1,200})$/.exec(route);
  if(zDraft&&method==='GET'){
    if(!need())return;await writing;const fresh=sessionUser(req);
    if(!fresh)return send(res,401,{error:'Session expired'});
    if(!Access.can(Access.workspaceUser(fresh.u,committed.data),'sales'))return send(res,403,{error:'Sales access required'});
    try{
      const prepared=ZatcaPreflight.prepare(committed.data,zDraft[1],zDraft[2],committed.meta.rev);
      prepared.output.accountingValidation=ZatcaAccounting.diagnostic(committed.data,prepared);
      prepared.output.fulfillmentValidation=ZatcaFulfillment.diagnostic(committed.data,prepared);
      const schemaDir=process.env.ZATCA_UBL_XSD_DIR||path.join(ROOT,'generated','zatca-runtime','schemas');
      const provider=fs.existsSync(path.join(schemaDir,'xsd','maindoc','UBL-Invoice-2.1.xsd'))?async xml=>{
        const {makeValidator}=await import('./zatca-xsd-node.mjs'),{invoiceHash}=await import('./zatca-hash-node.mjs');
        const validation=makeValidator(schemaDir)(xml);if(validation.status!=='PASS')throw Error('XSD validation failed');const hash=invoiceHash(xml);if(!/^[A-Za-z0-9+/]{43}=$/.test(hash))throw Error('Invalid SHA-256');
        return {xsd:'PASS',hash:'PASS'};
      }:null;
      const out=await ZatcaPreflightXml.validate(prepared,provider);
      const again=sessionUser(req);if(!again)return send(res,401,{error:'Session expired'});
      if(!Access.can(Access.workspaceUser(again.u,committed.data),'sales'))return send(res,403,{error:'Sales access required'});
      if(committed.meta.rev!==out.revision)return send(res,409,{error:'Draft changed during validation; check again'});
      return send(res,200,out);
    }
    catch(e){if([400,404].includes(e.code))return send(res,e.code,{error:e.message});throw e;}
  }
  if(route==='zatca/onboarding/validate'&&method==='POST'){
    if(!need('admin'))return;const draft=await readBody(req,16*1024);await writing;
    const fresh=sessionUser(req);if(!fresh)return send(res,401,{error:'Session expired'});if(fresh.u.role!=='admin')return send(res,403,{error:'Administrator only'});
    return send(res,200,ZatcaOnboarding.validateSavedCompany(committed.data,draft));
  }
  if(route==='zatca/onboarding/profile'&&method==='POST'){
    if(!need('admin'))return;const draft=await readBody(req,16*1024);await writing;
    const fresh=sessionUser(req);if(!fresh)return send(res,401,{error:'Session expired'});if(fresh.u.role!=='admin')return send(res,403,{error:'Administrator only'});
    try{return send(res,200,zatcaFiscalStore().saveLocalProfile(committed.data,draft,meta.rev,fresh.u.username));}catch(e){if([400,409,422].includes(e.code))return send(res,e.code,{error:e.message});throw e;}
  }
  if(route==='zatca/history'&&method==='GET'){
    if(!need('admin'))return;await writing;const fresh=sessionUser(req);if(!fresh)return send(res,401,{error:'Session expired'});if(fresh.u.role!=='admin')return send(res,403,{error:'Administrator only'});
    try{const q=new URL(req.url,'http://localhost').searchParams;return send(res,200,zatcaFiscalStore().history(q.get('environment'),{page:Number(q.get('page')||1),auditPage:Number(q.get('auditPage')||q.get('page')||1),certificatePage:Number(q.get('certificatePage')||1),status:q.get('status')||'ALL'}));}catch(e){if([400,422].includes(e.code))return send(res,e.code,{error:e.message});throw e;}
  }
  const fiscalArtifact=/^zatca\/documents\/(sandbox|simulation|production)\/([A-Za-z0-9_.-]{1,100})\/(CLEARED_XML|PDF_A3)$/.exec(route);
  if(fiscalArtifact&&method==='GET'){
    if(!need('admin'))return;await writing;const fresh=sessionUser(req);if(!fresh)return send(res,401,{error:'Session expired'});if(fresh.u.role!=='admin')return send(res,403,{error:'Administrator only'});
    try{return send(res,409,zatcaFiscalStore().customerArtifact(fiscalArtifact[1],fiscalArtifact[2],fiscalArtifact[3]));}catch(e){if([400,404,409,422].includes(e.code))return send(res,e.code,{error:e.message});throw e;}
  }
  if(route==='zatca/status'&&method==='GET'){if(!need('admin'))return;await writing;const fresh=sessionUser(req);if(!fresh)return send(res,401,{error:'Session expired'});if(fresh.u.role!=='admin')return send(res,403,{error:'Administrator only'});return send(res,200,zatcaFiscalStore().diagnostics());}
  const startupStatus=()=>({cloud:true,needsSetup:users.length===0,version:2,setupTokenRequired:PROD});
  if(route==='status'&&method==='GET') return send(res,200,startupStatus());
  if(route==='bootstrap'&&method==='GET'){
    if(!me)return send(res,401,{...startupStatus(),error:'Please sign in'});
    await writing;const fresh=sessionUser(req);
    if(!fresh)return send(res,401,{...startupStatus(),error:'Session expired'});
    const data=committed.data,user=Access.workspaceUser(fresh.u,data);
    return send(res,200,{...startupStatus(),user:pub(user),...(user.role==='employee'?{}:{rev:data?meta.rev:0,data:Access.project(data,user),savedBy:meta.savedBy,savedAt:meta.savedAt})});
  }

  if(route==='setup'&&method==='POST'){
    if(users.length) return send(res,409,{error:'The administrator already exists. Please sign in.'});
    const setupKey='setup:'+ipOf(req);if(limited(setupKey))return send(res,429,{error:'Too many failed attempts. Try again in 15 minutes.'});
    const b=await readBody(req,16*1024);
    if(users.length)return send(res,409,{error:'Administrator already exists'});
    if(PROD&&(!SETUP_TOKEN||SETUP_TOKEN.length<24||!sameToken(b.setupToken,SETUP_TOKEN))){failed(setupKey);return send(res,403,{error:'Setup requires the private server setup token or command-line administrator creation'});}
    if(!validUsername(b.username)) return send(res,400,{error:'User name: 3–40 letters, numbers, dot, dash or underscore'});
    if(b.actionPermissions!==undefined&&!Access.validActionPermissions(b.actionPermissions))return send(res,400,{error:'Invalid action permissions'});
    if(!validPassword(b.password)) return send(res,400,{error:'Password must be at least 10 characters'});
    const u={username:b.username,name:String(b.name||b.username).slice(0,80),role:'admin',pw:await hashPw(b.password),createdAt:new Date().toISOString(),lastLogin:new Date().toISOString()};
    if(users.length)return send(res,409,{error:'Administrator already exists'});users.push(u);try{saveUsers()}catch(e){users.pop();throw e}fails.delete(setupKey);security('setup',u.username,u.username);
    return send(res,200,{user:pub(u)},{'Set-Cookie':cookie(newSession(u.username),SESSION_MS/1000)});
  }
  if(route==='login'&&method==='POST'){
    const b=await readBody(req,16*1024),[accountKey,ipKey]=loginKeys(req,b.username);
    if(limited(accountKey)||limited(ipKey,30))return send(res,429,{error:'Too many failed attempts. Try again in 15 minutes.'});
    const u=users.find(x=>x.username.toLowerCase()===String(b.username||'').toLowerCase()),stored=u&&!u.disabled?u.pw:null;
    // Reserve the attempt before the asynchronous KDF; unknown users take the same modern KDF path.
    failed(accountKey);failed(ipKey);
    // A busy server is not a wrong password: give the reserved attempt back.
    let ok;try{ok=await checkPw(b.password,stored);}catch(e){if(e.code===503){unfail(accountKey);unfail(ipKey);}throw e;}
    if(!ok||!u||u.disabled||u.pw!==stored){security('login_failed','anonymous',String(b.username||'').slice(0,40));return send(res,401,{error:'Wrong user name or password'});}
    const previousLogin=u.lastLogin;if(Passwords.shouldUpgrade(stored)){const upgraded=await hashPw(b.password);if(u.disabled||u.pw!==stored)return send(res,401,{error:'Wrong user name or password'});u.pw=upgraded;}
    fails.delete(accountKey);const fip=fails.get(ipKey);if(fip)fip.n=Math.max(0,fip.n-1);u.lastLogin=new Date().toISOString();try{saveUsers()}catch(e){u.pw=stored;if(previousLogin===undefined)delete u.lastLogin;else u.lastLogin=previousLogin;throw e}security('login',u.username,u.username);
    return send(res,200,{user:pub(u)},{'Set-Cookie':cookie(newSession(u.username),SESSION_MS/1000)});
  }
  if(route==='logout'&&method==='POST'){ if(sess){sessions.delete(sess.sid);liveHub.sweep();security('logout',me.username,me.username);} return send(res,200,{ok:true},{'Set-Cookie':cookie('',0)}); }
  if(route==='me'&&method==='GET'){ if(!me) return send(res,401,{error:'Please sign in'}); return send(res,200,{user:pub(Access.workspaceUser(me,committed.data))}); }
  if(route==='password'&&method==='POST'){ if(!need()) return; const b=await readBody(req,16*1024),stored=me.pw,pwKey='password:'+me.username.toLowerCase();
    // Guessing the current password from a signed-in session is limited like sign-in (the Worker does the same).
    if(limited(pwKey,5))return send(res,429,{error:'Too many failed attempts. Try again in 15 minutes.'});
    failed(pwKey);
    let right;try{right=await checkPw(b.current,stored);}catch(e){if(e.code===503)unfail(pwKey);throw e;}
    if(!right) return send(res,400,{error:'Current password is wrong'});
    fails.delete(pwKey);
    if(!validPassword(b.password)) return send(res,400,{error:'New password must be at least 10 characters'});
    const nextPassword=await hashPw(b.password);if(!sessionUser(req)||me.disabled||me.pw!==stored)return send(res,401,{error:'Session expired'});me.pw=nextPassword;try{saveUsers()}catch(e){me.pw=stored;throw e} revoke(me.username,sess.sid); security('password_changed',me.username,me.username); return send(res,200,{ok:true}); }

  if(route==='call-config'&&method==='GET'){
    if(!need())return;
    return send(res,200,{iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]});
  }
  if(route==='requests'||route.startsWith('discuss/')){
    if(!need())return;
    const body=method==='GET'?{}:await readBody(req,route==='requests'?1500000:method==='POST'&&/\/messages$/.test(route)?Discuss.LIMITS.bodyBytes:method==='PATCH'&&route.startsWith('discuss/profile/')?Discuss.LIMITS.profileBodyBytes:80*1024);
    const fresh=sessionUser(req);if(!fresh)return send(res,401,{error:'Session expired'});
    const actor=Access.workspaceUser(fresh.u,committed.data);
    if(route==='requests'&&method==='POST'&&body.action==='create'&&burst('request:'+fresh.u.username.toLowerCase(),30))return send(res,429,{error:'Too many requests. Try again in a minute.'});
    if(route==='requests'){try{await writing;return send(res,200,require('./requests').handle(discussService(),method,method==='GET'?Object.fromEntries(new URL(req.url,'http://localhost').searchParams):body,actor,()=>committed.data))}catch(e){if(Number.isInteger(e.code))return send(res,e.code,{error:e.message});throw e}}
    if(!Access.discussionRouteEnabled(actor,route))return send(res,403,{error:'Discussion is disabled for this company'});
    try{return send(res,200,discussService().handle(route,method,body,actor,new URL(req.url,'http://localhost').searchParams))}
    catch(e){if([400,401,403,404,405,409,413,429].includes(e.code))return send(res,e.code,{error:e.message});throw e;}
  }
  if(route==='files'||route.startsWith('files/')){
    if(!me)return send(res,401,{reason:'session',error:FileRules.text('session')});
    try{
      let raw=null,b={};
      if(method==='PUT')try{raw=await readRaw(req,FileRules.PART);}catch{return send(res,400,{reason:'interrupted',error:FileRules.text('interrupted')});}
      else if(method!=='GET')b=await readBody(req,16*1024);
      await writing;const fresh=sessionUser(req);if(!fresh)return send(res,401,{reason:'session',error:FileRules.text('session')});
      const out=invoiceFiles().handle(route,method,b,Access.workspaceUser(fresh.u,committed.data),raw);
      if(!out.file)return send(res,200,out.json);
      res.writeHead(200,{...SEC_HEADERS,...InvoiceFiles.headers(out.file.name),'Content-Length':out.file.bytes.length});return res.end(out.file.bytes);
    }catch(e){
      const f=InvoiceFiles.failure(e);if(f)return send(res,f.status,f.body);
      if([400,413].includes(e.code))throw e;
      console.error('Invoice file request failed:',e.message);return send(res,503,{reason:'storage',error:FileRules.text('storage')});
    }
  }
  if(route==='company-approval'&&method==='GET'){
    if(!need('admin'))return;
    return send(res,200,{defaults:purchaseApproval.defaults()});
  }
  if(route==='purchase-approval'&&method==='GET'){
    if(!need())return;
    const result=purchaseApproval(committed.data,Access.workspaceUser(me,committed.data),new URL(req.url,'http://localhost').searchParams);
    return send(res,result.status,result.body);
  }
  if(route==='rev'&&method==='GET'){ if(!need()) return; return send(res,200,{rev:meta.rev,savedBy:meta.savedBy,savedAt:meta.savedAt}); }
  if(route==='activity'&&method==='GET'){if(!need())return;await writing;const fresh=sessionUser(req);if(!fresh)return send(res,401,{error:'Session expired'});const audit=Access.project(committed.data,fresh.u).audit||[];
    const q=new URL(req.url,'http://local').searchParams,section=q.get('section'),docId=q.get('docId');
    if(!section||!docId)return send(res,200,{events:audit});
    const docs=Access.keyCan(Access.workspaceUser(fresh.u,committed.data),section)?[...docEvents().values()].filter(e=>e.section===section&&e.docId===docId):[];
    return send(res,200,{events:DocEvents.forDocument(audit,docs,section,docId)})}
  if(route==='activity'&&method==='POST'){if(!need())return;const b=await readBody(req,16*1024);await writing;const fresh=sessionUser(req);if(!fresh)return send(res,401,{error:'Session expired'});
    if(burst('activity:'+fresh.u.username.toLowerCase(),120))return send(res,429,{error:'Too many requests. Try again in a minute.'});
    let ev;try{ev=DocEvents.build(b,fresh.u,committed.data,Access)}catch(e){return send(res,e.code||400,{error:e.message})}
    const store=docEvents();if(!store.has(ev.id)){fs.appendFileSync(path.join(DATA,'doc-events.jsonl'),JSON.stringify(ev)+'\n',{mode:0o600});store.set(ev.id,ev);}
    return send(res,200,{event:store.get(ev.id)})}
  if(route==='monthly-backup/status'&&method==='GET'){if(!need('admin'))return;return send(res,200,{featureEnabled:false,active:false,status:'NODE_SCHEDULER_NOT_CONFIGURED',liveRestoreVerified:false});}
  if(route==='data'&&method==='GET'){ if(!need()) return; await writing; if(!sessionUser(req))return send(res,401,{error:'Session expired'});
    const data=committed.data;
    return send(res,200,{rev:data?meta.rev:0,data:Access.project(data,me),savedBy:meta.savedBy,savedAt:meta.savedAt}); }
  if(route==='data'&&method==='PUT'){ if(!need('admin')) return;
    if(zatcaFiscalStore().hasDocuments()||zatcaFiscalStore().hasAdvancePlans())return send(res,409,{error:'Fiscal documents or unissued advance evidence exist. Full company replacement requires a verified fiscal recovery procedure.'});
    const b=await readBody(req);
    if(!validData(b.data)) return send(res,400,{error:'Not valid ERP data (chart of accounts or journal missing)'});
    let out;
    writing=writing.then(async()=>{                                   // one save at a time
      if(!sessionUser(req)||me.role!=='admin'){out=[403,{error:'Administrator access required'}];return;}
      if(Number(b.baseRev)!==meta.rev){ out=[409,{error:'Newer data exists on the server',rev:meta.rev,savedBy:meta.savedBy,savedAt:meta.savedAt}]; return; }
      RestoreEvidence.verify(b.data,committed.data,{readYear:readRestoreYear,files:invoiceFiles()});
      const m=await storeData(b.data,me,b.note,true); security('company_data_replaced',me.username,'company','revision '+m.rev); out=[200,{rev:m.rev,savedAt:m.savedAt}];
    }).catch(e=>{ out=e.code===422?[422,{error:e.message,issues:e.issues}]:[500,{error:'Could not save: '+e.message}]; });
    await writing; return send(res,out[0],out[1]); }

  if(route==='data'&&method==='PATCH'){ if(!need('edit'))return; const b=await readBody(req); let out;
    writing=writing.then(async()=>{
      if(!sessionUser(req)){out=[401,{error:'Session expired; sign in again'}];return;}
      if(Number(b.baseRev)!==meta.rev){out=[409,{error:'Newer data exists on the server',rev:meta.rev,savedBy:meta.savedBy,savedAt:meta.savedAt}];return;}
      const current=committed.data;if(!current){out=[409,{error:'Company must be initialized by an administrator'}];return;}
      let patch;try{patch=Access.expandRows(b.rows?Access.project(current,me):null,b,text=>crypto.createHash('sha256').update(text).digest('hex'));}catch(e){out=e.rowsBase?[409,{error:e.message,code:'rows_base'}]:[400,{error:e.message}];return;}
      let result;try{result=Access.apply(current,me,patch);}catch(e){security('write_denied',me.username,'company',e.message);out=[403,{error:e.message}];return;}
      const {next,changed}=result;if(!validData(next)){out=[400,{error:'Invalid ERP data'}];return;}
      if(!changed.length){out=[200,{rev:meta.rev,savedAt:meta.savedAt}];return;}
      next.audit=require('./activity')(current,next,changed,me,{rev:meta.rev+1,op:typeof b.op==='string'?b.op:''});
      const events=next.audit.slice(Array.isArray(current.audit)?current.audit.length:0);
      const m=await storeData(next,me,'Changed: '+changed.join(', '));out=[200,{rev:m.rev,savedAt:m.savedAt,events:Access.projectEvents(events,me,next)}];
    }).catch(e=>{if(e.code===422){security('integrity_denied',me.username,'company',e.message);out=[422,{error:e.message,issues:e.issues}]}else{console.error(e);out=[500,{error:'Unable to save data'}]};});
    await writing;return send(res,out[0],out[1]);
  }

  const ym=/^years(?:\/(\d{4})(?:\/(preview|archive|restore))?)?$/.exec(route);
  if(ym){
    const year=ym[1]?Number(ym[1]):null,act=ym[2]||'';
    if(!need(act?'admin':undefined))return;
    const yearDir=path.join(DATA,'years'),yearFile=y=>path.join(yearDir,y+'.json.gz');
    const readYear=y=>{const p=yearFile(y);if(!fs.existsSync(p))return null;return JSON.parse(zlib.gunzipSync(fs.readFileSync(p)).toString('utf8'));};
    if(!year&&method==='GET'){await writing;if(!sessionUser(req))return send(res,401,{error:'Session expired'});
      return send(res,200,{rev:meta.rev,years:(committed.data?.archivedYears||[]).map(x=>({...x,stored:fs.existsSync(yearFile(x.year))}))});}
    if(year&&!act&&method==='GET'){await writing;const fresh=sessionUser(req);if(!fresh)return send(res,401,{error:'Session expired'});
      if(!(committed.data?.archivedYears||[]).some(x=>x.year===year))return send(res,404,{error:'This year is not archived'});
      const archive=readYear(year);if(!archive)return send(res,404,{error:'The archive file for this year is missing'});
      return send(res,200,YearArchive.projectArchive(archive,fresh.u,committed.data));}
    if(act==='preview'&&method==='GET'){await writing;if(!sessionUser(req))return send(res,401,{error:'Session expired'});
      try{const plan=YearArchive.planYear(committed.data,year,{by:me.username,rev:meta.rev});return send(res,200,{rev:meta.rev,entry:plan.entry});}
      catch(e){return send(res,e.code||500,{error:e.message,issues:e.issues});}}
    if((act==='archive'||act==='restore')&&method==='POST'){
      const b=await readBody(req,16*1024);let out;
      writing=writing.then(async()=>{
        if(!sessionUser(req)||me.role!=='admin'){out=[403,{error:'Administrator access required'}];return;}
        if(Number(b.baseRev)!==meta.rev){out=[409,{error:'Newer data exists on the server',rev:meta.rev}];return;}
        if(act==='archive'){
          const plan=YearArchive.planYear(committed.data,year,{by:me.username,rev:meta.rev});
          fs.mkdirSync(yearDir,{recursive:true,mode:0o700});
          // The archive is written before the live data changes, so records are never only in memory.
          State.atomicWrite(yearFile(year),zlib.gzipSync(JSON.stringify(plan.archive)));
          try{const m=await storeData(plan.live,me,'Archived year '+year,false,{locks:false,guardUser:null,archived:plan.movedIds});
            security('year_archived',me.username,String(year),JSON.stringify(plan.entry.counts));out=[200,{rev:m.rev,entry:plan.entry}];}
          catch(e){try{fs.unlinkSync(yearFile(year))}catch{}throw e;}
        }else{
          const archive=readYear(year);if(!archive){out=[404,{error:'The archive file for this year is missing'}];return;}
          RestoreEvidence.verify(committed.data,committed.data,{readYear:y=>y===year?archive:readYear(y),files:invoiceFiles()});
          const {live,movedIds}=YearArchive.restoreYear(committed.data,archive);
          const m=await storeData(live,me,'Restored archived year '+year,false,{locks:false,guardUser:null,archived:movedIds});
          try{fs.renameSync(yearFile(year),path.join(yearDir,year+'.restored-'+Date.now()+'.json.gz'))}catch(e){console.error('year archive rename',e.message)}
          security('year_restored',me.username,String(year),'revision '+m.rev);out=[200,{rev:m.rev}];
        }
      }).catch(e=>{out=e.code&&e.code<500?[e.code,{error:e.message,issues:e.issues}]:(console.error(e),[500,{error:'Could not change the year archive: '+e.message}]);});
      await writing;return send(res,out[0],out[1]);
    }
    return send(res,405,{error:'Method not allowed'});
  }
  if(route==='archive'&&method==='GET'){
    if(!need('admin'))return;await writing;
    if(!sessionUser(req))return send(res,401,{error:'Session expired'});
    if(!committed.data)return send(res,404,{error:'Company data not initialized'});
    return send(res,200,committed.data,{'Content-Disposition':'attachment; filename="sumou-company-archive.json"'});
  }
  if(route==='integrity'&&method==='GET'){if(!need('admin'))return;await writing;const issues=committed.data?Integrity.inspect(committed.data):[];return send(res,200,{rev:meta.rev,initialized:!!committed.data,count:issues.length,issues});}
  /* administrator: users, history, restore */
  if(route==='users'&&method==='GET'){ if(!need('admin')) return; return send(res,200,{users:users.map(pub),employees:Access.employeeChoices(committed.data)}); }
  if(route==='users'&&method==='POST'){ if(!need('admin')) return; const b=await readBody(req,16*1024);
    if(!validUsername(b.username)) return send(res,400,{error:'User name: 3–40 letters, numbers, dot, dash or underscore'});
    if(users.some(x=>x.username.toLowerCase()===b.username.toLowerCase())) return send(res,409,{error:'That user name already exists'});
    if(!sessionUser(req)||me.role!=='admin')return send(res,403,{error:'Administrator access required'});
    if(!ROLES.includes(b.role)||b.role==='custom'&&!Access.validPermissions(b.permissions)) return send(res,400,{error:'Invalid role or permissions'});
    if(!validPassword(b.password)) return send(res,400,{error:'Password must be at least 10 characters'});
    const bad=Access.linkError(committed.data,users,b.username,b.employeeId,b.role);if(bad)return send(res,400,{error:bad});
    const u={employeeId:b.employeeId||undefined,username:b.username,name:String(b.name||b.username).slice(0,80),role:b.role,permissions:b.role==='custom'?Access.permissions(b):undefined,actionPermissions:['editor','custom'].includes(b.role)?Access.actionPermissions(b):undefined,pw:await hashPw(b.password),createdAt:new Date().toISOString()};
    if(!sessionUser(req)||me.role!=='admin')return send(res,403,{error:'Administrator access required'});if(Access.linkError(committed.data,users,b.username,u.employeeId,u.role))return send(res,409,{error:'User changed; refresh and try again'});if(users.some(x=>x.username.toLowerCase()===b.username.toLowerCase()))return send(res,409,{error:'That user name already exists'});users.push(u);try{saveUsers()}catch(e){users.pop();throw e}security('user_created',me.username,u.username,JSON.stringify(Access.permissions(u))); return send(res,200,{user:pub(u)}); }
  const um=/^users\/([A-Za-z0-9._-]{3,40})$/.exec(route);
  if(um&&method==='PATCH'){ if(!need('admin')) return; const b=await readBody(req,16*1024); const u=users.find(x=>x.username===um[1]); if(!u) return send(res,404,{error:'No such user'});
    if(!sessionUser(req)||me.role!=='admin')return send(res,403,{error:'Administrator access required'});
    const role=b.role===undefined?u.role:b.role;
    if(!ROLES.includes(role))return send(res,400,{error:'Invalid role'});
    if(b.disabled!==undefined&&typeof b.disabled!=='boolean')return send(res,400,{error:'Invalid account status'});
    if(b.password!==undefined&&!validPassword(b.password))return send(res,400,{error:'Password must be at least 10 characters'});
    const perms=b.permissions===undefined?u.permissions:b.permissions;
    if((role==='custom'&&!Access.validPermissions(perms))||(b.permissions!==undefined&&role!=='custom'))return send(res,400,{error:'Invalid permissions'});
    if(b.actionPermissions!==undefined&&!Access.validActionPermissions(b.actionPermissions))return send(res,400,{error:'Invalid action permissions'});
    const snapshot=JSON.stringify(u);const next={...u,role,actionPermissions:['editor','custom'].includes(role)?Access.actionPermissions({role,permissions:perms,actionPermissions:b.actionPermissions??(u.role===role?u.actionPermissions:{})}):undefined,disabled:b.disabled===undefined?!!u.disabled:b.disabled,permissions:role==='custom'?Access.permissions({role,permissions:perms}):undefined};
    if(b.employeeId!==undefined)next.employeeId=b.employeeId||undefined;
    if(b.employeeId!==undefined&&b.employeeId!==(u.employeeId||'')||role!==u.role){const bad=Access.linkError(committed.data,users,u.username,next.employeeId,role);if(bad)return send(res,400,{error:bad});}
    if(b.name!==undefined)next.name=String(b.name).slice(0,80);
    if(b.password!==undefined)next.pw=await hashPw(b.password);
    if(!sessionUser(req)||me.role!=='admin')return send(res,403,{error:'Administrator access required'});if(JSON.stringify(u)!==snapshot)return send(res,409,{error:'User changed; refresh and try again'});
    if(![...users.filter(x=>x!==u),next].some(x=>x.role==='admin'&&!x.disabled))return send(res,400,{error:'Keep at least one active administrator'});
    if(u===me&&(next.role!=='admin'||next.disabled))return send(res,400,{error:'You cannot disable or demote your own administrator account'});
    Object.assign(u,next);try{saveUsers()}catch(e){for(const k of Object.keys(u))delete u[k];Object.assign(u,JSON.parse(snapshot));throw e}revoke(u.username);
    security('user_updated',me.username,u.username,JSON.stringify({role:u.role,disabled:u.disabled,permissions:Access.permissions(u),actionPermissions:Access.actionPermissions(u),passwordReset:b.password!==undefined}));
    return send(res,200,{user:pub(u)}); }
  if(route==='security-log'&&method==='GET'){if(!need('admin'))return;let log=[];try{log=fs.readFileSync(F.security,'utf8').trim().split('\n').filter(Boolean).slice(-500).map(JSON.parse).reverse();}catch(e){}return send(res,200,{log});}
  if(route==='history'&&method==='GET'){ if(!need('admin')) return;
    const list=d=>fs.readdirSync(d).filter(x=>x.endsWith('.json.gz')).sort().reverse();
    let log=[]; try{ log=fs.readFileSync(F.log,'utf8').trim().split('\n').filter(Boolean).slice(-500).map(l=>JSON.parse(l)).reverse(); }catch(e){}
    return send(res,200,{current:meta,revisions:list(F.hist).slice(0,200),daily:list(F.daily).slice(0,120),log}); }
  const hm=/^history\/((?:rev-\d{8}|\d{4}-\d{2}-\d{2})\.json\.gz)$/.exec(route);
  if(hm&&method==='GET'){ if(!need('admin')) return;
    const p=path.join(hm[1].startsWith('rev-')?F.hist:F.daily,hm[1]); if(!fs.existsSync(p)) return send(res,404,{error:'Not found'});
    const json=zlib.gunzipSync(fs.readFileSync(p));
    res.writeHead(200,{'Content-Type':'application/json','Content-Disposition':`attachment; filename="${hm[1].replace('.gz','')}"`,'Cache-Control':'no-store',...SEC_HEADERS}); return res.end(json); }
  // Start accounting from zero (administrator, typed confirmation, no fiscal documents on the server).
  if(route==='reset-accounting'&&method==='POST'){ if(!need('admin')) return;
    if(zatcaFiscalStore().hasDocuments()||zatcaFiscalStore().hasAdvancePlans())return send(res,409,{error:'E-invoicing fiscal documents exist on the server. The accounting reset is not possible.'});
    const b=await readBody(req);await writing;if(!committed.data)return send(res,404,{error:'Company data not initialized'});
    const p=require('./accounting-reset').plan(committed.data);
    if(b.dryRun===true)return send(res,200,{rev:meta.rev,removed:p.removed});
    if(b.baseRev!==meta.rev)return send(res,409,{error:'Newer data exists. Reload and try again.'});
    if(b.confirm!=='RESET ACCOUNTING')return send(res,400,{error:'Type RESET ACCOUNTING to confirm'});
    let m,denied=false,failure;writing=writing.then(async()=>{if(!sessionUser(req)||me.role!=='admin'){denied=true;return;}m=await storeData(p.data,me,'accounting reset',true,{accountingReset:true});}).catch(e=>{failure=e;});await writing;
    if(denied)return send(res,403,{error:'Administrator only'});
    if(failure)return send(res,failure.code===422?422:500,{error:failure.message,issues:failure.issues});
    return send(res,200,{rev:m.rev,removed:p.removed});
  }
  if(route==='restore'&&method==='POST'){ if(!need('admin')) return;
    if(zatcaFiscalStore().hasDocuments()||zatcaFiscalStore().hasAdvancePlans())return send(res,409,{error:'Fiscal documents or unissued advance evidence exist. Backup restoration requires a verified fiscal recovery procedure.'}); const b=await readBody(req);
    const name=String(b.file||''); if(!/^(rev-\d{8}|\d{4}-\d{2}-\d{2})\.json\.gz$/.test(name)) return send(res,400,{error:'Choose a history file'});
    const p=path.join(name.startsWith('rev-')?F.hist:F.daily,name); if(!fs.existsSync(p)) return send(res,404,{error:'Not found'});
    const data=JSON.parse(zlib.gunzipSync(fs.readFileSync(p)).toString('utf8')); if(!validData(data)) return send(res,400,{error:'That file is not valid ERP data'});
    let m,denied=false,restoreError;writing=writing.then(async()=>{if(!sessionUser(req)||me.role!=='admin'){denied=true;return;}RestoreEvidence.verify(data,committed.data,{readYear:readRestoreYear,files:invoiceFiles()});m=await storeData(data,me,'restored from '+name,true);}).catch(e=>{restoreError=e;if(e.code!==422)console.error(e);});await writing;if(denied)return send(res,403,{error:'Administrator access required'});if(restoreError?.code===422)return send(res,422,{error:restoreError.message,issues:restoreError.issues});if(!m)return send(res,500,{error:'Restore failed'});security('restore',me.username,name);
    return send(res,200,{rev:m.rev,restoredFrom:name}); }
  return send(res,404,{error:'Unknown API route'});
}

/* Local installations (no PUBLIC_ORIGIN, not production) answer only to an IP address or localhost. A web page that
   points its own domain at this computer (DNS rebinding) is refused, so it cannot create the first administrator or
   read data. Set PUBLIC_ORIGIN to use a host name. */
const LOCAL_HOST=/^(?:localhost|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:.]+\])(?::\d{1,5})?$/i;
const server=http.createServer(async(req,res)=>{
  try{
    if(!PROD&&!PUBLIC_ORIGIN&&!LOCAL_HOST.test(String(req.headers.host||'')))return send(res,421,{error:'Use the server by its IP address or localhost, or set PUBLIC_ORIGIN.'});
    const u=req.url||'/';
    if(u.startsWith('/api/')) return await api(req,res,u.slice(5).split('?')[0].replace(/\/+$/,''));
    if(req.method!=='GET'&&req.method!=='HEAD') return send(res,405,{error:'Method not allowed'});
    const route=u.split('?')[0];
    if(PUBLIC_LOGIN.has(route))return await serveStatic(req,res,route);
    if(!sessionUser(req)){if(route==='/'||route==='/index.html'||route==='/login.html'||route==='/admin.html')return await serveStatic(req,res,'/login.html');return send(res,401,{error:'Please sign in'});}
    if(route==='/login.html'){res.writeHead(302,{Location:'/','Cache-Control':'no-store',...SEC_HEADERS});return res.end();}
    return await serveStatic(req,res,u);
  }catch(e){ if(![400,413,503].includes(e.code))console.error(e); if(!res.headersSent) send(res,e.code===413?413:e.code===400?400:e.code===503?503:500,{error:[400,413,503].includes(e.code)?e.message:'Server error'}); }
});
liveSockets=require('./live-node').attach(server,'/api/discuss/live',{
  authorize(req){
    if(req.headers.origin!==(PUBLIC_ORIGIN||((SECURE?'https':'http')+'://'+req.headers.host)))return 403;
    const s=sessionUser(req);if(!s)return 401;
    if(!Access.discussionRouteEnabled(Access.workspaceUser(s.u,committed.data),'discuss/live'))return 403;
    discussService();return {username:s.u.username,session:s.sid};
  },
  opened:c=>liveHub.opened(c.data),message:(c,text)=>liveHub.message(c,text),closed:c=>{if(discussionStore)liveHub.closed(c.data);}
});
server.requestTimeout=120000;server.headersTimeout=15000;server.keepAliveTimeout=5000;
if(require.main===module&&process.env.NODE_ENV==='production'&&!SECURE){console.error('Production requires SECURE_COOKIES=1 and HTTPS termination.');process.exit(1);}
if(require.main===module) server.listen(PORT,HOST,()=>console.log(`ERP server on http://${HOST}:${PORT}  data: ${DATA}  users: ${users.length}  rev: ${meta.rev}`));
module.exports={server};
