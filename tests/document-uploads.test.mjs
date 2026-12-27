// Files of vendor bills, sales orders and purchase orders use the same checked storage as invoice files, each with the access rights of its own document.
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {harness} from './free-sqlite-adapter.mjs';
const dir=path.resolve(import.meta.dirname,'fixtures/files'),F=n=>fs.readFileSync(path.join(dir,n)),pub=path.resolve(dir,'../../../public');
const setupToken='test-only-files-bootstrap-secret-0000000000000000',password='Test-only-Files-Password-2026',sha=b=>createHash('sha256').update(b).digest('hex');
const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'sumou-docs-')),'t.sqlite');let h=harness(file,pub,setupToken),n=0;const pass=s=>console.log('PASS '+(++n)+' '+s);
async function req(route,method='GET',body,cookie,expected=200){
 const raw=body instanceof Uint8Array,r=await h.fetch(new Request('https://erp.example.test/api/'+route,{method,headers:{'X-ERP':'1',...(raw?{'Content-Type':'application/octet-stream'}:{'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{})},...(method==='GET'?{}:{body:raw?body:JSON.stringify(body??{})})}));
 assert.equal(r.status,expected,route+' '+method+': '+(r.status===expected?'':await r.clone().text()));return r;
}
const api=async(...a)=>{const r=await req(...a);return Object.assign(await r.json(),{cookie:r.headers.get('set-cookie')?.split(';')[0]});};
try{
 const admin=(await api('setup','POST',{username:'admin',name:'Admin',password,setupToken})).cookie,C={admin};
 const seed=JSON.parse(fs.readFileSync(path.resolve(pub,'../seed/empty-company.json')));
 seed.customers=[{id:'c1',name:'Al-Robaya Company'}];seed.suppliers=[{id:'s1',name:'Gulf Hire'}];
 seed.salesOrders=[{id:'so1',no:'SO-1',date:'2026-12-01',customerId:'c1',status:'draft',lines:[],net:0,vat:0,total:0}];
 seed.purchaseOrders=[{id:'po1',no:'PO-1',date:'2026-12-01',supplierId:'s1',status:'draft',lines:[],net:0,vat:0,total:0}];
 seed.billDrafts=[{id:'bd1',no:'BDR-1',direct:true,supplierId:'s1',supplierInvNo:'V-1',date:'2026-12-01',lines:[],qtys:{},status:'draft'}];
 const old={id:'old1',billId:'bd1',name:'old.png',mime:'image/png',size:F('site.png').length,data:F('site.png').toString('base64'),uploadedOn:'2026-12-01'};seed.billAttachments=[old];
 await api('data','PUT',{baseRev:0,data:seed},admin);
 for(const [u,p] of [['sales',{sales:'write'}],['buyer',{purchase:'write'}],['reader',{purchase:'read'}]]){await api('users','POST',{username:u,name:u,password,role:'custom',permissions:p},admin);C[u]=(await api('login','POST',{username:u,password})).cookie;}
 const link={billAttachments:'billId',soAttachments:'soId',poAttachments:'poId'},home={billAttachments:'bd1',soAttachments:'so1',poAttachments:'po1'};
 const start=(kind,b,name,who,code=200,x={})=>api('files','POST',{kind,invoice:home[kind],slot:'',name,size:b.length,digest:sha(b),batch:randomUUID(),...x},who,code);
 const upload=async(kind,b,name,who)=>{const s=await start(kind,b,name,who);if(s.ready)return s.ready;await api('files/upload/'+s.id+'/0','PUT',b,who);return (await api('files/upload/'+s.id,'POST',{},who)).ready;};
 const data=who=>api('data','GET',undefined,who),save=async(kind,list,who,code=200)=>api('data','PATCH',{baseRev:(await data(who)).rev,changes:{[kind]:list},remove:[]},who,code);
 const row=(kind,r,x={})=>({id:kind+'-'+randomUUID().slice(0,8),[link[kind]]:home[kind],uploadedOn:'2026-12-27',by:'x',...r,...x});
 const pdf=F('timesheet.pdf'),xlsx=F('excel.xlsx');

 for(const [kind,wrong] of [['billAttachments','sales'],['poAttachments','sales'],['soAttachments','buyer']])await start(kind,pdf,'a.pdf',C[wrong],403);
 await start('billAttachments',pdf,'a.pdf',C.reader,403);await start('employeeDocs',pdf,'a.pdf',admin,400);await start('constructor',pdf,'a.pdf',admin,400);
 assert.equal((await start('poAttachments',pdf,'a.pdf',C.buyer,404,{invoice:'so1'})).error,'This purchase order is no longer available.');
 pass('each document type follows its own access rights');

 const saved={};
 for(const [kind,who] of [['billAttachments','buyer'],['poAttachments','buyer'],['soAttachments','sales']]){
  const a=row(kind,await upload(kind,pdf,'a.pdf',C[who])),b=row(kind,await upload(kind,xlsx,'b.xlsx',C[who])),keep=kind==='billAttachments'?[old]:[];
  await save(kind,[...keep,a,b],C[who]);saved[kind]=[a,b];
  assert.deepEqual(Buffer.from(await (await req('files/item/'+b.id,'GET',undefined,C[who])).arrayBuffer()),xlsx);
 }
 await req('files/item/'+saved.billAttachments[0].id,'GET',undefined,C.reader);await req('files/item/'+saved.billAttachments[0].id,'GET',undefined,C.sales,403);await req('files/item/'+saved.soAttachments[0].id,'GET',undefined,C.buyer,403);
 assert.deepEqual(Buffer.from(await (await req('files/item/old1','GET',undefined,C.buyer)).arrayBuffer()),F('site.png'));
 assert.deepEqual((await data(C.buyer)).data.billAttachments[0],old,'an earlier file stays exactly as it was');
 pass('PDF and Excel on a vendor bill, a purchase order and a sales order; others cannot open them; earlier files unchanged');

 const texts=[];for(const [kind,who] of [['billAttachments','buyer'],['poAttachments','buyer'],['soAttachments','sales']])texts.push((await start(kind,pdf,'c.pdf',C[who],409)).error);
 assert.deepEqual(texts,['vendor bill','purchase order','sales order'].map(d=>`This file is already attached to this ${d}.`));
 assert.equal((await start('billAttachments',F('site.png'),'again.png',C.buyer,409)).existing,'old.png','also compared with earlier files');
 const s=await start('billAttachments',F('site.jpg'),'x.jpg',C.buyer);await api('files/upload/'+s.id+'/0','PUT',F('site.jpg'),C.sales,404);
 const e=await save('billAttachments',[old,...saved.billAttachments,row('billAttachments',{name:'z.pdf',mime:'application/pdf',size:9,digest:'0'.repeat(64)})],C.buyer,422);assert.match(JSON.stringify(e),/has not passed the checks/);
 await save('billAttachments',[old,...saved.billAttachments,row('billAttachments',{name:'z.pdf',mime:'application/pdf',size:14,data:Buffer.from('%PDF-1.4\n%%EOF').toString('base64')})],C.buyer,422);
 pass('duplicates are named per document; unchecked or damaged files are refused');

 /* one content used by several documents is kept until the last one lets go */
 const FS=h.engine.store.files,later=Date.now()+2*86400000;h.storage.db.exec('UPDATE file_store SET created=0');
 await save('billAttachments',[old],C.buyer);await save('poAttachments',[],C.buyer);FS.sweep([(await data(admin)).rev],later);assert.ok(FS.stored(sha(pdf)),'the sales order still uses it');
 assert.equal((await api('files/backup','GET',undefined,admin)).files.length,2);
 await save('soAttachments',[],C.sales);FS.sweep([(await data(admin)).rev],later);assert.ok(!FS.stored(sha(pdf)));
 pass('a file is kept while any document uses it and is part of the backup');
 console.log('SUCCESS: '+n+' document file scenarios');
}finally{h.close();}
