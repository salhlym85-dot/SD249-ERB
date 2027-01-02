'use strict';
/* The product screen in the owner's design (2 Jan 2027). Isolated server, made-up data.
   Codes of both series; price, cost, margin and UOM conversion; extra units; vendor lines; blocked entries; old products
   open and save without losing anything; a user without purchasing access sees no cost; phone width. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'product-screen-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2027';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 try{
 const p=await(await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.suppliers=[{id:'s1',name:'Sample Vendor A'},{id:'s2',name:'Sample Vendor B'}];
 const old=[{id:'old-eq',code:'SA-EQ-00001',name:'Old crane',nameAr:'رافعة',type:'rental',unit:'EA',price:350,cost:0,cat:'S',reason:'',incomeAccount:'4000',salesAccount:'',payableAccount:'',inventoryAccount:'',expenseAccount:'',account:'4000',barcode:'',minStock:0,reorderQty:0,uoms:[{unit:'SHIFT',factor:12}],trackLot:false,trackSerial:false,defaultVendorId:'s2',category:'Cranes'},
  {id:'old-mt',code:'SA-MT-00001',name:'Old plate',nameAr:'',type:'material',unit:'EA',price:1000.5,cost:700.25,cat:'Z',reason:'VATEX-SA-32 export',incomeAccount:'',salesAccount:'4100',payableAccount:'',inventoryAccount:'1200',expenseAccount:'',account:'4100',barcode:'123',minStock:5,reorderQty:10,uoms:[{unit:'BOX',factor:12}],trackLot:true,trackSerial:false}];
 seed.items=JSON.parse(JSON.stringify(old));
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username:'seller',name:'Seller',password,role:'custom',permissions:{sales:'write',inventory:'write'}},headers:{'X-ERP':'1'}})).ok());
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const settle=()=>p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
 const conflict=()=>p.evaluate(()=>ERPCloud.state.conflict?.error||null);
 const open=async id=>{await p.evaluate(id=>{avDirty=null;pdA=null;go('items','sales');avOpen('items',id);},id);await p.locator('#pdRoot #f-nameEn').waitFor();};
 const create=async()=>{await p.evaluate(()=>{avDirty=null;pdA=null;go('items','sales');prNew();});await p.locator('#pdRoot #f-nameEn').waitFor();await p.waitForTimeout(200);};
 const save=async()=>{await p.getByRole('button',{name:'Save product',exact:true}).click();await p.waitForTimeout(500);await settle();};
 const tab=t=>p.evaluate(t=>pdGo(t),t);

 /* Old products: open and save without changing anything. Only the new fields may be added. */
 // The old form also stored an empty category.
 const added=['category','favourite','vatBuy','track','note','sdEn','sdAr','bdEn','bdAr','otherUoms','vendorLines'];
 for(const was of old){
  await open(was.id);await save();assert.equal(await conflict(),null);
  const now=await p.evaluate(id=>S.items.find(i=>i.id===id),was.id);
  for(const [k,v] of Object.entries(was))assert.deepEqual(now[k],v,`${was.code}: ${k} kept`);
  assert.deepEqual(Object.keys(now).filter(k=>!(k in was)&&!added.includes(k)&&k!=='defaultVendorId'),[],'nothing else added');
 }
 assert.deepEqual(await p.evaluate(()=>S.items[0].vendorLines),[{vendorId:'s2',qty:0,unit:'EA',price:'',lead:1,currency:'SAR'}],'default vendor became the first line, price empty');
 console.log('PASS old products keep every value');

 /* Each series gets the next code; new equipment starts per Hour. */
 await create();await p.fill('#f-nameEn','Crane 50T');assert.equal(await p.inputValue('#f-uom'),'Hour');
 await p.fill('#f-rate','100');await p.fill('#f-cost','80');
 await tab('prices');const table=(await p.locator('.pt').innerText()).replace(/\s+/g,' ');
 for(const x of ['1,000.00','6,000.00','26,000.00','20.0%'])assert.ok(table.includes(x),x);
 await tab('gen');assert.match(await p.locator('#inc').innerText(),/115\.00/);
 for(const [u,price,cost] of [['Day','1000','800'],['Week','6000','4800'],['Month','26000','20800'],['Hour','100','80']]){await p.selectOption('#f-uom',u);assert.deepEqual([await p.inputValue('#f-rate'),await p.inputValue('#f-cost')],[price,cost],u);}
 await p.selectOption('#f-uom','EA');assert.equal(await p.inputValue('#f-rate'),'');await save();assert.match(await p.locator('[data-e=rate]').innerText(),/sales price/);
 await p.selectOption('#f-uom','Hour');assert.equal(await p.inputValue('#f-rate'),'100','back to the time price');
 await p.selectOption('#f-uom','Month');await p.fill('#f-rate','10000');await p.selectOption('#f-uom','Hour');await p.selectOption('#f-uom','Month');assert.equal(await p.inputValue('#f-rate'),'10000');
 await p.selectOption('#f-uom','Hour');await save();assert.equal(await conflict(),null);
 assert.deepEqual(await p.evaluate(()=>{const i=S.items.at(-1);return [i.code,i.unit,i.price];}),['SA-EQ-00101','Hour',38.461538],'six decimals kept');
 console.log('PASS conversion, margin, required price, equipment code');

 await create();await p.locator('.seg button',{hasText:'Material supply'}).click();await p.fill('#f-nameEn','Plate');await p.fill('#f-price','1150');await p.fill('#f-cost','800');
 await tab('units');await p.getByRole('button',{name:'+ Add unit'}).click();await p.locator('.ur input').nth(0).fill('BOX');await p.locator('.ur input').nth(1).fill('12');
 await tab('prices');const mt=(await p.locator('.pt').innerText()).replace(/\s+/g,' ');assert.ok(mt.includes('350.00 (30.4%)'),mt);assert.ok(mt.includes('13,800.00'));
 await save();assert.equal(await conflict(),null);
 assert.deepEqual(await p.evaluate(()=>{const i=S.items.at(-1);return [i.code,i.type,i.price,i.cost,i.uoms];}),['SA-MT-00101','material',1150,800,[{unit:'BOX',factor:12}]]);
 console.log('PASS material code, margin, extra unit');

 /* Vendor lines. */
 await create();await p.locator('.seg button',{hasText:'Material supply'}).click();await p.fill('#f-nameEn','Cement');await p.fill('#f-unit','Kg');
 await tab('buy');await p.fill('.vt input[list=l-vend]','Sample Vendor A');await p.locator('.vt select').selectOption('Ton');await p.locator('.vt tr.has td:nth-child(4) input').fill('3000');
 assert.match(await p.locator('.vt tr.sub').first().innerText(),/3\.00 SAR per Kg/);
 await p.locator('.vt select').selectOption('Box');assert.match(await p.locator('.vt tr.sub').first().innerText(),/not linked/);
 await tab('units');await p.getByRole('button',{name:'+ Add unit'}).click();await p.locator('.ur input').nth(0).fill('Box');await p.locator('.ur input').nth(1).fill('25');
 await tab('buy');assert.match(await p.locator('.vt tr.sub').first().innerText(),/120\.00 SAR per Kg/);
 const blocked=async(pattern)=>{await save();assert.match(await p.locator('.vt tr.sub .e1').allInnerTexts().then(x=>x.join(' ')),pattern);};
 await p.fill('.vt input[list=l-vend]','Nobody');await blocked(/from the list/);
 await p.fill('.vt input[list=l-vend]','');await blocked(/Choose a vendor/);
 await p.fill('.vt input[list=l-vend]','Sample Vendor A');await p.locator('.vt tr.has td:nth-child(2) input').fill('-1');await blocked(/below zero/);
 await p.locator('.vt tr.has td:nth-child(2) input').fill('');await p.getByRole('button',{name:'Add a line'}).click();
 await p.locator('.vt input[list=l-vend]').nth(1).fill('Sample Vendor A');await p.locator('.vt select').nth(1).selectOption('Box');await blocked(/already has a line/);
 await p.locator('.vt input[list=l-vend]').nth(1).fill('');await save();assert.equal(await conflict(),null);
 assert.equal(await p.evaluate(()=>S.items.at(-1).vendorLines.length),1,'the empty line is ignored');
 console.log('PASS vendor lines');

 /* Blocked entries show on their tab. */
 const count=await p.evaluate(()=>S.items.length);
 await create();await save();assert.match(await p.locator('[data-e=nameEn]').innerText(),/English name/);
 await p.fill('#f-nameEn','X');await p.fill('#f-rate','5');await p.selectOption('#f-vat','Z');await save();assert.match(await p.locator('[data-e=reason]').innerText(),/VATEX/);
 await p.selectOption('#f-vat','S');await tab('acc');await p.fill('#f-income','No such account');await tab('gen');await save();
 assert.equal(await p.locator('.od-tabs button.on').innerText().then(t=>t.startsWith('Accounting')),true,'opens the tab with the error');
 assert.equal(await p.evaluate(()=>S.items.length),count,'nothing saved');
 console.log('PASS blocked entries');

 /* Discard writes nothing; delete takes the files with it. */
 await open('old-eq');const snap=await p.evaluate(()=>JSON.stringify(S.items));await p.fill('#f-nameEn','Changed');await p.getByRole('button',{name:'Discard',exact:true}).click();await p.waitForTimeout(200);
 assert.equal(await p.evaluate(()=>JSON.stringify(S.items)),snap);
 await create();await p.fill('#f-nameEn','With file');await p.fill('#f-rate','10');await tab('docs');
 await p.setInputFiles('.up input',{name:'sheet.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF')});await save();assert.equal(await conflict(),null);
 const withFile=await p.evaluate(()=>S.items.at(-1).id);assert.equal(await p.evaluate(id=>S.itemAttachments.filter(f=>f.itemId===id).length,withFile),1);
 await open(withFile);await p.getByRole('button',{name:'Delete',exact:true}).click();await p.locator('#prDel button',{hasText:'Delete'}).click();await p.waitForTimeout(300);await settle();
 assert.equal(await conflict(),null);assert.equal(await p.evaluate(id=>S.items.some(i=>i.id===id)||S.itemAttachments.some(f=>f.itemId===id),withFile),false);
 console.log('PASS discard, files and delete');

 /* Without purchasing access no cost, margin or vendor price is on screen. */
 const S2=await(await b.newContext({baseURL:base})).newPage();S2.on('pageerror',e=>errors.push('seller: '+e.message));S2.on('dialog',d=>d.accept());
 assert.ok((await S2.request.fetch('/api/login',{method:'POST',data:{username:'seller',password},headers:{'X-ERP':'1'}})).ok());await S2.goto('/');await S2.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 assert.equal(await S2.evaluate(()=>canView('po')),false);
 await S2.evaluate(()=>{go('items','sales');avOpen('items','old-mt');});await S2.locator('#pdRoot #f-nameEn').waitFor();
 assert.equal(await S2.locator('#f-cost').count(),0);
 await S2.evaluate(()=>pdGo('prices'));assert.doesNotMatch(await S2.locator('.pt').innerText(),/Cost|Margin/);
 await S2.evaluate(()=>pdGo('buy'));assert.equal(await S2.locator('.vt').count(),0);
 await S2.getByRole('button',{name:'Save product',exact:true}).click();await S2.waitForTimeout(800);await S2.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
 assert.equal(await S2.evaluate(()=>ERPCloud.state.conflict?.error||null),null);
 assert.equal(await S2.evaluate(()=>S.items.find(i=>i.id==='old-mt').cost),700.25,'hidden cost is kept');
 console.log('PASS cost hidden without purchasing access');

 /* Phone: no sideways scrolling on any tab, English and Arabic. */
 await p.setViewportSize({width:390,height:800});
 for(const lang of ['en','ar']){await p.evaluate(l=>localStorage.setItem('sumou-erp-language',l),lang);await p.reload();await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
  await open('old-mt');for(const t of ['gen','sales','prices','buy','units','acc','docs']){await tab(t);await p.waitForTimeout(100);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),`${lang} ${t}: no sideways scroll`);}}
 assert.deepEqual(await p.locator('#pdRoot .od-actions button').evaluateAll(b=>b.map(x=>x.offsetParent!==null)),[true,true,true,true,true,true],'every action is reachable on a phone');
 console.log('PASS phone, English and Arabic');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
