/* Sales, purchase and invoice update (24 Dec 2026), stage 6: attachments and history on documents.
   - An Attach button near the top of the sales order, the purchase order and the supplier timesheet (the customer
     invoice and the vendor bill have theirs beside the document; an expense has its receipt).
   - The sales order also lists the files of its invoices, purchase orders, vendor bills and supplier timesheets, with
     the source (owner's answer, 26 Dec 2026). The purchase order lists the files of its vendor bills and supplier
     timesheets. Linked files open for preview or download; they are removed where they belong.
   - Each upload and removal is recorded with the user and time: in the audit log, and in the history of the sales
     order or purchase order. A deleted supplier timesheet takes its files with it. */
const dfT=(en,ar)=>ERPText.language==='ar'?ar:en;
const DF={
  so:{key:'soAttachments',module:'sales',link:'soId',list:()=>S.salesOrders||[],label:['Sales order','أمر البيع']},
  po:{key:'poAttachments',module:'purchase',link:'poId',list:()=>S.purchaseOrders||[],label:['Purchase order','أمر الشراء']},
  sts:{key:'stsAttachments',module:'purchase',link:'stsId',list:()=>S.supplierTimesheets||[],label:['Supplier timesheet','كشف ساعات المورد']}
};
if(typeof workspaceFileRules!=='undefined'){
  workspaceFileRules.soAttachments={module:'sales',parents:()=>S.salesOrders||[],prefix:'satt',link:'soId'};
  workspaceFileRules.poAttachments={module:'purchase',parents:()=>S.purchaseOrders||[],prefix:'patt',link:'poId'};
  workspaceFileRules.stsAttachments={module:'purchase',parents:()=>S.supplierTimesheets||[],prefix:'tatt',link:'stsId'};
}
const dfUser=()=>window.ERPCloud?.state?.user?.name||window.ERPCloud?.state?.user?.username||'';
const dfOwn=(kind,id)=>(S[DF[kind].key]||[]).filter(a=>a[DF[kind].link]===id);
function dfHistory(kind,doc,text){
  auditLog(dfT(DF[kind].label[0],DF[kind].label[1]),doc.no||doc.id,text);
  if((kind==='so'||kind==='po')&&erpModuleWrite(DF[kind].module))(doc.notes||(doc.notes=[])).push({at:new Date().toISOString(),by:dfUser(),text});
}
// Files of linked documents: [key, file, source label, source number].
function dfLinked(kind,doc){
  const out=[],add=(key,files,en,ar,no)=>{for(const f of files)out.push({key,f,src:dfT(en,ar),no});};
  const pos=kind==='so'?(S.purchaseOrders||[]).filter(p=>p.soId===doc.id||(p.lines||[]).some(l=>doc.lines?.some(x=>x.id===l.soLineId))):kind==='po'?[doc]:[];
  if(kind==='so'){
    for(const i of (S.invoices||[]).filter(x=>x.soId===doc.id))add('invAttachments',(S.invAttachments||[]).filter(a=>a.invId===i.id),'Invoice','فاتورة',i.no);
    for(const p of pos)add('poAttachments',dfOwn('po',p.id),'Purchase order','أمر شراء',p.no);
  }
  for(const p of pos){
    for(const b of (S.bills||[]).filter(x=>x.poId===p.id))add('billAttachments',(S.billAttachments||[]).filter(a=>a.billId===b.id),'Vendor bill','فاتورة مورد',b.supplierInvNo?`${b.no} · ${b.supplierInvNo}`:b.no);
    for(const t of (S.supplierTimesheets||[]).filter(x=>x.poId===p.id))add('stsAttachments',dfOwn('sts',t.id),'Supplier timesheet','كشف ساعات مورد',t.no);
  }
  return out;
}
function dfBar(kind,doc){
  if(!doc||!DF[kind])return '';
  const own=dfOwn(kind,doc.id),linked=dfLinked(kind,doc),w=erpModuleWrite(DF[kind].module),big=ivuStored(DF[kind].key);
  const open=(key,f)=>`<button type="button" class="reg-link" onclick="previewWorkspaceFile('${key}','${esc(f.id)}')">📎 ${esc(f.name)}</button> <button type="button" class="ghost df-dl" onclick="downloadWorkspaceFile('${key}','${esc(f.id)}')" aria-label="${esc(dfT('Download','تنزيل'))}">⤓</button>`;
  const rows=[...own.map(f=>`<li data-df-own="${esc(f.id)}">${open(DF[kind].key,f)} <small class="muted">${esc([f.by,f.uploadedOn].filter(Boolean).join(' · '))}</small>${w?` <button type="button" class="ghost" data-df-remove="${esc(f.id)}" onclick="dfRemove('${kind}','${esc(f.id)}')">${esc(dfT('Remove','إزالة'))}</button>`:''}</li>`),
    ...linked.map(x=>`<li data-df-linked="${esc(x.key)}">${open(x.key,x.f)} <span class="so-pill so-grey">${esc(x.src)} ${esc(x.no||'')}</span></li>`)];
  return `<div class="df-bar" data-df="${kind}"><div class="df-head"><b>${esc(dfT('Attachments','المرفقات'))}</b> <span class="so-pill so-grey" data-df-count>${rows.length}</span>
    ${w?`<label class="df-add"><span>📎 ${esc(dfT('Attach','إرفاق'))}</span><input type="file" data-df-attach="${kind}" accept="${big?ivuAccept():'application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png'}"${big?' multiple':''} onchange="dfAttach('${kind}','${esc(doc.id)}',this)"></label>`:''}</div>${big&&w?ivuHint():''}${big?ivuBox(doc.id,''):''}
    ${rows.length?`<ul class="df-list">${rows.join('')}</ul>`:''}</div>`;
}
async function dfAttach(kind,id,input){
  const c=DF[kind],doc=c.list().find(x=>x.id===id),file=input?.files?.[0];if(!doc||!file)return;
  if(ivuStored(c.key)){ivuAdd(id,[['',input.files]],c.key);input.value='';return;}
  try{await saveWorkspaceFile(c.key,id,file,{by:dfUser()});
    atomicRun(()=>dfHistory(kind,doc,`${dfT('File attached','أُرفق ملف')}: ${file.name}`));
    render();toast(dfT('File attached','أُرفق الملف'));}
  catch(e){toast(e.message,true);render();}
}
async function dfRemove(kind,id){
  const c=DF[kind],f=(S[c.key]||[]).find(x=>x.id===id),doc=f&&c.list().find(x=>x.id===f[c.link]);if(!f)return;
  await removeWorkspaceFile(c.key,id);
  if(doc&&!(S[c.key]||[]).some(x=>x.id===id)){try{atomicRun(()=>dfHistory(kind,doc,`${dfT('File removed','أُزيل ملف')}: ${f.name}`));}catch(e){toast(e.message,true);}render();}
}
// A deleted supplier timesheet takes its files with it (the server refuses files without their document).
for(const name of ['tsDeleteGo','deleteSTS'])if(typeof window[name]==='function'){const base=window[name];window[name]=function(id){
  const keep=S.stsAttachments,files=(keep||[]).filter(a=>a.stsId===id);
  if(files.length)S.stsAttachments=keep.filter(a=>a.stsId!==id);
  const out=base.apply(this,arguments);
  if(files.length){if((S.supplierTimesheets||[]).some(t=>t.id===id))S.stsAttachments=keep;else auditLog(dfT('Supplier timesheet','كشف ساعات المورد'),id,`${dfT('Files removed with the timesheet','أُزيلت الملفات مع الكشف')}: ${files.map(f=>f.name).join(', ')}`);}
  return out;};}
