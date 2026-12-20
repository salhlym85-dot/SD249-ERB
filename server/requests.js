'use strict';
const {Buffer}=require('node:buffer');
const fail=(code,message)=>{throw Object.assign(Error(message),{code})};
const clean=(v,max=500)=>typeof v==='string'?v.trim().slice(0,max):'';
const key=v=>v.toLowerCase();
function handle(service,method,b,u){
 const db=service.db,me=key(u.username),admin=u.role==='admin';
 const users=service.listUsers().filter(x=>!x.disabled);
 const managers=users.filter(x=>x.role==='admin').map(x=>key(x.username));
 db.exec('CREATE TABLE IF NOT EXISTS req_signatures (id TEXT PRIMARY KEY, owner TEXT, image TEXT, active INTEGER)');
 db.exec("CREATE TABLE IF NOT EXISTS req_forms (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT, officer TEXT, status TEXT, payload TEXT, signature TEXT)");
 db.exec("CREATE TABLE IF NOT EXISTS req_routes (kind TEXT PRIMARY KEY, officer TEXT)");
 const routes=Object.fromEntries(db.rows('SELECT * FROM req_routes').map(x=>[x.kind,x.officer]));
 const sig=()=>db.one('SELECT * FROM req_signatures WHERE owner=? AND active=1',me);
 const get=id=>db.one('SELECT * FROM req_forms WHERE id=?',id);
 const visible=r=>r&&(admin||r.owner===me||r.officer===me&&['approved','completed'].includes(r.status));
 if(method==='GET'){
  if(b.summary==='1'){
   return db.one(`SELECT count(*) AS visibleCount,coalesce(sum(CASE WHEN (status='pending' AND ?=1 AND owner!=?) OR (status='approved' AND (officer=? OR (officer='' AND ?=1))) THEN 1 ELSE 0 END),0) AS pending,
    max(json_extract(payload,'$.events[#-1].at')) AS updated FROM req_forms WHERE ?=1 OR owner=? OR (officer=? AND status IN ('approved','completed'))`,+admin,me,me,+admin,+admin,me,me);
  }
  const after=Number(b.after)||0;
  const rows=db.rows("SELECT id,owner,officer,status,payload FROM req_forms WHERE id>? AND (?=1 OR owner=? OR (officer=? AND status IN ('approved','completed'))) ORDER BY id LIMIT 201",after,+admin,me,me);
  return {me,admin,managers,routes,users:admin?users.map(x=>key(x.username)):[],signed:admin&&!!sig(),more:rows.length>200,rows:rows.slice(0,200).map(r=>({...JSON.parse(r.payload),id:r.id,owner:r.owner,officer:r.officer,status:r.status}))};
 }
 if(method!=='POST')fail(405,'Unsupported method');
 const id=Number(b.id)||0,kind=clean(b.kind,70),action=b.action;
 if(action==='preview'){
  const r=get(id);if(!visible(r)||!r.signature)fail(403,'Signed form unavailable');
  return {image:db.one('SELECT image FROM req_signatures WHERE id=?',r.signature).image};
 }
 let result;
 db.tx(()=>{
  const at=new Date().toISOString(),event={at,by:u.username,action};
  if(action==='signature'){
   if(!admin)fail(403,'Manager only');
   const image=clean(b.image,190000),bytes=Buffer.from(image.split(',')[1]||'','base64');
   if(!image.startsWith('data:image/png;base64,')||bytes.length<40||bytes.length>131072||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||bytes.subarray(12,16).toString()!=='IHDR'||bytes.readUInt32BE(16)>2048||bytes.readUInt32BE(20)>2048||image!=='data:image/png;base64,'+bytes.toString('base64'))fail(400,'Choose a valid PNG signature');
   db.exec('UPDATE req_signatures SET active=0 WHERE owner=?',me);
   db.exec('INSERT INTO req_signatures VALUES (?,?,?,1)',crypto.randomUUID(),me,image);
  }else if(action==='route'){
   if(!admin)fail(403,'Manager only');
   if(!kind||!users.some(x=>key(x.username)===b.officer))fail(400,'Select an active officer');
   db.exec('INSERT OR REPLACE INTO req_routes VALUES (?,?)',kind,b.officer);
  }else if(action==='create'){
   const officer=Object.hasOwn(routes,kind)?routes[kind]:'',detail=clean(b.detail,1200),amount=Number(b.amount||0);
   if(!kind||!detail||!Number.isFinite(amount)||amount<0||amount>1e10||kind==='Payment'&&!(amount>0))fail(400,'Check request and amount');
   if(!managers.some(m=>m!==me))fail(409,'A different active manager is required');
   if(officer&&!users.some(x=>key(x.username)===officer))fail(409,'Update the assigned officer');
   if(id){
    const parent=get(id);
    if(!visible(parent)||parent.status!=='approved'||kind!=='Payment'||JSON.parse(parent.payload).kind==='Payment')fail(403,'Invalid source request');
    if(db.one("SELECT id FROM req_forms WHERE json_extract(payload,'$.parent')=? AND status!='rejected'",id))fail(409,'Payment request already exists');
   }
   db.exec("INSERT INTO req_forms(owner,officer,status,payload) VALUES (?,?,'pending',?)",me,officer,JSON.stringify({kind,detail,amount,parent:id,events:[event]}));
   result=db.one('SELECT max(id) AS id FROM req_forms').id;
  }else{
   const r=get(id);if(!visible(r))fail(403,'No access');
   const payload=JSON.parse(r.payload);
   let status,signature=r.signature;
   if(action==='complete'){
    if(!admin&&me!==r.officer)fail(403,'Assigned officer only');
    if(r.status!=='approved')fail(409,'Not approved');
    if(db.one("SELECT id FROM req_forms WHERE json_extract(payload,'$.parent')=? AND status IN ('pending','approved')",id))fail(409,'Complete the linked payment first');
    event.reference=clean(b.reference,150);if(!event.reference)fail(400,'Provide execution reference');
    status='completed';
   }else{
    if(!admin||me===r.owner)fail(403,'Independent manager required');
    if(r.status!=='pending')fail(409,'Already decided');
    if(action==='approve'){
     signature=sig()?.id;if(!signature)fail(400,'Upload your signature first');
     status='approved';
    }else if(action==='reject'&&clean(b.reference)){status='rejected';event.reference=clean(b.reference)}
    else fail(400,'Provide rejection reason');
   }
   payload.events.push(event);
   db.exec('UPDATE req_forms SET status=?,payload=?,signature=? WHERE id=?',status,JSON.stringify(payload),signature,id);
  }
  service.audit('request_'+action,u.username,String(result||id||kind||me),'');
 });
 return {ok:true,id:result||id};
}
module.exports={handle};
