'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const Access=require('../public/js/access-policy.js');
const Integrity=require('../server/integrity.js');
const {closeIssues,quotationApprovalIssues}=require('../server/closing-controls.js');

const seed=require('../seed/empty-company.json');
const accounts=[{code:'1000',type:'asset'},{code:'4100',type:'revenue'}];
const entry=(id,date,source='JE')=>({id,date,source,lines:[
 {account:'1000',debit:100,credit:0},{account:'4100',debit:0,credit:100}
]});
const journal=entry('INV-001','2026-01-01','INV');
const context=vm.createContext({TextEncoder,Blob,btoa,atob,ERPAccess:Access,document:{addEventListener(){}},CATRATE:{S:.15},
 ERPText:{text:s=>s,markupLabel:s=>s},acc:code=>accounts.find(row=>row.code===code),
 jrnOf:()=> 'MISC',S:{coa:accounts,journals:[{code:'MISC'}],fyStart:'2026-01-01',
  journal:[entry('JE-2025','2025-10-01'),journal],invoices:[],creditNotes:[],bills:[]}
});
const read=(name)=>fs.readFileSync(path.join(__dirname,'../public/js',name),'utf8');
const run=script=>vm.runInContext(script,context);
for(const name of ['app/01-helpers-sha256.js','vendor/qrcode-generator.js',
 'app/03-ledger-vat-zatca.js','app/07-forms-reports-coa-items.js',
 'app/18-word-print-email.js','app/26-reports.js'])run(read(name));

const firstHash=run('INITIAL_PIH');
const doc=run(`finalizeDoc({id:'INV-001',no:'INV-001',irn:'INV-001',kind:'INV',subtype:'simplified',
 uuid:'test-document',date:'2026-01-01',issueDate:'2026-01-01',issueTime:'01:05:00',
 seller:{nameEn:'Synthetic Seller',vatNo:'300000000000003',crn:'0000000000',city:'Test City'},
 customerId:'buyer',jeId:'INV-001',icv:1,pih:INITIAL_PIH,net:100,vat:0,total:100,
 byCat:emptyCats(),lines:[{qty:1,net:100,vat:0,price:100,desc:'Synthetic rental',unit:'Weekly',cat:'S'}]})`);
const tlv=Buffer.from(doc.qr,'base64');
const tags=new Map();
for(let i=0;i<tlv.length;){const length=tlv[i+1];tags.set(tlv[i],tlv.subarray(i+2,i+2+length).toString());i+=2+length;}
assert.equal(tags.get(3),'2025-12-31T22:05:00Z');
assert.match(doc.xml,/unitCode="WEE"/);
context.doc=doc;
assert.match(run('invoiceQrSvg(doc.qr,120)'),/<svg[^>]+viewBox=/);
assert.equal(run('invoiceQrSvg(doc.qr,120).includes("https:")'),false);
assert.equal(run('zipStore([],XLSX_MIME).type'),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
assert.match(run('rBS("2026-12-31")'),/Prior-period unclosed earnings[\s\S]*?Balanced/);
const report=run('rptData("bs",{to:"2026-12-31",target:"posted",display:"all"})');
assert.equal(report.rows.find(row=>row[1]==='Prior-period unclosed earnings')[2],100);
assert.equal(report.rows.find(row=>row[1]==='Profit (Loss) to report')[2],100);
assert.equal(report.rows.find(row=>row.t?.[1]==='Total liabilities and equity').t[2],200);
console.log('PASS offline QR, UTC conversion, invoice UOM, Excel MIME and multi-year balance sheet');

const baseline={...seed,coa:accounts,journal:[],customers:[{id:'buyer'}],invoices:[],creditNotes:[],icv:0,lastHash:firstHash};
const issued={...baseline,journal:[journal],invoices:[doc],icv:1,lastHash:doc.hash};
const issue=code=>error=>error.issues?.some(item=>item.code===code);
Integrity.guard(issued,baseline);
assert.throws(()=>Integrity.guard({...issued,invoices:[]},issued),issue('issued_document_immutable'));
assert.throws(()=>Integrity.guard({...issued,invoices:[]},issued,{strict:true}),issue('issued_document_immutable'));
assert.throws(()=>Integrity.guard({...issued,invoices:[{...doc,no:'INV-002'}]},issued),issue('issued_document_immutable'));
assert.throws(()=>Integrity.guard({...issued,icv:2,lastHash:'other'},issued),issue('tax_sequence_history'));
assert.throws(()=>Integrity.guard({...issued,journal:[{...journal,lines:entry('X','2026-01-01').lines
 .map(line=>({...line,debit:line.debit*2,credit:line.credit*2}))}]},issued),issue('issued_journal_immutable'));
// Paid amounts stay changeable on an issued invoice, with the receipt that pays it (29 Dec 2026).
Integrity.guard({...issued,journal:[journal,entry('RCPT-1','2026-01-02')],invoices:[{...doc,paidTrade:20}]},issued);
assert.throws(()=>Integrity.guard({...issued,invoices:[{...doc,paidTrade:20}]},issued),issue('paid_without_payment'));
assert.equal(Access.validTransactionNumber('BILL-2026/12-001'),true);
assert.equal(Access.validTransactionNumber("Legacy '2026'"),false);
assert.throws(()=>Integrity.guard({...baseline,journal:[entry('space in number','2026-01-01')]},baseline),issue('transaction_number'));
console.log('PASS transaction validation, immutable fiscal records, valid payment updates and protected chain tip');

const preparer={role:'admin',username:'preparer'};
const reviewer={role:'admin',username:'reviewer'};
const manager={role:'admin',username:'manager'};
const time='2026-12-15T07:00:00Z';
const close={id:'CLOSE-1',from:'2026-11-01',to:'2026-11-30',status:'prepared',identityMode:'account',
 preparedBy:'preparer',preparedAt:time,workflowLog:[]};
const state=(record,lockDate)=>({periodCloses:record?[record]:[],settings:{lockDate}});
function advance(row,action,who){
 const step=Access.closeTransitions[action];
 return {...row,status:step.to,[step.by]:who,[step.at]:time,
  ...(action==='approve'?{managerApproved:true}:{}),workflowLog:[...row.workflowLog,{action,by:who,at:time}]};
}
assert.equal(closeIssues(state(close),state(),preparer).length,0);
const submitted=advance(close,'submit',preparer.username);
const reviewed=advance(submitted,'review',reviewer.username);
const approved=advance(reviewed,'approve',manager.username);
const closed=advance(approved,'lock',manager.username);
assert.equal(closeIssues(state(submitted),state(close),preparer).length,0);
assert.ok(closeIssues(state(reviewed),state(submitted),preparer).length);
assert.ok(closeIssues(state(advance(submitted,'review',preparer.username)),state(submitted),preparer).length);
assert.equal(closeIssues(state(reviewed),state(submitted),reviewer).length,0);
assert.equal(closeIssues(state(approved),state(reviewed),manager).length,0);
assert.ok(closeIssues(state(closed,close.to),state(approved),reviewer).length);
assert.equal(closeIssues(state(closed,close.to),state(approved),manager).length,0);
const quote={id:'QT-1',approvals:[{by:'reviewer',stage:'quotation'}]};
assert.ok(quotationApprovalIssues({quotations:[quote]},{},preparer).length);
assert.equal(quotationApprovalIssues({quotations:[quote]},{},reviewer).length,0);
console.log('PASS authenticated close lifecycle, separation of duties and quotation approval identity');

const {assessSalesChanges}=require('../server/sales-controls.js');
const original={customers:[{id:'C',creditLimit:100}],items:[{id:'I',cost:60,price:80}]};
const record={id:'Q',customerId:'C',lines:[{itemId:'I',price:50,qty:1}]};
const checkSales=(status,user)=>assessSalesChanges({...original,quotations:[{...record,status}]},original,user);
const editor={role:'custom',permissions:{sales:'write'}};
assert.deepEqual(checkSales('draft',editor).issues,[]);
// Sales staff make the sales approvals themselves (owner, 29 Dec 2026): the override is recorded, not refused.
assert.deepEqual(checkSales('approved',editor).approvals[0].checks,['discount','margin']);
assert.equal(checkSales('approved',{role:'custom',permissions:{sales:'read'}}).issues[0].code,'sales_review_required');
assert.deepEqual(checkSales('approved',reviewer).approvals[0].checks,['discount','margin']);
assert.ok(assessSalesChanges({...original,invoices:[{...record,total:101}]},original,reviewer).issues.some(i=>i.code==='sales_credit_block'));
console.log('PASS commercial checks for drafts, discounts, margins, reviewer and hard invoice credit limit');

run("S.settings={vatLedger:{input:['1439'],output:['2110']},extraCashAccounts:['1000']}");
assert.equal(run("vatLedgerNet(c=>[0,0,({1300:5,1439:7})[c]||0,({2100:19,2110:4})[c]||0])"),11);
context.bankJournals=()=>[{account:'1000'},{account:'1000'}];
assert.equal(run('reconciliationAccounts().length'),1);
console.log('PASS supplemental VAT movements and deduplicated bank accounts');

for(const section of ['deliveryNotes','poReceipts']){
 const item={id:'DOC',status:'delivered'},before={[section]:[item]},after={[section]:[]};
 assert.throws(()=>Access.authorizeActions(before,after,editor,[section]),/administrator/);
 assert.doesNotThrow(()=>Access.authorizeActions(before,after,reviewer,[section]));
}
console.log('PASS administrator-only deletion for delivery and receiving records');

for(const [key,other,doc] of [
 ['deliveryNotes','invoices',{id:'I',dnIds:['DOC']}],
 ['poReceipts','bills',{id:'B',poId:'P',lines:[{poLineId:'L'}]}]
]){
 const base={...baseline,[key]:[{id:'DOC',poId:'P',lines:[{poLineId:'L'}]}],[other]:[doc]};
 assert.throws(()=>Integrity.guard({...base,[key]:[]},base),issue('linked_fulfillment'));
}
console.log('PASS billed receipts and deliveries cannot be deleted even by administrators');
