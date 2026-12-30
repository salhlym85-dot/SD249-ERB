'use strict';
// Preserve the previous numeric localeCompare order exactly, including stable
// ties (INV-2/INV-02), Unicode names/IDs, both languages and sorting options.
const assert=require('node:assert/strict'),ReportEngine=require('../public/js/report-engine');
const ids=['INV-02','INV-2','INV-10','INV-1','INV-001','INV-20','قيد-٢','قيد-2','قيد-١٠','A-3','a-03','É-2','E\u0301-2','I-100'];
const accounts=[{code:'1200',name:'Receivables',type:'asset'},{code:'4100',name:'Revenue',type:'revenue'}];
const partners=new Map([['a','زياد'],['b','Ahmed'],['c','Álpha'],['d','عميل ٢']]);
const entries=ids.map((id,i)=>({id,date:i%4===3?'2026-12-02':'2026-12-01',journal:i%3===0?'INV':'RENT',memo:'Line '+i,partner:[...partners.keys()][i%partners.size],lines:[{account:'1200',debit:115,credit:0,partner:[...partners.keys()][i%partners.size]},{account:'4100',debit:0,credit:115}]}));
const data={accounts,partners,types:new Map(),journals:new Map([['INV','Invoices'],['RENT','Rentals']]),fyStart:'2026-01-01',entries,cash:[],receivable:['1200'],payable:[],vatOut:[],vatIn:[]};
for(const sort of ['date','journal'])for(const lang of ['ar','en']){
 const expected=entries.slice().sort((a,b)=>(sort==='journal'?a.journal.localeCompare(b.journal)||partners.get(a.partner).localeCompare(partners.get(b.partner)):0)||a.date.localeCompare(b.date)||String(a.id).localeCompare(String(b.id),'en',{numeric:true})).map(e=>e.id);
 const model=ReportEngine.run('gl',data,{from:'2026-12-01',to:'2026-12-31',moves:'posted',display:'all',sort,initial:false,byPartner:false,accounts:['1200'],lang});
 assert.deepEqual(model.rows.filter(r=>r.k==='line').map(r=>r.entry),expected,sort+' '+lang);
 assert.equal(model.kpis[0][2],ids.length*11500);assert.equal(model.kpis[1][2],0);
}
assert.ok('INV-02'.localeCompare('INV-2','en',{numeric:true})===0,'fixture exercises equal-sort stable ties');
console.log('PASS exact previous English numeric comparison and stable ties for mixed Latin/Arabic/Unicode IDs, both report sort modes, Arabic and English; unchanged whole-halalah totals');
