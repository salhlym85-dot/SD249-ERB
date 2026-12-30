'use strict';
/* Arabic amount in words: the counted word after thousands and millions (owner, 30 Dec 2026). */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(path.resolve(__dirname,'../public/js/app/14-print-layouts.js'),'utf8');
const pick=src.slice(src.indexOf('const _A1='),src.indexOf('/* Saudi Riyal symbol'));
const words=vm.runInNewContext(pick+';amountWordsAR');
const tail=' ريال سعودي فقط لا غير';
for(const [n,w] of [
 [140300,'مائة وأربعون ألفًا وثلاثمائة'],[78000,'ثمانية وسبعون ألفًا'],[11000,'أحد عشر ألفًا'],[25000000,'خمسة وعشرون مليونًا'],
 [1000,'ألف'],[3000,'ثلاثة آلاف'],[10000,'عشرة آلاف'],[105000,'مائة و خمسة آلاف'.replace('و ','و')],[100000,'مائة ألف'],[300000,'ثلاثمائة ألف'],
 [200000,'مائتا ألف'],[200,'مائتا'],[1200,'ألف ومائتا'],[2000,'ألفا'],[2000000,'مليونا'],[2500,'ألفان وخمسمائة'],[202000,'مائتان واثنان ألف'],[15,'خمسة عشر']])
 assert.equal(words(n),w+tail,String(n));
assert.equal(words(11500.25),'أحد عشر ألفًا وخمسمائة ريال سعودي وخمسة وعشرون هللة فقط لا غير');
console.log('PASS Arabic amount in words');
