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
    p.active=p.active===false;
  }else return;
  const message=action==='delete'?'Contact deleted':p.active?'Contact reactivated':'Contact deactivated';
  auditLog('contact',id,message);
  save(); render(); toast(message);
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
    <div class="actions"><button>${p.id?ERPText.text("Save changes"):ERPText.text("Add")}</button><button type="button" class="ghost" onclick="closePartyForm('${kind}')">${ERPText.markupLabel("Cancel")}</button></div>
  </form>`;
}
function partyDirectory(kind,label,linked){
  const module=kind==='cust'?'sales':'purchase';
  if(window.ERPCloud?.active&&!ERPAccess.can(ERPCloud.state.user,module))return '';
  const list=partyList(kind),writable=erpModuleWrite(module),editId=draft['partyEdit_'+kind];
  const editing=editId?list.find(p=>p.id===editId):undefined;
  const singular=kind==='cust'?'customer':'supplier';
  return `<section class="card directory-section" id="sec-${kind}">
    <header class="directory-section-head"><h3>${esc(ERPText.text(label))}</h3>${writable?`<button type="button" onclick="openPartyForm('${kind}')">${esc(ERPText.text("Add "+singular))}</button>`:''}</header>
    ${writable&&editId!==undefined?partyForm(kind,editing,`${editing?'Edit':'Add'} ${singular}`):''}
    ${directoryTransferBar(kind==='cust'?'customers':'suppliers')}
    ${directoryFilters(label.toLowerCase())}
    <div class="directory-grid">${list.map(p=>{
      const active=p.active!==false;
      return `<article class="directory-record" data-kind="${kind}" data-id="${esc(p.id)}" data-status="${active?'active':'inactive'}">
        <header class="directory-record-head"><div><h4 dir="auto">${esc(p.name)}</h4>${p.nameAr?`<p class="muted" dir="auto">${esc(p.nameAr)}</p>`:''}</div><span class="pill ${active?'paid':'credited'}">${active?ERPText.text("Active"):ERPText.text("Inactive")}</span></header>
        ${directoryDetails([['Commercial registration',p.crn],['Unified number',p.unifiedNo],['VAT number',p.vatNo],['City',p.city],['Payment terms',p.terms==null?'':p.terms+' days'],['Contact person',p.attention],...(kind==='cust'?[['Credit limit',p.creditLimit?'SAR '+fmt(p.creditLimit):'No limit']]:[]),['Address',p.address]])}
        ${writable?`<footer class="directory-record-actions">
          <button type="button" class="ghost" onclick="manageParty(this,'edit')">${ERPText.markupLabel("Edit")}</button>
          <button type="button" class="ghost" onclick="manageParty(this,'toggle')">${active?ERPText.text("Deactivate"):ERPText.text("Reactivate")}</button>
          ${linked.has(p.id)?'':`<button type="button" class="ghost btn-danger" onclick="manageParty(this,'delete')">${ERPText.markupLabel("Delete")}</button>`}
        </footer>`:''}
      </article>`;
    }).join('')}</div>
    <p class="muted" data-directory-empty ${list.length?'hidden':''}>${esc(ERPText.text("No "+label.toLowerCase()+" to display."))}</p>
  </section>`;
}
function vParties(){
  const linked=ERPAccess.referencedPartyIds(S,[...S.customers,...S.suppliers].map(p=>p.id));
  return `<h2>${ERPText.markupLabel("Customers &amp; suppliers")}</h2>${partyDirectory('cust','Customers',linked)}${partyDirectory('sup','Suppliers',linked)}`;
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
  const c=S.company, bk=bankOf();
  const f=(n,l,v='',extra='')=>`<label>${l}<input name="${n}" value="${esc(v)}" ${extra}></label>`;
  return `<h2>${ERPText.markupLabel("Company &amp; data")}</h2>
  ${window.ERPCloud?.active&&ERPCloud.state.user?.role==='admin'?("<div class=\"card\"><h3>"+ERPText.markupLabel("Users &amp; permissions")+"</h3><p class=\"muted\">Manage user accounts, access rights, security audit, backups and accounting integrity from Settings.</p><div class=\"actions\"><button type=\"button\" onclick=\"openSecuritySettings()\">"+ERPText.markupLabel("Open user administration")+"</button></div></div>"):''}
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
      <label>${ERPText.markupLabel("Fiscal year start (Gregorian)")}<input type="date" name="fyStart" value="${S.fyStart}" ${erpModuleWrite('accounting')?'':'disabled'}></label>
      <label>${ERPText.markupLabel("Fiscal year end (Gregorian)")}<input type="date" name="fyEnd" value="${S.fyEnd||''}" ${erpModuleWrite('accounting')?'':'disabled'}></label>
    </div><div class="actions"><button>${ERPText.markupLabel("Save profile")}</button></div></form></div>
  ${letterheadCard()}
  ${lockCard()}
  ${taxCard()}
  ${companyApprovalSettingsCard()}
  ${workspaceSettingsCard()}
  ${window.ERPCloud?.state?.user?.role==='admin'?'<div class="card"><button type="button" onclick="openRequests(true)">'+(document.documentElement?.lang==='ar'?'مدقق الدفع وتوجيه الطلبات':'Payment checker & request routing')+'</button></div>':''}
  ${companyArchiveCard()}`;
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
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([d.xml],{type:'application/xml'}));
  a.download=`${d.seller.vatNo}_${d.issueDate}_${d.irn}.xml`; a.click();
}
function printDoc(id,kind,preview=false){
  const d=typeof id==='object'?id:(kind==='cn'?S.creditNotes:S.invoices).find(x=>x.id===id); if(!d){toast('Document not found',true);return;}
  if(kind!=='cn')return dpOpen(taxInvHtml(d),preview);
  const s=d.seller, cn=d.kind==='CN';
  const title=cn?'Credit Note | إشعار دائن':d.subtype==='standard'?'Tax Invoice | فاتورة ضريبية':'Simplified Tax Invoice | فاتورة ضريبية مبسطة';
  const rows=d.lines.map((l,i)=>`<tr><td>${i+1}</td><td>${l.descAr?esc(l.descAr)+'<br>':''}${esc(l.desc)}</td><td class="n">${l.qty}</td>
    <td class="n">${fmt(l.price)}</td><td class="n">${fmt(l.net)}</td><td class="n">${(CATRATE[l.cat]*100).toFixed(0)}%</td>
    <td class="n">${fmt(l.vat)}</td><td class="n">${fmt(l.net+l.vat)}</td></tr>`).join('');
  const buyer=!cn&&d.subtype!=='standard'?'':`<b>${esc(d.buyer.nameAr||'')}</b><br>${esc(d.buyer.name)}<br>VAT No. | الرقم الضريبي: ${esc(d.buyer.vat)}`;
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(d.irn)}</title><style>
  body{font-family:Arial,Tahoma,sans-serif;padding:28px;color:#111;font-size:13px}
  h1{font-size:18px;margin:0 0 10px} .row2{display:flex;justify-content:space-between;gap:20px;margin-bottom:12px}
  .box{border:1px solid #bbb;border-radius:6px;padding:10px;flex:1}
  table{width:100%;border-collapse:collapse;margin-top:10px} th,td{border:1px solid #bbb;padding:5px;text-align:left;vertical-align:top}
  th{background:#f2f4f6} .n{text-align:right;white-space:nowrap} .tot td{font-weight:bold}
  .foot{display:flex;justify-content:space-between;align-items:flex-end;margin-top:16px;font-size:11px}
  </style></head><body>
  <button class="noprint" onclick="window.print()">${ERPText.language==='ar'?'طباعة / حفظ PDF':'Print / Save as PDF'}</button>
  <img src="${LETTERHEAD}" style="width:100%;margin-bottom:6px">
  <h1>${title}${d.draft?' — DRAFT, not issued | مسودة':''}</h1>
  <div class="row2">
    <div class="box"><b>${esc(s.nameAr)}</b><br>${esc(s.nameEn)}<br>VAT No. | الرقم الضريبي: ${esc(s.vatNo)}<br>CR No. | السجل التجاري: ${esc(s.crn)}<br>${esc(s.street)} ${esc(s.city)} ${esc(s.postal)}, SA</div>
    <div class="box">${buyer}</div>
  </div>
  <div class="box">${cn?'Credit Note No. | رقم الإشعار الدائن':'Invoice No. | رقم الفاتورة'}: <b>${esc(d.irn)}</b> · Issue date | تاريخ الإصدار: ${d.issueDate} ${d.issueTime}
    ${cn?'':` · Due | الاستحقاق: ${d.due}`}${cn?`<br>Original invoice | الفاتورة الأصلية: <b>${esc(d.origIrn)}</b><br>Reason | السبب: ${esc(d.reason)}${d.note?`<br>Description | الوصف: ${esc(d.note)}`:''}`:''}${d.draft?'':`<br>UUID: ${d.uuid} · ICV: ${d.icv}`}</div>
  <table><tr><th>#</th><th>Description | الوصف</th><th class="n">Qty | الكمية</th><th class="n">Unit | السعر</th><th class="n">Net | الصافي</th>
    <th class="n">VAT % | النسبة</th><th class="n">VAT | الضريبة</th><th class="n">Total | الإجمالي</th></tr>${rows}
    <tr class="tot"><td colspan="7">Taxable amount | المبلغ الخاضع للضريبة</td><td class="n">${fmt(d.net)}</td></tr>
    <tr class="tot"><td colspan="7">VAT 15% | ضريبة القيمة المضافة</td><td class="n">${fmt(d.vat)}</td></tr>
    <tr class="tot"><td colspan="7">Total incl. VAT | الإجمالي شامل الضريبة</td><td class="n">${fmt(d.total)}</td></tr>
    ${d.ret?`<tr><td colspan="7">Retention withheld (${d.retPct}%) | المبلغ المحتجز</td><td class="n">${fmt(d.ret)}</td></tr>`:''}
  </table>
  ${d.draft?'':`<div class="foot"><div>${invoiceQrSvg(d.qr,140)}</div><div>Electronic tax document | مستند ضريبي إلكتروني<br>Hash: ${esc(d.hash.slice(0,32))}…</div></div>`}
  </body></html>`;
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
