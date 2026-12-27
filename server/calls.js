'use strict';
const fail=(code,message)=>{throw Object.assign(Error(message),{code})};
function signal(service,user,body){
 const db=service.db,me=user.username.toLowerCase(),time=Date.now();
 const action=body?.action||'poll';
 let result=null,signal=null;
 db.tx(()=>{
  db.exec('DELETE FROM disc_calls WHERE expires<=?',time);
  const current=db.one('SELECT * FROM disc_calls WHERE caller=? OR peer=?',me,me);
  if(action==='end'&&current?.id===body.id){
   signal=[current.caller,current.peer];
   db.exec('DELETE FROM disc_calls WHERE id=?',current.id);return;
  }
  if(action==='poll'&&!current)return;
  if(action==='end')return;
  if(action==='offer'&&current)fail(409,'Already on a call');
  if(action!=='offer'&&(!current||action!=='poll'&&current.id!==body.id))fail(409,'Call ended');
  const g=service.group(current?.gid||body.gid);
  if(!g.directA||g.archived||![g.directA,g.directB].includes(me))fail(403,'Private conversation required');
  const peer=g.directA===me?g.directB:g.directA;
  const account=service.users().find(x=>x.username===peer);
  if(!account||![me,peer].every(username=>service.member(g,{username})?.write))fail(403,'Calling unavailable');
  const sdp=body.sdp;
  if(['offer','answer'].includes(action)&&(typeof sdp!=='string'||!sdp.startsWith('v=0')||sdp.length>50000))fail(400,'Invalid session description');
  if(action==='offer'){
   if(db.one('SELECT id FROM disc_calls WHERE caller=? OR peer=?',peer,peer))fail(409,'Contact busy');
   const id=crypto.randomUUID();
   db.exec('INSERT INTO disc_calls VALUES (?,?,?,?,?,?,?,?,?)',id,g.id,me,peer,Number(body.video===true),sdp,null,time+75000,time+75000);
   signal=[peer];result={id};return;
  }
  if(action==='answer'){
   if(current.peer!==me||current.answer)fail(409,'Call already answered');
   db.exec('UPDATE disc_calls SET answer=?,expires=?,peerExpiry=? WHERE id=?',sdp,time+45000,time+45000,current.id);signal=[peer];
  }else if(action==='poll'){
   if(current.peerExpiry<=time){db.exec('DELETE FROM disc_calls WHERE id=?',current.id);return}
   if(current.answer&&body.id===current.id)
    db.exec(current.caller===me?'UPDATE disc_calls SET expires=? WHERE id=?':'UPDATE disc_calls SET peerExpiry=? WHERE id=?',time+45000,current.id);
   result={id:current.id,gid:g.id,incoming:current.peer===me,video:!!current.video,name:account.name,answered:!!current.answer,sdp:current.peer===me?current.answer?null:current.offer:current.answer};
  }else fail(400,'Unknown action');
 });
 // The other browser asks at once instead of waiting for its next check.
 if(signal)service.live?.notify(signal,{type:'call'});
 return result;
}
module.exports=signal;
