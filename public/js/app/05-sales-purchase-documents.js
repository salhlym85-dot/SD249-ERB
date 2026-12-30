/* ---------- sales & purchase documents ----------
   Quotation -> customer PO (accepted under company T&C) -> sales order -> sales invoice
   Supplier PO -> vendor bill
   Quotations, customer POs, sales orders and supplier POs do not post to the ledger.
   Quantities are tracked per line so partial invoicing and billing work and cannot exceed the source. */
const q4=x=>Math.round(Number(x)*1e4)/1e4;
const DEFAULT_TERMS="[Company terms and conditions have not been entered yet. Replace this text in Customer purchase orders before issuing orders to customers.]";
const termsText=()=>String(S.settings?.terms||'').trim()||DEFAULT_TERMS;

/* ---------- purchase order wording (editable in Purchase orders; each PO keeps a copy) ---------- */
const DEFAULT_PO_WORDING={
  intro:"We are pleased to place an order with you for goods described below. The order shall be subject to the terms and conditions set out below and attached.\nPlease sign and return the enclosed copy of this order as confirmation of your acceptance of it within 3 days, otherwise this order shall be regarded as being accepted by you.",
  terms:"The purchase order is on monthly basis.\nDuration One Month and Extendable.\nAbove price is excluding VAT. 15% VAT will be added.\nPayment Terms: payment will be made 30 days from date of invoice submission.\nWe are authorized to demobilize the supplier services and cancel the purchase order at any time.\nOther terms and conditions as per Saudi Arabian trade law.\nPO is valid only if there is a signed and approved timesheet from Sumou.\nInvoice only after submission of a signed and approved timesheet by Sumou.\nAny problems in the operator documents or equipment documents: the vendor is directly responsible.\nVendor is responsible for major repairs. Proper maintenance should be carried out on a regular basis; in case of any breakdown lasting 24 hours, the supplier replaces the machine immediately.",
  witness:"In witness whereof, this PO was executed in two original copies, with one original given to each of the parties.\nThe signatories to this PO confirm that they are legally authorised to sign on behalf of their respective party.",
  annexure:`1. Purchase Order Duration:
- The Purchase Order is issued on a monthly basis, with an initial duration of one (1) month, extendable upon mutual agreement.
2. Payment Terms:
- Payment will be made within (30) days from the date of invoice submission, subject to the following:
a) Invoices will only be accepted upon submission of signed and approved timesheets from Sumou.
b) The Purchase Order is valid only with a signed and approved timesheet from Sumou.
- The Vendor shall not request payment prior to the agreed payment terms under any circumstances.
3. Inspection and Equipment Rejection:
- Sumou or its Client reserves the right to inspect and test the equipment upon delivery.
- If the equipment fails to meet required standards during inspection by Sumou or its Client, the equipment may be rejected.
- Sumou shall not be responsible for any delays or financial loss resulting from such rejection, including mobilization or demobilization costs.
- No timesheet or payment will be issued for rejected equipment that does not pass inspection.
4. Overtime Conditions:
- Overtime payments will only be made for hours worked in excess of 10 hours per day, 6 days per week, and 26 days per month.
- Requests for overtime payments must be supported by a signed and approved timesheet from Sumou.
- Requesting or demanding additional overtime payments when no actual overtime has been worked is strictly prohibited and will be treated as a breach of this agreement.
5. Payment Limitations:
- The Vendor shall not demand or request any payments exceeding the total amount specified in the agreed Purchase Order unless explicitly approved in writing by Sumou.
- Any attempt to request or negotiate additional payments beyond what is outlined in the Purchase Order, without prior written consent from Sumou, will be treated as a violation of the agreement.
6. Right to Termination:
- Sumou reserves the right to demobilize Vendor equipment and services and cancel the Purchase Order at any time without prior notice in the following cases:
a) The equipment or services do not meet agreed-upon standards.
b) The Vendor breaches any terms of the agreement.
7. Operational Conditions and Vendor Obligations:
- Equipment stoppage without valid reasons will be considered a breach of the agreement, and the equipment may be released with prior notice.
- The Vendor is responsible for major repairs. Proper maintenance should be carried out on a regular basis to prevent breakdowns.
- In the event of a breakdown lasting more than 24 hours, the Vendor must replace the faulty equipment immediately at their expense.
- Timesheets and billing shall commence only after the equipment passes inspection and has been approved for use.
- The Vendor guarantees that all equipment supplied is in good working condition and meets all safety, technical, and legal requirements.
8. Liability and Indemnification:
- The Vendor shall indemnify and hold Sumou harmless against any claims, damages, or liabilities arising from:
a) Defective or non-compliant equipment.
b) Issues with operator documents or equipment documentation.
c) Injury, damage, or loss caused by the equipment due to the Vendor's negligence.
- Sumou shall not be held responsible for any operational or legal issues arising from non-compliance by the Vendor.
9. Force Majeure:
- Neither party shall be held liable for delays or failure to perform obligations under this Purchase Order due to causes beyond their control, including but not limited to natural disasters, government orders, or labour disputes.
10. Insurance Requirements:
- The Vendor must maintain comprehensive insurance coverage for the supplied equipment, including property damage, liability, and transportation coverage. Evidence of insurance may be requested by Sumou at any time.
11. Governing Law and Dispute Resolution:
- This Purchase Order and its terms shall be governed by the laws of the Kingdom of Saudi Arabia. Any disputes arising under or related to this Purchase Order shall first be resolved amicably. If unresolved, disputes will be subject to arbitration in accordance with Saudi Arabian regulations.
By accepting this Purchase Order, the Vendor acknowledges and agrees to the above Terms and Conditions.`,
  footer:"info@sumoua.com · www.sumoua.com",
  sigName:'', sigTitle:''
};
const poWording=()=>({...DEFAULT_PO_WORDING,...(S.settings?.poWording||{})});
const PO_VAT_TERM='Above price is excluding VAT. 15% VAT will be added.';
const withVatTerm=t=>/excluding VAT/i.test(t||'')?String(t).trim():[String(t||'').trim(),PO_VAT_TERM].filter(Boolean).join('\n');
// Only replace an actual VAT pricing clause, leaving references in other clauses intact.
const vatLine=x=>/^(?:VAT\s*[:：]|(?:All\s+quoted\s+)?Prices?\s|Above\s+price\s|VAT\s+(?:at|will|shall|is)\b|ضريبة القيمة المضافة\s*[:：])/iu.test(x)&&/(?:exclu|not inclusive|will be added|shall be added|applicable rate|15%|غير شامل|تضاف)/iu.test(x);
const VAT_COND='Prices are not inclusive of VAT. VAT at 15% will be added.';
function commercialVatItems(items,vatShow){
  const result=[];
  let found=false;
  for(const text of items){
    if(!vatLine(text)){result.push(text);continue;}
    if(!found&&!vatShow)result.push(VAT_COND);
    found=true;
  }
  if(!found&&!vatShow)result.push(VAT_COND);
  return result;
}
function savePOWording(e){e.preventDefault();if(!erpModuleWrite('settings')||!erpModuleWrite('purchase'))return toast('Purchase and settings edit access required.',true);const f=Object.fromEntries(new FormData(e.target));
  const pw={}; ['intro','terms','witness','annexure','footer','sigName','sigTitle'].forEach(k=>pw[k]=String(f[k]??'').trim());
  if(!pw.intro||!pw.terms){toast('The opening paragraph and the terms cannot be empty',true);return false;}
  S.settings={...S.settings,poWording:pw}; save(); render(); toast('PO wording saved'); return false;}
function poWordingWritable(p){
  return !!p&&erpModuleWrite('purchase')&&wfNotCancelled(p)&&(!ERPAccess.purchaseDocumentApproved('po',p)||erpModuleAction('purchase','approve'));
}
function updatePOConditions(id,text,payTerms,vatShow){
  const p=S.purchaseOrders.find(x=>x.id===id); if(!p) throw new Error('Purchase order not found');
  if(!poWordingWritable(p))throw Error('Editing this purchase order requires purchasing permission. Approved orders require approval permission.');
  p.conditions=String(text||'').trim(); if(payTerms!==undefined) p.payTerms=String(payTerms||'').trim(); if(vatShow!==undefined) p.vatShow=!!vatShow; return p;}
function savePOCond(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{atomicRun(()=>updatePOConditions(f.poId,f.conditions,f.payTerms,!!f.vatShow));draft.poEdit='';render();toast('Conditions saved');}catch(err){toast(err.message,true);}return false;}
const PO_PAY_PHRASE={ADVANCE:'in advance, before commencement of the services or delivery of materials',IMMEDIATE:'immediately upon receipt of the invoice','1W':'within seven (7) calendar days from the date of invoice submission','10D':'within ten (10) calendar days from the date of invoice submission','30D':'within thirty (30) calendar days from the date of invoice submission','45D':'within forty-five (45) calendar days from the date of invoice submission','60D':'within sixty (60) calendar days from the date of invoice submission'};
const commercialLines=text=>String(text||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
const commercialNumber=/^(?:[0-9٠-٩۰-۹]{1,3}[.)：:]\s+|\([0-9٠-٩۰-۹]{1,3}\)\s*|[0-9٠-٩۰-۹]{1,3}\s*[-–−]\s*(?=\p{L}))/u;
function commercialTermText(line){
  let value=line.trim();
  while(commercialNumber.test(value))value=value.replace(commercialNumber,'').trim();
  return value;
}
function commercialTermItems(text){
  const rows=String(text||'').split(/\r?\n/).filter(line=>line.trim());
  const indent=rows.reduce((min,line)=>Math.min(min,line.match(/^\s*/)[0].length),Infinity);
  const items=[];
  for(const raw of rows){
    const line=raw.slice(indent), value=commercialTermText(line);
    if(!value||/^(?:Standard\s+)?Terms\s*(?:&|and)\s*Conditions\s*[:：]?$|^الشروط\s+والأحكام\s*[:：]?$/iu.test(value))continue;
    if(items.length&&!commercialNumber.test(line.trim())&&(/^\s+/.test(line)||/^(?:[-•*]\s|[a-z][.)]\s|\d+\.\d+(?:\.\d+)*[.)]?\s)/i.test(value))){
      items[items.length-1]+='\n'+value;
    }else items.push(value);
  }
  return items;
}
const commercialTermHtml=text=>esc(text).replace(/\n/g,'<br>');
const commercialList=items=>items.map(text=>'<li dir="auto">'+commercialTermHtml(text)+'</li>').join('');
const commercialPaymentPattern=/^(?:(Payment\s+Terms?|Terms\s+of\s+Payment|Payment\s+Conditions?|شروط\s+(?:الدفع|السداد)|(?:طريقة|آلية|مدة|أجل)\s+(?:الدفع|السداد))\s*(?:[:：\-–]\s*|$)|((?:Full\s+)?Payment\s+(?:will|shall|must|is\s+to)\s+be\s+(?:made|paid|due)\b))/iu;
function commercialPaymentMatch(text){
  return commercialTermText(text.replace(/^\s*[-•*]\s+/,'')).match(commercialPaymentPattern);
}
function commercialPaymentKey(value){
  const code=String(value??'').trim().toUpperCase();
  if(Object.hasOwn(QT_PAY_SENTENCE,code))return code;
  const named=QT_PAY_TERMS.find(([key,label])=>key&&label.toUpperCase()===code);
  if(named)return named[0];
  const days=code.match(/^(?:NET\s+)?(\d{1,4})(?:\s*(?:CALENDAR\s+)?D(?:AYS?)?)?$/);
  return days?Number(days[1])+'D':'';
}
function commercialPayment(value,kind='sales',arabic=false){
  const raw=String(value??'').trim(), code=commercialPaymentKey(raw);
  if(!raw)return '';
  if(!code)return raw;
  const days=code==='1W'?7:Number(code.slice(0,-1));
  if(arabic){
    if(code==='ADVANCE')return 'يُسدّد المبلغ كاملًا مقدمًا قبل بدء الخدمات أو تسليم المواد.';
    if(code==='IMMEDIATE')return 'يُسدّد المبلغ فور استلام الفاتورة.';
    return 'يُسدّد المبلغ خلال '+days+' يومًا تقويميًا من تاريخ '+(kind==='purchase'?'تقديم الفاتورة.':'الفاتورة.');
  }
  if(kind==='purchase'&&PO_PAY_PHRASE[code])return 'Payment will be made '+PO_PAY_PHRASE[code]+'.';
  return QT_PAY_SENTENCE[code]||'Payment shall be made within '+days+' calendar days from '+(kind==='purchase'?'the date of invoice submission.':'the invoice date.');
}
function commercialPaymentLabel(value){
  const raw=String(value??'').trim(), key=commercialPaymentKey(raw);
  return QT_PAY_LABEL[key]?ERPText.text(QT_PAY_LABEL[key]):raw;
}
function commercialPaymentClause(text,value,kind){
  const match=commercialPaymentMatch(text), heading=match?.[1];
  const arabic=!!heading&&/[\u0600-\u06ff]/u.test(heading);
  const followup=text.split('\n').slice(1).filter(line=>(/^[-•*]|^[a-z][.)]\s/i.test(line))&&!commercialPaymentMatch(line));
  const body=commercialPayment(value,kind,arabic);
  return (heading||'Payment Terms')+': '+body+(followup.length?'\n'+followup.join('\n'):'');
}
function commercialApplyPayment(items,value,kind='sales',append=true){
  if(!String(value??'').trim())return items;
  let found=false;
  const result=[];
  for(const text of items){
    if(!commercialPaymentMatch(text)){result.push(text);continue;}
    if(!found)result.push(commercialPaymentClause(text,value,kind));
    found=true;
  }
  if(!found&&append)result.push(commercialPaymentClause('',value,kind));
  return result;
}
// The annex keeps its own section numbering and subordinate conditions.
function poAnnexPayment(text,value){
  const rows=commercialLines(text);
  if(!String(value??'').trim())return rows;
  for(let i=0;i<rows.length;i++){
    const row=rows[i], match=commercialPaymentMatch(row);
    if(!match)continue;
    const prefix=row.match(commercialNumber)?.[0]||'';
    const heading=match[1], arabic=!!heading&&/[\u0600-\u06ff]/u.test(heading);
    const body=commercialPayment(value,'purchase',arabic);
    if(heading&&new RegExp('[:：]$').test(row)){
      if(commercialPaymentMatch(rows[i+1]||'')?.[2]){
        const next=rows[i+1];
        rows[i+1]=(next.match(/^[-•*]\s+/)?.[0]||'- ')+body.replace(/\.$/,'')+
          (/subject to the following/i.test(next)?', subject to the following:':'.');
      }else rows.splice(i+1,0,'- '+body);
      i++;
    }else if(match[2]){
      rows[i]=(row.match(/^[-•*]\s+/)?.[0]||'')+body;
    }else rows[i]=prefix+commercialPaymentClause(row,value,'purchase');
  }
  return rows;
}
function commercialSpecialTerms(conditions,vatShow,payment){
  return commercialTermItems(conditions).filter(text=>(!vatShow||!vatLine(text))&&(!String(payment??'').trim()||!commercialPaymentMatch(text)));
}
function purchaseDocumentWording(d){
  const w={...poWording(),...d.wording,...d.print};
  return {...w,
    termItems:commercialApplyPayment(commercialVatItems(commercialTermItems(w.terms),d.vatShow),d.payTerms,'purchase'),
    annexRows:poAnnexPayment(w.annexure,d.payTerms),
    special:commercialSpecialTerms(d.conditions,d.vatShow,d.payTerms)
  };
}
function commercialPaymentOptions(value='',required=false){
  const raw=String(value??'').trim(), key=commercialPaymentKey(raw);
  const selected=Object.hasOwn(QT_PAY_LABEL,key)?key:raw;
  return QT_PAY_TERMS.map(([v,label])=>[v,required&&!v?'Select…':label]).map(([v,label])=>'<option value="'+esc(v)+'"'+(v===selected?' selected':'')+'>'+esc(ERPText.text(label))+'</option>').join('')+
    (selected&&!Object.hasOwn(QT_PAY_LABEL,selected)?'<option value="'+esc(selected)+'" selected>'+esc(selected)+'</option>':'');
}
function refreshCommercialPayment(form){
  const output=form.querySelector('[data-payment-preview]');
  if(!output)return;
  const value=form.elements.payTerms.value, kind=output.dataset.paymentPreview;
  const text=commercialPayment(value,kind,ERPText.language==='ar');
  output.textContent=text;
  output.hidden=!text;
}
function commercialPaymentField(value='',kind='sales',allowCustom=false,required=false){
  const label=ERPText.markupLabel("Payment terms");
  const control=allowCustom?'<input name="payTerms" value="'+esc(value)+'" list="commercialPaymentChoices" oninput="refreshCommercialPayment(this.form)">'+
    '<datalist id="commercialPaymentChoices">'+QT_PAY_TERMS.filter(([key])=>key).map(([key,l])=>'<option value="'+key+'" label="'+esc(ERPText.text(l))+'"></option>').join('')+'</datalist>'
    :'<select name="payTerms"'+(required?' required':'')+' onchange="refreshCommercialPayment(this.form)">'+commercialPaymentOptions(value,required)+'</select>';
  const text=commercialPayment(value,kind,ERPText.language==='ar');
  return '<label>'+label+control+'<output name="paymentDescription" class="muted" aria-live="polite" data-payment-preview="'+kind+'"'+(text?'':' hidden')+'>'+esc(text)+'</output></label>';
}
// Shared design for commercial print documents only.
function commercialDocumentCss(){return `
  :root{color-scheme:light;--ink:#173B63;--accent:#D98129;--line:#DBE4EE;--pale:#F3F6FA}
  *{box-sizing:border-box}
  body{font-family:Calibri,Carlito,Arial,sans-serif;color:#283849;font-size:12px;margin:0;padding:0 6px}
  .lh{width:100%;height:auto;display:block}
  .rule{height:3px;background:linear-gradient(to right,#173B63 0%,#173B63 84%,#D98129 84%,#D98129 100%);margin:7px 0 0}
  .doc-heading{display:flex;justify-content:space-between;align-items:center;gap:18px;margin:14px 0 12px;padding:0 0 12px;border-bottom:1px solid var(--line);break-inside:avoid}
  .doc-title{font-size:28px;font-weight:800;line-height:1;color:var(--ink);letter-spacing:.55px;margin:4px 0}
  .doc-kicker,.doc-label{font-size:10px;font-weight:700;color:#65788B;letter-spacing:.65px;text-transform:uppercase}
  .doc-ref{text-align:right;min-width:0;max-width:45%;padding:8px 12px;border-left:3px solid var(--accent);background:var(--pale)}
  .doc-ref strong{display:block;color:var(--ink);font-size:15px;line-height:1.25;overflow-wrap:anywhere}
  .doc-meta{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:1px solid var(--line);border-radius:5px;overflow:hidden;margin:0 0 12px;break-inside:avoid}
  .doc-meta>div{padding:8px 10px;border-right:1px solid var(--line)}
  .doc-meta>div:last-child{border:0}.doc-meta strong{display:block;font-size:12px;color:var(--ink);margin-top:3px;overflow-wrap:anywhere}
  .sec,.band{background:transparent;color:var(--ink);font-weight:800;font-size:12px;letter-spacing:.55px;margin:17px 0 7px;padding:5px 0 5px 9px;border-left:3px solid var(--accent);border-bottom:1px solid var(--line);break-after:avoid-page;page-break-after:avoid}
  table.tbl{width:100%;border-collapse:collapse;table-layout:fixed;border:1px solid var(--line)}
  table.tbl th{background:var(--ink);color:#fff;border:1px solid var(--ink);padding:8px 6px;font-size:10px;line-height:1.3;letter-spacing:.15px;text-align:left;overflow-wrap:anywhere}
  table.tbl td{padding:8px 6px;border-bottom:1px solid var(--line);vertical-align:middle;font-size:11.5px;line-height:1.35;overflow-wrap:anywhere}
  table.tbl tbody tr:nth-child(even) td{background:var(--pale)}
  table.tbl .c{text-align:center}.tbl .r{text-align:right;white-space:normal;font-variant-numeric:tabular-nums}
  table.tbl tbody td:first-child{color:#65788B;font-weight:bold}
  thead{display:table-header-group}tbody{display:table-row-group}tr{break-inside:avoid-page;page-break-inside:avoid}
  table.doc-summary{width:53%;min-width:0;margin:10px 0 0 auto;border:1px solid var(--line);border-collapse:collapse;break-inside:avoid-page;page-break-inside:avoid}
  .doc-summary td{padding:7px 10px;border-bottom:1px solid var(--line);font-size:11.5px;line-height:1.4}
  .doc-summary td:last-child{text-align:right;font-weight:bold;white-space:nowrap;font-variant-numeric:tabular-nums}
  .doc-summary .grand td{background:var(--ink);color:white;font-weight:bold;font-size:12px;border-bottom:3px solid var(--accent)}
  .terms{background:#fff;border:1px solid var(--line);padding:9px 12px}
  .terms li{overflow-wrap:anywhere;break-inside:avoid-page;page-break-inside:avoid}.terms li::marker{font-weight:bold;color:var(--ink)}
  .annex h4{break-after:avoid-page;page-break-after:avoid;color:var(--ink);padding:5px 0 3px;border-bottom:1px solid var(--line)}
  .annex p{orphans:2;widows:2;overflow-wrap:anywhere}
  .doc-cont{display:flex;justify-content:space-between;align-items:center;gap:10px;border-bottom:2px solid var(--ink);padding:0 0 8px;margin:0 0 12px;color:var(--ink);font-weight:bold;font-size:12px;break-after:avoid;overflow-wrap:anywhere}
  .doc-cont span:first-child{font-size:10px;letter-spacing:.6px;color:#65788B}
  .note{margin:12px 0 0;color:#65788B;border-top:1px solid var(--line);padding-top:7px;font-size:10px}
  .doc-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:0 0 12px;padding:10px 12px;background:#F3F6FA;border:1px solid var(--line);border-radius:6px;color:#53677B}
  .doc-toolbar button{background:var(--ink);color:#fff;padding:9px 16px;border:0;border-radius:5px;font:inherit;font-weight:bold;cursor:pointer}
  @media screen{html{background:#E8EDF3}body{max-width:210mm;min-height:297mm;padding:14mm 12mm;margin:18px auto;background:white;box-shadow:0 6px 28px #173B6322}.doc-break,.qt-terms-page{margin-top:28px;padding-top:22px;border-top:1px dashed #AEBECD}}
  @media screen and (max-width:650px){body{margin:0;padding:12px;min-height:0}.doc-title{font-size:23px}.doc-ref{padding:6px 8px}table.doc-summary{width:65%}}
  @media print{.noprint{display:none!important}.doc-break{break-before:page;page-break-before:always}.doc-heading,.doc-meta{break-inside:avoid-page}.doc-cont{break-after:avoid-page}}
`;}
function commercialTotals(d,includeNetOnly=false){
 const row=(label,amount,grand=false)=>`<tr class="${grand?'grand':''}"><td>${label}</td><td>${SR}${fmt(amount)}</td></tr>`;
 if(!d.vatShow&&!includeNetOnly)return '';
 return `<table class="doc-summary" aria-label="Document totals"><tbody>${d.vatShow?row('Subtotal (excl. VAT)',d.net)+row('VAT',d.vat)+row('GRAND TOTAL (incl. VAT)',d.total,true):row('TOTAL (excl. VAT)',d.net,true)}</tbody></table>`;
}
function qtVatTotals(d){
  const r=(l,v,bold)=>`<tr><td>${l}</td><td class="r">${bold?'<b>':''}${SR}${fmt(v)}${bold?'</b>':''}</td></tr>`;
  return `<table class="tbl" style="width:46%;margin:10px 0 0 auto">${r('Subtotal (excl. VAT)',d.net)}${r('VAT',d.vat)}${r('GRAND TOTAL (incl. VAT)',d.total,true)}</table>`;
}
async function loadPurchaseApproval(kind,record){
  const approved=kind==='sts'?tsxAdmin()&&docStatus(record)==='approved':ERPAccess.purchaseDocumentApproved(kind,record);
  if(!approved||!window.ERPCloud?.active||!erpModuleAction('purchase','approve'))return null;
  const params=new URLSearchParams({kind,id:record.id});
  const response=await fetch('api/purchase-approval?'+params,{cache:'no-store'});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||'Unable to load the purchase approval.');
  return data;
}
function purchaseApprovalArt(art){
  const images=approvalImage(art,'signature','Authorized signature')+approvalImage(art,'stamp','Sumou company stamp');
  return images?`<div style="display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:2mm;break-inside:avoid">${images}</div>`:'';
}
async function printPurchase(kind,record,render,preview=false){
  if(preview){
    try{showErpDocument(render(await loadPurchaseApproval(kind,record)));}
    catch(err){toast(err.message,true);}
    return;
  }
  const popup=window.open('','_blank');
  if(!popup)return toast('Pop-up blocked - allow pop-ups to print',true);
  try{
    const art=await loadPurchaseApproval(kind,record);
    if(!popup.closed){popup.document.write(render(art));popup.document.close();}
  }catch(err){popup.close();toast(err.message,true);}
}
function commercialPartyFields(p,documentAttention){
  const clean=value=>String(value??'').trim();
  return [
    ['CR No.',clean(p?.crn??p?.crNo)],
    ['Unified No.',clean(p?.unifiedNo)],
    ['Attention',clean(documentAttention)||clean(p?.attention)]
  ].filter(([,value])=>value);
}
function commercialPartyHtml(p,documentAttention){
  return commercialPartyFields(p,documentAttention).map(([label,value])=>
    `<div><strong>${label}</strong> <bdi>${esc(value)}</bdi></div>`
  ).join('');
}
function poHtml(d,editor,art=null){
  d=vendorCopy(d);
  const w=purchaseDocumentWording(d), s=S.company||{}, su=S.suppliers.find(x=>x.id===d.supplierId)||{};
  const paras=commercialLines;
  const termsLi=commercialList(w.termItems);
  const annex=w.annexRows.map(x=>commercialNumber.test(x)?`<h4>${esc(x)}</h4>`:`<p class="ap${/^By accepting/i.test(x)?' accept':''}">${esc(x)}</p>`).join('');
  const rows=d.lines.map((l,i)=>{
    const desc=(l.descAr?`<span dir="auto">${esc(l.descAr)}</span><br>`:'')+esc(l.desc);
    return l.mobRow
      ? `<tr><td class="c">${i+1}</td><td>${desc}</td><td class="c">${esc(commercialUnitLabel(l.unit))}</td><td class="c">${l.qty}</td><td class="r dim">–</td><td class="r">${SR}${fmt(l.price)}</td></tr>`
      : `<tr><td class="c">${i+1}</td><td>${desc}</td><td class="c">${esc(commercialUnitLabel(l.unit))}</td><td class="c">${l.qty}</td><td class="r">${SR}${fmt(l.price)}</td><td class="r dim">–</td></tr>`;
  }).join('');
  const cond=(w.special.length||editor)?`<div class="cond"><b>${ERPText.markupLabel("Special conditions for this PO")}</b><br><span class="ed" contenteditable="${Boolean(editor)}" data-k="cond">${commercialTermHtml(editor?d.conditions||'':w.special.join('\n'))}</span></div>`:'';
  const cq=x=>String(x||'').replace(/[\\"]/g,'\\$&').replace(/\n/g,' ');
  const addr=vendorAddress(s,`${s.street||''} ${s.city||''}${s.postal?'-'+s.postal:''}`.trim());
  const L=x=>ERPText.markupLabel(x);
  const sign=(title,name,role,sig,date)=>`<table class="sign"><tr><th colspan="2">${L(title)}</th></tr>
    <tr><td class="lab">${L("Authorized Name")}</td><td>${esc(name)}</td></tr>
    <tr><td class="lab">${L("Title / Capacity")}</td><td>${esc(role)}</td></tr>
    <tr><td class="lab">${L("Signature &amp; Stamp")}</td><td class="tall">${sig}</td></tr>
    <tr><td class="lab">${L("Date")}</td><td>${date}</td></tr></table>`;
  return sumouSheet(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(d.no)}</title><style>
  @page{size:A4 portrait;margin:12mm 12mm 18mm;
    @bottom-center{content:"Page " counter(page) " of " counter(pages) " · This is a system generated purchase order.";font-size:8.5px;color:#657383;font-family:Roboto,Arial,sans-serif;vertical-align:top}}
  *{-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box}
  body{font-family:Roboto,'Noto Sans Arabic',Calibri,Carlito,Arial,sans-serif;color:#1d2b3a;font-size:11.5px;line-height:1.45;margin:0;padding:0 6px}
  .noprint{margin:0;padding:8px}.noprint button{padding:6px 14px;background:#062E63;color:#fff;border:0;border-radius:4px;cursor:pointer}
  .ed{cursor:text}.ed:focus{outline:1px dashed #f39a1e;background:#fffdf5}
  .lh{width:100%;display:block}
  .top{display:flex;justify-content:space-between;align-items:flex-start;margin:2px 0 6px}
  h1{font-size:17px;color:#062E63;margin:0}
  .ref{display:grid;grid-template-columns:auto auto;gap:1px 14px;align-items:baseline;color:#4A5566}.ref b{font-size:13px;color:#062E63}
  .parties{display:grid;grid-template-columns:1fr 1fr;gap:10px}
  .box{border:1px solid #C9D4E3;overflow-wrap:anywhere}.box h3{margin:0;padding:5px 9px;background:#DCE5F1;color:#062E63;font-size:10.5px}
  .box>div{padding:5px 8px}.nm{font-weight:700;color:#062E63}
  .intro p{margin:4px 0 0;font-size:10.8px}
  table{border-collapse:collapse;width:100%}
  table.tbl{margin-top:6px}
  table.tbl th{background:#062E63;color:#fff;font-size:11px;padding:5px 7px}
  table.tbl td{padding:5px 7px;border-bottom:1px solid #C9D4E3;vertical-align:middle;overflow-wrap:anywhere}
  thead{display:table-header-group}tr{break-inside:avoid}
  .c{text-align:center}.r{text-align:right;white-space:nowrap}
  table.doc-summary{width:52%;margin:7px 0 0 auto;break-inside:avoid}
  .doc-summary td{padding:4px 8px;border:1px solid #C9D4E3}.doc-summary td:last-child{text-align:right}
  .doc-summary tr.grand td{background:#062E63;border-color:#062E63;color:#fff;font-weight:700;font-size:13px}
  .block{border:1px solid #C9D4E3;margin-top:8px}.block h3,.annexh{margin:0;padding:6px 10px;background:#EEF2F8;color:#062E63;font-size:12px}
  ol.pt{list-style:none;margin:0;padding:5px 8px;counter-reset:t}
  ol.pt li{counter-increment:t;position:relative;padding-left:30px;break-inside:avoid}
  ol.pt li::before{content:counter(t,decimal-leading-zero);position:absolute;left:0;color:#062E63;font-weight:700}
  .cond{border-left:3px solid #F47206;background:#fff8ec;padding:6px 10px;margin-top:8px;break-inside:avoid}
  .witness{margin-top:6px;font-size:10.2px;color:#4A5566}.witness p{margin:0}
  .signs{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px;break-inside:avoid}
  table.sign{table-layout:fixed}table.sign th{background:#DCE5F1;color:#062E63;text-align:left;padding:5px 9px;border:1px solid #C9D4E3;font-size:10.5px}
  table.sign td{border:1px solid #C9D4E3;padding:4px 9px;overflow-wrap:anywhere}
  table.sign td.lab{width:38%;background:#EEF2F8;color:#062E63;font-weight:700;font-size:10.8px;vertical-align:top}
  table.sign td.tall{height:84px}
  .annexh{margin-bottom:5px;break-after:avoid}
  .annex{columns:2;column-gap:20px;font-size:10.8px;line-height:1.32;text-align:justify}
  .annex h4{margin:4px 0 2px;color:#062E63;font-size:11px;break-after:avoid;text-align:left}.annex .ap{margin:0 0 2px}.annex .accept{font-weight:700;color:#062E63;margin-top:8px;text-align:left}
  .note{font-size:9px;color:#657383;margin-top:10px}
  /* Annexure flows after the signed order; short annexes need no new sheet.
     Long annexes and large approval art keep their natural page breaks. */
  .annexpage{margin-top:8px;break-before:auto}
  @media print{.noprint{display:none!important}.ed:focus{outline:none;background:none}}
  </style></head><body>
  ${editor?'':("<div class=\"noprint\"><button onclick=\"window.print()\">"+L("Print / Save as PDF")+"</button></div>")}
  <img class="lh" src="${LETTERHEAD}" alt="${L("Company letterhead")}">
  <div class="top"><h1>${L("Purchase order")}</h1><div class="ref"><span>${L("Order no.")}</span><b>${esc(d.no)}</b><span>${L("Order date")}</span><b>${qtDMY(d.date)}</b></div></div>
  <div class="parties">
    <div class="box party"><h3>${L("To: supplier / vendor")}</h3><div><div class="nm">${esc(su.name||'')}</div><div dir="rtl" style="text-align:left">${esc(su.nameAr||'')}</div>${su.address?`<div>${esc(su.address).replace(/\n/g,'<br>')}</div>`:''}${commercialPartyHtml(su)}</div></div>
    <div class="box"><h3>${L("Placed by: purchaser")}</h3><div><div class="nm">${esc(s.nameEn||'')}</div><div dir="rtl" style="text-align:left">${esc(s.nameAr||'')}</div>${s.crn?`<div>C.R : ${esc(s.crn)}${s.vatNo?' &nbsp; VAT : '+esc(s.vatNo):''}</div>`:''}${addr?`<div>${esc(addr)}</div>`:''}</div></div>
  </div>
  <div class="intro">${paras(w.intro).map(x=>`<p>${esc(x)}</p>`).join('')}</div>
  <table class="tbl"><thead><tr><th class="c" style="width:5%">#</th><th style="text-align:left">${L("Description")}</th><th class="c" style="width:11%">${L("UOM")}</th><th class="c" style="width:8%">${L("Qty")}</th><th class="r" style="width:19%">${L("Unit price")} ${SR}</th><th class="r" style="width:17%">Mob demob ${SR}</th></tr></thead>
    <tbody>${rows}</tbody></table>
  ${commercialTotals(d,true)}
  ${d.legacyRateNote?`<p class="note" data-po-legacy-rate-note>${esc(d.legacyRateNote)}</p>`:''}
  <div class="block"><h3>${L("Standard terms and conditions")}</h3><div class="ed" contenteditable="${Boolean(editor)}" data-k="terms"><ol class="pt">${termsLi}</ol></div></div>
  ${cond}
  <div class="witness">${paras(w.witness).map(x=>`<p>${esc(x)}</p>`).join('')}</div>
  <div class="signs">${sign("For and on behalf of seller / owner",'','','','')}${sign("For and on behalf of buyer / hirer",w.sigName||'',w.sigTitle||'',(!editor&&purchaseApprovalArt(art))||'',qtDMY(d.date))}</div>
  <section class="annexpage"><h3 class="annexh">${L("Annexure 1: standard terms and conditions")}</h3>
  <div class="annex ed" contenteditable="${Boolean(editor)}" data-k="annex">${annex}</div>
  <p class="note">This document is not a tax invoice and does not post to the ledger. | هذا المستند ليس فاتورة ضريبية ولا يُرحَّل إلى الدفاتر.</p>
  </section></body></html>`);
}
const termsRef=t=>sha256Hex(enc(t)).slice(0,16);
const custName=id=>custById(id)?.name||'';
const supName=id=>S.suppliers.find(s=>s.id===id)?.name||'';
// Rental rates (owner, 27 Dec 2026): 10 hours a day, 60 a week, 260 a month, or the hours typed for a custom period.
// A line is always billed in hours at rate ÷ hours. A monthly rate is kept as monthRate, as before; other periods as
// rateBasis, rateAmount and rateHours. A price typed by hand that differs from the rate drops the rate.
const RENTAL_HOURS={day:10,week:60,month:260};
function lineRate(l){
  const basis=String(l?.rateBasis||''),amount=r2(Number(l?.rateAmount)||0);
  if(basis==='month'&&amount>0)return {monthRate:amount};
  if(Number(l?.monthRate)>0)return {monthRate:r2(Number(l.monthRate))};
  const hours=RENTAL_HOURS[basis]||(basis==='custom'?Number(l.rateHours)||0:0);
  if(!(amount>0)||!(hours>0)||Math.abs(Number(l.price)-amount/hours)>0.000051)return {};
  return {rateBasis:basis,rateAmount:amount,rateHours:hours};
}
/* Copies given to a customer or vendor (quotation, orders; print, PDF, Word) show the agreed rate only, such as the
   monthly price; the hourly price made from it is for internal use (owner, 27 Dec 2026). Tax invoices are not changed:
   they bill the hours of the timesheet. */
function copyLine(l){
  const r=!l.mobRow&&typeof rentalRateOf==='function'?rentalRateOf(l):null;if(!r||!(r.hours>0))return l;
  // The rate printed is always the one behind the price: older quotations kept the rate before the discount.
  const price=Number(l.price),near=a=>Math.abs(price-a/r.hours)<0.0051,less=r2(r.amount*(1-(Number(l.disc)||0)/100));
  const amount=Number(l.disc)&&Math.abs(price-r.amount/r.hours)>0.00006&&near(less)?less:near(r.amount)?r.amount:r2(price*r.hours);
  return {...l,price:amount,qty:q4(Number(l.qty)/r.hours),unit:{day:'DAILY',week:'WEEKLY',month:'MONTHLY'}[r.basis]||q4(r.hours)+' h',net:l.net??r2(Number(l.qty)*price)};
}
const customerCopy=d=>({...d,lines:(d.lines||[]).map(copyLine)});
/* A purchase order's saved line amount and summary are authoritative. Do not derive a different total
   for its print/PDF/Word copies from the displayed period rate (legacy hourly prices were rounded to
   four decimals). Only an explicitly authorised correction of an unexecuted draft can change it. */
function poSavedAmounts(d){
  const saved=(v,fallback)=>v!==undefined&&v!==null&&v!==''&&Number.isFinite(Number(v))?r2(Number(v)):fallback;
  const lines=(d.lines||[]).map(l=>{
    const net=saved(l.net,r2(Number(l.qty)*Number(l.price)));
    return {...l,net,vat:saved(l.vat,r2(net*(CATRATE[l.cat]??0)))};
  });
  const net=saved(d.net,sum(lines,'net')),vat=saved(d.vat,sum(lines,'vat')),total=saved(d.total,r2(net+vat));
  return {...d,lines,net,vat,total};
}
// Recognize only an exact legacy four-decimal derivation of an agreed period rate, not manually
// overridden hourly prices, material/mobilisation lines or already precise six-decimal rates.
function poLegacyRatePrice(l){
  if(!l||l.mobRow||wfAux(l)||!wfHourly(l)||Number(l.disc))return null;
  const rate=rentalRateOf(l);
  if(!rate||rate.basis==='hour'||!Number.isFinite(rate.hours)||!(rate.hours>0)||!Number.isFinite(rate.amount)||!(rate.amount>0))return null;
  const old=Number(l.price),exact=rate.amount/rate.hours,newPrice=r6(exact);
  if(!Number.isFinite(old)||!(old>0)||old!==r4(exact)||old===newPrice)return null;
  return newPrice;
}
// Repair only when the existing stored line/summary amounts exactly reconcile at the current tax
// rates, so the repair cannot silently change unrelated lines or historically applied VAT.
function poLegacyRatePlan(d){
  const lines=d.lines||[],corrected=lines.map(l=>{const price=poLegacyRatePrice(l);return price===null?l:{...l,price};});
  if(!corrected.some((l,i)=>l!==lines[i]))return null;
  if(lines.some(l=>!Object.hasOwn(CATRATE,l.cat)||!Number.isFinite(l.net)||!Number.isFinite(l.vat))||!Number.isFinite(d.net)||!Number.isFinite(d.vat)||!Number.isFinite(d.total))return null;
  const before=calcLines(lines),next=calcLines(corrected);
  if(lines.some((l,i)=>l.net!==before.rows[i].net||l.vat!==before.rows[i].vat)||d.net!==before.net||d.vat!==before.vat||d.total!==before.total)return null;
  if(next.rows.every((l,i)=>l.net===before.rows[i].net&&l.vat===before.rows[i].vat))return null;
  return {before,next,count:corrected.filter((l,i)=>l!==lines[i]).length};
}
function poLegacyRateNote(d){
  // Explain the exact recorded subtotal difference without rewriting or hiding historical amounts.
  const offsets=(d.lines||[]).map(l=>{const price=poLegacyRatePrice(l);return price===null?0:r2((l.net??Number(l.qty)*Number(l.price))-r2(Number(l.qty)*price));});
  if(!offsets.some(Boolean))return '';
  const delta=r2(offsets.reduce((sum,n)=>sum+n,0)),amount=(delta>0?'+':'')+fmt(delta);
  return `Legacy hourly-rate rounding: recorded subtotal difference ${amount} SAR; totals are the saved purchase order amounts. | تقريب سعر الساعة القديم: فرق الإجمالي قبل الضريبة المحفوظ ${amount} ر.س؛ الإجماليات هي مبالغ أمر الشراء المحفوظة.`;
}
function vendorCopy(d){
  const saved=poSavedAmounts(d);
  return {...customerCopy(saved),legacyRateNote:poLegacyRateNote(saved)};
}
const vendorAddress=(s,own)=>letterheadSource()==='builtin'?SUMOU_ADDRESS:own;
function cleanLines(lines,type,optional){
  validateLines(lines,type,optional);
  return lines.map(l=>({desc:String(l.desc).trim(),descAr:String(l.descAr||'').trim(),account:String(l.account||''),
    cat:l.cat,reason:String(l.reason||'').trim(),unit:l.unit||'EA',qty:Number(l.qty),price:Number(l.price),itemId:String(l.itemId||''),brand:String(l.brand||'').trim(),
    ...(String(l.leadTime||'').trim()?{leadTime:String(l.leadTime).trim()}:{}),
    // The machine on an equipment line and its monthly rate travel from the quotation to the customer PO and sales order.
    ...(l.unitId?{unitId:String(l.unitId)}:{}),...lineRate(l)}));
}
const BASIS_LABEL={hour:'hour',day:'day',week:'week',month:'month'};
function createQuotation(d, existing){
  const cu=custById(d.customerId); if(!cu) throw new Error('Select a customer');
  checkPartyActive(cu,existing?.customerId);
  if(!d.date) throw new Error('Quotation date is required');
  let lines, timesheet=[];
  if(d.useTimesheet){
    const rows=(d.timesheet||[]).map(r=>({date:String(r.date||''),equipment:String(r.equipment||'').trim(),basis:String(r.basis||''),
      qty:Number(r.qty),rate:Number(r.rate),remarks:String(r.remarks||'').trim()}))
      .filter(r=>r.equipment||r.date||r.qty||r.rate);
    if(!rows.length) throw new Error('Add at least one timesheet row, or untick "Use timesheet"');
    rows.forEach((r,i)=>{
      if(!r.date) throw new Error(`Timesheet row ${i+1}: date is required`);
      if(!r.equipment) throw new Error(`Timesheet row ${i+1}: equipment is required`);
      if(!Object.hasOwn(BASIS_LABEL,r.basis)) throw new Error(`Timesheet row ${i+1}: choose hour, day, week or month`);
      if(!(r.qty>0)) throw new Error(`Timesheet row ${i+1}: quantity must be more than zero`);
      if(!(r.rate>=0)) throw new Error(`Timesheet row ${i+1}: rate cannot be negative`);
    });
    timesheet=rows;
    lines=cleanLines(rows.map(r=>({desc:`${r.equipment} · ${r.date} · ${r.qty} ${BASIS_LABEL[r.basis]}`,descAr:'',account:'',cat:'S',
      reason:'',unit:qtUnitCode(r.basis),qty:r.qty,price:r.rate})),'revenue',true);
  } else {
    const discs=(d.lines||[]).map(l=>{ const x=Number(l.disc)||0; if(x<0||x>100) throw new Error('Discount must be between 0 and 100%'); return x; });
    lines=cleanLines((d.lines||[]).map((l,i)=>{
      // The discounted price keeps six decimals like hourly prices: rounding it to halalas first (33.33 less 10% = 30.00)
      // over-charged large quantities; the line amount is rounded once.
      const out={...l,unit:qtUnitCode(l.unit),price:discs[i]?r6(Number(l.price)*(1-discs[i]/100)):l.price},hours=RENTAL_HOURS[l.rateBasis]||Number(l.rateHours)||0;
      // A discount lowers the monthly, daily, weekly or custom rate itself, so the rate and the hourly price still agree.
      if(discs[i]&&l.rateBasis&&hours>0){out.rateAmount=r2(Number(l.rateAmount)*(1-discs[i]/100));out.price=r6(out.rateAmount/hours);}
      return out;}),'revenue',true);
    lines.forEach((l,i)=>{ if(discs[i]){ l.disc=discs[i]; l.listPrice=Number(d.lines[i].price); } });
  }
  const c=calcLines(lines);
  const transport=d.qkind==='MT'?r2(Number(d.transport)||0):0;
  if(!isFinite(transport)||transport<0) throw new Error('Transportation charges cannot be negative');
  // MOB DE MOB amount per line is part of the subtotal and carries VAT at the line's rate
  const mobAmt=d.useTimesheet?[]:(d.lines||[]).map(r=>{const t=String(r.mob||'').trim(); return t===''?0:r2(Number(t)||0);});
  c.net=r2(c.rows.reduce((a,r,i)=>a+r.net+(mobAmt[i]||0),0));
  c.vat=r2(c.rows.reduce((a,r,i)=>a+r2((r.net+(mobAmt[i]||0))*CATRATE[r.cat]),0));
  c.net=r2(c.net+transport); c.vat=r2(c.vat+transport*CATRATE.S);
  c.total=r2(c.net+c.vat);
  const approval=d.gate?g1SalesGate({customerId:cu.id,lines:c.rows,total:c.total,stage:'quotation',ref:existing?existing.no:'new quotation'}):null;
  const kind=d.qkind==='MT'?'MT':'EQ';
  const keep=existing&&(existing.kind||'EQ')===kind;
  const no=keep?existing.no:nextQuoteNo(kind,d.date);
  const mobs=d.useTimesheet?[]:(d.lines||[]).map(r=>String(r.mob||'').trim());
  const q={id:no,no,kind,date:d.date,validUntil:d.validUntil||addDays(d.date,30),customerId:cu.id,attention:String(d.attention||'').trim(),subject:String(d.subject||'').trim(),payTerms:String(d.payTerms||'').trim(),vatShow:!!d.vatShow,contact:d.contact||null,
    useTimesheet:!!d.useTimesheet,timesheet,transport,conditions:String(d.conditions||'').trim(),
    lines:c.rows.map((l,i)=>({...l,id:`${no}-L${i+1}`,mob:mobs[i]||''})),net:c.net,vat:c.vat,total:c.total,note:String(d.note||''),status:d.status==='review'?'review':'draft',termsSet:2};
  if(approval||keep&&existing?.approvals) q.approvals=[...(keep?existing?.approvals||[]:[]),...(approval?[approval]:[])];
  if(existing){ const bump=!!d.asRevision; q.rev=(existing.rev||0)+(bump?1:0); q.revisedOn=bump?today():(existing.revisedOn||''); S.quotations[S.quotations.indexOf(existing)]=q; }
  else { q.rev=0; S.quotations.push(q); }
  return q;
}
function createCustomerPO(d){
  requireCompany();
  const cu=custById(d.customerId); if(!cu) throw new Error('Select a customer');
  const existing=S.customerPos.find(p=>p.id===d.editId);
  checkPartyActive(cu,existing?.customerId);
  const ref=String(d.custPoNo||'').trim(); if(!ref) throw new Error("Enter the customer's purchase order number");
  if(S.customerPos.some(p=>p.id!==d.editId&&p.customerId===cu.id&&p.custPoNo.toLowerCase()===ref.toLowerCase()))
    throw new Error(`Customer PO ${ref} is already recorded for ${cu.name}`);
  if(!validDate(d.date)) throw new Error('PO date is required');
  const from=d.validFrom||d.date, to=d.validTo||'';
  if(!validDate(from)||to&&!validDate(to))throw Error('Invalid validity date');
  if(to&&to<from) throw new Error('Valid-to date is before the valid-from date');
  if(d.acceptTerms!=='yes') throw new Error('The customer must accept the company terms and conditions before the PO can be saved');
  const lines=cleanLines(d.lines,'revenue',true), c=calcLines(lines);
  if(d.quotationId){const q=S.quotations.find(x=>x.id===d.quotationId);if(!q||q.customerId!==cu.id)throw Error('Quotation must belong to the selected customer');}
  const no=d.editId||nextNo('CPO');
  const terms=termsText();
  const po={id:no,no,custPoNo:ref,date:d.date,validFrom:from,validTo:to,customerId:cu.id,
    quotationId:String(d.quotationId||''),
    lines:c.rows.map((l,i)=>({...l,id:`${no}-L${i+1}`})),net:c.net,vat:c.vat,total:c.total,
    terms,termsRef:termsRef(terms),termsAccepted:true,termsAcceptedOn:d.date,status:'draft',kind:d.kind||'materials',sourceAttachment:d.sourceAttachment||null,projectId:d.projectId||'',site:d.site||'',payTerms:d.payTerms||'',note:String(d.note||''),conditions:String(d.conditions||'').trim()};
  if(d.editId)return wfReplaceOrder('cpo',po,d); S.customerPos.push(po); return po;
}
const cpoRemaining=l=>q4(l.qty-S.salesOrders.filter(wfNotCancelled).reduce((s,so)=>s+so.lines.filter(x=>x.cpoLineId===l.id).reduce((t,x)=>t+x.qty,0),0));
const cpoHasOpen=po=>wfConfirmed(po)&&po.lines.some(l=>cpoRemaining(l)>0);
function makeSalesOrder(po,lines,date,note,gate){
  if(!validDate(date)) throw new Error('Order date is required');
  if(gate) g1SalesGate({customerId:po.customerId,total:calcLines(lines.map(l=>({...l,qty:Number(l.qty),price:Number(l.price)}))).total,stage:'sales order',ref:po.custPoNo,checkPrice:false});
  if(!wfConfirmed(po))throw Error('Confirm the customer PO first');
  const plannedFrom=date<po.validFrom?po.validFrom:date;
  if(po.validTo&&date>po.validTo) throw new Error(`Customer PO ${po.custPoNo} expired on ${po.validTo}`);
  const no=nextNo('SO',date);
  const so={id:no,no,date,plannedFrom,status:'draft',kind:po.kind||'materials',projectId:po.projectId||'',site:po.site||'',payTerms:po.payTerms||'',quotationId:po.quotationId||'',customerId:po.customerId,cpoId:po.id,cpoNo:po.custPoNo,note:String(note||''),conditions:po.conditions||'',
    lines:lines.map((l,i)=>({id:`${no}-L${i+1}`,cpoLineId:l.cpoLineId||null,itemId:l.itemId||'',desc:l.desc,descAr:l.descAr||'',
      account:String(l.account),cat:l.cat,reason:l.reason||'',unit:l.unit||'EA',qty:Number(l.qty),price:Number(l.price),invoicedQty:0,
      ...(l.unitId?{unitId:l.unitId}:{}),...lineRate(l)}))};
  const c=calcLines(so.lines); so.net=c.net; so.vat=c.vat; so.total=c.total;
  S.salesOrders.push(so); return so;
}
function createSalesOrder(d){
  const po=S.customerPos.find(p=>p.id===d.cpoId);
  if(!po) throw new Error('A sales order must be linked to a customer purchase order. Select an open customer PO first.');
  const picks=[];
  po.lines.forEach(l=>{
    const rem=cpoRemaining(l);
    const want=d.qtys?Number(d.qtys[l.id]||0):rem;
    if(!(want>0)) return;
    if(!(want<=rem+1e-9)) throw new Error(`${l.desc}: quantity ${want} is more than the ${rem} left on customer PO ${po.custPoNo}`);
    picks.push({...l,cpoLineId:l.id,qty:want});
  });
  if(!picks.length) throw new Error('Enter a quantity for at least one line');
  return makeSalesOrder(po,picks,d.date,d.note,d.gate);
}
const findSOLine=id=>{for(const so of S.salesOrders){const l=so.lines.find(x=>x.id===id); if(l) return l;} return null;};
const soHasOpen=so=>wfConfirmed(so)&&so.lines.some(l=>q4(l.qty-(l.invoicedQty||0))>0);
function soStatus(so){
  if(!wfConfirmed(so))return so.status||'open';
  if(!soHasOpen(so)) return 'fully invoiced';
  return so.lines.some(l=>(l.invoicedQty||0)>0)?'partly invoiced':'open';
}
function createPurchaseOrder(d){
  const su=S.suppliers.find(s=>s.id===d.supplierId); if(!su) throw new Error('Select a supplier');
  checkPartyActive(su,S.purchaseOrders.find(p=>p.id===d.editId)?.supplierId);
  if(!d.date) throw new Error('Purchase order date is required');
  const raw=d.lines, base=cleanLines(raw,'expense',true), lines=[];
  base.forEach((l,i)=>{
    lines.push(l);
    const m=r2(Number((raw[i]||{}).mob)||0);
    if(m<0) throw new Error(`Line ${i+1}: MOB DEMOB cannot be negative`);
    if(m>0) lines.push({...l,desc:'MOB / DEMOB – '+l.desc,descAr:'',qty:1,price:m,unit:'LUMP',mobRow:true,itemId:'',monthRate:0,rateBasis:''});
  });
  const c=calcLines(lines);
  const no=d.editId||nextPONo(d.date);
  const po={id:no,no,date:d.date,supplierId:su.id,note:String(d.note||''),conditions:String(d.conditions||'').trim(),payTerms:String(d.payTerms||'').trim(),vatShow:!!d.vatShow,wording:poWording(),kind:d.kind||'materials',projectId:d.projectId||'',site:d.site||'',
    lines:c.rows.map((l,i)=>({...l,id:`${no}-L${i+1}`,billedQty:0})),net:c.net,vat:c.vat,total:c.total,status:d.status==='review'?'review':'draft'};
  if(d.editId)return wfReplaceOrder('po',po,d); S.purchaseOrders.push(po); return po;
}
const poHasOpen=po=>wfConfirmed(po)&&po.lines.some(l=>q4(l.qty-(l.billedQty||0))>0);
const qtysFrom=f=>{const q={}; Object.keys(f).forEach(k=>{if(k.startsWith('q_')) q[k.slice(2)]=f[k];}); return q;};
let draft={so:'',po:'',cpo:''};
let billDraftEdit='', directInvDraftEdit='';
function pickDoc(kind,id){draft[kind]=id; render();}

