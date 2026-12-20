import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {harness} from './free-sqlite-adapter.mjs';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
const token=randomUUID(),password=randomUUID(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'alerts-'));
const h=harness(path.join(dir,'db.sqlite'),path.resolve(import.meta.dirname,'../public'),token);
const background=[],sent=[],saved=global.fetch;
h.engine.background=p=>background.push(p);
global.fetch=async (url,options)=>{sent.push([url,options]);return new Response(null,{status:201})};
async function api(route,data,cookie='',expected=200){
 const res=await h.fetch(new Request('https://erp.example.test/api/'+route,{method:data?'POST':'GET',headers:{Cookie:cookie,'X-ERP':'1','Content-Type':'application/json'},body:data?JSON.stringify(data):undefined}));
 assert.equal(res.status,expected,route);
 await Promise.all(background.splice(0));
 return {cookie:res.headers.get('set-cookie')?.split(';')[0],...await res.json()};
}
try{
 const admin=(await api('setup',{username:'admin',password,setupToken:token})).cookie;
 const sessions={};
 for(const username of ['reader','writer','other']){
  await api('users',{username,name:username,password,role:'viewer'},admin);
  sessions[username]=(await api('login',{username,password})).cookie;
 }
 const {reader,writer,other}=sessions;
 const pub=(await api('alerts',null,reader)).publicKey;
 assert.equal(Buffer.from(pub,'base64url').length,65);
 assert.equal((await api('alerts',null,admin)).publicKey,pub);
 const prefs={endpoint:'https://fcm.googleapis.com/fcm/send/demo',messages:true,calls:true,requests:true};
 await api('alerts',{endpoint:'https://example.test/private'},reader,400);
 await api('alerts',prefs,reader);
 await api('alerts',{...prefs,endpoint:prefs.endpoint+'2'},other);
 const {group}=await api('discuss/direct',{username:'reader'},writer);
 await api('discuss/groups/'+group.id+'/messages',{body:'Private',nonce:randomUUID()},writer);
 assert.equal(sent.length,1);assert.equal(sent[0][0],prefs.endpoint);
 assert.equal(sent[0][1].body.length,0);
 assert.ok(sent[0][1].headers.Authorization.endsWith('k='+pub));
 await api('discuss/call',{action:'offer',gid:group.id,sdp:'v=0'},writer);
 assert.equal(sent.length,2);
 const topics=async cookie=>(await api('alerts',{events:true},cookie)).topics;
 assert.deepEqual(await topics(reader),['calls','messages']);
 assert.deepEqual(await topics(other),[]);
 const {id}=await api('requests',{action:'create',officer:'reader',kind:'General',detail:'Private'},writer);
 assert.equal(sent.length,2);
 const c=fs.readFileSync(path.resolve(import.meta.dirname,'../public/login-assets/sumou-logo.png'));
 await api('requests',{action:'signature',image:'data:image/png;base64,'+c.toString('base64')},admin);
 await api('requests',{action:'approve',id},admin);
 assert.deepEqual(await topics(reader),['requests']);
 await api('alerts',{...prefs,requests:false},reader);
 await api('requests',{action:'remind',id},writer);
 assert.deepEqual(await topics(reader),[]);
 assert.equal((await api('alerts',{test:true},reader)).accepted,true);
 assert.deepEqual(await topics(reader),['test']);
 await api('logout',{},reader);
 await api('discuss/groups/'+group.id+'/messages',{body:'Private',nonce:randomUUID()},writer);
 assert.equal(sent.length,4);
 console.log('PASS push routing, VAPID keys, privacy, pending request isolation, topic mute and logout');
}finally{global.fetch=saved;h.close()}
