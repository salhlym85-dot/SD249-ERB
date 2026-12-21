/* Year archive on the free Cloudflare engine (SQLite harness): archive, read, restore. Synthetic data only. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { harness } from './free-sqlite-adapter.mjs';
const ROOT=path.resolve(import.meta.dirname,'..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-years-free-'));
const token='test-private-setup-token-64-characters-not-for-deployment-0000000000',password='Test-protected-password-2026';
const h=harness(path.join(tmp,'free.sqlite'),path.join(ROOT,'public'),token);
async function api(route,method='GET',body,cookie){
 const r=await h.fetch(new Request('https://erp.example.test/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1','cf-connecting-ip':'192.0.2.11',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}));
 return {status:r.status,body:await r.json().catch(()=>null),cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
const seed=JSON.parse(fs.readFileSync(path.join(ROOT,'seed/empty-company.json'),'utf8'));
seed.settings={...seed.settings,lockDate:'2025-12-31'};
seed.customers=[{id:'C1',name:'Fixture customer'}];
const je=(id,date,source,lines)=>({id,date,memo:id,source,lines});
seed.journal=[
 je('INV-1','2025-03-01','INV',[{account:'1200',debit:115,credit:0,partner:'C1'},{account:'4100',debit:0,credit:100},{account:'2100',debit:0,credit:15}]),
 je('RCV-1','2025-03-20','RCPT',[{account:'1100',debit:115,credit:0},{account:'1200',debit:0,credit:115,partner:'C1'}]),
 je('INV-2','2025-06-01','INV',[{account:'1200',debit:230,credit:0,partner:'C1'},{account:'4100',debit:0,credit:200},{account:'2100',debit:0,credit:30}]),
 je('JE-1','2025-09-01','JE',[{account:'5200',debit:50,credit:0},{account:'1000',debit:0,credit:50}]),
 je('JE-2','2026-02-01','JE',[{account:'5200',debit:20,credit:0},{account:'1000',debit:0,credit:20}])
];
seed.invoices=[
 {id:'INV-1',no:'INV-1',customerId:'C1',date:'2025-03-01',due:'2025-03-31',total:115,ret:0,paidTrade:115,paidRet:0,jeId:'INV-1',lines:[],payments:[{date:'2025-03-20',amount:115,jeId:'RCV-1'}]},
 {id:'INV-2',no:'INV-2',customerId:'C1',date:'2025-06-01',due:'2025-07-01',total:230,ret:0,paidTrade:0,paidRet:0,jeId:'INV-2',lines:[],payments:[]}
];
seed.payments=[{id:'P1',no:'RCV-1',kind:'in',partnerId:'C1',date:'2025-03-20',amount:115,account:'1100',allocations:[{docId:'INV-1',docNo:'INV-1',amount:115}],advance:0,jeId:'RCV-1'}];
const balances=data=>{const m={};for(const e of data.journal)for(const l of e.lines){const k=l.account+'|'+(l.partner||'');m[k]=Math.round(((m[k]||0)+(l.debit||0)-(l.credit||0))*100)/100;}return Object.fromEntries(Object.entries(m).filter(([,v])=>v).sort());};
try{
 let r=await api('setup','POST',{username:'admin',name:'Admin',password,setupToken:token});assert.equal(r.status,200);const admin=r.cookie;
 r=await api('data','PUT',{baseRev:0,data:seed},admin);assert.equal(r.status,200,JSON.stringify(r.body));
 const before=(await api('data','GET',undefined,admin)).body;
 r=await api('years/2025/preview','GET',undefined,admin);assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal(r.body.entry.counts.invoices,1);
 r=await api('years/2025/archive','POST',{baseRev:before.rev},admin);assert.equal(r.status,200,JSON.stringify(r.body));
 const after=(await api('data','GET',undefined,admin)).body.data;
 assert.deepEqual(balances(after),balances(before.data),'balances unchanged');
 assert.deepEqual(after.invoices.map(x=>x.id),['INV-2'],'paid invoice archived, unpaid invoice live');
 assert.deepEqual(after.journal.map(x=>x.id).sort(),['ARCH-2025','INV-2','JE-2'],'one summary replaces the moved entries');
 console.log('PASS free engine archives a closed year with identical balances');
 r=await api('years','GET',undefined,admin);assert.equal(r.body.years[0].stored,true);
 r=await api('years/2025','GET',undefined,admin);assert.deepEqual(r.body.collections.invoices.map(x=>x.id),['INV-1']);
 r=await api('years/2025/archive','POST',{baseRev:(await api('data','GET',undefined,admin)).body.rev},admin);assert.equal(r.status,409,'a year is archived once');
 const now=(await api('data','GET',undefined,admin)).body;
 r=await api('years/2025/restore','POST',{baseRev:now.rev},admin);assert.equal(r.status,200,JSON.stringify(r.body));
 const back=(await api('data','GET',undefined,admin)).body.data;
 assert.deepEqual(balances(back),balances(before.data));
 assert.deepEqual(back.invoices.map(x=>x.id).sort(),['INV-1','INV-2']);
 assert.ok(!back.journal.some(e=>e.id==='ARCH-2025')&&!back.archivedYears);
 assert.equal((await api('years/2025','GET',undefined,admin)).status,404,'restored year is no longer archived');
 console.log('PASS free engine reads and restores the archive');
}finally{h.close?.();fs.rmSync(tmp,{recursive:true,force:true});}
