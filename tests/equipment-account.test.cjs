'use strict';
/* One sales account for equipment and one for materials, chosen in Sales & purchase controls (owner, 2 Jan 2027). */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'eq-account-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2027';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 try{
 const p=await(await b.newContext({baseURL:base})).newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 seed.customers=[{id:'c1',name:'Gulf Cranes',terms:30}];
 // Stock is kept here, so the material check is about the account and not about a missing vendor bill.
 seed.invSettings={costing:'wac',defaultWh:'wh-main',allowNegative:true,expiryDays:30,nonStock:false};
 seed.items=[{id:'e1',code:'SA-EQ-00101',name:'Crane',type:'rental',unit:'Hour',price:100,cat:'S',incomeAccount:'4000'},{id:'m1',code:'SA-MT-00101',name:'Plate',type:'material',unit:'EA',price:10,cat:'S',salesAccount:'4100',inventoryAccount:'1417',expenseAccount:'5000'}];
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const plan=(order,direct)=>p.evaluate(([order,direct])=>{
  const so={id:'so-t',no:'SO-T',customerId:'c1',date:today(),status:'confirmed',kind:order.kind,lines:order.lines.map((l,i)=>({id:'l'+i,cat:'S',qty:1,price:10,unit:'EA',invoicedQty:0,...l}))};
  S.salesOrders=[so];
  try{return planInvoice(direct?{direct:true,customerId:'c1',date:today(),lines:so.lines}:{soId:'so-t',date:today()}).c.rows.map(l=>l.account);}catch(e){return e.message;}finally{S.salesOrders=[];}},[order,direct]);
 const today0=await p.evaluate(()=>today());
 const rental={kind:'service',lines:[{desc:'Crane',itemId:'e1',unit:'HR',account:'4000',unitId:'u1',mobDate:today0},{desc:'MOB / DEMOB - Crane',account:'4020',unit:'LUMP'},{desc:'Operator hours',account:'4030',unit:'HR'}]};
 const material={kind:'materials',lines:[{desc:'Plate',itemId:'m1',account:'4100'}]};
 assert.deepEqual(await plan(rental),['4000','4020','4030'],'nothing chosen: accounts stay as before');
 // Chosen through the controls form, and kept after saving.
 await p.evaluate(()=>go('g1ctl'));
 if(!await p.locator('select[name=equipmentAccount]').count())await p.evaluate(()=>{for(const v of Object.keys(VIEWS)){if(String(VIEWS[v]).includes('g1SaveCfg')){go(v);break;}}});
 await p.locator('select[name=equipmentAccount]').selectOption('4010');
 await p.locator('select[name=materialAccount]').selectOption('4000');
 await p.locator('form[onsubmit="return g1SaveCfg(event)"] button:not([type=button])').last().click();await p.waitForTimeout(500);
 await p.waitForFunction(()=>!ERPCloud.state.pending&&!ERPCloud.state.sending);
 assert.equal(await p.evaluate(()=>ERPCloud.state.conflict?.error||null),null);
 assert.deepEqual(await p.evaluate(()=>[g1Cfg().equipmentAccount,g1Cfg().materialAccount]),['4010','4000']);
 assert.deepEqual(await plan(rental),['4010','4010','4010'],'machine, mobilisation and operator lines');
 assert.deepEqual(await plan(material),['4000'],'material product');
 assert.deepEqual(await plan({kind:'materials',lines:[...material.lines,{desc:'Transportation charges',account:'4100',unit:'LUMP'},{desc:'Crane',itemId:'e1',account:'4000'}]}),['4000','4000','4010'],'transport is material, the crane is equipment');
 assert.deepEqual(await plan({kind:'materials',lines:[{desc:'Crane',itemId:'e1',account:'4000'},{desc:'Consulting',account:'4100'},{desc:'Plate',itemId:'m1',account:'4100'}]},true),['4010','4100','4000'],'direct invoice: a typed line keeps its account');
 await p.evaluate(()=>{S.coa.find(a=>a.code==='4010').active=false;});
 assert.match(await plan(rental),/not available/);
 console.log('PASS one sales account for equipment and one for materials');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
