/* ================= Calendar: Month / Week / Day / Agenda (Google / Outlook style) ================= */
const CAL_COLORS={blue:'#1a73e8',green:'#188038',orange:'#e8710a',red:'#d93025',purple:'#8e24aa',teal:'#12a4af',pink:'#d81b60',gray:'#5f6368'};
const CAL_KINDS={event:{label:'My events',color:'#1a73e8'},receivable:{label:'Customer due dates',color:'#0b7ab5'},payable:{label:'Vendor due dates',color:'#e8710a'},sales:{label:'Sales follow-ups',color:'#0b2342'},leave:{label:'Employee leave',color:'#188038'},hr:{label:'Iqama / visa expiry',color:'#d93025'}};
const CAL_HOUR=48;
const cal={view:'month',date:today(),mini:today(),q:'',modal:null,settings:false,scroll:null,cache:{},drag:null};
const calPreferenceKey=()=> 'sumou-calendar-preferences-'+(window.ERPCloud?.state.user?.username||'offline');
function calCfg(){
  const defaults={weekStart:0,hijri:false,h24:false,hide:[],...(S.settings?.cal||{})};
  try{return {...defaults,...JSON.parse(localStorage.getItem(calPreferenceKey())||'{}')};}
  catch{return defaults;}
}
function calSetCfg(key,value){
  const config={...calCfg(),[key]:value};
  try{localStorage.setItem(calPreferenceKey(),JSON.stringify(config));}
  catch{return toast('Could not save calendar preferences',true);}
  render();
}
const cDate=iso=>new Date(iso+'T12:00:00');
const cAdd=(iso,n)=>addDays(iso,n);
const cDiff=(a,b)=>Math.round((cDate(b)-cDate(a))/86400000);
const cDow=iso=>cDate(iso).getDay();
const cValid=s=>/^\d{4}-\d{2}-\d{2}$/.test(String(s||''))&&!isNaN(cDate(s));
function cAddMonths(iso,n){const d=cDate(iso),day=d.getDate();d.setDate(1);d.setMonth(d.getMonth()+n);const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();d.setDate(Math.min(day,last));return ymd(d);}
function cWeekStart(iso){return cAdd(iso,-((cDow(iso)-calCfg().weekStart+7)%7));}
const cMin=s=>{const p=String(s||'0:0').split(':');return (+p[0]||0)*60+(+p[1]||0);};
const cHHMM=m=>{m=Math.max(0,Math.min(1439,Math.round(m)));return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');};
function calT(hhmm){ if(!hhmm) return ''; const m=cMin(hhmm); if(calCfg().h24) return cHHMM(m); const h=Math.floor(m/60),mm=m%60; return `${h%12||12}${mm?':'+String(mm).padStart(2,'0'):''} ${h<12?'AM':'PM'}`; }
const cMon=iso=>cDate(iso).toLocaleDateString(ERPText.locale,{month:'short'});
const cLong=iso=>cDate(iso).toLocaleDateString(ERPText.locale,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
function cHij(iso){ try{ const p=new Intl.DateTimeFormat(ERPText.language==='ar'?'ar-SA-u-ca-islamic-umalqura-nu-latn':'en-u-ca-islamic-umalqura',{day:'numeric',month:'short',year:'numeric'}).formatToParts(cDate(iso)); const g=t=>(p.find(x=>x.type===t)||{}).value||''; return {d:g('day'),m:g('month'),y:g('year')}; }catch(e){ return null; } }
function calNowParts(){ const p=new Intl.DateTimeFormat('en-GB',{timeZone:RIYADH,hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date()); const g=t=>+(p.find(x=>x.type===t)||{}).value||0; return {iso:today(),min:(g('hour')%24)*60+g('minute')}; }
const calAbs=(iso,min)=>Date.UTC(+iso.slice(0,4),+iso.slice(5,7)-1,+iso.slice(8,10))/60000+min;

/* ----- data: manual events (with repeats) + due dates, leave and document expiries ----- */
const calIsAllDay=e=>e.allDay!==false&&!e.start;
function calExpand(from,to){
  const out=[];
  for(const e of S.calendarEvents||[]){
    if(!cValid(e.date))continue;
    const allDay=calIsAllDay(e), span=allDay&&e.end&&e.end>e.date?cDiff(e.date,e.end):0;
    const rep=e.repeat||'none', original=e.icsTiming?.date||e.date;
    const push=(sourceDate)=>{
      let date=sourceDate,start=e.start,endTime=e.endTime;
      if(e.icsTiming){
        let at;
        try{at=calIcsMoment(sourceDate,e.icsTiming.time,e.icsTiming.zone);}catch{return false;}
        if(e.repeatUntilEpoch&&at.epoch>e.repeatUntilEpoch)return true;
        const finish=calRiyadh(at.epoch+e.icsTiming.duration);
        date=at.iso;start=at.tm;endTime=finish.iso===date?finish.tm:'23:59';
      }
      if(date>to||cAdd(date,span)<from||(e.exdates||[]).includes(date)||e.until&&date>e.until)return true;
      out.push({...e,key:e.id+'@'+date,srcId:e.id,date,end:cAdd(date,span),allDay,start,endTime,kind:'event',manual:true,recur:rep!=='none'});
      return true;
    };
    if(rep==='none'){push(original);continue;}
    const limit=cAdd(e.until&&e.until<to?e.until:to,1);
    const interval=Number(e.repeatInterval)||1;
    const count=Number(e.repeatCount)||Infinity;
    let emitted=0;
    for(let n=0;n<40000&&emitted<count;n++){
      const shift=n*interval;
      const day=rep==='workdays'?cAdd(original,n):rep==='daily'?cAdd(original,shift):rep==='weekly'?cAdd(original,shift*7):cAddMonths(original,shift*(rep==='monthly'?1:12));
      if(day>limit)break;
      if(rep==='workdays'&&([5,6].includes(cDow(day))||Math.floor((n+cDow(original))/7)%interval))continue;
      if(e.icsUid&&(rep==='monthly'||rep==='yearly')&&day.slice(8)!==original.slice(8))continue;
      if(push(day))emitted++;
    }
  }
  return out;
}
function calSystem(from,to){
  const out=[], inR=(a,b)=>a<=to&&(b||a)>=from;
  (S.invoices||[]).forEach(i=>{const due=i.due||i.dueDate; if(!due||!inR(due)) return; const o=invCalc(i).outTrade; if(o>0.005) out.push({key:'inv:'+i.id,kind:'receivable',date:due,end:due,allDay:true,title:`Customer due · ${i.no||i.id}`,detail:(S.customers||[]).find(c=>c.id===i.customerId)?.name||'Customer',amount:o,nav:'inv'});});
  (S.bills||[]).forEach(b=>{const due=b.due||b.dueDate; if(!due||!inR(due)) return; const o=r2((Number(b.total)||0)-(Number(b.paid)||0)); if(o>0.005) out.push({key:'bill:'+b.id,kind:'payable',date:due,end:due,allDay:true,title:`Vendor due · ${b.no||b.id}`,detail:(S.suppliers||[]).find(c=>c.id===b.supplierId)?.name||'Vendor',amount:o,nav:'bill'});});
  (S.leaves||[]).filter(l=>l.status!=='rejected'&&l.from).forEach(l=>{ if(!inR(l.from,l.to||l.from)) return; const e=(S.employees||[]).find(x=>x.id===l.empId); out.push({key:'leave:'+l.id,kind:'leave',date:l.from,end:l.to||l.from,allDay:true,title:`Leave · ${e?.nameEn||e?.name||'Employee'}`,detail:`${l.type||'Leave'} · ${l.status||'requested'}`,nav:'leave'}); });
  (S.employees||[]).filter(e=>e.status==='active'&&(!e.leftDate||e.leftDate>=from)).forEach(e=>[['iqamaExpiry','Iqama expiry'],['exitReentryExpiry','Exit/re-entry expiry']].forEach(([k,lbl])=>{ const d=e[k]; if(cValid(d)&&inR(d)) out.push({key:'hr:'+e.id+k,kind:'hr',date:d,end:d,allDay:true,title:`${lbl} · ${e.name||e.nameEn||'Employee'}`,detail:e.no||'',nav:'emp'}); }));
  if(typeof saCalendar==='function')out.push(...saCalendar(from,to));
  return out;
}
function calItems(from,to){
  const hide=calCfg().hide, q=cal.q.trim().toLowerCase();
  const all=[...calExpand(from,to),...calSystem(from,to)].filter(e=>!hide.includes(e.kind)&&(!q||[e.title,e.detail,e.location].join(' ').toLowerCase().includes(q)));
  all.forEach(e=>{cal.cache[e.key]=e;});
  return all.sort((a,b)=>a.date.localeCompare(b.date)||(a.allDay===b.allDay?0:a.allDay?-1:1)||String(a.start||'').localeCompare(String(b.start||'')));
}
// older code (and the dashboard) still ask for a flat list
function calEvents(){ return calItems(cAdd(today(),-45),cAdd(today(),400)).map(e=>({...e,kind:e.kind})); }
const calColor=e=>e.manual?(CAL_COLORS[e.color]||CAL_COLORS.blue):(CAL_KINDS[e.kind]||CAL_KINDS.event).color;

/* ----- navigation ----- */
function calGo(){ cal.mini=cal.date; render(); }
function calToday(){ cal.date=today(); cal.scroll=null; calGo(); }
function calNav(n){ cal.date= cal.view==='month'?cAddMonths(cal.date,n): cal.view==='week'?cAdd(cal.date,7*n): cal.view==='day'?cAdd(cal.date,n): cAdd(cal.date,30*n); calGo(); }
function calView(v){ cal.view=v; calGo(); }
function calPick(iso){ cal.date=iso; cal.mini=iso; render(); }
function calMini(n){ cal.mini=cAddMonths(cal.mini,n); render(); }
function calSearch(v){ cal.q=v; render(); const el=document.getElementById('gcQ'); if(el){ el.focus(); el.setSelectionRange(v.length,v.length); } }
function calToggleKind(k){ const h=calCfg().hide; calSetCfg('hide',h.includes(k)?h.filter(x=>x!==k):[...h,k]); }
function calTitle(){
  const d=cDate(cal.date), hj=calCfg().hijri;
  if(cal.view==='month'){ let t=d.toLocaleDateString(ERPText.locale,{month:'long',year:'numeric'}); if(hj){const a=cHij(cMonthFirst(cal.date)),b=cHij(cMonthLast(cal.date)); if(a&&b) t+=` · ${a.m===b.m?a.m:a.m+' – '+b.m} ${b.y} AH`;} return t; }
  if(cal.view==='week'){ const s=cWeekStart(cal.date),e=cAdd(s,6); return `${cDate(s).getDate()} ${cMon(s)}${s.slice(0,4)!==e.slice(0,4)?' '+s.slice(0,4):''} – ${cDate(e).getDate()} ${cMon(e)} ${e.slice(0,4)}`; }
  if(cal.view==='day'){ const q=hj?cHij(cal.date):null; return cLong(cal.date)+(q?` · ${q.d} ${q.m} ${q.y} AH`:''); }
  return `Agenda · ${cDate(cal.date).getDate()} ${cMon(cal.date)} – ${cDate(cAdd(cal.date,29)).getDate()} ${cMon(cAdd(cal.date,29))} ${cAdd(cal.date,29).slice(0,4)}`;
}
const cMonthFirst=iso=>iso.slice(0,7)+'-01';
const cMonthLast=iso=>cAdd(cAddMonths(cMonthFirst(iso),1),-1);

/* ----- render pieces ----- */
function calChip(e){
  const col=calColor(e), drag=e.manual&&!e.recur?` draggable="true" ondragstart="calDrag(event,'${e.srcId}',0)"`:'';
  const k=`onclick="event.stopPropagation();calOpen('${esc(e.key)}')"`;
  return e.allDay
    ? `<div class="gc-chip all" style="--c:${col}" title="${esc(e.title)}" ${k}${drag}>${esc(e.title)}</div>`
    : `<div class="gc-chip" style="--c:${col}" title="${esc(e.title)}" ${k}${drag}><i></i><b>${calT(e.start)}</b> ${esc(e.title)}</div>`;
}
function calMonthView(){
  const f=cMonthFirst(cal.date), gs=cWeekStart(f), ge=cAdd(gs,41), items=calItems(gs,ge), t=today(), hj=calCfg().hijri, m=cal.date.slice(0,7);
  const wd=Array.from({length:7},(_,i)=>cDate(cAdd(gs,i)).toLocaleDateString(ERPText.locale,{weekday:'short'}));
  let cells='';
  for(let i=0;i<42;i++){
    const iso=cAdd(gs,i), ev=items.filter(e=>e.date<=iso&&e.end>=iso), dow=cDow(iso), h=hj?cHij(iso):null;
    cells+=`<div class="gc-cell ${iso.slice(0,7)!==m?'out':''} ${[5,6].includes(dow)?'wk':''}" ondragover="event.preventDefault()" ondrop="calDropDay(event,'${iso}')" onclick="calNewAt('${iso}')">
      <div class="gc-dn"><span class="${iso===t?'today':''}" onclick="event.stopPropagation();cal.date='${iso}';cal.view='day';calGo()">${cDate(iso).getDate()}${cDate(iso).getDate()===1?' '+cMon(iso):''}</span>${h?`<small>${h.d==='1'?h.d+' '+h.m:h.d}</small>`:''}</div>
      ${ev.slice(0,3).map(calChip).join('')}${ev.length>3?`<div class="gc-more" onclick="event.stopPropagation();cal.date='${iso}';cal.view='day';calGo()">+${ev.length-3} more</div>`:''}</div>`;
  }
  return `<div class="gc-month"><div class="gc-wd">${wd.map(x=>`<div>${x}</div>`).join('')}</div><div class="gc-mg">${cells}</div></div>`;
}
function calLayout(list){
  const a=[...list].sort((x,y)=>x.s-y.s||y.e-x.e), res=[]; let cl=[], end=0;
  const flush=()=>{ const cols=[]; cl.forEach(it=>{ let c=0; while(cols[c]!==undefined&&cols[c]>it.s) c++; it.col=c; cols[c]=it.e; }); cl.forEach(it=>{it.cols=cols.length;res.push(it);}); cl=[]; end=0; };
  a.forEach(it=>{ if(cl.length&&it.s>=end) flush(); cl.push(it); end=Math.max(end,it.e); }); if(cl.length) flush(); return res;
}
function calGridView(days){
  const items=calItems(days[0],days[days.length-1]), t=today(), now=calNowParts(), hj=calCfg().hijri, h24=calCfg().h24;
  const head=days.map(d=>{const h=hj?cHij(d):null;return `<div class="gc-dh ${d===t?'tdy':''}" onclick="cal.date='${d}';cal.view='day';calGo()"><span>${cDate(d).toLocaleDateString(ERPText.locale,{weekday:'short'}).toUpperCase()}</span><b>${cDate(d).getDate()}</b>${h?`<small>${h.d} ${h.m}</small>`:''}</div>`;}).join('');
  const allday=days.map(d=>`<div class="gc-ad" ondragover="event.preventDefault()" ondrop="calDropDay(event,'${d}')" onclick="calNewAt('${d}')">${items.filter(e=>e.allDay&&e.date<=d&&e.end>=d).map(calChip).join('')}</div>`).join('');
  const hours=Array.from({length:24},(_,h)=>`<div class="gc-hl" style="height:${CAL_HOUR}px"><span>${h===0?'':(h24?String(h).padStart(2,'0')+':00':`${h%12||12} ${h<12?'AM':'PM'}`)}</span></div>`).join('');
  const cols=days.map(d=>{
    const lay=calLayout(items.filter(e=>!e.allDay&&e.date===d).map(e=>({e,s:cMin(e.start),e2:0,get e_(){return 0}})).map(o=>({...o,e:o.e,s:o.s,eEnd:Math.max(o.s+20,cMin(o.e.endTime||cHHMM(o.s+60)))})).map(o=>({ev:o.e,s:o.s,e:o.eEnd})));
    const blocks=lay.map(o=>{const e=o.ev,col=calColor(e),top=o.s*CAL_HOUR/60,h=Math.max(20,(o.e-o.s)*CAL_HOUR/60),w=100/o.cols,drag=e.manual&&!e.recur;
      return `<div class="gc-ev" style="--c:${col};top:${top}px;height:${h}px;left:calc(${o.col*w}% + 1px);width:calc(${w}% - 3px)" ${drag?`draggable="true" ondragstart="calDrag(event,'${e.srcId}',${(top)})"`:''} onclick="event.stopPropagation();calOpen('${esc(e.key)}')" title="${esc(e.title)}"><b>${esc(e.title)}</b><span>${calT(e.start)} – ${calT(e.endTime)}</span>${e.location?`<span>${esc(e.location)}</span>`:''}${drag?`<u onmousedown="calResize(event,'${e.srcId}')"></u>`:''}</div>`;}).join('');
    return `<div class="gc-col ${d===t?'tdy':''} ${[5,6].includes(cDow(d))?'wk':''}" data-d="${d}" ondragover="event.preventDefault()" ondrop="calDropCol(event,'${d}')" onclick="calSlot(event,'${d}')" style="height:${CAL_HOUR*24}px">${blocks}${d===now.iso?`<div class="gc-now" style="top:${now.min*CAL_HOUR/60}px"><i></i></div>`:''}</div>`;
  }).join('');
  const n=days.length;
  return `<div class="gc-grid n${n}"><div class="gc-gh"><div class="gc-gut"></div>${head}</div><div class="gc-gh gc-adrow"><div class="gc-gut"><small>All-day</small></div>${allday}</div>
    <div class="gc-scroll" id="gcScroll"><div class="gc-body"><div class="gc-gut">${hours}</div>${cols}</div></div></div>`;
}
function calAgendaView(){
  const from=cal.date, to=cAdd(from,29), items=calItems(from,to), t=today(); let h='';
  for(let i=0;i<30;i++){
    const iso=cAdd(from,i), ev=items.filter(e=>e.date<=iso&&e.end>=iso); if(!ev.length) continue;
    h+=`<div class="gc-ag"><div class="gc-agd ${iso===t?'tdy':''}"><b>${cDate(iso).getDate()}</b><span>${cDate(iso).toLocaleDateString(ERPText.locale,{weekday:'short',month:'short'}).toUpperCase()}</span></div><div class="gc-agl">`+
      ev.map(e=>`<div class="gc-agr" onclick="calOpen('${esc(e.key)}')"><i style="background:${calColor(e)}"></i><span class="tm">${e.allDay?ERPText.text("All day"):calT(e.start)+' – '+calT(e.endTime)}</span><b>${esc(e.title)}</b><span class="mut">${esc(e.detail||e.location||'')}</span>${e.amount!=null?`<span class="amt">${fmt(e.amount)} SAR</span>`:''}</div>`).join('')+`</div></div>`;
  }
  return `<div class="gc-agenda">${h||'<p class="muted" style="padding:30px;text-align:center">No events in the next 30 days.</p>'}</div>`;
}
function calMiniHtml(){
  const f=cMonthFirst(cal.mini), gs=cWeekStart(f), items=calItems(gs,cAdd(gs,41)), t=today(), m=cal.mini.slice(0,7);
  const sel=cal.view==='week'?[cWeekStart(cal.date),cAdd(cWeekStart(cal.date),6)]:[cal.date,cal.date];
  const has=new Set(); items.forEach(e=>{for(let d=e.date;d<=e.end&&d<=cAdd(e.date,40);d=cAdd(d,1)) has.add(d);});
  const wd=Array.from({length:7},(_,i)=>cDate(cAdd(gs,i)).toLocaleDateString(ERPText.locale,{weekday:'narrow'}));
  let c=''; for(let i=0;i<42;i++){ const iso=cAdd(gs,i); c+=`<button class="${iso.slice(0,7)!==m?'out':''} ${iso===t?'today':''} ${iso>=sel[0]&&iso<=sel[1]?'sel':''}" onclick="calPick('${iso}')">${cDate(iso).getDate()}${has.has(iso)?'<i></i>':''}</button>`; }
  return `<div class="gc-mini"><div class="gc-mh"><b>${cDate(cal.mini).toLocaleDateString(ERPText.locale,{month:'long',year:'numeric'})}</b><span><button onclick="calMini(-1)">‹</button><button onclick="calMini(1)">›</button></span></div><div class="gc-mw">${wd.map(x=>`<span>${x}</span>`).join('')}</div><div class="gc-mgd">${c}</div></div>`;
}
function calModalHtml(){
  const m=cal.modal; if(!m) return '';
  if(m.type==='view'){
    const e=cal.cache[m.key]; if(!e){ return ''; }
    const hjs=iso=>{const q=calCfg().hijri?cHij(iso):null;return q?` (${q.d} ${q.m} ${q.y} AH)`:'';};
    const when=e.allDay?(e.end>e.date?`${cLong(e.date)}${hjs(e.date)} – ${cLong(e.end)}${hjs(e.end)}`:cLong(e.date)+hjs(e.date)):`${cLong(e.date)}${hjs(e.date)} · ${calT(e.start)} – ${calT(e.endTime)}`;
    const rep={daily:'Repeats daily',weekly:'Repeats weekly',monthly:'Repeats monthly',yearly:'Repeats yearly',workdays:'Repeats Sunday–Thursday'}[e.repeat]||'';
    return `<div class="gc-back" onclick="calClose()"><div class="gc-pop" onclick="event.stopPropagation()"><div class="gc-ph" style="background:${calColor(e)}"></div>
      <div class="gc-pb"><div class="gc-pt"><h3>${esc(e.title)}</h3><button class="gc-x" onclick="calClose()">✕</button></div><p>🕘 ${when}${rep?' · '+rep:''}</p>
      ${e.location?`<p>📍 ${esc(e.location)}</p>`:''}${e.detail?`<p class="gc-d">${esc(e.detail)}</p>`:''}${e.amount!=null?`<p>💰 ${fmt(e.amount)} SAR outstanding</p>`:''}
      <p class="mut">${e.manual?ERPText.text("My events"):(CAL_KINDS[e.kind]||{}).label}${e.reminder!==undefined&&e.reminder!==''&&e.manual?' · 🔔 reminder set':''}</p>
      <div class="gc-pa">${e.manual?`<button onclick="calEdit('${e.srcId}')">${ERPText.markupLabel("Edit")}</button><button class="ghost btn-del" onclick="calDelete('${e.srcId}')">${ERPText.markupLabel("Delete")}${e.recur?' series':''}</button>${e.recur?`<button class="ghost btn-del" onclick="calDeleteOcc('${e.srcId}','${e.date}')">${ERPText.markupLabel("Delete this one")}</button>`:''}`:`<button onclick="calClose();go('${e.nav}')">${ERPText.markupLabel("Open")}</button>`}<button class="ghost" onclick="calClose()">${ERPText.markupLabel("Close")}</button></div></div></div></div>`;
  }
  const e=m.ev, sw=Object.entries(CAL_COLORS).map(([k,c])=>`<label class="gc-sw"><input type="radio" name="color" value="${k}" ${(e.color||'blue')===k?'checked':''}><i style="background:${c}"></i></label>`).join('');
  const opt=(arr,v)=>arr.map(([a,b])=>`<option value="${a}" ${String(v)===a?'selected':''}>${b}</option>`).join('');
  return `<div class="gc-back" onclick="calClose()"><div class="gc-pop gc-ed" onclick="event.stopPropagation()"><form onsubmit="return calSave(event)"><input type="hidden" name="id" value="${esc(e.id)}">
    <div class="gc-pt"><h3>${e.id?'Edit event':'New event'}</h3><button type="button" class="gc-x" onclick="calClose()">✕</button></div>
    <input id="gcTitle" name="title" class="gc-big" placeholder="Add title" value="${esc(e.title)}" required>
    <div class="gc-row"><label><input type="checkbox" name="allDay" ${e.allDay?'checked':''} onchange="calAllDayToggle(this)"> ${ERPText.markupLabel("All day")}</label></div>
    <div class="gc-row"><label>${ERPText.markupLabel("Start")}<input type="date" name="date" value="${esc(e.date)}" required></label><label class="gc-tm" style="${e.allDay?'display:none':''}">${ERPText.markupLabel("From")}<input type="time" name="start" value="${esc(e.start||'09:00')}"></label>
      <label class="gc-tm" style="${e.allDay?'display:none':''}">${ERPText.markupLabel("To")}<input type="time" name="endTime" value="${esc(e.endTime||'10:00')}"></label><label class="gc-ad2" style="${e.allDay?'':'display:none'}">${ERPText.markupLabel("End date")}<input type="date" name="end" value="${esc(e.end||'')}"></label></div>
    <div class="gc-row"><label>${ERPText.markupLabel("Repeat")}<select name="repeat">${opt([['none','Does not repeat'],['daily','Daily'],['workdays','Every working day (Sun–Thu)'],['weekly','Weekly'],['monthly','Monthly'],['yearly','Yearly']],e.repeat||'none')}</select></label><label>${ERPText.markupLabel("Repeat until")}<input type="date" name="until" value="${esc(e.until||'')}"></label>
      <label>${ERPText.markupLabel("Reminder")}<select name="reminder">${opt([['','No reminder'],['0','At time of event'],['10','10 minutes before'],['30','30 minutes before'],['60','1 hour before'],['1440','1 day before'],['2880','2 days before']],e.reminder===undefined?'':String(e.reminder))}</select></label></div>
    <div class="gc-row"><label style="flex:1">${ERPText.markupLabel("Location")}<input name="location" value="${esc(e.location||'')}" placeholder="Add location"></label></div>
    <div class="gc-row"><label style="flex:1">${ERPText.markupLabel("Description")}<textarea name="detail" rows="3" placeholder="Add description">${esc(e.detail||'')}</textarea></label></div>
    <div class="gc-row gc-sws"><span>Colour</span>${sw}</div>
    ${e.repeat&&e.repeat!=='none'?'<p class="mut">Changes apply to the whole series.</p>':''}
    <div class="gc-pa"><button type="submit">${ERPText.markupLabel("Save")}</button><button type="button" class="ghost" onclick="calClose()">${ERPText.markupLabel("Cancel")}</button>${e.id?`<button type="button" class="ghost btn-del" onclick="calDelete('${esc(e.id)}')">${ERPText.markupLabel("Delete")}</button>`:''}</div></form></div></div>`;
}
function calSettingsHtml(){
  if(!cal.settings) return ''; const c=calCfg();
  return `<div class="gc-set"><label>${ERPText.markupLabel("Week starts on")} <select onchange="calSetCfg('weekStart',+this.value)">${[[0,'Sunday'],[1,'Monday'],[6,'Saturday']].map(([v,l])=>`<option value="${v}" ${c.weekStart===v?'selected':''}>${l}</option>`).join('')}</select></label>
    <label><input type="checkbox" ${c.h24?'checked':''} onchange="calSetCfg('h24',this.checked)"> 24-hour time</label>
    <label><input type="checkbox" ${c.hijri?'checked':''} onchange="calSetCfg('hijri',this.checked)"> Show Hijri dates</label>
    <hr><button class="ghost" onclick="calExportIcs()">${ERPText.markupLabel("Export .ics")}</button> <label class="gc-file">${ERPText.markupLabel("Import .ics")}<input type="file" accept=".ics,text/calendar" onchange="calImportIcs(this)"></label> <button class="ghost" onclick="window.print()">${ERPText.markupLabel("Print")}</button></div>`;
}
function vCalendar(){
  calInjectCss();
  const c=calCfg(), v=cal.view;
  const body= v==='month'?calMonthView(): v==='week'?calGridView(Array.from({length:7},(_,i)=>cAdd(cWeekStart(cal.date),i))): v==='day'?calGridView([cal.date]): calAgendaView();
  const kinds=Object.entries(CAL_KINDS).map(([k,x])=>`<label class="gc-k"><input type="checkbox" ${c.hide.includes(k)?'':'checked'} onchange="calToggleKind('${k}')"><i style="background:${x.color}"></i>${ERPText.markupLabel(x.label)}</label>`).join('');
  return `<div class="gc"><div class="gc-side"><button class="gc-create" onclick="calNew()">+ ${ERPText.markupLabel("Create")}</button>${calMiniHtml()}<div class="gc-kinds"><b>${ERPText.markupLabel("Calendars")}</b>${kinds}</div></div>
    <div class="gc-main"><div class="gc-top"><button class="ghost" onclick="calToday()">${ERPText.markupLabel("Today")}</button><button class="gc-ic" onclick="calNav(-1)" title="${ERPText.markupLabel("Previous")}">‹</button><button class="gc-ic" onclick="calNav(1)" title="${ERPText.markupLabel("Next")}">›</button><h2 class="gc-title">${esc(calTitle())}</h2><span style="flex:1"></span>
      <input id="gcQ" class="gc-q" type="search" placeholder="Search events" value="${esc(cal.q)}" onchange="calSearch(this.value)">
      <div class="gc-views">${[['month','Month'],['week','Week'],['day','Day'],['agenda','Agenda']].map(([k,l])=>`<button class="${v===k?'on':''}" onclick="calView('${k}')">${ERPText.markupLabel(l)}</button>`).join('')}</div><button class="${c.hijri?'':'ghost'}" onclick="calSetCfg('hijri',${!c.hijri})" title="Show Hijri (Umm al-Qura) dates">${ERPText.markupLabel("Hijri")} ${c.hijri?'on':ERPText.text("off")}</button><button class="ghost" onclick="cal.settings=!cal.settings;render()" title="${ERPText.markupLabel("Settings")}">⚙</button></div>${calSettingsHtml()}
      <div class="gc-card">${body}</div></div></div>${calModalHtml()}`;
}
function calAfterRender(){
  const s=document.getElementById('gcScroll');
  if(s){ if(cal.scroll===null) cal.scroll=Math.max(0,(calNowParts().min/60-2)*CAL_HOUR); s.scrollTop=cal.scroll; s.onscroll=()=>{cal.scroll=s.scrollTop;}; }
  const t=document.getElementById('gcTitle'); if(t&&cal.modal&&cal.modal.type==='edit'&&!t.value) t.focus();
}

/* ----- event actions ----- */
function calNew(date,time){ cal.modal={type:'edit',ev:{id:'',title:'',date:date||(cal.view==='month'?today():cal.date),end:'',allDay:!time,start:time||'09:00',endTime:cHHMM(cMin(time||'09:00')+60),repeat:'none',until:'',reminder:'',color:'blue',location:'',detail:''}}; render(); }
function calNewAt(iso){ calNew(iso); }
function calSlot(e,d){ if(e.target!==e.currentTarget) return; const y=e.clientY-e.currentTarget.getBoundingClientRect().top, m=Math.floor(y/CAL_HOUR*2)*30; calNew(d,cHHMM(m)); }
function calOpen(key){ cal.modal={type:'view',key}; render(); }
function calClose(){ cal.modal=null; render(); }
function calEdit(id){ const e=(S.calendarEvents||[]).find(x=>x.id===id); if(!e) return; cal.modal={type:'edit',ev:{...e,allDay:calIsAllDay(e),end:e.end||''}}; render(); }
function calAllDayToggle(cb){ const f=cb.form; f.querySelectorAll('.gc-tm').forEach(x=>x.style.display=cb.checked?'none':''); f.querySelector('.gc-ad2').style.display=cb.checked?'':'none'; }
function calSave(ev){
  ev.preventDefault();
  try{
    const f=Object.fromEntries(new FormData(ev.target)), allDay=!!f.allDay, title=String(f.title||'').trim();
    if(!title) throw new Error('Enter an event title');
    if(!cValid(f.date)) throw new Error('Choose a valid start date');
    if(allDay&&f.end&&f.end<f.date) throw new Error('End date cannot be before the start date');
    if(!allDay){ if(!f.start||!f.endTime) throw new Error('Enter the start and end time'); if(cMin(f.endTime)<=cMin(f.start)) throw new Error('End time must be after the start time'); }
    if(f.until&&f.until<f.date) throw new Error('"Repeat until" cannot be before the start date');
    const rec={id:f.id||uid('cal'),title,date:f.date,end:allDay&&f.end&&f.end>f.date?f.end:'',allDay,start:allDay?'':f.start,endTime:allDay?'':f.endTime,
      repeat:f.repeat||'none',until:f.repeat&&f.repeat!=='none'?(f.until||''):'',reminder:f.reminder===''?'':Number(f.reminder),color:f.color||'blue',location:String(f.location||'').trim(),detail:String(f.detail||'').trim(),kind:'event'};
    S.calendarEvents=S.calendarEvents||[]; const i=S.calendarEvents.findIndex(x=>x.id===rec.id);
    if(i>=0){
      const previous=S.calendarEvents[i];
      rec.exdates=previous.exdates||[];
      if(previous.icsUid)rec.icsUid=previous.icsUid;
      if(previous.repeat===rec.repeat){
        if(previous.repeatCount)rec.repeatCount=previous.repeatCount;
        if(previous.repeatInterval)rec.repeatInterval=previous.repeatInterval;
        if(previous.repeatUntilEpoch&&previous.until===rec.until)rec.repeatUntilEpoch=previous.repeatUntilEpoch;
      }
      if(previous.icsTiming&&['date','start','endTime','allDay'].every(key=>previous[key]===rec[key]))rec.icsTiming=previous.icsTiming;
      S.calendarEvents[i]=rec;
    }else S.calendarEvents.push(rec);
    cal.date=rec.date; cal.mini=rec.date; cal.modal=null; save(); render(); toast(i>=0?'Event updated':'Event added');
  }catch(err){ toast(err.message,true); }
  return false;
}
function calDelete(id){ const e=(S.calendarEvents||[]).find(x=>x.id===id); if(!e||!confirm(`Delete "${e.title}"${e.repeat&&e.repeat!=='none'?' and all its repeats':''}?`)) return; S.calendarEvents=S.calendarEvents.filter(x=>x.id!==id); cal.modal=null; save(); render(); toast('Event deleted'); }
function calDeleteOcc(id,d){ const e=(S.calendarEvents||[]).find(x=>x.id===id); if(!e) return; e.exdates=[...(e.exdates||[]),d]; cal.modal=null; save(); render(); toast('This occurrence deleted'); }
function calDrag(e,id,offTop){ cal.drag={id,off:e.offsetY||0}; e.dataTransfer.effectAllowed='move'; try{e.dataTransfer.setData('text/plain',id);}catch(x){} }
function calMoveTo(id,iso,min){
  const e=(S.calendarEvents||[]).find(x=>x.id===id); if(!e) return;
  const span=e.end&&e.end>e.date?cDiff(e.date,e.end):0; e.date=iso; if(span) e.end=cAdd(iso,span);
  if(min!==undefined&&!calIsAllDay(e)){ const dur=Math.max(15,cMin(e.endTime)-cMin(e.start)), s=Math.max(0,Math.min(1440-dur,Math.round(min/15)*15)); e.start=cHHMM(s); e.endTime=cHHMM(s+dur); }
  cal.drag=null; save(); render(); toast('Event moved');
}
function calDropDay(ev,iso){ ev.preventDefault(); ev.stopPropagation(); if(cal.drag) calMoveTo(cal.drag.id,iso); }
function calDropCol(ev,iso){ ev.preventDefault(); if(!cal.drag) return; const r=ev.currentTarget.getBoundingClientRect(); calMoveTo(cal.drag.id,iso,(ev.clientY-r.top-cal.drag.off)/CAL_HOUR*60); }
function calResize(ev,id){
  ev.stopPropagation(); ev.preventDefault(); const e=(S.calendarEvents||[]).find(x=>x.id===id); if(!e) return;
  const blk=ev.target.parentElement, y0=ev.clientY, h0=blk.offsetHeight;
  const mv=m=>{ blk.style.height=Math.max(20,h0+m.clientY-y0)+'px'; };
  const up=m=>{ document.removeEventListener('mousemove',mv); document.removeEventListener('mouseup',up); const dm=Math.round((m.clientY-y0)/CAL_HOUR*4)*15; const end=Math.max(cMin(e.start)+15,Math.min(1439,cMin(e.endTime)+dm)); e.endTime=cHHMM(end); save(); render(); };
  document.addEventListener('mousemove',mv); document.addEventListener('mouseup',up);
}
/* ----- reminders ----- */
const calendarReminderCache=new Map();
function calCheckReminders(){
  const cloud=window.ERPCloud?.active;
  const user=cloud?ERPCloud.state.user:null;
  if(cloud&&!ERPAccess.can(user,'calendar'))return;
  if(!S?.calendarEvents?.length)return;
  const key='sumou-calendar-reminders:'+String(user?.username||'local').toLowerCase();
  let fired=calendarReminderCache.get(key)||{};
  try{fired={...fired,...JSON.parse(localStorage.getItem(key)||'{}')};}catch{}
  const n=calNowParts(), now=calAbs(n.iso,n.min);
  let changed=false;
  for(const e of calExpand(cAdd(n.iso,-3),cAdd(n.iso,3))){
    if(e.reminder===''||e.reminder===undefined||e.reminder===null)continue;
    const start=calAbs(e.date,e.allDay?9*60:cMin(e.start));
    const endAt=e.allDay?calAbs(e.end,24*60):calAbs(e.date,cMin(e.endTime));
    if(now<start-Number(e.reminder)||now>endAt||Object.hasOwn(fired,e.key))continue;
    fired[e.key]=n.iso;
    changed=true;
    toast(`🔔 ${e.title} — ${e.allDay?'today':calT(e.start)}${e.location?' · '+e.location:''}`);
  }
  if(changed){
    const cutoff=cAdd(n.iso,-10);
    fired=Object.fromEntries(Object.entries(fired).filter(([,day])=>day>=cutoff));
    calendarReminderCache.set(key,fired);
    try{localStorage.setItem(key,JSON.stringify(fired));}catch{}
  }
}
/* ----- .ics ----- */
function calExportIcs(){
  const z=s=>String(s||'').replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\n/g,'\\n'), d8=s=>s.replace(/-/g,'');
  const L=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Finance ERP//Calendar//EN','CALSCALE:GREGORIAN'];
  (S.calendarEvents||[]).forEach(e=>{
    L.push('BEGIN:VEVENT',`UID:${e.icsUid||e.id+'@finance-erp'}`,`DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g,'')}`,`SUMMARY:${z(e.title)}`);
    if(e.icsTiming){
      const t=e.icsTiming, stamp=calIcsMoment(t.date,t.time,t.zone).epoch;
      const end=calIcsZonedParts(stamp+t.duration,t.zone);
      const frame=(key,date,time)=>key+';TZID='+t.zone+':'+d8(date)+'T'+time.replace(':','')+'00';
      L.push(frame('DTSTART',t.date,t.time),frame('DTEND',end.iso,end.tm));
    }else if(calIsAllDay(e)){ L.push(`DTSTART;VALUE=DATE:${d8(e.date)}`,`DTEND;VALUE=DATE:${d8(cAdd(e.end&&e.end>e.date?e.end:e.date,1))}`); }
    else { L.push(`DTSTART;TZID=Asia/Riyadh:${d8(e.date)}T${e.start.replace(':','')}00`,`DTEND;TZID=Asia/Riyadh:${d8(e.date)}T${(e.endTime||cHHMM(cMin(e.start)+60)).replace(':','')}00`); }
    if(e.location) L.push(`LOCATION:${z(e.location)}`); if(e.detail) L.push(`DESCRIPTION:${z(e.detail)}`);
    const r=e.repeat||'none', until=e.repeatUntilEpoch?new Date(e.repeatUntilEpoch).toISOString().replace(/[-:]|\.\d+/g,''):e.until?d8(e.until):''; if(r!=='none'){ L.push('RRULE:'+(r==='workdays'?'FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH':'FREQ='+r.toUpperCase())+(e.repeatInterval>1?';INTERVAL='+e.repeatInterval:'')+(e.repeatCount?';COUNT='+e.repeatCount:until?';UNTIL='+until:'')); }
    (e.exdates||[]).forEach(x=>L.push('EXDATE;VALUE=DATE:'+d8(x)));
    if(e.reminder!==''&&e.reminder!==undefined) L.push('BEGIN:VALARM','ACTION:DISPLAY',`DESCRIPTION:${z(e.title)}`,`TRIGGER:-PT${Number(e.reminder)}M`,'END:VALARM');
    L.push('END:VEVENT');
  });
  L.push('END:VCALENDAR');
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([L.join('\r\n')],{type:'text/calendar'})); a.download=`calendar-${today()}.ics`; document.body.appendChild(a); a.click(); a.remove(); toast('Calendar exported');
}
const calZoneFormats=new Map();
function calIcsZonedParts(epoch,zone){
  if(!calZoneFormats.has(zone))calZoneFormats.set(zone,new Intl.DateTimeFormat('en-GB',{
    timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  }));
  const parts=Object.fromEntries(calZoneFormats.get(zone).formatToParts(epoch).map(({type,value})=>[type,value]));
  return {iso:parts.year+'-'+parts.month+'-'+parts.day,tm:parts.hour+':'+parts.minute};
}
const calRiyadh=epoch=>calIcsZonedParts(epoch,'Asia/Riyadh');
function calIcsMoment(date,time,zone){
  const intended=calAbs(date,cMin(time))*60000;
  let epoch=intended;
  for(let i=0;i<4;i++){
    const local=calIcsZonedParts(epoch,zone);
    const delta=intended-calAbs(local.iso,cMin(local.tm))*60000;
    if(!delta)return {...calRiyadh(epoch),epoch,date:false};
    epoch+=delta;
  }
  throw new Error('Invalid local time in calendar file');
}
function calParseIcs(text){
  const lines=String(text).replace(/^\ufeff/,'').replace(/\r/g,'').replace(/\n[ \t]/g,'').split('\n'), out=[];
  let current=null, nested=0;
  const un=s=>s.replace(/\\n/gi,'\n').replace(/\\([,;\\])/g,'$1');
  const parseDate=(value,params)=>{
    const m=String(value).match(/^(\d{4})(\d{2})(\d{2})(?:T((?:[01]\d|2[0-3])[0-5]\d)(?:[0-5]\d)?(Z)?)?$/);
    if(!m)return null;
    const iso=m[1]+'-'+m[2]+'-'+m[3];
    if(!validDate(iso))return null;
    if(!m[4])return {iso,tm:'',date:true};
    const time=m[4].slice(0,2)+':'+m[4].slice(2);
    const zone=m[5]?'UTC':params.match(/(?:^|;)TZID="?([^;"]+)/i)?.[1]||'Asia/Riyadh';
    try{return {...calIcsMoment(iso,time,zone),source:{date:iso,time,zone}};}catch{return null;}
  };
  for(const line of lines){
    if(line==='BEGIN:VEVENT'){current={};nested=0;continue;}
    if(line==='END:VEVENT'){if(current)out.push(current);current=null;continue;}
    if(!current)continue;
    if(line.startsWith('BEGIN:')){nested++;continue;}
    if(line.startsWith('END:')){nested=Math.max(0,nested-1);continue;}
    if(nested)continue;
    const i=line.indexOf(':');
    if(i<0)continue;
    const params=line.slice(0,i), key=params.split(';')[0].toUpperCase(), value=line.slice(i+1).trim();
    if(key==='UID')current.uid=value;
    else if(key==='RECURRENCE-ID'||key==='RDATE'||key==='EXRULE')current.unsupported=true;
    else if(key==='SUMMARY')current.title=un(value);
    else if(key==='DESCRIPTION')current.detail=un(value);
    else if(key==='LOCATION')current.location=un(value);
    else if(key==='DTSTART')current.s=parseDate(value,params);
    else if(key==='DTEND'){current.e=parseDate(value,params);if(!current.e)current.unsupported=true;}
    else if(key==='RRULE')current.rrule=value;
    else if(key==='EXDATE'){
      for(const date of value.split(',')){
        const exception=parseDate(date,params);
        if(exception)(current.ex=current.ex||[]).push(exception.iso);
        else current.unsupported=true;
      }
    }
  }
  return out;
}
function calIcsRecurrence(rule,zone='Asia/Riyadh'){
  if(!rule)return {repeat:'none',until:''};
  const parts=new Map(rule.toUpperCase().split(';').map(fragment=>fragment.split('=')));
  if([...parts.keys()].some(key=>!['FREQ','BYDAY','COUNT','INTERVAL','UNTIL','WKST'].includes(key)))return null;
  const frequency=(parts.get('FREQ')||'').toLowerCase();
  if(!['daily','weekly','monthly','yearly'].includes(frequency))return null;
  const days=parts.get('BYDAY');
  const workdays=frequency==='weekly'&&days?.split(',').sort().join(',')==='MO,SU,TH,TU,WE';
  if(days&&(!workdays||parts.has('WKST')&&parts.get('WKST')!=='SU'))return null;
  const repeatCount=Number(parts.get('COUNT')||0), repeatInterval=Number(parts.get('INTERVAL')||1);
  if(!Number.isSafeInteger(repeatCount)||repeatCount<0||parts.has('COUNT')&&!repeatCount||!Number.isSafeInteger(repeatInterval)||repeatInterval<1||repeatInterval>1000)return null;
  const untilRaw=parts.get('UNTIL')||'';
  let until='', repeatUntilEpoch;
  if(untilRaw){
    const date=untilRaw.slice(0,4)+'-'+untilRaw.slice(4,6)+'-'+untilRaw.slice(6,8);
    if(!/^\d{8}(?:T(?:[01]\d|2[0-3])[0-5]\d[0-5]\dZ?)?$/.test(untilRaw)||!validDate(date))return null;
    until=date;
    if(untilRaw.length>8){
      try{
        const moment=calIcsMoment(date,untilRaw.slice(9,11)+':'+untilRaw.slice(11,13),untilRaw.endsWith('Z')?'UTC':zone);
        until=moment.iso;
        repeatUntilEpoch=moment.epoch+Number(untilRaw.slice(13,15))*1000;
      }catch{return null;}
    }
  }
  return {repeat:workdays?'workdays':frequency,until,repeatCount,repeatInterval,repeatUntilEpoch};
}
function calImportIcs(input){
  const file=input.files?.[0];
  if(!file)return;
  if(!erpModuleWrite('calendar'))return toast('Permission denied',true);
  const reader=new FileReader();
  reader.onerror=()=>toast('Could not read that calendar file',true);
  reader.onload=()=>{
    try{
      let added=0,duplicates=0,skipped=0;
      atomicRun(()=>{
        S.calendarEvents=S.calendarEvents||[];
        for(const x of calParseIcs(reader.result)){
          const recurrence=calIcsRecurrence(x.rrule,x.s?.source?.zone);
          if(!x.title||!x.s||!recurrence||x.unsupported){skipped++;continue;}
          if(x.uid&&S.calendarEvents.some(e=>e.icsUid===x.uid||e.id+'@finance-erp'===x.uid)){duplicates++;continue;}
          const allDay=x.s.date, end=allDay&&x.e?.iso?cAdd(x.e.iso,-1):'';
          const duration=allDay?0:x.e?x.e.epoch-x.s.epoch:3600000;
          const finish=allDay?null:calRiyadh(x.s.epoch+duration);
          if(!allDay&&(duration<=0||finish.iso!==x.s.iso)||allDay&&end&&end<x.s.iso){skipped++;continue;}
          const icsTiming=!allDay&&recurrence.repeat!=='none'?{...x.s.source,duration}:undefined;
          S.calendarEvents.push({
            id:uid('cal'),icsUid:x.uid,title:x.title,date:x.s.iso,end,allDay,start:allDay?'':x.s.tm,endTime:finish?.tm||'',
            ...recurrence,icsTiming,reminder:'',color:'blue',location:x.location||'',detail:x.detail||'',exdates:x.ex||[],kind:'event'
          });
          added++;
        }
      });
      render();
      toast(ERPText.phrase('Calendar import: {0} added, {1} duplicates, {2} unsupported or invalid.',added,duplicates,skipped),!!skipped);
    }catch(err){toast(err.message,true);}
  };
  reader.readAsText(file);
}
document.addEventListener('keydown',e=>{
  if(typeof view==='undefined'||view!=='calendar') return;
  const tag=(e.target.tagName||'').toLowerCase(); if(['input','textarea','select'].includes(tag)||e.ctrlKey||e.metaKey||e.altKey) return;
  if(e.key==='Escape'&&cal.modal){ calClose(); return; } if(cal.modal) return;
  const k=e.key.toLowerCase();
  if(k==='m') calView('month'); else if(k==='w') calView('week'); else if(k==='d') calView('day'); else if(k==='a') calView('agenda'); else if(k==='t') calToday(); else if(k==='c'){ e.preventDefault(); calNew(); }
  else if(e.key==='ArrowLeft') calNav(-1); else if(e.key==='ArrowRight') calNav(1);
});
function calInjectCss(){
  if(document.getElementById('gcCss')) return; const s=document.createElement('style'); s.id='gcCss';
  s.textContent=`.gc{display:grid;grid-template-columns:250px minmax(0,1fr);gap:16px;align-items:start}.gc-side{display:flex;flex-direction:column;gap:14px}
.gc-create{background:#fff;color:#1f1f1f;border:1px solid #dadce0;border-radius:24px;padding:12px 22px;font-weight:600;box-shadow:0 1px 3px #0003;align-self:flex-start;font-size:14px}.gc-create:hover{background:#f1f3f4;box-shadow:0 2px 6px #0003}
.gc-mini{background:#fff;border:1px solid #e1e5ea;border-radius:10px;padding:10px}.gc-mh{display:flex;justify-content:space-between;align-items:center;font-size:13px;margin-bottom:6px}.gc-mh button{background:none;color:#444;padding:2px 8px;font-size:16px}
.gc-mw,.gc-mgd{display:grid;grid-template-columns:repeat(7,1fr);text-align:center}.gc-mw span{font-size:10px;color:#70757a;padding:3px 0}.gc-mgd button{position:relative;background:none;color:#202124;padding:0;height:28px;width:28px;margin:1px auto;border-radius:50%;font-size:11px}
.gc-mgd button:hover{background:#f1f3f4}.gc-mgd button.out{color:#486478}.gc-mgd button.sel{background:#e8f0fe}.gc-mgd button.today{background:#1a73e8;color:#fff}.gc-mgd button i{position:absolute;bottom:2px;left:50%;width:4px;height:4px;margin-left:-2px;border-radius:50%;background:#1a73e8}.gc-mgd button.today i{background:#fff}
.gc-kinds{display:flex;flex-direction:column;gap:7px;font-size:13px}.gc-kinds label.gc-k{display:flex;flex-direction:row;align-items:center;justify-content:flex-start;gap:8px;cursor:pointer;text-align:left;margin:0;width:auto}.gc-k input{width:auto;margin:0}.gc-k i{width:12px;height:12px;border-radius:3px;display:inline-block;flex:none;order:-1}.gc-k input{order:-2}
.gc-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px}.gc-title{margin:0 8px;font-size:22px;font-weight:500;min-width:200px}.gc-ic{background:none;color:#444;font-size:22px;border-radius:50%;width:36px;height:36px;padding:0}.gc-ic:hover{background:#f1f3f4}
.gc-q{padding:7px 12px;border:1px solid #dadce0;border-radius:20px;min-width:170px}.gc-views{display:inline-flex;border:1px solid #dadce0;border-radius:8px;overflow:hidden}.gc-views button{background:#fff;color:#3c4043;border-radius:0;padding:7px 14px;border-right:1px solid #dadce0}.gc-views button:last-child{border-right:0}.gc-views button.on{background:#e8f0fe;color:#1967d2;font-weight:600}
.gc-set{display:flex;gap:18px;align-items:center;flex-wrap:wrap;background:#fff;border:1px solid #e1e5ea;border-radius:10px;padding:10px 14px;margin-bottom:10px;font-size:13px}.gc-set hr{display:none}.gc-file{display:inline-block;background:#eef2f6;border-radius:6px;padding:7px 12px;cursor:pointer}.gc-file input{display:none}
.gc-card{background:#fff;border:1px solid #e1e5ea;border-radius:10px;overflow:hidden}
.gc-wd{display:grid;grid-template-columns:repeat(7,1fr);border-bottom:1px solid #dadce0}.gc-wd div{padding:8px;text-align:center;font-size:11px;font-weight:600;color:#70757a;text-transform:uppercase}
.gc-mg{display:grid;grid-template-columns:repeat(7,1fr);grid-auto-rows:minmax(112px,auto)}.gc-cell{border-right:1px solid #e8eaed;border-bottom:1px solid #e8eaed;padding:3px 4px;overflow:hidden;cursor:pointer;min-width:0}.gc-cell:nth-child(7n){border-right:0}.gc-cell:hover{background:#fafbfc}.gc-cell.out{background:#fbfbfc}.gc-cell.out .gc-dn span{color:#486478}.gc-cell.wk{background:#fcfcfd}
.gc-dn{display:flex;justify-content:space-between;align-items:center;margin-bottom:2px}.gc-dn span{font-size:12px;min-width:26px;height:26px;line-height:26px;text-align:center;border-radius:13px;padding:0 4px;cursor:pointer;color:#3c4043}.gc-dn span.today{background:#1a73e8;color:#fff;font-weight:600}.gc-dn small{color:#80868b;font-size:10px}
.gc-chip{font-size:11.5px;line-height:1.35;padding:2px 6px;margin:2px 0;border-radius:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;color:#202124;display:flex;align-items:center;gap:4px}.gc-chip.all{background:var(--c);color:#fff}.gc-chip i{width:8px;height:8px;border-radius:50%;background:var(--c);flex:none}.gc-chip:hover{filter:brightness(.95)}.gc-chip[draggable=true]{cursor:grab}.gc-chip b{font-weight:600}
.gc-more{font-size:11px;color:#5f6368;padding:1px 6px;cursor:pointer;font-weight:600}.gc-more:hover{background:#f1f3f4;border-radius:4px}
.gc-grid{display:flex;flex-direction:column}.gc-gh{overflow-y:hidden;scrollbar-gutter:stable;display:grid;grid-template-columns:56px repeat(var(--n,7),1fr);border-bottom:1px solid #dadce0}.gc-grid.n1{--n:1}.gc-grid.n7{--n:7}.gc-gut{width:56px;flex:none}.gc-gh .gc-gut small{font-size:10px;color:#70757a;display:block;padding:8px 6px;text-align:right}
.gc-dh{text-align:center;padding:8px 0 6px;cursor:pointer;border-left:1px solid #e8eaed}.gc-dh span{display:block;font-size:11px;color:#70757a;font-weight:600}.gc-dh b{display:inline-block;font-size:24px;font-weight:400;min-width:44px;height:44px;line-height:44px;border-radius:22px;color:#3c4043}.gc-dh.tdy span{color:#1a73e8}.gc-dh.tdy b{background:#1a73e8;color:#fff}.gc-dh small{display:block;font-size:10px;color:#80868b}
.gc-adrow{min-height:30px}.gc-ad{border-left:1px solid #e8eaed;padding:2px;min-width:0;cursor:pointer}.gc-scroll{scrollbar-gutter:stable;overflow-y:auto;max-height:640px;position:relative}.gc-body{display:grid;grid-template-columns:56px repeat(var(--n,7),1fr);position:relative}.gc-grid.n1 .gc-body{--n:1}.gc-grid.n7 .gc-body{--n:7}
.gc-hl{position:relative;border-top:0}.gc-hl span{position:absolute;top:-7px;right:6px;font-size:10px;color:#70757a;background:#fff;padding-left:3px}
.gc-col{position:relative;border-left:1px solid #e8eaed;background-image:repeating-linear-gradient(to bottom,transparent 0,transparent 47px,#e8eaed 47px,#e8eaed 48px);cursor:pointer}.gc-col.wk{background-color:#fcfcfd}.gc-col.tdy{background-color:#f6faff}
.gc-ev{position:absolute;background:var(--c);color:#fff;border-radius:6px;padding:3px 6px;font-size:11px;overflow:hidden;cursor:pointer;box-shadow:0 0 0 1px #fff;line-height:1.25}.gc-ev b{display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.gc-ev span{display:block;opacity:.92;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.gc-ev[draggable=true]{cursor:grab}.gc-ev u{position:absolute;left:0;right:0;bottom:0;height:7px;cursor:ns-resize}
.gc-now{position:absolute;left:0;right:0;height:0;border-top:2px solid #ea4335;z-index:3;pointer-events:none}.gc-now i{position:absolute;left:-5px;top:-6px;width:10px;height:10px;border-radius:50%;background:#ea4335}
.gc-agenda{padding:6px 0}.gc-ag{display:flex;gap:14px;padding:10px 16px;border-bottom:1px solid #eef0f2}.gc-agd{width:64px;text-align:center;flex:none}.gc-agd b{display:block;font-size:24px;font-weight:400}.gc-agd span{font-size:10px;color:#70757a}.gc-agd.tdy b{color:#1a73e8}.gc-agl{flex:1}.gc-agr{display:flex;align-items:center;gap:10px;padding:7px 8px;border-radius:6px;cursor:pointer;flex-wrap:wrap}.gc-agr:hover{background:#f6f8fa}.gc-agr i{width:11px;height:11px;border-radius:50%;flex:none}.gc-agr .tm{width:130px;font-size:12px;color:#5f6368}.gc-agr .mut{color:#80868b;font-size:12px}.gc-agr .amt{margin-left:auto;font-weight:600;font-size:12px}
.gc-back{position:fixed;inset:0;background:#0006;z-index:1000;display:flex;align-items:center;justify-content:center;padding:16px}.gc-pop{background:#fff;border-radius:12px;width:min(440px,100%);max-height:92vh;overflow:auto;box-shadow:0 12px 40px #0005}.gc-ed{width:min(560px,100%)}.gc-ph{height:10px}.gc-pb,.gc-ed form{padding:16px 20px}.gc-pt{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}.gc-pt h3{margin:0 0 6px;font-size:20px;font-weight:500}.gc-x{background:none;color:#5f6368;padding:4px 8px}.gc-pop p{margin:6px 0;font-size:14px}.gc-pop .gc-d{white-space:pre-wrap;color:#3c4043}.gc-pop .mut{color:#80868b;font-size:12px}
.gc-pa{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.gc-big{width:100%;font-size:20px;padding:8px 2px;border:0;border-bottom:2px solid #dadce0;border-radius:0;margin:6px 0 12px}.gc-big:focus{outline:0;border-bottom-color:#1a73e8}
.gc-row{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:10px;align-items:flex-end}.gc-row label{display:flex;flex-direction:column;gap:3px;font-size:12px;color:#5f6368}.gc-row textarea,.gc-row input:not([type=checkbox]):not([type=radio]),.gc-row select{font:inherit;padding:7px 8px;border:1px solid #dadce0;border-radius:6px}.gc-row label:has(input[type=checkbox]){flex-direction:row;align-items:center;font-size:14px;color:#202124}
.gc-sws{align-items:center}.gc-sw input{display:none}.gc-sw i{width:22px;height:22px;border-radius:50%;display:inline-block;cursor:pointer;box-shadow:0 0 0 2px #fff,0 0 0 3px #dadce0}.gc-sw input:checked+i{box-shadow:0 0 0 2px #fff,0 0 0 4px #202124}
@media(max-width:1000px){.gc{grid-template-columns:1fr}.gc-side{flex-direction:row;flex-wrap:wrap}.gc-mini{width:250px}}
@media print{.gc-side,.gc-top button,.gc-q,.gc-set{display:none!important}.gc{display:block}.gc-scroll{max-height:none}}`;
  document.head.appendChild(s);
}

const linesHeader=()=>`<div class="row hdr"><span>${ERPText.markupLabel("Description")}</span><span>${ERPText.markupLabel("Account")}</span><span>${ERPText.markupLabel("VAT category")}</span><span>${ERPText.markupLabel("Qty")}</span><span>${ERPText.markupLabel("Unit price")}</span><span>Exemption code &amp; reason</span><span></span></div>`;
