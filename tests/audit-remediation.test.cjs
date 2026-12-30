'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const cloud=process.env.ERP_TEST_FREE==='1';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-audit-repair-'));
process.env.NODE_ENV='test';
process.env.SECURE_COOKIES='0';
process.env.ERP_SETUP_TOKEN='test-erp-audit-remediation-setup-only';
const {server}=cloud?require('./free-http-harness.cjs'):require('../server/server');
const password='Synthetic-audit-regression-password';

async function main(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  async function api(route,method='GET',body,cookie){
    const response=await fetch(base+'/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
    return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  const setup=await api('setup','POST',{username:'admin',name:'Test Administrator',password,setupToken:process.env.ERP_SETUP_TOKEN});
  assert.equal(setup.status,200);
  const admin=setup.cookie,seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
  const testImage='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+WMq0AAAAASUVORK5CYII=';
  seed.companyApprovalArtwork={signature:testImage,stamp:testImage};
  seed.customers=[{id:'customer-1',name:'Customer fixture'}];
  seed.suppliers=[{id:'supplier-1',name:'Supplier fixture',attention:'Supplier contact',crn:'0123456789',unifiedNo:'7000123456'}];
  seed.employees=[{id:'employee-1',name:'Employee fixture',basic:3000,status:'active'}];
  seed.purchaseOrders=[{id:'po-1',no:'PO-LEGACY',supplierId:'supplier-1',date:'2026-01-01',
    net:100,vat:0,total:100,lines:[{id:'po-1-L1',desc:'Equipment',qty:1,price:100,cat:'O',account:'5200'}]}];
  assert.equal((await api('data','PUT',{baseRev:0,data:seed},admin)).status,200);
  for(const user of [{username:'viewer',role:'viewer'},{username:'settingseditor',role:'custom',permissions:{settings:'write'}}]){
    assert.equal((await api('users','POST',{...user,password},admin)).status,200);
  }
  const viewer=(await api('login','POST',{username:'viewer',password})).cookie;
  const settingsEditor=(await api('login','POST',{username:'settingseditor',password})).cookie;
  const read=async cookie=>(await api('data','GET',undefined,cookie)).body;
  const patch=(cookie,baseRev,changes)=>api('data','PATCH',{baseRev,changes,remove:[]},cookie);
  const initial=await read(admin);
  const reset=await patch(admin,initial.rev,{customers:[],suppliers:[],employees:[],purchaseOrders:[],items:[]});
  assert.equal(reset.status,403,JSON.stringify(reset.body));
  assert.equal((await read(admin)).rev,initial.rev);
  assert.equal((await patch(settingsEditor,initial.rev,{settings:{...initial.data.settings,disabledWorkspaces:['purchase']}})).status,403);
  assert.equal((await api('archive','GET',undefined,viewer)).status,403);
  assert.equal((await api('company-approval','GET',undefined,viewer)).status,403);
  assert.equal((await patch(admin,initial.rev,{companyApprovalArtwork:{stampMm:100}})).status,422);
  console.log('PASS ordinary saves cannot clear the company or let a settings editor disable workspaces');

  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  try{
    async function signIn(username){
      const ctx=await browser.newContext({viewport:{width:1440,height:900}});
      await ctx.route('**/*',route=>{const u=new URL(route.request().url());return u.origin===base||['data:','blob:','about:'].includes(u.protocol)?route.continue():route.abort();});
      const p=await ctx.newPage();
      await p.goto(base);
      await p.locator('input[name=username]').fill(username);
      await p.locator('input[name=password]').fill(password);
      await p.locator('#submit').click();
      await p.waitForSelector('#clUser');
      return p;
    }
    const viewerPage=await signIn('viewer');
    await viewerPage.evaluate(()=>go('emp','hr'));
    assert.equal(await viewerPage.getByRole('button',{name:'Save settings',exact:true}).count(),0);
    await viewerPage.evaluate(()=>go('po','purchase'));
    assert.equal(await viewerPage.getByRole('button',{name:'Edit conditions',exact:true}).count(),0);
    await viewerPage.locator('tr.so-row').first().click();
    assert.equal(await viewerPage.getByRole('button',{name:'Edit conditions',exact:true}).count(),0);
    await viewerPage.getByRole('button',{name:'Open',exact:true}).click();
    const frame=viewerPage.frameLocator('#poEdFrame');
    assert.equal(await frame.locator('[data-k=terms]').getAttribute('contenteditable'),'false');
    assert.match(await frame.locator('.party').innerText(),/Supplier contact/);
    assert.equal(await viewerPage.getByRole('button',{name:'Save changes to PO',exact:true}).count(),0);
    console.log('PASS view-only HR and purchase users retain a readable purchase preview without editing controls');

    const readOnlyTasks={
      set:['Save profile','Save locks','Save VAT rate'],
      jrn:['Add journal','Edit','Delete'],coa:['Add account','Save','Delete'],
      financeops:['Create reconciliation','Create close pack','Add project','Save budget'],
      hrdash:['Add Employee','Generate Payroll'],attendance:['Save attendance'],
      payreq:['New'],vouch:[],cpo:['New'],cts:['New'],qt:['New'],so:['New'],bill:['New','Post bill directly','Import vendor bills'],
      invdoc:['Post receipt','+ Add line'],invwh:['Add warehouse','Save stock settings'],
      fleet:['Add unit'],contracts:['Create contract','Add to contract'],logs:['Save log','Approve all unapproved logs'],
      calendar:['Create'],payin:['Receive payment'],payout:['Pay supplier'],
    };
    for(const [route,blocked] of Object.entries(readOnlyTasks)){
      await viewerPage.evaluate(route=>go(route),route);
      for(const label of blocked)assert.equal(await viewerPage.getByRole('button',{name:label,exact:true}).count(),0,route+' displayed write action '+label);
    }
    await viewerPage.evaluate(()=>go('vatr','accounting'));
    assert.ok(await viewerPage.getByRole('button',{name:'Excel',exact:true}).count(),'Read-only export must remain available');
    assert.equal(await viewerPage.evaluate(()=>typeof workspaceControlWritable),'function');
    console.log('PASS read-only operational affordances across finance, sales, purchasing, inventory, rental, HR and calendar');

    const adminPage=await signIn('admin');
    await adminPage.evaluate(()=>go('set','settings'));
    assert.equal(await adminPage.getByRole('button',{name:/Load sample data|Erase test data/}).count(),0);
    await adminPage.evaluate(()=>stlOpen('access'));
    const switches=adminPage.locator('form[onsubmit="return saveCompanyWorkspaces(event)"]');
    for(const workspace of ['purchase','hr','discuss'])await switches.locator('[value='+workspace+']').uncheck();
    await Promise.all([adminPage.waitForNavigation(),switches.getByRole('button',{name:'Save workspace availability'}).click()]);
    await adminPage.waitForSelector('#clUser');
    await adminPage.evaluate(()=>go('set','settings'));
    assert.equal(await adminPage.locator('#rail [data-module=purchase],#rail [data-module=hr],#rail [data-module=discuss]').count(),0);
    assert.equal(await adminPage.evaluate(()=>canView('po')||canView('emp')||canView('discuss')),false);
    const limited=await read(admin);
    assert.deepEqual(limited.data.settings.disabledWorkspaces,['purchase','hr','discuss']);
    assert.equal(limited.data.purchaseOrders,undefined);
    assert.equal(limited.data.employees,undefined);
    assert.equal((await patch(admin,limited.rev,{purchaseOrders:[]})).status,403);
    assert.equal((await api('discuss/groups','GET',undefined,admin)).status,403);
    assert.equal((await api('purchase-approval?kind=po&id=po-1','GET',undefined,admin)).status,403);
    const archived=(await api('archive','GET',undefined,admin)).body;
    assert.equal(archived.purchaseOrders[0].id,'po-1');
    assert.equal(archived.employees[0].id,'employee-1');
    const download=adminPage.waitForEvent('download');
    await adminPage.evaluate(()=>{go('set');stlOpen('data');});
    await adminPage.getByRole('link',{name:'Export archive (JSON)'}).click();
    const bytes=fs.readFileSync(await (await download).path());
    assert.equal(JSON.parse(bytes).purchaseOrders[0].id,'po-1');
    console.log('PASS disabled workspaces block routes, data, writes and approvals while preserving the complete administrator backup');

    assert.equal((await patch(admin,limited.rev,{settings:{...limited.data.settings,disabledWorkspaces:[]}})).status,200);
    await adminPage.reload();await adminPage.waitForSelector('#clUser');
    await adminPage.evaluate(()=>go('po','purchase'));
    await adminPage.locator('tr.so-row').first().click();const [popup]=await Promise.all([adminPage.waitForEvent('popup'),adminPage.getByRole('button',{name:'Print PO',exact:true}).click()]);
    await popup.locator('img[alt="Sumou company stamp"]').waitFor();
    assert.equal(await popup.locator('img[alt="Authorized signature"]').count(),1);
    const supplier=await popup.locator('.party').innerText();
    for(const field of ['Supplier contact','0123456789','7000123456'])assert.ok(supplier.includes(field));
    await popup.close();
    console.log('PASS enabling a workspace restores access to existing records and legacy approved purchase printing');

    await adminPage.evaluate(()=>go('set','settings'));
    const artwork=adminPage.locator('#company-approval-settings');
    await artwork.locator('summary').click();
    await artwork.getByText('Live print preview').waitFor();
    const jpeg=await adminPage.evaluate(()=>{
      const canvas=document.createElement('canvas');canvas.width=80;canvas.height=80;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#246';ctx.fillRect(0,0,80,80);
      return canvas.toDataURL('image/jpeg').split(',')[1];
    });
    await artwork.locator('[name=stamp]').setInputFiles({name:'new-test-stamp.jpg',mimeType:'image/jpeg',buffer:Buffer.from(jpeg,'base64')});
    await artwork.locator('[data-approval-key=stamp] [data-approval-source]').getByText('Uploaded image').waitFor();
    await artwork.locator('[name=stampMm]').fill('40');
    await artwork.locator('[name=signatureRange]').evaluate(slider=>{
      slider.value='39';slider.dispatchEvent(new Event('input',{bubbles:true}));
    });
    assert.equal(await artwork.locator('[name=signatureMm]').inputValue(),'39');
    assert.equal(await artwork.locator('[data-approval-preview] img[alt="Company stamp"]').evaluate(i=>i.style.width),'40mm');
    assert.deepEqual((await read(admin)).data.companyApprovalArtwork,seed.companyApprovalArtwork);
    await adminPage.setViewportSize({width:375,height:800});
    assert.equal(await adminPage.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
    await adminPage.setViewportSize({width:1440,height:900});
    await artwork.getByRole('button',{name:'Save stamp & signature'}).click();
    await artwork.getByRole('status').getByText('Saved to company settings.').waitFor();
    assert.equal((await read(admin)).data.companyApprovalArtwork.stampMm,40);
    assert.match((await read(admin)).data.companyApprovalArtwork.stamp,/^data:image\/png;base64,/);
    await adminPage.evaluate(()=>go('po','purchase'));
    await adminPage.locator('tr.so-row').first().click();const [sized]=await Promise.all([adminPage.waitForEvent('popup'),adminPage.getByRole('button',{name:'Print PO',exact:true}).click()]);
    assert.equal(await sized.locator('img[alt="Sumou company stamp"]').evaluate(i=>i.style.width),'40mm');
    assert.equal(await sized.locator('img[alt="Authorized signature"]').evaluate(i=>i.style.width),'39mm');
    await sized.close();
    const [word]=await Promise.all([adminPage.waitForEvent('download'),adminPage.getByRole('button',{name:'Word (.docx)',exact:true}).click()]);
    const doc=fs.readFileSync(await word.path());
    assert.ok(doc.includes(Buffer.from('word/media/purchase-stamp.png')));
    assert.ok(doc.includes(Buffer.from('cx="1440000" cy="1440000"')));
    console.log('PASS unsaved size preview, JPEG upload, mobile fit, saved purchase print and actual Word dimensions');

    await adminPage.evaluate(()=>go('parties','sales'));
    const customerSection=adminPage.locator('#sec-cust');
    await customerSection.getByRole('button',{name:'Add customer'}).click();
    let form=adminPage.locator('#party-form-cust');
    await form.locator('[name=name]').fill('Unlinked draft customer');
    await form.getByRole('button',{name:'Add',exact:true}).click();
    // Customers open in the shared record view (commit a62b61c); Edit is in the record's actions.
    let card=customerSection.locator('article').filter({hasText:'Unlinked draft customer'});
    await card.click();
    await adminPage.locator('#app .record-actions').getByRole('button',{name:'Edit',exact:true}).click();
    form=adminPage.locator('#party-form-cust');
    await form.locator('[name=attention]').fill('Audit billing contact');
    await form.getByRole('button',{name:'Save changes',exact:true}).click();
    // The saved customer stays open in its record window, with the change and its log.
    const actions=adminPage.locator('#app .record-actions');
    assert.match(await adminPage.locator('#app').innerText(),/Audit billing contact/);
    // Deactivating asks for confirmation first.
    adminPage.once('dialog',dialog=>dialog.accept());
    await actions.getByRole('button',{name:'Deactivate',exact:true}).click();
    await adminPage.evaluate(()=>go('cpo','sales'));
    await adminPage.getByRole('button',{name:'New',exact:true}).click();
    const inactiveOption=adminPage.locator('#wfOrderForm [name=customerId] option').filter({hasText:'Unlinked draft customer'});
    assert.equal(await inactiveOption.count(),1);
    assert.equal(await inactiveOption.evaluate(option=>option.matches(':disabled')),true);
    await adminPage.evaluate(()=>go('parties','sales'));
    if(!(await actions.count())){card=customerSection.locator('article').filter({hasText:'Unlinked draft customer'});await card.click();}
    await actions.getByRole('button',{name:'Reactivate',exact:true}).click();
    adminPage.once('dialog',dialog=>dialog.accept());
    await actions.getByRole('button',{name:'Delete',exact:true}).click();
    await adminPage.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
    const finalData=(await read(admin)).data;
    assert.equal(finalData.customers.some(c=>c.name==='Unlinked draft customer'),false);
    assert.equal(finalData.purchaseOrders[0].supplierId,'supplier-1');
    console.log('PASS customer creation, editing, deactivation in order selection, reactivation and unlinked deletion persist correctly');

    await adminPage.evaluate(()=>{go('set','settings');stlOpen('data');});
    finalData.company.phone='0500000123';
    adminPage.once('dialog',dialog=>dialog.accept());
    const reloaded=adminPage.waitForNavigation();
    await adminPage.getByLabel('Restore company archive').setInputFiles({name:'company-archive.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(finalData))});
    await reloaded;
    assert.equal((await read(admin)).data.company.phone,'0500000123');
    assert.equal((await read(admin)).data.purchaseOrders[0].id,'po-1');
    console.log('PASS confirmed archive restore persists the full company snapshot and preserves linked records');
  }finally{await browser.close();}
}

main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
