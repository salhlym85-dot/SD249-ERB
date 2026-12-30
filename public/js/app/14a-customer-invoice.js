/* Sumou invoice print: rental and material. No dependencies. */
(function () {
  'use strict';

  var CONFIG = {
    letterheadUrl: INVOICE_LETTERHEAD,
    letterheadAlt: 'Sumou Al Awael General Contracting Company Ltd., C.R. 7007623759, VAT 314858206100003, 7681 Prince Fahd Street, Al Khobar 34425, Saudi Arabia',
    titleEn: 'VAT INVOICE',
    titleAr: 'فاتورة ضريبية',
    bank: {},
    noteEn: 'If there are any errors in this invoice, please inform us within 7 days of submission. Errors reported after that will not be considered. Kindly send payment confirmation to the company’s designated contact.',
    noteAr: 'في حال وجود أي أخطاء في هذه الفاتورة، يرجى إبلاغنا خلال 7 أيام من تاريخ تقديمها. لن يُنظر في الأخطاء المبلّغ عنها بعد ذلك. يرجى إرسال تأكيد الدفع إلى جهة الاتصال المعتمدة لدى الشركة.'
  };

  var BODY_HEIGHT = 945; // px available between the letterhead header and footer

  var SAR = '<svg class="inv-sar" role="img" aria-label="SAR" viewBox="0 0 1124.14 1256.39">' +
    '<path d="M699.62,1113.02c-20.06,44.48-33.32,92.75-38.4,143.37l424.51-90.24c20.06-44.47,33.31-92.75,38.4-143.37l-424.51,90.24Z"/>' +
    '<path d="M1085.73,895.8c20.06-44.47,33.32-92.75,38.4-143.37l-330.68,70.33v-135.2l292.27-62.11c20.06-44.47,33.32-92.75,38.4-143.37l-330.68,70.27V66.13c-50.67,28.45-95.67,66.32-132.25,110.99v403.35l-132.25,28.11V0c-50.67,28.44-95.67,66.32-132.25,110.99v525.69l-295.91,62.88c-20.06,44.47-33.33,92.75-38.42,143.37l334.33-71.05v170.26l-358.3,76.14c-20.06,44.47-33.32,92.75-38.4,143.37l375.04-79.7c30.53-6.35,56.77-24.4,73.83-49.24l68.78-101.97v-.02c7.14-10.55,11.3-23.27,11.3-36.97v-149.98l132.25-28.11v270.4l424.53-90.28Z"/></svg>';

  function esc(v) {
    return String(v === null || v === undefined || v === '' ? '-' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function num(v) {
    return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function ar(t) { return '<span lang="ar">' + t + '</span>'; }
  function cents(v) { return Math.round(Number(v) * 100); }
  function sum(lines, key) {
    return lines.reduce(function (t, l) { return t + cents(l[key]); }, 0) / 100;
  }

  function titleBlock(inv) {
    return '<div class="inv-title"><h1>' + esc(inv.draft?inv.draft.titleEn:inv.simplified?'SIMPLIFIED VAT INVOICE':CONFIG.titleEn) + '</h1><div class="no">' + esc(inv.number) +
      '</div><div class="ar" lang="ar">' + esc(inv.draft?inv.draft.titleAr:inv.simplified?'فاتورة ضريبية مبسطة':CONFIG.titleAr) + '</div></div>';
  }

  function metaBlock(inv) {
    var issue = ['Issue date, time', inv.issueDateTime, 'تاريخ الإصدار'];
    var po = ['Customer PO no.', inv.customerPo, 'رقم أمر الشراء'];
    var terms = ['Payment terms', inv.paymentTerms, 'شروط الدفع'];
    var due = ['Due date', inv.dueDate, 'تاريخ الاستحقاق'];
    var rows = inv.type === 'rental'
      ? [po, issue, ['Rental month', inv.rentalMonth, 'شهر التأجير'],
         ['Rental period', inv.rentalPeriod, 'فترة التأجير'], terms, due]
      : inv.type === 'general' ? [po, issue, terms, due] : [po, issue, ['Delivery note no.', inv.deliveryNoteNo, 'رقم إشعار التسليم'],
         ['Supply date', inv.supplyDate, 'تاريخ التوريد'], terms, due];
    return '<div class="inv-meta">' + rows.map(function (r) {
      return '<div><span>' + r[0] + '</span><b>' + esc(r[1]) + '</b>' + ar(r[2]) + '</div>';
    }).join('') + '</div>';
  }

  function party(en, arabic, p) {
    return '<section class="inv-party"><header><span>' + en + '</span>' + ar(arabic) + '</header><div>' +
      '<b>' + esc(p.nameEn) + '</b><span>' + esc(p.addressEn) + '</span>' +
      '<b lang="ar">' + esc(p.nameAr) + '</b><span lang="ar">' + esc(p.addressAr) + '</span>' +
      '<p><span>VAT no. <b>' + esc(p.vat) + '</b></span>' + ar('الرقم الضريبي') + '</p>' +
      '<p><span>C.R. <b>' + esc(p.cr) + '</b></span>' + ar('السجل التجاري') + '</p></div></section>';
  }

  function linesTable(inv, lines, startNo, broughtFrom, carriedTo) {
    var rental = inv.type === 'rental' && !inv.unitLines; // hours columns; unit columns otherwise
    var nw = function (t) { return '<span class="inv-nw">' + t + ' ' + SAR + '</span>'; };
    var cols = rental
      ? [[5, '#', '', 'l'], [32, 'Description', 'الوصف', 'l'], [11, 'Hours', 'الساعات'],
         [11, 'Rate per ' + nw('hour'), 'سعر الساعة']]
      : [[4, '#', '', 'l'], [25, 'Description', 'الوصف', 'l'], [10, 'Unit', 'الوحدة', 'l'],
         [9, 'Qty', 'الكمية'], [13, nw('Unit price'), 'سعر الوحدة']];
    cols = cols.concat([
      [rental ? 14 : 13, 'Amount excl. ' + nw('VAT'), 'قبل الضريبة'],
      [12, nw('VAT') + '<br>' + esc(inv.vatRate), 'الضريبة'],
      [rental ? 15 : 14, 'Total incl. ' + nw('VAT'), 'شامل الضريبة']
    ]);
    var head = cols.map(function (c) {
      return '<th scope="col" class="' + (c[3] || '') + '" style="width:' + c[0] + '%">' + c[1] +
        (c[2] ? '<br>' + ar(c[2]) : '') + '</th>';
    }).join('');
    var blanks = rental ? '<td></td><td></td>' : '<td></td><td></td><td></td>';
    var carry = function (en, arabic, t) {
      return '<tr class="carry"><td></td><th scope="row" class="l">' + en + '<br>' + ar(arabic) + '</th>' + blanks +
        '<td>' + num(t.net) + '</td><td>' + num(t.vat) + '</td><td>' + num(t.total) + '</td></tr>';
    };
    var body = lines.map(function (l, i) {
      return '<tr><td class="l">' + (startNo + i) + '</td><th scope="row" class="l"><span lang="en">' + esc(l.descriptionEn) + '</span><br>' +
        ar(esc(l.descriptionAr)) + '</th>' + (rental ? '' : '<td class="l">' + esc(l.unit) + '</td>') +
        '<td>' + (l.charge?'—':num(l.qty)) + '</td><td>' + (l.charge?'—':num(l.rate)) + '</td><td>' + num(l.net) + '</td><td>' +
        num(l.vat) + '</td><td>' + num(l.total) + '</td></tr>';
    }).join('');
    return '<table class="inv-lines"><thead><tr>' + head + '</tr></thead><tbody>' +
      (broughtFrom ? carry('Brought from page ' + broughtFrom.page, 'مُرحّل من الصفحة ' + broughtFrom.page, broughtFrom) : '') +
      body +
      (carriedTo ? carry('Carried to page ' + carriedTo.page, 'مُرحّل إلى الصفحة ' + carriedTo.page, carriedTo) : '') +
      '</tbody></table>';
  }

  function endBlocks(inv) {
    var b = inv.bank||CONFIG.bank;
    var row = function (en, arabic, v) {
      return '<div><span>' + en + '</span>' + ar(arabic) + '<span>' + SAR + ' ' + num(v) + '</span></div>';
    };
    return '<div class="inv-pay"><div class="inv-qr">' +
      (inv.qr ? invoiceQrSvg(inv.qr,118) : '') + '</div>' +
      '<div class="inv-totals">' + row('Subtotal excl. VAT', 'قبل الضريبة', inv.subtotal) +
      row('VAT ' + esc(inv.vatRate), 'ضريبة القيمة المضافة', inv.vatTotal) +
       (inv.ret?row('Total incl. VAT','شامل الضريبة',inv.grandTotal)+row('Retention','المحتجز',-inv.ret):'') +
      '<div class="due"><span>Total due<br>' + ar('الإجمالي المستحق') + '</span><b>' + SAR + ' ' + num(inv.dueAmount) +
      '</b></div></div></div>' +
      '<div class="inv-words"><span>' + esc(inv.amountWordsEn) + '</span>' + ar(esc(inv.amountWordsAr)) + '</div>' +
      '<div class="inv-bank"><div><b class="h">Bank details</b><br>' + esc(b.name) + '</div>' +
      '<div><span>Account name</span><br><b>' + esc(b.accountName) + '</b></div>' +
      '<div><span>Account no.</span><br><b>' + esc(b.accountNo) + '</b></div>' +
      '<div><div class="r"><span>IBAN</span><b class="h" lang="ar">البيانات البنكية</b></div><b>' + esc(b.iban) + '</b></div></div>' +
      '<div class="inv-note"><span><b>Note:</b> ' + CONFIG.noteEn + '</span><span lang="ar"><b>ملاحظة:</b> ' +
      CONFIG.noteAr + '</span></div>' +
      '<div class="inv-sign"><div>For Sumou: name, signature, stamp</div>' +
      '<div>Received by customer: name, date, stamp</div></div>';
  }

  function pageHtml(inv, p, pageNo, pageCount) {
    var before = inv.lines.slice(0, p.from), upTo = inv.lines.slice(0, p.to);
    var tot = function (ls, page) {
      return { page: page, net: sum(ls, 'net'), vat: sum(ls, 'vat'), total: sum(ls, 'total') };
    };
    return '<section class="inv-page">' + inv.brand +
      (inv.draft ? '<div class="inv-wm">' + esc(inv.draft.watermark) + '</div>' : '') + '<div class="inv-body">' +
      titleBlock(inv) +
      (inv.draft ? '<div class="inv-notice"><span>' + esc(inv.draft.noticeEn) + '</span>' + ar(esc(inv.draft.noticeAr)) + '</div>' : '') +
      (pageNo === 1 ? '<div class="inv-parties">' + party('Customer', 'العميل', inv.customer) +
        metaBlock(inv) + '</div>' : '') +
      linesTable(inv, inv.lines.slice(p.from, p.to), p.from + 1,
        pageNo > 1 ? tot(before, pageNo - 1) : null, p.last ? null : tot(upTo, pageNo + 1)) +
      (p.last ? endBlocks(inv) : '') +
      '<div class="inv-pageno' + (p.last ? '' : ' push') + '">Page ' + pageNo + ' of ' + pageCount + '</div></div></section>';
  }

  /* Real heights are measured, so long descriptions are handled. */
  function paginate(inv, mount) {
    var box = mount.ownerDocument.createElement('div');
    box.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden';
    mount.appendChild(box);
    var fits = function (p, pageNo) {
      box.innerHTML = pageHtml(inv, p, pageNo, 99);
      return box.querySelector('.inv-body').getBoundingClientRect().height <= BODY_HEIGHT + 0.5;
    };
    var pages = [], from = 0, n = inv.lines.length;
    for (;;) {
      var pageNo = pages.length + 1;
      if (n-from <= (pageNo===1?5:8) && fits({ from: from, to: n, last: true }, pageNo)) { pages.push({ from: from, to: n, last: true }); break; }
      if (n - from <= 1) { box.remove(); throw new Error('Invoice line ' + n + ' is too long to fit on one page.'); }
      var to = from + 1; // always leave at least one line for the last page
      while (to-from < (pageNo===1?13:17) && to + 1 < n && fits({ from: from, to: to + 1, last: false }, pageNo)) { to++; }
      if (!fits({ from: from, to: to, last: false }, pageNo)) { box.remove(); throw new Error('Invoice line ' + to + ' is too long to fit on one page.'); }
      pages.push({ from: from, to: to, last: false });
      from = to;
    }
    box.remove();
    return pages;
  }

  function check(inv) {
    if (!['rental','material','general'].includes(inv.type)) { throw new Error('Invoice type must be rental, material or general.'); }
    if (!inv.lines || !inv.lines.length) { throw new Error('Invoice has no lines.'); }
    if (![inv.subtotal,inv.vatTotal,inv.grandTotal].every(Number.isFinite)) throw Error('Missing invoice totals.');
    if (inv.lines.some(l=>![l.qty,l.rate,l.net,l.vat,l.total].every(Number.isFinite)||cents(l.net)+cents(l.vat)!==cents(l.total))) throw Error('Invalid invoice line amounts.');
    if (cents(inv.subtotal) + cents(inv.vatTotal) !== cents(inv.grandTotal)) { throw new Error('Subtotal + VAT does not equal the total.'); }
    if (cents(sum(inv.lines, 'net')) !== cents(inv.subtotal) || cents(sum(inv.lines, 'vat')) !== cents(inv.vatTotal)) {
      throw new Error('Invoice lines do not add up to the invoice totals.');
    }
  }


  const css = `@page { size: A4 portrait; margin: 0; }
.inv-page { position: relative; isolation: isolate; width: 794px; height: 1123px; box-sizing: border-box; padding: 138px 28px 40px; overflow: hidden; background: #fff; color: #1B2430; font: 12px/1.45 Roboto, 'Noto Sans Arabic', Arial, sans-serif; break-after: page; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.inv-page:last-child { break-after: auto; }
.inv-page *, .inv-page *::before { box-sizing: border-box; }
.inv-bg { position: absolute; left: 0; top: 0; width: 794px; height: 1123px; z-index: -1; }
.inv-body { min-height: 945px; display: flex; flex-direction: column; gap: 6px; }
.inv-page [lang=ar] { font-family: 'Noto Sans Arabic', Arial, sans-serif; direction: rtl; unicode-bidi: isolate; }
.inv-title { display: grid; grid-template-columns: minmax(0,1fr) auto minmax(0,1fr); column-gap: 16px; align-items: end; border-top: 1px solid #F47206; padding-top: 6px; color: #062E63; }
.inv-title h1 { margin: 0; font-size: 26px; line-height: 1.15; font-weight: 400; }
.inv-title .no { font-size: 20px; line-height: 1.4; font-weight: 700; white-space: nowrap; }
.inv-title .ar { font-size: 25px; line-height: 1.25; }
.inv-meta { display: grid; border: 1px solid #B9C4D4; }
.inv-meta > div { display: grid; grid-template-columns: 104px 1fr auto; gap: 8px; align-items: center; min-height: 28px; padding: 0 10px; border-bottom: 1px solid #D5DCE6; }
.inv-meta > div:last-child { border-bottom: 0; }
.inv-meta span { color: #4A5566; }
.inv-parties { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 16px; }
.inv-party { border: 1px solid #B9C4D4; }
.inv-party header { display: flex; justify-content: space-between; padding: 4px 10px; background: #E8EDF4; font-weight: 700; color: #062E63; }
.inv-party > div { padding: 8px 10px; display: flex; flex-direction: column; gap: 3px; }
.inv-party > div > [lang=ar] { text-align: left; }
.inv-party p { margin: 0; display: flex; justify-content: space-between; }
.inv-lines { width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 0; border: 1px solid #B9C4D4; }
.inv-lines th, .inv-lines td { padding: 4px 8px; vertical-align: top; text-align: right; font-size: 12px; line-height: 1.35; font-weight: 400; border-bottom: 1px solid #D5DCE6; overflow-wrap: anywhere; }
.inv-lines thead th { padding: 7px 8px; background: #062E63; color: #fff; font-weight: 500; border-bottom: 0; }
.inv-lines thead th [lang=ar] { font-weight: 500; }
.inv-lines .l { text-align: left; }
.inv-lines tbody th { font-weight: 500; }
.inv-lines tbody th [lang=ar] { font-weight: 400; }
.inv-lines td:last-child { font-weight: 700; }
.inv-lines tr.carry > * { background: #E8EDF4; color: #062E63; font-weight: 700; }
.inv-lines tr.carry th [lang=ar] { font-weight: 700; }
.inv-lines tbody tr:last-child > * { border-bottom: 0; }
.inv-nw { white-space: nowrap; }
.inv-sar { width: 11px; height: 12px; vertical-align: -2px; fill: currentColor; }
.inv-pay { display: flex; justify-content: space-between; gap: 16px; }
.inv-qr { width: 126px; height: 126px; flex-shrink: 0; padding: 4px; background: #fff; }
.inv-qr img { width: 118px; height: 118px; display: block; }
.inv-bank { display: flex; justify-content: space-between; gap: 12px; padding: 4px 10px; border: 1px solid #B9C4D4; font-size: 11px; line-height: 1.3; white-space: nowrap; }
.inv-bank span { color: #4A5566; }
.inv-bank .h { color: #062E63; }
.inv-bank .r { display: flex; justify-content: space-between; }
.inv-totals { width: 312px; flex-shrink: 0; align-self: flex-start; border: 1px solid #B9C4D4; }
.inv-totals > div { display: grid; grid-template-columns: 1fr auto 96px; gap: 8px; align-items: center; min-height: 29px; padding: 0 10px; border-bottom: 1px solid #D5DCE6; white-space: nowrap; }
.inv-totals > div > :last-child { text-align: right; }
.inv-totals > div.due { grid-template-columns: 1fr auto; padding: 6px 10px; background: #062E63; color: #fff; font-size: 13px; font-weight: 700; border: 0; }
.inv-totals .due b { font-size: 20px; }
.inv-totals .due .inv-sar { width: 16px; height: 18px; }
.inv-words { font-weight: 600; display: flex; justify-content: space-between; gap: 24px; padding: 7px 0; border-top: 1px solid #D5DCE6; border-bottom: 1px solid #D5DCE6; }
.inv-words > * { flex: 1 1 auto; text-wrap: balance; }
.inv-note { display: flex; gap: 24px; font-size: 8px; line-height: 1.35; }
.inv-note > * { flex: 1; }
.inv-sign { margin-top: auto; padding-top: 114px; display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 40px; }
.inv-sign > div { border-top: 1px solid #1B2430; padding-top: 5px; }
.inv-pageno { text-align: center; line-height: 1.3; color: #4A5566; }
.inv-body > .inv-pageno.push { margin-top: auto; }

/* Drafts and proformas are marked on every page. */
.inv-notice{display:flex;gap:24px;padding:6px 10px;border-left:3px solid #F47206;background:#FFF4EA;font-size:10.5px;line-height:1.35}
.inv-notice>*{flex:1}
.inv-wm{position:absolute;z-index:-1;top:640px;left:0;right:0;text-align:center;font-size:92px;font-weight:700;letter-spacing:8px;color:rgba(120,120,120,.2);transform:rotate(-24deg)}
html,body{margin:0;padding:0;background:white;direction:ltr}
.inv-page{margin:0 auto}
.inv-company{position:absolute;top:0;left:28px;right:28px;height:136px;display:flex;justify-content:space-between;align-items:center;text-align:right;font-size:14px}
.inv-company>img{width:214px;height:110px;object-fit:contain}
.inv-company>div{width:415px;max-width:505px;border-top:8px solid #062e63;padding-top:6px;line-height:1.45}
.inv-company b{display:block;color:#062e63;font-size:16px}
.inv-head{position:absolute;top:0;left:0;width:100%;height:135px;object-fit:contain}
.inv-brand-foot{position:absolute;bottom:0;left:0;right:0;display:flex;justify-content:space-around;height:34px;align-items:center;color:#062E63;font-weight:700;background:linear-gradient(120deg,#ffcd97,#f47206 30%,white 30%,white 31%,#326298 31%,#9dc6ef 75%)}
.inv-watermark{position:absolute;z-index:-1;top:38%;left:24%;width:52%;opacity:.065}
.inv-bank{display:grid;grid-template-columns:1.07fr 2.25fr .92fr 1.5fr;white-space:normal;overflow-wrap:anywhere;gap:4px;letter-spacing:-.15px;font-size:10.4px}
.inv-meta>div,.inv-party,.inv-title,.inv-words{overflow-wrap:anywhere}
.inv-meta>div{grid-template-columns:103px minmax(0,1fr) auto}
.inv-title .no{white-space:normal;max-width:240px}
.inv-page .inv-qr svg{display:block}
.inv-print{display:flex;justify-content:center;padding:8px;background:#e8edf4}
.inv-print button{border:0;background:#062e63;color:white;padding:9px 18px;border-radius:5px;cursor:pointer}
@media print{.inv-print{display:none}.inv-page{width:210mm;height:1122px;margin:0}}
`;
  const date=v=>String(v||'').replace(/^(\d{4})-(\d\d)-(\d\d).*$/,'$3-$2-$1');
  const unique=values=>[...new Set(values.filter(Boolean))];
  // Sumou's own invoice: its VAT number, or none entered yet (the same rule as letterheadSource).
  const ownSeller=seller=>[LETTERHEAD_BUILTIN_VAT,''].includes(String(seller.vatNo||'').trim());
  function branding(seller){
    const own=ownSeller(seller);
    if(own&&CONFIG.letterheadUrl)return '<img class="inv-bg" alt="'+esc(CONFIG.letterheadAlt)+'" src="'+esc(CONFIG.letterheadUrl)+'">';
    const head=seller.vatNo&&seller.vatNo!==S.company?.vatNo?letterheadGenerated(seller):LETTERHEAD;
    const logo=new URL('login-assets/sumou-invoice.png',document.baseURI).href;
    if(own&&logo&&letterheadSource(seller)==='builtin'){
      const address=[seller.street,seller.city,seller.postal].filter(Boolean).join(', ');
      return '<header class="inv-company"><img src="'+esc(logo)+'" alt="Sumou"><div><b>'+esc(seller.nameEn||'Sumou Al Awael General Contracting Company Ltd.')+'</b>'+
        '<b lang="ar">'+esc(seller.nameAr||'شركة سمو الأوائل للمقاولات العامة')+'</b><div>C.R. No. '+esc(seller.crn||LETTERHEAD_BUILTIN_CR)+' &nbsp; VAT No. '+esc(seller.vatNo)+'</div>'+
        '<div>'+esc(address||'7681 Prince Fahd Street, Al Khobar 34425, Saudi Arabia')+'</div>'+
        '<div lang="ar">'+esc(seller.addressAr||(address?'':'7681 شارع الأمير فهد، الخبر 34425، المملكة العربية السعودية'))+'</div></div></header>'+
        '<img class="inv-watermark" src="'+esc(logo)+'" alt=""><div class="inv-brand-foot"><span>'+esc(seller.website||'www.sumoua.com')+'</span><span></span><span>'+esc(seller.phone||'+966 13 330 0199')+'</span><span>'+esc(seller.email||'info@sumoua.com')+'</span></div>';
    }
    return '<img class="inv-head" src="'+esc(head)+'" alt="'+esc(seller.nameEn)+'">'+
      (own&&logo?'<img class="inv-watermark" src="'+esc(logo)+'" alt="">':'')+
      '<div class="inv-brand-foot"><span>'+esc(seller.website||(own?'www.sumoua.com':''))+'</span><span></span><span>'+esc(seller.phone||(own?'+966 13 330 0199':''))+'</span><span>'+esc(seller.email||(own?'info@sumoua.com':''))+'</span></div>';
  }
  function adapt(d){
    const so=(S.salesOrders||[]).find(x=>x.id===d.soId);
    const source=l=>so?.lines?.find(x=>x.id===l.soLineId)||l;
    const item=l=>(S.items||[]).find(x=>x.id===(source(l).itemId||l.itemId));
    const hours=l=>/^(HR|H|HOUR|HRS|HOURS)$/i.test(l.unit||source(l).unit);
    // An extra line of quantity 1 prints like a mobilization charge, so a rental invoice keeps its hours columns.
    const aux=l=>/^MOB \/ DEMOB|^Transportation charges/i.test(l.desc||'')||!!l.extra&&Number(l.qty)===1;
    const kinds=unique(d.lines.filter(l=>!aux(l)&&!l.extra).map(l=>item(l)?.type==='material'?'material':
      hours(l)||source(l).unitId?'rental':so?.kind==='service'?'service':'material'));
    const seller=d.seller||S.company||{};
    let type=kinds[0];
    const allHours=d.lines.every(l=>hours(l)||aux(l));
    if(kinds.length!==1||type==='service'||(type==='rental'&&!allHours))type='general';
    if(type==='general'&&!ownSeller(seller))return null;
    // The sales order's type decides the document. Only an invoice without an order goes by its lines.
    if(so)type=wfOrderType(so);
    const unitLines=type!=='rental'||!allHours;
    const bank=seller.bank||bankOf(),buyer=d.buyer||{};
    const c=(S.customers||[]).find(x=>x.id===d.customerId)||{};
    const docs=(key,ids,kind)=>(S[key]||[]).filter(x=>(ids||[]).includes(x.id)||(d.fulfillment||[]).some(a=>a.kind===kind&&a.id===x.id));
    const notes=docs('deliveryNotes',d.dnIds,'dn'),sheets=docs('customerTimesheets',d.timesheetIds,'cts');
    const start=sheets.map(s=>s.startDate).filter(Boolean).sort()[0]||d.rentalFrom;
    const end=sheets.map(s=>s.endDate).filter(Boolean).sort().at(-1)||d.rentalTo;
    const month=v=>/^\d{4}-\d\d/.test(v||'')?new Date(v.slice(0,7)+'-01T00:00:00Z').toLocaleString('en-US',{month:'long',year:'numeric',timeZone:'UTC'}):'';
    const days=Math.round((Date.parse(d.due)-Date.parse(d.issueDate||d.date))/86400000);
    const rates=unique(d.lines.map(l=>l.cat==='S'?'15%':l.cat?'0%':null));
    const dueAmount=r2(d.total-(d.ret||0));
    return {type,unitLines,draft:d.draft,brand:branding(seller),number:d.irn||d.no,simplified:d.subtype==='simplified',
      issueDateTime:[date(d.issueDate||d.date),d.issueTime].filter(Boolean).join(' '),
      customerPo:[d.cpoNo||so?.cpoNo,date(d.cpoDate)].filter(Boolean).join(' · '),
      paymentTerms:Number.isFinite(days)&&days>=0?(days?days+' days':'Immediate'):so?.payTerms,dueDate:date(d.due),
      rentalMonth:unique([month(start),month(end)]).join(' – ')||d.rentalMonth,
      rentalPeriod:[date(start),date(end)].filter(Boolean).join(' to '),
      deliveryNoteNo:unique(notes.map(n=>n.no)).join(', ')||d.deliveryNoteNo,
      supplyDate:date(d.supplyDate)||unique(notes.map(n=>date(n.date))).join(', '),
      vatRate:rates.join(' / '),qr:d.qr,ret:d.ret,dueAmount,
      customer:{nameEn:buyer.name||c.name,nameAr:buyer.nameAr||c.nameAr,addressEn:buyer.address||c.address||buyer.city||c.city,
        addressAr:buyer.addressAr||c.addressAr,vat:buyer.vat||c.vatNo,cr:buyer.crn||c.crn||c.crNo},
      bank:{name:bank.bank,accountName:bank.accName,accountNo:bank.accNo,iban:bank.iban},
      lines:d.lines.map(l=>({descriptionEn:l.desc,descriptionAr:l.descAr||item(l)?.nameAr,unit:l.unit,
        charge:!unitLines&&aux(l),qty:l.qty,rate:l.price,net:l.net,vat:l.vat,total:l.total??r2(l.net+l.vat)})),
      subtotal:d.net,vatTotal:d.vat,grandTotal:d.total,amountWordsEn:amountWordsEN(dueAmount),amountWordsAr:amountWordsAR(dueAmount)};
  }
  // Measure in a document isolated from workspace table styles. The preview iframe accepts static HTML only.
  function html(inv){
    check(inv);
    const frame=document.createElement('iframe');
    frame.style.cssText='position:fixed;left:-9999px;top:0;width:794px;height:1123px;visibility:hidden;border:0';
    document.body.append(frame);
    try{
      const doc=frame.contentDocument;
      const head='<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8"><title>'+esc(inv.number)+'</title><style>'+css+'</style></head><body>';
      doc.open();doc.write(head+'</body></html>');doc.close();
      const pages=paginate(inv,doc.body);
      return head+'<div class="inv-print"><button onclick="window.print()">Print / Save as PDF · طباعة / حفظ PDF</button></div><main id="invoicePrint">'+
        pages.map((p,i)=>pageHtml(inv,p,i+1,pages.length)).join('')+'</main></body></html>';
    }finally{frame.remove();}
  }
  /* The credit note, drawn with the invoice's own blocks on the invoice's letterhead. In print the letterhead is
     fixed, so it repeats on every page, and the empty table head and foot keep the text clear of it. */
  const SHEET_CSS=`
.cn-sheet{position:relative;isolation:isolate;width:794px;min-height:1123px;margin:0 auto;color:#1B2430;font:12px/1.45 Roboto,'Noto Sans Arabic',Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.cn-sheet *{box-sizing:border-box}
.cn-sheet [lang=ar]{font-family:'Noto Sans Arabic',Arial,sans-serif;direction:rtl;unicode-bidi:isolate}
.cn-brand{position:absolute;top:0;left:0;width:794px;height:1123px;z-index:-1}
.cn-frame{width:794px;border-collapse:collapse}
.cn-frame>thead td{height:140px}
.cn-frame>tfoot td{height:52px}
.cn-frame>tbody>tr>td{padding:0 28px;vertical-align:top}
.cn-body{display:flex;flex-direction:column;gap:10px}
.cn-body .inv-lines thead{display:table-header-group}
.cn-body .inv-lines tr,.cn-end,.cn-body .inv-parties{break-inside:avoid}
.cn-end{display:flex;flex-direction:column;gap:10px}
.cn-body .inv-totals{width:350px}
.cn-body .inv-totals>div:not(.due){grid-template-columns:auto minmax(0,1fr) auto}
.cn-body .inv-lines td.l{padding-left:6px;padding-right:2px;white-space:nowrap}
.cn-end .inv-sign{margin-top:0;padding-top:70px}
.cn-reason{border:1px solid #B9C4D4;border-left:3px solid #F47206;padding:7px 10px}
@media print{.inv-print{display:none}.cn-sheet{width:210mm;min-height:0;margin:0}.cn-brand{position:fixed}}
`;
  function creditNote(d,orig){return adjustmentNote(d,orig,false);}
  // Phase 2 debit note layout is an internal, explicitly not issued draft
  // only. It shares the approved note template; no official QR, customer
  // delivery, or printable final artifact is generated by this function.
  function debitNoteDraft(d,orig){
    if(!d||d.documentType!=='383'||d.draft!==true||!orig||d.origIrn!==orig.irn||typeof d.reason!=='string'||!d.reason.trim())throw Error('A referenced, unissued debit note draft with reason is required');
    if(!Array.isArray(d.lines)||!d.lines.length||d.lines.some(l=>!l||!Number.isFinite(Number(l.qty))||Number(l.qty)<=0||!Number.isFinite(Number(l.price))||Number(l.price)<0||!Number.isFinite(Number(l.net))||Number(l.net)<0||!Number.isFinite(Number(l.vat))||Number(l.vat)<0||!Object.hasOwn(CATRATE,l.cat)))throw Error('Invalid debit note draft lines');
    if(![d.net,d.vat,d.total].every(v=>Number.isFinite(Number(v))&&Number(v)>=0)||cents(sum(d.lines,'net'))!==cents(d.net)||cents(sum(d.lines,'vat'))!==cents(d.vat)||cents(d.net)+cents(d.vat)!==cents(d.total)||cents(d.total)<=0)throw Error('Debit note draft totals differ');
    return adjustmentNote({...d,qr:null,draft:true},orig,true);
  }
  function adjustmentNote(d,orig,debit){
    const seller=d.seller||S.company||{},buyer=d.buyer||{};
    const row=(en,value,arabic)=>'<div><span>'+en+'</span><b>'+esc(value)+'</b>'+ar(arabic)+'</div>';
    const meta=row('Issue date, time',[date(d.issueDate),d.issueTime].filter(Boolean).join(' '),'تاريخ الإصدار')+
      row('Original invoice',d.origIrn,'الفاتورة الأصلية')+(orig?.issueDate?row('Invoice date',date(orig.issueDate),'تاريخ الفاتورة'):'')+
      (orig?.cpoNo?row('Customer PO no.',orig.cpoNo,'رقم أمر الشراء'):'');
    const party=(en,arabic,name,nameAr,facts)=>'<section class="inv-party"><header><span>'+en+'</span>'+ar(arabic)+'</header><div>'+
      '<b>'+esc(name)+'</b>'+(nameAr?'<b lang="ar">'+esc(nameAr)+'</b>':'')+facts.filter(f=>f[1]).map(f=>'<p><span>'+f[0]+' '+esc(f[1])+'</span>'+ar(f[2])+'</p>').join('')+'</div></section>';
    const lines=d.lines.map((l,i)=>'<tr><td class="l">'+(i+1)+'</td><th class="l" scope="row">'+esc(l.desc)+(l.descAr?'<br>'+ar(esc(l.descAr)):'')+'</th><td>'+esc(l.unit)+
      '</td><td>'+num(l.qty)+'</td><td>'+num(l.price)+'</td><td>'+num(l.net)+'</td><td>'+num(l.vat)+'<br><small>'+(l.taxPercent??CATRATE[l.cat]*100).toFixed(0)+'%</small></td><td>'+num(Number(l.net)+Number(l.vat))+'</td></tr>').join('');
    const head=[['#','',5,'l'],['Description','الوصف',27,'l'],['Unit','الوحدة',8],['Qty','الكمية',9],['Unit price','سعر الوحدة',12],['Amount excl. VAT','قبل الضريبة',13],['VAT','الضريبة',12],['Total incl. VAT','شامل الضريبة',14]]
      .map(h=>'<th'+(h[3]?' class="l"':'')+' style="width:'+h[2]+'%">'+h[0]+(h[1]?'<br>'+ar(h[1]):'')+'</th>').join('');
    const total=(en,arabic,v)=>'<div><span>'+en+'</span>'+ar(arabic)+'<span>'+SAR+' '+num(v)+'</span></div>';
    const rates=unique(d.lines.map(l=>(l.taxPercent??CATRATE[l.cat]*100).toFixed(0)));
    const body='<div class="inv-title"><h1>'+(debit?'DRAFT DEBIT NOTE':d.draft?'DRAFT CREDIT NOTE':'CREDIT NOTE')+'</h1><div class="no">'+esc(d.irn)+'</div><div class="ar" lang="ar">'+(debit?'مسودة إشعار مدين':d.draft?'مسودة إشعار دائن':'إشعار دائن')+'</div></div>'+
      (debit?'<div class="inv-notice"><span>DRAFT – NOT CLEARED – NOT A TAX INVOICE</span>'+ar('مسودة – غير معتمدة – ليست فاتورة ضريبية')+'</div>':d.draft?'<div class="inv-notice"><span>Draft, not issued.</span>'+ar('مسودة، لم تصدر بعد.')+'</div>':'')+
      '<div class="inv-parties">'+party('Customer','العميل',buyer.name,buyer.nameAr,[['VAT no.',buyer.vat,'الرقم الضريبي'],['City',buyer.city,'المدينة']])+
        '<div class="inv-meta">'+meta+'</div></div>'+
      '<div class="cn-reason"><b>Reason | '+ar('السبب')+':</b> '+esc(d.reason)+(d.note?'<br><b>Description | '+ar('الوصف')+':</b> '+esc(d.note):'')+'</div>'+
      '<table class="inv-lines"><thead><tr>'+head+'</tr></thead><tbody>'+lines+'</tbody></table>'+
      '<div class="cn-end"><div class="inv-pay"><div class="inv-qr">'+(d.draft||!d.qr?'':invoiceQrSvg(d.qr,118))+'</div><div class="inv-totals">'+
        total('Taxable amount','المبلغ الخاضع للضريبة',d.net)+total('VAT '+(rates.length===1?rates[0]+'%':''),'ضريبة القيمة المضافة',d.vat)+
        (d.ret?total('Retention ('+d.retPct+'%)','المبلغ المحتجز',d.ret):'')+
        '<div class="due"><span>'+(debit?'Total debit':'Total credit')+'<br>'+ar(debit?'إجمالي الإشعار المدين':'إجمالي الإشعار الدائن')+'</span><b>'+SAR+' '+num(d.total)+'</b></div></div></div>'+
      '<div class="inv-words"><span>'+amountWordsEN(d.total)+'</span>'+ar(amountWordsAR(d.total))+'</div>'+
      '<div class="inv-sign"><div>For '+esc(ownSeller(seller)?'Sumou':seller.nameEn)+': name, signature, stamp</div><div>Received by customer: name, date, stamp</div></div></div>';
    return '<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8"><title>'+esc(d.irn)+'</title><style>'+css+SHEET_CSS+'</style></head><body>'+
      (debit?'':'<div class="inv-print"><button onclick="window.print()">Print / Save as PDF · طباعة / حفظ PDF</button></div>')+
      '<main class="cn-sheet"><div class="cn-brand">'+branding(seller)+'</div>'+
      '<table class="cn-frame"><thead><tr><td></td></tr></thead><tbody><tr><td><div class="cn-body">'+body+'</div></td></tr></tbody><tfoot><tr><td></td></tr></tfoot></table></main></body></html>';
  }
  window.SumouInvoicePrint={config:CONFIG,adapt,html,ownSeller,creditNote,debitNoteDraft};
})();
