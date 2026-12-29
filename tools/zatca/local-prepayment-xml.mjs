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
  // BR-KSA-15 requires KSA-5 ActualDeliveryDate for type 388, not 386.
  // The ordinary builder requires a date; omit the temporary node for an
  // advance with no actual supply. Never label a planned date as delivered.
  const hasDelivery=!!input.supplyDate;
  if(!hasDelivery&&input.supplyEndDate)fail('Advance actual supply end date requires actual supply date');
  const result=generate({...input,documentType:'388',supplyDate:input.supplyDate||identity.issueDate},identity);
  if(result.calculation.rounding!=='0.00'||cents(result.calculation.total,'total')<=0n)fail('Advance rounding and nonpositive advances are unsupported');
  const d=parse(result.xml);one(d.documentElement,'cbc','InvoiceTypeCode').textContent='386';
  if(!hasDelivery)d.documentElement.removeChild(one(d.documentElement,'cac','Delivery'));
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
   // §9.5 pp24–25 explicitly illustrates earlier S=5% advances.
   // Keep the original category/rate, and restrict other category or
   // exemption changes until their accounting policy is reviewed.
   const finalTax=base.calculation.breakdown.find(x=>x.category===allocation.category&&(x.rate===rate||x.category==='S')&&x.reasonCode===b?.reasonCode&&x.reason===b?.reason);
   if(!b||!finalTax||allocation.category==='O')fail('Unsupported or mismatched advance VAT treatment');
   const n=cents(allocation.taxable,'taxable'),vat=cents(allocation.vat,'vat'),r=cents(rate,'rate');
   if(n<=0n||n>cents(b.taxable,'advance taxable')||vat>cents(b.vat,'advance VAT')||vat!==rounded({n:n*r,d:10000n},0))fail('Invalid or excessive advance VAT allocation');
   const ref=priorReferences.get(allocation.advanceId)||{invoiceId:priorInput.businessNumber.trim(),issueDate:prior.issueDate,issueTime:prior.issueTime,documentTypeCode:'386',gross:0n};
   ref.gross+=n+vat;priorReferences.set(allocation.advanceId,ref);
   rows.push({ref,advanceId:allocation.advanceId,sourceHash:source.hash,category:allocation.category,rate,taxable:money(n),vat:money(vat)});
  }
  // Conservative allocation policy: limit the taxable amount by the final
  // supply category (even when the historical standard rate differs) and
  // the gross by the current document total. Excess stays unapplied.
  for(const category of new Set(rows.map(r=>r.category))){
   const related=rows.filter(x=>x.category===category),finalRows=base.calculation.breakdown.filter(x=>x.category===category);
   if(related.reduce((n,x)=>n+cents(x.taxable,'taxable'),0n)>finalRows.reduce((n,x)=>n+cents(x.taxable,'final taxable'),0n))fail('Advance allocations exceed final VAT category');
   for(const b of finalRows)if(related.filter(x=>x.rate===b.rate).reduce((n,x)=>n+cents(x.vat,'vat'),0n)>cents(b.vat,'final VAT'))fail('Advance allocations exceed final VAT category');
  }
  rows.sort((a,b)=>a.category.localeCompare(b.category)||Number(a.rate)-Number(b.rate)||a.ref.invoiceId.localeCompare(b.ref.invoiceId));
  const prepayments=[...priorReferences.values()].sort((a,b)=>a.invoiceId.localeCompare(b.invoiceId)).map(({gross,...x})=>({...x,amount:money(gross)}));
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
  // §9.5 pp22–25: one zero adjustment line can reference several
  // advances sharing VAT category and rate. Preserve private per-source
  // allocations. If independent advance rounding would make a combined
  // KSA-32 differ from KSA-31 × rate, keep separate valid reference lines.
  const byTreatment=new Map();
  for(const row of rows){
   const key=JSON.stringify([row.category,row.rate]),group=byTreatment.get(key)||[];group.push(row);byTreatment.set(key,group);
  }
  const groups=[];
  for(const group of byTreatment.values()){
   const taxable=group.reduce((n,r)=>n+cents(r.taxable,'taxable'),0n),vat=group.reduce((n,r)=>n+cents(r.vat,'vat'),0n),r=cents(group[0].rate,'rate');
   if(vat===rounded({n:taxable*r,d:10000n},0))groups.push({category:group[0].category,rate:group[0].rate,taxable:money(taxable),vat:money(vat),refs:group.map(x=>x.ref)});
   else for(const row of group)groups.push({...row,refs:[row.ref]});
  }
  // §9.6 header breakdown covers every rate on a classified line.
  // A historical S rate introduced by a zero adjustment line has zero
  // current taxable amount and zero VAT; never add prior tax to header VAT.
  const headerTaxes=Array.from(root.childNodes).filter(n=>n.nodeType===1&&n.namespaceURI===NS.cac&&n.localName==='TaxTotal'&&Array.from(n.childNodes).some(c=>c.nodeType===1&&c.namespaceURI===NS.cac&&c.localName==='TaxSubtotal'));
  if(headerTaxes.length!==1)fail('Expected exactly one document VAT breakdown');
  const headerKeys=new Set(base.calculation.breakdown.map(b=>JSON.stringify([b.category,b.rate])));
  for(const row of groups){
   const key=JSON.stringify([row.category,row.rate]);if(headerKeys.has(key))continue;
   if(row.category!=='S')fail('Historical non-standard rate change requires review');
   const subtotal=a(headerTaxes[0],'TaxSubtotal');amt(subtotal,'TaxableAmount','0.00');amt(subtotal,'TaxAmount','0.00');category(subtotal,'TaxCategory',row);headerKeys.add(key);
  }
  let id=base.calculation.lines.length;
  for(const row of groups){
   const l=a(root,'InvoiceLine');c(l,'ID',++id);c(l,'InvoicedQuantity','0.00',{unitCode:'PCE'});amt(l,'LineExtensionAmount','0.00');
   for(const sourceRef of row.refs){const ref=a(l,'DocumentReference');c(ref,'ID',sourceRef.invoiceId);c(ref,'IssueDate',sourceRef.issueDate);c(ref,'IssueTime',sourceRef.issueTime);c(ref,'DocumentTypeCode','386');}
   const tax=a(l,'TaxTotal');amt(tax,'TaxAmount','0.00');amt(tax,'RoundingAmount','0.00');
   const sub=a(tax,'TaxSubtotal');amt(sub,'TaxableAmount',row.taxable);amt(sub,'TaxAmount',row.vat);category(sub,'TaxCategory',row);
   const item=a(l,'Item');c(item,'Name','Prepayment adjustment');category(item,'ClassifiedTaxCategory',row);
   amt(a(l,'Price'),'PriceAmount','0.00');
  }
  const xml=serializer.serializeToString(d),validationResult=xsd(xml);
  return {status:'LOCAL_FINAL_PREPAYMENT_XML_CANDIDATE',xml,invoiceHash:invoiceHash(xml),integrityHash:sha(xml),validation:validationResult,calculation,prepayments,allocationCount:rows.length,adjustmentLineCount:groups.length,privateAllocations:rows.map(({ref,...row})=>({...row,invoiceId:ref.invoiceId,issueDate:ref.issueDate,issueTime:ref.issueTime})),...noExternal};
 }
 return Object.freeze({advance,final});
}
