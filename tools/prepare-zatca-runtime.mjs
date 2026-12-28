import fs from 'node:fs';import path from 'node:path';import vm from 'node:vm';import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {unzipSync} from 'fflate';
const root=fileURLToPath(new URL('../',import.meta.url));
const src=path.join(root,'node_modules','libxml2-wasm'),output=path.join(root,'generated','zatca-runtime'),dest=path.join(output,'vendor');
const SHA=x=>crypto.createHash('sha256').update(x).digest('hex');
if(JSON.parse(fs.readFileSync(src+'/package.json','utf8')).version!=='0.7.2')throw Error('Only pinned libxml2-wasm 0.7.2 supported');
if(SHA(fs.readFileSync(src+'/lib/libxml2raw.mjs'))!=='df6c8801906c0dad66e0da3db8c3849e3e8528246db513de4d4716cb82792d2e'||SHA(fs.readFileSync(src+'/lib/libxml2.mjs'))!=='7934483d3d03d966660707ad143ce302e780c81a773fadc70a02d5ecc1a4214b')throw Error('Unexpected upstream libxml2-wasm code');
fs.mkdirSync(dest,{recursive:true});
for(const n of fs.readdirSync(src+'/lib').filter(n=>n.endsWith('.mjs')))fs.copyFileSync(src+'/lib/'+n,dest+'/'+n);
for(const n of ['LICENSE','LICENSE.libxml2'])fs.copyFileSync(src+'/'+n,dest+'/'+n);
const raw=fs.readFileSync(dest+'/libxml2raw.mjs','utf8');
// Locate and extract the vendor's embedded binary string, evaluating only that literal offline.
const start=raw.indexOf("pa??=ea('")+9;
const end=raw.indexOf("');return a((await sa(c)).instance)",start);
if(start<9||end<0)throw Error('Vendor code does not match expected loader');
const lit=raw.slice(start-1,end+1);
const code=vm.runInNewContext(lit,Object.create(null),{timeout:1000,contextCodeGeneration:{strings:false,wasm:false}});
const wasm=Buffer.from(code,'latin1');
if(wasm.subarray(0,4).toString('hex')!=='0061736d'||SHA(wasm)!=='148c89deb5f8baeaaf0e50c5f6bbe73b1ea7ff74a462f476cb8b03a5102d8332')throw Error('Pinned embedded WASM differs');
fs.writeFileSync(dest+'/libxml2.wasm',wasm);console.log('WASM length',wasm.length,'SHA256',crypto.createHash('sha256').update(wasm).digest('hex'));
// Build callback adapters exactly as Emscripten addFunction would, but once at build-time.
const sigs=['vii','ii','iiii'];
for(const sig of sigs){
 const args=Array.from(sig.slice(1),()=>0x7f);
 const returns=sig[0]==='v'?[]:[0x7f];
 const type=[1,96,args.length,...args,returns.length,...returns];
 fs.writeFileSync(dest+'/callback-'+sig+'.wasm',Buffer.from([0,97,115,109,1,0,0,0,1,type.length,...type,2,7,1,1,101,1,102,0,0,7,5,1,1,102,0,0]));
}
let s=raw.slice(0,start-9)+'return a(new WebAssembly.Instance(compiledWasm,c))'+raw.slice(end+2+";return a((await sa(c)).instance)".length);
function patch(a,b){if(s.split(a).length!==2)throw Error('Unexpected occurrences of '+a.slice(0,40));s=s.replace(a,b)}
patch('async function Module','function Module');
patch('h=globalThis.process?.versions?.node&&"renderer"!=globalThis.process?.type;if(h){const {createRequire:a}=await ((m)=>import(m))("node:module");var require=a(import.meta.url)}','h=false;');
patch('var pa;async function qa(a){return a}\nasync function ra(a){var c=pa;try{var b=await qa(c);return await WebAssembly.instantiate(b,a)}catch(d){t(`failed to asynchronously prepare wasm: ${d}`),C(d)}}async function sa(a){return ra(a)}','');
patch('tb=await (async function(){','tb=(function(){');
patch('if(f.instantiateWasm)return new Promise(b=>{f.instantiateWasm(c,(d,e)=>{b(a(d,e))})});','');
const first=s.indexOf('c=Uint8Array.of(0,97,115,109');
const last=s.indexOf('W.set(b,c);V[b]=W.get(b)',first);
if(first<0||last<0)throw Error('callback body not found');
s=s.slice(0,first)+'if(!callbackModules[c])throw Error("Unsupported callback signature: "+c);c=(new WebAssembly.Instance(callbackModules[c],{e:{f:a}})).exports.f;'+s.slice(last);
s='import compiledWasm from "./libxml2.wasm";\n'+sigs.map(sig=>'import callback_'+sig+' from "./callback-'+sig+'.wasm";').join('\n')+'\nconst callbackModules={'+sigs.map(sig=>sig+':callback_'+sig).join(',')+'};\n'+s;
if(s.includes('await ')||s.includes('new WebAssembly.Module(')||s.includes('WebAssembly.instantiate('))throw Error('dynamic compilation or TLA remains');
fs.writeFileSync(dest+'/libxml2raw.mjs',s);
const lp=dest+'/libxml2.mjs';const l=fs.readFileSync(lp,'utf8');if(!l.includes('const libxml2 = await moduleLoader();'))throw Error('unknown libxml loader');fs.writeFileSync(lp,l.replace('const libxml2 = await moduleLoader();','const libxml2 = moduleLoader();'));

// Extract only exact checksum-pinned files from the repository's unmodified
// OASIS archive. No external schema or network resolution during build.
const manifest=JSON.parse(fs.readFileSync(path.join(root,'server','zatca-ubl-xsd-manifest.json'),'utf8'));
const archive=unzipSync(fs.readFileSync(path.join(root,'third_party','oasis-ubl-2.1-invoice-xsd.zip')));
if(Object.keys(archive).length!==Object.keys(manifest).length)throw Error('Unexpected UBL schema archive entries');
let imports='',entries=[],i=0;
for(const [relative,expected] of Object.entries(manifest)){
 if(!/^xsd\/(common|maindoc)\/[A-Za-z0-9_.-]+\.xsd$/.test(relative))throw Error('Invalid schema manifest path');
 const bytes=archive[relative];if(!bytes||SHA(bytes)!==expected)throw Error('Unverified UBL schema '+relative);
 const target=path.join(output,'schemas',relative);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes);
 imports+='import x'+i+' from "./schemas/'+relative+'";\n';
 entries.push(JSON.stringify([relative,expected]).slice(0,-1)+',x'+i+']');i++;
}
fs.writeFileSync(path.join(output,'schemas.mjs'),imports+'export const xsdEntries=['+entries.join(',')+'];\n');
console.log('Verified and prepared '+i+' OASIS UBL 2.1 schema files for both Node and Worker.');
