/* Accounting list and open views per the Developer Handover, Part B sections 14 to 22.
   Customer invoices, credit notes, customer and vendor payments, vendor bills and journal entries:
   the list shows only the list (search and a status filter, no buttons on rows); a row opens the
   document with its action bar, status steps, tabs and log. Printable documents, numbering, posting,
   tax documents and payments are the existing ERP functions (section 18: no redesign of documents).
   Shared pieces: the Send panel (by Email and by Post, section 20) and the Pay panel (21.4). */
const avT=(en,ar)=>ERPText.language==='ar'?ar:en;
const avUi={};
const avState=k=>avUi[k]||(avUi[k]={open:'',q:'',st:'',page:0,tab:''});
const AV_PAGE=80;
const avNum=x=>Number(x)||0;
const avMoney=n=>fmt(n)+' '+avT('SAR','ر.س');
const avUser=()=>window.ERPCloud?.state?.user?.name||window.ERPCloud?.state?.user?.username||'';
const avJe=id=>(S.journal||[]).find(j=>j.id===id)||(S.jeDrafts||[]).find(j=>j.id===id);
const avPartner=(kind,id)=>(kind==='in'?S.customers:S.suppliers).find(x=>x.id===id)||{};
// A read-only rendering scope: today's live S is authoritative. Never keep calculated
// balances or partner indexes across renders, a save, reload, permissions change or logout.
let avRead=null;
function avReadScope(fn){
  if(avRead)return fn();
  avRead={balances:new Map(),indexes:new Map()};
  try{return fn();}finally{avRead=null;}
}
function avLookup(key,id){
  const records=S[key]||[];
  if(!avRead)return records.find(x=>x.id===id);
  let index=avRead.indexes.get(key);
  if(!index){index=new Map();for(const row of records)if(!index.has(row.id))index.set(row.id,row);avRead.indexes.set(key,index);}
  return index.get(id);
}
function avInvoiceBalance(inv){
  if(!avRead)return invCalc(inv);
  const cache=avRead.balances;
  if(!cache.has(inv))cache.set(inv,invCalc(inv));
  return cache.get(inv);
}
const avCustomerName=r=>avLookup('customers',r.rec.customerId||avLookup('salesOrders',r.rec.soId)?.customerId)?.name||'';
function avJournalPartner(e){
  const l=e.lines.find(x=>x.partner);
  return l?(avLookup('customers',l.partner)||avLookup('suppliers',l.partner))?.name||'':'';
}

const avPill=(st)=>!st[0]?'':`<span class="so-pill so-${st[2]}">● ${esc(avT(st[0],st[1]))}</span>`;
const AV_OVERDUE=['Overdue','متأخرة','bad'],AV_PAID=['Paid','مدفوعة','ok'],AV_PART=['Partly paid','مدفوعة جزئياً','warn'],AV_POSTED=['Posted','مرحّلة','grey'],AV_DRAFT=['Draft','مسودة','grey'],AV_REVIEW=['Waiting approval','بانتظار الاعتماد','warn'];

/* ---- generic list and open view ---- */
// The list's search and filters; previous and next in an open record move through the same results.
// s.st is a status set by a dashboard link; s.q words set by other screens.
function avFiltered(k,cfg){
  const s=avState(k),all=cfg.rows(),spec=lsAvSpec(k,cfg,all),f=lsState(k).f;
  if(s.st){const hit=all.find(r=>cfg.status(r)[0]===s.st),label=hit?avT(...cfg.status(hit).slice(0,2)):avT(s.st,s.st);f.values.status=[label];s.st='';}
  if(s.q){f.q=s.q;s.q='';}
  return {all,spec,rows:all.filter(r=>(!cfg.filterFn||cfg.filterFn(r,s))&&lsMatch(f,spec,r))};
}
// Record views (contracts, customers, fleet …) pass their own short list with no columns: nothing to search there.
function avRows(k,cfg=AV[k]){return avReadScope(()=>cfg.cols?avFiltered(k,cfg).rows:cfg.rows());}
function avList(k,cfg,top=''){return avReadScope(()=>avListHtml(k,cfg,top));}
function avListHtml(k,cfg,top=''){
  const s=avState(k);
  const {all,spec,rows}=avFiltered(k,cfg),grouped=lsActiveGroups(lsState(k).f,spec).length>0;
  // Filtering starts again at the first page.
  const sig=JSON.stringify(lsState(k).f);if(s.sig!==undefined&&s.sig!==sig)s.page=0;s.sig=sig;
  const pages=grouped?1:Math.max(1,Math.ceil(rows.length/AV_PAGE));s.page=Math.max(0,Math.min(s.page,pages-1));
  const slice=grouped?rows:rows.slice(s.page*AV_PAGE,(s.page+1)*AV_PAGE),from=rows.length?s.page*AV_PAGE+1:0,to=s.page*AV_PAGE+slice.length;
  const line=r=>`<tr class="so-row${cfg.dim?.(r)?' av-dim':''}" tabindex="0" data-av="${esc(r.id)}" onclick="avOpen('${k}','${esc(r.id)}')" onkeydown="if(event.key==='Enter')avOpen('${k}','${esc(r.id)}')">${cfg.cols.map(c=>`<td class="${c[3]||''}">${c[2](r)}</td>`).join('')}<td>${avPill(cfg.status(r))}</td></tr>`;
  const body=(grouped?lsTree(k,spec,rows).map(x=>x.head!==undefined?lsHeadRow(k,x,cfg.cols.length+1):line(x.record)).join(''):slice.map(line).join(''))||`<tr><td colspan="${cfg.cols.length+1}" class="muted">${esc(all.length?lsT('Nothing matches this search','لا توجد نتائج لهذا البحث'):avT(cfg.empty[0],cfg.empty[1]))}</td></tr>`;
  return `<div class="od-head">${cfg.newBtn?cfg.newBtn():''}<h2>${esc(avT(cfg.title[0],cfg.title[1]))}</h2>
    ${(spec.plain=!!cfg.plainSearch,'')}${lsBar(k,spec,all,typing=>typing?soListRefresh():render())}${cfg.filters?cfg.filters(s):''}
    <span class="od-pager"><bdi>${from}-${to} / ${rows.length}</bdi><button type="button" class="ghost" ${s.page<=0?'disabled':''} onclick="avState('${k}').page--;render()" aria-label="${esc(avT('Previous','السابق'))}">‹</button><button type="button" class="ghost" ${s.page+1>=pages?'disabled':''} onclick="avState('${k}').page++;render()" aria-label="${esc(avT('Next','التالي'))}">›</button></span></div>
  ${cfg.toolbar?`<div class="av-toolbar">${cfg.toolbar(rows)}</div>`:''}${top}${cfg.summary?cfg.summary(rows):''}
  <div class="card od-card"><table class="od-table" data-av-list="${k}"><thead><tr>${cfg.cols.map(c=>`<th class="${c[3]||''}">${esc(avT(c[0],c[1]))}</th>`).join('')}<th>${esc(avT('Status','الحالة'))}</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
// Unsaved edits in an open record: moving away asks Save, Discard or Stay (inside the same window).
let avDirty=null;
function avGuard(go){
  if(!avDirty)return go();
  const d=avDirty;
  avPanel('avGuard',`<div><h3>${esc(avT('Unsaved changes','تعديلات غير محفوظة'))}</h3><p class="muted">${esc(avT('Save the changes before leaving this record?','هل تحفظ التعديلات قبل مغادرة هذا السجل؟'))}</p>
    <div class="actions"><button type="button" data-g="save">${esc(avT('Save','حفظ'))}</button><button type="button" class="ghost" data-g="discard">${esc(avT('Discard','تجاهل'))}</button><button type="button" class="ghost" data-g="stay">${esc(avT('Stay','البقاء'))}</button></div></div>`);
  const el=document.getElementById('avGuard');
  el.onclick=async e=>{const g=e.target.closest('[data-g]')?.dataset.g;if(!g)return;el.remove();
    if(g==='stay')return;
    if(g==='save'){if(await d.save()===false)return;}else d.discard?.();
    avDirty=null;go();};
}
function avOpen(k,id){avGuard(()=>{if(typeof ivfReset==='function')ivfReset();const s=avState(k);if(!s.open){s.scroll=window.scrollY||0;}s.open=id;s.focus=id;s.tab='';render();window.scrollTo?.(0,0);});}
// Back to the list where the user left it: same search, filters, page, scroll position and focused row.
// The position is applied after drawing, and again if the screen is redrawn in the next moment.
let avReturn=null;
function avApplyReturn(){
  if(!avReturn)return;if(Date.now()>avReturn.until){avReturn=null;return;}
  const row=document.querySelector(`#app [data-av="${CSS.escape(avReturn.id||'')}"]`);if(!row)return;
  if(!avReturn.scrolled){window.scrollTo?.(0,avReturn.scroll||0);avReturn.scrolled=true;}
  if(document.activeElement!==row&&(!document.activeElement||document.activeElement===document.body||!document.getElementById('app')?.contains(document.activeElement)))row.focus({preventScroll:true});
}
function avBack(k){avGuard(()=>{const s=avState(k);s.open='';avReturn={id:s.focus,scroll:s.scroll||0,until:Date.now()+1500};render();avApplyReturn();setTimeout(avApplyReturn,60);});}
function avStep(k,dir){const ids=avState(k).recordIds||avRows(k).map(r=>r.id),i=ids.indexOf(avState(k).open);if(i<0)return;avOpen(k,ids[(i+dir+ids.length)%ids.length]);}
function avRelated(k,d){
  // Links to the documents around this one (owner's register links), opened in these same views.
  if(typeof regLink!=='function'||!d)return '';
  const out=[],pays=t=>typeof registerAllocations==='function'?registerAllocations(t):[...(t.allocations||[]),...(t.links||[])];
  if(d.soId&&canView('so'))out.push(`<button type="button" class="reg-link" onclick="go('so','sales');soOpen('${esc(d.soId)}')">${esc((S.salesOrders||[]).find(s=>s.id===d.soId)?.no||d.soNo||d.soId)}</button>`);
  if(d.poId)out.push(regLink('po',(S.purchaseOrders||[]).find(o=>o.id===d.poId)));
  if(k==='payin'||k==='payout')for(const a of pays(d)){const t=k==='payin'?'inv':'bill';out.push(regLink(t,(t==='inv'?S.invoices:S.bills).find(b=>b.id===a.docId)));}
  if(k==='inv'||k==='bill')for(const p of S.payments||[])if(p.kind===(k==='inv'?'in':'out')&&pays(p).some(a=>a.docId===d.id))out.push(regLink(p.kind==='in'?'payin':'payout',p));
  if(k==='inv')for(const n of S.creditNotes||[])if(n.origIrn===d.no||n.id===d.creditedBy)out.push(regLink('cn',n));
  if(k==='cnl'){const inv=(S.invoices||[]).find(i=>i.no===d.origIrn);if(inv)out.push(regLink('inv',inv));}
  const list=[...new Set(out.filter(Boolean))];
  return list.length?`<div class="av-related"><small>${esc(avT('Related documents','المستندات المرتبطة'))}</small> ${list.join(' ')}</div>`:'';
}
function avSheet(k,cfg,r,{title,steps,current,actions,fields,tabs,ribbon='',side='',below=false}){
  const s=avState(k);let ids=avRows(k,cfg).map(x=>x.id);if(!ids.includes(r.id))ids=cfg.rows().map(x=>x.id);const pos=ids.indexOf(r.id)+1;
  const own=typeof actPanel==='function'&&cfg.section&&r.kind!=='draft'?actPanel(cfg.section,r.rec?.id||r.id):avLog(r);
  // A document shown beside the record moves the messages and history below it (update file, 24 Dec 2026).
  const sideHtml=side||own,belowHtml=side&&below?`<div class="av-below">${own}</div>`:'';
  const tab=tabs.find(t=>t[0]===s.tab)||tabs[0];
  return `<div class="od-head od-crumb"><button type="button" class="ghost" onclick="avBack('${k}')">${esc(avT(cfg.title[0],cfg.title[1]))}</button><span>/</span><b>${esc(title)}</b>
    <span class="od-pager"><bdi>${pos} / ${ids.length}</bdi><button type="button" class="ghost" onclick="avStep('${k}',-1)" aria-label="${esc(avT('Previous','السابق'))}">‹</button><button type="button" class="ghost" onclick="avStep('${k}',1)" aria-label="${esc(avT('Next','التالي'))}">›</button></span></div>
  <div class="od-actions"><div class="od-btns">${actions.filter(Boolean).join('')}</div><button type="button" class="ghost av-more" aria-expanded="false" onclick="const a=this.closest('.od-actions');a.classList.toggle('more-open');this.setAttribute('aria-expanded',a.classList.contains('more-open'))">${esc(avT('More','المزيد'))} ▾</button>
    <ol class="od-steps">${steps.map((st,i)=>`<li class="${i<current?'done':''} ${i===current?'cur':''}">${esc(avT(st[0],st[1]))}</li>`).join('')}</ol></div>
  <div class="av-mtabs" role="tablist"><button type="button" role="tab" aria-selected="true" onclick="this.closest('#app').querySelector('.od-sheet').classList.remove('show-log');this.nextElementSibling.setAttribute('aria-selected','false');this.setAttribute('aria-selected','true')">${esc(avT('Details','التفاصيل'))}</button><button type="button" role="tab" aria-selected="false" onclick="this.closest('#app').querySelector('.od-sheet').classList.add('show-log');this.previousElementSibling.setAttribute('aria-selected','false');this.setAttribute('aria-selected','true')">${esc(avT('Log','السجل'))} <span class="so-dd-n" data-act-count>…</span></button></div>
  <div class="od-sheet"><div class="card od-form av-form">${ribbon?`<div class="av-ribbon">${esc(ribbon)}</div>`:''}
    <div class="od-title"><h1>${esc(title)}</h1><div>${avPill(cfg.status(r))}</div></div>
    ${r.kind==='draft'?'':avRelated(k,r.rec)}${r.kind!=='draft'&&k==='sts'&&typeof dfBar==='function'?dfBar('sts',r.rec):''}
    <div class="od-grid">${fields.map(([en,ar,v,sub])=>`<div><label>${esc(avT(en,ar))}</label><b>${v}</b>${sub?`<small>${sub}</small>`:''}</div>`).join('')}</div>
    <div class="od-tabs" role="tablist">${tabs.map(t=>`<button type="button" role="tab" aria-selected="${t===tab}" class="${t===tab?'on':''}" onclick="avState('${k}').tab='${t[0]}';render()">${esc(avT(t[1],t[2]))}</button>`).join('')}</div>
    <div class="od-tab-body" data-av-tab="${tab[0]}">${tab[3]()}</div>
  </div>${sideHtml}</div>${belowHtml}`;
}
function avLog(rec){
  const items=[...(rec.sentLog||[]).map(x=>({at:x.at,by:x.by,text:avT('Sent','أُرسل')+' '+x.methods.map(m=>avT(m==='email'?'by email to '+(x.to||''):'by post',m==='email'?'بالبريد الإلكتروني إلى '+(x.to||''):'بالبريد العادي')).join(avT(' and ',' و'))})),
    ...(rec.notes||[]).map(n=>({...n,text:'📝 '+n.text})),
    ...(S.audit||[]).filter(a=>a&&(a.ref===rec.no||a.ref===rec.id)).map(a=>({at:a.at,by:a.by||'',text:[ERPText.text(a.action||''),a.detail||''].filter(Boolean).join(' · ')}))].sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  return `<aside class="od-chatter"><div class="od-chatter-tabs"><span class="on">${esc(avT('Log','السجل'))}</span></div><ol class="od-log">${items.map(x=>`<li><span class="so-avatar">${esc(soInitials(x.by))}</span><div><b>${esc(x.by||'—')}</b> <small>${esc(String(x.at||'').replace('T',' ').slice(0,16))}</small><div>${esc(x.text)}</div></div></li>`).join('')||`<li class="muted">${esc(avT('No activity yet','لا يوجد نشاط بعد'))}</li>`}</ol></aside>`;
}
function avTradeJournal(doc,due,buy){
 const ids=[doc.jeId,doc.cogsJeId].filter(Boolean),entries=ids.map(id=>S.journal.find(j=>j.id===id));
 if(!entries.length||entries.some(e=>!e))return avJournalTab(ids);
 const t=(en,ar)=>esc(avT(en,ar)),sumSide=(e,k)=>r2(e.lines.reduce((s,l)=>s+avNum(l[k]),0));
 let debit=0,credit=0,balanced=true;
 const body=entries.map(e=>{
  const dr=sumSide(e,'debit'),cr=sumSide(e,'credit');
  debit=r2(debit+dr);credit=r2(credit+cr);balanced=balanced&&dr===cr&&dr>0;
  return e.lines.map(l=>`<tr><td>${esc(l.account)} · ${esc(acc(l.account)?.name||'')}<small style="display:block">${esc(e.id)} · ${esc(e.date)}</small></td><td class="n">${l.debit?fmt(l.debit):''}</td><td class="n">${l.credit?fmt(l.credit):''}</td></tr>`).join('');
 }).join('');
 const lines=avInvLines(doc),net=r2(lines.reduce((n,l)=>n+l.net,0));
 let info='';
 if(buy&&lines.some(l=>l.physicalReceipt))info='<p class="trade-notice">'+t('Materials received into inventory. This bill records their value without another receipt.','تم استلام المواد في المخزون. تثبت الفاتورة قيمتها دون تكرار الاستلام.')+'</p>';
 let html=info+`<div class="record-scroll"><table class="od-table"><thead><tr><th>${t('Account','الحساب')}</th><th class="n">${t('Debit (SAR)','مدين (ر.س)')}</th><th class="n">${t('Credit (SAR)','دائن (ر.س)')}</th></tr></thead><tbody>${body}</tbody><tfoot><tr><th>${t('Totals','الإجمالي')}</th><th class="n">${fmt(debit)}</th><th class="n">${fmt(credit)}</th></tr></tfoot></table></div>
 <p class="trade-notice ${balanced?'balanced':'invalid'}">${balanced?t('Debits equal credits','القيود متوازنة'):t('Check journal entries','تحقق من توازن القيود')}</p>`;
 if(!buy){
  const rows=[];
  for(const f of doc.fulfillment||[])if(f.stockDocId){
   const d=S.stockDocs.find(x=>x.id===f.stockDocId),l=d?.lines.find(x=>x.lineId===f.lineId);
   if(l)rows.push({id:l.itemId,ref:d.no,name:l.itemName,unit:l.unit,qty:q4(l.qty*f.qty/l.orderQty),cost:f.stockCost});
  }
  for(const id of doc.stockMoveIds||[]){
   const m=S.stockMoves.find(x=>x.id===id);if(!m||m.qty>=0)continue;
   const it=itemById(m.itemId);
   rows.push({id:m.itemId,ref:m.ref,name:it?.name,unit:it?.unit,qty:-m.qty,cost:-m.value});
  }
  if(rows.length){
   const cost=r2(rows.reduce((s,r)=>s+r.cost,0)),profit=r2(net-cost);
   html+='<h4>'+t('Stock movement','حركة المخزون')+'</h4>'+recordTable([['Item','الصنف'],['Reference','المرجع'],['Description','الوصف'],['Quantity out','الكمية المصروفة'],['Unit cost (SAR)','تكلفة الوحدة'],['Value (SAR)','القيمة']],rows.map(r=>[itemById(r.id)?.code||r.id,r.ref,r.name,r.qty+' '+(r.unit||''),r.qty?fmt(r.cost/r.qty):'—',fmt(r.cost)]));
   const full=lines.every(l=>rows.some(r=>r.id===l.itemId))&&cost===(entries[1]?sumSide(entries[1],'debit'):0);
   if(full)html+='<div class="trade-summary">'+[[t('Sales excl. VAT','المبيعات قبل الضريبة'),avMoney(net)],[t('Cost of sales','تكلفة المبيعات'),avMoney(cost)],[t('Gross profit','مجمل الربح'),avMoney(profit)],[t('Margin','هامش الربح'),net?(100*profit/net).toFixed(1)+'%':'—']].map(([k,v])=>'<div>'+k+'<strong><bdi>'+esc(v)+'</bdi></strong></div>').join('')+'</div>';
  }
 }
 return html+avTotals([['Untaxed amount','المبلغ قبل الضريبة',net],['VAT','الضريبة',r2(doc.total-net)],['Total','الإجمالي',doc.total,'g'],['Amount due','المبلغ المستحق',due]]);
}
function avJournalTab(ids){
  const entries=ids.map(avJe).filter(Boolean);
  if(!entries.length)return `<p class="muted">${esc(avT('No journal entry yet. The entry is created when the document is posted.','لا يوجد قيد بعد. يُنشأ القيد عند ترحيل المستند.'))}</p>`;
  return entries.map(e=>{const dr=r2(e.lines.reduce((s,l)=>s+avNum(l.debit),0)),cr=r2(e.lines.reduce((s,l)=>s+avNum(l.credit),0));
    return `<h4>${esc(e.id)} · ${esc(e.date||'')}</h4><table class="od-table"><thead><tr><th>${esc(avT('Account','الحساب'))}</th><th>${esc(avT('Partner','الطرف'))}</th><th>${esc(avT('Label','البيان'))}</th><th class="n">${esc(avT('Debit','مدين'))}</th><th class="n">${esc(avT('Credit','دائن'))}</th></tr></thead><tbody>${e.lines.map(l=>`<tr><td>${esc(l.account)} · ${esc(acc(l.account)?.name||'')}</td><td>${esc(typeof jePartnerName==='function'?jePartnerName({lines:[l]}):'')}</td><td>${esc(l.desc||e.memo||'')}</td><td class="n">${l.debit?fmt(l.debit):''}</td><td class="n">${l.credit?fmt(l.credit):''}</td></tr>`).join('')}</tbody><tfoot><tr class="tot"><td colspan="3">${Math.abs(dr-cr)<0.005?`<span class="so-pill so-ok">${esc(avT('Balanced','متوازن'))}</span>`:`<span class="so-pill so-bad">${esc(avT('Not balanced','غير متوازن'))}</span>`}</td><td class="n">${fmt(dr)}</td><td class="n">${fmt(cr)}</td></tr></tfoot></table>`;}).join('');
}
const avKv=rows=>`<table class="od-table so-kv">${rows.filter(Boolean).map(([en,ar,v])=>`<tr><td class="muted">${esc(avT(en,ar))}</td><td>${v}</td></tr>`).join('')}</table>`;
const avBtn=(label,js,primary=false,title='')=>`<button type="button" class="${primary==='accent'?'av-accent':primary?'':'ghost'}" onclick="${js}"${title?` title="${esc(title)}"`:''}>${esc(label)}</button>`;
const avOff=(label,why)=>`<button type="button" class="ghost" disabled title="${esc(why)}">${esc(label)}</button>`;
const avNotYet=avT('Not available yet in this ERP','غير متاح بعد في هذا النظام');

/* ---- Send panel (section 20): by Email and by Post ---- */
const AV_SEND={inv:{list:()=>S.invoices,label:['Invoice','فاتورة'],party:r=>custById(r.customerId),doc:(r,p)=>printDoc(r.id,'inv',p),email:'inv'},
  cn:{list:()=>S.creditNotes,label:['Credit note','إشعار دائن'],party:r=>custById(r.customerId),doc:(r,p)=>printDoc(r.id,'cn',p),email:'cn'},
  bill:{list:()=>S.bills,label:['Vendor bill','فاتورة مورد'],party:r=>(S.suppliers||[]).find(x=>x.id===r.supplierId),doc:(r,p)=>printBill(r.id,p),email:'bill'},
  pay:{list:()=>S.payments||[],label:['Payment receipt','سند'],party:r=>avPartner(r.kind,r.partnerId),doc:(r,p)=>vcPrint(r.id,p)}};
let avSendCtx=null;
const AV_SEND_SECTION={inv:'invoices',cn:'creditNotes',bill:'bills',pay:'payments'};
function avCaptureDoc(fn){let html='';const keep=window.showErpDocument;window.showErpDocument=h=>{html=h;};try{fn();}finally{window.showErpDocument=keep;}return html;}
function avPanel(id,html){
  // Pay and Send open as a panel at the top of the document, under the action bar (package sections 18 and 20).
  for(const old of document.querySelectorAll('#app .av-panel'))old.remove();
  const el=document.createElement('section');el.className='card av-panel';el.id=id;el.innerHTML=html;
  const anchor=document.querySelector('#app .od-actions');if(anchor)anchor.after(el);else document.querySelector('#app')?.prepend(el);
  el.querySelector('input:not([type=checkbox]),select')?.focus();
  return el;
}
function avSend(kind,id){
  const spec=AV_SEND[kind],r=spec.list().find(x=>x.id===id);if(!r)return;
  if(r.localFiscalTestOnly)return toast(avT('Fiscal test documents cannot be delivered.','لا يمكن تسليم مستندات الاختبار المالي.'),true);
  const party=spec.party(r)||{},co=S.company||{};
  avSendCtx={kind,id};
  const dlg=avPanel('avSendDlg',`<form novalidate onsubmit="return avSendGo(event)"><h3>${esc(avT('Send','إرسال'))} · ${esc(r.no||'')}</h3>
    <label class="chk"><input type="checkbox" name="byEmail" checked onchange="this.form.querySelector('[data-email]').hidden=!this.checked"> ${esc(avT('by Email','بالبريد الإلكتروني'))}</label>
    <label class="chk"><input type="checkbox" name="byPost" onchange="this.form.querySelector('[data-post]').hidden=!this.checked"> ${esc(avT('by Post','بالبريد العادي'))}</label>
    <div data-email><label>${esc(avT('To','إلى'))}<input type="email" name="to" value="${esc(party.email||'')}" placeholder="name@company.com"></label>
      <label>${esc(avT('Subject','الموضوع'))}<input name="subject" value="${esc(avT(spec.label[0],spec.label[1])+' '+(r.no||'')+' — '+(co.nameEn||''))}"></label></div>
    <div data-post hidden><p class="muted">${esc(avT('This is the document as it prints today; it is posted as shown.','هذا هو المستند كما يُطبع حالياً، ويُرسل بالبريد كما يظهر.'))}</p><iframe class="av-doc" title="${esc(avT('Document','المستند'))}"></iframe></div>
    <p class="av-err" data-err></p>
    <div class="actions"><button>${esc(avT('Send','إرسال'))}</button><button type="button" class="ghost" onclick="this.closest('.av-panel').remove()">${esc(avT('Cancel','إلغاء'))}</button></div></form>`);
  const frame=dlg.querySelector('iframe');try{frame.srcdoc=avCaptureDoc(()=>spec.doc(r,true));}catch{}
}
function avSendGo(e){
  e.preventDefault();const f=e.target,err=f.querySelector('[data-err]');const email=f.byEmail.checked,post=f.byPost.checked;
  const fail=m=>{err.textContent=m;return false;};
  if(!email&&!post)return fail(avT('Choose by Email, by Post or both.','اختر البريد الإلكتروني أو البريد العادي أو كليهما.'));
  const to=String(f.to.value||'').trim();
  if(email&&!to)return fail(avT('Partner(s) should have an email address.','يجب أن يكون لدى الطرف عنوان بريد إلكتروني.'));
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to))return fail(avT('Enter a valid email address.','أدخل بريداً إلكترونياً صحيحاً.'));
  const spec=AV_SEND[avSendCtx.kind],r=spec.list().find(x=>x.id===avSendCtx.id);if(!r)return false;
  if(r.localFiscalTestOnly)return fail(avT('Fiscal test documents cannot be delivered.','لا يمكن تسليم مستندات الاختبار المالي.'));
  // The mail app gives no proof of sending: the log says the draft was prepared, never "sent" or "delivered".
  // Each deliberate click is its own attempt; the button is held while the attempt is recorded.
  const btn=f.querySelector('button:not([type=button])');if(btn?.disabled)return false;if(btn)btn.disabled=true;
  const section=AV_SEND_SECTION[avSendCtx.kind],version=r.rev?String(r.rev):(r.no||''),attachment=`${r.no||'document'}.pdf`;
  f.closest('.av-panel')?.remove();
  if(email){const body=avT(`Dear ${spec.party(r)?.name||'customer'},\n\nPlease find ${spec.label[0].toLowerCase()} ${r.no} attached.\n\nRegards,\n${S.company?.nameEn||''}`,`السادة ${spec.party(r)?.name||''}،\n\nمرفق ${spec.label[1]} رقم ${r.no}.\n\nمع التحية،\n${S.company?.nameAr||S.company?.nameEn||''}`);
    const a=document.createElement('a');a.href=`mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(f.subject.value)}&body=${encodeURIComponent(body)}`;a.click();
    if(typeof actPost==='function'&&section)actPost(section,r.id,'mail_prepared',{channel:'email',to:[to],subject:f.subject.value,attachment,version,document:spec.label[0]});}
  if(post){spec.doc(r,false);if(typeof actPost==='function'&&section)actPost(section,r.id,'print_requested',{channel:'post',attachment,version,document:spec.label[0]});}
  toast(email?avT('Mail draft prepared in your mail app. Sending is not confirmed.','جُهّز البريد في تطبيق البريد. الإرسال غير مؤكد.'):avT('Print requested for posting.','طُلبت الطباعة للإرسال بالبريد.'));
  return false;
}

/* ---- Pay panel (21.4) ---- */
function avPay(kind,id){
  const isIn=kind==='inv',d=(isIn?S.invoices:S.bills).find(x=>x.id===id);if(!d)return;
  const due=isIn?invCalc(d).out:r2(d.total-(d.paid||0));
  if(!(due>0.005))return toast(avT('Nothing is due on this document.','لا يوجد مبلغ مستحق على هذا المستند.'),true);
  const journals=bankJournals(),bk=typeof bankOf==='function'?bankOf():(S.company?.bank||{});
  const method=j=>/cash/i.test(j.type||j.name||'')?avT('Cash','نقداً'):avT('Bank transfer','تحويل بنكي');
  const dlg=avPanel('avPayDlg',`<form novalidate onsubmit="return avPayGo(event,'${kind}','${esc(id)}')"><h3>${esc(avT('Pay','سداد'))} · ${esc(d.no)}</h3>
    <div class="grid"><label>${esc(avT('Journal','الدفتر'))}<select name="journal" onchange="this.form.method.value=this.selectedOptions[0].dataset.m">${journals.map(j=>`<option value="${esc(j.code)}" data-m="${esc(method(j))}">${esc(j.name)}</option>`).join('')}</select></label>
    <label>${esc(avT('Payment method','طريقة الدفع'))}<input name="method" value="${esc(journals[0]?method(journals[0]):'')}" readonly></label>
    <label>${esc(avT('Company bank account','حساب الشركة البنكي'))}<input value="${esc([bk.bank,bk.iban||bk.accNo].filter(Boolean).join(' · ')||'—')}" readonly></label>
    <label>${esc(avT('Amount','المبلغ'))}<input name="amount" type="number" step="0.01" min="0.01" value="${due}" required></label>
    <label>${esc(avT('Payment date','تاريخ الدفع'))}<input name="date" type="date" value="${today()}" required></label>
    <label>${esc(avT('Memo','البيان'))}<input name="memo" value="${esc(d.no)}"></label></div>
    <p class="muted">${esc(avT('Amount due','المبلغ المستحق'))}: <b>${avMoney(due)}</b></p><p class="av-err" data-err></p>
    <div class="actions"><button>${esc(avT('Create payment','إنشاء الدفعة'))}</button><button type="button" class="ghost" onclick="this.closest('.av-panel').remove()">${esc(avT('Cancel','إلغاء'))}</button></div></form>`);
}
function avPayGo(e,kind,id){
  e.preventDefault();const f=e.target,err=f.querySelector('[data-err]');
  const isIn=kind==='inv',d=(isIn?S.invoices:S.bills).find(x=>x.id===id);if(!d)return false;
  const due=isIn?invCalc(d).out:r2(d.total-(d.paid||0)),amount=r2(Number(f.amount.value));
  if(!(amount>0))return err.textContent=avT('The amount must be above zero.','يجب أن يكون المبلغ أكبر من صفر.'),false;
  if(amount>due+0.005)return err.textContent=avT('The amount cannot be more than the amount due.','لا يمكن أن يتجاوز المبلغ المستحق.'),false;
  try{
    const p=recordPartnerPayment(isIn?'in':'out',{partnerId:isIn?d.customerId:d.supplierId,date:f.date.value,amount,journal:f.journal.value,memo:f.memo.value,['al_'+d.id]:amount});
    if(p&&f.method.value)p.method=f.method.value;
    save();f.closest('.av-panel')?.remove();toast(avT('Payment created','أُنشئت الدفعة'));render();
  }catch(x){err.textContent=x.message;}
  return false;
}

/* ---- Customer invoices (section 14) ---- */
const avInvLines=r=>(r.lines||[]).map(l=>({...l,net:avNum(l.net??avNum(l.qty)*avNum(l.price)),vat:avNum(l.vat)}));
function avInvStatus(r){
  if(r.kind==='draft')return r.rec.status==='review'?AV_REVIEW:AV_DRAFT;
  const i=r.rec;if(i.creditedBy)return ['Credited','مُشعَر دائن','blue'];
  const c=avInvoiceBalance(i);if(c.status==='credited')return ['Credited','مُشعَر دائن','blue'];if(c.status==='credit')return ['Customer credit','رصيد دائن للعميل','blue'];if(c.out<=0.005)return AV_PAID;if(c.outTrade>0.005&&i.due<today())return AV_OVERDUE;return c.status==='partial'?AV_PART:AV_POSTED;
}
function avInvRows(){
  const drafts=[...(typeof invDrafts==='function'?invDrafts():[]).map(d=>({id:'d:'+d.id,kind:'draft',type:'so',rec:d})),...(typeof directInvDrafts==='function'?directInvDrafts():[]).map(d=>({id:'dd:'+d.id,kind:'draft',type:'direct',rec:d}))];
  return [...drafts.reverse(),...(S.invoices||[]).slice().reverse().map(i=>({id:i.id,kind:'inv',rec:i}))];
}
function avDraftTotal(r){try{const so=r.type==='so'?avLookup('salesOrders',r.rec.soId):null;const lines=so?so.lines.map(l=>({...l,qty:avNum(r.rec.qtys?.[l.id])})).filter(l=>l.qty>0):(r.rec.lines||[]);return calcLines(lines).total;}catch{return 0;}}
const avDraftFirst=(status)=>[{id:'draft',group:'state',en:'Draft',ar:'مسودة',test:r=>r.kind==='draft'&&status(r)!==AV_REVIEW},{id:'review',group:'state',en:'Waiting approval',ar:'بانتظار الاعتماد',test:r=>status(r)===AV_REVIEW},{id:'posted',group:'state',en:'Posted',ar:'مرحّلة',test:r=>r.kind!=='draft'}];
const avDue=(out,status)=>[{id:'topay',group:'pay',en:'To pay',ar:'للسداد',test:r=>r.kind!=='draft'&&out(r)>0.005},{id:'partly',group:'pay',en:'Partly paid',ar:'مدفوعة جزئياً',test:r=>status(r)===AV_PART},{id:'paid',group:'pay',en:'Paid',ar:'مدفوعة',test:r=>status(r)===AV_PAID},{id:'overdue',group:'pay',en:'Overdue',ar:'متأخرة',test:r=>status(r)===AV_OVERDUE}];
const avInvCfg={presets:[...avDraftFirst(avInvStatus),...avDue(r=>r.rec.creditedBy?0:avInvoiceBalance(r.rec).out,avInvStatus),{id:'credited',group:'pay',en:'Credited',ar:'ملغاة بإشعار دائن',test:r=>r.kind!=='draft'&&avInvoiceBalance(r.rec).status==='credited'}],
  more:[{id:'so',en:'Sales order',ar:'أمر البيع',get:r=>r.rec.soNo||avLookup('salesOrders',r.rec.soId)?.no||''},{id:'sp',en:'Salesperson',ar:'المندوب',get:r=>{const so=avLookup('salesOrders',r.rec.soId);return so&&typeof soPerson==='function'?soPerson(so)||'':'';}}],title:['Customer Invoices','فواتير العملاء'],empty:['No invoices yet','لا توجد فواتير بعد'],rows:avInvRows,status:avInvStatus,
  text:r=>[r.rec.no,avCustomerName(r),r.rec.soNo].join(' '),
  newBtn:()=>erpModuleWrite('sales')||erpModuleWrite('accounting')?`<button type="button" class="${showing('inv')?'ghost':'pri'}" onclick="toggleNew('inv')">${esc(showing('inv')?avT('Close','إغلاق'):avT('New','جديد'))}</button>`:'',
  cols:[['Number','الرقم',r=>`<b>${esc(r.kind==='draft'?avT('Draft','مسودة'):r.rec.no)}</b>${r.kind==='draft'?` <small class="muted">${esc(r.rec.no||'')}</small>`:''}`],['Customer','العميل',r=>esc(avCustomerName(r))],['Invoice Date','تاريخ الفاتورة',r=>esc(r.rec.date||'')],['Due Date','تاريخ الاستحقاق',r=>esc(r.rec.due||'—')],['Total','الإجمالي',r=>avMoney(r.kind==='draft'?avDraftTotal(r):r.rec.total),'n'],['Amount Due','المبلغ المستحق',r=>r.kind==='draft'?'—':avMoney(avInvoiceBalance(r.rec).out),'n']]};
function avInvoiceOpen(r){
  const k='inv',cfg=avInvCfg;
  if(r.kind==='draft'){
    const d=r.rec,so=S.salesOrders.find(s=>s.id===d.soId),cust=custById(d.customerId||so?.customerId)||{},isSo=r.type==='so';
    const lines=isSo&&so?so.lines.map(l=>({...l,qty:avNum(d.qtys?.[l.id])})).filter(l=>l.qty>0):(d.lines||[]);
    const t=(()=>{try{return calcLines(lines);}catch{return {net:0,vat:0,total:0};}})();
    const review=d.status==='review';
    return avSheet(k,cfg,r,{title:avT('Draft','مسودة'),steps:[['Draft','مسودة'],['Posted','مرحّلة'],['Paid','مدفوعة']],current:0,
      actions:[isSo?(review?avBtn(avT('Approve and post','اعتماد وترحيل'),`approveInvDraft('${esc(d.id)}')`,true)+avBtn(avT('Back to draft','إعادة إلى مسودة'),`setInvDraftStatus('${esc(d.id)}','draft')`):avBtn(avT('Submit for approval','إرسال للاعتماد'),`setInvDraftStatus('${esc(d.id)}','review')`,true)+avBtn(avT('Edit','تعديل'),`editInvDraft('${esc(d.id)}')`)):avBtn(avT('Submit','إرسال'),`finalizeDirectInvDraft('${esc(d.id)}')`,true)+avBtn(avT('Edit','تعديل'),`editDirectInvDraft('${esc(d.id)}')`),
        zatcaDraftButton(isSo?'so':'direct',d.id),
        erpPreviewButton(`printDraftDoc('${isSo?'so':'direct'}','${esc(d.id)}','draft',true)`),
        avBtn(avT('Cancel draft','إلغاء المسودة'),isSo?`deleteInvDraft('${esc(d.id)}')`:`deleteDirectInvDraft('${esc(d.id)}')`)],
      fields:[['Customer','العميل',esc(cust.name||'')],['Invoice Date','تاريخ الفاتورة',esc(d.date||'')],['Sales order','أمر البيع',esc(so?.no||'—')],['Reference','المرجع',esc(d.no||'')]],
      tabs:[['lines','Invoice lines','أسطر الفاتورة',()=>avLinesTable(lines)+avTotals([['Untaxed Amount','المبلغ قبل الضريبة',t.net],['VAT','الضريبة',t.vat],['Total','الإجمالي',t.total,'g']])]]});
  }
  const i=r.rec,c=invCalc(i),cust=custById(i.customerId)||{},so=S.salesOrders.find(s=>s.id===i.soId),lines=avInvLines(i);
  const net=r2(lines.reduce((s,l)=>s+l.net,0)),vat=r2(avNum(i.total)-net);
  const cns=(S.creditNotes||[]).filter(n=>n.origIrn===i.no||n.id===i.creditedBy),pays=(S.payments||[]).filter(p=>(p.allocations||[]).some(a=>a.docId===i.id)||(p.links||[]).some(a=>a.docId===i.id));
  const fiscalNotes=FiscalNoteReport.forInvoice(S,i),isolated=!!i.localFiscalTestOnly;
  const acct=erpModuleWrite('accounting'),stage=c.out<=0.005&&!i.creditedBy?2:1,refund=typeof creditRefundable==='function'?creditRefundable(i):0;
  return avSheet(k,cfg,r,{title:i.no,steps:[['Draft','مسودة'],['Posted','مرحّلة'],['Paid','مدفوعة']],current:stage,ribbon:'',side:typeof invDocAside==='function'?invDocAside(i):'',below:true,
    actions:[...(isolated?[avOff(avT('Fiscal test – delivery disabled','اختبار مالي – التسليم معطل'),avNotYet)]:[avBtn(avT('Send','إرسال'),`avSend('inv','${esc(i.id)}')`,true),avBtn(avT('Print / Save as PDF','طباعة / حفظ PDF'),`printDoc('${esc(i.id)}','inv')`),typeof invSendByPost==='function'?avBtn(avT('Send by Post','إرسال بالبريد'),`invSendByPost('${esc(i.id)}')`):'']),
      c.out>0.005&&!i.creditedBy&&acct?avBtn(avT('Pay','سداد'),`avPay('inv','${esc(i.id)}')`,'accent'):'',isolated?'':erpPreviewButton(`printDoc('${esc(i.id)}','inv',true)`),
      cnCanCredit(i)&&!isolated&&acct?avBtn(cnDraftFor(i.id)?avT('Edit credit note draft','تعديل مسودة إشعار دائن'):avT('Credit note','إشعار دائن'),`promptCN('${esc(i.id)}')`):'',avOff(avT('Debit note','إشعار مدين'),avNotYet),
      avBtn(avT('Details','التفاصيل'),`avState('inv').tab='other';render()`)],
    fields:[['Customer','العميل',esc(cust.name||''),esc([cust.address,cust.vatNo?avT('VAT','الرقم الضريبي')+' '+cust.vatNo:''].filter(Boolean).join(' · '))],['Invoice Date','تاريخ الفاتورة',esc(i.date||'')],['Due Date','تاريخ الاستحقاق',esc(i.due||'—')],['Payment terms','شروط الدفع',esc(cust.terms?cust.terms+' '+avT('days','يوماً'):'—')],['Sales order','أمر البيع',so?`<a href="#" onclick="go('so','sales');soOpen('${esc(so.id)}');return false">${esc(so.no)}</a>`:'—'],['Customer PO','أمر شراء العميل',esc(so?.cpoNo||i.cpoNo||'—')]],
    tabs:[['lines','Invoice lines','أسطر الفاتورة',()=>avLinesTable(lines)+avTotals([['Untaxed Amount','المبلغ قبل الضريبة',net],['VAT','الضريبة',vat],['Total','الإجمالي',i.total,'g'],['Amount Due','المبلغ المستحق',c.out]])],
      ['journal','Journal items','قيود اليومية',()=>avTradeJournal(i,c.out,false)],
      ...(typeof actCorrespondence==='function'?[['mail','Correspondence','المراسلات',()=>actCorrespondence('invoices',i.id,i)]]:[]),
      ['other','Other info','معلومات أخرى',()=>avKv([['Type','النوع',esc(i.subtype==='standard'?avT('Tax invoice','فاتورة ضريبية'):avT('Simplified tax invoice','فاتورة ضريبية مبسطة'))],['Retention','المحتجز',avMoney(i.ret||0)],['Posted fiscal adjustments (internal test)','التعديلات المالية المرحّلة (اختبار داخلي)',fiscalNotes.map(n=>esc(n.no)+' · '+avT(n.documentType==='381'?'Credit note':'Debit note',n.documentType==='381'?'إشعار دائن':'إشعار مدين')+' · '+avMoney(n.total)).join('<br>')||'—'],['Credit and debit notes','الإشعارات الدائنة والمدينة',cns.map(n=>`<a href="#" onclick="go('cnl','accounting');avOpen('cnl','${esc(n.id)}');return false">${esc(n.no)}</a>`).join(', ')||'—'],['Payments','المدفوعات',pays.map(p=>`<a href="#" onclick="go('payin','accounting');avOpen('payin','${esc(p.id)}');return false">${esc(p.no)}</a> (${esc(p.date)})`).join(', ')||'—'],['ZATCA counter / UUID','عداد الهيئة / المعرّف',esc([i.icv,i.uuid].filter(Boolean).join(' · ')||'—')]])+(refund>0.005&&acct?`<h4>${esc(avT('Refund owed to the customer','مبلغ مستحق الرد للعميل'))}</h4>${refundForm(i.id)}`:'')]]});
}
function avLinesTable(lines){
  return `<table class="od-table od-lines"><thead><tr><th>${esc(avT('Label','البيان'))}</th><th>${esc(avT('Account','الحساب'))}</th><th class="n">${esc(avT('Quantity','الكمية'))}</th><th class="n">${esc(avT('Price','السعر'))}</th><th>${esc(avT('Taxes','الضرائب'))}</th><th class="n">${esc(avT('Amount','المبلغ'))}</th></tr></thead><tbody>${lines.map(l=>`<tr><td>${esc(l.desc||'')}${l.descAr?`<small>${esc(l.descAr)}</small>`:''}</td><td>${esc(l.account||'')}</td><td class="n">${fmt(l.qty)}</td><td class="n">${fmt(l.price)}</td><td><span class="so-pill so-grey">${(l.taxPercent??(CATRATE[l.cat]??0)*100).toFixed(0)}%</span></td><td class="n">${fmt(avNum(l.net??avNum(l.qty)*avNum(l.price)))}</td></tr>`).join('')}</tbody></table>`;
}
const avTotals=rows=>`<div class="od-foot"><div></div><table class="od-tot">${rows.map(([en,ar,v,cls])=>`<tr class="${cls||''}"><td>${esc(avT(en,ar))}:</td><td class="n">${avMoney(v)}</td></tr>`).join('')}</table></div>`;

/* ---- Customer credit notes (section 15) ---- */
const avCnCfg={title:['Credit notes','الإشعارات الدائنة'],empty:['No credit notes','لا توجد إشعارات دائنة'],rows:()=>[...cnDrafts().slice().reverse().map(d=>({id:'draft:'+d.id,kind:'draft',rec:d})),...(S.creditNotes||[]).slice().reverse().map(n=>({id:n.id,rec:n}))],
  status:r=>r.kind==='draft'?AV_DRAFT:['Posted','مرحّل','grey'],text:r=>[r.rec.no,custName(r.rec.customerId),r.rec.origIrn||S.invoices.find(i=>i.id===r.rec.originalInvoiceId)?.no,r.rec.reason].join(' '),
  cols:[['Number','الرقم',r=>`<b>${esc(r.kind==='draft'?avT('Draft','مسودة'):r.rec.no)}</b>`],['Customer','العميل',r=>esc(custName(r.rec.customerId))],['Original invoice','الفاتورة الأصلية',r=>esc(r.rec.origIrn||S.invoices.find(i=>i.id===r.rec.originalInvoiceId)?.no||'')],['Date','التاريخ',r=>esc(r.rec.issueDate||r.rec.date||'')],['Reason','السبب',r=>esc(r.rec.reason||'')],['Total','الإجمالي',r=>r.kind==='draft'?'—':avMoney(r.rec.total),'n']]};
function avCnOpen(r){
  if(r.kind==='draft'){
    const d=r.rec,inv=S.invoices.find(i=>i.id===d.originalInvoiceId);
    let p;try{p=CreditNotePolicy.plan(S,inv,d,{allowEmpty:true});}catch{p=null;}
    const w=erpModuleWrite('accounting');
    return avSheet('cnl',avCnCfg,r,{title:avT('Credit note draft','مسودة إشعار دائن'),steps:[['Draft','مسودة'],['Posted','مرحّل']],current:0,ribbon:'',
      actions:[w&&cnCanCredit(inv)?avBtn(avT('Edit draft','تعديل المسودة'),`promptCN('${esc(inv.id)}')`,true):'',w?avBtn(avT('Delete draft','حذف المسودة'),`cnDiscard('${esc(d.originalInvoiceId)}')`):''],
      fields:[['Customer','العميل',esc(custName(d.customerId))],['Original invoice','الفاتورة الأصلية',esc(inv?.no||'')],['Date','التاريخ',esc(d.date)],['Reason','السبب',esc(d.reason)]],
      tabs:[['lines','Credit lines','أسطر الإشعار',()=>p?avLinesTable(p.rows)+avTotals([['Untaxed Amount','المبلغ قبل الضريبة',p.net],['VAT','الضريبة',p.vat],['Total','الإجمالي',p.total,'g']]):esc(avT('Review draft amounts against the current available credit.','راجع مبالغ المسودة مقابل الرصيد المتاح للإشعار.'))]]});
  }
  const n=r.rec,inv=(S.invoices||[]).find(i=>i.no===n.origIrn),lines=avInvLines(n),net=r2(lines.reduce((s,l)=>s+l.net,0));
  return avSheet('cnl',avCnCfg,r,{title:n.no,steps:[['Draft','مسودة'],['Posted','مرحّل'],['Applied','مطبّق']],current:inv&&(inv.creditedBy===n.id||n.correctionMode===CreditNotePolicy.mode)?2:1,ribbon:'',
    actions:[avBtn(avT('Send','إرسال'),`avSend('cn','${esc(n.id)}')`,true),avBtn(avT('Print / Save as PDF','طباعة / حفظ PDF'),`printDoc('${esc(n.id)}','cn')`),erpPreviewButton(`printDoc('${esc(n.id)}','cn',true)`),avBtn(avT('Details','التفاصيل'),`avState('cnl').tab='other';render()`)],
    fields:[['Customer','العميل',esc(custName(n.customerId))],['Date','التاريخ',esc(n.issueDate||n.date||'')],['Original invoice','الفاتورة الأصلية',inv?`<a href="#" onclick="go('inv','accounting');avOpen('inv','${esc(inv.id)}');return false">${esc(inv.no)}</a>`:esc(n.origIrn||'')],['Reason','السبب',esc(n.reason||'')]],
    tabs:[['lines','Credit lines','أسطر الإشعار',()=>avLinesTable(lines)+avTotals([['Untaxed Amount','المبلغ قبل الضريبة',net],['VAT','الضريبة',r2(avNum(n.total)-net)],['Total','الإجمالي',n.total,'g']])],['journal','Journal items','قيود اليومية',()=>avJournalTab([n.jeId].filter(Boolean))],['other','Other info','معلومات أخرى',()=>avKv([['Applied to invoice','مطبّق على الفاتورة',esc(inv&&(inv.creditedBy===n.id||n.correctionMode===CreditNotePolicy.mode)?inv.no:'—')],['ZATCA counter / UUID','عداد الهيئة / المعرّف',esc([n.icv,n.uuid].filter(Boolean).join(' · ')||'—')]])]]});
}

/* ---- Customer and vendor payments (sections 16 and 21.3) ---- */
function avPayCfg(kind){const isIn=kind==='in';return {
  presets:[{id:'draft',group:'state',en:'Draft',ar:'مسودة',test:r=>r.kind==='draft'},{id:'posted',group:'state',en:'Paid',ar:'مدفوعة',test:r=>r.kind!=='draft'},{id:'free',group:'free',en:'Unallocated amount',ar:'مبلغ غير مخصص',test:r=>r.kind!=='draft'&&pmFree(r.rec)>0.005}],title:isIn?['Customer payments','مدفوعات العملاء']:['Vendor payments','مدفوعات الموردين'],empty:['No payments yet','لا توجد مدفوعات بعد'],
  // Drafts (saved, or reset from a posted payment) are list rows too, as in invoices and bills.
  rows:()=>[...(typeof payDrafts==='function'?payDrafts():[]).filter(d=>d.kind===kind).slice().reverse().map(d=>({id:'d:'+d.id,kind:'draft',rec:d})),
    ...(S.payments||[]).filter(p=>p.kind===kind).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))).map(p=>({id:p.id,rec:p}))],
  status:r=>r.kind==='draft'?AV_DRAFT:pmFree(r.rec)>0.005?['Paid · unallocated','مدفوعة · غير مخصصة','warn']:AV_PAID,text:r=>[r.rec.no||r.rec.number||r.rec.id,avPartner(kind,r.rec.partnerId).name,r.rec.memo].join(' '),
  newBtn:()=>erpModuleWrite('accounting')?`<button type="button" onclick="avState('${isIn?'payin':'payout'}').creating=!avState('${isIn?'payin':'payout'}').creating;render()">${esc(avState(isIn?'payin':'payout').creating?avT('Close','إغلاق'):avT('New payment','دفعة جديدة'))}</button>`:'',
  cols:[['Date','التاريخ',r=>esc(r.rec.date||'')],['Number','الرقم',r=>`<b>${esc(r.kind==='draft'?avT('Draft','مسودة')+(r.rec.number?' · '+r.rec.number:''):r.rec.no)}</b>${r.kind!=='draft'&&typeof pwNeedsAdvanceInvoice==='function'&&pwNeedsAdvanceInvoice(r.rec)?` <span class="so-pill so-warn">${esc(avT('Advance tax invoice needed','تلزم فاتورة ضريبية للدفعة المقدمة'))}</span>`:''}`],['Journal','الدفتر',r=>esc(typeof jrnName==='function'?jrnName(r.rec.journal)||r.rec.journal||'':'')],['Payment method','طريقة الدفع',r=>esc(typeof pwMethodName==='function'?pwMethodName(r.rec):r.rec.method||'')],[isIn?'Customer':'Vendor',isIn?'العميل':'المورد',r=>esc(avPartner(kind,r.rec.partnerId).name||'')],['Amount','المبلغ',r=>avMoney(r.rec.amount),'n']]};}
/* Correct, reset or discard a payment from its record window (audit 23 Dec 2026). These reuse the posting rules of the
   payments screen: savePayEdit reverses the original entry and posts the corrected one; resetPaymentToDraft removes
   the entry and reopens the documents it paid, keeping the number on a draft that can be posted again or deleted. */
function avPayEdit(k,kind,id){
  const p=(S.payments||[]).find(x=>x.id===id);if(!p)return;
  avPanel('avPayEditDlg',`<form novalidate onsubmit="return avPayEditGo(event,'${k}','${kind}','${esc(id)}')"><h3>${esc(avT('Correct payment','تصحيح الدفعة'))} · ${esc(p.no)}</h3>
    <div class="grid"><label>${esc(avT('Payment date','تاريخ الدفع'))}<input type="date" name="date" value="${esc(p.date||'')}" required></label>
    <label>${esc(avT('Amount','المبلغ'))}<input type="number" name="amount" min="0.01" step="0.01" value="${Number(p.amount).toFixed(2)}" required></label>
    <label>${esc(avT('Journal','الدفتر'))}<select name="journal">${bankJournals().map(j=>`<option value="${esc(j.code)}" ${j.code===p.journal?'selected':''}>${esc(j.name)}</option>`).join('')}</select></label>
    <label>${esc(avT('Memo','البيان'))}<input name="memo" value="${esc(p.memo||'')}"></label></div>
    <p class="muted">${esc(avT('The original journal entry is reversed and a corrected one is posted under a new number. If the amount is lower, the allocation is reduced from the last document; any extra amount becomes an advance.','يُعكس القيد الأصلي ويُرحَّل قيد مصحح برقم جديد. إذا قلّ المبلغ يُخفَّض التخصيص بدءاً من آخر مستند، وأي زيادة تصبح دفعة مقدمة.'))}</p><p class="av-err" data-err></p>
    <div class="actions"><button>${esc(avT('Save correction','حفظ التصحيح'))}</button><button type="button" class="ghost" onclick="this.closest('.av-panel').remove()">${esc(avT('Cancel','إلغاء'))}</button></div></form>`);
}
function avPayEditGo(e,k,kind,id){
  e.preventDefault();const f=e.target,err=f.querySelector('[data-err]'),before=new Set((S.payments||[]).map(x=>x.id));
  const keep=window.toast;let msg='';window.toast=(m,bad)=>{if(bad)msg=m;else keep(m,bad);};
  try{payEditId=id;savePayEdit({preventDefault(){},target:f},kind);}finally{window.toast=keep;payEditId='';}
  if(msg){err.textContent=msg;return false;}
  // The corrected payment carries the number of its new journal entry.
  const moved=(S.payments||[]).find(x=>x.kind===kind&&!before.has(x.id));if(moved){avState(k).open=moved.id;avState(k).focus=moved.id;}
  render();return false;
}
function avPayReset(k,id){
  const had=(S.payments||[]).some(x=>x.id===id);resetPaymentToDraft(id);
  if(had&&!(S.payments||[]).some(x=>x.id===id)){const d=payDrafts().at(-1);if(d){avState(k).open='d:'+d.id;avState(k).focus='d:'+d.id;render();}}
}
function avPayDraftOpen(k,kind,r){
  const d=r.rec,party=avPartner(kind,d.partnerId),w=erpModuleWrite('accounting');
  return avSheet(k,AV[k],r,{title:avT('Draft','مسودة')+(d.number?' · '+d.number:''),steps:[['Draft','مسودة'],['Paid','مدفوعة']],current:0,
    actions:w?[avBtn(avT('Post','ترحيل'),`payDraftPost('${kind}','${esc(d.id)}');if(!payDrafts().some(x=>x.id==='${esc(d.id)}'))avBack('${k}')`,true),
      avBtn(avT('Edit','تعديل'),`avState('${k}').creating=true;avState('${k}').open='';payDraftEditOpen('${kind}','${esc(d.id)}')`),
      avBtn(avT('Delete draft','حذف المسودة'),`payDraftDelete('${esc(d.id)}');if(!payDrafts().some(x=>x.id==='${esc(d.id)}'))avBack('${k}')`)]:[],
    fields:[['Date','التاريخ',esc(d.date||'')],[kind==='in'?'Customer':'Vendor',kind==='in'?'العميل':'المورد',esc(party.name||'')],['Journal','الدفتر',esc(typeof jrnName==='function'?jrnName(d.journal)||d.journal||'':'')],['Amount','المبلغ',avMoney(d.amount)],['Memo','البيان',esc(d.memo||'—')]],
    tabs:[['alloc',kind==='in'?'Invoices to pay':'Bills to pay',kind==='in'?'الفواتير المطلوب سدادها':'الفواتير المطلوب سدادها',()=>{const docs=kind==='in'?S.invoices:S.bills,e=Object.entries(d.picks||{});return e.length?`<table class="od-table"><tbody>${e.map(([id,a])=>`<tr><td>${esc(docs.find(x=>x.id===id)?.no||id)}</td><td class="n">${avMoney(a)}</td></tr>`).join('')}</tbody></table>`:`<p class="muted">${esc(avT('No documents selected; the full amount is an advance.','لا مستندات محددة؛ المبلغ كله دفعة مقدمة.'))}</p>`;}]]});
}
function avPaymentOpen(k,kind,r){
  if(r.kind==='draft')return avPayDraftOpen(k,kind,r);
  const p=r.rec,isIn=kind==='in',party=avPartner(kind,p.partnerId),docs=isIn?S.invoices:S.bills;
  const alloc=[...(p.allocations||[]).map(a=>({...a,how:avT('Allocated','مخصص')})),...(p.links||[]).map(a=>({...a,how:avT('Linked','مربوط')}))];
  return avSheet(k,AV[k],r,{title:p.no,steps:[['Draft','مسودة'],['In process','قيد التنفيذ'],['Paid','مدفوعة']],current:2,ribbon:'',
    actions:[avBtn(avT(isIn?'Send receipt':'Send remittance advice',isIn?'إرسال السند':'إرسال إشعار الدفع'),`avSend('pay','${esc(p.id)}')`,true),avBtn(avT(isIn?'Print receipt':'Print','طباعة السند'),`vcPrint('${esc(p.id)}')`),erpPreviewButton(`vcPrint('${esc(p.id)}',true)`),
      pmFree(p)>0.005&&erpModuleWrite('accounting')?avBtn(avT(isIn?'Apply to invoice':'Apply to bill',isIn?'تطبيق على فاتورة':'تطبيق على فاتورة مورد'),`go('vouch','accounting');vcLinkOpen('${esc(p.id)}')`):'',
      erpModuleWrite('accounting')?avBtn(avT('Correct','تصحيح'),`avPayEdit('${k}','${kind}','${esc(p.id)}')`):'',erpModuleWrite('accounting')?avBtn(avT('Reset to draft','إعادة إلى مسودة'),`avPayReset('${k}','${esc(p.id)}')`):'',avBtn(avT('Details','التفاصيل'),`avState('${k}').tab='other';render()`)],
    side:typeof pwNotes==='function'?pwNotes(r):'',
    fields:[...(isIn?[]:[['Payment request','طلب السداد',esc(p.requestNo||'—')]]),
      ...(typeof pwAdvanceField==='function'&&isIn&&p.advance>0.004?[['Advance tax invoice','فاتورة الدفعة المقدمة',pwAdvanceField(p)]]:[]),
      ['Payment type','نوع الدفعة',esc(avT(isIn?'Receive':'Send',isIn?'قبض':'صرف'))],['Date','التاريخ',esc(p.date||'')],[isIn?'Customer':'Vendor',isIn?'العميل':'المورد',esc(party.name||'')],['Journal','الدفتر',esc(typeof jrnName==='function'?jrnName(p.journal)||p.journal||'':'')],['Amount','المبلغ',avMoney(p.amount)],['Payment method','طريقة الدفع',esc(typeof pwMethodName==='function'?pwMethodName(p):p.method||'')],['Memo','البيان',esc(p.memo||'—')]],
    tabs:[['alloc',isIn?'Allocated invoices':'Allocated bills',isIn?'الفواتير المخصصة':'الفواتير المخصصة',()=>alloc.length?`<table class="od-table"><thead><tr><th>${esc(avT('Document','المستند'))}</th><th>${esc(avT('How','الطريقة'))}</th><th class="n">${esc(avT('Amount','المبلغ'))}</th><th></th></tr></thead><tbody>${alloc.map(a=>{const d=docs.find(x=>x.id===a.docId);return `<tr><td>${esc(a.docNo||d?.no||'')}</td><td>${esc(a.how)}</td><td class="n">${fmt(a.amount)}</td><td>${d?`<button type="button" class="ghost" onclick="go('${isIn?'inv':'bill'}','accounting');avOpen('${isIn?'inv':'bill'}','${esc(d.id)}')">${esc(avT(isIn?'Open invoice':'Open bill',isIn?'فتح الفاتورة':'فتح الفاتورة'))}</button>`:''}</td></tr>`;}).join('')}</tbody></table>`:`<p class="muted">${esc(avT('Nothing allocated yet.','لم يُخصص شيء بعد.'))}</p>`],
      ['journal','Journal items','قيود اليومية',()=>avJournalTab([p.jeId].filter(Boolean))],
      ...(typeof pwFiles==='function'?[['att','Attachments','المرفقات',()=>pwFiles(p)]]:[]),
      ['other','Other info','معلومات أخرى',()=>avKv([['Unallocated amount','المبلغ غير المخصص',avMoney(pmFree(p))],['Advance','الدفعة المقدمة',avMoney(p.advance||0)],['Company bank account','حساب الشركة البنكي',esc(p.account||'')]])]]});
}

/* ---- Vendor bills (sections 17 and 22) ---- */
function avBillStatus(r){
  if(r.kind==='draft')return r.rec.status==='review'?AV_REVIEW:AV_DRAFT;
  const b=r.rec,out=r2(b.total-(b.paid||0));if(out<=0.005)return AV_PAID;if(b.due<today())return AV_OVERDUE;return b.paid>0?AV_PART:AV_POSTED;
}
const avBillCfg={presets:[...avDraftFirst(avBillStatus),...avDue(r=>r2(r.rec.total-(r.rec.paid||0)),avBillStatus)],
  more:[{id:'acd',en:'Accounting date',ar:'تاريخ القيد',get:r=>r.kind==='draft'?'':avJe(r.rec.jeId)?.date||r.rec.date||''},{id:'po',en:'Purchase order',ar:'أمر الشراء',get:r=>r.rec.poNo||(S.purchaseOrders||[]).find(p=>p.id===r.rec.poId)?.no||''}],title:['Vendor bills','فواتير الموردين'],empty:['No bills yet','لا توجد فواتير موردين بعد'],status:avBillStatus,
  rows:()=>[...(typeof billDrafts==='function'?billDrafts():[]).slice().reverse().map(d=>({id:'d:'+d.id,kind:'draft',rec:d})),...(S.bills||[]).slice().reverse().map(b=>({id:b.id,kind:'bill',rec:b}))],
  text:r=>[r.rec.no,r.rec.supplierInvNo,(S.suppliers||[]).find(s=>s.id===r.rec.supplierId)?.name,r.rec.poNo].join(' '),
  newBtn:()=>erpModuleWrite('purchase')||erpModuleWrite('accounting')?`<button type="button" class="${showing('bill')?'ghost':'pri'}" onclick="toggleNew('bill')">${esc(showing('bill')?avT('Close','إغلاق'):avT('New','جديد'))}</button>`:'',
  cols:[['Number','الرقم',r=>`<b>${esc(r.kind==='draft'?avT('Draft','مسودة'):r.rec.no)}</b>`],['Vendor','المورد',r=>esc((S.suppliers||[]).find(s=>s.id===r.rec.supplierId)?.name||'')],['Vendor invoice','فاتورة المورد',r=>esc(r.rec.supplierInvNo||'')],['Bill Date','تاريخ الفاتورة',r=>esc(r.rec.date||'')],['Due Date','تاريخ الاستحقاق',r=>esc(r.rec.due||'—')],['Total','الإجمالي',r=>r.kind==='draft'?'—':avMoney(r.rec.total),'n'],['Amount Due','المبلغ المستحق',r=>r.kind==='draft'?'—':avMoney(r2(r.rec.total-(r.rec.paid||0))),'n']]};
function avBillOpen(r){
  const b=r.rec,sup=(S.suppliers||[]).find(s=>s.id===b.supplierId)||{},po=(S.purchaseOrders||[]).find(p=>p.id===b.poId),lines=avInvLines(b),net=r2(lines.reduce((s,l)=>s+l.net,0));
  const files=(S.billAttachments||[]).filter(a=>a.billId===b.id);
  const shows=f=>{if(f.digest)return ['application/pdf','image/png','image/jpeg'].includes(f.mime);try{ERPPoAttachment.validate(f);return true;}catch{return false;}},file=files.filter(shows).at(-1)||null;
  const docSide=`<aside class="od-chatter av-vendor-doc"><div class="od-chatter-tabs"><span class="on">${esc(avT("Vendor's bill",'فاتورة المورد'))}</span></div>${file?.digest?ivuPanel(file):file?(/pdf/i.test(file.mime||'')?`<iframe class="av-doc" sandbox title="${esc(file.name||'')}" src="data:${esc(file.mime)};base64,${file.data}"></iframe>`:`<img alt="${esc(file.name||'')}" style="max-width:100%" src="data:${esc(file.mime)};base64,${file.data}">`):`<p class="muted">${esc(files.length?avT('Word and Excel files open in their own app. Open them from Attachments.','تُفتح ملفات Word وExcel في تطبيقاتها. افتحها من المرفقات.'):avT("The vendor's own bill appears here once it is attached.",'تظهر فاتورة المورد هنا بعد إرفاقها.'))}</p>`}${avLog(b).replace('<aside class="od-chatter">','<div>').replace(/<\/aside>$/,'</div>')}</aside>`;
  if(r.kind==='draft')return avSheet('bill',avBillCfg,r,{title:avT('Draft','مسودة'),steps:[['Draft','مسودة'],['Posted','مرحّلة']],current:0,
    actions:[avBtn(avT('Approve and post','اعتماد وترحيل'),`finalizeBillDraft('${esc(b.id)}')`,true),avBtn(avT('Edit','تعديل'),`editBillDraft('${esc(b.id)}')`),erpPreviewButton(`printDraftDoc('bill','${esc(b.id)}','draft',true)`),avBtn(avT('Cancel draft','إلغاء المسودة'),`deleteBillDraft('${esc(b.id)}')`)],
    fields:[['Vendor','المورد',esc(sup.name||'')],['Bill Reference','مرجع الفاتورة',esc(b.supplierInvNo||'—')],['Bill Date','تاريخ الفاتورة',esc(b.date||'')],['Purchase order','أمر الشراء',esc(po?.no||b.poNo||'—')]],
    tabs:[['lines','Invoice Lines','أسطر الفاتورة',()=>avLinesTable(lines)]],side:docSide,below:true});
  const out=r2(b.total-(b.paid||0)),acct=erpModuleWrite('accounting');
  return avSheet('bill',avBillCfg,r,{title:b.no,steps:[['Draft','مسودة'],['Posted','مرحّلة']],current:1,ribbon:out<=0.005?avT('PAID','مدفوعة'):'',
    actions:[out>0.005&&acct?avBtn(avT('Pay','سداد'),`avPay('bill','${esc(b.id)}')`,'accent'):'',avOff(avT('Credit Note','إشعار دائن'),avNotYet),avOff(avT('Debit Note','إشعار مدين'),avNotYet),avBtn(avT('Send','إرسال'),`avSend('bill','${esc(b.id)}')`),avBtn(avT('Print','طباعة'),`printBill('${esc(b.id)}')`),erpPreviewButton(`printBill('${esc(b.id)}',true)`),avOff(avT('Vendor refund','استرداد من المورد'),avNotYet),avBtn(avT('Details','التفاصيل'),`avState('bill').tab='other';render()`),
      out>0.005&&acct&&typeof requestBillPayment==='function'?avBtn(avT('Request payment','طلب سداد'),`requestBillPayment('${esc(b.id)}')`):'',erpModuleWrite('purchase')?avBtn(avT('Edit','تعديل'),`openBillEdit('${esc(b.id)}')`):'',(b.paid||0)<=0.005&&acct?avBtn(avT('Reset to Draft','إعادة إلى مسودة'),`resetBillToDraft('${esc(b.id)}')`):''],
    fields:[['Vendor','المورد',esc(sup.name||''),esc([sup.address,sup.vatNo?avT('VAT','الرقم الضريبي')+' '+sup.vatNo:''].filter(Boolean).join(' · '))],['Bill Reference','مرجع الفاتورة',esc(b.supplierInvNo||'—')],['Bill Date','تاريخ الفاتورة',esc(b.date||'')],['Accounting Date','تاريخ القيد',esc(avJe(b.jeId)?.date||b.date||'')],['Payment Reference','مرجع الدفع',esc(b.no)],['Due Date','تاريخ الاستحقاق',esc(b.due||'—')],['Payment terms','شروط الدفع',esc(sup.terms?sup.terms+' '+avT('days','يوماً'):'—')],['Currency','العملة','SAR']],
    tabs:[['lines','Invoice Lines','أسطر الفاتورة',()=>avLinesTable(lines)+avTotals([['Untaxed Amount','المبلغ قبل الضريبة',net],['VAT Taxes','الضريبة',r2(avNum(b.total)-net)],['Total','الإجمالي',b.total,'g'],['Amount Due','المبلغ المستحق',out]])],
      ['journal','Journal Items','قيود اليومية',()=>avTradeJournal(b,out,true)],
      ...(typeof billAttachHtml==='function'?[['att','Attachments','المرفقات',()=>billAttachHtml(b)]]:[]),
      ['other','Other Info','معلومات أخرى',()=>avKv([['Purchase order','أمر الشراء',po?`<a href="#" onclick="go('po','purchase');poOpen('${esc(po.id)}');return false">${esc(po.no)}</a>`:'—'],['Matched timesheet','كشف الساعات المطابق',esc(b.stsId?((S.supplierTimesheets||[]).find(t=>t.id===b.stsId)?.no||b.stsId):'—')],['Goods & service receipts','استلام البضائع والخدمات',esc((S.poReceipts||[]).filter(g=>g.poId===b.poId).map(g=>g.no).join(', ')||'—')],['Payments','المدفوعات',(S.payments||[]).filter(p=>(p.allocations||[]).some(a=>a.docId===b.id)||(p.links||[]).some(a=>a.docId===b.id)).map(p=>`<a href="#" onclick="go('payout','accounting');avOpen('payout','${esc(p.id)}');return false">${esc(p.no)}</a>`).join(', ')||'—']])]],side:docSide,below:true});
}

/* ---- Journal entries (sections 19 and 21.5) ---- */
const avJeCfg={more:[{id:'rev',en:'Reversal',ar:'العكس',get:r=>r.rec.reversedBy?avT('Reversed','معكوس'):r.rec.reversalOf?avT('Reversing entry','قيد عكسي'):''}],title:['Journal entries','قيود اليومية'],empty:['No journal entries','لا توجد قيود'],
  rows:()=>(typeof jeRows==='function'?jeRows():[...(S.jeDrafts||[]),...(S.journal||[])]).map(e=>({id:e.id,rec:e})),
  status:r=>r.rec.status==='draft'?AV_DRAFT:AV_POSTED,text:r=>[r.rec.id,r.rec.memo,avJournalPartner(r.rec),typeof jrnName==='function'?jrnName(jrnOf(r.rec)):''].join(' '),
  newBtn:()=>erpModuleWrite('accounting')?`<button type="button" onclick="newJournalEntry('')">${esc(avT('New entry','قيد جديد'))}</button>`:'',
  cols:[['Date','التاريخ',r=>esc(r.rec.date||'')],['Number','الرقم',r=>`<b>${esc(r.rec.id)}</b>`],['Partner','الطرف',r=>esc(avJournalPartner(r.rec))],['Reference','المرجع',r=>esc(r.rec.memo||'')],['Journal','الدفتر',r=>esc(typeof jrnName==='function'?jrnName(jrnOf(r.rec)):'')],['Total','الإجمالي',r=>fmt(r.rec.lines.reduce((s,l)=>s+avNum(l.debit),0)),'n']]};
const AV_SOURCE={INV:['inv',()=>S.invoices],CN:['cnl',()=>S.creditNotes],BILL:['bill',()=>S.bills],RCPT:['payin',()=>S.payments],PAY:['payout',()=>S.payments]};
function avJeOpen(r){
  const e=r.rec,draftJe=e.status==='draft',manual=e.source==='JE',src=AV_SOURCE[e.source],doc=src&&src[1]().find(d=>d.jeId===e.id),acct=erpModuleWrite('accounting');
  return avSheet('je',avJeCfg,r,{title:draftJe?avT('Draft','مسودة'):e.id,steps:[['Draft','مسودة'],['Posted','مرحّل']],current:draftJe?0:1,
    actions:[draftJe&&acct?avBtn(avT('Post','ترحيل'),`jePostDraft('${esc(e.id)}')`,true):'',draftJe&&acct?avBtn(avT('Edit','تعديل'),`jeEdit('${esc(e.id)}')`):'',draftJe&&acct?avBtn(avT('Delete draft','حذف المسودة'),`deleteJE('${esc(e.id)}')`):'',
      !draftJe&&manual&&acct?avBtn(avT('Reverse entry','عكس القيد'),`reverseJE('${esc(e.id)}')`):'',!draftJe&&manual&&acct?avBtn(avT('Reset to draft','إعادة إلى مسودة'),`jeResetToDraft('${esc(e.id)}')`):'',
      doc?avBtn(avT('Open source document','فتح المستند المصدر'),`go('${src[0]}','accounting');avOpen('${src[0]}','${esc(doc.id)}')`):'',typeof jvPrint==='function'?avBtn(avT('Print journal voucher','طباعة سند القيد'),`jvPrint('${esc(e.id)}')`):'',avBtn(avT('Details','التفاصيل'),`avState('je').tab='other';render()`)],
    fields:[['Reference','المرجع',esc(e.memo||'—')],['Partner','الطرف',esc(typeof jePartnerName==='function'?jePartnerName(e)||'—':'—')],['Accounting date','تاريخ القيد',esc(e.date||'')],['Journal','الدفتر',esc(typeof jrnName==='function'?jrnName(jrnOf(e)):'')]],
    tabs:[['items','Journal items','بنود القيد',()=>avJournalTab([e.id])],['other','Other info','معلومات أخرى',()=>avKv([['Source','المصدر',esc(e.source||'—')],['Source document','المستند المصدر',esc(doc?.no||'—')],['Reversal','العكس',esc(e.reversedBy?avT('Already reversed by ','عُكس بالقيد ')+e.reversedBy:e.reversalOf?avT('Reverses ','يعكس ')+e.reversalOf:'—')],['Period lock','إقفال الفترة',esc(S.settings?.lockDate||'—')]])]]});
}

/* ---- registry and wiring ---- */
const AV={inv:avInvCfg,cnl:avCnCfg,payin:avPayCfg('in'),payout:avPayCfg('out'),bill:avBillCfg,je:avJeCfg};
const AV_OPEN={inv:avInvoiceOpen,cnl:avCnOpen,payin:r=>avPaymentOpen('payin','in',r),payout:r=>avPaymentOpen('payout','out',r),bill:avBillOpen,je:avJeOpen};
function avTop(k,base){
  // Creation and edit forms of the existing screen stay available above the list.
  // The new payment window replaces the old form; the reminder to apply unused advances stays above the list.
  if(k==='payin'||k==='payout')return typeof reconcileBanner==='function'?reconcileBanner(k==='payin'?'in':'out'):'';
  if(k==='je')return '';
  const creating=k==='inv'?showing('inv')||ui.newOpen?.dinv||draft.invEdit||(typeof directInvDraftEdit!=='undefined'&&directInvDraftEdit):showing('bill')||ui.newOpen?.dbill||(typeof billDraftEdit!=='undefined'&&billDraftEdit)||(typeof billEdit!=='undefined'&&billEdit);
  if(!creating&&!(k==='bill'&&typeof billEdit!=='undefined'&&billEdit))return '';
  let html=base();const marker='<div class="card">'+searchBox(),cut=html.indexOf(marker);if(cut>0)html=html.slice(0,cut);
  // The unified list already supplies its title and New / Close action.
  // Strip only the known legacy page heading, retaining every form and validation.
  const oldHead=pageHead(k==='inv'?'Invoices':'Vendor bills',k);
  if(html.startsWith(oldHead))html=html.slice(oldHead.length);
  // Drafts are list rows here, so their separate cards are left out.
  for(const card of [typeof invDraftsCard==='function'&&k==='inv'?invDraftsCard():'',typeof directInvDraftsCard==='function'&&k==='inv'?directInvDraftsCard():'',typeof billDraftsCard==='function'&&k==='bill'?billDraftsCard():''])if(card)html=html.replace(card,'');
  return html;
}
for(const k of Object.keys(AV)){
  const base=VIEWS[k];if(typeof base!=='function'&&k!=='cnl')continue;
  VIEWS[k]=function(){
    if(k==='je'&&typeof jeMode!=='undefined'&&jeMode==='edit')return base();
    const s=avState(k);
    if(k!=='je'&&(k==='inv'?draft.invEdit||(typeof directInvDraftEdit!=='undefined'&&directInvDraftEdit):k==='bill'?(typeof billEdit!=='undefined'&&billEdit)||(typeof billDraftEdit!=='undefined'&&billDraftEdit):false))s.open='';
    const r=s.open&&AV[k].rows().find(x=>x.id===s.open);
    if(r)return AV_OPEN[k](r);
    s.open='';
    return avList(k,AV[k],base?avTop(k,base):'');
  };
}
if(typeof ACC_GROUP!=='undefined')ACC_GROUP.cnl='cust';
if(typeof ACC_MENU!=='undefined')for(const m of ACC_MENU)for(const it of m.items||[])if(/ddGo\('inv','sec-cn'\)/.test(it.js||''))it.js="ddGo('cnl')";
if(typeof go==='function'){const avGoBase=go;go=function(v,w){if(v!==view)for(const k of Object.keys(AV))if(k!==v)avState(k).open='';return avGoBase(v,w);};}

if(typeof regOpen==='function'){
  // One open view per document: links from the registers, expenses and reports open the screens above.
  regOpen=function(k,id){
    if(k==='po'){go('po','purchase');if(view==='po'&&typeof poOpen==='function')poOpen(id);return;}
    const v=k==='cn'?'cnl':k;if(!AV[v])return;
    go(v,'accounting');if(view===v)avOpen(v,id);
  };
}
