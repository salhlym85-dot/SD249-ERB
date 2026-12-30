// Page speed (30 Dec 2026): files of a signed-in session need one session check, not one per file; files without a
// session stay refused; the page itself and data requests are checked every time.
import assert from 'node:assert/strict';
import { routeRequest } from '../worker/router.mjs';
let calls=0;
const assets={fetch:async req=>new Response('// '+new URL(req.url).pathname,{status:200,headers:{'Content-Type':'text/javascript'}})};
const object=async req=>{const u=new URL(req.url);if(u.pathname==='/__erp_internal_session'){calls++;return new Response(null,{status:/sid=ok/.test(req.headers.get('cookie')||'')?204:401});}return new Response('{}',{status:200});};
const get=(path,cookie)=>routeRequest(new Request('https://erp.example.test'+path,{headers:cookie?{Cookie:cookie}:{}}),assets,object,'v1');
assert.equal((await get('/js/app/01-helpers.js')).status,401,'file without a session refused');
assert.equal((await get('/js/app/01-helpers.js','sid=bad')).status,401,'file with a bad session refused');
calls=0;
for(let i=0;i<10;i++)assert.equal((await get('/js/app/'+i+'.js','sid=ok')).status,200);
assert.equal(calls,1,'one session check for ten files');
calls=0;await get('/','sid=ok');await get('/','sid=ok');assert.equal(calls,2,'the page is checked every time');
calls=0;await get('/js/app/x.js','sid=other-bad');assert.equal(calls,1,'another session is checked');
console.log('PASS files of a signed-in session need one session check; refused without a session; the page is checked each time');
