'use strict';
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>event.waitUntil((async()=>{
 const r=await fetch('/api/alerts',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-ERP':'1'},body:'{"events":true}'});
 if(!r.ok)return;
 const {topics}=await r.json();
 const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 const ar=self.navigator.language.startsWith('ar');
 for(const topic of topics){
  const text={test:ar?'اختبار إشعارات الخادم':'Server push test',messages:ar?'رسالة جديدة':'New message',calls:ar?'مكالمة واردة':'Incoming call',requests:ar?'تحديث على الطلبات':'Request update'}[topic];
  if(!text)continue;
  await self.registration.showNotification('Sumou ERP',{body:text,icon:'/login-assets/sumou-logo.png',tag:'sumou-'+topic,data:topic,renotify:true});
  for(const w of windows)w.postMessage({type:'erp-refresh',topic});
 }
})()));
self.addEventListener('notificationclick',e=>{
 e.notification.close();
 const topic=e.notification.data;
 e.waitUntil((async()=>{
  const list=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const w=list.find(c=>new URL(c.url).pathname==='/');
  if(w){await w.focus();w.postMessage({type:'erp-open',topic});return}
  await self.clients.openWindow('/?alert='+encodeURIComponent(topic));
 })());
});
