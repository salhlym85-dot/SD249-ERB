'use strict';
// Live chat in the browser: pop-ups on other screens, tones, Do Not Disturb, sending after a lost connection, message tools.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-live-ui-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');const shots=process.env.DISCUSS_TEST_OUTPUT;if(shots)fs.mkdirSync(shots,{recursive:true});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port,password='Test-only-Discussion-UI-2026';
 const call=async(route,body,cookie,method='POST')=>{const r=await fetch(url+'/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const b=await r.json();assert.equal(r.status,200,route+JSON.stringify(b));return {...b,cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const A=(await call('setup',{username:'admin',name:'Faisal Rahman',password})).cookie;
 await call('data',{baseRev:0,data:require('../seed/empty-company.json')},A,'PUT');
 for(const [username,name] of [['sara','Sara Khalid'],['omar','Omar Nasser']])await call('users',{username,name,password,role:'editor'},A);
 const O=(await call('login',{username:'omar',password})).cookie;
 const all={write:true,upload:true,moderate:false,manage:false};
 const team=(await call('discuss/groups',{title:'Rental operations',description:'Daily coordination',members:[{username:'sara',...all},{username:'omar',...all}]},A)).group.id;
 const post=(gid,body,c)=>call('discuss/groups/'+gid+'/messages',{body,nonce:crypto.randomUUID()},c);
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH}),errors=[];
 const login=async(username,lang='en',viewport={width:1440,height:900})=>{
  const ctx=await browser.newContext({viewport}),page=await ctx.newPage();page.setDefaultTimeout(9000);page.on('pageerror',e=>errors.push(username+': '+e.message));page.on('dialog',d=>d.accept());
  await page.addInitScript(l=>{localStorage.setItem('sumou-erp-language',l);window.tones=[];const o=AudioContext.prototype.createOscillator;AudioContext.prototype.createOscillator=function(){window.tones.push(Date.now());return o.call(this)};},lang);
  await page.goto(url);await page.fill('input[name=username]',username);await page.fill('input[name=password]',password);await page.click('#submit');
  await page.waitForSelector('#clUser');await page.waitForFunction(()=>window.ERPLive?.connected);return page;
 };
 const shot=(p,name)=>shots?p.screenshot({path:path.join(shots,name+'.png')}):null;
 try{
  const sara=await login('sara');await sara.evaluate(()=>go('so'));await sara.locator('#app').click({position:{x:4,y:4}});
  await sara.waitForTimeout(400);const before=await sara.evaluate(()=>({view,tones:tones.length}));
  const dm=(await call('discuss/direct',{username:'sara'},A)).group.id;
  /* ---- pop-ups on another screen ---- */
  const t0=Date.now();await post(dm,'Is the 100T crane free on Sunday?',A);
  const card=sara.locator('.erp-popup:not(.mention)').filter({hasText:'Faisal Rahman'});await card.waitFor();console.log('pop-up after '+(Date.now()-t0)+' ms');
  assert.ok(Date.now()-t0<3000,'arrives at once, not at the next check');
  
  assert.equal(await sara.evaluate(()=>view),before.view,'the person stays on the same screen');
  await sara.waitForFunction(n=>tones.length===n+2,before.tones);
  await post(team,'Dozer D8 reached the site.',O);await post(team,'Please check the timesheet @sara',A);
  const group=sara.locator('.erp-popup.mention');await group.waitFor();assert.match(await group.innerText(),/Mentioned you · Rental operations/);
  assert.equal(await sara.locator('.erp-popup').count(),2,'one card per conversation');await sara.waitForTimeout(shots?400:0);await shot(sara,'popups');
  /* ---- reply from the pop-up ---- */
  await card.locator('input').fill('Yes, from 7 am.');await card.locator('input').press('Enter');await card.getByText('Reply sent').waitFor();await card.waitFor({state:'detached'});
  assert.equal(await sara.evaluate(()=>view),before.view);
  let list=(await call('discuss/groups/'+dm+'/messages',undefined,A,'GET')).messages;assert.equal(list.at(-1).body,'Yes, from 7 am.');assert.equal(list[0].readCount,1,'answering marks it read');
  await group.locator('.erp-popup-close').click();assert.equal(await sara.locator('.erp-popup').count(),0);
  await sara.evaluate(()=>ERPDiscuss.refresh());await sara.waitForTimeout(500);assert.equal(await sara.locator('.erp-popup').count(),0,'the same message is announced once');
  console.log('PASS pop-up on another screen, safe text, one card per conversation, reply without leaving the screen');
  /* ---- settings: privacy, Do Not Disturb, tones; kept after reload ---- */
  await sara.click('[data-alert-settings]');const panel=sara.locator('#erpAlerts');await shot(sara,'settings');
  await panel.locator('[name=privacy]').check();await panel.locator('[name=toneMention]').selectOption('bell');
  let k=await sara.evaluate(()=>tones.length);await panel.locator('[data-play=toneCall]').click();await sara.waitForFunction(n=>tones.length===n+4,k);
  await panel.locator('[data-close]').click();
  await post(dm,'Confidential salary note',A);await card.waitFor();assert.equal(await card.locator('.erp-popup-body').innerText(),'New message');
  await card.locator('.erp-popup-close').click();
  await sara.click('[data-alert-settings]');await panel.locator('[name=dnd]').check();await panel.locator('[data-close]').click();
  assert.equal(await sara.locator('[data-alert-settings]').innerText(),'🌙');
  k=await sara.evaluate(()=>tones.length);await post(dm,'Quiet please',A);await sara.waitForFunction(()=>/[1-9]/.test(document.querySelector('.disc-rail-badge')?.textContent));await sara.waitForTimeout(700);
  assert.equal(await sara.locator('.erp-popup').count(),0);assert.equal(await sara.evaluate(()=>tones.length),k);
  await sara.reload();await sara.waitForFunction(()=>window.ERPLive?.connected);
  assert.deepEqual(await sara.evaluate(()=>[ERPAlerts.prefs.dnd,ERPAlerts.prefs.privacy,ERPAlerts.prefs.toneMention]),[true,true,'bell']);
  const other=await login('sara');await other.waitForFunction(()=>ERPAlerts.prefs.toneMention==='bell');await other.context().close();
  await sara.click('[data-alert-settings]');await panel.locator('[name=dnd]').uncheck();await panel.locator('[name=privacy]').uncheck();await panel.locator('[data-close]').click();
  console.log('PASS privacy, Do Not Disturb, own tones, settings follow the person to another browser');
  /* ---- many messages: one sound; dismissed by itself ---- */
  await sara.locator('#app').click({position:{x:4,y:4}});await sara.waitForTimeout(2100);k=await sara.evaluate(()=>tones.length);
  await sara.evaluate(()=>{ERPAlerts.prefs.popupSeconds=2;});
  for(let i=0;i<4;i++)await post(dm,'Burst '+i,A);await sara.waitForTimeout(1200);assert.equal(await sara.evaluate(()=>tones.length),k+2,'one sound for a burst');
  assert.equal(await sara.locator('.erp-popup').count(),1);assert.match(await sara.locator('.erp-popup-body').innerText(),/Burst 3/);await sara.mouse.move(5,300);await sara.locator('.erp-popup').waitFor({state:'detached'});
  assert.ok(await sara.evaluate(()=>Number(document.querySelector('.disc-rail-badge').textContent))>0,'unread messages stay available');
  console.log('PASS a burst makes one sound; the card closes by itself and the unread count stays');
  /* ---- open from the pop-up; presence, typing, receipts ---- */
  await post(dm,'Open me',A);await sara.locator('.erp-popup-open').click();
  await sara.locator('#discHeader h3').filter({hasText:'Faisal Rahman'}).waitFor();await sara.locator('.disc-body').filter({hasText:'Open me'}).waitFor();
  const admin=await login('admin');await admin.evaluate(id=>ERPDiscuss.open(id),dm);await admin.locator('#discHeader').getByText('Online').waitFor();
  await sara.locator('#discHeader').getByText('Online').waitFor();
  await sara.locator('#discText').pressSequentially('On my way');await admin.locator('#discHeader').getByText('Sara Khalid is typing').waitFor();assert.match(await admin.locator('.disc-group.selected small').innerText(),/is typing/);await shot(admin,'typing');
  await sara.locator('#discSend').click();await admin.locator('.disc-body').filter({hasText:'On my way'}).waitFor();await sara.locator('.disc-receipt.read').last().waitFor();
  await admin.locator('#discHeader').getByText('is typing').waitFor({state:'detached'});
  assert.equal(await admin.locator('.erp-popup').count(),0,'no pop-up for the conversation on screen');
  console.log('PASS opens the right conversation; online, typing and read status arrive live');
  /* ---- lost connection ---- */
  await sara.context().setOffline(true);await sara.locator('#discText').fill('Sent while offline 1');await sara.locator('#discSend').click();await sara.locator('#discText').fill('Sent while offline 2');await sara.locator('#discSend').click();
  await sara.locator('.disc-pending').nth(1).waitFor();assert.equal(await sara.locator('#discText').inputValue(),'');await shot(sara,'offline');
  await sara.context().setOffline(false);await admin.locator('.disc-body').filter({hasText:'Sent while offline 2'}).waitFor();await sara.locator('.disc-pending').first().waitFor({state:'detached'});
  list=(await call('discuss/groups/'+dm+'/messages',undefined,A,'GET')).messages.map(m=>m.body).filter(b=>b.includes('offline'));assert.deepEqual(list,['Sent while offline 1','Sent while offline 2'],'in order, once each');
  // The reply of the server is lost: the same message is sent again and stored once.
  let lost=true;await sara.route('**/api/discuss/groups/*/messages',async r=>{if(r.request().method()==='POST'&&lost){lost=false;await r.fetch();return r.abort();}return r.continue();});
  await sara.locator('#discText').fill('Answer lost');await sara.locator('#discSend').click();await sara.locator('.disc-pending').waitFor();
  await sara.reload();await sara.waitForFunction(()=>window.ERPLive?.connected&&!ERPLive.outbox.waiting());
  assert.equal((await call('discuss/groups/'+dm+'/messages',undefined,A,'GET')).messages.filter(m=>m.body==='Answer lost').length,1);
  console.log('PASS messages written offline are sent in order when the connection returns, never twice, also after a reload');
  /* ---- message tools ---- */
  const last=admin.locator('.disc-message').filter({hasText:'On my way'});
  await last.locator('[data-action=react]').click();await shot(admin,'emoji');await admin.locator('.disc-emoji [data-emoji="👍"]').click();await last.locator('.disc-reactions .mine').waitFor();
  await last.locator('.disc-reactions button').click();await last.locator('.disc-reactions').waitFor({state:'detached'});
  await last.locator('[data-action=react]').click();await admin.locator('.disc-emoji [data-emoji="✅"]').click();await last.locator('.disc-reactions .mine').waitFor();
  await last.locator('[data-action=save]').click();await last.locator('[data-action=save].on').waitFor();
  await last.locator('[data-action=forward]').click();await admin.locator('.disc-forward label').filter({hasText:'Rental operations'}).click();await shot(admin,'forward');await admin.locator('.disc-forward [type=submit]').click();
  await admin.locator('#discNotice').getByText('Message forwarded').waitFor();
  await admin.locator('.disc-compose-tools [data-action=emoji]').click();await admin.locator('.disc-emoji [data-emoji="🚜"]').click();assert.equal(await admin.locator('#discText').inputValue(),'🚜');await admin.locator('#discText').fill('');
  await shot(admin,'conversation');
  await admin.locator('#discGroupSearch').fill('dozer');await admin.locator('.disc-found').filter({hasText:'Dozer D8'}).waitFor();await shot(admin,'search');await admin.locator('.disc-found').click();
  await admin.locator('#discHeader h3').filter({hasText:'Rental operations'}).waitFor();await admin.locator('.disc-focus').filter({hasText:'Dozer D8'}).waitFor();
  await admin.locator('#discGroupSearch').fill('');await admin.locator('#discPaging [data-action=latest]').click();await admin.locator('.disc-forwarded').getByText('Forwarded from Sara Khalid').waitFor();
  await admin.locator('[data-filter=saved]').click();await admin.locator('.disc-found').filter({hasText:'On my way'}).click();await admin.locator('#discHeader h3').filter({hasText:'Sara Khalid'}).waitFor();
  console.log('PASS reactions, emoji, saved messages, forwarding and search in all conversations');
  /* ---- phone and Arabic ---- */
  const omar=await login('omar','ar',{width:390,height:844});await post(team,'مرحبا، التريلا وصلت الموقع @omar',A);
  const pop=omar.locator('.erp-popup');await pop.waitFor();assert.match(await pop.innerText(),/أشار إليك/);
  const b=await pop.boundingBox();assert.ok(b.x>=0&&b.x+b.width<=390);assert.ok(await omar.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));await omar.waitForTimeout(shots?400:0);await shot(omar,'arabic-phone');
  await post(team,'<img src=x onerror=alert(1)>',A);await pop.locator('.erp-popup-body').filter({hasText:'<img src=x'}).waitFor();assert.equal(await pop.locator('.erp-popup-body img').count(),0,'text is never read as a page');
  await omar.click('[data-alert-settings]');assert.ok(await omar.locator('#erpAlerts').evaluate(p=>p.scrollWidth<=p.clientWidth&&p.dir==='rtl'));await shot(omar,'arabic-settings');await omar.locator('#erpAlerts [data-close]').click();
  await pop.locator('.erp-popup-open').click();await omar.locator('#discText').waitFor();await shot(omar,'arabic-chat');
  /* ---- signing out clears the queue and the pop-ups ---- */
  await omar.context().setOffline(true);await omar.locator('#discText').fill('never sent');await omar.locator('#discSend').click();await omar.locator('.disc-pending').waitFor();
  assert.equal(await omar.evaluate(()=>ERPLive.outbox.waiting()),1);await omar.evaluate(()=>ERPLive.outbox.clear());assert.equal(await omar.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('sumou:outbox')).length),0);
  console.log('PASS Arabic layout on a phone; the waiting queue can be cleared');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{server.close();server.closeAllConnections?.();});
