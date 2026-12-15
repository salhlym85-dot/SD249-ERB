import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { harness } from './free-sqlite-adapter.mjs';
import { LIMITS } from '../worker/engine.mjs';
const ROOT=path.resolve(import.meta.dirname,'..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-free-test-'));
const filename=path.join(tmp,'free.sqlite'),token='test-private-setup-token-64-characters-not-for-deployment-0000000000',password='Test-protected-password-2026';
const seed=JSON.parse(fs.readFileSync(path.join(ROOT,'seed/empty-company.json'),'utf8'));
seed.settings.lockDate='2025-12-31';seed.customers=[{id:'C1',name:'Fixture customer'}];
let h=harness(filename,path.join(ROOT,'public'),token),n=0;
const ok=(condition,name)=>{assert.ok(condition,name);console.log('PASS '+(++n)+' '+name)};
async function raw(route,method='GET',body,cookie,extra={}){
 const headers={'Content-Type':'application/json','X-ERP':'1','cf-connecting-ip':'192.0.2.10',...(cookie?{Cookie:cookie}:{}),...extra};
 return h.fetch(new Request('https://erp.example.test'+route,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})}));
}
async function api(route,method='GET',body,cookie,extra){const r=await raw('/api/'+route,method,body,cookie,extra);const type=r.headers.get('content-type')||'';return {status:r.status,body:type.includes('json')?await r.json():await r.text(),cookie:r.headers.get('set-cookie')?.split(';')[0],headers:r.headers}}
try{
 let r=await api('status');ok(r.status===200&&r.body.needsSetup&&r.body.setupTokenRequired&&r.body.freeHosting,'first-run status and free hosting marker');
 ok((await api('data')).status===401,'unauthenticated company data blocked');
 ok((await raw('/js/app/00-letterhead-constants.js')).status===401,'private static asset blocked');
 ok((await raw('/__erp_internal_session')).status===401,'object-internal session route not publicly forwarded');
 r=await raw('/');ok(r.status===200&&r.headers.get('content-security-policy')?.includes("default-src 'none'")&&(await r.text()).includes('login-assets/login.js'),'login returned with CSP');
 ok((await raw('/login-assets/login.css')).status===200,'public login style served');
 ok((await api('setup','POST',{username:'admin',password,setupToken:'incorrect'})).status===403,'wrong setup token rejected');
 r=await api('setup','POST',{username:'admin',name:'Admin',password,setupToken:token});assert.equal(r.status,200,JSON.stringify(r.body));let admin=r.cookie;
 ok(r.headers.get('set-cookie').includes('HttpOnly; Secure; SameSite=Strict')&&admin.startsWith('__Host-erp_sid='),'secure host-only session cookie issued');
 ok((await api('setup','POST',{username:'second',password,setupToken:token})).status===409,'duplicate administrator setup blocked');
 ok((await raw('/js/app/00-letterhead-constants.js','GET',undefined,admin)).status===200,'authenticated assets served');
 ok((await raw('/__erp_internal_session','GET',undefined,admin)).status===404,'internal route unavailable even to authenticated clients');
 ok((await api('data','PUT',{baseRev:0,data:{...seed,journal:[{id:'BAD'}]}},admin)).status===422,'invalid imported ledger rejected');
 ok((await api('data','GET',undefined,admin)).body.rev===0,'failed import leaves revision unchanged');
 r=await api('data','PUT',{baseRev:0,data:seed},admin);assert.equal(r.status,200,JSON.stringify(r.body));let rev=r.body.rev;
 ok(rev===1,'valid import committed to SQLite');
 const roles=[['draft',{},'custom'],['poster',{accounting:{post:true},sales:{post:true}},'custom'],['approver',{sales:{approve:true}},'custom'],['controller',{accounting:{post:true,cancel:true},sales:{post:true,approve:true,cancel:true}},'custom'],['viewer',{},'viewer'],['salesonly',{},'custom']];
 for(const [username,actionPermissions,role] of roles){r=await api('users','POST',{username,password,role,permissions:username==='salesonly'?{sales:'read'}:{accounting:'write',sales:'write'},actionPermissions},admin);assert.equal(r.status,200,JSON.stringify(r.body))}
 const login=async u=>(await api('login','POST',{username:u,password})).cookie;
 const draft=await login('draft'),poster=await login('poster'),approver=await login('approver'),controller=await login('controller'),viewer=await login('viewer'),sales=await login('salesonly');
 ok([draft,poster,approver,controller,viewer,sales].every(Boolean),'six employee accounts authenticate');
 ok(!('journal'in (await api('data','GET',undefined,sales)).body.data),'sales-only account receives no ledger');
 ok((await api('history','GET',undefined,viewer)).status===403,'history protected from viewer');
 ok((await api('security-log','GET',undefined,viewer)).status===403,'audit protected from viewer');
 ok((await api('integrity','GET',undefined,viewer)).status===403,'integrity report protected from viewer');
 const entry=(id,amount=100,source='JE',date='2026-01-01')=>({id,date,source,memo:id,lines:[{account:'1000',debit:amount,credit:0},{account:'4100',debit:0,credit:amount}]});
 const j=entry('J1');
 async function patch(changes,who,expected=200){const result=await api('data','PATCH',{baseRev:rev,changes,remove:[]},who);assert.equal(result.status,expected,JSON.stringify(result.body));if(expected===200)rev=result.body.rev;return result}
 await patch({invoiceDrafts:[{id:'D1',status:'draft'}]},draft);ok(true,'draft prepared without posting rights');
 await patch({journal:[j]},draft,403);ok(true,'draft writer cannot post');
 await patch({journal:[j]},approver,403);ok(true,'approver cannot post');
 await patch({quotations:[{id:'Q1',status:'draft'}]},draft);await patch({quotations:[{id:'Q1',status:'approved'}]},draft,403);await patch({quotations:[{id:'Q1',status:'approved'}]},approver);ok(true,'approval separate from preparation and posting');
 await patch({journal:[j]},viewer,403);ok(true,'viewer cannot modify data');
 await patch({journal:[j]},poster);ok(true,'balanced entry posted with correct permission');
 await patch({journal:[]},poster,403);ok(true,'posting right does not grant cancellation');
 await patch({journal:[{...j,memo:'unauthorized edit'}]},poster,403);ok(true,'posted entry edit needs cancellation right');
 for(const [name,bad] of [['unbalanced',{...entry('J2'),lines:[j.lines[0],{...j.lines[1],credit:99}]}],['unknown account',{...entry('J2'),lines:[{...j.lines[0],account:'MISSING'},j.lines[1]]}],['invalid date',{...entry('J2'),date:'2026-02-31'}],['locked period',entry('J2',100,'JE','2025-12-31')],['negative amount',entry('J2',-10)],['duplicate ID',j]]){
  await patch({journal:[j,bad]},admin,422);ok((await api('data','GET',undefined,admin)).body.rev===rev,name+' rejected atomically');
 }
 await patch({invoices:[{id:'I1',jeId:'missing',total:100}]},admin,422);ok(true,'orphan invoice rejected');
 const inv=entry('INV1',100,'INV');await patch({journal:[j,inv],invoices:[{id:'INV1',jeId:'INV1',customerId:'C1',total:100}],invoiceDrafts:[]},poster);ok(true,'invoice and ledger committed together');
 await patch({journal:[j]},controller,422);ok(true,'linked journal deletion blocked');
 await patch({invoiceDrafts:[{id:'D2',status:'review'}]},draft);await patch({invoiceDrafts:[]},draft,403);ok(true,'reviewed draft removal protected');
 const inv2=entry('INV2',100,'INV'),docs=[{id:'INV1',jeId:'INV1',customerId:'C1',total:100},{id:'INV2',jeId:'INV2',customerId:'C1',total:100}];
 await patch({journal:[j,inv,inv2],invoices:docs,invoiceDrafts:[]},poster,403);await patch({journal:[j,inv,inv2],invoices:docs,invoiceDrafts:[]},controller);ok(true,'approval plus posting enforced for reviewed invoice');
 let concurrent=await Promise.all(['A','B'].map(x=>api('data','PATCH',{baseRev:rev,changes:{leads:[{id:x}]},remove:[]},admin)));
 ok(concurrent.map(x=>x.status).sort().join(',')==='200,409','concurrent saves cannot overwrite silently');rev=concurrent.find(x=>x.status===200).body.rev;
 const saved=await api('data','GET',undefined,admin);ok(saved.body.rev===rev&&saved.body.data.leads.length===1,'only winning revision saved');
 ok((await api('data','PATCH',{baseRev:rev,changes:{leads:[]},remove:[]},admin,{Origin:'https://evil.example'})).status===403,'foreign origin blocked');
 ok((await api('data','PATCH',{baseRev:rev,changes:{leads:[]},remove:[]},admin,{'X-ERP':'0'})).status===403,'CSRF request header required');
 const h0=await api('history','GET',undefined,admin);assert.ok(h0.body.daily.length>=1&&h0.body.revisions.length>=2);ok(h0.body.current.rev===rev,'revision and daily snapshots available');
 const bak=await api('history/'+h0.body.revisions.at(-1),'GET',undefined,admin);ok(bak.status===200&&bak.body.coa.length>0,'backup download produces valid JSON');
 ok((await api('restore','POST',{file:h0.body.revisions.at(-1),baseRev:rev-1},admin)).status===409,'stale backup restore denied');
 r=await api('restore','POST',{file:h0.body.revisions.at(-1),baseRev:rev},admin);ok(r.status===200&&r.body.rev===rev+1,'authorized restore creates new monotonic revision');rev=r.body.rev;
 h.storage.failChunk=true;r=await api('data','PATCH',{baseRev:rev,changes:{leads:[{id:'ROLLBACK'}]},remove:[]},admin);
 ok(r.status===500&&(await api('data','GET',undefined,admin)).body.rev===rev,'injected SQLite failure rolls back state and revision');
 const h1=await api('history','GET',undefined,admin);ok(!h1.body.revisions.includes('rev-'+String(rev+1).padStart(8,'0')+'.json.gz'),'failed transaction leaves no phantom backup');
 const large=randomBytes(1500000).toString('hex');await patch({testAttachment:large},admin);ok(h.storage.db.prepare('SELECT COUNT(*) AS n FROM chunks WHERE rev=?').get(rev).n>1,'compressed snapshot safely spans multiple SQL rows');
 ok((await api('data','GET',undefined,admin)).body.data.testAttachment===large,'chunked snapshot reconstructs exactly');
 await patch({testAttachment:'x'.repeat(LIMITS.dataBytes)},admin,413);ok((await api('data','GET',undefined,admin)).body.rev===rev,'oversize state rejected without changing current revision');
 ok((await api('users/draft','PATCH',{actionPermissions:{sales:{approve:true}}},admin)).status===200&&(await api('me','GET',undefined,draft)).status===401,'permissions update revokes sessions');
 ok((await api('users/admin','PATCH',{disabled:true},admin)).status===400,'final administrator protected');
 const secondController=await login('controller'),newPassword='New-protected-password-2026';
 ok((await api('password','POST',{current:password,password:newPassword},controller)).status===200,'employee password securely changed');
 ok((await api('me','GET',undefined,secondController)).status===401&&(await api('me','GET',undefined,controller)).status===200,'password change revokes other active sessions');
 ok((await api('login','POST',{username:'controller',password})).status===401&&(await api('login','POST',{username:'controller',password:newPassword})).status===200,'new password works, old password rejected');
 ok((await api('users/viewer','PATCH',{disabled:true},admin)).status===200&&(await api('me','GET',undefined,viewer)).status===401,'disabled account session immediately invalidated by server');
 ok((await api('login','POST',{username:'viewer',password})).status===401,'disabled account cannot sign in');
 const beforeRestart=await api('data','GET',undefined,admin);h.close();h=harness(filename,path.join(ROOT,'public'),token);
 const afterRestart=await api('data','GET',undefined,admin);ok(afterRestart.status===200&&afterRestart.body.rev===beforeRestart.body.rev&&afterRestart.body.data.testAttachment===large,'restart retains company data, revision and authenticated session');
 ok((await api('integrity','GET',undefined,admin)).body.count===0,'post-restart integrity report clean');
 for(let i=0;i<8;i++)assert.equal((await api('login','POST',{username:'nosuch',password:'invalid-password'},undefined,{'cf-connecting-ip':'192.0.2.5'})).status,401);
 h.close();h=harness(filename,path.join(ROOT,'public'),token);
 ok((await api('login','POST',{username:'nosuch',password:'invalid-password'},undefined,{'cf-connecting-ip':'192.0.2.5'})).status===429,'rate limiting survives object eviction/restart');
 const logs=await api('security-log','GET',undefined,admin);ok(logs.body.log.some(x=>x.action==='integrity_denied')&&logs.body.log.some(x=>x.action==='restore')&&!JSON.stringify(logs.body).includes(password),'audit logs include blocked writes and restores, no passwords');
 const hash=h.storage.db.prepare('SELECT payload FROM users WHERE key=?').get('admin').payload;ok(hash.includes('scrypt-32768-8-3$')&&!hash.includes(password),'salted scrypt credentials stored, never plaintext');
 ok(!h.storage.db.prepare('SELECT hash FROM sessions').all().some(x=>admin.includes(x.hash)),'raw session tokens are not stored');
 ok((await api('logout','POST',{},admin)).status===200&&(await api('data','GET',undefined,admin)).status===401,'logout revokes persisted session');
 console.log('SUCCESS: '+n+' free-engine checks, using actual SQLite storage');
}finally{h.close();const safe=path.resolve(tmp);if(path.dirname(safe)===path.resolve(os.tmpdir())&&path.basename(safe).startsWith('sumou-free-test-'))fs.rmSync(safe,{recursive:true,force:true})}
