'use strict';
// Browser test only: local HTTP bridge into the exact Worker router and SQLite engine.
const http=require('node:http'),path=require('node:path'),{Readable}=require('node:stream');
const promise=import('./free-sqlite-adapter.mjs').then(({harness})=>harness(path.join(process.env.DATA_DIR,'free.sqlite'),path.resolve(__dirname,'../public'),process.env.ERP_SETUP_TOKEN));
let instance;promise.then(h=>instance=h);
const server=http.createServer(async(req,res)=>{
 try{
  const h=await promise,origin='http://'+req.headers.host,method=req.method;
  const input=new Request(origin+req.url,{method,headers:req.headers,...(['GET','HEAD'].includes(method)?{}:{body:Readable.toWeb(req),duplex:'half'})});
  const r=await h.fetch(input);res.writeHead(r.status,Object.fromEntries(r.headers.entries()));if(!r.body)res.end();else Readable.fromWeb(r.body).pipe(res);
 }catch(e){console.error(e);if(!res.headersSent)res.writeHead(500);res.end('Test bridge failure')}
});
const close=server.close.bind(server);server.close=function(...args){instance?.close();return close(...args)};
module.exports={server};
