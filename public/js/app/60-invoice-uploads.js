/* Uploading files to a customer invoice (owner's document, 27 Dec 2026).
   Each file is checked in the browser, sent in parts, checked again on the server, and only then added to the invoice.
   A lost connection continues where it stopped; one failed file never stops the others. The files of an invoice are
   kept on the server beside the company data, so they do not use its size limit. */
const ivuT=(en,ar)=>ERPText.language==='ar'?ar:en;
const ivuOn=()=>!!window.ERPCloud?.active&&!!window.ERPFileRules;
const ivuLimits=()=>ERPFileRules.limits(S.settings?.invoiceFiles);
const ivuSay=(reason,n)=>ERPFileRules.text(reason,n,ERPText.language);
const ivuFail=(reason,extra={})=>Object.assign(Error(ivuSay(reason,extra.limit)),{reason,...extra});
const ivuAccept=()=>ivuOn()?ERPFileRules.accept:'application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png';
function ivuHint(){
  if(!ivuOn())return '';
  const l=ivuLimits();
  return `<small class="muted ivu-hint">${esc(ivuT(`PDF, Word, Excel, JPG or PNG. Up to ${l.fileMB} MB each, ${l.files} files and ${l.totalMB} MB at once.`,`PDF أو Word أو Excel أو JPG أو PNG. حتى ${l.fileMB} ميجابايت للملف، و${l.files} ملفًا و${l.totalMB} ميجابايت في المرة الواحدة.`))}</small>`;
}
/* ---- talking to the server ---- */
async function ivuCall(path,method='GET',body){
  const raw=body instanceof Uint8Array;let r;
  try{
    const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),120000);
    try{r=await fetch('api/'+path,{method,credentials:'same-origin',cache:'no-store',signal:stop.signal,headers:{'X-ERP':'1',...(raw?{'Content-Type':'application/octet-stream'}:{'Content-Type':'application/json'})},...(method==='GET'?{}:{body:raw?body:JSON.stringify(body||{})})});}
    finally{clearTimeout(timer);}
  }catch(e){throw ivuFail(e?.name==='AbortError'?'interrupted':'network');}
  if(r.ok)return r;
  const b=await r.json().catch(()=>({}));
  throw ivuFail(b.reason||(r.status===401?'session':r.status===403?'permission':'storage'),b);
}
const ivuPause=ms=>new Promise(r=>setTimeout(r,ms));
// A short interruption is repeated by itself; after that the person gets a Retry button.
async function ivuSteady(fn){
  for(let i=0;;i++)try{return await fn();}catch(e){if(i>=2||!['network','interrupted'].includes(e.reason))throw e;await ivuPause(700*(i+1));}
}
async function ivuSaved(){
  const c=ERPCloud.state,until=Date.now()+30000;
  while((c.pending||c.sending)&&!c.conflict&&!c.locked&&Date.now()<until)await ivuPause(100);
  if(c.locked)throw ivuFail('session');if(c.conflict)throw ivuFail('storage');if(c.pending||c.sending)throw ivuFail('network');
}
/* ---- checks before sending ---- */
async function ivuReadable(bytes,mime){
  if(mime==='application/pdf'){
    let task;
    try{
      task=await loadCustomerPoPdf(bytes.slice());
      const pdf=await task.promise,page=await pdf.getPage(1),base=page.getViewport({scale:1}),view=page.getViewport({scale:Math.min(1,240/base.width)});
      const canvas=document.createElement('canvas');canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
      await page.render({canvasContext:canvas.getContext('2d'),viewport:view}).promise;
    }catch(e){
      if(e?.name==='PasswordException')throw ivuFail('locked');
      if(/import|fetch|network|worker/i.test(String(e?.message))&&e?.name!=='InvalidPDFException')throw ivuFail('network');
      throw ivuFail('pdf');
    }finally{closeCustomerPoPdf(task);}
  }else if(/^image\//.test(mime)){
    try{const pic=await createImageBitmap(new Blob([bytes],{type:mime}));const ok=pic.width&&pic.height;pic.close();if(!ok)throw 0;}catch{throw ivuFail('image');}
  }
}
const ivuHex=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
/* Sends one file and returns {name, mime, size, digest} once the server has accepted it. */
async function ivuSend(x,show=()=>{}){
  show('validating');
  const lim=ivuLimits(),bad=ERPFileRules.problem(x.file.name,x.file.size,x.purpose==='restore'?ERPFileRules.maximum:lim)||(x.slot==='invoicePdf'&&ERPFileRules.extension(x.file.name)!=='.pdf'?'format':'');
  if(bad)throw ivuFail(bad,{limit:lim.fileMB});
  if(!x.digest){
    let bytes;try{bytes=new Uint8Array(await x.file.arrayBuffer());}catch{throw ivuFail('interrupted');}
    if(x.purpose!=='restore')await ivuReadable(bytes,ERPFileRules.types[ERPFileRules.extension(x.file.name)]);
    x.digest=await ivuHex(bytes);
  }
  await ivuSaved();
  let s=await (await ivuSteady(()=>ivuCall('files','POST',{invoice:x.invId,slot:x.slot||'',name:x.file.name,size:x.file.size,digest:x.digest,batch:x.batch,copy:!!x.copy,purpose:x.purpose}))).json();
  if(!s.ready){
    const have=new Set(s.have);show('uploading',have.size/s.parts);
    for(let i=0;i<s.parts;i++){
      if(have.has(i))continue;
      const part=new Uint8Array(await x.file.slice(i*s.part,(i+1)*s.part).arrayBuffer());
      await ivuSteady(()=>ivuCall('files/upload/'+s.id+'/'+i,'PUT',part));
      have.add(i);show('uploading',have.size/s.parts);
    }
    show('scanning');
    s=await (await ivuSteady(()=>ivuCall('files/upload/'+s.id,'POST'))).json();
  }
  return s.ready;
}
/* Adds the accepted file to the invoice, with its history line, in one save. */
async function ivuRecord(x,ready){
  const id=uid('iatt'),keep=x.details||{};
  atomicRun(()=>{
    const inv=(S.invoices||[]).find(i=>i.id===x.invId);if(!inv)throw ivuFail('invoice');
    (S.invAttachments||=[]).push({...keep,...(x.slot?{slot:x.slot}:{}),by:ivfUser(),...ready,...(x.copy?{copy:true}:{}),id,invId:x.invId,uploadedOn:today()});
    if(typeof ivfHistory==='function')ivfHistory(inv,`${x.slot?ivfSlotLabel(x.slot)+' ':''}${ivuT('file attached','أُرفق ملف')}: ${ready.name}`);
  });
  try{await waitForWorkspaceFileSave('invAttachments',id,true);}
  catch{
    // Not confirmed: the invoice must not show a file that the server does not have.
    if(!(ERPCloud.state.remote?.invAttachments||[]).some(a=>a.id===id))S.invAttachments=(S.invAttachments||[]).filter(a=>a.id!==id);
    throw ivuFail(ERPCloud.state.locked?'session':ERPCloud.state.conflict?'storage':'network');
  }
}
/* ---- the list of files being uploaded, per invoice ---- */
const ivuQueue=new Map();let ivuBusy=false;
const ivuActive=invId=>(ivuQueue.get(invId)||[]).some(x=>['waiting','validating','uploading','scanning','saving'].includes(x.state));
const ivuRetryable=x=>x.state==='failed'&&['network','interrupted','storage','session'].includes(x.reason);
function ivuState(x){
  const p=Math.round((x.done||0)*100);
  return {waiting:ivuT('Waiting','بانتظار الدور'),validating:ivuT('Validating','جارٍ التحقق'),uploading:ivuT('Uploading','جارٍ الرفع')+' '+p+'%',scanning:ivuT('Security check','الفحص الأمني'),saving:ivuT('Saving','جارٍ الحفظ'),
    done:ivuT('Uploaded successfully','تم الرفع بنجاح'),failed:ivuT('Failed: ','فشل: ')+(x.error||''),duplicate:ivuSay('duplicate')+(x.existing?' ('+x.existing+')':'')}[x.state];
}
function ivuHtml(invId,slot){
  const all=ivuQueue.get(invId)||[],list=all.filter(x=>x.slot===slot);if(!list.length)return '';
  const files=list.filter(x=>x.file),ended=files.length&&files.every(x=>['done','failed'].includes(x.state)),ok=files.filter(x=>x.state==='done').length;
  return `<ul class="ivu-list">${list.map(x=>x.file?`<li data-ivu="${esc(x.key)}" data-state="${x.state}"><span class="ivu-name"><bdi>${esc(x.file.name)}</bdi></span> <span class="ivu-state">${esc(ivuState(x))}${ivuRetryable(x)?' · '+esc(ivuT('Retry available','يمكن إعادة المحاولة')):''}</span>
      ${x.state==='uploading'?`<progress max="100" value="${Math.round((x.done||0)*100)}"></progress>`:''}
      ${ivuRetryable(x)?`<button type="button" class="ghost" onclick="ivuRetry('${esc(x.key)}')">${esc(ivuT('Retry','إعادة المحاولة'))}</button>`:''}
      ${x.state==='duplicate'?`<button type="button" class="ghost" onclick="ivuDismiss('${esc(x.key)}')">${esc(ERPText.text('Cancel'))}</button> <button type="button" class="ghost" onclick="ivuCopy('${esc(x.key)}')">${esc(ivuT('Upload as a separate copy','رفع كنسخة منفصلة'))}</button>`:x.state==='failed'?`<button type="button" class="ghost" onclick="ivuDismiss('${esc(x.key)}')">${esc(ivuT('Dismiss','إخفاء'))}</button>`:''}</li>`
    :`<li data-ivu="${esc(x.key)}" data-state="failed"><span class="ivu-state">${esc(x.error)}</span> <button type="button" class="ghost" onclick="ivuDismiss('${esc(x.key)}')">${esc(ivuT('Dismiss','إخفاء'))}</button></li>`).join('')}</ul>
    ${ended?`<div class="ivu-sum">${esc(ivuT(`${ok} of ${files.length} files uploaded`,`رُفع ${ok} من ${files.length} ملفات`))}${ok===files.length?` <button type="button" class="ghost" onclick="ivuClear('${esc(invId)}','${esc(slot)}')">${esc(ivuT('Dismiss','إخفاء'))}</button>`:''}</div>`:''}`;
}
const ivuBox=(invId,slot)=>`<div class="ivu-box" data-ivu-box="${esc(invId+'|'+slot)}" aria-live="polite">${ivuHtml(invId,slot)}</div>`;
function ivuShow(invId){for(const box of document.querySelectorAll('[data-ivu-box]')){const at=box.dataset.ivuBox.lastIndexOf('|');if(box.dataset.ivuBox.slice(0,at)===invId)box.innerHTML=ivuHtml(invId,box.dataset.ivuBox.slice(at+1));}}
const ivuVisible=invId=>[...document.querySelectorAll('[data-ivu-box]')].some(b=>b.dataset.ivuBox.startsWith(invId+'|'));
// The screen is redrawn only while this invoice is on it and nobody is typing.
function ivuRedraw(invId){const a=document.activeElement;if(ivuVisible(invId)&&!(a&&a.closest?.('#app')&&/^(?:INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.type!=='file'))render();else ivuShow(invId);}
const ivuFind=key=>{for(const list of ivuQueue.values()){const x=list.find(q=>q.key===key);if(x)return x;}return null;};
/* groups: [[slot, files]]; everything chosen together counts as one upload operation. */
function ivuAdd(invId,groups){
  const lim=ivuLimits(),files=groups.flatMap(([slot,list])=>[...list].map(file=>({slot,file})));if(!files.length)return;
  const list=(ivuQueue.get(invId)||[]).filter(x=>x.state!=='done'),slot=files[0].slot,batch=crypto.randomUUID();ivuQueue.set(invId,list);
  const refuse=error=>{list.push({key:uid('u'),invId,slot,state:'failed',error});ivuShow(invId);if(!ivuVisible(invId))toast(error,true);};
  if(!erpModuleWrite('sales'))return refuse(ivuSay('permission'));
  if(files.length>lim.files)return refuse(ivuSay('count',lim.files));
  if(files.filter(x=>x.file.size<=lim.fileMB*ERPFileRules.MB).reduce((n,x)=>n+x.file.size,0)>lim.totalMB*ERPFileRules.MB)return refuse(ivuSay('total'));
  for(const f of files)list.push({...f,key:uid('u'),invId,batch,state:'waiting'});
  ivuShow(invId);ivuRun();
}
async function ivuRun(){
  if(ivuBusy)return;ivuBusy=true;
  try{
    for(;;){
      const x=[...ivuQueue.values()].flat().find(q=>q.state==='waiting');if(!x)break;
      const show=(state,done)=>{x.state=state;x.done=done;ivuShow(x.invId);};
      try{const ready=await ivuSend(x,show);show('saving');await ivuRecord(x,ready);x.state='done';ivuRedraw(x.invId);}
      catch(e){x.state=e.reason==='duplicate'?'duplicate':'failed';x.reason=e.reason||'storage';x.existing=e.existing||'';x.error=e.reason?e.message:ivuSay('storage');if(!e.reason)console.warn('invoice upload',e);ivuShow(x.invId);}
      const rest=ivuQueue.get(x.invId)||[];
      if(!ivuActive(x.invId)){const f=rest.filter(q=>q.file),ok=f.filter(q=>q.state==='done').length;toast(ivuT(`${ok} of ${f.length} files uploaded`,`رُفع ${ok} من ${f.length} ملفات`),ok<f.length);}
    }
  }finally{ivuBusy=false;}
}
function ivuRetry(key){const x=ivuFind(key);if(!x||!ivuRetryable(x))return;x.state='waiting';x.error='';ivuShow(x.invId);ivuRun();}
function ivuCopy(key){const x=ivuFind(key);if(!x||x.state!=='duplicate')return;x.copy=true;x.state='waiting';ivuShow(x.invId);ivuRun();}
function ivuDismiss(key){const x=ivuFind(key);if(!x)return;ivuQueue.set(x.invId,ivuQueue.get(x.invId).filter(q=>q!==x));ivuShow(x.invId);}
function ivuClear(invId,slot){ivuQueue.set(invId,(ivuQueue.get(invId)||[]).filter(x=>x.slot!==slot||x.state!=='done'));ivuShow(invId);}
if(typeof window.addEventListener==='function'){
  window.addEventListener('beforeunload',e=>{if([...ivuQueue.keys()].some(ivuActive))e.preventDefault();});
  window.addEventListener('erp-session-end',()=>ivuQueue.clear());
}

/* ---- the existing attach, open, download and remove actions ---- */
{const base=saveWorkspaceFile;saveWorkspaceFile=async function(key,parentId,file,details={}){
  if(key!=='invAttachments'||!ivuOn())return base.apply(this,arguments);
  if(!erpModuleWrite('sales'))throw ivuFail('permission');if(!file)throw Error(ERPText.text('Choose a file'));
  const {slot='',...rest}=details,x={invId:parentId,slot,file,batch:crypto.randomUUID(),details:rest};
  await ivuRecord(x,await ivuSend(x));
};}
const ivuCache=new Map();
/* The content of an attachment: inside its record (earlier files) or from the server. */
async function workspaceFileBytes(file){
  if(!file.digest)return ERPPoAttachment.bytes(file);
  if(!ivuCache.has(file.id)){
    const work=ivuSteady(()=>ivuCall('files/item/'+encodeURIComponent(file.id))).then(r=>r.arrayBuffer()).then(b=>new Uint8Array(b));
    ivuCache.set(file.id,work);work.catch(()=>ivuCache.delete(file.id));
    while(ivuCache.size>3)ivuCache.delete(ivuCache.keys().next().value);
  }
  return (await ivuCache.get(file.id)).slice();
}
{const preview=previewWorkspaceFile,download=downloadWorkspaceFile;
  previewWorkspaceFile=async function(key,id){
    const file=S[key]?.find(r=>r.id===id);if(!file?.digest)return preview.apply(this,arguments);
    try{await previewOriginalPo(file,await workspaceFileBytes(file));}catch(e){toast(e.message,true);}
  };
  downloadWorkspaceFile=async function(key,id){
    const file=S[key]?.find(r=>r.id===id);if(!file?.digest)return download.apply(this,arguments);
    try{saveFile(file.name,new Blob([await workspaceFileBytes(file)],{type:file.mime}));}catch(e){toast(e.message,true);}
  };}
{const base=removeWorkspaceFile;removeWorkspaceFile=async function(key,id){
  if(key!=='invAttachments'||!ivuOn())return base.apply(this,arguments);
  const file=(S.invAttachments||[]).find(a=>a.id===id);if(!file)return;
  if(!erpModuleWrite('sales'))return toast(ivuT('You do not have permission to remove attachments.','ليست لديك صلاحية إزالة المرفقات.'),true);
  if(ivuActive(file.invId))return toast(ivuT('Wait until the upload to this invoice has finished.','انتظر حتى ينتهي الرفع إلى هذه الفاتورة.'),true);
  if(!confirm(ERPText.text('Remove this attached file?')))return;
  const kept=ivuT('The file was not removed. ','لم تُزل الملف. ');
  // Nothing changes unless the server can be reached.
  try{await ivuSaved();await ivuCall('files');}catch(e){return toast(kept+(e.reason==='network'?ivuT('Connection lost.','انقطع الاتصال.'):e.message),true);}
  try{
    atomicRun(()=>{S.invAttachments=S.invAttachments.filter(a=>a.id!==id);});
    await waitForWorkspaceFileSave(key,id,false);ivuCache.delete(id);render();toast('Attachment removed');
  }catch(e){
    if(ERPCloud.state.remote?.invAttachments?.some(a=>a.id===id)&&!S.invAttachments.some(a=>a.id===id))S.invAttachments=[...S.invAttachments,file];
    toast(kept+e.message,true);
  }
};}

/* ---- backup of the invoice files: one ZIP, beside the company archive ---- */
const ivuNum=(n,size)=>{const b=new Uint8Array(size);for(let i=0;i<size;i++){b[i]=n&255;n=Math.floor(n/256);}return b;};
const ivuJoin=list=>{const b=new Uint8Array(list.reduce((n,x)=>n+x.length,0));let at=0;for(const x of list){b.set(x,at);at+=x.length;}return b;};
async function ivuBackup(button){
  button.disabled=true;const note=document.getElementById('ivuBackupNote'),say=t=>{if(note)note.textContent=t;};
  try{
    const {files}=await (await ivuCall('files/backup')).json(),list=files.filter(f=>f.available),parts=[],central=[];let at=0,n=0;
    if(!list.length)throw Error(ivuT('There are no invoice files to back up yet.','لا توجد ملفات فواتير لنسخها بعد.'));
    if(list.reduce((s,f)=>s+f.size,0)>3.9e9)throw Error(ivuT('The invoice files are too large for one ZIP.','حجم ملفات الفواتير أكبر من ملف ZIP واحد.'));
    for(const f of list){
      say(`${++n} / ${list.length}`);
      const data=new Uint8Array(await (await ivuSteady(()=>ivuCall('files/item/'+encodeURIComponent(f.id)))).arrayBuffer());
      const name=new TextEncoder().encode(f.digest+'__'+f.name),sum=ivuNum(ERPFileRules.crc32(data),4),size=ivuNum(data.length,4),z=k=>new Uint8Array(k);
      const meta=ivuJoin([ivuNum(20,2),ivuNum(0x800,2),z(2),z(2),ivuNum(0x21,2),sum,size,size,ivuNum(name.length,2),z(2)]);
      const head=ivuJoin([ivuNum(0x04034b50,4),meta,name]);
      parts.push(head,new Blob([data]));central.push(ivuJoin([ivuNum(0x02014b50,4),ivuNum(20,2),meta,z(2),z(2),z(2),z(4),ivuNum(at,4),name]));at+=head.length+data.length;
    }
    const dir=ivuJoin(central);
    parts.push(dir,ivuJoin([ivuNum(0x06054b50,4),ivuNum(0,4),ivuNum(central.length,2),ivuNum(central.length,2),ivuNum(dir.length,4),ivuNum(at,4),ivuNum(0,2)]));
    saveFile('sumou-invoice-files-'+today()+'.zip',new Blob(parts,{type:'application/zip'}));
    const lost=files.length-list.length;say(ivuT(`${list.length} files saved`,`حُفظ ${list.length} ملفات`)+(lost?ivuT(`; ${lost} not available`,`؛ ${lost} غير متاحة`):''));
  }catch(e){say('');toast(e.message,true);}finally{button.disabled=false;}
}
/* Puts back only the files that an invoice refers to and the server does not have. */
async function ivuRestore(input){
  const file=input.files[0];input.value='';if(!file)return;const note=document.getElementById('ivuBackupNote'),say=t=>{if(note)note.textContent=t;};
  const bad=()=>Error(ivuT('Choose the ZIP saved with “Back up invoice files”.','اختر ملف ZIP المحفوظ من «نسخ ملفات الفواتير احتياطيًا».'));
  try{
    const view=async(a,b)=>new DataView(await file.slice(a,b).arrayBuffer()),tail=await view(Math.max(0,file.size-22),file.size);
    if(tail.byteLength<22||tail.getUint32(0,true)!==0x06054b50)throw bad();
    const count=tail.getUint16(10,true),start=tail.getUint32(16,true),dir=await view(start,start+tail.getUint32(12,true)),wanted=new Set((await (await ivuCall('files/backup')).json()).files.filter(f=>!f.available).map(f=>f.digest));
    let at=0,done=0,failed=0;
    for(let i=0;i<count;i++){
      if(dir.getUint32(at,true)!==0x02014b50)throw bad();
      const size=dir.getUint32(at+24,true),len=dir.getUint16(at+28,true),from=dir.getUint32(at+42,true)+30+len,name=new TextDecoder().decode(new Uint8Array(dir.buffer,at+46,len));at+=46+len;
      const m=/^([0-9a-f]{64})__(.+)$/.exec(name);if(!m||!wanted.has(m[1]))continue;
      say(ivuT('Restoring ','جارٍ الاستعادة: ')+m[2]);
      try{await ivuSend({invId:'',slot:'',file:new File([file.slice(from,from+size)],m[2]),batch:crypto.randomUUID(),purpose:'restore'});done++;}catch(e){failed++;console.warn('restore',e.reason);}
    }
    say(ivuT(`${done} files restored`,`استُعيد ${done} ملفات`)+(failed?ivuT(`; ${failed} failed`,`؛ فشل ${failed}`):''));
  }catch(e){say('');toast(e.message,true);}
}
if(typeof companyArchiveCard==='function'){const base=companyArchiveCard;companyArchiveCard=function(){
  const html=base.apply(this,arguments);if(!html||!ivuOn())return html;
  return html.replace(/<\/div>\s*$/,`<p class="muted">${esc(ivuT('Files attached to invoices are saved separately from the JSON archive.','تُحفظ الملفات المرفقة بالفواتير منفصلة عن أرشيف JSON.'))}</p><div class="actions"><button type="button" class="ghost" onclick="ivuBackup(this)">${esc(ivuT('Back up invoice files (ZIP)','نسخ ملفات الفواتير احتياطيًا (ZIP)'))}</button><label>${esc(ivuT('Restore invoice files','استعادة ملفات الفواتير'))} <input type="file" accept=".zip,application/zip" onchange="ivuRestore(this)"></label> <span class="muted" id="ivuBackupNote" role="status"></span></div></div>`);
};}
