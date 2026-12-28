// Actual isolated test with official approved template, Chromium, pikepdf,
// independent veraPDF, local synthetic fiscal lifecycle and SQLite recovery.
// Never a production invoice or a customer deliverable.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import Store from '../../server/zatca-store.js';
import builder from '../../server/zatca-ubl.js';
import lifecycle from '../../server/zatca-local-lifecycle.js';
import {localIssuer} from '../../server/zatca-local-issue.mjs';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';
import State from '../../server/state.js';
import Recovery from '../../server/zatca-recovery-checkpoint.js';
import {exportBackup,restoreBackup,sqliteAdapter} from '../../server/zatca-local-recovery-backup.mjs';
import {archiveLocal} from './local-pdfa-artifact.mjs';
const require=createRequire(import.meta.url),{chromium}=require('playwright');
process.env.NODE_ENV='test';
const python=process.env.ZATCA_PDFA_PYTHON&&resolve(process.env.ZATCA_PDFA_PYTHON),pythonPath=process.env.ZATCA_PDFA_PYTHONPATH&&resolve(process.env.ZATCA_PDFA_PYTHONPATH),verapdf=process.env.ZATCA_PDFA_VERAPDF&&resolve(process.env.ZATCA_PDFA_VERAPDF);
const chrome=process.env.CHROME_PATH;
if(!python||!pythonPath||!verapdf||!chrome)throw Error('Set verified Python, isolated Python dependency path, veraPDF and Chromium executables.');
const root=resolve(import.meta.dirname,'../..'),dir=mkdtempSync(join(tmpdir(),'sumou-pdfa-artifact-'));
const erpDir=join(dir,'erp');mkdirSync(erpDir);
const actor='synthetic-pdfa-admin',user={role:'admin',name:'Synthetic admin',username:actor},env='sandbox',egs='PDF-LOCAL-TEST';
const schemas=process.env.ZATCA_UBL_XSD_DIR||join(root,'generated/zatca-runtime/schemas');
const digest=b=>createHash('sha256').update(b).digest('hex');
const bytes=b=>Buffer.from(b instanceof ArrayBuffer?new Uint8Array(b):b);
const run=(cmd,args,opts={})=>{const r=spawnSync(cmd,args,{cwd:root,encoding:'utf8',timeout:120000,maxBuffer:4000000,...opts});assert.ifError(r.error);assert.equal(r.status,0,String(r.stderr).slice(-800));return r;};
let db,browser,restoredDB;
try{
 // No existing ERP database is opened. Public letterhead identity is used
 // only to exercise the approved artwork, not real customer/transaction data.
 const seed=JSON.parse(readFileSync(join(root,'seed/empty-company.json'),'utf8'));
 State.commit(erpDir,seed,{rev:0},user,'Synthetic PDF archive fixture',{strict:true});
 db=new DatabaseSync(join(erpDir,'zatca-fiscal.sqlite'));const store=new Store.FiscalStore(sqliteAdapter(db));
 store.registerUnit({environment:env,egsId:egs,serial:'Synthetic test document unit'},actor);
 const party={name:'شركة سمو الأوائل للمقاولات العامة',vatNo:'314858206100003',idScheme:'CRN',idNumber:'7007623759',street:'شارع الأمير فهد',building:'7681',postal:'34425',district:'الخبر الشمالية',city:'الخبر',region:'المنطقة الشرقية',country:'SA'};
 const buyer={...party,name:'شركة عميل تجريبي غير حقيقي',vatNo:'300000000000013',idNumber:'1234567890',street:'Synthetic buyer street',building:'1234',district:'Synthetic district'};
 const source={businessNumber:'SYNTHETIC-LOCAL-PDFA-001',documentType:'388',flags:{thirdParty:false,nominal:false,exported:false,summary:false,selfBilled:false},seller:party,buyer,supplyDate:'2026-12-28',paymentMeans:'30',financial:{lines:[{description:'Synthetic equipment rental / تأجير تجريبي',unitCode:'HUR',quantity:'100',unitPrice:'850',category:'S',rate:'15'}]},storedTotals:{net:'85000.00',vat:'12750.00',total:'97750.00'}};
 const issue=localIssuer(store,schemas),created=await issue({environment:env,egsId:egs,businessId:'synthetic-pdf-fixture',snapshot:source},actor);
 const flow=new lifecycle.LocalFiscalLifecycle(store,{canonicalHash:invoiceHash,isolatedTest:true});
 flow.queue(env,created.id,actor);const claimed=flow.claim(env,created.id,actor),d=store.db.one('SELECT * FROM zatca_documents WHERE id=?',created.id);
 const original=bytes(d.submitted_xml).toString('utf8'),when=new Date(d.issue_date+'T'+d.issue_time+(d.issue_time.endsWith('Z')?'':'+03:00')).toISOString().replace('.000Z','Z');
 const vals=[party.name,party.vatNo,when,'97750.00','12750.00',Buffer.from(d.invoice_hash,'base64'),Buffer.from('SYNTHETIC SIGNATURE ONLY'),Buffer.from('SYNTHETIC PUBLIC KEY ONLY')];
 const qr=Buffer.concat(vals.map((x,i)=>{const b=Buffer.from(x);return Buffer.concat([Buffer.from([i+1,b.length]),b]);})).toString('base64');
 const stamp='<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignatureValue>c3ludGhldGlj</ds:SignatureValue></ds:Signature></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>';
 const ref='<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">'+qr+'</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>';
 const cleared=Buffer.from(original.replace('<cbc:ProfileID>',stamp+'<cbc:ProfileID>').replace('<cac:AccountingSupplierParty>',ref+'<cac:AccountingSupplierParty>'));
 flow.finish(env,created.id,claimed.attemptId,{testOnly:true,outcome:'CLEARED',code:'SYNTHETIC_ONLY',mockAuthorityConfirmed:true,clearedXml:cleared},actor);
 // Render approved layout outside the operational data store. Explicitly
 // marked a synthetic draft; this model is not a fiscal print API response.
 run(process.execPath,[join(root,'tools/build-single.js')]);
 browser=await chromium.launch({headless:true,executablePath:chrome,args:['--no-sandbox','--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
 const page=await browser.newPage(),output=await browser.newPage();
 await page.goto(pathToFileURL(join(root,'dist/ERP_single.html')).href);
 const html=await page.evaluate(({source,qr,d})=>{
  const model=SumouInvoicePrint.adapt({irn:source.businessNumber,subtype:'standard',issueDate:d.issue_date,issueTime:d.issue_time,seller:{vatNo:source.seller.vatNo},buyer:{name:source.buyer.name,nameAr:source.buyer.name,vat:source.buyer.vatNo,city:'الخبر'},qr,lines:[{unit:'HR',desc:'Synthetic equipment rental',descAr:'تأجير تجريبي',qty:100,price:850,net:85000,vat:12750,total:97750,cat:'S'}],net:85000,vat:12750,total:97750,
   draft:{titleEn:'SYNTHETIC DRAFT',titleAr:'مسودة تجريبية',noticeEn:'NOT CLEARED – NOT A TAX INVOICE – TEST ONLY',noticeAr:'مسودة – غير معتمدة – ليست فاتورة ضريبية',watermark:'TEST ONLY'}});
  if(!model)throw Error('Approved template unavailable');
  return SumouInvoicePrint.html(model);
 },{source,qr,d:{issue_date:d.issue_date,issue_time:d.issue_time}});
 await output.setContent(html);
 assert.equal(await output.locator('.inv-page').count(),1);
 assert.equal(await output.locator('.inv-bg').count(),1);
 assert.equal(await output.locator('.inv-bg').evaluate(x=>x.naturalWidth),2382);
 assert.match(await output.locator('.inv-notice').innerText(),/NOT CLEARED/);
 assert.match(await output.locator('.inv-totals .due').innerText(),/97,750.00/);
 assert.equal(await output.locator('.inv-qr svg').count(),1);
 const sourcePdf=join(dir,'synthetic-renderer.pdf');await output.pdf({path:sourcePdf,preferCSSPageSize:true,printBackground:true});
 // Debit note remains a distinct internal draft: archive conformance is
 // checked separately, never treated as the local cleared artifact or delivery.
 const debitSnapshot={...source,businessNumber:'SYNTHETIC-LOCAL-DEBIT-DRAFT',documentType:'383',originalNumber:source.businessNumber,correctionReason:'Synthetic debit correction',financial:{lines:[{description:'Synthetic debit adjustment',unitCode:'EA',quantity:'10',unitPrice:'100',category:'S',rate:'15'}]},storedTotals:{net:'1000.00',vat:'150.00',total:'1150.00'}};
 const debitXML=builder.generate(debitSnapshot,{uuid:'12345678-1234-4234-8234-000000000099',icv:d.icv+1,pih:d.invoice_hash,issueDate:d.issue_date,issueTime:d.issue_time}).xml;
 const debitHtml=await page.evaluate(({debitSnapshot,source,d})=>SumouInvoicePrint.debitNoteDraft({documentType:'383',draft:true,irn:debitSnapshot.businessNumber,origIrn:source.businessNumber,issueDate:d.issue_date,issueTime:d.issue_time,seller:{vatNo:source.seller.vatNo},buyer:{name:source.buyer.name,nameAr:source.buyer.name},reason:debitSnapshot.correctionReason,lines:[{desc:'Synthetic debit adjustment',descAr:'تصحيح مدين تجريبي',unit:'EA',qty:10,price:100,net:1000,vat:150,cat:'S'}],net:1000,vat:150,total:1150},{irn:source.businessNumber,issueDate:d.issue_date}),{debitSnapshot,source,d:{issue_date:d.issue_date,issue_time:d.issue_time}});
 await output.setContent(debitHtml);
 assert.equal(await output.locator('.inv-title h1').innerText(),'DRAFT DEBIT NOTE');
 assert.match(await output.locator('.inv-notice').innerText(),/NOT CLEARED/);assert.equal(await output.locator('.inv-qr svg,.inv-print button').count(),0);
 assert.match(await output.locator('.inv-totals .due').innerText(),/1,150.00/);
 const debitPdf=join(dir,'debit-draft.pdf'),debitXMLPath=join(dir,'debit-draft.xml'),debitOut=join(dir,'debit-draft-pdfa.pdf');
 writeFileSync(debitXMLPath,debitXML);await output.pdf({path:debitPdf,preferCSSPageSize:true,printBackground:true});
 await browser.close();browser=null;
 const debitResult=JSON.parse(run(python,[join(root,'tools/zatca/pdfa_archive_candidate.py'),'--synthetic-only','--pdf',debitPdf,'--xml',debitXMLPath,'--sha256',digest(Buffer.from(debitXML)),'--pages','1','--verapdf',verapdf,'--output',debitOut],{env:{...process.env,PYTHONPATH:pythonPath}}).stdout);
 assert.equal(debitResult.failedChecks,0);assert.equal(debitResult.xmlSha256,digest(Buffer.from(debitXML)));assert.equal(debitResult.profile,'PDF/A-3b validation profile');
 console.log('PASS actual 383 INTERNAL DRAFT PDF/A-3b; approved note layout, 1150 SAR, embedded XML exact; intentionally no QR or customer delivery.');
 console.log(JSON.stringify({kind:'383_INTERNAL_DRAFT',pdfSha256:debitResult.pdfSha256,xmlSha256:debitResult.xmlSha256,pages:debitResult.pages,passedChecks:debitResult.passedChecks,failedChecks:debitResult.failedChecks}));
 const opts={isolatedTest:true,who:actor,sourcePdf,pages:1,python,pythonPath,verapdf};
 const count=()=>store.db.one('SELECT COUNT(*) AS n FROM zatca_submission_attempts').n;
 const counter=store.sequence(env,egs),n=count(),stateInitial=store.db.one('SELECT status,artifact_state,accounting_state FROM zatca_document_state WHERE document_id=?',created.id);
 assert.throws(()=>archiveLocal(store,env,created.id,{...opts,pages:2}),/Local PDF validation failed/);
 assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_local_pdf_attempts WHERE outcome=\'FAILED\'').n,1);
 assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_local_pdf_parts').n,0);
 assert.throws(()=>archiveLocal(store,env,created.id,{...opts,failInsideCommit:true}),/Injected isolated PDF transaction failure/);
 assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_local_pdf_attempts').n,1);
 assert.equal(store.db.one('SELECT COUNT(*) AS n FROM zatca_local_pdf_parts').n,0);
 const result=archiveLocal(store,env,created.id,opts);assert.equal(result.status,'LOCAL_PDFA3_VERIFIED_NOT_DELIVERABLE');
 assert.equal(result.xmlSha256,digest(cleared));assert.equal(result.failedChecks,0);assert.equal(result.officialClearanceVerified,false);
 const parts=store.db.rows('SELECT * FROM zatca_local_pdf_parts ORDER BY part_number');
 assert.ok(parts.length>1);assert.equal(result.partCount,parts.length);
 const pdf=Buffer.concat(parts.map(x=>bytes(x.bytes)));assert.equal(digest(pdf),result.pdfSha256);
 assert.throws(()=>store.db.exec('UPDATE zatca_local_pdf_parts SET integrity_hash=? WHERE part_number=1','0'.repeat(64)),/Immutable local PDF part/);
 const calls=await Promise.all(Array.from({length:100},()=>Promise.resolve().then(()=>archiveLocal(store,env,created.id,opts))));
 assert.ok(calls.every(x=>x.idempotent&&x.pdfSha256===result.pdfSha256));
 assert.equal(store.db.one("SELECT COUNT(*) AS n FROM zatca_local_pdf_attempts WHERE outcome='VERIFIED_LOCAL'").n,1);
 assert.deepEqual(store.db.one('SELECT status,artifact_state,accounting_state FROM zatca_document_state WHERE document_id=?',created.id),stateInitial);
 assert.equal(count(),n);assert.deepEqual(store.sequence(env,egs),counter);
 assert.throws(()=>store.customerArtifact(env,created.id,'PDF_A3'),/Customer delivery disabled/);
 assert.equal(store.db.one("SELECT COUNT(*) AS n FROM zatca_document_artifacts WHERE kind='PDF_A3'").n,0);
 assert.throws(()=>store.db.exec("INSERT INTO zatca_document_artifacts VALUES(?,?,?,?,?,?)",'forged-pdf',created.id,'PDF_A3',pdf,digest(pdf),new Date().toISOString()),/Official PDF artifact remains disabled/);
 // Independent decode of the exact archived PDF and human-readable values.
 const archived=join(dir,'archived.pdf');writeFileSync(archived,pdf);
 run('pdftoppm',['-f','1','-l','1','-r','180','-png',archived,join(dir,'rendered')]);
 const decoder="from PIL import Image\nimport zxingcpp,sys\na=zxingcpp.read_barcodes(Image.open(sys.argv[1])); print(len(a)); print(a[0].text if a else '')";
 const image=join(dir,'rendered-1.png');
 const decoded=run(python,['-c',decoder,image],{env:{...process.env,PYTHONPATH:pythonPath}}).stdout.trim().split('\n');assert.deepEqual(decoded,['1',qr]);
 const txt=run('pdftotext',[archived,'-']).stdout;assert.match(txt,/97,750\.00/);assert.match(txt,/NOT CLEARED/);
 const checkOptions={isolatedTest:true,canonicalHash:invoiceHash},current=Recovery.checkpoint(store,State.loadState(erpDir),checkOptions);
 assert.equal(current.tableDigests.zatca_local_pdf_attempts.count,2);assert.equal(current.tableDigests.zatca_local_pdf_parts.count,parts.length);
 const key=randomBytes(32),file=join(dir,'backup.enc'),exported=await exportBackup({store,db,erpDirectory:erpDir,output:file,key,options:checkOptions});assert.equal(exported.anchor,current.anchor);
 const dest=join(dir,'restored');const restored=restoreBackup({file,destination:dest,trustedAnchor:current.anchor,key,options:checkOptions});
 assert.equal(restored.anchor,current.anchor);
 restoredDB=new DatabaseSync(join(dest,'zatca-fiscal.sqlite'));const restoredStore=new Store.FiscalStore(sqliteAdapter(restoredDB));
 const copy=Buffer.concat(restoredStore.db.rows('SELECT bytes FROM zatca_local_pdf_parts ORDER BY part_number').map(x=>bytes(x.bytes)));assert.deepEqual(copy,pdf);
 restoredDB.exec('DROP TRIGGER zatca_local_pdf_parts_no_update');restoredDB.prepare('UPDATE zatca_local_pdf_parts SET bytes=? WHERE part_number=1').run(Buffer.from('tamper'));
 assert.throws(()=>Recovery.checkpoint(restoredStore,State.loadState(dest),checkOptions),/Local PDF part integrity differs/);
 console.log('PASS actual approved draft-rendered PDF/A-3b, exact XML digest, decoded QR, 100 idempotent retries, failed-generation/atomic rollback, chunked recovery and tamper denial; no resubmission or delivery.');
 console.log(JSON.stringify({pages:result.pages,parts:result.partCount,bytes:result.byteCount,pdfSha256:result.pdfSha256,xmlSha256:result.xmlSha256,profile:result.profile,passedChecks:result.passedChecks,failedChecks:result.failedChecks}));
}finally{if(browser)await browser.close();restoredDB?.close();db?.close();rmSync(dir,{recursive:true,force:true});}
