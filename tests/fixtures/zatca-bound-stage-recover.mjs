// Independent process recovery fixture; never accepts production data.
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {rehearseBound386NodeCopy,restoreBoundStageBackup} from '../../tools/zatca/local-386-migration-rehearsal.mjs';
import {openBound386Stage} from '../../tools/zatca/local-bound-386.mjs';
import State from '../../server/state.js';
process.env.NODE_ENV='test';
const input=JSON.parse(readFileSync(0,'utf8')),key=Buffer.from(input.key,'hex'),source=new DatabaseSync(input.sourceFile);
let base,restored,api,clone;
try{
 base=rehearseBound386NodeCopy(source,{isolatedTest:true,erpDirectory:input.sourceERP});openBound386Stage(base,{isolatedTest:true,schemaDir:input.schemaDir});
 restored=restoreBoundStageBackup(base,{key,file:input.backupFile,trustedAnchor:input.trustedAnchor});
 api=openBound386Stage(restored.stage,{isolatedTest:true,schemaDir:input.schemaDir});clone=api.recoveredAccountingClone();
 const before=State.loadState(clone.directory),result=api.applySettlement('sandbox',input.documentId,clone,'synthetic'),after=State.loadState(clone.directory);
 assert.equal(result.status,'LOCAL_TEST_SETTLEMENT_ALREADY_POSTED');assert.equal(after.meta.rev,before.meta.rev);assert.equal(restored.stage.db.prepare('SELECT COUNT(*) AS n FROM zatca_final_advance_settlement_receipts').get().n,1);
 const exported=await api.exportAccountingBackup(clone,{key,output:input.nextBackup});
 console.log(JSON.stringify({status:result.status,erpRevision:after.meta.rev,anchor:exported.anchor,officialClearanceVerified:false}));
}finally{if(api&&clone)api.closeAccountingClone(clone);restored?.cleanup();base?.db.close();source.close();key.fill(0);}
