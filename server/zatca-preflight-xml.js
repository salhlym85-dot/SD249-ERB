'use strict';
// A validation sample derived exclusively from a saved ERP draft.
// The transient diagnostic XML is never issued, stored, printed, shared,
// transmitted, or used to consume the fiscal UUID/ICV/PIH sequence.
const {randomUUID}=require('node:crypto');
const {INITIAL_PIH}=require('./zatca-store');
async function validate(prepared,provider){
 const {output,snapshot}=prepared;
 if(!snapshot||!provider)return output;
 try{
  const now=new Date(Date.now()+10800000).toISOString();
  const identity={uuid:randomUUID(),icv:1,pih:INITIAL_PIH,issueDate:now.slice(0,10),issueTime:now.slice(11,19)};
  const {xml}=require('./zatca-ubl').generate(snapshot,identity);
  const verified=await provider(xml);
  if(verified?.xsd!=='PASS'||verified?.hash!=='PASS')throw Error('No verified structural result');
  output.structuralValidation='PASS';output.canonicalization='PASS';
 }catch(_){
  output.status='LOCAL_VALIDATION_FAILED';
  output.structuralValidation='FAIL';output.canonicalization='NOT_VERIFIED';
  output.errors.push({field:'xml',rule:'LOCAL_XML_VALIDATION',en:'The local UBL structure or canonicalization check failed. No document was issued.',ar:'فشل التحقق المحلي من بنية UBL أو البصمة. لم تصدر أي فاتورة.'});
 }
 return output;
}
module.exports={validate};
