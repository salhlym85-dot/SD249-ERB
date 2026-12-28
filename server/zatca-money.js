'use strict';
// Exact monetary arithmetic for new Phase 2 fiscal snapshots only.
// XML v1.2 §9.3–10, BR-CO-10–18, BR-S-06–10, KSA-51/52/53.
// No mutation of the existing ERP's historical line or journal amounts.
const fail=(rule,field,message)=>{throw Object.assign(new Error(message),{rule,field});};
const pow=n=>10n**BigInt(n);
const R=(n,d=1n)=>{if(d<=0n)throw Error('Invalid decimal denominator');return {n,d};};
function decimal(v,field,scale=12,negative=false){
 if(typeof v!=='string'&&typeof v!=='number')fail('DECIMAL',field,'Decimal amount required');
 const t=String(v).trim(),m=/^(-?)(\d{1,15})(?:\.(\d+))?$/.exec(t);
 if(!m||m[3]?.length>scale||(!negative&&m[1]))fail('DECIMAL',field,'Invalid decimal amount or precision');
 const f=m[3]||'',n=BigInt(m[2]+f)*(m[1]?-1n:1n);return R(n,pow(f.length));
}
const plus=(a,b)=>R(a.n*b.d+b.n*a.d,a.d*b.d);
const minus=(a,b)=>R(a.n*b.d-b.n*a.d,a.d*b.d);
const times=(a,b)=>R(a.n*b.n,a.d*b.d);
const div=(a,b)=>{if(b.n<=0n)throw Error('Positive divisor required');return R(a.n*b.d,a.d*b.n);};
const eq=(a,b)=>a.n*b.d===b.n*a.d;
function rounded(r,scale=2){const sign=r.n<0n?-1n:1n,n=(r.n<0n?-r.n:r.n)*pow(scale);return sign*((n*2n+r.d)/(r.d*2n));}
const money=n=>{const sign=n<0n?'-':'',v=n<0n?-n:n;return sign+(v/100n)+'.'+String(v%100n).padStart(2,'0');};
function fixed(n,scale){const sign=n<0n?'-':'',v=n<0n?-n:n,base=pow(scale);return sign+(v/base)+'.'+String(v%base).padStart(scale,'0');}
const cents=(v,f,negative=false)=>rounded(decimal(v,f,2,negative));
const safe=n=>{if(n>9007199254740991n||n< -9007199254740991n)fail('MONETARY_RANGE','total','Amount exceeds safe ERP monetary range');return n;};
const DECIMAL_ZERO=R(0n),R100=R(100n);
const exemption=Object.freeze({
 E:Object.freeze(['VATEX-SA-29','VATEX-SA-29-7','VATEX-SA-30']),
 Z:Object.freeze(['VATEX-SA-32','VATEX-SA-33','VATEX-SA-34-1','VATEX-SA-34-2','VATEX-SA-34-3','VATEX-SA-34-4','VATEX-SA-34-5','VATEX-SA-35','VATEX-SA-36','VATEX-SA-EDU','VATEX-SA-HEA','VATEX-SA-MLTRY']),
 O:Object.freeze(['VATEX-SA-OOS'])
});
function treatment(v,path){
 const category=v.category||v.cat,rate=decimal(v.rate,path+'.rate',2),reasonCode=String(v.reasonCode||'').trim(),reason=String(v.reason||'').trim();
 if(!['S','Z','E','O'].includes(category))fail('BR-KSA-18',path+'.category','Unsupported VAT category');
 if(rate.n>100n*rate.d||(category==='S'?rate.n===0n:rate.n!==0n))fail('BR-KSA-DEC-02',path+'.rate','VAT rate is inconsistent with the category');
 if(category==='S'&&(reasonCode||reason))fail('BR-S-10',path+'.reasonCode','Standard-rated VAT cannot have an exemption reason');
 if(category!=='S'&&!exemption[category].includes(reasonCode))fail('BR-KSA-23/24/69',path+'.reasonCode','Select the official exemption/exception reason code');
 if(category==='O'&&!reason)fail('VATEX-SA-OOS',path+'.reason','Out-of-scope reason text is required');
 return {category,rate:fixed(rounded(rate),2),rateValue:rate,reasonCode,reason};
}
function adjustments(rows,path,withTax){
 if(rows===undefined)return [];if(!Array.isArray(rows)||rows.length>500)fail('ALLOWANCE_CHARGE',path,'Invalid allowance or charge list');
 return rows.map((x,i)=>{
  const p=path+'['+i+']',amount=cents(x.amount,p+'.amount');if(amount<=0n)fail('ALLOWANCE_CHARGE',p+'.amount','Allowance or charge must be positive');
  const reasonCode=String(x.reasonCode||'').trim(),reason=String(x.reason||'').trim();
  if(typeof x.charge!=='boolean')fail('ALLOWANCE_CHARGE',p+'.charge','Charge or allowance indicator required');
  if(x.charge&&(!reasonCode||!reason))fail('BR-KSA-19/20/21',p+'.reason','A charge requires a reason code and text');
  if(!x.charge&&!reasonCode&&!reason)fail('ALLOWANCE_REASON',p+'.reason','Allowance reason is required');
  const basePresent=x.base!==undefined,percentPresent=x.percent!==undefined;if(basePresent!==percentPresent)fail('ALLOWANCE_PERCENT',p,'Base and percentage must be supplied together');
  let base,percent;
  if(basePresent){base=decimal(x.base,p+'.base',2);percent=decimal(x.percent,p+'.percent',2);if(percent.n>100n*percent.d||rounded(div(times(base,percent),R100))!==amount)fail('ALLOWANCE_PERCENT',p,'Allowance amount differs from base multiplied by percentage');}
  return {charge:x.charge,amount:money(amount),amountCents:amount,reasonCode,reason,...(basePresent?{base:money(rounded(base)),percent:fixed(rounded(percent),2)}:{}),...(withTax?{tax:treatment({category:x.category,rate:x.rate,reasonCode:x.exemptionReasonCode,reason:x.exemptionReason},p)}:{})};
 });
}
const tax=(n,rate)=>rounded(div(times(R(n,100n),rate),R100));
function calculate(input){
 if(!Array.isArray(input?.lines)||!input.lines.length||input.lines.length>10000)fail('BR-16','lines','At least one valid invoice line is required');
 // SAR-only accounting is the existing ERP workflow. Other currencies
 // require a verified exchange-rate/BT-111 implementation before issuance.
 if(input.currency&&input.currency!=='SAR')fail('CURRENCY','currency','Non-SAR issuance is not enabled');
 const categoryRows=new Map(),addTax=(t,n)=>{
  const k=t.category+'|'+t.rate,old=categoryRows.get(k);
  if(old&&(old.reasonCode!==t.reasonCode||old.reason!==t.reason))fail('BR-CO-18','reasonCode','Conflicting exemption explanations for the same VAT breakdown');
  const x=old||{...t,net:0n};x.net+=n;categoryRows.set(k,x);
 };
 let totalLines=0n,allowanceTotal=0n,chargeTotal=0n;
 const lines=input.lines.map((l,i)=>{
  const path='lines['+i+']',t=treatment(l,path),qty=decimal(l.quantity??l.qty,path+'.quantity',8),base=decimal(l.baseQuantity??'1',path+'.baseQuantity',8);
  if(qty.n<=0n||base.n<=0n)fail('QUANTITY',path+'.quantity','Quantity and price base must be positive');
  let price=decimal(l.unitPrice??l.price,path+'.unitPrice',12);
  let netPrice=price;
  if(l.taxInclusive===true)netPrice=div(price,plus(R(1n),div(t.rateValue,R100)));
  else if(l.taxInclusive!==undefined&&l.taxInclusive!==false)fail('PRICE',path+'.taxInclusive','Tax inclusive flag must be boolean');
  // Use the exact serialized net price for the line extension equation.
  const unitNet=rounded(netPrice,12),unit=R(unitNet,pow(12)),a=adjustments(l.adjustments,path+'.adjustments',false);
  let unrounded=div(times(qty,unit),base);for(const j of a)unrounded=plus(unrounded,R((j.charge?1n:-1n)*j.amountCents,100n));
  if(unrounded.n<0n)fail('NEGATIVE_LINE',path,'Line net cannot be negative');
  const net=safe(rounded(unrounded)),vat=safe(tax(net,t.rateValue)),total=safe(net+vat);totalLines+=net;addTax(t,net);
  return {quantity:String(l.quantity??l.qty),baseQuantity:String(l.baseQuantity??'1'),unitNetPrice:fixed(unitNet,12).replace(/\.?0+$/,'' )||'0',
   category:t.category,rate:t.rate,reasonCode:t.reasonCode,reason:t.reason,net:money(net),vat:money(vat),total:money(total),
   adjustments:a.map(({amountCents,...item})=>item)};
 });
 const documentAdjustments=adjustments(input.adjustments,'adjustments',true);
 for(const a of documentAdjustments){if(a.charge)chargeTotal+=a.amountCents;else allowanceTotal+=a.amountCents;addTax(a.tax,a.charge?a.amountCents:-a.amountCents);}
 if([...categoryRows.values()].some(x=>x.category==='O')&&documentAdjustments.some(x=>!x.charge&&x.tax.category!=='O'))fail('BR-O-13','adjustments','Out-of-scope breakdown cannot coexist with a document allowance of another category');
 let vatTotal=0n;const breakdown=[...categoryRows.values()].sort((a,b)=>a.category.localeCompare(b.category)||a.rate.localeCompare(b.rate)).map(t=>{
  if(t.net<0n)fail('BR-S-08','adjustments','Category taxable amount cannot be negative');
  const vat=safe(tax(t.net,t.rateValue));vatTotal+=vat;
  return {category:t.category,rate:t.rate,reasonCode:t.reasonCode,reason:t.reason,taxable:money(t.net),vat:money(vat)};
 });
 const net=safe(totalLines-allowanceTotal+chargeTotal),vat=safe(vatTotal),total=safe(net+vat);
 if(net<0n)fail('BR-CO-13','total','Tax exclusive total cannot be negative');
 const prepayments=input.prepayments||[];if(!Array.isArray(prepayments))fail('BR-KSA-73','prepayments','Invalid prepayment references');
 let prepaid=0n;const seen=new Set();
 for(const [i,p] of prepayments.entries()){
  if(!p.invoiceId||seen.has(p.invoiceId)||!/^\d{4}-\d{2}-\d{2}$/.test(p.issueDate||'')||!Number.isFinite(Date.parse(p.issueDate+'T00:00:00Z'))||new Date(p.issueDate+'T00:00:00Z').toISOString().slice(0,10)!==p.issueDate||!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\dZ?$/.test(p.issueTime||'')||p.documentTypeCode!=='386')fail('BR-KSA-73','prepayments['+i+']','Actual prepayment invoice reference required');
  seen.add(p.invoiceId);const n=cents(p.amount,'prepayments['+i+'].amount');if(n<=0n)fail('BR-KSA-73','prepayments','Prepayment must be positive');prepaid+=n;
 }
 const rounding=cents(input.rounding??'0','rounding',true),payable=safe(total-prepaid+rounding);
 if(prepaid>total||payable<0n)fail('BR-CO-16','payable','Prepayment or rounding exceeds the payable amount');
 return {currency:'SAR',lines,breakdown,documentAdjustments:documentAdjustments.map(({amountCents,tax,...x})=>({...x,category:tax.category,rate:tax.rate,reasonCodeTax:tax.reasonCode,reasonTax:tax.reason})),
  lineTotal:money(safe(totalLines)),allowanceTotal:money(safe(allowanceTotal)),chargeTotal:money(safe(chargeTotal)),net:money(net),vat:money(vat),total:money(total),prepaid:money(prepaid),rounding:money(rounding),payable:money(payable)};
}
// Do not change a pre-existing ledger or historical invoice to reconcile a
// fiscal calculation. Block and report the actual differences instead.
function compareTotals(calculation,stored){
 const issues=[];for(const field of ['net','vat','total']){
  try{if(cents(stored[field],field)!==cents(calculation[field],field))issues.push({field,expected:calculation[field],actual:String(stored[field])});}
  catch(_){issues.push({field,expected:calculation[field],actual:'invalid'});}
 }
 return issues;
}
module.exports={calculate,compareTotals,decimal,rounded,money,exemption};
