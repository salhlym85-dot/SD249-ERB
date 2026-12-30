'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-directory-test-'));
process.env.NODE_ENV='test';
process.env.SECURE_COOKIES='0';
process.env.ERP_SETUP_TOKEN='test-only-directory-language-setup-token';
const {server}=process.env.ERP_TEST_FREE==='1'?require('./free-http-harness.cjs'):require('../server/server');
const password='Synthetic-test-password-726';
async function main(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  async function api(route,method,body,cookie){
    const response=await fetch(base+'/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});
    const data=await response.json();
    assert.ok(response.ok,route+': '+JSON.stringify(data));
    return {data,cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  const {cookie}=await api('setup','POST',{username:'admin',name:'Test Administrator',password,setupToken:process.env.ERP_SETUP_TOKEN});
  const data=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
  data.customers=[{id:'existing',name:'Save',terms:45}];
  await api('data','PUT',{baseRev:0,data},cookie);
  await api('users','POST',{username:'editor',name:'Equipment Editor',password,role:'custom',permissions:{rental:'write',purchase:'read'}},cookie);
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run','--disable-component-update','--no-proxy-server']});
  try{
    async function signin(username,arabic=false){
      const context=await browser.newContext({locale:'en-GB',viewport:{width:1400,height:920}});
      await context.route('**/*',route=>{const url=new URL(route.request().url());return url.origin===base||['about:','blob:','data:'].includes(url.protocol)?route.continue():route.abort();});
      const page=await context.newPage();
      await page.goto(base);
      await page.waitForSelector('#submit:not(:disabled)');
      if(arabic)await page.locator('#language').click();
      await page.locator('input[name=username]').fill(username);
      await page.locator('input[name=password]').fill(password);
      await page.locator('#submit').click();
      await page.waitForSelector('#clUser');
      return page;
    }
    const page=await signin('admin',true),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
    assert.match(await page.locator('#rail [data-module=rental]').innerText(),/تأجير المعدات/);
    assert.equal(await page.locator('#erpLanguage').innerText(),'English');
    await page.evaluate(()=>go('fleet','rental'));
    await page.getByText('الأسطول وبطاقات الأسعار',{exact:true}).first().waitFor();
    assert.equal(await page.locator('select[name=category]').inputValue(),'Mobile crane');

    const go=route=>page.evaluate(value=>window.go(value),route);
    const dialog=page.locator('.directory-import-dialog');
    async function open(kind){
      await page.locator('[data-transfer-directory="'+kind+'"] button').first().click();
      await dialog.waitFor();
    }
    async function upload(csv,name='list.csv'){
      await dialog.locator('[data-import-file]').setInputFiles({name,mimeType:'text/csv',buffer:Buffer.from(csv)});
    }
    async function apply(){
      await dialog.locator('[data-import-apply]:enabled').click();
      await dialog.waitFor({state:'detached',timeout:18000});
    }

    await open('fleet');
    await upload('code,category,hour_rate\nCR-TEST,Mobile crane,145.50\nCR-BAD,Mobile crane,broken');
    await dialog.getByText(/hour_rate.*غير سالب/).waitFor();
    assert.equal(await dialog.locator('[data-import-apply]').isDisabled(),true);
    assert.equal((await api('data','GET',null,cookie)).data.data.fleet.length,0);
    await upload('code,category,hour_rate,plate\nCR-TEST,Mobile crane,145.50,00123');
    assert.equal((await api('data','GET',null,cookie)).data.data.fleet.length,0);
    await apply();
    assert.equal((await api('data','GET',null,cookie)).data.data.fleet[0].plate,'00123');
    await open('fleet');
    await upload('code,category\ncr-test,Other');
    await dialog.getByText('رمز المعدة مستخدم بالفعل.',{exact:false}).first().waitFor();
    await dialog.locator('[data-import-close]').click();

    // The fleet screen keeps Import at the top; the import-format export is the same function (31 Dec 2026).
    const [exported]=await Promise.all([page.waitForEvent('download'),page.evaluate(()=>exportDirectory('fleet'))]);
    const workbook=fs.readFileSync(await exported.path());
    const matrix=await page.evaluate(async bytes=>readXlsxMatrix(Uint8Array.from(bytes).buffer),Array.from(workbook));
    assert.equal(matrix[0][0],'رمز المعدة');
    assert.equal(matrix[1][5],'00123');
    const [pdf]=await Promise.all([page.waitForEvent('popup'),page.evaluate(()=>printDirectory('fleet'))]);
    await pdf.locator('table:not(.sl-frame)').waitFor();
    assert.equal(await pdf.locator('html').getAttribute('dir'),'rtl');
    assert.match(await pdf.locator('table:not(.sl-frame) tbody').innerText(),/CR-TEST/);
    await pdf.close();
    console.log('PASS Arabic fleet form, upload preview, duplicate protection, XLSX export and RTL print');

    for(const [route,kind,source] of [
      ['parties','customers','الاسم بالإنجليزية,السجل التجاري,الرقم الموحد,مسؤول الاتصال\nTest Customer,0012345678,7000000001,Contact Fixture'],
      ['vendors','suppliers','name\nTest Supplier'],
      ['emp','employees','name,identity_type,identity_no,nationality,basic\nTest Employee,nid,1091234567,Saudi,3500'],
      ['items','items','name,type,price\nTest Product,material,77.50'],
      ['invwh','warehouses','code,name\nWH-X01,Test Yard'],
      ['coa','coa','code,name,type\n6909,Test ledger account,Expenses']
    ]){
      if(route==='vendors')await page.evaluate(()=>window.ddGo('parties','sec-sup'));else await go(route);
      await open(kind);
      await upload(source);
      await dialog.locator('[data-import-review] :is(h3,.banner)').first().waitFor({timeout:5000}).catch(()=>{});
      assert.equal(await dialog.locator('[data-import-apply]').isEnabled(),true,kind+' '+await dialog.locator('[data-import-review]').innerText());
      await apply();
    }
    const saved=(await api('data','GET',null,cookie)).data.data;
    assert.equal(saved.customers[0].name,'Save');
    assert.equal(saved.customers.find(p=>p.name==='Test Customer').attention,'Contact Fixture');
    assert.equal(saved.customers.find(p=>p.name==='Test Customer').crn,'0012345678');
    assert.equal(saved.suppliers.find(p=>p.name==='Test Supplier').terms,30);
    assert.equal(saved.employees.find(p=>p.name==='Test Employee').basic,3500);
    assert.equal(saved.items.find(p=>p.name==='Test Product').price,77.5);
    assert.equal(saved.warehouses.find(p=>p.code==='WH-X01').name,'Test Yard');
    assert.equal(saved.coa.find(p=>p.code==='6909').name,'Test ledger account');
    assert.match((await page.evaluate(()=>{ui.partySide='cust';return VIEWS.parties();})),/<h4 dir="auto">Save<\/h4>/);
    console.log('PASS remaining directories save through the server without replacing existing records');

    await go('fleet');
    await open('fleet');
    const [template]=await Promise.all([
      page.waitForEvent('download'),dialog.locator('[data-import-template]').click()
    ]);
    const templateMatrix=await page.evaluate(async bytes=>readXlsxMatrix(Uint8Array.from(bytes).buffer),Array.from(fs.readFileSync(await template.path())));
    assert.equal(templateMatrix[0][0],'code');
    assert.equal(templateMatrix.length,1);
    const uploaded=await page.evaluate(async()=>Array.from(new Uint8Array(await xlsxBlob(
      'Fleet',['code','category','day_rate'],[['CR-XLSX','Other',220.5]],[],{keepHeaders:true}
    ).arrayBuffer())));
    await dialog.locator('[data-import-file]').setInputFiles({
      name:'filled-fleet.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(uploaded)
    });
    await apply();
    assert.equal((await api('data','GET',null,cookie)).data.data.fleet.find(u=>u.code==='CR-XLSX').dayRate,220.5);
    console.log('PASS empty Excel template and actual XLSX import');

    await page.locator('#erpLanguage').click();
    await page.waitForSelector('#clUser');
    assert.equal(await page.locator('html').getAttribute('dir'),'ltr');
    assert.equal(await page.evaluate(()=>view),'fleet');
    await page.getByRole('heading',{name:'Fleet & rate cards',exact:true}).waitFor();
    await page.goto(base+'/admin.html');
    await page.getByRole('heading',{name:'Users & access management',exact:true}).waitFor();
    await page.locator('#lang').click();
    assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
    await page.locator('#back').click();
    await page.waitForSelector('#clUser');
    assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
    assert.deepEqual(errors,[]);

    const editor=await signin('editor');
    await editor.evaluate(()=>go('fleet','rental'));
    await editor.locator('[data-transfer-directory=fleet]').getByText('Import from file').waitFor();
    await editor.evaluate(()=>go('parties','purchase'));
    assert.equal(await editor.locator('[data-transfer-directory=suppliers]').getByText('Import from file').count(),0);
    await editor.locator('[data-transfer-directory=suppliers]').getByText('Export Excel').waitFor();
    console.log('PASS language switch keeps route, admin shares preference, directory permissions respect read/write');
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());


