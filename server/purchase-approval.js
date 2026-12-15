'use strict';
const artwork=Object.freeze({
  "signature": null,
  "stamp": null
});

const Access=require('../public/js/access-policy.js');
const {createHash}=require('node:crypto');
const {Buffer}=require('node:buffer');

const oldStampDigest='ab6d3565d84502b647f9170fed430e99a58fba572b29645fac85c4c286a6f06b';
const defaultSizes={signatureMm:28,stampMm:18};
const imageKeys=['signature','stamp'];
const allowedKeys=new Set([...imageKeys,...Object.keys(defaultSizes)]);
const sizeOk=value=>Number.isInteger(value)&&value>=10&&value<=40;
const legacyImage=value=>typeof value==='string'&&value.length<=700000&&/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
function validPng(value){
  if(!legacyImage(value)||!value.startsWith('data:image/png;base64,'))return false;
  const encoded=value.slice(22);
  if(encoded.length%4!==0||encoded.length>682668)return false;
  const header=Buffer.from(encoded.slice(0,40),'base64');
  if(header.length<24||header.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||header.toString('ascii',12,16)!=='IHDR')return false;
  const width=header.readUInt32BE(16),height=header.readUInt32BE(20);
  return width>0&&height>0&&width<=4096&&height<=4096;
}
function validConfig(config){
  if(!config||typeof config!=='object'||Array.isArray(config))return false;
  return Object.entries(config).every(([k,v])=>allowedKeys.has(k)&&(imageKeys.includes(k)?v===null||validPng(v):sizeOk(v)));
}
function isOldStamp(value){
  return legacyImage(value)&&createHash('sha256').update(Buffer.from(value.split(',')[1],'base64')).digest('hex')===oldStampDigest;
}
function resolveArtwork(data,kind){
  const config=data?.companyApprovalArtwork;
  const current=validConfig(config)?config:{};
  const legacy=kind==='sts'&&config===undefined?data?.timesheetApprovalAssets:null;
  return {
    signature:Object.hasOwn(current,'signature')?current.signature:legacyImage(legacy?.signature)?legacy.signature:artwork.signature,
    stamp:Object.hasOwn(current,'stamp')?current.stamp:legacyImage(legacy?.stamp)&&!isOldStamp(legacy.stamp)?legacy.stamp:artwork.stamp,
    signatureMm:current.signatureMm??defaultSizes.signatureMm,
    stampMm:current.stampMm??defaultSizes.stampMm
  };
}
function purchaseApproval(data,user,params){
  if(!Access.can(user,'purchase','write')||!Access.canAction(user,'purchase','approve')){
    return {status:403,body:{error:'Purchase approval permission required.'}};
  }
  const kind=params.get('kind'),id=params.get('id');
  const records=kind==='po'?data?.purchaseOrders:kind==='prf'?data?.purchaseRequests:kind==='sts'?data?.supplierTimesheets:null;
  if(kind==='sts'&&user.role!=='admin')return {status:403,body:{error:'Administrator only.'}};
  const record=id&&records?.find(item=>item.id===id);
  if(!record)return {status:404,body:{error:'Purchase document not found.'}};
  const approved=kind==='sts'?(record.status||'approved')==='approved':Access.purchaseDocumentApproved(kind,record);
  if(!approved)return {status:409,body:{error:'Save the approval before printing the signed document.'}};
  return {status:200,body:resolveArtwork(data,kind)};
}
module.exports=Object.assign(purchaseApproval,{validConfig,resolveArtwork,defaults:()=>resolveArtwork(null)});
