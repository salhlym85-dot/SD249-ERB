/* Quotation terms per quotation (owner, 27 Dec 2026).
   The terms printed on a quotation are the standard terms of its type (settings) plus its own conditions. On the
   quotation form each standard clause is listed: tick it off to leave it out of this quotation, or change its text for
   this quotation only. Quick clauses (fuel, food, accommodation, operator, working hours, and the company's own list in
   the quotation settings) are added with one click; a clause with the same title replaces the one already there, so
   "Fuel: on us" and "Fuel: by the client" never print together. The standard terms in settings never change here, and
   the validity date, payment terms and transport clause still follow the quotation. */
const qteT=(en,ar)=>ERPText.language==='ar'?ar:en;
const qteTitle=text=>{const s=String(text||'').trim(),i=s.indexOf(':');return (i>0&&i<70?s.slice(0,i):s.slice(0,40)).trim().toLowerCase();};
const QTE_QUICK=[
  ['Fuel: Diesel for the equipment is provided by SUMOU (on us).','الديزل علينا'],
  ['Fuel: Diesel for the equipment shall be provided by the Client.','الديزل على العميل'],
  ['Food: Operator meals are provided by SUMOU (on us).','الأكل علينا'],
  ['Food: Operator meals shall be provided by the Client.','الأكل على العميل'],
  ['Accommodation: Operator accommodation is provided by SUMOU (on us).','السكن علينا'],
  ['Accommodation: Operator accommodation shall be provided by the Client.','السكن على العميل'],
  ['Operator: The equipment is supplied with a qualified operator.','مع مشغّل'],
  ['Working Hours: 10 hours per day, 26 days per month. Additional hours are charged at the same hourly rate.','ساعات العمل']
];
function qteQuick(){
  const own=String(qtCfg().quickClauses||'').split(/\r?\n/).map(x=>x.trim()).filter(x=>x.includes(':')).map(x=>[x,x.slice(0,x.indexOf(':')).trim()]);
  return [...QTE_QUICK,...own];
}
// Only well-formed edits are kept: {title:{off:true}} or {title:{text:'...'}}.
function qteClean(v){
  let o=v;if(typeof v==='string'){try{o=v.trim()?JSON.parse(v):{};}catch{o={};}}
  const out={};if(!o||typeof o!=='object'||Array.isArray(o))return out;
  for(const [k,e] of Object.entries(o)){if(!e||typeof e!=='object')continue;const key=String(k).slice(0,80).toLowerCase();
    if(e.off===true)out[key]={off:true};else if(typeof e.text==='string'&&e.text.trim())out[key]={text:e.text.trim().slice(0,2000)};}
  return out;
}
// Applied by the print layout to the standard clauses of a quotation.
function qteApply(d,items){
  const edits=d&&d.termEdits;if(!edits||!Object.keys(edits).length)return items;
  return items.flatMap(text=>{const e=edits[qteTitle(text)];if(!e)return [text];if(e.off)return [];return [e.text];});
}
const qteStandard=kind=>{const c=qtCfg(),text=kind==='MT'?(String(c.materialTerms||'').trim()||(typeof QT_MT_TERMS!=='undefined'?QT_MT_TERMS:'')):c.terms;
  return commercialTermItems(quotationTermsAndClosing(text,[...(c.contacts||[])]).terms);};

/* ---- the panel on the quotation form ---- */
function qteForm(){return document.querySelector('form[onsubmit="return saveQT(event)"]');}
function qteRead(f){return qteClean(f?.elements.termEdits?.value||'');}
function qteWrite(f,edits){if(f?.elements.termEdits)f.elements.termEdits.value=JSON.stringify(edits);}
function qteRender(){
  const f=qteForm(),box=f?.querySelector('#qtTermsEd');if(!box)return;
  const kind=f.elements.qkind?.value==='MT'?'MT':'EQ',edits=qteRead(f),items=qteStandard(kind);
  const rows=items.map((text,i)=>{const key=qteTitle(text),e=edits[key]||{},on=!e.off,shown=e.text||text;
    return `<li class="qte-row${on?'':' qte-off'}${e.text?' qte-changed':''}" data-qte="${esc(key)}"><label class="qte-on"><input type="checkbox" ${on?'checked':''} onchange="qteToggle(${i},this.checked)" aria-label="${esc(qteT('Print this clause','طباعة هذا البند'))}"></label>
      <div class="qte-body"><div class="qte-text" dir="auto">${esc(shown)}</div>
      <textarea class="qte-edit" rows="3" dir="auto" hidden>${esc(shown)}</textarea></div>
      <span class="qte-tools"><button type="button" class="ghost" data-qte-edit onclick="qteEdit(${i},this)">${esc(qteT('Edit','تعديل'))}</button>${e.text?`<button type="button" class="ghost" data-qte-reset onclick="qteReset(${i})">${esc(qteT('Standard text','النص القياسي'))}</button>`:''}</span></li>`;}).join('');
  const quick=qteQuick().map(([text,label],i)=>`<button type="button" class="ghost qte-chip" data-qte-quick="${i}" title="${esc(text)}" onclick="qteAddQuick(${i})">+ ${esc(ERPText.language==='ar'?label:text.slice(0,text.indexOf(':')).trim()+': '+(text.includes('on us')?'on us':text.includes('Client')?'by the client':'').replace(/: $/,''))}</button>`).join('');
  const changed=Object.keys(edits).length;
  box.innerHTML=`<details class="qte" ${changed?'open':''}><summary><b>${esc(qteT('Terms & conditions of this quotation','شروط وأحكام هذا العرض'))}</b> <span class="muted">${esc(qteT(`${items.length} standard clauses`,`${items.length} بنداً قياسياً`))}${changed?` · ${esc(qteT(`${changed} changed for this quotation`,`${changed} معدّلة لهذا العرض`))}`:''}</span></summary>
    <p class="muted">${esc(qteT('Untick a clause to leave it out, or change its text for this quotation only. The standard terms in settings stay as they are. Validity, payment and transport follow the quotation.','ألغِ تحديد بند لحذفه، أو عدّل نصه لهذا العرض فقط. الشروط القياسية في الإعدادات تبقى كما هي. الصلاحية والدفع والنقل تتبع العرض.'))}</p>
    <ol class="qte-list">${rows}</ol>
    <div class="qte-quick"><b>${esc(qteT('Add a clause','إضافة بند'))}</b> ${quick}</div></details>`;
}
function qteToggle(i,on){
  const f=qteForm(),items=qteStandard(f.elements.qkind?.value==='MT'?'MT':'EQ'),key=qteTitle(items[i]),edits=qteRead(f);
  if(on){if(edits[key]?.off)delete edits[key];}else edits[key]={off:true};
  qteWrite(f,edits);qteRender();
}
function qteEdit(i,btn){
  const row=btn.closest('.qte-row'),ta=row.querySelector('.qte-edit'),txt=row.querySelector('.qte-text');
  if(ta.hidden){ta.hidden=false;txt.hidden=true;btn.textContent=qteT('Done','تم');ta.focus();return;}
  const f=qteForm(),items=qteStandard(f.elements.qkind?.value==='MT'?'MT':'EQ'),key=qteTitle(items[i]),edits=qteRead(f),v=ta.value.trim();
  if(!v||v===items[i])delete edits[key];else edits[key]={text:v};
  qteWrite(f,edits);qteRender();
}
function qteReset(i){
  const f=qteForm(),items=qteStandard(f.elements.qkind?.value==='MT'?'MT':'EQ'),edits=qteRead(f);delete edits[qteTitle(items[i])];
  qteWrite(f,edits);qteRender();
}
// A quick clause goes to this quotation's conditions; one with the same title replaces the one already there.
function qteAddQuick(i){
  const f=qteForm(),ta=f?.elements.conditions,c=qteQuick()[i];if(!ta||!c)return;
  const key=qteTitle(c[0]),lines=String(ta.value||'').split(/\r?\n/).filter(x=>x.trim()&&qteTitle(x)!==key);
  ta.value=[...lines,c[0]].join('\n');ta.dispatchEvent(new Event('input',{bubbles:true}));
  toast(qteT('Clause added to this quotation','أُضيف البند إلى هذا العرض'));
}
function qteInit(){
  const f=qteForm();if(!f||!f.querySelector('#qtTermsEd')||f.dataset.qte)return;
  f.dataset.qte='1';f.elements.qkind?.addEventListener('change',qteRender);qteRender();
}
if(typeof render==='function'){const qteRenderBase=render;render=function(){const out=qteRenderBase.apply(this,arguments);try{qteInit();}catch(e){console.warn('quotation terms',e);}return out;};}
// Editing a quotation brings back its own changes.
if(typeof fillQuotationForm==='function'){const qteFillBase=fillQuotationForm;fillQuotationForm=function(id){
  const out=qteFillBase.apply(this,arguments),q=(S.quotations||[]).find(x=>x.id===id),f=qteForm();
  if(f){qteWrite(f,qteClean(q?.termEdits||{}));qteInit();qteRender();}
  return out;};}
// Saved with the quotation; a revision keeps them.
if(typeof createQuotation==='function'){const qteCreateBase=createQuotation;createQuotation=function(d,existing){
  const q=qteCreateBase.apply(this,arguments);
  if(q){const edits=d&&d.termEdits!==undefined?qteClean(d.termEdits):qteClean(existing?.termEdits||{});
    if(Object.keys(edits).length)q.termEdits=edits;else delete q.termEdits;}
  return q;};}
// The Terms tab of the quotation window shows exactly what prints.
if(typeof qtTerms==='function'){qtTerms=function(q){
  let items=[];try{items=quotationDocumentTerms(q).items;}catch{}
  const n=Object.keys(q.termEdits||{}).length;
  return `<p class="muted">${esc(qteT('As printed on the quotation','كما تُطبع على العرض'))}${n?` · ${esc(qteT(`${n} standard clauses changed for this quotation`,`${n} من البنود القياسية معدّلة لهذا العرض`))}`:''}</p><ol class="qte-print" dir="auto">${items.map(x=>`<li>${esc(x)}</li>`).join('')}</ol>`;};}
// The company's own quick clauses, one per line ("Title: text"), in the quotation settings.
if(typeof saveQTSettings==='function'){const qteSetBase=saveQTSettings;saveQTSettings=function(e){
  const v=e?.target?.elements?.quickClauses?.value;
  const out=qteSetBase.apply(this,arguments);
  if(v!==undefined&&erpModuleWrite('settings')){const text=String(v).split(/\r?\n/).map(x=>x.trim()).filter(x=>x.includes(':')).join('\n').slice(0,4000);
    if((S.settings?.qt?.quickClauses||'')!==text){try{atomicRun(()=>{S.settings={...S.settings,qt:{...(S.settings?.qt||{}),quickClauses:text}};});}catch(x){toast(x.message,true);}}}
  return out;};}
