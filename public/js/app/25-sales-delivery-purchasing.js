/* =====================================================================
   Group 1 · Sales, delivery and back-to-back purchasing (buy-and-sell, no stock)
   - customer PO optional (sales order straight from a quotation)
   - partial deliveries, backorders, proof of delivery, trips, waybills
   - customer prices, discount approval, low-margin warning, credit / overdue checks
   - purchase requests & RFQs with supplier price comparison
   - back-to-back supplier POs, receipts against PO, three-way match
   Delivered, received and ordered quantities are always worked out from the documents,
   so nothing is counted twice.
   ===================================================================== */
// Invoicing needs no delivery note or approved timesheet unless the company turns the control on (owner, 24 Dec 2026).
const G1_DEF={minMargin:10,maxDisc:10,creditMode:'warn',deliveredOnly:false,receivedOnly:true,allowDirectSO:true,allowDirectInvoice:true,allowDirectBill:true,billFileRequired:true,equipmentAccount:'',materialAccount:'',equipmentCostAccount:''};
const g1Cfg=()=>({...G1_DEF,...((S.settings||{}).g1||{})});
const g1NonStock=()=>!S.invSettings||S.invSettings.nonStock!==false;
let g1Silent=false;
const G1_DN_ST=[['planned','Planned'],['loaded','Loaded'],['transit','In transit'],['delivered','Delivered'],['pod','POD received'],['cancelled','Cancelled']];
const g1DnSt=d=>d.status==='issued'||!d.status?'planned':d.status;
const g1DnStLabel=d=>(G1_DN_ST.find(x=>x[0]===g1DnSt(d))||['','Planned'])[1];
const g1DnPill=d=>{const s=g1DnSt(d); const cls=s==='pod'||s==='delivered'?'paid':s==='cancelled'?'over':s==='transit'||s==='loaded'?'partial':'open'; return `<span class="pill ${cls}">${g1DnStLabel(d)}</span>`;};

/* ---------- quantities worked out from documents ---------- */
function g1SoLineReserved(lineId,editId=''){ let q=0; (S.deliveryNotes||[]).forEach(d=>{ if((editId&&d.id===editId)||g1DnSt(d)==='cancelled') return; (d.rows||[]).forEach(r=>{ if(r.soLineId===lineId) q+=Number(r.qty)||0; }); }); return q4(q); }
function g1SoLineDelivered(lineId){ let q=0; (S.deliveryNotes||[]).forEach(d=>{ if(!['delivered','pod'].includes(g1DnSt(d))) return; (d.rows||[]).forEach(r=>{ if(r.soLineId===lineId) q+=Number(r.qty)||0; }); }); return q4(q); }
function g1SoHasDN(so){ return (S.deliveryNotes||[]).some(d=>d.soId===so.id&&g1DnSt(d)!=='cancelled'&&(d.rows||[]).some(r=>r.soLineId)); }
function g1SoLinePO(lineId){ let q=0; (S.purchaseOrders||[]).filter(wfNotCancelled).forEach(p=>(p.lines||[]).forEach(l=>{ if(l.soLineId===lineId) q+=Number(l.qty)||0; })); return q4(q); }
function g1PoLineReceived(lineId){ let q=0; (S.poReceipts||[]).forEach(g=>(g.lines||[]).forEach(l=>{ if(l.poLineId===lineId) q+=Number(l.qty)||0; })); return q4(q); }
function g1PoHasReceipts(po){ return (S.poReceipts||[]).some(g=>g.poId===po.id); }

/* ---------- cost, customer price, credit ---------- */
function g1ItemCost(itemId){
  if(!itemId) return 0; let best=null;
  (S.purchaseOrders||[]).forEach(p=>(p.lines||[]).forEach(l=>{ if(l.itemId===itemId&&Number(l.price)>0&&(!best||p.date>=best.d)) best={d:p.date,v:Number(l.price)}; }));
  (S.bills||[]).forEach(b=>(b.lines||[]).forEach(l=>{ if(l.itemId===itemId&&Number(l.price)>0&&(!best||b.date>=best.d)) best={d:b.date,v:Number(l.price)}; }));
  if(best) return best.v; const it=S.items.find(i=>i.id===itemId); return Number(it&&it.cost)||0;
}
function g1CustPrice(custId,itemId){ const p=(S.custPrices||[]).find(x=>x.customerId===custId&&x.itemId===itemId&&(!x.validTo||x.validTo>=today())); return p?Number(p.price):null; }
function g1CreditIssues(custId,add){
  const cu=S.customers.find(c=>c.id===custId); if(!cu) return {msgs:[],block:false};
  const msgs=[], limit=Number(cu.creditLimit)||0, out=creditOutstanding(custId), t=today();
  if(limit>0&&r2(out+(Number(add)||0))>limit) msgs.push(`credit limit: outstanding ${fmt(out)} + this ${fmt(add)} = ${fmt(r2(out+add))}, limit ${fmt(limit)}`);
  const od=S.invoices.filter(i=>i.customerId===custId&&!i.creditedBy&&i.due&&i.due<t&&invCalc(i).out>0.005);
  if(od.length) msgs.push(`${od.length} overdue invoice(s) totalling ${fmt(r2(od.reduce((a,i)=>a+invCalc(i).out,0)))} (oldest due ${od.map(i=>i.due).sort()[0]})`);
  return {msgs:msgs.map(m=>`${cu.name}: ${m}`),block:g1Cfg().creditMode==='block'&&msgs.length>0};
}
/* Asks for approval when a price, discount or customer's credit needs it; the approval is written to the audit log. */
function g1SalesGate(o){
  if(g1Silent||window.ERPCloud?.active&&['quotation','sales order'].includes(o.stage)) return null;
  const cfg=g1Cfg(), issues=[];
  if(o.checkPrice!==false) (o.lines||[]).forEach(l=>{
    if((Number(l.disc)||0)>cfg.maxDisc) issues.push(`${l.desc}: discount ${l.disc}% is above the ${cfg.maxDisc}% limit`);
    const cost=g1ItemCost(l.itemId), price=Number(l.price)||0;
    if(cost>0&&price>0){ const m=r2((price-cost)/price*100); if(m<cfg.minMargin) issues.push(`${l.desc}: margin ${m}% (price ${fmt(price)}, cost ${fmt(cost)}) is below the ${cfg.minMargin}% minimum`); }
  });
  const cr=g1CreditIssues(o.customerId,o.total||0);
  if(cr.block) throw new Error(`${o.stage} blocked by credit control – ${cr.msgs.join(' · ')}`);
  issues.push(...cr.msgs);
  if(!issues.length) return null;
  const salesApprover=window.ERPCloud?.active?ERPCloud.state.user:null;
  if(window.ERPCloud?.active&&!ERPAccess.canAction(salesApprover,'sales','approve'))throw new Error('Sales approval permission is required to override the price or credit warning.');
  if(!confirm(`Approval needed for this ${o.stage}:\n\n• ${issues.join('\n• ')}\n\nApprove and continue?`)) throw new Error('Not approved – nothing was saved');
  const ap={by:salesApprover?.username||S.settings?.auditUser||'(no user label)',on:today(),stage:o.stage,issues};
  auditLog('approval',o.ref||o.stage,`${issues.join(' | ')} — approved by ${ap.by}`);
  return ap;
}

/* ---------- sales order straight from a quotation (customer PO optional) ---------- */
function createSOFromQuote(d){
  const q=S.quotations.find(x=>x.id===d.qtId); if(!q) throw new Error('Select a quotation');
  if(!['approved','accepted','sent'].includes(docStatus(q))||d.accepted!=='yes')throw Error('Confirm customer acceptance of an approved quotation');
  if(S.customerPos.some(p=>p.quotationId===q.id&&wfNotCancelled(p)))throw Error('Use the already registered customer PO for this quotation');
  if(q.validUntil&&d.date>q.validUntil)throw Error('Quotation expired; revise it first');
  const used=S.salesOrders.find(s=>s.quotationId===q.id&&wfNotCancelled(s)); if(used) throw new Error(`${q.no} is already converted to sales order ${used.no}`);
  if(!validDate(d.date)) throw new Error('Order date is required');
  const ref=String(d.custPoNo||'').trim();
  if(ref&&S.salesOrders.some(s=>s.customerId===q.customerId&&String(s.cpoNo||'').toLowerCase()===ref.toLowerCase())) throw new Error(`Customer PO ${ref} is already used on another sales order`);
  const base=(q.lines||[]).filter(l=>Number(l.qty)>0);
  if(!base.length) throw new Error(`${q.no} has no lines to order`);
  const fallback=base.find(l=>l.account)?.account||(acc('4000')?'4000':'');
  const lines=[];
  base.forEach(l=>{ lines.push({...l}); const m=r2(Number(l.mob)||0); if(m>0) lines.push({desc:'MOB / DEMOB – '+l.desc,descAr:'',itemId:'',account:l.account||fallback,cat:l.cat,reason:l.reason||'',unit:'LUMP',qty:1,price:m}); });
  if(Number(q.transport)>0) lines.push({desc:'Transportation charges',descAr:'رسوم النقل',itemId:'',account:fallback,cat:'S',reason:'',unit:'LUMP',qty:1,price:r2(q.transport)});
  const c0=calcLines(lines.map(l=>({...l,qty:Number(l.qty),price:Number(l.price),cat:l.cat||'S'})));
  if(d.gate) g1SalesGate({customerId:q.customerId,total:c0.total,stage:'sales order',ref:q.no,checkPrice:false});
  const no=nextNo('SO',d.date||today());
  const so={id:no,no,date:d.date,plannedFrom:d.date,status:'draft',kind:q.kind==='MT'?'materials':'service',payTerms:q.payTerms||'',projectId:q.projectId||'',customerId:q.customerId,cpoId:'',cpoNo:ref,quotationId:q.id,quotationNo:q.no,note:String(d.note||''),conditions:q.conditions||'',
    lines:lines.map((l,i)=>({id:`${no}-L${i+1}`,cpoLineId:null,itemId:l.itemId||'',desc:l.desc,descAr:l.descAr||'',account:String(l.account||''),cat:l.cat||'S',reason:l.reason||'',unit:l.unit||'EA',qty:Number(l.qty),price:Number(l.price),disc:l.disc||0,listPrice:l.listPrice||null,invoicedQty:0}))};
  const c=calcLines(so.lines); so.net=c.net; so.vat=c.vat; so.total=c.total;
  S.salesOrders.push(so); auditLog('sales order',so.no,`Created from ${q.no}${ref?' · customer PO '+ref:' · no customer PO'}`);
  return so;
}
function g1SaveSOFromQt(e){ e.preventDefault(); const f=Object.fromEntries(new FormData(e.target));
  try{ let so; atomicRun(()=>{ so=createSOFromQuote({...f,gate:true}); }); ui.newOpen.so=false; save(); render(); toast(`Sales order ${so.no} created from quotation`); }catch(err){ toast(err.message,true); } return false; }
function g1SoFromQtForm(){
  const qs=S.quotations.filter(q=>!S.salesOrders.some(s=>s.quotationId===q.id&&wfNotCancelled(s))&&['approved','accepted','sent'].includes(docStatus(q)));
  return `<div class="card" style="margin-top:10px"><h3>${ERPText.markupLabel("From a quotation (customer PO optional)")}</h3>
    <form class="grid" onsubmit="return g1SaveSOFromQt(event)">
      <label>${ERPText.markupLabel("Quotation")}<select name="qtId" required><option value="">${ERPText.markupLabel("Select…")}</option>${qs.slice().reverse().map(q=>`<option value="${q.id}" ${draft.wfQuote===q.id?'selected':''}>${esc(q.no)} · ${esc(custName(q.customerId))} · ${fmt(q.total)}</option>`).join('')}</select></label>
      <label class="chk"><input type="checkbox" name="accepted" value="yes" required> Customer accepted quotation</label><label>Customer PO no. (optional)<input name="custPoNo" placeholder="Leave blank if the customer has not sent a PO"></label>
      <label>${ERPText.markupLabel("Order date")}<input type="date" name="date" value="${today()}" required></label>
      <label>${ERPText.markupLabel("Note")}<input name="note"></label>
      <div class="actions"><button>${ERPText.markupLabel("Create sales order")}</button></div></form></div>`;
}

/* ---------- back-to-back supplier PO from a sales order ---------- */
function g1SoSupplyPill(so){
  const need=so.lines.filter(l=>!/^MOB \/ DEMOB|^Transportation charges/.test(l.desc));
  if(!need.length) return '<span class="muted">—</span>';
  const cov=need.map(l=>Math.min(1,g1SoLinePO(l.id)/(Number(l.qty)||1)));
  const n=cov.reduce((a,x)=>a+x,0);
  if(n<=0) return soHasOpen(so)?'<span class="pill over">No supplier PO</span>':'<span class="muted">Not linked</span>';
  if(n>=need.length-1e-9) return ("<span class=\"pill paid\">"+ERPText.markupLabel("Ordered")+"</span>");
  return '<span class="pill partial">Partly ordered</span>';
}
function g1SoPO(soId){ if(!erpModuleWrite('purchase'))return toast('Purchase edit access is required.',true);if(!wfConfirmed(S.salesOrders.find(s=>s.id===soId)))return toast('Confirm sales order first',true);ui.g1po={soId}; go('so'); setTimeout(()=>document.getElementById('g1poCard')?.scrollIntoView({behavior:'smooth'}),30); }
function g1SoPOCard(){
  const so=ui.g1po&&S.salesOrders.find(s=>s.id===ui.g1po.soId); if(!so||!erpModuleWrite('purchase')) return '';
  const rows=so.lines.map(l=>{ const rem=q4(Number(l.qty)-g1SoLinePO(l.id)); const cost=prodOf(l.itemId)?.type==='material'?g1ItemCost(l.itemId):null;
    return `<tr><td>${esc(l.desc)}</td><td>${esc(l.unit||'')}</td><td class="n">${l.qty}</td><td class="n">${q4(l.qty-rem)}</td>
      <td class="n"><input type="number" name="q_${l.id}" value="${Math.max(0,rem)}" min="0" step="any" style="width:80px"></td>
      <td class="n"><input type="number" name="p_${l.id}" value="${cost||''}" min="0" step="0.01" style="width:100px" placeholder="${ERPText.markupLabel("Supplier price")}"></td>
      <td class="n">${fmt(l.price)}</td></tr>`; }).join('');
  return `<div class="card" id="g1poCard"><h3>${ERPText.markupLabel("Supplier PO for")} ${esc(so.no)} · ${esc(custName(so.customerId))}</h3>
    <p class="muted">Each line of the purchase order is linked to the sales order line, so the profit on the order and the lines still to buy are always known.</p>
    <form onsubmit="return g1SaveSoPO(event)"><input type="hidden" name="soId" value="${so.id}">
      <div class="grid"><label>${ERPText.markupLabel("Supplier")}<select name="supplierId" required><option value="">${ERPText.markupLabel("Select…")}</option>${partyChoices(S.suppliers).map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
      <label>${ERPText.markupLabel("PO date")}<input type="date" name="date" value="${today()}" required></label><label>${ERPText.markupLabel("Note")}<input name="note" value="Back-to-back for ${esc(so.no)}"></label></div>
      <table class="data"><tr><th>${ERPText.markupLabel("Line")}</th><th>${ERPText.markupLabel("Unit")}</th><th class="n">Sold</th><th class="n">Already on PO</th><th class="n">${ERPText.markupLabel("Order qty")}</th><th class="n">${ERPText.markupLabel("Supplier price")}</th><th class="n">Selling price</th></tr>${rows}</table>
      <div class="actions"><button>${ERPText.markupLabel("Create supplier PO")}</button><button type="button" class="ghost" onclick="ui.g1po=null;render()">${ERPText.markupLabel("Close")}</button></div></form></div>`;
}
function g1MakePO(supplierId,date,note,picks,extra){
  const po=createPurchaseOrder({supplierId,date,note,lines:picks.map(p=>({desc:p.desc,descAr:p.descAr||'',itemId:p.itemId||'',unit:p.unit||'EA',qty:p.qty,price:p.price,cat:p.cat||'S',reason:p.reason||'',account:''}))});
  po.lines.forEach((l,i)=>{ if(picks[i]&&picks[i].soLineId) l.soLineId=picks[i].soLineId; if(picks[i]?.id)l.rfqLineId=picks[i].id;if(picks[i]?.prfLineIndex!=null)l.prfLineIndex=picks[i].prfLineIndex; });
  Object.assign(po,extra||{});if(po.soId){const so=S.salesOrders.find(x=>x.id===po.soId);if(so){po.projectId=so.projectId||'';po.site=so.site||'';po.kind=so.kind||'materials';}} return po;
}
function g1SaveSoPO(e){ e.preventDefault(); const f=Object.fromEntries(new FormData(e.target));
  if(!erpModuleWrite('purchase')){toast('Purchase edit access is required.',true);return false;}
  try{ let po; atomicRun(()=>{
      const so=S.salesOrders.find(s=>s.id===f.soId); if(!so) throw new Error('Sales order not found');
      const picks=[]; so.lines.forEach(l=>{ const q=Number(f['q_'+l.id]||0); if(!(q>0)) return; if(q>Number(l.qty)-g1SoLinePO(l.id)+1e-9)throw Error('Supplier order exceeds remaining quantity: '+l.desc); const p=Number(f['p_'+l.id]);
        if(!(p>0)) throw new Error(`${l.desc}: enter the supplier price`);
        picks.push({desc:l.desc,descAr:l.descAr,itemId:l.itemId,unit:l.unit,qty:q,price:p,cat:l.cat,reason:l.reason,soLineId:l.id}); });
      if(!picks.length) throw new Error('Enter an order quantity on at least one line');
      po=g1MakePO(f.supplierId,f.date,f.note,picks,{soId:so.id,soNo:so.no});
      auditLog('purchase order',po.no,`Back-to-back for ${so.no}`); });
    ui.g1po=null; save(); render(); toast(`Supplier PO ${po.no} created`); }catch(err){ toast(err.message,true); } return false; }

/* ---------- purchase requests, RFQs and supplier price comparison ---------- */
ui.rfq=ui.rfq||{open:'',rows:[{desc:'',unit:'EA',qty:''}]};
function g1RfqFromSO(soId){
  if(!erpModuleWrite('purchase'))return toast('Purchase edit access is required.',true);
  const so=S.salesOrders.find(s=>s.id===soId); if(!so) return;
  try{ const r=atomicRun(()=>g1CreateRfq({soId,date:today(),note:`For ${so.no}`,lines:so.lines.filter(l=>!/^MOB \/ DEMOB|^Transportation charges/.test(l.desc)).map(l=>({desc:l.desc,descAr:l.descAr,itemId:l.itemId,unit:l.unit,qty:q4(Number(l.qty)-g1SoLinePO(l.id)),cat:l.cat,soLineId:l.id})).filter(l=>l.qty>0)}));
    ui.rfq.open=r.id; go('rfq'); toast(`${r.no} created`); }catch(err){ toast(err.message,true); }
}
function g1CreateRfq(d){
  const lines=(d.lines||[]).filter(l=>String(l.desc||'').trim()&&Number(l.qty)>0);
  if(!lines.length) throw new Error('Add at least one line with a quantity');
  if(!validDate(d.date)) throw new Error('Request date is required');
  S.rfqs=S.rfqs||[]; const so=d.soId?S.salesOrders.find(s=>s.id===d.soId):null;
  const no=nextNo('RFQ');
  const r={id:uid('rfq'),no,date:d.date,needBy:d.needBy||'',requestedBy:String(d.requestedBy||'').trim(),note:String(d.note||'').trim(),soId:so?so.id:'',soNo:so?so.no:'',status:'request',
    lines:lines.map((l,i)=>({id:`${no}-L${i+1}`,desc:String(l.desc).trim(),descAr:l.descAr||'',itemId:l.itemId||'',unit:l.unit||'EA',qty:Number(l.qty),cat:l.cat||'S',soLineId:l.soLineId||'',prfLineIndex:l.prfLineIndex})),quotes:[],poIds:[]};
  S.rfqs.push(r); auditLog('purchase request',no,`${r.lines.length} line(s)${so?' for '+so.no:''}`); return r;
}
function g1RfqSync(){ document.querySelectorAll('#g1rfqRows tr[data-i]').forEach(tr=>{ const r=ui.rfq.rows[+tr.dataset.i]; if(!r) return; ['desc','unit','qty'].forEach(k=>r[k]=tr.querySelector(`[name=${k}]`).value); }); }
function g1RfqAddRow(){ g1RfqSync(); ui.rfq.rows.push({desc:'',unit:'EA',qty:''}); render(); }
function g1SaveRfq(e){ e.preventDefault(); g1RfqSync(); const f=Object.fromEntries(new FormData(e.target));
  try{ const rows=ui.rfq.rows.map(r=>{ const it=S.items.find(i=>i.name===String(r.desc).trim()); return {...r,itemId:it?it.id:'',cat:it?it.cat:'S'}; });
    const r=g1CreateRfq({...f,lines:rows}); ui.rfq={open:r.id,rows:[{desc:'',unit:'EA',qty:''}]}; ui.newOpen.rfq=false; save(); render(); toast(`${r.no} saved`); }catch(err){ toast(err.message,true); } return false; }
function g1RfqAddSupplier(id,sid){ const r=(S.rfqs||[]).find(x=>x.id===id); if(!r||!sid) return; if(['closed','cancelled'].includes(r.status)){ toast('This request is already closed',true); return; }
  if(r.quotes.some(q=>q.supplierId===sid)){ toast('Supplier already added',true); return; }
  r.quotes.push({supplierId:sid,prices:{},lead:'',note:'',date:''}); if(r.status==='request') r.status='sent'; save(); render(); }
function g1RfqRemoveSupplier(id,sid){ const r=(S.rfqs||[]).find(x=>x.id===id); if(!r||['closed','cancelled'].includes(r.status)) return; r.quotes=r.quotes.filter(q=>q.supplierId!==sid); save(); render(); }
function g1SaveRfqPrices(e,id){ e.preventDefault(); const r=(S.rfqs||[]).find(x=>x.id===id); if(!r) return false; const f=Object.fromEntries(new FormData(e.target));
  try{ if(['closed','cancelled'].includes(r.status)) throw new Error('This request is already closed');
    r.quotes.forEach(q=>{ r.lines.forEach(l=>{ const v=f[`p_${q.supplierId}_${l.id}`]; if(v===''||v==null) delete q.prices[l.id]; else { const n=Number(v); if(!(n>=0)) throw new Error('Prices must be zero or more'); q.prices[l.id]=r2(n); } });
      q.lead=String(f[`lead_${q.supplierId}`]||''); q.note=String(f[`note_${q.supplierId}`]||''); q.date=today(); });
    auditLog('supplier quotes',r.no,'Prices updated'); save(); render(); toast('Supplier prices saved'); }catch(err){ toast(err.message,true); } return false; }
function g1RfqBest(r){ const best={}; r.lines.forEach(l=>{ let b=null; r.quotes.forEach(q=>{ const p=q.prices[l.id]; if(p!=null&&p>0&&(!b||p<b.p)) b={sid:q.supplierId,p}; }); best[l.id]=b; }); return best; }
function g1RfqOrder(id,mode){
  try{ const r=(S.rfqs||[]).find(x=>x.id===id); if(!r) throw new Error('Request not found'); if(r.status==='closed') throw new Error(`${r.no} has already been ordered`); if(r.status==='cancelled') throw new Error(`${r.no} is cancelled`);
    if(!erpModuleWrite('purchase')||r.prfId&&!erpModuleAction('purchase','approve'))throw Error('Purchase approval permission is required for linked requests');
    const best=g1RfqBest(r), groups={}, left=l=>Math.max(0,q4(l.qty-(S.purchaseOrders||[]).filter(p=>p.rfqId===r.id&&wfNotCancelled(p)).flatMap(p=>p.lines||[]).filter(x=>x.rfqLineId===l.id).reduce((n,x)=>n+wfNum(x.qty),0)));
    r.lines.forEach(l=>{ const qty=left(l);if(!(qty>0))return;let sid,p; if(mode==='best'){ if(!best[l.id]) return; sid=best[l.id].sid; p=best[l.id].p; } else { sid=mode; p=(r.quotes.find(q=>q.supplierId===sid)||{prices:{}}).prices[l.id]; if(!(p>0)) return; }
      if(l.soLineId){const sl=findSOLine(l.soLineId);if(!sl||qty>sl.qty-g1SoLinePO(sl.id)+1e-9)throw Error('RFQ quantity exceeds remaining sales order: '+l.desc);}(groups[sid]=groups[sid]||[]).push({...l,qty,price:p}); });
    if(!Object.keys(groups).length) throw new Error('No supplier prices to order from yet');
    const missing=r.lines.filter(l=>left(l)>0&&!Object.values(groups).some(g=>g.some(x=>x.id===l.id)));
    if(missing.length&&!confirm(`${missing.length} line(s) have no price and will not be ordered: ${missing.map(l=>l.desc).join(', ')}. Continue?`)) return;
    const made=[]; atomicRun(()=>{ Object.entries(groups).forEach(([sid,ls])=>{ const po=g1MakePO(sid,today(),`From ${r.no}${r.soNo?' · for '+r.soNo:''}`,ls,{rfqId:r.id,rfqNo:r.no,soId:r.soId||'',soNo:r.soNo||''}); made.push(po.no); r.poIds.push(po.id); });
      r.status=r.lines.every(l=>left(l)<=0)?'closed':'partial';if(r.status==='closed')r.closedOn=today();
      if(r.prfId){const req=(S.purchaseRequests||[]).find(x=>x.id===r.prfId);if(!req||req.status!=='rfq'||req.rfqId!==r.id)throw Error('Purchase request linkage is invalid');req.status=r.status==='closed'?'ordered':'rfq';req.poId=r.poIds[0];req.poNo=made.join(', ');r.poIds.forEach(pid=>{const po=S.purchaseOrders.find(x=>x.id===pid);if(po){po.prfId=req.id;po.prfNo=req.no;}});}
      auditLog('purchase request',r.no,`Ordered: ${made.join(', ')}`); });
    save(); render(); toast(`Purchase order(s) created: ${made.join(', ')}`);
  }catch(err){ toast(err.message,true); }
}
function g1RfqPrint(id,sid,preview=false){
  const r=(S.rfqs||[]).find(x=>x.id===id); if(!r) return; const su=S.suppliers.find(s=>s.id===sid)||{};
  dxOpen(r.no,`<h1>REQUEST FOR QUOTATION | طلب عرض سعر</h1>
  ${dxKV([[{k:'RFQ no. | رقم الطلب'},{v:`<b>${esc(r.no)}</b>`},{k:'Date | التاريخ'},{v:qtDMY(r.date)}],[{k:'To supplier | إلى المورد'},{v:esc(su.name||'All invited suppliers')},{k:'Needed by | مطلوب بتاريخ'},{v:r.needBy?qtDMY(r.needBy):'—'}]])}
  <div class="sec">ITEMS REQUESTED | المواد المطلوبة</div>
  <table class="grid"><tr><th class="c" style="width:6%">#</th><th>Description | الوصف</th><th class="c" style="width:12%">Unit | الوحدة</th><th class="c" style="width:12%">Qty | الكمية</th><th style="width:20%">Unit price (excl. VAT) | سعر الوحدة</th></tr>
  ${r.lines.map((l,i)=>`<tr><td class="c">${i+1}</td><td>${esc(l.desc)}</td><td class="c">${esc(l.unit)}</td><td class="c">${l.qty}</td><td></td></tr>`).join('')}</table>
  <p>Please quote your best price excluding VAT, delivery time, validity and payment terms. Include SABER certificate details for regulated products. | يرجى تقديم أفضل سعر غير شامل الضريبة مع مدة التوريد وصلاحية العرض وشروط الدفع.</p>
  ${r.note?`<p><b>Notes:</b> ${esc(r.note)}</p>`:''}
  ${dxSig(['Requested by | مقدم الطلب','Approved by | الاعتماد'])}`,preview);
}
function vRFQ(){
  const open=!!ui.newOpen.rfq, names=[...new Set(itemsForPick().map(i=>i.name).filter(Boolean))];
  const form=open?`<div class="card"><h3>${ERPText.markupLabel("New purchase request")}</h3><p class="muted">List what needs to be bought. Then add suppliers, enter their prices and order from the best one. Use <b>${ERPText.markupLabel("Request prices")}</b> on a sales order to fill this in automatically.</p>
    <form onsubmit="return g1SaveRfq(event)"><div class="grid"><label>${ERPText.markupLabel("Request date")}<input type="date" name="date" value="${today()}" required></label><label>${ERPText.markupLabel("Needed by")}<input type="date" name="needBy"></label>
      <label>${ERPText.markupLabel("Requested by")}<input name="requestedBy"></label><label>${ERPText.markupLabel("Note")}<input name="note"></label></div>
      <datalist id="g1rfqItems">${names.map(n=>`<option value="${esc(n)}">`).join('')}</datalist>
      <table class="data" id="g1rfqRows"><tr><th>#</th><th>${ERPText.markupLabel("Description")}</th><th>${ERPText.markupLabel("Unit")}</th><th>${ERPText.markupLabel("Qty")}</th></tr>${ui.rfq.rows.map((r,i)=>`<tr data-i="${i}"><td>${i+1}</td><td><input name="desc" list="g1rfqItems" value="${esc(r.desc)}" style="min-width:260px"></td><td><input name="unit" value="${esc(r.unit)}" style="width:70px"></td><td><input name="qty" type="number" min="0" step="any" value="${esc(r.qty)}" style="width:90px"></td></tr>`).join('')}</table>
      <div class="actions"><button type="button" class="ghost" onclick="g1RfqAddRow()">${ERPText.markupLabel("+ Add line")}</button><button>${ERPText.markupLabel("Save request")}</button><button type="button" class="ghost" onclick="ui.newOpen.rfq=false;render()">${ERPText.markupLabel("Cancel")}</button></div></form></div>`:'';
  const list=(S.rfqs||[]).slice().reverse().map(r=>`<tr><td>${esc(r.no)}</td><td>${r.date}</td><td>${esc(r.soNo||'—')}</td><td class="n">${r.lines.length}</td><td class="n">${r.quotes.length}</td>
    <td>${r.status==='closed'?("<span class=\"pill paid\">"+ERPText.markupLabel("Ordered")+"</span>"):r.status==='partial'?'<span class="pill partial">Partially ordered</span>':r.status==='sent'?'<span class="pill partial">Waiting for prices</span>':("<span class=\"pill open\">"+ERPText.markupLabel("Request")+"</span>")}</td>
    <td>${(r.poIds||[]).map(id=>esc((S.purchaseOrders.find(p=>p.id===id)||{}).no||id)).join(', ')||'—'}</td>
    <td class="inline">${erpPreviewButton("g1RfqPrint(this.dataset.id,null,true)",r.id)}<button class="ghost" onclick="ui.rfq.open='${r.id}';render()">${ERPText.markupLabel("Open")}</button></td></tr>`).join('')||'<tr><td colspan="8" class="muted">No purchase requests yet</td></tr>';
  const r=(S.rfqs||[]).find(x=>x.id===ui.rfq.open);
  let cmp='';
  if(r){
    const best=g1RfqBest(r), closed=['closed','cancelled'].includes(r.status);
    const head=r.quotes.map(q=>`<th class="n">${esc((S.suppliers.find(s=>s.id===q.supplierId)||{}).name||'?')}<br>${closed?'':`${erpPreviewButton(`g1RfqPrint('${r.id}','${q.supplierId}',true)`)}<button type="button" class="ghost" onclick="g1RfqPrint('${r.id}','${q.supplierId}')">${ERPText.markupLabel("Print RFQ")}</button> <button type="button" class="ghost" onclick="g1RfqRemoveSupplier('${r.id}','${q.supplierId}')">✕</button>`}</th>`).join('');
    const body=r.lines.map(l=>`<tr><td>${esc(l.desc)}</td><td>${esc(l.unit)}</td><td class="n">${l.qty}</td>${r.quotes.map(q=>{ const p=q.prices[l.id]; const isB=best[l.id]&&best[l.id].sid===q.supplierId;
      return `<td class="n" style="${isB?'background:#E7F6EC;font-weight:bold':''}">${closed?(p!=null?fmt(p):'—'):`<input type="number" min="0" step="0.01" name="p_${q.supplierId}_${l.id}" value="${p??''}" style="width:95px">`}</td>`; }).join('')}</tr>`).join('');
    const tots=r.quotes.map(q=>{ const quoted=r.lines.filter(l=>q.prices[l.id]!=null); return `<td class="n"><b>${fmt(r2(quoted.reduce((a,l)=>a+q.prices[l.id]*l.qty,0)))}</b><br><span class="muted">${quoted.length}/${r.lines.length} ${ERPText.markupLabel("lines")}</span></td>`; }).join('');
    const meta=r.quotes.map(q=>`<td>${closed?esc(q.lead||''):`<input name="lead_${q.supplierId}" value="${esc(q.lead||'')}" placeholder="e.g. 7 days" style="width:95px">`}</td>`).join('');
    const bestTot=r2(r.lines.reduce((a,l)=>a+(best[l.id]?best[l.id].p*l.qty:0),0));
    cmp=`<div class="card"><h3>${esc(r.no)} · price comparison ${r.soNo?'· for '+esc(r.soNo):''}</h3>
      ${closed?'':`<div class="bar"><label>${ERPText.markupLabel("Add supplier")}<select onchange="g1RfqAddSupplier('${r.id}',this.value)"><option value="">${ERPText.markupLabel("Select…")}</option>${S.suppliers.filter(s=>!r.quotes.some(q=>q.supplierId===s.id)).map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label></div>`}
      ${r.quotes.length?`<form onsubmit="return g1SaveRfqPrices(event,'${r.id}')"><table class="data"><tr><th>${ERPText.markupLabel("Item")}</th><th>${ERPText.markupLabel("Unit")}</th><th class="n">${ERPText.markupLabel("Qty")}</th>${head}</tr>${body}
        <tr><td colspan="3"><b>Total (excl. VAT)</b></td>${tots}</tr><tr><td colspan="3">Delivery time</td>${meta}</tr></table>
        <p class="muted">The lowest price on each line is highlighted. Best-price total: <b>${fmt(bestTot)}</b></p>
        ${closed?'':`<div class="actions"><button>${ERPText.markupLabel("Save prices")}</button><button type="button" onclick="g1RfqOrder('${r.id}','best')">${ERPText.markupLabel("Create PO(s) at best price per line")}</button>${r.quotes.map(q=>`<button type="button" class="ghost" onclick="g1RfqOrder('${r.id}','${q.supplierId}')">${ERPText.markupLabel("Order all from")} ${esc((S.suppliers.find(s=>s.id===q.supplierId)||{}).name||'')}</button>`).join('')}</div>`}</form>`
      :'<p class="muted">Add the suppliers you are asking for prices.</p>'}
      <div class="actions"><button type="button" class="ghost" onclick="ui.rfq.open='';render()">${ERPText.markupLabel("Close")}</button></div></div>`;
  }
  return `<div class="pagehead"><button class="newbtn" onclick="ui.newOpen.rfq=${open?'false':'true'};render()">${open?ERPText.text("Close"):ERPText.text("New")}</button><h2>${ERPText.markupLabel("Purchase requests &amp; RFQs")}</h2></div>${form}${cmp}
    <div class="card">${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("No.")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Sales order")}</th><th class="n">${ERPText.markupLabel("Lines")}</th><th class="n">${ERPText.markupLabel("Suppliers")}</th><th>${ERPText.markupLabel("Status")}</th><th>${ERPText.markupLabel("Purchase orders")}</th><th></th></tr>${list}</table></div>`;
}

/* ---------- receipts against PO and three-way match ---------- */
ui.grn=ui.grn||{poId:''};
function wfReceiptRemaining(order,line){return Math.max(0,q4(Number(line.qty)-g1PoLineReceived(line.id)-wfSupplierEvidence(order,line)));}
function g1SaveGrn(e){ e.preventDefault(); if(!erpModuleWrite('purchase'))return toast('Purchase edit access is required.',true); const f=Object.fromEntries(new FormData(e.target));
  try{ let g; atomicRun(()=>{
      const po=S.purchaseOrders.find(p=>p.id===f.poId); if(!po||!wfConfirmed(po)) throw new Error('Select an approved purchase order');
      if(!validDate(f.date)) throw new Error('Receipt date is required');
      const lines=[]; po.lines.forEach(l=>{ const q=Number(f['q_'+l.id]||0); if(!(q>0)) return; const rem=wfReceiptRemaining(po,l);
        if(q>rem+1e-9) throw new Error(`${l.desc}: ${q} is more than the ${rem} still to receive on ${po.no}`); lines.push({poLineId:l.id,qty:q}); });
      if(!lines.length) throw new Error('Enter a received quantity on at least one line');
      S.poReceipts=S.poReceipts||[]; const no=nextNo('GRN');
      g={id:uid('grn'),no,date:f.date,poId:po.id,poNo:po.no,supplierId:po.supplierId,ref:String(f.ref||'').trim(),direct:f.direct==='yes',dnNo:String(f.dnNo||'').trim(),note:String(f.note||'').trim(),lines};
      g.stockWh=f.stockWh; materialMove(g,true,f); S.poReceipts.push(g); auditLog('goods receipt',no,`Against ${po.no}${g.direct?' · delivered direct to customer site':''}`); });
    ui.grn={poId:''}; save(); render(); toast(`${g.no} recorded`); }catch(err){ toast(err.message,true); } return false; }
function receiptBilled(g){
 return !!g.billId||(S.bills||[]).some(b=>b.poId&&b.poId===g.poId&&(b.lines||[]).some(l=>l.poLineId&&(g.lines||[]).some(row=>row.poLineId===l.poLineId)));
}
function g1DeleteGrn(id){if(!canDeleteShipment())return toast('Administrator access required',true); if(!erpModuleWrite('purchase'))return toast('Purchase edit access is required.',true); const g=(S.poReceipts||[]).find(x=>x.id===id); if(!g) return;
  const po=S.purchaseOrders.find(p=>p.id===g.poId);
  const bad=receiptBilled(g)||po&&g.lines.some(l=>{ const pl=po.lines.find(x=>x.id===l.poLineId); return pl&&(pl.billedQty||0)>q4(g1PoLineReceived(pl.id)+wfSupplierEvidence(po,pl)-l.qty)+1e-9; });
  if(bad){ toast('This receipt is already matched to a supplier bill and cannot be deleted',true); return; }
  if(!confirm(`Delete receipt ${g.no}?`)) return; try{atomicRun(()=>{materialReverse(g); S.poReceipts=S.poReceipts.filter(x=>x!==g); auditLog('delete goods receipt',g.no,'Deleted');}); render();}catch(err){toast(err.message,true);} }
function g1MatchRows(){
  const out=[]; (S.purchaseOrders||[]).forEach(po=>{ if(po.status==='cancelled') return; po.lines.forEach(l=>{ const o=Number(l.qty)||0, r=g1PoLineReceived(l.id), s=wfSupplierEvidence(po,l), b=Number(l.billedQty)||0, matched=q4(r+s);
    let st='OK', cls='paid';
    if(b>matched+1e-9){ st='Billed above recorded evidence'; cls='over'; }
    else if(matched>o+1e-9){ st='Recorded evidence exceeds ordered quantity'; cls='over'; }
    else if(matched>b+1e-9){ st='Received or accepted, not billed'; cls='partial'; }
    else if(matched<o-1e-9&&b<o-1e-9){ st=matched>0?'Partly matched':'Awaiting evidence'; cls='open'; }
    out.push({po,l,o,r,s,b,st,cls}); }); }); return out;
}
function vGRN(){
  const openPOs=S.purchaseOrders.filter(p=>wfConfirmed(p)&&p.lines.some(l=>wfReceiptRemaining(p,l)>0));
  const po=S.purchaseOrders.find(p=>p.id===ui.grn.poId&&wfConfirmed(p));
  const form=`<div class="card"><h3>${ERPText.markupLabel("Record a receipt against a purchase order")}</h3>

    <label>${ERPText.markupLabel("Purchase order")}<select onchange="ui.grn.poId=this.value;render()"><option value="">${ERPText.markupLabel("Select…")}</option>${openPOs.map(p=>`<option value="${p.id}" ${p.id===ui.grn.poId?'selected':''}>${esc(p.no)} · ${esc((S.suppliers.find(s=>s.id===p.supplierId)||{}).name||'')}${p.soNo?' · for '+esc(p.soNo):''}</option>`).join('')}</select></label>
    ${po?`<form onsubmit="return g1SaveGrn(event)"><input type="hidden" name="poId" value="${po.id}"><div class="grid">
      <label>${ERPText.markupLabel("Receipt date")}<input type="date" name="date" value="${today()}" required></label>${po.lines.some(l=>prodOf(l.itemId)?.type==='material')?materialWhField():''}<label>Supplier delivery note / waybill no.<input name="ref"></label>
      <label class="chk"><input type="checkbox" name="direct" value="yes" ${po.soId?'checked':''}> Delivered directly to the customer's site</label><label>Our delivery note no. (if any)<input name="dnNo"></label><label>${ERPText.markupLabel("Note")}<input name="note"></label></div>
      <table class="data"><tr><th>${ERPText.markupLabel("Line")}</th><th>${ERPText.markupLabel("Unit")}</th><th class="n">${ERPText.markupLabel("Ordered")}</th><th class="n">Received so far</th><th class="n">Received now</th></tr>
      ${po.lines.map(l=>{ const rec=g1PoLineReceived(l.id), rem=wfReceiptRemaining(po,l),it=prodOf(l.itemId); return `<tr><td>${esc(l.desc)}${rem&&it?.trackLot?'<label>Lot / الدفعة<input name="lot_'+esc(l.id)+'"></label>':''}${rem&&it?.trackSerial?'<label>Serials / الأرقام التسلسلية<input name="sn_'+esc(l.id)+'"></label>':''}</td><td>${esc(l.unit||'')}</td><td class="n">${l.qty}</td><td class="n">${rec}</td><td class="n">${rem>0?`<input type="number" name="q_${l.id}" value="${rem}" min="0" max="${rem}" step="any" style="width:90px">`:'—'}</td></tr>`; }).join('')}</table>
      <div class="actions"><button>${ERPText.markupLabel("Save receipt")}</button></div></form>`:''}</div>`;
  const list=(S.poReceipts||[]).slice().reverse().map(g=>`<tr><td>${esc(g.no)}</td><td>${g.date}</td><td>${esc(g.poNo)}</td><td>${esc((S.suppliers.find(s=>s.id===g.supplierId)||{}).name||'')}</td><td>${esc(g.ref||'')}</td><td>${g.direct?'Customer site':'Our yard'}</td><td class="n">${g.lines.reduce((a,l)=>a+l.qty,0)}</td><td>${erpPreviewButton("previewGoodsReceipt(this.dataset.id)",g.id)}${canDeleteShipment()&&!receiptBilled(g)?`<button class="ghost btn-del" onclick="g1DeleteGrn(${jsAttrString(g.id)})">${ERPText.markupLabel("Delete")}</button>`:''}</td></tr>`).join('')||'<tr><td colspan="8" class="muted">No receipts yet</td></tr>';
  const m=g1MatchRows().filter(x=>x.st!=='OK'||x.r>0||x.s>0||x.b>0);
  const match=m.map(x=>`<tr><td>${esc(x.po.no)}</td><td>${esc(x.l.desc)}</td><td class="n">${x.o}</td><td class="n">${x.r}</td><td class="n">${x.s}</td><td class="n">${x.b}</td><td class="n">${fmt(x.l.price)}</td><td><span class="pill ${x.cls}">${x.st}</span></td></tr>`).join('')||'<tr><td colspan="8" class="muted">Nothing to match yet</td></tr>';
  return `<div class="pagehead"><h2>${ERPText.markupLabel("Receipts against PO")}</h2></div>${form}
    <div class="card"><h3>${ERPText.markupLabel("Receipts")}</h3>${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("No.")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("PO")}</th><th>${ERPText.markupLabel("Supplier")}</th><th>Supplier ref.</th><th>Delivered to</th><th class="n">${ERPText.markupLabel("Qty")}</th><th></th></tr>${list}</table></div>
    <div class="card"><h3>${ERPText.markupLabel("Three-way match · PO, receipt, supplier bill")}</h3><p class="muted">The bill price always comes from the PO. Quantities are compared line by line.</p>
      <table class="data"><tr><th>${ERPText.markupLabel("PO")}</th><th>${ERPText.markupLabel("Line")}</th><th class="n">${ERPText.markupLabel("Ordered")}</th><th class="n">${ERPText.markupLabel("Received")}</th><th class="n">Approved service</th><th class="n">Billed</th><th class="n">PO price</th><th>${ERPText.markupLabel("Status")}</th></tr>${match}</table></div>`;
}

/* ---------- delivery notes: SO line links, partial delivery, status, POD, trips ---------- */
function g1DnCheckQty(rows,editId){
  const per={}; rows.forEach(r=>{ if(r.soLineId) per[r.soLineId]=q4((per[r.soLineId]||0)+Number(r.qty)); });
  Object.entries(per).forEach(([lid,q])=>{ const l=findSOLine(lid); if(!l) return;
    const other=g1SoLineReserved(lid,editId);
    const left=q4(Number(l.qty)-other); if(q>left+1e-9) throw new Error(`${l.desc}: delivering ${q} but only ${left} is left to deliver on the sales order`); });
}
function g1DnStatus(id,st){
  const d=(S.deliveryNotes||[]).find(x=>x.id===id); if(!d) return;
  if(!erpModuleWrite('sales'))return toast('Sales edit access is required.',true);
  try{atomicRun(()=>{if(!G1_DN_ST.some(([k])=>k===st))throw Error('Invalid delivery status');if(!['delivered','pod'].includes(st)&&(d.billedInvId||d.invId||wfEvidenceUsed('dn',d.id))) throw new Error(`${d.no} is already invoiced and cannot be cancelled.`);
    if(g1DnSt(d)==='cancelled'&&st!=='cancelled')g1DnCheckQty(d.rows||[],d.id);
    if(st==='pod'&&!(d.receivedBy&&d.receivedOn)){ const who=prompt('Proof of delivery: received by (name)',d.receivedBy||''); if(!who) throw new Error('Receiver name is needed for proof of delivery'); const on=prompt('Received on (YYYY-MM-DD)',d.receivedOn||today()); if(!validDate(on)) throw new Error('Enter a valid date'); d.receivedBy=who.trim(); d.receivedOn=on; d.podRef=d.podRef||(prompt('Signed copy reference (optional)','')||''); }
    if(st==='delivered'||st==='pod') d.deliveredOn=d.deliveredOn||today();
    if(['delivered','pod'].includes(st)&&d.soId){const so=S.salesOrders.find(s=>s.id===d.soId);if(so)wfExecutionDate(so,d.deliveredOn||d.date);}
    const old=g1DnStLabel(d),prior=g1DnSt(d); d.status=st; if(d.physicalId||!['delivered','pod'].includes(prior))materialMove(d,false); auditLog('delivery status',d.no,`${old} → ${g1DnStLabel(d)}`);});render(); }catch(err){ toast(err.message,true); render(); }
}
function g1TripStatus(trip,st){if(!erpModuleWrite('sales'))return toast('Sales edit access is required.',true);if(!['planned','loaded','transit','delivered'].includes(st))return toast('Invalid trip status',true);try{atomicRun(()=>{(S.deliveryNotes||[]).filter(d=>(d.tripNo||'')===trip&&!['cancelled','pod'].includes(g1DnSt(d))).forEach(d=>{if(!['delivered','pod'].includes(st)&&(d.billedInvId||d.invId||wfEvidenceUsed('dn',d.id)))throw Error('Invoiced delivery cannot be moved back');const prior=g1DnSt(d);d.status=st;if(st==='delivered')d.deliveredOn=d.deliveredOn||today();if(d.physicalId||!['delivered','pod'].includes(prior))materialMove(d,false);});auditLog('trip status',trip,st);});render();}catch(e){render();toast(e.message,true);} }
function g1DnInvoice(id){
  if(!erpModuleWrite('sales'))return toast('Sales edit access is required.',true);
  const d=(S.deliveryNotes||[]).find(x=>x.id===id); if(!d) return;
  try{ if(!d.soId) throw new Error('Only delivery notes made from a sales order can be invoiced from here');
    if(d.invId||wfDnReady(d)<=0) throw new Error(`${d.no} has no remaining confirmed delivery to invoice`);
    if(!['delivered','pod'].includes(g1DnSt(d))) throw new Error('Confirm actual delivery first');
    const q={}; d.rows.forEach(r=>{ if(r.soLineId) q[r.soLineId]=q4((q[r.soLineId]||0)+Number(r.qty)); }); Object.keys(q).forEach(lid=>q[lid]=Math.max(0,q4(q[lid]-wfEvidenceAllocated('dn',d.id,lid))));
    view='inv'; ui.newOpen={inv:true}; draft={so:d.soId,po:'',cpo:'',dnInv:d.id,dnQ:q}; render(); }catch(err){ toast(err.message,true); }
}
function g1InvDefault(so,l,rem,def){
  if(draft.dnQ&&draft.so===so.id) return Math.max(0,Math.min(rem,draft.dnQ[l.id]||0,wfReadySales(so,l)));
  if(g1Cfg().deliveredOnly) return Math.max(0,Math.min(def,wfReadySales(so,l)));
  return def;
}
function g1DnExtraFields(v){
  const dv=S.g1Vehicles||[], dd=S.g1Drivers||[];
  return `<label>Waybill no.<input name="waybill" value="${esc(v.waybill||'')}"></label>
      <label>Trip no.<input name="tripNo" value="${esc(v.tripNo||'')}" placeholder="Group several delivery notes"></label>
      <label>${ERPText.markupLabel("Status")}<select name="status">${G1_DN_ST.filter(x=>x[0]!=='cancelled').map(([k,l])=>`<option value="${k}" ${g1DnSt(v)===k?'selected':''}>${l}</option>`).join('')}</select></label>
      <label>POD · received by<input name="receivedBy" value="${esc(v.receivedBy||'')}"></label>
      <label>POD · received on<input type="date" name="receivedOn" value="${esc(v.receivedOn||'')}"></label>
      <label>POD · signed copy ref.<input name="podRef" value="${esc(v.podRef||'')}"></label>
      <datalist id="g1Veh">${dv.map(x=>`<option value="${esc(x.plate)}">${esc(x.type||'')}</option>`).join('')}</datalist>
      <datalist id="g1Drv">${dd.map(x=>`<option value="${esc(x.name)}">${esc(x.idNo||'')}</option>`).join('')}</datalist>`;
}
function g1FillDriver(inp){ const d=(S.g1Drivers||[]).find(x=>x.name===inp.value); if(d){ const f=inp.form.elements.driverId; if(f&&!f.value) f.value=d.idNo||''; } }
function g1BackorderCard(){
  const rows=[]; S.salesOrders.filter(wfConfirmed).forEach(so=>dnOrderLines(so).forEach(l=>{ const del=g1SoLineDelivered(l.id), bal=q4(Number(l.qty)-del);
    if(bal>0&&(del>0||g1SoHasDN(so))) rows.push(`<tr><td>${esc(so.no)}</td><td>${esc(custName(so.customerId))}</td><td>${esc(l.desc)}</td><td class="n">${l.qty}</td><td class="n">${del}</td><td class="n"><b>${bal}</b></td><td>${erpModuleWrite('sales')&&dnRemaining(l)>0?`<button class="ghost" onclick="soNewDelivery('${so.id}')">${ERPText.markupLabel("Deliver balance")}</button>`:''}</td></tr>`); }));
  return `<div class="card"><h3>${ERPText.markupLabel("Backorders · ordered but not yet delivered")}</h3><table class="data"><tr><th>${ERPText.markupLabel("Sales order")}</th><th>${ERPText.markupLabel("Customer")}</th><th>${ERPText.markupLabel("Item")}</th><th class="n">${ERPText.markupLabel("Ordered")}</th><th class="n">${ERPText.markupLabel("Delivered")}</th><th class="n">${ERPText.markupLabel("Balance")}</th><th></th></tr>${rows.join('')||'<tr><td colspan="7" class="muted">No partly delivered orders</td></tr>'}</table></div>`;
}
function g1TripCard(){
  const trips={}; (S.deliveryNotes||[]).forEach(d=>{ if(d.tripNo) (trips[d.tripNo]=trips[d.tripNo]||[]).push(d); });
  const rows=Object.entries(trips).sort((a,b)=>b[1][0].date.localeCompare(a[1][0].date)).map(([t,ds])=>`<tr><td><b>${esc(t)}</b></td><td>${ds[0].date}</td><td>${esc([...new Set(ds.map(d=>d.vehicle).filter(Boolean))].join(', '))}</td><td>${esc([...new Set(ds.map(d=>d.driver).filter(Boolean))].join(', '))}</td><td>${ds.map(d=>esc(d.no)).join('<br>')}</td><td>${ds.map(g1DnPill).join(' ')}</td>
    <td>${erpModuleWrite('sales')?`<select onchange="if(this.value)g1TripStatus('${esc(t)}',this.value)"><option value="">Set status for trip…</option>${G1_DN_ST.filter(x=>!['cancelled','pod'].includes(x[0])).map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}</select>`:''}</td></tr>`).join('');
  return `<div class="card"><h3>${ERPText.markupLabel("Trips")}</h3><table class="data"><tr><th>${ERPText.markupLabel("Trip")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Vehicle")}</th><th>${ERPText.markupLabel("Driver")}</th><th>${ERPText.markupLabel("Delivery notes")}</th><th>${ERPText.markupLabel("Status")}</th><th></th></tr>${rows||'<tr><td colspan="7" class="muted">Give delivery notes the same trip no. to group them here</td></tr>'}</table></div>`;
}

/* ---------- sales settings, customer prices, drivers and vehicles ---------- */
function g1SaveCfg(e){ e.preventDefault(); const f=Object.fromEntries(new FormData(e.target));
  const n=(k,lo,hi)=>{ const v=Number(f[k]); if(!(v>=lo&&v<=hi)) throw new Error(`${k==='minMargin'?'Minimum margin':'Discount limit'} must be between ${lo} and ${hi}`); return v; };
  try{ const g={minMargin:n('minMargin',0,100),maxDisc:n('maxDisc',0,100),creditMode:f.creditMode==='block'?'block':'warn',deliveredOnly:f.deliveredOnly==='yes',receivedOnly:f.receivedOnly==='yes',allowDirectSO:f.allowDirectSO==='yes',allowDirectInvoice:f.allowDirectInvoice==='yes',allowDirectBill:f.allowDirectBill==='yes',billFileRequired:f.billFileRequired==='yes',...Object.fromEntries([['equipmentAccount','revenue'],['materialAccount','revenue'],['equipmentCostAccount','expense']].map(([k,type])=>[k,acc(String(f[k]||''))?.type===type?String(f[k]):'']))};
    const max=ERPFileRules.maximum,invoiceFiles=Object.fromEntries([['fileMB','Maximum file size'],['files','Maximum files at once'],['totalMB','Maximum total size']].map(([k,label])=>{const v=Number(f['if_'+k]);if(!(Number.isInteger(v)&&v>=1&&v<=max[k]))throw new Error(`${label} must be a whole number between 1 and ${max[k]}`);return [k,v];}));
    S.settings={...(S.settings||{}),g1:g,invoiceFiles}; S.invSettings=S.invSettings||{}; S.invSettings.nonStock=f.nonStock==='yes';
    if(f.costGuard)S.invSettings.costGuard=f.costGuard==='warn'?'warn':'block';
    auditLog('settings','sales & purchase controls',JSON.stringify({...g,nonStock:S.invSettings.nonStock})); save(); render(); toast('Controls saved'); }catch(err){ toast(err.message,true); } return false; }
function g1AddCustPrice(e){ e.preventDefault(); if(!erpModuleAction("sales","approve"))return; const f=Object.fromEntries(new FormData(e.target));
  try{ if(!f.customerId||!f.itemId) throw new Error('Choose a customer and a product'); const p=r2(Number(f.price)); if(!(p>0)) throw new Error('Enter a price above zero');
    S.custPrices=(S.custPrices||[]).filter(x=>!(x.customerId===f.customerId&&x.itemId===f.itemId)); S.custPrices.push({id:uid('cpr'),customerId:f.customerId,itemId:f.itemId,price:p,validTo:f.validTo||''});
    auditLog('customer price',custName(f.customerId),`${(S.items.find(i=>i.id===f.itemId)||{}).name}: ${fmt(p)}`); save(); render(); toast('Customer price saved'); }catch(err){ toast(err.message,true); } return false; }
function g1DelCustPrice(id){ if(!erpModuleAction("sales","approve"))return; S.custPrices=(S.custPrices||[]).filter(x=>x.id!==id); save(); render(); }
function g1AddMaster(e,kind){ e.preventDefault(); const f=Object.fromEntries(new FormData(e.target));
  if(kind==='drv'){ if(!String(f.name||'').trim()){ toast('Driver name is required',true); return false; } (S.g1Drivers=S.g1Drivers||[]).push({id:uid('drv'),name:f.name.trim(),idNo:String(f.idNo||'').trim(),phone:String(f.phone||'').trim()}); }
  else { if(!String(f.plate||'').trim()){ toast('Plate no. is required',true); return false; } (S.g1Vehicles=S.g1Vehicles||[]).push({id:uid('veh'),plate:f.plate.trim(),type:String(f.type||'').trim(),owner:String(f.owner||'').trim()}); }
  save(); render(); toast('Saved'); return false; }
function g1DelMaster(kind,id){ if(kind==='drv') S.g1Drivers=(S.g1Drivers||[]).filter(x=>x.id!==id); else S.g1Vehicles=(S.g1Vehicles||[]).filter(x=>x.id!==id); save(); render(); }
function vSalesCtl(){
  const c=g1Cfg(), ns=g1NonStock();
  const cp=(S.custPrices||[]).map(x=>`<tr><td>${esc(custName(x.customerId))}</td><td>${esc((S.items.find(i=>i.id===x.itemId)||{}).name||'?')}</td><td class="n">${fmt((S.items.find(i=>i.id===x.itemId)||{}).price||0)}</td><td class="n"><b>${fmt(x.price)}</b></td><td>${esc(x.validTo||'open')}</td><td><button class="ghost btn-del" onclick="g1DelCustPrice('${x.id}')">${ERPText.markupLabel("Remove")}</button></td></tr>`).join('')||'<tr><td colspan="6" class="muted">No customer prices yet</td></tr>';
  const drv=(S.g1Drivers||[]).map(x=>`<tr><td>${esc(x.name)}</td><td>${esc(x.idNo)}</td><td>${esc(x.phone)}</td><td><button class="ghost btn-del" onclick="g1DelMaster('drv','${x.id}')">${ERPText.markupLabel("Remove")}</button></td></tr>`).join('')||'<tr><td colspan="4" class="muted">No drivers yet</td></tr>';
  const veh=(S.g1Vehicles||[]).map(x=>`<tr><td>${esc(x.plate)}</td><td>${esc(x.type)}</td><td>${esc(x.owner)}</td><td><button class="ghost btn-del" onclick="g1DelMaster('veh','${x.id}')">${ERPText.markupLabel("Remove")}</button></td></tr>`).join('')||'<tr><td colspan="4" class="muted">No vehicles yet</td></tr>';
  return `<h2>${ERPText.markupLabel("Sales &amp; purchase controls")}</h2>
  <div class="card"><h3>${ERPText.markupLabel("Controls")}</h3><form class="g1-controls" onsubmit="return g1SaveCfg(event)">
    <section class="g1-control-group"><h4>${ERPText.markupLabel("Pricing & credit")}</h4><div class="grid">
    <label>Minimum margin % (warn below)<input type="number" name="minMargin" min="0" max="100" step="0.1" value="${c.minMargin}"></label>
    <label>Discount limit % (approval above)<input type="number" name="maxDisc" min="0" max="100" step="0.1" value="${c.maxDisc}"></label>
    <label>Credit limit / overdue check<select name="creditMode"><option value="warn" ${c.creditMode==='warn'?'selected':''}>Warn and ask for approval</option><option value="block" ${c.creditMode==='block'?'selected':''}>Block</option></select></label>
    </div></section><section class="g1-control-group"><h4>${ERPText.markupLabel("Document prerequisites")}</h4><div class="grid g1-options">${[['equipmentAccount','Equipment sales account (all equipment invoices)','By product and machine type'],['materialAccount','Material sales account (all material invoices)','By product'],['equipmentCostAccount','Equipment cost account (all equipment vendor bills)','By product and bill line','expense']].map(([k,label,none,type='revenue'])=>`<label>${ERPText.markupLabel(label)}<select name="${k}"><option value="">${ERPText.markupLabel(none)}</option>${S.coa.filter(a=>a.type===type&&(a.active!==false||a.code===c[k])).map(a=>`<option value="${esc(a.code)}" ${a.code===c[k]?'selected':''}>${esc(a.code+' · '+a.name)}</option>`).join('')}</select></label>`).join('')}<label class="chk"><input type="checkbox" name="deliveredOnly" value="yes" ${c.deliveredOnly?'checked':''}> Invoice only confirmed delivery / approved service evidence</label>
    <label class="chk"><input type="checkbox" name="receivedOnly" value="yes" ${c.receivedOnly?'checked':''}> Require matched purchase receipts / approved service evidence</label>
    <label class="chk"><input type="checkbox" name="billFileRequired" value="yes" ${c.billFileRequired!==false?'checked':''}> ${ERPText.markupLabel("Require the vendor's invoice file to post a vendor bill")}</label>
    </div><p class="muted" style="margin:2px 0 8px">Material products are always delivered before they are invoiced, whatever this setting. A direct purchase bill for materials puts them into the default warehouse when it is posted. Stock on hand is not required.</p></section><section class="g1-control-group"><h4>${ERPText.markupLabel("Direct document exceptions")}</h4><div class="grid g1-options"><label class="chk"><input type="checkbox" name="allowDirectSO" value="yes" ${c.allowDirectSO?'checked':''}> Allow direct sales orders</label><label class="chk"><input type="checkbox" name="allowDirectInvoice" value="yes" ${c.allowDirectInvoice?'checked':''}> Allow direct customer invoices</label><label class="chk"><input type="checkbox" name="allowDirectBill" value="yes" ${c.allowDirectBill?'checked':''}> Allow direct vendor bills</label><label class="chk"><input type="checkbox" name="nonStock" value="yes" ${ns?'checked':''}> Direct and legacy invoices only: no stock movement</label><label>${ERPText.markupLabel("Material invoice with no vendor bill")}<select name="costGuard"><option value="block" ${S.invSettings?.costGuard==='warn'?'':'selected'}>${ERPText.markupLabel("Stop: record the vendor bill first")}</option><option value="warn" ${S.invSettings?.costGuard==='warn'?'selected':''}>${ERPText.markupLabel("Allow, with no cost posted")}</option></select></label>
    </div></section><section class="g1-control-group"><h4>${ERPText.markupLabel("Attachment limits")}</h4><div class="grid">${(l=>`<label>${ERPText.markupLabel("Attachments: largest file (MB)")}<input type="number" name="if_fileMB" min="1" max="${ERPFileRules.maximum.fileMB}" step="1" value="${l.fileMB}"></label><label>${ERPText.markupLabel("Attachments: files at once")}<input type="number" name="if_files" min="1" max="${ERPFileRules.maximum.files}" step="1" value="${l.files}"></label><label>${ERPText.markupLabel("Attachments: total at once (MB)")}<input type="number" name="if_totalMB" min="1" max="${ERPFileRules.maximum.totalMB}" step="1" value="${l.totalMB}"></label>`)(ERPFileRules.limits(S.settings?.invoiceFiles))}
    </div></section><div class="actions"><button>${ERPText.markupLabel("Save controls")}</button></div></form>
    <p class="muted">${window.ERPCloud?.active?"The server checks approved quotations, confirmed orders, deliveries and invoices using the signed-in account.":"Checks run at quotation, sales order and delivery note. Approvals are written to the audit log with the current audit user label. This is a local check, not a secure login."}</p></div>
  <div class="card"><h3>${ERPText.markupLabel("Customer prices")}</h3><form class="grid" onsubmit="return g1AddCustPrice(event)">
    <label>${ERPText.markupLabel("Customer")}<select name="customerId"><option value="">${ERPText.markupLabel("Select…")}</option>${S.customers.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>
    <label>${ERPText.markupLabel("Product")}<select name="itemId"><option value="">${ERPText.markupLabel("Select…")}</option>${itemsForPick().map(x=>`<option value="${x.id}">${esc(x.code)} · ${esc(x.name)}</option>`).join('')}</select></label>
    <label>Special price (excl. VAT)<input type="number" name="price" min="0" step="0.01"></label><label>Valid until (optional)<input type="date" name="validTo"></label>
    <div class="actions"><button>${ERPText.markupLabel("Save price")}</button></div></form>
    <table class="data"><tr><th>${ERPText.markupLabel("Customer")}</th><th>${ERPText.markupLabel("Product")}</th><th class="n">List price</th><th class="n">Customer price</th><th>${ERPText.markupLabel("Valid until")}</th><th></th></tr>${cp}</table>
    <p class="muted">The customer price fills in automatically when the product is chosen on a quotation for that customer.</p></div>
  <div class="card"><h3>${ERPText.markupLabel("Drivers")}</h3><form class="grid" onsubmit="return g1AddMaster(event,'drv')"><label>${ERPText.markupLabel("Name")}<input name="name"></label><label>${ERPText.markupLabel("ID / Iqama")}<input name="idNo"></label><label>${ERPText.markupLabel("Phone")}<input name="phone"></label><div class="actions"><button>${ERPText.markupLabel("Add driver")}</button></div></form>
    <table class="data"><tr><th>${ERPText.markupLabel("Name")}</th><th>${ERPText.markupLabel("ID / Iqama")}</th><th>${ERPText.markupLabel("Phone")}</th><th></th></tr>${drv}</table></div>
  <div class="card"><h3>${ERPText.markupLabel("Vehicles")}</h3><form class="grid" onsubmit="return g1AddMaster(event,'veh')"><label>${ERPText.markupLabel("Plate no.")}<input name="plate"></label><label>${ERPText.markupLabel("Type")}<input name="type" placeholder="e.g. Flatbed trailer"></label><label>${ERPText.markupLabel("Owner")}<input name="owner" placeholder="Own / supplier / transporter"></label><div class="actions"><button>${ERPText.markupLabel("Add vehicle")}</button></div></form>
    <table class="data"><tr><th>Plate</th><th>${ERPText.markupLabel("Type")}</th><th>${ERPText.markupLabel("Owner")}</th><th></th></tr>${veh}</table></div>`;
}

/* ---------- menus ---------- */
const G1_INV_APP=APPS.inventory;
function g1Menus(){ if(!APPS.inventory&&G1_INV_APP) APPS.inventory=G1_INV_APP; }
(function g1Install(){
  if(!APPS.purchase.items.some(i=>i[0]==='rfq')) APPS.purchase.items.splice(0,0,['rfq','Purchase requests & RFQs']);
  if(!APPS.purchase.items.some(i=>i[0]==='grn')) APPS.purchase.items.splice(2,0,['grn','Receipts against PO']);
  if(!APPS.settings.items.some(i=>i[0]==='sctl')) APPS.settings.items.push(['sctl','Sales & purchase controls']);
})();


function newFor(j){ return j.type==='sale'?"go('inv')":j.type==='purchase'?"go('bill')":`newJournalEntry('${j.code}')`; }
function openJournal(code){ jeFilter=code; jePre=''; jeMode='list'; jePage=0; go('je'); }
function newJournalEntry(code){ jePre=code; jeMode='edit'; jeWork=null; jeEditId=''; go('je'); }  // a saved draft, if any, is reopened
function jrnCard(j,t){
  const es=S.journal.filter(e=>jrnOf(e)===j.code);
  const stat=(l,v)=>`<div class="srow"><span>${l}</span><b>${v}</b></div>`;
  let actions=`<button onclick="${newFor(j)}">${ERPText.markupLabel("New")}</button>`, stats='';
  if(j.type==='sale'){
    const outs=S.invoices.map(i=>({i,out:invCalc(i).out})).filter(x=>x.out>0.005);
    const sumOf=fn=>r2(outs.filter(fn).reduce((s,x)=>s+x.out,0));
    const d7=addDays(t,7), d14=addDays(t,14);
    stats=stat('Open invoices',outs.length)+stat('Overdue',fmt(sumOf(x=>x.i.due<t))+' SR')
      +stat('Due in 1–7 days',fmt(sumOf(x=>x.i.due>=t&&x.i.due<=d7))+' SR')+stat('Due in 8–14 days',fmt(sumOf(x=>x.i.due>d7&&x.i.due<=d14))+' SR')
      +stat('Later',fmt(sumOf(x=>x.i.due>d14))+' SR');
    actions+=`<button class="ghost" onclick="go('inv')">${ERPText.markupLabel("Open")}</button>`;
  } else if(j.type==='purchase'){
    const open=S.bills.map(b=>({b,out:r2(b.total-b.paid)})).filter(x=>x.out>0.005);
    const late=open.filter(x=>x.b.due<t);
    stats=stat('Bills to pay',open.length)+stat('Amount to pay',fmt(r2(open.reduce((s,x)=>s+x.out,0)))+' SR')
      +stat('Late bills',late.length)+stat('Late amount',fmt(r2(late.reduce((s,x)=>s+x.out,0)))+' SR');
    actions+=`<button class="ghost" onclick="go('bill')">${ERPText.markupLabel("Open")}</button>`;
  } else if(j.type==='bank'||j.type==='cash'){
    const bal=j.account&&acc(j.account)?balOf(sums(null,t),j.account):null;
    stats=stat('Balance',bal===null?'No ledger account linked':fmt(bal)+' SR')+stat('Entries',es.length);
    actions+=`<button class="ghost" onclick="openJournal('${j.code}')">${ERPText.markupLabel("Transactions")}</button>`;
  } else {
    stats=stat('Entries',es.length)+stat('Total debits',fmt(sum(es.flatMap(e=>e.lines),'debit'))+' SR');
    actions+=`<button class="ghost" onclick="openJournal('${j.code}')">${ERPText.markupLabel("Transactions")}</button>`;
  }
  return `<div class="jcard"><h3>${esc(j.name)}</h3><div class="jcard-top"><div class="jbtns">${actions}</div><div class="jstats">${stats}</div></div></div>`;
}
function setJrnAccount(code,v){ const j=(S.journals||[]).find(x=>x.code===code); if(!j) return; j.account=v||''; save(); render(); toast('Ledger account saved'); }
function delJrn(code){
  if(S.journal.some(e=>jrnOf(e)===code)) return toast('This journal has entries and cannot be deleted.',true);
  if(!confirm(`Delete journal ${code}?`)) return;
  S.journals=S.journals.filter(j=>j.code!==code); save(); render(); toast('Journal deleted');
}
function vReview(){ return auditCard()+vVAT(); }
function vFollowUps(){ return vAR(); }

