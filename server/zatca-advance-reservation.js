'use strict';
// Durable unissued local advance reservations. This is NOT a 386 document,
// recognition posting, authority clearance or an input to localIssuer.
const {COMPANY}=require('./zatca-store');
const Receipt=require('./zatca-posting-receipt');
const Source=require('./zatca-advance-source');
const {rounded,money}=require('./zatca-money');
const MODE='LOCAL_TEST_ONLY',MAX=BigInt(Number.MAX_SAFE_INTEGER);
const fail=(message,code=409)=>{throw Object.assign(Error(message),{code,rule:'UNISSUED_ADVANCE_RESERVATION'});};
const flags=Object.freeze({officialClearanceVerified:false,transmissionEnabled:false,postingEnabled:false,sequenceConsumed:false});
const now=()=>new Date().toISOString();
const envOK=e=>['sandbox','simulation'].includes(e);
const safe=v=>{if(typeof v!=='bigint'||v<0n||v>MAX)fail('Advance amount exceeds exact safe integer range');return Number(v);};
const cent=(v,f)=>{const n=Source.cents(v,f);safe(n);return n;};
const tax=(net,rate)=>rounded({n:net*rate,d:10000n},0);
const sum=(rows,key)=>rows.reduce((n,a)=>{const v=n+BigInt(a[key]);safe(v);return v;},0n);
const sourceId=(env,receiptId)=>'ADV-SRC-'+Receipt.hash({company:COMPANY,env,receiptId});
const reservationId=(env,requestId)=>'ADV-RES-'+Receipt.hash({company:COMPANY,env,requestId});
const key=(v,label)=>{if(typeof v!=='string'||!v.trim()||v.length>200||v!==v.trim()||/[\x00-\x1f\x7f]/.test(v))fail('Valid '+label+' required',400);return v;};
const reason=v=>{if(typeof v!=='string'||!v.normalize('NFC').trim()||v.length>200||/[\x00-\x1f\x7f]/.test(v))fail('Explicit cancellation reason required',400);return v.normalize('NFC').trim();};
const allowed=(o,fields)=>{if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).some(k=>!fields.includes(k)))fail('Only unissued advance planning fields are accepted',400);};
const bodyHash=o=>Receipt.hash(o);
function authorize(env,actor,auth,user){if(process.env.NODE_ENV!=='test'||auth?.isolatedTest!==true||!envOK(env)||typeof actor!=='string'||!actor||user?.role!=='admin'||user.username!==actor)fail('Isolated administrator advance planning only; live posting disabled',403);}
function readSource(row){
 if(!row||row.company_id!==COMPANY||!envOK(row.environment)||row.mode!==MODE)fail('Unissued advance source scope differs');
 const s=JSON.parse(row.source_json);
 if(bodyHash(s)!==row.source_hash||row.id!==sourceId(row.environment,s.receiptId)||s.receiptId!==row.receipt_id||s.receiptJournalId!==row.receipt_journal_id||s.draftId!==row.draft_id||s.sourceRevision!==row.source_revision||row.net_cents!==safe(cent(s.net))||row.vat_cents!==safe(cent(s.vat))||row.gross_cents!==safe(cent(s.gross))||row.rate_bp!==safe(cent(s.rate))||cent(s.net)+cent(s.vat)!==cent(s.gross)||cent(s.vat)!==tax(cent(s.net),cent(s.rate)))fail('Unissued advance source integrity differs');
 return s;
}
function sourcesForDraft(db,env,draftId){return db.rows('SELECT s.* FROM zatca_advance_sources s LEFT JOIN zatca_advance_source_cancellations c ON c.source_id=s.id WHERE s.company_id=? AND s.environment=? AND s.draft_id=? AND c.source_id IS NULL ORDER BY s.id',COMPANY,env,draftId);}
function activeForDraft(db,env,draftId){return db.rows('SELECT r.* FROM zatca_advance_reservations r LEFT JOIN zatca_advance_reservation_cancellations c ON c.reservation_id=r.id WHERE r.company_id=? AND r.environment=? AND r.draft_id=? AND c.reservation_id IS NULL ORDER BY r.id',COMPANY,env,draftId);}
function ensureRevision(erp,expected){if(!erp?.data||!Number.isSafeInteger(expected)||expected!==erp.meta?.rev||expected<1)fail('Saved ERP revision changed; review advance evidence again');}
function assertCurrent(erp,s){return Source.revalidateSource(erp,s);}
function registerInside(store,env,input,actor,erp){
 allowed(input,['draftId','receiptId','classification','taxable','vat','expectedRevision']);key(input.draftId,'saved draft identifier');key(input.receiptId,'receipt identifier');
 const {result:s}=Source.prepareSource(erp,input);const id=sourceId(env,s.receiptId),db=store.db;
 const old=db.one('SELECT * FROM zatca_advance_sources WHERE id=?',id);
 if(old){const original=readSource(old);if(db.one('SELECT source_id FROM zatca_advance_source_cancellations WHERE source_id=?',id))fail('Unissued source classification was cancelled; separate review required');
  assertCurrent(erp,original);if(bodyHash({...s,sourceRevision:original.sourceRevision})!==bodyHash(original))fail('Receipt already classified with different advance evidence');return {sourceId:id,sourceHash:old.source_hash,erpRevision:original.sourceRevision,status:'UNISSUED_SOURCE_ALREADY_REGISTERED',...flags};}
 ensureRevision(erp,input.expectedRevision);
 if(db.one('SELECT i.source_id FROM zatca_advance_recognition_intents i JOIN zatca_advance_sources s ON s.id=i.source_id WHERE s.company_id=? AND (s.receipt_id=? OR s.receipt_journal_id=?)',COMPANY,s.receiptId,s.receiptJournalId))fail('Advance receipt already has an isolated recognition intent');
 if(db.one("SELECT id FROM zatca_documents WHERE company_id=? AND business_id=? AND document_type='388' LIMIT 1",COMPANY,s.draftId))fail('Existing fiscal document requires separate advance reconciliation');
 if(activeForDraft(db,env,s.draftId).length)fail('Cancel active unissued reservation before changing source classification');
 if(sourcesForDraft(db,env,s.draftId).some(r=>readSource(r).classification.contractReference!==s.classification.contractReference))fail('Contract reference differs from earlier classified advances');
 if(db.one('SELECT id FROM zatca_advance_sources WHERE company_id=? AND environment=? AND receipt_journal_id=?',COMPANY,env,s.receiptJournalId))fail('Receipt journal already classified as an advance source');
 const sourceHash=bodyHash(s);
 db.exec('INSERT INTO zatca_advance_sources VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,COMPANY,env,MODE,s.receiptId,s.receiptJournalId,s.draftId,s.sourceRevision,safe(cent(s.net)),safe(cent(s.vat)),safe(cent(s.gross)),safe(cent(s.rate)),JSON.stringify(s),sourceHash,now(),actor);
 store.audit(env,null,null,'unissued_local_advance_source',actor,{sourceId:id});
 return {sourceId:id,sourceHash,erpRevision:s.sourceRevision,status:'UNISSUED_SOURCE_REGISTERED',...flags};
}
function normalizeAllocations(input){
 if(!Array.isArray(input)||!input.length||input.length>500)fail('Explicit bounded advance allocations required',400);
 const seen=new Set();return input.map(a=>{allowed(a,['sourceId','taxable','vat']);const id=key(a.sourceId,'advance source identifier');if(seen.has(id))fail('Duplicate advance allocation source');seen.add(id);const n=cent(a.taxable),v=cent(a.vat);if(n<=0n)fail('Positive advance taxable amount required');return {sourceId:id,taxable:money(n),vat:money(v)};}).sort((a,b)=>a.sourceId.localeCompare(b.sourceId));
}
function draftHash(d){const {revision,planIntegrityHash,...plan}=d.plan;return bodyHash({snapshot:d.snapshot,plan,...(d.linkedDeliveryHash?{linkedDeliveryHash:d.linkedDeliveryHash}:{})});}
function activeUsage(db,id,exclude){return db.rows('SELECT a.net_cents,a.vat_cents FROM zatca_advance_allocations a LEFT JOIN zatca_advance_reservation_cancellations c ON c.reservation_id=a.reservation_id WHERE a.source_id=? AND a.reservation_id<>? AND c.reservation_id IS NULL',id,exclude||'');}
function allocationCheck(B,V,rate,P,Q,x,y){
 for(const n of [B,V,rate,P,Q,x,y])safe(n);
 if(!rate||x<=0n||P+x>B||Q+y>V||y!==tax(x,rate))fail('Advance allocation exceeds source or exact BR-KSA-79 VAT');
 // Conservative representable remainder: never manufacture a residual VAT
 // halala on a future slice whose own taxable amount cannot support it.
 if(V-Q-y!==tax(B-P-x,rate))fail('Advance allocation leaves a nonrepresentable VAT-cent remainder; use a different exact partial amount');
}
function calculatePlan(db,env,erp,draftId,allocations,id,revision=erp.meta.rev){
 const d=Source.draft(erp,draftId,Source.todaySaudi()),bound=sourcesForDraft(db,env,draftId);
 if(!bound.length)fail('Classified unissued advance source required');
 const sourceById=new Map();let allNet=0n,allVat=0n;const sourceRefs=[];
 for(const r of bound){const s=readSource(r);assertCurrent(erp,s);sourceById.set(r.id,{r,s});allNet+=cent(s.net);allVat+=cent(s.vat);safe(allNet);safe(allVat);sourceRefs.push({sourceId:r.id,sourceHash:r.source_hash});}
 let allocatedNet=0n,allocatedVat=0n,rate=null;
 for(const a of allocations){const entry=sourceById.get(a.sourceId);if(!entry)fail('Advance source outside draft, company, environment or cancelled');const {r}=entry;const previous=activeUsage(db,r.id,id),P=sum(previous,'net_cents'),Q=sum(previous,'vat_cents'),x=cent(a.taxable),y=cent(a.vat),rp=BigInt(r.rate_bp);
  allocationCheck(BigInt(r.net_cents),BigInt(r.vat_cents),rp,P,Q,x,y);if(rate!==null&&rate!==rp)fail('Multiple advance VAT rates require separate verified settlement policy');rate=rp;allocatedNet+=x;allocatedVat+=y;safe(allocatedNet);safe(allocatedVat);}
 if(rate===null||allocatedVat!==tax(allocatedNet,rate))fail('Combined same-category advance VAT rounding conflicts with exact source amounts; official grouping proof required');
 const total=cent(d.plan.total),ret=cent(d.plan.retention),supplyNet=cent(d.plan.net),supplyVat=cent(d.plan.vat),gross=allocatedNet+allocatedVat;safe(gross);
 if(allocatedNet>supplyNet||allocatedVat>supplyVat||gross>total-ret)fail('Advance exceeds exact supply or trade receivable; retention untouched');
 const settlementJournalLines=[Source.line('2290',d.customerId,allocatedNet,0n),...(allocatedVat?[Source.line('2100','',allocatedVat,0n)]:[]),Source.line('1200',d.customerId,0n,gross)];
 // No journal is written: plan totals are durable evidence for a later,
 // properly issued and officially verified 386/388 workflow.
 return {draftId,sourceRevision:revision,draftHash:draftHash(d),...(d.linkedDeliveryHash?{linkedDeliveryHash:d.linkedDeliveryHash}:{}),sourceRefs,allocations,allocationCents:allocations.map(a=>({sourceId:a.sourceId,netCents:safe(cent(a.taxable)),vatCents:safe(cent(a.vat))})),rateBp:safe(rate),net:d.plan.net,vat:d.plan.vat,total:d.plan.total,retention:d.plan.retention,allocatedNet:money(allocatedNet),allocatedVat:money(allocatedVat),advanceApplied:money(gross),tradeReceivable:money(total-ret-gross),remainingAdvanceLiability:money(allNet-allocatedNet),advanceVatClassified:money(allVat),currentSupplyVatNet:money(supplyVat-allocatedVat),fullSupplyJournalLines:d.plan.journalLines,settlementJournalLines,...flags};
}
function readReservation(db,r){
 if(!r||r.company_id!==COMPANY||!envOK(r.environment)||r.mode!==MODE)fail('Unissued advance reservation scope differs');
 const p=JSON.parse(r.plan_json),expected=normalizeAllocations(p.allocations),stored=db.rows('SELECT source_id,net_cents,vat_cents FROM zatca_advance_allocations WHERE reservation_id=? ORDER BY source_id',r.id);
 if(bodyHash(p.allocationCents)!==bodyHash(expected.map(a=>({sourceId:a.sourceId,netCents:safe(cent(a.taxable)),vatCents:safe(cent(a.vat))}))))fail('Allocation integer manifest differs');
 if(r.id!==reservationId(r.environment,r.request_id)||p.draftId!==r.draft_id||p.sourceRevision!==r.source_revision||p.draftHash!==r.draft_hash||bodyHash(p)!==r.plan_hash||bodyHash(expected)!==bodyHash(p.allocations)||stored.length!==expected.length||stored.some((a,i)=>a.source_id!==expected[i].sourceId||a.net_cents!==safe(cent(expected[i].taxable))||a.vat_cents!==safe(cent(expected[i].vat)))||Object.entries(flags).some(([k,v])=>p[k]!==v))fail('Unissued advance reservation integrity differs');
 if(!Array.isArray(p.sourceRefs)||!p.sourceRefs.length||new Set(p.sourceRefs.map(x=>x.sourceId)).size!==p.sourceRefs.length)fail('Unissued source references differ');
 const sourceById=new Map();let fullNet=0n,fullVat=0n;
 for(const ref of p.sourceRefs){const s=db.one('SELECT * FROM zatca_advance_sources WHERE id=?',ref.sourceId);readSource(s);if(s.environment!==r.environment||s.draft_id!==r.draft_id||s.source_hash!==ref.sourceHash||s.source_revision>r.source_revision)fail('Unissued source binding differs');sourceById.set(s.id,s);fullNet+=BigInt(s.net_cents);fullVat+=BigInt(s.vat_cents);safe(fullNet);safe(fullVat);}
 let net=0n,vat=0n;const rate=BigInt(p.rateBp);
 for(const a of expected){const s=sourceById.get(a.sourceId);if(!s||BigInt(s.rate_bp)!==rate)fail('Unissued allocation lacks source reference or rate differs');const n=cent(a.taxable),v=cent(a.vat);allocationCheck(BigInt(s.net_cents),BigInt(s.vat_cents),rate,0n,0n,n,v);net+=n;vat+=v;safe(net);safe(vat);}
 const total=cent(p.total),ret=cent(p.retention),supplyNet=cent(p.net),supplyVat=cent(p.vat),gross=net+vat;safe(gross);
 if(supplyNet+supplyVat!==total||net>supplyNet||vat>supplyVat||gross>total-ret||vat!==tax(net,rate)||p.allocatedNet!==money(net)||p.allocatedVat!==money(vat)||p.advanceApplied!==money(gross)||p.tradeReceivable!==money(total-ret-gross)||p.remainingAdvanceLiability!==money(fullNet-net)||p.advanceVatClassified!==money(fullVat)||p.currentSupplyVatNet!==money(supplyVat-vat))fail('Unissued advance reservation amounts differ');
 const party=readSource(sourceById.values().next().value).customerId,expectedSettlement=[Source.line('2290',party,net,0n),...(vat?[Source.line('2100','',vat,0n)]:[]),Source.line('1200',party,0n,gross)];
 if(bodyHash(expectedSettlement)!==bodyHash(p.settlementJournalLines)||!Array.isArray(p.fullSupplyJournalLines)||p.fullSupplyJournalLines.reduce((n,l)=>n+cent(l.debit),0n)!==total||p.fullSupplyJournalLines.reduce((n,l)=>n+cent(l.credit),0n)!==total)fail('Unissued advance journal projection differs');
 return p;
}
function reserveInside(store,env,input,actor,erp){
 allowed(input,['requestId','draftId','allocations','expectedRevision']);const requestId=key(input.requestId,'request ID'),draftId=key(input.draftId,'saved draft identifier'),allocations=normalizeAllocations(input.allocations),db=store.db,id=reservationId(env,requestId);
 const old=db.one('SELECT * FROM zatca_advance_reservations WHERE id=?',id);
 if(old){const plan=readReservation(db,old);if(plan.draftId!==draftId||bodyHash(plan.allocations)!==bodyHash(allocations))fail('Reservation request ID already used with different data');
  if(db.one('SELECT reservation_id FROM zatca_advance_reservation_cancellations WHERE reservation_id=?',id))return {reservationId:id,planHash:old.plan_hash,status:'UNISSUED_RESERVATION_CANCELLED',...flags};
  const fresh=calculatePlan(db,env,erp,draftId,allocations,id,plan.sourceRevision);if(erp.meta.rev<plan.sourceRevision||bodyHash(fresh)!==old.plan_hash)fail('Reserved advance or supply evidence changed');return {reservationId:id,planHash:old.plan_hash,status:'UNISSUED_ALREADY_RESERVED',plan,...flags};}
 ensureRevision(erp,input.expectedRevision);
 if(activeForDraft(db,env,draftId).length)fail('Active unissued advance reservation already exists');
 const plan=calculatePlan(db,env,erp,draftId,allocations,id),planHash=bodyHash(plan);
 db.exec('INSERT INTO zatca_advance_reservations VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',id,COMPANY,env,MODE,requestId,draftId,plan.sourceRevision,plan.draftHash,JSON.stringify(plan),planHash,now(),actor);
 for(const a of allocations)db.exec('INSERT INTO zatca_advance_allocations VALUES(?,?,?,?)',id,a.sourceId,safe(cent(a.taxable)),safe(cent(a.vat)));
 store.audit(env,null,null,'unissued_local_advance_reserved',actor,{reservationId:id});
 return {reservationId:id,planHash,status:'UNISSUED_RESERVED',plan,...flags};
}
function cancelInside(store,env,input,actor,kind){
 const isSource=kind==='source',field=isSource?'sourceId':'reservationId',table=isSource?'zatca_advance_sources':'zatca_advance_reservations',cancellations=isSource?'zatca_advance_source_cancellations':'zatca_advance_reservation_cancellations',column=isSource?'source_id':'reservation_id';
 allowed(input,[field,'reason']);const id=key(input[field],field),why=reason(input.reason),db=store.db,row=db.one('SELECT * FROM '+table+' WHERE id=? AND company_id=? AND environment=?',id,COMPANY,env);
 if(!row)fail('Unissued advance record not found',404);if(isSource)readSource(row);else readReservation(db,row);
 const old=db.one('SELECT * FROM '+cancellations+' WHERE '+column+'=?',id);if(old){if(old.reason!==why||old.created_by!==actor)fail('Cancellation already recorded with different evidence');return {[field]:id,status:'UNISSUED_ALREADY_CANCELLED',...flags};}
 if(isSource&&activeForDraft(db,env,row.draft_id).length)fail('Cancel active unissued reservation first');
 if(isSource&&db.one('SELECT source_id FROM zatca_advance_recognition_intents WHERE source_id=?',id))fail('Advance recognition intent cannot be cancelled or reversed automatically');
 db.exec('INSERT INTO '+cancellations+' VALUES(?,?,?,?)',id,why,now(),actor);store.audit(env,null,null,'unissued_local_advance_'+kind+'_cancelled',actor,{id});
 return {[field]:id,status:'UNISSUED_CANCELLED',...flags};
}
function run(store,env,input,actor,auth,user,read,action){authorize(env,actor,auth,user);return store.db.tx(()=>{const erp=read();require('./zatca-local-advance-recognition').verify(store,erp,{forWrite:true});return action(store,env,input,actor,erp);});}
function registerNode(store,env,input,actor,auth,dir,user){return run(store,env,input,actor,auth,user,()=>require('./state').loadState(dir),registerInside);}
function reserveNode(store,env,input,actor,auth,dir,user){return run(store,env,input,actor,auth,user,()=>require('./state').loadState(dir),reserveInside);}
function registerWorker(store,env,input,actor,auth,erpStore,user){if(store.db!==erpStore)fail('Shared Worker SQLite store required');return run(store,env,input,actor,auth,user,()=>erpStore.current(),registerInside);}
function reserveWorker(store,env,input,actor,auth,erpStore,user){if(store.db!==erpStore)fail('Shared Worker SQLite store required');return run(store,env,input,actor,auth,user,()=>erpStore.current(),reserveInside);}
function cancelReservation(store,env,input,actor,auth,user){authorize(env,actor,auth,user);return store.db.tx(()=>cancelInside(store,env,input,actor,'reservation'));}
function cancelSource(store,env,input,actor,auth,user){authorize(env,actor,auth,user);return store.db.tx(()=>cancelInside(store,env,input,actor,'source'));}
function verify(store,erp){
 const db=store.db;
 for(const row of db.rows('SELECT * FROM zatca_advance_sources ORDER BY id')){const s=readSource(row);if(s.sourceRevision>erp.meta.rev)fail('Unissued advance source belongs to a future ERP revision');if(!db.one('SELECT source_id FROM zatca_advance_source_cancellations WHERE source_id=?',row.id)){if(db.one("SELECT id FROM zatca_documents WHERE company_id=? AND business_id=? AND document_type='388' LIMIT 1",COMPANY,s.draftId))fail('Ordinary fiscal document conflicts with unresolved advance evidence');assertCurrent(erp,s);}}
 for(const r of db.rows('SELECT * FROM zatca_advance_reservations ORDER BY id')){const p=readReservation(db,r);if(p.sourceRevision>erp.meta.rev)fail('Unissued advance reservation belongs to a future ERP revision');if(!db.one('SELECT reservation_id FROM zatca_advance_reservation_cancellations WHERE reservation_id=?',r.id)){const active=activeForDraft(db,r.environment,r.draft_id);if(active.length!==1||active[0].id!==r.id||bodyHash(calculatePlan(db,r.environment,erp,r.draft_id,p.allocations,r.id,p.sourceRevision))!==r.plan_hash)fail('Reserved advance or supply evidence changed');}}
 if(db.one('SELECT a.reservation_id FROM zatca_advance_allocations a LEFT JOIN zatca_advance_reservations r ON r.id=a.reservation_id LEFT JOIN zatca_advance_sources s ON s.id=a.source_id WHERE r.id IS NULL OR s.id IS NULL LIMIT 1')||db.one('SELECT c.reservation_id FROM zatca_advance_reservation_cancellations c LEFT JOIN zatca_advance_reservations r ON r.id=c.reservation_id WHERE r.id IS NULL LIMIT 1')||db.one('SELECT c.source_id FROM zatca_advance_source_cancellations c LEFT JOIN zatca_advance_sources s ON s.id=c.source_id WHERE s.id IS NULL LIMIT 1'))fail('Orphan unissued advance evidence');
}
// Re-read one saved plan and every source/amount under the caller's transaction.
function readVerifiedReservation(store,env,id,erp){
 const db=store.db,r=db.one('SELECT * FROM zatca_advance_reservations WHERE id=? AND company_id=? AND environment=?',id,COMPANY,env);
 if(!r||db.one('SELECT reservation_id FROM zatca_advance_reservation_cancellations WHERE reservation_id=?',id))fail('Active saved advance reservation required');
 const p=readReservation(db,r),active=activeForDraft(db,env,r.draft_id);
 if(erp.meta.rev<p.sourceRevision||active.length!==1||active[0].id!==id||bodyHash(calculatePlan(db,env,erp,r.draft_id,p.allocations,id,p.sourceRevision))!==r.plan_hash)fail('Reserved advance or supply evidence changed');
 return {row:r,plan:p};
}
function guard(store,data,nextRevision,recognitionPermit=null){if(!store.hasAdvancePlans())return;try{const erp={data,meta:{rev:nextRevision}};verify(store,erp);require('./zatca-local-advance-recognition').verify(store,erp,{forWrite:true,permit:recognitionPermit});}catch(e){fail('Unissued advance evidence must be cancelled or reconciled before changing ERP records: '+e.message,422);}}
module.exports={readSource,readVerifiedReservation,registerNode,reserveNode,registerWorker,reserveWorker,cancelReservation,cancelSource,verify,guard,allocationCheck};
