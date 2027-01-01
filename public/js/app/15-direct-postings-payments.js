/* ---------- post invoices and bills directly (no sales order / purchase order) ---------- */
function directInvCard(){
  const t=today();
  if(!showing('dinv')) return `<div class="card"><p class="muted">Post an invoice without a sales order: <button class="ghost" onclick="toggleNew('dinv')">${ERPText.markupLabel("Post invoice directly")}</button></p></div>`;
  const opts=partySelectOptions('cust',directInvDrafts().find(d=>d.id===directInvDraftEdit)?.customerId);
  return `<div class="card"><h3>${ERPText.markupLabel("Post invoice directly (no sales order)")}</h3>
    <form onsubmit="return saveInvDirect(event)">
      <div class="grid">
        <label>${ERPText.markupLabel("Customer")}<select name="customerId" data-party-lookup required><option value="">${ERPText.markupLabel("Select…")}</option>${opts}</select></label>
        <label>${ERPText.markupLabel("Invoice date")}<input type="date" name="date" value="${t}" required></label>
        <label>${ERPText.markupLabel("Retention % withheld by client")}<input type="number" name="retPct" value="0" min="0" max="100" step="0.5"></label>
        ${bankSelectField()}
        <label>${ERPText.markupLabel("Note")}<input name="note"></label>
      </div>
      <div class="grid"><label>${ERPText.markupLabel("Ship from warehouse")}<select name="whId">${whOptions(invCfg().defaultWh)}</select></label></div>
      <h3>${ERPText.markupLabel("Lines (excl. VAT)")}</h3>
      ${zatcaDraftFields(directInvDrafts().find(x=>x.id===directInvDraftEdit)?.zatcaDraft)}
      ${commercialUnitChoices()}<div class="lines" id="dinvL" data-type="revenue" data-any="1"></div>
      <div class="actions"><button type="button" class="ghost" onclick="addLine('dinvL')">${ERPText.markupLabel("+ Add line")}</button><button name="action" value="draft" type="submit" class="ghost">${ERPText.markupLabel("Save as draft")}</button><button name="action" value="printdraft" type="submit" class="ghost">${ERPText.markupLabel("Preview draft")}</button><button name="action" value="proforma" type="submit" class="ghost">${ERPText.markupLabel("Proforma (preview)")}</button><button name="action" value="finalize" type="submit">${ERPText.markupLabel("Finalize &amp; submit")}</button><button type="button" class="ghost" onclick="toggleNew('dinv')">${ERPText.markupLabel("Discard")}</button></div>
    </form></div>`;
}
function directBillCard(){
  const t=today();
  if(!showing('dbill')) return `<div class="card"><p class="muted">Post a vendor bill without a purchase order: <button class="ghost" onclick="toggleNew('dbill')">${ERPText.markupLabel("Post bill directly")}</button></p></div>`;
  const opts=partyChoices(S.suppliers,billDrafts().find(d=>d.id===billDraftEdit)?.supplierId).map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('');
  return `<div class="card"><h3>${ERPText.markupLabel("Post vendor bill directly (no purchase order)")}</h3>
    <form onsubmit="return saveBillDirect(event)">
      <div class="grid">
        <label>${ERPText.markupLabel("Supplier")}<select name="supplierId" required><option value="">${ERPText.markupLabel("Select…")}</option>${opts}</select></label>
        ${billNoField()}<label>${ERPText.markupLabel("Supplier invoice no.")}<input name="supplierInvNo" required></label>
        <label>${ERPText.markupLabel("Bill date")}<input type="date" name="date" value="${t}" required></label>
        <label>${ERPText.markupLabel("Note")}<input name="note"></label>
        <label>${ivuOn()?esc(ivuT("Vendor's invoice file, required to post",'ملف فاتورة المورد، مطلوب للترحيل')):ERPText.markupLabel("Vendor's invoice file (PDF, JPG or PNG), required to post")}<input type="file" name="billFile" accept="${ivuAccept()}"${ivuOn()?' multiple':''} data-bill-file></label>${ivuFormBox()}
      </div>
      <h3>${ERPText.markupLabel("Lines (excl. VAT)")}</h3>
      <div class="lines" id="dbillL" data-type="expense" data-any="1"></div>
      <div class="actions"><button type="button" class="ghost" onclick="addLine('dbillL')">${ERPText.markupLabel("+ Add line")}</button><button name="action" value="draft" type="submit" class="ghost">${ERPText.markupLabel("Save as draft")}</button><button name="action" value="finalize" type="submit">${ERPText.markupLabel("Finalize &amp; submit")}</button><button type="button" class="ghost" onclick="toggleNew('dbill')">${ERPText.markupLabel("Discard")}</button></div>
    </form></div>`;
}
function directInvDrafts(){return S.directInvoiceDrafts||(S.directInvoiceDrafts=[]);}
function finalizeDirectInvDraft(id){try{const r=directInvDrafts().find(x=>x.id===id);if(!r)throw new Error('Invoice draft not found');const inv=atomicRun(()=>{const posted=createInvoice({direct:true,customerId:r.customerId,date:r.date,retPct:r.retPct,note:r.note,lines:r.lines,bankId:r.bankId});S.directInvoiceDrafts=directInvDrafts().filter(x=>x.id!==id);return posted;});save();render();toast(`Invoice ${inv.no} finalized and posted`);}catch(err){toast(err.message,true);}}
function directInvDraftsCard(){const rows=directInvDrafts().slice().reverse().map(r=>`<tr><td>${esc(r.no)}</td><td>${r.date}</td><td>${esc(custName(r.customerId))}</td><td><span class="pill open">${ERPText.markupLabel("Draft · not posted")}</span></td><td class="inline"><button onclick="finalizeDirectInvDraft('${r.id}')">${ERPText.markupLabel("Finalize &amp; submit")}</button><button class="ghost" onclick="editDirectInvDraft('${r.id}')">${ERPText.markupLabel("Edit")}</button>${zatcaDraftButton('direct',r.id)}${erpPreviewButton(`printDraftDoc('direct','${r.id}','draft',true)`)}<button class="ghost" onclick="printDraftDoc('direct','${r.id}','draft')">${ERPText.markupLabel("Print draft")}</button> <button class="ghost" onclick="openEmailDoc('ddirect','${r.id}','draft')">${ERPText.markupLabel("Email")}</button><button class="ghost" onclick="printDraftDoc('direct','${r.id}','proforma')">${ERPText.markupLabel("Proforma")}</button> <button class="ghost" onclick="openEmailDoc('ddirect','${r.id}','proforma')">${ERPText.markupLabel("Email")}</button><button class="ghost" onclick="deleteDirectInvDraft('${r.id}')">${ERPText.markupLabel("Delete")}</button></td></tr>`).join('');return `<div class="card"><h3>${ERPText.markupLabel("Direct invoice drafts")}</h3><p class="muted">Unposted drafts do not create ledger entries or tax invoices.</p><table class="data"><tr><th>${ERPText.markupLabel("Draft ref.")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Customer")}</th><th>${ERPText.markupLabel("Status")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${rows||'<tr><td colspan="5" class="muted">No direct invoice drafts</td></tr>'}</table></div>`;}
function editDirectInvDraft(id){const r=directInvDrafts().find(x=>x.id===id);if(!r)return;directInvDraftEdit=id;ui.newOpen.dinv=true;render();const f=document.querySelector('form[onsubmit="return saveInvDirect(event)"]');if(!f)return;f.elements.customerId.value=r.customerId;f.elements.date.value=r.date;f.elements.retPct.value=r.retPct||0;if(r.bankId&&f.elements.bankId)f.elements.bankId.value=r.bankId;f.elements.note.value=r.note||'';zatcaDraftFill(f,r);if(f.elements.whId)f.elements.whId.value=r.whId||invCfg().defaultWh;fillLineEditor('dinvL',r.lines||[]);window.scrollTo({top:0,behavior:'smooth'});}
function deleteDirectInvDraft(id){if(!confirm('Delete this unposted invoice draft?'))return;S.directInvoiceDrafts=directInvDrafts().filter(x=>x.id!==id);save();render();toast('Invoice draft deleted');}
function saveInvDirect(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{const lines=readLines('dinvL'),action=e.submitter?.value||'finalize',old=directInvDraftEdit?directInvDrafts().find(x=>x.id===directInvDraftEdit):null;if(action==='printdraft'||action==='proforma'){dpOpen(dpHtml('direct',{customerId:f.customerId,date:f.date,retPct:f.retPct,note:f.note,bankId:f.bankId,lines},action==='proforma'?'proforma':'draft'));}else if(action==='draft'){const r={id:old?old.id:uid('idr'),no:old?old.no:nextNo('IDR'),customerId:f.customerId,date:f.date,retPct:f.retPct,note:f.note,bankId:f.bankId,lines,status:'draft',updatedOn:today(),whId:f.whId,zatcaDraft:zatcaDraftFromForm(f,old?.zatcaDraft)};if(old)Object.assign(old,r);else directInvDrafts().push(r);directInvDraftEdit='';ui.newOpen.dinv=false;save();render();toast(`${r.no} saved as draft`);}else{const inv=atomicRun(()=>{const posted=createInvoice({direct:true,customerId:f.customerId,date:f.date,retPct:f.retPct,note:f.note,bankId:f.bankId,lines,whId:f.whId});if(directInvDraftEdit)S.directInvoiceDrafts=directInvDrafts().filter(x=>x.id!==directInvDraftEdit);directInvDraftEdit='';ui.newOpen.dinv=false;return posted;});save();render();toast(`Invoice ${inv.no} finalized and posted`);}}
  catch(err){toast(err.message,true);}return false;}
function saveBillDirect(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{const lines=readLines('dbillL'),action=e.submitter?.value||'finalize';if(action==='draft'){const rec=saveBillDraftData({...f,direct:true,lines},billDraftEdit||'');billDraftEdit='';ui.newOpen.dbill=false;save();render();toast(`${rec.no} saved as draft`);}else{const bill=atomicRun(()=>{const posted=createBill({direct:true,supplierId:f.supplierId,supplierInvNo:f.supplierInvNo,stsId:f.stsId,date:f.date,note:f.note,lines,keepNo:f.keepNo});if(billDraftEdit)completeBillDraft(billDraftEdit,posted);billDraftEdit='';ui.newOpen.dbill=false;return posted;});save();render();toast('Bill finalized and posted');}}
  catch(err){toast(err.message,true);}return false;}

/* ---------- customer receipts and supplier payments entered directly (Customers / Vendors > Payments) ----------
   One payment = one journal entry (bank or cash against trade receivables / trade payables).
   The amount is allocated to open invoices (receipts) or open bills (payments): oldest first unless the
   user types the amount for each document. Allocations update the invoice or bill, so the aging and the
   control account always agree. Advances (money before any invoice) are not supported in this build. */
/* bank and cash journals (each with its own ledger account) */
function bankJournals(){
  return (S.journals||[]).filter(j=>(j.type==='bank'||j.type==='cash')&&j.account&&acc(j.account)&&acc(j.account).active!==false);
}
function bankJournalName(account){
  const j=bankJournals().find(x=>x.account===String(account));
  return j?j.name:((acc(account)||{}).name||String(account));
}
/* direct invoices and bills may use any account class */
const ANY_ACC_CLASS=['asset','contra','liability','equity','revenue','expense'];
let billOpen='';
let billEdit='';
/* Odoo-style vendor bill panel: header, invoice lines, totals, journal items */
function billDetailHtml(b){
  const su=S.suppliers.find(s=>s.id===b.supplierId)||{};
  const je=S.journal.find(e=>e.id===b.jeId);
  const out=r2(b.total-b.paid);
  const nm=c=>(acc(c)||{}).name||'';
  const lines=b.lines.map(l=>`<tr><td>${esc(l.desc)}</td><td>${esc(l.account)} · ${esc(nm(l.account))}</td><td class="n">${l.qty}</td>
      <td class="n">${fmt(l.price)}</td><td>${esc(l.cat)}</td><td class="n">${fmt(r2(l.net+l.vat))}</td></tr>`).join('');
  const items=je?je.lines.map(l=>`<tr><td>${esc(l.account)} · ${esc(nm(l.account))}</td><td>${esc(l.desc||'')}</td>
      <td>${esc(l.partner?((S.suppliers.find(s=>s.id===l.partner)||{}).name||''):'')}</td>
      <td class="n">${l.debit?fmt(l.debit):''}</td><td class="n">${l.credit?fmt(l.credit):''}</td></tr>`).join(''):'';
  return `<div class="card" style="margin:0">
    <div class="grid">
      <div><b>${ERPText.markupLabel("Vendor")}</b><br>${esc(su.name||'')}<br><span class="muted">${ERPText.markupLabel("VAT")} ${esc(su.vatNo||'')}</span></div>
      <div><b>Bill reference</b><br>${esc(b.supplierInvNo)}</div>
      <div><b>${ERPText.markupLabel("Bill date")}</b><br>${b.date}</div>
      <div><b>${ERPText.markupLabel("Due date")}</b><br>${b.due}</div>
    </div>
    <h3>${ERPText.markupLabel("Invoice lines")}</h3>
    <table><tr><th>${ERPText.markupLabel("Label")}</th><th>${ERPText.markupLabel("Account")}</th><th class="n">${ERPText.markupLabel("Quantity")}</th><th class="n">${ERPText.markupLabel("Unit price")}</th><th>${ERPText.markupLabel("VAT")}</th><th class="n">${ERPText.markupLabel("Amount")}</th></tr>${lines}</table>
    <table style="width:auto;margin-left:auto"><tr><td>${ERPText.markupLabel("Untaxed amount")}</td><td class="n">${fmt(b.net)}</td></tr>
      <tr><td>${ERPText.markupLabel("VAT")}</td><td class="n">${fmt(b.vat)}</td></tr><tr><td><b>${ERPText.markupLabel("Total")}</b></td><td class="n"><b>${fmt(b.total)}</b></td></tr>
      <tr><td>${ERPText.markupLabel("Amount due")}</td><td class="n">${fmt(out)}</td></tr></table>
    ${billAttachHtml(b)}
    <h3>${ERPText.markupLabel("Journal items")}</h3>
    <table><tr><th>${ERPText.markupLabel("Account")}</th><th>${ERPText.markupLabel("Label")}</th><th>${ERPText.markupLabel("Partner")}</th><th class="n">${ERPText.markupLabel("Debit")}</th><th class="n">${ERPText.markupLabel("Credit")}</th></tr>${items}</table>
  </div>`;
}
/* supplier bill files, attached from the bill's Details panel (same file rules as employee documents) */
function billAttachHtml(b){
  const list=(S.billAttachments||[]).filter(a=>a.billId===b.id);
  const rows=list.map(a=>`<tr><td>${esc(a.name)}</td><td>${(DOC_MIME[a.mime]||a.name.split('.').pop()||'').toUpperCase()}</td><td class="n">${Math.round(a.size/1024)} KB</td><td>${esc(a.uploadedOn)}</td>
      <td class="inline"><button class="ghost" type="button" onclick="previewBillAttachment(${jsAttrString(a.id)})">${ERPText.markupLabel("Preview")}</button> <button class="ghost" type="button" onclick="downloadBillAttachment(${jsAttrString(a.id)})">${ERPText.markupLabel("Download")}</button> ${erpModuleWrite('purchase')?`<button class="ghost" type="button" onclick="deleteBillAttachment(${jsAttrString(a.id)})">${ERPText.markupLabel("Remove")}</button>`:''}</td></tr>`).join('')
    ||'<tr><td colspan="5" class="muted">No file attached to this bill yet</td></tr>';
  return `<h3>${ERPText.markupLabel("Attachments")}</h3>
    <table><tr><th>${ERPText.markupLabel("File")}</th><th>${ERPText.markupLabel("Type")}</th><th class="n">${ERPText.markupLabel("Size")}</th><th>${ERPText.markupLabel("Uploaded")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${rows}</table>
    ${erpModuleWrite('purchase')?`<form onsubmit="return saveBillAttachment(event,${jsAttrString(b.id)})" style="margin-top:8px"><div class="grid">
      <label>${ivuOn()?esc(ivuT('Supplier bill file','ملف فاتورة المورد')):ERPText.markupLabel("Supplier bill file (PDF, JPG or PNG, up to 2 MB)")}<input type="file" name="file" accept="${ivuAccept()}"${ivuOn()?' multiple':''} required></label>
    </div>${ivuHint()}${ivuOn()?ivuBox(b.id,''):''}<div class="actions"><button>${ERPText.markupLabel("Attach file")}</button></div></form>`:''}`;
}
async function saveBillAttachment(ev,billId){
  ev.preventDefault();
  if(ivuOn()){const input=ev.target.elements.file;ivuAdd(billId,[['',input.files]],'billAttachments');input.value='';return false;}
  try{
    await saveWorkspaceFile('billAttachments',billId,ev.target.elements.file.files[0]);
    render();toast('File attached to the bill');
  }catch(err){toast(err.message,true);}
  return false;
}
function previewBillAttachment(id){return previewWorkspaceFile('billAttachments',id);}
function downloadBillAttachment(id){return downloadWorkspaceFile('billAttachments',id);}
function deleteBillAttachment(id){return removeWorkspaceFile('billAttachments',id);}
let invOpen='';
/* Odoo-style customer invoice panel: header, invoice lines, totals, journal items, attachments */
function invDetailHtml(inv){
  const cu=S.customers.find(c=>c.id===inv.customerId)||{};
  const je=S.journal.find(e=>e.id===inv.jeId);
  const c=invCalc(inv);
  const nm=x=>(acc(x)||{}).name||'';
  const lines=(inv.lines||[]).map(l=>`<tr><td>${esc(l.desc)}</td><td>${esc(l.account)} · ${esc(nm(l.account))}</td><td class="n">${l.qty}</td>
      <td class="n">${fmt(l.price)}</td><td>${esc(l.cat)}</td><td class="n">${fmt(r2(l.net+l.vat))}</td></tr>`).join('');
  const items=je?je.lines.map(l=>`<tr><td>${esc(l.account)} · ${esc(nm(l.account))}</td><td>${esc(l.desc||'')}</td>
      <td>${esc(l.partner?((S.customers.find(x=>x.id===l.partner)||{}).name||''):'')}</td>
      <td class="n">${l.debit?fmt(l.debit):''}</td><td class="n">${l.credit?fmt(l.credit):''}</td></tr>`).join(''):'';
  return `<div class="card" style="margin:0">
    <div class="grid">
      <div><b>${ERPText.markupLabel("Customer")}</b><br>${esc(cu.name||'')}<br><span class="muted">${ERPText.markupLabel("VAT")} ${esc(cu.vatNo||'')}</span></div>
      <div><b>${ERPText.markupLabel("Invoice number")}</b><br>${esc(inv.no)}</div>
      <div><b>${ERPText.markupLabel("Invoice date")}</b><br>${inv.date}</div>
      <div><b>${ERPText.markupLabel("Due date")}</b><br>${inv.due}</div>
    </div>
    <h3>${ERPText.markupLabel("Invoice lines")}</h3>
    <table><tr><th>${ERPText.markupLabel("Label")}</th><th>${ERPText.markupLabel("Account")}</th><th class="n">${ERPText.markupLabel("Quantity")}</th><th class="n">${ERPText.markupLabel("Unit price")}</th><th>${ERPText.markupLabel("VAT")}</th><th class="n">${ERPText.markupLabel("Amount")}</th></tr>${lines}</table>
    <table style="width:auto;margin-left:auto"><tr><td>${ERPText.markupLabel("Untaxed amount")}</td><td class="n">${fmt(inv.net)}</td></tr>
      <tr><td>${ERPText.markupLabel("VAT")}</td><td class="n">${fmt(inv.vat)}</td></tr><tr><td><b>${ERPText.markupLabel("Total")}</b></td><td class="n"><b>${fmt(inv.total)}</b></td></tr>
      <tr><td>${ERPText.markupLabel("Amount due")}</td><td class="n">${fmt(c.out)}</td></tr></table>
    ${invAttachHtml(inv)}
    <h3>${ERPText.markupLabel("Journal items")}</h3>
    <table><tr><th>${ERPText.markupLabel("Account")}</th><th>${ERPText.markupLabel("Label")}</th><th>${ERPText.markupLabel("Partner")}</th><th class="n">${ERPText.markupLabel("Debit")}</th><th class="n">${ERPText.markupLabel("Credit")}</th></tr>${items}</table>
  </div>`;
}
/* invoice files, attached from the invoice's Details panel (same file rules as bills) */
function invAttachHtml(inv){
  const list=(S.invAttachments||[]).filter(a=>a.invId===inv.id);
  const rows=list.map(a=>`<tr><td>${esc(a.name)}</td><td>${(DOC_MIME[a.mime]||a.name.split('.').pop()||'').toUpperCase()}</td><td class="n">${Math.round(a.size/1024)} KB</td><td>${esc(a.uploadedOn)}</td>
      <td class="inline"><button class="ghost" type="button" onclick="previewInvAttachment(${jsAttrString(a.id)})">${ERPText.markupLabel("Preview")}</button> <button class="ghost" type="button" onclick="downloadInvAttachment(${jsAttrString(a.id)})">${ERPText.markupLabel("Download")}</button> ${erpModuleWrite('sales')?`<button class="ghost" type="button" onclick="deleteInvAttachment(${jsAttrString(a.id)})">${ERPText.markupLabel("Remove")}</button>`:''}</td></tr>`).join('')
    ||'<tr><td colspan="5" class="muted">No file attached to this invoice yet</td></tr>';
  return `<h3>${ERPText.markupLabel("Attachments")}</h3>
    <table><tr><th>${ERPText.markupLabel("File")}</th><th>${ERPText.markupLabel("Type")}</th><th class="n">${ERPText.markupLabel("Size")}</th><th>${ERPText.markupLabel("Uploaded")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${rows}</table>
    ${erpModuleWrite('sales')?`<form onsubmit="return saveInvAttachment(event,${jsAttrString(inv.id)})" style="margin-top:8px"><div class="grid">
      <label>${ivuOn()?esc(ivuT('Invoice file or customer PO','ملف الفاتورة أو أمر شراء العميل')):ERPText.markupLabel("Invoice file or customer PO (PDF, JPG or PNG, up to 2 MB)")}<input type="file" name="file" accept="${ivuAccept()}"${ivuOn()?' multiple':''} required></label>
    </div>${ivuHint()}${ivuOn()?ivuBox(inv.id,''):''}<div class="actions"><button>${ERPText.markupLabel("Attach file")}</button></div></form>`:''}`;
}
async function saveInvAttachment(ev,invId){
  ev.preventDefault();
  if(ivuOn()){const input=ev.target.elements.file;ivuAdd(invId,[['',input.files]]);input.value='';return false;}
  try{
    await saveWorkspaceFile('invAttachments',invId,ev.target.elements.file.files[0]);
    render();toast('File attached to the invoice');
  }catch(err){toast(err.message,true);}
  return false;
}
function previewInvAttachment(id){return previewWorkspaceFile('invAttachments',id);}
function downloadInvAttachment(id){return downloadWorkspaceFile('invAttachments',id);}
function deleteInvAttachment(id){return removeWorkspaceFile('invAttachments',id);}
/* vendor bills: print, import (Excel or CSV) and export */
function billBar(){
  return `<div class="bar"><button class="ghost" onclick="importFromPage('bills')">${ERPText.markupLabel("Import vendor bills")}</button>
    <span class="muted">Export: use the Excel button beside the list below.</span></div>`;
}
function importFromPage(kind){ importState={kind,headers:[],rows:[]}; pendingImport=null; go('imp'); }
function printBill(id,preview=false){
  const b=S.bills.find(x=>x.id===id); if(!b){toast('Bill not found',true);return;}
  const su=S.suppliers.find(s=>s.id===b.supplierId)||{};
  const meta=[
    ['BILL NO. | رقمنا', `<b>${esc(b.no)}</b>`],
    ['SUPPLIER INVOICE NO. | رقم فاتورة المورد', `<b>${esc(b.supplierInvNo||'')}</b>`],
    ['BILL DATE | تاريخ الفاتورة', qtDMY(b.date)],
    ...(b.due?[['DUE DATE | تاريخ الاستحقاق', qtDMY(b.due)]]:[]),
    ...(b.poNo?[['PURCHASE ORDER | أمر الشراء', esc(b.poNo)]]:[]),
  ];
  const party={name:su.name,nameAr:su.nameAr,vatNo:su.vatNo,city:su.city,address:su.address,bilingual:true};
  const html=invPrintHtml({
    title:'VENDOR BILL', titleAr:'فاتورة مورد', wm:'', meta, notice:'',
    party, partyLabel:'SUPPLIER / VENDOR | المورد', seller:S.company||{}, sellerLabel:'BILL DETAILS | تفاصيل الفاتورة',
    bilingual:true, hideSeller:true, noSections:true, metaInSeller:true, sellerCompact:true,
    rows:b.lines, net:b.net, vat:b.vat, total:b.total, retPct:0, ret:0, paid:b.paid||0,
    bank:false, note:false, sign:false, words:true, qr:null,
    footer:'This is a system generated vendor bill. | هذه فاتورة مورد صادرة من النظام.', barText:'Vendor bill. Print or save as PDF.', docNo:b.no
  });
  dpOpen(html,preview);
}
/* vendor bill import: rows with the same supplier, bill reference and date form one bill; every bill is planned
   before anything is posted, so a bad row stops the whole import */
function checkBillImport(rows){
  const errs=[], plan=[], groups=new Map();
  const g=(r,k)=>String(r[k]??'').trim();
  if(!rows.length) errs.push('The file has no data rows.');
  rows.forEach((r,i)=>{
    const row=i+2, sname=g(r,'supplier').toLowerCase();
    const sup=S.suppliers.find(s=>s.name.trim().toLowerCase()===sname);
    const ref=g(r,'supplier_invoice_no'), date=g(r,'bill_date');
    if(!sup){ errs.push(`Row ${row}: supplier "${g(r,'supplier')}" is not in Suppliers`); return; }
    if(!ref){ errs.push(`Row ${row}: supplier invoice number is required`); return; }
    if(!validDate(date)){ errs.push(`Row ${row}: bill date must be YYYY-MM-DD`); return; }
    if(!g(r,'description')){ errs.push(`Row ${row}: description is required`); return; }
    const qty=Number(g(r,'quantity')), price=Number(g(r,'unit_price'));
    if(!(qty>0)){ errs.push(`Row ${row}: quantity must be more than 0`); return; }
    if(!(price>=0)){ errs.push(`Row ${row}: unit price must be a number`); return; }
    const a=acc(g(r,'account_code'));
    if(!a||a.active===false){ errs.push(`Row ${row}: account_code "${g(r,'account_code')}" is not an active account`); return; }
    const key=`${sup.id}|${ref}|${date}`;
    if(!groups.has(key)) groups.set(key,{row,sup,ref,date,note:g(r,'note'),lines:[]});
    groups.get(key).lines.push({desc:g(r,'description'),qty,price,cat:(g(r,'vat_category')||'S').toUpperCase(),account:a.code,reason:g(r,'exemption_reason')});
  });
  groups.forEach(gr=>{
    if(S.bills.some(b=>b.supplierId===gr.sup.id&&b.supplierInvNo===gr.ref)){ errs.push(`Row ${gr.row}: bill ${gr.ref} for ${gr.sup.name} already exists`); return; }
    const bill={supplierId:gr.sup.id,supplierInvNo:gr.ref,date:gr.date,note:gr.note,lines:gr.lines};
    try{ planBill({direct:true,...bill}); plan.push({bill,label:`${gr.sup.name} · ${gr.ref}`}); }
    catch(e){ errs.push(`Row ${gr.row}: bill ${gr.ref}: ${e.message}`); }
  });
  return {errs,plan};
}
function openDocsFor(kind,partnerId){
  const docs = kind==='in'
    ? S.invoices.filter(i=>i.customerId===partnerId&&!i.creditedBy&&invCalc(i).outTrade>0.005)
        .map(i=>({id:i.id,no:i.no,date:i.date,due:i.due,out:invCalc(i).outTrade}))
    : S.bills.filter(b=>b.supplierId===partnerId&&r2(b.total-b.paid)>0.005)
        .map(b=>({id:b.id,no:b.no,date:b.date,due:b.due,out:r2(b.total-b.paid)}));
  return docs.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:(a.no<b.no?-1:1));
}
// manual: the person chose the documents, so choosing none keeps the whole amount as an advance.
function allocatePartnerPayment(kind,partnerId,amount,picks,manual=false){
  const docs=openDocsFor(kind,partnerId), amt=r2(amount);
  let alloc=[];
  if(manual||Object.keys(picks).length){
    alloc=docs.filter(d=>(picks[d.id]||0)>0).map(d=>{
      const v=r2(picks[d.id]);
      if(v>d.out+0.005) throw new Error(`${d.no}: ${fmt(v)} is more than the outstanding ${fmt(d.out)}`);
      return {doc:d,amount:v};
    });
  } else {
    let left=amt;
    docs.forEach(d=>{ if(left<=0.005) return; const v=r2(Math.min(left,d.out)); alloc.push({doc:d,amount:v}); left=r2(left-v); });
  }
  const allocated=r2(alloc.reduce((x,a)=>x+a.amount,0));
  if(allocated>amt+0.005) throw new Error(`Allocated amount (${fmt(allocated)}) cannot exceed payment amount (${fmt(amt)})`);
  return {alloc,advance:r2(amt-allocated)};
}
function partnerAdvanceAvailable(kind,partnerId){
  const net=partnerNet(partnerId,kind==='in'?['2290']:['1450']);
  return r2(Math.max(0,kind==='in'?-net:net));
}
function applyPartnerAdvance(kind,partnerId,docId,amount,date){
  const isIn=kind==='in', docs=isIn?S.invoices:S.bills;
  const doc=docs.find(x=>x.id===docId&&x[isIn?'customerId':'supplierId']===partnerId);
  if(!doc) throw new Error(isIn?'Invoice not found for this customer':'Bill not found for this supplier');
  if(!validDate(date)) throw new Error('Application date is required');
  const amt=r2(Number(amount)); if(!(amt>0)) throw new Error('Enter a positive amount');
  const out=isIn?invCalc(doc).outTrade:r2(doc.total-doc.paid);
  const available=partnerAdvanceAvailable(kind,partnerId);
  if(amt>out+0.005) throw new Error(`Amount exceeds document outstanding (${fmt(out)})`);
  if(amt>available+0.005) throw new Error(`Amount exceeds available advance (${fmt(available)})`);
  const adv=isIn?'2290':'1450', control=isIn?'1200':'2000';
  const lines=isIn?[{account:adv,debit:amt,partner:partnerId},{account:control,credit:amt,partner:partnerId}]
    :[...payableLines(doc,amt),{account:adv,credit:amt,partner:partnerId}];
  const je=post(date,`${isIn?'Apply customer advance':'Apply supplier advance'} – ${doc.no}`,lines,'ADJ','',docJournalId(date,doc.no,'ADV'));
  if(isIn){doc.paidTrade=r2(doc.paidTrade+amt);doc.payments=doc.payments||[];doc.payments.push({date,amount:amt,applied:amt,advance:0,account:'ADVANCE',kind:'trade',advanceApplication:true,jeId:je.id});}
  else {doc.paid=r2(doc.paid+amt);doc.payments=doc.payments||[];doc.payments.push({date,amount:amt,applied:amt,advance:0,account:'ADVANCE',advanceApplication:true,jeId:je.id});}
  S.advanceApplications=S.advanceApplications||[];
  S.advanceApplications.push({id:uid('ADV'),kind,partnerId,docId,docNo:doc.no,date,amount:amt,jeId:je.id});
  auditLog('advance allocated',doc.no,`${isIn?'Customer':'Supplier'} advance ${fmt(amt)} applied`);
  return doc;
}
function refundPartnerAdvance(kind,partnerId,amount,date,account){
  const isIn=kind==='in', amt=r2(Number(amount));
  if(!(amt>0)) throw new Error('Enter a positive refund amount');
  if(!validDate(date)) throw new Error('Refund date is required');
  if(!bankJournals().some(j=>j.account===String(account))) throw new Error('Choose a bank or cash journal');
  const available=partnerAdvanceAvailable(kind,partnerId);
  if(amt>available+0.005) throw new Error(`Refund exceeds available advance (${fmt(available)})`);
  const adv=isIn?'2290':'1450';
  const cashJournal=bankJournals().find(j=>j.account===String(account));
  if(!cashJournal) throw new Error('Choose a valid bank or cash journal');
  const paymentSource=isIn?'PAY':'RCPT';
  const paymentNo=nextJournalId(paymentSource,date,cashJournal.code);
  const lines=isIn?[{account:adv,debit:amt,partner:partnerId},{account,credit:amt}]
    :[{account,debit:amt},{account:adv,credit:amt,partner:partnerId}];
  const je=post(date,`${isIn?'Customer advance refund':'Supplier refund received'} ${paymentNo} – ${partnerId}`,lines,paymentSource,cashJournal.code);
  S.advanceRefunds=S.advanceRefunds||[];
  S.advanceRefunds.push({id:uid('AVR'),kind,partnerId,amount:amt,date,account,jeId:je.id});
  auditLog('advance refund',partnerId,`${fmt(amt)} refunded`);
  return je;
}
function refundPartnerAdvanceForm(e,kind){
  e.preventDefault(); const f=Object.fromEntries(new FormData(e.target));
  try{refundPartnerAdvance(kind,f.partnerId,f.amount,f.date,f.account);save();render();toast('Advance refund recorded');}
  catch(err){toast(err.message,true);} return false;
}
function applyPartnerAdvanceForm(e,kind){
  e.preventDefault(); const f=Object.fromEntries(new FormData(e.target));
  try{applyPartnerAdvance(kind,f.partnerId,f.docId,f.amount,f.date);save();render();toast('Advance allocated successfully');}
  catch(err){toast(err.message,true);} return false;
}
function recordPartnerPayment(kind,d){
  const isIn=kind==='in', partnerId=String(d.partnerId||'');
  const partner=isIn?S.customers.find(c=>c.id===partnerId):S.suppliers.find(s=>s.id===partnerId);
  if(!partner) throw new Error(isIn?'Select a customer':'Select a supplier');
  if(!validDate(d.date)) throw new Error('Payment date is required');
  const amt=r2(Number(d.amount)); if(!(amt>0)) throw new Error('Enter a positive amount');
  const jr=bankJournals().find(j=>j.code===String(d.journal||''));
  if(!jr) throw new Error('Choose a bank or cash journal');
  d.account=jr.account;
  const picks={};
  Object.keys(d).forEach(k=>{ if(k.startsWith('al_')&&Number(d[k])>0) picks[k.slice(3)]=r2(Number(d[k])); });
  ensureAdvanceAccounts();
  const {alloc,advance}=allocatePartnerPayment(kind,partnerId,amt,picks,d.allocationMode==='manual');
  const ref=String(d.memo||'').trim();
  if(ref&&(S.payments||[]).some(p=>p.kind===kind&&p.partnerId===partnerId&&String(p.memo||'')===ref&&p.amount===amt&&p.date===d.date)) throw new Error(`A ${isIn?'receipt':'payment'} with reference "${ref}", the same amount and date already exists`);
  const keepNo=String(d.keepNo||'').trim();
  // A corrected payment keeps its number, so its reversed first entry still holds that number after a reset to draft. The same
  // customer or vendor may post it again under that number; the new entry gets its own reference and the history stays.
  const held=keepNo?S.journal.find(j=>j.id===keepNo):null;
  const corrected=!!held&&!!held.reversedBy&&held.source===(isIn?'RCPT':'PAY')&&held.lines.some(l=>l.partner===partnerId);
  if(keepNo&&((held&&!corrected)||(S.payments||[]).some(p=>p.id===keepNo))) throw new Error(`Number ${keepNo} is already used`);
  const no=keepNo||nextJournalId(isIn?'RCPT':'PAY',d.date,jr.code);
  const memo=`${isIn?'Customer receipt':'Supplier payment'} ${no} – ${partner.name}${String(d.memo||'').trim()?' – '+String(d.memo).trim():''}`;
  const allocated=r2(alloc.reduce((n,a)=>n+a.amount,0));
  const lines=isIn
    ? [{account:d.account,debit:amt},...(allocated>0?[{account:'1200',credit:allocated,partner:partnerId}]:[]),...(advance>0?[{account:'2290',credit:advance,partner:partnerId}]:[])]
    : [...alloc.flatMap(a=>{const b=S.bills.find(x=>x.id===a.doc.id); return a.amount>0?(b?payableLines(b,a.amount):[{account:'2000',debit:a.amount,partner:partnerId}]):[];}),...(advance>0?[{account:'1450',debit:advance,partner:partnerId}]:[]),{account:d.account,credit:amt}];
  const je=post(d.date,memo,lines,isIn?'RCPT':'PAY',jr.code,corrected?docJournalId(d.date,keepNo,'EDIT'):keepNo);
  alloc.forEach(({doc,amount})=>{
    if(isIn){
      const inv=S.invoices.find(i=>i.id===doc.id);
      inv.paidTrade=r2(inv.paidTrade+amount);
      inv.payments.push({date:d.date,amount,account:d.account,kind:'trade',paymentNo:no});
    } else {
      const b=S.bills.find(x=>x.id===doc.id);
      b.paid=r2(b.paid+amount);
      b.payments.push({date:d.date,amount,account:d.account,paymentNo:no});
    }
  });
  S.payments=S.payments||[];
  const rec={id:no,no,kind,date:d.date,partnerId,amount:amt,account:d.account,journal:jr.code,requestNo:isIn?undefined:d.requestNo,memo:String(d.memo||'').trim(),jeId:je.id,
    allocations:alloc.map(a=>({docId:a.doc.id,docNo:a.doc.no,amount:a.amount})),advance,
    ...(d.method?{method:String(d.method)}:{}),...(!isIn?{}:d.advanceInvoiceNo&&advance>0?{advanceInvoiceNo:String(d.advanceInvoiceNo)}:{})};
  S.payments.push(rec);
  return rec;
}
// Register rows: direct payments, plus payments recorded on an invoice or bill with "Record payment"
function payRows(kind){
  const rows=(S.payments||[]).filter(p=>p.kind===kind).map(p=>({id:p.id,date:p.date,no:p.no,partnerId:p.partnerId,
    against:(p.allocations||[]).map(a=>a.docNo).join(', '),account:p.account,amount:p.amount,source:'Payment',editable:true}));
  if(kind==='in') S.invoices.forEach(i=>(i.payments||[]).filter(p=>!p.paymentNo).forEach((p,idx)=>
    rows.push({id:`legacy-in-${i.id}-${idx}`,date:p.date,no:'—',partnerId:i.customerId,against:i.no,account:p.account,amount:p.amount,source:'On invoice',editable:false})));
  else S.bills.forEach(b=>(b.payments||[]).filter(p=>!p.paymentNo&&!p.advanceApplication).forEach((p,idx)=>
    rows.push({id:`legacy-out-${b.id}-${idx}`,date:p.date,no:'—',partnerId:b.supplierId,against:b.no,account:p.account,amount:p.amount,source:'On bill',editable:false})));
  if(kind==='in') S.invoices.forEach(i=>(i.payments||[]).filter(p=>p.advanceApplication).forEach((p,idx)=>rows.push({id:`adv-in-${i.id}-${idx}`,date:p.date,no:'—',partnerId:i.customerId,against:i.no,account:'Advance applied',amount:p.amount,source:'Advance allocation',editable:false})));
  else S.bills.forEach(b=>(b.payments||[]).filter(p=>p.advanceApplication).forEach((p,idx)=>rows.push({id:`adv-out-${b.id}-${idx}`,date:p.date,no:'—',partnerId:b.supplierId,against:b.no,account:'Advance applied',amount:p.amount,source:'Advance allocation',editable:false})));
  return rows.sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:(a.no<b.no?1:-1));
}
let payEditId='';
function openPayEdit(id){ payEditId=id; render(); }
function cancelPayEdit(){ payEditId=''; render(); }
function savePayEdit(e,kind){
  e.preventDefault(); const f=Object.fromEntries(new FormData(e.target));
  const p=(S.payments||[]).find(x=>x.id===payEditId&&x.kind===kind);
  try{
    if(!p) throw new Error('Payment record not found');
    if((p.links||[]).length) throw new Error(`${p.no} is manually linked to documents. Unlink them first (Vouchers screen).`);
    if(!validDate(f.date)) throw new Error('Payment date is required');
    const amount=r2(Number(f.amount)); if(!(amount>0)) throw new Error('Enter a positive amount');
    const jr=bankJournals().find(j=>j.code===String(f.journal||'')); if(!jr) throw new Error('Choose an active bank or cash journal');
    const oldJe=S.journal.find(j=>j.id===p.jeId); if(!oldJe) throw new Error('Original payment journal entry was not found; payment was not changed');
    const oldSource=p.kind==='in'?'RCPT':'PAY';
    if(lockFor(oldSource,oldJe.date)) throw new Error(`Original payment date ${oldJe.date} is in a locked period. Unlock the period before editing.`);
    if(lockFor(oldSource,f.date)) throw new Error(`New payment date ${f.date} is in a locked period.`);
    const allocations=(p.allocations||[]).map(a=>({...a,amount:r2(Number(a.amount)||0)}));
    let oldAllocated=r2(allocations.reduce((n,a)=>n+a.amount,0));
    // If the revised payment is lower, reduce allocations from the last document backwards.
    let reduction=r2(Math.max(0,oldAllocated-amount));
    for(let i=allocations.length-1;i>=0&&reduction>0.005;i--){const cut=Math.min(allocations[i].amount,reduction);allocations[i].amount=r2(allocations[i].amount-cut);reduction=r2(reduction-cut);}
    const newAllocated=r2(allocations.reduce((n,a)=>n+a.amount,0));
    const newAdvance=r2(amount-newAllocated);
    const memo=`${kind==='in'?'Customer receipt':'Supplier payment'} ${p.no} – ${partnerNameForPayment(kind,p.partnerId)}${String(f.memo||'').trim()?' – '+String(f.memo||'').trim():''}`;
    atomicRun(()=>{
      // Reverse original posted entry, then post corrected cash, control and advance balances.
      const reversal=post(oldJe.date,`Reversal of ${p.no} – ${oldJe.memo}`,oldJe.lines.map(l=>({account:l.account,debit:l.credit,credit:l.debit,partner:l.partner})),'REV','',docJournalId(oldJe.date,p.no,'REV'));
      oldJe.reversedBy=reversal.id; reversal.reversalOf=oldJe.id;
      const isRetention=kind==='in'&&p.allocationKind==='ret';
      const control=kind==='in'?(isRetention?'1210':'1200'):'2000';
      const adv=kind==='in'?'2290':'1450';
      const lines=kind==='in'
        ? [{account:jr.account,debit:amount},...(newAllocated>0?[{account:control,credit:newAllocated,partner:p.partnerId}]:[]),...(newAdvance>0?[{account:adv,credit:newAdvance,partner:p.partnerId}]:[])]
        : [...allocations.flatMap(a=>{if(!(a.amount>0)) return []; const b=S.bills.find(x=>x.id===a.docId); return b?payableLines(b,a.amount):[{account:control,debit:a.amount,partner:p.partnerId}];}),...(newAdvance>0?[{account:adv,debit:newAdvance,partner:p.partnerId}]:[]),{account:jr.account,credit:amount}];
      const next=post(f.date,memo,lines,oldSource,jr.code,docJournalId(f.date,p.no,'EDIT'));
      // From 2027 an edited payment keeps its number.
      const previousNo=p.no; if(!newNumbering(f.date)){p.no=next.id; p.id=next.id; next.memo=next.memo.split(previousNo).join(next.id);}
      // Reconcile document paid totals and their payment-history rows to the revised allocations.
      const docs=kind==='in'?S.invoices:S.bills;
      allocations.forEach(a=>{
        const doc=docs.find(d=>d.id===a.docId); if(!doc) throw new Error(`Linked document ${a.docNo||a.docId} was not found`);
        const oldA=(p.allocations||[]).find(x=>x.docId===a.docId);
        const oldV=r2(Number(oldA?.amount)||0), newV=a.amount, delta=r2(newV-oldV);
        if(kind==='in'){if(isRetention) doc.paidRet=r2(Math.max(0,doc.paidRet+delta)); else doc.paidTrade=r2(Math.max(0,doc.paidTrade+delta));}
        else doc.paid=r2(Math.max(0,doc.paid+delta));
        const hist=(doc.payments||[]).find(x=>x.paymentNo===previousNo||x.jeId===oldJe.id);
        if(hist){hist.date=f.date;hist.amount=(p.directInvoice||p.directBill)?amount:newV;hist.applied=newV;hist.advance=(p.directInvoice||p.directBill)?newAdvance:0;hist.account=jr.account;hist.paymentNo=p.no;hist.jeId=next.id;}
      });
      if(p.id!==previousNo) payRelinkFiles(previousNo,p.id);
      p.allocations=allocations.filter(a=>a.amount>0.005); p.date=f.date;p.amount=amount;p.account=jr.account;p.journal=jr.code;p.memo=String(f.memo||'').trim();p.advance=newAdvance;p.jeId=next.id;
      auditLog('edit payment',p.no,`Updated ${kind==='in'?'customer receipt':'vendor payment'} from ${fmt(oldJe.lines.reduce((n,l)=>n+Math.max(l.debit,l.credit),0))} to ${fmt(amount)}; allocations ${fmt(oldAllocated)} to ${fmt(newAllocated)}`);
    });
    payEditId=''; save(); render(); toast(`${p.no} updated; original journal entry reversed`);
  }catch(err){toast(err.message,true);}
  return false;
}
function partnerNameForPayment(kind,id){ return ((kind==='in'?S.customers:S.suppliers).find(x=>x.id===id)||{}).name||id; }

function payPick(kind,id){ const u=(ui.payPartner=ui.payPartner||{}); u[kind]=id; render(); }
function togglePay(kind){ const k='pay'+kind; ui.newOpen[k]=!ui.newOpen[k]; render(); }
function savePartnerPayment(e,kind){
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.target));
  const act=e.submitter&&e.submitter.value;
  try{
    ui.payDraftEdit=ui.payDraftEdit||{};
    if(act==='draft'){
      const rec=savePayDraft(kind,f,ui.payDraftEdit[kind]||'');
      ui.payDraftEdit[kind]=''; ui.newOpen['pay'+kind]=false; if(ui.payPartner) ui.payPartner[kind]='';
      save(); render(); toast(`${rec.id} saved as draft`); return false;
    }
    const r=atomicRun(()=>{const posted=recordPartnerPayment(kind,f);
    if(ui.payDraftEdit[kind]){ payRelinkFiles(ui.payDraftEdit[kind],posted.id); S.paymentDrafts=payDrafts().filter(x=>x.id!==ui.payDraftEdit[kind]); ui.payDraftEdit[kind]=''; }
    ui.newOpen['pay'+kind]=false; if(ui.payPartner) ui.payPartner[kind]='';
    return posted;});save(); render(); toast(`${r.no} recorded`);
  }catch(err){toast(err.message,true);}
  return false;
}
/* ---------- payment drafts and "Reset to draft" ---------- */
function payDrafts(){ return S.paymentDrafts||(S.paymentDrafts=[]); }
// Attached slips follow their payment when its number changes (draft, posted, reset to draft).
function payRelinkFiles(from,to){ for(const a of S.payAttachments||[]) if(a.payId===from) a.payId=to; }
function payDropFiles(id){ if(S.payAttachments) S.payAttachments=S.payAttachments.filter(a=>a.payId!==id); }
function discardPayForm(kind){ ui.payDraftEdit=ui.payDraftEdit||{}; ui.payDraftEdit[kind]=''; togglePay(kind); }
function savePayDraft(kind,f,existingId){
  const isIn=kind==='in', partnerId=String(f.partnerId||'');
  if(!(isIn?S.customers:S.suppliers).some(x=>x.id===partnerId)) throw new Error(isIn?'Select a customer':'Select a supplier');
  if(!validDate(f.date)) throw new Error('Payment date is required');
  const amount=r2(Number(f.amount)); if(!(amount>0)) throw new Error('Enter a positive amount');
  const picks={}; Object.keys(f).forEach(k=>{ if(k.startsWith('al_')&&Number(f[k])>0) picks[k.slice(3)]=r2(Number(f[k])); });
  const prev=existingId?payDrafts().find(x=>x.id===existingId):null;
  const rec={id:prev?prev.id:(()=>{S.seq.PDR=(S.seq.PDR||0)+1;return 'PDR-'+String(S.seq.PDR).padStart(5,'0');})(),kind,partnerId,requestNo:f.requestNo,date:f.date,amount,journal:String(f.journal||''),memo:String(f.memo||'').trim(),picks,
    number:String(f.keepNo!==undefined?f.keepNo:(prev&&prev.number)||'').trim(),fromPosted:!!(prev&&prev.fromPosted),
    ...((f.method??prev?.method)?{method:String(f.method??prev.method)}:{}),
    ...((f.advanceInvoiceNo??prev?.advanceInvoiceNo)?{advanceInvoiceNo:String(f.advanceInvoiceNo??prev.advanceInvoiceNo)}:{}),
    ...((f.allocationMode??prev?.allocationMode)?{allocationMode:String(f.allocationMode??prev.allocationMode)}:{})};
  const list=payDrafts(), i=prev?list.indexOf(prev):-1; if(i>=0) list[i]=rec; else list.push(rec);
  return rec;
}
function payDraftEditOpen(kind,id){ const d=payDrafts().find(x=>x.id===id); if(!d) return; ui.payDraftEdit=ui.payDraftEdit||{}; ui.payDraftEdit[kind]=id; ui.payPartner=ui.payPartner||{}; ui.payPartner[kind]=d.partnerId; ui.newOpen['pay'+kind]=true; render(); window.scrollTo({top:0,behavior:'smooth'}); }
function payDraftPost(kind,id){
  const d=payDrafts().find(x=>x.id===id); if(!d) return;
  try{
    const f={partnerId:d.partnerId,date:d.date,amount:d.amount,journal:d.journal,memo:d.memo,requestNo:d.requestNo,keepNo:d.number,method:d.method,allocationMode:d.allocationMode,advanceInvoiceNo:d.advanceInvoiceNo};
    Object.keys(d.picks||{}).forEach(k=>{f['al_'+k]=d.picks[k];});
    const r=atomicRun(()=>{const posted=recordPartnerPayment(kind,f);
    payRelinkFiles(id,posted.id);
    S.paymentDrafts=payDrafts().filter(x=>x.id!==id); return posted;});save(); render(); toast(`${r.no} recorded`);
  }catch(err){toast(err.message,true);}
}
function payDraftDelete(id){ if(!confirm('Delete this payment draft?')) return; atomicRun(()=>{ S.paymentDrafts=payDrafts().filter(x=>x.id!==id); payDropFiles(id); }); save(); render(); toast('Draft deleted'); }
function payDraftsCard(kind){
  const isIn=kind==='in', list=payDrafts().filter(x=>x.kind===kind); if(!list.length) return '';
  const nm=id=>((isIn?S.customers:S.suppliers).find(x=>x.id===id)||{}).name||id;
  const rows=list.map(d=>`<tr><td>${esc(d.id)}${d.fromPosted?` <span class="muted">(was ${esc(d.number||'')})</span>`:''}</td><td>${d.date}</td><td>${esc(nm(d.partnerId))}</td><td class="n">${fmt(d.amount)}</td><td><span class="pill open">${ERPText.markupLabel("Draft · not posted")}</span></td>
    <td class="inline"><button onclick="payDraftPost('${kind}','${d.id}')">${ERPText.markupLabel("Post")}</button> <button class="ghost" onclick="payDraftEditOpen('${kind}','${d.id}')">${ERPText.markupLabel("Edit")}</button> <button class="ghost btn-del" onclick="payDraftDelete('${d.id}')">${ERPText.markupLabel("Delete")}</button></td></tr>`).join('');
  return `<div class="card"><h3>${isIn?'Customer receipt drafts':'Vendor payment drafts'}</h3><p class="muted">Drafts do not post to the ledger. A payment reset to draft keeps its number; change it here if needed, then post.</p>
    <table class="data"><tr><th>${ERPText.markupLabel("Draft")}</th><th>${ERPText.markupLabel("Date")}</th><th>${isIn?ERPText.text("Customer"):ERPText.text("Supplier")}</th><th class="n">${ERPText.markupLabel("Amount")}</th><th>${ERPText.markupLabel("Status")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${rows}</table></div>`;
}
function resetPaymentToDraft(id){
  const p=(S.payments||[]).find(x=>x.id===id); if(!p){ toast('Payment not found',true); return; }
  const kind=p.kind, isIn=kind==='in';
  try{
    if((p.links||[]).length) throw new Error(`${p.no} is manually linked to documents. Unlink them first (Vouchers screen).`);
    if(p.allocationKind==='ret') throw new Error('A retention release cannot be reset to draft. Use Edit.');
    const je=S.journal.find(j=>j.id===p.jeId); if(!je) throw new Error('The posted journal entry of this payment was not found');
    if(je.reversedBy||je.reversalOf) throw new Error(`${je.id} is linked to a reversal and cannot be reset`);
    const lk=lockFor(isIn?'RCPT':'PAY',je.date); if(lk) throw new Error(`Period is locked up to ${lk.date} (${lk.name} lock)`);
    if((p.advance||0)>0.005&&partnerAdvanceAvailable(kind,p.partnerId)<r2(p.advance)-0.005) throw new Error('The advance part of this payment has already been applied to other documents. Undo those applications first.');
    if(!confirm(`Reset ${p.no} to draft?\n\nIts journal entry is removed, the bills/invoices it paid become open again, and the number ${p.no} is kept on the draft. Nothing is lost: edit the draft and post it again.`)) return;
    let rec;
    atomicRun(()=>{
      const gone=h=>String(h.jeId||'')===String(je.id)||String(h.paymentNo||'')===String(p.no);
      S.journal=S.journal.filter(j=>j!==je);
      (S.bills||[]).forEach(b=>{ if((b.payments||[]).some(gone)){ b.payments=b.payments.filter(h=>!gone(h)); b.paid=r2(b.payments.reduce((a,h)=>a+(Number(h.applied??h.amount)||0),0)); } });
      (S.invoices||[]).forEach(i=>{ if((i.payments||[]).some(gone)){ i.payments=i.payments.filter(h=>!gone(h)); i.paidTrade=r2(i.payments.filter(h=>h.kind!=='ret').reduce((a,h)=>a+(Number(h.applied??h.amount)||0),0)); } });
      S.payments=S.payments.filter(x=>x!==p);
      const picks={}; (p.allocations||[]).forEach(a=>{ if(a.amount>0) picks[a.docId]=r2(a.amount); });
      rec=savePayDraft(kind,{partnerId:p.partnerId,date:p.date||je.date,amount:p.amount,journal:p.journal||'',memo:p.memo||'',keepNo:p.no,
        requestNo:p.requestNo,method:p.method,allocationMode:'manual',advanceInvoiceNo:p.advanceInvoiceNo,...Object.fromEntries(Object.entries(picks).map(([k,v])=>['al_'+k,v]))},'');
      rec.fromPosted=true;
      payRelinkFiles(p.id,rec.id);
      auditLog('reset to draft',p.no,`${isIn?'Receipt':'Payment'} ${p.no} reset to draft ${rec.id}`);
    });
    save(); render(); toast(`${p.no} reset to draft ${rec.id}`);
  }catch(err){ toast(err.message,true); }
}
/* ---------- reset a posted vendor bill / manual journal entry to draft ---------- */
function billNoField(){ const d=billDraftEdit?billDrafts().find(x=>x.id===billDraftEdit):null; return d&&d.resetNo?`<label>${ERPText.markupLabel("Bill number")} <span class="muted">(reset draft)</span><input name="keepNo" value="${esc(d.resetNo)}"></label>`:''; }
function resetBillToDraft(id){
  const b=(S.bills||[]).find(x=>x.id===id); if(!b){ toast('Bill not found',true); return; }
  try{
    if((b.payments||[]).length||(b.paid||0)>0.005) throw new Error(`${b.no} has payments. Reset its payments to draft first (Vendor payments).`);
    if((S.stockMoves||[]).some(m=>m.src==='BILL:'+b.id)) throw new Error('Stock was received against this bill. Reverse it with a stock counter-document first.');
    mcGuardBill(b);
    const je=S.journal.find(j=>j.id===b.jeId); if(!je) throw new Error('The posted journal entry of this bill was not found');
    if(je.reversedBy||je.reversalOf) throw new Error(`${je.id} is linked to a reversal and cannot be reset`);
    const lk=lockFor('BILL',je.date); if(lk) throw new Error(`Period is locked up to ${lk.date} (${lk.name} lock)`);
    if(!confirm(`Reset vendor bill ${b.no} to draft?\n\nIts journal entry is removed and the bill number ${b.no} is kept on the draft. Edit the draft, then finalize it again.`)) return;
    let rec;
    atomicRun(()=>{
      S.journal=S.journal.filter(j=>j!==je);
      const qtys={};
      if(b.poId){ const po=(S.purchaseOrders||[]).find(x=>x.id===b.poId); (b.lines||[]).forEach(l=>{ if(l.poLineId){ qtys[l.poLineId]=l.qty; const pl=po&&po.lines.find(x=>x.id===l.poLineId); if(pl) pl.billedQty=q4(Math.max(0,(pl.billedQty||0)-l.qty)); } }); }
      rec={id:uid('bdr'),no:nextNo('BDR'),direct:!b.poId,poId:b.poId||'',supplierId:b.supplierId,supplierInvNo:b.supplierInvNo,date:b.date,note:b.note||'',qtys,
        lines:b.poId?[]:(b.lines||[]).map(l=>({itemId:l.itemId||'',desc:l.desc,descAr:l.descAr||'',account:l.account,cat:l.cat,qty:l.qty,price:l.price,reason:l.reason||'',unit:l.unit||'EA',mob:l.mob||''})),
        status:'draft',updatedOn:today(),resetNo:b.no};
      if(b.stsId){const ts=(S.supplierTimesheets||[]).find(t=>t.id===b.stsId);if(ts){delete ts.billId;delete ts.billNo;delete ts.billedOn;}rec.stsId=b.stsId;}
      for(const file of S.billAttachments||[])if(file.billId===b.id)file.billId=rec.id;
      S.bills=S.bills.filter(x=>x!==b); billDrafts().push(rec);
      auditLog('reset to draft',b.no,`Vendor bill ${b.no} reset to draft ${rec.no}`);
    });
    save(); render(); toast(`${b.no} reset to draft ${rec.no}`);
  }catch(err){ toast(err.message,true); }
}
function jeResetToDraft(id){
  const j=S.journal.find(x=>x.id===id); if(!j) return;
  try{
    if(j.source!=='JE') throw new Error('Reset to draft here is for manual journal entries. Reset bills and payments from their own pages.');
    if(j.reversedBy||j.reversalOf) throw new Error(`${id} is linked to a reversal and cannot be reset`);
    const lk=lockFor('JE',j.date); if(lk) throw new Error(`Period is locked up to ${lk.date} (${lk.name} lock)`);
    if(!confirm(`Reset ${id} to draft?\n\nThe entry is removed from the ledger and kept as a draft with number ${id}. Change the number in the draft if needed, then post it again.`)) return;
    let rec;
    atomicRun(()=>{
      S.journal=S.journal.filter(x=>x!==j);
      S.seq.DRF=(S.seq.DRF||0)+1; S.jeDrafts=S.jeDrafts||[];
      rec={id:'DRF-'+String(S.seq.DRF).padStart(5,'0'),date:j.date,memo:j.memo||'',source:'JE',journal:jrnOf(j),status:'draft',number:id,fromPosted:true,
        lines:j.lines.map(l=>({account:l.account,debit:l.debit||0,credit:l.credit||0,desc:l.desc||'',partner:l.partner||''}))};
      S.jeDrafts.push(rec); auditLog('reset to draft',id,`Journal entry ${id} reset to draft ${rec.id}`);
    });
    save(); render(); toast(`${id} reset to draft ${rec.id}`);
  }catch(err){ toast(err.message,true); }
}
/* ---------- reconcile notice: an advance (payment made before the bill/invoice) now has something to be applied to ---------- */
function reconcileList(kind){
  const isIn=kind==='in', out=[];
  (isIn?S.customers:S.suppliers).forEach(p=>{
    const adv=partnerAdvanceAvailable(kind,p.id); if(adv<=0.005) return;
    const docs=openDocsFor(kind,p.id); if(!docs.length) return;
    out.push({id:p.id,name:p.name,adv,docs:docs.length,open:r2(docs.reduce((s,d)=>s+d.out,0))});
  });
  return out;
}
function notifyReconcile(kind,partnerId){
  const adv=partnerAdvanceAvailable(kind,partnerId); if(adv<=0.005) return;
  const docs=openDocsFor(kind,partnerId); if(!docs.length) return;
  const p=(kind==='in'?S.customers:S.suppliers).find(x=>x.id===partnerId)||{};
  window.__reconcileNote=`RECONCILE: ${p.name||''} has an unallocated ${kind==='in'?'receipt':'payment'} of ${fmt(adv)} SAR to apply to this ${kind==='in'?'invoice':'bill'}`;
}
function reconcileBanner(kind){
  const list=reconcileList(kind); if(!list.length) return '';
  const isIn=kind==='in';
  const rows=list.map(x=>`<tr><td>${esc(x.name)}</td><td class="n">${fmt(x.adv)}</td><td class="n">${x.docs}</td><td class="n">${fmt(x.open)}</td><td><button onclick="reconcileNow('${kind}','${x.id}')">${ERPText.markupLabel("Reconcile now")}</button></td></tr>`).join('');
  return `<div class="card" style="border-left:4px solid #d97706"><h3>${ERPText.markupLabel("Reconcile needed")}</h3><p class="muted">${isIn?'These customers paid before their invoice was posted.':'These suppliers were paid before their bill was posted.'} The unallocated amount can now be applied to open ${isIn?ERPText.text("invoices"):ERPText.text("bills")}.</p>
    <table class="data"><tr><th>${isIn?ERPText.text("Customer"):ERPText.text("Supplier")}</th><th class="n">${ERPText.markupLabel("Unallocated")}</th><th class="n">${ERPText.markupLabel("Open")} ${isIn?ERPText.text("invoices"):ERPText.text("bills")}</th><th class="n">${ERPText.markupLabel("Open amount")}</th><th></th></tr>${rows}</table></div>`;
}
function reconcileNow(kind,pid){
  const isIn=kind==='in', adv=partnerAdvanceAvailable(kind,pid), docs=openDocsFor(kind,pid);
  let left=adv; const plan=[];
  docs.forEach(d=>{ const v=r2(Math.min(left,d.out)); if(v>0.004){ plan.push([d,v]); left=r2(left-v); } });
  if(!plan.length){ toast('Nothing to reconcile',true); return; }
  if(!confirm('Apply the unallocated amount to the oldest open documents?\n\n'+plan.map(([d,v])=>`${d.no}: ${fmt(v)}`).join('\n'))) return;
  try{
    atomicRun(()=>plan.forEach(([d,v])=>applyPartnerAdvance(kind,pid,d.id,v,today())));
    save(); render(); toast(`Reconciled ${fmt(r2(adv-left))} SAR`);
  }catch(err){ toast(err.message,true); }
}
// An unused advance of the chosen customer or vendor: apply it to a later document, or refund it.
function payAdvanceBlock(kind,pid){
  const isIn=kind==='in', t=today(), docs=pid?openDocsFor(kind,pid):[];
  const advanceAvailable=pid?partnerAdvanceAvailable(kind,pid):0;
  const advanceDocs=pid?docs:[];
  const advanceBlock=pid&&advanceAvailable>0.005?`<div class="card"><h3>${isIn?avT('Customer credit / advance','رصيد العميل / دفعة مقدمة'):avT('Supplier prepayment','دفعة مقدمة للمورد')}</h3><p class="muted">${avT('Available unallocated advance','الدفعة المقدمة المتاحة')}: <b>${fmt(advanceAvailable)} SAR</b>.</p>${advanceDocs.length?`<p class="muted">${isIn?avT('Apply it to a later invoice without creating another bank movement.','خصصها لفاتورة لاحقة بدون حركة بنكية أخرى.'):avT('Apply it to a later bill without creating another bank movement.','خصصها لفاتورة مورد لاحقة بدون حركة بنكية أخرى.')}</p><form class="grid" onsubmit="return applyPartnerAdvanceForm(event,'${kind}')"><input type="hidden" name="partnerId" value="${pid}"><label>${isIn?ERPText.text("Invoice"):ERPText.text("Bill")}<select name="docId" required>${advanceDocs.map(d=>`<option value="${d.id}">${esc(d.no)} · ${avT('Outstanding','المتبقي')} ${fmt(d.out)}</option>`).join('')}</select></label><label>${ERPText.markupLabel("Amount to apply (SAR)")}<input type="number" name="amount" min="0.01" step="0.01" max="${advanceAvailable}" required></label><label>${ERPText.markupLabel("Application date")}<input type="date" name="date" value="${t}" required></label><button>${ERPText.markupLabel("Apply advance")}</button></form>`:`<p class="muted">${avT('There are no open documents to allocate this advance against yet.','لا توجد مستندات مفتوحة لتخصيص هذه الدفعة حتى الآن.')}</p>`}<h3>${isIn?avT('Refund customer credit','رد رصيد العميل'):avT('Record supplier refund','تسجيل استرداد من المورد')}</h3><form class="grid" onsubmit="return refundPartnerAdvanceForm(event,'${kind}')"><input type="hidden" name="partnerId" value="${pid}"><label>${ERPText.markupLabel("Refund amount (SAR)")}<input type="number" name="amount" min="0.01" step="0.01" max="${advanceAvailable}" required></label><label>${ERPText.markupLabel("Date")}<input type="date" name="date" value="${t}" required></label><label>${isIn?avT('Refund from','الرد من'):avT('Refund received in','استُلم الاسترداد في')}<select name="account">${bankJournals().map(j=>`<option value="${j.account}" ${j.code==='BANK'?'selected':''}>${esc(j.name)}</option>`).join('')}</select></label><button class="ghost">${ERPText.markupLabel("Record refund")}</button></form></div>`:'';
  return advanceBlock;
}
function vPay(kind){
  const isIn=kind==='in', pid=(ui.payPartner||{})[kind]||'', t=today();
  const partners=isIn?S.customers:S.suppliers;
  const partnerName=id=>(partners.find(x=>x.id===id)||{}).name||'';
  const opts=`<option value="">${ERPText.markupLabel("Select…")}</option>`+partners.map(p=>`<option value="${p.id}" ${p.id===pid?'selected':''}>${esc(p.name)}</option>`).join('');
  ui.payDraftEdit=ui.payDraftEdit||{}; const pd=ui.payDraftEdit[kind]?payDrafts().find(x=>x.id===ui.payDraftEdit[kind]):null;
  const docs=pid?openDocsFor(kind,pid):[];
  const docRows=docs.map(d=>`<tr><td>${esc(d.no)}</td><td>${d.date}</td><td>${d.due}</td><td class="n">${fmt(d.out)}</td>
      <td class="n"><input type="number" name="al_${d.id}" step="0.01" min="0" max="${d.out}" value="${pd&&pd.picks&&pd.picks[d.id]?pd.picks[d.id]:''}" style="width:120px"></td></tr>`).join('');
  const advanceBlock=payAdvanceBlock(kind,pid);
  const allocBlock=pid?(docs.length
    ?`<h3>${isIn?ERPText.text("Open invoices"):'Open bills'} – ${esc(partnerName(pid))}</h3>
      <p class="muted">Leave allocations blank to apply the payment to the oldest documents first. Or enter amounts for selected documents. Any unallocated balance is automatically recorded as a ${isIn?'customer advance / credit':'supplier advance / prepayment'}.</p>
      <table><tr><th>${isIn?ERPText.text("Invoice"):ERPText.text("Bill")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Due")}</th><th class="n">${ERPText.markupLabel("Outstanding")}</th><th class="n">${ERPText.markupLabel("Allocate")}</th></tr>${docRows}</table>`
    :`<p class="muted">${isIn?'This customer has no open invoices. The full receipt will be recorded as a customer advance.':'This supplier has no open bills. The full payment will be recorded as a supplier advance.'}</p>`):'';
  const form=ui.newOpen['pay'+kind]?`<div class="card"><h3>${isIn?'Receive payment from customer':ERPText.text("Pay supplier")}</h3>
    <form onsubmit="return savePartnerPayment(event,'${kind}')">
      <div class="grid">
        <label>${isIn?ERPText.text("Customer"):ERPText.text("Supplier")}<select name="partnerId" onchange="payPick('${kind}',this.value)">${opts}</select></label>
        <label>${isIn?'Received in':ERPText.text("Paid from")}<select name="journal">${bankJournals().map(j=>`<option value="${j.code}" ${j.code===(pd?pd.journal:'BANK')?'selected':''}>${esc(j.name)}</option>`).join('')}</select></label>
        <label>${ERPText.markupLabel("Payment date")}<input type="date" name="date" value="${pd?pd.date:t}" required></label>
        <label>${ERPText.markupLabel("Amount (SAR)")}<input type="number" name="amount" step="0.01" min="0" value="${pd?pd.amount:''}" required></label>
        ${isIn?'':paymentRequestField(pd?.requestNo)}<label>${ERPText.markupLabel("Memo / reference")}<input name="memo" value="${esc(pd?pd.memo||'':'')}"></label>
        ${pd&&pd.fromPosted?`<label>${ERPText.markupLabel("Number")} <span class="muted">(reset draft: change if needed, blank = next number)</span><input name="keepNo" value="${esc(pd.number||'')}"></label>`:''}
      </div>
      ${allocBlock}
      <div class="actions"><button name="act" value="post">${isIn?ERPText.text("Record receipt"):ERPText.text("Record payment")}</button><button name="act" value="draft" class="ghost">${ERPText.markupLabel("Save draft")}</button><button type="button" class="ghost" onclick="discardPayForm('${kind}')">${ERPText.markupLabel("Discard")}</button></div>
    </form></div>`:'';
  const rows=payRows(kind).map(r=>{
    const p=r.editable?(S.payments||[]).find(x=>x.id===r.id):null;
    const editForm=p&&payEditId===p.id?`<tr><td colspan="8"><form class="grid" onsubmit="return savePayEdit(event,'${kind}')">
      <label>${ERPText.markupLabel("Payment date")}<input type="date" name="date" value="${esc(p.date)}" required></label>
      <label>${ERPText.markupLabel("Amount (SAR)")}<input type="number" name="amount" min="0.01" step="0.01" value="${Number(p.amount).toFixed(2)}" required></label>
      <label>${ERPText.markupLabel("Bank / cash journal")}<select name="journal">${bankJournals().map(j=>`<option value="${j.code}" ${j.code===p.journal?'selected':''}>${esc(j.name)}</option>`).join('')}</select></label>
      ${isIn?'':paymentRequestField(p.requestNo)}<label>${ERPText.markupLabel("Memo / reference")}<input name="memo" value="${esc(p.memo||'')}"></label>
      <div class="actions"><button>${ERPText.markupLabel("Save changes")}</button><button type="button" class="ghost" onclick="cancelPayEdit()">${ERPText.markupLabel("Cancel")}</button></div>
      <p class="muted" style="grid-column:1/-1">The allocation is adjusted automatically if you reduce the payment. Any extra amount is posted to the partner advance account. The original journal entry will be reversed.</p>
      </form></td></tr>`:'';
    return `<tr><td>${r.date}</td><td>${esc(r.no)}</td><td>${esc(partnerName(r.partnerId))}</td><td>${esc(r.against)}</td>
      <td>${esc(bankJournalName(r.account))}</td><td class="n">${fmt(r.amount)}</td><td>${r.source}</td><td>${r.editable?`<button type="button" class="ghost" onclick="openPayEdit('${r.id}')">${ERPText.markupLabel("Edit")}</button> <button type="button" class="ghost" onclick="resetPaymentToDraft('${r.id}')">${ERPText.markupLabel("Reset to draft")}</button> ${erpPreviewButton(`vcPrint('${r.id}',true)`)}<button type="button" class="ghost" onclick="vcPrint('${r.id}')">${ERPText.markupLabel("Voucher")}</button> <button type="button" class="ghost" onclick="go('vouch');ui.vc.link='${r.id}';render()">${ERPText.markupLabel("Link")}</button>`:'<span class="muted">—</span>'}</td></tr>${editForm}`;
  }).join('')||`<tr><td colspan="8" class="muted">${ERPText.markupLabel("No")} ${isIn?'customer receipts':ERPText.text("supplier payments")} yet</td></tr>`;
  return `<div class="bar"><h2 style="margin:0">${isIn?ERPText.text("Customer payments"):ERPText.text("Vendor payments")}</h2><span style="flex:1"></span>
      <button type="button" onclick="togglePay('${kind}')">${isIn?'Receive payment':ERPText.text("Pay supplier")}</button></div>
    ${reconcileBanner(kind)}${form}
    ${payDraftsCard(kind)}
    ${advanceBlock}
    <div class="card">${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("No.")}</th><th>${isIn?ERPText.text("Customer"):ERPText.text("Supplier")}</th><th>${isIn?ERPText.text("Invoice"):ERPText.text("Bill")}</th>
      <th>${ERPText.markupLabel("Journal")}</th><th class="n">${ERPText.markupLabel("Amount")}</th><th>${ERPText.markupLabel("Source")}</th><th>${ERPText.markupLabel("Action")}</th></tr>${rows}</table></div>`;
}

