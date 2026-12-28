/* Commercial workflow: orders, evidence and safe revisions. Existing documents are not migrated or rewritten. */
const wfNotCancelled=d=>!!d&&!['cancelled','rejected'].includes(d.status);
const wfConfirmed=d=>wfNotCancelled(d)&&(!d.status||['confirmed','approved','accepted','sent'].includes(d.status));
const wfList=k=>k==='cpo'?S.customerPos:k==='so'?S.salesOrders:S.purchaseOrders;
const wfModule=k=>k==='po'?'purchase':'sales';
const wfStatus=d=>d.status||'confirmed';
const wfNum=n=>Number(n)||0;
const wfSame=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const wfId=x=>esc(String(x||''));
// HOURLY is the code of "Hourly" in the unit list.
const wfHourly=l=>['HR','HOUR','H','HRS','HOURS','HOURLY'].includes(String(l.unit||'').toUpperCase());
const wfAux=l=>/^MOB \/ DEMOB|^Transportation charges/.test(l.desc||'');
const wfService=(so,l)=>!wfAux(l)&&(so.kind==='service'||['HR','DAY','MONTH','HOUR','MO','H','D','MON'].includes(String(l.unit||'').toUpperCase())||['service','rental','manpower'].includes(prodOf(l.itemId)?.type));
/* The type chosen on the sales order decides its invoice document: equipment rental or material supply.
   kind 'service' is equipment rental, 'materials' is material supply. */
const wfTypeT=(en,ar)=>ERPText.language==='ar'?ar:en;
const wfOrderTypeLabel=kind=>kind==='service'?wfTypeT('Equipment rental','تأجير معدات'):wfTypeT('Material supply','توريد مواد');
const wfEquipmentLine=l=>!!l.unitId||['HR','DAY','MONTH','HOUR','HRS','HOURS','MO','H','D','MON'].includes(String(l.unit||'').toUpperCase())||['service','rental','manpower'].includes(prodOf(l.itemId)?.type);
const wfMainLines=so=>(so?.lines||[]).filter(l=>!wfAux(l));
function wfOrderType(so){
 if(!so)return '';
 if(so.kind==='service')return 'rental';
 // Older rental orders were often left on the form's former default, Materials.
 const lines=wfMainLines(so);return lines.length&&lines.every(wfEquipmentLine)?'rental':'material';
}
function wfCheckOrderType(so){
 if(!['service','materials'].includes(so.kind))throw Error(wfTypeT('Choose the order type: Equipment rental or Material supply','اختر نوع الأمر: تأجير معدات أو توريد مواد'));
 const lines=wfMainLines(so);
 // A mixed order may be either type: its material lines keep their delivery and stock flow under Material supply.
 if(so.kind==='materials'&&lines.length&&lines.every(wfEquipmentLine))throw Error(wfTypeT('This order has only equipment lines. Choose the order type Equipment rental.','يحتوي الأمر على بنود معدات فقط. اختر نوع الأمر: تأجير معدات.'));
 if(so.kind==='service'&&lines.length&&lines.every(l=>prodOf(l.itemId)?.type==='material'&&!wfEquipmentLine(l)))throw Error(wfTypeT('This order has only material products. Choose the order type Material supply.','يحتوي الأمر على مواد فقط. اختر نوع الأمر: توريد مواد.'));
}
const wfOrderTypeField=p=>'<label>'+esc(wfTypeT('Order type (decides the invoice document)','نوع الأمر (يحدد مستند الفاتورة)'))+'<select name="kind" required data-order-type><option value="">'+esc(wfTypeT('Choose…','اختر…'))+'</option>'+['service','materials'].map(k=>'<option value="'+k+'" '+(p.id&&(p.kind==='service'?'service':'materials')===k?'selected':'')+'>'+esc(wfOrderTypeLabel(k))+'</option>').join('')+'</select></label>';
const wfEvidenceDocs=(so,l)=>{
 const docs=[];
 if(!wfService(so,l))for(const d of S.deliveryNotes||[])if(d.soId===so.id&&['delivered','pod'].includes(g1DnSt(d))&&!d.invId){
   const q=(d.rows||[]).filter(x=>x.soLineId===l.id).reduce((s,x)=>s+wfNum(x.qty),0);if(q>0)docs.push({kind:'dn',id:d.id,qty:q4(q),date:d.date,no:d.no});
 }
 if(wfService(so,l))for(const t of S.customerTimesheets||[])if(t.soId===so.id&&t.status==='approved'){
   const q=(t.rows||[]).filter(x=>x.soLineId===l.id).reduce((s,x)=>s+wfNum(x.qty),0);if(q>0)docs.push({kind:'cts',id:t.id,qty:q4(q),date:t.endDate,no:t.no});
 }
 return docs.sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.id).localeCompare(String(b.id)));
};
function wfEvidenceAllocated(kind,id,lineId){
 let qty=0;
 for(const inv of S.invoices||[])if(!inv.creditedBy){if(Array.isArray(inv.fulfillment)){qty+=inv.fulfillment.filter(x=>x.kind===kind&&x.id===id&&x.lineId===lineId).reduce((s,x)=>s+wfNum(x.qty),0);}
 else if(kind==='dn'&&(inv.dnIds||[]).includes(id)){const d=(S.deliveryNotes||[]).find(x=>x.id===id);qty+=Math.min((d?.rows||[]).filter(x=>x.soLineId===lineId).reduce((s,x)=>s+wfNum(x.qty),0),(inv.lines||[]).filter(x=>x.soLineId===lineId).reduce((s,x)=>s+wfNum(x.qty),0));}}
 return q4(qty);
}
function wfEvidenceUsed(kind,id){return (S.invoices||[]).some(i=>!i.creditedBy&&((i.fulfillment||[]).some(x=>x.kind===kind&&x.id===id)||(kind==='dn'&&(i.dnIds||[]).includes(id))));}
function wfReadySales(so,l){
 if(!l||!wfConfirmed(so))return 0;const rem=q4(l.qty-wfNum(l.invoicedQty));
 if(!g1Cfg().deliveredOnly)return Math.max(rem,0);
 const evidence=wfAux(l)?(so.lines.some(x=>!wfAux(x)&&wfEvidenceDocs(so,x).length)?l.qty:0):wfEvidenceDocs(so,l).reduce((n,d)=>n+d.qty,0);
 return Math.max(0,q4(Math.min(rem,evidence-wfNum(l.invoicedQty))));
}
function wfDnReady(d){const so=S.salesOrders.find(x=>x.id===d.soId);return !so?0:(d.rows||[]).reduce((n,r)=>n+Math.max(0,Math.min(wfReadySales(so,so.lines.find(l=>l.id===r.soLineId)),r.qty-wfEvidenceAllocated('dn',d.id,r.soLineId))),0);}
function wfAllocateSales(so,picked,ids,invoiceDate){
 const strict=g1Cfg().deliveredOnly, out=[], selected=new Set(ids||[]);
 for(const p of picked){const l=so.lines.find(x=>x.id===p.soLineId);if(wfAux(l))continue;let remaining=p.qty;
   let docs=wfEvidenceDocs(so,l).filter(x=>!invoiceDate||x.date<=invoiceDate), historical=Math.max(0,wfNum(l.invoicedQty)-docs.reduce((s,x)=>s+wfEvidenceAllocated(x.kind,x.id,l.id),0));
   // Legacy invoices without evidence consume earliest confirmed evidence conservatively.
   const available=docs.map(d=>{let q=Math.max(0,q4(d.qty-wfEvidenceAllocated(d.kind,d.id,l.id)));const used=Math.min(q,historical);historical=q4(historical-used);return {...d,qty:q4(q-used)};});
   for(const d of available){if(selected.size&&!(d.kind==='dn'&&selected.has(d.id)))continue;const qty=q4(Math.min(remaining,d.qty));if(qty>0){out.push({kind:d.kind,id:d.id,lineId:l.id,qty});remaining=q4(remaining-qty);}if(remaining<=0)break;}
   if(remaining>1e-9&&(strict||selected.size))throw Error(l.desc+': insufficient unbilled confirmed delivery/service evidence');
 }
 return out;
}
function wfSupplierEvidence(po,l,stsId,asOf){
 return (S.supplierTimesheets||[]).filter(t=>t.poId===po.id&&t.supplierId===po.supplierId&&docStatus(t)==='approved'&&(!stsId||t.id===stsId)&&(!asOf||(t.endDate||t.month+'-31')<=asOf)).reduce((n,t)=>n+(t.poAllocations||[]).filter(a=>a.poLineId===l.id).reduce((s,a)=>s+wfNum(a.qty),0),0);
}
function wfReadyPurchase(po,l,stsId,asOf){
 if(!wfConfirmed(po)||!l)return 0;const rem=Math.max(0,q4(l.qty-wfNum(l.billedQty)));if(!g1Cfg().receivedOnly)return rem;
 if(stsId){const t=(S.supplierTimesheets||[]).find(x=>x.id===stsId);if(t?.poId===po.id&&!t.billId&&(!asOf||(t.endDate||t.month+'-31')<=asOf))return Math.max(0,Math.min(rem,q4((t.poAllocations||[]).filter(a=>a.poLineId===l.id).reduce((n,a)=>n+wfNum(a.qty),0))));}
 const ev=(asOf?(S.poReceipts||[]).filter(g=>g.poId===po.id&&g.date<=asOf).flatMap(g=>g.lines||[]).filter(x=>x.poLineId===l.id).reduce((n,x)=>n+wfNum(x.qty),0):g1PoLineReceived(l.id))+wfSupplierEvidence(po,l,undefined,asOf);return Math.max(0,Math.min(rem,q4(ev-wfNum(l.billedQty))));
}
function wfExecutionDate(so,date){if(so.plannedFrom&&date<so.plannedFrom)throw Error('Execution before order start: '+so.plannedFrom);const po=S.customerPos.find(p=>p.id===so.cpoId);if(po?.validFrom&&date<po.validFrom)throw Error('Customer PO starts on '+po.validFrom);if(po?.validTo&&date>po.validTo)throw Error('Customer PO expired on '+po.validTo);}
function wfUsage(k,d,l){
 if(k==='cpo')return (S.salesOrders||[]).filter(wfNotCancelled).flatMap(s=>s.lines||[]).filter(x=>x.cpoLineId===l.id).reduce((n,x)=>n+wfNum(x.qty),0);
 if(k==='so')return Math.max(wfNum(l.invoicedQty),g1SoLineReserved(l.id),g1SoLinePO(l.id),(S.customerTimesheets||[]).filter(t=>t.soId===d.id&&wfNotCancelled(t)).flatMap(t=>t.rows||[]).filter(x=>x.soLineId===l.id).reduce((n,x)=>n+wfNum(x.qty),0));
 return Math.max(wfNum(l.billedQty),g1PoLineReceived(l.id),(S.supplierTimesheets||[]).filter(t=>t.poId===d.id&&wfNotCancelled(t)).flatMap(t=>t.poAllocations||[]).filter(x=>x.poLineId===l.id).reduce((n,x)=>n+wfNum(x.qty),0));
}
function wfReplaceOrder(k,next,d){
 if(!erpModuleWrite(wfModule(k)))throw Error('Edit permission required');
 const list=wfList(k),old=list.find(x=>x.id===d.editId);if(!old||!wfNotCancelled(old))throw Error('Order is not editable');
 const used=old.lines.some(l=>wfUsage(k,old,l)>0);
 const ids=d.lineIds||[];let n=0;
 const party=k==='po'?'supplierId':'customerId';
 if(used&&(!wfSame(old[party],next[party])||String(old.kind||'materials')!==String(next.kind||'materials')||String(old.date)!==String(next.date)))throw Error('Cannot change party, activity or source date after execution');
 if(k==='so'&&old.cpoId){const p=S.customerPos.find(x=>x.id===old.cpoId);if(old.customerId!==next.customerId||!p||next.plannedFrom<p.validFrom||p.validTo&&next.plannedFrom>p.validTo)throw Error('Customer and planned dates must respect the linked PO');}
 if(k==='cpo'&&used&&(old.custPoNo!==next.custPoNo||old.validFrom!==next.validFrom||String(old.validTo||'')!==String(next.validTo||'')||String(old.quotationId||'')!==String(next.quotationId||'')))throw Error('Linked customer PO reference and validity are protected');
 if(k==='so'&&used&&String(old.plannedFrom||old.date)!==String(next.plannedFrom||next.date))throw Error('Execution start is protected after execution');
 const reserved=new Set(old.lines.map(l=>l.id)); const seen=new Set();
 next.lines=next.lines.map((l,i)=>{const prev=old.lines.find(x=>x.id===ids[i]);if(prev){if(seen.has(prev.id))throw Error('Duplicate order line');seen.add(prev.id);
  const u=wfUsage(k,old,prev), terms=['desc','descAr','itemId','account','cat','reason','unit','price'];
  if(u>0&&(l.qty+1e-9<u||terms.some(f=>String(l[f]??'')!==String(prev[f]??''))))throw Error(prev.desc+': linked line is protected; quantity must remain at least '+u);
  if(k==='so'&&prev.cpoLineId){const cl=S.customerPos.find(p=>p.id===old.cpoId)?.lines.find(x=>x.id===prev.cpoLineId);if(!cl||l.qty>cpoRemaining(cl)+prev.qty+1e-9||terms.some(f=>String(l[f]??'')!==String(prev[f]??'')))throw Error('Customer PO lines and remaining quantity must be respected');}
  if(k==='po'&&prev.soLineId){const sl=findSOLine(prev.soLineId);if(!sl||l.qty>sl.qty-g1SoLinePO(sl.id)+prev.qty+1e-9)throw Error('Supplier quantity exceeds linked sales order');}
  return {...prev,...l,id:prev.id,cpoLineId:prev.cpoLineId,soLineId:prev.soLineId,invoicedQty:prev.invoicedQty,billedQty:prev.billedQty};}
  if(k==='so'&&old.cpoId)throw Error('Add new lines on the customer PO, then create a separate sales order');
  let id;do{id=old.id+'-L'+(++n);}while(reserved.has(id));reserved.add(id);return {...l,id};
 });
 for(const l of old.lines)if(!seen.has(l.id)&&wfUsage(k,old,l)>0)throw Error('Cannot remove linked line: '+l.desc);
 if(k==='cpo'&&used){for(const x of S.salesOrders.filter(s=>s.cpoId===old.id&&wfNotCancelled(s)))if(x.plannedFrom&&next.validFrom>x.plannedFrom)throw Error('Validity would invalidate linked sales order');}
 const c=calcLines(next.lines);next.lines=c.rows;next.net=c.net;next.vat=c.vat;next.total=c.total;
 const changedCore=!wfSame(old.lines,next.lines)||old[party]!==next[party]||old.date!==next.date;
 if(wfConfirmed(old)&&changedCore&&!erpModuleAction(wfModule(k),'approve'))throw Error('Approval permission is required to revise confirmed quantities or prices');
 const rec={...old,...next,id:old.id,no:old.no,status:old.status,revision:(old.revision||0)+1,updatedOn:today()};
 if(k==='cpo')Object.assign(rec,{terms:old.terms,termsRef:old.termsRef,termsAcceptedOn:old.termsAcceptedOn});
 if(k==='po')Object.assign(rec,{wording:old.wording,print:old.print});
 list[list.indexOf(old)]=rec;auditLog('order revision',rec.no,'Revision '+rec.revision);return rec;
}
function wfTransition(k,id,to){
 try{const m=wfModule(k);if(!erpModuleWrite(m))throw Error('Edit permission required');atomicRun(()=>{const d=wfList(k).find(x=>x.id===id);if(!d)throw Error('Order not found');const from=wfStatus(d);
 if(to==='review'&&from==='draft'){}else if(to==='confirmed'&&['draft','review'].includes(from)){if(!erpModuleAction(m,'approve'))throw Error('Approval permission required');}
 else if(to==='draft'&&from==='review'){if(!erpModuleAction(m,'cancel'))throw Error('Cancellation permission required');}
 else if(to==='cancelled'&&wfNotCancelled(d)){if(!erpModuleAction(m,'cancel'))throw Error('Cancellation permission required');if(d.lines.some(l=>wfUsage(k,d,l)>0))throw Error('Order has linked execution; reverse or resolve linked documents first');if(!confirm('Cancel '+d.no+'?'))return;}
 else throw Error('Invalid state transition');d.status=to;
 if(k==='so'&&to==='confirmed'&&d.pendingPurchaseIds?.length)puApplyPending(d);
 auditLog('order status',d.no,to);});render();}catch(e){toast(e.message,true);}
}
function wfActions(k,d){
 if(!erpModuleWrite(wfModule(k))||!wfNotCancelled(d))return '';
 const s=wfStatus(d),m=wfModule(k),id=wfId(d.id), btn=(label,act)=>'<button class="ghost" onclick="wfTransition(\''+k+'\',\''+id+'\',\''+act+'\')">'+label+'</button>';
 return '<button class="ghost" onclick="wfRelated(\''+k+'\',\''+id+'\')">Related</button> '+(s==='review'?'': '<button class="ghost" onclick="wfEdit(\''+k+'\',\''+id+'\')">Edit</button> ')+(s==='draft'?btn('Submit for review','review'):'')+' '+(['draft','review'].includes(s)&&erpModuleAction(m,'approve')?btn('Confirm','confirmed'):'')+' '+(s==='review'&&erpModuleAction(m,'cancel')?btn('Back to draft','draft'):'')+' '+(erpModuleAction(m,'cancel')&&!d.lines.some(l=>wfUsage(k,d,l)>0)?btn('Cancel','cancelled'):'');
}
function wfDue(date,terms,fallback){
 const key=commercialPaymentKey(terms);
 const days=key==='ADVANCE'||key==='IMMEDIATE'?0:key==='1W'?7:key?Number(key.slice(0,-1)):Number(fallback)||0;
 return addDays(date,days);
}
function wfOpenSO(id){if(!erpModuleWrite('sales'))return toast('Sales edit access is required.',true);go('so','sales');ui.newOpen.so=true;draft.cpo=id;render();}
function wfEdit(k,id){if(!erpModuleWrite(wfModule(k)))return;go(k,wfModule(k));draft.wfEdit=id;ui.newOpen[k]=false;render();document.getElementById('wfOrderForm')?.scrollIntoView({behavior:'smooth'});}
function wfClose(){draft.wfEdit='';draft.ctsEdit='';ui.wfDirect=false;ui.newOpen[view]=false;render();}
function wfOptions(list,value,label){return list.map(x=>'<option value="'+wfId(x.id)+'" '+(x.id===value?'selected':'')+'>'+esc(label(x))+'</option>').join('');}
function wfRow(l={},k='cpo'){const mc=l.unitId&&(S.fleet||[]).find(u=>u.id===l.unitId);return '<tr><td><input type="hidden" name="lid" value="'+wfId(l.id)+'">'+(k==='po'?'<input type="hidden" name="unitId" value="'+wfId(l.unitId||'')+'">'+(mc?'<small class="muted" data-line-machine>'+esc([ERPText.text('Machine')+': '+[mc.code,mc.plate].filter(Boolean).join(' · '),rentalRateText(l)].filter(Boolean).join(' · '))+'</small>':''):'')+'<input name="desc" required value="'+wfId(l.desc)+'" style="min-width:160px"><input name="descAr" placeholder="Arabic (optional)" value="'+wfId(l.descAr)+'">'+rentalOrderFields(l,k)+'</td><td><select name="itemId" onchange="wfPickOrderItem(this)"><option value="">Manual</option>'+wfOptions(itemsForPick(l.itemId),l.itemId,x=>x.name)+'</select></td><td><input name="unit" list="commercialUnitChoices" autocomplete="off" dir="auto" aria-label="'+esc(ERPText.text("Unit of measure"))+'" placeholder="'+esc(ERPText.text("Select or type a unit"))+'" value="'+wfId(l.unit||'EA')+'" required style="width:115px"></td><td><input name="qty" type="number" min="0.0001" step="any" required value="'+(l.qty??1)+'" style="width:80px"></td><td><input name="price" type="number" min="0" step="any" required oninput="rentalPriceTyped(this)" value="'+(l.price??0)+'" style="width:100px"></td><td><select name="account"><option value="">Auto</option>'+((S.coa||[]).filter(a=>a.active!==false&&[k==='po'?'expense':'revenue','asset'].includes(a.type)).map(a=>'<option value="'+wfId(a.code)+'" '+(a.code===l.account?'selected':'')+'>'+esc(a.code+' '+a.name)+'</option>').join(''))+'</select></td><td><select name="cat">'+['S','Z','E','O'].map(c=>'<option '+(c===(l.cat||'S')?'selected':'')+'>'+c+'</option>').join('')+'</select><input name="reason" placeholder="VAT reason" value="'+wfId(l.reason)+'"></td><td><button type="button" class="ghost" onclick="this.closest(\'tr\').remove()">Remove</button></td></tr>';}
function wfPickOrderItem(select){
 const item=S.items.find(i=>i.id===select.value);
 if(!item)return;
 const form=select.form,row=select.closest('tr'),buy=!!form.elements.supplierId,accounts=itemAccounts(item);
 const field=name=>row.querySelector('[name="'+name+'"]');

 // A purchase order without a supplier takes the product's default vendor. On a line that names a machine, the product
 // only says the type: the machine's description and rental rate stay.
 if(buy&&!form.elements.supplierId.value&&item.defaultVendorId){form.elements.supplierId.value=item.defaultVendorId;}
 if(!buy&&field('unitId')?.value&&item.type!=='material'){if(!field('account').value)field('account').value=accounts.income||accounts.sales||'';return;}
 field('desc').value=item.name;
 field('descAr').value=item.nameAr||'';
 field('unit').value=commercialUnitLabel(item.unit||'EA');
 field('account').value=(buy?accounts.expense:accounts.income||accounts.sales)||'';
 field('cat').value=item.cat||'S';
 field('reason').value=item.reason||'';
 field('price').value=productLinePrice(item,buy,form.elements.customerId?.value);
 // A vendor price already typed for the line stays.
 if(buy&&Number(field('rateAmount')?.value)>0)rentalRate(field('rateAmount'));
}
function wfAddLine(k){const body=document.querySelector('#wfLines');body.insertAdjacentHTML('beforeend',wfRow({},k));if(k==='po')rentalBuyKind(body.closest('form'));}
function wfQuotationLines(q){const rows=[];for(const l of q.lines||[]){rows.push({...l,id:''});if(l.mob>0)rows.push({...l,id:'',itemId:'',unitId:'',monthRate:0,rateBasis:'',desc:'MOB / DEMOB - '+l.desc,unit:'LUMP',qty:1,price:Number(l.mob)});}if(q.transport>0)rows.push({desc:'Transportation charges',qty:1,price:q.transport,unit:'LUMP',cat:'S',account:rows[0]?.account||''});return rows;}
function wfOrderForm(k,d){
 if(!erpModuleWrite(wfModule(k)))return '';
 const p=d||{}, isPO=k==='po',isCPO=k==='cpo';
 const field=(name,label,val,type='text')=>'<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+wfId(val)+'" '+(type==='date'&&name==='date'?'required':'')+'></label>';
 const fixed=isCPO&&p.id;
 return '<div class="card wf-order"><h3>'+(p.id?'Edit '+esc(p.no):'New '+(isCPO?'customer PO':isPO?'purchase order':'direct sales order'))+'</h3><form id="wfOrderForm" onsubmit="return wfSaveOrder(event,\''+k+'\')"><input type="hidden" name="editId" value="'+wfId(p.id)+'"><div class="grid">'+wfOrderPartyField(p,isPO,isCPO)+field('date','Document date',p.date||today(),'date')+
 (isCPO?field('custPoNo','Customer PO number',p.custPoNo)+field('validFrom','Valid from',p.validFrom||today(),'date')+field('validTo','Valid to (optional)',p.validTo,'date')+'<label>'+esc(ERPText.text('Quotation (optional)'))+'<select name="quotationId" data-selected="'+esc(p.quotationId||'')+'" '+(!p.customerId?'disabled ':'')+(!fixed?'onchange="wfQuoteFill(this)"':'')+'>'+wfCustomerQuotationOptions(p.customerId,p.quotationId)+'</select></label>':'')+
 (k==='so'?field('plannedFrom','Planned execution start',p.plannedFrom||p.date||today(),'date'):'')+
 (k==='so'?wfOrderTypeField(p):'<label>Activity<select name="kind" '+(isPO?'onchange="rentalBuyKind(this.form)"':'')+'><option value="materials" '+(['service','equipment'].includes(p.kind)?'':'selected')+'>Materials</option><option value="service" '+(['service','equipment'].includes(p.kind)?'selected':'')+'>Equipment / manpower / services</option></select></label>')+'<label>Project<select name="projectId"><option value="">None</option>'+wfOptions(S.projects||[],p.projectId,x=>x.name)+'</select></label>'+(k==='so'&&!p.id&&typeof puNewChoice==='function'?puNewChoice():'')+field('site','Project site',p.site)+commercialPaymentField(p.payTerms,isPO?'purchase':'sales',true)+field('note','Reference / notes',p.note)+'</div>'+commercialUnitChoices()+'<div style="overflow:auto"><table class="data"><thead><tr><th>Description</th><th>Product</th><th>'+ERPText.markupLabel('UOM')+'</th><th>Qty</th><th>Rate</th><th>Account</th><th>VAT</th><th></th></tr></thead><tbody id="wfLines">'+(p.lines?.length?p.lines:[{}]).map(l=>wfRow(l,k)).join('')+'</tbody></table></div><button type="button" class="ghost" onclick="wfAddLine(\''+k+'\')">+ Add line</button><label>Conditions<textarea name="conditions" rows="3">'+esc(p.conditions||'')+'</textarea></label>'+
 (isCPO?customerPoSourceForm(p)+'<label class="chk"><input type="checkbox" name="acceptTerms" value="yes" required '+(p.termsAccepted?'checked':'')+'> Customer accepted the documented terms</label>':'')+
 (isPO?'<label class="chk"><input type="checkbox" name="vatShow" value="1" '+(p.vatShow?'checked':'')+'> Show VAT separately</label>':'')+
 ("<div class=\"actions\"><button type=\"submit\">"+ERPText.markupLabel("Save")+" ")+(p.id?'changes':'draft')+'</button><button type="button" class="ghost" onclick="wfClose()">Discard</button></div></form></div>';
}
async function wfSaveOrder(e,k){e.preventDefault();try{if(!erpModuleWrite(wfModule(k)))throw Error('Edit permission required');const f=Object.fromEntries(new FormData(e.target)),lineIds=[],lines=[...e.target.querySelectorAll('#wfLines tr')].map(tr=>{const v=n=>tr.querySelector('[name="'+n+'"]').value;const unit=tr.querySelector('[name=unit]'),lineId=v('lid');lineIds.push(lineId);return {unitId:tr.querySelector('[name=unitId]')?.value||'',...rentalReadRate(tr),desc:v('desc'),descAr:v('descAr'),itemId:v('itemId'),unit:lineId&&unit.value===unit.defaultValue?unit.value:qtUnitCode(unit.value),qty:Number(v('qty')),price:Number(v('price')),account:v('account'),cat:v('cat'),reason:v('reason')};});if(!validDate(f.date))throw Error('Valid date required');if(k==='cpo'){const file=e.target.elements.sourceFile?.files?.[0];if(file)f.sourceAttachment=await ERPPoAttachment.fromFile(file);else if(f.removeAttachment==='yes')f.sourceAttachment=null;else f.sourceAttachment=S.customerPos.find(p=>p.id===f.editId)?.sourceAttachment||null;}
 const machinesBefore=JSON.parse(JSON.stringify({fleet:S.fleet,salesOrders:S.salesOrders,purchaseOrders:S.purchaseOrders,contracts:S.contracts,customerPos:S.customerPos}));
 atomicRun(()=>{if(k==='cpo')createCustomerPO({...f,lines,lineIds});else if(k==='po')createPurchaseOrder({...f,kind:f.kind==='service'&&S.purchaseOrders.find(x=>x.id===f.editId)?.kind==='equipment'?'equipment':f.kind,lines,lineIds});else{const old=f.editId?S.salesOrders.find(x=>x.id===f.editId):null;if(!custById(f.customerId))throw Error('Select customer');checkPartyActive(custById(f.customerId),old?.customerId);if(!validDate(f.plannedFrom))throw Error('Valid execution start required');const c=calcLines(cleanLines(lines,'revenue',true)),no=old?.no||nextNo('SO',f.date||today());const next={id:no,no,date:f.date,plannedFrom:f.plannedFrom,customerId:f.customerId,kind:f.kind,projectId:f.projectId,site:f.site,payTerms:f.payTerms,note:f.note,conditions:String(f.conditions||'').trim(),status:'draft',lines:c.rows.map((l,i)=>({...l,id:no+'-L'+(i+1),invoicedQty:0})),net:c.net,vat:c.vat,total:c.total};if(!old||(old.kind||'materials')!==next.kind)wfCheckOrderType(next);if(old)wfReplaceOrder('so',next,{...f,lineIds});else{g1SalesGate({customerId:f.customerId,total:c.total,stage:'sales order',ref:no,checkPrice:false});if(f.existingPurchase){
 const po=puAvailable().find(p=>p.id===f.existingPurchase);
 if(!po||!puSalesMatch(po,next))throw Error(puT('Select a purchase order matching these products and supplier.','اختر أمر شراء مطابقًا للبنود والمورد.'));
 next.pendingPurchaseIds=[po.id];
 }S.salesOrders.push(next);}}const clash=k==='so'&&ERPEquipment.added(machinesBefore,S)[0];if(clash)throw Error(clash.detail);});wfClose();toast('Document saved');}catch(err){toast(err.message,true);}return false;}
function wfCPO(){
 const open=showing('cpo'),ed=S.customerPos.find(x=>x.id===draft.wfEdit),rows=S.customerPos.slice().reverse().map(p=>{const linked=S.salesOrders.filter(s=>s.cpoId===p.id&&wfNotCancelled(s));return '<tr><td><b>'+esc(p.no)+'</b></td><td>'+esc(p.custPoNo)+'</td><td>'+esc(custName(p.customerId))+'</td><td>'+esc(p.validFrom)+' → '+esc(p.validTo||'open')+'</td><td class="n">'+fmt(p.total)+'</td><td>'+statusPill(wfStatus(p))+'</td><td>'+linked.map(s=>esc(s.no)).join(', ')+'</td><td class="inline">'+wfActions('cpo',p)+erpPreviewButton("printAny('cpo',this.dataset.id,true)",p.id)+(p.sourceAttachment?'<button class="ghost" onclick="wfOpenAttachment(\''+wfId(p.id)+'\')">'+esc(ERPText.text('Preview original PO'))+'</button>':'')+(erpModuleWrite('sales')&&cpoHasOpen(p)?'<button onclick="wfOpenSO(\''+wfId(p.id)+'\')">Create sales order</button>':'')+' <button class="ghost" onclick="printAny(\'cpo\',\''+wfId(p.id)+'\')">Print</button> <button class="ghost" onclick="openEmailDoc(\'cpo\',\''+wfId(p.id)+'\')">Email</button></td></tr>';}).join('');
 return pageHead('Customer POs','cpo')+wfRelatedCard()+(ed||open?wfOrderForm('cpo',ed):'')+'<div class="card"><p class="muted">Register the customer purchase order. Confirm it before creating sales orders. Existing documents and accepted terms remain unchanged.</p>'+searchBox()+("<table class=\"data\"><tr><th>"+ERPText.markupLabel("No.")+"</th><th>"+ERPText.markupLabel("Customer PO no.")+"</th><th>"+ERPText.markupLabel("Customer")+"</th><th>Validity</th><th>"+ERPText.markupLabel("Total")+"</th><th>"+ERPText.markupLabel("Status")+"</th><th>"+ERPText.markupLabel("Sales orders")+"</th><th>"+ERPText.markupLabel("Actions")+"</th></tr>")+(rows||'<tr><td colspan="8">No customer POs</td></tr>')+'</table></div>';
}
function wfDirectSO(){ui.wfDirect=true;draft.wfEdit='';ui.newOpen.so=false;render();}
function wfOpenRegister(route,reference){
 if(!canView(route))return;
 go(route);
 const rows=[...document.querySelectorAll('#app table tr')];
 const row=rows.find(r=>[...r.cells].some(c=>c.textContent.trim()===reference));
 if(row){
  row.classList.add('wf-record-focus');row.tabIndex=-1;
  row.focus({preventScroll:true});row.scrollIntoView({block:'center'});
  return;
 }
 const search=document.querySelector('#app input.search');
 if(search){search.value=reference;search.dispatchEvent(new Event('input',{bubbles:true}));}
}
function wfRegisterButton(route,reference,label='Open order'){
 if(!canView(route))return '';
 return '<button type="button" class="ghost" data-route="'+esc(route)+'" data-ref="'+esc(reference)+'" onclick="wfOpenRegister(this.dataset.route,this.dataset.ref)">'+esc(label)+'</button>';
}
function wfDocumentButton(fn,id,label){
 return '<button type="button" class="ghost" data-id="'+esc(id)+'" onclick="'+fn+'(this.dataset.id)">'+esc(label)+'</button>';
}
function wfSalesQueueActions(order,open,ready){
 const actions=[wfRegisterButton('so',order.no)];
 if(!wfConfirmed(order)||open<=0||!erpModuleWrite('sales'))return actions.join(' ');
 if(ready>0)actions.unshift(wfDocumentButton('invoiceFrom',order.id,'Create invoice'));
 const pending=order.lines.filter(l=>l.qty-wfNum(l.invoicedQty)-wfReadySales(order,l)>1e-9&&!wfAux(l));
 if(pending.some(l=>!wfService(order,l))){
  const planned=(S.deliveryNotes||[]).find(d=>d.soId===order.id&&!['delivered','pod','cancelled'].includes(g1DnSt(d)));
  if(planned)actions.push(wfRegisterButton('dnote',planned.no,'Review delivery'));
  else if(dnAvailableLines(order).length)actions.push(wfDocumentButton('soNewDelivery',order.id,'Record delivery'));
 }
 if(pending.some(l=>wfService(order,l))){
  const acceptance=(S.customerTimesheets||[]).find(t=>t.soId===order.id&&['draft','review'].includes(t.status));
  actions.push(acceptance?wfRegisterButton('cts',acceptance.no,'Review customer timesheet'):wfDocumentButton('wfTimesheetOpen',order.id,'Record customer timesheet'));
 }
 return actions.join(' ');
}
function wfClosedToggle(){return '<label><input type="checkbox" '+(ui.includeClosedOrders?'checked':'')+' onchange="ui.includeClosedOrders=this.checked;render()"> '+ERPText.markupLabel('Include fully billed orders')+'</label>'}
function wfToInvoice(){
 const rows=S.salesOrders.filter(wfNotCancelled).slice().reverse().map(order=>{
  let readyValue=0,openValue=0,readyQty=0,openQty=0;
  for(const l of order.lines){
   const r=wfReadySales(order,l),o=Math.max(0,l.qty-wfNum(l.invoicedQty));
   readyQty+=r;openQty+=o;readyValue+=r*l.price;openValue+=o*l.price;
  }
  if(openQty<=1e-9&&!ui.includeClosedOrders)return '';
  const pending=order.lines.filter(l=>l.qty>wfNum(l.invoicedQty)&&!wfAux(l));
  const mixed=pending.some(l=>wfService(order,l))&&pending.some(l=>!wfService(order,l));
  let state=!wfConfirmed(order)?'Order needs confirmation':openQty<=1e-9?'Fully invoiced':readyQty>0?'Ready to invoice':mixed?'Delivery and service evidence needed':pending.some(l=>wfService(order,l))?'Customer timesheet needed':'Confirmed delivery needed';
  return '<tr><td>'+esc(order.no)+'</td><td>'+esc(custName(order.customerId))+'</td><td>'+esc(order.cpoNo||'-')+'</td><td class="n">'+fmt(openValue)+'</td><td class="n">'+fmt(readyValue)+'</td><td><span class="pill '+(readyQty>0?'paid':'open')+'">'+esc(state)+'</span></td><td class="inline">'+wfSalesQueueActions(order,openQty,readyQty)+'</td></tr>';
 }).join('');
 return pageHead('To Invoice','')+wfClosedToggle()+'<div class="card"><p class="muted">Net values exclude VAT. Follow the next action on each order to record evidence or raise its invoice.</p>'+searchBox()+("<table class=\"data\"><tr><th>"+ERPText.markupLabel("Sales order")+"</th><th>"+ERPText.markupLabel("Customer")+"</th><th>"+ERPText.markupLabel("Customer PO")+"</th><th>"+ERPText.markupLabel("Remaining value")+"</th><th>"+ERPText.markupLabel("Ready value")+"</th><th>"+ERPText.markupLabel("Status")+"</th><th>"+ERPText.markupLabel("Next actions")+"</th></tr>")+(rows||'<tr><td colspan="7">Nothing to invoice</td></tr>')+'</table></div>';
}
function wfTimesheetOpen(id){if(!erpModuleWrite('sales'))return;go('cts','sales');draft.ctsSO=id;ui.newOpen.cts=true;render();}
function wfTimesheetForm(){
 // A customer timesheet is received, not made here (owner, 24 Dec 2026): attach the copy the customer signed, enter
 // the total for the period on each order line, and it is billed at the line's rate (for a machine, its rental rate per hour).
 const t=(en,ar)=>ERPText.language==='ar'?ar:en;
 const ed=(S.customerTimesheets||[]).find(x=>x.id===draft.ctsEdit);const so=S.salesOrders.find(s=>s.id===draft.ctsSO&&wfConfirmed(s)),sos=S.salesOrders.filter(s=>wfConfirmed(s)&&s.lines.some(l=>wfService(s,l)));
 // Default period: this month, but not before the order starts.
 const first=[today().slice(0,8)+'01',(so?.plannedFrom||so?.date||'')].sort().at(-1);
 const head="<div class=\"card\"><h3>"+esc(t('Customer timesheet received','تايم شيت العميل المستلم'))+"</h3><label>"+ERPText.markupLabel("Sales order")+"<select onchange=\"draft.ctsSO=this.value;render()\"><option value=\"\">"+ERPText.markupLabel("Select...")+"</option>"+wfOptions(sos,draft.ctsSO,s=>s.no+' — '+custName(s.customerId))+'</select></label>';
 if(!so)return head+'</div>';
 const sum=id=>ed?(ed.rows||[]).filter(r=>r.soLineId===id).reduce((n,r)=>n+(Number(r.qty)||0),0):0;
 const rem=id=>ed?((ed.rows||[]).find(r=>r.soLineId===id)?.remark||''):'';
 const rows=so.lines.filter(l=>wfService(so,l)).map(l=>{const mc=l.unitId&&(S.fleet||[]).find(u=>u.id===l.unitId),q=sum(l.id);
  return '<tr data-line="'+wfId(l.id)+'" data-price="'+wfId(l.price)+'"><td>'+esc(l.desc)+(mc?'<small style="display:block" class="muted">'+esc([mc.code,mc.plate].filter(Boolean).join(' · '))+'</small>':'')+'</td><td>'+esc(l.unit||'')+'</td><td class="n">'+fmt(l.price)+(rentalRateOf(l)?'<small style="display:block" class="muted">'+esc(rentalRateText(l))+'</small>':'')+'</td><td><input type="number" name="qty" min="0" step="any" value="'+(q||'')+'" oninput="wfCTSTotal(this.form)" style="width:110px"></td><td class="n" data-amount>'+(q?fmt(r2(q*l.price)):'—')+'</td><td><input name="remark" value="'+wfId(rem(l.id))+'" placeholder="'+esc(t('e.g. 8 days standby','مثال: 8 أيام استعداد'))+'"></td></tr>';}).join('');
 const file=ed?.attachment;
 return head+'<form onsubmit="return wfSaveCTS(event)"><input type="hidden" name="soId" value="'+wfId(so.id)+'"><div class="grid">'+
  '<label>'+esc(t('From','من'))+'<input name="startDate" type="date" value="'+wfId(ed?.startDate||first)+'" required></label>'+
  '<label>'+esc(t('To','إلى'))+'<input name="endDate" type="date" value="'+wfId(ed?.endDate||today())+'" required></label>'+
  '<label>'+esc(t("Reference on the customer's timesheet",'مرجع تايم شيت العميل'))+'<input name="ref" value="'+wfId(ed?.ref)+'" placeholder="'+esc(t('Number or reference on the signed copy','الرقم أو المرجع على النسخة الموقعة'))+'"></label>'+
  '<label>'+esc(t('Signed timesheet (PDF or picture)','التايم شيت الموقّع (PDF أو صورة)'))+'<input name="sourceFile" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg">'+(file?'<small class="muted" data-attached>'+esc(t('Attached','مرفق')+': '+file.name)+'</small>':'')+'</label>'+
  '<label>'+esc(t('Note','ملاحظة'))+'<input name="note" value="'+wfId(ed?.note)+'"></label></div>'+
  '<p class="muted">'+esc(t("Enter the total for the period from the customer's signed timesheet. Each line is billed at its rate; a machine's hourly rate comes from its rental rate.",'أدخل الإجمالي للفترة من تايم شيت العميل الموقّع. يُفوتر كل بند بسعره؛ وسعر ساعة المعدة محسوب من سعر تأجيرها.'))+'</p>'+
  '<div style="overflow:auto"><table class="data"><tr><th>'+esc(t('Order line','بند الأمر'))+'</th><th>'+esc(t('Unit','الوحدة'))+'</th><th class="n">'+esc(t('Rate','السعر'))+'</th><th>'+esc(t('Total for the period','الإجمالي للفترة'))+'</th><th class="n">'+esc(t('Amount','المبلغ'))+'</th><th>'+esc(t('Remarks','ملاحظات'))+'</th></tr><tbody id="wfCTSRows">'+rows+'</tbody><tr><td colspan="4"><b>'+esc(t('Total excl. VAT','الإجمالي قبل الضريبة'))+'</b></td><td class="n"><b data-cts-total>'+fmt(r2(so.lines.reduce((n,l)=>n+sum(l.id)*l.price,0)))+'</b></td><td></td></tr></table></div>'+
  '<div class="actions"><button>'+ERPText.markupLabel("Save draft")+'</button><button type="button" class="ghost" onclick="wfClose()">'+ERPText.markupLabel("Discard")+'</button></div></form></div>';
}
function wfCTSTotal(form){let total=0;for(const tr of form.querySelectorAll('#wfCTSRows tr')){const q=Number(tr.querySelector('[name=qty]').value)||0,amt=r2(q*(Number(tr.dataset.price)||0));total=r2(total+amt);tr.querySelector('[data-amount]').textContent=q?fmt(amt):'—';}const el=form.querySelector('[data-cts-total]');if(el)el.textContent=fmt(total);}
function wfCTSRow(so,r={}){return '<tr><td><input type="date" name="day" value="'+wfId(r.day||today())+'" required></td><td><select name="line" required>'+wfOptions(so.lines.filter(l=>wfService(so,l)),r.soLineId,l=>l.desc+' ('+l.unit+' @ '+fmt(l.price)+')')+'</select></td><td><input type="number" name="qty" min=".0001" step="any" value="'+wfId(r.qty)+'" required></td><td><input name="remark" value="'+wfId(r.remark)+'" placeholder="e.g. normal / overtime / release"></td><td><button type="button" class="ghost" onclick="this.closest(\'tr\').remove()">Remove</button></td></tr>';}
function wfCTSAdd(){const so=S.salesOrders.find(x=>x.id===draft.ctsSO);if(so)document.querySelector('#wfCTSRows').insertAdjacentHTML('beforeend',wfCTSRow(so));}
function wfValidateCTS(t){
 const so=S.salesOrders.find(s=>s.id===t.soId);if(!so||!wfConfirmed(so)||so.customerId!==t.customerId)throw Error('Select a confirmed service sales order');
 if(!validDate(t.startDate)||!validDate(t.endDate)||t.endDate<t.startDate)throw Error('Invalid service period');wfExecutionDate(so,t.startDate);wfExecutionDate(so,t.endDate);
 if(!t.rows.length)throw Error('Enter service quantities');
 const seen=new Set(),sum={};for(const row of t.rows){const l=so.lines.find(x=>x.id===row.soLineId);if(!l||!wfService(so,l)||!validDate(row.day)||row.day<t.startDate||row.day>t.endDate||!(row.qty>0)||!Number.isFinite(row.qty))throw Error('Invalid service line / date / quantity');const key=row.soLineId+'|'+row.day;if(seen.has(key)||(S.customerTimesheets||[]).some(s=>s.id!==t.id&&s.soId===t.soId&&wfNotCancelled(s)&&(s.rows||[]).some(r=>r.soLineId===row.soLineId&&r.day===row.day)))throw Error('Service date already recorded for that order line');seen.add(key);sum[l.id]=(sum[l.id]||0)+row.qty;}
 // Approved customer hours are added to the order quantity (update file, 24 Dec 2026), so a timesheet may go beyond it;
 // a line that comes from a customer PO keeps that PO's quantity as its limit.
 for(const [lid,qty] of Object.entries(sum)){const l=so.lines.find(x=>x.id===lid);if(!l?.cpoLineId)continue;const other=(S.customerTimesheets||[]).filter(x=>x.id!==t.id&&x.soId===so.id&&wfNotCancelled(x)).flatMap(x=>x.rows||[]).filter(r=>r.soLineId===lid).reduce((a,r)=>a+r.qty,0);if(qty+other>l.qty+1e-9)throw Error(l.desc+': service exceeds ordered quantity');}
}
async function wfSaveCTS(e){e.preventDefault();try{if(!erpModuleWrite('sales'))throw Error('Edit permission required');const f=Object.fromEntries(new FormData(e.target)),so=S.salesOrders.find(s=>s.id===f.soId);
 // One row per order line: the period total, dated on the last day of the period.
 const rows=[...e.target.querySelectorAll('#wfCTSRows tr')].map(tr=>({day:f.endDate,soLineId:tr.dataset.line,qty:Number(tr.querySelector('[name=qty]').value)||0,remark:tr.querySelector('[name=remark]').value.trim()})).filter(r=>r.qty>0);
 const upload=e.target.elements.sourceFile?.files?.[0],file=upload?await ERPPoAttachment.fromFile(upload):null;
 atomicRun(()=>{const old=(S.customerTimesheets||[]).find(x=>x.id===draft.ctsEdit);if(old&&old.status!=='draft')throw Error('Only draft timesheets can be edited');const no=old?.no||nextNo('CTS'),t={id:old?.id||no,no,soId:f.soId,customerId:so?.customerId,startDate:f.startDate,endDate:f.endDate,ref:f.ref,note:f.note,rows,status:'draft',...(file||old?.attachment?{attachment:file||old.attachment}:{})};wfValidateCTS(t);if(old)S.customerTimesheets[S.customerTimesheets.indexOf(old)]=t;else (S.customerTimesheets||(S.customerTimesheets=[])).push(t);draft.ctsEdit='';auditLog('customer timesheet',no,old?'Edited':'Created');});
 wfClose();toast('Timesheet saved');}catch(e){toast(e.message,true);}return false;}
function wfCTSStatus(id,to){try{if(!erpModuleWrite('sales'))throw Error('Edit permission required');atomicRun(()=>{const t=(S.customerTimesheets||[]).find(x=>x.id===id);if(!t)throw Error('Timesheet not found');if(wfEvidenceUsed('cts',id))throw Error('Timesheet is already invoiced');if(t.status==='draft'&&to==='review'){}else if(t.status==='review'&&to==='approved'&&erpModuleAction('sales','approve')){if(!String(t.ref||'').trim())throw Error('Enter a customer approval reference before approval');if(!t.attachment)throw Error("Attach the customer's signed timesheet before approval");wfValidateCTS(t);}else if((to==='cancelled'||t.status==='review'&&to==='draft')&&erpModuleAction('sales','cancel')){}else throw Error('Invalid transition or permission');t.status=to;auditLog('customer timesheet',t.no,to);});render();}catch(e){toast(e.message,true);}}
function wfEditCTS(id){const t=(S.customerTimesheets||[]).find(x=>x.id===id);if(!t||t.status!=='draft'||!erpModuleWrite('sales'))return;draft.ctsEdit=id;draft.ctsSO=t.soId;ui.newOpen.cts=true;render();}
function wfCTSPrint(id,preview=false){const t=(S.customerTimesheets||[]).find(x=>x.id===id);if(!t)return;const so=S.salesOrders.find(s=>s.id===t.soId);dxOpen(t.no,'<h1>CUSTOMER TIMESHEET / SERVICE ACCEPTANCE</h1><p><b>'+esc(t.no)+'</b> — '+esc(custName(t.customerId))+' | '+esc(so?.no||'')+' | '+esc(t.startDate)+' to '+esc(t.endDate)+'</p><table class="grid"><tr><th>Date</th><th>Service</th><th>Unit</th><th>Quantity</th><th>Remarks</th></tr>'+t.rows.map(r=>{const l=so?.lines.find(x=>x.id===r.soLineId);return '<tr><td>'+esc(r.day)+'</td><td>'+esc(l?.desc||'')+'</td><td>'+esc(l?.unit||'')+'</td><td>'+r.qty+'</td><td>'+esc(r.remark||'')+'</td></tr>';}).join('')+'</table><p>Approval reference: '+esc(t.ref||'')+'</p>'+dxSig(['Prepared by','Customer acceptance']),preview);}
function wfCTSView(){const rows=(S.customerTimesheets||[]).slice().reverse().map(t=>{const so=S.salesOrders.find(s=>s.id===t.soId);return '<tr><td>'+esc(t.no)+'</td><td>'+esc(custName(t.customerId))+'</td><td>'+esc(so?.no||'')+'</td><td>'+esc(t.startDate)+' → '+esc(t.endDate)+'</td><td>'+statusPill(t.status)+'</td><td class="inline">'+(erpModuleWrite('sales')?(t.status==='draft'?'<button class="ghost" onclick="wfEditCTS(\''+wfId(t.id)+'\')">Edit</button> <button class="ghost" onclick="wfCTSStatus(\''+wfId(t.id)+'\',\'review\')">Submit for review</button>':t.status==='review'&&erpModuleAction('sales','approve')?'<button onclick="wfCTSStatus(\''+wfId(t.id)+'\',\'approved\')">Approve</button>':'')+(!wfEvidenceUsed('cts',t.id)&&t.status!=='cancelled'&&erpModuleAction('sales','cancel')?(t.status==='review'?'<button type="button" class="ghost" data-cts="'+esc(t.id)+'" onclick="wfCTSStatus(this.dataset.cts,\'draft\')">Return to draft</button> ':'')+'<button class="ghost" onclick="wfCTSStatus(\''+wfId(t.id)+'\',\'cancelled\')">Cancel</button>':''):'')+erpPreviewButton('wfCTSPrint(this.dataset.id,true)',t.id)+' <button class="ghost" onclick="wfCTSPrint(\''+wfId(t.id)+'\')">Print / PDF</button></td></tr>';}).join('');return pageHead('Customer Timesheets',erpModuleWrite('sales')?'cts':'')+(erpModuleWrite('sales')&&showing('cts')?wfTimesheetForm():'')+'<div class="card">'+searchBox()+("<table class=\"data\"><tr><th>"+ERPText.markupLabel("No.")+"</th><th>"+ERPText.markupLabel("Customer")+"</th><th>"+ERPText.markupLabel("Sales order")+"</th><th>"+ERPText.markupLabel("Period")+"</th><th>"+ERPText.markupLabel("Status")+"</th><th>"+ERPText.markupLabel("Actions")+"</th></tr>")+(rows||'<tr><td colspan="6">No customer timesheets</td></tr>')+'</table></div>';}
function wfLinkSTS(id){if(!erpModuleWrite('purchase'))return;draft.wfSTS=id;draft.wfSTSPo='';render();}
function wfStsCard(){const t=(S.supplierTimesheets||[]).find(x=>x.id===draft.wfSTS);if(!t||t.billId||!erpModuleWrite('purchase'))return '';const pos=S.purchaseOrders.filter(p=>p.supplierId===t.supplierId&&wfConfirmed(p));const p=pos.find(p=>p.id===draft.wfSTSPo);const sums=t.rows.reduce((a,r)=>{const z=tsxRowData(t,r),s=tsxTotals(z.regular,z.overtime);a.reg+=s.regular;a.ot+=s.ot;return a;},{reg:0,ot:0});/* an order with one hourly line takes all the hours */const only=p&&!(t.poAllocations||[]).length?p.lines.filter(l=>wfHourly(l)):[],first=(l,v)=>only.length===1&&only[0].id===l.id?stsR(v):0;return ("<div class=\"card\"><h3>"+ERPText.markupLabel("Allocate")+" ")+esc(t.no)+' to purchase order</h3><p>Regular hours: '+fmt(sums.reg)+' · Overtime hours: '+fmt(sums.ot)+'</p><label>Purchase order<select onchange="draft.wfSTSPo=this.value;render()"><option value="">Select...</option>'+wfOptions(pos,draft.wfSTSPo,x=>x.no)+'</select></label>'+(p?'<form onsubmit="return wfSaveSTSPo(event)"><input type="hidden" name="id" value="'+wfId(t.id)+'"><input type="hidden" name="poId" value="'+wfId(p.id)+'"><p class="muted">Allocate the exact approved hours to the agreed order lines. Separate regular and overtime by contractual rate.</p><table class="data"><tr><th>Line</th><th>Ordered</th><th>Rate</th><th>Regular hours</th><th>Overtime hours</th><th>Bill qty (day/month only)</th></tr>'+p.lines.map(l=>'<tr><td>'+esc(l.desc)+'</td><td>'+l.qty+'</td><td>'+fmt(l.price)+'</td><td><input type="number" min="0" step=".01" name="r_'+wfId(l.id)+'" value="'+((t.poAllocations||[]).find(a=>a.poLineId===l.id)?.regular||first(l,sums.reg))+'"></td><td><input type="number" min="0" step=".01" name="o_'+wfId(l.id)+'" value="'+((t.poAllocations||[]).find(a=>a.poLineId===l.id)?.overtime||first(l,sums.ot))+'"></td><td>'+(wfHourly(l)?'Auto (hours)':'<input type="number" min="0" step="any" name="b_'+wfId(l.id)+'" value="'+((t.poAllocations||[]).find(a=>a.poLineId===l.id)?.qty||0)+'">')+'</td></tr>').join('')+'</table><button>Save allocation</button></form>':'')+("<button class=\"ghost\" onclick=\"draft.wfSTS='';render()\">"+ERPText.markupLabel("Close")+"</button></div>");}
function wfSaveSTSPo(e){e.preventDefault();try{if(!erpModuleWrite('purchase'))throw Error('Purchase edit access required');const f=Object.fromEntries(new FormData(e.target));atomicRun(()=>{const t=(S.supplierTimesheets||[]).find(x=>x.id===f.id),p=S.purchaseOrders.find(x=>x.id===f.poId);if(!t||t.billId||!p||!wfConfirmed(p)||t.supplierId!==p.supplierId)throw Error('Invalid timesheet or purchase order');if(docStatus(t)==='approved'&&!erpModuleAction('purchase','approve'))throw Error('Approval required to allocate an approved timesheet');const totals=t.rows.reduce((a,r)=>{const h=tsxRowData(t,r),s=tsxTotals(h.regular,h.overtime);a.reg+=s.regular;a.ot+=s.ot;return a;},{reg:0,ot:0});const allocations=[];let reg=0,ot=0;for(const l of p.lines){const r=Number(f['r_'+l.id]||0),o=Number(f['o_'+l.id]||0),q=wfHourly(l)?q4(r+o):Number(f['b_'+l.id]||0);if(!Number.isFinite(r)||!Number.isFinite(o)||!Number.isFinite(q)||r<0||o<0||q<0)throw Error('Enter valid hours');/* overtime is paid at the same hourly rate (owner, 24 Dec 2026), so both go on one line */if(!q){if(r||o)throw Error('Enter accepted service quantity');continue;}if(!(r+o>0))throw Error('Allocate actual working hours for the accepted quantity');const other=(S.supplierTimesheets||[]).filter(x=>x.id!==t.id&&x.poId===p.id&&wfNotCancelled(x)).flatMap(x=>x.poAllocations||[]).filter(a=>a.poLineId===l.id).reduce((n,a)=>n+a.qty,0);if(q+other+g1PoLineReceived(l.id)>l.qty+1e-9)throw Error(l.desc+': allocation exceeds remaining order quantity');allocations.push({poLineId:l.id,qty:q,regular:r,overtime:o,price:l.price,basis:wfHourly(l)?'hours':'accepted-unit'});reg+=r;ot+=o;}if(!allocations.length||Math.abs(reg-totals.reg)>.001||Math.abs(ot-totals.ot)>.001)throw Error('Allocate all regular and overtime hours exactly');t.poId=p.id;t.poNo=p.no;t.poAllocations=allocations;auditLog('supplier timesheet allocation',t.no,p.no);});draft.wfSTS='';render();toast('Timesheet linked');}catch(err){toast(err.message,true);}return false;}
function wfVendorMatch(d){if(!d.stsId){if(!d.direct){const po=S.purchaseOrders.find(p=>p.id===d.poId);if(po&&g1Cfg().receivedOnly)for(const l of po.lines){const billedTS=(S.supplierTimesheets||[]).filter(t=>t.poId===po.id&&t.billId).flatMap(t=>t.poAllocations||[]).filter(a=>a.poLineId===l.id).reduce((n,a)=>n+a.qty,0);if((d.qtys?Number(d.qtys[l.id]||0):Math.max(0,l.qty-wfNum(l.billedQty)))>Math.max(0,g1PoLineReceived(l.id)-Math.max(0,wfNum(l.billedQty)-billedTS))+1e-9)throw Error('Select the approved supplier timesheet to bill service hours');}}return;}const t=(S.supplierTimesheets||[]).find(x=>x.id===d.stsId);if(!t?.poId)return;if(d.direct||t.poId!==d.poId)throw Error('Use the purchase order linked to this timesheet');if(t.endDate&&d.date<t.endDate)throw Error('Bill cannot precede the completed timesheet period');for(const a of t.poAllocations||[]){if(Math.abs((d.qtys?Number(d.qtys[a.poLineId]||0):Math.max(0,(S.purchaseOrders.find(p=>p.id===t.poId)?.lines.find(l=>l.id===a.poLineId)?.qty||0)-(S.purchaseOrders.find(p=>p.id===t.poId)?.lines.find(l=>l.id===a.poLineId)?.billedQty||0)))-a.qty)>1e-8)throw Error('Bill must match all allocated timesheet hours exactly');}}
function wfOpenReceipt(id){
 if(!erpModuleWrite('purchase'))return;
 if(!S.purchaseOrders.some(p=>p.id===id&&wfConfirmed(p)))return;
 go('grn','purchase');
 ui.grn={poId:id};render();
}
function wfPurchaseQueueActions(order,open,ready,detail=false){
 const actions=detail?[]:[wfRegisterButton('po',order.no)];
 if(!erpModuleWrite('purchase')||!wfConfirmed(order)||open<=1e-9)return actions.join(' ');
 if(ready>0)actions.unshift(wfDocumentButton('billFrom',order.id,'Create bill'));
 const pending=order.lines.filter(l=>l.qty-wfNum(l.billedQty)-wfReadyPurchase(order,l)>1e-9&&!wfAux(l));
 if(pending.some(l=>!wfService(order,l)&&wfReceiptRemaining(order,l)>0))actions.push(wfDocumentButton('wfOpenReceipt',order.id,'Record receipt'));
 if(pending.some(l=>wfService(order,l))&&canView('sts')){
  const t=(S.supplierTimesheets||[]).find(x=>x.poId===order.id&&!x.billId&&wfNotCancelled(x));
  actions.push(t?wfRegisterButton('sts',t.no,'Review supplier timesheet'):'<button class="ghost" type="button" onclick="go(\'sts\',\'timesheet\')">Open supplier timesheets</button>');
 }
 return actions.join(' ');
}
function wfBillQueue(){
 const rows=S.purchaseOrders.filter(wfNotCancelled).slice().reverse().map(order=>{
  let readyValue=0,openValue=0,readyQty=0,openQty=0;
  for(const l of order.lines){
   const r=wfReadyPurchase(order,l),o=Math.max(0,l.qty-wfNum(l.billedQty));
   readyQty+=r;openQty+=o;readyValue+=r*l.price;openValue+=o*l.price;
  }
  if(openQty<=1e-9&&!ui.includeClosedOrders)return '';
  const pending=order.lines.filter(l=>l.qty>wfNum(l.billedQty)&&!wfAux(l));
  const service=pending.some(l=>wfService(order,l)),stock=pending.some(l=>!wfService(order,l));
  const state=!wfConfirmed(order)?'Approval needed':openQty<=1e-9?'Fully billed':readyQty>0?'Ready to bill':service&&stock?'Receipt and supplier timesheet needed':service?'Approved supplier timesheet needed':'Goods receipt needed';
  return '<tr><td>'+esc(order.no)+'</td><td>'+esc(supName(order.supplierId))+'</td><td><span class="pill '+(readyQty>0?'paid':'open')+'">'+esc(state)+'</span></td><td class="n">'+fmt(openValue)+'</td><td class="n">'+fmt(readyValue)+'</td><td class="inline">'+wfPurchaseQueueActions(order,openQty,readyQty)+'</td></tr>';
 }).join('');
 return pageHead('To Bill','')+wfClosedToggle()+'<div class="card"><p class="muted">Net values exclude VAT. Follow the next action on each order to register its receipt or supplier timesheet and prepare the bill.</p>'+searchBox()+("<table class=\"data\"><tr><th>"+ERPText.markupLabel("Purchase order")+"</th><th>"+ERPText.markupLabel("Supplier")+"</th><th>"+ERPText.markupLabel("Status")+"</th><th>"+ERPText.markupLabel("Remaining value")+"</th><th>"+ERPText.markupLabel("Ready value")+"</th><th>"+ERPText.markupLabel("Next actions")+"</th></tr>")+(rows||'<tr><td colspan="6">No orders</td></tr>')+'</table></div>';
}
function wfTermsCard(){return erpModuleWrite('settings')?("<div class=\"card\"><h3>"+ERPText.markupLabel("Customer PO terms template")+"</h3><p class=\"muted\">Changes only affect newly created customer purchase orders.</p><form onsubmit=\"return saveTerms(event)\"><label>Default company terms<textarea name=\"terms\" rows=\"5\">")+esc(termsText())+'</textarea></label><button>Save terms</button></form></div>':'';}
VIEWS.cpo=wfCPO;VIEWS.toinv=wfToInvoice;VIEWS.cts=wfCTSView;VIEWS.tobill=wfBillQueue;
const wfOldSet=VIEWS.set;VIEWS.set=()=>wfOldSet()+wfTermsCard();
const wfOldSts=VIEWS.sts;VIEWS.sts=()=>wfOldSts()+wfStsCard();
function wfPRFRemaining(r,i){return Math.max(0,q4(Number(r.lines[i]?.qty||0)-(S.purchaseOrders||[]).filter(p=>p.prfId===r.id&&wfNotCancelled(p)).flatMap(p=>p.lines||[]).filter(l=>l.prfLineIndex===i).reduce((n,l)=>n+wfNum(l.qty),0)));}
function wfFromQuote(id,k){
 if(!erpModuleWrite('sales'))return;
 const quote=(S.quotations||[]).find(record=>record.id===id);
 if(k==='cpo'&&!quote)return toast('Document not found',true);
 if(k==='cpo'&&!partyChoices(partyList('cust')).some(p=>p.id===quote.customerId))
   return toast('This quotation does not have an active customer in the directory.',true);
 go(k,'sales');
 draft.wfQuote=id;
 ui.newOpen[k]=true;
 render();
 if(k!=='cpo')return;
 const form=document.getElementById('wfOrderForm');
 if(!form||!wfSetOrderCustomer(form,quote.customerId))return;
 form.elements.quotationId.value=id;
 wfQuoteFill(form.elements.quotationId);
}
function wfRelated(k,id){draft.wfRelated={k,id};render();}
function wfRelatedCard(){
 const x=draft.wfRelated;if(!x)return '';const d=wfList(x.k).find(r=>r.id===x.id);if(!d)return '';
 const so=x.k==='so'?[d]:x.k==='cpo'?S.salesOrders.filter(s=>s.cpoId===d.id):S.salesOrders.filter(s=>s.id===d.soId);
 const ids=new Set(so.map(s=>s.id));const pos=x.k==='po'?[d]:(S.purchaseOrders||[]).filter(p=>ids.has(p.soId));const pids=new Set(pos.map(p=>p.id));
 const rows=[];const add=(route,type,docs)=>{if(canView(route))for(const a of docs)rows.push('<tr><td>'+esc(type)+'</td><td>'+esc(a.no)+'</td><td>'+esc(a.date||a.endDate||'')+'</td><td>'+esc(a.status||'Recorded')+'</td><td>'+wfRegisterButton(route,a.no,'Open document')+'</td></tr>');};
 add('so','Sales order',so);add('dnote','Delivery note',(S.deliveryNotes||[]).filter(d=>ids.has(d.soId)));add('cts','Customer timesheet',(S.customerTimesheets||[]).filter(d=>ids.has(d.soId)));add('inv','Customer invoice',(S.invoices||[]).filter(i=>ids.has(i.soId)));add('po','Supplier PO',pos);add('grn','Goods receipt',(S.poReceipts||[]).filter(r=>pids.has(r.poId)));add('sts','Supplier timesheet',(S.supplierTimesheets||[]).filter(t=>pids.has(t.poId)));add('bill','Vendor bill',(S.bills||[]).filter(b=>pids.has(b.poId)));
 for(const [kind,route,docs] of [['in','inv',S.invoices.filter(i=>ids.has(i.soId))],['out','bill',S.bills.filter(b=>pids.has(b.poId))]]){
  if(!canView(route))continue;
  const targets=new Set(docs.map(d=>d.id));
  add('vouch',kind==='in'?'Collection':'Supplier payment',(S.payments||[]).filter(p=>p.kind===kind&&p.allocations?.some(a=>targets.has(a.docId))));
 }
 return '<div class="card"><h3>Related documents · '+esc(d.no)+'</h3><table class="data"><tr><th>Type</th><th>Reference</th><th>Date</th><th>Status</th><th></th></tr>'+rows.join('')+'</table><button class="ghost" onclick="draft.wfRelated=null;render()">Close</button></div>';
}
function wfPurchaseDashboard(){const orders=S.purchaseOrders.filter(wfNotCancelled),active=orders.filter(wfConfirmed),ready=active.reduce((n,p)=>n+p.lines.reduce((s,l)=>s+wfReadyPurchase(p,l)*l.price,0),0),pending=orders.filter(p=>!wfConfirmed(p)).length,open=active.reduce((n,p)=>n+p.lines.reduce((s,l)=>s+Math.max(0,l.qty-wfNum(l.billedQty))*l.price,0),0);return pageHead('Purchase dashboard','')+("<div class=\"kpis\"><div class=\"kpi\"><small>"+ERPText.markupLabel("Purchase orders")+"</small><b>")+orders.length+'</b></div><div class="kpi"><small>Pending approval</small><b>'+pending+'</b></div><div class="kpi"><small>Remaining to bill (net)</small><b>'+fmt(open)+'</b></div><div class="kpi"><small>Matched / ready (net)</small><b>'+fmt(ready)+'</b></div></div><div class="card"><h3>Purchase workflow</h3><div class="actions">'+[['prf','Purchase requests'],['rfq','RFQs'],['po','Purchase orders'],['grn','Receipts'],['sts','Supplier timesheets'],['tobill','To Bill'],['bill','Vendor bills']].map(([v,t])=>'<button class="ghost" onclick="go(\''+v+'\')">'+t+'</button>').join('')+'</div></div>';}
VIEWS.pdash=wfPurchaseDashboard;APPS.purchase.items.unshift(['pdash','Purchase dashboard']);
