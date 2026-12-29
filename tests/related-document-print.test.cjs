'use strict';
const assert=require('node:assert/strict'),path=require('path'),{pathToFileURL}=require('url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const pdfjs=await import(process.env.PDFJS_MODULE?pathToFileURL(process.env.PDFJS_MODULE).href:'pdfjs-dist/legacy/build/pdf.mjs');
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--no-sandbox']});
 try{
 const app=await browser.newPage();await app.goto(pathToFileURL(path.resolve(__dirname,'../public/index.html')).href);
 await app.waitForFunction(()=>typeof sumouFitSheet==='function'&&typeof docHtml==='function');
 for(const kind of ['cpo','so','delivery','rfq','receipt','cts','sts','voucher'])for(const count of (kind==='voucher'?[1]:[1,5,60])){
 const html=await app.evaluate(({kind,count})=>{
  S.company={...S.company,letterheadMode:'builtin'};S.customers=[{id:'c',name:'Synthetic Industrial Contracting Company Ltd.',nameAr:'شركة اختبار صناعية',address:'King Fahd Road, Al Khobar 34425',attention:'Procurement Department',vatNo:'300000000000003'}];
  S.suppliers=[{id:'s',name:'Synthetic Industrial Supplier'}];
  const lines=Array.from({length:count},(_,i)=>({id:'l'+i,desc:'ItemMark'+String(i+1).padStart(3,'0'),descAr:'مادة اختبار',unit:'EA',qty:1,price:100,net:100,cat:'S',remarks:'Delivered as agreed'}));
  const d={id:'d',no:'TEST-DOCUMENT-001',date:'2026-12-29',customerId:'c',supplierId:'s',custPoNo:'CPO-001',cpoNo:'CPO-001',validFrom:'2026-12-29',validTo:'2027-01-10',lines,net:count*100,vat:count*15,total:count*115,payTerms:'30D',conditions:'Confirm delivery on agreed dates.',terms:'Terms reference agreed in writing.'};
  S.customerPos=[d];S.salesOrders=[d];S.purchaseOrders=[d];S.invoices=[];
  let output='';dpOpen=(h)=>{output=h;};
  if(kind==='cpo'||kind==='so')return docHtml(kind,'d');
  if(kind==='delivery'){S.deliveryNotes=[{...d,rows:lines,location:'Customer site',vehicle:'TEST-123',driver:'Synthetic Driver',project:'Industrial site',notes:'Handle with care.'}];dnPrint('d',true);}
  if(kind==='rfq'){S.rfqs=[{...d,note:'Please confirm lead time.'}];g1RfqPrint('d','s',true);}
  if(kind==='receipt'){S.poReceipts=[{...d,poId:'d',lines:lines.map(l=>({...l,poLineId:l.id}))}];canView=()=>true;previewGoodsReceipt('d');}
  if(kind==='cts'){S.customerTimesheets=[{...d,soId:'d',startDate:'2026-12-01',endDate:'2026-12-29',rows:lines.map(l=>({soLineId:l.id,day:'2026-12-29',qty:1,remark:'Completed'}))}];wfCTSPrint('d',true);}
  if(kind==='sts')return stsHtml({...d,month:'2026-12',startDate:'2026-12-01',endDate:'2026-12-29',type:'eq',rows:lines.map(l=>({name:l.desc,regular:Array(29).fill(8)}))});
  if(kind==='voucher')return dxPage(d.no,'<h1>PAYMENT VOUCHER</h1>'+dxKV([[{k:'Reference'},{v:lines[0].desc}]])+dxSig(['Prepared by','Approved by']));
  return output;
 },{kind,count});
 assert.ok(html.includes('sl-fit-content'),kind+' missing actual fitted template');
 const page=await browser.newPage();await page.setContent(html,{waitUntil:'load'});await page.evaluate(()=>document.fonts.ready);
 const bytes=await page.pdf({preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false});
 const scale=await page.locator('.sl-fit-content').getAttribute('data-page-fit');
 const doc=await pdfjs.getDocument({data:new Uint8Array(bytes),useSystemFonts:true,disableFontFace:true}).promise;
 let txt='';for(let i=1;i<=doc.numPages;i++){txt+=(await (await doc.getPage(i)).getTextContent()).items.map(t=>t.str).join(' ');}
 txt=txt.normalize('NFKC').replace(/\s+/g,'');
 if(count<=5)assert.equal(doc.numPages,1,kind+' '+count+' short document (scale '+scale+')');
 else assert.ok(doc.numPages>1&&scale==='1',kind+' large document should paginate normally');
 for(let i=1;i<=count;i++)assert.equal(txt.split('ItemMark'+String(i).padStart(3,'0')).length-1,1,kind+' lost/duplicated item '+i);
 console.log('PASS',kind,count,doc.numPages+' pages','scale '+scale);
 await doc.destroy();await page.close();
 }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
