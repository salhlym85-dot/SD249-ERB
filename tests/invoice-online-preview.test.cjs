'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-invoice-online-'));
const password='Local-invoice-test-123456',token='local-invoice-test-token-not-for-deployment-1234567890';
process.env.DATA_DIR=dir;process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';process.env.ERP_SETUP_TOKEN=token;
const {server:nodeServer}=require('../server/server');
const {server:workerServer}=require('./free-http-harness.cjs');
const pngPath='/login-assets/sumou-invoice.png';
async function verify(server,name,browser){
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const api=async(route,method,body,cookie)=>{
    const r=await fetch(base+'/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
    return {status:r.status,cookie:r.headers.get('set-cookie')?.split(';')[0]};
  };
  const ctx=await browser.newContext();
  try{
    assert.equal((await fetch(base+pngPath)).status,401,'logo remains an authenticated asset');
    assert.equal((await fetch(base+'/js/app/00-letterhead-constants.js')).status,401,'private assets remain protected');
    const admin=await api('setup','POST',{username:'admin',name:'Test admin',password,setupToken:token});
    assert.equal(admin.status,200,name+' setup');
    const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
    assert.equal((await api('data','PUT',{baseRev:0,data:seed},admin.cookie)).status,200,name+' seed');
    const page=await ctx.newPage();
    await page.goto(base);
    await page.locator('input[name=username]').fill('admin');
    await page.locator('input[name=password]').fill(password);
    await page.locator('#submit').click();
    await page.waitForSelector('#clUser',{timeout:30000});
    const open=type=>page.evaluate(type=>{
      const lines=Array.from({length:6},()=>({unit:type==='rental'?'HR':'EA',desc:'Test item',qty:2,price:50,net:100,vat:15,cat:'S'}));
      const doc={irn:'TEST-ONLINE',subtype:'standard',issueDate:'2026-12-26',issueTime:'12:30:00',lines,buyer:{name:'Test customer'},seller:{vatNo:'314858206100003'},qr:'test payload',net:600,vat:90,total:690};
      dpOpen(taxInvHtml(doc),true);
    },type);
    for(const type of ['material','rental']){
      await open(type);
      const preview=page.locator('dialog.erp-doc-preview iframe');
      await preview.waitFor();
      assert.equal(await preview.getAttribute('sandbox'),'allow-scripts allow-modals');
      const frame=page.frameLocator('dialog.erp-doc-preview iframe');
      const logos=frame.locator('.inv-company img, .inv-watermark');
      await logos.first().waitFor({state:'attached'});
      const data=await logos.evaluateAll(async images=>{
        await Promise.all(images.map(i=>i.decode()));
        return images.map(i=>[i.naturalWidth,i.naturalHeight,i.src.startsWith('data:image/png;base64,')]);
      });
      assert.deepEqual(data,Array.from({length:4},()=>[1921,819,true]),name+' '+type+' all page logos');
      assert.equal(await frame.locator('.inv-page').count(),2);
      await page.locator('dialog.erp-doc-preview').evaluate(d=>d.close());
    }
    // A failed authorized fetch must not expose a printable invoice with a missing logo.
    const failPage=await ctx.newPage();
    await failPage.route('**/login-assets/sumou-invoice.png',route=>route.abort());
    await failPage.goto(base);
    await failPage.waitForSelector('#clUser',{timeout:30000});
    await failPage.evaluate(()=>showErpDocument('<img alt="Sumou" src="'+esc(new URL('login-assets/sumou-invoice.png',document.baseURI).href)+'">'));
    await failPage.waitForFunction(()=>document.querySelector('dialog [role=status]')?.textContent.includes('Could not load'));
    assert.equal(await failPage.locator('dialog iframe').count(),0);
    console.log('PASS '+name+' sandboxed hosted invoice preview (materials and rental), protected logo and fail-closed retry');
  }finally{await ctx.close();await new Promise(r=>server.close(r));}
}
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 try{await verify(nodeServer,'Node',browser);await verify(workerServer,'Worker router',browser);}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
