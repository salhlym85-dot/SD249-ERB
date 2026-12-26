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
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--disable-background-networking','--disable-sync','--no-first-run','--disable-default-apps']});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
 await page.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.locator('input[name=username]').fill('admin');await page.locator('input[name=password]').fill(password);await page.locator('#submit').click();await page.waitForSelector('#clUser',{timeout:20000});
 const results=[],issues=[];
 for(const lang of ['en','ar']){
  if(await page.evaluate(()=>document.documentElement.lang)!==lang)await page.locator('#erpLanguage').click();
  await page.waitForFunction(l=>document.documentElement.lang===l&&typeof VIEWS!=='undefined'&&!!window.ERPCloud?.state?.user&&document.querySelector('#nav .appname')!==null,lang);
  for(const width of [1440,360]){
   await page.setViewportSize({width,height:900});
   const batch=await page.evaluate(async()=>{
    const results=[],issues=[];
    const lum=rgb=>rgb.map(x=>x/255).reduce((v,x,i)=>v+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4),0);
    function contrast(el){
     const rgb=c=>c.match(/\d+(?:\.\d+)?/g)?.map(Number)||[];
     const fg=rgb(getComputedStyle(el).color);
     if(fg.length!==3)return 10;
     for(let p=el;p;p=p.parentElement){
      const css=getComputedStyle(p),bg=rgb(css.backgroundColor);
      if(css.backgroundImage!=='none')break;
      if(bg.length===3)return (Math.max(lum(fg),lum(bg))+.05)/(Math.min(lum(fg),lum(bg))+.05);
      if(bg[3])break;
     }
     return 10;
    }
    const app=document.querySelector('#app');
    for(const route of Object.keys(VIEWS)){
     go(route);
     for(const mode of ['list','new']){
      if(mode==='new'){
       const add=app.querySelector('button[onclick^="toggleNew("],button[onclick^="togglePay("]');
       if(!add||add.disabled||!add.getClientRects().length)break;
       add.click();
      }
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const id=[document.documentElement.lang,innerWidth,route,mode].join('/');
      const issue=(type,detail)=>issues.push({id,type,detail});
      if(view!==route||!app.textContent.trim())issue('route',view);
      if(document.documentElement.scrollWidth>innerWidth+2)issue('overflow',document.documentElement.scrollWidth);
      const ids=new Set(),actions=[];
      for(const el of app.querySelectorAll('button:not(:disabled),.muted,.pill,label,th,small,summary')){
       if(!el.checkVisibility()||!el.getClientRects().length||!el.innerText.trim())continue;
       const ratio=contrast(el);
       // The owner's design file sets secondary text to #646d86 (rgb 100,109,134), about 4.4:1 on its grey page;
       // the owner kept it as sent (26 Dec 2026). Every other colour still needs 4.5:1.
       const ownerMute=getComputedStyle(el).color==='rgb(100, 109, 134)'&&ratio>=4.3;
       if(ratio<4.49&&!ownerMute)issue('contrast',getComputedStyle(el).color+' '+el.tagName+'.'+el.className+' '+ratio.toFixed(1));
      }
      for(const el of app.querySelectorAll('[id]')){
       if(ids.has(el.id))issue('duplicate',el.id);
       ids.add(el.id);
      }
      for(const el of app.querySelectorAll('button,input,textarea,select,[onclick],[onsubmit],a[href],[onchange]')){
       for(const attr of ['onclick','onchange','onsubmit']){
        const code=el.getAttribute(attr);if(!code)continue;
        if(!el[attr])issue('syntax',code.slice(0,80));
        const name=code.match(/^(?:return\s+)?([a-zA-Z_$][\w$]*)\(/)?.[1];
        if(name&&!['if','void'].includes(name)&&!eval('typeof '+name+'==="function"'))issue('handler',name);
       }
       if(!el.getClientRects().length)continue;
       const rect=el.getBoundingClientRect(),css=getComputedStyle(el);
       const label=String(el.getAttribute('aria-label')||el.getAttribute('title')||el.innerText||el.textContent||el.value||el.name||'').trim().slice(0,60);
       if(el.tagName==='BUTTON'){
        actions.push([label,el.disabled]);
        if(!label&&!el.querySelector('[alt],svg'))issue('unnamed',el.outerHTML.slice(0,90));
        if(el.scrollWidth>el.clientWidth+4&&css.overflowX==='hidden')issue('clipped',label);
       }
       if(rect.width<2&&css.opacity!=='0'&&!el.hidden)issue('zero',el.outerHTML.slice(0,90));
       if((rect.right>innerWidth+3||rect.left< -3)&&css.opacity!=='0'){
        let p=el.parentElement;
        while(p&&p!==document.body&&!['auto','scroll'].includes(getComputedStyle(p).overflowX))p=p.parentElement;
        if(!p||p===document.body)issue('outside',label);
       }
      }
      results.push({id,actions});
     }
    }
    return {results,issues};
   });
   results.push(...batch.results);issues.push(...batch.issues);
   console.log(lang,width,batch.results.length,batch.issues.length);fs.writeFileSync(path.join(out,"matrix.json"),JSON.stringify({results,issues,errors}));
  }
 }
 fs.writeFileSync(path.join(out,'matrix.json'),JSON.stringify({results,issues,errors}));
 console.log(out,results.length,results.flatMap(r=>r.actions).length,'buttons');
 assert.deepEqual(errors,[]);assert.deepEqual(issues,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
