'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-integrity-'));
process.env.DATA_DIR=tmp;process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server'),I=require('../server/integrity'),A=require('../public/js/access-policy');
const pw='Test-password-12345',clone=x=>JSON.parse(JSON.stringify(x));
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/api/';
 let n=0;const ok=(v,l)=>{assert.ok(v,l);console.log('PASS '+(++n)+' '+l)};
 async function api(p,method='GET',body,cookie){const r=await fetch(url+p,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 const admin=(await api('setup','POST',{username:'admin',password:pw})).cookie;
 const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
 seed.settings.lockDate='2025-12-31';seed.customers=[{id:'C1',name:'Fixture customer'}];
 let rev=0;
 async function patch(changes,cookie=admin,expected=200){const r=await api('data','PATCH',{baseRev:rev,changes,remove:[]},cookie);assert.equal(r.status,expected,JSON.stringify(r.body));if(r.status===200)rev=r.body.rev;return r;}
 async function get(){return (await api('data','GET',undefined,admin)).body;}
 const entry=(id,source='JE',value=100)=>({id,date:'2026-01-01',source,memo:id,lines:[{account:'1000',debit:value,credit:0},{account:'4100',debit:0,credit:value}]});
 const a=entry('J1');assert.equal((await api('data','PUT',{baseRev:0,data:{...seed,journal:[{...a,lines:[a.lines[0]]}]}},admin)).status,422);ok((await get()).rev===0,'invalid initial import does not initialize state');
 assert.equal((await api('data','PUT',{baseRev:0,data:seed},admin)).status,200);rev=1;ok(I.inspect(seed).length===0,'clean seed integrity');
 for(const [u,grants] of [['drafter',{}],['poster',{accounting:{post:true},sales:{post:true}}],['approver',{sales:{approve:true}}],['controller',{accounting:{post:true,cancel:true},sales:{post:true,approve:true,cancel:true}}]]){
  assert.equal((await api('users','POST',{username:u,password:pw,role:'custom',permissions:{accounting:'write',sales:'write'},actionPermissions:grants},admin)).status,200);
 }
 const login=async u=>(await api('login','POST',{username:u,password:pw})).cookie;
 const draft=await login('drafter'),poster=await login('poster'),approver=await login('approver'),controller=await login('controller');
 await patch({invoiceDrafts:[{id:'D1',status:'draft'}]},draft);ok(true,'draft preparation accepted without sensitive rights');
 await patch({journal:[a]},draft,403);ok(true,'draft writer cannot post balanced entry');
 await patch({journal:[a]},approver,403);ok(true,'approver cannot post');
 await patch({quotations:[{id:'Q1',status:'draft'}]},draft);await patch({quotations:[{id:'Q1',status:'approved'}]},draft);ok(true,'sales staff confirm their own quotations; posting stays separate (owner, 29 Dec 2026)');
 await patch({journal:[a]},poster);ok(true,'authorized balanced manual journal accepted');
 const bad=[['unbalanced',{...entry('J2'),lines:[{account:'1000',debit:20,credit:0},{account:'4100',debit:0,credit:19}]}],['unknown account',{...entry('J2'),lines:[{account:'MISSING',debit:100,credit:0},a.lines[1]]}],['negative entry',{...entry('J2'),lines:[{account:'1000',debit:-1,credit:0},a.lines[1]]}],['fractional cent',{...entry('J2'),lines:[{account:'1000',debit:100.001,credit:0},a.lines[1]]}],['invalid day',{...entry('J2'),date:'2026-02-31'}],['locked date',{...entry('J2'),date:'2025-12-31'}],['two-sided line',{...entry('J2'),lines:[{account:'1000',debit:100,credit:1},a.lines[1]]}],['duplicate ID',clone(a)]];
 for(const [label,b] of bad){await patch({journal:[a,b]},admin,422);ok((await get()).rev===rev,label+' rejected without revision change');}
 await patch({journal:[]},poster,403);ok(true,'posting right does not grant cancellation');
 await patch({journal:[{...a,memo:'Edited'}]},poster,403);ok(true,'posted entry editing requires cancellation right');
 await patch({invoices:[{id:'I1',jeId:'missing',total:100}]},admin,422);ok(true,'missing document journal rejected');
 const inv=entry('INV1','INV');await patch({journal:[a,inv],invoices:[{id:'INV1',jeId:'INV1',customerId:'C1',total:101}]},poster,422);ok(true,'inconsistent document total rejected');
 await patch({journal:[a,inv],invoices:[{id:'INV1',jeId:'INV1',customerId:'C1',total:100}],invoiceDrafts:[]},poster);ok(true,'invoice and associated journal commit atomically');
 await patch({journal:[a]},controller,422);ok(true,'cannot delete journal linked to invoice');
 await patch({invoiceDrafts:[{id:'D2',status:'review'}]},draft);await patch({invoiceDrafts:[]},draft,403);ok(true,'reviewed draft cannot be silently removed');
 const inv2=entry('INV2','INV');await patch({journal:[a,inv,inv2],invoices:[{id:'INV1',jeId:'INV1',customerId:'C1',total:100},{id:'INV2',jeId:'INV2',customerId:'C1',total:100}],invoiceDrafts:[]},poster);ok(true,'a sales user with posting rights issues a reviewed draft (sales approval is part of sales edit access)');
 await patch({journal:[a,inv,inv2],invoices:[{id:'INV1',jeId:'INV1',customerId:'C1',total:100},{id:'INV2',jeId:'INV2',customerId:'C1',total:100}],invoiceDrafts:[]},controller);ok(true,'repeating the same issue changes nothing');
 await patch({settings:{...seed.settings,lockDate:'2026-01-01'}},admin);
 await patch({settings:{...seed.settings,lockDate:''},journal:[]},admin,422);ok(true,'cannot unlock and delete existing entries in the same patch');
 ok((await api('integrity','GET',undefined,draft)).status===403,'integrity report administrator only');
 ok((await api('integrity','GET',undefined,admin)).body.count===0,'administrator integrity report is clean');
 ok((await api('users/drafter','PATCH',{actionPermissions:{sales:{post:'yes'}}},admin)).status===400,'malformed grants rejected');
 ok((await api('users/drafter','PATCH',{actionPermissions:{sales:{approve:true}}},admin)).status===200&&(await api('me','GET',undefined,draft)).status===401,'sensitive permission change invalidates existing sessions');
 console.log('SUCCESS: '+n+' integrity/authorization checks');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{server.close();const safe=path.resolve(tmp);if(path.dirname(safe)===path.resolve(os.tmpdir())&&path.basename(safe).startsWith('sumou-integrity-'))fs.rmSync(safe,{recursive:true,force:true});});
