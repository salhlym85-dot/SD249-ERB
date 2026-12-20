'use strict';
const safeValue=v=>['string','number','boolean'].includes(typeof v)?String(v).slice(0,65):'';
const fields=new Set('name nameEn nameAr status active total amount paid price qty hours rate date dueDate startDate endDate terms creditLimit unit account'.split(' '));
function activity(old,next,changed,user){
 const at=new Date().toISOString(),events=[];
 for(const section of changed){
  if(['audit','seq','hrNotices','calendarFired','indexedDbVerifiedAt'].includes(section))continue;
  const group=value=>Array.isArray(value)?new Map(value.map((r,i)=>[r?.id||r?.code||r?.no||i,r])):new Map([[section,value]]);
  const before=group(old[section]),after=group(next[section]);
  let count=0;
  for(const id of new Set([...before.keys(),...after.keys()])){
   const a=before.get(id),b=after.get(id);
   if(JSON.stringify(a)===JSON.stringify(b))continue;
   if(++count>100)continue;
   const record=b||a||{},ref=safeValue(record.no||record.code||record.name||id);
   const detail=[];
   for(const k of new Set([...Object.keys(a&&typeof a==='object'?a:{}),...Object.keys(b&&typeof b==='object'?b:{})])){
    if(JSON.stringify(a?.[k])===JSON.stringify(b?.[k])||/password|token|secret|image|data|signature|stamp|base64/i.test(k))continue;
    if(fields.has(k))detail.push(k+' '+(a?safeValue(a[k])+' → ':'')+safeValue(b?.[k]));
    else if(a&&b)detail.push(k.slice(0,40));
   }
   events.push({at,by:user.username,section,action:a===undefined?'Created':b===undefined?'Deleted':'Updated',ref,detail:detail.slice(0,8).join(' · ').slice(0,400)});
  }
  if(count>100)events.push({at,by:user.username,section,action:'Batch',ref:'',detail:'Additional records: '+(count-100)});
 }
 return [...(Array.isArray(old.audit)?old.audit:[]),...events];
}
module.exports=activity;
