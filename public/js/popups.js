/* Floating message notifications on every ERP screen, with a reply box. One card per conversation. */
(()=>{
'use strict';
if(typeof window.addEventListener!=='function'||typeof document.addEventListener!=='function')return;
const t=(en,ar)=>document.documentElement?.lang==='ar'?ar:en;
const MAX=3,cards=new Map();let last=null,box=null;
const me=()=>String(window.ERPCloud?.state?.user?.username||'').toLowerCase();
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const time=iso=>{const d=new Date(iso);return Number.isNaN(d.getTime())?'':d.toLocaleTimeString(window.ERPText?.locale||undefined,{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Riyadh'});};
function host(){
 if(!box?.isConnected){box=el('section','erp-popups');box.id='erpPopups';box.setAttribute('role','region');box.setAttribute('aria-live','polite');document.body.append(box);}
 box.setAttribute('aria-label',t('New messages','رسائل جديدة'));box.dir=t('ltr','rtl');return box;
}
function layout(){
 const list=[...cards.values()],hidden=list.length-MAX;
 list.forEach((c,i)=>{c.node.hidden=i<hidden;});
 box?.querySelector('.erp-popup-more')?.remove();
 if(hidden>0){
  const more=el('button','erp-popup-more',t('+'+hidden+' more conversations','+'+hidden+' محادثات أخرى'));more.type='button';
  more.onclick=()=>{clear();if(typeof go==='function')go('discuss');};host().prepend(more);
 }
}
function close(gid){const c=cards.get(gid);if(!c)return;clearInterval(c.timer);c.node.remove();cards.delete(gid);if(!cards.size)box?.classList.remove('up');layout();}
function clear(){for(const gid of [...cards.keys()])close(gid);}
/* The card counts down only while the person can see it and is not using it. */
function countdown(c){
 clearInterval(c.timer);c.left=(window.ERPAlerts?.prefs?.popupSeconds||8)*1000;
 c.timer=setInterval(()=>{
  if(document.hidden||c.node.hidden||c.node.matches(':hover')||c.node.contains(document.activeElement)||c.reply.value.trim())return;
  c.left-=500;if(c.left<=0)close(c.gid);
 },500);
}
function open(gid){close(gid);window.ERPDiscuss?.open(gid);}
function card(gid){
 const node=el('article','erp-popup'),c={gid,node};
 const main=c.main=el('button','erp-popup-main');main.type='button';main.onclick=()=>open(gid);
 c.avatar=el('span','erp-popup-avatar');const text=el('span','erp-popup-text');
 c.name=el('strong');c.where=el('small');c.body=el('span','erp-popup-body');for(const n of [c.name,c.where,c.body])n.dir='auto';
 text.append(c.name,c.where,c.body);main.append(c.avatar,text);
 const side=el('span','erp-popup-side');c.time=el('time');c.count=el('b','erp-popup-count');
 const x=el('button','erp-popup-close','×');x.type='button';x.setAttribute('aria-label',t('Dismiss','إغلاق'));x.onclick=()=>close(gid);
 side.append(x,c.time,c.count);
 const form=c.form=el('form','erp-popup-reply');c.reply=el('input');c.reply.maxLength=4000;c.reply.dir='auto';c.reply.autocomplete='off';c.reply.placeholder=t('Reply…','رد…');c.reply.setAttribute('aria-label',t('Reply','رد'));
 const send=el('button','',t('Send','إرسال'));send.type='submit';
 const show=el('button','erp-popup-open',t('Open','فتح'));show.type='button';show.onclick=()=>open(gid);
 form.append(c.reply,send,show);
 form.onsubmit=e=>{
  e.preventDefault();const body=c.reply.value.trim();if(!body)return c.reply.focus();
  window.ERPLive.outbox.add(gid,body);
  // Answering a message means it was read.
  fetch('api/discuss/groups/'+encodeURIComponent(gid)+'/read',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-ERP':'1'},body:JSON.stringify({through:c.last})}).catch(()=>{});
  c.reply.value='';c.reply.blur();form.replaceChildren(el('span','erp-popup-sent',navigator.onLine===false?t('Will be sent when you are back online','سيُرسل عند عودة الاتصال'):t('Reply sent','تم إرسال الرد')));
  setTimeout(()=>{if(cards.get(gid)===c)close(gid);},1400);
 };
 // On a phone the card moves up once, above the keyboard, and stays there until it closes.
 c.reply.onfocus=()=>host().classList.add('up');
 c.reply.oninput=()=>window.ERPLive?.typing(gid);
 node.append(main,side,form);return c;
}
function show(g,mention){
 const m=g.lastMessage,p=window.ERPAlerts?.prefs||{};let c=cards.get(g.id);
 // A card in use keeps its place and its half-written reply; only its message changes.
 if(!c||!c.form.isConnected||!c.form.contains(c.reply)){if(c)close(g.id);c=card(g.id);cards.set(g.id,c);host().append(c.node);}
 c.last=g.last;c.node.classList.toggle('mention',mention);
 c.avatar.innerHTML=window.ERPProfiles?ERPProfiles.avatar({username:m.author,name:m.authorName,avatarVersion:m.avatarVersion}):'';window.ERPProfiles?.hydrate(c.avatar);
 c.name.textContent=m.authorName;
 c.where.textContent=[mention?t('Mentioned you','أشار إليك'):'',g.kind==='group'?g.title:''].filter(Boolean).join(' · ');c.where.hidden=!c.where.textContent;
 c.body.textContent=p.privacy?t('New message','رسالة جديدة'):m.body==='Attachment'?t('Attachment','مرفق'):m.body;
 c.time.textContent=time(m.createdAt);c.count.hidden=g.unread<2;c.count.textContent=g.unread>99?'99+':String(g.unread);
 c.form.hidden=!g.permissions.write||g.archived||!!g.peer?.unavailable;
 countdown(c);layout();
}
/* Compares the conversations with the previous reading; every message is announced once. */
function update(groups,now){
 // First reading after the page opened: only a message that came in since then is new (the server's clock decides).
 const age=g=>Date.parse(now)-Date.parse(g.lastMessage?.createdAt);
 const seen=last||new Map(groups.filter(g=>!(age(g)<performance.now())).map(g=>[g.id,g.last]));last=new Map(groups.map(g=>[g.id,g.last]));
 for(const gid of [...cards.keys()]){const g=groups.find(x=>x.id===gid);if(!g||!g.unread&&!cards.get(gid).form.querySelector('.erp-popup-sent'))close(gid);}
 const fresh=groups.filter(g=>g.unread&&g.last>(seen.get(g.id)||0)&&g.lastMessage&&!g.lastMessage.removed&&g.lastMessage.author!==me()&&!g.personalArchive&&!g.hidden);
 if(!fresh.length)return;
 const A=window.ERPAlerts,kinds=[];
 for(const g of fresh){
  const mention=g.mentioned>(seen.get(g.id)||0),kind=mention?'mention':g.kind==='direct'?'direct':'group';
  if(!A?.allows(kind))continue;
  kinds.push([kind,g]);
  if(A.prefs.popup&&!window.ERPDiscuss?.viewing(g.id))show(g,mention);
 }
 // Several messages arriving together make one sound: the most personal one.
 const top=['mention','direct','group'].map(k=>kinds.find(x=>x[0]===k)).find(Boolean);
 if(top)A.message(top[0],top[1].id+':'+top[1].last);
}
window.addEventListener('erp-session-end',()=>{clear();last=null;});
window.ERPPopups={update,clear,close};
})();
