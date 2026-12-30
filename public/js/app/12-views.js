/* ---------- views ---------- */
let dashRange = 6; // 6 or 12 months

function setDashRange(n) {
  dashRange = n;
  render();
}

// "By activity": revenue and expenses of the last 12 months, classified from each document line with the system's own
// service rule (wfService: the order type, a time unit such as hours, days or months, or a rental/service product):
// equipment rental and services, material supply, and general (lines that are neither, and employee expenses).
// Nothing has to be entered; amounts exclude VAT.
const DASH_ACT = [['rental', 'Equipment rental & services', 'تأجير المعدات والخدمات'], ['materials', 'Material supply', 'توريد المواد'], ['general', 'General', 'عام']];
function dashLineActivity(l, so) {
  if (so && so.kind === 'service') return 'rental';
  if (typeof wfService === 'function' && wfService(so || {}, l)) return 'rental';
  const it = l.itemId && (S.items || []).find(x => x.id === l.itemId);
  if (it?.type === 'material' || so) return 'materials';
  return 'general';
}
const dashLineNet = l => Number(l.net ?? (Number(l.qty) || 0) * (Number(l.price) || 0)) || 0;
function dashActivityRows() {
  const to = today(), d = new Date(to + 'T00:00:00'); d.setMonth(d.getMonth() - 11); d.setDate(1);
  const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`, inRange = x => x && x >= from && x <= to;
  const rows = new Map(DASH_ACT.map(([key, en, ar]) => [key, { key, label: ERPText.language === 'ar' ? ar : en, revenue: 0, expense: 0 }]));
  const soOf = id => (S.salesOrders || []).find(s => s.id === id), poOf = id => (S.purchaseOrders || []).find(p => p.id === id);
  const add = (doc, so, field, sign = 1) => { for (const l of doc.lines || []) rows.get(dashLineActivity(l, so))[field] += sign * dashLineNet(l); };
  for (const i of S.invoices || []) if (inRange(i.date)) add(i, soOf(i.soId), 'revenue');
  for (const c of S.creditNotes || []) if (inRange(c.date || c.issueDate)) { const inv = (S.invoices || []).find(i => i.no === c.origIrn || i.id === c.invId); add(c, inv && soOf(inv.soId), 'revenue', -1); }
  for (const b of S.bills || []) if (inRange(b.date)) { const po = poOf(b.poId); add(b, po && soOf(po.soId), 'expense'); }
  for (const x of S.employeeExpenses || []) if (x.status === 'posted' && inRange(x.date)) rows.get('general').expense += (Number(x.amount) || 0) - (Number(x.vat) || 0);
  return { from, to, rows: [...rows.values()].map(r => { const revenue = r2(r.revenue), expense = r2(r.expense), net = r2(revenue - expense); return { ...r, revenue, expense, net, margin: revenue > 0 ? Math.round(net / revenue * 1000) / 10 : 0 }; }) };
}
const dashTip = (title, m) => `<div class="st-tip" role="tooltip"><b>${esc(title)}</b><span>${ERPText.text('Revenue')}: ${fmt(m.revenue)}</span><span>${ERPText.text('Expenses')}: ${fmt(m.expense)}</span><span>${ERPText.text('Net profit')}: ${fmt(m.net)}</span><span>${ERPText.text('Margin')}: ${m.revenue > 0 ? m.margin + '%' : '—'}</span></div>`;
function dashMonthlyTrend() {
  if (dashRange === 'act') return dashActivityTrend();
  const now = new Date(), months = [];
  for (let i = dashRange - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    const to = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}`;
    const m = sums(from, to);
    const rev = Math.max(0, sumType(m, 'revenue'));
    const exp = Math.max(0, sumType(m, 'expense'));
    const net = r2(rev - exp);
    const margin = rev > 0 ? Math.round((net / rev) * 100) : 0;
    months.push({
      label: d.toLocaleDateString('en', { month: 'short' }),
      year: d.getFullYear(),
      revenue: rev,
      expense: exp,
      net,
      margin
    });
  }
  const max = Math.max(1, ...months.flatMap(x => [x.revenue, x.expense]));
  const totRev = r2(months.reduce((s, m) => s + m.revenue, 0));
  const totExp = r2(months.reduce((s, m) => s + m.expense, 0));
  const totNet = r2(totRev - totExp);

  return `<div class="st-trend-card card">
    <div class="st-section-head">
      <div>
        <h3>${ERPText.markupLabel("Financial performance")}</h3>
        <div class="muted">Revenue, expenses & net margin · last ${dashRange} months</div>
      </div>
      <div class="st-seg">
        <button class="${dashRange === 6 ? 'on' : ''}" onclick="setDashRange(6)">6M</button>
        <button class="${dashRange === 12 ? 'on' : ''}" onclick="setDashRange(12)">12M</button>
        <button class="${dashRange === 'act' ? 'on' : ''}" onclick="setDashRange('act')">${ERPText.markupLabel("By activity")}</button>
      </div>
    </div>
    <div class="st-perf-strip">
      <div><small>${dashRange}M Revenue</small><b>${fmt(totRev)}</b></div>
      <div><small>${dashRange}M Expenses</small><b>${fmt(totExp)}</b></div>
      <div><small>${dashRange}M Net Profit</small><b class="${totNet < 0 ? 'bad' : 'good'}">${fmt(totNet)}</b></div>
    </div>
    <div class="st-legend">
      <span><i class="st-dot rev"></i>${ERPText.markupLabel("Revenue")}</span>
      <span><i class="st-dot exp"></i>${ERPText.markupLabel("Expenses")}</span>
      <span class="muted" style="margin-left:auto">SAR</span>
    </div>
    <div class="st-trend" style="grid-template-columns:repeat(${dashRange},minmax(0,1fr))">
      ${months.map(m => `
        <div class="st-month" tabindex="0">${dashTip(m.label + ' ' + m.year, m)}
          <span class="st-margin-tag ${m.net < 0 ? 'bad' : 'good'}">${m.revenue > 0 ? m.margin + '%' : '—'}</span>
          <div class="st-bars">
            <div class="st-bar rev" style="height:${Math.max(m.revenue ? 4 : 0, (m.revenue / max) * 100)}%"></div>
            <div class="st-bar exp" style="height:${Math.max(m.expense ? 4 : 0, (m.expense / max) * 100)}%"></div>
          </div>
          <b>${m.label}</b>
          <small>${fmt(m.revenue)}</small>
        </div>`).join('')}
    </div>
  </div>`;
}

function dashWorkingCapital(all) {
  const fixed = new Set(['1500', '1510']), nonCurrent = new Set(['Fixed Assets', 'Non-current Assets', 'Non-current Liabilities']);
  const type = a => (typeof otypeOf === 'function' ? otypeOf(a) : '');
  let ca = 0, cl = 0;
  for (const a of S.coa || []) {
    if (fixed.has(a.code) || nonCurrent.has(type(a))) continue;
    if (a.type === 'asset') ca += balOf(all, a.code);
    else if (a.type === 'contra' && type(a) === 'Current Assets') ca -= balOf(all, a.code);
    else if (a.type === 'liability') cl += balOf(all, a.code);
  }
  return { ca: r2(ca), cl: r2(cl), value: r2(ca - cl) };
}
function dashActivityTrend() {
  const { from, to, rows } = dashActivityRows(), max = Math.max(1, ...rows.flatMap(x => [x.revenue, x.expense]));
  const tot = rows.reduce((a, r) => ({ revenue: a.revenue + r.revenue, expense: a.expense + r.expense }), { revenue: 0, expense: 0 });
  return `<div class="st-trend-card card">
    <div class="st-section-head">
      <div><h3>${ERPText.markupLabel("Financial performance")}</h3><div class="muted">${ERPText.markupLabel("By activity · document lines of the last 12 months, excluding VAT")} (<bdi>${esc(from)} → ${esc(to)}</bdi>)</div></div>
      <div class="st-seg"><button onclick="setDashRange(6)">6M</button><button onclick="setDashRange(12)">12M</button><button class="on" onclick="setDashRange('act')">${ERPText.markupLabel("By activity")}</button></div>
    </div>
    <div class="st-perf-strip"><div><small>${ERPText.markupLabel("Revenue")}</small><b>${fmt(tot.revenue)}</b></div><div><small>${ERPText.markupLabel("Expenses")}</small><b>${fmt(tot.expense)}</b></div><div><small>${ERPText.markupLabel("Net profit")}</small><b class="${tot.revenue - tot.expense < 0 ? 'bad' : 'good'}">${fmt(r2(tot.revenue - tot.expense))}</b></div></div>
    <div class="st-legend"><span><i class="st-dot rev"></i>${ERPText.markupLabel("Revenue")}</span><span><i class="st-dot exp"></i>${ERPText.markupLabel("Expenses")}</span><span class="muted" style="margin-left:auto">SAR</span></div>
    <div class="st-trend" data-activity-chart style="grid-template-columns:repeat(${rows.length},minmax(0,1fr))">
      ${rows.map(m => `<div class="st-month" tabindex="0">${dashTip(m.label, m)}
          <span class="st-margin-tag ${m.net < 0 ? 'bad' : 'good'}">${m.revenue > 0 ? m.margin + '%' : '—'}</span>
          <div class="st-bars"><div class="st-bar rev" style="height:${Math.max(m.revenue ? 4 : 0, (m.revenue / max) * 100)}%"></div><div class="st-bar exp" style="height:${Math.max(m.expense ? 4 : 0, (m.expense / max) * 100)}%"></div></div>
          <b>${esc(m.label)}</b><small>${fmt(m.revenue)}</small></div>`).join('')}
    </div></div>`;
}
function vDash() {
  const t = today(), all = sums(null, t), ytd = sums(S.fyStart, t);
  const cashCodes = [...new Set(['1000', ...(S.journals || []).filter(j => ['bank', 'cash'].includes(j.type) && j.account).map(j => String(j.account))])].filter(c => acc(c));
  const cash = r2(cashCodes.reduce((n, c) => n + balOf(all, c), 0));
  const ar = r2(balOf(all, '1200') + balOf(all, '1210'));
  const ap = r2(payableCodes().reduce((n, c) => n + balOf(all, c), 0));
  // Working capital (IAS 1): current assets − current liabilities, by the chart's account types. Fixed and non-current
  // accounts are left out, as are the rental fleet cost and its depreciation (1500, 1510), which the fixed assets use.
  const wc = dashWorkingCapital(all);
  const workingCap = wc.value;
  const rev = sumType(ytd, 'revenue'), exp = sumType(ytd, 'expense'), net = r2(rev - exp);
  const profitMargin = rev > 0 ? ((net / rev) * 100).toFixed(1) + '%' : '0.0%';
  const vat = r2(balOf(all, '2100') - balOf(all, '1300'));

  // Aging buckets for open invoices
  const dayDiff = d => Math.floor((new Date(t + 'T00:00:00') - new Date(d + 'T00:00:00')) / 86400000);
  const aging = { current: 0, d30: 0, d60: 0, d90: 0 };
  const od = [];
  (S.invoices || []).forEach(i => {
    const out = invCalc(i).outTrade;
    if (out <= 0.005) return;
    if (!i.due || i.due >= t) aging.current = r2(aging.current + out);
    else {
      od.push(i);
      const late = dayDiff(i.due);
      if (late <= 30) aging.d30 = r2(aging.d30 + out);
      else if (late <= 60) aging.d60 = r2(aging.d60 + out);
      else aging.d90 = r2(aging.d90 + out);
    }
  });
  const odAmt = r2(aging.d30 + aging.d60 + aging.d90);
  const totalOpenAR = Math.max(0.01, aging.current + odAmt);

  // Open vendor bills
  const openBills = (S.bills || []).filter(b => r2((Number(b.total) || 0) - (Number(b.paid) || 0)) > 0.005);
  const odBills = openBills.filter(b => (b.due || b.dueDate) && (b.due || b.dueDate) < t);

  const drafts = (S.jeDrafts || []).length;
  const billReview = (typeof billDrafts === 'function' ? billDrafts() : []).filter(b => b.status === 'review').length;
  const unrec = (S.bankRecons || []).filter(r => r.status !== 'reconciled').reduce((n, r) => n + (r.lines || []).filter(l => !l.journalId).length, 0);
  const issues = companyIssues();
  const chain = chainCheck();
  const folderReady = window.ERPCloud?.active ? !!ERPCloud.state.user&&!ERPCloud.state.offline&&!ERPCloud.state.conflict&&!ERPCloud.state.locked : typeof folderHandle !== 'undefined' ? !!folderHandle && !needsReconnect : true;

  // Inventory and 7-day cash signals
  const items = stockItems(), lotRem = invLotRemMap();
  const stockVal = r2(items.reduce((s, it) => s + stkValue(it.id), 0));
  const lowItems = items.filter(it => { const q = stkQty(it.id), m = Number(it.minStock) || 0; return m > 0 && q <= m; });
  const negItems = items.filter(it => stkQty(it.id) < 0);
  const expLim = addDays(t, Number(invCfg().expiryDays) || 60);
  const expLots = (S.stockLots || []).filter(l => (lotRem.get(l.id) || 0) > 0.00001 && l.expiry && l.expiry <= expLim);
  const soon = addDays(t, 7);
  const dueSoonInv = (S.invoices || []).map(i => ({ o: invCalc(i).outTrade, due: i.due })).filter(x => x.o > 0.005 && x.due && x.due >= t && x.due <= soon);
  const dueSoonAR = r2(dueSoonInv.reduce((s, x) => s + x.o, 0));
  const apSoon = openBills.filter(b => { const d = b.due || b.dueDate; return d && d >= t && d <= soon; });
  const apSoonAmt = r2(apSoon.reduce((s, b) => s + r2((Number(b.total) || 0) - (Number(b.paid) || 0)), 0));

  const kpi = (l, v, c = '', sub = '', onClick = '') =>
    `<div class="card kpi st-kpi ${onClick ? 'st-clickable' : ''}" ${onClick ? `onclick="${onClick}"` : ''}>
      <div class="l">${l}</div>
      <div class="v ${c}">${fmt(v)}</div>
      ${sub ? `<div class="st-kpi-sub">${sub}</div>` : ''}
    </div>`;
  const kpiCount = (l, n, c = '', sub = '', onClick = '') =>
    `<div class="card kpi st-kpi st-clickable" onclick="${onClick}">
      <div class="l">${l}</div>
      <div class="v ${c}">${n}</div>
      ${sub ? `<div class="st-kpi-sub">${sub}</div>` : ''}
    </div>`;

  // Bank & Cash accounts breakdown
  const cashRows = cashCodes.map(c => {
    const a = acc(c);
    const bal = r2(balOf(all, c));
    return `<div class="st-priority-row">
      <span><b>${esc(c)}</b> · ${esc(a?.name || 'Account')}</span>
      <b class="${bal < 0 ? 'bad' : ''}">${fmt(bal)} SAR</b>
    </div>`;
  }).join('') || '<div class="muted">No cash or bank accounts configured.</div>';

  // Compliance card
  const compliance = `<div class="card st-status-card">
    <div class="st-section-head">
      <div><h3>${ERPText.markupLabel("Saudi e-invoicing readiness")}</h3><div class="muted">Company profile & hash integrity</div></div>
      <span class="pill ${issues.length || chain !== 'intact' ? 'over' : 'paid'}">${issues.length || chain !== 'intact' ? 'Attention required' : 'Checks passed'}</span>
    </div>
    <p style="margin:10px 0">${issues.length ? `<span class="bad">Missing: ${esc(issues.join('; '))}.</span>` : '<span class="good">Company profile fields are complete.</span>'}</p>
    <div class="st-status-grid">
      <div><small>${ERPText.markupLabel("Invoices")}</small><b>${S.invoices.length}</b></div>
      <div><small>${ERPText.markupLabel("Credit notes")}</small><b>${S.creditNotes.length}</b></div>
      <div><small>ICV counter</small><b>${S.icv}</b></div>
      <div><small>PIH chain</small><b class="${chain === 'intact' ? 'good' : 'bad'}">${esc(chain)}</b></div>
    </div>
  </div>`;

  // Recent entries
  const recent = S.journal.slice(-8).reverse().map(j => `
    <tr class="st-row-link" onclick="openJournal('${esc(jrnOf(j))}')">
      <td>${j.date}</td>
      <td><b>${esc(j.id)}</b></td>
      <td>${esc(jrnName(jrnOf(j)))}</td>
      <td>${esc(j.memo)}</td>
      <td class="n">${fmt(sum(j.lines, 'debit'))}</td>
    </tr>`).join('') || '<tr><td colspan="5" class="muted">No posted entries yet. Create a journal entry or load sample data to explore.</td></tr>';

  const shortcuts = [
    ['New journal entry', "newJournalEntry('')", '＋'],
    ['New sales invoice', "go('inv')", '🧾'],
    ['Record vendor bill', "go('bill')", '📥'],
    ['Trial balance', "go('tbw')", '▤'],
    ['Profit & loss', "go('pl')", '↗'],
    ['Balance sheet', "go('bsh')", '▧'],
    ['Cash forecast', "go('cashforecast')", '≋'],
    ['Calendar', "go('calendar')", '▦']
  ];

  // Optional Fleet/Rental pulse if fleet units exist
  const fleetPulse = (S.fleet && S.fleet.length) ? rentalCard() : '';

  return `
    <div class="st-dash-head">
      <div>
        <div class="st-eyebrow">SUMOU FINANCE</div>
        <h2>${ERPText.markupLabel("Finance & Accounting Dashboard")}</h2>
        <p class="muted">${ERPText.markupLabel("Monitor cash flow, profitability, receivables, payables, financial approvals, and accounting activities.")}</p>
      </div>
      <div class="st-head-right">
        <div class="st-quick-cta">
          <button onclick="newJournalEntry('')">+ Journal entry</button>
          <button class="ghost" onclick="go('inv')">${ERPText.markupLabel("+ Create Invoice")}</button>
          <button class="ghost" onclick="go('financeops')">${ERPText.markupLabel("Reconciliation & Period Close")}</button>
        </div>
        <div class="st-date">${new Date().toLocaleDateString('en', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}
          <small>FY starts ${esc(S.fyStart || 'Not configured')} · Currency: SAR</small>
        </div>
      </div>
    </div>

    <div class="st-kpi-grid">
      ${kpi('Cash & bank', cash, cash < 0 ? 'bad' : '', `${cashCodes.length} active cash/bank accounts`, "go('jrn')")}
      ${kpi('Working capital', workingCap, workingCap < 0 ? 'bad' : 'good', `${ERPText.text('Current assets')} ${fmt(wc.ca)} − ${ERPText.text('current liabilities')} ${fmt(wc.cl)}`, "go('bsh')")}
      ${kpi('Receivables balance', ar, '', `<div class="st-mini-aging" title="${esc(ERPText.text('Open invoices by days past due'))}"><span style="width:${(aging.current / totalOpenAR) * 100}%;background:#18794e"></span><span style="width:${(odAmt / totalOpenAR) * 100}%;background:#b42318"></span></div>${aging.current+odAmt>0.005?Math.round(aging.current/totalOpenAR*100):100}% ${ERPText.text('current')} · ${S.customers.length} customers`, "go('arg')")}
      ${kpi('Payables balance', ap, '', `${openBills.length} open bills (${odBills.length} overdue)`, "go('apg')")}
      ${kpi('Revenue · FY to date', rev, '', 'Posted operating revenue', "go('pl')")}
      ${kpi('Expenses · FY to date', exp, '', 'Posted operating expenses', "go('pl')")}
      ${kpi('Net profit · FY to date', net, net < 0 ? 'bad' : 'good', `Net margin: ${profitMargin}`, "go('pl')")}
      ${kpi(`Overdue invoices · ${od.length}`, odAmt, odAmt > 0 ? 'bad' : 'good', vat >= 0 ? `Net VAT payable: ${fmt(vat)}` : `Net VAT credit: ${fmt(Math.abs(vat))}`, "go('arg')")}
      ${kpi('Stock value · all warehouses', stockVal, '', `${items.length} material items`, "go('invstk')")}
      ${kpiCount('Items at or below minimum', lowItems.length, lowItems.length ? 'bad' : 'good', 'Reorder on Stock on hand', "go('invstk')")}
      ${kpiCount('Lots expired or expiring', expLots.length, expLots.length ? 'bad' : 'good', `Window ${esc(String(invCfg().expiryDays || 60))} days`, "go('invlot')")}
      ${kpiCount('Unposted journal drafts', drafts, drafts ? 'bad' : 'good', 'Review before posting', "go('je')")}
    </div>

    ${fleetPulse}

    <div class="st-dash-grid">
      <div>
        ${dashMonthlyTrend()}

        <div class="card" style="margin-bottom:15px">
          <div class="st-section-head">
            <div><h3>${ERPText.markupLabel("Receivables aging health")}</h3><div class="muted">Open customer balances by days past due</div></div>
            <button class="ghost" onclick="go('arg')">${ERPText.markupLabel("Aging report")}</button>
          </div>
          <div class="st-aging-bar">
            <span style="width:${(aging.current / totalOpenAR) * 100}%;background:#18794e" title="Current: ${fmt(aging.current)}"></span>
            <span style="width:${(aging.d30 / totalOpenAR) * 100}%;background:#e5a13a" title="1–30 days: ${fmt(aging.d30)}"></span>
            <span style="width:${(aging.d60 / totalOpenAR) * 100}%;background:#d96b27" title="31–60 days: ${fmt(aging.d60)}"></span>
            <span style="width:${(aging.d90 / totalOpenAR) * 100}%;background:#b42318" title="60+ days: ${fmt(aging.d90)}"></span>
          </div>
          <div class="st-aging-grid">
            <div><small>${ERPText.markupLabel("Current")}</small><b>${fmt(aging.current)}</b></div>
            <div><small>1–30 days</small><b class="${aging.d30 ? 'warn' : ''}">${fmt(aging.d30)}</b></div>
            <div><small>31–60 days</small><b class="${aging.d60 ? 'bad' : ''}">${fmt(aging.d60)}</b></div>
            <div><small>60+ days</small><b class="${aging.d90 ? 'bad' : ''}">${fmt(aging.d90)}</b></div>
          </div>
        </div>

        <div class="card st-shortcuts">
          <div class="st-section-head">
            <div><h3>${ERPText.markupLabel("Accounting shortcuts")}</h3><div class="muted">Jump directly to common finance workflows</div></div>
          </div>
          <div class="st-shortcut-grid">
            ${shortcuts.map(([l, js, ic]) => `<button class="ghost st-shortcut" onclick="${js}"><span>${ic}</span>${l}</button>`).join('')}
          </div>
        </div>
      </div>

      <div>
        <div class="card st-priority">
          <div class="st-section-head">
            <div><h3>${ERPText.markupLabel("Action queue")}</h3><div class="muted">Items requiring review or close</div></div>
          </div>
          <div class="st-priority-row st-clickable" onclick="go('arg')">
            <span>Overdue customer invoices</span>
            <b class="${od.length ? 'bad' : 'good'}">${od.length} (${fmt(odAmt)} SAR)</b>
          </div>
          <div class="st-priority-row st-clickable" onclick="go('arg')">
            <span>Customer invoices due in 7 days</span>
            <b>${dueSoonInv.length} (${fmt(dueSoonAR)} SAR)</b>
          </div>
          <div class="st-priority-row st-clickable" onclick="go('apg')">
            <span>Overdue vendor bills</span>
            <b class="${odBills.length ? 'bad' : 'good'}">${odBills.length}</b>
          </div>
          <div class="st-priority-row st-clickable" onclick="go('bill')">
            <span>Vendor bills due in 7 days</span>
            <b>${apSoon.length} (${fmt(apSoonAmt)} SAR)</b>
          </div>
          <div class="st-priority-row st-clickable" onclick="go('bill')">
            <span>${ERPText.markupLabel("Vendor bills awaiting approval")}</span>
            <b class="${billReview ? 'warn' : ''}">${billReview}</b>
          </div>
          <div class="st-priority-row st-clickable" onclick="go('financeops')">
            <span>${ERPText.markupLabel("Unreconciled bank statement lines")}</span>
            <b class="${unrec ? 'warn' : ''}">${unrec}</b>
          </div>
          <div class="st-priority-row st-clickable" onclick="go('vatr')">
            <span>${ERPText.markupLabel("VAT return · net VAT on the ledger")}</span>
            <b>${vat >= 0 ? fmt(vat) + ' SAR' : ERPText.text('Credit') + ' ' + fmt(Math.abs(vat)) + ' SAR'}</b>
          </div>
          <div class="st-priority-row st-clickable" onclick="go('invstk')">
            <span>Stock items below minimum</span>
            <b class="${lowItems.length ? 'bad' : 'good'}">${lowItems.length}</b>
          </div>
          <div class="st-priority-row st-clickable" onclick="go('invstk')">
            <span>Negative stock items</span>
            <b class="${negItems.length ? 'bad' : 'good'}">${negItems.length}</b>
          </div>
          <div class="st-priority-row st-clickable" onclick="go('invlot')">
            <span>${ERPText.markupLabel("Lots expired or expiring")}</span>
            <b class="${expLots.length ? 'bad' : 'good'}">${expLots.length}</b>
          </div>
          <div class="st-priority-row st-clickable" onclick="go('je')">
            <span>${ERPText.markupLabel("Unposted journal drafts")}</span>
            <b class="${drafts ? 'warn' : ''}">${drafts}</b>
          </div>
          <div class="st-priority-row st-clickable" onclick="go('set')">
            <span>Company profile issues</span>
            <b class="${issues.length ? 'bad' : 'good'}">${issues.length}</b>
          </div>
          <div class="st-priority-row st-clickable" onclick="go('set')">
            <span>Period lock date</span>
            <b>${S.settings?.lockDate ? esc(S.settings.lockDate) : ERPText.text("Not set")}</b>
          </div>
          <div class="actions">
            <button class="ghost" onclick="go('vrev')">${ERPText.markupLabel("Finance review")}</button>
            <button class="ghost" onclick="go('fup')">${ERPText.markupLabel("Follow-ups")}</button>
          </div>
        </div>

        <div class="card" style="margin-bottom:15px">
          <div class="st-section-head">
            <div><h3>${ERPText.markupLabel("Cash & bank accounts")}</h3><div class="muted">Live ledger balances</div></div>
            <button class="ghost" onclick="go('jrn')">${ERPText.markupLabel("Journals")}</button>
          </div>
          <div style="margin-top:8px">${cashRows}</div>
        </div>

        ${compliance}

        <div class="card st-local-note">
          <div class="st-section-head">
            <b>Local storage & backup</b>
            <span class="pill ${folderReady ? 'paid' : 'open'}">${folderReady ? 'Ready' : 'Disconnected'}</span>
          </div>
          <p style="margin:8px 0 10px">${window.ERPCloud?.active?'Changes are saved to the ERP server with revision backups.':'Changes autosave to <code>finance-erp-data.json</code> with daily snapshots in your connected folder.'}</p>
          <button class="ghost" onclick="go('set');if(typeof stlOpen==='function')stlOpen('data')">${ERPText.markupLabel("Manage data & backups")}</button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="st-section-head">
        <div><h3>${ERPText.markupLabel("Recent journal activity")}</h3><div class="muted">Click any row to inspect in the ledger</div></div>
        <button class="ghost" onclick="go('je')">${ERPText.markupLabel("View all entries")}</button>
      </div>
      <div class="st-table-wrap" style="margin-top:10px">
        <table>
          <tr><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Entry")}</th><th>${ERPText.markupLabel("Journal")}</th><th>${ERPText.markupLabel("Memo")}</th><th class="n">${ERPText.markupLabel("Amount (SAR)")}</th></tr>
          ${recent}
        </table>
      </div>
    </div>`;
}

