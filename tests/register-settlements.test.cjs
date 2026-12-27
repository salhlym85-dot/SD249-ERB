'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=name=>fs.readFileSync(require('node:path').join(__dirname,'../public/js/app',name+'.js'),'utf8');
const voucher=source('24-delivery-vouchers');
const p={id:'p',no:'PAY-1',kind:'out',date:'2026-12-10',partnerId:'s',amount:500,
 allocations:[{docId:'a',docNo:'B1',amount:200}],advance:300,
 links:[{docId:'b',docNo:'B2',date:'2026-12-15',amount:120}]};
const S={journal:[],payments:[p],bills:['a','b'].map((id,i)=>({id,supplierId:'s',no:'B'+(i+1),total:500,paid:i?120:200,supplierInvNo:'External-'+id}))};
const ui={register:{k:'payout',id:'p'}},before=JSON.stringify(S);
const env={S,ui,fmt:n=>n.toFixed(2),r2:n=>Math.round(n*100)/100,soT:s=>s,ERPText:{text:s=>s},esc:String,
 canView:()=>true,supName:()=> 'Demo',erpModuleWrite:()=>false,billAttachHtml:()=>''};
vm.runInNewContext(voucher.slice(voucher.indexOf('const pmLinked='),voucher.indexOf('function vcPrint('))+source('33-registers'),env);
const html=env.regDetail();
for(const value of ['B1','B2','200.00','120.00','180.00','500.00','2026-12-15'])assert.ok(html.includes(value),value);
for(const b of S.bills){
 ui.register={k:'bill',id:b.id};const bill=env.regDetail();
 assert.match(bill,/PAY-1/);assert.ok(bill.includes(b.supplierInvNo));assert.ok(bill.includes((500-b.paid).toFixed(2)));
}
assert.equal(JSON.stringify(S),before);
console.log('PASS settlement, split advance, reverse links, outstanding amounts and read-only rendering');
const {guard}=require('../server/integrity.js');
const old=structuredClone(require('../seed/empty-company.json'));
old.employees=[{id:'1'}];
old.employeeExpenses=[{id:'x',status:'submitted',category:'travel',empId:'1',amount:10,vat:0,date:'2026-12-20',description:'demo'}];
const next=structuredClone(old);
next.employeeExpenses[0].status='draft';
guard(next,old,{user:{role:'admin'}});
assert.throws(()=>guard(next,old,{user:{role:'viewer'}}),/approval required/);
next.employeeExpenses[0].amount=50;
assert.throws(()=>guard(next,old,{user:{role:'admin'}}),/Resubmit changed/);
console.log('PASS manager reset, forbidden reset, preserved claim amount');

env.empName=id=>id;
const claims=Array.from({length:1000},(_,i)=>({amount:100,vat:15,status:i%10?'posted':'rejected',empId:'EMP'+i%3}));
const summary=env.groupedClaims({filtered:claims,group:'employee'});
assert.deepEqual([...summary.rows.at(-1)],['Total',900,103500,100]);
assert.equal(env.groupedClaims({filtered:[],group:'employee'}).rows.length,0);
console.log('PASS 1000 claims grouped across all pages with rejected claims excluded');

const admin={user:{role:'admin',username:'owner'}},employee={user:{role:'editor',username:'clerk'}};
const seed=structuredClone(require('../seed/empty-company.json'));
seed.employees=[{id:'e'}];
const map=structuredClone(seed);
map.settings.expenseAccounts={FUL:'5000'};
guard(map,seed,admin);
assert.throws(()=>guard(map,seed,employee),/Administrator required/);
const wrong=structuredClone(map);
wrong.settings.expenseAccounts.FUL='1200';
assert.throws(()=>guard(wrong,seed,admin),/active expense accounts/);
const uploaded=structuredClone(map);
const x={id:'a',empId:'',category:'FUL',amount:0,vat:0,date:'2026-12-15',description:'test',receipt:{name:'demo.pdf',mime:'application/pdf',data:Buffer.from('%PDF-1.4').toString('base64')},status:'draft'};
uploaded.employeeExpenses=[x];
guard(uploaded,map,employee);guard(map,uploaded,employee);
const submitted=structuredClone(uploaded);
Object.assign(submitted.employeeExpenses[0],{empId:'e',amount:100,status:'submitted'});
guard(submitted,uploaded,employee);
assert.throws(()=>guard(map,submitted,admin),/Only drafts/);
const approved=structuredClone(submitted);
Object.assign(approved.employeeExpenses[0],{status:'approved',approvedBy:'owner'});
guard(approved,submitted,admin);
// A full editor approves claims (owner, 27 Dec 2026), but only under their own name.
assert.throws(()=>guard(approved,submitted,employee),/Approval must match the signed-in manager/);
{const own=structuredClone(submitted);Object.assign(own.employeeExpenses[0],{status:'approved',approvedBy:'clerk'});guard(own,submitted,employee);}
const unmapped=structuredClone(approved);
unmapped.settings.expenseAccounts={};unmapped.employeeExpenses[0].status='posted';
assert.throws(()=>guard(unmapped,approved,admin),/Assign the category/);
console.log('PASS account assignments, receipt draft, deletion, manager approval and posting block');

const posted=structuredClone(approved);
if(!posted.coa.some(a=>a.code==='2350'))posted.coa.push({code:'2350',name:'Payable',type:'liability'});
Object.assign(posted.employeeExpenses[0],{status:'posted',jeId:'J1',expenseAccount:'5000'});
posted.journal.push({id:'J1',date:x.date,source:'HR-EXP',lines:[{account:'5000',debit:100,credit:0,partner:'e'},{account:'2350',debit:0,credit:100,partner:'e'}]});
assert.throws(()=>guard(posted,approved,{user:{role:'viewer'}}),/Accounting access required/);
guard(posted,approved,admin);
const revised=structuredClone(posted);
revised.settings.expenseAccounts.FUL=revised.coa.find(a=>a.type==='expense'&&a.code!=='5000').code;
guard(revised,posted,admin);
assert.equal(revised.employeeExpenses[0].expenseAccount,'5000');
assert.equal(revised.journal.at(-1).lines[0].account,'5000');
console.log('PASS account change preserves previous postings');
