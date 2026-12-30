/* =====================================================================
   Cloud connector
   ---------------------------------------------------------------------
   When the ERP is served by server/server.js, this file:
     • asks the user to sign in (or to create the first administrator),
     • loads the company data from the server,
     • sends every saved change to the server with the revision it was based on,
       so two people can never overwrite each other's work silently,
     • blocks changes for view-only users,
     • stamps the signed-in user's name on the audit log.
   When the page is opened as a file or from plain static hosting (no /api), it does
   nothing and the original offline storage is used.
   ===================================================================== */
(function(){
  const API='api/';
  const Access=window.ERPAccess;
  const st={user:null,rev:0,sending:false,pending:null,conflict:null,readOnly:false,offline:false,freeHosting:false,pollAfterMs:10000,lastOk:'',poll:null,remote:null,lastLocal:null,locked:false};

  async function call(path,opt={}){
    const r=await fetch(API+path,{credentials:'same-origin',cache:'no-store',...opt,
      headers:{'Content-Type':'application/json','X-ERP':'1',...(opt.headers||{})}});
    let body=null; try{ body=await r.json(); }catch(e){}
    return {status:r.status,ok:r.ok,body:body||{}};
  }

  /* ---------- small UI pieces (match the ERP's navy theme) ---------- */
  function css(){
    if(document.getElementById('cloudCss')) return;
    const s=document.createElement('style'); s.id='cloudCss';
    s.textContent=`.cl-back{position:fixed;inset:0;background:rgba(15,35,60,.55);display:flex;align-items:center;justify-content:center;z-index:99999;font-family:inherit}
    .cl-box{background:#fff;border-radius:14px;padding:26px 28px;width:min(420px,92vw);box-shadow:0 20px 60px rgba(0,0,0,.25);color:#263442}
    .cl-box h2{margin:0 0 4px;color:#173B63;font-size:20px}.cl-box p{margin:6px 0 14px;color:#657383;font-size:13px;line-height:1.5}
    .cl-box label{display:block;font-size:12px;color:#455468;margin:10px 0 4px;text-align:left}
    .cl-box input{width:100%;box-sizing:border-box;padding:9px 11px;border:1px solid #cbd5e1;border-radius:8px;font:inherit}
    .cl-box button{margin-top:16px;width:100%;padding:10px;border:0;border-radius:8px;background:#173B63;color:#fff;font:inherit;font-weight:600;cursor:pointer}
    .cl-box button.ghost{background:#EEF2F6;color:#173B63}.cl-err{color:#b42318;font-size:13px;min-height:18px;margin-top:8px}
    .cl-bar{position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:9999;background:#173B63;color:#fff;border-radius:10px;padding:9px 14px;font-size:13px;box-shadow:0 8px 24px rgba(0,0,0,.2);display:flex;gap:10px;align-items:center;max-width:92vw}
    .cl-bar.warn{background:#b54708}.cl-bar.bad{background:#b42318}.cl-bar button{background:#fff;color:#173B63;border:0;border-radius:6px;padding:5px 10px;font:inherit;cursor:pointer}
    .cl-user{position:fixed;right:12px;bottom:12px;z-index:9998;background:#fff;border:1px solid #DCE5EE;border-radius:20px;padding:5px 12px;font-size:12px;color:#455468;box-shadow:0 2px 8px rgba(0,0,0,.06)}
    .cl-user a{color:#173B63;margin-left:8px;cursor:pointer;text-decoration:underline}`;
    document.head.appendChild(s);
  }
  function modal(html){ css(); close(); const d=document.createElement('div'); d.className='cl-back'; d.id='clModal'; d.innerHTML=`<div class="cl-box">${html}</div>`; document.body.appendChild(d); const i=d.querySelector('input'); if(i) setTimeout(()=>i.focus(),30); return d; }
  function close(){ document.getElementById('clModal')?.remove(); }
  function bar(msg,kind,btns){ css(); let b=document.getElementById('clBar'); if(!msg){ b?.remove(); return; }
    if(!b){ b=document.createElement('div'); b.id='clBar'; document.body.appendChild(b); }
    b.className='cl-bar '+(kind||''); b.innerHTML=`<span>${ERPText.text(msg)}</span>`;
    (btns||[]).forEach(([t,fn])=>{ const x=document.createElement('button'); x.textContent=ERPText.text(t); x.onclick=fn; b.appendChild(x); }); }
  function badge(){ css(); let b=document.getElementById('clUser'); if(!b){ b=document.createElement('div'); b.id='clUser'; b.className='cl-user'; (document.getElementById('workspaceTools')||document.body).appendChild(b); }
    const u=st.user,name=u.name||u.username,initial=Array.from(name||'U')[0].toUpperCase(),role=u.role==='viewer'?'view only':u.role==='custom'?'custom access':({admin:'manager',hr:'human resources'})[u.role]||u.role;
    b.innerHTML=`<button type="button" id="reqOpen" onclick="openRequests()">📋 <span id="reqCount"></span></button><button type="button" class="workspace-account workspace-profile-button" data-account-profile title="${ERPText.markupLabel("My profile & contact details")}"><span class="erp-account-avatar" data-account-avatar><span class="workspace-avatar" aria-hidden="true">${escH(initial)}</span></span><span class="workspace-account-text"><strong title="${escH(name)}">${escH(name)}</strong><small>${escH(ERPText.text(role))}</small></span>${window.ERPProfiles?.icon('user','erp-profile-button-icon')||''}</button> ${u.role==='admin'?'':("<a href=\"admin.html?tab=password\">"+ERPText.markupLabel("My password")+"</a>")} <button type="button" id="clOut">${ERPText.markupLabel("Sign out")}</button>`;
    window.ERPAlerts?.mount(u,b);
    window.ERPProfiles?.bindAccount(u,b);
    b.querySelector('#clOut').onclick=async()=>{ const queue=window.ERPLive?.outbox;if((st.pending||st.sending)&&!confirm(ERPText.text("Some changes are still being saved. Sign out anyway?"))) return; if(queue?.waiting()&&!confirm(ERPText.text("Some messages have not been sent yet and will be lost. Sign out anyway?"))) return; queue?.clear(); await call('logout',{method:'POST'}); location.reload(); }; }
  const escH=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  function downloadMine(){ const blob=new Blob([JSON.stringify(S,null,2)],{type:'application/json'}); const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=`erp-unsaved-copy-${new Date().toISOString().slice(0,16).replace(/[:T]/g,'-')}.json`; a.click(); }

  /* ---------- sign-in / first administrator ---------- */
  function askLogin(note){
    return new Promise(res=>{
      const d=modal(`<h2>${ERPText.markupLabel("Sign in")}</h2><p>${note||ERPText.text("Enter your ERP user name and password.")}</p>
        <form><label>${ERPText.markupLabel("User name")}</label><input name="u" autocomplete="username" required><label>${ERPText.markupLabel("Password")}</label><input name="p" type="password" autocomplete="current-password" required>
        <div class="cl-err"></div><button>${ERPText.markupLabel("Sign in")}</button></form>`);
      d.querySelector('form').onsubmit=async e=>{ e.preventDefault(); const f=e.target, err=d.querySelector('.cl-err'); err.textContent='';
        const r=await call('login',{method:'POST',body:JSON.stringify({username:f.u.value.trim(),password:f.p.value})});
        if(r.ok){ close(); res(r.body.user); } else err.textContent=ERPText.text(r.body.error||'Sign-in failed'); };
    });
  }
  function askSetup(tokenRequired){
    return new Promise(res=>{
      const d=modal(`<h2>${ERPText.markupLabel("Create the administrator")}</h2><p>${ERPText.markupLabel("This server has no users yet. The first account is the administrator, who can add other users later.")}</p>
        <form>${tokenRequired?("<label>"+ERPText.markupLabel("Private server setup token")+"</label><input name=\"token\" type=\"password\" required autocomplete=\"off\">"):''}<label>${ERPText.markupLabel("Full name")}</label><input name="n" required><label>${ERPText.markupLabel("User name")}</label><input name="u" required pattern="[A-Za-z0-9._-]{3,40}" title="3–40 letters, numbers, dot, dash or underscore">
        <label>${ERPText.markupLabel("Password (at least 10 characters)")}</label><input name="p" type="password" minlength="10" required autocomplete="new-password"><label>${ERPText.markupLabel("Repeat password")}</label><input name="p2" type="password" minlength="10" required autocomplete="new-password">
        <div class="cl-err"></div><button>${ERPText.markupLabel("Create administrator")}</button></form>`);
      d.querySelector('form').onsubmit=async e=>{ e.preventDefault(); const f=e.target, err=d.querySelector('.cl-err'); err.textContent='';
        if(f.p.value!==f.p2.value){ err.textContent=ERPText.text("The passwords do not match"); return; }
        const r=await call('setup',{method:'POST',body:JSON.stringify({name:f.n.value.trim(),username:f.u.value.trim(),password:f.p.value,setupToken:f.token?.value})});
        if(r.ok){ close(); res(r.body.user); } else err.textContent=ERPText.text(r.body.error||'Could not create the administrator'); };
    });
  }
  function askFirstData(){
    return new Promise(res=>{
      const d=modal(`<h2>${ERPText.markupLabel("Company data")}</h2><p>The server has no company data yet. Upload a backup exported from the offline ERP (the JSON file from <b>${ERPText.markupLabel("Export")}</b>, or <b>finance-erp-data.json</b> from your PC folder), or start with an empty company.</p>
        <label>${ERPText.markupLabel("Backup file (.json)")}</label><input type="file" accept=".json,application/json"><div class="cl-err"></div>
        <button id="clUp">${ERPText.markupLabel("Upload backup")}</button><button class="ghost" id="clEmpty">${ERPText.markupLabel("Start with empty company")}</button>`);
      const err=d.querySelector('.cl-err');
      d.querySelector('#clUp').onclick=async()=>{ const f=d.querySelector('input').files[0]; if(!f){ err.textContent=ERPText.text("Choose the backup file first"); return; }
        let data; try{ data=JSON.parse(await f.text()); }catch(e){ err.textContent=ERPText.text("This file is not valid JSON"); return; }
        if(!data||!Array.isArray(data.coa)||!Array.isArray(data.journal)){ err.textContent=ERPText.text("This is not an ERP backup (chart of accounts or journal missing)"); return; }
        close(); res({...blank(),...data}); };
      d.querySelector('#clEmpty').onclick=()=>{ if(!confirm(ERPText.text("Start with an empty company? You can still restore a backup later from the ERP."))) return; close(); res(blank()); };
    });
  }

  /* ---------- saving ---------- */
  function lockSession(message){
    window.ERPLive?.stop();window.dispatchEvent(new CustomEvent('erp-session-end'));
    st.locked=true;st.pending=null;st.remote=null;st.lastLocal=null;st.user=null;S=blank();
    document.getElementById('app').replaceChildren();document.getElementById('nav').replaceChildren();document.getElementById('rail').replaceChildren();document.getElementById('launcher').replaceChildren();document.getElementById('clUser')?.remove();stCloseCommand();bar('');
    modal(`<h2>${ERPText.markupLabel("Session ended")}</h2><p>${escH(message)}</p><button onclick="location.reload()">${ERPText.markupLabel("Sign in again")}</button>`);
  }
  /* ---------- fast copies and changes ----------
     The saved copies (st.lastLocal, st.remote) are never changed in place. A new copy reuses every record and list of
     the previous one whose content did not change, so a save copies only what changed, and two copies are compared
     by identity first. Each record's JSON text is kept beside it. */
  const jsonText=new WeakMap();
  const jsonOf=v=>{if(v&&typeof v==='object'){let t=jsonText.get(v);if(t===undefined){t=JSON.stringify(v);jsonText.set(v,t);}return t;}return JSON.stringify(v);};
  const fromText=t=>{const v=JSON.parse(t);if(v&&typeof v==='object')jsonText.set(v,t);return v;};
  function snapshotOf(base){
    const out={};
    for(const k of Object.keys(S)){
      const v=S[k];
      if(Array.isArray(v)){
        const b=Array.isArray(base?.[k])?base[k]:null,list=new Array(v.length);let same=!!b&&b.length===v.length,byKey=null;
        for(let i=0;i<v.length;i++){
          const t=JSON.stringify(v[i])??'null';let r;
          if(b&&i<b.length&&jsonOf(b[i])===t)r=b[i];
          else{
            const key=Access.rowKey(v[i]);
            if(b&&key!==null){if(!byKey){byKey=new Map();for(const x of b){const kx=Access.rowKey(x);if(kx!==null&&!byKey.has(kx))byKey.set(kx,x);}}
              const old=byKey.get(key);if(old&&jsonOf(old)===t)r=old;}
            if(r===undefined)r=fromText(t);
          }
          if(r!==b?.[i])same=false;list[i]=r;
        }
        out[k]=same?b:list;
      }else{
        const t=JSON.stringify(v);if(t===undefined)continue;
        out[k]=base&&Object.hasOwn(base,k)&&jsonOf(base[k])===t?base[k]:fromText(t);
      }
    }
    return out;
  }
  const NOT_SENT=new Set(['__proto__','prototype','constructor','audit','rev']);
  const sameValue=(a,b)=>a===b||(Array.isArray(a)&&Array.isArray(b)?a.length===b.length&&a.every((x,i)=>x===b[i]||jsonOf(x)===jsonOf(b[i])):jsonOf(a)===jsonOf(b));
  function changesBetween(before,after){
    const changes={},remove=[];
    for(const k of new Set([...Object.keys(before),...Object.keys(after)])){
      if(NOT_SENT.has(k)||sameValue(before[k],after[k]))continue;
      if(!Object.hasOwn(after,k))remove.push(k);else changes[k]=after[k];
    }
    return {changes,remove};
  }
  // Large lists are sent as row patches (see expandRows in access-policy.js) when the result is certain to be the same.
  async function rowPatch(before,after){
    if(!(before.length>=50)||!globalThis.crypto?.subtle)return null;
    const prev=Access.rowIndex(before),next=Access.rowIndex(after);if(!prev||!next)return null;
    const upsert=[],drop=[];
    for(const [k,i] of prev)if(!next.has(k))drop.push(k);
    for(let i=0;i<after.length;i++){const k=Access.rowKey(after[i]);const j=prev.get(k);if(j===undefined||before[j]!==after[i]&&jsonOf(before[j])!==jsonOf(after[i]))upsert.push(after[i]);}
    if(upsert.length*2>after.length)return null;
    const rebuilt=Access.applyRows(before,{upsert,drop});
    if(!rebuilt||rebuilt.length!==after.length||rebuilt.some((r,i)=>Access.rowKey(r)!==Access.rowKey(after[i])))return null;
    const bytes=new TextEncoder().encode('['+before.map(r=>jsonOf(r)??'null').join(',')+']');
    const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
    return {base:hash,upsert,drop};
  }
  async function pump(full=false){
    if(st.sending||!st.pending||st.conflict||st.locked)return;
    st.sending=true;const snap=st.pending;st.pending=null;let again=false;
    try{
      const patch=changesBetween(st.remote,snap);
      if(!full&&!st.fullRows){
        const rows={};
        for(const [k,v] of Object.entries(patch.changes)){
          if(!Array.isArray(v)||!Array.isArray(st.remote[k]))continue;
          const row=await rowPatch(st.remote[k],v).catch(()=>null);if(row){rows[k]=row;delete patch.changes[k];}
        }
        if(Object.keys(rows).length)patch.rows=rows;
      }
      const op=(crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random().toString(16).slice(2));
      const r=await call('data',{method:'PATCH',body:JSON.stringify({baseRev:st.rev,op,...patch})});
      // The server's copy of a list differs from the one this page started from: send the whole lists once.
      if(r.status===409&&r.body.code==='rows_base'){st.pending=st.pending||snap;again=true;}
      else if(r.ok){st.rev=r.body.rev;st.remote=snap;
        if(Array.isArray(r.body.events)){S.audit=[...(S.audit||[]).filter(e=>!e.local),...r.body.events];window.dispatchEvent(new CustomEvent('erp-activity',{detail:r.body.events}));}st.offline=false;st.lastOk=new Date().toLocaleTimeString();if(!st.pending){bar('');if(st.reloadAfterSave)location.reload();}}
      else if(r.status===409){st.conflict=r.body;bar('Not saved: another user has saved newer data. Download your permitted working copy or reload.','bad',[['Download my copy',downloadMine],['Reload latest',()=>location.reload()]]);}
      else if(r.status===401){lockSession(r.body.error||'Access changed. Sign in again.');}
      else {st.conflict=r.body;bar(escH(r.body.error||'Server rejected the change. Reload before continuing.'),'bad',[['Download my copy',downloadMine],['Reload',()=>location.reload()]]);}
    }catch(e){
      st.pending=st.pending||snap;st.offline=true;bar('Server unavailable. The change is not saved yet.','warn',[['Retry now',()=>pump()]]);setTimeout(pump,5000);
    }finally{st.sending=false;if(again)pump(true);else if(st.pending&&!st.offline&&!st.conflict&&!st.locked)pump();}
  }
  function hookAudit(){
    const baseAudit=auditLog;
    // Entries written in the browser are provisional: the server keeps its own log and returns it after each save.
    auditLog=function(action,ref,detail){ baseAudit(action,ref,detail); const a=S.audit&&S.audit[S.audit.length-1]; if(a&&st.user){ a.by=`${st.user.name||st.user.username} (${st.user.username})`; a.local=true; } };
  }
  function installHooks(){
    storedRev=function(){return loadedRev;};
    commitStorage=function(){
      if(st.locked)throw Error('Session ended');
      const snap=snapshotOf(st.lastLocal),patch=changesBetween(st.lastLocal,snap);
      if(!Object.keys(patch.changes).length&&!patch.remove.length)return;
      // The target collection, not the currently displayed workspace, owns a write.
      // For example a purchase editor may create a supplier PO from a read-only sales order.
      if(st.readOnly){S=JSON.parse(JSON.stringify(st.lastLocal));throw Error('Read-only account: changes are not allowed.');}
      if(st.conflict){S=JSON.parse(JSON.stringify(st.lastLocal));throw Error('Reload before making further changes.');}
      try{Access.apply(st.lastLocal,st.user,patch);}catch(e){S=JSON.parse(JSON.stringify(st.lastLocal));throw Error(e.message+' — ask your administrator for the linked module access.');}
      st.lastLocal=snap;st.pending=snap;pump();
      bar('Saving to company server…','');
    };
    // Imports and restores use the same guarded commit path; no local cloud data cache.
    queuePrimaryWrite=function(){commitStorage();return Promise.resolve();};
    folderButtons=function(){return '';};setFolderMsg('Cloud edition: data is saved on the company server.');
    window.addEventListener('beforeunload',e=>{if(st.pending||st.sending){e.preventDefault();e.returnValue='';}});
    st.poll=setInterval(async()=>{
      if(st.locked||(st.freeHosting&&document.hidden))return;
      try{
        const me=await call(st.freeHosting?'rev':'me');if(me.status===401||me.status===403){lockSession('Your account or permissions changed.');return;}
        if(me.ok&&(JSON.stringify(me.body.user.permissions)!==JSON.stringify(st.user.permissions)||JSON.stringify(me.body.user.actionPermissions)!==JSON.stringify(st.user.actionPermissions)||JSON.stringify(me.body.user.disabledWorkspaces||[])!==JSON.stringify(st.user.disabledWorkspaces||[]))){lockSession('Your permissions changed.');return;}
        if(st.pending||st.sending||st.conflict)return;
        const r=st.freeHosting?me:await call('rev');if(r.ok&&r.body.rev>st.rev&&!document.getElementById('clBar'))bar('Newer company data is available.','',[['Reload',()=>location.reload()]]);
      }catch(e){}
    },st.pollAfterMs);
  }
  /* ---------- start ---------- */
  async function start(localBoot){
    let s,ready=false,signedOut=false;
    if(location.protocol==='file:')return localBoot();
    try{
      // Compatible with older servers/expired sessions. Only use the authenticated
      // result when the server confirms the company projection and user together.
      const boot=await call('bootstrap').catch(()=>null);
      ready=!!(boot?.ok&&boot.body.cloud&&boot.body.user&&(boot.body.user.role==='employee'||Object.hasOwn(boot.body,'data')));
      // A current server includes only the already-public status fields with a
      // 401. This avoids another status/me request on a confirmed signed-out start.
      signedOut=!!(boot?.status===401&&boot.body.cloud&&typeof boot.body.needsSetup==='boolean'&&!boot.body.user&&!Object.hasOwn(boot.body,'data'));
      s=ready?boot:signedOut?{...boot,ok:true}:await call('status');
    }catch(e){modal(("<h2>"+ERPText.markupLabel("Server unavailable")+"</h2><p>"+ERPText.markupLabel("Connect to the ERP server to sign in.")+"</p><button onclick=\"location.reload()\">"+ERPText.markupLabel("Retry")+"</button>"));return;}
    if(!s.ok||!s.body.cloud){modal(("<h2>"+ERPText.markupLabel("ERP server required")+"</h2><p>"+ERPText.markupLabel("Run the Node.js server. Static hosting does not provide secure access.")+"</p>"));return;}            // no ERP server: offline edition
    st.freeHosting=s.body.freeHosting===true;st.pollAfterMs=st.freeHosting?Math.max(30000,Math.min(120000,Number(s.body.pollAfterMs)||45000)):10000;
    window.ERPCloud.active=true;
    try{
      let me=ready?s.body.user:s.body.needsSetup?await askSetup(s.body.setupTokenRequired):signedOut?null:(await call('me')).body.user;
      if(!me) me=await askLogin();
      if(me.role==='employee'){st.user=me;await window.ERPSelf.show(me,call);return;}
      st.user=me; st.readOnly=!Object.keys(Access.modules).some(m=>Access.can(me,m,'write'));
      let d=ready?s:await call('data');
      if(d.status===401){st.user=me=await askLogin();if(me.role==='employee'){await window.ERPSelf.show(me,call);return;}st.readOnly=!Object.keys(Access.modules).some(m=>Access.can(me,m,'write'));d=await call('data');}
      if(!d.ok)throw Error(d.body.error||'Data unavailable');
      let data=d.body.data; st.rev=d.body.rev||0;
      if(!data){
        if(me.role!=='admin'){ modal(("<h2>"+ERPText.markupLabel("No company data yet")+"</h2><p>"+ERPText.markupLabel("An administrator must upload the company data before you can use the ERP.")+"</p>")); return; }
        data=await askFirstData();
        const r=await call('data',{method:'PUT',body:JSON.stringify({baseRev:0,data})});
        if(!r.ok){ modal(`<h2>${ERPText.markupLabel("Could not save")}</h2><p>${escH(r.body.error||'Server error')}</p>`); return; }
        st.rev=r.body.rev;
      }
      S={...blank(),...data};loadedRev=S.rev||0;
      for(const k of ['coa','journals','journal'])if(!Access.keyCan(me,k))S[k]=[];
      // Defaults are for rendering only; never upload unseen data collections.
      hr43Init();ensureInventory({addAccounts:false});
      if(location.search&&new URLSearchParams(location.search).get('workspace')==='settings'){
        if(canView('set')){view='set';ui.app='settings';}
        // The link back from user management opens Settings once; a reload afterwards opens the home screen.
        try{const u=new URL(location.href);u.searchParams.delete('workspace');history.replaceState(history.state,'',u.pathname+u.search+u.hash);}catch{}
      }
      if(typeof restoreWorkspaceLanguageRoute==='function')restoreWorkspaceLanguageRoute();
      view=canView(view)?view:(Object.keys(VIEWS).find(v=>canView(v))||'');
      // One copy serves as both the server's and the last local state: neither is ever changed in place
      // (each save replaces them), and copying several megabytes twice slowed every start.
      st.remote=st.lastLocal=JSON.parse(JSON.stringify(S));
      hookAudit();installHooks();
      // Login must not rewrite imported charts, payment registers or company VAT fields.
      render();badge();
      if(st.readOnly&&view!=='discuss')bar('Read-only access: no changes can be saved.','warn',[['OK',()=>bar('')]]);
    }catch(e){
      console.error(e); modal(`<h2>${ERPText.markupLabel("Could not start")}</h2><p>${escH(e.message||e)}</p><button onclick="location.reload()">${ERPText.markupLabel("Try again")}</button>`);
    }
  }
  if(typeof window.addEventListener==='function')window.addEventListener('erp-profile-updated',e=>{if(st.user&&String(e.detail?.username).toLowerCase()===String(st.user.username).toLowerCase())badge();});
  async function restoreArchive(data){
    if(st.user?.role!=='admin'||st.locked)throw Error('Administrator only');
    if(st.pending||st.sending||st.conflict)throw Error('Resolve pending changes before restoring an archive.');
    const r=await call('data',{method:'PUT',body:JSON.stringify({baseRev:st.rev,data,note:'Company archive restored'})});
    if(!r.ok)throw Error(r.body.error||'Archive restoration failed.');
    location.reload();
  }
  // relabel: redraw the account badge after an in-place language change.
  window.ERPCloud={start,restoreArchive,active:false,state:st,relabel:()=>{if(st.user&&!st.locked)badge();}};
})();
