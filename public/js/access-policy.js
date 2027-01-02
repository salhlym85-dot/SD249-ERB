/* Single access policy shared by the browser and server. Unknown keys are denied. */
(function(root,factory){ if(typeof module==='object'&&module.exports) module.exports=factory(); else root.ERPAccess=factory(); })(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const modules={
 accounting:{label:'Accounting & ledger',ar:'المحاسبة والقيود',keys:'coa journals journal jeDrafts jeDraft recurringJournals periodCloses accountReviews lineTags costCenters projects budgets retiredAccounts bankRecons partyRecons partyTxRecons balConfirmations balConfSettings cashForecastAssumptions assets payments paymentDrafts payAttachments advanceApplications advanceRefunds taxable vat fyStart fyEnd'},
 sales:{label:'Sales & CRM',ar:'المبيعات والعملاء',keys:'customers leads salesActivities activityAttachments quotations customerPos salesOrders customerTimesheets invoices invoiceDrafts directInvoiceDrafts creditNoteDrafts creditNotes deliveryNotes custPrices g1Drivers g1Vehicles invAttachments soAttachments icv lastHash'},
 purchase:{label:'Purchasing & suppliers',ar:'المشتريات والموردون',keys:'suppliers purchaseOrders rfqs poReceipts bills billDrafts billAttachments poAttachments stsAttachments supplierTimesheets purchaseRequests payRequests'},
 inventory:{label:'Inventory & products',ar:'المخزون والمنتجات',keys:'items itemAttachments warehouses invSettings stockMoves stockLots stockSerials stockDocs stockSeq'},
 rental:{label:'Equipment rental',ar:'تأجير المعدات',keys:'fleet contracts logs'},
 hr:{label:'HR & payroll',ar:'الموارد البشرية والرواتب',keys:'employees employeeDocs leaves attendance payrolls salarySlips employeeLoans employeeExpenses eosSettlements gosiRules hrNotices'},
 calendar:{label:'Calendar',ar:'التقويم',keys:'calendarEvents calendarFired'},
 settings:{label:'Company settings',ar:'إعدادات الشركة',keys:'company companyProfile2026 settings controlsVersion importKeys indexedDbVerifiedAt'}
};
for(const m of Object.values(modules)) m.keys=m.keys.split(' ');
const levels=['none','read','write'], roles=['admin','accountant','marketing','hr','editor','viewer','custom','employee'];
/* Job roles (owner, 29 Dec 2026): every employee has full authority in their own section; the manager is the admin role.
   levels: sections. All actions (approve, post, cancel) come with 'write'.
   read / write: single collections of other sections that the job needs to finish its work.
   entries: journal entries this job may post, by source. The rest of the journal is limited, see limitJournal.
   settings: company settings fields this job may change. Purchasing will be split from marketing later. */
const jobs={
 accountant:{levels:{accounting:'write',sales:'write',purchase:'write',inventory:'write',rental:'read',hr:'read',calendar:'write'},
  read:[],write:['payrolls','employeeExpenses'],entries:null,settings:[]},
 marketing:{levels:{sales:'write',purchase:'write',inventory:'write',rental:'write',calendar:'write'},
  read:'coa journals journal costCenters projects lineTags taxable vat fyStart fyEnd payments advanceApplications advanceRefunds'.split(' '),
  write:['coa','journal'],entries:['INV','CN','COGS','BILL','STK'],partners:['customers','suppliers'],settings:[]},
 hr:{levels:{hr:'write',calendar:'write'},
  read:'coa journals journal costCenters projects fyStart fyEnd'.split(' '),
  write:['coa','journal'],entries:['PAYROLL'],partners:['employees'],settings:['gosiCap','annualLeaveDays','hrApprover']}
};
// An Employee login is self-service only: no company section at all. Both servers refuse every other route.
const isEmployee=u=>u?.role==='employee';
function employeeRoute(method,route){
 return method==='GET'&&(['status','me','bootstrap','self/profile','self/attendance','self/documents'].includes(route)||/^self\/documents\/[A-Za-z0-9_.-]{1,200}$/.test(route))||method==='POST'&&['login','logout','password'].includes(route);
}
const employeeList=data=>Array.isArray(data?.employees)?data.employees.filter(e=>e&&typeof e==='object'):[];
const employeeChoices=data=>employeeList(data).map(e=>({id:e.id,no:e.no||'',name:e.name||'',active:e.status==='active'}));
// Returns why a login cannot be linked to this employee, or '' when it can.
function linkError(data,users,username,employeeId,role){
 if(!employeeId)return role==='employee'?'Choose the employee record for an Employee login':'';
 if(typeof employeeId!=='string'||!employeeList(data).some(e=>e.id===employeeId))return 'That employee record was not found';
 if(users.some(u=>u.employeeId===employeeId&&String(u.username).toLowerCase()!==String(username).toLowerCase()))return 'That employee is already linked to another login';
 return '';
}
// The signed-in person's own record only. Salary, GOSI, bank and other people's details are never included.
function selfProfile(data,user){
 const list=employeeList(data),e=user?.employeeId&&list.find(x=>x.id===user.employeeId);
 if(!e)return {linked:false};
 if(e.status!=='active')return {linked:true,active:false};
 const manager=list.find(x=>x.id===e.managerId&&x.status==='active');
 const fields=['no','name','nameAr','jobTitle','department','hireDate','mobile','email','nationality','identityType','identityNo','iqamaExpiry','exitReentryExpiry'];
 return {linked:true,active:true,employee:{...Object.fromEntries(fields.map(f=>[f,e[f]||''])),manager:manager?manager.name:''},
  company:{nameEn:data.company?.nameEn||'',nameAr:data.company?.nameAr||''}};
}
// Own attendance and documents. HR's internal notes are never included.
const ownEmployee=(data,user)=>user?.employeeId?employeeList(data).find(e=>e.id===user.employeeId&&e.status==='active'):undefined;
const ownRows=(data,user,key)=>{const e=ownEmployee(data,user);return e&&Array.isArray(data[key])?data[key].filter(r=>r&&r.empId===e.id):[];};
function selfAttendance(data,user){
 return {rows:ownRows(data,user,'attendance').map(a=>({date:String(a.date||''),checkIn:a.checkIn||'',checkOut:a.checkOut||'',hours:Number(a.hours)||0,overtimeHours:Number(a.overtimeHours)||0}))
  .sort((a,b)=>b.date.localeCompare(a.date))};
}
// "Other" is kept for HR only: it can hold warnings and internal papers.
const selfDocTypes=['Iqama','Passport','National ID','Employment contract','Medical certificate','Exit/re-entry visa'];
const selfDocRows=(data,user)=>ownRows(data,user,'employeeDocs').filter(d=>selfDocTypes.includes(d.docType));
function selfDocuments(data,user){
 return {documents:selfDocRows(data,user).map(d=>({id:d.id,docType:d.docType,name:d.name,size:Number(d.size)||0,expiry:d.expiry||'',uploadedOn:d.uploadedOn||''})).reverse()};
}
function selfDocument(data,user,id){
 const d=selfDocRows(data,user).find(x=>x.id===id);
 return d&&typeof d.data==='string'?{name:d.name,mime:d.mime,data:d.data}:null;
}
// A manager must be another existing employee, and reporting lines cannot go in a circle.
function managerError(employees,id,managerId){
 if(!managerId)return '';
 const byId=new Map((employees||[]).map(e=>[e.id,e]));
 if(managerId===id)return 'An employee cannot be their own manager';
 if(!byId.has(managerId))return 'That manager was not found';
 const seen=new Set([id]);
 for(let m=managerId;m;m=byId.get(m)?.managerId){
  if(seen.has(m))return 'This manager would make the reporting line go in a circle';
  seen.add(m);
 }
 return '';
}
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const jobOf=u=>u&&own(jobs,u.role)?jobs[u.role]:null;
// A linked collection stays closed while the administrator has its whole section switched off.
const jobKey=(u,k,action)=>{const j=jobOf(u);return !!j&&own(keys,k)&&workspaceEnabled(u,keys[k])&&(j.write.includes(k)||action==='read'&&j.read.includes(k));};
const jobSetting=(u,f)=>!!jobOf(u)?.settings.includes(f);
/* Marketing and HR see only the journal entries of their own work: those they may post and those on their own partners
   (customers and suppliers, or employees). Every other entry keeps its number and date, so new numbers never collide,
   and shows nothing else. */
const limitedJournal=u=>!!jobOf(u)?.entries;
function journalViewer(data,user){
 const job=jobOf(user),partners=new Set(job.partners.flatMap(k=>Array.isArray(data?.[k])?data[k].map(x=>x?.id):[]));
 const visible=j=>obj(j)&&(job.entries.includes(j.source)||Array.isArray(j.lines)&&j.lines.some(l=>l?.partner&&partners.has(l.partner)));
 return {visible,show:j=>visible(j)?j:{id:j?.id,date:j?.date||'',source:'',memo:'',lines:[],restricted:true}};
}
function mergeJournal(data,user,list){
 if(!Array.isArray(list))throw Error('Invalid collection: journal');
 const {visible,show}=journalViewer(data,user),entries=jobOf(user).entries,old=new Map((data.journal||[]).map(j=>[j?.id,j]));
 const sent=new Set(list.map(j=>j?.id));
 for(const [id,j] of old)if(!sent.has(id)&&(!visible(j)||!entries.includes(j.source)))throw Error('Journal entry outside this job: '+id);
 return list.map(j=>{
  const p=old.get(j?.id);
  if(p&&!visible(p)){if(!equal(show(p),j))throw Error('Journal entry outside this job: '+j.id);return p;}
  if(p&&equal(p,j))return p;
  if(!obj(j)||!entries.includes(j.source)||p&&!entries.includes(p.source))throw Error('This job cannot post this type of journal entry: '+(j?.source||'—'));
  return j;
 });
}
// Which journal entries a user may post: by source for job roles, by the accounting posting right for everyone else.
function canPost(user,source){const j=jobOf(user);return j?.entries?j.entries.includes(source)&&jobKey(user,'journal','write'):canAction(user,'accounting','post');}
const keys=Object.fromEntries(Object.entries(modules).flatMap(([m,v])=>v.keys.map(k=>[k,m])));
const workspaceSwitches=[...Object.keys(modules).filter(m=>m!=='settings'),'discuss'];
function validDisabledWorkspaces(value){return Array.isArray(value)&&new Set(value).size===value.length&&value.every(m=>workspaceSwitches.includes(m));}
function disabledWorkspaces(data){const value=data?.settings?.disabledWorkspaces;return validDisabledWorkspaces(value)?workspaceSwitches.filter(m=>value.includes(m)):[];}
function workspaceEnabled(user,m){return !workspaceSwitches.includes(m)||!user?.disabledWorkspaces?.includes(m);}
function workspaceUser(user,data){return user?{...user,disabledWorkspaces:disabledWorkspaces(data)}:user;}
function discussionRouteEnabled(user,route){
 if(isEmployee(user))return false;
 return workspaceEnabled(user,'discuss')||route==='discuss/directory'||route==='discuss/prefs'||/^discuss\/(?:avatar|profile)\//.test(route);
}
function permissions(user){
 const role=user&&user.role;
 return Object.fromEntries(Object.keys(modules).map(m=>[m,!workspaceEnabled(user,m)?'none':jobOf(user)?jobOf(user).levels[m]||'none':role==='admin'||role==='editor'?'write':role==='viewer'?'read':role==='custom'&&levels.includes(user.permissions?.[m])?user.permissions[m]:'none']));
}
function validPermissions(p){return obj(p)&&Object.keys(p).every(k=>own(modules,k)&&levels.includes(p[k]));}
function level(user,m){return permissions(user)[m]||'none';}
function can(user,m,action='read'){const l=level(user,m);return action==='write'?l==='write':l==='read'||l==='write';}
function all(user,action='read'){return Object.keys(modules).every(m=>can(user,m,action));}
function seqModule(k){
 if(/^(EMP|LV|PR)$/.test(k))return 'hr';
 if(/^(SO|CPO|CN|IDR|CTS|RN|ACT)$|^QTM-|^Y-(SO|CN|QT)-/.test(k))return 'sales';
 if(/^(BDR|PRQ|RFQ|GRN)$|^POM-|^STSM-|^Y-PO-/.test(k))return 'purchase';
 if(/^(SR|SI|ST|SC|GR|itemCode|itemCodeMT)$/.test(k))return 'inventory';
 if(k==='CT')return 'rental';
 if(/^(FA|PDR|DRF|JE|PAY|RCV)$/.test(k))return 'accounting';
 return null;
}
function keyCan(user,k,action='read'){
 if(isEmployee(user))return false;
 if(k==='companyApprovalArtwork'||k==='timesheetApprovalAssets')return user?.role==='admin';
 // Server-owned, posted adjustment summary is available only to sales or
 // accounting readers. This does not grant any client mutation privilege.
 if(k==='fiscalNoteAdjustments')return action==='read'&&(can(user,'sales')||can(user,'accounting'));
 if(k==='fiscalAdvanceRecognitions'||k==='fiscalAdvanceSettlements')return action==='read'&&(can(user,'sales')||can(user,'accounting'));
 if(k==='fiscalPhysicalReturns')return action==='read'&&(user?.role==='admin'||can(user,'inventory')&&can(user,'accounting'));
 if(k==='audit')return action==='read'&&all(user);
 if(k==='rev')return action==='read';
 // The year archive list changes only through the server's archive and restore operations.
 if(k==='archivedYears')return action==='read';
 if(k==='company'&&action==='read')return true;
 if(k==='seq')return Object.keys(modules).some(m=>can(user,m,action));
 return own(keys,k)?can(user,keys[k],action)||jobKey(user,k,action):user?.role==='admin';
}
function projectEvents(events,user,data){
 user=workspaceUser(user,data);
 if(!Array.isArray(events))return [];
 if(user.role==='admin'&&all(user))return events;
 return events.filter(e=>e&&typeof e==='object'&&!(e.section==='journal'&&limitedJournal(user))&&(typeof e.section==='string'?e.section!=='audit'&&keyCan(user,e.section):all(user)));
}
// The vendor price of a machine is a purchase price: only users with Purchasing access receive it. A machine saved by
// anyone else keeps the price it had.
const vendorPriceFields=['vendorRate','vendorBasis'];
const hideVendorPrice=v=>Array.isArray(v)?v.map(u=>obj(u)&&vendorPriceFields.some(f=>own(u,f))?Object.fromEntries(Object.entries(u).filter(([f])=>!vendorPriceFields.includes(f))):u):v;
function keepVendorPrice(before,after){
 const old=new Map((Array.isArray(before)?before:[]).filter(obj).map(u=>[u.id,u]));
 return hideVendorPrice(after).map(u=>{const p=obj(u)&&old.get(u.id);return p&&u.ownership==='subhire'&&own(p,'vendorRate')?{...u,vendorRate:p.vendorRate,vendorBasis:p.vendorBasis}:u;});
}
function project(data,user){
 if(!data)return null;
 if(isEmployee(user))return {};
 user=workspaceUser(user,data);
 if(user.role==='admin'&&all(user))return data;
 const out={};
 for(const [k,v] of Object.entries(data)){
  if(k==='seq'){out.seq=Object.fromEntries(Object.entries(obj(v)?v:{}).filter(([s])=>seqModule(s)?can(user,seqModule(s)):all(user)));continue;}
  if(keyCan(user,k)){
   if(k==='company'&&!can(user,'settings'))out.company=Object.fromEntries(Object.entries(v||{}).filter(([n])=>['nameEn','nameAr','crn','vatNo','street','city','postal','phone',
     // Bank details print on sales invoices, so whoever can open sales or accounting needs them to issue one.
     ...(can(user,'sales')||can(user,'accounting')?['bank','banks','defaultBank']:[])].includes(n)));
   else out[k]=k==='fleet'&&!can(user,'purchase')?hideVendorPrice(v):k==='journal'&&limitedJournal(user)&&Array.isArray(v)?v.map(journalViewer(data,user).show):v;
  }
 }
 // Business activity: each user sees the events of the sections they may read (legacy entries need full access).
 if(!Object.hasOwn(out,'audit'))out.audit=projectEvents(data.audit,user,data);
 // operational read-only controls required for displaying documents and enforcing lock dates
 if(!can(user,'settings')&&obj(data.settings)){
  out.settings=Object.fromEntries(Object.entries(data.settings).filter(([k])=>['lockDate','salesLock','purchaseLock','taxLock','shiftHours'].includes(k)));
  if(can(user,'accounting'))for(const key of ['vatLedger','extraCashAccounts'])if(Object.hasOwn(data.settings,key))out.settings[key]=data.settings[key];
  if(can(user,'hr'))for(const key of ['gosiCap','annualLeaveDays','hrApprover'])if(Object.hasOwn(data.settings,key))out.settings[key]=data.settings[key];
  // Commercial modules need the current print templates even for users without Settings access.
  if(can(user,'sales')){
   if(obj(data.settings.qt))out.settings.qt=Object.fromEntries(Object.entries(data.settings.qt).filter(([k])=>['terms','materialTerms','termsSet','legacyTerms','legacyMaterialTerms','contacts'].includes(k)));
   if(obj(data.settings.invoiceFiles))out.settings.invoiceFiles=data.settings.invoiceFiles;
   if(typeof data.settings.terms==='string')out.settings.terms=data.settings.terms;
  }
  if(can(user,'purchase')&&obj(data.settings.poWording))out.settings.poWording=data.settings.poWording;
  if((can(user,'sales')||can(user,'purchase'))&&obj(data.settings.g1))out.settings.g1=Object.fromEntries(Object.entries(data.settings.g1).filter(([k])=>['minMargin','maxDisc','creditMode','deliveredOnly','receivedOnly'].includes(k)));
 }
 return out;
}
const forbidden=k=>['__proto__','prototype','constructor','audit','rev'].includes(k);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function delta(before,after){
 const changes={},remove=[];
 for(const k of new Set([...Object.keys(before),...Object.keys(after)])){
  if(forbidden(k)||equal(before[k],after[k]))continue;
  if(!own(after,k))remove.push(k);else changes[k]=after[k];
 }
 return {changes,remove};
}

/* Row patches. A save may send, for a large list, only the records that changed instead of the whole list:
   rows[key]={base:<SHA-256 of the list it started from>,upsert:[records],drop:[record keys]}. The server rebuilds the
   list from its own copy (as this user sees it) and only accepts the patch when that copy is exactly the one the
   browser started from; otherwise it answers 409 rows_base and the browser sends the whole list. Records are matched by
   id, code or no; changed records keep their place, new ones are added at the end, dropped ones are removed. */
const rowKey=r=>r&&typeof r==='object'&&!Array.isArray(r)&&(r.id??r.code??r.no)!=null?String(r.id??r.code??r.no):null;
function rowIndex(list){
 const index=new Map();
 for(let i=0;i<list.length;i++){const k=rowKey(list[i]);if(k===null||index.has(k))return null;index.set(k,i);}
 return index;
}
function applyRows(base,row){
 const index=rowIndex(base);if(!index)return null;
 const drop=new Set(row.drop),out=base.filter(r=>!drop.has(rowKey(r))),at=new Map(out.map((r,i)=>[rowKey(r),i]));
 for(const r of row.upsert){const k=rowKey(r);if(k===null)return null;if(at.has(k))out[at.get(k)]=r;else{at.set(k,out.length);out.push(r);}}
 return out;
}
function expandRows(view,patch,sha256){
 if(!obj(patch)||patch.rows===undefined)return patch;
 if(!obj(patch.rows)||!obj(patch.changes))throw Error('Invalid change set');
 const changes={...patch.changes};
 for(const [k,row] of Object.entries(patch.rows)){
  if(forbidden(k)||own(changes,k)||!obj(row)||typeof row.base!=='string'||!Array.isArray(row.upsert)||!Array.isArray(row.drop)||!row.drop.every(x=>typeof x==='string'))throw Error('Invalid change set');
  const base=view?.[k],next=Array.isArray(base)&&sha256(JSON.stringify(base))===row.base?applyRows(base,row):null;
  if(!next)throw Object.assign(Error('The saved list changed; sending it again in full'),{code:409,rowsBase:true});
  changes[k]=next;
 }
 const {rows,...rest}=patch;
 return {...rest,changes};
}

const actions=['approve','post','cancel'];
function validActionPermissions(p){return obj(p)&&Object.keys(p).every(m=>own(modules,m)&&obj(p[m])&&Object.keys(p[m]).every(a=>actions.includes(a)&&typeof p[m][a]==='boolean'));}
// Full editor means all business operations, not account/security administration.
// Custom accounts keep explicit approval/post/reversal grants on writable modules.
// Sales is run by its own departments: confirming quotations, customer POs, sales orders and customer timesheets, and
// the sales approvals on prices and credit, need Sales edit access and no separate approver (owner, 29 Dec 2026).
const writerActions={sales:['approve']};
function actionPermissions(user){return Object.fromEntries(Object.keys(modules).map(m=>[m,Object.fromEntries(actions.map(a=>[a,can(user,m,'write')&&(user?.role==='admin'||user?.role==='editor'||!!jobOf(user)||writerActions[m]?.includes(a)||user?.actionPermissions?.[m]?.[a]===true)]))]));}
function canAction(user,m,a){return actions.includes(a)&&actionPermissions(user)[m]?.[a]===true;}
// Signing a supplier timesheet with the company stamp is part of the work (owner, 27 Dec 2026): a user who may approve
// purchase documents signs and cancels signatures; changing the stamp and signature themselves stays with the admin.
function canSign(user){return user?.role==='admin'||canAction(user,'purchase','approve');}
const postingCollections=new Set(['journal','invoices','bills','creditNotes','payments','stockMoves','stockDocs','payrolls','advanceApplications','advanceRefunds','eosSettlements']);
const statusApprovals=new Set(['approved','manager_approved','confirmed','accepted','signed','reconciled','closed','issued','reviewed']);
const statusCancel=new Set(['void','voided','cancelled','canceled','rejected','reversed']);
const workflowDefaults=new Set(['quotations','customerPos','salesOrders','purchaseOrders','supplierTimesheets','purchaseRequests']);
const financialStatus=new Set(['posted','issued','paid']);
const sourceModule={INV:'sales',CN:'sales',COGS:'sales',RCPT:'sales',REF:'sales',BILL:'purchase',PAYROLL:'hr',PR:'hr'};
const linkFields=new Set(['paid','paidTrade','paidRet','netPaid','gosiPaid','payments','creditedBy','refunded','refunds','fiscalRefundedTrade','fiscalRefundedRet','fiscalRefunds','dnIds','updatedOn','paymentStatus','status','paymentNo','paymentJeId']);
const dnWorkflow=new Set(['','issued','planned','loaded','transit','delivered','pod','cancelled']);
function deliveryChange(before,after,p,q,user,changed){
 // Legacy 'issued' means a prepared delivery note, not a posted invoice.
 const requirePost=()=>{if(!canAction(user,'sales','post'))throw Error('Missing post permission: sales (delivery invoice link)');};
 const linked=d=>!!(d?.billedInvId||d?.invId);
 if(!q){if(linked(p))throw Error('Invoiced delivery note cannot be deleted');return;}
 if(!obj(q))throw Error('Invalid delivery note');
 const status=String(q.status||'').toLowerCase();
 if(!dnWorkflow.has(status))throw Error('Invalid delivery note status');
 if(status==='pod'&&(!String(q.receivedBy||'').trim()||!/^\d{4}-\d{2}-\d{2}$/.test(String(q.receivedOn||''))))throw Error('Proof of delivery requires receiver and date');
 if(linked(q)&&status==='cancelled')throw Error('Invoiced delivery note cannot be cancelled');
 const materialChanged=!p||['no','date','customerId','soId','rows'].some(k=>!equal(p[k],q[k]));
 const reactivated=p?.status==='cancelled'&&status!=='cancelled';
 if(materialChanged||reactivated){
  if(typeof q.id!=='string'||!q.id||typeof q.no!=='string'||!q.no||!(after.customers||[]).some(c=>c.id===q.customerId)||!Array.isArray(q.rows)||!q.rows.length||q.rows.some(r=>!obj(r)||!String(r.desc||'').trim()||typeof r.qty!=='number'||!Number.isFinite(r.qty)||r.qty<=0))throw Error('Delivery note needs a valid customer, number and positive material quantities');
  if((after.deliveryNotes||[]).some(d=>d.id!==q.id&&d.no===q.no))throw Error('Duplicate delivery note number');
  if(q.soId){const so=(after.salesOrders||[]).find(s=>s.id===q.soId);if(!so||so.customerId!==q.customerId)throw Error('Delivery note sales order does not match the customer');
   if((!p||p.soId!==q.soId||!equal(p.rows,q.rows))&&q.rows.some(row=>!row.soLineId))throw Error('Choose a material line from the selected sales order for every delivery row.');
   const lines=new Map((so.lines||[]).map(l=>[l.id,l]));
   for(const lineId of new Set(q.rows.map(r=>r.soLineId).filter(Boolean))){const line=lines.get(lineId);if(!line)throw Error('Delivery note has an unknown sales-order line');
    const qty=(after.deliveryNotes||[]).filter(d=>d.status!=='cancelled').reduce((sum,d)=>sum+(d.rows||[]).filter(r=>r.soLineId===lineId).reduce((n,r)=>n+Number(r.qty||0),0),0);
    if(qty>Number(line.qty)+1e-6)throw Error('Delivery quantity exceeds the ordered quantity');
   }
  }
 }
 if(linked(p)){
  if(status==='cancelled')throw Error('Invoiced delivery note cannot be cancelled');
  const identity=d=>JSON.stringify([d?.customerId||'',d?.soId||'',d?.invId||'',(d?.rows||[]).map(r=>[r.soLineId||'',Number(r.qty),r.desc||'',r.unit||''])]);
  if(identity(p)!==identity(q))throw Error('Invoiced delivery note quantities or source cannot be changed');
 }
 // Link an actual existing invoice for a manual supporting delivery note, or
 // allow the normal posting workflow to add the billed link along with invoices.
 if(q.invId&&q.invId!==p?.invId){const inv=(after.invoices||[]).find(i=>i.id===q.invId);if(!inv||inv.customerId!==q.customerId)throw Error('Delivery note invoice does not match the customer');}
 if(!equal(p?.billedInvId||'',q.billedInvId||'')||!equal(p?.billedInvNo||'',q.billedInvNo||'')){
  requirePost();
  if(p?.billedInvId&&p.billedInvId!==q.billedInvId&&!canAction(user,'sales','cancel'))throw Error('Missing cancellation permission: sales (delivery invoice link)');
  if(!changed.includes('invoices'))throw Error('Delivery billing links must be updated with the invoice');
  if(q.billedInvId){const inv=(after.invoices||[]).find(i=>i.id===q.billedInvId||i.no===q.billedInvId);if(!inv||inv.customerId!==q.customerId||!(inv.dnIds||[]).includes(q.id))throw Error('Delivery billing link does not match the invoice');}
 }
}
const validTransactionNumber=value=>typeof value==='string'&&/^[A-Za-z0-9._/-]{1,40}$/.test(value);
const closeTransitions=Object.freeze({
 submit:Object.freeze({from:'prepared',to:'review',by:'submittedBy',at:'submittedAt'}),
 review:Object.freeze({from:'review',to:'approved',by:'reviewedBy',at:'reviewedAt',note:'reviewNote'}),
 approve:Object.freeze({from:'approved',to:'manager_approved',by:'approvedBy',at:'approvedAt',note:'approvalNote'}),
 lock:Object.freeze({from:'manager_approved',to:'closed',by:'closedBy',at:'closedAt'})
});
function canActOnClose(record,action,actor){
 const step=Object.hasOwn(closeTransitions,action)?closeTransitions[action]:null;
 if(!step||record.status!==step.from||!actor)return false;
 const same=value=>actor.toLowerCase()===String(value||'').toLowerCase();
 if(action==='submit')return same(record.preparedBy);
 if(action==='review')return !!record.preparedBy&&!same(record.preparedBy);
 if(action==='approve')return !!record.reviewedBy&&!same(record.preparedBy)&&!same(record.reviewedBy);
 return record.managerApproved===true&&same(record.approvedBy);
}
function authorizeActions(before,after,user,changed){
 if(user?.role==='admin')return;
 // Linked collections of a job role (jobs) carry posting and correction; approval stays with the section itself.
 const linked=(k,a)=>k==='journal'&&limitedJournal(user)||a!=='approve'&&!!jobOf(user)?.write.includes(k);
 const require=(m,a,k)=>{if(!canAction(user,m,a)&&!(keys[k]===m&&linked(k,a)))throw Error('Missing '+a+' permission: '+m+' ('+k+')');};
 const recKey=(r,i)=>String(r?.id??r?.code??r?.no??('@'+i));
 const rows=a=>Array.isArray(a)?new Map(a.map((r,i)=>[recKey(r,i),r])):new Map();
 const newPosted=(k,r)=>postingCollections.has(k)||financialStatus.has(String(r?.status||'').toLowerCase())||!!r?.jeId;
 // A workflow document saved with an empty status counts as approved everywhere it is used (legacy records), so it
 // needs the approval right like an approved one. A supplier PO marked sent is also treated as approved by the checks.
 const status=(k,r)=>{const v=r?.status==null||r.status===''?(r&&workflowDefaults.has(k)?'approved':''):String(r.status).toLowerCase();return k==='purchaseOrders'&&v==='sent'?'approved':v;};
 for(const k of changed){
  const m=keys[k];if(!m)continue;
  const a=before[k],b=after[k];
  if(k==='gosiRules'){
   const confirmed=rows(a), requested=rows(b);
   for(const id of new Set([...confirmed.keys(),...requested.keys()])){
    const old=confirmed.get(id),next=requested.get(id);
    if((old?.confirmed||next?.confirmed)&&!equal(old,next))require('hr','approve',k);
   }
  }
  if(k==='settings'&&['lockDate','salesLock','purchaseLock','taxLock'].some(f=>!equal(a?.[f],b?.[f])))require('accounting','approve',k);
  if(!Array.isArray(a)&&!Array.isArray(b))continue;
  const old=rows(a),next=rows(b);
  // Avoid key collisions hiding changes in a collection supplied by an untrusted client.
  if(old.size!==(Array.isArray(a)?a.length:0)||next.size!==(Array.isArray(b)?b.length:0))throw Error('Duplicate record identifiers: '+k);
  for(const id of new Set([...old.keys(),...next.keys()])){
   const p=old.get(id),q=next.get(id);if(equal(p,q))continue;
   if(!q&&p&&['deliveryNotes','poReceipts'].includes(k))throw Error('Only an administrator can delete delivery notes or goods receipts');
   if(k==='deliveryNotes'){deliveryChange(before,after,p,q,user,changed);continue;}
   const ps=status(k,p),qs=status(k,q),previousPosted=p&&newPosted(k,p),nowPosted=q&&newPosted(k,q);
   if(!q){
    // Unposted drafts can be discarded as part of preparation; reviewed invoice drafts require approval on issue.
    if(previousPosted||statusApprovals.has(ps))require(m,'cancel',k);
    if(k==='invoiceDrafts'&&ps==='review')require(m,changed.includes('invoices')?'approve':'cancel',k);
    continue;
   }
   if(k==='purchaseRequests'&&q&&['ordered','rfq','rejected'].includes(qs)&&qs!==ps)require(m,'approve',k);
   if(k==='purchaseRequests'&&q&&ps==='approved'&&qs==='ordered')require(m,'approve',k);
   if(k==='purchaseRequests'&&p&&['approved','ordered','rfq'].includes(ps)&&!equal(Object.fromEntries(Object.entries(p).filter(([f])=>!['status','poId','poNo','rfqId','rfqNo','supplierId'].includes(f))),Object.fromEntries(Object.entries(q||{}).filter(([f])=>!['status','poId','poNo','rfqId','rfqNo','supplierId'].includes(f)))))require(m,'approve',k);
   // An ordinary standalone RFQ is closed by preparing draft PO(s), not by
   // approving or posting them. A linked approved request retains its own grant.
   const rfqDraftClose=k==='rfqs'&&qs==='closed'&&ps!=='closed'&&!q.prfId&&Array.isArray(q.poIds)&&q.poIds.length&&q.poIds.every(id=>(after.purchaseOrders||[]).some(po=>po.id===id&&po.rfqId===q.id&&po.status==='draft'));
   if(statusApprovals.has(qs)&&!rfqDraftClose){
    const derived=new Set(['billedQty','invoicedQty','receivedQty','deliveredQty','orderedQty','updatedOn','billedInvId','billedInvNo','billId','billNo','billedOn','revision']);
    const core=r=>JSON.stringify(r,(f,v)=>derived.has(f)?undefined:v);
    if(!p||ps!==qs||!previousPosted&&core(p)!==core(q))require(m,'approve',k);
   }
   if((q.approved===true&&p?.approved!==true)||(q.approvedAt&&q.approvedAt!==p?.approvedAt))require(m,'approve',k);
   if(ps==='review'&&qs!==ps&&!statusApprovals.has(qs)&&!nowPosted)require(m,'cancel',k);
   if(statusCancel.has(qs)&&qs!==ps&&!(k==='purchaseRequests'&&qs==='rejected')||p&&statusApprovals.has(ps)&&!statusApprovals.has(qs)&&!(k==='purchaseRequests'&&['rfq','ordered'].includes(qs))||q.reversedBy&&q.reversedBy!==p?.reversedBy||q.creditedBy&&q.creditedBy!==p?.creditedBy)require(m,'cancel',k);
   if(nowPosted){
    require(m,'post',k);
    if(previousPosted&&k==='journal'){require(m,'cancel',k);}
    else if(previousPosted&&['invoices','bills','creditNotes','payments','stockDocs','stockMoves','payrolls'].includes(k)){
     // A note or the advance tax invoice number on a payment is not a correction of the payment.
     const core=r=>Object.fromEntries(Object.entries(r).filter(([f])=>!linkFields.has(f)&&!(k==='payments'&&['notes','advanceInvoiceNo'].includes(f))));
     if(!equal(core(p),core(q)))require(m,'cancel',k);
    }
    if(k==='journal'&&sourceModule[q.source])require(sourceModule[q.source],'post',k);
   }
   if(previousPosted&&!nowPosted)require(m,'cancel',k);
  }
 }
}

// A posted payment or receipt voucher is permanent: it is corrected by a reversing entry, never removed or rewritten.
function keptVouchers(before,after){
 if(!Array.isArray(after)||!after.length)return;
 const next=new Map(after.map(j=>[j.id,j]));
 const core=j=>{const {reversedBy,...rest}=j;return rest;};
 for(const j of before||[])if(j?.voucher){const q=next.get(j.id);
  if(!q||!equal(core(j),core(q))||j.reversedBy&&j.reversedBy!==q.reversedBy)throw Error('A posted voucher cannot be changed or removed. Reverse it instead: '+j.id);}
}
function apply(data,user,patch){
 if(!obj(patch)||!obj(patch.changes)||!Array.isArray(patch.remove)||!patch.remove.every(k=>typeof k==='string'))throw Error('Invalid change set');
 user=workspaceUser(user,data);
 const next={...data};const changed=[];
 for(const k of new Set([...Object.keys(patch.changes),...patch.remove])){
  if(k==='settings'&&!keyCan(user,k,'write')&&jobOf(user)?.settings.length&&obj(patch.changes.settings)&&!patch.remove.includes(k)){
   const seen=project(data,user).settings||{},sent=patch.changes.settings;
   for(const f of new Set([...Object.keys(seen),...Object.keys(sent)]))if(!jobSetting(user,f)&&!equal(seen[f],sent[f]))throw Error('No write permission: settings');
   next.settings={...data.settings,...Object.fromEntries(Object.entries(sent).filter(([f])=>jobSetting(user,f)))};
   if(!equal(data.settings,next.settings))changed.push(k);
   continue;
  }
  if(forbidden(k)||!keyCan(user,k,'write'))throw Error('No write permission: '+k);
  if(k==='settings'){
   const previous=data.settings?.disabledWorkspaces;
   const requested=patch.remove.includes(k)?undefined:patch.changes.settings?.disabledWorkspaces;
   if(requested!==undefined&&!validDisabledWorkspaces(requested))throw Error('Invalid workspace configuration');
   if(!equal(previous,requested)&&user.role!=='admin')throw Error('Administrator only: company workspaces');
  }
  if(patch.remove.includes(k)){if(user.role!=='admin'||['coa','journal'].includes(k))throw Error('Deleting entire data collections is disabled: '+k);delete next[k];changed.push(k);continue;}
  const v=patch.changes[k];
  if(k==='seq'){
   if(!obj(v))throw Error('Invalid sequence');
   const old=obj(data.seq)?data.seq:{}, merged={...old};
   for(const [s,n] of Object.entries(v)){
    if(forbidden(s)||!Number.isSafeInteger(n)||n<0)throw Error('Invalid sequence');
    if(equal(old[s],n))continue;
    const m=seqModule(s);
    if(!(m?can(user,m,'write'):all(user,'write')))throw Error('No sequence permission: '+s);
    if(n<(old[s]||0))throw Error('Sequence cannot be decreased: '+s);
    merged[s]=n;
   }
   next.seq=merged;
  }else{
   if(Array.isArray(data[k])&&!Array.isArray(v))throw Error('Invalid collection: '+k);
   next[k]=k==='fleet'&&Array.isArray(v)&&!can(user,'purchase')?keepVendorPrice(data.fleet,v):k==='journal'&&limitedJournal(user)?mergeJournal(data,user,v):v;
   // Posting may add a missing standard account; the existing chart of accounts stays with accounting.
   if(k==='coa'&&!can(user,'accounting','write')&&!equal(data.coa||[],(v||[]).slice(0,(data.coa||[]).length)))throw Error('No write permission: coa');
  }
  if(!equal(data[k],next[k]))changed.push(k);
 }
 const books=['journal','customers','suppliers','employees','assets','invoices','bills','purchaseOrders','salesOrders','fleet','items'];
 const cleared=books.filter(k=>Array.isArray(data[k])&&data[k].length&&!next[k]?.length);
 if(cleared.length>1&&books.every(k=>!next[k]?.length))throw Error('Clearing the company database is not available in a normal save');
 if(changed.includes('employees')&&Array.isArray(next.employees)){
  const old=new Map(employeeList(data).map(e=>[e.id,e]));
  for(const e of employeeList(next))if(e.managerId&&e.managerId!==old.get(e.id)?.managerId){const bad=managerError(next.employees,e.id,e.managerId);if(bad)throw Error(bad);}
 }
 if(changed.includes('journal'))keptVouchers(data.journal,next.journal);
 authorizeActions(data,next,user,changed);
 return {next,changed};
}
// Contact IDs are stable references in the operational and accounting collections.
function rentalDatesOverlap(a,b){
 return a.status==='active'&&b.status==='active'&&a.startDate&&b.startDate&&(!a.endDate||b.startDate<=a.endDate)&&(!b.endDate||a.startDate<=b.endDate);
}
function referencedPartyIds(data,ids){
 const wanted=new Set(ids), found=new Set(), queue=[];
 for(const [key,value] of Object.entries(data||{}))
  if(!['customers','suppliers','audit','settings','company'].includes(key))queue.push(value);
 while(queue.length&&found.size<wanted.size){
  const value=queue.pop();
  if(typeof value==='string'){if(wanted.has(value))found.add(value);}
  else if(Array.isArray(value)){for(const item of value)queue.push(item);}
  else if(obj(value)){for(const [key,item] of Object.entries(value)){if(wanted.has(key))found.add(key);queue.push(item);}}
 }
 return found;
}
const routes={
 accounting:'dash tflow cnl financeops je vouch payin payout gll glr stm tbw pl bsh arg apg vatr utl jrn vrev fup coa rep fa fincompare cashforecast balconf',
 sales:'sdash sact sflow srep qt cpo so toinv inv dnote cts crm sper soprofit',
 purchase:'pdash pflow prep po bill payreq sts rfq grn prf tobill',
 inventory:'items invstk invdoc invrcv invlot invled invrep invwh',
 rental:'fleet equip eqtypes contracts logs hbill',
 hr:'hrdash emp sal leave payroll edocs hrrep attendance hrloans hrgosi hreos hrexp salaryslips',
 calendar:'calendar',settings:'set imp mods sctl'
};
const routeMap=Object.fromEntries(Object.entries(routes).flatMap(([m,vs])=>vs.split(' ').map(v=>[v,m])));
function viewAllowed(u,v){if(isEmployee(u))return false;if(v==='apflow')return Object.keys(modules).some(m=>m!=='settings'&&m!=='calendar'&&can(u,m));if(v==='xflow'||v==='hrexp')return can(u,'hr')||can(u,'accounting');if(v==='discuss')return !!u&&!u.disabled&&workspaceEnabled(u,'discuss');if(v==='balconf'||v==='soprofit')return ['accounting','sales','purchase'].every(m=>can(u,m));if(v==='parties')return can(u,'sales')||can(u,'purchase');if(v==='imp')return u?.role==='admin';return own(routeMap,v)&&can(u,routeMap[v]);}
// Profit detail includes HR-linked costs and customer-level totals; retain the existing commercial report without these details.
function profitSensitiveAllowed(u){return !!u&&!u.disabled&&viewAllowed(u,'soprofit')&&can(u,'hr');}
function viewWritable(u,v){if(v==='apflow'||v==='xflow')return viewAllowed(u,v);if(v==='hrexp')return can(u,'hr','write')||can(u,'accounting','write');if(v==='discuss')return viewAllowed(u,v);if(v==='balconf'||v==='soprofit')return viewAllowed(u,v)&&can(u,v==='balconf'?'accounting':'sales','write');if(v==='parties')return can(u,'sales','write')||can(u,'purchase','write');if(v==='imp')return u?.role==='admin';return own(routeMap,v)&&can(u,routeMap[v],'write');}
function purchaseDocumentApproved(kind,record){
 // Older purchase orders were saved without a status and are treated as approved in the purchase list.
 if(kind==='po')return !!record&&(record.status==null||record.status===''||record.status==='approved');
 return kind==='prf'&&['approved','rfq','ordered'].includes(record?.status);
}
return {jobs,jobOf,jobSetting,limitedJournal,canPost,expandRows,applyRows,rowKey,rowIndex,employeeRoute,employeeChoices,linkError,selfProfile,selfAttendance,selfDocuments,selfDocument,managerError,projectEvents,closeTransitions,canActOnClose,validTransactionNumber,workspaceSwitches,validDisabledWorkspaces,disabledWorkspaces,workspaceEnabled,workspaceUser,discussionRouteEnabled,purchaseDocumentApproved,rentalDatesOverlap,referencedPartyIds,modules,levels,roles,permissions,validPermissions,actions,actionPermissions,validActionPermissions,canAction,canSign,authorizeActions,can,all,keyCan,seqModule,project,delta,apply,viewAllowed,profitSensitiveAllowed,viewWritable,routeMap};
});
