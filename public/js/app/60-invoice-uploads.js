/* Uploading files to a customer invoice (owner's document, 27 Dec 2026), and with the same rules to a vendor bill,
   a sales order and a purchase order.
   Each file is checked in the browser, sent in parts, checked again on the server, and only then added to the document.
   A lost connection continues where it stopped; one failed file never stops the others. The files are
   kept on the server beside the company data, so they do not use its size limit. */
const ivuT=(en,ar)=>ERPText.language==='ar'?ar:en;
const ivuOn=()=>!!window.ERPCloud?.active&&!!window.ERPFileRules;
const ivuLimits=()=>ERPFileRules.limits(S.settings?.invoiceFiles);
const ivuSay=(reason,n,col)=>ERPFileRules.text(reason,n,ERPText.language,col);
/* The document type of an upload: invAttachments unless another one is given. */
const ivuCol=x=>x.col||'invAttachments',ivuDoc=x=>x.doc||x.invId;
const ivuStored=col=>ivuOn()&&Object.hasOwn(ERPFileRules.documents,col);
const ivuFail=(reason,extra={})=>Object.assign(Error(ivuSay(reason,extra.limit,extra.kind)),{reason,...extra});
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
/* The checks in the browser: name, size and whether the file opens. */
async function ivuCheck(x){
  const lim=ivuLimits(),bad=ERPFileRules.problem(x.file.name,x.file.size,x.purpose==='restore'?ERPFileRules.maximum:lim)||(x.slot==='invoicePdf'&&ERPFileRules.extension(x.file.name)!=='.pdf'?'format':'');
  if(bad)throw ivuFail(bad,{limit:lim.fileMB});
  if(!x.digest){
    let bytes;try{bytes=new Uint8Array(await x.file.arrayBuffer());}catch{throw ivuFail('interrupted');}
    if(x.purpose!=='restore')await ivuReadable(bytes,ERPFileRules.types[ERPFileRules.extension(x.file.name)]);
    x.digest=await ivuHex(bytes);
  }
}
/* Sends one file and returns {name, mime, size, digest} once the server has accepted it. */
async function ivuSend(x,show=()=>{}){
  show('validating');await ivuCheck(x);
  await ivuSaved();
  let s=await (await ivuSteady(()=>ivuCall('files','POST',{kind:ivuCol(x),invoice:ivuDoc(x),slot:x.slot||'',name:x.file.name,size:x.file.size,digest:x.digest,batch:x.batch,copy:!!x.copy,purpose:x.purpose}))).json();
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
function ivuHistory(col,doc,text){
  if(col==='invAttachments')ivfHistory(doc,text);
  else if(col==='billAttachments')return; // the server writes the log of the bill
  else if(col==='payAttachments')auditLog('file attached',doc.no||doc.id,text);
  else dfHistory(col==='soAttachments'?'so':'po',doc,text);
}
/* Adds the accepted file to its document, with the history line, in one save. */
async function ivuRecord(x,ready){
  const col=ivuCol(x),rule=workspaceFileRules[col],id=uid(rule.prefix),keep=x.details||{};
  atomicRun(()=>{
    const doc=(rule.parents()||[]).find(i=>i.id===ivuDoc(x));if(!doc)throw ivuFail('invoice',{kind:col});
    (S[col]||=[]).push({...keep,...(x.slot?{slot:x.slot}:{}),by:ivfUser(),...ready,...(x.copy?{copy:true}:{}),id,[rule.link]:doc.id,uploadedOn:today()});
    ivuHistory(col,doc,col==='invAttachments'?ivfNote(x.slot,'File attached','أُرفق ملف',ready.name):`${ivuT('File attached','أُرفق ملف')}: ${ready.name}`);
  });
  try{await waitForWorkspaceFileSave(col,id,true);}
  catch{
    // Not confirmed: the document must not show a file that the server does not have.
    if(!(ERPCloud.state.remote?.[col]||[]).some(a=>a.id===id))S[col]=(S[col]||[]).filter(a=>a.id!==id);
    throw ivuFail(ERPCloud.state.locked?'session':ERPCloud.state.conflict?'storage':'network');
  }
}
/* ---- the list of files being uploaded, per document ---- */
const ivuQueue=new Map();let ivuBusy=false;
const ivuActive=invId=>(ivuQueue.get(invId)||[]).some(x=>['waiting','validating','uploading','scanning','saving'].includes(x.state));
const ivuRetryable=x=>!x.form&&x.state==='failed'&&['network','interrupted','storage','session'].includes(x.reason);
function ivuState(x){
  const p=Math.round((x.done||0)*100);
  return {waiting:ivuT('Waiting','بانتظار الدور'),held:ivuT('Not sent','لم يُرسل'),validating:ivuT('Validating','جارٍ التحقق'),uploading:ivuT('Uploading','جارٍ الرفع')+' '+p+'%',scanning:ivuT('Security check','الفحص الأمني'),saving:ivuT('Saving','جارٍ الحفظ'),
    done:ivuT('Uploaded successfully','تم الرفع بنجاح'),failed:ivuT('Failed: ','فشل: ')+(x.error||''),duplicate:ivuSay('duplicate',0,ivuCol(x))+(x.existing?' ('+x.existing+')':'')}[x.state];
}
function ivuHtml(invId,slot){
  const all=ivuQueue.get(invId)||[],list=all.filter(x=>x.slot===slot);if(!list.length)return '';
  const files=list.filter(x=>x.file),ended=files.length&&files.every(x=>['done','failed'].includes(x.state)),ok=files.filter(x=>x.state==='done').length;
  return `<ul class="ivu-list">${list.map(x=>x.file?`<li data-ivu="${esc(x.key)}" data-state="${x.state}"><span class="ivu-name"><bdi>${esc(x.file.name)}</bdi></span> <span class="ivu-state">${esc(ivuState(x))}${ivuRetryable(x)?' · '+esc(ivuT('Retry available','يمكن إعادة المحاولة')):''}</span>
      ${x.state==='uploading'?`<progress max="100" value="${Math.round((x.done||0)*100)}"></progress>`:''}
      ${ivuRetryable(x)?`<button type="button" class="ghost" onclick="ivuRetry('${esc(x.key)}')">${esc(ivuT('Retry','إعادة المحاولة'))}</button>`:''}
      ${x.state==='duplicate'?`<button type="button" class="ghost" onclick="ivuDismiss('${esc(x.key)}')">${esc(ERPText.text('Cancel'))}</button> <button type="button" class="ghost" onclick="ivuCopy('${esc(x.key)}')">${esc(ivuT('Upload as a separate copy','رفع كنسخة منفصلة'))}</button>`:x.state==='failed'&&!x.form?`<button type="button" class="ghost" onclick="ivuDismiss('${esc(x.key)}')">${esc(ivuT('Dismiss','إخفاء'))}</button>`:''}</li>`
    :`<li data-ivu="${esc(x.key)}" data-state="failed"><span class="ivu-state">${esc(x.error)}</span> <button type="button" class="ghost" onclick="ivuDismiss('${esc(x.key)}')">${esc(ivuT('Dismiss','إخفاء'))}</button></li>`).join('')}</ul>
    ${ended?`<div class="ivu-sum">${esc(ivuT(`${ok} of ${files.length} files uploaded`,`رُفع ${ok} من ${files.length} ملفات`))}${ok===files.length?` <button type="button" class="ghost" onclick="ivuClear('${esc(invId)}','${esc(slot)}')">${esc(ivuT('Dismiss','إخفاء'))}</button>`:''}</div>`:''}`;
}
const ivuBox=(invId,slot)=>`<div class="ivu-box" data-ivu-box="${esc(invId+'|'+slot)}" aria-live="polite">${ivuHtml(invId,slot)}</div>`;
function ivuShow(invId){for(const box of document.querySelectorAll('[data-ivu-box]')){const at=box.dataset.ivuBox.lastIndexOf('|');if(box.dataset.ivuBox.slice(0,at)===invId)box.innerHTML=ivuHtml(invId,box.dataset.ivuBox.slice(at+1));}}
const ivuVisible=invId=>[...document.querySelectorAll('[data-ivu-box]')].some(b=>b.dataset.ivuBox.startsWith(invId+'|'));
// The screen is redrawn only while this document is on it and nobody is typing.
const ivuTyping=()=>{const a=document.activeElement;return !!(a&&a.closest?.('#app')&&/^(?:INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.type!=='file');};
function ivuRedraw(invId){if(ivuVisible(invId)&&!ivuTyping())render();else ivuShow(invId);}
const ivuFind=key=>{for(const list of ivuQueue.values()){const x=list.find(q=>q.key===key);if(x)return x;}return null;};
/* groups: [[slot, files]]; everything chosen together counts as one upload operation. */
function ivuAdd(invId,groups,col='invAttachments'){
  const lim=ivuLimits(),files=groups.flatMap(([slot,list])=>[...list].map(file=>({slot,file})));if(!files.length)return;
  const list=(ivuQueue.get(invId)||[]).filter(x=>x.state!=='done'),slot=files[0].slot,batch=crypto.randomUUID();ivuQueue.set(invId,list);
  const refuse=error=>{list.push({key:uid('u'),invId,slot,state:'failed',error});ivuShow(invId);if(!ivuVisible(invId))toast(error,true);};
  if(!erpModuleWrite(workspaceFileRules[col].module))return refuse(ivuSay('permission'));
  if(files.length>lim.files)return refuse(ivuSay('count',lim.files));
  if(files.filter(x=>x.file.size<=lim.fileMB*ERPFileRules.MB).reduce((n,x)=>n+x.file.size,0)>lim.totalMB*ERPFileRules.MB)return refuse(ivuSay('total'));
  for(const f of files)list.push({...f,key:uid('u'),invId,col,batch,state:'waiting'});
  ivuShow(invId);ivuRun();
}
async function ivuRun(){
  if(ivuBusy)return;ivuBusy=true;
  try{
    for(;;){
      const x=[...ivuQueue.values()].flat().find(q=>q.state==='waiting'&&!q.form);if(!x)break;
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
  window.addEventListener('beforeunload',e=>{if(ivuPosting||[...ivuQueue.keys()].some(ivuActive))e.preventDefault();});
  window.addEventListener('erp-session-end',()=>ivuQueue.clear());
}

/* ---- the existing attach, open, download and remove actions ---- */
{const base=saveWorkspaceFile;saveWorkspaceFile=async function(key,parentId,file,details={}){
  if(!ivuStored(key))return base.apply(this,arguments);
  if(!erpModuleWrite(workspaceFileRules[key].module))throw ivuFail('permission');if(!file)throw Error(ERPText.text('Choose a file'));
  const {slot='',...rest}=details,x={invId:parentId,col:key,slot,file,batch:crypto.randomUUID(),details:rest};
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
  if(!ivuStored(key))return base.apply(this,arguments);
  const file=(S[key]||[]).find(a=>a.id===id),rule=workspaceFileRules[key];if(!file)return;
  if(!erpModuleWrite(rule.module))return toast(ivuT('You do not have permission to remove attachments.','ليست لديك صلاحية إزالة المرفقات.'),true);
  if(key==='billAttachments'&&puLastFile(id))return;
  if(ivuActive(file[rule.link]))return toast(ivuT('Wait until the upload to this document has finished.','انتظر حتى ينتهي الرفع إلى هذا المستند.'),true);
  if(!confirm(ERPText.text('Remove this attached file?')))return;
  const kept=ivuT('The file was not removed. ','لم تُزل الملف. ');
  // Nothing changes unless the server can be reached.
  try{await ivuSaved();await ivuCall('files');}catch(e){return toast(kept+(e.reason==='network'?ivuT('Connection lost.','انقطع الاتصال.'):e.message),true);}
  try{
    atomicRun(()=>{S[key]=S[key].filter(a=>a.id!==id);});
    await waitForWorkspaceFileSave(key,id,false);ivuCache.delete(id);render();toast('Attachment removed');
  }catch(e){
    if(ERPCloud.state.remote?.[key]?.some(a=>a.id===id)&&!S[key].some(a=>a.id===id))S[key]=[...S[key],file];
    toast(kept+e.message,true);
  }
};}

/* ---- a file shown beside its document ---- */
function ivuPanel(file){
  queueMicrotask(async()=>{
    if(file.mime==='application/pdf')return ivfRenderPdf(file);
    const box=document.getElementById('ivf-pdf-'+file.id);if(!box)return;
    try{
      const url=URL.createObjectURL(new Blob([await workspaceFileBytes(file)],{type:file.mime})),img=new Image();
      img.alt=file.name;img.style.maxWidth='100%';img.onload=img.onerror=()=>URL.revokeObjectURL(url);img.src=url;box.replaceChildren(img);
    }catch(e){box.textContent=e.message;}
  });
  return `<div id="ivf-pdf-${esc(file.id)}" data-ivu-panel style="max-height:75vh;overflow:auto"></div>`;
}
/* ---- the vendor bill form: the files are sent before the bill is posted ---- */
const IVU_FORM='bill-form';let ivuPosting=false;
function ivuFormBox(){if(!ivuPosting)ivuQueue.delete(IVU_FORM);return ivuOn()?ivuHint()+ivuBox(IVU_FORM,''):'';}
/* saveDraft() keeps the bill as a draft and returns it; close() closes the form. A failed file leaves the form open. */
async function ivuPostBill(form,files,saveDraft,close){
  if(ivuPosting)return;
  ivuPosting=true;let rec=null;const buttons=[...form.querySelectorAll('button')];for(const b of buttons)b.disabled=true;
  try{
    if(!ivuOn()){rec=atomicRun(saveDraft);await saveWorkspaceFile('billAttachments',rec.id,files[0]);}
    else{
      const lim=ivuLimits(),batch=crypto.randomUUID();
      if(!erpModuleWrite('purchase'))throw ivuFail('permission');
      if(files.length>lim.files)throw ivuFail('count',{limit:lim.files});
      if(files.reduce((n,f)=>n+f.size,0)>lim.totalMB*ERPFileRules.MB&&files.every(f=>f.size<=lim.fileMB*ERPFileRules.MB))throw ivuFail('total');
      const list=files.map(file=>({file,key:uid('u'),invId:IVU_FORM,col:'billAttachments',slot:'',batch,form:true,state:'held'}));ivuQueue.set(IVU_FORM,list);
      const step=async(x,work)=>{try{await work((state,done)=>{x.state=state;x.done=done;ivuShow(IVU_FORM);});}
        catch(e){x.state='failed';x.error=e.reason?e.message:ivuSay('storage');ivuShow(IVU_FORM);if(!e.reason)console.warn('bill file',e);throw Error(x.file.name+': '+x.error);}};
      // Every file is checked before the bill is kept as a draft.
      for(const x of list)await step(x,async show=>{show('validating');await ivuCheck(x);show('held');});
      rec=atomicRun(saveDraft);if(form.isConnected)billDraftEdit=rec.id;
      for(const x of list)await step(x,async show=>{
        x.doc=rec.id;let ready=null;
        try{ready=await ivuSend(x,show);}catch(e){if(e.reason!=='duplicate')throw e;}
        // Already on this draft from an earlier try: nothing to add.
        if(ready){show('saving');await ivuRecord(x,ready);}
        show('done');
      });
    }
    ivuQueue.delete(IVU_FORM);
    if(form.isConnected)close();
    // The person moved on and is typing elsewhere: posting would redraw that screen, so the bill waits as a draft.
    else if(ivuTyping())return toast(ivuT('The files are uploaded. The bill is kept as a draft; post it from Vendor bills.','رُفعت الملفات وحُفظت الفاتورة كمسودة. رحّلها من فواتير الموردين.'));
    finalizeBillDraft(rec.id);
  }catch(e){
    toast(e.message+(rec?' '+ivuT('The bill is kept as a draft and was not posted.','حُفظت الفاتورة كمسودة ولم تُرحّل.'):''),true);
  }finally{ivuPosting=false;for(const b of buttons)b.disabled=false;}
}
/* Files chosen on the form are kept with a saved draft too. */
function ivuDraftBill(form,save){
  const files=[...(form.elements.billFile?.files||[])],editing=billDraftEdit,before=new Set(billDrafts().map(d=>d.id)),out=save();
  const rec=editing?(billDraftEdit!==editing&&billDrafts().find(d=>d.id===editing)):billDrafts().find(d=>!before.has(d.id));
  if(files.length&&rec){if(ivuOn())ivuAdd(rec.id,[['',files]],'billAttachments');else saveWorkspaceFile('billAttachments',rec.id,files[0]).catch(e=>toast(e.message,true));}
  return out;
}

/* ---- backup of the attached files: one ZIP, beside the company archive ---- */
const ivuNum=(n,size)=>{const b=new Uint8Array(size);for(let i=0;i<size;i++){b[i]=n&255;n=Math.floor(n/256);}return b;};
const ivuJoin=list=>{const b=new Uint8Array(list.reduce((n,x)=>n+x.length,0));let at=0;for(const x of list){b.set(x,at);at+=x.length;}return b;};
async function ivuBackup(button){
  button.disabled=true;const note=document.getElementById('ivuBackupNote'),say=t=>{if(note)note.textContent=t;};
  try{
    const {files}=await (await ivuCall('files/backup')).json(),list=files.filter(f=>f.available),parts=[],central=[];let at=0,n=0;
    if(files.some(f=>!f.available))throw Error(ivuT('One or more attachments are missing. No ZIP was created. Repair the missing evidence first.','ملف مرفق أو أكثر مفقود؛ لم يتم إنشاء النسخة. أصلح الملفات المفقودة أولاً.'));
    if(!list.length)throw Error(ivuT('There are no attached files to back up yet.','لا توجد ملفات مرفقة لنسخها بعد.'));
    if(list.reduce((s,f)=>s+f.size,0)>3.9e9)throw Error(ivuT('The attached files are too large for one ZIP.','حجم الملفات المرفقة أكبر من ملف ZIP واحد.'));
    for(const f of list){
      say(`${++n} / ${list.length}`);
      const data=new Uint8Array(await (await ivuSteady(()=>ivuCall('files/item/'+encodeURIComponent(f.id)))).arrayBuffer());
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data))).map(b=>b.toString(16).padStart(2,'0')).join('');
      if(data.length!==f.size||digest!==f.digest)throw Error(ivuT('Attachment verification failed; no ZIP was created.','فشل التحقق من المرفق؛ لم يتم إنشاء النسخة.'));
      const name=new TextEncoder().encode(f.digest+'__'+f.name),sum=ivuNum(ERPFileRules.crc32(data),4),size=ivuNum(data.length,4),z=k=>new Uint8Array(k);
      const meta=ivuJoin([ivuNum(20,2),ivuNum(0x800,2),z(2),z(2),ivuNum(0x21,2),sum,size,size,ivuNum(name.length,2),z(2)]);
      const head=ivuJoin([ivuNum(0x04034b50,4),meta,name]);
      parts.push(head,new Blob([data]));central.push(ivuJoin([ivuNum(0x02014b50,4),ivuNum(20,2),meta,z(2),z(2),z(2),z(4),ivuNum(at,4),name]));at+=head.length+data.length;
    }
    const dir=ivuJoin(central);
    parts.push(dir,ivuJoin([ivuNum(0x06054b50,4),ivuNum(0,4),ivuNum(central.length,2),ivuNum(central.length,2),ivuNum(dir.length,4),ivuNum(at,4),ivuNum(0,2)]));
    saveFile('sumou-attached-files-'+today()+'.zip',new Blob(parts,{type:'application/zip'}));
    const lost=files.length-list.length;say(ivuT(`${list.length} files saved`,`حُفظ ${list.length} ملفات`)+(lost?ivuT(`; ${lost} not available`,`؛ ${lost} غير متاحة`):''));
  }catch(e){say('');toast(e.message,true);}finally{button.disabled=false;}
}
/* Puts back only the files that a document refers to and the server does not have. */
async function ivuRestore(input){
  const file=input.files[0];input.value='';if(!file)return;const note=document.getElementById('ivuBackupNote'),say=t=>{if(note)note.textContent=t;};
  const bad=()=>Error(ivuT('Choose the ZIP saved with “Back up attached files”.','اختر ملف ZIP المحفوظ من «نسخ الملفات المرفقة احتياطيًا».'));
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
  return html.replace(/<\/div>\s*$/,`<p class="muted">${esc(ivuT('Legacy JSON and attachment ZIP are partial exports; they do not include all separate approval, fiscal or discussion records.','تصدير JSON وZIP القديم جزئي، ولا يتضمن كل سجلات الموافقات والفوترة الضريبية والمناقشات المحفوظة بشكل مستقل.'))}</p><div class="actions"><button type="button" class="ghost" onclick="ivuBackup(this)">${esc(ivuT('Export attached files (partial ZIP)','تصدير المرفقات (ZIP جزئي)'))}</button><label>${esc(ivuT('Restore attached files','استعادة الملفات المرفقة'))} <input type="file" accept=".zip,application/zip" onchange="ivuRestore(this)"></label> <span class="muted" id="ivuBackupNote" role="status"></span></div>${monthlyBackupPanel()}</div>`);
};}

/* Cloud capture is independent of the desktop, delivery needs the local runner. */
function monthlyBackupPanel(){
 setTimeout(()=>{const b=document.querySelector('[data-monthly-status-button]');if(b&&!b.dataset.checked){b.dataset.checked='1';monthlyBackupRefresh(b);}},0);
 return `<section class="card"><h4>${esc(ivuT('Monthly encrypted backup','النسخ الاحتياطي الشهري المشفر'))}</h4><p class="muted">${esc(ivuT('The server captures at the Saudi month-end. Your Windows recipient saves and verifies the encrypted package after reconnecting.','يلتقط الخادم النسخة في نهاية الشهر بتوقيت السعودية. يتولى جهاز ويندوز حفظ النسخة المشفرة والتحقق منها بعد الاتصال.'))}</p><button class="ghost" type="button" data-monthly-status-button onclick="monthlyBackupRefresh(this)">${esc(ivuT('Check monthly backup status','فحص حالة النسخ الشهري'))}</button><div data-monthly-backup-output aria-live="polite"></div></section>`;
}
async function monthlyBackupCall(path,data){
 const r=await fetch('api/monthly-backup/'+path,{method:data?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:{'X-ERP':'1','Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})});
 const result=await r.json();if(!r.ok)throw Error(result.error||ivuT('Monthly backup unavailable','النسخ الشهري غير متاح'));return result;
}
async function monthlyBackupRefresh(button){
 const out=button.closest('section')?.querySelector('[data-monthly-backup-output]');if(!out||button.disabled)return;
 button.disabled=true;out.textContent=ivuT('Checking…','جارٍ التحقق…');
 try{
  const status=await monthlyBackupCall('status');
  if(!status.featureEnabled){
   out.textContent=ivuT('Activation is blocked pending verified recovery setup. Keep a separate company backup.','التفعيل محظور إلى حين استكمال إعداد الاستعادة والتحقق منه. احتفظ بنسخة مستقلة من بيانات الشركة.');
   if(status.storageWarning){const p=document.createElement('p');p.className='error';p.textContent=ivuT('Review free-hosting storage capacity before activating.','راجع سعة الاستضافة المجانية قبل التفعيل.');out.append(p);}
   if(Number.isFinite(status.storageBytes)){const p=document.createElement('p');p.textContent=ivuT('Server storage used','مساحة الخادم المستخدمة')+': '+(status.storageBytes/1048576).toFixed(1)+' MiB';out.append(p);}
   return;
  }
  const names={NOT_CONFIGURED:['Not configured','غير مهيأة'],AWAITING_LOCAL_PROOF:['Awaiting local folder verification','بانتظار التحقق من مجلد الحفظ'],RECIPIENT_VERIFIED:['Recipient verified','تم التحقق من جهاز الاستلام'],SCHEDULED:['Scheduled','مجدولة'],MISSED_CUTOFF:['Missed month-end checkpoint','فات موعد النسخة الشهرية'],PAUSED:['Paused','متوقفة'],RECIPIENT_REVOKED:['Recipient access revoked','تم إلغاء صلاحية جهاز الاستلام'],CAPTURED_PENDING_DELIVERY:['Captured; awaiting delivery','تم التقاط النسخة بانتظار التسليم'],CAPTURE_FAILED:['Capture failed — action required','فشل التقاط النسخة — يلزم التدخل']};
  const label=names[status.status]||['Unknown status','حالة غير معروفة'];
  out.innerHTML=`<p><strong>${esc(ivuT(...label))}</strong> · ${esc(ivuT('Pending delivery','بانتظار التسليم'))}: <bdi>${Number(status.pendingDelivery)||0}</bdi></p>
  ${status.overdue?`<p class="error">${esc(ivuT('Monthly checkpoint overdue. Review backup immediately.','تأخرت النسخة الشهرية. راجع النسخ الاحتياطي فورًا.'))}</p>`:''}
  ${status.missedMonths?.length?`<p class="error">${esc(ivuT('Missed historical cutoffs; late capture is not an exact historical backup.','فاتت مواعيد نسخ شهرية سابقة؛ النسخة المتأخرة ليست نسخة مطابقة لتلك التواريخ.'))} <bdi>${esc(status.missedMonths.map(x=>x.month).join(', '))}</bdi></p>`:''}
  ${status.recipientFailures?.length?`<p class="error">${esc(ivuT('Verified recipient reported missing/corrupt local package. Review retained copies.','أبلغ جهاز الاستلام عن نسخة محلية مفقودة أو تالفة. راجع النسخ المحفوظة.'))} <bdi>${esc(status.recipientFailures.map(x=>x.month).join(', '))}</bdi></p>`:''}
  ${status.pendingDeliveryOverdue?`<p class="error">${esc(ivuT('A captured package remains undelivered. Reconnect the recipient computer.','نسخة محفوظة على الخادم لم تُسلّم بعد. أعد توصيل جهاز الاستلام.'))}</p>`:''}
  ${status.storageWarning?`<p class="error">${esc(ivuT('Storage approaching the free-hosting safety ceiling. Review retention and verified external copies before activation or capture.','تقترب المساحة من الحد الآمن للاستضافة المجانية. راجع سياسة الاحتفاظ والنسخ الخارجية قبل التفعيل أو النسخ.'))}</p>`:''}
  ${status.error?`<p class="error"><bdi>${esc(status.error)}</bdi></p>`:''}
  <p>${esc(ivuT('Next cutoff (Saudi Arabia)','الموعد القادم بتوقيت السعودية'))}: <bdi>${esc(status.nextCutoff?new Date(status.nextCutoff).toLocaleString('en-GB',{timeZone:'Asia/Riyadh'}):'—')}</bdi></p>
  <p>${esc(ivuT('Server storage used / safety ceiling','مساحة الخادم المستخدمة / الحد الآمن'))}: <bdi>${status.storageBytes===null?'—':(status.storageBytes/1048576).toFixed(1)} / ${(status.storageSafetyCeilingBytes/1048576).toFixed(0)} MiB</bdi></p>
  <p class="muted">${esc(ivuT('Credential vault recovery and live restore are not verified by this package. Stored data and report configuration are preserved; derived reports are regenerated.','استعادة خزنة المفاتيح والاستعادة الحية غير مثبتتين بهذه النسخة. تحفظ البيانات المخزنة وإعدادات التقارير، وتُعاد التقارير المشتقة من البيانات.'))}</p>`;
  if(status.packages?.length){const list=document.createElement('ul');for(const p of status.packages){const item=document.createElement('li');item.textContent=p.month+' · '+ivuT('Revision','الإصدار')+' '+p.revision+' · '+(p.verified_at?ivuT('Recipient reports verified encrypted content','أبلغ جهاز الاستلام عن تحقق المحتوى المشفر'):ivuT('Awaiting folder delivery','بانتظار الحفظ بالمجلد'))+' · '+new Date(p.captured_at).toLocaleString('en-GB',{timeZone:'Asia/Riyadh'});if(p.released_at){item.append(document.createTextNode(' · '+ivuT('Temporary server copy released','حُررت النسخة المؤقتة من الخادم')));}
    else if(p.verified_at&&p.receipt_hash){const release=document.createElement('button');release.type='button';release.className='ghost';release.textContent=ivuT('Release server copy','تحرير النسخة المؤقتة من الخادم');
     release.onclick=async()=>{if(!confirm(ivuT('Confirm you independently verified TWO separate external copies. The temporary server copy will no longer be downloadable.','أكد أنك تحققت من نسختين خارجيتين مستقلتين. لن تبقى النسخة المؤقتة قابلة للتنزيل من الخادم.')))return;
      const code='RELEASE SERVER COPY '+p.month;
      if(prompt(ivuT('Type this exact confirmation: ','اكتب عبارة التأكيد التالية كما هي: ')+code)!==code)return;
      try{await monthlyBackupCall('release',{month:p.month,manifestHash:p.manifest_hash,receiptHash:p.receipt_hash,twoIndependentCopies:true,confirm:code});await monthlyBackupRefresh(button);}catch(err){toast(err.message,true);}};
     item.append(release);}
    list.append(item);}out.append(list);}
  if(!status.active&&!status.recipientVerified){
   const form=document.createElement('form');form.innerHTML=`<label>${esc(ivuT('Public enrollment JSON from Windows runner','ملف التهيئة العام JSON من برنامج ويندوز'))}<textarea required rows="4"></textarea></label><button type="submit">${esc(ivuT('Register recipient','تسجيل جهاز الاستلام'))}</button>`;
   form.onsubmit=async e=>{e.preventDefault();try{const config=JSON.parse(form.querySelector('textarea').value);await monthlyBackupCall('configure',{publicKey:config.publicKey,tokenHash:config.tokenHash,confirm:'CONFIGURE MONTHLY BACKUP'});await monthlyBackupRefresh(button);}catch(err){toast(err.message,true);}};out.append(form);
  }
  if(status.recipientVerified){const b=document.createElement('button');b.type='button';b.textContent=status.active?ivuT('Pause future captures','إيقاف النسخ القادمة مؤقتًا'):ivuT('Activate monthly capture','تفعيل النسخ الشهري');
   b.onclick=async()=>{if(!confirm(status.active?ivuT('Pause future captures? Existing evidence is retained.','إيقاف النسخ القادمة فقط؟ تبقى الأدلة السابقة محفوظة.'):ivuT('Activate server capture after the recipient folder was checked?','تفعيل نسخة الخادم الشهرية بعد التحقق من مجلد الاستلام؟')))return;
    try{await monthlyBackupCall(status.active?'deactivate':'activate',{confirm:status.active?'DEACTIVATE MONTHLY BACKUP':'ACTIVATE MONTHLY BACKUP'});await monthlyBackupRefresh(button);}catch(err){toast(err.message,true);}};out.append(b);
   const revoke=document.createElement('button');revoke.type='button';revoke.className='ghost';revoke.textContent=ivuT('Revoke recipient access','إلغاء صلاحية جهاز الاستلام');
   revoke.onclick=async()=>{if(!confirm(ivuT('Revoke the device token and pause future capture? Existing backups remain.','إلغاء رمز الجهاز وإيقاف النسخ القادمة؟ تبقى النسخ السابقة محفوظة.')))return;try{await monthlyBackupCall('revoke',{confirm:'REVOKE RECIPIENT ACCESS'});await monthlyBackupRefresh(button);}catch(err){toast(err.message,true);}};out.append(revoke);
  }
 }catch(e){out.textContent=ivuT('Monthly backup status is unavailable.','حالة النسخ الشهري غير متاحة.');}
 finally{button.disabled=false;}
}
