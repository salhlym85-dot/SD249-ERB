/* Isolated application recovery: real SQLite, actual browser report functions,
 * no deployment, credentials, signing service, or company data. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {generateKeyPairSync,randomBytes,randomUUID,publicEncrypt,createHash,constants} from 'node:crypto';
import {harness,assetsFor} from './free-sqlite-adapter.mjs';
import Capture from '../server/monthly-backup-capture.js';
import Verify from '../server/monthly-backup-verify.js';
import {recoverMonthlyRuntime} from '../server/monthly-backup-runtime-recovery.mjs';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const pub=new URL('../public',import.meta.url).pathname,source=harness(':memory:',pub,'synthetic-isolated-runtime-recovery-only'),sql=source.storage.db,store=source.engine.store;
Object.defineProperty(source.storage.sql,'databaseSize',{get:()=>sql.prepare('PRAGMA page_count').get().page_count*sql.prepare('PRAGMA page_size').get().page_size});
const sha=b=>createHash('sha256').update(b).digest('hex');
async function api(surface,route,method='GET',body,cookie){
 const r=await surface.fetch(new Request('https://isolated.erp.test/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}));
 return {status:r.status,body:await r.json().catch(()=>null),cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
async function browserPage(browser,surface,cookie,host){
 const origin='https://'+host,context=await browser.newContext({baseURL:origin,viewport:{width:1440,height:1000},locale:'ar-SA',serviceWorkers:'block'});
 const [name,value]=cookie.split('=');
 await context.addCookies([{name,value,url:origin,httpOnly:true,secure:true,sameSite:'Strict'}]);
 await context.route('**/*',async route=>{
  const rq=route.request(),url=new URL(rq.url());if(url.origin!==origin)return route.abort();
  try{
   const method=rq.method(),r=await surface.fetch(new Request(rq.url(),{method,headers:await rq.allHeaders(),...(['GET','HEAD'].includes(method)?{}:{body:rq.postDataBuffer()||Buffer.alloc(0)})}));
   const headers=Object.fromEntries(r.headers);await route.fulfill({status:r.status,headers,body:Buffer.from(await r.arrayBuffer())});
  }catch{await route.abort();}
 });
 if(typeof context.routeWebSocket==='function')await context.routeWebSocket('**/*',ws=>ws.close());
 /* The sample books are 2025 (closed) and 2026 (current), so the page clock stays in December 2026. */
 await context.clock.install({time:new Date('2026-12-15T09:00:00Z')});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.dismiss());
 await page.goto('/');await page.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof rptData==='function',{timeout:60000});
 return {page,context,errors};
}
async function reports(page){
 return page.evaluate(async()=>{
  const opt=(from,to)=>({from,to,journals:(S.journals||[]).map(x=>x.code),target:'posted',display:'all',ib:true,accs:[],partners:[]});
  const reportKinds=['tb','is','bs','gl','ar','ap','vat'];
  const html=(from,to)=>reportKinds.map(kind=>{const d=rptData(kind,opt(from,to));return [kind,rptTable(d.H,d.rows,d.nums),d.foot]});
  const get=()=>({rendered:html('2025-01-01','2026-12-31'),vatPrint:ERPReturnForm.html(ERPReturnForm.model('2025-01-01','2026-12-31',{})),data:['tb','is','bs','gl','ar','ap','vat'].map(k=>[k,rptData(k,opt('2025-01-01','2026-12-31'))]),current:['tb','is','bs','gl','ar','ap','vat'].map(k=>[k,rptData(k,opt('2026-01-01','2026-12-31'))]),vat:ERPReturnForm.model('2025-01-01','2026-12-31',{}),customer:soaData('cust','C','2025-01-01','2026-12-31'),vendor:soaData('sup','V','2025-01-01','2026-12-31'),customerLedger:foPartyLedgerBalance('cust','C','2026-12-31'),vendorLedger:foPartyLedgerBalance('sup','V','2026-12-31'),invoiceTotals:S.invoices.map(i=>[i.id,i.total,i.paidTrade]),billTotals:S.bills.map(i=>[i.id,i.total,i.paid]),journalCount:S.journal.length,reportSettings:S.settings?.vatLedger});
  const live=get();await yaOpen(2025);
  if(!window.__yearView)throw Error('Archived-year report view failed.');
  const history=get(),period2025=['tb','is','gl','ar','ap','vat'].map(k=>[k,rptData(k,opt('2025-01-01','2025-12-31'))]);
  const rtl=ERPText.direction;yaClose();
  return {live,history,period2025,rtl};
 });
}
let browser,recovered,operational,sourceView,recoveredView;
try{
 const setup=await api(source,'setup','POST',{username:'admin',name:'Synthetic administrator',password:'Synthetic-recovery-proof-2026!',setupToken:'synthetic-isolated-runtime-recovery-only'});assert.equal(setup.status,200);const admin=setup.cookie;
 const seed=JSON.parse(readFileSync(new URL('../seed/empty-company.json',import.meta.url),'utf8'));
 seed.fyStart='2025-01-01';seed.company={...seed.company,nameEn:'Synthetic recovery company',nameAr:'شركة اختبار الاستعادة',vatNo:'300000000000003',crn:'1010000000',city:'Al Khobar',street:'Synthetic address',postal:'34425'};
 seed.customers=[{id:'C',name:'Synthetic customer',terms:30}];seed.suppliers=[{id:'V',name:'Synthetic vendor',terms:30,vatNo:'300000000000013'}];
 seed.settings={...seed.settings,g1:{allowDirectInvoice:true,allowDirectBill:true,deliveredOnly:false,receivedOnly:false,billFileRequired:false},vatLedger:{input:['1439'],output:['2413']}};
 assert.equal((await api(source,'data','PUT',{baseRev:0,data:seed},admin)).status,200);
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 sourceView=await browserPage(browser,source,admin,'source.erp.test');
 const ids=await sourceView.page.evaluate(async()=>{
  const flush=async()=>{save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},30);});if(ERPCloud.state.conflict)throw Error('Synthetic save conflict');};
  const bank=bankJournals()[0].code,line=(price,desc)=>[{desc,account:'4100',cat:'S',qty:1,price}];
  const old=createInvoice({direct:true,customerId:'C',date:'2025-03-10',lines:line(1000,'Archived paid sale')});await flush();recordPartnerPayment('in',{partnerId:'C',date:'2025-03-20',amount:old.total,journal:bank,['al_'+old.id]:old.total});await flush();
  const bill=createBill({direct:true,supplierId:'V',date:'2025-04-01',supplierInvNo:'BILL-OLD',lines:[{desc:'Archived paid purchase',account:'5200',cat:'S',qty:1,price:100}]});await flush();recordPartnerPayment('out',{partnerId:'V',date:'2025-04-15',amount:bill.total,journal:bank,['al_'+bill.id]:bill.total});await flush();
  const inv=createInvoice({direct:true,customerId:'C',date:'2026-11-01',lines:[{desc:'Current fractional line',account:'4100',cat:'S',qty:2.5,price:400}]});await flush();recordPartnerPayment('in',{partnerId:'C',date:'2026-11-10',amount:300,journal:bank,['al_'+inv.id]:300});await flush();
  const liveBill=createBill({direct:true,supplierId:'V',date:'2026-11-02',supplierInvNo:'BILL-LIVE',lines:[{desc:'Current purchase',account:'5200',cat:'S',qty:1,price:200}]});await flush();
  const cn=createInvoice({direct:true,customerId:'C',date:'2026-10-10',lines:line(100,'Corrected sale')});await flush();createCreditNote(cn.id,'Synthetic correction');await flush();
  post('2026-12-01','Synthetic bank expense',[{account:'5200',debit:50},{account:'1000',credit:50}],'JE');await flush();
  S.settings={...S.settings,lockDate:'2025-12-31'};await flush();
  return {old:old.id,inv:inv.id,liveBill:liveBill.id};
 });
 let revision=store.current().meta.rev;
 const pdf=readFileSync(new URL('./fixtures/files/timesheet.pdf',import.meta.url)),digest=sha(pdf);
 sql.prepare('INSERT INTO file_store VALUES (?,?,?,?)').run(digest,pdf.length,'application/pdf',Date.now());sql.prepare('INSERT INTO file_parts VALUES (?,?,?)').run(digest,0,pdf);
 const attachedOld=await api(source,'data','PATCH',{baseRev:revision,changes:{invAttachments:[{id:'attachment-old',invId:ids.old,name:'archived-evidence.pdf',mime:'application/pdf',size:pdf.length,digest,slot:'timesheet'}]},remove:[]},admin);
 assert.equal(attachedOld.status,200,JSON.stringify(attachedOld.body));revision=attachedOld.body.rev;
 const archived=await api(source,'years/2025/archive','POST',{baseRev:revision},admin);assert.equal(archived.status,200,JSON.stringify(archived.body));revision=archived.body.rev;
 // Give one archived and one live document independent stored PDF evidence
 // through actual file-storage metadata, and verify exact bytes in recovery.
 const saved=await api(source,'data','PATCH',{baseRev:revision,changes:{invAttachments:[{id:'attachment-live',invId:ids.inv,name:'evidence.pdf',mime:'application/pdf',size:pdf.length,digest,slot:'timesheet'}]},remove:[]},admin);assert.equal(saved.status,200,JSON.stringify(saved.body));revision=saved.body.rev;
 assert.equal((await api(source,'requests','GET',undefined,admin)).status,200);
 const at=new Date().toISOString();
 sql.prepare('INSERT INTO req_forms(owner,officer,status,payload,signature) VALUES (?,?,?,?,?)').run('admin','admin','pending',JSON.stringify({kind:'Service',detail:'Synthetic recovery approval',events:[{at}]}),'synthetic-signature');
 sql.prepare('INSERT INTO req_signatures VALUES (?,?,?,?)').run('sig-1','admin','synthetic-image',1);
 sql.prepare('INSERT INTO req_files VALUES (?,?)').run(1,'synthetic-approval-file');
 sql.prepare('INSERT INTO disc_groups VALUES (?,?,?,?,?,?,?)').run('group-1','Synthetic discussion','','admin',at,0,1);
 sql.prepare('INSERT INTO disc_members VALUES (?,?,?,?,?,?,?)').run('group-1','admin',1,1,1,1,0);
 sql.prepare('INSERT INTO disc_messages(groupId,author,authorName,body,createdAt,nonce) VALUES (?,?,?,?,?,?)').run('group-1','admin','Synthetic administrator','Synthetic message evidence',at,'nonce-1');
 sql.prepare('INSERT INTO disc_files VALUES (?,?,?,?,?,?)').run('disc-file',1,'attachment.pdf','application/pdf',pdf.length,pdf.toString('base64'));
 sql.prepare('INSERT INTO doc_events VALUES (?,?,?,?,?)').run('evt-1',at,'invoices',ids.inv,JSON.stringify({id:'evt-1',synthetic:true}));
 store.zatca.registerUnit({environment:'sandbox',egsId:'proof-unit',serial:'SYNTHETIC-PROOF'},'admin');const seq=store.zatca.sequence('sandbox','proof-unit'),xml='<Invoice>synthetic only, no official clearance</Invoice>',local=new Date(Date.parse(at)+10800000).toISOString();
 const fiscal=store.zatca.commitGenerated({environment:'sandbox',egsId:'proof-unit',businessId:'synthetic-fiscal-proof',businessNumber:'SYNTHETIC-FISCAL-PROOF',documentType:'388',uuid:randomUUID(),expectedCounter:seq.icv,pih:seq.pih,invoiceHash:createHash('sha256').update(xml+seq.pih).digest('base64'),issuedAt:at,issueDate:local.slice(0,10),issueTime:local.slice(11,19),snapshot:{testOnly:true,businessId:'synthetic-fiscal-proof'},xml,validations:[{validator:'synthetic-only',status:'PASS'}]},'admin');
 const response=Buffer.from(JSON.stringify({fixtureOnly:true,officialClearanceVerified:false}));
 sql.prepare('INSERT INTO zatca_document_artifacts VALUES (?,?,?,?,?,?)').run('artifact-proof',fiscal.id,'OFFICIAL_RESPONSE',response,sha(response),at);
 const company=store.one('SELECT company_id FROM zatca_egs_units WHERE egs_id=?','proof-unit').company_id;
 sql.prepare('INSERT INTO zatca_certificates VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run('synthetic-cert',company,'sandbox','proof-unit','COMPLIANCE','synthetic-fingerprint','NEVER_EXPORT_KEY','NEVER_EXPORT_CREDENTIAL',at,at,'LOCAL_TEST_ONLY',at);
 await sourceView.context.close();sourceView=await browserPage(browser,source,admin,'source.erp.test');
 const expected=await reports(sourceView.page);
 await sourceView.page.evaluate(()=>ERPText.set('en'));
 const expectedEn=await reports(sourceView.page);
 assert.ok(expected.history.journalCount>expected.live.journalCount,'actual historical view expands archived rows');
 assert.ok(expected.history.invoiceTotals.length>expected.live.invoiceTotals.length);
 assert.equal(expected.live.customerLedger,850);assert.equal(expected.live.vendorLedger,230);
 assert.equal(expected.history.vat.docNet,255);assert.equal(expected.history.vat.difference,0);assert.equal(expected.history.vat.rows[1][2],300);assert.equal(expected.history.vat.rows[7][2],45);
 assert.equal(expected.history.customerLedger,850);assert.equal(expected.history.vendorLedger,230);assert.equal(expected.rtl,'rtl');
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072}),key=randomBytes(32),month='2026-12';
 const packageResult=Capture.capture(store,month,{now:Capture.monthEnd(month),key,wrappedKey:publicEncrypt({key:publicKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key).toString('base64'),keyFingerprint:sha(publicKey.export({type:'spki',format:'der'}))});
 const m=packageResult.manifest,bytes=Buffer.from(JSON.stringify(m)),readPart=i=>Buffer.from(store.one('SELECT value FROM monthly_backup_parts WHERE month=? AND idx=?',month,i).value),readPinned=i=>Verify.sealPinned(key,m,m.pins[i-1],Capture.readPin(store,month,i));
 assert.throws(()=>recoverMonthlyRuntime(bytes,{expectedHash:packageResult.manifestHash,privateKey,readPart,readPinned},{assets:assetsFor(pub)}),/Explicit isolated/);
 assert.throws(()=>recoverMonthlyRuntime(bytes,{expectedHash:'0'.repeat(64),privateKey,readPart,readPinned},{assets:assetsFor(pub),isolatedReadOnly:true}),/MANIFEST_ANCHOR_MISMATCH/);
 recovered=recoverMonthlyRuntime(bytes,{expectedHash:packageResult.manifestHash,privateKey,readPart,readPinned},{assets:assetsFor(pub),isolatedReadOnly:true});
 assert.deepEqual(recovered.result.tableCounts,m.counts);assert.equal(recovered.result.sqliteIntegrity,'PASS');assert.equal(recovered.result.productionEnabled,false);assert.equal(recovered.result.credentialResetRequired,true);
 assert.equal((await api(recovered,'data','GET',undefined,admin)).status,401,'original session is not restored');
 assert.equal((await api(recovered,'data','PATCH',{baseRev:revision,changes:{customers:[]}},recovered.reviewCookie)).status,403,'isolated reviewer cannot mutate');
 assert.equal((await api(recovered,'years/2025/restore','POST',{baseRev:revision},recovered.reviewCookie)).status,403);
 assert.equal((await api(recovered,'zatca/onboarding/profile','POST',{},recovered.reviewCookie)).status,403);
 const data=await api(recovered,'data','GET',undefined,recovered.reviewCookie);assert.equal(data.body.rev,revision);assert.deepEqual(data.body.data,store.current().data);
 const fiscalStatus=await api(recovered,'zatca/status','GET',undefined,recovered.reviewCookie);assert.equal(fiscalStatus.status,200);assert.equal(fiscalStatus.body.productionEnabled,false);assert.equal(fiscalStatus.body.environments.find(x=>x.environment==='sandbox').documentCount,1);assert.equal(fiscalStatus.body.environments.find(x=>x.environment==='sandbox').certificateCount,0);
 const file=await recovered.fetch(new Request('https://isolated.erp.test/api/files/item/attachment-live',{headers:{Cookie:recovered.reviewCookie}}));assert.equal(file.status,200);assert.deepEqual(Buffer.from(await file.arrayBuffer()),pdf);
 const archivedFile=await recovered.fetch(new Request('https://isolated.erp.test/api/files/item/attachment-old',{headers:{Cookie:recovered.reviewCookie}}));assert.equal(archivedFile.status,200);assert.deepEqual(Buffer.from(await archivedFile.arrayBuffer()),pdf);
 const users=await api(recovered,'users','GET',undefined,recovered.reviewCookie);assert.equal(users.status,200);const originalUser=users.body.users.find(u=>u.username==='admin');assert.equal(originalUser.role,'admin');assert.equal(originalUser.disabled,true);assert.ok(!('pw'in originalUser));
 const reqSummary=await api(recovered,'requests?summary=1','GET',undefined,recovered.reviewCookie);assert.equal(reqSummary.status,200,JSON.stringify(reqSummary.body));assert.ok(reqSummary.body.visibleCount>=1);
 recoveredView=await browserPage(browser,recovered,recovered.reviewCookie,'recovered.erp.test');
 const actual=await reports(recoveredView.page);assert.deepEqual(actual,expected);
 await recoveredView.page.evaluate(()=>ERPText.set('en'));const actualEn=await reports(recoveredView.page);assert.deepEqual(actualEn,expectedEn);assert.equal(actualEn.rtl,'ltr');
 console.log('PASS recovered actual ERP browser outputs byte-for-byte equal: 7 report models for live and archived views, 6 archived-only models, rendered Arabic/English HTML report tables and VAT return print HTML, customer/vendor statements and ledger balances, invoice/bill totals, exact live and archived linked files');
 console.log('PASS complete trusted SQLite schema, all business row digests, foreign-key and integrity checks; old credentials disabled, fiscal document sequence/history retained and certificate vault absent; writes and fiscal operations refused');
 assert.equal(store.current().meta.rev,revision);assert.equal((await api(recovered,'data','GET',undefined,recovered.reviewCookie)).body.rev,revision);
 assert.equal(Verify.verify(bytes,{expectedHash:packageResult.manifestHash,privateKey,readPart,readPinned}).status,'ENCRYPTED_CONTENT_VERIFIED');
 assert.equal(sourceView.errors.length,0,JSON.stringify(sourceView.errors));assert.equal(recoveredView.errors.length,0,JSON.stringify(recoveredView.errors));
 console.log('PASS no browser page errors, unchanged original and recovered revisions, no live restore/network/activation');
 assert.throws(()=>recoverMonthlyRuntime(bytes,{expectedHash:packageResult.manifestHash,privateKey,readPart,readPinned},{assets:assetsFor(pub),isolatedReadOnly:true,syntheticOperationalProbe:true}),/restricted to isolated synthetic test/);
 process.env.NODE_ENV='test';
 operational=recoverMonthlyRuntime(bytes,{expectedHash:packageResult.manifestHash,privateKey,readPart,readPinned},{assets:assetsFor(pub),isolatedReadOnly:true,syntheticOperationalProbe:true});
 const probe=await operational.proveSyntheticPosting({username:'admin',oldPassword:'Synthetic-recovery-proof-2026!',newPassword:'Synthetic replacement '+randomBytes(16).toString('hex'),date:'2026-12-20'});
 assert.equal(probe.status,'SYNTHETIC_ORDINARY_POSTING_RESUMED');assert.equal(probe.fromRevision,revision);assert.equal(probe.toRevision,revision+1);assert.equal(probe.fiscalHistoryUnchanged,true);assert.equal(probe.duplicateStaleRetryDenied,true);
 const operationalUsers=await api(operational,'users','GET',undefined,operational.reviewCookie);assert.equal(operationalUsers.body.users.find(u=>u.username==='admin').disabled,true);
 assert.equal((await api(operational,'data','PATCH',{baseRev:revision+1,changes:{customers:[]}},operational.reviewCookie)).status,403,'isolated external route stays read-only after one-shot probe');
 assert.equal(store.current().meta.rev,revision);assert.equal((await api(recovered,'data','GET',undefined,recovered.reviewCookie)).body.rev,revision);
 console.log('PASS separate synthetic operational clone: old credential denied, newly reset administrator accepted, balanced SAR25 journal posts exactly once, monotonic revision, unchanged fiscal sequence/docs/artifacts, original copy unchanged; account re-disabled, HTTP writes remain blocked');
}finally{await browser?.close();operational?.close();recovered?.close();source.close();}
