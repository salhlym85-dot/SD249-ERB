'use strict';
// Render the existing, permission-aware controls in the shared record sheet.
// Only explicitly keyed rows participate; reports and work queues stay unchanged.
const recordSpecs={
 fleet:['fleet','Fleet & rate cards','الأسطول والأسعار',[-1],'saveUnit'],
 contracts:['contracts','Rental contracts','عقود التأجير',[],'saveContract('],
 logs:['logs','Equipment timesheets','سجلات التشغيل',[-1],'saveLog'],
 fa:['assets','Fixed assets','الأصول الثابتة',[],'saveAsset('],
 hrloans:['employeeLoans','Employee advances & loans','السلف والقروض',[-1],'saveHr43Loan'],
 hreos:['eosSettlements','End of service','نهاية الخدمة',[],'saveHr43Eos'],
 edocs:['employeeDocs','Employee documents','مستندات الموظفين',[-1]],
 payroll:['payrolls','Payroll','مسيرات الرواتب',[-1,-2]],
 leave:['leaves','Leave requests','طلبات الإجازات',[-2]],
 sal:['employees','Salary management','إدارة الرواتب',[]],
 emp:['employees','Employees','الموظفون',[]],
 parties:['','Customers & suppliers','العملاء والموردون',[]],
 crm:['leads','Leads & opportunities','العملاء المحتملون والفرص',[-1]],
 sper:['','Sales Team','مندوبو المبيعات',[-1],'saveQTContact'],
 invdoc:['stockDocs','Stock documents','مستندات المخزون',[-1],'stkSubmit'],
 invwh:['warehouses','Warehouses','المستودعات',[-1],'addWarehouse'],
 vouch:['payments','Receipt & payment vouchers','سندات القبض والصرف',[-1]]
};
function workspaceRecordExit(k){
 if(!Object.hasOwn(recordSpecs,k))return;
 const s=avState(k);
 s.open='';s.lastOpen='';s.tab='';s.recordIds=null;s.visibleIds=null;s.filters=null;
 recordResetEdit(k);
}
function recordResetEdit(k){
 const key={fleet:'fleetEdit',logs:'logEdit',emp:'empEdit',fa:'assetDisposal',hrloans:'loanSettlement',crm:'crmEdit'}[k];
 if(key)draft[key]='';
 if(k==='hrloans')draft.loanEdit='';
 if(k==='parties'){delete draft.partyEdit_cust;delete draft.partyEdit_sup;}
 if(k==='vouch')ui.vc.link='';
 if(k==='leave')ui.visaLeave='';
 if(k==='crm')leadOpen='';
 if(k==='emp'||k==='crm')ui.newOpen[k]=false;
}
function recordSelect(el){
 const s=avState(view);
 s.visibleIds=Array.from(document.querySelectorAll('#app [data-av]')).filter(n=>n.getClientRects().length).map(n=>n.dataset.av);
 s.filters=Array.from(document.querySelectorAll('#app [data-directory-search],#app [data-directory-status]'),n=>n.value);
 avOpen(view,el.dataset.av);
}
function recordJump(route,id){
 if(!canView(route))return;
 go(route);
 if(view===route){
  if(route==='fleet'&&typeof fleetFiltered==='function'){
   const f=fleetView();let i=fleetFiltered().findIndex(u=>u.id===id);
   if(i<0){Object.assign(f,{st:'',owner:'',cat:'',q:''});ui.fleetSel={};i=fleetFiltered().findIndex(u=>u.id===id);}
   if(i>=0)f.page=Math.floor(i/FLEET_PAGE);
  }
  avOpen(route,id);
 }
}
function recordTable(labels,rows){
 if(!rows.length)return '<p class="muted">—</p>';
 return '<div class="record-scroll"><table class="od-table"><thead><tr>'+labels.map(l=>'<th>'+esc(avT(...l))+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+esc(x??'—')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function recordTabs(k,r){
 const tabs=[],amt=['Amount','المبلغ'],date=['Date','التاريخ'],status=['Status','الحالة'],ref=['Reference','المرجع'];
 const add=(key,en,ar,labels,rows)=>tabs.push([key,en,ar,()=>recordTable(labels,rows)]);
 if(k==='emp'){
  const related=section=>(S[section]||[]).filter(x=>x.empId===r.id);
  if(canView('sal'))add('salary','Salary','الراتب',[date,['Basic','الأساسي'],['Housing','السكن'],['Transport','النقل'],['Other','أخرى']],salaryHistoryRows(r).map(x=>[x.effective,fmt(x.basic),fmt(x.housing),fmt(x.transport),fmt(x.other)]));
  if(canView('leave'))add('leave','Leave','الإجازات',[ref,['From','من'],['To','إلى'],status],related('leaves').map(x=>[x.no,x.from,x.to,ERPText.text(x.status)]));
  if(canView('hrloans'))add('loans','Loans','السلف',[date,ref,amt,['Balance','الرصيد']],related('employeeLoans').map(x=>[x.date,x.reference,fmt(x.amount),fmt(x.balance)]));
  if(canView('edocs'))add('docs','Documents','المستندات',[['Type','النوع'],['File','الملف'],['Expiry','الانتهاء']],related('employeeDocs').map(x=>[x.docType,x.name,x.expiry]));
  if(canView('hreos'))add('eos','End of service','نهاية الخدمة',[date,amt,status],related('eosSettlements').map(x=>[x.endDate,fmt(x.amount),ERPText.text(x.status)]));
 }
 if(k==='contracts'&&canView('logs'))add('work','Usage logs','سجلات التشغيل',[date,['Unit','المعدة'],['Hours','الساعات'],status],S.logs.filter(x=>x.contractId===r.id).map(x=>[x.date,unitById(x.unitId)?.code,fmt(x.hours),x.billedIn||ERPText.text(x.approved?'Approved':'Draft')]));
 if(k==='invdoc')add('lines','Lines','البنود',[['Item','الصنف'],['Unit','الوحدة'],['Quantity','الكمية']],(r.lines||[]).map(x=>[x.itemName,x.unit,x.qty]));
 if(k==='payroll')add('lines','Employees','الموظفون',[['Employee','الموظف'],['Gross','الإجمالي'],['Net','الصافي']],(r.lines||[]).map(x=>[x.name||empName(x.empId),fmt(x.gross),fmt(x.net)]));
 if(k==='parties'&&canView('sact')&&(S.customers||[]).includes(r))tabs.push(['activities','Activities','الأنشطة',()=>saRelated({customerId:r.id})]);
 if(k==='crm')tabs.push(['activity','Activities','الأنشطة',()=>leadActivityPanel(r)]);
 return tabs;
}
function recordStatus(k,r){
 if(k==='fleet'&&typeof eqStatus==='function')return eqStatus(r,eqDocs(r));
 const active=r.active!==false,stage=k==='crm'?CRM_STAGES.find(x=>x[0]===r.stage)?.[1]:null;
 const status=stage||(k==='fa'?(r.disposal?'Disposed':'Active'):k==='logs'?(r.approved?'Approved':'Draft'):k==='fleet'?(active?onRentUnit(r)?'On hire':r.status||'Available':'Inactive'):r.status||(k==='invwh'||k==='parties'?(active?'Active':'Inactive'):''));
 if(!status)return ['','', ''];
 const raw=String(status),label=ERPText.text(raw.charAt(0).toUpperCase()+raw.slice(1));
 return [label,label,/active|approved|available|posted/i.test(status)&&status!=='Inactive'?'ok':'open'];
}
function recordFold(root,selector,title){
 const el=root.querySelector(selector);
 if(!el)return;
 const wrap=document.createElement('details');wrap.className='record-create';
 const label=document.createElement('summary');label.textContent=title;
 el.replaceWith(wrap);wrap.append(label,el);
}
function recordPrepareList(root,k,spec,s){
 const form=spec[4]&&root.querySelector('form[onsubmit*="'+spec[4]+'"]');
 if(form){
  const block=k==='invwh'?form:form.closest('.card');
  if(block){
   block.dataset.recordCreate='';
   recordFold(root,'[data-record-create]',block.querySelector('h3')?.textContent||ERPText.text('New'));
  }
 }
 if(k==='invwh'){
  const settings=root.querySelector('form[onsubmit*="saveInvSettings"]')?.closest('.card');
  if(settings){settings.dataset.whSettings='';recordFold(root,'[data-wh-settings]',ERPText.text('Stock settings'));}
 }
 if(k==='contracts')root.querySelector('#ctUnitForm')?.closest('.card')?.remove();
 if(k==='fa'){
  const depreciation=root.querySelector('form[onsubmit*="doDep"]')?.closest('.card');
  if(depreciation){depreciation.dataset.depreciation='';recordFold(root,'[data-depreciation]',depreciation.querySelector('h3').textContent);}
 }
 if(k==='sal')root.querySelector('[onchange*="setSalEmp"]')?.closest('.card')?.remove();
 if(s.filters){
  root.querySelectorAll('[data-directory-search],[data-directory-status]').forEach((n,i)=>{
   if(s.filters[i]!==undefined){n.value=s.filters[i];if(n.tagName==='SELECT')Array.from(n.options).forEach(o=>o.toggleAttribute('selected',o.selected));else n.setAttribute('value',n.value);filterDirectory(n);}
  });
  s.filters=null;
 }
}
function recordActionData(root,k,row){
 const actions=[],extra=[];
 const take=node=>{if(node){actions.push(node.outerHTML);node.remove();}};
 if(row.matches('article')){
  const foot=row.querySelector('footer');
  if(foot){
   // Keep the identifier context expected by the existing directory handlers.
   actions.push('<article class="directory-record record-actions" data-kind="'+esc(row.dataset.kind||'')+'" data-id="'+esc(row.dataset.id)+'">'+foot.innerHTML+'</article>');
   foot.remove();
  }
 }else{
  row.querySelectorAll('button').forEach(b=>{
   if(b.closest('form,details')||b.matches('[onclick*="toggleLeadActivity"]'))return;
   take(b);
  });
  if(k==='crm')row.querySelector('[onclick*="toggleLeadActivity"]')?.remove();
  if(k==='payroll'||k==='leave')row.querySelectorAll('form').forEach(f=>{extra.push(f.outerHTML);f.remove();});
  if(k==='payroll'){
   const id=row.dataset.recordId;
   const wps=Array.from(root.querySelectorAll('button[onclick*="exportHr43Wps"]')).find(b=>b.getAttribute('onclick')==="exportHr43Wps('"+id+"')");
   if(wps)take(wps);
  }
 }
 return {actions,extra};
}

function recordDetail(root,k,spec,s,row,ids){
 const kind=row.dataset.kind,id=row.dataset.id||row.dataset.recordId;
 const section=k==='parties'?(kind==='cust'?'customers':'suppliers'):spec[0];
 const rec=k==='sper'?qtCfg().contacts[Number(id.slice(8))]:(S[section]||[]).find(x=>String(x.id)===id);
 if(!rec)return '';
 // Employees show their name with their code (HR, 23 Dec 2026).
 const title=(k==='emp'||k==='sal')&&rec.name?rec.name+(rec.no?' · '+rec.no:''):rec.no||rec.code||rec.name||rec.employee||rec.reference||rec.period||
  (k==='logs'?[unitById(rec.unitId)?.code,rec.date].filter(Boolean).join(' · '):k==='hrloans'?empName(rec.empId):id)||id;
 const {actions,extra}=recordActionData(root,k,row);
 const fields=[],tabs=recordTabs(k,rec);
 const field=(label,html)=>{if(label&&html.trim())fields.push([label,label,html]);};
 if(row.matches('article')){
  row.querySelectorAll('dt').forEach(dt=>field(dt.textContent,dt.nextElementSibling.innerHTML));
  if(rec.nameAr)field(ERPText.text('Name (AR)'),esc(rec.nameAr));
  if(k==='parties'&&rec.address)field(ERPText.text('Address'),esc(rec.address));
 }else{
  const heads=row.closest('table').rows[0].cells;
  Array.from(row.cells).forEach((td,i)=>{
   if(spec[3].includes(i-row.cells.length))return;
   const label=heads[i]?.textContent.trim();
   if(k==='contracts'&&i===6){extra.push('<div class="record-units">'+td.innerHTML+'</div>');return;}
   if(k==='invdoc'&&i===4)return;
   field(label,td.innerHTML);
  });
 }
 const formSel={fleet:'#fleetUnitForm',emp:'#empForm',parties:'#party-form-'+kind,logs:'#logForm',fa:'form[onsubmit*="submitAssetDisposal"]',hrloans:draft.loanEdit===id?'form[onsubmit*="saveLoanEdit"]':'form[onsubmit*="saveLoanSettlement"]',crm:'form[onsubmit*="saveLead"]'}[k];
 const editing={fleet:draft.fleetEdit,emp:draft.empEdit,parties:draft['partyEdit_'+kind],logs:draft.logEdit,fa:draft.assetDisposal,hrloans:draft.loanEdit===id?id:draft.loanSettlement,crm:draft.crmEdit}[k]===id;
 const editForm=editing&&formSel&&root.querySelector(formSel);
 const editBlock=editForm&&(editForm.closest('.card')||editForm);
 if(k==='logs'&&canView('contracts')&&rec.contractId)actions.push('<button class="ghost" data-id="'+esc(rec.contractId)+'" onclick="recordJump(&quot;contracts&quot;,this.dataset.id)">'+esc(avT('Open contract','فتح العقد'))+'</button>');
 // A contract made from a sales order takes its machines from the order (24 Dec 2026).
 if(k==='contracts'&&rec.status==='active'&&!rec.auto&&erpModuleWrite('rental')){
  const add=root.querySelector('#ctUnitForm');
  if(add){
   const select=add.querySelector('[name=contractId]');
   select.replaceChildren(new Option(id,id,true,true));
   tabs.push(['unit','Add unit','إضافة معدة',()=>add.outerHTML]);
  }
 }
 if(k==='fleet'){
  const rates=[['minHours','Minimum hours','الحد الأدنى للساعات'],['opRate','Operator / hr','المشغل بالساعة'],['standbyRate','Standby / hr','الاستعداد بالساعة'],['fuelRate','Fuel / litre','الوقود باللتر'],['mobFee','Mobilisation','النقل'],['serviceInterval','Service interval','فترة الصيانة']];
  for(const [key,en,ar] of rates)if(rec[key]!=null)fields.push([en,ar,esc(fmt(rec[key]))]);
  if(rec.weekRate>0)fields.push(['Weekly rate','السعر الأسبوعي',esc(fmt(rec.weekRate))]);
  if(rentalSeesVendorPrice()&&rentalVendorRate(rec))fields.push(['Vendor price','سعر المورد',esc(rentalRateText(rentalVendorRate(rec)))]);
  if(canView('equip'))actions.push('<button class="ghost" data-unit="'+esc(id)+'" onclick="go(\'equip\');eqUi.open=this.dataset.unit;render()">'+esc(avT('Equipment register','سجل المعدات'))+'</button>');
 }
 if(k==='sal'){
  const history=root.querySelector('[onchange*="setSalEmp"]')?.closest('.card')?.nextElementSibling;
  if(history)extra.push(history.outerHTML);
 }
 if(k==='vouch'){
  const linkRow=row.nextElementSibling;
  if(linkRow&&!linkRow.hasAttribute('data-record-id'))extra.push(linkRow.cells[0].innerHTML);
  const target=rec.kind==='in'?'payin':'payout';
  if(canView(target))actions.unshift('<button data-id="'+esc(id)+'" onclick="recordJump(\''+target+'\',this.dataset.id)">'+esc(avT('Open payment','فتح السند المحاسبي'))+'</button>');
 }
 if(k==='payroll'&&rec.jeId&&canView('je'))tabs.push(['journal','Journal items','قيود اليومية',()=>avJournalTab([rec.jeId])]);
 if(k==='crm'&&rec.notes)extra.push('<p>'+esc(rec.notes)+'</p>');
 if(extra.length)tabs.unshift(['details','Details','التفاصيل',()=>extra.join('')]);
 if(!tabs.length){
  tabs.push(['details','Details','التفاصيل']);
  const rest=fields.splice(Math.min(4,Math.ceil(fields.length/2)));
  tabs[0][3]=()=>'<div class="od-grid">'+rest.map(([label,,value])=>'<div><label>'+esc(label)+'</label><b>'+value+'</b></div>').join('')+'</div>';
 }
 const state=recordStatus(k,rec);
 if(k==='logs')fields.push([ 'Meter','العداد',esc(rec.meterEnd??'—') ]);
 if(k==='leave')fields.push(['Decided by','صاحب القرار',esc(rec.decidedBy||'—')],['Decided on','تاريخ القرار',esc(rec.decidedOn||'—')]);
 s.recordIds=s.visibleIds?.includes(s.open)?s.visibleIds.filter(v=>ids.has(v)):[...ids];
 const cfg={title:spec.slice(1,3),section,rows:()=>s.recordIds.map(id=>({id})),status:()=>state};
 const html=avSheet(k,cfg,{id:s.open,rec},{title,steps:state[0]?[state]:[],current:0,fields,actions:editBlock?[]:actions,tabs,
  side:section?actPanel(section,id):'<aside class="od-chatter">'+esc(avT('Individual history unavailable','لا يتوفر سجل فردي لهذا المندوب'))+'</aside>'});
 if(!editBlock)return html;
 const t=document.createElement('template');t.innerHTML=html;
 editForm.dataset.recordEditor=k;
 t.content.querySelector('.od-tabs').remove();
 t.content.querySelector('.od-tab-body').replaceChildren(editBlock);
 return t.innerHTML;
}
function recordMarkDirty(event){
 const form=event.target.closest?.('#app form[data-record-editor]');
 if(!form||avDirty?.recordForm===form)return;
 avDirty={recordForm:form,discard:()=>recordResetEdit(form.dataset.recordEditor),save:()=>{
  if(!form.isConnected||!form.reportValidity())return false;
  form.requestSubmit();
  return !form.isConnected;
 }};
}
if(typeof document!=='undefined'){
 document.addEventListener?.('input',recordMarkDirty);
 document.addEventListener?.('change',recordMarkDirty);
}
function workspaceRecordView(k){
 if(avDirty?.recordForm)avDirty=null;
 if(!Object.hasOwn(recordSpecs,k))return VIEWS[k]();
 const s=avState(k),spec=recordSpecs[k];
 if(s.lastOpen&&s.lastOpen!==s.open)recordResetEdit(k);
 s.lastOpen=s.open;
 if(k==='sal')draft.salEmp=s.open||'';
 const template=document.createElement('template');
 template.innerHTML=VIEWS[k]();
 const root=template.content;
 const nodes=Array.from(root.querySelectorAll('tr[data-record-id],article.directory-record[data-id]'));
 const key=n=>n.dataset.kind?n.dataset.kind+':'+n.dataset.id:n.dataset.id||n.dataset.recordId;
 if(s.open){
  const row=nodes.find(n=>key(n)===s.open);
  const html=row&&recordDetail(root,k,spec,s,row,new Set(nodes.map(key)));
  if(html)return html;
  workspaceRecordExit(k);
 }
 const seen=new Set();
 for(const n of nodes){
  n.dataset.av=key(n);n.tabIndex=0;n.classList.add('record-entry');
  n.setAttribute('onclick','recordSelect(this)');
  n.setAttribute('onkeydown',"if(event.key==='Enter'||event.key===' '){event.preventDefault();recordSelect(this)}");
  if(n.matches('article')){
   n.setAttribute('role','button');n.querySelector('footer')?.remove();continue;
  }
  const table=n.closest('table');
  if(!seen.has(table)){
   const heads=Array.from(table.rows[0].cells);
   spec[3].forEach(i=>heads.at(i)?.remove());seen.add(table);
  }
  const cells=Array.from(n.cells);
  spec[3].forEach(i=>cells.at(i)?.remove());
  if(k==='invdoc')cells[6].textContent=cells[6].textContent||'—';
  n.querySelectorAll('details,form,button').forEach(x=>x.remove());
  n.querySelectorAll('input,select').forEach(x=>x.replaceWith(x.selectedOptions?.[0]?.textContent||x.value||'—'));
  // The status cell of an operation log (after the overtime column was added, 31 Dec 2026).
  if(k==='logs'&&!cells[9].textContent.trim())cells[9].textContent=ERPText.text('Draft');
  if(k==='fa'&&!cells[9].textContent.trim())cells[9].textContent=ERPText.text('Active');

 }
 if(k==='payroll')root.querySelector('.hr43-actions')?.closest('.card')?.remove();
 recordPrepareList(root,k,spec,s);
 return template.innerHTML;
}
