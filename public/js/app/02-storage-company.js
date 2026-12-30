/* ---------- storage ---------- */
/* ---------- journals ---------- */
const DEFAULT_JOURNALS=[
 {seq:1,code:"TAX",name:"Tax Adjustments",type:"general",account:""},
 {seq:5,code:"INV",name:"Customer Invoices",type:"sale",account:"4100"},
 {seq:6,code:"BILL",name:"Vendor Bills",type:"purchase",account:"5200"},
 {seq:7,code:"MISC",name:"Miscellaneous Operations",type:"general",account:""},
 {seq:8,code:"INVVAL",name:"Inventory Valuation",type:"general",account:""},
 {seq:9,code:"FX",name:"Exchange Difference",type:"general",account:""},
 {seq:10,code:"BANK",name:"Bank",type:"bank",account:"1100"},
 {seq:10,code:"BANK2",name:"Bank 0100",type:"bank",account:"1011"},
 {seq:10,code:"BANK3",name:"Bank-Al Rajhi",type:"bank",account:"1012"},
 {seq:10,code:"BANK4",name:"Bank-SABB2425",type:"bank",account:"1013"},
 {seq:10,code:"CASH",name:"Cash",type:"cash",account:"1000"},
 {seq:10,code:"CASH-AHMED",name:"Cash(Ahmed)",type:"cash",account:"1023"},
 {seq:10,code:"CASH-DUAYKAN",name:"Cash (Duaykan)",type:"cash",account:"1025"},
 {seq:10,code:"CASH-SHAFEEQ",name:"Cash (Shafeeq)",type:"cash",account:"1016"},
 {seq:10,code:"CASH-SABIR",name:"Cash(Sabir)",type:"cash",account:"1017"},
 {seq:10,code:"CASH-JASIR",name:"Cash(Jasir)",type:"cash",account:"1018"},
 {seq:10,code:"CASH-MEHFOOZ",name:"Cash(Mehfooz)",type:"cash",account:"1019"},
 {seq:10,code:"CASH-MISFER",name:"Cash (Misfer)",type:"cash",account:"1020"},
 {seq:10,code:"CASH-FAISAL",name:"Cash(Faisal)",type:"cash",account:"1015"},
 {seq:10,code:"CASH-SABEEQ",name:"Cash(Sabeeq)",type:"cash",account:"1021"},
 {seq:10,code:"CASH-MSHAFEER",name:"Cash(M.Shafeer)",type:"cash",account:"1022"},
 {seq:10,code:"CBT",name:"Cash Basis Taxes",type:"general",account:""},
 {seq:10,code:"IFRS16",name:"IFRS 16 Right of Use Asset",type:"general",account:""},
 {seq:10,code:"OPEN",name:"Opening Balance",type:"general",account:"1100"},
 {seq:10,code:"ZAKAT",name:"Zakat",type:"general",account:""}
];
const JOURNAL_BY_SOURCE={INV:'INV',CN:'INV',BILL:'BILL',COGS:'INVVAL',OPEN:'OPEN',FA:'MISC',DEP:'MISC',REV:'MISC',JE:'MISC'};
// A journal is chosen from the posting source, or from the ledger account for bank and cash payments and receipts
function journalFor(source,lines,given){
  if(given) return given;
  if(JOURNAL_BY_SOURCE[source]) return JOURNAL_BY_SOURCE[source];
  const hit=(S.journals||[]).find(j=>j.account&&(j.type==='bank'||j.type==='cash')&&lines.some(l=>String(l.account)===String(j.account)));
  return hit?hit.code:'MISC';
}
const jrnOf=j=>j.journal||journalFor(j.source,j.lines||[]);
const jrnName=c=>(S.journals||[]).find(j=>j.code===c)?.name||c;
const jrnOptions=sel=>(S.journals||[]).map(j=>`<option value="${j.code}" ${j.code===sel?'selected':''}>${esc(j.name)}</option>`).join('');
// Accounting top menu: which page belongs to which top-level item, and the sub-menu under it
const ACC_GROUP={dnote:'cust',payreq:'vend',vouch:'acc',financeops:'acc',dash:'dash',inv:'cust',parties:'cust',items:'cust',bill:'vend',payin:'cust',payout:'vend',je:'acc',fa:'acc',stm:'acc',
 glr:'rep',tbw:'rep',pl:'rep',bsh:'rep',arg:'rep',apg:'rep',vatr:'rep',utl:'rep',rep:'rep',
 vrev:'rev',fup:'fup',coa:'cfg',jrn:'cfg',set:'cfg',imp:'cfg'};
const TB_HEADERS=['Code','Account','Opening Dr','Opening Cr','Debit','Credit','Closing Dr','Closing Cr'];
let rptOpt={kind:'tb',target:'posted',display:'all',from:'',to:'',journals:null,acc:'1000',accs:[],partners:[],ib:false,show:false};
let jePre='', jeFilter='';
function blank(){
  return {jeDrafts:[],company:{nameEn:'Sumou Al Awael Company Ltd',nameAr:'شركة سمو الاوائل للمقاولات العامة',crn:'',vatNo:'',street:'',city:'',postal:'',phone:''},
          fyStart:`${new Date().getFullYear()}-01-01`,coa:DEFAULT_COA.map(a=>({...a})),
          journal:[],journals:DEFAULT_JOURNALS.map(j=>({...j})),customers:[],suppliers:[],items:[],fleet:[],contracts:[],logs:[],settings:{shiftHours:10,lockDate:''},invoices:[],creditNotes:[],creditNoteDrafts:[],bills:[],assets:[],
          quotations:[],customerPos:[],salesOrders:[],customerTimesheets:[],purchaseOrders:[],employees:[],leaves:[],payrolls:[],attendance:[],employeeLoans:[],employeeExpenses:[],eosSettlements:[],gosiRules:[],
          seq:{},icv:0,lastHash:INITIAL_PIH,bankRecons:[],partyRecons:[],costCenters:[],projects:[],budgets:[],recurringJournals:[],periodCloses:[],accountReviews:[],lineTags:{},calendarEvents:[]};
}
function load(){
  try{const d=JSON.parse(localStorage.getItem(KEY));if(d&&d.coa&&d.journal)return {...blank(),...d};}catch(e){}
  return blank();
}
/* ---------- storage: browser copy + optional PC folder (free local edition) ---------- */
const FOLDER_FILE='finance-erp-data.json', BACKUP_DIR='backups', BACKUP_KEEP=90;
const fsSupported=()=>typeof window.showDirectoryPicker==='function';
let folderHandle=null, needsReconnect=false, saveTimer=null, lastBackupDay='';
let folderMsg=fsSupported()?'Not connected. Data stays in this browser only.':'Folder access requires Chrome or Edge on desktop and a secure origin (localhost or HTTPS). Export and Restore still work.';
function save(){
  if(txDepth>0) return true;
  try{ commitStorage(); }catch(e){ window.__erpSaveRejected=true;Promise.resolve().then(()=>{window.__erpSaveRejected=false;});toast(e.message,true);return false; }
  if(folderHandle&&!needsReconnect) scheduleFolderSave();
  return true;
}
function setFolderMsg(m){folderMsg=m; const el=document.getElementById('folderStatus'); if(el) el.textContent=ERPText.text(m);}
function scheduleFolderSave(){
  clearTimeout(saveTimer);
  saveTimer=setTimeout(()=>writeFolder().catch(e=>{setFolderMsg('Save to PC folder failed: '+e.message); toast('PC folder save failed: '+e.message,true);}),1200);
}
async function writeText(fh,text){const w=await fh.createWritable(); await w.write(text); await w.close();}
async function writeFolder(){
  if(!folderHandle) throw new Error('No PC folder is connected. Choose Connect PC folder first.');
  const permission=await folderHandle.queryPermission({mode:'readwrite'}).catch(()=> 'prompt');
  if(permission!=='granted'){
    needsReconnect=true;
    setFolderMsg('Folder permission is required again. Click Reconnect PC folder.');
    throw new Error('The browser no longer has write permission for this folder. Click Reconnect PC folder.');
  }
  const text=JSON.stringify(S,null,2);
  try{
    await writeText(await folderHandle.getFileHandle(FOLDER_FILE,{create:true}),text);
  }catch(e){
    throw new Error('Could not write '+FOLDER_FILE+' in the selected folder. Check that the D: drive is available, the folder is writable, and the file is not blocked. '+(e.message||e.name));
  }
  const day=today();
  if(day!==lastBackupDay){
    try{
      const dir=await folderHandle.getDirectoryHandle(BACKUP_DIR,{create:true});
      await writeText(await dir.getFileHandle(`finance-erp-${day}.json`,{create:true}),text);
      lastBackupDay=day;
      const names=[];
      for await(const [name,h] of dir.entries()) if(h.kind==='file'&&/^finance-erp-\d{4}-\d{2}-\d{2}\.json$/.test(name)) names.push(name);
      names.sort();
      while(names.length>BACKUP_KEEP) await dir.removeEntry(names.shift());
      setFolderMsg('Connected. Main data and daily backup saved to your selected PC folder at '+new Date().toLocaleTimeString('en-GB',{timeZone:RIYADH}));
    }catch(e){
      setFolderMsg('Main data file saved successfully. Automatic backup folder could not be updated: '+(e.message||e.name));
      return;
    }
  }else{
    setFolderMsg('Connected. Main data file saved to your selected PC folder at '+new Date().toLocaleTimeString('en-GB',{timeZone:RIYADH}));
  }
}
async function readFolderFile(){
  let fh;
  try{ fh=await folderHandle.getFileHandle(FOLDER_FILE); }
  catch(e){
    if(e && e.name==='NotFoundError') return null;
    throw new Error('Cannot access '+FOLDER_FILE+' in the selected folder: '+(e.message||e.name));
  }
  let d;
  try{ d=JSON.parse(await (await fh.getFile()).text()); }
  catch(e){ throw new Error(FOLDER_FILE+' exists but could not be read as valid JSON. Keep a copy and use Restore archive if needed. '+(e.message||e.name)); }
  if(!d||!Array.isArray(d.coa)||!Array.isArray(d.journal)) throw new Error(FOLDER_FILE+' is not a valid Sumou Finance ERP archive (required accounting data is missing).');
  return {...blank(),...d};
}
function idbOpen(){return new Promise((res,rej)=>{const r=indexedDB.open('finance-erp-local',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});}
async function idbTx(mode,fn){
  const db=await idbOpen();
  try{
    return await new Promise((resolve,reject)=>{
      const transaction=db.transaction('kv',mode);
      const request=fn(transaction.objectStore('kv'));
      transaction.oncomplete=()=>resolve(request.result);
      transaction.onabort=()=>reject(transaction.error||new Error('IndexedDB transaction aborted'));
    });
  }finally{db.close();}
}
const idbPut=(k,v)=>idbTx('readwrite',st=>st.put(v,k));
const idbGet=k=>idbTx('readonly',st=>st.get(k));
const idbDel=k=>idbTx('readwrite',st=>st.delete(k));
const REV_KEY=KEY+'-revision';
let idbWriteQueue=Promise.resolve();
function queuePrimaryWrite(data){
  const snapshot=JSON.parse(JSON.stringify(data));
  idbWriteQueue=idbWriteQueue.catch(()=>{}).then(()=>idbPut('appData',snapshot));
  idbWriteQueue.catch(e=>{console.error('Primary IndexedDB save failed:',e);toast('Database save failed. Do not close this page; export an archive and check browser storage.',true);});
  return idbWriteQueue;
}
async function applyLoadedState(data){
  S={...blank(),...data}; loadedRev=S.rev||0;
  lastSaved=JSON.stringify({...S,rev:undefined});
  await queuePrimaryWrite(S);
  try{localStorage.setItem(REV_KEY,String(loadedRev));}catch(e){}
}
async function connectFolder(){
  if(!fsSupported()) return toast('Folder connection requires Chrome or Edge on Windows, opened from localhost or HTTPS. Open the ERP using http://127.0.0.1:8000/ and try again.',true);
  let h;
  try{ h=await window.showDirectoryPicker({id:'safetag-finance-folder',mode:'readwrite'}); }
  catch(e){
    if(e && e.name==='AbortError') return; // user cancelled the folder picker
    const detail=e?.name==='SecurityError'?'The ERP must be opened from localhost or HTTPS, not an ordinary file:// address.':(e?.message||e?.name||'Unknown browser error');
    setFolderMsg('Folder picker failed: '+detail);
    return toast('Could not open the folder picker: '+detail,true);
  }
  try{
    const permission=await h.requestPermission({mode:'readwrite'});
    if(permission!=='granted') throw new Error('Write permission was not granted. In the folder picker, allow access to the selected D: drive folder.');
    folderHandle=h;
    needsReconnect=false;
    const existing=await readFolderFile();
    if(existing){
      if(!confirm('This folder already contains finance-erp-data.json. Load that data and replace the data currently open in this browser? Choose Cancel to keep the current browser data.')){
        folderHandle=null;
        setFolderMsg('Folder not connected. Existing browser data has been kept.');
        return render();
      }
      await applyLoadedState(existing);
    }
    // Save the actual finance data first. Remembering the folder handle is optional.
    await writeFolder();
    try{ await idbPut('folder',h); }
    catch(e){ setFolderMsg('Connected for this browser session and data saved. Browser could not remember this folder for next time: '+(e.message||e.name)); }
    toast('PC folder connected and finance data saved');
  }catch(e){
    folderHandle=null;
    const detail=e?.message||e?.name||'Unknown error';
    setFolderMsg('Not connected: '+detail);
    toast('Could not use the selected folder: '+detail,true);
  }
  render();
}
async function reconnectFolder(){
  if(!folderHandle){ needsReconnect=false; return connectFolder(); }
  try{
    const permission=await folderHandle.requestPermission({mode:'readwrite'});
    if(permission!=='granted') throw new Error('Permission was not granted.');
    needsReconnect=false;
    const s=await readFolderFile();
    if(s){
      if(!confirm('Load finance-erp-data.json from the reconnected folder and replace the data currently open in this browser?')) return;
      await applyLoadedState(s);
    }else await writeFolder();
    setFolderMsg('Connected to PC folder.'); render(); toast('Reconnected to PC folder');
  }catch(e){
    needsReconnect=true;
    setFolderMsg('Reconnect failed: '+(e.message||e.name));
    toast('Reconnect failed: '+(e.message||e.name),true);
  }
}
async function disconnectFolder(){
  folderHandle=null; needsReconnect=false; try{await idbDel('folder');}catch(e){}
  setFolderMsg('Not connected. Data stays in this browser only.'); render();
}
async function initFolder(){
  if(!fsSupported()) return;
  let h=null; try{h=await idbGet('folder');}catch(e){}
  if(!h) return;
  folderHandle=h;
  const perm=await h.queryPermission({mode:'readwrite'}).catch(()=>'prompt');
  if(perm!=='granted'){ needsReconnect=true; setFolderMsg('Your PC folder needs permission again. Click Reconnect.'); return render(); }
  try{
    const s=await readFolderFile();
    if(s){await applyLoadedState(s);}
    setFolderMsg('Connected.'); render();
  }catch(e){ folderHandle=null; setFolderMsg('Could not read the PC folder, so nothing will be written to it: '+e.message); render(); }
}
function folderButtons(){
  if(!fsSupported()) return '';
  if(needsReconnect) return `<button onclick="reconnectFolder()">${ERPText.markupLabel("Reconnect PC folder")}</button> <button class="ghost" onclick="disconnectFolder()">${ERPText.markupLabel("Forget folder")}</button>`;
  if(folderHandle) return `<button onclick="writeFolder().then(()=>toast('Saved to PC folder')).catch(e=>toast(e.message,true))">Save now</button> <button class="ghost" onclick="disconnectFolder()">${ERPText.markupLabel("Disconnect")}</button>`;
  return `<button onclick="connectFolder()">${ERPText.markupLabel("Connect PC folder")}</button>`;
}
let S=location.protocol==='file:'?load():blank(), view='home', rep={type:'tb',from:'',to:'',acc:'1100'};
let txDepth=0, loadedRev=S.rev||0;
// Numbering from 1 January 2027: TYPE-YYYY-0001, restarting each year. Earlier dates keep the old formats.
const NUMBERING_2027='2027-01-01';
const newNumbering=date=>String(date||today())>=NUMBERING_2027;
function yearlyTop(stem,rows){
  return (rows||[]).reduce((max,row)=>{const id=String(row.no||row.id||''),n=id.startsWith(stem)?Number(id.slice(stem.length)):0;return Number.isInteger(n)&&n>max?n:max;},0);
}
const yearlyText=(stem,n)=>stem+String(n).padStart(4,'0');
// For documents that can be deleted: the counter stops a number being used twice.
function yearlyCounterNo(prefix,date,rows){
  const year=String(date||today()).slice(0,4),key=`Y-${prefix}-${year}`,stem=`${prefix}-${year}-`;
  S.seq[key]=Math.max(S.seq[key]||0,yearlyTop(stem,rows))+1;return yearlyText(stem,S.seq[key]);
}
// A journal entry made by a document carries that document's number (with a tag for a second entry).
function docJournalId(date,number,tag=''){
  if(!newNumbering(date)||!number)return '';
  const base=tag?`${number}-${tag}`:String(number);let id=base,n=2;
  while((S.journal||[]).some(j=>j.id===id))id=`${base}-${n++}`;
  return id;
}
function nextNo(p,date=today()){
  if(newNumbering(date)){
    if(p==='SO')return yearlyCounterNo('SO',date,S.salesOrders);
    if(p==='CN')return yearlyCounterNo('CN',date,S.creditNotes);
    if(p==='INV'||p==='BILL'){const stem=`${p}-${String(date||today()).slice(0,4)}-`;return yearlyText(stem,yearlyTop(stem,p==='INV'?S.invoices:S.bills)+1);}
  }
  if(p==='JE') return nextJournalId('JE',date,'MISC');
  // New customer invoice and vendor bill numbers use independent monthly sequences.
  // Existing issued customer invoice numbers are never rewritten by this function.
  if(p==='INV'||p==='BILL'){
    const dt=String(date||today()), year=dt.slice(0,4), month=dt.slice(5,7);
    const prefix=`${p}-${year}/${month}`;
    const docs=p==='INV'?(S.invoices||[]):(S.bills||[]);
    let max=0;
    docs.forEach(d=>{
      const n=String(d.no||d.id||'');
      if(n.startsWith(prefix+'-')){
        const v=Number(n.slice((prefix+'-').length));
        if(Number.isInteger(v)&&v>max) max=v;
      }
    });
    return `${prefix}-${String(max+1).padStart(4,'0')}`;
  }
  S.seq[p]=(S.seq[p]||0)+1;return `${p}-${String(S.seq[p]).padStart(5,'0')}`;
}
// Independent monthly journal-entry sequences by transaction type and cash/bank journal.
function nextJournalId(source,date,journalCode){
  const dt=String(date||today()), year=dt.slice(0,4), month=dt.slice(5,7);
  const jr=(S.journals||[]).find(x=>x.code===journalCode);
  if(newNumbering(dt)){
    const money=source==='RCPT'?'RCV':source==='PAY'||source==='REF'?'PAY':'';
    const prefix=money?`${money}-${jr?.type==='cash'?'CSH':'BNK'}`:source==='INV'||source==='BILL'?source:'JE';
    const stem=`${prefix}-${year}-`;
    return yearlyText(stem,yearlyTop(stem,[...(S.journal||[]),...(prefix==='INV'?S.invoices||[]:prefix==='BILL'?S.bills||[]:[])])+1);
  }
  const channel=jr?.type==='cash'?'CASH':jr?.type==='bank'?'BANK':(journalCode==='MISC'?'MISC':'MISC');
  const base=source==='RCPT'?'RCV':source==='PAY'?'PAY':source==='BILL'?'BILL':source==='INV'?'INV':source==='JE'?'JE':'JE';
  const prefix=(source==='INV'||source==='BILL')?`${base}-${year}/${month}`:`${base}-${channel}-${year}/${month}`;
  let max=0;
  (S.journal||[]).forEach(j=>{const id=String(j.id||''); if(id.startsWith(prefix+'-')){const n=Number(id.slice((prefix+'-').length));if(Number.isInteger(n)&&n>max)max=n;}});
  return `${prefix}-${String(max+1).padStart(4,'0')}`;
}
// One-time migration of legacy journal-entry references to the monthly, channel-aware format.
// Only entry IDs and their stored references are changed; dates, journal lines and balances remain untouched.
function migrateJournalReferences(){
  if((S.controlsVersion||0)>=5) return 0;
  const entries=(S.journal||[]).filter(j=>!issuedTaxJournal(j.id)&&(/^(JE|PAY|RCV|BILL)-\d{5}$/.test(String(j.id||''))));
  const idMap={};
  entries.sort((a,b)=>String(a.date||'').localeCompare(String(b.date||'')));
  entries.forEach(j=>{
    const old=String(j.id||''), source=j.source||'JE';
    const supported=['PAY','RCPT','BILL','INV','JE'].includes(source);
    if(!supported) return;
    const journalCode=j.journal||journalFor(source,j.lines||[])||((source==='JE')?'MISC':'');
    const fresh=nextJournalId(source,j.date,journalCode);
    if(fresh!==old){ idMap[old]=fresh; j.id=fresh; }
  });
  const refKeys=new Set(['jeId','cogsJeId','journalId','paymentNo','ref']);
  const visit=(value)=>{
    if(!value||typeof value!=='object') return;
    if(Array.isArray(value)){value.forEach(visit);return;}
    Object.keys(value).forEach(k=>{
      const v=value[k];
      if(refKeys.has(k)&&typeof v==='string'&&idMap[v]) value[k]=idMap[v];
      else if(v&&typeof v==='object') visit(v);
    });
  };
  // Update linked document/payment/reconciliation references and audit references.
  visit(S);
  Object.entries(idMap).forEach(([old,fresh])=>auditLog('journal reference migration',fresh,`Legacy reference ${old} migrated; posted lines unchanged`));
  S.controlsVersion=5;
  return Object.keys(idMap).length;
}

// Sumou numbering standard v6: align every existing posted journal entry with the
// transaction-number format used for new receipts, payments, bills and misc journals.
function migrateAllJournalNumbers(){
  if((S.controlsVersion||0)>=6) return 0;
  const entries=(S.journal||[]).filter(j=>!newNumbering(j.date)).sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||String(a.id||'').localeCompare(String(b.id||'')));
  const counters={}, idMap={};
  const channelFor=j=>{
    const jr=(S.journals||[]).find(x=>x.code===j.journal);
    if(jr?.type==='cash') return 'CASH';
    if(jr?.type==='bank') return 'BANK';
    return 'MISC';
  };
  entries.forEach(j=>{
    const src=String(j.source||'');
    let prefix='';
    if(src==='RCPT') prefix=`RCV-${channelFor(j)}-${String(j.date||today()).slice(0,7).replace('-','/')}`;
    else if(src==='PAY') prefix=`PAY-${channelFor(j)}-${String(j.date||today()).slice(0,7).replace('-','/')}`;
    else if(src==='BILL') prefix=`BILL-${String(j.date||today()).slice(0,7).replace('-','/')}`;
    else if(src==='JE') prefix=`JE-MISC-${String(j.date||today()).slice(0,7).replace('-','/')}`;
    else return; // Keep reversals and other special journals under their own references.
    counters[prefix]=(counters[prefix]||0)+1;
    const fresh=`${prefix}-${String(counters[prefix]).padStart(4,'0')}`;
    if(j.id!==fresh){idMap[j.id]=fresh;j.id=fresh;}
  });
  const replaceDeep=(v)=>{
    if(!v||typeof v!=='object') return;
    if(Array.isArray(v)){v.forEach(replaceDeep);return;}
    Object.keys(v).forEach(k=>{
      const x=v[k];
      if(typeof x==='string'&&idMap[x]) v[k]=idMap[x];
      else if(typeof x==='string'&&/^(memo|description|reference)$/i.test(k)){
        let z=x; Object.entries(idMap).forEach(([old,fresh])=>{z=z.split(old).join(fresh);}); v[k]=z;
      } else if(x&&typeof x==='object') replaceDeep(x);
    });
  };
  replaceDeep(S);
  (S.payments||[]).forEach(p=>{if(p.jeId&&idMap[p.jeId])p.jeId=idMap[p.jeId];if(p.no&&idMap[p.no]){p.no=idMap[p.no];p.id=p.no;}});
  S.controlsVersion=6;
  if(Object.keys(idMap).length) auditLog('journal numbering migration','v6',`${Object.keys(idMap).length} posted journal references aligned to current transaction numbering`);
  return Object.keys(idMap).length;
}
function nextPONo(date){if(newNumbering(date))return yearlyCounterNo('PO',date,S.purchaseOrders);const dt=String(date||today()), yyyy=dt.slice(0,4), mm=dt.slice(5,7), k=`POM-${yyyy}-${mm}`;
  S.seq[k]=(S.seq[k]||0)+1; return `PO-${yyyy}/${mm}-${String(S.seq[k]).padStart(4,'0')}`;}
function nextQuoteNo(kind,date){if(newNumbering(date))return yearlyCounterNo(`QT-${kind==='MT'?'MT':'EQ'}`,date,S.quotations);const dt=String(date||today()), yyyy=dt.slice(0,4), mm=dt.slice(5,7), kd=kind==='MT'?'MT':'EQ', k=`QTM-${kd}-${yyyy}-${mm}`;
  S.seq[k]=(S.seq[k]||0)+1; return `QT-${kd}-${yyyy}/${mm}-${String(S.seq[k]).padStart(4,'0')}`;}
const acc=c=>S.coa.find(a=>a.code===String(c));

/* ---------- company profile ---------- */
function companyIssues(){
  const c=S.company, m=[];
  if(!c.nameEn&&!c.nameAr) m.push('legal name');
  if(!c.nameAr) m.push('Arabic legal name');
  if(!validVat(c.vatNo)) m.push('15-digit VAT number (starts and ends with 3)');
  if(!c.crn) m.push('CR number');
  if(!c.street||!c.city) m.push('street and city');
  return m;
}
function requireCompany(){const m=companyIssues();if(m.length) throw new Error('Complete the company profile first: '+m.join(', '));}

