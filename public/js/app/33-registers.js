'use strict';
// Document detail state is scoped to the current register. No secondary document store.
const ledgerRegisters={
 po:['purchaseOrders','Purchase order','أمر شراء'],inv:['invoices','Customer invoice','فاتورة عميل'],
 cn:['creditNotes','Credit note','إشعار دائن'],bill:['bills','Vendor bill','فاتورة مورد'],
 payin:['payments','Receipt','سند قبض'],payout:['payments','Payment','سند صرف'],je:['journal','Journal entry','قيد يومية']
};
const regRoute=k=>k==='cn'?'inv':k;
const regRecords=k=>(S[ledgerRegisters[k][0]]||[]).filter(d=>k==='payin'?d.kind==='in':k==='payout'?d.kind==='out':true);
const regTitle=k=>soT(...ledgerRegisters[k].slice(1));
const regParty=d=>d.supplierId||d.kind==='out'?supName(d.supplierId||d.partnerId):d.customerId||d.partnerId?custName(d.customerId||d.partnerId):d.memo||'';
function regLink(k,d){
 if(!ledgerRegisters[k]||!d||!canView(regRoute(k)))return '';
 return `<button class="reg-link" type="button" data-doc="${esc(d.id)}" onclick="regOpen('${k}',this.dataset.doc)">${esc(d.no||d.id)}</button>`;
}
function regOpen(k,id,trail){
 const v=regRoute(k);if(!canView(v)||!regRecords(k).some(d=>d.id===id))return;
 const prior=ui.register;
 const stack=trail??(prior?[...(prior.stack||[]),{k:prior.k,id:prior.id,offset:window.scrollY}].slice(-25):[]);
 const offset=prior?.offset??window.scrollY;
 go(v,k==='po'?'purchase':'accounting');
 if(view!==v)return;
 ui.register={k,id,stack,offset};render();window.scrollTo(0,0);
}
function registerAllocations(payment){
 return [...(payment.allocations||[]),...(payment.links||[])];
}
function regBack(){
 const {stack=[],offset=0}=ui.register;
 while(stack.length){
  const prev=stack.pop();
  if(canView(regRoute(prev.k))&&regRecords(prev.k).some(r=>r.id===prev.id)){
   regOpen(prev.k,prev.id,stack);window.scrollTo(0,prev.offset);return;
  }
 }
 ui.register=null;render();window.scrollTo(0,offset);
}
function regTab(button){
 const root=button.closest('.reg');
 for(const tab of root.querySelectorAll('[data-r-tab]'))tab.setAttribute('aria-selected',String(tab===button));
 for(const panel of root.querySelectorAll('[data-r-panel]'))panel.hidden=panel.dataset.rPanel!==button.dataset.rTab;
}
function regStep(delta){
 const {k,id}=ui.register,rows=regRecords(k),pos=rows.findIndex(r=>r.id===id);
 if(pos>=0&&rows[pos+delta])regOpen(k,rows[pos+delta].id,ui.register.stack||[]);
}
function regFile(select){
 const {k,id}=ui.register||{};
 if(k!=='bill'||!canView('bill'))return;
 const file=(S.billAttachments||[]).find(a=>a.billId===id&&a.id===select.value);
 const host=select.parentNode.querySelector('.regfile');
 host.replaceChildren();
 if(!file)return;
 try{
   ERPPoAttachment.validate(file);
   if(!['application/pdf','image/png','image/jpeg'].includes(file.mime))throw Error('Unsupported attachment');
   const pdf=file.mime==='application/pdf',el=document.createElement(pdf?'iframe':'img');
   if(pdf)el.setAttribute('sandbox','');
   el.title=file.name;
   const url=URL.createObjectURL(new Blob([ERPPoAttachment.bytes(file)],{type:file.mime}));
   const watcher=new MutationObserver(()=>{if(!el.isConnected){URL.revokeObjectURL(url);watcher.disconnect()}});
   el.src=url;host.append(el);watcher.observe(document.body,{childList:true,subtree:true});
 }catch(e){toast(e.message,true)}
}
function regFields(rows){
 return '<dl class="reg-fields">'+rows.filter(r=>r[1]!=null&&r[1]!=='').map(([key,v])=>'<div><dt>'+esc(key)+'</dt><dd>'+esc(String(v))+'</dd></div>').join('')+'</dl>';
}
function regLedger(j){
 const sums=['debit','credit'].map(key=>r2(j.lines.reduce((s,l)=>s+Number(l[key]||0),0)));
 return '<table class="od-table"><thead><tr>'+['Account','Partner','Label','Debit','Credit'].map(t=>'<th>'+ERPText.text(t)+'</th>').join('')+'</tr></thead><tbody>'+j.lines.map(l=>`<tr><td>${esc(l.account)} · ${esc(acc(l.account)?.name||'')}</td><td>${esc(l.partner||'')}</td><td>${esc(l.desc||'')}</td><td class="n">${fmt(l.debit||0)}</td><td class="n">${fmt(l.credit||0)}</td></tr>`).join('')+'</tbody><tfoot><tr><th colspan="3">'+ERPText.text('Total')+' · '+(sums[0]===sums[1]?soT('Balanced','متوازن'):soT('Unbalanced','غير متوازن'))+'</th>'+sums.map(n=>'<th class="n">'+fmt(n)+'</th>').join('')+'</tr></tfoot></table>';
}
function regProductLines(items,po){
 const cell=(key,value)=>'<td data-label="'+esc(ERPText.text(key))+'">'+esc(String(value))+'</td>';
 const columns=['Description','Account','Qty',...(po?['Received','Billed']:[]),'Unit','Unit price','VAT','Amount'];
 return '<table class="od-table reg-lines"><thead><tr>'+columns.map(c=>'<th>'+ERPText.text(c)+'</th>').join('')+'</tr></thead><tbody>'+items.map(l=>{
  const values=[l.desc||l.name||'',l.account||'—',fmt(l.qty),...(po?[fmt(g1PoLineReceived(l.id)+wfSupplierEvidence(po,l)),fmt(l.billedQty||0)]:[]),l.unit||'—',fmt(l.price),[l.cat,l.vat!=null?fmt(l.vat):''].filter(Boolean).join(' · '),fmt(l.net??l.amount??r2(l.qty*l.price))];
  return '<tr>'+values.map((v,i)=>cell(columns[i],v)).join('')+'</tr>';
 }).join('')+'</tbody></table>';
}
function regDetail(){
 const {k,id}=ui.register,d=regRecords(k).find(x=>x.id===id);
 if(!d||!canView(regRoute(k)))return '';
 const journal=k==='je'?d:S.journal.find(j=>j.id===d.jeId);

 const isJE=k==='je',isPay=['payin','payout'].includes(k);
 const items=isPay?registerAllocations(d):(d.lines||[]);
 if(isPay&&pmFree(d)>0.005)items.push({desc:soT('Unallocated advance','دفعة مقدمة غير مخصصة'),amount:pmFree(d)});
 const due=k==='inv'?invCalc(d).out:k==='bill'?r2(d.total-(d.paid||0)):null;
 const status=k==='po'?docStatus(d):due===null?'Posted':due<=0?'Paid':due<d.total?'Partial':'Open';
 const related=[];
 if(k==='po'){
  const waiting=items.some(l=>Number(l.billedQty||0)<Number(l.qty));
  related.push('<span class="pill">'+(waiting?items.some(l=>l.billedQty)?soT('Partly billed','مفوتر جزئياً'):soT('Waiting for bills','بانتظار الفواتير'):soT('Fully billed','مفوتر بالكامل'))+'</span>');
  if(erpModuleWrite('purchase')&&wfNotCancelled(d))related.push(wfDocumentButton('regEditPo',id,ERPText.text('Edit order')));
 }
 if(d.soId&&canView('so'))related.push(`<button data-id="${esc(d.soId)}" onclick="go('so','sales');soOpen(this.dataset.id)">${esc(d.soNo||d.soId)}</button>`);
 if(d.poId)related.push(regLink('po',S.purchaseOrders.find(o=>o.id===d.poId)));
 if(!isJE&&journal)related.push(regLink('je',journal));
 if(k==='po')for(const b of S.bills.filter(b=>b.poId===id))related.push(regLink('bill',b));
 if(isPay)for(const a of registerAllocations(d)){const type=k==='payin'?'inv':'bill';related.push(regLink(type,regRecords(type).find(b=>b.id===a.docId)))}
 if(due!==null)for(const p of S.payments||[])if(registerAllocations(p).some(a=>a.docId===id)&&p.kind===(k==='inv'?'in':'out'))related.push(regLink(p.kind==='in'?'payin':'payout',p));
 const body=isJE?regLedger(d):isPay?`<table class="od-table"><thead><tr><th>${soT('Applied to','التخصيص')}</th><th>${ERPText.text('Date')}</th><th class="n">${ERPText.text('Amount')}</th></tr></thead><tbody>${items.map(a=>`<tr><td>${esc(a.docNo||a.docId||a.desc||'')}</td><td>${esc(a.date||d.date)}</td><td class="n">${fmt(a.amount)}</td></tr>`).join('')}</tbody></table>`:regProductLines(items,k==='po'?d:null);
 if(k==='bill'&&due>0&&erpModuleWrite('accounting'))related.push(wfDocumentButton('requestBillPayment',id,soT('Request payment','طلب سداد')));
 const pay=due>0&&erpModuleWrite('accounting')?`<details><summary>${soT('Register payment','تسجيل السداد')}</summary>${payForm(id,k)}</details>`:'';
 const print=`<button onclick="regPrint(true)">${ERPText.text('Preview')}</button><button onclick="regPrint(false)">${ERPText.text('Print')}</button>`;
 const rows=regRecords(k),pos=rows.findIndex(r=>r.id===id);
 const party=(k==='bill'||k==='po'||k==='payout'?S.suppliers:S.customers)?.find(p=>p.id===(d.customerId||d.supplierId||d.partnerId));
 const info=regFields([
 [ERPText.text('Reference'),d.supplierInvNo||d.ref||d.cpoNo||d.memo],
 [ERPText.text('Date'),d.date||d.issueDate],[ERPText.text('Due date'),d.due],[ERPText.text('Payment terms'),d.payTerms??(party?.terms!=null?party.terms+' '+ERPText.text('Days'):'')],
 [ERPText.text('Account'),d.account],[ERPText.text('Journal'),d.source],[ERPText.text('Currency'),d.currency||'SAR']]);
 const history=(S.audit||[]).filter(a=>a.ref&&(a.ref===d.no||a.ref===id)).slice(-40).reverse();
 const extra=regFields([[ERPText.text('Reference'),id],[ERPText.text('Payment request'),d.requestNo],[ERPText.text('Notes'),d.note||d.memo],[ERPText.text('Project'),(S.projects||[]).find(p=>p.id===d.projectId)?.name],[ERPText.text('VAT number'),d.supplierVat||party?.vatNo]]);
 const tabs=[[isJE?'Journal items':isPay?'Allocation':k==='po'?'Products':'Invoice lines',body]];
 if(!isJE&&journal&&canView('je'))tabs.push(['Journal items',regLedger(journal)]);
 tabs.push(['Other info',extra]);
 if(history.length&&k!=='po')tabs.push(['Activity',regTable(['Date','User','Action','Detail'].map(x=>ERPText.text(x)),history.map(a=>[a.at,a.by,a.action,a.detail]))]);
 const files=k==='bill'?(S.billAttachments||[]).filter(a=>a.billId===id):[];
 const side=k==='po'&&history.length?'<aside class="card reg-history"><h3>'+ERPText.text('Activity')+'</h3>'+history.map(a=>'<section><strong>'+esc(a.by||'')+'</strong> <time>'+esc(a.at||'')+'</time><p>'+esc(a.action||'')+' · '+esc(a.detail||'')+'</p></section>').join('')+'</aside>':files.length?`<aside class="card reg-side"><select aria-label="${ERPText.text('Attachments')}" onchange="regFile(this)"><option value="">${ERPText.text('Preview')}</option>${files.map(f=>'<option value="'+esc(f.id)+'">'+esc(f.name)+'</option>').join('')}</select><div class="regfile"></div></aside>`:'';
 const sums=isJE?[]:isPay?[[ERPText.text('Amount'),d.amount],[ERPText.text('Allocated'),r2(d.amount-pmFree(d))],[ERPText.text('Unallocated'),pmFree(d)]]:[[ERPText.text('Untaxed amount'),d.net],['VAT',d.vat],[ERPText.text('Total'),d.total],[ERPText.text('Amount due'),due]];
 return `<section class="reg"><div class="regbar"><button class="ghost" onclick="regBack()">← ${ERPText.text('Back')}</button>${print}${isJE?'':'<button onclick="regSend()">'+ERPText.text('Send')+'</button>'}<span class="reg-page"><button aria-label="${ERPText.text('Previous')}" onclick="regStep(-1)" ${pos<=0?'disabled':''}>‹</button> ${pos+1} / ${rows.length} <button aria-label="${ERPText.text('Next')}" onclick="regStep(1)" ${pos>=rows.length-1?'disabled':''}>›</button></span><span class="pill">${esc(ERPText.text(status))}</span></div>
 <div class="${side?(k==='po'?'reg-pair reg-po':'reg-pair'):''}"><article class="card reg-sheet"><small>${regTitle(k)}</small><h2>${esc(d.no||id)}</h2>
 <div class="regbar">${[...new Set(related)].join(' ')}</div>
 <div class="reg-head"><div><strong>${esc(regParty(d))}</strong>${[party?.address,party?.city,party?.vatNo].filter(Boolean).map(v=>'<div>'+esc(v)+'</div>').join('')}</div>${info}</div>
 <div class="reg-tabs" role="tablist">${tabs.map(([label],i)=>`<button role="tab" aria-selected="${!i}" data-r-tab="${i}" onclick="regTab(this)">${ERPText.text(label)}</button>`).join('')}</div>
 ${tabs.map(([,html],i)=>`<div class="regscroll" role="tabpanel" data-r-panel="${i}" ${i?'hidden':''}>${html}</div>`).join('')}
 <div class="reg-sums">${regFields(sums.filter(r=>r[1]!=null).map(([t,v])=>[t,fmt(v)+' SAR']))}</div>
 ${pay}${k==='bill'?billAttachHtml(d):''}${k==='po'?'<div class="actions">'+docStatusButtons('po',d.id,docStatus(d))+' '+wfPurchaseQueueActions(d,d.lines.reduce((n,l)=>n+l.qty-(l.billedQty||0),0),d.lines.reduce((n,l)=>n+wfReadyPurchase(d,l),0),true)+'</div>':''}
 </article>${side}</div></section>`;
}
function requestBillPayment(id){
 const bill=S.bills.find(b=>b.id===id);
 if(!bill||bill.total<=bill.paid)return;
 const ref=bill.no||bill.id,name=supName(bill.supplierId);
 openRequests({payment:true,payeeType:'Supplier',payee:name,bill:ref,net:r2(bill.total-(bill.paid||0)),vat:0,detail:name+' · '+ref});
}
function regEditPo(id){wfEdit('po',id)}
function regPrint(preview){
 const {k,id}=ui.register;
 if(k==='po')return printAny(k,id,preview);
 if(k==='bill')return printBill(id,preview);
 if(k==='inv'||k==='cn')return printDoc(id,k,preview);
 if(k==='je')return jvPrint(id,preview);
 return vcPrint(id,preview);
}
function regSend(){
 const {k,id}=ui.register;
 openEmailDoc(k,id);
}
function bindRegisterNumbers(){
 const kinds=view==='inv'?['inv','cn']:view==='vouch'?['payin','payout']:ledgerRegisters[view]?[view]:[];
 if(!kinds.length||ui.register)return;
 const refs=new Map();
 for(const k of kinds)if(canView(regRoute(k)))for(const d of regRecords(k))refs.set(String(d.no||d.id),[k,d]);
 for(const cell of document.querySelectorAll('#app table tr td:first-child')){
  if(cell.children.length||cell.closest('.record-entry'))continue;
  const hit=refs.get(cell.textContent.trim());if(hit)cell.innerHTML=regLink(...hit);
 }
}
function reportCenter(){
 const groups=[[['tb','Trial balance'],['is','Profit and loss'],['bs','Balance sheet']],[['gl','General ledger'],['ar','Receivables aging'],['ap','Payables aging']],[['vat','VAT return'],['util','Equipment utilisation'],['fincompare','Comparative statements'],['cashforecast','Cash-flow forecast']]];
 return '<section class="card noprint"><h2>'+soT('Reporting center','مركز التقارير')+'</h2><div class="report-grid">'+groups.map((g,i)=>'<div><strong>'+[soT('Financial','القوائم المالية'),soT('Ledgers & ageing','الدفاتر والأعمار'),soT('Tax & operations','الضريبة والتشغيل')][i]+'</strong>'+g.map(([id,title])=>{
 const route=['fincompare','cashforecast'].includes(id);
 if(route&&!canView(id))return '';
 return `<button class="${rep.type===id?'':'ghost'}" onclick="${route?"go('"+id+"','accounting')":"rep.type='"+id+"';render()"}">${ERPText.text(title)}</button>`;
 }).join('')+'</div>').join('')+'</div></section>';
}
function statementModel({id,from,to,only}){
 if(!validDate(to)||from&&(!validDate(from)||from>to))throw Error('Check statement dates');
 const result=[];
 for(const p of S.customers.filter(c=>!id||id===c.id)){
  const data=soaData('cust',p.id,from,to);
  if(!id&&only&&Math.abs(data.close)<0.005)continue;
  const open=openItems('cust',p.id,to),buckets=[0,0,0,0,0,0];
  for(const i of open){const days=Math.floor((Date.parse(to)-Date.parse(i.due))/86400000);buckets[days<=0?0:Math.min(5,Math.ceil(days/30))]+=i.out}
  const diff=r2(buckets.reduce((a,b)=>a+b,0)-data.close);
  result.push({p,data,open,age:[p.name,...buckets.map(x=>r2(x)),diff,data.close]});
 }
 return result;
}
const ageCols=['Customer','Not yet due','1–30','31–60','61–90','91–120','121+','Credits / difference','Balance'];
function regTable(headers,rows){
 const row=(a,k)=>'<tr>'+a.map(x=>'<'+k+(typeof x==='number'?' class="n">'+fmt(x):'>'+esc(String(x??'')))+'</'+k+'>').join('')+'</tr>';
 return '<div class="regscroll"><table class="od-table"><thead>'+row(headers,'th')+'</thead><tbody>'+rows.map(a=>row(a,'td')).join('')+'</tbody></table></div>';
}
function statementContent(list,f){
 const totals=ageCols.map((h,i)=>i?r2(list.reduce((n,x)=>n+x.age[i],0)):'Total');
 const heading='<p>'+esc(f.from||'')+' — '+esc(f.to)+' · SAR</p>';
 return (!f.id?'<section class="card"><h2>'+soT('Receivables ageing','أعمار الذمم المدينة')+'</h2>'+heading+regTable(ageCols,[...list.map(x=>x.age),totals])+'</section>':'')+list.map(({p,data,open,age})=>
 '<section class="card statement"><h2>'+esc(p.name)+'</h2>'+heading+
 regTable(['Date','Type','Reference','Debit','Credit','Balance'],[['','Opening','','','',data.open],...data.rows.map(x=>[x.date,x.type,x.ref,x.debit,x.credit,x.run]),['','Closing','','','',data.close]])+
 '<h3>Ageing</h3>'+regTable(ageCols,[age])+'<h3>Open invoices</h3>'+regTable(['Invoice','Due','Outstanding'],open.map(i=>[i.label,i.due,i.out]))+
 '<div class="confirmation"><h3>Balance confirmation · '+fmt(data.close)+' SAR</h3><p>□ Agree　 □ Disagree</p><p>Name __________________　 Date _____________</p><p>Signature &amp; stamp __________________________</p></div></section>').join('');
}
function statementHub(){
 const values={...stm,to:stm.to||today()};
 return '<div class="card"><h2>'+soT('Customer statements','كشوف حساب العملاء')+'</h2><button onclick="stm.letters=true;render()">'+soT('Letters','الخطابات')+'</button><form class="regbar" onsubmit="statementRun(event);return false"><label>'+ERPText.text('Customer')+'<select name="id" onchange="this.form.querySelector(\'.onlyBalance\').hidden=!!this.value"><option value="">'+ERPText.text('All')+'</option>'+S.customers.map(p=>`<option value="${esc(p.id)}" ${stm.id===p.id?'selected':''}>${esc(p.name)}</option>`).join('')+'</select></label>'+
 `<label>${ERPText.text('From')}<input type="date" name="from" value="${esc(stm.from||'')}"></label><label>${ERPText.text('To')}<input type="date" name="to" required value="${esc(values.to)}"></label><label class="onlyBalance" ${stm.id?'hidden':''}><input type="checkbox" name="only" ${stm.only?'checked':''}>${soT('Non-zero balances','الأرصدة غير الصفرية')}</label>`+
 ['View','Preview','Print','Excel'].map(a=>'<button value="'+a+'">'+ERPText.text(a)+'</button>').join('')+'<button type="button" class="ghost" onclick="stm.kind=\'sup\';stm.id=\'\';render()">'+ERPText.text('Suppliers')+'</button></form></div>'+(stm.id||stm.loaded?statementContent(statementModel(values),values):'');
}
function statementRun(e){
 e.preventDefault();try{
 const f=Object.fromEntries(new FormData(e.target)),list=statementModel(f),a=e.submitter?.value||'View';
 if(a==='View'){stm={kind:'cust',loaded:true,...f};render();return}
 if(a==='Excel')return statementXlsx(list);
 dxOpen('Statement of account','<style>section+section{break-before:page}tr,.confirmation{break-inside:avoid}td,th{border:1px solid #d1dce7;padding:5px;overflow-wrap:anywhere}th{background:#edf3f8}.n{text-align:right}table{font-size:10px;table-layout:fixed}h2{color:#0b2342}</style>'+statementContent(list,f),a==='Preview');
 }catch(err){toast(err.message,true)}
}
function statementXlsx(list){
 const sheets=[['Ageing',[ageCols,...list.map(x=>x.age)]],['Statement',[['Customer','Date','Type','Reference','Debit','Credit','Balance'],...list.flatMap(({p,data})=>[[p.name,'','Opening','','','',data.open],...data.rows.map(x=>[p.name,x.date,x.type,x.ref,x.debit,x.credit,x.run]),[p.name,'','Closing','','','',data.close]])]],['Open invoices',[['Customer','Invoice','Due','Outstanding'],...list.flatMap(x=>x.open.map(i=>[x.p.name,i.label,i.due,i.out]))]]];
 const files=[],put=(name,xml)=>files.push({name,data:new TextEncoder().encode(xml)}),ns='http://schemas.openxmlformats.org/',rels=ns+'officeDocument/2006/relationships',main=ns+'spreadsheetml/2006/main',mime='application/vnd.openxmlformats-officedocument.spreadsheetml.';
 const link=(i,k,t)=>`<Relationship Id="r${i}" Type="${rels}/${k}" Target="${t}"/>`;
 const links=body=>'<Relationships xmlns="'+ns+'package/2006/relationships">'+body+'</Relationships>';
 put('_rels/.rels',links(link(1,'officeDocument','xl/workbook.xml')));
 put('xl/_rels/workbook.xml.rels',links(sheets.map((_,i)=>link(i+1,'worksheet','worksheets/sheet'+(i+1)+'.xml')).join('')));
 put('[Content_Types].xml','<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="'+mime+'sheet.main+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="'+mime+'worksheet+xml"/>').join('')+'</Types>');
 put('xl/workbook.xml','<workbook xmlns="'+main+'" xmlns:r="'+rels+'"><sheets>'+sheets.map(([name],i)=>`<sheet name="${name}" sheetId="${i+1}" r:id="r${i+1}"/>`).join('')+'</sheets></workbook>');
 sheets.forEach(([,rows],i)=>{
 const total=i||!list.length?'':'<row><c t="inlineStr"><is><t>Total</t></is></c>'+ageCols.slice(1).map((_,j)=>{const c=String.fromCharCode(66+j);return '<c><f>SUM('+c+'2:'+c+rows.length+')</f><v>'+r2(list.reduce((n,x)=>n+x.age[j+1],0))+'</v></c>'}).join('')+'</row>';
 put('xl/worksheets/sheet'+(i+1)+'.xml','<worksheet xmlns="'+main+'"><cols><col min="1" max="1" width="42" customWidth="1"/><col min="2" max="9" width="22" customWidth="1"/></cols><sheetData>'+rows.map(r=>'<row>'+r.map(v=>typeof v==='number'?'<c><v>'+v+'</v></c>':'<c t="inlineStr"><is><t>'+esc(String(v??''))+'</t></is></c>').join('')+'</row>').join('')+total+'</sheetData></worksheet>');
 });
 saveFile('Customer-statements.xlsx',zipStore(files,mime+'sheet'));
}
const exFilter={q:'',page:0,status:'',group:'',from:'',to:''};
function expensePageRows(){
 const f=exFilter;
 const all=(S.employeeExpenses||[]).filter(x=>inRange(x.date,f.from||null,f.to||null)&&(!f.status||f.status===(x.paid?'paid':x.status))&&[empName(x.empId),x.description,x.reference,x.vendor,x.category].join(' ').toLowerCase().includes(f.q.toLowerCase())).reverse();
 f.page=Math.min(f.page,Math.max(0,Math.ceil(all.length/25)-1));f.total=all.length;
 f.filtered=all;return all.slice(f.page*25,f.page*25+25);
}
function groupedClaims(f){
 const groups=new Map();let total=0;
 for(const x of f.filtered){
  if(x.status==='rejected')continue;
  total=r2(total+x.amount+x.vat);
  const key=f.group==='employee'?empName(x.empId):f.group==='month'?x.date.slice(0,7):f.group==='status'&&x.paid?'paid':x[f.group]||'—';
  const a=groups.get(key)||[key,0,0];a[1]++;a[2]=r2(a[2]+x.amount+x.vat);groups.set(key,a);
 }
 const rows=Array.from(groups.values()).sort((a,b)=>b[2]-a[2]).map(a=>[...a,total?r2(100*a[2]/total):0]);
 if(rows.length)rows.push(['Total',rows.reduce((n,r)=>n+r[1],0),total,total?100:0]);
 return {headers:[f.group,'Count','SAR','Share %'],rows};
}
function expenseMetrics(){
 const f=exFilter;
 const grouped=groupedClaims(f);
 const opts=(arr,v)=>arr.map(x=>'<option '+(x===v?'selected':'')+' value="'+x+'">'+ERPText.text(x||'All')+'</option>').join('');
 return '<div class="kpis">'+[['draft','To submit'],['submitted','Waiting approval'],['approved','To post'],['posted','To reimburse']].map(([k,t])=>`<button class="kpi ghost" onclick="exFilter.status='${k}';exFilter.page=0;render()"><small>${ERPText.text(t)}</small><b>${fmt(S.employeeExpenses.filter(x=>!x.paid&&x.status===k).reduce((n,x)=>n+x.amount+x.vat,0))} SAR</b></button>`).join('')+'</div>'+
 `<form class="regbar card" onsubmit="event.preventDefault();if(this.elements.from.value&&this.elements.to.value&&this.elements.from.value>this.elements.to.value)return toast(ERPText.text('Check dates'),true);Object.assign(exFilter,Object.fromEntries(new FormData(this)),{page:0});render()"><label>${ERPText.text('Search')}<input name="q" value="${esc(f.q)}"></label><label>${ERPText.text('Status')}<select name="status">${opts(['','draft','submitted','approved','posted','paid','rejected'],f.status)}</select></label>
 <label>${ERPText.text('From')}<input name="from" type="date" value="${f.from}"></label><label>${ERPText.text('To')}<input name="to" type="date" value="${f.to}"></label><label>${soT('Group by','تجميع حسب')}<select name="group">${opts(['','employee','month','category','status','paidBy'],f.group)}</select></label>
 <button>${ERPText.text('Apply')}</button><button type="button" class="ghost" ${f.page?'':'disabled'} onclick="exFilter.page--;render()">‹</button>${f.page+1} / ${Math.max(1,Math.ceil(f.total/25))}<button type="button" class="ghost" ${(f.page+1)*25>=f.total?'disabled':''} onclick="exFilter.page++;render()">›</button></form>`+(f.group?regTable(grouped.headers,grouped.rows):'');
}
