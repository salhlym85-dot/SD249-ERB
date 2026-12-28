'use strict';
// Server-owned immutable warehouse-return marker, isolated direct
// material only, including protected serial returns. ERP revision, stock movement and COGS journal commit together.
// No fiscal issuance/counter, VAT, AR, refund or customer-delivery change.
const Receipt=require('./zatca-posting-receipt');
const {decimal,rounded}=require('./zatca-money');
const KEY='fiscalPhysicalReturns',MODE='LOCAL_TEST_ONLY',SOURCE='FRET',permits=new WeakMap();
const fail=m=>{throw Object.assign(Error(m),{code:422,rule:'FISCAL_PHYSICAL_RETURN'});};
const arr=v=>Array.isArray(v)?v:[];
const qty=v=>rounded(decimal(v,'quantity',4),4);
const cents=v=>rounded(decimal(v,'cost',2),2);
const one=(list,id,label)=>{const r=arr(list).filter(x=>x?.id===id);if(r.length!==1)fail(label+' missing or duplicated');return r[0];};
const normalizeInspection=s=>typeof s==='string'?s.normalize('NFC').trim():'';
const inspectionKey=s=>normalizeInspection(s).toLocaleLowerCase('en-US');
function rows(data){const r=data?.[KEY];if(r===undefined)return [];if(!Array.isArray(r))fail('Physical return collection must be an array');return r;}
function normalize(input){
 if(!input||typeof input.noteId!=='string'||!input.noteId||typeof input.returnDate!=='string'||!Array.isArray(input.allocations))fail('Explicit inspected return request required');
 const inspectionId=normalizeInspection(input.inspectionId);
 if(!inspectionId||inspectionId.length>100||/[^\p{L}\p{N} ._/-]/u.test(inspectionId))fail('Explicit warehouse inspection reference required');
 const allocations=input.allocations.map(a=>{
  if(!a||typeof a.movementId!=='string'||!a.movementId||typeof a.warehouseId!=='string'||!a.warehouseId||a.inspected!==true||a.condition!=='resalable'||a.serialIds!==undefined&&!Array.isArray(a.serialIds))fail('Inspected resalable return source required');
  const quantity=qty(a.quantity);if(quantity<=0n)fail('Positive return quantity required');
  return {movementId:a.movementId,warehouseId:a.warehouseId,quantity:(quantity/10000n)+'.'+String(quantity%10000n).padStart(4,'0'),inspected:true,condition:'resalable',serialIds:[...(a.serialIds||[])].sort()};
 }).sort((a,b)=>a.movementId.localeCompare(b.movementId));
 return {noteId:input.noteId,returnDate:input.returnDate,inspectionId,allocations};
}
const identity=(environment,inspection)=>'FRET-'+Receipt.hash({environment,inspection:inspectionKey(inspection)}).slice(0,24);
function markers(data,plan){
 const note=Receipt.rows(data).filter(r=>r.invoiceId===plan.noteId&&r.documentType==='381');
 const original=Receipt.rows(data).filter(r=>r.invoiceId===plan.originalId&&!r.documentType);
 if(note.length!==1||original.length!==1)fail('Physical return requires both immutable fiscal posting markers');
 Receipt.confirmLinked(data,note[0]);Receipt.confirmLinked(data,original[0]);
 return {note:note[0],original:original[0]};
}
function material(data,a,{historical=false}={}){
 const source=one(data.stockMoves,a.movementId,'Original fiscal stock movement'),item=one(data.items,a.itemId,'Material');
 const ids=arr(source.serialIds),numbers=arr(source.serials);
 if(ids.length!==numbers.length||new Set(ids).size!==ids.length||a.serialIds.some(x=>!ids.includes(x))||
    ((ids.length||!historical&&item.trackSerial)?BigInt(a.serialIds.length)*10000n!==qty(a.quantity):a.serialIds.length!==0))fail('Exact originally issued serial identities required');
 const lot=a.lotId==null?null:one(data.stockLots,a.lotId,'Original material lot');
 if(lot&&(lot.itemId!==a.itemId||lot.whId!==a.warehouseId))fail('Original material lot differs');
 return {source,lot};
}
function exactNumber(value,convert){
 const n=Number(value);if(!Number.isFinite(n)||convert(n)!==convert(value))fail('Physical return amount exceeds exact ERP representation');return n;
}
function moveFor(id,index,seq,plan,a,source,serialRefs=[]){
 if(typeof source.unitCost!=='number'||!Number.isFinite(source.unitCost)||source.unitCost<0)fail('Original unit cost is invalid');
 return {id:id+'-'+(index+1),seq,date:plan.date,itemId:a.itemId,whId:a.warehouseId,lotId:a.lotId,qty:exactNumber(a.quantity,qty),unitCost:source.unitCost,value:exactNumber(a.returnedCost,cents),type:'return',src:SOURCE+':'+id,ref:id,serialIds:a.serialIds,serials:serialRefs.map(x=>x.before.serial)};
}
function journalFor(id,plan){
 return cents(plan.totalCost)>0n?{id,date:plan.date,source:SOURCE,memo:'ISOLATED INSPECTED MATERIAL RETURN',lines:plan.journalLines.map(l=>({...l,debit:exactNumber(l.debit,cents),credit:exactNumber(l.credit,cents)}))}:null;
}
function make(data,{environment,request,plan,erpRevision,actor,createdAt}){
 const id=identity(environment,request.inspectionId),refs=markers(data,plan);
 let seq=Number(data.stockSeq)||0;
 const max=arr(data.stockMoves).reduce((m,x)=>Math.max(m,Number(x.seq)||0),0);if(!Number.isSafeInteger(seq)||seq<max||seq+plan.allocations.length>Number.MAX_SAFE_INTEGER)fail('Stock sequence differs');
 const moves=[],movementRefs=[],serialRefs=[];
 for(const [i,a] of plan.allocations.entries()){
  const {source,lot}=material(data,a);
  if(lot?.expiry&&lot.expiry<=plan.date)fail('Expired material cannot be returned as resalable');
  const refs=a.serialIds.map(sid=>{
   const before=one(data.stockSerials,sid,'Original sold serial');
   if(before.status!=='out'||before.moveOutId!==source.id||before.itemId!==source.itemId||before.whId!==source.whId||before.lotId!==source.lotId||!arr(source.serials).includes(before.serial))fail('Original sold serial is not available for verified return');
   const returnMovementId=id+'-'+(i+1);
   return {serialId:sid,sourceMovementId:source.id,returnMovementId,before:structuredClone(before),after:{...structuredClone(before),status:'in',moveInId:returnMovementId,moveOutId:null}};
  });
  serialRefs.push(...refs);
  const movement=moveFor(id,i,++seq,plan,a,source,refs);
  moves.push(movement);movementRefs.push({id:movement.id,seq:movement.seq,hash:Receipt.hash(movement),sourceId:source.id,sourceHash:Receipt.hash(source),lotHash:lot?Receipt.hash(lot):null});
 }
 const journal=journalFor(id,plan);
 const body={id,mode:MODE,environment,request,plan,erpRevision,actor,createdAt,noteDocumentId:refs.note.documentId,originalDocumentId:refs.original.documentId,noteMarkerHash:Receipt.hash(refs.note),originalMarkerHash:Receipt.hash(refs.original),movementRefs,serialRefs,journalId:journal?.id||null,journalHash:journal?Receipt.hash(journal):null,officialClearanceVerified:false};
 return {record:{...body,integrityHash:Receipt.hash(body)},moves,journal,stockSeq:seq};
}
function validate(data){
 const all=rows(data),prior=[],seen=new Set(),inspections=new Set(),movementIds=new Set(),journalIds=new Set();let lastRev=0;
 for(const r of all){
  if(!r||r.mode!==MODE||!['sandbox','simulation'].includes(r.environment)||r.officialClearanceVerified!==false||typeof r.actor!=='string'||!r.actor||!Number.isSafeInteger(r.erpRevision)||r.erpRevision<=lastRev||typeof r.createdAt!=='string'||!Number.isFinite(Date.parse(r.createdAt)))fail('Physical return record identity or revision differs');
  lastRev=r.erpRevision;const {integrityHash,...body}=r;if(Receipt.hash(body)!==integrityHash)fail('Physical return receipt integrity differs');
  const request=normalize(r.request),key=inspectionKey(request.inspectionId);
  if(Receipt.hash(request)!==Receipt.hash(r.request)||r.id!==identity(r.environment,request.inspectionId)||seen.has(r.id)||inspections.has(key))fail('Duplicate or inconsistent warehouse inspection');
  seen.add(r.id);inspections.add(key);
  const plan=require('./zatca-stock-return-candidate').calculatePlan(data,request,{prior,historical:true});
  if(Receipt.hash(plan)!==Receipt.hash(r.plan))fail('Physical return cost or quantity no longer reconciles');
  const refs=markers(data,plan);
  if(r.erpRevision<=Math.max(refs.note.erpRevision,refs.original.erpRevision)||refs.note.documentId!==r.noteDocumentId||refs.original.documentId!==r.originalDocumentId||Receipt.hash(refs.note)!==r.noteMarkerHash||Receipt.hash(refs.original)!==r.originalMarkerHash)fail('Physical return fiscal receipt binding differs');
  if(!Array.isArray(r.movementRefs)||r.movementRefs.length!==plan.allocations.length||r.serialRefs!==undefined&&!Array.isArray(r.serialRefs))fail('Physical return movements missing');
  const serialRefs=arr(r.serialRefs);if(serialRefs.length!==plan.allocations.reduce((n,a)=>n+a.serialIds.length,0)||new Set(serialRefs.map(x=>x.serialId)).size!==serialRefs.length)fail('Physical return serial references differ');
  for(const [i,a] of plan.allocations.entries()){
   const ref=r.movementRefs[i],{source,lot}=material(data,a,{historical:true});
   if(!Number.isSafeInteger(ref?.seq)||ref.seq<=source.seq||movementIds.has(ref.id)||ref.sourceId!==source.id||ref.sourceHash!==Receipt.hash(source)||ref.lotHash!==(lot?Receipt.hash(lot):null))fail('Physical return source, sequence or lot differs');
   const related=a.serialIds.map(sid=>{
    const all=serialRefs.filter(x=>x.serialId===sid&&x.sourceMovementId===source.id&&x.returnMovementId===ref.id);
    if(all.length!==1)fail('Verified return serial reference missing');
    const x=all[0],before=x.before,after=x.after;
    if(!before||before.id!==sid||before.status!=='out'||before.moveOutId!==source.id||before.itemId!==source.itemId||before.whId!==source.whId||before.lotId!==source.lotId||!arr(source.serials).includes(before.serial)||Receipt.hash(after)!==Receipt.hash({...before,status:'in',moveInId:ref.id,moveOutId:null}))fail('Verified return serial state differs');
    return x;
   });
   const expected=moveFor(r.id,i,ref.seq,plan,a,source,related),actual=one(data.stockMoves,ref.id,'Verified material return movement');
   if(ref.id!==expected.id||ref.hash!==Receipt.hash(expected)||ref.hash!==Receipt.hash(actual)||arr(data.stockMoves).some(x=>x?.reversalOf===ref.id)||Number(data.stockSeq)<ref.seq)fail('Physical return movement missing or altered');
   movementIds.add(ref.id);
  }
  const expected=journalFor(r.id,plan);
  if(expected){
   const actual=one(data.journal,r.journalId,'Physical return cost journal');
   if(journalIds.has(r.journalId)||expected.id!==r.journalId||Receipt.hash(expected)!==r.journalHash||Receipt.hash(actual)!==r.journalHash||arr(data.journal).some(j=>j?.reversalOf===actual.id))fail('Physical return journal missing or altered');
   journalIds.add(r.journalId);
  }else if(r.journalId!==null||r.journalHash!==null)fail('Zero-cost return cannot create a journal');
  prior.push(r);
 }
 const noteNos=new Set(Receipt.noteRows(data).filter(n=>n.documentType==='381').map(n=>n.no));
 if(arr(data.stockMoves).some(m=>m&&(String(m.src||'').startsWith(SOURCE+':')||String(m.id||'').startsWith('FRET-'))&&!movementIds.has(m.id)))fail('Unapproved fiscal return movement');
 if(arr(data.stockMoves).some(m=>m?.type==='return'&&(noteNos.has(m.ref)||noteNos.has(String(m.src||'').replace(/^CN:/,'')))))fail('Legacy automatic stock return is prohibited for fiscal credit notes');
 if(arr(data.journal).some(j=>j&&(j.source===SOURCE||String(j.id||'').startsWith('FRET-'))&&!journalIds.has(j.id)))fail('Unapproved fiscal return journal');
 return all;
}
function permit(record){
 if(process.env.NODE_ENV!=='test'||record?.mode!==MODE)fail('Isolated physical return permit only');
 const p=Object.freeze({});permits.set(p,Receipt.hash(record));return p;
}
function guard(next,old,authorization){
 const a=rows(old),b=rows(next);
 if(b.length<a.length||a.some((r,i)=>Receipt.hash(r)!==Receipt.hash(b[i])))fail('Physical return receipts cannot be deleted or changed');
 if(b.length!==a.length&&(b.length!==a.length+1||process.env.NODE_ENV!=='test'||!authorization||permits.get(authorization)!==Receipt.hash(b.at(-1))))fail('Physical return receipt is server-owned; ordinary writes are prohibited');
 validate(next);
}
module.exports={KEY,MODE,rows,normalize,identity,inspectionKey,markers,make,validate,permit,guard};
