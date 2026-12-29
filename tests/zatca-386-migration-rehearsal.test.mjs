import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID,createHash} from 'node:crypto';
import {resolve} from 'node:path';
import Store from '../server/zatca-store.js';
import Money from '../server/zatca-money.js';
import Life from '../server/zatca-local-lifecycle.js';
import {sqliteAdapter} from '../server/zatca-local-recovery-backup.mjs';
import {localIssuer} from '../server/zatca-local-issue.mjs';
import {invoiceHash} from '../server/zatca-hash-node.mjs';
import {createPrepaymentCandidate} from '../tools/zatca/local-prepayment-xml.mjs';
import {rehearse386Copy} from '../tools/zatca/local-386-migration-rehearsal.mjs';
const source=new DatabaseSync(':memory:'),worker=sqliteAdapter(source),store=new Store.FiscalStore(worker),schemas=process.env.ZATCA_UBL_XSD_DIR||resolve('generated/zatca-runtime/schemas'),environment='sandbox',egsId='REHEARSAL',actor='synthetic';
const p={name:'شركة اختبار',vatNo:'300000000000003',idScheme:'CRN',idNumber:'1234567890',street:'Synthetic street',building:'1234',district:'Test district',postal:'34425',city:'الخبر',country:'SA'},flags={thirdParty:false,nominal:false,exported:false,summary:false,selfBilled:false};
const document=(number,type='388')=>({businessNumber:number,documentType:type,flags,seller:p,buyer:{...p,name:'Synthetic buyer',vatNo:'300000000000013',idNumber:'9876543210'},supplyDate:'2026-12-28',paymentMeans:'30',financial:{lines:[{description:'Synthetic service',unitCode:'HUR',quantity:'1',unitPrice:'100.00',category:'S',rate:'15'}]},storedTotals:{net:'100.00',vat:'15.00',total:'115.00'}});
const issue=localIssuer(store,schemas),make=(number,more={})=>issue({environment,egsId,businessId:number,snapshot:document(number),...more},actor);
const value=()=>source.prepare('SELECT id,uuid,icv,pih,invoice_hash,submitted_xml,xml_integrity_hash FROM zatca_documents ORDER BY icv').all();
process.env.NODE_ENV='test';
store.registerUnit({environment,egsId,serial:'SYNTHETIC'},actor);store.registerUnit({environment:'simulation',egsId,serial:'SYNTHETIC'},actor);
const restricted=new DatabaseSync(':memory:');try{
 const s=new Store.FiscalStore(sqliteAdapter(restricted));s.registerUnit({environment,egsId,serial:'SYNTHETIC'},actor);
 const now=new Date().toISOString();restricted.prepare('INSERT INTO zatca_certificates VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(randomUUID(),Store.COMPANY,environment,egsId,'COMPLIANCE','synthetic-fingerprint','synthetic-key-ref','synthetic-credential-ref',now,now,'LOCAL_TEST_ONLY',now);
 assert.throws(()=>rehearse386Copy(restricted,{isolatedTest:true}),/Certificate-backed/);
}finally{restricted.close();}
try{
 const initial=await make('STORED-1'),flow=new Life.LocalFiscalLifecycle(store,{canonicalHash:invoiceHash,isolatedTest:true});
 flow.queue(environment,initial.id,actor);const attempt=flow.claim(environment,initial.id,actor);flow.finish(environment,initial.id,attempt.attemptId,{testOnly:true,outcome:'REJECTED',explicitRejection:true,httpStatus:400,code:'SYNTHETIC_REJECTION'},actor);
 const intervening=await make('INTERVENING'),revised=await make('STORED-1',{replacesId:initial.id});
 const d=source.prepare('SELECT * FROM zatca_documents WHERE id=?').get(intervening.id),submitted=Buffer.from(d.submitted_xml).toString('utf8');
 const time=new Date(d.issue_date+'T'+d.issue_time+'+03:00').toISOString().replace('.000Z','Z'),values=[p.name,p.vatNo,time,'115.00','15.00',Buffer.from(d.invoice_hash,'base64'),Buffer.from('synthetic signature'),Buffer.from('synthetic public key')];
 const qr=Buffer.concat(values.map((x,i)=>{const b=Buffer.isBuffer(x)?x:Buffer.from(x);return Buffer.concat([Buffer.from([i+1,b.length]),b]);})).toString('base64');
 const stamp='<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignatureValue>c3ludGhldGlj</ds:SignatureValue></ds:Signature></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>';
 const ref='<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">'+qr+'</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>';
 flow.queue(environment,intervening.id,actor);const claim=flow.claim(environment,intervening.id,actor),mock=flow.finish(environment,intervening.id,claim.attemptId,{testOnly:true,outcome:'CLEARED',code:'SYNTHETIC_CONFIRMED',mockAuthorityConfirmed:true,httpStatus:200,clearedXml:Buffer.from(submitted.replace('<cbc:ProfileID>',stamp+ref+'<cbc:ProfileID>'))},actor);
 assert.equal(mock.officialClearanceVerified,false);
 for(const type of ['381','383'])await make('NOTE-'+type,{originalId:intervening.id,snapshot:{...document('NOTE-'+type,type),originalNumber:'INTERVENING',correctionReason:'Synthetic correction'}});
 const previous=value(),tip=store.sequence(environment,egsId);
 const before=source.prepare("SELECT name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
 assert.throws(()=>rehearse386Copy(source),/isolated/i);
 const stage=rehearse386Copy(source,{isolatedTest:true}),db=stage.db;
 try{
  assert.equal(stage.sourceVersion,11);assert.equal(stage.candidateVersion,12);assert.equal(stage.officialClearanceVerified,false);assert.equal(stage.productionEnabled,false);
  assert.throws(()=>new Store.FiscalStore(sqliteAdapter(db)),/newer than the application/);
  assert.deepEqual(db.prepare('SELECT id,uuid,icv,pih,invoice_hash,submitted_xml,xml_integrity_hash FROM zatca_documents ORDER BY icv').all(),previous);
  assert.deepEqual(db.prepare('SELECT * FROM zatca_submission_attempts ORDER BY id').all(),source.prepare('SELECT * FROM zatca_submission_attempts ORDER BY id').all());
  assert.deepEqual(db.prepare('SELECT * FROM zatca_document_state ORDER BY document_id').all(),source.prepare('SELECT * FROM zatca_document_state ORDER BY document_id').all());
  assert.deepEqual(db.prepare('SELECT * FROM zatca_document_artifacts ORDER BY id').all(),source.prepare('SELECT * FROM zatca_document_artifacts ORDER BY id').all());
  // Prove the target check admits a real locally validated 386 XML on the
  // original canonical EGS chain. This low-level insertion is deliberately
  // confined to the unopenable v12 test clone, not the issuance service.
  const now=new Date().toISOString(),sa=new Date(Date.parse(now)+10800000).toISOString(),identity={uuid:randomUUID(),icv:tip.icv+1,pih:tip.pih,issueDate:sa.slice(0,10),issueTime:sa.slice(11,19)},input=document('ADV-386','386');
  const session=createPrepaymentCandidate({isolatedTest:true,environment,schemaDir:schemas}),a=session.advance(input,identity);
  assert.equal(a.validation.status,'PASS');assert.equal(a.invoiceHash,invoiceHash(a.xml));
  const id=randomUUID(),xml=Buffer.from(a.xml),hash=createHash('sha256').update(xml).digest('hex'),snapshot=JSON.stringify({...input,calculation:a.calculation,testOnly:true}),args=[id,Store.COMPANY,environment,egsId,'ADV-386','ADV-386','386',identity.uuid,identity.icv,identity.pih,a.invoiceHash,now,identity.issueDate,identity.issueTime,snapshot,xml,hash,null,null,null,actor];
  const insert='INSERT INTO zatca_documents VALUES('+args.map(()=>'?').join(',')+')';
  assert.throws(()=>source.prepare(insert).run(...args),/CHECK constraint failed/);
  db.exec('BEGIN IMMEDIATE');db.prepare(insert).run(...args);
  db.prepare('UPDATE zatca_document_sequences SET icv=?,last_hash=?,updated_at=? WHERE company_id=? AND environment=? AND egs_id=?').run(identity.icv,a.invoiceHash,now,Store.COMPANY,environment,egsId);
  db.prepare("INSERT INTO zatca_document_state VALUES(?,'READY_FOR_CLEARANCE','UNPOSTED','PENDING',?)").run(id,now);
  db.prepare("INSERT INTO zatca_outbox VALUES(?,'DISABLED',0,NULL,?)").run(id,now);
  db.prepare('INSERT INTO zatca_validation_results VALUES(?,?,?,?,?)').run(randomUUID(),id,'ISOLATED_SCHEMA_REHEARSAL_ONLY',JSON.stringify({status:'PASS',officialClearanceVerified:false}),now);
  db.exec('COMMIT');
  const ordered=db.prepare('SELECT document_type,icv,pih,invoice_hash FROM zatca_documents ORDER BY icv').all();
  assert.deepEqual(ordered.map(r=>r.document_type),['388','388','388','381','383','386']);assert.equal(ordered.at(-1).pih,tip.pih);assert.equal(ordered.at(-1).icv,6);
  // Follow the advance with a valid adjusted 388 using the same chain,
  // keeping authoritative source clearance and actual allocation blocked.
  const finalInput=document('FINAL-388'),nextIdentity={...identity,uuid:randomUUID(),icv:identity.icv+1,pih:a.invoiceHash},final=session.final(finalInput,nextIdentity,[{advanceId:a.id,category:'S',rate:'15.00',taxable:'50.00',vat:'7.50'}]);
  assert.equal(final.validation.status,'PASS');assert.equal(final.calculation.payable,'57.50');
  const finalSnapshot={...finalInput,financial:{...finalInput.financial,prepayments:final.prepayments},calculation:final.calculation,privateAllocations:final.privateAllocations,testOnly:true};
  assert.deepEqual(Money.calculate(finalSnapshot.financial),finalSnapshot.calculation,'Stored immutable financial input must reproduce exactly the adjusted calculation');
  const finalId=randomUUID(),finalXML=Buffer.from(final.xml),finalHash=createHash('sha256').update(finalXML).digest('hex'),finalArgs=[finalId,Store.COMPANY,environment,egsId,'FINAL-388','FINAL-388','388',nextIdentity.uuid,nextIdentity.icv,nextIdentity.pih,final.invoiceHash,now,nextIdentity.issueDate,nextIdentity.issueTime,JSON.stringify(finalSnapshot),finalXML,finalHash,null,null,null,actor];
  db.exec('BEGIN IMMEDIATE');db.prepare(insert).run(...finalArgs);
  db.prepare('UPDATE zatca_document_sequences SET icv=?,last_hash=?,updated_at=? WHERE company_id=? AND environment=? AND egs_id=?').run(nextIdentity.icv,final.invoiceHash,now,Store.COMPANY,environment,egsId);
  db.prepare("INSERT INTO zatca_document_state VALUES(?,'READY_FOR_CLEARANCE','UNPOSTED','PENDING',?)").run(finalId,now);
  db.prepare("INSERT INTO zatca_outbox VALUES(?,'DISABLED',0,NULL,?)").run(finalId,now);
  db.prepare('INSERT INTO zatca_validation_results VALUES(?,?,?,?,?)').run(randomUUID(),finalId,'ISOLATED_SCHEMA_REHEARSAL_ONLY',JSON.stringify({status:'PASS',officialClearanceVerified:false}),now);db.exec('COMMIT');
  const persisted=JSON.parse(db.prepare('SELECT snapshot_json FROM zatca_documents WHERE id=?').get(finalId).snapshot_json);
  assert.deepEqual(Money.calculate(persisted.financial),persisted.calculation);
  assert.deepEqual(persisted.privateAllocations,final.privateAllocations);
  assert.equal(db.prepare("SELECT pih FROM zatca_documents WHERE id=?").get(finalId).pih,a.invoiceHash);assert.equal(db.prepare("SELECT icv FROM zatca_document_sequences WHERE environment='sandbox'").get().icv,7);
  assert.throws(()=>db.prepare('DELETE FROM zatca_documents WHERE id=?').run(id),/Immutable/);
  assert.throws(()=>db.prepare('UPDATE zatca_documents SET document_type=? WHERE id=?').run('388',id),/Immutable/);
  assert.throws(()=>db.prepare(insert).run(...args),/Invalid fiscal hash chain|replacement prohibited/);
  assert.equal(db.prepare("SELECT icv FROM zatca_document_sequences WHERE environment='simulation'").get().icv,0);assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.deepEqual(source.prepare("SELECT name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all(),before);
  assert.deepEqual(value(),previous);assert.deepEqual(store.sequence(environment,egsId),tip);
 }finally{db.close();}
 console.log('PASS isolated in-memory v11-to-v12 schema copy: original rows, exact rejected/corrected XML/history, all indexes and triggers, source untouched, candidate 386 original chain, no source ICV consumption, production app rejects candidate version.');
}finally{source.close();}
