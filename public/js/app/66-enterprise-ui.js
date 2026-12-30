/* Enterprise look for Settings, Equipment rental and Timesheet (owner's design review, 31 Dec 2026). Only the look
   changes: the page is marked with its view for scoped styles, and these pages take the same page header, summary strip
   and list card as the rest of the system (Sales orders, Invoices, Supplier timesheets), so they no longer look like a
   different product. Functions, texts and content stay the same. */
const ENT_VIEWS=new Set(['set','fleet','equip','eqtypes','contracts','logs','sts']);
const entT=(en,ar)=>ERPText.language==='ar'?ar:en;
function entDecorate(){
  const app=document.getElementById('app');if(!app)return;
  let v='';try{v=view;}catch{}
  app.dataset.view=v||'';
  if(!ENT_VIEWS.has(v))return;
  entHead(app,v);
  if(v==='fleet')entFleet(app);
  if(v==='contracts')entContracts(app);
  if(v==='logs')entLogs(app);
  if(v==='equip')entEquip(app);
}
// The page title in the system's page header (.od-head): title first, the page's own actions (import, "New"
// fold-out) on the same row at the end; an opened fold-out takes the full width under it.
function entHead(app){
  if(app.querySelector(':scope > .ent-head'))return;
  const h=app.querySelector(':scope > h2');if(!h)return;
  const head=document.createElement('div');head.className='od-head ent-head';h.before(head);head.append(h);
  const before=head.previousElementSibling;if(before?.matches('details.record-create'))head.append(before);
  for(let n=head.nextElementSibling;n&&(n.matches('.directory-transfer-bar,details.record-create'));n=head.nextElementSibling)head.append(n);
}
// Fleet: the status filters are the page's figures (no second set of tiles); utilisation joins them at the end.
function entFleet(app){
  const chips=app.querySelector('[data-fleet-chips]');if(!chips||chips.querySelector('.ent-util')||typeof fleetCounts!=='function')return;
  const n=fleetCounts(),all=n['']||0,hire=n.hire||0,active=all-(n.inactive||0);
  const u=document.createElement('span');u.className='ent-util';
  u.innerHTML=`${esc(entT('Utilisation','نسبة التشغيل'))} <b>${active?(hire/active*100).toFixed(1):0}%</b> <small>(${hire}/${active})</small>`;chips.append(u);
}
// The system's summary strip (.ex-flow, as on Supplier timesheets) above the list.
function entStrip(items){
  const box=document.createElement('div');box.className='ex-flow ent-sum';
  box.innerHTML=items.map(([label,value,tone])=>`<div class="${tone||''}"><b>${esc(String(value))}</b><span>${esc(label)}</span></div>`).join('');
  return box;
}
function entContracts(app){
  if(app.querySelector('.ent-sum')||!Array.isArray(S.contracts))return;
  const head=app.querySelector(':scope > .ent-head');if(!head)return;
  const d=today(),open=S.contracts.filter(c=>c.status==='active'),onHire=new Set();
  for(const c of open)if(typeof contractCovers!=='function'||contractCovers(c,d))for(const cu of c.units||[])if(!cu.offHireDate||cu.offHireDate>=d)onHire.add(cu.unitId);
  head.after(entStrip([[entT('Active contracts','عقود نشطة'),open.length],[entT('Machines on hire','معدات مؤجرة'),onHire.size],
    [entT('Customers','العملاء'),new Set(open.map(c=>c.customerId)).size],[entT('Closed','مغلقة'),S.contracts.length-open.length]]));
}
// Operation logs: the figures leave the list card and become the same summary strip; each label gets its own line.
function entLogs(app){
  const sum=app.querySelector('.card > .log-sum'),head=app.querySelector(':scope > .ent-head');if(!sum||!head)return;
  sum.classList.add('ex-flow');
  for(const s of sum.children){const t=[...s.childNodes].filter(n=>n.nodeType===3&&n.textContent.trim());
    if(t.length){const l=document.createElement('small');l.textContent=t.map(n=>n.textContent).join('').trim();t.forEach(n=>n.remove());s.append(l);}}
  head.after(sum);
}
// Equipment register: the list sits in the system's list card, its note on the same row as the Excel / Print buttons
// the screen tools add inside it.
function entEquip(app){
  const t=app.querySelector(':scope > table.eq-table');if(!t)return;
  const card=document.createElement('div');card.className='card ent-list';t.before(card);
  const note=card.previousElementSibling?.matches('p.muted')?card.previousElementSibling:null;if(note)card.append(note);
  const scroll=document.createElement('div');scroll.className='table-scroll';card.append(scroll);scroll.append(t);
}
if(typeof render==='function'){const entRenderBase=render;render=function(){const out=entRenderBase.apply(this,arguments);try{entDecorate();}catch(e){console.warn('enterprise look',e);}return out;};}
