/* ---------- draft and proforma printing: never a tax invoice, nothing is posted ---------- */
// kind: 'so' = invoice draft from a sales order, 'direct' = direct invoice draft, 'bill' = vendor bill draft
// mode: 'draft' | 'proforma' (proforma applies to customer invoices only)
function dpParts(kind,r){
  const mapL=(arr,qtys)=>arr.filter(l=>!qtys||Number(qtys[l.id])>0).map(l=>({soLineId:l.id,itemId:l.itemId,desc:l.desc,descAr:l.descAr||'',unit:l.unit||'EA',qty:qtys?Number(qtys[l.id]):Number(l.qty),price:Number(l.price),cat:l.cat||'S'}));
  if(kind==='so'){
    const so=S.salesOrders.find(s=>s.id===r.soId); if(!so) throw new Error('Sales order not found');
    const lines=[...mapL(so.lines,r.qtys||{}),...invExtraLines(r.extraLines)]; if(!lines.length) throw new Error('Enter a quantity to invoice on at least one line');
    return {party:custById(so.customerId),buyer:true,lines,ref:so.no,payTerms:so.payTerms,supplierInvNo:''};
  }
  if(kind==='direct'){
    const lines=mapL(r.lines||[]); if(!lines.length) throw new Error('Add at least one line');
    return {party:custById(r.customerId),buyer:true,lines,ref:'',supplierInvNo:''};
  }
  let supplierId=r.supplierId, lines, ref='', payTerms='';
  if(r.direct){ lines=mapL(r.lines||[]); }
  else{
    const po=S.purchaseOrders.find(p=>p.id===r.poId); if(!po) throw new Error('Purchase order not found');
    supplierId=po.supplierId; ref=po.no; payTerms=po.payTerms; lines=mapL(po.lines,r.qtys||{});
  }
  if(!lines.length) throw new Error('Add at least one line');
  return {party:S.suppliers.find(s=>s.id===supplierId),buyer:false,lines,ref,payTerms,supplierInvNo:r.supplierInvNo||''};
}
/* ---------- invoice print layout: same design as the quotation and PO ---------- */
const BANK_DEFAULT={accName:'',accNo:'',bank:'',iban:''};
const INV_NOTE_EN='Note: After submission of Invoice if any errors, please inform within 7 days. Hence, error will not be considered. Kindly send payment confirmation to the company’s designated contact.';
const INV_NOTE_AR='يرجى إبلاغنا بأي خطأ خلال سبعة أيام من استلام الفاتورة وإرسال إشعار السداد إلى جهة الاتصال المعتمدة لدى الشركة.';
// Up to three company accounts: company.bank is Bank 1, company.banks holds Banks 2 and 3.
function bankSlots(){const c=S.company||{};return [c.bank,(c.banks||[])[0],(c.banks||[])[1]].map((b,i)=>({slot:String(i+1),...BANK_DEFAULT,...(b||{})})).filter(b=>b.bank||b.iban||b.accNo||b.accName);}
// The chosen account, else the default one set in Settings, else the first that is filled in.
function bankOf(slot){const all=bankSlots(),b=all.find(x=>x.slot===String(slot||''))||all.find(x=>x.slot===String(S.company?.defaultBank||'1'))||all[0];if(!b)return {...BANK_DEFAULT};const {slot:_,...out}=b;return out;}
// The seller details kept on a sales invoice: only the account that prints on it.
function invoiceSeller(slot){const {banks,defaultBank,...c}=S.company||{};return bankSlots().length?{...c,bank:bankOf(slot)}:{...c};}
// A document that froze its own account prints that one; live company details print the current default.
function docBank(seller){return seller&&seller.bank&&!('banks' in seller)&&!('defaultBank' in seller)?{...BANK_DEFAULT,...seller.bank}:bankOf();}
function bankSlotDefault(){const all=bankSlots(),d=String(S.company?.defaultBank||'1');return (all.find(x=>x.slot===d)||all[0])?.slot||'';}
// Shown on the invoice forms only when there is more than one account to choose from.
function bankSelectField(){
  const all=bankSlots();if(all.length<2)return '';
  const ar=document.documentElement?.lang==='ar',def=bankSlotDefault();
  return `<label>${ar?'الحساب البنكي في الفاتورة':'Bank account on invoice'}<select name="bankId">${all.map(b=>`<option value="${b.slot}"${b.slot===def?' selected':''}>${esc([b.bank||(ar?'بنك ':'Bank ')+b.slot,b.iban?'…'+b.iban.slice(-4):b.accNo].filter(Boolean).join(' · '))}</option>`).join('')}</select></label>`;
}
function invPartyCell(p){p=p||{};return `<div class="nm">${esc(p.name||'—')}</div>${p.nameAr?`<div dir="rtl" style="text-align:left">${esc(p.nameAr)}</div>`:''}${p.address?`<div>${esc(p.address).replace(/\n/g,'<br>')}</div>`:''}${p.city?`<div>${esc(p.city)}</div>`:''}${p.vatNo?`<div dir="ltr">${p.bilingual?'VAT | الرقم الضريبي':ERPText.text("VAT")} : ${esc(p.vatNo)}</div>`:''}`;}
function invSellerCell(c){c=c||{};const addr=`${c.street||''} ${c.city||''}${c.postal?'-'+c.postal:''}`.trim();return `<div class="nm">${esc(c.nameEn||'')}</div>${c.nameAr?`<div dir="rtl" style="text-align:left">${esc(c.nameAr)}</div>`:''}${c.crn?`<div>C.R : ${esc(c.crn)}</div>`:''}${c.vatNo?`<div>VAT : ${esc(c.vatNo)}</div>`:''}${addr?`<div>${esc(addr)}</div>`:''}${c.phone?`<div>${esc(c.phone)}</div>`:''}`;}
function invSellerCellCompact(c){c=c||{};return `<div class="nm">${esc(c.nameEn||'')}</div>${c.nameAr?`<div dir="rtl" style="text-align:left">${esc(c.nameAr)}</div>`:''}${c.vatNo?`<div>VAT : ${esc(c.vatNo)}</div>`:''}`;}
// o: {title,titleAr,wm,meta:[[label,html]],notice,party,partyLabel,seller,sellerLabel,rows,net,vat,total,retPct,ret,bank,note,sign,qr,footer,barText,docNo}
// Amount in words (SAR): English and Arabic
const _W1=['','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen'];
const _WT=['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
function _w3en(n){let s='';if(n>=100){s+=_W1[Math.floor(n/100)]+' Hundred';n%=100;if(n)s+=' and ';}if(n>=20){s+=_WT[Math.floor(n/10)];if(n%10)s+='-'+_W1[n%10];}else if(n>0)s+=_W1[n];return s;}
function _numEN(n){if(n===0)return 'Zero';const parts=[[1e9,'Billion'],[1e6,'Million'],[1e3,'Thousand'],[1,'']];let s='';parts.forEach(([v,nm])=>{const q=Math.floor(n/v);if(q){s+=(s?' ':'')+_w3en(q)+(nm?' '+nm:'');n-=q*v;}});return s;}
const _A1=['','واحد','اثنان','ثلاثة','أربعة','خمسة','ستة','سبعة','ثمانية','تسعة','عشرة','أحد عشر','اثنا عشر','ثلاثة عشر','أربعة عشر','خمسة عشر','ستة عشر','سبعة عشر','ثمانية عشر','تسعة عشر'];
const _AT=['','','عشرون','ثلاثون','أربعون','خمسون','ستون','سبعون','ثمانون','تسعون'];
const _AH=['','مائة','مائتان','ثلاثمائة','أربعمائة','خمسمائة','ستمائة','سبعمائة','ثمانمائة','تسعمائة'];
function _w3ar(n){const p=[];const h=Math.floor(n/100);if(h)p.push(_AH[h]);const r=n%100;if(r){if(r<20)p.push(_A1[r]);else{const t=Math.floor(r/10),u=r%10;p.push(u?_A1[u]+' و'+_AT[t]:_AT[t]);}}return p.join(' و');}
function _numAR(n){if(n===0)return 'صفر';const big=[[1e9,'مليار','ملياران','مليارات'],[1e6,'مليون','مليونان','ملايين'],[1e3,'ألف','ألفان','آلاف']];const p=[];big.forEach(([v,one,two,many])=>{const q=Math.floor(n/v);if(q){if(q===1)p.push(one);else if(q===2)p.push(two);else{const r=q%100,count=_w3ar(q);
      // 3–10 take the plural, 11–99 the singular with tanween (ألفًا), whole hundreds the bare singular (مائتا ألف).
      p.push((r===0?count.replace(/مائتان$/,'مائتا'):count)+' '+(r>=3&&r<=10?many:r>=11?one+'ًا':one));}n-=q*v;}});if(n>0)p.push(_w3ar(n));return p.join(' و');}
function amountWordsEN(amt){const c=Math.round(amt*100),riyal=Math.floor(c/100),h=c%100;return _numEN(riyal)+' Saudi Riyals'+(h?' and '+_numEN(h)+' Halalas':'')+' Only';}
// Directly before the counted noun the final nun of a dual is dropped: مائتا ريال, ألفا ريال.
const _idafaAR=w=>w.replace(/مائتان$/,'مائتا').replace(/(ألف|مليون|مليار)ان$/,'$1ا');
function amountWordsAR(amt){const c=Math.round(amt*100),riyal=Math.floor(c/100),h=c%100;return _idafaAR(_numAR(riyal))+' ريال سعودي'+(h?' و'+_numAR(h)+' هللة':'')+' فقط لا غير';}
/* Saudi Riyal symbol as an inline vector: prints identically on every device and takes the surrounding text colour */
const SR=("<svg class=\"sr\" style=\"height:.82em;width:auto;vertical-align:-.1em;fill:currentColor\" viewBox=\"110 -1474 1335 1490\" xmlns=\"http://www.w3.org/2000/svg\"><path transform=\"scale(1,-1)\" d=\"M110 97Q115 142 126.5 184.5Q138 227 156 267L582 358V1343Q614 1384 654.0 1417.0Q694 1450 737 1474V414Q737 402 733.5 391.0Q730 380 723 370L643 249Q628 227 605.0 212.0Q582 197 554 191ZM894 -16Q900 29 911.0 72.0Q922 115 940 155L1445 261Q1439 216 1427.5 173.5Q1416 131 1399 93ZM184 475Q189 520 201.0 562.5Q213 605 231 645L1445 903Q1439 858 1427.5 815.5Q1416 773 1399 732ZM894 306V1265Q927 1306 966.5 1339.0Q1006 1372 1051 1397V499L1445 583Q1439 538 1427.5 495.0Q1416 452 1399 412Z\"/></svg>"+ERPText.markupLabel("&nbsp;"));
function invPrintHtml(o){
  const bl=(en,ar)=>o.bilingual?`${en} | ${ar}`:en;
  let n=0; const sec=t=>o.noSections?'':`<div class="sec">${++n}. ${t}</div>`;
  const rows=o.rows.map((l,i)=>`<tr><td class="c">${i+1}</td><td>${l.descAr?`<span dir="auto">${esc(l.descAr)}</span><br>`:''}${esc(l.desc)}</td><td class="c" dir="auto">${esc(commercialUnitLabel(l.unit))}</td><td class="c">${l.qty}</td><td class="r">${SR}${fmt(l.price)}</td><td class="r">${SR}${fmt(l.net)}</td><td class="c">${(CATRATE[l.cat]*100).toFixed(0)}%</td><td class="r">${SR}${fmt(l.vat)}</td><td class="r">${SR}${fmt(r2(l.net+l.vat))}</td></tr>`).join('');
  const vp=Math.round(vatRate()*10000)/100;
  const qr=o.qr?`${sec('ELECTRONIC TAX DOCUMENT')}<div class="qrbox">${invoiceQrSvg(o.qr.text,120)}</div>`:'';
  const cs=o.qr?'4':'8';
  const qrCell=o.qr?`<td colspan="4" rowspan="3" class="qrcell">${qr}</td>`:'';
  const tot=`<tr class="tot">${qrCell}<td colspan="${cs}" class="r">Subtotal (excl. VAT) | الإجمالي قبل الضريبة</td><td class="r">${SR}${fmt(o.net)}</td></tr>
    <tr><td colspan="${cs}" class="r">${ERPText.markupLabel("VAT")} ${vp}% | ضريبة القيمة المضافة</td><td class="r">${SR}${fmt(o.vat)}</td></tr>
    <tr class="tot"><td colspan="${cs}" class="r">Total (incl. VAT) | الإجمالي شامل الضريبة</td><td class="r">${SR}${fmt(o.total)}</td></tr>
    ${o.ret?`<tr><td colspan="${cs}" class="r">Less retention ${o.retPct}% | المبلغ المحتجز</td><td class="r">${SR}${fmt(o.ret)}</td></tr><tr class="tot"><td colspan="${cs}" class="r">Net payable | الصافي المستحق</td><td class="r">${SR}${fmt(r2(o.total-o.ret))}</td></tr>`:''}${o.paid!=null?`<tr><td colspan="${cs}" class="r">Paid | المدفوع</td><td class="r">${SR}${fmt(o.paid)}</td></tr><tr class="tot"><td colspan="${cs}" class="r">Amount due | المبلغ المستحق</td><td class="r">${SR}${fmt(r2(o.total-o.paid))}</td></tr>`:''}`;
  const meta=o.meta.map(([k,v])=>`<tr><td class="lab">${k}</td><td>${v}</td></tr>`).join('');
  const notice=o.notice?`<div class="cond">${o.notice}</div>`:'';
  const sellerBase=o.hideSeller?'':(o.sellerCompact?invSellerCellCompact(o.seller):invSellerCell(o.seller));
  const sellerHtml=o.metaInSeller?`${sellerBase}<table class="sellermeta">${meta}</table>`:sellerBase;
  const parties=`${sec('PARTIES TO THE INVOICE')}<table class="party"><tr><th>${o.partyLabel}</th><th>${o.sellerLabel}</th></tr><tr><td>${invPartyCell(o.party)}</td><td>${sellerHtml}</td></tr></table>`;
  const payable=(o.total||0)-(o.ret||0);
  const wordsRow=o.words?`<tr class="words"><td colspan="9"><b>Amount in words:</b> ${esc(amountWordsEN(payable))}<br><span dir="rtl"><b>المبلغ بالكلمات:</b> ${esc(amountWordsAR(payable))}</span></td></tr>`:'';
  const items=`${sec('ITEMS &amp; AMOUNTS')}<table class="tbl items"><thead><tr><th class="c">#</th><th>DESCRIPTION | الوصف</th><th class="c">${bl('UOM','الوحدة')}</th><th class="c">${bl('QTY','الكمية')}</th><th class="r">${bl('UNIT PRICE','سعر الوحدة')}</th><th class="r">${bl('AMOUNT','المبلغ')}</th><th class="c">${bl('VAT %','نسبة الضريبة')}</th><th class="r">${bl('VAT','قيمة الضريبة')}</th><th class="r">${bl('TOTAL','الإجمالي')}</th></tr></thead><tbody>${rows}${tot}${wordsRow}</tbody></table>`;
  const b=docBank(o.seller);
  const bank=o.bank&&Object.values(b).some(Boolean)?`${sec('PAYMENT &amp; BANK DETAILS')}<table class="tbl"><thead><tr><th>${bl('ACCOUNT NAME','اسم الحساب')}</th><th>${bl('ACCOUNT NUMBER','رقم الحساب')}</th><th>${bl('BANK NAME','اسم البنك')}</th><th>${bl('IBAN','رقم الآيبان')}</th></tr></thead><tbody><tr><td>${esc(b.accName)}</td><td>${esc(b.accNo)}</td><td>${esc(b.bank)}</td><td>${esc(b.iban)}</td></tr></tbody></table>`:'';
  const notes=o.note?`${sec('NOTES')}<table class="notes${o.compactNote?' sm':''}"><tr><td>${esc(INV_NOTE_EN)}</td><td dir="rtl">${esc(INV_NOTE_AR)}</td></tr></table>`:'';
  const sign=o.sign?(o.signStamp?`<div class="sigstamp"><div class="sb"><div class="t">${bl('Authorized Signature','التوقيع المعتمد')}</div><div class="row"><div class="sigl"></div><div class="stp">${bl('Company stamp','ختم الشركة')}</div></div></div><div class="sb"><div class="t">${bl('Receiver Signature','توقيع المستلم')}</div><div class="row"><div class="sigl"></div><div class="stp">${bl('Receiver stamp','ختم المستلم')}</div></div></div></div>`:`<div class="sig"><span>Authorized Signature: ______________________</span><span>Receiver Signature: ______________________</span></div>`):'';
  return (/INVOICE|CREDIT/i.test(o.title||'')?String:sumouSheet)(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(o.docNo||o.title)}</title><style>
  @page{size:A4 portrait;margin:12mm 12mm 18mm;
    @bottom-center{content:"Page " counter(page) " of " counter(pages)${o.bilingual?' " | صفحة " counter(page) " من " counter(pages)':''} "\\A ${o.footer}";white-space:pre;text-align:center;font-size:8.5px;line-height:1.5;color:#657383;font-family:Calibri,Carlito,Arial,sans-serif}}
  *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{font-family:Calibri,Carlito,Arial,sans-serif;color:#263442;font-size:12px;margin:0;padding:0 6px}
  .bar{display:flex;gap:12px;align-items:center;margin:8px 0;padding:8px 10px;background:#f2f5f8;border-radius:6px;font-size:12px;color:#5b6876}
  .bar button{padding:6px 14px;background:#173B63;color:#fff;border:0;border-radius:4px;cursor:pointer}
  .lh{width:100%;display:block} .rule{height:3px;background:#173B63;margin-top:6px}
  .ptitle{text-align:right;font-size:26px;font-weight:bold;color:#173B63;letter-spacing:.4px;margin-top:12px}
  .ptitle-ar{text-align:right;font-size:14px;color:#173B63;margin-top:-2px}
  table{border-collapse:collapse;width:100%}
  .sr{height:.82em;width:auto;vertical-align:-.1em;fill:currentColor}
  table.sellermeta{margin-top:8px} table.sellermeta td{border:1px solid #DCE5EE;padding:4px 6px;font-size:11px;vertical-align:middle}
  table.sellermeta td.lab{width:60%;white-space:nowrap;font-size:10px}
  table.meta{margin-top:8px} table.meta td{border:1px solid #DCE5EE;padding:5px 8px;font-size:11.5px;vertical-align:middle;width:50%}
  table.tbl.items th{white-space:nowrap;font-size:9.5px;padding:6px 2px} table.tbl.items th:not(:nth-child(2)){width:1%} table.tbl.items th:nth-child(2){min-width:92px} table.tbl.items td{padding-left:3px;padding-right:4px}
  td.lab{background:#EEF2F6;color:#173B63;font-weight:bold;font-size:10.5px;letter-spacing:.4px}
  .sec{background:#173B63;color:#fff;font-weight:bold;font-size:12px;letter-spacing:.4px;padding:6px 10px;margin-top:16px;break-after:avoid}
  table.party th{background:#DCE5EE;color:#173B63;font-size:11px;text-align:left;padding:6px 8px;border:1px solid #DCE5EE;width:50%}
  table.party td{border:1px solid #DCE5EE;padding:7px 9px;vertical-align:top;font-size:11.5px;line-height:1.45}
  .nm{font-weight:bold;color:#173B63;font-size:12.5px}
  table.tbl th{background:#DCE5EE;color:#173B63;font-size:11px;padding:6px;border:1px solid #DCE5EE}
  table.tbl td{padding:6px;border-bottom:1px solid #DCE5EE;vertical-align:middle;font-size:11.5px}
  table.tbl tbody tr:nth-child(even) td{background:#F8FAFC}
  table.tbl tbody tr.tot td{font-weight:bold;color:#173B63;border-top:2px solid #173B63;font-size:12.5px}
  thead{display:table-header-group} tr{break-inside:avoid}
  .c{text-align:center} .r{text-align:right;white-space:nowrap}
  .cond{border-left:3px solid #f39a1e;background:#fff8ec;padding:8px 11px;margin-top:10px;font-size:11.5px}
  table.notes td{border:1px solid #DCE5EE;padding:7px 9px;font-size:11px;line-height:1.5;vertical-align:top;width:50%}
  table.notes.sm td{padding:3px 5px;font-size:7.5px;line-height:1.3}
  tr.words td{border:1px solid #DCE5EE;padding:6px 8px;font-size:10.5px;line-height:1.5;color:#173B63;background:#F4F7FB}
  .sig{display:flex;justify-content:space-between;margin-top:34px;font-size:11.5px}
  .sigstamp{display:flex;gap:14px;margin-top:18px;break-inside:avoid}
  .sigstamp .sb{flex:1;border:1px solid #DCE5EE;padding:8px 10px;min-height:104px;display:flex;flex-direction:column;font-size:11px;color:#173B63}
  .sigstamp .t{font-weight:bold;letter-spacing:.3px}
  .sigstamp .row{display:flex;gap:12px;flex:1;align-items:flex-end;margin-top:6px}
  .sigstamp .sigl{flex:1;border-bottom:1px solid #173B63;height:58px}
  .sigstamp .stp{width:120px;height:82px;border:1px dashed #9AAABF;color:#8A97A8;font-size:9px;display:flex;align-items:center;justify-content:center;text-align:center}
  .qrbox{display:flex;gap:14px;align-items:center;border:1px solid #DCE5EE;padding:8px}
  td.qrcell{border:1px solid #DCE5EE;padding:6px 8px;vertical-align:top;text-align:left;width:40%}
  td.qrcell .qrbox{border:none;padding:0;gap:10px}
  .small{font-size:10.5px;color:#5b6876;line-height:1.5}
  .wm{position:fixed;top:38%;left:0;right:0;text-align:center;font-size:96px;font-weight:bold;letter-spacing:8px;color:rgba(160,160,160,.2);transform:rotate(-28deg);pointer-events:none}
  @media print{.noprint{display:none!important}}
  </style></head><body>
  ${o.wm?`<div class="wm">${o.wm}</div>`:''}
  <div class="noprint bar"><span>${o.barText||''}</span><button onclick="window.print()">${ERPText.markupLabel("Print / Save as PDF")}</button></div>
  <img class="lh" src="${LETTERHEAD}" alt="${ERPText.markupLabel("Company letterhead")}">
  <div class="rule"></div>
  <div class="ptitle">${o.title}</div>
  ${o.titleAr?`<div class="ptitle-ar" dir="rtl">${o.titleAr}</div>`:''}
  ${o.metaInSeller?'':`<table class="meta">${meta}</table>`}
  ${notice}
  ${parties}
  ${items}
  ${bank}
  ${notes}
  ${sign}
  </body></html>`);
}
// Draft or proforma (customer invoices) and draft vendor bills; nothing is posted and no tax invoice is created
function dpHtml(kind,r,mode){
  const P=dpParts(kind,r), bill=!P.buyer, proforma=mode==='proforma'&&!bill;
  const co=S.company||{}, party=P.party||{};
  const c=calcLines(P.lines);
  const retPct=bill?0:Math.min(100,Math.max(0,Number(r.retPct)||0));
  const ret=r2(c.total*retPct/100);
  const payment=commercialPaymentLabel(P.payTerms);
  const due=(commercialPaymentKey(P.payTerms)||Number(party.terms))?wfDue(r.date||today(),P.payTerms,party.terms):'';
  const meta=[
    ['REFERENCE | المرجع', r.no?esc(r.no):'Not saved yet'],
    ['DATE | التاريخ', qtDMY(r.date)],
    ...(P.ref?[[bill?'PURCHASE ORDER | أمر الشراء':'SALES ORDER | أمر البيع', esc(P.ref)]]:[]),
    ...(bill&&P.supplierInvNo?[['SUPPLIER INVOICE NO. | رقم فاتورة المورد', esc(P.supplierInvNo)]]:[]),
    ...(payment?[['PAYMENT TERMS | شروط الدفع',esc(payment)]]:[]),
    ...(due?[['PAYMENT DUE | تاريخ الاستحقاق', qtDMY(due)]]:[]),
    ...(r.note?[['NOTE | ملاحظة', esc(r.note)]]:[]),
  ];
  const title=bill?'DRAFT VENDOR BILL':proforma?'PROFORMA INVOICE':'DRAFT INVOICE';
  const titleAr=bill?'مسودة فاتورة مورد':proforma?'فاتورة مبدئية':'مسودة فاتورة';
  const notice=bill?'DRAFT: not posted. No payable, input VAT or ledger entry has been recorded. | مسودة: لم تُرحَّل، ولم تُسجَّل ذمم دائنة أو ضريبة مدخلات.'
    :proforma?'PROFORMA INVOICE: for information and payment planning only. It is not a tax invoice, does not post to the ledger and does not create a VAT liability. A tax invoice will be issued on delivery. | فاتورة مبدئية لأغراض المعلومات وتخطيط الدفع فقط، وليست فاتورة ضريبية ولا تُرحَّل إلى الدفاتر.'
    :'DRAFT: not a tax invoice. Not posted to the ledger and not reported to ZATCA. | مسودة: ليست فاتورة ضريبية، ولم تُرحَّل إلى الدفاتر، ولم تُرسل إلى هيئة الزكاة والضريبة والجمارك.';
  // A customer invoice draft or proforma prints like the final invoice, on the invoice letterhead, marked as not a tax invoice.
  if(!bill&&window.SumouInvoicePrint?.ownSeller(co)){
    const [noticeEn,noticeAr]=notice.split(' | ');
    return window.SumouInvoicePrint.html(window.SumouInvoicePrint.adapt({
      draft:{titleEn:title,titleAr,noticeEn,noticeAr,watermark:proforma?'PROFORMA':'DRAFT'},
      no:r.no||'Not saved yet', date:r.date||today(), due, cpoNo:r.custPoNo, cpoDate:r.custPoDate, subtype:'standard',
      soId:r.soId, customerId:party.id, seller:bill?{...co}:invoiceSeller(r.bankId), lines:c.rows, net:c.net, vat:c.vat, total:c.total, ret, qr:null}));
  }
  return invPrintHtml({
    title, titleAr, wm: proforma?'PROFORMA':'DRAFT', meta, notice,
    party:{...party,bilingual:true}, partyLabel: bill?'SUPPLIER / VENDOR | المورد':'BILL TO · CUSTOMER | العميل', seller: bill?co:invoiceSeller(r.bankId), sellerLabel: bill?'BILL DETAILS | تفاصيل الفاتورة':'INVOICE DETAILS | تفاصيل الفاتورة',
    bilingual:true, hideSeller:true, noSections:true, metaInSeller:true, sellerCompact:true, words:true,
    rows: c.rows, net: c.net, vat: c.vat, total: c.total, retPct, ret,
    bank: !bill, note: !bill, sign: !bill, signStamp: !bill, compactNote: !bill, qr: null,
    footer: bill?'This is a draft vendor bill. It is not posted to the ledger.':proforma?'This is a proforma invoice. It is not a tax invoice and is not posted.':'This is a draft invoice. It is not a tax invoice and is not posted.',
    barText: bill?'Draft vendor bill. Print or save as PDF.':'Draft or proforma invoice. Print or save as PDF.',
    docNo: r.no||title
  });
}
// Tax invoice (posted), with its ZATCA QR, UUID, ICV and hash
function taxInvHtml(d){
  if(d?.localFiscalTestOnly)throw Error('Fiscal test documents cannot be delivered.');
  const model=window.SumouInvoicePrint?.adapt(d);
  if(model)return window.SumouInvoicePrint.html(model);
  // Mixed and service invoices of a company other than Sumou retain the existing unit-aware layout.
  const simplified=d.subtype!=='standard', b=d.buyer||{};
  const meta=[
    ['INVOICE NO. | رقم الفاتورة', `<b>${esc(d.irn)}</b>`],
    ['ISSUE DATE | تاريخ الإصدار', `${qtDMY(d.issueDate)} ${esc(d.issueTime||'')}`],
    ...(d.due?[['DUE DATE | تاريخ الاستحقاق', qtDMY(d.due)]]:[]),
    ...(d.soNo?[['SALES ORDER | أمر البيع', esc(d.soNo)]]:[]),
    // The customer's PO number, entered on the invoice (owner, 26 Dec 2026), and its date when given.
    ...(d.cpoNo?[['CUSTOMER PO | أمر شراء العميل', esc(d.cpoNo)+(d.cpoDate?' · '+qtDMY(d.cpoDate):'')]]:[]),
  ];
  const party=simplified?{name:'Customer (simplified tax invoice)'}:{name:b.name,nameAr:b.nameAr,vatNo:b.vat,bilingual:true};
  return invPrintHtml({
    title: simplified?'SIMPLIFIED TAX INVOICE':'TAX INVOICE', titleAr: simplified?'فاتورة ضريبية مبسطة':'فاتورة ضريبية',
    wm:'', meta, notice:'',
    party, partyLabel:'BILL TO · CUSTOMER | العميل', seller: d.seller||S.company||{}, sellerLabel:'INVOICE DETAILS | تفاصيل الفاتورة', bilingual:true, hideSeller:true, noSections:true,
    rows: d.lines, net: d.net, vat: d.vat, total: d.total, retPct: d.retPct, ret: d.ret||0,
    bank: true, note: true, sign: true, signStamp: true, compactNote: true, words: true, metaInSeller: true, sellerCompact: true,
    qr: d.qr?{text:d.qr, uuid:d.uuid, icv:d.icv, hash:d.hash}:null,
    footer:'This is a system generated invoice. | هذه فاتورة صادرة إلكترونياً من النظام.', barText:'Tax invoice. Print or save as PDF.', docNo: d.irn
  });
}
function dpOpen(html,preview=false){
  if(preview)return showErpDocument(html);
  const w=window.open('','_blank'); if(!w){toast('Pop-up blocked – allow pop-ups to print',true);return;}
  w.document.write(html); w.document.close();
}
// printDraftDoc: prints a saved draft (invoice draft from a sales order, direct invoice draft, or vendor bill draft)
function printDraftDoc(kind,id,mode,preview=false){
  try{
    const list=kind==='so'?invDrafts():kind==='direct'?directInvDrafts():billDrafts();
    const r=list.find(x=>x.id===id); if(!r) throw new Error('Draft not found');
    dpOpen(dpHtml(kind,r,mode),preview);
  }catch(err){toast(err.message,true);}
}
/* ---- extra lines on the invoice form ---- */
const invExT=(en,ar)=>ERPText.language==='ar'?ar:en;
function invExtraRow(l={}){
  const so=S.salesOrders.find(s=>s.id===draft.so),account=l.account||so?.lines.find(x=>x.account)?.account||'';
  const f=(label,control)=>`<label><small>${esc(label)}</small>${control}</label>`;
  return `<div class="inv-extra" data-inv-extra>
    ${f(invExT('Description','الوصف'),`<input data-x="desc" value="${esc(l.desc||'')}" placeholder="${esc(invExT('e.g. overtime, fuel, transport','مثال: ساعات إضافية، وقود، نقل'))}">`)}
    ${f(invExT('Description (Arabic, optional)','الوصف بالعربية (اختياري)'),`<input data-x="descAr" dir="auto" value="${esc(l.descAr||'')}">`)}
    ${f(invExT('Unit','الوحدة'),`<input data-x="unit" value="${esc(l.unit||'EA')}">`)}
    ${f(invExT('Quantity','الكمية'),`<input data-x="qty" type="number" min="0" step="any" value="${esc(l.qty??1)}">`)}
    ${f(invExT('Price excl. VAT','السعر قبل الضريبة'),`<input data-x="price" type="number" min="0" step="any" value="${esc(l.price??'')}">`)}
    ${f(invExT('VAT','الضريبة'),`<select data-x="cat" onchange="this.closest('[data-inv-extra]').querySelector('[data-x=reason]').closest('label').hidden=this.value==='S'">${['S','Z','E','O'].map(c=>`<option value="${c}" ${c===(l.cat||'S')?'selected':''}>${c==='S'?'S · '+Math.round(vatRate()*100)+'%':c==='Z'?'Z · 0%':c}</option>`).join('')}</select>`)}
    ${f(invExT('Income account','حساب الإيراد'),`<select data-x="account"><option value="">${esc(invExT('Choose…','اختر…'))}</option>${S.coa.filter(a=>a.type==='revenue'&&a.active!==false).map(a=>`<option value="${esc(a.code)}" ${String(a.code)===String(account)?'selected':''}>${esc(a.code+' · '+a.name)}</option>`).join('')}</select>`)}
    ${f(invExT('VAT exemption reason','سبب الإعفاء'),`<input data-x="reason" value="${esc(l.reason||'')}" placeholder="VATEX-SA-…">`).replace('<label>',(l.cat||'S')==='S'?'<label hidden>':'<label>')}
    <button type="button" class="ghost" onclick="this.closest('[data-inv-extra]').remove()">${esc(invExT('Remove','إزالة'))}</button></div>`;
}
function invExtraAdd(form,l){form.querySelector('[data-inv-extras]')?.insertAdjacentHTML('beforeend',invExtraRow(l));}
// A row left completely empty is ignored.
function invExtraRead(form){
  return [...form.querySelectorAll('[data-inv-extra]')].map(r=>Object.fromEntries([...r.querySelectorAll('[data-x]')].map(i=>[i.dataset.x,i.value]))).filter(l=>l.desc.trim()||Number(l.price));
}
const invExtraBox=()=>`<h3>${esc(invExT('Extra lines (optional)','بنود إضافية (اختياري)'))}</h3><p class="muted">${esc(invExT('For charges that are not on the sales order. They can be changed until the invoice is issued; after that a credit note is needed.','للرسوم غير الموجودة في أمر البيع. يمكن تعديلها حتى إصدار الفاتورة، وبعد ذلك يلزم إشعار دائن.'))}</p>
  <div data-inv-extras></div><button type="button" class="ghost" data-inv-extra-add onclick="invExtraAdd(this.form,{})">+ ${esc(invExT('Add extra line','إضافة بند'))}</button>`;
function vInv(){
  const t=today(), open=showing('inv');
  const openSO=S.salesOrders.filter(soHasOpen);
  const soOpts=`<option value="">${ERPText.markupLabel("Select…")}</option>`+openSO.map(s=>`<option value="${s.id}" ${draft.so===s.id?'selected':''}>${s.no} · ${esc(custName(s.customerId))} · PO ${esc(s.cpoNo)}</option>`).join('');
  const so=S.salesOrders.find(s=>s.id===draft.so&&soHasOpen(s));
  const soBody=so?`<form onsubmit="return saveInv(event)">
      <input type="hidden" name="soId" value="${so.id}">
      <div class="grid">
        <label>${ERPText.markupLabel("Invoice date")}<input type="date" name="date" value="${t}" required></label>
        <label>${ERPText.markupLabel("Retention % withheld by client")}<input type="number" name="retPct" value="0" min="0" max="100" step="0.5"></label>
        ${bankSelectField()}
        <label>${ERPText.markupLabel("Note")}<input name="note"></label>
        <label>${esc(ERPText.language==='ar'?'رقم أمر شراء العميل (اختياري)':'Customer PO number (optional)')}<input name="custPoNo" data-inv-po value="${esc((typeof invLastPo==='function'&&invLastPo(so))||(S.customerPos||[]).find(c=>c.id===so.cpoId)?.custPoNo||so.cpoNo||'')}"></label>
        <label>${esc(ERPText.text('Customer PO date (optional)'))}<input type="date" name="custPoDate" value="${esc((S.invoices||[]).filter(x=>x.soId===so.id&&x.cpoDate).at(-1)?.cpoDate||'')}"></label>
        <label>📎 ${esc(ERPText.language==='ar'?'المرفقات (اختياري)':'Attachments (optional)')}<input type="file" name="invFiles" data-inv-file accept="${ivuAccept()}"${ivuOn()?' multiple':''}></label>${ivuHint()}
      </div>
      <div class="grid"><label>${ERPText.markupLabel("Ship from warehouse")}<select name="whId">${whOptions(invCfg().defaultWh)}</select></label></div>
      ${zatcaDraftFields(invDrafts().find(x=>x.id===draft.invEdit)?.zatcaDraft)}
      <h3>${ERPText.markupLabel("Lines from")} ${so.no} (quantity to invoice now, excl. VAT)</h3>${draft.dnInv&&draft.so===so.id?`<p class="muted">Quantities taken from delivery note ${esc(((S.deliveryNotes||[]).find(x=>x.id===draft.dnInv)||{}).no||'')}. It will be marked as invoiced.</p>`:''}
      <table><tr><th>${ERPText.markupLabel("Line")}</th><th class="n">${ERPText.markupLabel("Rate")}</th><th class="n">${ERPText.markupLabel("Ordered")}</th><th class="n">${ERPText.markupLabel("Already invoiced")}</th><th class="n">${ERPText.markupLabel("Invoice qty")}</th></tr>
        ${so.lines.map(l=>{const rem=q4(l.qty-(l.invoicedQty||0));return rem>0?`<tr><td>${esc(l.desc)}</td><td class="n">${fmt(l.price)}</td><td class="n">${l.qty}</td><td class="n">${l.invoicedQty||0}</td>
          <td class="n"><input type="number" name="q_${l.id}" value="${g1InvDefault(so,l,rem,billDraftEdit?(billDrafts().find(x=>x.id===billDraftEdit)?.qtys?.[l.id]??rem):rem)}" min="0" max="${rem}" step="any" style="width:90px"></td></tr>`:'';}).join('')}
      </table>
      ${invExtraBox()}
      <div class="actions"><button value="draft" name="action">${ERPText.markupLabel("Save as draft")}</button><button value="finalize" name="action">${ERPText.markupLabel("Finalize &amp; submit")}</button><button value="review" name="action" class="ghost">${ERPText.markupLabel("Submit for review")}</button><button value="printdraft" name="action" class="ghost">${ERPText.markupLabel("Preview draft")}</button><button value="proforma" name="action" class="ghost">${ERPText.markupLabel("Proforma (preview)")}</button><button type="button" class="ghost" onclick="toggleNew('inv')">${ERPText.markupLabel("Discard")}</button></div></form>`
    :'<p class="muted">Invoices are issued only from a sales order. Sales orders are created from an open customer purchase order.</p>';
  const rows=S.invoices.slice().reverse().map(i=>{
    const c=invCalc(i), cu=S.customers.find(x=>x.id===i.customerId);
    const over=c.outTrade>0.005&&i.due<t;
    const st=over?'over':c.status, lbl=over?'Overdue':c.status[0].toUpperCase()+c.status.slice(1);
    const canCN=cnCanCredit(i)&&!i.localFiscalTestOnly, refundDue=creditRefundable(i);
    return `<tr><td>${esc(i.no)}</td><td>${i.subtype==='standard'?ERPText.text("Tax invoice"):'Simplified'}</td><td>${i.date}</td><td>${esc(cu?.name)}</td><td>${i.soNo||'—'}</td><td>${i.due}</td>
      <td class="n">${fmt(i.total)}</td><td class="n">${fmt(c.out)}</td><td><span class="pill ${st}">${lbl}</span></td>
      <td class="inline">${c.out>0.005&&!i.creditedBy?payForm(i.id,'inv'):''}
      <button class="ghost" onclick="invOpen=invOpen===${jsAttrString(i.id)}?'':${jsAttrString(i.id)};render()">${ERPText.markupLabel("Details")}</button>
      ${erpPreviewButton(`printDoc(${JSON.stringify(i.id)},'inv',true)`)}<button class="ghost" onclick="printDoc(${jsAttrString(i.id)},'inv')">${ERPText.markupLabel("Print")}</button> <button class="ghost" onclick="openEmailDoc('inv',${jsAttrString(i.id)})">${ERPText.markupLabel("Email")}</button>
      ${canCN?`<button class="ghost" onclick="promptCN(${jsAttrString(i.id)})">${ERPText.markupLabel("Credit note")}</button>`:''}${refundDue>0.005?refundForm(i.id):''}</td></tr>${invOpen===i.id?`<tr><td colspan="10">${invDetailHtml(i)}</td></tr>`:''}`;
  }).join('')||'<tr><td colspan="10" class="muted">No invoices yet</td></tr>';
  const cns=S.creditNotes.slice().reverse().map(n=>`<tr><td>${esc(n.no)}</td><td>${n.issueDate}</td><td>${n.origIrn}</td>
      <td>${esc(n.reason)}</td><td class="n">${fmt(n.total)}</td>
      <td class="inline">${erpPreviewButton(`printDoc(${JSON.stringify(n.id)},'cn',true)`)}<button class="ghost" onclick="printDoc(${jsAttrString(n.id)},'cn')">${ERPText.markupLabel("Print")}</button> <button class="ghost" onclick="openEmailDoc('cn',${jsAttrString(n.id)})">${ERPText.markupLabel("Email")}</button></td></tr>`).join('')
      ||'<tr><td colspan="6" class="muted">No credit notes</td></tr>';
  const draftCard=invDraftsCard(); const formI=open?`<div class="card"><h3>${draft.invEdit?'Edit invoice draft':'New invoice from a sales order'}</h3>
    <label>${ERPText.markupLabel("Sales order")}<select onchange="pickDoc('so',this.value)">${soOpts}</select></label>
    ${soBody}</div>`:'';
  return `${pageHead('Invoices','inv')}${reconcileBanner('in')}${draftCard}${directInvDraftsCard()}${formI}${directInvCard()}
  <div class="card">${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("No.")}</th><th>${ERPText.markupLabel("Type")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Customer")}</th><th>${ERPText.markupLabel("Sales order")}</th><th>${ERPText.markupLabel("Due")}</th><th class="n">${ERPText.markupLabel("Total")}</th>
    <th class="n">${ERPText.markupLabel("Outstanding")}</th><th>${ERPText.markupLabel("Status")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${rows}</table></div>
  <div class="card" id="sec-cn"><h3>${ERPText.markupLabel("Credit notes")}</h3><table><tr><th>${ERPText.markupLabel("No.")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Original")}</th><th>${ERPText.markupLabel("Reason")}</th><th class="n">${ERPText.markupLabel("Total")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${cns}</table></div>`;
}
function openBillEdit(id){
  const b=S.bills.find(x=>x.id===id); if(!b) return;
  billEdit=billEdit===id?'':id; billOpen=''; render();
}
function billEditFormHtml(b){
  const su=S.suppliers.find(x=>x.id===b.supplierId)||{};
  const direct=!b.poId;
  const accTypes=direct?ANY_ACC_CLASS:['expense','asset'];
  const accountOptions=(selected)=>S.coa.filter(a=>accTypes.includes(a.type)&&a.active!==false).map(a=>`<option value="${a.code}" ${String(a.code)===String(selected)?'selected':''}>${a.code} · ${esc(a.name)}</option>`).join('');
  const catOptions=(selected)=>['S','Z','E','O'].map(c=>`<option value="${c}" ${c===selected?'selected':''}>${c} · ${c==='S'?'Standard':c==='Z'?ERPText.text("Zero"):c==='E'?ERPText.text("Exempt"):ERPText.text("Out of scope")}</option>`).join('');
  const lines=b.lines.map((l,i)=>`<tr>
    <td><input name="desc_${i}" value="${esc(l.desc)}" required>
      <input type="hidden" name="descAr_${i}" value="${esc(l.descAr||'')}">
      <input type="hidden" name="itemId_${i}" value="${esc(l.itemId||'')}">
      <input type="hidden" name="poLineId_${i}" value="${esc(l.poLineId||'')}"></td>
    <td><select name="account_${i}" required>${accountOptions(l.account)}</select></td>
    <td><select name="cat_${i}">${catOptions(l.cat)}</select></td>
    <td><input name="qty_${i}" type="number" min="0.0001" step="any" value="${l.qty}" required style="width:90px"></td>
    <td><input name="price_${i}" type="number" min="0" step="0.01" value="${l.price}" required style="width:110px"></td>
    <td><input name="reason_${i}" value="${esc(l.reason||'')}" placeholder="${ERPText.markupLabel("VATEX reason")}" style="width:130px"></td>
  </tr>`).join('');
  return `<div class="card" id="bill-edit-${b.id}"><h3>${ERPText.markupLabel("Edit vendor bill")} ${esc(b.no)}</h3>
    <p class="muted">Supplier: <b>${esc(su.name||'')}</b> · Supplier cannot be changed because payments and ledger entries are linked to this supplier. Existing payment records will be retained.</p>
    <form onsubmit="return saveBillEdit(event,${jsAttrString(b.id)})">
      <div class="grid">
        <label>${ERPText.markupLabel("Supplier invoice no.")}<input name="supplierInvNo" value="${esc(b.supplierInvNo)}" required></label>
        <label>${ERPText.markupLabel("Bill date")}<input name="date" type="date" value="${b.date}" required></label>
        <label>${ERPText.markupLabel("Note")}<input name="note" value="${esc(b.note||'')}"></label>
      </div>
      <h3>${ERPText.markupLabel("Bill lines (amounts excluding VAT)")}</h3>
      <div style="overflow-x:auto"><table><tr><th>${ERPText.markupLabel("Description")}</th><th>${ERPText.markupLabel("Account")}</th><th>${ERPText.markupLabel("VAT")}</th><th>${ERPText.markupLabel("Qty")}</th><th>${ERPText.markupLabel("Unit price")}</th><th>${ERPText.markupLabel("VATEX reason")}</th></tr>${lines}</table></div>
      <p class="muted">${direct?'Direct bill:':'Purchase-order bill:'} Line count is fixed for this edit. ${b.poId?'Quantities remain subject to the purchase order balance.':''} The corrected bill total cannot be less than the amount already paid.</p>
      <div class="actions"><button>${ERPText.markupLabel("Save changes &amp; update ledger")}</button><button type="button" class="ghost" onclick="openBillEdit(${jsAttrString(b.id)})">${ERPText.markupLabel("Cancel")}</button></div>
    </form></div>`;
}
function saveBillEdit(ev,id){
  ev.preventDefault();
  try{
    const b=S.bills.find(x=>x.id===id); if(!b) throw new Error('Bill not found');
    const f=Object.fromEntries(new FormData(ev.target));
    const oldJe=S.journal.find(j=>j.id===b.jeId); if(!oldJe) throw new Error('Original bill journal entry was not found. No changes made.');
    const sInv=String(f.supplierInvNo||'').trim(); if(!sInv) throw new Error('Supplier invoice number is required');
    if(S.bills.some(x=>x.id!==id&&x.supplierId===b.supplierId&&x.supplierInvNo===sInv)) throw new Error('This supplier invoice number is already used by another bill');
    if(!f.date) throw new Error('Bill date is required');
    const rows=b.lines.map((l,i)=>({...l,desc:String(f['desc_'+i]||'').trim(),account:String(f['account_'+i]||''),cat:String(f['cat_'+i]||''),
      qty:Number(f['qty_'+i]),price:Number(f['price_'+i]),reason:String(f['reason_'+i]||'').trim(),descAr:String(f['descAr_'+i]||''),itemId:String(f['itemId_'+i]||''),poLineId:String(f['poLineId_'+i]||'')}));
    const direct=!b.poId;
    validateLines(rows,direct?ANY_ACC_CLASS:['expense','asset']);
    const c=calcLines(rows);
    if(c.total+0.005<Number(b.paid||0)) throw new Error(`Corrected total (${fmt(c.total)}) cannot be less than payments already recorded (${fmt(b.paid||0)}).`);
    const su=S.suppliers.find(x=>x.id===b.supplierId); if(!su) throw new Error('Supplier not found');
    if(c.vat>0&&!validVat(su.vatNo)) throw new Error('Input VAT can only be claimed with a valid supplier VAT number. Otherwise use category O or E with a VATEX code.');
    const po=b.poId?S.purchaseOrders.find(x=>x.id===b.poId):null;
    if(b.poId&&!po) throw new Error('Linked purchase order was not found. No changes made.');
    if(po){
      const oldBy={}, newBy={};
      b.lines.forEach(l=>{if(l.poLineId) oldBy[l.poLineId]=(oldBy[l.poLineId]||0)+Number(l.qty||0);});
      rows.forEach(l=>{if(l.poLineId) newBy[l.poLineId]=(newBy[l.poLineId]||0)+Number(l.qty||0);});
      Object.keys(newBy).forEach(pid=>{const pl=po.lines.find(x=>x.id===pid); if(!pl) throw new Error('A bill line no longer matches its purchase order.');
        const otherBilled=Number(pl.billedQty||0)-Number(oldBy[pid]||0); if(newBy[pid]+otherBilled>Number(pl.qty)+1e-8) throw new Error(`${pl.desc}: edited quantity exceeds the remaining purchase order quantity.`);});
      Object.keys(oldBy).forEach(pid=>{if(!newBy[pid]&&!po.lines.find(x=>x.id===pid)) throw new Error('Purchase order line not found.');});
    }
    const dr={},cr={};
    c.rows.forEach(l=>{dr[l.account]=r2((dr[l.account]||0)+l.net);const payable=String(l.payable||'2000');cr[payable]=r2((cr[payable]||0)+l.net+l.vat);});
    const newLines=[]; Object.entries(dr).forEach(([a,v])=>newLines.push({account:a,debit:v}));
    if(c.vat>0) newLines.push({account:'1300',debit:c.vat});
    Object.entries(cr).forEach(([a,v])=>newLines.push({account:a,credit:v,partner:b.supplierId}));
    // Preflight both dates and all accounts before making either ledger posting.
    checkEntryDate(today()); checkEntryDate(f.date);
    const reverseLock=lockFor('BILL',today()), newLock=lockFor('BILL',f.date);
    if(reverseLock) throw new Error(`Cannot edit this bill: current-period reversal is blocked by ${reverseLock.name} lock up to ${reverseLock.date}.`);
    if(newLock) throw new Error(`Corrected bill date is in a locked period (${newLock.name} lock up to ${newLock.date}).`);
    if(newLines.some(l=>!acc(l.account)||acc(l.account).active===false)) throw new Error('The corrected bill contains an inactive or missing ledger account.');
    // Reverse the old posting in the current open period, then post the corrected bill.
    post(today(),`Reversal of edited vendor bill ${b.no}`,oldJe.lines.map(l=>({account:l.account,debit:l.credit,credit:l.debit,partner:l.partner,desc:`Reversal: ${l.desc||''}`})),'BILL','',docJournalId(today(),b.no,'REV'));
    const newJe=post(f.date,`Supplier bill – ${su.name} (${sInv}) [edited ${b.no}]`,newLines,'BILL','',docJournalId(f.date,b.no,'EDIT'));
    if(po){
      const oldBy={},newBy={}; b.lines.forEach(l=>{if(l.poLineId) oldBy[l.poLineId]=(oldBy[l.poLineId]||0)+Number(l.qty||0);});
      rows.forEach(l=>{if(l.poLineId) newBy[l.poLineId]=(newBy[l.poLineId]||0)+Number(l.qty||0);});
      po.lines.forEach(pl=>{const delta=Number(newBy[pl.id]||0)-Number(oldBy[pl.id]||0); if(delta) pl.billedQty=q4(Math.max(0,Number(pl.billedQty||0)+delta));});
    }
    const previousBillNo=String(b.no||'');
    const due=f.date===b.date&&b.due?b.due:wfDue(f.date,po?.payTerms,su.terms);
    Object.assign(b,{no:previousBillNo,supplierInvNo:sInv,date:f.date,due,note:String(f.note||''),lines:c.rows,net:c.net,vat:c.vat,total:c.total,byCat:c.byCat,jeId:newJe.id});
    syncLinkedDocumentNumber(newJe.id,previousBillNo,newJe.id);
    // Keep allocations and payment histories displaying the bill's current shared number.
    (S.payments||[]).forEach(p=>(p.allocations||[]).forEach(a=>{if(a.docId===b.id)a.docNo=b.no;}));
    (S.bills||[]).forEach(x=>(x.payments||[]).forEach(p=>{if(p.docId===b.id)p.docNo=b.no;}));
    billEdit=''; save(); render(); toast(`${b.no} updated and ledger corrected`);
  }catch(err){toast(err.message,true);}
  return false;
}

function vBill(){
  const t=today(), open=showing('bill');
  const openPO=S.purchaseOrders.filter(poHasOpen);
  const poOpts=`<option value="">${ERPText.markupLabel("Select…")}</option>`+openPO.map(p=>`<option value="${p.id}" ${draft.po===p.id?'selected':''}>${p.no} · ${esc(supName(p.supplierId))}</option>`).join('');
  const po=S.purchaseOrders.find(p=>p.id===draft.po&&poHasOpen(p));
  const poBody=po?`<form onsubmit="return saveBill(event)">
      <input type="hidden" name="poId" value="${po.id}">
      <div class="grid">
        ${billNoField()}<label>${ERPText.markupLabel("Supplier invoice no.")}<input name="supplierInvNo" required></label>
        <label>${ERPText.markupLabel("Bill date")}<input type="date" name="date" value="${t}" required></label>
        <label>${ERPText.markupLabel("Note")}<input name="note"></label>
        <label>${ERPText.markupLabel("Vendor invoice total incl. VAT (optional)")}<input type="number" name="vendorTotal" min="0" step="0.01" data-vendor-total></label>
        <label>${ivuOn()?esc(ivuT("Vendor's invoice file, required to post",'ملف فاتورة المورد، مطلوب للترحيل')):ERPText.markupLabel("Vendor's invoice file (PDF, JPG or PNG), required to post")}<input type="file" name="billFile" accept="${ivuAccept()}"${ivuOn()?' multiple':''} data-bill-file></label>${ivuFormBox()}
      </div>
      <h3>${billDraftEdit?'Edit vendor bill draft':'Lines from '+po.no+' (quantity to bill now, excl. VAT)'}</h3>
      <table><tr><th>${ERPText.markupLabel("Line")}</th><th class="n">${ERPText.markupLabel("Rate")}</th><th class="n">${ERPText.markupLabel("Ordered")}</th><th class="n">${ERPText.markupLabel("Already billed")}</th><th class="n">${ERPText.markupLabel("Matched / ready")}</th><th class="n">${ERPText.markupLabel("Bill qty")}</th></tr>
        ${po.lines.map(l=>{const rem=q4(l.qty-(l.billedQty||0));return rem>0?`<tr><td>${esc(l.desc)}</td><td class="n">${fmt(l.price)}</td><td class="n">${l.qty}</td><td class="n">${l.billedQty||0}</td><td class="n">${wfReadyPurchase(po,l)}</td>
          <td class="n"><input type="number" name="q_${l.id}" value="${billDraftEdit?(billDrafts().find(x=>x.id===billDraftEdit)?.qtys?.[l.id]??0):wfReadyPurchase(po,l)}" min="0" max="${rem}" step="any" style="width:90px"></td></tr>`:'';}).join('')}
      </table>
      <div class="actions"><button name="action" value="draft" type="submit" class="ghost">${ERPText.markupLabel("Save as draft")}</button><button name="action" value="finalize" type="submit">${ERPText.markupLabel("Finalize &amp; submit")}</button><button type="button" class="ghost" onclick="toggleNew('bill')">${ERPText.markupLabel("Discard")}</button></div></form>`
    :'<p class="muted">Vendor bills are posted only from a purchase order. Create the purchase order first.</p>';
  const rows=S.bills.slice().reverse().map(b=>{
    const out=r2(b.total-b.paid), su=S.suppliers.find(x=>x.id===b.supplierId);
    const over=out>0.005&&b.due<t;
    const st=over?'over':out<=0.005?'paid':b.paid>0?'partial':'open';
    const lbl=over?'Overdue':out<=0.005?'Paid':b.paid>0?'Partial':'Open';
    return `<tr><td>${esc(b.no)}</td><td>${esc(b.supplierInvNo)}</td><td>${b.poNo||'—'}</td><td>${b.date}</td><td>${esc(su?.name)}</td><td class="n">${fmt(b.total)}</td>
      <td class="n">${fmt(out)}</td><td><span class="pill ${st}">${lbl}</span></td>
      <td class="inline">${erpPreviewButton(`printBill(${JSON.stringify(b.id)},true)`)}<button class="ghost" onclick="printBill(${jsAttrString(b.id)})">${ERPText.markupLabel("Print")}</button> <button class="ghost" onclick="openEmailDoc('bill',${jsAttrString(b.id)})">${ERPText.markupLabel("Email")}</button> <button class="ghost" onclick="billOpen=billOpen===${jsAttrString(b.id)}?'':${jsAttrString(b.id)};billEdit='';render()">${ERPText.markupLabel("Details")}</button> <button class="ghost" onclick="openBillEdit(${jsAttrString(b.id)})">${ERPText.markupLabel("Edit")}</button> <button class="ghost" onclick="resetBillToDraft(${jsAttrString(b.id)})">${ERPText.markupLabel("Reset to draft")}</button> ${out>0.005?payForm(b.id,'bill'):''}</td></tr>${billOpen===b.id?`<tr><td colspan="9">${billDetailHtml(b)}</td></tr>`:''}${billEdit===b.id?`<tr><td colspan="9">${billEditFormHtml(b)}</td></tr>`:''}`;
  }).join('')||'<tr><td colspan="9" class="muted">No bills yet</td></tr>';
  const formB=open?`<div class="card"><h3>${ERPText.markupLabel("New bill from a purchase order")}</h3>
    <label>${ERPText.markupLabel("Purchase order")}<select onchange="pickDoc('po',this.value)">${poOpts}</select></label>
    ${poBody}</div>`:'';
  return `${pageHead('Vendor bills','bill')}${reconcileBanner('out')}${billDraftsCard()}${formB}${directBillCard()}${billBar()}
  <div class="card">${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("Ref.")}</th><th>${ERPText.markupLabel("Supplier invoice")}</th><th>${ERPText.markupLabel("Purchase order")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Supplier")}</th><th class="n">${ERPText.markupLabel("Total")}</th><th class="n">${ERPText.markupLabel("Outstanding")}</th>
    <th>${ERPText.markupLabel("Status")}</th><th>${ERPText.markupLabel("Record payment")}</th></tr>${rows}</table></div>`;
}

