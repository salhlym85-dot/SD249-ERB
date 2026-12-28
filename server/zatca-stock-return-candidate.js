'use strict';
// Exact eligibility and cumulative historic cost allocation for an inspected
// physical return. The financial credit alone never restocks inventory.
// Only the isolated server-owned nonserialized return path may post this plan.
const Receipt=require('./zatca-posting-receipt');
const {decimal,rounded,money}=require('./zatca-money');
const fail=m=>{throw Object.assign(Error(m),{rule:'FISCAL_STOCK_RETURN'});};
const arr=v=>Array.isArray(v)?v:[];
const qty=(v,negative=false)=>rounded(decimal(v,'quantity',4,negative),4);
const cents=(v,negative=false)=>rounded(decimal(v,'cost',2,negative));
const fixed=n=>(n/10000n)+'.'+String(n%10000n).padStart(4,'0');
const dateOk=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const one=(list,id,label)=>{const r=arr(list).filter(x=>x?.id===id);if(r.length!==1)fail(label+' missing or duplicated');return r[0];};
function calculatePlan(data,{noteId,returnDate,inspectionId,allocations,today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'})},{prior=[],historical=false}={}){
 const note=one(Receipt.noteRows(data),noteId,'Posted credit note'),original=one(data.invoices,note.originalInvoiceId,'Original invoice');
 if(note.documentType!=='381'||!Array.isArray(note.claims))fail('Posted quantity credit note required');
 for(const inv of [note,original]){const markers=Receipt.rows(data).filter(r=>r.invoiceId===inv.id);if(markers.length!==1)fail('Fiscal posting receipt required');Receipt.confirmLinked(data,markers[0]);}
 if(!dateOk(returnDate)||returnDate<note.date||!historical&&(returnDate>today||data.fyStart&&returnDate<data.fyStart||['lockDate','salesLock','taxLock'].some(k=>data.settings?.[k]&&returnDate<=data.settings[k])))fail('Physical return date invalid or locked');
 if(typeof inspectionId!=='string'||!inspectionId.trim()||inspectionId.length>100||/[^\p{L}\p{N} ._/-]/u.test(inspectionId))fail('Explicit warehouse inspection reference required');
 // Direct stock issue only until linked delivery split allocation is verified.
 // A repeated item in an invoice is
 // intentionally ambiguous because old issue rows do not contain line IDs.
 if(original.soId||!original.cogsJeId||!arr(original.stockMoveIds).length)fail('Direct material issue required; linked deliveries need separate evidence');
 const moves=original.stockMoveIds.map(id=>one(data.stockMoves,id,'Original stock issue'));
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
  const m=moves.find(x=>x.id===a.movementId);if(!m||m.type!=='sale'||m.src!=='INV:'+original.id)fail('Movement does not belong to original sale');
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
