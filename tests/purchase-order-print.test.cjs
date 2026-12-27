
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
  for(const c of [{name:'po-standard',rows:3,vatShow:true},{name:'po-many-items',rows:80,vatShow:true},{name:'po-custom-no-vat',rows:4,vatShow:false,extra:20}]){
   const src=await app.evaluate(async c=>{
    S.suppliers=[{id:'test-sup',name:'Sample Supplier Co.',nameAr:'شركة المورد التجريبي',address:'Al Khobar, Saudi Arabia'}];
    S.company={nameEn:'Sumou Al Awael Co. Ltd.',nameAr:'شركة سمو الأوائل المحدودة',street:'Sample Street',city:'Al Khobar',postal:'31952'};
    const w={...DEFAULT_PO_WORDING,sigName:'Sample Signer',sigTitle:'Manager'};
    if(c.extra)w.annexure+='\n'+Array.from({length:c.extra},(_,i)=>'Additional annex clause '+String(i+1).padStart(2,'0')+': All required technical documentation shall be submitted to the buyer.').join('\n');
    const d={id:'test-po',no:'PO-TEST-001',date:'2026-12-07',supplierId:'test-sup',payTerms:'30D',vatShow:c.vatShow,net:1234567.89,vat:185185.18,total:1419753.07,conditions:'Special condition sample retained.',wording:w,lines:Array.from({length:c.rows},(_,i)=>({desc:'PO test item '+String(i+1).padStart(3,'0')+' - Rental equipment',descAr:i===0?'معدات ثقيلة للاختبار':'',qty:1,unit:'MONTH',price:1234567.89,mobRow:i===1}))};
    return {html:poHtml(d,true),word:Array.from(new Uint8Array(await poDocxBlob(d).arrayBuffer()))};
   },c);
   const page=await b.newPage();
   await page.setContent(src.html,{waitUntil:'load'});await page.evaluate(()=>document.fonts.ready);
   assert.equal(await page.locator('[data-k="terms"]').getAttribute('contenteditable'),'true');
   assert.equal(await page.locator('[data-k="cond"]').getAttribute('contenteditable'),'true');
   assert.equal(await page.locator('[data-k="annex"]').getAttribute('contenteditable'),'true');
   assert.equal(await page.locator('table.tbl tbody tr').count(),c.rows);
   const bytes=await page.pdf({path:path.join(out,c.name+'.pdf'),preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false});
   fs.writeFileSync(path.join(out,c.name+'.docx'),Buffer.from(src.word));
   const pdf=await pdfjs.getDocument({data:new Uint8Array(bytes),useSystemFonts:true,disableFontFace:true}).promise;
   const pages=[];
   for(let i=1;i<=pdf.numPages;i++){const p=await pdf.getPage(i),content=await p.getTextContent(),v=p.getViewport({scale:1});assert.ok(Math.abs(v.width-595.3)<2&&Math.abs(v.height-841.9)<2);pages.push(content.items.map(x=>x.str).join(' ').replace(/\s+/g,' '));}
   const terms=pages.findIndex(t=>t.includes('Standard terms and conditions'));
   const annex=pages.findIndex(t=>t.includes('Annexure 1: standard'));
   assert.ok(terms>=0&&annex>terms,c.name+': terms and signatures before the annex page');
   assert.ok(pages.slice(terms,annex).join(' ').includes('Special condition sample retained.'));
   assert.ok(pages.slice(terms,annex).join(' ').includes('Sample Signer'));
   assert.ok(pages.slice(annex).join(' ').includes('Governing Law and Dispute Resolution'));
   if(c.extra)assert.ok(pages.at(-1).includes('Additional annex clause 20'));
   for(let i=0;i<c.rows;i++){const label='PO test item '+String(i+1).padStart(3,'0');assert.equal(pages.join(' ').split(label).length-1,1,c.name+': item '+i);}
   assert.equal(pages.join(' ').split(c.vatShow?'GRAND TOTAL (incl. VAT)':'TOTAL (excl. VAT)').length-1,1);
   assert.ok(pages.slice(0,annex).join(' ').includes(c.vatShow?'1,419,753.07':'1,234,567.89'));
   if(c.rows>50)assert.ok(pages.slice(0,annex).filter(t=>t.includes('Unit price')).length>=2);
   console.log('PASS '+c.name+': '+pages.length+' A4 pages; prices '+terms+' page(s); terms start page '+(terms+1)+'; annex starts page '+(annex+1));
   await pdf.destroy();await page.close();
  }
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exit(1);});
