/* A JSON/history revision is not a complete backup: external records must already
   be present and match. Never commit a snapshot which would orphan evidence. */
'use strict';
const {createHash}=require('node:crypto');
const {Buffer}=require('node:buffer');
const Y=require('./year-archive');
const R=require('../public/js/file-rules');
const array=v=>Array.isArray(v)?v:[];
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function fail(reason){
 throw Object.assign(Error('Restore refused: '+reason+'. Current company data is unchanged. Use verified recovery evidence before retrying.'),{code:422});
}
function sameCounts(a,b){
 if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
 const entries=Object.entries(a);
 return entries.length===Object.keys(b).length&&entries.every(([k,n])=>Number.isSafeInteger(n)&&n>=0&&b[k]===n);
}
function verifyYear(data,entry,readYear){
 const year=entry?.year;
 if(!Y.validYear(year)||!entry.archivedAt||entry.through!==year+'-12-31')fail('invalid archive reference');
 let archive;
 try{archive=readYear(year);}catch{fail('archive '+year+' cannot be read or verified');}
 if(!archive)fail('archive '+year+' is missing');
 if(archive.format!==Y.FORMAT||archive.version!==1||archive.year!==year||
    ['through','archivedAt','archivedBy','summaryJeId'].some(k=>archive[k]!==entry[k])||
    !sameCounts(archive.counts,entry.counts))fail('archive '+year+' does not match the snapshot');
 const collections=archive.collections;
 if(!collections||typeof collections!=='object'||Array.isArray(collections))fail('archive '+year+' has invalid collections');
 const counts={};
 for(const [key,rows] of Object.entries(collections)){
  if(!Y.MOVABLE.includes(key)||!Array.isArray(rows))fail('archive '+year+' has invalid collections');
  counts[key]=rows.length;
  const ids=new Set(array(data?.[key]).map(r=>r?.id).filter(Boolean));
  if(rows.some(r=>r?.id&&ids.has(r.id)))fail('archive '+year+' duplicates live records');
 }
 if(!Array.isArray(archive.audit))fail('archive '+year+' has invalid audit records');
 if(archive.audit.length)counts.audit=archive.audit.length;
 if(!sameCounts(counts,entry.counts))fail('archive '+year+' record counts differ');
 const bytes=Buffer.from(JSON.stringify(archive),'utf8');
 if(entry.archiveBytes!==bytes.length)fail('archive '+year+' byte count differs');
 if(entry.archiveDigest!==undefined&&entry.archiveDigest!==hash(bytes))fail('archive '+year+' digest differs');
 if(entry.summaryJeId&&array(data.journal).filter(x=>x?.id===entry.summaryJeId).length!==1)fail('archive '+year+' summary is missing or duplicated');
 return archive;
}
function verifyFiles(data,files,verified=new Map()){
 for(const key of Object.keys(R.documents))for(const file of array(data?.[key])){
  if(!file||!Object.hasOwn(file,'digest'))continue; // legacy inline content is validated by the normal integrity guard
  const signature=JSON.stringify([file.digest,file.size,file.mime,file.name&&R.extension(file.name)]);
  if(!verified.has(signature)){const issue=files.evidenceProblem(file);if(issue)fail(issue);verified.set(signature,true);}
 }
}
function verify(data,current,{readYear,files}){
 if(!data||!Array.isArray(data.coa)||!Array.isArray(data.journal))fail('invalid ERP data');
 for(const d of [data,current])if(d?.archivedYears!==undefined&&!Array.isArray(d.archivedYears))fail('invalid archive index');
 const old=array(current?.archivedYears),next=array(data.archivedYears);
 const seen=new Set();
 for(const e of next){if(seen.has(e?.year))fail('duplicate archive reference');seen.add(e?.year);}
 // A revision/JSON alone cannot roll archive creation/removal backwards; use the
 // dedicated chronological year restoration or a complete recovery procedure.
 if(old.length!==next.length||old.some(e=>!next.some(n=>n?.year===e?.year)))fail('archived year set differs from the active company');
 const verified=new Map();
 verifyFiles(data,files,verified);
 for(const entry of next){
  const previous=old.find(e=>e.year===entry.year);
  if(!previous||['through','archivedAt','archivedBy','summaryJeId','archiveBytes'].some(k=>entry[k]!==previous[k])||!sameCounts(entry.counts,previous.counts))fail('archive identity differs from the active company');
  if(previous?.archiveDigest&&entry.archiveDigest!==previous.archiveDigest)fail('archive digest differs from the active company');
  const a=verifyYear(data,entry,readYear);
  verifyFiles(a.collections,files,verified);
 }
}
module.exports={verify,verifyYear,verifyFiles};
