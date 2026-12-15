/* VAT presentation: one data model, A4 print form and native formatted XLSX. */
(function(){
'use strict';
const P=window.ERPProfiles;
const vatLabels=[
 'Standard rated sales','Private Healthcare/ Private Education Sales to citizens','Zero rated domestic sales','Exports','Exempt sales','Total sales',
 'Standard rated domestic purchases','Imports subject to VAT paid at customs','Imports subject to VAT accounted for through reverse charge mechanism','Zero rated purchases','Exempt purchases','Total purchases',
 'Total VAT due for current period','Corrections from previous period (between SAR ±5,000)','VAT credit carried forward from previous period(s)','Net VAT due (or claim)'
];
const detailRows=[1,2,3,4,5,7,8,9,10,11],vatRows=new Set([1,7,8,9]),totalRows=new Set([6,12,13,15,16]);
const state={from:'',to:'',manual:{},reviewOpen:false};
const currency=n=>Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const dateLabel=d=>String(d||'').split('-').reverse().join('.');
const canReport=()=>!window.ERPCloud?.active||['accounting','sales','purchase'].every(m=>ERPAccess.can(ERPCloud.state.user,m));
function baseModel(from,to){
 const sales=emptyCats(),purch=emptyCats();let unclassified=0;
 const add=(dest,doc,sign)=>{let by=doc.byCat;
  if(!by||typeof by!=='object'){by=emptyCats();const lines=doc.lines||[];if(!lines.length||lines.some(l=>!Object.hasOwn(by,l.cat)||!Number.isFinite(Number(l.net))||!Number.isFinite(Number(l.vat)))){unclassified++;return;}for(const l of lines){by[l.cat].taxable=r2(by[l.cat].taxable+Number(l.net));by[l.cat].vat=r2(by[l.cat].vat+Number(l.vat));}}
  addCats(dest,by,sign);
 };
 (S.invoices||[]).filter(i=>inRange(i.date,from,to)).forEach(i=>add(sales,i,1));
 (S.creditNotes||[]).filter(n=>inRange(n.issueDate||n.date,from,to)).forEach(n=>add(sales,n,-1));
 (S.bills||[]).filter(b=>inRange(b.date,from,to)).forEach(b=>add(purch,b,1));
 const value=(x,k)=>r2(Number(x?.[k])||0);
 return {sales,purch,unclassified,rows:{
  1:[value(sales.S,'taxable'),0,value(sales.S,'vat')],2:[0,0,null],3:[value(sales.Z,'taxable'),0,null],4:[0,0,null],5:[value(sales.E,'taxable'),0,null],
  7:[value(purch.S,'taxable'),0,value(purch.S,'vat')],8:[0,0,0],9:[0,0,0],10:[value(purch.Z,'taxable'),0,null],11:[value(purch.E,'taxable'),0,null]
 }};
}
function vatModel(from,to,manual={}){
 const b=baseModel(from,to),rows={};
 for(const n of detailRows){rows[n]=b.rows[n].map((v,c)=>v===null?null:Object.hasOwn(manual,n+'-'+c)?r2(Number(manual[n+'-'+c])||0):v);}
 const sum=(nums,c)=>r2(nums.reduce((n,k)=>n+(rows[k][c]||0),0));
 rows[6]=[0,1,2].map(c=>sum([1,2,3,4,5],c));rows[12]=[0,1,2].map(c=>sum([7,8,9,10,11],c));
 rows[13]=[null,null,r2(rows[6][2]-rows[12][2])];
 rows[14]=[null,null,r2(Number(manual.correction)||0)];
 rows[15]=[null,null,-r2(Math.abs(Number(manual.credit)||0))];
 rows[16]=[null,null,r2(rows[13][2]+rows[14][2]+rows[15][2])];
 const docNet=r2(b.sales.S.vat-b.purch.S.vat);
 const tb=tbCompute({journals:null,target:'posted',display:'all',from,to}),movement=code=>tb.rows.find(x=>x.code===code)?.vals||[0,0,0,0,0,0];
 const a=movement('2100'),p=movement('1300'),ledger=r2((a[3]-a[2])-(p[2]-p[3]));
 return {from,to,company:String((ERPText.language==='ar'?S.company?.nameAr||S.company?.nameEn:S.company?.nameEn||S.company?.nameAr)||''),vatNo:String(S.company?.vatNo||''),rows,base:b.rows,docNet,ledger,difference:r2(ledger-docNet),outSales:b.sales.O.taxable,outPurch:b.purch.O.taxable,manual:Object.keys(manual).length>0,unclassified:b.unclassified};
}
function vatPaper(m){
 const line=n=>{
  const side=n===1?("<td class=\"vat-band vat-band-sale\" rowspan=\"6\"><span>"+ERPText.markupLabel("VAT on Sales")+"</span></td>"):n===7?("<td class=\"vat-band vat-band-purchase\" rowspan=\"10\"><span>"+ERPText.markupLabel("VAT on Purchases")+"</span></td>"):'';
  return `<tr class="vat-line vat-line-${n} ${n<=6?'vat-sale':'vat-purchase'}">${side}<td class="vat-label">${n}- ${esc(ERPText.text(vatLabels[n-1]))}</td>${m.rows[n].map((v,i)=>`<td class="vat-value">${v===null?'':`<span class="vat-number ${totalRows.has(n)||i===2&&vatRows.has(n)?'vat-gold':''}">${currency(v)}</span>`}</td>`).join('')}</tr>`;
 };
 return `<div class="vat-paper" dir="${ERPText.direction}"><header class="vat-paper-head"><strong class="vat-company">${esc(m.company)}</strong><div class="vat-id"><b>${ERPText.markupLabel("VAT Identification Number")}</b><b>: ${esc(m.vatNo)}</b></div><h1>${ERPText.markupLabel("VAT Return Form")}</h1><div class="vat-period"><b>${ERPText.markupLabel("Report Period")}</b><b>: ${dateLabel(m.from)} - ${dateLabel(m.to)}</b></div></header><table class="vat-grid"><colgroup><col class="vat-col-band"><col class="vat-col-label"><col><col><col></colgroup><thead><tr><th colspan="2"></th><th>${ERPText.markupLabel("Amount (SAR)")}</th><th>${ERPText.markupLabel("Adjustment (SAR)")}</th><th>${ERPText.markupLabel("VAT Amount(SAR)")}</th></tr></thead><tbody>${[1,2,3,4,5,6].map(line).join('')}<tr class="vat-gap"><td colspan="5"></td></tr>${[7,8,9,10,11,12,13,14,15,16].map(line).join('')}</tbody></table></div>`;
}
const paperCSS=`
 .vat-paper{font:10pt Arial,Helvetica,sans-serif;color:#101416;background:#fff;width:100%;box-sizing:border-box}
 .vat-paper *{box-sizing:border-box}.vat-paper-head{padding:0 0 1.5mm}.vat-company{display:block;font-size:13.7pt;line-height:1.15;color:#080a0c;font-weight:bold;overflow-wrap:anywhere}
 .vat-id,.vat-period{display:flex;align-items:baseline;gap:3mm;font-size:10.6pt;line-height:1.22;color:#101416;margin-top:1.1mm}.vat-id b:first-child{min-width:66mm}.vat-period b:first-child{min-width:31mm}
 .vat-paper-head h1{font-size:15.1pt;color:#549b98;margin:2.5mm 0 1.2mm;font-weight:bold;line-height:1.1}
 .vat-grid{width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;line-height:1.23;overflow:visible}.vat-col-band{width:3.5%}.vat-col-label{width:39.6%}.vat-grid col:not(.vat-col-band):not(.vat-col-label){width:18.96%}
 .vat-grid th{font-size:10pt;color:#676c70;text-align:center;font-weight:normal;padding:0 0 1.5mm;white-space:nowrap;background:white;border:0}.vat-line td{border:0;padding:0;vertical-align:middle}
 .vat-label{padding:1.9mm 1.9mm!important;font-size:10.4pt;color:#18464b;line-height:1.23;overflow-wrap:normal}.vat-sale .vat-label{background:#e4e5f9}.vat-purchase .vat-label{background:#f3f3dd}
 .vat-band{position:relative;vertical-align:middle;text-align:center;padding:0!important;color:white;font-size:9.5pt;font-weight:bold}.vat-band-sale{background:#07464a}.vat-band-purchase{background:#c4a014}
 .vat-paper[dir="rtl"] .vat-band span{writing-mode:horizontal-tb;transform:none;white-space:normal;font-size:7pt;overflow-wrap:anywhere}.vat-paper[dir="rtl"] .vat-value:last-child{padding-inline-end:0!important}
 .vat-band span{display:inline-block;writing-mode:vertical-rl;transform:rotate(180deg);white-space:nowrap;text-align:center}
 .vat-line{height:8.35mm}.vat-line-2,.vat-line-9,.vat-line-14,.vat-line-15{height:11.4mm}
 .vat-value{padding:0 1.5mm!important}.vat-value:last-child{padding-right:0!important}
 .vat-number{display:block;width:100%;border:1px solid #94989c;border-radius:1.1mm;background:white;padding:.9mm .9mm;text-align:right;line-height:1.16;color:#101416;font-size:10.2pt;white-space:nowrap;font-variant-numeric:tabular-nums}
 .vat-number.vat-gold{background:#c5a314;border-color:#c5a314;color:#181306;font-weight:600}.vat-gap td{height:5.1mm;border:0;background:#fff}
`;
function vatPrintHtml(m){
 return `<!doctype html><html lang="${ERPText.language}" dir="${ERPText.direction}"><head><meta charset="utf-8"><title>${ERPText.text("VAT Return")} - ${esc(m.from)} ${ERPText.text("to")} ${esc(m.to)}</title><style>@page{size:A4 portrait;margin:10mm 7mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;background:#fff}${paperCSS}.vat-print-toolbar{margin:8px auto;padding:8px 12px;max-width:800px;display:flex;justify-content:space-between;gap:8px;background:#edf4f6;font:13px Arial;color:#173b63}.vat-print-toolbar button{background:#173b63;border:0;color:white;padding:8px 15px;border-radius:6px;cursor:pointer}@media screen{body{background:#e3e9ee}.vat-paper{max-width:210mm;margin:10px auto;padding:10mm 7mm;min-height:297mm;background:white;box-shadow:0 2px 12px #5673}}@media print{.vat-print-toolbar{display:none}.vat-paper{margin:0;padding:0}.vat-grid{page-break-inside:avoid}}</style></head><body><div class="vat-print-toolbar"><b>${ERPText.markupLabel("VAT Return Form · A4")}</b><button onclick="window.print()">${ERPText.markupLabel("Print / Save PDF")}</button></div>${vatPaper(m)}</body></html>`;
}
function vatXlsx(m){
 const X='http://schemas.openxmlformats.org/spreadsheetml/2006/main',R='http://schemas.openxmlformats.org/officeDocument/2006/relationships',xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 const x=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
 const cell=(ref,v,style,formula='')=>v===null||v===''?`<c r="${ref}" s="${style}"/>`:typeof v==='number'?`<c r="${ref}" s="${style}">${formula?`<f>${x(formula)}</f>`:''}<v>${v}</v></c>`:`<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
 const row=(i,h,c)=>`<row r="${i}" ht="${h}" customHeight="1">${c}</row>`;
 const rows=[row(1,22,cell('A1',m.company,1)),row(2,17,cell('A2',ERPText.text('VAT Identification Number')+'   : '+m.vatNo,2)),row(3,24,cell('A3',ERPText.text('VAT Return Form'),3)),row(4,18,cell('A4',ERPText.text('Report Period')+'     : '+dateLabel(m.from)+' - '+dateLabel(m.to),2)),row(5,20,cell('D5',ERPText.text('Amount (SAR)'),4)+cell('F5',ERPText.text('Adjustment (SAR)'),4)+cell('H5',ERPText.text('VAT Amount(SAR)'),4))];
 const index=n=>n<=6?n+5:n+6;
 for(let n=1;n<=16;n++){
  if(n===7)rows.push(row(12,13,''));
  const i=index(n),c=[cell('A'+i,ERPText.text(n===1?'VAT on Sales':n===7?'VAT on Purchases':''),n<=6?5:6),cell('B'+i,n+'- '+ERPText.text(vatLabels[n-1]),n<=6?7:8)];
  ['D','F','H'].forEach((k,j)=>{
   const v=m.rows[n][j],style=totalRows.has(n)||j===2&&vatRows.has(n)?10:9;let formula='';
   if(v!==null){
    if(n===6)formula='SUM('+k+'6:'+k+'10)';
    if(n===12)formula='SUM('+k+'13:'+k+'17)';
    if(n===13&&j===2)formula='H11-H18';
    if(n===16&&j===2)formula='SUM(H19:H21)';
    c.push(cell(k+i,v,style,formula));
   }else c.push(cell(k+i,null,0));
  });
  rows.push(row(i,[2,9,14,15].includes(n)?35:25,c.join('')));
 }
 const fills=['none','gray125','07464A','C4A014','E4E5F9','F3F3DD','C5A314'];
 const fillXML=fills.map(f=>f==='none'||f==='gray125'?'<fill><patternFill patternType="'+f+'"/></fill>':'<fill><patternFill patternType="solid"><fgColor rgb="FF'+f+'"/><bgColor indexed="64"/></patternFill></fill>').join('');
 const font=(size,color,bold=false)=>'<font>'+(bold?'<b/>':'')+'<sz val="'+size+'"/><color rgb="FF'+color+'"/><name val="Arial"/></font>';
 const border='<border><left/><right/><top/><bottom/><diagonal/></border><border>'+['left','right','top','bottom'].map(s=>'<'+s+' style="thin"><color rgb="FF999DA1"/></'+s+'>').join('')+'<diagonal/></border>';
 const xf=(f,fill=0,b=0,n=0,align='')=>`<xf numFmtId="${n}" fontId="${f}" fillId="${fill}" borderId="${b}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" ${align?'applyAlignment="1"':''}>${align?'<alignment '+align+'/>':''}</xf>`;
 const styles=xml+`<styleSheet xmlns="${X}"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00;-#,##0.00;0.00"/></numFmts><fonts count="6">${font(10,'18464B')+font(14,'080A0C',true)+font(11,'101416',true)+font(16,'549B98',true)+font(10,'676C70')+font(10,'FFFFFF',true)}</fonts><fills count="7">${fillXML}</fills><borders count="2">${border}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="11">${xf(0)+xf(1)+xf(2)+xf(3)+xf(4,0,0,0,'horizontal="center" vertical="center" wrapText="1"')+xf(5,2,0,0,'horizontal="center" vertical="center" textRotation="90"')+xf(5,3,0,0,'horizontal="center" vertical="center" textRotation="90"')+xf(0,4,0,0,'vertical="center" wrapText="1"')+xf(0,5,0,0,'vertical="center" wrapText="1"')+xf(2,0,1,164,'horizontal="right" vertical="center"')+xf(2,6,0,164,'horizontal="right" vertical="center"')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
 const sheet=xml+`<worksheet xmlns="${X}" xmlns:r="${R}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"${ERPText.language==='ar'?' rightToLeft="1"':''}/></sheetViews><cols>${[4.5,44,1.8,19,1.8,19,1.8,19].map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData><mergeCells count="6">${['A1:H1','A2:H2','A3:H3','A4:H4','A6:A11','A13:A22'].map(ref=>`<mergeCell ref="${ref}"/>`).join('')}</mergeCells><pageMargins left="0.27" right="0.27" top="0.37" bottom="0.37" header="0" footer="0"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="1"/></worksheet>`;
 const wb=xml+`<workbook xmlns="${X}" xmlns:r="${R}"><sheets><sheet name="VAT Return Form" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">'VAT Return Form'!$A$1:$H$22</definedName></definedNames><calcPr calcMode="auto" fullCalcOnLoad="1"/></workbook>`;
 const files={
  '[Content_Types].xml':xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
  '_rels/.rels':xml+`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  'xl/workbook.xml':wb,'xl/worksheets/sheet1.xml':sheet,'xl/styles.xml':styles,
  'xl/_rels/workbook.xml.rels':xml+`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`
 };
 const enc=new TextEncoder();return zipStore(Object.entries(files).map(([name,v])=>({name,data:enc.encode(v)})));
}
function makeModel(){return vatModel(state.from,state.to,state.manual);}
function refreshPreview(){
 const m=makeModel(),preview=document.getElementById('vatPreview');if(preview)preview.innerHTML=vatPaper(m);
 const net=document.getElementById('vatNet');if(net){net.textContent=currency(m.rows[16][2]);net.className=m.rows[16][2]<0?'vat-net refund':'vat-net';}
}
function qaInput(n,c,v){
 return v===null?'<span class="vat-not-applicable">—</span>':`<input type="number" step="0.01" value="${v}" data-vat-key="${n}-${c}" aria-label="Box ${n} ${['amount','adjustment','VAT'][c]}" onchange="vatEdit(this)">`;
}
window.vatEdit=function(input){
 const k=input.dataset.vatKey,n=Number(input.value);
 if(input.value===''||!Number.isFinite(n)||Math.abs(n)>1e12){toast('Enter a valid amount.',true);return;}
 if(k==='correction'&&Math.abs(n)>5000){toast('The correction field is limited to ±5,000 in this form.',true);input.value=state.manual[k]||0;return;}
 if(k==='credit'&&n<0){toast('Enter the credit as a positive amount.',true);input.value=state.manual[k]||0;return;}
 state.manual[k]=r2(n);refreshPreview();
};
window.vatSetPeriod=function(e){
 e.preventDefault();const f=e.target;if(!f.from.value||!f.to.value||f.from.value>f.to.value){toast('Choose a valid reporting period.',true);return false;}
 if(state.from!==f.from.value||state.to!==f.to.value)state.manual={};
 state.from=f.from.value;state.to=f.to.value;render();return false;
};
window.vatReload=function(){state.manual={};render();toast('VAT form rebuilt from posted documents');};
window.vatExport=function(kind){
 if(!canReport())return toast('Sales, purchase and accounting read access are required.',true);
 if(document.getElementById('vatPeriodForm')?.from.value!==state.from||document.getElementById('vatPeriodForm')?.to.value!==state.to)return toast('Apply the selected period before exporting.',true);
 if([...document.querySelectorAll('[data-vat-key]')].some(i=>i.value===''||!i.validity.valid||!Number.isFinite(Number(i.value))||Math.abs(Number(i.value))>1e12))return toast('Review invalid or blank values before exporting.',true);
 const m=makeModel();if(m.unclassified)return toast('Some documents have no usable VAT classification. Correct those records before exporting.',true);if(kind==='pdf')dpOpen(vatPrintHtml(m));else{saveFile('VAT-Return_'+m.from+'_'+m.to+'.xlsx',vatXlsx(m));toast('VAT Return exported');}
};
function vatView(){
 if(!state.from){state.from=today();state.to=today();}
 if(!canReport())return ("<div class=\"card\"><h2>"+ERPText.markupLabel("VAT Return")+"</h2><p>Accounting, Sales and Purchase read access is required to prepare a complete VAT report.</p></div>");
 const m=makeModel();
 return `<div class="acc-page-heading"><div><span class="acc-eyebrow">ACCOUNTING / TAX REPORTING</span><h2>${ERPText.markupLabel("VAT Return")}</h2><p>Prepare and review the 16-box return form.</p></div><div class="acc-page-actions"><button type="button" onclick="vatExport('pdf')">${P.icon('file')} ${ERPText.markupLabel("Print / PDF")}</button><button class="ghost" type="button" onclick="vatExport('xlsx')">${P.icon('download')} ${ERPText.markupLabel("Excel")}</button></div></div>
 <div class="vat-controls card"><form id="vatPeriodForm" onsubmit="return vatSetPeriod(event)"><label>Period start<input type="date" name="from" required value="${state.from}"></label><label>Period end<input type="date" name="to" required value="${state.to}"></label><button type="submit">Apply period</button><button type="button" class="ghost" onclick="vatReload()">Reset to documents</button></form><div class="vat-net-panel"><small>Net VAT due / claim (SAR)</small><strong id="vatNet" class="vat-net ${m.rows[16][2]<0?'refund':''}">${currency(m.rows[16][2])}</strong></div></div>
 <div class="vat-screen-grid"><div class="card vat-preview-card"><div class="vat-preview-heading"><b>Return preview</b><span>A4 · Portrait</span></div><div class="vat-preview-scroll"><div id="vatPreview">${vatPaper(m)}</div></div></div><aside class="card vat-check-card"><h3>${ERPText.markupLabel("Document reconciliation")}</h3><dl><dt>VAT from documents</dt><dd>${currency(m.docNet)}</dd><dt>VAT ledger (2100 − 1300)</dt><dd>${currency(m.ledger)}</dd><dt>${ERPText.markupLabel("Difference")}</dt><dd class="${Math.abs(m.difference)>.005?'bad':'good'}">${currency(m.difference)}</dd><dt>Out-of-scope sales / purchases</dt><dd>${currency(m.outSales)} / ${currency(m.outPurch)}</dd></dl>${m.unclassified?`<p class="bad"><b>${m.unclassified} document(s) have no usable VAT categories. Export is blocked until corrected.</b></p>`:''}<p class="muted">Review tax treatment and reconciliation before submission. The ERP does not automatically identify exports, healthcare, customs, reverse charge or carried-forward credits from the existing document categories.</p><p class="muted">Manual form changes below affect this export only, and do not post accounting entries.</p></aside></div>
 <details class="card vat-review-card" ${state.reviewOpen?'open':''} ontoggle="vatReviewToggle(this)"><summary><b>${P.icon('edit')} Review adjustments and special VAT boxes</b><small>Amounts can be corrected for this report only.</small></summary><p class="muted">Review boxes 2, 4, 8 and 9 where applicable. Reclassify amounts from the automatic totals before adding them elsewhere, to avoid double counting. VAT fields reflect recorded tax by default; entered adjustments and VAT amounts require review.</p><div class="vat-review-scroll"><table class="vat-review-table"><thead><tr><th>Box</th><th>${ERPText.markupLabel("Amount (SAR)")}</th><th>${ERPText.markupLabel("Adjustment (SAR)")}</th><th>VAT (SAR)</th></tr></thead><tbody>${detailRows.map(n=>`<tr><td><b>${n}</b> ${esc(vatLabels[n-1])}</td>${m.rows[n].map((v,c)=>'<td>'+qaInput(n,c,v)+'</td>').join('')}</tr>`).join('')}<tr><td>14 · Corrections from previous period</td><td colspan="2"></td><td><input type="number" step=".01" min="-5000" max="5000" value="${m.rows[14][2]}" data-vat-key="correction" aria-label="Prior period VAT correction" onchange="vatEdit(this)"></td></tr><tr><td>15 · Credit carried forward (enter positive amount)</td><td colspan="2"></td><td><input type="number" step=".01" min="0" value="${Math.abs(m.rows[15][2])}" data-vat-key="credit" aria-label="VAT credit carried forward" onchange="vatEdit(this)"></td></tr></tbody></table></div></details>`;
}
window.vatReviewToggle=e=>{state.reviewOpen=e.open;};
window.ERPReturnForm={model:vatModel,html:vatPrintHtml,xlsx:vatXlsx};
// Legacy reports that choose VAT now use the same current form and exports.
const oldRep=VIEWS.rep;
VIEWS.rep=()=>rep.type==='vat'?'<button class="ghost" type="button" onclick="rep.type=\'tb\';render()">Other account reports</button>'+vatView():oldRep();
VIEWS.vatr=vatView;vVAT=vatView;
VIEWS.vrev=()=>auditCard();
const prevRender=render;
render=function(){const result=prevRender.apply(this,arguments);const el=document.getElementById('app');if(el?.classList)el.classList.toggle('acc-workspace',appOfView(view)==='accounting');return result;};
})();
