/* Shared ordinary ERP credit-note planning. This is not the controlled
 * ZATCA Phase 2 service; financial adjustments never move goods or reopen
 * fulfilled orders. All rounding and caps refer to the immutable invoice. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.CreditNotePolicy=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const arr=v=>Array.isArray(v)?v:[];
 const fail=m=>{throw Error(m);};
 const mode='financial-adjustment-v1';
 const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
 const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'});
 const amount=(v,places)=>{const m=/^(\d{1,13})(?:\.(\d+))?$/.exec(String(v));if(!m||(m[2]||'').length>places)fail('Invalid credit quantity, price or monetary amount');return BigInt(m[1]+(m[2]||'').padEnd(places,'0'));};
 const cents=v=>amount(v,2),quantity=v=>amount(v,4),price=v=>amount(v,6),round=(n,d)=>(n+d/2n)/d;
 const safe=n=>{if(n>BigInt(Number.MAX_SAFE_INTEGER)||n<0n)fail('Credit amount exceeds safe monetary range');return Number(n);};
 const money=n=>safe(n)/100;
 const matching=(data,inv)=>arr(data?.creditNotes).filter(n=>n?.origIrn===inv.no||n?.originalInvoiceId===inv.id);
 const notes=(data,inv,asOf='9999-12-31')=>matching(data,inv).filter(n=>n.correctionMode===mode&&(n.date||n.issueDate)<=asOf);
 const eligible=(data,inv)=>!!inv&&!inv.creditedBy&&!inv.localFiscalTestOnly&&!arr(data.fiscalNoteAdjustments).some(n=>n?.originalInvoiceId===inv.id)&&!arr(data.fiscalPostingReceipts).some(n=>n?.invoiceId===inv.id)&&!matching(data,inv).some(n=>n.correctionMode!==mode);
 function taxPercent(inv,l){
  if(!['S','Z','E','O'].includes(l.cat))fail('Unknown original VAT category');
  if(l.cat!=='S'){if(cents(l.vat)!==0n)fail('Original VAT needs reconciliation');return 0n;}
  const m=/<cac:TaxCategory><cbc:ID>S<\/cbc:ID><cbc:Percent>(\d+(?:\.\d{1,2})?)<\/cbc:Percent>/.exec(inv.xml||'');
  const rate=amount(m?m[1]:15,2);
  if(rate>10000n||round(cents(l.net)*rate,10000n)!==cents(l.vat))fail('Original VAT rate needs reconciliation before correction');
  return rate;
 }
 function remaining(data,inv,asOf='9999-12-31'){
  const used=arr(inv.lines).map(()=>({net:0n,vat:0n}));
  let gross=0n,ret=0n;
  for(const n of notes(data,inv,asOf)){
   for(const l of arr(n.lines)){
    const u=used[l.originalLineIndex];if(!u)fail('Incorrect original invoice line reference');
    u.net+=cents(l.net);u.vat+=cents(l.vat);
   }
   gross+=cents(n.total);ret+=cents(n.ret||0);
  }
  return {lines:arr(inv.lines).map((l,i)=>{const net=cents(l.net)-used[i].net,vat=cents(l.vat)-used[i].vat;if(net<0n||vat<0n)fail('Prior credit exceeds the original line');return {index:i,net:money(net),vat:money(vat),usedNet:money(used[i].net),usedVat:money(used[i].vat)};}),total:money(cents(inv.total)-gross),credited:money(gross),retained:money(ret)};
 }
 function plan(data,inv,request,{allowEmpty=false,allowFuture=false,allowBackdate=false}={}){
  if(!eligible(data,inv))fail('Original invoice is not eligible for ordinary financial correction');
  if(!request||!date(request.date)||request.date<(inv.date||inv.issueDate)||!allowFuture&&request.date>today())fail('Credit note date must be between invoice date and today');
  if(arr(data.invoices).filter(x=>x?.no===inv.no).length>1)fail('Duplicate original invoice number needs reconciliation');
  const originals=arr(inv.lines);
  const origNet=originals.reduce((n,l)=>n+cents(l.net),0n),origVat=originals.reduce((n,l)=>n+cents(l.vat),0n);
  if(origNet!==cents(inv.net)||origVat!==cents(inv.vat)||origNet+origVat!==cents(inv.total))fail('Original invoice totals need reconciliation before correction');
  const previous=notes(data,inv);
  if(!allowBackdate&&previous.some(n=>(n.date||n.issueDate)>request.date))fail('Credit note date precedes an existing correction');
  if(!Array.isArray(request.rows)||request.rows.length>arr(inv.lines).length)fail('Select original invoice lines only');
  const rem=remaining(data,inv),seen=new Set(),rows=[],byCat=Object.fromEntries(['S','Z','E','O'].map(c=>[c,{taxable:0,vat:0}]));
  let net=0n,vat=0n;
  for(const row of request.rows){
   if(!row||!Number.isInteger(row.originalLineIndex)||seen.has(row.originalLineIndex))fail('Each original invoice line can be selected only once');
   const i=row.originalLineIndex,l=inv.lines[i];if(!l)fail('Invalid original invoice line');
   seen.add(i);
   const q=quantity(row.qty),p=price(row.price),origQ=quantity(l.qty),origP=price(l.price);
   if(q<=0n||q>origQ||p<=0n||p>origP)fail('Credit quantity or price exceeds original invoice line');
   if(p===origP){
     // Full original-rate quantity adjustments may not collectively credit
     // more units than originally invoiced. Reduced-rate rows are explicitly
     // financial per-unit price corrections, constrained by value instead.
     const past=previous.flatMap(n=>arr(n.lines)).filter(x=>x.originalLineIndex===i&&price(x.price)===origP).reduce((a,x)=>a+quantity(x.qty),0n);
     if(past+q>origQ)fail('Credit quantity exceeds the remaining original quantity');
   }
   const n=round(q*p,100000000n); // four quantity decimals × six price decimals → cents
   const cap=cents(rem.lines[i].net),remainTax=cents(rem.lines[i].vat);
   if(n<=0n||n>cap)fail('Credit exceeds the remaining original line amount');
   const rate=taxPercent(inv,l),used=cents(rem.lines[i].usedNet),oldTax=cents(rem.lines[i].usedVat);
   const tax=n===cap?remainTax:round((used+n)*rate,10000n)-oldTax;
   if(tax<0n||tax>remainTax||((tax-round(n*rate,10000n))>1n||(round(n*rate,10000n)-tax)>1n))fail('Credit VAT exceeds the remaining original line tax');
   const out={...l,originalLineIndex:i,qty:safe(q)/10000,price:safe(p)/1000000,net:money(n),vat:money(tax),taxPercent:Number(rate)/100};
   rows.push(out);net+=n;vat+=tax;
   const cat=byCat[l.cat];cat.taxable=money(cents(cat.taxable)+n);cat.vat=money(cents(cat.vat)+tax);
  }
  if(!rows.length&&!allowEmpty)fail('Select at least one original invoice line');
  const total=net+vat;
  if(total>cents(rem.total))fail('Credit exceeds the remaining original invoice total');
  const origTotal=cents(inv.total),origRet=cents(inv.ret||0);
  const ret=origTotal?round((cents(rem.credited)+total)*origRet,origTotal)-cents(rem.retained):0n;
  if(ret<0n||ret>total)fail('Credit retention exceeds remaining retention');
  return {rows,byCat,net:money(net),vat:money(vat),total:money(total),ret:money(ret),retPct:inv.retPct||0};
 }
 function totals(data,inv,asOf='9999-12-31'){
  let net=0n,vat=0n,ret=0n;
  for(const n of notes(data,inv,asOf)){net+=cents(n.net);vat+=cents(n.vat);ret+=cents(n.ret||0);}
  return {net:money(net),vat:money(vat),ret:money(ret),total:money(net+vat),trade:money(net+vat-ret)};
 }
 function refunds(inv,asOf='9999-12-31'){
  let trade=0n,ret=0n;
  for(const r of arr(inv?.refunds).filter(r=>r.mode===mode&&r.date<=asOf)){trade+=cents(r.trade);ret+=cents(r.retention);}
  return {trade:money(trade),retention:money(ret),total:money(trade+ret)};
 }
 function balance(data,inv){
  const c=totals(data,inv),r=refunds(inv);
  const trade=Number(cents(inv.total)-cents(inv.ret||0)-cents(inv.paidTrade||0)-cents(c.trade)+cents(r.trade))/100;
  const retention=Number(cents(inv.ret||0)-cents(inv.paidRet||0)-cents(c.ret)+cents(r.retention))/100;
  return {trade,retention,total:Math.round((trade+retention)*100)/100};
 }
 function journal(inv,p){
  const acc=new Map();
  for(const l of p.rows){if(!l.account||['1200','1210','2100'].includes(String(l.account)))fail('Original invoice account needs reconciliation');acc.set(String(l.account),(acc.get(String(l.account))||0n)+cents(l.net));}
  const jr=[...acc].map(([account,n])=>({account,debit:money(n),credit:0,partner:''}));
  if(p.vat)jr.push({account:'2100',debit:p.vat,credit:0,partner:''});
  const trade=money(cents(p.total)-cents(p.ret));if(trade)jr.push({account:'1200',debit:0,credit:trade,partner:inv.customerId});
  if(p.ret)jr.push({account:'1210',debit:0,credit:p.ret,partner:inv.customerId});
  return jr;
 }
 return Object.freeze({mode,eligible,matching,notes,remaining,plan,totals,refunds,balance,journal,date,today,cents});
});
