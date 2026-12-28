// Offline candidate under XML v1.2 §9.5, BR-KSA-73–80/82.
// Type 386 is mandatory for advance invoices. Neither advance issuance nor
// allocation consumption/accounting is enabled by this isolated utility.
import {DOMParser,XMLSerializer} from '@xmldom/xmldom';
import builder from '../../server/zatca-ubl.js';
import moneyEngine from '../../server/zatca-money.js';
import validation from '../../server/zatca-validation.js';
import {makeValidator} from '../../server/zatca-xsd-node.mjs';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';
import {createHash} from 'node:crypto';
const {NS,generate}=builder,{calculate,decimal,rounded,money}=moneyEngine;
const fail=m=>{throw Object.assign(Error(m),{rule:'LOCAL_PREPAYMENT_CANDIDATE'});};
const cents=(v,f)=>rounded(decimal(v,f,2));
const sha=v=>createHash('sha256').update(v,'utf8').digest('hex');
const parser=new DOMParser({onError:(level,msg)=>{throw Error(level+': '+msg);}});
const serializer=new XMLSerializer();
const parse=xml=>parser.parseFromString(xml,'application/xml');
const one=(p,ns,name)=>{const a=Array.from(p.childNodes).filter(n=>n.nodeType===1&&n.namespaceURI===NS[ns]&&n.localName===name);if(a.length!==1)fail('Expected exactly one '+name);return a[0];};
const party=p=>{const a=validation.normalizeParty(p);return JSON.stringify([a.country,a.vatNo,a.idScheme,a.idNumber]);};
const dateTime=i=>{const t=Date.parse(i.issueDate+'T'+i.issueTime+(/Z$/.test(i.issueTime)?'':'+03:00'));if(!Number.isFinite(t))fail('Invalid issue time');return t;};
const ensureNormal=(input,kind)=>{
 if(!input||input.documentType!==kind||Object.values(input.flags||{}).some(Boolean))fail('Only ordinary domestic standard test documents supported');
 if(input.financial?.prepayments?.length)fail('Supply references only through offline allocations');
};
const noExternal=Object.freeze({officialClearanceVerified:false,postingEnabled:false,transmissionEnabled:false,customerDeliveryEnabled:false,sequenceConsumed:false});
export function createPrepaymentCandidate({isolatedTest,environment,schemaDir}={}){
 if(process.env.NODE_ENV!=='test'||isolatedTest!==true||!['sandbox','simulation'].includes(environment))fail('Offline synthetic test only');
 const xsd=makeValidator(schemaDir),sources=new Map(),seenNumbers=new Set(),identities=new Set();
 function advance(input,identity){
  ensureNormal(input,'386');
  if(identities.has(identity.uuid?.toLowerCase())||seenNumbers.has(input.businessNumber?.trim()))fail('Duplicate advance identity or number');
  const result=generate({...input,documentType:'388'},identity);
  if(result.calculation.rounding!=='0.00'||cents(result.calculation.total,'total')<=0n)fail('Advance rounding and nonpositive advances are unsupported');
  const d=parse(result.xml);one(d.documentElement,'cbc','InvoiceTypeCode').textContent='386';
  const xml=serializer.serializeToString(d),validationResult=xsd(xml),hash=invoiceHash(xml),integrityHash=sha(xml);
  sources.set(identity.uuid.toLowerCase(),{input:structuredClone(input),identity:structuredClone(identity),calculation:result.calculation,xml,hash,integrityHash});
  identities.add(identity.uuid.toLowerCase());seenNumbers.add(input.businessNumber.trim());
  return {status:'LOCAL_ADVANCE_386_XML_CANDIDATE',id:identity.uuid.toLowerCase(),xml,invoiceHash:hash,integrityHash,validation:validationResult,calculation:structuredClone(result.calculation),...noExternal};
 }
 function final(input,identity,allocations){
  ensureNormal(input,'388');
  if(identities.has(identity.uuid?.toLowerCase())||seenNumbers.has(input.businessNumber?.trim()))fail('Final identity and number must differ from advances');
  const base=generate(input,identity);
  if(!Array.isArray(allocations)||!allocations.length||allocations.length>500)fail('Explicit advance allocations required');
  const priorReferences=new Map(),seen=new Set(),rows=[];
  for(const allocation of allocations){
   const source=sources.get(allocation?.advanceId);
   if(!source)fail('Unknown or cross-environment candidate advance');
   const {identity:prior,calculation:previous,input:priorInput}=source;
   if(source.integrityHash!==sha(source.xml)||source.hash!==invoiceHash(source.xml))fail('Advance XML integrity mismatch');
   if(prior.icv>=identity.icv||dateTime(prior)>dateTime(identity))fail('Advance must precede final invoice');
   if(party(priorInput.seller)!==party(input.seller)||party(priorInput.buyer)!==party(input.buyer))fail('Advance parties differ');
   const rate=money(cents(allocation.rate,'taxRate')),key=JSON.stringify([allocation.advanceId,allocation.category,rate]);
   if(seen.has(key))fail('Duplicate advance VAT allocation');seen.add(key);
   const b=previous.breakdown.find(x=>x.category===allocation.category&&x.rate===rate);
   // Different rates/categories need additional header and accounting mapping.
   const finalTax=base.calculation.breakdown.find(x=>x.category===allocation.category&&x.rate===rate&&x.reasonCode===b?.reasonCode&&x.reason===b?.reason);
   if(!b||!finalTax||allocation.category==='O')fail('Unsupported or mismatched advance VAT treatment');
   const n=cents(allocation.taxable,'taxable'),vat=cents(allocation.vat,'vat'),r=cents(rate,'rate');
   if(n<=0n||n>cents(b.taxable,'advance taxable')||vat>cents(b.vat,'advance VAT')||vat!==rounded({n:n*r,d:10000n},0))fail('Invalid or excessive advance VAT allocation');
   const ref=priorReferences.get(allocation.advanceId)||{invoiceId:priorInput.businessNumber.trim(),issueDate:prior.issueDate,issueTime:prior.issueTime,documentTypeCode:'386',gross:0n};
   ref.gross+=n+vat;priorReferences.set(allocation.advanceId,ref);
   rows.push({ref,category:allocation.category,rate,taxable:money(n),vat:money(vat)});
  }
  for(const b of base.calculation.breakdown){
   const related=rows.filter(x=>x.category===b.category&&x.rate===b.rate);
   if(related.reduce((n,x)=>n+cents(x.taxable,'taxable'),0n)>cents(b.taxable,'final taxable')||related.reduce((n,x)=>n+cents(x.vat,'vat'),0n)>cents(b.vat,'final VAT'))fail('Advance allocations exceed final VAT category');
  }
  const prepayments=[...priorReferences.values()].map(({gross,...x})=>({...x,amount:money(gross)}));
  const calculation=calculate({...input.financial,prepayments});
  const d=parse(base.xml),root=d.documentElement,totals=one(root,'cac','LegalMonetaryTotal');
  one(totals,'cbc','PrepaidAmount').textContent=calculation.prepaid;
  one(totals,'cbc','PayableAmount').textContent=calculation.payable;
  const add=(parent,p,n,value,attributes={})=>{
   const e=d.createElementNS(NS[p],p+':'+n);for(const [k,v] of Object.entries(attributes))e.setAttribute(k,v);
   if(value!==undefined)e.appendChild(d.createTextNode(String(value)));parent.appendChild(e);return e;
  };
  const c=(p,n,v,at)=>add(p,'cbc',n,v,at),a=(p,n)=>add(p,'cac',n),amt=(p,n,v)=>c(p,n,v,{currencyID:'SAR'});
  const category=(parent,name,row)=>{const x=a(parent,name);c(x,'ID',row.category);c(x,'Percent',row.rate);c(a(x,'TaxScheme'),'ID','VAT');};
  let id=base.calculation.lines.length;
  for(const row of rows){
   const l=a(root,'InvoiceLine');c(l,'ID',++id);c(l,'InvoicedQuantity','0.00',{unitCode:'PCE'});amt(l,'LineExtensionAmount','0.00');
   const ref=a(l,'DocumentReference');c(ref,'ID',row.ref.invoiceId);c(ref,'IssueDate',row.ref.issueDate);c(ref,'IssueTime',row.ref.issueTime);c(ref,'DocumentTypeCode','386');
   const tax=a(l,'TaxTotal');amt(tax,'TaxAmount','0.00');amt(tax,'RoundingAmount','0.00');
   const sub=a(tax,'TaxSubtotal');amt(sub,'TaxableAmount',row.taxable);amt(sub,'TaxAmount',row.vat);category(sub,'TaxCategory',row);
   const item=a(l,'Item');c(item,'Name','Prepayment adjustment');category(item,'ClassifiedTaxCategory',row);
   amt(a(l,'Price'),'PriceAmount','0.00');
  }
  const xml=serializer.serializeToString(d),validationResult=xsd(xml);
  return {status:'LOCAL_FINAL_PREPAYMENT_XML_CANDIDATE',xml,invoiceHash:invoiceHash(xml),integrityHash:sha(xml),validation:validationResult,calculation,prepayments,allocationCount:rows.length,...noExternal};
 }
 return Object.freeze({advance,final});
}
