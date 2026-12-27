import { DurableObject } from 'cloudflare:workers';
import { ErpEngine } from './engine.mjs';
import { routeRequest } from './router.mjs';

// A single, fixed company object serializes all authoritative data mutations.
// Never change this name or object class when updating a live deployment.
export class ErpCompany extends DurableObject {
 constructor(ctx,env){
  super(ctx,env);this.engine=new ErpEngine(ctx.storage,env,p=>ctx.waitUntil(p));
  // Live connections sleep with the object: an idle, open page costs no running time.
  this.engine.sockets=()=>ctx.getWebSockets().filter(ws=>ws.readyState===WebSocket.OPEN&&ws!==this.closing).map(ws=>this.wrap(ws));
  ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
 }
 wrap(ws){return {data:ws.deserializeAttachment(),send:t=>ws.send(t),close:(code,reason)=>ws.close(code,reason)}}
 fetch(request){
  if(new URL(request.url).pathname==='/api/discuss/live')return this.engine.openLive(request,data=>{
   const [client,server]=Object.values(new WebSocketPair());
   this.ctx.acceptWebSocket(server);server.serializeAttachment(data);this.engine.live.opened(data);
   return new Response(null,{status:101,webSocket:client});
  });
  return this.engine.fetch(request);
 }
 webSocketMessage(ws,text){this.engine.live.message(this.wrap(ws),text)}
 webSocketClose(ws){this.closing=ws;try{this.engine.live.closed(ws.deserializeAttachment())}finally{this.closing=null}}
 webSocketError(ws){this.webSocketClose(ws)}
}
export default {
 async fetch(request,env){
  try{return await routeRequest(request,env.ASSETS,req=>env.ERP.get(env.ERP.idFromName('sumou-company-v1')).fetch(req))}
  catch(e){console.error('ERP service unavailable',String(e?.message||e).slice(0,200));return new Response(JSON.stringify({error:'Service temporarily unavailable or free quota exceeded. No unconfirmed change should be treated as saved.'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow, noarchive'}})}
 }
}
