'use strict';
// Validate the business inputs documented in SEC v1.2 Table 1 (pp 15–17).
// This does NOT serialize a CSR: DPM v3 legacy SAN fields differ from the
// newer Table 1 and current SDK/Swagger has not been independently obtained.
const {saudiVat,checkSeller}=require('./zatca-validation');
const {profile}=require('./zatca-erp-preflight');
const countries=new Set(require('./zatca-countries'));
const text=v=>typeof v==='string'?v.trim():'';
const safe=v=>!!v&&[...v].length<=1000&&!/[\u0000-\u001f\u007f\ufffe\uffff]/u.test(v);
const labels={
 commonName:['EGS unique name or asset tracking number','اسم الوحدة أو رقم تتبعها'],
 manufacturer:['Solution manufacturer','مصنع أو مطور النظام'],
 model:['Solution model or version','طراز أو إصدار النظام'],
 serial:['Unique manufacturer serial','الرقم التسلسلي للوحدة'],
 organizationIdentifier:['VAT registration number','رقم التسجيل الضريبي'],
 organizationalUnit:['Branch name or VAT-group member TIN','اسم الفرع أو الرقم الضريبي لعضو المجموعة'],
 organizationName:['Registered taxpayer organization','اسم المنشأة المسجل'],
 country:['Country code','رمز الدولة'],
 functionality:['Standard-only capabilities (1000)','قدرات الفوترة القياسية فقط (1000)'],
 location:['EGS branch or device location','عنوان الفرع أو موقع الوحدة'],
 industry:['Industry or sector','القطاع أو النشاط']
};
const fields=Object.keys(labels);
function validate(input){
 const errors=[],record={};
 const bad=(k,reason='invalid')=>errors.push({field:k,rule:'SEC-v1.2-Table-1',en:labels[k][0]+(reason==='missing'?' is required.':' is invalid.'),ar:labels[k][1]+(reason==='missing'?' مطلوب.':' غير صحيح.')});
 for(const k of fields){record[k]=text(input?.[k]);if(!safe(record[k]))bad(k,record[k]?'invalid':'missing');}
 for(const k of ['manufacturer','model','serial'])if(record[k].includes('|'))bad(k);
 if(record.organizationIdentifier&&!saudiVat(record.organizationIdentifier))bad('organizationIdentifier');
 if(record.organizationIdentifier.length===15&&record.organizationIdentifier[10]==='1'&&!/^\d{10}$/.test(record.organizationalUnit))bad('organizationalUnit');
 if(record.country&&!countries.has(record.country))bad('country');
 // Sumou scope is standard invoices and notes; no simplified capability is
 // falsely claimed in the CSR functionality map.
 if(record.functionality&&record.functionality!=='1000')bad('functionality');
 return {valid:errors.length===0,errors,record,egsSerial:errors.length===0?'1-'+record.manufacturer+'|2-'+record.model+'|3-'+record.serial:null,officialCsrVerified:false,productionEnabled:false};
}
// Derive legal taxpayer identity from the persisted company record. The
// administrator's temporary EGS inputs are validated, not used for onboarding.
function prepareSavedCompany(data,input){
 const seller=profile(data?.company,true),companyErrors=checkSeller(seller).map(x=>({...x,field:'seller.'+x.field}));
 const provided=input&&typeof input==='object'&&!Array.isArray(input)?input:{};
 const environment=provided.environment;
 const result=validate({organizationName:seller.name,organizationIdentifier:seller.vatNo,country:seller.country,functionality:'1000',
  commonName:provided.commonName,manufacturer:provided.manufacturer,model:provided.model,serial:provided.serial,
  organizationalUnit:provided.organizationalUnit,location:provided.location,industry:provided.industry});
 const errors=[...companyErrors,...result.errors];if(!['sandbox','simulation','production'].includes(environment))errors.push({field:'environment',rule:'ZATCA_ENVIRONMENT',en:'Select a valid environment.',ar:'اختر بيئة صالحة.'});
 const output={status:errors.length?'LOCAL_PROFILE_VALIDATION_FAILED':'LOCAL_PROFILE_VALID_NOT_ONBOARDED',errors,officialCsrVerified:false,officialOnboardingVerified:false,transmissionEnabled:false,productionEnabled:false};
 return {output,environment,record:result.record,egsSerial:result.egsSerial,seller};
}
function validateSavedCompany(data,input){return prepareSavedCompany(data,input).output;}
module.exports={validate,validateSavedCompany,prepareSavedCompany};
