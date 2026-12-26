/* Sales activities: the lists and rules shared by the browser and the server (owner, 27 Dec 2026).
   An activity is cancelled, never deleted, so its history stays. "Overdue" is worked out from the date and never saved. */
(function(root){
 'use strict';
 const types={call:['Sales call','مكالمة مبيعات'],followup:['Customer follow-up','متابعة عميل'],meeting:['Customer meeting','اجتماع مع عميل'],email:['Email follow-up','متابعة بالبريد'],
  quotation:['Quotation follow-up','متابعة عرض سعر'],order:['Sales order follow-up','متابعة أمر بيع'],visit:['Site visit','زيارة موقع'],task:['General sales task','مهمة مبيعات عامة']};
 const priorities={low:['Low','منخفضة'],medium:['Medium','متوسطة'],high:['High','عالية']};
 const statuses=['pending','progress','completed','cancelled'];
 const day=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))&&!Number.isNaN(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
 const open=a=>['pending','progress'].includes(a?.status);
 const due=a=>a?.followUp||a?.date||'';
 const overdue=(a,today)=>open(a)&&!!due(a)&&due(a)<today;
 const own=(o,k)=>typeof k==='string'&&Object.prototype.hasOwnProperty.call(o,k);
 // Problems of one activity; the links are looked up in the company data.
 function problems(a,data){
  const out=[],list=k=>Array.isArray(data?.[k])?data[k]:[];
  if(typeof a?.id!=='string'||!a.id||!/^ACT-\d{5,}$/.test(String(a.no||'')))out.push('The activity needs its reference number.');
  if(!own(types,a?.type))out.push('Choose the activity type.');
  if(!own(priorities,a?.priority))out.push('Choose the priority.');
  if(!statuses.includes(a?.status))out.push('Choose the status.');
  if(!String(a?.subject||'').trim())out.push('Enter the subject.');
  if(!day(a?.date))out.push('Enter a valid activity date.');
  if(a?.followUp&&!day(a.followUp))out.push('Enter a valid follow-up date.');
  else if(a?.followUp&&day(a.date)&&a.followUp<a.date)out.push('The next follow-up cannot be before the activity date.');
  if(!a?.customerId&&a?.type!=='task')out.push('Choose the customer.');
  if(a?.customerId&&!list('customers').some(c=>c?.id===a.customerId))out.push('The customer was not found.');
  for(const [key,section,label] of [['quotationId','quotations','quotation'],['soId','salesOrders','sales order']]){
   if(!a?.[key])continue;const doc=list(section).find(d=>d?.id===a[key]);
   if(!doc)out.push(`The ${label} was not found.`);else if(doc.customerId!==a.customerId)out.push(`The ${label} belongs to another customer.`);
  }
  return out;
 }
 // Server check: only new and changed activities are examined, so archiving an old order never blocks a save.
 function issues(next,old){
  const out=[],rows=(d,k='salesActivities')=>Array.isArray(d?.[k])?d[k]:[],was=new Map(rows(old).filter(Boolean).map(a=>[a.id,a])),ids=new Set(),nos=new Set();
  if(next?.salesActivities!==undefined&&!Array.isArray(next.salesActivities))return [{code:'sales_activity',ref:'salesActivities',detail:'Sales activities must be a list.'}];
  for(const a of rows(next)){
   const ref=String(a?.no||a?.id||'activity');
   if(!a||ids.has(a.id)||nos.has(a.no)){out.push({code:'sales_activity_duplicate',ref,detail:'Activity references must be unique.'});continue;}
   ids.add(a.id);nos.add(a.no);
   const b=was.get(a.id);if(b&&JSON.stringify(b)===JSON.stringify(a))continue;
   if(b&&b.no!==a.no)out.push({code:'sales_activity_number',ref,detail:'The activity reference cannot be changed.'});
   if(b&&Array.isArray(b.history)&&(!Array.isArray(a.history)||JSON.stringify(a.history.slice(0,b.history.length))!==JSON.stringify(b.history)))out.push({code:'sales_activity_history',ref,detail:'The activity history cannot be changed.'});
   // A link that has not changed is kept even when its document was archived.
   const check={...a};for(const k of ['quotationId','soId'])if(b&&b[k]===a[k]&&b.customerId===a.customerId)delete check[k];
   for(const detail of problems(check,next))out.push({code:'sales_activity',ref,detail});
  }
  for(const b of was.values())if(!ids.has(b.id))out.push({code:'sales_activity_deleted',ref:String(b.no||b.id),detail:'A sales activity is cancelled, not deleted.'});
  return out;
 }
 const api={types,priorities,statuses,open,due,overdue,problems,issues};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.SalesActivityPolicy=api;
})(globalThis);
