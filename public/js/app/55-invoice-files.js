/* Sales, purchase and invoice update (24 Dec 2026), stage 5: the customer invoice.
   - Two separate, optional attachment slots: Customer timesheet and Customer PO. They can be added on the invoice form
     or later beside the posted invoice; the PO file is carried from the order's last invoice when none is given.
   - The posted invoice shows the system's own invoice document beside it; messages and history move below.
   - Print / Save as PDF prints only the invoice. Send by Post prints the copy and records it in the order history.
   - Each upload and removal is recorded with the user and time (audit log and the sales order history). */
const ivfT=(en,ar)=>ERPText.language==='ar'?ar:en;
const IVF_SLOTS=[['timesheet','Customer timesheet','تايم شيت العميل'],['po','Customer PO','أمر شراء العميل']];
const ivfFiles=(invId,slot)=>(S.invAttachments||[]).filter(a=>a.invId===invId&&(slot?a.slot===slot:true));
const ivfUser=()=>window.ERPCloud?.state?.user?.name||window.ERPCloud?.state?.user?.username||'';
function ivfHistory(inv,text){
  auditLog('invoice',inv.no,text);
  const so=inv.soId&&(S.salesOrders||[]).find(x=>x.id===inv.soId);
  if(so&&erpModuleWrite('sales'))(so.notes||(so.notes=[])).push({at:new Date().toISOString(),by:ivfUser(),text:`${inv.no}: ${text}`});
}
const ivfSlotLabel=slot=>{if(slot==='invoicePdf')return ivfT('Saved invoice PDF','نسخة الفاتورة PDF');const s=IVF_SLOTS.find(x=>x[0]===slot);return s?ivfT(s[1],s[2]):ivfT('Other','أخرى');};

/* ---- the slots beside the posted invoice ---- */
function ivfSlotsHtml(inv){
  const w=erpModuleWrite('sales');
  return `<div class="ivf-slots" data-inv-slots>${IVF_SLOTS.map(([slot,en,ar])=>{const files=ivfFiles(inv.id,slot);
    return `<div class="ivf-slot" data-inv-slot="${slot}"><b>${esc(ivfT(en,ar))}</b> <small class="muted">${esc(ivfT('optional','اختياري'))}</small>
      ${files.map(a=>`<div class="ivf-file"><button type="button" class="reg-link" onclick="previewInvAttachment('${esc(a.id)}')">📎 ${esc(a.name)}</button> <button type="button" class="ghost" onclick="downloadInvAttachment('${esc(a.id)}')">${esc(ivfT('Download','تنزيل'))}</button>${w?` <button type="button" class="ghost" data-inv-remove="${esc(a.id)}" onclick="ivfRemove('${esc(a.id)}')">${esc(ivfT('Remove','إزالة'))}</button>`:''}</div>`).join('')}
      ${w?`<label class="ivf-add">${esc(files.length?ivfT('Replace or add','استبدال أو إضافة'):ivfT('Attach','إرفاق'))}<input type="file" data-inv-attach="${slot}" accept="${ivuAccept()}"${ivuOn()?' multiple':''} onchange="ivfAttach('${esc(inv.id)}','${slot}',this)"></label>${ivuHint()}`:''}${ivuOn()?ivuBox(inv.id,slot):''}</div>`;}).join('')}</div>`;
}
async function ivfAttach(invId,slot,input){
  const inv=(S.invoices||[]).find(x=>x.id===invId),file=input?.files?.[0];if(!inv||!file)return;
  if(ivuOn()){ivuAdd(invId,[[slot,input.files]]);input.value='';return;}
  try{if(slot==='invoicePdf'&&file.type!=='application/pdf')throw Error(ivfT('Choose the saved PDF','اختر ملف الفاتورة بصيغة PDF'));
    await saveWorkspaceFile('invAttachments',invId,file,{slot,by:ivfUser()});
    atomicRun(()=>ivfHistory(inv,`${ivfSlotLabel(slot)} ${ivfT('file attached','أُرفق ملف')}: ${file.name}`));
    render();toast(ivfT('File attached','أُرفق الملف'));}
  catch(e){toast(e.message,true);render();}
}
async function ivfRemove(id){
  const a=(S.invAttachments||[]).find(x=>x.id===id),inv=a&&(S.invoices||[]).find(x=>x.id===a.invId);if(!a)return;
  await removeWorkspaceFile('invAttachments',id);
  if(inv&&!(S.invAttachments||[]).some(x=>x.id===id)){try{atomicRun(()=>ivfHistory(inv,`${ivfSlotLabel(a.slot)} ${ivfT('file removed','أُزيل ملف')}: ${a.name}`));}catch(e){toast(e.message,true);}render();}
}

/* ---- the invoice document beside the posted invoice ---- */
const ivfDocCache=new Map();
function ivfDocHtml(inv){
  const key=inv.id+'|'+(inv.paid||0)+'|'+(inv.creditedBy||'')+'|'+ERPText.language;
  if(!ivfDocCache.has(key)){let html='';try{html=avCaptureDoc(()=>printDoc(inv.id,'inv',true));}catch(e){console.warn('invoice document',e);}ivfDocCache.set(key,html);}
  return ivfDocCache.get(key);
}
function invDocAside(inv){
  // The A4 page is scaled to the width of the side panel (preview only; printing uses the full page).
  const html=ivfDocHtml(inv).replace('</head>','<style>@media screen{html{zoom:.62}}</style></head>');
  return `<aside class="od-chatter av-vendor-doc ivf-doc" data-inv-doc><div class="od-chatter-tabs"><span class="on">${esc(ivfT('Invoice','الفاتورة'))}</span></div>
    ${ivfSlotsHtml(inv)}
    ${ivfArchive(inv)}
    ${html?`<iframe class="av-doc" sandbox="allow-same-origin" title="${esc(inv.no)}" srcdoc="${esc(html)}"></iframe>`:`<p class="muted">${esc(ivfT('The invoice document could not be shown. Use Print / Save as PDF.','تعذّر عرض مستند الفاتورة. استخدم طباعة / حفظ PDF.'))}</p>`}</aside>`;
}

/* ---- Send by Post ---- */
function invSendByPost(id){
  const inv=(S.invoices||[]).find(x=>x.id===id);if(!inv)return;
  printDoc(id,'inv');
  try{atomicRun(()=>ivfHistory(inv,ivfT('Sent by post (printed copy)','أُرسلت بالبريد (نسخة مطبوعة)')));render();toast(ivfT('Recorded: sent by post','سُجّل: أُرسلت بالبريد'));}
  catch(e){toast(e.message,true);}
}

/* ---- files on the invoice form ---- */
if(typeof saveInv==='function'){const ivfSaveBase=saveInv;saveInv=function(e){
  const form=e.target,action=e.submitter?.value||'draft';
  const picks=action==='finalize'?IVF_SLOTS.map(([slot])=>[slot,[...(form.querySelector(`[data-inv-file="${slot}"]`)?.files||[])]]).filter(x=>x[1].length):[];
  const soId=form.elements.soId?.value||'',before=new Set((S.invoices||[]).map(x=>x.id));
  const out=ivfSaveBase.apply(this,arguments);
  const inv=action==='finalize'&&(S.invoices||[]).find(x=>!before.has(x.id)&&x.soId===soId);
  if(inv)(async()=>{
    if(ivuOn())ivuAdd(inv.id,picks);
    else for(const [slot,[file]] of picks){try{await saveWorkspaceFile('invAttachments',inv.id,file,{slot,by:ivfUser()});atomicRun(()=>ivfHistory(inv,`${ivfSlotLabel(slot)} ${ivfT('file attached','أُرفق ملف')}: ${file.name}`));}catch(x){toast(x.message,true);}}
    // No PO file given: the order's last invoice with the same PO number lends its file.
    if(!picks.some(([slot])=>slot==='po')&&erpModuleWrite('sales')){
      const prev=(S.invoices||[]).filter(x=>x.soId===inv.soId&&x.id!==inv.id&&(x.cpoNo||'')===(inv.cpoNo||'')).reverse().map(x=>ivfFiles(x.id,'po').at(-1)).find(Boolean);
      if(prev){try{atomicRun(()=>{(S.invAttachments||(S.invAttachments=[])).push({...prev,id:uid('iatt'),invId:inv.id,uploadedOn:today(),by:ivfUser(),copiedFrom:prev.invId});ivfHistory(inv,`${ivfT('Customer PO file carried from the last invoice','نُقل ملف أمر شراء العميل من آخر فاتورة')}: ${prev.name}`);});}catch(x){toast(x.message,true);}}
    }
    render();
  })();
  return out;};}

/* Display a saved PDF separately from the system print preview; never replace the invoice source. */
function ivfArchive(inv){
  const files=ivfFiles(inv.id,'invoicePdf').filter(a=>a.mime==='application/pdf');
  const w=erpModuleWrite('sales');
  if(!files.length&&!w)return '';
  const last=files.at(-1);
  if(last)queueMicrotask(()=>ivfRenderOriginal(last));
  return `<div class="ivf-slot"><b>${esc(ivfSlotLabel('invoicePdf'))}</b>
    ${files.map(a=>`<div><button type="button" class="reg-link" onclick="previewInvAttachment('${esc(a.id)}')">${esc(a.name)}</button>
      <button type="button" class="ghost" onclick="downloadInvAttachment('${esc(a.id)}')">${esc(ivfT('Download','تنزيل'))}</button>
      ${w?`<button type="button" class="ghost" onclick="ivfRemove('${esc(a.id)}')">${esc(ivfT('Remove','إزالة'))}</button>`:''}</div>`).join('')}
    ${w?`<label class="ivf-add">${esc(ivfT('Attach saved PDF','إرفاق نسخة PDF المحفوظة'))}<input type="file" accept="application/pdf" onchange="ivfAttach('${esc(inv.id)}','invoicePdf',this)"></label>`:''}${ivuOn()?ivuBox(inv.id,'invoicePdf'):''}
    ${last?`<div id="ivf-pdf-${esc(last.id)}" style="max-height:65vh;overflow:auto"></div><small>${esc(ivfT('System print preview','معاينة طباعة النظام'))}</small>`:''}
  </div>`;
}
async function ivfRenderOriginal(file){
  const box=document.getElementById('ivf-pdf-'+file.id);
  if(!box||box.childElementCount||location.protocol==='file:')return;
  let task;
  try{
    task=await loadCustomerPoPdf(await workspaceFileBytes(file));
    const pdf=await task.promise;
    for(let i=1;i<=Math.min(3,pdf.numPages)&&box.isConnected;i++){
      const page=await pdf.getPage(i),base=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:Math.min(1200/base.width,1800/base.height)});
      const canvas=document.createElement('canvas');canvas.width=viewport.width;canvas.height=viewport.height;
      canvas.style.width='100%';box.append(canvas);
      await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    }
    if(pdf.numPages>3)box.append(ivfT('Open the file to see all pages.','افتح الملف لعرض جميع الصفحات.'));
  }catch{box.textContent=ivfT('Open the file to view the saved PDF.','افتح الملف لعرض النسخة المحفوظة.');}
  finally{closeCustomerPoPdf(task);}
}
