import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {DOMParser} from '@xmldom/xmldom';
import builder from '../server/zatca-ubl.js';
import storage from '../server/zatca-store.js';
import {canonicalizeInvoice,invoiceHash} from '../server/zatca-hash-node.mjs';
const {NS,generate}=builder;
const {validateIssueDate}=builder;
const beforeSaudiMidnight=Date.parse('2026-12-28T20:59:59.999Z'),atSaudiMidnight=Date.parse('2026-12-28T21:00:00.000Z');
assert.equal(validateIssueDate('2026-12-28',beforeSaudiMidnight),'2026-12-28');
assert.throws(()=>validateIssueDate('2026-12-29',beforeSaudiMidnight),e=>e.rule==='BR-KSA-04'&&e.field==='issueDate');
assert.equal(validateIssueDate('2026-12-29',atSaudiMidnight),'2026-12-29');
assert.throws(()=>validateIssueDate('2026-12-30',atSaudiMidnight),e=>e.rule==='BR-KSA-04');
assert.equal(validateIssueDate('2020-06-30',atSaudiMidnight),'2020-06-30');
assert.throws(()=>validateIssueDate('2026-02-30',atSaudiMidnight),/Gregorian/);

const id={uuid:randomUUID(),icv:1,pih:storage.INITIAL_PIH,issueDate:'2026-12-28',issueTime:'12:00:00'};
const flags={thirdParty:false,nominal:false,exported:false,summary:false,selfBilled:false};
const party={name:'شركة اختبار & <Test>',vatNo:'300000000000003',idScheme:'CRN',idNumber:'1012345678',street:'شارع الملك فهد',building:'1234',postal:'34425',district:'الخبر',city:'الخبر',country:'SA',additional:'1234'};
const input={businessNumber:'TEST-001',documentType:'388',flags,seller:party,buyer:party,supplyDate:'2026-12-28',paymentMeans:'30',financial:{lines:[{description:'تأجير معدات & materials',unitCode:'HUR',quantity:'100',unitPrice:'850',category:'S',rate:'15'}]},storedTotals:{net:'85000.00',vat:'12750.00',total:'97750.00'}};
const parser=new DOMParser({onError:(level,msg)=>{throw Error(level+': '+msg);}});
const make=x=>generate(x,id),one=(d,p,n)=>d.getElementsByTagNameNS(NS[p],n)[0];
const result=make(input),xml=result.xml,doc=parser.parseFromString(xml,'application/xml');
let xsd;if(process.env.ZATCA_UBL_XSD_DIR){xsd=(await import('../server/zatca-xsd-node.mjs')).makeValidator(process.env.ZATCA_UBL_XSD_DIR);assert.equal(xsd(xml).status,'PASS');}
assert.equal(doc.documentElement.namespaceURI,NS.ubl);assert.equal(one(doc,'cbc','InvoiceTypeCode').getAttribute('name'),'0100000');
assert.equal(one(doc,'cbc','PayableAmount').textContent,'97750.00');
assert.equal(one(doc,'cbc','RegistrationName').textContent,party.name);
assert.equal(one(doc,'cbc','Name').textContent,input.financial.lines[0].description);
assert.equal(one(doc,'cbc','InvoicedQuantity').getAttribute('unitCode'),'HUR');
assert.equal(result.status,'LOCAL_GENERATED_NOT_SDK_VALIDATED');
 // Same guard for every current standard type from the shared server builder.
 for(const type of ['388','381','383'])assert.throws(()=>generate({...input,documentType:type,originalNumber:'OLD-001',correctionReason:'Synthetic correction'},{...id,issueDate:'2099-01-01'}),e=>e.rule==='BR-KSA-04'&&e.field==='issueDate');

for(const type of ['381','383']){
 const note=make({...input,documentType:type,originalNumber:'OLD-001',correctionReason:'تصحيح كمية'}).xml;
 if(xsd)assert.equal(xsd(note).status,'PASS');
 const d=parser.parseFromString(note,'application/xml');
 assert.equal(one(d,'cbc','InvoiceTypeCode').textContent,type);
 assert.equal(one(d,'cbc','InstructionNote').textContent,'تصحيح كمية');
 assert.equal(one(d,'cac','InvoiceDocumentReference').textContent,'OLD-001');
}
const exportBuyer={...party,vatNo:'',country:'AE',building:'',postal:'',district:'',idScheme:'TIN',idNumber:'123456789'};
const exp=parser.parseFromString(make({...input,buyer:exportBuyer,flags:{...flags,exported:true}}).xml,'application/xml');
assert.equal(one(exp,'cbc','InvoiceTypeCode').getAttribute('name'),'0100100');
assert.equal(one(exp,'cac','AccountingCustomerParty').getElementsByTagNameNS(NS.cbc,'CompanyID').length,0);
// Exact official text is selected by statutory code. Preserve user narrative
// in the source snapshot; XML maps BT-120 without modifying ledger amounts.
const exemptInput={...input,financial:{lines:[{description:'Financial services',unitCode:'EA',quantity:'1',unitPrice:'500',category:'E',rate:'0',reasonCode:'VATEX-SA-29',reason:'Financial services'}]},storedTotals:{net:'500.00',vat:'0.00',total:'500.00'},paymentMeans:'1'};
const exempt=make(exemptInput),exemptDoc=parser.parseFromString(exempt.xml,'application/xml');
assert.equal(one(exemptDoc,'cbc','TaxExemptionReason').textContent,'Financial services mentioned in Article 29 of the VAT Regulations');
assert.equal(exempt.calculation.breakdown[0].reason,'Financial services');
assert.equal(exemptInput.financial.lines[0].reason,'Financial services');assert.equal(one(exemptDoc,'cbc','PaymentMeansCode').textContent,'1');
if(xsd)assert.equal(xsd(exempt.xml).status,'PASS');
const zero=make({...exemptInput,financial:{lines:[{...exemptInput.financial.lines[0],category:'Z',reasonCode:'VATEX-SA-35',reason:''}]}});
assert.equal(one(parser.parseFromString(zero.xml,'application/xml'),'cbc','TaxExemptionReason').textContent,'Medicines and medical equipment');
const oos=make({...exemptInput,financial:{lines:[{...exemptInput.financial.lines[0],category:'O',reasonCode:'VATEX-SA-OOS',reason:'Actual out-of-scope reason'}]}});
assert.equal(one(parser.parseFromString(oos.xml,'application/xml'),'cbc','TaxExemptionReason').textContent,'Actual out-of-scope reason');
assert.throws(()=>make({...input,buyer:{...party,postal:'oops'}}),/incomplete/);
assert.throws(()=>make({...input,storedTotals:{...input.storedTotals,total:'97751.00'}}),/differ/);
assert.throws(()=>make({...input,documentType:'381'}),/originalNumber/);
assert.throws(()=>make({...input,supplyDate:'2026-02-30'}),/Gregorian/);
assert.throws(()=>make({...input,flags:{...flags,selfBilled:true}}),/not enabled/);
assert.throws(()=>make({...input,flags:{...flags,exported:true,selfBilled:true}}),/not allowed/);
assert.equal(Buffer.from(invoiceHash(xml),'base64').length,32);
const extras='<ext:UBLExtensions><ext:UBLExtension/></ext:UBLExtensions><cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cbc:UUID>ignored</cbc:UUID></cac:AdditionalDocumentReference><cac:Signature><cbc:ID>ignored</cbc:ID></cac:Signature>';
const withExcluded=xml.replace('<cbc:ProfileID>',extras+'<cbc:ProfileID>');
assert.equal(invoiceHash(xml),invoiceHash(withExcluded));
assert.notEqual(invoiceHash(xml),invoiceHash(xml.replace('TEST-001','TEST-002')));
assert.throws(()=>canonicalizeInvoice('<!DOCTYPE a [<!ENTITY a SYSTEM "file:///etc/passwd">]><a>&a;</a>'),/Unsafe/);
assert.throws(()=>canonicalizeInvoice('<Invalid/>'),/root/);
const vector='<Invoice xmlns="'+NS.ubl+'" xmlns:cbc="'+NS.cbc+'" b="2" a="1"><cbc:ID>A&amp;B</cbc:ID><!--comment--><cbc:Note/></Invoice>';
const expected='<Invoice xmlns="'+NS.ubl+'" xmlns:cbc="'+NS.cbc+'" a="1" b="2"><cbc:ID>A&amp;B</cbc:ID><cbc:Note></cbc:Note></Invoice>';
assert.equal(canonicalizeInvoice(vector),expected);
assert.equal(invoiceHash(vector),createHash('sha256').update(expected).digest('base64'));
console.log('PASS local UBL generation: standard, credit, debit, export, Arabic escaping, fiscal totals, invalid fields, C14N 1.1 exclusions and deterministic vector. NOT official SDK validation.');

if(xsd){assert.throws(()=>xsd(xml.replace('<cbc:ID>TEST-001</cbc:ID>','')));assert.throws(()=>xsd('<!DOCTYPE a [<!ENTITY a SYSTEM "file:///etc/passwd">]><a>&a;</a>'));console.log('PASS pinned official OASIS UBL 2.1 XSD (invoice, credit note, debit note; malformed and unsafe XML rejected).')}else console.log('SKIPPED UBL XSD: set ZATCA_UBL_XSD_DIR to verified schema directory.');

if(xsd){
 const {DatabaseSync}=await import('node:sqlite'),{localIssuer}=await import('../server/zatca-local-issue.mjs');
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 const params=p=>p.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);
 const adapter={exec:(q,...p)=>db.prepare(q).run(...params(p)),rows:(q,...p)=>db.prepare(q).all(...params(p)),one:(q,...p)=>db.prepare(q).get(...params(p))||null,tx(fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const fiscal=new storage.FiscalStore(adapter);fiscal.registerUnit({environment:'sandbox',egsId:'test-egs',serial:'test-unit'},'test-admin');
 const issue=localIssuer(fiscal,process.env.ZATCA_UBL_XSD_DIR),request={environment:'sandbox',egsId:'test-egs'};
 const first=await issue({...request,businessId:'INVOICE-1',snapshot:input},'test-admin');
 assert.equal(first.status,'READY_FOR_CLEARANCE');assert.equal(first.transmissionEnabled,false);
 await assert.rejects(()=>issue({...request,businessId:'INVOICE-1',snapshot:input},'test-admin'),/already has/);
 await assert.rejects(()=>issue({...request,businessId:'INVALID',snapshot:{...input,storedTotals:{...input.storedTotals,total:'0'}}},'test-admin'),/differ/);
 assert.equal(fiscal.sequence('sandbox','test-egs').icv,1);
 await assert.rejects(()=>issue({...request,environment:'production',businessId:'PROD',snapshot:input},'test-admin'),/disabled/);
 const docs=await Promise.all(Array.from({length:100},(_,i)=>issue({...request,businessId:'LOAD-'+i,snapshot:{...input,businessNumber:'TEST-'+(i+2)}},'test-admin')));
 assert.equal(new Set(docs.map(x=>x.uuid)).size,100);assert.equal(new Set(docs.map(x=>x.icv)).size,100);
 let previous=storage.INITIAL_PIH;
 for(const [i,d] of adapter.rows('SELECT * FROM zatca_documents ORDER BY icv').entries()){
  assert.equal(d.icv,i+1);assert.equal(d.pih,previous);const bytes=Buffer.from(d.submitted_xml);assert.equal(invoiceHash(bytes.toString('utf8')),d.invoice_hash);assert.equal(createHash('sha256').update(bytes).digest('hex'),d.xml_integrity_hash);previous=d.invoice_hash;
 }
 assert.equal(fiscal.sequence('sandbox','test-egs').icv,101);assert.equal(adapter.one("SELECT COUNT(*) AS n FROM zatca_outbox WHERE state='DISABLED'").n,101);
 db.close();console.log('PASS 100 concurrent Promise requests + first document; actual XSD-validated UBL, UUID/ICV/PIH, exact XML hashes and rollback. Local isolated Node only.');
}
