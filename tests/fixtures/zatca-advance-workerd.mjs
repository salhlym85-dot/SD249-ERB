// Isolated test entrypoint only. It is never imported by worker/index.mjs.
// The runner generates an ephemeral loopback-only wrangler configuration,
// fixes the test build's NODE_ENV, and uses a random bearer value.
import {DurableObject} from 'cloudflare:workers';
import {ErpStore} from '../../worker/engine.mjs';
import Advance from '../../server/zatca-advance-reservation.js';
import Source from '../../server/zatca-advance-source.js';
import Stock from '../../server/zatca-stock-candidate.js';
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
   if(path==='/extend-source'){
    const input=await request.json(),sameCustomer=input.sameCustomer===true,material=input.material===true,customerId=sameCustomer?'C1':'C2',current=w.current(),next=structuredClone(current.data),profile=next.customers[0].zatcaProfile;
    check(!next.directInvoiceDrafts.some(d=>d.id==='D2'),'Second draft already exists');
    if(!sameCustomer)next.customers.push({id:'C2',name:'Independent synthetic buyer',vatNo:'300000000000023',city:'الخبر',active:true,zatcaProfile:{...profile,idNumber:'9876543211'}});
    if(material){
     next.invSettings={...next.invSettings,nonStock:false,defaultWh:'WH-M',costing:'fifo'};next.settings.g1={...next.settings.g1,deliveredOnly:true};
     next.coa.push({code:'1498',name:'Synthetic material inventory',type:'asset'},{code:'5198',name:'Synthetic material cost of sales',type:'expense'});
     next.warehouses=[{id:'WH-M',name:'Synthetic material warehouse',active:true}];next.items=[{id:'MAT-M',name:'Synthetic material',type:'material',unit:'PCS',trackSerial:false,inventoryAccount:'1498',expenseAccount:'5198',salesAccount:'4100'}];
     next.stockLots=[{id:'LOT-M',itemId:'MAT-M',whId:'WH-M',receivedOn:'2026-12-26',unitCost:40}];next.stockMoves=[{id:'MV-OPEN',seq:1,itemId:'MAT-M',whId:'WH-M',lotId:'LOT-M',date:'2026-12-26',qty:2,value:80,unitCost:40,type:'opening'}];next.stockSerials=[];next.stockSeq=1;
     next.journal.push({id:'GL-OPEN-M',date:'2026-12-26',source:'OPEN',memo:'Synthetic opening material cost',lines:[{account:'1498',debit:80,credit:0},{account:'3000',debit:0,credit:80}]});
     next.salesOrders=[{id:'SO-M',no:'SO-M',kind:'materials',customerId,status:'confirmed',lines:[{id:'L-M',desc:'Synthetic delivered material',itemId:'MAT-M',unit:'PCS',qty:2,invoicedQty:0,price:250,cat:'S',account:'4100'}]}];
     const stock=Stock.plan(next,{itemId:'MAT-M',warehouseId:'WH-M',quantity:'2',unit:'PCS',date:'2026-12-28'});
     check(stock.totalCost==='80.00'&&stock.allocations.length===1,'Existing stock planner did not confirm material issue');
     for(const [i,a] of stock.allocations.entries())next.stockMoves.push({id:'MV-DN-'+i,seq:++next.stockSeq,itemId:a.itemId,whId:a.warehouseId,lotId:a.lotId,date:'2026-12-28',qty:-Number(a.quantity),value:-Number(a.value),unitCost:Number(a.unitCost),type:'delivery',src:'DN:SD-M',ref:'DN-M',serials:[],serialIds:[]});
     next.deliveryNotes=[{id:'DN-M',no:'DN-M',soId:'SO-M',customerId,status:'delivered',date:'2026-12-28',deliveredOn:'2026-12-28',physicalId:'SD-M',stockWh:'WH-M',rows:[{soLineId:'L-M',qty:2}]}];
     next.stockDocs=[{id:'SD-M',sourceId:'DN-M',type:'delivery',whId:'WH-M',date:'2026-12-28',value:80,lines:[{itemId:'MAT-M',lineId:'L-M',orderQty:2,qty:2,value:80,moves:next.stockMoves.filter(m=>m.src==='DN:SD-M').map(m=>m.id)}]}];
     next.invoiceDrafts=[{id:'D2',no:'D2',date:'2026-12-28',soId:'SO-M',qtys:{'L-M':2},dnIds:['DN-M'],retPct:0,zatcaDraft:{transaction:'standard',supplyDate:'2026-12-28'}}];
    }else next.directInvoiceDrafts.push({...structuredClone(next.directInvoiceDrafts[0]),id:'D2',no:'D2',customerId,lines:[{...next.directInvoiceDrafts[0].lines[0],price:500}]});
    const id='RCPT-3',date='2026-12-01';next.payments.push({id,no:id,kind:'in',date,partnerId:customerId,amount:230,account:'1100',journal:'BANK',jeId:id,allocations:[],advance:230});next.journal.push({id,date,source:'RCPT',journal:'BANK',memo:'Independent synthetic unallocated receipt',lines:[{account:'1100',debit:230,credit:0},{account:'2290',partner:customerId,debit:0,credit:230}]});
    w.commit(next,current,user,'Independent second synthetic customer');
    const revision=w.current().meta.rev,source=Advance.registerWorker(w.zatca,env,{...registerInput(3,revision),draftId:'D2',taxable:'200.00',vat:'30.00'},actor,auth,w,user);
    Recognition.prepareWorker(w.zatca,env,source.sourceId,actor,auth,w,user);Recognition.applyWorker(w.zatca,env,source.sourceId,actor,auth,w,user);
    const original=w.one("SELECT id FROM zatca_advance_sources WHERE receipt_id='RCPT-1'"),afterRecognition=w.current(),badBase={requestId:'INVALID-SECOND-PLAN',draftId:'D2',expectedRevision:afterRecognition.meta.rev};
    throws(()=>Advance.reserveWorker(w.zatca,env,{...badBase,allocations:[{sourceId:original.id,taxable:'50.00',vat:'7.50'}]},actor,auth,w,user),/outside draft/);
    throws(()=>Advance.reserveWorker(w.zatca,env,{...badBase,allocations:[{sourceId:source.sourceId,taxable:'200.01',vat:'30.00'}]},actor,auth,w,user),/exceeds source/);
    check(w.one('SELECT COUNT(*) AS n FROM zatca_advance_reservations').n===1&&Receipt.hash(w.current())===Receipt.hash(afterRecognition),'Invalid allocation changed source state');
    const reservation=Advance.reserveWorker(w.zatca,env,{requestId:'RUNTIME-PLAN-2',draftId:'D2',expectedRevision:w.current().meta.rev,allocations:[{sourceId:source.sourceId,taxable:'100.00',vat:'15.00'}]},actor,auth,w,user);
    check(reservation.plan.tradeReceivable==='460.00','Second independent reservation differs');
    return Response.json({sourceId:source.sourceId,reservationId:reservation.reservationId,revision:w.current().meta.rev,customerId});
   }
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
     db.exec('CREATE TABLE stage_erp_checkpoints(revision INTEGER PRIMARY KEY,anchor TEXT NOT NULL UNIQUE,previous_anchor TEXT,erp_hash TEXT NOT NULL,operation TEXT NOT NULL UNIQUE,actor TEXT NOT NULL)');
     db.exec('INSERT INTO stage_erp_checkpoints VALUES(?,?,?,?,?,?)',snapshot.erp.meta.rev,snapshot.sourceAnchor,null,Receipt.hash(snapshot.erp),'IMPORT',actor);
     for(const op of ['UPDATE','DELETE'])db.exec(`CREATE TRIGGER stage_checkpoint_no_${op.toLowerCase()} BEFORE ${op} ON stage_erp_checkpoints BEGIN SELECT RAISE(ABORT,'Immutable stage checkpoint'); END`);
     db.exec("CREATE TRIGGER stage_checkpoint_chain BEFORE INSERT ON stage_erp_checkpoints WHEN NEW.previous_anchor IS NULL OR NEW.revision<>(SELECT MAX(revision)+1 FROM stage_erp_checkpoints) OR NEW.previous_anchor<>(SELECT anchor FROM stage_erp_checkpoints ORDER BY revision DESC LIMIT 1) BEGIN SELECT RAISE(ABORT,'Invalid stage checkpoint predecessor'); END");
     db.exec("CREATE TRIGGER stage_checkpoint_no_replace BEFORE INSERT ON stage_erp_checkpoints WHEN EXISTS(SELECT 1 FROM stage_erp_checkpoints c WHERE c.revision=NEW.revision OR c.anchor=NEW.anchor OR c.operation=NEW.operation) BEGIN SELECT RAISE(ABORT,'Stage checkpoint replacement prohibited'); END");
     check(db.rows('PRAGMA foreign_key_check').length===0,'Candidate FK violation');
    });
    throws(()=>new FiscalStore(db),/newer than the application/);
    return Response.json({status:'ISOLATED_STAGE_IMPORTED',sourceHash:snapshotHash,officialClearanceVerified:false});
   }
   const m=db.one('SELECT * FROM stage_test_metadata WHERE id=1');check(m,'Candidate not imported');const snap=JSON.parse(m.payload_json),{snapshotHash,...body}=snap;check(snapshotHash===m.source_hash&&Receipt.hash(body)===snapshotHash,'Staging source evidence changed');
   const readERP=()=>{const r=db.one('SELECT * FROM stage_erp_state WHERE id=1'),erp=JSON.parse(r.state_json);check(erp.meta.rev===r.erp_revision,'Isolated stage ERP revision differs');return erp;};
   const final=BoundFinal.createBoundFinal(this.store,{isolatedTest:true,validate:validateXml,invoiceHash});
   function currentCheckpoint(erp=readERP()){
    const entries=db.rows('SELECT * FROM stage_erp_checkpoints ORDER BY revision'),first=entries[0];
    check(first?.revision===snap.erp.meta.rev&&first.anchor===snap.sourceAnchor&&first.erp_hash===Receipt.hash(snap.erp)&&first.previous_anchor===null&&first.operation==='IMPORT'&&first.actor===actor,'Stage origin checkpoint differs');
    let previous=first;
    for(const row of entries.slice(1)){const body={revision:row.revision,previous_anchor:row.previous_anchor,erp_hash:row.erp_hash,operation:row.operation,actor:row.actor};check(row.revision===previous.revision+1&&row.previous_anchor===previous.anchor&&row.actor===actor&&row.anchor===Receipt.hash(body),'Stage checkpoint lineage differs');previous=row;}
    check(previous.revision===erp.meta.rev&&previous.erp_hash===Receipt.hash(erp),'Current ERP checkpoint differs');
    return {tip:previous,entries};
   }
   function appendCheckpoint(state,previous,operation){
    const body={revision:state.meta.rev,previous_anchor:previous.anchor,erp_hash:Receipt.hash(state),operation,actor};
    check(body.revision===previous.revision+1,'Checkpoint revision is not consecutive');
    db.exec('INSERT INTO stage_erp_checkpoints VALUES(?,?,?,?,?,?)',body.revision,Receipt.hash(body),body.previous_anchor,body.erp_hash,body.operation,body.actor);
   }
   function verifyStageERP(erp){
    const lineage=currentCheckpoint(erp);Recognition.verify(thisStore,erp,{forWrite:true});
    const marks=Settlement.validate(erp.data),postings=Receipt.rows(erp.data),seenDrafts=new Set(),sources=new Set();
    for(const imported of snap.tables.zatca_advance_reservations){
     const origin=Advance.readVerifiedReservation(thisStore,env,imported.id,snap.erp),rows=origin.plan.allocations.map(x=>db.one('SELECT * FROM zatca_advance_sources WHERE id=?',x.sourceId)),customers=new Set(rows.map(x=>Advance.readSource(x).customerId));
     check(customers.size===1&&!seenDrafts.has(origin.row.draft_id),'Only independent source/draft plans supported');seenDrafts.add(origin.row.draft_id);
     for(const row of rows){check(!sources.has(row.id),'Source reused across independent plans');sources.add(row.id);}
     const done=marks.filter(x=>x.reservationId===imported.id);
     if(!done.length){Advance.readVerifiedReservation(thisStore,env,imported.id,erp);continue;}
     check(done.length===1&&![...(erp.data.directInvoiceDrafts||[]),...(erp.data.invoiceDrafts||[])].some(x=>x.id===origin.row.draft_id),'Consumed plan must have one posting and no draft');
     const marker=done[0],bound=final.checkedFinal(env,marker.documentId),posted=postings.find(x=>x.documentId===marker.documentId),receipt=db.one('SELECT * FROM zatca_final_advance_settlement_receipts WHERE document_id=?',marker.documentId),intent=db.one('SELECT * FROM zatca_final_advance_settlement_intents WHERE document_id=?',marker.documentId);
     check(bound.binding.reservation_id===imported.id&&bound.binding.plan_hash===origin.row.plan_hash&&Receipt.hash(bound.manifest)===Receipt.hash(marker.manifest)&&posted&&receipt&&intent&&receipt.plan_hash===intent.plan_hash&&receipt.marker_hash===Receipt.hash(marker)&&receipt.posting_hash===Receipt.hash(posted)&&receipt.erp_revision===marker.erpRevision&&intent.marker_hash===receipt.marker_hash&&intent.posting_hash===receipt.posting_hash&&db.one('SELECT status,accounting_state FROM zatca_document_state WHERE document_id=?',marker.documentId)?.accounting_state==='POSTED'&&db.one('SELECT status FROM zatca_document_state WHERE document_id=?',marker.documentId)?.status==='CLEARED','Consumed plan evidence differs');
     Receipt.confirmLinked(erp.data,posted);
    }
    check(marks.every(m=>snap.tables.zatca_advance_reservations.some(r=>r.id===m.reservationId))&&sources.size===snap.tables.zatca_advance_sources.length,'Unaccounted stage source or settlement');
    const cash=erp.data.payments.filter(p=>String(p.id).startsWith('STAGE-PAY-'));
    check(lineage.entries.length===1+marks.length+cash.length&&marks.every(m=>lineage.entries.some(c=>c.operation==='SETTLE:'+m.documentId&&c.revision===m.erpRevision))&&cash.every(p=>lineage.entries.some(c=>c.operation==='PAY:'+p.id)),'Checkpoint operations do not reconcile to ERP evidence');
   }
   const thisStore=this.store;
   function currentInput(input){const erp=readERP(),lineage=currentCheckpoint(erp);check(input.expectedRevision===erp.meta.rev,'Stale isolated ERP checkpoint');verifyStageERP(erp);return {erp,...lineage};}
   if(path==='/stage/issue'){
    const input=await request.json();check(Object.keys(input).every(k=>['sourceId','replacesId','expectedRevision'].includes(k)),'Only persisted source identity allowed');const {erp,tip}=currentInput(input),result=BoundIssue.issueBoundAdvance(this.store,{environment:env,egsId:'ADV-TEST',sourceId:input.sourceId,replacesId:input.replacesId??null},erp,actor,{isolatedTest:true,erpAnchor:tip.anchor,validate:validateXml,invoiceHash,verifyStageERP});
    return Response.json(result);
   }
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
    const input=await request.json();check(Object.keys(input).every(k=>['reservationId','replacesId','expectedRevision'].includes(k)),'Only persisted reservation identity allowed');const {erp,tip,entries}=currentInput(input),r=final.issueFinal({environment:env,egsId:'ADV-TEST',reservationId:input.reservationId,replacesId:input.replacesId??null},erp,actor,{isolatedTest:true,erpAnchor:tip.anchor,isAncestor:(old,now)=>entries.some(x=>x.anchor===old)&&now===tip.anchor});
    return Response.json(r);
   }
   const settlement=BoundSettlement.createBoundSettlement(this.store,{isolatedTest:true,checkedFinal:final.checkedFinal,invoiceHash,verifyERPBase:verifyStageERP});
   if(path==='/stage/prepare-settlement'){const input=await request.json();return Response.json(settlement.prepareSettlement(env,input.documentId,currentInput(input).erp,actor));}
   if(path==='/stage/apply-settlement'){
    const input=await request.json();verifyStageERP(readERP());
    const result=settlement.applySettlement(env,input.documentId,actor,{atomic:true,read:readERP,commit:(next,current,permits,finish)=>db.tx(()=>{
     check(Receipt.hash(readERP())===Receipt.hash(current),'Candidate ERP revision changed');const before=currentCheckpoint(current).tip;
     Integrity.guard(next,current.data,{user,fiscalReceiptPermit:permits.fiscalReceiptPermit,advanceSettlementPermit:permits.advanceSettlementPermit});
     const rev=current.meta.rev+1,raw=JSON.stringify(next),state={meta:{...current.meta,rev,savedBy:actor,savedAt:new Date().toISOString(),bytes:Buffer.byteLength(raw)},data:next};
     db.exec('UPDATE stage_erp_state SET erp_revision=?,state_json=? WHERE id=1',rev,JSON.stringify(state));finish(rev);appendCheckpoint(state,before,'SETTLE:'+input.documentId);
     if(input.injectRollback===true)throw Error('Injected failure inside actual final settlement transaction');
    })});
    return Response.json(result);
   }
   if(path==='/stage/payment'){
    const input=await request.json();check(typeof input.requestId==='string'&&input.requestId.length>0&&input.requestId.length<100&&typeof input.amount==='string'&&/^\d+(?:\.\d{1,2})?$/.test(input.amount),'Isolated exact payment request required');
    return Response.json(db.tx(()=>{
     const current=readERP(),before=currentCheckpoint(current).tip,next=structuredClone(current.data),i=next.invoices.find(x=>x.id===Settlement.rows(next).find(m=>m.documentId===input.documentId)?.invoiceId),id='STAGE-PAY-'+Receipt.hash(input.requestId).slice(0,24),prior=next.payments.find(p=>p.id===id),amount=Number(input.amount);
     if(prior){check(prior.amount===amount&&prior.allocations?.[0]?.docId===i.id,'Payment request identity differs');return {status:'PAYMENT_ALREADY_POSTED',revision:current.meta.rev};}
     check(input.expectedRevision===current.meta.rev,'Stale isolated ERP checkpoint');verifyStageERP(current);check(Number.isFinite(amount)&&amount>0&&i&&i.localFiscalTestOnly,'Isolated payment source required');
     const date=new Date(Date.now()+10800000).toISOString().slice(0,10);
     i.paidTrade=Math.round((i.paidTrade+amount)*100)/100;i.payments.push({date,amount,applied:amount,advance:0,account:'1100',kind:'trade',paymentNo:id,jeId:id});
     next.payments.push({id,no:id,kind:'in',date,partnerId:i.customerId,amount,account:'1100',journal:'BANK',jeId:id,allocations:[{docId:i.id,docNo:i.no,amount,allocationKind:'trade'}],advance:0,directInvoice:true});
     next.journal.push({id,date,source:'RCPT',journal:'BANK',memo:'Isolated bound cash collection',lines:[{account:'1100',debit:amount,credit:0},{account:'1200',partner:i.customerId,debit:0,credit:amount}]});
     Integrity.guard(next,current.data,{user});
     const rev=current.meta.rev+1,raw=JSON.stringify(next),state={meta:{...current.meta,rev,savedBy:actor,savedAt:new Date().toISOString(),bytes:Buffer.byteLength(raw)},data:next};
     db.exec('UPDATE stage_erp_state SET erp_revision=?,state_json=? WHERE id=1',rev,JSON.stringify(state));appendCheckpoint(state,before,'PAY:'+id);
     return {status:'PAYMENT_POSTED',revision:rev};
    }));
   }
   if(path==='/stage/check-pending-settlement'){
    const input=await request.json(),erp=readERP(),state=db.one('SELECT accounting_state FROM zatca_document_state WHERE document_id=?',input.documentId),intent=db.one('SELECT expected_revision FROM zatca_final_advance_settlement_intents WHERE document_id=?',input.documentId);
    verifyStageERP(erp);
    check(intent?.expected_revision===erp.meta.rev&&state?.accounting_state==='UNPOSTED'&&!db.one('SELECT document_id FROM zatca_final_advance_settlement_receipts WHERE document_id=?',input.documentId),'Atomic rollback or pending intent differs');
    return Response.json({status:'PREPARED_ROLLBACK_VERIFIED',revision:erp.meta.rev,officialClearanceVerified:false});
   }
   if(path==='/stage/probe-material'){
    const input=await request.json(),erp=readERP(),data=structuredClone(erp.data),source=db.one("SELECT * FROM zatca_advance_sources WHERE receipt_id='RCPT-3'");
    check(data.stockDocs.some(x=>x.id==='SD-M'),'No material evidence');
    if(input.tamper===true){data.stockMoves.find(x=>x.src==='DN:SD-M').value=-79;data.stockDocs[0].value=79;data.stockDocs[0].lines[0].value=79;}
    if(input.replaceReservation===true){const r=db.one("SELECT * FROM zatca_fulfillment_reservations WHERE order_id='SO-M' ORDER BY rowid DESC LIMIT 1");check(r,'No material reservation');throws(()=>db.exec('INSERT OR REPLACE INTO zatca_fulfillment_reservations VALUES(?,?,?,?,?,?,?,?)',r.document_id,r.company_id,r.environment,r.order_id,r.source_revision,r.plan_hash,r.plan_json,r.created_at),/replacement prohibited|Immutable fulfillment|Linked material fulfillment conflicts/);}
    const marker=Settlement.rows(data).find(m=>m.manifest.some(a=>a.sourceId===source.id));
    if(marker){const r=Receipt.rows(data).find(x=>x.documentId===marker.documentId);Receipt.confirmLinked(data,r);}
    else Source.revalidateSource({data,meta:erp.meta},Advance.readSource(source));
    return Response.json({stockHash:Receipt.hash({docs:data.stockDocs,moves:data.stockMoves,serials:data.stockSerials,seq:data.stockSeq}),stockMoves:data.stockMoves.length,cogsCount:data.journal.filter(j=>j.source==='COGS').length,cogs:ledger(data,'5198')/100,inventory:ledger(data,'1498')/100,invoicedQty:data.salesOrders[0].lines[0].invoicedQty,invoiceIssued:data.salesOrders[0].lines[0].invoiceIssued||0,linkedDrafts:data.invoiceDrafts.length});
   }
   if(path==='/stage/probe-source'){
    const input=await request.json(),erp=readERP();verifyStageERP(erp);
    const data=structuredClone(erp.data),r=data.payments.find(p=>p.id===input.receiptId);check(r,'Unknown synthetic receipt');
    if(input.tamperSettlement===true){const marker=Settlement.rows(data)[0];data.journal.find(j=>j.id===marker.journalId).lines[0].debit+=0.01;}
    if(input.tamperLiability===true)data.journal.push({id:'TAMPER-LIABILITY',source:'MANUAL',date:'2026-12-28',lines:[{account:'2290',partner:r.partnerId,debit:0.01,credit:0},{account:'1100',debit:0,credit:0.01}]});
    const e=Source.receiptEvidence(data,r.id,r.partnerId,'2026-12-28',Source.todaySaudi(),{allowRecognizedHistory:true});
    return Response.json({customerId:r.partnerId,sourceLiability:Number(e.remainingLiability)/100,customerLiability:Number(e.customerLiability)/100});
   }
   if(path==='/stage/verify-multi'){
    const actual=readERP(),lineage=currentCheckpoint(actual);verifyStageERP(actual);
    const docs=db.rows('SELECT * FROM zatca_documents ORDER BY icv'),tip=db.one("SELECT * FROM zatca_document_sequences WHERE environment='sandbox' AND egs_id='ADV-TEST'"),markers=Settlement.validate(actual.data);
    let prev=INITIAL_PIH;for(const [idx,d] of docs.entries()){check(d.icv===idx+1&&d.pih===prev&&invoiceHash(Buffer.from(d.submitted_xml).toString('utf8'))===d.invoice_hash,'Multi-stage chain differs');prev=d.invoice_hash;}
    check(tip.icv===docs.length&&tip.last_hash===prev&&db.rows('PRAGMA foreign_key_check').length===0,'Multi-stage tip differs');
    for(const d of docs.slice(snap.tables.zatca_documents.length)){
     const status=db.one('SELECT status FROM zatca_document_state WHERE document_id=?',d.id)?.status;
     const value=d.document_type==='386'?(status==='CLEARED'?final.checkedCleared(env,d.id):final.checkedAdvance(env,d.id)):final.checkedFinal(env,d.id);
     const anchor=(value.s||value.snapshot).erpAnchor;check(lineage.entries.some(x=>x.anchor===anchor),'Unknown issuance checkpoint');
     if(d.document_type==='388'&&status==='CLEARED'){const returned=db.one("SELECT bytes FROM zatca_document_artifacts WHERE document_id=? AND kind='CLEARED_XML'",d.id);Returned.inspect(Buffer.from(returned.bytes),d,invoiceHash);}
    }
    for(const n of ['zatca_document_state','zatca_outbox','zatca_submission_attempts','zatca_document_artifacts','zatca_validation_results','zatca_audit_logs'])check(Receipt.hash(tableRows(db,n).slice(0,snap.tables[n].length))===Receipt.hash(snap.tables[n]),'Prior fiscal history changed: '+n);
    check(Receipt.hash(tableRows(db,'zatca_documents').slice(0,snap.tables.zatca_documents.length))===Receipt.hash(snap.tables.zatca_documents),'Prior fiscal rows altered');
    for(const n of ['zatca_advance_sources','zatca_advance_recognition_intents','zatca_advance_recognition_receipts','zatca_advance_reservations','zatca_advance_allocations'])check(Receipt.hash(tableRows(db,n))===Receipt.hash(snap.tables[n]),'Prior source evidence altered: '+n);
    const taxSummary=(from,to)=>{const rows=Reports.advanceTaxRows(actual.data,from,to);check(rows.invalid.length===0,'Invalid tax reporting evidence');return {count:rows.valid.length,taxable:rows.valid.reduce((n,r)=>n+Math.round(r.sign*r.byCat.S.taxable*100),0)/100,vat:rows.valid.reduce((n,r)=>n+Math.round(r.sign*r.byCat.S.vat*100),0)/100};};
    const tax={november:taxSummary('2026-11-01','2026-11-30'),december:taxSummary('2026-12-01','2026-12-31')};
    const settlementAmounts=markers.map(m=>{const b=final.checkedFinal(env,m.documentId);return {prepaid:b.snapshot.calculation.prepaid,payable:b.snapshot.calculation.payable,refs:b.manifest.length};});
    const byCustomer=actual.data.customers.map(c=>{
     const balance=account=>actual.data.journal.flatMap(j=>j.lines).filter(l=>l.account===account&&(l.partner||l.partnerId)===c.id).reduce((n,l)=>n+Math.round((l.debit-l.credit)*100),0);
     const invoices=actual.data.invoices.filter(i=>i.customerId===c.id);
     const outstanding=invoices.reduce((n,i)=>n+Math.round((i.total-i.ret-i.paidTrade-i.paidRet-Reports.advanceApplied(actual.data,i))*100),0);
     const statement=invoices.reduce((n,i)=>n+Math.round((i.total-i.paidTrade-i.paidRet)*100),0)-actual.data.payments.filter(p=>p.partnerId===c.id&&p.kind==='in'&&p.advance>0).reduce((n,p)=>n+Math.round(p.advance*100),0)+Reports.advanceStatement(actual.data,c.id).reduce((n,e)=>n+Math.round((e.debit-e.credit)*100),0);
     check(outstanding===balance('1200')&&statement===balance('1200')+balance('2290'),'Customer subledger or statement does not reconcile');
     return {customerId:c.id,tradeAR:outstanding/100,advanceLiability:-balance('2290')/100,netStatement:statement/100};
    });
    const invoiceTax=actual.data.invoices.filter(i=>i.date>='2026-12-01'&&i.date<='2026-12-31').reduce((n,i)=>({taxable:n.taxable+Math.round(i.net*100),vat:n.vat+Math.round(i.vat*100)}),{taxable:0,vat:0});
    const combinedTax={taxable:invoiceTax.taxable/100+tax.december.taxable,vat:invoiceTax.vat/100+tax.december.vat};
    check(Math.round((combinedTax.vat+tax.november.vat)*100)===-ledger(actual.data,'2100'),'VAT report and ledger differ');
    return Response.json({tax,combinedTax,byCustomer,settlementAmounts,revision:actual.meta.rev,anchor:lineage.tip.anchor,checkpoints:lineage.entries,icv:tip.icv,hash:tip.last_hash,ledger:['1100','2290','2100','4100','1200'].map(a=>ledger(actual.data,a)/100),settlements:markers.map(m=>({customerId:m.customerId,documentId:m.documentId,integrityHash:m.integrityHash,appliedGross:m.appliedGross})),postingHashes:Receipt.rows(actual.data).map(Receipt.hash),paymentHashes:actual.data.payments.filter(p=>String(p.id).startsWith('STAGE-PAY-')).map(p=>Receipt.hash({payment:p,journal:actual.data.journal.find(j=>j.id===p.jeId)})),officialClearanceVerified:false,production:false});
   }
   return new Response('Not found',{status:404});
  }catch(e){return Response.json({error:e.message},{status:['/stage/issue','/stage/final'].includes(path)&&/already exists/.test(e.message)?409:500});}
 }
}
export default {fetch(request,bindings){const path=new URL(request.url).pathname;if(path.startsWith('/stage/'))return bindings.STAGE_DO.get(bindings.STAGE_DO.idFromName('isolated-v12-synthetic-only')).fetch(request);return bindings.TEST_DO.get(bindings.TEST_DO.idFromName('isolated-synthetic-only')).fetch(request);}};
