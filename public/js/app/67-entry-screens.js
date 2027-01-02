/* New layout for the New quotation and New sales order screens (owner's designs, 2 Jan 2027).
   Layout only: the existing form, its fields, names and buttons are moved into place, never replaced, so saving,
   checking, approval and printing work as before. The one element changed is the description box, which becomes a
   textarea (same class and name) so long text wraps; it keeps to one line of text. Totals shown here are display only
   and follow the same rounding as saving. */
const esT=(en,ar)=>ERPText.language==='ar'?ar:en;
const esEl=(tag,cls,html)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(html!=null)e.innerHTML=html;return e;};
const ES_COLS={
  desc:['Description','الوصف',220,200],ar:['Arabic description','الوصف بالعربية',200,130],brand:['Brand / lead time','العلامة / مدة التوريد',140,100],
  uom:['UOM','وحدة القياس',100,80],qty:['Qty','الكمية',84,64],per:['Rate per','السعر لكل',136,120],rate:['Rental rate','سعر التأجير',100,90],
  price:['Unit price','سعر الوحدة',98,90],mob:['Mob / demob','التعبئة والإنهاء',102,90],disc:['Disc. %','الخصم %',74,62],
  vat:['VAT','الضريبة',98,90],acc:['Account','الحساب',170,120],amt:['Amount','المبلغ',104,96],act:['','',68,68]};
const ES_KEY={qt:'qt-columns-v1',so:'so-columns-v2'};
function esPrefs(kind){
  try{const s=JSON.parse(localStorage.getItem(ES_KEY[kind])||'{}');return {w:s.w||{},show:s.show||{}};}catch{return {w:{},show:{}};}
}
function esKeep(kind,p){try{localStorage.setItem(ES_KEY[kind],JSON.stringify(p));}catch{}}
const esWidth=(p,k)=>{const w=Number(p.w[k]);return w>=ES_COLS[k][3]&&w<=900?w:ES_COLS[k][2];};

/* ---- shared parts ---- */
function esSteps(labels,current){
  return `<ol class="es-steps">${labels.map(([en,ar],i)=>`<li class="${i===current?'cur':i<current?'done':''}">${esc(esT(en,ar))}</li>`).join('')}</ol>`;
}
function esActions(form,steps){
  const actions=[...form.querySelectorAll(':scope > .actions')].find(a=>a.querySelector('button:not([type=button])')||a.querySelector('button[type=submit]'));if(!actions)return;
  const bar=esEl('div','es-actions');actions.classList.add('es-btns');
  // The design's order: the main action first. The buttons themselves and their values are unchanged.
  const review=actions.querySelector('button[value=review]');if(review){actions.prepend(review);actions.querySelector('button[value=draft]')?.classList.add('ghost');}
  bar.append(actions);bar.insertAdjacentHTML('beforeend',steps);form.prepend(bar);
}
function esTitle(form,card,typeSelect,labels){
  const head=card.querySelector(':scope > h3'),row=esEl('div','es-title');
  const h=esEl('h1');h.textContent=head?head.textContent:'';row.append(h);head?.remove();
  const seg=esEl('div','es-seg');seg.setAttribute('role','group');
  for(const [value,en,ar] of labels){
    const b=esEl('button','');b.type='button';b.dataset.value=value;b.textContent=esT(en,ar);
    b.onclick=()=>{if(typeSelect.value===value||typeSelect.disabled)return;typeSelect.value=value;typeSelect.dispatchEvent(new Event('change',{bubbles:true}));typeSelect.dispatchEvent(new Event('input',{bubbles:true}));};
    seg.append(b);
  }
  row.append(seg);form.querySelector(':scope > .es-actions').after(row);
  const paint=()=>seg.querySelectorAll('button').forEach(b=>{b.classList.toggle('on',b.dataset.value===typeSelect.value);b.setAttribute('aria-pressed',b.dataset.value===typeSelect.value);b.disabled=typeSelect.disabled;});
  paint();return paint;
}
const esLabelOf=(form,name)=>form.querySelector(`[name="${name}"]`)?.closest('label');
function esName(label){
  const text=[...label.childNodes].filter(n=>n.nodeType===3&&n.textContent.trim());
  if(!text.length)return;
  const name=esEl('span','es-lab');text[0].before(name);name.append(...text);
}
function esFields(form,grid,left,right){
  const cols=[esEl('div','es-col'),esEl('div','es-col')];
  [left,right].forEach((names,i)=>{for(const n of names){const l=esLabelOf(form,n);if(!l)continue;l.classList.add('es-f');l.dataset.f=n;esName(l);
    if(l.querySelector('[required]'))l.classList.add('es-req');cols[i].append(l);}});
  // Anything another module added to the grid stays, at the end of the right column.
  for(const l of [...grid.children]){l.classList.add('es-f');esName(l);cols[1].append(l);}
  grid.className='es-fields';grid.append(...cols);
}
function esTabs(form,tabs){
  const bar=esEl('div','es-tabs');bar.setAttribute('role','tablist');
  const show=i=>{tabs.forEach((t,j)=>{t.panel.hidden=j!==i;t.btn.classList.toggle('on',j===i);t.btn.setAttribute('aria-selected',j===i);});};
  tabs.forEach((t,i)=>{t.btn=esEl('button','');t.btn.type='button';t.btn.setAttribute('role','tab');t.btn.textContent=t.label;t.btn.onclick=()=>show(i);bar.append(t.btn);});
  // A required box on a hidden tab must come into view when saving stops on it.
  form.addEventListener('invalid',e=>{const i=tabs.findIndex(t=>t.panel.contains(e.target));if(i>=0)show(i);},true);
  show(0);return bar;
}
/* Description boxes wrap and grow; the text itself stays one line, as before. */
function esWrapText(input){
  if(!input||input.tagName==='TEXTAREA')return input;
  const t=document.createElement('textarea');
  for(const a of input.attributes)if(!['type','value','list'].includes(a.name))t.setAttribute(a.name,a.value);
  t.rows=1;t.value=input.value;t.defaultValue=input.defaultValue;
  t.addEventListener('keydown',e=>{if(e.key==='Enter')e.preventDefault();});
  t.addEventListener('input',()=>{if(/[\r\n]/.test(t.value))t.value=t.value.replace(/[\r\n]+/g,' ');esGrow(t);});
  input.replaceWith(t);return t;
}
function esGrow(t){if(!t.offsetParent)return;t.style.height='auto';t.style.height=Math.max(36,t.scrollHeight+2,Number(t.dataset.min)||0)+'px';}
const esGrowAll=root=>root.querySelectorAll('textarea.es-grow').forEach(esGrow);
function esResizer(state,k,apply){
  const h=esEl('span','es-cr');h.tabIndex=0;h.setAttribute('role','separator');h.setAttribute('aria-orientation','vertical');
  h.setAttribute('aria-label',esT('Resize column','تغيير عرض العمود')+' '+esT(ES_COLS[k][0],ES_COLS[k][1]));
  const dir=()=>getComputedStyle(h).direction==='rtl'?-1:1;
  const set=w=>{state.prefs.w[k]=Math.round(Math.max(ES_COLS[k][3],Math.min(900,w)));apply();};
  const now=()=>h.parentElement.getBoundingClientRect().width;
  h.onpointerdown=e=>{e.preventDefault();const x=e.clientX,w=now();h.setPointerCapture(e.pointerId);h.classList.add('on');
    h.onpointermove=m=>set(w+(m.clientX-x)*dir());
    h.onpointerup=h.onpointercancel=()=>{h.onpointermove=null;h.classList.remove('on');esKeep(state.kind,state.prefs);};};
  h.onkeydown=e=>{const d={ArrowRight:1,ArrowLeft:-1}[e.key];if(!d)return;e.preventDefault();set(now()+d*10*dir());esKeep(state.kind,state.prefs);};
  h.ondblclick=()=>{const g=document.createElement('canvas').getContext('2d');g.font='14px Inter, Segoe UI, Arial';
    const texts=[...state.cells(k)].flatMap(c=>[...c.querySelectorAll('input,select,textarea,.es-amt')]).map(x=>x.tagName==='SELECT'?x.selectedOptions[0]?.text||'':x.value??x.textContent);
    set(Math.min(600,Math.max(g.measureText(esT(ES_COLS[k][0],ES_COLS[k][1])).width+36,...texts.map(t=>g.measureText(t).width+48))));esKeep(state.kind,state.prefs);};
  return h;
}
/* Dragging a row's bottom edge makes it taller; double-click goes back to fitting the text. */
function esRowGrip(row){
  const h=esEl('span','es-rr');
  const boxes=()=>row.querySelectorAll('textarea.es-grow');
  h.onpointerdown=e=>{e.preventDefault();const y=e.clientY,s=boxes()[0]?.offsetHeight||36;h.setPointerCapture(e.pointerId);
    h.onpointermove=m=>{boxes().forEach(t=>t.dataset.min=Math.max(36,Math.min(400,s+m.clientY-y)));boxes().forEach(esGrow);};
    h.onpointerup=h.onpointercancel=()=>{h.onpointermove=null;};};
  h.ondblclick=()=>{boxes().forEach(t=>{delete t.dataset.min;esGrow(t);});};
  return h;
}
function esColumnsMenu(state,choices,apply){
  const wrap=esEl('div','es-colmenu'),btn=esEl('button','ghost');btn.type='button';btn.textContent=esT('Columns','الأعمدة')+' ▾';btn.setAttribute('aria-expanded','false');
  const pop=esEl('div','es-pop');pop.hidden=true;
  const draw=()=>{pop.innerHTML='';
    for(const [k,label] of choices()){const l=esEl('label','es-check');const c=esEl('input');c.type='checkbox';c.checked=state.visible(k);
      c.onchange=()=>{state.prefs.show[k]=c.checked;esKeep(state.kind,state.prefs);apply();draw();};l.append(c,' '+label);pop.append(l);}
    const reset=esEl('button','ghost');reset.type='button';reset.textContent=esT('Reset sizes','إعادة الأحجام');
    reset.onclick=()=>{state.prefs.w={};esKeep(state.kind,state.prefs);state.form.querySelectorAll('textarea.es-grow').forEach(t=>delete t.dataset.min);apply();};
    pop.append(reset,esEl('p','es-hint',esc(esT('Drag a column edge or a row edge to resize. Double-click to fit the text.','اسحب حافة العمود أو السطر لتغيير الحجم. انقر مرتين لملاءمة النص.'))));};
  btn.onclick=()=>{pop.hidden=!pop.hidden;btn.setAttribute('aria-expanded',!pop.hidden);if(!pop.hidden)draw();};
  wrap.addEventListener('keydown',e=>{if(e.key==='Escape'){pop.hidden=true;btn.setAttribute('aria-expanded','false');btn.focus();}});
  // A click anywhere else closes the list.
  const away=e=>{if(!wrap.isConnected)return document.removeEventListener('pointerdown',away,true);if(!pop.hidden&&!wrap.contains(e.target)){pop.hidden=true;btn.setAttribute('aria-expanded','false');}};
  document.addEventListener('pointerdown',away,true);
  // Choosing what to see is not a change to the document: it must not count as unsaved typing.
  for(const type of ['input','change'])wrap.addEventListener(type,e=>e.stopPropagation());
  wrap.append(btn,pop);return wrap;
}
const esMoney=n=>`<bdi>${esc(fmt(n))} ${esc(esT('SAR','ر.س'))}</bdi>`;
const esTotalsHtml=rows=>rows.map(([label,value,main])=>`<div class="${main?'es-g1':''}"><span>${esc(label)}</span><b>${esMoney(value)}</b></div>`).join('');

/* ---- quotation ---- */
const ES_LF={'lf-item':'desc','lf-desc':'desc','lf-ar':'ar','lf-machine':'desc','lf-brand':'brand','lf-lead':'brand','lf-uom':'uom','lf-qty':'qty',
  'lf-basis':'per','lf-hours':'per','lf-month':'rate','lf-price':'price','lf-mob':'mob','lf-discount':'disc','lf-tax':'vat','lf-reason':'vat','lf-account':'acc'};
const ES_QT_ORDER=['desc','ar','brand','uom','qty','per','rate','price','mob','disc','vat','acc','amt','act'];
// One line's net before VAT, as createQuotation works it out: discounted price (or rental rate) and then mob / demob.
function esQuoteLine(row){
  const v=s=>row.querySelector(s)?.value||'',disc=Number(v('.ldisc'))||0,qty=Number(v('.lq'))||0;
  let price=Number(v('.lp'))||0;
  if(disc>0&&disc<=100){
    let rate={};try{rate=v('.lmr')?rentalReadRate(row):{};}catch{}
    const hours=rate.rateBasis?RENTAL_HOURS[rate.rateBasis]||Number(rate.rateHours)||0:0;
    price=hours>0?r6(r2(Number(rate.rateAmount)*(1-disc/100))/hours):r6(price*(1-disc/100));
  }
  const mob=r2(Number(v('.lm'))||0),net=r2(qty*price),cat=v('.lc')||'S';
  return {net:r2(net+mob),vat:r2((net+mob)*(CATRATE[cat]||0))};
}
function esQuoteTotals(form){
  let net=0,vat=0;
  if(form.elements.useTs?.checked){
    for(const r of form.querySelectorAll('#qtTs .tsrow')){const a=r2((Number(r.querySelector('[name=tsq]').value)||0)*(Number(r.querySelector('[name=tsr]').value)||0));net+=a;vat+=r2(a*CATRATE.S);}
  }else for(const row of form.querySelectorAll('#qtL .line')){
    const l=esQuoteLine(row),out=row.querySelector('.es-amt');if(out)out.textContent=fmt(l.net);
    if(row.querySelector('.ld')?.value.trim()||Number(row.querySelector('.lp')?.value)){net+=l.net;vat+=l.vat;}
  }
  const t=form.elements.qkind.value==='MT'?r2(Number(form.elements.transport?.value)||0):0;
  net=r2(net+t);vat=r2(vat+t*CATRATE.S);
  return {net,vat,total:r2(net+vat)};
}
function esQuoteRow(state,row){
  if(row.dataset.es)return;row.dataset.es='1';
  const cells={};for(const k of ES_QT_ORDER){cells[k]=esEl('div','es-c es-c-'+k);cells[k].dataset.col=k;}
  for(const f of [...row.querySelectorAll(':scope > .line-field')]){
    const cls=[...f.classList].find(c=>ES_LF[c]);
    (cells[ES_LF[cls]]||cells.desc).append(f);
  }
  const remove=row.querySelector(':scope > .line-remove');
  const dup=esEl('button','es-ib es-dup','⧉');dup.type='button';dup.title=esT('Duplicate line','تكرار السطر');dup.setAttribute('aria-label',dup.title);
  dup.onclick=()=>esQuoteDuplicate(row);
  if(remove){remove.classList.add('es-ib');remove.title=esT('Remove line','حذف السطر');remove.setAttribute('aria-label',remove.title);
    remove.removeAttribute('onclick');remove.onclick=()=>{const box=row.parentElement;row.remove();if(!box.querySelector('.line'))addLine('qtL');box.dispatchEvent(new Event('input',{bubbles:true}));};}
  cells.act.append(dup,...(remove?[remove]:[]));
  cells.amt.append(esEl('span','es-cap',esc(esT('Amount','المبلغ'))),esEl('div','es-amt'));
  for(const s of ['.ld','.lda']){const t=esWrapText(cells[s==='.ld'?'desc':'ar'].querySelector(s));t?.classList.add('es-grow');}
  row.append(...ES_QT_ORDER.map(k=>cells[k]),esRowGrip(row));
}
function esQuoteDuplicate(row){
  const values=[...row.querySelectorAll('input,select,textarea')].map(x=>[x.classList[0],x.value,x.disabled]);
  addLine('qtL');const box=row.parentElement,copy=box.lastElementChild;esQuoteRow(copy._esState,copy);
  row.after(copy);
  for(const [cls,value,disabled] of values){const x=cls&&copy.querySelector('.'+cls);if(!x)continue;
    if(x.tagName==='SELECT'&&value&&![...x.options].some(o=>o.value===value))x.add(new Option(value,value));x.value=value;x.disabled=disabled;}
  box.dispatchEvent(new Event('input',{bubbles:true}));
}
function esQuote(form){
  const card=form.closest('.card');if(!card)return;
  form.dataset.es='qt';form.classList.add('es-form');card.classList.add('es-card');
  const kind=form.elements.qkind,box=form.querySelector('#qtL'),grid=form.querySelector(':scope > .grid');
  const ed=draft.qtEdit?S.quotations.find(q=>q.id===draft.qtEdit):null;
  const status=ed?docStatus(ed):'draft';
  esActions(form,esSteps([['Draft','مسودة'],['In review','قيد المراجعة'],['Approved','معتمد']],status==='review'?1:['approved','accepted','sent'].includes(status)?2:0));
  const paintSeg=esTitle(form,card,kind,[['EQ','Equipment rental','تأجير معدات'],['MT','Material supply','توريد مواد']]);
  const intro=card.querySelector(':scope > p.muted');if(intro)form.querySelector(':scope > .es-title').after(intro);
  const typeLabel=kind.closest('label'),transport=esLabelOf(form,'transport'),vatShow=esLabelOf(form,'vatShow');
  const holder=esEl('div','es-hidden');holder.hidden=true;holder.append(typeLabel);form.append(holder);
  const opts=esEl('div','es-opts');if(transport){transport.classList.add('es-f');esName(transport);opts.append(transport);}if(vatShow){vatShow.classList.add('es-sw');opts.append(vatShow);}
  esFields(form,grid,['customerId','attention','subject','payTerms'],['date','validUntil','contactIdx','note']);

  const state={kind:'qt',prefs:esPrefs('qt'),form};
  const has=sel=>[...box.querySelectorAll('.line')].some(r=>{const v=r.querySelector(sel)?.value;return v&&Number(v)!==0;});
  // The design's columns for each type; a column that holds a value is never hidden.
  const filled={ar:()=>has('.lda'),acc:()=>has('.la'),brand:()=>has('.lb')||has('.llt'),per:()=>has('.lmr'),rate:()=>has('.lmr'),mob:()=>has('.lm')};
  state.visible=k=>{
    if(filled[k]?.())return true;
    if(k in state.prefs.show)return !!state.prefs.show[k];
    const mt=kind.value==='MT';
    if(k==='ar'||k==='acc')return false;
    if(k==='brand')return mt;
    if(['per','rate','mob'].includes(k))return !mt;
    return true;
  };
  state.cells=k=>box.querySelectorAll('.es-c-'+k);

  const linesPanel=esEl('div','es-panel'),termsPanel=esEl('div','es-panel es-terms');
  const head=esEl('div','es-head'),scroll=esEl('div','es-scroll'),table=esEl('div','es-grid');
  const apply=()=>{
    const cols=ES_QT_ORDER.filter(k=>k==='amt'||k==='act'||k==='desc'||state.visible(k));
    const width=k=>esWidth(state.prefs,k);
    // Description takes the free space until its width is set by hand.
    table.style.setProperty('--es-cols','36px '+cols.map(k=>k==='desc'&&!state.prefs.w.desc?`minmax(${width(k)}px,1fr)`:width(k)+'px').join(' '));
    for(const k of ES_QT_ORDER){const on=cols.includes(k);table.querySelectorAll('.es-c-'+k+',.es-h-'+k).forEach(c=>c.hidden=!on);}
    esGrowAll(table);
  };
  head.append(esEl('span','es-h es-no','#'));
  for(const k of ES_QT_ORDER){const h=esEl('span','es-h es-h-'+k,esc(esT(ES_COLS[k][0],ES_COLS[k][1])));if(k!=='act')h.append(esResizer(state,k,apply));head.append(h);}
  const linesTitle=box.previousElementSibling?.previousElementSibling?.previousElementSibling?.matches('h3')?box.previousElementSibling.previousElementSibling.previousElementSibling:[...form.querySelectorAll(':scope > h3')].pop();
  form.querySelector(':scope > .row.hdr')?.remove();linesTitle?.remove();
  const units=form.querySelector('datalist');
  const add=box.nextElementSibling;add.classList.add('es-add');add.querySelector('button')?.classList.add('es-link');
  const useTs=form.elements.useTs.closest('label'),tsBox=form.querySelector('#qtTsBox');useTs.classList.add('es-sw');
  const bar=esEl('div','es-bar2');bar.append(useTs,esColumnsMenu(state,()=>[
    ['ar',esT('Arabic description','الوصف بالعربية')],['acc',esT('Account','الحساب')],['brand',esT('Brand / lead time','العلامة / مدة التوريد')],
    ['per',esT('Rate per','السعر لكل')],['rate',esT('Rental rate','سعر التأجير')],['mob',esT('Mob / demob','التعبئة والإنهاء')]],()=>{apply();}));
  const totals=esEl('div','es-tots'),foot=esEl('div','es-foot');foot.append(opts,totals);
  const revision=form.elements.asRevision?.closest('label');
  const conditions=form.elements.conditions.closest('label'),terms=form.querySelector('#qtTermsEd'),hidden=form.elements.termEdits;
  box.before(bar,tsBox);scroll.append(table);tsBox.after(scroll);table.append(head,box);
  linesPanel.append(bar,tsBox,scroll,add,foot);if(units)linesPanel.append(units);
  termsPanel.append(terms,conditions,hidden);
  const tabs=[{label:esT('Quotation lines','أسطر العرض'),panel:linesPanel},{label:esT('Terms and conditions','الشروط والأحكام'),panel:termsPanel}];
  const tabBar=esTabs(form,tabs);form.querySelector(':scope > .es-fields').after(tabBar,linesPanel,termsPanel);
  if(revision){revision.classList.add('es-sw');foot.before(revision);}
  tabBar.addEventListener('click',()=>{esGrowAll(form);const d=terms.querySelector('details');if(d)d.open=true;});

  let last='';
  const refresh=()=>{
    if(!form.isConnected)return;
    box.querySelectorAll(':scope > .line').forEach(r=>{r._esState=state;esQuoteRow(state,r);});
    box.querySelectorAll(':scope > .line').forEach((r,i)=>r.dataset.no=i+1);
    const ts=form.elements.useTs.checked,mt=kind.value==='MT';
    scroll.hidden=add.hidden=ts;if(transport)transport.hidden=!mt;
    const sig=[kind.value,box.children.length,...ES_QT_ORDER.map(k=>state.visible(k)?1:0)].join();
    if(sig!==last){last=sig;apply();}
    box.querySelectorAll('.lf-machine').forEach(f=>f.hidden=!state.visible('per')&&!f.querySelector('select')?.value);
    paintSeg();
    const t=esQuoteTotals(form);
    totals.innerHTML=form.elements.vatShow.checked
      ?esTotalsHtml([[esT('Subtotal before VAT','المجموع قبل الضريبة'),t.net],[esT('VAT 15%','ضريبة 15%'),t.vat],[esT('Grand total','الإجمالي الكلي'),t.total,true]])
      :esTotalsHtml([[esT('Total before VAT','الإجمالي قبل الضريبة'),t.net,true]])+`<small class="es-hint">${esc(esT('The printed quotation shows the total before VAT.','يظهر في العرض المطبوع الإجمالي قبل الضريبة.'))}</small>`;
    const rows=terms.querySelectorAll('.qte-row');
    tabs[1].btn.textContent=tabs[1].label+(rows.length?` (${terms.querySelectorAll('.qte-row:not(.qte-off)').length})`:'');
    const d=terms.querySelector('details');if(d&&!d.open)d.open=true;
  };
  esWatch(form,refresh);
}

/* ---- sales order ---- */
const ES_SO_ORDER=['desc','uom','qty','price','vat','acc','amt','act'];
function esOrderRow(state,tr){
  if(tr.dataset.es)return;tr.dataset.es='1';
  const td={},cell=name=>tr.querySelector(`[name="${name}"]`)?.closest('td');
  td.desc=cell('desc');const product=cell('itemId');td.uom=cell('unit');td.qty=cell('qty');td.price=cell('price');td.acc=cell('account');td.vat=cell('cat');
  td.act=tr.lastElementChild;
  if(!td.desc||!product)return;
  const desc=esWrapText(td.desc.querySelector('[name=desc]')),ar=td.desc.querySelector('[name=descAr]');
  desc.classList.add('es-grow');desc.placeholder=esT('Description','الوصف');
  // The product sits above the description, as in the design.
  const pick=esEl('div','es-prod');pick.append(esEl('small','es-sub',esc(esT('Product','المنتج'))),...product.childNodes);desc.before(pick);product.remove();
  ar.classList.add('es-ar');
  td.amt=esEl('td');td.amt.append(esEl('div','es-amt'));
  const remove=td.act.querySelector('button');
  const dup=esEl('button','es-ib es-dup','⧉');dup.type='button';dup.title=esT('Duplicate line','تكرار السطر');dup.setAttribute('aria-label',dup.title);dup.onclick=()=>esOrderDuplicate(state,tr);
  if(remove){remove.textContent='✕';remove.className='es-ib';remove.title=esT('Remove line','حذف السطر');remove.setAttribute('aria-label',remove.title);
    const old=remove.onclick;remove.removeAttribute('onclick');remove.onclick=e=>{const body=tr.parentElement;old?old.call(remove,e):tr.remove();if(!body.querySelector('tr'))wfAddLine('so');body.dispatchEvent(new Event('input',{bubbles:true}));};}
  td.act.prepend(dup);
  for(const k of ES_SO_ORDER){const c=td[k];if(!c)continue;c.classList.add('es-c','es-c-'+k);c.dataset.col=k;c.dataset.l=esT(ES_COLS[k][0],ES_COLS[k][1]);if(k==='price')c.dataset.l=esT('Rate','السعر');c.append(esRowGrip(tr));tr.append(c);}
}
function esOrderDuplicate(state,tr){
  const body=tr.parentElement,values=[...tr.querySelectorAll('input,select,textarea')].filter(x=>x.name&&x.name!=='lid').map(x=>[x.name,x.value,x.disabled]);
  wfAddLine('so');const copy=body.lastElementChild;esOrderRow(state,copy);tr.after(copy);
  for(const [name,value,disabled] of values){const x=copy.querySelector(`[name="${name}"]`);if(!x)continue;
    if(x.tagName==='SELECT'&&value&&![...x.options].some(o=>o.value===value))x.add(new Option(value,value));x.value=value;x.disabled=disabled;}
  const rate=tr.querySelector('.rent-rate'),to=copy.querySelector('.rent-rate');
  if(rate&&to){to.hidden=rate.hidden;const a=[...rate.querySelectorAll('label')],b=[...to.querySelectorAll('label')];a.forEach((l,i)=>{if(b[i])b[i].hidden=l.hidden;});}
  body.dispatchEvent(new Event('input',{bubbles:true}));
}
function esOrderTotals(form){
  let net=0,vat=0;
  for(const tr of form.querySelectorAll('#wfLines tr')){
    const v=n=>tr.querySelector(`[name="${n}"]`)?.value||'',a=r2((Number(v('qty'))||0)*(Number(v('price'))||0)),out=tr.querySelector('.es-amt');
    if(out)out.textContent=fmt(a);
    net+=a;vat+=r2(a*(CATRATE[v('cat')]||0));
  }
  return {net:r2(net),vat:r2(vat),total:r2(net+vat)};
}
function esOrder(form){
  const card=form.closest('.card'),body=form.querySelector('#wfLines');if(!card||!body||!form.elements.plannedFrom)return;
  form.dataset.es='so';form.classList.add('es-form');card.classList.add('es-card');
  const kind=form.elements.kind,grid=form.querySelector(':scope > .grid');
  const so=form.elements.editId.value?S.salesOrders.find(x=>x.id===form.elements.editId.value):null;
  const invoiced=so&&(S.invoices||[]).some(i=>i.soId===so.id&&!i.creditedBy);
  const actions=[...form.querySelectorAll(':scope > .actions')].pop();actions?.querySelector('button[type=submit]')?.setAttribute('value','save');
  esActions(form,esSteps([['Draft','مسودة'],['Confirmed','مؤكد'],['Invoiced','مفوتر']],invoiced?2:so&&wfConfirmed(so)?1:0));
  const paintSeg=esTitle(form,card,kind,[['service','Equipment rental','تأجير معدات'],['materials','Material supply','توريد مواد']]);
  const typeLabel=kind.closest('label');typeLabel.classList.add('es-typefield');
  const quote=esLabelOf(form,'quotationLink'),po=esLabelOf(form,'existingPurchase');
  const links=esEl('div','es-panel'),note=esEl('p','es-note',esc(esT('Both are optional. The quotation is a price reference only. The purchase order is linked when the order is confirmed.','كلاهما اختياري. عرض السعر مرجع للسعر فقط. يُربط أمر الشراء عند تأكيد الطلب.')));
  const lk=esEl('div','es-lk');for(const l of [quote,po])if(l){l.classList.add('es-f');esName(l);lk.append(l);}links.append(note,lk);
  // The order type stays required: its list is kept in the form, and the buttons beside the title set it.
  const holder=esEl('div','es-typeholder');holder.append(typeLabel);
  esFields(form,grid,['customerId','date','plannedFrom','payTerms'],['projectName','site','salesPersonUser','note']);
  form.querySelector('.es-title').after(holder);

  const state={kind:'so',prefs:esPrefs('so'),form};
  state.visible=k=>{
    if(k==='acc')return state.prefs.show.acc===true||[...body.querySelectorAll('[name=account]')].some(x=>x.value);
    if(k==='ar')return state.prefs.show.ar===true;
    return true;
  };
  const table=body.closest('table'),tableWrap=table.parentElement;let linesWrap=tableWrap;while(linesWrap.parentElement!==form)linesWrap=linesWrap.parentElement;
  state.cells=k=>table.querySelectorAll('.es-c-'+k);
  table.classList.add('es-table');linesWrap.classList.add('es-scroll');
  const colgroup=esEl('colgroup'),thead=table.tHead||table.createTHead();thead.innerHTML='';
  const hr=thead.insertRow();hr.append(esEl('th','es-no','#'));colgroup.append(esEl('col','es-colno'));
  const apply=()=>{
    const cols=ES_SO_ORDER.filter(k=>k!=='acc'||state.visible('acc'));
    let used=36;for(const k of cols){const w=esWidth(state.prefs,k);colgroup.querySelector('[data-col='+k+']').style.width=w+'px';used+=w;}
    const free=linesWrap.clientWidth-2-used;
    if(!state.prefs.w.desc&&free>0){colgroup.querySelector('[data-col=desc]').style.width=esWidth(state.prefs,'desc')+free+'px';used+=free;}
    table.style.width=used+'px';
    for(const k of ES_SO_ORDER){const on=cols.includes(k);colgroup.querySelector('[data-col='+k+']').style.display=on?'':'none';table.querySelectorAll('.es-c-'+k+',.es-h-'+k).forEach(c=>c.hidden=!on);}
    const arabic=state.visible('ar');body.querySelectorAll('[name=descAr]').forEach(x=>x.hidden=!arabic&&!x.value);
    esGrowAll(table);
  };
  for(const k of ES_SO_ORDER){const col=esEl('col');col.dataset.col=k;colgroup.append(col);
    const th=esEl('th','es-h es-h-'+k,esc(k==='price'?esT('Rate','السعر'):esT(ES_COLS[k][0],ES_COLS[k][1])));if(k!=='act')th.append(esResizer(state,k,apply));hr.append(th);}
  table.querySelector('colgroup')?.remove();table.prepend(colgroup);

  const add=[...form.querySelectorAll('button')].find(b=>(b.getAttribute('onclick')||'').startsWith('wfAddLine'));add.classList.add('es-link');add.textContent='+ '+esT('Add line','إضافة سطر');
  const conditions=form.elements.conditions.closest('label');conditions.classList.add('es-cond');
  const lines=esEl('div','es-panel'),bar=esEl('div','es-bar2'),totals=esEl('div','es-tots');
  linesWrap.classList.add('es-linewrap');linesWrap.removeAttribute('style');
  bar.append(esEl('span','es-grow-space'),esColumnsMenu(state,()=>[['ar',esT('Arabic description','الوصف بالعربية')],['acc',esT('Account','الحساب')]],()=>apply()));
  const units=form.querySelector('datalist#commercialUnitChoices');
  linesWrap.before(lines);lines.append(bar,linesWrap,add,totals,conditions);if(units)lines.append(units);
  const tabs=[{label:esT('Order lines','أسطر الطلب'),panel:lines},{label:esT('Linked documents','المستندات المرتبطة'),panel:links}];
  const tabBar=esTabs(form,tabs);lines.before(tabBar);lines.after(links);
  tabBar.addEventListener('click',()=>apply());

  let last='';
  const refresh=()=>{
    if(!form.isConnected)return;
    body.querySelectorAll(':scope > tr').forEach((tr,i)=>{esOrderRow(state,tr);if(tr.firstElementChild)tr.dataset.no=i+1;
      let no=tr.querySelector(':scope > .es-no');if(!no){no=esEl('td','es-no');tr.prepend(no);}no.textContent=i+1;});
    const sig=[body.children.length,state.visible('acc'),state.visible('ar'),Math.round(linesWrap.clientWidth)].join();
    if(sig!==last){last=sig;apply();}
    body.querySelectorAll('.rent-line').forEach(f=>f.hidden=kind.value==='materials'&&!f.querySelector('[name=unitId]')?.value);
    paintSeg();
    const t=esOrderTotals(form);
    totals.innerHTML=esTotalsHtml([[esT('Before VAT','قبل الضريبة'),t.net],[esT('VAT 15%','ضريبة 15%'),t.vat],[esT('Total','الإجمالي'),t.total,true]]);
  };
  esWatch(form,refresh);
}

/* Redraw after typing, after another module fills the form, and after lines are added or removed. */
function esWatch(form,refresh){
  let queued=false;
  const later=()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;refresh();});};
  form.addEventListener('input',e=>{later();if(e.target.matches('textarea.es-grow'))esGrow(e.target);});
  form.addEventListener('change',later);form.addEventListener('click',later);form.addEventListener('es-resize',later);
  const own='.es-tots,.es-amt,.es-pop,.es-tabs,.es-seg';
  new MutationObserver(list=>{if(list.some(m=>!m.target.closest?.(own)))later();}).observe(form,{childList:true,subtree:true});
  refresh();
  // Values put in by code (editing a saved document) arrive without an event.
  requestAnimationFrame(refresh);setTimeout(refresh,60);
  if(typeof ResizeObserver==='function'){let w=0;new ResizeObserver(([e])=>{if(Math.abs(e.contentRect.width-w)>1){w=e.contentRect.width;form.dispatchEvent(new Event('es-resize'));esGrowAll(form);}}).observe(form);}
}
function esEnhance(){
  const q=document.querySelector('form[onsubmit="return saveQT(event)"]');if(q&&!q.dataset.es)esQuote(q);
  const s=document.getElementById('wfOrderForm');if(s&&!s.dataset.es&&(s.getAttribute('onsubmit')||'').includes("'so'"))esOrder(s);
}
{
  const app=document.getElementById('app');
  if(app&&typeof MutationObserver==='function'){new MutationObserver(()=>{try{esEnhance();}catch(e){console.error('entry screen layout',e);}}).observe(app,{childList:true,subtree:true});}
}
