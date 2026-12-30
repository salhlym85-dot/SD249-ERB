/* Only synthetic data, no deployment, no real credentials or enrollment. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {generateKeyPairSync,publicEncrypt,privateDecrypt,randomUUID,randomBytes,createDecipheriv,createCipheriv,createHash,constants} from 'node:crypto';
import {gunzipSync,gzipSync} from 'node:zlib';
import {harness} from './free-sqlite-adapter.mjs';
import Monthly from '../server/monthly-backup-capture.js';
import Verify from '../server/monthly-backup-verify.js';
import RecoveryKey from '../server/monthly-backup-recovery-key.js';
import Anchor from '../server/monthly-backup-anchor.js';
import Year from '../server/year-archive.js';
import {stageMonthlyBackup} from '../server/monthly-backup-stage.mjs';
const h=harness(':memory:',new URL('../public',import.meta.url).pathname,'synthetic-only-setup-token-for-monthly-backup');
const db=h.engine.store,sql=h.storage.db;
Object.defineProperty(h.storage.sql,'databaseSize',{configurable:true,get:()=>sql.prepare('PRAGMA page_count').get().page_count*sql.prepare('PRAGMA page_size').get().page_size});
const month='2026-12',now=Monthly.monthEnd(month);
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const key=randomBytes(32),wrapped=publicEncrypt({key:publicKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key);
const escrow=RecoveryKey.sealRecoveryKey(privateKey,'Synthetic separate recovery passphrase 2026');
assert.throws(()=>RecoveryKey.openRecoveryKey(escrow,'wrong passphrase'));
assert.deepEqual(RecoveryKey.openRecoveryKey(escrow,'Synthetic separate recovery passphrase 2026').export({type:'pkcs8',format:'der'}),privateKey.export({type:'pkcs8',format:'der'}));
const anchorValue={month:'2026-12',revision:1,manifestHash:'a'.repeat(64),recipientFingerprint:'b'.repeat(64)};
const anchorFile=Anchor.sealAnchor(anchorValue,privateKey),opened=Anchor.openAnchor(anchorFile,privateKey);
assert.deepEqual(Anchor.anchorMessage(opened),Anchor.anchorMessage(anchorValue));
assert.throws(()=>Anchor.openAnchor(anchorFile,generateKeyPairSync('rsa',{modulusLength:2048}).privateKey));
const tampered=JSON.parse(anchorFile);const corrupt=Buffer.from(tampered.data,'base64');corrupt[0]^=1;tampered.data=corrupt.toString('base64');
assert.throws(()=>Anchor.openAnchor(Buffer.from(JSON.stringify(tampered)),privateKey));
console.log('PASS independent scrypt/AES-GCM recovery key and signed encrypted anchor, wrong key/passphrase and tampering denied');
const args={now,key,wrappedKey:wrapped.toString('base64'),keyFingerprint:createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex')};
async function api(route,method='GET',body,cookie){const r=await h.fetch(new Request('https://erp.example.test/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}));return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
const sha=b=>createHash('sha256').update(b).digest('hex');
try{
 assert.equal(new Date(now).toISOString(),'2026-12-31T21:00:00.000Z');
 assert.equal(Monthly.monthAt(now),'2027-01');assert.equal(Monthly.precedingMonth(now),'2026-12');
 assert.equal(new Date(Monthly.monthEnd('2028-02')).toISOString(),'2028-02-29T21:00:00.000Z');
 assert.throws(()=>Monthly.capture(db,month,{...args,now:now-1}),/MONTH_NOT_COMPLETE/);
 console.log('PASS Saudi midnight month boundary, leap year and premature capture denied');
 const login=await api('setup','POST',{setupToken:'synthetic-only-setup-token-for-monthly-backup',name:'Synthetic administrator',username:'admin',password:'Synthetic-Passphrase-Scope!2026'});
 assert.equal(login.status,200,JSON.stringify(login.body));const admin=login.cookie;
 const seed=JSON.parse(readFileSync(new URL('../seed/empty-company.json',import.meta.url),'utf8'));
 seed.settings={...seed.settings,lockDate:'2025-12-31'};
 seed.customers=[{id:'fixture-c',name:'Synthetic backup customer'}];
 seed.journal=[{id:'old-j',date:'2025-06-01',source:'JE',memo:'old archive evidence',lines:[{account:'5200',debit:17,credit:0},{account:'1000',debit:0,credit:17}]},{id:'fixture-j',date:'2026-12-01',source:'JE',memo:'synthetic ledger',lines:[{account:'5200',debit:100,credit:0},{account:'1000',debit:0,credit:100}]}];
 seed.journal.push({id:'invoice-je',date:'2026-11-01',source:'INV',memo:'synthetic invoice',lines:[{account:'1200',debit:115,credit:0,partner:'fixture-c'},{account:'4100',debit:0,credit:100},{account:'2100',debit:0,credit:15}]});
 seed.suppliers=[{id:'fixture-s',name:'Synthetic vendor'}];
 seed.journal.push({id:'supplier-je',date:'2026-11-02',source:'BILL',memo:'synthetic supplier bill',lines:[{account:'5200',debit:200,credit:0},{account:'1300',debit:30,credit:0},{account:'2000',debit:0,credit:230,partner:'fixture-s'}]});
 seed.bills=[{id:'fixture-bill',no:'BILL-FIXTURE',supplierId:'fixture-s',date:'2026-11-02',due:'2026-12-02',total:230,paid:0,jeId:'supplier-je',lines:[],payments:[]}];
 seed.invoices=[{id:'fixture-inv',no:'INV-FIXTURE',customerId:'fixture-c',date:'2026-11-01',due:'2026-12-01',total:115,ret:0,paidTrade:0,paidRet:0,jeId:'invoice-je',lines:[],payments:[]}];
 const stored=await api('data','PUT',{baseRev:0,data:seed},admin);assert.equal(stored.status,200,JSON.stringify(stored.body));
 const archived=await api('years/2025/archive','POST',{baseRev:stored.body.rev},admin);
 assert.equal(archived.status,200,JSON.stringify(archived.body));
 let revision=archived.body.rev;
 // Initialize the real approval schema and add isolated synthetic pending evidence.
 assert.equal((await api('requests','GET',undefined,admin)).status,200);
 sql.prepare('INSERT INTO req_forms(owner,officer,status,payload,signature) VALUES (?,?,?,?,?)').run('admin','admin','pending',JSON.stringify({kind:'Service',detail:'Synthetic approval evidence'}),'fixture-signature');
 // Real external file bytes and their index are captured. The unfinished upload
 // blob is deliberately omitted.
 const fixture=readFileSync(new URL('./fixtures/files/timesheet.pdf',import.meta.url)),fixtureDigest=sha(fixture);
 sql.prepare('INSERT INTO file_store VALUES (?,?,?,?)').run(fixtureDigest,fixture.length,'application/pdf',Date.now());
 sql.prepare('INSERT INTO file_parts VALUES (?,?,?)').run(fixtureDigest,0,fixture);
 const attached=await api('data','PATCH',{baseRev:revision,changes:{invAttachments:[{id:'fixture-attachment',invId:'fixture-inv',name:'test.pdf',mime:'application/pdf',size:fixture.length,digest:fixtureDigest,slot:'timesheet'}]},remove:[]},admin);
 assert.equal(attached.status,200,JSON.stringify(attached.body));revision=attached.body.rev;
 sql.prepare('INSERT INTO file_parts VALUES (?,?,?)').run('unfinished-upload-fixture',0,Buffer.from('unfinished bytes'));
 sql.prepare('INSERT INTO file_uploads VALUES (?,?,?,?,?,?,?,?,?,?)').run('unfinished-upload-fixture','admin','fixture','draft.pdf',16,'0'.repeat(64),'fixture-batch','open',Date.now(),'invAttachments');
 // Corruption of an existing stored file blocks capture even without an active reference.
 const bad=Buffer.from(fixture);bad[0]^=1;
 sql.prepare('UPDATE file_parts SET value=? WHERE owner=?').run(bad,fixtureDigest);
 assert.throws(()=>Monthly.capture(db,month,args),/Restore refused/);
 sql.prepare('UPDATE file_parts SET value=? WHERE owner=?').run(fixture,fixtureDigest);
 assert.equal(db.one('SELECT COUNT(*) AS n FROM monthly_backup_parts').n,0);
 console.log('PASS archive, request and file schemas prepared; corrupt stored file denied');
 const nowIso=new Date().toISOString();
 sql.prepare('INSERT INTO req_signatures VALUES (?,?,?,?)').run('sig-1','admin','synthetic-signature-image',1);
 sql.prepare('INSERT INTO req_files VALUES (?,?)').run(1,'synthetic-request-attachment');
 sql.prepare('INSERT INTO disc_groups VALUES (?,?,?,?,?,?,?)').run('group-1','Synthetic group','','admin',nowIso,0,1);
 sql.prepare('INSERT INTO disc_members VALUES (?,?,?,?,?,?,?)').run('group-1','admin',1,1,1,1,0);
 sql.prepare('INSERT INTO disc_messages(groupId,author,authorName,body,createdAt,nonce) VALUES (?,?,?,?,?,?)').run('group-1','admin','Synthetic admin','Synthetic message evidence',nowIso,'nonce-1');
 sql.prepare('INSERT INTO disc_files VALUES (?,?,?,?,?,?)').run('message-file-1',1,'fixture.pdf','application/pdf',fixture.length,fixture.toString('base64'));
 sql.prepare('INSERT INTO doc_events VALUES (?,?,?,?,?)').run('event-1',nowIso,'invoices','fixture-inv',JSON.stringify({id:'event-1',synthetic:true}));
 db.zatca.registerUnit({environment:'sandbox',egsId:'backup-fixture',serial:'synthetic-backup-unit'},'admin');
 const seq=db.zatca.sequence('sandbox','backup-fixture'),xml='<Invoice>synthetic backup fixture only</Invoice>',issuedAt=new Date().toISOString(),local=new Date(Date.parse(issuedAt)+10800000).toISOString();
 const fiscalDoc=db.zatca.commitGenerated({environment:'sandbox',egsId:'backup-fixture',businessId:'fiscal-fixture',businessNumber:'fiscal-fixture',documentType:'388',uuid:randomUUID(),expectedCounter:seq.icv,pih:seq.pih,invoiceHash:createHash('sha256').update(xml+seq.pih).digest('base64'),issuedAt,issueDate:local.slice(0,10),issueTime:local.slice(11,19),snapshot:{testOnly:true,businessId:'fiscal-fixture'},xml,validations:[{validator:'synthetic only',status:'PASS'}]},'admin');
 const artifact=Buffer.from(JSON.stringify({fixtureOnly:true,officialClearanceVerified:false}));
 sql.prepare('INSERT INTO zatca_document_artifacts VALUES (?,?,?,?,?,?)').run('fixture-artifact',fiscalDoc.id,'OFFICIAL_RESPONSE',artifact,sha(artifact),nowIso);
 const company=db.one('SELECT company_id FROM zatca_egs_units WHERE egs_id=?','backup-fixture').company_id;
 sql.prepare('INSERT INTO zatca_certificates VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run('cert-fixture',company,'sandbox','backup-fixture','COMPLIANCE','fixture-fingerprint','PROTECTED_HANDLE_NEVER_EXPORT','CREDENTIAL_HANDLE_NEVER_EXPORT',nowIso,nowIso,'LOCAL_TEST_ONLY',nowIso);

 // Unreviewed schema may never be silently omitted.
 sql.exec('CREATE TABLE unknown_business_data (id TEXT)');
 assert.throws(()=>Monthly.capture(db,month,args),/UNREVIEWED_PERSISTENT_TABLE/);
 assert.equal(db.one('SELECT COUNT(*) AS n FROM monthly_backup_parts').n,0);sql.exec('DROP TABLE unknown_business_data');
 assert.throws(()=>Monthly.capture(db,month,{...args,budget:50}),/CAPTURE_STORAGE_LIMIT/);
 assert.equal(db.one('SELECT COUNT(*) AS n FROM monthly_backup_parts').n,0);assert.equal(db.one('SELECT COUNT(*) AS n FROM monthly_backup_packages').n,0);
 console.log('PASS unknown schema and budget overflow roll back the entire capture');
 const expectedData=Year.mergeView(db.current().data,[db.loadYear(2025)]);
 const result=Monthly.capture(db,month,args),m=result.manifest;
 assert.equal(result.alreadyCaptured,false);assert.equal(m.revision,revision);assert.equal(m.exactCutoff,true);
 assert.equal(m.delivery,'PENDING_LOCAL_VERIFICATION');assert.equal(m.recoveryVerified,false);
 assert.equal(m.counts.meta,1);assert.equal(m.counts.users,1);assert.ok(m.counts.snapshots>0);
 const unwrapped=privateDecrypt({key:privateKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(m.wrappedKey,'base64'));
 assert.deepEqual(unwrapped,key);
 let segments=[],records=[];
 for(const p of m.parts){
  const b=Buffer.from(db.one('SELECT value FROM monthly_backup_parts WHERE month=? AND idx=?',month,p.idx).value);
  assert.equal(sha(b),p.digest);assert.equal(b.length,p.bytes);
  const d=createDecipheriv('aes-256-gcm',unwrapped,b.subarray(0,12));d.setAAD(Buffer.from('SUMOU-MONTHLY-V1|'+month+'|'+m.capturedAt+'|'+p.idx));d.setAuthTag(b.subarray(-16));
  segments.push(d.update(b.subarray(12,-16)),d.final());
  if(p.end){records.push(...gunzipSync(Buffer.concat(segments)).toString('utf8').trimEnd().split('\n').map(JSON.parse));segments=[];}
 }
 for(const r of records)if(r.kind==='row'&&r.row.value?.$pin)r.row.value={$binary:Monthly.readPin(db,month,r.row.value.$pin).toString('base64')};
 assert.equal(segments.length,0);assert.equal(records.filter(r=>r.kind==='row').length,Object.values(m.counts).reduce((a,b)=>a+b,0));
 const users=records.filter(r=>r.table==='users');assert.equal(users.length,1);assert.equal(JSON.parse(users[0].row.payload).username,'admin');
 assert.ok(!JSON.stringify(users).includes('scrypt')&&!JSON.stringify(users).includes('pbkdf2')&&!JSON.stringify(users).includes('Synthetic-Passphrase'));
 assert.ok(!records.some(r=>['sessions','attempts','file_uploads','disc_calls'].includes(r.table)));
 const snap=records.filter(r=>r.table==='chunks'&&r.row.rev===revision);
 const raw=gunzipSync(Buffer.concat(snap.map(r=>Buffer.from(r.row.value.$binary,'base64'))));
 assert.ok(raw.includes(Buffer.from('synthetic ledger')));
 assert.ok(gunzipSync(Buffer.concat(records.filter(r=>r.table==='year_chunks').map(r=>Buffer.from(r.row.value.$binary,'base64')))).includes(Buffer.from('old archive evidence')));
 assert.ok(records.some(r=>r.table==='req_forms'&&r.row.payload.includes('Synthetic approval evidence')));
 const storedParts=records.filter(r=>r.table==='file_parts');assert.equal(storedParts.length,1);
 assert.deepEqual(Buffer.from(storedParts[0].row.value.$binary,'base64'),fixture);
 assert.ok(!JSON.stringify(records).includes('unfinished-upload-fixture'));
 console.log('PASS all scoped snapshot rows decrypted and reconciled, account secrets excluded');
 const readPart=idx=>Buffer.from(db.one('SELECT value FROM monthly_backup_parts WHERE month=? AND idx=?',month,idx).value);
 const manifestBytes=Buffer.from(JSON.stringify(m));
 const readPinned=i=>Verify.sealPinned(key,m,m.pins[i-1],Monthly.readPin(db,month,i));
 const options={expectedHash:result.manifestHash,privateKey,readPart,readPinned};
 const verification=Verify.verify(manifestBytes,options);
 assert.equal(verification.status,'ENCRYPTED_CONTENT_VERIFIED');assert.equal(verification.liveRestoreVerified,false);assert.ok(verification.pins>0);
 assert.throws(()=>Verify.verify(manifestBytes,{...options,expectedHash:'0'.repeat(64)}),/ANCHOR_MISMATCH/);
 assert.throws(()=>Verify.verify(manifestBytes,{...options,readPart:i=>i===1?Buffer.alloc(m.parts[0].bytes):readPart(i)}),/PART_HASH_MISMATCH/);
 const altered=structuredClone(m);altered.counts.users++;const alteredBytes=Buffer.from(JSON.stringify(altered));
 assert.throws(()=>Verify.verify(alteredBytes,{...options,expectedHash:sha(alteredBytes)}),/COMPLETENESS_MISMATCH/);
 assert.throws(()=>Verify.verify(manifestBytes,{...options,readPinned:()=>null}),/MISSING_PINNED_CONTENT/);
 assert.throws(()=>Verify.verify(manifestBytes,{...options,privateKey:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey}),/RECIPIENT_KEY_MISMATCH/);
 console.log('PASS offline independent verifier rejects missing/tampered part, wrong manifest anchor, wrong recipient and fake row count');
 // Legacy v2 packages used one gzip record per encrypted frame. Re-encrypt
 // exactly those decoded lines with a fresh nonce prefix to prove the reader
 // accepts that older representation without weakening integrity checks.
 const legacy=structuredClone(m);delete legacy.recordFrames;legacy.parts=[];legacy.encryptedBytes=0;
 const legacyParts=new Map(),legacyPrefix=randomBytes(8);let legacyIndex=0,legacySegments=[];
 for(const p of m.parts){
  const b=readPart(p.idx),d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAAD(Buffer.from('SUMOU-MONTHLY-V1|'+m.month+'|'+m.capturedAt+'|'+p.idx));d.setAuthTag(b.subarray(-16));legacySegments.push(d.update(b.subarray(12,-16)),d.final());
  if(!p.end)continue;
  for(const line of gunzipSync(Buffer.concat(legacySegments)).toString('utf8').trimEnd().split('\n')){
   const compressed=gzipSync(Buffer.from(line+'\n'));
   for(let off=0;off<compressed.length;off+=512*1024){
    const idx=++legacyIndex,iv=Buffer.alloc(12);legacyPrefix.copy(iv);iv.writeUInt32BE(idx,8);
    const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from('SUMOU-MONTHLY-V1|'+m.month+'|'+m.capturedAt+'|'+idx));
    const enc=Buffer.concat([iv,cipher.update(compressed.subarray(off,off+512*1024)),cipher.final(),cipher.getAuthTag()]);
    legacyParts.set(idx,enc);legacy.parts.push({idx,bytes:enc.length,digest:sha(enc),end:off+512*1024>=compressed.length});legacy.encryptedBytes+=enc.length;
   }
  }legacySegments=[];
 }
 const legacyBytes=Buffer.from(JSON.stringify(legacy));
 assert.equal(Verify.verify(legacyBytes,{...options,expectedHash:sha(legacyBytes),readPart:i=>legacyParts.get(i)}).rows,verification.rows);
 console.log('PASS existing v2 one-record frames remain compatible with bounded NDJSON frame reader');
 // Restore ONLY synthetic primary rows into a separate in-memory trusted schema;
 // never execute SQL from the encrypted manifest or import live fiscal credentials.
 const stage=harness(':memory:',new URL('../public',import.meta.url).pathname,'synthetic-stage-only');
 try{
  stage.storage.db.exec('DELETE FROM meta');
  const primary=new Set(['meta','snapshots','chunks','packed_snapshots','snapshot_attachments','attachment_blobs','daily','year_archives','year_chunks','file_store','file_parts','file_uses','file_years']);
  Verify.verify(manifestBytes,{...options,onRecord:r=>{
   if(r.kind!=='row'||!primary.has(r.table))return;
   const keys=Object.keys(r.row),values=Object.values(r.row).map(v=>v&&typeof v==='object'&&v.$binary?Buffer.from(v.$binary,'base64'):v);
   stage.storage.db.prepare('INSERT INTO '+r.table+' ("'+keys.join('","')+'") VALUES ('+keys.map(()=>'?').join(',')+')').run(...values);
  }});
  const recovered=Year.mergeView(stage.engine.store.current().data,[stage.engine.store.loadYear(2025)]);
  assert.deepEqual(recovered,expectedData);
  const report=d=>{
   const account={},customer={},vendor={};let output=0,input=0;
   for(const j of d.journal)for(const l of j.lines){const n=Math.round((l.debit-l.credit)*100);account[l.account]=(account[l.account]||0)+n;if(l.account==='2100')output-=n;if(l.account==='1300')input+=n;if(l.partner&&l.account==='1200')customer[l.partner]=(customer[l.partner]||0)+n;if(l.partner&&l.account==='2000')vendor[l.partner]=(vendor[l.partner]||0)-n;}
   return {trial:account,output,input,customer,vendor,invoices:d.invoices.map(i=>[i.id,i.total]),bills:d.bills.map(i=>[i.id,i.total])};
  };
  const before=report(expectedData),after=report(recovered);assert.deepEqual(after,before);
  assert.equal(after.output,1500);assert.equal(after.input,3000);assert.equal(after.customer['fixture-c'],11500);assert.equal(after.vendor['fixture-s'],23000);
  assert.equal(after.invoices[0][1],115);assert.equal(after.bills[0][1],230);
  assert.equal(stage.engine.store.files.evidenceProblem(recovered.invAttachments[0]),'');
  console.log('PASS isolated primary-data reconstruction: exact merged archive, trial balances, output/input VAT, customer/vendor balances, invoice/bill totals and attached PDF bytes retained');
  const complete=stageMonthlyBackup(manifestBytes,options);
  try{
   assert.deepEqual(complete.result.tableCounts,m.counts);
   assert.equal(complete.result.status,'ISOLATED_EVIDENCE_MATERIALIZED');assert.equal(complete.result.liveRestoreVerified,false);
   assert.equal(complete.result.totals.vatOutput,1500);assert.equal(complete.result.totals.vatInput,3000);
   assert.equal(complete.result.totals.customers['fixture-c'],11500);assert.equal(complete.result.totals.vendors['fixture-s'],23000);
   assert.equal(complete.stage.prepare('SELECT COUNT(*) AS n FROM req_forms').get().n,1);
   assert.equal(complete.stage.prepare('SELECT content FROM req_files').get().content,'synthetic-request-attachment');
   assert.equal(complete.stage.prepare('SELECT image FROM req_signatures').get().image,'synthetic-signature-image');
   assert.equal(complete.stage.prepare('SELECT body FROM disc_messages').get().body,'Synthetic message evidence');
   assert.deepEqual(Buffer.from(complete.stage.prepare('SELECT data FROM disc_files').get().data,'base64'),fixture);
   assert.equal(complete.stage.prepare('SELECT COUNT(*) AS n FROM doc_events').get().n,1);
   assert.ok(complete.stage.prepare('SELECT COUNT(*) AS n FROM security').get().n>0);
   assert.equal(complete.stage.prepare('SELECT icv FROM zatca_document_sequences WHERE egs_id=?').get('backup-fixture').icv,1);
   assert.equal(Buffer.from(complete.stage.prepare('SELECT submitted_xml FROM zatca_documents').get().submitted_xml).toString(),xml);
   assert.deepEqual(Buffer.from(complete.stage.prepare('SELECT bytes FROM zatca_document_artifacts').get().bytes),artifact);
   const cert=complete.stage.prepare('SELECT key_handle,credential_handle FROM zatca_certificates').get();assert.equal(cert.key_handle,null);assert.equal(cert.credential_handle,null);
   assert.ok(complete.stage.prepare('SELECT payload FROM req_forms').get().payload.includes('Synthetic approval evidence'));
   assert.equal(JSON.parse(complete.stage.prepare('SELECT payload FROM users').get().payload).role,'admin');
   assert.ok(!complete.stage.prepare('SELECT payload FROM users').get().payload.includes('scrypt'));
   assert.throws(()=>complete.stage.exec('DELETE FROM req_forms'),/readonly/i);
   console.log('PASS reusable offline evidence stage materializes ALL captured business tables, exact counts, user role metadata, relational checks and financial totals; not a live ERP restore');
  }finally{complete.close();}

 }finally{stage.close();}

 assert.equal(Monthly.capture(db,month,{...args,now:now+1000}).manifestHash,result.manifestHash);
 assert.throws(()=>db.exec('DELETE FROM monthly_backup_parts WHERE month=?',month),/immutable/);
 assert.throws(()=>db.exec('UPDATE monthly_backup_packages SET manifest_hash=? WHERE month=?','0'.repeat(64),month),/immutable/);
 assert.equal((await api('data','GET',undefined,admin)).body.rev,revision);
 assert.throws(()=>sql.prepare('DELETE FROM file_parts WHERE owner=?').run(fixtureDigest),/pinned/);

 db.files.sweep([],Date.now()+3*86400000);
 assert.equal(sha(Monthly.readPin(db,month,m.pins.find(p=>p.digest===fixtureDigest).pin)),fixtureDigest);
 const changed=await api('data','PATCH',{baseRev:revision,changes:{customers:[{id:'fixture-c',name:'Modified after capture'}]},remove:[]},admin);assert.equal(changed.status,200,JSON.stringify(changed.body));
 db.tx(()=>db.removeSnapshot(revision));
 assert.equal(Verify.verify(manifestBytes,options).status,'ENCRYPTED_CONTENT_VERIFIED');
 console.log('PASS pinned source survives actual later save and file sweep without duplicating file bytes');
 const inline=Buffer.alloc(4096,1),inlineHash=sha(inline);
 const priorUsage=db.storageBytes();
 sql.prepare('INSERT INTO attachment_blobs VALUES (?,?,?)').run(inlineHash,inline.length,inline);
 sql.prepare('INSERT INTO monthly_backup_pins VALUES (?,?,?,?,?,?)').run(month,99999,'attachment_blobs',JSON.stringify([inlineHash]),inline.length,inlineHash);
 db.pruneUnusedAttachments();
 const usage=db.storageBytes();assert.equal(usage.total,priorUsage.total);assert.equal(usage.pinnedExclusiveBytes,priorUsage.pinnedExclusiveBytes+inline.length);
 const current=db.current();const physical=Object.getOwnPropertyDescriptor(h.storage.sql,'databaseSize');
 Object.defineProperty(h.storage.sql,'databaseSize',{configurable:true,value:849*1024*1024});
 const refused=await api('files','POST',{invoice:'fixture-inv',name:'another.pdf',size:fixture.length,digest:'b'.repeat(64),batch:randomUUID()},admin);assert.equal(refused.status,507);
 const normal=await api('data','PATCH',{baseRev:current.meta.rev,changes:{customers:[{id:'fixture-c',name:'Normal ERP save under file headroom pressure'}]},remove:[]},admin);assert.equal(normal.status,200,JSON.stringify(normal.body));
 Object.defineProperty(h.storage.sql,'databaseSize',physical);
 console.log('PASS exclusively pinned blobs stay outside ordinary history quota; global file headroom rejects new upload while primary accounting save succeeds');
 console.log('PASS month capture is idempotent and immutable; revision is unchanged');
}finally{h.close();}
