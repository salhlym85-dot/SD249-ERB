'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-delivery-source-'));
process.env.NODE_ENV='test';
process.env.SECURE_COOKIES='0';
process.env.ERP_SETUP_TOKEN='test-only-delivery-source-token-2026';
const {server}=process.env.ERP_TEST_FREE==='1'?require('./free-http-harness.cjs'):require('../server/server');
const password='Synthetic-only-delivery-2026';

async function main(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  async function api(route,method='GET',body,cookie){
    const response=await fetch(origin+'/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});
    return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  const setup=await api('setup','POST',{name:'Test admin',username:'admin',password,setupToken:process.env.ERP_SETUP_TOKEN});
  assert.equal(setup.status,200);
  const {cookie}=setup;
  const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
  const date=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'});
  seed.customers=[{id:'customer',name:'Example Workshop'},{id:'other',name:'Other Customer'}];
  const item=(id,desc,qty,unit='EA')=>({id,desc,qty,unit,price:10,cat:'S',account:'4100',invoicedQty:0});
  const order=(id,lines,kind='materials',status='confirmed')=>({id,no:id,date,plannedFrom:date,customerId:'customer',kind,status,lines});
  const material=item('mat-a','Valve assembly',10);
  const smaller=item('mat-b','Steel kit',4);
  const service=item('mixed-svc','Equipment hire',12,'HR');
  seed.salesOrders=[
    order('SO-00004',[item('service-only','Excavator rental',30,'DAY')],'service'),
    order('SO-MIXED',[material,smaller,service]),
    order('SO-FULL',[item('full-a','Fasteners',2)]),
    order('SO-DRAFT',[item('draft-a','Draft materials',3)],'materials','draft')
  ];
  seed.deliveryNotes=[
    {id:'reserved',no:'DN-RESERVED',customerId:'customer',date,soId:'SO-MIXED',status:'planned',
      rows:[{soLineId:'mat-a',desc:material.desc,qty:2,unit:'EA'}]},
    {id:'full',no:'DN-FULL',customerId:'customer',date,soId:'SO-FULL',status:'delivered',
      rows:[{soLineId:'full-a',desc:'Fasteners',qty:2,unit:'EA'}]}
  ];
  const seeded=await api('data','PUT',{baseRev:0,data:seed},cookie);
  assert.equal(seeded.status,200,JSON.stringify(seeded.body));
  assert.equal((await api('users','POST',{username:'saleseditor',name:'Sales Editor',role:'custom',permissions:{sales:'write'},password},cookie)).status,200);
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:[
    '--disable-background-networking','--disable-component-update','--disable-sync','--disable-default-apps',
    '--disable-extensions','--disable-breakpad','--no-first-run','--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  try{
    const context=await browser.newContext({viewport:{width:1440,height:900},locale:'en-GB'});
    await context.route('**/*',route=>{
      const u=new URL(route.request().url());
      return u.origin===origin||['about:','data:','blob:'].includes(u.protocol)?route.continue():route.abort();
    });
    const page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin);
    await page.locator('input[name=username]').fill('saleseditor');
    await page.locator('input[name=password]').fill(password);
    await page.locator('#submit').click();
    await page.waitForSelector('#clUser');
    const go=route=>page.evaluate(route=>window.go(route,'sales'),route);
    await go('dnote');
    await page.getByRole('button',{name:'New',exact:true}).click();
    const form=page.locator('#deliveryNoteForm'),rows=form.locator('#dnRows tr[data-i]');
    const source=form.locator('[name=sourceOrder]');
    const save=form.getByRole('button',{name:'Save delivery note',exact:true});
    await source.selectOption('SO-00004');
    assert.equal(await rows.count(),0);
    assert.equal(await save.isDisabled(),true);
    await form.getByText('This sales order has no material lines for delivery.').waitFor();
    await form.getByRole('button',{name:'Record customer timesheet',exact:true}).click();
    assert.equal(await page.evaluate(()=>view),'cts');
    assert.equal(await page.evaluate(()=>draft.ctsSO),'SO-00004');

    await go('dnote');
    if(await form.count()===0)await page.getByRole('button',{name:'New',exact:true}).click();
    await source.selectOption('SO-FULL');
    assert.equal(await rows.count(),0);
    assert.equal(await save.isDisabled(),true);
    await form.getByText('All material quantities are already reserved or delivered.').waitFor();
    await source.selectOption('SO-DRAFT');
    assert.equal(await rows.count(),0);
    await form.getByText('Confirm the sales order before preparing a delivery note.').waitFor();

    await source.selectOption('SO-MIXED');
    assert.equal(await rows.count(),2);
    assert.equal(await form.locator('[name=customerId]').inputValue(),'customer');
    assert.deepEqual(await rows.locator('[name=qty]').evaluateAll(inputs=>inputs.map(input=>input.value)),['8','4']);
    await form.locator('[name=project]').fill('Site 7');
    await form.locator('[name=waybill]').fill('WB-7');
    await rows.nth(1).getByRole('button',{name:'Remove line'}).click();
    assert.equal(await rows.count(),1);
    await form.locator('#dnAddOrderLine').selectOption('mat-b');
    assert.equal(await rows.count(),2);
    assert.equal(await form.locator('[name=project]').inputValue(),'Site 7');
    assert.equal(await form.locator('[name=waybill]').inputValue(),'WB-7');
    await rows.first().locator('[name=qty]').fill('3.25');
    await rows.nth(1).locator('[name=qty]').fill('0');
    await form.locator('[name=status]').selectOption('delivered');
    await save.click();
    await form.waitFor({state:'detached'});
    await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
    const current=(await api('data','GET',undefined,cookie)).body;
    const created=current.data.deliveryNotes.find(note=>note.waybill==='WB-7');
    assert.equal(created.project,'Site 7');
    assert.deepEqual(created.rows.map(row=>[row.soLineId,row.qty]),[['mat-a',3.25]]);
    assert.equal(current.data.journal.length,seed.journal.length);
    assert.equal(current.data.invoices.length,0);

    // The saved note opens in its record window; Edit is in its action bar.
    await page.locator('#app .od-title h1',{hasText:created.no}).waitFor();
    await page.locator('#app .od-btns').getByRole('button',{name:'Edit',exact:true}).click();
    // A field that has the cursor right after a redraw keeps it (tables were moved one frame later and typing was lost).
    assert.equal(await page.evaluate(async()=>{render();await null;const q=document.querySelector('#dnRows [name=qty]');q.focus();
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done))));return document.activeElement===q;}),true,'the cursor stays in the field');
    await rows.first().locator('[name=qty]').fill('4.25');
    await form.getByRole('button',{name:'Save changes',exact:true}).click();
    await form.waitFor({state:'detached'});
    await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
    const revised=(await api('data','GET',undefined,cookie)).body;
    assert.equal(revised.data.deliveryNotes.find(note=>note.id===created.id).rows[0].qty,4.25);
    const invalidRows=structuredClone(revised.data.deliveryNotes);
    invalidRows.find(note=>note.id===created.id).rows[0].soLineId='';
    const invalid=await api('data','PATCH',{baseRev:revised.rev,changes:{deliveryNotes:invalidRows},remove:[]},cookie);
    assert.ok([403,422].includes(invalid.status),JSON.stringify(invalid.body));

    await page.locator('.od-crumb button',{hasText:'Delivery notes'}).click();
    await page.getByRole('button',{name:'New',exact:true}).click();
    await source.selectOption('SO-MIXED');
    assert.deepEqual(await rows.locator('[name=qty]').evaluateAll(inputs=>inputs.map(input=>input.value)),['3.75','4']);
    await form.locator('[name=customerId]').selectOption('other');
    assert.equal(await source.inputValue(),'');
    assert.equal(await rows.count(),1);
    assert.equal(await rows.locator('[name=desc]').inputValue(),'');
    await rows.locator('[name=desc]').fill('Manual package');
    await rows.locator('[name=qty]').fill('2');
    await save.click();
    await form.waitFor({state:'detached'});
    await page.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
    const manual=(await api('data','GET',undefined,cookie)).body.data.deliveryNotes.find(note=>note.customerId==='other');
    assert.equal(manual.soId,'');
    assert.equal(manual.rows[0].desc,'Manual package');
    assert.deepEqual(errors,[]);
    console.log('PASS service, fully reserved and draft orders are explained; partial material delivery, linked lines, balances and manual notes work');
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());

