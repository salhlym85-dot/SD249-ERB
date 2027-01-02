'use strict';
/* New item / service screen in the owner's design (2 Jan 2027). The same screen opens and edits a product.
   Saving, code numbering and account checks stay in addItem; the fields the design adds are kept on the product.
   Duplicate, Archive, Delete and the Sales orders, Machines and Purchases & cost tabs are kept (owner's answer).
   Step 1: these values are saved here. They do not yet fill quotation, order or purchase lines. */
const PD_HRS=[['Hour','ساعة',1],['Day','يوم',10],['Week','أسبوع',60],['Month','شهر',260]];
const PD_UOM=[...PD_HRS.map(h=>[h[0],h[0],h[1]]),['EA','Unit (EA)','وحدة (EA)']];
const PD_MU=['EA','Set','Box','Pack','Kg','g','Ton','Meter','mm','Sq. meter','Sq. foot','Litre','ml','Cubic meter','Cubic foot','Gallon (US)','kWh'];
// Standard sizes, so these units convert without typing anything.
const PD_FAM=[{g:1,kg:1000,ton:1e6},{mm:1,meter:1000},{'sq. meter':1,'sq. foot':.09290304},{ml:1,litre:1000,'cubic meter':1e6,'cubic foot':28316.846592,'gallon (us)':3785.411784}];
const PD_VAT=[['S','Standard 15%','أساسي 15%'],['Z','Zero rated','صفري'],['E','Exempt','معفى'],['O','Out of scope','خارج النطاق']];
const PD_AF={eq:[['income','Income account','حساب الإيراد','Rental invoices to customers','فواتير التأجير للعملاء','revenue'],['expense','Expense account','حساب المصروف','Cost of equipment hired from vendors','تكلفة المعدات المستأجرة من الموردين','expense'],['payable','Payable account','حساب الدائنين','What we owe on vendor bills','المستحق للموردين عن فواتيرهم','liability']],
  mt:[['sales','Sales account','حساب المبيعات','Material invoices to customers','فواتير المواد للعملاء','revenue'],['inventory','Inventory account','حساب المخزون','Value of material bought','قيمة المواد المشتراة','asset'],['expense','Expense account','حساب المصروف','Cost of material sold','تكلفة المواد المباعة','expense'],['payable','Payable account','حساب الدائنين','What we owe on vendor bills','المستحق للموردين عن فواتيرهم','liability']]};
const pdHrs=u=>PD_HRS.find(h=>h[0]===u)?.[2];
let pdA=null,pdSeq=0;
const pdH=(en,ar)=>esc(prT(en,ar)),pdEq=()=>pdA.type==='eq',pdBuySee=()=>canView('po');
const pdStr=n=>Number(n)>0?String(+Number(n).toFixed(6)):'';
const pdAccLabel=code=>{const a=code&&acc(code);return a?`${a.code} · ${a.name}`:code||'';};
const pdAccCode=text=>{const t=String(text||'').trim();if(!t)return '';const a=S.coa.find(x=>`${x.code} · ${x.name}`===t||x.code===t||x.name===t);return a?a.code:null;};
const pdAccList=type=>S.coa.filter(a=>a.type===type&&a.active!==false).map(a=>`${a.code} · ${a.name}`);
const pdSupplier=id=>(S.suppliers||[]).find(x=>x.id===id);
const pdFiles=id=>(S.itemAttachments||[]).filter(f=>f.itemId===id);

/* ---------- state ---------- */
function pdBlankLine(){return {id:++pdSeq,v:'',vid:'',q:'',u:'',p:'',d:'1'};}
function pdNewState(type){
  return {id:'',type,uom:type==='eq'?'Hour':'EA',unit:'EA',rate:'',price:'',cost:'',nameEn:'',nameAr:'',cat:'',barcode:'',vat:'S',reason:'',vatBuy:'S',
    income:'',sales:'',inventory:'',expense:'',payable:'',min:'',reorder:'',track:false,lots:false,serials:false,fav:false,note:'',sdEn:'',sdAr:'',bdEn:'',bdAr:'',
    units:[],other:[],lines:[pdBlankLine()],newFiles:[],gone:[],photo:null,src:{rate:{v:'',h:1,shown:null,ea:''},cost:{v:'',h:1,shown:null,ea:''}},
    tab:'gen',tried:false,err:{},dirty:false};
}
function pdFrom(it){
  const type=it.type==='material'?'mt':'eq',a=pdNewState(type),ac=itemAccounts(it),units=x=>(x||[]).map(u=>({id:++pdSeq,n:u.unit,q:String(u.factor)}));
  const unit=it.unit||'EA',known=PD_UOM.find(u=>u[0].toLowerCase()===String(unit).toLowerCase());
  Object.assign(a,{id:it.id,uom:type==='eq'?(known?known[0]:unit):'EA',unit,nameEn:it.name||'',nameAr:it.nameAr||'',cat:it.category||'',barcode:it.barcode||'',
    vat:it.cat||'S',reason:it.reason||'',vatBuy:it.vatBuy||it.cat||'S',income:pdAccLabel(ac.income),sales:pdAccLabel(it.salesAccount||(type==='mt'?ac.income:'')),inventory:pdAccLabel(ac.inventory),
    expense:pdAccLabel(ac.expense),payable:pdAccLabel(ac.payable),min:pdStr(it.minStock),reorder:pdStr(it.reorderQty),lots:!!it.trackLot,serials:!!it.trackSerial,
    track:it.track??!!(Number(it.minStock)||Number(it.reorderQty)||it.trackLot||it.trackSerial),fav:!!it.favourite,note:it.note||'',
    sdEn:it.sdEn||'',sdAr:it.sdAr||'',bdEn:it.bdEn||'',bdAr:it.bdAr||'',units:units(it.uoms),other:units(it.otherUoms)});
  a[type==='eq'?'rate':'price']=pdStr(it.price);a.cost=pdStr(it.cost);
  // The product's default vendor is the first price line.
  let lines=(it.vendorLines||[]).map(l=>({id:++pdSeq,vid:l.vendorId,v:pdSupplier(l.vendorId)?.name||'',q:pdStr(l.qty),u:l.unit||'',p:l.price===''||l.price==null?'':String(l.price),d:String(l.lead??1)}));
  const dv=it.defaultVendorId&&pdSupplier(it.defaultVendorId);
  if(dv&&lines[0]?.vid!==dv.id){const at=lines.findIndex(l=>l.vid===dv.id);lines.unshift(at>=0?lines.splice(at,1)[0]:{...pdBlankLine(),vid:dv.id,v:dv.name});}
  a.lines=lines.length?lines:[pdBlankLine()];
  a.loaded={price:type==='eq'?a.rate:a.price,cost:a.cost};
  return a;
}
// A saved product is read again on every redraw until the person changes something.
function pdState(id){
  const it=id&&(S.items||[]).find(x=>x.id===id);
  if(!pdA||pdA.id!==(id||'')||it&&!pdA.dirty){const tab=pdA&&pdA.id===(id||'')?pdA.tab:'gen';pdA=it?pdFrom(it):pdNewState(pdA?.id===''?pdA.type:view==='eqtypes'?'eq':ui.app==='inventory'?'mt':'eq');pdA.tab=tab;}
  return pdA;
}

/* ---------- units and prices ---------- */
const pdBase=()=>{const h=PD_HRS.find(h=>h[0]===pdA.uom);return pdEq()?h?prT(h[0],h[1]):pdA.uom:pdA.unit||'—';};
const pdUBase=()=>pdEq()&&pdHrs(pdA.uom)?prT('Hour','ساعة'):pdBase();
// Time units convert by hours from the last typed amount, so nothing is lost by switching back and forth. EA keeps its own.
function pdSetUom(n){
  const o=pdA.uom;if(o===n)return;const was=!!pdHrs(o),now=!!pdHrs(n);
  for(const k of ['rate','cost']){const x=pdA.src[k];if(!was)x.ea=pdA[k];else if(pdA[k]!==x.shown){x.v=pdA[k];x.h=pdHrs(o);}
    if(!now)pdA[k]=x.ea;else{pdA[k]=x.v===''?'':String(+(x.v*pdHrs(n)/x.h).toFixed(6));x.shown=pdA[k];}}
  if(was!==now){const t=pdA.units;pdA.units=pdA.other;pdA.other=t;}
  pdA.uom=n;pdTouch();pdDraw('#f-uom');
}
const pdUsed=l=>!!(l.v||l.p!==''||Number(l.q)),pdLu=l=>l.u||(pdEq()?pdA.uom:pdA.unit);
function pdConv(u){
  const to=pdEq()?pdA.uom:pdA.unit,a=u.trim().toLowerCase(),b=to.trim().toLowerCase();if(a===b)return 1;
  const o=pdA.units.find(x=>x.n.trim().toLowerCase()===a&&Number(x.q)>0);if(o)return Number(o.q)/(pdEq()&&pdHrs(pdA.uom)||1);
  if(pdHrs(u)&&pdHrs(to))return pdHrs(u)/pdHrs(to);const f=PD_FAM.find(f=>f[a]&&f[b]);return f?f[a]/f[b]:null;
}
const pdUname=u=>{const x=PD_UOM.find(x=>x[0]===u);return x?prT(x[1],x[2]):u;};
function pdLineUnits(l){const seen=new Set();return [...(pdEq()?PD_UOM.map(x=>x[0]):[pdA.unit,...PD_MU]),...pdA.units.map(u=>u.n.trim()),pdLu(l)].filter(u=>u&&!seen.has(u.toLowerCase())&&seen.add(u.toLowerCase()));}
function pdNote(l){
  if(!pdUsed(l))return '';const c=pdConv(pdLu(l)),p=Number(l.p),u=esc(pdUname(pdLu(l))),b=esc(pdBase());
  if(c===null)return `<span class="w1">${prT(`${u} is not linked to ${b} yet. Add it on the ${pdEq()?'Units':'Inventory'} tab.`,`${u} غير مرتبطة بـ ${b}. أضفها في تبويب ${pdEq()?'الوحدات':'المخزون'}.`)}</span>`;
  return c!==1&&p>0?`= <bdi>${fmt(p/c)} ${prT('SAR','ر.س')}</bdi> ${prT('per','لكل')} ${b}`:'';
}

/* ---------- checking ---------- */
function pdCheck(){
  const A=pdA,e={},neg=v=>v!==''&&!(Number(v)>=0);
  if(!A.nameEn.trim())e.nameEn=prT('Enter the English name.','أدخل الاسم بالإنجليزية.');
  if(A.vat!=='S'&&!/^VATEX-[A-Z0-9-]+/.test(A.reason.trim()))e.reason=prT('Enter the VATEX code and reason.','أدخل رمز الإعفاء والسبب.');
  if(pdBuySee()){const dup=new Set();for(const l of A.lines){if(!pdUsed(l))continue;const k='l'+l.id,key=[l.v.trim(),pdLu(l),Number(l.q)||0].join('|');
    if(!l.v.trim())e[k]=prT('Choose a vendor.','اختر مورداً.');else if(!pdLineVendor(l))e[k]=prT('Choose the vendor from the list.','اختر المورد من القائمة.');
    else if(['q','p','d'].some(f=>neg(l[f])))e[k]=prT('Quantity, price and lead time cannot be below zero.','لا يمكن أن تكون الكمية أو السعر أو مدة التوريد أقل من صفر.');
    else if(dup.has(key))e[k]=prT('This vendor already has a line with the same quantity and UOM.','يوجد سطر لهذا المورد بنفس الكمية ووحدة القياس.');dup.add(key);}}
  for(const f of PD_AF[A.type])if(pdAccCode(A[f[0]])===null)e[f[0]]=prT('Choose an account from the list.','اختر حساباً من القائمة.');
  if(pdEq()&&!(Number(A.rate)>0))e.rate=prT('Enter the sales price.','أدخل سعر البيع.');
  if(!pdEq()){if(!A.unit.trim())e.unit=prT('Enter the unit.','أدخل الوحدة.');for(const k of ['price',...(A.track?['min','reorder']:[])])if(neg(A[k]))e[k]=prT('Not below zero.','ليس أقل من صفر.');}
  if(neg(A.cost))e.cost=prT('Not below zero.','ليس أقل من صفر.');
  const seen=new Set(pdEq()&&pdHrs(A.uom)?PD_HRS.flatMap(h=>[h[0].toLowerCase(),h[1]]):[(pdEq()?A.uom:A.unit).trim().toLowerCase()]);
  for(const u of A.units){const n=u.n.trim().toLowerCase();if(!n&&!u.q)continue;
    if(!n||!(Number(u.q)>0)||/[=,;]/.test(n)||!/^[0-9]+(\.[0-9]+)?$/.test(String(u.q).trim()))e['u'+u.id]=prT('Enter the unit name and a quantity above zero.','أدخل اسم الوحدة وكمية أكبر من صفر.');
    else if(seen.has(n))e['u'+u.id]=prT('This unit is already used.','هذه الوحدة مستخدمة بالفعل.');seen.add(n);}
  A.err=e;return !Object.keys(e).length;
}
// A line keeps its vendor while the name is unchanged, even when two vendors share a name.
const pdLineVendor=l=>{const kept=pdSupplier(l.vid);if(kept&&kept.name===l.v.trim())return kept;return (S.suppliers||[]).find(x=>x.name===l.v.trim());};
const pdTabOf=k=>k==='nameEn'?'':/^u\d/.test(k)?'units':/^l\d/.test(k)?'buy':{vat:'gen',reason:'gen',vatBuy:'gen',price:'gen',cost:'gen',unit:'gen',rate:'gen',min:'units',reorder:'units'}[k]||'acc';
const pdMissing=()=>PD_AF[pdA.type].filter(f=>!pdA[f[0]]).length;

/* ---------- saving ---------- */
function pdData(it){
  const A=pdA,eq=pdEq(),keep=(k,v)=>it&&A.loaded&&v===A.loaded[k]?it[k]:v===''?0:Number(v);
  const code=k=>pdAccCode(A[k])||'';
  const uoms=A.units.filter(u=>u.n.trim()).map(u=>`${u.n.trim()}=${String(u.q).trim()}`).join(', ');
  const d={code:it?.code||'',name:A.nameEn,nameAr:A.nameAr,type:eq?'rental':'material',category:A.cat,barcode:A.barcode,cat:A.vat,reason:A.reason,unit:eq?A.uom:A.unit.trim(),uoms,keepRates:true,
    // A value the screen does not show for this type stays as it was.
    incomeAccount:eq?code('income'):it?.incomeAccount||'',salesAccount:eq?it?.salesAccount||'':code('sales'),inventoryAccount:eq?it?.inventoryAccount||'':code('inventory'),
    expenseAccount:code('expense'),payableAccount:code('payable'),
    price:keep('price',eq?A.rate:A.price),cost:pdBuySee()?keep('cost',A.cost):it?.cost||0,
    minStock:eq||!A.track?it?.minStock||0:A.min,reorderQty:eq||!A.track?it?.reorderQty||0:A.reorder,trackLot:(A.track?A.lots:!!it?.trackLot)?'on':'',trackSerial:(A.track?A.serials:!!it?.trackSerial)?'on':''};
  if(pdBuySee())d.defaultVendorId=pdLineVendor(A.lines.find(pdUsed)||{vid:'',v:''})?.id||'';
  return d;
}
function pdExtras(){
  const A=pdA,units=x=>x.filter(u=>u.n.trim()&&Number(u.q)>0).map(u=>({unit:u.n.trim().toUpperCase(),factor:Number(u.q)}));
  const out={favourite:A.fav,vatBuy:A.vatBuy,track:!!A.track,note:A.note,sdEn:A.sdEn,sdAr:A.sdAr,bdEn:A.bdEn,bdAr:A.bdAr,otherUoms:units(A.other)};
  if(pdBuySee())out.vendorLines=A.lines.filter(pdUsed).map(l=>({vendorId:pdLineVendor(l).id,qty:Number(l.q)||0,unit:pdLu(l),price:l.p===''?'':Number(l.p),lead:l.d===''?1:Number(l.d),currency:'SAR'}));
  return out;
}
let pdSaving=false;
async function pdSave(andNew){
  if(pdSaving||!prCanWrite())return false;
  const A=pdA;A.tried=true;
  if(!pdCheck()){const k=Object.keys(A.err)[0],t=pdTabOf(k);if(t)A.tab=t;pdDraw(`#f-${k}`);toast(prT('Some fields need your attention.','بعض الحقول تحتاج إلى مراجعة.'),true);return false;}
  const ex=A.id?S.items.find(x=>x.id===A.id):null;if(A.id&&!ex){toast(prT('That item no longer exists','لم يعد هذا الصنف موجوداً'),true);return false;}
  pdSaving=true;
  try{
    const it=atomicRun(()=>{const saved=addItem(pdData(ex),ex);Object.assign(saved,pdExtras());return saved;});
    if(save()===false)return false;
    avDirty=null;A.dirty=false;
    try{
      for(const id of A.gone)S.itemAttachments=(S.itemAttachments||[]).filter(f=>f.id!==id);
      if(A.gone.length)save();
      if(A.photo){const old=pdFiles(it.id).filter(f=>f.role==='photo');await saveWorkspaceFile('itemAttachments',it.id,A.photo.file,{role:'photo'});
        if(old.length){S.itemAttachments=S.itemAttachments.filter(f=>!old.some(o=>o.id===f.id));save();}}
      for(const file of A.newFiles)await saveWorkspaceFile('itemAttachments',it.id,file,{role:'document'});
    }catch(e){toast(prT('The product is saved, but a file was not: ','حُفظ المنتج لكن تعذّر حفظ ملف: ')+e.message,true);}
    toast(ex?prT('Product updated','حُدّث المنتج'):prT('Product added: ','أُضيف المنتج: ')+it.code);
    draft.itemEdit='';
    // Someone who moved on while a file was still uploading is not pulled back.
    if(pdA!==A)return true;
    if(andNew){pdA=pdNewState(A.type);ui.prNew=true;avState('items').open='';render();prWatch();document.getElementById('f-nameEn')?.focus();}
    else{const tab=A.tab;pdA=null;ui.prNew=false;avState('items').open=it.id;render();if(pdA&&tab!==pdA.tab){pdA.tab=tab;render();}}
    return true;
  }catch(e){toast(e.message,true);return false;}
  finally{pdSaving=false;}
}

/* ---------- drawing ---------- */
function pdTouch(){
  pdA.dirty=true;
  // Leaving with unsaved typing asks first, as on the other screens.
  avDirty={save:()=>{pdSave(false);return !pdA?.dirty;},discard:()=>{pdA=null;ui.prNew=false;}};
}
function pdSet(k,v){pdA[k]=v;pdTouch();if(pdA.tried)pdCheck();pdMarks();pdLive();}
function pdLive(){
  const root=document.getElementById('pdRoot');if(!root)return;
  const p=Number(pdEq()?pdA.rate:pdA.price)||0,v=root.querySelector('#inc');
  if(v)v.innerHTML=p>0?`= <bdi>${fmt(p*(pdA.vat==='S'?1+vatRate():1))} ${pdH('SAR','ر.س')}</bdi> ${pdH('incl. VAT','شامل الضريبة')}`:'';
  root.querySelectorAll('[data-base]').forEach(el=>el.textContent=pdBase());root.querySelectorAll('[data-ubase]').forEach(el=>el.textContent=pdUBase());
}
function pdMarks(){
  const root=document.getElementById('pdRoot');if(!root)return;
  root.querySelectorAll('[data-e]').forEach(el=>{const m=pdA.err[el.dataset.e]||'';el.textContent=m;
    if(el.dataset.l){const i=root.querySelector('#lv-'+el.dataset.l);i?.classList.toggle('bad',!!m);i?.setAttribute('aria-invalid',!!m);return;}
    const r=el.closest('.ur');if(r)r.querySelectorAll('input').forEach(i=>i.classList.toggle('bad',!!m));else el.closest('.cpw-f,.v')?.classList.toggle('bad',!!m);});
  root.querySelectorAll('[data-c]').forEach(b=>{const n=Object.keys(pdA.err).filter(k=>pdTabOf(k)===b.dataset.c).length,m=b.dataset.c==='acc'?pdMissing():0;
    b.className='cnt'+(n?' e':'');b.hidden=!n&&!m;b.textContent=n?`${n} ${prT('to fix','للتصحيح')}`:`${m} ${prT('not set','غير محدد')}`;});
}
const pdF=(k,en,ar,h,o={})=>`<div class="cpw-f"><label for="f-${k}">${pdH(en,ar)}${o.req?' <em>*</em>':''}</label><div>${h}${o.tip?`<small class="tip">${esc(o.tip)}</small>`:''}<small data-e="${k}" role="alert"></small></div></div>`;
const pdI=(k,o={})=>`<input id="f-${k}" type="${o.t||'text'}" ${o.t==='number'?'min="0" step="any" inputmode="decimal"':''} ${o.list?`list="l-${k}" autocomplete="off"`:''} value="${esc(pdA[k])}" placeholder="${esc(o.ph||'')}" oninput="pdSet('${k}',this.value)">${o.list?`<datalist id="l-${k}">${o.list.map(x=>`<option value="${esc(x)}">`).join('')}</datalist>`:''}`;
const pdSel=(k,options,js)=>`<select id="f-${k}" onchange="${js||`pdSet('${k}',this.value)`}">${options.map(x=>`<option value="${esc(x[0])}" ${x[0]===pdA[k]?'selected':''}>${pdH(x[1],x[2])}</option>`).join('')}</select>`;
const pdRO=(en,ar,h)=>`<div class="cpw-f"><label>${pdH(en,ar)}</label><div class="cpw-ro">${h}</div></div>`;
const pdPrice=k=>`<span class="pp">${pdI(k,{t:'number',ph:'0.00'})}<span>${pdH('SAR per','ر.س لكل')} <b data-base></b></span></span>`;
const pdSearch=()=>prT('Type to search','اكتب للبحث');
const pdBilled=eq=>eq&&pdHrs(pdA.uom)?pdH('Approved timesheet hours, until demobilized','ساعات الجداول الزمنية المعتمدة حتى إخراج المعدة من الموقع'):'';
const PD_TABS={
  gen(it){
    const pk=pdEq()?'rate':'price',units=PD_UOM.some(u=>u[0]===pdA.uom)?PD_UOM:[...PD_UOM,[pdA.uom,pdA.uom,pdA.uom]];
    const type=`<div class="seg sm" role="group" aria-label="${pdH('Product type','نوع المنتج')}">${[['eq','Equipment rental','تأجير معدات'],['mt','Material supply','توريد مواد']].map(([k,e,a])=>`<button type="button" class="${pdA.type===k?'on':''}" aria-pressed="${pdA.type===k}" onclick="pdSetType('${k}')">${pdH(e,a)}</button>`).join('')}</div>`;
    const cats=[...new Set((S.items||[]).filter(i=>(i.type==='material')===(pdA.type==='mt')).map(i=>i.category).filter(Boolean))];
    return `<div class="cpw-grid"><div><div class="cpw-f"><label>${pdH('Product type','نوع المنتج')}</label><div>${type}</div></div>
    ${pdRO('Invoicing policy','سياسة الفوترة',pdBilled(pdEq())||pdH('Ordered quantities','الكميات المطلوبة'))}
    ${pdEq()?pdF('uom','UOM','وحدة القياس',pdSel('uom',units,'pdSetUom(this.value)'),{req:1}):pdF('unit','UOM','وحدة القياس',pdI('unit',{list:PD_MU}),{req:1})+`<div class="cpw-f"><label for="f-track">${pdH('Track inventory','تتبع المخزون')}</label><div class="cpw-ro"><input type="checkbox" class="ck" id="f-track" ${pdA.track?'checked':''} onchange="pdSet('track',this.checked)"></div></div>`}
    ${pdRO('Reference','المرجع',it?`<bdi>${esc(it.code)}</bdi>`:`<bdi>${pdEq()?'SA-EQ':'SA-MT'}</bdi> · ${pdH('automatic','تلقائي')}`)}${pdF('barcode','Barcode','الباركود',pdI('barcode',{ph:prT('Scan or type','امسح أو اكتب')}))}</div>
    <div>${pdF(pk,'Sales price','سعر البيع',pdPrice(pk),{req:pdEq()})}${pdF('vat','Sales VAT','ضريبة البيع',pdSel('vat',PD_VAT,"pdSet('vat',this.value);pdDraw('#f-vat')")+'<small class="tip" id="inc"></small>')}${pdA.vat!=='S'?pdF('reason','VATEX code and reason','رمز الإعفاء والسبب',pdI('reason',{ph:'VATEX-SA-…'}),{req:1}):''}
    ${pdBuySee()?pdF('cost','Cost','التكلفة',pdPrice('cost'),{tip:pdEq()?prT('Internal only. Never printed.','داخلي فقط. لا يُطبع أبداً.'):prT('Updated by vendor bills.','تُحدّثه فواتير الموردين.')}):''}${pdF('vatBuy','Purchase VAT','ضريبة الشراء',pdSel('vatBuy',PD_VAT))}${pdF('cat','Category','الفئة',pdI('cat',{list:cats,ph:pdSearch()}))}</div></div>
    <div class="note2"><label for="f-note">${pdH('Internal notes','ملاحظات داخلية')}</label><textarea class="w" id="f-note" placeholder="${pdH('This note is only for internal purposes.','هذه الملاحظة للاستخدام الداخلي فقط.')}" oninput="pdSet('note',this.value)">${esc(pdA.note)}</textarea></div>`;
  },
  sales(){return `<div class="cpw-grid">${[['En','English','إنجليزي','ltr'],['Ar','Arabic','عربي','rtl']].map(([k,e,a,d])=>`<div><div class="v"><label for="f-sd${k}">${pdH('Sales description','وصف البيع')} (${pdH(e,a)})</label><textarea class="w" id="f-sd${k}" dir="${d}" oninput="pdSet('sd${k}',this.value)">${esc(pdA['sd'+k])}</textarea></div></div>`).join('')}</div><p class="hp">${pdH('Filled into quotation, sales order and invoice lines. Leave empty to use the product name.','يُعبأ في أسطر عروض الأسعار وأوامر البيع والفواتير. اتركه فارغاً لاستخدام اسم المنتج.')}</p>`;},
  prices(){
    const p=Number(pdEq()?pdA.rate:pdA.price)||0,c=Number(pdA.cost)||0,see=pdBuySee(),x=v=>v>0?fmt(v):'—',mg=(a,b)=>a>0&&b>0?`<bdi>${fmt(a-b)}</bdi> (${((a-b)/a*100).toFixed(1)}%)`:'—';
    const tm=pdEq()&&pdHrs(pdA.uom),d=tm||1,row=(n,h,m)=>`<tr${m?' class="m"':''}><td>${n}</td><td class="n">${x(p*h)}</td>${see?`<td class="n">${x(c*h)}</td><td class="n">${mg(p*h,c*h)}</td>`:''}</tr>`;
    return `<p class="hp">${tm?pdH('Worked out from the price on General Information: 10 hours a day, 60 a week, 260 a month.','محسوبة من السعر في المعلومات العامة: 10 ساعات يومياً و60 أسبوعياً و260 شهرياً.'):pdH('Worked out from the sales price and cost on General Information.','محسوبة من سعر البيع والتكلفة في المعلومات العامة.')}</p><div class="pt-wrap"><table class="pt"><thead><tr><th>${pdH('UOM','وحدة القياس')}</th><th class="n">${pdH('Sales price','سعر البيع')}</th>${see?`<th class="n">${pdH('Cost','التكلفة')}</th><th class="n">${pdH('Margin','هامش الربح')}</th>`:''}</tr></thead><tbody>${tm?PD_HRS.map(h=>row(`${pdH(h[0],h[1])}${h[2]>1?` (${h[2]} ${pdH('h','س')})`:''}`,h[2]/d,h[0]===pdA.uom)).join(''):row(esc(pdBase()),1,true)}${pdA.units.filter(u=>u.n&&Number(u.q)>0).map(u=>row(`${esc(u.n)} (${esc(u.q)} ${esc(pdUBase())})`,Number(u.q)/d)).join('')}</tbody></table></div>`;
  },
  buy(){
    const h=[['Vendor','المورد'],['Quantity','الكمية'],['UOM','وحدة القياس'],['Unit price','سعر الوحدة'],['Currency','العملة'],['Lead time (days)','مدة التوريد (أيام)']],L=i=>`data-l="${pdH(...h[i])}"`;
    const nm=(l,k,i)=>`<td class="n" ${L(i)}><input type="number" min="0" step="any" inputmode="decimal" value="${esc(l[k])}" placeholder="${k==='d'?'0':'0.00'}" aria-label="${pdH(...h[i])}" oninput="pdSetLine(${l.id},'${k}',this.value)"></td>`;
    const table=pdBuySee()?`<table class="vt"><colgroup><col><col style="width:13%"><col style="width:17%"><col style="width:15%"><col style="width:10%"><col style="width:13%"><col style="width:82px"></colgroup><thead><tr>${h.map((x,i)=>`<th class="${[1,3,5].includes(i)?'n':''}">${pdH(...x)}</th>`).join('')}<th></th></tr></thead><tbody>${pdA.lines.map((l,i)=>`<tr class="has"><td class="wide" ${L(0)}><input id="lv-${l.id}" list="l-vend" autocomplete="off" value="${esc(l.v)}" placeholder="${esc(pdSearch())}" aria-label="${pdH(...h[0])}" oninput="pdSetLine(${l.id},'v',this.value)"></td>${nm(l,'q',1)}<td ${L(2)}><select aria-label="${pdH(...h[2])}" onchange="pdSetLine(${l.id},'u',this.value)">${pdLineUnits(l).map(u=>`<option value="${esc(u)}" ${u.toLowerCase()===pdLu(l).toLowerCase()?'selected':''}>${esc(pdUname(u))}</option>`).join('')}</select></td>${nm(l,'p',3)}<td class="cur" ${L(4)}>SAR</td>${nm(l,'d',5)}<td class="mv">${i?`<button type="button" class="up1" title="${pdH('Move up','نقل لأعلى')}" aria-label="${pdH('Move line up','نقل السطر لأعلى')}" onclick="pdUpLine(${i})">↑</button>`:''}<button type="button" title="${pdH('Delete','حذف')}" aria-label="${pdH('Delete line','حذف السطر')}" onclick="pdDelLine(${i})">🗑</button></td></tr><tr class="sub"><td colspan="7"><span id="ln-${l.id}">${pdNote(l)}</span><small class="e1" data-e="l${l.id}" data-l="${l.id}" role="alert"></small></td></tr>`).join('')}</tbody></table><datalist id="l-vend">${(S.suppliers||[]).filter(x=>x.active!==false).map(v=>`<option value="${esc(v.name)}">`).join('')}</datalist>
    <button type="button" class="add" onclick="pdAddLine()">${pdH('Add a line','إضافة سطر')}</button><p class="hp">${pdH('The first vendor is the default. Each price applies from the quantity shown.','المورد الأول هو الافتراضي. يُطبق كل سعر ابتداءً من الكمية المذكورة.')}</p>`:`<p class="hp">${pdH('Vendor prices are shown to users with purchasing access.','تظهر أسعار الموردين للمستخدمين الذين لديهم صلاحية المشتريات.')}</p>`;
    return `${table}<div class="cpw-grid bsec"><div><h3>${pdH('Vendor bills','فواتير الموردين')}</h3>${pdRO('Billed on','أساس الفوترة',pdBilled(pdEq())||pdH('Received quantities','الكميات المستلمة'))}</div>
    <div><h3>${pdH('Purchase description','وصف الشراء')}</h3>${[['En','English','إنجليزي','ltr'],['Ar','Arabic','عربي','rtl']].map(([k,e,a,d])=>`<label class="dl" for="f-bd${k}">${pdH(e,a)}</label><textarea class="w" id="f-bd${k}" dir="${d}" placeholder="${d==='rtl'?'تُضاف هذه الملاحظة إلى أوامر الشراء.':'This note is added to purchase orders.'}" oninput="pdSet('bd${k}',this.value)">${esc(pdA['bd'+k])}</textarea>`).join('')}</div></div>`;
  },
  units(){
    const rows=pdA.units.map(u=>`<div class="ur"><input id="f-u${u.id}" value="${esc(u.n)}" placeholder="BOX" aria-label="${pdH('Unit name','اسم الوحدة')}" oninput="pdSetUnit(${u.id},'n',this.value)"><span>=</span><input type="number" min="0" step="any" value="${esc(u.q)}" placeholder="12" aria-label="${pdH('Quantity in base unit','الكمية بالوحدة الأساسية')}" oninput="pdSetUnit(${u.id},'q',this.value)"><span data-ubase></span><button type="button" class="x" aria-label="${pdH('Remove unit','حذف الوحدة')}" onclick="pdDelUnit(${u.id})">✕</button><small data-e="u${u.id}" role="alert"></small></div>`).join('');
    const stock=pdEq()?'':!pdA.track?`<p class="hp">${pdH('Turn on Track inventory on General Information to set stock levels, lots and serial numbers.','فعّل تتبع المخزون في المعلومات العامة لتحديد مستويات المخزون والدفعات والأرقام التسلسلية.')}</p>`:`<h3 class="h">${pdH('Stock levels','مستويات المخزون')}</h3><div class="cpw-grid"><div>${pdF('min','Minimum stock','الحد الأدنى للمخزون',pdI('min',{t:'number',ph:'0'}),{tip:prT('In the base unit. 0 means no alert.','بالوحدة الأساسية. 0 يعني بدون تنبيه.')})}</div><div>${pdF('reorder','Reorder quantity','كمية إعادة الطلب',pdI('reorder',{t:'number',ph:'0'}))}</div></div>
    <h3 class="h">${pdH('Tracking','التتبع')}</h3>${[['lots','Track lots and batches','تتبع الدفعات','With expiry dates and certificates','مع تواريخ الانتهاء والشهادات'],['serials','Track serial numbers','تتبع الأرقام التسلسلية','One number for each unit','رقم لكل وحدة']].map(([k,a,b,c,d])=>`<label class="sw"><input type="checkbox" id="f-${k}" ${pdA[k]?'checked':''} onchange="pdSet('${k}',this.checked)"><div>${pdH(a,b)}<span>${pdH(c,d)}</span></div></label>`).join('')}`;
    return `${stock}<h3 class="h">${pdH('Other units','وحدات أخرى')}</h3><p class="hp">${pdH('Add a unit only if you also buy or sell in it. Example: BOX = 12 means one box holds 12 base units.','أضف وحدة فقط إذا كنت تشتري أو تبيع بها. مثال: BOX = 12 يعني أن العلبة تحتوي 12 وحدة أساسية.')}</p><div class="un">${rows}</div><button type="button" class="add" onclick="pdAddUnit()">+ ${pdH('Add unit','إضافة وحدة')}</button>`;
  },
  acc(){
    const f=x=>pdF(x[0],x[1],x[2],pdI(x[0],{list:pdAccList(x[5]),ph:pdSearch()}),{tip:prT(x[3],x[4])}),all=PD_AF[pdA.type];
    return `<p class="hp">${pdH('These accounts are used when invoices and vendor bills are posted for this product.','تُستخدم هذه الحسابات عند ترحيل الفواتير وفواتير الموردين لهذا المنتج.')}</p><div class="cpw-grid"><div>${all.slice(0,2).map(f).join('')}</div><div>${all.slice(2).map(f).join('')}</div></div>`;
  },
  docs(it){
    const saved=(it?pdFiles(it.id):[]).filter(f=>f.role!=='photo'&&!pdA.gone.includes(f.id));
    const list=[...saved.map(f=>`<li><span><button type="button" class="reg-link" onclick="previewWorkspaceFile('itemAttachments','${esc(f.id)}')">${esc(f.name)}</button></span>${prCanWrite()?`<button type="button" aria-label="${pdH('Remove file','حذف الملف')} ${esc(f.name)}" onclick="pdDelFile('${esc(f.id)}')">✕</button>`:''}</li>`),
      ...pdA.newFiles.map((f,i)=>`<li><span>${esc(f.name)}</span><button type="button" aria-label="${pdH('Remove file','حذف الملف')} ${esc(f.name)}" onclick="pdDelNewFile(${i})">✕</button></li>`)].join('');
    return `<p class="hp">${pdH('Product sheets, certificates and other files. PDF, JPG or PNG.','نشرات المنتج والشهادات وملفات أخرى. PDF أو JPG أو PNG.')}</p>${list?`<ul class="fl">${list}</ul>`:''}${prCanWrite()?`<label class="btn ghost up">${pdH('Attach files','إرفاق ملفات')}<input type="file" multiple accept=".pdf,.jpg,.jpeg,.png" onchange="pdAddFiles(this)"></label>`:''}`;
  }
};
function pdSetType(t){
  if(t===pdA.type||!prCanWrite())return;
  pdA.type=t;if(t==='eq'&&!pdHrs(pdA.uom)&&pdA.uom!=='EA')pdA.uom='Hour';if(t==='eq'&&!pdA.id&&pdA.uom==='EA')pdA.uom='Hour';
  pdA.err={};pdTouch();if(pdA.tried)pdCheck();pdDraw();
}
function pdSetLine(id,k,v){const l=pdA.lines.find(x=>x.id===id);if((k==='v'||k==='p')&&!l.u)l.u=pdLu(l);l[k]=v;pdTouch();if(pdA.tried)pdCheck();document.getElementById('ln-'+id).innerHTML=pdNote(l);pdMarks();}
function pdAddLine(){const l=pdBlankLine();pdA.lines.push(l);pdDraw('#lv-'+l.id);}
function pdUpLine(i){pdA.lines.splice(i-1,0,pdA.lines.splice(i,1)[0]);pdTouch();pdDraw('#lv-'+pdA.lines[i-1].id);}
function pdDelLine(i){pdA.lines.splice(i,1);if(!pdA.lines.length)pdA.lines=[pdBlankLine()];pdTouch();if(pdA.tried)pdCheck();pdDraw();}
function pdSetUnit(id,k,v){pdA.units.find(x=>x.id===id)[k]=v;pdTouch();if(pdA.tried)pdCheck();pdMarks();}
function pdAddUnit(){const id=++pdSeq;pdA.units.push({id,n:'',q:''});pdDraw('#f-u'+id);}
function pdDelUnit(id){pdA.units=pdA.units.filter(x=>x.id!==id);pdTouch();if(pdA.tried)pdCheck();pdDraw();}
const pdFileError=f=>!/\.(pdf|jpe?g|png)$/i.test(f.name)||!f.size||f.size>2*1024*1024?prT('Choose a PDF, JPG or PNG file of at most 2 MB.','اختر ملف PDF أو JPG أو PNG لا يتجاوز 2 ميجابايت.'):'';
function pdAddFiles(input){
  for(const f of input.files){const bad=pdFileError(f);if(bad){toast(`${f.name}: ${bad}`,true);continue;}pdA.newFiles.push(f);pdTouch();}
  input.value='';pdDraw();
}
function pdDelNewFile(i){pdA.newFiles.splice(i,1);pdTouch();pdDraw();}
function pdDelFile(id){pdA.gone.push(id);pdTouch();pdDraw();}
// A large photo is made smaller before the usual file check, so it does not weigh down the company data.
async function pdPhoto(input){
  const f=input.files[0];input.value='';if(!f)return;
  if(!/^image\/(png|jpeg)$/.test(f.type))return toast(prT('Choose a JPG or PNG picture.','اختر صورة JPG أو PNG.'),true);
  try{
    const img=await createImageBitmap(f),k=Math.min(1,640/Math.max(img.width,img.height)),c=document.createElement('canvas');
    c.width=Math.max(1,Math.round(img.width*k));c.height=Math.max(1,Math.round(img.height*k));
    const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);
    const url=c.toDataURL('image/jpeg',.85),bytes=Uint8Array.from(atob(url.split(',')[1]),x=>x.charCodeAt(0));
    pdA.photo={url,file:new File([bytes],'photo.jpg',{type:'image/jpeg'})};pdTouch();pdDraw();
  }catch{toast(prT('Unable to open this image.','تعذّر فتح الصورة.'),true);}
}
const pdExtraTabs=it=>!it?[]:[['sos','Sales orders','أوامر البيع'],...(it.type==='material'?[['cost','Purchases & cost','المشتريات والتكلفة']]:[['machines','Machines','المعدات']])];
function pdExtra(tab,it){
  if(tab==='cost')return mcProductTab(it.id);
  if(tab==='machines'){const m=prMachines(it.id);return m.length?`<table class="od-table"><tbody>${m.map(u=>`<tr><td><button type="button" class="reg-link" onclick="go('equip','rental');eqUi.open='${esc(u.id)}';render()">${esc(u.code)}</button></td><td><bdi>${esc(u.plate||'')}</bdi></td></tr>`).join('')}</tbody></table>`:`<p class="muted">${pdH('No machine chosen on its sales orders yet.','لم تُختر معدة في أوامر بيعه بعد.')}</p>`;}
  if(tab==='pos'){const list=pdDocs(it,'po').docs;return `<table class="od-table"><tbody>${list.map(p=>`<tr><td><button type="button" class="reg-link" onclick="go('po','purchase');avOpen('po','${esc(p.id)}')">${esc(p.no)}</button></td><td>${esc(pdSupplier(p.supplierId)?.name||'')}</td><td><bdi>${esc(p.date||'')}</bdi></td></tr>`).join('')}</tbody></table>`||'';}
  if(tab==='moves'){const m=(S.stockMoves||[]).filter(x=>x.itemId===it.id).slice(-50).reverse();return `<table class="od-table"><tbody>${m.map(x=>`<tr><td><bdi>${esc(x.date||'')}</bdi></td><td>${esc(x.ref||'')}</td><td class="n">${esc(String(x.qty))}</td></tr>`).join('')}</tbody></table>`;}
  const sos=prSos(it.id);return `<p class="muted">${esc(prT(`Used in ${sos.length} sales orders.`,`مستخدم في ${sos.length} أوامر بيع.`))}</p>${sos.length?`<table class="od-table"><tbody>${sos.map(s=>`<tr><td><button type="button" class="reg-link" onclick="go('so','sales');soOpen('${esc(s.id)}')">${esc(s.no)}</button></td><td>${esc(custName(s.customerId))}</td><td><bdi>${esc(s.date||'')}</bdi></td></tr>`).join('')}</tbody></table>`:''}`;
}
/* Quantities on confirmed orders, in the product's unit; a unit that cannot be converted is left out. */
function pdDocs(it,kind){
  const list=(kind==='po'?S.purchaseOrders:S.salesOrders)||[],base=String(it.unit||'EA'),hours={HR:1,HOUR:1,HOURS:1,HOURLY:1,DAY:10,DAILY:10,WEEK:60,WEEKLY:60,MONTH:260,MONTHLY:260};
  const code=u=>String(qtUnitCode(u)||'EA').toUpperCase();let qty=0;const docs=[];
  for(const d of list){if(!wfConfirmed(d)||!wfNotCancelled(d))continue;let used=false;
    for(const l of d.lines||[]){if(l.itemId!==it.id)continue;used=true;const u=code(l.unit),b=code(base),other=(it.uoms||[]).find(x=>code(x.unit)===u);
      const k=u===b?1:hours[u]&&hours[b]?hours[u]/hours[b]:other?other.factor/(it.type!=='material'&&hours[b]||1):0;qty+=(Number(l.qty)||0)*k;}
    if(used)docs.push(d);}
  return {qty:r2(qty),docs};
}
function pdSmart(it){
  const u=esc(pdBase()),b=(en,ar,v,js,off)=>`<button type="button" class="ghost" ${off?'disabled':`onclick="${js}"`}><span>${pdH(en,ar)}</span><b>${v}</b></button>`,open=t=>`pdGo('${t}')`;
  const files=(it?pdFiles(it.id).filter(f=>f.role!=='photo'&&!pdA.gone.includes(f.id)).length:0)+pdA.newFiles.length;
  const moves=it?(S.stockMoves||[]).filter(m=>m.itemId===it.id):[];
  return `<div class="smart">${b('Documents','المستندات',files,open('docs'))}${canView('po')?b('Purchased','المشترى',`${fmt(it?pdDocs(it,'po').qty:0)} ${u}`,open('pos'),!it):''}${canView('so')?b('Sold','المباع',`${fmt(it?pdDocs(it,'so').qty:0)} ${u}`,open('sos'),!it):''}${pdEq()?'':b('Stock moves','حركات المخزون',`${pdH('In','وارد')} ${moves.filter(m=>m.qty>0).length} · ${pdH('Out','صادر')} ${moves.filter(m=>m.qty<0).length}`,open('moves'),!it)}</div>`;
}
function pdGo(tab){pdA.tab=tab;pdDraw();}
function pdSide(it){
  if(it&&typeof actPanel==='function')return actPanel('items',it.id);
  return `<aside class="od-chatter"><div class="od-btns">${[['Send message','إرسال رسالة'],['Log note','تسجيل ملاحظة'],['Activity','نشاط']].map(x=>`<button type="button" class="ghost" disabled>${pdH(...x)}</button>`).join('')}</div><p class="muted">${pdH('Creating a new product…','جارٍ إنشاء منتج جديد…')}</p></aside>`;
}
function pdInner(){
  const it=pdA.id?S.items.find(x=>x.id===pdA.id):null,w=prCanWrite(),id=esc(pdA.id),arch=it&&prArchived(it);
  const tabs=[['gen','General Information','معلومات عامة'],['sales','Sales','المبيعات'],['prices','Prices','الأسعار'],['buy','Purchase','المشتريات'],['units',...(pdEq()?['Units','الوحدات']:['Inventory','المخزون'])],['acc','Accounting','المحاسبة'],['docs','Documents','المستندات'],...pdExtraTabs(it)];
  const shown=tabs.some(t=>t[0]===pdA.tab)||it&&['pos','moves','sos'].includes(pdA.tab);if(!shown)pdA.tab='gen';
  const photo=pdA.photo?.url||(()=>{const f=it&&pdFiles(it.id).find(f=>f.role==='photo');return f?`data:${f.mime};base64,${f.data}`:'';})();
  const ids=it?avRows('items',prCfg).map(x=>x.id):[],pos=ids.indexOf(pdA.id)+1;
  const buttons=w?[`<button type="button" onclick="pdSave(false)">${pdH('Save product','حفظ المنتج')}</button>`,`<button type="button" class="ghost" onclick="pdSave(true)">${pdH('Save and new','حفظ وجديد')}</button>`,`<button type="button" class="ghost" onclick="prDiscard()">${pdH('Discard','تجاهل')}</button>`,
    ...(it?[`<button type="button" class="ghost" onclick="avGuard(()=>prDuplicate('${id}'))">${pdH('Duplicate','تكرار')}</button>`,arch?`<button type="button" class="ghost" onclick="avGuard(()=>prArchive('${id}',false))">${pdH('Restore','استعادة')}</button>`:`<button type="button" class="ghost" onclick="avGuard(()=>prArchive('${id}',true))">${pdH('Archive','أرشفة')}</button>`,`<button type="button" class="ghost" onclick="prDelete('${id}')">${pdH('Delete','حذف')}</button>`]:[])].join(''):'';
  const body=PD_TABS[pdA.tab]?PD_TABS[pdA.tab](it):pdExtra(pdA.tab,it);
  return `<div class="top">${it?`<div class="od-head od-crumb"><button type="button" class="ghost" onclick="avBack('items')">${pdH('Products','المنتجات')}</button><span>/</span><b>${esc(it.code)}</b>${arch?` <span class="so-pill so-grey">${pdH('Archived','مؤرشف')}</span>`:''}<span class="od-pager"><bdi>${pos} / ${ids.length}</bdi><button type="button" class="ghost" onclick="avStep('items',-1)" aria-label="${pdH('Previous','السابق')}">‹</button><button type="button" class="ghost" onclick="avStep('items',1)" aria-label="${pdH('Next','التالي')}">›</button></span></div>`:'<div></div>'}${pdSmart(it)}</div>
  ${w?`<div class="od-actions"><div class="od-btns">${buttons}</div></div>`:''}
  <div class="od-sheet"><div class="card od-form"><div class="hd"><div><span class="k">${pdH('Product','المنتج')}</span><div class="nm"><button type="button" class="star ${pdA.fav?'on':''}" aria-pressed="${pdA.fav}" aria-label="${pdH('Favourite','مفضل')}" ${w?'':'disabled'} onclick="pdSet('fav',!pdA.fav);pdDraw()">${pdA.fav?'★':'☆'}</button><input id="f-nameEn" dir="ltr" ${w?'':'disabled'} value="${esc(pdA.nameEn)}" placeholder="${pdH('Product name in English','اسم المنتج بالإنجليزية')}" aria-label="${pdH('Name (English)','الاسم (إنجليزي)')}" oninput="pdSet('nameEn',this.value)"></div><small class="er" data-e="nameEn" role="alert"></small><div class="ar"><input id="f-nameAr" dir="rtl" ${w?'':'disabled'} value="${esc(pdA.nameAr)}" placeholder="اسم المنتج بالعربية" aria-label="${pdH('Name (Arabic)','الاسم (عربي)')}" oninput="pdSet('nameAr',this.value)"></div></div>
  <label class="ph">${photo?`<img src="${esc(photo)}" alt="${pdH('Product photo','صورة المنتج')}">`:`<span>📷<br>${pdH('Add photo','إضافة صورة')}</span>`}${w?`<input type="file" accept="image/png,image/jpeg" aria-label="${pdH('Product photo','صورة المنتج')}" onchange="pdPhoto(this)">`:''}</label></div>
  <div class="od-tabs" role="tablist">${tabs.map(([k,e,a])=>`<button type="button" role="tab" aria-selected="${pdA.tab===k}" class="${pdA.tab===k?'on':''}" onclick="pdGo('${k}')">${pdH(e,a)}<span class="cnt" data-c="${k}" hidden></span></button>`).join('')}</div>
  <div class="od-tab-body" data-tab="${pdA.tab}">${PD_TABS[pdA.tab]&&!w?`<fieldset disabled>${body}</fieldset>`:body}</div></div>${pdSide(it)}</div>`;
}
const pdHtml=id=>{pdState(id);return `<div id="pdRoot" class="pds">${pdInner()}</div>`;};
function pdSettle(){pdMarks();pdLive();}
function pdDraw(focus){
  const root=document.getElementById('pdRoot');if(!root)return render();
  // The messages panel is kept, so a half-written message survives a tab change.
  const old=root.querySelector('.od-sheet>.act-panel');
  root.innerHTML=pdInner();
  const now=root.querySelector('.od-sheet>.act-panel');if(old&&now&&old.dataset.act===now.dataset.act)now.replaceWith(old);
  pdSettle();if(focus)root.querySelector(focus)?.focus();
}
/* ---------- wiring: the products window opens this screen ---------- */
prFormHtml=function(){const html=pdHtml('');queueMicrotask(pdSettle);return html;};
prNew=function(){avGuard(()=>{draft.itemEdit='';pdA=null;ui.prNew=true;avState('items').open='';render();prWatch();});};
prWatch=function(){setTimeout(pdSettle,0);};
prEdit=function(id){avState('items').open=id;ui.prNew=false;render();};
prDiscard=function(){const isNew=!pdA?.id;avDirty=null;draft.itemEdit='';pdA=null;if(isNew)ui.prNew=false;render();};
prOpen=function(r){const html=pdHtml(r.id);queueMicrotask(pdSettle);return html;};
if(typeof AV_OPEN!=='undefined')AV_OPEN.items=prOpen;
// Files go with their product; a deleted product takes them with it.
if(typeof workspaceFileRules!=='undefined')workspaceFileRules.itemAttachments={module:'inventory',parents:()=>S.items||[],prefix:'itatt',link:'itemId'};
{const base=prDeleteGo;prDeleteGo=function(id){const keep=S.itemAttachments;if(!prSos(id).length&&keep?.some(f=>f.itemId===id))S.itemAttachments=keep.filter(f=>f.itemId!==id);
  const out=base.apply(this,arguments);if((S.items||[]).some(i=>i.id===id))S.itemAttachments=keep;return out;};}
