// Run explicitly during setup/CI. Source files are verified against the
// SHA-256 manifest before they enter the offline schema directory.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
const dir=process.argv[2];if(!dir)throw Error('Usage: node tools/fetch-zatca-ubl-xsd.mjs <schema-directory>');
const manifest=JSON.parse(readFileSync(new URL('../server/zatca-ubl-xsd-manifest.json',import.meta.url),'utf8'));
const base='https://docs.oasis-open.org/ubl/os-UBL-2.1/';
await Promise.all(Object.entries(manifest).map(async([p,h])=>{
 const r=await fetch(base+p,{signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Schema download failed: '+p);
 const b=Buffer.from(await r.arrayBuffer());if(createHash('sha256').update(b).digest('hex')!==h)throw Error('Schema checksum differs: '+p);
 const dest=join(dir,p);mkdirSync(dirname(dest),{recursive:true});writeFileSync(dest,b);
}));
console.log('Verified '+Object.keys(manifest).length+' OASIS UBL 2.1 schema files.');
