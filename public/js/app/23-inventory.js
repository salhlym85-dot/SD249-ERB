/* ---- inventory module ---- */
/* ================= INVENTORY: warehouses, stock ledger, lots & expiry, serials, UoM, costing =================
   Every stock quantity is a sum of stock movements (S.stockMoves). A movement stores its quantity, unit cost and
   value at the time it was posted, so costs never change retroactively. Movements must be posted in date order per
   item. Lots (S.stockLots) are receipt batches; serials (S.stockSerials) are single units. Stock documents
   (S.stockDocs) record each receipt, issue, transfer and count, and post the matching journal entry where value moves. */
const INV_COUNT_ACC='5095', INV_OPEN_ACC='3900';
function ensureInventory({addAccounts=true}={}){
  let changed=false;
  if(!Array.isArray(S.warehouses)||!S.warehouses.length){ S.warehouses=[{id:'wh-main',code:'MAIN',name:'Main warehouse',active:true}]; changed=true; }
  if(!S.invSettings){ S.invSettings={costing:'wac',defaultWh:S.warehouses[0].id,allowNegative:true,expiryDays:60}; changed=true; }
  if(!S.warehouses.some(w=>w.id===S.invSettings.defaultWh)){ S.invSettings.defaultWh=S.warehouses[0].id; changed=true; }
  ['stockMoves','stockLots','stockSerials','stockDocs'].forEach(k=>{ if(!Array.isArray(S[k])){ S[k]=[]; changed=true; } });
  const coaBefore=S.coa.length;
  if(addAccounts)ensureAccounts([[INV_OPEN_ACC,'Opening stock & stock gains (equity)','equity'],[INV_COUNT_ACC,'Stock adjustments & shrinkage','expense']]);
  if(S.coa.length!==coaBefore) changed=true;
  return changed;
}
const invCfg=()=>S.invSettings||{costing:'wac',defaultWh:'wh-main',allowNegative:true,expiryDays:60};
const whById=id=>(S.warehouses||[]).find(w=>w.id===id);
const whLabel=id=>{const w=whById(id);return w?`${w.code} · ${w.name}`:'—';};
const whOptions=sel=>(S.warehouses||[]).filter(w=>w.active!==false||w.id===sel).map(w=>`<option value="${esc(w.id)}" ${w.id===sel?'selected':''}>${esc(w.code)} · ${esc(w.name)}</option>`).join('');
const stockItems=()=>S.items.filter(i=>i.type==='material');
const itemById=id=>S.items.find(i=>i.id===id);
const nextStockSeq=()=>{ S.stockSeq=(Number(S.stockSeq)||0)+1; return S.stockSeq; };
function nextSeqNo(p){ S.seq=S.seq||{}; S.seq[p]=(S.seq[p]||0)+1; return `${p}-${today().slice(0,4)}-${String(S.seq[p]).padStart(5,'0')}`; }
const stkTypeLabel=t=>({receipt:'Stock receipt',issue:'Stock issue',transfer:'Transfer',count:'Stock count','bill-receipt':'Received against bill'})[t]||t;
function parseSerials(text){ return String(text||'').split(/[\s,;]+/).map(s=>s.trim()).filter(Boolean); }
// "BOX=12, PALLET=48": each unit equals this many base units of the product
function parseUoms(text,base){
  const out=[];
  String(text||'').split(/[,;\n]+/).map(s=>s.trim()).filter(Boolean).forEach(s=>{
    const m=s.match(/^([^=]+?)\s*=\s*([0-9]+(?:\.[0-9]+)?)$/);
    if(!m) throw new Error(`Unit conversion "${s}" must look like BOX=12`);
    const unit=m[1].trim().toUpperCase(), factor=Number(m[2]);
    if(!(factor>0)) throw new Error(`Unit conversion "${s}": the factor must be greater than zero`);
    if(unit===String(base||'EA').toUpperCase()) throw new Error(`${unit} is already the base unit of this product`);
    if(out.some(x=>x.unit===unit)) throw new Error(`Unit ${unit} is listed twice`);
    out.push({unit,factor});
  });
  return out;
}
function uomList(it){ return [{unit:it.unit||'EA',factor:1},...((it.uoms||[]).map(u=>({unit:u.unit,factor:u.factor})))]; }
function uomFactor(it,unit){
  const base=String(it.unit||'EA').toUpperCase();
  const u=String(unit||'').trim().toUpperCase()||base;
  if(u===base) return 1;
  const x=(it.uoms||[]).find(x=>String(x.unit).toUpperCase()===u);
  if(!x) throw new Error(`${it.name}: unit "${unit}" is not defined for this product. Add it under Products (Other units) or use ${it.unit||'EA'}`);
  return x.factor;
}
const uomFactorOr1=(it,unit)=>{ try{ return uomFactor(it,unit); }catch(e){ return 1; } };
// balances, all derived from movements
function stkQty(itemId,whId){ let q=0; S.stockMoves.forEach(m=>{ if(m.itemId===itemId&&(!whId||m.whId===whId)) q+=m.qty; }); return q4(q); }
function stkValue(itemId,whId){ let v=0; S.stockMoves.forEach(m=>{ if(m.itemId===itemId&&(!whId||m.whId===whId)) v+=m.value; }); return r2(v); }
function stkAvgCost(itemId){
  let q=0,v=0,last=null;
  S.stockMoves.forEach(m=>{ if(m.itemId!==itemId) return; q+=m.qty; v+=m.value; if(m.qty>0) last=m.unitCost; });
  if(q>0.0001) return q4(v/q);
  if(last!=null) return last;
  return Number(itemById(itemId)?.cost)||0;
}
function invLotRemMap(){ const m=new Map(); S.stockMoves.forEach(x=>{ if(x.lotId) m.set(x.lotId,q4((m.get(x.lotId)||0)+x.qty)); }); return m; }
function invGlBalance(accs){ let v=0; (S.journal||[]).forEach(j=>(j.lines||[]).forEach(l=>{ if(accs.has(String(l.account))) v+=(Number(l.debit)||0)-(Number(l.credit)||0); })); return r2(v); }
function stkCheckDate(itemId,date){
  let last='';
  S.stockMoves.forEach(m=>{ if(m.itemId===itemId&&m.date>last) last=m.date; });
  if(last&&date<last) throw new Error(`${itemById(itemId)?.name||'Item'} already has stock movements dated ${last}. Post this stock document on or after that date.`);
}
function stkCheckAccount(code,types,label){
  const a=acc(String(code||''));
  if(!a||a.active===false||!types.includes(a.type)) throw new Error(`${label}: choose an active ${types.join(' or ')} account`);
  return a.code;
}
function stkItemOf(line){
  const it=itemById(line.itemId);
  if(!it||it.type!=='material') throw new Error(`${line.line?`Line ${line.line}: `:''}choose a stock item (a Material supply product)`);
  return it;
}
function stkDocNew(type,no,date,whId,extra){
  const d={id:uid('sd'),no,type,date,whId,toWhId:'',memo:'',lines:[],value:0,jeId:null,...extra};
  S.stockDocs.push(d); return d;
}
function stkPendingFrom(plan){ return plan.allocs.map(a=>({itemId:plan.itemId,whId:plan.whId,lotId:a.lotId,qty:a.qty,serialIds:a.serialIds||[]})); }

/* Issue planning. Picks lots (expiry first with weighted average; receipt order with FIFO costing), or serial units.
   pending = allocations already planned in the same document, so two lines of one item never use the same stock. */
function stkIssuePlan(it,whId,baseQty,opts={}){
  const cfg=invCfg(), pending=opts.pending||[], need=q4(baseQty);
  if(!(need>0)) throw new Error(`${it.name}: quantity must be greater than zero`);
  if(it.trackSerial&&!Number.isInteger(need)) throw new Error(`${it.name} is tracked by serial number: quantities must be whole units`);
  if(!it.trackSerial&&opts.serials&&opts.serials.length) throw new Error(`${it.name} is not tracked by serial number`);
  const lotQ=new Map(); let whQty=0;
  S.stockMoves.forEach(m=>{ if(m.itemId!==it.id||m.whId!==whId) return; whQty+=m.qty; if(m.lotId) lotQ.set(m.lotId,q4((lotQ.get(m.lotId)||0)+m.qty)); });
  const pendSer=new Set();
  pending.forEach(p=>{ if(p.itemId!==it.id||p.whId!==whId) return; whQty-=p.qty; if(p.lotId) lotQ.set(p.lotId,q4((lotQ.get(p.lotId)||0)-p.qty)); (p.serialIds||[]).forEach(s=>pendSer.add(s)); });
  const room0=Math.max(q4(whQty),0);
  // opts.allowShort: deliveries and sales invoices issue material even without stock on hand (owner, 23 Dec 2026);
  // the shortfall is issued at the last known cost and shows as negative stock, as with "allow negative stock".
  if(need>room0+0.00001&&(!(cfg.allowNegative||opts.allowShort)||it.trackSerial))
    throw new Error(`Insufficient stock of ${it.name} in ${whLabel(whId)}: available ${room0} ${it.unit||'EA'}, required ${need}.`+(cfg.allowNegative?'':' Receive stock first, or allow negative stock in Warehouses & settings.'));
  const fifo=cfg.costing==='fifo';
  const unitAvg=stkAvgCost(it.id);
  const lotIdx=new Map(S.stockLots.map((l,i)=>[l.id,i]));
  const lots=S.stockLots.filter(l=>l.itemId===it.id&&l.whId===whId&&(lotQ.get(l.id)||0)>0.00001).sort((a,b)=>{
    if(!fifo){ const ea=a.expiry||'9999-12-31', eb=b.expiry||'9999-12-31'; if(ea!==eb) return ea<eb?-1:1; }
    if(a.receivedOn!==b.receivedOn) return a.receivedOn<b.receivedOn?-1:1;
    return lotIdx.get(a.id)-lotIdx.get(b.id);
  });
  const allocs=[];
  if(it.trackSerial){
    const rank=new Map(lots.map((l,i)=>[l.id,i]));
    const pool=S.stockSerials.filter(s=>s.itemId===it.id&&s.whId===whId&&s.status==='in'&&!pendSer.has(s.id));
    let picks;
    if(opts.serials&&opts.serials.length){
      if(new Set(opts.serials).size!==opts.serials.length)throw new Error(it.name+': a serial number is entered twice');
      if(opts.serials.length!==need) throw new Error(`${it.name}: ${opts.serials.length} serial number(s) entered for a quantity of ${need}`);
      const byNo=new Map(pool.map(s=>[s.serial,s]));
      picks=opts.serials.map(sn=>{ const r=byNo.get(sn); if(!r) throw new Error(`Serial ${sn} of ${it.name} is not in stock in ${whLabel(whId)}`); return r; });
    } else {
      if(pool.length<need) throw new Error(`Insufficient stock of ${it.name} in ${whLabel(whId)}: ${pool.length} unit(s) with serial numbers available, ${need} required`);
      pool.sort((a,b)=>(rank.get(a.lotId)??1e9)-(rank.get(b.lotId)??1e9));
      picks=pool.slice(0,need);
    }
    const g=new Map();
    picks.forEach(s=>{ const e=g.get(s.lotId)||{lotId:s.lotId,qty:0,serials:[],serialIds:[]}; e.qty+=1; e.serials.push(s.serial); e.serialIds.push(s.id); g.set(s.lotId,e); });
    g.forEach(e=>{ const lot=S.stockLots.find(l=>l.id===e.lotId); allocs.push({...e,unitCost:fifo&&lot?lot.unitCost:unitAvg}); });
  } else {
    let left=need, room=room0;
    for(const lot of lots){
      if(left<=0.00001) break;
      const take=q4(Math.min(left,lotQ.get(lot.id),room));
      if(take<=0) continue;
      allocs.push({lotId:lot.id,qty:take,unitCost:fifo?lot.unitCost:unitAvg,serials:[],serialIds:[]});
      left=q4(left-take); room=q4(room-take);
    }
    // stock already negative: the rest is issued at the last known cost and shows as negative stock
    if(left>0.00001) allocs.push({lotId:null,qty:left,unitCost:unitAvg,serials:[],serialIds:[]});
  }
  allocs.forEach(a=>{ a.value=r2(a.qty*a.unitCost); });
  return {itemId:it.id,whId,qty:need,allocs,value:r2(allocs.reduce((s,a)=>s+a.value,0)),unitCost:unitAvg};
}
// writes issue movements for a plan (outflow: negative qty and value)
function stkApplyIssue(plan,o){
  return plan.allocs.map(a=>{
    const mv={id:uid('mv'),seq:nextStockSeq(),date:o.date,itemId:plan.itemId,whId:plan.whId,lotId:a.lotId||null,
      qty:-a.qty,unitCost:a.unitCost,value:-a.value,type:o.type,src:o.src,ref:o.ref,serials:a.serials||[],serialIds:a.serialIds||[]};
    S.stockMoves.push(mv);
    (a.serialIds||[]).forEach(id=>{ const s=S.stockSerials.find(x=>x.id===id); if(s){ s.status='out'; s.moveOutId=mv.id; } });
    return mv;
  });
}
// writes a receipt: one lot per receipt, one movement, and one record per serial number
function stkApplyReceipt(it,whId,o){
  const qty=q4(o.qty);
  if(!(qty>0)) throw new Error(`${it.name}: quantity must be greater than zero`);
  const unitCost=o.value!=null?q4(o.value/qty):q4(o.unitCost||0);
  const value=o.value!=null?r2(o.value):r2(qty*unitCost);
  if(it.trackSerial&&!Number.isInteger(qty)) throw new Error(`${it.name} is tracked by serial number: quantities must be whole units`);
  const serials=(o.serials||[]).map(s=>String(s).trim()).filter(Boolean);
  if(it.trackSerial){
    if(serials.length!==qty) throw new Error(`${it.name} is tracked by serial number: enter exactly ${qty} serial number(s), one for each unit`);
    if(new Set(serials).size!==serials.length) throw new Error(`${it.name}: a serial number is entered twice`);
    serials.forEach(sn=>{ if(S.stockSerials.some(s=>s.itemId===it.id&&s.serial===sn)) throw new Error(`Serial ${sn} of ${it.name} was already received`); });
  } else if(serials.length) throw new Error(`${it.name} is not tracked by serial number`);
  const lotNo=String(o.lotNo||'').trim();
  if(it.trackLot&&!lotNo) throw new Error(`${it.name} is tracked by lot: enter the lot or batch number`);
  if(o.expiry&&o.date&&o.expiry<o.date) throw new Error(`${it.name}: expiry ${o.expiry} is before the receipt date ${o.date}`);
  const cert=o.cert&&(o.cert.type||o.cert.ref)?{type:o.cert.type||'',ref:String(o.cert.ref||'').trim(),date:o.cert.date||o.date||''}:null;
  if(cert&&cert.type&&!cert.ref) throw new Error(`${it.name}: enter the ${cert.type} certificate reference`);
  const lot={id:uid('lot'),itemId:it.id,whId,lotNo:lotNo||o.ref||'',expiry:o.expiry||'',receivedOn:o.date,unitCost,cert,src:o.src||'',ref:o.ref||''};
  S.stockLots.push(lot);
  // Units sold or delivered before they were in stock left negative stock at the last known cost. When they arrive,
  // the difference between that cost and the receipt cost belongs to cost of sales, so the warehouse is not left
  // with value and no quantity.
  const before=stkQty(it.id,whId),covered=before<0?Math.min(qty,-before):0,beforeValue=covered?stkValue(it.id,whId):0;
  const mv={id:uid('mv'),seq:nextStockSeq(),date:o.date,itemId:it.id,whId,lotId:lot.id,qty,unitCost,value,type:o.type||'receipt',src:o.src||'',ref:o.ref||'',serials,serialIds:[]};
  S.stockMoves.push(mv);
  if(covered>0.00001){
    const issued=r2(beforeValue*covered/before),adjust=r2(r2(covered*unitCost)-issued);
    if(Math.abs(adjust)>=0.01&&it.inventoryAccount&&it.expenseAccount){
      const je=post(o.date,`Cost of goods sold before receipt – ${it.name} (${o.ref||''})`,adjust>0?[{account:it.expenseAccount,debit:adjust},{account:it.inventoryAccount,credit:adjust}]:[{account:it.inventoryAccount,debit:-adjust},{account:it.expenseAccount,credit:-adjust}],'STK');
      S.stockMoves.push({id:uid('mv'),seq:nextStockSeq(),date:o.date,itemId:it.id,whId,lotId:null,qty:0,unitCost:0,value:-adjust,type:'cost-adjust',src:o.src||'',ref:o.ref||'',jeId:je.id,serials:[],serialIds:[]});
    }
  }
  serials.forEach(sn=>{ const rec={id:uid('sn'),itemId:it.id,whId,lotId:lot.id,serial:sn,status:'in',moveInId:mv.id,moveOutId:null}; S.stockSerials.push(rec); mv.serialIds.push(rec.id); });
  return {lot,move:mv,value};
}

/* ----- documents ----- */
function createStockReceipt(o){
  if(!whById(o.whId)) throw new Error('Choose a warehouse');
  checkEntryDate(o.date);
  const offset=stkCheckAccount(o.offsetAcc||INV_OPEN_ACC,['equity','expense','revenue'],'Offset account');
  let doc;
  atomicRun(()=>{
    const prepared=[], jl={};
    o.lines.forEach(l=>{
      const it=stkItemOf(l); stkCheckDate(it.id,o.date);
      if(!it.inventoryAccount) throw new Error(`${it.name}: set an inventory account on the product first`);
      const f=uomFactor(it,l.unit), base=q4(l.qty*f), unitCost=q4((Number(l.unitCost)||0)/f);
      const value=r2(base*unitCost);
      jl[it.inventoryAccount]=r2((jl[it.inventoryAccount]||0)+value);
      prepared.push({it,base,unitCost,value,line:l});
    });
    const no=nextSeqNo('SR');
    doc=stkDocNew('receipt',no,o.date,o.whId,{memo:String(o.memo||'')});
    const total=r2(Object.values(jl).reduce((s,v)=>s+v,0));
    if(total>0){ const je=post(o.date,`Stock receipt ${no}${o.memo?' – '+o.memo:''}`,[...Object.entries(jl).map(([a,v])=>({account:a,debit:v})),{account:offset,credit:total}],'STK','',docJournalId(o.date,no)); doc.jeId=je.id; }
    prepared.forEach(p=>{
      const cert={type:(p.line.cert||{}).type,ref:(p.line.cert||{}).ref,date:o.date};
      const r=stkApplyReceipt(p.it,o.whId,{qty:p.base,unitCost:p.unitCost,date:o.date,src:'SR:'+doc.id,ref:no,type:'receipt',lotNo:p.line.lotNo,expiry:p.line.expiry,cert,serials:p.line.serials});
      doc.lines.push({itemId:p.it.id,itemName:p.it.name,qty:p.base,unit:p.it.unit,value:r.value,lotNo:r.lot.lotNo});
      doc.value=r2(doc.value+r.value);
    });
    auditLog('stock receipt',no,`${o.lines.length} line(s), ${fmt(doc.value)}`);
  });
  return doc;
}
function createStockIssue(o){
  if(!whById(o.whId)) throw new Error('Choose a warehouse');
  checkEntryDate(o.date);
  const costAcc=stkCheckAccount(o.costAcc,['expense'],'Charge to account');
  let doc;
  atomicRun(()=>{
    const pending=[], plans=[];
    o.lines.forEach(l=>{
      const it=stkItemOf(l); stkCheckDate(it.id,o.date);
      const base=q4(l.qty*uomFactor(it,l.unit));
      const plan=stkIssuePlan(it,o.whId,base,{pending,serials:l.serials});
      pending.push(...stkPendingFrom(plan));
      plans.push({it,plan});
    });
    const jl={}; let total=0;
    plans.forEach(({it,plan})=>{
      if(!it.inventoryAccount) throw new Error(`${it.name}: set an inventory account on the product first`);
      jl[it.inventoryAccount]=r2((jl[it.inventoryAccount]||0)+plan.value); total=r2(total+plan.value);
    });
    const no=nextSeqNo('SI');
    doc=stkDocNew('issue',no,o.date,o.whId,{memo:String(o.memo||''),costAcc});
    if(total>0){ const je=post(o.date,`Stock issue ${no}${o.memo?' – '+o.memo:''}`,[{account:costAcc,debit:total},...Object.entries(jl).map(([a,v])=>({account:a,credit:v}))],'STK','',docJournalId(o.date,no)); doc.jeId=je.id; }
    plans.forEach(({it,plan})=>{
      stkApplyIssue(plan,{type:'issue',date:o.date,src:'SI:'+doc.id,ref:no});
      doc.lines.push({itemId:it.id,itemName:it.name,qty:plan.qty,unit:it.unit,value:plan.value}); doc.value=r2(doc.value+plan.value);
    });
    auditLog('stock issue',no,`${fmt(doc.value)} to ${costAcc}`);
  });
  return doc;
}
function createStockTransfer(o){
  if(!whById(o.fromWh)||!whById(o.toWh)) throw new Error('Choose the from and to warehouses');
  if(o.fromWh===o.toWh) throw new Error('The from and to warehouses must be different');
  checkEntryDate(o.date);
  let doc;
  atomicRun(()=>{
    const no=nextSeqNo('ST');
    const pending=[], plans=[];
    o.lines.forEach(l=>{
      const it=stkItemOf(l); stkCheckDate(it.id,o.date);
      const base=q4(l.qty*uomFactor(it,l.unit));
      const plan=stkIssuePlan(it,o.fromWh,base,{pending,serials:l.serials});
      pending.push(...stkPendingFrom(plan));
      plans.push({it,plan});
    });
    doc=stkDocNew('transfer',no,o.date,o.fromWh,{toWhId:o.toWh,memo:String(o.memo||'')});
    plans.forEach(({it,plan})=>{
      plan.allocs.forEach(a=>{
        const src=a.lotId?S.stockLots.find(x=>x.id===a.lotId):null;
        const outMv={id:uid('mv'),seq:nextStockSeq(),date:o.date,itemId:it.id,whId:o.fromWh,lotId:a.lotId||null,qty:-a.qty,unitCost:a.unitCost,value:-a.value,type:'transfer-out',src:'ST:'+doc.id,ref:no,serials:a.serials||[],serialIds:a.serialIds||[]};
        S.stockMoves.push(outMv);
        const lot={id:uid('lot'),itemId:it.id,whId:o.toWh,lotNo:src?src.lotNo:no,expiry:src?src.expiry:'',receivedOn:src?src.receivedOn:o.date,unitCost:src?src.unitCost:a.unitCost,cert:src?src.cert:null,src:'ST:'+doc.id,ref:no};
        S.stockLots.push(lot);
        const inMv={id:uid('mv'),seq:nextStockSeq(),date:o.date,itemId:it.id,whId:o.toWh,lotId:lot.id,qty:a.qty,unitCost:a.unitCost,value:a.value,type:'transfer-in',src:'ST:'+doc.id,ref:no,serials:a.serials||[],serialIds:a.serialIds||[]};
        S.stockMoves.push(inMv);
        (a.serialIds||[]).forEach(sid=>{ const s=S.stockSerials.find(x=>x.id===sid); if(s){ s.whId=o.toWh; s.lotId=lot.id; s.status='in'; s.moveOutId=outMv.id; s.moveInId=inMv.id; } });
      });
      doc.lines.push({itemId:it.id,itemName:it.name,qty:plan.qty,unit:it.unit,value:plan.value}); doc.value=r2(doc.value+plan.value);
    });
    auditLog('stock transfer',no,`${whLabel(o.fromWh)} to ${whLabel(o.toWh)}`);
  });
  return doc;
}
function createStockCount(o){
  if(!whById(o.whId)) throw new Error('Choose a warehouse');
  checkEntryDate(o.date);
  let doc;
  atomicRun(()=>{
    const seen=new Set(), jl=[], plans=[];
    let lossTotal=0, gainTotal=0;
    o.lines.forEach(l=>{
      const it=stkItemOf(l);
      if(seen.has(it.id)) throw new Error(`${it.name} appears on two lines`); seen.add(it.id);
      stkCheckDate(it.id,o.date);
      const counted=q4(l.qty*uomFactor(it,l.unit));
      const diff=q4(counted-stkQty(it.id,o.whId));
      if(Math.abs(diff)<0.00001) return;
      if(!it.inventoryAccount) throw new Error(`${it.name}: set an inventory account on the product first`);
      if(diff<0){
        const plan=stkIssuePlan(it,o.whId,-diff,{});
        plans.push({it,kind:'out',plan,diff});
        jl.push({account:it.inventoryAccount,credit:plan.value}); lossTotal=r2(lossTotal+plan.value);
      } else {
        if(it.trackSerial) throw new Error(`${it.name} is tracked by serial number: record extra units with a Stock receipt and their serial numbers`);
        const unitCost=stkAvgCost(it.id), value=r2(diff*unitCost);
        plans.push({it,kind:'in',diff,unitCost,value});
        jl.push({account:it.inventoryAccount,debit:value}); gainTotal=r2(gainTotal+value);
      }
    });
    if(!plans.length) throw new Error('The counted quantities match the system. Nothing to post.');
    const no=nextSeqNo('SC');
    doc=stkDocNew('count',no,o.date,o.whId,{memo:String(o.memo||'')});
    if(lossTotal>0||gainTotal>0){
      const adjustment=stkCheckAccount(o.adjustAcc||INV_COUNT_ACC,['expense'],'Stock adjustment account');
      if(lossTotal>0)jl.push({account:adjustment,debit:lossTotal});
      if(gainTotal>0)jl.push({account:adjustment,credit:gainTotal});
    }
    if(jl.some(x=>(x.debit||0)>0||(x.credit||0)>0)){ const je=post(o.date,`Stock count ${no}${o.memo?' – '+o.memo:''}`,jl,'STK','',docJournalId(o.date,no)); doc.jeId=je.id; }
    plans.forEach(p=>{
      if(p.kind==='out'){
        stkApplyIssue(p.plan,{type:'count-out',date:o.date,src:'SC:'+doc.id,ref:no});
        doc.lines.push({itemId:p.it.id,itemName:p.it.name,qty:p.diff,unit:p.it.unit,value:-p.plan.value});
        doc.value=r2(doc.value-p.plan.value);
      } else {
        stkApplyReceipt(p.it,o.whId,{qty:p.diff,unitCost:p.unitCost,value:p.value,date:o.date,src:'SC:'+doc.id,ref:no,type:'count-in',lotNo:'CNT-'+no});
        doc.lines.push({itemId:p.it.id,itemName:p.it.name,qty:p.diff,unit:p.it.unit,value:p.value});
        doc.value=r2(doc.value+p.value);
      }
    });
    auditLog('stock count',no,`${plans.length} line(s) adjusted, net ${fmt(gainTotal-lossTotal)}`);
  });
  return doc;
}
// receipt of bill lines into stock: the value comes from the bill (already posted to the inventory account)
function receiveBill(billId,o){
  const bill=S.bills.find(b=>b.id===billId); if(!bill) throw new Error('Bill not found');
  if(!whById(o.whId)) throw new Error('Choose a warehouse');
  checkEntryDate(o.date);
  let doc;
  atomicRun(()=>{
    const no=nextSeqNo('GR');
    doc=stkDocNew('bill-receipt',no,o.date,o.whId,{billId:bill.id,memo:`Bill ${bill.no}`});
    o.lines.forEach(l=>{
      const bl=bill.lines[l.idx]; if(!bl) throw new Error('Bill line not found');
      const it=itemById(bl.itemId); if(!it||it.type!=='material') throw new Error(`${bl.desc}: not a stock item`);
      const qty=q4(Number(l.qty)||0); if(!(qty>0)) return;
      stkCheckDate(it.id,o.date);
      const billBase=q4(bl.qty*uomFactor(it,bl.unit)), done=q4(bl.recvBase||0), remain=q4(billBase-done);
      if(qty>remain+0.00001) throw new Error(`${bl.desc}: ${qty} is more than the ${remain} ${it.unit} still to receive`);
      const value=Math.abs(qty-remain)<0.00001?r2((bl.net||0)-(bl.recvValue||0)):r2(qty/billBase*(bl.net||0));
      const cert={type:(l.cert||{}).type,ref:(l.cert||{}).ref,date:o.date};
      const r=stkApplyReceipt(it,o.whId,{qty,value,date:o.date,src:'BILL:'+bill.id,ref:bill.no,type:'bill-receipt',lotNo:l.lotNo,expiry:l.expiry,cert,serials:l.serials});
      bl.recvBase=q4(done+qty); bl.recvValue=r2((bl.recvValue||0)+value);
      doc.lines.push({itemId:it.id,itemName:it.name,qty,unit:it.unit,value:r.value,lotNo:r.lot.lotNo}); doc.value=r2(doc.value+r.value);
    });
    if(!doc.lines.length) throw new Error('Enter a quantity to receive on at least one line');
    auditLog('stock receipt',no,`against bill ${bill.no}, ${fmt(doc.value)}`);
  });
  return doc;
}
// sales: called after the journal entries are posted
function applyInvoiceStock(stockIssues,date,irn){
  const ids=[];
  stockIssues.forEach(s=>{ stkApplyIssue(s.plan,{type:'sale',date,src:'INV:'+irn,ref:irn}).forEach(m=>ids.push(m.id)); });
  return ids;
}
// credit note: the goods come back at the cost they left at
function applyCreditStock(inv,day,cnNo){
  (inv.stockMoveIds||[]).forEach(id=>{
    const m=S.stockMoves.find(x=>x.id===id); if(!m||m.qty>=0) return;
    const q=-m.qty;
    const mv={id:uid('mv'),seq:nextStockSeq(),date:day,itemId:m.itemId,whId:m.whId,lotId:m.lotId||null,qty:q,unitCost:m.unitCost,value:r2(q*m.unitCost),type:'return',src:'CN:'+cnNo,ref:cnNo,serials:m.serials||[],serialIds:m.serialIds||[]};
    S.stockMoves.push(mv);
    (m.serialIds||[]).forEach(sid=>{ const s=S.stockSerials.find(x=>x.id===sid); if(s){ s.status='in'; s.moveInId=mv.id; s.moveOutId=null; } });
  });
}
// deleting an invoice that was never credited takes its stock movements back, unless later stock moves depend on them
function stkRemoveInvoiceMoves(inv){
  const ids=new Set(inv.stockMoveIds||[]); if(!ids.size) return;
  const mine=S.stockMoves.filter(m=>ids.has(m.id));
  const maxSeq=Math.max(0,...mine.map(m=>m.seq||0));
  const items=new Set(mine.map(m=>m.itemId));
  const later=S.stockMoves.find(m=>!ids.has(m.id)&&items.has(m.itemId)&&(m.seq||0)>maxSeq);
  if(later) throw new Error(`Stock of ${itemById(later.itemId)?.name||'an item'} was moved after this invoice. Issue a credit note instead of deleting the invoice.`);
  S.stockMoves=S.stockMoves.filter(m=>!ids.has(m.id));
  S.stockSerials.forEach(s=>{ if(s.moveOutId&&ids.has(s.moveOutId)){ s.status='in'; s.moveOutId=null; } });
}

/* ----- posting handlers used by the screens ----- */
function stkAccOpts(types,sel){ return S.coa.filter(a=>types.includes(a.type)&&a.active!==false).map(a=>`<option value="${esc(a.code)}" ${a.code===sel?'selected':''}>${esc(a.code)} · ${esc(a.name)}</option>`).join(''); }
function stkAddRow(boxId){
  const box=document.getElementById(boxId); if(!box) return;
  const kind=box.dataset.kind;
  const opts=stockItems().map(it=>`<option value="${esc(it.id)}">${esc(it.code)} · ${esc(it.name)}</option>`).join('');
  const isRc=kind==='receipt', isCt=kind==='count';
  const r=document.createElement('div'); r.className='row line stk-row';
  r.innerHTML=`<div class="stack"><div style="display:flex;gap:6px"><input class="sk-bc" placeholder="Barcode: scan or type, then Enter" style="flex:1" onkeydown="stkBcKey(event,this)"><button type="button" class="ghost" onclick="stkCamScan(this)" title="Scan with camera">📷</button></div>
      <select class="sk-it" aria-label="Stock item" onchange="stkItemPick(this)"><option value="">Item…</option>${opts}</select>${isCt?'<span class="sk-sys muted"></span>':''}</div>
    <select class="sk-u" title="${ERPText.markupLabel("Unit")}"></select>
    <input class="sk-q" type="number" step="any" min="0" placeholder="${isCt?'Counted quantity':'Quantity'}">
    ${isRc?'<input class="sk-c" type="number" step="0.0001" min="0" placeholder="Unit cost excl. VAT (per unit above)">':''}
    ${isRc?("<input class=\"sk-l\" placeholder=\"Lot / batch no.\"><input class=\"sk-x\" type=\"date\" title=\""+ERPText.markupLabel("Expiry date")+"\"><select class=\"sk-ct\" title=\""+ERPText.markupLabel("Certificate type")+"\"><option value=\"\">No certificate</option><option>MTC</option><option>SDS</option><option>CoC</option><option"+" value=\"Other\""+">"+ERPText.markupLabel("Other")+"</option></select><input class=\"sk-cr\" placeholder=\""+ERPText.markupLabel("Certificate no.")+"\">"):''}
    ${!isCt?'<input class="sk-s" placeholder="Serial numbers, for serial-tracked items">':''}
    <button type="button" class="ghost" onclick="this.closest('.stk-row').remove()">✕</button>`;
  box.appendChild(r);
}
function stkItemPick(sel){
  const row=sel.closest('.stk-row'), it=itemById(sel.value);
  const u=row.querySelector('.sk-u');
  if(!it){ u.innerHTML=''; return; }
  u.innerHTML=uomList(it).map(x=>`<option value="${esc(x.unit)}">${esc(x.unit)}${x.factor!==1?` (= ${x.factor} ${esc(it.unit)})`:''}</option>`).join('');
  const sys=row.querySelector('.sk-sys');
  if(sys){ const wh=sel.form?.elements?.whId?.value; sys.textContent=`On hand: ${stkQty(it.id,wh)} ${it.unit||'EA'}`; }
}
function stkBcKey(e,inp){ if(e.key!=='Enter') return; e.preventDefault(); stkBcSet(inp.closest('.stk-row'),inp.value); }
function stkBcSet(row,code){
  code=String(code||'').trim(); if(!code) return;
  const it=S.items.find(i=>String(i.barcode||'')===code);
  if(!it||it.type!=='material'){ toast(`No stock item has barcode ${code}`,true); return; }
  row.querySelector('.sk-it').value=it.id; stkItemPick(row.querySelector('.sk-it'));
  row.querySelector('.sk-bc').value=code;
  row.querySelector('.sk-q')?.focus();
}
// camera barcode reading uses the browser's BarcodeDetector (Chrome and Edge)
async function stkCamScan(btn){
  const row=btn.closest('.stk-row');
  if(!('BarcodeDetector' in window)||!navigator.mediaDevices?.getUserMedia){ toast('Camera scanning works in Chrome or Edge. Use a USB or Bluetooth scanner, or type the barcode and press Enter.',true); return; }
  let stream;
  try{ stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}}); }
  catch(err){ toast('Camera not available: '+err.message,true); return; }
  const wrap=document.createElement('div');
  wrap.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:16px';
  wrap.innerHTML='<div style="color:#fff">Point the camera at the barcode</div>';
  const v=document.createElement('video'); v.setAttribute('playsinline',''); v.muted=true; v.style.cssText='max-width:95vw;max-height:70vh;border-radius:8px'; v.srcObject=stream;
  const cancel=document.createElement('button'); cancel.type='button'; cancel.className='ghost'; cancel.textContent=ERPText.text("Cancel");
  wrap.append(v,cancel); document.body.appendChild(wrap);
  let done=false;
  const stop=()=>{if(done)return;done=true;stream.getTracks().forEach(t=>t.stop());v.srcObject=null;wrap.remove();window.removeEventListener('pagehide',stop);};
  window.addEventListener('pagehide',stop);
  cancel.onclick=stop;
  let det;
  try{await v.play();if(done)return;det=new BarcodeDetector({formats:['code_128','ean_13','ean_8','upc_a','upc_e','code_39','qr_code']});}
  catch(e){if(!done){stop();toast('Camera scanning unavailable. Enter the barcode manually.',true)}return;}
  const loop=async()=>{
    if(done) return;
    try{ const codes=await det.detect(v); if(done)return; if(codes.length){ const code=codes[0].rawValue; stop(); row.querySelector('.sk-bc').value=code; stkBcSet(row,code); return; } }catch(e){if(!done){stop();toast('Barcode scan failed. Enter the barcode manually.',true)}return;}
    setTimeout(loop,250);
  };
  loop();
}
function stkReadRows(f,kind){
  const rows=[...f.querySelectorAll('.stk-row')].map((r,i)=>{
    const g=c=>r.querySelector(c)?.value??'';
    return {line:i+1,itemId:g('.sk-it'),unit:g('.sk-u'),qty:Number(g('.sk-q'))||0,unitCost:Number(g('.sk-c'))||0,
      lotNo:String(g('.sk-l')).trim(),expiry:g('.sk-x'),cert:{type:g('.sk-ct'),ref:String(g('.sk-cr')).trim()},serials:parseSerials(g('.sk-s'))};
  }).filter(r=>r.itemId||r.qty);
  if(!rows.length) throw new Error('Add at least one line');
  rows.forEach(r=>{
    if(!r.itemId) throw new Error(`Line ${r.line}: choose an item`);
    if(kind!=='count'&&!(r.qty>0)) throw new Error(`Line ${r.line}: enter a quantity greater than zero`);
    if(kind==='count'&&r.qty<0) throw new Error(`Line ${r.line}: the counted quantity cannot be negative`);
  });
  return rows;
}
function stkSubmit(e,kind){
  e.preventDefault();
  const f=e.target, fd=Object.fromEntries(new FormData(f));
  try{
    const rows=stkReadRows(f,kind);
    let doc;
    if(kind==='receipt') doc=createStockReceipt({whId:fd.whId,date:fd.date,offsetAcc:fd.offset,memo:fd.memo,lines:rows});
    else if(kind==='issue') doc=createStockIssue({whId:fd.whId,date:fd.date,costAcc:fd.costAcc,memo:fd.memo,lines:rows});
    else if(kind==='transfer') doc=createStockTransfer({fromWh:fd.whId,toWh:fd.toWhId,date:fd.date,memo:fd.memo,lines:rows});
    else doc=createStockCount({whId:fd.whId,date:fd.date,memo:fd.memo,adjustAcc:fd.adjustAcc,lines:rows});
    save(); render(); toast(`${doc.no} posted${doc.value?` · value ${fmt(doc.value)}`:''}`);
  }catch(err){ toast(err.message,true); }
  return false;
}
function stkRecvSubmit(e,billId){
  e.preventDefault();
  const f=e.target, fd=Object.fromEntries(new FormData(f));
  try{
    const lines=[...f.querySelectorAll('.rcv-row')].map(r=>({idx:Number(r.dataset.idx),qty:Number(r.querySelector('.rq').value)||0,lotNo:r.querySelector('.rl').value.trim(),expiry:r.querySelector('.rx').value,cert:{type:r.querySelector('.rct').value,ref:r.querySelector('.rcr').value.trim()},serials:parseSerials(r.querySelector('.rs')?.value||'')}));
    const doc=receiveBill(billId,{whId:fd.whId,date:fd.date,lines});
    ui.stkBill=''; save(); render(); toast(`${doc.no} received into stock · value ${fmt(doc.value)}`);
  }catch(err){ toast(err.message,true); }
  return false;
}
function createWarehouse(f){
  const code=String(f.code||'').trim().toUpperCase(),name=String(f.name||'').trim();
  if(!code||!name)throw Error('Warehouse code and name are required');
  if(S.warehouses.some(w=>w.code===code))throw Error(`Warehouse code ${code} already exists`);
  const warehouse={id:uid('wh'),code,name,active:true};
  S.warehouses.push(warehouse);
  return warehouse;
}
function addWarehouse(e){
  e.preventDefault();
  try{
    createWarehouse(Object.fromEntries(new FormData(e.target)));
    save(); render(); toast('Warehouse added');
  }catch(err){toast(err.message,true);}
  return false;
}
/* Edit a warehouse's code and name. Stock movements and documents refer to the warehouse by its ID, so their
   history follows the new name. */
function whEditOpen(id){
  const w=whById(id);if(!w||!erpModuleWrite('inventory'))return;
  const ar=ERPText.language==='ar',t=(en,a)=>ar?a:en;
  const html=`<form onsubmit="return whEditSave(event,'${esc(id)}')"><h3>${esc(t('Edit warehouse','تعديل المستودع'))} · ${esc(w.code)}</h3>
    <div class="grid"><label>${esc(t('Code','الرمز'))}<input name="code" required value="${esc(w.code)}"></label><label>${esc(t('Name','الاسم'))}<input name="name" required value="${esc(w.name)}"></label></div>
    <p class="av-err" data-err></p><div class="actions"><button>${esc(t('Save','حفظ'))}</button><button type="button" class="ghost" onclick="this.closest('.wh-edit').remove()">${esc(t('Cancel','إلغاء'))}</button></div></form>`;
  for(const old of document.querySelectorAll('#app .wh-edit'))old.remove();
  const el=document.createElement('section');el.className='card wh-edit';el.id='whEdit';el.innerHTML=html;
  const anchor=document.querySelector('#app .od-actions')||document.querySelector('#app .card');
  if(anchor)anchor.after(el);else document.querySelector('#app')?.prepend(el);
  el.querySelector('input[name=name]')?.focus();
}
function editWarehouse(id,f){
  const w=whById(id);if(!w)throw Error('Warehouse not found');
  const code=String(f.code||'').trim().toUpperCase(),name=String(f.name||'').trim();
  if(!code||!name)throw Error('Warehouse code and name are required');
  if(S.warehouses.some(x=>x.id!==id&&x.code===code))throw Error(`Warehouse code ${code} already exists`);
  const before=w.code+' · '+w.name;w.code=code;w.name=name;
  auditLog('warehouse',code,`Edited: ${before} → ${code} · ${name}`);
  return w;
}
function whEditSave(e,id){
  e.preventDefault();const err=e.target.querySelector('[data-err]');
  try{editWarehouse(id,Object.fromEntries(new FormData(e.target)));save();render();toast('Warehouse updated');}
  catch(x){if(err)err.textContent=x.message;else toast(x.message,true);}
  return false;
}
function setDefaultWh(id){ const w=whById(id); if(!w||w.active===false) return toast('Only an active warehouse can be the default',true); S.invSettings.defaultWh=id; save(); render(); toast(`${w.name} is now the default warehouse`); }
function toggleWh(id){
  const w=whById(id); if(!w) return;
  if(w.active!==false){
    if(id===invCfg().defaultWh) return toast('Make another warehouse the default first',true);
    // Only stock on hand now blocks it (audit, 24 Dec 2026): an emptied warehouse keeps its history and can be closed.
    const held=[...new Set(S.stockMoves.filter(m=>m.whId===id).map(m=>m.itemId))].filter(it=>Math.abs(stkQty(it,id))>0.00001);
    if(held.length) return toast(`This warehouse still holds stock of ${held.length} product(s). Transfer or count it out first.`,true);
  }
  w.active=w.active===false; save(); render();
}
function saveInvSettings(e){
  e.preventDefault(); const f=Object.fromEntries(new FormData(e.target));
  try{
    const days=Number(f.expiryDays);
    if(!Number.isInteger(days)||days<0||days>3650) throw new Error('Expiry warning must be a whole number of days from 0 to 3650');
    const w=whById(f.defaultWh); if(!w||w.active===false) throw new Error('Choose an active default warehouse');
    S.invSettings={...invCfg(),costing:f.costing==='fifo'?'fifo':'wac',defaultWh:w.id,allowNegative:f.allowNegative==='yes',expiryDays:days};
    save(); render(); toast('Stock settings saved');
  }catch(err){ toast(err.message,true); }
  return false;
}

/* ----- screens ----- */
function vStockOnHand(){
  const cfg=invCfg(), t=today(), lim=addDays(t,Number(cfg.expiryDays)||60);
  const items=stockItems(), lotRem=invLotRemMap();
  const rows=items.map(it=>{
    const q=stkQty(it.id), v=stkValue(it.id), avg=stkAvgCost(it.id), minS=Number(it.minStock)||0;
    const per=(S.warehouses||[]).map(w=>{const x=stkQty(it.id,w.id);return x?`${esc(w.code)}: ${x}`:'';}).filter(Boolean).join(' · ')||'—';
    const low=minS>0&&q<=minS, sug=low?q4(Math.max(Number(it.reorderQty)||0,minS-q)):0;
    const st=q<0?'<span class="pill over">Negative</span>':low?'<span class="pill open">Reorder</span>':("<span class=\"pill paid\">"+ERPText.markupLabel("OK")+"</span>");
    return `<tr><td>${esc(it.code)}</td><td>${esc(it.name)}${it.barcode?`<br><span class="muted">${esc(it.barcode)}</span>`:''}</td><td>${esc(it.unit)}</td>
      <td class="n">${q}</td><td>${esc(per)}</td><td class="n">${fmt(avg)}</td><td class="n">${fmt(v)}</td><td class="n">${minS||'—'}</td><td class="n">${sug||'—'}</td><td>${st}</td></tr>`;
  }).join('')||'<tr><td colspan="10" class="muted">No stock items yet. Set an item type to Material supply under Products, then receive stock.</td></tr>';
  const expLots=S.stockLots.filter(l=>(lotRem.get(l.id)||0)>0.00001&&l.expiry&&l.expiry<=lim).sort((a,b)=>a.expiry<b.expiry?-1:1);
  const expRows=expLots.map(l=>{ const it=itemById(l.itemId); return `<tr><td>${esc(it?.name||'')}</td><td>${esc(whLabel(l.whId))}</td><td>${esc(l.lotNo)}</td><td>${l.expiry}</td><td>${l.expiry<t?("<span class=\"pill over\">"+ERPText.markupLabel("Expired")+"</span>"):("<span class=\"pill partial\">"+ERPText.markupLabel("Expiring")+"</span>")}</td><td class="n">${lotRem.get(l.id)}</td></tr>`; }).join('')||'<tr><td colspan="6" class="muted">Nothing expired or expiring within '+cfg.expiryDays+' days.</td></tr>';
  const stockVal=r2(S.stockMoves.reduce((s,m)=>s+m.value,0));
  const invAccs=new Set(items.map(i=>i.inventoryAccount).filter(Boolean));
  const gl=invGlBalance(invAccs);
  let notRecv=0;
  S.bills.forEach(b=>(b.lines||[]).forEach(l=>{ const it=itemById(l.itemId); if(it&&it.type==='material') notRecv+=(l.net||0)-(l.recvValue||0); }));
  notRecv=r2(notRecv);
  const {unbilledIn,unbilledOut}=materialPendingValues();
  const unexpl=r2(gl-stockVal-notRecv+unbilledIn-unbilledOut);
  const negN=items.filter(i=>stkQty(i.id)<0).length, lowN=items.filter(i=>(Number(i.minStock)||0)>0&&stkQty(i.id)<=Number(i.minStock)).length;
  return `${pageHead('Stock on hand','')}
  <div class="card"><div class="muted">Costing: ${cfg.costing==='fifo'?ERPText.text("FIFO (cost layers)"):ERPText.text("Weighted average")} · Negative stock: ${cfg.allowNegative?'allowed with warning':'blocked'} · Expiry warning: ${cfg.expiryDays} days · Default warehouse: ${esc(whLabel(cfg.defaultWh))}</div>
    <p>${items.length} stock item(s). ${lowN} at or below minimum stock. ${negN} with negative stock. Stock value ${fmt(stockVal)}.</p></div>
  <div class="card"><h3>${ERPText.markupLabel("Stock by item")}</h3>
    <table class="data"><tr><th>${ERPText.markupLabel("Code")}</th><th>${ERPText.markupLabel("Item")}</th><th>${ERPText.markupLabel("Unit")}</th><th class="n">${ERPText.markupLabel("On hand")}</th><th>${ERPText.markupLabel("By warehouse")}</th><th class="n">${ERPText.markupLabel("Avg cost")}</th><th class="n">${ERPText.markupLabel("Value")}</th><th class="n">${ERPText.markupLabel("Min")}</th><th class="n">${ERPText.markupLabel("Suggested order")}</th><th>${ERPText.markupLabel("Status")}</th></tr>${rows}</table></div>
  <div class="card"><h3>${ERPText.markupLabel("Expiry alerts")}</h3>
    <table class="data"><tr><th>${ERPText.markupLabel("Item")}</th><th>${ERPText.markupLabel("Warehouse")}</th><th>${ERPText.markupLabel("Lot")}</th><th>${ERPText.markupLabel("Expiry")}</th><th>${ERPText.markupLabel("Status")}</th><th class="n">${ERPText.markupLabel("Qty")}</th></tr>${expRows}</table></div>
  <div class="card"><h3>${ERPText.markupLabel("Valuation against the ledger")}</h3>
    <table class="data">
      <tr><td>Stock value (stock movements)</td><td class="n">${fmt(stockVal)}</td></tr>
      <tr><td>Inventory accounts in the ledger</td><td class="n">${fmt(gl)}</td></tr>
      <tr><td>Bills posted but not yet received into stock</td><td class="n">${fmt(notRecv)}</td></tr>
      <tr><td>${ERPText.language==='ar'?'مواد مستلمة دون فاتورة':'Received pending supplier bill'}</td><td class="n">${fmt(unbilledIn)}</td></tr>
      <tr><td>${ERPText.language==='ar'?'تكلفة تسليمات غير مفوترة':'Delivered cost pending customer invoice'}</td><td class="n">${fmt(unbilledOut)}</td></tr>
      <tr><td><b>Unexplained difference</b></td><td class="n"><b>${fmt(unexpl)}</b></td></tr>
    </table>
    </div>`;
}
const stockRegister={from:'',to:'',query:'',page:0};
function filterStockRegister(event){
  event.preventDefault();
  const f=Object.fromEntries(new FormData(event.target));
  if(f.from&&f.to&&f.from>f.to){toast('End date cannot be before the start date',true);return false;}
  Object.assign(stockRegister,f,{query:String(f.query||'').trim(),page:0});
  render();
  return false;
}
function changeStockRegisterPage(delta){ stockRegister.page=Math.max(0,stockRegister.page+delta);render(); }
function previewStockDocument(id){
  const doc=S.stockDocs.find(d=>d.id===id);
  if(!doc)return;
  const movements=S.stockMoves.filter(m=>m.ref===doc.no);
  const details=(doc.lines||[]).map(l=>`<tr><td>${esc(l.itemName||'')}</td><td>${esc(l.qty)} ${esc(l.unit)}</td><td>${fmt(l.value)}</td></tr>`).join('');
  const trace=movements.map(m=>`<tr><td>${esc(itemById(m.itemId)?.name||'')}</td><td>${esc(whLabel(m.whId))}</td><td>${esc(m.qty)}</td><td>${esc((m.serials||[]).join(', '))}</td></tr>`).join('');
  showErpDocument(sumouSheet(`<!doctype html><html lang="${ERPText.language}" dir="${ERPText.direction}"><meta charset="utf-8">
  <title>${esc(doc.no)}</title><style>body{font:14px Arial;margin:24px;color:#173b63}table{border-collapse:collapse;width:100%;margin:1em 0}td,th{border:1px solid #dce5ee;padding:8px;text-align:start}@media print{button{display:none}}</style>
  <button onclick="window.print()">${ERPText.markupLabel("Print / Save as PDF")}</button><h1>${esc(ERPText.text(stkTypeLabel(doc.type)))} · ${esc(doc.no)}</h1>
  <p>${esc(doc.date)} · ${esc(whLabel(doc.whId))} ${doc.toWhId?' → '+esc(whLabel(doc.toWhId)):''}</p>
  <p>${esc(doc.memo||'')}</p><p>${ERPText.markupLabel("Journal")} ${esc(doc.jeId||'—')}</p>
  <table><thead><tr><th>${ERPText.markupLabel("Product")}</th><th>${ERPText.markupLabel("Quantity")}</th><th>${ERPText.markupLabel("Value")}</th></tr></thead><tbody>${details}</tbody></table>
  ${trace?`<h2>${ERPText.markupLabel("Stock movements")}</h2><table><tr><th>${ERPText.markupLabel("Product")}</th><th>${ERPText.markupLabel("Warehouse")}</th><th>${ERPText.markupLabel("Quantity")}</th><th>${ERPText.markupLabel("Serial numbers")}</th></tr>${trace}</table>`:''}</html>`));
}
function openStockJournal(id){
  if(!canView('je')||!S.journal.some(j=>j.id===id))return;
  jeMode='list';jeOpen=id;jeQuery=id;jePage=0;jeFilter='';
  go('je','accounting');
}
function vStockDocs(){
  const kind=ui.stkKind||'receipt', t=today(), cfg=invCfg();
  const tabs=[['receipt','Stock receipt'],['issue','Stock issue'],['transfer','Transfer'],['count','Stock count']].map(([k,l])=>`<button type="button" class="${kind===k?'':'ghost'}" onclick="ui.stkKind='${k}';render()">${ERPText.markupLabel(l)}</button>`).join(' ');
  const wh=cfg.defaultWh;
  let form='';
  if(kind==='receipt') form=`<form onsubmit="return stkSubmit(event,'receipt')"><div class="grid">
      <label>${ERPText.markupLabel("Warehouse")}<select name="whId">${whOptions(wh)}</select></label>
      <label>${ERPText.markupLabel("Date")}<input type="date" name="date" value="${t}" required></label>
      <label>${ERPText.markupLabel("Offset account (opening stock or gains)")}<select name="offset" required><option value="">${ERPText.markupLabel("Select.")}</option>${stkAccOpts(['equity','expense','revenue'],INV_OPEN_ACC)}</select></label>
      <label>${ERPText.markupLabel("Memo")}<input name="memo" placeholder="e.g. Opening stock as at 31 Dec"></label></div>
    <p class="muted">Use this for opening balances and goods found. Goods bought on a vendor bill are received from the Receive against bills page, so the value is not posted twice.</p>
    <div class="stk-rows" id="stkRows" data-kind="receipt"></div>
    <div class="actions"><button type="button" class="ghost" onclick="stkAddRow('stkRows')">${ERPText.markupLabel("+ Add line")}</button><button>${ERPText.markupLabel("Post receipt")}</button></div></form>`;
  else if(kind==='issue') form=`<form onsubmit="return stkSubmit(event,'issue')"><div class="grid">
      <label>${ERPText.markupLabel("From warehouse")}<select name="whId">${whOptions(wh)}</select></label>
      <label>${ERPText.markupLabel("Date")}<input type="date" name="date" value="${t}" required></label>
      <label>Charge to (expense account)<select name="costAcc">${stkAccOpts(['expense'],'5010')}</select></label>
      <label>Purpose / equipment<input name="memo" placeholder="e.g. Fuel for crane CR-12"></label></div>
    <div class="stk-rows" id="stkRows" data-kind="issue"></div>
    <div class="actions"><button type="button" class="ghost" onclick="stkAddRow('stkRows')">${ERPText.markupLabel("+ Add line")}</button><button>${ERPText.markupLabel("Post issue")}</button></div></form>`;
  else if(kind==='transfer') form=`<form onsubmit="return stkSubmit(event,'transfer')"><div class="grid">
      <label>${ERPText.markupLabel("From warehouse")}<select name="whId">${whOptions(wh)}</select></label>
      <label>To warehouse<select name="toWhId">${whOptions(S.warehouses.find(w=>w.id!==wh&&w.active!==false)?.id)}</select></label>
      <label>${ERPText.markupLabel("Date")}<input type="date" name="date" value="${t}" required></label>
      <label>${ERPText.markupLabel("Memo")}<input name="memo"></label></div>
    <p class="muted">Transfers move stock at its current cost. No journal entry is needed.</p>
    <div class="stk-rows" id="stkRows" data-kind="transfer"></div>
    <div class="actions"><button type="button" class="ghost" onclick="stkAddRow('stkRows')">${ERPText.markupLabel("+ Add line")}</button><button>${ERPText.markupLabel("Post transfer")}</button></div></form>`;
  else form=`<form onsubmit="return stkSubmit(event,'count')"><div class="grid">
      <label>Warehouse counted<select name="whId">${whOptions(wh)}</select></label>
      <label>Count date<input type="date" name="date" value="${t}" required></label>
      <label>${ERPText.markupLabel("Memo")}<input name="memo" placeholder="e.g. Month-end count"></label></div>
    <label>${ERPText.markupLabel("Stock adjustment account")}<select name="adjustAcc" required><option value="">${ERPText.markupLabel("Select.")}</option>${stkAccOpts(['expense'],INV_COUNT_ACC)}</select></label>
    <div class="stk-rows" id="stkRows" data-kind="count"></div>
    <div class="actions"><button type="button" class="ghost" onclick="stkAddRow('stkRows')">${ERPText.markupLabel("+ Add line")}</button><button>${ERPText.markupLabel("Post count")}</button></div></form>`;
  const {from,to,query}=stockRegister;
  const matches=S.stockDocs.filter(d=>inRange(d.date,from,to)&&(!query||
    [d.no,d.memo,whLabel(d.whId),whLabel(d.toWhId),d.jeId,...(d.lines||[]).map(l=>l.itemName)].join(' ').toLowerCase().includes(query.toLowerCase()))).slice().reverse();
  const pages=Math.max(1,Math.ceil(matches.length/40));
  stockRegister.page=Math.min(stockRegister.page,pages-1);
  const docs=matches.slice(stockRegister.page*40,(stockRegister.page+1)*40).map(d=>`<tr data-record-id="${esc(d.id)}"><td>${esc(d.no)}</td><td>${esc(d.date)}</td><td>${ERPText.markupLabel(stkTypeLabel(d.type))}</td>
    <td>${esc(whLabel(d.whId))}${d.toWhId?' → '+esc(whLabel(d.toWhId)):''}</td>
    <td>${(d.lines||[]).map(l=>esc(l.itemName)+': '+esc(l.qty)+' '+esc(l.unit)).join('<br>')||'—'}</td>
    <td class="n">${fmt(d.value||0)}</td>
    <td>${d.jeId&&canView('je')?`<button type="button" class="ghost" data-id="${esc(d.jeId)}" onclick="openStockJournal(this.dataset.id)">${esc(d.jeId)}</button>`:esc(d.jeId||'—')}</td>
    <td><button type="button" class="ghost" data-id="${esc(d.id)}" onclick="previewStockDocument(this.dataset.id)">${ERPText.markupLabel("Preview")}</button></td></tr>`).join('')||
    '<tr><td colspan="8" class="muted">'+ERPText.markupLabel("No matching stock documents")+'</td></tr>';
  return `${pageHead('Stock documents','')}
  <div class="card"><div class="tabs">${tabs}</div><h3>${ERPText.markupLabel("New")} ${esc(stkTypeLabel(kind).toLowerCase())}</h3>${form}</div>
  <div class="card"><h3>${ERPText.markupLabel("Posted stock documents")}</h3>
    <form class="bar" onsubmit="return filterStockRegister(event)">
      <label>${ERPText.markupLabel("Search")}<input name="query" type="search" value="${esc(query)}"></label>
      <label>${ERPText.markupLabel("From")}<input name="from" type="date" value="${esc(from)}"></label>
      <label>${ERPText.markupLabel("To")}<input name="to" type="date" value="${esc(to)}"></label>
      <button>${ERPText.markupLabel("Filter")}</button>
    </form>
    <div class="bar"><button class="ghost" ${stockRegister.page===0?'disabled':''} onclick="changeStockRegisterPage(-1)">${ERPText.markupLabel("Previous")}</button>
    <span>${stockRegister.page+1} / ${pages} · ${matches.length}</span><button class="ghost" ${stockRegister.page+1===pages?'disabled':''} onclick="changeStockRegisterPage(1)">${ERPText.markupLabel("Next")}</button></div>
    <table class="data"><tr><th>${ERPText.markupLabel("No.")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Type")}</th><th>${ERPText.markupLabel("Warehouse")}</th><th>${ERPText.markupLabel("Lines")}</th><th class="n">${ERPText.markupLabel("Value")}</th><th>${ERPText.markupLabel("Journal")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${docs}</table></div>`;
}
function vReceiveBills(){
  const t=today();
  const pendingOf=b=>(b.lines||[]).map((l,idx)=>{
    const it=itemById(l.itemId); if(!it||it.type!=='material') return null;
    const f=uomFactorOr1(it,l.unit), base=q4(l.qty*f), rec=q4(l.recvBase||0), rem=q4(base-rec);
    return rem>0.00001?{l,idx,it,f,base,rec,rem}:null;
  }).filter(Boolean);
  const list=S.bills.filter(b=>pendingOf(b).length).slice().reverse();
  const rows=list.map(b=>{ const p=pendingOf(b); const val=r2(p.reduce((s,x)=>s+((x.l.net||0)-(x.l.recvValue||0)),0));
    return `<tr><td>${esc(b.no)}</td><td>${esc(b.supplierInvNo)}</td><td>${esc(supName(b.supplierId))}</td><td>${b.date}</td><td>${p.map(x=>esc(x.it.name)).join(', ')}</td><td class="n">${fmt(val)}</td><td><button class="ghost" onclick="ui.stkBill='${b.id}';render()">${ERPText.markupLabel("Receive")}</button></td></tr>`; }).join('')
    ||'<tr><td colspan="7" class="muted">Every material line on posted bills is already in stock.</td></tr>';
  const b=S.bills.find(x=>x.id===ui.stkBill);
  let form='';
  if(b){
    const p=pendingOf(b);
    form=`<div class="card"><h3>${ERPText.markupLabel("Receive")} ${esc(b.no)} (${esc(b.supplierInvNo)}) into stock</h3>
    <form onsubmit="return stkRecvSubmit(event,'${b.id}')"><div class="grid">
      <label>${ERPText.markupLabel("Warehouse")}<select name="whId">${whOptions(invCfg().defaultWh)}</select></label>
      <label>${ERPText.markupLabel("Receipt date")}<input type="date" name="date" value="${t}" required></label></div>
      <p class="muted">Quantities are in the product's base unit. The value is taken from the bill, so the journal is not posted again.</p>
      <table class="data"><tr><th>${ERPText.markupLabel("Item")}</th><th class="n">${ERPText.markupLabel("Bill qty (base)")}</th><th class="n">${ERPText.markupLabel("Received")}</th><th class="n">${ERPText.markupLabel("Receive now")}</th><th>${ERPText.markupLabel("Lot / batch")}</th><th>${ERPText.markupLabel("Expiry")}</th><th>${ERPText.markupLabel("Certificate")}</th><th>${ERPText.markupLabel("Certificate no.")}</th><th>${ERPText.markupLabel("Serial numbers")}</th></tr>
      ${p.map(x=>`<tr class="rcv-row" data-idx="${x.idx}"><td>${esc(x.it.name)}<br><span class="muted">${esc(x.it.unit)}${x.f!==1?` · bill unit ${esc(x.l.unit)} = ${x.f} ${esc(x.it.unit)}`:''}</span></td>
        <td class="n">${x.base}</td><td class="n">${x.rec}</td>
        <td class="n"><input class="rq" type="number" aria-label="Quantity to receive" step="any" min="0" max="${x.rem}" value="${x.rem}" style="width:90px"></td>
        <td><input class="rl" placeholder="${x.it.trackLot?'Required':'Optional'}"></td>
        <td><input class="rx" type="date" aria-label="Lot expiry date"></td>
        <td><select class="rct" aria-label="${ERPText.markupLabel("Certificate type")}"><option value="">${ERPText.markupLabel("None")}</option><option>MTC</option><option>SDS</option><option>CoC</option><option value="Other">${ERPText.markupLabel("Other")}</option></select></td>
        <td><input class="rcr" placeholder="${ERPText.markupLabel("Certificate no.")}"></td>
        <td>${x.it.trackSerial?'<textarea class="rs" rows="2" placeholder="One per unit"></textarea>':'—'}</td></tr>`).join('')}
      </table>
      <div class="actions"><button>${ERPText.markupLabel("Post receipt")}</button><button type="button" class="ghost" onclick="ui.stkBill='';render()">${ERPText.markupLabel("Close")}</button></div></form></div>`;
  }
  return `${pageHead('Receive against bills','')}
  <div class="card"><p class="muted">Vendor bills post the cost to the inventory account. Receiving records the quantities, lots, expiry dates and certificates in the warehouse.</p>
    <table class="data"><tr><th>${ERPText.markupLabel("Bill")}</th><th>${ERPText.markupLabel("Supplier invoice")}</th><th>${ERPText.markupLabel("Supplier")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Stock items")}</th><th class="n">${ERPText.markupLabel("Value to receive")}</th><th></th></tr>${rows}</table></div>
  ${form}`;
}
function vLots(){
  const cfg=invCfg(), t=today(), lim=addDays(t,Number(cfg.expiryDays)||60), rem=invLotRemMap();
  const rows=S.stockLots.filter(l=>(rem.get(l.id)||0)>0.00001).map(l=>{
    const it=itemById(l.itemId), q=rem.get(l.id);
    const st=!l.expiry?'—':l.expiry<t?("<span class=\"pill over\">"+ERPText.markupLabel("Expired")+"</span>"):l.expiry<=lim?("<span class=\"pill partial\">"+ERPText.markupLabel("Expiring")+"</span>"):("<span class=\"pill paid\">"+ERPText.markupLabel("OK")+"</span>");
    const cert=l.cert&&(l.cert.type||l.cert.ref)?`${esc(l.cert.type)} ${esc(l.cert.ref)}`:'—';
    return `<tr><td>${esc(it?.code||'')} ${esc(it?.name||'')}</td><td>${esc(whLabel(l.whId))}</td><td>${esc(l.lotNo)}</td><td>${esc(l.receivedOn)}</td><td>${l.expiry||'—'}</td><td>${st}</td><td class="n">${q} ${esc(it?.unit||'')}</td><td class="n">${fmt(l.unitCost)}</td><td class="n">${fmt(r2(q*l.unitCost))}</td><td>${cert}</td></tr>`;
  }).join('')||'<tr><td colspan="10" class="muted">No lots in stock.</td></tr>';
  const sq=String(ui.stkSerialQ||'').trim().toLowerCase();
  const serRows=S.stockSerials.filter(s=>s.status==='in'&&(!sq||s.serial.toLowerCase().includes(sq))).slice(0,150).map(s=>{ const it=itemById(s.itemId), lot=S.stockLots.find(l=>l.id===s.lotId); return `<tr><td>${esc(s.serial)}</td><td>${esc(it?.name||'')}</td><td>${esc(whLabel(s.whId))}</td><td>${esc(lot?.lotNo||'')}</td></tr>`; }).join('')||'<tr><td colspan="4" class="muted">No serial numbers in stock'+(sq?' matching that search':'')+'.</td></tr>';
  return `${pageHead('Lots, expiry & certificates','')}
  <div class="card"><h3>${ERPText.markupLabel("Lots in stock")}</h3>
    <table class="data"><tr><th>${ERPText.markupLabel("Item")}</th><th>${ERPText.markupLabel("Warehouse")}</th><th>${ERPText.markupLabel("Lot / batch")}</th><th>${ERPText.markupLabel("Received")}</th><th>${ERPText.markupLabel("Expiry")}</th><th>${ERPText.markupLabel("Status")}</th><th class="n">${ERPText.markupLabel("On hand")}</th><th class="n">${ERPText.markupLabel("Unit cost")}</th><th class="n">${ERPText.markupLabel("Value")}</th><th>${ERPText.markupLabel("Certificate")}</th></tr>${rows}</table></div>
  <div class="card"><h3>${ERPText.markupLabel("Serial numbers in stock")}</h3>
    <label>${ERPText.markupLabel("Search serial number")}<input value="${esc(ui.stkSerialQ||'')}" onchange="ui.stkSerialQ=this.value;render()" placeholder="Type and press Enter"></label>
    <table class="data"><tr><th>${ERPText.markupLabel("Serial")}</th><th>${ERPText.markupLabel("Item")}</th><th>${ERPText.markupLabel("Warehouse")}</th><th>${ERPText.markupLabel("Lot")}</th></tr>${serRows}</table></div>`;
}
function vStockLedger(){
  const itemF=ui.stkLedItem||'', whF=ui.stkLedWh||'';
  const moves=S.stockMoves.filter(m=>(!itemF||m.itemId===itemF)&&(!whF||m.whId===whF)).sort((a,b)=>(a.seq||0)-(b.seq||0));
  let run=0,runV=0;
  const all=moves.map(m=>{ run=q4(run+m.qty); runV=r2(runV+m.value); return {m,run,runV}; });
  const shown=all.slice(-400).reverse();
  const itemOpts=`<option value="">${ERPText.markupLabel("All items")}</option>`+stockItems().map(i=>`<option value="${i.id}" ${i.id===itemF?'selected':''}>${esc(i.code)} · ${esc(i.name)}</option>`).join('');
  const whOpt=`<option value="">${ERPText.markupLabel("All warehouses")}</option>`+(S.warehouses||[]).map(w=>`<option value="${w.id}" ${w.id===whF?'selected':''}>${esc(w.code)} · ${esc(w.name)}</option>`).join('');
  const rows=shown.map(({m,run:r,runV})=>{ const it=itemById(m.itemId), lot=m.lotId?S.stockLots.find(l=>l.id===m.lotId):null;
    return `<tr><td>${esc(m.date)}</td><td>${esc(m.ref||'')}</td><td>${esc(m.type)}</td><td>${esc(it?.name||'')}</td><td>${esc(whLabel(m.whId))}</td><td>${esc(lot?.lotNo||'')}</td>
      <td class="n">${m.qty}</td><td class="n">${fmt(m.unitCost)}</td><td class="n">${fmt(m.value)}</td>
      <td class="n">${itemF?r:'—'}</td><td class="n">${itemF?fmt(runV):'—'}</td></tr>`; }).join('')||'<tr><td colspan="11" class="muted">No stock movements yet.</td></tr>';
  return `${pageHead('Stock ledger','')}
  <div class="card"><div class="grid">
    <label>${ERPText.markupLabel("Item")}<select onchange="ui.stkLedItem=this.value;render()">${itemOpts}</select></label>
    <label>${ERPText.markupLabel("Warehouse")}<select onchange="ui.stkLedWh=this.value;render()">${whOpt}</select></label></div>
    <p class="muted">Most recent 400 movements. Filter by item to see the running quantity and value.</p>
    <table class="data"><tr><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Reference")}</th><th>${ERPText.markupLabel("Type")}</th><th>${ERPText.markupLabel("Item")}</th><th>${ERPText.markupLabel("Warehouse")}</th><th>${ERPText.markupLabel("Lot")}</th><th class="n">${ERPText.markupLabel("Qty")}</th><th class="n">${ERPText.markupLabel("Unit cost")}</th><th class="n">${ERPText.markupLabel("Value")}</th><th class="n">${ERPText.markupLabel("Running qty")}</th><th class="n">${ERPText.markupLabel("Running value")}</th></tr>${rows}</table></div>`;
}
function vWarehouses(){
  const cfg=invCfg();
  const rows=S.warehouses.map(w=>{
    const isDef=w.id===cfg.defaultWh, act=w.active!==false;
    const acts=[erpModuleWrite('inventory')?`<button class="ghost" onclick="whEditOpen('${w.id}')">${ERPText.markupLabel("Edit")}</button>`:'',act&&!isDef?`<button class="ghost" onclick="setDefaultWh('${w.id}')">${ERPText.markupLabel("Make default")}</button>`:'', act&&!isDef?`<button class="ghost" onclick="toggleWh('${w.id}')">${ERPText.markupLabel("Deactivate")}</button>`:'', !act?`<button class="ghost" onclick="toggleWh('${w.id}')">${ERPText.markupLabel("Activate")}</button>`:''].join(' ');
    return `<tr data-record-id="${esc(w.id)}"><td>${esc(w.code)}</td><td>${esc(w.name)}</td><td>${isDef?("<span class=\"pill paid\">"+ERPText.markupLabel("Default")+"</span>"):''}</td><td>${act?ERPText.text("Active"):ERPText.text("Inactive")}</td><td class="n">${fmt(r2(S.stockMoves.filter(m=>m.whId===w.id).reduce((s,m)=>s+m.value,0)))}</td><td class="inline">${acts}</td></tr>`;
  }).join('');
  return `${pageHead('Warehouses & stock settings','')}${directoryTransferBar('warehouses')}
  <div class="card"><h3>${ERPText.markupLabel("Warehouses")}</h3>
    <table class="data"><tr><th>${ERPText.markupLabel("Code")}</th><th>${ERPText.markupLabel("Name")}</th><th></th><th>${ERPText.markupLabel("Status")}</th><th class="n">${ERPText.markupLabel("Stock value")}</th><th></th></tr>${rows}</table>
    <form onsubmit="return addWarehouse(event)" class="grid" style="margin-top:12px"><label>${ERPText.markupLabel("Code")}<input name="code" required placeholder="e.g. DMM"></label><label>${ERPText.markupLabel("Name")}<input name="name" required placeholder="e.g. Dammam yard"></label><div class="actions"><button>${ERPText.markupLabel("Add warehouse")}</button></div></form></div>
  <div class="card"><h3>${ERPText.markupLabel("Stock settings")}</h3>
    <form onsubmit="return saveInvSettings(event)"><div class="grid">
      <label>${ERPText.markupLabel("Costing method")}<select name="costing"><option value="wac" ${cfg.costing!=='fifo'?'selected':''}>${ERPText.markupLabel("Weighted average")}</option><option value="fifo" ${cfg.costing==='fifo'?'selected':''}>${ERPText.markupLabel("FIFO (cost layers)")}</option></select></label>
      <label>${ERPText.markupLabel("Default warehouse for sales issues")}<select name="defaultWh">${whOptions(cfg.defaultWh)}</select></label>
      <label>${ERPText.markupLabel("Negative stock")}<select name="allowNegative"><option value="yes" ${cfg.allowNegative?'selected':''}>${ERPText.markupLabel("Allow, warn and cost at last known cost")}</option><option value="no" ${!cfg.allowNegative?'selected':''}>${ERPText.markupLabel("Block the sale or issue")}</option></select></label>
      <label>${ERPText.markupLabel("Expiry warning (days before expiry)")}<input name="expiryDays" type="number" min="0" max="3650" value="${cfg.expiryDays}"></label></div>
      <p class="muted">Weighted average updates the cost of every product on each receipt. FIFO costs each sale from the oldest receipts. Changing the method affects only later movements.</p>
      <div class="actions"><button>${ERPText.markupLabel("Save stock settings")}</button></div></form></div>`;
}



// A physical movement carries the purchase value or actual issue cost. Only invoices post GL.
function materialWhField(id){
 return '<label>'+esc(ERPText.language==='ar'?'المستودع':'Warehouse')+'<select name="stockWh">'+whOptions(id||invCfg().defaultWh)+'</select></label>';
}
function materialRows(doc,incoming){
 const order=incoming?S.purchaseOrders.find(p=>p.id===doc.poId):S.salesOrders.find(p=>p.id===doc.soId);
 if(!order)return [];
 const rows=new Map();
 for(const r of incoming?doc.lines:doc.rows){
  const id=incoming?r.poLineId:r.soLineId,line=order.lines.find(l=>l.id===id);
  const it=itemById(line?.itemId);
  if(!it||it.type!=='material')continue;
  const qty=q4((rows.get(id)?.qty||0)+Number(r.qty));
  if(!(qty>0))throw Error('Invalid material quantity');
  rows.set(id,{line,it,qty,base:q4(qty*uomFactor(it,line.unit))});
 }
 return [...rows.values()];
}
function materialReverse(doc){
 if(!doc?.physicalId)return;
 const src=S.stockDocs.find(x=>x.id===doc.physicalId);
 if(!src||S.stockDocs.some(x=>x.reversalOf===src.id))throw Error('Review linked stock document');
 checkEntryDate(src.date);
 const rev=stkDocNew('reversal',nextSeqNo('REV'),src.date,src.whId,{reversalOf:src.id,memo:doc.no});
 for(const line of src.lines){
  for(const id of line.moves){
   const m=S.stockMoves.find(x=>x.id===id);
   if(!m||S.stockMoves.some(x=>x.itemId===m.itemId&&x.seq>m.seq&&x.src!==m.src&&x.src!=='REV:'+rev.id))
    throw Error('Reverse subsequent movements for this material first');
   if(m.qty>0&&m.serials?.length)throw Error('Review serialized receipt before reversal');
   const back={...m,id:uid('mv'),seq:nextStockSeq(),qty:-m.qty,value:-m.value,src:'REV:'+rev.id,type:'reversal',reversalOf:id};
   S.stockMoves.push(back);
   for(const sn of m.serialIds||[]){const serial=S.stockSerials.find(x=>x.id===sn);serial.status='in';serial.moveOutId=null;}
  }
  rev.lines.push({...line,qty:-line.qty,value:-line.value,moves:S.stockMoves.filter(m=>line.moves.includes(m.reversalOf)).map(m=>m.id)});
 }
 rev.value=-src.value; delete doc.physicalId;
}
function materialMove(doc,incoming,form={}){
 if(!incoming&&(!['delivered','pod'].includes(g1DnSt(doc))||doc.invId))return materialReverse(doc);
 const rows=materialRows(doc,incoming);
 const date=incoming?doc.date:doc.deliveredOn||doc.date;
 const wh=doc.stockWh||invCfg().defaultWh;
 if(doc.physicalId){
  const old=S.stockDocs.find(x=>x.id===doc.physicalId);
  if(old&&old.whId===wh&&old.date===date&&old.lines.length===rows.length&&rows.every(r=>old.lines.some(l=>l.lineId===r.line.id&&l.itemId===r.it.id&&l.qty===r.base)))return;
  throw Error('Reverse the original movement before changing its quantities or warehouse');
 }
 if(!rows.length)return;
 if(!whById(wh)||whById(wh).active===false)throw Error('Choose an active warehouse');
 checkEntryDate(date);
 const type=incoming?'grn':'delivery',s=stkDocNew(type,doc.no,date,wh,{sourceId:doc.id,memo:doc.no});
 doc.physicalId=s.id;doc.stockWh=wh;
 for(const {it,line,qty,base} of rows){
  stkCheckDate(it.id,date);
  let moves;
  if(incoming){
   if(!Number.isFinite(+line.price)||line.price<0)throw Error('Invalid purchase price');
   const value=r2(qty*line.price);
   moves=[stkApplyReceipt(it,wh,{qty:base,value,date,type,src:'GRN:'+s.id,ref:doc.no,lotNo:form['lot_'+line.id],serials:parseSerials(form['sn_'+line.id])}).move];
  }else{
   // Stock on hand is not a condition for delivering (owner, 23 Dec 2026); a shortfall shows as negative stock.
   const plan=stkIssuePlan(it,wh,base,{allowShort:true});
   moves=stkApplyIssue(plan,{date,type,src:'DN:'+s.id,ref:doc.no});
  }
  const value=r2(Math.abs(moves.reduce((n,m)=>n+m.value,0)));
  s.lines.push({itemId:it.id,itemName:it.name,lineId:line.id,orderQty:qty,qty:base,unit:it.unit,value,moves:moves.map(m=>m.id)});
  s.value=r2(s.value+value);
 }
}
function materialDeliveryValue(line,links,date){
 let qty=0,total=0;
 for(const link of links.filter(x=>x.lineId===line.soLineId&&x.kind==='dn')){
  const d=S.deliveryNotes.find(x=>x.id===link.id);
  if(!d?.physicalId)continue;
  const doc=S.stockDocs.find(x=>x.id===d.physicalId);
  const row=doc?.lines.find(x=>x.lineId===link.lineId&&x.itemId===line.itemId);
  if(!row||doc.date>date)throw Error('Check delivery date and stock document');
  const used=wfEvidenceAllocated('dn',link.id,link.lineId);
  if(q4(used+link.qty)>row.orderQty)throw Error('Delivery quantity exceeded');
  // Prorate cents cumulatively so the last invoice clears the exact delivery cost.
  link.stockCost=r2(r2(row.value*(used+link.qty)/row.orderQty)-r2(row.value*used/row.orderQty));
  link.stockDocId=doc.id;
  total=r2(total+link.stockCost);qty=q4(qty+link.qty);
 }
 if(!qty)return null;
 if(qty!==q4(line.qty))throw Error('Invoice legacy and warehouse deliveries separately');
 return total;
}

function materialPendingValues(){
 const live=new Set([...(S.poReceipts||[]),...(S.deliveryNotes||[])].map(d=>d.physicalId).filter(Boolean));
 let unbilledIn=0,unbilledOut=0;
 for(const d of S.stockDocs)if(live.has(d.id)){
  if(d.type==='grn')unbilledIn+=d.value;
  if(d.type==='delivery')unbilledOut+=d.value;
 }
 for(const b of S.bills)for(const l of b.lines||[])if(l.physicalReceipt)unbilledIn-=l.recvValue;
 for(const i of S.invoices)if(!i.creditedBy)for(const l of i.fulfillment||[])if(l.stockDocId)unbilledOut-=l.stockCost;
 return {unbilledIn:r2(unbilledIn),unbilledOut:r2(unbilledOut)};
}
