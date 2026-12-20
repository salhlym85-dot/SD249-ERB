'use strict';
const Access=require('../public/js/access-policy.js');
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const steps=Object.entries(Access.closeTransitions);
const historyFields=steps.flatMap(([,step])=>[step.by,step.at,step.note].filter(Boolean));
const records=data=>new Map((Array.isArray(data?.periodCloses)?data.periodCloses:[]).filter(Boolean).map(row=>[row.id,row]));
const actorMatches=(name,user)=>typeof name==='string'&&name.toLowerCase()===user.username.toLowerCase();
const timestamp=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const calendarDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value);

function closeIssues(next,old,user){
 const before=records(old),after=records(next),issues=[];
 const add=(id,detail)=>issues.push({code:'close_identity',ref:id,detail});
 for(const id of new Set([...before.keys(),...after.keys()])){
  const prev=before.get(id),row=after.get(id);
  if(equal(prev,row))continue;
  if(!row){add(id,'Accounting close packs must be retained for audit.');continue;}
  if(!Access.can(user,'accounting','write')){add(id,'Accounting edit permission is required.');continue;}
  const isLegacy=prev&&prev.identityMode!=='account';
  if(!prev||isLegacy){
   const log=row.workflowLog;
   const priorLog=prev?.workflowLog||[];
   const event=Array.isArray(log)?log.at(-1):null;
   const validLog=Array.isArray(log)&&(isLegacy?
    prev.status&&prev.status!=='closed'&&Access.canAction(user,'accounting','approve')&&equal(log.slice(0,-1),priorLog)&&
     event?.action==='restart'&&actorMatches(event.by,user)&&event.at===row.preparedAt&&prev.from===row.from&&prev.to===row.to:
    log.length===0);
   if(row.status!=='prepared'||row.identityMode!=='account'||!actorMatches(row.preparedBy,user)||!timestamp(row.preparedAt)||
    !calendarDate(row.from)||!calendarDate(row.to)||row.from>row.to||
    !validLog||historyFields.some(field=>row[field]!==undefined)||row.managerApproved!==undefined)
    add(id,'Prepare or restart the close pack under the signed-in account before advancing.');
   continue;
  }
  const match=steps.find(([,step])=>step.from===prev.status&&step.to===row.status);
  if(!match){add(id,'Advance one permitted close step at a time.');continue;}
  const [action,step]=match;
  const log=row.workflowLog,event=Array.isArray(log)?log.at(-1):null;
  const writable=new Set(['status','workflowLog',step.by,step.at,step.note,...(action==='approve'?['managerApproved']:[])]);
  const fields=[...new Set([...Object.keys(prev),...Object.keys(row)])];
  if(!Access.canActOnClose(prev,action,user.username)||action!=='submit'&&!Access.canAction(user,'accounting','approve')||
   !actorMatches(row[step.by],user)||!timestamp(row[step.at])||fields.some(field=>!writable.has(field)&&!equal(prev[field],row[field]))||
   !Array.isArray(log)||!equal(log.slice(0,-1),prev.workflowLog||[])||event?.action!==action||!actorMatches(event.by,user)||
   event.at!==row[step.at]||action==='approve'&&row.managerApproved!==true||action==='lock'&&!(next.settings?.lockDate>=row.to))
   add(id,'This close step requires the assigned authenticated account and its approval permissions.');
 }
 return issues;
}

function quotationApprovalIssues(next,old,user){
 const rows=data=>Array.isArray(data?.quotations)?data.quotations:[];
 const previous=new Map(rows(old).filter(Boolean).map(row=>[row.id,row]));
 return rows(next).filter(row=>{
  if(!Array.isArray(row?.approvals)||!row.approvals.length)return false;
  const prior=previous.get(row.id);
  const existing=prior?.approvals||[];
  return row.approvals.some((approval,i)=>!equal(approval,existing[i])&&
   (!Access.canAction(user,'sales','approve')||!actorMatches(approval?.by,user)));
 }).map(row=>({code:'sales_approval_identity',ref:row.id,detail:'Price and credit approvals must come from the signed-in sales approver.'}));
}

module.exports={closeIssues,quotationApprovalIssues};
