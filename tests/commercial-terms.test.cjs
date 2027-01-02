'use strict';
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const assert=require('node:assert/strict'), {execFileSync}=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {pathToFileURL}=require('node:url');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-document-terms-'));
process.env.NODE_ENV='test';
process.env.SECURE_COOKIES='0';
process.env.ERP_SETUP_TOKEN='test-only-document-terms-token-2026';
const {server}=process.env.ERP_TEST_FREE==='1'?require('./free-http-harness.cjs'):require('../server/server');
const password='Test-Account-Only-2026';
const date='2026-12-14';
const equipmentTerms=[
  '1. 1. Working hours: Scheduled operation.',
  '2. Payment Terms: Payment within thirty calendar days.',
  '3. Mobilization: On receipt of the order.',
  'Best Regards,',
  'Example Salesperson',
  'Mobile: +966 50 000 0000',
  'Authorized Representative'
].join('\n');
const materialTerms=[
  '١. Quotation Validity: This quotation is valid for seven (7) calendar days from the date of issue.',
  '٢. Delivery policy: Dispatch on written acceptance.',
  '   Details are in the shipping schedule.',
  '٣. شروط الدفع: تُسدّد خلال ثلاثين يومًا.'
].join('\n');

async function main(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  async function request(route,method='GET',body,cookie){
    const response=await fetch(origin+'/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});
    return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  const setup=await request('setup','POST',{username:'admin',name:'Example Admin',password,setupToken:process.env.ERP_SETUP_TOKEN});
  assert.equal(setup.status,200,JSON.stringify(setup.data));
  const {cookie}=setup;
  const data=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
  data.controlsVersion=4;
  data.customers=[{id:'buyer',name:'Example Buyer',terms:15}];
  data.suppliers=[{id:'seller',name:'Example Supplier',terms:20}];
  const line={desc:'Example equipment',id:'line',account:'4000',cat:'S',qty:1,price:100,unit:'MONTHLY'};
  const common={id:'qt-old',no:'QT-OLD',kind:'EQ',customerId:'buyer',date,validUntil:'2027-01-21',payTerms:'45D',vatShow:true,lines:[line],net:100,vat:15,total:115,status:'draft'};
  data.quotations=[common,{...common,id:'mt-old',no:'MT-OLD',kind:'MT',payTerms:'ADVANCE'}];
  data.purchaseOrders=[{...common,id:'po-old',no:'PO-OLD',supplierId:'seller',kind:'service',payTerms:'10 days',
    lines:[{...line,account:'5000'}],wording:{terms:'1. Scope: hire equipment.\n2. Payment Terms: within 60 days.',annexure:'1. Payment Terms:\n- Payment will be made within 60 days, subject to the following:\na) Submit the approved timesheet.'},
    conditions:'Keep the supplier reference.\nPayment Terms: 90 days.'}];
  data.customerPos=[{...common,id:'cpo',no:'CPO-01',custPoNo:'CUSTOMER-PO-1',validFrom:date,terms:'Accepted terms fixture.',termsAccepted:true,termsRef:'fixture-ref',payTerms:'1W'}];
  data.salesOrders=[{...common,id:'so',no:'SO-01',cpoNo:'CUSTOMER-PO-1',payTerms:'NET 45',conditions:'The site is open until 6 PM.'}];
  assert.equal((await request('data','PUT',{baseRev:0,data},cookie)).status,200);
  assert.equal((await request('users','POST',{username:'salesviewer',name:'Sales Viewer',role:'custom',permissions:{sales:'read'},password},cookie)).status,200);
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--no-sandbox','--disable-background-networking','--no-proxy-server']});
  try{
    async function open(username){
      const page=await browser.newPage();
      page.setDefaultTimeout(12000);
      await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(origin);
      await page.locator('input[name=username]').fill(username);
      await page.locator('input[name=password]').fill(password);
      await page.locator('#submit').click();
      await page.waitForSelector('#clUser');
      return {page,errors};
    }
    const {page,errors}=await open('admin');
    await page.evaluate(()=>go('qt','sales'));
    const settings=page.locator('details.workspace-settings').filter({has:page.locator('textarea[name=materialTerms]')});
    await settings.locator('summary').click();
    await settings.locator('textarea[name=terms]').fill(equipmentTerms);
    await settings.locator('textarea[name=materialTerms]').fill(materialTerms);
    const stored=page.waitForResponse(res=>res.url()===origin+'/api/data'&&res.request().method()==='PATCH');
    await settings.getByRole('button',{name:'Save standard terms'}).click();
    assert.equal((await stored).status(),200);
    let state=(await request('data','GET',null,cookie)).data.data;
    assert.equal(state.settings.qt.terms,equipmentTerms);
    assert.equal(state.settings.qt.materialTerms,materialTerms);
    assert.deepEqual(state.quotations,data.quotations);

    // Quotations open in the record window (no buttons on list rows); the preview is in the open quotation.
    await page.locator('tr').filter({hasText:'QT-OLD'}).first().click();
    await page.locator('#app .od-actions [data-doc-preview]').click();
    const document=page.frameLocator('iframe.erp-doc-preview-frame');
    assert.deepEqual(await document.locator('.terms li').allTextContents(),[
      'Working hours: Scheduled operation.',
      'Payment Terms: Payment shall be made within forty-five (45) calendar days from the invoice date.',
      'Mobilization: On receipt of the order.'
    ]);
    assert.match(await document.locator('.qt-closing').innerText(),/Best Regards,[\s\S]*Example Salesperson[\s\S]*Mobile:/);
    await page.locator('dialog.erp-doc-preview').getByRole('button',{name:'Close'}).click();

    await page.locator('.od-crumb button',{hasText:'Quotations'}).click();
    await page.getByRole('button',{name:'New',exact:true}).click();
    const form=page.locator('form[onsubmit="return saveQT(event)"]');
    await form.locator('select[name=customerId]').selectOption('buyer');
    await form.locator('.es-seg button[data-value=MT]').click();
    await form.locator('select[name=payTerms]').selectOption('IMMEDIATE');
    assert.match(await form.locator('[data-payment-preview]').innerText(),/immediately upon receipt/);
    await form.locator('#qtL .ld').first().fill('Material fixture');
    await form.locator('#qtL .lq').first().fill('1');
    await form.locator('#qtL .lp').first().fill('100');
    assert.ok(await form.locator('datalist option[value="Weekly"]').count());
    assert.ok(await form.locator('select[name=tsb] option[value="week"]').count());
    await form.locator('#qtL .lu').first().fill('Weekly');
    await form.getByRole('button',{name:'+ Add line',exact:true}).click();
    await form.locator('#qtL .ld').nth(1).fill('Custom unit fixture');
    await form.locator('#qtL .lp').nth(1).fill('125');
    await form.locator('#qtL .lu').nth(1).fill('Crew & shift');
    const saved=page.waitForResponse(res=>res.url()===origin+'/api/data'&&res.request().method()==='PATCH');
    await form.getByRole('button',{name:'Save as draft'}).click();
    // Say why, if the save never reaches the server.
    await saved.catch(async e=>{console.error('save state',JSON.stringify(await page.evaluate(()=>{const f=document.querySelector('form[onsubmit="return saveQT(event)"]');
      return {formOpen:!!f,invalid:f?[...f.elements].filter(x=>x.willValidate&&!x.validity.valid).map(x=>[x.name||x.className,x.value,x.validationMessage]):[],toast:document.getElementById('toast')?.innerText,quotations:S.quotations.length,sync:{pending:ERPCloud.state.pending,sending:ERPCloud.state.sending,conflict:ERPCloud.state.conflict?.error||null}};})));throw e;});
    assert.equal((await saved).status(),200);
    state=(await request('data','GET',null,cookie)).data.data;
    const newest=state.quotations.at(-1);
    assert.equal(newest.payTerms,'IMMEDIATE');
    assert.equal(newest.lines[0].desc,'Material fixture');
    assert.deepEqual(newest.lines.map(line=>line.unit),['WEEKLY','Crew & shift']);
    assert.equal(newest.net,225);
    // The saved quotation opens in its record window; Edit and Discard are in its action bar.
    await page.locator('#app .od-title h1',{hasText:newest.no}).waitFor();
    await page.locator('#app .od-btns').getByRole('button',{name:'Edit',exact:true}).click();
    assert.deepEqual(await page.locator('#qtL .lu').evaluateAll(fields=>fields.map(f=>f.value)),['Weekly','Crew & shift']);
    await page.locator('#app .od-btns').getByRole('button',{name:'Discard',exact:true}).click();
    assert.deepEqual(await page.evaluate(()=>['week','WK','أسبوع','Per week','10-hour shift','Crew & shift'].map(qtUnitCode)),
      ['WEEKLY','WEEKLY','WEEKLY','WEEKLY','10-hour shift','Crew & shift']);

    const prints=await page.evaluate(async newestId=>{
      const quote=S.quotations.find(q=>q.id==='qt-old'), newQuote=S.quotations.find(q=>q.id===newestId);
      const po=S.purchaseOrders[0], so=S.salesOrders[0];
      const docx=async blob=>Array.from(new Uint8Array(await blob.arrayBuffer()));
      return {
        qt:qtHtml(quote), mt:docHtml('qt','mt-old'), newest:docHtml('qt',newestId), po:poHtml(po),
        cpo:docHtml('cpo','cpo'), so:docHtml('so','so'),
        proforma:dpHtml('so',{soId:so.id,date:so.date,qtys:{line:1}},'proforma'),
        bill:dpHtml('bill',{poId:po.id,date:po.date,qtys:{line:1}},'draft'),
        injected:quotationDocumentTerms({...quote,conditions:'A separate condition.'},{terms:'A template without a payment clause.',contacts:[]}).items,
        annex:purchaseDocumentWording(po).annexRows,
        word:await docx(qtDocxBlob(quote)), poWord:await docx(poDocxBlob(po)), newestWord:await docx(qtDocxBlob(newQuote))
      };
    },newest.id);
    assert.match(prints.mt,/Quotation Validity:<\/b> This quotation is valid until 21\/01\/2027/);
    assert.match(prints.mt,/يُسدّد المبلغ كاملًا مقدمًا/);
    assert.match(prints.mt,/Delivery policy:(?:<\/b>)?[^<]+<br>Details are in the shipping schedule/);
    assert.match(prints.newest,/فور استلام الفاتورة/);
    assert.match(prints.newest,/>Weekly<.*>Crew &amp; shift</s);
    assert.match(prints.cpo,/<th>UOM<\/th>/);
    assert.match(prints.po,/Payment Terms: Payment will be made within ten/);
    assert.match(prints.po,/Keep the supplier reference/);
    assert.doesNotMatch(prints.po,/within 60 days|90 days/);
    assert.match(prints.annex.join('\n'),/within ten[\s\S]*subject to the following:[\s\S]*Submit the approved timesheet/);
    assert.match(prints.cpo,/within seven[\s\S]*Accepted terms fixture/);
    assert.match(prints.so,/within forty-five[\s\S]*The site is open until 6 PM/);
    assert.match(prints.proforma,/Due date<\/span><b>28-01-2027</);
    assert.match(prints.bill,/24\/12\/2026/);
    assert.equal(prints.injected.filter(x=>x.startsWith('Payment Terms:')).length,1);

    const output=process.env.TERMS_TEST_OUTPUT||fs.mkdtempSync(path.join(os.tmpdir(),'sumou-document-terms-pdf-'));
    fs.mkdirSync(output,{recursive:true});
    const pdfjs=await import(process.env.PDFJS_MODULE?pathToFileURL(process.env.PDFJS_MODULE).href:'pdfjs-dist/legacy/build/pdf.mjs');
    const renderer=await browser.newPage();
    for(const kind of ['qt','po','newest']){
      await renderer.setContent(prints[kind],{waitUntil:'load'});
      const binary=await renderer.pdf({path:path.join(output,kind+'.pdf'),preferCSSPageSize:true,printBackground:true});
      const pdf=await pdfjs.getDocument({data:new Uint8Array(binary),useSystemFonts:true,disableFontFace:true}).promise;
      const content=[];
      for(let i=1;i<=pdf.numPages;i++)content.push((await (await pdf.getPage(i)).getTextContent()).items.map(x=>x.str).join(' '));
      const text=content.join(' ').replace(/\s+/g,' ');
      if(kind==='qt'){
        assert.equal(pdf.numPages,1);
        assert.match(text,/Working hours/);assert.match(text,/\b01\b/);
        assert.doesNotMatch(text,/1\. 1\. Working hours|\d+\. Best Regards/);
      }
      const word=kind==='qt'?prints.word:kind==='po'?prints.poWord:prints.newestWord;
      const file=path.join(output,kind+'.docx');
      fs.writeFileSync(file,Buffer.from(word));
      const xml=execFileSync('tar',['-xOf',file,'word/document.xml'],{encoding:'utf8'});
      if(kind==='qt'){
        assert.match(xml,/forty-five \(45\) calendar days/);
        assert.match(xml,/>Working hours:<[\s\S]{0,400}> Scheduled operation\.</);
        assert.match(xml,/>Best Regards,</);
        assert.doesNotMatch(xml,/>1\. 1\. Working hours/);
      }else if(kind==='newest'){
        assert.match(text,/Weekly/);
        assert.match(text,/Crew & shift/);
        assert.match(xml,/>Weekly<.*>Crew &amp; shift</s);
      }else{
        assert.match(xml,/within ten \(10\) calendar days/);
        assert.doesNotMatch(xml,/within 60 days|90 days/);
      }
      await pdf.destroy();
    }

    await page.evaluate(()=>{go('po','purchase');openPOEditor('po-old');});
    await page.waitForFunction(()=>!!document.getElementById('poEdFrame')?.dataset.initialWording);
    const edited=page.frameLocator('#poEdFrame');
    await edited.locator('[data-k=cond]').fill('Updated special condition.');
    const poSaved=page.waitForResponse(res=>res.url()===origin+'/api/data'&&res.request().method()==='PATCH');
    await page.getByRole('button',{name:'Save changes to PO'}).click();
    assert.equal((await poSaved).status(),200);
    const storedPo=(await request('data','GET',null,cookie)).data.data.purchaseOrders[0];
    assert.equal(storedPo.conditions,'Updated special condition.');
    assert.equal(storedPo.print,undefined);
    assert.deepEqual(storedPo.wording,data.purchaseOrders[0].wording);

    await page.getByRole('button',{name:'New',exact:true}).click();
    const purchase=page.locator('form[onsubmit="return savePO(event)"]');
    await purchase.locator('select[name=supplierId]').selectOption('seller');
    await purchase.locator('#poL .ld').first().fill('Weekly PO fixture');
    await purchase.locator('#poL .lu').first().fill('Weekly');
    await purchase.locator('#poL .lp').first().fill('50');
    await purchase.getByRole('button',{name:'+ Add line',exact:true}).click();
    await purchase.locator('#poL .ld').nth(1).fill('Custom PO unit fixture');
    await purchase.locator('#poL .lu').nth(1).fill('طقم عمل');
    await purchase.locator('#poL .lp').nth(1).fill('25');
    const newPoSaved=page.waitForResponse(res=>res.url()===origin+'/api/data'&&res.request().method()==='PATCH');
    await purchase.getByRole('button',{name:'Save as draft'}).click();
    assert.equal((await newPoSaved).status(),200);
    const newPo=(await request('data','GET',null,cookie)).data.data.purchaseOrders.at(-1);
    assert.deepEqual(newPo.lines.map(line=>line.unit),['WEEKLY','طقم عمل']);
    await page.evaluate(id=>{go('po','purchase');poOpen(id);},newPo.id);await page.locator('#app .od-actions').getByRole('button',{name:'Edit order',exact:true}).click();
    await page.locator('#wfLines input[name=unit]').first().fill('Per week');
    const editPoSaved=page.waitForResponse(res=>res.url()===origin+'/api/data'&&res.request().method()==='PATCH');
    await page.locator('#wfOrderForm').getByRole('button',{name:'Save changes'}).click();
    assert.equal((await editPoSaved).status(),200);
    const poUpdated=(await request('data','GET',null,cookie)).data.data.purchaseOrders.at(-1);
    assert.deepEqual(poUpdated.lines.map(line=>line.unit),['WEEKLY','طقم عمل']);
    await page.evaluate(id=>{go('po','purchase');poOpen(id);},newPo.id);await page.locator('#app .od-actions [data-doc-preview]').first().click();
    const poPreview=page.frameLocator('iframe.erp-doc-preview-frame');
    assert.match(await poPreview.locator('table.tbl').innerText(),/Weekly[\s\S]*طقم عمل/);
    await page.locator('dialog.erp-doc-preview').getByRole('button',{name:'Close'}).click();

    const viewer=await open('salesviewer');
    await viewer.page.evaluate(()=>go('qt','sales'));
    assert.equal(await viewer.page.locator('textarea[name=materialTerms]').count(),0);
    await viewer.page.locator('tr').filter({hasText:'QT-OLD'}).first().click();
    await viewer.page.locator('#app .od-actions [data-doc-preview]').click();
    assert.match(await viewer.page.frameLocator('iframe.erp-doc-preview-frame').locator('.terms').innerText(),/Scheduled operation/);
    const projection=await viewer.page.evaluate(()=>({template:S.settings.qt.terms,purchase:S.settings.poWording}));
    assert.equal(projection.template,equipmentTerms);
    assert.equal(projection.purchase,undefined);
    assert.deepEqual(errors,[]);
    assert.deepEqual(viewer.errors,[]);
    console.log('PASS persisted equipment and material templates, old and new quotes, read-only preview, quote/PO PDF and DOCX, weekly and custom units, order terms and downstream due dates');
    console.log(output);
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());

