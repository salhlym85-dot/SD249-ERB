/* Equipment links (owner's rule, 22 Dec 2026): a product is a type of equipment; each sales-order rental line names
   the actual machine from the fleet. One machine cannot be rented to two customers at the same time: it cannot be on
   two live sales-order lines, or on a sales order and a rental contract, in overlapping periods. A machine belongs to
   one supplier permanently: company-owned fleet machines never go on a supplier purchase order, and a sub-hired
   machine stays with its supplier (set on the machine, or by its first supplier purchase order).
   Shared by the browser (checks before saving) and the server (integrity guard). */
(function(root){
 'use strict';
 const arr=v=>Array.isArray(v)?v:[];
 const live=d=>!!d&&!['cancelled','closed','rejected','void'].includes(String(d.status||''));
 const overlap=(a,b)=>(!a.to||!b.from||b.from<=a.to)&&(!b.to||!a.from||a.from<=b.to);
 // Rental period of a sales order: the customer PO validity, else from the order date with no end.
 function period(data,so){
  const cpo=arr(data?.customerPos).find(c=>c&&c.id===so.cpoId);
  return {from:cpo?.validFrom||so.date||'',to:cpo?.validTo||''};
 }
 function bookings(data){
  const out=[];
  for(const so of arr(data?.salesOrders))if(live(so))for(const l of arr(so.lines))if(l&&l.unitId)
   out.push({unitId:l.unitId,soId:so.id,soNo:so.no||so.id,lineId:l.id,customerId:so.customerId,...period(data,so)});
  return out;
 }
 function contracts(data){
  const out=[];
  for(const c of arr(data?.contracts))if(c&&c.status==='active')for(const u of arr(c.units))if(u&&u.unitId)
   out.push({unitId:u.unitId,contractId:c.id,customerId:c.customerId,soId:c.soId||'',from:c.startDate||'',to:c.endDate||''});
  return out;
 }
 // Supplier PO lines tied to a machine: named on the line, or through the sales-order line it serves.
 function poLinks(data){
  const soLine=new Map();
  for(const so of arr(data?.salesOrders))for(const l of arr(so.lines))if(l)soLine.set(l.id,l);
  const out=[];
  for(const p of arr(data?.purchaseOrders))if(live(p))for(const l of arr(p.lines)){
   const unitId=l&&(l.unitId||soLine.get(l.soLineId)?.unitId);
   if(unitId)out.push({unitId,poId:p.id,poNo:p.no||p.id,lineId:l.id,supplierId:p.supplierId,date:p.date||''});
  }
  return out;
 }
 function owner(data,unitId){
  const u=arr(data?.fleet).find(x=>x&&x.id===unitId);if(!u)return null;
  if(u.ownership!=='subhire')return {kind:'company',supplierId:''};
  if(u.supplierId)return {kind:'supplier',supplierId:u.supplierId,fixed:true};
  const first=poLinks(data).filter(x=>x.unitId===unitId).sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.poNo).localeCompare(String(b.poNo)))[0];
  return {kind:'supplier',supplierId:first?.supplierId||''};
 }
 function issues(data){
  const out=[],add=(code,ref,detail)=>out.push({code,ref,detail});
  const units=new Map(arr(data?.fleet).filter(Boolean).map(u=>[u.id,u])),b=bookings(data),c=contracts(data);
  for(let i=0;i<b.length;i++){
   const x=b[i];
   if(!units.has(x.unitId)){add('equipment_unknown',x.soId+'|'+x.lineId,'Choose a machine from the fleet');continue;}
   for(let j=i+1;j<b.length;j++){const y=b[j];
    if(y.unitId===x.unitId&&overlap(x,y))add('equipment_double_hire',x.unitId+'|'+[x.soNo,y.soNo].sort().join('|')+'|'+[x.lineId,y.lineId].sort().join('|'),'Machine '+(units.get(x.unitId).code||x.unitId)+' is already on '+(x.soNo===y.soNo?'another line of ':'')+[x.soNo,y.soNo].sort().join(' and ')+' in an overlapping period');}
   // A contract made from this sales order is the same booking, not a second one (24 Dec 2026).
   for(const k of c)if(k.unitId===x.unitId&&k.soId!==x.soId&&overlap(x,k))add('equipment_double_hire',x.unitId+'|'+x.soNo+'|'+x.lineId+'|'+k.contractId,'Machine '+(units.get(x.unitId).code||x.unitId)+' is already on rental contract '+k.contractId+' in an overlapping period');
  }
  for(const l of poLinks(data)){
   const u=units.get(l.unitId);
   if(!u){add('equipment_unknown',l.poId+'|'+l.lineId,'Choose a machine from the fleet');continue;}
   if(u.ownership!=='subhire'){add('equipment_company_on_po',l.unitId+'|'+l.poNo,'Machine '+u.code+' is company-owned and cannot be on supplier purchase order '+l.poNo);continue;}
   const o=owner(data,l.unitId);
   if(o.supplierId&&o.supplierId!==l.supplierId)add('equipment_other_supplier',l.unitId+'|'+l.poNo,'Machine '+u.code+' belongs to another supplier and cannot be on purchase order '+l.poNo);
  }
  return out;
 }
 // Problems that a change adds (old ones stay visible and may be repaired).
 function added(before,after){
  const seen=new Map();for(const x of issues(before)){const k=JSON.stringify(x);seen.set(k,(seen.get(k)||0)+1);}
  return issues(after).filter(x=>{const k=JSON.stringify(x),n=seen.get(k)||0;if(n){seen.set(k,n-1);return false;}return true;});
 }
 const api={issues,added,bookings,contracts,poLinks,owner,period,overlap,live};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 else root.ERPEquipment=api;
})(globalThis);
