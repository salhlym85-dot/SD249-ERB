'use strict';
// Offline verification only. Never executes schema SQL from the backup, writes
// a recovered database, replays invoices or opens a network connection.
const {Buffer}=require('node:buffer');
const {createHash,createHmac,createDecipheriv,createCipheriv,privateDecrypt,constants,createPublicKey}=require('node:crypto');
const {gunzipSync}=require('node:zlib');
const {TABLES,monthEnd}=require('./monthly-backup-format');
const SHA=/^[a-f0-9]{64}$/,hash=b=>createHash('sha256').update(b).digest('hex');
const fail=reason=>{throw Error(reason)};
function pinnedCipher(key,m,p,encrypt){
 const derived=createHmac('sha256',key).update('SUMOU-MONTHLY-V2-PINNED-FILE-KEY').digest();
 const iv=Buffer.alloc(12);iv.writeUInt32BE(p.pin,8);
 const cipher=(encrypt?createCipheriv:createDecipheriv)('aes-256-gcm',derived,iv);
 derived.fill(0);
 cipher.setAAD(Buffer.from('SUMOU-MONTHLY-V2|'+m.month+'|'+m.capturedAt+'|'+p.pin+'|'+p.digest+'|'+p.bytes,'utf8'));
 return cipher;
}
function decryptDeliveredPin(envelope,privateKey,m,p){
 if(envelope?.format!=='sumou-pin-delivery-v2'||envelope.month!==m.month||envelope.index!==p.pin||envelope.digest!==p.digest||envelope.bytes!==p.bytes||envelope.keyFingerprint!==m.recipientKeyFingerprint)fail('PIN_DELIVERY_CONTEXT_MISMATCH');
 const key=privateDecrypt({key:privateKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(envelope.wrappedKey,'base64'));
 try{
  const iv=Buffer.from(envelope.iv,'base64'),sealed=Buffer.from(envelope.ciphertext,'base64');
  if(key.length!==32||iv.length!==12||sealed.length!==p.bytes+16)fail('PIN_DELIVERY_ENVELOPE_INVALID');
  const d=createDecipheriv('aes-256-gcm',key,iv);
  d.setAAD(Buffer.from('SUMOU-PIN-DELIVERY-V2|'+m.month+'|'+p.pin+'|'+p.digest+'|'+p.bytes+'|'+m.recipientKeyFingerprint,'utf8'));d.setAuthTag(sealed.subarray(-16));
  const plain=Buffer.concat([d.update(sealed.subarray(0,-16)),d.final()]);
  if(plain.length!==p.bytes||hash(plain)!==p.digest)fail('PIN_DELIVERY_INTEGRITY_FAILED');
  return plain;
 }finally{key.fill(0);}
 }
function sealPinned(key,m,p,plain){
 if(!Buffer.isBuffer(plain)||plain.length!==p.bytes||hash(plain)!==p.digest)fail('PINNED_SOURCE_INTEGRITY_FAILED');
 const c=pinnedCipher(key,m,p,true);
 return Buffer.concat([c.update(plain),c.final(),c.getAuthTag()]);
}
function verify(manifestBytes,{expectedHash,privateKey,readPart,readPinned,onRecord=()=>{}}){
 if(!Buffer.isBuffer(manifestBytes)||manifestBytes.length>1500000||!SHA.test(expectedHash)||hash(manifestBytes)!==expectedHash)fail('MANIFEST_ANCHOR_MISMATCH');
 const m=JSON.parse(manifestBytes.toString('utf8'));
 if(m.format!=='sumou-monthly-encrypted-v2'||m.recordFrames!==undefined&&m.recordFrames!=='ndjson-gzip-v1'||m.algorithm!=='RSA-OAEP-SHA256/AES-256-GCM'||m.cutoffAt!==new Date(monthEnd(m.month)).toISOString()||!Number.isSafeInteger(m.revision)||m.revision<1||!Number.isSafeInteger(m.lateByMs)||m.lateByMs<0||Date.parse(m.capturedAt)-Date.parse(m.cutoffAt)!==m.lateByMs||m.exactCutoff!==(m.lateByMs===0)||m.credentialRecoveryIncluded!==false||m.recoveryVerified!==false||m.delivery!=='PENDING_LOCAL_VERIFICATION')fail('INVALID_MANIFEST');
 if(!Array.isArray(m.parts)||m.parts.length<1||m.parts.length>100000||!m.counts||typeof m.counts!=='object'||Array.isArray(m.counts)||Object.entries(m.counts).some(([k,v])=>!TABLES.includes(k)||!Number.isSafeInteger(v)||v<0))fail('INVALID_PART_INDEX');
 if(hash(createPublicKey(privateKey).export({type:'spki',format:'der'}))!==m.recipientKeyFingerprint)fail('RECIPIENT_KEY_MISMATCH');
 const key=privateDecrypt({key:privateKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(m.wrappedKey,'base64'));
 if(key.length!==32)fail('INVALID_CONTENT_KEY');
 if(!Array.isArray(m.pins)||m.pins.length>100000||m.pins.some((p,i)=>p.pin!==i+1||!Number.isSafeInteger(p.bytes)||p.bytes<1||p.bytes>2*1024*1024||!SHA.test(p.digest))||m.pinnedBytes!==m.pins.reduce((n,p)=>n+p.bytes,0))fail('INVALID_PIN_INDEX');
 const counts={},seenIv=new Set(),seenPins=new Set(),segments=[];
 let encryptedBytes=0,plainBytes=0,recordSize=0,schemaCount=0,sequenceCount=0,records=0,prefix,verifiedSchemaHash;
 try{
  for(const [i,p] of m.parts.entries()){
   if(p.idx!==i+1||!Number.isSafeInteger(p.bytes)||p.bytes<29||p.bytes>512*1024+28||!SHA.test(p.digest)||typeof p.end!=='boolean')fail('INVALID_PART_METADATA');
   const b=readPart(p.idx);
   if(!Buffer.isBuffer(b)||b.length!==p.bytes||hash(b)!==p.digest)fail('PART_HASH_MISMATCH');
   encryptedBytes+=b.length;const iv=b.subarray(0,12);
   if(iv.readUInt32BE(8)!==p.idx||seenIv.has(iv.toString('hex')))fail('INVALID_PART_NONCE');
   if(!prefix)prefix=iv.subarray(0,8).toString('hex');else if(prefix!==iv.subarray(0,8).toString('hex'))fail('INVALID_PART_NONCE');
   seenIv.add(iv.toString('hex'));
   const d=createDecipheriv('aes-256-gcm',key,iv);
   d.setAAD(Buffer.from('SUMOU-MONTHLY-V1|'+m.month+'|'+m.capturedAt+'|'+p.idx));d.setAuthTag(b.subarray(-16));
   const decrypted=Buffer.concat([d.update(b.subarray(12,-16)),d.final()]);
   recordSize+=decrypted.length;
   if(recordSize>16*1024*1024)fail('RECORD_SIZE_LIMIT');
   segments.push(decrypted);
   if(p.end){
    const raw=gunzipSync(Buffer.concat(segments),{maxOutputLength:32*1024*1024});plainBytes+=raw.length;
    const lines=raw.toString('utf8').split('\n');if(lines.pop()!=='')fail('INVALID_RECORD_FRAME');
    for(const line of lines){if(!line)fail('INVALID_RECORD_FRAME');const r=JSON.parse(line);records++;
    if(r.kind==='schema'){
     if(++schemaCount!==1||records!==1||r.buildId!==m.buildId||r.schemaHash!==m.schemaHash||m.schemaHash!==undefined&&hash(JSON.stringify(r.schema))!==m.schemaHash||!Array.isArray(r.schema)||!Array.isArray(r.absent)||r.absent.some(t=>!TABLES.includes(t)))fail('INVALID_SCHEMA_RECORD');
     verifiedSchemaHash=hash(JSON.stringify(r.schema));
     const expectedTables=r.schema.filter(s=>s.type==='table').map(s=>s.name).sort();
     if(JSON.stringify(expectedTables)!==JSON.stringify(Object.keys(m.counts).sort())||TABLES.some(t=>!expectedTables.includes(t)&&!r.absent.includes(t)))fail('TABLE_INVENTORY_MISMATCH');
    }else if(r.kind==='sequences'){
     if(schemaCount!==1||++sequenceCount!==1||!Array.isArray(r.rows)||r.rows.some(x=>!TABLES.includes(x.name)))fail('INVALID_SEQUENCE_RECORD');
    }else if(r.kind==='row'){
     if(schemaCount!==1||!Object.hasOwn(m.counts,r.table)||!r.row||typeof r.row!=='object'||Array.isArray(r.row))fail('INVALID_TABLE_RECORD');
     counts[r.table]=(counts[r.table]||0)+1;
     for(const [field,v] of Object.entries(r.row)){
      if(!v||typeof v!=='object'||!Object.hasOwn(v,'$pin'))continue;
      if(!['chunks','attachment_blobs','file_parts'].includes(r.table)||field!=='value'||Object.keys(v).length!==1||seenPins.has(v.$pin)||!Number.isInteger(v.$pin)||!m.pins[v.$pin-1]||typeof readPinned!=='function')fail('INVALID_PIN_REFERENCE');
      const p=m.pins[v.$pin-1],sealed=readPinned(v.$pin);
      if(!Buffer.isBuffer(sealed)||sealed.length!==p.bytes+16)fail('MISSING_PINNED_CONTENT');
      const d=pinnedCipher(key,m,p,false);d.setAuthTag(sealed.subarray(-16));
      const plain=Buffer.concat([d.update(sealed.subarray(0,-16)),d.final()]);
      if(plain.length!==p.bytes||hash(plain)!==p.digest)fail('PINNED_CONTENT_MISMATCH');
      seenPins.add(v.$pin);r.row[field]={$binary:plain.toString('base64')};
     }
     if(r.table==='users'&&Object.keys(JSON.parse(r.row.payload)).some(k=>!['employeeId','username','name','role','disabledWorkspaces','permissions','actionPermissions','disabled','createdAt','lastLogin'].includes(k)))fail('UNEXPECTED_ACCOUNT_SECRET');
     if(r.table==='zatca_certificates'&&('key_handle'in r.row||'credential_handle'in r.row))fail('UNEXPECTED_CERTIFICATE_HANDLE');
    }else fail('UNKNOWN_RECORD');
    onRecord(r);}
    segments.length=0;recordSize=0;
   }
  }
  if(seenPins.size!==m.pins.length||segments.length||schemaCount!==1||encryptedBytes!==m.encryptedBytes||plainBytes!==m.plainBytes||Object.entries(m.counts).some(([k,n])=>(counts[k]||0)!==n))fail('PACKAGE_COMPLETENESS_MISMATCH');
  return {status:'ENCRYPTED_CONTENT_VERIFIED',month:m.month,revision:m.revision,manifestHash:expectedHash,buildId:m.buildId||'UNVERIFIED_LOCAL_BUILD',schemaHash:verifiedSchemaHash,parts:m.parts.length,pins:m.pins.length,pinnedBytes:m.pinnedBytes,tables:Object.keys(m.counts).length,rows:Object.values(m.counts).reduce((a,b)=>a+b,0),encryptedBytes,credentialRecoveryIncluded:false,liveRestoreVerified:false};
 }finally{key.fill(0);}
}
module.exports={verify,sealPinned,decryptDeliveredPin};
