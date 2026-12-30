'use strict';
const {Buffer}=require('node:buffer');
// Ordered fields and a dedicated domain prevent cross-purpose/route replay.
function receiptMessage(month,keyFingerprint,b){
 return Buffer.from(JSON.stringify(['SUMOU-MONTHLY-DELIVERY-RECEIPT-V2',month,keyFingerprint,b.manifestHash,b.receiptHash,b.parts,b.pins,b.rows,b.status,b.nonce||'']),'utf8');
}
module.exports={receiptMessage};
