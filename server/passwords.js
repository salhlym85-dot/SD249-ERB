'use strict';
const crypto=require('node:crypto');
const {promisify}=require('node:util');
const scrypt=promisify(crypto.scrypt);
const modern={N:131072,r:8,p:1,maxmem:192*1024*1024},legacy={N:16384,r:8,p:1,maxmem:64*1024*1024};
const dummy='scrypt$v2$0123456789abcdef0123456789abcdef$'+'0'.repeat(128);
let running=0;
async function derive(pw,salt,opt){
 if(running>=2)throw Object.assign(Error('Authentication busy. Try again shortly.'),{code:503});
 running++;try{return await scrypt(String(pw),salt,64,opt)}finally{running--}
}
async function hashPassword(pw){const salt=crypto.randomBytes(16).toString('hex');return 'scrypt$v2$'+salt+'$'+(await derive(pw,salt,modern)).toString('hex')}
async function verifyPassword(pw,stored){
 const format=typeof stored==='string'&&(/^(scrypt\$v2\$[0-9a-f]{32}\$[0-9a-f]{128}|scrypt\$[0-9a-f]{32}\$[0-9a-f]{128})$/i.test(stored));
 const raw=format?stored:dummy,parts=raw.split('$'),v2=parts.length===4,salt=parts[v2?2:1],expected=Buffer.from(parts[v2?3:2],'hex');
 const valid=typeof pw==='string'&&pw.length<=200;const actual=await derive(valid?pw:'invalid-password',salt,v2?modern:legacy);
 return !!(format&&valid&&crypto.timingSafeEqual(actual,expected));
}
const shouldUpgrade=stored=>typeof stored==='string'&&stored.startsWith('scrypt$')&&!stored.startsWith('scrypt$v2$');
module.exports={hashPassword,verifyPassword,shouldUpgrade};

