(()=>{
'use strict';
if(!window.addEventListener||!document.addEventListener)return;
const t=(en,ar)=>document.documentElement?.lang==='ar'?ar:en;
const defaults={sound:true,messages:true,calls:true,requests:true,desktop:false};
let prefs={...defaults},account='',audio,registration,push=false,error='',panel,opened=false;
const permission=()=>window.Notification?.permission||'unsupported';
const save=()=>{try{localStorage.setItem(account,JSON.stringify(prefs))}catch{error=t('Storage unavailable','تعذر حفظ الإعدادات')}};
async function unlock(){
 if(!account||!prefs.sound||audio?.state==='running')return;
 try{if(!audio||audio.state==='closed')audio=new AudioContext();await audio.resume()}catch{error=t('Sound unavailable','تعذر تشغيل الصوت')}
}
for(const event of ['pointerdown','keydown','touchend'])document.addEventListener(event,unlock,true);
function play(topic){
 if(!prefs.sound||!prefs[topic]||audio?.state!=='running')return;
 const ring=topic==='calls';
 [ring?480:620,ring?740:930].forEach((hz,i)=>{
  const osc=audio.createOscillator(),g=audio.createGain(),at=audio.currentTime+i*.16;
  osc.frequency.value=hz;g.gain.setValueAtTime(.07,at);g.gain.exponentialRampToValueAtTime(.0001,at+.3);
  osc.connect(g);g.connect(audio.destination);osc.start(at);osc.stop(at+.31);
 });
}
function openTopic(topic){
 if(topic==='requests')window.openRequests?.();
 else if(topic==='messages'||topic==='calls'){if(typeof go==='function')go('discuss');window.ERPDiscuss?.refresh?.()}
}
function emit(topic,body){
 if(!prefs[topic])return;
 play(topic);
 if(document.visibilityState==='visible'&&topic!=='calls'&&typeof toast==='function')toast(body);
 if(!prefs.desktop||permission()!=='granted'||push)return;
 const options={body,tag:'sumou-'+topic,data:topic,icon:'/login-assets/sumou-logo.png',silent:!prefs.sound};
 if(registration)registration.showNotification('Sumou ERP',options).catch(()=>{});
 else try{const n=new Notification('Sumou ERP',options);n.onclick=()=>{window.focus();openTopic(topic)}}catch{}
}
async function api(body){
 const res=await fetch('/api/alerts',{method:body?'POST':'GET',cache:'no-store',headers:{'Content-Type':'application/json','X-ERP':'1'},body:body?JSON.stringify(body):undefined});
 if(!res.ok)throw Error('HTTP '+res.status);
 return res.json();
}
async function sync(){
 push=false;error='';
 if(!prefs.desktop||permission()!=='granted'){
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
  push=(await api({...prefs,endpoint:sub.endpoint})).enabled;
 }catch(e){error=t('Background delivery unavailable. Keep this page open.','إشعارات الخلفية غير متاحة. أبقِ الصفحة مفتوحة.')+' '+e.message}
}
function status(){
 if(!panel?.open)return;
 const msg=permission()==='denied'?t('Allow notifications in browser site settings.','اسمح بالإشعارات من إعدادات الموقع في المتصفح.'):
 permission()==='unsupported'?t('Notifications unavailable in this browser','المتصفح لا يدعم إشعارات الجهاز'):
 push?t('Background notifications registered','تم تسجيل إشعارات الخلفية'):
 prefs.desktop?t('In-page notifications only','التنبيهات داخل الصفحة فقط'):t('Device alerts off','إشعارات الجهاز متوقفة');
 panel.querySelector('output').textContent=[msg,error,prefs.sound&&audio?.state!=='running'?t('Tap Test to enable audio','اضغط اختبار لتفعيل الصوت'):''].filter(Boolean).join(' · ');
}
function reflect(){
 document.querySelectorAll('[data-alert-settings],[data-do=sound]').forEach(b=>{
  b.textContent=prefs.sound?'🔔':'🔕';b.title=t('Notifications and sounds','الإشعارات والأصوات');b.setAttribute('aria-label',b.title);
 });
 window.TeamCalls?.redrawSound?.();
 status();
}
async function setSound(on){prefs.sound=on;save();if(on)await unlock();reflect()}
function settings(){
 if(panel?.open)return;
 panel=document.createElement('dialog');panel.id='erpAlerts';panel.dir=t('ltr','rtl');
 panel.innerHTML='<header><strong>'+t('Notifications & sounds','الإشعارات والأصوات')+'</strong><button aria-label="'+t('Close','إغلاق')+'">×</button></header>'+
 [['sound','In-app sound','الصوت داخل النظام'],['desktop','Device notifications','إشعارات الجهاز'],['messages','Messages','المحادثات'],['calls','Call alerts','تنبيهات المكالمات'],['requests','Requests and approvals','الطلبات والاعتمادات']].map(([k,en,ar])=>'<label>'+t(en,ar)+'<input type="checkbox" name="'+k+'" '+(prefs[k]?'checked':'')+'></label>').join('')+
 '<output role="status"></output><button id="erpAlertTest">'+t('Test alerts','اختبار التنبيهات')+'</button>';
 document.body.append(panel);panel.onclose=()=>panel.remove();panel.querySelector('button').onclick=()=>panel.close();
 panel.onchange=async e=>{
  const field=e.target;
  panel.querySelectorAll('input').forEach(i=>i.disabled=true);
  try{
   if(field.name==='desktop'&&field.checked&&(!window.Notification||await Notification.requestPermission()!=='granted'))field.checked=false;
   prefs[field.name]=field.checked;save();
   if(field.name==='sound')await setSound(field.checked);else await sync();
  }catch(e){field.checked=false;error=e.message}
  finally{panel.querySelectorAll('input').forEach(i=>i.disabled=false);reflect()}
 };
 panel.querySelector('#erpAlertTest').onclick=async()=>{
  await unlock();const msg=t('Test notification','إشعار تجريبي');
  if(prefs.sound)play('test');
  if(prefs.desktop&&permission()==='granted'){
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
  account=id;prefs={...defaults,test:true};
  try{Object.assign(prefs,JSON.parse(localStorage.getItem(account)||'{}'))}catch{}
  if(prefs.desktop)sync().then(status);
 }
 const button=document.createElement('button');button.type='button';button.dataset.alertSettings='';button.onclick=settings;bar.prepend(button);
 reflect();
 if(!opened){opened=true;const topic=new URLSearchParams(location.search).get('alert');if(topic)setTimeout(()=>openTopic(topic),1000)}
}
window.navigator?.serviceWorker?.addEventListener?.('message',({data})=>{
 if(!account)return;
 if(data?.type==='erp-open')openTopic(data.topic);
 if(data?.type==='erp-refresh')data.topic==='requests'?window.refreshRequests?.():window.ERPDiscuss?.refresh?.();
});
window.ERPAlerts={mount,emit,play,settings,setSound,get sound(){return prefs.sound},get push(){return push}};
})();
