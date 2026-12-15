/* ---------- start-up ----------
   Cloud edition: when the page is served by the ERP server (server/server.js), data is loaded from and saved to
   the server for every signed-in user (see js/cloud.js). Otherwise (opened as a file, or on plain static hosting)
   the original offline storage is used: browser database + optional PC folder. */
async function bootStorage(){
  try{
    const primary=await idbGet('appData');
    if(primary&&primary.coa&&primary.journal){
      S={...blank(),...primary}; loadedRev=S.rev||0;
    }else{
      // One-time, non-destructive migration from the old Local Storage database.
      let legacy=null;
      try{legacy=JSON.parse(localStorage.getItem(KEY)||'null');}catch(e){}
      if(legacy&&legacy.coa&&legacy.journal){S={...blank(),...legacy}; await idbPut('appData',S);}
      else await idbPut('appData',S);
    }
    // Run the existing Sumou data migrations only after the saved database has loaded.
    if((S.controlsVersion||0)<3){ try{ atomicRun(applyJournalSetup); }catch(e){ console.warn('journal setup skipped: '+e.message); } }
    if((S.controlsVersion||0)<4){ try{ atomicRun(()=>{ if(!S.company.vatNo) { S.company.vatNo='314858206100003'; auditLog('setup','company','VAT number set'); } S.controlsVersion=4; }); }catch(e){ console.warn('VAT setup skipped: '+e.message); } }
    try{ atomicRun(backfillLegacyPaymentRegister); }catch(e){ console.warn('legacy payment register migration skipped: '+e.message); }
    try{localStorage.setItem(REV_KEY,String(loadedRev));}catch(e){}
    lastSaved=JSON.stringify({...S,rev:undefined});
    hr43Init();
    restoreWorkspaceLanguageRoute();
    render();
    await initFolder();
  }catch(e){
    console.error('Sumou database initialization failed:',e);
    setFolderMsg('Database initialization warning: '+(e.message||e.name)+'. Export or restore an archive if required.');
    render();
  }
}

if(window.ERPCloud) ERPCloud.start(bootStorage); else bootStorage();
