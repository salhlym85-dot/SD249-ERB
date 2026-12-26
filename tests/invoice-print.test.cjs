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
   const logos=await output.locator('.inv-company img').evaluateAll(images=>images.map(i=>[i.naturalWidth,i.naturalHeight,getComputedStyle(i).transform,getComputedStyle(i).clipPath]));
   assert.deepEqual(logos,Array.from({length:expected},()=>[1921,819,'none','none']));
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
  console.log('PASS bilingual invoice layouts, amounts, stamp area and PDF pagination');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
