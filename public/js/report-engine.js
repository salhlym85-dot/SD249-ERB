/* Accounting reports: one calculation for the screen, the PDF and Excel (owner's reports file, 27 Dec 2026).
   No access to the ERP: it receives the chart of accounts and the journal entries. Amounts are whole halalas, so totals
   do not drift. Income and expense accounts start again with each financial year; the profit of earlier years that was
   not closed yet has its own line, so the trial balance and the balance sheet always balance.
   entry   {id,date,journal,memo,draft,partner,lines:[{account,debit,credit,partner,desc,center}]}   amounts in SAR
   account {code,name,type:'asset'|'contra'|'liability'|'equity'|'revenue'|'expense'}
   result  {cols:[[en,ar,isNumber]],rows:[{k,c,entry,account,draft}],kpis:[[en,ar,value]],check}      amounts in halalas */
(function(root){
 'use strict';
 const h=v=>Math.round((Number(v)||0)*100),PL=t=>t==='revenue'||t==='expense',DR=t=>t==='asset'||t==='expense';
 const pad=n=>String(n).padStart(2,'0');
 const dayBefore=d=>{const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()-1);return x.toISOString().slice(0,10);};
 // The same day one year earlier; 29 February becomes 28 February.
 const yearBefore=d=>{if(!d)return d;const y=Number(d.slice(0,4))-1,m=d.slice(5,7),last=new Date(Date.UTC(y,Number(m),0)).getUTCDate();return `${y}-${m}-${pad(Math.min(Number(d.slice(8,10)),last))}`;};
 // First day of the financial year that holds the date; the company's own start month is respected.
 const yearStart=(date,fy)=>{const md=/^\d{4}-\d{2}-\d{2}$/.test(fy||'')?fy.slice(5):'01-01',y=Number(date.slice(0,4));return date.slice(5)>=md?`${y}-${md}`:`${y-1}-${md}`;};
 // localeCompare with explicit options constructs a comparator repeatedly;
 // the stable collator applies exactly the same English numeric ordering.
 const numericEnglish=new Intl.Collator('en',{numeric:true});
 const byCode=(a,b)=>numericEnglish.compare(a.code,b.code);
 const names=(m,id)=>m.get(id)||id||'';

 // The entries a report reads: draft, journal and cost-center choices applied once, for every report.
 function lines(data,o){
  const out=[],J=o.journals?new Set(o.journals):null;
  for(const e of data.entries){
   if(e.draft&&o.moves!=='all'||!e.date||o.to&&e.date>o.to||J&&!J.has(e.journal))continue;
   for(const l of e.lines||[]){
    if(o.center&&l.center!==o.center)continue;
    const d=h(l.debit),c=h(l.credit);if(!d&&!c)continue;
    out.push({e,date:e.date,account:String(l.account),d,c,own:l.partner||'',partner:l.partner||e.partner||'',desc:l.desc||e.memo||''});
   }
  }
  return out;
 }
 const sorter=(o,data)=>(a,b)=>(o.sort==='journal'?a.e.journal.localeCompare(b.e.journal)||names(data.partners,a.partner).localeCompare(names(data.partners,b.partner)):0)||a.date.localeCompare(b.date)||numericEnglish.compare(String(a.e.id),String(b.e.id));
 const group=(list,key)=>{const m=new Map();for(const x of list){const k=key(x);if(!m.has(k))m.set(k,[]);m.get(k).push(x);}return m;};
 const add=(list,f)=>list.reduce((n,x)=>n+f(x),0);
 const NONE=['Without partner','بلا طرف'];
 const partnerName=(data,id,lang)=>id?names(data.partners,id):NONE[lang==='ar'?1:0];
 const partnersOf=(data,list,key='partner')=>[...group(list,x=>x[key])].sort(([a],[b])=>!a-!b||names(data.partners,a).localeCompare(names(data.partners,b)));

 // Opening, movement and closing of every account (debit less credit).
 function balances(data,o){
  const from=o.from||'',fy=from?yearStart(from,data.fyStart):'',map=new Map(data.accounts.map(a=>[a.code,{...a,open:0,d:0,c:0,used:false,list:[]}]));let earlier=0;
  for(const x of lines(data,o)){
   let a=map.get(x.account);if(!a){a={code:x.account,name:x.account,type:'asset',missing:true,open:0,d:0,c:0,used:false,list:[]};map.set(x.account,a);}
   if(from&&x.date<from){
    if(o.initial===false)continue;
    if(PL(a.type)&&x.date<fy){earlier+=x.d-x.c;continue;}
    a.open+=x.d-x.c;a.used=true;a.before=(a.before||[]);a.before.push(x);continue;
   }
   a.d+=x.d;a.c+=x.c;a.used=true;a.list.push(x);
  }
  for(const a of map.values())a.close=a.open+a.d-a.c;
  return {rows:[...map.values()].sort(byCode),earlier};
 }
 const visible=(o,a,b)=>o.display==='all'||(o.display==='nonzero'?!!a.close||!!b?.close:a.used||!!b?.used);
 const last=(o)=>({...o,from:yearBefore(o.from),to:yearBefore(o.to)});
 const change=(now,was)=>[now-was,was?((now-was)/Math.abs(was)*100).toFixed(1)+'%':'—'];
 const EARLIER=["Earlier years' profit (not yet closed)",'أرباح سنوات سابقة (لم تُقفل بعد)'];
 const L=(o,pair)=>pair[o.lang==='ar'?1:0];

 const R={};
 R.tb=function(data,o){
  const now=balances(data,o),was=o.compare?balances(data,last(o)):null,wasOf=new Map(was?.rows.map(a=>[a.code,a]));
  const cols=[['Code','الرمز'],['Account','الحساب'],['Opening debit','افتتاحي مدين',1],['Opening credit','افتتاحي دائن',1],['Debit','مدين',1],['Credit','دائن',1],['Closing debit','ختامي مدين',1],['Closing credit','ختامي دائن',1],...(was?[['Closing last year (debit − credit)','ختامي العام الماضي (مدين − دائن)',1],['Change','التغير',1]]:[])];
  const sides=n=>[Math.max(n,0),Math.max(-n,0)],rows=[],t=[0,0,0,0,0,0,0,0];
  const put=(k,code,name,a,b,extra={})=>rows.push({k,c:[code,name,...sides(a.open),a.d,a.c,...sides(a.close),...(was?[b?.close||0,a.close-(b?.close||0)]:[])],...extra});
  const total=(a,b)=>[...sides(a.open),a.d,a.c,...sides(a.close),b?.close||0,a.close-(b?.close||0)].forEach((v,i)=>{t[i]+=v;});
  for(const a of now.rows){
   const b=wasOf.get(a.code);total(a,b);if(!visible(o,a,b))continue;
   put('row',a.code,a.name,a,b,{account:a.code});
   if(o.byPartner)for(const [p,list] of partnersOf(data,[...(a.before||[]),...a.list])){
    const x={open:add(list.filter(l=>o.from&&l.date<o.from),l=>l.d-l.c),d:add(list.filter(l=>!o.from||l.date>=o.from),l=>l.d),c:add(list.filter(l=>!o.from||l.date>=o.from),l=>l.c)};x.close=x.open+x.d-x.c;
    const wl=b?[...(b.before||[]),...b.list].filter(l=>l.partner===p):[];
    if(list.some(l=>l.partner)||p)put('partner','',partnerName(data,p,o.lang),x,{close:add(wl,l=>l.d-l.c)});
   }
  }
  if(now.earlier||was?.earlier){const a={open:now.earlier,d:0,c:0,close:now.earlier},b={close:was?.earlier||0};total(a,b);put('row','',L(o,EARLIER),a,b);}
  rows.push({k:'grand',c:['',L(o,['Total','الإجمالي']),...t.slice(0,6),...(was?t.slice(6):[])]});
  const difference=t[2]-t[3]+t[0]-t[1];
  return {cols,rows,kpis:[['Closing debit','ختامي مدين',t[4]],['Closing credit','ختامي دائن',t[5]],['Difference','الفرق',t[4]-t[5]]],check:t[4]===t[5]&&!difference};
 };

 // Income and expense, and the balance sheet, share the same statement layout.
 function statement(o,sections,compare){
  const cols=[['Code','الرمز'],['Account','الحساب'],['Amount','المبلغ',1],...(compare?[['Last year','العام الماضي',1],['Change','التغير',1],['Change %','التغير %',1]]:[])];
  const cells=(now,was)=>[now,...(compare?[was,...change(now,was)]:[])],rows=[];
  for(const s of sections){
   if(s.title)rows.push({k:'section',c:[L(o,s.title),...Array(cols.length-1).fill('')]});
   for(const r of s.rows||[])rows.push({k:r.k||'row',c:[r.code||'',r.name,...cells(r.now,r.was||0)],account:r.account});
   rows.push({k:s.grand?'grand':'total',c:['',L(o,s.total),...cells(s.now,s.was||0)]});
  }
  return {cols,rows};
 }
 // value(account) is signed for its section; partners are shown below each account when asked for.
 function part(data,o,now,was,types,sign){
  const wasOf=new Map((was?.rows||[]).map(a=>[a.code,a])),rows=[];let n=0,w=0;
  for(const a of now.rows.filter(a=>types.includes(a.type))){
   const b=wasOf.get(a.code),v=sign*a.close,x=sign*(b?.close||0);n+=v;w+=x;if(!visible(o,a,b))continue;
   rows.push({code:a.code,name:a.name,now:v,was:x,account:a.code});
   if(o.byPartner)for(const [p,list] of partnersOf(data,[...(a.before||[]),...a.list]))if(p)rows.push({k:'partner',name:partnerName(data,p,o.lang),now:sign*add(list,l=>l.d-l.c),was:sign*add([...(b?.before||[]),...(b?.list||[])].filter(l=>l.partner===p),l=>l.d-l.c)});
  }
  return {rows,now:n,was:w};
 }
 R.is=function(data,o){
  const q={...o,initial:false},now=balances(data,q),was=o.compare?balances(data,last(q)):null;
  const inc=part(data,o,now,was,['revenue'],-1),exp=part(data,o,now,was,['expense'],1);
  const net=inc.now-exp.now,netWas=inc.was-exp.was;
  return {...statement(o,[{title:['Income','الإيرادات'],...inc,total:['Total income','إجمالي الإيرادات']},{title:['Expenses','المصروفات'],...exp,total:['Total expenses','إجمالي المصروفات']},{now:net,was:netWas,total:['Net profit','صافي الربح'],grand:true}],!!was),
   kpis:[['Income','الإيرادات',inc.now],['Expenses','المصروفات',exp.now],['Net profit','صافي الربح',net]],profit:net};
 };
 // Everything up to the date; profit of this financial year and of earlier years are separate lines of equity.
 R.bs=function(data,o){
  const run=to=>{const from=yearStart(to,data.fyStart),b=balances(data,{...o,from:'',to});let year=0,before=0;
   const pl=new Set(data.accounts.filter(a=>PL(a.type)).map(a=>a.code));
   for(const x of lines(data,{...o,to}))if(pl.has(x.account)){if(x.date>=from)year+=x.c-x.d;else before+=x.c-x.d;}
   return {b,year,before};};
  const now=run(o.to),was=o.compare?run(yearBefore(o.to)):null;
  const A=part(data,o,now.b,was?.b,['asset','contra'],1),Li=part(data,o,now.b,was?.b,['liability'],-1),E=part(data,o,now.b,was?.b,['equity'],-1);
  E.rows.push({name:L(o,EARLIER),now:now.before,was:was?.before||0},{name:L(o,["This year's profit",'ربح السنة الحالية']),now:now.year,was:was?.year||0});
  E.now+=now.before+now.year;E.was+=(was?.before||0)+(was?.year||0);
  return {...statement(o,[{title:['Assets','الأصول'],...A,total:['Total assets','إجمالي الأصول']},{title:['Liabilities','الخصوم'],...Li,total:['Total liabilities','إجمالي الخصوم']},{title:['Equity','حقوق الملكية'],...E,total:['Total equity','إجمالي حقوق الملكية']},
    {now:Li.now+E.now,was:Li.was+E.was,total:['Liabilities plus equity','الخصوم وحقوق الملكية'],grand:true}],!!was),
   kpis:[['Assets','الأصول',A.now],['Liabilities','الخصوم',Li.now],['Equity','حقوق الملكية',E.now]],check:A.now===Li.now+E.now,profit:now.year};
 };

 // Ledger lines with a running balance; used by the general ledger, the cash and bank book and the partner ledger.
 function ledger(data,o,blocks,cols,cell){
  const width=cols.length,rows=[],cmp=o.compare;let D=0,C=0,B=0,W=0;
  for(const s of blocks){
   if(s.section){rows.push({k:'section',c:[s.section,...Array(width-1).fill('')]});continue;}
   const blank=Array(width-(cmp?2:1)-1).fill('');
   rows.push({k:'head',c:[s.title,...blank,s.sign*s.open,...(cmp?['']:[])],account:s.account});
   const write=(list,run)=>{for(const x of list.sort(sorter(o,data))){run+=x.d-x.c;rows.push({k:'line',c:[...cell(x),x.d||'',x.c||'',s.sign*run,...(cmp?['']:[])],entry:x.e.id,draft:x.e.draft});}return run;};
   if(s.byPartner){
    for(const [p,all] of partnersOf(data,[...s.before,...s.list])){
     const early=x=>!!o.from&&x.date<o.from,open=add(all.filter(early),x=>x.d-x.c),list=all.filter(x=>!early(x));
     rows.push({k:'partner',c:[partnerName(data,p,o.lang),...blank,s.sign*open,...(cmp?['']:[])]});write(list,open);
    }
   }else write(s.list,s.open);
   const d=add(s.list,x=>x.d),c=add(s.list,x=>x.c),close=s.open+d-c;D+=d;C+=c;B+=s.sign*close;W+=s.sign*(s.was||0);
   rows.push({k:'total',c:[s.total,...Array(width-(cmp?4:3)-1).fill(''),d,c,s.sign*close,...(cmp?[s.sign*(s.was||0)]:[])]});
  }
  return {rows,D,C,B,W};
 }
 const tail=(o,pairs)=>[...pairs,...(o.compare?[['Closing last year','ختامي العام الماضي',1]]:[])];
 const entryCell=data=>x=>[x.date,x.e.id,names(data.partners,x.partner),x.desc];
 const closing=(o,name)=>L(o,['Total and closing balance ','الإجمالي والرصيد الختامي '])+name;
 function accountLedger(data,o,cols,pick){
  const P=o.partners?.length?new Set(o.partners):null,keep=P?{...data,entries:data.entries.map(e=>({...e,lines:(e.lines||[]).filter(l=>P.has(l.partner||e.partner||''))}))}:data;
  const now=balances(keep,o),was=o.compare?new Map(balances(keep,last(o)).rows.map(a=>[a.code,a])):null;
  const blocks=now.rows.filter(a=>pick(a)&&visible(o,a,was?.get(a.code))).map(a=>({title:`${a.code} · ${a.name}`,account:a.code,total:closing(o,a.code),sign:DR(a.type)?1:-1,open:a.open,before:a.before||[],list:a.list,byPartner:o.byPartner,was:was?.get(a.code)?.close||0}));
  return {blocks,...ledger(data,o,blocks,cols,entryCell(data))};
 }
 R.gl=function(data,o){
  const cols=tail(o,[['Date','التاريخ'],['Entry','القيد'],['Partner','الطرف'],['Description','البيان'],['Debit','مدين',1],['Credit','دائن',1],['Balance','الرصيد',1]]);
  const A=o.accounts?.length?new Set(o.accounts):null,g=accountLedger(data,A?{...o,display:o.display==='nonzero'?'nonzero':'all'}:o,cols,a=>!A||A.has(a.code));
  g.rows.push({k:'grand',c:[L(o,['Total','الإجمالي']),'','','',g.D,g.C,'',...(o.compare?['']:[])]});
  return {cols,rows:g.rows,kpis:[['Debit','مدين',g.D],['Credit','دائن',g.C],['Debit less credit','المدين ناقص الدائن',g.D-g.C]]};
 };
 R.cash=function(data,o){
  const cols=tail(o,[['Date','التاريخ'],['Entry','القيد'],['Partner','الطرف'],['Description','البيان'],['Money in','المقبوض',1],['Money out','المدفوع',1],['Balance','الرصيد',1]]);
  const codes=new Set(data.cash),g=accountLedger(data,o,cols,a=>codes.has(a.code));
  g.rows.push({k:'grand',c:[L(o,['All cash and bank accounts','كل حسابات النقد والبنوك']),'','','',g.D,g.C,g.B,...(o.compare?[g.W]:[])]});
  return {cols,rows:g.rows,kpis:[['Money in','المقبوض',g.D],['Money out','المدفوع',g.C],['Closing balance','الرصيد الختامي',g.B]]};
 };
 R.pl=function(data,o){
  const cols=tail(o,[['Date','التاريخ'],['Entry','القيد'],['Account','الحساب'],['Description','البيان'],['Debit','مدين',1],['Credit','دائن',1],['Balance','الرصيد',1]]);
  const P=o.partners?.length?new Set(o.partners):null,acc=new Map(data.accounts.map(a=>[a.code,a.name])),type=id=>data.types.get(id)||'',rows=[],blocks=[],sum={};
  const read=q=>lines(data,q).filter(x=>(!P||P.has(x.own))&&(data.receivable.includes(x.account)&&type(x.own)!=='vendor'||data.payable.includes(x.account)&&type(x.own)!=='customer'));
  const list=read(o),before=o.compare?read(last(o)):[];
  for(const [side,codes,title,sign] of [['customer',data.receivable,['Customers','العملاء'],1],['vendor',data.payable,['Vendors','الموردون'],-1]]){
   if(o.ptype&&o.ptype!==side)continue;
   const mine=list.filter(x=>codes.includes(x.account)),old=before.filter(x=>codes.includes(x.account)),part=[],current=new Set(mine);
   for(const [p,all] of partnersOf(data,[...mine,...old],'own')){
    const now=all.filter(x=>current.has(x)),open=now.filter(x=>o.from&&x.date<o.from),move=now.filter(x=>!o.from||x.date>=o.from);
    const opening=o.initial===false?0:add(open,x=>x.d-x.c),was=all.filter(x=>!current.has(x)&&(o.initial!==false||!o.from||x.date>=yearBefore(o.from)));
    if(!move.length&&!opening&&!was.length)continue;
    const name=partnerName(data,p,o.lang);part.push({title:name,total:closing(o,name),sign,open:opening,before:[],list:move,was:add(was,x=>x.d-x.c)});
   }
   if(part.length)blocks.push({section:L(o,title)},...part);
   const g=ledger(data,o,part,cols,()=>[]);sum[side]=g.B;
   if(part.length)blocks.push({side,sideTotal:g});
  }
  let D=0,C=0;
  for(const b of blocks){
   if(b.sideTotal){const g=b.sideTotal;D+=g.D;C+=g.C;rows.push({k:'grand',c:[L(o,b.side==='customer'?['All customers','كل العملاء']:['All vendors','كل الموردين']),'','','',g.D,g.C,g.B,...(o.compare?[g.W]:[])]});}
   else rows.push(...ledger(data,o,[b],cols,x=>[x.date,x.e.id,`${x.account} · ${acc.get(x.account)||''}`,x.desc]).rows);
  }
  return {cols,rows,kpis:[...(o.ptype==='vendor'?[]:[['Due from customers','المستحق على العملاء',sum.customer||0]]),...(o.ptype==='customer'?[]:[['Due to vendors','المستحق للموردين',sum.vendor||0]])]};
 };
 R.vatsum=function(data,o){
  const cols=[[o.byPartner?'Partner':'Journal',o.byPartner?'الطرف':'الدفتر'],['Debit','مدين',1],['Credit','دائن',1],['VAT','الضريبة',1],...(o.compare?[['Last year','العام الماضي',1]]:[])];
  const inPeriod=q=>lines(data,q).filter(x=>!q.from||x.date>=q.from),now=inPeriod(o),was=o.compare?inPeriod(last(o)):[],acc=new Map(data.accounts.map(a=>[a.code,a.name])),rows=[],net=[0,0];
  const key=x=>o.byPartner?x.partner:x.e.journal,label=k=>o.byPartner?partnerName(data,k,o.lang):`${k} · ${data.journals.get(k)||''}`;
  for(const [title,codes,sign,total] of [[['Output VAT (sales)','ضريبة المخرجات (المبيعات)'],data.vatOut,-1,['Total output VAT','إجمالي ضريبة المخرجات']],[['Input VAT (purchases)','ضريبة المدخلات (المشتريات)'],data.vatIn,1,['Total input VAT','إجمالي ضريبة المدخلات']]]){
   rows.push({k:'section',c:[L(o,title),...Array(cols.length-1).fill('')]});let D=0,C=0,W=0;
   for(const code of codes){
    const mine=now.filter(x=>x.account===code),old=was.filter(x=>x.account===code);if(!mine.length&&!old.length)continue;
    rows.push({k:'head',c:[`${code} · ${acc.get(code)||''}`,...Array(cols.length-1).fill('')],account:code});
    for(const k of [...new Set([...mine,...old].map(key))].sort((a,b)=>label(a).localeCompare(label(b)))){
     const x=mine.filter(l=>key(l)===k),y=old.filter(l=>key(l)===k),d=add(x,l=>l.d),c=add(x,l=>l.c),w=sign*add(y,l=>l.d-l.c);D+=d;C+=c;W+=w;
     rows.push({k:'row',c:[label(k),d,c,sign*(d-c),...(o.compare?[w]:[])]});
    }
   }
   const v=sign*(D-C);net[0]-=sign*v;net[1]-=sign*W;rows.push({k:'total',c:[L(o,total),D,C,v,...(o.compare?[W]:[])]});
   if(sign<0)net.out=v;else net.in=v;
  }
  rows.push({k:'grand',c:[L(o,['Net VAT payable','صافي الضريبة المستحقة']),'','',net[0],...(o.compare?[net[1]]:[])]});
  return {cols,rows,kpis:[['Output VAT','ضريبة المخرجات',net.out],['Input VAT','ضريبة المدخلات',net.in],['Net VAT payable','صافي الضريبة المستحقة',net[0]]]};
 };
 R.jr=function(data,o){
  const cols=[['Date','التاريخ'],['Entry','القيد'],['Account','الحساب'],['Partner','الطرف'],['Description','البيان'],['Debit','مدين',1],['Credit','دائن',1],...(o.compare?[['Debit last year','مدين العام الماضي',1]]:[])];
  const inPeriod=q=>lines(data,q).filter(x=>!q.from||x.date>=q.from),now=group(inPeriod(o),x=>x.e.journal),was=o.compare?group(inPeriod(last(o)),x=>x.e.journal):new Map(),acc=new Map(data.accounts.map(a=>[a.code,a.name])),rows=[],w=cols.length;let D=0,C=0,W=0;
  const x7=(...c)=>[...c,...(o.compare?['']:[])];
  for(const j of [...new Set([...now.keys(),...was.keys()])].sort()){
   const list=now.get(j)||[],old=add(was.get(j)||[],x=>x.d),name=`${j} · ${data.journals.get(j)||''}`;
   rows.push({k:'section',c:[name,...Array(w-1).fill('')]});
   const write=l=>{for(const x of l.sort(sorter(o,data)))rows.push({k:'line',c:x7(x.date,x.e.id,`${x.account} · ${acc.get(x.account)||''}`,names(data.partners,x.partner),x.desc,x.d||'',x.c||''),entry:x.e.id,draft:x.e.draft});};
   if(o.byPartner)for(const [p,l] of partnersOf(data,list)){rows.push({k:'partner',c:[partnerName(data,p,o.lang),...Array(w-1).fill('')]});write(l);}else write(list);
   const d=add(list,x=>x.d),c=add(list,x=>x.c);D+=d;C+=c;W+=old;rows.push({k:'total',c:[L(o,['Total ','إجمالي '])+name,'','','','',d,c,...(o.compare?[old]:[])]});
  }
  rows.push({k:'grand',c:[L(o,['Total','الإجمالي']),'','','','',D,C,...(o.compare?[W]:[])]});
  return {cols,rows,kpis:[['Debit','مدين',D],['Credit','دائن',C],['Difference','الفرق',D-C]],check:o.center?undefined:D===C};
 };
 const api={run:(kind,data,options)=>R[kind](data,options),kinds:Object.keys(R),yearBefore,yearStart,dayBefore};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ReportEngine=api;
})(globalThis);
