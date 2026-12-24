/* Sales, purchase and invoice update (24 Dec 2026), stage 1: a document opened from a sales or purchase order shows
   "Back to sales order" / "Back to purchase order". The order is remembered when you leave it for one of its
   documents, and forgotten when you go anywhere else from the menu. */
const ofT=(en,ar)=>ERPText.language==='ar'?ar:en;
let ofBack=null,ofKeep=false;
// A click inside the document area (its buttons, links and tabs) keeps the way back; a menu click does not.
document.addEventListener?.('click',e=>{ofKeep=!!e.target.closest?.('#app');},true);
if(typeof go==='function'){const ofGoBase=go;go=function(v,workspace){
  const fromSo=view==='so'&&soUi?.open,fromPo=view==='po'&&poUi?.open;
  if(fromSo&&v!=='so')ofBack={kind:'so',id:soUi.open};
  else if(fromPo&&v!=='po')ofBack={kind:'po',id:poUi.open};
  else if(!ofKeep)ofBack=null;
  ofKeep=false;
  return ofGoBase.apply(this,arguments);};}
function ofBackGo(){const b=ofBack;ofBack=null;if(!b)return;
  if(b.kind==='so'){go('so','sales');soOpen(b.id);}else{go('po','purchase');poOpen(b.id);}}
function ofBackBar(){
  if(!ofBack||view===ofBack.kind)return '';
  const doc=ofBack.kind==='so'?(S.salesOrders||[]).find(x=>x.id===ofBack.id):(S.purchaseOrders||[]).find(x=>x.id===ofBack.id);
  if(!doc){ofBack=null;return '';}
  return `<div class="back-to-order"><button type="button" class="ghost" data-back-to-order onclick="ofBackGo()">← ${esc(ofBack.kind==='so'?ofT('Back to sales order','العودة إلى أمر البيع'):ofT('Back to purchase order','العودة إلى أمر الشراء'))} <b><bdi>${esc(doc.no)}</bdi></b></button></div>`;
}
if(typeof render==='function'){const ofRenderBase=render;render=function(){
  const out=ofRenderBase.apply(this,arguments);
  const app=document.getElementById('app'),bar=ofBackBar();
  if(app&&bar&&!app.querySelector('[data-back-to-order]'))app.insertAdjacentHTML('afterbegin',bar);
  return out;};}
