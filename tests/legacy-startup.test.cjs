'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../public');
const nodes=new Map();
const node=()=>({innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){},toggle(){}},appendChild(){},querySelector(){return node()},querySelectorAll(){return []}});
const document={getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)},querySelector(s){return this.getElementById(s.replace(/^#/,''))},querySelectorAll(){return []},addEventListener(){},body:node(),head:node(),createElement:node};
const sandbox={console,document,location:{protocol:'https:'},setInterval(){},setTimeout(){},clearTimeout(){},localStorage:{getItem(){return null},setItem(){}},TextEncoder,TextDecoder,btoa,atob,URL,Blob,Map,Set,Date,Intl,crypto:globalThis.crypto};
sandbox.window=sandbox;vm.createContext(sandbox);
const run=src=>vm.runInContext(src,sandbox);
for(const [,file] of fs.readFileSync(path.join(root,'index.html'),'utf8').matchAll(/<script src="([^"]+)"><\/script>/g)){
 if(/(?:30-boot|ui-enhancements)\.js$/.test(file))continue;
 vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),sandbox,{filename:file});
}
run('S=blank(); S.coa=S.coa.filter(a=>["1000","1100","1200","1210","1300","1500","1510","2000","2100","2200","3000","3100","4000","4010","4020","4030","5000","5010","5020","5030","5040","5050","5090","5100","2300","2310","5025"].includes(a.code)); S.controlsVersion=4; ensureInventory();hr43Init(); ERPCloud.active=true; ERPCloud.state.user={role:"admin",username:"test"};');
const before=run('JSON.stringify({coa:S.coa,journals:S.journals,journal:S.journal})');
const html=run('vFinanceOps()');
assert.match(html,/Finance Operations/);
console.log('PASS legacy reduced chart of accounts: finance operations renders');
assert.match(run('vDash()'),/Finance & Accounting Dashboard/);
assert.match(run('finCashForecast()'),/Cash-flow forecast/);
assert.equal(run('JSON.stringify({coa:S.coa,journals:S.journals,journal:S.journal})'),before);
console.log('PASS financial screens do not change the chart, journals or posted entries');
run('view="financeops";render()');
assert.match(nodes.get('app').innerHTML,/Finance Operations/);
assert.doesNotMatch(nodes.get('app').innerHTML,/Journal account configuration/);
run('view="jrn";render()');assert.match(nodes.get('app').innerHTML,/Journal account configuration/);
console.log('PASS authenticated startup renders and identifies missing journal mappings');
const failures=run('Object.entries(VIEWS).flatMap(([route,fn])=>{try{fn();return []}catch(e){return [{route,error:e.message}]}})');
assert.equal(failures.length,0,JSON.stringify(failures));
console.log('PASS all '+run('Object.keys(VIEWS).length')+' screen functions render with reduced chart');
assert.equal(run('balOf({},"missing")'),0);
assert.throws(()=>run('balOf({missing:{d:5,c:0}},"missing")'),/account/i);
console.log('PASS no movement for absent account is zero; orphan posted balance is not silently assigned');

async function checkCloudStart(){
  // Test the actual cloud startup pipeline with an existing legacy database.
  const source=JSON.parse(run('JSON.stringify(S)'));
  const member={username:'test',name:'Test Administrator',role:'admin'};
  const errors=[];
  sandbox.console={...console,error(e){errors.push(String(e));}};
  sandbox.addEventListener=()=>{};
  let saved=structuredClone(source),revision=4;
  sandbox.fetch=async(url,opt)=>{
    if(url==='api/status')return new Response(JSON.stringify({cloud:true,needsSetup:false,freeHosting:true}));
    if(url==='api/me')return new Response(JSON.stringify({user:member}));
    if(url==='api/data'&&(!opt.method||opt.method==='GET'))return new Response(JSON.stringify({data:saved,rev:revision}));
    if(url==='api/data'&&opt.method==='PATCH'){
      const p=JSON.parse(opt.body);
      assert.equal(p.baseRev,revision);
      Object.assign(saved,p.changes);
      for(const k of p.remove)delete saved[k];
      return new Response(JSON.stringify({rev:++revision}));
    }
    throw Error('Unexpected API call '+url);
  };
  run('view="financeops"');
  await run('ERPCloud.start(()=>{throw Error("Local fallback must not run")} )');
  assert.deepEqual(errors,[]);
  assert.match(nodes.get('app').innerHTML,/Finance Operations/);
  assert.doesNotMatch(nodes.get('app').innerHTML,/Journal account configuration/);
run('view="jrn";render()');assert.match(nodes.get('app').innerHTML,/Journal account configuration/);
  assert.equal(run('ERPCloud.state.user.username'),'test');
  assert.equal(run('JSON.stringify({coa:S.coa,journals:S.journals,journal:S.journal})'),before);
  console.log('PASS actual cloud startup pipeline loads existing legacy data and retains ledger records');
}
checkCloudStart().catch(e=>{console.error(e);process.exitCode=1});
