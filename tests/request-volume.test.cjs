const assert=require('node:assert/strict');
const sql=new(require('node:sqlite').DatabaseSync)(':memory:');
const service={db:{exec:(q,...p)=>sql.prepare(q).run(...p),rows:(q,...p)=>sql.prepare(q).all(...p),one:(q,...p)=>sql.prepare(q).get(...p)},listUsers:()=>['manager','author','officer','other'].map(username=>({username,role:username==='manager'?'admin':'viewer',name:username.toUpperCase()}))};
const read=(params={},name='manager')=>require('../server/requests').handle(service,'GET',{page:'1',...params},service.listUsers().find(x=>x.username===name));
read();
const stmt=sql.prepare('INSERT INTO req_forms(owner,officer,status,payload) VALUES (?,?,?,?)');
for(let i=1;i<=1237;i++){
 const pay=i%4===0;
 stmt.run('author','officer',['completed','pending','approved','rejected'][i%4],JSON.stringify({kind:pay?'Payment':'Insurance',payment:pay?{payee:'Sunrise',date:'2026-12-11'}:null,amount:pay?4500:0,detail:i===13?'استعلام خاص':'Service request '+i,events:[{action:'create',by:'author',at:'2026-12-10T10:15:00Z'}]}));
}
assert.equal(read().total,1237);
assert.equal(read().rows.length,25);
assert.equal(read({offset:1225}).rows.length,12);
assert.equal(read({scope:'reviews'}).total,310);
assert.equal(read({q:'استعلام'}).rows[0].id,13);
assert.equal(read({q:'REQ-000013'}).total,1);
assert.equal(read({q:'PRF-2026-000004'}).total,1);
assert.equal(read({q:'Sunrise'}).total,309);
assert.equal(read({from:'2026-12-11'}).total,309);
assert.equal(read({},'other').total,0);
assert.equal(read({status:'pending'},'officer').total,0);
assert.equal(read({latest:'1'}).rows.length,1);
for(const sort of ['new','old']){
 let ids=[],cursor=0;
 for(let i=0;i<9;i++){
  const batch=read({sort,cursor,batch:'1'}).rows;
  if(!batch.length)break;
  cursor=batch.at(-1).id;ids.push(...batch.map(x=>x.id));
 }
 assert.deepEqual(ids,Array.from({length:1237},(_,i)=>sort==='old'?i+1:1237-i));
}
console.log('PASS 1237 requests, filters, roles, page limits and both export orders');
module.exports=read;

// Exercise the actual register, CSV and print renderers without production data.
async function verifyReport(){
 const fs=require('node:fs'),vm=require('node:vm');
 const source=fs.readFileSync(require.resolve('../public/js/requests.js'),'utf8');
 const elements={};
 const dialog={querySelector:key=>elements[key]??={},isConnected:true};
 let saved,printed;
 const ctx={window:{addEventListener(){},open:()=>({document:{write(html){printed=html},close(){},images:[]},focus(){},print(){},close(){}})},
  document:{addEventListener(){},documentElement:{lang:'en'},createElement:()=>({click(){}})},
  esc:String,fmt:String,auditRiyadh:String,S:{company:{nameEn:'Test'}},setInterval(){},setTimeout(){},
  URL:{createObjectURL(blob){saved=blob}},URLSearchParams,Blob,
  fetch:async url=>({ok:true,json:()=>url.includes('summary=1')?{}:read(Object.fromEntries(new URL(url,'https://test.invalid').searchParams))})};
 vm.runInNewContext(source.replace(' window.loadRequestHistory=load;', ' window.mount=(root,data)=>{dialog=root;state=data;renderList()};window.output=output;window.loadRequestHistory=load;'),ctx);
 ctx.window.mount(dialog,read());
 assert.equal((elements['#rqList'].innerHTML.match(/<tr data-status/g)||[]).length,25);
 await ctx.window.output('csv',{});
 const csv=await saved.text();
 assert.equal(csv.trim().split('\r\n').length,1238);
 assert.ok(csv.includes('استعلام خاص'));
 await ctx.window.output('print',{});
 assert.equal((printed.match(/<tr>/g)||[]).length,1238);
 console.log('PASS register, CSV and print HTML include all authorized results');
}
verifyReport().catch(err=>{console.error(err);process.exitCode=1});
