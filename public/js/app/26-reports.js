/* ---------- trial balance ---------- */
const entriesFor=t=>t==='all'?S.journal.concat(S.jeDrafts||[]):S.journal;
function tbCompute(opt){
  const all=(S.journals||[]).map(j=>j.code), want=opt.journals||all;
  const useAll=all.every(c=>want.includes(c));
  const ok=j=>useAll||want.includes(jrnOf(j));
  const from=opt.from||'', to=opt.to||'';
  const open={}, mov={};
  entriesFor(opt.target).forEach(j=>{
    if(!ok(j)) return;
    const into=from&&j.date<from?open:(!to||j.date<=to?mov:null);
    if(!into) return;
    j.lines.forEach(l=>{const x=into[l.account]||(into[l.account]={d:0,c:0}); x.d=r2(x.d+l.debit); x.c=r2(x.c+l.credit);});
  });
  const T=[0,0,0,0,0,0], rows=[];
  S.coa.forEach(a=>{
    const o=open[a.code]||{d:0,c:0}, m=mov[a.code]||{d:0,c:0};
    const on=r2(o.d-o.c), cn=r2(on+m.d-m.c);
    if(opt.display==='movements'&&!(m.d||m.c)) return;
    if(opt.display==='nonzero'&&Math.abs(cn)<0.005) return;
    const vals=[on>0?on:0,on<0?-on:0,m.d,m.c,cn>0?cn:0,cn<0?-cn:0].map(r2);
    if(vals.every(v=>Math.abs(v)<0.005)) return; // nothing posted and no balance: not shown
    vals.forEach((v,i)=>T[i]=r2(T[i]+v));
    rows.push({code:a.code,name:a.name,type:a.type,vals});
  });
  return {rows,T,from,to,count:want.length,total:all.length};
}
/* ---------- reports: one layout for every report, the same as the trial balance ---------- */
const RPT_KINDS={
  tb:{title:'Trial Balance',sheet:'Trial balance',file:'Trial-Balance',ledger:true,acct:false,point:false},
  is:{title:'Profit and Loss',sheet:'Profit and loss',file:'Profit-and-Loss',ledger:true,acct:false,point:false},
  bs:{title:'Balance Sheet',sheet:'Balance sheet',file:'Balance-Sheet',ledger:true,acct:false,point:true},
  gl:{title:'General Ledger',sheet:'General ledger',file:'General-Ledger',ledger:true,acct:true,point:false},
  ar:{title:'Receivables Aging',sheet:'Receivables aging',file:'Receivables-Aging',ledger:false,acct:false,point:true},
  ap:{title:'Payables Aging',sheet:'Payables aging',file:'Payables-Aging',ledger:false,acct:false,point:true},
  vat:{title:'VAT Return',sheet:'VAT return',file:'VAT-Return',ledger:false,acct:false,point:false},
  util:{title:'Equipment Utilisation',sheet:'Utilisation',file:'Utilisation',ledger:false,acct:false,point:false}
};
const dispOk=(x,amt,o)=>o.display==='all'||(o.display==='movements'?!!(x.vals[2]||x.vals[3]):Math.abs(amt)>=0.005);
function rptPeriod(o,k){
  if(k.point) return `As at ${o.to||today()}`;
  return o.from||o.to?`Period ${o.from||'beginning'} to ${o.to||'today'}`:'All dates';
}
function rptData(kind,o){
  const k=RPT_KINDS[kind], all=(S.journals||[]).length, js=o.journals||(S.journals||[]).map(j=>j.code);
  const base={period:rptPeriod(o,k), count:k.ledger?`${js.length} of ${all} journals`:'', note:k.ledger?(o.target==='all'?`Includes ${(S.jeDrafts||[]).length} draft entr${(S.jeDrafts||[]).length===1?'y':'ies'}`:'Posted entries only'):'', foot:''};
  if(kind==='tb'){
    const r=tbCompute({...o,journals:js}), T=r.T;
    const rows=r.rows.map(x=>[x.code,x.name,...x.vals]);
    rows.push({t:['','Total',...T]});
    const bal=Math.abs(T[0]-T[1])<0.005&&Math.abs(T[2]-T[3])<0.005&&Math.abs(T[4]-T[5])<0.005;
    return {...base,count:`${base.count} · ${r.rows.length} accounts`,H:['Code','Account','Opening Dr','Opening Cr','Debit','Credit','Closing Dr','Closing Cr'],nums:[2,3,4,5,6,7],rows,
      foot:`<p>${bal?'<span class="good">Trial balance is in balance ✓</span>':'<span class="bad">Out of balance</span>'}</p>`};
  }
  if(kind==='is'){
    const r=tbCompute({...o,journals:js,display:'all'});
    const pick=t=>r.rows.filter(x=>x.type===t).map(x=>{
      const amt=t==='revenue'?r2(x.vals[3]-x.vals[2]):r2(x.vals[2]-x.vals[3]);
      return {x,amt};}).filter(y=>dispOk(y.x,y.amt,o)).map(y=>[y.x.code,y.x.name,y.amt]);
    const R=pick('revenue'), E=pick('expense');
    const sumOf=arr=>r2(arr.reduce((s,a)=>s+a[2],0));
    const RT=sumOf(R), ET=sumOf(E), net=r2(RT-ET);
    const rows=[{h:'Revenue'},...R,{t:['','Total revenue',RT]},{h:'Expenses'},...E,{t:['','Total expenses',ET]},{t:['','Net profit / (loss)',net]}];
    return {...base,H:['Code','Account','Amount'],nums:[2],rows};
  }
  if(kind==='bs'){
    const asOf=o.to||today();
    const r=tbCompute({...o,journals:js,from:'',to:asOf,display:'all'});
    const pm=tbCompute({...o,journals:js,from:S.fyStart,to:asOf,display:'all'});
    const profit=r2(pm.rows.filter(x=>x.type==='revenue').reduce((s,x)=>s+x.vals[3]-x.vals[2],0)-pm.rows.filter(x=>x.type==='expense').reduce((s,x)=>s+x.vals[2]-x.vals[3],0));
    const line=x=>{const dr=r2(x.vals[4]-x.vals[5]); return [x.code,x.name,(x.type==='liability'||x.type==='equity')?-dr:dr];};
    const sec=types=>r.rows.filter(x=>types.includes(x.type)).map(x=>({x,l:line(x)})).filter(y=>dispOk(y.x,y.l[2],o)).map(y=>y.l);
    const A=sec(['asset','contra']), L=sec(['liability']), Q=sec(['equity']);
    const sumOf=arr=>r2(arr.reduce((s,a)=>s+a[2],0));
    const TA=sumOf(A), TL=sumOf(L), TQ=sumOf(Q), TE=r2(TQ+profit), diff=r2(TA-(TL+TE));
    const rows=[{h:'Assets'},...A,{t:['','Total assets',TA]},{h:'Liabilities'},...L,{t:['','Total liabilities',TL]},
      {h:'Equity'},...Q,['','Profit (Loss) to report',profit],{t:['','Total equity',TE]},{t:['','Total liabilities and equity',r2(TL+TE)]}];
    return {...base,H:['Code','Account','Amount'],nums:[2],rows,
      foot:`<p>${Math.abs(diff)<0.005?'<span class="good">Balanced ✓ (assets = liabilities + equity)</span>':("<span class=\"bad\">"+ERPText.markupLabel("Out of balance by")+" ")+fmt(diff)+'</span>'}</p>`};
  }
  if(kind==='gl'){
    const accSel=new Set(o.accs||[]), partSel=new Set(o.partners||[]);
    const inJ=j=>js.includes(jrnOf(j));
    const okLine=l=>(!accSel.size||accSel.has(String(l.account)))&&(!partSel.size||partSel.has(l.partner||''));
    const pName=id=>{const p=S.customers.find(c=>c.id===id)||S.suppliers.find(s=>s.id===id);return p?p.name:'';};
    // opening: every matching line before the Start Date, per account (debit minus credit)
    const open={};
    if(o.from) entriesFor(o.target).filter(j=>j.date<o.from&&inJ(j)).forEach(j=>j.lines.forEach(l=>{
      if(!okLine(l)) return; const c=String(l.account); open[c]=r2((open[c]||0)+(Number(l.debit)||0)-(Number(l.credit)||0)); }));
    const by=new Map();
    entriesFor(o.target).filter(j=>inRange(j.date,o.from||null,o.to||null)&&inJ(j)).forEach(j=>j.lines.forEach((l,i)=>{
      if(!okLine(l)||(!Number(l.debit)&&!Number(l.credit))) return; const c=String(l.account);
      if(!by.has(c)) by.set(c,[]);
      by.get(c).push({date:j.date,id:j.id,jn:jrnName(jrnOf(j)),label:l.desc||j.memo||'',part:pName(l.partner),dr:Number(l.debit)||0,cr:Number(l.credit)||0,ord:i});
    }));
    // accounts: the selected ones, or every account; Display Accounts decides which show
    const codes=(accSel.size?[...accSel]:S.coa.map(a=>a.code)).filter(c=>acc(c)).sort((x,y)=>x.localeCompare(y,'en',{numeric:true}));
    const bf=!!(o.ib&&o.from);
    const rows=[]; let shown=0, gDr=0, gCr=0;
    codes.forEach(code=>{
      const a=acc(code), ls=(by.get(code)||[]).sort((x,y)=>x.date<y.date?-1:x.date>y.date?1:x.id<y.id?-1:x.id>y.id?1:x.ord-y.ord);
      const sg=isDr(a)?1:-1, openAmt=open[code]||0, showOpen=bf||(!ls.length&&Math.abs(openAmt)>=0.005), ob=showOpen?r2(sg*openAmt):0;
      const dr=r2(ls.reduce((s,x)=>s+x.dr,0)), cr=r2(ls.reduce((s,x)=>s+x.cr,0));
      const close=r2(ob+sg*(dr-cr));
      if(!ls.length&&Math.abs(openAmt)<0.005) return; // no opening balance and no posted amount: not shown
      if(o.display==='movements'&&!ls.length) return;
      if(o.display==='nonzero'&&Math.abs(close)<0.005) return;
      shown++; gDr=r2(gDr+dr); gCr=r2(gCr+cr);
      rows.push({h:`${code} · ${a.name}`});
      let run=ob;
      if(showOpen) rows.push(['','','','','Opening balance','','',run]);
      ls.forEach(x=>{ run=r2(run+sg*(x.dr-x.cr)); rows.push([x.date,x.id,x.jn,x.part,x.label,x.dr||'',x.cr||'',run]); });
      rows.push({t:['','','','',`Total ${code}`,dr,cr,run]});
    });
    if(!shown) rows.push(['','','','','No account matches these filters','','','']);
    else if(shown>1) rows.push({t:['','','','','Grand total',gDr,gCr,'']});
    return {...base,count:`${shown} account${shown===1?'':'s'}`,H:['Date','Entry','Journal','Partner','Label','Debit','Credit','Balance'],nums:[5,6,7],rows};
  }
  if(kind==='ar'||kind==='ap'){
    const isAR=kind==='ar', asOf=o.to||today();
    const list=isAR?S.invoices:S.bills, parties=isAR?S.customers:S.suppliers;
    const items=list.filter(d=>d.date<=asOf).map(d=>{
      const out=documentOutstandingAt(isAR?'cust':'sup',d,asOf);
      const p=parties.find(x=>x.id===(isAR?d.customerId:d.supplierId));
      return {d,out,name:p?p.name:'—',days:daysBetween(d.due||d.dueDate||d.date,asOf)};
    }).filter(x=>x.out>0.005);
    const bk=days=>days<=0?'Current':days<=30?'1–30':days<=60?'31–60':days<=90?'61–90':'90+';
    const order=['Current','1–30','31–60','61–90','90+'], B={};
    items.forEach(x=>{const b=bk(x.days);B[b]=r2((B[b]||0)+x.out);});
    const total=r2(items.reduce((s,x)=>s+x.out,0));
    const rows=items.map(x=>[x.name,x.d.no,x.d.date,x.d.due,x.out,x.days>0?x.days:0,bk(x.days)]);
    rows.push({h:'Summary by bucket'},...order.map(b=>[b,'','','',B[b]||0,'','']),{t:['Total','','','',total,'','']});
    return {...base,count:'',H:['Party','Document','Date','Due','Outstanding','Days past due','Bucket'],nums:[4,5],rows};
  }
  if(kind==='vat'){
    const f=o.from||null, t=o.to||null;
    const sales=emptyCats(), purch=emptyCats();
    S.invoices.filter(i=>inRange(i.date,f,t)).forEach(i=>addCats(sales,i.byCat,1));
    S.creditNotes.filter(n=>inRange(n.issueDate,f,t)).forEach(n=>addCats(sales,n.byCat,-1));
    S.bills.filter(b=>inRange(b.date,f,t)).forEach(b=>addCats(purch,b.byCat,1));
    const outVat=sales.S.vat, inVat=purch.S.vat, net=r2(outVat-inVat);
    const led=tbCompute({journals:null,target:'posted',display:'all',from:f||'',to:t||''});
    const mv=code=>led.rows.find(x=>x.code===code)||{vals:[0,0,0,0,0,0]};
    const ledNet=r2((mv('2100').vals[3]-mv('2100').vals[2])-(mv('1300').vals[2]-mv('1300').vals[3])), diff=r2(ledNet-net);
    const rows=[{h:'Sales (output)'},['Standard-rated sales – taxable value (S)',sales.S.taxable],['Output VAT on standard-rated sales',outVat],
      ['Zero-rated sales (Z)',sales.Z.taxable],['Exempt sales (E)',sales.E.taxable],['Out-of-scope sales (O)',sales.O.taxable],
      {h:'Purchases (input)'},['Standard-rated purchases – taxable value',purch.S.taxable],['Input VAT recoverable',inVat],
      {h:'Result'},{t:[`Net VAT ${net>=0?'payable':'refundable'}`,Math.abs(net)]}];
    return {...base,count:'',H:['Item','Amount'],nums:[1],rows,
      note:'Built from invoices, credit notes and bills by issue date. Refunds and VAT on fixed-asset purchases must be captured through bills.',
      foot:`<p class="muted">Ledger check (2100 − 1300): ${fmt(ledNet)} · difference vs documents: <span class="${Math.abs(diff)<0.005?'good':'bad'}">${fmt(diff)}</span></p>`};
  }
  if(kind==='util'){
    const rs=utilRows(o.from||S.fyStart,o.to||today());
    const rows=rs.map(r=>[r.u.code,r.u.category,r.used,r.onDays,r.avail,r2(r.util*100),r.unbilled]);
    return {...base,count:'',H:['Unit','Category','Hours used','Days on hire','Available hours','Utilisation %','Unbilled logs'],nums:[2,3,4,5,6],rows,
      note:`Available hours = days in period × shift hours per day (${shiftHours()} h, set in Company & data).`};
  }
  return base;
}
function rptTable(H,rows,nums){
  const isN=i=>nums.includes(i), drill=['tb','is','bs'].includes(rptOpt.kind)&&H[0]==='Code';
  const cell=(v,i)=>isN(i)?((v===0||v===''||v==null)?'':fmt(v)):esc(v==null?'':v);
  const head=`<tr>${H.map((h,i)=>`<th${isN(i)?' class="n"':''}>${esc(h)}</th>`).join('')}</tr>`;
  const body=rows.map(r=>{
    if(r.h!==undefined) return `<tr class="sec"><td colspan="${H.length}"><b>${esc(r.h)}</b></td></tr>`;
    const cells=r.t||r;
    return `<tr${r.t?' class="tot"':''}>${cells.map((v,i)=>`<td${isN(i)?' class="n"':''}>${drill&&!r.t&&i===0&&v?`<a href="#" onclick="rptDrill(this.textContent);return false">${cell(v,i)}</a>`:cell(v,i)}</td>`).join('')}</tr>`;
  }).join('');
  return `<table>${head}${body}</table>`;
}
function rptDrill(code){rptOpt={...rptOpt,kind:'gl',accs:[String(code)],partners:[],show:true,display:'movements'};glQuery='';glDigitSel='';glPage=0;go('glr');}
function rptPickFilter(inp){
  const q=inp.value.trim().toLowerCase(), wrap=inp.closest('.tbrow');
  wrap.querySelectorAll('.pickrow').forEach(r=>{r.style.display=!q||r.dataset.text.includes(q)?'':'none';});
  wrap.querySelectorAll('.pickhead').forEach(h=>{h.style.display=q?'none':'';});
}
function rptPickCount(box){
  const n=box.querySelectorAll('input[type=checkbox]:checked').length;
  box.closest('.tbrow').querySelector('.pickcount').textContent=n?`${n} selected`:ERPText.text("All (none selected)");
}
function rptPickClear(btn){
  const box=btn.closest('.tbrow').querySelector('.pickbox');
  box.querySelectorAll('input[type=checkbox]').forEach(c=>{c.checked=false;});
  rptPickCount(box);
}
function rptFormHtml(){
  const o=rptOpt, k=RPT_KINDS[o.kind];
  // only journals that have posted entries are listed, and nothing is ticked until the user picks
  const used=new Set((S.journal||[]).map(e=>e.journal)), all=(S.journals||[]).filter(j=>used.has(j.code)), sel=new Set(o.journals||[]);
  const off=k.ledger?'':'disabled', dim=k.ledger?'':' dim';
  const note=k.ledger?'':("<p class=\"muted\">"+ERPText.markupLabel("This report comes from invoices, bills or equipment logs, so the target, display and journal options do not apply.")+"</p>");
  const chips=all.map(j=>`<label class="chip"><input type="checkbox" name="j" value="${j.code}" ${sel.has(j.code)?'checked':''} ${off}> ${esc(j.name)}</label>`).join('')||("<span class=\"muted\">"+ERPText.markupLabel("No journal has entries yet. Post an entry first.")+"</span>");
  const glOn=k.acct, pick=(arr,v)=>(arr||[]).includes(v)?"selected":"";
  const ibRow=glOn?`<div class="tbrow"><span class="tbl">Include Initial Balances</span><label><input type="checkbox" name="ib" ${o.ib?'checked':''}> Bring forward the balance from before the Start Date</label></div>`:'';
  const pickRow=(name,v,label,txt,on)=>`<label class="pickrow" data-text="${esc(txt.toLowerCase())}" style="display:flex;gap:6px;padding:3px 4px;cursor:pointer"><input type="checkbox" name="${name}" value="${v}" ${on?'checked':''} onchange="rptPickCount(this.closest('.pickbox'))"> ${label}</label>`;
  const accBox=glOn?S.coa.map(a=>pickRow('accs',a.code,`${a.code} · ${esc(a.name)}`,`${a.code} ${a.name}`,(o.accs||[]).includes(a.code))).join(''):'';
  const ptBox=glOn?`<div class="pickhead" style="font-weight:700;padding:4px">${ERPText.markupLabel("Customers")}</div>${S.customers.map(c=>pickRow('partners',c.id,esc(c.name),c.name,(o.partners||[]).includes(c.id))).join('')}<div class="pickhead" style="font-weight:700;padding:4px">${ERPText.markupLabel("Vendors")}</div>${S.suppliers.map(s=>pickRow('partners',s.id,esc(s.name),s.name,(o.partners||[]).includes(s.id))).join('')}`:'';
  const pickBlock=(name,label,box,hint,n,note)=>`<div class="tbrow"><span class="tbl">${label}</span><div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px"><input type="search" placeholder="Search ${hint}…" oninput="rptPickFilter(this)" style="min-width:260px"><span class="muted pickcount">${n?n+' selected':ERPText.text("All (none selected)")}</span><button type="button" class="ghost" onclick="rptPickClear(this)">${ERPText.markupLabel("Clear")}</button></div>
    <div class="pickbox" style="max-height:220px;overflow:auto;border:1px solid #cfd6de;border-radius:8px;padding:6px;min-width:320px;background:#fff">${box}</div>
    <div class="muted">${note}</div></div></div>`;
  const acctRows=glOn?pickBlock('accs','Accounts',accBox,'account code or name',(o.accs||[]).length,'Leave empty for all accounts. Ticked accounts stay ticked while you search.')
    +pickBlock('partners','Partners',ptBox,'customer or vendor name',(o.partners||[]).length,'Leave empty for all partners. Customers and vendors.'):'';
  return `<div class="card"><form class="tbform" onsubmit="return rptSubmit(event)">${note}
    <div class="tbrow${dim}"><span class="tbl">${ERPText.markupLabel("Target Moves")}</span>
      <label><input type="radio" name="tgt" value="posted" ${o.target==='posted'?'checked':''} ${off}> ${ERPText.markupLabel("Posted entries only")}</label>
      <label><input type="radio" name="tgt" value="all" ${o.target==='all'?'checked':''} ${off}> ${ERPText.markupLabel("All entries (including drafts)")}</label></div>
    <div class="tbrow${dim}"><span class="tbl">${ERPText.markupLabel("Display Accounts")}</span>
      <label><input type="radio" name="disp" value="all" ${o.display==='all'?'checked':''} ${off}> ${ERPText.markupLabel("All")}</label>
      <label><input type="radio" name="disp" value="movements" ${o.display==='movements'?'checked':''} ${off}> ${ERPText.markupLabel("With movements")}</label>
      <label><input type="radio" name="disp" value="nonzero" ${o.display==='nonzero'?'checked':''} ${off}> ${ERPText.markupLabel("With balance is not equal to 0")}</label></div>
    ${ibRow}
    <div class="tbrow"><span class="tbl">${ERPText.markupLabel("Start Date")}</span><input type="date" name="dfrom" value="${o.from}" ${k.point?'disabled':''}>${k.point?' <span class="muted">not used: this report is as at the End Date</span>':''}</div>
    <div class="tbrow"><span class="tbl">${ERPText.markupLabel("End Date")}</span><input type="date" name="dto" value="${o.to}"></div>
    <div class="tbrow${dim}"><span class="tbl">${ERPText.markupLabel("Journals")}</span><div class="chips">${chips}</div></div>${acctRows}
    <div class="tbactions"><button name="act" value="view">${ERPText.markupLabel("View")}</button> ${ERPText.markupLabel("or")} <button name="act" value="print" class="ghost">${ERPText.markupLabel("Print")}</button> ${ERPText.markupLabel("or")} <button name="act" value="excel" class="ghost">${ERPText.markupLabel("Print Excel")}</button> ${ERPText.markupLabel("or")} <button type="button" class="ghost" onclick="go('dash')">${ERPText.markupLabel("Cancel")}</button></div>
  </form></div>`;
}
function rptResults(){
  const o=rptOpt, k=RPT_KINDS[o.kind], d=rptData(o.kind,o);
  return `<div class="card"><h3>${k.title}</h3><p class="muted">${d.period}${d.count?' · '+d.count:''}</p>
    ${d.note?`<p class="muted">${d.note}</p>`:''}
    <div style="overflow:auto">${rptTable(d.H,d.rows,d.nums)}</div>${d.foot}</div>`;
}
function rptSubmit(ev){
  ev.preventDefault();
  const f=ev.target, act=(ev.submitter&&ev.submitter.value)||'view', kind=rptOpt.kind, k=RPT_KINDS[kind];
  const js=[...f.querySelectorAll('input[name=j]:checked')].map(i=>i.value);
  if(k.ledger&&!js.length){ toast('Select at least one journal.',true); return false; }
  const dfrom=k.point?'':f.dfrom.value, dto=f.dto.value;
  if(dfrom&&dto&&dfrom>dto){ toast('Start date is after the end date.',true); return false; }
  rptOpt={...rptOpt,target:k.ledger?f.tgt.value:rptOpt.target,display:k.ledger?f.disp.value:rptOpt.display,
    from:dfrom,to:dto,journals:k.ledger?js:rptOpt.journals,acc:f.acc?f.acc.value:rptOpt.acc,accs:k.acct?[...f.querySelectorAll('input[name=accs]:checked')].map(x=>x.value):rptOpt.accs,partners:k.acct?[...f.querySelectorAll('input[name=partners]:checked')].map(x=>x.value):rptOpt.partners,ib:k.acct?!!(f.querySelector('input[name=ib]')||{}).checked:rptOpt.ib,show:true};
  if(act==='excel'){
    const d=rptData(kind,rptOpt);
    const xr=d.rows.map(r=>{ if(r.h!==undefined){ const a=[r.h]; a.kind='h'; return a; } if(r.t){ const a=[...r.t]; a.kind='t'; return a; } return r; });
    xlsDownload(`${k.file}_${dfrom||'start'}_${dto||'today'}.xlsx`,k.sheet,d.H,xr,d.nums,{title:k.title,subtitle:[S.company.nameEn,d.period,d.count,d.note].filter(Boolean).join(' · ')});
    toast(`${k.title} exported`);
    return false;
  }
  render();
  if(act==='print') setTimeout(()=>window.print(),80);
  return false;
}
function rptView(kind){
  if(rptOpt.kind!==kind){ rptOpt.kind=kind; rptOpt.show=false; if(kind==='gl') rptOpt.display='movements'; }
  return `<h2>${esc(ERPText.text(RPT_KINDS[kind].title))}</h2>${rptFormHtml()}${rptOpt.show?rptResults():''}`;
}
function vTB(){ return rptView('tb'); }
function vIS(){ return rptView('is'); }
function vBS(){ return rptView('bs'); }
/* ---------- General Ledger list (Accounting): one group per account, click a group to see its lines ---------- */
let glOpenAcc={}, glDigitSel='', glPage=0, glQuery='', glFrom='', glTo='';
const GL_PAGE=80;
// Account-level ledger lines within the selected period. Opening balances are calculated from all earlier posted entries.
function glLines(){
  const q=glQuery.trim().toLowerCase(), out=[];
  S.journal.forEach(e=>{
    if((glFrom&&e.date<glFrom)||(glTo&&e.date>glTo)) return;
    const pE=jePartnerName(e);
    e.lines.forEach((l,i)=>{
      const code=String(l.account), partner=l.partner||pE, a=acc(code);
      if(glDigitSel&&!code.startsWith(glDigitSel)) return;
      if(!Number(l.debit)&&!Number(l.credit)) return;
      if(q&&![e.id,e.memo,partner,l.desc,code,a?a.name:''].join(' ').toLowerCase().includes(q)) return;
      out.push({acc:code,date:e.date,id:e.id,partner,label:l.desc||e.memo||'',dr:Number(l.debit)||0,cr:Number(l.credit)||0,ord:i});
    });
  });
  return out.sort((x,y)=>x.acc.localeCompare(y.acc,'en',{numeric:true})||(x.date<y.date?-1:x.date>y.date?1:x.id<y.id?-1:x.id>y.id?1:x.ord-y.ord));
}
function glOpening(code){
  if(!glFrom)return 0;
  let n=0;
  S.journal.forEach(e=>{if(e.date>=glFrom)return;e.lines.forEach(l=>{if(String(l.account)===String(code))n+=Number(l.debit||0)-Number(l.credit||0);});});
  return r2(n);
}
function glToggle(code){ glOpenAcc[code]=!glOpenAcc[code]; render(); }
function glDigit(d){ glDigitSel=d; glPage=0; render(); }
function glSetPeriod(from,to){glFrom=from||'';glTo=to||'';glPage=0;render();}
function vGLList(){
  const lines=glLines(), groups=new Map();
  lines.forEach(x=>{ if(!groups.has(x.acc)) groups.set(x.acc,[]); groups.get(x.acc).push(x); });
  const codes=[...groups.keys()];
  const pages=Math.max(1,Math.ceil(codes.length/GL_PAGE)); glPage=Math.min(Math.max(0,glPage),pages-1);
  const shown=codes.slice(glPage*GL_PAGE,(glPage+1)*GL_PAGE);
  const from=codes.length?glPage*GL_PAGE+1:0, to=glPage*GL_PAGE+shown.length;
  const digits=[...new Set(S.journal.flatMap(e=>e.lines.map(l=>String(l.account)[0])))].filter(Boolean).sort();
  const body=shown.map(code=>{
    const ls=groups.get(code), open=!!glOpenAcc[code], a=acc(code), opening=glOpening(code);
    const dr=r2(ls.reduce((s,x)=>s+x.dr,0)), cr=r2(ls.reduce((s,x)=>s+x.cr,0)), closing=r2(opening+dr-cr);
    let html=`<tr style="cursor:pointer" onclick="glToggle('${esc(code)}')"><td colspan="3"><b>${open?'▾':'▸'} ${esc(code)} ${esc(a?a.name:'')}</b> <span class="muted">(${ls.length})</span></td>
      <td class="n">${fmt(opening)}</td><td class="n">${fmt(dr)}</td><td class="n">${fmt(cr)}</td><td class="n"><b>${fmt(closing)}</b></td></tr>`;
    if(open){
      let run=opening;
      html+=`<tr class="muted"><td colspan="3">${ERPText.markupLabel("Opening balance")} ${glFrom?`before ${glFrom}`:'before selected period'}</td><td class="n">${fmt(opening)}</td><td></td><td></td><td class="n">${fmt(opening)}</td></tr>`;
      ls.forEach(x=>{ run=r2(run+x.dr-x.cr);
        html+=`<tr><td>${x.date}</td><td>${esc(x.id)}</td><td>${esc(x.partner)}</td><td class="n">${x.dr?fmt(x.dr):''}</td><td class="n">${x.cr?fmt(x.cr):''}</td><td class="n">${fmt(run)}</td><td>${esc(x.label)}</td></tr>`; });
    }
    return html;
  }).join('');
  const dBtn=(d,l)=>`<button class="${glDigitSel===d?'':'ghost'}" onclick="glDigit('${d}')">${l}</button>`;
  return `<div class="bar"><h2 style="margin:0">${ERPText.markupLabel("General Ledger")}</h2><span style="flex:1"></span>
      <label>${ERPText.markupLabel("From")} <input type="date" value="${glFrom}" onchange="glSetPeriod(this.value,glTo)"></label>
      <label>${ERPText.markupLabel("To")} <input type="date" value="${glTo}" onchange="glSetPeriod(glFrom,this.value)"></label>
      <input type="search" placeholder="Search number, partner, label, account" value="${esc(glQuery)}" onchange="glQuery=this.value;glPage=0;render()" style="min-width:240px">
      <span class="pill">${ERPText.markupLabel("Posted")}</span><span class="muted">${from}-${to} / ${codes.length} ${ERPText.markupLabel("accounts")}</span>
      <button class="ghost" ${glPage<=0?'disabled':''} onclick="glPage--;render()">‹</button>
      <button class="ghost" ${glPage+1>=pages?'disabled':''} onclick="glPage++;render()">›</button>
      <button class="ghost" onclick="glExport()">${ERPText.markupLabel("Excel")}</button>
    </div>
    <div class="bar">${dBtn('','All')}${digits.map(d=>dBtn(d,d)).join('')}</div>
    <div class="card"><table class="data"><tr><th>Date / account</th><th>${ERPText.markupLabel("Journal Entry")}</th><th>${ERPText.markupLabel("Partner")}</th><th class="n">Debit / opening</th><th class="n">Credit / period</th><th class="n">Running / closing</th><th>${ERPText.markupLabel("Description")}</tr>
      ${body||'<tr><td colspan="7" class="muted">No journal lines in this period.</td></tr>'}</table></div>`;
}
function glExport(){
  const H=['Account','Account name','Period from','Period to','Opening balance','Date','Journal Entry','Partner','Label','Debit','Credit','Running balance'];
  const rows=[];
  const grouped=new Map();glLines().forEach(x=>{if(!grouped.has(x.acc))grouped.set(x.acc,[]);grouped.get(x.acc).push(x);});
  grouped.forEach((ls,code)=>{let run=glOpening(code);const a=acc(code);rows.push([code,a?a.name:'',glFrom,glTo,run,'','','','Opening balance',0,0,run]);ls.forEach(x=>{run=r2(run+x.dr-x.cr);rows.push([code,a?a.name:'',glFrom,glTo,glOpening(code),x.date,x.id,x.partner,x.label,x.dr,x.cr,run]);});});
  xlsDownload(`general-ledger-${today()}.xlsx`,'General ledger',H,rows,[4,9,10,11],{title:'General Ledger',subtitle:[S.company.nameEn,'Posted entries only'].join(' · ')});
}
function vGL(){ return rptView('gl'); }
function vAR(){ return rptView('ar'); }
function vAP(){ return rptView('ap'); }
function vVAT(){ return rptView('vat'); }
function vUTL(){ return rptView('util'); }
function migrateCompanyProfile(){
  const c=S.company||{};
  if(S.companyProfile2026) return false;
  S.companyProfile2026=true;
  if(c.street==='7681 Prince Fahd Street'){ S.company={...c,street:'Office 22, Building 138, King Fahd St, PO Box 7681'}; }
  return true;
}
const hiddenWorkspaceNotices=new Set();
function hideWorkspaceNotice(k){hiddenWorkspaceNotices.add(k);render();}
function render(){
  const cloud=window.ERPCloud?.active, user=cloud?ERPCloud.state.user:null;
  if(cloud&&!user)return;
  g1Menus();
  if(!cloud){if(migrateCompanyProfile())save();if(ensureInventory())save();}
  if(cloud&&!canView(view)){view=Object.keys(VIEWS).find(v=>canView(v))||'';}
  if(!view){$('#nav').innerHTML='';$('#rail').innerHTML='';$('#app').innerHTML=("<div class=\"card\"><h2>"+ERPText.markupLabel("No assigned workspaces")+"</h2><p>"+ERPText.markupLabel("Contact your administrator to request access.")+"</p></div>");return;}
  $('#nav').innerHTML=navHtml(); refreshRail(); $('#launcher').innerHTML=launcherInner();
  if(view==='discuss'){if(!cloud||!document.querySelector('#app #discRoot'))$('#app').innerHTML=VIEWS.discuss();if(cloud)window.ERPDiscuss?.mount();else window.ERPDiscuss?.leave();return;}
  window.ERPDiscuss?.leave();
  if(!cloud||(ERPAccess.can(user,'hr','write')&&ERPAccess.viewWritable(user,view)&&(ERPAccess.all(user,'write')||ERPAccess.routeMap[view]==='hr'))){if(applySalaryRevisions())save();if(hrScan())save();}
  const activeWorkspace=appOfView(view);
  const issues=companyIssues();
  const banner=issues.length&&['inv','so','toinv'].includes(view)?`<div class="banner">Company profile incomplete – invoices cannot be issued until you add: ${esc(issues.join('; '))}. <a href="#" onclick="go('set');return false">${ERPText.markupLabel("Open Company &amp; data")}</a></div>`:'';
  const hrOpen=(S.hrNotices||[]).filter(n=>!n.ack).length;
  const hrBanner=activeWorkspace==='hr'&&!hiddenWorkspaceNotices.has('hr')&&hrOpen&&(!cloud||canView('hrdash'))?`<div class="banner">${hrOpen} ${ERPText.markupLabel("Iqama or exit/re-entry visa alert(s) need attention.")} <a href="#" onclick="go('hrdash');return false">${ERPText.markupLabel("Open HR dashboard")}</a> <button type="button" class="ghost notice-dismiss" onclick="hideWorkspaceNotice('hr')">${ERPText.markupLabel("Hide")}</button></div>`:'';
  const missingMappings=(!cloud||ERPAccess.can(user,'accounting'))?(S.journals||[]).filter(j=>j.account&&!acc(j.account)):[];
  const mappingBanner=activeWorkspace==='accounting'&&['jrn','coa'].includes(view)&&!hiddenWorkspaceNotices.has('jrn')&&missingMappings.length?`<div class="banner"><b>${ERPText.markupLabel("Journal account configuration:")}</b> ${missingMappings.length} ${ERPText.markupLabel("journal(s) refer to missing ledger accounts. Unlinked bank/cash journals are excluded from balance totals until corrected. Review")} ${esc(missingMappings.map(j=>j.code+' ('+j.account+')').join(', '))}. ${canView('jrn')?("<a href=\"#\" onclick=\"go(&quot;jrn&quot;);return false\">"+ERPText.markupLabel("Open Journals")+"</a>"):''} <button type="button" class="ghost notice-dismiss" onclick="hideWorkspaceNotice('jrn')">${ERPText.markupLabel("Hide")}</button></div>`:'';
  const ro=cloud&&!ERPAccess.viewWritable(user,view);
  const scoped=cloud&&!ERPAccess.all(user)?("<div class=\"banner\">"+ERPText.markupLabel("Restricted access: linked data outside your permissions is unavailable. Reports involving other modules may be incomplete; posting requires linked edit permissions.")+"</div>"):'';
  $('#app').innerHTML=(ro?("<div class=\"banner\">"+ERPText.markupLabel("View-only workspace · Linked actions are allowed only when you have edit rights in their destination module.")+"</div>"):'')+scoped+banner+hrBanner+mappingBanner+VIEWS[view]();
  if(view==='calendar') calAfterRender();
  if(view==='financeops')foTagLineOptions();
  ensureLists();
  document.querySelectorAll('.lines:empty').forEach(b=>addLine(b.id));
  document.querySelectorAll('.jlines:empty').forEach(b=>addJLine(b.id));
  document.querySelectorAll('.stk-rows:empty').forEach(b=>stkAddRow(b.id));
  applyWorkspaceActionPermissions(document.getElementById('app'));
}
document.addEventListener('input',e=>{
  const t=e.target; if(!t||!t.classList) return;
  if(t.classList.contains('ld')){const row=t.closest('.line'), it=S.items.find(i=>i.name===t.value.trim()); if(row&&it) applyItem(row,it);}
  if(t.classList.contains('st-name')&&t.closest('form')?.elements.type?.value==='eq'){const tr=t.closest('.st-row'), u=S.fleet.find(x=>fleetLabel(x)===t.value.trim()), sub=tr&&tr.querySelector('.st-sub'); if(u&&sub&&!sub.value) sub.value=u.plate||'';}
});
