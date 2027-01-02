'use strict';

const {Buffer}=require('node:buffer');
const {createHash}=require('node:crypto');
const {validate}=require('../public/js/order-attachment.js');
const {check}=require('./file-check.js');
const Rules=require('../public/js/file-rules.js');

const collections={
 invAttachments:['invoices','invId'],
 // Sales order, purchase order and supplier timesheet files (update file, 24 Dec 2026).
 soAttachments:['salesOrders','soId'],
 // Product photo and documents (product screen, 2 Jan 2027).
 itemAttachments:['items','itemId'],
 activityAttachments:['salesActivities','activityId'],
 poAttachments:['purchaseOrders','poId'],
 stsAttachments:['supplierTimesheets','stsId'],
 billAttachments:['bills','billId','billDrafts'],
 payAttachments:['payments','payId','paymentDrafts'],
 employeeDocs:['employees','empId']
};
const rows=(data,key)=>Array.isArray(data?.[key])?data[key]:[];
const fileDigest=bytes=>createHash('sha256').update(bytes).digest('hex');
const encodedSize=2*1024*1024;

/* Files of invoices, vendor bills, sales orders and purchase orders: a stored file (digest) must have passed the server's checks; a file inside the record is
   checked the same way. The same file twice on one document needs the person's choice (copy). */
function storedFileIssue(key,link,file,before,next,old,strict,storedProblem){
 if(file.digest===undefined&&file.data===undefined&&!before)return 'The attachment has no file.';
 if(file.digest!==undefined){
  if(file.data!==undefined)return 'The attachment record is not valid.';
  if(before&&['digest','mime','name','size'].every(f=>before[f]===file[f]))return '';
  // A restored backup keeps its records; a file that is not on this server is shown as unavailable.
  if(strict)return '';
  const bad=storedProblem?storedProblem(file):'The attached file was not uploaded or has not passed the checks.';
  if(bad)return bad;
  if(!before&&file.copy!==true&&rows(next,key).some(a=>a&&a!==file&&a[link]===file[link]&&a.digest===file.digest&&a.copy!==true))return Rules.text('duplicate',0,'en',key);
  return '';
 }
 if(before&&['data','mime','name','size'].every(f=>before[f]===file[f])||strict)return '';
 try{check(Buffer.from(file.data,'base64'),file.name);}catch{return 'The attached file is damaged or did not pass the security checks.';}
 return '';
}
function attachmentIssues(next,old,{strict=false,storedProblem=null}={}){
 const issues=[];
 for(const [key,[parents,link,drafts]] of Object.entries(collections)){
  const previous=new Map(rows(old,key).filter(Boolean).map(row=>[row.id,row]));
  const parentIds=new Set([...rows(next,parents),...rows(next,drafts)].map(row=>row?.id));
  const previousParents=new Set([...rows(old,parents),...rows(old,drafts)].map(row=>row?.id));
  const vendors=data=>new Map([...rows(data,parents),...rows(data,drafts)].map(row=>[row?.id,row?.supplierId]));
  const fromVendor=drafts&&vendors(old),toVendor=drafts&&vendors(next);
  const seen=new Set();
  if(next[key]!==undefined&&!Array.isArray(next[key])&&next[key]!==old?.[key])
   issues.push({code:'attachment_collection',ref:key,detail:'The attachment collection must be a list.'});
  for(const file of rows(next,key)){
   const ref=key+':'+String(file?.id||'');
   const before=previous.get(file?.id);
   if(!file?.id||seen.has(file.id)){
    issues.push({code:'attachment_id',ref,detail:'Attachment identifiers must be present and unique.'});
    continue;
   }
   seen.add(file.id);
   if(!parentIds.has(file[link])&&(!before||before[link]!==file[link]||previousParents.has(file[link])))
    issues.push({code:'attachment_parent',ref,detail:'An attachment must belong to an existing document or employee.'});
   if(drafts&&before&&fromVendor.get(before[link])&&fromVendor.get(before[link])!==toVendor.get(file[link]))
    issues.push({code:'attachment_supplier',ref,detail:'A bill attachment cannot move to another supplier.'});
   if(Object.hasOwn(Rules.documents,key)){
    const bad=storedFileIssue(key,link,file,before,next,old,strict,storedProblem);
    if(bad)issues.push({code:'attachment_invalid',ref,detail:bad});
    if(bad||file.digest!==undefined)continue;
   }
   if(before&&['data','mime','name','size'].every(field=>before[field]===file[field]))continue;
   try{
    validate(file);
    if(file.size!==Buffer.byteLength(file.data,'base64'))throw Error('Size mismatch');
   }catch{
    issues.push({code:'attachment_invalid',ref,detail:'Attach a valid PDF, PNG or JPEG of at most 2 MiB.'});
   }
  }
 }
 return issues;
}

// Visit only the attachment collections above and the customer PO source file. Other uses of base64 in the
// company data remain ordinary fields and never become storage references.
function mapFiles(data,transform){
 const output={...data};
 for(const key of Object.keys(collections)){
  if(Array.isArray(data[key]))output[key]=data[key].map((file,index)=>transform(file,key+':'+index));
 }
 if(Array.isArray(data.customerPos))output.customerPos=data.customerPos.map((order,index)=>order?.sourceAttachment?
  {...order,sourceAttachment:transform(order.sourceAttachment,'customerPos:'+index)}:order);
 return output;
}

function packFiles(data){
 const files=new Map();
 const references=[];
 const packed=mapFiles(data,(file,field)=>{
  if(!file||typeof file.data!=='string'||!file.data.length||file.data.length>Math.ceil(encodedSize/3)*4)return file;
  const bytes=Buffer.from(file.data,'base64');
  // Older archives can contain malformed or non-canonical inline files.
  // Preserve those bytes in that snapshot so legacy data round-trips exactly.
  if(!bytes.length||bytes.length>encodedSize||bytes.toString('base64')!==file.data)return file;
  const id=fileDigest(bytes);
  files.set(id,bytes);
  references.push([field,id]);
  return {...file,data:null};
 });
 return {snapshot:{data:packed,references},files};
}

function unpackFiles(snapshot,lookup){
 const cached=new Map();
 const references=new Map(snapshot.references);
 if(references.size!==snapshot.references.length)throw Error('Duplicate attachment reference');
 const data=mapFiles(snapshot.data,(file,field)=>{
  if(!references.has(field))return file;
  const id=references.get(field);
  references.delete(field);
  if(file?.data!==null)throw Error('Invalid attachment location');
  let base64=cached.get(id);
  if(base64===undefined){
   if(typeof id!=='string'||!/^[0-9a-f]{64}$/.test(id))throw Error('Invalid attachment reference');
   const hit=lookup(id);
   if(!hit||hit.length<1||hit.length>encodedSize||fileDigest(hit)!==id)throw Error('Stored attachment failed integrity verification');
   base64=hit.toString('base64');
   cached.set(id,base64);
  }
  return {...file,data:base64};
 });
 if(references.size)throw Error('Missing attachment location');
 return data;
}

module.exports={attachmentIssues,packFiles,unpackFiles};
