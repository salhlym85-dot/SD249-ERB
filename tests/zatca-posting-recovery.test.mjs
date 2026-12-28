import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,mkdirSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Buffer} from 'node:buffer';
import storage from '../server/zatca-store.js';
import lifecycle from '../server/zatca-local-lifecycle.js';
import posting from '../server/zatca-local-posting.js';
import preflight from '../server/zatca-erp-preflight.js';
import State from '../server/state.js';
import Receipt from '../server/zatca-posting-receipt.js';
import {localIssuer} from '../server/zatca-local-issue.mjs';
import {invoiceHash} from '../server/zatca-hash-node.mjs';
import {ErpStore} from '../worker/engine.mjs';
import {sqliteStorage} from './free-sqlite-adapter.mjs';

process.env.NODE_ENV='test';
const folder=mkdtempSync(join(tmpdir(),'sumou-fiscal-posting-isolated-'));
const date='2026-12-28',environment='sandbox',egsId='LOCAL-EGS',actor='synthetic-test-admin',user={role:'admin',name:'Synthetic administrator',username:actor},auth={isolatedTest:true};
const schemas=process.env.ZATCA_UBL_XSD_DIR||resolve('generated/zatca-runtime/schemas');
const p={street:'Synthetic street',building:'1234',district:'District',postal:'34425',country:'SA',idScheme:'CRN',idNumber:'1234567890'};
function fixture(){
 const data=JSON.parse(readFileSync(new URL('../seed/empty-company.json',import.meta.url),'utf8'));
 data.company={...data.company,nameAr:'شركة اختبار',vatNo:'300000000000003',city:'الخبر',zatcaProfile:p};
 data.customers=[{id:'C1',name:'Synthetic buyer',vatNo:'300000000000013',city:'الخبر',active:true,zatcaProfile:{...p,vatRegistered:'yes'}}];
 data.directInvoiceDrafts=[{id:'draft1',no:'DR-001',date,customerId:'C1',lines:[{desc:'Rental service',qty:100,price:850,cat:'S',unit:'HOURLY',account:'4100'}],retPct:10,status:'draft',zatcaDraft:{transaction:'standard',supplyDate:date}}];
 return data;
}
function adapter(filename){
 const db=new DatabaseSync(filename);db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
 const params=p=>p.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);
 return {db,exec:(q,...p)=>db.prepare(q).run(...params(p)),rows:(q,...p)=>db.prepare(q).all(...params(p)),one:(q,...p)=>db.prepare(q).get(...params(p))||null,tx(fn){db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}}};
}
async function localClear(store,erp){
 store.registerUnit({environment,egsId,serial:'Synthetic serial'},actor);
 const source=preflight.prepare(erp.data,'direct','draft1',erp.meta.rev).snapshot;assert.ok(source);
 const issue=localIssuer(store,schemas),created=await issue({environment,egsId,businessId:'draft1',snapshot:{...source,businessNumber:'TEST-POST-001'}},actor);
 const flow=new lifecycle.LocalFiscalLifecycle(store,{canonicalHash:invoiceHash,isolatedTest:true});
 flow.queue(environment,created.id,actor);const claim=flow.claim(environment,created.id,actor);
 const d=store.db.one('SELECT * FROM zatca_documents WHERE id=?',created.id),xml=Buffer.from(d.submitted_xml).toString('utf8');
 const time=new Date(d.issue_date+'T'+d.issue_time+'+03:00').toISOString().replace('.000Z','Z');
 const values=[source.seller.name,source.seller.vatNo,time,'97750.00','12750.00',Buffer.from(d.invoice_hash,'base64'),Buffer.from('dummy signature'),Buffer.from('dummy public key')];
 const qr=Buffer.concat(values.map((x,i)=>{const b=Buffer.isBuffer(x)?x:Buffer.from(x);return Buffer.concat([Buffer.from([i+1,b.length]),b]);})).toString('base64');
 const stamp='<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignatureValue>c3ludGhldGlj</ds:SignatureValue></ds:Signature></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>';
 const ref='<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">'+qr+'</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>';
 flow.finish(environment,created.id,claim.attemptId,{testOnly:true,outcome:'CLEARED',code:'SYNTHETIC_CONFIRMED',mockAuthorityConfirmed:true,clearedXml:Buffer.from(xml.replace('<cbc:ProfileID>',stamp+ref+'<cbc:ProfileID>'))},actor);
 return created.id;
}
function assertPosted(store,erp,id){
 assert.equal(erp.data.invoices.length,1);assert.equal(erp.data.journal.length,1);assert.equal(erp.data.directInvoiceDrafts.length,0);
 assert.equal(erp.data.invoices[0].no,'TEST-POST-001');assert.equal(erp.data.invoices[0].total,97750);
 assert.equal(erp.data.journal[0].lines.reduce((s,l)=>s+l.debit,0),97750);
 assert.equal(erp.data.journal[0].lines.reduce((s,l)=>s+l.credit,0),97750);
 assert.equal(Receipt.rows(erp.data).length,1);
 assert.equal(Receipt.rows(erp.data)[0].documentId,id);
 assert.equal(store.db.one('SELECT accounting_state FROM zatca_document_state WHERE document_id=?',id).accounting_state,'POSTED');
 assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_posting_receipts WHERE document_id=?',id).n,1);
 assert.throws(()=>store.customerArtifact(environment,id,'CLEARED_XML'),/delivery disabled/);
}
let sql,workerStorage;
try{
 const dir=join(folder,'node-erp');mkdirSync(dir);
 State.commit(dir,fixture(),{rev:0},user,'isolated synthetic setup',{strict:true});
 const dbPath=join(folder,'fiscal.sqlite');sql=adapter(dbPath);let store=new storage.FiscalStore(sql),id=await localClear(store,State.loadState(dir));
 assert.throws(()=>posting.prepare(store,environment,id,State.loadState(dir),actor,{}),/isolated/);
 assert.throws(()=>posting.prepare(store,'production',id,State.loadState(dir),actor,auth),/Production/);
 posting.prepare(store,environment,id,State.loadState(dir),actor,auth);
 assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_posting_intents').n,1);
 assert.throws(()=>posting.applyNode(store,environment,id,actor,{...auth,failAfterNodeCommit:true},dir,user),/Injected crash/);
 const afterPointer=State.loadState(dir);assert.equal(afterPointer.meta.rev,2);assert.equal(afterPointer.data.invoices.length,1);assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_posting_receipts').n,0);
 sql.db.close();sql=adapter(dbPath);store=new storage.FiscalStore(sql);
 const recovered=await Promise.all(Array.from({length:100},async()=>{await new Promise(r=>setImmediate(r));return posting.applyNode(store,environment,id,actor,auth,dir,user);}));
 assert.ok(recovered.every(x=>x.status==='LOCAL_TEST_ALREADY_POSTED'));
 assertPosted(store,State.loadState(dir),id);
 assert.equal(State.loadState(dir).meta.rev,2);
 const forged=structuredClone(afterPointer.data);forged.fiscalPostingReceipts=[];
 assert.throws(()=>State.commit(dir,forged,afterPointer.meta,user,'forged restore',{strict:true}),/cannot be deleted/);
 const changed=structuredClone(afterPointer.data);changed.journal[0].lines[0].account='1100';
 assert.throws(()=>State.commit(dir,changed,afterPointer.meta,user,'forged adjustment'),/altered/);
 assert.equal(State.loadState(dir).meta.rev,2);
 // Simulate a filesystem-level wrong backup (not ordinary authorized restore)
 // missing the server marker despite a completed SQLite receipt. Do not repost.
 State.atomicWrite(join(dir,'erp-state.json'),JSON.stringify({meta:{...afterPointer.meta,rev:1},data:fixture()}));
 assert.throws(()=>posting.applyNode(store,environment,id,actor,auth,dir,user),/receipt without ERP marker/);
 assert.equal(State.loadState(dir).data.invoices.length,0);
 State.atomicWrite(join(dir,'erp-state.json'),JSON.stringify(afterPointer));
 assertPosted(store,State.loadState(dir),id);
 workerStorage=sqliteStorage(join(folder,'worker.sqlite'));const worker=new ErpStore(workerStorage);
 worker.commit(fixture(),worker.current(),user,'isolated synthetic setup',{strict:true});
 const wid=await localClear(worker.zatca,worker.current());
 posting.prepare(worker.zatca,environment,wid,worker.current(),actor,auth);
 assert.throws(()=>posting.applyWorker(worker.zatca,environment,wid,actor,{...auth,failInsideWorkerCommit:true},worker,user),/Injected crash/);
 assert.equal(worker.current().meta.rev,1);assert.equal(worker.current().data.invoices.length,0);assert.equal(worker.one('SELECT COUNT(*) AS n FROM zatca_posting_receipts').n,0);
 assert.equal(worker.one('SELECT accounting_state FROM zatca_document_state WHERE document_id=?',wid).accounting_state,'UNPOSTED');
 const parallel=await Promise.all(Array.from({length:100},async()=>{await new Promise(r=>setImmediate(r));return posting.applyWorker(worker.zatca,environment,wid,actor,auth,worker,user);}));
 assert.equal(parallel.filter(x=>x.status==='LOCAL_TEST_POSTED').length,1);
 assert.equal(parallel.filter(x=>x.status==='LOCAL_TEST_ALREADY_POSTED').length,99);
 assertPosted(worker.zatca,worker.current(),wid);
 assert.equal(worker.current().meta.rev,2);
 console.log('PASS actual isolated Node JSON pointer + fiscal SQLite restart reconciliation, DO SQLite atomic rollback, 100 overlapping scheduled posting retries each, immutable server receipt, balanced 97,750 / retention, NO official clearance or production posting.');
}finally{try{sql?.db.close()}catch{}workerStorage?.close();rmSync(folder,{recursive:true,force:true});}
