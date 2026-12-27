'use strict';
/* The report calculation on its own (public/js/report-engine.js): two financial years, a contra account, a draft, journals,
   partners and cost centers. Totals must balance for every combination of settings, in whole halalas. */
const assert=require('node:assert/strict'),E=require('../public/js/report-engine.js');
const accounts=[['1000','Cash','asset'],['1200','Receivables','asset'],['1300','VAT in','asset'],['1590','Accumulated depreciation','contra'],['2000','Payables','liability'],['2100','VAT out','liability'],['3000','Capital','equity'],['4000','Revenue','revenue'],['5000','Expenses','expense']].map(([code,name,type])=>({code,name,type}));
const e=(id,date,journal,lines,partner='',draft=false)=>({id,date,journal,memo:id,partner,draft,lines:lines.map(([account,debit,credit,p,center])=>({account,debit,credit,partner:p||'',center:center||''}))});
const data={accounts,fyStart:'2024-01-01',partners:new Map([['c1','Customer'],['s1','Supplier']]),types:new Map([['c1','customer'],['s1','vendor']]),journals:new Map([['INV','Invoices']]),cash:['1000'],receivable:['1200'],payable:['2000'],vatOut:['2100'],vatIn:['1300'],entries:[
 e('O','2025-01-01','OPEN',[['1000',1000,0],['3000',0,1000]]),e('I0','2025-06-01','INV',[['1200',115.1,0,'c1'],['4000',0,100.09],['2100',0,15.01]],'c1'),e('I1','2026-02-01','INV',[['1200',230,0,'c1'],['4000',0,200,'','cc1'],['2100',0,30]],'c1'),
 e('B1','2026-03-01','BILL',[['5000',50,0],['1300',7.5,0],['2000',0,57.5,'s1']],'s1'),e('R1','2026-03-05','BANK',[['1000',115.1,0],['1200',0,115.1,'c1']],'c1'),e('D1','2026-04-01','MISC',[['5000',0.1,0],['1590',0,0.1]]),e('X','2026-05-01','MISC',[['5000',7,0],['2000',0,7]],'',true)]};
const base={from:'2026-01-01',to:'2026-12-31',moves:'posted',sort:'date',display:'movements',initial:true};
const run=(k,o={})=>E.run(k,data,{...base,...o}),kpi=(r,n)=>r.kpis.find(x=>x[0]===n)[2];
assert.equal(E.yearBefore('2028-02-29'),'2027-02-28');assert.equal(E.yearStart('2026-03-31','2020-04-01'),'2025-04-01');assert.equal(E.yearStart('2026-12-27','2024-01-01'),'2026-01-01','the start month counts, not the year');
let n=0;
for(const kind of E.kinds)for(const moves of ['posted','all'])for(const byPartner of [false,true])for(const compare of [false,true])for(const display of ['all','movements','nonzero'])for(const sort of ['date','journal']){
 const r=run(kind,{moves,byPartner,compare,display,sort});n++;
 assert.ok(r.rows.every(x=>x.c.length===r.cols.length),kind+': every row fills the columns');assert.ok(r.rows.every(x=>x.c.every(v=>typeof v!=='number'||Number.isInteger(v))),kind+': whole halalas');
 if(['tb','bs','jr'].includes(kind))assert.equal(r.check,true,kind+' balances');
}
const is=run('is'),bs=run('bs'),pl=run('pl'),vat=run('vatsum'),cash=run('cash');
assert.deepEqual([kpi(is,'Income'),kpi(is,'Expenses'),kpi(is,'Net profit')],[20000,5010,14990]);assert.equal(bs.profit,is.profit);assert.equal(kpi(bs,'Assets'),kpi(bs,'Liabilities')+kpi(bs,'Equity'));
assert.deepEqual(bs.rows.find(r=>/Earlier/.test(r.c[1])).c[2],10009);assert.deepEqual([kpi(pl,'Due from customers'),kpi(pl,'Due to vendors')],[23000,5750]);assert.equal(kpi(vat,'Net VAT payable'),2250);assert.equal(kpi(cash,'Closing balance'),111510);
assert.deepEqual(run('is',{compare:true}).rows.at(-1).c.slice(2),[14990,10009,4981,'49.8%'],'last year and change');
assert.equal(kpi(run('is',{moves:'all'}),'Expenses'),5710);assert.equal(kpi(run('is',{center:'cc1'}),'Income'),20000);assert.equal(kpi(run('is',{center:'cc1'}),'Expenses'),0);
assert.equal(kpi(run('is',{journals:['BILL']}),'Income'),0);assert.equal(kpi(run('pl',{partners:['s1']}),'Due from customers'),0);assert.equal(kpi(run('cash',{initial:false}),'Closing balance'),11510);
console.log(`PASS report engine: ${n} combinations balance; statements, partners, VAT, cash, comparison, drafts, journals and cost centers`);
