'use strict';
const {Buffer}=require('node:buffer');
const {randomBytes,createCipheriv,createDecipheriv,scryptSync,createPrivateKey}=require('node:crypto');
function sealRecoveryKey(privateKey,pass){
 const salt=randomBytes(16),iv=randomBytes(12),key=scryptSync(pass,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024});
 const plain=privateKey.export({type:'pkcs8',format:'der'});
 try{
  const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from('SUMOU-RECOVERY-KEY-V1'));
  return Buffer.from(JSON.stringify({format:'sumou-separate-recovery-key-v1',algorithm:'scrypt-32768-8-3/AES-256-GCM',salt:salt.toString('base64'),iv:iv.toString('base64'),data:Buffer.concat([cipher.update(plain),cipher.final()]).toString('base64'),tag:cipher.getAuthTag().toString('base64')}));
 }finally{plain.fill(0);key.fill(0);}
}
function openRecoveryKey(bytes,pass){
 const x=JSON.parse(bytes);if(x.format!=='sumou-separate-recovery-key-v1'||x.algorithm!=='scrypt-32768-8-3/AES-256-GCM')throw Error('Unsupported encrypted recovery key.');
 const salt=Buffer.from(x.salt,'base64'),iv=Buffer.from(x.iv,'base64'),tag=Buffer.from(x.tag,'base64'),data=Buffer.from(x.data,'base64');
 if(salt.length!==16||iv.length!==12||tag.length!==16||data.length>16384)throw Error('Invalid encrypted recovery key.');
 const key=scryptSync(pass,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024});
 let plain;try{const d=createDecipheriv('aes-256-gcm',key,iv);d.setAAD(Buffer.from('SUMOU-RECOVERY-KEY-V1'));d.setAuthTag(tag);plain=Buffer.concat([d.update(data),d.final()]);return createPrivateKey({key:plain,type:'pkcs8',format:'der'});}finally{key.fill(0);plain?.fill(0);}
}
module.exports={sealRecoveryKey,openRecoveryKey};
