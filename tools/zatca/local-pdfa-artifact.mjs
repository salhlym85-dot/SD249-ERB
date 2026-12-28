// Isolated actual PDF/A-3 archive operation. The accepted PDF bytes are
// stored in small immutable SQLite chunks, separate from official artifacts.
// This never marks fiscal artifact READY, exposes a download, or resubmits.
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,statSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import storeModule from '../../server/zatca-store.js';
import returned from '../../server/zatca-returned-artifact.js';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';
const {COMPANY}=storeModule,sha=b=>createHash('sha256').update(b).digest('hex'),asBytes=x=>Buffer.from(x instanceof ArrayBuffer?new Uint8Array(x):x);
const blob=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
const fail=m=>{throw Error(m);};const PART=65536;
const artifactTool=resolve(import.meta.dirname,'pdfa_archive_candidate.py');
function current(store,environment,id){
 if(!['sandbox','simulation'].includes(environment))fail('Local PDF scope only');
 const d=store.db.one("SELECT d.*,s.status,s.artifact_state,s.accounting_state FROM zatca_documents d JOIN zatca_document_state s ON s.document_id=d.id WHERE d.company_id=? AND d.environment=? AND d.id=?",COMPANY,environment,id);
 if(!d||d.status!=='CLEARED'||d.artifact_state==='READY')fail('Synthetic cleared local document required; official final state disabled');
 const validation=store.db.one("SELECT result_json FROM zatca_validation_results WHERE document_id=? AND validator='SYNTHETIC_CONTRACT_TEST_ONLY'",id);
 if(!validation||JSON.parse(validation.result_json).officialClearanceVerified!==false)fail('Explicit synthetic fiscal evidence required');
 const row=store.db.one("SELECT bytes,integrity_hash FROM zatca_document_artifacts WHERE document_id=? AND kind='CLEARED_XML'",id);
 if(!row)fail('Cleared XML missing');
 const xml=asBytes(row.bytes);if(sha(xml)!==row.integrity_hash)fail('Cleared XML digest differs');
 const assoc=returned.inspect(xml,d,invoiceHash),qr=store.db.one("SELECT bytes,integrity_hash FROM zatca_document_artifacts WHERE document_id=? AND kind='RETURNED_QR'",id);
 if(!qr||sha(asBytes(qr.bytes))!==qr.integrity_hash||asBytes(qr.bytes).toString('utf8')!==assoc.qrPayload)fail('Cleared QR bytes differ');
 return {d,xml,xmlHash:row.integrity_hash};
}
function existing(store,id,xmlHash){
 const v=store.db.one("SELECT * FROM zatca_local_pdf_attempts WHERE document_id=? AND outcome='VERIFIED_LOCAL'",id);
 if(!v)return null;
 const evidence=JSON.parse(v.validation_json),parts=store.db.rows('SELECT * FROM zatca_local_pdf_parts WHERE document_id=? ORDER BY part_number',id),digest=createHash('sha256');let size=0;
 for(const [i,r] of parts.entries()){const b=asBytes(r.bytes);if(r.part_number!==i+1||!b.length||b.length>PART||sha(b)!==r.integrity_hash)fail('Local PDF part integrity differs');digest.update(b);size+=b.length;}
 if(!parts.length||v.xml_hash!==xmlHash||evidence.xmlSha256!==xmlHash||evidence.pdfSha256!==v.pdf_hash||evidence.byteCount!==size||evidence.partCount!==parts.length||evidence.failedChecks!==0||evidence.officialClearanceVerified!==false||digest.digest('hex')!==v.pdf_hash)fail('Local PDF receipt integrity differs');
 return {...evidence,idempotent:true};
}
function attempt(store,id,who,xmlHash,pdfHash,result){
 const seq=store.db.one('SELECT COALESCE(MAX(attempt_number),0) AS n FROM zatca_local_pdf_attempts WHERE document_id=?',id).n+1;
 store.db.exec('INSERT INTO zatca_local_pdf_attempts VALUES(?,?,?,?,?,?,?,?,?)',id,seq,'LOCAL_TEST_ONLY',pdfHash?'VERIFIED_LOCAL':'FAILED',xmlHash,pdfHash,JSON.stringify(result),new Date().toISOString(),who);
 return seq;
}
export function archiveLocal(store,environment,id,{isolatedTest=false,who,sourcePdf,pages,python,pythonPath,verapdf,failInsideCommit=false}={}){
 if(process.env.NODE_ENV!=='test'||isolatedTest!==true||typeof who!=='string'||!who.trim()||who.length>100)fail('Isolated PDF archive exercise only');
 if(typeof python!=='string'||!python.startsWith('/')||typeof verapdf!=='string'||!verapdf.startsWith('/')||typeof sourcePdf!=='string'||!Number.isSafeInteger(pages)||pages<1||pages>500)fail('Verified isolated renderer and tool paths required');
 const start=current(store,environment,id),old=existing(store,id,start.xmlHash);if(old)return old;
 const dir=mkdtempSync(join(tmpdir(),'sumou-local-pdfa-archive-')),xmlPath=join(dir,'cleared.xml'),out=join(dir,'archive.pdf');
 try{
  let evidence,pdf;
  try{
   writeFileSync(xmlPath,start.xml,{mode:0o600});
   const r=spawnSync(python,[artifactTool,'--synthetic-only','--pdf',resolve(sourcePdf),'--xml',xmlPath,'--sha256',start.xmlHash,'--pages',String(pages),'--verapdf',verapdf,'--output',out],{encoding:'utf8',timeout:150000,maxBuffer:16*1024*1024,env:{PATH:'/usr/bin:/bin:/usr/local/bin',HOME:dir,LANG:'C.UTF-8',LC_ALL:'C.UTF-8',...(pythonPath?{PYTHONPATH:pythonPath}:{})}});
   if(r.error||r.status!==0)fail('Independent local PDF archive/validation failed');
   const v=JSON.parse(r.stdout),report=v.report;
   if(v.status!=='SYNTHETIC_RESEARCH_PDFA3B_VALIDATED_NOT_ZATCA_CLEARED'||v.xmlSha256!==start.xmlHash||v.pages!==pages||v.failedChecks!==0||v.profile!=='PDF/A-3b validation profile'||!Number.isSafeInteger(v.passedChecks)||v.passedChecks<1||report?.jobs?.[0]?.validationResult?.[0]?.compliant!==true)fail('Independent PDF/A evidence differs');
   const n=statSync(out).size;if(n<=0||n>64*1024*1024)fail('Local PDF archive size outside limits');
   pdf=readFileSync(out);if(sha(pdf)!==v.pdfSha256)fail('Archived PDF digest differs');
   evidence={status:'LOCAL_PDFA3_VERIFIED_NOT_DELIVERABLE',officialClearanceVerified:false,productionEnabled:false,xmlSha256:v.xmlSha256,pdfSha256:v.pdfSha256,pages,byteCount:pdf.length,partCount:Math.ceil(pdf.length/PART),profile:v.profile,veraPDFVersion:v.veraPDFVersion,pikepdfVersion:v.pikepdfVersion,passedChecks:v.passedChecks,failedChecks:0};
  }catch(e){
   store.db.tx(()=>{const now=current(store,environment,id);if(now.xmlHash!==start.xmlHash)fail('Fiscal XML changed');if(existing(store,id,now.xmlHash))return;attempt(store,id,who,start.xmlHash,null,{status:'LOCAL_PDFA3_FAILED',officialClearanceVerified:false,reason:'PDF_ARCHIVE_OR_VALIDATOR_REJECTED'});store.audit(environment,now.d.egs_id,id,'local_pdf_failed',who,{reason:'PDF_ARCHIVE_OR_VALIDATOR_REJECTED'});});
   fail('Local PDF validation failed; fiscal clearance and submission unchanged');
  }
  return store.db.tx(()=>{
   const now=current(store,environment,id);if(now.xmlHash!==start.xmlHash)fail('Fiscal XML changed');
   const already=existing(store,id,now.xmlHash);if(already)return already;
   attempt(store,id,who,start.xmlHash,evidence.pdfSha256,evidence);
   for(let offset=0,i=1;offset<pdf.length;offset+=PART,i++){
    const bytes=pdf.subarray(offset,offset+PART);store.db.exec('INSERT INTO zatca_local_pdf_parts VALUES(?,?,?,?)',id,i,blob(bytes),sha(bytes));
    if(failInsideCommit&&i===1)fail('Injected isolated PDF transaction failure');
   }
   store.audit(environment,now.d.egs_id,id,'local_pdf_verified_not_deliverable',who,{pdfSha256:evidence.pdfSha256,partCount:evidence.partCount});
   return {...evidence,idempotent:false};
  });
 }finally{rmSync(dir,{recursive:true,force:true});}
}
