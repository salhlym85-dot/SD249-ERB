/* Timesheet day tools: select days, copy the previous day, fill hours, clear. One equipment or worker card at a time. */
function tsxBulkBar(){
  const b=(fn,en,ar)=>`<button type="button" class="ghost" onclick="${fn}">${esc(tsxL(en,ar))}</button>`;
  const n=(cls,en,ar)=>`<input type="number" class="${cls}" min="0" step="0.01" inputmode="decimal" placeholder="${esc(tsxL('Hours','ساعات'))}" aria-label="${esc(tsxL(en,ar))}" oninput="event.stopPropagation()">`;
  return `<div class="tsx-bulk"><label class="tsx-check"><input type="checkbox" class="tsx-pick-all" onchange="tsxPickAll(this)"> ${esc(tsxL('Select all days','تحديد كل الأيام'))}</label>
    ${b('tsxCopyPrevious(this)','Copy previous day','نسخ اليوم السابق')}
    <span class="tsx-fill">${n('tsx-bulk-reg','Regular hours to fill','الساعات العادية')}${b("tsxFill(this,'reg')",'Fill regular','تعبئة العادي')}</span>
    <span class="tsx-fill">${n('tsx-bulk-ot','Overtime hours to fill','الساعات الإضافية')}${b("tsxFill(this,'ot')",'Fill overtime','تعبئة الإضافي')}</span>
    ${b('tsxClearDays(this)','Clear selected','مسح المحدد')}</div>`;
}
function tsxPickAll(box){box.closest('.tsx-row').querySelectorAll('.tsx-pick').forEach(c=>{c.checked=box.checked;});}
// Days picked in this card. Days after the release date are automatic and are never changed here.
function tsxPicked(row){
  const days=[...row.querySelectorAll('.tsx-day')].filter(d=>d.querySelector('.tsx-pick').checked);
  if(!days.length){toast(tsxL('Select one or more days first.','حدد يوماً أو أكثر أولاً.'),true);return [];}
  return days.filter(d=>!d.querySelector('.tsx-status').disabled);
}
const tsxDayValue=d=>({state:d.querySelector('.tsx-status').value,reg:d.querySelector('.tsx-regular').value,on:d.querySelector('.tsx-ot-toggle').checked,ot:d.querySelector('.tsx-ot').value});
const tsxDayHasInfo=v=>v.state!=='work'||v.reg!==''||v.on&&v.ot!=='';
// Typed information is replaced only after the user confirms.
function tsxConfirmOverwrite(count){return !count||confirm(tsxL(`${count} selected day(s) already have information. Replace it?`,`يوجد بيانات في ${count} من الأيام المحددة. هل تريد استبدالها؟`));}
function tsxBulkDone(f){tsxUpdate(f);f.dispatchEvent(new Event('input',{bubbles:true}));}
function tsxCopyPrevious(btn){
  const row=btn.closest('.tsx-row'),f=btn.form,all=[...row.querySelectorAll('.tsx-day')],picked=tsxPicked(row).filter(d=>all.indexOf(d)>0);
  if(!picked.length){if(row.querySelector('.tsx-pick:checked'))toast(tsxL('There is no previous day to copy.','لا يوجد يوم سابق للنسخ.'),true);return;}
  // Work out the result first, in date order, so that several days in a row carry the same entry forward.
  const next=new Map();
  for(const day of picked){const prev=all[all.indexOf(day)-1];if(prev.querySelector('.tsx-status').disabled)continue;next.set(day,next.get(prev)||tsxDayValue(prev));}
  const differs=(a,b)=>a.state!==b.state||a.reg!==b.reg||(a.on?a.ot:'')!==(b.on?b.ot:'');
  if(!tsxConfirmOverwrite([...next].filter(([d,v])=>{const old=tsxDayValue(d);return tsxDayHasInfo(old)&&differs(old,v);}).length))return;
  for(const [d,v] of next){d.querySelector('.tsx-status').value=v.state;d.querySelector('.tsx-regular').value=v.reg;d.querySelector('.tsx-ot-toggle').checked=v.on;d.querySelector('.tsx-ot').value=v.ot;delete d.dataset.stash;}
  tsxBulkDone(f);
}
function tsxFill(btn,kind){
  const row=btn.closest('.tsx-row'),f=btn.form,input=row.querySelector('.tsx-bulk-'+kind),x=Number(input.value);
  if(input.value===''||!Number.isFinite(x)||x<0||Math.abs(x*100-Math.round(x*100))>1e-6||kind==='ot'&&x<=0)return toast(tsxL('Enter the hours to fill (up to two decimals).','أدخل عدد الساعات (حتى منزلتين عشريتين).'),true);
  const picked=tsxPicked(row),days=picked.filter(d=>tsxHasHours(d.querySelector('.tsx-status').value));
  const has=d=>{const v=tsxDayValue(d),old=kind==='reg'?v.reg:(v.on?v.ot:'');return old!==''&&Number(old)!==x;};
  if(!tsxConfirmOverwrite(days.filter(has).length))return;
  if(kind==='ot'&&days.length)f.elements.overtimeEnabled.checked=true;
  days.forEach(d=>{if(kind==='reg')d.querySelector('.tsx-regular').value=input.value;else{d.querySelector('.tsx-ot-toggle').checked=true;d.querySelector('.tsx-ot').value=input.value;}});
  if(picked.length>days.length)toast(tsxL(`${picked.length-days.length} day(s) skipped: Breakdown, No work or Released take no hours.`,`تم تخطي ${picked.length-days.length} يوم: لا تُسجل ساعات لأيام التعطل أو عدم العمل أو الإرجاع.`));
  tsxBulkDone(f);
}
function tsxClearDays(btn){
  const row=btn.closest('.tsx-row'),f=btn.form,picked=tsxPicked(row);if(!picked.length)return;
  if(!tsxConfirmOverwrite(picked.filter(d=>tsxDayHasInfo(tsxDayValue(d))).length))return;
  picked.forEach(d=>{d.querySelector('.tsx-status').value='work';d.querySelector('.tsx-regular').value='';d.querySelector('.tsx-ot-toggle').checked=false;d.querySelector('.tsx-ot').value='';delete d.dataset.stash;});
  tsxBulkDone(f);
}
