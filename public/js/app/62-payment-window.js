/* Customer and vendor payment window (owner's design, 29 Dec 2026). One entry screen for money received and paid.
   Posting, numbering, advances, period locks, permissions, drafts and printing stay in the existing functions
   (recordPartnerPayment, savePayDraft); this file never writes to the journal and never makes a number. */
const PW_METHODS=[['Bank transfer','تحويل بنكي'],['Cheque','شيك'],['Cash','نقداً'],['Manual','يدوي']];
let cpw=null;
const PW={
 in:{view:'payin',list:()=>S.customers,party:['Customer','العميل'],docs:['Invoices to pay','الفواتير المطلوب سدادها'],doc:['Invoice','الفاتورة'],docDate:['Invoice date','تاريخ الفاتورة'],
  amount:['Amount received','المبلغ المستلم'],paidTo:['Paid to invoices','مسدد للفواتير'],adv:['Customer advance','دفعة مقدمة من العميل'],noDoc:['Receive without invoice','قبض بدون فاتورة'],type:['Receive','قبض'],slip:['Attach bank slip','إرفاق إشعار البنك'],
  pick:['Choose a customer from the list.','اختر عميلاً من القائمة.'],first:['Choose a customer to see the unpaid invoices.','اختر عميلاً لعرض الفواتير غير المسددة.'],none:['This customer has no unpaid invoices. The full amount will be kept as a customer advance.','لا توجد فواتير غير مسددة لهذا العميل. سيُحفظ المبلغ كله كدفعة مقدمة.'],need:['Enter the amount received.','أدخل المبلغ المستلم.']},
 out:{view:'payout',list:()=>S.suppliers,party:['Vendor','المورد'],docs:['Bills to pay','فواتير الموردين المطلوب سدادها'],doc:['Bill','فاتورة المورد'],docDate:['Bill date','تاريخ الفاتورة'],
  amount:['Amount paid','المبلغ المدفوع'],paidTo:['Paid to bills','مسدد للفواتير'],adv:['Vendor advance','دفعة مقدمة للمورد'],noDoc:['Pay without bill','دفع بدون فاتورة'],type:['Send','صرف'],slip:['Attach transfer slip','إرفاق إشعار التحويل'],
  pick:['Choose a vendor from the list.','اختر مورداً من القائمة.'],first:['Choose a vendor to see the unpaid bills.','اختر مورداً لعرض الفواتير غير المسددة.'],none:['This vendor has no unpaid bills. The full amount will be kept as a vendor advance.','لا توجد فواتير غير مسددة لهذا المورد. سيُحفظ المبلغ كله كدفعة مقدمة.'],need:['Enter the amount paid.','أدخل المبلغ المدفوع.']}};
const cpwK=()=>PW[cpw.kind],cpwT=(en,ar)=>esc(avT(en,ar)),cpwL=k=>cpwT(...cpwK()[k]);
const cpwJournal=code=>bankJournals().find(j=>j.code===code);
const cpwMethodFor=code=>cpwJournal(code)?.type==='cash'?'Cash':'Bank transfer';
function pwMethodName(p){const m=p.method||cpwMethodFor(p.journal),x=PW_METHODS.find(v=>v[0]===m);return x?avT(...x):m;}
const cpwDocs=()=>cpw.partnerId?openDocsFor(cpw.kind,cpw.partnerId):[];
const cpwAmt=()=>r2(Number(cpw.amount)||0);
const cpwUsed=()=>r2(cpwDocs().reduce((s,d)=>s+(Number(cpw.picks[d.id])||0),0));
function cpwLabel(c){return cpwK().list().filter(x=>x.name===c.name).length>1?`${c.name} (${c.vatNo||c.id})`:c.name;}

function cpwStart(kind,d,partnerId=''){
  const code=d?.journal||(cpwJournal('BANK')?'BANK':bankJournals()[0]?.code)||'';
  const picks={...(d?.picks||{})},chosen=!!d&&(d.allocationMode==='manual'||Object.keys(picks).length>0);
  cpw={kind,draftId:d?.id||'',keepNo:d?.fromPosted?d.number||'':undefined,requestNo:d?.requestNo||'',partnerId:d?.partnerId||partnerId,date:d?.date||today(),amount:d?String(d.amount):'',journal:code,
    method:d?.method||cpwMethodFor(code),memo:d?.memo||'',advanceInvoiceNo:d?.advanceInvoiceNo,picks,auto:!chosen,found:'',fromTicks:false,tab:'alloc',err:{},busy:false,file:null,requests:null};
  if(cpw.auto&&cpw.amount)cpwFill();
  cpwLoadRequests();
}
function cpwClear(kind){
  cpw=null;avDirty=null;
  ui.newOpen['pay'+kind]=false;if(ui.payDraftEdit)ui.payDraftEdit[kind]='';if(ui.payPartner)ui.payPartner[kind]='';
  avState(PW[kind].view).creating=false;
}
function cpwClose(open=''){const kind=cpw.kind,s=avState(PW[kind].view);cpwClear(kind);s.open=open;s.focus=open;s.tab='';render();window.scrollTo?.(0,0);}
function cpwDirty(){avDirty={save:()=>cpwSaveDraft(true),discard:()=>cpwClear(cpw.kind)};}
/* Send or Receive can be changed only while the payment is new. The customer or vendor is then chosen again. */
function cpwSwitch(kind){
  if(!cpw||cpw.draftId||kind===cpw.kind)return;
  const old=cpw.kind;Object.assign(cpw,{kind,partnerId:'',requestNo:'',requests:null,picks:{},auto:true,found:'',fromTicks:false,err:{}});
  ui.newOpen['pay'+old]=false;avState(PW[old].view).creating=false;avState(PW[kind].view).creating=true;avState(PW[kind].view).open='';
  avDirty=null;go(PW[kind].view,'accounting');cpwDirty();
}
/* Oldest document first, as the ERP does when no document is chosen. */
function cpwFill(){
  let left=cpwAmt();cpw.picks={};
  for(const d of cpwDocs()){if(left<=0.004)break;const v=r2(Math.min(left,d.out));cpw.picks[d.id]=v;left=r2(left-v);}
}
function cpwSet(k,v){
  cpw[k]=v;cpw.err[k]='';cpw.err.form='';cpwDirty();if(k==='amount')cpw.fromTicks=false;
  if(k==='journal'){cpw.method=cpwMethodFor(v);const m=document.getElementById('cpwMethod');if(m)m.value=cpw.method;}
  if(k==='amount'&&cpw.auto)cpwFill();
  cpwRefresh();
}
function cpwPickParty(text){
  const t=text.trim().toLowerCase(),c=cpwK().list().find(x=>cpwLabel(x).toLowerCase()===t),id=c?.id||'';
  if(id===cpw.partnerId)return;
  Object.assign(cpw,{partnerId:id,requestNo:'',requests:null,picks:{},auto:true,found:''});cpw.err.partnerId='';
  cpwFill();cpwDirty();const r=document.getElementById('cpwRequest');if(r)r.value='';cpwLoadRequests();cpwRefresh();
}
/* Approved payment requests carry a typed payee name, so they are offered by matching name; a number can still be typed. */
async function cpwLoadRequests(){
  const c=cpw;if(!c||c.kind!=='out'||!c.partnerId||!window.ERPCloud?.active)return;
  const sup=S.suppliers.find(x=>x.id===c.partnerId),names=[sup?.name,sup?.nameAr].filter(Boolean).map(n=>n.trim().toLowerCase()),id=c.partnerId;
  try{
    const res=await fetch('/api/requests?'+new URLSearchParams({page:1,scope:'ready',size:100}),{headers:{'X-ERP':'1'},cache:'no-store'});
    if(!res.ok)return;const body=await res.json();
    if(cpw!==c||c.partnerId!==id)return;
    c.requests=(body.rows||[]).filter(r=>r.payment&&names.includes(String(r.payment.payee||'').trim().toLowerCase()))
      .map(r=>({no:'PRF-'+r.payment.date.slice(0,4)+'-'+String(r.id).padStart(6,'0'),amount:r.payment.amount}));
    cpwRequestList();
  }catch{/* the number can still be typed */}
}
function cpwRequestOptions(){return (cpw.requests||[]).map(x=>`<option value="${esc(x.no)}">${esc(fmt(x.amount))}</option>`).join('');}
function cpwRequestList(){const el=document.getElementById('cpwRequests');if(el)el.innerHTML=cpwRequestOptions();}
/* With no amount typed, the payment is the sum of the ticked documents and follows them. */
function cpwPut(d){
  if(!cpwAmt())cpw.fromTicks=true;
  const left=r2(cpwAmt()-cpwUsed()+(Number(cpw.picks[d.id])||0));
  if(!cpw.fromTicks&&left<=0)return false;
  cpw.picks[d.id]=cpw.fromTicks?d.out:r2(Math.min(left,d.out));cpwFromTicks();return true;
}
function cpwFromTicks(){
  if(!cpw.fromTicks)return;
  cpw.amount=cpwUsed()?String(cpwUsed()):'';const a=document.getElementById('cpwAmount');if(a)a.value=cpw.amount;
}
function cpwTick(id,on){
  cpw.auto=false;cpwDirty();
  if(on)cpwPut(cpwDocs().find(x=>x.id===id));
  else{delete cpw.picks[id];cpwFromTicks();}
  cpwRefresh();
}
/* Finding documents by the numbers in the customer's payment breakdown: the full number or its last digits. */
/* Amounts pasted along with the numbers (1,200.00 or 450.5) are not document numbers. */
const cpwTerms=text=>String(text).toLowerCase().replace(/(?<![\w\/-])(\d{1,3}(,\d{3})+(\.\d+)?|\d+\.\d{1,2})(?![\w\/-])/g,' ').split(/[\s,;،]+/).filter(Boolean);
/* A short entry must be the whole last part of the number: 7 finds INV-0007, not INV-0017. */
function cpwMatches(list,term){
  const no=d=>String(d.no).toLowerCase(),exact=list.filter(d=>no(d)===term);if(exact.length)return exact;
  if(/^\d+$/.test(term))return list.filter(d=>{const last=/\d+$/.exec(no(d));return !!last&&Number(last[0])===Number(term);});
  return list.filter(d=>no(d).endsWith(term)&&!/[a-z0-9]/.test(no(d).slice(-term.length-1,-term.length)));
}
function cpwFilter(text){
  const terms=cpwTerms(text),docs=cpwDocs();
  for(const row of document.querySelectorAll('#cpw tr[data-cpw]')){
    const no=String(docs.find(d=>d.id===row.dataset.cpw)?.no||'').toLowerCase();
    row.hidden=!!terms.length&&!terms.some(t=>no.includes(t));
  }
}
function cpwFindAdd(){
  const terms=cpwTerms(document.getElementById('cpwFind')?.value||'');if(!terms.length)return;
  const docs=cpwDocs(),isIn=cpw.kind==='in',all=(isIn?S.invoices:S.bills).filter(d=>(isIn?d.customerId:d.supplierId)===cpw.partnerId);
  const found=[],say={added:[],listed:[],full:[],many:[],paid:[],none:[]};
  for(const t of terms){
    const m=cpwMatches(docs,t);
    if(m.length===1){if(!found.includes(m[0]))found.push(m[0]);}
    else if(m.length>1)say.many.push(t);
    else(cpwMatches(all,t).length?say.paid:say.none).push(t);
  }
  /* The first number from the breakdown replaces the automatic oldest-first filling. */
  if(found.length&&cpw.auto){cpw.picks={};cpw.auto=false;}
  for(const d of found){
    if(cpw.picks[d.id]>0)say.listed.push(d.no);
    else(cpwPut(d)?say.added:say.full).push(d.no);
  }
  cpw.found=[['added','Added','أضيفت'],['listed','Already in this payment','موجودة في هذه الدفعة'],['full','No amount left for','لم يبق مبلغ لـ'],['many','More than one matches, type the full number','أكثر من مستند مطابق، اكتب الرقم كاملاً'],['paid','Nothing left to pay on','لا يوجد مبلغ متبق على'],['none','Not found','غير موجود']]
    .filter(([k])=>say[k].length).map(([k,en,ar])=>`${avT(en,ar)}: ${say[k].join(', ')}`).join(' · ');
  if(found.length)cpwDirty();
  cpwRefresh();document.getElementById('cpwFind')?.focus();
}
function cpwFindHtml(){
  return `<div class="cpw-find"><label for="cpwFind">${cpw.kind==='in'?cpwT('Find invoice by number','ابحث عن فاتورة برقمها'):cpwT('Find bill by number','ابحث عن فاتورة المورد برقمها')}</label>
    <div><input id="cpwFind" autocomplete="off" placeholder="${cpwT('Type or paste the numbers from the payment breakdown','اكتب أو الصق الأرقام من تفصيل الدفعة')}" oninput="cpwFilter(this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();cpwFindAdd()}"><button type="button" class="ghost" onclick="cpwFindAdd()">${cpwT('Add to payment','أضف إلى الدفعة')}</button></div>
    <p role="status" class="muted"><bdi>${esc(cpw.found)}</bdi></p></div>`;
}
function cpwAllocate(id,v){cpw.auto=false;cpw.fromTicks=false;cpwDirty();const n=r2(Number(v)||0);if(n>0)cpw.picks[id]=n;else delete cpw.picks[id];cpwRefresh(id);}
function cpwAutoFill(){cpw.auto=true;cpwFill();cpwDirty();cpwRefresh();}
function cpwNoDocument(){cpw.auto=false;cpw.picks={};cpw.err.form='';cpwDirty();cpwRefresh();}
function cpwProblems(){
  const e={},amt=cpwAmt(),used=cpwUsed();
  if(!cpw.partnerId)e.partnerId=avT(...cpwK().pick);
  if(!(amt>0))e.amount=avT(...cpwK().need);
  else if(Math.abs(Number(cpw.amount)-amt)>1e-7)e.amount=avT('Use two decimals at most.','استخدم منزلتين عشريتين كحد أقصى.');
  if(!validDate(cpw.date))e.date=avT('Enter the payment date.','أدخل تاريخ الدفع.');
  if(!cpwJournal(cpw.journal))e.journal=avT('Choose a bank or cash journal.','اختر دفتر بنك أو نقد.');
  const over=cpwDocs().find(d=>(cpw.picks[d.id]||0)>d.out+0.005);
  if(over)e.form=avT(`${over.no}: the allocated amount is more than the ${fmt(over.out)} still due.`,`${over.no}: المبلغ المخصص أكبر من المتبقي ${fmt(over.out)}.`);
  else if(amt>0&&used>amt+0.005)e.form=avT(`${fmt(used)} is allocated but the payment is only ${fmt(amt)}. Reduce the allocation.`,`خُصص ${fmt(used)} والدفعة ${fmt(amt)} فقط. خفّض التخصيص.`);
  return e;
}
function cpwFields(){
  const f={partnerId:cpw.partnerId,date:cpw.date,amount:cpwAmt(),journal:cpw.journal,memo:cpw.memo,method:cpw.method,allocationMode:'manual',requestNo:cpw.kind==='out'?cpw.requestNo.trim():undefined};
  if(cpw.keepNo!==undefined)f.keepNo=cpw.keepNo;
  if(cpw.advanceInvoiceNo)f.advanceInvoiceNo=cpw.advanceInvoiceNo;
  for(const d of cpwDocs())if(cpw.picks[d.id]>0)f['al_'+d.id]=cpw.picks[d.id];
  return f;
}
function cpwFail(e){cpw.err=e;cpwRefresh();const k=['partnerId','amount','date','journal'].find(x=>e[x]);if(k)document.getElementById({partnerId:'cpwParty',amount:'cpwAmount',date:'cpwDate',journal:'cpwJournal'}[k])?.focus();return false;}
/* The chosen slip is added after the record exists, through the checked file upload of the ERP. */
function pwAttach(id,file){
  if(!file)return;
  if(typeof ivuOn==='function'&&ivuOn())ivuAdd(id,[['',[file]]],'payAttachments');
  else saveWorkspaceFile('payAttachments',id,file).then(()=>render()).catch(e=>toast(e.message,true));
}
function cpwSaveDraft(leaving=false){
  if(cpw.busy)return false;
  const e=cpwProblems();if(Object.values(e).some(Boolean))return cpwFail(e);
  try{
    const file=cpw.file,rec=atomicRun(()=>savePayDraft(cpw.kind,cpwFields(),cpw.draftId));
    save();toast(avT('Draft saved. Nothing is posted yet.','حُفظت المسودة. لم يُرحَّل شيء بعد.'));
    if(leaving)cpwClear(cpw.kind);else cpwClose();
    pwAttach(rec.id,file);
    return true;
  }catch(err){return cpwFail({form:err.message});}
}
function cpwConfirm(){
  if(!cpw||cpw.busy)return false;
  const e=cpwProblems();if(Object.values(e).some(Boolean))return cpwFail(e);
  cpw.busy=true;
  try{
    const file=cpw.file,draftId=cpw.draftId,rec=atomicRun(()=>{
      const posted=recordPartnerPayment(cpw.kind,cpwFields());
      if(draftId){payRelinkFiles(draftId,posted.id);S.paymentDrafts=payDrafts().filter(x=>x.id!==draftId);}
      return posted;});
    save();cpwClose(rec.id);toast(avT(`${rec.no} recorded`,`سُجّل ${rec.no}`));pwAttach(rec.id,file);
    return true;
  }catch(err){cpw.busy=false;return cpwFail({form:err.message});}
}
function cpwDelete(){
  const id=cpw.draftId;if(!confirm(avT('Delete this payment draft?','حذف مسودة الدفعة؟')))return;
  atomicRun(()=>{S.paymentDrafts=payDrafts().filter(x=>x.id!==id);payDropFiles(id);});save();cpwClose();toast(avT('Draft deleted','حُذفت المسودة'));
}
/* Only the main bank journal is the account set in Settings; another journal shows its own name. */
function cpwBank(code){
  const j=cpwJournal(code),b=S.company?.bank||{};
  if(!j)return '—';if(j.type==='cash')return cpwT('Cash box, no bank account','الصندوق النقدي، بلا حساب بنكي');
  if(j.code!=='BANK')return `<bdi>${esc(j.name)}</bdi>`;
  return b.accNo?`<bdi>${esc(b.accNo)}</bdi>${b.bank?' · '+esc(b.bank):''}`:cpwT('Not set in Settings','غير محدد في الإعدادات');
}
function cpwHow(){return cpw.auto?cpwT('Filled automatically, oldest first. Change any amount if needed.','عُبئت تلقائياً بدءاً من أقدم مستند. عدّل أي مبلغ عند الحاجة.'):cpwT('Amounts chosen by you.','المبالغ من اختيارك.');}
function cpwAllocHtml(){
  const docs=cpwDocs(),t=today();
  if(!cpw.partnerId)return `<p class="cpw-empty">${cpwL('first')}</p>`;
  if(!docs.length)return `<p class="cpw-empty">${cpwL('none')}</p>`;
  return `<div class="cpw-bar"><span class="muted" data-how>${cpwHow()}</span>
  <span><button type="button" class="ghost" onclick="cpwAutoFill()">${cpwT('Oldest first','الأقدم أولاً')}</button> <button type="button" class="ghost" onclick="cpwNoDocument()">${cpwL('noDoc')}</button></span></div>
  <div class="cpw-scroll"><table class="od-table cpw-table"><thead><tr><th></th><th>${cpwL('doc')}</th><th>${cpwL('docDate')}</th><th>${cpwT('Due date','تاريخ الاستحقاق')}</th><th class="n">${cpwT('Amount due','المبلغ المستحق')}</th><th class="n">${cpwT('Payment','الدفعة')}</th><th class="n">${cpwT('Left to pay','المتبقي')}</th></tr></thead>
  <tbody>${docs.map(d=>{const v=Number(cpw.picks[d.id])||0,id=esc(d.id);return `<tr data-cpw="${id}" class="${v>0?'on':''}"><td><input type="checkbox" ${v>0?'checked':''} onchange="cpwTick('${id}',this.checked)" aria-label="${cpwT('Pay','سداد')} ${esc(d.no)}"></td><td><b>${esc(d.no)}</b></td><td>${esc(d.date||'')}</td><td>${esc(d.due||'—')}${d.due&&d.due<t?` <span class="so-pill so-bad">${cpwT('Overdue','متأخرة')}</span>`:''}</td><td class="n">${fmt(d.out)}</td>
    <td class="n"><input type="number" min="0" step="0.01" max="${d.out}" value="${v?v.toFixed(2):''}" placeholder="0.00" oninput="cpwAllocate('${id}',this.value)" aria-label="${cpwT('Payment for','الدفعة عن')} ${esc(d.no)}"></td><td class="n" data-left>${fmt(r2(Math.max(0,d.out-v)))}</td></tr>`;}).join('')}</tbody></table></div>${cpwFindHtml()}`;
}
/* Preview only, with the same payable accounts as the posting code. The entry itself is made when confirmed. */
function cpwLines(){
  const amt=cpwAmt(),adv=r2(amt-cpwUsed()),j=cpwJournal(cpw.journal),isIn=cpw.kind==='in',docs=cpwDocs().filter(d=>cpw.picks[d.id]>0);
  if(isIn)return [[j.account,amt,0],...(cpwUsed()>0?[['1200',0,cpwUsed()]]:[]),...(adv>0.004?[['2290',0,adv]]:[])];
  const map={};
  for(const d of docs){const b=S.bills.find(x=>x.id===d.id);for(const l of b?payableLines(b,r2(cpw.picks[d.id])):[{account:'2000',debit:r2(cpw.picks[d.id])}])map[l.account]=r2((map[l.account]||0)+l.debit);}
  return [...Object.entries(map).map(([a,v])=>[a,v,0]),...(adv>0.004?[['1450',adv,0]]:[]),[j.account,0,amt]];
}
function cpwJournalHtml(){
  const amt=cpwAmt(),j=cpwJournal(cpw.journal);
  if(!(amt>0)||!j||amt-cpwUsed()<-0.005)return `<p class="cpw-empty">${cpwT('The entry appears here once the amount and journal are correct.','يظهر القيد هنا عند اكتمال المبلغ والدفتر.')}</p>`;
  return `<p class="muted">${cpwT('Preview only. This entry is posted when you confirm.','معاينة فقط. يُرحَّل هذا القيد عند التأكيد.')}</p><table class="od-table"><thead><tr><th>${cpwT('Account','الحساب')}</th><th class="n">${cpwT('Debit','مدين')}</th><th class="n">${cpwT('Credit','دائن')}</th></tr></thead><tbody>${cpwLines().map(([a,d,c])=>`<tr><td>${esc(a)} · ${esc(acc(a)?.name||'')}</td><td class="n">${d?fmt(d):''}</td><td class="n">${c?fmt(c):''}</td></tr>`).join('')}</tbody><tfoot><tr class="tot"><td>${cpwT('Total','الإجمالي')}</td><td class="n">${fmt(amt)}</td><td class="n">${fmt(amt)}</td></tr></tfoot></table>`;
}
function cpwSummaryHtml(){
  const amt=cpwAmt(),used=cpwUsed(),adv=r2(amt-used),docs=cpwDocs(),open=r2(docs.reduce((s,d)=>s+d.out,0)),n=docs.filter(d=>cpw.picks[d.id]>0).length,old=cpw.partnerId?partnerAdvanceAvailable(cpw.kind,cpw.partnerId):0;
  const row=(l,v,c='')=>`<div class="${c}"><span>${l}</span><b><bdi>${v}</bdi></b></div>`;
  return row(cpwL('amount'),avMoney(amt),'big')+row(`${cpwL('paidTo')} <i>${n}</i>`,avMoney(used))+row(adv<-0.005?cpwT('Allocated too much','تخصيص زائد'):cpwL('adv'),avMoney(Math.abs(adv)),adv<-0.005?'bad':adv>0.004?'adv':'')
    +(cpw.partnerId?`<hr>${row(cpwT('Unpaid before','غير المسدد قبل'),avMoney(open))}${row(cpwT('Unpaid after','غير المسدد بعد'),avMoney(r2(open-used)))}${old>0.005?row(cpwT('Earlier advance available','دفعة مقدمة سابقة متاحة'),avMoney(old)):''}`:'');
}
const cpwVatNote=()=>cpw.kind==='in'&&cpwAmt()-cpwUsed()>0.004?cpwT('Advance tax invoice needed: issue it for the advance part of this receipt.','تلزم فاتورة ضريبية للدفعة المقدمة: أصدرها لجزء الدفعة المقدمة من هذا القبض.'):'';
/* Only the parts that depend on the typing are redrawn, so the cursor never jumps. */
function cpwRefresh(keepRow=''){
  const root=document.getElementById('cpw');if(!root||!cpw)return;
  const live=cpw.tab==='alloc'&&keepRow&&root.querySelector(`[data-cpw="${CSS.escape(keepRow)}"]`);
  if(live){
    const d=cpwDocs().find(x=>x.id===keepRow),v=Number(cpw.picks[keepRow])||0;
    root.querySelector('[data-how]').innerHTML=cpwHow();live.classList.toggle('on',v>0);live.querySelector('[type=checkbox]').checked=v>0;live.querySelector('[data-left]').textContent=fmt(r2(Math.max(0,d.out-v)));
  }else root.querySelector('.od-tab-body').innerHTML=cpw.tab==='alloc'?cpwAllocHtml():cpwJournalHtml();
  root.querySelector('.cpw-sum').innerHTML=cpwSummaryHtml();
  root.querySelector('.cpw-note').innerHTML=cpwVatNote();
  root.querySelector('#cpwBank').innerHTML=cpwBank(cpw.journal);
  root.querySelector('#cpwAdvance').innerHTML=cpw.partnerId?payAdvanceBlock(cpw.kind,cpw.partnerId):'';
  for(const el of root.querySelectorAll('[data-e]')){const m=cpw.err[el.dataset.e]||'';el.textContent=m;el.closest('.cpw-f')?.classList.toggle('bad',!!m);}
  root.querySelector('.cpw-alert').textContent=cpw.err.form||cpwProblems().form||'';
}
function cpwTab(t){cpw.tab=t;for(const b of document.querySelectorAll('#cpw .od-tabs button')){const on=b.dataset.t===t;b.classList.toggle('on',on);b.setAttribute('aria-selected',on);}cpwRefresh();}
function cpwView(){
  const k=cpwK(),isDraft=!!cpw.draftId,c=k.list().find(x=>x.id===cpw.partnerId),title=isDraft?avT('Draft','مسودة')+(cpw.keepNo?' · '+cpw.keepNo:''):avT('New payment','دفعة جديدة');
  const f=(key,id,label,html,req)=>`<div class="cpw-f ${cpw.err[key]?'bad':''}"><label for="${id}">${cpwT(...label)}${req?' <em>*</em>':''}</label><div>${html}<small data-e="${key}" role="alert">${esc(cpw.err[key]||'')}</small></div></div>`;
  const view=k.view,listName=cpw.kind==='in'?['Customer payments','مدفوعات العملاء']:['Vendor payments','مدفوعات الموردين'];
  return `<div id="cpw"><div class="od-head od-crumb"><button type="button" class="ghost" onclick="avGuard(()=>cpwClose())">${cpwT(...listName)}</button><span>/</span><b>${esc(title)}</b></div>
  <div class="od-actions"><div class="od-btns"><button type="button" onclick="cpwConfirm()">${cpwT('Confirm','تأكيد')}</button><button type="button" class="ghost" onclick="cpwSaveDraft()">${cpwT('Save draft','حفظ كمسودة')}</button><button type="button" class="ghost" onclick="${isDraft?'cpwDelete()':'cpwClose()'}">${isDraft?cpwT('Delete draft','حذف المسودة'):cpwT('Discard','تجاهل')}</button></div>
    <ol class="od-steps"><li class="cur">${cpwT('Draft','مسودة')}</li><li>${cpwT('In process','قيد التنفيذ')}</li><li>${cpwT('Paid','مدفوعة')}</li></ol></div>
  <p class="cpw-alert" role="alert">${esc(cpw.err.form||'')}</p>
  <div class="od-sheet" data-av="${view}"><div class="card od-form"><div class="od-title"><h1>${esc(title)}</h1></div>
    <div class="cpw-grid"><div>
      <div class="cpw-f"><label>${cpwT('Payment type','نوع الدفعة')}</label><div class="cpw-radio">${['out','in'].map(x=>`<label><input type="radio" name="cpwKind" value="${x}" ${cpw.kind===x?'checked':''} ${isDraft?'disabled':''} onchange="cpwSwitch('${x}')"> ${cpwT(...PW[x].type)}</label>`).join('')}</div></div>
      ${f('partnerId','cpwParty',k.party,`<input id="cpwParty" list="cpwParties" autocomplete="off" placeholder="${cpwT('Type a name to search','اكتب الاسم للبحث')}" value="${esc(c?cpwLabel(c):'')}" oninput="cpwPickParty(this.value)"><datalist id="cpwParties">${k.list().map(x=>`<option value="${esc(cpwLabel(x))}">`).join('')}</datalist>`,1)}
      ${f('amount','cpwAmount',['Amount','المبلغ'],`<span class="cpw-money"><input id="cpwAmount" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(cpw.amount)}" oninput="cpwSet('amount',this.value)"><i>${cpwT('SAR','ر.س')}</i></span>`,1)}
      ${f('date','cpwDate',['Date','التاريخ'],`<input id="cpwDate" type="date" value="${esc(cpw.date)}" onchange="cpwSet('date',this.value)">`,1)}
      ${f('memo','cpwMemo',['Memo','البيان'],`<input id="cpwMemo" value="${esc(cpw.memo)}" placeholder="${cpwT('Bank transfer or cheque no.','رقم التحويل أو الشيك')}" oninput="cpwSet('memo',this.value)">`)}
    </div><div>
      ${f('journal','cpwJournal',['Journal','الدفتر'],`<select id="cpwJournal" onchange="cpwSet('journal',this.value)">${bankJournals().map(j=>`<option value="${esc(j.code)}" ${j.code===cpw.journal?'selected':''}>${esc(j.name)}</option>`).join('')}</select>`,1)}
      ${f('method','cpwMethod',['Payment method','طريقة الدفع'],`<select id="cpwMethod" onchange="cpwSet('method',this.value)">${PW_METHODS.map(([e,a])=>`<option value="${e}" ${e===cpw.method?'selected':''}>${cpwT(e,a)}</option>`).join('')}</select>`)}
      <div class="cpw-f"><label>${cpwT('Company bank account','حساب الشركة البنكي')}</label><div class="cpw-ro" id="cpwBank">${cpwBank(cpw.journal)}</div></div>
      ${cpw.kind==='out'?f('requestNo','cpwRequest',['Payment request','طلب السداد'],`<input id="cpwRequest" list="cpwRequests" autocomplete="off" maxlength="40" placeholder="PRF-${esc(today().slice(0,4))}-000001" value="${esc(cpw.requestNo)}" oninput="cpwSet('requestNo',this.value)"><datalist id="cpwRequests">${cpwRequestOptions()}</datalist>`):''}
      ${cpw.keepNo!==undefined?f('keepNo','cpwNo',['Number','الرقم'],`<input id="cpwNo" value="${esc(cpw.keepNo)}" oninput="cpwSet('keepNo',this.value)">`):''}
    </div></div>
    <div class="od-tabs" role="tablist">${[['alloc',...k.docs],['journal','Journal items','قيود اليومية']].map(([t,e,a])=>`<button type="button" role="tab" data-t="${t}" aria-selected="${t===cpw.tab}" class="${t===cpw.tab?'on':''}" onclick="cpwTab('${t}')">${cpwT(e,a)}</button>`).join('')}</div>
    <div class="od-tab-body">${cpw.tab==='alloc'?cpwAllocHtml():cpwJournalHtml()}</div>
  </div><aside class="od-chatter cpw-side"><h3>${cpwT('Payment summary','ملخص الدفعة')}</h3><div class="cpw-sum">${cpwSummaryHtml()}</div><p class="cpw-note">${cpwVatNote()}</p>
    <div class="cpw-slip"><label>📎 ${cpwL('slip')}<input type="file" id="cpwFile" accept="${esc(typeof ivuAccept==='function'?ivuAccept():'application/pdf,image/png,image/jpeg')}" onchange="cpw.file=this.files[0]||null;cpwDirty()"></label>${cpw.file?`<div>${esc(cpw.file.name)}</div>`:''}</div></aside></div>
  <div id="cpwAdvance">${cpw.partnerId?payAdvanceBlock(cpw.kind,cpw.partnerId):''}</div></div>`;
}
/* The window takes the place of the old form wherever a new payment or a draft is opened. */
for(const kind of ['in','out']){
  const view=PW[kind].view,base=VIEWS[view];
  VIEWS[view]=function(){
    const s=avState(view);
    if(erpModuleWrite('accounting')){
      if(String(s.open).startsWith('d:')){(ui.payDraftEdit=ui.payDraftEdit||{})[kind]=s.open.slice(2);s.open='';s.creating=true;}
      if(s.creating||ui.newOpen?.['pay'+kind]){
        s.creating=true;ui.newOpen['pay'+kind]=false;s.open='';
        const id=ui.payDraftEdit?.[kind]||'',d=id?payDrafts().find(x=>x.id===id):null;
        if(!cpw||cpw.kind!==kind||(d&&cpw.draftId!==d.id))cpwStart(kind,d,ui.payPartner?.[kind]||'');
        return cpwView();
      }
    }
    if(cpw?.kind===kind){cpw=null;}
    return base();
  };
}

/* Going to another screen with nothing unsaved closes the window; with unsaved changes the ERP asks first. */
if(typeof go==='function'){const pwGo=go;go=function(v,w){if(cpw&&v!==PW[cpw.kind].view&&!avDirty)cpwClear(cpw.kind);return pwGo(v,w);};}

/* ---- the confirmed payment: advance tax invoice, notes and attached files ---- */
const pwNeedsAdvanceInvoice=p=>p.kind==='in'&&(p.advance||0)>0.004&&!p.advanceInvoiceNo;
function pwAdvanceField(p){
  if(p.advanceInvoiceNo)return esc(p.advanceInvoiceNo);
  return `<span class="so-pill so-warn">${esc(avT('Advance tax invoice needed','تلزم فاتورة ضريبية للدفعة المقدمة'))}</span>${erpModuleWrite('accounting')?` <input id="pwAdvNo" maxlength="60" placeholder="${esc(avT('Its invoice number','رقم فاتورتها'))}"> <button type="button" class="ghost" onclick="pwAdvanceSave('${esc(p.id)}')">${esc(avT('Save number','حفظ الرقم'))}</button>`:''}`;
}
function pwAdvanceSave(id){
  const p=(S.payments||[]).find(x=>x.id===id),no=String(document.getElementById('pwAdvNo')?.value||'').trim();
  if(!p)return;if(!no)return toast(avT('Enter the invoice number','أدخل رقم الفاتورة'),true);
  atomicRun(()=>{p.advanceInvoiceNo=no;auditLog('advance invoice recorded',p.no,no);});save();render();toast(avT('Saved','حُفظ'));
}
function pwNotes(r){
  const p=r.rec,box=erpModuleWrite('accounting')?`<textarea id="pwNote" rows="2" aria-label="${esc(avT('Internal note','ملاحظة داخلية'))}" placeholder="${esc(avT('Log an internal note…','سجّل ملاحظة داخلية…'))}"></textarea><button type="button" class="ghost" onclick="pwNoteSave('${esc(p.id)}')">${esc(avT('Log note','تسجيل ملاحظة'))}</button>`:'';
  return avLog(r).replace('<ol class="od-log">',()=>box+'<ol class="od-log">');
}
function pwNoteSave(id){
  const p=(S.payments||[]).find(x=>x.id===id),text=String(document.getElementById('pwNote')?.value||'').trim();
  if(!p||!text)return;
  atomicRun(()=>{(p.notes=p.notes||[]).push({at:new Date().toISOString(),by:avUser(),text});});save();render();
}
function pwFiles(p){
  const list=(S.payAttachments||[]).filter(a=>a.payId===p.id),w=erpModuleWrite('accounting');
  return `<ul class="cpw-files">${list.map(a=>`<li><bdi>${esc(a.name)}</bdi> <button type="button" class="ghost" onclick="previewWorkspaceFile('payAttachments','${esc(a.id)}')">${esc(avT('Open','فتح'))}</button> <button type="button" class="ghost" onclick="downloadWorkspaceFile('payAttachments','${esc(a.id)}')">${esc(avT('Download','تنزيل'))}</button>${w?` <button type="button" class="ghost" onclick="removeWorkspaceFile('payAttachments','${esc(a.id)}')">${esc(avT('Remove','إزالة'))}</button>`:''}</li>`).join('')||`<li class="muted">${esc(avT('No files attached yet.','لا توجد ملفات مرفقة بعد.'))}</li>`}</ul>
  ${w?`<label>${esc(avT('Attach a file','إرفاق ملف'))} <input type="file" accept="${esc(typeof ivuAccept==='function'?ivuAccept():'application/pdf,image/png,image/jpeg')}" onchange="pwAttach('${esc(p.id)}',this.files[0]);this.value=''"></label>`:''}${typeof ivuBox==='function'?ivuBox(p.id,''):''}`;
}
workspaceFileRules.payAttachments={module:'accounting',parents:()=>[...(S.payments||[]),...(S.paymentDrafts||[])],prefix:'pyat',link:'payId'};
