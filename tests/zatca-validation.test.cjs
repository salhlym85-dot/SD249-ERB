'use strict';
const assert=require('node:assert/strict');
const {checkSeller,checkBuyer}=require('../server/zatca-validation.js');
const address={street:'Prince Fahd Street',building:'7681',district:'District',city:'Al Khobar',postal:'34425',country:'SA'};
const seller={name:'Seller',vatNo:'300000000000003',idScheme:'CRN',idNumber:'7000000000',...address};
const fields=list=>list.map(i=>i.field).sort();
assert.deepEqual(checkSeller(seller),[]);
assert.deepEqual(fields(checkSeller({})),['building','city','country','district','idNumber','idScheme','name','postal','street','vatNo']);
assert.deepEqual(fields(checkSeller({...seller,vatNo:'300000000000001'})),['vatNo']);
assert.deepEqual(fields(checkSeller({...seller,idScheme:'NAT'})),['idScheme']);
assert.deepEqual(fields(checkSeller({...seller,idNumber:'70-00'})),['idNumber']);
const buyer={name:'Buyer',vatNo:'300000000000003',street:'S',city:'C',postal:'11111',country:'SA'};
assert.deepEqual(checkBuyer(buyer),[]);
// not VAT registered: identification instead of a VAT number
assert.deepEqual(fields(checkBuyer({...buyer,vatNo:''})),['idNumber','idScheme']);
assert.deepEqual(checkBuyer({...buyer,vatNo:'',idScheme:'CRN',idNumber:'1010'}),[]);
// foreign customer's tax number is not held to the Saudi format
assert.deepEqual(checkBuyer({...buyer,country:'AE',vatNo:'100'}),[]);
assert.deepEqual(fields(checkBuyer({...buyer,street:' ',postal:''})),['postal','street']);
for(const i of checkBuyer({})){assert.ok(i.en&&i.ar&&i.rule);}
console.log('PASS ZATCA seller and buyer checks');
