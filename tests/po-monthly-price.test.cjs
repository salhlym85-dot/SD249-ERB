'use strict';
/* Equipment purchase order with a monthly price (owner, 27 Dec 2026). Isolated server, synthetic data.
   - 15,000 a month ÷ 260 = 57.692308 an hour on the new order form, on Edit order and on the order itself; or per hour.
   - Vendor bills take the timesheet hours at the hourly price: 280 hours, then 240 hours, both accepted by the server.
   - Copies for the vendor or customer (order, quotation; print and Word) show the monthly price, never the hourly one;
     a discounted quotation prints the discounted monthly price. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'po-monthly-'));process.env.DATA_DIR=tmp;process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026',PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[],dialogs=[];
 const p=await (await b.newContext({baseURL:base,viewport:{width:1440,height:1000}})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>{dialogs.push(d.message());d.accept();});
 const flush=()=>p.evaluate(async()=>{await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},30);});return ERPCloud.state.conflict?.error||null;});
 const toast=()=>p.evaluate(()=>document.getElementById('toast')?.textContent||'');
 const shot=async(n,h=1300)=>{if(!OUT)return;await p.setViewportSize({width:1440,height:h});await p.evaluate(()=>{scrollTo(0,0);const t=document.getElementById('toast');if(t)t.style.display='none';});await p.waitForTimeout(250);await p.screenshot({path:path.join(OUT,n+'.png')});await p.setViewportSize({width:1440,height:1000});};
 const openPo=id=>p.evaluate(id=>{go('po','purchase');poOpen(id);},id);
 try{
  await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
  const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
  seed.company={...seed.company,nameEn:'Sumou Sample Co.',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Al Khobar',postal:'34425'};
  seed.customers=[{id:'c1',name:'Example Customer',terms:30,vatNo:'310000000000003'}];
  seed.suppliers=[{id:'s1',name:'Gulf Hire',terms:15,vatNo:'311111111100003'}];
  seed.items=[{id:'r1',code:'SA-EQ-1',name:'Excavator hire',type:'rental',incomeAccount:'4010',expenseAccount:'5200',payableAccount:'2000',unit:'HR',cat:'S'}];
  seed.fleet=[{id:'u1',code:'EX-20',category:'Excavator',plate:'ABC 1',status:'available',monthRate:30000,account:'4010',ownership:'subhire',supplierId:'s1'}];
  assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
  await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');

  /* ---- new purchase order: 15,000 a month ---- */
  await p.evaluate(()=>{go('po','purchase');ui.newOpen.po=true;render();});
  const nf=p.locator('form[onsubmit="return savePO(event)"]');await nf.waitFor();if(!await nf.locator('.line').count())await nf.locator('button',{hasText:'Add line'}).click();
  const ln=nf.locator('.line').first(),v=c=>ln.locator(c).inputValue();
  assert.equal(await ln.locator('.lf-buy').isHidden(),true,'a material order has no monthly price');
  await nf.locator('[name=supplierId]').selectOption('s1');await nf.locator('[name=kind]').selectOption('equipment');
  await ln.locator('.lmr').fill('15000');
  assert.deepEqual([await v('.lrb'),await v('.lp'),await v('.lq'),await v('.lu')],['month','57.692308','260','HR'],'15,000 ÷ 260');
  await ln.locator('.li').selectOption('r1');assert.deepEqual([await v('.lp'),await v('.lq'),await v('.lmr')],['57.692308','260','15000'],'choosing the product keeps the price');
  await ln.locator('.lrb').selectOption('hour');assert.deepEqual([await v('.lmr'),await v('.lp')],['15000','15000']);
  await ln.locator('.lmr').fill('60');assert.equal(await v('.lp'),'60','hourly option');
  await ln.locator('.lrb').selectOption('month');await ln.locator('.lmr').fill('15000');assert.equal(await v('.lp'),'57.692308');
  await ln.locator('.lp').fill('58');assert.deepEqual([await v('.lrb'),await v('.lmr')],['hour','58'],'a typed hourly price replaces the monthly one');
  await ln.locator('.lrb').selectOption('month');await ln.locator('.lmr').fill('15000');
  await ln.locator('.ld').fill('Excavator EX-20');await shot('po-new');
  await nf.locator('button[value=draft]').click();assert.equal(await flush(),null,await toast());
  const po=await p.evaluate(()=>{const o=S.purchaseOrders[0],l=o.lines[0];return {id:o.id,lid:l.id,kind:o.kind,l:[l.price,l.monthRate,l.qty,l.unit],net:o.net};});
  assert.deepEqual([po.kind,po.l,po.net],['equipment',[57.692308,15000,260,'HR'],15000]);

  /* ---- the order itself: monthly or hourly ---- */
  await openPo(po.id);const price=p.locator('#app [data-po-price]'),basis=p.locator('#app [data-po-basis]');
  assert.deepEqual([await price.inputValue(),await basis.inputValue()],['15000','month']);assert.match(await p.locator('#app [data-po-rate]').innerText(),/57\.692308 \/ hour/);
  await shot('po-draft');
  const set=async(sel,x)=>{if(sel==='basis')await basis.selectOption(x);else{await price.fill(x);await price.dispatchEvent('change');}await p.waitForTimeout(120);return p.evaluate(()=>{const l=S.purchaseOrders[0].lines[0];return [l.price,l.monthRate||0,l.qty];});};
  assert.deepEqual(await set('price','18200'),[70,18200,260]);assert.deepEqual(await set('basis','hour'),[18200,0,260]);assert.deepEqual(await set('price','70'),[70,0,260]);
  assert.deepEqual(await set('basis','month'),[0.269231,70,260]);assert.deepEqual(await set('price','15000'),[57.692308,15000,260]);assert.equal(await flush(),null);

  /* ---- Edit order keeps type and price ---- */
  await p.evaluate(id=>wfEdit('po',id),po.id);const ef=p.locator('#wfOrderForm');await ef.waitFor();
  assert.deepEqual([await ef.locator('[name=kind]').inputValue(),await ef.locator('[name=rateAmount]').inputValue(),await ef.locator('[name=rateBasis]').inputValue()],['service','15000','month']);
  await shot('po-edit');await ef.locator('button[type=submit]').click();assert.equal(await flush(),null,await toast());
  assert.deepEqual(await p.evaluate(()=>{const o=S.purchaseOrders[0];return [o.kind,o.lines[0].price,o.lines[0].monthRate];}),['equipment',57.692308,15000]);

  /* ---- copies: monthly price only ---- */
  const bad=/57\.69|HR\b|Hourly/;
  const text=html=>html.replace(/<style[\s\S]*?<\/style>/g,'').replace(/<svg[\s\S]*?<\/svg>/g,'').replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ');
  const word=async(js,arg,n)=>{const f=path.join(tmp,n+'.docx');fs.writeFileSync(f,Buffer.from(await p.evaluate(js,arg)));return execFileSync('python3',['-I','-c','import zipfile,sys;sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read("word/document.xml"))',f]).toString().replace(/<[^>]+>/g,' ');};
  const table=t=>t.slice(t.search(/DESCRIPTION/i),t.search(/TERMS|Terms and/));
  const poText=text(await p.evaluate(id=>poHtml(S.purchaseOrders.find(x=>x.id===id)),po.id));
  assert.match(poText,/Monthly\s+1\s+15,000\.00/);assert.doesNotMatch(poText,/57\.69/);
  const poWord=await word(async id=>[...new Uint8Array(await poDocxBlob(S.purchaseOrders.find(x=>x.id===id)).arrayBuffer())],po.id,'po');
  assert.match(poWord,/SAR 15,000\.00/);assert.doesNotMatch(poWord,/57\.69/);
  if(OUT){const w=await p.context().newPage();await w.setViewportSize({width:860,height:900});await w.setContent(await p.evaluate(id=>poHtml(S.purchaseOrders.find(x=>x.id===id)),po.id));await w.screenshot({path:path.join(OUT,'po-print.png')});await w.close();}
  const qid=await p.evaluate(()=>{const L=x=>({desc:'Excavator',account:'4010',cat:'S',unit:'HR',qty:260,...x});
    const q=createQuotation({customerId:'c1',date:today(),qkind:'EQ',lines:[L({price:115.384615,rateBasis:'month',rateAmount:30000}),L({price:115.384615,rateBasis:'month',rateAmount:30000,disc:10}),L({price:150,rateBasis:'day',rateAmount:1500}),L({price:95})]});save();return q.id;});
  assert.equal(await flush(),null);
  const qText=text(await p.evaluate(id=>qtHtml(S.quotations.find(x=>x.id===id)),qid));
  for(const re of [/Monthly\s+30,000\.00/,/Monthly\s+27,000\.00/,/Daily\s+1,500\.00/,/95\.00/])assert.match(qText,re);
  assert.doesNotMatch(qText,/115\.38|103\.85|150\.00(?!\d)/,'no hourly price beside the monthly one');
  const qWord=await word(async id=>[...new Uint8Array(await qtDocxBlob(S.quotations.find(x=>x.id===id)).arrayBuffer())],qid,'qt');
  assert.match(qWord,/SAR 30,000\.00/);assert.match(qWord,/SAR 27,000\.00/);assert.doesNotMatch(qWord,/115\.38|103\.85/);
  if(OUT){const w=await p.context().newPage();await w.setViewportSize({width:860,height:900});await w.setContent(await p.evaluate(id=>qtHtml(S.quotations.find(x=>x.id===id)),qid));await w.screenshot({path:path.join(OUT,'qt-print.png')});await w.close();}
  // Older quotations kept the monthly rate before the discount beside the discounted hourly price.
  assert.deepEqual(await p.evaluate(()=>[copyLine({price:103.85,monthRate:30000,disc:10,qty:260,unit:'HR'}),copyLine({price:120,monthRate:30000,qty:260,unit:'HR'}),copyLine({price:80,qty:5,unit:'HR'})].map(l=>[l.unit,l.price,l.qty])),[['MONTHLY',27000,1],['MONTHLY',31200,1],['HR',80,5]]);
  // The sales order copy: monthly price, true amount.
  const soText=text(await p.evaluate(()=>{const l={desc:'Excavator',unit:'HR',qty:280,price:115.384615,monthRate:30000,cat:'S',net:32307.69};S.salesOrders.push({id:'T',no:'T',customerId:'c1',date:today(),lines:[l],net:32307.69,vat:0,total:32307.69});const h=docHtml('so','T');S.salesOrders.pop();return h;}));
  assert.match(soText,/Monthly\s+1\.0769\s+30,000\.00\s+32,307\.69/);assert.doesNotMatch(soText,/115\.38/);

  /* ---- two months: 280 hours, then 240 hours ---- */
  await openPo(po.id);await p.locator('#app [data-po-confirm]').click();await p.waitForTimeout(150);assert.equal(await flush(),null);
  const month=async(n,hours,inv,net)=>{
   // A period in this month and one in the month before, so neither ends after the bill date.
   await p.evaluate(({n,hours})=>{const d=new Date(today().slice(0,7)+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()-n);const m=d.toISOString().slice(0,7),days=[];let left=hours;for(let i=0;i<28;i++){const h=Math.min(10,left);days.push(h);left-=h;}
    (S.supplierTimesheets=S.supplierTimesheets||[]).push({id:'ts'+n,no:'STS-'+n,type:'eq',month:m,supplierId:'s1',status:'approved',startDate:m+'-01',endDate:m+'-28',rows:[{name:'Excavator EX-20',days,overtime:Array(28).fill(null)}]});save();
    go('sts','timesheet');draft.wfSTS='ts'+n;draft.wfSTSPo=S.purchaseOrders[0].id;const box=document.createElement('div');box.id='alloc';box.innerHTML=wfStsCard();document.getElementById('app').append(box);},{n,hours});
   const af=p.locator('#alloc form');assert.equal(await af.locator(`[name="r_${po.lid}"]`).inputValue(),String(hours),'all hours are filled for the only line');
   await af.locator('button',{hasText:'Save allocation'}).click();await p.waitForTimeout(150);assert.equal(await flush(),null,await toast());
   await p.evaluate(id=>billFrom(id),po.id);const bf=p.locator('form[onsubmit="return saveBill(event)"]');await bf.waitFor();await bf.locator('[name=stsId]').waitFor();
   assert.deepEqual([await bf.locator('[name=stsId]').inputValue(),await bf.locator(`[name="q_${po.lid}"]`).inputValue()],['ts'+n,String(hours)],'the timesheet and its hours are chosen');
   if(n===1)await shot('bill');
   await bf.locator('[name=supplierInvNo]').fill(inv);await bf.locator('[data-bill-file]').setInputFiles({name:inv+'.png',mimeType:'image/png',buffer:PNG});
   const count=await p.evaluate(()=>S.bills.length);await bf.locator('button[value=finalize]').click();
   await p.waitForFunction(c=>S.bills.length===c+1,count,{timeout:15000}).catch(async()=>{throw Error('not billed: '+await toast());});assert.equal(await flush(),null,'bill accepted by the server');
   assert.deepEqual(await p.evaluate(()=>{const x=S.bills.at(-1);return [x.lines[0].qty,x.lines[0].price,x.net];}),[hours,57.692308,net]);};
  await month(1,280,'GH-1',16153.85);await month(2,240,'GH-2',13846.15);
  assert.deepEqual(await p.evaluate(()=>{const l=S.purchaseOrders[0].lines[0];return [l.qty,l.billedQty,l.monthRate];}),[520,520,15000]);
  // The unit "Hourly" from the list counts hours like HR.
  assert.equal(await p.evaluate(()=>wfHourly({unit:qtUnitCode('Hourly')})),true);
  assert.deepEqual(errors,[]);
  console.log('PASS purchase order price per month (÷ 260) or hour; vendor bills for 280 and 240 hours; copies show the monthly price only');
 }finally{await b.close();server.close();}
})().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1);});
