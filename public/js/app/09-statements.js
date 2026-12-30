/* ---------- statements of account (customer & supplier) ---------- */
let stm={kind:'cust',id:'',from:S.fyStart,to:today()};
/* Advances and their refunds that are kept on the payment or the partner, not on an invoice or bill. An advance counts
   once, on the day the money moves; applying it to a document later changes nothing in the partner's balance. */
function partnerAdvanceEvents(kind,id,docs){
  const dir=kind==='cust'?'in':'out',side=(money,back)=>kind==='cust'?{debit:back,credit:money}:{debit:money,credit:back};
  const onDocs=new Set(docs.flatMap(d=>(d.payments||[]).filter(p=>Number(p.advance||0)>0).flatMap(p=>[p.jeId,p.paymentNo])).filter(Boolean));
  return [...(S.payments||[]).filter(p=>p.kind===dir&&p.partnerId===id&&Number(p.advance||0)>0&&!onDocs.has(p.jeId)&&!onDocs.has(p.id))
      .map(p=>({date:p.date,type:kind==='cust'?'Customer advance':'Supplier advance',ref:p.no,desc:kind==='cust'?'Unallocated receipt':'Unallocated payment',...side(p.advance,0)})),
    ...(S.advanceRefunds||[]).filter(r=>r.kind===dir&&r.partnerId===id)
      .map(r=>({date:r.date,type:'Advance refund',ref:r.jeId,desc:kind==='cust'?'Advance refunded to customer':'Advance refunded by supplier',...side(0,r.amount)}))];
}
function partyEvents(kind,id){
  const ev=[];
  if(kind==='cust'){
    S.invoices.filter(i=>i.customerId===id).forEach(i=>{
      const extra=i.lines.length>1?` (+${i.lines.length-1} more)`:'';
      ev.push({date:i.date,type:i.subtype==='standard'?'Tax invoice':'Simplified invoice',ref:i.no,
        desc:(i.lines[0]?.desc||'')+extra,debit:i.total,credit:0});
      (i.payments||[]).filter(p=>!p.advanceApplication).forEach(p=>ev.push({date:p.date,type:'Receipt',ref:i.no,
        desc:(p.kind==='ret'?'Retention release':'Payment received'),debit:0,credit:(p.applied??p.amount)}));
      (i.payments||[]).filter(p=>Number(p.advance||0)>0).forEach(p=>ev.push({date:p.date,type:'Customer advance',ref:i.no,desc:'Unallocated excess receipt',debit:0,credit:p.advance}));
    });
    S.creditNotes.filter(n=>n.customerId===id).forEach(n=>ev.push({date:n.issueDate,type:'Credit note',ref:n.no,desc:n.reason,debit:0,credit:n.total}));
    ev.push(...FiscalNoteReport.statement(S,id));
    ev.push(...FiscalNoteReport.advanceStatement(S,id));
    for(const i of S.invoices.filter(i=>i.customerId===id&&i.localFiscalTestOnly))for(const r of i.fiscalRefunds||[])ev.push({date:r.date,type:'Credit note refund',ref:i.no,desc:'Fiscal credit refund',debit:r.amount,credit:0,jeId:r.jeId});
    S.invoices.filter(i=>i.customerId===id&&(i.refunds||[]).length).forEach(i=>(i.refunds||[]).forEach(r=>ev.push({date:r.date,type:'Credit note refund',ref:i.no,desc:'Refund paid to customer',debit:r.amount,credit:0})));
  }else{
    S.bills.filter(b=>b.supplierId===id).forEach(b=>{
      ev.push({date:b.date,type:'Bill',ref:b.supplierInvNo,desc:`Our ref ${b.no}`,debit:0,credit:b.total});
      (b.payments||[]).filter(p=>!p.advanceApplication).forEach(p=>ev.push({date:p.date,type:'Payment',ref:b.supplierInvNo,desc:'Payment made',debit:(p.applied??p.amount),credit:0}));
      (b.payments||[]).filter(p=>Number(p.advance||0)>0).forEach(p=>ev.push({date:p.date,type:'Supplier advance',ref:b.no,desc:'Unallocated excess payment',debit:p.advance,credit:0}));
    });
  }
  ev.push(...partnerAdvanceEvents(kind,id,(kind==='cust'?S.invoices:S.bills).filter(d=>d[kind==='cust'?'customerId':'supplierId']===id)));
  return ev.sort((a,b)=>a.date.localeCompare(b.date));
}
function soaData(kind,id,from,to,ev=partyEvents(kind,id)){
  const sg=kind==='cust'?1:-1;
  const open=r2(ev.filter(e=>from&&e.date<from).reduce((s,e)=>s+e.debit-e.credit,0));
  let run=open; const rows=[];
  ev.filter(e=>inRange(e.date,from,to)).forEach(e=>{run=r2(run+e.debit-e.credit);rows.push({...e,run:r2(sg*run)});});
  return {sg,open:r2(sg*open),rows,close:r2(sg*run)};
}
function documentOutstandingAt(kind,doc,asOf){
  if(!doc.date||doc.date>asOf)return 0;
  if(asOf>=today())return kind==='cust'?invCalc(doc).out:r2(doc.total-(doc.paid||0));
  const credited=kind==='cust'&&doc.creditedBy&&S.creditNotes.find(n=>n.id===doc.creditedBy||n.no===doc.creditedBy||n.irn===doc.creditedBy);
  if(credited&&(credited.issueDate||credited.date)<=asOf)return 0;
  const applied=(doc.payments||[]).reduce((sum,p)=>p.date&&p.date<=asOf?sum+(Number(p.applied??p.amount)||0):sum,0);
  return r2(doc.total-applied+(kind==='cust'?FiscalNoteReport.delta(S,doc,asOf).total+FiscalNoteReport.refundDelta(doc,asOf).total-FiscalNoteReport.advanceApplied(S,doc,asOf)-CreditNotePolicy.totals(S,doc,asOf).total+CreditNotePolicy.refunds(doc,asOf).total:0));
}
function openItems(kind,id,asOf=today()){
  const customer=kind==='cust';
  return (customer?S.invoices:S.bills).filter(d=>d[customer?'customerId':'supplierId']===id)
    .map(d=>({out:documentOutstandingAt(kind,d,asOf),due:d.due||d.dueDate||d.date,label:d.no}))
    .filter(x=>x.out>0.005);
}
function agingSummary(kind,id,asOf){
  const bk=days=>days<=0?'Current':days<=30?'1–30':days<=60?'31–60':days<=90?'61–90':'90+';
  const order=['Current','1–30','31–60','61–90','90+'], B={};
  openItems(kind,id,asOf).forEach(x=>{const k=bk(daysBetween(x.due,asOf));B[k]=r2((B[k]||0)+x.out);});
  return order.map(k=>`<td class="n">${fmt(B[k]||0)}</td>`).join('');
}
function soaTable(kind,id,from,to){
  const d=soaData(kind,id,from,to);
  const body=d.rows.map(r=>`<tr><td>${r.date}</td><td>${r.type}</td><td>${esc(r.ref)}</td><td>${esc(r.desc)}</td>
    <td class="n">${r.debit?fmt(r.debit):''}</td><td class="n">${r.credit?fmt(r.credit):''}</td><td class="n">${fmt(r.run)}</td></tr>`).join('')
    ||'<tr><td colspan="7" class="muted">No transactions in this period</td></tr>';
  const asOf=to||today();
  return `<table><tr><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Type")}</th><th>${ERPText.markupLabel("Reference")}</th><th>${ERPText.markupLabel("Description")}</th><th class="n">${ERPText.markupLabel("Debit")}</th><th class="n">${ERPText.markupLabel("Credit")}</th><th class="n">${ERPText.markupLabel("Balance")}</th></tr>
    <tr class="tot"><td colspan="6">${ERPText.markupLabel("Opening balance")}${from?' at '+from:''}</td><td class="n">${fmt(d.open)}</td></tr>${body}
    <tr class="tot"><td colspan="6">${ERPText.markupLabel("Closing balance")} ${kind==='cust'?'(due from customer)':'(due to supplier)'}</td><td class="n">${fmt(d.close)}</td></tr></table>
    <h3>${ERPText.markupLabel("Open items aging as of")} ${asOf}</h3><table><tr><th class="n">${ERPText.markupLabel("Current")}</th><th class="n">1–30</th><th class="n">31–60</th><th class="n">61–90</th><th class="n">90+</th></tr>
    <tr>${agingSummary(kind,id,asOf)}</tr></table>`;
}
const printSoa=()=>soaPrint();
function vStm(){
  if(!stm.letters)return pageHead(soaMsg("Statement of accounts","كشف حساب"))+soaScreen();
  return `<div class="pagehead"><button type="button" class="ghost" onclick="stm={...stm,letters:false};render()">← ${soaMsg("Statement of accounts","كشف حساب")}</button><h2>${ERPText.markupLabel("Letter")}</h2></div>
  <div class="card"><h3>${ERPText.markupLabel("Letter")}</h3>
    <form onsubmit="return printLetter(event)"><div class="grid">
      <label>${ERPText.markupLabel("Recipient (name &amp; company)")}<input name="to" required></label>
      <label>${ERPText.markupLabel("Date")}<input type="date" name="date" value="${today()}" required></label>
      <label>${ERPText.markupLabel("Subject")}<input name="subject" required></label>
      <label>${ERPText.markupLabel("Signatory name")}<input name="signer"></label>
      <label>${ERPText.markupLabel("Signatory title")}<input name="title"></label>
    </div>
    <label style="margin-top:10px">${ERPText.markupLabel("Letter body")}<textarea name="body" rows="8" style="font:inherit;padding:8px;border:1px solid #cdd5de;border-radius:6px" required></textarea></label>
    <div class="actions"><button>${ERPText.markupLabel("Print letter (with letterhead)")}</button></div></form></div>`;
}
function printLetter(e){
  e.preventDefault(); const f=Object.fromEntries(new FormData(e.target));
  const w=window.open('','_blank'); if(!w){toast('Pop-up blocked – allow pop-ups to print',true);return false;}
  const paras=String(f.body||'').split(/\n{2,}/).map(p=>`<p>${esc(p).replace(/\n/g,'<br>')}</p>`).join('');
  w.document.write(sumouSheet(`<!doctype html><html lang="${ERPText.language}" dir="${ERPText.direction}"><head><meta charset="utf-8"><title>${esc(f.subject)}</title><style>
    body{font-family:Arial,Tahoma,sans-serif;padding:24px;color:#111;font-size:14px;line-height:1.6}
    .noprint{margin-bottom:10px} @media print{.noprint{display:none}}
  </style></head><body>
  <button class="noprint" onclick="window.print()">${ERPText.markupLabel("Print")}</button>
  <img class="lh" src="${LETTERHEAD}" alt="">
  <p style="margin-top:20px">Date | التاريخ: ${esc(f.date)}</p>
  <p><b>To | إلى:</b> ${esc(f.to)}</p>
  <p><b>Subject | الموضوع:</b> ${esc(f.subject)}</p>
  ${paras}
  <p style="margin-top:36px">${esc(f.signer)}<br>${esc(f.title)}<br>${esc(S.company.nameEn)}</p>
  </body></html>`));
  w.document.close(); return false;
}

