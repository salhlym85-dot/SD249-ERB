'use strict';

const {canAction}=require('../public/js/access-policy.js');
const CreditNotes=require('../public/js/credit-note-policy');
const {extraCharge}=require('./commercial-integrity.js');
const rows=(data,key)=>Array.isArray(data?.[key])?data[key].filter(Boolean):[];
const byId=(data,key)=>new Map(rows(data,key).map(row=>[row.id,row]));
const num=value=>Number.isFinite(Number(value))?Number(value):0;
const money=value=>Math.round(value*100)/100;
const active=row=>row&&(!row.status||['confirmed','approved','accepted','sent'].includes(row.status));
const delivered=row=>row&&['delivered','pod'].includes(row.status);
const unit=value=>String(value||'EA').trim().toUpperCase();
const sameUnit=(a,b)=>unit(a)===unit(b);
const taxRate=data=>{
 const value=data?.settings?.vatRate;
 return value!=null&&value!==''&&num(value)>=0&&num(value)<=100&&Number.isFinite(Number(value))?Number(value)/100:.15;
};
const sumLines=(lines,tax)=>money(lines.reduce((sum,line)=>{
 const net=money(num(line.qty)*num(line.price));
 return sum+net+(line.cat==='S'?money(net*tax):0);
},0));
const exposureFor=(data,inv)=>inv.creditedBy?0:Math.max(0,money(num(inv.total)-num(inv.paidTrade)-num(inv.paidRet)-CreditNotes.totals(data,inv).total+CreditNotes.refunds(inv).total));
const lineTerms=line=>[line.id,line.itemId,line.qty,line.unit,line.price,line.cat,line.disc,line.listPrice];
const commercialTerms=row=>JSON.stringify([row.customerId,row.total,rows(row,'lines').map(lineTerms)]);
const deliveryTerms=row=>JSON.stringify([row.customerId,row.soId,rows(row,'rows').map(line=>[line.soLineId,line.qty])]);
const priceValue=(value,fallback)=>value!=null&&value!==''&&Number.isFinite(Number(value))&&num(value)>=0&&num(value)<=100?num(value):fallback;

function priceSources(old,today){
 const products=byId(old,'items'),latestCost=new Map(),customerRates=new Map();
 for(const price of rows(old,'custPrices')){
  if(num(price.price)>0&&(!price.validTo||price.validTo>=today))
   customerRates.set(JSON.stringify([price.customerId,price.itemId]),price);
 }
 for(const doc of [...rows(old,'purchaseOrders').filter(active),...rows(old,'bills')]){
  if(!doc.date||doc.date>today)continue;
  for(const line of rows(doc,'lines')){
   if(!line.itemId||num(line.price)<=0)continue;
   const key=JSON.stringify([line.itemId,unit(line.unit)]);
   if((latestCost.get(key)?.date||'')<=doc.date)latestCost.set(key,{date:doc.date,cost:num(line.price)});
  }
 }
 return {products,latestCost,customerRates};
}

function priceFindings(lines,customerId,sources,config){
 const findings=new Set();
 for(const line of lines){
  const price=num(line.price),product=sources.products.get(line.itemId),comparable=product&&sameUnit(product.unit,line.unit);
  const key=JSON.stringify([line.itemId,unit(line.unit)]);
  const rate=sources.customerRates.get(JSON.stringify([customerId,line.itemId]));
  const reference=Math.max(num(line.listPrice),comparable?num(rate?.price||product.price):0);
  if(Math.max(num(line.disc),reference>0?money(100*(reference-price)/reference):0)>config.maxDisc)findings.add('discount');
  const cost=sources.latestCost.get(key)?.cost??(comparable?num(product.cost):0);
  if(cost>0&&(price===0||money(100*(price-cost)/price)<config.minMargin))findings.add('margin');
 }
 return [...findings];
}

function assessSalesChanges(next,old,user,today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Riyadh'})){
 const issues=[],approvals=[],cfg=old.settings?.g1||{};
 const config={maxDisc:priceValue(cfg.maxDisc,10),minMargin:priceValue(cfg.minMargin,10)};
 const canApprove=canAction(user,'sales','approve'),tax=taxRate(old);
 const customers=byId(old,'customers'),nextCustomers=byId(next,'customers');
 const exposures=new Map(),overdue=new Set();
 let sources;
 if(!canApprove){
  for(const customer of nextCustomers.values()){
   if(num(customer.creditLimit)!==num(customers.get(customer.id)?.creditLimit))
    issues.push({code:'sales_credit_limit_permission',ref:customer.id,detail:'Sales approval permission is required to change a customer credit limit.'});
  }
  if(JSON.stringify(rows(next,'custPrices'))!==JSON.stringify(rows(old,'custPrices')))
   issues.push({code:'sales_customer_rate_permission',ref:'custPrices',detail:'Sales approval permission is required to change negotiated customer prices.'});
 }
 const salesOrders=byId(next,'salesOrders');
 for(const inv of rows(old,'invoices')){
  const open=exposureFor(old,inv);
  if(!open)continue;
  exposures.set(inv.customerId,money((exposures.get(inv.customerId)||0)+open));
  if(inv.due&&inv.due<today)overdue.add(inv.customerId);
 }
 function review(record,kind,lines,{price=true,invoice=false,total=0}={}){
  if(!record.customerId)return;
  const findings=price&&lines.length?priceFindings(lines,record.customerId,sources??=priceSources(old,today),config):[];
  const current=exposures.get(record.customerId)||0,amount=Math.max(num(total),sumLines(lines,tax));
  const customer=customers.get(record.customerId)||nextCustomers.get(record.customerId);
  const limit=num(customer?.creditLimit);
  if(limit>0&&money(current+amount)>limit)findings.push('credit_limit');
  if(overdue.has(record.customerId))findings.push('overdue');
  if(invoice)exposures.set(record.customerId,money(current+amount));
  if(!findings.length)return;
  const creditBlocked=(invoice&&findings.includes('credit_limit'))||
   cfg.creditMode==='block'&&findings.some(finding=>finding==='credit_limit'||finding==='overdue');
  const ref=record.id||record.no;
  if(creditBlocked){issues.push({code:'sales_credit_block',ref,detail:'Customer credit controls block this transaction. Review the credit limit and overdue balances.'});return;}
  if(!canApprove){issues.push({code:'sales_review_required',ref,detail:'A sales approver must review the price, margin or customer credit before this transaction can proceed.'});return;}
  approvals.push({kind,ref,checks:findings});
 }
 for(const [key,label] of [['quotations','quotation'],['salesOrders','sales_order']]){
  const before=byId(old,key);
  for(const record of rows(next,key)){
   const prior=before.get(record.id);
   if(active(record)&&(!active(prior)||commercialTerms(prior)!==commercialTerms(record)))
    review(record,label,rows(record,'lines'),{total:record.total});
  }
 }
 const beforeDeliveries=byId(old,'deliveryNotes');
 for(const note of rows(next,'deliveryNotes')){
  const prior=beforeDeliveries.get(note.id),order=salesOrders.get(note.soId);
  if(!order||!delivered(note)||delivered(prior)&&deliveryTerms(prior)===deliveryTerms(note))continue;
  const orderLines=byId(order,'lines');
  const lines=rows(note,'rows').flatMap(line=>{
   const source=orderLines.get(line.soLineId);
   return source?[{...source,qty:line.qty}]:[];
  });
  review(note,'delivery_note',lines,{price:false});
 }
 const beforeInvoices=byId(old,'invoices');
 for(const invoice of rows(next,'invoices')){
  if(beforeInvoices.has(invoice.id))continue;
  if(invoice.irn&&(invoice.creditedBy||num(invoice.paidTrade)!==0||num(invoice.paidRet)!==0||rows(invoice,'payments').length))
   issues.push({code:'sales_new_invoice_settlement',ref:invoice.id,detail:'Issue the invoice first, then record any separate receipt, allocation or credit note.'});
  const order=salesOrders.get(invoice.soId),orderLines=byId(order,'lines'),lines=rows(invoice,'lines');
  if(order&&lines.some(line=>{
   if(extraCharge(line))return false;
   const source=orderLines.get(line.soLineId);
   return !source||num(line.price)!==num(source.price)||!sameUnit(line.unit,source.unit)||line.cat!==source.cat||String(line.itemId||'')!==String(source.itemId||'');
  })){
   issues.push({code:'sales_invoice_terms',ref:invoice.id,detail:'Invoice line pricing, units and tax category must match the linked sales order.'});
  }
  review(invoice,'invoice',lines,{price:!order,invoice:true,total:invoice.total});
 }
 return {issues,approvals};
}

module.exports={assessSalesChanges};
