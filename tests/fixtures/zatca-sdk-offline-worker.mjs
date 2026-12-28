// TEST ONLY. Never imported by worker/index.mjs or production wrangler config.
import {invoiceHash,validate} from '../../worker/zatca-runtime-provider.mjs';
export default {async fetch(request){
 if(request.method!=='POST')return new Response('Not found',{status:404});
 try{
  const {xml}=await request.json();
  const schema=validate(xml);
  return Response.json({schema:schema.status,hash:invoiceHash(xml)});
 }catch(e){return Response.json({error:String(e?.message||'invalid')},{status:422});}
}};
