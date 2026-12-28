/* The customer invoice: its document and supporting files.
   - One paperclip attaches any supporting file of an issued invoice (also optional on the invoice form).
   - The posted invoice opens on the system's own invoice document; Next page goes through the attached files.
   - Print / Save as PDF prints only the invoice. Send by Post prints the copy and records it in the order history.
   - Each upload and removal is recorded with the user and time (audit log and the sales order history). */
const ivfT=(en,ar)=>ERPText.language==='ar'?ar:en;
const ivfFiles=(invId,slot)=>(S.invAttachments||[]).filter(a=>a.invId===invId&&(slot?a.slot===slot:true));
const ivfUser=()=>window.ERPCloud?.state?.user?.name||window.ERPCloud?.state?.user?.username||'';
function ivfHistory(inv,text){
  auditLog('invoice',inv.no,text);
  const so=inv.soId&&(S.salesOrders||[]).find(x=>x.id===inv.soId);
  if(so&&erpModuleWrite('sales'))(so.notes||(so.notes=[])).push({at:new Date().toISOString(),by:ivfUser(),text:`${inv.no}: ${text}`});
}
// Files added before the single paperclip keep the kind they were given.
const IVF_KINDS={timesheet:['Customer timesheet','تايم شيت العميل'],po:['Customer PO','أمر شراء العميل'],invoicePdf:['Saved invoice PDF','نسخة الفاتورة PDF']};
const ivfSlotLabel=slot=>IVF_KINDS[slot]?ivfT(...IVF_KINDS[slot]):'';
const ivfNote=(slot,en,ar,name)=>`${ivfSlotLabel(slot)?ivfSlotLabel(slot)+' '+ivfT(en.toLowerCase(),ar):ivfT(en,ar)}: ${name}`;
const IVF_CLIP='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/></svg>';

async function ivfAttach(invId,input){
  const inv=(S.invoices||[]).find(x=>x.id===invId),files=[...input?.files||[]];if(!inv||!files.length)return;
  if(ivuOn()){ivuAdd(invId,[['',files]]);input.value='';return;}
  try{await saveWorkspaceFile('invAttachments',invId,files[0],{by:ivfUser()});
    atomicRun(()=>ivfHistory(inv,ivfNote('','File attached','أُرفق ملف',files[0].name)));
    render();toast(ivfT('File attached','أُرفق الملف'));}
  catch(e){toast(e.message,true);render();}
}
async function ivfRemove(id){
  const a=(S.invAttachments||[]).find(x=>x.id===id),inv=a&&(S.invoices||[]).find(x=>x.id===a.invId);if(!a)return;
  await removeWorkspaceFile('invAttachments',id);
  if(inv&&!(S.invAttachments||[]).some(x=>x.id===id)){try{atomicRun(()=>ivfHistory(inv,ivfNote(a.slot,'File removed','أُزيل ملف',a.name)));}catch(e){toast(e.message,true);}render();}
}

/* ---- page 1 is the invoice document, each attached file is one more page ---- */
const ivfDocCache=new Map();
function ivfDocHtml(inv){
  const key=inv.id+'|'+(inv.paid||0)+'|'+(inv.creditedBy||'')+'|'+ERPText.language;
  if(!ivfDocCache.has(key)){let html='';try{html=avCaptureDoc(()=>printDoc(inv.id,'inv',true));}catch(e){console.warn('invoice document',e);}ivfDocCache.set(key,html);}
  return ivfDocCache.get(key);
}
let ivfAt={id:'',page:0};
function ivfReset(){ivfAt={id:'',page:0};}
function ivfTurn(invId,step){
  const inv=(S.invoices||[]).find(x=>x.id===invId),aside=document.querySelector('[data-inv-doc]');if(!inv||!aside)return;
  ivfAt={id:invId,page:(ivfAt.id===invId?ivfAt.page:0)+step};aside.outerHTML=invDocAside(inv);
}
function ivfInvoicePage(inv){
  if(inv?.localFiscalTestOnly)return `<p class="muted">${esc(ivfT('Internal fiscal test. Customer delivery is disabled.','اختبار مالي داخلي. التسليم للعملاء معطل.'))}</p>`;
  // The A4 page is scaled to the width of the side panel (preview only; printing uses the full page).
  const html=ivfDocHtml(inv).replace('</head>','<style>@media screen{html{zoom:.62}}</style></head>');
  return html?`<iframe class="av-doc" sandbox="allow-same-origin" title="${esc(inv.no)}" srcdoc="${esc(html)}"></iframe>`:`<p class="muted">${esc(ivfT('The invoice document could not be shown. Use Print / Save as PDF.','تعذّر عرض مستند الفاتورة. استخدم طباعة / حفظ PDF.'))}</p>`;
}
function ivfFilePage(file,w){
  const kind=ivfSlotLabel(file.slot),shown=/^image\/|^application\/pdf$/.test(file.mime);
  if(shown)queueMicrotask(()=>ivfShowFile(file));
  return `<div class="ivf-file"><button type="button" class="reg-link" onclick="previewInvAttachment('${esc(file.id)}')"><bdi>${esc(file.name)}</bdi></button>${kind?` <small class="muted">${esc(kind)}</small>`:''}
      <button type="button" class="ghost" onclick="downloadInvAttachment('${esc(file.id)}')">${esc(ivfT('Download','تنزيل'))}</button>${w?` <button type="button" class="ghost" data-inv-remove="${esc(file.id)}" onclick="ivfRemove('${esc(file.id)}')">${esc(ivfT('Remove','إزالة'))}</button>`:''}</div>
    ${shown?`<div class="ivf-page" id="ivf-pdf-${esc(file.id)}"></div>`:`<p class="muted">${esc(ivfT('Word and Excel files open in their own app. Use Download.','تُفتح ملفات Word وExcel في تطبيقاتها. استخدم تنزيل.'))}</p>`}`;
}
async function ivfShowFile(file){
  if(file.mime==='application/pdf')return ivfRenderPdf(file,30);
  const box=document.getElementById('ivf-pdf-'+file.id);if(!box)return;
  try{
    const url=URL.createObjectURL(new Blob([await workspaceFileBytes(file)],{type:file.mime})),img=new Image();
    img.alt=file.name;img.onload=img.onerror=()=>URL.revokeObjectURL(url);img.src=url;box.replaceChildren(img);
  }catch(e){box.textContent=e.message;}
}
function invDocAside(inv){
  const w=erpModuleWrite('sales'),files=ivfFiles(inv.id),total=files.length+1;
  const page=Math.max(0,Math.min(ivfAt.id===inv.id?ivfAt.page:0,files.length));ivfAt={id:inv.id,page};
  const turn=(step,label,off)=>`<button type="button" class="ghost" data-inv-turn="${step}"${off?' disabled':''} onclick="ivfTurn('${esc(inv.id)}',${step})">${esc(label)}</button>`;
  const tip=ivfT('Attach supporting files','إرفاق مستندات داعمة')+(ivuOn()?' · '+ivuHint().replace(/<[^>]*>/g,''):'');
  return `<aside class="od-chatter av-vendor-doc ivf-doc" data-inv-doc>
    <div class="ivf-bar"><div class="od-chatter-tabs"><span class="on">${esc(page?ivfT('Attachment','مرفق'):ivfT('Invoice','الفاتورة'))}</span></div>
      ${files.length?`<div class="ivf-pager">${turn(-1,'‹ '+ivfT('Previous','السابق'),!page)}<bdi data-inv-page>${page+1} / ${total}</bdi>${turn(1,ivfT('Next page','الصفحة التالية')+' ›',page===files.length)}</div>`:''}
      ${w?`<label class="ivf-clip" title="${esc(tip)}">${IVF_CLIP}${files.length?`<span>${files.length}</span>`:''}<input type="file" data-inv-attach aria-label="${esc(tip)}" accept="${ivuAccept()}"${ivuOn()?' multiple':''} onchange="ivfAttach('${esc(inv.id)}',this)"></label>`:''}</div>
    ${ivuOn()?ivuBox(inv.id,''):''}
    ${page?ivfFilePage(files[page-1],w):ivfInvoicePage(inv)}</aside>`;
}

/* ---- Send by Post ---- */
function invSendByPost(id){
  const inv=(S.invoices||[]).find(x=>x.id===id);if(!inv)return;
  if(inv.localFiscalTestOnly)return toast(ivfT('Fiscal test documents cannot be delivered.','لا يمكن تسليم مستندات الاختبار المالي.'),true);
  printDoc(id,'inv');
  try{atomicRun(()=>ivfHistory(inv,ivfT('Sent by post (printed copy)','أُرسلت بالبريد (نسخة مطبوعة)')));render();toast(ivfT('Recorded: sent by post','سُجّل: أُرسلت بالبريد'));}
  catch(e){toast(e.message,true);}
}

/* ---- files on the invoice form ---- */
if(typeof saveInv==='function'){const ivfSaveBase=saveInv;saveInv=function(e){
  const form=e.target,action=e.submitter?.value||'draft';
  const picks=action==='finalize'?[...(form.querySelector('[data-inv-file]')?.files||[])]:[];
  const soId=form.elements.soId?.value||'',before=new Set((S.invoices||[]).map(x=>x.id));
  const out=ivfSaveBase.apply(this,arguments);
  const inv=action==='finalize'&&(S.invoices||[]).find(x=>!before.has(x.id)&&x.soId===soId);
  if(inv&&picks.length)(async()=>{
    if(ivuOn())ivuAdd(inv.id,[['',picks]]);
    else for(const file of picks){try{await saveWorkspaceFile('invAttachments',inv.id,file,{by:ivfUser()});atomicRun(()=>ivfHistory(inv,ivfNote('','File attached','أُرفق ملف',file.name)));}catch(x){toast(x.message,true);}}
    render();
  })();
  return out;};}

/* A saved PDF drawn page by page inside the screen (also used beside a vendor bill). */
async function ivfRenderPdf(file,max=3){
  const box=document.getElementById('ivf-pdf-'+file.id);
  if(!box||box.childElementCount||location.protocol==='file:')return;
  let task;
  try{
    task=await loadCustomerPoPdf(await workspaceFileBytes(file));
    const pdf=await task.promise;
    for(let i=1;i<=Math.min(max,pdf.numPages)&&box.isConnected;i++){
      const page=await pdf.getPage(i),base=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:Math.min(1200/base.width,1800/base.height)});
      const canvas=document.createElement('canvas');canvas.width=viewport.width;canvas.height=viewport.height;
      canvas.style.width='100%';box.append(canvas);
      await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    }
    if(pdf.numPages>max)box.append(ivfT('Open the file to see all pages.','افتح الملف لعرض جميع الصفحات.'));
  }catch{box.textContent=ivfT('Open the file to view the saved PDF.','افتح الملف لعرض النسخة المحفوظة.');}
  finally{closeCustomerPoPdf(task);}
}
