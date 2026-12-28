'use strict';
// Seller and buyer checks for standard (B2B) tax invoices under ZATCA Phase 2.
// Rule numbers: ZATCA XML Implementation Standard v1.2 (see docs/zatca/official-requirements.md).
// Not connected to any screen or submission yet. These check format only; they do not verify a VAT registration.
const SELLER_SCHEMES=['CRN','MOM','MLS','700','SAG','OTH'];
const BUYER_SCHEMES=['TIN','CRN','MOM','MLS','700','SAG','NAT','GCC','IQA','PAS','OTH'];
const LABELS={name:['Legal name','الاسم النظامي'],vatNo:['VAT number','الرقم الضريبي'],idScheme:['Identification type','نوع المعرّف'],
 idNumber:['Identification number','رقم المعرّف'],street:['Street','اسم الشارع'],building:['Building number','رقم المبنى'],
 district:['District','الحي'],city:['City','المدينة'],postal:['Postal code','الرمز البريدي'],country:['Country code','رمز الدولة']};
const text=v=>String(v??'').trim();
const saudiVat=v=>/^3\d{13}3$/.test(v);
function issue(field,rule,problem){
 const [en,ar]=LABELS[field];
 return {field,rule,en:`${en} ${problem==='missing'?'is missing':'is not valid'}`,ar:`${ar} ${problem==='missing'?'غير موجود':'غير صحيح'}`};
}
function required(party,fields,rule){return fields.filter(f=>!text(party[f])).map(f=>issue(f,rule,'missing'));}
function identification(party,schemes,rule){
 const out=[],scheme=text(party.idScheme),number=text(party.idNumber);
 if(!schemes.includes(scheme))out.push(issue('idScheme',rule,scheme?'invalid':'missing'));
 if(!/^[A-Za-z0-9]+$/.test(number))out.push(issue('idNumber',rule,number?'invalid':'missing'));
 return out;
}
function vat(party,rule){
 const value=text(party.vatNo);
 return saudiVat(value)?[]:[issue('vatNo',rule,value?'invalid':'missing')];
}
function checkSeller(seller={}){
 return [...required(seller,['name'],'BR-06'),...vat(seller,'15 digits, 3…3'),
  ...identification(seller,SELLER_SCHEMES,'BR-KSA-08'),
  ...required(seller,['street','building','district','city','postal','country'],'BR-KSA-09')];
}
function checkBuyer(buyer={}){
 const registered=!!text(buyer.vatNo),saudi=text(buyer.country).toUpperCase()==='SA';
 return [...required(buyer,['name'],'Buyer name'),
  ...required(buyer,['street','city','postal','country'],'BR-KSA-10'),
  ...(registered?(saudi?vat(buyer,'15 digits, 3…3'):[]):identification(buyer,BUYER_SCHEMES,'BR-KSA-14'))];
}
module.exports={checkSeller,checkBuyer,SELLER_SCHEMES,BUYER_SCHEMES};
