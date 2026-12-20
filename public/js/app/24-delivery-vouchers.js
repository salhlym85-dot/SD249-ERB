/* ================= Delivery notes, payment requests, receipt / payment vouchers, manual payment linking ================= */
const dxSig=(labels)=>`<table class="sig">${'<tr>'+labels.map(l=>`<td><div class="sl"></div>${l}</td>`).join('')+'</tr>'}</table>`;
function dxPage(title,body){
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
  @page{size:A4;margin:10mm} body{font-family:Arial,Tahoma,sans-serif;color:#111;font-size:12.5px;padding:0 4px}
  .lh{width:100%;display:block;margin-bottom:6px} h1{font-size:17px;text-align:center;margin:8px 0 10px;padding:6px;border:1.5px solid #111;border-radius:4px;letter-spacing:.3px}
  table{width:100%;border-collapse:collapse} .kv td{border:1px solid #999;padding:6px 8px;vertical-align:top} .kv td.k{background:#f2f4f6;width:19%;font-weight:bold}
  .grid th,.grid td{border:1px solid #999;padding:6px 7px;text-align:left;vertical-align:top} .grid th{background:#eef1f4} .c{text-align:center} .r{text-align:right;white-space:nowrap}
  .amt{border:1.5px solid #111;padding:8px 10px;margin:10px 0;font-size:14px;display:flex;justify-content:space-between;gap:14px} .amt b{font-size:17px}
  .words{border:1px solid #999;padding:6px 8px;margin-bottom:10px} .sec{background:#1f3a4d;color:#fff;font-weight:bold;padding:4px 8px;margin:12px 0 0}
  .sig{margin-top:44px;table-layout:fixed} .sig td{text-align:center;padding:0 10px;font-size:11.5px;vertical-align:top} .sl{border-top:1px solid #111;margin-bottom:4px;height:34px}
  .stamp{display:inline-block;border:1.5px dashed #888;border-radius:50%;width:84px;height:84px;line-height:84px;color:#999;font-size:11px;text-align:center}
  .note{color:#555;font-size:11px;margin-top:10px} .noprint{margin:6px 0} @media print{.noprint{display:none!important}}
  </style></head><body><div class="noprint"><button onclick="window.print()">${ERPText.markupLabel("Print")}</button></div>
  <img class="lh" src="${LETTERHEAD}" alt="${ERPText.markupLabel("Company letterhead")}">${body}</body></html>`;
}
function dxOpen(title,body,preview=false){return dpOpen(dxPage(title,body),preview);}
const dxPartner=(kind,id)=>(kind==='in'?S.customers:S.suppliers).find(x=>x.id===id)||{};
const dxWords=a=>`${amountWordsEN(a)} only<br><span dir="rtl">${amountWordsAR(a)} فقط لا غير</span>`;
const dxKV=rows=>`<table class="kv">${rows.map(r=>`<tr>${r.map(c=>c.k?`<td class="k">${c.k}</td>`:`<td${c.span?` colspan="${c.span}"`:''}>${c.v??''}</td>`).join('')}</tr>`).join('')}</table>`;

/* ----- Material delivery notes ----- */
function dnEmptyRow(){return {desc:'',unit:'EA',qty:'',remarks:''};}
function dnDraft(){return {rows:[dnEmptyRow()],so:'',inv:'',edit:'',customerId:'',fields:{}};}
ui.dn=ui.dn||dnDraft();
function dnNew(){
  if(!erpModuleWrite('sales'))return toast('Sales edit access is required.',true);
  ui.dn=dnDraft();
  ui.newOpen.dn=true;
  render();
}
function dnSyncRows(){
  document.querySelectorAll('#dnRows tr[data-i]').forEach(tr=>{
    const row=ui.dn.rows[Number(tr.dataset.i)];
    if(!row)return;
    for(const key of ['desc','unit','qty','remarks'])row[key]=tr.querySelector('[name="'+key+'"]').value;
  });
}
function dnSyncForm(){
  const form=document.getElementById('deliveryNoteForm');
  if(!form)return;
  const fields=Object.fromEntries(new FormData(form));
  for(const key of ['customerId','sourceOrder','sourceInvoice','desc','unit','qty','remarks'])delete fields[key];
  ui.dn.fields=fields;
  dnSyncRows();
}
function dnOrderLines(order){
  return (order?.lines||[]).filter(line=>line.id&&!wfAux(line)&&!wfService(order,line));
}
function dnRemaining(line,editId=''){
  return Math.max(0,q4(Number(line.qty)-g1SoLineReserved(line.id,editId)));
}
function dnAvailableLines(order,editId=''){
  return wfConfirmed(order)?dnOrderLines(order).filter(line=>dnRemaining(line,editId)>0):[];
}
function dnLineRow(line,editId){
  return {desc:line.desc||'',unit:line.unit||'EA',qty:String(dnRemaining(line,editId)),remarks:'',soLineId:line.id};
}
function dnAddRow(lineId=''){
  dnSyncForm();
  const u=ui.dn;
  if(u.so){
    const order=S.salesOrders.find(record=>record.id===u.so);
    const line=dnAvailableLines(order,u.edit).find(row=>row.id===lineId&&!u.rows.some(r=>r.soLineId===row.id));
    if(!line)return;
    u.rows.push(dnLineRow(line,u.edit));
  }else u.rows.push(dnEmptyRow());
  render();
}
function dnDelRow(i){
  dnSyncForm();
  ui.dn.rows.splice(i,1);
  if(!ui.dn.so&&!ui.dn.rows.length)ui.dn.rows=[dnEmptyRow()];
  render();
}
function dnChangeCustomer(id){
  dnSyncForm();
  const u=ui.dn;
  const linked=S.salesOrders.find(order=>order.id===u.so)||S.invoices.find(invoice=>invoice.id===u.inv);
  if(linked&&linked.customerId!==id){
    u.so=u.inv='';
    u.rows=[dnEmptyRow()];
    toast('The previous delivery source was cleared because the customer changed.');
  }
  u.customerId=id;
  render();
}
function dnSource(kind,id){
  dnSyncForm();
  const u=ui.dn;
  const source=(kind==='so'?S.salesOrders:S.invoices).find(record=>record.id===id);
  u.so=source&&kind==='so'?id:'';
  u.inv=source&&kind==='inv'?id:'';
  if(source)u.customerId=source.customerId;
  if(u.so)u.rows=dnAvailableLines(source,u.edit).map(line=>dnLineRow(line,u.edit));
  else if(u.inv)u.rows=(source.lines||source.rows||[]).map(line=>({desc:line.desc||'',unit:line.unit||'EA',qty:String(line.qty??''),remarks:''}));
  else u.rows=[dnEmptyRow()];
  render();
}
function dnLinkLegacyRow(index,lineId){
  dnSyncForm();
  const u=ui.dn,row=u.rows[index];
  const order=S.salesOrders.find(record=>record.id===u.so);
  if(!row||order?.lines.some(line=>line.id===row.soLineId))return;
  const line=dnAvailableLines(order,u.edit).find(entry=>entry.id===lineId&&!u.rows.some(r=>r.soLineId===lineId));
  if(!line)return;
  row.soLineId=line.id;
  if(!row.desc)row.desc=line.desc;
  if(!row.unit)row.unit=line.unit||'EA';
  render();
}
function dnCloseForm(){ui.newOpen.dn=false;ui.dn=dnDraft();render();}
/* Delivery note numbers: DN-MT-YYYY/MM-00101, counting up inside each month (existing older numbers are left as they are) */
function nextDnNo(date){
  const dt=String(date||today()), prefix=`DN-MT-${dt.slice(0,4)}/${dt.slice(5,7)}`; let max=100;
  (S.deliveryNotes||[]).forEach(d=>{ const n=String(d.no||''); if(n.startsWith(prefix+'-')){ const v=Number(n.slice(prefix.length+1)); if(Number.isInteger(v)&&v>max) max=v; } });
  return `${prefix}-${String(max+1).padStart(5,'0')}`;
}
function dnSave(e){
  e.preventDefault(); dnSyncRows();
  if(!erpModuleWrite('sales')){toast('Sales edit access is required.',true);return false;}
  try{atomicRun(()=>{
    const f=Object.fromEntries(new FormData(e.target)); if(!f.customerId) throw new Error('Select a customer');
    if(!validDate(f.date)) throw new Error('Delivery date is required');
    const rows=ui.dn.rows.filter(r=>ui.dn.so&&r.soLineId?(r.qty===''||Number(r.qty)!==0):(String(r.desc).trim()||Number(r.qty))).map(r=>({desc:String(r.desc).trim(),unit:String(r.unit||'EA').trim()||'EA',qty:Number(r.qty),remarks:String(r.remarks||'').trim(),soLineId:ui.dn.so?(r.soLineId||''):''}));
    if(!rows.length) throw new Error('Add at least one material line');
    rows.forEach(r=>{ if(!r.desc) throw new Error('Every line needs a description'); if(!Number.isFinite(r.qty)||!(r.qty>0)) throw new Error(`${r.desc}: enter a quantity above zero`); });
    S.deliveryNotes=S.deliveryNotes||[];
    const prev=ui.dn.edit?S.deliveryNotes.find(x=>x.id===ui.dn.edit):null;
    if(prev&&(prev.billedInvId||wfEvidenceUsed('dn',prev.id))&&JSON.stringify(prev.rows.map(r=>[r.soLineId||'',Number(r.qty)]))!==JSON.stringify(rows.map(r=>[r.soLineId||'',Number(r.qty)]))) throw new Error(`${prev.no} is already invoiced (${prev.billedInvNo}); its quantities cannot be changed`);
    g1DnCheckQty(rows,ui.dn.edit||'');
    const st=G1_DN_ST.some(x=>x[0]===f.status)?f.status:'planned';if(prev&&(prev.billedInvId||prev.invId||wfEvidenceUsed('dn',prev.id))&&(!['delivered','pod'].includes(st)||String(prev.soId||'')!==String(ui.dn.so||'')||prev.customerId!==f.customerId))throw Error('Invoiced delivery source and delivery status are protected');
    if(st==='pod'&&!(String(f.receivedBy||'').trim()&&validDate(f.receivedOn))) throw new Error('Proof of delivery needs the receiver name and the received date');
    if(f.receivedOn&&!validDate(f.receivedOn)) throw new Error('POD received date is not valid');
    const so0=ui.dn.so?S.salesOrders.find(x=>x.id===ui.dn.so):null;
    if(ui.dn.so&&!wfConfirmed(so0))throw Error('Confirm the sales order first');
    if(so0)wfExecutionDate(so0,f.date);
    if(so0){
      const allowed=new Set(dnOrderLines(so0).map(l=>l.id));
      // Historical rows may stay attached to their original line.
      const prior=new Set(prev?.soId===so0.id?prev.rows.map(r=>r.soLineId):[]);
      if(rows.some(r=>!r.soLineId||!allowed.has(r.soLineId)&&!prior.has(r.soLineId)))
        throw Error('Choose a material line from the selected sales order for every delivery row.');
    }
    if(ui.dn.so&&(!so0||so0.customerId!==f.customerId))throw new Error('Sales order must belong to the selected customer');
    const inv0=ui.dn.inv?S.invoices.find(x=>x.id===ui.dn.inv):null;
    if(!so0&&!inv0)checkPartyActive(custById(f.customerId),prev?.customerId);
    if(ui.dn.inv&&(!inv0||inv0.customerId!==f.customerId))throw new Error('Invoice must belong to the selected customer');
    if(!prev&&so0){ const amt=r2(rows.reduce((a,r)=>{ const l=so0.lines.find(x=>x.id===r.soLineId); return a+(l?Number(r.qty)*Number(l.price)*(1+(CATRATE[l.cat]||0)):0); },0)); g1SalesGate({customerId:f.customerId,total:amt,stage:'delivery note',ref:so0.no,checkPrice:false}); }
    const base={date:f.date,customerId:f.customerId,soId:ui.dn.so||'',invId:ui.dn.inv||'',project:f.project.trim(),location:f.location.trim(),vehicle:f.vehicle.trim(),driver:f.driver.trim(),driverId:f.driverId.trim(),ref:f.ref.trim(),notes:f.notes.trim(),preparedBy:f.preparedBy.trim(),rows,
      waybill:String(f.waybill||'').trim(),tripNo:String(f.tripNo||'').trim(),status:st,receivedBy:String(f.receivedBy||'').trim(),receivedOn:f.receivedOn||'',podRef:String(f.podRef||'').trim(),deliveredOn:['delivered','pod'].includes(st)?((prev&&prev.deliveredOn)||f.date):''};
    if(ui.dn.edit){ const d=S.deliveryNotes.find(x=>x.id===ui.dn.edit); if(!d) throw new Error('Delivery note not found'); Object.assign(d,base); auditLog('edit delivery note',d.no,'Updated'); }
    else { const no=nextDnNo(f.date); S.deliveryNotes.push({id:uid('dn'),no,...base}); auditLog('delivery note',no,'Created'); }
    });dnCloseForm();toast('Delivery note saved');
  }catch(err){ toast(err.message,true); } return false;
}
function dnEdit(id){ if(!erpModuleWrite('sales'))return toast('Sales edit access is required.',true);const d=(S.deliveryNotes||[]).find(x=>x.id===id); if(!d) return; ui.dn={rows:d.rows.map(r=>({...r,qty:String(r.qty)})),so:d.soId||'',inv:d.invId||'',edit:id,customerId:d.customerId,fields:{}}; ui.newOpen.dn=true; render(); }
function deliveryBilled(d){
 return !!(d.billedInvId||d.invId||(S.invoices||[]).some(i=>i.dnIds?.includes(d.id)||i.fulfillment?.some(f=>f.kind==='dn'&&f.id===d.id)));
}
function canDeleteShipment(){return !window.ERPCloud?.active||ERPCloud.state.user?.role==='admin'}
function dnDelete(id){if(!canDeleteShipment())return toast('Administrator access required',true); if(!erpModuleWrite('sales'))return toast('Sales edit access is required.',true);const d=(S.deliveryNotes||[]).find(x=>x.id===id); if(d&&(deliveryBilled(d))){ toast(`${d.no} is invoiced and cannot be deleted`,true); return; } if(!d||!confirm(`Delete delivery note ${d.no}?`)) return;try{atomicRun(()=>{S.deliveryNotes=S.deliveryNotes.filter(x=>x!==d);auditLog('delete delivery note',d.no,'Deleted');});render();toast('Delivery note deleted');}catch(e){render();toast(e.message,true);} }
function dnMark(id){ const d=(S.deliveryNotes||[]).find(x=>x.id===id); if(!d) return;g1DnStatus(id,g1DnSt(d)==='delivered'?'planned':'delivered'); }
function dnPrint(id,preview=false){
  const d=(S.deliveryNotes||[]).find(x=>x.id===id); if(!d) return;
  const c=dxPartner('in',d.customerId), so=S.salesOrders.find(x=>x.id===d.soId), inv=S.invoices.find(x=>x.id===d.invId);
  const rows=d.rows.map((r,i)=>`<tr><td class="c">${i+1}</td><td>${esc(r.desc)}</td><td class="c">${esc(r.unit)}</td><td class="c">${r.qty}</td><td>${esc(r.remarks)}</td></tr>`).join('');
  const total=d.rows.reduce((s,r)=>s+Number(r.qty||0),0);
  const refs=[d.ref,so&&so.no,so&&so.cpoNo&&('PO '+so.cpoNo),inv&&inv.no].filter(Boolean).map(esc).join('<br>');
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(d.no)}</title><style>
  @page{size:A4;margin:10mm 12mm 18mm;
    @bottom-center{content:"Page " counter(page) " of " counter(pages) "\\A This is a system generated delivery note.";white-space:pre;text-align:center;font-size:8.5px;line-height:1.5;color:#657383;font-family:Calibri,Carlito,Arial,sans-serif}}
  *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{font-family:Calibri,Carlito,Arial,sans-serif;color:#263442;font-size:12px;margin:0;padding:0 6px}
  .lh{width:100%;display:block}
  .rule{height:3px;background:#173B63;margin-top:6px}
  .hbar{display:flex;justify-content:space-between;align-items:flex-end;margin-top:12px}
  .qbox{background:#173B63;color:#fff;font-size:20px;font-weight:bold;letter-spacing:.5px;padding:10px 22px;text-align:center}
  .qbox small{display:block;font-size:13px;font-weight:normal;letter-spacing:0;margin-top:2px}
  .qno .val{font-size:14px}
  .gap{height:8px}
  .strip{background:#EEF2F6;border:1px solid #DCE5EE;padding:8px 12px;margin-top:10px}
  .strip table{width:100%;border-collapse:collapse}
  .strip td{vertical-align:top;padding:5px 8px}
  .lbl{font-size:9.5px;color:#657383;letter-spacing:.4px;font-weight:bold;text-transform:uppercase}
  .val{font-size:12px;color:#263442;margin-top:3px;line-height:1.45}
  .sec{background:#173B63;color:#fff;font-weight:bold;font-size:12px;letter-spacing:.4px;padding:6px 10px;margin-top:16px;display:flex;justify-content:space-between}
  table.tbl{width:100%;border-collapse:collapse}
  table.tbl th{background:#DCE5EE;color:#173B63;font-size:11px;padding:6px;border:1px solid #DCE5EE}
  table.tbl td{padding:6px;border-bottom:1px solid #DCE5EE;vertical-align:middle;font-size:11.5px}
  table.tbl tr:nth-child(even) td{background:#F8FAFC}
  .c{text-align:center} .r{text-align:right;white-space:nowrap} .tot td{font-weight:bold;background:#EEF2F6!important;border-top:2px solid #173B63}
  .terms{padding:8px 12px;border:1px solid #DCE5EE;border-top:0;background:#F8FAFC;font-size:11.5px;line-height:1.5}
  table.sign{width:100%;border-collapse:collapse;margin-top:26px} table.sign td{width:25%;vertical-align:top;padding:0 10px}
  .sign .h{color:#173B63;font-weight:bold;font-size:11px;letter-spacing:.4px;border-bottom:1px solid #DCE5EE;padding-bottom:4px;margin-bottom:12px}
  .line{border-bottom:1px solid #263442;height:34px}
  .stamp{border:1px dashed #9AAABF;color:#8A97A8;font-size:9px;height:56px;display:flex;align-items:center;justify-content:center}
  @media print{.noprint{display:none!important}}
  </style></head><body>
  <div class="noprint" style="margin:8px 0"><button onclick="window.print()">${ERPText.markupLabel("Print / Save as PDF")}</button></div>
  <img class="lh" src="${LETTERHEAD}" alt="${ERPText.markupLabel("Company letterhead")}">
  <div class="rule"></div>
  <div class="hbar"><div class="qno"><div class="lbl">Delivery note no. | رقم الإشعار</div><div class="val"><b>${esc(d.no)}</b></div></div><div class="qbox">MATERIAL DELIVERY NOTE<small>إشعار تسليم مواد</small></div></div>
  <div class="strip"><table><tr>
    <td style="width:38%"><div class="lbl">Customer | العميل</div><div class="val"><b>${esc(c.name||'')}</b>${c.nameAr?`<div dir="rtl" style="text-align:left">${esc(c.nameAr)}</div>`:''}${c.address?`<div>${esc(c.address).replace(/\n/g,'<br>')}</div>`:''}${c.vatNo?`<div>${ERPText.markupLabel("VAT No.")} ${esc(c.vatNo)}</div>`:''}</div>
        ${d.project?`<div class="gap"></div><div class="lbl">Project / site | المشروع</div><div class="val">${esc(d.project)}</div>`:''}</td>
    <td style="width:32%"><div class="lbl">Delivery location | موقع التسليم</div><div class="val">${esc(d.location||'—')}</div>
        <div class="gap"></div><div class="lbl">Vehicle no. | رقم المركبة</div><div class="val">${esc(d.vehicle||'—')}</div>
        <div class="gap"></div><div class="lbl">Driver | السائق</div><div class="val">${esc(d.driver||'—')}${d.driverId?' · ID '+esc(d.driverId):''}</div></td>
    <td style="width:30%"><div class="lbl">Date | التاريخ</div><div class="val">${qtDMY(d.date)}</div>
        <div class="gap"></div><div class="lbl">Reference | المرجع</div><div class="val">${refs||'—'}</div></td>
  </tr></table></div>
  <div class="sec"><span>MATERIALS DELIVERED</span><span dir="rtl">المواد المسلّمة</span></div>
  <table class="tbl"><tr><th class="c" style="width:9%;white-space:nowrap">SL NO. | م</th><th>DESCRIPTION | الوصف</th><th class="c" style="width:13%;white-space:nowrap">UOM | الوحدة</th><th class="c" style="width:11%">QTY | الكمية</th><th style="width:26%">REMARKS | ملاحظات</th></tr>${rows}
  <tr class="tot"><td colspan="3" class="r">Total quantity | إجمالي الكمية</td><td class="c">${total}</td><td></td></tr></table>
  ${d.notes?`<div class="terms"><b>Notes | ملاحظات:</b> ${esc(d.notes)}</div>`:''}
  <div class="sec"><span>RECEIVER CONFIRMATION</span><span dir="rtl">إقرار المستلم</span></div>
  <div class="terms">The receiver confirms that the above materials were received in good condition and in the quantities stated.<br><span dir="rtl">يقر المستلم باستلام المواد الموضحة أعلاه بحالة جيدة وبالكميات المذكورة.</span></div>
  <table class="sign"><tr>
    <td><div class="h">PREPARED BY | أعدّه</div><div class="line"></div><div style="font-size:11px;margin-top:4px">${esc(d.preparedBy||'')}</div></td>
    <td><div class="h">DRIVER | السائق</div><div class="line"></div></td>
    <td><div class="h">RECEIVED BY | المستلم</div><div class="line"></div></td>
    <td><div class="h">COMPANY STAMP | الختم</div><div class="stamp">${ERPText.markupLabel("STAMP")}</div></td>
  </tr></table>
  </body></html>`;
  dpOpen(html,preview);
}
function dnActions(d){
  const print=`${erpPreviewButton(`dnPrint('${d.id}',true)`)}<button class="ghost" onclick="dnPrint('${d.id}')">${ERPText.markupLabel("Print")}</button>`;
  if(!erpModuleWrite('sales'))return print;
  const linked=!!(deliveryBilled(d));
  return print+` <select aria-label="Change delivery status" onchange="if(this.value)g1DnStatus('${d.id}',this.value)"><option value="">Status…</option>${G1_DN_ST.filter(x=>x[0]!==g1DnSt(d)&&(!linked||x[0]!=='cancelled')).map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}</select> ${d.soId&&['delivered','pod'].includes(g1DnSt(d))&&wfDnReady(d)>0?`<button class="ghost" onclick="g1DnInvoice('${d.id}')">${ERPText.markupLabel("Invoice")}</button>`:''} <button class="ghost" onclick="dnEdit('${d.id}')">${ERPText.markupLabel("Edit")}</button> ${linked||!canDeleteShipment()?'':`<button class="ghost btn-del" onclick="dnDelete('${d.id}')">${ERPText.markupLabel("Delete")}</button>`}`;
}
function vDN(){
  const writable=erpModuleWrite('sales'),open=writable&&!!ui.newOpen.dn, u=ui.dn, ed=u.edit?(S.deliveryNotes||[]).find(x=>x.id===u.edit):null;
  const cOpts='<option value="">'+ERPText.markupLabel('Select.')+'</option>'+partySelectOptions('cust',u.customerId);
  const order=S.salesOrders.find(record=>record.id===u.so);
  const customerOrders=S.salesOrders.filter(record=>record.id===u.so||!u.customerId||record.customerId===u.customerId);
  const available=dnAvailableLines(order,u.edit);
  const omitted=available.filter(line=>!u.rows.some(row=>row.soLineId===line.id));
  const soOpts='<option value="">'+ERPText.markupLabel('- none -')+'</option>'+customerOrders.map(record=>{
    const label=record.no||record.id;
    const hint=!wfConfirmed(record)?'Awaiting confirmation':!dnOrderLines(record).length?'No material lines':!dnAvailableLines(record,record.id===u.so?u.edit:'').length?'Material quantities already reserved or delivered':'';
    const name=label+(record.cpoNo?' · PO '+record.cpoNo:'')+(hint?' · '+ERPText.text(hint):'');
    return '<option value="'+esc(record.id)+'" '+(record.id===u.so?'selected':'')+'>'+esc(name)+'</option>';
  }).join('');
  const invOpts='<option value="">'+ERPText.markupLabel('- none -')+'</option>'+wfOptions(S.invoices.filter(invoice=>!u.customerId||invoice.customerId===u.customerId),u.inv,invoice=>invoice.no);
  const names=[...new Set((S.items||[]).map(i=>i.name).filter(Boolean))];
  const pickLine=options=>'<option value="">'+esc(ERPText.text('Select a material line'))+'</option>'+
    wfOptions(options,'',line=>line.desc+' · '+dnRemaining(line,u.edit)+' '+(line.unit||'EA'));
  const note=!order?'':!wfConfirmed(order)?'Confirm the sales order before preparing a delivery note.':
    !dnOrderLines(order).length?'This sales order has no material lines for delivery.':
    !available.length?'All material quantities are already reserved or delivered.':'Use the available quantities to record a full or partial delivery.';
  const hasServices=order&&wfConfirmed(order)&&(order.lines||[]).some(line=>wfService(order,line));
  const v={...(ed||{}),...u.fields};
  const rows=u.rows.map((r,i)=>{
    const line=order?.lines.find(entry=>entry.id===r.soLineId);
    const link=order&&!line?'<select aria-label="'+esc(ERPText.text('Select a material line'))+'" onchange="dnLinkLegacyRow('+i+',this.value)">'+pickLine(omitted)+'</select>':'';
    const max=line?' max="'+esc(dnRemaining(line,u.edit))+'"':'';
    return `<tr data-i="${i}"><td>${i+1}</td><td>${link}<input name="desc" list="dnItems" value="${esc(r.desc)}" style="min-width:240px"></td><td><input name="unit" value="${esc(r.unit)}" style="width:70px"></td><td><input name="qty" type="number" step="0.0001" min="0"${max} value="${esc(r.qty)}" style="width:90px"></td><td><input name="remarks" value="${esc(r.remarks)}"></td><td><button type="button" class="ghost btn-del" onclick="dnDelRow(${i})" aria-label="${ERPText.markupLabel('Remove line')}">×</button></td></tr>`;
  }).join('');
  const form=open?`<div class="card"><h3>${ed?'Edit '+esc(ed.no):'New material delivery note'}</h3><p class="muted">A delivery note does not post to the ledger. Pick a sales order or invoice to copy its lines, or type the materials manually.</p>
    <form id="deliveryNoteForm" onsubmit="return dnSave(event)"><div class="grid">
      <label>${ERPText.markupLabel("Customer")}<select name="customerId" data-party-lookup required onchange="dnChangeCustomer(this.value)">${cOpts}</select></label>
      <label>Delivery date<input type="date" name="date" value="${esc(v.date||today())}" required></label>
      <label>Sales order (optional)<select name="sourceOrder" onchange="dnSource('so',this.value)">${soOpts}</select></label>
      <label>Invoice (optional)<select name="sourceInvoice" onchange="dnSource('inv',this.value)">${invOpts}</select></label>
      <label>Project / site<input name="project" value="${esc(v.project||'')}"></label>
      <label>Delivery location<input name="location" value="${esc(v.location||'')}"></label>
      <label>Vehicle no.<input name="vehicle" list="g1Veh" value="${esc(v.vehicle||'')}"></label>
      <label>${ERPText.markupLabel("Driver name")}<input name="driver" list="g1Drv" value="${esc(v.driver||'')}" onchange="g1FillDriver(this)"></label>
      <label>Driver ID / Iqama<input name="driverId" value="${esc(v.driverId||'')}"></label>
      <label>Customer reference<input name="ref" value="${esc(v.ref||'')}"></label>
      <label>${ERPText.markupLabel("Prepared by")}<input name="preparedBy" value="${esc(v.preparedBy||'')}"></label>
      <label>${ERPText.markupLabel("Notes")}<input name="notes" value="${esc(v.notes||'')}"></label>
      ${g1DnExtraFields(v)}</div>
      ${note?`<p class="muted" data-delivery-source-note>${esc(ERPText.text(note))}</p>`: ''}
      ${hasServices&&!available.length?`<div class="actions"><button type="button" class="ghost" data-id="${esc(order.id)}" onclick="wfTimesheetOpen(this.dataset.id)">${ERPText.markupLabel("Record customer timesheet")}</button></div>`: ''}
      <datalist id="dnItems">${names.map(n=>`<option value="${esc(n)}">`).join('')}</datalist>
      <table class="data" id="dnRows"><tr><th>#</th><th>${ERPText.markupLabel("Description")}</th><th>${ERPText.markupLabel("Unit")}</th><th>${ERPText.markupLabel("Qty")}</th><th>${ERPText.markupLabel("Remarks")}</th><th></th></tr>${rows}</table>
      <div class="actions">${!u.so?`<button type="button" class="ghost" onclick="dnAddRow()">${ERPText.markupLabel("+ Add line")}</button>`:omitted.length?`<label>${ERPText.markupLabel("Add an order line")}<select id="dnAddOrderLine" aria-label="${ERPText.markupLabel("Add an order line")}" onchange="if(this.value)dnAddRow(this.value)">${pickLine(omitted)}</select></label>`: ''}<button type="submit" ${u.rows.length?'':'disabled'}>${ERPText.text(ed?"Save changes":"Save delivery note")}</button><button type="button" class="ghost" onclick="dnCloseForm()">${ERPText.markupLabel("Cancel")}</button></div></form></div>`:'';
  const list=(S.deliveryNotes||[]).slice().reverse().map(d=>`<tr><td>${esc(d.no)}${d.waybill?`<br><span class="muted">WB ${esc(d.waybill)}</span>`:''}</td><td>${d.date}</td><td>${esc(custName(d.customerId))}${d.soId?`<br><span class="muted">${esc((S.salesOrders.find(x=>x.id===d.soId)||{}).no||'')}</span>`:''}</td><td>${esc(d.project||'')}</td><td>${esc(d.tripNo||'')}${d.vehicle?`<br><span class="muted">${esc(d.vehicle)}</span>`:''}</td><td class="n">${d.rows.reduce((s,r)=>s+r.qty,0)}</td>
    <td>${g1DnPill(d)}${d.receivedBy?`<br><span class="muted">POD: ${esc(d.receivedBy)} ${esc(d.receivedOn||'')}</span>`:''}${d.billedInvId?`<br><span class="pill paid">Invoiced ${esc(d.billedInvNo)}</span>`:''}</td>
    <td class="inline">${dnActions(d)}</td></tr>`).join('')||'<tr><td colspan="8" class="muted">No delivery notes yet</td></tr>';
  return `<div class="pagehead">${writable?`<button class="newbtn" onclick="${open?"dnCloseForm()":'dnNew()'}">${open?ERPText.text("Close"):ERPText.text("New")}</button>`:''}<h2>${ERPText.markupLabel("Material delivery notes")}</h2></div>${form}
    <div class="card">${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("No.")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Customer")}</th><th>${ERPText.markupLabel("Project")}</th><th>${ERPText.markupLabel("Trip / vehicle")}</th><th class="n">${ERPText.markupLabel("Total qty")}</th><th>${ERPText.markupLabel("Status")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${list}</table></div>${g1BackorderCard()}${g1TripCard()}`;
}

/* ----- Payment request forms (printable) ----- */
ui.pr=ui.pr||{supplierId:'',edit:''};
const prBills=sid=>S.bills.filter(b=>b.supplierId===sid&&r2(b.total-b.paid)>0.005);
function prSet(k,v){ ui.pr[k]=v; if(k==='supplierId'){ ui.pr.billId=''; ui.pr.payeeName=''; } render(); }
function prSave(e){
  e.preventDefault();
  try{
    const f=Object.fromEntries(new FormData(e.target)), amount=r2(Number(f.amount));
    if(!f.supplierId&&!f.payeeName.trim()) throw new Error('Select a supplier or type the payee name');
    if(!validDate(f.date)) throw new Error('Request date is required'); if(!(amount>0)) throw new Error('Enter a positive amount');
    if(!f.purpose.trim()) throw new Error('Enter the purpose of the payment'); if(!f.requestedBy.trim()) throw new Error('Enter who is requesting');
    S.payRequests=S.payRequests||[];
    const base={date:f.date,needBy:f.needBy||'',supplierId:f.supplierId||'',payeeName:f.payeeName.trim(),billId:f.billId||'',amount,method:f.method,purpose:f.purpose.trim(),project:f.project.trim(),requestedBy:f.requestedBy.trim(),department:f.department.trim(),bankDetails:f.bankDetails.trim(),paymentId:f.paymentId||''};
    if(base.paymentId){ const p=(S.payments||[]).find(x=>x.id===base.paymentId); if(!p||p.kind!=='out') throw new Error('Linked vendor payment not found'); }
    if(ui.pr.edit){ const r=S.payRequests.find(x=>x.id===ui.pr.edit); Object.assign(r,base); auditLog('edit payment request',r.no,'Updated'); }
    else { const no=nextNo('PRQ'); S.payRequests.push({id:uid('prq'),no,...base}); auditLog('payment request',no,'Created'); }
    ui.newOpen.pr=false; ui.pr={supplierId:'',edit:''}; save(); render(); toast('Payment request saved');
  }catch(err){ toast(err.message,true); } return false;
}
function prEdit(id){ const r=(S.payRequests||[]).find(x=>x.id===id); if(!r) return; ui.pr={...r,edit:id}; ui.newOpen.pr=true; render(); }
function prDelete(id){ const r=(S.payRequests||[]).find(x=>x.id===id); if(!r||!confirm(`Delete payment request ${r.no}?`)) return; S.payRequests=S.payRequests.filter(x=>x!==r); save(); render(); toast('Payment request deleted'); }
function prLink(id,payId){ const r=(S.payRequests||[]).find(x=>x.id===id); if(!r) return; if(payId&&!(S.payments||[]).some(p=>p.id===payId&&p.kind==='out')){ toast('Vendor payment not found',true); return; } r.paymentId=payId||''; auditLog('link payment request',r.no,payId?'Linked to '+payId:'Unlinked'); save(); render(); toast(payId?'Linked to payment '+payId:'Link removed'); }
function prPrint(id,preview=false){
  const r=(S.payRequests||[]).find(x=>x.id===id); if(!r) return; const su=dxPartner('out',r.supplierId), b=S.bills.find(x=>x.id===r.billId), p=(S.payments||[]).find(x=>x.id===r.paymentId);
  const payee=su.name||r.payeeName;
  dxOpen(r.no,`<h1>PAYMENT REQUEST FORM | نموذج طلب دفع</h1>
  ${dxKV([[{k:'Request no. | رقم الطلب'},{v:`<b>${esc(r.no)}</b>`},{k:'Date | التاريخ'},{v:r.date}],
   [{k:'Payee | المستفيد'},{v:`${esc(payee)}${su.nameAr?'<br><span dir="rtl">'+esc(su.nameAr)+'</span>':''}${su.vatNo?("<br>"+ERPText.markupLabel("VAT")+" ")+esc(su.vatNo):''}`},{k:'Required by | مطلوب بتاريخ'},{v:esc(r.needBy||'')}],
   [{k:'Against bill | مقابل فاتورة'},{v:b?`${esc(b.no)}${b.supplierInvNo?' · supplier inv '+esc(b.supplierInvNo):''} · total ${fmt(b.total)} · outstanding ${fmt(r2(b.total-b.paid))}`:'—'},{k:'Project / dept. | المشروع / القسم'},{v:esc([r.project,r.department].filter(Boolean).join(' · '))}],
   [{k:'Payment method | طريقة الدفع'},{v:esc(r.method)},{k:'Beneficiary bank details | بيانات البنك'},{v:esc(r.bankDetails||'')}],
   [{k:'Purpose | الغرض'},{v:esc(r.purpose),span:3}]])}
  <div class="amt"><span>Amount requested | المبلغ المطلوب</span><b>${SR}${fmt(r.amount)}</b></div>
  <div class="words"><b>In words | المبلغ كتابة:</b><br>${dxWords(r.amount)}</div>
  ${p?`<p><b>Paid by voucher | تم الدفع بالسند:</b> ${esc(p.no)} on ${p.date} — ${SR}${fmt(p.amount)}</p>`:''}
  ${dxSig([`Requested by | مقدم الطلب<br>${esc(r.requestedBy)}`,'Department manager | مدير القسم','Finance review | المراجعة المالية','Approved by | الاعتماد'])}
  <p class="note">Payment is released only after the signatures above and the supporting documents (bill, purchase order, delivery or timesheet) are attached. | لا يتم الصرف إلا بعد اكتمال التواقيع وإرفاق المستندات المؤيدة.</p>`,preview);
}
function vPR(){
  const open=!!ui.newOpen.pr, u=ui.pr, ed=u.edit?(S.payRequests||[]).find(x=>x.id===u.edit):null;
  const sOpts=`<option value="">— other payee (type name) —</option>`+S.suppliers.map(s=>`<option value="${s.id}" ${s.id===u.supplierId?'selected':''}>${esc(s.name)}</option>`).join('');
  const bills=u.supplierId?prBills(u.supplierId):[];
  const bOpts=`<option value="">${ERPText.markupLabel("— none —")}</option>`+bills.map(b=>`<option value="${b.id}" ${b.id===u.billId?'selected':''}>${esc(b.no)} · outstanding ${fmt(r2(b.total-b.paid))}</option>`).join('');
  const pays=(S.payments||[]).filter(p=>p.kind==='out'&&(!u.supplierId||p.partnerId===u.supplierId));
  const pOpts=`<option value="">— not linked —</option>`+pays.map(p=>`<option value="${p.id}" ${p.id===u.paymentId?'selected':''}>${esc(p.no)} · ${p.date} · ${fmt(p.amount)}</option>`).join('');
  const bill=bills.find(b=>b.id===u.billId), defAmt=u.amount!==undefined?u.amount:(bill?r2(bill.total-bill.paid):'');
  const form=open?`<div class="card"><h3>${ed?'Edit '+esc(ed.no):'New payment request'}</h3><p class="muted">A printable request for signature. It does not post to the ledger; record the actual payment under Vendor payments, then link it here.</p>
   <form onsubmit="return prSave(event)"><div class="grid">
    <label>${ERPText.markupLabel("Supplier")}<select name="supplierId" onchange="prSet('supplierId',this.value)">${sOpts}</select></label>
    <label>Payee name (if not a supplier)<input name="payeeName" value="${esc(u.payeeName||'')}"></label>
    <label>Against bill<select name="billId" onchange="ui.pr.billId=this.value;ui.pr.amount=undefined;render()">${bOpts}</select></label>
    <label>${ERPText.markupLabel("Amount (SAR)")}<input name="amount" type="number" step="0.01" min="0" value="${esc(defAmt)}" required></label>
    <label>${ERPText.markupLabel("Request date")}<input type="date" name="date" value="${esc(u.date||today())}" required></label>
    <label>Required by<input type="date" name="needBy" value="${esc(u.needBy||'')}"></label>
    <label>Payment method<select name="method">${['Bank transfer','Cheque','Cash'].map(m=>`<option ${u.method===m?'selected':''}>${m}</option>`).join('')}</select></label>
    <label>${ERPText.markupLabel("Project")}<input name="project" value="${esc(u.project||'')}"></label>
    <label>${ERPText.markupLabel("Department")}<input name="department" value="${esc(u.department||'')}"></label>
    <label>${ERPText.markupLabel("Requested by")}<input name="requestedBy" value="${esc(u.requestedBy||'')}" required></label>
    <label style="grid-column:1/-1">Purpose of payment<input name="purpose" value="${esc(u.purpose||'')}" required></label>
    <label style="grid-column:1/-1">Beneficiary bank details (bank, account, IBAN)<input name="bankDetails" value="${esc(u.bankDetails||'')}"></label>
    <label style="grid-column:1/-1">Link to vendor payment (after it is paid)<select name="paymentId">${pOpts}</select></label></div>
    <div class="actions"><button>${ed?ERPText.text("Save changes"):ERPText.text("Save request")}</button><button type="button" class="ghost" onclick="ui.newOpen.pr=false;ui.pr={supplierId:'',edit:''};render()">${ERPText.markupLabel("Cancel")}</button></div></form></div>`:'';
  const rows=(S.payRequests||[]).slice().reverse().map(r=>{ const p=(S.payments||[]).find(x=>x.id===r.paymentId), su=dxPartner('out',r.supplierId);
    const pays2=(S.payments||[]).filter(x=>x.kind==='out'&&(!r.supplierId||x.partnerId===r.supplierId));
    return `<tr><td>${esc(r.no)}</td><td>${r.date}</td><td>${esc(su.name||r.payeeName)}</td><td>${esc(r.purpose)}</td><td class="n">${fmt(r.amount)}</td>
    <td>${p?`<span class="pill paid">Paid · ${esc(p.no)}</span>`:`<select onchange="prLink('${r.id}',this.value)"><option value="">Link payment…</option>${pays2.map(x=>`<option value="${x.id}">${esc(x.no)} · ${fmt(x.amount)}</option>`).join('')}</select>`}</td>
    <td class="inline">${erpPreviewButton(`prPrint('${r.id}',true)`)}<button class="ghost" onclick="prPrint('${r.id}')">${ERPText.markupLabel("Print")}</button> ${p?`<button class="ghost" onclick="prLink('${r.id}','')">${ERPText.markupLabel("Unlink")}</button> ${erpPreviewButton(`vcPrint('${p.id}',true)`)}<button class="ghost" onclick="vcPrint('${p.id}')">${ERPText.markupLabel("Voucher")}</button> `:''}<button class="ghost" onclick="prEdit('${r.id}')">${ERPText.markupLabel("Edit")}</button> <button class="ghost btn-del" onclick="prDelete('${r.id}')">${ERPText.markupLabel("Delete")}</button></td></tr>`; }).join('')||'<tr><td colspan="7" class="muted">No payment requests yet</td></tr>';
  return `<div class="pagehead"><button class="newbtn" onclick="${open?"ui.newOpen.pr=false;ui.pr={supplierId:'',edit:''};render()":"ui.pr={supplierId:'',edit:''};ui.newOpen.pr=true;render()"}">${open?ERPText.text("Close"):ERPText.text("New")}</button><h2>${ERPText.markupLabel("Payment requests")}</h2></div>${form}
   <div class="card">${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("No.")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Payee")}</th><th>${ERPText.markupLabel("Purpose")}</th><th class="n">${ERPText.markupLabel("Amount")}</th><th>${ERPText.markupLabel("Payment")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${rows}</table></div>`;
}

/* ----- Receipt vouchers / payment vouchers (printed from a customer receipt or vendor payment) ----- */
const pmLinked=p=>r2((p.links||[]).reduce((s,l)=>s+l.amount,0));
const pmFree=p=>r2(Math.max(0,(Number(p.advance)||0)-pmLinked(p)));
function vcPrint(id,preview=false){
  const p=(S.payments||[]).find(x=>x.id===id); if(!p){ toast('Payment not found',true); return; }
  const isIn=p.kind==='in', c=dxPartner(p.kind,p.partnerId), je=S.journal.find(j=>j.id===p.jeId);
  const lines=[...(p.allocations||[]).map(a=>[isIn?'Invoice | فاتورة':'Bill | فاتورة',a.docNo,a.amount]),...(p.links||[]).map(l=>[(isIn?'Invoice':'Bill')+' (linked '+l.date+') | مربوط',l.docNo,l.amount]),...(pmFree(p)>0.005?[[isIn?'Customer advance | دفعة مقدمة':'Supplier advance | دفعة مقدمة','Unallocated',pmFree(p)]]:[])];
  const t=isIn?'RECEIPT VOUCHER | سند قبض':'PAYMENT VOUCHER | سند صرف';
  dxOpen(p.no,`<h1>${t}</h1>
  ${dxKV([[{k:'Voucher no. | رقم السند'},{v:`<b>${esc(p.no)}</b>`},{k:'Date | التاريخ'},{v:p.date}],
   [{k:(isIn?'Received from | استلمنا من':'Paid to | صرف إلى')},{v:`${esc(c.name||p.partnerId)}${c.nameAr?'<br><span dir="rtl">'+esc(c.nameAr)+'</span>':''}${c.vatNo?("<br>"+ERPText.markupLabel("VAT")+" ")+esc(c.vatNo):''}`},{k:(isIn?'Received in | طريقة الاستلام':'Paid from | طريقة الدفع')},{v:esc(bankJournalName(p.account))}],
   [{k:'Reference / memo | البيان'},{v:esc(p.memo||'—'),span:3}],
   ...(je?[[{k:'Journal entry | قيد اليومية'},{v:esc(je.id)},{k:'Status | الحالة'},{v:'Posted | مرحّل'}]]:[])])}
  <div class="amt"><span>Amount | المبلغ</span><b>${SR}${fmt(p.amount)}</b></div>
  <div class="words"><b>In words | المبلغ كتابة:</b><br>${dxWords(p.amount)}</div>
  <div class="sec">SETTLEMENT | التسوية</div>
  <table class="grid"><tr><th>Applied to | مطبق على</th><th>Document no. | رقم المستند</th><th class="r">Amount | المبلغ</th></tr>
  ${lines.map(l=>`<tr><td>${l[0]}</td><td>${esc(l[1])}</td><td class="r">${fmt(l[2])}</td></tr>`).join('')||'<tr><td colspan="3">—</td></tr>'}
  <tr><td colspan="2" class="r"><b>Total | الإجمالي</b></td><td class="r"><b>${fmt(p.amount)}</b></td></tr></table>
  ${dxSig(isIn?['Prepared by | أعدّه','Accountant | المحاسب','Approved by | الاعتماد','Payer signature | توقيع الدافع <div class="stamp">STAMP</div>']:['Prepared by | أعدّه','Accountant | المحاسب','Approved by | الاعتماد','Receiver signature | توقيع المستلم <div class="stamp">STAMP</div>'])}`,preview);
}
ui.vc=ui.vc||{kind:'all',link:''};
function vcLinkOpen(id){ ui.vc.link=ui.vc.link===id?'':id; render(); }
function linkPaymentDocs(e,id){
  e.preventDefault(); const f=Object.fromEntries(new FormData(e.target)), p=(S.payments||[]).find(x=>x.id===id);
  try{
    if(!p) throw new Error('Payment not found'); if(!validDate(f.date)) throw new Error('Link date is required');
    const picks=Object.keys(f).filter(k=>k.startsWith('lk_')&&Number(f[k])>0).map(k=>[k.slice(3),r2(Number(f[k]))]);
    if(!picks.length) throw new Error('Enter an amount against at least one document');
    const total=r2(picks.reduce((s,x)=>s+x[1],0)); if(total>pmFree(p)+0.005) throw new Error(`Total ${fmt(total)} is more than the unlinked amount of this payment (${fmt(pmFree(p))})`);
    atomicRun(()=>{ p.links=p.links||[];
      picks.forEach(([docId,amt])=>{ const doc=(p.kind==='in'?S.invoices:S.bills).find(x=>x.id===docId); applyPartnerAdvance(p.kind,p.partnerId,docId,amt,f.date); const adv=S.advanceApplications[S.advanceApplications.length-1];
        p.links.push({advId:adv.id,docId,docNo:doc.no,amount:amt,date:f.date,jeId:adv.jeId}); });
      auditLog('link payment',p.no,`Linked ${fmt(total)} to ${picks.length} document(s)`); });
    ui.vc.link=''; save(); render(); toast(`Linked ${fmt(total)} from ${p.no}`);
  }catch(err){ toast(err.message,true); } return false;
}
function unlinkPayment(id,advId){
  const p=(S.payments||[]).find(x=>x.id===id), lk=p&&(p.links||[]).find(l=>l.advId===advId);
  try{
    if(!lk) throw new Error('Link not found');
    const je=S.journal.find(j=>j.id===lk.jeId); if(!je) throw new Error('The journal entry of this link was not found');
    const lock=lockFor('ADJ',je.date); if(lock) throw new Error(`Period is locked up to ${lock.date} (${lock.name} lock)`);
    if(!confirm(`Remove the link of ${fmt(lk.amount)} from ${p.no} to ${lk.docNo}?\n\nThe linking journal entry is removed and ${lk.docNo} becomes open again.`)) return;
    atomicRun(()=>{
      const gone=h=>String(h.jeId||'')===String(je.id);
      S.journal=S.journal.filter(j=>j!==je);
      const b=S.bills.find(x=>x.id===lk.docId); if(b&&(b.payments||[]).some(gone)){ b.payments=b.payments.filter(h=>!gone(h)); b.paid=r2(b.payments.reduce((a,h)=>a+(Number(h.applied??h.amount)||0),0)); }
      const i=S.invoices.find(x=>x.id===lk.docId); if(i&&(i.payments||[]).some(gone)){ i.payments=i.payments.filter(h=>!gone(h)); i.paidTrade=r2(i.payments.filter(h=>h.kind!=='ret').reduce((a,h)=>a+(Number(h.applied??h.amount)||0),0)); }
      S.advanceApplications=(S.advanceApplications||[]).filter(a=>a.id!==advId); p.links=p.links.filter(l=>l!==lk);
      auditLog('unlink payment',p.no,`Removed link to ${lk.docNo}`); });
    save(); render(); toast('Link removed');
  }catch(err){ toast(err.message,true); }
}
function vcLinkPanel(p){
  if(ui.vc.link!==p.id) return ''; const isIn=p.kind==='in', docs=openDocsFor(p.kind,p.partnerId), free=pmFree(p);
  const links=(p.links||[]).map(l=>`<tr><td>${esc(l.docNo)}</td><td>${l.date}</td><td class="n">${fmt(l.amount)}</td><td><button type="button" class="ghost btn-del" onclick="unlinkPayment('${p.id}','${l.advId}')">${ERPText.markupLabel("Unlink")}</button></td></tr>`).join('');
  return `<tr><td colspan="8"><div class="card"><h3>${ERPText.markupLabel("Link")} ${esc(p.no)} ${ERPText.markupLabel("to")} ${isIn?ERPText.text("invoices"):ERPText.text("bills")}</h3><p class="muted">Unlinked amount of this ${isIn?ERPText.text("receipt"):ERPText.text("payment")}: <b>${fmt(free)} SAR</b>. Choose the ${isIn?ERPText.text("invoices"):ERPText.text("bills")} it should settle and the amount for each.</p>
    ${links?`<table class="data"><tr><th>${ERPText.markupLabel("Linked to")}</th><th>${ERPText.markupLabel("Date")}</th><th class="n">${ERPText.markupLabel("Amount")}</th><th></th></tr>${links}</table>`:''}
    ${free>0.005?(docs.length?`<form onsubmit="return linkPaymentDocs(event,'${p.id}')"><label>Link date<input type="date" name="date" value="${today()}" required style="width:160px"></label>
     <table class="data"><tr><th>${isIn?ERPText.text("Invoice"):ERPText.text("Bill")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Due")}</th><th class="n">${ERPText.markupLabel("Outstanding")}</th><th class="n">Link amount</th></tr>${docs.map(d=>`<tr><td>${esc(d.no)}</td><td>${d.date}</td><td>${d.due}</td><td class="n">${fmt(d.out)}</td><td class="n"><input type="number" name="lk_${d.id}" step="0.01" min="0" max="${Math.min(d.out,free)}" style="width:120px"></td></tr>`).join('')}</table>
     <div class="actions"><button>${ERPText.markupLabel("Link selected")}</button><button type="button" class="ghost" onclick="vcLinkOpen('${p.id}')">${ERPText.markupLabel("Close")}</button></div></form>`:`<p class="muted">No open ${isIn?ERPText.text("invoices"):ERPText.text("bills")} for this ${isIn?ERPText.text("customer"):ERPText.text("supplier")}. Post the ${isIn?ERPText.text("invoice"):ERPText.text("bill")} first, then link it here.</p>`):`<p class="muted">Nothing left to link on this ${isIn?ERPText.text("receipt"):ERPText.text("payment")}.</p>`}</div></td></tr>`;
}
function vVouch(){
  const k=ui.vc.kind;
  const tabs=[['all','All'],['in','Receipt vouchers'],['out','Payment vouchers']].map(([v,l])=>`<button type="button" class="${k===v?'':'ghost'}" onclick="ui.vc.kind='${v}';render()">${l}</button>`).join(' ');
  const list=(S.payments||[]).filter(p=>k==='all'||p.kind===k).slice().sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:(a.no<b.no?1:-1));
  const rows=list.map(p=>{ const free=pmFree(p), isIn=p.kind==='in';
    return `<tr><td>${esc(p.no)}</td><td>${isIn?ERPText.text("Receipt"):ERPText.text("Payment")}</td><td>${p.date}</td><td>${esc(dxPartner(p.kind,p.partnerId).name||p.partnerId)}</td><td>${esc([...(p.allocations||[]).map(a=>a.docNo),...(p.links||[]).map(l=>l.docNo)].join(', '))||'<span class="muted">—</span>'}</td><td class="n">${fmt(p.amount)}</td><td class="n">${free>0.005?`<span class="pill partial">${fmt(free)}</span>`:'<span class="muted">0.00</span>'}</td>
    <td class="inline">${erpPreviewButton(`vcPrint('${p.id}',true)`)}<button class="ghost" onclick="vcPrint('${p.id}')">${ERPText.markupLabel("Print voucher")}</button> <button class="ghost" onclick="vcLinkOpen('${p.id}')">${(p.links||[]).length||free>0.005?'Link / unlink':'Links'}</button></td></tr>${vcLinkPanel(p)}`; }).join('')||'<tr><td colspan="8" class="muted">No receipts or payments yet. Record them under Customer payments / Vendor payments.</td></tr>';
  return `<div class="pagehead"><h2>${ERPText.markupLabel("Receipt &amp; payment vouchers")}</h2></div><p class="muted">Every customer receipt and vendor payment has a printable voucher. Use <b>${ERPText.markupLabel("Link")}</b> to settle bills or invoices manually from the unlinked amount of a payment (for example an advance posted before the bill existed).</p>
   <div class="card"><div class="inline">${tabs}</div>${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("Voucher no.")}</th><th>${ERPText.markupLabel("Type")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Partner")}</th><th>${ERPText.markupLabel("Settles")}</th><th class="n">${ERPText.markupLabel("Amount")}</th><th class="n">${ERPText.markupLabel("Unlinked")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${rows}</table></div>`;
}

