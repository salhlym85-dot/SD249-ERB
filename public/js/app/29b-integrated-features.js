/* Integrated cloud-compatible feature additions. */
function sumouFeatureRef(n){switch(n){case 'ACC_GROUP':return ACC_GROUP;case 'ACC_MENU':return ACC_MENU;case 'APPS':return APPS;case 'IMPORT_FIELDS':return IMPORT_FIELDS;case 'IMPORT_LABEL':return IMPORT_LABEL;case 'IMPORT_NUM':return IMPORT_NUM;case 'IMPORT_SYN':return IMPORT_SYN;case 'S':return S;case 'SR':return SR;case 'TEMPLATES':return TEMPLATES;case 'VIEWS':return VIEWS;case 'acc':return acc;case 'addLine':return addLine;case 'applyImport':return applyImport;case 'atomicRun':return atomicRun;case 'auditLog':return auditLog;case 'checkImport':return checkImport;case 'createPurchaseOrder':return createPurchaseOrder;case 'createQuotation':return createQuotation;case 'dxKV':return dxKV;case 'dxOpen':return dxOpen;case 'dxSig':return dxSig;case 'foPartyLedgerBalance':return foPartyLedgerBalance;case 'g1CreateRfq':return g1CreateRfq;case 'go':return go;case 'hr43AttendanceHours':return hr43AttendanceHours;case 'nextSTSNo':return nextSTSNo;case 'pendingImport':return pendingImport;case 'render':return render;case 'save':return save;case 'soaTable':return soaTable;case 'toast':return toast;case 'today':return today;case 'uid':return uid;case 'validDate':return validDate;case 'view':return view;default:return undefined;}}
(function(){
'use strict';
const get=sumouFeatureRef;
const allowed=(m,write=false)=>!window.ERPCloud?.active||ERPAccess.can(ERPCloud.state.user,m,write?'write':'read');
const action=(m,a)=>!window.ERPCloud?.active||ERPAccess.canAction(ERPCloud.state.user,m,a);
const allRead=()=>['accounting','sales','purchase'].every(m=>allowed(m));
const adminOnly=()=>!window.ERPCloud?.active||ERPCloud.state.user?.role==='admin';
const deny=()=>toast('Not permitted. Contact your administrator.',true);
  /* ---------------- shared look for the add-on pages (uses the ERP's own colours) ---------------- */
  function axCss(){ if(document.getElementById('axCss')) return; const st=document.createElement('style'); st.id='axCss'; st.textContent=`
  .ax-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin:4px 0 16px}
  .ax-head h2{margin:0;font-size:22px;letter-spacing:-.2px;color:var(--ink,#142331)} .ax-head p{margin:4px 0 0;color:var(--mute,#5f707f);font-size:13px}
  .ax-head .ax-act{display:flex;gap:8px;flex-wrap:wrap}
  .ax-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:16px}
  .ax-kpi{background:var(--card,#fff);border:1px solid var(--line,#dfe7ee);border-radius:var(--radius-lg,14px);padding:14px 16px;box-shadow:var(--shadow-sm);position:relative;overflow:hidden}
  .ax-kpi:before{content:'';position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--brand,#075b78)}
  .ax-kpi.ok:before{background:var(--ok,#18794e)} .ax-kpi.warn:before{background:#d08700} .ax-kpi.bad:before{background:var(--bad,#b42318)} .ax-kpi.info:before{background:var(--info,#1c5fa8)}
  .ax-kpi .l{font-size:11.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--mute,#5f707f);font-weight:600}
  .ax-kpi .v{font-size:24px;font-weight:700;color:var(--ink,#142331);margin-top:4px;font-variant-numeric:tabular-nums;white-space:nowrap}
  .ax-kpi .s{font-size:12px;color:var(--mute,#5f707f);margin-top:2px}
  .ax-card{background:var(--card,#fff);border:1px solid var(--line,#dfe7ee);border-radius:var(--radius-lg,14px);box-shadow:var(--shadow-sm);margin-bottom:16px;overflow:hidden}
  .ax-card>.ax-ch{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:14px 18px;border-bottom:1px solid var(--line,#dfe7ee)}
  .ax-card>.ax-ch h3{margin:0;font-size:15px;color:var(--ink,#142331)} .ax-card>.ax-ch .muted{font-size:12.5px}
  .ax-card>.ax-cb{padding:14px 18px} .ax-card>.ax-cb.flush{padding:0}
  .ax-filters{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end} .ax-filters label{font-size:12px;color:var(--mute,#5f707f);display:flex;flex-direction:column;gap:4px;margin:0}
  .ax-filters input,.ax-filters select{min-width:150px}
  .ax-tbl{width:100%;border-collapse:separate;border-spacing:0;font-size:13.5px}
  .ax-tbl th{background:#f6f9fb;color:var(--mute,#5f707f);font-size:11.5px;text-transform:uppercase;letter-spacing:.05em;font-weight:700;text-align:left;padding:10px 12px;border-bottom:1px solid var(--line,#dfe7ee);white-space:nowrap;position:sticky;top:0;z-index:1}
  .ax-tbl td{padding:11px 12px;border-bottom:1px solid #edf2f6;vertical-align:middle}
  .ax-tbl tbody tr:hover td{background:#f9fbfd} .ax-tbl tr.ax-open td{background:var(--brand-soft,#e6f2f6)}
  .ax-tbl .n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap} .ax-tbl .nw{white-space:nowrap}
  .ax-tbl tfoot td{background:#f6f9fb;font-weight:700;border-top:2px solid var(--line,#dfe7ee);border-bottom:0}
  .ax-tbl .sub{display:block;font-size:11.5px;color:var(--mute,#5f707f);margin-top:2px;font-weight:400}
  .ax-tbl .doc{font-weight:700;color:var(--brand,#075b78);white-space:nowrap}
  .ax-pill{display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap;line-height:1.5}
  .ax-pill:before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.85}
  .ax-pill.grey{background:#eef2f6;color:#526273} .ax-pill.warn{background:var(--warn-bg,#fff1d6);color:var(--warn,#9a6100)} .ax-pill.ok{background:var(--ok-bg,#dcf3e5);color:var(--ok,#18794e)}
  .ax-pill.bad{background:var(--bad-bg,#fbe3e1);color:var(--bad,#b42318)} .ax-pill.info{background:var(--info-bg,#e4eefc);color:var(--info,#1c5fa8)} .ax-pill.violet{background:#efe9fb;color:#5b3fa0}
  .ax-margin{display:inline-flex;align-items:center;gap:8px;justify-content:flex-end;min-width:110px}
  .ax-bar{width:54px;height:6px;border-radius:4px;background:#e8eef3;overflow:hidden;display:inline-block} .ax-bar i{display:block;height:100%;border-radius:4px}
  .ax-btns{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
  .ax-btns button,.ax-sm{padding:6px 11px!important;font-size:12.5px!important;border-radius:8px!important;min-height:0!important;white-space:nowrap}
  .ax-tabs{display:flex;gap:4px;flex-wrap:wrap;background:#eef2f6;padding:4px;border-radius:10px}
  .ax-tabs button{background:transparent;color:var(--mute,#5f707f);padding:7px 13px;border-radius:7px;font-size:13px;font-weight:600;border:0;cursor:pointer}
  .ax-tabs button.on{background:#fff;color:var(--ink,#142331);box-shadow:0 1px 3px rgba(16,40,52,.12)} .ax-tabs button .c{display:inline-block;margin-left:6px;background:var(--brand,#075b78);color:#fff;border-radius:9px;padding:0 6px;font-size:11px}
  .ax-empty{text-align:center;padding:36px 16px;color:var(--mute,#5f707f)} .ax-empty b{display:block;color:var(--ink,#142331);font-size:15px;margin-bottom:4px}
  .ax-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px 14px} .ax-form label{display:flex;flex-direction:column;gap:5px;font-size:12.5px;color:var(--mute,#5f707f);font-weight:600;margin:0}
  .ax-form label.wide{grid-column:1/-1}
  .ax-lines td{padding:6px 6px!important} .ax-lines input,.ax-lines select{width:100%;box-sizing:border-box}
  .ax-sel{padding:5px 8px;border-radius:7px;font-size:12.5px;max-width:170px}
  .ax-detail{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:18px;padding:6px 4px}
  .ax-detail h4{margin:0 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--mute,#5f707f)}
  .ax-note{font-size:12.5px;color:var(--mute,#5f707f);margin:10px 0 0;line-height:1.5}
  .ax-chk{display:inline-flex!important;flex-direction:row!important;align-items:center;gap:8px;white-space:nowrap;font-size:13px!important;color:var(--ink,#142331)!important;margin:0 0 8px!important;font-weight:500!important}
  .ax-chk input{width:auto!important;min-width:0!important;margin:0!important}
  .ax-pri{color:var(--bad,#b42318);font-weight:700;font-size:11px;text-transform:uppercase;letter-spacing:.04em;margin-left:6px}
  `; document.head.appendChild(st); }

  /* ---------------- profit by sales order / project ----------------
     Read-only report. Revenue = invoice income lines (excl. VAT). Cost = cost-of-sales entry
     of each invoice + supplier bill lines linked to the order that were charged to an expense
     account (materials held in stock are counted once, through cost of sales, never twice).
     Project = sales orders assigned to it + journal lines tagged with it in Finance Operations
     (lines already counted through an order are skipped). Credited invoices count as zero. */
  const PR={from:'',to:'',cust:'',proj:'',open:null};
  const pesc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pnum=n=>FMT2.format(Number(n)||0);
  const pr2=n=>Math.round((Number(n)||0)*100)/100;
  function prAccType(code){ const S=get('S'); const a=(S.coa||[]).find(x=>x.code===String(code)); return a?String(a.type||'').toLowerCase():''; }
  const isRev=t=>t==='revenue'||t==='income', isExp=t=>t==='expense';
  function prJe(id){ const S=get('S'); return id?(S.journal||[]).find(j=>j.id===id):null; }
  function prCompute(){
    const S=get('S'), from=PR.from, to=PR.to, inR=d=>(!from||d>=from)&&(!to||d<=to);
    const orders=(S.salesOrders||[]), lineToSo={}, poLineToSo={}, used=new Set();
    orders.forEach(so=>(so.lines||[]).forEach(l=>{ lineToSo[l.id]=so.id; }));
    (S.purchaseOrders||[]).forEach(po=>(po.lines||[]).forEach(l=>{ if(l.soLineId&&lineToSo[l.soLineId]) poLineToSo[l.id]=lineToSo[l.soLineId]; }));
    const R={}; const row=so=>R[so.id]||(R[so.id]={so,rev:0,cogs:0,buy:0,invs:[],bills:[]});
    const direct={};   // invoices made without a sales order are listed as their own job
    (S.invoices||[]).forEach(inv=>{
      if(!inR(inv.date)) return;
      let so=inv.soId&&orders.find(o=>o.id===inv.soId);
      if(!so) so=direct[inv.id]||(direct[inv.id]={id:'inv:'+inv.id,no:inv.no,date:inv.date,customerId:inv.customerId,cpoNo:'Direct invoice',projectId:inv.projectId||'',direct:true,lines:[]});
      const r=row(so); let rev=0, cogs=0;
      if(inv.creditedBy){if(inv.jeId)used.add(inv.jeId);if(inv.cogsJeId)used.add(inv.cogsJeId);const cn=(S.creditNotes||[]).find(c=>c.id===inv.creditedBy||c.no===inv.creditedBy);if(cn?.jeId)used.add(cn.jeId);if(cn?.cogsJeId)used.add(cn.cogsJeId);}
      if(!inv.creditedBy){
        const je=prJe(inv.jeId); if(je){ used.add(je.id); je.lines.forEach(l=>{ if(isRev(prAccType(l.account))) rev+=(+l.credit||0)-(+l.debit||0); }); }
        const cj=prJe(inv.cogsJeId); if(cj){ used.add(cj.id); cj.lines.forEach(l=>{ if(isExp(prAccType(l.account))) cogs+=(+l.debit||0)-(+l.credit||0); }); }
      }
      r.rev+=rev; r.cogs+=cogs; r.invs.push({no:inv.no,date:inv.date,rev:pr2(rev),cogs:pr2(cogs),credited:inv.creditedBy||''});
    });
    // Ordinary financial credits use the correction date and do not return goods.
    for(const n of (S.creditNotes||[]).filter(n=>n.correctionMode===CreditNotePolicy.mode&&inR(n.date))){
      const inv=(S.invoices||[]).find(i=>i.id===n.originalInvoiceId);if(!inv)continue;
      let so=inv.soId&&orders.find(o=>o.id===inv.soId);
      if(!so)so=direct[inv.id]||(direct[inv.id]={id:'inv:'+inv.id,no:inv.no,date:inv.date,customerId:inv.customerId,cpoNo:'Direct invoice',projectId:inv.projectId||'',direct:true,lines:[]});
      const r=row(so),rev=-Number(n.net);r.rev+=rev;if(n.jeId)used.add(n.jeId);
      r.invs.push({no:n.no,date:n.date,rev:pr2(rev),cogs:0,credited:'Credit note'});
    }
    // Record an independent signed revenue adjustment in the period of the
    // note, even when the original invoice predates the selected period.
    for(const n of FiscalNoteReport.rows(S)){if(!inR(n.date))continue;
      const inv=(S.invoices||[]).find(i=>i.id===n.originalInvoiceId);if(!inv)continue;
      let so=inv.soId&&orders.find(o=>o.id===inv.soId);
      if(!so)so=direct[inv.id]||(direct[inv.id]={id:'inv:'+inv.id,no:inv.no,date:inv.date,customerId:inv.customerId,cpoNo:'Direct invoice',projectId:inv.projectId||'',direct:true,lines:[]});
      const r=row(so),rev=FiscalNoteReport.sign(n)*Number(n.net);r.rev+=rev;if(n.jeId)used.add(n.jeId);
      r.invs.push({no:n.no,date:n.date,rev:pr2(rev),cogs:0,credited:n.documentType==='381'?'Credit note':'Debit note'});
    }
    (S.bills||[]).forEach(b=>{ if(!inR(b.date)) return; const by={};
      (b.lines||[]).forEach(l=>{ const soId=(l.soLineId&&lineToSo[l.soLineId])||(l.poLineId&&poLineToSo[l.poLineId]); if(!soId) return;
        if(!isExp(prAccType(l.account))) return; by[soId]=(by[soId]||0)+(Number(l.net)||0); });
      Object.entries(by).forEach(([soId,v])=>{ const so=orders.find(o=>o.id===soId); const r=row(so); r.buy+=v; r.bills.push({no:b.no,date:b.date,supplier:b.supplierInvNo||'',amt:pr2(v)}); if(b.jeId) used.add(b.jeId); });
    });
    // open (not yet invoiced) value
    orders.forEach(so=>{ if(!inR(so.date)||!wfNotCancelled(so))return; const open=(so.lines||[]).reduce((a,l)=>a+Math.max(0,(Number(l.qty)||0)-(Number(l.invoicedQty)||0))*(Number(l.price)||0),0);
      if(open>0.004||R[so.id]){ const r=row(so); r.open=pr2(open); } });
    const rows=Object.values(R).map(r=>{ r.rev=pr2(r.rev); r.cogs=pr2(r.cogs); r.buy=pr2(r.buy); r.cost=pr2(r.cogs+r.buy); r.profit=pr2(r.rev-r.cost);
      r.margin=r.rev?r.profit/r.rev*100:null; r.proj=r.so.projectId||''; return r; })
      .filter(r=>(!PR.cust||r.so.customerId===PR.cust)&&(!PR.proj||r.proj===PR.proj))
      .sort((a,b)=>String(b.so.date||'').localeCompare(String(a.so.date||''))||String(b.so.no).localeCompare(String(a.so.no)));
    // project roll-up incl. tagged journal lines not already counted
    const P={}; const prow=id=>P[id]||(P[id]={id,rev:0,cost:0,other:0,orders:0});
    rows.forEach(r=>{ if(!r.proj) return; const p=prow(r.proj); p.rev+=r.rev; p.cost+=r.cost; p.orders++; });
    Object.entries(S.lineTags||{}).forEach(([k,t])=>{ if(!t||!t.project) return; if(PR.proj&&t.project!==PR.proj) return;
      const i=k.lastIndexOf('|'), jid=k.slice(0,i), idx=+k.slice(i+1); if(used.has(jid)||PR.cust) return;
      const je=prJe(jid); if(!je||!inR(je.date)) return; const l=je.lines[idx]; if(!l) return; const ty=prAccType(l.account);
      if(isRev(ty)) prow(t.project).rev+=(+l.credit||0)-(+l.debit||0); else if(isExp(ty)) prow(t.project).other+=(+l.debit||0)-(+l.credit||0); });
    const projs=Object.values(P).map(p=>{ p.rev=pr2(p.rev); p.cost=pr2(p.cost); p.other=pr2(p.other); p.profit=pr2(p.rev-p.cost-p.other); p.margin=p.rev?p.profit/p.rev*100:null; return p; });
    return {rows,projs};
  }
  const mtone=m=>m==null?'#98a2b3':m<0?'#b42318':m<10?'#d08700':m<25?'#1c5fa8':'#18794e';
  const mtxt=m=>m==null?'—':m.toFixed(1)+'%';
  const mcls=m=>`color:${mtone(m)};font-weight:700`;
  const mbar=m=>`<span class="ax-margin"><span style="${mcls(m)}">${mtxt(m)}</span><span class="ax-bar"><i style="width:${m==null?0:Math.max(3,Math.min(100,Math.abs(m)))}%;background:${mtone(m)}"></i></span></span>`;
  function vProfit(){
    axCss();
    const S=get('S'), projects=(S.projects||[]).filter(p=>p.active!==false), cname=id=>{ const c=(S.customers||[]).find(x=>x.id===id); return c?c.name:''; };
    const pname=id=>{ const p=(S.projects||[]).find(x=>x.id===id); return p?p.code+' · '+p.name:''; };
    const {rows,projs}=prCompute();
    const T=rows.reduce((a,r)=>{ a.rev+=r.rev; a.cogs+=r.cogs; a.buy+=r.buy; a.profit+=r.profit; a.open+=r.open||0; return a; },{rev:0,cogs:0,buy:0,profit:0,open:0});
    const tm=T.rev?(T.profit/T.rev*100):null, loss=rows.filter(r=>r.profit<0).length;
    const projSel=so=>`<select ${allowed('sales',true)?'':'disabled'} class="ax-sel" onchange="erpPrSetProject('${pesc(so.id)}',this.value)" onclick="event.stopPropagation()"><option value="">${ERPText.markupLabel("— none —")}</option>${projects.map(p=>`<option value="${pesc(p.id)}"${so.projectId===p.id?' selected':''}>${pesc(p.code+' · '+p.name)}</option>`).join('')}</select>`;
    const det=r=>`<tr class="ax-open"><td colspan="11"><div class="ax-detail">
      <div><h4>${ERPText.markupLabel("Invoices")}</h4>${r.invs.length?`<table class="ax-tbl"><thead><tr><th>${ERPText.markupLabel("Invoice")}</th><th>${ERPText.markupLabel("Date")}</th><th class="n">${ERPText.markupLabel("Sales")}</th><th class="n">${ERPText.markupLabel("Cost of sales")}</th></tr></thead><tbody>${r.invs.map(i=>`<tr><td class="doc">${pesc(i.no)}${i.credited?`<span class="sub">credited by ${pesc(i.credited)}</span>`:''}</td><td class="nw">${pesc(i.date)}</td><td class="n">${pnum(i.rev)}</td><td class="n">${pnum(i.cogs)}</td></tr>`).join('')}</tbody></table>`:'<p class="ax-note">No invoices yet.</p>'}</div>
      <div><h4>Supplier bills charged to this order</h4>${r.bills.length?`<table class="ax-tbl"><thead><tr><th>${ERPText.markupLabel("Bill")}</th><th>${ERPText.markupLabel("Date")}</th><th>Supplier inv.</th><th class="n">${ERPText.markupLabel("Amount")}</th></tr></thead><tbody>${r.bills.map(b=>`<tr><td class="doc">${pesc(b.no)}</td><td class="nw">${pesc(b.date)}</td><td>${pesc(b.supplier)}</td><td class="n">${pnum(b.amt)}</td></tr>`).join('')}</tbody></table>`:'<p class="ax-note">None. Materials taken from stock are already in cost of sales.</p>'}</div></div></td></tr>`;
    const body=rows.map(r=>{ const credited=r.invs.length&&r.invs.every(i=>i.credited);
      return `<tr style="cursor:pointer" onclick="if(!/SELECT|OPTION/.test(event.target.tagName))erpPrToggle('${pesc(r.so.id)}')"${PR.open===r.so.id?' class="ax-open"':''}>
      <td><span class="doc">${pesc(r.so.no)}</span><span class="sub">${pesc(r.so.date||'')}${credited?' · credited':''}</span></td><td>${pesc(cname(r.so.customerId))}</td><td class="nw">${pesc(r.so.cpoNo||'')}</td>
      <td>${projSel(r.so)}</td><td class="n">${pnum(r.rev)}</td><td class="n">${pnum(r.cogs)}</td><td class="n">${pnum(r.buy)}</td>
      <td class="n" style="font-weight:700;${r.profit<0?'color:#b42318':''}">${pnum(r.profit)}</td><td class="n">${mbar(r.margin)}</td><td class="n">${pnum(r.open||0)}</td><td style="color:var(--mute);width:20px">${PR.open===r.so.id?'▴':'▾'}</td></tr>${PR.open===r.so.id?det(r):''}`; }).join('');
    const pbody=projs.map(p=>`<tr><td><b>${pesc(pname(p.id)||'(deleted project)')}</b></td><td class="n">${p.orders}</td><td class="n">${pnum(p.rev)}</td><td class="n">${pnum(p.cost)}</td><td class="n">${pnum(p.other)}</td><td class="n" style="font-weight:700;${p.profit<0?'color:#b42318':''}">${pnum(p.profit)}</td><td class="n">${mbar(p.margin)}</td></tr>`).join('');
    return `<div class="ax-head"><div><h2>${ERPText.markupLabel("Profit by order &amp; project")}</h2><p>Sales, cost and gross profit of every sales order and project — amounts in SAR excluding VAT.</p></div>
      <div class="ax-act"><button type="button" class="ghost" onclick="erpPrCsv()">${ERPText.markupLabel("Export Excel")}</button><button type="button" onclick="erpPrPdf()">${ERPText.markupLabel("Print / PDF")}</button></div></div>
    <div class="ax-card"><div class="ax-cb"><form onsubmit="return erpPrFilter(event)" class="ax-filters">
      <label>${ERPText.markupLabel("From")}<input type="date" name="from" value="${pesc(PR.from)}"></label><label>${ERPText.markupLabel("To")}<input type="date" name="to" value="${pesc(PR.to)}"></label>
      <label>${ERPText.markupLabel("Customer")}<select name="cust"><option value="">${ERPText.markupLabel("All customers")}</option>${(S.customers||[]).map(c=>`<option value="${pesc(c.id)}"${PR.cust===c.id?' selected':''}>${pesc(c.name)}</option>`).join('')}</select></label>
      <label>${ERPText.markupLabel("Project")}<select name="proj"><option value="">${ERPText.markupLabel("All projects")}</option>${projects.map(p=>`<option value="${pesc(p.id)}"${PR.proj===p.id?' selected':''}>${pesc(p.code+' · '+p.name)}</option>`).join('')}</select></label>
      <button>${ERPText.markupLabel("Apply")}</button>${PR.from||PR.to||PR.cust||PR.proj?`<button type="button" class="ghost" onclick="erpPrClear()">${ERPText.markupLabel("Clear")}</button>`:''}</form></div></div>
    <div class="ax-kpis">
      <div class="ax-kpi info"><div class="l">${ERPText.markupLabel("Sales")}</div><div class="v">${pnum(T.rev)}</div><div class="s">${rows.length} order(s) / direct invoice(s)</div></div>
      <div class="ax-kpi"><div class="l">${ERPText.markupLabel("Cost")}</div><div class="v">${pnum(T.cogs+T.buy)}</div><div class="s">${ERPText.markupLabel("Cost of sales")} ${pnum(T.cogs)} · purchases ${pnum(T.buy)}</div></div>
      <div class="ax-kpi ${T.profit<0?'bad':'ok'}"><div class="l">${ERPText.markupLabel("Gross profit")}</div><div class="v" style="${T.profit<0?'color:#b42318':''}">${pnum(T.profit)}</div><div class="s">${loss?`<span style="color:#b42318;font-weight:600">${loss} order(s) at a loss</span>`:'No order at a loss'}</div></div>
      <div class="ax-kpi ${tm!=null&&tm<10?'warn':'ok'}"><div class="l">${ERPText.markupLabel("Margin")}</div><div class="v" style="${mcls(tm)}">${mtxt(tm)}</div><div class="s">Gross profit ÷ sales</div></div>
      <div class="ax-kpi warn"><div class="l">${ERPText.markupLabel("Still to invoice")}</div><div class="v">${pnum(T.open)}</div><div class="s">Open quantities × order price</div></div></div>
    <div class="ax-card"><div class="ax-ch"><h3>${ERPText.markupLabel("By sales order")}</h3><span class="muted">Click a row for its invoices and bills · direct invoices are listed by invoice number</span></div>
      <div class="ax-cb flush" style="overflow:auto">${rows.length?`<table class="ax-tbl"><thead><tr><th>${ERPText.markupLabel("Order")}</th><th>${ERPText.markupLabel("Customer")}</th><th>${ERPText.markupLabel("Customer PO")}</th><th>${ERPText.markupLabel("Project")}</th><th class="n">${ERPText.markupLabel("Sales")}</th><th class="n">${ERPText.markupLabel("Cost of sales")}</th><th class="n">${ERPText.markupLabel("Direct purchases")}</th><th class="n">${ERPText.markupLabel("Gross profit")}</th><th class="n">${ERPText.markupLabel("Margin")}</th><th class="n">${ERPText.markupLabel("Still to invoice")}</th><th></th></tr></thead>
      <tbody>${body}</tbody><tfoot><tr><td colspan="4">${ERPText.markupLabel("Total")}</td><td class="n">${pnum(T.rev)}</td><td class="n">${pnum(T.cogs)}</td><td class="n">${pnum(T.buy)}</td><td class="n">${pnum(T.profit)}</td><td class="n">${mbar(tm)}</td><td class="n">${pnum(T.open)}</td><td></td></tr></tfoot></table>`:'<div class="ax-empty"><b>No orders or invoices for this filter</b>Change the dates or filters above.</div>'}</div></div>
    <div class="ax-card"><div class="ax-ch"><h3>${ERPText.markupLabel("By project")}</h3><span class="muted">Orders assigned to the project + journal lines tagged with it in Finance Operations</span></div>
      <div class="ax-cb flush">${projs.length?`<table class="ax-tbl"><thead><tr><th>${ERPText.markupLabel("Project")}</th><th class="n">${ERPText.markupLabel("Orders")}</th><th class="n">${ERPText.markupLabel("Sales")}</th><th class="n">${ERPText.markupLabel("Order costs")}</th><th class="n">${ERPText.markupLabel("Other project expenses")}</th><th class="n">${ERPText.markupLabel("Profit")}</th><th class="n">${ERPText.markupLabel("Margin")}</th></tr></thead><tbody>${pbody}</tbody></table>`
        :`<div class="ax-empty"><b>${projects.length?'No project totals yet':'No projects yet'}</b>${projects.length?'Choose a project on an order above.':'Create projects in Accounting › Finance Operations, then choose the project on each order.'}</div>`}</div></div>`;
  }
  window.erpPrClear=function(){ Object.assign(PR,{from:'',to:'',cust:'',proj:''}); get('render')(); };
  window.erpPrFilter=function(e){ e.preventDefault(); const f=Object.fromEntries(new FormData(e.target)); Object.assign(PR,{from:f.from||'',to:f.to||'',cust:f.cust||'',proj:f.proj||''}); get('render')(); return false; };
  window.erpPrToggle=function(id){ PR.open=PR.open===id?null:id; get('render')(); };
  window.erpPrSetProject=function(soId,projId){if(!allRead()||!allowed('sales',true))return deny();
    try{ const run=get('atomicRun')||(f=>f()); run(()=>{ const S=get('S'); const so=String(soId).startsWith('inv:')?(S.invoices||[]).find(x=>x.id===String(soId).slice(4)):(S.salesOrders||[]).find(x=>x.id===soId); if(!so) throw new Error('Order or invoice not found');if(projId&&!(S.projects||[]).some(p=>p.id===projId&&p.active!==false))throw Error('Unknown project');
        so.projectId=projId||''; const al=get('auditLog'); if(typeof al==='function') al('project',so.no,projId?'order assigned to project':'project removed from order'); });
      get('save')(); get('render')(); const t=get('toast'); if(t) t('Project saved on order'); }
    catch(x){ const t=get('toast'); if(t) t(x.message,true); }
  };
  window.erpPrCsv=function(){if(!allRead())return deny();
    const S=get('S'), {rows}=prCompute();
    const cname=id=>{ const c=(S.customers||[]).find(x=>x.id===id); return c?c.name:''; }, pname=id=>{ const p=(S.projects||[]).find(x=>x.id===id); return p?p.code:''; };
    listXlsx('profit-by-order.xlsx','Profit by order',['Order','Date','Customer','Customer PO','Project','Sales','Cost of sales','Direct purchases','Gross profit','Margin %','Still to invoice'],
      rows.map(r=>[r.so.no,r.so.date,cname(r.so.customerId),r.so.cpoNo||'',pname(r.proj),r.rev,r.cogs,r.buy,r.profit,r.margin==null?'':r.margin.toFixed(1),r.open||0]));
  };
  window.erpPrPdf=function(){if(!allRead())return deny();
    const S=get('S'), {rows,projs}=prCompute(), cname=id=>{ const c=(S.customers||[]).find(x=>x.id===id); return c?c.name:''; }, pname=id=>{ const p=(S.projects||[]).find(x=>x.id===id); return p?p.code+' · '+p.name:''; };
    const T=rows.reduce((a,r)=>{ a.rev+=r.rev; a.cogs+=r.cogs; a.buy+=r.buy; a.profit+=r.profit; a.open+=r.open||0; return a; },{rev:0,cogs:0,buy:0,profit:0,open:0}), tm=T.rev?(T.profit/T.rev*100):null;
    const flt=[PR.from||PR.to?`Period ${PR.from||'start'} to ${PR.to||'today'}`:'All dates',PR.cust?cname(PR.cust):'All customers',PR.proj?pname(PR.proj):'All projects'].join(' · ');
    const body=`<h1>PROFIT BY ORDER &amp; PROJECT | الربحية حسب الطلب والمشروع</h1><p style="text-align:center;margin:0 0 8px">${pesc(flt)} · amounts in SAR excluding VAT · printed ${pesc(get('today')())}</p>
      <table class="grid"><tr><th>${ERPText.markupLabel("Order")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Customer")}</th><th>${ERPText.markupLabel("Customer PO")}</th><th>${ERPText.markupLabel("Project")}</th><th class="r" style="text-align:right">${ERPText.markupLabel("Sales")}</th><th class="r" style="text-align:right">${ERPText.markupLabel("Cost of sales")}</th><th class="r" style="text-align:right">${ERPText.markupLabel("Direct purchases")}</th><th class="r" style="text-align:right">${ERPText.markupLabel("Gross profit")}</th><th class="r" style="text-align:right">${ERPText.markupLabel("Margin")}</th><th class="r" style="text-align:right">${ERPText.markupLabel("Still to invoice")}</th></tr>
      ${rows.map(r=>`<tr><td>${pesc(r.so.no)}</td><td>${pesc(r.so.date||'')}</td><td>${pesc(cname(r.so.customerId))}</td><td>${pesc(r.so.cpoNo||'')}</td><td>${pesc(pname(r.proj))}</td><td class="r" style="text-align:right">${pnum(r.rev)}</td><td class="r" style="text-align:right">${pnum(r.cogs)}</td><td class="r" style="text-align:right">${pnum(r.buy)}</td><td class="r" style="text-align:right"><b>${pnum(r.profit)}</b></td><td class="r" style="text-align:right">${mtxt(r.margin)}</td><td class="r" style="text-align:right">${pnum(r.open||0)}</td></tr>`).join('')}
      <tr><th colspan="5">${ERPText.markupLabel("Total")}</th><th class="r" style="text-align:right">${pnum(T.rev)}</th><th class="r" style="text-align:right">${pnum(T.cogs)}</th><th class="r" style="text-align:right">${pnum(T.buy)}</th><th class="r" style="text-align:right">${pnum(T.profit)}</th><th class="r" style="text-align:right">${mtxt(tm)}</th><th class="r" style="text-align:right">${pnum(T.open)}</th></tr></table>
      ${projs.length?`<div class="sec">By project | حسب المشروع</div><table class="grid"><tr><th>${ERPText.markupLabel("Project")}</th><th class="r" style="text-align:right">${ERPText.markupLabel("Orders")}</th><th class="r" style="text-align:right">${ERPText.markupLabel("Sales")}</th><th class="r" style="text-align:right">${ERPText.markupLabel("Order costs")}</th><th class="r" style="text-align:right">${ERPText.markupLabel("Other project expenses")}</th><th class="r" style="text-align:right">${ERPText.markupLabel("Profit")}</th><th class="r" style="text-align:right">${ERPText.markupLabel("Margin")}</th></tr>
      ${projs.map(p=>`<tr><td>${pesc(pname(p.id))}</td><td class="r" style="text-align:right">${p.orders}</td><td class="r" style="text-align:right">${pnum(p.rev)}</td><td class="r" style="text-align:right">${pnum(p.cost)}</td><td class="r" style="text-align:right">${pnum(p.other)}</td><td class="r" style="text-align:right"><b>${pnum(p.profit)}</b></td><td class="r" style="text-align:right">${mtxt(p.margin)}</td></tr>`).join('')}</table>`:''}
      <p class="note">Sales = invoice income excluding VAT; credited invoices count as zero. Cost of sales = stock cost of materials sold. Direct purchases = supplier bill lines charged to the order. Other project expenses = journal lines tagged with the project.</p>
      <style>@page{size:A4 landscape;margin:9mm} .grid td,.grid th{font-size:11px;padding:4px 5px}</style>`;
    get('dxOpen')('Profit by order',body);
  };
  function addProfitView(){
    const V=get('VIEWS'), A=get('APPS'); if(V&&!V.soprofit) V.soprofit=()=>allRead()?vProfit():'<div class="card">Accounting, Sales and Purchase read access required.</div>';
    if(A&&A.sales&&!A.sales.items.some(i=>i[0]==='soprofit')) A.sales.items.push(['soprofit','Profit by order']);
  }

  /* ---------------- more imports: quotations, purchase orders, supplier timesheets, attendance ----------------
     Uses the existing Import data page (file upload, column matching, check, preview, import).
     Every file is checked completely first; if any row is wrong nothing is imported.
     Rows with the same reference become one document. Imported documents are drafts — nothing is posted
     to the accounts. Re-importing the same reference is refused, so nothing is created twice. */
  const IMP_NEW={
    quotations:{label:'Quotations (Excel or CSV)',
      h:['quotation_ref','customer','date','valid_until','type','subject','attention','description','item_code','unit','quantity','unit_price','discount_pct','vat_category','account_code','note'],
      ex:[['Q-OLD-1','Sample Customer','2026-12-01','2026-12-31','EQ','Crane rental Jubail','Mr. Ali','Crane 100t with operator','','MON','1','45000','','S','',''],
          ['Q-OLD-1','Sample Customer','2026-12-01','2026-12-31','EQ','Crane rental Jubail','Mr. Ali','Mobilisation','','LUMP','1','3000','','S','','']],
      f:[['quotation_ref','Quotation reference (rows with the same reference = one quotation)',1],['customer','Customer (exact name in Customers)',1],['date','Quotation date',1],
         ['valid_until','Valid until'],['type','Type: EQ = equipment rental, MT = material supply'],['subject','Subject'],['attention','Attention (contact person)'],
         ['description','Line description',1],['item_code','Item code (optional)'],['unit','Unit (EA, HR, DAY, MON…)'],['quantity','Quantity',1],['unit_price','Unit price (excl. VAT)',1],
         ['discount_pct','Discount %'],['vat_category','VAT category (S, Z, E or O)'],['account_code','Revenue account code (optional)'],['note','Note']]},
    purchaseorders:{label:'Purchase orders to suppliers (Excel or CSV)',
      h:['po_ref','supplier','date','description','item_code','unit','quantity','unit_price','vat_category','account_code','note'],
      ex:[['PO-OLD-7','Sample Supplier','2026-12-02','Steel pipe 6m','','EA','20','60','S','','']],
      f:[['po_ref','PO reference (rows with the same reference = one purchase order)',1],['supplier','Supplier (exact name in Suppliers)',1],['date','PO date',1],
         ['description','Line description',1],['item_code','Item code (optional)'],['unit','Unit'],['quantity','Quantity',1],['unit_price','Unit price (excl. VAT)',1],
         ['vat_category','VAT category (S, Z, E or O)'],['account_code','Expense / stock account code (optional)'],['note','Note']]},
    supts:{label:'Supplier timesheets (Excel or CSV)',
      h:['supplier','month','type','start_date','end_date','equipment_or_name','plate_or_id','driver_name','driver_iqama','date','hours','overtime_hours','day_status','release_date','official_holiday','prepared_by','approved_by','note'],
      ex:[['Sample Supplier','2026-11','EQ','2026-11-01','2026-11-30','Excavator','ABC 1234','Sample Driver','','2026-11-01','8.50','','work','','no','','','']],
      f:[['supplier','Supplier',1],['month','Reference month YYYY-MM',1],['type','EQ or MP'],['start_date','Start date',1],['end_date','End date',1],['equipment_or_name','Equipment or worker',1],['plate_or_id','Plate (optional)'],['driver_name','Driver for equipment'],['driver_iqama','Iqama (optional)'],['date','Daily date',1],['hours','Regular hours'],['overtime_hours','Overtime hours'],['day_status','work / standby / off / holiday / breakdown / nowork / released'],['release_date','Release date'],['official_holiday','yes or no'],['prepared_by','Prepared by'],['approved_by','Approved by'],['note','Note']]},
    attendance:{label:'Employee attendance (Excel or CSV)',
      h:['employee','identity_no','date','check_in','check_out','hours','note'],
      ex:[['Mohammed Al Harbi','','2026-12-01','07:00','17:00','',''],['Mohammed Al Harbi','','2026-12-02','','','8','sick half day? write a note']],
      f:[['employee','Employee name (as in Employee Master)'],['identity_no','Iqama / National ID (used first if given)'],['date','Date',1],
         ['check_in','Check-in time (HH:MM)'],['check_out','Check-out time (HH:MM)'],['hours','Hours (if no check-in / check-out)'],['note','Note']]}
  };
  const impStr=(r,k)=>String(r[k]??'').trim();
  function impDate(v){ v=String(v??'').trim(); if(!v) return '';
    if(/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    let m=/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(v); if(m) return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
    m=/^(\d{4})[\/.](\d{1,2})[\/.](\d{1,2})$/.exec(v); if(m) return `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
    if(/^\d{5}(\.\d+)?$/.test(v)){ const d=new Date(Date.UTC(1899,11,30)+Math.floor(Number(v))*864e5); return d.toISOString().slice(0,10); }   // Excel date number
    return 'bad'; }
  function impTime(v){ v=String(v??'').trim(); if(!v) return '';
    if(/^0?\.\d+$|^0$/.test(v)){ const mins=Math.round(Number(v)*1440); return String(Math.floor(mins/60)%24).padStart(2,'0')+':'+String(mins%60).padStart(2,'0'); }   // Excel time
    const m=/^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(am|pm)?$/i.exec(v); if(!m) return 'bad';
    let h=Number(m[1]); const mi=Number(m[2]); if(m[3]){ const pm=/pm/i.test(m[3]); if(h===12) h=pm?12:0; else if(pm) h+=12; }
    if(h>23||mi>59) return 'bad'; return String(h).padStart(2,'0')+':'+String(mi).padStart(2,'0'); }
  const impNum=v=>{ const t=String(v??'').replace(/[,\s]|SAR/gi,''); return t===''?NaN:Number(t); };
  const okDate=d=>{ const vd=get('validDate'); return d&&d!=='bad'&&(typeof vd==='function'?vd(d):true); };
  function impItem(code){ const S=get('S'); if(!code) return null; const c=code.toLowerCase(); return (S.items||[]).find(i=>String(i.code||'').toLowerCase()===c)||null; }
  // validate by running the real create function and rolling it back
  const DRY={};
  function dryRun(fn){ const run=get('atomicRun'); try{ run(()=>{ fn(); throw DRY; }); }catch(e){ if(e!==DRY) throw e; } }
  function checkDocs(kind,rows){
    const S=get('S'), errs=[], plan=[], groups=new Map(), isQ=kind==='quotations';
    if(!rows.length) errs.push('The file has no data rows.');
    rows.forEach((r,i)=>{ const row=i+2, ref=impStr(r,isQ?'quotation_ref':'po_ref'), pname=impStr(r,isQ?'customer':'supplier'), date=impDate(r.date);
      if(!ref) return errs.push(`Row ${row}: ${isQ?'quotation':'PO'} reference is required`);
      const party=(isQ?S.customers:S.suppliers).find(x=>x.name.trim().toLowerCase()===pname.toLowerCase());
      if(!party) return errs.push(`Row ${row}: ${isQ?'customer':'supplier'} "${pname}" is not in ${isQ?'Customers':'Suppliers'}`);
      if(!okDate(date)) return errs.push(`Row ${row}: date "${impStr(r,'date')}" is not a date (use YYYY-MM-DD or DD/MM/YYYY)`);
      const qty=impNum(r.quantity), price=impNum(r.unit_price), disc=impNum(r.discount_pct);
      if(!impStr(r,'description')) return errs.push(`Row ${row}: description is required`);
      if(!(qty>0)) return errs.push(`Row ${row}: quantity must be more than 0`);
      if(!(price>=0)) return errs.push(`Row ${row}: unit price must be a number`);
      if(!isNaN(disc)&&(disc<0||disc>100)) return errs.push(`Row ${row}: discount must be between 0 and 100`);
      const it=impItem(impStr(r,'item_code')); if(impStr(r,'item_code')&&!it) return errs.push(`Row ${row}: item code "${impStr(r,'item_code')}" is not in Items`);
      const accCode=impStr(r,'account_code'); if(accCode){ const a=get('acc')(accCode); if(!a||a.active===false) return errs.push(`Row ${row}: account ${accCode} is not an active account`); }
      const cat=(impStr(r,'vat_category')||(it&&it.cat)||'S').toUpperCase(); if(!['S','Z','E','O'].includes(cat)) return errs.push(`Row ${row}: VAT category must be S, Z, E or O`);
      const key=party.id+'|'+ref;
      if(!groups.has(key)) groups.set(key,{row,ref,party,date,validUntil:impDate(r.valid_until),type:/^mt/i.test(impStr(r,'type'))?'MT':'EQ',subject:impStr(r,'subject'),attention:impStr(r,'attention'),note:impStr(r,'note'),lines:[]});
      const gr=groups.get(key); if(gr.date!==date) return errs.push(`Row ${row}: ${ref} has more than one date in the file`);
      gr.lines.push({desc:impStr(r,'description'),itemId:it?it.id:'',unit:(impStr(r,'unit')||(it&&it.unit)||'EA').toUpperCase(),qty,price,disc:isNaN(disc)?0:disc,cat,
        account:accCode||(it?String(isQ?(it.incomeAccount||it.account||''):(it.expenseAccount||'')):''),reason:''});
    });
    groups.forEach(gr=>{
      const list=isQ?(S.quotations||[]):(S.purchaseOrders||[]);
      if(list.some(d=>d.importRef===gr.ref&&(isQ?d.customerId:d.supplierId)===gr.party.id)) return errs.push(`Row ${gr.row}: ${gr.ref} for ${gr.party.name} was already imported`);
      if(gr.validUntil&&!okDate(gr.validUntil)) return errs.push(`Row ${gr.row}: valid-until date is not a date`);
      const d=isQ?{customerId:gr.party.id,date:gr.date,validUntil:gr.validUntil||'',qkind:gr.type,subject:gr.subject,attention:gr.attention,note:gr.note,status:'draft',lines:gr.lines}
                 :{supplierId:gr.party.id,date:gr.date,note:gr.note,lines:gr.lines.map(({disc,...l})=>l)};
      try{ dryRun(()=>isQ?get('createQuotation')(d,null):get('createPurchaseOrder')(d)); plan.push({d,ref:gr.ref,label:`${gr.party.name} · ${gr.ref} · ${gr.lines.length} line(s)`}); }
      catch(e){ errs.push(`Row ${gr.row}: ${gr.ref}: ${e.message}`); }
    });
    return {errs,plan};
  }
  function checkSupTs(rows){
    const S=get('S'),errs=[],plan=[],groups=new Map();
    if(!rows.length)errs.push('The file has no data rows.');
    rows.forEach((r,i)=>{
      const row=i+2, fail=m=>errs.push('Row '+row+': '+m), sup=S.suppliers.find(x=>x.name.trim().toLowerCase()===impStr(r,'supplier').toLowerCase()),date=impDate(r.date),start=impDate(r.start_date),end=impDate(r.end_date);
      const dates=tsxDates(start,end),month=impStr(r,'month'),type=/^mp|man/i.test(impStr(r,'type'))?'mp':'eq',name=impStr(r,'equipment_or_name'),driver=impStr(r,'driver_name'),plate=impStr(r,'plate_or_id'),iqama=impStr(r,'driver_iqama'),status=(impStr(r,'day_status')||'work').toLowerCase(),release=impDate(r.release_date);
      if(!sup||!okDate(date)||!dates.includes(date)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!name||type==='eq'&&!driver)return fail('Supplier, reference month, start/end dates, date and equipment/driver name are required.');
      if(!Object.hasOwn(tsxStates,status)||release&&!dates.includes(release))return fail('Invalid day status or release date.');
      const num=k=>impStr(r,k)===''?null:impNum(r[k]),h=num('hours'),ot=num('overtime_hours'),st=release&&date>release?'released':status;
      if([h,ot].some(n=>n!==null&&(!Number.isFinite(n)||n<0||n>24||Math.abs(n*100-Math.round(n*100))>1e-6))||(!tsxHasHours(st)&&(h>0||ot>0)))return fail('Hours and status conflict or hours are invalid.');
      const key=[sup.id,month,type,start,end].join('|');
      if(!groups.has(key))groups.set(key,{row,sup,month,type,start,end,dates,rows:new Map(),holidays:new Set(),prepared:impStr(r,'prepared_by'),approved:impStr(r,'approved_by'),note:impStr(r,'note')});
      const gr=groups.get(key),rk=[name.toLowerCase(),plate.toLowerCase(),driver.toLowerCase(),iqama].join('|');
      if(!gr.rows.has(rk))gr.rows.set(rk,{name,sub:plate,driverName:driver,iqama,releaseDate:release,days:dates.map(()=>null),overtime:dates.map(()=>null),dayStates:dates.map(d=>release&&d>release?'released':'work'),seen:new Set()});
      const tr=gr.rows.get(rk),di=dates.indexOf(date);
      if(tr.seen.has(date)||tr.releaseDate!==release)return fail('Duplicate day or conflicting release dates.');
      tr.seen.add(date);tr.days[di]=tsxHasHours(st)?h:null;tr.overtime[di]=ot>0?ot:null;tr.dayStates[di]=st;
      if(/^(yes|true|1|holiday)$/i.test(impStr(r,'official_holiday')))gr.holidays.add(date);
    });
    groups.forEach(gr=>{
      if((S.supplierTimesheets||[]).some(t=>t.supplierId===gr.sup.id&&t.month===gr.month&&t.type===gr.type&&tsxPeriod(t).start===gr.start&&tsxPeriod(t).end===gr.end))return errs.push('Row '+gr.row+': matching timesheet already exists.');
      plan.push({gr,label:gr.sup.name+' / '+gr.start+' to '+gr.end+' / '+gr.rows.size+' row(s)'});
    });
    return {errs,plan};
  }
  function checkAttendance(rows){
    const S=get('S'), errs=[], plan=[], skipped=[], seen=new Set(), std=Math.max(1,Number(S.settings&&S.settings.shiftHours)||8);
    if(!rows.length) errs.push('The file has no data rows.');
    rows.forEach((r,i)=>{ const row=i+2, idn=impStr(r,'identity_no'), nm=impStr(r,'employee').toLowerCase(), date=impDate(r.date);
      const emps=S.employees||[]; let e=idn?emps.find(x=>String(x.identityNo||'')===idn):null;
      if(!e&&nm){ const m=emps.filter(x=>String(x.name||'').trim().toLowerCase()===nm); if(m.length>1) return errs.push(`Row ${row}: two employees are named "${impStr(r,'employee')}" — add the Iqama / ID column`); e=m[0]; }
      if(!e) return errs.push(`Row ${row}: employee "${impStr(r,'employee')||idn}" is not in Employee Master`);
      if(!okDate(date)) return errs.push(`Row ${row}: date "${impStr(r,'date')}" is not a date`);
      const ci=impTime(r.check_in), co=impTime(r.check_out); if(ci==='bad'||co==='bad'||!!ci!==!!co) return errs.push(`Row ${row}: times must be HH:MM (e.g. 07:30 or 5:00 PM)`);
      let hours; if(ci&&co){ const hf=get('hr43AttendanceHours'); hours=typeof hf==='function'?hf({checkIn:ci,checkOut:co}):0; }
      else { hours=impNum(r.hours); if(!(hours>=0)||hours>24) return errs.push(`Row ${row}: give check-in and check-out, or hours between 0 and 24`); }
      const k=e.id+'|'+date; if(seen.has(k)) return errs.push(`Row ${row}: ${e.name} appears twice for ${date}`); seen.add(k);
      if((S.attendance||[]).some(a=>a.empId===e.id&&a.date===date)){ skipped.push(row); return; }
      plan.push({rec:{empId:e.id,date,checkIn:ci,checkOut:co,hours:Math.round(hours*100)/100,overtimeHours:Math.max(0,Math.round((hours-std)*100)/100),status:'recorded',note:impStr(r,'note')},label:e.name+' · '+date});
    });
    return {errs,plan,skipped};
  }
  function applyNew(kind,plan){
    const S=get('S'), al=get('auditLog')||(()=>{}), uid=get('uid')||(p=>p+'-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6));
    plan.forEach(p=>{
      if(kind==='quotations'){ if(S.quotations.some(x=>x.importRef===p.ref&&x.customerId===p.d.customerId))throw Error('Quotation already imported'); const q=get('createQuotation')(p.d,null); q.importRef=p.ref; al('import',q.no,'quotation imported from '+p.ref); }
      if(kind==='purchaseorders'){ if(S.purchaseOrders.some(x=>x.importRef===p.ref&&x.supplierId===p.d.supplierId))throw Error('Purchase order already imported'); const po=get('createPurchaseOrder')(p.d); po.importRef=p.ref; al('import',po.no,'purchase order imported from '+p.ref); }
      if(kind==='supts'){ const gr=p.gr, L=S.supplierTimesheets||(S.supplierTimesheets=[]); if(L.some(t=>t.supplierId===gr.sup.id&&t.type===gr.type&&t.month===gr.month&&tsxPeriod(t).start===gr.start&&tsxPeriod(t).end===gr.end))throw Error('Timesheet already imported');
        const rec={id:uid('sts'),no:get('nextSTSNo')(gr.type,gr.month),type:gr.type,supplierId:gr.sup.id,month:gr.month,startDate:gr.start,endDate:gr.end,holidayDates:[...gr.holidays].sort(),overtimeEnabled:[...gr.rows.values()].some(r=>r.overtime.some(x=>x>0)),status:'draft',
          rows:[...gr.rows.values()].map(({seen,...r})=>r),preparedBy:gr.prepared,preparedTitle:'',approvedBy:gr.approved,note:gr.note,updatedOn:get('today')()};
        L.push(rec); al('import',rec.no,'supplier timesheet imported'); }
      if(kind==='attendance'){ const S2=get('S'); if(S2.attendance?.some(a=>a.empId===p.rec.empId&&a.date===p.rec.date))throw Error('Attendance already recorded'); S2.attendance=S2.attendance||[]; const rec={id:uid('att'),...p.rec}; S2.attendance.push(rec); }
    });
    if(kind==='attendance') al('import','attendance',`${plan.length} attendance record(s) imported`);
  }
  function addImports(){
    const T=get('TEMPLATES'), L=get('IMPORT_LABEL'), F=get('IMPORT_FIELDS'), NUM=get('IMPORT_NUM'), SYN=get('IMPORT_SYN');
    if(!T||!L||!F) return;
    Object.entries(IMP_NEW).forEach(([k,v])=>{ if(!L[k]) L[k]=v.label; if(!T[k]) T[k]={h:v.h,ex:v.ex}; if(!F[k]) F[k]=v.f; });
    if(NUM) ['quantity','unit_price','discount_pct','hours'].forEach(x=>NUM.add(x));
    if(SYN){ const add=(k,a)=>{ SYN[k]=SYN[k]||[]; a.forEach(x=>{ if(!SYN[k].includes(x)) SYN[k].push(x); }); };
      add('quotation_ref',['quotation_no','quote_no','quotation','ref','reference']); add('po_ref',['po_no','po_number','purchase_order','po','ref','reference']);
      add('customer',['customer_name','client','party']); add('supplier',['supplier_name','vendor']); add('quantity',['qty']); add('unit_price',['price','rate']);
      add('item_code',['code','item','sku']); add('equipment_or_name',['equipment','name','description','asset']); add('plate_or_id',['plate','plate_no','serial','id_no','iqama']);
      add('employee',['employee_name','name']); add('identity_no',['iqama','iqama_no','id_no','national_id']); add('check_in',['in','time_in','in_time']); add('check_out',['out','time_out','out_time']);
      add('discount_pct',['discount','disc']); add('valid_until',['validity','valid_till','expiry']); }
    const ci=get('checkImport'); if(typeof ci==='function'&&!ci.__imp){
      const w=function(kind,rows){ if(kind==='quotations'||kind==='purchaseorders') return checkDocs(kind,rows); if(kind==='supts') return checkSupTs(rows); if(kind==='attendance') return checkAttendance(rows); return ci.apply(this,arguments); };
      w.__imp=1; checkImport=w; }
    const ap=get('applyImport'); if(typeof ap==='function'&&!ap.__imp){
      const w=function(){ if(!adminOnly())return deny(); const pi=get('pendingImport'); if(!pi||!IMP_NEW[pi.kind]) return ap.apply(this,arguments);
        try{ get('atomicRun')(()=>applyNew(pi.kind,pi.plan)); pendingImport=null; importState={kind:'',headers:[],rows:[]}; get('save')(); get('render')(); get('toast')(`Imported ${pi.plan.length} ${IMP_NEW[pi.kind].label.replace(/ \(.*$/,'').toLowerCase()}`); }
        catch(err){ get('toast')('Import stopped: '+err.message,true); } };
      w.__imp=1; applyImport=w; }
  }

  /* ---------------- Purchase Request Form (PRF) ----------------
     Staff ask for materials or services → manager approves or rejects → purchasing turns the
     approved request into a purchase order. Nothing posts to the accounts. Printable form for signatures. */
  const PRF_UI={open:false,edit:'',conv:'',filter:'open'};
  // The purchase request screen's state and its original drawing, for the record window (45-purchase-requests.js).
  window.erpPrfUi=PRF_UI;window.erpPrfView=()=>vPRF();
  const PRF_ST={draft:'Draft',submitted:'Waiting approval',approved:'Approved',rejected:'Rejected',rfq:'Sent for quotes',ordered:'PO raised',cancelled:'Cancelled'};
  const prfList=()=>{ const S=get('S'); return S.purchaseRequests||[]; };
  function prfNo(date){ const y=String(date).slice(0,4), m=String(date).slice(5,7), pre=`PRF-${y}/${m}-`; let max=0;
    prfList().forEach(r=>{ if(String(r.no).startsWith(pre)){ const n=Number(String(r.no).slice(pre.length)); if(n>max) max=n; } }); return pre+String(max+1).padStart(4,'0'); }
  const prfUser=()=>{ const C=window.ERPCloud; const u=C&&C.active&&C.state&&C.state.user; return u?(u.name||u.username):''; };
  const prfTotal=r=>pr2((r.lines||[]).reduce((a,l)=>a+(Number(l.qty)||0)*(Number(l.estPrice)||0),0));
  const prfPill=st=>`<span class="ax-pill ${({draft:'grey',submitted:'warn',approved:'ok',rejected:'bad',rfq:'violet',ordered:'info',cancelled:'grey'})[st]||'grey'}">${PRF_ST[st]||st}</span>`;
  function prfLineRow(l){ l=l||{}; const S=get('S');
    const items=itemsForPick(l.itemId).map(i=>`<option value="${pesc(i.id)}"${i.id===l.itemId?' selected':''}>${pesc((i.code?i.code+' · ':'')+i.name)}</option>`).join('');
    return `<tr class="prf-l"><td><select class="pl-item" onchange="erpPrfItem(this)"><option value="">— free text —</option>${items}</select></td>
      <td><input class="pl-desc" value="${pesc(l.desc||'')}" placeholder="${ERPText.markupLabel("Description / specification")}"></td>
      <td><input class="pl-unit" value="${pesc(l.unit||'EA')}"></td><td><input class="pl-qty" type="number" min="0" step="any" value="${l.qty??''}"></td>
      <td><input class="pl-price" type="number" min="0" step="0.01" value="${l.estPrice??''}" placeholder="0.00"></td>
      <td><input class="pl-rem" value="${pesc(l.remarks||'')}" placeholder="Brand, size, urgency…"></td><td><button type="button" class="ghost ax-sm" title="${ERPText.markupLabel("Remove line")}" onclick="this.closest('tr').remove()">✕</button></td></tr>`; }
  function vPRF(){
    axCss();
    const S=get('S'), list=prfList(), ed=PRF_UI.edit?list.find(r=>r.id===PRF_UI.edit):null, today=get('today')();
    const emps=(S.employees||[]).filter(e=>e.status!=='left'), projects=(S.projects||[]).filter(p=>p.active!==false);
    const form=allowed('purchase',true)&&PRF_UI.open?`<div class="ax-card"><div class="ax-ch"><h3>${ed?'Edit '+pesc(ed.no):ERPText.text("New purchase request")}</h3><span class="muted">After approval it becomes a purchase order or a request for supplier quotes. Nothing is posted to the accounts.</span></div>
      <div class="ax-cb"><form onsubmit="return erpPrfSave(event)"><div class="ax-form">
        <label>${ERPText.markupLabel("Date")}<input type="date" name="date" value="${pesc(ed?ed.date:today)}" required></label>
        <label>${ERPText.markupLabel("Needed by")}<input type="date" name="needBy" value="${pesc(ed?ed.needBy:'')}"></label>
        <label>${ERPText.markupLabel("Requested by")}<input name="requestedBy" list="prfEmps" value="${pesc(ed?ed.requestedBy:prfUser())}" required placeholder="${ERPText.markupLabel("Employee name")}"><datalist id="prfEmps">${emps.map(e=>`<option value="${pesc(e.name)}">`).join('')}</datalist></label>
        <label>${ERPText.markupLabel("Department")}<input name="department" value="${pesc(ed?ed.department:'')}" placeholder="Operations, Workshop, Sales…"></label>
        <label>${ERPText.markupLabel("Project")}<select name="projectId"><option value="">${ERPText.markupLabel("— none —")}</option>${projects.map(p=>`<option value="${pesc(p.id)}"${ed&&ed.projectId===p.id?' selected':''}>${pesc(p.code+' · '+p.name)}</option>`).join('')}</select></label>
        <label>Deliver to / site<input name="site" value="${pesc(ed?ed.site:'')}" placeholder="Site, camp or warehouse"></label>
        <label>Suggested supplier<select name="supplierId"><option value="">— purchasing to choose —</option>${(S.suppliers||[]).map(x=>`<option value="${pesc(x.id)}"${ed&&ed.supplierId===x.id?' selected':''}>${pesc(x.name)}</option>`).join('')}</select></label>
        <label>Priority<select name="priority">${['Normal','Urgent','Emergency'].map(x=>`<option${ed&&ed.priority===x?' selected':''}>${x}</option>`).join('')}</select></label>
        <label class="wide">Purpose / justification<textarea name="purpose" rows="2" required placeholder="Why is this needed?">${pesc(ed?ed.purpose:'')}</textarea></label></div>
        <div style="overflow:auto;margin-top:14px;border:1px solid var(--line,#dfe7ee);border-radius:10px"><table class="ax-tbl ax-lines"><thead><tr><th style="width:18%">Item (optional)</th><th>${ERPText.markupLabel("Description / specification")}</th><th style="width:80px">${ERPText.markupLabel("Unit")}</th><th style="width:90px">${ERPText.markupLabel("Qty")}</th><th style="width:120px">Est. unit price</th><th style="width:20%">${ERPText.markupLabel("Remarks")}</th><th style="width:40px"></th></tr></thead>
          <tbody id="prfLines">${(ed?ed.lines:[{},{}]).map(prfLineRow).join('')}</tbody></table></div>
        <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:12px"><button type="button" class="ghost" onclick="erpPrfAddLine()">${ERPText.markupLabel("+ Add line")}</button>
        <span style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="ghost" onclick="erpPrfClose()">${ERPText.markupLabel("Cancel")}</button><button name="act" value="draft" class="ghost">${ERPText.markupLabel("Save as draft")}</button><button name="act" value="submitted">Submit for approval</button></span></div></form></div></div>`:'';
    const conv=PRF_UI.conv?list.find(r=>r.id===PRF_UI.conv):null;
    const convCard=allowed('purchase',true)&&action('purchase','approve')&&conv?`<div class="ax-card" id="prfConv"><div class="ax-ch"><h3>${ERPText.markupLabel("Raise purchase order from")} ${pesc(conv.no)}</h3><span class="muted">Confirm supplier, quantities and prices</span></div><div class="ax-cb"><form onsubmit="return erpPrfToPo(event)">
      <div class="ax-form"><label>${ERPText.markupLabel("Supplier")}<select name="supplierId" required><option value="">${ERPText.markupLabel("Select…")}</option>${(S.suppliers||[]).map(x=>`<option value="${pesc(x.id)}"${conv.supplierId===x.id?' selected':''}>${pesc(x.name)}</option>`).join('')}</select></label></div>
      <div style="overflow:auto;margin-top:12px;border:1px solid var(--line,#dfe7ee);border-radius:10px"><table class="ax-tbl ax-lines"><thead><tr><th>${ERPText.markupLabel("Description")}</th><th>${ERPText.markupLabel("Unit")}</th><th class="n">${ERPText.markupLabel("Qty")}</th><th class="n">${ERPText.markupLabel("Unit price (excl. VAT)")}</th><th>${ERPText.markupLabel("Expense account")}</th></tr></thead><tbody>
      ${conv.lines.map((l,i)=>{ const it=l.itemId&&(S.items||[]).find(x=>x.id===l.itemId), def=it?String(it.expenseAccount||''):'';
        const accs=(S.coa||[]).filter(a=>a.active!==false&&a.type==='expense').map(a=>`<option value="${pesc(a.code)}"${a.code===def?' selected':''}>${pesc(a.code+' · '+a.name)}</option>`).join('');
        return `<tr><td>${pesc(l.desc)}</td><td>${pesc(l.unit)}</td><td class="n"><input type="number" name="q_${i}" value="${wfPRFRemaining(conv,i)}" min="0" max="${wfPRFRemaining(conv,i)}" step="any" style="width:90px"></td><td class="n"><input type="number" name="p_${i}" value="${l.estPrice||''}" min="0" step="0.01" style="width:120px" required></td>
        <td>${it&&it.type==='material'?'<span class="ax-pill info">Stock item → inventory</span><input type="hidden" name="a_'+i+'" value="'+pesc(def)+'">':`<select name="a_${i}" required><option value="">Choose…</option>${accs}</select>`}</td></tr>`; }).join('')}</tbody></table></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px"><button type="button" class="ghost" onclick="erpPrfConv('')">${ERPText.markupLabel("Cancel")}</button><button>Create purchase order</button></div></form></div></div>`:'';
    const shown=list.filter(r=>PRF_UI.filter==='all'||(PRF_UI.filter==='open'?['draft','submitted','approved'].includes(r.status):r.status===PRF_UI.filter)).slice().reverse();
    const acts=r=>{ const b=[];if(!allowed('purchase',true))return `${erpPreviewButton("erpPrfPrint(this.dataset.id,true)",pesc(r.id))}<button class="ghost" onclick="erpPrfPrint('${pesc(r.id)}')">${ERPText.markupLabel("Print / PDF")}</button>`;
      if(r.status==='draft') b.push(`<button onclick="erpPrfSet('${r.id}','submitted')">${ERPText.markupLabel("Submit")}</button>`);
      if(r.status==='submitted'&&action('purchase','approve')) b.push(`<button onclick="erpPrfSet('${r.id}','approved')">${ERPText.markupLabel("Approve")}</button>`,`<button class="ghost" onclick="erpPrfSet('${r.id}','rejected')">${ERPText.markupLabel("Reject")}</button>`);
      if(r.status==='approved'&&action('purchase','approve')){ b.push(`<button onclick="erpPrfConv('${r.id}')">Raise PO</button>`); if(typeof get('g1CreateRfq')==='function') b.push(`<button class="ghost" onclick="erpPrfRfq('${r.id}')">Get quotes</button>`); }
      if(['draft','submitted','rejected'].includes(r.status)) b.push(`<button class="ghost" onclick="erpPrfEdit('${r.id}')">${ERPText.markupLabel("Edit")}</button>`);
      b.push(`${erpPreviewButton("erpPrfPrint(this.dataset.id,true)",r.id)}<button class="ghost" onclick="erpPrfPrint('${r.id}')">${ERPText.markupLabel("Print / PDF")}</button>`);
      if(['draft','submitted','approved'].includes(r.status)&&action('purchase','cancel')) b.push(`<button class="ghost" title="Cancel request" onclick="erpPrfSet('${r.id}','cancelled')">✕</button>`);
      return `<div class="ax-btns">${b.join('')}</div>`; };
    const rows=shown.map(r=>`<tr><td><span class="doc">${pesc(r.no)}</span><span class="sub">${pesc(r.date)}</span></td>
      <td>${pesc(r.requestedBy)}<span class="sub">${pesc(r.department||'')}</span></td>
      <td>${pesc(r.purpose.length>70?r.purpose.slice(0,70)+'…':r.purpose)}${r.priority&&r.priority!=='Normal'?`<span class="ax-pri">${pesc(r.priority)}</span>`:''}<span class="sub">${r.lines.length} line(s)${r.site?' · '+pesc(r.site):''}</span></td>
      <td class="n">${pnum(prfTotal(r))}</td><td class="nw">${pesc(r.needBy||'—')}</td>
      <td>${prfPill(r.status)}${r.status==='rejected'&&r.rejectReason?`<span class="sub">${pesc(r.rejectReason)}</span>`:''}${r.poNo?`<span class="sub">${pesc(r.poNo)}</span>`:''}${r.rfqNo&&!r.poNo?`<span class="sub">${pesc(r.rfqNo)}</span>`:''}${r.approvedBy&&r.status!=='rejected'?`<span class="sub">by ${pesc(r.approvedBy)}</span>`:''}</td>
      <td>${acts(r)}</td></tr>`).join('');
    const cnt=k=>list.filter(r=>r.status===k).length, sumOf=k=>list.filter(r=>r.status===k).reduce((a,r)=>a+prfTotal(r),0);
    const tabs=[['open','Open',cnt('draft')+cnt('submitted')+cnt('approved')],['submitted','Waiting approval',cnt('submitted')],['approved','Approved',cnt('approved')],['rfq','Sent for quotes',cnt('rfq')],['ordered','PO raised',0],['rejected','Rejected',0],['all','All',0]];
    return `<div class="ax-head"><div><h2>${ERPText.markupLabel("Purchase requests")}</h2><p>Purchase Request Form (PRF): request → approval → purchase order or supplier quotes.</p></div>
      <div class="ax-act">${allowed('purchase',true)?`<button onclick="${PRF_UI.open?'erpPrfClose()':'erpPrfNew()'}">${PRF_UI.open?'Close form':'+ New request'}</button>`:''}</div></div>
      <div class="ax-kpis">
        <div class="ax-kpi warn"><div class="l">${ERPText.markupLabel("Waiting approval")}</div><div class="v">${cnt('submitted')}</div><div class="s">Estimate ${pnum(sumOf('submitted'))}</div></div>
        <div class="ax-kpi ok"><div class="l">Approved · to order</div><div class="v">${cnt('approved')}</div><div class="s">Estimate ${pnum(sumOf('approved'))}</div></div>
        <div class="ax-kpi info"><div class="l">${ERPText.markupLabel("Sent for quotes")}</div><div class="v">${cnt('rfq')}</div><div class="s">Waiting for supplier prices</div></div>
        <div class="ax-kpi"><div class="l">PO raised</div><div class="v">${cnt('ordered')}</div><div class="s">${cnt('draft')} draft(s) not yet submitted</div></div></div>
      ${form}${convCard}
      <div class="ax-card"><div class="ax-ch"><div class="ax-tabs">${tabs.map(([k,l,c])=>`<button class="${PRF_UI.filter===k?'on':''}" onclick="erpPrfFilter('${k}')">${l}${c?`<span class="c">${c}</span>`:''}</button>`).join('')}</div></div>
      <div class="ax-cb flush" style="overflow:auto">${rows?`<table class="ax-tbl"><thead><tr><th>${ERPText.markupLabel("Request")}</th><th>${ERPText.markupLabel("Requested by")}</th><th>${ERPText.markupLabel("Purpose")}</th><th class="n">Estimate (SAR)</th><th>${ERPText.markupLabel("Needed by")}</th><th>${ERPText.markupLabel("Status")}</th><th style="text-align:right">${ERPText.markupLabel("Actions")}</th></tr></thead><tbody>${rows}</tbody></table>`
        :`<div class="ax-empty"><b>No purchase requests here</b>Use <b style="display:inline">+ New request</b> to ask purchasing for materials or services.</div>`}</div></div>`;
  }
  const prfRun=(fn,msg)=>{ if(!allowed('purchase',true)){deny();return false;} try{ get('atomicRun')(fn); get('save')(); get('render')(); if(msg) get('toast')(msg); return true; }catch(x){ get('toast')(x.message,true); return false; } };
  window.erpPrfFromSO=id=>{if(!allowed('purchase',true))return deny();const S=get('S'),so=S.salesOrders.find(s=>s.id===id);if(!wfConfirmed(so))return get('toast')('Confirm the sales order first',true);const done=prfRun(()=>{const lines=so.lines.filter(l=>!wfAux(l)).map(l=>({soLineId:l.id,itemId:l.itemId||'',desc:l.desc,unit:l.unit||'EA',qty:Math.max(0,q4(l.qty-g1SoLinePO(l.id)-(S.purchaseRequests||[]).filter(r=>r.soId===id&&['draft','submitted','approved','rfq'].includes(r.status)).flatMap(r=>r.lines||[]).filter(x=>x.soLineId===l.id).reduce((n,x)=>n+wfNum(x.qty),0))),estPrice:prodOf(l.itemId)?.type==='material'?(g1ItemCost(l.itemId)||''):'',remarks:''})).filter(l=>l.qty>0);if(!lines.length)throw Error('No remaining quantities to request');const date=get('today')(),no=prfNo(date),r={id:uid('prf'),no,date,createdBy:prfUser(),requestedBy:prfUser(),department:'Sales',purpose:'For '+so.no,projectId:so.projectId||'',site:so.site||'',priority:'Normal',soId:so.id,soNo:so.no,lines,status:'draft'};(S.purchaseRequests||(S.purchaseRequests=[])).push(r);PRF_UI.edit=r.id;PRF_UI.open=true;get('auditLog')('purchase request',no,'Created from '+so.no);});if(done)get('go')('prf','purchase');};
  window.erpPrfNew=()=>{ if(!allowed('purchase',true))return deny(); PRF_UI.open=true; PRF_UI.edit=''; get('render')(); };
  window.erpPrfClose=()=>{ PRF_UI.open=false; PRF_UI.edit=''; get('render')(); };
  window.erpPrfEdit=id=>{ if(!allowed('purchase',true))return deny(); PRF_UI.open=true; PRF_UI.edit=id; get('render')(); window.scrollTo(0,0); };
  window.erpPrfFilter=k=>{ PRF_UI.filter=k; get('render')(); };
  window.erpPrfConv=id=>{if(!allowed('purchase',true)||!action('purchase','approve'))return deny(); PRF_UI.conv=id; get('render')(); if(id) setTimeout(()=>document.getElementById('prfConv')?.scrollIntoView({behavior:'smooth'}),30); };
  window.erpPrfAddLine=()=>{ document.getElementById('prfLines').insertAdjacentHTML('beforeend',prfLineRow({})); };
  window.erpPrfItem=sel=>{ const it=get('S').items.find(i=>i.id===sel.value), tr=sel.closest('tr'); if(!it) return;
    if(!tr.querySelector('.pl-desc').value) tr.querySelector('.pl-desc').value=it.name; tr.querySelector('.pl-unit').value=it.unit||'EA'; };
  window.erpPrfSave=function(e){ e.preventDefault(); const f=e.target, fd=Object.fromEntries(new FormData(f)), act=(e.submitter&&e.submitter.value)||'draft';
    const lines=[...document.querySelectorAll('#prfLines tr.prf-l')].map(tr=>({itemId:tr.querySelector('.pl-item').value,desc:tr.querySelector('.pl-desc').value.trim(),unit:(tr.querySelector('.pl-unit').value.trim()||'EA').toUpperCase(),
      qty:Number(tr.querySelector('.pl-qty').value),estPrice:tr.querySelector('.pl-price').value===''?'':pr2(tr.querySelector('.pl-price').value),remarks:tr.querySelector('.pl-rem').value.trim()})).filter(l=>l.desc||l.qty);
    const vd=get('validDate');
    prfRun(()=>{ if(!vd(fd.date)) throw new Error('Request date is required'); if(fd.needBy&&!vd(fd.needBy)) throw new Error('Needed-by date is not valid');
      if(fd.needBy&&fd.needBy<fd.date) throw new Error('Needed-by date is before the request date');
      if(!String(fd.requestedBy||'').trim()) throw new Error('Enter who is requesting'); if(!String(fd.purpose||'').trim()) throw new Error('Enter the purpose');
      if(!lines.length) throw new Error('Add at least one line');
      lines.forEach((l,i)=>{ if(!l.desc) throw new Error(`Line ${i+1}: enter a description`); if(!(l.qty>0)) throw new Error(`Line ${i+1}: quantity must be more than 0`); if(l.estPrice!==''&&!(l.estPrice>=0)) throw new Error(`Line ${i+1}: estimated price cannot be negative`); });
      const base={date:fd.date,needBy:fd.needBy||'',requestedBy:fd.requestedBy.trim(),department:String(fd.department||'').trim(),projectId:fd.projectId||'',site:String(fd.site||'').trim(),
        supplierId:fd.supplierId||'',priority:fd.priority||'Normal',purpose:fd.purpose.trim(),lines,status:act==='submitted'?'submitted':'draft',updatedOn:get('today')()};
      const L=get('S').purchaseRequests||(get('S').purchaseRequests=[]);
      if(PRF_UI.edit){ const r=L.find(x=>x.id===PRF_UI.edit); if(!r) throw new Error('Request not found'); if(!['draft','submitted','rejected'].includes(r.status)) throw new Error('Approved requests cannot be edited');
        if(r.soId){if(lines.length!==r.lines.length||lines.some((l,i)=>l.desc!==r.lines[i].desc||l.itemId!==r.lines[i].itemId||l.unit!==r.lines[i].unit||l.qty>r.lines[i].qty))throw Error('Linked request lines cannot be replaced or increased; create another request for remaining quantities');lines.forEach((l,i)=>l.soLineId=r.lines[i].soLineId);}Object.assign(r,base,{approvedBy:'',approvedOn:'',rejectReason:''}); get('auditLog')('purchase request',r.no,'edited'+(act==='submitted'?' and submitted':'')); }
      else { const no=prfNo(fd.date); L.push({id:'prf-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),no,createdBy:prfUser(),...base}); get('auditLog')('purchase request',no,act==='submitted'?'created and submitted':'created as draft'); }
      PRF_UI.open=false; PRF_UI.edit=''; },act==='submitted'?'Purchase request submitted for approval':'Purchase request saved as draft');
    return false; };
  window.erpPrfSet=function(id,st){if(!allowed('purchase',true)||(['approved','rejected'].includes(st)&&!action('purchase','approve'))||(st==='cancelled'&&!action('purchase','cancel')))return deny(); const r=prfList().find(x=>x.id===id); if(!r) return; let who='', why='';
    if(st==='approved'||st==='rejected'){ who=prfUser()||prompt(`${st==='approved'?'Approved':'Rejected'} by (your name):`,'')||''; if(!who.trim()) return; }
    if(st==='rejected'){ why=prompt('Reason for rejecting:','')||''; if(!why.trim()) return; }
    if(st==='cancelled'&&!confirm(`Cancel ${r.no}?`)) return;
    prfRun(()=>{ const ok={draft:['submitted','cancelled'],submitted:['approved','rejected','cancelled'],approved:['cancelled'],rfq:['cancelled'],rejected:[]}[r.status]||[]; if(!ok.includes(st)) throw new Error(`${r.no} is ${PRF_ST[r.status]} — it cannot be changed to ${PRF_ST[st]}`);
      r.status=st; if(st==='approved'){ r.approvedBy=who.trim(); r.approvedOn=get('today')(); } if(st==='rejected'){ r.approvedBy=who.trim(); r.approvedOn=get('today')(); r.rejectReason=why.trim(); }
      get('auditLog')('purchase request',r.no,PRF_ST[st]+(who?' by '+who:'')+(why?': '+why:'')); },`${r.no}: ${PRF_ST[st]}`); };
  window.erpPrfToPo=function(e){ e.preventDefault();if(!allowed('purchase',true)||!action('purchase','approve')){deny();return false;} const r=prfList().find(x=>x.id===PRF_UI.conv); if(!r) return false; const fd=Object.fromEntries(new FormData(e.target)), S=get('S');
    let po=null;
    const done=prfRun(()=>{ if(r.status!=='approved') throw new Error('Only approved requests can become a purchase order');
      const lines=r.lines.map((l,i)=>{ const it=l.itemId&&S.items.find(x=>x.id===l.itemId);const qty=Number(fd['q_'+i]);if(qty>wfPRFRemaining(r,i)+1e-9)throw Error('Quantity exceeds remaining purchase request');
        return {prfLineIndex:i,soLineId:l.soLineId||'',desc:l.desc,itemId:l.itemId||'',unit:l.unit,qty,price:Number(fd['p_'+i]),cat:(it&&it.cat)||'S',account:String(fd['a_'+i]||(it&&it.expenseAccount)||'')}; }).filter(l=>l.qty>0);
      lines.forEach(l=>{if(!Number.isFinite(l.qty)||!Number.isFinite(l.price)||l.price<0)throw Error('Invalid quantity or rate'); if(!l.account) throw new Error(`Choose an expense account for "${l.desc}"`); });
      if(!lines.length) throw new Error('Enter a quantity on at least one line');
      po=get('createPurchaseOrder')({supplierId:fd.supplierId,date:get('today')(),note:`From purchase request ${r.no}${r.site?' · deliver to '+r.site:''}`,lines});
      po.prfId=r.id; po.prfNo=r.no;po.soId=r.soId||'';po.soNo=r.soNo||'';po.projectId=r.projectId||'';po.site=r.site||'';po.lines.forEach((l,i)=>{l.prfLineIndex=lines[i].prfLineIndex;l.soLineId=lines[i].soLineId||'';});r.poIds=[...new Set([...(r.poIds||[]),po.id])];r.status=r.lines.every((l,i)=>wfPRFRemaining(r,i)<=1e-9)?'ordered':'approved'; r.poId=po.id; r.poNo=r.poIds.map(id=>S.purchaseOrders.find(p=>p.id===id)?.no||id).join(', '); r.supplierId=fd.supplierId;
      get('auditLog')('purchase request',r.no,'purchase order '+po.no+' raised'); PRF_UI.conv=''; });
    if(done&&po) get('toast')(`Purchase order ${po.no} created from ${r.no}`);
    return false; };
  window.erpPrfRfq=function(id){if(!allowed('purchase',true)||!action('purchase','approve'))return deny(); const r=prfList().find(x=>x.id===id); if(!r) return; let q=null;
    const done=prfRun(()=>{ if(r.status!=='approved') throw new Error('Only approved requests can be sent for quotes'); const S=get('S');
      q=get('g1CreateRfq')({date:get('today')(),needBy:r.needBy,requestedBy:r.requestedBy,soId:r.soId||'',note:`From purchase request ${r.no}: ${r.purpose}`,
        lines:r.lines.map((l,i)=>{ const it=l.itemId&&S.items.find(x=>x.id===l.itemId); return {prfLineIndex:i,soLineId:l.soLineId||'',desc:l.desc,itemId:l.itemId||'',unit:l.unit,qty:wfPRFRemaining(r,i),cat:(it&&it.cat)||'S'}; }).filter(l=>l.qty>0)});
      q.prfId=r.id; q.prfNo=r.no; r.status='rfq'; r.rfqId=q.id; r.rfqNo=q.no; get('auditLog')('purchase request',r.no,'sent for supplier quotes '+q.no); });
    if(done&&q) get('toast')(`${q.no} created — add suppliers and their prices under RFQs & supplier quotes`); };
  window.erpPrfPrint=function(id,preview=false){if(!allowed('purchase'))return deny(); const r=prfList().find(x=>x.id===id); if(!r) return; const S=get('S'), dxKV=get('dxKV'), dxSig=get('dxSig'), SR=get('SR')||'SAR ';
    const proj=(S.projects||[]).find(p=>p.id===r.projectId), sup=(S.suppliers||[]).find(x=>x.id===r.supplierId), tot=prfTotal(r);
    const rows=r.lines.map((l,i)=>`<tr><td class="c" style="text-align:center">${i+1}</td><td>${pesc(l.desc)}</td><td class="c" style="text-align:center">${pesc(l.unit)}</td><td class="r" style="text-align:right">${l.qty}</td><td class="r" style="text-align:right">${l.estPrice===''?'':pnum(l.estPrice)}</td><td class="r" style="text-align:right">${l.estPrice===''?'':pnum((Number(l.qty)||0)*(Number(l.estPrice)||0))}</td><td>${pesc(l.remarks||'')}</td></tr>`).join('');
    return printPurchase('prf',r,art=>dxPage(r.no,`<style>
      /* Purchase request only: preserve fonts and approval artwork, reclaim
         blank spacing and let item rows flow across A4 sheets. */
      .prf-print h1{margin:4px 0 7px;padding:5px}
      .prf-print .kv td{padding:4px 6px;overflow-wrap:anywhere}
      .prf-print .grid th,.prf-print .grid td{padding:4px 6px;overflow-wrap:anywhere}
      .prf-print .grid thead{display:table-header-group}
      .prf-print .grid thead th.r{white-space:normal}
      .prf-print .grid thead th:first-child,.prf-print .grid tbody td:first-child{white-space:nowrap}
      .prf-print .grid tr,.prf-print .kv tr{break-inside:avoid}
      .prf-print .sec{margin-top:8px;break-after:avoid}
      .prf-print .sig{margin-top:18px;break-inside:avoid}
      .prf-print .sl{height:28px}
      .prf-print .note{margin-top:6px}
      </style><div class="prf-print"><h1>PURCHASE REQUEST FORM | نموذج طلب شراء</h1>
      ${dxKV([[{k:'Request no. | رقم الطلب'},{v:`<b>${pesc(r.no)}</b>`},{k:'Date | التاريخ'},{v:pesc(r.date)}],
        [{k:'Requested by | مقدم الطلب'},{v:pesc(r.requestedBy)},{k:'Needed by | مطلوب بتاريخ'},{v:pesc(r.needBy||'')}],
        [{k:'Department | القسم'},{v:pesc(r.department||'')},{k:'Project | المشروع'},{v:pesc(proj?proj.code+' · '+proj.name:'')}],
        [{k:'Deliver to | موقع التسليم'},{v:pesc(r.site||'')},{k:'Priority | الأولوية'},{v:pesc(r.priority||'Normal')}],
        [{k:'Suggested supplier | المورد المقترح'},{v:pesc(sup?sup.name:'')+commercialPartyHtml(sup)},{k:'Status | الحالة'},{v:`${PRF_ST[r.status]||r.status}${r.poNo?' · '+pesc(r.poNo):''}`}],
        [{k:'Purpose | الغرض'},{v:pesc(r.purpose),span:3}]])}
      <div class="sec">Items requested | المواد المطلوبة</div>
      <table class="grid"><colgroup><col style="width:5%"><col style="width:32%"><col style="width:9%"><col style="width:8%"><col style="width:15%"><col style="width:16%"><col style="width:15%"></colgroup><thead><tr><th class="c" style="text-align:center">#</th><th>Description | الوصف</th><th class="c" style="text-align:center">Unit | الوحدة</th><th class="r" style="text-align:right">Qty | الكمية</th><th class="r" style="text-align:right">Est. price | السعر التقديري</th><th class="r" style="text-align:right">Est. amount | المبلغ التقديري</th><th>Remarks | ملاحظات</th></tr></thead><tbody>${rows}
      <tr><th colspan="5" class="r" style="text-align:right">Estimated total (excl. VAT) | الإجمالي التقديري</th><th class="r" style="text-align:right">${tot?SR+pnum(tot):''}</th><th></th></tr></tbody></table>
      ${r.status==='rejected'?`<p><b>Rejected by ${pesc(r.approvedBy)} on ${pesc(r.approvedOn)}:</b> ${pesc(r.rejectReason)}</p>`:''}
      ${dxSig([`Requested by | مقدم الطلب<br>${pesc(r.requestedBy)}`,'Department manager | مدير القسم','Procurement | المشتريات',`Approved by | الاعتماد${r.status!=='rejected'&&r.approvedBy?'<br>'+pesc(r.approvedBy)+' · '+pesc(r.approvedOn):''}${purchaseApprovalArt(art)}`])}
      <p class="note">Purchasing raises the purchase order only after this request is approved. | لا يتم إصدار أمر الشراء إلا بعد اعتماد هذا الطلب.</p></div>`),preview); };
  function addPRF(){ const V=get('VIEWS'), A=get('APPS'); if(V&&!V.prf) V.prf=vPRF;
    if(A&&A.purchase){ if(!A.purchase.items.some(i=>i[0]==='prf')) A.purchase.items.unshift(['prf','Purchase requests']);
      const rq=A.purchase.items.find(i=>i[0]==='rfq'); if(rq) rq[1]='RFQs & supplier quotes'; }   // same page, clearer name next to Purchase requests
     }

  /* ---------------- supplier timesheet ↔ vendor bill ----------------
     When a vendor bill is added (from a PO or directly), a supplier timesheet of the same supplier can be
     chosen. The bill and the timesheet then point to each other, the timesheet shows "Billed", and it cannot
     be billed twice or deleted. On a direct bill, "Fill lines from timesheet" adds one line per equipment /
     person with the total hours (enter the rate). Nothing else in the bill changes. */
  const stsAll=()=>{ const S=get('S'); return S.supplierTimesheets||[]; };
  const stsHours=t=>pr2((t.rows||[]).reduce((a,r)=>{const h=tsxRowData(t,r);return a+tsxTotals(h.regular,h.overtime).total;},0));
  const stsRowHours=(r,t)=>{const h=tsxRowData(t,r);return tsxTotals(h.regular,h.overtime).total;};
  const stsMonthTxt=m=>{ const d=new Date(String(m)+'-01T12:00:00'); return isNaN(d)?m:d.toLocaleDateString('en-GB',{month:'short',year:'numeric'}); };
  function stsOpenFor(supplierId){ return stsAll().filter(t=>t.supplierId===supplierId&&!t.billId&&docStatus(t)==='approved').sort((a,b)=>String(b.month).localeCompare(String(a.month))); }
  function stsSelectHtml(supplierId){
    const list=supplierId?stsOpenFor(supplierId):[];
    return `<label class="ax-sts">Supplier timesheet (optional)<select name="stsId" onchange="erpStsPicked(this)"><option value="">${supplierId?(list.length?'— not linked —':'No unbilled timesheet for this supplier'):'Choose the supplier first'}</option>
      ${list.map(t=>`<option value="${pesc(t.id)}">${pesc(t.no)} · ${pesc(stsMonthTxt(t.month))} · ${t.type==='mp'?ERPText.text("manpower"):ERPText.text("equipment")} · ${stsHours(t)} h${t.status&&t.status!=='approved'?' · '+pesc(t.status):''}</option>`).join('')}</select><span class="ax-sts-info" style="font-size:12px;color:var(--mute,#5f707f)"></span></label>`;
  }
  const poLine=id=>(get('S').purchaseOrders||[]).flatMap(p=>p.lines||[]).find(l=>l.id===id);
  window.erpStsPicked=function(sel){ const t=stsAll().find(x=>x.id===sel.value), info=sel.parentElement.querySelector('.ax-sts-info'), f=sel.form;
    if(info) info.innerHTML=t?`${t.rows.map(r=>`${pesc(r.name)}${r.sub?' ('+pesc(r.sub)+')':''}: <b>${stsRowHours(r,t)} h</b>`).join(' · ')}${f.querySelector('#dbillL')?` · <a href="#" onclick="erpStsFill(this);return false">Fill lines from timesheet</a>`:''}`:'';
    if(t?.poId&&f.elements.poId?.value===t.poId){f.querySelectorAll('input[name^="q_"]').forEach(inp=>{const a=(t.poAllocations||[]).find(a=>a.poLineId===inp.name.slice(2));if(a)inp.value=a.qty;else if(wfHourly(poLine(inp.name.slice(2))||{}))inp.value=0;});}
    if(t&&f.elements.note&&!f.elements.note.value) f.elements.note.value=`Timesheet ${t.no} (${stsMonthTxt(t.month)})`; };
  window.erpStsFill=function(a){ const f=a.closest('form'), t=stsAll().find(x=>x.id===f.elements.stsId.value); if(!t) return;
    const box=f.querySelector('#dbillL'); [...box.querySelectorAll('.line')].forEach(r=>{ if(!r.querySelector('.ld').value&&!r.querySelector('.lp').value) r.remove(); });
    if(box.querySelector('.line .ld')?.value&& !confirm('Append timesheet hours to existing bill lines?'))return;
    t.rows.forEach(r=>{const h=tsxRowData(t,r),sum=tsxTotals(h.regular,h.overtime);
      for(const [label,qty] of [['Regular hours',sum.regular],['Overtime hours',sum.ot]]){if(!(qty>0))continue;get('addLine')('dbillL');const row=box.lastElementChild;row.querySelector('.ld').value=r.name+(r.sub?' ('+r.sub+')':'')+' - '+label+' - '+t.no;row.querySelector('.lq').value=qty;const unit=row.querySelector('.lu');if(unit)unit.value='HR';row.querySelector('.lp').focus();}
    }); };
  function injectStsPickers(){
    const S=get('S'); if(get('view')!=='bill') return;
    const pf=document.querySelector('form[onsubmit="return saveBill(event)"]');
    if(pf&&!pf.querySelector('[name=stsId]')){ const po=(S.purchaseOrders||[]).find(p=>p.id===(pf.elements.poId||{}).value); const g=pf.querySelector('.grid');
      if(po&&g){g.insertAdjacentHTML('beforeend',stsSelectHtml(po.supplierId));const sel=pf.elements.stsId;for(const opt of [...sel.options]){const t=stsAll().find(x=>x.id===opt.value);if(t?.poId&&t.poId!==po.id)opt.remove();}const edit=billDraftEdit&&billDrafts().find(x=>x.id===billDraftEdit);if(edit?.stsId)sel.value=edit.stsId;
        // One approved, unbilled timesheet on this order: choose it, with its hours.
        const own=[...sel.options].filter(o=>o.value&&stsAll().find(x=>x.id===o.value)?.poId===po.id);if(!edit&&own.length===1){sel.value=own[0].value;erpStsPicked(sel);}} }
    const df=document.querySelector('form[onsubmit="return saveBillDirect(event)"]');
    if(df&&!df.querySelector('[name=stsId]')){ const g=df.querySelector('.grid'); if(g){ g.insertAdjacentHTML('beforeend',stsSelectHtml(df.elements.supplierId.value));
      df.elements.supplierId.addEventListener('change',()=>{ const l=df.querySelector('.ax-sts'); l.outerHTML=stsSelectHtml(df.elements.supplierId.value); }); } }
  }
  function markStsLists(){
    const v=get('view'), S=get('S');
    if(v==='sts') stsAll().forEach(t=>{ if(!t.billId) return; const td=[...document.querySelectorAll('#app table.data tr td:first-child')].find(x=>x.textContent.trim()===t.no);
      if(td&&!td.querySelector('.ax-billed')) td.insertAdjacentHTML('beforeend',`<span class="ax-billed" style="display:block;font-size:11.5px;color:var(--ok,#18794e);font-weight:600">Billed · ${pesc(t.billNo)}</span>`); });
    if(v==='bill') (S.bills||[]).forEach(b=>{ if(!b.stsNo) return; const td=[...document.querySelectorAll('#app table.data tr td:first-child')].find(x=>x.textContent.trim()===b.no);
      if(td&&!td.querySelector('.ax-billed')) td.insertAdjacentHTML('beforeend',`<span class="ax-billed" style="display:block;font-size:11.5px;color:var(--mute,#5f707f)">${ERPText.markupLabel("Timesheet")} ${pesc(b.stsNo)}</span>`); });
  }
  function linkBill(d,create){
    return atomicRun(()=>{
      let t=null;
      if(d.stsId){t=stsAll().find(x=>x.id===d.stsId);const supplier=d.direct?d.supplierId:get('S').purchaseOrders.find(p=>p.id===d.poId)?.supplierId;
        if(!t||t.billId||docStatus(t)!=='approved'||!supplier||t.supplierId!==supplier)throw Error('Select an approved, unbilled timesheet for the same supplier.');}
      const bill=create(d);
      if(t){t=stsAll().find(x=>x.id===d.stsId);t.billId=bill.id;t.billNo=bill.no;t.billedOn=bill.date;bill.stsId=t.id;bill.stsNo=t.no;auditLog('timesheet billed',t.no,bill.no);}
      return bill;
    });
  }
  /* ---------------- balance confirmation letters (customers & vendors) ----------------
     Same layout as the company's bilingual Balance Confirmation template (English page + Arabic page,
     confirmation slip). The balance is read from the ledger as of the chosen date: receivable, retention
     and customer advances for customers; payables and supplier advances for vendors — the same figure as
     Finance Operations › party reconciliation. Optional statement of account attached. Every letter gets a
     reference number and is kept in a register where the reply (agreed / disputed + their balance) is recorded. */
  const BC={kind:'cust',asOf:'',sel:{},onlyNonZero:true,q:''};
  const bcList=()=>get('S').balConfirmations||[];
  const bcCfg=()=>{ const S=get('S'); return S.balConfSettings||({signatory:'',title:'Finance Manager',attn:'Finance / Accounts Department',days:14,purpose:'audit and reconciliation',soa:true}); };
  const dmy=d=>{ const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d||'')); return m?`${m[3]}/${m[2]}/${m[1]}`:String(d||''); };
  const addD=(d,n)=>{ const x=new Date(d+'T12:00:00'); x.setDate(x.getDate()+Number(n||0)); return x.toISOString().slice(0,10); };
  function bcBalance(kind,id,asOf){ const f=get('foPartyLedgerBalance'); if(typeof f==='function') return f(kind,id,asOf);
    const S=get('S'); let n=0; const codes=kind==='cust'?['1200','1210','2290']:['2000','2010','1450'];
    (S.journal||[]).filter(j=>!asOf||j.date<=asOf).forEach(j=>(j.lines||[]).forEach(l=>{ if((l.partner===id||l.partnerId===id)&&codes.includes(String(l.account))) n+=(+l.debit||0)-(+l.credit||0); }));
    return pr2(kind==='cust'?n:-n); }
  function bcNo(date){ const y=String(date).slice(0,4), m=String(date).slice(5,7), pre=`BC-${y}/${m}-`; let max=0;
    bcList().forEach(r=>{ if(String(r.no).startsWith(pre)){ const n=Number(String(r.no).slice(pre.length)); if(n>max) max=n; } }); return pre+String(max+1).padStart(4,'0'); }
  function vBalConf(){
    axCss(); const S=get('S'), cfg=bcCfg(), today=get('today')(); if(!BC.asOf) BC.asOf=today;
    const parties=(BC.kind==='cust'?S.customers:S.suppliers)||[];
    const many=get('foPartyLedgerBalances'),balance=typeof many==='function'?many(BC.kind,BC.asOf):id=>bcBalance(BC.kind,id,BC.asOf);
    const rows=parties.map(p=>({p,bal:balance(p.id),last:bcList().filter(r=>r.kind===BC.kind&&r.partyId===p.id).slice(-1)[0]}))
      .filter(r=>(!BC.onlyNonZero||Math.abs(r.bal)>0.004)&&(!BC.q||r.p.name.toLowerCase().includes(BC.q.toLowerCase()))).sort((a,b)=>Math.abs(b.bal)-Math.abs(a.bal));
    const tot=rows.reduce((a,r)=>a+r.bal,0), selN=rows.filter(r=>BC.sel[r.p.id]).length;
    const stPill=r=>!r?'<span class="ax-pill grey">Not sent</span>':r.status==='agreed'?("<span class=\"ax-pill ok\">"+ERPText.markupLabel("Agreed")+"</span>"):r.status==='disputed'?("<span class=\"ax-pill bad\">"+ERPText.markupLabel("Disputed")+"</span>"):'<span class="ax-pill warn">Prepared · awaiting reply</span>';
    const reg=bcList().filter(r=>r.kind===BC.kind).slice().reverse().slice(0,50);
    const party=(k,id)=>((k==='cust'?S.customers:S.suppliers)||[]).find(x=>x.id===id)||{name:'(deleted)'};
    return `<div class="ax-head"><div><h2>${ERPText.markupLabel("Balance confirmations")}</h2><p>${ERPText.language==='ar'?'خطابات مصادقة الأرصدة ثنائية اللغة، تستخرج رصيد '+(BC.kind==='cust'?'العميل':'المورد')+' من دفتر الأستاذ حتى التاريخ المحدد.':'Bilingual balance confirmation letters with the '+(BC.kind==='cust'?'customer':'vendor')+' balance taken from the ledger as of the chosen date.'}</p></div>
      <div class="ax-act"><div class="ax-tabs"><button class="${BC.kind==='cust'?'on':''}" onclick="erpBcKind('cust')">${ERPText.markupLabel("Customers")}</button><button class="${BC.kind==='sup'?'on':''}" onclick="erpBcKind('sup')">${ERPText.markupLabel("Vendors")}</button></div></div></div>
    <div class="ax-card"><div class="ax-cb"><form onsubmit="return erpBcSet(event)" class="ax-filters">
      <label>Balance as of<input type="date" name="asOf" value="${pesc(BC.asOf)}" required></label>
      <label>Reply within (days)<input type="number" name="days" min="1" max="90" value="${pesc(cfg.days)}" style="min-width:90px;width:90px"></label>
      <label>${ERPText.markupLabel("Purpose")}<select name="purpose">${['audit and reconciliation','audit','reconciliation'].map(x=>`<option${cfg.purpose===x?' selected':''}>${x}</option>`).join('')}</select></label>
      <label>${ERPText.markupLabel("Attention")}<input name="attn" value="${pesc(cfg.attn)}"></label>
      <label>${ERPText.markupLabel("Signatory name")}<input name="signatory" value="${pesc(cfg.signatory)}" placeholder="Authorized signatory"></label>
      <label>Job title<input name="title" value="${pesc(cfg.title)}"></label>
      <label class="ax-chk"><input type="checkbox" name="soa"${cfg.soa?' checked':''}> Attach statement of account</label>
      <button>${ERPText.markupLabel("Apply")}</button></form></div></div>
    <div class="ax-kpis"><div class="ax-kpi info"><div class="l">${BC.kind==='cust'?ERPText.text("Customers"):ERPText.text("Vendors")} listed</div><div class="v">${rows.length}</div><div class="s">${BC.onlyNonZero?'with a balance':ERPText.text("all")} ${ERPText.markupLabel("as of")} ${pesc(dmy(BC.asOf))}</div></div>
      <div class="ax-kpi"><div class="l">Total balance</div><div class="v">${pnum(tot)}</div><div class="s">${BC.kind==='cust'?'Receivable from customers':'Payable to vendors'}</div></div>
      <div class="ax-kpi warn"><div class="l">Awaiting reply</div><div class="v">${bcList().filter(r=>r.kind===BC.kind&&r.status==='sent').length}</div><div class="s">Letters generated, no answer yet</div></div>
      <div class="ax-kpi bad"><div class="l">${ERPText.markupLabel("Disputed")}</div><div class="v">${bcList().filter(r=>r.kind===BC.kind&&r.status==='disputed').length}</div><div class="s">Need reconciliation</div></div></div>
    <div class="ax-card"><div class="ax-ch"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><input placeholder="Search name…" value="${pesc(BC.q)}" onchange="erpBcQ(this.value)" style="min-width:200px">
        <label class="ax-chk"><input type="checkbox"${BC.onlyNonZero?' checked':''} onchange="erpBcNz(this.checked)"> Only with a balance</label></div>
      <div class="ax-btns"><button class="ghost" onclick="erpBcAll(${rows.length&&selN<rows.length?'true':'false'})">${rows.length&&selN<rows.length?'Select all':'Clear selection'}</button><button onclick="erpBcPrint(null)"${selN?'':' disabled'}>Print / PDF selected (${selN})</button></div></div>
      <div class="ax-cb flush" style="overflow:auto">${rows.length?`<table class="ax-tbl"><thead><tr><th style="width:34px"></th><th>${BC.kind==='cust'?ERPText.text("Customer"):ERPText.text("Vendor")}</th><th>VAT / CR</th><th class="n">Balance as of ${pesc(dmy(BC.asOf))}</th><th>${ERPText.markupLabel("Type")}</th><th>Last letter</th><th style="text-align:right">${ERPText.markupLabel("Letter")}</th></tr></thead><tbody>
        ${rows.map(r=>{ const dr=BC.kind==='cust'?r.bal>=0:r.bal<0;
          return `<tr><td><input type="checkbox"${BC.sel[r.p.id]?' checked':''} onchange="erpBcSel('${pesc(r.p.id)}',this.checked)"></td><td><b>${pesc(r.p.name)}</b>${r.p.nameAr?`<span class="sub" dir="rtl">${pesc(r.p.nameAr)}</span>`:''}</td>
          <td class="nw">${pesc(r.p.vatNo||'')}${r.p.crNo||r.p.crn?`<span class="sub">CR ${pesc(r.p.crNo||r.p.crn)}</span>`:''}</td><td class="n" style="font-weight:700">${pnum(Math.abs(r.bal))}</td>
          <td>${Math.abs(r.bal)<0.005?("<span class=\"ax-pill grey\">"+ERPText.markupLabel("Nil")+"</span>"):dr?("<span class=\"ax-pill info\">"+ERPText.markupLabel("Debit")+"</span>"):("<span class=\"ax-pill violet\">"+ERPText.markupLabel("Credit")+"</span>")}</td>
          <td>${stPill(r.last)}${r.last?`<span class="sub">${pesc(r.last.no)} · ${pesc(dmy(r.last.asOf))}</span>`:''}</td>
          <td><div class="ax-btns"><button onclick="erpBcPrint('${pesc(r.p.id)}')">${ERPText.markupLabel("Print / PDF")}</button></div></td></tr>`; }).join('')}</tbody></table>`
        :`<div class="ax-empty"><b>${ERPText.markupLabel("No")} ${BC.kind==='cust'?ERPText.text("customers"):ERPText.text("vendors")} with a balance as of ${pesc(dmy(BC.asOf))}</b>Untick “Only with a balance” to list everyone.</div>`}</div></div>
    <div class="ax-card"><div class="ax-ch"><h3>${ERPText.markupLabel("Letters generated &amp; replies")}</h3><span class="muted">Record the answer when the signed slip comes back</span></div>
      <div class="ax-cb flush" style="overflow:auto">${reg.length?`<table class="ax-tbl"><thead><tr><th>Ref. no.</th><th>${BC.kind==='cust'?ERPText.text("Customer"):ERPText.text("Vendor")}</th><th>${ERPText.markupLabel("As of")}</th><th class="n">Our balance</th><th>Reply</th><th class="n">Their balance</th><th class="n">${ERPText.markupLabel("Difference")}</th><th style="text-align:right">${ERPText.markupLabel("Actions")}</th></tr></thead><tbody>
        ${reg.map(r=>`<tr><td class="doc">${pesc(r.no)}<span class="sub">printed ${pesc(dmy(r.date))}</span></td><td>${pesc(party(r.kind,r.partyId).name)}</td><td class="nw">${pesc(dmy(r.asOf))}</td><td class="n">${pnum(Math.abs(r.balance))} ${r.balType==='Debit'?'Dr':'Cr'}</td>
          <td>${stPill(r)}${r.replyOn?`<span class="sub">${pesc(dmy(r.replyOn))}${r.replyNote?' · '+pesc(r.replyNote):''}</span>`:''}</td><td class="n">${r.theirBalance!=null&&r.theirBalance!==''?pnum(r.theirBalance):''}</td>
          <td class="n" style="${r.status==='disputed'?'color:#b42318;font-weight:700':''}">${r.theirBalance!=null&&r.theirBalance!==''?pnum(Math.abs(r.balance)-Number(r.theirBalance)):''}</td>
          <td><div class="ax-btns"><button class="ghost" onclick="erpBcReprint('${pesc(r.id)}')">Reprint</button>${r.status==='sent'?`<button onclick="erpBcReply('${pesc(r.id)}','agreed')">${ERPText.markupLabel("Agreed")}</button><button class="ghost" onclick="erpBcReply('${pesc(r.id)}','disputed')">${ERPText.markupLabel("Disputed")}</button>`:`<button class="ghost" onclick="erpBcReply('${pesc(r.id)}','sent')">Undo reply</button>`}</div></td></tr>`).join('')}</tbody></table>`
        :'<div class="ax-empty"><b>No letters yet</b>Print a letter above — it is numbered and listed here.</div>'}</div></div>`;
  }
  window.erpBcKind=k=>{ BC.kind=k; if(typeof ui!=='undefined') ui.partySide=k; BC.sel={}; const g=get('go'); if(get('view')!=='balconf') g('balconf'); else get('render')(); };
  window.erpBcQ=q=>{ BC.q=q; get('render')(); };
  window.erpBcNz=v=>{ BC.onlyNonZero=v; get('render')(); };
  window.erpBcSel=(id,v)=>{ if(v) BC.sel[id]=1; else delete BC.sel[id]; get('render')(); };
  window.erpBcAll=v=>{ const S=get('S'); BC.sel={}; if(v) ((BC.kind==='cust'?S.customers:S.suppliers)||[]).forEach(p=>{ const b=bcBalance(BC.kind,p.id,BC.asOf); if((!BC.onlyNonZero||Math.abs(b)>0.004)&&(!BC.q||p.name.toLowerCase().includes(BC.q.toLowerCase()))) BC.sel[p.id]=1; }); get('render')(); };
  window.erpBcSet=function(e){ e.preventDefault();if(!allRead()||!allowed('accounting',true)){deny();return false;} const f=Object.fromEntries(new FormData(e.target)), cfg=bcCfg();
    if(!get('validDate')(f.asOf)){ get('toast')('Choose a valid date',true); return false; }
    BC.asOf=f.asOf; const nc={...cfg,days:Math.max(1,Math.min(90,Number(f.days)||14)),purpose:f.purpose,attn:String(f.attn||'').trim(),signatory:String(f.signatory||'').trim(),title:String(f.title||'').trim(),soa:!!f.soa};
    if(JSON.stringify(nc)!==JSON.stringify(cfg)){ get('S').balConfSettings=nc; get('save')(); } get('render')(); return false; };
  window.erpBcReply=function(id,st){if(!allRead()||!allowed('accounting',true))return deny(); const r=bcList().find(x=>x.id===id); if(!r||!['sent','agreed','disputed'].includes(st)) return; let their=null, note='';
    if(st==='disputed'){ const v=prompt(`Balance shown by the ${r.kind==='cust'?'customer':'vendor'} as of ${dmy(r.asOf)} (SAR):`,''); if(v===null) return; their=Number(String(v).replace(/[,\s]/g,'')); if(!isFinite(their)){ get('toast')('Enter a number',true); return; } note=prompt('Note (optional):','')||''; }
    try{ get('atomicRun')(()=>{ r.status=st; if(st==='sent'){ r.replyOn=''; r.theirBalance=null; r.replyNote=''; } else { r.replyOn=get('today')(); r.theirBalance=st==='agreed'?pr2(Math.abs(r.balance)):pr2(their); r.replyNote=note; }
      get('auditLog')('balance confirmation',r.no,st==='sent'?'reply removed':`${st}${st==='disputed'?' – their balance '+pnum(their):''}`); }); get('save')(); get('render')(); }catch(x){ get('toast')(x.message,true); } };
  function bcLetterHtml(L){
    const S=get('S'), co=S.company||{}, SR=get('SR')||'SAR ', amt=`${SR}${pnum(Math.abs(L.balance))}`, nil=Math.abs(L.balance)<0.005;
    const typeEn=nil?'Nil':L.balType==='Debit'?'Debit (Receivable from you)':'Credit (Payable to you)', typeAr=nil?'لا يوجد رصيد':L.balType==='Debit'?'مدين (مستحق لنا)':'دائن (مستحق لكم)';
    const purposeAr={'audit and reconciliation':'التدقيق ومطابقة الحسابات','audit':'التدقيق','reconciliation':'مطابقة الحسابات'}[L.purpose]||'التدقيق ومطابقة الحسابات';
    const addr=[co.street,co.city,co.postal].filter(Boolean).join(', '), contact=[addr,co.phone,co.email].filter(Boolean).map(pesc).join(' &nbsp;|&nbsp; ');
    const p=L.party, pAddr=[p.address,p.city].filter(Boolean).join(', ');
    const code=[p.vatNo?'VAT '+p.vatNo:'',(p.crNo||p.crn)?'CR '+(p.crNo||p.crn):''].filter(Boolean).join(' · ')||'—';
    const attnAr=L.attn==='Finance / Accounts Department'?'إدارة الحسابات / الشؤون المالية':L.attn;
    const two=(en,ar)=>`<div class="two"><div class="en">${en}</div><div class="ar" dir="rtl" lang="ar">${ar}</div></div>`;
    const row=(en,ar,val)=>`<tr><td class="k">${en}</td><td class="v">${val}</td><td class="k ar" dir="rtl">${ar}</td></tr>`;
    let html=`<div class="pg">
      <div class="hd"><div class="hl"><div class="cn">${pesc(co.nameEn||co.name||'')}</div><div class="cn ar" dir="rtl">${pesc(co.nameAr||'')}</div><div class="ci">${contact}${co.crn||co.vatNo?`<br>${co.crn?'CR '+pesc(co.crn):''}${co.crn&&co.vatNo?' &nbsp;|&nbsp; ':''}${co.vatNo?'VAT '+pesc(co.vatNo):''}`:''}</div></div>
        <div class="ht"><div class="t">BALANCE CONFIRMATION</div><div class="t ar" dir="rtl">خطاب تأكيد رصيد</div><div class="st">Audit &amp; Account Reconciliation · لأغراض التدقيق ومطابقة الحسابات</div></div></div>
      <table class="box"><tr>
        <td style="width:36%"><b>To:</b> ${pesc(p.name)}<div class="mut">${pesc(pAddr)}</div><div><b>Attn:</b> ${pesc(L.attn)}</div></td>
        <td class="mid"><table class="mt"><tr><td><b>${ERPText.markupLabel("Date")}</b></td><td class="c">${dmy(L.date)}</td><td class="a" dir="rtl"><b>التاريخ</b></td></tr><tr><td><b>Ref. No.</b></td><td class="c" style="white-space:nowrap">${pesc(L.no)}</td><td class="a" dir="rtl"><b>الرقم المرجعي</b></td></tr><tr><td><b>${ERPText.markupLabel("As of")}</b></td><td class="c">${dmy(L.asOf)}</td><td class="a" dir="rtl"><b>كما في</b></td></tr></table></td>
        <td style="width:28%" dir="rtl" class="ar"><b>السادة /</b> ${pesc(p.nameAr||p.name)}<div><b>عناية /</b> ${pesc(attnAr)}</div></td></tr>
        <tr><td colspan="3" class="sub">${two(`<b>Subject: Balance Confirmation as of ${dmy(L.asOf)}</b>`,`<b>الموضوع: خطاب تأكيد رصيد كما في ${dmy(L.asOf)}</b>`)}</td></tr></table>
      ${two(`<p><b>Dear Sir/Madam,</b></p><p>In accordance with our accounting records and for ${pesc(L.purpose)} purposes, please confirm the balance of your account with us as of <b>${dmy(L.asOf)}</b>:</p>`,
            `<p><b>السلام عليكم ورحمة الله وبركاته، وبعد:</b></p><p>بناءً على سجلاتنا المحاسبية ولأغراض ${purposeAr}، نرجو منكم التكرم بتأكيد رصيد حسابكم لدينا كما في تاريخ <b>${dmy(L.asOf)}</b>:</p>`)}
      <table class="kv">${row('Account Name','اسم الحساب',`${pesc(p.name)}${p.nameAr?'<br><span dir="rtl">'+pesc(p.nameAr)+'</span>':''}`)}
        ${row('Account Code / CR No.','رمز الحساب / السجل التجاري',pesc(code))}
        ${row(`Balance as of ${dmy(L.asOf)}`,`الرصيد كما في ${dmy(L.asOf)}`,`<b class="amt">${amt}</b>`)}
        ${row('Balance Type','طبيعة الرصيد',`${typeEn}<br><span dir="rtl">${typeAr}</span>`)}</table>
      ${two(`<p>${L.soa?'An attached <b>Statement of Account</b> is enclosed for your reference. ':''}Please review the balance above and return a signed and stamped copy of the confirmation slip below by <b>${dmy(L.due)}</b>. If there are any discrepancies, please attach supporting details or your statement of account.</p><p class="note">Note: This letter is strictly for balance verification and does not constitute a formal demand for payment.</p>`,
            `<p>${L.soa?'مرفق طيه <b>كشف حساب</b> للاطلاع. ':''}نأمل مراجعة الرصيد الموضح أعلاه وإعادة نسخة موقعة ومختومة من إقرار التأكيد أدناه في موعد أقصاه <b>${dmy(L.due)}</b>. وفي حال وجود أي اختلافات، يرجى إرفاق تفاصيل الفروقات أو كشف الحساب من طرفكم.</p><p class="note">ملاحظة: هذا الخطاب مخصص لأغراض التحقق من الأرصدة فقط ولا يُعد مطالبة رسمية بالسداد.</p>`)}
      <div class="signrow"><div><div>Yours faithfully, &nbsp;·&nbsp; <span dir="rtl">وتفضلوا بقبول فائق الاحترام،</span></div><div class="sline"></div><b>${pesc(L.signatory||'Authorized Signatory | المفوض بالتوقيع')}</b><div class="mut">${pesc(L.title||'')}</div></div>
        <div class="stamp">${ERPText.markupLabel("Company Stamp")}<br>الختم</div></div>
      <table class="slip"><tr><th colspan="2">${two('CONFIRMATION SLIP (PLEASE COMPLETE &amp; RETURN)','إقرار تأكيد الرصيد (يرجى تعبئته وإعادته)')}</th></tr>
        <tr><td colspan="2">${two(`We confirm that the balance of <b>${amt}</b> (${nil?'Nil':L.balType}) as of <b>${dmy(L.asOf)}</b> in your books is:`,`نقر نحن بأن الرصيد البالغ <b><span dir="ltr">${amt}</span></b> (${nil?'لا يوجد رصيد':L.balType==='Debit'?'مدين':'دائن'}) كما في تاريخ <b>${dmy(L.asOf)}</b> في دفاتركم هو:`)}
          ${two(`<div class="ck">☐ <b>Correct / Agreed</b></div><div class="ck">☐ <b>Incorrect / Disputed</b> <span class="mut">— our balance as of ${dmy(L.asOf)} is: ________________ (details attached)</span></div>`,`<div class="ck">☐ <b>صحيح / مطابق</b></div><div class="ck">☐ <b>غير صحيح / يوجد اختلاف</b> <span class="mut">— رصيدنا كما في ${dmy(L.asOf)} هو: ________________ (مع إرفاق التفاصيل)</span></div>`)}</td></tr>
        <tr><td><div class="lb"><span>Authorized Signatory Name</span><span dir="rtl">اسم المفوض بالتوقيع</span></div><div class="fl"></div></td><td><div class="lb"><span>Designation / Title</span><span dir="rtl">المسمى الوظيفي</span></div><div class="fl"></div></td></tr>
        <tr><td><div class="lb"><span>Signature &amp; Company Stamp</span><span dir="rtl">التوقيع والختم</span></div><div class="fl"></div></td><td><div class="lb"><span>${ERPText.markupLabel("Date")}</span><span dir="rtl">التاريخ</span></div><div class="fl"></div></td></tr></table></div>`;
    if(L.soa){ const st=get('soaTable'); if(typeof st==='function'){ const from=String(L.asOf).slice(0,4)+'-01-01';
      html+=`<div class="pg soa"><div class="hd"><div class="hl"><div class="cn">${pesc(co.nameEn||'')}</div><div class="ci">${contact}</div></div><div class="ht"><div class="t">${ERPText.markupLabel("STATEMENT OF ACCOUNT")}</div><div class="t ar" dir="rtl">كشف حساب</div><div class="st">Enclosure to ${pesc(L.no)}</div></div></div>
        <p><b>${pesc(p.name)}</b>${p.vatNo?' · VAT '+pesc(p.vatNo):''} &nbsp;|&nbsp; Period ${dmy(from)} ${ERPText.markupLabel("to")} ${dmy(L.asOf)}</p>${st(L.kind,p.id,from,L.asOf)}</div>`; } }
    return html;
  }
  const BC_CSS=`@page{size:A4;margin:10mm} *{box-sizing:border-box} body{font-family:Arial,Tahoma,sans-serif;color:#1a2332;font-size:11px;margin:0}
    .pg{page-break-after:always} .pg:last-child{page-break-after:auto} .ar{font-family:Tahoma,Arial,sans-serif}
    .hd{background:#0f1b33;color:#fff;display:flex;justify-content:space-between;align-items:center;padding:11px 16px;margin-bottom:10px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .hd .cn{font-size:15px;font-weight:700;letter-spacing:.2px} .hd .cn.ar{font-size:13px;font-weight:600;color:#dfe6f3;text-align:left} .hd .ci{font-size:9.5px;color:#c9d3e6;margin-top:5px;line-height:1.5}
    .hd .ht{text-align:right} .hd .t{color:#5aa9ff;font-weight:700;font-size:14px} .hd .t.ar{font-size:13px} .hd .st{font-size:9.5px;color:#c9d3e6;margin-top:3px}
    table{width:100%;border-collapse:collapse} .box td{border:1px solid #c8d3e6;padding:6px 8px;vertical-align:top;line-height:1.5} .box td.sub{background:#eef2f8;-webkit-print-color-adjust:exact;print-color-adjust:exact} .box td.mid{width:36%;padding:3px 6px} .mt td{border:0!important;padding:2px 3px!important;font-size:10.5px} .mt td.c{text-align:center} .mt td.a{text-align:right}
    .mut{color:#5a6b85} .two{display:grid;grid-template-columns:1fr 1fr;gap:16px} .two .ar{text-align:right}
    .kv{margin:6px 0 8px} .kv td{border:1px solid #9fb3d6;padding:6px 8px;vertical-align:middle} .kv td.k{background:#f3f6fb;font-weight:700;width:24%;-webkit-print-color-adjust:exact;print-color-adjust:exact} .kv td.k.ar{text-align:right} .kv td.v{text-align:center} .kv .amt{font-size:14px}
    p{line-height:1.5;margin:6px 0} .note{font-style:italic;color:#5a6b85;font-size:10px}
    .signrow{display:flex;justify-content:space-between;align-items:flex-end;margin:8px 0 10px} .sline{border-top:1px solid #1a2332;width:220px;margin:30px 0 4px}
    .stamp{border:1.4px dashed #9fb3d6;border-radius:50%;width:78px;height:78px;display:flex;align-items:center;justify-content:center;text-align:center;color:#9fb3d6;font-size:9.5px}
    .slip{border:1.3px solid #6b84b3} .slip th{background:#dbe3f1;padding:6px 8px;font-size:11px;border-bottom:1px solid #6b84b3;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .slip td{border:1px solid #9fb3d6;padding:7px 8px;font-size:10.5px;line-height:1.55;vertical-align:top} .ck{margin-top:4px} .lb{display:flex;justify-content:space-between;gap:8px} .fl{border-bottom:1px solid #8a99b3;height:16px}
    .soa table{margin-top:6px} .soa th,.soa td{border:1px solid #c8d3e6;padding:5px 6px;text-align:left;font-size:10.5px} .soa th{background:#eef2f8} .soa .n{text-align:right;white-space:nowrap} .soa .tot td{font-weight:700} .soa h3{font-size:12px;margin:12px 0 4px}
    .noprint{position:sticky;top:0;background:#fff;padding:6px 0;margin-bottom:6px} @media print{.noprint{display:none}}`;
  const bcHead=()=>letterheadSource()==='builtin'?'.hd .cn,.hd .ci{display:none}':'';
  function bcOpen(title,body){ const w=window.open('','_blank'); if(!w){ get('toast')('Pop-up blocked – allow pop-ups to print',true); return; }
    w.document.write(sumouSheet(`<!doctype html><html><head><meta charset="utf-8"><title>${pesc(title)}</title><style>${BC_CSS}${bcHead()}</style></head><body><div class="noprint"><button onclick="window.print()">${ERPText.markupLabel("Print / Save as PDF")}</button></div>${body}</body></html>`)); w.document.close(); }
  window.erpBcPrint=function(id){if(!allRead()||!allowed('accounting',true))return deny();
    const S=get('S'), cfg=bcCfg(), ids=id?[id]:Object.keys(BC.sel), date=get('today')(), list=(BC.kind==='cust'?S.customers:S.suppliers)||[];
    if(!ids.length){ get('toast')('Select at least one '+(BC.kind==='cust'?'customer':'vendor'),true); return; }
    if(!cfg.signatory&&!confirm('No signatory name is set — the letter will say "Authorized Signatory". Continue?')) return;
    const letters=[];
    try{ get('atomicRun')(()=>ids.forEach(pid=>{ const p=list.find(x=>x.id===pid); if(!p) return; const bal=bcBalance(BC.kind,pid,BC.asOf);
        const dr=BC.kind==='cust'?bal>=0:bal<0;
        const rec={id:'bc-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),no:bcNo(date),kind:BC.kind,partyId:pid,date,asOf:BC.asOf,due:addD(date,cfg.days),balance:pr2(bal),balType:dr?'Debit':'Credit',
          purpose:cfg.purpose,attn:cfg.attn,signatory:cfg.signatory,title:cfg.title,soa:!!cfg.soa,status:'sent'};
        (get('S').balConfirmations||(get('S').balConfirmations=[])).push(rec); letters.push({...rec,party:p}); get('auditLog')('balance confirmation',rec.no,`${p.name} · ${pnum(Math.abs(bal))} ${rec.balType} as of ${BC.asOf}`); })); }
    catch(x){ get('toast')(x.message,true); return; }
    get('save')(); BC.sel={}; get('render')();
    bcOpen(letters.length===1?letters[0].no:`Balance confirmations ${BC.asOf}`,letters.map(bcLetterHtml).join(''));
  };
  window.erpBcReprint=function(id){if(!allRead())return deny(); const r=bcList().find(x=>x.id===id); if(!r) return; const S=get('S'), p=((r.kind==='cust'?S.customers:S.suppliers)||[]).find(x=>x.id===r.partyId); if(!p) return; bcOpen(r.no,bcLetterHtml({...r,party:p})); };
  function addBalConf(){ const V=get('VIEWS'), G=get('ACC_GROUP'), M=get('ACC_MENU'); if(V&&!V.balconf) V.balconf=()=>allRead()?vBalConf():'<div class="card">Required ledger and party read access is missing.</div>'; if(G&&!G.balconf) G.balconf='cust';
    if(Array.isArray(M)){ const c=M.find(x=>x.k==='cust'), v=M.find(x=>x.k==='vend');
      if(c&&c.items&&!c.items.some(i=>/balconf/.test(i.js||''))) c.items.push({l:'Balance Confirmations',js:"ddGo('balconf');erpBcKind('cust')"});
      if(v&&v.items&&!v.items.some(i=>/balconf|erpBcKind/.test(i.js||''))) v.items.push({l:'Balance Confirmations',js:"ddGo('balconf');erpBcKind('sup')"}); } }


  const materialSetupAllowed=()=>allowed('inventory',true)&&allowed('accounting',true)&&action('accounting','approve');
  function materialExpenseCode(){
    const matches=get('S').coa.filter(a=>a.active!==false&&a.type==='expense'&&/^(cost of materials sold|cost of material sales|cost of sales[ ,–-]+material supply|تكلفة المواد المباعة|تكلفة مبيعات المواد)$/i.test(a.name.trim()));
    if(matches.length>1)throw Error('Multiple matching material cost accounts. Review the chart of accounts.');
    if(matches.length)return matches[0].code;
    if(acc('5210'))throw Error('5210 is occupied. Review the material cost account.');
    return '5210';
  }
  function materialSetup(){
    if(!materialSetupAllowed())return deny();
    if(!confirm('Enable tracked materials stock and automatic receipts? Review existing stock and accounts before enabling. Existing journal entries will not be changed.'))return;
    try{atomicRun(()=>{
      ensureInventory();
      const expenseCode=materialExpenseCode();
      for(const [code,name,type] of [['1435','Materials inventory','asset'],['4112','Sales - Materials','revenue'],[expenseCode,'Cost of Materials Sold','expense']]){
        const old=acc(code);if(old&&(old.type!==type||old.active===false))throw Error('Account '+code+' is inactive or has a different account type.');
        if(!old)get('S').coa.push({code,name,type,active:true});
      }
      const payable=acc('2000');if(!payable||payable.type!=='liability'||payable.active===false)throw Error('Active trade payable account 2000 is required.');
      const S=get('S');S.items.filter(x=>x.type==='material').forEach(it=>{const a=itemAccounts(it);if(!a.inventory)it.inventoryAccount='1435';if(!a.income&&!a.sales)it.incomeAccount='4112';if(!a.expense)it.expenseAccount=expenseCode;if(!a.payable)it.payableAccount='2000';});
      Object.assign(S.invSettings,{nonStock:false,autoReceive:true,allowNegative:false});auditLog('settings','materials stock','Enabled tracked materials and automatic receipt');
    });save();render();toast('Tracked materials enabled. Opening quantities must reflect real stock.');}catch(e){toast(e.message,true);}
  }
  window.erpEnableTrackedMaterials=materialSetup;
  const oldItem=addItem;
  addItem=function(d,existing){if(d?.type==='material'&&get('S').invSettings?.autoReceive===true){d={...d};for(const [key,code] of [['inventoryAccount','1435'],['expenseAccount',d.expenseAccount||materialExpenseCode()],['payableAccount','2000']])if(!d[key]&&acc(code)?.active!==false&&acc(code))d[key]=code;if(!d.incomeAccount&&!d.salesAccount&&!d.account&&acc('4112')?.active!==false&&acc('4112'))d.incomeAccount='4112';}return oldItem(d,existing);};
  const oldBill=createBill;
  createBill=function(d){return linkBill(d,data=>{
    const bill=oldBill(data),cfg=get('S').invSettings||{};
    if(cfg.nonStock===false&&cfg.autoReceive===true){
      const eligible=(bill.lines||[]).flatMap((l,idx)=>{const it=itemById(l.itemId);if(!it||it.type!=='material'||it.trackLot||it.trackSerial)return [];const qty=q4(l.qty*uomFactor(it,l.unit)-(l.recvBase||0));return qty>0?[{idx,qty}]:[];});
      if(eligible.length)receiveBill(bill.id,{whId:cfg.defaultWh,date:bill.date,lines:eligible});
    }
    return bill;
  });};
  const oldWarehouses=VIEWS.invwh;
  VIEWS.invwh=()=>oldWarehouses()+(materialSetupAllowed()?`<div class="card"><h3>${ERPText.markupLabel("Materials stock automation")}</h3><p class="muted">Configure material inventory, revenue and cost accounts, automatic supplier receipts, and negative-stock protection. Existing postings are unchanged. Lot/serial items require manual receipt.</p><button type="button" onclick="erpEnableTrackedMaterials()">${ERPText.markupLabel("Enable tracked materials")}</button></div>`:'');
  // Install routes once before boot; render hooks only present controls, never write data.
  addProfitView();addPRF();addImports();addBalConf();
  const priorRender=render;
  render=function(){const result=priorRender.apply(this,arguments);if(get('view')==='bill'&&allowed('purchase',true))injectStsPickers();markStsLists();return result;};
  // RFQ conversion calls the existing purchase workflow, then links its request.
  
  // Request status is derived from its linked RFQ when displayed; no automatic save during render.
})();
