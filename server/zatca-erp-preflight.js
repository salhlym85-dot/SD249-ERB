'use strict';
// Read-only adapter for actual persisted ERP draft records, never client
// supplied seller/amount snapshots. The Phase 1 workflow is not activated
// or altered. Calculation mismatches are surfaced, not silently corrected.
const {checkSeller,checkBuyer,normalizeParty}=require('./zatca-validation');
const {calculate,compareTotals,decimal,rounded}=require('./zatca-money');
const str=x=>typeof x==='string'||typeof x==='number'?String(x).trim():'';
const list=x=>Array.isArray(x)?x:[];
const issue=(field,rule,en,ar)=>({field,rule,en,ar});
const dateOk=x=>/^\d{4}-\d{2}-\d{2}$/.test(x||'')&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const err=(status,message)=>Object.assign(Error(message),{code:status});
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);
const units=Object.freeze({EA:'EA',HOURLY:'HUR',DAILY:'DAY',WEEKLY:'WEE',MONTHLY:'MON',MINUTES:'MIN',MTR:'MTR',M2:'MTK',M3:'MTQ',MM:'MMT',CM:'CMT',KM:'KMT',KG:'KGM',TON:'TNE',G:'GRM',LB:'LBR',OZ:'ONZ',LTR:'LTR',ML:'MLT',IN:'INH',FT:'FOT',YD:'YRD',MI:'SMI',FT2:'FTK',IN3:'INQ',FT3:'FTQ',FLOZ_US:'OZA',QT_US:'QT',GAL_US:'GLL',KWH:'KWH',PCS:'PCE',DOZENS:'DZN',SET:'SET',HR:'HUR',H:'HUR',HRS:'HUR',HOUR:'HUR',HOURS:'HUR',DAY:'DAY',DAYS:'DAY',WEEK:'WEE',MONTH:'MON'});
const unitSet=new Set(Object.values(units));
function unit(v){const t=str(v).toUpperCase();return units[t]|| (unitSet.has(t)?t:'');}
function profile(record,seller){
 const z=record?.zatcaProfile||{},idScheme=str(z.idScheme)||(record?.crn?'CRN':''),idNumber=str(z.idNumber)||(idScheme==='CRN'?str(record?.crn):'');
 const p={name:seller?record?.nameAr||record?.nameEn:record?.nameAr||record?.name,vatNo:record?.vatNo,street:str(z.street)||(seller?record?.street:''),city:record?.city,postal:str(z.postal)||(seller?record?.postal:''),building:z.building,district:z.district,additional:z.additional,region:z.region,country:z.country,idScheme,idNumber};
 // Explicit registration status is independent of number format and is
 // never presented as official verification. Legacy VAT IDs imply only
 // that a Saudi number was supplied, not government verification.
 if(z.vatRegistered==='yes'||z.vatRegistered==='no')p.vatRegistered=z.vatRegistered==='yes';
 return normalizeParty(p);
}
function prepare(data,kind,id,revision){
 if(!data)throw err(404,'Company data not initialized');
 if(typeof id!=='string'||!id||id.length>200||!['so','direct'].includes(kind))throw err(400,'Invalid draft reference');
 const draft=list(kind==='so'?data.invoiceDrafts:data.directInvoiceDrafts).find(x=>x?.id===id);
 if(!draft)throw err(404,'Saved invoice draft not found');
 const errors=[],bad=(field,rule,en,ar)=>errors.push(issue(field,rule,en,ar));
 const header=draft.zatcaDraft||{},transaction=str(header.transaction);
 let so,customerId,sourceLines=[],baseLineCount=0;
 if(kind==='direct'){customerId=draft.customerId;sourceLines=list(draft.lines);}
 else{
  so=list(data.salesOrders).find(x=>x?.id===draft.soId);
  if(!so)bad('order','ERP_ORDER','Sales order no longer exists','أمر البيع غير موجود');
  else {
   customerId=so.customerId;
   if(so.cancelled||so.status==='cancelled'||(so.status&&!['confirmed','approved','accepted','sent'].includes(so.status)))bad('order','ERP_ORDER','Sales order must be confirmed','يجب تأكيد أمر البيع');
   const qtys=draft.qtys&&typeof draft.qtys==='object'&&!Array.isArray(draft.qtys)?draft.qtys:{};
   for(const k of Object.keys(qtys))if(!list(so.lines).some(l=>l?.id===k))bad('lines','ERP_ORDER_LINE','Draft contains a line no longer on the order','تحتوي المسودة على بند لم يعد موجودًا في أمر البيع');
   // Remaining quantities are compared in the ERP's four-place quantity
   // representation, with no uncontrolled float arithmetic in fiscal totals.
   for(const l of list(so.lines)){
    if(!l||typeof l!=='object'||!l.id){bad('lines','ERP_ORDER_LINE','Invalid order line','بند أمر بيع غير صحيح');continue;}
    if(!own(qtys,l.id))continue;
    try{
     const want=rounded(decimal(qtys[l.id],'quantity',4),4);
     const ordered=rounded(decimal(l.qty,'ordered',4),4),used=rounded(decimal(l.invoicedQty??0,'invoiced',4),4);
     if(want>ordered-used)bad('lines','ERP_QUANTITY','Draft quantity exceeds remaining order quantity','كمية المسودة تتجاوز الكمية المتبقية في أمر البيع');
     if(want>0n)sourceLines.push({...l,qty:qtys[l.id]});
    }catch(e){bad('lines','ERP_QUANTITY','Invalid order or invoice quantity','كمية أمر البيع أو الفاتورة غير صحيحة');}
   }
   baseLineCount=sourceLines.length;sourceLines.push(...list(draft.extraLines));
  }
 }
 const buyer=list(data.customers).find(x=>x?.id===customerId);
 if(!buyer)bad('buyer','ERP_CUSTOMER','Customer not found','العميل غير موجود');
 else if(buyer.active===false)bad('buyer','ERP_CUSTOMER','Customer is inactive','العميل غير نشط');
 const output={draftId:id,draftKind:kind,revision,status:'LOCAL_VALIDATION_FAILED',productionEnabled:false,transmissionEnabled:false,officialSdkVerified:false,structuralValidation:'NOT_VERIFIED',canonicalization:'NOT_VERIFIED',errors};
 if(transaction==='simplified'){
  if(buyer?.vatNo)bad('transaction','ERP_SUBTYPE','A VAT-registered buyer cannot be treated as simplified by this diagnostic','لا يجوز تصنيف العميل المسجل ضريبياً كمبسط في هذا الفحص');
  if(!errors.length)output.status='NOT_APPLICABLE_SIMPLIFIED';
  return {output,snapshot:null};
 }
 if(!['standard','export'].includes(transaction))bad('transaction','BR-KSA-06','Select an explicit standard or export transaction','اختر نوع المعاملة القياسية أو التصدير صراحةً');
 if(!dateOk(header.supplyDate))bad('supplyDate','BR-KSA-15','Actual supply date is required','تاريخ التوريد الفعلي مطلوب');
 if(header.supplyEndDate&&(!dateOk(header.supplyEndDate)||!dateOk(header.supplyDate)||header.supplyEndDate<header.supplyDate))bad('supplyEndDate','ERP_SUPPLY_PERIOD','Supply period end precedes start or is invalid','نهاية فترة التوريد تسبق بدايتها أو غير صحيحة');
 if(sourceLines.length>10000){bad('lines','BR-16','Draft exceeds the supported local validation line limit','المسودة تتجاوز الحد المدعوم لفحص البنود محليًا');return {output,snapshot:null};}
 if(sourceLines.some(l=>!l||typeof l!=='object'||Array.isArray(l))){bad('lines','ERP_LINE','Draft contains an invalid line','تحتوي المسودة على بند غير صحيح');return {output,snapshot:null};}
 const seller=profile(data.company,true),customer=profile(buyer,false);
 errors.push(...checkSeller(seller).map(e=>({...e,field:'seller.'+e.field})));
 if(buyer)errors.push(...checkBuyer(customer,{exported:transaction==='export',exemptionCodes:sourceLines.map(l=>str(l.reason).split(/\s+/)[0])}).map(e=>({...e,field:'buyer.'+e.field})));
 const vatSetting=data.settings?.vatRate,rate=vatSetting===undefined||vatSetting===null||vatSetting===''?'15':str(vatSetting);
 const mapped=sourceLines.map((l,i)=>{
  const description=str(l.descAr||l.desc),unitCode=unit(l.unit),reason=str(l.reason),match=/^(VATEX-[A-Z0-9-]+)(?:\s+(.*))?$/.exec(reason);
  if(!description)bad('lines['+i+'].description','BR-25','Item description is missing','وصف البند غير موجود');
  if(!unitCode)bad('lines['+i+'].unitCode','BR-CL-23','Select a supported explicit unit of measure','اختر وحدة قياس معروفة وصريحة');
  const category=str(l.cat);
  return {description,unitCode,quantity:str(l.qty),unitPrice:str(l.price),category,rate:category==='S'?rate:'0',reasonCode:match?.[1]||'',reason:match?.[2]||''};
 });
 let snapshot=null;
 try{
  const calculation=calculate({currency:'SAR',lines:mapped});
  output.calculation={net:calculation.net,vat:calculation.vat,total:calculation.total,payable:calculation.payable};
  // Compare to the existing ERP's precisely serialised expected line-rounding
  // model. This is a regression/compatibility check only; fiscal calculations
  // always come from the decimal engine. The two may legitimately differ.
  const r2=n=>Math.round(n*100)/100;
  const legacy=sourceLines.map(l=>{const net=r2(Number(l.qty)*Number(l.price));return {net,vat:r2(net*(l.cat==='S'?Number(rate)/100:0))};});
  const n=r2(legacy.reduce((s,l)=>s+l.net,0)),v=r2(legacy.reduce((s,l)=>s+l.vat,0));
  const totals={net:n.toFixed(2),vat:v.toFixed(2),total:r2(n+v).toFixed(2)};
  output.erpTotals=totals;
  for(const d of compareTotals(calculation,totals))bad('totals.'+d.field,'BR-CO-10/16','ERP and fiscal totals differ ('+d.actual+' / '+d.expected+')','توجد فروقات بين إجمالي النظام والفوترة الإلكترونية ('+d.actual+' / '+d.expected+')');
  if(!errors.length){
   output.status='LOCAL_PREFLIGHT_PASS_NOT_CLEARANCE';
   snapshot={businessNumber:'DIAGNOSTIC-'+str(draft.no||draft.id).slice(0,105),documentType:'388',flags:{thirdParty:false,nominal:false,exported:transaction==='export',summary:false,selfBilled:false},seller,buyer:customer,supplyDate:header.supplyDate,supplyEndDate:header.supplyEndDate,financial:{currency:'SAR',lines:mapped},storedTotals:totals};
  }
 }catch(e){bad(e.field||'totals',e.rule||'FINANCIAL','Financial data invalid: '+(e.rule||'FINANCIAL'),'بيانات الفاتورة المالية غير صحيحة: '+(e.rule||'FINANCIAL'));}
 return {output,snapshot,source:snapshot?{draftId:id,kind,customerId,orderId:so?.id||null,accountingDate:str(draft.date),retentionPercentage:draft.retPct??0,lines:sourceLines.map((l,i)=>({account:str(l.account),itemId:str(l.itemId),unit:str(l.unit),orderLineId:kind==='so'&&i<baseLineCount?str(l.id):'',isOrderLine:kind==='so'&&i<baseLineCount}))}:null};
}
const preflight=(data,kind,id,revision)=>prepare(data,kind,id,revision).output;
module.exports={preflight,prepare,profile,unit};
