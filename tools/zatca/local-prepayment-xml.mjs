// Node-only provider adapter for the shared isolated prepayment engine.
import Shared from '../../server/zatca-prepayment-candidate.js';
import {makeValidator} from '../../server/zatca-xsd-node.mjs';
import {invoiceHash} from '../../server/zatca-hash-node.mjs';
export function createPrepaymentCandidate({isolatedTest,environment,schemaDir}={}){
 if(process.env.NODE_ENV!=='test'||isolatedTest!==true||!['sandbox','simulation'].includes(environment))throw Object.assign(Error('Offline synthetic test only'),{rule:'LOCAL_PREPAYMENT_CANDIDATE'});
 return Shared.createPrepaymentCandidate({isolatedTest,environment,validate:makeValidator(schemaDir),invoiceHash});
}
