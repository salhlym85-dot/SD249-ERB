// Server side of live chat: signals, presence, receipts, settings, reactions, saved, forward and search.
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {harness} from './free-sqlite-adapter.mjs';
import N from '../public/js/notify-policy.js';
const setupToken='test-only-discussion-bootstrap-secret-000000000000',password='Test-only-Discuss-Password-2026';
const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'sumou-live-')),'t.sqlite'),pub=path.resolve(import.meta.dirname,'../public');
let h=harness(file,pub,setupToken),n=0;const pass=s=>console.log('PASS '+(++n)+' '+s);
async function api(route,method='GET',body,cookie,expected=200){
 const r=await h.fetch(new Request('https://erp.example.test/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}));
 const b=await r.json();assert.equal(r.status,expected,route+': '+JSON.stringify(b));return Object.assign(b,{cookie:r.headers.get('set-cookie')?.split(';')[0]});
}
/* ---- rules ---- */
const at=(hh,mm=0)=>Date.UTC(2026,11,27,hh-3,mm),p=x=>N.normalize(x);
assert.deepEqual(N.normalize({volume:900,sound:'yes',toneCall:'pop',extra:1}),{...N.defaults});
const night=p({quiet:true,quietFrom:'22:00',quietTo:'07:00'});
assert.deepEqual([21,22,23,24,30,31].map(x=>N.allows(night,'direct',at(x))),[true,false,false,false,false,true]);
const noon=p({quiet:true,quietFrom:'12:00',quietTo:'13:30'});assert.ok(!N.allows(noon,'calls',at(13,29)));assert.ok(N.allows(noon,'calls',at(13,30)));
assert.ok(N.allows(p({quiet:true,quietFrom:'09:00',quietTo:'09:00'}),'direct',at(9)));
const muted=p({muteUntil:at(10)});assert.ok(!N.allows(muted,'mention',at(9)));assert.ok(N.allows(muted,'calls',at(9)));assert.ok(N.allows(muted,'direct',at(10)));
for(const k of ['direct','group','mention','calls','requests'])assert.ok(!N.allows(p({dnd:true}),k));
assert.ok(!N.allows(p({group:false}),'group'));assert.ok(N.allows(p({group:false}),'mention'));
pass('quiet hours across midnight in Riyadh time, temporary mute for messages only, Do Not Disturb for all');
try{
 const C={admin:(await api('setup','POST',{username:'admin',name:'Admin',password,setupToken})).cookie};
 await api('data','PUT',{baseRev:0,data:JSON.parse(fs.readFileSync(path.resolve(pub,'../seed/empty-company.json')))},C.admin);
 for(const u of ['sara','omar','ali','ali.b']){await api('users','POST',{username:u,name:u.toUpperCase(),password,role:'viewer'},C.admin);C[u]=(await api('login','POST',{username:u,password})).cookie;}
 /* ---- connections ---- */
 const list=[];h.engine.sockets=()=>list.filter(s=>!s.closed);
 const connect=async(u,origin='https://erp.example.test')=>h.engine.openLive(new Request('https://erp.example.test/api/discuss/live',{headers:{Upgrade:'websocket',Origin:origin,...(C[u]?{Cookie:C[u]}:{})}}),data=>{
  const s={data,got:[],send(t){this.got.push(JSON.parse(t));},close(c){this.closed=c;}};list.push(s);h.engine.live.opened(data);return s;});
 assert.equal((await connect('nobody')).status,401);assert.equal((await connect('sara','https://evil.example')).status,403);
 const S={};for(const u of ['admin','sara','omar','ali'])S[u]=await connect(u);
 const take=u=>S[u].got.splice(0),types=u=>take(u).map(e=>e.type);
 assert.ok(S.admin.got.some(e=>e.type==='presence'&&e.username==='sara'&&e.online));for(const u in S)take(u);
 const member=(username,x={})=>({username,write:true,upload:false,moderate:false,manage:false,...x});
 const g=(await api('discuss/groups','POST',{title:'Site team',members:[member('sara'),member('ali',{write:false}),member('ali.b')]},C.admin)).group.id,G='discuss/groups/'+g;
 const text=(body,x={})=>({body,nonce:randomUUID(),...x});
 for(const u in S)take(u);
 const m1=(await api(G+'/messages','POST',text('Call @ALI. and @sara please'),C.admin)).id;
 assert.deepEqual(take('sara'),[{type:'changed',gid:g}]);assert.deepEqual(types('ali'),['changed']);assert.deepEqual(types('omar'),[]);
 pass('only members are told about a message, and the signal carries no text; sign-in and own address required');
 const row=async u=>(await api('discuss/groups','GET',undefined,C[u])).groups.find(x=>x.id===g);
 take('admin');assert.equal((await row('sara')).mentioned,m1);assert.equal((await row('ali')).mentioned,m1);assert.equal((await row('ali.b')).mentioned,0);
 assert.ok(types('admin').includes('receipt'));
 const msg=async(u,id=m1)=>(await api(G+'/messages','GET',undefined,C[u])).messages.find(m=>m.id===id);
 assert.equal((await msg('admin')).deliveredCount,3);assert.equal((await msg('admin')).readCount,0);
 await api(G+'/read','POST',{through:m1},C.sara);assert.deepEqual(types('admin'),['receipt']);assert.equal((await msg('admin')).readCount,1);assert.equal((await row('sara')).mentioned,0);
 await api(G+'/read','POST',{through:m1},C.sara);assert.deepEqual(types('admin'),[]);
 pass('mentions match the whole user name, delivered and read receipts reach the sender');
 S.sara.data&&h.engine.live.message(S.sara,JSON.stringify({type:'typing',gid:g}));
 assert.deepEqual(take('ali').find(e=>e.type==='typing'),{type:'typing',gid:g,username:'sara',name:'SARA'});assert.deepEqual(types('omar'),[]);
 h.engine.live.message(S.ali,JSON.stringify({type:'typing',gid:g}));h.engine.live.message(S.omar,JSON.stringify({type:'typing',gid:g}));for(const bad of ['{','x'.repeat(900),'[]','null'])h.engine.live.message(S.sara,bad);
 assert.deepEqual(types('sara').filter(x=>x==='typing'),[]);
 pass('typing is shown to members only, and only for people who may write');
 /* ---- reactions, saved ---- */
 await api(G+'/messages/'+m1+'/react','POST',{emoji:'👍',on:true},C.ali);await api(G+'/messages/'+m1+'/react','POST',{emoji:'👍',on:true},C.ali);await api(G+'/messages/'+m1+'/react','POST',{emoji:'👍',on:true},C.sara);
 await api(G+'/messages/'+m1+'/react','POST',{emoji:'<b>',on:true},C.sara,400);await api(G+'/messages/'+m1+'/react','POST',{emoji:'👍',on:true},C.omar,404);
 assert.deepEqual((await msg('sara')).reactions,[{emoji:'👍',count:2,mine:true,names:['ALI','SARA']}]);
 await api(G+'/messages/'+m1+'/react','POST',{emoji:'👍',on:false},C.sara);assert.equal((await msg('sara')).reactions[0].count,1);
 for(const u in S)take(u);await api(G+'/messages/'+m1+'/save','POST',{saved:true},C.sara);await api(G+'/messages/'+m1+'/save','POST',{saved:true},C.omar,404);
 assert.deepEqual(types('admin'),[],'saving a message is private');assert.ok((await msg('sara')).saved);assert.ok(!(await msg('admin')).saved);
 assert.deepEqual((await api('discuss/saved','GET',undefined,C.sara)).messages.map(m=>[m.id,m.title]),[[m1,'Site team']]);
 pass('reactions from a fixed list, once per person; saved messages are private');
 /* ---- forward and search ---- */
 const dm=(await api('discuss/direct','POST',{username:'omar'},C.sara)).group.id,adminDm=(await api('discuss/direct','POST',{username:'omar'},C.admin)).group.id,nonce=randomUUID();
 const sent=(await api(G+'/messages/'+m1+'/forward','POST',{to:[dm,g],nonce},C.sara)).sent;assert.equal(sent.length,2);
 assert.deepEqual((await api(G+'/messages/'+m1+'/forward','POST',{to:[dm,g],nonce},C.sara)).sent.map(s=>[s.id,s.duplicate]),sent.map(s=>[s.id,true]));
 await api(G+'/messages/'+m1+'/forward','POST',{to:[dm,adminDm],nonce:randomUUID()},C.sara,404);await api(G+'/messages/'+m1+'/forward','POST',{to:[adminDm],nonce:randomUUID()},C.omar,404);
 const got=(await api('discuss/groups/'+dm+'/messages','GET',undefined,C.omar)).messages;assert.equal(got.length,1);assert.equal(got[0].forwarded,'Admin');assert.equal(got[0].authorName,'SARA');
 const search=async(u,q,code=200)=>(await api('discuss/search?q='+encodeURIComponent(q),'GET',undefined,C[u],code)).messages?.map(m=>m.id);
 assert.deepEqual(await search('omar','call'),[sent[0].id]);assert.deepEqual(await search('sara','CALL'),[sent[1].id,sent[0].id,m1]);await search('sara','c',400);
 await api('discuss/groups/'+dm+'/personal','POST',{action:'clear',through:sent[0].id},C.omar);assert.deepEqual(await search('omar','call'),[]);
 pass('forwarding checks every destination first and never sends twice; search covers only the person\'s own conversations');
 await api(G+'/messages/'+m1,'DELETE',{},C.admin);assert.deepEqual((await api('discuss/saved','GET',undefined,C.sara)).messages,[]);assert.ok(!(await search('sara','call')).includes(m1));
 for(const t of ['disc_reactions','disc_saved','disc_mentions'])assert.equal(h.storage.db.prepare('SELECT COUNT(*) AS n FROM '+t+' WHERE messageId=?').get(m1).n,0);
 pass('a removed message leaves nothing behind in saved, reactions or search');
 /* ---- settings and presence ---- */
 assert.equal((await api('discuss/prefs','GET',undefined,C.sara)).stored,false);
 await api('discuss/prefs','PATCH',{prefs:{volume:101}},C.sara,400);await api('discuss/prefs','PATCH',{prefs:{admin:true}},C.sara,400);
 assert.equal((await api('discuss/prefs','PATCH',{prefs:{volume:40}},C.sara)).prefs.volume,40);assert.equal((await api('discuss/prefs','GET',undefined,C.omar)).prefs.volume,70);
 const peer=async()=>(await api('discuss/groups','GET',undefined,C.omar)).groups.find(x=>x.id===dm).peer;
 assert.equal((await peer()).online,true);
 for(const u in S)take(u);await api('discuss/prefs','PATCH',{prefs:{hideOnline:true}},C.sara);assert.deepEqual(take('omar'),[{type:'presence',username:'sara',online:false}]);
 assert.deepEqual([(await peer()).online,(await peer()).seen],[false,'']);await api('discuss/prefs','PATCH',{prefs:{hideOnline:false}},C.sara);
 await api('logout','POST',{},C.sara);assert.equal(S.sara.closed,4401);h.engine.live.closed(S.sara.data);
 assert.equal((await peer()).online,false);assert.ok((await peer()).seen);
 pass('settings are per person and checked; online status can be hidden; signing out closes the live connection');
 await api('users/ali','PATCH',{disabled:true},C.admin);assert.equal(S.ali.closed,4401);
 h.close();h=harness(file,pub,setupToken);assert.equal((await api('discuss/groups/'+dm+'/messages','GET',undefined,C.omar)).messages.length,0);
 assert.equal((await api('login','POST',{username:'sara',password})).user.username,'sara');
 pass('a disabled account loses its live connection; everything is kept after a restart');
}finally{h.close();}
