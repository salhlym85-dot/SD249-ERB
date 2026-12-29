'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert/strict'),{pathToFileURL}=require('url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const out=process.env.QUOTE_TEST_OUTPUT||fs.mkdtempSync(path.join(os.tmpdir(),'sumou-quote-pdf-'));fs.mkdirSync(out,{recursive:true});
 const pdfjs=await import(process.env.PDFJS_MODULE?pathToFileURL(process.env.PDFJS_MODULE).href:'pdfjs-dist/legacy/build/pdf.mjs');
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--no-sandbox']});
 try{
  const app=await b.newPage();app.on('pageerror',e=>console.error('ERP page error:',e.message));
  await app.goto(pathToFileURL(path.join(__dirname,'../public/index.html')).href);
  await app.waitForFunction(()=>typeof qtHtml==='function'&&typeof qtDocxBlob==='function');
  const cases=[
   {name:'equipment-single',kind:'EQ',rows:1,extra:0,vatShow:true,expectOne:true},
   {name:'equipment-short',kind:'EQ',rows:2,extra:0,vatShow:true,expectOne:true},
   {name:'equipment-five',kind:'EQ',rows:5,extra:0,vatShow:true,expectOne:true},
   {name:'equipment-ten',kind:'EQ',rows:10,extra:0,vatShow:false},
   {name:'equipment-wide-descriptions',kind:'EQ',rows:5,extra:0,vatShow:true,wide:true},
   {name:'materials-short',kind:'MT',rows:3,extra:0,vatShow:true,expectOne:true},
   {name:'materials-five',kind:'MT',rows:5,extra:0,vatShow:true,expectOne:true},
   ...[1,2,3].map(rows=>({name:'materials-rich-'+rows,kind:'MT',rows,extra:0,vatShow:true,rich:true,expectOne:true})),
   ...[3,5].map(rows=>({name:'equipment-rich-'+rows,kind:'EQ',rows,extra:0,vatShow:true,rich:true,expectOne:true})),
   {name:'equipment-many-items',kind:'EQ',rows:80,extra:0,vatShow:true,timesheet:true},
   {name:'materials-long-conditions',kind:'MT',rows:4,extra:38,vatShow:true},
   {name:'materials-very-long-conditions',kind:'MT',rows:4,extra:80,vatShow:true}
  ];
  for(const c of cases){
   const src=await app.evaluate(async c=>{
    S.customers=[{id:'test-cust',name:c.rich?'Realistic Synthetic Industrial and Contracting Company Limited':'Test Company',nameAr:c.rich?'شركة تجريبية للمقاولات والخدمات الصناعية المحدودة':'',address:c.rich?'Building 1234, Unit 55, King Fahd Road\nAl Khobar 34425, Eastern Province, Saudi Arabia':'Al Khobar, Saudi Arabia',vatNo:c.rich?'300000000000003':'',attention:'Procurement Team'}];
    const conditions=Array.from({length:c.extra},(_,i)=>'Custom clause '+String(i+1).padStart(2,'0')+': These additional conditions govern the supply and delivery of the materials and shall remain effective as mutually agreed in writing by both parties.').join('\n');
    const d={id:'qt-test',kind:c.kind,no:'QT-TEST-001',date:'2026-12-07',validUntil:'2026-12-14',customerId:'test-cust',contact:{name:'Test Contact',title:c.rich?'Marketing Executive':'',phone:c.rich?'+966500000000':'',email:'test@example.invalid'},subject:'TEST QUOTATION SUBJECT',payTerms:'30D',vatShow:c.vatShow,net:2000,vat:300,total:2300,transport:c.kind==='MT'?100:0,conditions,lines:Array.from({length:c.rows},(_,i)=>({desc:'Test item '+String(i+1).padStart(3,'0')+' - '+(c.rich?'Heavy duty industrial equipment / materials with specifications and delivery requirements':c.kind==='MT'?'Material product':'Rental equipment'),descAr:c.rich?'وصف المادة التجريبية':'',unit:c.kind==='MT'?'EA':'MONTH',qty:1,price:100,brand:'Test',mob:0,...(c.wide?{desc:'Test item '+String(i+1).padStart(3,'0')+' - '+('Heavy-duty equipment with certified inspection, operator, complete safety documentation and applicable site requirements. ').repeat(4)}:{})})),useTimesheet:!!c.timesheet,timesheet:c.timesheet?Array.from({length:10},(_,i)=>({date:'2026-12-07',equipment:'Test equipment '+i,basis:'hour',qty:10,rate:10,remarks:'Test usage'})):[]};
    let word=null,wordError='';
    try{word=Array.from(new Uint8Array(await qtDocxBlob(d).arrayBuffer()));}catch(e){wordError=e.message;}
    return {html:qtHtml(d),word,wordError};
   },c);
   const page=await b.newPage();await page.setContent(src.html,{waitUntil:'load'});
   await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>fitQuotationTerms());
   const fit=await page.evaluate(()=>({size:getComputedStyle(document.querySelector('.terms li')).fontSize,zoom:getComputedStyle(document.querySelector('#qtTermsInner')).zoom,clauses:document.querySelectorAll('.terms li').length}));
   const clauseStarts=await page.locator('.terms li').evaluateAll(els=>els.map(el=>el.innerText.trim().replace(/\s+/g,' ').slice(0,28)));
   const pdfPath=path.join(out,c.name+'.pdf');
   const bytes=await page.pdf({path:pdfPath,preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false});
   const pdf=await pdfjs.getDocument({data:new Uint8Array(bytes),useSystemFonts:true,disableFontFace:true}).promise;
   const texts=[];
   for(let i=1;i<=pdf.numPages;i++){const p=await pdf.getPage(i),content=await p.getTextContent();texts.push(content.items.map(x=>x.str).join(' ').replace(/\s+/g,' '));}
   const norm=t=>t.normalize('NFKC').replace(/\s+/g,'');
   const has=(t,part)=>norm(t).includes(norm(part));
   const heading=texts.map((t,i)=>has(t,'Terms and conditions')?i:-1).filter(i=>i>=0);
   if(c.extra){assert.equal(heading.length,1,c.name+' — single terms heading');assert.ok(texts.length>2,c.name+' — extensive terms must paginate without shrinking');assert.equal(Number(fit.zoom),1);}else assert.deepEqual(heading,[texts.length-1],c.name+' — terms heading must appear once on final page');
   assert.ok(!texts.join(' ').includes('PRICE SCHEDULE')&&!texts.join(' ').includes('TEST QUOTATION SUBJECT')&&!texts.join(' ').includes('This is a system generated quotation'),c.name+' - requested notices removed');
   if(c.expectOne)assert.equal(texts.length,1,c.name+' - short quotation should fit one page');
   for(let i=0;i<c.rows;i++)assert.equal(norm(texts.join(' ')).split(norm('Test item '+String(i+1).padStart(3,'0'))).length-1,1,c.name+' - item '+i+' preserved');
   for(const part of clauseStarts){assert.ok(texts.some(t=>has(t,part)),c.name+' - clause missing/split: '+part);if(!c.extra)assert.ok(has(texts.at(-1),part),c.name+' - clause missing from final page: '+part);}
   assert.ok(has(c.extra?texts.join(' '):texts.at(-1),c.kind==='MT'?'Quotation Validity:':'Working Hours:'),c.name+' — first standard clause on terms page');
   assert.ok(has(c.extra?texts.join(' '):texts.at(-1),c.kind==='MT'?'Acceptance of Terms:':'Payment Terms:'),c.name+' — final standard clause on terms page');
   assert.ok(has(texts.at(-1),'Prepared by')&&has(texts.at(-1),'Approved by'),c.name+' — sign-off remains on terms page');
   if(c.extra){assert.ok(has(texts.join(' '),'Custom clause 01:')&&has(texts.at(-1),'Custom clause '+String(c.extra).padStart(2,'0')+':'),c.name+' — first and last custom clauses preserved');}
   if(c.rows>=80)assert.ok(texts.length>2);
   if(src.word){fs.writeFileSync(path.join(out,c.name+'.docx'),Buffer.from(src.word));}else assert.ok(c.extra&&src.wordError.includes('too long'),src.wordError);
   console.log('PASS '+c.name+': '+texts.length+' PDF pages; all '+fit.clauses+' clauses on page '+texts.length+'; font '+fit.size+'; scale '+fit.zoom);
   await pdf.destroy();await page.close();
  }
  console.log('Generated test files: '+out);
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exit(1);});

