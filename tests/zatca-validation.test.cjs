'use strict';
const assert=require('node:assert/strict');
const {checkSeller,checkBuyer,normalizeParty}=require('../server/zatca-validation.js');
const address={street:'Prince Fahd Street',building:'7681',district:'District',city:'Al Khobar',postal:'34425',country:'SA'};
const seller={name:'Seller',vatNo:'300000000000003',idScheme:'CRN',idNumber:'7000000000',...address};
const fields=list=>list.map(i=>i.field).sort();
assert.deepEqual(checkSeller(seller),[]);
assert.deepEqual(fields(checkSeller({})),['building','city','country','district','idNumber','idScheme','name','postal','street','vatNo']);
assert.deepEqual(fields(checkSeller({...seller,vatNo:'300000000000001'})),['vatNo']);
assert.deepEqual(fields(checkSeller({...seller,idScheme:'NAT'})),['idScheme']);
assert.deepEqual(fields(checkSeller({...seller,idNumber:'70-00'})),['idNumber']);
assert.deepEqual(fields(checkSeller({...seller,building:'76',postal:'3442',country:'ZZ'})),['building','country','postal']);
assert.equal(normalizeParty({...seller,building:'٧٦٨١'}).building,'7681');
const buyer={name:'Buyer',vatNo:'300000000000003',...address};
assert.deepEqual(checkBuyer(buyer),[]);
assert.deepEqual(fields(checkBuyer({...buyer,building:'',district:'',postal:''})),['building','district','postal']);
assert.deepEqual(fields(checkBuyer({...buyer,vatNo:''})),['idNumber','idScheme']);
assert.deepEqual(checkBuyer({...buyer,vatNo:'',idScheme:'CRN',idNumber:'1010',vatRegistered:false}),[]);
// Export: the Saudi buyer VAT field is prohibited, but the foreign tax ID may
// be used as buyer identification. Non-SA addresses need no Saudi postal code.
const foreign={name:'Buyer',street:'S',city:'C',country:'AE',idScheme:'TIN',idNumber:'100',vatRegistered:true};
assert.deepEqual(checkBuyer(foreign,{exported:true}),[]);
assert.deepEqual(checkBuyer({...foreign,country:'TW'},{exported:true}),[]);
assert.equal(checkBuyer({...foreign,vatNo:'100'},{exported:true}).some(x=>x.rule==='BR-KSA-46'),true);
assert.equal(checkBuyer({...foreign,vatNo:'100'}).some(x=>x.rule==='BR-KSA-44'),true);
assert.deepEqual(fields(checkBuyer({...buyer,street:' ',postal:''})),['postal','street']);
assert.equal(checkBuyer({...buyer,idScheme:'CRN',idNumber:'1010'},{exemptionCodes:['VATEX-SA-EDU']}).some(x=>x.rule==='BR-KSA-49'),true);
for(const i of checkBuyer({})){assert.ok(i.en&&i.ar&&i.rule);}
console.log('PASS official seller and buyer data formats, domestic address, export restrictions and lawful foreign identification');
