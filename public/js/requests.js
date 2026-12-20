(()=>{
 if(typeof window.addEventListener!=='function')return;
 const t=(en,ar)=>document.documentElement?.lang==='ar'?ar:en;
 let state,dialog,audio,previous,offset=0;
 const kinds=['Exit / re-entry','Iqama renewal','Insurance','Payment','General'];
 const words={'Exit / re-entry':'خروج وعودة','Iqama renewal':'تجديد إقامة',Insurance:'تأمين',Payment:'دفع',General:'عام',approved:'معتمد',pending:'بانتظار الموافقة',completed:'منجز',rejected:'مرفوض',approve:'اعتماد',reject:'رفض',complete:'تنفيذ',create:'إنشاء'};
 const label=k=>esc(t(k,words[k]||k));
 async function api(body,after=0,summary=false){
  const r=await fetch('/api/requests?after='+after+(summary?'&summary=1':''),{method:body?'POST':'GET',headers:{'X-ERP':'1','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  const data=await r.json();if(!r.ok)throw Error(data.error||r.status);return data;
 }
 async function load(){
  const s=await api();
  while(s.more){const next=await api(null,s.rows.at(-1).id);s.rows.push(...next.rows);s.more=next.more}
  s.rows.reverse();return s;
 }
 const task=(s,r)=>r.status==='pending'&&s.admin&&s.me!==r.owner||r.status==='approved'&&(r.officer===s.me||!r.officer&&s.admin);
 async function refresh(full=false){
  const el=document.getElementById('reqCount');if(!el||!window.ERPCloud?.state?.user)return;
  const summary=await api(null,0,true),latest=JSON.stringify(summary);
  el.textContent=t('Requests','الطلبات')+' · '+summary.pending;
  if(previous&&previous!==latest&&!full){
   toast(t('Request update','تحديث على الطلبات'));
   if(audio){const a=audio.createOscillator(),g=audio.createGain();g.gain.value=.08;a.connect(g);g.connect(audio.destination);a.start();a.stop(audio.currentTime+.22)}
  }
  previous=latest;if(full)return load();
 }
 const opts=items=>items.map(v=>'<option value="'+esc(v)+'">'+label(v)+'</option>').join('');
 const button=(a,l,id=0)=>'<button type="button" data-do="'+a+'" data-id="'+id+'">'+l+'</button>';
 const timeline=r=>r.events.map(e=>'<div>'+label(e.action)+' · <bdi>'+esc(e.by)+'</bdi> · <bdi>'+esc(auditRiyadh(e.at))+'</bdi> '+esc(e.reference||'')+'</div>').join('');
 const ref=r=>'REQ-'+String(r.id).padStart(6,'0');
 function renderList(){
  const s=state,all=s.rows.filter(r=>!dialog.querySelector('#rqTasks').checked||task(s,r));
  if(offset>=all.length)offset=0;
  dialog.querySelector('#rqList').innerHTML=all.slice(offset,offset+25).map(r=>{
   const pending=r.status==='pending'&&s.admin&&r.owner!==s.me,run=r.status==='approved'&&(s.admin||s.me===r.officer);
   return '<article><strong>'+ref(r)+' · '+label(r.kind)+'</strong> <span class="pill">'+label(r.status)+'</span><p>'+esc(r.detail)+'</p>'+(r.amount?fmt(r.amount)+' SAR · ':'')+esc(r.officer||t('Management','الإدارة'))+(r.parent?' · '+ref({id:r.parent}):'')+timeline(r)+'<div class="bar">'+
    (pending?button('approve',t('Approve & sign','اعتماد وتوقيع'),r.id)+button('reject',label('reject'),r.id):'')+
    (run?button('complete',label('complete'),r.id)+(r.kind!=='Payment'?button('pay',t('Request payment','طلب دفع'),r.id):''):'')+
    (['approved','completed'].includes(r.status)?button('preview',t('Signed form / PDF','النموذج الموقّع / PDF'),r.id):'')+'</div></article>';
  }).join('')||t('No requests','لا توجد طلبات');
  dialog.querySelector('#rqPages').innerHTML=(offset?button('back','‹'):'')+' '+(all.length?offset+1:0)+'–'+Math.min(all.length,offset+25)+' / '+all.length+' '+(offset+25<all.length?button('next','›'):'');
 }
 async function show(){
  state=await refresh(true);if(!state)return;
  if(!dialog){
   dialog=document.createElement('dialog');dialog.id='requestsPanel';document.body.append(dialog);
   dialog.onclick=e=>{const b=e.target.closest('[data-do]');if(b)act(b.dataset.do,+b.dataset.id).catch(e=>alert(e.message))};
   dialog.onsubmit=e=>{e.preventDefault();submit(e.target).catch(e=>alert(e.message))};
  }
  const s=state;
  dialog.innerHTML='<style>#requestsPanel{width:min(900px,94vw);max-height:90vh;overflow:auto;border:none;border-radius:16px;color:#113353;padding:22px;background:#f3f7fa}#requestsPanel::backdrop{background:#09213b88}#requestsPanel article,#requestsPanel form{background:white;border:1px solid #dae4ed;padding:16px;border-radius:12px;margin:12px 0;overflow-wrap:anywhere}#requestsPanel .bar{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}#requestsPanel input,#requestsPanel select{max-width:100%}#requestsPanel summary{cursor:pointer;padding:10px;font-weight:bold}</style>'+
   '<div class="bar"><h2>'+t('Requests & approvals','الطلبات والاعتمادات')+'</h2>'+button('close','×')+button('reload','↻')+button('sound',audio?'🔊':'🔇')+'</div>'+
   '<datalist id="rqKinds">'+opts([...new Set([...kinds,...Object.keys(s.routes)])])+'</datalist><details id="rqNew"><summary>＋ '+t('New request','طلب جديد')+'</summary><form data-action="create"><input name="id" type="hidden"><div class="grid"><label>'+t('Type','النوع')+'<input list="rqKinds" name="kind" maxlength="70" required></label><label>'+t('Amount (SAR)','المبلغ بالريال')+'<input name="amount" type="number" step=".01" min="0"></label></div><label>'+t('Employee, purpose and details','الموظف والغرض والتفاصيل')+'<textarea maxlength="1200" name="detail" required></textarea></label><button>'+t('Submit','إرسال')+'</button></form></details>'+
   (s.admin?'<details><summary>'+t('My signature & assignment','توقيعي وتوجيه الطلبات')+' · '+(s.signed?'✓':t('Signature required','التوقيع مطلوب'))+'</summary><form data-action="signature"><input required type="file" name="file" accept="image/png,image/jpeg"><button>'+t('Save my signature','حفظ توقيعي')+'</button></form><form data-action="route"><input required name="kind" list="rqKinds" placeholder="'+t('Type','النوع')+'"><select name="officer">'+opts(s.users)+'</select><button>'+t('Assign by type','تعيين مسؤول التنفيذ حسب النوع')+'</button><p>'+Object.entries(s.routes).map(([k,v])=>label(k)+' → '+esc(v)).join(' · ')+'</p></form></details>':'')+
   '<label><input type="checkbox" id="rqTasks"> '+t('My pending actions','المطلوب مني')+'</label><div id="rqList"></div><div id="rqPages"></div>';
  dialog.querySelector('#rqTasks').onchange=renderList;renderList();if(!dialog.open)dialog.showModal();
 }
 async function submit(form){
  const data=Object.fromEntries(new FormData(form));data.action=form.dataset.action;
  if(data.file){
   const bmp=await createImageBitmap(data.file),c=document.createElement('canvas'),scale=Math.min(1,520/bmp.width,210/bmp.height);
   c.width=bmp.width*scale;c.height=bmp.height*scale;c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);bmp.close();data.image=c.toDataURL();if(data.image.length>174780)throw Error(t("Choose a smaller signature","اختر صورة توقيع أصغر"));delete data.file;
  }
  const btn=form.querySelector('button');btn.disabled=true;
  try{await api(data);await show()}finally{btn.disabled=false}
 }
 async function act(action,id){
  if(action==='close')return dialog.close();
  if(action==='reload')return show();
  if(action==='sound'){if(audio){await audio.close();audio=null}else{audio=new AudioContext();await audio.resume()}dialog.querySelector('[data-do=sound]').textContent=audio?'🔊':'🔇';return}
  if(['next','back'].includes(action)){offset+=action==='next'?25:-25;return renderList()}
  const r=state.rows.find(x=>x.id===id);
  if(action==='pay'){
   const d=dialog.querySelector('#rqNew'),f=d.querySelector('form');d.open=true;f.elements.id.value=id;f.elements.kind.value='Payment';f.elements.detail.value=ref(r)+' · '+r.detail;f.elements.amount.focus();return;
  }
  if(action==='preview'){
   const {image}=await api({action,id});
   const pane=document.createElement('dialog');pane.style.cssText='width:min(700px,92vw);border:0;border-radius:14px;padding:30px;color:#153955;overflow-wrap:anywhere';
   pane.innerHTML='<section><h2>'+esc(S.company.nameEn)+'</h2><hr><h3>'+ref(r)+' · '+label(r.kind)+' · '+label(r.status)+'</h3><p>'+esc(r.detail)+'</p><strong>'+(r.amount?fmt(r.amount)+' SAR':'')+'</strong><p>'+esc(r.officer)+(r.parent?' · '+ref({id:r.parent}):'')+'</p>'+timeline(r)+'<img style="max-width:200px;max-height:90px" src="'+esc(image)+'"></section><button>Print / PDF</button> <button>×</button>';
   document.body.append(pane);pane.onclose=()=>pane.remove();pane.lastChild.onclick=()=>pane.close();pane.querySelector('button').onclick=()=>reportPrint(pane.querySelector('section').outerHTML);pane.showModal();return;
  }
  if(action==='approve'&&!confirm(t('Sign and approve ','توقيع واعتماد ')+ref(r)+'?'))return;
  const reference=action==='approve'?'':prompt(action==='reject'?t('Reason','السبب'):t('Execution / bank reference','مرجع التنفيذ أو البنك'));
  if(reference===null)return;
  await api({action,id,reference});await show();
 }
 window.loadRequestHistory=load;
 window.openRequests=()=>show().catch(e=>alert(e.message));
 setInterval(()=>{if(!document.hidden)refresh().catch(()=>{})},45000);
 window.addEventListener('load',()=>setTimeout(()=>refresh().catch(()=>{}),1500));
})();
function reportPrint(html){
 const w=window.open('','_blank');if(!w)return alert('Allow print windows');
 w.opener=null;w.document.write('<!doctype html><html dir="'+document.documentElement.dir+'"><meta charset="utf-8"><style>@page{size:A4 landscape;margin:12mm}body{font:12px Arial;color:#153955}table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{padding:7px;border:1px solid #adc3d3;overflow-wrap:anywhere}th{background:#e3edf4}thead{display:table-header-group}tr{break-inside:avoid}</style><body>'+html+'</body></html>');w.document.close();Promise.all([...w.document.images].map(i=>i.decode())).then(()=>{w.focus();w.print()});
}
let activityPage=0,requestEvents=[],verifiedEvents=null;
const auditText=(en,ar)=>document.documentElement?.lang==='ar'?ar:en;
function activityPanel(){
 activityPage=0;requestEvents=[];verifiedEvents=null;
 if(window.ERPCloud?.active)setTimeout(async()=>{
  try{
   const response=await fetch('/api/activity',{headers:{'X-ERP':'1'}});
   if(!response.ok)throw Error('Audit unavailable');
   const {events}=await response.json();
   const s=ERPCloud.state.user?.role==='admin'?await window.loadRequestHistory():{rows:[]};
   if(!document.querySelector('#activityTable'))return;
   verifiedEvents=events;requestEvents=s.rows.flatMap(r=>r.events.map(e=>({...e,section:'Requests',ref:'REQ-'+String(r.id).padStart(6,'0'),detail:[r.kind,e.reference].filter(Boolean).join(' · ')})));
   activityOutput();
  }catch{const n=document.querySelector('#activityWarning');if(n)n.textContent=auditText('Request history unavailable','تعذر تحميل سجل الطلبات')}
 },0);
 return `<div class="bar" style="flex-wrap:wrap">
 <label>${auditText('Search user, document or action','بحث بالمستخدم أو المستند أو العملية')}<input id="activityQuery" type="search" oninput="activityOutput('reset')"></label>
 <label>${auditText('From','من')}<input type="date" id="activityFrom" onchange="activityOutput('reset')"></label>
 <label>${auditText('To','إلى')}<input type="date" id="activityTo" onchange="activityOutput('reset')"></label>
 <button onclick="activityOutput('print')">${auditText('Print / PDF','طباعة / PDF')}</button></div>
 <p id="activityWarning"></p><div style="overflow:auto" id="activityTable">${activityOutput('initial')}</div>`;
}
function activityOutput(mode){
 const value=id=>mode==='initial'?'':document.getElementById(id)?.value||'';
 const query=value('activityQuery').trim().toLowerCase(),from=value('activityFrom'),to=value('activityTo');
 const H=auditText(['Date','Time (Riyadh)','Username','Section','Action','Reference','Details'],['التاريخ','الوقت (الرياض)','المستخدم','القسم','الإجراء','المرجع','التفاصيل']);
 const names={supplierTimesheets:'Supplier timesheets',customerTimesheets:'Customer timesheets',bills:'Vendor bills',invoices:'Invoices',suppliers:'Suppliers',customers:'Customers',journal:'Journal',employees:'Employees'};
 const rows=[...(verifiedEvents||S.audit||[]),...requestEvents].filter(Boolean).reverse().sort((a,b)=>String(b.at).localeCompare(String(a.at))).flatMap(a=>{
  const [day,time]=auditRiyadh(a.at).split(' ');
  if(from&&day<from||to&&day>to)return [];
  const legacy=a.action==='cloud save',sections=legacy?String(a.detail).split(/,\s*/).filter(k=>!['seq','hrNotices','calendarFired'].includes(k)):[a.section||''];
  if(!sections.length)return [];
  const row=[day,time||'',a.by||'—',sections.map(k=>Object.hasOwn(names,k)?names[k]:k.replace(/([a-z])([A-Z])/g,'$1 $2')).join(', '),legacy?auditText('Saved (legacy)','حفظ سابق'):a.action,a.ref||'',legacy?'':a.detail||''];
  return !query||row.join(' ').toLowerCase().includes(query)?[row]:[];
 });
 const title=auditText('Audit trail','سجل التدقيق')+' · '+rows.length;
 if(mode==='excel')return xlsDownload('audit-'+today()+'.xlsx','Audit',H,rows,[],{title,subtitle:S.company.nameEn});
 const pages=Math.max(1,Math.ceil(rows.length/50));
 activityPage=Math.min(pages-1,Math.max(0,mode==='reset'?0:activityPage+(mode==='next'?1:mode==='prev'?-1:0)));
 const subset=mode==='print'?rows:rows.slice(activityPage*50,activityPage*50+50);
 const table='<table class="data" style="width:100%;white-space:normal"><thead><tr>'+H.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+subset.map(r=>'<tr>'+r.map(c=>'<td style="white-space:normal;overflow-wrap:anywhere">'+esc(String(c??''))+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 if(mode==='print')return reportPrint('<h2>'+esc(S.company.nameEn)+' · '+esc(title)+'</h2>'+table);
 const html=`<div class="bar"><strong>${title}</strong><button onclick="activityOutput('prev')" ${activityPage?'':'disabled'}>‹</button> ${activityPage+1} / ${pages} <button onclick="activityOutput('next')" ${activityPage+1<pages?'':'disabled'}>›</button></div>`+table;
 if(mode==='initial')return html;
 document.querySelector('#activityTable').innerHTML=html;
}
