// Local test only; production wrangler config never references this file.
import {DurableObject} from 'cloudflare:workers';
import {Buffer} from 'node:buffer';
import {ErpEngine} from '../../worker/engine.mjs';
import Monthly from '../../server/monthly-backup-capture.js';
export class MonthlyCaptureTestObject extends DurableObject {
 constructor(ctx,env){super(ctx,env);this.engine=new ErpEngine(ctx.storage,env);}
 async alarm(){return this.engine.alarm();}
 async fetch(req){
  const path=new URL(req.url).pathname;
  if(req.headers.get('x-test-token')!==this.env.TEST_TOKEN)return new Response(null,{status:403});
  if(path==='/alarm-at'){const body=await req.json();await this.engine.monthly.run(body.now);return Response.json({status:this.engine.monthly.status(),alarm:await this.ctx.storage.getAlarm()});}
  if(path==='/seed-volume'){
   const store=this.engine.store;
   store.tx(()=>{const at=new Date().toISOString();for(let i=0;i<10000;i++){
    store.exec('INSERT INTO security(at,action,actor,target,detail) VALUES (?,?,?,?,?)',at,'synthetic-test','synthetic','doc-'+i,'synthetic audit row '+i);
    store.exec('INSERT INTO doc_events VALUES (?,?,?,?,?)','volume-event-'+i,at,'invoices','INV-'+i,JSON.stringify({id:'volume-event-'+i,fixture:true}));
   }});return Response.json({audit:10000,docEvents:10000});
  }
  if(path==='/capture'){
   try{const b=await req.json(),key=Buffer.from(b.key,'base64');const result=Monthly.capture(this.engine.store,b.month,{...b,key});return Response.json(result);}
   catch(e){return Response.json({error:String(e?.message),tables:this.engine.store.rows("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").map(r=>r.name)}, {status:422});}
  }
  if(path==='/pin'){const q=new URL(req.url).searchParams,b=Monthly.readPin(this.engine.store,q.get('month'),Number(q.get('idx')));return b?new Response(b):new Response(null,{status:404});}
  if(path==='/part'){const q=new URL(req.url).searchParams,r=this.engine.store.one('SELECT value FROM monthly_backup_parts WHERE month=? AND idx=?',q.get('month'),Number(q.get('idx')));return r?new Response(r.value):new Response(null,{status:404});}
  return this.engine.fetch(req);
 }
}
export default {fetch(req,env){return env.TEST_DO.get(env.TEST_DO.idFromName('monthly-capture-synthetic-only')).fetch(req)}};
