/* Read-only report math for server-owned posted fiscal adjustments.
 * Never treats a reservation, rejected, uncertain or unposted document as an
 * accounting note. This increment only has isolated test postings; no live
 * clearance, printing or customer delivery capability is added. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.FiscalNoteReport=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const arr=x=>Array.isArray(x)?x:[];
 const kinds=new Set(['381','383']),cats=['S','Z','E','O'],cache=new WeakMap();
 const cents=x=>{const m=/^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(String(x));if(!m)throw Error('Invalid posted fiscal note money');const n=Number(m[1])*100+Number((m[2]||'').padEnd(2,'0'));if(!Number.isSafeInteger(n))throw Error('Fiscal note amount exceeds safe range');return n;};
 const safe=n=>{if(!Number.isSafeInteger(n))throw Error('Fiscal note report exceeds safe range');return n;};
 const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x);
 const sign=x=>x.documentType==='381'?-1:1;
 const inRange=(d,from,to)=>(!from||d>=from)&&(!to||d<=to);
 function index(data){
  const input=data?.fiscalNoteAdjustments;if(input===undefined)return {rows:[],invoice:new Map(),customer:new Map()};
  if(!Array.isArray(input))throw Error('Invalid posted fiscal note collection');
  const hit=cache.get(input);if(hit&&hit.length===input.length)return hit;
  const seen=new Set(),out=[],invoice=new Map(),customer=new Map();
  const add=(m,k,v)=>{if(!m.has(k))m.set(k,[]);m.get(k).push(v);};
  for(const n of input){
   if(!n||!kinds.has(n.documentType)||n.localFiscalTestOnly!==true||!n.id||!n.jeId||!n.originalInvoiceId||!n.customerId||!date(n.date)||seen.has(n.id))throw Error('Invalid or duplicate posted fiscal adjustment');
   const total=cents(n.total),net=cents(n.net),vat=cents(n.vat),ret=cents(n.ret??0);
   if(total!==safe(net+vat)||total<=0||ret>total)throw Error('Fiscal adjustment totals do not reconcile');
   seen.add(n.id);out.push(n);add(invoice,n.originalInvoiceId,n);add(customer,n.customerId,n);
  }
  const result={length:input.length,rows:out,invoice,customer};cache.set(input,result);return result;
 }
 function rows(data){return index(data).rows;}
 function forInvoice(data,invoice,asOf='9999-12-31'){
  const id=typeof invoice==='string'?invoice:invoice?.id;
  const notes=arr(index(data).invoice.get(id));
  if(typeof invoice!=='string'&&notes.some(n=>n.customerId!==invoice?.customerId))throw Error('Fiscal adjustment customer differs from original invoice');
  return notes.filter(n=>n.date<=asOf);
 }
 function delta(data,invoice,asOf='9999-12-31'){
  let trade=0,retention=0,net=0,vat=0;
  for(const n of forInvoice(data,invoice,asOf)){
   const s=sign(n),r=cents(n.ret??0);trade=safe(trade+s*(cents(n.total)-r));retention=safe(retention+s*r);net=safe(net+s*cents(n.net));vat=safe(vat+s*cents(n.vat));
  }
  return {trade:trade/100,retention:retention/100,total:safe(trade+retention)/100,net:net/100,vat:vat/100};
 }
 function statement(data,customerId){
  return arr(index(data).customer.get(customerId)).map(n=>({date:n.date,type:n.documentType==='381'?'Credit note':'Debit note',ref:n.no,desc:n.correctionReason||'',jeId:n.jeId,debit:n.documentType==='383'?cents(n.total)/100:0,credit:n.documentType==='381'?cents(n.total)/100:0}));
 }
 function taxRows(data,from,to){
  const valid=[],invalid=[];
  for(const n of rows(data).filter(n=>inRange(n.date,from,to))){
   try{
    if(!Array.isArray(n.taxBreakdown)||!n.taxBreakdown.length)throw Error('Fiscal tax breakdown absent');
    const byCat=Object.fromEntries(cats.map(c=>[c,{taxable:0,vat:0}]));
    let net=0,vat=0;
    for(const b of n.taxBreakdown){
     if(!b||!cats.includes(b.category))throw Error('Invalid fiscal tax category');
     const base=cents(b.taxable),tax=cents(b.vat);net=safe(net+base);vat=safe(vat+tax);
     byCat[b.category].taxable=safe(byCat[b.category].taxable+base);byCat[b.category].vat=safe(byCat[b.category].vat+tax);
    }
    if(net!==cents(n.net)||vat!==cents(n.vat))throw Error('Fiscal tax category totals differ');
    valid.push({id:n.id,date:n.date,sign:sign(n),byCat:Object.fromEntries(cats.map(c=>[c,{taxable:byCat[c].taxable/100,vat:byCat[c].vat/100}]))});
   }catch(e){invalid.push(n.id);}
  }
  return {valid,invalid};
 }
 function refundDelta(invoice,asOf='9999-12-31'){
  if(!invoice?.localFiscalTestOnly)return {trade:0,retention:0,total:0};
  let trade=0,retention=0;
  for(const r of arr(invoice?.fiscalRefunds)){if(!date(r.date)||cents(r.trade)+cents(r.retention)!==cents(r.amount))throw Error('Fiscal credit refund totals differ');
   if(r.date<=asOf){trade=safe(trade+cents(r.trade));retention=safe(retention+cents(r.retention));}}
  return {trade:trade/100,retention:retention/100,total:safe(trade+retention)/100};
 }
 // Actual isolated accounting tax-point marker only. Never a 386 invoice,
 // authority clearance, customer-deliverable document or an unissued plan.
 function advanceRows(data,requireJournal=false){
  const input=data?.fiscalAdvanceRecognitions;if(input===undefined)return {valid:[],invalid:[]};
  if(!Array.isArray(input))return {valid:[],invalid:['invalid-advance-collection']};
  const seen=new Set(),sourceIds=new Set(),receiptIds=new Set(),valid=[],invalid=[];
  for(const a of input){try{
   if(!a||a.mode!=='LOCAL_TEST_ONLY'||a.officialClearanceVerified!==false||!a.id||!a.sourceId||!a.receiptId||!a.customerId||!date(a.taxPoint)||seen.has(a.id)||sourceIds.has(a.sourceId)||receiptIds.has(a.receiptId))throw Error('Invalid or duplicate advance VAT recognition');
   const net=cents(a.net),vat=cents(a.vat),gross=cents(a.gross),rate=cents(a.rate);
   const exact=Number((BigInt(net)*BigInt(rate)+5000n)/10000n);
   if(net<=0||rate<=0||safe(net+vat)!==gross||vat!==exact||!!a.journalId!==(vat>0))throw Error('Invalid advance VAT amounts');
   if(requireJournal||Array.isArray(data.journal)&&data.journal.length){
    const matching=arr(data.journal).filter(j=>j.id===a.journalId);
    if(vat){const j=matching[0],lines=arr(j?.lines);if(matching.length!==1||j.source!=='ZATCA-LOCAL-ADV-VAT'||j.date!==a.taxPoint||j.reversedBy||j.reversalOf||lines.length!==2||!lines.some(l=>l.account==='2290'&&l.partner===a.customerId&&cents(l.debit)===vat&&cents(l.credit)===0)||!lines.some(l=>l.account==='2100'&&cents(l.credit)===vat&&cents(l.debit)===0))throw Error('Advance VAT journal differs');}
   }
   seen.add(a.id);sourceIds.add(a.sourceId);receiptIds.add(a.receiptId);valid.push(a);
  }catch(e){invalid.push(a?.id||'invalid-advance');}}
  return {valid,invalid};
 }
 function advanceTaxRows(data,from,to){const r=advanceRows(data,true);return {valid:r.valid.filter(a=>inRange(a.taxPoint,from,to)).map(a=>({id:a.id,date:a.taxPoint,sign:1,byCat:{S:{taxable:cents(a.net)/100,vat:cents(a.vat)/100}}})),invalid:r.invalid};}
 function advanceStatement(data,customerId){return advanceRows(data).valid.filter(a=>a.customerId===customerId&&cents(a.vat)>0).map(a=>({date:a.taxPoint,type:'Journal entry',ref:a.id,desc:'Advance VAT tax point (local test, not a tax invoice)',jeId:a.journalId,debit:cents(a.vat)/100,credit:0}));}
 return Object.freeze({rows,forInvoice,delta,statement,taxRows,refundDelta,advanceRows,advanceTaxRows,advanceStatement,sign,cents});
});
