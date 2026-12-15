'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-login-test-'));
process.env.DATA_DIR=tmp;process.env.NODE_ENV='production';process.env.ERP_SETUP_TOKEN='test-private-token-for-local-tests-only';process.env.SECURE_COOKIES='0';
const {server}=process.env.ERP_TEST_FREE==='1'?require('./free-http-harness.cjs'):require('../server/server');
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port,output=process.env.LOGIN_TEST_OUTPUT;
 if(output)fs.mkdirSync(output,{recursive:true});
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--no-sandbox']});
 const errors=[];const page=await b.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});page.on('pageerror',e=>errors.push(e.message));
 const capture=async(name)=>{if(output)await page.screenshot({path:path.join(output,name+'.png'),fullPage:true,animations:'disabled'})};
 const checkLayout=async(name,w,h)=>{await page.setViewportSize({width:w,height:h});await page.waitForTimeout(100);const g=await page.evaluate(()=>({vw:document.documentElement.clientWidth,sw:document.documentElement.scrollWidth,logo:document.querySelector('.logo').naturalWidth,submit:document.querySelector('#submit').getBoundingClientRect().width}));assert.ok(g.sw<=g.vw+1,name+' horizontal overflow '+JSON.stringify(g));assert.ok(g.logo===512&&g.submit>180,name+' logo and form');await capture(name);console.log('PASS '+name+' '+w+'×'+h+' no horizontal overflow')};
 try{
  const response=await page.goto(url);assert.match(response.headers()['content-security-policy'],/script-src 'self'/);await page.waitForSelector('#login:not([hidden])');
  assert.ok(await page.locator('#tokenWrap').isVisible());assert.equal(await page.locator('#submitLabel').textContent(),'Create administrator');await capture('setup-desktop');console.log('PASS production first-run setup protected by token');
  await page.locator('#fullname').fill('Test Administrator');await page.locator('#username').fill('admin');await page.locator('#password').fill('Test-password-12345');await page.locator('#repeat').fill('Mismatch-password');await page.locator('#setupToken').fill(process.env.ERP_SETUP_TOKEN);await page.locator('#submit').click();assert.match(await page.locator('#errorText').textContent(),/do not match/);
  await page.locator('#repeat').fill('Test-password-12345');await page.locator('#submit').click();await page.waitForSelector('#clEmpty',{timeout:20000});page.once('dialog',d=>d.accept());await page.locator('#clEmpty').click();await page.waitForSelector('#clUser',{timeout:20000});console.log('PASS first administrator created through redesigned page');
  await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);await page.locator('#clOut').click();await page.waitForSelector('#login:not([hidden])');
  assert.equal(await page.locator('#title').textContent(),'Welcome back.');await checkLayout('login-desktop-en',1440,900);
  await page.locator('#language').click();await checkLayout('preview-desktop-ar',1440,900);await checkLayout('preview-mobile-ar',390,844);await page.setViewportSize({width:1440,height:900});await page.locator('#language').click();
  await page.locator('[data-module=people]').click();assert.equal(await page.locator('[data-module=people]').getAttribute('aria-pressed'),'true');assert.match(await page.locator('#moduleDescription').textContent(),/payroll/);
  await page.locator('#password').fill('wrong-password');await page.locator('#reveal').click();assert.equal(await page.locator('#password').getAttribute('type'),'text');await page.locator('#reveal').click();assert.equal(await page.locator('#password').getAttribute('type'),'password');await page.locator('#username').fill('admin');await page.locator('#submit').click();await page.waitForSelector('#error:not([hidden])');assert.match(await page.locator('#errorText').textContent(),/Incorrect username or password/);console.log('PASS module interaction, password visibility and invalid login feedback');
  await page.locator('#language').click();assert.equal(await page.locator('html').getAttribute('dir'),'rtl');assert.match(await page.locator('#errorText').textContent(),/كلمة المرور/);await checkLayout('login-desktop-ar',1440,900);
  await page.locator('#password').fill('');await checkLayout('login-tablet-ar',820,1180);await checkLayout('login-mobile-ar',390,844);await checkLayout('login-small-ar',320,650);
  await page.locator('#language').click();assert.equal(await page.locator('html').getAttribute('dir'),'ltr');await checkLayout('login-small-en',320,650);await checkLayout('login-mobile-en',390,844);
  await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width:1440,height:900});assert.equal(await page.locator('.core-ring').evaluate(el=>getComputedStyle(el).animationIterationCount),'1');console.log('PASS reduced-motion accessibility');
  assert.deepEqual(errors,[]);console.log('SUCCESS: all responsive login and first-run workflows passed.');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{server.close();const safe=path.resolve(tmp);if(path.dirname(safe)===path.resolve(os.tmpdir())&&path.basename(safe).startsWith('sumou-login-test-')){try{fs.rmSync(safe,{recursive:true,force:true});}catch(err){if(!['EPERM','EACCES','EBUSY'].includes(err.code))throw err;console.warn('Test workspace cleanup unavailable:',err.code);}}});

