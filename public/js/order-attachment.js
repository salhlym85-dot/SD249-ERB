/* Original customer PO files travel with the customer PO and inherit its access policy. */
(function(root){
  'use strict';
  const limit=2*1024*1024;
  const mimeOf=bytes=>{
    if(bytes.startsWith('%PDF-'))return 'application/pdf';
    if(bytes.startsWith('\x89PNG\r\n\x1a\n'))return 'image/png';
    if(bytes.startsWith('\xff\xd8\xff'))return 'image/jpeg';
    return '';
  };
  const cleanName=value=>String(value??'').replace(/[\x00-\x1f\x7f/\\]/g,'_').trim().slice(0,160);
  function binary(file){
    if(!file||typeof file.name!=='string'||!file.name||cleanName(file.name)!==file.name||
      typeof file.data!=='string'||!file.data.length||file.data.length%4||file.data.length>Math.ceil(limit/3)*4||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(file.data))throw Error('Invalid customer PO attachment.');
    const data=atob(file.data);
    if(data.length>limit||btoa(data)!==file.data||!mimeOf(data)||mimeOf(data)!==file.mime)
      throw Error('Invalid customer PO attachment.');
    return data;
  }
  async function fromFile(file){
    if(!file.size||file.size>limit)throw Error('Choose a PDF, PNG or JPEG up to 2 MiB.');
    const bytes=new Uint8Array(await file.arrayBuffer());
    let data='';
    for(let i=0;i<bytes.length;i+=8192)data+=String.fromCharCode(...bytes.subarray(i,i+8192));
    const mime=mimeOf(data);
    if(!mime)throw Error('Choose a PDF, PNG or JPEG up to 2 MiB.');
    return {name:cleanName(file.name)||'Customer-PO',mime,data:btoa(data)};
  }
  const bytes=file=>Uint8Array.from(binary(file),char=>char.charCodeAt(0));
  const validate=file=>{binary(file);};
  const api={fromFile,bytes,validate};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.ERPPoAttachment=api;
})(globalThis);
