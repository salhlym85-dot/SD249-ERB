'use strict';
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const assert=require('node:assert/strict');
if(process.platform!=='linux'){
 console.log('SKIPPED: Simulation native host diagnostic requires Linux/WSL2; run it there.');
 process.exit(0);
}
const file=path.join(__dirname,'../tools/zatca/pkcs11-provider/test_simulation_host_preflight.py');
const run=spawnSync('python3',['-B',file],{encoding:'utf8',timeout:20000});
assert.equal(run.status,0,run.error?.message||run.stderr);
assert.match(run.stdout,/private prerequisites only, all readiness gates false PASS/);
assert.match(run.stdout,/actual (filesystem detected: prerequisite candidate only|ephemeral filesystem rejected) PASS/);
console.log(run.stdout.trim());
