'use strict';
// Exact sales/receivables journal candidate derived from a saved ERP draft.
// It deliberately never posts to the legacy ledger or changes inventory.
// Future fiscal execution must coordinate the candidate with the approved
// posting workflow, stock/evidence calculations and official clearance.
// Accounts and retention follow the existing createInvoiceCore policy.
const {createHash}=require('node:crypto');
const {prepare}=require('./zatca-erp-preflight');
const {calculate,decimal,rounded,money}=require('./zatca-money');
const fail=(code,message)=>{throw Object.assign(Error(message),{rule:code});};
const rows=x=>Array.isArray(x)?x:[];
const todaySaudi=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'});
const isDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||'')&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const cents=(v,f)=>rounded(decimal(v,f,2));
function activeAccount(data,code,type){
 const matching=rows(data.coa).filter(a=>a?.code===code);
 if(matching.length!==1||matching[0].active===false||matching[0].type!==type)fail('ERP_ACCOUNT','Missing, inactive or misclassified '+type+' account');
}
function accountFor(data,line){
 const item=rows(data.items).find(i=>i?.id===line.itemId);
 if(line.itemId&&!item)fail('ERP_PRODUCT','Draft product no longer exists');
 const account=line.account||item?.incomeAccount||(rows(data.coa).some(a=>a.code===item?.account&&a.type==='revenue')?item.account:'')||item?.salesAccount||'';
 activeAccount(data,account,'revenue');
 return {account,item};
}
function plan(data,kind,id,revision,{today=todaySaudi()}={}){
 return planPrepared(data,prepare(data,kind,id,revision),today);
}
function planPrepared(data,p,today=todaySaudi()){
 if(!p.snapshot||!p.source||p.output.errors.length)fail('ERP_FISCAL_DRAFT','Saved draft must pass local fiscal validation');
 const {source,snapshot}=p,calculation=calculate(snapshot.financial);
 const {draftId:id,kind}=source,revision=p.output.revision;
 const date=source.accountingDate;
 if(!isDate(date)||date>today)fail('ERP_ACCOUNTING_DATE','Actual accounting date is invalid or future dated');
 if(data.fyStart&&date<data.fyStart)fail('ERP_ACCOUNTING_DATE','Accounting date precedes active fiscal year');
 if(['lockDate','salesLock','taxLock'].some(k=>data.settings?.[k]&&date<=data.settings[k]))fail('ERP_PERIOD_LOCK','Accounting period is locked');
 const customer=rows(data.customers).find(x=>x?.id===source.customerId&&x.active!==false);
 if(!customer)fail('ERP_CUSTOMER','Active customer required');
 if(source.lines.length!==calculation.lines.length)fail('ERP_SOURCE_LINES','Draft line mapping differs');
 const total=cents(calculation.total,'total'),vat=cents(calculation.vat,'VAT'),net=cents(calculation.net,'net');
 if(total<=0n||net+vat!==total)fail('ERP_TOTALS','Positive reconciled totals required');
 // Legacy retains a percentage of the gross total in account 1210.
 const rate=decimal(source.retentionPercentage,'retention percentage',8);
 if(rate.n>100n*rate.d)fail('ERP_RETENTION','Retention percentage exceeds 100');
 const ret=rounded({n:total*rate.n,d:rate.d*10000n});
 activeAccount(data,'1200','asset');if(ret)activeAccount(data,'1210','asset');if(vat)activeAccount(data,'2100','liability');
 const out=new Map(),add=(account,partner,debit,credit)=>{
  if(!debit&&!credit)return;
  const key=JSON.stringify([account,partner]);const prior=out.get(key)||{account,partner,debit:0n,credit:0n};
  prior.debit+=debit;prior.credit+=credit;out.set(key,prior);
 };
 add('1200',customer.id,total-ret,0n);add('1210',customer.id,ret,0n);
 let stockAccountingRequired=false;
 for(const [i,line] of source.lines.entries()){
  const mapped=accountFor(data,line);add(mapped.account,'',0n,cents(calculation.lines[i].net,'line net'));
  if(mapped.item?.type==='material'&&data.invSettings?.nonStock===false)stockAccountingRequired=true;
 }
 add('2100','',0n,vat);
 let dr=0n,cr=0n;for(const l of out.values()){dr+=l.debit;cr+=l.credit;if(l.debit&&l.credit)fail('ERP_LEDGER','Candidate line mixes debit and credit');}
 if(dr!==total||cr!==total)fail('ERP_LEDGER','Candidate does not balance to fiscal total');
 // Do not reuse the browser's legacy fiscal hash, ICV or QR. This hash is
 // only a draft/accounting mapping fingerprint, not the ZATCA invoice hash.
 const journalLines=[...out.values()].map(l=>({...l,debit:money(l.debit),credit:money(l.credit)}));
 const result={draftId:id,kind,revision,customerId:customer.id,date,net:calculation.net,vat:calculation.vat,total:calculation.total,retention:money(ret),journalLines,stockAccountingRequired,officialClearanceVerified:false,postingEnabled:false};
 return {...result,planIntegrityHash:createHash('sha256').update(JSON.stringify(result)).digest('hex')};
}
function normalizedJournal(lines){
 if(!Array.isArray(lines)||!lines.length)fail('ERP_LEDGER','Journal must contain accounting lines');
 const totals=new Map();
 for(const l of lines){
  if(!l||typeof l.account!=='string'||!l.account||typeof (l.partner??'')!=='string')fail('ERP_LEDGER','Invalid journal line');
  const debit=cents(l.debit??0,'debit'),credit=cents(l.credit??0,'credit');
  if((debit===0n)===(credit===0n))fail('ERP_LEDGER','A line must contain exactly one nonzero amount');
  const key=JSON.stringify([l.account,l.partner??'',debit?'debit':'credit']);
  totals.set(key,(totals.get(key)||0n)+debit+credit);
 }
 return [...totals.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,String(v)]);
}
// Pure candidate reconciliation. Actual persistent exactly-once posting is a
// separate gate. A balanced journal with wrong VAT/AR/revenue is NOT accepted.
function reconcileCandidate(plan,invoice,journal,state){
 if(!plan||!invoice||!journal||!state)fail('ERP_LEDGER','Exact candidate and existing ERP state required');
 const {planIntegrityHash,...payload}=plan;
 if(planIntegrityHash!==createHash('sha256').update(JSON.stringify(payload)).digest('hex')||plan.postingEnabled!==false)fail('ERP_LEDGER','Candidate integrity mismatch');
 const validId=s=>typeof s==='string'&&/^[A-Za-z0-9._/-]{1,40}$/.test(s);
 if(!validId(invoice.id)||!validId(invoice.no)||!validId(journal.id))fail('ERP_LEDGER_LINK','Valid invoice and journal identity required');
 if(invoice.customerId!==plan.customerId||invoice.date!==plan.date||invoice.jeId!==journal.id||journal.date!==plan.date||journal.source!=='INV')fail('ERP_LEDGER_LINK','Invoice identity, date or journal reference differs');
 for(const key of ['net','vat','total'])if(cents(invoice[key],key)!==cents(plan[key],key))fail('ERP_LEDGER_TOTAL','Invoice '+key+' differs');
 if(cents(invoice.ret??0,'retention')!==cents(plan.retention,'retention'))fail('ERP_LEDGER_TOTAL','Retention differs');
 if(rows(state.journal).some(x=>x?.id===journal.id)||rows(state.invoices).some(x=>x?.id===invoice.id||x?.no===invoice.no||x?.jeId===journal.id))fail('ERP_LEDGER_DUPLICATE','Candidate duplicates an existing invoice or journal');
 if(JSON.stringify(normalizedJournal(plan.journalLines))!==JSON.stringify(normalizedJournal(journal.lines)))fail('ERP_LEDGER_CLASSIFICATION','Journal accounts, partner or exact amounts differ');
 return {status:'LOCAL_ACCOUNTING_CANDIDATE_MATCH',officialClearanceVerified:false,postingEnabled:false,stockAccountingRequired:plan.stockAccountingRequired};
}

// Only the boolean/local status and controlled reason code leave the server.
function diagnostic(data,prepared){
 if(!prepared.snapshot)return {status:'NOT_APPLICABLE',postingEnabled:false};
 try{const p=planPrepared(data,prepared);return {status:'LOCAL_JOURNAL_CANDIDATE_MATCH',postingEnabled:false,stockAccountingRequired:p.stockAccountingRequired};}
 catch(e){return {status:'LOCAL_JOURNAL_CANDIDATE_FAILED',postingEnabled:false,rule:String(e.rule||'ERP_LEDGER')};}
}
module.exports={plan,reconcileCandidate,diagnostic};
