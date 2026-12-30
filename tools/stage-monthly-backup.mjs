#!/usr/bin/env node
/* Read-only in-memory review. No plaintext disk output, network or live restore. */
import fs from 'node:fs';
import path from 'node:path';
import {stageMonthlyBackup} from '../server/monthly-backup-stage.mjs';
import RecoveryKey from '../server/monthly-backup-recovery-key.js';
const [folder,keyFile,anchor]=process.argv.slice(2);
if(!folder||!keyFile||!/^[a-f0-9]{64}$/.test(anchor||'')||!process.stdin.isTTY){
 console.error('Usage: node tools/stage-monthly-backup.mjs PACKAGE_FOLDER ENCRYPTED_RECOVERY_KEY TRUSTED_MANIFEST_SHA256 (interactive protected passphrase prompt)');process.exit(1);
}
const pass=await new Promise((resolve,reject)=>{
 let value='';process.stderr.write('Recovery key passphrase (hidden): ');
 const cleanup=()=>{process.stdin.setRawMode(false);process.stdin.pause();process.stdin.removeListener('data',read);process.stderr.write('\n');};
 function read(buffer){for(const c of buffer.toString('utf8')){if(c==='\u0003'){cleanup();reject(Error('Cancelled'));return;}if(c==='\r'||c==='\n'){cleanup();resolve(value);return;}if(c==='\u007f'||c==='\b')value=value.slice(0,-1);else value+=c;}}
 process.stdin.setRawMode(true);process.stdin.resume();process.stdin.on('data',read);
});
try{
 const privateKey=RecoveryKey.openRecoveryKey(fs.readFileSync(keyFile),pass);
 const stage=stageMonthlyBackup(fs.readFileSync(path.join(folder,'manifest.json')),{expectedHash:anchor,privateKey,readPart:i=>fs.readFileSync(path.join(folder,'part-'+i+'.enc')),readPinned:i=>fs.readFileSync(path.join(folder,'pin-'+i+'.enc'))});
 try{console.log(JSON.stringify(stage.result,null,2));}finally{stage.close();}
}catch(e){console.error('ISOLATED STAGE STOPPED: '+String(e.message).replace(/[\r\n]/g,' ').slice(0,200));process.exitCode=1;}
