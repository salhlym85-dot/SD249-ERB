'use strict';
// Isolated server-owned advance settlement accounting: never a cash receipt,
// legacy advance application, authority clearance or production capability.
const Receipt=require('./zatca-posting-receipt');
const Recognition=require('./zatca-advance-recognition-record');
const {decimal,rounded,money}=require('./zatca-money');
const KEY='fiscalAdvanceSettlements',SOURCE='ZATCA-LOCAL-ADV-SET',MODE='LOCAL_TEST_ONLY',permits=new WeakMap();
const fail=m=>{throw Object.assign(Error(m),{code:422,rule:'LOCAL_ADVANCE_SETTLEMENT'});};
const arr=x=>Array.isArray(x)?x:[],cents=x=>rounded(decimal(x,'settlement amount',2));
const dateOK=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const one=(a,p,m)=>{const rows=arr(a).filter(p);if(rows.length!==1)fail(m);return rows[0];};
const idFor=documentId=>'ZADV-SET-'+Receipt.hash({documentId}).slice(0,28);
const amount=n=>{if(n<0n||n>BigInt(Number.MAX_SAFE_INTEGER))fail('Settlement amount exceeds safe range');return Number(n)/100;};
function rows(data){const r=data?.[KEY];if(r===undefined)return [];if(!Array.isArray(r))fail('Invalid advance settlement collection');return r;}
function journalFor(r){
 const n=cents(r.allocatedNet),v=cents(r.allocatedVat),g=cents(r.appliedGross);
 if(n<=0n||n+v!==g)fail('Settlement amounts do not reconcile');
 return {id:idFor(r.documentId),date:r.date,source:SOURCE,memo:'ISOLATED VAT ADVANCE SETTLEMENT — NO CASH MOVEMENT',lines:[{account:'2290',partner:r.customerId,debit:amount(n),credit:0},...(v?[{account:'2100',partner:'',debit:amount(v),credit:0}]:[]),{account:'1200',partner:r.customerId,debit:0,credit:amount(g)}]};
}
function make({documentId,environment,reservationId,planHash,manifest,invoice,erpRevision,actor,createdAt}){
 const net=manifest.reduce((n,x)=>n+BigInt(x.netCents),0n),vat=manifest.reduce((n,x)=>n+BigInt(x.vatCents),0n);
 const body={id:idFor(documentId),documentId,environment,reservationId,planHash,manifest:structuredClone(manifest),invoiceId:invoice.id,customerId:invoice.customerId,date:invoice.date,mode:MODE,allocatedNet:money(net),allocatedVat:money(vat),appliedGross:money(net+vat),erpRevision,actor,createdAt,officialClearanceVerified:false};
 const journal=journalFor(body),record={...body,journalId:journal.id,journalHash:Receipt.hash(journal)};
 return {record:{...record,integrityHash:Receipt.hash(record)},journal};
}
function validate(data){
 const all=rows(data);if(!all.length){if(arr(data?.journal).some(j=>j.source===SOURCE||String(j.id||'').startsWith('ZADV-SET-')))fail('Orphan advance settlement journal');return all;}
 const recognitions=new Map(Recognition.validate(data).map(r=>[r.sourceId,r])),used=new Map(),ids=new Set(),docs=new Set(),invoices=new Set(),reservations=new Set();let rev=0;
 for(const r of all){
  if(!r||r.mode!==MODE||r.officialClearanceVerified!==false||!['sandbox','simulation'].includes(r.environment)||r.id!==idFor(r.documentId)||typeof r.reservationId!=='string'||!r.reservationId||!r.planHash||!dateOK(r.date)||!Number.isSafeInteger(r.erpRevision)||r.erpRevision<=rev||!r.actor||!Number.isFinite(Date.parse(r.createdAt))||ids.has(r.id)||docs.has(r.documentId)||invoices.has(r.invoiceId)||reservations.has(r.reservationId)||!Array.isArray(r.manifest)||!r.manifest.length)fail('Advance settlement scope, duplicate identity or revision differs');
  rev=r.erpRevision;ids.add(r.id);docs.add(r.documentId);invoices.add(r.invoiceId);reservations.add(r.reservationId);
  const {integrityHash,...body}=r;if(Receipt.hash(body)!==integrityHash)fail('Advance settlement marker integrity differs');
  const inv=one(data.invoices,i=>i.id===r.invoiceId,'Advance settlement invoice missing or duplicated'),posting=one(Receipt.rows(data),x=>x.documentId===r.documentId&&x.invoiceId===inv.id,'Advance settlement invoice lacks posting receipt');
  if(inv.customerId!==r.customerId||inv.date!==r.date||posting.erpRevision!==r.erpRevision||inv.localFiscalTestOnly!==true)fail('Advance settlement invoice or revision differs');
  let net=0n,vat=0n;const seen=new Set();
  for(const m of r.manifest){
   const s=recognitions.get(m.sourceId);
   if(!s||seen.has(m.sourceId)||s.customerId!==r.customerId||s.environment!==r.environment||s.taxPoint>=r.date||s.erpRevision>=r.erpRevision||!Number.isSafeInteger(m.netCents)||m.netCents<=0||!Number.isSafeInteger(m.vatCents)||m.vatCents<0||!m.documentId||!m.uuid||!m.invoiceHash||!m.clearedHash)fail('Advance settlement source evidence differs');
   seen.add(m.sourceId);const n=BigInt(m.netCents),v=BigInt(m.vatCents),rate=cents(s.rate),previous=used.get(m.sourceId)||{n:0n,v:0n};
   if(previous.n>0n)fail('Previously settled receipt cannot be reused for another draft; residual allocation requires separate verified policy');
   if(v!==rounded({n:n*rate,d:10000n},0)||previous.n+n>cents(s.net)||previous.v+v>cents(s.vat)||cents(s.vat)-previous.v-v!==rounded({n:(cents(s.net)-previous.n-n)*rate,d:10000n},0))fail('Advance settlement exceeds recognized source amount');
   used.set(m.sourceId,{n:previous.n+n,v:previous.v+v});net+=n;vat+=v;
  }
  if(net!==cents(r.allocatedNet)||vat!==cents(r.allocatedVat)||net+vat!==cents(r.appliedGross)||net>cents(inv.net)||vat>cents(inv.vat)||net+vat>cents(inv.total)-cents(inv.ret||0))fail('Advance settlement exceeds invoice or exact recognized amount');
  const expected=journalFor(r),actual=one(data.journal,j=>j.id===r.journalId,'Advance settlement journal missing or duplicated');
  if(r.journalId!==expected.id||r.journalHash!==Receipt.hash(expected)||Receipt.hash(actual)!==r.journalHash||actual.reversedBy||actual.reversalOf||arr(data.journal).some(j=>j.reversalOf===actual.id))fail('Advance settlement journal missing, reversed or altered');
  // Restrict generic amount-only prepayment activity on the same covered
  // customer until its fiscal correction/refund policy is implemented.
  if(arr(data.advanceApplications).some(a=>a.kind==='in'&&a.partnerId===r.customerId)||arr(data.advanceRefunds).some(a=>a.kind==='in'&&a.partnerId===r.customerId))fail('Recognized advance requires separate fiscal settlement or refund policy');
 }
 if(arr(data.journal).some(j=>(j.source===SOURCE||String(j.id||'').startsWith('ZADV-SET-'))&&!ids.has(j.id)))fail('Orphan advance settlement journal');
 // Keep the aggregate liability invariant after every affected draft is
 // consumed, not just while another active source is being verified.
 for(const customerId of new Set(all.map(x=>x.customerId))){
  const gross=arr(data.payments).filter(p=>p.kind==='in'&&p.partnerId===customerId).reduce((n,p)=>n+cents(p.advance??0),0n);
  const recognizedVat=[...recognitions.values()].filter(x=>x.customerId===customerId).reduce((n,x)=>n+cents(x.vat),0n);
  const settledNet=all.filter(x=>x.customerId===customerId).reduce((n,x)=>n+cents(x.allocatedNet),0n);
  const actual=arr(data.journal).flatMap(j=>arr(j.lines)).filter(l=>l.account==='2290'&&(l.partner||l.partnerId)===customerId).reduce((n,l)=>n+cents(l.credit??0)-cents(l.debit??0),0n);
  const expected=gross-recognizedVat-settledNet;
  if(expected<0n||actual!==expected)fail('Customer advance balance requires reconciliation');
 }
 return all;
}
function permit(r){if(process.env.NODE_ENV!=='test'||r?.mode!==MODE)fail('Isolated advance settlement permit only');const p=Object.freeze({});permits.set(p,Receipt.hash(r));return p;}
function guard(next,old,p){const a=rows(old),b=rows(next);if(b.length<a.length||a.some((r,i)=>Receipt.hash(r)!==Receipt.hash(b[i])))fail('Advance settlement receipts cannot be removed or altered');if(b.length!==a.length&&(b.length!==a.length+1||process.env.NODE_ENV!=='test'||!permits.has(p)||permits.get(p)!==Receipt.hash(b.at(-1))))fail('Advance settlement record is server-owned');validate(next);}
module.exports={KEY,SOURCE,MODE,rows,make,validate,permit,guard};
