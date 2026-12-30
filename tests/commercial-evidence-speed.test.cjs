'use strict';
const assert=require('node:assert/strict'),{transitionCommercial}=require('../server/commercial-integrity');
const row={soLineId:'line1',qty:1,desc:'Synthetic rental',day:'2026-12-01',unit:'DAY'};
const dn={id:'dn',soId:'so',customerId:'c',status:'delivered',rows:[row]};
const invoice={id:'inv',customerId:'c',fulfillment:[{kind:'dn',id:'dn'}]};
const others=Array.from({length:10000},(_,i)=>({id:'synthetic-'+i}));
const old={invoices:[...others,invoice],deliveryNotes:[dn]};
const edit={...dn,rows:[{...row,qty:2}]};
assert.deepEqual(transitionCommercial(old,old),[]);
assert.ok(transitionCommercial({...old,deliveryNotes:[edit]},old).some(x=>x.code==='commercial_evidence_locked'&&x.ref==='dn'));
assert.ok(transitionCommercial({...old,deliveryNotes:[]},old).some(x=>x.code==='commercial_evidence_locked'));
const credited={...invoice,creditedBy:'cn'};
assert.ok(!transitionCommercial({invoices:[...others,credited],deliveryNotes:[edit]},old).some(x=>x.code==='commercial_evidence_locked'));
// Preserve previous .some semantics even if a corrupt legacy data set contains
// duplicate IDs (the full integrity guard is still responsible for rejecting duplicates).
assert.ok(transitionCommercial({invoices:[...others,invoice,credited],deliveryNotes:[edit]},old).some(x=>x.code==='commercial_evidence_locked'));
console.log('PASS unchanged 10,001 invoices; immutable, removed and credited evidence transitions and duplicate predicate semantics');
