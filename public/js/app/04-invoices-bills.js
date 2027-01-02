/* ---------- sales invoices (B2B standard / B2C simplified) ---------- */
function invCalc(inv){
  if(inv.creditedBy) return {outTrade:0,outRet:0,out:0,status:'credited'};
  const adjustment=FiscalNoteReport.delta(S,inv),refunded=FiscalNoteReport.refundDelta(inv),ordinary=CreditNotePolicy.totals(S,inv),ordinaryRefund=CreditNotePolicy.refunds(inv),trade=r2(inv.total-(inv.ret||0)+adjustment.trade-ordinary.trade);
  const appliedAdvance=FiscalNoteReport.advanceApplied(S,inv);
  const outTrade=r2(trade-(inv.paidTrade||0)-appliedAdvance+refunded.trade+ordinaryRefund.trade), outRet=r2((inv.ret||0)+adjustment.retention-(inv.paidRet||0)+refunded.retention-ordinary.ret+ordinaryRefund.retention);
  const out=r2(outTrade+outRet);
  return {outTrade,outRet,out,status:out<-.005&&(adjustment.total!==0||ordinary.total>0)?'credit':ordinary.total>0&&ordinary.total===inv.total?'credited':out<=0.005?'paid':(inv.paidTrade+inv.paidRet+appliedAdvance>0?'partial':'open')};
}
// direct posting: the typed lines become an in-memory order, so the same checks and posting run
function directSO(customerId,lines){
  if(!(lines||[]).length) throw new Error('Add at least one line');
  return {id:'',no:'',customerId,cpoId:null,cpoNo:'',direct:true,
    lines:lines.map((l,i)=>({id:`D-L${i+1}`,itemId:l.itemId||'',desc:l.desc,descAr:l.descAr||'',account:String(l.account||''),
      cat:l.cat,reason:l.reason||'',unit:l.unit||'EA',qty:Number(l.qty),price:Number(l.price),invoicedQty:0}))};
}
// The customer PO number of the order's last invoice, to fill the next one.
function invLastPo(so){const i=(S.invoices||[]).filter(x=>x.soId===so.id&&x.cpoNo).at(-1);return i?.cpoNo||'';}
/* Extra lines on an invoice made from a sales order (owner, 27 Dec 2026): a charge that is not on the order, such as
   overtime, fuel or transport. They carry no product, so they never move stock or use the order's quantities, and like
   every line they can be changed only until the invoice is issued. */
function invExtraLines(list){
  const lines=(list||[]).map(l=>({desc:String(l.desc||'').trim(),descAr:String(l.descAr||'').trim(),unit:String(l.unit||'').trim()||'EA',qty:Number(l.qty),price:Number(l.price),
    cat:l.cat||'S',reason:String(l.reason||'').trim(),account:String(l.account||''),itemId:'',extra:true}));
  if(lines.length)validateLines(lines,'revenue');
  for(const l of lines)if(!(l.price>0))throw new Error(ERPText.language==='ar'?`${l.desc}: أدخل سعر البند الإضافي`:`${l.desc}: enter the price of the extra line`);
  return lines;
}
// The customer PO number is optional; an invoice without one is issued only after a warning.
function invPoConfirmed(d){
  const so=S.salesOrders.find(s=>s.id===d.soId);if(!so)return true;
  if(String(d.custPoNo||'').trim()||S.customerPos.find(p=>p.id===so.cpoId)?.custPoNo||so.cpoNo||invLastPo(so))return true;
  return confirm(ERPText.language==='ar'?'لا يوجد رقم أمر شراء العميل على هذه الفاتورة. هل تريد إصدارها بدونه؟':'This invoice has no customer PO number. Issue it without one?');
}
// One sales account for equipment and one for materials, when chosen in Sales & purchase controls. Equipment: a
// machine or equipment product, mobilization, and everything else on an equipment rental order. Materials: a material
// product, and the other lines of a material order (transport). A typed line on a direct invoice keeps its own
// account. Only the sales account changes; cost and stock do not.
function invSalesAccounts(so,picked,extra,direct){
  const cfg=g1Cfg();if(!cfg.equipmentAccount&&!cfg.materialAccount)return;
  const rental=!direct&&(so.kind==='service'||wfOrderType(so)==='rental');
  const kind=l=>{const p=prodOf(l.itemId);if(p?.type==='material')return 'materialAccount';
    if(p||l.unitId||/^MOB \/ DEMOB/.test(l.desc||''))return 'equipmentAccount';
    return direct?'':rental?'equipmentAccount':'materialAccount';};
  for(const l of [...picked,...extra]){
    const code=cfg[kind(l)];if(!code)continue;
    const a=acc(code);
    if(!a||a.active===false||a.type!=='revenue')throw new Error(ERPText.language==='ar'?`حساب المبيعات ${code} المختار في ضوابط المبيعات غير متاح. اختر حساب إيراد نشطاً.`:`Sales account ${code}, chosen in Sales & purchase controls, is not available. Choose an active revenue account.`);
    l.account=a.code;
  }
}
function planInvoice(d){
  requireCompany();
  if(d.direct&&!g1Cfg().allowDirectInvoice)throw Error('Direct customer invoicing is disabled in company controls');
  if(d.direct&&!custById(d.customerId)) throw new Error('Select a customer');
  if(d.direct)checkPartyActive(custById(d.customerId));
  const so=d.direct?directSO(d.customerId,d.lines):S.salesOrders.find(s=>s.id===d.soId);
  if(!so) throw new Error('An invoice must be created from a sales order. Select a sales order first.');
  if(!d.direct&&!wfConfirmed(so))throw Error('Confirm the sales order first');
  const po=d.direct?null:S.customerPos.find(p=>p.id===so.cpoId);
  if(!d.direct&&so.cpoId&&!po) throw new Error(`${so.no} is linked to a customer purchase order that no longer exists`);
  // The customer PO number is entered on the invoice (update file, 24 Dec 2026), filled from the order's last invoice.
  const custPoNo=d.direct?'':String(d.custPoNo||'').trim()||po?.custPoNo||so.cpoNo||invLastPo(so);
  (d.dnIds||[]).forEach(id=>{ const dn=(S.deliveryNotes||[]).find(x=>x.id===id); if(!dn||dn.soId!==so.id) throw new Error('Delivery note does not belong to this sales order'); if(dn.invId||!['delivered','pod'].includes(g1DnSt(dn))) throw new Error(`${dn.no} is not available for invoicing`); });
  const buyer=custById(so.customerId);
  if(!buyer) throw new Error('The customer on the sales order was not found');
  if(!d.date) throw new Error('Invoice date is required');
  const picked=[];
  so.lines.forEach(l=>{
    const rem=q4(l.qty-(l.invoicedQty||0));
    const want=d.qtys?Number(d.qtys[l.id]||0):rem;
    if(!(want>0)) return;
    if(!(want<=rem+1e-9)) throw new Error(`${l.desc}: quantity ${want} is more than the ${rem} remaining on ${so.no}`);
    picked.push({...l,qty:want,soLineId:l.id});
  });
  const extra=d.direct?[]:invExtraLines(d.extraLines);
  if(!picked.length&&!extra.length) throw new Error('Enter a quantity to invoice on at least one line');
  if(!d.direct&&g1Cfg().deliveredOnly) picked.forEach(l=>{ const left=wfReadySales(so,so.lines.find(x=>x.id===l.soLineId));
    if(l.qty>left+1e-9) throw new Error(`${l.desc}: invoicing ${l.qty} but only ${left} is delivered and not yet invoiced on ${so.no}`); });
  picked.forEach(l=>{
    if(!l.account){
      const p=prodOf(l.itemId), a=p?itemAccounts(p):null;
      l.account=(a&&(a.income||a.sales))||'';
    }
    if(!l.account) throw new Error(`"${l.desc}": choose an income or sales account. Set it on the product or on the line.`);
  });
  if(picked.length)validateLines(picked,d.direct?ANY_ACC_CLASS:'revenue');
  const fulfillment=d.direct?[]:wfAllocateSales(so,picked,d.dnIds,d.date);
  const cogs={}, stockIssues=[], pendingIss=[], costSources=[], pendingCost={};
  const whId=d.whId||invCfg().defaultWh;

  picked.forEach(l=>{
    const p=prodOf(l.itemId); if(!p) return;
    const a=itemAccounts(p); if(a.type!=='material') return;
    let issueQty=l.qty, delivery=null;
    if(!d.direct){
      const value=delivery=materialDeliveryValue(l,fulfillment,d.date);
      const delivered=q4(fulfillment.filter(x=>x.lineId===l.soLineId).reduce((n,x)=>n+x.qty,0));
      if(value!=null){
        stkCheckAccount(a.inventory,['asset'],'Inventory');
        stkCheckAccount(a.expense,['expense'],'Cost of sale');
        const key=a.expense+'|'+a.inventory;
        if(value>0)cogs[key]=r2((cogs[key]||0)+value);
        if(delivered>=l.qty-1e-9)return;
      }
      // Material invoiced without a delivery note (owner, 24 Dec 2026): the part not delivered leaves stock with the
      // invoice and its cost of sale posts once, with it. The order line remembers it so no later delivery moves it again.
      issueQty=q4(l.qty-delivered);
    }
    if(g1NonStock()){
      // No stock is kept: the cost of what is sold comes off the vendor bills (64b-material-cost.js).
      if(delivery==null)for(const x of mcPlan(p,l,d.direct?'':so.id,d.date,pendingCost)){
        stkCheckAccount(a.expense,['expense'],'Cost of sales');
        const k=a.expense+'|'+x.account;cogs[k]=r2((cogs[k]||0)+x.value);costSources.push(x);
      }
      return;
    }
    if(!d.direct)(d._issued=d._issued||{})[l.soLineId]=q4((d._issued[l.soLineId]||0)+issueQty);
    if(!whById(whId)||whById(whId).active===false) throw new Error('Choose an active warehouse to issue the goods from');
    if(!a.inventory||!a.expense) throw new Error(`${p.name}: material products need an inventory account and an expense account`);
    stkCheckDate(p.id,d.date);
    const plan=stkIssuePlan(p,whId,q4(issueQty*uomFactor(p,l.unit)),{pending:pendingIss,allowShort:true});
    pendingIss.push(...stkPendingFrom(plan));
    stockIssues.push({plan,inventory:a.inventory,expense:a.expense});
    if(plan.value>0){const k=a.expense+'|'+a.inventory; cogs[k]=r2((cogs[k]||0)+plan.value);}
  });
  const cogsLines=[];
  Object.entries(cogs).forEach(([k,v])=>{const [ex,inv]=k.split('|'); cogsLines.push({account:ex,debit:v},{account:inv,credit:v});});
  const subtype=buyer.vatNo?'standard':'simplified';
  if(subtype==='standard'&&!validVat(buyer.vatNo)) throw new Error('Customer VAT number is invalid');
  // The company's sales accounts for equipment and materials, when chosen (owner, 2 Jan 2027).
  invSalesAccounts(so,picked,extra,!!d.direct);
  const c=calcLines([...picked,...extra]);
  const retPct=Math.min(100,Math.max(0,Number(d.retPct)||0));
  const ret=r2(c.total*retPct/100);

  return {so,po,buyer,c,subtype,retPct,ret,cogsLines,costSources,stockIssues,whId:stockIssues.length?whId:'',fulfillment,custPoNo};
}
function creditOutstanding(custId){ return r2(S.invoices.filter(i=>i.customerId===custId).reduce((s,i)=>s+invCalc(i).out,0)); }
// blocks a new invoice when it would take the customer above their credit limit (0 = no limit)
function checkCredit(custId,newTotal){
  const cu=S.customers.find(x=>x.id===custId); const limit=Number(cu?.creditLimit)||0;
  if(limit<=0) return;
  const now=creditOutstanding(custId), after=r2(now+newTotal);
  if(after>limit) throw new Error(`Credit limit exceeded for ${cu.name}: outstanding ${fmt(now)} + this invoice ${fmt(newTotal)} = ${fmt(after)}, limit ${fmt(limit)}`);
}
function createInvoice(d){ const inv=createInvoiceCore(d); try{ notifyReconcile('in',inv.customerId); }catch(e){} return inv; }
function createInvoiceCore(d){
  const {so,po,buyer,c,subtype,retPct,ret,cogsLines,costSources,stockIssues,whId,fulfillment,custPoNo}=planInvoice(d);
  const byAcc={}; c.rows.forEach(l=>{byAcc[l.account]=r2((byAcc[l.account]||0)+l.net);});
  const jl=[{account:'1200',debit:r2(c.total-ret),partner:buyer.id},{account:'1210',debit:ret,partner:buyer.id}];
  Object.entries(byAcc).forEach(([a,v])=>jl.push({account:a,credit:v}));
  jl.push({account:'2100',credit:c.vat});
  checkCredit(buyer.id,c.total);
  const je=post(d.date,`Sales invoice – ${buyer.name}`,jl,'INV');
  const cj=cogsLines.length?post(d.date,`Cost of sales – ${buyer.name}`,cogsLines,'COGS','',docJournalId(d.date,je.id,'COGS')):null;
  const irn=je.id;
  const stockMoveIds=applyInvoiceStock(stockIssues,d.date,irn);
  const doc=finalizeDoc({kind:'INV',subtype,irn,uuid:newUuid(),icv:S.icv+1,pih:S.lastHash,
    issueDate:d.date,issueTime:nowTime(),seller:invoiceSeller(d.bankId),
    buyer:{name:buyer.name,nameAr:buyer.nameAr||'',vat:buyer.vatNo||'',city:buyer.city||''},
    lines:c.rows,net:c.net,vat:c.vat,total:c.total,byCat:c.byCat,ret,retPct});
  const inv={...doc,id:irn,no:irn,date:d.date,due:wfDue(d.date,so.payTerms,buyer.terms),customerId:buyer.id,
    paidTrade:0,paidRet:0,payments:[],jeId:je.id,cogsJeId:cj?cj.id:null,...(costSources.length?{costSources}:{}),note:String(d.note||''),creditedBy:null,
    projectId:so.projectId||'',soId:so.id,soNo:so.no,cpoNo:custPoNo||(po?po.custPoNo:(so.cpoNo||'')),...(d.custPoDate?{cpoDate:d.custPoDate}:{}),whId,stockMoveIds,billingBasis:d.direct?'direct':g1Cfg().deliveredOnly?'evidence':'order',fulfillment,dnIds:[...new Set(fulfillment.filter(x=>x.kind==='dn').map(x=>x.id))],timesheetIds:[...new Set(fulfillment.filter(x=>x.kind==='cts').map(x=>x.id))]};
  // Evidence is allocated per line and quantity; preserve legacy single-invoice links.
  so.lines.forEach(l=>{const p=c.rows.find(x=>x.soLineId===l.id); if(p) l.invoicedQty=q4((l.invoicedQty||0)+p.qty);});
  S.icv=doc.icv; S.lastHash=doc.hash;
  S.invoices.push(inv); return inv;
}
function ensureAdvanceAccounts(){
  ensureAccounts([['2290','Customer advances / unallocated receipts','liability'],['1450','Supplier advances / prepayments','asset']]);
}
function receivePayment(id,{amount,date,account,kind='trade'}){
  const inv=S.invoices.find(i=>i.id===id); if(!inv) throw new Error('Invoice not found');
  const amt_=r2(Number(amount)); if(!(amt_>0)) throw new Error('Enter a positive amount');
  const c=invCalc(inv), max=Math.max(0,kind==='ret'?c.outRet:c.outTrade);
  if(!bankJournals().some(j=>j.account===String(account))) throw new Error('Choose a bank or cash journal');
  ensureAdvanceAccounts();
  const applied=r2(Math.min(amt_,max)), excess=r2(amt_-applied);
  if(excess>0&&FiscalNoteReport.advanceApplied(S,inv)>0)throw new Error('Amount exceeds the settled fiscal invoice outstanding; record new advances separately when supported.');
  const lines=[{account,debit:amt_}];
  if(applied>0) lines.push({account:kind==='ret'?'1210':'1200',credit:applied,partner:inv.customerId});
  if(excess>0) lines.push({account:'2290',credit:excess,partner:inv.customerId});
  const jr=bankJournals().find(j=>j.account===String(account));
  const je=post(date,`Receipt – ${inv.no}${kind==='ret'?' (retention)':''}`,lines,'RCPT',jr?.code||'');
  if(kind==='ret') inv.paidRet=r2(inv.paidRet+applied); else inv.paidTrade=r2(inv.paidTrade+applied);
  inv.payments.push({date,amount:amt_,applied,advance:excess,account,kind,paymentNo:je.id,jeId:je.id});
  S.payments=S.payments||[];
  const rec={id:je.id,no:je.id,kind:'in',date,partnerId:inv.customerId,amount:amt_,account,journal:jr?.code||je.journal,memo:'',jeId:je.id,allocations:applied>0?[{docId:inv.id,docNo:inv.no,amount:applied,allocationKind:kind}]:[],advance:excess,allocationKind:kind,directInvoice:true};
  S.payments.push(rec); return rec;
}
function createCreditNote(invId,reason,opts={}){
  requireCompany();
  const inv=S.invoices.find(i=>i.id===invId); if(!inv) throw new Error('Invoice not found');
  if(inv.localFiscalTestOnly||FiscalNoteReport.forInvoice(S,inv).length)throw new Error('Fiscal invoices require the controlled correction workflow.');
  if(inv.creditedBy) throw new Error(`${inv.no} is already credited by ${inv.creditedBy}`);
  if(opts.rows){return createFinancialCreditNote(inv,reason,opts);}
  if(CreditNotePolicy.matching(S,inv).length)throw Error('This invoice has a financial correction; use the credit note window for the remaining amount.');
  // a paid invoice can be credited: its receipts become a customer credit, which is refunded with refundCredit()
  const why=String(reason||'').trim(); if(!why) throw new Error('A reason is required for a credit note');
  const day=opts.date||today();
  if(day>today()||day<inv.date) throw new Error('The credit note date must be between the invoice date and today');
  const note=String(opts.note||'').trim();
  const orig=S.journal.find(j=>j.id===inv.jeId);
  const irn=nextNo('CN',day);
  const cnJe=post(day,`Credit note against ${inv.no}`,orig.lines.map(l=>({account:l.account,debit:l.credit,credit:l.debit,partner:l.partner})),'CN','',docJournalId(day,irn));
  let cnCogsJe=null;if(inv.cogsJeId){const cj=S.journal.find(j=>j.id===inv.cogsJeId); if(cj) cnCogsJe=post(day,`Credit note – cost of sales reversal ${inv.no}`,cj.lines.map(l=>({account:l.account,debit:l.credit,credit:l.debit,partner:l.partner})),'CN','',docJournalId(day,irn,'COGS'));}
  const doc=finalizeDoc({kind:'CN',subtype:inv.subtype,irn,origIrn:inv.no,reason:why,uuid:newUuid(),
    icv:S.icv+1,pih:S.lastHash,issueDate:day,issueTime:nowTime(),seller:inv.seller,buyer:inv.buyer,
    lines:inv.lines,net:inv.net,vat:inv.vat,total:inv.total,byCat:inv.byCat,ret:inv.ret,retPct:inv.retPct,...(note?{note}:{})});
  S.icv=doc.icv; S.lastHash=doc.hash;
  inv.lines.forEach(l=>{const sl=findSOLine(l.soLineId); if(sl) sl.invoicedQty=q4(Math.max(0,(sl.invoicedQty||0)-l.qty));});
  applyCreditStock(inv,day,irn);
  inv.creditedBy=irn;
  S.creditNotes.push({...doc,id:irn,no:irn,date:day,customerId:inv.customerId,jeId:cnJe.id,cogsJeId:cnCogsJe?.id||null});
}

// Ordinary financial corrections do not cancel the invoice, reopen delivered
// quantities or assume goods came back. Physical returns are separate.
function createFinancialCreditNote(inv,reason,opts){
  const why=String(reason||'').trim(),note=String(opts.note||'').trim(),day=opts.date||today();
  if(!why||why.length>200||note.length>500)throw Error('Enter a credit reason (up to 200 characters)');
  const p=CreditNotePolicy.plan(S,inv,{date:day,rows:opts.rows});
  const linked=S.journal.find(j=>j.id===inv.jeId);
  if(!linked||linked.source!=='INV')throw Error('Original invoice journal is unavailable');
  const irn=nextNo('CN',day);
  const je=post(day,`Credit note against ${inv.no}`,CreditNotePolicy.journal(inv,p),'CN','',docJournalId(day,irn));
  const doc=finalizeDoc({kind:'CN',subtype:inv.subtype,irn,origIrn:inv.no,originalInvoiceId:inv.id,
    correctionMode:CreditNotePolicy.mode,reason:why,uuid:newUuid(),icv:S.icv+1,pih:S.lastHash,issueDate:day,issueTime:nowTime(),
    seller:inv.seller,buyer:inv.buyer,lines:p.rows,net:p.net,vat:p.vat,total:p.total,byCat:p.byCat,ret:p.ret,retPct:p.retPct,...(note?{note}:{})});
  S.icv=doc.icv;S.lastHash=doc.hash;
  const saved={...doc,id:irn,no:irn,date:day,customerId:inv.customerId,jeId:je.id,cogsJeId:null};
  S.creditNotes.push(saved);
  return saved;
}

/* ---------- supplier bills (input VAT only with valid supplier VAT) ---------- */
function directPO(supplierId,lines){
  if(!(lines||[]).length) throw new Error('Add at least one line');
  return {id:'',no:'',supplierId,direct:true,
    lines:lines.map((l,i)=>({id:`D-L${i+1}`,itemId:l.itemId||'',desc:l.desc,descAr:l.descAr||'',account:String(l.account||''),
      cat:l.cat,reason:l.reason||'',unit:l.unit||'EA',qty:Number(l.qty),price:Number(l.price),billedQty:0}))};
}
function planBill(d){
  if(d.direct&&!g1Cfg().allowDirectBill)throw Error('Direct supplier billing is disabled in company controls');
  if(d.direct&&!S.suppliers.find(s=>s.id===d.supplierId)) throw new Error('Select a supplier');
  if(d.direct)checkPartyActive(S.suppliers.find(s=>s.id===d.supplierId));
  const po=d.direct?directPO(d.supplierId,d.lines):S.purchaseOrders.find(p=>p.id===d.poId);
  if(!po) throw new Error('A vendor bill must be created from a purchase order. Select a purchase order first.');
  if(!d.direct&&!wfConfirmed(po))throw Error('Approve the purchase order first');
  const su=S.suppliers.find(s=>s.id===po.supplierId); if(!su) throw new Error('The supplier on the purchase order was not found');
  if(!d.date) throw new Error('Bill date is required');
  const sInv=String(d.supplierInvNo||'').trim();
  if(!sInv) throw new Error("Enter the supplier's invoice number");
  if(S.bills.some(b=>b.supplierId===su.id&&String(b.supplierInvNo||'').trim().toLowerCase()===sInv.toLowerCase())) throw new Error(`Bill ${sInv} for ${su.name} already exists`);
  const picked=[];
  po.lines.forEach(l=>{
    const rem=q4(l.qty-(l.billedQty||0));
    const want=d.qtys?Number(d.qtys[l.id]||0):rem;
    if(!(want>0)) return;
    if(!(want<=rem+1e-9)) throw new Error(`${l.desc}: quantity ${want} is more than the ${rem} remaining on ${po.no}`);
    picked.push({...l,qty:want,poLineId:l.id});
  });
  if(!picked.length) throw new Error('Enter a quantity to bill on at least one line');
  if(!d.direct&&g1Cfg().receivedOnly) picked.forEach(l=>{ const left=wfReadyPurchase(po,po.lines.find(x=>x.id===l.poLineId),d.stsId,d.date);
    if(l.qty>left+1e-9) throw new Error(`${l.desc}: billing ${l.qty} but only ${left} received and not yet billed on ${po.no} (three-way match). Record the receipt first.`); });
  const rows=picked.map(l=>{
    const p=prodOf(l.itemId), a=p?itemAccounts(p):null;
    let debit=String(l.account||''), payable='2000';
    if(a){
      if(!d.direct){ if(!a.payable) throw new Error(`${p.name}: set a payable account on the product before billing it`); payable=a.payable; }
      const receipts=a.type==='material'&&!d.direct?(S.poReceipts||[]).filter(g=>g.poId===po.id&&g.lines.some(x=>x.poLineId===l.poLineId)):[];
      if(receipts.some(g=>g.physicalId)){
        const received=receipts.filter(g=>g.physicalId&&g.date<=d.date).reduce((n,g)=>n+g.lines.filter(x=>x.poLineId===l.poLineId).reduce((s,x)=>s+x.qty,0),0);
        const prev=S.bills.filter(b=>b.poId===po.id).flatMap(b=>b.lines).filter(x=>x.poLineId===l.poLineId&&x.physicalReceipt).reduce((n,x)=>n+x.qty,0);
        if(q4(prev+l.qty)>q4(received))throw Error('Check received quantities and receipt dates: '+p.name);
        debit=stkCheckAccount(a.inventory,['asset'],'Inventory');
        l.physicalReceipt=true;l.recvBase=q4(l.qty*uomFactor(p,l.unit));l.recvValue=r2(l.qty*l.price);
      }else if(a.type==='material'&&!d.direct&&!receipts.length&&!g1NonStock()){
        throw Error('Receive material before billing: '+p.name);
      }else if(a.type==='material'&&g1NonStock()){
        debit=a.inventory||'1435';
      } else if(a.type==='material'){
        if(!a.inventory||!a.expense) throw new Error(`${p.name}: material products need an inventory account and an expense account`);
        debit=a.inventory;
      } else if(!debit) debit=a.expense||'';
    }
    // Material bought without stock waits in the inventory account until a customer invoice sells it.
    let stock={};
    if(a&&a.type==='material'&&g1NonStock()&&!l.physicalReceipt){
      const inventory=a.inventory||(acc('1435')?.type==='asset'?'1435':'');
      if(!inventory||!a.expense) throw new Error(`${p.name}: set an inventory account and a cost of sales account on the product`);
      debit=stkCheckAccount(inventory,['asset'],'Inventory');payable=a.payable||payable;
      stock={stockCost:true,stockQty:q4(l.qty*uomFactor(p,l.unit))};
    }
    // One cost account for equipment hired from vendors, when chosen in Sales & purchase controls (owner, 2 Jan 2027).
    // Equipment: a machine or equipment product, or any non-material line of an equipment purchase order.
    const costCode=g1Cfg().equipmentCostAccount;
    if(costCode&&a?.type!=='material'&&(l.unitId||a||!d.direct&&['service','equipment'].includes(po.kind))){
      const cost=acc(costCode);
      if(!cost||cost.active===false||cost.type!=='expense')throw new Error(ERPText.language==='ar'?`حساب تكلفة المعدات ${costCode} المختار في ضوابط المبيعات غير متاح. اختر حساب مصروف نشطاً.`:`Equipment cost account ${costCode}, chosen in Sales & purchase controls, is not available. Choose an active expense account.`);
      debit=cost.code;
    }
    if(!debit) throw new Error(`Line "${l.desc}": choose an expense account on the line or set one on the product`);
    return {...l,...stock,account:debit,payable};
  });
  validateLines(rows,d.direct?ANY_ACC_CLASS:['expense','asset']);
  const c=calcLines(rows);
  if(c.vat>0&&!validVat(su.vatNo)) throw new Error('Input VAT can only be claimed with a valid supplier VAT number. Otherwise use category O or E with a VATEX code.');
  return {po,su,sInv,picked,c};
}
function createBill(d){ const bill=createBillCore(d); try{ notifyReconcile('out',bill.supplierId); }catch(e){} return bill; }
function createBillCore(d){
  wfVendorMatch(d);
  const {po,su,sInv,picked,c}=planBill(d);
  const keepNo=String(d.keepNo||'').trim();
  const dr={}, cr={};
  c.rows.forEach(l=>{dr[l.account]=r2((dr[l.account]||0)+l.net); cr[l.payable]=r2((cr[l.payable]||0)+l.net+l.vat);});
  const jl=[]; Object.entries(dr).forEach(([a,v])=>jl.push({account:a,debit:v}));
  jl.push({account:'1300',debit:c.vat});
  Object.entries(cr).forEach(([a,v])=>jl.push({account:a,credit:v,partner:su.id}));
  const je=post(d.date,`Supplier bill – ${su.name} (${sInv})`,jl,'BILL','',keepNo);
  const no=je.id;
  const bill={id:no,no,date:d.date,due:wfDue(d.date,po.payTerms,su.terms),supplierId:su.id,
    supplierInvNo:sInv,supplierVat:su.vatNo||'',lines:c.rows,net:c.net,vat:c.vat,total:c.total,
    byCat:c.byCat,paid:0,payments:[],jeId:je.id,note:String(d.note||''),projectId:po.projectId||'',poId:po.id,poNo:po.no};
  po.lines.forEach(l=>{const p=picked.find(x=>x.poLineId===l.id); if(p) l.billedQty=q4((l.billedQty||0)+p.qty);});
  S.bills.push(bill); mcRemember(bill); return bill;
}
/* A bill credits the payable account of each product line (default 2000), so payments must debit the same accounts. */
function billPayableSplit(b,amount){
  const amt=r2(amount), m={};
  (b.lines||[]).forEach(l=>{const a=String(l.payable||'2000'); m[a]=r2((m[a]||0)+(Number(l.net)||0)+(Number(l.vat)||0));});
  const tot=r2(Object.values(m).reduce((s,v)=>s+v,0)), keys=Object.keys(m);
  if(!(tot>0)||Math.abs(tot-b.total)>0.05||!keys.length) return [{account:'2000',amount:amt}];
  let left=amt; const out=[];
  keys.forEach((k,i)=>{const v=i===keys.length-1?left:r2(amt*m[k]/tot); out.push({account:k,amount:v}); left=r2(left-v);});
  return out.filter(x=>x.amount>0.004);
}
function payableCodes(){
  const s=new Set(['2000']);
  S.bills.forEach(b=>(b.lines||[]).forEach(l=>{if(l.payable) s.add(String(l.payable));}));
  return [...s].filter(c=>acc(c));
}
const payableLines=(b,amount)=>billPayableSplit(b,amount).map(x=>({account:x.account,debit:x.amount,partner:b.supplierId}));
function payBill(id,{amount,date,account,requestNo}){
  const b=S.bills.find(x=>x.id===id); if(!b) throw new Error('Bill not found');
  const amt_=r2(Number(amount)); if(!(amt_>0)) throw new Error('Enter a positive amount');
  const out=r2(b.total-b.paid);
  if(!bankJournals().some(j=>j.account===String(account))) throw new Error('Choose a bank or cash journal');
  ensureAdvanceAccounts();
  const applied=r2(Math.min(amt_,out)), excess=r2(amt_-applied);
  const lines=[];
  if(applied>0) lines.push(...payableLines(b,applied));
  if(excess>0) lines.push({account:'1450',debit:excess,partner:b.supplierId});
  lines.push({account,credit:amt_});
  const cashJournal=bankJournals().find(j=>j.account===String(account));
  if(!cashJournal) throw new Error('Choose a valid bank or cash journal');
  const paymentNo=nextJournalId('PAY',date,cashJournal.code);
  const je=post(date,`Vendor payment ${paymentNo} – ${b.no}`,lines,'PAY',cashJournal.code);
  b.paid=r2(b.paid+applied); b.payments.push({date,amount:amt_,applied,advance:excess,account,paymentNo:je.id,jeId:je.id});
  S.payments=S.payments||[];
  const rec={id:je.id,no:je.id,kind:'out',date,partnerId:b.supplierId,amount:amt_,account,journal:cashJournal.code,memo:'',jeId:je.id,allocations:applied>0?[{docId:b.id,docNo:b.no,amount:applied}]:[],advance:excess,requestNo,directBill:true};
  S.payments.push(rec); return rec;
}

