import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
// Real local Workers runtime, using only isolated Durable Object state.
// Wrangler is pinned in package-lock.json; --local prohibits real deploy.
const root=resolve(import.meta.dirname,'..'),dir=mkdtempSync(join(tmpdir(),'sumou-zatca-worker-'));
const port=await new Promise(resolvePort=>{const x=createServer().listen(0,'127.0.0.1',()=>{const p=x.address().port;x.close(()=>resolvePort(p));});});
const token='isolated-test-token-never-production-0123456789',password='Synthetic-only-password-1234';
const home=join(dir,'home');mkdirSync(join(home,'.config'),{recursive:true});
const command=join(root,'node_modules','wrangler','bin','wrangler.js');
const args=[command,'dev','--local','--config',join(root,'wrangler.toml'),'--ip','127.0.0.1','--port',String(port),'--persist-to',join(dir,'state'),'--var','ERP_SETUP_TOKEN:'+token,'--show-interactive-dev-session=false'];
const child=spawn(process.execPath,args,{cwd:root,detached:process.platform!=='win32',env:{...process.env,HOME:home,XDG_CONFIG_HOME:join(home,'.config'),WRANGLER_LOG_PATH:join(dir,'logs'),WRANGLER_SEND_METRICS:'false',CI:'1',CLOUDFLARE_CF_FETCH_ENABLED:'false',NO_PROXY:'127.0.0.1,localhost'},stdio:['ignore','pipe','pipe']});
let log='';for(const channel of [child.stdout,child.stderr])channel.on('data',d=>log=(log+d).slice(-20000));
let exited=false;child.on('exit',()=>exited=true);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const base='http://127.0.0.1:'+port+'/api/';
const api=async(route,method='GET',body,cookie)=>{
 const r=await fetch(base+route,{signal:AbortSignal.timeout(30000),method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
};
const seed=JSON.parse(readFileSync(join(root,'seed/empty-company.json'),'utf8'));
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
 let ready=false;for(let i=0;i<90&&!exited;i++){try{if((await api('status')).status===200){ready=true;break;}}catch{}await delay(500);}
 assert.ok(ready,'Actual local Worker failed to start: '+log);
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
 console.log('PASS actual Workerd server archives a closed year with identical balances');
 r=await api('years','GET',undefined,admin);assert.equal(r.body.years[0].stored,true);
 r=await api('years/2025','GET',undefined,admin);assert.deepEqual(r.body.collections.invoices.map(x=>x.id),['INV-1']);
 r=await api('years/2025/archive','POST',{baseRev:(await api('data','GET',undefined,admin)).body.rev},admin);assert.equal(r.status,409,'a year is archived once');
 const same=(await api('data','GET',undefined,admin)).body;
 const accepted=await api('data','PUT',{baseRev:same.rev,data:same.data},admin);
 assert.equal(accepted.status,200,JSON.stringify(accepted.body));console.log('PASS matching archive evidence allows replacement in Workerd');
 const now=(await api('data','GET',undefined,admin)).body;
 const mismatched=structuredClone(now.data);mismatched.archivedYears[0].archiveDigest='0'.repeat(64);
 assert.equal((await api('data','PUT',{baseRev:now.rev,data:mismatched},admin)).status,422);
 assert.deepEqual((await api('data','GET',undefined,admin)).body,now);
 console.log('PASS mismatched archive digest leaves state unchanged');
 r=await api('years/2025/restore','POST',{baseRev:now.rev},admin);assert.equal(r.status,200,JSON.stringify(r.body));
 const back=(await api('data','GET',undefined,admin)).body.data;
 assert.deepEqual(balances(back),balances(before.data));
 assert.deepEqual(back.invoices.map(x=>x.id).sort(),['INV-1','INV-2']);
 assert.ok(!back.journal.some(e=>e.id==='ARCH-2025')&&!back.archivedYears);
 assert.equal((await api('years/2025','GET',undefined,admin)).status,404,'restored year is no longer archived');
 console.log('PASS actual Workerd server reads and restores the archive');
 const final=(await api('data','GET',undefined,admin)).body;
 for(const [route,method,body] of [
  ['restore','POST',{baseRev:final.rev,file:'rev-00000002.json.gz'}],
  ['data','PUT',{baseRev:final.rev,data:after}]
 ]){
  const denied=await api(route,method,body,admin);assert.equal(denied.status,422,JSON.stringify(denied.body));
  assert.deepEqual((await api('data','GET',undefined,admin)).body,final,'failed restore leaves revision and company data unchanged');
 }
 console.log('PASS missing historical archive cannot replace live records');
 const badFile=structuredClone(final.data);
 badFile.invAttachments=[{id:'fixture-missing',invId:'INV-2',name:'missing.pdf',mime:'application/pdf',digest:'f'.repeat(64),size:20}];
 assert.equal((await api('data','PUT',{baseRev:final.rev,data:badFile},admin)).status,422);
 assert.deepEqual((await api('data','GET',undefined,admin)).body,final);
 console.log('PASS missing attachment cannot replace Workerd company data');
 const pdf=readFileSync(join(root,'tests/fixtures/files/timesheet.pdf')),digest=createHash('sha256').update(pdf).digest('hex');
 const upload=await api('files','POST',{invoice:'INV-2',slot:'timesheet',name:'test.pdf',size:pdf.length,digest,batch:randomUUID()},admin);
 assert.equal(upload.status,200,JSON.stringify(upload.body));
 const part=await fetch(base+'files/upload/'+upload.body.id+'/0',{method:'PUT',headers:{'X-ERP':'1',Cookie:admin,'Content-Type':'application/octet-stream'},body:pdf});
 assert.equal(part.status,200,await part.text());
 const finished=await api('files/upload/'+upload.body.id,'POST',{},admin);assert.equal(finished.status,200,JSON.stringify(finished.body));
 const attached={...final.data,invAttachments:[{id:'fixture-file',invId:'INV-2',slot:'timesheet',uploadedOn:'2026-12-31',by:'admin',...finished.body.ready}]};
 const saved=await api('data','PUT',{baseRev:final.rev,data:attached},admin);assert.equal(saved.status,200,JSON.stringify(saved.body));
 const actual=(await api('data','GET',undefined,admin)).body;
 assert.equal((await api('restore','POST',{baseRev:actual.rev,file:'rev-'+String(actual.rev).padStart(8,'0')+'.json.gz'},admin)).status,200);
 const downloaded=await fetch(base+'files/item/fixture-file',{headers:{Cookie:admin,'X-ERP':'1'}});
 assert.equal(downloaded.status,200);assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),pdf);
 console.log('PASS legitimate attachment upload, exact historical restore and download in Workerd');

}catch(e){console.error(log);throw e;}finally{
 if(!exited)try{process.platform==='win32'?child.kill():process.kill(-child.pid,'SIGTERM');}catch(_){}
 for(let i=0;i<20&&!exited;i++)await delay(100);
 if(!exited)try{process.platform==='win32'?child.kill('SIGKILL'):process.kill(-child.pid,'SIGKILL');}catch(_){}
 rmSync(dir,{recursive:true,force:true});
}
