'use strict';
const {Buffer}=require('node:buffer');
const fail=(code,message)=>{throw Object.assign(Error(message),{code})};
const clean=(v,max=500)=>typeof v==='string'?v.trim().slice(0,max):'';
const key=v=>v.toLowerCase();
function paymentEvidence(data,payload,event,voucher){
 const payment=payload.payment;
 const eq=(a,b)=>Math.round(a*100)===Math.round(b*100);
 if(event.account!==payment.account||event.date<payment.date||!voucher)fail(409,'Use the approved account, execution date and posted voucher number');
 const byNumber=data?.payments?.find(p=>p.no===voucher&&p.kind==='out');
 voucher=byNumber?.jeId||voucher;
 const je=data?.journal?.find(j=>j.id===voucher);
 const rows=je?.lines||[];
 if(je?.source!=='PAY'||je.date!==event.date||je.reversedBy||!eq(rows.reduce((n,l)=>n+(l.credit||0),0),payload.amount)||
 !rows.some(l=>l.account===event.account&&eq(l.credit,payload.amount)))fail(409,'No matching posted payment voucher');
 const p=data.payments?.find(p=>p.jeId===voucher&&p.kind==='out');
 const x=data.employeeExpenses?.find(x=>x.paymentJeId===voucher&&x.paid&&x.status==='posted');
 const norm=v=>String(v||'').trim().toLowerCase();
 if(p){
  const supplier=data.suppliers?.find(s=>s.id===p.partnerId);
  if(!supplier||![supplier.name,supplier.nameAr].some(n=>norm(n)===norm(payment.payee))||
   p.date!==event.date||p.account!==event.account||!eq(p.amount,payload.amount)||
   payment.bill&&!p.allocations?.some(a=>eq(a.amount,payload.amount)&&data.bills?.some(b=>b.id===a.docId&&b.supplierId===p.partnerId&&[b.no,b.ref,b.vendorNo,b.supplierInvNo].includes(payment.bill))))fail(409,'Check supplier, amount and bill allocation');
 }else if(!x||norm(data.employees?.find(e=>e.id===x.empId)?.name)!==norm(payment.payee)||!eq(x.amount+x.vat,payload.amount)||x.paidDate!==event.date||x.paymentAccount!==event.account||payment.bill&&![x.id,x.reference].includes(payment.bill)){
  fail(409,'Match a supplier payment or posted employee reimbursement');
 }
 return voucher;
}
function protectVouchers(db,before,next){
 if(!before||!db.one("SELECT name FROM sqlite_master WHERE type='table' AND name='req_config'"))return;
 db.exec('CREATE TABLE IF NOT EXISTS req_settlements (voucher TEXT PRIMARY KEY, request_id INTEGER UNIQUE)');
 if(db.one("SELECT value FROM req_config WHERE name='checker'")?.value){
  const payouts=d=>[...(d.payments||[]).filter(p=>p.kind==='out'),...(d.employeeExpenses||[]).filter(x=>x.paid&&x.paymentJeId).map(x=>({id:x.id,jeId:x.paymentJeId,date:x.paidDate,account:x.paymentAccount,requestNo:x.requestNo}))];
  const existing=new Map(payouts(before).map(p=>[p.jeId,p]));
  const seen=new Set();
  for(const p of payouts(next)){
   const old=existing.get(p.jeId);
   if(old&&!old.requestNo&&!p.requestNo&&JSON.stringify(old)===JSON.stringify(p))continue;
   const num=String(p.requestNo||'').trim().toUpperCase();
   if(!num||seen.has(num))fail(409,'A unique approved payment request number is required');
   seen.add(num);
   if(old&&old.requestNo!==p.requestNo)fail(409,'Cannot reassign a posted voucher');
   if(old&&JSON.stringify(old)===JSON.stringify(p))continue;
   const row=db.one('SELECT id,status,payload FROM req_forms WHERE id=?',Number(num.split('-').pop())||0);
   const payload=row&&JSON.parse(row.payload);
   if(!payload?.payment||num!=='PRF-'+payload.payment.date.slice(0,4)+'-'+String(row.id).padStart(6,'0')||!['approved','completed'].includes(row.status)||!payload.firstSignature)fail(409,'Request must pass checking and both approvals before posting');
   if(!old&&row.status==='completed')fail(409,'Request already settled');
   paymentEvidence(next,payload,p,p.jeId);
  }
 }
 const keys=new Set(db.rows('SELECT voucher FROM req_settlements').map(r=>r.voucher));
 if(!keys.size)return;
 function snapshot(d){
  const values=new Map();
  for(const j of d.journal||[])if(keys.has(j.id))values.set(j.id,[j]);
  for(const p of d.payments||[])if(keys.has(p.jeId))values.get(p.jeId)?.push([p.id,p.no,p.amount,p.account,p.partnerId,p.date,p.kind,p.allocations]);
  for(const x of d.employeeExpenses||[])if(keys.has(x.paymentJeId))values.get(x.paymentJeId)?.push([x.id,x.paid,x.paidDate,x.paymentAccount,x.empId,x.amount,x.vat]);
  return values;
 }
 const old=snapshot(before),current=snapshot(next);
 for(const id of keys)if(!current.has(id)||JSON.stringify(old.get(id))!==JSON.stringify(current.get(id)))fail(409,'Payment voucher linked to a completed request: '+id);
}
function handle(service,method,b,u,readLedger){
 const db=service.db,me=key(u.username),admin=u.role==='admin';
 const users=service.listUsers().filter(x=>!x.disabled);
 const managers=users.filter(x=>x.role==='admin').map(x=>key(x.username));
 db.exec('CREATE TABLE IF NOT EXISTS req_signatures (id TEXT PRIMARY KEY, owner TEXT, image TEXT, active INTEGER)');
 db.exec("CREATE TABLE IF NOT EXISTS req_forms (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT, officer TEXT, status TEXT, payload TEXT, signature TEXT)");
 db.exec("CREATE TABLE IF NOT EXISTS req_routes (kind TEXT PRIMARY KEY, officer TEXT)");
 db.exec('CREATE TABLE IF NOT EXISTS req_settlements (voucher TEXT PRIMARY KEY, request_id INTEGER UNIQUE)');
 const routes=Object.fromEntries(db.rows('SELECT * FROM req_routes').map(x=>[x.kind,x.officer]));
 const sig=()=>db.one('SELECT * FROM req_signatures WHERE owner=? AND active=1',me);
 const get=id=>db.one('SELECT * FROM req_forms WHERE id=?',id);
 db.exec('CREATE TABLE IF NOT EXISTS req_config (name TEXT PRIMARY KEY,value TEXT)');
 db.exec('CREATE TABLE IF NOT EXISTS req_files (id INTEGER PRIMARY KEY,content TEXT NOT NULL)');
 const checker=db.one("SELECT value FROM req_config WHERE name='checker'")?.value||'';
 const access="(?=1 OR owner=? OR (officer=? AND status IN ('approved','completed')) OR (status='checking' AND json_extract(payload,'$.checker')=?))";
 const args=[+admin,me,me,me];
 const visible=r=>r&&(admin||r.owner===me||r.officer===me&&['approved','completed'].includes(r.status)||r.status==='checking'&&JSON.parse(r.payload).checker===me);
 if(method==='GET'){
  if(b.summary==='1'){
   return db.one(`SELECT count(*) AS visibleCount,coalesce(sum(CASE WHEN
    (status IN ('pending','second') AND ?=1 AND owner!=? AND coalesce(json_extract(payload,'$.first'),'')!=? AND (json_extract(payload,'$.kind')!='Payment' OR officer!=?))
    OR (status='checking' AND json_extract(payload,'$.checker')=?)
    OR (status='approved' AND officer=?) THEN 1 ELSE 0 END),0) AS pending,
    max(json_extract(payload,'$.events[#-1].at')) AS updated FROM req_forms WHERE ${access}`,+admin,me,me,me,me,me,...args);
  }
  let page;
  if(b.page==='1'){
   const kind="json_extract(payload,'$.kind')";
   const date="coalesce(json_extract(payload,'$.payment.date'),date(json_extract(payload,'$.events[0].at'),'+3 hours'))";
   const review="((status IN ('pending','second') AND ?=1 AND owner!=? AND coalesce(json_extract(payload,'$.first'),'')!=? AND ("+kind+"!='Payment' OR officer!=?)) OR (status='checking' AND json_extract(payload,'$.checker')=?))";
   const scopes={
    all:['1'],mine:['owner=?',me],payment:[kind+"='Payment'"],service:[kind+"!='Payment'"],
    reviews:[review,+admin,me,me,me,me],tasks:['('+review+" OR (status='approved' AND officer=?))",+admin,me,me,me,me,me],
    ready:[kind+"='Payment' AND status='approved'"],done:["status='completed'"]
   };
   const where=[access],params=[...args];
   const add=(sql,...values)=>{where.push(sql);params.push(...values)};
   for(const field of ['owner','officer','status'])if(b[field])add(field+'=?',b[field]);
   if(b.from)add(date+'>=?',b.from);
   if(b.to)add(date+'<=?',b.to);
   if(b.q?.trim()){
    const query=b.q.trim().slice(0,150);
    const fields=["CASE WHEN "+kind+"='Payment' THEN 'PRF-'||substr("+date+",1,4)||'-' ELSE 'REQ-' END||printf('%06d',id)",'owner','officer',kind,...['detail','officerName','payment.payee','payment.bill'].map(f=>"json_extract(payload,'$."+f+"')")];
    add('('+fields.map(f=>'instr(lower('+f+'),lower(?))>0').join(' OR ')+')',...fields.map(()=>query));
   }
   const batch=b.batch==='1',old=b.sort==='old';
   if(batch&&Number(b.cursor)>0)add(old?'id>?':'id<?',+b.cursor);
   const scope=Object.hasOwn(scopes,b.scope)?b.scope:'all';
   const counts=batch||b.latest?{}:db.one('SELECT '+Object.entries(scopes).map(([k,[sql]])=>'count(CASE WHEN '+sql+' THEN 1 END) AS "'+k+'"').join(',')+' FROM req_forms WHERE '+where.join(' AND '),...Object.values(scopes).flatMap(x=>x.slice(1)),...params);
   add(...scopes[scope]);
   const limit=b.latest?1:batch?200:[25,50,100].includes(+b.size)?+b.size:25;
   const total=counts[scope]||0;
   const offset=Math.min(Math.max(0,Math.floor(Number(b.offset)||0)),Math.max(0,Math.floor((total-1)/limit)*limit));
   const order=b.latest?"json_extract(payload,'$.events[#-1].at') DESC,id DESC":old?'id ASC':'id DESC';
   const rows=db.rows('SELECT id,owner,officer,status,payload FROM req_forms WHERE '+where.join(' AND ')+' ORDER BY '+order+' LIMIT ? OFFSET ?',...params,limit,offset);
   page={rows,counts,total,offset,limit};
  }
  const after=Number(b.after)||0;
  const rows=page?.rows||db.rows('SELECT id,owner,officer,status,payload FROM req_forms WHERE id>? AND '+access+' ORDER BY id LIMIT 201',after,...args);
  return {...page,me,admin,managers,routes,checker:admin?checker:'',users:users.map(x=>key(x.username)),names:Object.fromEntries(users.map(x=>[key(x.username),x.name||x.username])),signed:admin&&!!sig(),more:rows.length>200,rows:rows.slice(0,200).map(r=>({...JSON.parse(r.payload),id:r.id,owner:r.owner,officer:r.officer,status:r.status}))};
 }
 if(method!=='POST')fail(405,'Unsupported method');
 const id=Number(b.id)||0,kind=clean(b.kind,70),action=b.action;
 const officerDetails=username=>{
  const person=users.find(x=>key(x.username)===username);
  if(!person)fail(400,'Select an active officer');
  return {officerName:person.name||person.username,officerIdentity:db.one('SELECT number FROM disc_identity WHERE username=?',username)?.number||''};
 };
 if(action==='officerDetails')return officerDetails(b.officer);
 if(action==='attachment'){
  if(!visible(get(id)))fail(403,'No access');
  const file=db.one('SELECT content FROM req_files WHERE id=?',id);
  if(!file)fail(404,'Attachment unavailable');
  return file;
 }
 if(action==='preview'){
  const r=get(id);if(!visible(r)||!r.signature)fail(403,'Signed form unavailable');
  const image=id=>db.one('SELECT image FROM req_signatures WHERE id=?',id)?.image;
  const p=JSON.parse(r.payload);
  return {image:image(r.signature),firstImage:p.firstSignature?image(p.firstSignature):null};
 }
 let result;
 db.tx(()=>{
  const at=new Date().toISOString(),event={at,by:u.username,action};
  if(action==='checker'){
   if(!admin)fail(403,'Manager only');
   if(!users.some(x=>key(x.username)===b.officer&&x.role!=='admin'))fail(400,'Choose a non-manager checker');
   db.exec("INSERT OR REPLACE INTO req_config VALUES ('checker',?)",b.officer);
   result=b.officer;
  }else if(action==='signature'){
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
   const officer=key(clean(b.officer,40))||(Object.hasOwn(routes,kind)?routes[kind]:''),detail=clean(b.detail,1200);
   let amount=Number(b.amount||0);
   if(!kind||!detail||!Number.isFinite(amount)||amount<0||amount>1e10||kind==='Payment'&&!(amount>0))fail(400,'Check request and amount');
   if(!managers.some(m=>m!==me))fail(409,'A different active manager is required');
   if(!officer||!users.some(x=>key(x.username)===officer))fail(409,'Update the assigned officer');
   const pay=kind==='Payment',extra=kind==='Payment'?{}:officerDetails(officer);
   if(pay){
    if(!checker||!users.some(x=>key(x.username)===checker&&x.role!=='admin'))fail(409,'Manager must assign a payment checker');
    if(checker===me||checker===officer||managers.filter(m=>m!==me&&m!==officer).length<2)fail(409,'Use an independent checker and two managers other than the requester and payment officer');
    const net=Math.round(Number(b.net)*100),vat=b.vat===15?Math.round(net*.15):0;
    if(!Number.isSafeInteger(net)||net<=0||![0,15].includes(b.vat)||net+vat!==Math.round(amount*100))fail(400,'Invalid payment total');
    const payment={net:net/100,vat:vat/100,rate:b.vat};
    amount=(net+vat)/100;
    for(const k of ['payee','payeeType','method','account','requiredBy','priority','bill','iban','date'])payment[k]=clean(b[k],150);
    if(!payment.payee||!payment.account||!payment.method||!payment.date||!payment.requiredBy||payment.requiredBy<payment.date||payment.method==='Transfer'&&!payment.iban)fail(400,'Check payment information');
    if(!['Transfer','Cheque','Cash'].includes(payment.method))fail(400,'Select payment method');
    if(b.attachment){
     const [prefix,data]=String(b.attachment).split(',');
     const type=new Map([['data:application/pdf;base64','255044462d'],['data:image/png;base64','89504e470d0a1a0a'],['data:image/jpeg;base64','ffd8ff']]).get(prefix);
     const raw=Buffer.from(data||'','base64');
     if(!type||raw.length>1048576||!raw.subarray(0,8).toString('hex').startsWith(type)||prefix+','+raw.toString('base64')!==b.attachment)fail(400,'Invalid attachment');
     extra.extension=type==='255044462d'?'pdf':type==='ffd8ff'?'jpg':'png';
    }
    Object.assign(extra,{payment,checker});
   }
   if(id){
    const parent=get(id);
    if(!visible(parent)||parent.officer!==me||parent.status!=='approved'||kind!=='Payment'||JSON.parse(parent.payload).kind==='Payment')fail(403,'Invalid source request');
    if(db.one("SELECT id FROM req_forms WHERE json_extract(payload,'$.parent')=? AND status!='rejected'",id))fail(409,'Payment request already exists');
   }
   db.exec("INSERT INTO req_forms(owner,officer,status,payload) VALUES (?,?,?,?)",me,officer,pay?'checking':'pending',JSON.stringify({...extra,kind,detail,amount,parent:id,events:[event]}));
   result=db.one('SELECT max(id) AS id FROM req_forms').id;
   if(extra.extension)db.exec('INSERT INTO req_files VALUES (?,?)',result,b.attachment);
  }else{
   const r=get(id);if(!visible(r))fail(403,'No access');
   const payload=JSON.parse(r.payload);
   let status=r.status,signature=r.signature;
   const pay=payload.kind==='Payment';
   if(action==='assign'){
    if(!admin||r.officer||status!=='approved'||!users.some(x=>key(x.username)===b.officer))fail(403,'Cannot assign');
    db.exec('UPDATE req_forms SET officer=? WHERE id=?',b.officer,id);
    if(!pay)Object.assign(payload,officerDetails(b.officer));
    event.reference=b.officer;
   }else if(action==='remind'||action==='note'){
    if(status!=='approved'||!r.officer||(action==='note'?me!==r.officer:me!==r.owner&&!admin))fail(403,'Not permitted');
    event.reference=clean(b.reference);
    if(action==='note'&&!event.reference)fail(400,'Enter a note');
   }else if(action==='cancel'){
    if(me!==r.owner)fail(403,'Requester only');
    if(!['checking','pending','second'].includes(status))fail(409,'Already decided');
    event.reference=clean(b.reference);status='cancelled';
   }else if(action==='complete'){
    if(me!==r.officer)fail(403,'Assigned officer only');
    if(status!=='approved')fail(409,'Not approved');
    if(db.one("SELECT id FROM req_forms WHERE json_extract(payload,'$.parent')=? AND status NOT IN ('completed','rejected')",id))fail(409,'Complete the linked payment first');
    event.reference=clean(b.reference,150);if(!event.reference)fail(400,'Provide execution reference');
    if(pay){
     if(!signature)fail(409,'Manager approval required');
     event.date=clean(b.date,10);event.account=clean(b.account,150);
     event.voucher=clean(b.voucher,150);
     const ledger=readLedger();
     const ledgerId=paymentEvidence(ledger,payload,event,event.voucher);
     const source=ledger.payments?.find(p=>p.jeId===ledgerId)||ledger.employeeExpenses?.find(x=>x.paymentJeId===ledgerId);
     if(source?.requestNo?.trim().toUpperCase()!=='PRF-'+payload.payment.date.slice(0,4)+'-'+String(id).padStart(6,'0'))fail(409,'Voucher belongs to a different request');
     if(db.one("SELECT request_id FROM req_settlements WHERE voucher=?",ledgerId))fail(409,'Voucher already used');
     db.exec('INSERT INTO req_settlements VALUES (?,?)',ledgerId,id);
     payload.voucher=event.voucher;
     if(!event.date||!event.account)fail(400,'Payment date and account required');
    }
    status='completed';
   }else{
    const checking=status==='checking';
    if(checking?me!==payload.checker:!admin||me===r.owner||payload.first===me||pay&&me===r.officer)fail(403,'Independent reviewer required');
    if(!['checking','pending','second'].includes(status))fail(409,'Already decided');
    if(action==='reject'&&clean(b.reference)){status='rejected';event.reference=clean(b.reference)}
    else if(checking&&action==='check'){event.reference=clean(b.reference);status='pending'}
    else if(!checking&&action==='approve'){
     const stamp=sig()?.id;if(!stamp)fail(400,'Upload your signature first');
     if(pay&&!payload.events.some(e=>e.action==='check'))fail(409,'Payment requires checking');
     if(pay&&status==='pending'){payload.first=me;payload.firstSignature=stamp;status='second'}
     else{signature=stamp;status='approved'}
    }else fail(400,'Invalid decision or missing reason');
   }
   payload.events.push(event);
   db.exec('UPDATE req_forms SET status=?,payload=?,signature=? WHERE id=?',status,JSON.stringify(payload),signature,id);
  }
  service.audit('request_'+action,u.username,String(result||id||kind||me),'');
 });
 return {ok:true,id:result||id};
}
module.exports={handle,protectVouchers};
