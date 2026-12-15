/* The customer directory is the source for order selection and PDF matching. */
function wfCustomerQuotations(customerId,currentId=''){
  if(!customerId)return [];
  return (S.quotations||[]).filter(q=>q.customerId===customerId&&
    (q.id===currentId||['approved','accepted','sent'].includes(docStatus(q))));
}
function wfCustomerQuotationOptions(customerId,currentId=''){
  const placeholder=customerId?'None':'Select a customer first';
  return '<option value="">'+esc(ERPText.text(placeholder))+'</option>'+
    wfOptions(wfCustomerQuotations(customerId,currentId),currentId,q=>q.no);
}
function wfRefreshCustomerQuotes(form){
  const quotes=form.elements.quotationId;
  if(!quotes)return;
  const selected=quotes.value;
  quotes.innerHTML=wfCustomerQuotationOptions(form.elements.customerId.value,selected);
  quotes.disabled=!form.elements.customerId.value;
  quotes.dataset.selected=quotes.value;
  if(selected&&!quotes.value)toast('The previous quotation was unlinked. Review the lines and rates for this customer.');
}
function wfSetOrderCustomer(form,id){
  const field=form.elements.customerId;
  if(![...field.options].some(option=>option.value===id&&!option.disabled&&!option.parentElement?.disabled))return false;
  field.value=id;
  wfRefreshCustomerQuotes(form);
  return true;
}
function wfQuoteFill(select){
  const form=select.form;
  const q=wfCustomerQuotations(form.elements.customerId.value,select.dataset.selected).find(item=>item.id===select.value);
  if(!q){select.value='';select.dataset.selected='';return;}
  const lines=form.querySelector('#wfLines');
  if([...lines.querySelectorAll('[name=desc]')].some(input=>input.value.trim())&&
    !confirm(ERPText.text('Replace the current lines with lines from this quotation?'))){
    select.value=select.dataset.selected||'';
    return;
  }
  select.dataset.selected=q.id;
  form.elements.kind.value=q.kind==='MT'?'materials':'service';
  form.elements.payTerms.value=q.payTerms||'';
  refreshCommercialPayment(form);
  lines.innerHTML=wfQuotationLines(q).map(line=>wfRow(line,'cpo')).join('');
}
function wfOrderCustomerCount(){
  const list=partyList('cust');
  return ERPText.phrase('{0} active of {1} registered customers',list.filter(p=>p.active!==false).length,list.length);
}
function wfAddOrderCustomer(orderForm){
  if(!erpModuleWrite('sales')||!orderForm?.isConnected)return;
  const dialog=document.createElement('dialog');
  dialog.className='directory-import-dialog';
  dialog.setAttribute('aria-label',ERPText.text('Add customer'));
  dialog.innerHTML=partyForm('cust',{},'Add customer');
  const form=dialog.querySelector('form');
  form.querySelector('button[type=button]').onclick=()=>dialog.close();
  const message=document.createElement('p');
  message.setAttribute('role','alert');
  form.append(message);
  form.onsubmit=event=>{
    event.preventDefault();
    try{
      if(!orderForm.isConnected)throw Error('The order form is closed.');
      const record=savePartyRecord('cust',Object.fromEntries(new FormData(form)));
      save();
      orderForm.elements.customerId.innerHTML=wfOrderPartyOptions('cust',record.id,true);
      orderForm.querySelector('[data-cpo-count]').textContent=wfOrderCustomerCount();
      wfSetOrderCustomer(orderForm,record.id);
      dialog.close();
      toast('Contact added');
    }catch(error){message.textContent=ERPText.text(error.message);}
  };
  document.body.append(dialog);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.showModal();
}
function wfOrderPartyOptions(kind,selected,showInactive=false){
  return '<option value="">'+esc(ERPText.text('Select...'))+'</option>'+partySelectOptions(kind,selected,showInactive);
}
function wfOrderPartyField(record,isPO,isCPO){
  const kind=isPO?'sup':'cust',name=isPO?'supplierId':'customerId';
  const selector='<label>'+esc(ERPText.text(isPO?'Supplier':'Customer'))+
    '<select name="'+name+'" data-party-lookup required '+(isCPO?'onchange="wfRefreshCustomerQuotes(this.form)"':'')+'>'+
    wfOrderPartyOptions(kind,record[name],isCPO)+'</select></label>';
  if(!isCPO)return selector;
  return '<div class="cpo-party-field">'+selector+'<div class="inline cpo-party-tools"><small class="muted" aria-live="polite" data-cpo-count>'+
    esc(wfOrderCustomerCount())+'</small><button type="button" class="ghost" onclick="wfAddOrderCustomer(this.form)">'+
    esc(ERPText.text('Add customer'))+'</button></div></div>';
}

