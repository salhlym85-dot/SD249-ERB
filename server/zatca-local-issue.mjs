// In-process Node fiscal generation for isolated development validation.
// This is NOT a live ERP issue endpoint or official sandbox submission.
// The caller supplies a server-authorized, immutable ERP snapshot; no HTTP
// endpoint may accept the snapshot, validation proof or counter from a browser.
import {randomUUID} from 'node:crypto';
import ubl from './zatca-ubl.js';
import {invoiceHash} from './zatca-hash-node.mjs';
import {makeValidator} from './zatca-xsd-node.mjs';
export function localIssuer(store,verifiedSchemaDir){
 const validate=makeValidator(verifiedSchemaDir);
 return async function issue(input,actor){
  if(!['sandbox','simulation'].includes(input.environment))throw Error('Production issuance is disabled');
  // Retry only an optimistic chain conflict. Never retry a duplicate
  // business document or replace a fiscal document for a transport failure.
  const snapshot=structuredClone(input.snapshot);
  for(let tries=0;tries<1000;tries++){
   const {icv,pih}=store.sequence(input.environment,input.egsId),issuedAt=new Date().toISOString(),local=new Date(Date.parse(issuedAt)+3*3600e3).toISOString();
   const identity={uuid:randomUUID(),icv:icv+1,pih,issueDate:local.slice(0,10),issueTime:local.slice(11,19)};
   const {xml,calculation}=ubl.generate(snapshot,identity);
   const check=validate(xml),hash=invoiceHash(xml);
   const envelope={environment:input.environment,egsId:input.egsId,businessId:input.businessId,businessNumber:snapshot.businessNumber,documentType:snapshot.documentType,expectedCounter:icv,pih,uuid:identity.uuid,issuedAt,issueDate:identity.issueDate,issueTime:identity.issueTime,invoiceHash:hash,xml,snapshot:{...snapshot,calculation},originalId:input.originalId,replacesId:input.replacesId,validations:[{validator:'local-party-finance-ubl',status:'PASS'},check]};
   try{return store.commitGenerated(envelope,actor,input.linkedReservation??null);}catch(e){if(e.code!==409||!/sequence advanced/.test(e.message))throw e;}
   await new Promise(resolve=>setImmediate(resolve));
  }
  throw Error('Fiscal sequence busy; retry the unchanged draft');
 };
}
