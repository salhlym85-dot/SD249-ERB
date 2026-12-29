'use strict';
// Isolated server-owned VAT tax-point recognition. This is accounting only;
// it is not an issued/cleared 386 invoice and does not consume a fiscal ICV.
const Receipt=require('./zatca-posting-receipt');
const {decimal,rounded}=require('./zatca-money');
const KEY='fiscalAdvanceRecognitions',MODE='LOCAL_TEST_ONLY',SOURCE='ZATCA-LOCAL-ADV-VAT',permits=new WeakMap();
const fail=m=>{throw Object.assign(Error(m),{code:422,rule:'LOCAL_ADVANCE_VAT_RECOGNITION'});};
const arr=v=>Array.isArray(v)?v:[];
const cents=v=>rounded(decimal(v,'advance VAT amount',2));
const safe=v=>{if(v<0n||v>BigInt(Number.MAX_SAFE_INTEGER))fail('Advance VAT exceeds exact range');return Number(v)/100;};
const one=(list,id,label)=>{const r=arr(list).filter(x=>x?.id===id);if(r.length!==1)fail(label+' missing or duplicated');return r[0];};
const dateOk=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const idFor=sourceId=>'ZADV-REC-'+Receipt.hash({sourceId}).slice(0,30);
function rows(data){const r=data?.[KEY];if(r===undefined)return [];if(!Array.isArray(r))fail('Invalid advance VAT recognition collection');return r;}
function journalFor(r){const vat=safe(cents(r.vat));return vat?{id:idFor(r.sourceId),date:r.taxPoint,source:SOURCE,memo:'ISOLATED ADVANCE VAT TAX POINT — NOT A FISCAL INVOICE',lines:[{account:'2290',partner:r.customerId,debit:vat,credit:0},{account:'2100',partner:'',debit:0,credit:vat}]}:null;}
function make(sourceRow,source,{erpRevision,actor,createdAt}){
 const body={id:idFor(sourceRow.id),sourceId:sourceRow.id,sourceHash:sourceRow.source_hash,environment:sourceRow.environment,mode:MODE,receiptId:source.receiptId,receiptHash:source.receiptHash,receiptJournalId:source.receiptJournalId,receiptJournalHash:source.receiptJournalHash,customerId:source.customerId,taxPoint:source.taxPoint,rate:source.rate,net:source.net,vat:source.vat,gross:source.gross,erpRevision,actor,createdAt,officialClearanceVerified:false};
 const journal=journalFor(body),record={...body,journalId:journal?.id||null,journalHash:journal?Receipt.hash(journal):null};
 return {record:{...record,integrityHash:Receipt.hash(record)},journal};
}
function validate(data){
 const all=rows(data),ids=new Set(),sourceIds=new Set(),receipts=new Set(),journals=new Set();let lastRev=0;
 for(const r of all){
  if(!r||r.mode!==MODE||!['sandbox','simulation'].includes(r.environment)||r.officialClearanceVerified!==false||r.id!==idFor(r.sourceId)||typeof r.sourceHash!=='string'||!r.sourceHash||typeof r.actor!=='string'||!r.actor||!dateOk(r.taxPoint)||!Number.isSafeInteger(r.erpRevision)||r.erpRevision<=lastRev||typeof r.createdAt!=='string'||!Number.isFinite(Date.parse(r.createdAt))||ids.has(r.id)||sourceIds.has(r.sourceId)||receipts.has(r.receiptId))fail('Recognition identity, scope or revision differs');
  lastRev=r.erpRevision;ids.add(r.id);sourceIds.add(r.sourceId);receipts.add(r.receiptId);
  const {integrityHash,...body}=r;if(Receipt.hash(body)!==integrityHash)fail('Advance VAT recognition marker integrity differs');
  const net=cents(r.net),vat=cents(r.vat),gross=cents(r.gross),rate=cents(r.rate);if(net<=0n||rate<=0n||net+vat!==gross||vat!==rounded({n:net*rate,d:10000n},0))fail('Advance VAT recognition amounts differ');
  const receipt=one(data.payments,r.receiptId,'Original receipt'),original=one(data.journal,r.receiptJournalId,'Original receipt journal');
  if(receipt.partnerId!==r.customerId||receipt.kind!=='in'||receipt.jeId!==original.id||receipt.date!==r.taxPoint||original.date!==r.taxPoint||original.source!=='RCPT'||original.reversedBy||original.reversalOf||arr(data.journal).some(j=>j?.reversalOf===original.id)||cents(receipt.amount)!==gross||Receipt.hash(receipt)!==r.receiptHash||Receipt.hash(original)!==r.receiptJournalHash)fail('Recognized source receipt/journal differs');
  const expected=journalFor(r);if(expected){const actual=one(data.journal,r.journalId,'Advance VAT journal');if(r.journalId!==expected.id||r.journalHash!==Receipt.hash(expected)||Receipt.hash(actual)!==r.journalHash||actual.reversedBy||actual.reversalOf||arr(data.journal).some(j=>j?.reversalOf===actual.id)||journals.has(actual.id))fail('Advance VAT journal missing, reversed or altered');journals.add(actual.id);}
  else if(r.journalId!==null||r.journalHash!==null)fail('Zero VAT recognition cannot create a zero journal');
 }
 if(arr(data?.journal).some(j=>j&&(j.source===SOURCE||String(j.id||'').startsWith('ZADV-REC-'))&&!journals.has(j.id)))fail('Unapproved advance VAT journal');return all;
}
function permit(r){if(process.env.NODE_ENV!=='test'||r?.mode!==MODE)fail('Isolated recognition permit only');const p=Object.freeze({});permits.set(p,Receipt.hash(r));return p;}
function isPermit(p){return !!p&&process.env.NODE_ENV==='test'&&permits.has(p);}
function guard(next,old,p){const a=rows(old),b=rows(next);if(b.length<a.length||a.some((r,i)=>Receipt.hash(r)!==Receipt.hash(b[i])))fail('Advance VAT recognition receipts cannot be removed or altered');if(b.length!==a.length&&(b.length!==a.length+1||!isPermit(p)||permits.get(p)!==Receipt.hash(b.at(-1))))fail('Advance VAT recognition receipt is server-owned');validate(next);}
module.exports={KEY,MODE,SOURCE,rows,validate,make,permit,isPermit,guard};
