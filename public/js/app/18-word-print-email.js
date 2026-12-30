/* ---------- purchase order as a native Word file (.docx), built in the browser ---------- */
const CRC_T=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
function crc32u(buf){let c=0xFFFFFFFF;for(let i=0;i<buf.length;i++)c=CRC_T[(c^buf[i])&0xFF]^(c>>>8);return (c^0xFFFFFFFF)>>>0;}
const DOCX_MIME='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
function zipStore(files,type=DOCX_MIME){ // files: [{name, data:Uint8Array}] -> Blob (ZIP, no compression)
  const enc=new TextEncoder(), parts=[], central=[]; let offset=0;
  files.forEach(f=>{
    const name=enc.encode(f.name), crc=crc32u(f.data), size=f.data.length;
    const lh=new DataView(new ArrayBuffer(30));
    lh.setUint32(0,0x04034b50,true); lh.setUint16(4,20,true); lh.setUint16(12,0x21,true);
    lh.setUint32(14,crc,true); lh.setUint32(18,size,true); lh.setUint32(22,size,true); lh.setUint16(26,name.length,true);
    parts.push(new Uint8Array(lh.buffer), name, f.data);
    const ch=new DataView(new ArrayBuffer(46));
    ch.setUint32(0,0x02014b50,true); ch.setUint16(4,20,true); ch.setUint16(6,20,true); ch.setUint16(14,0x21,true);
    ch.setUint32(16,crc,true); ch.setUint32(20,size,true); ch.setUint32(24,size,true); ch.setUint16(28,name.length,true); ch.setUint32(42,offset,true);
    central.push(new Uint8Array(ch.buffer), name);
    offset+=30+name.length+size;
  });
  const cdSize=central.reduce((n,c)=>n+c.length,0);
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true); end.setUint16(8,files.length,true); end.setUint16(10,files.length,true); end.setUint32(12,cdSize,true); end.setUint32(16,offset,true);
  return new Blob([...parts,...central,new Uint8Array(end.buffer)],{type});
}
function dataUriBytes(uri){const b=atob(uri.split(',')[1]);const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u;}
function wRun(t,o={}){
  return `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/>${o.b?'<w:b/><w:bCs/>':''}${o.color?`<w:color w:val="${o.color}"/>`:''}<w:sz w:val="${o.sz||20}"/><w:szCs w:val="${o.sz||20}"/>${o.rtl?'<w:rtl/>':''}</w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
}
function wPara(content,o={}){
  const rtl=typeof content==='string'&&/[؀-ۿ]/.test(content);
  if(rtl&&!o.rtl)o={...o,rtl:true};
  const runs=Array.isArray(content)?content.map(r=>wRun(r.t,{...o,...r})).join(''):(content===''?'':wRun(content,o));
  return `<w:p><w:pPr>${o.keep?'<w:keepNext/>':''}${o.pb?'<w:pageBreakBefore/>':''}${o.rtl?'<w:bidi/>':''}${o.shade?`<w:shd w:val="clear" w:color="auto" w:fill="${o.shade}"/>`:''}<w:spacing w:before="${o.before||0}" w:after="${o.after??60}" w:line="${o.line||264}" w:lineRule="auto"/>${o.ind?`<w:ind w:left="${o.ind}" w:hanging="${o.hang||0}"/>`:''}<w:jc w:val="${o.align||(o.rtl?'right':'left')}"/></w:pPr>${runs}</w:p>`;
}
function wCell(paras,w,o={}){
  return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${o.span?`<w:gridSpan w:val="${o.span}"/>`:''}${o.fill?`<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>`:''}</w:tcPr>${paras||wPara('')}</w:tc>`;
}
function wTable(rows,widths,border='888888'){
  const b=v=>`<w:${v} w:val="single" w:sz="4" w:space="0" w:color="${border}"/>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a,c)=>a+c,0)}" w:type="dxa"/><w:tblBorders>${['top','left','bottom','right','insideH','insideV'].map(b).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="90" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar></w:tblPr>
    <w:tblGrid>${widths.map(w=>`<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`;
}
function wRow(cells,header=false,noSplit=false,height=0){const tp=(header||noSplit||height)?`<w:trPr>${noSplit?'<w:cantSplit/>':''}${height?`<w:trHeight w:val="${height}"/>`:''}${header?'<w:tblHeader/>':''}</w:trPr>`:'';return `<w:tr>${tp}${cells}</w:tr>`;}
const wordInlinePng=(rid,id,name,cx,cy)=>`<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="${name}"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${name}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
function wordCommercialParty(p,documentAttention){
  return commercialPartyFields(p,documentAttention).map(([label,value])=>
    wPara(ERPText.text(label)+' '+value,{sz:18,after:20})
  ).join('');
}
function wordTermRuns(text,options){
  return text.split('\n').map(line=>wRun(line,options)).join('<w:r><w:br/></w:r>');
}
function poDocxBlob(d,art=null){
  d=vendorCopy(d);
  const w=purchaseDocumentWording(d);
  const s=S.company||{}, su=S.suppliers.find(x=>x.id===d.supplierId)||{};
  const paras=t=>String(t||'').split('\n').map(x=>x.trim()).filter(Boolean);
  const TEXT=9906, NAVY='173B63', TINT='DCE5EE', ZEBRA='F8FAFC', LABEL='EEF2F6', GREY='5B6876';
  const bar=t=>wPara(t,{b:true,color:NAVY,sz:22,before:120,after:60,shade:'EEF2F6',keep:true,ind:80,line:240});
  // Keep Word tables distinct without an entire blank text line.
  const gap='<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="40" w:lineRule="exact"/><w:rPr><w:sz w:val="4"/></w:rPr></w:pPr></w:p>';
  const payLbl=commercialPaymentLabel(d.payTerms);
  // Inline first-page letterhead: flows before the document title, without overlap.
  const lhBytes=dataUriBytes(LETTERHEAD);
  const dv=new DataView(lhBytes.buffer,lhBytes.byteOffset);
  const pxW=dv.getUint32(16), pxH=dv.getUint32(20);
  const cx=TEXT*635, cy=Math.round(cx*pxH/pxW);
  const lhPara=`<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="1" name="Letterhead" descr="Company letterhead"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="letterhead.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  // 1. parties and order details
  const W_HALF=[4953,4953];
  const supAddr=su.address?paras(su.address).map(x=>wPara(x,{after:20})).join(''):'';
  const coAddr=vendorAddress(s,`${s.street||''} ${s.city||''}${s.postal?'-'+s.postal:''}`.trim());
  const partyTable=wTable(
    wRow(wCell(wPara(ERPText.text("TO · SUPPLIER / VENDOR"),{b:true,color:NAVY,sz:18}),W_HALF[0],{fill:TINT})+wCell(wPara(ERPText.text("PLACED BY · PURCHASER"),{b:true,color:NAVY,sz:18}),W_HALF[1],{fill:TINT}),true)
   +wRow(wCell(wPara(su.name||'',{b:true,color:NAVY,sz:22,after:20})+wPara(su.nameAr||'',{rtl:true,align:'right',after:20})+supAddr+wordCommercialParty(su),W_HALF[0])
        +wCell(wPara(s.nameEn||'',{b:true,color:NAVY,sz:22,after:20})+wPara(s.nameAr||'',{rtl:true,align:'right',after:20})+(s.crn?wPara('C.R : '+s.crn,{after:20}):'')+(s.vatNo?wPara('VAT : '+s.vatNo,{after:20}):'')+(coAddr?wPara(coAddr,{after:20}):'')+(s.phone?wPara(s.phone,{after:20}):''),W_HALF[1])),W_HALF,'B7C4D2');
  const titleTable=wTable(wRow(wCell(wPara(ERPText.text("PROCUREMENT DOCUMENT"),{b:true,color:GREY,sz:16,after:30})+wPara(ERPText.text("PURCHASE ORDER"),{b:true,color:NAVY,sz:45,after:30}),6906)+wCell(wPara(ERPText.text("ORDER NO."),{b:true,color:GREY,sz:16,align:'right',after:30})+wPara(d.no,{b:true,color:NAVY,sz:24,align:'right',after:30}),3000,{fill:LABEL}),false,true),[6906,3000],'FFFFFF');
  const mw=[3302,3302,3302];
  const metaTable=wTable(wRow([['ORDER DATE',qtDMY(d.date)],['CURRENCY','SAR'],['PAYMENT TERMS',payLbl||'—']].map(([k,v],i)=>wCell(wPara(ERPText.text(k),{b:true,color:GREY,sz:16,after:25})+wPara(v,{b:true,color:NAVY,sz:20,after:35}),mw[i],{fill:LABEL})).join(''),false,true),mw,'DCE5EE');
  // 2. items
  const W_ITEMS=[520,3966,1000,720,1800,1900];
  const hAlign=['center','left','center','center','right','right'];
  const hdr=['#','DESCRIPTION','UOM','QTY','UNIT PRICE (SAR)','MOB DEMOB (SAR)'].map((t,i)=>wCell(wPara(ERPText.text(t),{b:true,color:'FFFFFF',sz:18,align:hAlign[i]}),W_ITEMS[i],{fill:NAVY})).join('');
  const itemRows=d.lines.map((l,i)=>{
    const o=i%2===1?{fill:ZEBRA}:{};
    const descParas=(l.descAr?wPara(l.descAr,{rtl:true,align:'right',after:20}):'')+wPara(l.desc,{after:20});
    return wRow(
      wCell(wPara(String(i+1),{align:'center'}),W_ITEMS[0],o)+wCell(descParas,W_ITEMS[1],o)
      +wCell(wPara(commercialUnitLabel(l.unit),{align:'center'}),W_ITEMS[2],o)+wCell(wPara(String(l.qty),{align:'center'}),W_ITEMS[3],o)
      +wCell(wPara(l.mobRow?'–':'SAR '+fmt(l.price),{align:'right'}),W_ITEMS[4],o)
      +wCell(wPara(l.mobRow?'SAR '+fmt(l.price):'–',{align:'right'}),W_ITEMS[5],o),false,true);
  }).join('');
  const itemsTable=wTable(wRow(hdr,true)+itemRows,W_ITEMS,'B7C4D2');
  const sumRow=(l,v,bold)=>wRow(wCell(wPara(ERPText.text(l),{b:bold,color:bold?'FFFFFF':NAVY,sz:18,keep:!bold}),3000,{fill:bold?NAVY:ZEBRA})+wCell(wPara('SAR '+fmt(v),{align:'right',b:bold,color:bold?'FFFFFF':NAVY,sz:18,keep:!bold}),2200,{fill:bold?NAVY:ZEBRA}),false,true);
  const totalsTable=wTable(d.vatShow?sumRow('Subtotal (excl. VAT)',d.net,false)+sumRow('VAT',d.vat,false)+sumRow('GRAND TOTAL (incl. VAT)',d.total,true):sumRow('TOTAL (excl. VAT)',d.net,true),[3000,2200],'DCE5EE').replace('<w:tblBorders>','<w:jc w:val="right"/><w:tblBorders>');
  // 3. terms (numbered 01, 02 ...)
  const termRows=w.termItems.map((x,i)=>`<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="567"/></w:tabs><w:spacing w:before="0" w:after="30" w:line="240" w:lineRule="auto"/><w:ind w:left="567" w:hanging="567"/></w:pPr>${wRun(String(i+1).padStart(2,'0'),{b:true,color:NAVY,sz:18})}<w:r><w:tab/></w:r>${wordTermRuns(x,{sz:18})}</w:p>`).join('');
  // 4. signatures
  const approvalFiles=approvalImageTypes.filter(key=>art?.[key]).map(key=>{
    const data=dataUriBytes(art[key]),png=new DataView(data.buffer,data.byteOffset,data.byteLength);
    const pxWidth=png.getUint32(16),pxHeight=png.getUint32(20);
    const scale=approvalSize(art,key)*36000/Math.max(pxWidth,pxHeight);
    return {name:'purchase-'+key,data,width:Math.round(pxWidth*scale),height:Math.round(pxHeight*scale)};
  });
  const approvalRuns=approvalFiles.map(({name,width,height},i)=>wordInlinePng('rIdApproval'+i,2+i,name,width,height));
  const combinedWidth=approvalFiles.reduce((sum,file)=>sum+file.width,0);
  const approvalParagraph=approvalRuns.length?`<w:p>${approvalRuns.join(combinedWidth>46*36000?'</w:p><w:p>':'')}</w:p>`:'';
  const W_SIG=[1900,3053,1900,3053];
  const sigRow=(a,b,c,dd,hgt=0)=>wRow(wCell(wPara(a,{b:true,color:NAVY,sz:18}),W_SIG[0],{fill:LABEL})+wCell(wPara(b||'',{}),W_SIG[1])
    +wCell(wPara(c,{b:true,color:NAVY,sz:18}),W_SIG[2],{fill:LABEL})+wCell(c==='Signature & Stamp'&&approvalParagraph?approvalParagraph:wPara(dd||'',{}),W_SIG[3]),false,true,hgt);
  const sigTable=wTable(
    wRow(wCell(wPara(ERPText.text("FOR AND ON BEHALF OF SELLER / OWNER"),{b:true,color:NAVY,sz:18}),W_SIG[0]+W_SIG[1],{span:2,fill:TINT})
        +wCell(wPara(ERPText.text("FOR AND ON BEHALF OF BUYER / HIRER"),{b:true,color:NAVY,sz:18}),W_SIG[2]+W_SIG[3],{span:2,fill:TINT}),true)
    +sigRow('Authorized Name','','Authorized Name',w.sigName)
    +sigRow('Title / Capacity','','Title / Capacity',w.sigTitle)
    +sigRow('Mobile no','','Company',s.nameEn||'')
    +sigRow('Signature & Stamp','','Signature & Stamp','',800)
    +sigRow('Date','',"Date",qtDMY(d.date)),W_SIG,'B7C4D2');
  // annexure
  const annexParas=w.annexRows.map(x=>commercialNumber.test(x)?wPara(x,{b:true,color:NAVY,before:60,after:20,sz:18,keep:true}):wPara(x,{after:30,sz:18})).join('');
  const body=[
    lhPara,
    gap,titleTable,gap,
    metaTable,
    bar('1. PARTIES TO THE AGREEMENT'),
    partyTable,
    ...paras(w.intro).map(x=>wPara(x,{before:60,after:40,sz:20})),
    bar('2. DESCRIPTION OF GOODS & DELIVERY'),
    itemsTable,gap,totalsTable,
    d.legacyRateNote?wPara(d.legacyRateNote,{sz:18,color:GREY,after:60}):'',
    bar('3. STANDARD TERMS AND CONDITIONS'),
    termRows,
    ...(w.special.length?[wPara(ERPText.text("Special conditions for this PO"),{b:true,color:NAVY,before:80,after:30,sz:18,keep:true}),...w.special.map(x=>wPara(x,{after:40,sz:18}))]:[]),
    ...paras(w.witness).map(x=>wPara(x,{before:60,after:30,color:GREY,sz:18})),
    bar('4. AUTHORIZATION & SIGNATURES'),
    sigTable,
    bar('Annexure 1 · Standard terms and conditions'),
    annexParas,
    wPara(ERPText.text("This document is not a tax invoice and does not post to the ledger."),{before:100,color:GREY,sz:16})
  ].join('');
  const NS='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
  const footRun=(t)=>wRun(t,{color:GREY,sz:16});
  const fld=(code)=>`<w:fldSimple w:instr=" ${code} "><w:r><w:rPr><w:color w:val="${GREY}"/><w:sz w:val="16"/></w:rPr><w:t>1</w:t></w:r></w:fldSimple>`;
  const ftrXml=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr ${NS}><w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="center"/></w:pPr>${footRun('Page ')}${fld('PAGE')}${footRun(' of ')}${fld('NUMPAGES')}</w:p><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${footRun('This is a system generated purchase order.')}</w:p></w:ftr>`;
  const headerXml=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr ${NS}><w:p/></w:hdr>`;
  const blankHdr=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr ${NS}><w:p/></w:hdr>`;
  const documentXml=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}><w:body>${body}<w:sectPr><w:headerReference w:type="default" r:id="rIdHdr2"/><w:headerReference w:type="first" r:id="rIdHdr1"/><w:footerReference w:type="default" r:id="rIdFtr1"/><w:footerReference w:type="first" r:id="rIdFtr2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="850" w:right="1000" w:bottom="850" w:left="1000" w:header="500" w:footer="500" w:gutter="0"/><w:titlePg/></w:sectPr></w:body></w:document>`;
  const enc=t=>new TextEncoder().encode(t);
  const X='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const files=[
    {name:'[Content_Types].xml',data:enc(X+`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/header2.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/word/footer2.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>`)},
    {name:'_rels/.rels',data:enc(X+`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`)},
    {name:'word/_rels/document.xml.rels',data:enc(X+`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/letterhead.png"/>${approvalFiles.map(({name},i)=>`<Relationship Id="rIdApproval${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${name}.png"/>`).join('')}<Relationship Id="rIdHdr1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rIdHdr2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header2.xml"/><Relationship Id="rIdFtr1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/><Relationship Id="rIdFtr2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer2.xml"/></Relationships>`)},
    {name:'word/header1.xml',data:enc(headerXml)},
    {name:'word/header2.xml',data:enc(blankHdr)},
    {name:'word/_rels/header1.xml.rels',data:enc(X+`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/letterhead.png"/></Relationships>`)},
    {name:'word/footer1.xml',data:enc(ftrXml)},
    {name:'word/footer2.xml',data:enc(ftrXml)},
    {name:'word/document.xml',data:enc(documentXml)},
    {name:'word/media/letterhead.png',data:lhBytes},
    ...approvalFiles.map(({name,data})=>({name:'word/media/'+name+'.png',data}))
  ];
  return zipStore(files);
}
async function downloadPOWord(id){
  const p=S.purchaseOrders.find(x=>x.id===id); if(!p){ toast('Purchase order not found',true); return; }
  let blob;
  try{blob=poDocxBlob(p,await loadPurchaseApproval('po',p));}
  catch(err){return toast(err.message,true);}
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=`${p.no.replace(/\//g,'-')}.docx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
/* Word file in the same design as the print (owner's quotation PDFs, 28 Dec 2026). Poppins is embedded in the file. */
const QT_WORD_KEY='{8F2B6A31-4C9D-4E57-9A1B-7D3E5C0F2A64}';
function qtObfuscatedFont(b64){ // the Office "obfuscated font" form: the first 32 bytes XORed with the font key
  const data=dataUriBytes(','+b64), key=QT_WORD_KEY.replace(/[{}-]/g,'').match(/../g).map(h=>parseInt(h,16)).reverse();
  for(let i=0;i<32;i++)data[i]^=key[i%16];
  return data;
}
function qtDocxBlob(d){
  d=customerCopy(d);
  const cfg=qtCfg(), cu=custById(d.customerId)||{}, ct=d.contact||cfg.contacts[0]||{name:'',title:'',email:''};
  const isMT=d.kind==='MT', builtin=letterheadSource()==='builtin';
  const paras=t=>String(t||'').split('\n').map(x=>x.trim()).filter(Boolean);
  const W=11046, NAVY='002A5C', HEAD='DCE3ED', BAR='E8ECF3', GREY='5C6773', RULE='B8C4D4', INK='222B36';
  const run=(t,o={})=>wRun(t,{color:INK,sz:18,...o}).replace('w:ascii="Calibri" w:hAnsi="Calibri"','w:ascii="Poppins" w:hAnsi="Poppins"');
  const riyal=(white)=>`<w:r><w:rPr><w:position w:val="-1"/></w:rPr><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="86000" cy="96000"/><wp:docPr id="${++pic}" name="Riyal${pic}" descr="SAR"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${pic}" name="riyal.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${white?'rIdRiyalW':'rIdRiyal'}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="86000" cy="96000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  let pic=10;
  // One paragraph from ready-made runs.
  const P=(runs,o={})=>`<w:p><w:pPr>${o.keep?'<w:keepNext/>':''}${o.rtl?'<w:bidi/>':''}${o.hang?`<w:tabs><w:tab w:val="left" w:pos="${o.ind}"/></w:tabs>`:''}<w:spacing w:before="${o.before||0}" w:after="${o.after||0}" w:line="${o.line||240}" w:lineRule="auto"/>${o.ind?`<w:ind w:left="${o.ind}" w:hanging="${o.hang||0}"/>`:''}<w:jc w:val="${o.align||'left'}"/>${o.endSz?`<w:rPr><w:rFonts w:ascii="Poppins" w:hAnsi="Poppins"/><w:sz w:val="${o.endSz}"/><w:szCs w:val="${o.endSz}"/></w:rPr>`:''}</w:pPr>${runs}</w:p>`;
  const T=(t,o={})=>P(run(String(t??''),{...o,rtl:/[\u0600-\u06FF]/.test(String(t??''))||undefined}),o);
  const money=(v,o={})=>P(riyal(o.white)+run(' '+(typeof v==='number'?fmt(v):v),o),o);
  const border=(v,c,sz=6)=>`<w:${v} w:val="${c?'single':'nil'}"${c?` w:sz="${sz}" w:space="0" w:color="${c}"`:''}/>`;
  const cell=(xml,w,o={})=>`<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${o.span?`<w:gridSpan w:val="${o.span}"/>`:''}${o.borders?`<w:tcBorders>${['top','left','bottom','right'].map(v=>border(v,o.borders[v])).join('')}</w:tcBorders>`:''}${o.fill?`<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>`:''}<w:tcMar><w:top w:w="${o.pad??40}" w:type="dxa"/><w:bottom w:w="${o.pad??40}" w:type="dxa"/></w:tcMar><w:vAlign w:val="${o.valign||'top'}"/></w:tcPr>${xml||P('')}</w:tc>`;
  const table=(rows,widths,o={})=>`<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((n,c)=>n+c,0)}" w:type="dxa"/>${o.right?'<w:jc w:val="right"/>':'<w:tblInd w:w="0" w:type="dxa"/>'}<w:tblBorders>${['top','left','bottom','right','insideH','insideV'].map(v=>border(v,null)).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="${o.side??120}" w:type="dxa"/><w:right w:w="${o.side??120}" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(w=>`<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`;
  const gap=(h=60,keep=false)=>`<w:p><w:pPr>${keep?'<w:keepNext/>':''}<w:spacing w:before="0" w:after="0" w:line="${h}" w:lineRule="exact"/></w:pPr></w:p>`;
  const all=c=>({top:c,left:c,bottom:c,right:c});
  // Title line with the number and dates.
  const meta=(label,value)=>T(label,{sz:16});
  const val=v=>T(v,{sz:16,b:true,color:NAVY});
  const top=table(wRow(
      cell(T(ERPText.text('Quotation'),{b:true,color:NAVY,sz:28}),5156,{valign:'bottom'})
     +cell(meta('Quotation no.')+meta('Expire date'),1250,{})+cell(val(d.no)+val(qtDMY(d.validUntil)),2250)
     +cell(meta('Date')+meta('Revise no.'),1050)+cell(val(qtDMY(d.date))+val(qtRevNo(d)),1340)),[5156,1250,2250,1050,1340],{side:40});
  // Customer and contact boxes.
  const half=Math.floor((W-160)/2);
  const boxes=(leftTitle,leftBody,rightTitle,rightBody,height=0)=>{
    const head=t=>cell(T(t,{b:true,color:NAVY,sz:18,keep:true}),half,{fill:HEAD,borders:{top:RULE,left:RULE,right:RULE,bottom:null},pad:60});
    const body=x=>cell(x,half,{borders:{top:null,left:RULE,right:RULE,bottom:RULE},pad:55});
    const space=cell(P(''),160);
    return table(wRow(head(leftTitle)+space+head(rightTitle),false,true)+wRow(body(leftBody)+space+body(rightBody),false,true,height),[half,160,half]);
  };
  const extra=commercialPartyFields(cu,d.attention), attention=extra.find(([k])=>k==='Attention');
  const ids=[cu.vatNo?'VAT No. '+cu.vatNo:'',...extra.filter(([k])=>k!=='Attention').map(([k,v])=>k+' '+v)].filter(Boolean).join('     ');
  const party=T(cu.name||'',{b:true,color:NAVY})+(cu.nameAr?T(cu.nameAr,{align:'left'}):'')+paras(cu.address).map(x=>T(x)).join('')+(ids?T(ids):'')
    +(attention?P(run('Attention: ')+run(attention[1],{b:true})):'');
  const contact=T(ct.name||'',{b:true,color:NAVY})+(ct.title?T('Designation: '+ct.title):'')+(ct.email?T('Email: '+ct.email):'')+(ct.phone?T('Contact no.: '+ct.phone):'');
  // Price table.
  const grid=(hdr,widths,al,rows)=>table(wRow(hdr.map((t,i)=>cell(T(t,{b:true,color:'FFFFFF',sz:17,align:al[i]}),widths[i],{fill:NAVY,pad:55,valign:'center'})).join(''),true)
    +rows.map(cells=>wRow(cells.map((c,i)=>cell(c,widths[i],{borders:{bottom:RULE},pad:55,valign:'center'})).join(''),false,true)).join(''),widths);
  const share=list=>{const w=list.map(x=>Math.floor(W*x/100));w[1]+=W-w.reduce((n,c)=>n+c,0);return w;};
  const t19=(t,al)=>T(t,{sz:19,align:al});
  const desc=l=>(l.descAr?T(l.descAr,{sz:19,align:'left'}):'')+t19(l.desc);
  const price=v=>money(v,{sz:19,align:'right'});
  const mob=v=>v?(isNaN(Number(v))?t19(v,'center'):money(Number(v),{sz:19,align:'center'})):t19('N/A','center');
  // Brand and Lead time print only when at least one line has them.
  const mt=quotationMaterialColumns(d);
  const priceTbl=isMT
    ?grid(mt.map(c=>c.title),share(mt.map(c=>c.w)),mt.map(c=>c.align),
      [...d.lines.map((l,i)=>mt.map(c=>c.key==='product'?desc(l):c.key==='price'||c.key==='total'?price(c.value(l,i)):t19(String(c.value(l,i)),c.align))),
       ...(d.transport?[mt.map(c=>c.key==='product'?t19(ERPText.text('Transportation charges')):c.key==='total'?price(d.transport):t19(''))]:[])])
    :grid(['Sl no.','Description','UOM','Price','Mob de mob'],share([9,48.5,10,18,14.5]),['center','left','center','right','center'],
      d.lines.map((l,i)=>[t19(String(i+1),'center'),desc(l),t19(commercialUnitLabel(l.unit,true),'center'),price(l.price),mob(l.mob)]));
  const totalRow=(label,v,grand)=>{const o=grand?{fill:NAVY,pad:55,valign:'center'}:{borders:{bottom:RULE},pad:35};const c=grand?'FFFFFF':INK,sz=grand?22:19;
    return wRow(cell(T(label,{sz,b:grand,color:c,keep:true}),2900,o)+cell(money(v,{sz,b:grand,color:c,white:grand,align:'right',keep:true}),2040,o),false,true);};
  const totals=d.vatShow?gap()+table(totalRow('Subtotal (excl. VAT)',d.net)+totalRow('VAT',d.vat)+totalRow('Grand total (incl. VAT)',d.total,true),[2900,2040],{right:true}):'';
  const tsTbl=(d.useTimesheet&&d.timesheet&&d.timesheet.length)
    ?T(ERPText.text('Timesheet'),{b:true,color:NAVY,before:160,after:60,keep:true})+grid(['Date','Equipment','Basis','Qty','Rate','Amount','Remarks'],[1400,2200,1100,800,1100,1400,3046],['left','left','left','right','right','right','left'],
      d.timesheet.map(r=>[T(r.date),T(r.equipment),T(BASIS_LABEL[r.basis]||''),T(r.qty,{align:'right'}),T(fmt(r.rate),{align:'right'}),T(fmt(r2(r.qty*r.rate)),{align:'right'}),T(r.remarks||'')]))
    :'';
  // Terms, numbered 01, 02, ... with the clause title in bold.
  const {items:termsList,closing}=quotationDocumentTerms(d,cfg);
  const chars=[...termsList,...closing].reduce((n,x)=>n+x.length,0);
  if(chars>7000)throw new Error('The quotation terms are too long to fit on one readable A4 Word page. Use Print / Save as PDF or shorten the custom conditions.');
  const tight=[...termsList,...closing].reduce((n,x)=>n+Math.ceil(x.length/140),0)>23; // long lists close up to keep one page
  const tsz=chars>4300?14:chars>3400?15:16, after=tight?12:40;
  const lines=x=>x.split('\n').map(y=>run(y,{sz:tsz})).join('<w:r><w:br/></w:r>');
  const clause=x=>{const m=String(x).match(/^([^:\n]{2,60}:)(\s[\s\S]*)$/);return m?run(m[1],{sz:tsz,b:true})+lines(m[2]):lines(String(x));};
  const termXml=termsList.map((x,i)=>P(run(String(i+1).padStart(2,'0'),{sz:tsz,b:true,color:NAVY})+'<w:r><w:tab/></w:r>'+clause(x),{ind:520,hang:520,after,line:tight?212:228,keep:true,endSz:tsz})).join('')
    +closing.map(x=>P(lines(x),{ind:520,after:20,keep:true,endSz:tsz})).join('');
  const terms=table(wRow(cell(T(ERPText.text('Terms and conditions'),{b:true,color:NAVY,sz:22,keep:true}),W,{fill:BAR,borders:all(RULE),pad:60}),false,true)
    +wRow(cell(termXml,W,{borders:all(RULE),pad:60}),false,true),[W]);
  const signs=boxes(ERPText.text('Prepared by'),P(''),ERPText.text('Approved by'),P(''),tight?680:900);
  const body=[top,gap(60),boxes(ERPText.text('Customer'),party,ERPText.text('Sumou contact'),contact),
    T('We are pleased to submit our commercial quotation for the supply of '+(isMT?'materials':'equipment')+' as per your requirements.',{sz:18,before:60,after:60}),
    priceTbl,totals,tsTbl,gap(),terms,gap(60,true),signs].join('');
  // Letterhead: the header, footer and watermark art sit at fixed places on every page.
  const EMU=36000, pageW=210*EMU;
  const art=(rid,uri,id,width,x,y,behind=true)=>{const bytes=dataUriBytes(uri),png=bytes[0]===0x89,dv=new DataView(bytes.buffer,bytes.byteOffset);let pw,ph;
    if(png){pw=dv.getUint32(16);ph=dv.getUint32(20);}else{for(let i=2;i<bytes.length-8;){const m=bytes[i+1],len=dv.getUint16(i+2);if(m>=0xC0&&m<=0xC3){ph=dv.getUint16(i+5);pw=dv.getUint16(i+7);break;}i+=2+len;}}
    const cx=Math.round(width),cy=Math.round(width*ph/pw),top=typeof y==='function'?y(cy):y;
    return {bytes,png,xml:`<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${id}" behindDoc="${behind?1:0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${Math.round(x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${Math.round(top)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:wrapNone/><wp:docPr id="${id}" name="Art${id}" descr="Company letterhead"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="art${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`};};
  const head=art('rIdHead',builtin?SUMOU_HEAD:LETTERHEAD,1,builtin?pageW:pageW-15*EMU,builtin?0:7.5*EMU,0);
  const foot=builtin?art('rIdFoot',SUMOU_FOOT,2,pageW,0,cy=>297*EMU-cy):null;
  const mark=builtin?art('rIdMark',SUMOU_MARK,3,112*EMU,49*EMU,95*EMU):null;
  const ext=a=>a.png?'png':'jpg';
  const NS='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
  const X='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const fld=code=>`<w:fldSimple w:instr=" ${code} ">${run('1',{sz:17,color:GREY})}</w:fldSimple>`;
  const note=P(run('Page ',{sz:17,color:GREY})+fld('PAGE')+run(' of ',{sz:17,color:GREY})+fld('NUMPAGES')+run(' · '+ERPText.text('This document is not a tax invoice and does not post to the ledger.'),{sz:17,color:GREY}),{align:'center'});
  const headMm=builtin?31:Math.ceil((Number(head.xml.match(/<wp:extent cx="\d+" cy="(\d+)"/)[1])/EMU)+4);
  const headerXml=X+`<w:hdr ${NS}>${P(head.xml+(mark?mark.xml:''))}</w:hdr>`;
  const footerXml=X+`<w:ftr ${NS}>${P(run('',{sz:2})+(foot?foot.xml:''),{line:20})}${note}</w:ftr>`;
  const documentXml=X+`<w:document ${NS}><w:body>${body}<w:sectPr><w:headerReference w:type="default" r:id="rIdHdr"/><w:footerReference w:type="default" r:id="rIdFtr"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${Math.round(headMm*56.7)}" w:right="430" w:bottom="${builtin?1120:850}" w:left="430" w:header="0" w:footer="${builtin?907:397}" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const rels=list=>X+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+list.map(([id,type,target])=>`<Relationship Id="${id}" Type="${REL}${type}" Target="${target}"/>`).join('')+'</Relationships>';
  const enc=t=>new TextEncoder().encode(t);
  const WM='application/vnd.openxmlformats-officedocument.wordprocessingml.';
  const files=[
    {name:'[Content_Types].xml',data:enc(X+`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/><Override PartName="/word/document.xml" ContentType="${WM}document.main+xml"/><Override PartName="/word/header1.xml" ContentType="${WM}header+xml"/><Override PartName="/word/footer1.xml" ContentType="${WM}footer+xml"/><Override PartName="/word/settings.xml" ContentType="${WM}settings+xml"/><Override PartName="/word/fontTable.xml" ContentType="${WM}fontTable+xml"/></Types>`)},
    {name:'_rels/.rels',data:enc(rels([['rId1','officeDocument','word/document.xml']]))},
    {name:'word/_rels/document.xml.rels',data:enc(rels([['rIdHdr','header','header1.xml'],['rIdFtr','footer','footer1.xml'],['rIdSet','settings','settings.xml'],['rIdFonts','fontTable','fontTable.xml'],['rIdRiyal','image','media/riyal.png'],['rIdRiyalW','image','media/riyal-white.png']]))},
    {name:'word/settings.xml',data:enc(X+`<w:settings ${NS}><w:embedTrueTypeFonts/></w:settings>`)},
    {name:'word/fontTable.xml',data:enc(X+`<w:fonts ${NS}><w:font w:name="Poppins"><w:charset w:val="00"/><w:family w:val="swiss"/><w:pitch w:val="variable"/><w:embedRegular r:id="rIdF1" w:fontKey="${QT_WORD_KEY}"/><w:embedBold r:id="rIdF2" w:fontKey="${QT_WORD_KEY}"/></w:font></w:fonts>`)},
    {name:'word/_rels/fontTable.xml.rels',data:enc(rels([['rIdF1','font','fonts/regular.odttf'],['rIdF2','font','fonts/bold.odttf']]))},
    {name:'word/fonts/regular.odttf',data:qtObfuscatedFont(QT_WORD_FONTS.regular)},
    {name:'word/fonts/bold.odttf',data:qtObfuscatedFont(QT_WORD_FONTS.bold)},
    {name:'word/header1.xml',data:enc(headerXml)},
    {name:'word/_rels/header1.xml.rels',data:enc(rels([['rIdHead','image','media/head.'+ext(head)],...(mark?[['rIdMark','image','media/mark.'+ext(mark)]]:[])]))},
    {name:'word/footer1.xml',data:enc(footerXml)},
    {name:'word/_rels/footer1.xml.rels',data:enc(rels(foot?[['rIdFoot','image','media/foot.'+ext(foot)]]:[]))},
    {name:'word/document.xml',data:enc(documentXml)},
    {name:'word/media/riyal.png',data:dataUriBytes(','+QT_RIYAL_PNG.navy)},
    {name:'word/media/riyal-white.png',data:dataUriBytes(','+QT_RIYAL_PNG.white)},
    {name:'word/media/head.'+ext(head),data:head.bytes},
    ...(mark?[{name:'word/media/mark.'+ext(mark),data:mark.bytes}]:[]),
    ...(foot?[{name:'word/media/foot.'+ext(foot),data:foot.bytes}]:[])
  ];
  return zipStore(files);
}
function downloadQuoteWord(id){
  const q=S.quotations.find(x=>x.id===id); if(!q){ toast('Quotation not found',true); return; }
  let blob;try{blob=qtDocxBlob(q);}catch(e){toast(e.message,true);return;}
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=`${String(q.no).replace(/\//g,'-')}.docx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function vPO(){
  const t=today(), open=showing('po'), w=poWording();
  const supOpts=partyChoices(S.suppliers).map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('');
  const rows=S.purchaseOrders.slice().reverse().map(p=>{const billed=p.lines.every(l=>Number(l.billedQty||0)>=Number(l.qty)), part=!billed&&p.lines.some(l=>l.billedQty);
    return `<tr><td>${p.no}</td><td>${p.date}</td><td>${esc(supName(p.supplierId))}</td><td class="n">${fmt(p.net)}</td>
    <td><span class="pill ${billed?'paid':part?'partial':'open'}">${billed?'fully billed':part?'partly billed':ERPText.text("open")}</span></td>
    <td>${statusPill(docStatus(p))}</td>
    <td class="inline"><button class="ghost" onclick="wfRelated('po','${p.id}')">${ERPText.markupLabel("Related")}</button> ${docStatusButtons('po',p.id,docStatus(p))} ${p.lines.some(l=>wfReadyPurchase(p,l)>0)&&erpModuleWrite('purchase')?`<button class="ghost" onclick="billFrom('${p.id}')">${ERPText.markupLabel("Bill")}</button>`:''} ${erpModuleWrite('purchase')&&wfNotCancelled(p)?`<button class="ghost" onclick="wfEdit('po','${p.id}')">${ERPText.markupLabel("Edit order")}</button>`:''} ${erpModuleAction('purchase','cancel')&&wfNotCancelled(p)&&!p.lines.some(l=>wfUsage('po',p,l)>0)?`<button class="ghost" onclick="wfTransition('po','${p.id}','cancelled')">${ERPText.markupLabel("Cancel")}</button>`:''}
    ${poWordingWritable(p)?`<button class="ghost" onclick="pickDoc('poEdit','${p.id}')">${ERPText.markupLabel("Edit conditions")}</button>`:''}
    <button class="ghost" onclick="openPOEditor('${p.id}')">${ERPText.markupLabel("Open")}</button>
    ${erpPreviewButton(`printAny('po','${p.id}',true)`)}<button class="ghost" onclick="printAny('po','${p.id}')">${ERPText.markupLabel("Print")}</button>
    <button class="ghost" onclick="downloadPOWord('${p.id}')">${ERPText.markupLabel("Word (.docx)")}</button> <button class="ghost" onclick="openEmailDoc('po','${p.id}')">${ERPText.markupLabel("Email")}</button></td></tr>`;}).join('')
    ||'<tr><td colspan="7" class="muted">No purchase orders yet</td></tr>';
  const form=open?`<div class="card"><h3>${ERPText.markupLabel("New purchase order")}</h3>
    <p class="muted">Purchase orders do not post to the ledger. Vendor bills are created from them. UOM and MOB DEMOB print on the PO; MOB / DEMOB charges are calculated as separate cost lines.</p>
    <form onsubmit="return savePO(event)">
      <div class="grid">
        <label>${ERPText.markupLabel("Supplier")}<select name="supplierId" required><option value="">${ERPText.markupLabel("Select…")}</option>${supOpts}</select></label>
        <label>${ERPText.markupLabel("PO date")}<input type="date" name="date" value="${t}" required></label>
        <label>${esc(puT('Order type','نوع الأمر'))}<select name="kind" onchange="rentalBuyKind(this.form)"><option value="materials">${esc(puT('Material supply','توريد مواد'))}</option><option value="equipment">${esc(puT('Equipment rental','تأجير معدات'))}</option></select></label>
        ${commercialPaymentField('','purchase')}
        <label class="chk"><input type="checkbox" name="vatShow" value="1"> ${ERPText.markupLabel("Show VAT separately (subtotal, VAT, grand total)")}</label>
        <label>${ERPText.markupLabel("Note")}<input name="note"></label>
      </div>
      <h3>${ERPText.markupLabel("Lines (excl. VAT)")}</h3>
      <div class="row hdr po-hdr"><span>${ERPText.markupLabel("Description")}</span><span>${ERPText.markupLabel("Expense account")}</span><span>${ERPText.markupLabel("Qty")}</span><span>${ERPText.markupLabel("Unit price")}</span><span></span></div>
      ${commercialUnitChoices()}
      <div class="lines" id="poL" data-type="expense" data-extra="po"></div>
      <label style="margin-top:12px">${ERPText.markupLabel("Conditions for this PO (optional, printed under the standard terms)")}<textarea name="conditions" rows="3" style="width:100%"></textarea></label>
      <div class="actions"><button type="button" class="ghost" onclick="addLine('poL')">${ERPText.markupLabel("+ Add line")}</button><button value="draft">${ERPText.markupLabel("Save as draft")}</button><button value="review">${ERPText.markupLabel("Submit for review")}</button><button type="button" class="ghost" onclick="toggleNew('po')">${ERPText.markupLabel("Discard")}</button></div>
    </form></div>`:'';
  const ep=draft.poEdit?S.purchaseOrders.find(p=>p.id===draft.poEdit):null;
  const editCard=poWordingWritable(ep)?`<div class="card"><h3>${ERPText.markupLabel("Edit conditions ·")} ${ep.no}</h3>
    <p class="muted">Changes show on the next print of this PO. The company wording below is not changed.</p>
    <form onsubmit="return savePOCond(event)"><input type="hidden" name="poId" value="${ep.id}">
      ${commercialPaymentField(ep.payTerms,'purchase')}
      <label class="chk"><input type="checkbox" name="vatShow" value="1"${ep.vatShow?' checked':''}> ${ERPText.markupLabel("Show VAT separately (subtotal, VAT, grand total)")}</label>
      <label>${ERPText.markupLabel("Conditions for this PO")}<textarea name="conditions" rows="4" style="width:100%">${esc(ep.conditions||'')}</textarea></label>
      <div class="actions"><button>${ERPText.markupLabel("Save conditions")}</button><button type="button" class="ghost" onclick="pickDoc('poEdit','')">${ERPText.markupLabel("Close")}</button></div></form></div>`:'';
  const pv=draft.poView?S.purchaseOrders.find(p=>p.id===draft.poView):null;
  const viewCard=pv?`<div class="card" id="poDocCard"><div class="actions" style="justify-content:space-between;align-items:center">
    <div><h3 style="margin:0">${ERPText.markupLabel("Purchase order")} ${esc(pv.no)}</h3><span class="muted">${poWordingWritable(pv)?'Save changes before printing or downloading.':'Purchase order preview'}</span></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">${poWordingWritable(pv)?`<button onclick="savePOEdits('${pv.id}')">${ERPText.markupLabel("Save changes to PO")}</button>
    <button class="ghost" onclick="resetPOEdits('${pv.id}')">${ERPText.markupLabel("Reset to standard")}</button>`:''}
    <button class="ghost" onclick="printAny('po','${pv.id}')">${ERPText.markupLabel("Print / Save as PDF")}</button>
    <button class="ghost" onclick="downloadPOWord('${pv.id}')">${ERPText.markupLabel("Download Word (.docx)")}</button>
    <button class="ghost" onclick="closePOEditor()">${ERPText.markupLabel("Close")}</button></div></div>
    <iframe id="poEdFrame" style="width:100%;height:1150px;border:1px solid #d7dde3;border-radius:6px;background:#fff;margin-top:12px"></iframe></div>`:'';
  const wordingCard=erpModuleWrite('purchase')&&erpModuleWrite('settings')?`<div class="card"><h3>${ERPText.markupLabel("Purchase order wording (printed on every PO)")}</h3>
    <p class="muted">Each PO keeps the wording it was saved with, so changing this does not change POs already issued. The annexure starts on a separate page after the order terms and authorization. Check the company wording with your legal adviser before issuing POs.</p>
    <form onsubmit="return savePOWording(event)">
      <label>${ERPText.markupLabel("Opening paragraph")}<textarea name="intro" rows="3" style="width:100%">${esc(w.intro)}</textarea></label>
      <label style="margin-top:8px">${ERPText.markupLabel("Terms and conditions (one point per line)")}<textarea name="terms" rows="8" style="width:100%">${esc(w.terms)}</textarea></label>
      <label style="margin-top:8px">${ERPText.markupLabel("Witness paragraph")}<textarea name="witness" rows="2" style="width:100%">${esc(w.witness)}</textarea></label>
      <label style="margin-top:8px">${ERPText.markupLabel("Annexure 1: standard terms and conditions")}<textarea name="annexure" rows="14" style="width:100%">${esc(w.annexure)}</textarea></label>
      <div class="grid" style="margin-top:8px"><label>${ERPText.markupLabel("Purchaser signatory name")}<input name="sigName" value="${esc(w.sigName)}"></label>
        <label>${ERPText.markupLabel("Purchaser signatory title")}<input name="sigTitle" value="${esc(w.sigTitle)}"></label></div>
      <label style="margin-top:8px">${ERPText.markupLabel("Footer")}<input name="footer" value="${esc(w.footer)}"></label>
      <div class="actions"><button>${ERPText.markupLabel("Save PO wording")}</button></div>
    </form></div>`:'';
  const editor=viewCard||editCard||(draft.wfEdit?wfOrderForm('po',S.purchaseOrders.find(x=>x.id===draft.wfEdit)):form);
  if(editor)return pageHead('Purchase orders','po')+editor;
  const late=S.purchaseOrders.filter(p=>docStatus(p)==='draft'&&p.date&&p.date<today()).length;
  return `${pageHead('Purchase orders','po')}${wfRelatedCard()}${late?'<span class="pill open">'+late+' '+soT('Drafts carried over from previous days','مسودات معلقة من أيام سابقة')+'</span>':''}
  <div class="card">${searchBox()}<table class="data"><tr><th>${ERPText.markupLabel("No.")}</th><th>${ERPText.markupLabel("Date")}</th><th>${ERPText.markupLabel("Supplier")}</th><th class="n">${ERPText.markupLabel("Total excl. VAT")}</th><th>${ERPText.markupLabel("Status")}</th><th>${ERPText.markupLabel("Approval")}</th><th>${ERPText.markupLabel("Actions")}</th></tr>${rows}</table></div>
  ${wordingCard?`<details><summary>${ERPText.text("Purchase order wording")}</summary>${wordingCard}</details>`:""}`;
}
/* ---------- quotation print: contact person and standard terms (editable on the Quotations screen) ---------- */
// Standard terms from the owner's quotation PDFs (28 Dec 2026). The V1 texts stay for quotations approved before that.
const QT_TERMS_V1="Working Hours: The quoted rates are based on 10 working hours per day, 6 days per week, equivalent to 260 working hours per month.\nMinimum Daily Charge: Any working period of less than 10 hours per day shall be considered and charged as a full working day.\nFuel & Maintenance: Fuel shall be provided by the Client. Equipment maintenance shall be the responsibility of Sumou Al Awael Company.\nFood, Accommodation & Transportation: The Client shall provide food, accommodation, and site transportation for equipment operators/personnel.\nVAT: All quoted prices are exclusive of VAT. VAT at the applicable rate of 15% shall be added to the invoice.\nMobilization: Equipment shall be mobilized within three (3) days from the date of receipt of the Purchase Order (P.O.).\nStandby & Delay Charges: Any delays, standby time, or work stoppages caused by circumstances beyond the control of Sumou Al Awael Company, including but not limited to waiting for client permission, work permits, gate passes, cargo arrival, or adverse weather conditions such as rain, heavy winds, or floods, shall be considered chargeable working hours.\nPayment Terms: Payment shall be made within thirty (30) days from the invoice date.";
const QT_TERMS="Quotation Validity: This quotation is valid for thirty (30) calendar days from the date of issue. Prices and equipment availability are subject to change after the validity period.\nPrice Terms: All prices are quoted in Saudi Riyals (SAR) and are based on the quantities and specifications stated in this quotation. Prices are subject to revision in the event of any changes to the scope of supply, quantities, specifications, or prevailing market conditions prior to order confirmation.\nWorking Hours: The quoted rates are based on 10 working hours per day, 6 days per week, equivalent to 260 working hours per month.\nMinimum Daily Charge: Any working period of less than 10 hours per day shall be considered and charged as a full working day.\nFuel & Maintenance: Fuel shall be provided by the Client. Equipment maintenance shall be the responsibility of the Company (Sumou).\nFood, Accommodation & Transportation: The Client shall provide food, accommodation, and site transportation for equipment operators/personnel.\nMobilization: Equipment shall be mobilized within three (3) days from the date of receipt of the Purchase Order (PO).\nStandby & Delay Charges: Any delays, standby time, or work stoppages caused by circumstances beyond the control of the Company, including but not limited to waiting for client permission, work permits, gate passes, cargo arrival, or adverse weather conditions such as rain, heavy winds, or floods, shall be considered chargeable working hours.\nVAT: All quoted prices are exclusive of VAT. VAT at the applicable rate of 15% shall be added to the invoice.\nPayment Terms: Payment shall be made within thirty (30) days from the invoice date.\nPurchase Order (PO) Condition: The Client shall issue an official Purchase Order (PO) to Sumou in accordance with this quotation to confirm the order. Any changes to the quoted prices, quantities, or specifications must be mutually agreed upon in writing.\nAcceptance of Terms: Issuance of a Purchase Order by the Client in accordance with this quotation constitutes acceptance of these Terms & Conditions, subject to applicable law and any mutually agreed written amendments.";
const QT_DEFAULT={
  contacts:[],
  terms:QT_TERMS
};
function qtCfg(){
  const saved=S.settings?.qt||{};
  return {
    ...saved,
    terms:saved.termsSet===2&&typeof saved.terms==='string'&&saved.terms.trim()?saved.terms:QT_DEFAULT.terms,
    materialTerms:saved.termsSet===2?saved.materialTerms:'',
    contacts:Array.isArray(saved.contacts)?saved.contacts:QT_DEFAULT.contacts
  };
}
// An approved quotation keeps the standard text it was approved with, whatever is edited in settings later.
function qtFreezeTerms(q){
  const c=qtCfg(),kind=q.kind==='MT';
  q.termsSet=2;q.stdTerms=kind?String(c.materialTerms||'').trim()||QT_MT_TERMS:c.terms;
}
// Those approved before the new terms keep the old text.
const qtKeepsOldTerms=d=>!d.termsSet&&docStatus(d)==='approved';
function qtOldTerms(){
  const q=S.settings?.qt||{},own=q.termsSet===2;
  return {terms:String((own?q.legacyTerms:q.terms)||'').trim()||QT_TERMS_V1,materialTerms:String((own?q.legacyMaterialTerms:q.materialTerms)||'').trim()||QT_MT_TERMS_V1};
}
// What must be stored with the settings so that the old texts are not lost.
function qtTermsStamp(){
  const q=S.settings?.qt||{};
  return q.termsSet===2?{}:{termsSet:2,legacyTerms:q.terms||'',legacyMaterialTerms:q.materialTerms||''};
}
function saveQTSettings(e){
  e.preventDefault();
  if(!erpModuleWrite('settings'))return toast('Company settings edit access is required.',true);
  const fields=Object.fromEntries(new FormData(e.target));
  const terms=String(fields.terms??'').trim(), materialTerms=String(fields.materialTerms??'').trim();
  const config=qtCfg();
  if(![terms,materialTerms].every(text=>quotationTermsAndClosing(text,config.contacts).terms.trim())){
    toast('The terms cannot be empty',true);
    return false;
  }
  const settings=S.settings;
  S.settings={...settings,qt:{...config,...qtTermsStamp(),terms,materialTerms}};
  if(!save()){S.settings=settings;return false;}
  const view=e.target.closest('details');
  if(view)view.open=true;
  toast('Standard terms saved');
  return false;
}
function saveQTContact(e){e.preventDefault();const f=Object.fromEntries(new FormData(e.target));
  const c={name:String(f.name||'').trim(),title:String(f.title||'').trim(),email:String(f.email||'').trim(),phone:String(f.phone||'').trim()};
  if(!c.name){toast('Contact name is required',true);return false;}
  const cfg=qtCfg();
  S.settings={...S.settings,qt:{...(S.settings?.qt||{}),contacts:[...cfg.contacts,c]}}; save(); render(); toast('Contact person added'); return false;}
function removeQTContact(i){const cfg=qtCfg();
  if(typeof avState==='function')avState('sper').open='';
  S.settings={...S.settings,qt:{...(S.settings?.qt||{}),contacts:cfg.contacts.filter((_,j)=>j!==i)}}; save(); render(); toast('Contact person removed');}
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function fmtDMY(v){if(!v) return ''; const [y,m,dd]=String(v).split('-'); return `${Number(dd)}-${MON[Number(m)-1]}-${String(y).slice(2)}`;}
const QT_UOM_LIST=[['MONTHLY','Monthly'],['WEEKLY','Weekly'],['DAILY','Daily'],['HOURLY','Hourly'],['MTR','Meter (mtr)'],['PLOT','Plot'],['M2','Square meter (m²)'],['M3','Cubic meter (m³)'],['KG','Kilogram (kg)'],['TON','Ton'],['LTR','Litre (ltr)'],['SET','Set'],['PCS','Piece (pcs)'],['EA','Each (EA)'],['TRIP','Trip'],['LUMP','Lump sum'],['MINUTES','Minutes'],['DOZENS','Dozens'],['MM','Millimetre (mm)'],['CM','Centimetre (cm)'],['KM','Kilometre (km)'],['G','Gram (g)'],['LB','Pound (lb)'],['OZ','Ounce (oz)'],['IN','Inch (in)'],['FT','Foot (ft)'],['YD','Yard (yd)'],['MI','Mile (mi)'],['FT2','Square foot (ft²)'],['ML','Millilitre (ml)'],['FLOZ_US','Fluid ounce (US)'],['QT_US','Quart (US)'],['GAL_US','Gallon (US)'],['IN3','Cubic inch (in³)'],['FT3','Cubic foot (ft³)'],['KWH','kWh'],['UNITS','Units'],['PACK6','Pack of 6']];
const QT_UOM_LABEL=Object.fromEntries(QT_UOM_LIST);
const QT_TIME_UNIT_ALIASES={
  hour:'HOURLY', hours:'HOURLY', 'per hour':'HOURLY', 'بالساعة':'HOURLY',
  day:'DAILY', days:'DAILY', 'per day':'DAILY', 'باليوم':'DAILY',
  week:'WEEKLY', weeks:'WEEKLY', wk:'WEEKLY', wks:'WEEKLY', 'per week':'WEEKLY',
  'أسبوع':'WEEKLY', 'اسبوع':'WEEKLY', 'أسبوعي':'WEEKLY', 'اسبوعي':'WEEKLY', 'بالأسبوع':'WEEKLY', 'بالاسبوع':'WEEKLY',
  month:'MONTHLY', months:'MONTHLY', 'per month':'MONTHLY', 'بالشهر':'MONTHLY'
};
function qtUnitCode(value){
  const unit=String(value??'').trim();
  if(!unit)return '';
  const code=unit.toUpperCase();
  if(Object.hasOwn(QT_UOM_LABEL,code))return code;
  const label=unit.toLowerCase();
  if(Object.hasOwn(QT_TIME_UNIT_ALIASES,label))return QT_TIME_UNIT_ALIASES[label];
  return QT_UOM_LIST.find(([,name])=>name.toLowerCase()===label||ERPText.text(name).toLowerCase()===label)?.[0]||unit;
}
function commercialUnitLabel(unit,omitEach=false){
  const code=qtUnitCode(unit);
  if(omitEach&&code==='EA')return '';
  return Object.hasOwn(QT_UOM_LABEL,code)?ERPText.text(QT_UOM_LABEL[code]):code;
}
function commercialUnitChoices(){
  return '<datalist id="commercialUnitChoices">'+QT_UOM_LIST.map(([,label])=>'<option value="'+esc(ERPText.text(label))+'"></option>').join('')+'</datalist>';
}
const QT_FOOTER_IMG="data:image/png;base64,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";
const QT_MT_TERMS_V1="Quotation Validity: This quotation is valid for seven (7) calendar days from the date of issue. Prices and material availability are subject to change after the validity period.\nPrice Terms: All prices are quoted in Saudi Riyals (SAR) and are based on the quantities and specifications stated in this quotation. Prices are subject to revision in the event of any changes to the scope of supply, quantities, specifications, or prevailing market conditions prior to order confirmation.\nDelivery Charges: All delivery and transportation charges to the agreed delivery location are included in the quoted prices. No additional delivery charges shall apply unless any change in the delivery location or special delivery requirements is mutually agreed upon in writing by both parties.\nMaterial Specifications: Materials shall be supplied according to the specifications and descriptions stated in the approved quotation or purchase order. Any changes requested by the Buyer may result in additional costs and revised delivery dates.\nInspection and Claims: The Buyer shall inspect the materials upon delivery. Any shortage, visible damage, or discrepancy shall be reported in writing within three (3) calendar days of delivery. This does not affect rights relating to latent defects or mandatory legal protections.\nReturns and Cancellation: Confirmed orders cannot be cancelled or returned without the Supplier's written approval, except where otherwise required by applicable law. Customized, specially ordered, or non-returnable materials are not eligible for return.\nOrder Confirmation: Orders shall be considered confirmed upon receipt of the official Purchase Order (PO) and/or advance payment, as applicable.\nPurchase Order (PO) Condition: The Client shall issue an official Purchase Order (PO) to SUMOU in accordance with this quotation to confirm the order. SUMOU's delivery commitment of 1-2 calendar days shall commence upon receipt of the Client's official PO, subject to material availability and the agreed payment terms. Any changes to the quoted prices, quantities, or specifications must be mutually agreed upon in writing.\nPayment Terms: Payment shall be made within sixty (60) calendar days from the invoice date.\nAcceptance of Terms: Issuance of a Purchase Order by the Client in accordance with this quotation constitutes acceptance of these Terms & Conditions, subject to applicable law and any mutually agreed written amendments.";
const QT_MT_TERMS="Quotation Validity: This quotation is valid for seven (7) calendar days from the date of issue. Prices and material availability are subject to change after the validity period.\nPrice Terms: All prices are quoted in Saudi Riyals (SAR) and are based on the quantities and specifications stated in this quotation. Prices are subject to revision in the event of any changes to the scope of supply, quantities, specifications, or prevailing market conditions prior to order confirmation.\nDelivery Charges: All delivery and transportation charges to the agreed delivery location are included in the quoted prices. No additional delivery charges shall apply unless any change in the delivery location or special delivery requirements is mutually agreed upon in writing by both parties.\nMaterial Specifications: Materials shall be supplied according to the specifications and descriptions stated in the approved quotation or purchase order. Any changes requested by the Buyer may result in additional costs and revised delivery dates.\nInspection and Claims: The Buyer shall inspect the materials upon delivery. Any shortage, visible damage, or discrepancy shall be reported in writing within three (3) calendar days of delivery. This does not affect rights relating to latent defects or mandatory legal protections.\nReturns and Cancellation: Confirmed orders cannot be cancelled or returned without the Supplier's written approval, except where otherwise required by applicable law. Customized, specially ordered, or non-returnable materials are not eligible for return.\nOrder Confirmation: Orders shall be considered confirmed upon receipt of the official Purchase Order (PO) and/or advance payment, as applicable.\nPurchase Order (PO) Condition: The Client shall issue an official Purchase Order (PO) to SUMOU in accordance with this quotation to confirm the order. SUMOU's delivery commitment of 1-3 calendar days shall commence upon receipt of the Client's official PO, subject to material availability and the agreed payment terms. Any changes to the quoted prices, quantities, or specifications must be mutually agreed upon in writing.\nPayment Terms: Payment shall be made within sixty (60) calendar days from the invoice date.\nAcceptance of Terms: Issuance of a Purchase Order by the Client in accordance with this quotation constitutes acceptance of these Terms & Conditions, subject to applicable law and any mutually agreed written amendments.\nDelivery Time: Delivery can be given within 1-3 days after issuing purchase order.";
// material terms: when a transportation charge is entered, the delivery clause says it is charged in addition
const QT_MT_TERMS_TRANSPORT=QT_MT_TERMS.split("All delivery and transportation charges to the agreed delivery location are included in the quoted prices. No additional delivery charges shall apply unless any change in the delivery location or special delivery requirements is mutually agreed upon in writing by both parties.").join("Transportation charges to the agreed delivery location are shown separately in the price schedule and are charged in addition to the material prices. Any change in the delivery location or special delivery requirements must be mutually agreed upon in writing by both parties.");
function mtTermsFor(d,cfg=qtCfg()){
  const text=String(cfg.materialTerms||'').trim()||QT_MT_TERMS;
  return Number(d.transport)>0?text.replace(QT_MT_TERMS.split('\n')[2],QT_MT_TERMS_TRANSPORT.split('\n')[2]):text;
}
function quotationTermsAndClosing(text,contacts){
  const terms=[], closing=[];
  const names=new Set(contacts.filter(Boolean).map(c=>String(c.name||'').toLowerCase().replace(/^(?:mr|mrs|ms|eng)\.?\s+/,'').trim()).filter(Boolean));
  const signoff=/^(?:(?:(?:best|kind|warm)\s+)?regards|sincerely|yours\s+(?:faithfully|sincerely)|thank\s+you|وتفضلوا\s+بقبول|مع\s+(?:خالص\s+)?التحية|مع\s+أطيب\s+التحيات)[,.:،\s]*$/iu;
  const contactField=/^(?:(?:mobile|phone|telephone|tel|e-?mail|contact\s+(?:no\.?|number)|designation|sales\s+(?:person|representative)|contact\s+person)\s*[:：]|authorized\s+representative\s*$|(?:الجوال|الهاتف|البريد\s+الإلكتروني|مندوب\s+المبيعات)\s*[:：])/iu;
  let inClosing=false;
  for(const raw of String(text||'').split(/\r?\n/)){
    const line=commercialTermText(raw);
    if(!line)continue;
    const name=line.toLowerCase().replace(/^(?:mr|mrs|ms|eng)\.?\s+/,'').trim();
    if(signoff.test(line)||names.has(name))inClosing=true;
    else if(inClosing&&commercialNumber.test(raw.trim())&&!contactField.test(line)&&/^.{3,65}:\s+\D/u.test(line))inClosing=false;
    if(inClosing||contactField.test(line))closing.push(line);
    else terms.push(raw);
  }
  return {terms:terms.join('\n'),closing};
}
function quotationDocumentTerms(d,cfg=qtCfg()){
  const contacts=[d.contact,...cfg.contacts];
  const old=qtKeepsOldTerms(d),kept=docStatus(d)==='approved'&&String(d.stdTerms||'').trim();
  const use=old?{...cfg,...qtOldTerms()}:kept?{...cfg,terms:kept,materialTerms:kept}:cfg;
  const template=quotationTermsAndClosing(d.kind==='MT'?mtTermsFor(d,use):use.terms,contacts);
  const special=quotationTermsAndClosing(d.conditions,contacts);
  // A quotation can leave out or change standard clauses for itself (59-quote-terms).
  const own=typeof qteApply==='function'?qteApply(d,commercialTermItems(template.terms)):commercialTermItems(template.terms);
  // Equipment quotations print their VAT clause also when the VAT is shown in the totals.
  const standard=(!old&&d.kind!=='MT'&&own.some(vatLine)?own:commercialVatItems(own,d.vatShow)).map(text=>qtDMY(d.validUntil)?text.replace(/^Quotation Validity: This quotation is valid for [a-z-]+ \(\d+\) calendar days from the date of issue\./i,'Quotation Validity: This quotation is valid until '+qtDMY(d.validUntil)+'.'):text);
  const additional=commercialTermItems(special.terms).filter(text=>!d.vatShow||!vatLine(text));
  const items=commercialApplyPayment([...standard,...additional],d.payTerms);
  return {items,closing:[...new Set([...template.closing,...special.closing])]};
}
const QT_PAY_TERMS=[['','Standard (as in terms below)'],['ADVANCE','Advance'],['IMMEDIATE','Immediate'],['1W','One week'],['10D','10 days'],['30D','30 days'],['45D','45 days'],['60D','60 days']];
const QT_PAY_SENTENCE={ADVANCE:'Full payment shall be made in advance, before commencement of the services or delivery of materials.',IMMEDIATE:'Payment shall be made immediately upon receipt of the invoice.','1W':'Payment shall be made within seven (7) calendar days from the invoice date.','10D':'Payment shall be made within ten (10) calendar days from the invoice date.','30D':'Payment shall be made within thirty (30) calendar days from the invoice date.','45D':'Payment shall be made within forty-five (45) calendar days from the invoice date.','60D':'Payment shall be made within sixty (60) calendar days from the invoice date.'};
const QT_PAY_LABEL=Object.fromEntries(QT_PAY_TERMS.filter(x=>x[0]).map(([v,l])=>[v,l]));
const qtDMY=x=>{const s=String(x||''); return /^\d{4}-\d{2}-\d{2}$/.test(s)?s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4):'';};
const qtRevNo=q=>((q&&q.rev)||0)>0?String(q.rev).padStart(4,'0'):'-';
/* Quotation print: the owner's design (quotation PDFs, 28 Dec 2026). Sizes are taken from those files. */
function qtTermItem(text){
  const m=String(text).match(/^([^:\n]{2,60}:)(\s[\s\S]*)$/);
  return m?'<b>'+esc(m[1])+'</b>'+commercialTermHtml(m[2]):commercialTermHtml(String(text));
}
// Columns of the material quotation, shared by the PDF / preview and Word. Product takes the space that is left.
function quotationMaterialColumns(d){
  const has=k=>(d.lines||[]).some(l=>String(l[k]||'').trim()),lead=has('leadTime');
  const col=(key,title,w,align,value)=>({key,title,w,align,value});
  const cols=[col('sl','Sl no.',7,'center',(l,i)=>i+1),col('product','Product',0,'left'),
    ...(has('brand')?[col('brand','Brand',10,'center',l=>l.brand||'')]:[]),
    col('qty','Quantity',10,'center',l=>l.qty),col('uom','UOM',12,'center',l=>commercialUnitLabel(l.unit)),
    ...(lead?[col('lead','Lead time',11,'center',l=>l.leadTime||'')]:[]),
    col('price','Price',12,'right',l=>l.price),col('total','Total price',14,'right',l=>r2(Number(l.qty)*Number(l.price)))];
  cols[1].w=100-cols.reduce((n,c)=>n+c.w,0);
  return cols;
}
function qtHtml(d){
  d=customerCopy(d);
  const cfg=qtCfg(), cu=custById(d.customerId)||{}, ct=d.contact||cfg.contacts[0]||{name:'',title:'',email:''};
  const L=t=>ERPText.markupLabel(t), isMT=d.kind==='MT';
  const desc=l=>(l.descAr?`<span dir="auto">${esc(l.descAr)}</span><br>`:'')+esc(l.desc);
  const money=v=>SR+fmt(v);
  const mob=v=>v?(isNaN(Number(v))?esc(v):money(Number(v))):'N/A';
  const th=(cls,w,t)=>`<th class="${cls}" style="width:${w}%">${L(t)}</th>`;
  const eqTable=`<table class="qt-items"><thead><tr>${th('c',9,'Sl no.')}${th('',48.5,'Description')}${th('c',10,'UOM')}${th('r',18,'Price')}${th('c',14.5,'Mob de mob')}</tr></thead><tbody>${d.lines.map((l,i)=>`<tr><td class="c">${i+1}</td><td>${desc(l)}</td><td class="c">${esc(commercialUnitLabel(l.unit,true))}</td><td class="r">${money(l.price)}</td><td class="c">${mob(l.mob)}</td></tr>`).join('')}</tbody></table>`;
  const mt=quotationMaterialColumns(d),mtCls=c=>c.align==='right'?'r':c.align==='center'?'c':'';
  const mtCell=(c,l,i)=>c.key==='product'?desc(l):c.key==='price'||c.key==='total'?money(c.value(l,i)):esc(c.value(l,i));
  const tRow=d.transport?`<tr>${mt.map(c=>`<td class="${mtCls(c)}">${c.key==='product'?L('Transportation charges'):c.key==='total'?money(d.transport):''}</td>`).join('')}</tr>`:'';
  const mtTable=`<table class="qt-items"><thead><tr>${mt.map(c=>th(mtCls(c),c.w,c.title)).join('')}</tr></thead><tbody>${d.lines.map((l,i)=>`<tr>${mt.map(c=>`<td class="${mtCls(c)}">${mtCell(c,l,i)}</td>`).join('')}</tr>`).join('')}${tRow}</tbody></table>`;
  const tot=(label,v,grand)=>`<tr${grand?' class="grand"':''}><td>${L(label)}</td><td>${money(v)}</td></tr>`;
  const totals=d.vatShow?`<table class="qt-totals"><tbody>${tot('Subtotal (excl. VAT)',d.net)}${tot('VAT',d.vat)}${tot('Grand total (incl. VAT)',d.total,true)}</tbody></table>`:'';
  const tsBlock=(d.useTimesheet&&d.timesheet&&d.timesheet.length)?`<div class="qt-sub">${L('Timesheet')}</div><table class="qt-items"><thead><tr><th>${L('Date')}</th><th>${L('Equipment')}</th><th>${L('Basis')}</th><th class="r">${L('Qty')}</th><th class="r">${L('Rate')}</th><th class="r">${L('Amount')}</th><th>${L('Remarks')}</th></tr></thead><tbody>${d.timesheet.map(r=>`<tr><td>${r.date}</td><td>${esc(r.equipment)}</td><td>${BASIS_LABEL[r.basis]}</td><td class="r">${r.qty}</td><td class="r">${fmt(r.rate)}</td><td class="r">${fmt(r2(r.qty*r.rate))}</td><td>${esc(r.remarks||'')}</td></tr>`).join('')}</tbody></table>`:'';
  const {items,closing}=quotationDocumentTerms(d,cfg);
  const termsList=items.map(t=>'<li dir="auto">'+qtTermItem(t)+'</li>').join('');
  const closingHtml=closing.length?'<div class="qt-closing" dir="auto">'+commercialTermHtml(closing.join('\n'))+'</div>':'';
  const ids=[cu.vatNo?`<span>${L('VAT No.')} <bdi>${esc(cu.vatNo)}</bdi></span>`:'',...commercialPartyFields(cu,d.attention).filter(([k])=>k!=='Attention').map(([k,v])=>`<span>${k} <bdi>${esc(v)}</bdi></span>`)].join('');
  const attention=commercialPartyFields(cu,d.attention).find(([k])=>k==='Attention');
  const party=`<div class="nm">${esc(cu.name||'')}</div>${cu.nameAr?`<div dir="rtl" class="ar">${esc(cu.nameAr)}</div>`:''}${cu.address?`<div>${esc(cu.address).replace(/\n/g,'<br>')}</div>`:''}${ids?`<div class="ids">${ids}</div>`:''}${attention?`<div>Attention: <b><bdi>${esc(attention[1])}</bdi></b></div>`:''}`;
  const contact=`<div class="nm">${esc(ct.name)}</div>${ct.title?`<div>${L('Designation:')} ${esc(ct.title)}</div>`:''}${ct.email?`<div>${L('Email:')} ${esc(ct.email)}</div>`:''}${ct.phone?`<div>${L('Contact no.:')} ${esc(ct.phone)}</div>`:''}`;
  const note=L('This document is not a tax invoice and does not post to the ledger.');
  return sumouSheet(`<!doctype html><html lang="${ERPText.language}" dir="${ERPText.direction}"><head><meta charset="utf-8"><title>${esc(d.no)}</title><style>
  ${QT_FONT_CSS}
  @page{size:A4;margin:10mm 12mm 18mm;
    @bottom-center{content:"Page " counter(page) " of " counter(pages);white-space:pre;text-align:center;font-size:8px;color:#657383;font-family:QtPoppins,Arial,sans-serif}}
  *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{font-family:QtPoppins,Calibri,Carlito,Arial,sans-serif;color:#222b36;font-size:11.8px;line-height:1.5;margin:0;padding:0 6px}
  table.sl-frame>tbody>tr>td{padding:0 7.6mm!important}
  img.sl-mark{opacity:.5!important}
  .lh{width:100%;display:block}
  .qt-top{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;margin:0 0 5px}
  .qt-top h1{font-size:18.5px;color:#002A5C;margin:7px 0 0;line-height:1.3}
  .qt-meta{display:grid;grid-template-columns:auto auto auto auto;column-gap:10px;font-size:11px;line-height:16px;white-space:nowrap}
  .qt-meta b{color:#002A5C}
  .qt-boxes{display:grid;grid-template-columns:1fr 1fr;gap:2.8mm;break-inside:avoid-page}
  .qt-box{border:1px solid #B8C4D4;min-width:0}
  .qt-box h3{margin:0;background:#DCE3ED;color:#002A5C;font-size:11.8px;line-height:16px;padding:5px 12px}
  .qt-box>div{padding:7px 12px 8px;line-height:18px;overflow-wrap:anywhere}
  .qt-box .nm{font-weight:700;color:#002A5C}.qt-box .ar{text-align:left}
  .qt-box .ids span{display:inline-block;margin-inline-end:14px}
  .qt-intro{margin:7px 0}
  table.qt-items,table.qt-totals{border-collapse:collapse}
  table.qt-items{width:100%}
  table.qt-items th{background:#002A5C;color:#fff;font-size:11.4px;padding:6px 8px;line-height:16px;text-align:start}
  table.qt-items td{padding:6px 8px;border-bottom:1px solid #B8C4D4;font-size:12.6px;line-height:19px;vertical-align:middle;overflow-wrap:anywhere}
  table.qt-items .c{text-align:center}table.qt-items .r{text-align:end;white-space:nowrap}
  table.qt-totals{width:44.7%;margin:8px 0 0;margin-inline-start:auto;break-inside:avoid-page}
  table.qt-totals td{padding:4px 12px;font-size:12.6px;line-height:18px;border-bottom:1px solid #B8C4D4}
  table.qt-totals td+td{text-align:end;white-space:nowrap}
  table.qt-totals .grand td{background:#002A5C;color:#fff;font-weight:700;font-size:14.4px;padding:6px 12px;border:0}
  .qt-sub{color:#002A5C;font-weight:700;margin:10px 0 4px}
  .qt-commercial.qt-compact{zoom:var(--qt-commercial-zoom,1)}
  .qt-commercial.qt-compact .qt-top{gap:8px;margin-bottom:3px}
  .qt-commercial.qt-compact .qt-top h1{margin-top:4px}
  .qt-commercial.qt-compact .qt-box h3{padding:3px 9px;line-height:14px}
  .qt-commercial.qt-compact .qt-box>div{padding:4px 9px;line-height:var(--qt-box-leading,16px)}
  .qt-commercial.qt-compact .qt-intro{margin:4px 0}
  .qt-commercial.qt-compact table.qt-items th{padding:3px 5px;font-size:11.2px;line-height:14px}
  .qt-commercial.qt-compact table.qt-items td{padding:var(--qt-row-pad,3px) 5px;font-size:var(--qt-row-size,12px);line-height:var(--qt-row-leading,17px)}
  .qt-commercial.qt-compact table.qt-totals{margin-top:5px}
  .qt-commercial.qt-compact table.qt-totals td{padding:3px 8px;line-height:16px;font-size:12px}
  .qt-commercial.qt-compact table.qt-totals .grand td{padding:4px 8px;font-size:13px}
  .qt-commercial.qt-compact .qt-sub{margin:5px 0 3px}
  .qt-terms-page{margin:0;padding:8px 0 0;display:flow-root;break-inside:avoid-page;page-break-inside:avoid}
  .qt-terms-inner{display:flow-root;zoom:var(--qt-term-zoom,1);break-inside:avoid-page;page-break-inside:avoid}
  .qt-terms-page.qt-terms-flow,.qt-terms-flow .qt-terms-inner{break-inside:auto;page-break-inside:auto}
  .qt-terms-heading{break-after:avoid-page}
  .qt-terms-box{border:1px solid #B8C4D4}
  .qt-terms-heading{background:#E8ECF3;color:#002A5C;font-weight:700;font-size:14.4px;line-height:18px;padding:5px 11px;border-bottom:1px solid #B8C4D4}
  .terms{padding:5px 12px 3px}
  .terms ol{margin:0;padding:0;list-style:none;counter-reset:qt}
  .terms li{counter-increment:qt;position:relative;padding-inline-start:35px;margin:0 0 var(--qt-term-gap,3px);font-size:var(--qt-term-size,11px);line-height:var(--qt-term-leading,1.35);overflow-wrap:anywhere;break-inside:avoid}
  .terms li::before{content:counter(qt,decimal-leading-zero);position:absolute;inset-inline-start:0;font-weight:700;color:#002A5C}
  .terms li b{color:#111a26}
  .qt-closing{margin:2px 0 6px;padding-inline-start:35px;font-size:var(--qt-term-size,11px);line-height:var(--qt-term-leading,1.35);overflow-wrap:anywhere;break-inside:avoid}
  .qt-signs{margin-top:var(--qt-sign-gap,9px)}
  .qt-end{break-inside:avoid-page;page-break-inside:avoid}
  .qt-signs .qt-box>div{height:var(--qt-sign-height,23mm)}
  .note{font-size:11.8px;color:#5c6773;text-align:center;margin:10px 0 0}
  .qt-fit-warning{padding:8px 12px;margin:8px 0;background:#fff5dc;color:#805517;border:1px solid #e9cf99;font-size:12px}
  .doc-toolbar{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:8px 7.6mm}
  @media print{.noprint{display:none!important}table.qt-items tr{break-inside:avoid-page;page-break-inside:avoid}}
  </style></head><body>
  <div class="noprint doc-toolbar"><span>Quotation print preview · A4</span><button onclick="fitQuotationTerms();window.print()">${L('Print / Save as PDF')}</button></div><div class="noprint qt-fit-warning" id="qtFitWarning" hidden></div>
  <div id="qtCommercial" class="qt-commercial" style="display:flow-root"><img class="lh" src="${LETTERHEAD}" alt="${L('Company letterhead')}">
  <div class="qt-top"><h1>${L('Quotation')}</h1><div class="qt-meta"><span>${L('Quotation no.')}</span><b>${esc(d.no)}</b><span>${L('Date')}</span><b>${qtDMY(d.date)}</b><span>${L('Expire date')}</span><b>${qtDMY(d.validUntil)}</b><span>${L('Revise no.')}</span><b>${qtRevNo(d)}</b></div></div>
  <div class="qt-boxes"><div class="qt-box"><h3>${L('Customer')}</h3><div>${party}</div></div><div class="qt-box"><h3>${L('Sumou contact')}</h3><div>${contact}</div></div></div>
  <p class="qt-intro">We are pleased to submit our commercial quotation for the supply of ${isMT?'materials':'equipment'} as per your requirements.</p>
  ${isMT?mtTable:eqTable}
  ${totals}
  ${tsBlock}</div>
  <section class="qt-terms-page" aria-label="Quotation terms and conditions"><div class="qt-terms-inner" id="qtTermsInner">
  <div class="qt-terms-box"><div class="qt-terms-heading">${L('Terms and conditions')}</div><div class="terms"><ol>${termsList}</ol>${closingHtml}</div></div>
  <div class="qt-end"><div class="qt-boxes qt-signs"><div class="qt-box"><h3>${L('Prepared by')}</h3><div></div></div><div class="qt-box"><h3>${L('Approved by')}</h3><div></div></div></div>
  <p class="note"><span id="qtOnePage" hidden>Page 1 of 1 · </span>${note}</p></div>
  </div></section>
  <script>
  function fitQuotationTerms(){
    const section=document.getElementById('qtTermsInner'), commercial=document.getElementById('qtCommercial');
    if(!section||!commercial)return;
    const warning=document.getElementById('qtFitWarning'), frame=!!document.querySelector('.sl-frame');
    // Measure at the actual printable A4 width, using rendered text and image dimensions, not row counts.
    const probe=document.createElement('div');
    probe.style.cssText='position:absolute;left:-100000px;top:0;visibility:hidden;width:calc('+(frame?'194.8mm':'186mm - 12px')+');box-sizing:border-box;pointer-events:none;';
    const pricing=commercial.cloneNode(true);pricing.removeAttribute('id');
    const termsPage=section.parentElement.cloneNode(true);
    const clone=termsPage.querySelector('.qt-terms-inner');clone.removeAttribute('id');
    probe.append(pricing,termsPage);document.body.appendChild(probe);
    const mm=h=>{const r=document.createElement('div');r.style.height=h+'mm';probe.appendChild(r);const px=r.getBoundingClientRect().height;r.remove();return px;};
    const onePage=mm(frame?249:265), laterPage=mm(frame?240:265);
    const total=()=>pricing.getBoundingClientRect().height+termsPage.getBoundingClientRect().height;
    const styles=[[11,1.35,3,9],[11,1.3,2,7,21],[10.5,1.28,2,6,19],[10,1.25,1.5,5,17],[10,1.22,1,4,15],[9.5,1.22,1,4,15]];
    const compact=[null,[1,16,3,12,17],[1,14.5,2,11.6,15],[0.95,14,2,11.6,15],[0.92,14,1.5,11.6,15]];
    function apply(el,style,zoom=1){const [size,leading,gap,signGap,signHeight=23]=style;el.style.setProperty('--qt-sign-height',signHeight+'mm');el.style.setProperty('--qt-term-size',size+'px');el.style.setProperty('--qt-term-leading',String(leading));el.style.setProperty('--qt-term-gap',gap+'px');el.style.setProperty('--qt-sign-gap',signGap+'px');el.style.setProperty('--qt-term-zoom',String(zoom));}
    function compactPricing(el,p){el.classList.toggle('qt-compact',!!p);const keys=['--qt-commercial-zoom','--qt-box-leading','--qt-row-pad','--qt-row-size','--qt-row-leading'];for(const k of keys)el.style.removeProperty(k);if(p){el.style.setProperty(keys[0],String(p[0]));keys.slice(1).forEach((k,i)=>el.style.setProperty(k,p[i+1]+'px'));}}
    let style=styles[0],zoom=1,commercialStyle=null,single=false;
    // Use the same measured layout for preview and print. Try spacing and
    // table compaction as well as terms; never drop content or squeeze
    // a truly long quotation onto one page.
    search:for(const p of compact){compactPricing(pricing,p);for(const candidate of styles){apply(clone,candidate);if(total()<=onePage){style=candidate;commercialStyle=p;single=true;break search;}}}
    if(!single){compactPricing(pricing,null);apply(clone,style);}
    compactPricing(commercial,commercialStyle);
    // Only compact a terms block when it remains comfortably readable.
    // Extensive conditions must flow across pages rather than be miniaturized.
    let flow=false;
    if(!single&&termsPage.getBoundingClientRect().height>laterPage){
      let found=false;
      for(const candidate of styles.slice(1)){apply(clone,candidate);if(termsPage.getBoundingClientRect().height<=laterPage){style=candidate;found=true;break;}}
      if(!found){style=styles[0];flow=true;}
    }
    section.parentElement.classList.toggle('qt-terms-flow',flow);
    apply(section,style,zoom);probe.remove();
    // One page: the page line is in the closing note, and the footer art sits at the foot of the sheet.
    document.getElementById('qtOnePage').hidden=!single;
    let one=document.getElementById('qtOne');
    if(single&&!one){one=document.createElement('style');one.id='qtOne';one.textContent='@page{mar'+'gin:0;@bottom-center{content:none}}'; /* word split: sumouSheet strips it otherwise */document.head.appendChild(one);}
    else if(!single&&one)one.remove();
    if(warning){warning.hidden=true;warning.textContent='';}
  }
  window.addEventListener('beforeprint',fitQuotationTerms);
  window.addEventListener('load',fitQuotationTerms);
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fitQuotationTerms);
  fitQuotationTerms();
  </script>
  </body></html>`);
}
function docHtml(kind,id){
  const list={qt:S.quotations,cpo:S.customerPos,so:S.salesOrders,po:S.purchaseOrders,sts:(S.supplierTimesheets||[])}[kind]||[];
  let d=list.find(x=>x.id===id); if(!d) throw new Error('Document not found');
  if(kind==='po') return poHtml(d);
  if(kind==='qt') return qtHtml(d);
  if(kind==='sts') return stsHtml(d);
  d=customerCopy(d);
  const isBuy=kind==='po', party=isBuy?S.suppliers.find(s=>s.id===d.supplierId):custById(d.customerId);
  const s=S.company;
  const titles={qt:'Quotation | عرض سعر',cpo:'Customer Purchase Order | أمر شراء العميل',so:'Sales Order | أمر البيع',po:'Purchase Order | أمر الشراء'};
  const rows=d.lines.map((l,i)=>`<tr><td>${i+1}</td><td>${l.descAr?esc(l.descAr)+'<br>':''}${esc(l.desc)}</td><td dir="auto">${esc(commercialUnitLabel(l.unit))}</td><td class="n">${l.qty}</td>
    <td class="n">${fmt(l.price)}</td><td class="n">${fmt(l.net??r2(l.qty*l.price))}</td><td class="n">${(CATRATE[l.cat]*100).toFixed(0)}%</td></tr>`).join('');
  const tsBlock=(kind==='qt'&&d.useTimesheet&&d.timesheet&&d.timesheet.length)?`<h3 style="margin:14px 0 4px">Timesheet | كشف الساعات</h3>
    <table><tr><th>Date | التاريخ</th><th>Equipment | المعدة</th><th>Basis | الأساس</th><th class="n">Qty | الكمية</th><th class="n">Rate | السعر</th><th class="n">Amount | المبلغ</th><th>Remarks | ملاحظات</th></tr>
    ${d.timesheet.map(r=>`<tr><td>${r.date}</td><td>${esc(r.equipment)}</td><td>${BASIS_LABEL[r.basis]}</td><td class="n">${r.qty}</td><td class="n">${fmt(r.rate)}</td><td class="n">${fmt(r2(r.qty*r.rate))}</td><td>${esc(r.remarks||'')}</td></tr>`).join('')}</table>`:'';
  const conditions=commercialSpecialTerms(d.conditions,false,d.payTerms);
  const condBlock=conditions.length?'<div class="box" style="margin-top:12px"><b>'+ERPText.markupLabel("Conditions")+'</b><div dir="auto">'+commercialTermHtml(conditions.join('\n'))+'</div></div>':'';
  const terms=kind==='cpo'&&d.terms?'<div class="box" style="margin-top:12px"><b>'+ERPText.markupLabel("Terms and conditions")+'</b><div dir="auto">'+commercialTermHtml(d.terms)+'</div>'+
    (d.termsRef?'<small>'+ERPText.markupLabel("Terms reference")+': '+esc(d.termsRef)+' · '+esc(d.termsAcceptedOn||'')+'</small>':'')+'</div>':'';
  const payment=commercialPayment(d.payTerms,'sales',ERPText.language==='ar');
  const payBlock=payment?'<div class="box" style="margin-top:12px"><b>'+ERPText.markupLabel("Payment terms")+'</b><div dir="auto">'+esc(payment)+'</div></div>':'';
  const extra=kind==='cpo'?`Customer PO no. | رقم أمر الشراء للعميل: <b>${esc(d.custPoNo)}</b><br>Valid | صالح: ${d.validFrom} → ${d.validTo||'open'}`
    :kind==='so'?`Customer PO | أمر شراء العميل: <b>${esc(d.cpoNo)}</b>`
    :kind==='qt'?`Valid until | صالح حتى: ${d.validUntil}`:'';
  return sumouSheet(`<!doctype html><html lang="${ERPText.language}" dir="${ERPText.direction}"><head><meta charset="utf-8"><title>${esc(d.no)}</title><style>
  @page{size:A4;margin:12mm}
  body{font-family:Arial,Tahoma,sans-serif;padding:0 6px;color:#111;font-size:13px}
  h1{font-size:18px;margin:8px 0 10px} .box{border:1px solid #bbb;border-radius:6px;padding:10px;margin-bottom:10px}
  table{width:100%;border-collapse:collapse;margin-top:10px} th,td{border:1px solid #bbb;padding:5px;text-align:left;vertical-align:top}
  th{background:#f2f4f6} .n{text-align:right;white-space:nowrap} .tot td{font-weight:bold}
  .note{font-size:11px;color:#444;margin-top:14px} .lh{width:100%;display:block}
  @media print{.noprint{display:none!important}}
  </style></head><body>
  <div class="noprint" style="margin:8px 0"><button onclick="window.print()">${ERPText.markupLabel("Print")}</button></div>
  <img class="lh" src="${LETTERHEAD}" alt="${ERPText.markupLabel("Company letterhead")}">
  <h1>${titles[kind]}</h1>
  <div class="box"><b>${esc(s.nameAr)}</b><br>${esc(s.nameEn)} · VAT No. | الرقم الضريبي: ${esc(s.vatNo)} · CR No. | السجل التجاري: ${esc(s.crn)}</div>
  <div class="box">${isBuy?'Supplier | المورد':'Customer | العميل'}: <b>${esc(party?.nameAr||'')}</b> ${esc(party?.name||'')}${party?.vatNo?'<br>VAT No. | الرقم الضريبي: '+esc(party.vatNo):''}${party?.attention?'<br>Attention: '+esc(party.attention):''}${party?.address?'<br>'+esc(party.address).replace(/\n/g,'<br>'):''}</div>
  <div class="box">No. | الرقم: <b>${esc(d.no)}</b> · Date | التاريخ: ${d.date}<br>${extra}</div>
  <table><thead><tr><th>#</th><th>Description | الوصف</th><th>${ERPText.markupLabel("UOM")}</th><th class="n">Qty | الكمية</th><th class="n">Rate | السعر</th><th class="n">Amount | المبلغ</th><th class="n">VAT | الضريبة</th></tr></thead><tbody>${rows}
    <tr class="tot"><td colspan="5">Total excl. VAT | الإجمالي قبل الضريبة</td><td class="n">${fmt(d.net)}</td><td></td></tr>
    <tr class="tot"><td colspan="5">VAT | الضريبة</td><td class="n">${fmt(d.vat)}</td><td></td></tr>
    <tr class="tot"><td colspan="5">Total | الإجمالي</td><td class="n">${fmt(d.total)}</td><td></td></tr></tbody></table>
  ${tsBlock}
  ${payBlock}
  ${condBlock}
  ${terms}
  <p class="note">This document is not a tax invoice and does not post to the ledger. | هذا المستند ليس فاتورة ضريبية ولا يُرحَّل إلى الدفاتر.</p>
  </body></html>`,{fit:true,margins:[12,12,12]});
}
function printAny(kind,id,preview=false){
  if(kind==='po'){
    const record=S.purchaseOrders.find(p=>p.id===id);
    if(!record)return toast('Purchase order not found',true);
    return printPurchase(kind,record,art=>poHtml(record,false,art),preview);
  }
  let html; try{ html=docHtml(kind,id); }catch(err){ toast(err.message,true); return; }
  return dpOpen(html,preview);
}

/* ---------- email any document (hands the message to the user's mail app) ---------- */
let emailCtx=null;
const emailSupplierOf=d=>S.suppliers.find(s=>s.id===d.supplierId)||{};
const emailCustOf=d=>custById(d.customerId)||{};
function emailCompose(o){
  const co=S.company||{};
  const company=co.nameEn||'Sumou Al Awael Company Ltd';
  const p=o.party||{};
  const money=isFinite(o.amt)&&o.amt>0?` for SAR ${fmt(o.amt)}`:'';
  const dueTxt=o.due?` Payment is due on ${o.due}.`:'';
  const sentence=o.sentence||`Please find attached our ${o.label.toLowerCase()} ${o.no}${o.date?' dated '+o.date:''}${money}.`;
  const body=[
    `Dear ${p.name||'Sir/Madam'},`,'',
    `${sentence}${dueTxt}`,'',
    'Please contact us if you have any questions.','',
    'Kind regards,',company,...(co.phone?[`Tel: ${co.phone}`]:[])
  ].join('\n');
  return {label:o.label,no:o.no,to:String(p.email||''),subject:`${o.label} ${o.no} from ${company}`,body,print:o.print};
}
function emailDocInfo(kind,id,mode){
  const draftLabel=mode==='proforma'?'Proforma invoice':'Draft invoice';
  const spec={
    payin:{label:'Receipt',list:()=>S.payments,party:d=>custById(d.partnerId),print:()=>vcPrint(id)},
    payout:{label:'Payment',list:()=>S.payments,party:d=>S.suppliers.find(x=>x.id===d.partnerId),print:()=>vcPrint(id)},
    inv:{label:'Tax invoice',list:()=>S.invoices,party:emailCustOf,print:()=>printDoc(id,'inv')},
    cn:{label:'Credit note',list:()=>S.creditNotes,party:emailCustOf,print:()=>printDoc(id,'cn')},
    bill:{label:'Vendor bill',list:()=>S.bills,party:emailSupplierOf,print:()=>printBill(id)},
    qt:{label:'Quotation',list:()=>S.quotations,party:emailCustOf,print:()=>printAny('qt',id)},
    po:{label:'Purchase order',list:()=>S.purchaseOrders,party:emailSupplierOf,print:()=>printAny('po',id)},
    so:{label:'Sales order',list:()=>S.salesOrders,party:emailCustOf,print:()=>printAny('so',id)},
    cpo:{label:'Customer purchase order',list:()=>S.customerPos,party:emailCustOf,print:()=>printAny('cpo',id)},
    sts:{label:'Supplier timesheet',list:()=>S.supplierTimesheets,party:emailSupplierOf,print:()=>printAny('sts',id)},
    leave:{label:'Leave approval',list:()=>S.leaves,
      party:d=>{const e=(S.employees||[]).find(x=>x.id===d.empId)||{};return {name:e.nameEn||e.name,email:e.email};},
      print:()=>printLeave(id),no:d=>`${d.type||'Leave'} ${d.from||''}`.trim(),sentence:'Please find attached the approved leave letter.'},
    dso:{label:draftLabel,list:()=>invDrafts(),
      party:d=>custById(d.customerId)||custById((S.salesOrders.find(s=>s.id===d.soId)||{}).customerId)||{},
      print:()=>printDraftDoc('so',id,mode)},
    ddirect:{label:draftLabel,list:()=>directInvDrafts(),party:emailCustOf,print:()=>printDraftDoc('direct',id,mode)},
    dbill:{label:'Draft vendor bill',list:()=>billDrafts(),party:emailSupplierOf,print:()=>printDraftDoc('bill',id,mode)}
  }[kind];
  if(!spec) throw new Error('This document cannot be emailed yet');
  const d=(spec.list()||[]).find(x=>x.id===id); if(!d) throw new Error('Document not found');
  if(d.localFiscalTestOnly)throw Error('Fiscal test documents cannot be delivered.');
  const no=spec.no?spec.no(d):(d.no||d.id);
  return emailCompose({label:spec.label,no:String(no),date:d.date||d.issueDate||d.from||'',due:d.due||d.dueDate||'',
    amt:Number(d.total??d.amount),party:spec.party(d)||{},print:spec.print,sentence:spec.sentence});
}
function emailShowDialog(){
  closeEmailDoc();
  const wrap=document.createElement('div');
  wrap.id='emailDlg';
  wrap.style.cssText='position:fixed;inset:0;background:rgba(15,25,36,.55);z-index:9998;display:flex;align-items:center;justify-content:center;padding:16px';
  wrap.onclick=e=>{ if(e.target===wrap) closeEmailDoc(); };
  wrap.innerHTML=`<div class="card" style="width:min(640px,96vw);margin:0;max-height:90vh;overflow:auto">
    <div class="st-section-head"><div><h3>${ERPText.markupLabel("Email")} ${esc(emailCtx.label)} ${esc(emailCtx.no)}</h3>
    <div class="muted">Opens in your mail app. Mail links cannot attach files, so save the PDF first and attach it to the message.</div></div></div>
    <div class="regbar"><label><input type="checkbox" checked id="emByEmail"> By email</label><label><input type="checkbox" id="emByPost"> By post · print copy</label></div>
    <label>${ERPText.markupLabel("To")}<input id="emTo" value="${esc(emailCtx.to)}" placeholder="customer@example.com" style="width:100%"></label>
    <label style="margin-top:8px">${ERPText.markupLabel("Subject")}<input id="emSub" value="${esc(emailCtx.subject)}" style="width:100%"></label>
    <label style="margin-top:8px">${ERPText.markupLabel("Message")}<textarea id="emBody" rows="10" style="width:100%">${esc(emailCtx.body)}</textarea></label>
    <div class="actions" style="margin-top:12px">
      <button class="ghost" onclick="emailDocPdf()">1. Save as PDF</button>
      <button onclick="emailDocOpen()">Prepare delivery</button>
      <button class="ghost" onclick="emailDocCopy()">${ERPText.markupLabel("Copy message")}</button>
      <button class="ghost" onclick="closeEmailDoc()">${ERPText.markupLabel("Close")}</button>
    </div></div>`;
  document.body.appendChild(wrap);
}
function openEmailDoc(kind,id,mode){
  try{ emailCtx=emailDocInfo(kind,id,mode); emailShowDialog(); }
  catch(err){ toast(err.message,true); }
}
function openEmailSoa(){
  try{
    const {kind,id}=stm,{from,to}=soaState();
    const p=(kind==='cust'?S.customers:S.suppliers).find(x=>x.id===id);
    if(!p) throw new Error('Choose a party first');
    emailCtx=emailCompose({label:'Statement of account',no:`${from} to ${to}`,party:p,print:printSoa,
      sentence:`Please find attached our statement of account for ${from} to ${to}.`});
    emailShowDialog();
  }catch(err){ toast(err.message,true); }
}
function emailMailtoUrl(to,subject,body){
  const addr=String(to||'').trim();
  return `mailto:${addr}?subject=${encodeURIComponent(subject||'')}&body=${encodeURIComponent(body||'')}`;
}
function closeEmailDoc(){ const w=document.getElementById('emailDlg'); if(w) w.remove(); }
function emailDocPdf(){ if(emailCtx&&emailCtx.print) emailCtx.print(); }
function emailDocCopy(){
  const sub=document.getElementById('emSub').value, body=document.getElementById('emBody').value;
  const text=`Subject: ${sub}\n\n${body}`;
  if(!navigator.clipboard){ toast('Copy is not available in this browser. Select the text and copy it manually.',true); return; }
  navigator.clipboard.writeText(text).then(()=>toast('Message copied')).catch(()=>toast('Copy failed. Select the text and copy it manually.',true));
}
function emailDocOpen(){
  const to=document.getElementById('emTo').value.trim(), sub=document.getElementById('emSub').value, body=document.getElementById('emBody').value;
  const mail=document.getElementById("emByEmail")?.checked,postal=document.getElementById("emByPost")?.checked;
  if(!mail&&!postal)return toast("Choose a delivery method",true);
  if(mail&&!to)return toast("Enter a recipient email address",true);
  if(mail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)){ toast('Enter a valid recipient email address',true); return; }
  if(postal)emailDocPdf();if(!mail)return;
  const url=emailMailtoUrl(to,sub,body);
  if(url.length>1900){ toast('Message is too long for a mail link. Use Copy message and paste it into your mail app.',true); return; }
  auditLog('email drafted', emailCtx?emailCtx.no:'', `to ${to||'(no recipient)'} · ${emailCtx?emailCtx.label:''}`);
  save();
  window.location.href=url;
}

