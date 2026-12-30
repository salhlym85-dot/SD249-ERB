// The accounting reset on the Cloudflare engine (30 Dec 2026): administrator only, preview, typed confirmation, the
// current revision, accounting emptied, master data kept, previous revision in the backups.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { harness } from './free-sqlite-adapter.mjs';
const ROOT=path.resolve(import.meta.dirname,'..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-reset-engine-'));
const token='test-private-setup-token-64-characters-not-for-deployment-0000000000',password='Test-protected-password-2026';
const h=harness(path.join(tmp,'free.sqlite'),path.join(ROOT,'public'),token);
async function api(route,method='GET',body,cookie){
 const r=await h.fetch(new Request('https://erp.example.test/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1','cf-connecting-ip':'192.0.2.10',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}));
 const type=r.headers.get('content-type')||'';return {status:r.status,body:type.includes('json')?await r.json():await r.text(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
const seed=JSON.parse(fs.readFileSync(path.join(ROOT,'seed/empty-company.json'),'utf8'));
seed.customers=[{id:'C1',name:'Fixture customer'}];
const cash=seed.coa.find(a=>a.type==='asset'&&a.active!==false).code,rev=seed.coa.find(a=>a.type==='revenue'&&a.active!==false).code;
seed.journal=[{id:'JE-TEST-1',date:'2026-12-20',memo:'Test entry',source:'JE',lines:[{account:cash,debit:100,credit:0},{account:rev,debit:0,credit:100}]}];
let r=await api('setup','POST',{username:'admin',name:'Admin',password,setupToken:token});assert.equal(r.status,200,JSON.stringify(r.body));const admin=r.cookie;
r=await api('data','PUT',{baseRev:0,data:seed},admin);assert.equal(r.status,200,JSON.stringify(r.body));
assert.equal((await api('users','POST',{username:'editor',name:'Editor',password,role:'editor'},admin)).status,200);
const editor=(await api('login','POST',{username:'editor',password})).cookie;
assert.equal((await api('reset-accounting','POST',{dryRun:true},editor)).status,403,'editor refused');
const dry=await api('reset-accounting','POST',{dryRun:true},admin);assert.equal(dry.status,200,JSON.stringify(dry.body));assert.equal(dry.body.removed.journal,1);
assert.equal((await api('reset-accounting','POST',{confirm:'RESET ACCOUNTING',baseRev:dry.body.rev-1},admin)).status,409,'stale revision refused');
assert.equal((await api('reset-accounting','POST',{confirm:'no',baseRev:dry.body.rev},admin)).status,400,'typed confirmation required');
r=await api('reset-accounting','POST',{confirm:'RESET ACCOUNTING',baseRev:dry.body.rev},admin);assert.equal(r.status,200,JSON.stringify(r.body));
const data=(await api('data','GET',undefined,admin)).body.data;
assert.deepEqual([data.journal.length,data.icv,data.customers.length],[0,0,1],'accounting emptied, customers kept');
const hist=await api('history','GET',undefined,admin);assert.ok(JSON.stringify(hist.body).includes('rev-'),'previous revisions stay in the backups');
console.log('PASS accounting reset on the Cloudflare engine: admin only, preview, confirmation, current revision, emptied, backups kept');
