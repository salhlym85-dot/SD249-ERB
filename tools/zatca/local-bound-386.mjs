// Canonical advance issue rehearsal on the isolated v12 copy only. A
// real v11 ERP, direct DB handle, or fabricated stage cannot invoke it.
// No production route, official authority result or customer delivery.
import {randomUUID,createHash} from 'node:crypto';
import {hasBoundStageERP,verifyBoundStageERP,exportBoundStageBackup,restoredBoundStageDirectory} from './local-386-migration-rehearsal.mjs';
import {sqliteAdapter} from '../../server/zatca-local-recovery-backup.mjs';
import Store from '../../server/zatca-store.js';
import Source from '../../server/zatca-advance-source.js';
import Advance from '../../server/zatca-advance-reservation.js';
import Recognition from '../../server/zatca-local-advance-recognition.js';
import Receipt from '../../server/zatca-posting-receipt.js';
import Life from '../../server/zatca-local-lifecycle.js';
import Returned from '../../server/zatca-returned-artifact.js';
import Money from '../../server/zatca-money.js';
import State from '../../server/state.js';
import Accounting from '../../server/zatca-accounting-plan.js';
import Settlement from '../../server/zatca-advance-settlement-record.js';
import BindingSchema from '../../server/zatca-isolated-binding-schema.js';
import BoundIssue from '../../server/zatca-bound-advance-issue.js';
import BoundFinal from '../../server/zatca-bound-final-issue.js';
import BoundSettlement from '../../server/zatca-bound-final-settlement.js';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';
import {makeValidator} from '../../server/zatca-xsd-node.mjs';
import {createPrepaymentCandidate} from './local-prepayment-xml.mjs';
const fail=m=>{throw Error(m);},sha=b=>createHash('sha256').update(b).digest('hex');
const opened=new WeakSet(),clones=new WeakMap(),envOK=e=>['sandbox','simulation'].includes(e);
const flags={officialClearanceVerified:false,transmissionEnabled:false,customerDeliveryEnabled:false,accountingReposted:false};
export function openBound386Stage(stage,{schemaDir,isolatedTest}={}){
 if(!hasBoundStageERP(stage)||isolatedTest!==true||opened.has(stage))fail('Verified isolated v12 fiscal stage required');
 const db=sqliteAdapter(stage.db),restoredDirectory=restoredBoundStageDirectory(stage);
 if(!restoredDirectory)db.tx(()=>{BindingSchema.installAdvanceBindingSchema(db);BindingSchema.installFinalAdvanceBindingSchema(db);BindingSchema.installFinalSettlementSchema(db);});opened.add(stage);
 const store={db,audit(environment,egs,doc,action,actor,detail){db.exec('INSERT INTO zatca_audit_logs VALUES(?,?,?,?,?,?,?,?,?)',randomUUID(),Store.COMPANY,environment,egs,doc,action,actor,new Date().toISOString(),JSON.stringify(detail));}};
 const validate=makeValidator(schemaDir);
 function issue(input,erp,actor){
  const erpAnchor=verifyBoundStageERP(stage,erp);
  return BoundIssue.issueBoundAdvance(store,input,erp,actor,{isolatedTest:true,erpAnchor,validate,invoiceHash});
 }
 // No transport exists. A synthetic returned document must pass the same
 // structural checks, while the authoritative trust flag remains false.
 const final=BoundFinal.createBoundFinal(store,{isolatedTest:true,validate,invoiceHash});
 const {checkedAdvance,checkedCleared,checkedFinal,recordSynthetic,recordFinalSynthetic}=final;
 function issueFinal(input,erp,actor){return final.issueFinal(input,erp,actor,{isolatedTest:true,erpAnchor:verifyBoundStageERP(stage,erp)});}
 let accountingCloneCreated=!!restoredDirectory;
 const recoveredClone=restoredDirectory?Object.freeze({directory:restoredDirectory}):null;
 if(recoveredClone)clones.set(recoveredClone,{stage,dir:restoredDirectory,owned:false});
 function createAccountingClone(erp){
  if(accountingCloneCreated)fail('Only one isolated accounting clone per stage');
  verifyBoundStageERP(stage,erp);const dir=mkdtempSync(join(tmpdir(),'sumou-bound-final-accounting-'));
  try{State.atomicWrite(join(dir,'erp-state.json'),JSON.stringify(erp));const clone=Object.freeze({directory:dir});clones.set(clone,{stage,dir,owned:true});accountingCloneCreated=true;return clone;}catch(e){rmSync(dir,{recursive:true,force:true});throw e;}
 }
 const cloneDir=clone=>{const c=clones.get(clone);if(process.env.NODE_ENV!=='test'||c?.stage!==stage)fail('Verified isolated accounting clone required');return c.dir;};
 function closeAccountingClone(clone){const dir=cloneDir(clone);if(clones.get(clone).owned)rmSync(dir,{recursive:true,force:true});clones.delete(clone);}
 const settlement=BoundSettlement.createBoundSettlement(store,{isolatedTest:true,checkedFinal,invoiceHash,verifyERPBase:erp=>verifyBoundStageERP(stage,erp)});
 const {postingFor}=settlement;
 function prepareSettlement(environment,id,clone,actor){return settlement.prepareSettlement(environment,id,State.loadState(cloneDir(clone)),actor);}
 function applySettlement(environment,id,clone,actor,options={}){
  const dir=cloneDir(clone);
  return settlement.applySettlement(environment,id,actor,{atomic:false,read:()=>State.loadState(dir),commit:(next,current,permits)=>State.commit(dir,next,current.meta,{role:'admin',username:actor,name:actor},'Isolated bound final settlement',permits)},options);
 }
 function verifyAccountingCheckpoint(clone){
  const erp=State.loadState(cloneDir(clone));Recognition.verify(store,erp);
  const settlements=Settlement.validate(erp.data),postings=Receipt.rows(erp.data);
  for(const p of postings)Receipt.confirmLinked(erp.data,p);
  for(const a of db.rows('SELECT b.document_id,d.environment,s.status FROM zatca_advance_document_bindings b JOIN zatca_documents d ON d.id=b.document_id JOIN zatca_document_state s ON s.document_id=d.id')){
   if(a.status==='CLEARED')checkedCleared(a.environment,a.document_id);else checkedAdvance(a.environment,a.document_id);
  }
  for(const f of db.rows('SELECT b.document_id,d.environment,s.status,s.accounting_state FROM zatca_final_advance_bindings b JOIN zatca_documents d ON d.id=b.document_id JOIN zatca_document_state s ON s.document_id=d.id')){
   const {d}=checkedFinal(f.environment,f.document_id);
   if(f.status==='CLEARED'){
    const a=db.one("SELECT bytes,integrity_hash FROM zatca_document_artifacts WHERE document_id=? AND kind='CLEARED_XML'",d.id);
    if(!a||sha(Buffer.from(a.bytes))!==a.integrity_hash)fail('Final cleared artifact missing in recovery checkpoint');Returned.inspect(Buffer.from(a.bytes),d,invoiceHash);
   }
   const i=db.one('SELECT * FROM zatca_final_advance_settlement_intents WHERE document_id=?',d.id),r=db.one('SELECT * FROM zatca_final_advance_settlement_receipts WHERE document_id=?',d.id),marker=settlements.find(x=>x.documentId===d.id),posting=postings.find(x=>x.documentId===d.id);
   if(!i){if(r||marker||posting||f.accounting_state==='POSTED')fail('Orphan final settlement recovery marker');continue;}
   const payload=JSON.parse(i.payload_json),expected=postingFor(payload,i.plan_hash);
   if(Receipt.hash(payload)!==i.plan_hash||Receipt.hash(payload.settlement.record)!==i.marker_hash||Receipt.hash(expected)!==i.posting_hash)fail('Final settlement recovery intent integrity differs');
   if(marker||posting){if(!marker||!posting||Receipt.hash(marker)!==i.marker_hash||Receipt.hash(posting)!==i.posting_hash||erp.meta.rev<expected.erpRevision)fail('Final settlement checkpoint ERP marker differs');}
   else if(erp.meta.rev!==i.expected_revision||f.accounting_state==='POSTED')fail('Final settlement checkpoint lacks committed ERP marker');
   if(r){if(!marker||f.accounting_state!=='POSTED'||r.plan_hash!==i.plan_hash||r.marker_hash!==i.marker_hash||r.posting_hash!==i.posting_hash||r.erp_revision!==expected.erpRevision)fail('Final settlement checkpoint receipt differs');}
   else if(f.accounting_state==='POSTED')fail('Final settlement state lacks durable receipt');
  }
  return erp;
 }
 async function exportAccountingBackup(clone,{key,output}){return exportBoundStageBackup(stage,{key,output,readERP:()=>verifyAccountingCheckpoint(clone)});}
 function recoveredAccountingClone(){if(!recoveredClone)fail('No restored accounting clone');verifyAccountingCheckpoint(recoveredClone);return recoveredClone;}
 return Object.freeze({issue,recordSynthetic,issueFinal,recordFinalSynthetic,createAccountingClone,closeAccountingClone,prepareSettlement,applySettlement,exportAccountingBackup,recoveredAccountingClone});
}
