#!/usr/bin/env node
/* Windows recipient only. It never receives administrative credentials and
 * never sends company data outside the configured ERP and local folder.
 * The only decrypted material resides in process memory during verification.
 */
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomBytes,generateKeyPairSync,createHash,createPrivateKey,createPublicKey,privateDecrypt,publicEncrypt,verify as verifySignature,constants,createCipheriv,createDecipheriv,scryptSync,sign} from 'node:crypto';
import Verify from '../../server/monthly-backup-verify.js';
import Receipt from '../../server/monthly-backup-receipt.js';
import RecoveryKey from '../../server/monthly-backup-recovery-key.js';
import Anchor from '../../server/monthly-backup-anchor.js';
const {anchorMessage,openAnchor,sealAnchor}=Anchor;
const {sealRecoveryKey,openRecoveryKey}=RecoveryKey;
const hash=b=>createHash('sha256').update(b).digest('hex'),SHA=/^[a-f0-9]{64}$/;
const APP=process.env.LOCALAPPDATA?path.join(process.env.LOCALAPPDATA,'SumouMonthlyBackup'):null;
const configFile=APP&&path.join(APP,'recipient.dpapi'),enrollment=APP&&path.join(APP,'public-enrollment.json');
const fail=m=>{throw Error(m)};
function windows(){if(process.platform!=='win32'||!APP)fail('Windows recipient requires an interactive Windows user profile.');}
function ps(command,stdin=''){
 const r=spawnSync('powershell.exe',['-NoProfile','-STA','-Command',"$ErrorActionPreference='Stop'; "+command],{encoding:'utf8',input:stdin,windowsHide:false,maxBuffer:4*1024*1024});
 if(r.error||r.status!==0)fail('Windows secure operation failed or was cancelled.');
 return r.stdout.trim();
}
function dpapi(data,protect){
 const method=protect?'Protect':'Unprotect';
 const out=ps("Add-Type -AssemblyName System.Security; $inputBytes=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $result=[Security.Cryptography.ProtectedData]::"+method+"($inputBytes,[Text.Encoding]::UTF8.GetBytes('SumouMonthlyBackupV2'),[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Write([Convert]::ToBase64String($result))",Buffer.from(data).toString('base64'));
 return Buffer.from(out,'base64');
}
function pickFolder(label){
 const result=ps("Add-Type -AssemblyName System.Windows.Forms; $d=New-Object Windows.Forms.FolderBrowserDialog; $d.Description='"+label+"'; if($d.ShowDialog() -ne [Windows.Forms.DialogResult]::OK){ exit 2 }; [Console]::Write($d.SelectedPath)");
 if(!path.isAbsolute(result)||result.startsWith('\\\\'))fail('Choose an authorized local Windows folder, not a network share.');
 const resolved=fs.realpathSync(result);if(!fs.statSync(resolved).isDirectory())fail('Folder cannot be used.');return resolved;
}
function passphrase(label){
 return ps("$c=Get-Credential -UserName 'Sumou recovery key' -Message '"+label+"'; if(!$c){exit 2}; [Console]::Write($c.GetNetworkCredential().Password)");
}
function origin(value){
 const u=new URL(value);
 if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash||u.port)fail('Enter the exact HTTPS ERP origin only.');
 return u.origin;
}
function separateFolders(a,b){
 const aa=path.resolve(a).toLowerCase(),bb=path.resolve(b).toLowerCase(),rel=path.relative(aa,bb),rev=path.relative(bb,aa);
 return !!rel&&!!rev&&(rel.startsWith('..')||path.isAbsolute(rel))&&(rev.startsWith('..')||path.isAbsolute(rev));
}
function writeNew(file,bytes){
 const fd=fs.openSync(file,'wx',0o600);try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
}
function sameOrWrite(file,b){if(fs.existsSync(file)){if(!fs.readFileSync(file).equals(b))fail('Existing evidence differs. Do not overwrite it.');}else writeNew(file,b);}
function folderProbe(folder){
 const probe=path.join(folder,'.sumou-probe-'+randomBytes(12).toString('hex')),key=randomBytes(32),iv=randomBytes(12),plain=randomBytes(32);
 try{
  const c=createCipheriv('aes-256-gcm',key,iv),sealed=Buffer.concat([iv,c.update(plain),c.final(),c.getAuthTag()]);
  writeNew(probe,sealed);const b=fs.readFileSync(probe),d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAuthTag(b.subarray(-16));
  if(!Buffer.concat([d.update(b.subarray(12,-16)),d.final()]).equals(plain))fail('Folder readback verification failed.');
  return hash(sealed);
 }finally{key.fill(0);plain.fill(0);try{fs.unlinkSync(probe)}catch{}}
}
function setup(host){
 windows();const url=origin(host);
 if(fs.existsSync(configFile))fail('Recipient already configured. Do not replace its protected key.');
 const folder=pickFolder('Choose the authorized monthly backup folder');
 const recovery=pickFolder('Choose a separate folder for the password-encrypted recovery key');
 if(!separateFolders(folder,recovery))fail('Use a separate recovery-key folder; do not store it beside the backups.');
 folderProbe(folder);folderProbe(recovery);
 const pass=passphrase('Set a separate strong recovery passphrase (at least 16 characters)'),again=passphrase('Repeat recovery passphrase');
 if(pass.length<16||pass.length>256||pass!==again)fail('Recovery passphrase is too short or confirmation differs.');
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072});
 const der=publicKey.export({type:'spki',format:'der'}),fingerprint=hash(der),token=randomBytes(32).toString('hex');
 const escrow=sealRecoveryKey(privateKey,pass);
 const escrowPath=path.join(recovery,'sumou-monthly-recovery-'+fingerprint.slice(0,16)+'.recovery.json');writeNew(escrowPath,escrow);
 // Verify the independent exported recovery key before recording enrollment.
 if(hash(openRecoveryKey(fs.readFileSync(escrowPath),pass).export({type:'pkcs8',format:'der'}))!==hash(privateKey.export({type:'pkcs8',format:'der'})))fail('Recovery-key verification failed.');
 fs.mkdirSync(APP,{recursive:true});
 const secret=Buffer.from(JSON.stringify({url,folder,anchorFolder:recovery,token,fingerprint,privateKey:privateKey.export({type:'pkcs8',format:'pem'})}));
 try{writeNew(configFile,dpapi(secret,true));}finally{secret.fill(0);}
 writeNew(enrollment,Buffer.from(JSON.stringify({publicKey:der.toString('base64'),tokenHash:hash(token)},null,2)));
 console.log('Recipient prepared. Public enrollment JSON: '+enrollment);
 console.log('Keep the password-encrypted recovery key separately and remember its passphrase. Do not share the protected key, token or passphrase.');
}
function recoverEnrollment(host,keyFile){
 windows();const url=origin(host);
 if(!keyFile)fail('Choose the separately protected recovery key path.');
 const pass=passphrase('Enter the separate recovery key passphrase'),privateKey=openRecoveryKey(fs.readFileSync(keyFile),pass),der=createPublicKey(privateKey).export({type:'spki',format:'der'});
 const fingerprint=hash(der),folder=pickFolder('Choose the authorized backup destination for this recovered device'),recovery=fs.realpathSync(path.dirname(keyFile)),token=randomBytes(32).toString('hex');
 if(!separateFolders(folder,recovery))fail('Recovery anchor folder must be separate from package folder.');folderProbe(folder);folderProbe(recovery);fs.mkdirSync(APP,{recursive:true});
 if(fs.existsSync(enrollment)){const old=JSON.parse(fs.readFileSync(enrollment,'utf8'));if(hash(Buffer.from(old.publicKey,'base64'))!==fingerprint)fail('Recovery key differs from the previously enrolled recipient; no configuration changed.');}
 const newConfig=configFile+'.new-'+randomBytes(6).toString('hex'),newPublic=enrollment+'.new-'+randomBytes(6).toString('hex');
 const secret=Buffer.from(JSON.stringify({url,folder,anchorFolder:recovery,token,fingerprint,privateKey:privateKey.export({type:'pkcs8',format:'pem'})}));
 try{writeNew(newConfig,dpapi(secret,true));writeNew(newPublic,Buffer.from(JSON.stringify({publicKey:der.toString('base64'),tokenHash:hash(token)},null,2)));}
 finally{secret.fill(0);}
 const tag='.'+Date.now()+'.retained';
 if(fs.existsSync(configFile))fs.renameSync(configFile,configFile+tag);
 if(fs.existsSync(enrollment))fs.renameSync(enrollment,enrollment+tag);
 fs.renameSync(newConfig,configFile);fs.renameSync(newPublic,enrollment);
 console.log('Recovered the same key identity with a new device token. Revoke old recipient access in ERP and register the new public enrollment JSON: '+enrollment);
 console.log('After registration run prove, then reactivate the scheduler. Previous encrypted packages remain compatible with the recovered key.');
}
function config(){
 windows();const b=dpapi(fs.readFileSync(configFile),false);
 try{const c=JSON.parse(b);c.url=origin(c.url);c.privateKey=createPrivateKey(c.privateKey);if(!SHA.test(c.fingerprint)||!SHA.test(c.token)||!path.isAbsolute(c.folder)||!path.isAbsolute(c.anchorFolder||'')||!separateFolders(c.folder,c.anchorFolder))fail('Invalid protected recipient configuration.');return c;}finally{b.fill(0);}
}
async function request(c,route,body,max=3*1024*1024){
 if(!/^(status|challenge|prove|\d{4}-\d{2}\/(manifest|ack|failure|health-challenge|part\/\d+|pin\/\d+))$/.test(route))fail('Unexpected delivery route');
 const r=await fetch(c.url+'/api/monthly-backup/delivery/'+route,{method:body?'POST':'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(120000),headers:{Authorization:'Bearer '+c.token,'X-ERP':'1','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 if(!r.ok){await r.body?.cancel();fail('ERP backup request failed (HTTP '+r.status+').');}
 const reader=r.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();fail('Unexpected response size.');}chunks.push(value);}}finally{reader.releaseLock();}
 return {bytes:Buffer.concat(chunks),anchor:r.headers.get('x-backup-manifest-sha256')};
}
const json=b=>JSON.parse(b.bytes.toString('utf8'));
async function prove(c){
 const challenge=json(await request(c,'challenge'));
 if(challenge.keyFingerprint!==c.fingerprint)fail('Server recipient key mismatch.');
 if(challenge.verified){console.log('Recipient already verified.');return;}
 const plain=privateDecrypt({key:c.privateKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(challenge.encryptedChallenge,'base64'));
 try{
  const r=json(await request(c,'prove',{challenge:plain.toString('hex'),localProbeHash:folderProbe(c.folder)}));
  if(!r.recipientVerified)fail('Recipient verification was not confirmed.');
  console.log('Local encrypted folder probe and recipient key verified. Activate monthly capture in ERP Settings.');
 }finally{plain.fill(0);}
}
function saveAnchor(c,m,anchor){
 const value={month:m.month,revision:m.revision,manifestHash:anchor,recipientFingerprint:c.fingerprint};
 const file=path.join(c.anchorFolder,'Sumou-anchor-'+m.month+'-rev-'+m.revision+'-'+anchor.slice(0,12)+'.enc.json');
 if(fs.existsSync(file)){const old=openAnchor(fs.readFileSync(file),c.privateKey);if(!anchorMessage(old).equals(anchorMessage(value)))fail('Existing independent anchor differs.');return;}
 const blob=sealAnchor(value,c.privateKey);writeNew(file,blob);
 if(!anchorMessage(openAnchor(fs.readFileSync(file),c.privateKey)).equals(anchorMessage(value)))fail('Independent anchor read-back failed.');
}
async function signedHealth(c,month,kind,receipt){
 const challenge=json(await request(c,month+'/health-challenge'));if(!SHA.test(challenge.nonce||''))fail('Invalid server health challenge.');
 const body={...receipt,nonce:challenge.nonce};
 const signature=sign('sha256',Receipt.receiptMessage(month,c.fingerprint,body),{key:c.privateKey,padding:constants.RSA_PKCS1_PSS_PADDING,saltLength:32}).toString('base64');
 return json(await request(c,month+'/'+kind,{...body,signature}));
}
async function deliver(c,packageInfo){
 const month=packageInfo.month;if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))fail('Invalid month');
 const {bytes,anchor}=await request(c,month+'/manifest');
 if(!SHA.test(anchor||'')||anchor!==packageInfo.manifest_hash||hash(bytes)!==anchor)fail('Server manifest anchor mismatch.');
 const m=JSON.parse(bytes);if(m.format!=='sumou-monthly-encrypted-v2'||m.recipientKeyFingerprint!==c.fingerprint||m.month!==month||!Number.isSafeInteger(m.revision)||!Array.isArray(m.parts)||!Array.isArray(m.pins)||m.parts.length>100000||m.pins.length>100000)fail('Manifest scope mismatch.');
 const final=path.join(c.folder,'Sumou-'+month+'-rev-'+m.revision+'-'+anchor.slice(0,12)),partial=final+'.partial',target=fs.existsSync(final)?final:partial;
 if(!fs.existsSync(target))fs.mkdirSync(target);
 if(fs.lstatSync(target).isSymbolicLink())fail('Backup destination is a symbolic link.');
 sameOrWrite(path.join(target,'manifest.json'),bytes);
 sameOrWrite(path.join(target,'manifest.sha256'),Buffer.from(anchor+'\n'));
 const key=privateDecrypt({key:c.privateKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(m.wrappedKey,'base64'));
 if(key.length!==32)fail('Invalid encrypted content key.');
 try{
  if(target===partial){
   for(const [i,p] of m.parts.entries()){
    if(p.idx!==i+1||!SHA.test(p.digest)||!Number.isSafeInteger(p.bytes)||p.bytes<29||p.bytes>512*1024+28)fail('Invalid part metadata');
    const file=path.join(target,'part-'+p.idx+'.enc');
    if(fs.existsSync(file)){if(fs.statSync(file).size!==p.bytes||hash(fs.readFileSync(file))!==p.digest)fail('Existing partial evidence differs; investigate before retrying.');continue;}
    const b=(await request(c,month+'/part/'+p.idx,undefined,p.bytes)).bytes;if(b.length!==p.bytes||hash(b)!==p.digest)fail('Encrypted part checksum mismatch.');writeNew(file,b);
   }
   for(const [i,p] of m.pins.entries()){
    if(p.pin!==i+1||!SHA.test(p.digest)||!Number.isSafeInteger(p.bytes)||p.bytes<1||p.bytes>2*1024*1024)fail('Invalid pinned metadata.');
    const file=path.join(target,'pin-'+p.pin+'.enc');if(fs.existsSync(file))continue;
    const envelope=json(await request(c,month+'/pin/'+p.pin,undefined,Math.ceil((p.bytes+16)*4/3)+4096));
    const b=Verify.decryptDeliveredPin(envelope,c.privateKey,m,p);
    try{writeNew(file,Verify.sealPinned(key,m,p,b));}finally{b.fill(0);}
   }
  }
  const result=Verify.verify(bytes,{expectedHash:anchor,privateKey:c.privateKey,readPart:i=>fs.readFileSync(path.join(target,'part-'+i+'.enc')),readPinned:i=>fs.readFileSync(path.join(target,'pin-'+i+'.enc'))});
  const contentReceipt={status:result.status,manifestHash:anchor,parts:result.parts,pins:result.pins,rows:result.rows};
  const receipt={...contentReceipt,receiptHash:hash(JSON.stringify(contentReceipt))};
  const receiptFile=path.join(target,'receipt.json');
  if(fs.existsSync(receiptFile)){
   const prior=JSON.parse(fs.readFileSync(receiptFile));if(!SHA.test(prior.receiptHash||'')||Object.keys(contentReceipt).some(k=>prior[k]!==contentReceipt[k]))fail('Existing local receipt differs from verified content.');
   receipt.receiptHash=prior.receiptHash;
  }else writeNew(receiptFile,Buffer.from(JSON.stringify(receipt)));
  if(target===partial){if(fs.existsSync(final))fail('Completed package already exists. No file overwritten.');fs.renameSync(partial,final);}
  // Reopen the final directory and authenticate the complete encrypted package
  // again before sending delivery confirmation. A receipt cannot replace data.
  Verify.verify(fs.readFileSync(path.join(final,'manifest.json')),{expectedHash:anchor,privateKey:c.privateKey,readPart:i=>fs.readFileSync(path.join(final,'part-'+i+'.enc')),readPinned:i=>fs.readFileSync(path.join(final,'pin-'+i+'.enc'))});
  try{saveAnchor(c,m,anchor);}catch{try{await reportLocalFailure(c,packageInfo,'LOCAL_ANCHOR_UNAVAILABLE');}catch{}fail('Independent recovery anchor folder is unavailable; delivery remains pending.');}
  const ack=await signedHealth(c,month,'ack',receipt);if(ack.status!=='CLIENT_VERIFIED')fail('Server delivery confirmation was not recorded.');
  console.log(month+': encrypted package saved and verified.');
 }finally{key.fill(0);}
}
async function reportLocalFailure(c,p,code){
 const response=await request(c,p.month+'/manifest');if(response.anchor!==p.manifest_hash||hash(response.bytes)!==response.anchor)fail('Manifest anchor mismatch when reporting local failure.');
 const m=JSON.parse(response.bytes),b={status:'CLIENT_VERIFICATION_FAILED',code,manifestHash:p.manifest_hash,receiptHash:hash(code),parts:m.parts.length,pins:m.pins.length,rows:Object.values(m.counts).reduce((a,b)=>a+b,0)};
 await signedHealth(c,p.month,'failure',b);
}
async function run(c){
 const status=json(await request(c,'status'));if(!status.recipientVerified)fail('Complete recipient proof first.');
 const pending=status.packages.filter(p=>!p.verified_at);
 for(const p of pending)await deliver(c,p);
 // Re-open and independently verify every retained package at least once per
 // month. Missing folders fail immediately even outside the periodic check.
 let localFailures=0;
 for(const p of status.packages.filter(x=>x.verified_at)){
  const f=path.join(c.folder,'Sumou-'+p.month+'-rev-'+p.revision+'-'+p.manifest_hash.slice(0,12));
  const checked=path.join(f,'local-verification-month.txt'),localMonth=new Date().toISOString().slice(0,7);
  let code='';
  if(!fs.existsSync(f))code='LOCAL_PACKAGE_MISSING';
  else if(!fs.existsSync(checked)||fs.readFileSync(checked,'utf8')!==localMonth){
   try{const bytes=fs.readFileSync(path.join(f,'manifest.json')),result=Verify.verify(bytes,{expectedHash:p.manifest_hash,privateKey:c.privateKey,readPart:i=>fs.readFileSync(path.join(f,'part-'+i+'.enc')),readPinned:i=>fs.readFileSync(path.join(f,'pin-'+i+'.enc'))});
    try{saveAnchor(c,JSON.parse(bytes),p.manifest_hash);}catch{code='LOCAL_ANCHOR_UNAVAILABLE';throw Error('Anchor unavailable');}
    const receipt=JSON.parse(fs.readFileSync(path.join(f,'receipt.json')));
    if(receipt.manifestHash!==p.manifest_hash||receipt.receiptHash!==p.receipt_hash||receipt.parts!==result.parts||receipt.pins!==result.pins||receipt.rows!==result.rows||receipt.status!==result.status)fail('Local receipt differs from verified data.');
    if((await signedHealth(c,p.month,'ack',receipt)).status!=='CLIENT_VERIFIED')fail('Fresh health confirmation failed.');
    const tmp=checked+'.'+randomBytes(6).toString('hex');writeNew(tmp,Buffer.from(localMonth));fs.renameSync(tmp,checked);
   }catch{code=code||'LOCAL_PACKAGE_CORRUPT';}
  }
  if(code){localFailures++;try{await reportLocalFailure(c,p,code);}catch{}console.error(p.month+': '+code+'; review ERP backup alert and independent recovery copy.');}
 }
 if(localFailures)fail('One or more previously verified local packages are missing or corrupt.');
 if(status.overdue||status.status==='CAPTURE_FAILED')fail('Server monthly capture failed or overdue. Review ERP backup status.');
 if(!pending.length)console.log('No pending monthly packages.');
}
try{
 const [command,arg]=process.argv.slice(2);
 if(command==='setup')setup(arg);
 else if(command==='recover-enrollment')recoverEnrollment(arg,process.argv[4]);
 else if(command==='prove')await prove(config());
 else if(command==='run')await run(config());
 else if(command==='recover'){
  const c=config(),status=json(await request(c,'status')),p=status.packages.find(p=>p.month===arg);if(!p)fail('Monthly package is unavailable.');await deliver(c,p);
 }else if(command==='read-anchor'){
  windows();const file=arg,keyPath=process.argv[4];if(!file||!keyPath)fail('Provide encrypted anchor and recovery key file paths.');
  const pass=passphrase('Enter the separate recovery key passphrase'),privateKey=openRecoveryKey(fs.readFileSync(keyPath),pass),a=openAnchor(fs.readFileSync(file),privateKey);console.log(JSON.stringify({month:a.month,revision:a.revision,manifestHash:a.manifestHash,signatureVerified:true}));
 }else if(command==='verify-recovery'){
  windows();const folder=path.resolve(arg),keyPath=process.argv[4],expected=process.argv[5];if(!SHA.test(expected||'')||!keyPath)fail('Provide package directory, separately stored encrypted recovery key path, and independently trusted manifest hash.');
  const pass=passphrase('Enter the separately stored recovery key passphrase'),privateKey=openRecoveryKey(fs.readFileSync(keyPath),pass);
  const result=Verify.verify(fs.readFileSync(path.join(folder,'manifest.json')),{expectedHash:expected,privateKey,readPart:i=>fs.readFileSync(path.join(folder,'part-'+i+'.enc')),readPinned:i=>fs.readFileSync(path.join(folder,'pin-'+i+'.enc'))});
  console.log(JSON.stringify(result));
 }else if(command==='verify'){
  const c=config(),folder=path.resolve(arg),expected=process.argv[4];if(!SHA.test(expected||''))fail('Provide the independently trusted manifest hash from ERP or a separately preserved anchor.');
  const result=Verify.verify(fs.readFileSync(path.join(folder,'manifest.json')),{expectedHash:expected,privateKey:c.privateKey,readPart:i=>fs.readFileSync(path.join(folder,'part-'+i+'.enc')),readPinned:i=>fs.readFileSync(path.join(folder,'pin-'+i+'.enc'))});
  console.log(JSON.stringify(result));
 }else fail('Usage: setup HTTPS_ERP_ORIGIN | recover-enrollment HTTPS_ERP_ORIGIN ENCRYPTED_RECOVERY_KEY | prove | run | recover YYYY-MM | verify PACKAGE_DIRECTORY TRUSTED_MANIFEST_SHA256 | verify-recovery PACKAGE_DIRECTORY KEY_FILE TRUSTED_MANIFEST_SHA256 | read-anchor ANCHOR_FILE KEY_FILE');
}catch(e){console.error('BACKUP STOPPED: '+String(e.message).replace(/[\r\n]/g,' ').slice(0,200));process.exitCode=1;}
