/* ---------- print letterhead from company settings ----------
   Every printout uses LETTERHEAD. It used to be one fixed image (Sumou Al Awael, VAT 314858206100003).
   Now it follows Settings › Company & data › Print letterhead:
     auto      – the built-in image while the company VAT number is that image's VAT (or not entered yet);
                 otherwise a header drawn from the company profile, so prints never show another VAT number.
     builtin   – always the built-in image.
     generated – always the header drawn from the company profile.
     upload    – the image an administrator uploaded (stored as PNG in S.company.letterhead).
   The result is always a PNG data URL, which the Word export also reads. */
const LETTERHEAD_BUILTIN_VAT='314858206100003';
const LETTERHEAD_BUILTIN_CR='7007623759';
const LETTERHEAD_MODES=['auto','builtin','generated','upload'];
const LETTERHEAD_MAX_BYTES=400*1024;
let letterheadCache={key:'',url:''};
function letterheadCompany(){try{return (typeof S!=='undefined'&&S&&S.company)||{};}catch{return {};}}
function letterheadSource(c=letterheadCompany()){
  const mode=LETTERHEAD_MODES.includes(c.letterheadMode)?c.letterheadMode:'auto';
  if(mode==='upload'&&/^data:image\/png;base64,/.test(c.letterhead||''))return 'upload';
  if(mode==='builtin')return 'builtin';
  if(mode==='generated')return 'generated';
  const vat=String(c.vatNo||'').trim();
  return !vat||vat===LETTERHEAD_BUILTIN_VAT?'builtin':'generated';
}
function letterheadGenerated(c){
  if(typeof document==='undefined'||!document.createElement)return '';
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext&&canvas.getContext('2d');if(!ctx)return '';
  const W=1600,H=260;canvas.width=W;canvas.height=H;
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,W,H);
  const navy='#173B63',orange='#D98129',grey='#4B5563',font='"Segoe UI",Tahoma,Arial,sans-serif';
  const fit=(text,size,weight,max)=>{let s=size;do{ctx.font=`${weight} ${s}px ${font}`;s-=2;}while(ctx.measureText(text).width>max&&s>14);};
  // Right: Arabic legal name, then English legal name.
  ctx.textBaseline='alphabetic';ctx.direction='rtl';ctx.textAlign='right';
  const ar=String(c.nameAr||'').trim(),en=String(c.nameEn||'').trim();
  if(ar){fit(ar,66,'700',W*0.62);ctx.fillStyle=orange;ctx.fillText(ar,W-40,92);}
  ctx.direction='ltr';
  if(en){fit(en,48,'700',W*0.62);ctx.fillStyle=navy;ctx.textAlign='right';ctx.fillText(en,W-40,ar?160:110);}
  // Left: registration, VAT, address and phone.
  ctx.textAlign='left';ctx.fillStyle=grey;
  const lines=[
    c.crn?['C.R : '+c.crn,'السجل التجاري']:null,
    c.vatNo?['VAT : '+c.vatNo,'الرقم الضريبي']:null,
    [[c.street,c.city,c.postal].map(x=>String(x||'').trim()).filter(Boolean).join(', '),''],
    c.phone?['Tel : '+c.phone,'هاتف']:null
  ].filter(x=>x&&x[0]);
  lines.forEach(([en,ar],i)=>{
    const y=70+i*46;fit(en,30,'500',W*0.3);ctx.direction='ltr';ctx.textAlign='left';ctx.fillText(en,40,y);
    if(ar){const x=40+ctx.measureText(en).width+18;ctx.font=`500 26px ${font}`;ctx.fillStyle='#8A94A3';ctx.direction='rtl';ctx.textAlign='left';ctx.fillText('· '+ar,x,y);ctx.fillStyle=grey;}
  });
  ctx.direction='ltr';
  ctx.fillStyle=navy;ctx.fillRect(40,H-26,W-80,6);
  ctx.fillStyle=orange;ctx.fillRect(40,H-14,W-80,3);
  try{return canvas.toDataURL('image/png');}catch{return '';}
}
function letterheadUrl(){
  const c=letterheadCompany(),src=letterheadSource(c);
  if(src==='upload')return c.letterhead;
  if(src==='builtin')return LETTERHEAD_BUILTIN;
  const key=JSON.stringify([c.nameAr,c.nameEn,c.crn,c.vatNo,c.street,c.city,c.postal,c.phone]);
  if(letterheadCache.key!==key){letterheadCache={key,url:letterheadGenerated(c)};}
  return letterheadCache.url||LETTERHEAD_BUILTIN;
}
Object.defineProperty(globalThis,'LETTERHEAD',{get:letterheadUrl,configurable:true});

/* Settings card */
function letterheadAdmin(){return typeof erpModuleWrite==='function'?erpModuleWrite('settings'):true;}
function letterheadCard(){
  const c=letterheadCompany(),mode=LETTERHEAD_MODES.includes(c.letterheadMode)?c.letterheadMode:'auto',src=letterheadSource(c);
  const vat=String(c.vatNo||'').trim();
  const mismatch=src==='builtin'&&vat&&vat!==LETTERHEAD_BUILTIN_VAT;
  const srcLabel={builtin:'Built-in letterhead (Sumou Al Awael · VAT 314858206100003)',generated:'Drawn from the company profile',upload:'Uploaded image'}[src];
  const opt=(v,l)=>`<label class="chk"><input type="radio" name="letterheadMode" value="${v}" ${mode===v?'checked':''} ${letterheadAdmin()?'':'disabled'}> ${ERPText.markupLabel(l)}</label>`;
  return `<div class="card" id="letterhead-settings"><h3>${ERPText.markupLabel("Print letterhead")}</h3>
    <p class="muted">${ERPText.markupLabel("The header printed on invoices, credit notes, vouchers, quotations, orders, statements and HR letters.")}</p>
    ${mismatch?`<div class="banner" data-letterhead-warning>${ERPText.markupLabel("The built-in letterhead shows VAT 314858206100003, but the company profile VAT number is different. Choose the profile header or upload the correct letterhead.")}</div>`:''}
    <form onsubmit="return saveLetterhead(event)">
      <div style="display:grid;gap:6px;margin:8px 0">${opt('auto','Automatic: built-in image while the VAT number matches it, otherwise the company profile')}${opt('builtin','Built-in letterhead image')}${opt('generated','Header drawn from the company profile')}${opt('upload','Uploaded letterhead image')}</div>
      <label>${ERPText.markupLabel("Letterhead image (PNG or JPEG, wide banner)")}<input type="file" name="letterheadFile" accept="image/png,image/jpeg" ${letterheadAdmin()?'':'disabled'}></label>
      <div class="actions"><button ${letterheadAdmin()?'':'disabled'}>${ERPText.markupLabel("Save letterhead")}</button>${c.letterhead?`<button type="button" class="ghost" onclick="removeLetterhead()" ${letterheadAdmin()?'':'disabled'}>${ERPText.markupLabel("Remove uploaded image")}</button>`:''}</div>
    </form>
    <p class="muted"><b>${ERPText.markupLabel("Printing now with:")}</b> <span data-letterhead-source="${src}">${ERPText.markupLabel(srcLabel)}</span></p>
    <img src="${LETTERHEAD}" alt="${ERPText.markupLabel("Company letterhead")}" data-letterhead-preview style="width:100%;max-width:820px;border:1px solid #d7dee6;border-radius:8px;background:#fff">
  </div>`;
}
function letterheadToPng(file){
  return new Promise((resolve,reject)=>{
    if(!file)return resolve('');
    if(!/^image\/(png|jpeg)$/.test(file.type))return reject(Error('Choose a PNG or JPEG image'));
    if(file.size>8*1024*1024)return reject(Error('The image is larger than 8 MB'));
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{
      try{
        const scale=Math.min(1,1600/img.naturalWidth),w=Math.round(img.naturalWidth*scale),h=Math.round(img.naturalHeight*scale);
        if(w<300||h<40)throw Error('The image is too small for a letterhead');
        if(h>w)throw Error('Use a wide banner image (wider than it is tall)');
        const cv=document.createElement('canvas');cv.width=w;cv.height=h;const g=cv.getContext('2d');
        g.fillStyle='#fff';g.fillRect(0,0,w,h);g.drawImage(img,0,0,w,h);
        const png=cv.toDataURL('image/png');
        if(png.length*0.75>LETTERHEAD_MAX_BYTES)throw Error('The letterhead is too large after conversion (keep it under 400 KB as PNG)');
        resolve(png);
      }catch(e){reject(e);}finally{URL.revokeObjectURL(url);}
    };
    img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('This file could not be read as an image'));};
    img.src=url;
  });
}
async function saveLetterhead(e){
  e.preventDefault();
  if(!letterheadAdmin()){toast('Company settings are read-only.',true);return false;}
  const form=e.target,f=new FormData(form),mode=String(f.get('letterheadMode')||'auto');
  try{
    const png=await letterheadToPng(form.elements.letterheadFile?.files?.[0]);
    const next={...S.company,letterheadMode:LETTERHEAD_MODES.includes(mode)?mode:'auto'};
    if(png)next.letterhead=png;
    if(next.letterheadMode==='upload'&&!next.letterhead)throw Error('Upload a letterhead image first');
    S.company=next;save();render();toast('Letterhead saved');
    setTimeout(()=>document.getElementById('letterhead-settings')?.scrollIntoView({block:'start'}),50);
  }catch(err){toast(err.message,true);}
  return false;
}
function removeLetterhead(){
  if(!letterheadAdmin())return toast('Company settings are read-only.',true);
  if(!confirm(ERPText.text('Remove the uploaded letterhead image?')))return;
  const next={...S.company};delete next.letterhead;if(next.letterheadMode==='upload')next.letterheadMode='auto';
  S.company=next;save();render();toast('Letterhead image removed');
}
/* Draw the profile letterhead once the app is idle, so the first print does not wait for it. */
if(typeof window!=='undefined'&&typeof window.addEventListener==='function'&&typeof document!=='undefined'){
  const warm=()=>{try{if(typeof S!=='undefined'&&S&&S.company)letterheadUrl();}catch{}};
  window.addEventListener('load',()=>setTimeout(()=>(window.requestIdleCallback||setTimeout)(warm),300));
}
