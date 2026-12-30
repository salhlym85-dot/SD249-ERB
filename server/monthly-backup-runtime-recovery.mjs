/* Application-readable recovery proof in a fresh in-memory database.
 * Deliberately no server listener, disk output, credential reset endpoint,
 * production restore, fiscal transmission, or arbitrary mutation surface.
 */
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,createHash} from 'node:crypto';
import {ErpEngine,hashPassword} from '../worker/engine.mjs';
import {routeRequest} from '../worker/router.mjs';
import Requests from './requests.js';
import Restore from './restore-evidence.js';
import Capture from './monthly-backup-capture.js';
import {stageMonthlyBackup} from './monthly-backup-stage.mjs';
const q=name=>'"'+name.replaceAll('"','""')+'"';
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
const sha=b=>createHash('sha256').update(b).digest('hex');
const encoded=v=>v instanceof Uint8Array?{$base64:Buffer.from(v).toString('base64')}:v;
function rowsDigest(db,table){
 const columns=db.prepare('PRAGMA table_info('+q(table)+')').all().map(c=>c.name);
 const order=columns.map(q).join(',');
 const hash=createHash('sha256');let count=0;
 for(const row of db.prepare('SELECT * FROM '+q(table)+' ORDER BY '+order).iterate()){
  hash.update(JSON.stringify(columns.map(c=>encoded(row[c])))+'\n');count++;
 }
 return {rows:count,sha256:hash.digest('hex')};
}
function createRuntime(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 const storage={sql:{exec(sql,...args){const stmt=db.prepare(sql),params=args.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);const rows=/^\s*(SELECT|PRAGMA|WITH)\b/i.test(sql)?stmt.all(...params):(stmt.run(...params),[]);return {toArray:()=>rows};}},transactionSync(fn){
  db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}
 }};
 // No deployment credentials or signing provider are configured.
 const engine=new ErpEngine(storage,{});
 Requests.handle({db:engine.store,listUsers:()=>[]},'GET',{summary:'1'},{role:'admin',username:'isolated-recovery'},()=>null);
 return {db,engine};
}
function schema(db){return db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'recovery_%' ORDER BY type,name").all();}
function insert(db,table,row){
 const keys=Object.keys(row);assert(keys.length,'Empty recovery row');
 db.prepare('INSERT INTO '+q(table)+' ('+keys.map(q).join(',')+') VALUES ('+keys.map(()=>'?').join(',')+')').run(...keys.map(k=>row[k]));
}
const allowedRead=/^(\/api\/(status|me|rev|data|startup|history|integrity|users|activity|purchase-approval|monthly-backup\/status|requests|doc-events|years|years\/\d{4}|zatca\/(status|settings|history|diagnostics)|files(?:\/item\/[a-zA-Z0-9_.-]+)?))$/;
function safeRead(engine,req){
 const path=new URL(req.url).pathname;
 if(req.method!=='GET'||(!allowedRead.test(path)&&path!=='/__erp_internal_session'))return new Response(JSON.stringify({error:'Isolated recovery proof is read-only; action not permitted.'}),{status:403,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
 return engine.fetch(req);
}
export function recoverMonthlyRuntime(manifestBytes,options,{assets,isolatedReadOnly=false,syntheticOperationalProbe=false}={}){
 assert(isolatedReadOnly===true,'Explicit isolated in-memory read-only recovery required');
 assert(assets&&typeof assets.fetch==='function','Trusted local app assets required');
 assert(!syntheticOperationalProbe||process.env.NODE_ENV==='test','Operational probe is restricted to isolated synthetic test execution');
 const evidence=stageMonthlyBackup(manifestBytes,options),runtime=createRuntime(),{db,engine}=runtime;let success=false;
 try{
  const source=evidence.stage,manifest=JSON.parse(manifestBytes.toString('utf8'));
  const trustedSchema=schema(db),triggers=trustedSchema.filter(r=>r.type==='trigger');
  db.exec('BEGIN IMMEDIATE');
  try{
   db.exec('PRAGMA defer_foreign_keys=ON');
   // Restore historical states into this fresh isolated schema, never into an
   // existing database. Only triggers from the trusted runtime are recreated.
   for(const t of triggers)db.exec('DROP TRIGGER '+q(t.name));
   db.exec('DELETE FROM meta; DELETE FROM zatca_schema_version; DELETE FROM zatca_settings');
   db.exec('CREATE TABLE recovery_user_metadata (key TEXT PRIMARY KEY,payload TEXT NOT NULL)');
   db.exec('CREATE TABLE recovery_certificate_metadata (id TEXT PRIMARY KEY,payload TEXT NOT NULL)');
   for(const table of Object.keys(manifest.counts)){
    assert(Capture.TABLES.includes(table),'Unreviewed recovery table');
    for(const row of source.prepare('SELECT * FROM '+q(table)).iterate()){
     if(table==='users'){
      // Preserve original roles/actions in separate recovery evidence but never
      // reactivate any account using the absent historical password hashes.
      insert(db,'recovery_user_metadata',row);
      const u=JSON.parse(row.payload);assert(!('pw'in u),'Unexpected credential hash');
      insert(db,'users',{key:row.key,payload:JSON.stringify({...u,disabled:true})});continue;
     }
     if(table==='zatca_certificates'){
      const {key_handle,credential_handle,...metadata}=row;
      assert(key_handle==null&&credential_handle==null,'Unexpected protected credential reference');
      insert(db,'recovery_certificate_metadata',{id:row.id,payload:JSON.stringify(metadata)});continue;
     }
     insert(db,table,row);
    }
   }
   const seq=source.prepare('SELECT payload FROM recovery_sequence_evidence').get();
   if(seq)for(const r of JSON.parse(seq.payload)){
    assert(Capture.TABLES.includes(r.name)&&Number.isSafeInteger(r.seq)&&r.seq>=0,'Invalid captured allocation sequence');
    db.prepare('DELETE FROM sqlite_sequence WHERE name=?').run(r.name);
    db.prepare('INSERT INTO sqlite_sequence(name,seq) VALUES (?,?)').run(r.name,r.seq);
    assert(db.prepare('SELECT seq FROM sqlite_sequence WHERE name=?').get(r.name)?.seq===r.seq,'Recovered allocation sequence differs');
   }
   for(const t of triggers)db.exec(t.sql);
   assert(JSON.stringify(schema(db))===JSON.stringify(trustedSchema),'Trusted runtime schema changed during restore');
   assert(db.prepare('PRAGMA foreign_key_check').all().length===0,'Runtime foreign-key check failed');
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  assert(db.prepare('PRAGMA integrity_check').get().integrity_check==='ok','Restored SQLite integrity check failed');
  const counts={},digests={};
  for(const [table,n] of Object.entries(manifest.counts)){
   if(table==='users'){
    assert(rowsDigest(db,'recovery_user_metadata').rows===n,'User metadata count differs');
    assert(rowsDigest(source,table).sha256===rowsDigest(db,'recovery_user_metadata').sha256,'User role metadata differs');
    assert(db.prepare("SELECT COUNT(*) AS n FROM users WHERE json_extract(payload,'$.disabled')<>1 OR json_extract(payload,'$.pw') IS NOT NULL").get().n===0,'Restored account not disabled');counts[table]=n;continue;
   }
   if(table==='zatca_certificates'){
    assert(db.prepare('SELECT COUNT(*) AS n FROM zatca_certificates').get().n===0,'Active certificate reconstructed without vault');
    assert(db.prepare('SELECT COUNT(*) AS n FROM recovery_certificate_metadata').get().n===n,'Certificate metadata count differs');
    for(const r of source.prepare('SELECT * FROM zatca_certificates').iterate()){
     const {key_handle,credential_handle,...metadata}=r;assert(JSON.stringify(metadata)===db.prepare('SELECT payload FROM recovery_certificate_metadata WHERE id=?').get(r.id).payload,'Certificate metadata differs');
    }
    counts[table]=n;continue;
   }
   const a=rowsDigest(source,table),b=rowsDigest(db,table);
   assert(a.rows===n&&b.rows===n&&a.sha256===b.sha256,'Restored persisted business rows differ: '+table);
   counts[table]=n;digests[table]=b.sha256;
  }
  const current=engine.store.current();assert(current.meta.rev===manifest.revision,'Recovered application revision differs');
  Restore.verify(current.data,current.data,{readYear:y=>engine.store.loadYear(y),files:engine.store.files});
  assert(!engine.store.zatca.diagnostics().productionEnabled,'Production fiscal state unexpectedly enabled');
  // Mint one temporary internal reviewer, never a historical login or reusable
  // password. Every recovered account remains disabled. No login endpoint.
  const username='recovery-review-'+randomBytes(8).toString('hex');
  engine.store.saveUser({username,name:'Isolated recovery reviewer',role:'admin',disabled:false,createdAt:new Date().toISOString()});
  const cookie='__Host-erp_sid='+engine.store.newSession(username);
  db.exec('PRAGMA query_only=ON');
  const result={status:'ISOLATED_APPLICATION_READ_ONLY_RECOVERY',revision:manifest.revision,manifestHash:evidence.result.manifestHash,tableCounts:counts,tableDigests:digests,schemaVerified:true,sqliteIntegrity:'PASS',externalFileIntegrity:'PASS',historicalAccountsDisabled:true,credentialResetRequired:true,certificateVaultRecoveryRequired:true,productionEnabled:false,liveRestoreVerified:false,appReportParityVerified:false};
  // This optional one-shot function is not routable, cannot open a file-backed
  // database, and is available only in explicit test mode. It demonstrates an
  // ordinary posting after replacing a disabled synthetic account credential.
  // The application's external-facing reviewer remains read-only throughout.
  let probed=false;
  const proveSyntheticPosting=syntheticOperationalProbe?async({username,oldPassword,newPassword,date})=>{
   assert(!probed,'Synthetic operational probe already used');probed=true;
   assert(/^Synthetic recovery company$/.test(String(current.data.company?.nameEn||'')),'Operational probe requires synthetic fixture company');
   assert(typeof newPassword==='string'&&newPassword.length>=16&&oldPassword!==newPassword&&/^2026-12-\d{2}$/.test(date),'Invalid synthetic probe inputs');
   const before=engine.store.current(),user=engine.store.user(username);
   assert(user?.disabled===true&&user.role==='admin'&&!('pw'in user),'Recovered account requires credential reset');
   const fiscalTables=Object.keys(counts).filter(t=>t.startsWith('zatca_')&&t!=='zatca_certificates'),fiscalBefore=Object.fromEntries(fiscalTables.map(t=>[t,rowsDigest(db,t)]));
   const request=async(route,method,body,session='')=>engine.fetch(new Request('https://synthetic-recovery-probe.invalid/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(session?{Cookie:session}:{})},body:JSON.stringify(body)}));
   db.exec('PRAGMA query_only=OFF');
   try{
    engine.store.saveUser({...user,disabled:false,pw:hashPassword(newPassword)});
    const denied=await request('login','POST',{username,password:oldPassword});assert(denied.status===401,'Historical password should not authenticate');
    const login=await request('login','POST',{username,password:newPassword});assert(login.status===200,'Replacement synthetic credential failed');
    const session=login.headers.get('set-cookie')?.split(';')[0];assert(session,'Synthetic login session absent');
    const id='RECOVERY-PROBE-'+randomBytes(8).toString('hex'),entry={id,date,source:'JE',memo:'Synthetic isolated resumption proof',lines:[{account:'5200',debit:25,credit:0},{account:'1000',debit:0,credit:25}]};
    const command={baseRev:before.meta.rev,changes:{journal:[...before.data.journal,entry]},remove:[],op:'synthetic recovery proof'};
    const posted=await request('data','PATCH',command,session);
    assert(posted.status===200,'Balanced ordinary journal posting after credential replacement failed');
    const replay=await request('data','PATCH',command,session);assert(replay.status===409,'Stale retry must not duplicate posting');
    const after=engine.store.current();assert(after.meta.rev===before.meta.rev+1&&after.data.journal.filter(x=>x.id===id).length===1,'Synthetic posting revision/evidence differs');
    assert(JSON.stringify(fiscalBefore)===JSON.stringify(Object.fromEntries(fiscalTables.map(t=>[t,rowsDigest(db,t)]))),'Ordinary posting changed fiscal sequence or history');
    assert(engine.store.zatca.diagnostics().productionEnabled===false,'Fiscal production unexpectedly enabled');
    return {status:'SYNTHETIC_ORDINARY_POSTING_RESUMED',fromRevision:before.meta.rev,toRevision:after.meta.rev,balancedDebitSAR:25,balancedCreditSAR:25,oldPasswordRejected:true,replacementCredentialAccepted:true,duplicateStaleRetryDenied:true,fiscalHistoryUnchanged:true,productionEnabled:false,liveRestoreVerified:false};
   }finally{
    engine.store.revoke(username);engine.store.saveUser(user);db.exec('PRAGMA query_only=ON');
   }
  }:undefined;
  success=true;
  return {result,reviewCookie:cookie,fetch:req=>routeRequest(req,assets,r=>safeRead(engine,r)),...(proveSyntheticPosting?{proveSyntheticPosting}:{}),close(){db.close();evidence.close();}};
 }finally{if(!success){db.close();evidence.close();}}
}
