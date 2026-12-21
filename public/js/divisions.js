/* Company divisions (Rental, Services, Trading), shared by the browser and the server.
   One legal company, one set of books; every applicable transaction carries a division. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.ERPDivision=factory();})(typeof self!=='undefined'?self:this,function(){
'use strict';
const LIST=Object.freeze([['rental','Rental','التأجير'],['services','Services','الخدمات'],['trading','Trading','التجارة']]);
// Collections whose records carry a division (specification 4.2).
const COLLECTIONS=Object.freeze(['leads','quotations','customerPos','salesOrders','invoices','creditNotes','purchaseRequests','purchaseOrders','bills','payments','payRequests','employeeExpenses']);
const valid=d=>LIST.some(x=>x[0]===d);
function label(d,lang){const x=LIST.find(r=>r[0]===d);if(!x)return lang==='ar'?'غير محدد':'Unassigned';return lang==='ar'?x[2]:x[1];}
const list=(d,k)=>Array.isArray(d?.[k])?d[k]:[];
/* Server rule: when the company requires divisions, a new record needs one and an existing
   division cannot be removed. Records created before the rule are left as they are. */
function issues(next,old){
 const out=[];
 if(!old||!next?.settings?.divisionRequired)return out;
 for(const k of COLLECTIONS){
  const before=new Map(list(old,k).filter(Boolean).map(r=>[r.id,r]));
  for(const r of list(next,k)){
   if(!r||!r.id)continue;
   const prev=before.get(r.id);
   if(!prev&&!valid(r.division))out.push({code:'division_required',ref:k+':'+r.id,detail:'Choose the division: Rental, Services or Trading.'});
   else if(prev&&valid(prev.division)&&!valid(r.division))out.push({code:'division_removed',ref:k+':'+r.id,detail:'A division cannot be removed from a transaction.'});
  }
 }
 return out;
}
return {LIST,COLLECTIONS,valid,label,issues};
});
