/* Read text and column positions locally. Imported values are only suggestions until reviewed. */
let customerPoPdfModule;
async function loadCustomerPoPdf(data){
  if(location.protocol==='file:')throw Error('PDF analysis is available in the web workspace.');
  const base=new URL('vendor/pdfjs/',document.baseURI);
  customerPoPdfModule??=import(new URL('pdf.min.mjs',base).href).catch(error=>{customerPoPdfModule=null;throw error;});
  const pdf=await customerPoPdfModule;
  pdf.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.mjs',base).href;
  return pdf.getDocument({
    data,cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,
    standardFontDataUrl:new URL('standard_fonts/',base).href,
    useWasm:false,ownerDocument:document,enableXfa:false,maxImageSize:20000000
  });
}
function closeCustomerPoPdf(task){
  if(task)task.destroy().catch(()=>{});
}

const poPdfDigits=value=>String(value??'').normalize('NFKC').replace(/\u06cc/g,'ي')
  .replace(/[٠-٩]/g,char=>String(char.charCodeAt(0)-0x660))
  .replace(/[۰-۹]/g,char=>String(char.charCodeAt(0)-0x6f0))
  .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/\u066b/g,'.').replace(/\u066c/g,',');
const poPdfText=value=>poPdfDigits(value).replace(/\s+/g,' ').trim();
const poPdfMatchKey=value=>poPdfText(value).toLowerCase().replace(/[أإآٱ]/g,'ا').replace(/[\u0640\u064b-\u065f]/g,'')
  .replace(/[^\p{L}\p{N}]+/gu,' ').trim();

const poPdfArabicLetters=/[\u0621-\u064a\u066e-\u06d3]/u;
function poPdfPhysicalRows(items,viewport){
  const spans=items.filter(item=>item.str&&item.transform).map(item=>{
    const [x,y]=viewport.convertToViewportPoint(item.transform[4],item.transform[5]);
    return {x,y,width:Math.abs(item.width||0),height:Math.abs(item.height||0),text:poPdfText(item.str)};
  }).sort((a,b)=>a.y-b.y||a.x-b.x);
  const rows=[];
  for(const span of spans){
    const row=rows.at(-1);
    if(row&&Math.abs(row.y-span.y)<=Math.max(2,Math.min(5,span.height*.32)))row.spans.push(span);
    else rows.push({y:span.y,spans:[span]});
  }
  return rows.map(row=>{
    const chunks=[];
    let space=false;
    for(const span of row.spans.sort((a,b)=>a.x-b.x)){
      if(!span.text){space=true;continue;}
      const previous=chunks.at(-1),rtl=poPdfArabicLetters.test(span.text);
      const gap=span.x-(previous?.end??0);
      if(previous&&previous.rtl===rtl&&gap<=Math.max(2,span.height*.48)){
        const separator=space||gap>1.2?' ':'';
        previous.text=rtl?span.text+separator+previous.text:previous.text+separator+span.text;
        previous.end=Math.max(previous.end,span.x+span.width);
      }else chunks.push({...span,end:span.x+span.width,rtl});
      space=false;
    }
    return chunks;
  });
}

const poPdfFields={
  custPoNo:/\b(?:customer\s+)?(?:purchase\s*order|p\s*\.?\s*o\s*\.?)(?:\s*(?:number|no\.?|#|ref(?:erence)?))?\s*[:#：]?\s*|(?:رقم\s*(?:أمر|امر|طلب)\s*الشراء|(?:أمر|امر|طلب)\s*الشراء\s*رقم)\s*[:：]?\s*/iu,
  date:/\b(?:purchase\s*order\s*date|p\.?\s*o\.?\s*date|order\s*date|date\s*of\s*issue)\s*[:：]?\s*|(?:تاريخ\s*(?:أمر|امر|طلب)\s*الشراء|تاريخ\s*الإصدار)\s*[:：]?\s*/iu,
  validFrom:/\bvalid\s*from\s*[:：]?\s*|(?:ساري\s*من|صالح\s*من|بداية\s*الصلاحية)\s*[:：]?\s*/iu,
  validTo:/\b(?:valid\s*(?:to|until)|expiry\s*date)\s*[:：]?\s*|(?:صالح\s*حتى|نهاية\s*الصلاحية)\s*[:：]?\s*/iu,
  payTerms:/\b(?:payment\s*terms?|terms\s*of\s*payment)\s*[:：]?\s*|(?:شروط\s*(?:الدفع|السداد)|مدة\s*السداد)\s*[:：]?\s*/iu,
  site:/\b(?:project\s*(?:name|site)|delivery\s*(?:site|location|address)|ship\s*to)\s*[:：]?\s*|(?:موقع\s*(?:المشروع|التسليم)|اسم\s*المشروع|عنوان\s*التسليم)\s*[:：]?\s*/iu,
  buyer:/\b(?:buyer|purchaser|customer|bill\s*to)\s*[:：]\s*|(?:المشتري|العميل|صاحب\s*الطلب)\s*[:：]\s*/iu
};
const poPdfColumns={
  desc:/^(?:(?:item|material|service) )?(?:description|specifications?|details?)$|^(?:وصف(?: البند| الصنف)?|البيان|المواصفات|الوصف)$/u,
  qty:/^(?:qty|quantity|order quantity|ordered quantity|الكمية|كمية|العدد)$/u,
  unit:/^(?:unit|uom|unit of measure|الوحدة|وحدة القياس)$/u,
  rate:/^(?:rate|price|unit price|unit rate|unit price excl vat|سعر الوحدة|السعر الافرادي|سعر الافرادي)$/u,
  amount:/^(?:line total|amount|total|net amount|extended price|المبلغ|القيمة|الاجمالي)$/u
};

function poPdfDate(input){
  const text=poPdfText(input);
  const iso=text.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  const dmy=text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/);
  const word=text.match(/\b(\d{1,2})[\s-]+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s,-]+(20\d{2})\b/i);
  let day,month,year;
  if(iso)[,year,month,day]=iso;
  else if(dmy)[,day,month,year]=dmy;
  else if(word){day=word[1];year=word[3];month=('janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(word[2].toLowerCase())/3)+1;}
  else return '';
  const result=year+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
  const utc=new Date(result+'T00:00:00Z');
  return Number.isFinite(utc.getTime())&&utc.toISOString().slice(0,10)===result?result:'';
}
function poPdfNumber(input){
  const text=poPdfText(input).replace(/(?:SAR|USD|AED|EUR|ر\.?\s*س\.?)/gi,'').trim().replace(/\s/g,'');
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text))return null;
  const n=Number(text.replace(/,/g,''));
  return Number.isFinite(n)?n:null;
}
function poPdfHeader(row){
  const columns={};
  row.forEach((cell,i)=>{
    const key=poPdfMatchKey(cell.text.replace(/\((?:SAR|USD|AED|EUR)\)/gi,''));
    for(const [name,pattern] of Object.entries(poPdfColumns)){
      if(pattern.test(key))columns[name]=i;
    }
  });
  if(columns.desc===undefined||columns.qty===undefined||columns.rate===undefined)return null;
  return row.map((cell,i)=>({x:cell.x,width:cell.end-cell.x,name:Object.keys(columns).find(key=>columns[key]===i)}));
}
function poPdfReadLine(row,header){
  const values={};
  const center=cell=>cell.x+cell.width/2;
  for(const span of row){
    const pos=(span.x+span.end)/2;
    const cell=header.reduce((best,next)=>Math.abs(center(next)-pos)<Math.abs(center(best)-pos)?next:best);
    if(cell.name)values[cell.name]=[values[cell.name],span.text].filter(Boolean).join(' ');
  }
  const qty=poPdfNumber(values.qty),price=poPdfNumber(values.rate),amount=poPdfNumber(values.amount);
  if(!values.desc||!(qty>0)||price===null||price<0)return null;
  return {desc:values.desc.slice(0,500),unit:(values.unit||'').slice(0,24),qty,price,amount};
}
function poPdfFieldsFromLines(lines){
  const fields={};
  for(const [name,pattern] of Object.entries(poPdfFields)){
    for(let i=0;i<lines.length;i++){
      const line=lines[i],match=pattern.exec(line);
      if(!match)continue;
      let value=line.slice(match.index+match[0].length).trim();
      for(const [other,label] of Object.entries(poPdfFields)){
        if(other===name)continue;
        const next=label.exec(value);
        if(next?.index>0)value=value.slice(0,next.index).trim();
        else if(next?.index===0)value='';
      }
      if(!value&&i+1<lines.length&&!Object.values(poPdfFields).some(label=>label.test(lines[i+1])))value=lines[i+1];
      if(name==='custPoNo'){
        const ref=poPdfText(value).match(/^[\p{L}\p{N}][\p{L}\p{N}./_\-]{2,79}/u)?.[0]||'';
        value=/\d/.test(ref)&&!poPdfDate(ref)?ref:'';
      }else if(name==='date'||name.startsWith('valid'))value=poPdfDate(value);
      else value=poPdfText(value).slice(0,160);
      if(value){fields[name]=value;break;}
    }
  }
  if(!fields.date){
    const fallback=lines.find(line=>/^\s*(?:date|التاريخ)\s*[:：]/iu.test(line));
    if(fallback)fields.date=poPdfDate(fallback);
  }
  return fields;
}
function poPdfCustomer(fields,lines,customers){
  const buyer=poPdfMatchKey(fields.buyer);
  const byName=customers.filter(c=>c.active!==false&&[c.name,c.nameAr].some(name=>buyer&&poPdfMatchKey(name)===buyer));
  if(byName.length===1)return byName[0].id;
  const text=' '+poPdfMatchKey(lines.join(' '))+' ';
  const names=customers.filter(c=>c.active!==false&&[c.name,c.nameAr].some(name=>{
    const key=poPdfMatchKey(name);
    return key.length>=7&&text.includes(' '+key+' ');
  }));
  return names.length===1?names[0].id:'';
}

async function analyzeCustomerPoPdf(file){
  if(file.mime!=='application/pdf')throw Error('PDF analysis requires a PDF file.');
  const task=await loadCustomerPoPdf(ERPPoAttachment.bytes(file));
  try{
    const pdf=await task.promise;
    if(pdf.numPages>30)throw Error('Analyze a PDF with 30 pages or fewer. You can still attach the original.');
    const text=[],lines=[];
    let skipped=0;
    for(let number=1;number<=pdf.numPages;number++){
      const page=await pdf.getPage(number);
      const content=await page.getTextContent();
      let header=null;
      for(const row of poPdfPhysicalRows(content.items,page.getViewport({scale:1}))){
        const direction=row.some(cell=>cell.rtl)?[...row].reverse():row;
        const source=poPdfText(direction.map(cell=>cell.text).join(' '));
        if(!source)continue;
        text.push(source);
        const nextHeader=poPdfHeader(row);
        if(nextHeader){header=nextHeader;continue;}
        if(/^(?:sub\s*total|grand\s*total|total\b|net\s*total|vat\b|مجموع|الإجمالي|الاجمالي|المجموع|الضريبة)/iu.test(source)){
          header=null;continue;
        }
        if(!header)continue;
        const line=poPdfReadLine(row,header);
        if(line)lines.push(line);
        else if(row.length>1||row.some(cell=>poPdfNumber(cell.text)!==null))skipped++;
      }
      page.cleanup();
    }
    const fields=poPdfFieldsFromLines(text);
    const currency=text.map(line=>line.match(/(?:currency\s*[:：]?\s*|العملة\s*[:：]?\s*)(SAR|USD|EUR|AED|GBP|KWD|QAR|BHD|OMR)\b/iu)?.[1]).find(Boolean);
    return {fields,lines,skipped,text:text.join('\n').slice(0,36000),currency:currency?.toUpperCase()||'',
      customerId:poPdfCustomer(fields,text,partyChoices(partyList('cust')))};
  }finally{closeCustomerPoPdf(task);}
}

const poPdfReview=new WeakMap();
function customerPoSourceForm(record){
  const label=text=>esc(ERPText.text(text));
  return `<fieldset class="erp-cpo-source"><legend>${label('Original customer PO')}</legend>
    <label>${label('PDF, PNG or JPEG up to 2 MiB')}<input type="file" name="sourceFile" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" onchange="resetCustomerPoAnalysis(this.form)"></label>
    <div class="actions"><button type="button" class="ghost" onclick="reviewCustomerPoPdf(this.form)">${label('Analyze PDF')}</button>
    <button type="button" class="ghost" onclick="previewPickedPurchaseOrder(this.form)">${label('Preview selected file')}</button>
    ${record.sourceAttachment?`<button type="button" class="ghost" data-id="${esc(record.id)}" onclick="wfOpenAttachment(this.dataset.id)">${label('Preview original PO')}</button>`:''}</div>
    ${record.sourceAttachment?`<p class="muted" dir="auto">${esc(record.sourceAttachment.name)}</p>
      <label class="chk"><input type="checkbox" name="removeAttachment" value="yes"> ${label('Remove attachment')}</label>`:''}
    <div data-po-review aria-live="polite"></div>
  </fieldset>`;
}
function resetCustomerPoAnalysis(form){
  poPdfReview.delete(form);
  form.querySelector('[data-po-review]').replaceChildren();
}
async function previewPickedPurchaseOrder(form){
  const file=form.elements.sourceFile.files?.[0];
  if(!file)return toast('Choose the original purchase order first.',true);
  try{await previewOriginalPo(await ERPPoAttachment.fromFile(file));}
  catch(error){toast(error.message,true);}
}
async function reviewCustomerPoPdf(form){
  const file=form.elements.sourceFile.files?.[0];
  if(!file)return toast('Choose the original purchase order first.',true);
  const output=form.querySelector('[data-po-review]');
  const state={file,result:null};
  poPdfReview.set(form,state);
  output.textContent=ERPText.text('Analyzing PDF…');
  try{
    const source=await ERPPoAttachment.fromFile(file);
    const result=await analyzeCustomerPoPdf(source);
    if(poPdfReview.get(form)!==state||!form.isConnected)return;
    state.result=result;
    renderCustomerPoReview(output,result);
  }catch(error){
    if(poPdfReview.get(form)!==state||!form.isConnected)return;
    const messages=['PDF analysis requires a PDF file.','Analyze a PDF with 30 pages or fewer. You can still attach the original.',
      'PDF analysis is available in the web workspace.','Choose a PDF, PNG or JPEG up to 2 MiB.'];
    output.textContent=ERPText.text(messages.includes(error.message)?error.message:'Could not read this PDF. You can attach it and complete the order manually.');
  }
}
function renderCustomerPoReview(output,result){
  const tr=value=>esc(ERPText.text(value));
  if(!result.text){
    output.textContent=ERPText.text('This PDF has no selectable text. Attach it and enter the order details manually.');
    return;
  }
  const labels={custPoNo:'Customer PO number',date:'Document date',validFrom:'Valid from',validTo:'Valid until',payTerms:'Payment terms',site:'Project site',buyer:'Buyer shown on PDF'};
  const headers=Object.entries(result.fields).map(([key,value])=>`<div><b>${tr(labels[key])}</b> <span dir="auto">${esc(value)}</span></div>`).join('');
  const currencyMismatch=result.currency&&result.currency!=='SAR';
  const any=result.lines.length||Object.keys(result.fields).some(key=>key!=='buyer')||result.customerId;
  output.innerHTML=`<h4>${tr('Review extracted order data')}</h4>${headers}
    ${result.customerId?`<div><b>${tr('Matched customer')}</b> <span dir="auto">${esc(custName(result.customerId))}</span></div>`:''}
    ${result.lines.length?`<div class="table-scroll"><table class="data"><thead><tr><th>${tr('Description')}</th><th>${tr('Unit')}</th><th>${tr('Qty')}</th><th>${tr('Rate')}</th></tr></thead><tbody>${result.lines.map(line=>`<tr><td dir="auto">${esc(line.desc)}</td><td>${esc(line.unit)}</td><td>${esc(line.qty)}</td><td>${esc(line.price)}</td></tr>`).join('')}</tbody></table></div>`:
    `<p>${tr('No complete item rows were recognized. Enter them from the original file.')}</p>`}
    ${result.skipped?`<p class="muted">${esc(ERPText.phrase('{0} possible item rows need manual review.',result.skipped))}</p>`:''}
    ${result.lines.some(line=>line.amount!==null&&Math.abs(line.qty*line.price-line.amount)>.05)?`<p class="muted">${tr('Some printed line totals differ from quantity × rate. Verify discounts and tax on the original.')}</p>`:''}
    ${currencyMismatch?`<p class="muted">${tr('The PDF shows a foreign currency. Only header fields can be applied.')}</p>`:''}
    <p class="muted">${tr('Compare all values against the original. Verify tax, accounts, and customer acceptance before saving.')}</p>
    ${any?`<button type="button" class="ghost" onclick="applyCustomerPoReview(this.form)">${tr('Apply reviewed data')}</button>`:''}
    <details><summary>${tr('Show extracted text')}</summary><pre dir="auto" style="white-space:pre-wrap">${esc(result.text)}</pre></details>`;
}
function applyCustomerPoReview(form){
  const result=poPdfReview.get(form)?.result;
  if(!result)return;
  const replaceLines=!form.elements.editId.value&&result.lines.length&&(!result.currency||result.currency==='SAR');
  const existing=form.querySelector('#wfLines');
  const hasLines=[...existing.querySelectorAll('[name=desc]')].some(input=>input.value.trim());
  if(replaceLines&&hasLines&&!confirm(ERPText.text('Replace current item rows with the PDF item rows?')))return;
  if(form.elements.editId.value&&!confirm(ERPText.text('Apply extracted header values to this existing customer order?')))return;
  for(const name of ['custPoNo','date','validFrom','validTo','payTerms','site']){
    if(result.fields[name])form.elements[name].value=result.fields[name];
  }
  refreshCommercialPayment(form);
  if(!form.elements.editId.value&&result.fields.date&&!result.fields.validFrom)form.elements.validFrom.value=result.fields.date;
  const currentCustomer=form.elements.customerId.value;
  if(result.customerId&&!currentCustomer)wfSetOrderCustomer(form,result.customerId);
  const differentCustomer=result.customerId&&currentCustomer&&currentCustomer!==result.customerId;
  if(replaceLines)existing.innerHTML=result.lines.map(line=>wfRow({
    ...line,unit:line.unit||'EA',descAr:/\p{Script=Arabic}/u.test(line.desc)?line.desc:''
  },'cpo')).join('');
  form.querySelector('[data-po-review]').textContent=ERPText.text(differentCustomer?'The buyer on the PDF differs from the selected customer. Review the customer before saving.':'Review the filled fields and save the order when ready.');
}

