'use strict';
/* One Back button on every screen (owner's reports file, section 5, 27 Dec 2026): returns to the previous screen with its
   tab, filters and position. A new-record form is skipped once it is saved or closed. It replaces "Back to sales order"
   and "Back to purchase order". The names in the path at the top are clickable. */
const navBack=(()=>{
  const stack=[],MAX=40;let cur=null,moving=false,step=0;
  // One click may pass through a list on its way to a document; only the place where it ends counts.
  for(const e of ['click','keydown','submit'])document.addEventListener?.(e,()=>{step++;},true);
  const get=f=>{try{return f();}catch{return undefined;}};
  // The open record or form of each screen; a change of any of these is a new place.
  const formOpen=()=>!!(Object.values(ui.newOpen||{}).some(Boolean)||ui.wfDirect||ui.g1po||ui.prNew||draft.wfEdit||draft.itemEdit||draft.qtEdit||draft.ctsEdit||draft.stsEdit||get(()=>saForm));
  const place=()=>[view,get(()=>avUi[view]?.open)||'',view==='so'?soUi.open:'',view==='po'?poUi.open:'',view==='equip'?eqUi.open:'',isRep()?(rcUi.home?'list':rep.type+(rep.type==='soa'?stm.kind+':'+stm.id:'')):'',formOpen()?'form':''].join('|');
  const isRep=()=>view==='rep'||!!RC_ALIAS[view];
  const copy=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
  const take=()=>({key:place(),view,app:ui.app,form:formOpen(),scroll:0,step,at:Date.now(),av:copy(avUi[view]),so:view==='so'?copy(soUi):null,po:view==='po'?copy(poUi):null,eq:view==='equip'?copy(eqUi):null,
    rep:isRep()?{type:rep.type,home:rcUi.home,state:copy(rcUi.per[rep.type]),stm:copy(stm)}:null});
  function before(){if(cur&&!moving&&cur.key.split('|')[0]===shown)cur.scroll=window.scrollY||0;}
  let shown='';
  function after(){
    const next=take();shown=view;
    if(moving||!cur||next.key===cur.key){if(cur&&next.key===cur.key)Object.assign(next,{scroll:cur.scroll,step:cur.step,at:cur.at});cur=next;return;}
    const passing=cur.step===step&&Date.now()-cur.at<1000;
    // Going to the place just left (for example through the list button) is a step back, not a new step.
    if(stack.length&&stack.at(-1).key===next.key)stack.pop();
    else if(!passing&&!cur.form&&cur.view!=='home'){stack.push(cur);if(stack.length>MAX)stack.shift();}
    cur=next;
  }
  function back(){avGuard(()=>{
    let s=stack.pop();while(s&&!canView(s.view))s=stack.pop();if(!s)return;
    moving=true;
    try{
      go(s.view,s.app);
      if(s.av)Object.assign(avState(s.view),s.av);if(s.so)Object.assign(soUi,s.so);if(s.po)Object.assign(poUi,s.po);if(s.eq)Object.assign(eqUi,s.eq);
      if(s.rep){rep.type=s.rep.type;Object.assign(rcUi,{home:s.rep.home,win:false,form:null});if(s.rep.state)rcUi.per[s.rep.type]=s.rep.state;if(s.rep.type==='soa')stm=s.rep.stm;}
      render();
    }finally{moving=false;}
    cur=take();cur.scroll=s.scroll;const y=s.scroll;requestAnimationFrame(()=>requestAnimationFrame(()=>window.scrollTo?.(0,y)));
  });}
  return {before,after,back,can:()=>stack.length>0,forget:()=>{stack.length=0;}};
})();
// Module name in the path: the first screen of the module.
function navModule(){const app=appOfView(view);if(app&&APPS[app])openApp(app);}
if(typeof render==='function'){const navRenderBase=render;render=function(){navBack.before();const out=navRenderBase.apply(this,arguments);if(window.ERPCloud?.state?.lastLocal||!window.ERPCloud?.active)navBack.after();return out;};}
