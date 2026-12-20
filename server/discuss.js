/* Independent, authenticated discussion store. Shared by Node and the Cloudflare
 * Durable Object; deliberately excluded from financial snapshot writes. */
'use strict';
const {Buffer}=require('node:buffer');
const LIMITS=Object.freeze({groups:100,directs:1000,avatarBytes:128*1024,profileBodyBytes:220*1024,messages:20000,fileBytes:1024*1024,filesPerMessage:3,totalFileBytes:96*1024*1024,bodyBytes:5*1024*1024,page:60,text:4000,members:250});
const err=(code,message)=>Object.assign(Error(message),{code});
const now=()=>new Date().toISOString();
const key=u=>String(u||'').toLowerCase();
const uuid=()=>globalThis.crypto.randomUUID();
const isId=s=>typeof s==='string'&&/^[a-f0-9-]{36}$/.test(s);
const numId=s=>{const n=Number(s);return Number.isSafeInteger(n)&&n>0?n:0;};
const caps=['write','upload','moderate','manage'];
const toCaps=m=>({view:!!m,...Object.fromEntries(caps.map(c=>[c,!!m?.[c]]))});
const fileTypes={
 '.png':['image/png',b=>b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))],
 '.jpg':['image/jpeg',b=>b[0]===255&&b[1]===216&&b[2]===255],
 '.jpeg':['image/jpeg',b=>b[0]===255&&b[1]===216&&b[2]===255],
 '.webp':['image/webp',b=>b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'],
 '.pdf':['application/pdf',b=>b.toString('ascii',0,5)==='%PDF-'],
 '.docx':['application/vnd.openxmlformats-officedocument.wordprocessingml.document',b=>b[0]===80&&b[1]===75&&b[2]===3&&b[3]===4],
 '.xlsx':['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',b=>b[0]===80&&b[1]===75&&b[2]===3&&b[3]===4],
 '.txt':['text/plain',b=>!b.includes(0)],
 '.csv':['text/csv',b=>!b.includes(0)]
};
function validateFile(f){
 if(!f||typeof f.name!=='string'||typeof f.data!=='string')throw err(400,'Invalid attachment');
 const name=f.name.trim();
 if(!name||name.length>160||/[\x00-\x1f\x7f/\\]/.test(name)||name==='.'||name==='..')throw err(400,'Invalid attachment name');
 const extension=name.slice(name.lastIndexOf('.')).toLowerCase(),type=fileTypes[extension];
 if(!type)throw err(400,'Attachments must be PNG, JPG, WEBP, PDF, DOCX, XLSX, TXT or CSV');
 if(f.data.length>Math.ceil(LIMITS.fileBytes/3)*4)throw err(413,'Each attachment must be at most 1 MiB');
 if(f.data.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(f.data))throw err(400,'Invalid attachment encoding');
 const bytes=Buffer.from(f.data,'base64');
 if(!bytes.length||bytes.length>LIMITS.fileBytes||bytes.toString('base64')!==f.data||!type[1](bytes))throw err(400,'Attachment contents do not match its file type');
 return {id:uuid(),name,type:type[0],bytes:bytes.length,data:f.data};
}
class DiscussService{
 constructor(db,listUsers,audit=()=>{}){
  db.exec('CREATE TABLE IF NOT EXISTS disc_identity (username TEXT PRIMARY KEY, number TEXT UNIQUE NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS disc_personal (gid TEXT,username TEXT,cleared INTEGER,hidden INTEGER,archived INTEGER,PRIMARY KEY(gid,username))');
  db.exec('CREATE TABLE IF NOT EXISTS disc_calls (id TEXT PRIMARY KEY,gid TEXT,caller TEXT,peer TEXT,video INTEGER,offer TEXT,answer TEXT,expires INTEGER,peerExpiry INTEGER)');
  this.db=db;this.listUsers=listUsers;this.audit=audit;
  db.tx(()=>{
   db.exec('CREATE TABLE IF NOT EXISTS disc_groups (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, createdBy TEXT NOT NULL, createdAt TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1)');
   db.exec('CREATE TABLE IF NOT EXISTS disc_members (groupId TEXT NOT NULL, username TEXT NOT NULL, write INTEGER NOT NULL, upload INTEGER NOT NULL, moderate INTEGER NOT NULL, manage INTEGER NOT NULL, lastRead INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(groupId,username))');
   db.exec('CREATE INDEX IF NOT EXISTS disc_member_user ON disc_members(username,groupId)');
   db.exec('CREATE TABLE IF NOT EXISTS disc_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, groupId TEXT NOT NULL, author TEXT NOT NULL, authorName TEXT NOT NULL, body TEXT NOT NULL, replyTo INTEGER, createdAt TEXT NOT NULL, editedAt TEXT, deletedAt TEXT, pinned INTEGER NOT NULL DEFAULT 0, nonce TEXT NOT NULL, UNIQUE(groupId,author,nonce))');
   db.exec('CREATE INDEX IF NOT EXISTS disc_msg_group ON disc_messages(groupId,id)');
   db.exec('CREATE INDEX IF NOT EXISTS disc_msg_author ON disc_messages(author,createdAt)');
   db.exec('CREATE TABLE IF NOT EXISTS disc_files (id TEXT PRIMARY KEY, messageId INTEGER NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, bytes INTEGER NOT NULL, data TEXT NOT NULL)');
   db.exec('CREATE INDEX IF NOT EXISTS disc_file_message ON disc_files(messageId)');
   db.exec('CREATE TABLE IF NOT EXISTS disc_direct (a TEXT NOT NULL, b TEXT NOT NULL, gid TEXT NOT NULL UNIQUE, PRIMARY KEY(a,b))');
   db.exec('CREATE TABLE IF NOT EXISTS disc_profiles (username TEXT PRIMARY KEY, phone TEXT NOT NULL, email TEXT NOT NULL, avatarType TEXT NOT NULL, avatarData TEXT NOT NULL, avatarVersion TEXT NOT NULL, version TEXT NOT NULL)');
  });
 }
 users(){return this.listUsers().filter(u=>!u.disabled).map(u=>({username:key(u.username),name:String(u.name||u.username).slice(0,80)}));}
 group(id){if(!isId(id))throw err(404,'Group not found');const g=this.db.one('SELECT g.*,d.a AS directA,d.b AS directB FROM disc_groups g LEFT JOIN disc_direct d ON d.gid=g.id WHERE g.id=?',id);if(!g)throw err(404,'Group not found');return g;}
 member(g,u){return this.db.one('SELECT * FROM disc_members WHERE groupId=? AND username=?',g.id,key(u.username));}
 check(g,u,cap='view'){
  const m=this.member(g,u);
  // Administrators may manage settings across groups, but don't see private
  // messages or attachments unless explicitly added as members.
  if(cap==='manage'&&g.directA)throw err(404,'Group settings are not available for private conversations');
  if(cap==='manage'&&u.role==='admin')return m;
  if(!m)throw err(404,'Group not found or access not granted');
  if(cap!=='view'&&!m[cap])throw err(403,'You do not have permission for this action');
  return m;
 }
 activeMembers(g){
  const directory=new Map(this.people().map(u=>[u.username,u]));
  return this.db.rows('SELECT username,write,upload,moderate,manage,lastRead FROM disc_members WHERE groupId=? ORDER BY username',g.id).filter(m=>directory.has(m.username)).map(m=>({...directory.get(m.username),...toCaps(m),lastRead:m.lastRead}));
 }
 people(){
  const profiles=new Map(this.db.rows('SELECT username,phone,email,avatarVersion FROM disc_profiles').map(p=>[p.username,p]));
  return this.users().map(u=>({ ...u,phone:profiles.get(u.username)?.phone||'',email:profiles.get(u.username)?.email||'',avatarVersion:profiles.get(u.username)?.avatarVersion||'' }));
 }
 account(username,u){const a=this.listUsers().find(a=>key(a.username)===key(username));if(!a||a.disabled&&u.role!=='admin')throw err(404,'User not found');return a;}
 profile(username,u){
  const a=this.account(username,u),p=this.db.one('SELECT username,phone,email,avatarVersion,version FROM disc_profiles WHERE username=?',key(a.username));
  return {...(u.role==='admin'||key(a.username)===key(u.username)?{identityNumber:this.db.one('SELECT number FROM disc_identity WHERE username=?',key(a.username))?.number||'',canEditIdentity:u.role==='admin'}:{}),username:key(a.username),name:a.name||a.username,phone:p?.phone||'',email:p?.email||'',avatarVersion:p?.avatarVersion||'',version:p?.version||'',disabled:!!a.disabled,editable:key(a.username)===key(u.username)||u.role==='admin'};
 }
 avatar(username,u){
  const a=this.account(username,u),p=this.db.one('SELECT avatarType,avatarData,avatarVersion FROM disc_profiles WHERE username=?',key(a.username));
  return {type:p?.avatarType||'',data:p?.avatarData||'',version:p?.avatarVersion||''};
 }
 updateProfile(username,u,b){
  const a=this.account(username,u),id=key(a.username);
  if(id!==key(u.username)&&u.role!=='admin')throw err(403,'Only the account owner or administrator can edit this profile');
  const old=this.db.one('SELECT * FROM disc_profiles WHERE username=?',id);
  if(b.version!==(old?.version||''))throw err(409,'Profile changed. Reopen the profile and try again.');
  if(b.identityNumber!==undefined){
   if(u.role!=='admin')throw err(403,'Only administrators can update identification');
   if(typeof b.identityNumber!=='string'||(b.identityNumber!==''&&!/^[12][0-9]{9}$/.test(b.identityNumber)))throw err(400,'Enter a 10-digit ID or Iqama');
  }
  const phone=b.phone===undefined?old?.phone||'':b.phone,email=b.email===undefined?old?.email||'':b.email;
  if(typeof phone!=='string'||phone.length>35||phone.trim()&&!/^\+?[0-9() .-]{7,35}$/.test(phone.trim())||phone.trim()&&phone.replace(/\D/g,'').length<7)throw err(400,'Enter a valid telephone number or leave it blank');
  if(typeof email!=='string'||email.length>254||email.trim()&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))throw err(400,'Enter a valid email address or leave it blank');
  let avatarType=old?.avatarType||'',avatarData=old?.avatarData||'',avatarVersion=old?.avatarVersion||'';
  if(b.avatar!==undefined){
   if(b.avatar===null){avatarType='';avatarData='';avatarVersion='';}
   else{
    const f=b.avatar;
    if(!f||typeof f.data!=='string'||!['image/png','image/jpeg','image/webp'].includes(f.type)||f.data.length>Math.ceil(LIMITS.avatarBytes/3)*4||f.data.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(f.data))throw err(400,'Use a PNG, JPEG or WEBP avatar up to 128 KiB');
    const raw=Buffer.from(f.data,'base64'),test=fileTypes[{'image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp'}[f.type]][1];
    if(!raw.length||raw.length>LIMITS.avatarBytes||raw.toString('base64')!==f.data||!test(raw))throw err(400,'Invalid profile image');
    avatarType=f.type;avatarData=f.data;avatarVersion=uuid();
   }
  }
  this.db.tx(()=>{if(b.identityNumber!==undefined){
   if(!b.identityNumber)this.db.exec('DELETE FROM disc_identity WHERE username=?',id);
   else{
    if(this.db.one('SELECT username FROM disc_identity WHERE number=? AND username<>?',b.identityNumber,id))throw err(409,'ID already assigned');
    this.db.exec('INSERT OR REPLACE INTO disc_identity VALUES (?,?)',id,b.identityNumber);
   }
  }
  this.db.exec('INSERT OR REPLACE INTO disc_profiles VALUES (?,?,?,?,?,?,?)',id,phone.trim(),email.trim(),avatarType,avatarData,avatarVersion,uuid());this.audit('user_profile_updated',u.username,id,'Contact details or profile image changed');});
  return {profile:this.profile(id,u)};
 }
 groupRows(u){return this.db.rows('SELECT g.*,d.a AS directA,d.b AS directB FROM disc_groups g LEFT JOIN disc_direct d ON d.gid=g.id WHERE EXISTS (SELECT 1 FROM disc_members m WHERE m.groupId=g.id AND m.username=?) OR (d.gid IS NULL AND ?=1) ORDER BY g.archived,g.title,g.id',key(u.username),u.role==='admin'?1:0);}
 prefs(g,u){
  return this.db.one('SELECT * FROM disc_personal WHERE gid=? AND username=?',g.id,key(u.username))||{cleared:0,hidden:0,archived:0};
 }
 personal(g,u,b){
  this.check(g,u);
  const p=this.prefs(g,u);
  switch(b.action){
   case 'archive':p.archived=1;break;
   case 'restore':p.archived=p.hidden=0;break;
   case 'clear':
   case 'hide':{
    const last=this.info(g,u).last;
    if(last!==b.through)throw err(409,'Conversation changed. Refresh and try again.');
    p.cleared=Math.max(p.cleared,last);
    p.hidden=Number(b.action==='hide');
    if(p.hidden)p.archived=0;
    break;
   }
   default:throw err(400,'Unknown conversation action');
  }
  this.db.exec('INSERT OR REPLACE INTO disc_personal VALUES (?,?,?,?,?)',g.id,key(u.username),p.cleared,p.hidden,p.archived);
  return {ok:true};
 }
 listGroups(u){
  const people=new Map(this.people().map(p=>[p.username,p]));
  return this.groupRows(u).map(g=>this.info(g,u,people)).filter(Boolean);
 }
 info(g,u,directory=null){
  const m=this.member(g,u);
  if(!m&&(g.directA||u.role!=='admin'))return null;
  const direct=!!g.directA,perms={...toCaps(m),manage:!direct&&(!!m?.manage||u.role==='admin')};
  let peer=null,title=g.title,description=g.description;
  if(direct){
   const target=g.directA===key(u.username)?g.directB:g.directA,people=directory||new Map(this.people().map(p=>[p.username,p]));
   peer=people.get(target)||{username:target,name:target,phone:'',email:'',avatarVersion:'',unavailable:true};
   title=peer.name;description='Private conversation';
   if(peer.unavailable){perms.write=false;perms.upload=false;}
  }
  const p=this.prefs(g,u);
  const last=m?this.db.one('SELECT id,body,author,authorName,createdAt,deletedAt FROM disc_messages WHERE groupId=? AND id>? ORDER BY id DESC LIMIT 1',g.id,p.cleared):null;
  const unread=m?this.db.one('SELECT COUNT(*) AS n FROM disc_messages WHERE groupId=? AND id>? AND author<>? AND deletedAt IS NULL',g.id,Math.max(m.lastRead,p.cleared),key(u.username)).n:0;
  const lastMessage=last?{body:last.deletedAt?'Message removed':last.body.slice(0,100)||'Attachment',author:last.author,authorName:last.authorName,createdAt:last.createdAt}:null;
  return {personalArchive:!!p.archived,hidden:!!p.hidden&&!last,id:g.id,kind:direct?'direct':'group',peer,title,description,archived:!!g.archived,version:g.version,createdAt:g.createdAt,permissions:perms,last:last?.id||0,unread,lastMessage};
 }
 direct(u,b){
  const other=this.account(b.username,u),a=key(u.username),c=key(other.username);
  if(a===c||other.disabled)throw err(400,'Choose another active system user');
  const [left,right]=[a,c].sort();
  let id=this.db.one('SELECT gid FROM disc_direct WHERE a=? AND b=?',left,right)?.gid;
  if(!id)this.db.tx(()=>{
   // Same pair always resolves to the same conversation; its members cannot be changed.
   id=this.db.one('SELECT gid FROM disc_direct WHERE a=? AND b=?',left,right)?.gid;
   if(id)return;
   if(this.db.one('SELECT COUNT(*) AS n FROM disc_direct').n>=LIMITS.directs)throw err(409,'Private conversation limit reached');
   id=uuid();this.db.exec('INSERT INTO disc_groups VALUES (?,?,?,?,?,0,1)',id,'Private conversation','',a,now());
   this.db.exec('INSERT INTO disc_direct VALUES (?,?,?)',left,right,id);
   this.replaceMembers(id,[a,c].map(username=>({username,write:1,upload:1,moderate:0,manage:0,lastRead:0})));
  });
  this.db.exec('UPDATE disc_personal SET hidden=0, archived=0 WHERE gid=? AND username=?',id,a);
  return {group:this.info(this.group(id),u)};
 }
 metadata(b){
  const title=typeof b.title==='string'?b.title.trim():'',description=typeof b.description==='string'?b.description.trim():'';
  if(!title||title.length>80||description.length>300)throw err(400,'Group name: 1–80 characters; description: up to 300');
  return {title,description};
 }
 validateMembers(members,gid){
  if(!Array.isArray(members)||members.length>LIMITS.members)throw err(400,'Invalid member list');
  const active=new Set(this.users().map(u=>u.username));
  // Previously assigned disabled members may remain configured, but cannot log in.
  const prior=new Map(gid?this.db.rows('SELECT * FROM disc_members WHERE groupId=?',gid).map(m=>[m.username,m]):[]);
  const seen=new Set();
  return members.map(m=>{
   if(!m||typeof m.username!=='string'||caps.some(c=>typeof m[c]!=='boolean'))throw err(400,'Invalid member permissions');
   const username=key(m.username);
   if(seen.has(username)||!active.has(username)&&!prior.has(username))throw err(400,'Unknown or duplicate member');
   seen.add(username);
   if(m.upload&&!m.write)throw err(400,'Uploading requires permission to write');
   return {username,...Object.fromEntries(caps.map(c=>[c,m[c]?1:0])),lastRead:prior.get(username)?.lastRead??0};
  });
 }
 replaceMembers(gid,members){
  this.db.exec('DELETE FROM disc_members WHERE groupId=?',gid);
  for(const m of members)this.db.exec('INSERT INTO disc_members VALUES (?,?,?,?,?,?,?)',gid,m.username,m.write,m.upload,m.moderate,m.manage,m.lastRead);
 }
 create(u,b){
  if(u.role!=='admin')throw err(403,'Only an administrator can create groups');
  const data=this.metadata(b),members=this.validateMembers(b.members||[]);
  // The creator is always initially able to manage and use the group.
  if(!members.some(m=>m.username===key(u.username)))members.push({username:key(u.username),write:1,upload:1,moderate:1,manage:1,lastRead:0});
  const id=uuid();
  this.db.tx(()=>{
   if(this.db.one('SELECT COUNT(*) AS n FROM disc_groups g LEFT JOIN disc_direct d ON d.gid=g.id WHERE d.gid IS NULL').n>=LIMITS.groups)throw err(409,'Discussion group limit reached');
   this.db.exec('INSERT INTO disc_groups VALUES (?,?,?,?,?,0,1)',id,data.title,data.description,key(u.username),now());
   this.replaceMembers(id,members);
   this.audit('discuss_group_created',u.username,id,'Group created with '+members.length+' members');
  });return {group:this.info(this.group(id),u)};
 }
 settings(g,u){
  this.check(g,u,'manage');
  return {group:this.info(g,u),directory:this.people(),members:this.db.rows('SELECT username,write,upload,moderate,manage FROM disc_members WHERE groupId=? ORDER BY username',g.id).map(m=>({username:m.username,...toCaps(m)}))};
 }
 update(g,u,b){
  this.check(g,u,'manage');
  if(b.version!==g.version)throw err(409,'Group settings changed. Reopen settings and try again.');
  const data=this.metadata(b);
  if(typeof b.archived!=='boolean')throw err(400,'Invalid archive status');
  const members=this.validateMembers(b.members,g.id);
  this.db.tx(()=>{
   this.db.exec('UPDATE disc_groups SET title=?,description=?,archived=?,version=version+1 WHERE id=?',data.title,data.description,b.archived?1:0,g.id);
   this.replaceMembers(g.id,members);
   this.audit('discuss_group_updated',u.username,g.id,'Permissions or settings changed; '+members.length+' members');
  });return {ok:true};
 }
 message(g,id){
  const m=this.db.one('SELECT * FROM disc_messages WHERE groupId=? AND id=?',g.id,numId(id));
  if(!m)throw err(404,'Message not found');return m;
 }
 present(m,g,members,cutoff){
  const parent=m.replyTo>cutoff?this.db.one('SELECT id,authorName,body,deletedAt FROM disc_messages WHERE id=? AND groupId=?',m.replyTo,g.id):null;
  const readBy=members.filter(a=>a.username!==m.author&&a.lastRead>=m.id);
  const files=m.deletedAt?[]:this.db.rows('SELECT id,name,type,bytes FROM disc_files WHERE messageId=? ORDER BY id',m.id);
  const author=members.find(a=>a.username===m.author);
  return {id:m.id,author:m.author,authorName:author?.name||m.authorName,authorAvatarVersion:author?.avatarVersion||'',body:m.deletedAt?'':m.body,createdAt:m.createdAt,editedAt:m.editedAt,deleted:!!m.deletedAt,pinned:!!m.pinned,
   reply:parent?{id:parent.id,authorName:parent.authorName,body:parent.deletedAt?'Message removed':parent.body.slice(0,160)||'Attachment'}:null,files,
   readCount:readBy.length,readBy:readBy.slice(0,10).map(a=>({username:a.username,name:a.name}))};
 }
 messages(g,u,query){
  const membership=this.check(g,u),members=this.activeMembers(g);
  const q=String(query.get('q')||'').trim(),before=numId(query.get('before'));
  if(q.length>150)throw err(400,'Search text is too long');
  // Bound to one group, including replies, files, search and pagination.
  const cutoff=this.prefs(g,u).cleared;
  const args=[g.id,cutoff],filters=['groupId=?','id>?'];
  if(query.get('files')==='1')filters.push('deletedAt IS NULL AND EXISTS(SELECT 1 FROM disc_files f WHERE f.messageId=disc_messages.id)');
  if(before){filters.push('id<?');args.push(before);}
  if(q){filters.push('deletedAt IS NULL AND (instr(lower(body),lower(?))>0 OR instr(lower(authorName),lower(?))>0 OR EXISTS(SELECT 1 FROM disc_files f WHERE f.messageId=disc_messages.id AND instr(lower(f.name),lower(?))>0))');args.push(q,q,q);}
  const rows=this.db.rows('SELECT * FROM disc_messages WHERE '+filters.join(' AND ')+' ORDER BY id DESC LIMIT ?',...args,LIMITS.page+1);
  const more=rows.length>LIMITS.page;
  const page=rows.slice(0,LIMITS.page).reverse();
  const pinned=this.db.rows('SELECT id,authorName,body FROM disc_messages WHERE groupId=? AND pinned=1 AND deletedAt IS NULL AND id>? ORDER BY id DESC LIMIT 10',g.id,cutoff).map(p=>({id:p.id,authorName:p.authorName,body:p.body.slice(0,160)||'Attachment'}));
  return {group:this.info(g,u),messages:page.map(m=>this.present(m,g,members,cutoff)),members,pinned,more,unreadThrough:membership.lastRead};
 }
 read(g,u,b){
  this.check(g,u);
  const m=this.message(g,b.through);
  this.db.exec('UPDATE disc_members SET lastRead=MAX(lastRead,?) WHERE groupId=? AND username=?',m.id,g.id,key(u.username));
  return {ok:true};
 }
 send(g,u,b){
  const member=this.check(g,u,'write');if(g.directA&&this.info(g,u).peer?.unavailable)throw err(403,'The other user is no longer active');if(g.archived)throw err(403,'Archived group is read-only');
  if(!isId(b.nonce))throw err(400,'A unique message identifier is required');
  const body=typeof b.body==='string'?b.body.trim():'';
  if(body.length>LIMITS.text)throw err(400,'Message is too long');
  const existing=this.db.one('SELECT id FROM disc_messages WHERE groupId=? AND author=? AND nonce=?',g.id,key(u.username),b.nonce);
  if(existing)return {id:existing.id,duplicate:true};
  if(!Array.isArray(b.files??[])||(b.files||[]).length>LIMITS.filesPerMessage)throw err(400,'Up to 3 attachments are allowed');
  if(b.files?.length&&!member.upload)throw err(403,'You do not have attachment permission');
  const files=(b.files||[]).map(validateFile);
  if(!body&&!files.length)throw err(400,'Write a message or add an attachment');
  if(b.replyTo&&Number(b.replyTo)<=this.prefs(g,u).cleared)throw err(404,'Message not found');
  const reply=b.replyTo?this.message(g,b.replyTo).id:null;
  return this.db.tx(()=>{
   if(this.db.one('SELECT COUNT(*) AS n FROM disc_messages').n>=LIMITS.messages)throw err(409,'Discussion message limit reached; contact your administrator');
   if(this.db.one('SELECT COUNT(*) AS n FROM disc_messages WHERE author=? AND createdAt>?',key(u.username),new Date(Date.now()-60000).toISOString()).n>=30)throw err(429,'Too many messages. Try again in a minute');
   if(files.length&&Number(this.db.one('SELECT COALESCE(SUM(bytes),0) AS n FROM disc_files').n)+files.reduce((n,f)=>n+f.bytes,0)>LIMITS.totalFileBytes)throw err(413,'Discussion attachment storage limit reached');
   this.db.exec('INSERT INTO disc_messages(groupId,author,authorName,body,replyTo,createdAt,nonce) VALUES (?,?,?,?,?,?,?)',g.id,key(u.username),String(u.name||u.username).slice(0,80),body,reply,now(),b.nonce);
   const id=this.db.one('SELECT id FROM disc_messages WHERE groupId=? AND author=? AND nonce=?',g.id,key(u.username),b.nonce).id;
   for(const f of files)this.db.exec('INSERT INTO disc_files VALUES (?,?,?,?,?,?)',f.id,id,f.name,f.type,f.bytes,f.data);
   return {id};
  });
 }
 edit(g,u,id,b){
  this.check(g,u,'write');const m=this.message(g,id);if(m.id<=this.prefs(g,u).cleared)throw err(404,'Message not found');
  if(g.archived||m.deletedAt||m.author!==key(u.username))throw err(403,'Only the sender can edit an active message');
  if(typeof b.body!=='string'||b.body.trim().length>LIMITS.text)throw err(400,'Invalid message text');
  const text=b.body.trim();
  if(!text&&!this.db.one('SELECT id FROM disc_files WHERE messageId=? LIMIT 1',m.id))throw err(400,'Message cannot be empty');
  this.db.exec('UPDATE disc_messages SET body=?,editedAt=? WHERE id=?',text,now(),m.id);return {ok:true};
 }
 remove(g,u,id){
  const member=this.check(g,u),m=this.message(g,id);if(m.id<=this.prefs(g,u).cleared)throw err(404,'Message not found');
  if(g.archived||!(member.moderate||member.write&&m.author===key(u.username)))throw err(403,'Message removal not permitted');
  if(m.deletedAt)return {ok:true};
  this.db.tx(()=>{
   this.db.exec("UPDATE disc_messages SET body='',deletedAt=?,pinned=0 WHERE id=?",now(),m.id);
   this.db.exec('DELETE FROM disc_files WHERE messageId=?',m.id);
   this.audit('discuss_message_removed',u.username,g.id,'Message '+m.id+' removed');
  });return {ok:true};
 }
 pin(g,u,id,b){
  this.check(g,u,g.directA?'write':'moderate');const m=this.message(g,id);if(m.id<=this.prefs(g,u).cleared)throw err(404,'Message not found');
  if(g.archived||m.deletedAt)throw err(403,'Message cannot be pinned');
  if(typeof b.pinned!=='boolean')throw err(400,'Invalid pin status');
  if(b.pinned&&!m.pinned&&this.db.one('SELECT COUNT(*) AS n FROM disc_messages WHERE groupId=? AND pinned=1',g.id).n>=10)throw err(409,'Pin limit: 10 messages per group');
  this.db.exec('UPDATE disc_messages SET pinned=? WHERE id=?',b.pinned?1:0,m.id);return {ok:true};
 }
 download(id,u){
  if(!isId(id))throw err(404,'Attachment not found');
  const f=this.db.one('SELECT f.*,m.groupId,m.deletedAt FROM disc_files f JOIN disc_messages m ON m.id=f.messageId WHERE f.id=?',id);
  if(!f||f.deletedAt||f.messageId<=this.prefs({id:f.groupId},u).cleared)throw err(404,'Attachment not found');this.check(this.group(f.groupId),u);
  return {file:{id:f.id,name:f.name,type:f.type,bytes:f.bytes,data:f.data}};
 }
 handle(route,method,b,u,query=new URLSearchParams()){
  if(!u||u.disabled)throw err(401,'Please sign in');
  if(route==='discuss/call'&&method==='POST')return {call:require('./calls')(this,u,b)};
  if(route==='discuss/groups'&&method==='GET')return {call:require('./calls')(this,u,{}),groups:this.listGroups(u),canCreate:u.role==='admin',limits:LIMITS};
  if(route==='discuss/people'&&method==='GET')return {people:this.people()};
  if(route==='discuss/direct'&&method==='POST')return this.direct(u,b);
  const profile=/^discuss\/profile\/([A-Za-z0-9._-]{3,40})$/.exec(route);
  if(profile&&method==='GET')return {profile:this.profile(profile[1],u)};
  if(profile&&method==='PATCH')return this.updateProfile(profile[1],u,b);
  const avatar=/^discuss\/avatar\/([A-Za-z0-9._-]{3,40})$/.exec(route);
  if(avatar&&method==='GET')return this.avatar(avatar[1],u);
  if(route==='discuss/groups'&&method==='POST')return this.create(u,b);
  if(route==='discuss/directory'&&method==='GET'){if(u.role!=='admin')throw err(403,'Administrator only');return {directory:this.people()};}
  const file=/^discuss\/files\/([^/]+)$/.exec(route);if(file&&method==='GET')return this.download(file[1],u);
  const r=/^discuss\/groups\/([^/]+)(?:\/(settings|messages|read|personal)(?:\/([^/]+)(?:\/(pin))?)?)?$/.exec(route);
  if(!r)throw err(404,'Unknown discussion route');
  const g=this.group(r[1]),part=r[2],id=r[3],sub=r[4];
  if(!id&&!sub){
   if(part==='settings'&&method==='GET')return this.settings(g,u);
   if(part==='settings'&&method==='PATCH')return this.update(g,u,b);
   if(part==='messages'&&method==='GET')return this.messages(g,u,query);
   if(part==='messages'&&method==='POST')return this.send(g,u,b);
   if(part==='personal'&&method==='POST')return this.personal(g,u,b);
   if(part==='read'&&method==='POST')return this.read(g,u,b);
  }
  if(part==='messages'&&id){
   if(!sub&&method==='PATCH')return this.edit(g,u,id,b);
   if(!sub&&method==='DELETE')return this.remove(g,u,id);
   if(sub==='pin'&&method==='POST')return this.pin(g,u,id,b);
  }
  throw err(405,'Unsupported discussion action');
 }
}
module.exports={DiscussService,LIMITS};
