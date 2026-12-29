'use strict';
// Shared local-only advance candidate builder for Node and workerd, using
// the established 388 builder for common UBL structure. This does not
// enable 386 in the production issue store or assert official compliance.
const {DOMParser,XMLSerializer}=require('@xmldom/xmldom');
const {NS,generate}=require('./zatca-ubl');
const {decimal,rounded}=require('./zatca-money');
function generateAdvance(input,identity){
 if(process.env.NODE_ENV!=='test'||input?.documentType!=='386'||Object.values(input.flags||{}).some(Boolean)||input.financial?.prepayments?.length)throw Error('Isolated ordinary advance XML candidate only');
 // BR-KSA-15 applies KSA-5 to ordinary 388. A deferred supply is not
 // evidence of delivery. Use a transient builder date and remove the node.
 const hasDelivery=!!input.supplyDate;if(!hasDelivery&&input.supplyEndDate)throw Error('Advance actual supply end date requires actual supply date');
 const result=generate({...input,documentType:'388',supplyDate:input.supplyDate||identity.issueDate},identity);
 if(result.calculation.rounding!=='0.00'||rounded(decimal(result.calculation.total,'advance total',2))<=0n)throw Error('Advance rounding and nonpositive advances unsupported');
 const d=new DOMParser({onError:(level,msg)=>{throw Error(level+': '+msg);}}).parseFromString(result.xml,'application/xml'),root=d.documentElement;
 const one=(ns,n)=>{const a=Array.from(root.childNodes).filter(x=>x.nodeType===1&&x.namespaceURI===NS[ns]&&x.localName===n);if(a.length!==1)throw Error('Expected exactly one '+n);return a[0];};
 one('cbc','InvoiceTypeCode').textContent='386';if(!hasDelivery)root.removeChild(one('cac','Delivery'));
 return {xml:new XMLSerializer().serializeToString(d),calculation:result.calculation};
}
module.exports={generateAdvance};
