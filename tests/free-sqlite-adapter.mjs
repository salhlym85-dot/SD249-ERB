import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { ErpEngine } from '../worker/engine.mjs';
import { routeRequest } from '../worker/router.mjs';

// Emulates only the documented Durable Object SQLite APIs, with a real SQLite file.
// Cloudflare edge execution still requires the remote smoke tests in DEPLOY_FREE_AR.md.
export function sqliteStorage(filename){
 const db=new DatabaseSync(filename);db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
 const storage={db,failChunk:false,sql:{exec(query,...params){
  if(storage.failChunk&&/^INSERT INTO chunks/i.test(query)){storage.failChunk=false;throw Error('injected storage failure')}
  const stmt=db.prepare(query),p=params.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);
  let rows;if(/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query))rows=stmt.all(...p);else{stmt.run(...p);rows=[];}
  return {toArray:()=>rows,one:()=>{if(rows.length!==1)throw Error('Expected one row');return rows[0]},[Symbol.iterator]:()=>rows[Symbol.iterator]()};
 }},
 transactionSync(fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();if(r&&typeof r.then==='function')throw Error('Async transaction');db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}},
 close(){db.close()}};
 return storage;
}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml'};
export function assetsFor(dir){
 const root=path.resolve(dir);
 return {async fetch(req){const fp=path.resolve(root,'.'+new URL(req.url).pathname);if(!fp.startsWith(root+path.sep)||!fs.existsSync(fp)||!fs.statSync(fp).isFile())return new Response('Not found',{status:404});return new Response(req.method==='HEAD'?null:fs.readFileSync(fp),{headers:{'Content-Type':mime[path.extname(fp)]||'application/octet-stream'}})}};
}
export function harness(filename,publicDir,setupToken){
 const storage=sqliteStorage(filename),engine=new ErpEngine(storage,{ERP_SETUP_TOKEN:setupToken}),assets=assetsFor(publicDir);
 return {storage,engine,fetch:req=>routeRequest(req,assets,r=>engine.fetch(r)),close:()=>storage.close()};
}
