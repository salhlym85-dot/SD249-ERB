/* The new invoice screen in the sales order design (owner, 2 Jan 2027). One New button, one invoice screen:
   the sales order is an optional field. With one chosen the order's form is used; without one the existing
   no-order form is used. Both keep their fields, names, buttons and saving. Reuses 67-entry-screens.js.
   Totals shown here are display only and follow the same rounding as posting. */
Object.assign(ES_COLS,{line:['Line','البند',320,220],ordered:['Ordered','المطلوب',100,80],done:['Already invoiced','المفوتر سابقاً',130,100],now:['Invoice qty','كمية الفاتورة',120,90]});
Object.assign(ES_KEY,{inv:'inv-columns-v1',dinv:'dinv-columns-v1'});
// The buttons move to the top, the main one first. Names and values are unchanged.
function esInvActions(form){
  const actions=[...form.querySelectorAll(':scope > .actions')].pop();if(!actions)return null;
  const add=actions.querySelector('button[onclick^="addLine"]');
  const main=actions.querySelector('button[value=finalize]');
  if(main){main.classList.remove('ghost');actions.prepend(main);}
  actions.querySelector('button[value=draft]')?.classList.add('ghost');
  if(add)add.remove();
  actions.classList.add('es-btns');
  const bar=esEl('div','es-actions');bar.append(actions);
  bar.insertAdjacentHTML('beforeend',esSteps([['Draft','مسودة'],['Issued','صادرة'],['Paid','مدفوعة']],0));
  form.prepend(bar);return add;
}
function esInvTitle(card,text){
  const head=card.querySelector(':scope > h3'),row=esEl('div','es-title'),h=esEl('h1');
  h.textContent=text;row.append(h);head?.remove();card.prepend(row);
}
const esInvSoCard=()=>document.querySelector('#app select[onchange^="pickDoc(\'so\'"]')?.closest('.card')||null;
const esInvNone=()=>esT('No sales order','بدون أمر بيع');
const esInvHeading=editing=>editing?esT('Edit invoice draft','تعديل مسودة الفاتورة'):esT('New invoice','فاتورة جديدة');
const esInvDirectAllowed=()=>g1Cfg().allowDirectInvoice!==false;
// The order list offers "No sales order" when company controls allow invoicing without one.
function esInvSoOptions(select){
  const first=select.options[0];if(!first||first.value||!esInvDirectAllowed())return;
  first.textContent=esInvNone();if(draft.invEdit)first.disabled=true;
}
function esInvTabs(form,after,linesPanel,zatca){
  const other=esEl('div','es-panel');
  if(zatca)other.append(zatca);
  if(!zatca){after.after(linesPanel);return;}
  const tabs=[{label:esT('Invoice lines','بنود الفاتورة'),panel:linesPanel},{label:esT('Other details','تفاصيل أخرى'),panel:other}];
  const bar=esTabs(form,tabs);after.after(bar,linesPanel,other);
}
const esZatca=form=>[...form.querySelectorAll(':scope > details, :scope > fieldset, :scope > .card')].find(e=>/Phase 2|مرحلة/.test(e.textContent))||null;
function esInvTotals(box,rows,form){
  const c=calcLines(rows),pct=Math.min(100,Math.max(0,Number(form.elements.retPct?.value)||0)),ret=r2(c.total*pct/100);
  box.innerHTML=esTotalsHtml([[esT('Before VAT','قبل الضريبة'),c.net],[esT('VAT 15%','ضريبة 15%'),c.vat],[esT('Total','الإجمالي'),c.total,true],...(ret?[[esT('Retention withheld','المحتجز'),ret],[esT('Due now','المستحق الآن'),r2(c.total-ret)]]:[])]);
}

/* ---- with a sales order ---- */
function esInvSo(card){
  card.dataset.es='inv';card.classList.add('es-card');
  const form=card.querySelector('form[onsubmit="return saveInv(event)"]'),select=card.querySelector('select[onchange^="pickDoc"]'),pick=select.closest('label');
  esInvSoOptions(select);
  if(!form){esInvTitle(card,esInvHeading(false));pick.classList.add('es-pick');return;}
  form.classList.add('es-form');form.dataset.es='inv';
  esInvActions(form);
  esInvTitle(card,esInvHeading(draft.invEdit));
  const title=card.querySelector(':scope > .es-title');form.querySelector(':scope > .es-actions').after(title);
  const grids=[...form.querySelectorAll(':scope > .grid')],grid=grids[0];
  for(const l of [...(grids[1]?.children||[])])grid.append(l);grids[1]?.remove();
  grid.prepend(pick);
  pick.classList.add('es-f');esName(pick);
  const cols=[esEl('div','es-col'),esEl('div','es-col')];cols[0].append(pick);
  const labelOf=n=>form.querySelector(`[name="${n}"]`)?.closest('label');
  [['date','retPct','custPoNo','custPoDate'],['bankId','note','whId','invFiles']].forEach((names,i)=>{for(const n of names){const l=labelOf(n);if(!l)continue;l.classList.add('es-f');l.dataset.f=n;esName(l);if(l.querySelector('[required]'))l.classList.add('es-req');cols[i].append(l);}});
  cols[1].append(...grid.children);grid.className='es-fields';grid.append(...cols);

  const table=form.querySelector(':scope > table'),zatca=esZatca(form);
  const heading=table.previousElementSibling?.matches('p.muted')?table.previousElementSibling.previousElementSibling:table.previousElementSibling;
  const note=table.previousElementSibling?.matches('p.muted')?table.previousElementSibling:null;
  const state={kind:'inv',prefs:esPrefs('inv'),form};
  const order=['line','price','ordered','done','now','amt'],wrap=esEl('div','es-scroll'),colgroup=esEl('colgroup');
  table.classList.add('es-table');
  const head=table.rows[0];head.prepend(esEl('th','es-no','#'));colgroup.append(esEl('col','es-colno'));
  head.append(esEl('th','es-h es-h-amt',esc(esT('Amount','المبلغ'))));
  const body=[...table.rows].slice(1);
  body.forEach((tr,i)=>{const amt=esEl('td');amt.append(esEl('div','es-amt'));tr.append(amt);
    [...tr.children].forEach((td,j)=>{const k=order[j];td.classList.add('es-c','es-c-'+k);td.dataset.l=head.children[j+1].textContent.trim();});
    const no=esEl('td','es-no');no.textContent=i+1;tr.prepend(no);const inp=tr.querySelector('input');if(inp){inp.removeAttribute('style');inp.setAttribute('aria-label',esT('Invoice qty','كمية الفاتورة'));}});
  const apply=()=>{let used=36;for(const k of order){const w=esWidth(state.prefs,k);colgroup.querySelector('[data-col='+k+']').style.width=w+'px';used+=w;}
    const free=wrap.clientWidth-2-used;if(!state.prefs.w.line&&free>0){colgroup.querySelector('[data-col=line]').style.width=esWidth(state.prefs,'line')+free+'px';used+=free;}table.style.width=used+'px';};
  state.cells=k=>table.querySelectorAll('.es-c-'+k);
  order.forEach((k,j)=>{const col=esEl('col');col.dataset.col=k;colgroup.append(col);const th=head.children[j+1];th.classList.remove('n');th.classList.add('es-h','es-h-'+k);th.append(esResizer(state,k,apply));});
  table.prepend(colgroup);

  const panel=esEl('div','es-panel'),bar=esEl('div','es-bar2'),totals=esEl('div','es-tots');
  const extraHead=[...form.querySelectorAll(':scope > h3')].find(h=>h!==heading),extraNote=extraHead?.nextElementSibling,extras=form.querySelector(':scope > [data-inv-extras]'),addExtra=form.querySelector(':scope > [data-inv-extra-add]');
  heading.classList.add('es-sub-title');bar.append(heading);
  table.before(panel);wrap.append(table);
  addExtra?.classList.add('es-link');
  panel.append(bar,...(note?[note]:[]),wrap,...[extraHead,extraNote,extras,addExtra].filter(Boolean),totals);
  const fields=form.querySelector(':scope > .es-fields');
  esInvTabs(form,fields,panel,zatca);

  let width=0;
  const refresh=()=>{
    if(!form.isConnected)return;
    if(Math.round(wrap.clientWidth)!==width){width=Math.round(wrap.clientWidth);apply();}
    const so=S.salesOrders.find(s=>s.id===form.elements.soId.value);if(!so)return;
    const picked=[];
    for(const tr of body){const inp=tr.querySelector('input[name^="q_"]'),line=so.lines.find(l=>'q_'+l.id===inp?.name);if(!line)continue;
      const qty=Number(inp.value)||0;tr.querySelector('.es-amt').textContent=fmt(r2(qty*line.price));if(qty>0)picked.push({qty,price:line.price,cat:line.cat||'S'});}
    for(const x of invExtraRead(form))picked.push({qty:Number(x.qty)||0,price:Number(x.price)||0,cat:x.cat||'S'});
    esInvTotals(totals,picked,form);
  };
  esWatch(form,refresh);
}

/* ---- without a sales order ---- */
const ES_INV_ORDER=['desc','uom','qty','price','vat','acc','amt','act'];
function esInvRow(state,row){
  if(row.dataset.es)return;row.dataset.es='1';
  const cells={};for(const k of ES_INV_ORDER){cells[k]=esEl('div','es-c es-c-'+k);cells[k].dataset.col=k;}
  const map={...ES_LF,'lf-ar':'desc'};
  for(const f of [...row.querySelectorAll(':scope > .line-field')]){const cls=[...f.classList].find(c=>map[c]);(cells[map[cls]]||cells.desc).append(f);}
  const remove=row.querySelector(':scope > .line-remove');
  const dup=esEl('button','es-ib es-dup','⧉');dup.type='button';dup.title=esT('Duplicate line','تكرار السطر');dup.setAttribute('aria-label',dup.title);
  dup.onclick=()=>{const values=[...row.querySelectorAll('input,select,textarea')].map(x=>[x.classList[0],x.value,x.disabled]);
    addLine('dinvL');const box=row.parentElement,copy=box.lastElementChild;esInvRow(state,copy);row.after(copy);
    for(const [cls,value,disabled] of values){const x=cls&&copy.querySelector('.'+cls);if(!x)continue;x.value=value;x.disabled=disabled;}box.dispatchEvent(new Event('input',{bubbles:true}));};
  if(remove){remove.classList.add('es-ib');remove.title=esT('Remove line','حذف السطر');remove.setAttribute('aria-label',remove.title);
    remove.removeAttribute('onclick');remove.onclick=()=>{const box=row.parentElement;row.remove();if(!box.querySelector('.line'))addLine('dinvL');box.dispatchEvent(new Event('input',{bubbles:true}));};}
  cells.act.append(dup,...(remove?[remove]:[]));
  cells.amt.append(esEl('span','es-cap',esc(esT('Amount','المبلغ'))),esEl('div','es-amt'));
  for(const s of ['.ld','.lda']){const t=esWrapText(cells.desc.querySelector(s));t?.classList.add('es-grow');}
  row.append(...ES_INV_ORDER.map(k=>cells[k]),esRowGrip(row));
}
function esInvDirect(form){
  const card=form.closest('.card');form.dataset.es='dinv';form.classList.add('es-form');card.classList.add('es-card');
  const box=form.querySelector('#dinvL'),grids=[...form.querySelectorAll(':scope > .grid')],grid=grids[0];
  for(const l of [...(grids[1]?.children||[])])grid.append(l);grids[1]?.remove();
  esInvActions(form);
  esInvTitle(card,esInvHeading(directInvDraftEdit));form.querySelector(':scope > .es-actions').after(card.querySelector(':scope > .es-title'));
  esFields(form,grid,['customerId','date','retPct'],['bankId','note','whId']);
  const open=directInvDraftEdit?[]:S.salesOrders.filter(soHasOpen);
  if(open.length){
    const label=esEl('label','es-f');label.dataset.f='so';label.innerHTML=`<span>${esc(esT('Sales order','أمر البيع'))}</span><select data-inv-so><option value="">${esc(esInvNone())}</option>${open.map(o=>`<option value="${esc(o.id)}">${esc(`${o.no} · ${custName(o.customerId)} · PO ${o.cpoNo||'—'}`)}</option>`).join('')}</select>`;
    label.querySelector('select').onchange=e=>{if(e.target.value)pickDoc('so',e.target.value);};
    form.querySelector(':scope > .es-fields > .es-col').prepend(label);
  }
  const notice=esEl('p','es-note',esc(esT('No sales order is linked to this invoice.','لا يوجد أمر بيع مرتبط بهذه الفاتورة.')));
  notice.dataset.invNoSo='1';form.querySelector(':scope > .es-title').after(notice);
  const zatca=esZatca(form),heading=[...form.querySelectorAll(':scope > h3')].pop();
  const state={kind:'dinv',prefs:esPrefs('dinv'),form};
  state.visible=()=>true;state.cells=k=>box.querySelectorAll('.es-c-'+k);
  const head=esEl('div','es-head'),scroll=esEl('div','es-scroll'),table=esEl('div','es-grid');
  const apply=()=>{table.style.setProperty('--es-cols','36px '+ES_INV_ORDER.map(k=>k==='desc'&&!state.prefs.w.desc?`minmax(${esWidth(state.prefs,k)}px,1fr)`:esWidth(state.prefs,k)+'px').join(' '));esGrowAll(table);};
  head.append(esEl('span','es-h es-no','#'));
  for(const k of ES_INV_ORDER){const h=esEl('span','es-h es-h-'+k,esc(esT(ES_COLS[k][0],ES_COLS[k][1])));if(k!=='act')h.append(esResizer(state,k,apply));head.append(h);}
  const panel=esEl('div','es-panel'),bar=esEl('div','es-bar2'),totals=esEl('div','es-tots');
  const add=esEl('button','es-link','+ '+esc(esT('Add line','إضافة سطر')));add.type='button';add.onclick=()=>addLine('dinvL');
  const units=form.querySelector(':scope > datalist');
  heading?.classList.add('es-sub-title');if(heading)bar.append(heading);
  box.before(panel);scroll.append(table);table.append(head,box);panel.append(bar,scroll,add,totals);if(units)panel.append(units);
  esInvTabs(form,form.querySelector(':scope > .es-fields'),panel,zatca);
  apply();
  const refresh=()=>{
    if(!form.isConnected)return;
    box.querySelectorAll(':scope > .line').forEach((r,i)=>{esInvRow(state,r);r.dataset.no=i+1;});
    const rows=[];
    for(const row of box.querySelectorAll(':scope > .line')){const v=s=>row.querySelector(s)?.value||'',qty=Number(v('.lq'))||0,price=Number(v('.lp'))||0;
      const out=row.querySelector('.es-amt');if(out)out.textContent=fmt(r2(qty*price));if(v('.ld').trim()||price)rows.push({qty,price,cat:v('.lc')||'S'});}
    esInvTotals(totals,rows,form);
  };
  esWatch(form,refresh);
}
function esInvEnhance(){
  const direct=document.querySelector('form[onsubmit="return saveInvDirect(event)"]');
  // Without an order the order picker sits inside the form, so the separate order box is not needed.
  const so=esInvSoCard();if(so){if(direct)so.remove();else if(!so.dataset.es)esInvSo(so);}
  if(direct&&!direct.dataset.es)esInvDirect(direct);
}
/* ---- one New invoice, whichever form it uses ---- */
const esInvIsOpen=()=>showing('inv')||!!ui.newOpen.dinv||!!draft.invEdit||!!directInvDraftEdit;
function esInvReset(){ui.newOpen.inv=false;ui.newOpen.dinv=false;draft.so='';draft.invEdit='';draft.dnInv='';directInvDraftEdit='';}
{
  const base=directInvCard;
  directInvCard=function(){
    if(!esInvIsOpen()||draft.so||draft.invEdit||!esInvDirectAllowed())return '';
    const keep=ui.newOpen.dinv;ui.newOpen.dinv=true;try{return base();}finally{ui.newOpen.dinv=keep;}
  };
  const wrap=(name,before)=>{const fn=window[name];if(typeof fn==='function')window[name]=function(){before.apply(this,arguments);return fn.apply(this,arguments);};};
  wrap('editInvDraft',()=>{ui.newOpen.dinv=false;directInvDraftEdit='';});
  wrap('editDirectInvDraft',()=>{draft.so='';draft.invEdit='';draft.dnInv='';ui.newOpen.inv=false;});
  wrap('invoiceFrom',()=>{directInvDraftEdit='';});
  wrap('pickDoc',kind=>{if(kind==='so'){directInvDraftEdit='';ui.newOpen.inv=true;ui.newOpen.dinv=false;}});
  // Saving clears its own "open" flag; leaving only that flag set closes the screen after a successful save.
  wrap('saveInvDirect',()=>{ui.newOpen.inv=false;ui.newOpen.dinv=true;});
  wrap('saveInv',()=>{ui.newOpen.dinv=false;});
  const toggle=toggleNew;
  toggleNew=function(k){
    if((k==='inv'||k==='dinv')&&esInvIsOpen()){esInvReset();render();return;}
    return toggle.apply(this,arguments);
  };
}
{
  const app=document.getElementById('app');
  if(app&&typeof MutationObserver==='function'){let busy=false;new MutationObserver(()=>{if(busy)return;busy=true;try{esInvEnhance();}catch(e){console.error('invoice screen layout',e);}finally{queueMicrotask(()=>{busy=false;});}}).observe(app,{childList:true,subtree:true});}
}

/* ---- "New" on the Credit notes screen (owner, 2 Jan 2027) ----
   It asks which invoice, then opens the existing credit note window; nothing about crediting itself changes. */
const esCnOpenInvoices=()=>(S.invoices||[]).filter(i=>!i.localFiscalTestOnly&&cnCanCredit(i)).slice().reverse();
function cnNewPick(){
  if(!erpModuleWrite('accounting'))return toast(cnT('Accounting write access is required.','تلزم صلاحية الكتابة في المحاسبة.'),true);
  const list=esCnOpenInvoices();
  if(!list.length)return toast(cnT('There is no invoice left to credit.','لا توجد فاتورة متاحة لإشعار دائن.'),true);
  cnClose();
  const box=document.createElement('dialog');box.id='cnWindow';box.className='cn-window';
  box.innerHTML=`<form method="dialog"><header><h3>${esc(cnT('New credit note','إشعار دائن جديد'))}</h3><button type="button" class="ghost" aria-label="${esc(cnT('Close','إغلاق'))}" onclick="cnClose()">✕</button></header>
    <label>${esc(cnT('Original invoice','الفاتورة الأصلية'))}<select data-cn-invoice><option value="">${esc(cnT('Choose the invoice…','اختر الفاتورة…'))}</option>${list.map(i=>`<option value="${esc(i.id)}">${esc([i.no,custName(i.customerId),i.date,fmt(i.total)].join(' · '))}</option>`).join('')}</select></label></form>`;
  box.querySelector('select').onchange=e=>{const id=e.target.value;if(!id)return;cnClose();promptCN(id);};
  box.addEventListener('cancel',()=>setTimeout(cnClose,0));
  document.body.appendChild(box);box.showModal();
}
if(typeof avCnCfg!=='undefined')avCnCfg.newBtn=()=>erpModuleWrite('accounting')?`<button type="button" class="pri" onclick="cnNewPick()">${esc(avT('New','جديد'))}</button>`:'';
