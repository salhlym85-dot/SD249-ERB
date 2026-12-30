/* Render the existing print layouts in the workspace, preserving the normal print entry points. */
function openErpDocumentDialog(title){
  const dialog=document.createElement('dialog');
  dialog.className='erp-doc-preview';
  dialog.setAttribute('aria-label',title);
  const head=document.createElement('header');
  head.className='erp-doc-preview-head';
  const heading=document.createElement('h2');
  heading.textContent=title;
  const tools=document.createElement('div');
  tools.className='inline';
  const close=document.createElement('button');
  close.type='button';
  close.className='ghost';
  close.textContent=ERPText.text('Close');
  close.addEventListener('click',()=>dialog.close());
  tools.append(close);
  head.append(heading,tools);
  dialog.append(head);
  document.body.append(dialog);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.showModal();
  return {dialog,tools};
}
// A sandboxed srcdoc document has an opaque origin: it cannot send the
// workspace's SameSite=Strict session or load its same-origin protected assets.
// Read this one approved invoice logo in the authenticated parent, then embed it.
// Do not relax the iframe's isolation, cookies, CORP or private asset routing.
let invoicePreviewLogoPromise;
function invoicePreviewLogo(url){
  if(!invoicePreviewLogoPromise){
    invoicePreviewLogoPromise=fetch(url,{credentials:'same-origin'}).then(response=>{
      if(!response.ok||!/^image\/png(?:;|$)/i.test(response.headers.get('Content-Type')||''))throw Error('Invoice logo unavailable');
      return response.blob();
    }).then(blob=>new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(String(reader.result));
      reader.onerror=()=>reject(reader.error||Error('Invoice logo unavailable'));
      reader.readAsDataURL(blob);
    })).catch(error=>{invoicePreviewLogoPromise=null;throw error;});
  }
  return invoicePreviewLogoPromise;
}
function showErpDocument(html){
  const {dialog}=openErpDocumentDialog(ERPText.text('Document preview'));
  const frame=document.createElement('iframe');
  frame.className='erp-doc-preview-frame';
  frame.title=ERPText.text('Document preview');
  frame.setAttribute('sandbox','allow-scripts allow-modals');
  const url=new URL('login-assets/sumou-invoice.png',document.baseURI);
  const source='src="'+esc(url.href)+'"';
  const mount=content=>{
    if(!dialog.open)return;
    frame.srcdoc=content;
    dialog.append(frame);
  };
  if(/^https?:$/.test(url.protocol)&&html.includes(source)){
    const status=document.createElement('p');
    status.setAttribute('role','status');
    status.textContent=ERPText.text('Loading invoice logo…');
    dialog.append(status);
    invoicePreviewLogo(url.href).then(data=>{
      status.remove();
      mount(html.split(source).join('src="'+esc(data)+'"'));
    }).catch(()=>{
      if(dialog.open)status.textContent=ERPText.text('Could not load the invoice logo. Close and reopen the preview to retry.');
    });
  }else mount(html);
  return dialog;
}
function erpPreviewButton(handler,id=''){
  return '<button type="button" class="ghost" data-doc-preview data-id="'+esc(id)+'" onclick="'+esc(handler)+'">'+esc(ERPText.text('Preview'))+'</button> ';
}
async function previewOriginalPo(file,content_=null){
  const bytes=()=>content_?content_.slice():ERPPoAttachment.bytes(file);
  const url=URL.createObjectURL(new Blob([bytes()],{type:file.mime}));
  const {dialog,tools}=openErpDocumentDialog(file.name);
  const download=document.createElement('a');
  download.className='ghost';
  download.href=url;
  download.download=file.name;
  download.textContent=ERPText.text('Download');
  tools.prepend(download);
  dialog.addEventListener('close',()=>URL.revokeObjectURL(url),{once:true});
  const content=document.createElement('div');
  content.className='erp-doc-preview-page';
  dialog.append(content);
  if(!/^image\/|^application\/pdf$/.test(file.mime)){
    const note=document.createElement('p');
    note.textContent=ERPText.text('Word and Excel files open in their own app. Download the file to view it.');
    content.append(note);
    return;
  }
  if(file.mime!=='application/pdf'){
    const image=document.createElement('img');
    image.src=url;
    image.alt=file.name;
    content.append(image);
    return;
  }
  if(location.protocol==='file:'){
    const open=document.createElement('a');
    open.href=url;
    open.target='_blank';
    open.rel='noopener noreferrer';
    open.textContent=ERPText.text('Open PDF');
    content.append(open);
    return;
  }

  const status=document.createElement('span');
  status.setAttribute('role','status');
  status.textContent=ERPText.text('Loading PDF…');
  content.append(status);
  let task,renderTask;
  dialog.addEventListener('close',()=>{renderTask?.cancel();closeCustomerPoPdf(task);},{once:true});
  try{
    task=await loadCustomerPoPdf(bytes());
    if(!dialog.open){closeCustomerPoPdf(task);return;}
    const pdf=await task.promise;
    if(!dialog.open)return;
    const prev=document.createElement('button'),next=document.createElement('button'),counter=document.createElement('span');
    prev.type=next.type='button';
    prev.className=next.className='ghost';
    prev.textContent=ERPText.text('Previous');
    next.textContent=ERPText.text('Next');
    tools.prepend(prev,counter,next);
    let number=1;
    async function draw(){
      prev.disabled=next.disabled=true;
      counter.textContent=number+' / '+pdf.numPages;
      try{
        const page=await pdf.getPage(number);
        if(!dialog.open)return;
        const viewport=page.getViewport({scale:1});
        const scale=Math.min(2, Math.max(1,(content.clientWidth-28)/viewport.width));
        const fit=page.getViewport({scale});
        const canvas=document.createElement('canvas');
        canvas.width=Math.min(2400,Math.ceil(fit.width));
        canvas.height=Math.min(3000,Math.ceil(fit.height));
        const actual=page.getViewport({scale:Math.min(canvas.width/viewport.width,canvas.height/viewport.height)});
        renderTask=page.render({canvas,viewport:actual});
        await renderTask.promise;
        if(!dialog.open)return;
        content.replaceChildren(canvas);
        content.scrollTop=0;
        page.cleanup();
      }catch(err){
        if(dialog.open){status.textContent=ERPText.text('Could not preview this PDF. You can download the original.');content.replaceChildren(status);}
      }finally{
        renderTask=null;
        prev.disabled=number<=1;
        next.disabled=number>=pdf.numPages;
      }
    }
    prev.onclick=()=>{if(number>1){number--;draw();}};
    next.onclick=()=>{if(number<pdf.numPages){number++;draw();}};
    await draw();
  }catch(err){
    if(dialog.open)status.textContent=ERPText.text('Could not preview this PDF. You can download the original.');
  }
}

const workspaceFileRules={
  invAttachments:{module:'sales',parents:()=>S.invoices,prefix:'iatt',link:'invId'},
  billAttachments:{module:'purchase',parents:()=>[...(S.bills||[]),...(S.billDrafts||[])],prefix:'batt',link:'billId'},
  employeeDocs:{module:'hr',parents:()=>S.employees,prefix:'doc',link:'empId'}
};
async function waitForWorkspaceFileSave(key,id,present){
  if(!window.ERPCloud?.active){await idbWriteQueue;return;}
  const cloud=ERPCloud.state,deadline=Date.now()+15000;
  while((cloud.pending||cloud.sending)&&!cloud.conflict&&!cloud.offline&&!cloud.locked&&Date.now()<deadline){
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  if(cloud.conflict||cloud.offline||cloud.locked||!cloud.remote||
     !!cloud.remote[key]?.some(record=>record.id===id)!==present)
    throw Error('The server has not confirmed this file change. Check the connection and the saved record.');
}
async function saveWorkspaceFile(key,parentId,file,details={}){
  const rule=workspaceFileRules[key];
  if(!erpModuleWrite(rule.module))throw Error('Edit permission is required.');
  if(!file)throw Error('Choose a PDF, JPG or PNG file');
  const upload=await ERPPoAttachment.fromFile(file);
  const id=uid(rule.prefix);
  atomicRun(()=>{
    if(!rule.parents()?.some(record=>record.id===parentId))throw Error('The record for this file is no longer available.');
    (S[key]||=[]).push({...details,...upload,id,[rule.link]:parentId,size:file.size,uploadedOn:today()});
  });
  if(folderHandle&&!needsReconnect)scheduleFolderSave();
    await waitForWorkspaceFileSave(key,id,true);
}
async function removeWorkspaceFile(key,id){
  try{
    if(!erpModuleWrite(workspaceFileRules[key].module)||!S[key]?.some(record=>record.id===id))return;
    if(!confirm(ERPText.text('Remove this attached file?')))return;
    atomicRun(()=>{S[key]=S[key].filter(record=>record.id!==id);});
    if(folderHandle&&!needsReconnect)scheduleFolderSave();
    await waitForWorkspaceFileSave(key,id,false);
    render();toast('Attachment removed');
  }catch(err){toast(err.message,true);}
}
async function previewWorkspaceFile(key,id){
  try{
    const file=S[key]?.find(record=>record.id===id);
    if(file)await previewOriginalPo(file);
  }catch(err){toast(err.message,true);}
}
function downloadWorkspaceFile(key,id){
  try{
    const file=S[key]?.find(record=>record.id===id);
    if(file)saveFile(file.name,new Blob([ERPPoAttachment.bytes(file)],{type:file.mime}));
  }catch(err){toast(err.message,true);}
}
function wfOpenAttachment(id){
  if(!canView('cpo'))return;
  const attachment=S.customerPos.find(record=>record.id===id)?.sourceAttachment;
  if(!attachment)return toast('Attachment unavailable',true);
  previewOriginalPo(attachment).catch(err=>toast(err.message,true));
}



function previewGoodsReceipt(id){
  if(!canView('grn'))return;
  const receipt=(S.poReceipts||[]).find(record=>record.id===id);
  if(!receipt)return toast('Document not found',true);
  const po=S.purchaseOrders.find(record=>record.id===receipt.poId);
  const label=key=>esc(ERPText.text(key));
  const rows=(receipt.lines||[]).map(line=>{
    const item=po?.lines.find(value=>value.id===line.poLineId);
    return '<tr><td dir="auto">'+esc(item?.desc||line.desc||'')+'</td><td>'+esc(item?.unit||line.unit||'')+
      '</td><td>'+esc(line.qty)+'</td></tr>';
  }).join('');
  // Each label and its value are separate cells (dxKV draws a cell per entry); labels are bilingual like the other
  // printed documents. Before 23 Dec 2026 the values were missing from this print.
  dxOpen(receipt.no,'<h1>GOODS RECEIPT | سند استلام بضائع</h1>'+dxKV([
    [{k:'Receipt no. | رقم السند'},{v:'<b>'+esc(receipt.no)+'</b>'},{k:'Date | التاريخ'},{v:esc(receipt.date)}],
    [{k:'Purchase order | أمر الشراء'},{v:esc(po?.no||receipt.poNo)},{k:'Supplier | المورد'},{v:esc(supName(receipt.supplierId))}],
    [{k:'Supplier delivery note | إشعار تسليم المورد'},{v:esc(receipt.ref||'—')},{k:'Delivered to | مكان التسليم'},{v:receipt.direct?'Customer site | موقع العميل':'Our yard | ساحتنا'}],
    [{k:'Note | ملاحظة'},{v:esc(receipt.note||receipt.dnNo||'—'),span:3}]
  ])+'<table class="grid"><thead><tr><th>Description | الوصف</th><th>Unit | الوحدة</th><th class="r">Received | المستلم</th></tr></thead><tbody>'+
    rows.replace(/<td>([^<]*)<\/td><\/tr>/g,'<td class="r">$1</td></tr>')+'</tbody></table>'+dxSig(['Received by | المستلم','Store keeper | أمين المستودع','Approved by | الاعتماد']),true);
}
