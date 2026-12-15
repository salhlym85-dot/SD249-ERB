/* Company approval images and print dimensions. */
const approvalImageTypes=['signature','stamp'];
const approvalSizes={signature:28,stamp:18};
const approvalEditors=new WeakMap();
const approvalAdmin=()=>window.ERPCloud?.active&&ERPCloud.state.user?.role==='admin'&&!ERPCloud.state.locked;
function approvalSize(art,key){
  const mm=art?.[key+'Mm'];
  return Number.isInteger(mm)&&mm>=10&&mm<=40?mm:approvalSizes[key];
}
function approvalImage(art,key,alt){
  const src=art?.[key];
  if(!src)return '';
  const mm=approvalSize(art,key);
  return '<img src="'+esc(src)+'" alt="'+esc(alt)+'" style="width:'+mm+'mm;height:'+mm+'mm;max-width:100%;object-fit:contain">';
}
function companyApprovalSettingsCard(){
  if(!approvalAdmin())return '';
  return `<details id="company-approval-settings" class="card approval-settings" ontoggle="openCompanyApproval(this)">
    <summary><strong>Company stamp &amp; signature</strong></summary>
    <p class="muted">Set the images and sizes used when printing approved purchase documents and supplier timesheets.</p>
    <div data-approval-panel></div>
  </details>`;
}
async function fetchCompanyApproval(route){
  const r=await fetch('api/'+route,{cache:'no-store'});
  const payload=await r.json();
  if(!r.ok)throw Error(payload.error||'Could not load approval artwork.');
  return payload;
}
async function openCompanyApproval(details){
  if(!details.open||details.dataset.initialized||!approvalAdmin())return;
  const panel=details.querySelector('[data-approval-panel]');
  details.dataset.initialized='loading';
  panel.textContent='Loading company artwork…';
  try{
    const {defaults}=await fetchCompanyApproval('company-approval');
    if(!details.isConnected)return;
    panel.innerHTML=`<form onsubmit="return saveCompanyApproval(event)">
      <div class="approval-layout">
        <div class="approval-controls">${approvalImageTypes.map(key=>{
          const label=key==='signature'?'Authorized signature':'Company stamp';
          return `<fieldset data-approval-key="${key}"><legend>${label}</legend>
            <label>${ERPText.markupLabel("Upload")} ${label.toLowerCase()}<input type="file" accept="image/png,image/jpeg" name="${key}" onchange="changeApprovalFile(this)"></label>
            <div class="approval-size">
              <label>${ERPText.markupLabel("Print size")} <input type="range" name="${key}Range" min="10" max="40" step="1" oninput="changeApprovalSize(this,true)"></label>
              <label>${ERPText.markupLabel("mm")}<input type="number" name="${key}Mm" min="10" max="40" step="1" required oninput="changeApprovalSize(this,false)"></label>
            </div>
            <div class="approval-actions">
              <button class="ghost" type="button" onclick="changeApprovalDefault(this)">${ERPText.markupLabel("Use default image")}</button>
              <button class="ghost" type="button" onclick="changeApprovalDefault(this,true)">${ERPText.markupLabel("Omit from print")}</button>
            </div>
            <p class="muted" data-approval-source></p>
          </fieldset>`;
        }).join('')}</div>
        <div class="approval-preview">
          <h3>${ERPText.markupLabel("Live print preview")}</h3>
          <div class="approval-paper">
            <div class="approval-paper-title">Authorization</div>
            <div class="approval-paper-art" data-approval-preview></div>
          </div>
        </div>
      </div>
      <div class="actions"><button type="submit">${ERPText.markupLabel("Save stamp &amp; signature")}</button>
        <span role="status" data-approval-message></span></div>
    </form>`;
    const form=panel.querySelector('form');
    approvalEditors.set(form,{defaults,draft:{...(S.companyApprovalArtwork||{})}});
    refreshApprovalPreview(form);
    details.dataset.initialized='ready';
  }catch(err){
    panel.textContent=ERPText.text(err.message);
    delete details.dataset.initialized;
  }
}
function refreshApprovalPreview(form){
  const {defaults,draft}=approvalEditors.get(form);
  const current={...defaults,...draft};
  for(const key of approvalImageTypes){
    const mm=approvalSize(current,key);
    form.elements[key+'Range'].value=mm;
    form.elements[key+'Mm'].value=mm;
    form.querySelector('[data-approval-key="'+key+'"] [data-approval-source]').textContent=
      ERPText.text(draft[key]===null?'Omitted from print':draft[key]?'Uploaded image':'Default image');
  }
  const html=approvalImage(current,'signature','Authorized signature')+approvalImage(current,'stamp','Company stamp');
  form.querySelector('[data-approval-preview]').innerHTML=html||'<span class="muted">Both images are omitted.</span>';
}
function changeApprovalSize(input,range){
  const form=input.form,key=input.closest('fieldset').dataset.approvalKey,mm=Number(input.value);
  if(!range&&!input.validity.valid)return;
  approvalEditors.get(form).draft[key+'Mm']=mm;
  refreshApprovalPreview(form);
  form.querySelector('[data-approval-message]').textContent=ERPText.text("Unsaved changes");
}
function changeApprovalDefault(button,omit=false){
  const form=button.form,key=button.closest('fieldset').dataset.approvalKey,draft=approvalEditors.get(form).draft;
  if(omit)draft[key]=null;else delete draft[key];
  form.elements[key].value='';
  refreshApprovalPreview(form);
  form.querySelector('[data-approval-message]').textContent=ERPText.text("Unsaved changes");
}
async function approvalReadFile(file){
  if(file.size>5*1024*1024)throw Error('Choose a PNG or JPEG up to 5 MiB.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const png=[137,80,78,71,13,10,26,10].every((value,i)=>bytes[i]===value);
  const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
  if(!png&&!jpeg)throw Error('Choose a valid PNG or JPEG image.');
  const bitmap=await createImageBitmap(file);
  try{
    if(bitmap.width>4096||bitmap.height>4096)throw Error('Maximum image dimensions are 4096 × 4096 pixels.');
    if(png&&file.size<=512000){
      let data='';
      for(let i=0;i<bytes.length;i+=8192)data+=String.fromCharCode(...bytes.subarray(i,i+8192));
      return 'data:image/png;base64,'+btoa(data);
    }
    const canvas=document.createElement('canvas'), context=canvas.getContext('2d');
    for(const size of [1200,900,650,450]){
      const scale=Math.min(1,size/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));
      canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      context.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const image=canvas.toDataURL('image/png');
      if(image.length<=682690)return image;
    }
    throw Error('The image is too large. Choose a smaller file.');
  }finally{bitmap.close();}
}
async function changeApprovalFile(input){
  const file=input.files?.[0],form=input.form;
  if(!file)return;
  const message=form.querySelector('[data-approval-message]'),button=form.querySelector('[type=submit]');
  input.closest('fieldset').disabled=true;button.disabled=true;
  try{
    approvalEditors.get(form).draft[input.name]=await approvalReadFile(file);
    refreshApprovalPreview(form);
    message.textContent=ERPText.text("Unsaved changes");
  }catch(err){message.textContent=ERPText.text(err.message);}
  finally{
    input.value='';
    input.closest('fieldset').disabled=false;
    button.disabled=!!form.querySelector('fieldset[disabled]');
  }
}
async function saveCompanyApproval(e){
  e.preventDefault();
  if(!approvalAdmin())return;
  const form=e.target,draft=approvalEditors.get(form)?.draft;
  if(!draft)return;
  const controls=[...form.querySelectorAll('fieldset,[type=submit]')];
  const status=form.querySelector('[data-approval-message]');
  controls.forEach(c=>{c.disabled=true;});
  status.textContent='Saving…';
  try{
    const desired={...draft};
    atomicRun(()=>{S.companyApprovalArtwork=desired;});
    const st=ERPCloud.state, deadline=Date.now()+15000;
    while((st.pending||st.sending)&&!st.conflict&&!st.offline&&!st.locked&&Date.now()<deadline){
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    if(st.conflict||st.locked)throw Error('Changes could not be saved. Reload to get the latest company data.');
    if(st.pending||st.sending||st.offline||JSON.stringify(st.remote?.companyApprovalArtwork)!==JSON.stringify(desired)){
      throw Error('Save has not been confirmed by the server.');
    }
    status.textContent=ERPText.text("Saved to company settings.");
  }catch(err){status.textContent=ERPText.text(err.message);}
  finally{controls.forEach(c=>{c.disabled=false;});}
}
