/* ---------- journal entry editor (Odoo-style: header, journal items, Post / Save draft / Discard) ---------- */
let jeEditId='';  // the posted entry being edited, or ''
let jeWork=null;  // the entry being typed; S.jeDraft holds it after "Save draft"
let jeMode='list', jePage=0, jeQuery='', jeOpen='';  // list or edit; page; search text; expanded entry
const JE_PAGE=80;
const jeClone=d=>JSON.parse(JSON.stringify(d));
function jeBlank(journal){
  const line=()=>({account:'',partner:'',desc:'',debit:'',credit:''});
  return {date:today(),journal:journal||'MISC',memo:'',lines:[line(),line()]};
}
function jeCur(){ if(!jeWork) jeWork=S.jeDraft?jeClone(S.jeDraft):jeBlank(jePre||'MISC'); return jeWork; }
function jeSetField(k,v){ jeCur()[k]=v; }
function jeSetLine(i,k,v){ jeCur().lines[i][k]=v; jeTotals(); }
function jeTotalsText(){
  const w=jeCur(), dr=r2(w.lines.reduce((s,l)=>s+(Number(l.debit)||0),0)), cr=r2(w.lines.reduce((s,l)=>s+(Number(l.credit)||0),0));
  const d=r2(dr-cr);
  return `<strong>${ERPText.markupLabel("Total debit")}</strong> ${fmt(dr)} ${ERPText.markupLabel("&nbsp;")} <strong>${ERPText.markupLabel("Total credit")}</strong> ${fmt(cr)} ${ERPText.markupLabel("&nbsp;")} `+
    (Math.abs(d)<0.005?'<span class="good">Balanced</span>':`<span class="bad">${ERPText.markupLabel("Difference")} ${fmt(Math.abs(d))} (${d>0?'more debit':'more credit'})</span>`);
}
function jeTotals(){ const el=document.getElementById('jeTot'); if(el) el.innerHTML=jeTotalsText(); }
function jeAddLine(){ const w=jeCur(); w.lines.push({account:'',partner:'',desc:'',debit:'',credit:''}); render(); }
function jeDelLine(i){ const w=jeCur(); if(w.lines.length>1) w.lines.splice(i,1); else w.lines[0]={account:'',partner:'',desc:'',debit:'',credit:''}; render(); }
function jeSaveDraft(){
  const w=jeCur();
  const rec={date:w.date,memo:(w.memo||'').trim(),source:'JE',journal:w.journal,status:'draft',number:String(w.number||'').trim(),fromPosted:!!w.fromPosted,
    lines:w.lines.filter(l=>l.account||Number(l.debit)||Number(l.credit)).map(l=>({account:l.account||'',debit:Number(l.debit)||0,credit:Number(l.credit)||0,desc:l.desc||'',partner:l.partner||''}))};
  S.jeDrafts=S.jeDrafts||[];
  const cur=jeEditId?S.jeDrafts.find(d=>d.id===jeEditId):null;
  if(jeEditId&&!cur) return toast('Posted entries are changed with Save changes',true);
  if(cur) Object.assign(cur,rec); else { S.seq.DRF=(S.seq.DRF||0)+1; rec.id='DRF-'+String(S.seq.DRF).padStart(5,'0'); S.jeDrafts.push(rec); }
  jeEditId=''; jeWork=null; S.jeDraft=null; jeMode='list'; save(); render(); toast(`Draft ${cur?cur.id:rec.id} saved`);
}
function jePostDraft(id){ jeEdit(id); if(jeEditId===id) jePost(); }
function jeDiscard(){ jeWork=null; jeEditId=''; S.jeDraft=null; jeMode='list'; save(); render(); toast('Draft discarded'); }
function jeEdit(id){
  const dr=(S.jeDrafts||[]).find(x=>x.id===id);
  const j=dr||S.journal.find(x=>x.id===id); if(!j) return;
  if(!dr){
    if(j.source!=='JE') return toast('Only manual journal entries can be edited here',true);
    if(j.reversedBy||j.reversalOf) return toast(`${id} is linked to a reversal and cannot be edited`,true);
    const lk=lockFor('JE',j.date); if(lk) return toast(`Period is locked up to ${lk.date} (${lk.name} lock)`,true);
  }
  jeEditId=id;
  jeWork={date:j.date,journal:jrnOf(j),memo:j.memo||'',number:dr&&dr.number||'',fromPosted:!!(dr&&dr.fromPosted),lines:j.lines.map(l=>({account:l.account,partner:l.partner||'',desc:l.desc||'',debit:l.debit?String(l.debit):'',credit:l.credit?String(l.credit):''}))};
  jeMode='edit'; jeOpen=''; go('je');
}
function jePost(){
  const w=jeCur();
  try{
    const lines=w.lines.filter(l=>l.account||Number(l.debit)||Number(l.credit)).map(l=>{
      if(!l.account) throw new Error('Choose an account for every line that has an amount');
      return {account:l.account,debit:Number(l.debit)||0,credit:Number(l.credit)||0,desc:l.desc||'',partner:l.partner||''};
    });
    const memo=(w.memo||'').trim()||'Manual journal';
    if(jeEditId&&(S.jeDrafts||[]).some(d=>d.id===jeEditId)){
      const did=jeEditId;
      atomicRun(()=>{ S.jeDrafts=S.jeDrafts.filter(d=>d.id!==did); post(w.date,memo,lines,'JE',w.journal,w.fromPosted?String(w.number||'').trim():''); });
      jeEditId=''; jeWork=null; S.jeDraft=null; jeMode='list'; jePage=0; save(); render(); toast('Journal entry posted'); return;
    }
    if(jeEditId){
      const id=jeEditId;
      atomicRun(()=>{
        const old=S.journal.find(x=>x.id===id); if(!old) throw new Error('Entry not found');
        if(old.reversedBy||old.reversalOf) throw new Error(`${id} is linked to a reversal and cannot be edited`);
        const lk=lockFor('JE',old.date); if(lk) throw new Error(`Period is locked up to ${lk.date} (${lk.name} lock)`);
        S.journal=S.journal.filter(x=>x!==old);
        post(w.date,memo,lines,'JE',w.journal,id);
        auditLog('edit',id,`edited ${memo}`);
      });
      jeEditId=''; jeWork=null; jeMode='list'; jePage=0; save(); render(); toast('Journal entry updated'); return;
    }
    post(w.date,memo,lines,'JE',w.journal);
    jeWork=jeBlank(w.journal); S.jeDraft=null; jeMode='list'; jePage=0; save(); render(); toast('Journal entry posted');
  }catch(err){ toast(err.message,true); }
}
function jeEditorHtml(){
  const w=jeCur();
  const partners=[...S.customers.map(c=>['Customer',c]),...S.suppliers.map(s=>['Vendor',s])];
  const rows=w.lines.map((l,i)=>`<tr>
      <td><select onchange="jeSetLine(${i},'account',this.value)" style="min-width:230px"><option value="">Choose account</option>${S.coa.filter(a=>a.active!==false).map(a=>`<option value="${a.code}" ${a.code===l.account?'selected':''}>${a.code} · ${esc(a.name)}</option>`).join('')}</select></td>
      <td><select onchange="jeSetLine(${i},'partner',this.value)"><option value="">—</option>${partners.map(([k,p])=>`<option value="${esc(p.id)}" ${p.id===l.partner?'selected':''}>${k} · ${esc(p.name)}</option>`).join('')}</select></td>
      <td><input value="${esc(l.desc)}" oninput="jeSetLine(${i},'desc',this.value)" placeholder="${ERPText.markupLabel("Label")}" style="width:100%"></td>
      <td><input type="number" step="0.01" min="0" value="${esc(l.debit)}" oninput="jeSetLine(${i},'debit',this.value)" style="width:120px"></td>
      <td><input type="number" step="0.01" min="0" value="${esc(l.credit)}" oninput="jeSetLine(${i},'credit',this.value)" style="width:120px"></td>
      <td><button class="ghost" type="button" onclick="jeDelLine(${i})" title="${ERPText.markupLabel("Remove line")}">✕</button></td></tr>`).join('');
  return `<div class="card">
    <div class="bar"><a href="#" onclick="jeMode='list';render();return false">${ERPText.markupLabel("Journal Entries")}</a> <span class="muted">/</span> <strong>${w.memo?esc(w.memo):'New entry'}</strong>
      <span style="flex:1"></span><span class="muted">Status:</span> <strong>${ERPText.markupLabel("Draft")}</strong></div>
    <div class="bar">
      ${jeEditId&&!(S.jeDrafts||[]).some(d=>d.id===jeEditId)?("<button type=\"button\" onclick=\"jePost()\">"+ERPText.markupLabel("Save changes")+"</button>"):`<button type="button" onclick="jePost()">${ERPText.markupLabel("Post")}</button>
      <button type="button" class="ghost" onclick="jeSaveDraft()">${jeEditId?'Save draft changes':ERPText.text("Save draft")}</button>`}
      <button type="button" class="ghost" onclick="jeDiscard()">${ERPText.markupLabel("Discard")}</button></div>
    <div class="grid">
      <label>${ERPText.markupLabel("Reference")}<input value="${esc(w.memo)}" oninput="jeSetField('memo',this.value)" placeholder="Describe the entry"></label>
      <label>${ERPText.markupLabel("Accounting date")}<input type="date" value="${esc(w.date)}" onchange="jeSetField('date',this.value)"></label>
      <label>${ERPText.markupLabel("Journal")}<select name="journal" onchange="jeSetField('journal',this.value)">${jrnOptions(w.journal)}</select></label>
      ${w.fromPosted?`<label>${ERPText.markupLabel("Journal number")} <span class="muted">(reset draft: change if needed, blank = next number)</span><input value="${esc(w.number||'')}" oninput="jeSetField('number',this.value)"></label>`:''}
    </div>
    <h3>${ERPText.markupLabel("Journal items")}</h3>
    <table class="data"><tr><th>${ERPText.markupLabel("Account")}</th><th>${ERPText.markupLabel("Partner")}</th><th>${ERPText.markupLabel("Label")}</th><th class="n">${ERPText.markupLabel("Debit")}</th><th class="n">${ERPText.markupLabel("Credit")}</th><th></th></tr>${rows}
      <tr><td colspan="6"><button type="button" class="ghost" onclick="jeAddLine()">${ERPText.markupLabel("Add a line")}</button></td></tr></table>
    <p id="jeTot" class="bar" style="justify-content:flex-end">${jeTotalsText()}</p>
  </div>`;
}
function jePartnerName(e){
  const l=e.lines.find(x=>x.partner); if(!l) return '';
  const p=S.customers.find(c=>c.id===l.partner)||S.suppliers.find(x=>x.id===l.partner);
  return p?p.name:'';
}
function jeDetail(e){
  return `<table>${e.lines.map(l=>`<tr><td>${l.account} · ${esc(acc(l.account)?.name||'')}</td><td>${esc(l.desc||'')}</td><td>${esc(jePartnerName({lines:[l]}))}</td><td class="n">${l.debit?fmt(l.debit):''}</td><td class="n">${l.credit?fmt(l.credit):''}</td></tr>`).join('')}</table>
    ${e.source==='JE'&&e.status!=='draft'?`<button class="ghost noprint" onclick="reverseJE(${jsAttrString(e.id)})">${ERPText.markupLabel("Reverse")}</button>`:''}`;
}
// Journal entries: the list filter, shared by the table and the Excel export
function jeRows(){
  const q=jeQuery.trim().toLowerCase();
  return [...(S.jeDrafts||[]),...S.journal].sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:(a.id<b.id?1:-1))
    .filter(e=>(!jeFilter||jrnOf(e)===jeFilter)&&(!q||[e.id,e.memo,jePartnerName(e),jrnName(jrnOf(e))].join(' ').toLowerCase().includes(q)));
}
// Keep document numbers and linked references synchronized with the one posted journal number.
// Stable internal IDs (bill.id / invoice.id / payment.id) are never changed.
function syncLinkedDocumentNumber(jeId, oldNumber, newNumber){
  const docMap=new Map();
  (S.bills||[]).forEach(b=>{
    if(b.jeId===jeId){
      const previous=String(b.no||oldNumber);
      b.no=newNumber;
      docMap.set(String(b.id),{oldNo:previous,newNo:newNumber});
    }
  });
  // Payment/receipt registers use the journal number as their displayed number.
  (S.payments||[]).forEach(p=>{
    if(p.jeId===jeId){p.no=newNumber;}
  });
  // Update payment-history references by stable document ID and payment journal ID.
  const updateHistory=(rows)=>{
    (rows||[]).forEach(row=>{
      if(row.jeId===jeId||row.paymentNo===oldNumber) row.paymentNo=newNumber;
      const mapped=docMap.get(String(row.docId||''));
      if(mapped&&(!row.docNo||row.docNo===mapped.oldNo)) row.docNo=mapped.newNo;
    });
  };
  (S.bills||[]).forEach(b=>updateHistory(b.payments));
  (S.invoices||[]).forEach(inv=>updateHistory(inv.payments));
  (S.payments||[]).forEach(p=>{
    (p.allocations||[]).forEach(a=>{
      const mapped=docMap.get(String(a.docId||''));
      if(mapped&&(!a.docNo||a.docNo===mapped.oldNo)) a.docNo=mapped.newNo;
    });
  });
  // Keep payment/receipt memo references to a renamed bill/invoice consistent,
  // but only on payment entries allocated to that exact stable document ID.
  if(docMap.size){
    (S.journal||[]).forEach(j=>{
      if(j.source!=='PAY'&&j.source!=='RCPT') return;
      const linked=(S.payments||[]).some(p=>p.jeId===j.id&&(p.allocations||[]).some(a=>docMap.has(String(a.docId||''))));
      if(linked){
        docMap.forEach(({oldNo,newNo})=>{
          if(oldNo&&oldNo!==newNo&&typeof j.memo==='string') j.memo=j.memo.split(oldNo).join(newNo);
        });
      }
    });
  }
}
function renameJournalNumber(oldId){
  const entry=(S.journal||[]).find(x=>x.id===oldId);
  if(!entry){toast('Posted journal entry not found',true);return;}
  if(issuedTaxJournal(oldId)){toast('The number on an issued tax document or its journals cannot be changed.',true);return;}
  const proposed=prompt('Enter the new transaction number. It will be used in every linked register:',oldId);
  if(proposed===null)return;
  const newId=String(proposed).trim();
  if(!ERPAccess.validTransactionNumber(newId)){toast('Use 1–40 letters, digits, periods, underscores, slashes or hyphens.',true);return;}
  if(newId===oldId)return;
  if((S.journal||[]).some(x=>x.id===newId)||(S.jeDrafts||[]).some(x=>x.id===newId)){
    toast('This number is already in use',true);return;
  }
  if(!confirm(`Change transaction number from ${oldId} to ${newId}?\n\nThe existing posted entry will be renamed in place. Linked vendor bills, payments and receipts will display the updated references. No new journal entry will be created and accounting amounts will not change.`))return;
  try{
    atomicRun(()=>{
      const current=(S.journal||[]).find(x=>x.id===oldId);
      if(!current)throw new Error('Posted journal entry no longer exists');
      if((S.journal||[]).some(x=>x!==current&&x.id===newId)||(S.jeDrafts||[]).some(x=>x.id===newId))throw new Error('This number is already in use');
      const source=String(current.source||'');
      current.id=newId;
      const refKeys=new Set(['reversedBy','reversalOf','jeId','cogsJeId','journalId','journalEntryId','journalEntryNo','postedJournalId','postedJeId','sourceJournalId','linkedJournalId','receiptJeId','paymentJeId','billJeId','invoiceJeId','paymentNo','journalNo','journalRef','entryRef','ledgerRef','postingRef','journalEntryRef']);
      const seen=new Set();
      const walk=(obj)=>{
        if(!obj||typeof obj!=='object'||seen.has(obj))return;
        seen.add(obj);
        if(Array.isArray(obj)){obj.forEach(walk);return;}
        Object.keys(obj).forEach(k=>{
          const v=obj[k];
          if(refKeys.has(k)&&typeof v==='string'&&v===oldId)obj[k]=newId;
          else if(v&&typeof v==='object')walk(v);
        });
      };
      walk(S);
      syncLinkedDocumentNumber(newId,oldId,newId);
      auditLog('manual transaction number change',newId,`Changed ${source||'journal'} transaction number ${oldId} to ${newId}; linked document/payment references synchronized; journal lines unchanged`);
    });
    save();render();toast('Transaction number updated across linked records');
  }catch(err){toast(err.message||'Could not change transaction number',true);}
}
// Excel: every line of the entries the list shows (all pages, not only the current page)
function jeExport(){
  const H=['Date','Number','Journal','Partner','Reference','Line label','Account','Account name','Debit','Credit'];
  const rows=[];
  jeRows().forEach(e=>e.lines.forEach(l=>{const a=acc(l.account);
    rows.push([e.date,e.id,jrnName(jrnOf(e)),jePartnerName(e),e.memo||'',l.desc||'',l.account,a?a.name:'',Number(l.debit)||0,Number(l.credit)||0]);}));
  xlsDownload(`journal-entries-${today()}.xlsx`,'Journal entries',H,rows,[8,9]);
}

function vJE(){
  if(jeMode==='edit') return `<h2>${ERPText.markupLabel("Journal entries")}</h2>${jeEditorHtml()}`;
  const rows=jeRows();
  const pages=Math.max(1,Math.ceil(rows.length/JE_PAGE)); jePage=Math.min(Math.max(0,jePage),pages-1);
  const slice=rows.slice(jePage*JE_PAGE,(jePage+1)*JE_PAGE);
  const from=rows.length?jePage*JE_PAGE+1:0, to=jePage*JE_PAGE+slice.length;
  const body=slice.map(e=>{
    const total=r2(e.lines.reduce((s,l)=>s+l.debit,0));
    return `<tr style="cursor:pointer" onclick="jeOpen=jeOpen===${jsAttrString(e.id)}?'':${jsAttrString(e.id)};render()"><td>${e.date}</td><td>${esc(e.id)}</td><td>${esc(jePartnerName(e))}</td><td>${esc(e.memo)}</td><td>${esc(jrnName(jrnOf(e)))}</td><td class="n">${fmt(total)}</td><td>${e.status==='draft'?("<span class=\"pill\">"+ERPText.markupLabel("Draft")+"</span>"):("<span class=\"pill paid\">"+ERPText.markupLabel("Posted")+"</span>")}</td><td class="noprint" onclick="event.stopPropagation()">${e.status==='draft'?`<button class="ghost" onclick="jeEdit(${jsAttrString(e.id)})">${ERPText.markupLabel("Edit")}</button> <button class="ghost" onclick="jePostDraft(${jsAttrString(e.id)})">${ERPText.markupLabel("Post")}</button> <button class="ghost btn-del" onclick="deleteJE(${jsAttrString(e.id)})">${ERPText.markupLabel("Delete")}</button>`:`${e.source==='JE'?`<button class="ghost" onclick="jeEdit(${jsAttrString(e.id)})">${ERPText.markupLabel("Edit")}</button> <button class="ghost" onclick="jeResetToDraft(${jsAttrString(e.id)})">${ERPText.markupLabel("Reset to draft")}</button>`:''} ${issuedTaxJournal(e.id)?'':`<button class="ghost btn-del" onclick="deleteJE(${jsAttrString(e.id)})">${ERPText.markupLabel("Delete")}</button>`}`}</td></tr>`+
      (jeOpen===e.id?`<tr><td colspan="8">${jeDetail(e)}</td></tr>`:'');
  }).join('');
  const jOpts=`<option value="">All journals</option>${(S.journals||[]).map(j=>`<option value="${j.code}" ${j.code===jeFilter?'selected':''}>${esc(j.name)}</option>`).join('')}`;
  return `<div class="bar"><h2 style="margin:0">${ERPText.markupLabel("Journal Entries")}</h2><span style="flex:1"></span>
      <button type="button" onclick="newJournalEntry('')">${ERPText.markupLabel("New")}</button>
      <button type="button" class="ghost" onclick="importFromPage('bank')">${ERPText.markupLabel("Import bank and cash lines")}</button>
      <button type="button" class="ghost" onclick="importFromPage('journal')">${ERPText.markupLabel("Import journal entries")}</button></div>
    <div class="bar">
      <input type="search" placeholder="Search number, partner, reference, journal" value="${esc(jeQuery)}" onchange="jeQuery=this.value;jePage=0;render()" style="min-width:320px">
      <label>${ERPText.markupLabel("Journal")}<select onchange="jeFilter=this.value;jePage=0;render()">${jOpts}</select></label>
      <span class="pill">${ERPText.markupLabel("Posted")}</span>
      <span style="flex:1"></span>
      <span class="muted">${from}-${to} / ${rows.length}</span>
      <button class="ghost" onclick="jeExport()">${ERPText.markupLabel("Excel")}</button>
      <button class="ghost" ${jePage<=0?'disabled':''} onclick="jePage--;render()">‹</button>
      <button class="ghost" ${jePage+1>=pages?'disabled':''} onclick="jePage++;render()">›</button>
    </div>
    <div class="card"><table class="data"><tr><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Number")}</th><th>${ERPText.markupLabel("Partner")}</th><th>${ERPText.markupLabel("Reference")}</th><th>${ERPText.markupLabel("Journal")}</th><th class="n">${ERPText.markupLabel("Total")}</th><th>${ERPText.markupLabel("Status")}</th><th></th></tr>${body||'<tr><td colspan="8" class="muted">No journal entries yet.</td></tr>'}</table></div>`;
}
function vFA(){
  const t=today();
  const accOpts=['1100','1000','2000'].filter(c=>acc(c)&&acc(c).active!==false).map(c=>`<option value="${c}">${c} · ${esc(acc(c).name)}</option>`).join('');
  const canDispose=erpModuleWrite('accounting')&&erpModuleAction('accounting','post');
  const selected=S.assets.find(a=>a.id===draft.assetDisposal&&!a.disposal);
  const options=types=>'<option value="">'+ERPText.markupLabel("Select.")+'</option>'+
    S.coa.filter(a=>a.active!==false&&types.includes(a.type)&&a.code!=='1500').map(a=>`<option value="${esc(a.code)}">${esc(a.code)} · ${esc(a.name)}</option>`).join('');
  const disposalForm=selected&&canDispose?`<div class="card"><h3>${ERPText.markupLabel("Dispose asset")} · ${esc(selected.id)}</h3>
    <p class="muted">${ERPText.markupLabel("Enter the supporting document and proceeds excluding VAT. Use the applicable clearing account if disposal proceeds were already invoiced.")}</p>
    <form onsubmit="return submitAssetDisposal(event)"><input type="hidden" name="assetId" value="${esc(selected.id)}"><div class="grid">
    <label>${ERPText.markupLabel("Disposal date")}<input name="date" type="date" value="${t}" required></label>
    <label>${ERPText.markupLabel("Reference")}<input name="reference" required></label>
    <label>${ERPText.markupLabel("Proceeds excl. VAT")}<input type="number" min="0" step=".01" name="proceeds" value="0"></label>
    <label>${ERPText.markupLabel("Proceeds or clearing account")}<select name="proceedsAccount">${options(['asset'])}</select></label>
    <label>${ERPText.markupLabel("Gain or loss account")}<select name="resultAccount">${options(['revenue','expense'])}</select></label></div>
    <div class="actions"><button>${ERPText.markupLabel("Post disposal")}</button>
    <button type="button" class="ghost" onclick="openAssetDisposal('')">${ERPText.markupLabel("Cancel")}</button></div></form></div>`:'';
  const rows=S.assets.map(a=>{
    const monthly=r2((a.cost-a.salvage)/(a.life*12));
    return `<tr data-record-id="${esc(a.id)}"><td>${a.id}</td><td>${esc(a.name)}</td><td>${a.date}</td><td class="n">${fmt(a.cost)}</td><td class="n">${fmt(a.salvage)}</td>
      <td class="n">${a.life}</td><td class="n">${fmt(monthly)}</td><td class="n">${fmt(a.accum)}</td><td class="n">${fmt(a.disposal?0:r2(a.cost-a.accum))}</td>
      <td>${a.disposal?`<b>${ERPText.markupLabel("Disposed")}</b> ${esc(a.disposal.date)}<br>${esc(a.disposal.jeId)}`:canDispose?`<button type="button" class="ghost" data-id="${esc(a.id)}" onclick="openAssetDisposal(this.dataset.id)">${ERPText.markupLabel("Dispose asset")}</button>`:''}</td></tr>`;
  }).join('')||'<tr><td colspan="10" class="muted">No fleet assets yet</td></tr>';
  return `<h2>${ERPText.markupLabel("Fixed assets (rental fleet)")}</h2>
  <div class="card"><h3>${ERPText.markupLabel("Capitalise an asset")}</h3>
    <form onsubmit="return saveAsset(event)"><div class="grid">
      <label>${ERPText.markupLabel("Asset name")}<input name="name" required></label>
      <label>${ERPText.markupLabel("Acquisition date")}<input type="date" name="date" value="${t}" required></label>
      <label>${ERPText.markupLabel("Cost excl. VAT")}<input type="number" name="cost" step="0.01" min="0" required></label>
      <label>${ERPText.markupLabel("Salvage value")}<input type="number" name="salvage" step="0.01" min="0" value="0"></label>
      <label>${ERPText.markupLabel("Useful life (years)")}<input type="number" name="life" step="0.5" min="0.5" value="8" required></label>
      <label>${ERPText.markupLabel("Paid from")}<select name="payFrom">${accOpts}</select></label>
    </div><div class="actions"><button>${ERPText.markupLabel("Capitalise")}</button></div></form></div>
  <div class="card"><h3>${ERPText.markupLabel("Monthly depreciation run (straight-line)")}</h3>
    <form class="bar" onsubmit="return doDep(event)">
      <label>${ERPText.markupLabel("Month")}<input type="month" name="month" value="${t.slice(0,7)}" required></label><button>${ERPText.markupLabel("Run depreciation")}</button>
      <span class="muted">Each asset is depreciated once per month.</span>
    </form></div>
  ${disposalForm}<div class="card"><table><tr><th>${ERPText.markupLabel("ID")}</th><th>${ERPText.markupLabel("Asset")}</th><th>${ERPText.markupLabel("Acquired")}</th><th class="n">${ERPText.markupLabel("Cost")}</th><th class="n">${ERPText.markupLabel("Salvage")}</th>
    <th class="n">${ERPText.markupLabel("Life (yrs)")}</th><th class="n">${ERPText.markupLabel("Monthly")}</th><th class="n">${ERPText.markupLabel("Accumulated")}</th><th class="n">${ERPText.markupLabel("Net book value")}</th><th>${ERPText.markupLabel("Status")}</th></tr>${rows}</table></div>`;
}
function directoryDetails(fields){
  return `<dl class="directory-details">${fields.map(([label,value])=>`<div><dt>${esc(ERPText.text(label))}</dt><dd dir="auto">${esc(value??'')||'—'}</dd></div>`).join('')}</dl>`;
}
function directoryFilters(label){
  return `<div class="directory-filters">
    <label>${esc(ERPText.text("Search "+label))}<input type="search" data-directory-search oninput="filterDirectory(this)"></label>
    <label>${ERPText.markupLabel("Status")}<select data-directory-status onchange="filterDirectory(this)"><option value="">${ERPText.markupLabel("All")}</option><option value="active">${ERPText.markupLabel("Active")}</option><option value="inactive">${ERPText.markupLabel("Inactive")}</option></select></label>
  </div>`;
}
function filterDirectory(input){
  const section=input.closest('.directory-section');
  if(section.dataset.party)return partyApply(section,1);
  const query=section.querySelector('[data-directory-search]').value.trim().toLowerCase();
  const status=section.querySelector('[data-directory-status]').value;
  let visible=0;
  for(const card of section.querySelectorAll('.directory-record')){
    card.hidden=!!((status&&card.dataset.status!==status)||!card.textContent.toLowerCase().includes(query));
    if(!card.hidden)visible++;
  }
  section.querySelector('[data-directory-empty]').hidden=visible>0;
}
function openPartyForm(kind,id=''){
  if(!erpModuleWrite(kind==='cust'?'sales':'purchase'))return;
  draft['partyEdit_'+kind]=id;
  render();
  const form=document.getElementById('party-form-'+kind);
  form?.scrollIntoView({block:'nearest'});
  form?.elements.name.focus({preventScroll:true});
}
function closePartyForm(kind){
  delete draft['partyEdit_'+kind];
  render();
}
function manageParty(button,action){
  const {kind,id}=button.closest('.directory-record').dataset;
  if(!erpModuleWrite(kind==='cust'?'sales':'purchase'))return;
  const list=partyList(kind),p=list.find(item=>item.id===id);
  if(!p)return;
  if(action==='edit')return openPartyForm(kind,id);
  if(action==='delete'){
    if(ERPAccess.referencedPartyIds(S,[id]).has(id))return toast('This contact has linked records. Deactivate it to preserve the history.',true);
    if(!confirm(`Delete ${p.name}?`))return;
    list.splice(list.indexOf(p),1);
    if(draft['partyEdit_'+kind]===id)delete draft['partyEdit_'+kind];
  }else if(action==='toggle'){
    if(p.active!==false&&!confirm(ERPText.language==='ar'?`إيقاف ${p.name}؟ لا يمكن استخدامه في معاملات جديدة.`:`Deactivate ${p.name}? It cannot be used on new transactions until reactivated.`))return;
    p.active=p.active===false;
  }else return;
  const message=action==='delete'?'Contact deleted':p.active?'Contact reactivated':'Contact deactivated';
  auditLog('contact',id,message);
  save(); render(); toast(message);
}
// Additional fiscal profile fields are intentionally independent of printed
// commercial addresses. Existing company/client records keep their values.
function zatcaProfileFields(record={},seller=false){
 const z=record.zatcaProfile||{},ar=ERPText.language==='ar',L=(en,aa)=>ar?aa:en;
 const f=(key,en,aa,value=z[key]||'',extra='')=>`<label>${esc(L(en,aa))}<input name="zatca_${key}" value="${esc(value)}" ${extra}></label>`;
 const ids=seller?['CRN','MOM','MLS','700','SAG','OTH']:['TIN','CRN','MOM','MLS','700','SAG','NAT','GCC','IQA','PAS','OTH'];
 const scheme=z.idScheme||(record.crn?'CRN':'');
 return `<details class="card"><summary>${esc(L('Phase 2 fiscal information (ZATCA)','بيانات المرحلة الثانية للزكاة'))}</summary><p class="muted">${esc(L('Enter actual legal address and identification; incomplete information can be saved. VAT format is not official verification.','أدخل العنوان النظامي والمعرّف الفعلي. يمكن حفظ المعلومات الناقصة؛ صحة الصيغة ليست تحققًا رسميًا من التسجيل الضريبي.'))}</p><div class="grid">
 ${f('street','Street name','اسم الشارع',z.street||(seller?record.street:''),'maxlength="1000"')}
 ${f('building','Building number','رقم المبنى',z.building||'','maxlength="20" inputmode="numeric"')}
 ${f('district','District','الحي',z.district||'','maxlength="127"')}
 ${f('postal','Postal code','الرمز البريدي',z.postal||(seller?record.postal:''),'maxlength="20"')}
 ${f('additional','Additional number','الرقم الإضافي',z.additional||'','maxlength="30"')}
 ${f('region','Region','المنطقة',z.region||'','maxlength="127"')}
 ${f('country','Country (ISO two-letter code)','الدولة (رمز ISO من حرفين)',z.country||'','maxlength="2" placeholder="SA" dir="ltr"')}
 <label>${esc(L('Identification scheme','نوع المعرّف'))}<select name="zatca_idScheme"><option value="">${esc(L('Not specified','غير محدد'))}</option>${ids.map(x=>`<option ${scheme===x?'selected':''} value="${x}">${x}</option>`).join('')}</select></label>
 ${f('idNumber','Identification number','رقم المعرّف',z.idNumber||(scheme==='CRN'?record.crn:''),'maxlength="100"')}
 ${seller?'':`<label>${esc(L('VAT registration status','حالة التسجيل الضريبي'))}<select name="zatca_vatRegistered"><option value="">${esc(L('Not specified','غير محدد'))}</option><option value="yes" ${z.vatRegistered==='yes'?'selected':''}>${esc(L('Registered','مسجل'))}</option><option value="no" ${z.vatRegistered==='no'?'selected':''}>${esc(L('Not registered','غير مسجل'))}</option></select></label>`}
 </div></details>`;
}
function zatcaDraftFields(existing={}){
 const ar=ERPText.language==='ar',L=(en,aa)=>ar?aa:en;
 return `<details class="card"><summary>${esc(L('Phase 2 draft validation','فحص المسودة للمرحلة الثانية'))}</summary><p class="muted">${esc(L('Save these actual supply details on the draft to check it. This does not activate ZATCA transmission or change the existing issuance workflow.','احفظ بيانات التوريد الفعلية في المسودة لفحصها. لا يُفعّل هذا الإرسال إلى الهيئة ولا يغيّر مسار الإصدار الحالي.'))}</p><div class="grid">
 <label>${esc(L('Transaction type','نوع المعاملة'))}<select name="zatca_transaction"><option value="">${esc(L('Select type','حدد النوع'))}</option>${[['standard','Standard B2B','قياسية بين منشآت'],['export','Standard export','قياسية تصدير'],['simplified','Simplified (outside this scope)','مبسطة (خارج هذا النطاق)']].map(([v,en,aa])=>`<option value="${v}" ${existing.transaction===v?'selected':''}>${esc(L(en,aa))}</option>`).join('')}</select></label>
 <label>${esc(L('Actual supply date','تاريخ التوريد الفعلي'))}<input type="date" name="zatca_supplyDate" value="${esc(existing.supplyDate||'')}"></label>
 <label>${esc(L('End of supply period (if applicable)','نهاية فترة التوريد (إن وجدت)'))}<input type="date" name="zatca_supplyEndDate" value="${esc(existing.supplyEndDate||'')}"></label>
 </div></details>`;
}
function zatcaDraftFromForm(fields,previous={}){
 const out={...previous};let present=false;
 for(const k of ['transaction','supplyDate','supplyEndDate'])if(Object.hasOwn(fields,'zatca_'+k)){out[k]=String(fields['zatca_'+k]||'');present=true;}
 return present?out:undefined;
}
function zatcaDraftFill(form,record){for(const k of ['transaction','supplyDate','supplyEndDate'])if(form.elements['zatca_'+k])form.elements['zatca_'+k].value=record.zatcaDraft?.[k]||'';}
function zatcaDraftButton(kind,id){
 if(!window.ERPCloud?.active||!ERPAccess.can(ERPCloud.state.user,'sales'))return '';
 return `<button type="button" class="ghost" data-zatca-kind="${esc(kind)}" data-zatca-id="${esc(id)}" onclick="zatcaCheckSavedDraft(this)">${ERPText.language==='ar'?'فحص زاتكا':'ZATCA check'}</button>`;
}
async function zatcaCheckSavedDraft(button){
 if(button.disabled)return;const ar=ERPText.language==='ar',L=(en,aa)=>ar?aa:en;
 button.disabled=true;let dlg;
 try{
  // The saved server revision is authoritative. A pending local edit must
  // be saved before performing this diagnostic; do not validate stale data.
  if(ERPCloud.state.pending||ERPCloud.state.sending)throw Error(L('Wait for the draft to finish saving, then retry.','انتظر اكتمال حفظ المسودة ثم أعد الفحص.'));
  const response=await fetch('/api/zatca/preflight/'+encodeURIComponent(button.dataset.zatcaKind)+'/'+encodeURIComponent(button.dataset.zatcaId),{credentials:'same-origin',cache:'no-store',headers:{'X-ERP':'1'}});
  if(!response.ok)throw Error(L('Unable to validate the saved draft. Check access and save status.','تعذر فحص المسودة المحفوظة. تحقق من الصلاحية وحالة الحفظ.'));
  const result=await response.json();if(result.transmissionEnabled!==false||!Array.isArray(result.errors))throw Error(L('Unexpected fiscal diagnostic response','استجابة فحص غير متوقعة'));
  dlg=document.createElement('dialog');dlg.className='card';dlg.setAttribute('aria-label',L('ZATCA draft validation','فحص مسودة زاتكا'));
  const h=document.createElement('h3');h.textContent=L('ZATCA draft validation','فحص مسودة زاتكا');dlg.append(h);
  const p=document.createElement('p');p.textContent=result.status==='LOCAL_PREFLIGHT_PASS_NOT_CLEARANCE'?L('Local data and totals passed. This is NOT clearance or official validation.','اجتازت البيانات والمبالغ الفحص المحلي؛ هذه ليست موافقة أو تحققًا رسميًا من الهيئة.'):result.status==='NOT_APPLICABLE_SIMPLIFIED'?L('Simplified invoices are outside the current B2B scope.','الفواتير المبسطة خارج نطاق الربط الحالي بين المنشآت.'):L('Correct the following fields before Phase 2 issuance. Transmission is disabled.','صحح الحقول التالية قبل الإصدار في المرحلة الثانية. الإرسال معطل.');dlg.append(p);
  const schema=document.createElement('p');schema.className='muted';schema.textContent=result.structuralValidation==='PASS'?L('Local OASIS UBL 2.1 schema and C14N hash check: passed. ZATCA SDK not verified.','نجح فحص مخطط UBL 2.1 وبصمة C14N محليًا؛ لم يتحقق SDK الخاص بالهيئة.'):result.structuralValidation==='FAIL'?L('Local XML validation failed.','فشل التحقق المحلي من XML.'):L('Local XML schema has not yet been verified.','لم يُتحقق بعد من مخطط XML المحلي.');dlg.append(schema);
  const rev=document.createElement('p');rev.className='muted';rev.textContent=L('Validated saved revision: ','تم فحص النسخة المحفوظة: ')+result.revision;dlg.append(rev);
  if(result.calculation){const total=document.createElement('p');total.textContent=L('Fiscal subtotal / VAT / total (SAR): ','الإجمالي قبل الضريبة / الضريبة / الإجمالي (ريال): ')+[result.calculation.net,result.calculation.vat,result.calculation.total].join(' / ');dlg.append(total);}
  if(result.accountingValidation&&result.accountingValidation.status!=='NOT_APPLICABLE'){
   const a=result.accountingValidation,n=document.createElement('p'),reason={
    ERP_ACCOUNT:L('Review active revenue, receivable and VAT accounts.','راجع حسابات الإيرادات والذمم والضريبة وتأكد من تفعيلها وتصنيفها.'),
    ERP_PRODUCT:L('Review the product record.','راجع بيانات الصنف.'),
    ERP_PERIOD_LOCK:L('Accounting period is locked.','الفترة المحاسبية مقفلة.'),
    ERP_ACCOUNTING_DATE:L('Review the accounting date and fiscal year.','راجع التاريخ المحاسبي والسنة المالية.'),
    ERP_RETENTION:L('Review retention percentage.','راجع نسبة المحتجزات.')
   };
   n.textContent=a.status==='LOCAL_JOURNAL_CANDIDATE_MATCH'?L('Local journal candidate balances to the fiscal totals; not posted.','مسودة القيد المحلي متوازنة مع إجمالي الفاتورة؛ لم تُرحّل.')+(a.stockAccountingRequired?' '+L('Stock and cost-of-sales validation is still required.','يتبقى التحقق من المخزون وتكلفة المبيعات.'):''):L('Accounting candidate needs review: ','مسودة القيد تحتاج مراجعة: ')+(reason[a.rule]||L('Review the invoice and ledger mapping.','راجع الفاتورة وربط الحسابات.'));
   dlg.append(n);
  }
  if(result.fulfillmentValidation&&['LOCAL_FULFILLMENT_CANDIDATE','LOCAL_FULFILLMENT_FAILED'].includes(result.fulfillmentValidation.status)){
   const f=result.fulfillmentValidation,n=document.createElement('p');
   n.textContent=f.status==='LOCAL_FULFILLMENT_CANDIDATE'?L('Order fulfillment checked locally; quantities are not reserved.','تم فحص تنفيذ أمر البيع محليًا؛ لم تُحجز الكميات.')+(f.newStockIssueRequired?' '+L('New stock issue still needs validation.','يتبقى التحقق من صرف المخزون.'):f.existingDeliveryCostCalculated?' '+L('Existing physical delivery cost is reconciled locally.','تمت مطابقة تكلفة التسليم الفعلي محليًا.'):''):L('Review order quantities, confirmed deliveries or timesheets, and stock evidence.','راجع كميات الأمر وأذونات التسليم أو كشوف الساعات المعتمدة ودليل المخزون.');
   dlg.append(n);
  }
  const issues=document.createElement('ul');for(const e of result.errors){const li=document.createElement('li');li.textContent=(ar?e.ar:e.en)+' ('+e.rule+')';issues.append(li);}if(result.errors.length)dlg.append(issues);
  const close=document.createElement('button');close.type='button';close.textContent=L('Close','إغلاق');close.addEventListener('click',()=>dlg.close());dlg.append(close);dlg.addEventListener('close',()=>dlg.remove(),{once:true});document.body.append(dlg);dlg.showModal();
 }catch(e){dlg?.remove();toast(e.message,true);}finally{button.disabled=false;}
}
function partyForm(kind,p={},title){
  return `<form id="party-form-${kind}" class="card directory-form" onsubmit="return saveParty(event,'${kind}')">
    <h4>${esc(ERPText.text(title))}</h4><input type="hidden" name="partyId" value="${esc(p.id)}">
    <div class="grid">
      <label>${ERPText.markupLabel("Name (EN)")}<input name="name" value="${esc(p.name)}" required></label>
      <label>${ERPText.markupLabel("Name (AR)")}<input name="nameAr" dir="rtl" value="${esc(p.nameAr)}"></label>
      <label>${ERPText.markupLabel("Commercial registration (CR)")}<input name="crn" maxlength="32" dir="ltr" value="${esc(p.crn)}"></label>
      <label>${ERPText.markupLabel("Unified number")}<input name="unifiedNo" maxlength="32" dir="ltr" value="${esc(p.unifiedNo)}"></label>
      <label>${ERPText.markupLabel("VAT number (optional)")}<input name="vatNo" inputmode="numeric" maxlength="15" value="${esc(p.vatNo)}"></label>
      <label>${ERPText.markupLabel("City")}<input name="city" dir="auto" value="${esc(p.city)}"></label>
      <label>${ERPText.markupLabel("Payment terms (days)")}<input name="terms" type="number" value="${esc(p.terms??30)}" min="0"></label>
      <label>${ERPText.markupLabel("Attention (contact person)")}<input name="attention" dir="auto" value="${esc(p.attention)}"></label>
      ${kind==='cust'?`<label>${ERPText.markupLabel("Credit limit (SAR, 0 = no limit)")}<input name="creditLimit" ${window.ERPCloud?.active&&!erpModuleAction("sales","approve")?"readonly":""} type="number" min="0" step="0.01" value="${esc(p.creditLimit??0)}"></label>`:''}
      <label class="directory-wide">${ERPText.markupLabel("Address")}<textarea name="address" rows="2" dir="auto">${esc(p.address)}</textarea></label>
    </div>
    ${kind==='cust'?zatcaProfileFields(p):''}
    <div class="actions"><button>${p.id?ERPText.text("Save changes"):ERPText.text("Add")}</button><button type="button" class="ghost" onclick="closePartyForm('${kind}')">${ERPText.markupLabel("Cancel")}</button></div>
  </form>`;
}
function vRep(){
  const R=rep, asOf=R.to||today(), f=R.from||null, to=R.to||null;
  let body='';
  if(R.type==='tb') body=rTB(f,to);
  else if(R.type==='is') body=rIS(f,to);
  else if(R.type==='bs') body=rBS(asOf);
  else if(R.type==='ar') body=rAging(true,asOf);
  else if(R.type==='ap') body=rAging(false,asOf);
  else if(R.type==='vat') body=rVAT(f,to);
  else if(R.type==='gl') body=rGL(R.acc,f,to);
  else if(R.type==='util') body=rUtil(f||S.fyStart,to||today());
  const types=[['tb','Trial balance'],['is','Profit and loss'],['bs','Balance sheet'],['ar','Receivables aging'],
               ['ap','Payables aging'],['vat','VAT return (ZATCA boxes)'],['gl','General ledger'],['util','Equipment utilisation']];
  const sel=types.map(([k,l])=>`<option value="${k}" ${k===R.type?'selected':''}>${l}</option>`).join('');
  const accOpts=S.coa.map(a=>`<option value="${a.code}" ${a.code===R.acc?'selected':''}>${a.code} · ${esc(a.name)}</option>`).join('');
  const point=['bs','ar','ap'].includes(R.type);
  return `<h2>${ERPText.markupLabel("Reports")}</h2>
  <form class="bar noprint" onchange="repChange(this)">
    <label>${ERPText.markupLabel("Report")}<select name="type">${sel}</select></label>
    <label>${ERPText.markupLabel("From")}<input type="date" name="from" value="${R.from}" ${point?'disabled':''}></label>
    <label>${point?ERPText.text("As of"):ERPText.text("To")}<input type="date" name="to" value="${R.to}"></label>
    <label>${ERPText.markupLabel("Account (ledger)")}<select name="acc">${accOpts}</select></label>
    <button type="button" class="ghost" onclick="window.print()">${ERPText.markupLabel("Print")}</button>
  </form>
  <p class="muted">${point?'As of '+asOf:'Period '+(f||'beginning')+' to '+(to||'today')}</p>
  <div class="card">${body}</div>`;
}
function vCOA(){
  const all=sums(null,today());
  const rows=S.coa.map(a=>`<tr><td>${a.code}</td><td>${esc(a.name)}</td><td>${TYPES[a.type]}</td><td class="n">${fmt(balOf(all,a.code))}</td></tr>`).join('');
  const opts=Object.entries(TYPES).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');
  return `<h2>${ERPText.markupLabel("Chart of accounts")}</h2>
  <div class="card"><h3>${ERPText.markupLabel("Add account")}</h3>
    <form class="grid" onsubmit="return saveAcc(event)">
      <label>${ERPText.markupLabel("Code (4–6 digits)")}<input name="code" required pattern="\\d{4,6}"></label>
      <label>${ERPText.markupLabel("Name")}<input name="name" required></label>
      <label>${ERPText.markupLabel("Type")}<select name="type">${opts}</select></label><button>${ERPText.markupLabel("Add account")}</button>
    </form></div>
  <div class="card"><table><tr><th>${ERPText.markupLabel("Code")}</th><th>${ERPText.markupLabel("Account")}</th><th>${ERPText.markupLabel("Type")}</th><th class="n">${ERPText.markupLabel("Balance (today)")}</th></tr>${rows}</table></div>`;
}
function taxCard(){
  const pct=Math.round(vatRate()*10000)/100;
  return `<div class="card" id="sec-vat"><h3>${ERPText.markupLabel("Taxes")}</h3>
    <form onsubmit="return saveTaxRate(event)"><div class="grid">
      <label>${ERPText.markupLabel("Standard VAT rate (%)")}<input name="vatRate" type="number" min="0" max="100" step="0.01" value="${pct}"></label>
    </div><div class="actions"><button>${ERPText.markupLabel("Save VAT rate")}</button></div>
    <p class="muted">Applied to category S (standard rated) in new invoices, bills and product lines.</p></form></div>`;
}
function saveTaxRate(e){
  e.preventDefault();
  try{
    const n=Number(new FormData(e.target).get('vatRate'));
    if(!(n>=0&&n<=100)) throw new Error('VAT rate must be between 0 and 100');
    S.settings={...S.settings,vatRate:n}; save(); render(); toast('VAT rate saved');
  }catch(err){toast(err.message,true);}
  return false;
}
function vSet(){
  const c=S.company, bk={...BANK_DEFAULT,...(c.bank||{})};
  const f=(n,l,v='',extra='')=>`<label>${l}<input name="${n}" value="${esc(v)}" ${extra}></label>`;
  return `<h2>${ERPText.markupLabel("Company &amp; data")}</h2>
  ${window.ERPCloud?.active&&ERPCloud.state.user?.role==='admin'?("<div class=\"card\"><h3>"+ERPText.markupLabel("Users &amp; permissions")+"</h3><p class=\"muted\">Manage user accounts, access rights, security audit, backups and accounting integrity from Settings.</p><div class=\"actions\"><button type=\"button\" onclick=\"openSecuritySettings()\">"+ERPText.markupLabel("Open user administration")+"</button></div></div>"):''}
  ${zatcaReadinessCard()}
  ${ledgerMappingPanel()}
  <div class="card"><h3>${ERPText.markupLabel("Company profile (printed on every invoice)")}</h3>
    <p class="muted">Enter details exactly as on the Commercial Registration (CR) and VAT certificate. Invoices cannot be issued until the profile is complete.</p>
    <form onsubmit="return saveCompany(event)"><div class="grid">
      ${f('nameEn','Legal name (English)',c.nameEn)}
      ${f('nameAr','Legal name (Arabic) – required',c.nameAr)}
      ${f('crn','CR number',c.crn)}
      ${f('vatNo','VAT number (15 digits)',c.vatNo,'maxlength="15"')}
      ${f('street','Street / building',c.street)}
      ${f('city','City',c.city)}
      ${f('postal','Postal code',c.postal)}
      ${f('phone','Phone',c.phone)}
      ${f('bankAccName','Bank account name (printed on invoices)',bk.accName)}
      ${f('bankAccNo','Bank account number',bk.accNo)}
      ${f('bankName','Bank name',bk.bank)}
      ${f('bankIban','IBAN',bk.iban,'maxlength="34"')}
      ${[2,3].map(n=>{const b=(c.banks||[])[n-2]||{},ar=document.documentElement?.lang==='ar',l=(en,a)=>ar?`البنك ${n}: ${a}`:`Bank ${n}: ${en}`;return f('bankAccName'+n,l('account name','اسم الحساب'),b.accName)+f('bankAccNo'+n,l('account number','رقم الحساب'),b.accNo)+f('bankName'+n,l('bank name','اسم البنك'),b.bank)+f('bankIban'+n,l('IBAN','رقم الآيبان'),b.iban,'maxlength="34"');}).join('')}
      <label>${document.documentElement?.lang==='ar'?'الحساب الافتراضي للفواتير':'Default bank for invoices'}<select name="defaultBank">${[1,2,3].map(n=>`<option value="${n}"${String(c.defaultBank||'1')===String(n)?' selected':''}>${document.documentElement?.lang==='ar'?'بنك':'Bank'} ${n}</option>`).join('')}</select></label>
      <label>${ERPText.markupLabel("Fiscal year start (Gregorian)")}<input type="date" name="fyStart" value="${S.fyStart}" ${erpModuleWrite('accounting')?'':'disabled'}></label>
      <label>${ERPText.markupLabel("Fiscal year end (Gregorian)")}<input type="date" name="fyEnd" value="${S.fyEnd||''}" ${erpModuleWrite('accounting')?'':'disabled'}></label>
    </div>${zatcaProfileFields(c,true)}<div class="actions"><button>${ERPText.markupLabel("Save profile")}</button></div></form></div>
  ${letterheadCard()}
  ${lockCard()}
  ${taxCard()}
  ${companyApprovalSettingsCard()}
  ${workspaceSettingsCard()}
  ${window.ERPCloud?.state?.user?.role==='admin'?'<div class="card"><button type="button" onclick="openRequests(true)">'+(document.documentElement?.lang==='ar'?'مدقق الدفع وتوجيه الطلبات':'Payment checker & request routing')+'</button></div>':''}
  ${companyArchiveCard()}`;
}
// A read-only status card: no claim of official integration and no activation control.
function zatcaReadinessCard(){
 if(!window.ERPCloud?.active||ERPCloud.state.user?.role!=='admin')return '';
 const ar=document.documentElement?.lang==='ar';
 return `<div class="card"><h3>${ar?'الفوترة الإلكترونية – هيئة الزكاة والضريبة والجمارك':'ZATCA E-Invoicing'}</h3><p class="muted">${ar?'المرحلة الثانية: التحقق من الجاهزية الفنية فقط. الإرسال إلى الهيئة والإصدار الإنتاجي معطلان.':'Phase 2: technical readiness diagnostics only. ZATCA transmission and production issuance are disabled.'}</p><div class="actions"><button type="button" onclick="loadZatcaReadiness(this)">${ar?'فحص الجاهزية':'Check readiness'}</button></div><div data-zatca-readiness aria-live="polite"></div>${zatcaOnboardingCheckForm(ar)}${zatcaHistoryPanel(ar)}</div>`;
}
function zatcaStoredCertificateLabels(ar){
 const L=(en,aa)=>ar?aa:en;
 return {INVALID_DATES:L('Invalid stored dates','تواريخ محفوظة غير صالحة'),NOT_YET_VALID:L('Stored start date in future','تاريخ بدء محفوظ مستقبلي'),EXPIRED:L('Stored expiry passed','انقضى تاريخ الانتهاء المحفوظ'),EXPIRING_WITHIN_30_DAYS:L('Stored expiry within 30 days','تاريخ الانتهاء المحفوظ خلال 30 يومًا'),WITHIN_STORED_DATES:L('Within stored dates — not verified','ضمن التواريخ المحفوظة – دون تحقق')};
}
function zatcaHistoryPanel(ar){
 const L=(en,aa)=>ar?aa:en;
 return `<details class="card"><summary>${L('Fiscal history and diagnostics','سجل المستندات والتشخيص')}</summary><p class="muted">${L('Local records are not ZATCA approvals. Customer delivery and transmission are disabled.','السجلات المحلية ليست اعتمادًا من الهيئة. التسليم للعملاء والإرسال معطلان.')}</p>
 <div class="grid"><label>${L('Environment','البيئة')}<select data-zatca-history-env onchange="zatcaClearHistory(this)"><option value="sandbox">${L('Developer sandbox','بيئة المطور')}</option><option value="simulation">${L('Simulation','المحاكاة')}</option><option value="production">${L('Production','الإنتاج')}</option></select></label>
 <label>${L('Status','الحالة')}<select data-zatca-history-status onchange="zatcaClearHistory(this)"><option value="ALL">${L('All','الكل')}</option><option value="READY_FOR_CLEARANCE">${L('Ready — local','جاهز محليًا')}</option><option value="PENDING_CLEARANCE">${L('Pending — local','بانتظار المعالجة محليًا')}</option><option value="SUBMITTING">${L('Submitting — local','جارٍ المعالجة محليًا')}</option><option value="CLEARED">${L('Cleared — local test only','معتمد في الاختبار المحلي فقط')}</option><option value="REJECTED">${L('Rejected — local','مرفوض محليًا')}</option><option value="CLEARANCE_UNKNOWN">${L('Unknown — local','غير مؤكد محليًا')}</option><option value="RETRY_PENDING">${L('Retry pending — local','بانتظار إعادة المحاولة محليًا')}</option><option value="OFFICIAL_FALLBACK_PENDING">${L('Fallback pending — local','مسار الاستثناء قيد الانتظار محليًا')}</option><option value="REPORTED_UNDER_OFFICIAL_FALLBACK">${L('Reported — local test only','مبلّغ في الاختبار المحلي فقط')}</option></select></label></div>
 <div class="actions"><button type="button" onclick="zatcaFetchHistory(this,1)">${L('View fiscal history','عرض سجل الفوترة')}</button></div><div data-zatca-history-output aria-live="polite"></div></details>`;
}
function zatcaClearHistory(select){
 const output=select.closest('details')?.querySelector('[data-zatca-history-output]');
 if(output)output.textContent=document.documentElement?.lang==='ar'?'تغيرت الفلاتر؛ أعد التحميل.':'Filters changed; load again.';
}
async function zatcaFetchHistory(button,page,auditPage=1,certificatePage=1){
 const panel=button.closest('details'),out=panel?.querySelector('[data-zatca-history-output]'),ar=document.documentElement?.lang==='ar',L=(en,aa)=>ar?aa:en;
 if(!out||button.disabled||panel.dataset.zatcaHistoryLoading==='1')return;const env=panel.querySelector('[data-zatca-history-env]').value,status=panel.querySelector('[data-zatca-history-status]').value;
 panel.dataset.zatcaHistoryLoading='1';button.disabled=true;out.textContent=L('Reading fiscal history…','جارٍ قراءة السجل…');
 try{
  const response=await fetch('/api/zatca/history?'+new URLSearchParams({environment:env,status,page:String(page),auditPage:String(auditPage),certificatePage:String(certificatePage)}),{credentials:'same-origin',headers:{'X-ERP':'1'},cache:'no-store'});
  if(!response.ok)throw Error('History unavailable');
  const r=await response.json();if(r.environment!==env||r.status!==status||r.page!==page||r.auditPage!==auditPage||r.certificatePage!==certificatePage||r.pageSize!==25||![r.count,r.auditCount,r.certificateCount].every(n=>Number.isSafeInteger(n)&&n>=0)||!Array.isArray(r.summary)||r.transmissionEnabled!==false||r.officialClearanceVerified!==false||r.customerDeliveryEnabled!==false||!Array.isArray(r.documents)||!Array.isArray(r.audits)||!Array.isArray(r.certificates))throw Error('Unexpected fiscal history response');
  if(panel.querySelector('[data-zatca-history-env]').value!==env||panel.querySelector('[data-zatca-history-status]').value!==status){out.textContent=L('Filters changed; load again.','تغيرت الفلاتر؛ أعد التحميل.');return;}
  out.textContent='';
  const label={READY_FOR_CLEARANCE:L('Ready','جاهز'),PENDING_CLEARANCE:L('Pending','قيد الانتظار'),SUBMITTING:L('Submitting','جارٍ الإرسال'),CLEARED:L('Cleared — synthetic test only','معتمد في الاختبار فقط'),REJECTED:L('Rejected','مرفوض'),RETRY_PENDING:L('Retry pending','بانتظار إعادة المحاولة'),CLEARANCE_UNKNOWN:L('Unknown','غير مؤكد'),OFFICIAL_FALLBACK_PENDING:L('Fallback pending','مسار الاستثناء قيد الانتظار'),REPORTED_UNDER_OFFICIAL_FALLBACK:L('Reported — local test','مبلّغ في الاختبار المحلي')};
  const info=document.createElement('p');info.textContent=L('Local records: ','السجلات المحلية: ')+r.count+' | '+L('Customer delivery disabled.','التسليم للعملاء معطل.');out.append(info);
  function table(title,headers,rows){
   const h=document.createElement('h4');h.textContent=title;out.append(h);
   if(!rows.length){const p=document.createElement('p');p.textContent=L('No records','لا توجد سجلات');out.append(p);return;}
   const t=document.createElement('table');t.className='data';const head=t.createTHead().insertRow();for(const title of headers){const th=document.createElement('th');th.textContent=title;head.append(th);}const body=t.createTBody();
   for(const values of rows){const tr=body.insertRow();for(const value of values)tr.insertCell().textContent=String(value??'—');}out.append(t);
  }
  const totals=document.createElement('p');totals.textContent=L('Status totals: ','إجماليات الحالات: ')+r.summary.map(x=>(label[x.status]||L('Unknown','غير معروف'))+': '+x.n).join(' | ');out.append(totals);
  function paging(section,current,total){
   const pages=Math.max(1,Math.ceil(total/r.pageSize)),controls=document.createElement('div');controls.className='actions';
   const n=document.createElement('span');n.textContent=L('Page ','الصفحة ')+current+' / '+pages+' · '+total+' '+L('records','سجل');controls.append(n);
   for(const [target,title] of [[current-1,L('Previous','السابق')],[current+1,L('Next','التالي')]]){
    const b=document.createElement('button');b.type='button';b.textContent=title;b.dataset.zatcaHistoryPage=section;b.disabled=target<1||target>pages;
    b.addEventListener('click',()=>zatcaFetchHistory(b,section==='documents'?target:page,section==='audit'?target:auditPage,section==='certificates'?target:certificatePage));controls.append(b);
   }out.append(controls);
  }
  table(L('Local documents','المستندات المحلية'),[L('Number','الرقم'),L('Type','النوع'),L('Unit','الوحدة'),L('Local status','الحالة المحلية'),L('Attempts','المحاولات'),L('Accounting','المحاسبة'),L('Artifact','المرفق')],
   r.documents.map(d=>[d.number,d.type,d.unitId,label[d.status]||L('Unknown','غير معروف'),d.attempts,d.accountingState,d.artifactState]));
  paging('documents',page,r.count);
  const certificateLabels=zatcaStoredCertificateLabels(ar);
  if(r.certificates.some(c=>c.officialCsidVerified!==false||!Object.hasOwn(certificateLabels,c.storedDateWindow)))throw Error('Unexpected certificate history status');
  table(L('Certificate metadata — no official verification','بيانات الشهادات — دون تحقق رسمي'),[L('Unit','الوحدة'),L('Kind','النوع'),L('Expiry','الانتهاء'),L('Local status','الحالة المحلية'),L('Stored date window only','فترة التواريخ المحفوظة فقط')],r.certificates.map(c=>[c.unitId,c.kind,c.notAfter,c.status,certificateLabels[c.storedDateWindow]]));
  paging('certificates',certificatePage,r.certificateCount);
  table(L('Local audit events','أحداث التدقيق المحلية'),[L('Action','الإجراء'),L('Actor','المستخدم'),L('Time','الوقت'),L('Unit','الوحدة')],r.audits.map(a=>[a.action,a.actor,a.at,a.unitId]));
  paging('audit',auditPage,r.auditCount);
 }catch(_){out.textContent=L('History could not be read. No official status confirmed.','تعذر قراءة السجل. لا يوجد تأكيد رسمي.');}finally{button.disabled=false;delete panel.dataset.zatcaHistoryLoading;}

}
function zatcaOnboardingCheckForm(ar){
 const L=(en,aa)=>ar?aa:en,field=(name,en,aa)=>`<label>${L(en,aa)}<input name="${name}" maxlength="1000" required dir="auto"></label>`;
 return `<details class="card"><summary>${L('Onboarding — local company profile and EGS unit','التهيئة — بيانات المنشأة ووحدة الفوترة المحلية')}</summary><p class="muted">${L('Validate and optionally save an internal sandbox/simulation EGS profile. It is NOT a ZATCA registration. No key, OTP, certificate or external transmission. Company name, VAT number and country come from the saved profile.','فحص البيانات وحفظ ملف وحدة داخلي اختياري لبيئة المطور أو المحاكاة. ليس تسجيلًا لدى الهيئة. لا يتم إنشاء مفتاح أو طلب رمز أو شهادة أو إرسال خارجي. تُقرأ بيانات المنشأة من الملف المحفوظ.')}</p><ol class="muted"><li>${L('Validate saved company and buyer/seller details','فحص بيانات المنشأة والبائع والمشتري')}</li><li>${L('Save sandbox or simulation unit profile locally','حفظ ملف الوحدة محليًا في المطور أو المحاكاة')}</li><li>${L('Protected key and official CSR — blocked pending verified SDK and provider','المفتاح المحمي وطلب الشهادة الرسمي — بانتظار التحقق من الأداة ومزود المفاتيح')}</li><li>${L('OTP, Compliance CSID and compliance tests — disabled','رمز التحقق وشهادة الامتثال واختباراتها — معطلة')}</li><li>${L('Production CSID, certificate renewal and activation — disabled','شهادة الإنتاج وتجديدها والتفعيل — معطلة')}</li></ol><form data-zatca-onboarding onsubmit="return zatcaValidateOnboarding(event)"><div class="grid">
 <label>${L('Environment','البيئة')}<select name="environment"><option value="sandbox">${L('Developer sandbox','بيئة المطور')}</option><option value="simulation">${L('Simulation','المحاكاة')}</option><option value="production">${L('Production — validation only','الإنتاج — فحص فقط')}</option></select></label>
 ${field('commonName','Unique EGS name','اسم الوحدة الفريد')}${field('manufacturer','Solution manufacturer','مصنع أو مطور النظام')}${field('model','Solution model/version','طراز أو إصدار النظام')}${field('serial','Manufacturer serial','الرقم التسلسلي للوحدة')}${field('organizationalUnit','Branch or group-member TIN','الفرع أو الرقم الضريبي لعضو المجموعة')}${field('location','Actual branch location','الموقع الفعلي للفرع')}${field('industry','Industry or sector','القطاع أو النشاط')}
 </div><div class="actions"><button type="submit" value="validate">${L('Validate onboarding inputs','فحص بيانات التهيئة')}</button><button type="submit" value="saveLocal" class="ghost">${L('Save local EGS profile (not ZATCA registration)','حفظ ملف الوحدة المحلي (ليس تسجيلًا لدى الهيئة)')}</button></div><div aria-live="polite" data-zatca-onboarding-result></div></form></details>`;
}
async function zatcaValidateOnboarding(event){
 event.preventDefault();const form=event.currentTarget,button=event.submitter||form.querySelector('button[type=submit]'),out=form.querySelector('[data-zatca-onboarding-result]'),ar=document.documentElement?.lang==='ar',saving=button.value==='saveLocal',buttons=[...form.querySelectorAll('button[type=submit]')];
 if(button.disabled)return false;buttons.forEach(b=>b.disabled=true);out.textContent=ar?'جارٍ الفحص…':'Validating…';
 try{
  if(ERPCloud.state.pending||ERPCloud.state.sending)throw Error('Unsaved profile');
  const payload=Object.fromEntries(new FormData(form));if(saving)payload.baseRev=ERPCloud.state.rev;
  if(saving&&payload.environment==='production')throw Error('Production onboarding is disabled');
  const response=await fetch('/api/zatca/onboarding/'+(saving?'profile':'validate'),{method:'POST',credentials:'same-origin',headers:{'X-ERP':'1','Content-Type':'application/json'},body:JSON.stringify(payload)});
  const r=await response.json();if(!response.ok)throw Error(r.error||'Request failed');if(r.transmissionEnabled!==false||r.officialOnboardingVerified!==false||!Array.isArray(r.errors))throw Error('Unexpected diagnostic');
  if(r.status==='LOCAL_PROFILE_SAVED_NOT_ONBOARDED'){out.textContent=(ar?'تم حفظ ملف الوحدة محليًا؛ لم تسجل لدى الهيئة: ':'Local unit profile saved; NOT registered with ZATCA: ')+r.unitId;return false;}
  out.textContent=r.status==='LOCAL_PROFILE_VALID_NOT_ONBOARDED'?(ar?'نجح فحص البيانات محليًا؛ لم تتم التهيئة لدى الهيئة.':'Local inputs passed; NOT onboarded with ZATCA.'):(ar?'صحح البيانات التالية:':'Correct the following inputs:');
  if(r.errors.length){const ul=document.createElement('ul');for(const error of r.errors){const li=document.createElement('li');li.textContent=ar?error.ar:error.en;ul.append(li);}out.append(ul);}
 }catch(e){const m=String(e?.message||''),translation=m.includes('Production onboarding')?'تهيئة الإنتاج معطلة.':m.includes('Company profile changed')?'تغيّر ملف المنشأة؛ أعد تحميل البيانات وفحصها.':m.includes('serial already assigned')?'الرقم التسلسلي مستخدم في هذه البيئة.':m.includes('immutable')?'ملف الوحدة ثابت؛ لا يمكن استبداله أو إعادة العداد.':m.includes('cannot be reassigned')?'لا يمكن إعادة تعيين الرقم التسلسلي للوحدة.':m.includes('Unsaved profile')?'احفظ بيانات المنشأة أولًا.':'تعذر الإجراء. تحقق من البيانات والصلاحية.';
 out.textContent=ar?translation+(saving&&m?' ('+m+')':''):(saving?m:'Unable to validate. Check saved company profile and authorization.');}
 finally{buttons.forEach(b=>b.disabled=false);}return false;
}
async function loadZatcaReadiness(button){
 const ar=document.documentElement?.lang==='ar',output=button.closest('.card')?.querySelector('[data-zatca-readiness]');
 if(!output||button.disabled)return;button.disabled=true;output.textContent=ar?'جارٍ التحقق…':'Checking…';
 try{
  const response=await fetch('/api/zatca/status',{credentials:'same-origin',headers:{'X-ERP':'1'},cache:'no-store'});
  if(!response.ok)throw Error('Status unavailable');
  const x=await response.json(),L=(en,aa)=>ar?aa:en;
  const messages={sandbox:L('Developer sandbox','بيئة المطور'),simulation:L('Simulation','بيئة المحاكاة'),production:L('Production','الإنتاج')};
  const stages={storage:L('Fiscal storage schema','بنية التخزين المالي'),sellerBuyerFormats:L('Seller and buyer validation','التحقق من بيانات البائع والمشتري'),exactCalculation:L('Exact monetary calculations','الحسابات المالية الدقيقة'),xmlOfficialSdk:L('Current official SDK verification','التحقق بأحدث حزمة ZATCA الرسمية'),credentials:L('Official credentials and onboarding','بيانات الربط والتسجيل الرسمي'),apiSpecification:L('Current official API specification','مواصفات واجهة الربط الرسمية الحالية'),apiClearance:L('Live clearance and reconciliation','الاعتماد والتسوية الفعلية'),accountingPosting:L('Accounting integration (local)','التكامل المحاسبي (محلي)'),advancePlanning:L('Unissued advance planning (local)','تخطيط الدفعات المقدمة غير المصدرة (محلي)'),advanceTaxRecognition:L('Advance VAT tax point (local accounting only)','الاعتراف بضريبة الدفعات المقدمة (محاسبي محلي فقط)'),advanceFiscalIssuance:L('Fiscal advance issuance 386','إصدار فاتورة الدفعة المقدمة 386'),pdfA3:L('Authoritative PDF/A-3 and QR delivery','تسليم PDF/A-3 ورمز QR المعتمد'),production:L('Production activation','تفعيل الإنتاج')};
  const labels={PASS:L('Local check passed','نجح الفحص المحلي'),IMPLEMENTED_LOCAL:L('Local implementation only','تنفيذ محلي فقط'),NOT_VERIFIED:L('Not verified','غير متحقق'),BLOCKED:L('Blocked','غير متاح')};
  const counts=['documentCount','pendingCount','rejectedCount','reconciliationCount','missingStateCount','certificateCount','unissuedAdvanceSources','unissuedAdvanceReservations','localAdvanceRecognized','localAdvanceRecognitionPending'];
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  const certificateLabels=zatcaStoredCertificateLabels(ar),validCertificateSummary=r=>r.certificateWindows&&Object.keys(certificateLabels).every(k=>count(r.certificateWindows[k]))&&Object.values(r.certificateWindows).length===Object.keys(certificateLabels).length&&Object.values(r.certificateWindows).reduce((sum,n)=>sum+n,0)===r.certificateCount;

  if(!Number.isSafeInteger(x.schemaVersion)||x.schemaVersion<1||x.productionEnabled!==false||x.transmissionEnabled!==false||x.officialConnectionVerified!==false||x.customerDeliveryEnabled!==false||!Array.isArray(x.environments)||x.environments.length!==3||new Set(x.environments.map(r=>r.environment)).size!==3||x.environments.some(r=>!Object.hasOwn(messages,r.environment)||!Array.isArray(r.units)||!counts.every(k=>count(r[k]))||r.officialCsidVerified!==false||(r.environment==='production'&&(r.unissuedAdvanceSources||r.unissuedAdvanceReservations||r.localAdvanceRecognized||r.localAdvanceRecognitionPending))||!validCertificateSummary(r)||r.pendingCount+r.rejectedCount+r.reconciliationCount+r.missingStateCount>r.documentCount)||!x.readiness||Object.keys(stages).some(k=>!Object.hasOwn(labels,x.readiness[k])))throw Error('Unexpected fiscal status');
  output.textContent=L('Fiscal database schema: version ','قاعدة البيانات المالية: الإصدار ')+x.schemaVersion+' | '+L('Official connection not verified; transmission disabled. Customer delivery disabled.','الربط الرسمي غير متحقق؛ الإرسال معطل. التسليم للعملاء معطل.');
  const section=(title,attribute)=>{const box=document.createElement('div');box.setAttribute(attribute,'');const h=document.createElement('h4');h.textContent=title;box.appendChild(h);output.appendChild(box);return box;};
  const line=(parent,text)=>{const p=document.createElement('p');p.className='muted';p.textContent=text;parent.appendChild(p);return p;};
  const matrix=section(L('Readiness checks — no official approval','فحوص الجاهزية – لا تعني اعتماد الهيئة'),'data-zatca-readiness-matrix');
  for(const [key,label] of Object.entries(stages)){const p=line(matrix,label+' — '+labels[x.readiness[key]]);p.dataset.zatcaGate=key;}
  for(const row of x.environments){
   const box=section(messages[row.environment],'data-zatca-environment-summary');box.dataset.environment=row.environment;
   line(box,L('Local units: ','الوحدات المحلية: ')+row.units.length+' | '+L('Local documents: ','المستندات المحلية: ')+row.documentCount);
   const metrics=line(box,L('Pending: ','قيد الانتظار: ')+row.pendingCount+' | '+L('Rejected: ','المرفوضة: ')+row.rejectedCount+' | '+L('Needs reconciliation: ','تحتاج تسوية: ')+row.reconciliationCount);metrics.dataset.zatcaCounts='';
   if(row.missingStateCount)line(box,L('Records missing lifecycle state — investigate: ','سجلات دون حالة دورة حياة – تحتاج مراجعة: ')+row.missingStateCount);
   line(box,L('Unissued local advance sources: ','مصادر الدفعات المقدمة المحلية غير المصدرة: ')+row.unissuedAdvanceSources+' | '+L('Unissued reservations: ','الحجوزات غير المصدرة: ')+row.unissuedAdvanceReservations+' | '+L('Not fiscal documents','ليست مستندات ضريبية'));
   line(box,L('Local advance VAT recognitions: ','قيود ضريبة الدفعات المقدمة المحلية: ')+row.localAdvanceRecognized+' | '+L('Recognition recovery pending: ','اعتراف محاسبي يحتاج استعادة: ')+row.localAdvanceRecognitionPending+' | '+L('No fiscal invoice or official approval','لا توجد فاتورة ضريبية أو موافقة رسمية'));
   line(box,L('Local certificate records: ','سجلات الشهادات المحلية: ')+row.certificateCount+' | '+L('Official CSID not verified','شهادة الربط الرسمية غير متحققة'));
   if(row.certificateCount){const summary=line(box,Object.entries(certificateLabels).map(([k,label])=>label+': '+row.certificateWindows[k]).join(' | '));summary.dataset.zatcaCertificateWindows='';}

   for(const u of row.units)line(box,u.id+' · '+(u.profileRevision?L('Local profile saved: revision ','ملف محلي محفوظ: مراجعة ')+u.profileRevision:L('Local unit without saved profile','وحدة محلية دون ملف محفوظ'))+' · '+L('Not registered with ZATCA','غير مسجلة لدى الهيئة'));
  }
 }catch(_){output.textContent=ar?'تعذر قراءة حالة الجاهزية. لا يوجد تأكيد للاتصال بالهيئة.':'Could not read readiness. No verified ZATCA connection.';}finally{button.disabled=false;}
}
function workspaceSettingsCard(){
 if(!window.ERPCloud?.active||ERPCloud.state.user?.role!=='admin')return '';
 const disabled=ERPAccess.disabledWorkspaces(S);
 const fields=ERPAccess.workspaceSwitches.map(m=>`<label class="chk"><input type="checkbox" name="workspace" value="${m}" ${disabled.includes(m)?'':'checked'}> ${esc(ERPAccess.modules[m]?.label||'Discussion')}</label>`).join('');
 return `<div class="card"><h3>${ERPText.markupLabel("Company workspaces")}</h3><p class="muted">Enable the workspaces available to company accounts. Accounting must be available to post invoices, bills, payments and payroll.</p><form onsubmit="return saveCompanyWorkspaces(event)"><div class="grid">${fields}</div><div class="actions"><button>${ERPText.markupLabel("Save workspace availability")}</button></div></form></div>`;
}
function saveCompanyWorkspaces(e){
 e.preventDefault();
 if(!window.ERPCloud?.active||ERPCloud.state.user?.role!=='admin')return;
 const enabled=new Set(new FormData(e.target).getAll('workspace'));
 const disabled=ERPAccess.workspaceSwitches.filter(m=>!enabled.has(m));
 if(JSON.stringify(disabled)===JSON.stringify(ERPAccess.disabledWorkspaces(S)))return;
 ERPCloud.state.reloadAfterSave=true;
 try{atomicRun(()=>{S.settings={...S.settings,disabledWorkspaces:disabled};});}
 catch(err){ERPCloud.state.reloadAfterSave=false;toast(err.message,true);}
}
function companyArchiveCard(){
 if(window.ERPCloud?.active){
  if(ERPCloud.state.user?.role!=='admin')return '';
  return `<div class="card"><h3>${ERPText.markupLabel("Company archive")}</h3><p class="muted">Company data and revision backups are stored on the server.</p><div class="actions"><a class="ghost" href="api/archive" download>${ERPText.markupLabel("Export archive (JSON)")}</a><label>${ERPText.markupLabel("Restore company archive")} <input type="file" accept=".json,application/json" onchange="importData(event)"></label></div></div>`;
 }
 return `<div class="card"><h3>${ERPText.markupLabel("Archive &amp; data")}</h3><p class="muted" id="folderStatus">${folderMsg}</p><div class="actions">${folderButtons()}<button onclick="exportData()">${ERPText.markupLabel("Export archive (JSON)")}</button><label>${ERPText.markupLabel("Restore archive")} <input type="file" accept=".json,application/json" onchange="importData(event)"></label></div></div>`;
}
function exportData(){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(S,null,2)],{type:'application/json'}));
  a.download=`finance-archive-${S.company.vatNo||'NOVAT'}-${today()}.json`; a.click();
}
async function importData(e){
 const input=e.target,file=input.files[0];if(!file)return;
 try{
  const d=JSON.parse(await file.text());
  if(!d.coa||!d.journal)throw Error('Not a Finance ERP archive');
  const bad=archiveProblems(d);if(bad)throw Error('Archive not restored: '+bad);
  if(!confirm('Replace the current company data with this archive?'))return;
  if(window.ERPCloud?.active){await ERPCloud.restoreArchive(d);return;}
  atomicRun(()=>{S={...blank(),...d,rev:storedRev()}; loadedRev=storedRev(); if((S.controlsVersion||0)<2) migratePartnerTags(); if((S.controlsVersion||0)<3) applyJournalSetup(); if((S.controlsVersion||0)<4){S.controlsVersion=4;} ensureInventory(); auditLog('restore','archive','restored from file');});
  render();toast('Archive restored');
 }catch(err){toast(err.message,true);}
 finally{input.value='';}
}
function downloadXml(id,kind){
  const d=(kind==='cn'?S.creditNotes:S.invoices).find(x=>x.id===id); if(!d) return;
  if(d.localFiscalTestOnly)return toast('Fiscal test documents cannot be delivered.',true);
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([d.xml],{type:'application/xml'}));
  a.download=`${d.seller.vatNo}_${d.issueDate}_${d.irn}.xml`; a.click();
}
function printDoc(id,kind,preview=false){
  const d=typeof id==='object'?id:(kind==='cn'?S.creditNotes:S.invoices).find(x=>x.id===id); if(!d){toast('Document not found',true);return;}
  if(d.localFiscalTestOnly)return toast('Fiscal test documents cannot be delivered.',true);
  if(kind!=='cn')return dpOpen(taxInvHtml(d),preview);
  const orig=S.invoices.find(x=>x.id===d.origId||x.irn===d.origIrn);
  const html=window.SumouInvoicePrint.creditNote(d,orig);
  return dpOpen(html,preview);
}


function ledgerMappingPanel(){
 if(window.ERPCloud?.active&&ERPCloud.state.user?.role!=='admin')return '';
 const ar=document.documentElement?.lang==='ar';
 const field=(key,label,type,codes)=>'<label>'+label+'<select multiple size="6" name="'+key+'">'+S.coa.filter(a=>a.type===type&&!['1300','2100'].includes(a.code)).map(a=>'<option value="'+esc(a.code)+'" '+(codes.includes(a.code)?'selected':'')+'>'+esc(a.code+' · '+a.name)+'</option>').join('')+'</select></label>';
 return '<form class="card" onsubmit="saveLedgerMapping(event)"><h3>'+(ar?'حسابات المطابقة':'Reconciliation accounts')+'</h3><p>'+(ar?'يشمل الفحص دائماً 1300 و2100 وحسابات يوميات البنك والصندوق. اختر الحسابات الإضافية فقط.':'Checks always include 1300, 2100 and active bank and cash journal accounts. Select additional accounts only.')+'</p><div class="grid">'+field('input',ar?'ضريبة المدخلات':'Input VAT','asset',vatLedgerCodes('input'))+field('output',ar?'ضريبة المخرجات':'Output VAT','liability',vatLedgerCodes('output'))+field('cash',ar?'البنك والصندوق':'Bank and cash','asset',S.settings?.extraCashAccounts||[])+'</div><button>'+ERPText.markupLabel('Save')+'</button></form>';
}
function saveLedgerMapping(e){
 e.preventDefault();
 if(window.ERPCloud?.active&&ERPCloud.state.user?.role!=='admin')return;
 const f=new FormData(e.target),input=f.getAll('input'),output=f.getAll('output'),cash=f.getAll('cash');
 if(input.some(c=>cash.includes(c)||bankJournals().some(j=>j.account===c)))return toast('A VAT account cannot be a cash account');
 atomicRun(()=>{S.settings.vatLedger={input,output};S.settings.extraCashAccounts=cash;auditLog('reconciliation_accounts','settings',JSON.stringify({input,output,cash}))});
 render();
}
