'use strict';
const {Buffer}=require('node:buffer');
const {createPublicKey,privateDecrypt,publicEncrypt,verify:verifySignature,sign,randomBytes,createCipheriv,createDecipheriv,constants}=require('node:crypto');
function anchorMessage(value){return Buffer.from(JSON.stringify(['SUMOU-INDEPENDENT-ANCHOR-V1',value.month,value.revision,value.manifestHash,value.recipientFingerprint]));}
function openAnchor(bytes,privateKey){
 const x=JSON.parse(bytes);if(x.format!=='sumou-independent-anchor-encrypted-v1')throw Error('Invalid anchor format.');
 const key=privateDecrypt({key:privateKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(x.wrappedKey,'base64'));
 try{const iv=Buffer.from(x.iv,'base64'),sealed=Buffer.from(x.data,'base64');if(key.length!==32||iv.length!==12||sealed.length>8192||sealed.length<17)throw Error('Invalid anchor envelope.');
  const d=createDecipheriv('aes-256-gcm',key,iv);d.setAAD(Buffer.from('SUMOU-INDEPENDENT-ANCHOR-V1'));d.setAuthTag(sealed.subarray(-16));const a=JSON.parse(Buffer.concat([d.update(sealed.subarray(0,-16)),d.final()]));
  if(!verifySignature('sha256',anchorMessage(a),{key:createPublicKey(privateKey),padding:constants.RSA_PKCS1_PSS_PADDING,saltLength:32},Buffer.from(a.signature,'base64')))throw Error('Independent anchor signature invalid.');
  return a;
 }finally{key.fill(0);}
}
function sealAnchor(value,privateKey){
 const signature=sign('sha256',anchorMessage(value),{key:privateKey,padding:constants.RSA_PKCS1_PSS_PADDING,saltLength:32}).toString('base64');
 const key=randomBytes(32),iv=randomBytes(12);
 try{const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from('SUMOU-INDEPENDENT-ANCHOR-V1'));
  const data=Buffer.concat([cipher.update(Buffer.from(JSON.stringify({...value,signature}))),cipher.final(),cipher.getAuthTag()]);
  const wrappedKey=publicEncrypt({key:createPublicKey(privateKey),padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key);
  const blob=Buffer.from(JSON.stringify({format:'sumou-independent-anchor-encrypted-v1',wrappedKey:wrappedKey.toString('base64'),iv:iv.toString('base64'),data:data.toString('base64')}));
  return blob;
 }finally{key.fill(0);}
}
module.exports={anchorMessage,openAnchor,sealAnchor};
