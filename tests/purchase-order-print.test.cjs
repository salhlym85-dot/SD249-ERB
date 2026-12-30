
'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert/strict'),{pathToFileURL}=require('url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const out=process.env.QUOTE_TEST_OUTPUT||fs.mkdtempSync(path.join(os.tmpdir(),'sumou-po-pdf-'));fs.mkdirSync(out,{recursive:true});
 const pdfjs=await import(process.env.PDFJS_MODULE?pathToFileURL(process.env.PDFJS_MODULE).href:'pdfjs-dist/legacy/build/pdf.mjs');
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--no-sandbox']});
 try{
  const app=await b.newPage();
  await app.goto(pathToFileURL(path.join(__dirname,'../public/index.html')).href);
  await app.waitForFunction(()=>typeof poHtml==='function'&&typeof poDocxBlob==='function');
  for(const c of [{name:'po-short-annex',rows:1,vatShow:true,short:true,one:true},{name:'po-short-rich',rows:3,vatShow:true,short:true,one:true,art:true},{name:'po-standard',rows:3,vatShow:true},{name:'po-many-items',rows:80,vatShow:true},{name:'po-custom-no-vat',rows:4,vatShow:false,extra:20}]){
   const src=await app.evaluate(async c=>{
    S.suppliers=[{id:'test-sup',name:'Sample Supplier Co.',nameAr:'شركة المورد التجريبي',address:'Al Khobar, Saudi Arabia'}];
    S.company={nameEn:'Sumou Al Awael Co. Ltd.',nameAr:'شركة سمو الأوائل المحدودة',street:'Sample Street',city:'Al Khobar',postal:'31952',letterheadMode:'builtin'};
    const w={...DEFAULT_PO_WORDING,sigName:'Sample Signer',sigTitle:'Manager'};
    if(c.short)Object.assign(w,{intro:'Please supply the agreed equipment.',terms:'Supply at agreed site.\nPayment terms: 30 days.',witness:'Signed by authorized parties.',annexure:'1. Delivery terms:\nDelivery as agreed.\n2. Inspection:\nInspect at site.'});
    if(c.extra)w.annexure+='\n'+Array.from({length:c.extra},(_,i)=>'Additional annex clause '+String(i+1).padStart(2,'0')+': All required technical documentation shall be submitted to the buyer.').join('\n');
    const d={id:'test-po',no:'PO-TEST-001',date:'2026-12-07',supplierId:'test-sup',payTerms:'30D',vatShow:c.vatShow,net:1234567.89,vat:185185.18,total:1419753.07,conditions:'Special condition sample retained.',wording:w,lines:Array.from({length:c.rows},(_,i)=>({desc:'PO test item '+String(i+1).padStart(3,'0')+' - Rental equipment',descAr:i===0?'معدات ثقيلة للاختبار':'',qty:1,unit:'MONTH',price:1234567.89,mobRow:i===1}))};
    const art=c.art?{signature:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGQAAAAZCAYAAADHXotLAAABR0lEQVR4nO2a7RGCMAyGxTVgEhgHxmIdNmGP+AuuYD/SNkmj5L3reeqZJn14Q6t2APAy6dG7dQKmqwyIMhUDGaYF3EcTjbqSe4gPwr6tHUlGD1dVy3IhDNMC5pZ6ZQO5L/q+rd0dDEViJTn9wwWR1bLcgn0tKvU+h/6tfaIdglls6RYWyulXnOLLE+2Q48PYq4/TLbHYLVyaI1/Ld5+jgJQWybE4mJiaoOS21CSQ2uJSV0RprFScllBqakYDqS2KEqyGthmbq2a+KBDqglosqtS9jCp+EAhXITlFUOXAEac2VkhJIFxWlz7TUGxMqHKJyQtEqvdizhFc7sQ6kzqHlL6ASO9OQoc4SWdqOu1fgGjZKkrviCTmRAsAztGPM/TjDO5rkkNy7pZ1xsbpEE2n2yfr/HLxgGAw2qroF0MTn+xPDspkQJTpA4j4TSukPxdSAAAAAElFTkSuQmCC',signatureMm:28}:null;
    return {html:poHtml(d,!c.art,art),word:Array.from(new Uint8Array(await poDocxBlob(d,art).arrayBuffer()))};
   },c);
   const page=await b.newPage();
   await page.setContent(src.html,{waitUntil:'load'});await page.evaluate(()=>document.fonts.ready);
   assert.equal(await page.locator('[data-k="terms"]').getAttribute('contenteditable'),String(!c.art));
   assert.equal(await page.locator('[data-k="cond"]').getAttribute('contenteditable'),String(!c.art));
   assert.equal(await page.locator('[data-k="annex"]').getAttribute('contenteditable'),String(!c.art));
   assert.equal(await page.locator('table.tbl tbody tr').count(),c.rows);
   assert.equal(await page.locator('.sl-head,.sl-foot').count(),2);
   assert.equal(await page.locator('.annex').evaluate(el=>getComputedStyle(el).fontSize),'10.8px');
   if(c.art){assert.equal(await page.locator('img[alt="Authorized signature"]').count(),1);assert.ok(await page.locator('img[alt="Authorized signature"]').evaluate(el=>el.complete&&el.naturalWidth>0));}
   const bytes=await page.pdf({path:path.join(out,c.name+'.pdf'),preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false});
   fs.writeFileSync(path.join(out,c.name+'.docx'),Buffer.from(src.word));
   const pdf=await pdfjs.getDocument({data:new Uint8Array(bytes),useSystemFonts:true,disableFontFace:true}).promise;
   const pages=[];
   for(let i=1;i<=pdf.numPages;i++){const p=await pdf.getPage(i),content=await p.getTextContent(),v=p.getViewport({scale:1});assert.ok(Math.abs(v.width-595.3)<2&&Math.abs(v.height-841.9)<2);pages.push(content.items.map(x=>x.str).join(' ').replace(/\s+/g,' '));}
   const terms=pages.findIndex(t=>t.includes('Standard terms and conditions'));
   const annex=pages.findIndex(t=>t.includes('Annexure 1: standard'));
   const text=pages.join(' ');
   assert.ok(terms>=0&&annex>=terms,c.name+': terms and signatures before annex, on the same sheet if space permits');
   assert.ok(text.indexOf('Sample Signer')>=0&&text.indexOf('Sample Signer')<text.indexOf('Annexure 1: standard'));
   assert.ok(text.includes('Special condition sample retained.'));
   assert.ok(text.includes(c.short?'Inspect at site.':'Governing Law and Dispute Resolution'));
   assert.ok(text.includes('This document is not a tax invoice'));
   if(c.one)assert.equal(pdf.numPages,1,c.name+': short terms and approved letterhead fit one sheet');
   if(c.rows>50||c.extra)assert.ok(pdf.numPages>1);
   if(c.extra)assert.ok(pages.at(-1).includes('Additional annex clause 20'));
   for(let i=0;i<c.rows;i++){const label='PO test item '+String(i+1).padStart(3,'0');assert.equal(pages.join(' ').split(label).length-1,1,c.name+': item '+i);}
   assert.equal(pages.join(' ').split(c.vatShow?'GRAND TOTAL (incl. VAT)':'TOTAL (excl. VAT)').length-1,1);
   assert.ok(pages.slice(0,annex+1).join(' ').includes(c.vatShow?'1,419,753.07':'1,234,567.89'));
   if(c.rows>50)assert.ok(pages.slice(0,annex+1).filter(t=>t.includes('Unit price')).length>=2);
   console.log('PASS '+c.name+': '+pages.length+' A4 pages; prices '+terms+' page(s); terms start page '+(terms+1)+'; annex starts page '+(annex+1));
   await pdf.destroy();await page.close();
  }

  // Actual purchase-request print route (not a hand-built fixture HTML).
  for(const c of [{name:'prf-one',rows:1,builtin:true},{name:'prf-five',rows:5,builtin:true},{name:'prf-five-generated',rows:5,builtin:false},{name:'prf-long',rows:60,builtin:true}]){
   const html=await app.evaluate(async c=>{
    S.company={nameEn:'Sample Company',nameAr:'شركة تجريبية',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Road',city:'Riyadh',postal:'12345',letterheadMode:c.builtin?'builtin':'generated'};
    S.suppliers=[{id:'sup',name:'Synthetic Supplier Company',nameAr:'شركة المورد التجريبي',address:'Al Khobar, KSA',crn:'1010000001',unifiedNo:'7000000000',attention:'Procurement Contact'}];
    S.projects=[{id:'project',code:'P-001',name:'Synthetic Project'}];
    S.purchaseRequests=[{id:'prf',no:'PRF-PRINT-001',date:'2026-12-07',needBy:'2026-12-10',requestedBy:'Synthetic Requester',department:'Procurement',projectId:'project',site:'Synthetic delivery site in Al Khobar, Saudi Arabia',priority:'Urgent',supplierId:'sup',purpose:'Equipment requested for scheduled site operations. Submit the required inspection documents.',status:'approved',approvedBy:'Sample Approver',approvedOn:'2026-12-08',lines:Array.from({length:c.rows},(_,i)=>({desc:'PRF item '+String(i+1).padStart(3,'0')+' Rental equipment',qty:1,unit:'EA',estPrice:100,remarks:'Site delivery'}))}];
    let captured='';const saved=window.open;window.open=()=>({closed:false,document:{write(v){captured=v;},close(){}},close(){}});
    try{await window.erpPrfPrint('prf',false);return captured;}finally{window.open=saved;}
   },c);
   assert.ok(html,c.name+': actual print route returned HTML');
   const page=await b.newPage();await page.setContent(html,{waitUntil:'load'});await page.evaluate(()=>document.fonts.ready);
   assert.equal(await page.locator('.prf-print .grid tbody tr').count(),c.rows+1);
   assert.equal(await page.locator('.prf-print .grid thead').evaluate(el=>getComputedStyle(el).display),'table-header-group');
   assert.equal(await page.locator('.prf-print .grid td').first().evaluate(el=>getComputedStyle(el).fontSize),'12.5px');
   if(c.builtin)assert.equal(await page.locator('.sl-head,.sl-foot').count(),2);
   const bytes=await page.pdf({path:path.join(out,c.name+'.pdf'),preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false});
   const pdf=await pdfjs.getDocument({data:new Uint8Array(bytes),useSystemFonts:true,disableFontFace:true}).promise;
   const pages=[];for(let i=1;i<=pdf.numPages;i++){const p=await pdf.getPage(i),v=p.getViewport({scale:1});assert.ok(Math.abs(v.width-595.3)<2&&Math.abs(v.height-841.9)<2);pages.push((await p.getTextContent()).items.map(x=>x.str).join(' ').replace(/\s+/g,' '));}
   const text=pages.join(' ');
   assert.ok(text.includes('Synthetic Requester')&&text.includes('Sample Approver')&&text.includes('Equipment requested for scheduled site operations'));
   assert.ok(text.includes('Purchasing raises the purchase order only after this request is approved.'));
   assert.equal(text.split('Estimated total (excl. VAT)').length-1,1);
   for(let i=0;i<c.rows;i++)assert.equal(text.split('PRF item '+String(i+1).padStart(3,'0')).length-1,1,c.name+' item '+i);
   if(c.rows<=5)assert.equal(pages.length,1,c.name+': rich request must fit one readable page');
   else {assert.ok(pages.length>1);assert.ok(pages.filter(x=>x.includes('Est. price')).length>=2);}
   console.log('PASS '+c.name+': '+pages.length+' A4 pages; complete items, total, approval and note');
   await pdf.destroy();await page.close();
  }
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exit(1);});
