'use strict';
// ZATCA XML Implementation Standard v1.2 (2023-05-19), §11.2.4,
// BR-KSA-83: the selected statutory code determines the fiscal text.
// User's business narrative remains in the immutable financial snapshot.
// O is explicitly free text; never invent an out-of-scope reason.
const english=Object.freeze({
 'VATEX-SA-29':'Financial services mentioned in Article 29 of the VAT Regulations',
 'VATEX-SA-29-7':'Life insurance services mentioned in Article 29 of the VAT Regulations',
 'VATEX-SA-30':'Real estate transactions mentioned in Article 30 of the VAT Regulations',
 'VATEX-SA-32':'Export of goods',
 'VATEX-SA-33':'Export of services',
 'VATEX-SA-34-1':'The international transport of Goods',
 'VATEX-SA-34-2':'international transport of passengers',
 'VATEX-SA-34-3':'services directly connected and incidental to a Supply of international passenger transport',
 'VATEX-SA-34-4':'Supply of a qualifying means of transport',
 'VATEX-SA-34-5':'Any services relating to Goods or passenger transportation, as defined in article twenty five of these Regulations',
 'VATEX-SA-35':'Medicines and medical equipment',
 'VATEX-SA-36':'Qualifying metals',
 'VATEX-SA-EDU':'Private education to citizen',
 'VATEX-SA-HEA':'Private healthcare to citizen',
 'VATEX-SA-MLTRY':'supply of qualified military goods'
});
function xmlExemptionText(t){
 if(t.category==='S')return '';
 if(t.category==='O'&&t.reasonCode==='VATEX-SA-OOS'&&String(t.reason||'').trim())return String(t.reason).trim();
 if(['E','Z'].includes(t.category)&&Object.hasOwn(english,t.reasonCode))return english[t.reasonCode];
 throw Object.assign(Error('Applicable official exemption reason text is required'),{rule:'BR-KSA-83',field:'reasonCode'});
}
module.exports={xmlExemptionText,english};
