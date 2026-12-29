'use strict';
// Local standard-document builder. The official SDK and XSD are a separate
// required gate; generating well-formed XML alone never authorizes issuance.
const {DOMImplementation,XMLSerializer}=require('@xmldom/xmldom');
const {calculate,compareTotals}=require('./zatca-money');
const {checkSeller,checkBuyer,normalizeParty}=require('./zatca-validation');
const {xmlExemptionText}=require('./zatca-exemption-text');
const NS=Object.freeze({ubl:'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',cbc:'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',cac:'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',ext:'urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2'});
const fail=(rule,field,message)=>{throw Object.assign(Error(message),{rule,field});};
const required=(x,field,max=1000)=>{if(typeof x!=='string'||!x.trim()||[...x].length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(x))fail('FIELD',field,'Missing or invalid '+field);return x.trim();};
const day=(x,field)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(x||'')||!Number.isFinite(Date.parse(x+'T00:00:00Z'))||new Date(x+'T00:00:00Z').toISOString().slice(0,10)!==x)fail('BR-KSA-F-01',field,'Valid Gregorian date required');return x;};
// ZATCA XML Implementation Standard v1.2 (May 2023), p.47:
 // BR-KSA-04 applies to BT-2 / cbc:IssueDate, not to the business supply date.
 // The builder reads server time; a pure helper accepts observation time for
 // repeatable boundary tests only, never an issuance override.
function validateIssueDate(issued,observedAt=Date.now()){
 day(issued,'issueDate');
 if(!Number.isFinite(observedAt))fail('BR-KSA-04','issueDate','Trusted issuance clock unavailable');
 const now=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(observedAt);
 const date=Object.fromEntries(now.map(({type,value})=>[type,value]));
 const today=date.year+'-'+date.month+'-'+date.day;
 if(issued>today)fail('BR-KSA-04','issueDate','Document issue date cannot be in the future');
 return issued;
}
function generate(input,identity){
 const type=String(input.documentType||'');if(!['388','381','383'].includes(type))fail('BR-KSA-05','documentType','Unsupported standard document type');
 const flags=input.flags,keys=['thirdParty','nominal','exported','summary','selfBilled'];
 if(!flags||keys.some(k=>typeof flags[k]!=='boolean'))fail('BR-KSA-06','flags','Explicit transaction flags required');
 if(flags.exported&&flags.selfBilled)fail('BR-KSA-07','flags','Self-billing is not allowed for exports');
 // Do not emit special transactions before their additional business and tax
 // requirements have been mapped. Export is supported at the XML-field level.
 if(flags.thirdParty||flags.nominal||flags.summary||flags.selfBilled)fail('UNVERIFIED_TRANSACTION','flags','Special transaction mapping is not enabled');
 const calc=calculate(input.financial);
 if(calc.prepaid!=='0.00')fail('BR-KSA-73','prepayments','Prepayment XML mapping is not enabled');
 const differences=compareTotals(calc,input.storedTotals||{});
 if(differences.length)throw Object.assign(Error('Fiscal totals differ from the ERP invoice'),{rule:'BR-CO-10/16',differences});
 const errors=[...checkSeller(input.seller).map(e=>({...e,party:'seller'})),...checkBuyer(input.buyer,{exported:flags.exported,exemptionCodes:calc.breakdown.map(x=>x.reasonCode)}).map(e=>({...e,party:'buyer'}))];
 if(errors.length)throw Object.assign(Error('Seller or buyer fiscal information is incomplete'),{errors});
 const number=required(input.businessNumber,'businessNumber',127);
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(identity.uuid||''))fail('BR-KSA-03','uuid','UUID v4 required');
 if(!Number.isSafeInteger(identity.icv)||identity.icv<=0)fail('ICV','icv','Positive counter required');
 if(!/^(?:[A-Za-z0-9+/]{43}=|[A-Za-z0-9+/]{86}==)$/.test(identity.pih||''))fail('BR-KSA-26','pih','Valid previous invoice hash required');
 validateIssueDate(identity.issueDate);if(!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\dZ?$/.test(identity.issueTime||''))fail('BR-KSA-F-02','issueTime','Valid issue time required');
 if(type==='388'||input.supplyDate)day(input.supplyDate,'supplyDate');
 if(input.supplyEndDate&&(!input.supplyDate||day(input.supplyEndDate,'supplyEndDate')<input.supplyDate))fail('SUPPLY_DATE','supplyEndDate','Supply period end precedes start');
 if(type!=='388'){required(input.originalNumber,'originalNumber',127);required(input.correctionReason,'correctionReason');if(!input.paymentMeans)fail('BR-49','paymentMeans','Payment means code required on a note');}
 // These are explicitly supported common ERP payment means, not the entire UN list.
 if(input.paymentMeans&&!['1','10','30','42','48','49','54','55','57','58','59','97','ZZZ'].includes(input.paymentMeans))fail('BR-KSA-16','paymentMeans','Unsupported payment means code');
 const doc=new DOMImplementation().createDocument(NS.ubl,'Invoice',null),root=doc.documentElement;
 for(const p of ['cbc','cac','ext'])root.setAttributeNS('http://www.w3.org/2000/xmlns/','xmlns:'+p,NS[p]);
 const add=(parent,p,name,value,attrs={})=>{const el=doc.createElementNS(NS[p],p+':'+name);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));if(value!==undefined)el.appendChild(doc.createTextNode(String(value)));parent.appendChild(el);return el;};
 const c=(parent,name,value,attrs)=>add(parent,'cbc',name,value,attrs),a=(parent,name)=>add(parent,'cac',name);
 const amt=(parent,name,value)=>c(parent,name,value,{currencyID:'SAR'});
 const optional=(p,key,v)=>{if(v)c(p,key,v);};
 function party(parent,name,raw){
  const p=normalizeParty(raw),pa=a(a(parent,name),'Party');
  if(p.idNumber)c(a(pa,'PartyIdentification'),'ID',p.idNumber,{schemeID:p.idScheme});
  const address=a(pa,'PostalAddress');
  c(address,'StreetName',p.street);optional(address,'BuildingNumber',p.building);optional(address,'PlotIdentification',p.additional);
  optional(address,'CitySubdivisionName',p.district);c(address,'CityName',p.city);optional(address,'PostalZone',p.postal);optional(address,'CountrySubentity',p.region);
  c(a(address,'Country'),'IdentificationCode',p.country);
  if(p.vatNo){const tax=a(pa,'PartyTaxScheme');c(tax,'CompanyID',p.vatNo);c(a(tax,'TaxScheme'),'ID','VAT');}
  c(a(pa,'PartyLegalEntity'),'RegistrationName',p.name);
 }
 function category(parent,name,t,reason=false){
  const cat=a(parent,name);c(cat,'ID',t.category);
  if(t.category!=='O')c(cat,'Percent',t.rate); // BR-KSA-11/12/13: if supplied, O rate must be zero
  if(reason){optional(cat,'TaxExemptionReasonCode',t.reasonCode);optional(cat,'TaxExemptionReason',xmlExemptionText(t));}
  c(a(cat,'TaxScheme'),'ID','VAT');
 }
 function allowance(parent,x,docLevel){
  const ac=a(parent,'AllowanceCharge');c(ac,'ChargeIndicator',x.charge?'true':'false');optional(ac,'AllowanceChargeReasonCode',x.reasonCode);optional(ac,'AllowanceChargeReason',x.reason);
  if(x.percent!==undefined)c(ac,'MultiplierFactorNumeric',x.percent);amt(ac,'Amount',x.amount);if(x.base!==undefined)amt(ac,'BaseAmount',x.base);
  if(docLevel)category(ac,'TaxCategory',x);
 }
 c(root,'ProfileID','reporting:1.0');c(root,'ID',number);c(root,'UUID',identity.uuid);
 c(root,'IssueDate',identity.issueDate);c(root,'IssueTime',identity.issueTime);
 c(root,'InvoiceTypeCode',type,{name:'01'+keys.map(k=>flags[k]?'1':'0').join('')});
 c(root,'DocumentCurrencyCode','SAR');c(root,'TaxCurrencyCode','SAR');
 if(type!=='388')c(a(a(root,'BillingReference'),'InvoiceDocumentReference'),'ID',input.originalNumber);
 const icv=a(root,'AdditionalDocumentReference');c(icv,'ID','ICV');c(icv,'UUID',identity.icv);
 const pih=a(root,'AdditionalDocumentReference');c(pih,'ID','PIH');c(a(pih,'Attachment'),'EmbeddedDocumentBinaryObject',identity.pih,{mimeCode:'text/plain'});
 party(root,'AccountingSupplierParty',input.seller);party(root,'AccountingCustomerParty',input.buyer);
 if(input.supplyDate){const d=a(root,'Delivery');c(d,'ActualDeliveryDate',input.supplyDate);optional(d,'LatestDeliveryDate',input.supplyEndDate);}
 if(input.paymentMeans){const pm=a(root,'PaymentMeans');c(pm,'PaymentMeansCode',input.paymentMeans);if(type!=='388')c(pm,'InstructionNote',input.correctionReason);}
 for(const x of calc.documentAdjustments)allowance(root,x,true);
 amt(a(root,'TaxTotal'),'TaxAmount',calc.vat);
 const tt=a(root,'TaxTotal');amt(tt,'TaxAmount',calc.vat);
 for(const b of calc.breakdown){const s=a(tt,'TaxSubtotal');amt(s,'TaxableAmount',b.taxable);amt(s,'TaxAmount',b.vat);category(s,'TaxCategory',b,true);}
 const totals=a(root,'LegalMonetaryTotal');
 for(const [k,v] of [['LineExtensionAmount',calc.lineTotal],['TaxExclusiveAmount',calc.net],['TaxInclusiveAmount',calc.total],['AllowanceTotalAmount',calc.allowanceTotal],['ChargeTotalAmount',calc.chargeTotal],['PrepaidAmount',calc.prepaid],['PayableRoundingAmount',calc.rounding],['PayableAmount',calc.payable]])amt(totals,k,v);
 for(const [i,l] of calc.lines.entries()){
  const source=input.financial.lines[i],li=a(root,'InvoiceLine'),unit=required(source.unitCode,'lines['+i+'].unitCode',3);
  // KSA recommends UNECE Rec 20; names are not substituted for explicit unit codes.
  if(!/^[A-Z0-9]{2,3}$/.test(unit))fail('BR-CL-23','unitCode','Explicit unit code required');
  c(li,'ID',String(i+1));c(li,'InvoicedQuantity',l.quantity,{unitCode:unit});amt(li,'LineExtensionAmount',l.net);
  for(const x of l.adjustments)allowance(li,x,false);
  const t=a(li,'TaxTotal');amt(t,'TaxAmount',l.vat);amt(t,'RoundingAmount',l.total);
  const item=a(li,'Item');c(item,'Name',required(source.description,'lines['+i+'].description'));category(item,'ClassifiedTaxCategory',l);
  const price=a(li,'Price');amt(price,'PriceAmount',l.unitNetPrice);c(price,'BaseQuantity',l.baseQuantity,{unitCode:unit});
 }
 return {xml:'<?xml version="1.0" encoding="UTF-8"?>'+new XMLSerializer().serializeToString(doc),calculation:calc,status:'LOCAL_GENERATED_NOT_SDK_VALIDATED'};
}
module.exports={generate,validateIssueDate,NS};
