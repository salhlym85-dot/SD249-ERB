'use strict';
// Exact local stock issue candidate matching the ERP's FIFO / weighted average,
// unit conversion and non-serial shortfall policy. It never writes movements
// or claims. Linked fiscal issuance may persist the resulting allocations as
// an isolated reservation; actual stock/COGS posting is a separate step.
const {decimal,rounded,money}=require('./zatca-money');
const fail=(rule,msg)=>{throw Object.assign(Error(msg),{rule});};
const rows=x=>Array.isArray(x)?x:[];
const q=(v,f='quantity',negative=false)=>rounded(decimal(v,f,4,negative),4);
const cents=(v,f='value',negative=false)=>rounded(decimal(v,f,2,negative));
const fixed=n=>{const sign=n<0n?'-':'',x=n<0n?-n:n;return sign+(x/10000n)+'.'+String(x%10000n).padStart(4,'0');};
const min=(a,b)=>a<b?a:b,max=(a,b)=>a>b?a:b;
const dateOk=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||'')&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
function factor(item,unit){
 const base=String(item.unit||'EA').trim().toUpperCase(),u=String(unit||'').trim().toUpperCase()||base;
 if(u===base)return {n:1n,d:1n};
 const found=rows(item.uoms).filter(x=>String(x.unit).trim().toUpperCase()===u);
 if(found.length!==1)fail('ERP_STOCK_UOM','Defined product unit conversion required');
 const f=decimal(found[0].factor,'unit factor',8);if(f.n<=0n)fail('ERP_STOCK_UOM','Unit conversion must be positive');return f;
}
function plan(data,{itemId,warehouseId,quantity,unit,date,pending=[]}){
 const item=rows(data.items).find(x=>x?.id===itemId);
 if(!item||item.type!=='material')fail('ERP_STOCK_ITEM','Material stock item required');
 const wh=rows(data.warehouses).find(w=>w?.id===warehouseId);
 if(!wh||wh.active===false)fail('ERP_STOCK_WAREHOUSE','Active warehouse required');
 if(!dateOk(date))fail('ERP_STOCK_DATE','Stock accounting date required');
 const f=factor(item,unit),need=rounded({n:q(quantity)*f.n,d:10000n*f.d},4);
 if(need<=0n||item.trackSerial&&need%10000n!==0n)fail('ERP_STOCK_QUANTITY','Positive quantity and whole serial units required');
 const cfg=data.invSettings||{},fifo=cfg.costing==='fifo',lotQty=new Map();let whQty=0n,allQty=0n,allValue=0n,lastCost=null,latest='';
 const moves=rows(data.stockMoves).filter(m=>m?.itemId===itemId);
 for(const m of moves){
  if(!dateOk(m.date))fail('ERP_STOCK_DATE','Historical stock movement date invalid');if(m.date>latest)latest=m.date;
  const mq=q(m.qty,'movement quantity',true),mv=cents(m.value,'movement value',true);
  allQty+=mq;allValue+=mv;if(mq>0n)lastCost=q(m.unitCost??0,'receipt cost');
  if(m.whId===warehouseId){whQty+=mq;if(m.lotId)lotQty.set(m.lotId,(lotQty.get(m.lotId)||0n)+mq);}
 }
 if(latest&&date<latest)fail('ERP_STOCK_DATE','Stock accounting date precedes the last item movement');
 const blockedSerials=new Set();
 for(const a of rows(pending).filter(x=>x?.itemId===itemId&&x?.warehouseId===warehouseId)){
  const n=q(a.quantity,'reserved quantity');if(n<=0n)fail('ERP_STOCK_RESERVATION','Invalid pending stock claim');whQty-=n;
  if(a.lotId)lotQty.set(a.lotId,(lotQty.get(a.lotId)||0n)-n);
  for(const serial of rows(a.serialIds)){if(blockedSerials.has(serial))fail('ERP_STOCK_RESERVATION','Duplicate pending serial claim');blockedSerials.add(serial);}
 }
 const room=max(whQty,0n);
 // Existing ERP permits short non-serial sales/deliveries even when the
 // general allow-negative switch is false. Serialized shortages never pass.
 if(item.trackSerial&&need>room)fail('ERP_STOCK_SERIAL','Insufficient serialized stock');
 const avg=allQty>1n?rounded({n:allValue*100n,d:allQty},4):lastCost??q(item.cost??0,'last known cost');
 if(avg<0n)fail('ERP_STOCK_COST','Negative inventory cost requires reconciliation');
 const lotSource=rows(data.stockLots);
 const lots=lotSource.map((l,index)=>({...l,index})).filter(l=>l.itemId===itemId&&l.whId===warehouseId&&(lotQty.get(l.id)||0n)>0n)
  .sort((a,b)=>!fifo&&(a.expiry||'9999-12-31')!==(b.expiry||'9999-12-31')?String(a.expiry||'9999-12-31').localeCompare(String(b.expiry||'9999-12-31')):String(a.receivedOn).localeCompare(String(b.receivedOn))||a.index-b.index);
 if(new Set(lots.map(l=>l.id)).size!==lots.length)fail('ERP_STOCK_LOT','Duplicate stock lot identity');
 const costFor=lot=>fifo&&lot?q(lot.unitCost,'lot unit cost'):avg;
 const out=[],add=(lot,n,serialIds=[])=>{const cost=costFor(lot);if(cost<0n)fail('ERP_STOCK_COST','Negative lot cost');out.push({itemId,warehouseId,lotId:lot?.id||null,quantity:fixed(n),unitCost:fixed(cost),value:money(rounded({n:n*cost,d:100000000n})),serialIds});};
 if(item.trackSerial){
  const rank=new Map(lots.map((l,i)=>[l.id,i]));
  const pool=rows(data.stockSerials).filter(s=>s.itemId===itemId&&s.whId===warehouseId&&s.status==='in'&&!blockedSerials.has(s.id));
  if(pool.some(s=>!s.id||!s.serial)||new Set(pool.map(s=>s.id)).size!==pool.length||new Set(pool.map(s=>s.serial)).size!==pool.length)fail('ERP_STOCK_SERIAL','Duplicate or missing available serial identity');
  if(BigInt(pool.length)*10000n<need)fail('ERP_STOCK_SERIAL','Insufficient available serialized units');
  pool.sort((a,b)=>(rank.get(a.lotId)??1e9)-(rank.get(b.lotId)??1e9));
  const grouped=new Map();
  for(const s of pool.slice(0,Number(need/10000n))){if(!rank.has(s.lotId))fail('ERP_STOCK_SERIAL','Available serial has no available lot');const a=grouped.get(s.lotId)||[];a.push(s.id);grouped.set(s.lotId,a);}
  for(const [lotId,serialIds] of grouped){const n=BigInt(serialIds.length)*10000n;if(n>(lotQty.get(lotId)||0n))fail('ERP_STOCK_SERIAL','Serial quantity differs from lot quantity');add(lots.find(l=>l.id===lotId),n,serialIds);}
 }else{
  let left=need,remainingRoom=room;
  for(const lot of lots){if(left<=0n)break;const take=min(left,min(lotQty.get(lot.id),remainingRoom));if(take<=0n)continue;add(lot,take);left-=take;remainingRoom-=take;}
  // A shortfall has no lot, so it cannot consume a serialized or existing lot
  // twice, and follows existing sales policy at the global last/average cost.
  if(left>0n)add(null,left);
 }
 if(out.reduce((n,a)=>n+q(a.quantity),0n)!==need)fail('ERP_STOCK_QUANTITY','Stock allocations do not equal the base quantity');
 return {itemId,warehouseId,baseQuantity:fixed(need),available:fixed(room),shortfall:fixed(max(need-room,0n)),costing:fifo?'fifo':'wac',allocations:out,totalCost:money(out.reduce((n,a)=>n+cents(a.value),0n)),postingEnabled:false};
}
module.exports={plan};
