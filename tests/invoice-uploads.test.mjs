// Invoice files on the server: content checks, limits, rights, duplicates, interrupted uploads, clean-up, archive and restore.
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {harness} from './free-sqlite-adapter.mjs';
import C from '../server/file-check.js';import R from '../public/js/file-rules.js';
const dir=path.resolve(import.meta.dirname,'fixtures/files'),F=n=>fs.readFileSync(path.join(dir,n));
let n=0;const pass=s=>console.log('PASS '+(++n)+' '+s);
const why=(b,name)=>{try{return C.check(b,name);}catch(e){assert.ok(e.reason,name+': '+e.stack);return e.reason;}};
/* ---- what a file really is ---- */
for(const f of ['word.docx','excel.xlsx','word.doc','excel.xls','timesheet.pdf','site.jpg','site.png'])assert.equal(why(F(f),f),R.types[R.extension(f)],f);
const cut=(f,k=.6)=>F(f).subarray(0,Math.floor(F(f).length*k)),flip=(f,at)=>{const b=Buffer.from(F(f));b[at]^=0x55;return b;};
assert.deepEqual(['word.docx','excel.xlsx','word.doc','excel.xls','timesheet.pdf','site.jpg','site.png'].map(f=>why(cut(f),f)),['office','office','office','office','pdf','image','image'],'cut short');
assert.equal(why(flip('word.docx',900),'a.docx'),'office');assert.equal(why(flip('site.png',400),'a.png'),'image');
assert.deepEqual(['locked.pdf','locked.doc','locked.xls','locked.xlsx'].map(f=>why(F(f),f)),['locked','lockedOffice','lockedOffice','lockedOffice']);
const rename=(b,from,to)=>{b=Buffer.from(b);const at=b.indexOf(Buffer.from(from+'\0','utf16le'));assert.ok(at>0);b.fill(0,at,at+64);b.write(to,at,'utf16le');b.writeUInt16LE(to.length*2+2,at+64);return b;};
function zip(entries){const parts=[],dirs=[];let at=0;for(const [name,text] of entries){const d=Buffer.from(text),m=Buffer.alloc(26),nb=Buffer.from(name);m.writeUInt16LE(20,0);m.writeUInt32LE(R.crc32(d),10);m.writeUInt32LE(d.length,14);m.writeUInt32LE(d.length,18);m.writeUInt16LE(nb.length,22);
 const h=Buffer.concat([Buffer.from('PK\x03\x04'),m,nb,d]),t=Buffer.alloc(14);t.writeUInt32LE(at,10);dirs.push(Buffer.concat([Buffer.from('PK\x01\x02'),Buffer.from([20,0]),m,t,nb]));parts.push(h);at+=h.length;}
 const c=Buffer.concat(dirs),e=Buffer.alloc(22);e.write('PK\x05\x06','latin1');e.writeUInt16LE(entries.length,8);e.writeUInt16LE(entries.length,10);e.writeUInt32LE(c.length,12);e.writeUInt32LE(at,16);return Buffer.concat([...parts,c,e]);}
const doc=[['[Content_Types].xml','<Types></Types>'],['word/document.xml','<w:document/>']],rel=(type,mode='External')=>['word/_rels/settings.xml.rels','<Relationships><Relationship Id="r" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'+type+'" Target="http://example.test/x" TargetMode="'+mode+'"/></Relationships>'];
// Structurally complete synthetic PDF, with an escaped object-stream type.
// The action marker is inert, never opened or executed.
function packedPdf(action,filter='/FlateDecode'){
 const parts=[Buffer.from('%PDF-1.5\n')],offsets=[];
 const obj=(id,body)=>{offsets[id]=parts.reduce((n,b)=>n+b.length,0);parts.push(Buffer.from(id+' 0 obj\n'),Buffer.from(body),Buffer.from('\nendobj\n'));};
 obj(1,'<< /Type /Catalog /Pages 2 0 R /OpenAction 5 0 R >>');
 obj(2,'<< /Type /Pages /Count 1 /Kids [3 0 R] >>');
 obj(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>');
 const stream=deflateSync(Buffer.from('5 0 '+action));
 obj(4,Buffer.concat([Buffer.from('<< /Type /Obj#53tm /N 1 /First 4 /Length '+stream.length+' /Filter '+filter+' >>\nstream\n'),stream,Buffer.from('\nendstream')]));
 const xref=parts.reduce((n,b)=>n+b.length,0),x=Buffer.alloc(7*7);
 for(let i=0;i<7;i++){const a=i*7;x[a]=i===0?0:i===5?2:1;x.writeUInt32BE(i===5?4:i===6?xref:offsets[i]||0,a+1);x.writeUInt16BE(i===0?65535:0,a+5);}
 obj(6,Buffer.concat([Buffer.from('<< /Type /XRef /Root 1 0 R /Size 7 /W [1 4 2] /Length '+x.length+' >>\nstream\n'),x,Buffer.from('\nendstream')]));
 parts.push(Buffer.from('startxref\n'+xref+'\n%%EOF\n'));return Buffer.concat(parts);
}
const packedUnsafe=packedPdf('<< /S /JavaScript /JS () >>');
assert.equal(why(packedUnsafe,'packed.pdf'),'unsafe');
assert.equal(why(packedPdf('<< /Type /Example >>'),'packed.pdf'),R.types['.pdf']);
assert.equal(why(packedPdf('<< /Type /Example >>','/LZWDecode'),'packed.pdf'),'unsafe');
const workbook=zip([['[Content_Types].xml','<Types></Types>'],['xl/workbook.xml','<workbook/>']]);
const nested=(contents)=>zip([...doc,['word/embeddings/workbook.xlsx',contents]]);
const encodedExternal=zip([...doc,rel('attached&#x54;emplate')]);
const utf16Rel=rel('attachedTemplate');
const utf16External=zip([...doc,[utf16Rel[0],Buffer.concat([Buffer.from([255,254]),Buffer.from(utf16Rel[1],'utf16le')])]]);
const nestedMacro=nested(zip([['[Content_Types].xml','<Types></Types>'],['xl/workbook.xml','<workbook/>'],['xl/vbaProject.bin','inert fixture']]));
const nameMismatch=zip(doc);nameMismatch[30]^=1;
assert.equal(why(nested(workbook),'nested.docx'),R.types['.docx']);
assert.equal(why(zip([...doc,rel('hyper&#x6c;ink')]),'link.docx'),R.types['.docx']);
for(const b of [encodedExternal,utf16External,nestedMacro,nested(Buffer.from('not an office archive'))])assert.equal(why(b,'unsafe.docx'),'unsafe');
assert.equal(why(nameMismatch,'mismatch.docx'),'office');
assert.equal(why(zip(doc),'a.docx'),R.types['.docx']);assert.equal(why(zip([...doc,rel('hyperlink')]),'a.docx'),R.types['.docx'],'ordinary links are fine');
for(const [label,b,name] of [['macro in .docx',zip([...doc,['word/vbaProject.bin','x']]),'a.docx'],['macro in .doc',rename(F('word.doc'),'1Table','Macros'),'a.doc'],['embedded program',zip([...doc,['word/embeddings/run.exe','x']]),'a.docx'],['embedded object',zip([...doc,['word/embeddings/oleObject1.bin','x']]),'a.docx'],
 ['outside template',zip([...doc,rel('attachedTemplate')]),'a.docx'],['path trick',zip([...doc,['../../x.xml','x']]),'a.docx'],['script in a PDF',F('script.pdf'),'a.pdf'],['program named .pdf',Buffer.concat([Buffer.from('MZ'),Buffer.alloc(300)]),'a.pdf'],['web page named .jpg',Buffer.from('<html><script>1</script>'),'a.jpg'],
 ['virus test file',Buffer.concat([F('timesheet.pdf'),Buffer.from(C.EICAR)]),'a.pdf']])assert.equal(why(b,name),'unsafe',label);
assert.equal(why(F('site.png'),'a.pdf'),'format');assert.equal(why(F('word.docx'),'a.xlsx'),'office');assert.equal(why(F('site.jpg'),'a.exe'),'format');
const L=R.limits();
assert.deepEqual(['a.exe','a.pdf.exe','a','.pdf','a.exe.pdf','a.xlsm','a.svg','تايم شيت.pdf','a.PDF','عقد\u202efdp.exe'].map(x=>R.problem(x,10,L)),['format','format','format','format','name','format','format','','','format']);
assert.equal(R.cleanName('../../etc/a\u202e\u0000.pdf'),'.._.._etc_a.pdf');assert.deepEqual(R.limits({fileMB:500,files:0,totalMB:'x'}),{fileMB:25,files:20,totalMB:100});
pass('real files accepted; damaged, locked, renamed, macro, script and program files refused');

const setupToken='test-only-files-bootstrap-secret-0000000000000000',password='Test-only-Files-Password-2026',pub=path.resolve(dir,'../../../public');
const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'sumou-files-')),'t.sqlite');let h=harness(file,pub,setupToken);
async function req(route,method='GET',body,cookie,expected=200){
 const raw=body instanceof Uint8Array,r=await h.fetch(new Request('https://erp.example.test/api/'+route,{method,headers:{'X-ERP':'1',...(raw?{'Content-Type':'application/octet-stream'}:{'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{})},...(method==='GET'?{}:{body:raw?body:JSON.stringify(body??{})})}));
 assert.equal(r.status,expected,route+' '+method+': '+(r.status===expected?'':await r.clone().text()));return r;
}
const api=async(...a)=>{const r=await req(...a);return Object.assign(await r.json(),{cookie:r.headers.get('set-cookie')?.split(';')[0]});};
const sha=b=>createHash('sha256').update(b).digest('hex');
const big=(size,seed)=>{const p=F('site.png'),pad=Buffer.alloc(size-p.length-12,seed),head=Buffer.alloc(8);head.writeUInt32BE(pad.length,0);head.write('teSt',4);const crc=Buffer.alloc(4);crc.writeUInt32BE(R.crc32(head.subarray(4),pad),0);return Buffer.concat([p.subarray(0,33),head,pad,crc,p.subarray(33)]);};
try{
 const admin=(await api('setup','POST',{username:'admin',name:'Admin',password,setupToken})).cookie,C1={admin};
 const seed=JSON.parse(fs.readFileSync(path.resolve(pub,'../seed/empty-company.json')));
 seed.customers=[{id:'c1',name:'Al-Robaya Company'}];seed.journal=['i1','i2'].map(id=>({id,date:'2026-12-01',memo:id,source:'INV',lines:[{account:'1200',debit:115,credit:0,partner:'c1'},{account:'4100',debit:0,credit:100},{account:'2100',debit:0,credit:15}]}));
 seed.invoices=['i1','i2'].map(id=>({id,no:id,customerId:'c1',date:'2026-12-01',due:'2026-12-31',total:115,ret:0,paidTrade:0,paidRet:0,jeId:id,lines:[],payments:[]}));
 await api('data','PUT',{baseRev:0,data:seed},admin);
 for(const [u,p] of [['sales',{sales:'write'}],['reader',{sales:'read'}],['hrman',{hr:'write'}]]){await api('users','POST',{username:u,name:u,password,role:'custom',permissions:p},admin);C1[u]=(await api('login','POST',{username:u,password})).cookie;}
 const {sales,reader,hrman:hr}=C1;
 const start=(b,name,x={},who=sales,code=200)=>api('files','POST',{invoice:'i1',slot:'timesheet',name,size:b.length,digest:sha(b),batch:randomUUID(),...x},who,code);
 const parts=async(s,b,who=sales,skip=[])=>{for(let i=0;i<s.parts;i++)if(!skip.includes(i))await api('files/upload/'+s.id+'/'+i,'PUT',b.subarray(i*s.part,(i+1)*s.part),who);};
 const upload=async(b,name,x,who=sales,code=200)=>{const s=await start(b,name,x,who);if(s.ready)return s;await parts(s,b,who);return api('files/upload/'+s.id,'POST',{},who,code);};
 const data=async(who=sales)=>api('data','GET',undefined,who);
 const save=async(list,who=sales,code=200)=>{const d=await data(who);return api('data','PATCH',{baseRev:d.rev,changes:{invAttachments:list},remove:[]},who,code);};
 const row=(r,x={})=>({id:'a'+randomUUID().slice(0,8),invId:'i1',slot:'timesheet',uploadedOn:'2026-12-27',by:'sales',...r,...x});
 const pdf=F('timesheet.pdf');
 /* ---- rights ---- */
 await start(pdf,'t.pdf',{},'',401);await start(pdf,'t.pdf',{},reader,403);await start(pdf,'t.pdf',{},hr,403);await start(pdf,'t.pdf',{invoice:'none'},sales,404);
 assert.equal((await start(pdf,'t.pdf',{},reader,403)).error,'You do not have permission to upload attachments.');
 const s1=await start(pdf,'t.pdf');await api('files/upload/'+s1.id+'/0','PUT',pdf,reader,404);await api('files/upload/'+s1.id,'POST',{},admin,404);
 await parts(s1,pdf);const ok=(await api('files/upload/'+s1.id,'POST',{},sales)).ready;assert.deepEqual(ok,{name:'t.pdf',mime:'application/pdf',size:pdf.length,digest:sha(pdf)});
 const a1=row(ok);await save([a1]);
 const got=await req('files/item/'+a1.id,'GET',undefined,reader);assert.deepEqual(Buffer.from(await got.arrayBuffer()),pdf);assert.match(got.headers.get('content-disposition'),/^attachment/);assert.equal(got.headers.get('content-type'),'application/octet-stream');
 await req('files/item/'+a1.id,'GET',undefined,hr,403);await req('files/item/'+a1.id,'GET',undefined,undefined,401);assert.equal((await api('files/item/nothing','GET',undefined,sales,404)).error,'This file is not available. Please contact your administrator.');
 pass('only sales users with edit rights upload; readers download; another person cannot touch an upload');
 /* ---- the log of the invoice ---- */
 const log=(await api('activity?section=invoices&docId=i1','GET',undefined,sales)).events;assert.deepEqual([log[0].by,log[0].facts.act,log[0].changes],['sales','files',[{f:'file_added',to:'t.pdf',slot:'timesheet'}]]);
 /* ---- the server refuses records without a checked file ---- */
 const bad=async(r,re)=>{const e=await save([a1,r],sales,422);assert.match(e.error+JSON.stringify(e.issues),re);};
 await bad(row({...ok,digest:'0'.repeat(64)}),/has not passed the checks/);await bad(row({...ok,size:5}),/does not match/);await bad(row({...ok,name:'t.docx'}),/does not match/);await bad(row({...ok,name:'../t.pdf'}),/name is not valid/);
 await bad(row(ok),/already attached/);await bad(row({...ok,data:'QUJD'}),/not valid/);await bad(row({name:'x.pdf',mime:'application/pdf',size:14,data:Buffer.from('%PDF-1.4\n%%EOF').toString('base64')}),/damaged/);await bad(row({name:'x.pdf'}),/no file/);
 await save([a1,row(ok,{invId:'none'})],sales,422);
 pass('the company data accepts only files that passed the server checks');
 /* ---- duplicates ---- */
 const dup=await start(pdf,'other name.pdf',{},sales,409);assert.deepEqual([dup.reason,dup.existing,dup.error],['duplicate','t.pdf','This file is already attached to this invoice.']);
 const copy=await start(pdf,'other name.pdf',{copy:true});assert.ok(copy.ready,'the same content is not sent twice');await save([a1,row(copy.ready,{copy:true})]);await save([a1]);
 assert.ok((await start(pdf,'t.pdf',{invoice:'i2'})).ready);
 // A digest accepted by an earlier release is not grandfathered into new records.
 const oldDigest=sha(encodedExternal),db=h.storage.db;
 db.prepare('INSERT INTO file_store VALUES (?,?,?,?)').run(oldDigest,encodedExternal.length,R.types['.docx'],Date.now());
 db.prepare('INSERT INTO file_parts VALUES (?,?,?)').run(oldDigest,0,encodedExternal);
 await start(encodedExternal,'old.docx',{},sales,422);
 await bad(row({name:'old.docx',mime:R.types['.docx'],size:encodedExternal.length,digest:oldDigest}),/current security checks/);
 db.prepare('DELETE FROM file_parts WHERE owner=?').run(oldDigest);
 db.prepare('DELETE FROM file_store WHERE digest=?').run(oldDigest);
 pass('same content on the same invoice is reported with the existing name; a separate copy is a choice');
 /* ---- limits ---- */
 const e25=await start(Buffer.alloc(0),'big.pdf',{size:25*R.MB+1,digest:'1'.repeat(64)},sales,413);assert.equal(e25.error,'File exceeds the maximum allowed size of 25 MB.');
 assert.equal((await start(pdf,'run.exe',{},sales,400)).error,'This file format is not supported.');
 const batch=randomUUID();for(let i=0;i<4;i++)await start(pdf,'p'+i+'.pdf',{batch,size:24*R.MB,digest:String(i).repeat(64)});assert.equal((await start(pdf,'p5.pdf',{batch,size:5*R.MB,digest:'5'.repeat(64)},sales,413)).reason,'total');
 const many=randomUUID();for(let i=0;i<20;i++)await start(pdf,'m'+i+'.pdf',{batch:many,size:100,digest:sha(Buffer.from('m'+i))});assert.equal((await start(pdf,'m21.pdf',{batch:many,size:100,digest:sha(Buffer.from('m21'))},sales,400)).error,'Maximum 20 files can be uploaded at once.');
 await api('data','PATCH',{baseRev:(await data(admin)).rev,changes:{settings:{...(await data(admin)).data.settings,invoiceFiles:{fileMB:2,files:3,totalMB:5}}},remove:[]},admin);
 assert.equal((await start(pdf,'q.pdf',{size:3*R.MB,digest:'6'.repeat(64)},sales,413)).error,'File exceeds the maximum allowed size of 2 MB.');assert.deepEqual((await data(sales)).data.settings.invoiceFiles,{fileMB:2,files:3,totalMB:5});
 const st=(await data(admin)).data.settings;delete st.invoiceFiles;await api('data','PATCH',{baseRev:(await data(admin)).rev,changes:{settings:st},remove:[]},admin);
 h.storage.db.exec("DELETE FROM file_uploads WHERE state='open'");
 pass('size, number and total limits on the server, changed by the administrator');
 /* ---- interrupted, damaged and refused uploads ---- */
 const img=big(3*R.MB+500,7),s2=await start(img,'site photo.png');assert.equal(s2.parts,4);await parts(s2,img,sales,[2]);
 const gap=await api('files/upload/'+s2.id,'POST',{},sales,409);assert.deepEqual(gap.have,[0,1,3]);
 const again=await start(img,'site photo.png');assert.equal(again.id,s2.id);assert.deepEqual(again.have,[0,1,3],'continues where it stopped');
 await api('files/upload/'+s2.id+'/2','PUT',img.subarray(0,500),sales,400);await api('files/upload/'+s2.id+'/9','PUT',img.subarray(0,500),sales,400);
 await api('files/upload/'+s2.id+'/2','PUT',img.subarray(2*R.MB,3*R.MB),sales);assert.equal((await api('files/upload/'+s2.id,'POST',{},sales)).ready.mime,'image/png');assert.ok((await api('files/upload/'+s2.id,'POST',{},sales)).ready,'repeating the last step is harmless');
 const s3=await start(pdf,'wrong.pdf',{invoice:'i2',size:pdf.length,digest:'7'.repeat(64)});await parts(s3,pdf);assert.equal((await api('files/upload/'+s3.id,'POST',{},sales,400)).reason,'interrupted');
 for(const [f,name,msg] of [[cut('timesheet.pdf'),'cut.pdf','Unable to open this PDF. Please upload a valid document.'],[F('locked.pdf'),'lock.pdf','This PDF is password-protected. Please upload an unlocked copy.'],[F('script.pdf'),'js.pdf','Upload blocked because the file failed security validation.'],[packedUnsafe,'packed.pdf','Upload blocked because the file failed security validation.'],[encodedExternal,'encoded.docx','Upload blocked because the file failed security validation.'],[nestedMacro,'nested.docx','Upload blocked because the file failed security validation.']])assert.equal((await upload(f,name,{},sales,422)).error,msg);
 const q=s=>h.storage.db.prepare(s).get();assert.equal(q('SELECT COUNT(*) AS n FROM file_parts WHERE owner NOT IN (SELECT digest FROM file_store)').n,0,'nothing of a refused file is kept');
 assert.deepEqual((await data()).data.invAttachments.map(a=>a.id),[a1.id]);assert.ok(h.storage.db.prepare("SELECT 1 FROM security WHERE action='invoice_file_blocked' AND actor='sales'").get());
 pass('an interrupted upload continues; refused files leave no trace on the invoice and are recorded');
 /* ---- 25 MB ---- */
 const max=big(25*R.MB,3),t0=Date.now();const full=(await upload(max,'scan.png',{slot:'po'})).ready;const a2=row(full,{slot:'po'});await save([a1,a2]);assert.equal(sha(Buffer.from(await (await req('files/item/'+a2.id,'GET',undefined,sales)).arrayBuffer())),full.digest);
 assert.ok(JSON.stringify((await data(admin)).data).length<R.MB,'the company data stays small');console.log('  25 MB sent, checked and read back in '+(Date.now()-t0)+' ms');
 pass('a 25 MB file is stored outside the company data');
 /* ---- removal, clean-up, history ---- */
 const revWith=(await data(admin)).rev;await save([a1]);assert.equal((await api('activity?section=invoices&docId=i1','GET',undefined,sales)).events[0].changes[0].f,'file_removed');await req('files/item/'+a2.id,'GET',undefined,sales,404);
 await save([],reader,403);
 const FS=h.engine.store.files,has=d=>!!FS.stored(d),later=Date.now()+2*86400000,revs=()=>h.engine.store.rows('SELECT rev FROM snapshots').map(r=>r.rev);
 h.storage.db.exec('UPDATE file_store SET created=0');const pic=sha(img);assert.ok(has(pic));const s4=await start(big(2*R.MB,9),'left.png');await api('files/upload/'+s4.id+'/0','PUT',big(2*R.MB,9).subarray(0,R.MB),sales);
 FS.sweep(revs(),later);assert.ok(!has(pic),'checked but never attached');assert.ok(has(full.digest),'kept while an earlier revision uses it');assert.equal(q('SELECT COUNT(*) AS n FROM file_uploads').n,0);assert.equal(q("SELECT COUNT(*) AS n FROM file_parts WHERE owner='"+s4.id+"'").n,0);
 const beforeRestore=await data(admin);
 const damaged=Buffer.from(pdf);damaged[0]^=1;
 db.prepare('UPDATE file_parts SET value=? WHERE owner=? AND idx=0').run(damaged,a1.digest);
 const restoreFile='rev-'+String(revWith).padStart(8,'0')+'.json.gz';
 await api('restore','POST',{baseRev:beforeRestore.rev,file:restoreFile},admin,422);
 assert.deepEqual(await data(admin),beforeRestore);
 db.prepare('UPDATE file_parts SET value=? WHERE owner=? AND idx=0').run(pdf,a1.digest);
 const missing=structuredClone(beforeRestore.data);missing.invAttachments[0].digest='0'.repeat(64);
 await api('data','PUT',{baseRev:beforeRestore.rev,data:missing},admin,422);
 assert.deepEqual(await data(admin),beforeRestore);
 pass('restore refuses missing or corrupted external file evidence and preserves the revision');
 await api('restore','POST',{baseRev:(await data(admin)).rev,file:'rev-'+String(revWith).padStart(8,'0')+'.json.gz'},admin);assert.equal((await req('files/item/'+a2.id,'GET',undefined,sales)).status,200,'an earlier revision brings its files back');
 await save([a1]);FS.sweep([(await data(admin)).rev],later);assert.ok(!has(full.digest),'removed once no kept revision uses it');assert.ok(has(ok.digest));
 FS.year(2026,{collections:{invAttachments:[a1]}});FS.sweep([],later);await save([]);FS.sweep([(await data(admin)).rev],later);assert.ok(has(ok.digest),'an archived year keeps its files');FS.year(2026,null);await save([a1]);
 pass('unfinished uploads are cleaned up; a removed file is kept as long as a stored revision needs it');
 /* ---- restart, lost storage and backup ---- */
 h.close();h=harness(file,pub,setupToken);assert.equal((await req('files/item/'+a1.id,'GET',undefined,sales)).status,200);
 await api('files/backup','GET',undefined,sales,403);h.storage.db.exec('DELETE FROM file_parts;DELETE FROM file_store');
 assert.equal((await api('files/item/'+a1.id,'GET',undefined,sales,404)).reason,'missing');assert.deepEqual((await api('files/backup','GET',undefined,admin)).files.map(f=>[f.digest,f.available]),[[ok.digest,false]]);
 await start(pdf,'t.pdf',{purpose:'restore'},sales,403);await start(img,'x.png',{purpose:'restore'},admin,400);await upload(pdf,'t.pdf',{purpose:'restore',invoice:''},admin);assert.equal((await req('files/item/'+a1.id,'GET',undefined,sales)).status,200);
 pass('files survive a restart; an administrator can put missing files back, and only those');
 console.log('SUCCESS: '+n+' invoice file scenarios');
}finally{h.close();}
