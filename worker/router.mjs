import { SEC_HEADERS, LOGIN_CSP } from './engine.mjs';
import AssetCache from '../server/asset-cache.js';
const PUBLIC_LOGIN=new Set(['/manifest.webmanifest','/alerts-sw.js','/login-assets/login.css','/login-assets/login.js','/login-assets/sumou-logo.png','/js/language.js']);
const ENTRY=new Set(['/','/index.html','/admin.html','/login.html']);
const reject=(code,error)=>new Response(JSON.stringify({error}),{status:code,headers:{...SEC_HEADERS,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
// The page gets versioned addresses for its files; a file asked for with the current release token may be kept
// by the browser (private cache only). The token is the Worker deployment id, so every deployment is fetched fresh.
async function asset(request,assets,path,token=''){
 const url=new URL(request.url),search=url.search;url.pathname=path;url.search='';
 const r=await assets.fetch(new Request(url,{method:request.method,headers:{'Accept':request.headers.get('accept')||'*/*'}}));
 const h=new Headers(r.headers);
 for(const [k,v] of Object.entries(SEC_HEADERS))h.set(k,v);
 const page=path.endsWith('.html');
 // Never cache private HTML in any cache; other files only in the signed-in user's own browser.
 h.set('Cache-Control',page||!r.ok?'no-store':AssetCache.cacheControl(search,token));
 if(path==='/login.html')h.set('Content-Security-Policy',LOGIN_CSP);
 if(r.ok&&request.method==='GET'&&token&&(page||path.endsWith('.css'))){
  const text=await r.text();h.delete('Content-Length');h.delete('ETag');
  return new Response(page?AssetCache.versionPage(text,token):AssetCache.versionStyles(text,token),{status:r.status,statusText:r.statusText,headers:h});
 }
 return new Response(r.body,{status:r.status,statusText:r.statusText,headers:h});
}
// A page load asks for about a hundred and forty files; each used to wait for the session check in the company
// object (30 Dec 2026). A confirmed session is remembered for 30 seconds for files only (scripts, styles, pictures):
// the page itself, and every data request, are still checked each time, so signing out ends data access at once.
const SESSION_TTL=30000,seenSessions=new Map();
async function sessionKey(cookie){const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(cookie));return [...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,'0')).join('');}
function rememberSession(key){if(seenSessions.size>=1000)seenSessions.delete(seenSessions.keys().next().value);seenSessions.set(key,Date.now()+SESSION_TTL);}
function knownSession(key){const t=seenSessions.get(key);if(!t)return false;if(t<Date.now()){seenSessions.delete(key);return false;}return true;}
export async function routeRequest(request,assets,callObject,token=''){
 const url=new URL(request.url),path=url.pathname;
 // Prevent ambiguous URL variants from bypassing the protected asset route.
 if(path.includes('%')||path.includes('\\'))return reject(404,'Not found');
 if(path.startsWith('/api/'))return await callObject(request);
 if(request.method!=='GET'&&request.method!=='HEAD')return reject(405,'Method not allowed');
 if(PUBLIC_LOGIN.has(path))return asset(request,assets,path,token);
 const cookie=request.headers.get('cookie')||'',fileOnly=!ENTRY.has(path)&&!path.endsWith('.html')&&path!=='/__erp_internal_session'&&!path.split('/').some(p=>p.startsWith('__')||p.startsWith('.'));
 const key=fileOnly&&cookie?await sessionKey(cookie):'';
 if(key&&knownSession(key))return asset(request,assets,path,token);
 const sessionURL=new URL('/__erp_internal_session',url);
 const authentication=await callObject(new Request(sessionURL,{method:'GET',headers:{Cookie:cookie}}));
 if(authentication.status!==204){
  if(authentication.status!==401)return reject(503,'Service temporarily unavailable');
  return ENTRY.has(path)?asset(request,assets,'/login.html',token):reject(401,'Please sign in');
 }
 if(key)rememberSession(key);
 if(path==='/login.html')return new Response(null,{status:302,headers:{...SEC_HEADERS,Location:'/','Cache-Control':'no-store'}});
 if(path==='/')return asset(request,assets,'/index.html',token);
 if(path==='/__erp_internal_session'||path.split('/').some(p=>p.startsWith('__')||p.startsWith('.')))return reject(404,'Not found');
 return asset(request,assets,path,token);
}
