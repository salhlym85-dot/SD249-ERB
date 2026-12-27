/* Live connection to the ERP server, and the queue of messages waiting to be sent.
   Without a live connection everything still works: the screens go back to asking the server regularly. */
(()=>{
'use strict';
if(typeof window.addEventListener!=='function')return;
const user=()=>window.ERPCloud?.active?ERPCloud.state.user:null;
const name=()=>String(user()?.username||'').toLowerCase();

/* ---------- connection ---------- */
let socket=null,timer=null,ping=null,wait=0,failures=0,everOpen=false,pong=0,refreshTimer=null;
const listeners=new Set();
const tell=event=>{for(const fn of listeners)try{fn(event);}catch(e){console.error(e);}};
const connected=()=>socket?.readyState===1;
function start(){
 if(socket||timer||!user()||typeof WebSocket!=='function'||!/^https?:$/.test(location.protocol))return;
 if(window.ERPAccess&&!ERPAccess.workspaceEnabled(user(),'discuss'))return;
 const ws=new WebSocket(location.origin.replace(/^http/,'ws')+'/api/discuss/live');socket=ws;
 ws.onopen=()=>{
  failures=0;everOpen=true;pong=Date.now();tell({type:'open'});refresh();outbox.flush();
  // The server answers without waking the company data; no answer means the line is dead.
  ping=setInterval(()=>{if(Date.now()-pong>75000)return ws.close();try{ws.send('ping');}catch{}},30000);
 };
 ws.onmessage=e=>{
  pong=Date.now();if(e.data==='pong')return;
  let event;try{event=JSON.parse(e.data);}catch{return;}
  if(event.type==='changed'||event.type==='call')refresh();
  tell(event);
 };
 ws.onclose=e=>{
  clearInterval(ping);if(socket!==ws)return;socket=null;tell({type:'closed'});
  // After the session has ended the next normal request asks the person to sign in again.
  if(e.code===4401||e.code===4408)return;
  failures++;
  wait=!everOpen&&failures>4?300000:Math.min(60000,1000*2**Math.min(failures,6))*(.7+Math.random()*.6);
  timer=setTimeout(()=>{timer=null;start();},wait);
 };
}
function stop(){clearTimeout(timer);timer=null;clearInterval(ping);const ws=socket;socket=null;failures=0;try{ws?.close();}catch{}}
/* Several signals close together lead to one refresh. */
function refresh(){if(refreshTimer)return;refreshTimer=setTimeout(()=>{refreshTimer=null;window.ERPDiscuss?.refresh();},120);}
let typed=0;
function typing(gid){if(!connected()||Date.now()-typed<2500)return;typed=Date.now();try{socket.send(JSON.stringify({type:'typing',gid}));}catch{}}

/* ---------- messages waiting to be sent ---------- */
const sent=[];let sending=false,retry=null,delay=5000,memory=[];
const box=()=>'sumou:outbox:'+name();
function read(){if(!name())return [];try{const v=JSON.parse(localStorage.getItem(box())||'[]');return Array.isArray(v)?v:[];}catch{return memory;}}
function write(list){memory=list;try{list.length?localStorage.setItem(box(),JSON.stringify(list)):localStorage.removeItem(box());}catch{}window.dispatchEvent(new CustomEvent('erp-outbox'));}
const change=(nonce,patch)=>write(patch?read().map(m=>m.nonce===nonce?{...m,...patch}:m):read().filter(m=>m.nonce!==nonce));
const outbox={
 list:gid=>[...sent.filter(m=>m.by===name()),...read()].filter(m=>!gid||m.gid===gid),
 waiting:()=>read().length,
 add(gid,body,reply=null){
  const m={gid,body,replyTo:reply?.id||null,reply:reply?{authorName:reply.authorName,body:String(reply.body||'').slice(0,160)}:null,nonce:crypto.randomUUID(),at:new Date().toISOString(),state:'waiting'};
  write([...read(),m]);outbox.flush();return m;
 },
 /* Once the conversation shows the stored message, the local copy is dropped. */
 shown(gid,last){for(let i=sent.length-1;i>=0;i--)if(sent[i].gid===gid&&sent[i].id<=last)sent.splice(i,1);},
 again(nonce){change(nonce,{state:'waiting',error:''});outbox.flush();},
 remove(nonce){change(nonce,null);},
 clear(){sent.length=0;if(name())write([]);},
 async flush(){
  if(sending||!user())return;
  clearTimeout(retry);sending=true;const owner=name();let again=false;
  try{
   for(;;){
    const m=read().find(x=>x.state==='waiting');if(!m||name()!==owner)break;
    let r,b={};
    try{
     r=await fetch('api/discuss/groups/'+encodeURIComponent(m.gid)+'/messages',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-ERP':'1'},body:JSON.stringify({body:m.body,replyTo:m.replyTo,nonce:m.nonce})});
     b=await r.json().catch(()=>({}));
    }catch{again=true;break;}
    if(name()!==owner)break;
    if(r.ok){sent.push({...m,id:b.id,by:owner,state:'sent'});change(m.nonce,null);delay=5000;refresh();}
    else if(r.status===401)break;
    // Busy or temporarily unavailable: the same message is sent again later and is never stored twice.
    else if(r.status===429||r.status>=500){again=true;break;}
    else change(m.nonce,{state:'failed',error:b.error||'HTTP '+r.status});
   }
  }finally{sending=false;}
  if(again){retry=setTimeout(outbox.flush,delay);delay=Math.min(60000,delay*2);}
 }
};
window.addEventListener('online',()=>{delay=5000;outbox.flush();if(!connected()){clearTimeout(timer);timer=null;start();}});
window.addEventListener('storage',e=>{if(e.key===box())window.dispatchEvent(new CustomEvent('erp-outbox'));});
window.ERPLive={start,stop,typing,outbox,on(fn){listeners.add(fn);},get connected(){return connected();}};
})();
