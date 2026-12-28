/* Excel for the accounting reports and statements, set out like their PDF: the Sumou letterhead, the title and period,
   navy column headings, section and total rows, amounts as numbers, A4 landscape. The VAT return has its own export.
   sheet = {name, title, sub:[text], rows:[{k, c:[values], span?:[columns per cell]}]}
   k: '' line, hdr, sec, head, partner, tot, grand, label, info (label and value), kl (figure names), kv (figures), gap */
const RXL_STYLE={'':[0,0],hdr:[2,2],sec:[3,3],head:[4,4],partner:[5,5],tot:[6,6],grand:[7,7],label:[8,8],info:[9,10],kl:[11,11],kv:[12,12],title:[13,13],sub:[14,14],rule:[15,15]};
// [font, fill, border, bold-number variant]
function rxlStyles(){
  const font=(c,o='',sz=10)=>`<font>${o}<sz val="${sz}"/><color rgb="FF${c}"/><name val="Calibri"/><family val="2"/></font>`,b='<b/>';
  const fonts=[font('1B2430'),font('FFFFFF',b),font('062E63',b),font('38557D','<i/>'),font('5B6B7C','',9),font('062E63',b,13),font('062E63',b,18)];
  const solid=c=>`<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`;
  const fills=['<fill><patternFill patternType="none"/></fill>','<fill><patternFill patternType="gray125"/></fill>',solid('062E63'),solid('38557D'),solid('E8EDF4')];
  const edge=(side,c,w='thin')=>`<${side} style="${w}"><color rgb="FF${c}"/></${side}>`;
  const borders=['<border><left/><right/><top/><bottom/><diagonal/></border>',`<border><left/><right/><top/>${edge('bottom','D5DCE6')}<diagonal/></border>`,
    `<border><left/><right/>${edge('top','062E63','medium')}${edge('bottom','D5DCE6')}<diagonal/></border>`,`<border><left/><right/><top/>${edge('bottom','F47206','medium')}<diagonal/></border>`];
  // style: font, fill, border, alignment
  const S0=[[0,0,1],[0,0,1],[1,2,0],[1,3,0],[2,4,1],[3,0,1],[2,0,1],[2,0,2],[2,0,0],[4,0,0],[0,0,0],[4,0,0,'right'],[5,0,0],[6,0,0,'right'],[4,0,0,'right'],[0,0,3]];
  const xf=([f,fl,bd,h],fmt,right)=>`<xf numFmtId="${fmt}" fontId="${f}" fillId="${fl}" borderId="${bd}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="${h||right?0:1}"${h||right?` horizontal="${h||'right'}"`:''}/></xf>`;
  const n=S0.length;
  // 0..n-1 text, then amounts (#,##0.00), then whole numbers and percentages for the same looks.
  const all=[...S0.map(s=>xf(s,0)),...S0.map(s=>xf(s,4,true)),...S0.map(s=>xf(s,3,true))];
  return {n,xml:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${all.length}">${all.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`};
}
function reportXlsx(filename,sheets){saveFile(filename,reportXlsxBlob(sheets));}
function reportXlsxBlob(sheets){
  const files=[],put=(name,xml)=>files.push({name,data:typeof xml==='string'?new TextEncoder().encode(xml):xml});
  const X='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',ns='http://schemas.openxmlformats.org/',rels=ns+'officeDocument/2006/relationships',main=ns+'spreadsheetml/2006/main',mime='application/vnd.openxmlformats-officedocument.';
  const x=v=>String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const col=i=>{let t='',n=i;do{t=String.fromCharCode(65+n%26)+t;n=Math.floor(n/26)-1;}while(n>=0);return t;};
  const link=(i,type,target)=>`<Relationship Id="rId${i}" Type="${rels}/${type}" Target="${target}"/>`,links=body=>`${X}<Relationships xmlns="${ns}package/2006/relationships">${body}</Relationships>`;
  const st=rxlStyles(),own=letterheadSource()==='builtin',rtl=ERPText.language==='ar',company=soaSeller(),names=[];
  sheets.forEach((s,i)=>{
    const n=i+1,name=x(String(s.name).replace(/[\\/?*[\]:]/g,' ').slice(0,31));names.push(name);
    const W=Math.max(2,...s.rows.map(r=>(r.span?r.span.reduce((a,b)=>a+b,0):r.c.length)));
    // Column widths follow the figures and names under the headings.
    const widths=Array(W).fill(11);
    s.rows.forEach(r=>{let at=0;r.c.forEach((v,j)=>{const span=r.span?.[j]||1;if(span===1&&!['label','sec','gap'].includes(r.k)&&v!==''&&v!=null){const len=typeof v==='number'?Math.abs(v).toFixed(2).length*1.35+2:String(v).length+2;widths[at]=Math.min(46,Math.max(widths[at],len));}at+=span;});});
    // A narrow report is widened to a page, so the letterhead keeps its size.
    const grow=130/widths.reduce((a,b)=>a+b,0);if(grow>1)widths.forEach((w,c)=>widths[c]=Math.round(w*grow*10)/10);
    const px=widths.map(w=>Math.round(w*7+5)),total=px.reduce((a,b)=>a+b,0),rows=[],merges=[];
    let r=0,head=0;
    const add=(cells,ht)=>rows.push(`<row r="${++r}"${ht?` ht="${ht}" customHeight="1"`:''}>${cells}</row>`);
    const blank=style=>Array.from({length:W},(_,c)=>`<c r="${col(c)}${r+1}" s="${style}"/>`).join('');
    const across=(text,style,ht)=>{merges.push(`A${r+1}:${col(W-1)}${r+1}`);add(`<c r="A${r+1}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${x(text)}</t></is></c>`+blank(style).replace(/<c r="A\d+"[^>]*\/>/,''),ht);};
    const imgW=Math.min(total,900),imgH=Math.round(imgW*221/1588);
    if(own){add('',Math.round(imgH*0.75)+8);}
    else{across(company.nameEn||'',12);if(company.nameAr)across(company.nameAr,12);if(company.cr)across('C.R. No.: '+company.cr,14-5);}
    across(s.title,13,26);
    (s.sub||[]).filter(Boolean).forEach(t=>across(t,14));
    add(blank(15),6);add('',8);
    for(const row of s.rows){
      if(row.k==='gap'){add('',8);continue;}
      const [text]=RXL_STYLE[row.k]||RXL_STYLE[''];let c=0,cells='';
      if(row.k==='hdr'&&!head)head=r+1;
      row.c.forEach((v,j)=>{
        const span=row.span?.[j]||1,style=row.k==='info'&&j===0?RXL_STYLE.info[0]:row.k==='info'?RXL_STYLE.info[1]:text,ref=col(c)+(r+1);
        if(typeof v==='number'&&isFinite(v))cells+=`<c r="${ref}" s="${style+st.n*(Number.isInteger(v)&&(row.whole===true||row.whole&&row.whole.includes(j))?2:1)}"><v>${v}</v></c>`;
        else if(v===''||v==null)cells+=`<c r="${ref}" s="${style}"/>`;
        else cells+=`<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
        for(let k=1;k<span;k++)cells+=`<c r="${col(c+k)}${r+1}" s="${style}"/>`;
        if(span>1)merges.push(`${col(c)}${r+1}:${col(c+span-1)}${r+1}`);
        c+=span;
      });
      // A section band or a heading runs to the last column.
      if(['hdr','sec','head','partner','tot','grand',''].includes(row.k))for(;c<W;c++)cells+=`<c r="${col(c)}${r+1}" s="${text}"/>`;
      add(cells);
    }
    const foot=own?'&L&8Sumou Al Awael General Contracting Company Ltd.&C&8www.sumoua.com   +966 13 330 0199   info@sumoua.com&R&8Page &P of &N':`&L&8${x(String(company.nameEn||'').replace(/&/g,'&&'))}&R&8Page &P of &N`;
    // The headings stay in view when they sit near the top.
    const pane=head&&head<=14?`<pane ySplit="${head}" topLeftCell="A${head+1}" activePane="bottomLeft" state="frozen"/>`:'';
    put(`xl/worksheets/sheet${n}.xml`,`${X}<worksheet xmlns="${main}" xmlns:r="${rels}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"${rtl?' rightToLeft="1"':''}>${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${widths.map((w,c)=>`<col min="${c+1}" max="${c+1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData>${s.list&&head&&s.rows.length>1?`<autoFilter ref="A${head}:${col(W-1)}${head+s.rows.filter(z=>z.k!=='tot').length-1}"/>`:''}${merges.length?`<mergeCells count="${merges.length}">${merges.map(m=>`<mergeCell ref="${m}"/>`).join('')}</mergeCells>`:''}<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.4" bottom="0.6" header="0.2" footer="0.25"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>${foot.replace(/&/g,'&amp;')}</oddFooter></headerFooter>${own?'<drawing r:id="rId1"/>':''}</worksheet>`);
    s.head=head;
    if(own){
      const E=9525,left=Math.round((total-imgW)/2);
      put(`xl/worksheets/_rels/sheet${n}.xml.rels`,links(link(1,'drawing',`../drawings/drawing${n}.xml`)));
      put(`xl/drawings/drawing${n}.xml`,`${X}<xdr:wsDr xmlns:xdr="${ns}drawingml/2006/spreadsheetDrawing" xmlns:a="${ns}drawingml/2006/main" xmlns:r="${rels}"><xdr:absoluteAnchor><xdr:pos x="${left*E}" y="${4*E}"/><xdr:ext cx="${imgW*E}" cy="${imgH*E}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Sumou letterhead"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:absoluteAnchor></xdr:wsDr>`);
      put(`xl/drawings/_rels/drawing${n}.xml.rels`,links(link(1,'image','../media/letterhead.jpeg')));
    }
  });
  if(own)put('xl/media/letterhead.jpeg',dataUriBytes(SUMOU_HEAD));
  put('_rels/.rels',links(link(1,'officeDocument','xl/workbook.xml')));
  put('xl/styles.xml',st.xml);
  put('xl/_rels/workbook.xml.rels',links(sheets.map((_,i)=>link(i+1,'worksheet',`worksheets/sheet${i+1}.xml`)).join('')+link(sheets.length+1,'styles','styles.xml')));
  const titles=sheets.map((s,i)=>s.head?`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${names[i].replace(/&apos;/g,"&apos;&apos;")}'!$${s.head}:$${s.head}</definedName>`:'').join('');
  const marker=sheets[0].list&&sheets[0].head?`<definedName name="SumouListHeader" hidden="1">${sheets[0].head}</definedName>`:'';
  put('xl/workbook.xml',`${X}<workbook xmlns="${main}" xmlns:r="${rels}"><sheets>${names.map((name,i)=>`<sheet name="${name}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets>${titles||marker?`<definedNames>${marker}${titles}</definedNames>`:''}</workbook>`);
  const type=(part,t)=>`<Override PartName="/${part}" ContentType="${mime}${t}+xml"/>`;
  put('[Content_Types].xml',`${X}<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/>${type('xl/workbook.xml','spreadsheetml.sheet.main')}${type('xl/styles.xml','spreadsheetml.styles')}${sheets.map((_,i)=>type(`xl/worksheets/sheet${i+1}.xml`,'spreadsheetml.worksheet')+(own?type(`xl/drawings/drawing${i+1}.xml`,'drawing'):'')).join('')}</Types>`);
  return zipStore(files,mime+'spreadsheetml.sheet');
}
/* A list (headings and rows) as one sheet of the same design. amounts: the columns shown with two decimals; without it,
   text that is written as a decimal amount becomes a number. A row may carry kind 'h' (section) or 't' (total). */
function listSheet(name,title,sub,headers,rows,amounts){
  return {name,title,sub,list:true,rows:[{k:'hdr',c:headers},...rows.map(row=>{
    const c=Array.from({length:headers.length},(_,i)=>{const v=row[i]??'';return !amounts&&typeof v==='string'&&/^-?\d+\.\d{1,4}$/.test(v)?Number(v):v;});
    const k=row.kind==='h'?'sec':row.kind==='t'||/^(total|grand total|الإجمالي)$/i.test(String(c[0]).trim())?'tot':'';
    return {k,c:k==='sec'?[c[0]]:c,whole:amounts?c.map((_,i)=>amounts.includes(i)?-1:i).filter(i=>i>=0):false};
  })]};
}
const listXlsx=(filename,title,headers,rows)=>reportXlsx(filename,[listSheet(title,title,[today()],headers,rows)]);
