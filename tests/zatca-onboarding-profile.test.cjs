'use strict';
const assert=require('node:assert/strict'),{validate}=require('../server/zatca-onboarding-profile');
const profile={commonName:'Synthetic EGS',manufacturer:'Synthetic developer',model:'5.3.6',serial:'TEST-001',organizationIdentifier:'300000000000003',organizationalUnit:'Khobar branch',organizationName:'شركة اختبار',country:'SA',functionality:'1000',location:'Synthetic branch address',industry:'Equipment rental'};
const x=validate(profile);assert.equal(x.valid,true);assert.equal(x.egsSerial,'1-Synthetic developer|2-5.3.6|3-TEST-001');assert.equal(x.officialCsrVerified,false);assert.equal(x.productionEnabled,false);
for(const [field,value] of [['commonName',''],['serial','a|3-duplicate'],['organizationIdentifier','123'],['functionality','1100'],['country','Saudi Arabia'],['location','X\u0000'],['industry','']])assert.ok(validate({...profile,[field]:value}).errors.some(e=>e.field===field));
const group={...profile,organizationIdentifier:'300000000010003'};assert.ok(validate(group).errors.some(e=>e.field==='organizationalUnit'));assert.equal(validate({...group,organizationalUnit:'1234567890'}).valid,true);
console.log('PASS SEC v1.2 Table 1 standard-only onboarding business input validation; no CSR generated, no official profile verification or OTP.');
