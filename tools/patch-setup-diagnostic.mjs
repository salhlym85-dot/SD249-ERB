import fs from 'node:fs';
const file='worker/engine.mjs';
let s=fs.readFileSync(file,'utf8');
if(s.includes('setupDiagnostic=false')){console.log('Already patched');process.exit(0)}
function replace(a,b){if(!s.includes(a))throw new Error('Source mismatch: '+a.slice(0,80));s=s.replace(a,b)}
replace("let me;\n  try{","let me,phase='request',setupDiagnostic=false;\n  try{");
replace(`   if(route==='setup'&&method==='POST'){
    if(S.countUsers())return fail(409,'Administrator already exists. Please sign in.');
    if(!S.loginRate([['setup:'+digest(ip),8]]))return fail(429,'Too many failed attempts. Try again in 15 minutes.');
    const b=await input(),token=this.env.ERP_SETUP_TOKEN;
    if(typeof token!=='string'||token.length<32||!safeEqual(b.setupToken,token)){S.audit('setup_failed','anonymous','setup');return fail(403,'Setup requires the private server setup token');}
    if(!validUsername(b.username)||!validPassword(b.password))return fail(400,'A valid user name and password (10–200 characters) are required');
    const u={username:b.username,name:String(b.name||b.username).slice(0,80),role:'admin',pw:hashPassword(b.password),createdAt:stamp(),lastLogin:stamp(),disabled:false};
    S.tx(()=>{if(S.countUsers())throw problem(409,'Administrator already exists');S.saveUser(u);S.audit('setup',u.username,u.username);S.clearRate(['setup:'+digest(ip)])});return logged(u);
   }`,`   if(route==='setup'&&method==='POST'){
    phase='setup.check-existing';
    if(S.countUsers())return fail(409,'Administrator already exists. Please sign in.');
    const b=await input(),token=this.env.ERP_SETUP_TOKEN;
    phase='setup.verify-token';
    setupDiagnostic=typeof token==='string'&&token.length>=32&&safeEqual(b.setupToken,token);
    phase='setup.rate-limit';
    if(!S.loginRate([['setup:'+digest(ip),8]]))return fail(429,'Too many failed attempts. Try again in 15 minutes.');
    if(!setupDiagnostic){S.audit('setup_failed','anonymous','setup');return fail(403,'Setup requires the private server setup token');}
    if(!validUsername(b.username)||!validPassword(b.password))return fail(400,'A valid user name and password (10–200 characters) are required');
    phase='setup.password-hash';
    const u={username:b.username,name:String(b.name||b.username).slice(0,80),role:'admin',pw:hashPassword(b.password),createdAt:stamp(),lastLogin:stamp(),disabled:false};
    phase='setup.save-user';
    S.tx(()=>{if(S.countUsers())throw problem(409,'Administrator already exists');S.saveUser(u);S.audit('setup',u.username,u.username);S.clearRate(['setup:'+digest(ip)])});
    phase='setup.create-session';return logged(u);
   }`);
replace("console.error('ERP request failed',String(e?.message||e).slice(0,300));return fail(500,'Server operation failed; no uncommitted data was saved. Retry or contact the administrator.');",`let detail=String(e?.message||e);
   for(const secret of [parsed?.password,parsed?.setupToken,parsed?.current])if(typeof secret==='string'&&secret)detail=detail.split(secret).join('[redacted]');
   detail=detail.replace(/[a-f0-9]{24,}/gi,'[redacted]').slice(0,300);
   console.error('ERP request failed',phase,detail);
   const extra=route==='setup'?{reference:phase,...(setupDiagnostic?{diagnostic:detail}:{})}:{};
   return fail(500,'Server operation failed; no uncommitted data was saved. Retry or contact the administrator.',extra);`);
fs.writeFileSync(file,s);
console.log('Setup diagnostics installed');
