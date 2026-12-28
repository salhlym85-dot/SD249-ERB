'use strict';
// Server-side read-only delivery/timesheet evidence candidate. Mirrors the
// existing ERP evidence policy and cumulative delivered cost allocation, but
// uses integer quantities/cents. No reservation, order counter, stock move or
// posting is changed by preflight. New stock issuance needs a separate plan.
const {prepare}=require('./zatca-erp-preflight');
const {decimal,rounded,money}=require('./zatca-money');
const {createHash}=require('node:crypto');
const Stock=require('./zatca-stock-candidate');
const fail=(rule,msg)=>{throw Object.assign(Error(msg),{rule});};
const rows=x=>Array.isArray(x)?x:[];
const q=(x,f='quantity',negative=false)=>rounded(decimal(x,f,4,negative),4);
const cents=(x,f='value',negative=false)=>rounded(decimal(x,f,2,negative));
const qty=n=>{const sign=n<0n?'-':'',x=n<0n?-n:n;return sign+(x/10000n)+'.'+String(x%10000n).padStart(4,'0');};
const min=(a,b)=>a<b?a:b,max=(a,b)=>a>b?a:b;
const dateOk=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const aux=l=>/^MOB \/ DEMOB|^Transportation charges/.test(l.desc||'');
const isService=(data,order,line)=>!aux(line)&&(order.kind==='service'||['HR','DAY','MONTH','HOUR','MO','H','D','MON'].includes(String(line.unit||'').toUpperCase())||['service','rental','manpower'].includes(rows(data.items).find(x=>x.id===line.itemId)?.type));
const sumQty=(list,key)=>list.reduce((t,l)=>t+q(l[key]),0n);
const evidenceQty=(d,lineId)=>sumQty(rows(d.rows).filter(r=>r.soLineId===lineId),'qty');
const activeInvoices=(data,order)=>rows(data.invoices).filter(i=>i?.soId===order.id&&!i.creditedBy);
function usedEvidence(data,invoices,kind,id,lineId){
 let used=0n;
 for(const inv of invoices){
  if(Array.isArray(inv.fulfillment))used+=sumQty(inv.fulfillment.filter(x=>x.kind===kind&&x.id===id&&x.lineId===lineId),'qty');
  else if(kind==='dn'&&rows(inv.dnIds).includes(id)){
   const d=rows(data.deliveryNotes).find(x=>x.id===id);
   if(!d)fail('ERP_EVIDENCE','Historical delivery reference missing');
   used+=min(evidenceQty(d,lineId),sumQty(rows(inv.lines).filter(x=>x.soLineId===lineId),'qty'));
  }
 }
 return used;
}
function physicalCost(data,d,orderLine,quantity,used,invoiceDate){
 if(!d.physicalId)return null;
 const docs=rows(data.stockDocs).filter(x=>x?.id===d.physicalId);
 if(docs.length!==1)fail('ERP_STOCK_EVIDENCE','Physical delivery document missing or duplicated');
 const stock=docs[0];
 if(stock.type!=='delivery'||stock.sourceId!==d.id||stock.whId!==d.stockWh||!dateOk(stock.date)||stock.date>invoiceDate||rows(data.stockDocs).some(x=>x?.reversalOf===stock.id))fail('ERP_STOCK_EVIDENCE','Physical delivery document is invalid, reversed or future-dated');
 const matches=rows(stock.lines).filter(x=>x.lineId===orderLine.id&&x.itemId===orderLine.itemId);
 if(matches.length!==1)fail('ERP_STOCK_EVIDENCE','Physical delivery line missing or duplicated');
 const row=matches[0],orderQuantity=q(row.orderQty),baseQuantity=q(row.qty),value=cents(row.value);
 if(orderQuantity<=0n||baseQuantity<=0n||value<0n||used+quantity>orderQuantity||orderQuantity!==evidenceQty(d,orderLine.id))fail('ERP_STOCK_EVIDENCE','Physical delivery quantity differs');
 const moveIds=rows(row.moves);if(!moveIds.length||new Set(moveIds).size!==moveIds.length)fail('ERP_STOCK_EVIDENCE','Physical movements missing or duplicated');
 let mq=0n,mv=0n;
 for(const id of moveIds){
  const matching=rows(data.stockMoves).filter(m=>m?.id===id);
  if(matching.length!==1)fail('ERP_STOCK_EVIDENCE','Physical movement missing or duplicated');
  const m=matching[0],mq0=q(m.qty,'movement quantity',true),mv0=cents(m.value,'movement value',true);
  if(m.itemId!==row.itemId||m.whId!==stock.whId||m.src!=='DN:'+stock.id||m.type!=='delivery'||m.date!==stock.date||mq0>=0n||mv0>0n||rows(data.stockMoves).some(x=>x?.reversalOf===id))fail('ERP_STOCK_EVIDENCE','Physical movement does not match its delivery');
  mq-=mq0;mv-=mv0;
 }
 if(mq!==baseQuantity||mv!==value)fail('ERP_STOCK_EVIDENCE','Physical stock quantity or cost differs');
 const prorated=n=>rounded({n:value*n,d:orderQuantity*100n});
 return {stockDocId:stock.id,stockCost:money(prorated(used+quantity)-prorated(used))};
}
function cogsAdd(data,itemId,lineCost,cogsAccounts){
 const item=rows(data.items).find(x=>x.id===itemId);
 const expense=item?.expenseAccount||(rows(data.coa).some(a=>a.code===item?.account&&a.type==='expense')?item.account:'');
 const inventory=item?.inventoryAccount;
 if(!expense||!inventory||!rows(data.coa).some(a=>a.code===expense&&a.type==='expense'&&a.active!==false)||!rows(data.coa).some(a=>a.code===inventory&&a.type==='asset'&&a.active!==false))fail('ERP_COGS_ACCOUNT','Active cost of sales and inventory accounts required');
 const key=JSON.stringify([expense,inventory]);cogsAccounts.set(key,(cogsAccounts.get(key)||0n)+lineCost);
}
function cogsLines(cogsAccounts){
 const out=[];for(const [key,value] of cogsAccounts){if(value){const [expense,inventory]=JSON.parse(key);out.push({account:expense,debit:money(value),credit:'0.00'},{account:inventory,debit:'0.00',credit:money(value)});}}return out;
}
function createStock(data,mapped,quantity,date,warehouseId,stockReserved,stockPlans,cogsAccounts){
 const pending=[...rows(stockReserved),...stockPlans].flatMap(p=>rows(p.allocations));
 const p=Stock.plan(data,{itemId:mapped.itemId,warehouseId,quantity,unit:mapped.unit,date,pending});
 stockPlans.push({...p,orderLineId:mapped.orderLineId||null,orderQuantity:qty(q(quantity))});const cost=cents(p.totalCost);cogsAdd(data,mapped.itemId,cost,cogsAccounts);return cost;
}
function finish(result){return {...result,integrityHash:createHash('sha256').update(JSON.stringify(result)).digest('hex')};}
function plan(data,kind,id,revision,{reserved=[],stockReserved=[]}={}){
 const prepared=prepare(data,kind,id,revision);
 return planPrepared(data,prepared,reserved,stockReserved);
}
function planPrepared(data,prepared,reserved=[],stockReserved=[]){
 if(!prepared.snapshot||!prepared.source)fail('ERP_FISCAL_DRAFT','Saved draft must pass local fiscal validation');
 const source=prepared.source,{kind,draftId,orderId,accountingDate}=source;
 if(kind==='direct'){
  if(data.invSettings?.nonStock!==false)return {status:'DIRECT_NOT_APPLICABLE',postingEnabled:false,reservationsPersisted:false};
  const draft=rows(data.directInvoiceDrafts).find(d=>d?.id===draftId);
  const stockPlans=[],cogsAccounts=new Map();let newCost=0n;
  for(const [i,mapped] of source.lines.entries())if(rows(data.items).find(x=>x.id===mapped.itemId)?.type==='material'){
   newCost+=createStock(data,mapped,prepared.snapshot.financial.lines[i].quantity,accountingDate,draft?.whId||data.invSettings?.defaultWh||'wh-main',stockReserved,stockPlans,cogsAccounts);
  }
  if(!stockPlans.length)return {status:'DIRECT_NOT_APPLICABLE',postingEnabled:false,reservationsPersisted:false};
  return finish({status:'LOCAL_FULFILLMENT_CANDIDATE',orderId:'DIRECT:'+draftId,draftId,revision:prepared.output.revision,orderClaims:[],allocations:[],cogsJournalLines:cogsLines(cogsAccounts),stockPlans,existingDeliveryCost:'0.00',newStockCost:money(newCost),newStockIssueRequired:true,postingEnabled:false,reservationsPersisted:false});
 }
 if(!dateOk(accountingDate))fail('ERP_EVIDENCE_DATE','Accounting date required');
 const order=rows(data.salesOrders).find(x=>x?.id===orderId);
 const draft=rows(data.invoiceDrafts).find(x=>x?.id===draftId);
 if(!order||!draft||order.customerId!==source.customerId)fail('ERP_EVIDENCE','Order or draft association is invalid');
 const strict=data.settings?.g1?.deliveredOnly===true,selected=new Set(rows(draft.dnIds));
 if(selected.size!==rows(draft.dnIds).length)fail('ERP_EVIDENCE','Duplicate selected delivery note');
 for(const id of selected){const d=rows(data.deliveryNotes).find(x=>x?.id===id);if(!d||d.soId!==order.id||d.customerId!==order.customerId||!['delivered','pod'].includes(d.status)||d.invId||!dateOk(d.deliveredOn||d.date)||(d.deliveredOn||d.date)>accountingDate)fail('ERP_EVIDENCE','Selected delivery note does not belong to this available order or date');}
 const invoices=activeInvoices(data,order),allocations=[],orderClaims=[],stockPlans=[],cogsAccounts=new Map();
 let stockCost=0n,newStockCost=0n,needsStockIssue=false;
 const reservations=rows(reserved).filter(r=>r?.orderId===order.id);
 for(const [i,mapped] of source.lines.entries()){
  const line=rows(order.lines).find(l=>l?.id===mapped.orderLineId);
  if(!mapped.isOrderLine)continue;
  if(!line)fail('ERP_EVIDENCE','Order line missing');
  const requested=q(prepared.snapshot.financial.lines[i].quantity),ordered=q(line.qty),already=q(line.invoicedQty??0);
  const reservedOrder=reservations.reduce((n,r)=>n+sumQty(rows(r.orderClaims).filter(x=>x.lineId===line.id),'quantity'),0n);
  if(requested<=0n||requested+already+reservedOrder>ordered)fail('ERP_EVIDENCE_LIMIT','Order quantity is already used or reserved');
  orderClaims.push({lineId:line.id,quantity:qty(requested)});
  if(aux(line)){if(strict&&!rows(order.lines).some(l=>!aux(l)&&(isService(data,order,l)?rows(data.customerTimesheets).some(t=>t.soId===order.id&&t.status==='approved'&&dateOk(t.endDate)&&t.endDate<=accountingDate&&evidenceQty(t,l.id)>0n):rows(data.deliveryNotes).some(d=>d.soId===order.id&&['delivered','pod'].includes(d.status)&&!d.invId&&dateOk(d.deliveredOn||d.date)&&(d.deliveredOn||d.date)<=accountingDate&&evidenceQty(d,l.id)>0n))))fail('ERP_EVIDENCE','Auxiliary line requires confirmed primary fulfillment');continue;}
  const service=isService(data,order,line),kindKey=service?'cts':'dn';
  const docs=(service?rows(data.customerTimesheets):rows(data.deliveryNotes)).filter(d=>d?.soId===order.id&&(!d.customerId||d.customerId===order.customerId)&&(service?d.status==='approved':['delivered','pod'].includes(d.status)&&!d.invId))
   .map(d=>({d,date:service?d.endDate:d.deliveredOn||d.date,quantity:evidenceQty(d,line.id)}))
   .filter(x=>x.quantity>0n&&dateOk(x.date)&&x.date<=accountingDate).sort((a,b)=>a.date.localeCompare(b.date)||String(a.d.id).localeCompare(String(b.d.id)));
  const usage=docs.map(x=>({...x,used:usedEvidence(data,invoices,kindKey,x.d.id,line.id),reserved:reservations.reduce((n,r)=>n+sumQty(rows(r.allocations).filter(a=>a.kind===kindKey&&a.id===x.d.id&&a.lineId===line.id),'quantity'),0n)}));
  let historical=max(0n,already-usage.reduce((n,x)=>n+x.used,0n)),remaining=requested,physical=0n,lineCost=0n;
  for(const x of usage){
   if(x.used+x.reserved>x.quantity)fail('ERP_EVIDENCE_LIMIT','Evidence already used or reserved beyond its quantity');
   const legacy=min(historical,x.quantity-x.used-x.reserved);historical-=legacy;
   const available=x.quantity-x.used-x.reserved-legacy;
   if(selected.size&&!(kindKey==='dn'&&selected.has(x.d.id)))continue;
   const take=min(remaining,available);if(take<=0n)continue;
   const allocation={kind:kindKey,id:x.d.id,lineId:line.id,quantity:qty(take)};
   if(kindKey==='dn'&&line.itemId){
    const cost=physicalCost(data,x.d,line,take,x.used+x.reserved+legacy,accountingDate);
    if(cost){Object.assign(allocation,cost);physical+=take;lineCost+=cents(cost.stockCost);stockCost+=cents(cost.stockCost);}
   }
   allocations.push(allocation);remaining-=take;if(!remaining)break;
  }
  if(remaining>0n&&(strict||selected.size))fail('ERP_EVIDENCE_LIMIT','Insufficient confirmed unbilled fulfillment');
  if(physical>0n&&physical!==requested)fail('ERP_STOCK_EVIDENCE','Legacy and physical delivery quantities must be invoiced separately');
  if(physical>0n)cogsAdd(data,line.itemId,lineCost,cogsAccounts);
  if(!service&&rows(data.items).find(x=>x.id===line.itemId)?.type==='material'&&data.invSettings?.nonStock===false&&physical!==requested){
   if(remaining!==requested)fail('ERP_STOCK_EVIDENCE','Delivered legacy evidence requires physical stock reconciliation before a new issue');
   newStockCost+=createStock(data,mapped,qty(requested),accountingDate,draft.whId||data.invSettings?.defaultWh||'wh-main',stockReserved,stockPlans,cogsAccounts);
   needsStockIssue=true;
  }
 }
 return finish({status:'LOCAL_FULFILLMENT_CANDIDATE',orderId,draftId,revision:prepared.output.revision,orderClaims,allocations,cogsJournalLines:cogsLines(cogsAccounts),stockPlans,existingDeliveryCost:money(stockCost),newStockCost:money(newStockCost),newStockIssueRequired:needsStockIssue,postingEnabled:false,reservationsPersisted:false});
}
function diagnostic(data,prepared){
 if(!prepared.snapshot)return {status:'NOT_APPLICABLE'};
 try{const p=planPrepared(data,prepared);return {status:p.status,postingEnabled:false,reservationsPersisted:false,newStockIssueRequired:!!p.newStockIssueRequired,existingDeliveryCostCalculated:!!p.allocations?.some(a=>a.stockDocId)};}
 catch(e){return {status:'LOCAL_FULFILLMENT_FAILED',postingEnabled:false,reservationsPersisted:false,rule:e.rule||'ERP_EVIDENCE'};}
}
module.exports={plan,diagnostic};
