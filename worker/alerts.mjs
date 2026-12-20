import {Buffer} from 'node:buffer';


const encode=v=>Buffer.from(v).toString('base64url');
const json=v=>encode(JSON.stringify(v));
const supported=new Set(['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com','wns2-par02p.notify.windows.com']);
function endpoint(value){
 const url=new URL(value);
 if(url.protocol!=='https:'||url.port||url.username||url.password||url.hash||url.pathname==='/'||
   !(supported.has(url.hostname)||url.hostname.endsWith('.notify.windows.com')||url.hostname.endsWith('.push.apple.com')))throw Error('Unsupported push service');
 return url;
}
// A wake-up carries no ERP data. The service worker reads events using its own live session.
export class Alerts{
 constructor(db,origin){
  this.db=db;this.origin=origin;
  db.exec('CREATE TABLE IF NOT EXISTS alert_keys(id INTEGER PRIMARY KEY,secret TEXT)');
  db.exec('CREATE TABLE IF NOT EXISTS alert_device(endpoint TEXT PRIMARY KEY,session TEXT UNIQUE,topics TEXT)');
  db.exec('CREATE TABLE IF NOT EXISTS alert_event(id INTEGER PRIMARY KEY,session TEXT,topic TEXT,created INTEGER)');
 }
 async keys(){
  const row=this.db.one('SELECT secret FROM alert_keys WHERE id=1');
  const alg={name:'ECDSA',namedCurve:'P-256'};
  if(row){
   const {publicKey,jwk}=JSON.parse(row.secret);
   return {publicKey,key:await crypto.subtle.importKey('jwk',jwk,alg,false,['sign'])};
  }
  const pair=await crypto.subtle.generateKey(alg,true,['sign','verify']);
  const publicKey=encode(await crypto.subtle.exportKey('raw',pair.publicKey));
  const jwk=await crypto.subtle.exportKey('jwk',pair.privateKey);
  this.db.exec('INSERT OR IGNORE INTO alert_keys VALUES(1,?)',JSON.stringify({publicKey,jwk}));
  return this.keys();
 }
 configure(session,b){
  const db=this.db;
  if(b.disable){db.exec('DELETE FROM alert_device WHERE session=?',session);db.exec('DELETE FROM alert_event WHERE session=?',session);return {enabled:false}}
  if(typeof b.endpoint!=='string'||b.endpoint.length>3000)throw Error('Invalid endpoint');
  const url=endpoint(b.endpoint);
  const topics=['messages','calls','requests'].filter(k=>b[k]===true);
  db.exec('INSERT OR REPLACE INTO alert_device VALUES(?,?,?)',url.href,session,JSON.stringify(topics));
  return {enabled:true};
 }
 events(session){
  const now=Date.now();
  const rows=this.db.rows('SELECT topic,created FROM alert_event WHERE session=? ORDER BY id DESC',session);
  this.db.exec('DELETE FROM alert_event WHERE session=?',session);
  return [...new Set(rows.filter(e=>now-e.created<(e.topic==='calls'?65000:3600000)).map(e=>e.topic))];
 }
 async dispatch(names,topic,onlySession=null){
  const db=this.db,now=Date.now();
  db.exec('DELETE FROM alert_device WHERE session NOT IN (SELECT hash FROM sessions WHERE exp>?)',now);
  db.exec('DELETE FROM alert_event WHERE created<? OR session NOT IN (SELECT session FROM alert_device)',now-3600000);
  const targets=db.rows('SELECT d.*,s.username FROM alert_device d JOIN sessions s ON s.hash=d.session').filter(x=>names.has(x.username.toLowerCase())&&(onlySession?x.session===onlySession:JSON.parse(x.topics).includes(topic)));
  if(!targets.length)return false;
  let accepted=false;
  const {key,publicKey}=await this.keys();

  const headers=new Map();
  for(const item of targets){
   db.exec('DELETE FROM alert_event WHERE session=? AND topic=?',item.session,topic);
   db.exec('INSERT INTO alert_event(session,topic,created) VALUES(?,?,?)',item.session,topic,now);
  }
  const send=async item=>{
   const url=endpoint(item.endpoint);
   if(!headers.has(url.origin)){
    const jwt=json({typ:'JWT',alg:'ES256'})+'.'+json({aud:url.origin,exp:Math.floor(now/1000)+3600,sub:this.origin});
    const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,Buffer.from(jwt));
    headers.set(url.origin,'vapid t='+jwt+'.'+encode(sig)+', k='+publicKey);
   }
   const res=await fetch(url.href,{method:'POST',redirect:'error',headers:{Authorization:headers.get(url.origin),TTL:topic==='calls'?'60':'3600',Urgency:topic==='calls'?'high':'normal'},body:new Uint8Array(0),signal:AbortSignal.timeout(7000)});
   if([404,410].includes(res.status))db.exec('DELETE FROM alert_device WHERE endpoint=? AND session=?',item.endpoint,item.session);
   if(res.ok)accepted=true;
   if(!res.ok)console.warn('Push rejected',res.status);
   await res.body?.cancel();
  };
  for(let i=0;i<targets.length;i+=5)await Promise.all(targets.slice(i,i+5).map(x=>send(x).catch(()=>console.warn('Push unavailable'))));
  return accepted;
 }
}
