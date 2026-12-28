'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const context=vm.createContext({TextEncoder,btoa,atob,CATRATE:{S:.15},
 // Arabic workspace: screen labels are translated, the XML tax code must not be.
 ERPText:{text:s=>s,markupLabel:()=>'ضريبة القيمة المضافة'},qtUnitCode:u=>String(u||'').toUpperCase()});
const run=s=>vm.runInContext(s,context);
for(const n of ['app/01-helpers-sha256.js','app/03-ledger-vat-zatca.js'])run(fs.readFileSync(path.join(__dirname,'../public/js',n),'utf8'));
const xml=kind=>run(`buildXml({kind:'${kind}',subtype:'standard',irn:'X-1',origIrn:'INV-1',reason:'Return',uuid:'u',icv:1,pih:INITIAL_PIH,
 issueDate:'2026-12-28',issueTime:'10:00:00',seller:{nameEn:'S',vatNo:'300000000000003',crn:'1',city:'C'},buyer:{name:'B',vat:'300000000000003',city:'C'},
 net:100,vat:15,total:115,byCat:{S:{taxable:100,vat:15}},lines:[{qty:1,net:100,vat:15,price:100,desc:'d',unit:'EA',cat:'S'}]},'')`);
for(const kind of ['INV','CN']){
 const x=xml(kind);
 assert.match(x,/^<\?xml[^>]*>\n<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"/,kind+' root must be UBL Invoice');
 assert.match(x,/<\/Invoice>$/);
 assert.doesNotMatch(x,/CreditNote|CreditedQuantity/);
 assert.match(x,/<cac:InvoiceLine>[\s\S]*<cbc:InvoicedQuantity unitCode="EA">/);
 assert.equal(x.match(/<cac:TaxScheme><cbc:ID>([^<]*)</g).every(s=>s.endsWith('>VAT<')),true,'tax scheme code');
}
assert.match(xml('CN'),/>381<\/cbc:InvoiceTypeCode>[\s\S]*<cac:BillingReference>/);
assert.match(xml('INV'),/>388<\/cbc:InvoiceTypeCode>/);
console.log('PASS ZATCA XML: Invoice root for credit notes, VAT code unchanged in Arabic');
