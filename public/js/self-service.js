/* Employee self-service: what an Employee login sees after signing in. It never loads company data. */
(function(){
'use strict';
const t=s=>ERPText.text(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const css=`body{display:block!important;margin:0!important;padding:0!important}
#selfPage{width:100%;min-height:100vh;background:#f4f6f9;color:#23334a;font-family:inherit}
#selfPage header{background:#173B63;color:#fff;padding:14px clamp(14px,4vw,40px);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
#selfPage header strong{font-size:18px}#selfPage header div{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
#selfPage button{border:0;border-radius:8px;padding:8px 13px;font:inherit;font-weight:600;cursor:pointer;background:#173B63;color:#fff}
#selfPage header button{background:#fff;color:#173B63}
#selfPage main{max-width:880px;margin:0 auto;padding:22px 14px}
#selfPage .card{background:#fff;border:1px solid #DCE5EE;border-radius:14px;padding:20px;margin-bottom:16px}
#selfPage h2{margin:0 0 14px;color:#173B63;font-size:19px}
#selfPage dl{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;margin:0}
#selfPage dt{font-size:12px;color:#657383}#selfPage dd{margin:3px 0 0;font-weight:600;overflow-wrap:anywhere}
#selfPage form{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;align-items:end}
#selfPage label{font-size:12px;color:#455468}#selfPage input{display:block;width:100%;box-sizing:border-box;margin-top:4px;padding:9px 11px;border:1px solid #cbd5e1;border-radius:8px;font:inherit}
#selfPage .note{margin:10px 0 0;font-size:13px}
#selfPage nav{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px}
#selfPage nav button{background:#fff;color:#173B63;border:1px solid #DCE5EE}#selfPage nav button[aria-current="page"]{background:#173B63;color:#fff}
#selfPage .scroll{overflow-x:auto}#selfPage table{width:100%;border-collapse:collapse;font-size:14px}
#selfPage th,#selfPage td{padding:9px 8px;text-align:start;border-bottom:1px solid #E6ECF3;white-space:nowrap}#selfPage th{font-size:12px;color:#657383}
#selfPage select{padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font:inherit;margin-bottom:14px}
@media(max-width:520px){#selfPage main .card{padding:16px 12px}#selfPage table{font-size:13px}#selfPage th{white-space:normal;font-size:11px}#selfPage th,#selfPage td{padding:8px 4px}}`;
const row=(label,value)=>`<div><dt>${esc(t(label))}</dt><dd><bdi>${esc(value||'—')}</bdi></dd></div>`;
function profileCard(p){
 if(!p.linked||!p.active)return `<div class="card"><p>${esc(t(p.linked?'This employee record is not active. Please contact HR.':'Your login is not linked to an employee record yet. Please contact HR.'))}</p></div>`;
 const e=p.employee,iqama=e.identityType==='iqama';
 return `<div class="card"><h2>${esc(t('My Profile'))}</h2><dl>${row('Employee number',e.no)}${row('Name (English)',e.name)}${row('Name (Arabic)',e.nameAr)}${row('Designation',e.jobTitle)}${row('Department',e.department)}${row('Direct manager',e.manager)}${row('Joining date',e.hireDate)}${row('Mobile number',e.mobile)}${row('Email',e.email)}${row('Nationality',e.nationality)}${row(iqama?'Iqama number':'National ID number',e.identityNo)}${iqama?row('Iqama expiry',e.iqamaExpiry)+row('Exit/re-entry expiry',e.exitReentryExpiry):''}</dl><p class="note">${esc(t('If anything here is wrong, please contact HR.'))}</p></div>`;
}
const table=(heads,rows,empty)=>rows.length?`<div class="scroll"><table><tr>${heads.map(h=>`<th>${esc(h?t(h):'')}</th>`).join('')}</tr>${rows.join('')}</table></div>`:`<p>${esc(t(empty))}</p>`;
const cell=v=>`<td><bdi>${esc(v||'—')}</bdi></td>`;
const hours=n=>(Math.round(n*100)/100).toFixed(2);
function attendanceCard(rows,month){
 const months=[...new Set(rows.map(r=>r.date.slice(0,7)))],chosen=months.includes(month)?month:months[0],list=rows.filter(r=>r.date.startsWith(chosen));
 const total=key=>list.reduce((n,r)=>n+r[key],0);
 return `<div class="card"><h2>${esc(t('My Attendance'))}</h2>${months.length?`<label>${esc(t('Month'))} <select data-month>${months.map(m=>`<option ${m===chosen?'selected':''}>${esc(m)}</option>`).join('')}</select></label>
  <dl style="margin-bottom:14px">${row('Days',String(list.length))}${row('Hours',hours(total('hours')))}${row('Overtime hours',hours(total('overtimeHours')))}</dl>`:''}
  ${table(['Date','Check in','Check out','Hours','Overtime hours'],list.map(r=>`<tr>${cell(r.date)}${cell(r.checkIn)}${cell(r.checkOut)}${cell(hours(r.hours))}${cell(hours(r.overtimeHours))}</tr>`),'No attendance recorded yet.')}</div>`;
}
function documentsCard(docs){
 return `<div class="card"><h2>${esc(t('My Documents'))}</h2>${table(['Document type','File','Expiry','Uploaded',''],docs.map(d=>`<tr>${cell(t(d.docType))}${cell(d.name)}${cell(d.expiry)}${cell(d.uploadedOn)}<td><button type="button" data-file="${esc(d.id)}">${esc(t('Download'))}</button></td></tr>`),'No documents yet.')}<p class="note" role="status"></p></div>`;
}
function saveDocument(doc){
 const bytes=Uint8Array.from(atob(doc.data),c=>c.charCodeAt(0)),link=document.createElement('a');
 link.href=URL.createObjectURL(new Blob([bytes],{type:doc.mime}));link.download=doc.name;document.body.appendChild(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
const tabs=[['profile','My Profile'],['attendance','My Attendance'],['documents','My Documents']];
let current='profile';
async function show(user,call){
 window.ERPLive?.stop();
 let style=document.getElementById('selfCss');
 if(!style){style=document.createElement('style');style.id='selfCss';style.textContent=css;document.head.appendChild(style);}
 const read=async route=>{const r=await call(route);if(r.status===401)location.reload();if(!r.ok)throw Error(r.body.error||'Data unavailable');return r.body;};
 const profile=await read('self/profile'),active=profile.linked&&profile.active;
 const page=document.createElement('div');page.id='selfPage';
 page.innerHTML=`<header><strong>SUMOU · ${esc(t('HR'))}</strong><div><span dir="auto">${esc(user.name||user.username)}</span><button type="button" data-lang></button><button type="button" data-out>${esc(t('Sign out'))}</button></div></header>
 <main>${active?`<nav>${tabs.map(([key,label])=>`<button type="button" data-tab="${key}">${esc(t(label))}</button>`).join('')}</nav>`:''}<section></section><div class="card" data-password><h2>${esc(t('Change password'))}</h2><form>
 <label>${esc(t('Current password'))}<input name="current" type="password" required autocomplete="current-password"></label>
 <label>${esc(t('New password (at least 10 characters)'))}<input name="password" type="password" required minlength="10" maxlength="200" autocomplete="new-password"></label>
 <button>${esc(t('Change password'))}</button></form><p class="note" role="status"></p></div></main>`;
 document.body.replaceChildren(page);
 const body=page.querySelector('section');
 async function open(tab,month){
  current=active?tab:'profile';
  page.querySelectorAll('[data-tab]').forEach(b=>b.dataset.tab===current?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
  page.querySelector('[data-password]').hidden=current!=='profile';
  try{
   if(current==='attendance'){
    const {rows}=await read('self/attendance');body.innerHTML=attendanceCard(rows,month);
    const pick=body.querySelector('[data-month]');if(pick)pick.onchange=()=>open('attendance',pick.value);
   }else if(current==='documents'){
    body.innerHTML=documentsCard((await read('self/documents')).documents);
    body.querySelectorAll('[data-file]').forEach(b=>b.onclick=async()=>{try{saveDocument(await read('self/documents/'+b.dataset.file));}catch(e){body.querySelector('[role=status]').textContent=t(e.message);}});
   }else body.innerHTML=profileCard(profile);
  }catch(e){body.innerHTML=`<div class="card"><p role="alert">${esc(t(e.message))}</p></div>`;}
 }
 page.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>open(b.dataset.tab));
 await open(current);
 ERPText.labelToggle(page.querySelector('[data-lang]'));
 page.querySelector('[data-lang]').onclick=()=>{ERPText.set(ERPText.opposite());show(user,call);};
 page.querySelector('[data-out]').onclick=async()=>{const r=await call('logout',{method:'POST'});if(r.ok)location.reload();};
 page.querySelector('form').onsubmit=async e=>{
  e.preventDefault();const form=e.target,note=form.parentElement.querySelector('[role=status]');
  const r=await call('password',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(form)))});
  if(r.ok){form.reset();note.textContent=t('Password changed');}else note.textContent=t(r.body.error||'Could not change the password');
 };
}
window.ERPSelf={show};
})();
