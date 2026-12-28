/* In-place import/export for master records. Column keys also work in Arabic workspaces. */
const directoryPartyColumns = [
  ['name','Name (EN)',true,'Example Contracting Co.'], ['name_ar','Name (AR)'],
  ['crn','Commercial registration'], ['unified_no','Unified number'],
  ['vat_no','VAT number'], ['city','City'], ['terms_days','Payment terms (days)',false,30],
  ['attention','Contact person'], ['address','Address']
];
const directoryFleetColumns = [
  ['code','Unit code',true,'CR-150-01'], ['category','Category',true,'Mobile crane'],
  ['make','Make'], ['model','Model'], ['capacity','Capacity'], ['plate','Plate number'], ['serial','Serial no.'],
  ['meter','Current hour meter',false,0], ['hour_rate','Hourly rate'], ['day_rate','Daily rate'], ['week_rate','Weekly rate'], ['month_rate','Monthly rate'],
  ['operator_rate','Operator rate / hr'],
  ['standby_rate','Standby rate / hr'], ['fuel_rate','Fuel recharge / litre'],
  ['mobilisation_fee','Mobilisation fee'], ['service_interval','Service every (hours)']
];
const directoryEmployeeColumns = [
  ['name','Name (EN)',true,'Example Employee'], ['name_ar','Name (AR)'],
  ['identity_type','Identity type',true,'Saudi National ID'], ['identity_no','Identity number',true,'1012345678'],
  ['nationality','Nationality',true,'Saudi'], ['hire_date','Joining date',false,'2026-01-01'],
  ['basic','Basic salary',true,4000], ['housing','Housing allowance'], ['transport','Transportation allowance'],
  ['other','Other allowances'], ['job_title','Designation'], ['department','Department'],
  ['mobile','Mobile','conditional'], ['email','Email'], ['iban','Bank IBAN'],
  ['iqama_expiry','Iqama expiry','conditional'], ['exit_reentry_issue','Exit/re-entry visa issue date'],
  ['exit_reentry_expiry','Exit/re-entry expiry']
];
const directoryItemColumns = [
  ['code','Code'], ['name','Name (EN)',true,'Example product'], ['name_ar','Name (AR)'], ['type','Type',false,'material'],
  ['unit','Unit',false,'EA'], ['price','Unit price'], ['cost','Standard cost'], ['cat','VAT category',false,'S'],
  ['reason','Exemption reason','conditional'], ['barcode','Barcode'], ['income_account','Income account'],
  ['sales_account','Sales account'], ['payable_account','Payable account'], ['expense_account','Expense account'],
  ['inventory_account','Inventory account'], ['min_stock','Minimum stock'], ['reorder_qty','Reorder quantity']
];
const directoryConfigs = {
  fleet: {title:'Fleet & rate cards', module:'rental', columns:directoryFleetColumns,
    print:['code','category','make','model','plate','serial','meter','hour_rate','day_rate','month_rate','service_interval']},
  customers: {title:'Customers', module:'sales', columns:[...directoryPartyColumns,['credit_limit','Credit limit']],
    print:['name','name_ar','crn','unified_no','vat_no','city','terms_days','attention']},
  suppliers: {title:'Suppliers', module:'purchase', columns:directoryPartyColumns,
    print:['name','name_ar','crn','unified_no','vat_no','city','terms_days','attention']},
  employees: {title:'Employee Master', module:'hr', columns:directoryEmployeeColumns,
    print:['name','name_ar','identity_type','identity_no','nationality','job_title','department','hire_date','iqama_expiry']},
  items: {title:'Items & services', module:'inventory', columns:directoryItemColumns,
    print:['code','name','name_ar','type','unit','price','cat','barcode']},
  warehouses: {title:'Warehouses', module:'inventory', columns:[['code','Code',true,'WH-02'],['name','Name',true,'Warehouse 02']]},
  coa: {title:'Chart of Accounts', module:'accounting', columns:[
    ['code','Account code',true,'6900'],['name','Account name',true,'Example expenses'],['type','Type',true,'Expenses'],['active','Active',false,'yes']
  ]}
};
const directoryTransferState = new WeakMap();
const directoryText = text => esc(ERPText.text(text));
const directoryIsAllowed = (kind, mode = 'read') => Object.hasOwn(directoryConfigs,kind) &&
  (!window.ERPCloud?.active || ERPAccess.can(ERPCloud.state.user,directoryConfigs[kind].module,mode));

function directoryTransferBar(kind) {
  if (!directoryIsAllowed(kind)) return '';
  return `<div class="directory-transfer-bar" data-transfer-directory="${kind}">
    ${directoryIsAllowed(kind,'write')?`<button type="button" class="ghost" onclick="openDirectoryImport('${kind}')">${directoryText('Import from file')}</button>`:''}
    <button type="button" class="ghost" onclick="exportDirectory('${kind}')">${directoryText('Export Excel')}</button>
    <button type="button" class="ghost" onclick="printDirectory('${kind}')">${directoryText('Print / PDF')}</button>
  </div>`;
}

function directoryFieldNotes(kind) {
  const notes = {
    fleet:'Use an equipment category from the list below. Blank rates and meter fields default to zero.',
    customers:'If payment terms are blank, the system uses 30 days. Registration and VAT numbers may be left blank.',
    suppliers:'If payment terms are blank, the system uses 30 days. Registration and VAT numbers may be left blank.',
    employees:'For an Iqama holder, the mobile number and Iqama expiry date are required. Enter dates as YYYY-MM-DD.',
    items:'Product codes can be generated automatically. For VAT categories Z, E or O, enter the corresponding VATEX exemption code.',
    coa:'Enter a four- to six-digit account code. Use an existing account type such as Expenses or Bank and Cash.'
  };
  return notes[kind] ? `<p class="muted">${directoryText(notes[kind])}</p>` : '';
}

function openDirectoryImport(kind) {
  if (!directoryIsAllowed(kind,'write')) return toast('Edit permission required',true);
  const cfg = directoryConfigs[kind];
  const dialog = document.createElement('dialog');
  dialog.className = 'directory-import-dialog';
  dialog.setAttribute('aria-labelledby','directoryImportTitle');
  const fields = cfg.columns.map(([key,label,required,example]) => `<tr>
    <th scope="row">${directoryText(label)} <code dir="ltr">${key}</code></th>
    <td>${directoryText(required==='conditional'?'Conditional':required?'Required':'Optional')}</td>
    <td dir="auto">${esc(example??'—')}</td></tr>`).join('');
  dialog.innerHTML = `<form>
    <header><h2 id="directoryImportTitle">${esc(ERPText.phrase('Import {0}',ERPText.text(cfg.title)))}</h2>
    <button type="button" class="ghost" data-import-close>${directoryText('Close')}</button></header>
    <p>${directoryText('Download the Excel template or choose a CSV file. The first row contains the column names. Review the records before importing.')}</p>
    <div class="directory-transfer-bar"><button type="button" class="ghost" data-import-template>${directoryText('Download Excel template')}</button>
    <label>${directoryText('Excel or CSV file')}<input type="file" accept=".xlsx,.csv" data-import-file></label></div>
    <div data-import-review aria-live="polite"></div>
    <details><summary>${directoryText('Column guide and example')}</summary>
    ${directoryFieldNotes(kind)}
    ${kind==='fleet'?`<p><b>${directoryText('Equipment categories')}</b> <span dir="ltr">${esc(RENT_CATS.join(' · '))}</span></p>`:''}
    <div class="directory-transfer-scroll"><table><thead><tr><th>${directoryText('Column')}</th><th>${directoryText('Requirement')}</th><th>${directoryText('Example')}</th></tr></thead><tbody>${fields}</tbody></table></div></details>
    <p class="muted">${directoryText('Import adds new records. Existing records are kept, and duplicates are reported before saving.')}</p>
    <footer><button type="submit" data-import-apply disabled>${directoryText('Import records')}</button></footer>
  </form>`;
  const state = {kind, busy:false, rows:null, request:0};
  directoryTransferState.set(dialog,state);
  document.body.appendChild(dialog);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.addEventListener('cancel',event=>{if(state.busy)event.preventDefault();});
  dialog.querySelector('[data-import-close]').onclick=()=>dialog.close();
  dialog.querySelector('[data-import-template]').onclick=()=>directoryDownload(kind,true);
  dialog.querySelector('[data-import-file]').onchange=event=>directoryReadUpload(dialog,event.target.files?.[0]);
  dialog.querySelector('form').onsubmit=event=>{event.preventDefault();directorySaveUpload(dialog);};
  dialog.showModal();
}

async function directoryReadUpload(dialog,file) {
  const state=directoryTransferState.get(dialog);
  const request=++state.request;
  const out=dialog.querySelector('[data-import-review]');
  const button=dialog.querySelector('[data-import-apply]');
  state.rows=null;button.disabled=true;out.textContent='';
  if (!file) return;
  try {
    if (!/\.(xlsx|csv)$/i.test(file.name)) throw Error('Choose an Excel (.xlsx) or CSV file.');
    if (file.size>5*1024*1024) throw Error('Choose a file up to 5 MiB.');
    out.textContent=ERPText.text('Checking file…');
    const matrix=/\.xlsx$/i.test(file.name)?await readXlsxMatrix(await file.arrayBuffer()):parseCsv((await file.text()).replace(/^\uFEFF/,''));
    if (request!==state.request || !dialog.open) return;
    const rows=directoryFileRows(state.kind,matrix);
    const check=directoryCheckRows(state.kind,rows);
    if (check.errors.length) {
      const list=check.errors.slice(0,30).map(({row,message})=>'<li>'+esc(ERPText.phrase('Row {0}: {1}',row,ERPText.text(message)))+'</li>').join('');
      out.innerHTML=`<div class="banner"><b>${directoryText('Check these rows before importing.')}</b><ul>${list}</ul>
        ${check.errors.length>30?esc(ERPText.phrase('{0} more errors',check.errors.length-30)):''}</div>`;
      return;
    }
    state.rows=rows;button.disabled=false;
    const cfg=directoryConfigs[state.kind], fields=cfg.columns.filter(([key,,required])=>required===true||['code','crn','unified_no','vat_no','plate','serial','attention'].includes(key));
    out.innerHTML=`<h3>${esc(ERPText.phrase('{0} records ready to import',rows.length))}</h3>
      ${directoryTable(fields,rows.slice(0,12).map(({data})=>fields.map(([key])=>data[key])))}
      ${rows.length>12?`<p class="muted">${directoryText('Showing the first 12 rows.')}</p>`:''}`;
  } catch (err) { if (request===state.request && dialog.open) out.textContent=ERPText.text(err.message); }
}

function directoryFileRows(kind,matrix) {
  const [head,...body]=matrix;
  if (!head?.length) throw Error('The file has no data rows.');
  const cfg=directoryConfigs[kind], keys=new Map();
  for (const [key,label] of cfg.columns) {
    for (const heading of [key,label,ERPText.arabic(label)]) keys.set(normKey(heading),key);
  }
  const mapped=head.map(heading=>keys.get(normKey(heading)));
  const present=mapped.filter(Boolean);
  if (new Set(present).size!==present.length) throw Error('A column is repeated. Keep each column name once.');
  for (const [key,,required] of cfg.columns) {
    if (required===true&&!present.includes(key)) throw Error(ERPText.phrase('Required column missing: {0}',key));
  }
  const rows=body.map((row,index)=>({row:index+2,data:Object.fromEntries(mapped.flatMap((key,i)=>key?[[key,row[i]??'']]:[]))}))
    .filter(({data})=>Object.values(data).some(value=>String(value).trim()!==''));
  if (!rows.length) throw Error('The file has no data rows.');
  if (rows.length>1000) throw Error('Import at most 1,000 records at a time.');
  return rows;
}

function directoryInsert(kind,r) {
  const s=key=>String(r[key]??'').trim();
  const n=(key,fallback=0)=>{
    if (!s(key)) return fallback;
    const value=Number(s(key));
    if (!Number.isFinite(value)||value<0) throw Error(ERPText.phrase('{0} must be a non-negative number.',key));
    return value;
  };
  const date=key=>{
    if (!s(key)) return '';
    const result=excelDate(r[key]);
    if (!validDate(result)||new Date(result+'T00:00:00Z').toISOString().slice(0,10)!==result)
      throw Error(ERPText.phrase('{0} must be a valid date (YYYY-MM-DD).',key));
    return result;
  };
  if (kind==='fleet') {
    const category=RENT_CATS.find(value=>[value,ERPText.arabic(value)].some(label=>label.toLowerCase()===s('category').toLowerCase()));
    if (S.fleet.some(unit=>unit.code.toLowerCase()===s('code').toLowerCase())) throw Error('This equipment code already exists.');
    return addUnit({code:s('code'),category,make:s('make'),model:s('model'),capacity:s('capacity'),plate:s('plate'),serial:s('serial'),
      meter:n('meter'),hourRate:n('hour_rate'),dayRate:n('day_rate'),weekRate:n('week_rate'),monthRate:n('month_rate'),
      opRate:n('operator_rate'),standbyRate:n('standby_rate'),fuelRate:n('fuel_rate'),mobFee:n('mobilisation_fee'),serviceInterval:n('service_interval')});
  }
  if (kind==='customers'||kind==='suppliers') {
    const partyKind=kind==='customers'?'cust':'sup';
    const name=s('name');
    const duplicate=S[kind].some(p=>p.name.trim().toLowerCase()===name.toLowerCase()||
      (s('crn')&&p.crn===s('crn'))||(s('unified_no')&&p.unifiedNo===s('unified_no')));
    if (duplicate) throw Error('A record with this name or registration number already exists.');
    const terms=n('terms_days',30);
    if (!Number.isInteger(terms)) throw Error('Payment terms must be a whole number of days.');
    return addParty(partyKind,{name,nameAr:s('name_ar'),crn:s('crn'),unifiedNo:s('unified_no'),vatNo:s('vat_no'),
      city:s('city'),terms,attention:s('attention'),address:s('address'),creditLimit:n('credit_limit')});
  }
  if (kind==='employees') {
    const identityTypes={nid:'nid','saudi national id':'nid','national id':'nid','الهوية الوطنية السعودية':'nid','الهوية الوطنية':'nid',iqama:'iqama','الإقامة':'iqama'};
    const identityKey=s('identity_type').toLowerCase();
    const identityType=Object.hasOwn(identityTypes,identityKey)?identityTypes[identityKey]:'';
    return addEmployee({name:s('name'),nameAr:s('name_ar'),identityType,identityNo:s('identity_no'),nationality:s('nationality'),
      hireDate:date('hire_date'),basic:n('basic'),housing:n('housing'),transport:n('transport'),other:n('other'),
      jobTitle:s('job_title'),department:s('department'),mobile:s('mobile'),email:s('email'),iban:s('iban'),
      iqamaExpiry:date('iqama_expiry'),exitReentryIssue:date('exit_reentry_issue'),exitReentryExpiry:date('exit_reentry_expiry')});
  }
  if (kind==='items') {
    const suppliedType=s('type').toLowerCase();
    const types={'':'rental',rental:'rental',material:'material','equipment rental':'rental','تأجير المعدات':'rental',
      'material supply':'material','توريد مواد':'material'};
    const type=Object.hasOwn(types,suppliedType)?types[suppliedType]:'';
    if (!type) throw Error('Product type must be rental or material.');
    if(s('code')&&S.items.some(item=>item.code.toLowerCase()===s('code').toLowerCase()))throw Error('This product code already exists.');
    return addItem({code:s('code'),name:s('name'),nameAr:s('name_ar'),type,unit:s('unit'),price:n('price'),cost:n('cost'),
      cat:s('cat').toUpperCase()||'S',reason:s('reason'),barcode:s('barcode'),incomeAccount:s('income_account'),
      salesAccount:s('sales_account'),payableAccount:s('payable_account'),expenseAccount:s('expense_account'),
      inventoryAccount:s('inventory_account'),minStock:n('min_stock'),reorderQty:n('reorder_qty')});
  }
  if (kind==='warehouses') return createWarehouse({code:s('code'),name:s('name')});
  if (kind==='coa') {
    const code=s('code');
    if ((S.retiredAccounts||[]).some(value=>String(value)===code)) throw Error('This account code was retired.');
    const type=OTYPES.find(label=>[label,ERPText.arabic(label)].some(value=>value.toLowerCase()===s('type').toLowerCase()))||s('type');
    if (!OTYPES.includes(type)&&!Object.hasOwn(TYPES,type)) throw Error('Choose an account type');
    const active=s('active').toLowerCase();
    if (!['','yes','no','نعم','لا'].includes(active)) throw Error('Active must be yes or no.');
    return addAccount({code,name:s('name'),type,active:active!=='no'&&active!=='لا'});
  }
}

function directoryCheckRows(kind,rows) {
  const live=S;
  const errors=[];
  try {
    // Run the actual creation rules against a temporary snapshot. Nothing from preview is saved.
    S=structuredClone(live);
    for (const {row,data} of rows) {
      try { directoryInsert(kind,data); } catch (error) { errors.push({row,message:error.message}); }
    }
  } finally { S=live; }
  return {errors};
}

async function directorySaveUpload(dialog) {
  const state=directoryTransferState.get(dialog);
  if (!state.rows||state.busy||!directoryIsAllowed(state.kind,'write')) return;
  const {kind,rows}=state;
  const out=dialog.querySelector('[data-import-review]');
  const button=dialog.querySelector('[data-import-apply]');
  const file=dialog.querySelector('[data-import-file]');
  const close=dialog.querySelector('[data-import-close]');
  const cloud=window.ERPCloud?.active?ERPCloud.state:null;
  if (cloud&&(cloud.conflict||cloud.locked||cloud.offline||cloud.pending||cloud.sending)) {
    toast('Wait for the current save to finish before importing, or reconnect and reload.',true);
    return;
  }
  state.busy=file.disabled=button.disabled=close.disabled=true;
  try {
    const ids=atomicRun(()=>{
      const inserted=rows.map(({row,data})=>{
        try {
          const record=directoryInsert(kind,data);
          return record.id||record.code;
        } catch (err) { throw Error(ERPText.phrase('Row {0}: {1}',row,ERPText.text(err.message))); }
      });
      auditLog('import',kind,inserted.length+' records');
      return inserted;
    });
    state.rows=null;
    if (cloud) {
      const deadline=Date.now()+15000;
      while ((cloud.pending||cloud.sending)&&!cloud.conflict&&!cloud.offline&&!cloud.locked&&Date.now()<deadline) {
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      const savedIds=new Set((cloud.remote?.[kind]||[]).map(record=>record.id||record.code));
      if (!ids.every(id=>savedIds.has(id))) throw Error('The server has not confirmed this import. Reload and check the directory before retrying.');
    } else await idbWriteQueue;
    dialog.close();
    render();
    toast(ERPText.phrase('Imported {0} records',ids.length));
  } catch (err) {
    out.textContent=ERPText.text(err.message);
  } finally {
    state.busy=file.disabled=close.disabled=false;
    button.disabled=!state.rows;
  }
}

function directoryRecordValues(kind,p) {
  if (kind==='fleet') return {...p,hour_rate:p.hourRate,day_rate:p.dayRate,week_rate:p.weekRate,month_rate:p.monthRate,
    operator_rate:p.opRate,standby_rate:p.standbyRate,fuel_rate:p.fuelRate,mobilisation_fee:p.mobFee,service_interval:p.serviceInterval};
  if (kind==='customers'||kind==='suppliers') return {...p,name_ar:p.nameAr,vat_no:p.vatNo,unified_no:p.unifiedNo,
    terms_days:p.terms,credit_limit:p.creditLimit};
  if (kind==='employees') return {...p,name_ar:p.nameAr,identity_type:ID_TYPES[p.identityType]||p.identityType,identity_no:p.identityNo,
    hire_date:p.hireDate,job_title:p.jobTitle,iqama_expiry:p.iqamaExpiry,exit_reentry_issue:p.exitReentryIssue,exit_reentry_expiry:p.exitReentryExpiry};
  if (kind==='items') return {...p,name_ar:p.nameAr,income_account:p.incomeAccount,sales_account:p.salesAccount,expense_account:p.expenseAccount,
    inventory_account:p.inventoryAccount,payable_account:p.payableAccount,min_stock:p.minStock,reorder_qty:p.reorderQty};
  if (kind==='coa') return {...p,type:otypeOf(p),active:p.active===false?'no':'yes'};
  return p;
}

function directoryTable(fields,rows) {
  const headers=fields.map(([,label])=>'<th scope="col">'+directoryText(label)+'</th>').join('');
  const body=rows.map(row=>'<tr>'+row.map(value=>'<td dir="auto">'+esc(value??'')+'</td>').join('')+'</tr>').join('');
  return `<div class="directory-transfer-scroll"><table><thead><tr>${headers}</tr></thead><tbody>${body}</tbody></table></div>`;
}
function directoryDownload(kind,template=false) {
  if (!directoryIsAllowed(kind,template?'write':'read')) return;
  const cfg=directoryConfigs[kind];
  const rows=template?[]:S[kind].map(p=>directoryRecordValues(kind,p)).map(row=>cfg.columns.map(([key])=>row[key]??''));
  const columns=cfg.columns.map(([key,label])=>template?key:ERPText.text(label));
  const file=xlsxBlob(ERPText.text(cfg.title),columns,rows,[],{keepHeaders:true,plain:template});
  const url=URL.createObjectURL(file),link=document.createElement('a');
  link.href=url;link.download=(template?'template-':'')+kind+'.xlsx';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportDirectory(kind) { directoryDownload(kind); }
function printDirectory(kind) {
  if (!directoryIsAllowed(kind)) return;
  const cfg=directoryConfigs[kind], title=ERPText.text(cfg.title);
  const fields=cfg.print?cfg.print.map(key=>cfg.columns.find(column=>column[0]===key)):cfg.columns;
  const list=S[kind].map(p=>directoryRecordValues(kind,p));
  const rows=list.map(p=>fields.map(([key])=>['category','identity_type','type','active'].includes(key)?ERPText.text(p[key]):p[key]));
  const popup=window.open('','_blank');
  if (!popup) return toast('Pop-up blocked – allow pop-ups to print',true);
  const company=ERPText.language==='ar'?(S.company?.nameAr||S.company?.nameEn):(S.company?.nameEn||S.company?.nameAr);
  popup.document.write(sumouSheet(`<!doctype html><html lang="${ERPText.language}" dir="${ERPText.direction}"><head><meta charset="utf-8"><title>${esc(title)}</title>
    <style>@page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font:13px Arial,Tahoma,sans-serif;color:#172d40;margin:18px}h1{margin:6px 0}header{border-bottom:2px solid #0a556b;margin-bottom:16px;padding-bottom:8px;text-align:start}table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}tr{break-inside:avoid}th,td{padding:7px;border:1px solid #cdd9e2;text-align:start;overflow-wrap:anywhere}th{background:#e9f1f5;color:#163e50;print-color-adjust:exact}button{padding:8px 12px;margin-bottom:12px}@media print{button{display:none}body{margin:0}}</style></head>
    <body><button type="button" onclick="print()">${directoryText('Print / Save as PDF')}</button><header><strong dir="auto">${esc(company||'')}</strong>
    <h1>${esc(title)}</h1><span dir="ltr">${esc(today())}</span></header>${rows.length?directoryTable(fields,rows):`<p>${directoryText('No records to display.')}</p>`}</body></html>`));
  popup.document.close();
}
