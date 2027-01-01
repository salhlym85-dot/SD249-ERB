'use strict';
/* Activity panel of an open record (invoice, timesheet, product and the other accounting records).
   Events come from the server: data changes are written into the company log by the server with its own time and the
   signed-in user, in the same revision as the change; print and mail events come from /api/activity. Each event is tied
   to the document's stable id and type. Newest first, time to the second in Riyadh time, filters by event type, user
   and period, loaded in batches, and "View details" for the previous and new values of each field.
   Entries from before this log (no event id) are shown as earlier entries; the old correspondence flag of an invoice
   says only that the correspondence log changed, because the send result was never recorded. */
const actUi={docs:new Map(),filters:new Map(),shown:new Map(),loading:new Set(),open:new Set()};
const actT=(en,ar)=>ERPText.language==='ar'?ar:en;
const ACT_PAGE=20;
function actTime(at){
  const d=new Date(at);if(!Number.isFinite(+d))return String(at||'');
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(d).map(x=>[x.type,x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}
const actMoney=v=>fmt(Number(v)||0)+' '+actT('SAR','ر.س');
const actHours=v=>(v===''||v==null)?'—':(Number(v)||0).toLocaleString('en-US',{maximumFractionDigits:2})+' '+actT('h','س');
const ACT_FIELDS={
 hourRate:['Hourly rate','سعر الساعة'],dayRate:['Daily rate','السعر اليومي'],weekRate:['Weekly rate','السعر الأسبوعي'],monthRate:['Monthly rate','السعر الشهري'],
 standbyRate:['Standby rate','سعر الاستعداد'],fuelRate:['Fuel rate','سعر الوقود'],opRate:['Operator rate','سعر المشغل'],
 meter:['Meter','العداد'],serviceInterval:['Service interval','فترة الصيانة'],approved:['Approved','معتمد'],
 balance:['Balance','الرصيد'],monthly:['Monthly instalment','القسط الشهري'],grossTotal:['Gross','الإجمالي'],
 netTotal:['Net','الصافي'],netPaid:['Paid','المدفوع'],gosiPaid:['GOSI paid','التأمينات المدفوعة'],
 from:['From','من'],to:['To','إلى'],days:['Days','الأيام'],stage:['Stage','المرحلة'],followUp:['Follow-up','المتابعة'],
 value:['Value','القيمة'],cost:['Cost','التكلفة'],accum:['Accumulated depreciation','مجمع الإهلاك'],life:['Useful life','العمر الإنتاجي'],
 assignedTo:['Salesperson','المندوب'],completedOn:['Completed on','اكتمل في'],
 creditLimit:['Credit limit','حد الائتمان'],
  status:['Status','الحالة'],po:['Purchase order','أمر الشراء'],supplierId:['Supplier','المورد'],month:['Month','الشهر'],startDate:['Start date','تاريخ البداية'],endDate:['End date','تاريخ النهاية'],type:['Type','النوع'],
  holidays:['Holidays','العطلات'],day_states:['Day states (breakdown, standby, release)','حالات الأيام (تعطل، استعداد، إرجاع)'],row_sub:['Plate','اللوحة'],row_driverName:['Driver','السائق'],row_iqama:['Driver ID changed','تغيّرت هوية السائق'],row_name:['Name','الاسم'],row_equipment:['Equipment','المعدة'],row_releaseDate:['Release date','تاريخ الإرجاع'],
  date:['Date','التاريخ'],due:['Due date','تاريخ الاستحقاق'],note:['Note','الملاحظة'],terms:['Terms','الشروط'],custPoNo:['Customer PO','أمر شراء العميل'],customerId:['Customer','العميل'],
  name:['Name','الاسم'],nameAr:['Arabic name','الاسم العربي'],price:['Default price','السعر الافتراضي'],unit:['Unit','الوحدة'],cat:['VAT category','فئة الضريبة'],reason:['VAT reason','سبب الإعفاء'],cost:['Cost','التكلفة'],
  incomeAccount:['Income account','حساب الإيراد'],salesAccount:['Sales account','حساب المبيعات'],expenseAccount:['Expense account','حساب المصروف'],inventoryAccount:['Inventory account','حساب المخزون'],payableAccount:['Payable account','حساب الدائنين'],barcode:['Barcode','الباركود'],minStock:['Minimum stock','الحد الأدنى'],reorderQty:['Reorder quantity','كمية إعادة الطلب'],archived:['Archived','مؤرشف']};
Object.assign(ACT_FIELDS,{validFrom:['Valid from','صالح من'],validTo:['Valid to','صالح إلى'],quotationId:['Quotation','عرض السعر'],projectId:['Project','المشروع'],site:['Site','الموقع'],payTerms:['Payment terms','شروط الدفع'],conditions:['Conditions','الشروط الخاصة'],kind:['Activity','النشاط'],
  line_desc:['Description','الوصف'],line_descAr:['Arabic description','الوصف العربي'],line_itemId:['Product','المنتج'],line_unit:['Unit','الوحدة'],line_qty:['Quantity','الكمية'],line_price:['Rate','السعر'],line_cat:['VAT category','فئة الضريبة'],line_reason:['VAT reason','سبب الإعفاء'],line_account:['Account','الحساب']});
Object.assign(ACT_FIELDS,{validUntil:['Valid until','صالح حتى'],closeReason:['Reason','السبب'],attention:['Attention','عناية'],subject:['Subject','الموضوع'],vatShow:['Show VAT separately','إظهار الضريبة منفصلة'],transport:['Transportation charges','رسوم النقل'],useTimesheet:['Price by timesheet','التسعير بالتايم شيت'],contact:['Contact person','مسؤول التواصل'],revision:['Revision','المراجعة'],timesheet_rows:['Timesheet rows','صفوف التايم شيت'],
  line_brand:['Brand','العلامة'],line_leadTime:['Lead time','مدة التوريد'],line_listPrice:['List price','سعر القائمة'],line_disc:['Discount %','الخصم %'],line_mob:['MOB / DEMOB','التحريك والإرجاع']});
Object.assign(ACT_FIELDS,{soId:['Sales order','أمر البيع'],invId:['Invoice','الفاتورة'],project:['Project / site','المشروع / الموقع'],location:['Delivery location','موقع التسليم'],vehicle:['Vehicle no.','رقم المركبة'],driver:['Driver','السائق'],driverId:['Driver ID changed','تغيّرت هوية السائق'],ref:['Customer reference','مرجع العميل'],notes:['Notes','الملاحظات'],preparedBy:['Prepared by','أعدّه'],waybill:['Waybill','بوليصة الشحن'],tripNo:['Trip no.','رقم الرحلة'],receivedBy:['Received by','استلمه'],receivedOn:['Received on','تاريخ الاستلام'],podRef:['POD reference','مرجع إثبات التسليم'],line_remarks:['Remarks','ملاحظات']});
Object.assign(ACT_FIELDS,{line_day:['Date','التاريخ'],line_soLineId:['Order line','بند الأمر'],line_remark:['Remarks','ملاحظات'],needBy:['Needed by','مطلوب بتاريخ'],requestedBy:['Requested by','مقدم الطلب'],department:['Department','القسم'],priority:['Priority','الأولوية'],purpose:['Purpose','الغرض'],line_estPrice:['Estimated price','السعر التقديري'],po_raised:['Purchase order','أمر الشراء']});
Object.assign(ACT_FIELDS,{supplier_added:['Supplier invited','دُعي المورد'],supplier_removed:['Supplier removed','أُزيل المورد'],quote_lead:['Delivery time','مدة التوريد'],dnNo:['Our delivery note no.','رقم إشعار التسليم لدينا'],direct:['Delivered to the customer site','سُلّم في موقع العميل'],bill_linked:['Supplier bill','فاتورة المورد']});
const actField=f=>{const x=ACT_FIELDS[f];return x?actT(...x):f;};
const actStatus=(v,section)=>({draft:actT('Draft','مسودة'),lost:actT('Lost','خاسر'),planned:actT('Planned','مخطط'),submitted:actT('Waiting approval','بانتظار الاعتماد'),rejected:actT('Rejected','مرفوض'),rfq:actT('Sent for quotes','أُرسل لعروض الموردين'),ordered:actT('PO raised','صدر أمر الشراء'),loaded:actT('Loaded','محمّل'),transit:actT('In transit','في الطريق'),delivered:actT('Delivered','مسلّم'),pod:actT('POD received','استُلم إثبات التسليم'),review:section==='customerPos'||section==='customerTimesheets'?actT('Under review','قيد المراجعة'):section==='quotations'?actT('Submitted for review','قيد المراجعة'):actT('Draft (in review)','مسودة (قيد المراجعة)'),approved:actT('Approved','معتمد'),signed:actT('Signed','موقّع'),confirmed:actT('Confirmed','مؤكد'),cancelled:actT('Cancelled','ملغى')}[v]||v||'—');
function actChange(c,section){
  if(/^line_(added|removed)$/.test(c.f))return actT(`Line ${c.row} ${c.f==='line_added'?'added':'removed'}: `,`البند ${c.row} ${c.f==='line_added'?'أُضيف':'حُذف'}: `)+(c.to||c.from||'—');
  if(/^line_/.test(c.f))return actT(`Line ${c.row} · `,`البند ${c.row} · `)+`${actField(c.f)}: ${c.from===''||c.from==null?'—':c.from} → ${c.to===''||c.to==null?'—':c.to}`;
  if(c.f==='attachment_added')return actT('Original attached: ','أُرفق الأصل: ')+(c.to||'');
  if(c.f==='attachment_replaced')return actT('Original replaced: ','استُبدل الأصل: ')+`${c.from||'—'} → ${c.to||'—'}`;
  if(c.f==='attachment_removed')return actT('Original removed: ','أُزيل الأصل: ')+(c.from||'');
  if(c.f==='file_added'||c.f==='file_removed'){const s={timesheet:actT('Customer timesheet','تايم شيت العميل'),po:actT('Customer PO','أمر شراء العميل'),pdf:actT('Saved invoice PDF','نسخة الفاتورة PDF')}[c.slot];return (c.f==='file_added'?actT('File attached','أُرفق ملف'):actT('File removed','أُزيل ملف'))+(s?' ('+s+')':'')+': '+(c.to||c.from||'');}
  if(c.f==='sales_order_created')return actT('Sales order created: ','أُنشئ أمر البيع: ')+(c.to||'')+(c.total!=null?' ('+actMoney(c.total)+')':'');
  if(c.f==='driverId')return actField('driverId');
  if(c.f==='quote_price')return actT(`Line ${c.row} · price from ${c.supplier}: `,`البند ${c.row} · سعر ${c.supplier}: `)+`${c.from===''?'—':c.from} → ${c.to===''?'—':c.to}`;
  if(c.f==='quote_lead')return actT(`Delivery time from ${c.supplier}: `,`مدة التوريد من ${c.supplier}: `)+`${c.from||'—'} → ${c.to||'—'}`;
  if(c.f==='supplier_added'||c.f==='supplier_removed')return actField(c.f)+': '+(c.to||c.from||'');
  if(c.f==='invoice_created'||c.f==='invoice_linked')return actT('Invoice: ','الفاتورة: ')+(c.to||'')+(c.total!=null?' ('+actMoney(c.total)+')':'');
  if(c.f==='customer_po_created')return actT('Customer PO registered: ','سُجّل أمر شراء العميل: ')+(c.to||'')+(c.ref?' ('+c.ref+')':'');
  if(c.f==='sales_order_cancelled')return actT('Sales order cancelled: ','أُلغي أمر البيع: ')+(c.from||'');
  if(c.f==='regular'||c.f==='overtime')return actT(`${c.f==='overtime'?'Overtime':'Regular hours'} for ${c.row||'—'} on ${c.day}: ${actHours(c.from)} → ${actHours(c.to)}`,`${c.f==='overtime'?'الساعات الإضافية':'الساعات العادية'} للمعدة ${c.row||'—'} يوم ${c.day}: ${actHours(c.from)} ← ${actHours(c.to)}`);
  if(c.f==='row_added')return actT('Row added: ','أُضيف صف: ')+(c.to||'—');
  if(c.f==='row_removed')return actT('Row removed: ','حُذف صف: ')+(c.from||'—');
  if(c.f==='day_states'||c.f==='row_iqama')return actField(c.f)+(c.row?' · '+c.row:'');
  const v=x=>c.f==='status'?actStatus(x,section):x===''||x==null?'—':String(x);
  return `${actField(c.f)}${c.row?' · '+c.row:''}: ${v(c.from)} → ${v(c.to)}`;
}
function actTitle(e){
  const f=e.facts||{},who=e.byName||e.by;
  if(e.act==='print_requested')return actT(`Requested printing of the ${e.meta?.copy==='signed'?'signed ':''}document (the browser cannot confirm that it was printed)`,`طلب طباعة المستند${e.meta?.copy==='signed'?' الموقّع':''} (لا يستطيع المتصفح تأكيد الطباعة)`);
  if(e.act==='mail_prepared')return actT(`Prepared an email in the mail app to ${(e.meta?.to||[]).join(', ')||'—'} — sending is not confirmed`,`جهّز بريداً في تطبيق البريد إلى ${(e.meta?.to||[]).join('، ')||'—'} — الإرسال غير مؤكد`);
  if(e.v!==2)return null;
  const s=e.section;
  if(typeof recordSpecs!=='undefined'&&s&&(['customers','suppliers','salesActivities'].includes(s)||Object.values(recordSpecs).some(spec=>spec[0]===s))){
    const change=(e.changes||[]).find(c=>['approved','status','stage','active'].includes(c.f));
    if(change)return actChange(change,s);
    if(e.action==='Created')return actT('Created the record','أنشأ السجل');
    if(e.action==='Deleted')return actT('Deleted the record','حذف السجل');
    if(e.changes?.length)return actT('Updated the record','عدّل السجل')+' · '+e.changes.map(c=>actField(c.f)).join('، ');
  }
  if(s==='supplierTimesheets'){
    const tot=f.totalFrom!=null?actT(`; total ${actHours(f.totalFrom)} → ${actHours(f.totalTo)}`,`، وتغيّر الإجمالي من ${actHours(f.totalFrom)} إلى ${actHours(f.totalTo)}`):'';
    const hours=(e.changes||[]).filter(c=>c.f==='regular'||c.f==='overtime');
    switch(f.act){
      case 'created':return actT(`Created the timesheet (${f.rows} rows, ${actHours(f.total)})`,`أنشأ التايم شيت (${f.rows} صفوف، ${actHours(f.total)})`);
      case 'deleted':return actT('Deleted the timesheet','حذف التايم شيت');
      case 'approved':return actT('Approved the timesheet','اعتمد التايم شيت');
      case 'signed':return actT('Signed the timesheet (signed copy saved)','وقّع التايم شيت (حُفظت النسخة الموقّعة)');
      case 'signature_cancelled':return actT('Cancelled the signature','ألغى التوقيع')+(f.reason?': '+f.reason:'');
      case 'po_linked':return actT('Linked the purchase order','ربط أمر الشراء')+' '+((e.changes||[]).find(c=>c.f==='po')?.to||'');
      case 'po_unlinked':return actT('Unlinked the purchase order','فكّ ربط أمر الشراء');
      default:return (hours.length===1&&(e.changes||[]).length===1?actChange(hours[0]):actT('Edited the timesheet','عدّل التايم شيت')+(e.changes?.length?actT(` (${e.changes.length} changes)`,` (${e.changes.length} تعديلات)`):''))+tot;
    }
  }
  if(s==='invoices'){
    const pay=f.payments||[];
    const line=x=>x.type==='payment_changed'?actT(`Changed receipt ${x.voucher} from ${actMoney(x.from)} to ${actMoney(x.amount)}`,`عدّل سند القبض ${x.voucher} من ${actMoney(x.from)} إلى ${actMoney(x.amount)}`):x.type==='payment_reversed'?actT(`Reversed receipt ${x.voucher} of ${actMoney(x.amount)}`,`عكس سند القبض ${x.voucher} بمبلغ ${actMoney(x.amount)}`):actT(`Recorded receipt ${x.voucher} of ${actMoney(x.amount)}`,`سجّل سند القبض ${x.voucher} بمبلغ ${actMoney(x.amount)}`);
    const bal=f.before!=null?actT(`; balance ${actMoney(f.before)} → ${actMoney(f.after)}`,`، والمتبقي من ${actMoney(f.before)} إلى ${actMoney(f.after)}`):'';
    switch(f.act){
      case 'created':return actT(`Issued and posted the invoice (${actMoney(f.total)})`,`أصدر الفاتورة ورحّلها (${actMoney(f.total)})`);
      case 'payment':case 'paid':case 'payment_reversed':case 'payment_changed':return pay.map(line).join(actT('; ','، '))+bal;
      case 'credit_note':return (f.creditNotes||[]).map(c=>actT(`Credit note ${c.cn} (${actMoney(c.amount)}) linked`,`رُبط الإشعار الدائن ${c.cn} (${actMoney(c.amount)})`)).join('; ');
      case 'files':return (e.changes||[]).map(c=>actChange(c,s)).join(actT('; ','، '));
      case 'deleted':return actT('Deleted the invoice','حذف الفاتورة');
      default:return actT('Updated the invoice','عدّل الفاتورة')+(e.changes?.length?actT(` (${e.changes.length} changes)`,` (${e.changes.length} تعديلات)`):'');
    }
  }
  if(s==='items'){
    switch(f.act){
      case 'created':return actT('Created the product','أنشأ المنتج');
      case 'duplicated':return actT('Created as a copy of ','أنشأه نسخةً من ')+(f.copyOf||'');
      case 'archived':return actT('Archived the product','أرشف المنتج');
      case 'restored':return actT('Restored the product','استعاد المنتج');
      case 'deleted':return actT('Deleted the product','حذف المنتج');
      default:return actT('Edited the product','عدّل المنتج')+(e.changes?.length?actT(` (${e.changes.length} changes)`,` (${e.changes.length} تعديلات)`):'');
    }
  }
  if(s==='rfqs'){
    const ch=e.changes||[];
    switch(f.act){
      case 'created':return actT(`Created the request for quotes (${f.lines} lines)`,`أنشأ طلب عروض الموردين (${f.lines} بنود)`)+(f.so?actT(` for ${f.so}`,` لأمر البيع ${f.so}`):'');
      case 'supplier_added':case 'supplier_removed':return ch.map(c=>actChange(c,s)).join(actT('; ','، '));
      case 'prices':{const n=ch.filter(c=>c.f==='quote_price').length;return actT(`Saved supplier prices (${n} prices changed)`,`حفظ أسعار الموردين (تغيّر ${n} سعر)`);}
      case 'ordered':return actT('Purchase order(s) created: ','أُنشئت أوامر الشراء: ')+(f.po||'');
      case 'deleted':return actT('Deleted the request','حذف الطلب');
      default:return actT('Updated the request','عدّل الطلب');
    }
  }
  if(s==='poReceipts'){
    switch(f.act){
      case 'created':return actT(`Recorded the receipt against ${f.po} (quantity ${f.qty})`,`سجّل الاستلام مقابل ${f.po} (الكمية ${f.qty})`)+(f.direct?actT(', delivered to the customer site','، سُلّم في موقع العميل'):'');
      case 'deleted':return actT(`Deleted the receipt (${f.po}, quantity ${f.qty})`,`حذف الاستلام (${f.po}، الكمية ${f.qty})`);
      default:return actT('Edited the receipt','عدّل الاستلام');
    }
  }
  if(s==='customerTimesheets'){
    const ch=e.changes||[],n=ch.length?actT(` (${ch.length} changes)`,` (${ch.length} تعديلات)`):'';
    const qty=f.qtyFrom!=null?actT(`; quantity ${f.qtyFrom} → ${f.qtyTo}`,`، والكمية من ${f.qtyFrom} إلى ${f.qtyTo}`):'';
    switch(f.act){
      case 'created':return actT(`Created the customer timesheet (${f.rows} rows, quantity ${f.qty})`,`أنشأ تايم شيت العميل (${f.rows} صفوف، الكمية ${f.qty})`);
      case 'submitted':return actT('Submitted for review','أرسله للمراجعة');
      case 'approved':return actT('Approved the timesheet (customer acceptance)','اعتمد التايم شيت (قبول العميل)');
      case 'returned_to_draft':return actT('Returned to draft','أعاده إلى مسودة');
      case 'cancelled':return actT('Cancelled the timesheet','ألغى التايم شيت');
      case 'invoiced':return ch.map(c=>actChange(c,s)).join(actT('; ','، '));
      case 'deleted':return actT('Deleted the timesheet','حذف التايم شيت');
      default:return actT('Edited the timesheet','عدّل التايم شيت')+n+qty;
    }
  }
  if(s==='purchaseRequests'){
    const ch=e.changes||[],n=ch.length?actT(` (${ch.length} changes)`,` (${ch.length} تعديلات)`):'';
    const tot=f.totalFrom!=null?actT(`; estimate ${actMoney(f.totalFrom)} → ${actMoney(f.totalTo)}`,`، والتقدير من ${actMoney(f.totalFrom)} إلى ${actMoney(f.totalTo)}`):'';
    switch(f.act){
      case 'created':return actT(`Created the purchase request (${f.lines} lines, estimate ${actMoney(f.total)})`,`أنشأ طلب الشراء (${f.lines} بنود، تقدير ${actMoney(f.total)})`)+(f.submitted?actT(' and submitted it for approval',' وأرسله للاعتماد'):'');
      case 'submitted':return actT('Submitted for approval','أرسله للاعتماد')+(ch.length>1?n:'');
      case 'approved':return actT('Approved the request','اعتمد الطلب')+(f.by?actT(` (approver: ${f.by})`,` (المعتمد: ${f.by})`):'');
      case 'rejected':return actT('Rejected the request','رفض الطلب')+(f.reason?': '+f.reason:'');
      case 'cancelled':return actT('Cancelled the request','ألغى الطلب');
      case 'rfq':return actT('Sent for supplier quotes ','أرسله لعروض الموردين ')+(f.rfq||'');
      case 'po_raised':return actT('Purchase order raised: ','صدر أمر الشراء: ')+(f.po||'');
      case 'deleted':return actT('Deleted the request','حذف الطلب');
      default:return actT('Edited the request','عدّل الطلب')+n+tot;
    }
  }
  if(s==='deliveryNotes'){
    const ch=e.changes||[],n=ch.length?actT(` (${ch.length} changes)`,` (${ch.length} تعديلات)`):'',st=ch.find(c=>c.f==='status');
    const qty=f.qtyFrom!=null?actT(`; quantity ${f.qtyFrom} → ${f.qtyTo}`,`، والكمية من ${f.qtyFrom} إلى ${f.qtyTo}`):'';
    const who=ch.find(c=>c.f==='receivedBy')?.to;
    switch(f.act){
      case 'created':return actT(`Created the delivery note (${f.rows} lines, quantity ${f.qty})`,`أنشأ إشعار التسليم (${f.rows} بنود، الكمية ${f.qty})`);
      case 'delivered':return actT('Marked as delivered','سُجّل التسليم')+(st?actT(` (from ${actStatus(st.from,s)})`,` (من ${actStatus(st.from,s)})`):'');
      case 'pod':return actT('Proof of delivery received','استُلم إثبات التسليم')+(who?actT(` from ${who}`,` من ${who}`):'');
      case 'cancelled':return actT('Cancelled the delivery note','ألغى إشعار التسليم');
      case 'status':return actT('Delivery status: ','حالة التسليم: ')+`${actStatus(st?.from,s)} → ${actStatus(st?.to,s)}`;
      case 'invoiced':return ch.map(c=>actChange(c,s)).join(actT('; ','، '));
      case 'deleted':return actT('Deleted the delivery note','حذف إشعار التسليم');
      default:return actT('Edited the delivery note','عدّل إشعار التسليم')+n+qty;
    }
  }
  if(s==='quotations'){
    const tot=f.totalFrom!=null?actT(`; total ${actMoney(f.totalFrom)} → ${actMoney(f.totalTo)}`,`، والإجمالي من ${actMoney(f.totalFrom)} إلى ${actMoney(f.totalTo)}`):'';
    const ch=e.changes||[],n=ch.length?actT(` (${ch.length} changes)`,` (${ch.length} تعديلات)`):'',rv='RVS-'+String(f.revision||0).padStart(2,'0');
    const linked=ch.filter(c=>c.f==='customer_po_created'||c.f==='sales_order_created').map(c=>actChange(c,s));
    switch(f.act){
      case 'created':return actT(`Created the quotation (${f.lines} lines, ${actMoney(f.total)})`,`أنشأ عرض السعر (${f.lines} بنود، ${actMoney(f.total)})`);
      case 'submitted':return actT('Submitted the quotation for review','أرسل عرض السعر للمراجعة')+(f.revision?' · '+rv:'')+tot;
      case 'approved':return actT('Approved the quotation','اعتمد عرض السعر');
      case 'returned_to_draft':return actT('Returned the quotation to draft','أعاد عرض السعر إلى مسودة');
      case 'revised':return actT(`Saved as a new revision ${rv}`,`حُفظ كمراجعة جديدة ${rv}`)+n+tot;
      case 'customer_po':case 'sales_order':return linked.join(actT('; ','، '));
      case 'deleted':return actT('Deleted the quotation','حذف عرض السعر');
      default:return actT('Edited the quotation','عدّل عرض السعر')+n+tot;
    }
  }
  if(s==='customerPos'){
    const tot=f.totalFrom!=null?actT(`; total ${actMoney(f.totalFrom)} → ${actMoney(f.totalTo)}`,`، والإجمالي من ${actMoney(f.totalFrom)} إلى ${actMoney(f.totalTo)}`):'';
    const ch=e.changes||[],so=ch.filter(c=>c.f==='sales_order_created'||c.f==='sales_order_cancelled').map(c=>actChange(c,s));
    const n=ch.length?actT(` (${ch.length} changes)`,` (${ch.length} تعديلات)`):'';
    switch(f.act){
      case 'created':return actT(`Registered the customer PO (${f.lines} lines, ${actMoney(f.total)})`,`سجّل أمر شراء العميل (${f.lines} بنود، ${actMoney(f.total)})`)+(f.attachment?actT(' with the original attached',' مع إرفاق الأصل'):'');
      case 'submitted':return actT('Submitted the order for review','أرسل الأمر للمراجعة');
      case 'confirmed':return actT('Confirmed the order','أكّد الأمر');
      case 'returned_to_draft':return actT('Returned the order to draft','أعاد الأمر إلى مسودة');
      case 'cancelled':return actT('Cancelled the order','ألغى الأمر');
      case 'sales_order':case 'sales_order_cancelled':return so.join(actT('; ','، '));
      case 'attachment':return actChange(ch[0],s);
      case 'deleted':return actT('Deleted the order','حذف الأمر');
      default:return actT('Edited the order','عدّل الأمر')+n+tot+(f.revision?actT(` · revision ${f.revision}`,` · المراجعة ${f.revision}`):'');
    }
  }
  return null;
}
// Events of one record: server data events (by stable id), then document events (print, mail) from the server.
function actEvents(section,docId,ref){
  const audit=(S.audit||[]).filter(e=>!e.local);
  const own=audit.filter(e=>e.section===section&&String(e.docId)===String(docId));
  const earlier=audit.filter(e=>e.v!==2&&ref&&String(e.ref)===String(ref)&&(!e.section||e.section===section)).map(e=>({...e,legacy:true}));
  const docs=actUi.docs.get(section+'|'+docId)||[];
  const seen=new Set();
  return [...own,...earlier,...docs].filter(e=>{const k=e.id||JSON.stringify(e);if(seen.has(k))return false;seen.add(k);return true;})
    .sort((a,b)=>String(b.at).localeCompare(String(a.at))||String(b.id||'').localeCompare(String(a.id||'')));
}
const actType=e=>e.act||e.facts?.act||(e.legacy?'earlier':e.action==='Created'?'created':e.action==='Deleted'?'deleted':'updated');
const ACT_TYPES={created:['Created','إنشاء'],edited:['Edited','تعديل'],approved:['Approved','اعتماد'],signed:['Signed','توقيع'],signature_cancelled:['Signature cancelled','إلغاء التوقيع'],po_linked:['PO linked','ربط أمر شراء'],po_unlinked:['PO unlinked','فك الربط'],
  payment:['Receipt','تحصيل'],paid:['Fully paid','سداد كامل'],payment_reversed:['Receipt reversed','عكس تحصيل'],payment_changed:['Receipt changed','تعديل تحصيل'],credit_note:['Credit note','إشعار دائن'],duplicated:['Copy','نسخة'],archived:['Archived','أرشفة'],restored:['Restored','استعادة'],deleted:['Deleted','حذف'],
  print_requested:['Print requested','طلب طباعة'],files:['Files','الملفات'],submitted:['Submitted for review','إرسال للمراجعة'],confirmed:['Confirmed','تأكيد'],returned_to_draft:['Back to draft','إعادة إلى مسودة'],cancelled:['Cancelled','إلغاء'],sales_order:['Sales order','أمر بيع'],customer_po:['Customer PO','أمر شراء العميل'],revised:['New revision','مراجعة جديدة'],delivered:['Delivered','تسليم'],supplier_added:['Supplier invited','دعوة مورد'],supplier_removed:['Supplier removed','إزالة مورد'],prices:['Supplier prices','أسعار الموردين'],ordered:['Ordered','طلب شراء'],rejected:['Rejected','رفض'],rfq:['Sent for quotes','طلب عروض'],po_raised:['Purchase order','أمر شراء'],pod:['Proof of delivery','إثبات التسليم'],status:['Status','الحالة'],invoiced:['Invoiced','فوترة'],sales_order_cancelled:['Sales order cancelled','إلغاء أمر بيع'],attachment:['Original','الأصل'],mail_prepared:['Mail prepared','تجهيز بريد'],updated:['Updated','تحديث'],earlier:['Earlier entry','قيد سابق'],correspondence:['Correspondence','مراسلات']};
function actRows(section,docId,ref,rec){
  const key=section+'|'+docId,f=actUi.filters.get(key)||{},shown=actUi.shown.get(key)||ACT_PAGE;
  let list=actEvents(section,docId,ref);
  // The old correspondence flag on an invoice: only that the log changed; nothing is invented.
  for(const x of rec?.sentLog||[])list.push({at:x.at,by:x.by,legacy:true,correspondence:true,act:'correspondence'});
  list.sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  const all=list;
  list=list.filter(e=>(!f.type||actType(e)===f.type)&&(!f.user||(e.by||'')===f.user)&&(!f.from||String(actTime(e.at)).slice(0,10)>=f.from)&&(!f.to||String(actTime(e.at)).slice(0,10)<=f.to));
  return {all,list,shown};
}
// The operation's type and its result, said honestly: a save is recorded only after the server accepted it.
function actKind(e){
  const t=actType(e),label=actT(...(ACT_TYPES[t]||[t,t]));
  const result=e.correspondence?actT('result not documented','النتيجة غير موثقة'):e.legacy?actT('earlier entry','قيد سابق')
    :e.act==='print_requested'?actT('requested; printing not confirmed','طُلبت؛ الطباعة غير مؤكدة'):e.act==='mail_prepared'?actT('draft prepared in the mail app; sending not confirmed','جُهّز في تطبيق البريد؛ الإرسال غير مؤكد'):actT('saved','حُفظ');
  return label+' · '+result;
}
function actItem(e,key){
  const who=e.byName||String(e.by||'').replace(/\s*\(.*\)$/,'')||'—',user=String(e.by||'').match(/\(([^)]+)\)$/)?.[1]||(e.byName?e.by:'');
  const title=e.correspondence?actT('The correspondence log changed; the send result is not documented','تغيّر سجل المراسلات، نتيجة الإرسال غير موثقة'):actTitle(e)||[ERPText.text(e.action||''),e.detail||''].filter(Boolean).join(' · ');
  const id=e.id||'';
  const details=[...(e.changes||[]).map(c=>actChange(c,e.section)),...(e.meta&&e.act?[e.meta.to?.length?actT('To: ','إلى: ')+e.meta.to.join(', '):'',e.meta.cc?.length?actT('CC: ','نسخة: ')+e.meta.cc.join(', '):'',e.meta.subject?actT('Subject: ','الموضوع: ')+e.meta.subject:'',e.meta.attachment?actT('Attachment: ','المرفق: ')+e.meta.attachment:'',e.meta.version?actT('Document version: ','إصدار المستند: ')+e.meta.version:'',e.meta.copy?actT('Copy: ','النسخة: ')+(e.meta.copy==='signed'?actT('signed','موقّعة'):actT('normal','عادية')):''].filter(Boolean):[]),...(e.facts?.reason?[actT('Reason: ','السبب: ')+e.facts.reason]:[]),e.rev?actT('Revision ','الإصدار ')+e.rev:'',e.op?actT('Operation ','العملية ')+String(e.op).slice(0,8):''].filter(Boolean);
  const open=id&&actUi.open.has(id);
  return `<li data-event="${esc(id)}"><span class="so-avatar">${esc(soInitials(who))}</span><div><b>${esc(who)}</b>${user?` <small>@${esc(user)}</small>`:''} <small><bdi>${esc(actTime(e.at))}</bdi></small>${e.legacy?` <span class="so-pill so-grey">${esc(actT('Earlier entry','قيد سابق'))}</span>`:''}
    <div>${esc(title)}</div><small class="act-kind">${esc(actKind(e))}</small>${details.length&&id?`<button type="button" class="ghost act-more" onclick="actToggle('${esc(key)}','${esc(id)}')">${esc(open?actT('Hide details','إخفاء التفاصيل'):actT('View details','عرض التفاصيل'))}</button>${open?`<ul class="act-details">${details.map(x=>`<li><bdi>${esc(x)}</bdi></li>`).join('')}</ul>`:''}`:''}</div></li>`;
}
function actInner(section,docId,ref,rec){
  const key=section+'|'+docId,{all,list,shown}=actRows(section,docId,ref,rec),f=actUi.filters.get(key)||{};
  const types=[...new Set(all.map(actType))],users=[...new Set(all.map(e=>e.by).filter(Boolean))];
  const loading=actUi.loading.has(key)&&!actUi.docs.has(key);
  return `<div class="od-chatter-tabs"><span class="on">${esc(actT('Log','السجل'))} <span class="so-dd-n">${all.length}</span></span></div>
    <details class="act-filters" ${f.type||f.user||f.from||f.to?'open':''}><summary>${esc(actT('Filter','تصفية'))}</summary>
      <label>${esc(actT('Event','الحدث'))}<select onchange="actFilter('${esc(key)}','type',this.value)"><option value="">${esc(actT('All','الكل'))}</option>${types.map(t=>`<option value="${esc(t)}" ${f.type===t?'selected':''}>${esc(actT(...(ACT_TYPES[t]||[t,t])))}</option>`).join('')}</select></label>
      <label>${esc(actT('User','المستخدم'))}<select onchange="actFilter('${esc(key)}','user',this.value)"><option value="">${esc(actT('All','الكل'))}</option>${users.map(u=>`<option value="${esc(u)}" ${f.user===u?'selected':''}>${esc(u)}</option>`).join('')}</select></label>
      <label>${esc(actT('From','من'))}<input type="date" value="${esc(f.from||'')}" onchange="actFilter('${esc(key)}','from',this.value)"></label><label>${esc(actT('To','إلى'))}<input type="date" value="${esc(f.to||'')}" onchange="actFilter('${esc(key)}','to',this.value)"></label></details>
    <ol class="od-log">${list.slice(0,shown).map(e=>actItem(e,key)).join('')||`<li class="muted">${esc(loading?actT('Loading…','جارٍ التحميل…'):actT('No activity yet','لا يوجد نشاط بعد'))}</li>`}</ol>
    ${list.length>shown?`<button type="button" class="ghost act-load" onclick="actMore('${esc(key)}')">${esc(actT('Load more','تحميل المزيد'))} (${list.length-shown})</button>`:''}`;
}
const actRec=(section,docId)=>Array.isArray(S[section])?S[section].find(x=>String(x?.id)===String(docId)):null;
function actPanel(section,docId){
  const rec=actRec(section,docId),key=section+'|'+docId;
  if(!actUi.docs.has(key))setTimeout(()=>actFetch(section,docId),0);
  else setTimeout(()=>actRefresh(key),0);
  return `<aside class="od-chatter act-panel" data-act="${esc(key)}">${actInner(section,docId,rec?.no||rec?.code,rec)}</aside>`;
}
function actRefresh(key){
  const [section,docId]=key.split('|'),rec=actRec(section,docId);
  for(const el of document.querySelectorAll(`.act-panel[data-act="${CSS.escape(key)}"]`))el.innerHTML=actInner(section,docId,rec?.no||rec?.code,rec);
  const n=actRows(section,docId,rec?.no||rec?.code,rec).all.length;
  if(document.querySelector('.act-panel[data-act="'+CSS.escape(key)+'"]'))for(const el of document.querySelectorAll('[data-act-count]'))el.textContent=n;
  for(const el of document.querySelectorAll(`[data-act-corr="${CSS.escape(key)}"]`))el.innerHTML=actCorrInner(section,docId,rec);
}
async function actFetch(section,docId){
  const key=section+'|'+docId;if(actUi.loading.has(key))return;
  actUi.loading.add(key);
  try{
    if(!window.ERPCloud?.active){actUi.docs.set(key,[]);return;}
    const r=await fetch('/api/activity?'+new URLSearchParams({section,docId}),{headers:{'X-ERP':'1'},cache:'no-store'});
    const body=await r.json().catch(()=>({}));
    actUi.docs.set(key,r.ok?(body.events||[]).filter(e=>e.act):[]);
  }catch{actUi.docs.set(key,[]);}
  finally{actUi.loading.delete(key);actRefresh(key);}
}
// Correspondence tab: one source with the log (print and mail events, and the old flag as an undocumented change).
function actCorrInner(section,docId,rec){
  const key=section+'|'+docId,docs=(actUi.docs.get(key)||[]).filter(e=>e.act==='mail_prepared'||e.act==='print_requested').sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  const last=docs[0];
  const rows=docs.map(e=>`<tr><td><bdi>${esc(actTime(e.at))}</bdi></td><td>${esc(e.byName||e.by)} <small>@${esc(e.by)}</small></td><td>${esc(e.act==='mail_prepared'?actT('Mail draft prepared (not confirmed as sent)','جُهّز البريد (الإرسال غير مؤكد)'):actT('Print requested for posting','طُلبت الطباعة للإرسال'))}</td><td><bdi>${esc((e.meta?.to||[]).join(', ')||'—')}</bdi>${e.meta?.cc?.length?`<small>CC <bdi>${esc(e.meta.cc.join(', '))}</bdi></small>`:''}</td><td>${esc(e.meta?.subject||'—')}</td><td><bdi>${esc(e.meta?.attachment||'—')}</bdi> <small>${esc(e.meta?.copy==='signed'?actT('signed','موقّعة'):actT('normal','عادية'))}</small></td></tr>`).join('');
  const legacy=(rec?.sentLog||[]).map(x=>`<tr><td><bdi>${esc(actTime(x.at))}</bdi></td><td>${esc(x.by||'—')}</td><td colspan="4">${esc(actT('The correspondence log changed; the send result is not documented','تغيّر سجل المراسلات، نتيجة الإرسال غير موثقة'))}</td></tr>`).join('');
  return `<p class="muted">${esc(actT('Last status: ','آخر حالة: '))}<b>${esc(last?(last.act==='mail_prepared'?actT('Mail draft prepared','جُهّز البريد'):actT('Print requested','طُلبت الطباعة'))+' · '+actTime(last.at):actT('Nothing prepared yet','لم يُجهّز شيء بعد'))}</b>. ${esc(actT('Sending is done in your mail app; the system cannot confirm sending or delivery.','الإرسال يتم من تطبيق البريد، ولا يستطيع النظام تأكيد الإرسال أو التسليم.'))}</p>
    <table class="od-table"><thead><tr><th>${esc(actT('Time','الوقت'))}</th><th>${esc(actT('User','المستخدم'))}</th><th>${esc(actT('Attempt','المحاولة'))}</th><th>${esc(actT('To','إلى'))}</th><th>${esc(actT('Subject','الموضوع'))}</th><th>${esc(actT('Attachment','المرفق'))}</th></tr></thead><tbody>${rows+legacy||`<tr><td colspan="6" class="muted">${esc(actUi.loading.has(key)?actT('Loading…','جارٍ التحميل…'):'—')}</td></tr>`}</tbody></table>`;
}
function actCorrespondence(section,docId,rec){
  const key=section+'|'+docId;if(!actUi.docs.has(key))setTimeout(()=>actFetch(section,docId),0);
  return `<div class="act-corr" data-act-corr="${esc(key)}">${actCorrInner(section,docId,rec)}</div>`;
}
function actFilter(key,k,v){const f={...(actUi.filters.get(key)||{}),[k]:v};actUi.filters.set(key,f);actUi.shown.set(key,ACT_PAGE);actRefresh(key);}
function actMore(key){actUi.shown.set(key,(actUi.shown.get(key)||ACT_PAGE)+ACT_PAGE);actRefresh(key);}
function actToggle(key,id){actUi.open.has(id)?actUi.open.delete(id):actUi.open.add(id);actRefresh(key);}
// Print and mail events: the server stamps time and user; one attempt id per deliberate attempt.
async function actPost(section,docId,act,meta={}){
  const attempt=crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random().toString(16).slice(2);
  if(!window.ERPCloud?.active)return null;
  try{
    const r=await fetch('/api/activity',{method:'POST',headers:{'X-ERP':'1','Content-Type':'application/json'},body:JSON.stringify({section,docId,act,attempt,meta})});
    const body=await r.json().catch(()=>({}));
    if(r.ok&&body.event){const key=section+'|'+docId,list=actUi.docs.get(key)||[];if(!list.some(e=>e.id===body.event.id))list.push(body.event);actUi.docs.set(key,list);actRefresh(key);return body.event;}
  }catch{}
  return null;
}
// After each save the server returns its events; open panels update without redrawing the page.
if(typeof window.addEventListener==='function')window.addEventListener('erp-activity',e=>{for(const ev of e.detail||[])if(ev.section&&ev.docId&&document.querySelector(`[data-act="${CSS.escape(ev.section+'|'+ev.docId)}"],[data-act-corr="${CSS.escape(ev.section+'|'+ev.docId)}"]`))actRefresh(ev.section+'|'+ev.docId);});
// Unsaved edits also hold the menu: Save, Discard or Stay.
if(typeof go==='function'){const actGoBase=go;go=function(v,w){if(typeof avDirty!=='undefined'&&avDirty)return avGuard(()=>actGoBase(v,w));return actGoBase(v,w);};}
// Sections of the existing accounting records, so their windows show the server log.
if(typeof AV!=='undefined'){const map={inv:'invoices',cnl:'creditNotes',payin:'payments',payout:'payments',bill:'bills',je:'journal'};for(const [k,sec] of Object.entries(map))if(AV[k])AV[k].section=sec;}

// Keep the list position when the screen is redrawn right after returning from a record.
if(typeof render==='function'){const actRenderBase=render;render=function(){const out=actRenderBase.apply(this,arguments);if(typeof avApplyReturn==='function')avApplyReturn();return out;};}
