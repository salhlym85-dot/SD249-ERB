/* Files attached to invoices, vendor bills, sales orders and purchase orders: file types, limits and messages shared by the browser and the server.
   The server decides; the browser uses the same list to answer before anything is sent. */
(function(root,make){const api=make();if(typeof module==='object'&&module.exports)module.exports=api;else root.ERPFileRules=api;})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const MB=1024*1024,PART=MB;
const types=Object.freeze({
 '.pdf':'application/pdf','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png',
 '.doc':'application/msword','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 '.xls':'application/vnd.ms-excel','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
});
/* The documents whose files are kept outside the company data: the link in the file's record and its documents. */
const documents=Object.freeze({
 invAttachments:{link:'invId',parents:['invoices']},billAttachments:{link:'billId',parents:['bills','billDrafts']},
 soAttachments:{link:'soId',parents:['salesOrders']},poAttachments:{link:'poId',parents:['purchaseOrders']},
 payAttachments:{link:'payId',parents:['payments','paymentDrafts']}
});
const accept=Object.keys(types).join(',');
const defaults=Object.freeze({fileMB:25,files:20,totalMB:100});
// The highest values an administrator can set; larger files do not fit in the hosting's working memory.
const maximum=Object.freeze({fileMB:30,files:50,totalMB:300});
const limits=raw=>Object.fromEntries(Object.keys(defaults).map(k=>[k,Number.isInteger(raw?.[k])&&raw[k]>=1&&raw[k]<=maximum[k]?raw[k]:defaults[k]]));
const messages=Object.freeze({
 format:['This file format is not supported.','صيغة هذا الملف غير مدعومة.'],
 size:['File exceeds the maximum allowed size of {0} MB.','يتجاوز الملف الحد الأقصى المسموح وهو {0} ميجابايت.'],
 count:['Maximum {0} files can be uploaded at once.','يمكن رفع {0} ملفًا كحد أقصى في المرة الواحدة.'],
 total:['Total upload size exceeds the permitted limit.','يتجاوز الحجم الإجمالي للرفع الحد المسموح.'],
 duplicate:['This file is already attached to this invoice.','هذا الملف مرفق بهذه الفاتورة مسبقًا.'],
 name:['This file name cannot be used. Please rename the file.','لا يمكن استخدام اسم هذا الملف. يرجى إعادة تسميته.'],
 pdf:['Unable to open this PDF. Please upload a valid document.','تعذّر فتح ملف PDF. يرجى رفع مستند صالح.'],
 locked:['This PDF is password-protected. Please upload an unlocked copy.','ملف PDF محمي بكلمة مرور. يرجى رفع نسخة غير محمية.'],
 lockedOffice:['This document is password-protected. Please upload an unlocked copy.','المستند محمي بكلمة مرور. يرجى رفع نسخة غير محمية.'],
 office:['Unable to open this document. Please upload a valid Word or Excel file.','تعذّر فتح المستند. يرجى رفع ملف Word أو Excel صالح.'],
 image:['Unable to open this image. Please upload a valid JPG or PNG file.','تعذّر فتح الصورة. يرجى رفع ملف JPG أو PNG صالح.'],
 empty:['This file is empty.','هذا الملف فارغ.'],
 unsafe:['Upload blocked because the file failed security validation.','مُنع الرفع لأن الملف لم يجتز الفحص الأمني.'],
 interrupted:['Upload was interrupted. Please retry.','انقطع الرفع. يرجى إعادة المحاولة.'],
 network:['Connection lost. Your file was not successfully uploaded.','انقطع الاتصال. لم يُرفع ملفك.'],
 permission:['You do not have permission to upload attachments.','ليست لديك صلاحية رفع المرفقات.'],
 storage:['File could not be saved. Please try again later.','تعذّر حفظ الملف. يرجى المحاولة لاحقًا.'],
 session:['Your session has expired. Please sign in again.','انتهت جلستك. يرجى تسجيل الدخول مرة أخرى.'],
 invoice:['This invoice is no longer available.','هذه الفاتورة لم تعد متاحة.'],
 'duplicate:billAttachments':['This file is already attached to this vendor bill.','هذا الملف مرفق بفاتورة المورد هذه مسبقًا.'],
 'duplicate:soAttachments':['This file is already attached to this sales order.','هذا الملف مرفق بأمر البيع هذا مسبقًا.'],
 'duplicate:poAttachments':['This file is already attached to this purchase order.','هذا الملف مرفق بأمر الشراء هذا مسبقًا.'],
 'invoice:billAttachments':['This vendor bill is no longer available.','فاتورة المورد هذه لم تعد متاحة.'],
 'invoice:soAttachments':['This sales order is no longer available.','أمر البيع هذا لم يعد متاحًا.'],
 'invoice:poAttachments':['This purchase order is no longer available.','أمر الشراء هذا لم يعد متاحًا.'],
 'duplicate:payAttachments':['This file is already attached to this payment.','هذا الملف مرفق بهذه الدفعة مسبقًا.'],
 'invoice:payAttachments':['This payment is no longer available.','هذه الدفعة لم تعد متاحة.'],
 missing:['This file is not available. Please contact your administrator.','هذا الملف غير متاح. يرجى التواصل مع مسؤول النظام.']
});
const text=(code,n,lang='en',kind='')=>(messages[code+':'+kind]||messages[code]||messages.storage)[lang==='ar'?1:0].replace('{0}',n??'');
const extension=name=>{const at=String(name||'').lastIndexOf('.');return at>0?String(name).slice(at).toLowerCase():'';};
/* No paths, control characters or characters that disguise the real ending of a name. */
const cleanName=value=>String(value??'').normalize('NFC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g,'').replace(/[/\\:*?"<>|]/g,'_').replace(/\s+/g,' ').trim();
const shorten=name=>{const e=extension(name);return name.length>150?name.slice(0,150-e.length).trimEnd()+e:name;};
const dangerous=/\.(?:exe|com|scr|bat|cmd|ps1|vbs?|js|jse|wsf|hta|msi|jar|lnk|dll|sh|app|apk|php|html?|svg|docm|xlsm|dotm|xltm|xlam|xlsb|reg|cpl|pif)(?=\.|$)/i;
/* The code of the first problem with a name and size, or '' */
function problem(name,size,lim){
 const clean=cleanName(name),e=extension(clean);
 if(!Object.hasOwn(types,e))return 'format';
 if(!clean||clean.startsWith('.')||clean===e||dangerous.test(clean))return 'name';
 if(!size)return 'empty';
 if(size>lim.fileMB*MB)return 'size';
 return '';
}
const table=(()=>{const t=new Int32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c;}return t;})();
function crc32(...parts){let c=-1;for(const b of parts)for(let i=0;i<b.length;i++)c=table[(c^b[i])&255]^(c>>>8);return (c^-1)>>>0;}
return {crc32,MB,PART,types,documents,accept,defaults,maximum,limits,messages,text,extension,cleanName,shorten,problem};
});
