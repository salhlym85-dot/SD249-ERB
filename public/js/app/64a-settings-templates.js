/* Settings > Templates (owner, 30 Dec 2026): the text and letterhead each printed document already uses, in one place.
   Nothing here prints anything new. The forms save through the same functions as the Quotations and Purchase orders
   screens, so there is one saved text, not a copy. */
const tplT=(en,ar)=>ERPText.language==='ar'?ar:en;
const tplToggle=(key,open)=>{ui.tplOpen={...(ui.tplOpen||{}),[key]:open};};
function tplCard(key,title,note,body){
  return `<details class="card workspace-settings" data-settings-template="${key}"${ui.tplOpen?.[key]?' open':''} ontoggle="tplToggle('${key}',this.open)"><summary><b>${esc(title)}</b> <span class="muted">· ${esc(note)}</span></summary>${body}</details>`;
}
function tplPreview(list,call,number){
  const last=(list||[]).at(-1);
  if(!last)return `<p class="muted">${esc(tplT('No document to preview yet.','لا يوجد مستند للمعاينة بعد.'))}</p>`;
  return `<div class="actions">${erpPreviewButton(call(last.id))}<span class="muted">${esc(tplT('Latest document: ','أحدث مستند: ')+(number?number(last):last.no||last.id))}</span></div>`;
}
const tplArea=(name,label,value,rows)=>`<label style="margin-top:8px">${esc(label)}<textarea name="${name}" rows="${rows}" style="width:100%" dir="auto">${esc(value||'')}</textarea></label>`;
const tplInput=(name,label,value)=>`<label>${esc(label)}<input name="${name}" value="${esc(value||'')}"></label>`;
const tplSave=label=>`<div class="actions"><button>${esc(label)}</button></div>`;
const tplReadOnly=()=>`<p class="muted">${esc(tplT('You can view this. Editing needs edit access to Settings and to this module.','يمكنك الاطلاع فقط. التعديل يتطلب صلاحية تعديل الإعدادات وهذه الوحدة.'))}</p>`;

function tplQuotation(){
  const c=qtCfg(),edit=erpModuleWrite('sales')&&erpModuleWrite('settings');
  const body=`<p class="muted">${esc(tplT('Applies to new and draft quotations. Approved quotations keep their terms.','تنطبق على العروض الجديدة والمسودات. العروض المعتمدة تحتفظ بشروطها.'))}</p>
    <form onsubmit="return saveQTSettings(event)">
      ${tplArea('terms',tplT('Equipment quotation terms','شروط عرض سعر المعدات'),c.terms,9)}
      ${tplArea('materialTerms',tplT('Material quotation terms','شروط عرض سعر المواد'),c.materialTerms||QT_MT_TERMS,9)}
      ${tplArea('quickClauses',tplT('Quick clauses (one per line, Title: text)','بنود سريعة (بند في كل سطر، العنوان: النص)'),c.quickClauses,4)}
      ${edit?tplSave(tplT('Save quotation terms','حفظ شروط العرض')):''}
    </form>${edit?'':tplReadOnly()}${tplPreview(S.quotations,id=>`printAny('qt','${id}',true)`)}`;
  return tplCard('qt',tplT('Quotation Terms & Conditions','شروط وأحكام عرض السعر'),tplT('Equipment and material','المعدات والمواد'),body);
}
function tplSalesOrder(){
  return tplCard('so',tplT('Sales Order Terms & Conditions','شروط وأحكام أمر البيع'),tplT('No standard terms on this document','لا توجد شروط قياسية في هذا المستند'),
    `<p class="muted">${esc(tplT('The sales order prints no standard terms, so there is nothing to edit here.','أمر البيع لا يطبع شروطاً قياسية، لذلك لا يوجد ما يمكن تعديله هنا.'))}</p>${tplPreview(S.salesOrders,id=>`printAny('so','${id}',true)`)}`);
}
function tplPurchase(){
  const w=poWording(),edit=erpModuleWrite('purchase')&&erpModuleWrite('settings');
  const body=`<p class="muted">${esc(tplT('Each purchase order keeps the wording it was saved with.','كل أمر شراء يحتفظ بالصياغة التي حُفظ بها.'))}</p>
    <form onsubmit="return savePOWording(event)">
      ${tplArea('intro',tplT('Opening paragraph','الفقرة الافتتاحية'),w.intro,3)}
      ${tplArea('terms',tplT('Terms and conditions (one point per line)','الشروط والأحكام (بند في كل سطر)'),w.terms,8)}
      ${tplArea('witness',tplT('Witness paragraph','فقرة الإشهاد'),w.witness,2)}
      ${tplArea('annexure',tplT('Annexure 1: standard terms and conditions','الملحق 1: الشروط والأحكام العامة'),w.annexure,12)}
      <div class="grid" style="margin-top:8px">${tplInput('sigName',tplT('Purchaser signatory name','اسم الموقع'),w.sigName)}${tplInput('sigTitle',tplT('Purchaser signatory title','صفة الموقع'),w.sigTitle)}${tplInput('footer',tplT('Footer','التذييل'),w.footer)}</div>
      ${edit?tplSave(tplT('Save purchase order terms','حفظ شروط أمر الشراء')):''}
    </form>${edit?'':tplReadOnly()}${tplPreview(S.purchaseOrders,id=>`printAny('po','${id}',true)`)}`;
  return tplCard('po',tplT('Vendor Purchase Order Terms & Conditions','شروط وأحكام أمر الشراء للمورد'),tplT('Wording and annexure','الصياغة والملحق'),body);
}
const tplLetterhead=()=>`<p class="muted">${esc(tplT('This document has its own fixed letterhead.','لهذا المستند ترويسة ثابتة خاصة به.'))}</p><img src="${INVOICE_LETTERHEAD}" alt="${esc(tplT('Letterhead','الترويسة'))}" loading="lazy" style="width:260px;max-width:100%;border:1px solid #d7dee6;border-radius:8px;background:#fff">`;
function tplBank(){const b=bankOf();
  return `<p class="muted">${esc(tplT('Bank details printed on invoices (change them under Settings, Company):','البيانات البنكية المطبوعة على الفواتير (تُعدّل من الإعدادات، الشركة):'))}<br><bdi>${esc([b.bank,b.accName,b.accNo,b.iban].filter(Boolean).join(' · ')||'—')}</bdi></p>`;}
function tplInvoice(){
  return tplCard('inv',tplT('Customer Invoice Settings','إعدادات فاتورة العميل'),tplT('Letterhead and preview','الترويسة والمعاينة'),tplLetterhead()+tplBank()+tplPreview(S.invoices,id=>`printDoc('${id}','inv',true)`));
}
function tplCreditNote(){
  return tplCard('cn',tplT('Credit Note Settings','إعدادات الإشعار الدائن'),tplT('Letterhead and preview','الترويسة والمعاينة'),tplLetterhead()+tplPreview(S.creditNotes,id=>`printDoc('${id}','cn',true)`,n=>n.cn||n.no||n.id));
}
function tplVoucher(){
  return tplCard('pv',tplT('Payment Voucher Settings','إعدادات سند الصرف'),tplT('Preview only','معاينة فقط'),
    `<p class="muted">${esc(tplT('The voucher has no standard text to edit. It uses the company letterhead, under Company.','لا يحتوي السند على نص قياسي للتعديل. يستخدم ترويسة الشركة ضمن قسم الشركة.'))}</p>${tplPreview((S.payments||[]).filter(p=>p.kind==='out'),id=>`vcPrint('${id}',true)`,p=>p.paymentNo||p.no||p.id)}`);
}
if(typeof VIEWS!=='undefined'&&VIEWS.set){const tplBase=VIEWS.set;VIEWS.set=function(){return tplBase.apply(this,arguments)+[tplQuotation,tplSalesOrder,tplPurchase,tplInvoice,tplCreditNote,tplVoucher].map(f=>{try{return f();}catch(e){console.warn('settings templates',e);return '';}}).join('');};}
