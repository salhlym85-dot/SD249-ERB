#!/usr/bin/env node
/* Rebuild the single-file offline ERP (everything inlined) from public/ → dist/ERP_single.html */
'use strict';
const fs=require('fs'), path=require('path');
const PUB=path.join(__dirname,'..','public'), OUT=path.join(__dirname,'..','dist');
let h=fs.readFileSync(path.join(PUB,'index.html'),'utf8');
h=h.replace(/<link rel="stylesheet" href="([^"]+)">/g,(m,f)=>`<style>${fs.readFileSync(path.join(PUB,f),'utf8')}</style>`);
h=h.replace(/<script src="(js\/[^"]+)"><\/script>/g,(m,f)=>`<script>${fs.readFileSync(path.join(PUB,f),'utf8').replace(/<\/script/gi,'<\\/script')}</script>`);
h=h.replace('src="login-assets/sumou-logo.png"','src="data:image/png;base64,'+fs.readFileSync(path.join(PUB,'login-assets/sumou-logo.png')).toString('base64')+'"');
h=h.replace("'login-assets/sumou-invoice.png'",()=>"'data:image/png;base64,"+fs.readFileSync(path.join(PUB,'login-assets/sumou-invoice.png')).toString('base64')+"'");
h=h.replace(/url\("\.\.\/login-assets\/([\w-]+\.(png|jpg))"\)/g,(m,f,ext)=>`url("data:image/${ext==='jpg'?'jpeg':ext};base64,${fs.readFileSync(path.join(PUB,'login-assets',f)).toString('base64')}")`);
fs.mkdirSync(OUT,{recursive:true}); fs.writeFileSync(path.join(OUT,'ERP_single.html'),h);
console.log('Written dist/ERP_single.html ('+(h.length/1024/1024).toFixed(2)+' MB)');
