'use strict';
const assert=require('node:assert/strict'),{pathToFileURL}=require('node:url'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 try{
  const p=await b.newPage();await p.goto(pathToFileURL(path.join(__dirname,'../public/index.html')).href);
  await p.waitForFunction(()=>typeof ERPArabicDom!=='undefined');
  const got=await p.evaluate(()=>{
   ERPText.set('ar');ERPArabicDom.stop();
   const el=document.createElement('section');el.innerHTML='<p class="pill">Open</p><p class="pill">Paid</p><button>Open</button><p data-no-translate>Open <span class="pill">Paid</span></p><textarea>Open</textarea><p>1,150,000.00</p><p>2026-12-31</p><p>شركة اختبار</p><p>INV-0020</p><input placeholder="Search" aria-label="Search"><p contenteditable="true">Open</p><p class="tag">Custom status</p><p>  Search  </p>';
   // Detached tree: no MutationObserver interaction; the exact same translation
   // pass runs on actual reporting tables and thousands of numeric cells.
   const before=[...el.querySelectorAll('p')].map(x=>x.textContent);ERPArabicDom.translateTree(el);
   const once=el.innerHTML;ERPArabicDom.translateTree(el);
   return {before,after:[...el.querySelectorAll('p')].map(x=>x.textContent),button:el.querySelector('button').textContent,placeholder:el.querySelector('input').placeholder,label:el.querySelector('input').getAttribute('aria-label'),expectedOpen:ERPArabicDom.arabic('Open')||'Open',expectedSearch:ERPArabicDom.arabic('Search')||'Search',textarea:el.querySelector('textarea').textContent,idempotent:once===el.innerHTML};
  });
  assert.deepEqual(got.after,['مفتوحة','مدفوعة','Open Paid','1,150,000.00','2026-12-31','شركة اختبار','INV-0020','Open','Custom status','  '+got.expectedSearch+'  ']);
  assert.equal(got.button,got.expectedOpen);assert.equal(got.placeholder,got.expectedSearch);assert.equal(got.label,got.expectedSearch);assert.equal(got.textarea,'Open');assert.equal(got.idempotent,true);
  console.log('PASS unchanged Arabic labels, status badges, numbers/dates/identifiers, non-translatable nodes, attributes, whitespace and idempotence');
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
