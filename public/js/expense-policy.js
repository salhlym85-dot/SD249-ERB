(function(root){
 'use strict';
 const categories={
  'MOB & DEMOB':['Mob & Demobilization','نقل المعدات وإعادتها'],WSH:['Car Wash','غسيل السيارات'],
  EXP_GEN:['Expenses','مصروفات عامة'],CLN:['Cleaning Supplies','مستلزمات النظافة'],
  OE:['Office Expenses','مصروفات المكتب'],FUL:['Fuel','الوقود'],
  travel:['Travel','السفر'],accommodation:['Accommodation','السكن'],meals:['Meals','الوجبات'],other:['Other','أخرى']
 };
 function eligible(a){return a?.type==='expense'&&a.active!==false&&!a.disabled&&!a.archived&&!a.isGroup}
 function account(data,key){
  const code=data.settings?.expenseAccounts?.[key];
  return Object.hasOwn(categories,key)&&code&&data.coa?.some(a=>a.code===code&&eligible(a))?code:null;
 }
 const api={categories,eligible,account};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 else root.ExpensePolicy=api;
})(globalThis);
