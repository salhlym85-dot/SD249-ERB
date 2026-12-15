/* ---------- journals: types, sequence prefixes, editable journals ---------- */
const JRN_TYPES=[['sale','Sales'],['purchase','Purchase'],['cash','Cash'],['bank','Bank'],['credit','Credit Card'],['general','Miscellaneous']];
const jrnTypeLabel=t=>(JRN_TYPES.find(x=>x[0]===t)||[0,t])[1];
const jrnTypeOpts=sel=>JRN_TYPES.map(([v,l])=>`<option value="${v}" ${v===sel?'selected':''}>${l}</option>`).join('');
// journals from the company's journal list: [code, name, type, sequence prefix, default account]
const JOURNAL_SETUP=[
 ['TAX','Tax Adjustments','general','TA',''],
 ['INV','Customer Invoices','sale','INV','4100'],
 ['BILL','Vendor Bills','purchase','BILL','5200'],
 ['MISC','Miscellaneous Operations','general','MISC',''],
 ['INVVAL','Inventory Valuation','general','STJ',''],
 ['FX','Exchange Difference','general','EXCH',''],
 ['BANK','Bank','bank','BNK1','1100'],
 ['BANK2','Bank 0100','bank','BNK2','1011'],
 ['BANK3','Bank-Al Rajhi','bank','BNK3','1012'],
 ['BANK4','Bank-SABB2425','bank','BNK4','1013'],
 ['CASH','Cash','cash','CSH1','1000'],
 ['CASH-SHAFEEQ','Cash (Shafeeq)','cash','CSH2','1016'],
 ['CASH-MISFER','Cash (Misfer)','cash','CSH6','1020'],
 ['CASH-SHANAWAJ','Cash(Shanawaj Alam)','cash','CSH10',''],
 ['CASH-ASAD','Cash (Asad)','cash','CSH11',''],
 ['CBT','Cash Basis Taxes','general','CABA',''],
 ['IFRS16','IFRS 16 Right of Use Asset','general','IFRS',''],
 ['OPEN','Opening Balance','general','OPB','1100'],
 ['ZAKAT','Zakat','general','ZAKAT',''],
];
// adds the missing journals and cash accounts, and fills sequence prefixes; existing ledger accounts are not changed
function applyJournalSetup(){
  let n=0;
  JOURNAL_SETUP.forEach(([code,name,type,prefix,account])=>{
    let j=S.journals.find(x=>x.code===code);
    if(!j){ S.journals.push({code,name,type,account:account||'',prefix}); n++; auditLog('journal',code,`added ${name} (${jrnTypeLabel(type)})`); return; }
    if(!j.prefix&&prefix){ j.prefix=prefix; n++; }
    if(!j.account&&account){ j.account=account; n++; }
  });
  S.controlsVersion=3;
  if(n) auditLog('setup','journals',`${n} journal, prefix and account settings applied`);
  return n;
}
function jrnCheck(code,f){
  const name=String(f.name||'').trim();
  if(!name) throw new Error('Journal name is required');
  if(S.journals.some(x=>x.code!==code&&x.name.trim().toLowerCase()===name.toLowerCase())) throw new Error(`A journal named "${name}" already exists`);
  if(!JRN_TYPES.some(x=>x[0]===f.type)) throw new Error('Choose a type from the list');
  const prefix=String(f.prefix||'').trim().toUpperCase();
  if(prefix&&!/^[A-Z0-9_-]{1,12}$/.test(prefix)) throw new Error('Sequence prefix: up to 12 letters, digits, - or _');
  if(prefix&&S.journals.some(x=>x.code!==code&&(x.prefix||'')===prefix)) throw new Error(`Prefix ${prefix} is already used by another journal`);
  if(f.account&&(!acc(f.account)||acc(f.account).active===false)) throw new Error('Choose an active ledger account');
  if((f.type==='bank'||f.type==='cash')&&!f.account) throw new Error('A bank or cash journal needs a ledger account so it can be used for payments');
  return {name,prefix};
}
function addJrn(e){
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.target)), code=String(f.code||'').trim().toUpperCase();
  try{ atomicRun(()=>{
    if(!/^[A-Z0-9_-]{2,12}$/.test(code)) throw new Error('Code: 2 to 12 letters, digits, - or _');
    if(S.journals.some(j=>j.code===code)) throw new Error('That journal code already exists.');
    const {name,prefix}=jrnCheck(code,f);
    S.journals.push({code,name,type:f.type,account:f.account||'',prefix});
    auditLog('journal',code,`added ${name} (${jrnTypeLabel(f.type)})`);
  }); save(); render(); toast('Journal added'); }catch(err){toast(err.message,true);}
  return false;
}
function saveJrn(e,code){
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.target));
  try{ atomicRun(()=>{
    const j=S.journals.find(x=>x.code===code); if(!j) throw new Error('Journal not found');
    const {name,prefix}=jrnCheck(code,f);
    const before=JSON.stringify(j);
    Object.assign(j,{name,type:f.type,prefix,account:f.account||''});
    if(before!==JSON.stringify(j)) auditLog('journal',code,`saved as ${name} (${jrnTypeLabel(f.type)})`);
  }); ui.jrnEdit=null; save(); render(); toast('Journal saved'); }catch(err){toast(err.message,true);}
  return false;
}
function jrnEdit(code){ ui.jrnEdit=code; render(); }
function jrnCancel(){ ui.jrnEdit=null; render(); }
function vJRN(){
  const acctOpts=a=>`<option value="">${ERPText.markupLabel("— none —")}</option>`+S.coa.map(x=>`<option value="${x.code}" ${x.code===a?'selected':''}>${x.code} · ${esc(x.name)}</option>`).join('');
  const rows=(S.journals||[]).map(j=>{const used=S.journal.some(e=>jrnOf(e)===j.code);
    const acct=j.account?`${j.account} · ${esc(acc(j.account)?.name||'')}`:("<span class=\"muted\">"+ERPText.markupLabel("— none —")+"</span>");
    const del=`<button type="button" class="ghost" ${used?'disabled title="This journal has entries and cannot be deleted"':''} onclick="delJrn('${j.code}')">${ERPText.markupLabel("Delete")}</button>`;
    if(ui.jrnEdit===j.code) return `<tr><td>${esc(j.code)}</td>
      <td><input form="jf-${j.code}" name="name" value="${esc(j.name)}" required></td>
      <td><select form="jf-${j.code}" name="type">${jrnTypeOpts(j.type)}</select></td>
      <td><input form="jf-${j.code}" name="prefix" value="${esc(j.prefix||'')}" style="width:100px"></td>
      <td><select form="jf-${j.code}" name="account">${acctOpts(j.account||'')}</select></td>
      <td><form id="jf-${j.code}" onsubmit="return saveJrn(event,'${j.code}')"></form>
        <button form="jf-${j.code}">${ERPText.markupLabel("Save")}</button> <button type="button" class="ghost" onclick="jrnCancel()">${ERPText.markupLabel("Cancel")}</button></td></tr>`;
    return `<tr><td>${esc(j.code)}</td><td>${esc(j.name)}</td><td>${esc(jrnTypeLabel(j.type))}</td><td>${esc(j.prefix||'')}</td><td>${acct}</td>
      <td><button type="button" class="ghost" onclick="jrnEdit('${j.code}')">${ERPText.markupLabel("Edit")}</button> ${del}</td></tr>`;}).join('');
  return `<h2>${ERPText.markupLabel("Journals")}</h2>
  <p class="muted">A journal groups entries. Press Edit to change its name, type, sequence prefix or default account, then Save. A journal with entries cannot be deleted. Bank and cash journals with a ledger account can be used for receipts and payments.</p>
  <div class="card"><table><tr><th>${ERPText.markupLabel("Code")}</th><th>${ERPText.markupLabel("Journal name")}</th><th>${ERPText.markupLabel("Type")}</th><th>${ERPText.markupLabel("Sequence prefix")}</th><th>${ERPText.markupLabel("Default account")}</th><th></th></tr>${rows}</table></div>
  <div class="card"><h3>${ERPText.markupLabel("Add journal")}</h3><form onsubmit="return addJrn(event)"><div class="grid">
    <label>${ERPText.markupLabel("Code")}<input name="code" required></label>
    <label>${ERPText.markupLabel("Journal name")}<input name="name" required></label>
    <label>${ERPText.markupLabel("Type")}<select name="type" required><option value="">Select a type</option>${jrnTypeOpts('')}</select></label>
    <label>${ERPText.markupLabel("Sequence prefix")}<input name="prefix"></label>
    <label>${ERPText.markupLabel("Default account")}<select name="account">${acctOpts('')}</select></label></div>
    <div class="actions"><button>${ERPText.markupLabel("Add journal")}</button></div></form></div>`;
}


