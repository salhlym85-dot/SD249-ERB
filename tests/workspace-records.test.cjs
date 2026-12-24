'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sumou-design-'));
process.env.DATA_DIR=dir;process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require('../server/server');
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const password='Local-test-Password-1234';
 const api=async(p,body,cookie)=>{const r=await fetch(url+'/api/'+p,{method:p==='data'?'PUT':'POST',headers:{'Content-Type':'application/json','X-ERP':'1',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});return {status:r.status,cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 const admin=await api('setup',{username:'admin',name:'Finance Administrator',password});assert.equal(admin.status,200);
 const seed=JSON.parse(fs.readFileSync(path.join(__dirname,'../seed/empty-company.json'),'utf8'));
 seed.customers=[{id:'demo-customer',name:'Example Contracting Co.',terms:30}];seed.suppliers=[{id:'demo-supplier',name:'Example Equipment Supplier',terms:30}];
 assert.equal((await api('data',{baseRev:0,data:seed},admin.cookie)).status,200);
 const out=process.env.UI_OUTPUT||path.join(dir,'screenshots');fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','--disable-background-networking','--disable-sync','--no-first-run','--disable-default-apps']});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
 await page.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.locator('input[name=username]').fill('admin');await page.locator('input[name=password]').fill(password);await page.locator('#submit').click();await page.waitForSelector('#clUser',{timeout:20000});
 await page.waitForSelector('.workspace-home');
 page.setDefaultTimeout(4000);
 for(const lang of ['en','ar']){
 if(lang==='ar'){
   await page.locator('#erpLanguage').click();
   await page.waitForSelector('html[dir=rtl] #nav .appname');
 }
 await page.evaluate(()=>{
  const date=today(),unitId='unit1',customerId='demo-customer',contractId='CT-00001',empId='e1';
  S.fleet=[{id:unitId,code:'U-1',category:'Truck',status:'available',active:true},{id:'u2',code:'U-2',category:'Truck',status:'available',active:true}];
  S.contracts=[{id:contractId,customerId,startDate:date,status:'active',units:[{unitId,basis:'hour',rate:100}]}];
  S.logs=[{id:'l1',contractId,unitId,date,hours:8,status:'draft'}];
  S.assets=[{id:'a1',date,name:'Truck',cost:1000,life:5,status:'active'}];
  S.employees=[{id:empId,name:'Employee',no:'EMP01',hireDate:date,status:'active'}];
  S.employeeLoans=[{id:'loan1',empId,amount:500,date,balance:500,status:'active'}];
  S.payments=[{id:'p1',no:'R001',date,amount:500,kind:'in',customerId,allocations:[]}];
  S.leads=[{id:'lead1',name:'Test',stage:'new',created:date}];
  S.employeeDocs=[{id:'doc1',empId,name:'test',date}];
  S.leaves=[{id:'lv1',empId,from:date,to:date,status:'requested'}];
  S.stockDocs=[{id:'stk1',no:'S001',type:'receipt',date,lines:[],jeId:'JE1'}];
  S.payrolls=[{id:'PAY1',period:date.slice(0,7),date,lines:[],grossTotal:100,netTotal:100}];
  S.eosSettlements=[{id:'END1',empId,employee:'demo',amount:100,status:'draft'}];
  qtCfg().contacts.push({name:'Example',phone:'123'});
  ui.crmView='list';
 });
 for(const width of [1440,360]){
  await page.setViewportSize({width,height:900});
  const result=await page.evaluate(()=>{
   const bad=[];
   for(const k of Object.keys(recordSpecs)){
    try{
     go(k);
     const root=document.getElementById('app');
     const first=root.querySelector('.record-entry');
     if(!first){bad.push(k+' no rows');continue;}
     // A tick box to select machines is allowed in the fleet list (24 Dec 2026); no other control in a row.
     if(root.querySelector('.record-entry button,.record-entry select,.record-entry input:not([data-fleet-sel])'))bad.push(k+' row controls');
     first.click();
     if(!root.querySelector('.od-sheet .od-chatter')){bad.push(k+' no sheet');continue;}
     if(document.documentElement.scrollWidth>innerWidth+2)bad.push(k+' overflow');
     if(k==='contracts'&&!root.querySelector('.record-units details'))bad.push('missing rate and return controls');
     if(k==='payroll'&&!root.querySelector('form[onsubmit*=doPayroll]'))bad.push('payroll payment missing');
     for(const t of Array.from(root.querySelectorAll('.od-tabs button')).keys())root.querySelectorAll('.od-tabs button')[t].click();
     const edit={fleet:['editFleetUnit','#fleetUnitForm'],parties:['manageParty','#party-form-cust'],emp:['editEmployee','#empForm'],logs:['editLog','#logForm'],crm:['editLead','form[onsubmit*=saveLead]'],fa:['openAssetDisposal','form[onsubmit*=submitAssetDisposal]'],hrloans:['openLoanSettlement','form[onsubmit*=saveLoanSettlement]']}[k];
     if(edit){
      const btn=root.querySelector('.od-btns button[onclick*="'+edit[0]+'"]');
      if(!btn)bad.push(k+' no edit action');
      else {btn.click();if(!root.querySelector(edit[1]))bad.push(k+' form missing');}
     }
     if(k==='fleet'){
      const code=root.querySelector('#fleetUnitForm [name=code]');
      code.value='CHANGED';code.dispatchEvent(new Event('input',{bubbles:true}));
      avBack(k);document.querySelector('#avGuard [data-g=stay]').click();
      if(!code.isConnected||code.value!=='CHANGED')bad.push('lost edit after staying');
      avBack(k);document.querySelector('#avGuard [data-g=discard]').click();
      if(S.fleet.some(r=>r.code==='CHANGED'))bad.push('discard changed data');
     }else root.querySelector('.od-crumb button').click();
     if(!root.querySelector('.record-entry'))bad.push(k+' back failed');
    }catch(e){bad.push(k+' '+e.message)}
   }
   return bad;
  });
  console.log(lang,width,result,errors.slice(0,3));
  assert.deepEqual(result,[]);assert.deepEqual(errors,[]);
 }
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
