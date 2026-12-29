// Isolated test entrypoint only. It is never imported by worker/index.mjs.
// The runner generates an ephemeral loopback-only wrangler configuration,
// fixes the test build's NODE_ENV, and uses a random bearer value.
import {DurableObject} from 'cloudflare:workers';
import {ErpStore} from '../../worker/engine.mjs';
import Advance from '../../server/zatca-advance-reservation.js';
import Recognition from '../../server/zatca-local-advance-recognition.js';
import Record from '../../server/zatca-advance-recognition-record.js';
import Reports from '../../public/js/fiscal-note-report.js';
import Receipt from '../../server/zatca-posting-receipt.js';
import {INITIAL_PIH,COMPANY,FiscalStore} from '../../server/zatca-store.js';
import Recovery from '../../server/zatca-recovery-checkpoint.js';
import UBL from '../../server/zatca-ubl.js';
import BindingSchema from '../../server/zatca-isolated-binding-schema.js';
import BoundIssue from '../../server/zatca-bound-advance-issue.js';
import BoundFinal from '../../server/zatca-bound-final-issue.js';
import BoundSettlement from '../../server/zatca-bound-final-settlement.js';
import Integrity from '../../server/integrity.js';
import Settlement from '../../server/zatca-advance-settlement-record.js';
import Returned from '../../server/zatca-returned-artifact.js';
import Life from '../../server/zatca-local-lifecycle.js';
import {invoiceHash,validate as validateXml} from '../../worker/zatca-runtime-provider.mjs';
import {randomUUID} from 'node:crypto';
import {Buffer} from 'node:buffer';
import empty from '../../seed/empty-company.json';
const actor='synthetic',user={role:'admin',username:actor,name:'Synthetic administrator'},env='sandbox',auth=Object.freeze({isolatedTest:true});
const check=(v,m)=>{if(!v)throw Error(m);};
const throws=(fn,pattern)=>{let message;try{fn();}catch(e){message=e.message;}check(message&&pattern.test(message),'Expected denial: '+pattern+'; actual '+message);};
const classification={kind:'ORDINARY_PRIVATE_DOMESTIC_ONE_OFF_CONSIDERATION',vatBasis:'invoice',refundableDeposit:false,continuousSupply:false,governmentContract:false,previousTaxInvoice:false,supplyPerformedAtReceipt:false,contractReference:'SYNTHETIC-PRIVATE-CONTRACT'};
function fixture(){
 const data=structuredClone(empty),profile={street:'Synthetic street',building:'1234',district:'District',postal:'34425',country:'SA',idScheme:'CRN',idNumber:'1234567890'};
 data.fyStart='2026-01-01';data.settings.vatRate=15;data.company={...data.company,nameAr:'شركة اختبار',vatNo:'300000000000003',city:'الخبر',zatcaProfile:profile};
 data.customers=[{id:'C1',name:'Synthetic buyer',vatNo:'300000000000013',city:'الخبر',active:true,zatcaProfile:{...profile,idNumber:'9876543210',vatRegistered:'yes'}}];
 if(!data.coa.some(a=>a.code==='2290'))data.coa.push({code:'2290',name:'Customer advance',type:'liability'});
 data.directInvoiceDrafts=[{id:'D1',no:'D1',date:'2026-12-28',customerId:'C1',lines:[{desc:'One-off synthetic service',qty:1,price:1000,cat:'S',unit:'PCS',account:'4100'}],retPct:0,status:'draft',zatcaDraft:{transaction:'standard',supplyDate:'2026-12-28'}}];
 data.payments=[];for(const [i,date] of ['2026-11-29','2026-11-30'].entries()){
  const id='RCPT-'+(i+1);data.payments.push({id,no:id,kind:'in',date,partnerId:'C1',amount:115,account:'1100',journal:'BANK',jeId:id,allocations:[],advance:115});data.journal.push({id,date,source:'RCPT',journal:'BANK',memo:'Synthetic unallocated receipt',lines:[{account:'1100',debit:115,credit:0},{account:'2290',partner:'C1',debit:0,credit:115}]});
 }
 return data;
}
const registerInput=(i,rev)=>({draftId:'D1',receiptId:'RCPT-'+i,taxable:'100.00',vat:'15.00',classification,expectedRevision:rev});
const ledger=(data,account)=>data.journal.flatMap(j=>j.lines).filter(l=>l.account===account).reduce((n,l)=>n+Math.round((l.debit-l.credit)*100),0);
function verify(w){
 const cur=w.current(),d=cur.data,rows=Record.validate(d),tax=Reports.advanceTaxRows(d,'2026-11-01','2026-11-30'),diag=w.zatca.diagnostics();
 Advance.verify(w.zatca,cur);Recognition.verify(w.zatca,cur);
 check(rows.length===2&&tax.invalid.length===0&&tax.valid.reduce((n,r)=>n+r.byCat.S.taxable,0)===200&&tax.valid.reduce((n,r)=>n+r.byCat.S.vat,0)===30,'Tax point report differs');
 check(ledger(d,'1100')===23000&&ledger(d,'2290')===-20000&&ledger(d,'2100')===-3000&&ledger(d,'4100')===0,'Ledger differs');
 check(diag.productionEnabled===false&&diag.transmissionEnabled===false&&diag.environments.every(e=>e.documentCount===0&&e.officialCsidVerified===false),'Unexpected fiscal issuance');
 check(w.rows('SELECT * FROM zatca_document_sequences').every(s=>s.icv===0&&s.last_hash===INITIAL_PIH),'Unexpected sequence');
 check(w.one('SELECT COUNT(*) AS n FROM zatca_advance_recognition_receipts').n===2&&w.one('SELECT COUNT(*) AS n FROM zatca_advance_reservations').n===1,'Durable receipt/reservation count differs');
 return {status:'VERIFIED_LOCAL_WORKER_ONLY',revision:cur.meta.rev,ledger:[230,-200,-30,0],basis:200,vat:30,hash:Receipt.hash(d),clearance:false,production:false};
}
const schemaRows=db=>db.rows("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name LIKE 'zatca_%' ORDER BY type,name");
const encode=v=>v instanceof ArrayBuffer||v instanceof Uint8Array?{$blob:Buffer.from(v).toString('base64')}:v;
const decode=v=>v&&typeof v==='object'&&typeof v.$blob==='string'?Uint8Array.from(Buffer.from(v.$blob,'base64')).buffer:v;
const tableRows=(db,n)=>db.rows('SELECT rowid AS _rehearsal_rowid,* FROM '+n+' ORDER BY rowid').map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,encode(v)])));
function sourceSnapshot(w){
 const before=w.current(),cp=Recovery.checkpoint(w.zatca,before,{isolatedTest:true,canonicalHash:invoiceHash}),schema=schemaRows(w),tables=Object.fromEntries(schema.filter(x=>x.type==='table').map(x=>[x.name,tableRows(w,x.name)])),after=w.current();
 check(Receipt.hash(before)===Receipt.hash(after)&&cp.anchor===Recovery.checkpoint(w.zatca,after,{isolatedTest:true,canonicalHash:invoiceHash}).anchor,'Source changed during export');
 const body={schema,tables,erp:before,sourceAnchor:cp.anchor,officialClearanceVerified:false};return {...body,snapshotHash:Receipt.hash(body)};
}
function seedPrior(w){
 if(w.one("SELECT id FROM zatca_documents WHERE business_id='STAGED-PRIOR'"))return;
 const data=w.current().data,p={name:'شركة اختبار',vatNo:'300000000000003',idScheme:'CRN',idNumber:'1234567890',street:'Synthetic street',building:'1234',district:'District',postal:'34425',city:'الخبر',country:'SA'};
 const snapshot={businessNumber:'STAGED-PRIOR',documentType:'388',flags:{thirdParty:false,nominal:false,exported:false,summary:false,selfBilled:false},seller:p,buyer:{...p,name:'Synthetic buyer',vatNo:'300000000000013',idNumber:'9876543210'},supplyDate:'2026-12-28',financial:{lines:[{description:'Earlier synthetic invoice',unitCode:'PCE',quantity:'1',unitPrice:'100.00',category:'S',rate:'15'}]},storedTotals:{net:'100.00',vat:'15.00',total:'115.00'}};
 const issue=(replacesId,input=snapshot,originalId=null,businessId='STAGED-PRIOR')=>{const seq=w.zatca.sequence(env,'ADV-TEST'),issuedAt=new Date().toISOString(),sa=new Date(Date.parse(issuedAt)+10800000).toISOString(),identity={uuid:randomUUID(),icv:seq.icv+1,pih:seq.pih,issueDate:sa.slice(0,10),issueTime:sa.slice(11,19)},result=UBL.generate(input,identity);
 return w.zatca.commitGenerated({environment:env,egsId:'ADV-TEST',businessId,businessNumber:input.businessNumber,documentType:input.documentType,uuid:identity.uuid,expectedCounter:seq.icv,pih:seq.pih,invoiceHash:invoiceHash(result.xml),issuedAt,issueDate:identity.issueDate,issueTime:identity.issueTime,snapshot:{...input,calculation:result.calculation},xml:result.xml,validations:[validateXml(result.xml)],replacesId,originalId},actor);};
 const first=issue(null),flow=new Life.LocalFiscalLifecycle(w.zatca,{canonicalHash:invoiceHash,isolatedTest:true});flow.queue(env,first.id,actor);const a=flow.claim(env,first.id,actor);flow.finish(env,first.id,a.attemptId,{testOnly:true,outcome:'REJECTED',explicitRejection:true,httpStatus:400,code:'TEST_REJECTED'},actor);
 const corrected=issue(first.id),d=w.one('SELECT * FROM zatca_documents WHERE id=?',corrected.id),xml=Buffer.from(d.submitted_xml).toString('utf8'),time=new Date(d.issue_date+'T'+d.issue_time+'+03:00').toISOString().replace('.000Z','Z'),values=[p.name,p.vatNo,time,'115.00','15.00',Buffer.from(d.invoice_hash,'base64'),Buffer.from('synthetic signature'),Buffer.from('synthetic public key')];
 const qr=Buffer.concat(values.map((x,i)=>{const b=Buffer.isBuffer(x)?x:Buffer.from(x);return Buffer.concat([Buffer.from([i+1,b.length]),b]);})).toString('base64');
 const stamp='<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignatureValue>c3ludGhldGlj</ds:SignatureValue></ds:Signature></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>';
 const ref='<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">'+qr+'</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>';
 flow.queue(env,corrected.id,actor);const claim=flow.claim(env,corrected.id,actor);
 flow.finish(env,corrected.id,claim.attemptId,{testOnly:true,outcome:'CLEARED',mockAuthorityConfirmed:true,httpStatus:200,code:'SYNTHETIC_ONLY',clearedXml:Buffer.from(xml.replace('<cbc:ProfileID>',stamp+ref+'<cbc:ProfileID>'))},actor);
 for(const type of ['381','383'])issue(null,{...snapshot,businessNumber:'STAGED-NOTE-'+type,documentType:type,originalNumber:snapshot.businessNumber,correctionReason:'Synthetic correction',paymentMeans:'30'},corrected.id,'STAGED-NOTE-'+type);
 check(data.invoices.length===0,'Source ERP altered by synthetic history');
}
export class RecognitionTestObject extends DurableObject{
 constructor(ctx,bindings){super(ctx,bindings);this.w=new ErpStore(ctx.storage);this.bindings=bindings;}
 async fetch(request){
  if(request.method!=='POST'||!this.bindings.ISOLATED_RUNTIME_TEST||request.headers.get('x-test-token')!==this.bindings.ISOLATED_RUNTIME_TEST)return new Response('Denied',{status:403});
  const w=this.w,path=new URL(request.url).pathname;
  try{
   if(path==='/start'){
    check(w.current().meta.rev===0,'Isolated store must be fresh');w.commit(fixture(),w.current(),user,'Synthetic advance runtime test',{strict:true});w.zatca.registerUnit({environment:env,egsId:'ADV-TEST',serial:'SYNTHETIC'},actor);
    const before=w.current(),a=Advance.registerWorker(w.zatca,env,registerInput(1,before.meta.rev),actor,auth,w,user),b=Advance.registerWorker(w.zatca,env,registerInput(2,before.meta.rev),actor,auth,w,user);
    throws(()=>Recognition.prepareWorker(w.zatca,'production',a.sourceId,actor,auth,w,user),/live posting disabled/);
    const prematurelyLocked=structuredClone(before.data);prematurelyLocked.settings.taxLock='2026-11-30';
    throws(()=>w.commit(prematurelyLocked,before,user,'close before recognition'),/open period/);
    Recognition.prepareWorker(w.zatca,env,a.sourceId,actor,auth,w,user);
    throws(()=>Recognition.applyWorker(w.zatca,env,a.sourceId,actor,{...auth,failInsideWorkerCommit:true},w,user),/Injected crash/);
    check(w.current().meta.rev===1&&Record.rows(w.current().data).length===0&&w.one('SELECT COUNT(*) AS n FROM zatca_advance_recognition_receipts').n===0,'Rollback failed');
    return Response.json({status:'PREPARED',sourceId:a.sourceId,secondSource:b.sourceId});
   }
   if(path==='/retry'){
    const source=w.one("SELECT id FROM zatca_advance_sources WHERE receipt_id='RCPT-1'");check(source,'Missing synthetic source');
    return Response.json(Recognition.applyWorker(w.zatca,env,source.id,actor,auth,w,user));
   }
   if(path==='/finish'){
    check(w.current().meta.rev===2,'Duplicate or absent first posting');
    const b=w.one("SELECT id FROM zatca_advance_sources WHERE receipt_id='RCPT-2'"),a=w.one("SELECT id FROM zatca_advance_sources WHERE receipt_id='RCPT-1'");
    Recognition.prepareWorker(w.zatca,env,b.id,actor,auth,w,user);Recognition.applyWorker(w.zatca,env,b.id,actor,auth,w,user);
    const cur=w.current(),locked=structuredClone(cur.data);locked.settings.taxLock='2026-11-30';w.commit(locked,cur,user,'close November VAT');
    const after=w.current(),bad=structuredClone(after.data);bad.payments[0].memo='tamper';throws(()=>w.commit(bad,after,user,'modify locked recognized receipt'),/recognition|advance|locked/i);
    const res=Advance.reserveWorker(w.zatca,env,{requestId:'RUNTIME-PLAN',draftId:'D1',expectedRevision:after.meta.rev,allocations:[{sourceId:a.id,taxable:'50.00',vat:'7.50'},{sourceId:b.id,taxable:'100.00',vat:'15.00'}]},actor,auth,w,user);
    check(res.plan.advanceApplied==='172.50'&&res.plan.currentSupplyVatNet==='127.50'&&res.plan.tradeReceivable==='977.50','Reservation differs');
    for(const table of ['zatca_advance_recognition_intents','zatca_advance_recognition_receipts']){
     const row=w.one('SELECT * FROM '+table+' LIMIT 1'),cols=Object.keys(row);
     throws(()=>w.exec('INSERT OR REPLACE INTO '+table+' ('+cols.join(',')+') VALUES ('+cols.map(()=>'?').join(',')+')',...Object.values(row)),/replacement prohibited|already has a recognition intent/i);
    }
    return Response.json(verify(w));
   }
   if(path==='/verify')return Response.json(verify(w));
   if(path==='/export-stage'){seedPrior(w);return Response.json(sourceSnapshot(w));}
   return new Response('Not found',{status:404});
  }catch(e){return Response.json({error:e.message},{status:500});}
 }
}
// A distinct isolated SQLite DO, intentionally *not* the application's
// ErpStore constructor: it cannot open v12 via normal startup. No actual
// production routing, source DDL, cross-DO atomicity or cutover is asserted.
const order=['zatca_schema_version','zatca_settings','zatca_egs_units','zatca_certificates','zatca_document_sequences','zatca_documents','zatca_document_state','zatca_submission_attempts','zatca_validation_results','zatca_document_artifacts','zatca_audit_logs','zatca_outbox','zatca_posting_intents','zatca_posting_receipts','zatca_fulfillment_reservations','zatca_note_reservations','zatca_onboarding_profiles','zatca_local_pdf_attempts','zatca_local_pdf_parts','zatca_advance_sources','zatca_advance_reservations','zatca_advance_allocations','zatca_advance_reservation_cancellations','zatca_advance_source_cancellations','zatca_advance_recognition_intents','zatca_advance_recognition_receipts'];
export class StageTestObject extends DurableObject{
 constructor(ctx,bindings){super(ctx,bindings);this.bindings=bindings;const sql=ctx.storage.sql;this.db={exec:(q,...p)=>sql.exec(q,...p),rows:(q,...p)=>sql.exec(q,...p).toArray(),one:(q,...p)=>sql.exec(q,...p).toArray()[0]??null,tx:fn=>ctx.storage.transactionSync(fn)};this.store={db:this.db,audit:(environment,egs,doc,action,who,detail)=>this.db.exec('INSERT INTO zatca_audit_logs VALUES(?,?,?,?,?,?,?,?,?)',randomUUID(),COMPANY,environment,egs,doc,action,who,new Date().toISOString(),JSON.stringify(detail))};}
 async fetch(request){
  if(request.method!=='POST'||!this.bindings.ISOLATED_RUNTIME_TEST||request.headers.get('x-test-token')!==this.bindings.ISOLATED_RUNTIME_TEST)return new Response('Denied',{status:403});
  const db=this.db,path=new URL(request.url).pathname;
  try{
   if(path==='/stage/import'){
    const {snapshot,expectedSchema,trustedSnapshotHash}=await request.json(),{snapshotHash,...body}=snapshot;
    check(snapshotHash===trustedSnapshotHash&&Receipt.hash(body)===snapshotHash&&snapshot.officialClearanceVerified===false&&Receipt.hash(snapshot.schema)===Receipt.hash(expectedSchema),'Trusted isolated source schema/hash differs');
    check(expectedSchema.filter(x=>x.type==='table').length===order.length&&order.every(n=>Object.hasOwn(snapshot.tables,n))&&snapshot.tables.zatca_certificates.length===0&&!snapshot.tables.zatca_documents.some(d=>d.environment==='production'),'Unrecognized fiscal table or live scope');
    db.tx(()=>{
     check(schemaRows(db).length===0,'Target must be a fresh isolated namespace');
     const original="CHECK(document_type IN ('388','381','383'))",candidate="CHECK(document_type IN ('388','381','383','386'))";
     for(const s of expectedSchema.filter(x=>x.type==='table')){
      check(order.includes(s.name),'Unknown fiscal table');let ddl=s.sql;
      if(s.name==='zatca_documents'){check(ddl.split(original).length===2,'Canonical check differs');ddl=ddl.replace(original,candidate);}db.exec(ddl);
     }
     for(const name of order)for(const r of snapshot.tables[name]){
      const cols=Object.keys(r);check(cols.every(c=>/^[_a-z]+$/.test(c)),'Invalid fiscal column');db.exec('INSERT INTO '+name+' ('+cols.map(c=>c==='_rehearsal_rowid'?'rowid':c).join(',')+') VALUES ('+cols.map(()=>'?').join(',')+')',...Object.values(r).map(decode));
     }
     for(const s of expectedSchema.filter(x=>x.type!=='table'))db.exec(s.sql);
     for(const name of order)check(Receipt.hash(tableRows(db,name))===Receipt.hash(snapshot.tables[name]),'Staging changed original rows: '+name);
     db.exec('INSERT INTO zatca_schema_version VALUES(12,?)',new Date().toISOString());
     BindingSchema.installAdvanceBindingSchema(db);BindingSchema.installFinalAdvanceBindingSchema(db);BindingSchema.installFinalSettlementSchema(db);
     db.exec('CREATE TABLE stage_test_metadata(id INTEGER PRIMARY KEY CHECK(id=1),source_hash TEXT NOT NULL,payload_json TEXT NOT NULL)');
     db.exec('INSERT INTO stage_test_metadata VALUES(1,?,?)',snapshotHash,JSON.stringify(snapshot));
     db.exec('CREATE TABLE stage_erp_state(id INTEGER PRIMARY KEY CHECK(id=1),erp_revision INTEGER NOT NULL,state_json TEXT NOT NULL)');
     db.exec('INSERT INTO stage_erp_state VALUES(1,?,?)',snapshot.erp.meta.rev,JSON.stringify(snapshot.erp));
     check(db.rows('PRAGMA foreign_key_check').length===0,'Candidate FK violation');
    });
    throws(()=>new FiscalStore(db),/newer than the application/);
    return Response.json({status:'ISOLATED_STAGE_IMPORTED',sourceHash:snapshotHash,officialClearanceVerified:false});
   }
   const m=db.one('SELECT * FROM stage_test_metadata WHERE id=1');check(m,'Candidate not imported');const snap=JSON.parse(m.payload_json),{snapshotHash,...body}=snap;check(snapshotHash===m.source_hash&&Receipt.hash(body)===snapshotHash,'Staging source evidence changed');
   if(path==='/stage/issue'){
    const input=await request.json(),result=BoundIssue.issueBoundAdvance(this.store,{environment:env,egsId:'ADV-TEST',sourceId:input.sourceId,replacesId:input.replacesId??null},snap.erp,actor,{isolatedTest:true,erpAnchor:snap.sourceAnchor,validate:validateXml,invoiceHash});
    return Response.json(result);
   }
   const final=BoundFinal.createBoundFinal(this.store,{isolatedTest:true,validate:validateXml,invoiceHash});
   function syntheticReturned(d){
    const snap=JSON.parse(d.snapshot_json),xml=Buffer.from(d.submitted_xml).toString('utf8'),time=new Date(d.issue_date+'T'+d.issue_time+'+03:00').toISOString().replace('.000Z','Z');
    const values=[snap.seller.name,snap.seller.vatNo,time,snap.calculation.total,snap.calculation.vat,Buffer.from(d.invoice_hash,'base64'),Buffer.from('synthetic signature'),Buffer.from('synthetic public key')];
    const qr=Buffer.concat(values.map((x,i)=>{const b=Buffer.isBuffer(x)?x:Buffer.from(x);return Buffer.concat([Buffer.from([i+1,b.length]),b]);})).toString('base64');
    const stamp='<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignatureValue>c3ludGhldGlj</ds:SignatureValue></ds:Signature></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>';
    const ref='<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">'+qr+'</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>';
    return Buffer.from(xml.replace('<cbc:ProfileID>',stamp+ref+'<cbc:ProfileID>'));
   }
   if(path==='/stage/outcome'||path==='/stage/final-outcome'){
    const input=await request.json(),d=db.one('SELECT * FROM zatca_documents WHERE id=?',input.documentId);
    check(d&&['REJECTED','UNKNOWN','CLEARED'].includes(input.outcome),'Bound isolated synthetic outcome required');
    const bytes=input.outcome==='CLEARED'?syntheticReturned(input.wrongDocumentId?db.one('SELECT * FROM zatca_documents WHERE id=?',input.wrongDocumentId):d):undefined;
    const operation=path==='/stage/outcome'?final.recordSynthetic:final.recordFinalSynthetic;
    return Response.json(operation(env,input.documentId,actor,input.outcome,bytes,{reconcile:input.reconcile===true}));
   }
   if(path==='/stage/final'){
    const input=await request.json(),r=final.issueFinal({environment:env,egsId:'ADV-TEST',reservationId:input.reservationId,replacesId:input.replacesId??null},snap.erp,actor,{isolatedTest:true,erpAnchor:snap.sourceAnchor});
    return Response.json(r);
   }
   const readERP=()=>{const r=db.one('SELECT * FROM stage_erp_state WHERE id=1'),erp=JSON.parse(r.state_json);check(erp.meta.rev===r.erp_revision,'Isolated stage ERP revision differs');return erp;};
   const settlement=BoundSettlement.createBoundSettlement(this.store,{isolatedTest:true,checkedFinal:final.checkedFinal,invoiceHash,verifyERPBase:erp=>check(Receipt.hash(erp)===Receipt.hash(snap.erp),'Isolated source ERP checkpoint differs')});
   if(path==='/stage/prepare-settlement'){const input=await request.json();return Response.json(settlement.prepareSettlement(env,input.documentId,readERP(),actor));}
   if(path==='/stage/apply-settlement'){
    const input=await request.json();
    const result=settlement.applySettlement(env,input.documentId,actor,{atomic:true,read:readERP,commit:(next,current,permits,finish)=>db.tx(()=>{
     check(Receipt.hash(readERP())===Receipt.hash(current),'Candidate ERP revision changed');
     Integrity.guard(next,current.data,{user,fiscalReceiptPermit:permits.fiscalReceiptPermit,advanceSettlementPermit:permits.advanceSettlementPermit});
     const rev=current.meta.rev+1,raw=JSON.stringify(next),state={meta:{...current.meta,rev,savedBy:actor,savedAt:new Date().toISOString(),bytes:Buffer.byteLength(raw)},data:next};
     db.exec('UPDATE stage_erp_state SET erp_revision=?,state_json=? WHERE id=1',rev,JSON.stringify(state));finish(rev);
     if(input.injectRollback===true)throw Error('Injected failure inside actual final settlement transaction');
    })});
    return Response.json(result);
   }
   if(path==='/stage/payment'){
    const input=await request.json();check(typeof input.requestId==='string'&&input.requestId.length>0&&input.requestId.length<100&&typeof input.amount==='string'&&/^\d+(?:\.\d{1,2})?$/.test(input.amount),'Isolated exact payment request required');
    return Response.json(db.tx(()=>{
     const current=readERP(),next=structuredClone(current.data),i=next.invoices[0],id='STAGE-PAY-'+Receipt.hash(input.requestId).slice(0,24),prior=next.payments.find(p=>p.id===id),amount=Number(input.amount);
     if(prior){check(prior.amount===amount&&prior.allocations?.[0]?.docId===i.id,'Payment request identity differs');return {status:'PAYMENT_ALREADY_POSTED',revision:current.meta.rev};}
     check(Number.isFinite(amount)&&amount>0&&i&&i.localFiscalTestOnly,'Isolated payment source required');
     const date=new Date(Date.now()+10800000).toISOString().slice(0,10);
     i.paidTrade=Math.round((i.paidTrade+amount)*100)/100;i.payments.push({date,amount,applied:amount,advance:0,account:'1100',kind:'trade',paymentNo:id,jeId:id});
     next.payments.push({id,no:id,kind:'in',date,partnerId:i.customerId,amount,account:'1100',journal:'BANK',jeId:id,allocations:[{docId:i.id,docNo:i.no,amount,allocationKind:'trade'}],advance:0,directInvoice:true});
     next.journal.push({id,date,source:'RCPT',journal:'BANK',memo:'Isolated bound cash collection',lines:[{account:'1100',debit:amount,credit:0},{account:'1200',partner:i.customerId,debit:0,credit:amount}]});
     Integrity.guard(next,current.data,{user});
     const rev=current.meta.rev+1,raw=JSON.stringify(next),state={meta:{...current.meta,rev,savedBy:actor,savedAt:new Date().toISOString(),bytes:Buffer.byteLength(raw)},data:next};
     db.exec('UPDATE stage_erp_state SET erp_revision=?,state_json=? WHERE id=1',rev,JSON.stringify(state));
     return {status:'PAYMENT_POSTED',revision:rev};
    }));
   }
   if(path==='/stage/check-pending-settlement'){
    const input=await request.json(),erp=readERP(),state=db.one('SELECT accounting_state FROM zatca_document_state WHERE document_id=?',input.documentId);
    check(Receipt.hash(erp)===Receipt.hash(snap.erp)&&state.accounting_state==='UNPOSTED'&&db.one('SELECT COUNT(*) AS n FROM zatca_final_advance_settlement_receipts').n===0&&db.one('SELECT COUNT(*) AS n FROM zatca_final_advance_settlement_intents').n===1,'Atomic rollback or pending intent differs');
    return Response.json({status:'PREPARED_ROLLBACK_VERIFIED',revision:erp.meta.rev,officialClearanceVerified:false});
   }
   if(path==='/stage/verify'){
    Recognition.verify(this.store,snap.erp,{forWrite:true});for(const plan of snap.tables.zatca_advance_reservations)Advance.readVerifiedReservation(this.store,env,plan.id,snap.erp);
    const docs=db.rows('SELECT * FROM zatca_documents ORDER BY icv'),original=snap.tables.zatca_documents,tip=db.one("SELECT * FROM zatca_document_sequences WHERE environment='sandbox' AND egs_id='ADV-TEST'");
    check(docs.length===original.length+5&&docs.at(-1).document_type==='388'&&docs.at(-1).icv===tip.icv&&docs.at(-1).invoice_hash===tip.last_hash,'Candidate chain tip differs');
    check(Receipt.hash(tableRows(db,'zatca_submission_attempts').slice(0,snap.tables.zatca_submission_attempts.length))===Receipt.hash(snap.tables.zatca_submission_attempts),'Prior attempt history changed');
    const originalRows=tableRows(db,'zatca_documents').slice(0,original.length);check(Receipt.hash(originalRows)===Receipt.hash(original),'Prior canonical rows changed');
    for(const n of order.filter(x=>!['zatca_schema_version','zatca_document_sequences','zatca_documents','zatca_document_state','zatca_submission_attempts','zatca_document_artifacts','zatca_validation_results','zatca_audit_logs','zatca_outbox'].includes(x)))check(Receipt.hash(tableRows(db,n))===Receipt.hash(snap.tables[n]),'Existing source evidence changed: '+n);
    let prev=INITIAL_PIH;for(const d of docs){check(d.pih===prev&&invoiceHash(Buffer.from(d.submitted_xml).toString('utf8'))===d.invoice_hash,'Candidate XML hash chain differs');prev=d.invoice_hash;}
    const b=db.one('SELECT * FROM zatca_advance_document_bindings WHERE document_id=?',docs.at(-3).id);check(b&&db.one('SELECT COUNT(*) AS n FROM zatca_advance_document_bindings').n===3&&db.rows('PRAGMA foreign_key_check').length===0,'Candidate binding or foreign keys differ');
    const generated=docs.slice(original.length),finalState=db.one('SELECT status FROM zatca_document_state WHERE document_id=?',docs.at(-3).id);
    check(generated[2].replaces_id===generated[0].id&&db.one('SELECT status FROM zatca_document_state WHERE document_id=?',generated[0].id).status==='REJECTED'&&finalState.status==='CLEARED','Candidate rejection or reconciliation differs');
    for(const r of db.rows('SELECT * FROM zatca_advance_document_bindings')){const s=db.one('SELECT * FROM zatca_advance_recognition_receipts WHERE source_id=?',r.source_id);check(s&&Receipt.hash(s)===r.receipt_hash&&s.marker_hash===r.marker_hash&&s.plan_hash===r.plan_hash,'Candidate recognition receipt fingerprint differs');}

    check(Receipt.hash(tableRows(db,'zatca_document_artifacts').slice(0,snap.tables.zatca_document_artifacts.length))===Receipt.hash(snap.tables.zatca_document_artifacts),'Prior returned artifacts differ');
    for(const row of generated.slice(0,3)){const state=db.one('SELECT status FROM zatca_document_state WHERE document_id=?',row.id);if(state.status==='CLEARED')final.checkedCleared(env,row.id);else final.checkedAdvance(env,row.id);}
    const finished=final.checkedFinal(env,docs.at(-1).id),priorFinal=final.checkedFinal(env,docs.at(-2).id);
    check(finished.d.replaces_id===priorFinal.d.id&&db.one('SELECT status FROM zatca_document_state WHERE document_id=?',priorFinal.d.id).status==='REJECTED'&&db.one('SELECT status FROM zatca_document_state WHERE document_id=?',finished.d.id).status==='CLEARED','Final rejection or reconciliation differs');
    const returned=db.one("SELECT bytes FROM zatca_document_artifacts WHERE document_id=? AND kind='CLEARED_XML'",finished.d.id);Returned.inspect(Buffer.from(returned.bytes),finished.d,invoiceHash);
    check(finished.snapshot.calculation.prepaid==='172.50'&&finished.snapshot.calculation.payable==='977.50'&&finished.manifest.length===2&&db.one('SELECT COUNT(*) AS n FROM zatca_posting_receipts').n===0&&db.one('SELECT accounting_state FROM zatca_document_state WHERE document_id=?',finished.d.id).accounting_state==='POSTED','Final allocation or special accounting posting differs');
    const actual=readERP(),marks=Settlement.validate(actual.data),posting=Receipt.rows(actual.data),receipt=db.one('SELECT * FROM zatca_final_advance_settlement_receipts WHERE document_id=?',finished.d.id);
    const paid=actual.data.invoices[0]?.paidTrade;check([0,977.5].includes(paid),'Unexpected isolated cash payment');
    check(actual.meta.rev===snap.erp.meta.rev+1+(paid?1:0)&&marks.length===1&&posting.length===1&&receipt&&receipt.marker_hash===Receipt.hash(marks[0])&&receipt.posting_hash===Receipt.hash(posting[0])&&actual.data.invoices.length===1,'Atomic accounting receipt or ERP revision differs');
    Receipt.confirmLinked(actual.data,posting[0]);Recognition.verify(this.store,actual);
    check(ledger(actual.data,'1100')===23000+(paid?97750:0)&&ledger(actual.data,'2290')===-5000&&ledger(actual.data,'2100')===-15750&&ledger(actual.data,'4100')===-100000&&ledger(actual.data,'1200')===(paid?0:97750),'Actual candidate ledger differs');
    const tax=Reports.advanceTaxRows(actual.data,'2026-12-01','2026-12-31');check(tax.invalid.length===0&&tax.valid.length===1&&tax.valid[0].sign===-1&&tax.valid[0].byCat.S.taxable===150&&tax.valid[0].byCat.S.vat===22.5,'Actual candidate VAT adjustment differs');
    return Response.json({status:'ISOLATED_STAGE_VERIFIED',sourceHash:snapshotHash,icv:tip.icv,hash:tip.last_hash,uuid:docs.at(-1).uuid,documentId:docs.at(-1).id,erpHash:Receipt.hash(snap.erp),postedERPHash:Receipt.hash(actual),revision:actual.meta.rev,ledger:[paid?1207.5:230,-50,-157.5,-1000,paid?0:977.5],prepaid:finished.snapshot.calculation.prepaid,payable:finished.snapshot.calculation.payable,officialClearanceVerified:false,production:false});
   }
   return new Response('Not found',{status:404});
  }catch(e){return Response.json({error:e.message},{status:['/stage/issue','/stage/final'].includes(path)&&/already exists/.test(e.message)?409:500});}
 }
}
export default {fetch(request,bindings){const path=new URL(request.url).pathname;if(path.startsWith('/stage/'))return bindings.STAGE_DO.get(bindings.STAGE_DO.idFromName('isolated-v12-synthetic-only')).fetch(request);return bindings.TEST_DO.get(bindings.TEST_DO.idFromName('isolated-synthetic-only')).fetch(request);}};
