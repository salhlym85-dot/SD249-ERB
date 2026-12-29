'use strict';
// Exact eligibility and cumulative historic cost allocation for an inspected
// physical return. The financial credit alone never restocks inventory.
// Only isolated server-owned return posting may consume this plan.
const Receipt=require('./zatca-posting-receipt');
const {decimal,rounded,money}=require('./zatca-money');
const fail=m=>{throw Object.assign(Error(m),{rule:'FISCAL_STOCK_RETURN'});};
const arr=v=>Array.isArray(v)?v:[];
const qty=(v,negative=false)=>rounded(decimal(v,'quantity',4,negative),4);
const cents=(v,negative=false)=>rounded(decimal(v,'cost',2,negative));
const fixed=n=>(n/10000n)+'.'+String(n%10000n).padStart(4,'0');
const dateOk=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const one=(list,id,label)=>{const r=arr(list).filter(x=>x?.id===id);if(r.length!==1)fail(label+' missing or duplicated');return r[0];};
// A physical delivery may be shared across partial billings. Only a full,
// exclusive, immutable delivery allocation has an unambiguous source cost.
// Split billing/mixed direct issues need a separate allocation model. Full
// serial ownership is proven by exact source movements and immutable sold
// state; never return goods against another invoice or a mere DN reference.
function exclusiveDeliveryMoves(data,original){
 const links=arr(original.fulfillment),moves=[],seen=new Set(),byLine=new Map(),baseRatios=new Map(),serialOwners=new Set();
 const sourceFail=()=>fail('Complete exclusively invoiced physical delivery required; partial/shared delivery return needs separate evidence');
 if(!original.soId||arr(original.stockMoveIds).length||!links.length||links.some(a=>a?.kind!=='dn'||!a.stockDocId||!a.lineId))sourceFail();
 const order=one(data.salesOrders,original.soId,'Original sales order');
 if(order.customerId!==original.customerId)sourceFail();
 for(const stockDocId of new Set(links.map(a=>a.stockDocId))){
  const forDoc=links.filter(a=>a.stockDocId===stockDocId),dnId=forDoc[0].id;
  if(forDoc.some(a=>a.id!==dnId)||new Set(forDoc.map(a=>a.lineId)).size!==forDoc.length)sourceFail();
  if(arr(data.invoices).some(i=>i.id!==original.id&&(arr(i.dnIds).includes(dnId)||i.dnId===dnId||arr(i.fulfillment).some(a=>a?.kind==='dn'&&(a.id===dnId||a.stockDocId===stockDocId)))))sourceFail();
  const delivery=one(data.deliveryNotes,dnId,'Original delivery note'),stock=one(data.stockDocs,stockDocId,'Original physical delivery');
  if(delivery.soId!==original.soId||delivery.customerId!==original.customerId||delivery.physicalId!==stock.id||delivery.stockWh!==stock.whId||!['delivered','pod'].includes(delivery.status)||delivery.invId&&delivery.invId!==original.id||stock.type!=='delivery'||stock.sourceId!==delivery.id||!dateOk(stock.date)||stock.date>original.date||arr(data.stockDocs).some(d=>d?.reversalOf===stock.id))sourceFail();
  const physicalLines=arr(stock.lines);
  if(!physicalLines.length||physicalLines.length!==forDoc.length||new Set(physicalLines.map(l=>l.lineId)).size!==physicalLines.length||arr(delivery.rows).some(r=>!forDoc.some(a=>a.lineId===r.soLineId)))sourceFail();
  let documentCost=0n;
  for(const a of forDoc){
   const line=one(arr(order.lines),a.lineId,'Original order line');
   const billed=arr(original.lines).filter(l=>l.soLineId===a.lineId&&l.itemId===line.itemId);
   const physical=physicalLines.find(l=>l.lineId===a.lineId&&l.itemId===line.itemId);
   if(billed.length!==1||!physical||!line.itemId||!arr(physical.moves).length)sourceFail();
   const n=qty(a.quantity),deliveryQty=arr(delivery.rows).filter(r=>r.soLineId===a.lineId).reduce((sum,r)=>sum+qty(r.qty),0n),stockQty=qty(physical.qty),value=cents(physical.value);
   if(n<=0n||qty(a.qty)!==n||n!==deliveryQty||n!==qty(physical.orderQty)||stockQty<=0n||value<0n||cents(a.stockCost)!==value)sourceFail();
   const ratio=baseRatios.get(a.lineId);
   if(ratio&&ratio.base*n!==stockQty*ratio.order)sourceFail();
   if(!ratio)baseRatios.set(a.lineId,{base:stockQty,order:n});
   byLine.set(a.lineId,(byLine.get(a.lineId)||0n)+n);documentCost+=value;
   let actualQty=0n,actualCost=0n;
   for(const id of physical.moves){
    if(seen.has(id)||arr(data.invoices).some(i=>i.id!==original.id&&arr(i.stockMoveIds).includes(id)))sourceFail();seen.add(id);
    const m=one(data.stockMoves,id,'Original physical delivery movement');
    if(m.itemId!==line.itemId||m.whId!==stock.whId||m.src!=='DN:'+stock.id||m.type!=='delivery'||m.date!==stock.date||qty(m.qty,true)>=0n||cents(m.value,true)>0n||arr(data.stockMoves).some(x=>x?.reversalOf===m.id))sourceFail();
    const serialIds=arr(m.serialIds),serials=arr(m.serials);
    if(serialIds.length!==serials.length||new Set(serialIds).size!==serialIds.length||new Set(serials).size!==serials.length||serialIds.some(id=>serialOwners.has(id))||serialIds.length&&BigInt(serialIds.length)*10000n!==-qty(m.qty,true))sourceFail();
    for(const sid of serialIds)serialOwners.add(sid);
    actualQty-=qty(m.qty,true);actualCost-=cents(m.value,true);moves.push(m);
   }
   if(actualQty!==stockQty||actualCost!==value)sourceFail();
  }
  if(cents(stock.value)!==documentCost)sourceFail();
 }
 // The invoice must own all physical quantities, not just an isolated fully
 // billed subset; every invoice material line maps to its exact allocation.
 const materialLines=arr(original.lines).filter(l=>l.itemId);
 if(!materialLines.length||materialLines.some(l=>!byLine.has(l.soLineId)||byLine.get(l.soLineId)!==qty(l.qty)))sourceFail();
 return moves;
}
function calculatePlan(data,{noteId,returnDate,inspectionId,allocations,today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'})},{prior=[],historical=false}={}){
 const note=one(Receipt.noteRows(data),noteId,'Posted credit note'),original=one(data.invoices,note.originalInvoiceId,'Original invoice');
 if(note.documentType!=='381'||!Array.isArray(note.claims))fail('Posted quantity credit note required');
 for(const inv of [note,original]){const markers=Receipt.rows(data).filter(r=>r.invoiceId===inv.id);if(markers.length!==1)fail('Fiscal posting receipt required');Receipt.confirmLinked(data,markers[0]);}
 if(!dateOk(returnDate)||returnDate<note.date||!historical&&(returnDate>today||data.fyStart&&returnDate<data.fyStart||['lockDate','salesLock','taxLock'].some(k=>data.settings?.[k]&&returnDate<=data.settings[k])))fail('Physical return date invalid or locked');
 if(typeof inspectionId!=='string'||!inspectionId.trim()||inspectionId.length>100||/[^\p{L}\p{N} ._/-]/u.test(inspectionId))fail('Explicit warehouse inspection reference required');
 // Allow direct issues and complete exclusive deliveries.
 // Shared/split delivery evidence is deliberately not inferred.
 if(!original.cogsJeId)fail('Original cost journal required');
 const linked=!!original.soId;
 const moves=linked?exclusiveDeliveryMoves(data,original):arr(original.stockMoveIds).map(id=>one(data.stockMoves,id,'Original stock issue'));
 if(!moves.length)fail('Original material issue required');
 const cogs=one(data.journal,original.cogsJeId,'Original cost journal');
 if(cogs.source!=='COGS')fail('Original cost journal required');
 // Old issue rows do not persist per-allocation account pairs. Restrict to
 // a single unambiguous original COGS account pair; exact aggregate must agree.
 const originalCost=moves.reduce((n,m)=>n-cents(m.value,true),0n);
 const debits=arr(cogs.lines).filter(l=>cents(l.debit??0)>0n),credits=arr(cogs.lines).filter(l=>cents(l.credit??0)>0n);
 if(originalCost<=0n||debits.length!==1||credits.length!==1||cents(debits[0].debit)!==originalCost||cents(credits[0].credit)!==originalCost)fail('Original stock cost requires an unambiguous reconciled account pair');
 const claimed=new Map();
 for(const c of note.claims.filter(c=>c.basis==='quantity')){
  const l=original.lines?.[c.originalLineIndex];if(!l?.itemId)continue;
  if(original.lines.filter(x=>x.itemId===l.itemId).length!==1)fail('Multiple original lines for same material require manual allocation');
  const related=moves.filter(m=>m.itemId===l.itemId);
  if(!related.length)continue;
  const full=related.reduce((a,m)=>a-qty(m.qty,true),0n),invoiceQty=qty(l.qty),claim=qty(c.quantity);
  if(invoiceQty<=0n||claim<=0n||claim>invoiceQty)fail('Original quantity does not reconcile');
  if((full*claim)%invoiceQty!==0n)fail('Credited quantity does not map exactly to four-place stock units');
  const limit=full*claim/invoiceQty;claimed.set(l.itemId,(claimed.get(l.itemId)||0n)+limit);
 }
 if(!Array.isArray(allocations)||!allocations.length||allocations.length>moves.length)fail('Explicit inspected return movements required');
 const ids=new Set(),used=new Map(),result=[],journal=new Map();
 const previous=prior.filter(r=>r.plan.originalId===original.id),byMove=new Map(),byNoteItem=new Map(),usedSerials=new Set();
 for(const r of previous){
  if(r.plan.date>returnDate)fail('Physical returns for one invoice cannot be backdated');
  for(const a of r.plan.allocations){
   byMove.set(a.movementId,(byMove.get(a.movementId)||0n)+qty(a.quantity));
   if(r.plan.noteId===noteId)byNoteItem.set(a.itemId,(byNoteItem.get(a.itemId)||0n)+qty(a.quantity));
   for(const id of a.serialIds)usedSerials.add(id);
  }
 }
 for(const a of allocations){
  if(!a||!a.movementId||ids.has(a.movementId))fail('Duplicate or missing inspected movement');ids.add(a.movementId);
  const m=moves.find(x=>x.id===a.movementId);if(!m||(!linked&&(m.type!=='sale'||m.src!=='INV:'+original.id)))fail('Movement does not belong to original sale or exclusive delivery');
  const item=one(data.items,m.itemId,'Material'),wh=one(data.warehouses,m.whId,'Return warehouse');
  if(!historical&&(item.type!=='material'||wh.active===false)||a.warehouseId!==m.whId||a.inspected!==true||a.condition!=='resalable')fail('Inspected resalable quantity and original active warehouse required');
  const n=qty(a.quantity),full=-qty(m.qty,true),v=-cents(m.value,true),already=byMove.get(m.id)||0n,requested=(used.get(m.itemId)||0n)+n;
  if(n<=0n||already+n>full||v<0n||requested+(byNoteItem.get(m.itemId)||0n)>(claimed.get(m.itemId)||0n))fail('Physical return exceeds posted credit quantity or source issue');used.set(m.itemId,requested);
  const serialIds=arr(a.serialIds),originalSerials=arr(m.serialIds);
  if(new Set(serialIds).size!==serialIds.length||serialIds.some(id=>!originalSerials.includes(id)||usedSerials.has(id))||((originalSerials.length>0||!historical&&item.trackSerial)?BigInt(serialIds.length)*10000n!==n:serialIds.length!==0))fail('Exact originally issued serials required');
  // Allocate the delta of rounded cumulative cost, not independent rounded
  // slices: 100 / 3 returns 33.33 + 33.34 + 33.33 exactly.
  const cost=rounded({n:v*(already+n),d:full},0)-rounded({n:v*already,d:full},0);
  const costAccount=historical?debits[0].account:item.expenseAccount||item.account,stockAccount=historical?credits[0].account:item.inventoryAccount;
  const account=(code,type)=>{const matching=arr(data.coa).filter(x=>x.code===code&&x.type===type&&x.active!==false);if(matching.length!==1)fail('Original active inventory and cost account required');};
  if(!historical){account(costAccount,'expense');account(stockAccount,'asset');}
  // Verify original journal contains the exact account pair. A changed current
  // product account cannot route returned stock to an unrelated ledger.
  if(debits[0].account!==costAccount||credits[0].account!==stockAccount)fail('Original inventory and COGS accounts differ');
  const key=JSON.stringify([stockAccount,costAccount]);journal.set(key,(journal.get(key)||0n)+cost);
  result.push({movementId:m.id,itemId:m.itemId,warehouseId:m.whId,lotId:m.lotId??null,quantity:fixed(n),returnedCost:money(cost),serialIds:[...serialIds].sort()});
 }
 const journalLines=[...journal].flatMap(([key,n])=>{const [stock,cost]=JSON.parse(key);return n?[{account:stock,debit:money(n),credit:'0.00'},{account:cost,debit:'0.00',credit:money(n)}]:[];});
 const body={status:'LOCAL_PHYSICAL_RETURN_CANDIDATE',noteId,originalId:original.id,inspectionId:inspectionId.trim(),date:returnDate,allocations:result,journalLines,totalCost:money(result.reduce((n,a)=>n+cents(a.returnedCost),0n)),postingEnabled:false,officialClearanceVerified:false};
 return {...body,integrityHash:Receipt.hash(body)};
}
function plan(data,input){
 const prior=require('./zatca-stock-return-record').validate(data);
 return calculatePlan(data,input,{prior});
}
module.exports={plan,calculatePlan};
