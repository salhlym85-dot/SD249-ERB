'use strict';
// Shared exact evidence for explicitly classified ordinary private domestic
// one-off taxable advance receipts. No issuance, ledger write or clearance.
// ZATCA VAT Implementing Regulations art.20 and Professional Services
// VAT Guideline §§6.1–6.2.
const {decimal,rounded,money}=require('./zatca-money');
const preflight=require('./zatca-erp-preflight');
const accounting=require('./zatca-accounting-plan');
const Receipt=require('./zatca-posting-receipt');
const fail=m=>{throw Object.assign(Error(m),{rule:'LOCAL_ADVANCE_ACCOUNTING_CANDIDATE'});};
const arr=v=>Array.isArray(v)?v:[];
const cents=(v,f='amount')=>rounded(decimal(v,f,2));
const validDate=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const one=(list,id,label)=>{const a=arr(list).filter(x=>x?.id===id);if(a.length!==1)fail(label+' missing or duplicated');return a[0];};
const line=(account,partner,debit=0n,credit=0n)=>({account,partner,debit:money(debit),credit:money(credit)});
const todaySaudi=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'});
function key(account,partner,side){return JSON.stringify([account,partner||'',side]);}
function exactLines(lines,expected){
 const out=new Map();
 for(const l of arr(lines)){
  const d=cents(l.debit??0,'debit'),c=cents(l.credit??0,'credit');
  if((d===0n)===(c===0n))fail('Receipt journal contains invalid signed sides');
  const k=key(l.account,l.partner||l.partnerId,d?'D':'C');out.set(k,(out.get(k)||0n)+d+c);
 }
 if(out.size!==expected.size||[...expected].some(([k,n])=>out.get(k)!==n))fail('Exact cash and customer advance receipt journal required');
}
function account(data,code,type){
 const a=arr(data.coa).filter(x=>x?.code===code);if(a.length!==1||a[0].type!==type||a[0].active===false)fail('Active '+type+' account '+code+' required');
}
function scope(classification){
 const fields=['kind','vatBasis','refundableDeposit','continuousSupply','governmentContract','previousTaxInvoice','supplyPerformedAtReceipt','contractReference'];
 if(!classification||Object.keys(classification).some(k=>!fields.includes(k))||classification.kind!=='ORDINARY_PRIVATE_DOMESTIC_ONE_OFF_CONSIDERATION'||classification.vatBasis!=='invoice'||classification.refundableDeposit!==false||classification.continuousSupply!==false||classification.governmentContract!==false||classification.previousTaxInvoice!==false||classification.supplyPerformedAtReceipt!==false||typeof classification.contractReference!=='string'||!classification.contractReference.trim()||classification.contractReference.length>120)fail('Explicit eligible contractual advance and tax policy required; review other cases separately');
}
function draft(erp,draftId,today){
 if(!erp?.data||!Number.isSafeInteger(erp.meta?.rev)||erp.meta.rev<1)fail('Persisted ERP revision required');
 const p=preflight.prepare(erp.data,'direct',draftId,erp.meta.rev);
 if(!p.snapshot||!p.source||p.output.errors.length||p.snapshot.flags?.exported)fail('Saved ordinary domestic direct supply draft required');
 const plan=accounting.plan(erp.data,'direct',draftId,erp.meta.rev,{today});
 if(!validDate(p.snapshot.supplyDate)||p.snapshot.supplyEndDate||p.source.accountingDate!==p.snapshot.supplyDate)fail('This one-off workflow requires accounting date equal to actual supply date');
 if(p.snapshot.financial.lines.some(l=>l.category!=='S'||l.rate!==p.snapshot.financial.lines[0].rate))fail('Only a single standard VAT rate is supported by this accounting candidate');
 return {snapshot:p.snapshot,plan,customerId:p.source.customerId,supplyDate:p.snapshot.supplyDate};
}
function receiptEvidence(data,id,customerId,supplyDate,today,{allowRecognizedHistory=false}={}){
 const r=one(data.payments,id,'Posted customer advance receipt');
 const recognized=require('./zatca-advance-recognition-record').validate(data).filter(x=>x.customerId===customerId);
 const verifiedHistorical=allowRecognizedHistory&&recognized.some(x=>x.receiptId===id&&x.taxPoint===r.date);
 // Initially classifying/recognizing an advance requires an open receipt
 // period. After immutable recognition, historical receipt evidence may
 // remain in a closed VAT period while the final supply stays open.
 if(r.kind!=='in'||r.partnerId!==customerId||!validDate(r.date)||r.date>=supplyDate||r.date>today||!verifiedHistorical&&(r.date<data.fyStart||['lockDate','salesLock','taxLock'].some(k=>data.settings?.[k]&&r.date<=data.settings[k])))fail('Receipt must belong to the customer and precede supply in an open period or verified recognized historical period');
 if(!Array.isArray(r.allocations)||r.allocations.length||r.directInvoice||arr(r.links).length||cents(r.advance,'advance')!==cents(r.amount,'amount')||cents(r.amount)<=0n)fail('Unallocated whole customer receipt required');
 if(arr(data.advanceApplications).some(x=>x.partnerId===customerId)||arr(data.advanceRefunds).some(x=>x.partnerId===customerId))fail('Earlier advance activity requires allocation reconciliation');
 const j=one(data.journal,r.jeId,'Posted customer advance journal');
 if(j.source!=='RCPT'||j.date!==r.date||j.reversedBy||j.reversalOf||j.draft||arr(data.journal).some(x=>x.reversalOf===j.id))fail('Unreversed actual receipt journal required');
 if(!arr(data.journals).some(x=>x.code===r.journal&&x.account===r.account&&x.active!==false&&['bank','cash'].includes(x.type)))fail('Bank or cash receipt journal required');
 account(data,r.account,'asset');account(data,'2290','liability');account(data,'2100','liability');account(data,'1200','asset');
 const gross=cents(r.amount);exactLines(j.lines,new Map([[key(r.account,'','D'),gross],[key('2290',customerId,'C'),gross]]));
 // Existing 2290 liability must reconcile to the available generic advances.
 // This restricted policy never guesses how opening balances, refunds or
 // historical allocations were consumed.
 const accountLiability=arr(data.journal).flatMap(x=>arr(x.lines)).filter(l=>l.account==='2290'&&(l.partner||l.partnerId)===customerId).reduce((n,l)=>n+cents(l.credit??0)-cents(l.debit??0),0n);
 const unallocated=arr(data.payments).filter(x=>x.kind==='in'&&x.partnerId===customerId).reduce((n,x)=>n+cents(x.advance??0),0n);
 const vatRecognized=recognized.reduce((n,x)=>n+cents(x.vat),0n),thisVat=recognized.filter(x=>x.receiptId===id).reduce((n,x)=>n+cents(x.vat),0n);
 // Original gross receipts stay immutable. Deduct only verified tax-point
 // VAT and separately verified noncash settlement NET from the customer's
 // 2290 liability. A prior settlement of this receipt must never be treated
 // as an unused advance or reassigned to another supply draft.
 const Settlement=require('./zatca-advance-settlement-record');
 const settlementRows=Settlement.rows(data),hasSettlement=settlementRows.length||arr(data.journal).some(x=>x.source===Settlement.SOURCE||String(x.id||'').startsWith('ZADV-SET-'));
 if(hasSettlement&&process.env.NODE_ENV!=='test')fail('Local advance settlement evidence is not production-authorized');
 const settled=hasSettlement?Settlement.validate(data).filter(x=>x.customerId===customerId):[];
 const sourceIds=new Set(recognized.filter(x=>x.receiptId===id).map(x=>x.sourceId));
 const settledNet=settled.reduce((n,x)=>n+cents(x.allocatedNet),0n);
 const thisSettledNet=settled.flatMap(x=>x.manifest).filter(x=>sourceIds.has(x.sourceId)).reduce((n,x)=>n+BigInt(x.netCents),0n);
 const remainingLiability=gross-thisVat-thisSettledNet,customerLiability=unallocated-vatRecognized-settledNet;
 if(customerLiability<0n||remainingLiability<0n||accountLiability!==customerLiability||remainingLiability>accountLiability)fail('Customer advance balance requires reconciliation');
 if(thisSettledNet>0n)fail('Previously settled receipt cannot be reused for another draft; residual allocation requires separate verified policy');
 return {receipt:r,journal:j,gross,remainingLiability,customerLiability};
}
function prepareSource(erp,input,today=todaySaudi(),options={}){
 scope(input?.classification);
 const d=draft(erp,input.draftId,today),e=receiptEvidence(erp.data,input.receiptId,d.customerId,d.supplyDate,today,options);
 const rate=d.snapshot.financial.lines[0].rate,net=cents(input.taxable,'taxable'),vat=cents(input.vat,'VAT');
 if(net<=0n||net+vat!==e.gross||vat!==rounded({n:net*cents(rate,'rate'),d:10000n},0))fail('Receipt and exact taxable/VAT amount differ');
 const classification=structuredClone(input.classification);
 const result={receiptId:e.receipt.id,receiptHash:Receipt.hash(e.receipt),receiptJournalId:e.journal.id,receiptJournalHash:Receipt.hash(e.journal),draftId:input.draftId,customerId:d.customerId,partyHash:Receipt.hash({seller:d.snapshot.seller,buyer:d.snapshot.buyer}),sourceRevision:erp.meta.rev,classification,taxPoint:e.receipt.date,supplyDate:d.supplyDate,rate,net:money(net),vat:money(vat),gross:money(e.gross),remainingAdvanceLiability:money(net),recognitionJournalLines:vat?[line('2290',d.customerId,vat,0n),line('2100','',0n,vat)]:[]};
 return {d,e,result,net,vat,rate};
}
function revalidateSource(erp,source,today=todaySaudi()){
 const d=draft(erp,source.draftId,today);
 if(source.customerId!==d.customerId||source.supplyDate!==d.supplyDate||source.partyHash!==Receipt.hash({seller:d.snapshot.seller,buyer:d.snapshot.buyer})||erp.meta.rev<source.sourceRevision)fail('Advance supply or party binding changed');
 const e=receiptEvidence(erp.data,source.receiptId,d.customerId,d.supplyDate,today,{allowRecognizedHistory:true});
 if(Receipt.hash(e.receipt)!==source.receiptHash||Receipt.hash(e.journal)!==source.receiptJournalHash)fail('Previously classified receipt or journal changed');
 if(source.rate!==d.snapshot.financial.lines[0].rate)fail('VAT rate changed; prior VAT settlement accounting requires review');
 const result=prepareSource(erp,{draftId:source.draftId,receiptId:source.receiptId,classification:source.classification,taxable:source.net,vat:source.vat},today,{allowRecognizedHistory:true}).result;
 if(Receipt.hash({...result,sourceRevision:source.sourceRevision})!==Receipt.hash(source))fail('Advance classification evidence changed');
 return d;
}
module.exports={fail,cents,line,todaySaudi,scope,draft,receiptEvidence,prepareSource,revalidateSource};
