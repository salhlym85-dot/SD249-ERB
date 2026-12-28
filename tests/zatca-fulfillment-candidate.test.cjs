'use strict';
const assert=require('node:assert/strict'),{plan}=require('../server/zatca-fulfillment-candidate');
const profile={street:'Synthetic Street',building:'1234',district:'Test district',postal:'34425',country:'SA',idScheme:'CRN',idNumber:'1234567890'};
const company={nameAr:'شركة اختبار',vatNo:'300000000000003',city:'الخبر',zatcaProfile:profile},buyer={id:'C1',name:'Synthetic buyer',vatNo:'300000000000013',city:'الخبر',zatcaProfile:{...profile,idNumber:'9876543210',vatRegistered:'yes'}};
const header={transaction:'standard',supplyDate:'2026-12-27'},date='2026-12-28';
const mat={id:'M',desc:'Material supply',qty:3,price:100,unit:'PCS',cat:'S',itemId:'MAT',invoicedQty:0,account:'4200'};
const rent={id:'R',desc:'Crane rental',qty:100,price:850,unit:'HOURLY',cat:'S',itemId:'RENT',invoicedQty:40,account:'4100'};
const data={company,customers:[buyer],settings:{vatRate:15,g1:{deliveredOnly:true}},coa:[{code:'5100',type:'expense'},{code:'1400',type:'asset'}],items:[{id:'MAT',type:'material',unit:'PCS',cost:20,salesAccount:'4200',expenseAccount:'5100',inventoryAccount:'1400'},{id:'RENT',type:'rental',incomeAccount:'4100'}],invSettings:{nonStock:false,defaultWh:'WH1'},warehouses:[{id:'WH1',active:true}],
 salesOrders:[{id:'SO-M',kind:'materials',customerId:'C1',status:'confirmed',lines:[mat]},{id:'SO-R',kind:'service',customerId:'C1',status:'confirmed',lines:[rent]}],
 invoiceDrafts:[{id:'DM',date,soId:'SO-M',qtys:{M:1},dnIds:['DN-1'],zatcaDraft:header},{id:'DR',date,soId:'SO-R',qtys:{R:60},zatcaDraft:header}],
 deliveryNotes:[{id:'DN-1',soId:'SO-M',customerId:'C1',status:'delivered',date:'2026-12-27',physicalId:'SD1',stockWh:'WH1',rows:[{soLineId:'M',qty:3}]}],
 customerTimesheets:[{id:'CTS1',soId:'SO-R',customerId:'C1',status:'approved',endDate:'2026-12-27',rows:[{soLineId:'R',qty:100}]}],
 stockDocs:[{id:'SD1',sourceId:'DN-1',type:'delivery',whId:'WH1',date:'2026-12-27',lines:[{itemId:'MAT',lineId:'M',orderQty:3,qty:3,value:100,moves:['MV1']}]}],
 stockMoves:[{id:'MV1',itemId:'MAT',whId:'WH1',type:'delivery',src:'DN:SD1',date:'2026-12-27',qty:-3,value:-100}],
 invoices:[{id:'OLD1',soId:'SO-R',fulfillment:[{kind:'cts',id:'CTS1',lineId:'R',qty:40}]}]};
const before=JSON.stringify(data);
const m=plan(data,'so','DM',1);assert.equal(m.existingDeliveryCost,'33.33');assert.equal(m.newStockIssueRequired,false);assert.equal(m.allocations[0].stockDocId,'SD1');assert.deepEqual(m.cogsJournalLines,[{account:'5100',debit:'33.33',credit:'0.00'},{account:'1400',debit:'0.00',credit:'33.33'}]);assert.equal(JSON.stringify(data),before);
const withPrevious=n=>{const x=structuredClone(data);x.salesOrders[0].lines[0].invoicedQty=n;x.invoices.push({id:'OLD-M',soId:'SO-M',fulfillment:[{kind:'dn',id:'DN-1',lineId:'M',qty:n}]});return x;};
assert.equal(plan(withPrevious(1),'so','DM',2).existingDeliveryCost,'33.34');assert.equal(plan(withPrevious(2),'so','DM',3).existingDeliveryCost,'33.33');
const rental=plan(data,'so','DR',1);assert.equal(rental.allocations[0].kind,'cts');assert.equal(rental.allocations[0].quantity,'60.0000');assert.equal(rental.existingDeliveryCost,'0.00');assert.equal(rental.newStockIssueRequired,false);
assert.throws(()=>plan(data,'so','DR',1,{reserved:[{orderId:'SO-R',orderClaims:[{lineId:'R',quantity:'5.0000'}],allocations:[{kind:'cts',id:'CTS1',lineId:'R',quantity:'5.0000'}]}]}),/already used or reserved/);
const test=(mutate,id,pattern)=>{const x=structuredClone(data);mutate(x);assert.throws(()=>plan(x,'so',id,4),pattern);};
test(x=>x.customerTimesheets[0].status='draft','DR',/Insufficient/);
test(x=>x.customerTimesheets[0].endDate='2026-12-29','DR',/Insufficient/);
test(x=>x.deliveryNotes[0].status='planned','DM',/Selected delivery/);
test(x=>x.deliveryNotes[0].customerId='OTHER','DM',/Selected delivery/);
test(x=>x.stockMoves[0].value=-99,'DM',/cost differs/);
test(x=>x.coa[0].active=false,'DM',/Active cost of sales/);
test(x=>x.stockMoves.push({...x.stockMoves[0],id:'REV',reversalOf:'MV1'}),'DM',/movement does not match/);
const incomplete=structuredClone(data);incomplete.invoiceDrafts[0].dnIds=[];incomplete.settings.g1.deliveredOnly=false;incomplete.deliveryNotes=[];incomplete.stockDocs=[];incomplete.stockMoves=[];
assert.equal(plan(incomplete,'so','DM',5).newStockIssueRequired,true);
console.log('PASS server exact fulfillment candidates: confirmed CTS, delivered material cost 33.33 + 33.34 + 33.33 = 100.00, no second stock issue, pending reservation cap, invalid future evidence, wrong customer, corrupted/reversed stock proof; no actual reservation/posting.');
