/* ---------- fixed assets ---------- */
function addAsset(d){
  const cost=r2(Number(d.cost)), salv=r2(Number(d.salvage)||0), life=Number(d.life);
  if(!String(d.name||'').trim()) throw new Error('Asset name is required');
  if(!(cost>0)) throw new Error('Cost must be positive (enter cost excluding VAT)');
  if(salv<0||salv>=cost) throw new Error('Salvage value must be below cost');
  if(!(life>0)) throw new Error('Useful life (years) is required');
  if(!['1000','1100','2000'].includes(d.payFrom)) throw new Error('Choose how it was paid');
  const no=nextNo('FA');
  const journal=post(d.date,`Acquisition ${no} – ${d.name.trim()}`,[{account:'1500',debit:cost},{account:d.payFrom,credit:cost}],'FA');
  const a={id:no,name:d.name.trim(),date:d.date,cost,salvage:salv,life,accum:0,runs:[],jeId:journal.id};
  S.assets.push(a); return a;
}
function runDep(month){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month||''))throw new Error('Pick a month');
  const [y,m]=month.split('-').map(Number);
  const end=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
  const plan=[]; let total=0;
  S.assets.forEach(a=>{
    if(a.date.slice(0,7)>month||a.runs.includes(month)||a.disposal)return;
    const base=r2(a.cost-a.salvage);
    const v=r2(Math.min(base/(a.life*12),base-a.accum));
    if(v>0.005){plan.push([a,v]);total=r2(total+v);}
  });
  if(!total) throw new Error('No depreciation due for that month');
  post(end,`Depreciation ${month}`,[{account:'5030',debit:total},{account:'1510',credit:total}],'DEP');
  plan.forEach(([a,v])=>{a.accum=r2(a.accum+v);a.runs.push(month);});
}
function disposeAsset(d){
  const asset=S.assets.find(a=>a.id===d.assetId);
  if(!asset||asset.disposal)throw new Error('Select an asset that is still in service');
  if(!validDate(d.date)||d.date<asset.date)throw new Error('Disposal date cannot be before acquisition');
  if((asset.runs||[]).some(month=>month>=d.date.slice(0,7)))throw new Error('There is depreciation in or after the disposal month. Review its posting date before disposal.');
  const proceeds=r2(Number(d.proceeds||0)), accumulated=r2(Number(asset.accum)), cost=r2(Number(asset.cost));
  if(!Number.isFinite(proceeds)||proceeds<0||!Number.isFinite(accumulated)||accumulated<0||accumulated>cost||!(cost>0))
    throw new Error('Check the asset balance and disposal proceeds');
  const reference=String(d.reference||'').trim();
  if(!reference)throw new Error('Enter the supporting disposal reference');
  const gain=r2(proceeds-(cost-accumulated)), lines=[{account:'1500',credit:cost}];
  if(accumulated)lines.push({account:'1510',debit:accumulated});
  if(proceeds){
    const proceedsAccount=acc(d.proceedsAccount);
    if(!proceedsAccount||proceedsAccount.active===false||proceedsAccount.type!=='asset'||proceedsAccount.code==='1500')
      throw new Error('Choose an active proceeds or clearing account');
    lines.push({account:proceedsAccount.code,debit:proceeds});
  }
  if(gain){
    const resultAccount=acc(d.resultAccount), type=gain>0?'revenue':'expense';
    if(!resultAccount||resultAccount.active===false||resultAccount.type!==type)
      throw new Error('Choose an active '+type+' account for the disposal gain or loss');
    lines.push({account:resultAccount.code,[gain>0?'credit':'debit']:Math.abs(gain)});
  }
  const entry=post(d.date,'Asset disposal '+asset.id+' · '+reference,lines,'FA');
  asset.disposal={date:d.date,reference,proceeds,accumulated,bookValue:r2(cost-accumulated),gain,jeId:entry.id};
  auditLog('asset disposal',asset.id,entry.id+' · '+reference);
  return asset.disposal;
}
function openAssetDisposal(id){
  if(!erpModuleAction('accounting','post'))return;
  draft.assetDisposal=id;render();
}
function submitAssetDisposal(event){
  event.preventDefault();
  if(!erpModuleWrite('accounting')||!erpModuleAction('accounting','post'))return false;
  try{
    const values=Object.fromEntries(new FormData(event.target));
    atomicRun(()=>disposeAsset(values));draft.assetDisposal='';render();toast('Asset disposal posted');
  }catch(err){toast(err.message,true);}
  return false;
}
function reverseJE(id){
  const j=S.journal.find(x=>x.id===id); if(!j) return;
  if(j.source!=='JE') return toast('Only manual journal entries can be reversed here',true);
  if(j.reversedBy) return toast(`${id} was already reversed by ${j.reversedBy}`,true);
  if(j.reversalOf) return toast(`${id} is itself a reversal and cannot be reversed again`,true);
  if(!confirm(`Post a reversing entry for ${id}?`)) return;
  try{
    atomicRun(()=>{ const rv=post(today(),`Reversal of ${id} – ${j.memo}`,j.lines.map(l=>({account:l.account,debit:l.credit,credit:l.debit,partner:l.partner})),'REV'); j.reversedBy=rv.id; rv.reversalOf=j.id; auditLog('reverse',rv.id,`reverses ${id}`); });
    save(); render(); toast('Reversal posted');
  }catch(err){toast(err.message,true);}
}

// The period lock that governs a journal entry follows its source; a reversal follows the entry it reverses.
function lockSourceOf(j){
  if(j.source==='REV'&&j.reversalOf){ const o=(S.journal||[]).find(x=>x.id===j.reversalOf); if(o&&o.source) return o.source; }
  return j.source||'JE';
}
function deleteJE(id){
  const dr=(S.jeDrafts||[]).find(x=>x.id===id);
  if(dr){
    if(!confirm(`Delete draft ${id}? This cannot be undone.`)) return;
    S.jeDrafts=S.jeDrafts.filter(x=>x!==dr); auditLog('delete draft',id,'Deleted unposted journal draft');
    save(); render(); toast('Draft deleted'); return;
  }
  const root=(S.journal||[]).find(x=>x.id===id); if(!root) return;
  if((S.assets||[]).some(a=>a.jeId===id||a.disposal?.jeId===id||root.source==='FA'&&root.memo?.startsWith('Acquisition '+a.id+' '))||root.source==='DEP')return toast('This journal belongs to the fixed asset register.',true);
  if((S.employeeLoans||[]).some(l=>(l.repayments||[]).some(p=>p.jeId===id)))return toast('This journal belongs to a posted loan settlement.',true);
  const sdoc0=(S.stockDocs||[]).find(d=>d.jeId===id); if(sdoc0){ toast(`This entry belongs to stock document ${sdoc0.no}. Stock documents cannot be deleted; post a counter-document instead.`,true); return; }
  const bill=(S.bills||[]).find(x=>x.jeId===id);
  const inv=(S.invoices||[]).find(x=>x.jeId===id);
  const pay=(S.payments||[]).find(x=>x.jeId===id||x.id===id);
  const linkedLabel=bill?`vendor bill ${bill.no}`:inv?`customer invoice ${inv.no}`:pay?`${pay.kind==='out'?'vendor payment':'customer receipt'} ${pay.no||id}`:'linked records';
  const warning=inv?'\n\nWARNING: This is an issued customer invoice. Its document/ICV/hash sequence will NOT be rolled back; deleting it may affect your ZATCA audit trail. Only proceed if this is an erroneous/duplicate record and you have confirmed the required correction process.':'';
  const msg=`Delete journal entry ${id} and its linked ${linkedLabel}?\n\nThe ERP will also remove linked bill/invoice/payment history and dependent reversal or cost-of-sales entries where applicable. A deletion audit record will remain. This cannot be undone.${warning}`;
  if(!confirm(msg)) return;
  try{
    atomicRun(()=>{
      const ids=new Set([id]);
      const addReversalPair=jid=>{
        const x=(S.journal||[]).find(z=>z.id===jid); if(!x)return;
        if(x.reversedBy) ids.add(x.reversedBy);
        // If deleting a reversal, keep the original and clear its reversedBy marker.
      };
      addReversalPair(id);
      const billRec=(S.bills||[]).find(x=>x.jeId===id);
      if(billRec&&S.stockMoves.some(m=>m.src==='BILL:'+billRec.id)) throw new Error('Stock was received against this bill. Reverse it with a stock counter-document before deleting the bill.');
      const invRec=(S.invoices||[]).find(x=>x.jeId===id);
      const payRec=(S.payments||[]).find(x=>x.jeId===id||x.id===id);
      const docIds=new Set();
      if(billRec) docIds.add(String(billRec.id));
      if(invRec) docIds.add(String(invRec.id));
      // Deleting a bill/invoice also removes its directly allocated payments.
      const paymentRows=(S.payments||[]).filter(p=>(p.allocations||[]).some(a=>docIds.has(String(a.docId||''))));
      // A payment shared with other documents cannot be deleted as part of one bill or invoice: that would drop their payment history.
      const docWord=invRec?'invoice':'bill';
      const shared=(billRec||invRec)?paymentRows.find(p=>(p.allocations||[]).some(a=>!docIds.has(String(a.docId||'')))):null;
      if(shared) throw new Error(`Payment ${shared.no||shared.id} is allocated to more than this ${docWord}. Resolve its allocations before deleting the ${docWord}.`);
      if(invRec){
        if(invRec.creditedBy || (S.creditNotes||[]).some(c=>c.origIrn===invRec.no||c.originalInvoiceNo===invRec.no))
          throw new Error('This invoice has a linked credit note. Do not hard-delete it; use the credit-note correction workflow.');
        if(invRec.cogsJeId) ids.add(invRec.cogsJeId);
        stkRemoveInvoiceMoves(invRec);
      }
      if(billRec || invRec){
        paymentRows.forEach(p=>{ if(p.jeId) ids.add(p.jeId); });
      }
      // If a selected payment itself is deleted, its linked history is removed below.
      if(payRec && payRec.jeId) ids.add(payRec.jeId);
      // Include reversal entries for every dependent entry being removed.
      [...ids].forEach(addReversalPair);
      const selected=(S.journal||[]).filter(j=>ids.has(j.id));
      if(!selected.length) throw new Error('No matching journal entry was found');
      // Respect locked accounting periods, including all dependent entries.
      for(const j of selected){ const lk=lockFor(lockSourceOf(j),j.date); if(lk) throw new Error(`${j.id} is in a locked period (${lk.name}, through ${lk.date}). Unlock the period before deleting.`); }
      const selectedSet=new Set(selected.map(j=>j.id));
      // Remove payment/receipt register rows and their document payment-history rows.
      const removedPaymentRows=(S.payments||[]).filter(p=>selectedSet.has(p.jeId)||selectedSet.has(p.id));
      const removedPayIds=new Set(removedPaymentRows.map(p=>String(p.jeId||p.id)));
      const removeHistory=(rows)=> (rows||[]).filter(h=>!removedPayIds.has(String(h.jeId||''))&&!removedPayIds.has(String(h.paymentNo||'')));
      (S.bills||[]).forEach(b=>{ b.payments=removeHistory(b.payments); b.paid=r2((b.payments||[]).reduce((a,h)=>a+(Number(h.applied??h.amount)||0),0)); });
      (S.invoices||[]).forEach(i=>{ i.payments=removeHistory(i.payments); i.paidTrade=r2((i.payments||[]).filter(h=>h.kind!=='ret').reduce((a,h)=>a+(Number(h.applied??h.amount)||0),0)); i.paidRet=r2((i.payments||[]).filter(h=>h.kind==='ret').reduce((a,h)=>a+(Number(h.applied??h.amount)||0),0)); });
      S.payments=(S.payments||[]).filter(p=>!selectedSet.has(p.jeId)&&!selectedSet.has(p.id));
      // Remove the linked vendor bill and release its quantities on the source PO.
      if(billRec){
        const po=(S.purchaseOrders||[]).find(p=>p.id===billRec.poId);
        if(po) (billRec.lines||[]).forEach(bl=>{ const pl=po.lines?.find(l=>l.id===(bl.poLineId||bl.sourceLineId||bl.id)); if(pl) pl.billedQty=q4(Math.max(0,(Number(pl.billedQty)||0)-(Number(bl.qty)||0))); });
        S.bills=S.bills.filter(b=>b!==billRec);
      }
      // Remove the linked customer invoice and release its quantities on the sales order.
      if(invRec){
        const so=(S.salesOrders||[]).find(x=>x.id===invRec.soId);
        if(so) (invRec.lines||[]).forEach(il=>{ const sl=so.lines?.find(l=>l.id===(il.soLineId||il.sourceLineId||il.id)); if(sl) sl.invoicedQty=q4(Math.max(0,(Number(sl.invoicedQty)||0)-(Number(il.qty)||0))); });
        S.invoices=S.invoices.filter(i=>i!==invRec);
        // Keep the ZATCA ICV and hash chain consumed; never rewind legal sequence counters.
      }
      // Remove any direct document links for a selected payment journal.
      if(payRec){
        (S.bills||[]).forEach(b=>{ b.payments=removeHistory(b.payments); b.paid=r2((b.payments||[]).reduce((a,h)=>a+(Number(h.applied??h.amount)||0),0)); });
        (S.invoices||[]).forEach(i=>{ i.payments=removeHistory(i.payments); i.paidTrade=r2((i.payments||[]).filter(h=>h.kind!=='ret').reduce((a,h)=>a+(Number(h.applied??h.amount)||0),0)); i.paidRet=r2((i.payments||[]).filter(h=>h.kind==='ret').reduce((a,h)=>a+(Number(h.applied??h.amount)||0),0)); });
      }
      // If only a reversal was selected, clear the original's reversal marker.
      selected.forEach(j=>{ if(j.reversalOf&&!ids.has(j.reversalOf)){ const orig=(S.journal||[]).find(x=>x.id===j.reversalOf); if(orig&&orig.reversedBy===j.id) delete orig.reversedBy; } });
      S.journal=(S.journal||[]).filter(j=>!selectedSet.has(j.id));
      // Keep an audit trail with the original journal lines and affected linked records.
      selected.forEach(j=>auditLog('delete journal',j.id,JSON.stringify({memo:j.memo||'',date:j.date,source:j.source||'',lines:j.lines||[],linkedBill:billRec?.no||'',linkedInvoice:invRec?.no||'',linkedPayment:removedPayIds.has(j.id)})));
      if(billRec) auditLog('delete linked vendor bill',billRec.id,`Deleted with journal ${id}; bill ${billRec.no}`);
      if(invRec) auditLog('delete linked customer invoice',invRec.id,`Deleted with journal ${id}; invoice ${invRec.no}; ZATCA ICV/hash sequence retained`);
      removedPaymentRows.forEach(p=>auditLog('delete linked payment',p.id||p.no,`Deleted with journal ${p.jeId||id}; amount ${Number(p.amount)||0}`));
    });
    save(); render(); toast('Journal entry and linked records deleted');
  }catch(err){toast(err.message||'Could not delete journal entry',true);}
}
