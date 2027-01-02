'use strict';
// Real Chromium, isolated synthetic data: layout, button placement and fast navigation.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-visual-consistency-'));
process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 const baseURL='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 try{
  const page=await browser.newPage({baseURL,viewport:{width:1440,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const headers={'X-ERP':'1'};
  assert.ok((await page.request.post('/api/setup',{headers,data:{username:'demo',password:'Visual-test-only-2026'}})).ok());
  assert.ok((await page.request.put('/api/data',{headers,data:{baseRev:0,data:require('../seed/empty-company.json')}})).ok());
  await page.goto('/');await page.waitForFunction(()=>window.ERPCloud?.state?.user&&typeof VIEWS!=='undefined');
  const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const route=async v=>{await page.evaluate(v=>go(v),v);await settle();};
  const shots=process.env.VISUAL_SHOTS;
  if(shots)fs.mkdirSync(shots,{recursive:true});
  const capture=async name=>{if(shots)await page.screenshot({path:path.join(shots,name+'.png'),animations:'disabled'});};
  const timings=[];
  for(const lang of ['en','ar']){
   if(await page.evaluate(()=>document.documentElement.lang)!==lang)await page.locator('#erpLanguage').click();
   await page.waitForFunction(l=>document.documentElement.lang===l,lang);
   for(const width of [1440,360]){
    await page.setViewportSize({width,height:900});
    // Invoices and bills keep exactly one heading and top New / Close action.
    for(const v of ['inv','bill']){
     await route(v);
     const action=page.locator('#app .od-head > button[onclick="toggleNew(\''+v+'\')"]');
     assert.equal(await action.count(),1,v+' one primary action');
     await action.click();await settle();
     assert.equal(await page.locator('#app button[onclick="toggleNew(\''+v+'\')"]').count(),1,v+' one close action');
     assert.equal(await page.locator('#app h2').count(),1,v+' one heading');
     assert.ok(await action.evaluate(b=>b.classList.contains('ghost')),v+' close is secondary');
     assert.ok(await page.locator('#app .card').count()>1,'form and list remain');
     await capture(lang+'-'+width+'-'+v);
     await action.click();await settle();
     assert.ok(await action.evaluate(b=>b.classList.contains('pri')),v+' new restores primary');
    }
    // New always sits in the page header; print/export remain distinct below it.
    for(const [v,handler] of Object.entries({qt:'qtNew',cpo:'cpNew',dnote:'dnWinNew',cts:'ctNew',items:'prNew',eqtypes:'prNew',prf:'prqNew',rfq:'rfqNew',grn:'grnNew',sts:'tsNew',sact:'saNew'})){
     await route(v);
     const primary=page.locator('#app .od-head > button[onclick="'+handler+'()"]');
     assert.equal(await primary.count(),1,v+' exactly one header new action');
     assert.equal(await page.locator('#app .av-toolbar button[onclick="'+handler+'()"]').count(),0,v+' no below-filter duplicate');
     assert.ok(await primary.isEnabled());
     if(v==='qt'||v==='prf')await capture(lang+'-'+width+'-'+v);
    }
    await route('sctl');
    const fields=await page.locator('form.g1-controls').evaluate(f=>Array.from(f.elements).map(e=>e.name).filter(Boolean));
    assert.deepEqual(fields.sort(),['minMargin','maxDisc','creditMode','deliveredOnly','receivedOnly','billFileRequired','allowDirectSO','allowDirectInvoice','allowDirectBill','nonStock','costGuard','equipmentAccount','materialAccount','equipmentCostAccount','if_fileMB','if_files','if_totalMB'].sort());
    assert.equal(await page.locator('.g1-control-group').count(),4);
    const groupLayout=await page.locator('form.g1-controls').evaluate(f=>({
      columns:getComputedStyle(f).gridTemplateColumns.split(' ').length,
      buttonBottom:f.querySelector('.actions').getBoundingClientRect().top>=Math.max(...Array.from(f.querySelectorAll('.g1-control-group')).map(e=>e.getBoundingClientRect().bottom))
    }));
    assert.deepEqual(groupLayout,{columns:width===360?1:2,buttonBottom:true},'groups and bottom save placement');
    await capture(lang+'-'+width+'-controls');
    if(width===360){
     // The primary utility stays reachable and the selected module is shown.
     for(const v of ['sdash','pdash','hrdash','sflow','logs','set','invrep','fleet','contracts','parties']){
      const t=Date.now();await route(v);timings.push(Date.now()-t);
      const nav=await page.evaluate(()=>{
       const rail=document.getElementById('rail'),active=rail.querySelector('button.on'),apps=rail.querySelector('button.gridbtn'),menu=document.querySelector('#nav .menu'),current=menu?.querySelector('.on');
       const rect=e=>e?.getBoundingClientRect();
       const r=rect(rail),a=rect(active),b=rect(apps),m=rect(menu),c=rect(current);
       return {active:!a||a.left>=r.left-2&&a.right<=r.right+2,apps:b.left>=r.left-2&&b.right<=r.right+2,uncovered:!a||active===apps||a.right<=b.left+2||a.left>=b.right-2,launcherOpaque:!getComputedStyle(apps).backgroundColor.startsWith('rgba'),submenu:!c||c.left>=m.left-2&&c.right<=m.right+2,overflow:document.documentElement.scrollWidth>innerWidth+2};
      });
      assert.deepEqual(nav,{active:true,apps:true,uncovered:true,launcherOpaque:true,submenu:true,overflow:false},v+' visible navigation '+lang);
      const grid=page.locator('#app .db-cards,#app .kpis,#app .hrd-kpis,#app .log-sum.ex-flow,#app .party-tiles,#app .ent-sum.ex-flow').first();
      if(await grid.count())assert.equal((await grid.evaluate(e=>getComputedStyle(e).gridTemplateColumns)).split(' ').length,2,v+' compact KPI grid');
      await capture(lang+'-'+width+'-'+v);
     }
     await route('invrep');
     const preserved=await page.evaluate(()=>{let m=document.querySelector('#nav .menu');m.scrollLeft=0;document.documentElement.dir==='rtl'?m.scrollLeft=-50:m.scrollLeft=50;const before=m.scrollLeft;render();m=document.querySelector('#nav .menu');return [before,m.scrollLeft];});
     assert.equal(preserved[1],preserved[0],'horizontal menu position survives same-route redraw');
    }
   }
  }
  await route('inv');
  assert.match(await page.locator('#app .banner').innerText(),/بيانات الشركة غير مكتملة/);
  assert.equal(await page.getByRole('button',{name:'المنتجات والخدمات',exact:true}).count(),1);
  assert.deepEqual(errors,[]);
  timings.sort((a,b)=>a-b);
  console.log('PASS visual consistency: bilingual desktop/mobile; one heading/action; four settings control groups; active rail and submenu; compact KPIs. Navigation ms median='+timings[Math.floor(timings.length/2)]+' max='+timings.at(-1));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
