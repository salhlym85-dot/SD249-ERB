'use strict';
// Exact posted labor, signed journal dates, explicit project assignment, no duplicate document costs,
// customer identity grouping and shared Node/Worker data policy. Synthetic fixtures, never live records.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const Access=require('../public/js/access-policy');
const d='2026-12-30',n='2027-01-01';
const row=(id,source,lines,extra={})=>({id,source,date:d,lines,...extra});
const wage=(debit,credit=0)=>({account:'5020',debit,credit});
const S={
 customers:[{id:'c1',name:'Same trade name'},{id:'c2',name:'Same trade name'}],
 coa:['5020','5025','5090'].map(code=>({code,type:'expense'})),
 projects:[{id:'p',name:"King's Project"}],
 salesOrders:[{id:'s1',no:'SO-1',customerId:'c1',projectId:'p',date:d,lines:[{id:'l1'}]},{id:'s2',no:'SO-2',customerId:'c1',date:d,lines:[{id:'l2'}]},{id:'s3',no:'SO-3',customerId:'c2',date:d,lines:[{id:'l3'}]}],
 invoices:[{id:'i1',no:'I1',soId:'s1',date:d,lines:[{soLineId:'l1',net:100}]},{id:'i2',no:'I2',soId:'s2',date:d,lines:[{soLineId:'l2',net:200}]},{id:'i3',no:'I3',soId:'s3',date:d,lines:[{soLineId:'l3',net:300}]}],
 creditNotes:[{id:'cn',originalInvoiceId:'i1',origIrn:'I1',date:d,lines:[{soLineId:'l1',net:20}],correctionMode:'financial-adjustment-v1'},{id:'cn2',originalInvoiceId:'i1',origIrn:'I1',date:n,lines:[{soLineId:'l1',net:10}],correctionMode:'financial-adjustment-v1'}],
 bills:[{id:'bill',jeId:'bill-j',date:d,lines:[{soLineId:'l1',account:'5020',net:40}]}],
 employeeExpenses:[{id:'expense',jeId:'expense-j',status:'posted',soId:'s1',date:d,amount:50,business:'rental'}],
 journal:[
  row('payroll','PAYROLL',[wage(900),{account:'5025',debit:100}],{}),
  row('allowance','PAY',[{account:'5090',debit:30}],{voucher:{kind:'allowance',counter:'5090',party:'PRIVATE NAME',amount:30}}),
  row('manual','JE',[wage(120)],{reversedBy:'reverse'}),
  row('reverse','REV',[wage(0,120)],{date:n,reversalOf:'manual'}),
  row('bill-j','BILL',[wage(40)]),
  row('expense-j','HR-EXP',[wage(50)]),
  row('payment','PAY',[{account:'2300',debit:250}]),
  row('direct-pay','PAY',[wage(25)]),
  row('draft','PAYROLL',[wage(1000)],{status:'draft'}),
  row('archived-summary','ARCHIVE',[wage(1000)],{archivedYear:2026}),
  row('missing-project','JE',[wage(5)]),
 ],
 lineTags:{'payroll|0':{project:'p'},'allowance|0':{project:'p'},'manual|0':{project:'p'},'bill-j|0':{project:'p'},'expense-j|0':{project:'p'},'missing-project|0':{project:'deleted-project'}},
 payrolls:[{id:'pr',employee:'secret'}],employees:[{id:'emp',salary:99999}]
};
const ctx=vm.createContext({window:{},ERPText:{language:'en'},ERPAccess:Access,FiscalNoteReport:require('../public/js/fiscal-note-report'),S,soPerson:()=>'',custById:id=>S.customers.find(c=>c.id===id),fmt:n=>Number(n).toFixed(2)});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/js/app/52-profit-orders.js'),'utf8'),ctx);
const {pfCompute,pfGroups,pfSplit,pfExportData}=ctx,PF=ctx.window.PF;
Object.assign(PF,{by:'cust',biz:'both',from:d,to:d});
let calc=pfCompute(),groups=pfGroups(calc.rows);
assert.equal(calc.manpower.posted,1180,'expense accounts + explicit allowance only; payroll liabilities, draft and duplicate doc costs excluded');
assert.equal(calc.manpower.allocated,1050);
assert.equal(calc.manpower.unallocated,130);
assert.equal(groups.length,3,'same-name customer IDs not merged, plus unassigned customer');
assert.equal(groups.find(g=>g.key==='c1').i,280,'one partial credit note deducted once from linked customer');
assert.equal(groups.find(g=>g.key==='c1').m,0,'project-only costs never assigned to a customer');
assert.equal(groups.find(g=>g.key==='c1').cost,90);
assert.equal(groups.find(g=>g.key==='c2').i,300);
assert.equal(groups.find(g=>!g.key).m,1050);
assert.equal(pfSplit(calc.all).total.p,-560,'revenue 580 minus 90 document expenses minus 1050 internal labor');
assert.equal(pfExportData().rows.at(-1)[0],'Total');
assert.equal(pfExportData().rows.at(-1)[3],580);
assert.equal(pfExportData().rows.at(-1)[7],1050);
assert.ok(!JSON.stringify(pfExportData()).includes('PRIVATE NAME'));
PF.from=n;PF.to=n;
calc=pfCompute();
assert.equal(calc.manpower.posted,-120,'reversal has its own posting date');
assert.equal(calc.manpower.allocated,-120,'exact reversal inherits the original analytic project');
assert.equal(calc.manpower.unallocated,0);
assert.equal(pfGroups(calc.rows).find(g=>g.key==='c1').i,-10,'later partial credit recognized in own period');
assert.equal(pfGroups(calc.rows).find(g=>!g.key).m,-120);
PF.from=d;PF.to=n;PF.by='project';PF.proj="King's Project";
calc=pfCompute();
assert.equal(pfGroups(calc.rows).length,1);
assert.equal(pfGroups(calc.rows)[0].m,930,'reversal netted in same project across both dates');
PF.proj='';PF.by='person';assert.equal(pfGroups(pfCompute().rows)[0].m,930);
PF.biz='rental';assert.equal(pfCompute().rows.reduce((a,r)=>a+r.m,0),0,'no inferred activity on project-only labor');
PF.biz='both';PF.cust='c1';assert.equal(pfCompute().rows.reduce((a,r)=>a+r.m,0),0);
assert.equal(pfCompute().manpower.allocated,930,'explicit company-wide date diagnostic does not pretend to be filtered customer total');
PF.cust='';PF.by='cust';
const commercial={role:'custom',permissions:{accounting:'read',sales:'read',purchase:'read',hr:'none'}};
assert.equal(Access.viewAllowed(commercial,'soprofit'),true);
assert.equal(Access.profitSensitiveAllowed(commercial),false);
assert.equal(Access.profitSensitiveAllowed({role:'admin'}),true);
assert.equal(Access.profitSensitiveAllowed({role:'accountant'}),true);
assert.equal(Access.profitSensitiveAllowed({role:'viewer'}),true);
assert.equal(Access.profitSensitiveAllowed({role:'hr'}),false,'HR-only does not receive commercial module data');
assert.equal(Access.profitSensitiveAllowed({...commercial,permissions:{...commercial.permissions,hr:'read'}}),true);
assert.equal(Access.profitSensitiveAllowed({role:'admin',disabledWorkspaces:['hr']}),false);
assert.equal(Access.profitSensitiveAllowed({role:'admin',disabled:true}),false);
assert.ok(!('employees'in Access.project(S,commercial))&&!('payrolls'in Access.project(S,commercial)));
ctx.ERPCloud=ctx.window.ERPCloud={active:true,state:{user:commercial}};
calc=pfCompute();assert.equal(calc.manpower,null);
assert.equal(calc.rows.reduce((a,r)=>a+r.m,0),0);assert.equal(pfExportData().H[0],'Sales order');assert.ok(!pfExportData().H.includes('Internal manpower'));assert.equal(pfExportData().notes,'');
console.log('PASS customer ID totals, partial credit dates, signed payroll/allowance/reversal, project tags, unassigned costs, double-count guard, export totals, and HR policy');
