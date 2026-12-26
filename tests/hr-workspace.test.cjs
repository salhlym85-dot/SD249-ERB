'use strict';
/* HR in the Sales and Purchase design (owner's request, 23 Dec 2026). Isolated server, synthetic data.
   Grouped menu; analytical dashboard (headcount, joiners and leavers, Saudization, by department and nationality,
   leave, alerts, quick access to every section); the employee window with Payroll, Attendance and Expense claims
   tabs; read-only user; Arabic phone 390 without sideways scroll. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),OUT=process.env.UI_OUTPUT||'';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'hr-workspace-'));process.env.NODE_ENV='test';process.env.SECURE_COOKIES='0';
const {server}=require(repo+'/server/server');const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const password='UI-test-Sumou-2026';
(async()=>{
 await new Promise(d=>server.listen(0,'127.0.0.1',d));const base='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});const errors=[];
 async function session(username,viewport={width:1440,height:1000}){const ctx=await b.newContext({baseURL:base,viewport}),p=await ctx.newPage();p.on('pageerror',e=>errors.push(username+': '+e.message));p.on('dialog',d=>d.accept());
  return {ctx,p,login:async()=>{assert.ok((await p.request.fetch('/api/login',{method:'POST',data:{username,password},headers:{'X-ERP':'1'}})).ok());await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');}};}
 const card=async(p,k)=>(await p.locator(`[data-db="${k}"]`).innerText()).replace(/\s+/g,' ');
 try{
 const A=await session('faisal'),p=A.p;
 await p.request.fetch('/api/setup',{method:'POST',data:{username:'faisal',name:'Faisal',password},headers:{'X-ERP':'1'}});
 const seed=JSON.parse(fs.readFileSync(repo+'/seed/empty-company.json','utf8'));
 seed.company={...seed.company,nameEn:'Sumou Sample Co.',nameAr:'شركة سمو',vatNo:'300000000000003',crn:'1010000000',street:'King Fahd Rd',city:'Riyadh',postal:'12345',phone:'0110000000'};
 const d0=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'}),add=n=>{const d=new Date(d0+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
 const month=d0.slice(0,7)+'-01';
 seed.employees=[
  {id:'e1',no:'EMP-1',name:'Ahmed Saleh',status:'active',hireDate:'2023-03-01',nationality:'Saudi',department:'Operations',basic:9000,housing:2250,transport:900,other:0,gosiEmpPct:9.75,gosiErPct:11.75,leaveDays:21,identityNo:'1010101010'},
  {id:'e2',no:'EMP-2',name:'Omar Ali',status:'active',hireDate:'2024-06-15',nationality:'Pakistan',department:'Rental',basic:4000,housing:1000,transport:400,other:200,gosiEmpPct:0,gosiErPct:2,leaveDays:21,iqamaExpiry:add(5),identityNo:'2100000002'},
  {id:'e3',no:'EMP-3',name:'Rahul Nair',status:'active',hireDate:'2022-01-10',nationality:'India',department:'Rental',basic:6000,housing:1500,transport:600,other:0,gosiEmpPct:0,gosiErPct:2,leaveDays:30,iqamaExpiry:add(40),identityNo:'2100000003'},
  {id:'e5',no:'EMP-5',name:'Sara Fahad',status:'active',hireDate:month,nationality:'Saudi',department:'Operations',basic:7000,housing:0,transport:0,other:0,gosiEmpPct:9.75,gosiErPct:11.75,leaveDays:21,identityNo:'1010101015'},
  {id:'e4',no:'EMP-4',name:'Khalid Fahad',status:'left',hireDate:'2021-02-01',leftDate:month,nationality:'Saudi',basic:7000,housing:0,transport:0,other:0,gosiEmpPct:9.75,gosiErPct:11.75,leaveDays:21}];
 seed.attendance=[{id:'a1',empId:'e3',date:d0,checkIn:'07:00',checkOut:'17:00',hours:10,note:'Site A'}];
 assert.equal((await p.request.fetch('/api/data',{method:'PUT',data:{baseRev:0,data:seed},headers:{'X-ERP':'1'}})).status(),200);
 assert.ok((await p.request.fetch('/api/users',{method:'POST',data:{username:'reader',name:'Reader',role:'viewer',password},headers:{'X-ERP':'1'}})).ok());
 await p.goto('/');await p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 const r=await p.evaluate(async()=>{const d0=today();
  requestLeave({empId:'e2',type:'annual',from:addDays(d0,10),to:addDays(d0,14)});
  const l=requestLeave({empId:'e3',type:'annual',from:addDays(d0,-2),to:addDays(d0,3)});l.status='approved';
  const prev=new Date(d0+'T00:00:00');prev.setMonth(prev.getMonth()-1);const per=prev.toISOString().slice(0,7);createPayroll({period:per,date:d0});
  S.employeeExpenses=[{id:'X1',date:d0,empId:'e3',description:'Fuel for site visit',category:'FUL',amount:250,vat:0,status:'submitted',receipt:{name:'receipt.png',mime:'image/png',data:btoa('\x89PNG\r\n\x1a\n0000')}}];
  save();await new Promise(r=>{const t=setInterval(()=>{if(!ERPCloud.state.pending&&!ERPCloud.state.sending){clearInterval(t);r();}},100);});
  return {per,conflict:ERPCloud.state.conflict?.error||null};});
 assert.equal(r.conflict,null);

 // Grouped menu.
 await p.evaluate(()=>go('hrdash','hr'));
 assert.equal((await p.locator('#nav .menu').innerText()).replace(/\s+/g,' ').trim(),'Dashboard 👥 Employees Leave 💰 Payroll Employee Expenses Approvals Reports');
 await p.locator('#nav .ddtop',{hasText:'Employees'}).click();
 assert.deepEqual((await p.locator('#nav .dd.is-open .acc-menu-item').allInnerTexts()).map(x=>x.replace(/\s+/g,' ').replace(/ ›$/,'').trim()),['👤 Employee Master 4','💵 Salary Management 4','📁 Employee Documents 0','🕘 Attendance 1']);
 await p.locator('#nav .dd.is-open .acc-menu-item',{hasText:'Attendance'}).click();assert.equal(await p.evaluate(()=>view),'attendance');
 await p.locator('#nav .ddtop',{hasText:'Payroll'}).click();
 assert.deepEqual((await p.locator('#nav .dd.is-open .acc-menu-item span:nth-child(2)').allInnerTexts()),['Payroll','Salary receipts','Advances & loans','GOSI settings','EOS settlements']);
 await p.locator('#nav .dd.is-open .acc-menu-item',{hasText:'EOS settlements'}).click();assert.equal(await p.evaluate(()=>view),'hreos');
 console.log('PASS grouped HR menu: Employees and Payroll dropdowns with counts');

 // Dashboard.
 await p.evaluate(()=>go('hrdash','hr'));
 assert.match(await card(p,'active'),/Active employees 4 5 on file · 1 inactive/);
 assert.match(await card(p,'joiners'),/Joiners this month 1 Sara Fahad/);
 assert.match(await card(p,'leavers'),/Leavers this month 1 Khalid Fahad/);
 assert.match(await card(p,'saudization'),/Saudization 50% 2 Saudi of 4 active \(Nitaqat indicator\)/);
 assert.match(await card(p,'leave'),/On leave today 1 1 requests waiting/);
 assert.match(await card(p,'alerts'),/Iqama & visa alerts 1/);
 const grids=(await p.locator('.db-grid').first().innerText()).replace(/\s+/g,' ');
 assert.match(grids,/Operations 2 · 100% Saudi.*Rental 2 · 0% Saudi.*Saudi 2 · 50%.*Pakistan 1 · 25%.*India 1 · 25%/);
 assert.match(await p.locator('#hr-alerts').innerText(),/Omar Ali[\s\S]*5 days/);
 const quick=['emp','sal','leave','attendance','payroll','salaryslips','hrloans','hrgosi','hreos','edocs','hrexp','apflow','hrrep'];
 for(const v of quick){await p.evaluate(()=>go('hrdash','hr'));await p.locator(`[data-hr-quick="${v}"]`).click();assert.equal(await p.evaluate(()=>view),v,'quick access '+v);}
 await p.evaluate(()=>go('hrdash','hr'));await p.locator('[data-hr-recent-leave] tbody tr').first().click();assert.equal(await p.evaluate(()=>view),'leave');
 await p.evaluate(()=>go('hrdash','hr'));
 if(OUT)await p.screenshot({path:path.join(OUT,'hr-dashboard.png'),fullPage:true});
 console.log('PASS HR dashboard: headcount, joiners, leavers, Saudization, department and nationality, alerts, 13 quick-access sections');

 // Employee window.
 await p.evaluate(()=>{go('emp','hr');avOpen('emp','e3');});await p.locator('#app .od-title h1').waitFor();
 assert.equal(await p.locator('#app .od-title h1').innerText(),'Rahul Nair · EMP-3');
 assert.match(await p.locator('#app .od-title').innerText(),/Active/);
 assert.deepEqual(await p.locator('#app .od-tabs button').allInnerTexts(),['Salary','Leave','Loans','Documents','End of service','Payroll','Attendance','Expense claims']);
 await p.locator('#app .od-tabs button',{hasText:'Payroll'}).click();assert.match(await p.locator('#app .od-tab-body').innerText(),new RegExp(r.per));
 await p.locator('#app .od-tabs button',{hasText:'Attendance'}).click();assert.match(await p.locator('#app .od-tab-body').innerText(),/07:00[\s\S]*17:00[\s\S]*Site A/);
 await p.locator('#app .od-tabs button',{hasText:'Expense claims'}).click();assert.match(await p.locator('#app .od-tab-body').innerText(),/Fuel for site visit[\s\S]*250\.00/);
 if(OUT)await p.screenshot({path:path.join(OUT,'hr-employee.png'),fullPage:true});
 console.log('PASS employee window: name and code, status, Payroll, Attendance and Expense claims tabs');

 // Read-only user: no quick actions.
 const R=await session('reader');await R.login();await R.p.evaluate(()=>go('hrdash','hr'));
 assert.equal(await R.p.locator('.db-actions button').count(),0,'read-only: no Add Employee or Generate Payroll');
 console.log('PASS read-only user sees the dashboard without quick actions');

 const M=await session('faisal',{width:390,height:800});await M.login();
 await M.p.evaluate(()=>localStorage.setItem('sumou-erp-language','ar'));await M.p.reload();await M.p.waitForFunction(()=>window.ERPCloud?.state?.lastLocal&&typeof VIEWS!=='undefined');
 for(const fn of [()=>go('hrdash','hr'),()=>{go('emp','hr');avOpen('emp','e3');}]){await M.p.evaluate(fn);await M.p.waitForTimeout(300);
  assert.ok(await M.p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no sideways scroll');}
 assert.match(await M.p.evaluate(()=>{go('hrdash','hr');return document.querySelector('#app h2').textContent;}),/لوحة الموارد البشرية/);
 if(OUT){await M.p.evaluate(()=>go('hrdash','hr'));await M.p.screenshot({path:path.join(OUT,'hr-dashboard-mobile-ar.png'),fullPage:true});}
 console.log('PASS Arabic phone 390 without sideways scroll');
 assert.deepEqual(errors,[]);
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
