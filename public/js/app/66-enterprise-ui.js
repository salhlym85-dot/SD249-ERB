/* Enterprise look for Settings, Equipment rental and Timesheet (owner's design review, 31 Dec 2026). Only the look
   changes: the page is marked with its view for scoped styles, and the page title shares one row with the page's main
   "New / Add / Log" button, so the width is used and the title leads the page. Functions and content stay the same. */
const ENT_VIEWS=new Set(['set','fleet','equip','eqtypes','contracts','logs','sts']);
function entDecorate(){
  const app=document.getElementById('app');if(!app)return;
  let v='';try{v=view;}catch{}
  app.dataset.view=v||'';
  if(!ENT_VIEWS.has(v)||app.querySelector(':scope > .ent-head'))return;
  const h=app.querySelector(':scope > h2');if(!h)return;
  const head=document.createElement('div');head.className='ent-head';h.before(head);head.append(h);
  // The page's own actions right under the title (import bar, "New" fold-out) join the title row; an opened fold-out
  // takes the full width under it.
  for(let n=head.nextElementSibling;n&&(n.matches('.directory-transfer-bar,details.record-create'));n=head.nextElementSibling)head.append(n);
}
if(typeof render==='function'){const entRenderBase=render;render=function(){const out=entRenderBase.apply(this,arguments);try{entDecorate();}catch(e){console.warn('enterprise look',e);}return out;};}
