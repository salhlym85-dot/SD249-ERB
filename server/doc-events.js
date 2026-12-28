'use strict';
/* Document events that are not data changes: a print was requested, a mail draft was prepared in the user's mail app.
   The server stamps the time and the signed-in user; the browser only says which document and what it prepared.
   Nothing here claims that a message was sent or delivered: the mail app gives no proof of that. Each attempt has its
   own id, so a double click or a repeated request is stored once, while two deliberate attempts are both kept.
   Recipients, subject, attachment name and document version are kept; never the attachment content or any token. */
const ACTS=new Set(['print_requested','mail_prepared']);
const fail=(code,message)=>{throw Object.assign(Error(message),{code});};
const arr=v=>Array.isArray(v)?v:[];
const clean=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
const emails=v=>arr(v).map(x=>String(x).trim().slice(0,120)).filter(x=>/^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/.test(x)).slice(0,10);
function build(b,user,data,Access){
 const section=clean(b?.section,40),docId=clean(b?.docId,80),attempt=clean(b?.attempt,64);
 if(!ACTS.has(b?.act))fail(400,'Unknown document event');
 if(!/^[A-Za-z0-9-]{8,64}$/.test(attempt))fail(400,'Attempt id required');
 const visible=Access.project(data,user)?.[section];
 const record=Array.isArray(visible)?visible.find(r=>r&&String(r.id)===docId):null;
 if(!record)fail(404,'Document not found');
 if(record.localFiscalTestOnly===true)fail(409,'Fiscal test documents cannot be delivered.');
 const m=b.meta&&typeof b.meta==='object'?b.meta:{};
 const meta={channel:['email','post'].includes(m.channel)?m.channel:'',to:emails(m.to),cc:emails(m.cc),subject:clean(m.subject,200),
  attachment:clean(m.attachment,120),version:clean(m.version,40),copy:m.copy==='signed'?'signed':'normal',document:clean(m.document,60)};
 return {id:attempt,at:new Date().toISOString(),by:user.username,byName:clean(user.name||user.username,80),section,docId,act:b.act,meta};
}
// Data-change events of one document (already projected for the user) and its document events, newest first.
function forDocument(audit,docEvents,section,docId){
 const own=arr(audit).filter(e=>e&&e.section===section&&String(e.docId)===String(docId));
 return [...own,...arr(docEvents)].sort((a,b)=>String(b.at).localeCompare(String(a.at))||String(b.id||'').localeCompare(String(a.id||'')));
}
module.exports={build,forDocument,ACTS};
