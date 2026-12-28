'use strict';
// ZATCA XML Implementation Standard v1.2 (19 May 2023), pp. 48–58,
// and the matching Data Dictionary. Format validation is NOT VAT registration verification.
const COUNTRY_CODES=new Set(require('./zatca-countries'));
const SELLER_SCHEMES=Object.freeze(['CRN','MOM','MLS','700','SAG','OTH']);
const BUYER_SCHEMES=Object.freeze(['TIN','CRN','MOM','MLS','700','SAG','NAT','GCC','IQA','PAS','OTH']);
const LABELS={name:['Legal name','الاسم النظامي'],vatNo:['VAT number','الرقم الضريبي'],idScheme:['Identification type','نوع المعرّف'],
 idNumber:['Identification number','رقم المعرّف'],street:['Street','اسم الشارع'],building:['Building number','رقم المبنى'],
 district:['District','الحي'],city:['City','المدينة'],postal:['Postal code','الرمز البريدي'],country:['Country code','رمز الدولة'],
 vatRegistered:['VAT registration status','حالة التسجيل الضريبي'],exported:['Export transaction flag','نوع معاملة التصدير']};
const text=v=>typeof v==='string'||typeof v==='number'?String(v).trim():'';
const digits=v=>text(v).replace(/[٠-٩]/g,c=>'٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[۰-۹]/g,c=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(c));
const saudiVat=v=>/^3\d{13}3$/.test(digits(v));
const issue=(field,rule,problem='invalid')=>{
 const [en,ar]=LABELS[field];const message=problem==='missing'?['is missing','غير موجود']:problem==='forbidden'?['must not be supplied for this transaction','لا يجوز إدراجه في هذه المعاملة']:['is not valid','غير صحيح'];
 return {field,rule,en:en+' '+message[0],ar:ar+' '+message[1]};
};
const required=(party,fields,rule)=>fields.filter(f=>!text(party[f])).map(f=>issue(f,rule,'missing'));
const validText=(s,max)=>!!s&&[...s].length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(s);
function lengthChecks(party){
 return [['name',1000],['street',1000],['city',127],['district',127]].filter(([f,n])=>text(party[f])&&!validText(text(party[f]),n)).map(([f])=>issue(f,'BR-KSA-F-06'));
}
function identification(party,schemes,rule,{optional=false}={}){
 const out=[],scheme=text(party.idScheme).toUpperCase(),number=text(party.idNumber);
 if(optional&&!scheme&&!number)return out;
 if(!schemes.includes(scheme))out.push(issue('idScheme',rule,scheme?'invalid':'missing'));
 if(!/^[A-Za-z0-9]+$/.test(number))out.push(issue('idNumber',rule,number?'invalid':'missing'));
 return out;
}
function vat(party,rule,optional=false){
 const value=text(party.vatNo);if(!value&&optional)return [];
 return saudiVat(value)?[]:[issue('vatNo',rule,value?'invalid':'missing')];
}
function country(party){
 const c=text(party.country).toUpperCase();
 return COUNTRY_CODES.has(c)?[]:[issue('country','BR-CL-14',c?'invalid':'missing')];
}
function normalizeParty(party={}){
 const p={};for(const f of ['name','street','city','district','additional','region','idNumber','idScheme','country','postal','building','vatNo'])p[f]=text(party[f]);
 p.country=p.country.toUpperCase();p.idScheme=p.idScheme.toUpperCase();p.vatNo=digits(p.vatNo);p.idNumber=digits(p.idNumber);p.postal=digits(p.postal);p.building=digits(p.building);
 if(typeof party.vatRegistered==='boolean')p.vatRegistered=party.vatRegistered;
 return p;
}
function checkSeller(seller={}){
 seller=normalizeParty(seller);
 return [...required(seller,['name'],'BR-06'),...vat(seller,'BR-KSA-39/40'),
  ...identification(seller,SELLER_SCHEMES,'BR-KSA-08'),
  ...required(seller,['street','building','district','city','postal'],'BR-KSA-09'),...country(seller),
  ...(seller.building&&!/^\d{4}$/.test(seller.building)?[issue('building','BR-KSA-37')]:[]),
  ...(seller.postal&&!/^\d{5}$/.test(seller.postal)?[issue('postal','BR-KSA-66')]:[]),...lengthChecks(seller)];
}
function checkBuyer(buyer={},options={}){
 const p=normalizeParty(buyer),out=[...required(p,['name'],'BR-KSA-42'),...required(p,['street','city'],'BR-KSA-10'),...country(p),...lengthChecks(p)];
 const exported=options.exported===true,saudi=p.country==='SA';
 if(options.exported!==undefined&&typeof options.exported!=='boolean')out.push(issue('exported','BR-KSA-06'));
 if(saudi){
  out.push(...required(p,['building','district','postal'],'BR-KSA-63'));
  if(p.postal&&!/^\d{5}$/.test(p.postal))out.push(issue('postal','BR-KSA-67'));
 }
 // The export transaction flag is a business fact, not inferred from the address.
 // A foreign tax ID is expressed using the permitted buyer ID, not BT-48
 // on an export invoice. The profile may keep the original foreign VAT number.
 if(exported&&p.vatNo)out.push(issue('vatNo','BR-KSA-46','forbidden'));
 else if(!exported&&p.vatNo)out.push(...vat(p,'BR-KSA-44',true));
 if(p.vatRegistered===false&&p.vatNo)out.push(issue('vatRegistered','BR-KSA-14/44'));
 if(p.vatRegistered===true&&!p.vatNo&&!exported)out.push(issue('vatNo','BR-KSA-44','missing'));
 // Other identification is required when BT-48 is absent and optional
 // when it exists. If optional fields are provided, validate them too.
 out.push(...identification(p,BUYER_SCHEMES,'BR-KSA-14',{optional:!!p.vatNo&&!exported}));
 if((options.exemptionCodes||[]).some(c=>c==='VATEX-SA-EDU'||c==='VATEX-SA-HEA')&&p.idScheme!=='NAT')out.push(issue('idScheme','BR-KSA-49'));
 return out;
}
module.exports={checkSeller,checkBuyer,normalizeParty,saudiVat,SELLER_SCHEMES,BUYER_SCHEMES};
