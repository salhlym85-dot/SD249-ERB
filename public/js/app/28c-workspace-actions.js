/* Legacy screens mix navigation, read filters and business writes. Keep the
   write controls aligned with the destination grants used by the server. */
const workspaceWriteHandlers={
  accounting:'linkPaymentDocs unlinkPayment addJrn jrnEdit delJrn newJournalEntry saveAcc saveAccEdit deleteAccount foCreateRecon foPrepareClose foSaveAccountReview foCreateCenter foTagLine foCreateBudget foCreateRecurring foSavePartyRecon finSaveCashAssumptions saveAsset doDep foImportPartyStatement foImportStatementCsv',
  sales:'saveLead editLead deleteLead leadToQuote leadToCustomer setLeadStage setLeadFollowUp addLeadActivity deleteLeadActivity dnNew dnEdit dnDelete wfEditCTS wfSaveCTS wfTimesheetOpen',
  purchase:'g1SaveGrn g1DeleteGrn savePOCond savePOEdits resetPOEdits prSave',
  inventory:'setDefaultWh toggleWh stkAddRow stkCamScan addWarehouse saveInvSettings stkSubmit stkReceiveFromBill',
  rental:'saveUnit editFleetUnit toggleFleetUnit serviceDone saveContract saveContractUnit saveLog editLog deleteLog',
  hr:'cancelSalaryRevision saveSalaryRevision saveLeaveVisa visaOpen setLeaveNow saveHr43Attendance saveHr43Loan saveHr43GosiRule saveHr43Eos saveHr43Expense generateSalarySlips saveHRSettings',
  calendar:'calNew calSetCfg calSave calDelete',
  settings:'saveCompany saveLock saveTaxRate g1SaveCfg',
};
const workspaceHandlerModule=Object.fromEntries(Object.entries(workspaceWriteHandlers).flatMap(([key,names])=>names.split(' ').map(name=>[name,key])));
function workspaceControlWritable(control){
  const source=control.getAttribute('onsubmit')||control.getAttribute('onclick')||control.getAttribute('onchange')||'';
  const call=source.match(/^\s*(?:return\s+)?([A-Za-z_$][\w$]*)\s*\(\s*(?:['"]([^'"]+)['"])?/);
  const name=call?.[1],arg=call?.[2];
  const actor=ERPCloud.state.user;
  if(name==='toggleNew')return ERPAccess.viewWritable(actor,view);
  if(name==='quickNew')return ERPAccess.viewWritable(actor,arg);
  if(name==='togglePay')return erpModuleWrite(arg==='in'?'sales':'purchase')&&erpModuleWrite('accounting');
  if(name==='importFromPage')return actor.role==='admin';
  if(name==='g1AddCustPrice'||name==='g1AddMaster')return erpModuleWrite('sales');
  if(['saveQTSettings','saveQTContact','removeQTContact'].includes(name))return erpModuleWrite('sales')&&erpModuleWrite('settings');
  if(name==='approveOne'||name==='approveAllVisible')return erpModuleAction('rental','approve');
  if(name==='stkSubmit')return erpModuleAction('inventory','post');
  if(control.closest('#app')&&/^ui\.(?:newOpen\.rfq|pr)\s*=/.test(source))return erpModuleWrite('purchase');
  return !workspaceHandlerModule[name]||erpModuleWrite(workspaceHandlerModule[name]);
}
function applyWorkspaceActionPermissions(root){
  if(!window.ERPCloud?.active||!ERPCloud.state.user)return;
  for(const form of root.querySelectorAll('form[onsubmit]')){
    if(workspaceControlWritable(form))continue;
    for(const field of form.elements){
      if(field.matches('button[type=submit],button:not([type]),input[type=submit]'))field.hidden=true;
      field.disabled=true;
    }
  }
  for(const control of root.querySelectorAll('button[onclick],input[onchange],select[onchange]')){
    if(workspaceControlWritable(control))continue;
    control.disabled=true;
    if(control.tagName==='BUTTON')control.hidden=true;
  }
}
