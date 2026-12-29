/* ---------- general ledger core ---------- */
const LOCK_KEYS={sales:'salesLock',purchase:'purchaseLock',tax:'taxLock'}, LOCK_NAMES={sales:'Sales',purchase:'Purchase',tax:'Tax return'};
const LOCK_BY_SOURCE={INV:['sales','tax'],CN:['sales','tax'],BILL:['purchase','tax'],PAY:['purchase'],COGS:['sales'],RCPT:['sales'],REF:['sales']};
// the latest lock that covers an entry dated `date` of this source, or null
// The tax lock also covers any entry with a line on a VAT account, whatever posted it (lines given).
const vatAccountCodes=()=>new Set(['1300','2100',...(S.settings?.vatLedger?.input||[]),...(S.settings?.vatLedger?.output||[])]);
function lockFor(source,date,lines){
  const s=S.settings||{}, hits=[];
  if(s.lockDate) hits.push({date:s.lockDate,name:'Global'});
  const kinds=new Set(LOCK_BY_SOURCE[source]||[]);
  if(Array.isArray(lines)){const vat=vatAccountCodes();if(lines.some(l=>vat.has(String(l?.account))))kinds.add('tax');}
  kinds.forEach(t=>{ if(s[LOCK_KEYS[t]]) hits.push({date:s[LOCK_KEYS[t]],name:LOCK_NAMES[t]}); });
  const blocking=hits.filter(h=>date<=h.date).sort((a,b)=>a.date<b.date?1:-1);
  return blocking[0]||null;
}
function post(date,memo,lines,source='',journal='',keepId=''){
  // Stop before ledger mutation unless the local folder is connected.
  if(window.ERPCloud?.active){const cloud=window.ERPCloud.state;if(!cloud.user||cloud.locked||cloud.offline||cloud.conflict)throw Error('Cloud connection is not ready. Reconnect or reload before posting.');if(!ERPAccess.canPost(cloud.user,source))throw Error('Posting permission is required for Accounting.');}
  else if(!folderHandle || needsReconnect) throw new Error('LOCAL FOLDER NOT CONNECTED: Connect your Sumou ERP folder in Company & data before posting. No journal entry has been posted.');
  checkEntryDate(date);
  const lk=lockFor(source,date); if(lk) throw new Error(`Period is locked up to ${lk.date} (${lk.name} lock)`);
  lines.forEach(l=>['debit','credit'].forEach(k=>{ const v=l[k]; if(v===''||v==null) return; const n=Number(v); if(!Number.isFinite(n)) throw new Error('Debit and credit amounts must be numbers'); if(n<0) throw new Error('Negative debit or credit amounts are not allowed. Post a reversal or a credit note instead.'); }));
  const ls=lines.map(l=>({account:String(l.account),debit:r2(l.debit),credit:r2(l.credit),desc:l.desc||'',partner:l.partner||''}))
                .filter(l=>l.debit||l.credit);
  if(!ls.length) throw new Error('Entry has no amounts');
  if(ls.some(l=>!acc(l.account)||acc(l.account).active===false)) throw new Error('Unknown or inactive account in entry');
  if(ls.some(l=>l.debit&&l.credit)) throw new Error('A line cannot be both debit and credit');
  const dr=sum(ls,'debit'), cr=sum(ls,'credit');
  if(Math.abs(dr-cr)>0.005) throw new Error(`Entry does not balance: debits ${fmt(dr)} vs credits ${fmt(cr)}`);
  const vatLock=lockFor(source,date,ls); if(vatLock) throw new Error(`Period is locked up to ${vatLock.date} (${vatLock.name} lock)`);
  if(source==='JE'){ const sig=entrySig(date,memo,ls); const dup=S.journal.find(j=>j.source==='JE'&&entrySig(j.date,j.memo,j.lines)===sig); if(dup) throw new Error(`Duplicate journal entry: ${dup.id} already has the same date, memo and lines`); }
  const selectedJournal=journalFor(source,ls,journal);
  if(keepId&&!ERPAccess.validTransactionNumber(keepId)) throw new Error('Use 1–40 letters, digits, periods, underscores, slashes or hyphens for the transaction number.');
  if(keepId&&S.journal.some(j=>j.id===keepId)) throw new Error(`Number ${keepId} is already used by another entry`);
  const je={id:keepId||nextJournalId(source,date,selectedJournal),date,memo,source,journal:selectedJournal,lines:ls};
  S.journal.push(je); auditLog('post',je.id,`${source||'entry'} ${date} ${fmt(dr)}`); return je;
}
function issuedTaxJournal(id){
  return [...(S.invoices||[]),...(S.creditNotes||[]),...FiscalNoteReport.rows(S)].some(doc=>doc.jeId===id||doc.cogsJeId===id||doc.localFiscalTestOnly&&[...(doc.payments||[]),...(doc.fiscalRefunds||[])].some(p=>p.jeId===id||p.paymentNo===id));
}
function sums(from,to){
  const m={};
  S.journal.forEach(j=>{
    if((from&&j.date<from)||(to&&j.date>to)) return;
    j.lines.forEach(l=>{const x=m[l.account]||(m[l.account]={d:0,c:0});x.d=r2(x.d+l.debit);x.c=r2(x.c+l.credit);});
  });
  return m;
}
function balOf(m,code){
  const a=acc(code),x=m[code]||{d:0,c:0};
  if(!a){if(Number(x.d)||Number(x.c))throw Error('Posted movement references missing ledger account '+code);return 0;}
  return r2(isDr(a)?x.d-x.c:x.c-x.d);
}
const sumType=(m,type)=>r2(S.coa.filter(a=>a.type===type).reduce((s,a)=>s+balOf(m,a.code),0));
function accRows(types,m){
  let t=0,h='';
  // Display accounts (reporting center): 'all' lists every account, 'movements' those with entries; default non-zero.
  const show=globalThis.rcDisplayMode;
  S.coa.filter(a=>types.includes(a.type)).forEach(a=>{
    if(!m[a.code]&&show!=='all') return;
    const v=r2((a.type==='contra'?-1:1)*balOf(m,a.code));
    if(Math.abs(v)<0.005&&show!=='all'&&show!=='movements') return;
    t=r2(t+v);
    h+=`<tr><td>${a.code}</td><td>${esc(a.name)}</td><td class="n">${fmt(v)}</td></tr>`;
  });
  return {h,t};
}

/* ---------- line validation & VAT calculation ---------- */
function validateLines(lines,type,optional){
  if(!lines.length) throw new Error('Add at least one line');
  const types=[].concat(type);
  lines.forEach(l=>{
    if(!l.desc) throw new Error('Every line needs a description');
    if(l.account||!optional){
      const a=acc(l.account);
      if(!a||!types.includes(a.type)||a.active===false) throw new Error(`Line "${l.desc}" must use an active ${types.join(' or ')} account`);
    }
    if(!CAT[l.cat]) throw new Error(`Line "${l.desc}" needs a VAT category`);
    if(l.cat!=='S'&&!/^VATEX-[A-Z0-9-]+/.test(String(l.reason||'').trim()))
      throw new Error(`Line "${l.desc}": category ${l.cat} needs an exemption code starting with VATEX- (e.g. VATEX-SA-XX reason)`);
    if(!(l.qty>0)) throw new Error(`Line "${l.desc}": quantity must be positive`);
    if(!(l.price>=0)) throw new Error(`Line "${l.desc}": unit price cannot be negative`);
  });
}
function calcLines(lines){
  const rows=lines.map(l=>{const net=r2(l.qty*l.price), vat=r2(net*CATRATE[l.cat]);return {...l,net,vat};});
  const byCat=emptyCats();
  rows.forEach(r=>{byCat[r.cat].taxable=r2(byCat[r.cat].taxable+r.net);byCat[r.cat].vat=r2(byCat[r.cat].vat+r.vat);});
  const net=sum(rows,'net'), vat=sum(rows,'vat');
  return {rows,byCat,net,vat,total:r2(net+vat)};
}

/* ---------- ZATCA: UBL XML, hash chain, TLV QR ---------- */
function buildXml(doc,qr){
  // ZATCA uses the UBL Invoice document for credit notes too; type code 381 identifies them.
  const cn=doc.kind==='CN', root='Invoice';
  const typeCode=cn?'381':'388', subName=doc.subtype==='standard'?'0100000':'0200000';
  const s=doc.seller;
  let x=`<?xml version="1.0" encoding="UTF-8"?>\n<${root} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">`;
  x+=`<cbc:ProfileID>reporting:1.0</cbc:ProfileID><cbc:ID>${esc(doc.irn)}</cbc:ID><cbc:UUID>${doc.uuid}</cbc:UUID>`;
  x+=`<cbc:IssueDate>${doc.issueDate}</cbc:IssueDate><cbc:IssueTime>${doc.issueTime}</cbc:IssueTime>`;
  x+=`<cbc:InvoiceTypeCode name="${subName}">${typeCode}</cbc:InvoiceTypeCode>`;
  if(cn) x+=`<cbc:Note>${esc(doc.reason)}</cbc:Note>`;
  x+=`<cbc:DocumentCurrencyCode>SAR</cbc:DocumentCurrencyCode><cbc:TaxCurrencyCode>SAR</cbc:TaxCurrencyCode>`;
  if(cn) x+=`<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${esc(doc.origIrn)}</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference>`;
  x+=`<cac:AdditionalDocumentReference><cbc:ID>ICV</cbc:ID><cbc:UUID>${doc.icv}</cbc:UUID></cac:AdditionalDocumentReference>`;
  x+=`<cac:AdditionalDocumentReference><cbc:ID>PIH</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${doc.pih}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>`;
  if(qr) x+=`<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${qr}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>`;
  x+=`<cac:AccountingSupplierParty><cac:Party>`
    +`<cac:PartyIdentification><cbc:ID schemeID="CRN">${esc(s.crn)}</cbc:ID></cac:PartyIdentification>`
    +`<cac:PostalAddress>${s.street?`<cbc:StreetName>${esc(s.street)}</cbc:StreetName>`:''}<cbc:CityName>${esc(s.city)}</cbc:CityName>${s.postal?`<cbc:PostalZone>${esc(s.postal)}</cbc:PostalZone>`:''}<cac:Country><cbc:IdentificationCode>SA</cbc:IdentificationCode></cac:Country></cac:PostalAddress>`
    +`<cac:PartyTaxScheme><cbc:CompanyID>${doc.xmlUnitVersion>=2?esc(s.vatNo):s.vatNo}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>`
    +`<cac:PartyLegalEntity><cbc:RegistrationName>${esc(s.nameAr||s.nameEn)}</cbc:RegistrationName></cac:PartyLegalEntity>`
    +`</cac:Party></cac:AccountingSupplierParty>`;
  const v2=doc.xmlUnitVersion>=2;
  if(doc.subtype==='standard'){
    const b=doc.buyer;
    x+=`<cac:AccountingCustomerParty><cac:Party>`
      +(!b.vat&&b.idNumber?`<cac:PartyIdentification><cbc:ID schemeID="${esc(b.idScheme)}">${esc(b.idNumber)}</cbc:ID></cac:PartyIdentification>`:'')
      +`<cac:PostalAddress>${b.city?`<cbc:CityName>${esc(b.city)}</cbc:CityName>`:''}<cac:Country><cbc:IdentificationCode>SA</cbc:IdentificationCode></cac:Country></cac:PostalAddress>`
      // A buyer without a VAT number is identified by its CR or other number instead.
      +(!b.vat&&b.idNumber?'':`<cac:PartyTaxScheme><cbc:CompanyID>${v2?esc(b.vat):b.vat}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>`)
      +`<cac:PartyLegalEntity><cbc:RegistrationName>${esc(b.nameAr||b.name)}</cbc:RegistrationName></cac:PartyLegalEntity>`
      +`</cac:Party></cac:AccountingCustomerParty>`;
  }else if(v2){
    // A simplified invoice may have no buyer details; the element itself is required by the UBL schema.
    const b=doc.buyer||{},name=b.nameAr||b.name;
    x+=`<cac:AccountingCustomerParty><cac:Party>${name?`<cac:PartyLegalEntity><cbc:RegistrationName>${esc(name)}</cbc:RegistrationName></cac:PartyLegalEntity>`:''}</cac:Party></cac:AccountingCustomerParty>`;
  }
  const cats=['S','Z','E','O'].filter(c=>doc.byCat[c]&&(doc.byCat[c].taxable||doc.byCat[c].vat));
  x+=`<cac:TaxTotal><cbc:TaxAmount currencyID="SAR">${amt(doc.vat)}</cbc:TaxAmount>`;
  cats.forEach(c=>{
    const v=doc.byCat[c], first=doc.lines.find(l=>l.cat===c), reason=String(first?.reason||'').trim();
    const code=(reason.match(/^VATEX-[A-Z0-9-]+/)||[''])[0], text=reason.slice(code.length).trim();
    x+=`<cac:TaxSubtotal><cbc:TaxableAmount currencyID="SAR">${amt(v.taxable)}</cbc:TaxableAmount><cbc:TaxAmount currencyID="SAR">${amt(v.vat)}</cbc:TaxAmount>`
      +`<cac:TaxCategory><cbc:ID>${c}</cbc:ID><cbc:Percent>${(CATRATE[c]*100).toFixed(2)}</cbc:Percent>`
      +(c!=='S'?`<cbc:TaxExemptionReasonCode>${esc(code)}</cbc:TaxExemptionReasonCode><cbc:TaxExemptionReason>${esc(text)}</cbc:TaxExemptionReason>`:'')
      +`<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>`;
  });
  x+=`</cac:TaxTotal><cac:TaxTotal><cbc:TaxAmount currencyID="SAR">${amt(doc.vat)}</cbc:TaxAmount></cac:TaxTotal>`;
  x+=`<cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="SAR">${amt(doc.net)}</cbc:LineExtensionAmount>`
    +`<cbc:TaxExclusiveAmount currencyID="SAR">${amt(doc.net)}</cbc:TaxExclusiveAmount>`
    +`<cbc:TaxInclusiveAmount currencyID="SAR">${amt(doc.total)}</cbc:TaxInclusiveAmount>`
    +`<cbc:PayableAmount currencyID="SAR">${amt(doc.total)}</cbc:PayableAmount></cac:LegalMonetaryTotal>`;
  const lt='InvoiceLine', qt='InvoicedQuantity';
  doc.lines.forEach((l,i)=>{
    const unit=doc.xmlUnitVersion>=1?invoiceXmlUnit(l.unit):'EA';
    x+=`<cac:${lt}><cbc:ID>${i+1}</cbc:ID><cbc:${qt} unitCode="${unit}">${l.qty}</cbc:${qt}><cbc:LineExtensionAmount currencyID="SAR">${amt(l.net)}</cbc:LineExtensionAmount>`
      +`<cac:TaxTotal><cbc:TaxAmount currencyID="SAR">${amt(l.vat)}</cbc:TaxAmount><cbc:RoundingAmount currencyID="SAR">${amt(l.net+l.vat)}</cbc:RoundingAmount></cac:TaxTotal>`
      +`<cac:Item><cbc:Name>${esc(l.descAr||l.desc)}</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>${l.cat}</cbc:ID><cbc:Percent>${(CATRATE[l.cat]*100).toFixed(2)}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item>`
      +`<cac:Price><cbc:PriceAmount currencyID="SAR">${amtP(l.price)}</cbc:PriceAmount></cac:Price></cac:${lt}>`;
  });
  return x+`</${root}>`;
}
const invoiceUnits=Object.freeze({
  HOURLY:'HUR',DAILY:'DAY',WEEKLY:'WEE',MONTHLY:'MON',MINUTES:'MIN',
  MTR:'MTR',M2:'MTK',M3:'MTQ',MM:'MMT',CM:'CMT',KM:'KMT',
  KG:'KGM',TON:'TNE',G:'GRM',LB:'LBR',OZ:'ONZ',LTR:'LTR',ML:'MLT',
  IN:'INH',FT:'FOT',YD:'YRD',MI:'SMI',FT2:'FTK',IN3:'INQ',FT3:'FTQ',
  FLOZ_US:'OZA',QT_US:'QT',GAL_US:'GLL',KWH:'KWH',PCS:'PCE',DOZENS:'DZN',SET:'SET'
});
function invoiceXmlUnit(value){
  const unit=qtUnitCode(value);
  if(Object.hasOwn(invoiceUnits,unit))return invoiceUnits[unit];
  return Object.values(invoiceUnits).includes(unit)?unit:'EA';
}
const tlv=(tag,val)=>{
  const bytes=enc(val);
  if(bytes.length>255)throw new Error('A tax QR field exceeds the supported 255-byte length.');
  return [tag,bytes.length,...bytes];
};
function qrFor(doc){
  const s=doc.seller;
  const timestamp=new Date(`${doc.issueDate}T${doc.issueTime}+03:00`).toISOString().replace('.000Z','Z');
  return b64([...tlv(1,s.nameAr||s.nameEn),...tlv(2,s.vatNo),...tlv(3,timestamp),...tlv(4,amt(doc.total)),...tlv(5,amt(doc.vat))]);
}
function invoiceQrSvg(text,size){
  if(typeof text!=='string'||!text)return '';
  const matrix=qrcode(0,'M');
  matrix.addData(text,'Byte');
  matrix.make();
  return matrix.createSvgTag({cellSize:2,margin:8,scalable:true})
    .replace('<svg ','<svg role="img" aria-label="QR code" style="width:'+size+'px;height:'+size+'px" ');
}
const docHash=doc=>btoa(sha256Hex(enc(buildXml(doc,''))));
function finalizeDoc(doc){
  // Version 2: the buyer party is always present (UBL requires it, also on simplified invoices) and VAT numbers are
  // escaped. Older documents keep the XML they were issued with.
  doc.xmlUnitVersion=2;
  doc.hash=docHash(doc);
  doc.qr=qrFor(doc);
  doc.xml=buildXml(doc,doc.qr);
  return doc;
}
const chainHashes=new WeakMap();
function chainCheck(){
  const docs=[...S.invoices,...S.creditNotes].sort((a,b)=>a.icv-b.icv);
  let prev=INITIAL_PIH;
  for(const d of docs){
    if(d.pih!==prev) return `break before ${d.irn}`;
    const unsignedXml=typeof d.xml==='string'&&d.qr?d.xml.replace(
      `<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${d.qr}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>`,''):null;
    let hash;
    // An issued document never changes: its XML hash is computed once per loaded document and reused while the
    // XML and QR stay the same.
    const memo=chainHashes.get(d);
    if(unsignedXml&&memo&&memo.xml===d.xml&&memo.qr===d.qr)hash=memo.hash;
    else{hash=unsignedXml?btoa(sha256Hex(enc(unsignedXml))):docHash(d);if(unsignedXml)chainHashes.set(d,{xml:d.xml,qr:d.qr,hash});}
    if(hash!==d.hash) return `hash mismatch at ${d.irn}`;
    prev=d.hash;
  }
  if((S.icv||0)!==(docs.at(-1)?.icv||0)||S.lastHash!==prev)return 'chain tip mismatch';
  return 'intact';
}

function taxDocumentTotals(from,to){
  const sales=emptyCats(), purch=emptyCats();
  let unclassified=0;
  function collect(rows,target,sign){
    for(const doc of rows||[]){
      if(!inRange(doc.issueDate||doc.date,from,to))continue;
      if(doc.byCat&&typeof doc.byCat==='object'){addCats(target,doc.byCat,sign);continue;}
      const categories=emptyCats(), lines=Array.isArray(doc.lines)?doc.lines:[];
      if(!lines.length||lines.some(line=>!line||!Object.hasOwn(categories,line.cat)||
        !Number.isFinite(Number(line.net))||!Number.isFinite(Number(line.vat)))){unclassified++;continue;}
      for(const line of lines){
        const item=categories[line.cat];
        item.taxable=r2(item.taxable+Number(line.net));
        item.vat=r2(item.vat+Number(line.vat));
      }
      addCats(target,categories,sign);
    }
  }
  collect(S.invoices,sales,1);
  collect(S.creditNotes,sales,-1);
  const fiscal=FiscalNoteReport.taxRows(S,from,to);
  fiscal.valid.forEach(n=>addCats(sales,n.byCat,n.sign));unclassified+=fiscal.invalid.length;
  const advances=FiscalNoteReport.advanceTaxRows(S,from,to);advances.valid.forEach(n=>addCats(sales,n.byCat,n.sign));unclassified+=advances.invalid.length;
  collect(S.bills,purch,1);
  const posted=new Map(S.journal.map(j=>[j.id,j]));
  for(const claim of S.employeeExpenses||[]){
    if(claim.status!=='posted'||!claim.vat||!inRange(claim.date,from,to))continue;
    const j=posted.get(claim.jeId);
    if(!claim.reference?.trim()||j?.source!=='HR-EXP'||j.reversedBy||!j.lines.some(l=>l.account==='1300'&&l.debit===claim.vat)||r2(claim.amount*.15)!==claim.vat){unclassified++;continue}
    purch.S.taxable=r2(purch.S.taxable+claim.amount);
    purch.S.vat=r2(purch.S.vat+claim.vat);
  }
  // Input VAT on bank charges is posted from the bank statement (no supplier bill): the fee it was charged on is the
  // taxable amount at 15%.
  for(const j of S.journal){
    if(j.source!=='IMP'||j.reversedBy||!inRange(j.date,from,to)||!/^Input VAT on bank charge/.test(j.memo||''))continue;
    const vat=r2((j.lines||[]).filter(l=>l.account==='1300').reduce((n,l)=>n+(Number(l.debit)||0)-(Number(l.credit)||0),0));
    if(!vat)continue;
    purch.S.taxable=r2(purch.S.taxable+r2(vat/.15));
    purch.S.vat=r2(purch.S.vat+vat);
  }
  return {sales,purch,unclassified};
}

/* ---------- parties ---------- */
function partyList(kind){
  return kind==='cust'?S.customers:S.suppliers;
}
function partyDisplayName(p){
  if(!p)return '';
  return ERPText.language==='ar'?(p.nameAr||p.name||''):(p.name||p.nameAr||'');
}
function partySelectOptions(kind,currentId='',showInactive=false){
  const list=partyList(kind);
  const collator=new Intl.Collator(ERPText.locale,{numeric:true});
  const order=(a,b)=>collator.compare(partyDisplayName(a),partyDisplayName(b));
  const option=(party,disabled=false)=>{
    const search=[party.name,party.nameAr,party.vatNo,party.crn,party.unifiedNo].filter(Boolean).join(' ');
    const status=party.active===false?' ('+ERPText.text('Inactive')+')':'';
    return '<option value="'+esc(party.id)+'" data-option-search="'+esc(search)+'" '+
      (party.id===currentId?'selected ':'')+(disabled?'disabled':'')+'>'+esc(partyDisplayName(party)+status)+'</option>';
  };
  const available=partyChoices(list,currentId).sort(order).map(record=>option(record)).join('');
  if(!showInactive)return available;
  const inactive=list.filter(p=>p.active===false&&p.id!==currentId).sort(order);
  return inactive.length?available+'<optgroup label="'+esc(ERPText.text('Inactive customers'))+'">'+
    inactive.map(record=>option(record,true)).join('')+'</optgroup>':available;
}
function partyChoices(list,currentId=''){
  return list.filter(p=>p.active!==false||p.id===currentId);
}
function checkPartyActive(p,currentId=''){
  if(p?.active===false&&p.id!==currentId) throw Error('This contact is inactive. Reactivate it to start a new transaction.');
}
/* Customer tax type (owner, 29 Dec 2026): the invoice type follows who the customer is, not only the VAT number.
   Companies, establishments and government bodies get a full tax invoice even when they are not VAT registered,
   identified by their CR or another number; individuals get a simplified invoice. Records without a type are read
   from their identification; when that says nothing, they keep the simplified invoice and are listed for review. */
const CUSTOMER_TAX_TYPES=[['registered','VAT-registered business','منشأة مسجلة ضريبيًا'],['establishment','Business not VAT registered','منشأة غير مسجلة ضريبيًا'],['government','Government body','جهة حكومية'],['individual','Individual','فرد']];
const PERSON_ID_SCHEMES=['NAT','IQA','GCC','PAS'];
function customerIdentification(c){
 const z=c?.zatcaProfile||{},text=v=>String(v??'').trim();
 if(text(z.idScheme)&&text(z.idNumber))return {idScheme:text(z.idScheme),idNumber:text(z.idNumber)};
 if(text(c?.crn))return {idScheme:'CRN',idNumber:text(c.crn)};
 if(text(c?.unifiedNo))return {idScheme:'700',idNumber:text(c.unifiedNo)};
 return null;
}
function customerTaxType(c){
 if(String(c?.vatNo||'').trim())return c?.zatcaProfile?.customerType==='government'?'government':'registered';
 const chosen=c?.zatcaProfile?.customerType;
 if(chosen&&chosen!=='registered')return chosen;
 const id=customerIdentification(c);
 return !id||id.idScheme==='OTH'?'':PERSON_ID_SCHEMES.includes(id.idScheme)?'individual':'establishment';
}
const customerInvoiceSubtype=c=>String(c?.vatNo||'').trim()||['establishment','government'].includes(customerTaxType(c))?'standard':'simplified';
function customerTaxTypeLabel(type){const t=CUSTOMER_TAX_TYPES.find(x=>x[0]===type);return t?t[ERPText.language==='ar'?2:1]:ERPText.language==='ar'?'غير محدد':'Not specified';}
function zatcaProfileFromForm(fields,previous={}){
 const keys=['customerType','street','building','district','postal','additional','region','country','idScheme','idNumber','vatRegistered'],out={...previous};
 let present=false;for(const k of keys){if(!Object.hasOwn(fields,'zatca_'+k))continue;present=true;out[k]=String(fields['zatca_'+k]||'').trim();if(k==='country'||k==='idScheme')out[k]=out[k].toUpperCase();}
 if(out.customerType)out.vatRegistered=String(fields.vatNo||'').trim()?'yes':'no';
 return present?out:undefined;
}
function addParty(kind,d,existing){
  const name=String(d.name||'').trim();
  if(!name) throw Error('Name is required');
  const vatNo=String(d.vatNo||'').trim();
  if(vatNo&&!validVat(vatNo)) throw Error('VAT number must be 15 digits, starting and ending with 3');
  const registration=(value,label)=>{
    const number=String(value??'').trim();
    if(number.length>32) throw Error(label+' must be 32 characters or fewer');
    return number;
  };
  const p={
    ...existing,id:existing?.id||uid(kind),name,nameAr:String(d.nameAr||'').trim(),vatNo,
    crn:registration(d.crn,'Commercial registration'),
    unifiedNo:registration(d.unifiedNo,'Unified number'),
    city:String(d.city||'').trim(),terms:Math.max(0,Number(d.terms)||0),
    address:String(d.address||'').trim(),attention:String(d.attention||'').trim(),
    creditLimit:kind==='cust'?Math.max(0,Number(d.creditLimit)||0):existing?.creditLimit||0
  };
  if(kind==='cust'){
    const fiscal=zatcaProfileFromForm(d,existing?.zatcaProfile);if(fiscal)p.zatcaProfile=fiscal;
    // Entering a VAT number for a business that had none makes it a registered business.
    if(vatNo&&p.zatcaProfile?.customerType==='establishment')p.zatcaProfile={...p.zatcaProfile,customerType:'registered'};
    const type=p.zatcaProfile?.customerType,T=(en,ar)=>ERPText.language==='ar'?ar:en;
    if(type==='registered'&&!vatNo)throw Error(T('Enter the VAT number of a VAT-registered business','أدخل الرقم الضريبي للمنشأة المسجلة ضريبيًا'));
    if(type==='individual'&&vatNo)throw Error(T('This customer has a VAT number. Choose VAT-registered business.','لهذا العميل رقم ضريبي. اختر: منشأة مسجلة ضريبيًا.'));
    if(type==='individual'&&PERSON_ID_SCHEMES.every(s=>s!==p.zatcaProfile.idScheme)&&p.zatcaProfile.idNumber&&p.zatcaProfile.idScheme)throw Error(T('Use a personal identification for an individual (national ID, Iqama, passport or GCC ID)','استخدم معرّفًا شخصيًا للفرد (هوية وطنية أو إقامة أو جواز أو هوية خليجية)'));
  }
  const list=partyList(kind);
  if(existing) list[list.indexOf(existing)]=p;
  else list.push(p);
  return p;
}


function vatLedgerCodes(kind){
 const base=kind==='input'?'1300':'2100';
 return [...new Set([base,...(S.settings?.vatLedger?.[kind]||[])])];
}
function vatLedgerNet(movement){
 const sum=kind=>vatLedgerCodes(kind).reduce((v,code)=>{const row=movement(code);return v+row[3]-row[2]},0);
 return r2(sum('output')+sum('input'));
}
function vatLedgerLabel(){return vatLedgerCodes('output').join(' + ')+' − ('+vatLedgerCodes('input').join(' + ')+')'}
function reconciliationAccounts(){
 const linked=new Set(bankJournals().map(j=>j.account));
 return S.coa.filter(a=>a.active!==false&&(linked.has(a.code)||S.settings?.extraCashAccounts?.includes(a.code))).map(a=>({...a,account:a.code}));
}
