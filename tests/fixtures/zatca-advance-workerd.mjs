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
import {INITIAL_PIH} from '../../server/zatca-store.js';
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
   return new Response('Not found',{status:404});
  }catch(e){return Response.json({error:e.message},{status:500});}
 }
}
export default {fetch(request,bindings){return bindings.TEST_DO.get(bindings.TEST_DO.idFromName('isolated-synthetic-only')).fetch(request);}};
