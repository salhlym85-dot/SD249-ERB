'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-customer-register-'));
process.env.NODE_ENV='test';
process.env.SECURE_COOKIES='0';
process.env.ERP_SETUP_TOKEN='test-only-customer-directory-token-2026';
const {server}=process.env.ERP_TEST_FREE==='1'?require('./free-http-harness.cjs'):require('../server/server');
const password='Synthetic-Customer-Directory-2026';

async function main(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  async function api(route,method='GET',body,cookie){
    const result=await fetch(origin+'/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});
    return {status:result.status,body:await result.json(),cookie:result.headers.get('set-cookie')?.split(';')[0]};
  }
  const setup=await api('setup','POST',{username:'admin',name:'Test Administrator',password,setupToken:process.env.ERP_SETUP_TOKEN});
  assert.equal(setup.status,200);
  const {cookie}=setup;
  const data=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
  data.company={...data.company,nameEn:'Synthetic Seller',vatNo:'300000000000003',crn:'0000000000',street:'Test Street',city:'Test City'};
  const date=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'});
  const customer1={id:'alpha',name:'International Test Company',nameAr:'الشركة الدولية التجريبية'};
  const customer2={id:'zeta',name:'Zeta Marine Test Company',nameAr:'شركة الميناء العربية',crn:'1010000099'};
  const inactive={id:'inactive',name:'Inactive Test Company',active:false};
  data.customers=[customer1,customer2,inactive,...Array.from({length:62},(_,i)=>({id:'buyer-'+i,name:'Buyer '+i}))];
  data.suppliers=[{id:'vendor',name:'Supplier Only Fixture'}];
  data.leads=[{id:'lead',name:'Lead Only Fixture',stage:'new'}];
  const makeQuote=(id,customerId,desc,status='accepted')=>({
    id,no:id.toUpperCase(),date,customerId,status,kind:'MT',net:10,vat:1.5,total:11.5,
    lines:[{id:id+'-1',desc,qty:1,unit:'EA',cat:'S',price:10}]
  });
  data.quotations=[
    makeQuote('qt-alpha','alpha','Alpha quotation line'),
    makeQuote('qt-zeta','zeta','Zeta quotation line'),
    makeQuote('qt-draft','zeta','Unapproved price','draft')
  ];
  const seeded=await api('data','PUT',{baseRev:0,data},cookie);
  assert.equal(seeded.status,200,JSON.stringify(seeded.body));
  assert.equal((await api('users','POST',{username:'saleseditor',name:'Sales Editor',role:'custom',permissions:{sales:'write'},password},cookie)).status,200);

  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:[
    '--disable-background-networking','--disable-component-update','--disable-sync','--disable-default-apps',
    '--disable-extensions','--disable-breakpad','--no-first-run','--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  try{
    async function login(username){
      const context=await browser.newContext({viewport:{width:1440,height:900},locale:'en-GB'});
      await context.route('**/*',route=>{
        const u=new URL(route.request().url());
        return u.origin===origin||['about:','data:','blob:'].includes(u.protocol)?route.continue():route.abort();
      });
      const page=await context.newPage();
      await page.goto(origin);
      await page.locator('input[name=username]').fill(username);
      await page.locator('input[name=password]').fill(password);
      await page.locator('#submit').click();
      await page.waitForSelector('#clUser');
      return page;
    }
    const admin=await login('admin');
    await admin.locator('#rail [data-module=sales]').click();
    await admin.locator('#nav').getByRole('button',{name:'Customers',exact:true}).click();
    // Only the page is drawn (speed with thousands of records, 31 Dec 2026); the pager counts every customer.
    assert.equal(await admin.locator('#sec-cust .directory-record').count(),12);
    assert.match(await admin.locator('#sec-cust [data-pager-text]').innerText(),/^65 found/);
    await admin.close();

    const page=await login('saleseditor'),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.locator('#rail [data-module=sales]').click();
    // Customer POs left the Sales menu (24 Dec 2026); the screen still opens.
    await page.evaluate(()=>go('cpo','sales'));
    await page.getByRole('button',{name:'New',exact:true}).click();
    const form=page.locator('#wfOrderForm'),customer=form.locator('[name=customerId]'),quote=form.locator('[name=quotationId]');
    assert.equal(await customer.locator('option:not([value=""])').count(),65);
    assert.equal(await customer.locator('option:disabled').count(),1);
    assert.equal(await customer.locator('option[value=inactive]').evaluate(option=>option.matches(':disabled')),true);
    assert.equal(await customer.getByText('Supplier Only Fixture').count(),0);
    assert.equal(await customer.getByText('Lead Only Fixture').count(),0);
    assert.equal(await quote.isDisabled(),true);
    assert.match(await form.locator('[data-cpo-count]').innerText(),/64 active of 65/);
    const trigger=customer.locator('..').locator('.select-lookup-trigger');
    await trigger.click();
    const search=page.locator('.select-lookup-pop input');
    await search.fill('الميناء');
    await page.locator('.select-lookup-pop').getByRole('option',{name:customer2.name,exact:true}).click();
    assert.equal(await customer.inputValue(),'zeta');
    assert.deepEqual(await quote.locator('option').evaluateAll(options=>options.map(o=>o.value)),['','qt-zeta']);
    await quote.selectOption('qt-zeta');
    assert.equal(await form.locator('#wfLines [name=desc]').inputValue(),'Zeta quotation line');
    await customer.selectOption('alpha');
    assert.equal(await quote.inputValue(),'');
    assert.deepEqual(await quote.locator('option').evaluateAll(options=>options.map(o=>o.value)),['','qt-alpha']);
    assert.equal(await form.locator('#wfLines [name=desc]').inputValue(),'Zeta quotation line');

    await form.locator('[name=custPoNo]').fill('SOURCE-REGRESSION');
    await form.getByRole('button',{name:'Add customer',exact:true}).click();
    const add=page.getByRole('dialog',{name:'Add customer'});
    await add.locator('[name=name]').fill('New Customer From PO');
    await add.getByRole('button',{name:'Add',exact:true}).click();
    await add.waitFor({state:'detached'});
    const id=await customer.inputValue();
    assert.ok(id&&id!=='alpha');
    assert.equal(await form.locator('[name=custPoNo]').inputValue(),'SOURCE-REGRESSION');
    assert.equal(await form.locator('#wfLines [name=desc]').inputValue(),'Zeta quotation line');
    assert.match(await form.locator('[data-cpo-count]').innerText(),/65 active of 66/);
    await form.locator('[name=acceptTerms]').check();
    await form.getByRole('button',{name:'Save draft',exact:true}).click();
    await form.waitFor({state:'detached'});
    await page.waitForFunction(()=>!ERPCloud.state.sending&&!ERPCloud.state.pending);
    const stored=(await api('data','GET',undefined,cookie)).body;
    assert.equal(stored.data.customers.find(c=>c.id===id).name,'New Customer From PO');
    assert.equal(stored.data.customerPos.find(p=>p.custPoNo==='SOURCE-REGRESSION').customerId,id);
    assert.equal(stored.data.customerPos[0].quotationId,'');
    const wrongLink=structuredClone(stored.data.customerPos);
    wrongLink[0].quotationId='qt-alpha';
    const invalid=await api('data','PATCH',{baseRev:stored.rev,changes:{customerPos:wrongLink},remove:[]},cookie);
    assert.equal(invalid.status,422);

    // Quotations left the Orders menu (24 Dec 2026); the screen still opens.
    await page.evaluate(()=>go('qt','sales'));
    const quoteRow=page.locator('#app tr').filter({hasText:'QT-ZETA'});
    await quoteRow.first().click();
    await page.locator('#app .od-actions').getByRole('button',{name:'Register customer PO',exact:true}).click();
    assert.equal(await customer.inputValue(),'zeta');
    assert.equal(await quote.inputValue(),'qt-zeta');
    assert.equal(await form.locator('#wfLines [name=desc]').inputValue(),'Zeta quotation line');
    assert.deepEqual(errors,[]);
    console.log('PASS real UI with 65 customers, Arabic search, inactive visibility, quotation filtering, add/save without accounting access, cross-customer link rejection and quotation conversion');
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());

