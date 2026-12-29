/* ---------- Leads & opportunities (CRM): pipeline of enquiries before they become quotations ---------- */
const CRM_STAGES=[['new','New'],['contacted','Contacted'],['quoted','Quoted'],['won','Won'],['lost','Lost']];
const CRM_SOURCES=['Referral','Website','Cold call','Repeat customer','Tender','Other'];
const CRM_ACTIVITY_TYPES=['Call','Meeting','Email','Site visit','Note'];
let leadOpen='';
function crmList(){ S.leads=S.leads||[]; return S.leads; }
function leadById(id){ return crmList().find(x=>x.id===id); }
function saveLead(e){
  e.preventDefault(); const f=Object.fromEntries(new FormData(e.target));
  const name=String(f.name||'').trim(); if(!name){ toast('Name is required',true); return false; }
  const value=Number(f.value||0); if(!isFinite(value)||value<0){ toast('Expected value must be zero or more',true); return false; }
  if(f.followUp && !validDate(f.followUp)){ toast('Follow-up date is invalid',true); return false; }
  const data={name, contact:String(f.contact||'').trim(), phone:String(f.phone||'').trim(), email:String(f.email||'').trim(),
    source:String(f.source||''), stage:CRM_STAGES.some(x=>x[0]===f.stage)?f.stage:'new', value:r2(value),
    followUp:f.followUp||'', customerId:String(f.customerId||''), quoteNo:String(f.quoteNo||'').trim(), notes:String(f.notes||'').trim()};
  if(f.id){
    const l=leadById(f.id); if(!l){ toast('Lead not found',true); return false; }
    Object.assign(l,data,{updated:today()}); draft.crmEdit='';
    ui.newOpen.crm=false; save(); render(); toast('Lead updated'); return false;
  }
  crmList().push({id:uid('ld'), ...data, activities:[], created:today(), updated:today()});
  ui.newOpen.crm=false; save(); render(); toast('Lead added'); return false;
}
function editLead(id){ draft.crmEdit=id; ui.newOpen.crm=true; render(); window.scrollTo({top:0,behavior:'smooth'}); }
function setLeadStage(id,stage){
  const l=leadById(id); if(!l) return;
  if(!CRM_STAGES.some(x=>x[0]===stage)){ toast('Unknown stage',true); return; }
  if(l.stage===stage) return;
  const nm=k=>(CRM_STAGES.find(x=>x[0]===k)||[k,k])[1];
  (l.activities=l.activities||[]).push({id:uid('act'),date:today(),type:'Note',note:`Stage moved: ${nm(l.stage)} → ${nm(stage)}`});
  l.stage=stage; l.updated=today(); save(); render(); toast('Stage updated');
  if(stage==='won'&&l.customerId&&S.customers.some(c=>c.id===l.customerId)&&confirm(`${l.name} is won. Open a quotation for this customer now?`)) leadToQuote(id);
  else if(stage==='won'&&!l.customerId) toast('Lead won — create the customer from the lead, then make the quotation');
}
function setLeadFollowUp(id,date){
  const l=leadById(id); if(!l) return;
  if(date && !validDate(date)){ toast('Follow-up date is invalid',true); render(); return; }
  l.followUp=date||''; l.updated=today(); save(); render(); toast('Follow-up updated');
}
function deleteLead(id){
  if(!confirm('Delete this lead and its activity log? This cannot be undone.')) return;
  if(leadOpen===id) leadOpen='';
  S.leads=crmList().filter(x=>x.id!==id); save(); render(); toast('Lead deleted');
}
function toggleLeadActivity(id){ leadOpen=leadOpen===id?'':id; render(); }
function addLeadActivity(e,id){
  e.preventDefault(); const f=Object.fromEntries(new FormData(e.target));
  const l=leadById(id); if(!l) return false;
  const note=String(f.note||'').trim(); if(!note){ toast('Enter a note for the activity',true); return false; }
  if(!validDate(f.date)){ toast('Activity date is invalid',true); return false; }
  (l.activities=l.activities||[]).push({id:uid('act'), date:f.date, type:CRM_ACTIVITY_TYPES.includes(f.type)?f.type:'Note', note});
  l.updated=today(); save(); render(); toast('Activity logged'); return false;
}
function deleteLeadActivity(id,actId){
  const l=leadById(id); if(!l) return;
  if(!confirm('Delete this activity entry?')) return;
  l.activities=(l.activities||[]).filter(a=>a.id!==actId); l.updated=today(); save(); render(); toast('Activity deleted');
}
function leadActivityPanel(l){
  const t=today(), acts=(l.activities||[]).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const rows=acts.map(a=>`<tr><td>${esc(a.date)}</td><td>${esc(a.type)}</td><td>${esc(a.note)}</td><td class="inline"><button class="ghost" onclick="deleteLeadActivity('${l.id}','${a.id}')">${ERPText.markupLabel("Delete")}</button></td></tr>`).join('')
    ||'<tr><td colspan="4" class="muted">No activity yet. Log the first call, meeting or email below.</td></tr>';
  return `<div class="card"><h3>${ERPText.markupLabel("Activity log ·")} ${esc(l.name)}</h3>
    <form class="bar" onsubmit="return addLeadActivity(event,'${l.id}')">
      <label>${ERPText.markupLabel("Type")}<select name="type">${CRM_ACTIVITY_TYPES.map(x=>`<option>${x}</option>`).join('')}</select></label>
      <label>${ERPText.markupLabel("Date")}<input type="date" name="date" value="${t}" required></label>
      <label style="flex:1">${ERPText.markupLabel("Note")}<input name="note" required placeholder="What was discussed, agreed or needed next"></label>
      <button>${ERPText.markupLabel("Add activity")}</button>
    </form>
    <table class="data"><tr><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Type")}</th><th>${ERPText.markupLabel("Note")}</th><th></th></tr>${rows}</table></div>`;
}
// creates a customer record from the lead (VAT number and address are completed on the customer)
function leadToCustomer(id){
  try{
    const l=leadById(id); if(!l) throw new Error('Lead not found');
    if(l.customerId && S.customers.some(c=>c.id===l.customerId)) throw new Error('This lead already has a customer');
    const p=addParty('cust',{name:l.name,attention:l.contact||''});
    p.phone=l.phone||''; p.email=l.email||''; l.customerId=p.id;
    (l.activities=l.activities||[]).push({id:uid('act'), date:today(), type:'Note', note:'Customer record created: '+p.name});
    l.updated=today(); save(); render();
    toast('Customer created. Add the VAT number and address on the customer record.');
  }catch(err){toast(err.message,true);}
}
// opens the quotation form for the lead's customer; the quotation is linked back to the lead when saved
function leadToQuote(id){
  try{
    const l=leadById(id); if(!l) throw new Error('Lead not found');
    if(!l.customerId || !S.customers.some(c=>c.id===l.customerId)) throw new Error('Create the customer for this lead first');
    go('qt'); draft.qtLead=id; draft.qtEdit=''; ui.newOpen.qt=true; render();
    const f=document.querySelector('form[onsubmit="return saveQT(event)"]');
    if(f){ f.elements.customerId.value=l.customerId; if(l.contact) f.elements.attention.value=l.contact; }
    window.scrollTo({top:0,behavior:'smooth'});
    toast('Quotation form opened for '+l.name);
  }catch(err){toast(err.message,true);}
}
// called when a new quotation is saved from a lead
function linkLeadQuote(leadId,q){
  const l=leadById(leadId); if(!l||!q) return;
  l.quoteNo=q.no; if(l.stage==='new'||l.stage==='contacted') l.stage='quoted';
  (l.activities=l.activities||[]).push({id:uid('act'), date:today(), type:'Note', note:'Quotation '+q.no+' created'});
  l.updated=today();
}

/* ---- CRM kanban board, drawer, WhatsApp ---- */
ui.crmView=ui.crmView||'board'; ui.crmDrawer=ui.crmDrawer||'';
function crmWaLink(phone){
  let d=String(phone||'').replace(/[^0-9]/g,''); if(!d) return '';
  if(d.startsWith('00')) d=d.slice(2); else if(d.startsWith('05')&&d.length===10) d='966'+d.slice(1); else if(d.startsWith('0')) d='966'+d.slice(1);
  return 'https://wa.me/'+d;
}
function crmSetView(v){ ui.crmView=v; render(); }
// The board is already laid out by stage, so the search bar filters it and does not group it.
function crmSpec(){const stage=k=>CRM_STAGES.find(x=>x[0]===k)?.[1]||k;
  return lsSpec(crmList(),[['name','Name','الاسم',l=>l.name],['contact','Contact','جهة الاتصال',l=>l.contact],['source','Source','المصدر',l=>l.source],['stage','Stage','المرحلة',l=>ERPText.text(stage(l.stage))],['follow','Follow-up','المتابعة',l=>l.followUp,'date'],['value','Value','القيمة',l=>fmt(Number(l.value)||0),'num']].map(([id,en,ar,get,type])=>({id,label:lsT(en,ar),get,group:false,...(type?{type}:{}),...(id==='source'||id==='stage'?{values:true}:{})})),{text:l=>[l.phone,l.email,l.notes].join(' ')});}
let crmShown=null;
function crmMatches(l){return !crmShown||crmShown.has(l.id);}
function crmFound(){const spec=crmSpec(),f=lsState('crm').f;crmShown=new Set(crmList().filter(l=>lsMatch(f,spec,l)).map(l=>l.id));return spec;}
function crmToolbar(){
  return `<div class="bar" style="margin:6px 0 10px"><div class="inline"><button type="button" class="${ui.crmView==='list'?'ghost':''}" onclick="crmSetView('board')">${ERPText.markupLabel("Board")}</button><button type="button" class="${ui.crmView==='list'?'':'ghost'}" onclick="crmSetView('list')">${ERPText.markupLabel("List")}</button></div><span style="flex:1"></span>
    ${lsBar('crm',crmFound(),crmList(),typing=>typing?soListRefresh():render(),lsT('Search leads, contacts, companies…','ابحث عن العملاء المحتملين…'))}</div>`;
}
function crmBoardHtml(){
  const t=today(), col={new:'#3b82f6',contacted:'#f59e0b',quoted:'#8b5cf6',won:'#10b981',lost:'#9ca3af'};
  const cols=CRM_STAGES.map(([k,lb])=>{
    const xs=crmList().filter(l=>l.stage===k&&crmMatches(l)).sort((a,b)=>String(a.followUp||'9999').localeCompare(String(b.followUp||'9999')));
    const cards=xs.map(l=>{ const od=l.followUp&&l.followUp<t&&!['won','lost'].includes(l.stage);
      return `<div class="crm-card" tabindex="0" role="button" onkeydown="if(event.key==='Enter')this.click()" draggable="true" ondragstart="event.dataTransfer.setData('text/plain','${l.id}')" onclick="crmOpen('${l.id}')">
        <div class="crm-t">${esc(l.name)}</div><div class="crm-m">${esc(l.contact||'')}${l.source?` • ${esc(l.source)}`:''}</div>
        <div class="crm-v">SAR ${fmt(Number(l.value)||0)}</div>${l.followUp?`<div class="crm-f ${od?'od':''}">${od?'Overdue · ':'Follow-up · '}${esc(l.followUp)}</div>`:''}</div>`; }).join('');
    return `<div class="crm-col" style="border-top-color:${col[k]||'#999'}" ondragover="event.preventDefault()" ondrop="crmDrop(event,'${k}')"><div class="crm-ch"><span>${lb}</span><span class="crm-tot">SAR ${fmt(r2(xs.reduce((a,x)=>a+(Number(x.value)||0),0)))} · ${xs.length}</span></div>${cards||'<div class="muted" style="padding:6px">—</div>'}</div>`; }).join('');
  return `<style>.crm-board{display:grid;grid-template-columns:repeat(5,minmax(200px,1fr));gap:12px;overflow-x:auto}.crm-col{background:#e9edf1;border-radius:8px;padding:10px;min-height:380px;border-top:4px solid #999}.crm-ch{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;font-weight:700}.crm-tot{background:#fff;border-radius:12px;padding:2px 8px;font-size:11px;color:#6b7280;font-weight:400}
    .crm-card{background:#fff;border-radius:6px;padding:11px;margin-bottom:9px;box-shadow:0 1px 2px #0002;cursor:grab}.crm-card:hover{box-shadow:0 4px 8px #0002}.crm-t{font-weight:700;font-size:14px}.crm-m{font-size:12px;color:#6b7280;margin:3px 0 6px}.crm-v{font-weight:700;color:#059669;font-size:13px}.crm-f{font-size:11px;color:#6b7280;margin-top:4px}.crm-f.od{color:#b42318;font-weight:700}
    .crm-back{position:fixed;inset:0;background:#0006;z-index:1000;display:flex;justify-content:flex-end}.crm-dr{background:#fff;width:100%;max-width:440px;height:100%;padding:22px;overflow-y:auto}.crm-dr h2{margin:0;font-size:18px}.crm-ai{border-left:3px solid #2563eb;padding-left:11px;margin-bottom:12px}.crm-ai b{font-size:11px;color:#2563eb;text-transform:uppercase}.crm-ai div{font-size:14px;margin:2px 0}.crm-ai small{color:#6b7280}</style><div class="crm-board">${cols}</div>`;
}
function crmDrop(e,stage){ e.preventDefault(); const id=e.dataTransfer.getData('text/plain'); if(id&&leadById(id)) setLeadStage(id,stage); }
function crmOpen(id){ avOpen('crm',id); }
function crmClose(){ ui.crmDrawer=''; render(); }
function crmDrawerHtml(){
  const l=ui.crmDrawer?leadById(ui.crmDrawer):null; if(!l) return '';
  const wa=crmWaLink(l.phone), c=(S.customers||[]).find(x=>x.id===l.customerId), t=today();
  const acts=(l.activities||[]).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  return `<div class="crm-back" onclick="crmClose()"><div class="crm-dr" onclick="event.stopPropagation()">
    <div style="display:flex;justify-content:space-between;gap:10px;border-bottom:1px solid #e5e7eb;padding-bottom:12px;margin-bottom:14px"><div><h2>${esc(l.name)}</h2><div class="muted">${esc([l.contact,l.phone,l.email].filter(Boolean).join(' • '))}<br>SAR ${fmt(Number(l.value)||0)}${l.source?' • '+esc(l.source):''}${l.followUp?' • follow-up '+esc(l.followUp):''}</div></div><button class="ghost" onclick="crmClose()">✕</button></div>
    <div class="inline" style="margin-bottom:12px">${wa?`<a class="btn" style="background:#10b981;color:#fff;text-decoration:none;padding:8px 12px;border-radius:6px;font-size:13px" href="${wa}" target="_blank" rel="noopener">WhatsApp</a>`:''}
      <select onchange="setLeadStage('${l.id}',this.value)">${CRM_STAGES.map(([k,lb])=>`<option value="${k}" ${k===l.stage?'selected':''}>${lb}</option>`).join('')}</select>
      <button class="ghost" onclick="crmClose();editLead('${l.id}')">${ERPText.markupLabel("Edit")}</button>
      ${c?`<button class="ghost" onclick="leadToQuote('${l.id}')">${ERPText.markupLabel("New quotation")}</button>`:`<button class="ghost" onclick="leadToCustomer('${l.id}')">${ERPText.markupLabel("Create customer")}</button>`}
      <button class="ghost btn-del" onclick="crmClose();deleteLead('${l.id}')">${ERPText.markupLabel("Delete")}</button></div>
    ${l.notes?`<p class="muted">${esc(l.notes)}</p>`:''}
    <form onsubmit="return addLeadActivity(event,'${l.id}')"><div class="grid"><label>${ERPText.markupLabel("Type")}<select name="type">${CRM_ACTIVITY_TYPES.map(x=>`<option>${x}</option>`).join('')}</select></label><label>${ERPText.markupLabel("Date")}<input type="date" name="date" value="${t}" required></label></div>
      <label>${ERPText.markupLabel("Note")}<textarea name="note" rows="3" required placeholder="Call summary or follow-up reminder…" style="width:100%"></textarea></label><div class="actions"><button style="width:100%">${ERPText.markupLabel("Save to timeline")}</button></div></form>
    <h4 class="muted" style="text-transform:uppercase;font-size:12px;margin:16px 0 8px">Activity timeline</h4>
    ${acts.map(a=>`<div class="crm-ai"><b>${esc(a.type)}</b><div>${esc(a.note)}</div><small>${esc(a.date)} · <a href="#" onclick="deleteLeadActivity('${l.id}','${a.id}');return false">${ERPText.markupLabel("delete")}</a></small></div>`).join('')||'<p class="muted">No activity yet.</p>'}</div></div>`;
}
function vCRM(){
  const L=crmList(), t=today(), open=showing('crm'), cust=S.customers||[];
  const ed=draft.crmEdit?leadById(draft.crmEdit):null;
  const v=k=>esc(ed?(ed[k]??''):'');
  const cards=CRM_STAGES.map(([k,lb])=>{const xs=L.filter(x=>x.stage===k);
    return `<div style="border:1px solid #DCE5EE;border-radius:6px;padding:8px 12px;min-width:130px"><div class="muted">${lb}</div><b>${xs.length}</b> <span class="muted">· SAR ${fmt(r2(xs.reduce((a,x)=>a+(Number(x.value)||0),0)))}</span></div>`;}).join('');
  const form=open?`<div class="card"><h3>${ed?'Edit lead · '+esc(ed.name):'New lead / opportunity'}</h3>
    <p class="muted">Track an enquiry from first contact to won or lost. Nothing here posts to the ledger. Create the customer and the quotation from the lead's actions.</p>
    <form onsubmit="return saveLead(event)">
      <input type="hidden" name="id" value="${ed?esc(ed.id):''}">
      <div class="grid">
        <label>Company or name<input name="name" required value="${v('name')}"></label>
        <label>${ERPText.markupLabel("Contact person")}<input name="contact" value="${v('contact')}"></label>
        <label>${ERPText.markupLabel("Phone")}<input name="phone" value="${v('phone')}"></label>
        <label>${ERPText.markupLabel("Email")}<input name="email" value="${v('email')}"></label>
        <label>${ERPText.markupLabel("Source")}<select name="source"><option value="">—</option>${CRM_SOURCES.map(x=>`<option value="${x}" ${ed&&ed.source===x?'selected':''}>${x}</option>`).join('')}</select></label>
        <label>${ERPText.markupLabel("Stage")}<select name="stage">${CRM_STAGES.map(([k,lb])=>`<option value="${k}" ${(ed?ed.stage:'new')===k?'selected':''}>${lb}</option>`).join('')}</select></label>
        <label>Expected value (SAR)<input name="value" type="number" min="0" step="0.01" value="${ed?(Number(ed.value)||0):0}"></label>
        <label>${ERPText.markupLabel("Next follow-up")}<input name="followUp" type="date" value="${v('followUp')}"></label>
        <label>Existing customer<select name="customerId"><option value="">— none yet —</option>${cust.map(c=>`<option value="${c.id}" ${ed&&ed.customerId===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label>Quotation no. (optional)<input name="quoteNo" value="${v('quoteNo')}" placeholder="Filled in automatically when a quotation is made from this lead"></label>
        <label>${ERPText.markupLabel("Notes")}<input name="notes" value="${v('notes')}"></label>
      </div>
      <div class="actions"><button>${ed?ERPText.text("Save changes"):'Save lead'}</button><button type="button" class="ghost" onclick="toggleNew('crm')">${ERPText.markupLabel("Cancel")}</button></div></form></div>`:'';
  const order=Object.fromEntries(CRM_STAGES.map((x,i)=>[x[0],i]));
  const rows=L.slice().sort((a,b)=>order[a.stage]-order[b.stage]||String(a.followUp||'9999').localeCompare(String(b.followUp||'9999')))
    .map(l=>{
      const overdue=l.followUp&&l.followUp<t&&!['won','lost'].includes(l.stage);
      const c=cust.find(x=>x.id===l.customerId);
      const acts=(l.activities||[]).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
      const last=acts[0];
      return `<tr data-record-id="${esc(l.id)}"><td>${esc(l.name)}${l.contact?`<div class="muted">${esc(l.contact)}</div>`:''}${l.notes?`<div class="muted">${esc(l.notes)}</div>`:''}</td>
        <td>${esc(l.phone||'')}${l.email?`<div class="muted">${esc(l.email)}</div>`:''}</td>
        <td>${esc(l.source||'—')}</td>
        <td><select onchange="setLeadStage('${l.id}',this.value)">${CRM_STAGES.map(([k,lb])=>`<option value="${k}" ${k===l.stage?'selected':''}>${lb}</option>`).join('')}</select></td>
        <td class="n">${fmt(r2(Number(l.value)||0))}</td>
        <td><input type="date" value="${esc(l.followUp||'')}" onchange="setLeadFollowUp('${l.id}',this.value)">${overdue?(" <span class=\"pill open\">"+ERPText.markupLabel("overdue")+"</span>"):''}</td>
        <td>${c?esc(c.name):'—'}</td><td>${esc(l.quoteNo||'—')}</td>
        <td>${last?`${esc(last.date)}<div class="muted">${esc(last.type)}: ${esc(last.note)}</div>`:'<span class="muted">none yet</span>'}
          <div><button class="ghost" onclick="toggleLeadActivity('${l.id}')">${leadOpen===l.id?'Hide log':'Activity log'} (${acts.length})</button></div></td>
        <td class="inline"><button class="ghost" onclick="editLead('${l.id}')">${ERPText.markupLabel("Edit")}</button>
          ${c?`<button class="ghost" onclick="leadToQuote('${l.id}')">${ERPText.markupLabel("New quotation")}</button>`:`<button class="ghost" onclick="leadToCustomer('${l.id}')">${ERPText.markupLabel("Create customer")}</button>`}
          <button class="ghost" onclick="deleteLead('${l.id}')">${ERPText.markupLabel("Delete")}</button></td></tr>
        ${leadOpen===l.id?`<tr><td colspan="10">${leadActivityPanel(l)}</td></tr>`:''}`;}).join('')
    ||'<tr><td colspan="10" class="muted">No leads yet. Click New to add one.</td></tr>';
  return `${pageHead('Leads & opportunities','crm')}
    ${ui.crmView==='list'||avState('crm').open?`<div style="display:flex;gap:10px;flex-wrap:wrap;margin:8px 0 12px">${cards}</div>`:''}${form}
    ${crmToolbar()}${ui.crmView==='list'||avState('crm').open?`    <div class="card"><table><thead><tr><th>${ERPText.markupLabel("Lead")}</th><th>${ERPText.markupLabel("Phone / email")}</th><th>${ERPText.markupLabel("Source")}</th><th>${ERPText.markupLabel("Stage")}</th><th class="n">${ERPText.markupLabel("Value (SAR)")}</th><th>${ERPText.markupLabel("Next follow-up")}</th><th>${ERPText.markupLabel("Customer")}</th><th>${ERPText.markupLabel("Quotation")}</th><th>${ERPText.markupLabel("Last activity")}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:crmBoardHtml()}${crmDrawerHtml()}`;
}
