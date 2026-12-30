'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const readJSON=(file,def)=>{try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch(e){if(e.code==='ENOENT')return def;throw e}};
const Integrity=require('./integrity');
const validData=d=>!!(d&&typeof d==='object'&&!Array.isArray(d)&&Array.isArray(d.coa)&&Array.isArray(d.journal));
function atomicWrite(file,content){
 const tmp=file+'.'+process.pid+'.'+crypto.randomBytes(6).toString('hex')+'.tmp';
 let fd;try{fd=fs.openSync(tmp,'wx',0o600);fs.writeFileSync(fd,content);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(tmp,file);if(process.platform!=='win32'){let dirFd;try{dirFd=fs.openSync(path.dirname(file),'r');fs.fsyncSync(dirFd)}catch(e){console.error('Directory sync warning:',e.message)}finally{if(dirFd!==undefined)fs.closeSync(dirFd)}}}
 catch(e){if(fd!==undefined)try{fs.closeSync(fd)}catch{}try{fs.unlinkSync(tmp)}catch{}throw e}
}
function paths(dir){return {state:path.join(dir,'erp-state.json'),db:path.join(dir,'erp-data.json'),meta:path.join(dir,'erp-meta.json'),hist:path.join(dir,'history'),daily:path.join(dir,'daily'),log:path.join(dir,'save-log.jsonl')}}
const emptyMeta={rev:0,savedBy:'',savedAt:''};
function loadState(dir){
 const f=paths(dir),committed=readJSON(f.state,null);
 if(committed!==null){if(!committed.meta||!Number.isSafeInteger(committed.meta.rev)||committed.meta.rev<1||!validData(committed.data))throw Error('Invalid committed ERP state; restore a verified backup.');return committed}
 const data=readJSON(f.db,null),meta=readJSON(f.meta,emptyMeta);
 if(!data){if(meta.rev)throw Error('ERP metadata exists but the company data is missing. Restore a verified backup.');return {meta:emptyMeta,data:null}}
 if(!validData(data))throw Error('Legacy ERP data is invalid; restore a verified backup.');
 if(!Number.isSafeInteger(meta.rev)||meta.rev<1)throw Error('Legacy ERP revision metadata is missing or invalid. Restore a verified backup.');
 // One-time migration, preserving the exact revision and records.
 const state={meta,data};atomicWrite(f.state,JSON.stringify(state));return state;
}
function commit(dir,data,previous,user,note,options={}){
 if(!validData(data))throw Error('Invalid company data');
 let salesApprovals=[];
 Integrity.guard(data,options.before??loadState(dir).data,{strict:!!options.strict,accountingReset:!!options.accountingReset,locks:options.locks!==false,
  user:options.guardUser===undefined?user:options.guardUser,archived:options.archived||null,storedProblem:options.storedProblem||null,fiscalReceiptPermit:options.fiscalReceiptPermit||null,advanceRecognitionPermit:options.advanceRecognitionPermit||null,advanceSettlementPermit:options.advanceSettlementPermit||null,
  onSalesApprovals:records=>{salesApprovals=records;}});
 const f=paths(dir),text=JSON.stringify(data),savedAt=new Date().toISOString(),rev=previous.rev+1;
 const meta={rev,savedBy:user.name||user.username,savedByUser:user.username,savedAt,bytes:Buffer.byteLength(text)};
 const state={meta,data};
 // One atomic commit point: the revision and company records can never diverge.
 atomicWrite(f.state,JSON.stringify(state));
 // Backups and legacy snapshots are secondary; a failed secondary write cannot undo a committed revision.
 const warnings=[];
 const secondary=(label,fn)=>{try{fn()}catch(e){warnings.push(label);console.error('ERP backup/snapshot warning: '+label,e.message)}};
 secondary('legacy data',()=>atomicWrite(f.db,text));secondary('legacy revision',()=>atomicWrite(f.meta,JSON.stringify(meta)));
 secondary('revision backup',()=>{fs.mkdirSync(f.hist,{recursive:true});atomicWrite(path.join(f.hist,'rev-'+String(rev).padStart(8,'0')+'.json.gz'),zlib.gzipSync(text))});
 secondary('daily backup',()=>{fs.mkdirSync(f.daily,{recursive:true});atomicWrite(path.join(f.daily,savedAt.slice(0,10)+'.json.gz'),zlib.gzipSync(text))});
 secondary('save log',()=>fs.appendFileSync(f.log,JSON.stringify({rev,at:savedAt,user:user.username,bytes:meta.bytes,note:note||''})+'\n',{mode:0o600}));
 return {state,warnings,salesApprovals};
}
module.exports={readJSON,atomicWrite,validData,loadState,commit};

