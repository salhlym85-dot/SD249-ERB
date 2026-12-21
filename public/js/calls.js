(()=>{
 'use strict';
 if(typeof window.addEventListener!=='function')return;
const t=(a,b)=>document.documentElement.lang==='ar'?b:a;
let live,last,checking=false;
const icons={
 voice:'M5 3H3v3c0 8 7 15 15 15h3v-5l-5-2-2 2c-3-1-5-3-6-6l2-2-2-5Z',
 video:'M3 5h12v14H3z M15 10l6-4v12l-6-4',
 bell:'M5 10a7 7 0 0 1 14 0v5l2 3H3l2-3z M10 21h4',
 silent:'M3 3l18 18 M6 7l-1 8-2 3h14 M10 21h4 M10 3a7 7 0 0 1 9 7v4'
};
function control(key,title,fn){
 const b=document.createElement('button');b.type='button';b.className='team-control';b.dataset.team=key;
 b.title=title;b.setAttribute('aria-label',title);b.onclick=fn;
 b.innerHTML='<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[key]+'"/></svg>';return b;
}
function tone(){window.ERPAlerts?.play('calls')}
function soundButton(){
 const target=document.querySelector('.disc-sidebar-head h2');if(!target||target.querySelector('[data-team]'))return;
 const on=!!window.ERPAlerts?.sound;
 const b=control(on?'bell':'silent',on?t('Mute alerts','كتم الإشعارات'):t('Enable sounds','تفعيل الصوت'),async()=>{
  await window.ERPAlerts?.setSound(!on);
  if(!on)window.ERPAlerts?.play('test');
 });
 b.setAttribute('aria-pressed',String(on));target.append(b);
}
function redrawSound(){
 document.querySelector('.disc-sidebar-head h2 [data-team]')?.remove();soundButton();
}
function header(g){
 const bar=document.querySelector('#discHeader .disc-header-actions');
 if(!bar||g.kind!=='direct'||g.peer?.unavailable||!g.permissions.write||g.archived)return;
 bar.prepend(control('voice',t('Voice call','مكالمة صوتية'),()=>start(g,false)),control('video',t('Video call','مكالمة فيديو'),()=>start(g,true)));
}
async function signal(action,data={}){
 const res=await fetch('/api/discuss/call',{method:'POST',keepalive:action==='end',headers:{'Content-Type':'application/json','X-ERP':'1'},body:JSON.stringify({action,...data})});
 const body=await res.json();if(!res.ok)throw Object.assign(Error(body.error||res.status),{code:res.status});return body.call;
}
function stop(notify=true){
 const c=live;if(!c)return;live=null;
 clearInterval(c.timer);clearInterval(c.ringer);clearTimeout(c.deadline);
 for(const video of [c.remote,c.local]){video.pause();video.srcObject=null}
 c.stream?.getTracks().forEach(track=>track.stop());c.pc?.close();c.box.remove();
 if(notify&&c.id)signal('end',{id:c.id}).catch(()=>{});
}
function failed(c,e){
 if(live!==c)return;
 stop(e.code!==409);toast(e.name==='NotAllowedError'?t('Allow microphone or camera access','اسمح باستخدام الميكروفون أو الكاميرا'):e.message,true);
}
function panel(info){
 const c=live={...info},box=c.box=document.createElement('aside');
 box.className='team-call';box.setAttribute('role','dialog');box.setAttribute('aria-label',info.name);
 box.innerHTML='<strong></strong><p aria-live="polite"></p><div><video autoplay playsinline></video><video autoplay muted playsinline></video></div><footer></footer>';
 document.body.append(box);box.querySelector('strong').textContent=info.name;
 c.status=box.querySelector('p');c.status.textContent=info.incoming?(info.video?t('Incoming video call','مكالمة فيديو واردة'):t('Incoming voice call','مكالمة صوتية واردة')):t('Calling…','جارٍ الاتصال…');
 const [remote,local]=box.querySelectorAll('video');c.remote=remote;c.local=local;remote.parentElement.hidden=!c.video;
 c.add=(title,fn)=>{const b=document.createElement('button');b.textContent=title;b.onclick=fn;box.querySelector('footer').prepend(b);return b};
 const hang=c.add(info.incoming?t('Decline','رفض'):t('End','إنهاء'),()=>stop());hang.className='team-end';
 if(info.incoming){
  window.ERPAlerts?.emit('calls',info.video?t('Incoming video call','مكالمة فيديو واردة'):t('Incoming voice call','مكالمة صوتية واردة'));c.ringer=setInterval(()=>tone(true),3500);
  const accept=c.add(t('Answer','رد'),()=>{accept.remove();hang.textContent=t("End","إنهاء");clearInterval(c.ringer);c.status.textContent=t('Connecting…','جارٍ الاتصال…');connect(c).catch(e=>failed(c,e))});
 }
 c.deadline=setTimeout(()=>failed(c,Error(t('Call timed out','انتهت مهلة الاتصال'))),73000);
 c.timer=setInterval(()=>poll(c),3000);return c;
}
async function devices(c,problem){
 if(c!==live)return;
 const list=await navigator.mediaDevices.enumerateDevices?.().catch(()=>[])||[];
 if(c!==live)return;
 const mics=list.filter(d=>d.kind==='audioinput'),cams=list.filter(d=>d.kind==='videoinput');
 const reason=problem.name==='NotAllowedError'?t('Allow microphone and camera access in site and device settings.','اسمح بالميكروفون والكاميرا في إعدادات الموقع والجهاز.'):
 problem.name==='NotReadableError'?t('Close other apps using your microphone or camera.','أغلق التطبيقات التي تستخدم الميكروفون أو الكاميرا.'):
 !mics.length?t('No microphone detected. Connect one or join to listen.','لم يتم اكتشاف ميكروفون. وصّل ميكروفونًا أو انضم للاستماع.'):
 c.video&&!cams.length?t('No camera detected. You can continue with audio.','لم يتم اكتشاف كاميرا. يمكنك المتابعة بالصوت.'):
 t('Device unavailable. Choose another input or reconnect it.','الجهاز غير متاح. اختر جهازًا آخر أو أعد توصيله.');
 c.status.textContent=reason;
 const panel=document.createElement('div');panel.className='call-device-options';c.box.querySelector('footer').before(panel);
 const select=(name,items)=>{
  const label=document.createElement('label'),picker=document.createElement('select');
  label.textContent=name;picker.add(new Option(t('System default','الجهاز الافتراضي'),''));
  items.filter(d=>d.deviceId).forEach((d,i)=>picker.add(new Option(d.label||name+' '+(i+1),d.deviceId)));
  label.append(picker);panel.append(label);return picker;
 };
 const mic=select(t('Microphone','الميكروفون'),mics),cam=c.video?select(t('Camera','الكاميرا'),cams):null;
 const add=(text,mode)=>{
  const b=document.createElement('button');b.textContent=text;b.type='button';b.dataset.mode=mode;
  b.onclick=()=>{panel.remove();c.status.textContent=t('Connecting…','جارٍ الاتصال…');connect(c,mode,mic.value,cam?.value).catch(e=>failed(c,e))};
  panel.append(b);
 };
 add(t('Retry','إعادة المحاولة'),'retry');
 if(c.video)add(t('Audio only','صوت فقط'),'audio');
 if(c.video&&cams.length)add(t('Camera without microphone','كاميرا بدون ميكروفون'),'camera');
 add(t('Listen only','استماع فقط'),'listen');
}
async function connect(c,mode='retry',mic='',cam=''){
 if(!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection)throw Error(t('Use a browser with HTTPS and WebRTC','يتطلب الاتصال متصفحًا يدعم HTTPS وWebRTC'));
 let stream;
 try{
  stream=mode==='listen'?new MediaStream():await navigator.mediaDevices.getUserMedia({
   audio:mode==='camera'?false:{
    echoCancellation:{ideal:true},noiseSuppression:{ideal:true},autoGainControl:{ideal:true},channelCount:{ideal:1},
    ...(mic?{deviceId:{exact:mic}}:{})
   },
   video:c.video&&mode!=='audio'?(cam?{deviceId:{exact:cam}}:{width:{ideal:640},facingMode:'user'}):false
  });
 }catch(e){
  if(['NotFoundError','DevicesNotFoundError','NotAllowedError','NotReadableError','OverconstrainedError','AbortError'].includes(e.name))return devices(c,e);
  throw e;
 }
 if(!c.incoming&&mode==='audio'){c.video=false;c.remote.parentElement.hidden=true}
 if(live!==c){stream.getTracks().forEach(x=>x.stop());return}
 c.stream=stream;
 c.local.muted=true;c.local.volume=0;
 if(stream.getVideoTracks().length)c.local.srcObject=new MediaStream(stream.getVideoTracks());
 for(const track of stream.getAudioTracks())if('contentHint' in track)track.contentHint='speech';
 let iceServers=window.SUMOU_ICE_SERVERS;
 if(!iceServers){
  iceServers=[{urls:'stun:stun.cloudflare.com:3478'}];
  try{
   const r=await fetch('/api/call-config',{cache:'no-store',headers:{'X-ERP':'1'}});
   if(r.ok){const config=await r.json();if(config.iceServers?.length)iceServers=config.iceServers}
  }catch{}
 }
 if(live!==c)return;
 const pc=c.pc=new RTCPeerConnection({iceServers});
 if(!c.incoming){
  if(!stream.getAudioTracks().length)pc.addTransceiver('audio',{direction:'recvonly'});
  if(c.video&&!stream.getVideoTracks().length)pc.addTransceiver('video',{direction:'recvonly'});
 }
 stream.getTracks().forEach(track=>{
  pc.addTrack(track,stream);
  const title=track.kind==='audio'?t('Mic','الميكروفون'):t('Camera','الكاميرا');
  const b=c.add(title,()=>{track.enabled=!track.enabled;b.setAttribute('aria-pressed',String(track.enabled));b.textContent=title+(track.enabled?'':' ×')});b.setAttribute('aria-pressed','true');
 });
 const incoming=new MediaStream();
 pc.ontrack=({track})=>{
  if(live!==c)return;
  for(const prior of incoming.getTracks())if(prior.kind===track.kind)incoming.removeTrack(prior);
  incoming.addTrack(track);
  if(c.remote.srcObject)return;
  c.remote.srcObject=incoming;
  c.remote.play().catch(()=>{
   if(live!==c||!c.remote.paused)return;
   const play=c.add(t('Play','تشغيل'),async()=>{try{await c.remote.play();play.remove()}catch(err){toast(err.message,true)}});
  });
 };
 pc.onconnectionstatechange=()=>{
  if(live!==c)return;
  if(pc.connectionState==='connected'){clearTimeout(c.deadline);c.status.textContent=t('Connected','متصل');c.box.dataset.connected='true'}
  if(pc.connectionState==='failed')failed(c,Error(t('Network cannot establish this call','تعذر الاتصال عبر هذه الشبكة')));
 };
 if(c.incoming)await pc.setRemoteDescription({type:'offer',sdp:c.sdp});
 await pc.setLocalDescription(c.incoming?await pc.createAnswer():await pc.createOffer());
 if(pc.iceGatheringState!=='complete')await new Promise(resolve=>{
  const done=()=>{clearTimeout(timer);pc.onicegatheringstatechange=null;resolve()};
  const timer=setTimeout(done,7000);
  pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete')done()};
 });
 if(live!==c)return;
 const result=await signal(c.incoming?'answer':'offer',{id:c.id,gid:c.gid,video:c.video,sdp:pc.localDescription.sdp});
 if(!c.incoming){c.id=result.id;if(live!==c)await signal('end',{id:c.id})}
}
function start(g,video){
 if(live)return;
 const c=panel({gid:g.id,name:g.title,video});connect(c).catch(e=>failed(c,e));
}
async function poll(c){
 if(checking||!c.id||live!==c)return;
 checking=true;
 try{
 const r=await signal('poll',{id:c.id});if(live!==c)return;
 if(!r||r.id!==c.id||c.incoming&&r.answered&&!c.pc)return stop(false);
 if(!c.incoming&&r.sdp&&!c.pc.remoteDescription)await c.pc.setRemoteDescription({type:'answer',sdp:r.sdp});
 }catch(e){failed(c,e)}finally{checking=false}
}
function update({groups,call}){
 const me=ERPCloud.state.user?.username?.toLowerCase();
 if(last&&groups.some(g=>g.unread&&g.last>(last.get(g.id)||0)&&g.lastMessage?.author!==me))window.ERPAlerts?.emit('messages',t('New message','رسالة جديدة'));
 last=new Map(groups.map(g=>[g.id,g.last]));
 if(!live&&call?.incoming&&!call.answered)panel(call);
}
window.addEventListener('offline',()=>stop(false));
window.addEventListener('pagehide',()=>stop());
document.addEventListener('click',e=>{if(e.target.closest?.('#clOut'))stop()},true);
window.TeamCalls={header,soundButton,redrawSound,stop,update};
})();
