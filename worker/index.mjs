import { DurableObject } from 'cloudflare:workers';
import { ErpEngine } from './engine.mjs';
import { routeRequest } from './router.mjs';

// A single, fixed company object serializes all authoritative data mutations.
// Never change this name or object class when updating a live deployment.
export class ErpCompany extends DurableObject {
 constructor(ctx,env){super(ctx,env);this.engine=new ErpEngine(ctx.storage,env,p=>ctx.waitUntil(p));}
 fetch(request){return this.engine.fetch(request)}
}
export default {
 async fetch(request,env){
  try{return await routeRequest(request,env.ASSETS,req=>env.ERP.get(env.ERP.idFromName('sumou-company-v1')).fetch(req))}
  catch(e){console.error('ERP service unavailable',String(e?.message||e).slice(0,200));return new Response(JSON.stringify({error:'Service temporarily unavailable or free quota exceeded. No unconfirmed change should be treated as saved.'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow, noarchive'}})}
 }
}
