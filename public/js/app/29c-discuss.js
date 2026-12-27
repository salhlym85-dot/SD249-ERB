/* Internal discussions: deliberately uses its own authenticated API, never S/save(). */
(function(){
'use strict';
const $d=(s,root=document)=>root.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const capNames=['view','write','upload','moderate','manage'];
const P=window.ERPProfiles;const icon=(n,c='')=>P.icon(n,c);
const state={root:null,filter:'all',groups:[],selected:'',data:null,drafts:new Map(),before:0,query:'',busy:false,pulling:false,epoch:0,seq:0,timelineSig:'',lastRead:'',limit:{fileBytes:1048576,filesPerMessage:3},canCreate:false,interval:null,lastPoll:0,dialog:null,typing:new Map(),results:null,searched:'',saved:null,focus:0,arrive:false,reactions:['👍','❤️','😂','😮','🙏','✅']};
const user=()=>window.ERPCloud?.active?ERPCloud.state.user:null;
const me=()=>String(user()?.username||'').toLowerCase();
const current=()=>state.groups.find(g=>g.id===state.selected);
const active=()=>!!state.root?.isConnected&&view==='discuss';
const draft=()=>{if(!state.drafts.has(state.selected))state.drafts.set(state.selected,{text:'',files:[],reply:null,edit:null,nonce:null});return state.drafts.get(state.selected);};
const groupPath=(id=state.selected)=>'groups/'+encodeURIComponent(id);
const initials=name=>String(name||'?').trim().split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]||'').join('').toUpperCase();
const outbox=()=>window.ERPLive?.outbox;
/* 'Online', 'Last seen today 14:05', or nothing when the person hides it. */
function seenText(p){
 if(!p||p.unavailable)return '';if(p.online)return tr('Online','متصل الآن');if(!p.seen)return '';
 return (day(p.seen)===day(new Date().toISOString())?tr('Last seen today ','آخر ظهور اليوم '):tr('Last seen ','آخر ظهور ')+day(p.seen)+' ')+time(p.seen);
}
const typingText=gid=>{const x=state.typing.get(gid);return x&&x.until>Date.now()?tr(x.name+' is typing…',x.name+' يكتب…'):'';};
const time=iso=>{const d=new Date(iso);return Number.isNaN(d.getTime())?'':d.toLocaleTimeString(ERPText.locale,{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Riyadh'});};
const day=iso=>{const d=new Date(iso);return Number.isNaN(d.getTime())?'':d.toLocaleDateString(ERPText.locale,{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Riyadh'});};
const size=n=>n<1024?n+' B':(n/1024).toFixed(1)+' KB';
async function api(path,method='GET',body){
 const r=await fetch('api/discuss/'+path,{method,credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-ERP':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let data;try{data=await r.json()}catch{data={};}
 if(!r.ok){const e=Error(data.error||'Discussion service unavailable');e.status=r.status;throw e;}return data;
}
function notice(message='',bad=false){
 if(!active())return;
 const el=$d('#discNotice',state.root);if(!el)return;el.textContent=ERPText.text(message);el.classList.toggle('error',bad);el.hidden=!message;
}
function badge(){
 const node=$d("#rail button[onclick=\"openApp('discuss')\"]");
 if(!node||typeof node.setAttribute!=='function')return;
 const n=state.groups.reduce((v,g)=>v+(g.unread||0),0);
 let b=$d('.disc-rail-badge',node);if(!b){b=document.createElement('i');b.className='disc-rail-badge';node.appendChild(b);}
 b.hidden=!n;b.textContent=n>99?'99+':String(n);node.setAttribute('aria-label',n?'Discuss, '+n+' unread messages':'Discuss');
}
function stopSession(){
 window.TeamCalls?.stop();window.ERPLive?.stop();window.ERPPopups?.clear();state.results=state.saved=null;state.searched='';state.typing.clear();
 closeDialog();state.sessionExpired=true;state.groups=[];state.selected='';state.data=null;state.drafts.clear();state.epoch++;badge();
 if(active()){renderList();renderEmpty('Your session has expired. Sign in again to access discussions.');}
}
function fitWorkspace(){if(!active())return;state.root.style.setProperty('--chat-screen',(window.visualViewport?.height||window.innerHeight)+'px');const root=state.root;const top=root.getBoundingClientRect().top;root.style.setProperty('--disc-height',Math.max(360,Math.floor(window.innerHeight-top-14))+'px');}
function groupAvatar(g,extra=''){
 return g.kind==='direct'?`<span class="disc-presence ${g.peer?.online?'online':''}">${P.avatar(g.peer,'disc-conversation-avatar '+extra)}</span>`:`<span class="disc-group-icon ${extra}">${icon('users')}</span>`;
}
function renderList(){
 window.TeamCalls?.soundButton();
 if(!active())return;
 const q=($d('#discGroupSearch',state.root)?.value||'').trim().toLowerCase();
 const list=state.groups.filter(g=>(state.filter==='archive'?g.personalArchive||g.hidden:!g.personalArchive&&!g.hidden&&(state.filter==='all'||g.kind===state.filter))&&(g.title+' '+(g.peer?.username||'')+' '+(g.description||'')).toLowerCase().includes(q))
 .sort((a,b)=>Number(a.archived)-Number(b.archived)||String(b.lastMessage?.createdAt||b.createdAt).localeCompare(String(a.lastMessage?.createdAt||a.createdAt)));
 $d('#discNew',state.root).hidden=!state.canCreate;
 state.root.querySelectorAll('[data-filter]').forEach(b=>b.classList.toggle('selected',b.dataset.filter===state.filter));
 if(state.filter==='saved'){renderSaved(q);badge();return;}
 $d('#discGroups',state.root).innerHTML=(list.length?list.map(g=>{
 const status=typingText(g.id)?typingText(g.id):g.archived?'Archived':!g.permissions.view?'Manage only':g.lastMessage?(g.lastMessage.author===me()?'You: ':g.kind==='group'?g.lastMessage.authorName+': ':'')+g.lastMessage.body:g.kind==='direct'?'Private conversation':g.permissions.write?'Group conversation':'Read only';
 return `<button type="button" class="disc-group ${g.id===state.selected?'selected':''}" data-action="select" data-id="${esc(g.id)}" aria-current="${g.id===state.selected?'true':'false'}">${groupAvatar(g)}<span class="disc-group-text"><strong dir="auto">${esc(g.title)}</strong><small dir="auto">${esc(status)}</small></span><span class="disc-list-side">${g.lastMessage?`<time>${esc(time(g.lastMessage.createdAt))}</time>`:''}${g.unread?`<span class="disc-unread">${g.mentioned?'@ ':''}${g.unread>99?'99+':g.unread}</span>`:''}</span></button>`;}).join(''):("<div class=\"disc-list-empty\">No conversations in this view. <button type=\"button\" class=\"ghost\" data-action=\"new-direct\">"+ERPText.markupLabel("New message")+"</button></div>"))+resultsHtml(q);
 P.hydrate(state.root);badge();
}
/* Messages found in all conversations, and the person's saved messages, use the same rows. */
const foundRow=m=>`<button type="button" class="disc-group disc-found" data-action="found" data-id="${m.id}" data-gid="${esc(m.gid)}"><span class="disc-group-text"><strong dir="auto">${esc(m.authorName)}</strong><small dir="auto">${esc(m.title)}</small><span class="disc-found-body" dir="auto">${esc(m.body)}</span></span><span class="disc-list-side"><time>${esc(day(m.createdAt))}</time></span></button>`;
function resultsHtml(q){
 if(q.length<2)return '';
 const r=state.searched===q?state.results:null;
 return `<div class="disc-section-label disc-found-title">${tr('MESSAGES','الرسائل')}</div>`+(r?r.messages.map(foundRow).join('')+(r.messages.length?'':`<p class="disc-list-empty">${esc(r.error||tr('No messages found','لا توجد رسائل'))}</p>`)+(r.more?`<p class="disc-list-empty">${tr('Showing the newest 40. Type more to narrow the search.','تظهر أحدث 40 نتيجة. اكتب المزيد لتضييق البحث.')}</p>`:''):`<p class="disc-list-empty">${tr('Searching…','جارٍ البحث…')}</p>`);
}
function renderSaved(q){
 const list=(state.saved||[]).filter(m=>(m.body+' '+m.authorName+' '+m.title).toLowerCase().includes(q));
 $d('#discGroups',state.root).innerHTML=list.map(foundRow).join('')||`<p class="disc-list-empty">${state.saved?tr('No saved messages. Use the bookmark on a message to keep it here.','لا توجد رسائل محفوظة. استخدم علامة الحفظ على الرسالة.'):tr('Loading…','جارٍ التحميل…')}</p>`;
}
async function loadSaved(){try{state.saved=(await api('saved')).messages;}catch(e){notice(e.message,true);}if(state.filter==='saved')renderList();}
let searchTimer;
function searchAll(){
 clearTimeout(searchTimer);const q=($d('#discGroupSearch',state.root)?.value||'').trim().toLowerCase();if(q.length<2||state.filter==='saved')return;
 searchTimer=setTimeout(async()=>{
  let r;try{r=await api('search?q='+encodeURIComponent(q));}catch(e){r={messages:[],error:e.message};}
  if(!active()||($d('#discGroupSearch',state.root).value||'').trim().toLowerCase()!==q)return;state.results=r;state.searched=q;renderList();
 },350);
}
function renderEmpty(message){
 if(!active())return;
 $d('#discHeader',state.root).innerHTML='';

 $d('#discSearchBar',state.root).hidden=true;
 $d('#discPinned',state.root).innerHTML='';
 $d('#discPaging',state.root).innerHTML='';
 $d('#discTimeline',state.root).innerHTML=`<div class="disc-empty"><div class="disc-empty-symbol">${icon('message')}</div><h3>${ERPText.markupLabel("Team conversations")}</h3><p>${esc(ERPText.text(message))}</p><div class="disc-empty-actions"><button type="button" data-action="new-direct">${icon('message')} ${ERPText.markupLabel("New message")}</button>${state.canCreate&&!state.groups.length?`<button type="button" class="ghost" data-action="new">${icon('users')} ${ERPText.markupLabel("Create group")}</button>`:''}</div></div>`;
 $d('#discComposer',state.root).hidden=true;
}
function renderHeader(g,data){
 const perms=g.permissions,members=data?.members||[],direct=g.kind==='direct';
 const sub=typingText(g.id)||(direct?(g.peer?.unavailable?'User unavailable':[seenText(g.peer)||'Private conversation','@'+(g.peer?.username||'')].join(' · ')):perms.view?members.length+' members'+(g.archived?' · Archived':perms.write?'':' · Read only')+(g.description?' · '+g.description:''):'Group administration only');
 $d('#discHeader',state.root).innerHTML=`<button type="button" class="ghost disc-mobile-back" data-action="back" aria-label="${ERPText.markupLabel("Back to conversations")}">${icon('arrow')}</button>${direct?`<button type="button" class="disc-header-avatar-btn" data-action="profile" data-id="${esc(g.peer.username)}" title="View profile">${groupAvatar(g,'disc-header-icon')}</button>`:groupAvatar(g,'disc-header-icon')}<div class="disc-header-title"><h3 dir="auto">${esc(g.title)}</h3><p>${direct?icon('lock','disc-lock-icon'):''}${esc(sub)}</p></div><div class="disc-header-actions">${perms.view?`<button type="button" class="ghost" data-action="options" aria-label="${tr('Conversation options','خيارات المحادثة')}">•••</button><button type="button" class="ghost disc-mobile-search" data-action="toggle-search" aria-label="Search conversation">${icon('search')}</button>${direct?`<button type="button" class="ghost" data-action="profile" data-id="${esc(g.peer.username)}">${icon('user')} <span>Profile</span></button>`:`<button type="button" class="ghost" data-action="members">${icon('users')} <span>${ERPText.markupLabel("Members")}</span></button>`}`:''}${perms.manage?`<button type="button" class="ghost" data-action="settings">${icon('settings')} <span>${ERPText.markupLabel("Group settings")}</span></button>`:''}<button type="button" class="ghost disc-icon-btn" data-action="refresh" aria-label="${ERPText.markupLabel("Refresh conversation")}" title="${ERPText.markupLabel("Refresh conversation")}">${icon('refresh')}</button></div>`;
 window.TeamCalls?.header(g);
 $d('#discSearchBar',state.root).hidden=!perms.view;
 P.hydrate(state.root);
}
function messageText(text,members){
 const names=new Set(members.map(m=>m.username));
 return String(text).split(/(@[A-Za-z0-9._-]{3,40})/g).map(part=>{
  if(!part.startsWith('@'))return esc(part);
  const full=part.slice(1).toLowerCase(),name=names.has(full)?full:full.replace(/[._-]+$/,'');
  return names.has(name)?`<span class="disc-mention">${esc(part.slice(0,name.length+1))}</span>${esc(part.slice(name.length+1))}`:esc(part);
 }).join('');
}
const actionButton=(a,id,ic,label,on='')=>`<button type="button" data-action="${a}" data-id="${id}" title="${esc(label)}" aria-label="${esc(label)}" class="${on}">${icon(ic)}</button>`;
/* A message that has not reached the server yet: waiting (sent again by itself) or refused. */
const pendingHtml=m=>`<article class="disc-message own disc-pending" data-nonce="${esc(m.nonce)}"><div class="disc-bubble">${m.reply?`<div class="disc-quote"><b>${esc(m.reply.authorName)}</b><span dir="auto">${esc(m.reply.body)}</span></div>`:''}<div class="disc-body" dir="auto">${esc(m.body)}</div><div class="disc-msg-meta"><span>${esc(time(m.at))}</span><span class="disc-receipt ${m.state==='failed'?'failed':''}">${m.state==='failed'?esc(tr('Not sent: ','لم تُرسل: ')+m.error):m.state==='sent'?'✓ '+tr('Sent','أُرسلت'):'◷ '+tr('Waiting to send','بانتظار الإرسال')}</span></div>${m.state==='failed'?`<div class="disc-msg-actions disc-text-actions"><button type="button" data-action="send-again" data-id="${esc(m.nonce)}">${tr('Try again','إعادة المحاولة')}</button><button type="button" data-action="send-drop" data-id="${esc(m.nonce)}">${tr('Delete','حذف')}</button></div>`:''}</div></article>`;
function receiptHtml(m,g){
 if(m.readBy.length)return `<span class="disc-receipt read" title="${esc(m.readBy.map(x=>x.name).join(', '))}">✓✓ ${g.kind==='direct'?tr('Read','قُرئت'):tr('Read by ','قرأها ')+(m.readCount??m.readBy.length)}</span>`;
 return m.deliveredCount?`<span class="disc-receipt">✓✓ ${tr('Delivered','وصلت')}</span>`:`<span class="disc-receipt">✓ ${tr('Sent','أُرسلت')}</span>`;
}
function renderTimeline(g,data,force=false){
 if(!active()||current()?.id!==g.id)return;
 state.data=data;renderHeader(g,data);
 const timeline=$d('#discTimeline',state.root),pinned=$d('#discPinned',state.root),paging=$d('#discPaging',state.root);
 const oldTop=timeline.scrollTop,oldH=timeline.scrollHeight,near=oldH-oldTop-timeline.clientHeight<100;
 const latest=!state.before&&!state.query&&!state.filesOnly;if(latest)outbox()?.shown(g.id,g.last);
 const pending=latest?outbox()?.list(g.id)||[]:[];
 const sig=JSON.stringify([g.id,data.messages,pending,data.pinned,g.permissions,state.filesOnly,state.before,state.query]);
 const changed=sig!==state.timelineSig||force;
 if(changed){
  state.timelineSig=sig;
  pinned.innerHTML=data.pinned.length?`<div class="disc-pinned"><span class="disc-pin-label">${ERPText.markupLabel("Pinned")}</span>${data.pinned.map(p=>`<button type="button" data-action="jump" data-id="${p.id}" title="Locate pinned message" dir="auto">${esc(p.body)}</button>`).join('')}</div>`:'';
  paging.innerHTML=`${state.filesOnly?tr('Files','الملفات'):''}${state.filesOnly||state.before||state.query?("<button type=\"button\" class=\"ghost\" data-action=\"latest\">"+ERPText.markupLabel("Back to latest")+"</button>"):''}${data.more?("<button type=\"button\" class=\"ghost\" data-action=\"older\">"+ERPText.markupLabel("Earlier messages")+"</button>"):''}${state.query?`<span>Search: <strong>${esc(state.query)}</strong></span>`:''}`;
  let date='';
  timeline.innerHTML=data.messages.length||pending.length?data.messages.map(m=>{
   const own=m.author===me(),d=day(m.createdAt),divider=d!==date?(date=d,`<div class="disc-date"><span>${esc(d)}</span></div>`):'';
   const canWrite=g.permissions.write&&!g.archived,moderate=g.permissions.moderate&&!g.archived,pinAllowed=moderate||g.kind==='direct'&&canWrite;
   const mention=!own&&m.body.toLowerCase().includes('@'+me())?' mentioned':'';
   return divider+`<article class="disc-message ${own?'own':'other'}${mention}" data-mid="${m.id}" aria-label="${esc(m.authorName)} at ${esc(time(m.createdAt))}"><button type="button" class="disc-person-btn" data-action="profile" data-id="${esc(m.author)}" aria-label="View profile: ${esc(m.authorName)}">${P.avatar({username:m.author,name:m.authorName,avatarVersion:m.authorAvatarVersion},'disc-person')}</button><div class="disc-bubble"><div class="disc-msg-top"><b dir="auto">${esc(own?'You':m.authorName)}</b>${m.pinned?("<span class=\"disc-mini-pin\">"+ERPText.markupLabel("Pinned")+"</span>"):''}</div>${m.reply?`<button type="button" class="disc-quote" data-action="jump" data-id="${m.reply.id}"><b>${esc(m.reply.authorName)}</b><span dir="auto">${esc(m.reply.body)}</span></button>`:''}${m.forwarded?`<div class="disc-forwarded">${icon('forward')} ${esc(tr('Forwarded from ','محوّلة من ')+m.forwarded)}</div>`:''}${m.deleted?'<i class="disc-removed">Message removed</i>':`<div class="disc-body" dir="auto">${messageText(m.body,data.members)}</div>${m.files.map(f=>`<div class="disc-attachment"><div class="disc-file-icon">${icon('file')}</div><div class="disc-file-text"><b title="${esc(f.name)}" dir="auto">${esc(f.name)}</b><small>${size(f.bytes)}</small></div>${f.type.startsWith('image/')?`<button type="button" class="ghost" data-action="preview" data-id="${esc(f.id)}">${ERPText.markupLabel("View")}</button>`:''}<button type="button" class="ghost" data-action="download" data-id="${esc(f.id)}" aria-label="Download ${esc(f.name)}">${ERPText.markupLabel("Download")}</button></div>`).join('')}`}`
    +(m.reactions?.length?`<div class="disc-reactions">${m.reactions.map(r=>`<button type="button" data-action="react-toggle" data-id="${m.id}" data-emoji="${r.emoji}" aria-pressed="${r.mine}" class="${r.mine?'mine':''}" title="${esc(r.names.join(', '))}" ${g.archived?'disabled':''}>${r.emoji} <b>${r.count}</b></button>`).join('')}</div>`:'')
    +`<div class="disc-msg-meta"><span>${esc(time(m.createdAt))}${m.editedAt&&!m.deleted?' · Edited':''}</span>${own&&!m.deleted?receiptHtml(m,g):''}</div>${!m.deleted?`<div class="disc-msg-actions">${g.archived?'':actionButton('react',m.id,'smile',tr('React','تفاعل'))}${canWrite?actionButton('reply',m.id,'reply',tr('Reply','رد')):''}${actionButton('forward',m.id,'forward',tr('Forward','إعادة توجيه'))}${actionButton('save',m.id,'bookmark',m.saved?tr('Remove from saved','إزالة من المحفوظة'):tr('Save message','حفظ الرسالة'),m.saved?'on':'')}${pinAllowed?actionButton('pin',m.id,'pin',m.pinned?ERPText.text('Unpin'):ERPText.text('Pin'),m.pinned?'on':''):''}${own&&canWrite?actionButton('edit',m.id,'edit',ERPText.text('Edit')):''}${moderate||own&&canWrite?actionButton('remove',m.id,'trash',ERPText.text('Remove')):''}</div>`:''}</div></article>`;
  }).join('')+pending.map(pendingHtml).join(''):`<div class="disc-empty"><div class="disc-empty-symbol">◇</div><h3>${state.filesOnly?tr('No matching files','لا توجد ملفات مطابقة'):state.query?'No matching messages':ERPText.text("Start a conversation")}</h3><p>${state.query?'Try another search.':g.permissions.write&&!g.archived?'Send a message to your team.':'Messages from group members will appear here.'}</p></div>`;
 }
 renderComposer(g,data);P.hydrate(state.root);
 if(changed){if(force||near&&!state.before&&!state.query)timeline.scrollTop=timeline.scrollHeight;else timeline.scrollTop=oldTop;}
 if(state.focus){const id=state.focus;state.focus=0;if($d('[data-mid="'+id+'"]',state.root))locate(id);}
 maybeRead();
}
function renderComposer(g,data){
 const form=$d('#discComposer',state.root),d=draft(),can=g.permissions.view&&g.permissions.write&&!g.archived;
 form.hidden=!g.permissions.view;
 $d('#discReadOnly',state.root).hidden=can;
 $d('#discComposeFields',state.root).hidden=!can;
 $d('#discReadOnly',state.root).textContent=g.archived?ERPText.text("This group is archived."):ERPText.text("You can read messages in this group, but you cannot send messages.");
 if(!can)return;
 const text=$d('#discText',state.root);if(text.value!==d.text)text.value=d.text;text.disabled=state.busy;
 $d('#discAttach',state.root).hidden=!g.permissions.upload||!!d.edit;
 $d('#discFileInput',state.root).disabled=!g.permissions.upload||!!d.edit||state.busy;
 $d('#discSend',state.root).disabled=state.busy||!d.text.trim()&&!d.files.length;
 $d('#discSend',state.root).innerHTML=icon(d.edit?'check':'send')+' <span>'+(state.busy?'Sending…':d.edit?'Save edit':'Send')+'</span>';
 $d('#discReplyStrip',state.root).innerHTML=d.reply||d.edit?`<div class="disc-compose-context"><span><b>${d.edit?ERPText.text('Editing message'):esc(ERPText.phrase('Reply to {0}',d.reply.authorName))}</b><small dir="auto">${esc((d.edit||d.reply).body||'Attachment')}</small></span><button type="button" class="ghost" data-action="cancel-context">${ERPText.markupLabel("Cancel")}</button></div>`:'';
 $d('#discFileChips',state.root).innerHTML=d.files.map((f,i)=>`<span class="disc-file-chip">${esc(f.name)} · ${size(f.size)} <button type="button" data-action="remove-file" data-id="${i}" aria-label="${ERPText.markupLabel("Remove attachment")}">×</button></span>`).join('');
 const options=data.members.filter(m=>m.username!==me()).map(m=>`<option value="${esc(m.username)}">${esc(m.name)} (@${esc(m.username)})</option>`).join('');
 const mention=$d('#discMention',state.root);if(mention.dataset.options!==options){mention.innerHTML=("<option value=\"\">"+ERPText.markupLabel("@ Mention")+"</option>")+options;mention.dataset.options=options;}
}
function markRead(){
 if(!active()||document.hidden||state.filesOnly||state.before||state.query||!state.data?.messages.length)return;
 const g=current(),t=$d('#discTimeline',state.root);if(!g?.permissions.view||!t.getClientRects().length||!t.clientHeight||t.scrollHeight-t.scrollTop-t.clientHeight>100)return;
 const through=state.data.messages.at(-1).id;if(through<=state.data.unreadThrough)return;
 const marker=g.id+':'+through;if(state.lastRead===marker)return;
 state.lastRead=marker;api(groupPath(g.id)+'/read','POST',{through}).then(()=>{
  if(current()?.id===g.id&&state.data){state.data.unreadThrough=Math.max(state.data.unreadThrough,through);if(through>=g.last)g.unread=0;renderList();}
 }).catch(()=>{if(state.lastRead===marker)state.lastRead='';});
}
let readTimer;
function maybeRead(){clearTimeout(readTimer);readTimer=setTimeout(markRead,200);}
async function loadMessages(force=false){
 const g=current(),epoch=state.epoch,seq=++state.seq;
 if(!g||!g.permissions.view||!active())return;
 const qs=new URLSearchParams();if(state.filesOnly)qs.set('files','1');if(state.before)qs.set('before',state.before);if(state.query)qs.set('q',state.query);
 try{const data=await api(groupPath(g.id)+'/messages?'+qs);
  if(epoch!==state.epoch||seq!==state.seq||!active())return;
  // Use permissions from the server's most recent read, even if they changed
  // between reading the list and reading this conversation.
  Object.assign(g,data.group);if(!state.selected)return;renderTimeline(g,data,force);renderList();notice();
 }catch(e){
  if(epoch!==state.epoch||seq!==state.seq||!active())return;
  if(e.status===401){stopSession();return;}
  if(e.status===403||e.status===404){state.data=null;state.timelineSig='';renderEmpty('Your access to this group was changed.');state.selected='';state.epoch++;state.groups=state.groups.filter(x=>x.id!==g.id);state.drafts.delete(g.id);renderList();return;}
  notice('Connection problem. '+e.message,true);
 }
}
async function refresh(force=false){
 if(!user()||state.sessionExpired||state.busy&&!force)return;
 if(state.pulling){if(force)state.refreshQueued=true;return;}
 state.pulling=true;
 try{
  const result=await api('groups');window.TeamCalls?.update(result);state.lastPoll=Date.now();state.groups=result.groups;state.canCreate=result.canCreate;state.limit=result.limits;state.reactions=result.reactions||state.reactions;
  if(active()){
   if(state.selected&&!current()){closeDialog();state.drafts.delete(state.selected);state.selected='';state.data=null;state.epoch++;state.timelineSig='';}
   const visible=state.groups.filter(g=>!g.hidden&&!g.personalArchive);
   if(!state.selected&&visible.length){state.selected=(visible.find(g=>g.permissions.view&&!g.archived)||visible[0]).id;state.before=0;state.filesOnly=false;state.query='';state.epoch++;force=true;}
   renderList();
   const g=current();
   if(state.dialog?.dataset.group&&(!g||g.id!==state.dialog.dataset.group||!g.permissions[state.dialog.dataset.permission]))closeDialog();
   if(!g){renderEmpty('Start a private conversation, or ask your administrator to add you to a group.');}
   else if(!g.permissions.view){
    if(state.dialog&&!g.permissions.manage)closeDialog();
    state.data=null;state.timelineSig='';state.drafts.delete(g.id);renderEmpty('You can manage this group, but you are not a member of its conversation.');renderHeader(g,null);
   }else await loadMessages(force);
  }else badge();
 }catch(e){if(e.status===401)stopSession();else if(active())notice('Connection problem. '+e.message,true);}
 finally{state.pulling=false;if(state.refreshQueued){state.refreshQueued=false;queueMicrotask(()=>refresh(true));}}
}
function select(id){
 if(!state.groups.some(g=>g.id===id))return;
 state.selected=id;state.lastRead='';state.before=0;state.filesOnly=false;state.query='';state.data=null;state.epoch++;state.timelineSig='';
 $d('#discSearchInput',state.root).value='';state.root.classList.add('disc-mobile-chat');state.root.classList.remove('disc-show-search');renderList();
 if(state.focus)state.before=state.focus+1;
 const g=current();renderEmpty(g.permissions.view?'Loading conversation…':'You can manage this group, but cannot read its conversation.');renderHeader(g,null);
 if(g.permissions.view)loadMessages(true);
}
/* Shows a conversation from anywhere in the ERP, optionally at one message. */
function open(id,message=0){
 state.filter='all';state.focus=Number(message)||0;
 if(active()&&state.groups.some(g=>g.id===id)){select(id);return;}
 state.selected=id;state.arrive=true;
 if(active())refresh(true);else if(typeof go==='function')go('discuss');
}
async function mutate(fn){
 if(state.busy)return;let failure='';
 state.busy=true;const g=current();if(g&&state.data)renderComposer(g,state.data);
 try{await fn();notice();}
 catch(e){if(e.status===401)stopSession();else failure=e.message;}
 finally{state.busy=false;if(active()){const selected=current();if(selected&&state.data)renderComposer(selected,state.data);await refresh(true);if(failure)notice(failure,true);}}
}
function encodeFile(f){
 return new Promise((resolve,reject)=>{const r=new FileReader();r.onerror=()=>reject(Error('Unable to read '+f.name));r.onload=()=>resolve({name:f.name,data:String(r.result).split(',')[1]});r.readAsDataURL(f);});
}
function sendMessage(){
 const g=current(),d=draft();if(!g?.permissions.write||g.archived||state.busy||!d.text.trim()&&!d.files.length)return;
 const id=g.id;
 // Text is shown at once and is sent again by itself if the connection drops.
 if(!d.edit&&!d.files.length&&outbox()){
  outbox().add(id,d.text.trim(),d.reply);state.drafts.delete(id);state.before=0;state.filesOnly=false;state.query='';$d('#discSearchInput',state.root).value='';
  if(state.data){renderTimeline(g,state.data,true);}
  $d('#discText',state.root).focus();return;
 }
 mutate(async()=>{
  if(d.edit)await api(groupPath(id)+'/messages/'+d.edit.id,'PATCH',{body:d.text});
  else{d.nonce ||= crypto.randomUUID();const files=await Promise.all(d.files.map(encodeFile));await api(groupPath(id)+'/messages','POST',{body:d.text,files,replyTo:d.reply?.id||null,nonce:d.nonce});}
  state.drafts.delete(id);if(state.selected===id){state.before=0;state.filesOnly=false;state.query='';$d('#discSearchInput',state.root).value='';}
 });
}
function getMessage(id){return state.data?.messages.find(m=>m.id===Number(id));}
function addFiles(input){
 const g=current(),d=draft();if(!g?.permissions.upload||d.edit||state.busy){input.value='';return;}
 const files=[...input.files];input.value='';
 if(files.length+d.files.length>state.limit.filesPerMessage){notice('Up to 3 attachments per message.',true);return;}
 if(files.some(f=>f.size>state.limit.fileBytes||!f.size||!/\.(png|jpe?g|webp|pdf|docx|xlsx|txt|csv)$/i.test(f.name))){notice('Use supported files, each up to 1 MiB.',true);return;}
 d.files.push(...files);d.nonce=null;renderComposer(g,state.data);notice();
}
function closeDialog(){if(state.dialog){state.dialog.close();state.dialog.remove();state.dialog=null;}}
function openDialog(html){
 closeDialog();const dialog=document.createElement('dialog');dialog.className='disc-dialog';dialog.innerHTML=html;document.body.appendChild(dialog);state.dialog=dialog;
 dialog.addEventListener('close',()=>{if(state.dialog===dialog){state.dialog=null;dialog.remove();}});
 dialog.showModal();return dialog;
}
async function settings(create){
 const g=current();if(!create&&!g?.permissions.manage||create&&!state.canCreate)return;
 let data;
 try{data=await api(create?'directory':groupPath(g.id)+'/settings');}catch(e){notice(e.message,true);return;}
 if(!active())return;
 const old=new Map((data.members||[]).map(m=>[m.username,m]));
 const directory=[...data.directory,...[...old.keys()].filter(u=>!data.directory.some(a=>a.username===u)).map(username=>({username,name:username+' (disabled)',disabled:true}))];
 if(create)old.set(me(),{view:true,write:true,upload:true,moderate:true,manage:true});
 const dialog=openDialog(`<form id="discSettingsForm"><div class="disc-dialog-head"><div><h2>${create?ERPText.text("Create discussion group"):ERPText.text("Group settings")}</h2><p>Manage membership and permissions for this conversation.</p></div><button type="button" class="ghost" data-action="close-dialog" aria-label="${ERPText.markupLabel("Close")}">×</button></div><div class="disc-dialog-main"><label>${ERPText.markupLabel("Group name")}<input name="title" required maxlength="80" value="${esc(data.group?.title||'')}" placeholder="e.g. Company discussion"></label><label>${ERPText.markupLabel("Description")}<textarea name="description" maxlength="300" rows="2" placeholder="Purpose of this group">${esc(data.group?.description||'')}</textarea></label>${create?'':`<label class="disc-check-line"><input type="checkbox" name="archived" ${data.group.archived?'checked':''}> Archive group (read-only)</label>`}<div class="disc-permission-head"><h3>${ERPText.markupLabel("Group members")}</h3><div class="disc-bulk"><button type="button" class="ghost" data-action="all-read">Everyone: view</button><button type="button" class="ghost" data-action="all-write">Everyone: write</button></div></div><input id="discMemberSearch" placeholder="Find an existing user..." autocomplete="off"><div class="disc-permission-table"><table><thead><tr><th>${ERPText.markupLabel("User")}</th><th>${ERPText.markupLabel("View")}</th><th>Write</th><th>${ERPText.markupLabel("Upload")}</th><th>Moderate</th><th>Manage</th></tr></thead><tbody>${directory.map(u=>{const m=old.get(u.username)||{};return `<tr data-user="${esc(u.username)}" data-active="${u.disabled?'no':'yes'}"><td><div class="disc-permission-person">${P.avatar(u)}<span><strong dir="auto">${esc(u.name)}</strong><small>@${esc(u.username)}</small></span></div></td>${capNames.map(c=>`<td><input type="checkbox" data-cap="${c}" aria-label="${esc(u.username+' '+c)}" ${m[c]?'checked':''} ${c!=='view'&&(!m.view||c==='upload'&&!m.write)?'disabled':''}></td>`).join('')}</tr>`;}).join('')}</tbody></table></div><p class="disc-permission-note">View controls membership. Write allows sending; Upload allows attachments; Moderate allows pinning and removing messages; Manage controls settings and members. Accounts not selected cannot access messages. Administrators may manage group settings without reading messages.</p><p id="discSettingsError" role="alert"></p></div><div class="disc-dialog-foot"><button type="button" class="ghost" data-action="close-dialog">${ERPText.markupLabel("Cancel")}</button><button type="submit">${create?ERPText.text("Create group"):ERPText.text("Save settings")}</button></div></form>`);
 P.hydrate(dialog);if(!create){dialog.dataset.group=g.id;dialog.dataset.permission='manage';}
 const form=$d('form',dialog);
 const sync=row=>{
  const field=c=>$d('[data-cap="'+c+'"]',row),visible=field('view').checked,writable=field('write').checked;
  for(const c of capNames.slice(1)){const el=field(c);el.disabled=!visible||c==='upload'&&!writable;if(el.disabled)el.checked=false;}
 };
 dialog.addEventListener('change',e=>{if(e.target.dataset.cap)sync(e.target.closest('tr'));});
 dialog.addEventListener('input',e=>{if(e.target.id==='discMemberSearch'){const q=e.target.value.toLowerCase();dialog.querySelectorAll('tbody tr').forEach(r=>r.hidden=!r.textContent.toLowerCase().includes(q));}});
 dialog.addEventListener('click',e=>{
  const btn=e.target.closest('[data-action]');if(!btn)return;
  if(btn.dataset.action==='close-dialog')closeDialog();
  if(['all-read','all-write'].includes(btn.dataset.action)){
   dialog.querySelectorAll('tbody tr[data-active=yes]').forEach(row=>{const v=$d('[data-cap=view]',row),w=$d('[data-cap=write]',row);v.checked=true;if(btn.dataset.action==='all-write')w.checked=true;sync(row);});
  }
 });
 form.addEventListener('submit',async e=>{
  e.preventDefault();const submit=$d('button[type=submit]',form);submit.disabled=true;
  const members=[...form.querySelectorAll('tr[data-user]')].filter(row=>$d('[data-cap=view]',row).checked).map(row=>({username:row.dataset.user,...Object.fromEntries(capNames.slice(1).map(c=>[c,$d('[data-cap="'+c+'"]',row).checked]))}));
  const b={title:form.elements.title.value,description:form.elements.description.value,members,archived:!!form.elements.archived?.checked,version:data.group?.version};
  try{const r=await api(create?'groups':groupPath(g.id)+'/settings',create?'POST':'PATCH',b);closeDialog();if(create){state.filter='all';state.selected=r.group.id;state.epoch++;state.before=0;state.filesOnly=false;state.query='';}await refresh(true);}
  catch(err){$d('#discSettingsError',form).textContent=err.message;submit.disabled=false;}
 });
}
function openProfile(id){
 if(!id)return;
 closeDialog();
 P.show(id,{edit:id===me(),onMessage:id!==me()?p=>startDirect(p.username):undefined,onError:e=>notice(e,true)});
}
async function startDirect(username){
 if(!active())return;
 try{const {group}=await api('direct','POST',{username});closeDialog();
  if(!active())return;
  const existing=state.groups.find(g=>g.id===group.id);if(existing)Object.assign(existing,group);else state.groups.push(group);
  state.filter='all';select(group.id);await refresh(true);
 }catch(e){notice(e.message,true);}
}
async function peopleDialog(){
 let people;try{people=await P.people();}catch(e){notice(e.message,true);return;}
 if(!active())return;
 const list=people.filter(p=>p.username!==me()).sort((a,b)=>a.name.localeCompare(b.name));
 const dialog=openDialog(`<div class="disc-dialog-head"><div><h2>${ERPText.markupLabel("New message")}</h2><p>Choose a member of the company for a private conversation.</p></div><button type="button" class="ghost disc-icon-btn" data-action="close-dialog" aria-label="${ERPText.markupLabel("Close")}">${icon('close')}</button></div><div class="disc-dialog-main"><div class="disc-people-search">${icon('search')}<input type="search" id="discPeopleSearch" placeholder="Search name, phone or email" autocomplete="off"></div><div id="discPeopleList" class="disc-member-list"></div></div>`);
 const draw=()=>{const q=$d('#discPeopleSearch',dialog).value.toLowerCase();
 const found=list.filter(p=>(p.name+' '+p.username+' '+p.phone+' '+p.email).toLowerCase().includes(q));
 $d('#discPeopleList',dialog).innerHTML=found.length?found.map(p=>`<div class="disc-member disc-person-row"><button type="button" class="disc-person-profile" data-person-action="profile" data-id="${esc(p.username)}">${P.avatar(p)}<span><b dir="auto">${esc(p.name)}</b><small>${esc(p.email||p.phone||'@'+p.username)}</small></span></button><button type="button" class="disc-dm-start" data-person-action="message" data-id="${esc(p.username)}" title="Message ${esc(p.name)}">${icon('message')} <span>${ERPText.markupLabel("Message")}</span></button></div>`).join(''):'<p class="disc-list-empty">No users match this search.</p>';P.hydrate(dialog);};
 $d('#discPeopleSearch',dialog).addEventListener('input',draw);
 dialog.addEventListener('click',e=>{if(e.target.closest('[data-action=close-dialog]'))closeDialog();const b=e.target.closest('[data-person-action]');if(b){if(b.dataset.personAction==='profile')openProfile(b.dataset.id);else startDirect(b.dataset.id);}});
 draw();
}
function membersDialog(){
 if(!current()?.permissions.view||!state.data)return;
 const list=state.data.members;
 const dialog=openDialog(`<div class="disc-dialog-head"><div><h2>${ERPText.markupLabel("Group members")}</h2><p>${list.length} active participants</p></div><button type="button" class="ghost disc-icon-btn" data-action="close-dialog" aria-label="${ERPText.markupLabel("Close")}">${icon('close')}</button></div><div class="disc-dialog-main disc-member-list">${list.map(m=>`<div class="disc-member disc-person-row"><button type="button" class="disc-person-profile" data-person-action="profile" data-id="${esc(m.username)}">${P.avatar(m)}<span><b dir="auto">${esc(m.name)}</b><small>${esc(m.email||m.phone||'@'+m.username)}</small></span></button><span class="disc-member-role">${m.manage?'Manager':m.moderate?'Moderator':m.write?'Writer':ERPText.text("Read only")}</span>${m.username===me()?'':`<button type="button" class="disc-dm-start" data-person-action="message" data-id="${esc(m.username)}" title="${ERPText.markupLabel("Private message")}" aria-label="Message ${esc(m.name)}">${icon('message')}</button>`}</div>`).join('')}</div>`);
 dialog.dataset.group=state.selected;dialog.dataset.permission='view';P.hydrate(dialog);
 dialog.addEventListener('click',e=>{if(e.target.closest('[data-action=close-dialog]'))closeDialog();const b=e.target.closest('[data-person-action]');if(b){if(b.dataset.personAction==='profile')openProfile(b.dataset.id);else startDirect(b.dataset.id);}});
}
async function attachment(id,preview){
 const groupId=state.selected;
 try{
  const {file}=await api('files/'+encodeURIComponent(id));
  if(!active()||state.selected!==groupId||!current()?.permissions.view)return;
  const raw=atob(file.data),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
  const url=URL.createObjectURL(new Blob([bytes],{type:preview&&file.type.startsWith('image/')?file.type:'application/octet-stream'}));
  if(preview&&file.type.startsWith('image/')){
   const dialog=openDialog(`<div class="disc-dialog-head"><h2 dir="auto">${esc(file.name)}</h2><button type="button" class="ghost" data-action="close-dialog">×</button></div><div class="disc-dialog-main disc-image-preview"><img alt="${esc(file.name)}"></div>`);
   dialog.dataset.group=groupId;dialog.dataset.permission='view';$d('img',dialog).src=url;dialog.addEventListener('close',()=>URL.revokeObjectURL(url),{once:true});
   dialog.addEventListener('click',e=>{if(e.target.closest('[data-action=close-dialog]'))closeDialog();});
  }else{const a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
 }catch(e){notice(e.message,true);}
}
function locate(id){
 const el=$d('[data-mid="'+Number(id)+'"]',state.root);if(el){el.scrollIntoView({block:'center',behavior:'smooth'});el.classList.add('disc-focus');setTimeout(()=>el.classList.remove('disc-focus'),1600);return;}
 // Load the page ending with the referenced message.
 state.before=Number(id)+1;state.filesOnly=false;state.query='';$d('#discSearchInput',state.root).value='';state.epoch++;loadMessages(true);
}
function tr(en,ar){return document.documentElement?.lang?.startsWith('ar')||document.documentElement?.dir==='rtl'?ar:en}
function chatOptions(g){
 const actions=[
  ['files',tr('Search files','البحث في الملفات')],
  [g.personalArchive||g.hidden?'restore':'archive',g.personalArchive||g.hidden?tr('Restore conversation','استعادة المحادثة'):tr('Archive for me','أرشفة لدي')],
  ['clear',tr('Clear history for me','تفريغ السجل لدي')],
  ['hide',tr('Delete conversation for me','حذف المحادثة لدي')],
  ['close',tr('Cancel','إلغاء')]
 ];
 const dialog=openDialog('<div class="disc-options"><h3>'+esc(g.title)+'</h3>'+actions.map(([id,label])=>'<button type="button" data-pref="'+id+'">'+label+'</button>').join('')+'</div>');
 dialog.dataset.group=g.id;dialog.dataset.permission='view';
 dialog.onclick=async e=>{
  const action=e.target.dataset.pref;if(!action)return;
  if(action==='close')return closeDialog();
  if(action==='files'){
   closeDialog();state.filesOnly=true;state.query='';state.before=0;state.epoch++;
   const input=$d('#discSearchInput',state.root);input.value='';
   state.root.classList.add('disc-show-search');input.focus();return loadMessages(true);
  }
  if(['clear','hide'].includes(action)&&!confirm(tr('Permanently clear your view of previous messages and files? Other members keep their history.','تفريغ الرسائل والملفات السابقة من حسابك نهائيًا؟ سيحتفظ الآخرون بسجلاتهم.')))return;
  dialog.onclick=null;
  try{
   await api(groupPath(g.id)+'/personal','POST',{action,through:g.last});
   if(state.dialog!==dialog)return;
   closeDialog();state.epoch++;state.before=0;state.filesOnly=false;state.query='';state.timelineSig='';
   $d('#discSearchInput',state.root).value='';
   if(action==='clear'||action==='hide'){state.drafts.delete(g.id);state.data=null;renderEmpty('');}
   if(action==='hide'||action==='archive'){state.selected='';state.data=null;state.filter='all';}
   if(action==='restore')state.filter='all';
   await refresh(true);
  }catch(error){closeDialog();notice(error.message,true)}
 };
}
/* A small emoji panel next to the pressed button. */
const EMOJI=['😀','😄','😊','😉','😍','🤔','😅','😢','😡','👍','👎','👌','🙏','👏','💪','🤝','✅','❌','⚠️','❗','❓','🎉','🔥','⭐','❤️','👀','⏰','📌','📎','📄','📷','📞','💰','🧾','🏗️','🚜','🚚','⛽','🔧','🦺'];
let picker=null;
function closePicker(){picker?.remove();picker=null;}
function emojiPicker(anchor,list,done){
 const again=picker?.anchor===anchor;closePicker();if(again)return;
 picker=document.createElement('div');picker.anchor=anchor;picker.className='disc-emoji';picker.setAttribute('role','dialog');picker.setAttribute('aria-label',tr('Emoji','الرموز التعبيرية'));
 picker.innerHTML=list.map(x=>`<button type="button" data-emoji="${x}" aria-label="${x}">${x}</button>`).join('');
 state.root.append(picker);
 const a=anchor.getBoundingClientRect(),p=picker.getBoundingClientRect();
 picker.style.left=Math.max(8,Math.min(a.left,innerWidth-p.width-8))+'px';picker.style.top=(a.top-p.height-6>8?a.top-p.height-6:Math.min(a.bottom+6,innerHeight-p.height-8))+'px';
 picker.onclick=e=>{e.stopPropagation();const b=e.target.closest('[data-emoji]');if(b){closePicker();done(b.dataset.emoji);}};
 picker.querySelector('button').focus();
}
async function quick(fn){try{await fn();await refresh(true);}catch(e){if(e.status===401)stopSession();else notice(e.message,true);}}
const react=(g,m,emoji,on)=>quick(()=>api(groupPath(g.id)+'/messages/'+m.id+'/react','POST',{emoji,on}));
function forwardDialog(g,m){
 const list=state.groups.filter(x=>x.permissions.view&&x.permissions.write&&!x.archived&&(!m.files.length||x.permissions.upload)),nonce=crypto.randomUUID();
 const dialog=openDialog(`<form class="disc-forward"><div class="disc-dialog-head"><div><h2>${tr('Forward message','إعادة توجيه الرسالة')}</h2><p dir="auto">${esc((m.body||tr('Attachment','مرفق')).slice(0,120))}</p></div><button type="button" class="ghost" data-action="close-dialog" aria-label="${ERPText.markupLabel('Close')}">×</button></div><div class="disc-dialog-main"><div class="disc-member-list">${list.map(x=>`<label class="disc-member"><input type="checkbox" name="to" value="${esc(x.id)}">${groupAvatar(x)}<span dir="auto">${esc(x.title)}</span></label>`).join('')||tr('No conversation can receive this message.','لا توجد محادثة يمكنها استقبال هذه الرسالة.')}</div><p class="disc-form-error" role="alert"></p></div><div class="disc-dialog-foot"><button type="button" class="ghost" data-action="close-dialog">${ERPText.markupLabel('Cancel')}</button><button type="submit">${tr('Forward','إعادة توجيه')}</button></div></form>`);
 dialog.dataset.group=g.id;dialog.dataset.permission='view';P.hydrate(dialog);
 dialog.addEventListener('click',e=>{if(e.target.closest('[data-action=close-dialog]'))closeDialog();});
 const form=$d('form',dialog),error=$d('.disc-form-error',dialog);
 form.addEventListener('submit',async e=>{
  e.preventDefault();const to=[...form.querySelectorAll('[name=to]:checked')].map(x=>x.value);
  if(!to.length||to.length>5){error.textContent=tr('Choose 1 to 5 conversations.','اختر من محادثة إلى 5 محادثات.');return;}
  const button=$d('[type=submit]',form);button.disabled=true;
  try{await api(groupPath(g.id)+'/messages/'+m.id+'/forward','POST',{to,nonce});closeDialog();notice(tr('Message forwarded.','تمت إعادة توجيه الرسالة.'));await refresh(true);}
  catch(err){error.textContent=err.message;button.disabled=false;}
 });
}
function click(e){
 const btn=e.target.closest('[data-action]');if(!btn||!state.root.contains(btn))return;
 const a=btn.dataset.action,id=btn.dataset.id,g=current(),m=getMessage(id);
 if(a!=='react'&&a!=='emoji')closePicker();
 if(a==='options')chatOptions(g);
 else if(a==='found')open(btn.dataset.gid,id);
 else if(a==='react'&&m)emojiPicker(btn,state.reactions,x=>react(g,m,x,!m.reactions.some(r=>r.emoji===x&&r.mine)));
 else if(a==='react-toggle'&&m)react(g,m,btn.dataset.emoji,btn.getAttribute('aria-pressed')!=='true');
 else if(a==='emoji')emojiPicker(btn,EMOJI,x=>{
  const box=$d('#discText',state.root),d=draft(),at=box.selectionStart??box.value.length,end=box.selectionEnd??at;if((box.value+x).length>4000)return;
  d.text=box.value.slice(0,at)+x+box.value.slice(end);d.nonce=null;renderComposer(g,state.data);box.focus();box.setSelectionRange(at+x.length,at+x.length);
 });
 else if(a==='forward'&&m)forwardDialog(g,m);
 else if(a==='save'&&m)quick(async()=>{await api(groupPath(g.id)+'/messages/'+m.id+'/save','POST',{saved:!m.saved});state.saved=null;});
 else if(a==='send-again')outbox().again(id);
 else if(a==='send-drop')outbox().remove(id);
 else if(a==='select')select(id);
 else if(a==='new')settings(true);
 else if(a==='new-direct')peopleDialog();
 else if(a==='profile')openProfile(id);
 else if(a==='filter'){state.filter=btn.dataset.filter;renderList();if(state.filter==='saved')loadSaved();else searchAll();}
 else if(a==='settings')settings(false);
 else if(a==='members')membersDialog();
 else if(a==='refresh')refresh(false);
 else if(a==='toggle-search'){state.root.classList.toggle('disc-show-search');if(state.root.classList.contains('disc-show-search'))$d('#discSearchInput',state.root).focus();}
 else if(a==='back')state.root.classList.remove('disc-mobile-chat');
 else if(a==='latest'){state.before=0;state.filesOnly=false;state.query='';$d('#discSearchInput',state.root).value='';state.epoch++;loadMessages(true);}
 else if(a==='older'&&state.data?.messages.length){state.before=state.data.messages[0].id;state.epoch++;loadMessages(true);}
 else if(a==='jump')locate(id);
 else if(a==='download'||a==='preview')attachment(id,a==='preview');
 else if(a==='remove-file'&&!state.busy){const d=draft();d.files.splice(Number(id),1);d.nonce=null;renderComposer(g,state.data);}
 else if(a==='cancel-context'&&!state.busy){const d=draft();if(d.edit){d.text=d.previousText||'';d.files=d.previousFiles||[];}d.reply=null;d.edit=null;d.nonce=null;renderComposer(g,state.data);}
 else if(a==='reply'&&m&&!state.busy){const d=draft();if(d.edit)return;d.reply=m;d.nonce=null;renderComposer(g,state.data);$d('#discText',state.root).focus();}
 else if(a==='edit'&&m&&!state.busy){const d=draft();d.previousText=d.text;d.previousFiles=d.files;d.edit=m;d.reply=null;d.text=m.body;d.files=[];renderComposer(g,state.data);$d('#discText',state.root).focus();}
 else if(a==='pin'&&m)mutate(()=>api(groupPath(g.id)+'/messages/'+m.id+'/pin','POST',{pinned:!m.pinned}));
 else if(a==='remove'&&m&&confirm('Remove this message and its attachments for everyone?'))mutate(()=>api(groupPath(g.id)+'/messages/'+m.id,'DELETE',{}));
}
function mount(){
 const root=document.querySelector('#discRoot');if(!root||typeof root.addEventListener!=='function')return;
 if(state.root===root){badge();return;}
 state.root=root;state.timelineSig='';
 // The ERP already provides a per-workspace financial read-only warning.
 const financeBar=document.querySelector('#clBar');if(financeBar?.querySelector('span')?.textContent.startsWith('Read-only access:'))financeBar.remove();state.lastRead='';state.epoch++;state.data=null;
 root.addEventListener('click',click);
 root.addEventListener('input',e=>{
  if(e.target.id==='discGroupSearch'){renderList();searchAll();}
  if(e.target.id==='discText'){const d=draft();d.text=e.target.value;d.nonce=null;if(!d.edit&&d.text.trim())window.ERPLive?.typing(state.selected);const send=$d('#discSend',root);send.disabled=state.busy||!d.text.trim()&&!d.files.length;}
 });
 root.addEventListener('change',e=>{
  if(e.target.id==='discFileInput')addFiles(e.target);
  if(e.target.id==='discMention'&&e.target.value){const d=draft();d.text=(d.text+' @'+e.target.value+' ').slice(0,4000).trimStart();d.nonce=null;e.target.value='';renderComposer(current(),state.data);$d('#discText',root).focus();}
 });
 $d('#discSearchBar',root).addEventListener('submit',e=>{e.preventDefault();state.query=$d('#discSearchInput',root).value.trim();state.before=0;state.epoch++;loadMessages(true);});
 $d('#discComposer',root).addEventListener('submit',e=>{e.preventDefault();sendMessage();});
 $d('#discText',root).addEventListener('keydown',e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();sendMessage();}});
 $d('#discTimeline',root).addEventListener('scroll',maybeRead,{passive:true});
 if(state.arrive){state.arrive=false;state.before=state.focus?state.focus+1:0;state.query='';state.filesOnly=false;root.classList.add('disc-mobile-chat');}
 renderList();renderEmpty('Loading your discussion groups…');fitWorkspace();if(typeof requestAnimationFrame==='function')requestAnimationFrame(()=>requestAnimationFrame(fitWorkspace));ensureSchedule();refresh(true);
}
function ensureSchedule(){
 window.ERPLive?.start();
 if(state.interval||!user()||typeof window.setInterval!=='function')return;
 state.interval=setInterval(()=>{if(!user()||document.hidden&&window.ERPAlerts?.push)return;window.ERPLive?.start();
  // With a live connection this is only a safety check; the server announces every change.
  const delay=window.ERPLive?.connected?120000:document.hidden?24000:active()?6000:12000;if(Date.now()-state.lastPoll>=delay)refresh(false);},6000);
}
function leave(){if(state.root){state.root=null;state.data=null;state.epoch++;closeDialog();}badge();ensureSchedule();}
function html(){
 return `<section id="discRoot" class="disc-workspace" aria-label="Internal discussions"><div class="disc-sidebar"><div class="disc-sidebar-head"><div><span class="disc-eyebrow">SUMOU · TEAM</span><h2>${ERPText.markupLabel("Discuss")}</h2><p>Company conversations</p></div><div class="disc-new-actions"><button type="button" id="discNewDirect" data-action="new-direct" aria-label="${ERPText.markupLabel("New private message")}" title="${ERPText.markupLabel("New private message")}">${icon('message')}${tr('New chat','محادثة جديدة')}</button><button type="button" id="discNew" data-action="new" aria-label="${ERPText.markupLabel("Create discussion group")}" title="${ERPText.markupLabel("Create group")}" hidden>${icon('users')}${tr('New group','مجموعة جديدة')}</button></div></div><div class="disc-filter"><div class="disc-filter-input">${icon('search')}<input type="search" id="discGroupSearch" placeholder="${tr('Search chats and messages','ابحث في المحادثات والرسائل')}" aria-label="${ERPText.markupLabel("Search conversations")}"></div></div><div class="disc-tabs"><button type="button" class="selected" data-action="filter" data-filter="all">${ERPText.markupLabel("All")}</button><button type="button" data-action="filter" data-filter="direct">${icon('message')} Direct</button><button type="button" data-action="filter" data-filter="group">${icon('users')} Groups</button><button type="button" data-action="filter" data-filter="saved">${tr('Saved','المحفوظة')}</button><button type="button" data-action="filter" data-filter="archive">${tr('Archive','الأرشيف')}</button></div><div class="disc-section-label">${ERPText.markupLabel("CONVERSATIONS")}</div><div id="discGroups" class="disc-groups"></div><div class="disc-side-foot">${icon('lock')} Private company workspace</div></div><div class="disc-conversation"><div id="discHeader" class="disc-header"></div><div id="discNotice" class="disc-notice" role="status" hidden></div><form id="discSearchBar" class="disc-searchbar" hidden><input type="search" id="discSearchInput" maxlength="150" placeholder="Search this conversation" aria-label="${ERPText.markupLabel("Search messages")}"><button type="submit" class="ghost">${ERPText.markupLabel("Search")}</button></form><div id="discPinned"></div><div id="discPaging" class="disc-paging"></div><div id="discTimeline" class="disc-timeline" role="log" aria-label="${ERPText.markupLabel("Messages")}"></div><form id="discComposer" class="disc-composer" hidden><div id="discReadOnly" class="disc-readonly" hidden></div><div id="discComposeFields"><div id="discReplyStrip"></div><div id="discFileChips" class="disc-file-chips"></div><textarea id="discText" rows="2" maxlength="4000" placeholder="Write a message..." dir="auto" aria-label="Message"></textarea><div class="disc-compose-tools"><div class="disc-compose-actions"><label id="discAttach" class="disc-attach">＋ Attachment<input type="file" id="discFileInput" accept=".png,.jpg,.jpeg,.webp,.pdf,.docx,.xlsx,.txt,.csv" multiple></label><button type="button" class="disc-emoji-btn ghost" data-action="emoji" aria-label="${tr('Emoji','الرموز التعبيرية')}" title="${tr('Emoji','الرموز التعبيرية')}">${icon('smile')}</button><select id="discMention" aria-label="Mention a member"><option value="">${ERPText.markupLabel("@ Mention")}</option></select></div><span class="disc-composer-hint">Ctrl + Enter to send</span><button type="submit" id="discSend" disabled>${ERPText.markupLabel("Send")}</button></div></div></form></div></section>`;
}
VIEWS.discuss=()=>window.ERPCloud?.active?html():`<div class="card"><h2>${ERPText.markupLabel("Discuss")}</h2><p>Company conversations require the company ERP server. The offline edition cannot send, receive or synchronize messages. Open the cloud edition and sign in to use Discuss.</p></div>`;
if(typeof window.addEventListener==='function')window.addEventListener('resize',fitWorkspace);
if(typeof window.addEventListener==='function')window.addEventListener('erp-profile-updated',()=>{if(active())refresh(true);});
window.visualViewport?.addEventListener('resize',fitWorkspace);
const pollNow=()=>refresh(true).catch(()=>{});
if(typeof document.addEventListener==='function')document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollNow()});
/* Live signals: typing, receipts and who is online change only the lines they concern. */
let receiptTimer;
window.ERPLive?.on(e=>{
 if(e.type==='typing'){
  state.typing.set(e.gid,{name:e.name,until:Date.now()+5000});showStatus();setTimeout(showStatus,5100);
 }else if(e.type==='changed')state.typing.delete(e.gid);
 else if(e.type==='presence'){
  for(const g of state.groups)if(g.peer?.username===e.username){g.peer.online=e.online;g.peer.seen=e.online?'':new Date().toISOString();}
  if(state.data?.group?.peer?.username===e.username)Object.assign(state.data.group.peer,{online:e.online,seen:e.online?'':new Date().toISOString()});
  showStatus();
 }else if(e.type==='receipt'&&active()&&e.gid===state.selected&&!receiptTimer)receiptTimer=setTimeout(()=>{receiptTimer=null;if(!state.busy)loadMessages();},700);
});
function showStatus(){if(!active())return;renderList();const g=current();if(g&&state.data)renderHeader(g,state.data);}
if(typeof window.addEventListener==='function'){
 window.addEventListener('erp-outbox',()=>{if(active()&&current()&&state.data)renderTimeline(current(),state.data);});
 window.addEventListener('scroll',closePicker,{passive:true});
}
if(typeof document.addEventListener==='function'){
 document.addEventListener('keydown',e=>{if(e.key==='Escape')closePicker();});
 document.addEventListener('pointerdown',e=>{if(picker&&!picker.contains(e.target)&&!picker.anchor.contains(e.target))closePicker();});
}
/* True while the person is looking at this conversation, so no pop-up is needed. */
const viewing=gid=>active()&&state.selected===gid&&!document.hidden&&document.hasFocus()&&!!$d('#discTimeline',state.root)?.getClientRects().length;
window.ERPDiscuss={mount,leave,refresh:pollNow,open,viewing};
})();
