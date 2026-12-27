/* Live delivery: tells signed-in browsers that something changed, so they do not have to keep asking.
   A signal carries no message text; the browser then reads the conversation through the normal, permission-checked
   routes. The transport (Cloudflare or Node) supplies the list of open connections. */
'use strict';
const key=u=>String(u||'').toLowerCase();
const LIMIT=Object.freeze({perUser:8,message:500,typingMs:1500});
class LiveHub{
 /* sockets(): open connections as {data:{username,session},send(text),close(code,reason)}
    verify(data): the signed-in, active user of a connection, or null once the session has ended */
 constructor(sockets,verify){this.sockets=sockets;this.verify=verify;this.service=null;this.typed=new Map();}
 open(){
  const good=[];
  for(const s of this.sockets()){
   if(s.data&&this.verify(s.data))good.push(s);
   else try{s.close(4401,'Session ended');}catch{}
  }
  return good;
 }
 sweep(){this.open();}
 online(){return new Set(this.open().map(s=>key(s.data.username)));}
 notify(usernames,event){
  const names=usernames&&new Set(usernames.map(key)),text=JSON.stringify(event);
  for(const s of this.open())if(!names||names.has(key(s.data.username)))try{s.send(text);}catch{}
 }
 opened(data){
  const mine=this.open().filter(s=>key(s.data.username)===key(data.username));
  for(const s of mine.slice(0,Math.max(0,mine.length-LIMIT.perUser)))try{s.close(4408,'Too many connections');}catch{}
  if(mine.length<=1)this.presence(data.username,true);
 }
 closed(data){
  if(!data)return;
  if(!this.online().has(key(data.username))){this.service?.lastSeen(data.username);this.presence(data.username,false);}
 }
 presence(username,online){
  if(this.service?.prefsOf(username).hideOnline)return;
  this.notify(null,{type:'presence',username:key(username),online});
 }
 message(socket,text){
  const u=socket.data&&this.verify(socket.data);
  if(!u){try{socket.close(4401,'Session ended');}catch{}return;}
  if(typeof text!=='string'||text.length>LIMIT.message)return;
  let b;try{b=JSON.parse(text);}catch{return;}
  if(b?.type!=='typing'||!this.service)return;
  const now=Date.now(),mark=key(u.username);
  if(now-(this.typed.get(mark)||0)<LIMIT.typingMs)return;
  this.typed.set(mark,now);
  let g;try{g=this.service.group(b.gid);this.service.check(g,u,'write');}catch{return;}
  if(g.archived)return;
  this.notify(this.service.memberNames(g.id).filter(n=>n!==mark),{type:'typing',gid:g.id,username:mark,name:String(u.name||u.username).slice(0,80)});
 }
}
module.exports={LiveHub,LIMIT};
