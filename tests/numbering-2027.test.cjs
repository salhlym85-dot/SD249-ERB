'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const Access=require('../public/js/access-policy.js');
const src=fs.readFileSync(path.join(__dirname,'../public/js/app/02-storage-company.js'),'utf8');
const part=src.slice(src.indexOf('// Numbering from 1 January 2027'),src.indexOf('// One-time migration of legacy journal-entry'))
 +src.slice(src.indexOf('function nextPONo'),src.indexOf('const acc=c=>'));
const S={seq:{},journal:[],invoices:[],bills:[],creditNotes:[],salesOrders:[],purchaseOrders:[],quotations:[],
 journals:[{code:'BNK1',type:'bank'},{code:'CSH1',type:'cash'},{code:'MISC',type:'general'}]};
const context=vm.createContext({S,today:()=>'2027-01-05'});vm.runInContext(part,context);
const run=s=>vm.runInContext(s,context);
assert.equal(run("nextQuoteNo('EQ','2027-01-02')"),'QT-EQ-2027-0001');
assert.equal(run("nextQuoteNo('MT','2027-03-02')"),'QT-MT-2027-0001');
assert.equal(run("nextQuoteNo('EQ','2027-03-02')"),'QT-EQ-2027-0002','no monthly restart');
assert.equal(run("nextPONo('2027-01-02')"),'PO-2027-0001');
assert.equal(run("nextNo('SO','2027-01-02')"),'SO-2027-0001');
assert.equal(run("nextNo('CN','2027-01-02')"),'CN-2027-0001');
for(const [source,journal,want] of [['INV','MISC','INV'],['BILL','MISC','BILL'],['PAY','BNK1','PAY-BNK'],['PAY','CSH1','PAY-CSH'],
 ['RCPT','BNK1','RCV-BNK'],['RCPT','CSH1','RCV-CSH'],['REF','CSH1','PAY-CSH'],['JE','MISC','JE']])
 assert.equal(run(`nextJournalId('${source}','2027-02-01','${journal}')`),`${want}-2027-0001`);
S.journal.push({id:'JE-2027-0007'});S.invoices.push({no:'INV-2027-0003'});
assert.equal(run("nextJournalId('JE','2027-12-31','MISC')"),'JE-2027-0008');
assert.equal(run("nextJournalId('INV','2027-12-31','MISC')"),'INV-2027-0004');
assert.equal(run("nextJournalId('JE','2028-01-01','MISC')"),'JE-2028-0001','restarts each year');
// entries made by a document carry its number; a second one is tagged
assert.equal(run("docJournalId('2027-01-02','CN-2027-0001')"),'CN-2027-0001');
assert.equal(run("docJournalId('2027-01-02','INV-2027-0001','COGS')"),'INV-2027-0001-COGS');
S.journal.push({id:'INV-2027-0001-REV'});
assert.equal(run("docJournalId('2027-01-02','INV-2027-0001','REV')"),'INV-2027-0001-REV-2');
// before 2027 nothing changes
assert.equal(run("docJournalId('2026-12-31','CN-00001')"),'');
assert.equal(run("nextJournalId('PAY','2026-12-31','BNK1')"),'PAY-BANK-2026/12-0001');
assert.equal(run("nextQuoteNo('EQ','2026-12-31')"),'QT-EQ-2026/12-0001');
assert.equal(run("nextPONo('2026-12-31')"),'PO-2026/12-0001');
for(const key of ['Y-SO-2027','Y-CN-2027','Y-QT-EQ-2027'])assert.equal(Access.seqModule(key),'sales');
assert.equal(Access.seqModule('Y-PO-2027'),'purchase');
console.log('PASS 2027 numbering');
