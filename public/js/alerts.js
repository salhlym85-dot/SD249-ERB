(()=>{
'use strict';
if(!window.addEventListener||!document.addEventListener)return;
const N=window.ERPNotify;
const t=(en,ar)=>document.documentElement?.lang==='ar'?ar:en;
/* Employee settings live on the server and follow the person to every device. "desktop" (alerts from this browser
   while the ERP is closed) belongs to the device. The local copy covers the moment before the server answers. */
let prefs=N.normalize(null),desktop=false,dirty=false,account='',audio,registration,push=false,error='',panel,opened=false,saving=null,lastSound=0;
const permission=()=>window.Notification?.permission||'unsupported';
const store=()=>{try{localStorage.setItem(account,JSON.stringify({...prefs,desktop,dirty}))}catch{error=t('Storage unavailable','تعذر حفظ الإعدادات')}};
async function server(method,body){
 const r=await fetch('/api/discuss/prefs',{method,cache:'no-store',keepalive:method==='PATCH',headers:{'Content-Type':'application/json','X-ERP':'1'},body:body?JSON.stringify(body):undefined});
 if(!r.ok)throw Error('HTTP '+r.status);return r.json();
}
/* Saves the newest settings; a change made while saving is saved right after. */
async function save(){
 dirty=true;store();if(saving)return;const owner=account;
 try{while(dirty&&owner===account){dirty=false;saving=server('PATCH',{prefs});await saving;}error='';}
 catch{if(owner===account){dirty=true;error=t('Settings not saved yet. They will be saved when the connection returns.','لم تُحفظ الإعدادات بعد. ستُحفظ عند عودة الاتصال.');}}
 finally{saving=null;if(owner===account)store();status();}
}
async function load(){
 const owner=account;
 if(dirty)return save();
 try{const r=await server('GET');if(owner!==account||dirty||saving)return;if(r.stored)prefs=N.normalize(r.prefs);else return save();store();reflect();}catch{}
}
async function unlock(){
 if(!account||!prefs.sound||audio?.state==='running')return;
 try{if(!audio||audio.state==='closed')audio=new AudioContext();await audio.resume()}catch{error=t('Sound unavailable','تعذر تشغيل الصوت')}
}
for(const event of ['pointerdown','keydown','touchend'])document.addEventListener(event,unlock,true);
/* Each tone is a few short notes: [frequency, start, length, shape, strength]. No sound files are needed. */
const sounds={
 pop:[[420,0,.09,'sine',1],[760,.035,.1,'sine',.8]],
 soft:[[523,0,.28,'sine',.7],[659,.09,.32,'sine',.6]],
 chime:[[784,0,.3,'sine',.8],[1047,.12,.3,'sine',.8],[1319,.24,.42,'sine',.7]],
 bell:[[880,0,.7,'sine',.8],[1760,0,.45,'sine',.3]],
 knock:[[190,0,.07,'triangle',1.3],[170,.13,.08,'triangle',1.3]],
 classic:[[480,0,.4,'sine',1],[620,0,.4,'sine',.8],[480,.55,.4,'sine',1],[620,.55,.4,'sine',.8]],
 digital:[[988,0,.1,'square',.35],[1319,.12,.1,'square',.35],[988,.24,.1,'square',.35],[1319,.36,.2,'square',.35]],
 marimba:[[523,0,.22,'triangle',1],[659,.15,.22,'triangle',1],[784,.3,.22,'triangle',1],[1047,.45,.35,'triangle',1]],
 gentle:[[392,0,.6,'sine',.8],[494,.3,.6,'sine',.7],[587,.6,.8,'sine',.6]]
};
const names={pop:['Pop','فقاعة'],soft:['Soft','ناعمة'],chime:['Chime','رنين خفيف'],bell:['Bell','جرس'],knock:['Knock','طرقة'],classic:['Classic','كلاسيكية'],digital:['Digital','رقمية'],marimba:['Marimba','ماريمبا'],gentle:['Gentle','هادئة']};
function ring(tone){
 if(!prefs.sound||!prefs.volume||audio?.state!=='running')return;
 for(const [hz,from,length,shape,strength] of sounds[tone]||sounds.pop){
  const osc=audio.createOscillator(),g=audio.createGain(),at=audio.currentTime+from;
  osc.type=shape;osc.frequency.value=hz;g.gain.setValueAtTime(.0001,at);g.gain.exponentialRampToValueAtTime(Math.max(.0002,.16*strength*prefs.volume/100),at+.008);g.gain.exponentialRampToValueAtTime(.0001,at+length);
  osc.connect(g);g.connect(audio.destination);osc.start(at);osc.stop(at+length+.02);
 }
}
const toneOf={direct:'toneDirect',group:'toneGroup',mention:'toneMention',requests:'toneGroup'};
/* Rings for an incoming call; quiet during Do Not Disturb and quiet hours, while the call panel still shows. */
function ringtone(video){if(allows('calls'))ring(prefs[video?'toneVideo':'toneCall']);}
const allows=kind=>N.allows(prefs,kind);
/* With the ERP open in several tabs only the first tab to claim an alert plays it. */
async function first(mark){
 const take=()=>{try{const k=account+':heard',old=JSON.parse(localStorage.getItem(k)||'[]');if(old.includes(mark))return false;localStorage.setItem(k,JSON.stringify([...old,mark].slice(-40)));}catch{}return true;};
 return navigator.locks?.request?navigator.locks.request('sumou-alert',take):take();
}
async function message(kind,mark){
 if(!allows(kind)||!await first(mark))return;
 // Not over a call, and not several times in a row when many messages arrive.
 if(!window.TeamCalls?.busy&&Date.now()-lastSound>2000){lastSound=Date.now();ring(prefs[toneOf[kind]]);}
 if(document.hidden)device('messages',t('New message','رسالة جديدة'));
}
function openTopic(topic){
 if(topic==='requests')window.openRequests?.();
 else if(topic==='messages'||topic==='calls'){if(typeof go==='function')go('discuss');window.ERPDiscuss?.refresh?.()}
}
function device(topic,body){
 if(!desktop||permission()!=='granted'||push)return;
 const options={body,tag:'sumou-'+topic,data:topic,icon:'/login-assets/sumou-logo.png',silent:true};
 if(registration)registration.showNotification('Sumou ERP',options).catch(()=>{});
 else try{const n=new Notification('Sumou ERP',options);n.onclick=()=>{window.focus();openTopic(topic)}}catch{}
}
/* Requests and incoming calls. */
function emit(topic,body,video=false){
 if(!allows(topic))return;
 if(topic==='calls')ringtone(video);else ring(prefs[toneOf[topic]]||prefs.toneGroup);
 if(document.visibilityState==='visible'&&topic!=='calls'&&typeof toast==='function')toast(body);
 device(topic,body);
}
async function api(body){
 const res=await fetch('/api/alerts',{method:body?'POST':'GET',cache:'no-store',headers:{'Content-Type':'application/json','X-ERP':'1'},body:body?JSON.stringify(body):undefined});
 if(!res.ok)throw Error('HTTP '+res.status);
 return res.json();
}
async function sync(){
 push=false;error='';
 if(!desktop||permission()!=='granted'){
  if(registration)await api({disable:true}).catch(()=>{});
  return;
 }
 try{
  if(!navigator.serviceWorker)throw Error('Service worker');
  await navigator.serviceWorker.register('/alerts-sw.js');
  registration=await navigator.serviceWorker.ready;
  const {publicKey}=await api();
  let sub=await registration.pushManager.getSubscription();
  if(!sub)sub=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicKey});
  // The server applies the person's own settings at the moment it sends an alert.
  push=(await api({messages:true,calls:true,requests:true,endpoint:sub.endpoint})).enabled;
 }catch(e){error=t('Background delivery unavailable. Keep this page open.','إشعارات الخلفية غير متاحة. أبقِ الصفحة مفتوحة.')+' '+e.message}
}
function status(){
 if(!panel?.open)return;
 const msg=permission()==='denied'?t('Allow notifications in browser site settings.','اسمح بالإشعارات من إعدادات الموقع في المتصفح.'):
 permission()==='unsupported'?t('Notifications unavailable in this browser','المتصفح لا يدعم إشعارات الجهاز'):
 push?t('Background notifications registered','تم تسجيل إشعارات الخلفية'):
 desktop?t('In-page notifications only','التنبيهات داخل الصفحة فقط'):t('Device alerts off','إشعارات الجهاز متوقفة');
 const quiet=N.silent(prefs)?t('Alerts are silent now','التنبيهات صامتة الآن'):prefs.muteUntil>Date.now()?t('Messages are muted until ','الرسائل مكتومة حتى ')+new Date(prefs.muteUntil).toLocaleString(window.ERPText?.locale||undefined,{weekday:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Riyadh'}):'';
 panel.querySelector('output').textContent=[quiet,msg,error,prefs.sound&&audio?.state!=='running'?t('Tap Test to enable audio','اضغط اختبار لتفعيل الصوت'):''].filter(Boolean).join(' · ');
}
function reflect(){
 document.querySelectorAll('[data-alert-settings],[data-do=sound]').forEach(b=>{
  b.textContent=!prefs.sound?'🔕':N.silent(prefs)||prefs.muteUntil>Date.now()?'🌙':'🔔';b.title=t('Notifications and sounds','الإشعارات والأصوات');b.setAttribute('aria-label',b.title);
 });
 window.TeamCalls?.redrawSound?.();
 status();
}
async function setSound(on){prefs.sound=on;save();if(on)await unlock();reflect()}
/* Tomorrow at 7:00, Riyadh time. */
const morning=()=>{const d=new Date(Date.now()+3*3600e3);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()+1,4);};
function settings(){
 if(panel?.open)return;
 panel=document.createElement('dialog');panel.id='erpAlerts';panel.dir=t('ltr','rtl');
 const check=(k,en,ar,on=prefs[k])=>'<label>'+t(en,ar)+'<input type="checkbox" name="'+k+'" '+(on?'checked':'')+'></label>';
 const pick=(k,en,ar,list)=>'<div class="erp-alert-row"><label>'+t(en,ar)+'<select name="'+k+'">'+list.map(x=>'<option value="'+x+'" '+(prefs[k]===x?'selected':'')+'>'+t(...names[x])+'</option>').join('')+'</select></label><button type="button" data-play="'+k+'" aria-label="'+t('Play','تشغيل')+': '+t(en,ar)+'" title="'+t('Play','تشغيل')+'">▶</button></div>';
 const part=(en,ar,html)=>'<fieldset><legend>'+t(en,ar)+'</legend>'+html+'</fieldset>';
 panel.innerHTML='<header><strong>'+t('Notifications & sounds','الإشعارات والأصوات')+'</strong><button type="button" data-close aria-label="'+t('Close','إغلاق')+'">×</button></header><output role="status"></output>'+
 part('Quiet time','أوقات الهدوء',
  check('dnd','Do Not Disturb (messages and calls)','عدم الإزعاج (الرسائل والمكالمات)')+
  '<label>'+t('Mute messages','كتم الرسائل')+'<select name="mute"><option value="">'+(prefs.muteUntil>Date.now()?t('Keep muted','إبقاء الكتم'):t('Not muted','غير مكتومة'))+'</option>'+(prefs.muteUntil>Date.now()?'<option value="0">'+t('Unmute now','إلغاء الكتم الآن')+'</option>':'')+'<option value="60">'+t('For 1 hour','لمدة ساعة')+'</option><option value="480">'+t('For 8 hours','لمدة 8 ساعات')+'</option><option value="morning">'+t('Until tomorrow 7:00','حتى الغد 7:00')+'</option></select></label>'+
  check('quiet','Quiet hours every day','ساعات هدوء يومية')+
  '<div class="erp-alert-times"><label>'+t('From','من')+'<input type="time" name="quietFrom" value="'+prefs.quietFrom+'"></label><label>'+t('To','إلى')+'<input type="time" name="quietTo" value="'+prefs.quietTo+'"></label></div>')+
 part('Alert me about','نبهني عن',check('direct','Private messages','الرسائل الخاصة')+check('group','Group messages','رسائل المجموعات')+check('mention','When someone mentions me','عند الإشارة إليّ')+check('calls','Calls','المكالمات')+check('requests','Requests and approvals','الطلبات والاعتمادات'))+
 part('Message pop-ups','نوافذ الرسائل',check('popup','Show new messages on every screen','إظهار الرسائل الجديدة في كل الشاشات')+
  '<label>'+t('Close after','تُغلق بعد')+'<select name="popupSeconds">'+N.seconds.map(n=>'<option value="'+n+'" '+(prefs.popupSeconds===n?'selected':'')+'>'+n+' '+t('seconds','ثانية')+'</option>').join('')+'</select></label>'+
  check('privacy','Privacy: hide the message text','الخصوصية: إخفاء نص الرسالة'))+
 part('Sound','الصوت',check('sound','Play sounds','تشغيل الأصوات')+'<label>'+t('Volume','مستوى الصوت')+'<input type="range" name="volume" min="0" max="100" step="5" value="'+prefs.volume+'"></label>'+
  pick('toneDirect','Private message','رسالة خاصة',N.tones)+pick('toneGroup','Group message','رسالة مجموعة',N.tones)+pick('toneMention','Mention','إشارة',N.tones)+pick('toneCall','Voice call','مكالمة صوتية',N.ringtones)+pick('toneVideo','Video call','مكالمة فيديو',N.ringtones))+
 part('This device and my status','هذا الجهاز وحالتي',check('desktop','Device notifications when the ERP is not in front','إشعارات الجهاز عندما لا يكون النظام في الواجهة',desktop)+check('hideOnline','Hide my online status','إخفاء حالة اتصالي'))+
 '<footer><button type="button" id="erpAlertTest">'+t('Test alerts','اختبار التنبيهات')+'</button></footer>';
 document.body.append(panel);panel.onclose=()=>panel.remove();panel.querySelector('[data-close]').onclick=()=>panel.close();
 panel.onclick=async e=>{
  const b=e.target.closest('[data-play]');if(!b)return;
  await unlock();if(!prefs.sound)return status();ring(prefs[b.dataset.play]);
 };
 panel.onchange=async e=>{
  const field=e.target,k=field.name;
  if(k==='desktop'){
   panel.querySelectorAll('input').forEach(i=>i.disabled=true);
   try{
    if(field.checked&&(!window.Notification||await Notification.requestPermission()!=='granted'))field.checked=false;
    desktop=field.checked;store();await sync();
   }catch(err){field.checked=false;error=err.message}
   finally{panel.querySelectorAll('input').forEach(i=>i.disabled=false);reflect()}
   return;
  }
  if(k==='mute'){if(field.value==='')return;prefs.muteUntil=field.value==='morning'?morning():Number(field.value)?Date.now()+Number(field.value)*60000:0;}
  else{
   const v=field.type==='checkbox'?field.checked:['volume','popupSeconds'].includes(k)?Number(field.value):field.value;
   if(N.problems({[k]:v}).length){field.value=prefs[k];return;}
   prefs[k]=v;
  }
  if(k==='sound'&&prefs.sound)await unlock();
  if(k==='volume'){await unlock();ring(prefs.toneDirect);}
  if(k.startsWith('tone')){await unlock();ring(prefs[k]);}
  save();reflect();
 };
 panel.querySelector('#erpAlertTest').onclick=async()=>{
  await unlock();const msg=t('Test notification','إشعار تجريبي');
  ring(prefs.toneDirect);
  if(desktop&&permission()==='granted'){
   try{if(push){
    const result=await api({test:true});
    error=result.accepted?t('Push provider accepted the test. Check your device.','قبل مزود الإشعارات الاختبار. تحقق من وصوله لجهازك.'):t('Push test failed. Re-enable device alerts.','فشل الاختبار. أعد تفعيل إشعارات الجهاز.');
   }else if(registration)await registration.showNotification('Sumou ERP',{body:msg,tag:'erp-test'});else new Notification('Sumou ERP',{body:msg})}catch(e){error=e.message}
  }
  status();if(typeof toast==='function')toast(msg);
 };
 panel.showModal();status();
}
function mount(user,bar){
 const id='sumou:alerts:'+user.username.toLowerCase();
 if(account!==id){
  account=id;prefs=N.normalize(null);desktop=dirty=false;
  try{
   const old=JSON.parse(localStorage.getItem(account)||'null');
   // The earlier single "messages" switch covered private and group messages.
   if(old){prefs=N.normalize({...(old.messages===false?{direct:false,group:false,mention:false}:{}),...old});desktop=old.desktop===true;dirty=old.dirty===true;}
  }catch{}
  load();
  if(desktop)sync().then(status);
 }
 const button=document.createElement('button');button.type='button';button.dataset.alertSettings='';button.onclick=settings;bar.prepend(button);
 reflect();
 if(!opened){opened=true;const topic=new URLSearchParams(location.search).get('alert');if(topic)setTimeout(()=>openTopic(topic),1000)}
}
window.addEventListener('online',()=>{if(account&&dirty)save()});
window.addEventListener('erp-session-end',()=>{panel?.close();account='';});
window.navigator?.serviceWorker?.addEventListener?.('message',({data})=>{
 if(!account)return;
 if(data?.type==='erp-open')openTopic(data.topic);
 if(data?.type==='erp-refresh')data.topic==='requests'?window.refreshRequests?.():window.ERPDiscuss?.refresh?.();
});
window.ERPAlerts={mount,emit,message,ringtone,allows,settings,setSound,test:()=>ring(prefs.toneDirect),get prefs(){return prefs},get sound(){return prefs.sound},get push(){return push}};
})();
