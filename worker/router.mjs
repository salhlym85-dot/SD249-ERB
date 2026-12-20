import { SEC_HEADERS, LOGIN_CSP } from './engine.mjs';
const PUBLIC_LOGIN=new Set(['/manifest.webmanifest','/alerts-sw.js','/login-assets/login.css','/login-assets/login.js','/login-assets/sumou-logo.png','/js/language.js']);
const ENTRY=new Set(['/','/index.html','/admin.html','/login.html']);
const reject=(code,error)=>new Response(JSON.stringify({error}),{status:code,headers:{...SEC_HEADERS,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
async function asset(request,assets,path){
 const url=new URL(request.url);url.pathname=path;url.search='';
 const r=await assets.fetch(new Request(url,{method:request.method,headers:{'Accept':request.headers.get('accept')||'*/*'}}));
 const h=new Headers(r.headers);
 for(const [k,v] of Object.entries(SEC_HEADERS))h.set(k,v);
 // Never cache private HTML or authenticated assets in a shared cache.
 h.set('Cache-Control','no-store');
 if(path==='/login.html')h.set('Content-Security-Policy',LOGIN_CSP);
 return new Response(r.body,{status:r.status,statusText:r.statusText,headers:h});
}
export async function routeRequest(request,assets,callObject){
 const url=new URL(request.url),path=url.pathname;
 // Prevent ambiguous URL variants from bypassing the protected asset route.
 if(path.includes('%')||path.includes('\\'))return reject(404,'Not found');
 if(path.startsWith('/api/'))return await callObject(request);
 if(request.method!=='GET'&&request.method!=='HEAD')return reject(405,'Method not allowed');
 if(PUBLIC_LOGIN.has(path))return asset(request,assets,path);
 const sessionURL=new URL('/__erp_internal_session',url);
 const authentication=await callObject(new Request(sessionURL,{method:'GET',headers:{Cookie:request.headers.get('cookie')||''}}));
 if(authentication.status!==204){
  if(authentication.status!==401)return reject(503,'Service temporarily unavailable');
  return ENTRY.has(path)?asset(request,assets,'/login.html'):reject(401,'Please sign in');
 }
 if(path==='/login.html')return new Response(null,{status:302,headers:{...SEC_HEADERS,Location:'/','Cache-Control':'no-store'}});
 if(path==='/')return asset(request,assets,'/index.html');
 if(path==='/__erp_internal_session'||path.split('/').some(p=>p.startsWith('__')||p.startsWith('.')))return reject(404,'Not found');
 return asset(request,assets,path);
}
