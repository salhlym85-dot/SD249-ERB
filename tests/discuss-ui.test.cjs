'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-discuss-ui-'));
process.env.DATA_DIR=dir;process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port,password='Test-only-Discussion-UI-2026';
 const call=async(route,body,cookie,method='POST')=>{const r=await fetch(url+'/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const v={status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};assert.equal(v.status,200,JSON.stringify(v.body));return v;};
 const setup=await call('setup',{username:'admin',name:'Faisal Test',password});
 const adminCookie=setup.cookie;
 const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
 await call('data',{baseRev:0,data:seed},adminCookie,'PUT');
 for(const [username,name] of [['writer','Procurement Test'],['reader','Accounts Test'],['outsider','Private outsider']])await call('users',{username,name,password,role:username==='outsider'?'custom':'viewer',permissions:{}},adminCookie);
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--disable-background-networking','--disable-component-update','--disable-sync','--disable-default-apps','--disable-extensions','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
 const errors=[];
 const login=async username=>{
  const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true}); const page=await context.newPage();
  await page.context().route('**/*',route=>{const u=new URL(route.request().url());return u.origin===url||['blob:','data:'].includes(u.protocol)?route.continue():route.abort('blockedbyclient');});
  page.on('pageerror',e=>errors.push(username+': '+e.message));page.on('dialog',d=>d.accept());
  await page.goto(url);await page.locator('input[name=username]').fill(username);await page.locator('input[name=password]').fill(password);await page.locator('#submit').click();
  await page.waitForSelector('#clUser');await page.waitForFunction(()=>document.querySelector('#nav .appname'));
  await page.locator("#rail button[onclick=\"openApp('discuss')\"]").click();
  await page.waitForSelector('#discRoot');return page;
 };
 try{
  const admin=await login('admin');
  const picture=await admin.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=300;canvas.height=220;const c=canvas.getContext('2d');c.fillStyle='#173b63';c.fillRect(0,0,300,220);c.fillStyle='#e2b65f';c.beginPath();c.arc(150,80,46,0,Math.PI*2);c.fill();c.fillRect(75,140,150,80);return canvas.toDataURL('image/png').split(',')[1];});
  const editSelf=async(page,phone,email)=>{await page.locator('[data-account-profile]').click();const f=page.locator('#erpProfileForm');await f.waitFor();await f.locator('[name=phone]').fill(phone);await f.locator('[name=email]').fill(email);await f.locator('#erpProfilePhoto').setInputFiles({name:'avatar-test.png',mimeType:'image/png',buffer:Buffer.from(picture,'base64')});await f.locator('button[type=submit]').click();await page.locator('.erp-profile-dialog').waitFor({state:'hidden'});await page.locator('[data-account-avatar] img').waitFor();};
  await editSelf(admin,'+966 500 111 111','admin@example.test');

  await admin.locator('#discNew').click();await admin.locator('#discSettingsForm').waitFor();
  const form=admin.locator('#discSettingsForm');await form.locator('[name=title]').fill('Company discussion');await form.locator('[name=description]').fill('Daily team coordination');
  await form.locator('[data-user=writer] [data-cap=view]').check();
  await form.locator('[data-user=writer] [data-cap=write]').check();await form.locator('[data-user=writer] [data-cap=upload]').check();
  await form.locator('[data-user=reader] [data-cap=view]').check();
  await form.getByRole('button',{name:'Create group',exact:true}).click();
  await admin.locator('#discHeader h3').filter({hasText:'Company discussion'}).waitFor();
  await admin.locator('#discText').fill('Please review the rental schedule.');
  await admin.locator('#discMention').selectOption('writer');
  await admin.locator('#discFileInput').setInputFiles([{name:'schedule-fixture.txt',mimeType:'text/plain',buffer:Buffer.from('Synthetic discussion attachment')},{name:'image-fixture.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=','base64')}]);
  await admin.locator('#discSend').click();
  await admin.locator('.disc-body').filter({hasText:'Please review the rental schedule.'}).waitFor();
  assert.equal(await admin.locator('.disc-mention').innerText(),'@writer');
  assert.equal(await admin.locator('.disc-attachment').count(),2);
  const reader=await login('reader');
  await reader.locator('.disc-body').filter({hasText:'Please review the rental schedule.'}).waitFor();
  await reader.locator('#discReadOnly').waitFor();
  assert.equal(await reader.locator('#discText').isVisible(),false);
  assert.equal(await reader.locator('#discNew').isVisible(),false);
  await reader.locator('[data-action=preview]').click();await reader.locator('.disc-image-preview img').waitFor();await reader.locator('.disc-dialog [data-action=close-dialog]').click();
  const dl=reader.waitForEvent('download');await reader.getByRole('button',{name:'Download schedule-fixture.txt'}).click();
  const file=await dl;assert.equal(file.suggestedFilename(),'schedule-fixture.txt');assert.equal(fs.readFileSync(await file.path(),'utf8'),'Synthetic discussion attachment');
  console.log('PASS group creation, per-member permissions, mention, file upload and authorized download');
  const writer=await login('writer');
  await editSelf(writer,'+966 500 222 222','writer@example.test');
  await writer.locator('.disc-body').filter({hasText:'Please review the rental schedule.'}).waitFor();
  await writer.locator('[data-action=reply]').first().click();
  await writer.locator('#discReplyStrip').getByText('Reply to Faisal Test').waitFor();
  await writer.locator('#discText').fill('Reviewed. Ready for approval.');
  await writer.locator('#discSend').click();
  await writer.locator('.disc-body').filter({hasText:'Reviewed. Ready for approval.'}).waitFor();
  await writer.locator('[data-action=edit]').click();await writer.locator('#discText').fill('Reviewed. Ready for approval. Confirmed.');await writer.locator('#discSend').click();await writer.locator('.disc-body').filter({hasText:'Confirmed.'}).waitFor();
  await admin.locator('.disc-body').filter({hasText:'Confirmed.'}).waitFor({timeout:25000});
  await admin.locator('[data-action=pin]').first().click();
  await admin.locator('.disc-pinned').waitFor();
  await admin.locator('#discSearchInput').fill('Reviewed');await admin.locator('#discSearchBar button').click();
  await admin.locator('.disc-paging').getByText('Search:',{exact:false}).waitFor();
  assert.equal(await admin.locator('.disc-message').count(),1);
  await admin.getByRole('button',{name:'Back to latest'}).click();
  await admin.locator('.disc-message').nth(1).waitFor();
  await admin.locator('.disc-receipt.read').first().waitFor({timeout:25000});
  console.log('PASS two-user delivery via polling, replies, search, pinned message and receipt');
  const previewDir=process.env.DISCUSS_TEST_OUTPUT||dir;fs.mkdirSync(previewDir,{recursive:true});
  await admin.screenshot({path:path.join(previewDir,'discuss-desktop.png')});
  await writer.setViewportSize({width:390,height:844});
  await writer.locator('.disc-group').first().click();
  await writer.locator('#discText').waitFor();
  assert.equal(await writer.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),true);
  assert.ok((await writer.locator('#discSend').boundingBox()).y+(await writer.locator('#discSend').boundingBox()).height<=844,'Composer visible on mobile');
  assert.ok((await writer.locator('#discTimeline').boundingBox()).height>350,'Conversation uses mobile viewport');
  await writer.screenshot({path:path.join(previewDir,'discuss-mobile.png')});
  await writer.setViewportSize({width:320,height:740});
  assert.equal(await writer.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),true);
  await admin.getByRole('button',{name:'Group settings',exact:true}).click();
  await admin.locator('#discSettingsForm').waitFor();await admin.screenshot({path:path.join(previewDir,'discuss-permissions.png')});
  await admin.locator('#discSettingsForm [data-user=reader] [data-cap=view]').uncheck();
  await admin.getByRole('button',{name:'Save settings',exact:true}).click();
  await reader.locator('.disc-group').waitFor({state:'hidden',timeout:25000});
  assert.equal(await reader.locator('.disc-message').count(),0);
  await writer.setViewportSize({width:1440,height:900});
  await admin.locator('#discHeader [data-action=members]').click();
  await admin.locator('.disc-dialog [data-person-action=profile][data-id=writer] img').waitFor({timeout:25000});
  await admin.locator('.disc-dialog [data-person-action=profile][data-id=writer]').click();
  await admin.locator('.erp-profile-dialog').getByText('writer@example.test').waitFor();
  assert.match(await admin.locator('.erp-profile-dialog').innerText(),/966 500 222 222/);
  await admin.screenshot({path:path.join(previewDir,'discuss-contact.png')});
  await admin.locator('.erp-profile-dialog [data-p-action=close]').last().click();
  await admin.locator('#discNewDirect').click();
  await admin.locator('#discPeopleSearch').fill('writer@example.test');await admin.locator('#discPeopleList [data-person-action=message][data-id=writer]').waitFor();
  await admin.screenshot({path:path.join(previewDir,'discuss-people.png')});
  await admin.locator('#discPeopleList [data-person-action=message][data-id=writer]').click();
  await admin.locator('#discHeader h3').filter({hasText:'Procurement Test'}).waitFor();await admin.locator('#discText').fill('This is a private conversation.');await admin.locator('#discSend').click();
  await admin.locator('.disc-body').filter({hasText:'This is a private conversation.'}).waitFor();
  await writer.locator('.disc-group').filter({hasText:'Faisal Test'}).waitFor({timeout:25000});
  await writer.locator('.disc-group').filter({hasText:'Faisal Test'}).click();await writer.locator('.disc-body').filter({hasText:'This is a private conversation.'}).waitFor();
  assert.equal(await writer.locator('#discHeader [data-action=settings]').count(),0);
  await writer.locator('#discText').fill('Private reply received.');await writer.locator('#discSend').click();
  await admin.locator('.disc-body').filter({hasText:'Private reply received.'}).waitFor({timeout:25000});
  await admin.screenshot({path:path.join(previewDir,'discuss-direct.png')});
  await writer.evaluate(()=>{window.toneCount=0;const original=AudioContext.prototype.createOscillator;AudioContext.prototype.createOscillator=function(){window.toneCount++;return original.call(this)}});
  await writer.locator('[data-team=bell]').click();
  await writer.locator('[data-team=silent]').click();
  await writer.locator('[data-team=bell]').waitFor();
  // Messages within two seconds of each other make one sound; this one is to be heard on its own.
  await writer.waitForTimeout(2100);
  await admin.locator('#discText').fill('Message alert test');await admin.locator('#discSend').click();
  await writer.waitForFunction(()=>window.toneCount>=4,null,{timeout:20000});
  await admin.locator('[data-action=options]').click();
  await admin.locator('[data-pref=files]').click();
  await admin.locator('#discPaging [data-action=latest]').click();
  await admin.evaluate(()=>{
   const get=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
   navigator.mediaDevices.getUserMedia=async constraints=>{
    navigator.mediaDevices.getUserMedia=get;
    throw new DOMException('Requested device not found','NotFoundError');
   };
  });
  await admin.locator('[data-team=voice]').click();
  await admin.locator('.team-call [data-mode=retry]').click();
  await writer.locator('.team-end').filter({hasText:'Decline'}).click({timeout:18000});
  await admin.locator('.team-call').waitFor({state:'detached',timeout:8000});
  console.log('PASS incoming message alert and declined call');
  await admin.evaluate(()=>{
    const real=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=c=>c.video?Promise.reject(new DOMException('Camera missing','NotFoundError')):real(c);
  });
  await admin.locator('[data-team=video]').click();
  await admin.locator('[data-mode=audio]').click();
  await writer.locator('.team-end').filter({hasText:'Decline'}).click({timeout:18000});
  await admin.locator('.team-call').waitFor({state:'detached',timeout:8000});
  await admin.evaluate(()=>{delete navigator.mediaDevices.getUserMedia});
  for(const page of [admin,writer])await page.evaluate(()=>{
   const real=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
   navigator.mediaDevices.getUserMedia=async opts=>{
    window.capture=opts.audio;
    return window.callMedia=await real(opts);
   };
  });
  for(const kind of ['voice','video']){
   await admin.locator('[data-team='+kind+']').click();
   await writer.locator('.team-call button').filter({hasText:'Answer'}).click({timeout:18000});
   for(const page of [admin,writer]){
    await page.locator('.team-call[data-connected=true]').waitFor({timeout:16000});
    await page.waitForFunction(()=>document.querySelector('.team-call video').srcObject?.getAudioTracks().length);
    if(kind==='video')await page.waitForFunction(()=>document.querySelector('.team-call video').videoWidth>0);
    assert.deepEqual(await page.evaluate(()=>[capture.echoCancellation.ideal,capture.noiseSuppression.ideal,capture.channelCount.ideal,document.querySelector('.team-call video:last-child').srcObject?.getAudioTracks().length||0,document.querySelector('.team-call video').srcObject.getAudioTracks().length]),[true,true,1,0,1]);
    await page.evaluate(()=>window.testTracks=window.callMedia.getTracks());
   }
   await admin.locator('.team-call button').filter({hasText:'Mic'}).click();
   assert.equal(await admin.evaluate(()=>testTracks.find(t=>t.kind==='audio').enabled),false);
   await writer.locator('.team-end').click();
   for(const page of [admin,writer]){
    await page.locator('.team-call').waitFor({state:'detached',timeout:8000});
    assert.ok(await page.evaluate(()=>testTracks.every(t=>t.readyState==='ended')));
   }
   console.log('PASS '+kind+' call with synthetic devices, mute and release');
  }
  assert.equal(await reader.locator('.disc-group').count(),0);
  const dmId=await admin.locator('.disc-group.selected').getAttribute('data-id');
  const row=admin.locator('.disc-group[data-id="'+dmId+'"]');
  async function preference(name){
   await admin.locator('[data-action=options]').click();
   await admin.locator('[data-pref='+name+']').click();
   await admin.locator('.disc-dialog').waitFor({state:'hidden'});
  }
  await preference('archive');await row.waitFor({state:'hidden'});
  await admin.locator('[data-filter=archive]').click();await row.click();
  await preference('restore');await admin.locator('[data-filter=all].selected').waitFor();
  await preference('clear');await admin.locator('.disc-message').waitFor({state:'hidden'});
  await admin.locator('[data-team=voice]').waitFor();await preference('hide');await row.waitFor({state:'hidden'});
  await writer.locator('.disc-body').filter({hasText:'Private reply received.'}).waitFor();
  console.log('PASS personal conversation controls and camera fallback');
  const adminPanel=await admin.context().newPage();adminPanel.on('pageerror',e=>errors.push('admin panel: '+e.message));
  await adminPanel.goto(url+'/admin.html');await adminPanel.locator('#users [data-profile=writer]').waitFor();assert.match(await adminPanel.locator('#users').innerText(),/writer@example.test/);
  await adminPanel.locator('#users [data-profile=writer]').click();await adminPanel.locator('#erpProfileForm [name=phone]').fill('+966 500 333 333');await adminPanel.locator('#erpProfileForm button[type=submit]').click();await adminPanel.locator('.erp-profile-dialog').waitFor({state:'hidden'});assert.match(await adminPanel.locator('#users').innerText(),/966 500 333 333/);await adminPanel.close();
  console.log('PASS user avatars, shared contact profiles, private messages, administrator profile editing and third-party isolation');
  const outsider=await login('outsider');
  await outsider.locator('.disc-empty').waitFor();assert.equal(await outsider.locator('.disc-group').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS responsive mobile layout, live removal of group visibility, outsider isolation; no browser errors');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>server.close());
