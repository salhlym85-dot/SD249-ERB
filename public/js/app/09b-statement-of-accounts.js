/* Customer statement of accounts, A4 landscape (owner's specification, 26 Dec 2026).
   Two options: every transaction of a period, or only the invoices still unpaid on a date. The balance due is the
   customer's balance in the ledger; when the rows do not add up to it, nothing prints and the difference is shown.
   Parts: 1. calculation and pages, 2. rows from the ERP records, 3. the report screen. */
(function () {
  'use strict';
  var CONFIG = {
    logoUrl: SOA_LOGO,
    nameEn: 'SUMOU AL AWAEL GENERAL CONTRACTING COMPANY LTD.',
    nameAr: 'شركة سمو الاوائل للمقاولات العامة',
    cr: '7007623759',
    email: 'info@sumoua.com',
    currency: 'SAR',
    showAgeing: false,
    labels: { invoice: 'Bill', payment: 'Payment Made', credit: 'Credit Note', refund: 'Refund', adjustment: 'Adjustment' }
  };
  var PAGE_HEIGHT = 793;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  var AGES = [['Not yet due', 'غير مستحق'], ['1-30 days', '1-30 يوم'], ['31-60 days', '31-60 يوم'], ['61-90 days', '61-90 يوم'], ['Over 90 days', 'أكثر من 90 يوم']];

  var CSS = `@page { size: A4 landscape; margin: 0; }
.sl-page, .sl-page * { box-sizing: border-box; }
.sl-page { width: 1122px; height: 793px; padding: 30px 30px 22px; display: flex; flex-direction: column; overflow: hidden; break-after: page; background: #fff; color: #1B2430; font: 13px/1.45 Roboto, 'Noto Sans Arabic', Arial, sans-serif; text-align: left; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.sl-page:last-child { break-after: auto; }
.sl-page [lang=ar] { font-family: 'Noto Sans Arabic', Roboto, Arial, sans-serif; unicode-bidi: isolate; }
.sl-grid { display: grid; grid-template-columns: minmax(0, 1fr) 350px; column-gap: 18px; }
.sl-co { display: flex; gap: 18px; align-items: center; }
.sl-co img { width: 158px; height: auto; display: block; }
.sl-co h2 { margin: 0; font-size: 15px; line-height: 1.35; font-weight: 700; color: #062E63; white-space: nowrap; text-align: left; }
.sl-co p { margin: 2px 0 0; font-size: 12.5px; line-height: 1.5; }
.sl-title { margin-left: -160px; text-align: right; }
.sl-title h1 { margin: 0; font-size: 22px; line-height: 1.35; font-weight: 700; color: #062E63; white-space: nowrap; }
.sl-title p { margin: 2px 0 0; }
.sl-box { border: 1px solid #9FB0C6; border-radius: 6px; overflow: hidden; }
.sl-box > header { padding: 5px 11px; background: #E8EDF4; border-bottom: 1px solid #9FB0C6; color: #062E63; font-size: 14px; font-weight: 700; }
.sl-cust { margin-top: 14px; align-self: end; }
.sl-cust > header { display: flex; justify-content: space-between; }
.sl-cust > div { padding: 5px 11px; }
.sl-cust p { display: flex; justify-content: space-between; gap: 16px; margin: 0; line-height: 1.5; }
.sl-cust p > * { min-width: 0; overflow-wrap: anywhere; }
.sl-sum { margin-top: 14px; align-self: end; }
.sl-sum > div { display: flex; justify-content: space-between; margin: 0 11px; padding: 4px 0; border-top: 1px solid #D5DCE6; }
.sl-sum > header + div { border-top: 0; }
.sl-sum i { display: inline-block; width: 4px; height: 4px; margin-right: 8px; border-radius: 50%; background: #F47206; vertical-align: 3px; }
.sl-sum > .sl-due { margin: 0; padding: 5px 11px; background: #E8EDF4; border-top: 1px solid #9FB0C6; font-weight: 700; color: #062E63; }
.sl-page table { width: 100%; margin: 20px 0 0; border-collapse: collapse; table-layout: fixed; }
.sl-page th { padding: 6px 8px; background: #062E63; color: #fff; font-size: 13px; font-weight: 500; text-align: left; white-space: nowrap; }
.sl-page td { padding: 6px 8px; background: #fff; border-bottom: 1px solid #D5DCE6; font-size: 13px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
.sl-page tbody tr.sl-alt td { background: #F1F5F9; }
.sl-page tbody tr.sl-carry td { background: #E8EDF4; font-weight: 700; color: #062E63; }
.sl-page .n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.sl-page tr.sl-total td { padding-top: 9px; background: #fff; border-top: 1.5px solid #9FB0C6; border-bottom: 0; font-weight: 700; color: #062E63; }
.sl-page table.sl-age { margin-top: 10px; }
.sl-foot { margin-top: auto; padding-top: 9px; display: flex; justify-content: space-between; border-top: 1.5px solid #F47206; font-size: 11.5px; }
html,body{margin:0;padding:0;background:#fff}
.sl-page{margin:0 auto}
.sl-print{display:flex;justify-content:center;padding:8px;background:#e8edf4}
.sl-print button{border:0;background:#062e63;color:#fff;padding:9px 18px;border-radius:5px;cursor:pointer}
@media print{.sl-print{display:none}.sl-page{margin:0}}
`;

  function esc(v) {
    return String(v === null || v === undefined || v === '' ? '-' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function ar(t) { return '<span lang="ar" dir="rtl">' + t + '</span>'; }
  function cents(v) {
    var n = Number(v || 0);
    if (!isFinite(n)) { throw new Error('Amount is not a number: ' + v); }
    return Math.round(n * 100);
  }
  function money(c) { return (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function parts(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m || +m[2] < 1 || +m[2] > 12) { throw new Error('Date must be YYYY-MM-DD: ' + iso); }
    return m;
  }
  function date(iso) { var m = parts(iso); return m[3] + ' ' + MONTHS[m[2] - 1] + ' ' + m[1]; }
  function dateAr(iso) { var m = parts(iso); return m[3] + ' ' + MONTHS_AR[m[2] - 1] + ' ' + m[1]; }
  function days(iso) { var m = parts(iso); return Date.UTC(+m[1], m[2] - 1, +m[3]) / 86400000; }

  /* All calculations are done in halalas (whole numbers). */
  function calculate(d) {
    parts(d.from); parts(d.to);
    if (d.from > d.to) { throw new Error('"From" date is after "To" date.'); }
    if (d.ledgerBalance === undefined || d.ledgerBalance === null) { throw new Error('ledgerBalance is missing.'); }
    if (d.mode === 'outstanding') { return outstanding(d); }
    if (d.mode !== 'all') { throw new Error('mode must be "all" or "outstanding".'); }
    var run = cents(d.openingBalance), c = { opening: run, billed: 0, paid: 0, credit: 0, adjust: 0, rows: [] };
    d.transactions.map(function (t, i) { return { t: t, i: i }; })
      .sort(function (a, b) { return a.t.date < b.t.date ? -1 : a.t.date > b.t.date ? 1 : a.i - b.i; })
      .forEach(function (x) {
        var t = x.t, a = cents(t.amount);
        parts(t.date);
        if (t.date < d.from || t.date > d.to) { throw new Error('Transaction ' + t.reference + ' is outside the period.'); }
        if (!CONFIG.labels[t.type]) { throw new Error('Unknown transaction type: ' + t.type); }
        if (a <= 0) { throw new Error('Amount must be above zero on ' + t.reference + '.'); }
        var adds = t.type === 'invoice' || t.type === 'refund' || (t.type === 'adjustment' && t.adds);
        run += adds ? a : -a;
        if (t.type === 'invoice') { c.billed += a; }
        if (t.type === 'payment') { c.paid += a; }
        if (t.type === 'refund') { c.paid -= a; }
        if (t.type === 'credit') { c.credit += a; }
        if (t.type === 'adjustment') { c.adjust += adds ? a : -a; }
        c.rows.push({ date: t.date, label: CONFIG.labels[t.type], details: details(t, a), plus: adds ? a : 0, minus: adds ? 0 : a, run: run });
      });
    c.balance = run;
    if (cents(d.ledgerBalance) !== run) { throw new Error('Statement balance ' + money(run) + ' does not match the customer ledger ' + money(cents(d.ledgerBalance)) + '.'); }
    return c;
  }
  /* Every invoice still unpaid on the "To" date, whatever its invoice date. */
  function outstanding(d) {
    if (!d.openInvoices) { throw new Error('openInvoices is missing.'); }
    var c = { open: true, billed: 0, paid: 0, free: 0, count: 0, rows: [] }, bal = 0;
    d.openInvoices.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }).forEach(function (i) {
      var a = cents(i.amount), p = cents(i.paid), late = days(d.to) - days(i.dueDate);
      if (i.date > d.to) { throw new Error('Invoice ' + i.reference + ' is after the "To" date.'); }
      if (a - p <= 0) { throw new Error('Invoice ' + i.reference + ' is not outstanding.'); }
      c.billed += a; c.paid += p; bal += a - p; c.count++;
      c.rows.push({ date: i.date, label: CONFIG.labels.invoice, plus: a, minus: p, run: a - p,
        details: i.reference + ' - due on ' + date(i.dueDate) + (late > 0 ? ' (' + late + (late === 1 ? ' day' : ' days') + ' overdue)' : ''), sum: [c.billed, c.paid, bal] });
    });
    /* Ledger entries without an invoice (opening balance or manual journal), so they are not taken for payments. */
    c.adjust = cents(d.adjustments);
    if (c.adjust) { bal += c.adjust; c.rows.push({ date: '', label: CONFIG.labels.adjustment, details: 'Ledger entries not linked to an invoice', plus: Math.max(c.adjust, 0), minus: Math.max(-c.adjust, 0), run: c.adjust, sum: [c.billed + Math.max(c.adjust, 0), c.paid, bal] }); }
    c.balance = cents(d.ledgerBalance);
    c.free = bal - c.balance;
    if (c.free < 0) { throw new Error('Outstanding invoices ' + money(bal) + ' are lower than the customer ledger ' + money(c.balance) + '. An invoice is missing.'); }
    if (c.free) { c.rows.push({ date: '', label: 'Unapplied Payments', details: 'Received, not yet matched to an invoice', plus: 0, minus: c.free, run: -c.free, sum: [c.billed + Math.max(c.adjust, 0), c.paid + c.free, c.balance] }); }
    return c;
  }
  function details(t, a) {
    if (t.details) { return t.details; }
    if (t.type === 'invoice') { return t.reference + (t.dueDate ? ' - due on ' + date(t.dueDate) : ''); }
    var s = CONFIG.currency + ' ' + money(a);
    if (t.type === 'payment') { return t.reference ? s + ' for payment of ' + t.reference : s + ' in excess payments'; }
    return t.type === 'credit' ? 'Credit note ' + t.reference : s + ' refunded, ' + t.reference;
  }

  function both(en, arabic) { return '<p><span>' + en + '</span>' + (arabic && arabic !== '-' ? ar(arabic) : '') + '</p>'; }

  function top(d, c, first) {
    var p = d.customer, o = d.seller, line = function (en, arabic, v) { return '<div><span><i></i>' + en + ' / ' + ar(arabic) + '</span><span>' + v + '</span></div>'; };
    var s = function (en, arabic, v) { return line(en, arabic, CONFIG.currency + ' ' + money(v)); };
    var h = '<div class="sl-grid"><div class="sl-co">' + (o.logo ? '<img alt="Sumou logo" src="' + esc(o.logo) + '">' : '') + '<div><h2>' + esc(o.nameEn) + '</h2><h2 lang="ar" dir="rtl">' + esc(o.nameAr) +
      '</h2><p>C.R. No. / ' + ar('رقم السجل التجاري') + ' : ' + esc(o.cr) + '</p><p>Email / ' + ar('البريد الإلكتروني') + ' : ' + esc(o.email) + '</p></div></div>' +
      '<div class="sl-title"><h1>STATEMENT OF ACCOUNTS | ' + ar('كشف حساب') + '</h1><p>' + (c.open ? 'Outstanding invoices as at ' + date(d.to) + ' / ' + ar('الفواتير غير المسددة حتى ' + dateAr(d.to))
        : date(d.from) + ' To ' + date(d.to) + ' / ' + ar('من ' + dateAr(d.from) + ' إلى ' + dateAr(d.to))) + '</p></div></div>';
    if (!first) { return h; }
    return h + '<div class="sl-grid"><div class="sl-box sl-cust"><header><span>CUSTOMER</span>' + ar('العميل') + '</header><div>' +
      both('<b>' + esc(p.nameEn) + '</b>', p.nameAr && '<b>' + esc(p.nameAr) + '</b>') +
      (p.contactEn ? both('Attn: ' + esc(p.contactEn), p.contactAr && 'عناية: ' + esc(p.contactAr)) : '') +
      (p.addressEn ? both(esc(p.addressEn), esc(p.addressAr || '')) : '') +
      (p.vat ? both('VAT No.: ' + esc(p.vat), 'الرقم الضريبي') : '') + (p.cr ? both('C.R. No.: ' + esc(p.cr), 'رقم السجل التجاري') : '') + '</div></div>' +
      '<div class="sl-box sl-sum"><header>Account Summary | ' + ar('ملخص الحساب') + '</header>' + (c.open ? line('Outstanding Invoices', 'الفواتير غير المسددة', c.count) : s('Opening Balance', 'الرصيد الافتتاحي', c.opening)) + s('Billed Amount', 'المبلغ المفوتر', c.billed) +
      (c.credit ? s('Credit Notes', 'إشعارات دائنة', c.credit) : '') + (c.open ? '' : s('Amount Paid', 'المبلغ المدفوع', c.paid)) + (c.adjust ? s('Adjustments', 'تسويات', c.adjust) : '') + (c.free ? s('Unapplied Payments', 'دفعات غير مخصصة', c.free) : '') +
      '<div class="sl-due"><span>Balance Due / ' + ar('الرصيد المستحق') + '</span><span>' + CONFIG.currency + ' ' + money(c.balance) + '</span></div></div></div>';
  }

  function ageing(d, c) {
    if (!CONFIG.showAgeing) { return ''; }
    if (!d.openInvoices) { throw new Error('openInvoices is needed when ageing is on.'); }
    var a = [0, 0, 0, 0, 0], sum = 0, end = days(d.to);
    d.openInvoices.forEach(function (i) {
      var late = end - days(i.dueDate), v = cents(i.amount) - cents(i.paid);
      a[late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : late <= 90 ? 3 : 4] += v; sum += v;
    });
    var free = c.balance - sum - (c.adjust || 0);
    if (free > 0) { throw new Error('Ageing total is lower than the balance due. Check openInvoices.'); }
    var th = function (e, r) { return '<th scope="col" class="n">' + e + '<br>' + ar(r) + '</th>'; }, td = function (v) { return '<td class="n">' + money(v) + '</td>'; };
    return '<table class="sl-age"><thead><tr>' + AGES.map(function (x) { return th(x[0], x[1]); }).join('') + (c.adjust ? th('Adjustments', 'تسويات') : '') + (free ? th('Unapplied payments', 'دفعات غير مخصصة') : '') + th('Balance Due', 'الرصيد المستحق') +
      '</tr></thead><tbody><tr>' + a.map(td).join('') + (c.adjust ? td(c.adjust) : '') + (free ? td(free) : '') + td(c.balance) + '</tr></tbody></table>';
  }

  function tr(cls, cells) {
    return '<tr class="' + cls + '">' + cells.map(function (x, i) { return '<td' + (i > 2 ? ' class="n"' : '') + '>' + x + '</td>'; }).join('') + '</tr>';
  }
  function page(d, c, from, to, no, count, last) {
    /* "Outstanding only" has no Credit column (index 4). */
    var keep = function (x, i) { return !c.open || i !== 4; };
    var row = function (cls, cells) { return tr(cls, cells.filter(keep)); };
    var out = '', carry = function (k, label, where) {
      var x = c.rows[k];
      return row('sl-carry', ['', label, where].concat(c.open ? x.sum.map(money) : ['', '', money(x.run)]));
    };
    if (from) { out += carry(from - 1, 'Brought forward', 'From page ' + (no - 1)); }
    else if (c.open) { out += c.rows.length ? '' : row('', ['', 'No outstanding invoices', '', '', '', money(0)]); }
    else { out += row('', [date(d.from), '***Opening Balance***', '', '', '', money(c.opening)]); }
    for (var i = from; i < to; i++) {
      var r = c.rows[i];
      out += row((i % 2 === 1) === !!c.open ? 'sl-alt' : '', [r.date ? date(r.date) : '', esc(r.label), esc(r.details), r.plus ? money(r.plus) : '', r.minus ? money(r.minus) : '', money(r.run)]);
    }
    out += last ? '<tr class="sl-total"><td colspan="' + (c.open ? 4 : 5) + '" class="n">Balance Due / ' + ar('الرصيد المستحق') + '</td><td class="n">' + CONFIG.currency + ' ' + money(c.balance) + '</td></tr>'
      : carry(to - 1, 'Carried forward', 'To page ' + (no + 1));
    var w = c.open ? [14.5, 14.5, 41, 15, 15] : [14.5, 14.5, 30, 13, 15, 13], heads = [['Date', 'التاريخ'], ['Transactions', 'المعاملات'], ['Details', 'البيان'], ['Debit', 'مدين'], ['Credit', 'دائن'], ['Balance', 'الرصيد']].filter(keep);
    return '<section class="sl-page">' + top(d, c, no === 1) + '<table><thead><tr>' + heads.map(function (h, i) {
      return '<th scope="col"' + (i > 2 ? ' class="n"' : '') + ' style="width:' + w[i] + '%">' + h[0] + ' / ' + ar(h[1]) + '</th>';
    }).join('') + '</tr></thead><tbody>' + out + '</tbody></table>' + (last ? ageing(d, c) : '') + '<footer class="sl-foot"><span>' + esc(d.seller.nameEn) + ' | C.R. No.: ' + esc(d.seller.cr) + ' | Email: ' + esc(d.seller.email) +
      '</span><span>Page ' + no + ' of ' + count + '</span></footer></section>';
  }

  /* Measures real heights in the browser, so long details never cut a row. */
  function paginate(d, c, mount) {
    var box = mount.ownerDocument.createElement('div'), pages = [], from = 0, n = c.rows.length;
    box.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden';
    mount.appendChild(box);
    function fits(a, b, last) {
      box.innerHTML = page(d, c, a, b, pages.length + 1, 99, last);
      var p = box.firstChild; p.style.height = 'auto';
      return p.getBoundingClientRect().height + 14 <= PAGE_HEIGHT;
    }
    try {
      for (;;) {
        if (fits(from, n, true)) { pages.push([from, n]); return pages; }
        var to = from;
        while (to < n && fits(from, to + 1, false)) { to++; }
        if (to === n) { to--; }
        if (to <= from) { throw new Error('One entry is too long to fit on a page.'); }
        pages.push([from, to]); from = to;
      }
    } finally { box.remove(); }
  }

  /* The finished document: pages are measured in a hidden frame with its own fonts and styles, then returned as HTML. */
  async function html(d, print) {
    var c = calculate(d), frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:-9999px;top:0;width:1200px;height:800px;visibility:hidden;border:0';
    document.body.append(frame);
    try {
      var doc = frame.contentDocument, style = SOA_FONTS.map(function (f) {
        return "@font-face{font-family:'" + f[0] + "';font-weight:" + f[1] + ";src:url(data:font/woff2;base64," + f[2] + ") format('woff2')}";
      }).join('') + CSS;
      var head = '<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8"><title>Statement of Accounts - ' + esc(d.customer.nameEn) + '</title><style>' + style + '</style></head><body>';
      doc.open(); doc.write(head + '</body></html>'); doc.close();
      await Promise.all(SOA_FONTS.map(function (f) { return doc.fonts.load(f[1] + " 13px '" + f[0] + "'", f[0] === 'Roboto' ? 'A1' : 'ا'); }));
      if (d.seller.logo) { var logo = new Image(); logo.src = d.seller.logo; await logo.decode(); }
      var p = paginate(d, c, doc.body);
      return head + '<div class="sl-print"><button onclick="window.print()">Print / Save as PDF · طباعة / حفظ PDF</button></div><main id="soa">' +
        p.map(function (x, i) { return page(d, c, x[0], x[1], i + 1, p.length, i === p.length - 1); }).join('') + '</main>' +
        (print ? '<script>document.fonts.ready.then(function(){window.focus();window.print()})<\/script>' : '') + '</body></html>';
    } finally { frame.remove(); }
  }
  window.SumouSoaLandscape = { config: CONFIG, calculate: calculate, html: html };
})();

/* ---------- 2. rows from the ERP records ---------- */
const soaMsg=(en,ar)=>ERPText.language==='ar'?ar:en;
const SOA_ACCOUNTS=['1200','1210','2290'];
const SOA_TYPE={'Tax invoice':'invoice','Simplified invoice':'invoice','Receipt':'payment','Customer advance':'payment','Credit note':'credit','Credit note refund':'refund','Advance refund':'refund','Journal entry':'adjustment'};
/* Entries on the customer's accounts that no invoice, receipt, credit note or refund explains: opening balances, manual
   journals and archived-year summaries. A corrected receipt and its reversal cancel out and are left out together. */
function customerJournalEvents(id){
  const known=new Set(),add=(...v)=>v.forEach(x=>x&&known.add(String(x)));
  (S.invoices||[]).forEach(i=>{if(i.customerId!==id)return;add(i.jeId,i.id);(i.payments||[]).forEach(p=>add(p.jeId,p.paymentNo));});
  (S.creditNotes||[]).forEach(n=>n.customerId===id&&add(n.jeId));
  (S.payments||[]).forEach(p=>p.kind==='in'&&p.partnerId===id&&add(p.jeId,p.id));
  [...(S.advanceApplications||[]),...(S.advanceRefunds||[])].forEach(a=>a.kind==='in'&&a.partnerId===id&&add(a.jeId));
  const explained=j=>known.has(String(j.id))||(j.source==='REF'&&/^Refund – credit note/.test(j.memo||''));
  const byId=new Map((S.journal||[]).map(j=>[j.id,j])),out=[];
  for(const j of S.journal||[]){
    if(explained(j))continue;
    const twin=byId.get(j.reversedBy||j.reversalOf);
    if(twin&&twin.date===j.date&&!explained(twin))continue;
    const net=r2((j.lines||[]).filter(l=>(l.partner||l.partnerId)===id&&SOA_ACCOUNTS.includes(String(l.account))).reduce((n,l)=>n+(Number(l.debit)||0)-(Number(l.credit)||0),0));
    if(net)out.push({date:j.date,type:'Journal entry',ref:j.id,desc:j.memo||'',debit:Math.max(net,0),credit:Math.max(-net,0)});
  }
  return out;
}
function customerStatementEvents(id){
  return [...partyEvents('cust',id),...customerJournalEvents(id)].sort((a,b)=>String(a.date).localeCompare(String(b.date)));
}
function soaSeller(){
  const c=S.company||{},cfg=SumouSoaLandscape.config,vat=String(c.vatNo||'').trim();
  if(!vat||vat===LETTERHEAD_BUILTIN_VAT)return {nameEn:cfg.nameEn,nameAr:cfg.nameAr,cr:cfg.cr,email:cfg.email,logo:cfg.logoUrl};
  return {nameEn:c.nameEn,nameAr:c.nameAr,cr:c.crn,email:c.email,logo:''};
}
/* mode: 'all' (every transaction from-to) or 'outstanding' (invoices unpaid on the "to" date). */
function soaLandscapeData(customerId,mode,from,to,ledgerBalance=foPartyLedgerBalance('cust',customerId,to)){
  const p=(S.customers||[]).find(x=>x.id===customerId);
  if(!p)throw Error(soaMsg('Choose a customer first.','اختر العميل أولاً.'));
  if(!validDate(to)||(mode==='all'&&!validDate(from)))throw Error(soaMsg('Enter the statement dates.','أدخل تواريخ الكشف.'));
  if(mode!=='all')from=to;
  if(from>to)throw Error(soaMsg('The "From" date is after the "To" date.','تاريخ البداية بعد تاريخ النهاية.'));
  const invoices=(S.invoices||[]).filter(i=>i.customerId===customerId),due={};invoices.forEach(i=>{due[i.no]=i.due||i.date;});
  const events=customerStatementEvents(customerId).filter(e=>r2(e.debit)||r2(e.credit));
  const net=list=>r2(list.reduce((n,e)=>n+(Number(e.debit)||0)-(Number(e.credit)||0),0));
  return {mode,from,to,ledgerBalance,seller:soaSeller(),
    customer:{nameEn:p.name,nameAr:p.nameAr,contactEn:p.attention,addressEn:[p.address,p.city&&!String(p.address||'').includes(p.city)?p.city:''].filter(Boolean).join(', '),addressAr:p.addressAr,vat:p.vatNo,cr:p.crn||p.crNo},
    openingBalance:net(events.filter(e=>e.date<from)),
    transactions:events.filter(e=>e.date>=from&&e.date<=to).map(e=>{
      const type=SOA_TYPE[e.type];if(!type)throw Error('Unknown ERP transaction type: '+e.type);
      return {date:e.date,type,adds:e.debit>0,reference:e.type==='Customer advance'?'':e.ref,dueDate:type==='invoice'?due[e.ref]:'',amount:e.debit||e.credit,
        details:type==='adjustment'?[e.ref,e.desc].filter(Boolean).join(' - '):''};}),
    adjustments:net(events.filter(e=>e.type==='Journal entry'&&e.date<=to)),
    openInvoices:invoices.filter(i=>documentOutstandingAt('cust',i,to)>0.005).map(i=>({date:i.date,reference:i.no,dueDate:i.due||i.date,amount:i.total,paid:r2(i.total-documentOutstandingAt('cust',i,to))}))};
}

/* ---------- 3. the report screen: Accounting › Reports › Statement of accounts ---------- */
function soaState(){return {id:stm.id||'',show:stm.show==='outstanding'?'outstanding':'all',from:stm.from||S.fyStart||'',to:stm.to||today()};}
function soaOpen(id){
  stm={...stm,kind:'cust',letters:false,...(id===undefined?{}:{id})};rep.type='soa';
  if(typeof rcUi!=='undefined')rcUi.menu=false;
  go('rep','accounting');
}
function soaSet(form){const f=Object.fromEntries(new FormData(form));stm={...stm,kind:'cust',letters:false,id:f.id||'',show:f.show,from:f.from??stm.from,to:f.to||''};render();}
function soaPick(id){stm={...stm,kind:'cust',letters:false,id};render();}
const soaCurrent=()=>{const s=soaState();return soaLandscapeData(s.id,s.show,s.from,s.to);};
async function soaPrint(){
  let data;try{data=soaCurrent();SumouSoaLandscape.calculate(data);}catch(e){toast(e.message,true);return false;}
  // The window opens inside the click, before the pages are measured, so the browser does not block it.
  const w=window.open('','_blank');if(!w){toast(soaMsg('Pop-up blocked – allow pop-ups to print','النافذة المنبثقة محظورة، اسمح بها للطباعة'),true);return false;}
  try{const html=await SumouSoaLandscape.html(data,true);w.document.write(html);w.document.close();return true;}
  catch(e){w.close();toast(e.message,true);return false;}
}
/* The statement as shown on the screen, as rows of a sheet; without a customer, all customers with their ageing. */
function soaSheet(d,c){
  const open=!!c.open,m=v=>r2(v/100),blank=['','','','','',''];
  const row=(date,label,details,debit,credit,balance)=>open?[date,label,details,debit,balance]:[date,label,details,debit,credit,balance];
  const line=(label,v)=>[label,v];
  return [[d.seller.nameEn],['Statement of Accounts'],[open?'Outstanding invoices as at '+d.to:d.from+' to '+d.to],['Customer',d.customer.nameEn||''],['VAT No.',d.customer.vat||''],['C.R. No.',d.customer.cr||''],[],
    ...soaSummary(c).map(([en,,v,count])=>line(en,count?v:m(v))),[],
    row('Date','Transactions','Details','Debit (SAR)','Credit (SAR)','Balance (SAR)'),
    ...(open?[]:[row(d.from,'Opening Balance','','','',m(c.opening))]),
    ...c.rows.map(x=>row(x.date,x.label,x.details,x.plus?m(x.plus):'',x.minus?m(x.minus):'',m(x.run))),
    row(...blank.slice(0,2),'Balance Due','','',m(c.balance))];
}
function soaExcel(){
  const s=soaState();
  try{
    if(!s.id)return statementXlsx(statementModel({id:'',from:'',to:s.to,only:true}));
    const d=soaCurrent(),c=SumouSoaLandscape.calculate(d);
    sheetsXlsx('Statement of Accounts - '+String(d.customer.nameEn||'').replace(/[\\/:*?"<>|]+/g,' ').trim()+' - '+d.to+'.xlsx',[['Statement',soaSheet(d,c)]]);
  }catch(e){toast(e.message,true);}
}
// [English, Arabic, value in halalas, true when it is a count]
function soaSummary(c){
  return [c.open?['Outstanding Invoices','الفواتير غير المسددة',c.count,true]:['Opening Balance','الرصيد الافتتاحي',c.opening],['Billed Amount','المبلغ المفوتر',c.billed],
    ...(c.credit?[['Credit Notes','إشعارات دائنة',c.credit]]:[]),...(c.open?[]:[['Amount Paid','المبلغ المدفوع',c.paid]]),...(c.adjust?[['Adjustments','تسويات',c.adjust]]:[]),
    ...(c.free?[['Unapplied Payments','دفعات غير مخصصة',c.free]]:[]),['Balance Due','الرصيد المستحق',c.balance]];
}
/* The report on the screen: an ordinary page of the ERP. The A4 layout is used only for the PDF. */
function soaView(){
  const T=soaMsg;let d,c;
  try{d=soaCurrent();c=SumouSoaLandscape.calculate(d);}catch(e){return `<p class="banner" role="alert" data-soa-error>${esc(e.message)}</p>`;}
  const n=v=>`<td class="n">${v===''?'':fmt(v/100)}</td>`,p=d.customer,open=!!c.open;
  const label={Bill:'فاتورة',Invoice:'فاتورة','Payment Made':'دفعة','Payment Received':'دفعة مستلمة','Credit Note':'إشعار دائن',Refund:'استرداد',Adjustment:'تسوية','Unapplied Payments':'دفعات غير مخصصة'};
  const row=(date,name,details,debit,credit,balance,cls='')=>`<tr${cls?` class="${cls}"`:''}><td>${esc(date)}</td><td>${esc(name)}</td><td>${esc(details)}</td>${n(debit)}${open?'':n(credit)}${n(balance)}</tr>`;
  const info=[p.contactEn&&T('Attn','عناية')+': '+p.contactEn,p.addressEn,p.vat&&T('VAT No.','الرقم الضريبي')+': '+p.vat,p.cr&&T('C.R. No.','رقم السجل التجاري')+': '+p.cr].filter(Boolean);
  const head=[['Date','التاريخ'],['Transactions','المعاملات'],['Details','البيان'],['Debit','مدين'],...(open?[]:[['Credit','دائن']]),['Balance','الرصيد']];
  return `<div data-soa-view><div class="rc-result-head"><div><h3>${esc(ERPText.language==='ar'&&p.nameAr||p.nameEn)}</h3><p class="muted">${info.map(esc).join(' · ')}</p></div>
      <p class="muted">${esc(open?T('Outstanding invoices as at','الفواتير غير المسددة حتى')+' '+d.to:d.from+' — '+d.to)}</p></div>
    <div class="rc-tiles">${soaSummary(c).map(([en,ar,v,count])=>`<div><small>${esc(T(en,ar))}</small><b>${count?v:'SAR '+fmt(v/100)}</b></div>`).join('')}</div>
    <div class="regscroll"><table class="od-table" data-soa-rows><thead><tr>${head.map(([en,ar],i)=>`<th${i>2?' class="n"':''}>${esc(T(en,ar))}</th>`).join('')}</tr></thead><tbody>
      ${open?'':row(d.from,T('Opening balance','الرصيد الافتتاحي'),'','','',c.opening)}${c.rows.map(x=>row(x.date,T(x.label,label[x.label]||x.label),x.details,x.plus||'',x.minus||'',x.run)).join('')}
      ${c.rows.length||!open?'':`<tr><td colspan="5" class="muted">${esc(T('No outstanding invoices','لا توجد فواتير غير مسددة'))}</td></tr>`}
      <tr class="tot"><td colspan="${open?4:5}">${esc(T('Balance Due','الرصيد المستحق'))}</td><td class="n">SAR ${fmt(c.balance/100)}</td></tr></tbody></table></div></div>`;
}
function soaCustomerList(s){
  let list;try{list=statementModel({id:'',from:'',to:s.to,only:true});}catch(e){return `<p class="banner">${esc(e.message)}</p>`;}
  const totals=ageCols.slice(1).map((_,i)=>r2(list.reduce((n,x)=>n+x.age[i+1],0)));
  const cells=a=>a.map(v=>`<td class="n">${fmt(v)}</td>`).join('');
  return `<h3>${esc(soaMsg('All customers with a balance','كل العملاء ذوي الأرصدة'))} · ${esc(s.to)}</h3><div class="regscroll"><table class="od-table" data-soa-list><thead><tr>${ageCols.map((h,i)=>`<th${i?' class="n"':''}>${esc(ERPText.text(h))}</th>`).join('')}<th></th></tr></thead><tbody>${
    list.map(x=>`<tr><td><b>${esc(x.p.name)}</b></td>${cells(x.age.slice(1))}<td><button type="button" class="ghost" onclick="soaPick('${esc(x.p.id)}')">${esc(soaMsg('Statement','كشف حساب'))}</button></td></tr>`).join('')||`<tr><td colspan="${ageCols.length+1}" class="muted">${esc(soaMsg('No customer has a balance on this date.','لا يوجد عميل له رصيد في هذا التاريخ.'))}</td></tr>`
  }<tr class="tot"><td>${esc(soaMsg('Total','الإجمالي'))}</td>${cells(totals)}<td></td></tr></tbody></table></div>`;
}
function soaScreen(){
  const s=soaState(),T=soaMsg,opt=(v,l,on)=>`<option value="${esc(v)}" ${on?'selected':''}>${esc(l)}</option>`;
  return `<form class="card rc-card noprint" id="soaForm" onsubmit="soaSet(this);return false" onchange="soaSet(this)"><div class="rc-grid">
     <label>${esc(T('Customer','العميل'))}<select name="id" aria-label="${esc(T('Customer','العميل'))}">${opt('',T('Choose a customer…','اختر العميل…'),!s.id)}${(S.customers||[]).map(p=>opt(p.id,p.name,p.id===s.id)).join('')}</select></label>
     <label>${esc(T('Show','عرض'))}<select name="show">${opt('all',T('All transactions','كل المعاملات'),s.show==='all')}${opt('outstanding',T('Outstanding only','غير المسددة فقط'),s.show==='outstanding')}</select></label>
     ${s.show==='all'?`<label>${esc(T('From','من'))}<input type="date" name="from" value="${esc(s.from)}" required></label>`:''}
     <label>${esc(T('To','إلى'))}<input type="date" name="to" value="${esc(s.to)}" required></label></div>
    <div class="rc-actions"><button type="button" class="ghost" onclick="stm={...stm,kind:'sup',id:'',letters:false};go('stm')">${esc(T('Supplier statements','كشوف الموردين'))}</button><button type="button" class="ghost" onclick="stm={...stm,letters:true};go('stm')">${esc(T('Letters','الخطابات'))}</button><span></span>
     <button type="button" class="ghost" ${s.id?'':'disabled'} onclick="openEmailSoa()">${esc(T('Email','بريد إلكتروني'))}</button><button type="button" class="ghost" data-soa-pdf ${s.id?'':'disabled'} onclick="soaPrint()">${esc(T('Export PDF','تصدير PDF'))}</button><button type="button" class="ghost" data-soa-excel onclick="soaExcel()">${esc(T('Export Excel','تصدير Excel'))}</button><button type="submit" data-soa-show>${esc(T('View','عرض'))}</button></div></form>
   <section class="card">${s.id?soaView():soaCustomerList(s)}</section>`;
}
