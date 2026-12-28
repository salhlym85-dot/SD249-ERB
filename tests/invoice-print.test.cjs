'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),url=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {PDFDocument}=require('pdf-lib');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 try{
  const app=await browser.newPage(),output=await browser.newPage();
  await app.goto(url.pathToFileURL(path.resolve(__dirname,'../dist/ERP_single.html')).href);
  for(const type of ['material','rental'])for(const [count,expected] of [[1,1],[5,1],[6,2],[21,2],[22,3]]){
   const html=await app.evaluate(({type,count})=>{
    const lines=Array.from({length:count},()=>({unit:type==='rental'?'HR':'EA',desc:'Test item',descAr:'بند اختبار',qty:2,price:50,net:100,vat:15,cat:'S'}));
    const doc={irn:'TEST-01',subtype:'standard',issueDate:'2026-12-26',issueTime:'12:30:00',cpoNo:'PO-01',lines,
      buyer:{name:'Customer'},seller:{vatNo:'314858206100003'},qr:'test payload',net:100*count,vat:15*count,total:115*count,
      projectName:'PRIVATE-PROJECT',salesPerson:'PRIVATE-NAME'};
    const before=JSON.stringify(doc),html=taxInvHtml(doc);
    if(JSON.stringify(doc)!==before)throw Error('Printing mutated invoice');
    let rejected=false;
    try{taxInvHtml({...doc,total:0})}catch{rejected=true}
    if(!rejected)throw Error('Print accepted unbalanced amounts');
    return html;
   },{type,count});
   assert.doesNotMatch(html,/PRIVATE-PROJECT|PRIVATE-NAME/);
   await output.setContent(html);
   assert.equal(await output.locator('.inv-page').count(),expected);
   const sheets=await output.locator('.inv-page > img.inv-bg').evaluateAll(images=>images.map(i=>[i.naturalWidth,i.naturalHeight,i.offsetWidth,i.offsetHeight]));
   assert.deepEqual(sheets,Array.from({length:expected},()=>[2382,3369,794,1123]));
   assert.equal(await output.locator('.inv-company,.inv-head,.inv-brand-foot,.inv-watermark').count(),0);
   assert.equal(await output.locator('.inv-page:last-child .inv-qr svg').count(),1);
   assert.equal(await output.locator('.inv-sign').count(),1);
   assert.equal(await output.locator('.inv-party').count(),1);
   assert.equal(await output.locator('tr.carry').count(),2*(expected-1));
   const carry=await output.locator('tr.carry').evaluateAll(rows=>rows.map(r=>Array.from(r.cells).slice(-3).map(c=>c.textContent)));
   for(let i=0;i<carry.length;i+=2)assert.deepEqual(carry[i],carry[i+1]);
   assert.equal(await output.locator('.inv-lines tbody tr:not(.carry)').count(),count);
   assert.match(await output.locator('thead').first().innerText(),type==='rental'?/Hours/:/Qty/);
   assert.ok(await output.evaluate(()=>parseFloat(getComputedStyle(document.querySelector('.inv-sign')).paddingTop)>=113.39));
   const pdf=await PDFDocument.load(await output.pdf({preferCSSPageSize:true,printBackground:true}));
   assert.equal(pdf.getPageCount(),expected);
  }
  // Every customer invoice of Sumou uses the sheet: service, mixed, no VAT number entered yet, draft and proforma.
  // Not another seller's invoice, a vendor bill draft or the other documents. The image is embedded, never a link.
  const scope=await app.evaluate(()=>{
   const line=unit=>({unit,desc:'x',qty:1,price:100,net:100,vat:15,cat:'S'}),sheet=h=>h.includes('<img class="inv-bg"')&&h.includes(INVOICE_LETTERHEAD)&&!/<img[^>]+src="(?!data:)/.test(h);
   const inv=(units,vatNo)=>taxInvHtml({irn:'T',subtype:'standard',issueDate:'2026-12-26',lines:units.map(line),buyer:{},seller:{vatNo},net:100*units.length,vat:15*units.length,total:115*units.length});
   S.salesOrders.push({id:'SVC',no:'SVC',kind:'service',lines:[]});
   const service=taxInvHtml({irn:'T',soId:'SVC',subtype:'standard',issueDate:'2026-12-26',lines:[line('MONTH')],buyer:{},seller:{vatNo:LETTERHEAD_BUILTIN_VAT},net:100,vat:15,total:115});
   S.company={...S.company,vatNo:LETTERHEAD_BUILTIN_VAT};S.customers=[{id:'c',name:'Customer'}];
   const own=mode=>dpHtml('direct',{customerId:'c',date:'2026-12-26',lines:[line('EA')]},mode);
   const bill=dpHtml('bill',{direct:true,supplierId:'s',date:'2026-12-26',lines:[line('EA')]},'draft');
   const draft=own('draft'),proforma=own('proforma');
   return {mixed:sheet(inv(['HR','EA'],LETTERHEAD_BUILTIN_VAT)),blankVat:sheet(inv(['EA'],'')),service:sheet(service),
    draft:sheet(draft)&&/DRAFT INVOICE/.test(draft)&&/not a tax invoice/.test(draft)&&!/VAT INVOICE/.test(draft),
    proforma:sheet(proforma)&&/PROFORMA INVOICE/.test(proforma)&&/not a tax invoice/.test(proforma),
    other:sheet(inv(['EA'],'300000000000003')),bill:bill.includes(INVOICE_LETTERHEAD),letterhead:LETTERHEAD===LETTERHEAD_BUILTIN};
  });
  assert.deepEqual(scope,{mixed:true,blankVat:true,service:true,draft:true,proforma:true,other:false,bill:false,letterhead:true});
  const note=await app.evaluate(()=>{
   const d={documentType:'383',draft:true,irn:'TEST-DEBIT-DRAFT',origIrn:'TEST-ORIGINAL',issueDate:'2026-12-28',issueTime:'12:00:00',seller:{vatNo:LETTERHEAD_BUILTIN_VAT},buyer:{name:'Synthetic customer',nameAr:'عميل اختبار'},reason:'Synthetic correction with <escaped> text',lines:[{desc:'Synthetic debit adjustment',descAr:'تصحيح مدين',unit:'EA',qty:10,price:100,net:1000,vat:150,cat:'S'}],net:1000,vat:150,total:1150,qr:'forged'};
   const before=JSON.stringify(d),orig={irn:'TEST-ORIGINAL',issueDate:'2026-12-26'};
   const html=SumouInvoicePrint.debitNoteDraft(d,orig);if(JSON.stringify(d)!==before)throw Error('Draft rendering mutated data');
   for(const bad of [{...d,draft:false},{...d,origIrn:'OTHER'},{...d,total:1151},{...d,reason:''}]){
    let rejected=false;try{SumouInvoicePrint.debitNoteDraft(bad,orig)}catch{rejected=true}if(!rejected)throw Error('Invalid debit draft accepted');
   }
   return html;
  });
  await output.setContent(note);
  assert.equal(await output.locator('.inv-title h1').innerText(),'DRAFT DEBIT NOTE');
  assert.match(await output.locator('.inv-title .ar').innerText(),/مسودة إشعار مدين/);
  assert.match(await output.locator('.inv-notice').innerText(),/NOT CLEARED.*NOT A TAX INVOICE/);
  assert.match(await output.locator('.cn-reason').innerText(),/<escaped>/);
  assert.match(await output.locator('.inv-totals .due').innerText(),/1,150.00/);
  assert.equal(await output.locator('.inv-qr svg,.inv-print button').count(),0);
  assert.doesNotMatch(note,/forged|CREDIT NOTE/);
  const debitPdf=await PDFDocument.load(await output.pdf({preferCSSPageSize:true,printBackground:true}));assert.equal(debitPdf.getPageCount(),1);
  console.log('PASS bilingual invoice layouts, amounts, stamp area and PDF pagination; 383 internal draft only, no final print control or QR');

 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
