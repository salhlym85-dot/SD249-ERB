'use strict';
/* Products in the invoice record window (the shared avList / avSheet component), owner's decisions of 22 Dec 2026:
   a product is a type (the plate stays on the fleet machine), and the existing product form stays as it is.
   List without row buttons: New, the existing Import / Export Excel / Print, search, a material or equipment filter;
   columns Code, Product, Type, Use (sales orders and machines), Unit, Default price or hourly rate, Status.
   Record: the product's data, cost for materials, VAT from the system settings, the sales orders that use it and the
   machines chosen on them; Edit (existing form), Duplicate (new code, name marked "copy"), Archive and Restore, Delete
   (confirmed; refused when a sales order uses it, with "Archive instead"), previous and next, and the activity log.
   Archived products are not offered on new lines; documents that use them keep them. */
const prT=(en,ar)=>ERPText.language==='ar'?ar:en;
const prArchived=i=>!!i.archived||i.active===false;
const prType=i=>i.type==='material'?['Material','مادة']:['Equipment','معدة'];
const prSoLines=id=>(S.salesOrders||[]).flatMap(s=>(s.lines||[]).filter(l=>l.itemId===id).map(l=>({so:s,line:l})));
const prMachines=id=>[...new Set(prSoLines(id).map(x=>x.line.unitId).filter(Boolean))].map(u=>(S.fleet||[]).find(f=>f.id===u)).filter(Boolean);
const prSos=id=>[...new Map(prSoLines(id).map(x=>[x.so.id,x.so])).values()];
const PR_ST={active:['Active','نشط','ok'],archived:['Archived','مؤرشف','grey']};
const prCanWrite=()=>typeof erpModuleWrite!=='function'||erpModuleWrite(ERPAccess.routeMap?.items||'sales');
const prCfg={
  title:['Products','المنتجات'],empty:['No products match.','لا توجد منتجات مطابقة.'],section:'items',
  rows:()=>(S.items||[]).slice().sort((a,b)=>String(a.code).localeCompare(String(b.code))).map(i=>({id:i.id,rec:i})),
  status:r=>PR_ST[prArchived(r.rec)?'archived':'active'],
  text:r=>[r.rec.code,r.rec.name,r.rec.nameAr,r.rec.barcode].join(' '),
  filterFn:(r,s)=>!s.ptype||(s.ptype==='material')===(r.rec.type==='material'),
  filters:s=>`<select class="av-filter" aria-label="${esc(prT('Type','النوع'))}" onchange="avState('items').ptype=this.value;avState('items').page=0;render()"><option value="">${esc(prT('Materials and equipment','المواد والمعدات'))}</option><option value="material" ${s.ptype==='material'?'selected':''}>${esc(prT('Materials','المواد'))}</option><option value="rental" ${s.ptype==='rental'?'selected':''}>${esc(prT('Equipment','المعدات'))}</option></select>`,
  newBtn:()=>(prCanWrite()?`<button type="button" onclick="prNew()">${esc(prT('New','جديد'))}</button>`:''),
  toolbar:()=>(typeof directoryTransferBar==='function'?directoryTransferBar('items'):''),
  dim:r=>prArchived(r.rec),
  cols:[['Code','الكود',r=>`<b><bdi>${esc(r.rec.code)}</bdi></b>`],['Product','المنتج',r=>`${esc(r.rec.name)}${r.rec.nameAr?`<small dir="rtl">${esc(r.rec.nameAr)}</small>`:''}`],['Type','النوع',r=>esc(prT(...prType(r.rec)))],
    ['Use','الاستخدام',r=>{const n=prSos(r.rec.id).length,m=prMachines(r.rec.id).length;return esc(prT(`${n} sales orders`,`${n} أوامر بيع`))+(r.rec.type==='material'?'':' · '+esc(prT(`${m} machines`,`${m} معدات`)));}],
    ['Unit','الوحدة',r=>`<bdi data-no-translate>${esc(r.rec.unit||'')}</bdi>`],['Material sale price','سعر بيع المادة',r=>r.rec.type==='material'?fmt(r.rec.price):'—','n']]
};
/* ---- the existing form, inside the window ---- */
function prFormHtml(){
  // The form card of the existing products screen, unchanged (fields, codes and checks).
  const html=vItems(),start=html.indexOf('<div class="card"><h3>'),end=html.indexOf('<div class="card">'+searchBox());
  return start>=0&&end>start?html.slice(start,end):'';
}
function prNew(){avGuard(()=>{draft.itemEdit='';ui.prNew=true;avState('items').open='';render();prWatch();});}
function prEdit(id){draft.itemEdit=id;ui.prNew=false;render();fillItemForm(id);prWatch();}
function prDiscard(){avDirty=null;draft.itemEdit='';ui.prNew=false;render();}
function prWatch(){setTimeout(()=>{const f=document.getElementById('itemForm');if(!f)return;
  itemProductFields(f);
  f.querySelector('button.ghost[onclick="cancelItemEdit()"]')?.setAttribute('onclick','prDiscard()');
  f.addEventListener('input',()=>{avDirty={save:()=>{f.requestSubmit();return !document.getElementById('itemForm');},discard:()=>{draft.itemEdit='';ui.prNew=false;}};},{once:true});},0);}
/* ---- duplicate, archive, restore, delete ---- */
function prDuplicate(id){
  const it=(S.items||[]).find(x=>x.id===id);if(!it||!prCanWrite())return;
  const copy={...JSON.parse(JSON.stringify(it)),id:uid('item'),code:nextItemCode(it.type==='material'?'material':'rental'),name:`${it.name} (${prT('copy','نسخة')})`,copyOf:it.id,copyOfCode:it.code,barcode:''};
  delete copy.archived;delete copy.active;
  S.items.push(copy);
  if(save()===false){S.items=S.items.filter(x=>x.id!==copy.id);return;}
  avState('items').open=copy.id;render();toast(prT('Copy created: ','أُنشئت نسخة: ')+copy.code);
}
function prArchive(id,on){
  const it=(S.items||[]).find(x=>x.id===id);if(!it||!prCanWrite())return;
  const keep={archived:it.archived,active:it.active};
  if(on){it.archived=true;it.active=false;}else{delete it.archived;delete it.active;}
  if(save()===false){Object.assign(it,keep);return;}
  render();toast(on?prT('Archived: not offered on new lines; existing documents keep it.','أُرشف: لا يظهر في السطور الجديدة وتبقى المستندات السابقة سليمة.'):prT('Restored','استُعيد'));
}
function prDelete(id){
  const it=(S.items||[]).find(x=>x.id===id);if(!it)return;
  const sos=prSos(id),stock=(S.stockMoves||[]).some(m=>m.itemId===id);
  const block=sos.length?prT(`It is used in ${sos.length} sales orders (${sos.slice(0,3).map(s=>s.no).join(', ')}). Archive it instead: it stops appearing on new lines and the orders stay intact.`,`مستخدم في ${sos.length} أوامر بيع (${sos.slice(0,3).map(s=>s.no).join('، ')}). أرشفه بدل الحذف: لن يظهر في السطور الجديدة وتبقى الأوامر سليمة.`)
    :stock?prT('It has stock movements and cannot be removed.','له حركات مخزون ولا يمكن حذفه.'):'';
  avPanel('prDel',`<div><h3>${esc(prT('Delete ','حذف '))}<bdi>${esc(it.code)}</bdi></h3>${block?`<p class="av-err">${esc(block)}</p><div class="actions">${sos.length&&!prArchived(it)?`<button type="button" onclick="this.closest('.av-panel').remove();prArchive('${esc(id)}',true)">${esc(prT('Archive instead','أرشفة بدل الحذف'))}</button>`:''}<button type="button" class="ghost" onclick="this.closest('.av-panel').remove()">${esc(prT('Close','إغلاق'))}</button></div>`
    :`<p>${esc(prT('Posted documents keep their own copy of the line. This cannot be undone.','تحتفظ المستندات المرحّلة بنسختها من السطر. لا يمكن التراجع.'))}</p><div class="actions"><button type="button" class="bad" onclick="prDeleteGo('${esc(id)}')">${esc(prT('Delete','حذف'))}</button><button type="button" class="ghost" onclick="this.closest('.av-panel').remove()">${esc(prT('Cancel','إلغاء'))}</button></div>`}</div>`);
}
function prDeleteGo(id){
  const before=S.items;if(prSos(id).length)return;
  S.items=before.filter(i=>i.id!==id);
  if(save()===false){S.items=before;return;}
  avState('items').open='';render();toast(prT('Product deleted','حُذف المنتج'));
}
/* ---- the record ---- */
function prOpen(r){
  const it=r.rec,arch=prArchived(it),w=prCanWrite(),id=esc(it.id),editing=draft.itemEdit===it.id;
  const rate=(()=>{try{return Math.round((CATRATE?.[it.cat]??(it.cat==='S'?vatRate():0))*10000)/100;}catch{return it.cat==='S'?Math.round(vatRate()*10000)/100:0;}})();
  const sos=prSos(it.id),machines=prMachines(it.id);
  return avSheet('items',prCfg,r,{title:it.code,steps:[['Active','نشط'],['Archived','مؤرشف']],current:arch?1:0,
    actions:editing?[`<button type="button" class="ghost" onclick="prDiscard()">${esc(prT('Discard','تجاهل'))}</button>`]:[
      w?avBtn(prT('Edit','تعديل'),`prEdit('${id}')`,true):'',w?avBtn(prT('Duplicate','تكرار'),`prDuplicate('${id}')`):'',
      w?(arch?avBtn(prT('Restore','استعادة'),`prArchive('${id}',false)`):avBtn(prT('Archive','أرشفة'),`prArchive('${id}',true)`)):'',
      w?avBtn(prT('Delete','حذف'),`prDelete('${id}')`):''],
    fields:[['Product','المنتج',esc(it.name)+(it.nameAr?`<small dir="rtl">${esc(it.nameAr)}</small>`:'')],['Type','النوع',esc(prT(...prType(it)))],['Unit','الوحدة',`<bdi data-no-translate>${esc(it.unit||'—')}</bdi>`],
      ...(it.defaultVendorId&&canView('po')?[['Default vendor','المورد الافتراضي',esc((S.suppliers||[]).find(x=>x.id===it.defaultVendorId)?.name||'—')]]:[]),
      ...(it.type==='material'?[['Default sale price','سعر البيع الافتراضي',fmt(it.price)+' '+prT('SAR','ر.س')]]:[]),
      ['VAT','الضريبة',esc(`${it.cat||'S'} · ${rate}%`)+(it.reason?`<small>${esc(it.reason)}</small>`:'')],
      ...(it.type==='material'?[['Stock quantity','كمية المخزون',esc(String(stkQty(it.id)))],['Stock value','قيمة المخزون',fmt(stkValue(it.id))+' '+prT('SAR','ر.س')],['Average unit cost','متوسط تكلفة الوحدة',stkQty(it.id)>0?fmt(stkValue(it.id)/stkQty(it.id)):'—']]:[]),['Accounts','الحسابات',esc(typeof acctSummary==='function'?acctSummary(it):'')]],
    tabs:editing?[['form','Edit','تعديل',()=>prFormHtml()]]:[
      ['sos','Sales orders','أوامر البيع',()=>`<p class="muted">${esc(prT(`Used in ${sos.length} sales orders.`,`مستخدم في ${sos.length} أوامر بيع.`))}</p>${sos.length?`<table class="od-table"><tbody>${sos.map(s=>`<tr><td><button type="button" class="reg-link" onclick="go('so','sales');soOpen('${esc(s.id)}')">${esc(s.no)}</button></td><td>${esc(typeof custName==='function'?custName(s.customerId):'')}</td><td><bdi>${esc(s.date||'')}</bdi></td></tr>`).join('')}</tbody></table>`:''}`],
      ...(it.type==='material'?[]:[['machines','Machines','المعدات',()=>machines.length?`<table class="od-table"><tbody>${machines.map(u=>`<tr><td><button type="button" class="reg-link" onclick="go('equip','rental');eqUi.open='${esc(u.id)}';render()">${esc(u.code)}</button></td><td><bdi>${esc(u.plate||'')}</bdi></td></tr>`).join('')}</tbody></table>`:`<p class="muted">${esc(prT('No machine chosen on its sales orders yet.','لم تُختر معدة في أوامر بيعه بعد.'))}</p>`]]),
      ...(it.type==='material'?[['cost','Purchases & cost','المشتريات والتكلفة',()=>mcProductTab(it.id)]]:[]),
      ['details','Other info','معلومات أخرى',()=>avKv([['Category','الفئة',esc(it.category||'—')],['Barcode','الباركود',esc(it.barcode||'—')],['Minimum stock','الحد الأدنى',esc(String(it.minStock||0))],['Reorder quantity','كمية إعادة الطلب',esc(String(it.reorderQty||0))],['Copy of','نسخة من',esc(it.copyOfCode||'—')]])]]});
}
/* ---- wiring ---- */
if(typeof AV!=='undefined'){AV.items=prCfg;AV_OPEN.items=prOpen;}
if(typeof VIEWS!=='undefined'){
  VIEWS.items=function(){
    const s=avState('items');
    if(ui.prNew&&!draft.itemEdit)return `<div class="od-head od-crumb"><button type="button" class="ghost" onclick="avGuard(()=>{ui.prNew=false;render()})">${esc(prT('Products','المنتجات'))}</button><span>/</span><b>${esc(prT('New','جديد'))}</b></div>${prFormHtml().replace('onclick="cancelItemEdit()"','onclick="prDiscard()"')}`;
    const r=s.open&&prCfg.rows().find(x=>x.id===s.open);
    if(r)return prOpen(r);
    s.open='';if(draft.itemEdit)draft.itemEdit='';
    return avList('items',prCfg);
  };
}
// After saving the existing form, show the saved product in the window.
if(typeof saveItem==='function'){const prSaveBase=saveItem;saveItem=function(e){const before=new Set((S.items||[]).map(x=>x.id)),editing=draft.itemEdit;const out=prSaveBase.apply(this,arguments);
  const created=(S.items||[]).find(x=>!before.has(x.id));if(created||editing&&!draft.itemEdit){avDirty=null;ui.prNew=false;avState('items').open=created?.id||editing;render();}return out;};}
