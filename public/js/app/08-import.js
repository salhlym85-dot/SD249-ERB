/* ---------- import (CSV always; Excel .xlsx via SheetJS when online) ---------- */
const TEMPLATES={
  bills:{h:['supplier','supplier_invoice_no','bill_date','description','quantity','unit_price','account_code','vat_category','exemption_reason','note'],
    ex:[['Sample Supplier','BILL-EXAMPLE-01','2026-01-05','Equipment rental','1','1000','5200','S','','']]},
  bank:{h:['date','description','reference','amount','account_code'],ex:[['2026-01-05','Customer payment ABC','TRX-1001','12500',''],['2026-01-06','Fuel purchase','TRX-1002','-850','5010']]},
  coa:{h:['code','name','type','active'],ex:[['6000','Sample expense','expense','yes']]},
  customers:{h:['name','name_ar','vat_no','city','terms_days'],ex:[['Sample Customer','','','Riyadh','30']]},
  suppliers:{h:['name','name_ar','vat_no','city','terms_days'],ex:[['Sample Supplier','','','Jeddah','30']]},
  items:{h:['code','name','name_ar','account_code','vat_category','exemption_reason','unit_price','unit'],ex:[['RENT-CR150','Crane 150t rental','','4000','S','','12000','month']]},
  assets:{h:['name','acquisition_date','cost','salvage','life_years','paid_from'],ex:[['Forklift 3t','2026-02-01','85000','8500','5','1100']]},
  employees:{h:['name','name_ar','identity_type','identity_no','nationality','hire_date','basic','housing','transport','other','job_title','department','mobile','email','iban','iqama_expiry','exit_reentry_expiry'],ex:[['Mohammed Al Harbi','محمد الحربي','Saudi National ID','1012345678','Saudi','2026-01-01','6000','1500','500','0','Site supervisor','Operations','0501234567','','SA0000000000000000000000','',''],['Ramesh Kumar','','Iqama','2123456789','Indian','2026-02-15','3500','875','300','0','Crane operator','Operations','0559876543','','','2027-06-30','2027-01-31']]},
  journal:{h:['entry_ref','date','memo','account_code','line_memo','debit','credit'],
    ex:[['OB-1','2026-01-01','Opening balances','1100','','50000',''],['OB-1','2026-01-01','Opening balances','3000','','','50000']]}
};
const IMPORT_LABEL={bank:'Bank and cash statements (Excel or CSV)',bills:'Vendor bills (Excel or CSV)',coa:'Chart of accounts',customers:'Customers',suppliers:'Suppliers',items:'Items & services',assets:'Fixed assets',journal:'Journal entries (opening balances, adjustments)',employees:'Employees (HR employee master)'};
const csvCell=v=>{const s=String(v??'');return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;};
function downloadTemplate(kind){
  const t=TEMPLATES[kind];
  if(!Array.isArray(t?.h))return toast('Select a supported import type',true);
  const text=[t.h.join(','),...t.ex.map(r=>r.map(csvCell).join(','))].join('\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\ufeff'+text],{type:'text/csv;charset=utf-8'})); a.download=`template-${kind}.csv`; a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function parseCsv(text){
  const rows=[]; let row=[], cell='', q=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(q){ if(c==='"'){ if(text[i+1]==='"'){cell+='"';i++;} else q=false; } else cell+=c; }
    else if(c==='"') q=true;
    else if(c===','){ row.push(cell); cell=''; }
    else if(c==='\n'||c==='\r'){ if(c==='\r'&&text[i+1]==='\n') i++; row.push(cell); rows.push(row); row=[]; cell=''; }
    else cell+=c;
  }
  if(cell!==''||row.length){ row.push(cell); rows.push(row); }
  return rows.filter(r=>r.some(x=>String(x).trim()!==''));
}
const normKey=k=>String(k).trim().toLowerCase().replace(/[\s-]+/g,'_');
function toObjects(matrix){
  const [head,...body]=matrix; const keys=head.map(normKey);
  return body.map(r=>Object.fromEntries(keys.map((k,i)=>[k,r[i]===undefined||r[i]===null?'':r[i]])));
}
const excelDate=v=>{
  if(typeof v==='number'){const d=new Date(Math.round((v-25569)*86400000));return d.toISOString().slice(0,10);}
  return String(v||'').trim();
};
const validDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(new Date(s+'T00:00:00'));

async function inflateRaw(data){
  const ds=new DecompressionStream('deflate-raw');
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer());
}
// reads the zip container of an .xlsx file: name -> bytes
async function unzipEntries(buf){
  const u8=new Uint8Array(buf), dv=new DataView(buf);
  let e=-1;
  for(let i=u8.length-22;i>=Math.max(0,u8.length-65557);i--){ if(dv.getUint32(i,true)===0x06054b50){e=i;break;} }
  if(e<0) throw new Error('This is not a valid Excel (.xlsx) file.');
  const count=dv.getUint16(e+10,true), cdOff=dv.getUint32(e+16,true), files={};
  let p=cdOff;
  for(let n=0;n<count;n++){
    if(dv.getUint32(p,true)!==0x02014b50) throw new Error('The Excel file is damaged.');
    const method=dv.getUint16(p+10,true), csize=dv.getUint32(p+20,true);
    const nlen=dv.getUint16(p+28,true), xlen=dv.getUint16(p+30,true), clen=dv.getUint16(p+32,true), lho=dv.getUint32(p+42,true);
    const name=new TextDecoder().decode(u8.subarray(p+46,p+46+nlen));
    const start=lho+30+dv.getUint16(lho+26,true)+dv.getUint16(lho+28,true);
    const data=u8.subarray(start,start+csize);
    files[name]=method===0?data:method===8?await inflateRaw(data):null;
    p+=46+nlen+xlen+clen;
  }
  return files;
}
// first sheet of an .xlsx file as rows of values (numbers stay numbers, text from shared strings)
async function readXlsxMatrix(buf){
  const f=await unzipEntries(buf), dec=new TextDecoder();
  const xml=n=>f[n]?new DOMParser().parseFromString(dec.decode(f[n]),'application/xml'):null;
  const sst=[], ss=xml('xl/sharedStrings.xml');
  if(ss) [...ss.getElementsByTagName('si')].forEach(si=>sst.push([...si.getElementsByTagName('t')].map(t=>t.textContent).join('')));
  const wb=xml('xl/workbook.xml'), rels=xml('xl/_rels/workbook.xml.rels');
  let target='xl/worksheets/sheet1.xml';
  const first=wb&&wb.getElementsByTagName('sheet')[0];
  if(first&&rels){
    const rid=first.getAttribute('r:id')||first.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
    const rel=[...rels.getElementsByTagName('Relationship')].find(r=>r.getAttribute('Id')===rid);
    if(rel){ const t=rel.getAttribute('Target'); target=t.startsWith('/')?t.slice(1):'xl/'+t; }
  }
  const sh=xml(target);
  if(!sh) throw new Error('The first sheet of this Excel file could not be read.');
  const colOf=ref=>{ let c=0; for(const ch of ref.replace(/\d+/g,'')) c=c*26+(ch.charCodeAt(0)-64); return c-1; };
  const rows=[];
  for(const row of sh.getElementsByTagName('row')){
    const r=[];
    for(const c of row.getElementsByTagName('c')){
      const t=c.getAttribute('t'), v=c.getElementsByTagName('v')[0];
      let val='';
      if(t==='s') val=sst[Number(v&&v.textContent)]??'';
      else if(t==='inlineStr') val=[...c.getElementsByTagName('t')].map(x=>x.textContent).join('');
      else if(t==='str'||t==='e'||t==='b') val=v?v.textContent:'';
      else if(v) val=Number(v.textContent);
      r[colOf(c.getAttribute('r')||'A1')]=val;
    }
    rows.push(Array.from({length:r.length},(_,k)=>r[k]===undefined?'':r[k]));
  }
  // A list downloaded from this ERP has a letterhead above its headings: read from the headings down.
  const mark=wb&&[...wb.getElementsByTagName('definedName')].find(n=>n.getAttribute('name')==='SumouListHeader'),from=mark?Number(mark.textContent):0;
  if(from>1){const at=[...sh.getElementsByTagName('row')].findIndex(r=>Number(r.getAttribute('r'))===from);if(at>0)return rows.slice(at);}
  return rows;
}
function readImportFile(file,cb){
  if(/\.xls$/i.test(file.name)) return cb(new Error('Old .xls files are not supported. Save the file as .xlsx or CSV and upload it again.'));
  const isX=/\.xlsx$/i.test(file.name);
  const reader=new FileReader();
  reader.onload=()=>{
    if(isX){
      readXlsxMatrix(reader.result).then(m=>cb(null,toObjects(m.filter(r=>r.some(x=>String(x).trim()!==''))))).catch(err=>cb(err));
      return;
    }
    try{ cb(null,toObjects(parseCsv(String(reader.result).replace(/^\ufeff/,'')).filter(r=>r.some(x=>String(x).trim()!==''))));}catch(err){cb(err);}
  };
  if(isX) reader.readAsArrayBuffer(file); else reader.readAsText(file);
}
// several files of one bank (same columns) are read together
function readImportFileAsync(file){ return new Promise((res,rej)=>readImportFile(file,(err,rows)=>err?rej(err):res(rows))); }
async function loadImportFiles(kind,files){
  const list=[...(files||[])];
  if(!list.length) return;
  if(kind!=='bank') return loadImportFile(kind,list[0]);
  try{
    let headers=null, all=[];
    for(const f of list){
      const rows=await readImportFileAsync(f);
      const h=Object.keys(rows[0]||{}).filter(x=>x!=='');
      if(headers&&h.join('|')!==headers.join('|')) throw new Error(`${f.name} has different columns. Upload files with the same layout together, and import other layouts separately.`);
      headers=h; all=all.concat(rows);
    }
    importState={kind,headers:headers||[],rows:all,files:list.map(f=>f.name)};
    pendingImport=null; render();
  }catch(err){ toast(err.message,true); }
}

let pendingImport=null;
// one row = one bank or cash movement; the journal's ledger account is one side, the other side is the row's account or the default
function checkBankImport(rows){
  const errs=[], plan=[], skipped=[], seen={};
  const g=(r,k)=>String(r[k]??'').trim();
  const bad=(i,msg)=>errs.push(`Row ${i+2}: ${msg}`);
  const cfg=importState.bank||{}, mp=importState.mapped||{};
  const J=(S.journals||[]).find(j=>j.code===cfg.journal);
  if(!rows.length) return {errs:['The file has no data rows.'],plan,skipped};
  if(!J) return {errs:['Choose a bank or cash journal.'],plan,skipped};
  if(!(J.type==='bank'||J.type==='cash')) return {errs:[`${J.name} is not a bank or cash journal.`],plan,skipped};
  if(!J.account||!acc(J.account)) return {errs:[`${J.name} has no ledger account. Link one in Configuration > Journals first.`],plan,skipped};
  if(!mp.hasAmount&&!mp.hasIn&&!mp.hasOut) return {errs:['Choose the Amount column, or the Money in / Money out columns.'],plan,skipped};
  const num=v=>{ if(typeof v==='number') return v; const t=String(v).trim(); const neg=/^\(.*\)$/.test(t); const n=Number(t.replace(/[()\s]/g,'')); return neg?-n:n; };
  rows.forEach((r,i)=>{
    const date=excelDate(r.date);
    if(!validDate(date)) return bad(i,'date must be a valid date (YYYY-MM-DD or an Excel date)');
    let amt;
    if(mp.hasAmount&&String(r.amount).trim()!==''){ amt=num(r.amount); }
    else { amt=num(r.money_in||0)-num(r.money_out||0); }
    if(!isFinite(amt)) return bad(i,'amount is not a number');
    amt=r2(amt);
    if(!amt) return bad(i,'amount is zero');
    const off=g(r,'account_code')||cfg.offset;
    if(!acc(off)||acc(off).active===false) return bad(i,`other-side account ${off||'(blank)'} is missing or inactive`);
    if(off===J.account) return bad(i,'other-side account is the same as the bank or cash account');
    const lk=lockFor('IMP',date);
    if(lk) return bad(i,`period is locked up to ${lk.date} (${lk.name} lock)`);
    const ref=g(r,'reference'), desc=g(r,'description');
    const memo=(desc||'Bank statement line')+(ref?` · ref ${ref}`:'');
    const key=[J.code,date,amt.toFixed(2),ref||desc].join('|').toLowerCase();
    seen[key]=(seen[key]||0)+1;
    if(seen[key]<=((S.importKeys||{})[key]||0)){ skipped.push(i+2); return; }
    const lines=amt>0?[{account:J.account,debit:amt,credit:0},{account:off,debit:0,credit:amt}]
                      :[{account:off,debit:-amt,credit:0},{account:J.account,debit:0,credit:-amt}];
    plan.push({date,memo,lines,journal:J.code,key});
  });
  return {errs,plan,skipped};
}
// Employees: the same rules as the Employee Master form. Expiry details are required for expatriates only.
function checkEmployeeImport(rows){
  const errs=[], plan=[];
  const g=(r,k)=>String(r[k]??'').trim();
  const bad=(i,msg)=>errs.push(`Row ${i+2}: ${msg}`);
  if(!rows.length) errs.push('The file has no data rows.');
  const typeOf=v=>{ const x=String(v||'').toLowerCase().replace(/[^a-z]/g,''); if(['nid','saudinationalid','nationalid','saudi','saudiid','id'].includes(x)) return 'nid'; if(['iqama','expat','expatriate','residentid'].includes(x)) return 'iqama'; return ''; };
  const dt=v=>{ if(typeof v==='number') return excelDate(v); const s=String(v??'').trim(); const m=s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/); return m?`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`:s; };
  const seen=new Set();
  rows.forEach((r,i)=>{
    if(!g(r,'name')&&!g(r,'identity_no')) return; // blank or totals line (the HR Excel export ends with a Total row)
    const name=g(r,'name'); if(!name) return bad(i,'name is required');
    const type=typeOf(r.identity_type); if(!type) return bad(i,'identity type must be Saudi National ID or Iqama');
    const identityNo=g(r,'identity_no');
    if(!validIdNo(type,identityNo)) return bad(i,type==='nid'?'National ID must be 10 digits and start with 1':'Iqama number must be 10 digits and start with 2');
    const dup=S.employees.find(x=>x.identityNo===identityNo);
    if(dup){
      const hd=g(r,'hire_date')===''?'':dt(r.hire_date);
      if(!dup.hireDate&&hd&&validDate(hd)){ if(seen.has(identityNo)) return bad(i,`identity number ${identityNo} appears more than once in the file`); seen.add(identityNo); plan.push({upd:dup,hireDate:hd,d:{name:dup.name,identityNo,nationality:dup.nationality,hireDate:hd,basic:dup.basic,note:'joining date added to existing employee'}}); return; }
      return bad(i,`identity number ${identityNo} is already registered to ${dup.name} (${dup.no})`);
    }
    if(seen.has(identityNo)) return bad(i,`identity number ${identityNo} appears more than once in the file`);
    seen.add(identityNo);
    const nationality=g(r,'nationality'); if(!nationality) return bad(i,'nationality is required');
    const hireDate=g(r,'hire_date')===''?'':dt(r.hire_date); if(hireDate&&!validDate(hireDate)) return bad(i,'joining date must be a valid date (YYYY-MM-DD or DD/MM/YYYY), or left blank');
    const basic=r2(Number(g(r,'basic'))); if(!(basic>0)) return bad(i,'basic salary must be a positive number');
    const n=k=>{ const v=g(r,k); return v===''?0:r2(Number(v)); };
    const housing=n('housing'), transport=n('transport'), other=n('other');
    if(![housing,transport,other].every(x=>x>=0)) return bad(i,'allowances must be zero or more');
    const mobile=g(r,'mobile'), email=g(r,'email'), iban=g(r,'iban').replace(/\s+/g,'').toUpperCase();
    let iqamaExpiry='', exitReentryExpiry='';
    if(type==='iqama'){
      iqamaExpiry=dt(r.iqama_expiry); exitReentryExpiry=dt(r.exit_reentry_expiry);
      if(!validDate(iqamaExpiry)) return bad(i,'Iqama expiry date is required for expatriates');
      if(exitReentryExpiry&&!validDate(exitReentryExpiry)) return bad(i,'exit/re-entry visa expiry date is not a valid date (leave it blank until the visa is issued)');
      if(!mobile) return bad(i,'mobile number is required for expatriates');
    }
    if(mobile&&!/^\+?\d[\d ]{7,17}$/.test(mobile)) return bad(i,'mobile number looks invalid (8 to 18 digits, optional +)');
    if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(i,'email address looks invalid');
    if(iban&&!/^[A-Z0-9]{15,34}$/.test(iban)) return bad(i,'IBAN must contain 15 to 34 letters or digits');
    plan.push({d:{name,nameAr:g(r,'name_ar'),identityType:type,identityNo,nationality,hireDate,basic,housing,transport,other,
      jobTitle:g(r,'job_title'),department:g(r,'department'),mobile,email,iban,iqamaExpiry,exitReentryExpiry}});
  });
  return {errs,plan};
}
function openEmployeeImport(){ importState={kind:'employees',headers:[],rows:[]}; pendingImport=null; go('imp'); }
function checkImport(kind,rows){
  if(kind==='bank') return checkBankImport(rows);
  if(kind==='bills') return checkBillImport(rows);
  if(kind==='employees') return checkEmployeeImport(rows);
  const errs=[], plan=[];
  const g=(r,k)=>String(r[k]??'').trim();
  const bad=(i,msg)=>errs.push(`Row ${i+2}: ${msg}`);
  if(!rows.length) errs.push('The file has no data rows.');
  if(kind==='coa'){
    const seen=new Set();
    rows.forEach((r,i)=>{
      const code=g(r,'code'), rawType=g(r,'type').toLowerCase(), act=g(r,'active').toLowerCase();
      const type=OTYPES.find(label=>label.toLowerCase()===rawType)||rawType;
      if(!/^\d{4,6}$/.test(code)) return bad(i,'code must be 4–6 digits');
      if(acc(code)) return bad(i,`account ${code} already exists (edit it in Chart of accounts)`);
      if(seen.has(code)) return bad(i,`duplicate code ${code} in file`);
      seen.add(code);
      if(!g(r,'name')) return bad(i,'name is required');
      const cls=OTYPE_CLASS[type]?classFor(type,null):type;
      if(!TYPES[cls]) return bad(i,`type must be an account type from the chart (such as Bank and Cash or Expenses) or one of ${Object.keys(TYPES).join(', ')}`);
      plan.push({code,name:g(r,'name'),type:cls,otype:OTYPE_CLASS[type]?type:undefined,active:act!=='no'});
    });
  }
  if(kind==='customers'||kind==='suppliers'){
    const list=kind==='customers'?S.customers:S.suppliers, names=new Set(list.map(p=>p.name.toLowerCase()));
    rows.forEach((r,i)=>{
      const name=g(r,'name'), vat=g(r,'vat_no'), terms=g(r,'terms_days')||'30';
      if(!name) return bad(i,'name is required');
      if(names.has(name.toLowerCase())) return bad(i,`"${name}" already exists`);
      names.add(name.toLowerCase());
      if(vat&&!validVat(vat)) return bad(i,`VAT number "${vat}" must be 15 digits, starting and ending with 3`);
      if(!(Number(terms)>=0)) return bad(i,'terms_days must be a number');
      plan.push({name,nameAr:g(r,'name_ar'),vatNo:vat,city:g(r,'city'),terms:Number(terms)});
    });
  }
  if(kind==='items'){
    const codes=new Set(S.items.map(x=>x.code));
    rows.forEach((r,i)=>{
      const code=g(r,'code'), a=acc(g(r,'account_code')), cat=(g(r,'vat_category')||'S').toUpperCase(), reason=g(r,'exemption_reason');
      if(!code) return bad(i,'code is required');
      if(codes.has(code)) return bad(i,`item code ${code} already exists`);
      codes.add(code);
      if(!g(r,'name')) return bad(i,'name is required');
      if(!a||!['revenue','expense'].includes(a.type)||a.active===false) return bad(i,'account_code must be an active revenue or expense account');
      if(!CAT[cat]) return bad(i,'vat_category must be S, Z, E or O');
      if(cat!=='S'&&!/^VATEX-/.test(reason)) return bad(i,'non-standard VAT needs an exemption_reason starting with VATEX-');
      if(!(Number(g(r,'unit_price')||0)>=0)) return bad(i,'unit_price must be a number ≥ 0');
      plan.push({id:uid('item'),code,name:g(r,'name'),nameAr:g(r,'name_ar'),account:a.code,cat,reason:cat==='S'?'':reason,
        price:r2(Number(g(r,'unit_price')||0)),unit:g(r,'unit')||'EA'});
    });
  }
  if(kind==='assets'){
    rows.forEach((r,i)=>{
      const date=excelDate(r.acquisition_date), cost=r2(Number(r.cost)), salv=r2(Number(r.salvage)||0), life=Number(r.life_years), pf=g(r,'paid_from');
      if(!g(r,'name')) return bad(i,'name is required');
      if(!validDate(date)) return bad(i,'acquisition_date must be YYYY-MM-DD');
      if(!(cost>0)) return bad(i,'cost must be positive (excl. VAT)');
      if(salv<0||salv>=cost) return bad(i,'salvage must be ≥ 0 and below cost');
      if(!(life>0)) return bad(i,'life_years must be positive');
      if(!['1000','1100','2000'].includes(pf)) return bad(i,'paid_from must be 1000, 1100 or 2000');
      plan.push({name:g(r,'name'),date,cost,salvage:salv,life,payFrom:pf});
    });
  }
  if(kind==='journal'){
    const groups=new Map();
    rows.forEach((r,i)=>{
      const ref=g(r,'entry_ref')||`ROW${i+2}`;
      if(!groups.has(ref)) groups.set(ref,{ref,date:excelDate(r.date),memo:g(r,'memo'),lines:[],rows:[]});
      groups.get(ref).lines.push({account:g(r,'account_code'),desc:g(r,'line_memo'),debit:Number(r.debit)||0,credit:Number(r.credit)||0});
      groups.get(ref).rows.push(i+2);
    });
    groups.forEach(gp=>{
      const at=gp.rows[0]-2;
      if(!validDate(gp.date)) return bad(at,`entry ${gp.ref}: date must be YYYY-MM-DD`);
      if(!gp.memo) return bad(at,`entry ${gp.ref}: memo is required`);
      const bad1=gp.lines.find(l=>!acc(l.account)||acc(l.account).active===false);
      if(bad1) return bad(at,`entry ${gp.ref}: account ${bad1.account||'(blank)'} is missing or inactive`);
      if(gp.lines.some(l=>l.debit<0||l.credit<0||(l.debit&&l.credit))) return bad(at,`entry ${gp.ref}: each line needs a debit OR a credit, not negative`);
      const dr=sum(gp.lines,'debit'), cr=sum(gp.lines,'credit');
      if(Math.abs(dr-cr)>0.005) return bad(at,`entry ${gp.ref} does not balance (debits ${fmt(dr)}, credits ${fmt(cr)})`);
      plan.push({date:gp.date,memo:gp.memo,lines:gp.lines});
    });
  }
  return {errs,plan};
}
/* Flexible import: the user's own file is read as it is, and each field is mapped to one of its columns.
   The mapped rows then go through the same checks as the template format. */
const IMPORT_FIELDS={
  bank:[['date','Date',1],['description','Description'],['reference','Reference'],['amount','Amount (+ money in, − money out)'],
    ['money_in','Money in (if no Amount column)'],['money_out','Money out (if no Amount column)'],['account_code','Other-side account code (optional, overrides the default)']],
  coa:[['code','Account code',1],['name','Account name',1],['type','Type (Odoo type such as Bank and Cash or Expenses, or asset, contra, liability, equity, revenue, expense)',1],['active','Active? (yes / no)']],
  customers:[['name','Customer name',1],['name_ar','Arabic name'],['vat_no','VAT number (15 digits)'],['city','City'],['terms_days','Payment terms (days)']],
  suppliers:[['name','Supplier name',1],['name_ar','Arabic name'],['vat_no','VAT number (15 digits)'],['city','City'],['terms_days','Payment terms (days)']],
  items:[['code','Item code',1],['name','Item name',1],['name_ar','Arabic name'],['account_code','Revenue or expense account code',1],
    ['vat_category','VAT category (S, Z, E or O)'],['exemption_reason','Exemption reason (VATEX-…)'],['unit_price','Unit price'],['unit','Unit']],
  assets:[['name','Asset name',1],['acquisition_date','Acquisition date',1],['cost','Cost (excl. VAT)',1],['salvage','Salvage value'],
    ['life_years','Life (years)',1],['paid_from','Paid from (1000, 1100 or 2000)',1]],
  bills:[['supplier','Supplier (exact name in Suppliers)',1],['supplier_invoice_no','Supplier invoice number',1],['bill_date','Bill date',1],
    ['description','Line description',1],['quantity','Quantity',1],['unit_price','Unit price (excl. VAT)',1],['account_code','Account code (any active account)',1],
    ['vat_category','VAT category (S, Z, E or O)'],['exemption_reason','Exemption reason (VATEX-…)'],['note','Note']],
  employees:[['name','Name (English)',1],['name_ar','Name (Arabic)'],['identity_type','Identity type (Saudi National ID or Iqama)',1],['identity_no','Identity number (10 digits)',1],['nationality','Nationality',1],['hire_date','Joining date (optional; YYYY-MM-DD or DD/MM/YYYY)'],['basic','Basic salary',1],['housing','Housing allowance'],['transport','Transportation allowance'],['other','Other allowances'],['job_title','Designation'],['department','Department'],['mobile','Mobile (required for expatriates)'],['email','Email'],['iban','Bank IBAN'],['iqama_expiry','Iqama expiry date (required for expatriates)'],['exit_reentry_expiry','Exit/re-entry visa expiry (required for expatriates)']],
  journal:[['entry_ref','Entry reference (rows with the same reference form one entry)'],['date','Date',1],['memo','Memo',1],
    ['account_code','Account code',1],['line_memo','Line memo'],['debit','Debit'],['credit','Credit']]
};
const IMPORT_SYN={amount:['amount','value','transaction_amount','net_amount','net'],money_in:['money_in','in','deposit','deposits','received','credit_in'],
  money_out:['money_out','out','withdrawal','withdrawals','paid','payments','debit_out'],description:['description','narration','details','particulars','payee','remarks','transaction_details'],
  reference:['reference','ref','transaction_ref','cheque_no','cheque','txn_id','transaction_id','trx_no'],
  name:['name','customer','supplier','company','party','customer_name','supplier_name','client','vendor','company_name'],
  name_ar:['arabic_name','name_arabic','name_ar','arabic'],vat_no:['vat','vat_number','vat_no','tax_no','tax_number','trn'],
  city:['city','town'],terms_days:['terms','payment_terms','credit_days','terms_days','days'],
  code:['code','account','account_no','item_code','sku','item_no'],account_code:['account','account_no','account_code','gl_code','gl_account','account_number'],
  vat_category:['vat_category','vat_code','tax_category'],exemption_reason:['exemption_reason','exemption','vatex'],
  unit_price:['price','rate','unit_price','selling_price','unit_rate'],unit:['unit','uom'],
  acquisition_date:['date','purchase_date','acquired','acquisition_date'],cost:['amount','cost','purchase_cost','value','asset_cost'],
  salvage:['salvage','residual','salvage_value','residual_value'],life_years:['life','useful_life','years','life_years'],
  paid_from:['paid_from','paid_by','paid_with'],type:['type','account_type'],active:['active','status','enabled'],
  entry_ref:['entry_ref','ref','reference','journal_no','entry_no','entry'],date:['date','entry_date','doc_date','transaction_date'],
  memo:['memo','description','narration','details'],line_memo:['line_memo','line_description','line_desc'],
  debit:['debit','dr'],credit:['credit','cr'],
  identity_type:['identity_type','id_type','identity','type_of_id'],identity_no:['identity_number','identity_no','id_number','id_no','national_id','iqama_no','iqama_number'],
  nationality:['nationality','country'],hire_date:['joining_date','hire_date','joining','start_date','date_of_joining','doj'],basic:['basic_salary','basic','salary'],
  housing:['housing','housing_allowance'],transport:['transportation','transport','transport_allowance'],other:['other_allowances','other','other_allowance'],
  job_title:['designation','job_title','position','title'],department:['department','dept'],mobile:['mobile','mobile_no','phone','mobile_number'],email:['email','e_mail'],
  iban:['bank_iban','iban','bank_account'],iqama_expiry:['iqama_expiry','iqama_expiry_date'],exit_reentry_expiry:['exit/re_entry_expiry','exit_reentry_expiry','exit_re_entry_expiry','exit_reentry']};
IMPORT_SYN.name.push('name_(english)','employee_name'); IMPORT_SYN.name_ar.push('name_(arabic)');
const IMPORT_NUM=new Set(['cost','salvage','life_years','terms_days','unit_price','quantity','debit','credit','amount','money_in','money_out','basic','housing','transport','other']);
let importState={kind:'',headers:[],rows:[]};
const impMapKey=k=>'imp-map-'+k;
function loadImpMap(kind){try{return JSON.parse(localStorage.getItem(impMapKey(kind)))||{};}catch(e){return {};}}
function saveImpMap(kind,map){try{localStorage.setItem(impMapKey(kind),JSON.stringify(map));}catch(e){}}
function guessHeader(field,headers){
  if(headers.includes(field)) return field;
  return headers.find(h=>(IMPORT_SYN[field]||[]).includes(h))||'';
}
function loadImportFile(kind,file){
  if(!file) return;
  readImportFile(file,(err,rows)=>{
    if(err){toast(err.message,true);return;}
    const headers=Object.keys(rows[0]||{}).filter(h=>h!=='');
    importState={kind,headers,rows};
    pendingImport=null;
    render();
  });
}
function mappingForm(){
  const {kind,headers,rows}=importState;
  if(!headers.length) return rows.length?'':("<p class=\"bad\">"+ERPText.markupLabel("The file has no data rows.")+"</p>");
  const saved=loadImpMap(kind);
  const lines=IMPORT_FIELDS[kind].map(([k,label,req])=>{
    const s=saved[k]!==undefined&&(saved[k]===''||headers.includes(saved[k]))?saved[k]:guessHeader(k,headers);
    const opts=`<option value="">— not in my file —</option>`+headers.map(h=>`<option value="${esc(h)}" ${h===s?'selected':''}>${esc(h)}</option>`).join('');
    return `<tr><td>${esc(label)}${req?' <span class="bad">*</span>':''}</td><td><select name="m_${k}">${opts}</select></td></tr>`;
  }).join('');
  const bankTop=kind!=='bank'?'':`<table style="margin-bottom:10px">
    <tr><td>Bank or cash journal <span class="bad">*</span></td><td><select name="bank_journal">${(S.journals||[]).filter(j=>j.type==='bank'||j.type==='cash').map(j=>`<option value="${j.code}" ${j.code===(saved.bank_journal||'BANK')?'selected':''}>${esc(j.name)}${j.account?' → '+esc(acc(j.account)?.name||''):' (no ledger account)'}</option>`).join('')}</select></td></tr>
    <tr><td>Default other side <span class="bad">*</span><br><span class="muted">the other half of each line, when the row has no account code</span></td><td><select name="bank_offset"><option value="">— choose —</option>${S.coa.filter(a=>a.active!==false).map(a=>{const pre=saved.bank_offset||(S.coa.find(x=>x.name==='Bank Suspense Account')?.code||'');return `<option value="${a.code}" ${a.code===pre?'selected':''}>${a.code} · ${esc(a.name)}</option>`;}).join('')}</select></td></tr></table>`;
  return `<p class="muted">${rows.length} data row(s) found${importState.files?' in '+importState.files.length+' file(s)':''}. Columns in your file: ${headers.map(h=>esc(h)).join(', ')}.</p>
    <form onsubmit="return checkMapped(event)">${bankTop}<table>${lines}</table>
      <div class="actions"><button>${ERPText.markupLabel("Check and preview")}</button></div></form>`;
}
function checkMapped(e){
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.target)), kind=importState.kind, out=$('#impResult');
  const fields=IMPORT_FIELDS[kind], sel={};
  fields.forEach(([k])=>{sel[k]=f['m_'+k]||'';});
  const missing=fields.filter(([k,,req])=>req&&!sel[k]).map(([,label])=>label);
  if(missing.length){out.innerHTML=`<p class="bad">Choose a column for: ${esc(missing.join(', '))}.</p>`;return false;}
  if(kind==='bank'){
    if(!f.bank_journal||!f.bank_offset){ out.innerHTML='<p class="bad">Choose the bank or cash journal and the default other side.</p>'; return false; }
    importState.bank={journal:f.bank_journal,offset:f.bank_offset};
    sel.bank_journal=f.bank_journal; sel.bank_offset=f.bank_offset;
  }
  importState.mapped={hasAmount:!!sel.amount,hasIn:!!sel.money_in,hasOut:!!sel.money_out};
  saveImpMap(kind,sel);
  const mapped=importState.rows.map(r=>{
    const o={};
    fields.forEach(([k])=>{
      let v=sel[k]?r[sel[k]]:'';
      if(v===undefined||v===null) v='';
      if(IMPORT_NUM.has(k)&&v!=='') v=String(v).replace(/[,\s]|SAR/gi,'');
      o[k]=v;
    });
    return o;
  });
  const {errs,plan,skipped=[]}=checkImport(kind,mapped);
  if(errs.length){
    pendingImport=null;
    out.innerHTML=`<p class="bad">${errs.length} problem(s) found. Nothing was imported. Fix the file, or change the column choice, and check again.</p>
      <ul>${errs.slice(0,60).map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`;
    return false;
  }
  pendingImport={kind,plan};
  const unit=kind==='journal'?'journal entries':kind==='bank'?'bank and cash lines':kind==='bills'?'vendor bills':'records';
  const note=skipped.length?` ${skipped.length} line(s) were already imported and will be skipped.`:'';
  out.innerHTML=plan.length
    ?`<p class="good">${plan.length} ${unit} ready to import.${note}</p><button onclick="applyImport()">${ERPText.markupLabel("Import")} ${plan.length} ${unit.replace(/^journal entries$/,'entries')}</button>`
    :`<p class="muted">${skipped.length?skipped.length+' line(s) in these files were already imported. ':''}Nothing new to import.</p>`;
  return false;
}
function applyImport(){
  if(!pendingImport) return;
  const {kind,plan}=pendingImport;
  try{
    atomicRun(()=>plan.forEach(p=>{
      if(kind==='coa') S.coa.push({code:p.code,name:p.name,type:p.type,otype:p.otype,active:p.active});
      if(kind==='customers') addParty('cust',p);
      if(kind==='suppliers') addParty('sup',p);
      if(kind==='items') S.items.push(p);
      if(kind==='assets') addAsset(p);
      // Imported history has no files; the server accepts it from an administrator only.
      if(kind==='bills'){const b=createBill({direct:true,...p.bill}),rec=(S.bills||[]).find(x=>x.id===b.id);if(rec)rec.imported=true;}
      if(kind==='journal') post(p.date,p.memo,p.lines,'IMP');
      if(kind==='employees'){ if(p.upd){ const e=p.upd, first=(e.salaryHistory||[])[0]; e.hireDate=p.hireDate; if(first&&!first.effective&&e.salaryHistory.length===1) first.effective=p.hireDate; auditLog('employee',e.id,'joining date added by import '+p.hireDate); } else addEmployee(p.d,null); }
      if(kind==='bank'){ post(p.date,p.memo,p.lines,'IMP',p.journal); S.importKeys=S.importKeys||{}; S.importKeys[p.key]=(S.importKeys[p.key]||0)+1; }
    }));
    if(kind==='coa') S.coa.sort((a,b)=>a.code.localeCompare(b.code));
    pendingImport=null; importState={kind:'',headers:[],rows:[]}; save(); render(); toast(`Imported ${plan.length} records`);
  }catch(err){toast('Import stopped: '+err.message,true);}
}
function vImp(){
  const kind=importState.kind||'customers';
  const opts=Object.entries(IMPORT_LABEL).map(([k,v])=>`<option value="${k}" ${k===kind?'selected':''}>${v}</option>`).join('');
  return `<h2>${ERPText.markupLabel("Import data")}</h2>
  <div class="card"><h3>${ERPText.markupLabel("1. Choose what to import")}</h3>
    <div class="bar"><label>${ERPText.markupLabel("Data type")}<select id="impKind" onchange="importState={kind:this.value,headers:[],rows:[]};pendingImport=null;render()">${opts}</select></label>
      <button class="ghost" onclick="downloadTemplate(document.getElementById('impKind').value)">${ERPText.markupLabel("Download CSV template (optional)")}</button></div>
    <p class="muted">You can import your own file as it is. Dates should be YYYY-MM-DD, or a real Excel date. Amounts may contain commas. On the next step, choose which column in your file holds each field. Import is all-or-nothing.</p>
    <h3>${ERPText.markupLabel("2. Upload your file")}</h3>
    <input type="file" aria-label="Import spreadsheet files" multiple accept=".csv,.xlsx,text/csv" onchange="loadImportFiles(document.getElementById('impKind').value,this.files)">
    <div id="mapBox" style="margin-top:12px">${importState.kind===kind?mappingForm():''}</div>
    <div id="impResult" style="margin-top:12px"></div></div>
  <div class="card"><h3>${ERPText.markupLabel("Notes")}</h3>
    <p class="muted">Historical sales and purchase invoices cannot be imported into the ZATCA invoice chain. Enter opening balances as journal entries (for example OB-1 with receivables, payables and cash) and keep the original invoices as archived files.</p></div>`;
}

