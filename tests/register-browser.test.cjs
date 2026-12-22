'use strict';
require('../tools/local-only.cjs');
const errors=[];
const fs=require('fs'),path=require('path'),data=require('../seed/empty-company.json'),folder=fs.mkdtempSync(path.join(require('os').tmpdir(),'sumou-registers-'))+path.sep;
const party={id:'s',name:'Atlas Equipment • Demo',city:'Al Khobar',terms:30},line={id:'L',desc:'Excavator rental with operator',unit:'Hour',account:'4000',price:350,qty:120,net:42000,vat:6300,cat:'S'},doc={date:'2026-12-15',due:'2027-01-14',net:42000,vat:6300,total:48300,lines:[line],paid:0,payments:[]};
Object.assign(data.company,{nameEn:'Demo Company',nameAr:'شركة تجريبية',vatNo:'300000000000003',crn:'1234567890',street:'Demo',city:'Khobar'});
Object.assign(data,{poReceipts:[{id:'g',poId:'p',date:doc.date,lines:[{poLineId:'L',qty:120}]}],audit:[{ref:'PO-0001',at:'2026-12-15 10:00',by:'Demo',action:'Purchase order',detail:'Approved'}],customers:[party],suppliers:[party],bills:[{...doc,id:'b',no:'BILL-0001',supplierId:'s',supplierInvNo:'AT-2540',poId:'p'}],purchaseOrders:[{...doc,id:'p',no:'PO-0001',supplierId:'s',status:'approved',kind:'material',lines:[{...line,billedQty:120}]}],invoices:[{...doc,id:'i',no:'INV-0001',customerId:'s',jeId:'JE-0001',paidRet:0,paidTrade:0,ret:0}],journal:[{id:'JE-0001',date:doc.date,source:'INV',memo:'Invoice INV-0001',lines:[{account:'1200',debit:48300},{account:'4000',credit:42000},{account:'2100',credit:6300}]}]});
(async()=>{const b=await require('playwright').chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});try{
const c=await b.newContext({offline:true,viewport:{width:1440,height:980}}),p=await c.newPage();p.setDefaultTimeout(3500);p.on('pageerror',e=>errors.push(e.message));
await p.route('**/*',r=>{let u=new URL(r.request().url());if(u.hostname!=='localhost')return r.abort();let key=u.pathname.slice(5);if(u.pathname.startsWith('/api/'))return r.fulfill({json:({status:{cloud:true},me:{user:{name:'Demo',username:'demo',role:'admin'}},data:{data,rev:1}})[key]||{}});const file=path.resolve(__dirname,'../public','.'+(u.pathname==='/'?'/index.html':u.pathname));return file.startsWith(path.resolve(__dirname,'../public')+path.sep)&&fs.existsSync(file)?r.fulfill({path:file}):r.abort()});
await p.goto('http://localhost/');await p.waitForFunction(()=>window.ERPCloud?.state.rev>0);
for(let [k,id] of [['inv','i'],['bill','b'],['je','JE-0001'],['po','p']]){
if(k==='bill')await p.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=680;canvas.height=680;const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,680,680);ctx.fillStyle='#173850';ctx.font='bold 30px Arial';ctx.fillText('Atlas Equipment  /  DEMO',42,72);ctx.font='22px Arial';['Vendor invoice  AT-2540','15 December 2026','Excavator rental with operator','120 hours × SAR 350.00','Subtotal                         42,000.00','VAT                                 6,300.00','Total SAR                      48,300.00'].forEach((v,i)=>ctx.fillText(v,42,145+i*55));const data=canvas.toDataURL().split(',')[1];S.billAttachments=[{id:'a',name:'AT-2540-demo.png',data,size:atob(data).length,mime:'image/png',billId:'b',uploadedOn:'2026-12-15'}]});
await p.evaluate(([k,id])=>regOpen(k,id),[k,id]);await p.locator('#app .od-title h1').waitFor();if(k==='bill'){await p.waitForFunction(()=>document.querySelector('#app .av-vendor-doc img')?.naturalWidth>0)}
await p.waitForTimeout(150);await p.screenshot({path:folder+k+'-detail.png'});console.log(k,(await p.locator('#app .od-sheet').innerText()).replace(/\s+/g,' ').slice(0,125));
if(k==='inv'){await p.locator('#app .od-tabs button').nth(1).click();await p.locator('#app [data-av-tab="journal"]').waitFor();await p.locator('#app .od-tabs button').first().click()}
}
// Links between documents open the same views: bill to its PO and back.
await p.evaluate(()=>regOpen('bill','b'));await p.locator('#app .av-related .reg-link',{hasText:'PO-0001'}).click();
await p.locator('#app .od-title h1',{hasText:'PO-0001'}).waitFor();
await p.evaluate(()=>regOpen('bill','b'));await p.locator('#app .od-title h1',{hasText:'BILL-0001'}).waitFor();
await p.evaluate(()=>regOpen('po','p'));await p.locator('#app .od-title h1',{hasText:'PO-0001'}).waitFor();
await p.setViewportSize({width:390,height:844});await p.screenshot({path:folder+'po-mobile.png',fullPage:true});if(await p.evaluate(()=>document.documentElement.scrollWidth>390))throw Error('Mobile overflow');
await p.setViewportSize({width:1440,height:980});
await p.evaluate(()=>{
 S.employees=[{id:'e',name:'Demo team',status:'active'}];
 S.employeeExpenses=[{id:'E1',empId:'e',status:'submitted',description:'Transport to site',date:'2026-12-15',category:'travel',amount:100,vat:15,reference:'R1'}];
 go('hrexp','hr');
});
await p.locator('tr[data-exp="E1"]').click();
await p.getByText('115.00 SAR',{exact:true}).first().waitFor();
await p.locator('.od-crumb button.ghost').first().click();
await p.evaluate(()=>exGo('report'));
await p.locator('.ex-filter select[name=by]').selectOption('emp');
await p.getByText('Share',{exact:true}).first().waitFor();
console.log('PASS expense detail and report');
await p.evaluate(()=>exGo('cats'));
await p.locator('#expenseAccounts select[name=FUL]').selectOption('5000');
await p.screenshot({path:folder+'expense-accounts.png',fullPage:true});
await p.locator('#expenseAccounts button[type=submit]').click();
await p.waitForFunction(()=>S.settings.expenseAccounts?.FUL==='5000');
await p.evaluate(()=>exGo('mine'));
await p.locator('#claimUpload').setInputFiles({name:'demo.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4')});
await p.waitForFunction(()=>S.employeeExpenses.at(-1)?.status==='draft'&&document.querySelector('#app .ex-receipt')?.textContent.includes('demo.pdf'));
await p.screenshot({path:folder+'expense-entry.png',fullPage:true});
console.log('PASS expense accounts and upload',folder);
if(errors.length)throw Error(errors.join(', '));
console.log('PASS document tabs, vendor attachment and mobile width');
}finally{await b.close()}})().catch(e=>{console.log(e.message.slice(0,270));process.exitCode=1})
