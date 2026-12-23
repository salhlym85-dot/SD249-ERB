'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {PDFDocument,StandardFonts}=require(process.env.PDF_LIB_MODULE||'pdf-lib');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-intake-'));
process.env.NODE_ENV='test';
process.env.SECURE_COOKIES='0';
process.env.ERP_SETUP_TOKEN='test-only-document-intake-setup-token';
const {server}=process.env.ERP_TEST_FREE==='1'?require('./free-http-harness.cjs'):require('../server/server');
const password='Synthetic-document-Test-Pass-2026';
async function makePdf(blank=false){
  const pdf=await PDFDocument.create();
  const font=await pdf.embedFont(StandardFonts.Helvetica);
  const page=pdf.addPage([600,780]);
  if(!blank){
    const draw=(pg,x,y,text)=>pg.drawText(text,{x,y,font,size:11});
    draw(page,36,742,'PURCHASE ORDER NUMBER: EXT-PO-5624');
    draw(page,36,712,'PO Date: 2026-12-10');
    draw(page,36,682,'Buyer: Example Marine Test Co.');
    draw(page,36,652,'Payment Terms: 45 days');
    draw(page,36,622,'Currency: SAR');
    const headings=pg=>[['Description',36],['Unit',285],['Qty',345],['Unit Price',415],['Amount',515]]
      .forEach(([text,x])=>draw(pg,x,560,text));
    headings(page);
    [['Rental equipment',36],['HR',285],['8.50',345],['150.00',415],['1,275.00',515]]
      .forEach(([text,x])=>draw(page,x,527,text));
    const second=pdf.addPage([600,780]);
    headings(second);
    [['Site delivery',36],['EA',285],['2',345],['320.00',415],['640.00',515]]
      .forEach(([text,x])=>draw(second,x,527,text));
    draw(second,36,490,'Grand Total 1,915.00');
  }
  return Buffer.from(await pdf.save());
}
async function main(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  async function api(route,method='GET',body,cookie){
    const result=await fetch(origin+'/api/'+route,{method,headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});
    return {status:result.status,body:await result.json(),cookie:result.headers.get('set-cookie')?.split(';')[0]};
  }
  const setup=await api('setup','POST',{username:'admin',name:'Test Admin',password,setupToken:process.env.ERP_SETUP_TOKEN});
  assert.equal(setup.status,200,JSON.stringify(setup.body));
  const {cookie}=setup;
  const data=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
  data.company={...data.company,nameEn:'Synthetic Seller',vatNo:'300000000000003',crn:'0000000000',street:'Test Street',city:'Test City'};
  data.customers=[{id:'buyer',name:'Example Marine Test Co.',terms:30}];
  data.suppliers=[{id:'vendor',name:'Example Test Vendor',vatNo:'312345678901233'}];
  data.fleet=[{id:'unit-a',code:'CR-150-01',category:'Other',status:'available',meter:45,nextService:250,serviceInterval:250},
    {id:'unit-b',code:'CR-150-02',category:'Crawler crane',status:'available',meter:0,nextService:0,serviceInterval:0}];
  const now=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'});
  data.contracts=[{id:'CT-ACTIVE',status:'active',startDate:now,customerId:'buyer',units:[{unitId:'unit-b',basis:'hour',rate:20}]}];
  const set=await api('data','PUT',{baseRev:0,data},cookie);
  assert.equal(set.status,200,JSON.stringify(set.body));
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:[
    '--disable-background-networking','--disable-component-update','--disable-sync','--disable-default-apps',
    '--disable-extensions','--disable-breakpad','--no-first-run','--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  try{
    const context=await browser.newContext({viewport:{width:1400,height:950},locale:'en-GB'});
    await context.route('**/*',r=>{
      const url=new URL(r.request().url());
      return url.origin===origin||['about:','data:','blob:'].includes(url.protocol)?r.continue():r.abort();
    });
    const page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('dialog',dialog=>dialog.accept());
    await page.goto(origin);
    await page.locator('input[name=username]').fill('admin');
    await page.locator('input[name=password]').fill(password);
    await page.locator('#submit').click();
    await page.waitForSelector('#clUser');
    const settled=async()=>{
      await page.waitForFunction(()=>!ERPCloud.state.sending&&!ERPCloud.state.pending);
      assert.equal(await page.evaluate(()=>!!ERPCloud.state.conflict),false);
    };
    const arabicSource=await context.newPage();
    await arabicSource.setContent('<html lang="ar" dir="rtl"><body style="font-family:Arial"><h1>أمر شراء</h1><p>رقم أمر الشراء: AR-PO-01</p><p>تاريخ أمر الشراء: ١٢/١٢/٢٠٢٦</p><table style="width:100%;text-align:right"><thead><tr><th>الوصف</th><th>الوحدة</th><th>الكمية</th><th>سعر الوحدة</th></tr></thead><tbody><tr><td>إيجار حفارة</td><td>ساعة</td><td>٨٫٥٠</td><td>١٥٠٫٠٠</td></tr></tbody></table></body></html>');
    const arabicPdf=await arabicSource.pdf({format:'A4'});
    const result=await page.evaluate(async bytes=>{
      const pdf=await ERPPoAttachment.fromFile(new File([Uint8Array.from(bytes)],'arabic.pdf',{type:'application/pdf'}));
      return analyzeCustomerPoPdf(pdf);
    },Array.from(arabicPdf));
    assert.equal(result.fields.custPoNo,'AR-PO-01',JSON.stringify(result));
    assert.equal(result.fields.date,'2026-12-12',JSON.stringify(result));
    assert.equal(result.lines[0]?.qty,8.5,JSON.stringify(result));
    assert.equal(result.lines[0]?.price,150);
    await arabicSource.close();
    console.log('PASS Arabic PO number, date, decimal hours and rate extraction');
    await page.evaluate(()=>go('cpo','sales'));
    await page.getByRole('button',{name:'New',exact:true}).click();
    const form=page.locator('#wfOrderForm'),pdf=await makePdf();
    const source=async buffer=>form.locator('[name=sourceFile]').setInputFiles({name:'client-order.pdf',mimeType:'application/pdf',buffer});
    await source(await makePdf(true));
    await form.getByRole('button',{name:'Analyze PDF'}).click();
    await form.getByText(/no selectable text/).waitFor();
    await source(pdf);
    await form.getByRole('button',{name:'Analyze PDF'}).click();
    await form.getByText('Review extracted order data').waitFor();
    assert.equal(await form.locator('[name=custPoNo]').inputValue(),'');
    assert.equal((await api('data','GET',undefined,cookie)).body.data.customerPos.length,0);
    await form.getByRole('button',{name:'Apply reviewed data'}).click();
    assert.equal(await form.locator('[name=customerId]').inputValue(),'buyer');
    assert.equal(await form.locator('[name=custPoNo]').inputValue(),'EXT-PO-5624');
    assert.equal(await form.locator('[name=date]').inputValue(),'2026-12-10');
    assert.deepEqual(await form.locator('#wfLines [name=qty]').evaluateAll(xs=>xs.map(x=>x.value)),['8.5','2']);
    assert.deepEqual(await form.locator('#wfLines [name=price]').evaluateAll(xs=>xs.map(x=>x.value)),['150','320']);
    assert.equal(await form.locator('[name=acceptTerms]').isChecked(),false);
    await form.locator('[name=acceptTerms]').check();
    await form.getByRole('button',{name:'Save draft',exact:true}).click();
    await form.waitFor({state:'detached'});
    await settled();
    const saved=(await api('data','GET',undefined,cookie)).body.data.customerPos[0];
    assert.equal(saved.sourceAttachment.data,pdf.toString('base64'));
    assert.equal(saved.lines.length,2);
    assert.equal(saved.payTerms,'45 days');
    await page.reload();
    await page.waitForSelector('#clUser');
    // Customer POs open in the record window (no buttons on list rows); the customer's original has its own preview.
    await page.evaluate(()=>go('cpo','sales'));
    await page.locator('#app tr[data-av]').first().click();
    await page.locator('#app .od-actions').getByRole('button',{name:"Preview customer's original"}).click();
    const dialog=page.locator('.erp-doc-preview[open]');
    await dialog.locator('canvas').waitFor();
    assert.ok(await dialog.locator('canvas').evaluate(canvas=>{
      const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
      return pixels.some((value,index)=>index%4===0&&value<120);
    }));
    await dialog.getByRole('button',{name:'Next',exact:true}).click();
    await dialog.getByText('2 / 2',{exact:true}).waitFor();
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
    await page.locator('#app .od-actions').getByRole('button',{name:'Preview system document',exact:true}).click();
    const body=dialog.frameLocator('iframe').locator('body');
    await body.getByText('Rental equipment',{exact:true}).waitFor();
    await body.getByText('Site delivery',{exact:true}).waitFor();
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
    console.log('PASS actual two-page PDF extraction, manual review, attachment persistence and original/rendered document previews');

    const documents=await page.evaluate(()=>{
      txDepth++;
      try{
      const date=today(), source=(desc,account)=>[{desc,unit:'EA',qty:2,price:20,cat:'S',account}];
      const quotation=createQuotation({customerId:'buyer',date,kind:'EQ',lines:source('Preview quotation material','4100')});
      const order=createPurchaseOrder({supplierId:'vendor',date,lines:source('Preview purchase material','5200')});
      const invoice=createInvoice({direct:true,customerId:'buyer',date,lines:source('Preview invoiced material','4100')});
      const bill=createBill({direct:true,supplierId:'vendor',date,supplierInvNo:'PREVIEW-BILL',lines:source('Preview billed material','5200')});
      const timesheet={id:'preview-sts',no:'PREVIEW-STS',supplierId:'vendor',month:date.slice(0,7),startDate:date,endDate:date,
        type:'eq',status:'draft',rows:[{name:'Preview equipment timesheet',driverName:'Test driver',days:[8.5],overtime:[0]}]};
      (S.supplierTimesheets||=[]).push(timesheet);
      return [
        ['qt',quotation.no,'Preview quotation material'],['po',order.no,'Preview purchase material'],
        ['inv',invoice.no,'Preview invoiced material'],['bill',bill.no,'Preview billed material'],
        ['sts',timesheet.no,'Preview equipment timesheet']
      ];
      }finally{txDepth--;}
    });
    for(const [route,number,expected] of documents){
      await page.evaluate(route=>go(route),route);
      const row=page.locator('#app tr').filter({hasText:number});
      // Orders, invoices and bills open first (no buttons on list rows); the preview is in the open order.
      const opened=['po','so','inv','bill','sts','cpo','qt'].includes(route);
      if(opened)await row.first().click();
      await (opened?page.locator('#app .od-actions [data-doc-preview]'):row.locator('[data-doc-preview]')).first().click();
      await dialog.frameLocator('iframe').getByText(expected,{exact:true}).first().waitFor();
      await dialog.getByRole('button',{name:'Close',exact:true}).click();
    }
    console.log('PASS preview buttons open complete quotation, purchase order, invoice, vendor bill and timesheet documents');
    // Fixture documents in this section are used for rendering only.
    await page.reload();
    await page.waitForSelector('#clUser');

    await page.evaluate(()=>go('fleet','rental'));
    const unit=page.locator('#app tr').filter({hasText:'CR-150-01'});
    const actions=page.locator('#app .od-actions');
    const back=page.locator('#app .od-crumb button').first();
    await unit.click();
    await actions.getByRole('button',{name:'Edit',exact:true}).click();
    const fleet=page.locator('#fleetUnitForm');
    assert.equal(await fleet.locator('[name=code]').inputValue(),'CR-150-01');
    await fleet.locator('[name=category]').selectOption('Mobile crane');
    await fleet.locator('[name=hourRate]').fill('150.50');
    await fleet.getByRole('button',{name:'Save changes',exact:true}).click();
    await settled();
    let latest=(await api('data','GET',undefined,cookie)).body.data;
    assert.equal(latest.fleet[0].id,'unit-a');
    assert.equal(latest.fleet[0].hourRate,150.5);
    assert.equal(latest.fleet[0].nextService,250);
    const active=page.locator('#app tr').filter({hasText:'CR-150-02'});
    await back.click();await active.click();
    await actions.getByRole('button',{name:'Deactivate',exact:true}).click();
    await settled();
    await back.click();await unit.click();
    await actions.getByRole('button',{name:'Deactivate',exact:true}).click();
    await settled();
    latest=(await api('data','GET',undefined,cookie)).body.data;
    assert.equal(latest.fleet[0].active,false);
    assert.equal(latest.fleet[1].active,false);
    assert.equal(latest.contracts[0].units[0].unitId,'unit-b');
    await page.evaluate(()=>go('contracts','rental'));
    await page.locator('#app .record-entry').first().click();
    await page.locator('#app .od-tabs button').last().click();
    await page.locator('#ctUnitForm').waitFor();
    assert.equal(await page.locator('select[name=unitId] option[value=unit-a]').count(),0);
    await page.evaluate(()=>go('logs','timesheet'));
    assert.equal(await page.locator('select[name=unitId] option[value=unit-a]').count(),0);
    assert.equal(await page.locator('select[name=unitId] option[value=unit-b]').count(),1);
    await page.evaluate(()=>go('fleet','rental'));
    await unit.click();
    await actions.getByRole('button',{name:'Reactivate',exact:true}).click();
    await settled();
    assert.equal((await api('data','GET',undefined,cookie)).body.data.fleet[0].active,true);
    assert.deepEqual(errors,[]);
    console.log('PASS fleet edit preserves identity and service schedule, deactivate while retaining existing contract, hide from new assignments, reactivate');
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());

