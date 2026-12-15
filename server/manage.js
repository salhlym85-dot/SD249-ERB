#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),readline=require('node:readline'),{Writable}=require('node:stream');
const State=require('./state'),Passwords=require('./passwords');
const ROOT=path.resolve(__dirname,'..'),DATA=path.resolve(process.env.DATA_DIR||path.join(ROOT,'data'));
const USERS=path.join(DATA,'users.json'),LOG=path.join(DATA,'security-log.jsonl');
fs.mkdirSync(DATA,{recursive:true,mode:0o700});
function askPw(){if(process.env.ERP_PASSWORD)return Promise.resolve(process.env.ERP_PASSWORD);if(!process.stdin.isTTY)throw Error('Use a private interactive terminal, or supply ERP_PASSWORD only for controlled automation.');
 return new Promise((resolve,reject)=>{const muted=new Writable({write(c,e,cb){cb()}}),rl=readline.createInterface({input:process.stdin,output:muted,terminal:true});process.stdout.write('Password (10+ characters): ');rl.on('SIGINT',()=>{rl.close();process.stdout.write('\n');reject(Error('Cancelled'))});rl.question('',p=>{rl.close();process.stdout.write('\n');resolve(p)})})}
const security=(action,target)=>fs.appendFileSync(LOG,JSON.stringify({at:new Date().toISOString(),action,actor:'server-cli',target,detail:''})+'\n',{mode:0o600});
(async()=>{
 const [cmd,a,b]=process.argv.slice(2),users=State.readJSON(USERS,[]);
 if(cmd==='create-admin'||cmd==='reset-password'){
  if(!/^[A-Za-z0-9._-]{3,40}$/.test(a||''))throw Error('Give a user name (3-40 letters, numbers, dot, dash, underscore)');
  let u=users.find(x=>x.username.toLowerCase()===a.toLowerCase());
  if(cmd==='create-admin'&&u)throw Error('User already exists; use reset-password');
  if(cmd==='reset-password'&&!u)throw Error('No such user');
  const pw=await askPw();if(typeof pw!=='string'||pw.length<10||pw.length>200)throw Error('Password must contain 10 to 200 characters');
  if(!u){u={username:a,name:String(b||a).slice(0,80),role:'admin',createdAt:new Date().toISOString()};users.push(u)}
  u.pw=await Passwords.hashPassword(pw);u.disabled=false;State.atomicWrite(USERS,JSON.stringify(users,null,2));security(cmd,u.username);console.log(cmd==='create-admin'?'Administrator created':'Password changed');
 }else if(cmd==='import'){
  const data=JSON.parse(fs.readFileSync(a,'utf8'));if(!State.validData(data))throw Error('Not an ERP backup (chart of accounts or journal missing)');
  const before=State.loadState(DATA),result=State.commit(DATA,data,before.meta,{username:'import',name:'import'},'imported '+path.basename(a),{strict:true,locks:false});security('cli_import','revision '+result.state.meta.rev);console.log('Imported as revision '+result.state.meta.rev+'. Start/restart the server.');
 }else if(cmd==='export'){
  const state=State.loadState(DATA);if(!state.data)throw Error('No company data');fs.writeFileSync(a,JSON.stringify(state.data),{flag:'wx',mode:0o600});console.log('Export written '+a);
 }else if(cmd==='check'){
  const state=State.loadState(DATA),admins=users.filter(x=>x.role==='admin'&&!x.disabled).length;console.log(JSON.stringify({revision:state.meta.rev,hasData:!!state.data,users:users.length,activeAdmins:admins},null,2));
 }else console.log('Usage (server stopped): create-admin <username> "<full name>" | reset-password <username> | import <backup.json> | export <new-output.json> | check');
})().catch(e=>{console.error('Error: '+e.message);process.exit(1)});

