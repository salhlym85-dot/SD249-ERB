/* ---------- HR: employees, leave and payroll ----------
   A payroll run posts one journal entry: salaries and employer GOSI as expense; net pay and GOSI as payables.
   GOSI rates below are starting values. Confirm each employee's rates before the first run. */
const GOSI_DEFAULTS={'Saudi':{emp:9.75,er:11.75},'Non-Saudi':{emp:0,er:2}};
const LEAVE_TYPES={annual:'Annual leave',sick:'Sick leave',unpaid:'Unpaid leave'};
const PAY_ACC=[['2300','Salaries payable','liability'],['2310','GOSI payable','liability'],['5025','Employer GOSI contributions','expense'],['5020','Salaries & wages','expense']];
const hrCap=()=>Number(S.settings?.gosiCap)||45000;
const hrLeaveDefault=()=>Number(S.settings?.annualLeaveDays)||21;
const dayCount=(a,b)=>Math.round((new Date(b+'T00:00:00')-new Date(a+'T00:00:00'))/86400000)+1;
const empName=id=>S.employees.find(e=>e.id===id)?.name||'';
const empMonthly=e=>r2(e.basic+(e.housing||0)+(e.transport||0)+(e.other||0));
const NATIONALITIES=['Saudi','Egyptian','Yemeni','Sudanese','Syrian','Jordanian','Palestinian','Lebanese','Iraqi','Omani','Emirati','Qatari','Bahraini','Kuwaiti','Pakistani','Indian','Bangladeshi','Sri Lankan','Nepalese','Filipino','Indonesian','Thai','Vietnamese','Chinese','Korean','Japanese','Malaysian','Turkish','Iranian','Afghan','Ethiopian','Eritrean','Somali','Kenyan','Ugandan','Nigerian','Ghanaian','Moroccan','Tunisian','Algerian','Libyan','American','Canadian','British','Irish','French','German','Italian','Spanish','Portuguese','Dutch','Russian','Ukrainian','Australian','Other'];
const ID_TYPES={nid:'Saudi National ID',iqama:'Iqama'};
const NOTICE_DAYS=7;
const isSaudi=n=>{const v=String(n||'').trim().toLowerCase(); return v==='saudi'||v==='saudi arabia';};
const validIdNo=(type,no)=>/^\d{10}$/.test(no)&&(type==='nid'?no[0]==='1':no[0]==='2');
function addEmployee(d,existing){
  const name=String(d.name||'').trim(); if(!name) throw new Error('Employee name is required');
  d={...d,hireDate:String(d.hireDate||'').trim()}; if(d.hireDate&&!validDate(d.hireDate)) throw new Error('Joining date is not a valid date');
  // Editing an existing employee: a changed salary is a correction if no payroll or salary receipt has used it yet,
  // otherwise it is recorded as a new salary from the chosen date. Posted payroll keeps its own amounts.
  let basic,housing,transport,other,salChange=null;
  if(existing){ ({basic,housing,transport,other}=currentSalary(existing));
    if(d.basic!==undefined&&d.basic!==null&&String(d.basic).trim()!==''){
      const nb=r2(Number(d.basic)), nh=r2(Number(d.housing)||0), nt=r2(Number(d.transport)||0), no=r2(Number(d.other)||0);
      if(!(nb>0)) throw new Error('Basic salary must be positive');
      if(nh<0||nt<0||no<0) throw new Error('Allowances cannot be negative');
      if([nb,nh,nt,no].join('|')!==[basic,housing,transport||0,other].map(x=>r2(Number(x)||0)).join('|')) salChange={basic:nb,housing:nh,transport:nt,other:no};
    } }
  else{
    basic=r2(Number(d.basic)); if(!(basic>0)) throw new Error('Basic salary must be positive');
    housing=r2(Number(d.housing)||0); transport=r2(Number(d.transport)||0); other=r2(Number(d.other)||0);
    if(housing<0||transport<0||other<0) throw new Error('Allowances cannot be negative');
  }
  if(!ID_TYPES[d.identityType]) throw new Error('Choose the identity type (Saudi National ID or Iqama)');
  const identityNo=String(d.identityNo||'').trim();
  if(!validIdNo(d.identityType,identityNo)) throw new Error(d.identityType==='nid'
    ?'National ID must be 10 digits and start with 1':'Iqama number must be 10 digits and start with 2');
  const dup=S.employees.find(x=>x.identityNo===identityNo&&(!existing||x.id!==existing.id));
  if(dup) throw new Error(`Identity number ${identityNo} is already registered to ${dup.name} (${dup.no})`);
  // Expiry details apply to expatriates (Iqama holders) only. Saudi nationals do not need them and they are not stored.
  let iqamaExpiry=String(d.iqamaExpiry||'').trim(), exitReentryExpiry=String(d.exitReentryExpiry||'').trim();
  if(d.identityType==='iqama'){
    if(!validDate(iqamaExpiry)) throw new Error('Iqama expiry date is required for expatriate employees');
    const exitReentryIssue0=String(d.exitReentryIssue||'').trim();
    if(exitReentryExpiry&&!validDate(exitReentryExpiry)) throw new Error('Exit/re-entry visa expiry date is not a valid date');
    if(exitReentryIssue0&&!validDate(exitReentryIssue0)) throw new Error('Exit/re-entry visa issue date is not a valid date');
    if(exitReentryIssue0&&exitReentryExpiry&&exitReentryExpiry<exitReentryIssue0) throw new Error('Exit/re-entry visa expiry cannot be before its issue date');
    if(!String(d.mobile||'').trim()) throw new Error('Mobile number is required for expatriate employees');
  } else { iqamaExpiry=''; exitReentryExpiry=''; }
  const exitReentryIssue=d.identityType==='iqama'?String(d.exitReentryIssue||'').trim():'';
  const mobile=String(d.mobile||'').trim(), email=String(d.email||'').trim(), iban=String(d.iban||'').replace(/\s+/g,'').toUpperCase();
  if(iban&&!/^[A-Z0-9]{15,34}$/.test(iban)) throw new Error('IBAN must contain 15 to 34 letters or digits, without spaces.');
  if(mobile&&!/^\+?\d[\d ]{7,17}$/.test(mobile)) throw new Error('Mobile number looks invalid (8 to 18 digits, optional +)');
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Email address looks invalid');
  const nationality=String(d.nationality||'').trim(); if(!nationality) throw new Error('Nationality is required');
  const def=GOSI_DEFAULTS[isSaudi(nationality)?'Saudi':'Non-Saudi'];
  const pct=(v,dv)=>(v===''||v===undefined||v===null)?dv:Number(v);
  const emp=pct(d.gosiEmpPct,def.emp), er=pct(d.gosiErPct,def.er);
  if(!(emp>=0&&emp<=100)||!(er>=0&&er<=100)) throw new Error('GOSI percentages must be between 0 and 100');
  const rec={name,nameAr:String(d.nameAr||'').trim(),identityType:d.identityType,identityNo,nationality,
    jobTitle:String(d.jobTitle||'').trim(),department:String(d.department||'').trim(),mobile,email,iban,
    hireDate:d.hireDate,iqamaExpiry,exitReentryExpiry,exitReentryIssue,basic,housing,transport,other,
    gosiEmpPct:emp,gosiErPct:er,gosiCategory:String(d.gosiCategory??existing?.gosiCategory??'').trim(),leaveDays:Number(d.leaveDays)>0?Number(d.leaveDays):hrLeaveDefault()};
  if(existing){ const first=(existing.salaryHistory||[])[0]; Object.assign(existing,rec); if(rec.hireDate&&first&&!first.effective&&existing.salaryHistory.length===1) first.effective=rec.hireDate;
    if(salChange) empApplySalaryEdit(existing,salChange,d.salaryEffective);
    return existing; }
  const e={id:uid('emp'),no:nextNo('EMP'),...rec,status:'active',leftDate:'',salaryHistory:[salaryEntry(rec.hireDate,rec,'Initial salary')]};
  S.employees.push(e); return e;
}
function empSalaryUsed(e){ return (S.payrolls||[]).some(p=>(p.lines||[]).some(l=>l.empId===e.id))||(S.salarySlips||[]).some(x=>x.empId===e.id&&x.status!=='void'); }
function empApplySalaryEdit(e,sal,effective){
  const log=salaryLog(e), t=today(), old=`${fmt(e.basic)}/${fmt(e.housing)}/${fmt(e.transport||0)}/${fmt(e.other)}`;
  if(!empSalaryUsed(e)){
    const cur=log.filter(x=>!x.effective||x.effective<=t).sort((a,b)=>String(a.effective).localeCompare(String(b.effective))).pop()||log[0];
    Object.assign(cur,{...sal,note:(cur.note?cur.note+' · ':'')+'corrected '+t});
    auditLog('salary correction',e.no,`${old} → ${fmt(sal.basic)}/${fmt(sal.housing)}/${fmt(sal.transport)}/${fmt(sal.other)} (not used by payroll yet)`);
  } else {
    const eff=String(effective||t).trim();
    if(!validDate(eff)) throw new Error('Enter the date the new salary takes effect');
    if(e.hireDate&&eff<e.hireDate) throw new Error('The new salary cannot start before the joining date');
    const same=log.find(x=>x.effective===eff);
    if(same) Object.assign(same,sal); else log.push(salaryEntry(eff,sal,'Changed from employee form'));
    auditLog('salary revision',e.no,`${old} → ${fmt(sal.basic)}/${fmt(sal.housing)}/${fmt(sal.transport)}/${fmt(sal.other)} from ${eff}`);
  }
  applySalaryRevisions();
}
/* Notifications: an Iqama or exit/re-entry expiry within 7 days (or already expired) is recorded once per employee, document and expiry date. */
function hrDue(){
  const t=today(), out=[];
  (S.employees||[]).forEach(e=>{
    if(e.status!=='active') return;
    [['iqama','Iqama',e.iqamaExpiry],['exit','Exit/re-entry visa',e.exitReentryExpiry]].forEach(([kind,label,expiry])=>{
      if(!expiry) return;
      const days=daysBetween(t,expiry);
      if(days<=NOTICE_DAYS) out.push({e,kind,label,expiry,days});
    });
  });
  return out;
}
function hrNoticeRows(){
  const recorded=new Map((S.hrNotices||[]).map(notice=>[notice.key,notice]));
  for(const {e,kind,label,expiry} of hrDue()){
    const key=[e.id,kind,expiry].join('|');
    if(!recorded.has(key)) recorded.set(key,{id:key,key,empId:e.id,empName:e.name,identityNo:e.identityNo||'',kind,label,expiry,createdOn:'',ack:false});
  }
  return [...recorded.values()];
}
function ackNotice(id){
  const notice=hrNoticeRows().find(row=>row.id===id);
  if(!notice||!erpModuleWrite('hr'))return;
  S.hrNotices=S.hrNotices||[];
  const stored=S.hrNotices.find(row=>row.key===notice.key);
  if(stored)stored.ack=true;
  else S.hrNotices.push({...notice,id:uid('ntc'),createdOn:today(),ack:true});
  save();render();
}
/* The latest effective revision supplies the current salary. */
const salaryEntry=(effective,s,note)=>({id:uid('sal'),effective,basic:r2(s.basic),housing:r2(s.housing||0),transport:r2(s.transport||0),other:r2(s.other||0),note:String(note||'').trim(),recordedOn:today()});
function salaryLog(e){
  if(!Array.isArray(e.salaryHistory)||!e.salaryHistory.length) e.salaryHistory=[salaryEntry(e.hireDate,e,'Initial salary')];
  return e.salaryHistory;
}
function salaryHistoryRows(employee){
  return employee.salaryHistory?.length?employee.salaryHistory:[{...employee,effective:employee.hireDate,note:'Initial salary'}];
}
function currentSalary(employee,date=today()){
  return salaryHistoryRows(employee).reduce((latest,row)=>
    row.effective&&row.effective<=date&&(!latest||row.effective>=latest.effective)?row:latest,null)||employee;
}
function employeeWithCurrentSalary(employee){
  const {basic,housing,transport,other}=currentSalary(employee);
  return {...employee,basic,housing,transport,other};
}
function applySalaryRevisions(){
  let changed=0; const t=today();
  (S.employees||[]).forEach(e=>{
    const hadLog=Array.isArray(e.salaryHistory)&&e.salaryHistory.length;
    const log=salaryLog(e); if(!hadLog) changed++;
    const due=log.filter(x=>x.effective<=t).sort((a,b)=>a.effective.localeCompare(b.effective)).pop();
    if(!due) return;
    ['basic','housing','transport','other'].forEach(k=>{ if(e[k]!==due[k]){ e[k]=due[k]; changed++; } });
  });
  return changed;
}
function salaryStatuses(e){
  const t=today(), sorted=salaryHistoryRows(e).slice().sort((a,b)=>a.effective.localeCompare(b.effective));
  let cur=null; sorted.forEach(x=>{ if(x.effective<=t) cur=x; });
  return sorted.map(x=>({x,status:x.effective>t?'Scheduled':(x===cur?'In effect':'Superseded')})).reverse();
}
function reviseSalary(d){
  const e=S.employees.find(x=>x.id===d.empId&&x.status==='active'); if(!e) throw new Error('Choose an active employee');
  const eff=String(d.effective||'').trim();
  if(!validDate(eff)) throw new Error('Enter the effective date');
  if(eff<e.hireDate) throw new Error('The effective date is before the joining date');
  const log=salaryLog(e);
  if(log.some(x=>x.effective===eff)) throw new Error(`A salary revision is already recorded for ${eff}`);
  const basic=r2(Number(d.basic)); if(!(basic>0)) throw new Error('Basic salary must be positive');
  const housing=r2(Number(d.housing)||0), transport=r2(Number(d.transport)||0), other=r2(Number(d.other)||0);
  if(housing<0||transport<0||other<0) throw new Error('Allowances cannot be negative');
  const entry=salaryEntry(eff,{basic,housing,transport,other},d.note);
  log.push(entry); applySalaryRevisions();
  return entry;
}
function cancelSalaryRevision(empId,entryId){
  const e=S.employees.find(x=>x.id===empId); if(!e) return;
  const x=salaryLog(e).find(y=>y.id===entryId); if(!x) return;
  if(x.effective<=today()){ toast('Only a future-dated revision can be cancelled',true); return; }
  e.salaryHistory=e.salaryHistory.filter(y=>y.id!==entryId); save(); render(); toast('Revision cancelled');
}
function saveSalaryRevision(ev){ ev.preventDefault(); const f=Object.fromEntries(new FormData(ev.target));
  try{ reviseSalary(f); ui.newOpen.sal=false; save(); render(); toast('Salary revision saved'); }catch(err){ toast(err.message,true); }
  return false; }
function setSalEmp(id){ draft.salEmp=id||''; render(); }
function fillSalaryFrom(f){ const e=S.employees.find(x=>x.id===f.elements.empId.value); if(!e) return;
  ['basic','housing','transport','other'].forEach(k=>{ f.elements[k].value=e[k]; }); salTotalUpdate(f); }
function salTotalUpdate(f){ const v=n=>Number(f.elements[n]&&f.elements[n].value)||0;
  const el=document.getElementById('salTotal'); if(el) el.textContent=fmt(r2(v('basic')+v('housing')+v('transport')+v('other'))); }
function vSalary(){
  const t=today(), open=showing('sal');
  const active=S.employees.filter(e=>e.status==='active');
  const empOpts=active.map(e=>`<option value="${e.id}">${esc(e.name)}</option>`).join('');
  const form=open?`<div class="card"><h3>${ERPText.markupLabel("Salary revision")}</h3>
    <p class="muted">A revision takes effect on its effective date. Until then the salary in effect stays, and payroll uses the salary in effect on the payroll date.</p>
    <form onsubmit="return saveSalaryRevision(event)" oninput="salTotalUpdate(this)"><div class="grid">
      <label>${ERPText.markupLabel("Employee")}<select name="empId" required onchange="fillSalaryFrom(this.form)"><option value="">${ERPText.markupLabel("Select…")}</option>${empOpts}</select></label>
      <label>${ERPText.markupLabel("Effective date")}<input type="date" name="effective" value="${t}" required></label>
      <label>${ERPText.markupLabel("Basic salary")}<input type="number" name="basic" step="0.01" min="0" required></label>
      <label>${ERPText.markupLabel("Housing allowance")}<input type="number" name="housing" step="0.01" min="0" value="0"></label>
      <label>${ERPText.markupLabel("Transportation allowance")}<input type="number" name="transport" step="0.01" min="0" value="0"></label>
      <label>${ERPText.markupLabel("Other allowances")}<input type="number" name="other" step="0.01" min="0" value="0"></label>
      <label>${ERPText.markupLabel("Total salary (automatic)")}<span class="pill paid" style="display:inline-block;padding:6px 10px">SAR <span id="salTotal">0.00</span></span></label>
      <label>${ERPText.markupLabel("Note")}<input name="note" placeholder="e.g. annual increase"></label>
    </div>
    <div class="actions"><button>${ERPText.markupLabel("Save revision")}</button><button type="button" class="ghost" onclick="toggleNew('sal')">${ERPText.markupLabel("Discard")}</button></div></form></div>`:'';
  const cur=active.map(employeeWithCurrentSalary).map(e=>{ const log=salaryHistoryRows(e);
    const since=log.filter(x=>x.effective<=t).reduce((m,x)=>x.effective>m?x.effective:m,'')||e.hireDate;
    const next=log.filter(x=>x.effective>t).map(x=>x.effective).sort()[0]||'—';
    return `<tr><td>${e.no}</td><td>${esc(e.name)}</td><td class="n">${fmt(e.basic)}</td><td class="n">${fmt(e.housing)}</td><td class="n">${fmt(e.transport)}</td><td class="n">${fmt(e.other)}</td>
      <td class="n"><b>${fmt(empMonthly(e))}</b></td><td>${since}</td><td>${next}</td></tr>`;}).join('')
    ||("<tr><td colspan=\"9\" class=\"muted\">"+ERPText.markupLabel("No active employees")+"</td></tr>");
  const he=draft.salEmp?S.employees.find(x=>x.id===draft.salEmp):null;
  const allOpts=S.employees.map(e=>`<option value="${e.id}" ${he&&he.id===e.id?'selected':''}>${esc(e.name)}${e.status==='active'?'':' (inactive)'}</option>`).join('');
  let hist='';
  if(he){
    const rows=salaryStatuses(he).map(({x,status})=>`<tr><td>${x.effective}</td><td class="n">${fmt(x.basic)}</td><td class="n">${fmt(x.housing)}</td><td class="n">${fmt(x.transport)}</td><td class="n">${fmt(x.other)}</td>
      <td class="n"><b>${fmt(r2(x.basic+x.housing+x.transport+x.other))}</b></td><td><span class="pill ${status==='In effect'?'paid':status==='Scheduled'?'open':'credited'}">${status}</span></td>
      <td>${esc(x.note||'')}</td><td>${x.recordedOn||''}</td><td class="inline">${status==='Scheduled'?`<button class="ghost" onclick="cancelSalaryRevision('${he.id}','${x.id}')">${ERPText.markupLabel("Cancel")}</button>`:''}</td></tr>`).join('');
    hist=`<div class="card"><h3>${ERPText.markupLabel("Salary history:")} ${esc(he.name)}</h3><table class="data"><tr><th>${ERPText.markupLabel("Effective")}</th><th class="n">${ERPText.markupLabel("Basic")}</th><th class="n">${ERPText.markupLabel("Housing")}</th><th class="n">${ERPText.markupLabel("Transport")}</th><th class="n">${ERPText.markupLabel("Other")}</th><th class="n">${ERPText.markupLabel("Total")}</th><th>${ERPText.markupLabel("Status")}</th><th>${ERPText.markupLabel("Note")}</th><th>${ERPText.markupLabel("Recorded")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${rows}</table></div>`;
  }
  return `${pageHead('Salary Management','sal')}${form}
  <div class="card"><h3>${ERPText.markupLabel("Current salaries")}</h3>${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("Code")}</th><th>${ERPText.markupLabel("Name")}</th><th class="n">${ERPText.markupLabel("Basic")}</th><th class="n">${ERPText.markupLabel("Housing")}</th><th class="n">${ERPText.markupLabel("Transport")}</th><th class="n">${ERPText.markupLabel("Other")}</th><th class="n">${ERPText.markupLabel("Total salary")}</th><th>${ERPText.markupLabel("In effect since")}</th><th>${ERPText.markupLabel("Next revision")}</th></tr>${cur}</table></div>
  <div class="card"><h3>${ERPText.markupLabel("Employee salary history")}</h3><form class="bar"><label>${ERPText.markupLabel("Employee")}<select onchange="setSalEmp(this.value)"><option value="">${ERPText.markupLabel("Select…")}</option>${allOpts}</select></label></form></div>${hist}`;
}
function xlsxBlob(sheet,headers,rows,numIdx,opts){
  opts=opts||{};
  if(!opts.keepHeaders) headers=headers.map(ERPText.text);
  sheet=ERPText.text(sheet);
  const enc=new TextEncoder();
  const x=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const col=i=>{let t='',n=i;do{t=String.fromCharCode(65+n%26)+t;n=Math.floor(n/26)-1;}while(n>=0);return t;};
  const XML='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const RELS='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const W=headers.length, title=!!opts.title;
  const HR=title?(opts.subtitle?3:2):1;                 // header row; report exports carry a title block above it
  // style ids: 0 body text, 1 header, 2 body number, 3 section heading, 4 total text, 5 total number, 6 title, 7 subtitle, 8 header (numbers)
  const str=(ref,v,s)=>`<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
  const cell=(r,c,v,ts,ns)=>{const ref=col(c)+r;
    if(v===''||v===undefined||v===null) return `<c r="${ref}" s="${ts}"/>`;
    if(typeof v==='number'&&isFinite(v)) return `<c r="${ref}" s="${ns}"><v>${v}</v></c>`;
    return str(ref,v,ts);};
  const out=[];
  if(title){
    out.push(`<row r="1" ht="24" customHeight="1">${str('A1',opts.title,6)}</row>`);
    if(opts.subtitle) out.push(`<row r="2">${str('A2',opts.subtitle,7)}</row>`);
  }
  out.push(`<row r="${HR}" ht="22" customHeight="1">`+headers.map((h,c)=>cell(HR,c,h,numIdx.includes(c)?8:1,8)).join('')+'</row>');
  rows.forEach((row,i)=>{
    const r=HR+1+i, kind=row.kind||'';
    if(kind==='h'){ out.push(`<row r="${r}">`+headers.map((_,c)=>cell(r,c,c===0?(row[0]??''):'',3,3)).join('')+'</row>'); return; }
    const tot=kind==='t';
    out.push(`<row r="${r}">`+headers.map((_,c)=>cell(r,c,row[c],tot?4:0,tot?5:2)).join('')+'</row>');
  });
  const widths=headers.map((h,c)=>{let m=String(h).length; rows.forEach(r=>{ if(r.kind==='h') return; const v=r[c]; if(v===''||v==null) return;
    const L=typeof v==='number'?Math.abs(v).toFixed(2).length+4:String(v).length; m=Math.max(m,L); }); return Math.min(Math.max(m+3,12),52);});
  const cols=widths.map((wd,i)=>`<col min="${i+1}" max="${i+1}" width="${wd}" customWidth="1"/>`).join('');
  const last=HR+rows.length, filter=!title&&rows.length;
  const sheetName=x(sheet).slice(0,31);
  const sheetXml=`${XML}<worksheet xmlns="${NS}" xmlns:r="${RELS}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"${ERPText.language==='ar'?' rightToLeft="1"':''}><pane ySplit="${HR}" topLeftCell="A${HR+1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${out.join('')}</sheetData>${filter?`<autoFilter ref="A${HR}:${col(W-1)}${last}"/>`:''}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup orientation="portrait" fitToWidth="1" fitToHeight="0"/></worksheet>`;
  const styles=`${XML}<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00;(#,##0.00);&quot;-&quot;"/></numFmts>`+
    `<fonts count="5"><font><sz val="10"/><color rgb="FF1D2733"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="10"/><color rgb="FF0D1A26"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="14"/><color rgb="FF0A5673"/><name val="Calibri"/><family val="2"/></font><font><i/><sz val="10"/><color rgb="FF44525F"/><name val="Calibri"/><family val="2"/></font></fonts>`+
    `<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0A5673"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEAF1F5"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF3F6F9"/><bgColor indexed="64"/></patternFill></fill></fills>`+
    `<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFD5DEE7"/></bottom><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FF44525F"/></top><bottom style="thin"><color rgb="FF44525F"/></bottom><diagonal/></border></borders>`+
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>`+
    `<cellXfs count="9">`+
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>`+
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>`+
    `<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>`+
    `<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>`+
    `<xf numFmtId="0" fontId="2" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>`+
    `<xf numFmtId="164" fontId="2" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right"/></xf>`+
    `<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>`+
    `<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>`+
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>`+
    `</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const wb=`${XML}<workbook xmlns="${NS}" xmlns:r="${RELS}"><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets>`+
    (filter?`<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${sheetName}'!$A$${HR}:$${col(W-1)}$${last}</definedName></definedNames>`:'')+`</workbook>`;
  const files=[
    ['[Content_Types].xml',`${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels',`${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml',wb],
    ['xl/_rels/workbook.xml.rels',`${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${RELS}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml',styles],
    ['xl/worksheets/sheet1.xml',sheetXml]
  ];
  return zipStore(files.map(([name,xml])=>({name,data:enc.encode(xml)})),XLSX_MIME);
}
async function saveFile(fileName,blob){
  if(folderHandle && !needsReconnect){
    try{
      const permission=await folderHandle.queryPermission({mode:'readwrite'});
      if(permission==='granted'){
        const dir=await folderHandle.getDirectoryHandle('Exports',{create:true});
        const fh=await dir.getFileHandle(fileName,{create:true});
        const w=await fh.createWritable(); await w.write(blob); await w.close();
        toast(`${fileName} saved in the selected folder / Exports`); return;
      }
    }catch(e){ toast(`Could not save ${fileName} in the selected folder: ${e.message||e.name}`,true); return; }
  }
  let dl=null;
  try{ dl=window.claude&&window.claude.use?await window.claude.use('downloads'):null; }catch(e){ dl=null; }
  if(dl){
    try{ await dl.save({filename:fileName,data:blob}); toast(`${fileName} saved`); }
    catch(err){ if(err&&err.code!=='declined') toast('The file could not be saved: '+(err.message||err.code||'unknown error'),true); }
    return;
  }
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=fileName; a.click();
}
function xlsDownload(fileName,sheet,headers,rows,numIdx,opts){
  saveFile(fileName,xlsxBlob(sheet,headers,rows,numIdx,opts));
}
function exportEmployees(){
  const H=['Employee code','Name (English)','Name (Arabic)','Identity type','Identity number','Nationality','Designation','Department','Mobile','Email','Bank IBAN','Joining date','Iqama expiry','Exit/re-entry expiry','Basic salary','Housing','Transportation','Other allowances','Total salary','Status'];
  const rows=S.employees.map(employeeWithCurrentSalary).map(e=>[e.no,e.name,e.nameAr||'',ID_TYPES[e.identityType]||'',e.identityNo||'',e.nationality||'',e.jobTitle||'',e.department||'',
    e.mobile||'',e.email||'',e.iban||'',e.hireDate,e.iqamaExpiry||'',e.exitReentryExpiry||'',e.basic,e.housing||0,e.transport||0,e.other||0,empMonthly(e),e.status==='active'?'Active':'Inactive']);
  const nums=[14,15,16,17,18];
  const tot=H.map((_,i)=>i===0?'Total':nums.includes(i)?r2(rows.reduce((s,r)=>s+Number(r[i]||0),0)):'');
  xlsDownload(`employees-${today()}.xlsx`,'Employees',H,[...rows,tot],nums);
}
function exportPayroll(id){
  const pr=id?S.payrolls.find(p=>p.id===id):S.payrolls[S.payrolls.length-1];
  if(!pr) return toast('There is no payroll run to export. Generate a payroll first.',true);
  const H=['Employee code','Employee name (English)','Employee name (Arabic)','ID type','Iqama / National ID number','Basic salary','Housing','Transportation','Other allowances','Total allowances','Overtime','Absence deduction','Other deduction','GOSI employee','Total deductions','Net salary','Payroll month'];
  const rows=pr.lines.map(l=>{const e=S.employees.find(x=>x.id===l.empId)||{};
    const allow=r2((l.housing||0)+(l.transport||0)+(l.other||0)), ded=r2((l.absence||0)+(l.otherDed||0)+(l.gosiEmp||0));
    return [e.no||'',l.name,e.nameAr||'',ID_TYPES[e.identityType]||'',e.identityNo||'',l.basic,l.housing||0,l.transport||0,l.other||0,allow,l.overtime||0,l.absence||0,l.otherDed||0,l.gosiEmp||0,ded,l.net,pr.period];});
  const nums=[5,6,7,8,9,10,11,12,13,14,15];
  const tot=H.map((_,i)=>i===0?'Total':nums.includes(i)?r2(rows.reduce((s,r)=>s+Number(r[i]||0),0)):'');
  xlsDownload(`payroll-${pr.period}.xlsx`,`Payroll ${pr.period}`,H,[...rows,tot],nums);
}
function endEmployee(id,date){
  const e=S.employees.find(x=>x.id===id); if(!e) throw new Error('Employee not found');
  if(e.status!=='active') throw new Error(`${e.name} has already left`);
  if(!validDate(date)||date<e.hireDate) throw new Error('Leaving date must be on or after the hire date');
  e.status='left'; e.leftDate=date;
}
function annualLeaveDays(from,to,year){
  const start=[from,year+'-01-01'].sort().at(-1), end=[to,year+'-12-31'].sort()[0];
  return start<=end?dayCount(start,end):0;
}
const leaveCommitted=(empId,year,statuses=['approved','requested'])=>
  S.leaves.filter(l=>l.empId===empId&&l.type==='annual'&&statuses.includes(l.status))
    .reduce((sum,l)=>sum+annualLeaveDays(l.from,l.to,year),0);
function checkAnnualLeaveBalance(employee,from,to){
  for(let year=Number(from.slice(0,4));year<=Number(to.slice(0,4));year++){
    const left=r2((Number(employee.leaveDays)||0)-leaveCommitted(employee.id,year));
    if(annualLeaveDays(from,to,year)>left)throw new Error('Not enough annual leave: '+left+' day(s) left for '+year);
  }
}
function requestLeave(d){
  const e=S.employees.find(x=>x.id===d.empId&&x.status==='active'); if(!e) throw new Error('Choose an active employee');
  if(!LEAVE_TYPES[d.type]) throw new Error('Choose a leave type');
  if(!validDate(d.from)||!validDate(d.to)) throw new Error('Enter the leave dates');
  if(d.to<d.from) throw new Error('End date is before the start date');
  if(S.leaves.some(l=>l.empId===e.id&&l.status!=='rejected'&&l.from<=d.to&&l.to>=d.from)) throw new Error(`${e.name} already has leave in these dates`);
  const days=dayCount(d.from,d.to);
  if(d.type==='annual')checkAnnualLeaveBalance(e,d.from,d.to);
  const lv={id:uid('lv'),no:nextNo('LV'),empId:e.id,type:d.type,from:d.from,to:d.to,days,status:'requested',note:String(d.note||'').trim()};
  S.leaves.push(lv); return lv;
}
function setLeaveStatus(id,status,by){
  const l=S.leaves.find(x=>x.id===id); if(!l) throw new Error('Leave request not found');
  if(l.status!=='requested') throw new Error(`This request is already ${l.status}`);
  l.status=status; l.decidedOn=today(); l.decidedBy=String(by||'').trim()||S.settings?.hrApprover||'';
}
function ensureAccounts(list){
  let added=false;
  list.forEach(([code,name,type])=>{ if(!acc(code)){ S.coa.push({code,name,type,active:true}); added=true; } });
  if(added) S.coa.sort((x,y)=>x.code.localeCompare(y.code));
}
function payrollMonth(period){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period||''))throw new Error('Choose the payroll month');
  const [year,month]=period.split('-').map(Number);
  const days=new Date(Date.UTC(year,month,0)).getUTCDate();
  return {start:period+'-01',end:period+'-'+days,days};
}
function payrollEmployees(period){
  const {start,end}=payrollMonth(period);
  return S.employees.filter(e=>(!e.hireDate||e.hireDate<=end)&&
    (e.leftDate?e.leftDate>=start:e.status==='active'));
}
const gosiCategoryKey=value=>String(value||'').trim().toLowerCase();
function payrollWages(employee,period){
  const {start,end,days}=payrollMonth(period);
  const first=employee.hireDate&&employee.hireDate>start?employee.hireDate:start;
  const last=employee.leftDate&&employee.leftDate<end?employee.leftDate:end;
  const rates=(employee.salaryHistory||[]).slice().sort((a,b)=>String(a.effective||'').localeCompare(String(b.effective||'')));
  const category=gosiCategoryKey(employee.gosiCategory||(isSaudi(employee.nationality)?'Saudi':employee.nationality));
  const rules=(S.gosiRules||[]).filter(r=>r.confirmed&&category&&gosiCategoryKey(r.category)===category&&validDate(r.effective)&&
    Number(r.cap)>0&&[r.emp,r.er].every(p=>Number.isFinite(Number(p))&&Number(p)>=0&&Number(p)<=100))
    .sort((a,b)=>a.effective.localeCompare(b.effective));
  const components=['basic','housing','transport','other'];
  const wages={basic:0,housing:0,transport:0,other:0,gosiBase:0,gosiEmp:0,gosiEr:0};
  const sources=new Set();
  let salary=rates[0]||employee, salaryIndex=0, ruleIndex=0, rule=null;
  for(let day=first;day<=last;day=addDays(day,1)){
    while(salaryIndex<rates.length&&(!rates[salaryIndex].effective||rates[salaryIndex].effective<=day))salary=rates[salaryIndex++];
    while(ruleIndex<rules.length&&rules[ruleIndex].effective<=day)rule=rules[ruleIndex++];
    for(const key of components)wages[key]+=(Number(salary[key])||0)/days;
    const base=Math.min((Number(salary.basic)||0)+(Number(salary.housing)||0),Number(rule?.cap??hrCap()))/days;
    wages.gosiBase+=base;
    wages.gosiEmp+=base*(Number(rule?.emp??employee.gosiEmpPct)||0)/100;
    wages.gosiEr+=base*(Number(rule?.er??employee.gosiErPct)||0)/100;
    sources.add(rule?rule.category+' · '+rule.effective:'Employee record');
  }
  for(const key of Object.keys(wages))wages[key]=r2(wages[key]);
  return {...wages,gosiSource:[...sources].join(' / ')};
}
function payrollLines(deductions,adj={},period=today().slice(0,7)){
  return payrollEmployees(period).map(e=>{
    const absence=r2(Number(deductions?.[e.id]??0)), overtime=r2(Number(adj.overtime?.[e.id]??0)), otherDed=r2(Number(adj.other?.[e.id]??0));
    if([absence,overtime,otherDed].some(n=>!Number.isFinite(n)||n<0))throw new Error(e.name+': adjustments must be non-negative amounts');
    const wages=payrollWages(e,period);
    const gross=r2(empMonthly(wages)+overtime-absence-otherDed);
    const net=r2(gross-wages.gosiEmp);
    if(net<0)throw new Error(e.name+': net pay would be negative');
    return {empId:e.id,name:e.name,...wages,overtime,absence,otherDed,gross,net};
  });
}
function createPayroll(d){
  requireCompany();
  const period=String(d.period||'');
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error('Choose the payroll month');
  if(S.payrolls.some(p=>p.period===period)) throw new Error(`Payroll for ${period} has already been posted`);
  if(!validDate(d.date)) throw new Error('Posting date is required');
  const lines=payrollLines(d.deductions||{},{overtime:d.overtime||{},other:d.other||{}},period);
  if(!lines.length) throw new Error('No employees worked in the selected payroll month');
  const t=k=>r2(lines.reduce((s,l)=>s+l[k],0));
  const gross=t('gross'), emp=t('gosiEmp'), er=t('gosiEr'), net=t('net');
  ensureAccounts(PAY_ACC);
  const je=post(d.date,`Payroll ${period}`,[{account:'5020',debit:gross},{account:'5025',debit:er},
    {account:'2300',credit:net},{account:'2310',credit:r2(emp+er)}],'PAYROLL');
  const pr={id:nextNo('PR'),period,date:d.date,lines,grossTotal:gross,gosiEmpTotal:emp,gosiErTotal:er,netTotal:net,
    jeId:je.id,netPaid:0,gosiPaid:0,payments:[]};
  S.payrolls.push(pr); return pr;
}
function payrollPaymentAccounts(){
  const result=new Map();
  for(const journal of bankJournals()){
    if(acc(journal.account)?.active!==false)result.set(journal.account,journal);
  }
  for(const code of ['1100','1000']){
    const entry=acc(code);
    if(entry&&entry.active!==false&&!result.has(code))result.set(code,{account:code,name:entry.name});
  }
  return [...result.values()];
}
function payPayroll(id,{kind,amount,date,account}){
  const pr=S.payrolls.find(p=>p.id===id); if(!pr) throw new Error('Payroll run not found');
  const amt=r2(Number(amount)); if(!(amt>0)) throw new Error('Enter a positive amount');
  if(!validDate(date)) throw new Error('Payment date is required');
  if(date<pr.date)throw new Error('Payment date cannot be before the payroll posting date');
  const bank=payrollPaymentAccounts().find(option=>option.account===String(account));
  if(!bank)throw new Error('Choose an active bank or cash account');
  const gosi=kind==='gosi';
  const owed=gosi?r2(pr.gosiEmpTotal+pr.gosiErTotal-pr.gosiPaid):r2(pr.netTotal-pr.netPaid);
  if(amt>owed+0.005) throw new Error(`Amount is more than the outstanding ${gosi?'GOSI':'net salaries'} (${fmt(owed)})`);
  const je=post(date,`${gosi?'GOSI payment':'Salary payment'} – ${pr.period}`,[{account:gosi?'2310':'2300',debit:amt},{account,credit:amt}],'PAY',bank.code||'');
  if(gosi) pr.gosiPaid=r2(pr.gosiPaid+amt); else pr.netPaid=r2(pr.netPaid+amt);
  pr.payments.push({kind:gosi?'gosi':'net',date,amount:amt,account,jeId:je.id});
}
function reactivateEmployee(id){
  const e=S.employees.find(x=>x.id===id); if(!e||e.status==='active') return;
  e.status='active'; e.leftDate=''; save(); render(); toast('Employee reactivated');
}
function endEmpNow(id){
  const d=prompt('Last working day (YYYY-MM-DD):',today()); if(!d) return;
  try{ endEmployee(id,d); save(); render(); toast('Employment ended'); }catch(err){ toast(err.message,true); }
}
function setLeaveNow(id,status){
  try{if(!['approved','rejected'].includes(status)||!erpModuleAction('hr',status==='approved'?'approve':'cancel'))throw Error('HR approval or cancellation permission is required.');atomicRun(()=>setLeaveStatus(id,status)); const l=S.leaves.find(x=>x.id===id);
    const needVisa=status==='approved'&&leaveNeedsVisa(l); if(needVisa) ui.visaLeave=id;
    save(); render(); toast(status==='approved'?(needVisa?'Leave approved — now enter the exit/re-entry visa issue and expiry dates':'Leave approved'):'Leave rejected'); }catch(err){ toast(err.message,true); }
}
/* An expatriate's exit/re-entry visa is issued only for annual leave: its dates are entered after the leave is approved. */
function leaveNeedsVisa(l){ const e=l&&S.employees.find(x=>x.id===l.empId); return !!(l&&e&&l.type==='annual'&&l.status==='approved'&&e.identityType==='iqama'); }
function visaOpen(id){ ui.visaLeave=ui.visaLeave===id?'':id; render(); }
function saveLeaveVisa(ev,id){
  ev.preventDefault(); const f=Object.fromEntries(new FormData(ev.target)), l=S.leaves.find(x=>x.id===id);
  try{
    if(!leaveNeedsVisa(l)) throw new Error('Visa dates apply to approved annual leave of an expatriate employee');
    if(!validDate(f.issue)) throw new Error('Enter the visa issue date'); if(!validDate(f.expiry)) throw new Error('Enter the visa expiry date');
    if(f.expiry<f.issue) throw new Error('Visa expiry cannot be before its issue date');
    if(f.expiry<l.to) throw new Error(`The visa expires (${f.expiry}) before the leave ends (${l.to}). Check the dates.`);
    const e=S.employees.find(x=>x.id===l.empId);
    l.visaIssue=f.issue; l.visaExpiry=f.expiry; e.exitReentryIssue=f.issue; e.exitReentryExpiry=f.expiry;
    auditLog('exit/re-entry visa',e.no||e.name,`Issued ${f.issue}, expires ${f.expiry} for leave ${l.no}`);
    ui.visaLeave=''; save(); render(); toast('Exit/re-entry visa dates saved');
  }catch(err){ toast(err.message,true); } return false;
}
function leaveVisaCell(l){
  if(!leaveNeedsVisa(l)) return '';
  if(ui.visaLeave===l.id) return `<form class="bar" onsubmit="return saveLeaveVisa(event,'${l.id}')"><label>${ERPText.markupLabel("Visa issue date")}<input type="date" name="issue" value="${esc(l.visaIssue||'')}" required></label><label>${ERPText.markupLabel("Visa expiry date")}<input type="date" name="expiry" value="${esc(l.visaExpiry||'')}" required></label><button>${ERPText.markupLabel("Save visa")}</button><button type="button" class="ghost" onclick="visaOpen('${l.id}')">${ERPText.markupLabel("Cancel")}</button></form>`;
  return l.visaIssue?`<span class="pill paid">Visa ${esc(l.visaIssue)} → ${esc(l.visaExpiry)}</span> <button class="ghost" onclick="visaOpen('${l.id}')">${ERPText.markupLabel("Edit visa")}</button>`:`<span class="pill open">Visa dates pending</span> <button class="ghost" onclick="visaOpen('${l.id}')">${ERPText.markupLabel("Add visa dates")}</button>`;
}
function saveEmp(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{const ex=draft.empEdit?S.employees.find(x=>x.id===draft.empEdit):null;
    if(draft.empEdit&&!ex) throw new Error('That employee no longer exists');
    addEmployee(f,ex); draft.empEdit=''; ui.newOpen.emp=false; save(); render(); toast(ex?'Employee updated':'Employee saved');}
  catch(err){toast(err.message,true);}return false;}
function editEmployee(id){ draft.empEdit=id; ui.newOpen.emp=true; render(); fillEmpForm(id); document.getElementById('empForm')?.scrollIntoView({behavior:'smooth',block:'start'}); }
function cancelEmpEdit(){ draft.empEdit=''; ui.newOpen.emp=false; render(); }
function fillEmpForm(id){
  const e=S.employees.find(x=>x.id===id), f=document.getElementById('empForm'); if(!e||!f) return;
  ['name','nameAr','identityType','identityNo','nationality','mobile','email','iban','jobTitle','department','gosiCategory','hireDate','iqamaExpiry','exitReentryIssue','exitReentryExpiry','basic','housing','transport','other','gosiEmpPct','gosiErPct','leaveDays']
    .forEach(k=>{ if(f.elements[k]) f.elements[k].value=(e[k]===undefined||e[k]===null)?'':e[k]; });
  if(f.elements.identityType) f.elements.identityType.value=e.identityType||'nid';
  empTotalUpdate(f);
}
function empIdToggle(f){ const exp=!!f.elements.identityType&&f.elements.identityType.value==='iqama'; ['empExpHead','empExpGrid'].forEach(id=>{const el=document.getElementById(id); if(el) el.style.display=exp?'':'none';}); }
function empTotalUpdate(f){
  const v=n=>Number(f.elements[n]&&f.elements[n].value)||0;
  const el=document.getElementById('empTotal'); if(el) el.textContent=fmt(v('basic')+v('housing')+v('transport')+v('other'));
}
function quickNew(view,key){ go(view); ui.newOpen[key]=true; render(); }
function vEmp(){
  const t=today(), open=showing('emp'), ed=draft.empEdit?S.employees.find(x=>x.id===draft.empEdit):null, v0=ed?employeeWithCurrentSalary(ed):{};
  const opt=(cur,list)=>list.map(([val,lbl])=>`<option value="${val}" ${cur===val?'selected':''}>${esc(ERPText.text(lbl))}</option>`).join('');
  const total=fmt(r2((Number(v0.basic)||0)+(Number(v0.housing)||0)+(Number(v0.transport)||0)+(Number(v0.other)||0)));
  const natList=`<datalist id="dlNat">${NATIONALITIES.map(n=>`<option value="${esc(n)}"></option>`).join('')}</datalist>`;
  const form=open?`<div class="card"><h3>${ed?'Edit employee '+esc(ed.no):ERPText.text("Add Employee")}</h3>
    <p class="muted">The identity number must be unique. For an Iqama holder the Iqama expiry date is required; the exit/re-entry visa dates are not (they are added when annual leave is approved). You are notified 7 days before an Iqama or exit/re-entry visa expires.</p>
    <form id="empForm" onsubmit="return saveEmp(event)" oninput="empTotalUpdate(this);empIdToggle(this)">${natList}
      <h3>${ERPText.markupLabel("Personal information")}</h3>
      <div class="grid">
        <label>${ERPText.markupLabel("Name (English)")}<input name="name" required></label>
        <label>${ERPText.markupLabel("Name (Arabic)")}<input name="nameAr" dir="rtl"></label>
        <label>${ERPText.markupLabel("Identity type")}<select name="identityType">${opt(v0.identityType||'nid',[['nid','Saudi National ID'],['iqama','Iqama']])}</select></label>
        <label>${ERPText.markupLabel("Identity number (10 digits)")}<input name="identityNo" inputmode="numeric" maxlength="10" required></label>
        <label>${ERPText.markupLabel("Nationality (type to search, or pick from the list)")}<input name="nationality" list="dlNat" autocomplete="off" required value="${esc(v0.nationality||'')}"></label>
        <label>${ERPText.markupLabel("Mobile number")}<input name="mobile" inputmode="tel"></label>
        <label>${ERPText.markupLabel("Email")}<input name="email" type="email"></label>
         <label>${ERPText.markupLabel("Bank IBAN")}<input name="iban" maxlength="34" autocomplete="off" placeholder="Employee salary account"></label>
      </div>
      <h3>${ERPText.markupLabel("Employment information")}</h3>
      <div class="grid">
        <label>${ERPText.markupLabel("Designation")}<input name="jobTitle"></label>
        <label>${ERPText.markupLabel("Department")}<input name="department"></label>
        <label>${ERPText.markupLabel("Joining date")}<input type="date" name="hireDate" value="${ed?'':t}"></label>
        <label>${ERPText.markupLabel("Annual leave days")}<input type="number" name="leaveDays" min="0" placeholder="${ERPText.markupLabel("default")}"></label>
        <label>${ERPText.markupLabel("GOSI employee %")}<input type="number" name="gosiEmpPct" step="0.01" min="0" max="100" placeholder="${ERPText.markupLabel("default")}"></label>
        <label>${ERPText.markupLabel("GOSI employer %")}<input type="number" name="gosiErPct" step="0.01" min="0" max="100" placeholder="${ERPText.markupLabel("default")}"></label>
      </div>
      <h3>${ERPText.markupLabel("Salary and allowances (per month)")}</h3>
      <div class="grid">
        <label>${ERPText.markupLabel("Basic salary")}<input type="number" name="basic" step="0.01" min="0" required ></label>
        <label>${ERPText.markupLabel("Housing allowance")}<input type="number" name="housing" step="0.01" min="0" value="0" ></label>
        <label>${ERPText.markupLabel("Transportation allowance")}<input type="number" name="transport" step="0.01" min="0" value="0" ></label>
        <label>${ERPText.markupLabel("Other allowances")}<input type="number" name="other" step="0.01" min="0" value="0" ></label>
        <label>${ERPText.markupLabel("Total salary (automatic)")}<span class="pill paid" style="display:inline-block;padding:6px 10px">SAR <span id="empTotal">${total}</span></span></label>
        ${ed?`<label>${ERPText.markupLabel("New salary effective from")}<input type="date" name="salaryEffective" value="${today()}"></label>`:''}
      </div>
      ${ed?'<p class="muted">If this employee has not been paid yet (no payroll or salary receipt), the salary is simply corrected. If they have been paid, the change starts from the date above and earlier payroll keeps its amounts.</p>':''}
      <label>${ERPText.markupLabel("GOSI rule category (optional)")}<input name="gosiCategory" value="${esc(v0.gosiCategory||'')}" list="employeeGosiCategories"></label>
      <datalist id="employeeGosiCategories">${[...new Set((S.gosiRules||[]).filter(r=>r.confirmed).map(r=>r.category))].map(value=>`<option value="${esc(value)}"></option>`).join('')}</datalist>
      <h3 id="empExpHead" style="${v0.identityType==='iqama'?'':'display:none'}">${ERPText.markupLabel("Iqama and exit/re-entry visa (expatriates only)")}</h3>
      <div class="grid" id="empExpGrid" style="${v0.identityType==='iqama'?'':'display:none'}">
        <label>${ERPText.markupLabel("Iqama expiry date (required for expatriates)")}<input type="date" name="iqamaExpiry" value="${esc(v0.iqamaExpiry||'')}"></label>
        <label>${ERPText.markupLabel("Exit/re-entry visa issue date (optional)")}<input type="date" name="exitReentryIssue" value="${esc(v0.exitReentryIssue||'')}"></label>
        <label>${ERPText.markupLabel("Exit/re-entry visa expiry date (optional)")}<input type="date" name="exitReentryExpiry" value="${esc(v0.exitReentryExpiry||'')}"></label>
        <p class="muted" style="grid-column:1/-1;margin:0">Leave the visa dates empty. An exit/re-entry visa is issued only when an expatriate goes on annual leave; enter its issue and expiry dates on the Leave screen after the leave is approved.</p>
      </div>
      <div class="actions"><button>${ed?ERPText.text("Save changes"):'Save employee'}</button><button type="button" class="ghost" onclick="${ed?'cancelEmpEdit()':"toggleNew('emp')"}">${ERPText.markupLabel("Discard")}</button></div>
    </form></div>`:'';
  const cards=S.employees.slice().reverse().map(employeeWithCurrentSalary).map(e=>{
    const active=e.status==='active';
    const days=e.iqamaExpiry?daysBetween(t,e.iqamaExpiry):null;
    const alert=active&&days!==null&&days<=NOTICE_DAYS;
    const iqama=e.iqamaExpiry&&alert?e.iqamaExpiry+(days<0?' (expired)':' (due in '+days+' days)'):e.iqamaExpiry;
    return `<article class="directory-record" data-status="${active?'active':'inactive'}" data-id="${esc(e.id)}">
      <header class="directory-record-head">
        <div><small class="muted">${esc(e.no)}</small><h4 dir="auto">${esc(e.name)}</h4>
          ${e.nameAr?`<p class="muted" dir="auto">${esc(e.nameAr)}</p>`:''}</div>
        <span class="pill ${active?'paid':'credited'}">${active?ERPText.text("Active"):ERPText.text("Inactive")}</span>
      </header>
      ${directoryDetails([['Identity number',e.identityNo],['Identity type',ID_TYPES[e.identityType]],['Nationality',e.nationality],['Designation',e.jobTitle],['Department',e.department],['Joining date',e.hireDate],['Basic salary','SAR '+fmt(e.basic)],['Total salary','SAR '+fmt(empMonthly(e))],['Iqama expiry',iqama],['Exit/re-entry expiry',e.exitReentryExpiry],['Mobile',e.mobile],['Email',e.email],...(!active&&e.leftDate?[['Last working day',e.leftDate]]:[])])}
      ${erpModuleWrite('hr')?`<footer class="directory-record-actions">
        <button type="button" class="ghost" onclick="editEmployee(this.closest('article').dataset.id)">${ERPText.markupLabel("Edit")}</button>
        <button type="button" class="ghost" onclick="${active?'endEmpNow':'reactivateEmployee'}(this.closest('article').dataset.id)">${active?ERPText.text("End employment"):ERPText.text("Reactivate")}</button>
        ${empDeletable(e)?`<button type="button" class="ghost btn-danger" onclick="deleteEmployeeNow(this.closest('article').dataset.id)">${ERPText.markupLabel("Delete")}</button>`:''}
      </footer>`:''}
    </article>`;
  }).join('');
  return `<div class="pagehead">${erpModuleWrite('hr')?`<button class="newbtn" onclick="toggleNew('emp')">${open?ERPText.text("Close"):ERPText.text("Add Employee")}</button>`:''}<h2>${ERPText.markupLabel("Employee Master")}</h2></div>
  ${directoryTransferBar('employees')}
  ${erpModuleWrite('hr')?form:''}
  <section class="card directory-section">${directoryFilters('employees')}<div class="directory-grid">${cards}</div><p class="muted" data-directory-empty ${cards?'hidden':''}>${ERPText.markupLabel("No employees to display.")}</p></section>
  ${erpModuleWrite('hr')&&erpModuleWrite('settings')?`<div class="card"><h3>${ERPText.markupLabel("HR settings")}</h3>
    <form class="bar" onsubmit="return saveHRSettings(event)">
      <label>${ERPText.markupLabel("GOSI contribution cap (SAR / month)")}<input type="number" name="gosiCap" value="${hrCap()}" min="0" step="1"></label>
      <label>${ERPText.markupLabel("Default annual leave (days)")}<input type="number" name="annualLeaveDays" value="${hrLeaveDefault()}" min="0"></label>
      <label>${ERPText.markupLabel("Leave approver (printed on approvals)")}<input name="hrApprover" value="${esc(S.settings?.hrApprover||'')}"></label>
      <button>${ERPText.markupLabel("Save settings")}</button>
    </form>
    <p class="muted">The GOSI rates filled in for new employees are starting values. Confirm them with GOSI or your adviser before the first payroll run.</p></div>`:''}`;
}
function vHRDash(){
  const t=today(), emps=S.employees, active=emps.filter(e=>e.status==='active'), inactive=emps.length-active.length;
  const onLeave=S.leaves.filter(l=>l.status==='approved'&&l.from<=t&&l.to>=t);
  const due=hrDue().sort((a,b)=>a.days-b.days);
  const within=due.filter(x=>x.days>=0), expired=due.filter(x=>x.days<0);
  const pending=S.leaves.filter(l=>l.status==='requested');
  const run=S.payrolls.find(p=>p.period===t.slice(0,7));
  const pct=(n,d)=>d?Math.round(n*1000/d)/10:0;
  const monthLabel=new Date(t.slice(0,7)+'-01T00:00:00').toLocaleDateString('en-GB',{month:'long',year:'numeric'});
  const dateLabel=new Date(t+'T00:00:00').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'short',year:'numeric'});
  const pill=(cls,txt)=>`<span class="hrd-pill ${cls}">${txt}</span>`;
  const leavePill=s=>s==='approved'?pill('green','Approved'):s==='requested'?pill('blue','Pending'):pill('red','Rejected');
  const kpi=(cls,icon,val,label,sub,link)=>`<div class="hrd-kpi ${cls}"><div class="hrd-ic">${icon}</div><div>
    <div class="hrd-v">${val}</div><div class="hrd-l">${label}</div>${sub?`<div class="hrd-s">${sub}</div>`:''}${link?`<div class="hrd-link">${link}</div>`:''}</div></div>`;
  const ico={
    users:'<svg width="24" height="24" viewBox="0 0 24 24" fill="#1d5fd6"><circle cx="9" cy="8" r="4"/><path d="M1 21c0-4.4 3.6-7 8-7s8 2.6 8 7z"/><circle cx="17" cy="9" r="3" opacity=".55"/></svg>',
    leave:'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M8 15l3 3 5-6" stroke-linecap="round"/></svg>',
    clock:'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="2"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/></svg>',
    cal:'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    wallet:'<svg width="24" height="24" viewBox="0 0 24 24" fill="#16a34a"><path d="M3 7a2 2 0 0 1 2-2h13v3h-3a2 2 0 0 0 0 4h3v3H5a2 2 0 0 1-2-2z"/><circle cx="16" cy="12" r="1.3" fill="#fff"/></svg>'
  };
  const kpis=`<div class="hrd-kpis">
    ${kpi('blue',ico.users,emps.length,'Total Employees',`${active.length} Active • ${inactive} Inactive`)}
    ${kpi('green',ico.leave,onLeave.length,'On Leave',`${pct(onLeave.length,active.length)}% of staff`)}
    ${kpi('red',ico.clock,within.length,'Iqama Expiring (within 7 days)',expired.length?`${expired.length} already expired`:'',
      '<a href="#" onclick="document.getElementById(\'hrd-alerts\').scrollIntoView({behavior:\'smooth\'});return false">View Details →</a>')}
    ${kpi('purple',ico.cal,pending.length,'Pending Leave Applications','','<a href="#" onclick="go(\'leave\');return false">Review →</a>')}
    ${kpi('green',ico.wallet,run?'Completed':'Not generated',`${monthLabel} Payroll`,run?`Net SAR ${fmt(run.netTotal)}`:'',
      '<a href="#" onclick="go(\'payroll\');return false">View Payroll →</a>')}
  </div>`;
  const ac=active.length, C=2*Math.PI*52, activeArc=emps.length?C*ac/emps.length:0;
  const donut=`<svg viewBox="0 0 140 140" width="170" height="170" role="img" aria-label="Active and inactive employees">
    <circle cx="70" cy="70" r="52" fill="none" stroke="#c9ced6" stroke-width="22"/>
    ${ac?`<circle cx="70" cy="70" r="52" fill="none" stroke="#1d5fd6" stroke-width="22" stroke-dasharray="${activeArc} ${C}" transform="rotate(-90 70 70)"/>`:''}
    <text x="70" y="66" text-anchor="middle" font-size="24" font-weight="700" fill="#0b2a4a">${emps.length}</text>
    <text x="70" y="84" text-anchor="middle" font-size="11" fill="#5b6675">Employees</text></svg>`;
  const overview=`<div class="hrd-card"><div class="hrd-ch">Employee Overview</div><div class="hrd-cb hrd-donut">${donut}
    <div class="hrd-legend"><div><span class="hrd-dot" style="background:#1d5fd6"></span>${ERPText.markupLabel("Active")} <b>${ac}</b> <span class="hrd-s">(${pct(ac,emps.length)}%)</span></div>
    <div><span class="hrd-dot" style="background:#c9ced6"></span>${ERPText.markupLabel("Inactive")} <b>${inactive}</b> <span class="hrd-s">(${pct(inactive,emps.length)}%)</span></div></div></div></div>`;
  const alertRows=due.map(x=>`<tr><td>${esc(x.e.name)}</td><td>${esc(x.e.identityNo||'')}</td><td>${x.label}</td><td>${x.expiry}</td>
    <td>${x.days<0?pill('red','Expired '+(-x.days)+' day(s) ago'):pill('red',x.days+' days')}</td><td>${x.e.status==='active'?pill('green','Active'):pill('red','Left')}</td></tr>`).join('')
    ||'<tr><td colspan="6" class="muted">No Iqama or exit/re-entry expiries within 7 days</td></tr>';
  const alerts=`<div class="hrd-card" id="hrd-alerts"><div class="hrd-ch">Iqama &amp; Visa Expiry Alerts</div><div class="hrd-cb">
    <table class="hrd-tbl"><tr><th>${ERPText.markupLabel("Employee Name")}</th><th>${ERPText.markupLabel("Identity No.")}</th><th>${ERPText.markupLabel("Document")}</th><th>${ERPText.markupLabel("Expiry Date")}</th><th>${ERPText.markupLabel("Days Left")}</th><th>${ERPText.markupLabel("Status")}</th></tr>${alertRows}</table></div></div>`;
  const recent=S.leaves.slice(-5).reverse().map(l=>`<tr><td>${esc(empName(l.empId))}</td><td>${esc(ERPText.text(LEAVE_TYPES[l.type]))}</td><td>${l.from} – ${l.to}</td><td>${leavePill(l.status)}</td></tr>`).join('')
    ||'<tr><td colspan="4" class="muted">No leave applications yet</td></tr>';
  const recentCard=`<div class="hrd-card"><div class="hrd-ch">Recent Leave Applications <a href="#" onclick="go('leave');return false">View All →</a></div>
    <div class="hrd-cb"><table class="hrd-tbl"><tr><th>${ERPText.markupLabel("Employee Name")}</th><th>${ERPText.markupLabel("Leave Type")}</th><th>${ERPText.markupLabel("From – To")}</th><th>${ERPText.markupLabel("Status")}</th></tr>${recent}</table></div></div>`;
  const pr=run?Math.min(100,pct(run.lines.length,ac)):0, RC=2*Math.PI*44;
  const ring=`<svg viewBox="0 0 110 110" width="120" height="120"><circle cx="55" cy="55" r="44" fill="none" stroke="#e5e7eb" stroke-width="12"/>
    <circle cx="55" cy="55" r="44" fill="none" stroke="${run?'#16a34a':'#c9ced6'}" stroke-width="12" stroke-dasharray="${RC*pr/100} ${RC}" transform="rotate(-90 55 55)"/>
    <text x="55" y="61" text-anchor="middle" font-size="20" font-weight="700" fill="#0b2a4a">${pr}%</text></svg>`;
  const payCard=`<div class="hrd-card"><div class="hrd-ch">Payroll Status</div><div class="hrd-cb hrd-pay">${ring}
    <div><div class="hrd-s">${monthLabel} ${ERPText.markupLabel("Payroll")}</div><div class="hrd-big ${run?'ok':''}">${run?ERPText.text("Completed"):ERPText.text("Not generated")}</div>
    <div class="hrd-s">${run?`Processed on ${run.date}`:'Generate the payroll for this month'}</div>
    <div style="margin-top:8px"><a href="#" onclick="go('payroll');return false">View Payroll →</a></div></div></div></div>`;
  const quick=`<div class="hrd-card"><div class="hrd-ch">Quick Actions</div><div class="hrd-cb"><div class="hrd-tiles">
    <button class="hrd-tile" onclick="quickNew('emp','emp')">${ERPText.markupLabel("Add Employee")}</button>
    <button class="hrd-tile" onclick="quickNew('leave','leave')">${ERPText.markupLabel("New Leave Application")}</button>
    <button class="hrd-tile" onclick="quickNew('payroll','payroll')">${ERPText.markupLabel("Generate Payroll")}</button>
    <button class="hrd-tile" onclick="exportPayroll()">${ERPText.markupLabel("Export Payroll (Excel)")}</button></div></div></div>`;
  const notices=hrNoticeRows().reverse().map(n=>`<tr><td>${esc(n.empName)}</td><td>${esc(n.identityNo)}</td><td>${n.label}</td><td>${n.expiry}</td><td>${n.createdOn}</td>
    <td>${n.ack?'<span class="muted">Seen</span>':`<button class="ghost" onclick="ackNotice(${jsAttrString(n.id)})">${ERPText.markupLabel("Mark as seen")}</button>`}</td></tr>`).join('')
    ||'<tr><td colspan="6" class="muted">No notifications yet</td></tr>';
  const history=`<div class="hrd-card"><div class="hrd-ch">Notification History</div><div class="hrd-cb">
    <p class="muted" style="margin-top:0">Each expiry is notified once. A renewed expiry date creates a new notification.</p>
    <table class="hrd-tbl"><tr><th>${ERPText.markupLabel("Employee")}</th><th>${ERPText.markupLabel("Identity No.")}</th><th>${ERPText.markupLabel("Document")}</th><th>${ERPText.markupLabel("Expiry")}</th><th>${ERPText.markupLabel("Notified on")}</th><th>${ERPText.markupLabel("Action")}</th></tr>${notices}</table></div></div>`;
  return `<style>
    .hrd-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px}
    .hrd-head h2{margin:0 0 2px} .hrd-date{background:#fff;border:1px solid #d7dde3;border-radius:8px;padding:8px 12px;font-size:14px}
    .hrd-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin-bottom:12px}
    .hrd-kpi{display:flex;gap:12px;align-items:flex-start;border-radius:10px;padding:14px;border:1px solid #e2e7ee}
    .hrd-kpi.blue{background:#eaf1ff}.hrd-kpi.green{background:#e7f8ef}.hrd-kpi.red{background:#fdecec}.hrd-kpi.purple{background:#f0ebff}
    .hrd-ic{width:44px;height:44px;border-radius:10px;display:flex;align-items:center;justify-content:center;background:#fff;flex:0 0 auto}
    .hrd-v{font-size:26px;font-weight:700;color:#0b2a4a;line-height:1.1}.hrd-l{font-weight:600;color:#0b2a4a}
    .hrd-s{font-size:12px;color:#5b6675}.hrd-link{font-size:12px;margin-top:4px}.hrd-link a{color:#1d4ed8}
    .hrd-row{display:grid;gap:12px;margin-bottom:12px}
    .hrd-row.two{grid-template-columns:1fr 2fr}.hrd-row.three{grid-template-columns:2fr 1.2fr 1fr}
    @media (max-width:900px){.hrd-row.two,.hrd-row.three{grid-template-columns:1fr}}
    .hrd-card{background:#fff;border:1px solid #e2e7ee;border-radius:10px;overflow:hidden;min-width:0}
    .hrd-ch{background:#0b2a4a;color:#fff;padding:10px 14px;display:flex;justify-content:space-between;align-items:center;font-weight:600}
    .hrd-ch a{color:#bcd6ff;font-weight:500;font-size:13px}
    .hrd-cb{padding:12px 14px}
    .hrd-donut{display:flex;align-items:center;gap:16px;flex-wrap:wrap;justify-content:center}
    .hrd-legend{display:grid;gap:10px;font-size:14px}.hrd-dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px}
    .hrd-tbl{width:100%;border-collapse:collapse;font-size:13px}
    .hrd-tbl th{text-align:left;color:#5b6675;font-weight:600;border-bottom:1px solid #e2e7ee;padding:8px 6px}
    .hrd-tbl td{padding:9px 6px;border-bottom:1px solid #f0f2f5}
    .hrd-pill{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600;white-space:nowrap}
    .hrd-pill.red{background:#fdecec;color:#b42318}.hrd-pill.green{background:#e7f8ef;color:#067647}.hrd-pill.blue{background:#eaf1ff;color:#1d4ed8}
    .hrd-pay{display:flex;gap:14px;align-items:center;flex-wrap:wrap}.hrd-big{font-size:20px;font-weight:700;color:#0b2a4a}.hrd-big.ok{color:#067647}
    .hrd-tiles{display:grid;grid-template-columns:1fr 1fr;gap:10px}
    .hrd-tile{border:1px solid #d7dde3;border-radius:10px;background:#fff;padding:16px 8px;text-align:center;cursor:pointer;font-size:13px;font-weight:600;color:#0b2a4a}
    .hrd-tile:hover{background:#f5f8fc}
  </style>
  <div class="hrd-head"><div><h2>${ERPText.markupLabel("HR Dashboard")}</h2><div class="hrd-s">Overview of employee and HR activities</div></div><div class="hrd-date">${dateLabel}</div></div>
  ${kpis}
  <div class="hrd-row two">${overview}${alerts}</div>
  <div class="hrd-row three">${recentCard}${payCard}${quick}</div>
  ${history}`;
}
function saveLeave(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{requestLeave(f);ui.newOpen.leave=false;save();render();toast('Leave request saved');}catch(err){toast(err.message,true);}return false;}
function saveHRSettings(e){e.preventDefault();if(!erpModuleWrite('hr')||!erpModuleWrite('settings'))return toast('HR settings are read-only.',true);const f=Object.fromEntries(new FormData(e.target));
  S.settings={...S.settings,gosiCap:Number(f.gosiCap)||45000,annualLeaveDays:Number(f.annualLeaveDays)||21,hrApprover:String(f.hrApprover||'').trim()};
  save(); render(); toast('HR settings saved'); return false;}
function payrollFormValues(form){
  const f=Object.fromEntries(new FormData(form)), deductions={},overtime={},other={};
  for(const [key,value] of Object.entries(f)){
    if(key.startsWith('d_'))deductions[key.slice(2)]=value;
    if(key.startsWith('o_'))overtime[key.slice(2)]=value;
    if(key.startsWith('x_'))other[key.slice(2)]=value;
  }
  return {period:f.period,date:f.date,deductions,overtime,other};
}
function previewPayrollMonth(form){
  if(!form.elements.period.validity.valid)return;
  ui.payDraft=payrollFormValues(form);
  ui.pay=null;
  render();
}
function calcPayroll(e){
  e.preventDefault();
  ui.pay=ui.payDraft=payrollFormValues(e.target);
  render();
  return false;
}
function postPayroll(){
  if(!ui.pay) return;
  try{ atomicRun(()=>createPayroll({period:ui.pay.period,date:ui.pay.date,deductions:ui.pay.deductions,overtime:ui.pay.overtime,other:ui.pay.other}));
    ui.pay=null; ui.payDraft=null; ui.newOpen.payroll=false; save(); render(); toast('Payroll posted to the ledger'); }
  catch(err){ toast(err.message,true); }
}
function doPayroll(e,id){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  try{atomicRun(()=>payPayroll(id,f));save();render();toast('Payment recorded');}catch(err){toast(err.message,true);}return false;}

function leaveVisaInfo(empId,to){
  const e=S.employees.find(x=>x.id===empId); if(!e) return '';
  const warns=[];
  if(e.exitReentryExpiry&&to&&e.exitReentryExpiry<to) warns.push('exit/re-entry visa expires before the leave ends');
  if(e.iqamaExpiry&&to&&e.iqamaExpiry<to) warns.push('Iqama expires before the leave ends');
  return `<div class="box"><b>${esc(e.name)}</b> · Iqama expiry: ${e.iqamaExpiry||'—'} · Exit/re-entry expiry: ${e.exitReentryExpiry||'—'}
    ${warns.length?`<div style="color:#b42318;margin-top:6px"><b>Warning:</b> ${warns.join('; ')}.</div>`:''}</div>`;
}
function updateLeaveVisa(f){
  const el=document.getElementById('leaveVisa'); if(!el) return;
  el.innerHTML=f.elements.empId.value?leaveVisaInfo(f.elements.empId.value,f.elements.to.value):("<span class=\"muted\">"+ERPText.markupLabel("Select an employee to see the Iqama and visa dates.")+"</span>");
}
function leaveHtml(l){
  const e=S.employees.find(x=>x.id===l.empId)||{}, s=S.company, year=l.from.slice(0,4);
  const bal=r2((e.leaveDays||0)-leaveCommitted(e.id,year,['approved']));
  const visaWarn=(e.exitReentryExpiry&&e.exitReentryExpiry<l.to)||(e.iqamaExpiry&&e.iqamaExpiry<l.to)
    ?`<p style="color:#b42318"><b>Warning: a document expires before the leave ends. Check the Iqama and exit/re-entry visa before the employee travels.</b></p>`:'';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(l.no)}</title><style>
  @page{size:A4;margin:12mm} body{font-family:Arial,Tahoma,sans-serif;padding:0 6px;color:#111;font-size:13px}
  h1{font-size:18px;margin:8px 0 10px} .box{border:1px solid #bbb;border-radius:6px;padding:10px;margin-bottom:10px}
  h3{margin:14px 0 4px} table{width:100%;border-collapse:collapse} th,td{border:1px solid #bbb;padding:6px;text-align:left;vertical-align:top}
  th{background:#f2f4f6;width:34%} .lh{width:100%;display:block}
  .sig{display:flex;justify-content:space-between;margin-top:48px} .sig div{width:30%;border-top:1px solid #111;padding-top:4px;text-align:center}
  @media print{.noprint{display:none!important}}
  
/* Sumou 4.3 HR extensions */
.hr43-note{background:#f5f9fc;border:1px solid #dbe7ef;border-radius:8px;padding:10px 12px;margin:10px 0;color:#40515e}
.hr43-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:10px}
.hr43-kpi{border:1px solid var(--line);border-radius:10px;background:#fff;padding:12px}
.hr43-kpi b{display:block;font-size:20px;margin-top:4px}
.hr43-actions{display:flex;gap:7px;flex-wrap:wrap;align-items:center}
.hr43-status{font-size:11px;border-radius:20px;padding:3px 8px;background:#eef2f6}
.hr43-status.pending{background:#fff1d6;color:#875400}
.hr43-status.approved{background:#dcf3e5;color:#17613a}
.hr43-status.posted{background:#e4eefc;color:#1c5fa8}
@media(max-width:700px){.hr43-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}


.st-calendar-card{padding:18px;margin-bottom:16px}.st-cal-toolbar{display:flex;align-items:center;gap:10px;margin-bottom:14px}.st-cal-toolbar h3{margin:0;min-width:210px}.st-cal-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));border-top:1px solid var(--line,#dce2e8);border-left:1px solid var(--line,#dce2e8)}.st-cal-weekday{padding:9px;text-align:center;font-weight:700;background:#f4f7fa;border-right:1px solid #dce2e8}.st-cal-day{min-height:105px;padding:7px;border-right:1px solid #dce2e8;border-bottom:1px solid #dce2e8;overflow:hidden}.st-cal-day.muted-day{background:#fafbfc;color:#9aa3ad}.st-cal-day.today{background:#eef7ff;box-shadow:inset 0 0 0 2px #3994d6}.st-cal-num{font-weight:700;margin-bottom:5px}.st-cal-event{font-size:11px;line-height:1.3;padding:3px 5px;margin:3px 0;border-radius:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:#e9eef5;color:#26394c}.st-cal-event.receivable,.st-cal-tag.receivable{background:#e5f2ff;color:#145b91}.st-cal-event.payable,.st-cal-tag.payable{background:#fff0df;color:#92520b}.st-cal-event.leave,.st-cal-tag.leave{background:#e9f6e9;color:#286b35}.st-cal-event.event,.st-cal-tag.event{background:#f0eaff;color:#63419a}.st-cal-legend{display:flex;gap:16px;flex-wrap:wrap;padding-top:12px;font-size:12px}.st-cal-legend span:before{content:'●';margin-right:5px}.st-cal-legend .receivable{color:#145b91}.st-cal-legend .payable{color:#92520b}.st-cal-legend .leave{color:#286b35}.st-cal-legend .event{color:#63419a}.st-cal-bottom{display:grid;grid-template-columns:minmax(240px,1fr) minmax(0,2fr);gap:16px}.st-cal-bottom .card{padding:16px}.st-cal-bottom label{display:block;margin:10px 0 4px;font-weight:600}.st-cal-tag{display:inline-block;padding:3px 7px;border-radius:10px;font-size:11px;background:#edf0f4}@media(max-width:800px){.st-cal-day{min-height:75px;padding:4px}.st-cal-event{font-size:9px}.st-cal-bottom{grid-template-columns:1fr}}
</style></head><body>
  <div class="noprint" style="margin:8px 0"><button onclick="window.print()">${ERPText.markupLabel("Print")}</button></div>
  <img class="lh" src="${LETTERHEAD}" alt="${ERPText.markupLabel("Company letterhead")}">
  <h1>Leave Approval | إشعار اعتماد الإجازة</h1>
  <div class="box"><b>${esc(s.nameAr)}</b><br>${esc(s.nameEn)}</div>
  <div class="box">No. | الرقم: <b>${esc(l.no)}</b> · Approved on | تاريخ الاعتماد: ${esc(l.decidedOn||'—')}</div>
  <h3>Employee | الموظف</h3>
  <table>
   <tr><th>Name | الاسم</th><td>${esc(e.name||'')} ${e.nameAr?`<span dir="rtl">${esc(e.nameAr)}</span>`:''}</td></tr>
   <tr><th>Employee code | الرمز</th><td>${esc(e.no||'')}</td></tr>
   <tr><th>Identity no. | رقم الهوية</th><td>${esc(e.identityNo||'')}</td></tr>
   <tr><th>Designation | المسمى الوظيفي</th><td>${esc(e.jobTitle||'')}</td></tr>
   <tr><th>Nationality | الجنسية</th><td>${esc(e.nationality||'')}</td></tr>
  </table>
  <h3>Leave | الإجازة</h3>
  <table>
   <tr><th>Type | النوع</th><td>${LEAVE_TYPES[l.type]||l.type}</td></tr>
   <tr><th>From | من</th><td>${l.from}</td></tr>
   <tr><th>To | إلى</th><td>${l.to}</td></tr>
   <tr><th>Days | عدد الأيام</th><td>${l.days}</td></tr>
   <tr><th>Expected return | تاريخ العودة</th><td>${addDays(l.to,1)}</td></tr>
   <tr><th>Annual leave balance | رصيد الإجازة السنوية</th><td>${l.type==='annual'?`${bal} day(s) left for ${year} after this leave`:'Not counted against the annual balance'}</td></tr>
   ${l.note?`<tr><th>Note | ملاحظة</th><td>${esc(l.note)}</td></tr>`:''}
  </table>
  <h3>Documents | الوثائق</h3>
  <table>
   <tr><th>Iqama expiry | انتهاء الإقامة</th><td>${e.iqamaExpiry||'—'}</td></tr>
   <tr><th>Exit/re-entry visa issue | إصدار تأشيرة الخروج والعودة</th><td>${l.visaIssue||e.exitReentryIssue||'—'}</td></tr>
   <tr><th>Exit/re-entry visa expiry | انتهاء تأشيرة الخروج والعودة</th><td>${l.visaExpiry||e.exitReentryExpiry||'—'}</td></tr>
  </table>
  ${visaWarn}
  <div class="sig"><div>Employee | الموظف</div><div>HR | الموارد البشرية</div><div>${esc(l.decidedBy||'')}<br>Approved by | المعتمد</div></div>
  </body></html>`;
}
function printLeave(id,preview=false){
  const l=S.leaves.find(x=>x.id===id);
  if(!l||l.status!=='approved'){ toast('Only approved leave can be printed',true); return; }
  return dpOpen(leaveHtml(l),preview);
}
function setLeaveHist(id){ draft.leaveHist=id||''; render(); }
function vLeave(){
  const t=today(), open=showing('leave'), year=t.slice(0,4);
  const active=S.employees.filter(e=>e.status==='active');
  const empOpts=active.map(e=>`<option value="${e.id}">${esc(e.name)}</option>`).join('');
  const typeOpts=Object.entries(LEAVE_TYPES).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');
  const bal=active.map(e=>`<tr><td>${esc(e.name)}</td><td class="n">${e.leaveDays}</td><td class="n">${leaveCommitted(e.id,year,['approved'])}</td>
    <td class="n">${leaveCommitted(e.id,year,['requested'])}</td><td class="n"><b>${r2(e.leaveDays-leaveCommitted(e.id,year))}</b></td></tr>`).join('')
    ||("<tr><td colspan=\"5\" class=\"muted\">"+ERPText.markupLabel("No active employees")+"</td></tr>");
  const rows=S.leaves.slice().reverse().map(l=>`<tr><td>${l.no}</td><td>${esc(empName(l.empId))}</td><td>${esc(ERPText.text(LEAVE_TYPES[l.type]))}</td><td>${l.from}</td><td>${l.to}</td>
    <td class="n">${l.days}</td><td><span class="pill ${l.status==='approved'?'paid':l.status==='requested'?'open':'credited'}">${esc(ERPText.text(l.status))}</span></td>
    <td class="inline">${l.status==='requested'?`<button class="ghost" onclick="setLeaveNow('${l.id}','approved')">${ERPText.markupLabel("Approve")}</button> <button class="ghost" onclick="setLeaveNow('${l.id}','rejected')">${ERPText.markupLabel("Reject")}</button>`:''} ${l.status==='approved'?`${erpPreviewButton(`printLeave('${l.id}',true)`)}<button class="ghost" onclick="printLeave('${l.id}')">${ERPText.markupLabel("Print")}</button> <button class="ghost" onclick="openEmailDoc('leave','${l.id}')">${ERPText.markupLabel("Email")}</button>`:''}</td><td>${leaveVisaCell(l)}</td></tr>`).join('')
    ||'<tr><td colspan="9" class="muted">No leave requests yet</td></tr>';
  const form=open?`<div class="card"><h3>${ERPText.markupLabel("New leave request")}</h3>
    <form onsubmit="return saveLeave(event)" onchange="updateLeaveVisa(this)"><div class="grid">
      <label>${ERPText.markupLabel("Employee")}<select name="empId" required><option value="">${ERPText.markupLabel("Select…")}</option>${empOpts}</select></label>
      <label>${ERPText.markupLabel("Type")}<select name="type">${typeOpts}</select></label>
      <label>${ERPText.markupLabel("From")}<input type="date" name="from" value="${t}" required></label>
      <label>${ERPText.markupLabel("To")}<input type="date" name="to" value="${t}" required></label>
      <label>${ERPText.markupLabel("Note")}<input name="note"></label>
    </div>
    <div id="leaveVisa" style="margin-top:10px"><span class="muted">${ERPText.markupLabel("Select an employee to see the Iqama and visa dates.")}</span></div>
    <div class="actions"><button>${ERPText.markupLabel("Save request")}</button><button type="button" class="ghost" onclick="toggleNew('leave')">${ERPText.markupLabel("Discard")}</button></div></form></div>`:'';
  const he=draft.leaveHist?S.employees.find(x=>x.id===draft.leaveHist):null;
  const histOpts=S.employees.map(e=>`<option value="${e.id}" ${he&&he.id===e.id?'selected':''}>${esc(e.name)}${e.status==='active'?'':' (inactive)'}</option>`).join('');
  let histCard=`<div class="card"><h3>${ERPText.markupLabel("Leave history by employee")}</h3><form class="bar"><label>${ERPText.markupLabel("Employee")}<select onchange="setLeaveHist(this.value)"><option value="">${ERPText.markupLabel("Select…")}</option>${histOpts}</select></label></form></div>`;
  if(he){
    const hl=S.leaves.filter(l=>l.empId===he.id).slice().reverse();
    const hrows=hl.map(l=>`<tr><td>${l.no}</td><td>${esc(ERPText.text(LEAVE_TYPES[l.type]))}</td><td>${l.from}</td><td>${l.to}</td><td class="n">${l.days}</td><td>${esc(ERPText.text(l.status))}</td><td>${esc(l.decidedBy||'—')}</td><td>${l.decidedOn||'—'}</td><td class="inline">${l.status==='approved'?`${erpPreviewButton(`printLeave('${l.id}',true)`)}<button class="ghost" onclick="printLeave('${l.id}')">${ERPText.markupLabel("Print")}</button> <button class="ghost" onclick="openEmailDoc('leave','${l.id}')">${ERPText.markupLabel("Email")}</button>`:''}</td></tr>`).join('')
      ||'<tr><td colspan="9" class="muted">No leave on record</td></tr>';
    histCard+=`<div class="card"><h3>${ERPText.markupLabel("Leave history:")} ${esc(he.name)}</h3>
      <p class="muted">${ERPText.markupLabel("Annual leave")} ${year}: entitlement ${he.leaveDays}, approved ${leaveCommitted(he.id,year,['approved'])}, requested ${leaveCommitted(he.id,year,['requested'])}, left ${r2(he.leaveDays-leaveCommitted(he.id,year))}. Iqama expiry: ${he.iqamaExpiry||'—'} · Exit/re-entry expiry: ${he.exitReentryExpiry||'—'}</p>
      <table class="data"><tr><th>${ERPText.markupLabel("No.")}</th><th>${ERPText.markupLabel("Type")}</th><th>${ERPText.markupLabel("From")}</th><th>${ERPText.markupLabel("To")}</th><th class="n">${ERPText.markupLabel("Days")}</th><th>${ERPText.markupLabel("Status")}</th><th>${ERPText.markupLabel("Decided by")}</th><th>${ERPText.markupLabel("Decided on")}</th><th>${ERPText.markupLabel("Print")}</th></tr>${hrows}</table></div>`;
  }
  return `${pageHead('Leave requests','leave')}${form}
  <div class="card"><h3>Annual leave, ${year}</h3>${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("Employee")}</th><th class="n">${ERPText.markupLabel("Entitlement")}</th><th class="n">${ERPText.markupLabel("Taken")}</th><th class="n">${ERPText.markupLabel("Requested")}</th><th class="n">${ERPText.markupLabel("Left")}</th></tr>${bal}</table></div>
  <div class="card">${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("No.")}</th><th>${ERPText.markupLabel("Employee")}</th><th>${ERPText.markupLabel("Type")}</th><th>${ERPText.markupLabel("From")}</th><th>${ERPText.markupLabel("To")}</th><th class="n">${ERPText.markupLabel("Days")}</th><th>${ERPText.markupLabel("Status")}</th><th>${ERPText.markupLabel("Actions")}</th><th>${ERPText.markupLabel("Exit/re-entry visa")}</th></tr>${rows}</table></div>
  ${histCard}`;
}
function vPayroll(){
  const t=today(), open=showing('payroll');
  const pay=ui.pay||ui.payDraft||{period:t.slice(0,7),date:t,deductions:{},overtime:{},other:{}};
  const active=payrollEmployees(pay.period);
  const paymentAccounts=payrollPaymentAccounts().map(j=>`<option value="${esc(j.account)}">${esc(j.name)} · ${esc(j.account)}</option>`).join('');
  const form=open?`<div class="card"><h3>${ERPText.markupLabel("New payroll run")}</h3>
    <form onsubmit="return calcPayroll(event)">
      <div class="grid">
        <label>${ERPText.markupLabel("Payroll month")}<input type="month" name="period" value="${pay.period}" onchange="previewPayrollMonth(this.form)" required></label>
        <label>${ERPText.markupLabel("Posting date")}<input type="date" name="date" value="${pay.date}" required></label>
      </div>
      <h3>${ERPText.markupLabel("Monthly adjustments (SAR)")}</h3>
      <p class="muted">Overtime adds to pay. Absence and other deductions (loans, penalties) reduce it. GOSI is worked out automatically.</p>
      <table><tr><th>${ERPText.markupLabel("Employee")}</th><th class="n">${ERPText.markupLabel("Monthly pay")}</th><th class="n">${ERPText.markupLabel("Overtime")}</th><th class="n">${ERPText.markupLabel("Absence deduction")}</th><th class="n">${ERPText.markupLabel("Other deduction")}</th></tr>
        ${active.map(e=>`<tr><td>${esc(e.name)}</td><td class="n">${fmt(empMonthly(payrollWages(e,pay.period)))}</td>
          <td class="n"><input type="number" name="o_${e.id}" step="0.01" min="0" value="${(pay.overtime||{})[e.id]||''}" style="width:110px"></td>
          <td class="n"><input type="number" name="d_${e.id}" step="0.01" min="0" value="${pay.deductions[e.id]||''}" style="width:110px"></td>
          <td class="n"><input type="number" name="x_${e.id}" step="0.01" min="0" value="${(pay.other||{})[e.id]||''}" style="width:110px"></td></tr>`).join('')||("<tr><td colspan=\"5\" class=\"muted\">"+ERPText.markupLabel("No active employees")+"</td></tr>")}
      </table>
      <div class="actions"><button>${ERPText.markupLabel("Calculate")}</button><button type="button" class="ghost" onclick="toggleNew('payroll')">${ERPText.markupLabel("Discard")}</button></div>
    </form>
    ${ui.pay?`<h3>${ERPText.markupLabel("Preview")}</h3>${payPreview(ui.pay)}`:''}</div>`:'';
  const runs=S.payrolls.slice().reverse().map(p=>`<tr><td>${p.id}</td><td>${p.period}</td><td>${p.date}</td><td class="n">${fmt(p.grossTotal)}</td><td class="n">${fmt(p.netTotal)}</td>
    <td class="n">${fmt(r2(p.gosiEmpTotal+p.gosiErTotal))}</td><td class="n">${fmt(p.netPaid)} / ${fmt(p.gosiPaid)}</td>
    <td class="inline"><button class="ghost" onclick="exportPayroll('${p.id}')">${ERPText.markupLabel("Excel")}</button></td>
    <td class="inline"><form onsubmit="return doPayroll(event,'${p.id}')"><select name="kind"><option value="net">Net salaries</option><option value="gosi">${ERPText.markupLabel("GOSI")}</option></select>
      <input name="amount" type="number" step="0.01" min="0" placeholder="${ERPText.markupLabel("Amount")}" required><input name="date" type="date" value="${t}" required>
      <select name="account" required>${paymentAccounts}</select><button>${ERPText.markupLabel("Pay")}</button></form></td></tr>`).join('')
    ||'<tr><td colspan="9" class="muted">No payroll runs yet</td></tr>';
  return `${pageHead('Payroll','payroll')}${form}
  <div class="card"><h3>${ERPText.markupLabel("Payroll runs")}</h3><p class="muted">Each run posts one journal entry. Net pay and GOSI are paid separately, and payments can be partial.</p>
    ${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("Run")}</th><th>${ERPText.markupLabel("Month")}</th><th>${ERPText.markupLabel("Posted")}</th><th class="n">${ERPText.markupLabel("Gross")}</th><th class="n">${ERPText.markupLabel("Net pay")}</th><th class="n">${ERPText.markupLabel("GOSI")}</th><th class="n">${ERPText.markupLabel("Paid (net / GOSI)")}</th><th>${ERPText.markupLabel("Excel")}</th><th>${ERPText.markupLabel("Record payment")}</th></tr>${runs}</table></div>`;
}
function payPreview(pay){
  try{
    const lines=payrollLines(pay.deductions,{overtime:pay.overtime,other:pay.other},pay.period), tot=k=>r2(lines.reduce((s,l)=>s+l[k],0));
    return `<table><tr><th>${ERPText.markupLabel("Employee")}</th><th class="n">${ERPText.markupLabel("Basic")}</th><th class="n">${ERPText.markupLabel("Allowances")}</th><th class="n">${ERPText.markupLabel("Overtime")}</th><th class="n">${ERPText.markupLabel("Absence")}</th><th class="n">${ERPText.markupLabel("Other ded.")}</th><th class="n">${ERPText.markupLabel("Gross")}</th><th class="n">${ERPText.markupLabel("GOSI employee")}</th><th class="n">${ERPText.markupLabel("GOSI employer")}</th><th class="n">${ERPText.markupLabel("Net pay")}</th></tr>
      ${lines.map(l=>`<tr><td>${esc(l.name)}</td><td class="n">${fmt(l.basic)}</td><td class="n">${fmt(r2(l.housing+l.transport+l.other))}</td><td class="n">${fmt(l.overtime)}</td><td class="n">${fmt(l.absence)}</td><td class="n">${fmt(l.otherDed)}</td><td class="n">${fmt(l.gross)}</td><td class="n">${fmt(l.gosiEmp)}<small style="display:block">${esc(l.gosiSource)}</small></td><td class="n">${fmt(l.gosiEr)}</td><td class="n">${fmt(l.net)}</td></tr>`).join('')}
      <tr class="tot"><td colspan="6">Totals</td><td class="n">${fmt(tot('gross'))}</td><td class="n">${fmt(tot('gosiEmp'))}</td><td class="n">${fmt(tot('gosiEr'))}</td><td class="n">${fmt(tot('net'))}</td></tr></table>
      <div class="actions"><button type="button" onclick="postPayroll()">${ERPText.markupLabel("Post payroll")} ${esc(pay.period)} to ledger</button></div>`;
  }catch(err){ return `<p class="bad">${esc(err.message)}</p>`; }
}

/* ---------- HR: employee delete, documents and reports ---------- */
function empDeletable(e){ return !S.leaves.some(l=>l.empId===e.id)&&!S.payrolls.some(p=>p.lines.some(l=>l.empId===e.id)); }
function deleteEmployeeNow(id){
  const e=S.employees.find(x=>x.id===id); if(!e) return;
  if(!empDeletable(e)) return toast(`${e.name} has leave or payroll records. End employment instead to keep the history.`,true);
  if(!confirm(`Delete ${e.name} (${e.no}) and their documents? This cannot be undone.`)) return;
  S.employees=S.employees.filter(x=>x.id!==id); S.employeeDocs=(S.employeeDocs||[]).filter(d=>d.empId!==id);
  S.hrNotices=(S.hrNotices||[]).filter(n=>n.empId!==id);
  save(); render(); toast('Employee deleted');
}
const DOC_TYPES=['Iqama','Passport','National ID','Employment contract','Medical certificate','Exit/re-entry visa','Other'];
const DOC_MIME={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'};
const DOC_MAX=2*1024*1024;
function docSignatureOk(b,mime){
  if(mime==='application/pdf') return b[0]===0x25&&b[1]===0x50&&b[2]===0x44&&b[3]===0x46;
  if(mime==='image/png') return b[0]===0x89&&b[1]===0x50&&b[2]===0x4E&&b[3]===0x47;
  if(mime==='image/jpeg') return b[0]===0xFF&&b[1]===0xD8&&b[2]===0xFF;
  return false;
}
function docBlob(doc){
  const bin=atob(doc.data), u8=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++) u8[i]=bin.charCodeAt(i);
  return new Blob([u8],{type:doc.mime});
}
async function saveEmpDoc(ev){
  ev.preventDefault();
  const f=ev.target, fd=Object.fromEntries(new FormData(f)), file=f.elements.file.files[0];
  try{
    const e=S.employees.find(x=>x.id===fd.empId); if(!e) throw new Error('Choose an employee');
    if(!DOC_TYPES.includes(fd.docType)) throw new Error('Choose the document type');
    if(!file) throw new Error('Choose a PDF, JPG or PNG file');
    if(!DOC_MIME[file.type]) throw new Error('Only PDF, JPG and PNG files can be uploaded');
    if(file.size>DOC_MAX) throw new Error('File is larger than 2 MB. Scan it at a lower resolution.');
    const buf=new Uint8Array(await file.arrayBuffer());
    if(!docSignatureOk(buf,file.type)) throw new Error('The file content does not match its type');
    let bin=''; for(let i=0;i<buf.length;i+=8192) bin+=String.fromCharCode.apply(null,buf.subarray(i,i+8192));
    S.employeeDocs=S.employeeDocs||[];
    S.employeeDocs.push({id:uid('doc'),empId:e.id,docType:fd.docType,name:file.name,mime:file.type,size:file.size,
      expiry:validDate(fd.expiry||'')?fd.expiry:'',note:String(fd.note||'').trim(),uploadedOn:today(),data:btoa(bin)});
    save(); render(); toast('Document uploaded');
  }catch(err){ toast(err.message,true); }
  return false;
}
function previewEmpDoc(id){
  const d=(S.employeeDocs||[]).find(x=>x.id===id); if(!d) return;
  const w=window.open(URL.createObjectURL(docBlob(d)),'_blank'); if(!w) toast('Pop-up blocked – allow pop-ups to preview',true);
}
function downloadEmpDoc(id){
  const d=(S.employeeDocs||[]).find(x=>x.id===id); if(!d) return;
  saveFile(d.name,docBlob(d));
}
function deleteEmpDoc(id){
  if(!confirm('Delete this document? Only delete uploads made in error.')) return;
  S.employeeDocs=(S.employeeDocs||[]).filter(d=>d.id!==id); save(); render(); toast('Document deleted');
}
function setDocEmp(id){ draft.docEmp=id||''; render(); }
function vEmpDocs(){
  const open=showing('edocs'), emp=draft.docEmp?S.employees.find(x=>x.id===draft.docEmp):null;
  const empOpts=S.employees.map(e=>`<option value="${e.id}" ${emp&&emp.id===e.id?'selected':''}>${esc(e.name)}${e.status==='active'?'':' (inactive)'}</option>`).join('');
  const form=open?`<div class="card"><h3>${ERPText.markupLabel("Upload employee document")}</h3>
    <p class="muted">PDF, JPG or PNG, up to 2 MB each. Uploads are kept as history.</p>
    <form onsubmit="return saveEmpDoc(event)"><div class="grid">
      <label>${ERPText.markupLabel("Employee")}<select name="empId" required><option value="">${ERPText.markupLabel("Select…")}</option>${empOpts}</select></label>
      <label>${ERPText.markupLabel("Document type")}<select name="docType" required>${DOC_TYPES.map(x=>`<option>${x}</option>`).join('')}</select></label>
      <label>${ERPText.markupLabel("Expiry date (optional)")}<input type="date" name="expiry"></label>
      <label>${ERPText.markupLabel("File")}<input type="file" name="file" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" required></label>
      <label>${ERPText.markupLabel("Note")}<input name="note"></label>
    </div>
    <div class="actions"><button>${ERPText.markupLabel("Upload")}</button><button type="button" class="ghost" onclick="toggleNew('edocs')">${ERPText.markupLabel("Discard")}</button></div></form></div>`:'';
  const docs=(S.employeeDocs||[]).filter(d=>!emp||d.empId===emp.id).slice().reverse();
  const rows=docs.map(d=>{const e=S.employees.find(x=>x.id===d.empId)||{};
    return `<tr><td>${esc(e.name||'')}</td><td>${esc(d.docType)}</td><td>${esc(d.name)}<div class="muted" style="font-size:12px">${(DOC_MIME[d.mime]||'').toUpperCase()} · ${Math.round(d.size/1024)} KB</div></td>
      <td>${d.expiry||'—'}</td><td>${d.uploadedOn}</td><td>${esc(d.note||'')}</td>
      <td class="inline"><button class="ghost" onclick="previewEmpDoc('${d.id}')">${ERPText.markupLabel("Preview")}</button> <button class="ghost" onclick="downloadEmpDoc('${d.id}')">${ERPText.markupLabel("Download")}</button> <button class="ghost" onclick="deleteEmpDoc('${d.id}')">${ERPText.markupLabel("Delete")}</button></td></tr>`;}).join('')
    ||'<tr><td colspan="7" class="muted">No documents uploaded yet</td></tr>';
  const used=Math.round(JSON.stringify(S.employeeDocs||[]).length/1024);
  return `${pageHead('Employee Documents','edocs')}${form}
  <div class="card"><h3>${ERPText.markupLabel("Documents")}</h3><form class="bar"><label>${ERPText.markupLabel("Employee")}<select onchange="setDocEmp(this.value)"><option value="">All employees</option>${empOpts}</select></label>
    <span class="muted">Stored in this browser: about ${used} KB used</span></form>
    ${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("Employee")}</th><th>${ERPText.markupLabel("Type")}</th><th>${ERPText.markupLabel("File")}</th><th>${ERPText.markupLabel("Expiry")}</th><th>${ERPText.markupLabel("Uploaded")}</th><th>${ERPText.markupLabel("Note")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${rows}</table></div>`;
}
function hrReport(kind){
  const t=today(), year=t.slice(0,4), act=S.employees.filter(e=>e.status==='active');
  if(kind==='master') return {title:'Employee master',note:'',nums:[],
    H:['Employee code','Name (English)','Name (Arabic)','ID type','Identity number','Nationality','Designation','Joining date','Iqama expiry','Exit/re-entry expiry','Mobile','Email','Status'],
    rows:S.employees.map(e=>[e.no,e.name,e.nameAr||'',ID_TYPES[e.identityType]||'',e.identityNo||'',e.nationality||'',e.jobTitle||'',e.hireDate,e.iqamaExpiry||'',e.exitReentryExpiry||'',e.mobile||'',e.email||'',e.status==='active'?'Active':'Inactive'])};
  if(kind==='salary') return {title:'Employee salary',note:'',nums:[3,4,5,6,7],
    H:['Employee code','Name (English)','Name (Arabic)','Basic salary','Housing','Transportation','Other allowances','Total salary','In effect since','Next revision'],
    rows:act.map(employeeWithCurrentSalary).map(e=>{const log=salaryHistoryRows(e);
      const since=log.filter(x=>x.effective<=t).reduce((m,x)=>x.effective>m?x.effective:m,'')||e.hireDate;
      const next=log.filter(x=>x.effective>t).map(x=>x.effective).sort()[0]||'';
      return [e.no,e.name,e.nameAr||'',e.basic,e.housing||0,e.transport||0,e.other||0,empMonthly(e),since,next];})};
  if(kind==='leavebal') return {title:`Leave balance ${year}`,note:'',nums:[2,3,4,5],
    H:['Employee code','Name (English)','Entitlement','Approved','Requested','Left'],
    rows:act.map(e=>[e.no,e.name,e.leaveDays,leaveCommitted(e.id,year,['approved']),leaveCommitted(e.id,year,['requested']),r2(e.leaveDays-leaveCommitted(e.id,year))])};
  if(kind==='leavehist') return {title:'Leave history',note:'',nums:[6],
    H:['Leave no.','Employee code','Employee name','Type','From','To','Days','Status','Decided by','Decided on'],
    rows:S.leaves.map(l=>{const e=S.employees.find(x=>x.id===l.empId)||{}; return [l.no,e.no||'',e.name||'',LEAVE_TYPES[l.type]||l.type,l.from,l.to,l.days,l.status,l.decidedBy||'',l.decidedOn||''];})};
  if(kind==='iqama') return {title:'Iqama and visa expiry',note:'',nums:[4,6],
    H:['Employee code','Name (English)','Identity number','Iqama expiry','Days left (Iqama)','Exit/re-entry expiry','Days left (exit/re-entry)','Employee status'],
    rows:S.employees.filter(e=>e.iqamaExpiry||e.exitReentryExpiry).sort((a,b)=>(a.iqamaExpiry||'9999').localeCompare(b.iqamaExpiry||'9999'))
      .map(e=>[e.no,e.name,e.identityNo||'',e.iqamaExpiry||'',e.iqamaExpiry?daysBetween(t,e.iqamaExpiry):'',e.exitReentryExpiry||'',e.exitReentryExpiry?daysBetween(t,e.exitReentryExpiry):'',e.status==='active'?'Active':'Inactive'])};
  if(kind==='payroll'){ const pr=S.payrolls[S.payrolls.length-1];
    return {title:'Monthly payroll',note:pr?`Latest run: ${pr.period}`:'No payroll run yet',nums:[2,3,4,5,6],
      H:['Employee code','Name (English)','Basic','Allowances','Overtime','Deductions','Net salary'],
      rows:(pr?pr.lines:[]).map(l=>[(S.employees.find(x=>x.id===l.empId)||{}).no||'',l.name,l.basic,r2((l.housing||0)+(l.transport||0)+(l.other||0)),l.overtime||0,r2((l.absence||0)+(l.otherDed||0)+(l.gosiEmp||0)),l.net])};
  }
  throw new Error('Unknown report');
}
function setHrRep(k){ draft.hrRep=k; render(); }
function exportHrReport(k){
  try{ const r=hrReport(k); xlsDownload(`${k}-report-${today()}.xlsx`,r.title.slice(0,31),r.H,r.rows,r.nums); }catch(err){ toast(err.message,true); }
}
function vHRReports(){
  const k=draft.hrRep||'master', r=hrReport(k);
  const kinds=[['master','Employee master'],['salary','Employee salary'],['leavebal','Leave balance'],['leavehist','Leave history'],['iqama','Iqama expiry'],['payroll','Monthly payroll']];
  return `<div class="pagehead"><h2>${ERPText.markupLabel("HR Reports")}</h2><button class="ghost" onclick="exportHrReport('${k}')">${ERPText.markupLabel("Export Excel")}</button></div>
  <div class="card"><form class="bar"><label>${ERPText.markupLabel("Report")}<select onchange="setHrRep(this.value)">${kinds.map(([v,l])=>`<option value="${v}" ${v===k?'selected':''}>${l}</option>`).join('')}</select></label>${r.note?`<span class="muted">${esc(r.note)}</span>`:''}</form>
  ${searchBox()}<table class="data"><tr>${r.H.map((h,i)=>`<th${r.nums.includes(i)?' class="n"':''}>${esc(h)}</th>`).join('')}</tr>
  ${r.rows.map(row=>`<tr>${row.map((v,i)=>`<td${r.nums.includes(i)?' class="n"':''}>${esc(v)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${r.H.length}" class="muted">No rows</td></tr>`}</table></div>`;
}

