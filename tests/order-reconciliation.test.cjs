'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=file=>fs.readFileSync(path.join(__dirname,'../public/js/app',file),'utf8');
const S={salesOrders:[{id:'a',no:'SO-00011',lines:[{id:'r',unitId:'truck'},{id:'m',itemId:'mat'}]},{id:'b',no:'B',lines:[]},{id:'z',no:'Empty',lines:[]}],
  items:[{id:'mat',type:'material'}],coa:[{code:'e',type:'expense'}],
  invoices:[{id:'i',no:'INV',soId:'a',lines:[{soLineId:'r',net:78500},{soLineId:'m',net:25000}],cogsJeId:'j'},
    {id:'direct',lines:[{net:300}]},{id:'draft',status:'draft',soId:'a',lines:[{net:500}]}],
  journal:[{id:'j',lines:[{account:'e',debit:18000}]}],
  bills:[{id:'v',lines:[{soLineId:'r',net:55250,account:'e'}]}],
  employeeExpenses:[{id:'1',soId:'a',business:'rental',amount:850,status:'posted'},{id:'2',soId:'b',business:'rental',amount:3600,status:'posted'}]};
const ctx=vm.createContext({window:{},FiscalNoteReport:require('../public/js/fiscal-note-report'),ERPText:{language:'en'},S,soPerson:()=>'',soNum:x=>Number(x)||0,
  q4:n=>Math.round(n*1e4)/1e4,docStatus:t=>t.status,erpModuleWrite:()=>true,ERPEquipment:{owner:()=>({kind:'supplier',supplierId:'v'})},auditLog:()=>{}});
for(const file of ['52-profit-orders.js','54-purchase-flow.js'])vm.runInContext(read(file),ctx);
const {pfCompute,pfSplit,puTrackTotal,puMonthTotal,puApplyPending,puAutoDrafts}=ctx;
const rows=pfCompute().rows;
assert.equal(rows.length,3);assert.ok(rows.some(r=>r.no==='Empty'));
assert.equal(rows.find(r=>r.no==='SO-00011').profit,29400);
const split=pfSplit(pfCompute().all);
assert.equal(split.total.p,25800);assert.equal(split.rental.c,59700);assert.equal(split.material.p,7000);
S.employeeExpenses.push({id:'3',soId:'a',amount:100,status:'posted'});
const legacy=pfSplit(pfCompute().all);
assert.equal(legacy.unassigned.c,100);assert.equal(legacy.rental.c,59700);assert.equal(legacy.total.p,25700);
const check=require('../server/commercial-integrity.js').transitionCommercial;
assert.ok(check({employeeExpenses:S.employeeExpenses},{}).some(x=>x.code==='expense_business'));
const l={id:'pl',unitId:'truck',qty:260},p={id:'p',supplierId:'v',lines:[l]};
S.purchaseOrders=[p];const s=S.salesOrders[0];s.pendingPurchaseIds=['p'];puApplyPending(s);
assert.equal(l.soLineId,'r');assert.equal(p.soId,'a');assert.equal(puAutoDrafts(s).length,0);
puTrackTotal(p,l,'2026-11',260);puTrackTotal(p,l,'2026-12',460);
S.supplierTimesheets=[{poId:'p',month:'2026-11',status:'draft',poAllocations:[{poLineId:'pl',qty:240}]}];
assert.equal(puMonthTotal(p,l),460);S.supplierTimesheets[0].status='approved';
assert.equal(puMonthTotal(p,l),440);
assert.throws(()=>puTrackTotal(p,l,'2026-11',480));
l.billedQty=450;assert.equal(puMonthTotal(p,l),450);
console.log('PASS: profit, unclassified expenses, existing PO, monthly replacement and billed floor');
