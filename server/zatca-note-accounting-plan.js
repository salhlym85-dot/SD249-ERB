'use strict';
// Exact isolated fiscal correction candidate. No legacy credit reversal or
// receivable/payment mutation; the ERP's single creditedBy field cannot safely
// represent multiple partial notes. Production posting/delivery remain gated.
const {calculate,decimal,rounded,money}=require('./zatca-money');
const {hash}=require('./zatca-posting-receipt');
const error=(rule,message)=>{throw Object.assign(Error(message),{rule});};
const list=a=>Array.isArray(a)?a:[];
const cents=(v,field)=>rounded(decimal(v,field,2));
const qty=(v,field)=>rounded(decimal(v,field,4),4);
const fixedQty=n=>(n/10000n)+'.'+String(n%10000n).padStart(4,'0');
const dateOK=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!isNaN(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const same=(a,b)=>hash({v:a})===hash({v:b});
const todaySaudi=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'});
function active(data,code,type){const a=list(data.coa).filter(a=>a.code===code);if(a.length!==1||a[0].active===false||a[0].type!==type)error('NOTE_ACCOUNT','Inactive or invalid '+type+' account');}
function aggregate(lines){
 const out=new Map();for(const l of lines){const dr=cents(l.debit??0,'debit'),cr=cents(l.credit??0,'credit');if((dr===0n)===(cr===0n))error('NOTE_JOURNAL','One nonzero amount per journal line required');const k=JSON.stringify([l.account,l.partner||'',dr?'debit':'credit']);out.set(k,(out.get(k)||0n)+dr+cr);}
 return [...out.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,n])=>[k,n.toString()]);
}
function journal(){const out=new Map();return {add(account,partner,debit,credit){if(!debit&&!credit)return;const k=JSON.stringify([account,partner]);const p=out.get(k)||{account,partner,debit:0n,credit:0n};p.debit+=debit;p.credit+=credit;out.set(k,p);},lines(){return [...out.values()].map(x=>({...x,debit:money(x.debit),credit:money(x.credit)}));}};}
function assertTotals(inv,c){for(const f of ['net','vat','total'])if(cents(inv[f],f)!==cents(c[f],f))error('NOTE_ORIGINAL_TOTAL','Original ledger and fiscal '+f+' differ');}
function taxKey(c){return JSON.stringify([c.category,c.rate,c.reasonCode,c.reason]);}
function account(data,line){
 const item=list(data.items).find(x=>x.id===line.itemId);
 if(line.itemId&&!item)error('NOTE_ORIGINAL_ACCOUNT','Original product missing; reconcile historical revenue mapping');
 const code=line.account||item?.incomeAccount||(list(data.coa).some(a=>a.code===item?.account&&a.type==='revenue')?item.account:'')||item?.salesAccount||'';
 active(data,code,'revenue');return code;
}
function source(data,originalId,originalSnapshot){
 const invoices=list(data.invoices).filter(i=>i.id===originalId);
 if(invoices.length!==1)error('NOTE_ORIGINAL','Exactly one persisted original invoice required');
 const inv=invoices[0];
 if(inv.creditedBy||inv.no!==originalSnapshot.businessNumber||originalSnapshot.documentType!=='388')error('NOTE_ORIGINAL','Original is not an eligible standard invoice');
 const c=calculate(originalSnapshot.financial);assertTotals(inv,c);
 if(originalSnapshot.calculation&&!same(originalSnapshot.calculation,c))error('NOTE_ORIGINAL_TOTAL','Immutable fiscal calculation differs');
 if(c.documentAdjustments.length||c.prepaid!=='0.00'||c.rounding!=='0.00')error('NOTE_POLICY','Original document adjustments/prepayments require separate allocation policy');
 if(list(inv.lines).length!==c.lines.length)error('NOTE_ORIGINAL_LINE','Original line mapping differs');
 const gross=cents(c.total,'original total'),ret=cents(inv.ret??0,'retention'),vat=cents(c.vat,'VAT');
 if(gross<=0n||ret>gross)error('NOTE_ORIGINAL_TOTAL','Invalid original gross or retention');
 active(data,'1200','asset');if(ret)active(data,'1210','asset');if(vat)active(data,'2100','liability');
 const j=journal();j.add('1200',inv.customerId,gross-ret,0n);j.add('1210',inv.customerId,ret,0n);
 const mapped=inv.lines.map((l,i)=>{
  const fl=c.lines[i],raw=originalSnapshot.financial.lines[i];
  if(qty(l.qty,'original quantity')!==qty(fl.quantity,'fiscal quantity')||cents(l.net,'original line net')!==cents(fl.net,'fiscal net'))error('NOTE_ORIGINAL_LINE','Original line quantity or net amount differs');
  const code=account(data,l);j.add(code,'',0n,cents(fl.net,'line net'));
  return {account:code,quantity:qty(fl.quantity,'quantity'),net:cents(fl.net,'net'),tax:taxKey(fl),unit:raw.unitCode};
 });
 j.add('2100','',0n,vat);
 const oj=list(data.journal).filter(x=>x.id===inv.jeId);
 if(oj.length!==1||oj[0].source!=='INV'||oj[0].date!==inv.date||!same(aggregate(oj[0].lines),aggregate(j.lines())))error('NOTE_ORIGINAL_JOURNAL','Original journal classification or totals differ');
 const payments=list(inv.payments);let pTrade=0n,pRet=0n;
 for(const p of payments){
  const applied=cents(p.applied??p.amount,'payment allocation'),kind=p.kind==='ret'?'ret':'trade';
  const rows=list(data.payments).filter(v=>v.jeId===p.jeId&&v.partnerId===inv.customerId&&v.kind==='in');
  const allocated=rows.flatMap(v=>list(v.allocations)).filter(a=>a.docId===inv.id&&(a.allocationKind==='ret'?'ret':'trade')===kind).reduce((n,a)=>n+cents(a.amount,'linked allocation'),0n);
  const receipts=list(data.journal).filter(x=>x.id===p.jeId&&x.source==='RCPT');
  const allAllocated=rows.flatMap(v=>list(v.allocations)).filter(a=>(a.allocationKind==='ret'?'ret':'trade')===kind).reduce((n,a)=>n+cents(a.amount,'all linked allocations'),0n);
  const account=kind==='ret'?'1210':'1200',credit=receipts.flatMap(r=>list(r.lines)).filter(l=>l.account===account&&l.partner===inv.customerId).reduce((n,l)=>n+cents(l.credit??0,'receipt receivable credit')-cents(l.debit??0,'receipt receivable debit'),0n);
  if(rows.length!==1||allocated!==applied||receipts.length!==1||credit!==allAllocated)error('NOTE_PAYMENT','Original payment requires linked verified receipt and allocation');
  if(kind==='ret')pRet+=applied;else pTrade+=applied;
 }
 if(pTrade!==cents(inv.paidTrade??0,'paid trade')||pRet!==cents(inv.paidRet??0,'paid retention')||pTrade>gross-ret||pRet>ret)error('NOTE_PAYMENT','Original payment counters differ from linked allocations');
 return {inv,c,mapped,gross,ret,pTrade,pRet};
}
function plan(data,{originalId,originalSnapshot,noteSnapshot,accountingDate,allocations,prior=[],today=todaySaudi()}){
 const o=source(data,originalId,originalSnapshot),kind=String(noteSnapshot.documentType);
 if(!['381','383'].includes(kind)||!String(noteSnapshot.correctionReason||'').trim()||noteSnapshot.originalNumber!==o.inv.no)error('NOTE_REFERENCE','Credit/debit note reason and original number required');
 if(!same(noteSnapshot.seller,originalSnapshot.seller)||!same(noteSnapshot.buyer,originalSnapshot.buyer))error('NOTE_PARTY','Fiscal parties differ from the immutable original');
 if(!dateOK(accountingDate)||accountingDate<o.inv.date||accountingDate>today||data.fyStart&&accountingDate<data.fyStart||['lockDate','salesLock','taxLock'].some(k=>data.settings?.[k]&&accountingDate<=data.settings[k]))error('NOTE_DATE','Correction date invalid or locked');
 const c=calculate(noteSnapshot.financial),gross=cents(c.total,'gross'),vat=cents(c.vat,'VAT');
 if(noteSnapshot.calculation&&!same(noteSnapshot.calculation,c))error('NOTE_TOTAL','Immutable correction calculation differs');
 if(noteSnapshot.storedTotals)assertTotals(noteSnapshot.storedTotals,c);
 if(gross<=0n||c.documentAdjustments.length||c.prepaid!=='0.00'||c.rounding!=='0.00')error('NOTE_POLICY','Positive correction without document adjustments/prepayments required');
 if(!Array.isArray(allocations)||allocations.length!==c.lines.length)error('NOTE_LINE','Every note line requires an exact original-line mapping');
 if(!Array.isArray(prior))error('NOTE_PRIOR','Invalid prior correction reservations');
 const claims=[],used=o.mapped.map(()=>({net:0n,quantity:0n}));
 const taxRemaining=new Map(o.c.breakdown.map(b=>[taxKey(b),{net:cents(b.taxable,'original tax base'),vat:cents(b.vat,'original VAT')}]));let prevCredit=0n,prevCreditRet=0n,prevDebit=0n,prevDebitRet=0n;
 for(const p of prior){
  const {integrityHash,...content}=p;
  if(integrityHash!==hash(content)||p.originalId!==originalId||!['381','383'].includes(p.kind)||!Array.isArray(p.claims)||!Array.isArray(p.taxBreakdown))error('NOTE_PRIOR','Prior correction reservation mismatch');
  if(p.kind==='381'){prevCredit+=cents(p.total,'prior credit');prevCreditRet+=cents(p.retention,'prior retention');}
  else{prevDebit+=cents(p.total,'prior debit');prevDebitRet+=cents(p.retention,'prior debit retention');}
  if(p.kind==='381')for(const b of p.taxBreakdown){const left=taxRemaining.get(taxKey(b));if(!left)error('NOTE_PRIOR','Prior tax treatment differs');left.net-=cents(b.taxable,'prior tax base');left.vat-=cents(b.vat,'prior VAT');}
  if(p.kind==='381')for(const a of p.claims){
   if(!Number.isSafeInteger(a.originalLineIndex)||!used[a.originalLineIndex])error('NOTE_PRIOR','Prior correction line missing');
   const u=used[a.originalLineIndex];u.net+=cents(a.net,'prior net');if(a.basis==='quantity')u.quantity+=qty(a.quantity,'prior quantity');
  }
 }
 const j=journal();
 for(const [i,l] of c.lines.entries()){
  const a=allocations[i],m=o.mapped[a?.originalLineIndex],raw=noteSnapshot.financial.lines[i];
  if(!a||!Number.isSafeInteger(a.originalLineIndex)||!m||!['price','quantity'].includes(a.basis)||m.tax!==taxKey(l)||m.unit!==raw.unitCode)error('NOTE_LINE','Original line, unit or VAT treatment mismatch');
  if(kind==='383'&&a.basis!=='price')error('NOTE_POLICY','Debit for additional physical quantity requires verified fulfillment workflow');
  const net=cents(l.net,'note line net'),n=qty(l.quantity,'note quantity'),u=used[a.originalLineIndex];
  if(net<=0n||n<=0n||n>m.quantity)error('NOTE_LINE','Positive correction quantity not exceeding original line required');
  if(kind==='381'){
   if(u.net+net>m.net||a.basis==='quantity'&&u.quantity+n>m.quantity)error('NOTE_LIMIT','Credit exceeds remaining original line amount or quantity');
   u.net+=net;if(a.basis==='quantity')u.quantity+=n;
  }
  j.add(m.account,'',kind==='381'?net:0n,kind==='383'?net:0n);
  claims.push({originalLineIndex:a.originalLineIndex,basis:a.basis,quantity:fixedQty(n),net:l.net});
 }
 if(kind==='381'&&prevCredit+gross>o.gross)error('NOTE_LIMIT','Credit exceeds remaining original gross');
 for(const b of c.breakdown){const left=taxRemaining.get(taxKey(b));if(!left||kind==='381'&&(cents(b.taxable,'tax base')>left.net||cents(b.vat,'VAT')>left.vat))error('NOTE_LIMIT','Credit exceeds remaining original taxable base or VAT');}
 // Use original gross retention proportion, not a changed current rate.
 // Allocate cumulative cents exactly so full credits cannot leave residual retention.
 const cumulative=kind==='381'?prevCredit+gross:prevDebit+gross,oldRet=kind==='381'?prevCreditRet:prevDebitRet;
 const newRet=rounded({n:cumulative*o.ret,d:o.gross},0)-oldRet;
 if(newRet<0n||newRet>gross||kind==='381'&&prevCreditRet+newRet>o.ret)error('NOTE_RETENTION','Prior retention allocation is inconsistent');
 if(newRet)active(data,'1210','asset');if(vat)active(data,'2100','liability');
 const trade=gross-newRet,dr=kind==='383';
 j.add('1200',o.inv.customerId,dr?trade:0n,dr?0n:trade);
 j.add('1210',o.inv.customerId,dr?newRet:0n,dr?0n:newRet);
 j.add('2100','',dr?0n:vat,dr?vat:0n);
 const lines=j.lines();
 if(lines.reduce((n,l)=>n+cents(l.debit,'debit'),0n)!==gross||lines.reduce((n,l)=>n+cents(l.credit,'credit'),0n)!==gross)error('NOTE_JOURNAL','Correction journal does not balance');
 const tradeBefore=o.gross-o.ret-o.pTrade-(prevCredit-prevCreditRet)+(prevDebit-prevDebitRet),retBefore=o.ret-o.pRet-prevCreditRet+prevDebitRet;
 const tradeAfter=tradeBefore+(dr?trade:-trade),retAfter=retBefore+(dr?newRet:-newRet);
 const payload={status:'LOCAL_CORRECTION_ACCOUNTING_CANDIDATE',originalId,originalNumber:o.inv.no,kind,customerId:o.inv.customerId,date:accountingDate,net:c.net,vat:c.vat,total:c.total,retention:money(newRet),claims,taxBreakdown:c.breakdown,journalLines:lines,tradeBalanceAfter:money(tradeAfter),retentionBalanceAfter:money(retAfter),customerCreditExposure:money((tradeAfter<0n?-tradeAfter:0n)+(retAfter<0n?-retAfter:0n)),balanceBasis:'PROJECTED_INCLUDING_ACTIVE_RESERVATIONS',inventoryAction:'NONE_REQUIRES_SEPARATE_VERIFIED_RETURN',officialClearanceVerified:false,postingEnabled:false};
 return {...payload,integrityHash:hash(payload)};
}
module.exports={plan};
