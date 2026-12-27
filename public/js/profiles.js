/* Shared, authenticated employee profiles and original outline icons. */
(function(){
'use strict';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={
 message:'<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H5l-2 2v-8.5A8.5 8.5 0 0 1 11.5 5H13a8 8 0 0 1 8 6.5Z"/><path d="M7.5 12h9M7.5 15h6"/>',
 users:'<path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M21 21v-2a4 4 0 0 0-3-3.9M16 4a4 4 0 0 1 0 8"/><circle cx="9.5" cy="8" r="4"/>',
 user:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 phone:'<path d="M22 16.9v3a2 2 0 0 1-2.2 2A18 18 0 0 1 3.1 5.2 2 2 0 0 1 5.1 3h3a2 2 0 0 1 2 1.7l.4 2.7a2 2 0 0 1-.6 2.1l-1.3 1.3a14 14 0 0 0 5.6 5.6l1.3-1.3a2 2 0 0 1 2.1-.6l2.7.4a2 2 0 0 1 1.7 2Z"/>',
 mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
 search:'<circle cx="10.8" cy="10.8" r="6.5"/><path d="m16 16 4 4"/>',
 camera:'<path d="M4 7h4l2-3h4l2 3h4a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="4"/>',
 edit:'<path d="m13.5 6.5 4 4M4 20l4.5-1 12-12a2.8 2.8 0 0 0-4-4l-12 12L4 20Z"/>',
 close:'<path d="m6 6 12 12M18 6 6 18"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
 settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2"/>',
 refresh:'<path d="M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6M4 14a8 8 0 0 0 14 4l3-3m0 6v-6h-6"/>',
 arrow:'<path d="m15 5-7 7 7 7"/>',
 send:'<path d="m3 3 19 9-19 9 4-9-4-9Zm4 9h15"/>',
 attachment:'<path d="m9 14 6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l9-9a6 6 0 0 1 8 8l-8 8"/>',
 reply:'<path d="m9 5-7 7 7 7M2 12h12a7 7 0 0 1 7 7"/>',
 pin:'<path d="m16 3 5 5-4 2-2 5-3 1-4-4 1-3 5-2 2-4ZM10 14l-7 7"/>',
 trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6m4-6v6"/>',
 download:'<path d="M12 3v12m-4-4 4 4 4-4M4 17v4h16v-4"/>',
 file:'<path d="M5 3h10l4 4v14H5V3Zm10 0v5h4M8 12h8m-8 4h8"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4"/>',
 smile:'<circle cx="12" cy="12" r="9"/><path d="M8 14.5a5 5 0 0 0 8 0M9 9.5v.1m6-.1v.1"/>',
 forward:'<path d="m15 5 7 7-7 7M22 12H10a7 7 0 0 0-7 7"/>',
 bookmark:'<path d="M6 3h12v18l-6-4.5L6 21V3Z"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8v.1"/>'
};
const icon=(name,cls='')=>'<svg class="erp-icon '+esc(cls)+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[name]||paths.user)+'</svg>';
const initials=name=>String(name||'?').trim().split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]||'').join('').toUpperCase();
const profileCache=new Map(),avatarCache=new Map();
let dialog=null;
const t=(en,ar)=>document.documentElement.lang==='ar'?ar:en;
async function call(path,method='GET',body){
 const r=await fetch('api/discuss/'+path,{method,credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-ERP':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let b;try{b=await r.json()}catch{b={};}if(!r.ok)throw Error(b.error||'Profile service unavailable');return b;
}
function remember(p){if(p?.username)profileCache.set(String(p.username).toLowerCase(),p);return p;}
async function profile(username){return remember((await call('profile/'+encodeURIComponent(username))).profile);}
async function people(){const result=(await call('people')).people;result.forEach(remember);return result;}
function avatar(p,cls=''){
 const id=String(p?.username||'').toLowerCase(),cached=profileCache.get(id),v=p?.avatarVersion??cached?.avatarVersion??'',name=p?.name||cached?.name||id||'User';
 return '<span class="erp-avatar '+esc(cls)+'" data-avatar-user="'+esc(id)+'" data-avatar-version="'+esc(v)+'" title="'+esc(name)+'"><span class="erp-avatar-fallback">'+esc(initials(name))+'</span><img alt="" hidden></span>';
}
function avatarData(username,version){
 const k=username+':'+version;
 if(!version)return Promise.resolve('');
 if(!avatarCache.has(k)){
  const work=call('avatar/'+encodeURIComponent(username)).then(a=>a.version===version&&['image/jpeg','image/png','image/webp'].includes(a.type)&&/^[A-Za-z0-9+/]+=*$/.test(a.data)?'data:'+a.type+';base64,'+a.data:'').catch(()=>{avatarCache.delete(k);return '';});
  avatarCache.set(k,work);
 }
 return avatarCache.get(k);
}
function hydrate(root=document){
 if(typeof root.querySelectorAll!=='function')return;
 const nodes=[...root.querySelectorAll('[data-avatar-user][data-avatar-version]')];
 if(root.matches?.('[data-avatar-user][data-avatar-version]'))nodes.push(root);
 for(const item of nodes){
  const version=item.dataset.avatarVersion,id=item.dataset.avatarUser,img=item.querySelector('img');
  if(!version||!id||!img||item.dataset.avatarLoading===version)continue;
  item.dataset.avatarLoading=version;
  avatarData(id,version).then(src=>{
   if(!item.isConnected||item.dataset.avatarVersion!==version)return;
   if(!src){delete item.dataset.avatarLoading;return;}
   img.onload=()=>{if(item.dataset.avatarVersion===version){img.hidden=false;item.querySelector('.erp-avatar-fallback').hidden=true;}};
   img.onerror=()=>{img.hidden=true;item.querySelector('.erp-avatar-fallback').hidden=false;};
   img.src=src;
  });
 }
}
function close(){if(dialog){const d=dialog;dialog=null;d.close();d.remove();}}
async function photo(file){
 if(!file||file.size>12*1024*1024||!/\.(png|jpe?g|webp)$/i.test(file.name))throw Error('Choose a PNG, JPEG or WEBP image up to 12 MiB.');
 const img=await createImageBitmap(file);
 try{
  if(!img.width||!img.height||img.width*img.height>25000000)throw Error('Image dimensions are too large.');
  const edge=Math.min(img.width,img.height),canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,256,256);ctx.drawImage(img,(img.width-edge)/2,(img.height-edge)/2,edge,edge,0,0,256,256);
  let uri=canvas.toDataURL('image/jpeg',.85);if(uri.length>174000)uri=canvas.toDataURL('image/jpeg',.62);
  if(uri.length>174000)throw Error('Profile picture exceeds the allowed size.');
  return {type:'image/jpeg',data:uri.split(',')[1],uri};
 }finally{img.close();}
}
async function show(username,opts={}){
 let p;try{p=await profile(username);}catch(e){if(opts.onError)opts.onError(e.message);else alert(e.message);return;}
 close();
 const d=document.createElement('dialog');d.className='erp-profile-dialog';dialog=d;document.body.appendChild(d);
 let editing=!!opts.edit&&p.editable,changedPhoto=undefined;
 function paint(){
  d.innerHTML='<div class="erp-profile-head"><div><span class="erp-profile-kicker">SUMOU · '+t('PEOPLE','المستخدمون')+'</span><h2>'+t(editing?'Edit profile':'User profile',editing?'تعديل الملف الشخصي':'الملف الشخصي')+'</h2></div><button type="button" class="erp-profile-ghost erp-profile-close" data-p-action="close" aria-label="'+t('Close','إغلاق')+'">'+icon('close')+'</button></div>'+
  '<div class="erp-profile-body"><div class="erp-profile-hero">'+avatar(p,'erp-profile-photo')+'<div class="erp-profile-ident"><h3 dir="auto">'+esc(p.name)+'</h3><p>@'+esc(p.username)+'</p><span class="erp-profile-tag">'+icon('lock')+t('Internal ERP account','حساب داخلي')+'</span></div></div>'+
  (editing?'<form id="erpProfileForm"><div class="erp-profile-image-tools"><label class="erp-profile-upload">'+icon('camera')+t('Change photo','تغيير الصورة')+'<input type="file" accept=".png,.jpg,.jpeg,.webp" id="erpProfilePhoto"></label><button type="button" class="erp-profile-ghost" data-p-action="remove">'+icon('trash')+t('Remove photo','إزالة الصورة')+'</button></div><div class="erp-profile-fields">'+(p.canEditIdentity?'<label>'+t('National ID / Iqama','رقم الهوية أو الإقامة')+'<input name="identityNumber" dir="ltr" inputmode="numeric" maxlength="10" pattern="[12][0-9]{9}" value="'+esc(p.identityNumber)+'"></label>':'')+'<label>'+icon('phone')+t('Phone number','رقم الهاتف')+'<input type="tel" name="phone" maxlength="35" dir="ltr" placeholder="+966 5X XXX XXXX" value="'+esc(p.phone)+'"></label><label>'+icon('mail')+t('Email address','البريد الإلكتروني')+'<input type="email" name="email" maxlength="254" dir="ltr" placeholder="name@company.com" value="'+esc(p.email)+'"></label></div><p class="erp-profile-muted">'+t('Contact information is visible to signed-in company users. Your photo is cropped and optimized automatically.','بيانات الاتصال متاحة لمستخدمي الشركة المسجلين. يتم قص الصورة وضغطها تلقائيًا.')+'</p><div class="erp-profile-error" role="alert" hidden></div><div class="erp-profile-footer"><button type="button" class="erp-profile-ghost" data-p-action="close">'+t('Cancel','إلغاء')+'</button><button type="submit" class="erp-profile-primary">'+icon('check')+t('Save profile','حفظ الملف')+'</button></div></form>':
  '<div class="erp-profile-contacts">'+(p.identityNumber?'<div><span><small>'+t('National ID / Iqama','رقم الهوية أو الإقامة')+'</small><strong dir="ltr">'+esc(p.identityNumber)+'</strong></span></div>':'')+'<div>'+icon('phone')+'<span><small>'+t('Phone','الهاتف')+'</small><strong dir="ltr">'+esc(p.phone||t('Not provided','غير محدد'))+'</strong></span></div><div>'+icon('mail')+'<span><small>'+t('Email','البريد الإلكتروني')+'</small><strong dir="ltr">'+esc(p.email||t('Not provided','غير محدد'))+'</strong></span></div></div><div class="erp-profile-footer">'+(p.editable?'<button type="button" class="erp-profile-ghost" data-p-action="edit">'+icon('edit')+t('Edit profile','تعديل الملف')+'</button>':'')+(opts.onMessage?'<button type="button" class="erp-profile-primary" data-p-action="message">'+icon('message')+t('Message','مراسلة')+'</button>':'<button type="button" class="erp-profile-primary" data-p-action="close">'+t('Close','إغلاق')+'</button>')+'</div>')+'</div>';
  hydrate(d);
  if(editing){
   const form=d.querySelector('form'),input=d.querySelector('#erpProfilePhoto'),error=d.querySelector('.erp-profile-error');
   const fail=msg=>{error.textContent=msg;error.hidden=!msg;};
   input.addEventListener('change',async()=>{const file=input.files[0];if(!file)return;const submit=form.querySelector('[type=submit]');submit.disabled=true;try{changedPhoto=await photo(file);const a=d.querySelector('.erp-profile-photo');a.dataset.avatarVersion='';a.querySelector('img').src=changedPhoto.uri;a.querySelector('img').hidden=false;a.querySelector('.erp-avatar-fallback').hidden=true;fail('');}catch(e){fail(e.message);}finally{input.value='';submit.disabled=false;}});
   form.addEventListener('submit',async e=>{e.preventDefault();const submit=form.querySelector('[type=submit]');submit.disabled=true;try{
    const body={phone:form.elements.phone.value.trim(),email:form.elements.email.value.trim(),version:p.version};
    if(form.elements.identityNumber)body.identityNumber=form.elements.identityNumber.value.trim();
    if(changedPhoto!==undefined)body.avatar=changedPhoto===null?null:{type:changedPhoto.type,data:changedPhoto.data};
    p=remember((await call('profile/'+encodeURIComponent(p.username),'PATCH',body)).profile);
    close();opts.onSave?.(p);window.dispatchEvent(new CustomEvent('erp-profile-updated',{detail:p}));
   }catch(e){fail(e.message);submit.disabled=false;}});
  }
 }
 d.addEventListener('click',e=>{
  const b=e.target.closest('[data-p-action]');if(!b)return;const a=b.dataset.pAction;
  if(a==='close')close();
  if(a==='edit'){editing=true;paint();}
  if(a==='message'){close();opts.onMessage?.(p);}
  if(a==='remove'){changedPhoto=null;const holder=d.querySelector('.erp-profile-photo');holder.dataset.avatarVersion='';holder.querySelector('img').hidden=true;holder.querySelector('.erp-avatar-fallback').hidden=false;}
 });
 d.addEventListener('close',()=>{if(dialog===d){dialog=null;d.remove();}});
 paint();d.showModal();
}
function bindAccount(user,node,refresh=false){
 const avatarNode=node.querySelector('[data-account-avatar]'),button=node.querySelector('[data-account-profile]');if(!avatarNode||!button)return;
 button.onclick=()=>show(user.username,{edit:true});
 const cached=profileCache.get(String(user.username).toLowerCase());
 const update=p=>{if(!node.isConnected||!p)return;avatarNode.innerHTML=avatar(p,'workspace-profile-avatar');hydrate(avatarNode);};
 if(cached)update(cached);else update(user);
 if(!cached||refresh)profile(user.username).then(update).catch(()=>{});
}
window.ERPProfiles={avatar,hydrate,icon,profile,people,remember,show,bindAccount};
})();
