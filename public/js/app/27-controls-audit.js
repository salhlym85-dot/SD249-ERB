/* ---------- controls: atomic posting, multi-tab conflict check, reversals, refunds, audit trail, books check ----------
   Every posting and document action is all-or-nothing. If any step fails, or browser storage refuses the write,
   the data is put back exactly as it was before the action started. Two open tabs cannot both write: the second
   save is refused and the user is asked to reload. */
let lastAudit=null;
function storedRev(){ try{ const n=Number(localStorage.getItem(REV_KEY)); return Number.isFinite(n)?n:loadedRev; }catch(e){ return loadedRev; } }
let lastSaved=JSON.stringify({...S,rev:undefined});
// writes only when the data actually changed; a page that only displays data never causes a write
function commitStorage(){
  const body=JSON.stringify({...S,rev:undefined});
  if(body===lastSaved) return;
  if(storedRev()!==loadedRev) throw new Error('This data was changed in another window or tab. Reload the page and try again. Nothing was saved from this window.');
  const prev=S.rev||0; S.rev=prev+1;
  // IndexedDB is the primary database. Only a tiny revision counter remains in Local Storage.
  loadedRev=S.rev; lastSaved=body;
  try{ localStorage.setItem(REV_KEY,String(loadedRev)); }catch(e){}
  queuePrimaryWrite(S);
}
function legacyTagCount(){
  let n=0;
  S.journal.forEach(j=>{ if(j.source==='RCPT'||j.source==='PAY') j.lines.forEach(l=>{ if(!l.partner&&['1200','1210','2000'].includes(l.account)&&(l.debit||l.credit)) n++; }); });
  return n;
}
function atomicFn(fn){
  return function(...args){
    const snap=JSON.stringify(S), snapRev=loadedRev, outer=txDepth===0;
    txDepth++;
    try{ const r=fn.apply(this,args); if(outer) commitStorage(); return r; }
    catch(e){ S=JSON.parse(snap); loadedRev=snapRev; throw e; }
    finally{ txDepth--; }
  };
}
const atomicRun=fn=>atomicFn(fn)();
function auditLog(action,ref,detail){
  S.audit=S.audit||[];
  S.audit.push({at:new Date().toISOString(),by:window.ERPCloud?.state?.user?.username||S.settings?.auditUser||'Unidentified local browser',action,ref:String(ref||''),detail:String(detail||'')});
}
// entries must have a real date, no later than today, and no earlier than the previous fiscal year
function checkEntryDate(date){
  const s=String(date||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('Date must be entered as YYYY-MM-DD');
  const dt=new Date(s+'T00:00:00Z');
  if(isNaN(dt)||dt.toISOString().slice(0,10)!==s) throw new Error(`${s} is not a real calendar date`);
  if(s>addDays(today(),31)) throw new Error(`Entries cannot be dated more than 31 days after today (${s})`);
  if(S.fyStart&&/^\d{4}-/.test(S.fyStart)){
    const floor=(Number(S.fyStart.slice(0,4))-1)+S.fyStart.slice(4);
    if(s<floor) throw new Error(`${s} is before the previous fiscal year, which starts ${floor}`);
  }
}
function entrySig(date,memo,lines){
  return JSON.stringify([date,String(memo||'').trim(),lines.map(l=>[l.account,l.debit,l.credit,l.partner||'']).map(x=>JSON.stringify(x)).sort()]);
}
// net debit of a customer or supplier across the given control accounts (customer: positive, supplier: negative)
function partnerNet(pid,codes){
  let n=0;
  S.journal.forEach(j=>j.lines.forEach(l=>{ if(l.partner===pid&&codes.includes(l.account)) n=r2(n+l.debit-l.credit); }));
  return r2(n);
}
// credit notes on paid invoices leave the receipts owed back to the customer
function creditRefundable(inv){ if(inv?.localFiscalTestOnly&&Array.isArray(inv.fiscalRefunds)&&FiscalNoteReport.forInvoice(S,inv).length)return r2(Math.max(0,-invCalc(inv).out));if(inv&&CreditNotePolicy.notes(S,inv).length)return r2(Math.max(0,-invCalc(inv).out));return inv&&inv.creditedBy ? r2((inv.paidTrade+inv.paidRet)-(inv.refunded||0)) : 0; }
function refundCredit(invId,{amount,date,account}){
  const inv=S.invoices.find(i=>i.id===invId); if(!inv) throw new Error('Invoice not found');
  if(inv.localFiscalTestOnly){
    if(!Array.isArray(inv.fiscalRefunds)||!FiscalNoteReport.forInvoice(S,inv).length)throw Error('Controlled fiscal correction and refund eligibility required');
    const amt=r2(Number(amount)),max=creditRefundable(inv),c=invCalc(inv),bank=bankJournals().find(j=>j.account===String(account));
    if(!(amt>0)||amt>max+.005)throw Error('Refund exceeds the verified fiscal customer credit');
    if(!bank)throw Error('Choose a bank or cash journal');
    const trade=r2(Math.min(amt,Math.max(0,-c.outTrade))),retention=r2(amt-trade);
    if(retention>Math.max(0,-c.outRet)+.005)throw Error('Refund exceeds the verified retention credit');
    const lines=[...(trade>0?[{account:'1200',debit:trade,partner:inv.customerId}]:[]),...(retention>0?[{account:'1210',debit:retention,partner:inv.customerId}]:[]),{account,credit:amt}];
    const j=post(date,`Fiscal credit refund – ${inv.no}`,lines,'REF',bank.code);
    inv.fiscalRefundedTrade=r2(inv.fiscalRefundedTrade+trade);inv.fiscalRefundedRet=r2(inv.fiscalRefundedRet+retention);
    inv.fiscalRefunds.push({date,amount:amt,trade,retention,account,journal:bank.code,jeId:j.id});return inv;
  }
  if(CreditNotePolicy.notes(S,inv).length){
    if(CreditNotePolicy.notes(S,inv).some(n=>n.date>date))throw Error('Refund date cannot precede the credit note');
    const amt=r2(Number(amount)),max=creditRefundable(inv),c=invCalc(inv),bank=bankJournals().find(j=>j.account===String(account));
    if(!(amt>0)||amt>max+.005)throw Error('Refund exceeds the verified customer credit');
    if(!bank)throw Error('Choose a bank or cash journal');
    const trade=r2(Math.min(amt,Math.max(0,-c.outTrade))),retention=r2(amt-trade);
    if(retention>Math.max(0,-c.outRet)+.005)throw Error('Refund exceeds the retention credit');
    const lines=[...(trade>0?[{account:'1200',debit:trade,partner:inv.customerId}]:[]),...(retention>0?[{account:'1210',debit:retention,partner:inv.customerId}]:[]),{account,credit:amt}];
    const j=post(date,`Credit refund – ${inv.no}`,lines,'REF',bank.code);
    inv.refunded=r2((inv.refunded||0)+amt);inv.refunds=[...(inv.refunds||[]),{mode:CreditNotePolicy.mode,date,amount:amt,trade,retention,account:String(account),jeId:j.id}];return inv;
  }
  if(!inv.creditedBy) throw new Error('Only a credited invoice can be refunded');
  const amt=r2(Number(amount)); if(!(amt>0)) throw new Error('Enter a positive refund amount');
  const max=creditRefundable(inv);
  if(amt>max+0.005) throw new Error(`Refund is more than the amount owed back (${fmt(max)})`);
  if(!bankJournals().some(j=>j.account===String(account))) throw new Error('Choose a bank or cash journal');
  post(date,`Refund – credit note ${inv.creditedBy} for ${inv.no}`,
       [{account:'1200',debit:amt,partner:inv.customerId},{account,credit:amt}],'REF');
  inv.refunded=r2((inv.refunded||0)+amt);
  inv.refunds=[...(inv.refunds||[]),{date,amount:amt,account}];
  return inv;
}
function refundForm(id){
  const i=S.invoices.find(x=>x.id===id), max=creditRefundable(i);
  return `<form onsubmit="return doRefund(event,${jsAttrString(id)})" style="margin-top:4px"><span class="muted">Owed back ${fmt(max)}</span>
    <input name="amount" type="number" step="0.01" min="0" max="${max}" placeholder="${ERPText.markupLabel("Refund")}" required>
    <input name="date" type="date" value="${today()}" required>
    <select name="account">${bankJournals().map(j=>`<option value="${j.account}" ${j.code==='BANK'?'selected':''}>${esc(j.name)}</option>`).join('')}</select><button>${ERPText.markupLabel("Refund")}</button></form>`;
}
function doRefund(e,id){
  e.preventDefault(); const f=Object.fromEntries(new FormData(e.target));
  try{ refundCredit(id,f); save(); render(); toast('Refund recorded'); }catch(err){toast(err.message,true);}
  return false;
}
// one-time fix for records saved before control accounts carried the customer or supplier on each line
function migratePartnerTags(){
  let n=0;
  S.journal.forEach(j=>{
    const mi=/^Receipt – (INV-\d+)/.exec(j.memo||''), mb=/^Payment – (BILL-\d+)/.exec(j.memo||'');
    if(mi&&j.source==='RCPT'){ const inv=S.invoices.find(x=>x.no===mi[1]);
      if(inv) j.lines.forEach(l=>{ if((l.account==='1200'||l.account==='1210')&&l.credit&&!l.partner){ l.partner=inv.customerId; n++; } }); }
    if(mb&&j.source==='PAY'){ const b=S.bills.find(x=>x.no===mb[1]);
      if(b) j.lines.forEach(l=>{ if(l.account==='2000'&&l.debit&&!l.partner){ l.partner=b.supplierId; n++; } }); }
  });
  S.controlsVersion=2;
  if(n) auditLog('migrate','partner tags',`${n} control-account lines tagged with their customer or supplier`);
  return n;
}
// the books check: balance, ledger, VAT, allocation, numbering and reversal rules
function auditBooks(){
  const checks=[], add=(name,ok,detail)=>checks.push({name,ok:!!ok,detail:detail||''});
  const bad=[]; let TD=0, TC=0;
  S.journal.forEach(j=>{
    const ls=j.lines||[], dr=r2(sum(ls,'debit')), cr=r2(sum(ls,'credit'));
    TD=r2(TD+dr); TC=r2(TC+cr);
    if(!ls.length||Math.abs(dr-cr)>0.005||ls.some(l=>l.debit<0||l.credit<0||(l.debit&&l.credit))) bad.push(j.id);
  });
  add('Every journal entry balances, with no negative or two-sided lines', !bad.length, bad.slice(0,5).join(', '));
  add('Trial balance: total debits equal total credits', Math.abs(TD-TC)<0.005, `${fmt(TD)} debit / ${fmt(TC)} credit`);
  const jn=S.journal.map(j=>j.id);
  add('Journal entry numbers are unique', new Set(jn).size===jn.length);
  const unknown=new Set(); S.journal.forEach(j=>j.lines.forEach(l=>{ if(!acc(l.account)) unknown.add(l.account); }));
  add('Every posted account exists in the chart of accounts', !unknown.size, [...unknown].join(', '));
  const m=sums(null,null);
  const assets=r2(S.coa.filter(a=>a.type==='asset').reduce((s,a)=>s+balOf(m,a.code),0)-S.coa.filter(a=>a.type==='contra').reduce((s,a)=>s+balOf(m,a.code),0));
  const rhs=r2(sumType(m,'liability')+sumType(m,'equity')+sumType(m,'revenue')-sumType(m,'expense'));
  add('Balance sheet: assets = liabilities + equity + profit', Math.abs(assets-rhs)<0.005, `${fmt(assets)} vs ${fmt(rhs)}`);
  const invBad=[];
  S.invoices.forEach(i=>{
    const pt=r2(i.payments.filter(p=>p.kind!=='ret').reduce((s,p)=>s+(p.applied??p.amount),0));
    const pr=r2(i.payments.filter(p=>p.kind==='ret').reduce((s,p)=>s+(p.applied??p.amount),0));
    const vat=calcLines(i.lines.map(l=>({...l}))).vat;
    if(Math.abs(pt-i.paidTrade)>0.005||Math.abs(pr-i.paidRet)>0.005||Math.abs(vat-i.vat)>0.005||(!i.creditedBy&&(i.paidTrade+i.paidRet)>i.total+FiscalNoteReport.forInvoice(S,i).filter(n=>n.documentType==='383').reduce((n,x)=>n+Number(x.total),0)+0.005)) invBad.push(i.no);
  });
  add('Invoices: receipts match allocations, VAT recalculates, nothing over-paid', !invBad.length, invBad.slice(0,5).join(', '));
  const billBad=[];
  S.bills.forEach(b=>{
    const paid=r2(b.payments.reduce((s,p)=>s+p.amount,0));
    const vat=calcLines(b.lines.map(l=>({...l}))).vat;
    if(Math.abs(paid-b.paid)>0.005||Math.abs(vat-b.vat)>0.005||paid>b.total+0.005) billBad.push(b.no);
  });
  add('Vendor bills: payments match allocations, VAT recalculates, nothing over-paid', !billBad.length, billBad.slice(0,5).join(', '));
  const bn=S.bills.map(b=>b.no), inn=S.invoices.map(i=>i.no), sb=S.bills.map(b=>b.supplierId+'|'+b.supplierInvNo);
  add('Invoice and bill numbers are unique, and no supplier invoice is booked twice',
      new Set(bn).size===bn.length&&new Set(inn).size===inn.length&&new Set(sb).size===sb.length);
  const cnBad=S.invoices.filter(i=>i.creditedBy&&!S.creditNotes.some(c=>c.id===i.creditedBy)).map(i=>i.no);
  add('Every credited invoice has its credit note', !cnBad.length, cnBad.join(', '));
  const custBad=[];
  S.customers.forEach(c=>{
    const exp=r2(S.invoices.filter(i=>i.customerId===c.id).reduce((s,i)=>s+(i.creditedBy?-r2(i.paidTrade+i.paidRet-(i.refunded||0)):invCalc(i).out),0));
    const led=partnerNet(c.id,['1200','1210']);
    if(Math.abs(exp-led)>0.005) custBad.push(`${c.name} (ledger ${fmt(led)}, documents ${fmt(exp)})`);
  });
  add('Customer ledgers agree with invoices, receipts and refunds', !custBad.length, custBad.slice(0,5).join('; '));
  const supBad=[];
  S.suppliers.forEach(s=>{
    const exp=r2(-S.bills.filter(b=>b.supplierId===s.id).reduce((t,b)=>t+(b.total-b.paid),0));
    const led=partnerNet(s.id,payableCodes());
    if(Math.abs(exp-led)>0.005) supBad.push(`${s.name} (ledger ${fmt(-led)}, bills ${fmt(-exp)})`);
  });
  add('Supplier ledgers agree with bills and payments', !supBad.length, supBad.slice(0,5).join('; '));
  const outV=r2(S.invoices.filter(i=>!i.creditedBy).reduce((s,i)=>s+i.vat+FiscalNoteReport.delta(S,i).vat-CreditNotePolicy.totals(S,i).vat,0)), inV=r2(S.bills.reduce((s,b)=>s+b.vat,0));
  const total=kind=>r2(vatLedgerCodes(kind).reduce((v,c)=>v+balOf(m,c),0)),ledOut=total('output'),ledIn=total('input');
  add('VAT return reconciles to the VAT ledger (configured accounts)',
      Math.abs(outV-ledOut)<0.005&&Math.abs(inV-ledIn)<0.005, `output ${fmt(outV)} / ledger ${fmt(ledOut)}; input ${fmt(inV)} / ledger ${fmt(ledIn)}`);
  const revBad=[];
  S.journal.forEach(j=>{
    if(j.reversedBy){ const t=S.journal.find(x=>x.id===j.reversedBy); if(!t||t.reversalOf!==j.id) revBad.push(j.id); }
    if(j.reversalOf){ const o=S.journal.find(x=>x.id===j.reversalOf); if(!o||o.reversedBy!==j.id) revBad.push(j.id); }
  });
  add('Reversals are linked both ways and no entry is reversed twice', !revBad.length, revBad.slice(0,5).join(', '));
  return {checks,ok:checks.every(c=>c.ok)};
}
// a restored archive must pass the books check before it replaces the data
function archiveProblems(d){
  if(!d||!d.coa||!d.journal) return 'not a Finance ERP archive';
  const keep=S; let res='';
  try{
    S={...blank(),...d};
    if((S.controlsVersion||0)<2) migratePartnerTags();
    const a=auditBooks();
    res=a.ok?'':a.checks.filter(c=>!c.ok).map(c=>c.name).join('; ');
  }catch(e){ res='could not be read ('+e.message+')'; }
  finally{ S=keep; }
  return res;
}
function runAudit(){ lastAudit=auditBooks(); render(); }
function auditCard(){
  const r=lastAudit;
  const rows=r?r.checks.map(c=>`<tr><td>${c.ok?("<span class=\"pill paid\">"+ERPText.markupLabel("Pass")+"</span>"):'<span class="pill over">Fail</span>'}</td><td>${esc(c.name)}</td><td>${esc(c.detail)}</td></tr>`).join(''):'';
  return `<div class="card"><h3>${ERPText.markupLabel("Books check and audit trail")}</h3>
    ${window.ERPCloud?.active?'<div class="bar"><b>'+esc(ERPCloud.state.user?.username)+'</b>':`<p class="muted">Audit label is a manually entered local identifier, not a verified login or secure user identity.</p><div class="bar"><label>Current audit user / preparer<input id="auditUserLabel" maxlength="80" value="${esc(S.settings?.auditUser||'')}" placeholder="e.g. Finance Manager" onchange="foSetAuditUser(this.value)"></label>`}<button onclick="runAudit()">${ERPText.markupLabel("Run books check")}</button><button class="ghost" onclick="foExportAudit()">${ERPText.markupLabel("Export full audit trail")}</button>${r?`<span class="pill ${r.ok?'paid':'over'}">${r.ok?'All checks pass':'Problems found'}</span>`:''}</div>
    ${r?`<table class="data"><tr><th>${ERPText.markupLabel("Result")}</th><th>Check</th><th>${ERPText.markupLabel("Detail")}</th></tr>${rows}</table>`:'<p class="muted">Run the check to verify balances, customer and supplier ledgers, VAT and allocations.</p>'}
    ${activityPanel()}</div>`;
}
// every posting and document action goes through the all-or-nothing wrapper
post=atomicFn(post);
createInvoice=atomicFn(createInvoice);
createBill=atomicFn(createBill);
receivePayment=atomicFn(receivePayment);
payBill=atomicFn(payBill);
recordPartnerPayment=atomicFn(recordPartnerPayment);
applyPartnerAdvance=atomicFn(applyPartnerAdvance);
refundPartnerAdvance=atomicFn(refundPartnerAdvance);
createCreditNote=atomicFn(createCreditNote);
refundCredit=atomicFn(refundCredit);
createPayroll=atomicFn(createPayroll);
payPayroll=atomicFn(payPayroll);
postPayroll=atomicFn(postPayroll);
{ const ua=updateAccount; updateAccount=atomicFn(function(code,f){ ua(code,f); auditLog('account',code,'account settings changed'); }); }
if((S.controlsVersion||0)<2){ if(legacyTagCount()>0){ try{ atomicRun(migratePartnerTags); }catch(e){ console.warn('partner tag migration skipped: '+e.message); } } else S.controlsVersion=2; }

