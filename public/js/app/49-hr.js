'use strict';
/* HR in the same design as Sales and Purchase (owner's request, 23 Dec 2026).
   - A grouped HR menu: Dashboard, Employees ▾ (employee master, salaries, documents, attendance), Leave, Payroll ▾
     (payroll runs, salary receipts, advances and loans, GOSI settings, end of service), Expenses, Approvals, Reports.
   - An analytical HR dashboard on live data: headcount, joiners and leavers this month, Saudization (the Saudi share of
     active staff, the Nitaqat indicator), by department and by nationality; on leave, pending leave and expiring
     documents; quick access to every HR section with counts, the existing alerts and quick actions.
   - The employee window (shared record view, 48-workspace-records.js) gains Payroll, Attendance and Expense claims tabs.
   Nothing here changes payroll, leave or GOSI rules. */
const hrT=(en,ar)=>ERPText.language==='ar'?ar:en;
const HR_EMP=[['emp','Employee Master','سجل الموظفين','👤'],['sal','Salary Management','إدارة الرواتب','💵'],['edocs','Employee Documents','مستندات الموظفين','📁'],['attendance','Attendance','الحضور والإضافي','🕘']];
const HR_PAY=[['payroll','Payroll','مسيرات الرواتب','💰'],['salaryslips','Salary receipts','إيصالات الرواتب','🧾'],['hrloans','Advances & loans','السلف والقروض','💳'],['hrgosi','GOSI settings','إعدادات التأمينات','🛡'],['hreos','EOS settlements','مكافأة نهاية الخدمة','📤']];
const hrActive=()=>(S.employees||[]).filter(e=>e.status==='active');
function hrCount(v){
  const t=today(),m=t.slice(0,7);
  switch(v){
    case 'emp':return hrActive().length;
    case 'sal':return hrActive().length;
    case 'edocs':return (S.employeeDocs||[]).length;
    case 'attendance':return (S.attendance||[]).filter(a=>String(a.date||'').startsWith(m)).length;
    case 'leave':return (S.leaves||[]).filter(l=>l.status==='requested').length;
    case 'payroll':return (S.payrolls||[]).length;
    case 'salaryslips':return (S.salarySlips||[]).length||'';
    case 'hrloans':return (S.employeeLoans||[]).filter(l=>l.status==='active'||(Number(l.balance)||0)>0).length;
    case 'hrgosi':return (S.gosiRules||[]).length;
    case 'hreos':return (S.eosSettlements||[]).length;
    case 'hrexp':return (S.employeeExpenses||[]).filter(x=>x.status==='submitted').length;
    default:return '';
  }
}
/* ---- grouped menu ---- */
function hrDropdown(title,icon,intro,items){
  const list=items.filter(([v])=>canView(v));if(!list.length)return '';
  const on=list.some(([v])=>v===view);
  const panel=list.map(([v,en,ar,ic])=>{const n=hrCount(v);return `<button class="acc-menu-item ${v===view?'acc-current':''}" onclick="go('${v}','hr')"><span class="acc-item-icon">${ic}</span><span>${esc(hrT(en,ar))}</span>${n!==''?`<em class="so-dd-n">${n}</em>`:''}<span class="acc-item-chevron">›</span></button>`;}).join('');
  return `<div class="dd acc-dd so-orders-dd"><button class="ddtop acc-nav-button${on?' on':''}" type="button" aria-haspopup="true" aria-expanded="false"><span>${icon} ${esc(title)}</span><svg class="acc-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button><div class="ddpanel acc-menu-panel"><div class="acc-menu-intro"><span class="acc-menu-icon">${icon}</span><div><b>${esc(title)}</b><small>${esc(intro)}</small></div></div><div class="acc-menu-grid"><section class="acc-menu-section">${panel}</section></div></div></div>`;
}
if(typeof navHtmlCore==='function'){
  const hrNavBase=navHtmlCore;
  navHtmlCore=function(){
    const app=appOfView(view);
    if(app!=='hr')return hrNavBase();
    ui.app=app;
    const btn=(v,en,ar)=>canView(v)?`<button class="${v===view?'on':''}" onclick="go('${v}','hr')">${esc(hrT(en,ar))}</button>`:'';
    return `<span class="appname">${esc(ERPText.text(APPS.hr?.name||'HR'))}</span><div class="menu">${btn('hrdash','Dashboard','لوحة المعلومات')}
      ${hrDropdown(hrT('Employees','الموظفون'),'👥',hrT('Employee master, salaries, documents and attendance','سجل الموظفين والرواتب والمستندات والحضور'),HR_EMP)}
      ${btn('leave','Leave','الإجازات')}
      ${hrDropdown(hrT('Payroll','الرواتب'),'💰',hrT('Payroll runs, salary receipts, advances, GOSI and end of service','مسيرات الرواتب والإيصالات والسلف والتأمينات ونهاية الخدمة'),HR_PAY)}
      ${btn('hrexp','Employee Expenses','مصروفات الموظفين')}${btn('apflow','Approvals','الاعتمادات')}${btn('hrrep','Reports','التقارير')}</div>`;
  };
}
/* ---- analytical HR dashboard ---- */
function hrMonthMoves(){
  const m=today().slice(0,7),emps=S.employees||[];
  return {joiners:emps.filter(e=>String(e.hireDate||'').startsWith(m)),leavers:emps.filter(e=>String(e.leftDate||e.lastWorkingDay||'').startsWith(m))};
}
function hrGroupBars(list,keyOf,labelOf){
  const g=new Map();for(const e of list){const k=keyOf(e)||'';const x=g.get(k)||{label:labelOf(k),n:0,saudi:0};x.n++;if(isSaudi(e.nationality))x.saudi++;g.set(k,x);}
  return [...g.values()].sort((a,b)=>b.n-a.n);
}
function vHrDashboard(){
  const t=today(),emps=S.employees||[],active=hrActive(),inactive=emps.length-active.length,{joiners,leavers}=hrMonthMoves();
  const saudi=active.filter(e=>isSaudi(e.nationality)).length,sPct=active.length?Math.round(saudi/active.length*1000)/10:0;
  const onLeave=(S.leaves||[]).filter(l=>l.status==='approved'&&l.from<=t&&l.to>=t),pending=(S.leaves||[]).filter(l=>l.status==='requested');
  const due=(typeof hrDue==='function'?hrDue():[]).sort((a,b)=>a.days-b.days),expired=due.filter(x=>x.days<0);
  const write=erpModuleWrite('hr');
  const cards=[
    dbCard({label:hrT('Active employees','الموظفون النشطون'),value:`<bdi>${active.length}</bdi>`,sub:hrT(`${emps.length} on file · ${inactive} inactive`,`${emps.length} في السجل · ${inactive} غير نشط`),to:"go('emp','hr')",test:'active'}),
    dbCard({label:hrT('Joiners this month','المنضمون هذا الشهر'),value:`<bdi>${joiners.length}</bdi>`,sub:joiners.slice(0,3).map(e=>esc(e.name)).join(', ')||hrT('None','لا يوجد'),tone:'good',to:"go('emp','hr')",test:'joiners'}),
    dbCard({label:hrT('Leavers this month','المغادرون هذا الشهر'),value:`<bdi>${leavers.length}</bdi>`,sub:leavers.slice(0,3).map(e=>esc(e.name)).join(', ')||hrT('None','لا يوجد'),tone:leavers.length?'warn':'',to:"go('emp','hr')",test:'leavers'}),
    dbCard({label:hrT('Saudization','نسبة السعودة'),value:`<bdi>${sPct}%</bdi>`,extra:dbRing(saudi,active.length),sub:hrT(`${saudi} Saudi of ${active.length} active (Nitaqat indicator)`,`${saudi} سعودي من ${active.length} نشط (مؤشر نطاقات)`),tone:'good',test:'saudization'}),
    dbCard({label:hrT('On leave today','في إجازة اليوم'),value:`<bdi>${onLeave.length}</bdi>`,sub:hrT(`${pending.length} requests waiting`,`${pending.length} طلبات بانتظار القرار`),tone:pending.length?'warn':'',to:"go('leave','hr')",test:'leave'}),
    dbCard({label:hrT('Iqama & visa alerts','تنبيهات الإقامة والتأشيرة'),value:`<bdi>${due.length}</bdi>`,sub:expired.length?hrT(`${expired.length} already expired`,`${expired.length} منتهية`):hrT('Expiring soon','تنتهي قريباً'),tone:due.length?'bad':'',to:"document.getElementById('hr-alerts')?.scrollIntoView({behavior:'smooth'})",test:'alerts'})];
  const dept=hrGroupBars(active,e=>String(e.department||'').trim(),k=>k||hrT('No department','بدون قسم')),dMax=Math.max(1,...dept.map(x=>x.n));
  const nat=hrGroupBars(active,e=>isSaudi(e.nationality)?'Saudi':String(e.nationality||'').trim(),k=>k==='Saudi'?hrT('Saudi','سعودي'):k||hrT('Not set','غير محدد')),nMax=Math.max(1,...nat.map(x=>x.n));
  const quick=[['emp','👤',hrT('Employees','الموظفون')],['sal','💵',hrT('Salaries','الرواتب')],['leave','🏖',hrT('Leave requests','طلبات الإجازة')],['attendance','🕘',hrT('Attendance','الحضور')],['payroll','💰',hrT('Payroll runs','مسيرات الرواتب')],['salaryslips','🧾',hrT('Salary receipts','إيصالات الرواتب')],['hrloans','💳',hrT('Advances & loans','السلف والقروض')],['hrgosi','🛡',hrT('GOSI settings','إعدادات التأمينات')],['hreos','📤',hrT('End of service','نهاية الخدمة')],['edocs','📁',hrT('Documents','المستندات')],['hrexp','🧮',hrT('Expense claims','مطالبات المصروفات')],['apflow','✔',hrT('Approvals','الاعتمادات')],['hrrep','📊',hrT('HR reports','تقارير الموارد البشرية')]].filter(x=>canView(x[0]));
  const alertRows=due.map(x=>`<tr><td>${esc(x.e.name)}</td><td><bdi>${esc(x.e.identityNo||'')}</bdi></td><td>${esc(ERPText.text(x.label))}</td><td><bdi>${esc(x.expiry)}</bdi></td><td><span class="so-pill so-bad">● ${x.days<0?esc(hrT(`Expired ${-x.days} day(s) ago`,`منتهية منذ ${-x.days} يوم`)):esc(hrT(`${x.days} days`,`${x.days} يوم`))}</span></td></tr>`).join('')||`<tr><td colspan="5" class="muted">${esc(hrT('No Iqama or exit/re-entry expiries coming up.','لا توجد إقامات أو تأشيرات خروج وعودة قريبة الانتهاء.'))}</td></tr>`;
  const recent=(S.leaves||[]).slice(-6).reverse().map(l=>`<tr class="so-row" tabindex="0" onclick="go('leave','hr');avOpen('leave','${esc(l.id)}')" onkeydown="if(event.key==='Enter')this.click()"><td>${esc(empName(l.empId))}</td><td>${esc(ERPText.text(LEAVE_TYPES[l.type]||l.type))}</td><td><bdi>${esc(l.from)} → ${esc(l.to)}</bdi></td><td><span class="so-pill so-${l.status==='approved'?'ok':l.status==='requested'?'warn':'grey'}">● ${esc(ERPText.text(l.status))}</span></td></tr>`).join('')||`<tr><td colspan="4" class="muted">${esc(hrT('No leave applications yet.','لا توجد طلبات إجازة بعد.'))}</td></tr>`;
  const run=(S.payrolls||[]).find(p=>p.period===t.slice(0,7));
  return `<div class="db hr-db"><div class="db-head"><div><h2>${esc(hrT('HR Dashboard','لوحة الموارد البشرية'))}</h2><p class="muted">${esc(hrT('Live headcount, Saudization and HR work across every section.','العدد الحي للموظفين ونسبة السعودة وأعمال الموارد البشرية في كل الأقسام.'))}</p></div>
    <div class="db-actions">${write?`<button type="button" onclick="quickNew('emp','emp')">${esc(ERPText.text('Add Employee'))}</button><button type="button" class="ghost" onclick="quickNew('leave','leave')">${esc(ERPText.text('New Leave Application'))}</button><button type="button" class="ghost" onclick="quickNew('payroll','payroll')">${esc(ERPText.text('Generate Payroll'))}</button>`:''}</div></div>
    <div class="db-cards">${cards.join('')}</div>
    <div class="card db-quick"><div class="db-sh"><h3>${esc(hrT('Quick access','الوصول السريع'))}</h3><span class="muted">${esc(hrT('Every HR section, with live counts','كل أقسام الموارد البشرية مع أعدادها الحية'))}</span></div>
      <div class="db-quick-grid">${quick.map(([v,ic,l])=>{const n=hrCount(v);return `<button type="button" class="db-q" data-hr-quick="${v}" onclick="go('${v}','${v==='apflow'?'approvals':'hr'}')"><span class="db-qi">${ic}</span><span>${esc(l)}</span>${n!==''?`<em>${n}</em>`:''}</button>`;}).join('')}</div></div>
    <div class="db-grid">
      <div class="card"><div class="db-sh"><h3>${esc(hrT('Headcount by department','العدد حسب القسم'))}</h3><span class="muted">${esc(hrT('Active staff · Saudi share','الموظفون النشطون · نسبة السعوديين'))}</span></div>
        ${dept.length?dept.map(x=>dbBar(esc(x.label),x.n,dMax,`${x.n} · ${Math.round(x.saudi/x.n*100)}% ${esc(hrT('Saudi','سعودي'))}`)).join(''):`<p class="muted">${esc(hrT('No active employees.','لا يوجد موظفون نشطون.'))}</p>`}</div>
      <div class="card"><div class="db-sh"><h3>${esc(hrT('Headcount by nationality','العدد حسب الجنسية'))}</h3><span class="muted">${esc(hrT('Saudization','السعودة'))} ${sPct}%</span></div>
        ${nat.length?nat.map(x=>dbBar(esc(x.label),x.n,nMax,`${x.n} · ${active.length?Math.round(x.n/active.length*100):0}%`,'',x.label===hrT('Saudi','سعودي')?'#18794e':'')).join(''):`<p class="muted">${esc(hrT('No active employees.','لا يوجد موظفون نشطون.'))}</p>`}</div>
    </div>
    <div class="db-grid">
      <div class="card" id="hr-alerts"><div class="db-sh"><h3>${esc(hrT('Iqama & visa expiry alerts','تنبيهات انتهاء الإقامة والتأشيرة'))}</h3></div>
        <table class="od-table"><thead><tr><th>${esc(hrT('Employee','الموظف'))}</th><th>${esc(hrT('Identity no.','رقم الهوية'))}</th><th>${esc(hrT('Document','المستند'))}</th><th>${esc(hrT('Expiry','الانتهاء'))}</th><th>${esc(hrT('Days left','الأيام المتبقية'))}</th></tr></thead><tbody>${alertRows}</tbody></table></div>
      <div class="card"><div class="db-sh"><h3>${esc(hrT('Recent leave applications','أحدث طلبات الإجازة'))}</h3><span class="muted">${run?esc(hrT(`Payroll ${run.period}: posted, net ${fmt(run.netTotal)}`,`مسير ${run.period}: مرحّل، الصافي ${fmt(run.netTotal)}`)):esc(hrT(`Payroll ${t.slice(0,7)}: not generated yet`,`مسير ${t.slice(0,7)}: لم يُنشأ بعد`))}</span></div>
        <table class="od-table" data-hr-recent-leave><thead><tr><th>${esc(hrT('Employee','الموظف'))}</th><th>${esc(hrT('Type','النوع'))}</th><th>${esc(hrT('Dates','التواريخ'))}</th><th>${esc(hrT('Status','الحالة'))}</th></tr></thead><tbody>${recent}</tbody></table></div>
    </div></div>`;
}
if(typeof VIEWS!=='undefined')VIEWS.hrdash=vHrDashboard;
/* ---- employee window: payroll, attendance and expense claims tabs ---- */
if(typeof recordTabs==='function'){
  const hrTabsBase=recordTabs;
  recordTabs=function(k,r){
    const tabs=hrTabsBase(k,r);
    if(k!=='emp'||!r)return tabs;
    const add=(key,en,ar,labels,rows)=>tabs.push([key,en,ar,()=>recordTable(labels,rows)]);
    if(canView('payroll'))add('payroll','Payroll','الرواتب',[['Month','الشهر'],['Gross','الإجمالي'],['Deductions','الخصومات'],['Net','الصافي']],(S.payrolls||[]).slice().reverse().flatMap(p=>(p.lines||[]).filter(l=>l.empId===r.id).map(l=>[p.period,fmt(l.gross),fmt(r2((l.gross||0)-(l.net||0))),fmt(l.net)])));
    if(canView('attendance'))add('attendance','Attendance','الحضور',[['Date','التاريخ'],['Check in','الدخول'],['Check out','الخروج'],['Note','ملاحظة']],(S.attendance||[]).filter(a=>a.empId===r.id).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,60).map(a=>[a.date,a.checkIn||a.in||'',a.checkOut||a.out||'',a.note||'']));
    if(canView('hrexp'))add('claims','Expense claims','مطالبات المصروفات',[['Date','التاريخ'],['Description','الوصف'],['Amount','المبلغ'],['Status','الحالة']],(S.employeeExpenses||[]).filter(x=>x.empId===r.id).slice().reverse().map(x=>[x.date,x.description,fmt(x.amount),ERPText.text(x.status||'draft')]));
    return tabs;
  };
}
