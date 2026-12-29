// Read-only, network-only diagnostic. No invoices, OTP, CSID or keys are read or sent.
// Endpoints are the exact onboarding locations documented by ZATCA (developer manual
// and supplied Sandbox Swagger). Never interpret an HTTP response as compliance.
import https from 'node:https';
import {pathToFileURL} from 'node:url';

export const TARGETS=Object.freeze({
  'developer-sandbox':'https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal/compliance',
  'developer-portal':'https://sandbox.zatca.gov.sa/',
  'official-sdk-page':'https://www.zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/ComplianceEnablementToolbox/Pages/DownloadSDK.aspx'
});
export function classifyHttp(status){
  if(!Number.isInteger(status)||status<100||status>599)return 'NO_HTTP_RESPONSE';
  if(status>=500)return 'SERVER_OR_NETWORK_GATEWAY_ERROR';
  if(status>=300&&status<400)return 'REDIRECT_NOT_FOLLOWED';
  if(status===401||status===403||status===405||status===400||status===404)return 'HTTP_RESPONSE_ONLY';
  if(status===429)return 'RATE_LIMITED';
  return 'HTTP_RESPONSE_ONLY';
}
export function probe(target,{request=https.request,timeoutMs=12000}={}){
  if(!Object.hasOwn(TARGETS,target))throw Error('Unknown fixed diagnostic target');
  if(!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>30000)throw Error('Invalid bounded timeout');
  return new Promise(resolve=>{
    let done=false,timer;
    const finish=(fields)=>{if(done)return;done=true;clearTimeout(timer);resolve(Object.freeze({target,method:'HEAD',...fields,officialComplianceVerified:false}));};
    let req;
    try{
      // Standard node:https validates TLS against the operating system/Node CA
      // store; never disable TLS verification or follow a redirect.
      req=request(new URL(TARGETS[target]),{method:'HEAD',rejectUnauthorized:true,headers:{Accept:'*/*','User-Agent':'Sumou-ERP-connectivity-check/1.0'}},res=>{
        const status=res.statusCode;
        res.resume();
        finish({status,classification:classifyHttp(status)});
      });
      req.once('error',err=>finish({status:null,classification:'TRANSPORT_ERROR',errorCode:typeof err?.code==='string'&&/^[A-Z0-9_]+$/.test(err.code)?err.code:'NETWORK_ERROR'}));
      timer=setTimeout(()=>{finish({status:null,classification:'TIMEOUT'});req.destroy();},timeoutMs);
      req.end();
    }catch{finish({status:null,classification:'TRANSPORT_ERROR',errorCode:'NETWORK_ERROR'});}
  });
}
async function main(){
 const results=await Promise.all(Object.keys(TARGETS).map(x=>probe(x)));
 console.log(JSON.stringify({checkedAt:new Date().toISOString(),purpose:'READ_ONLY_CONNECTIVITY_ONLY',results,officialComplianceVerified:false},null,2));
 // Non-reachable is a diagnostic result, not a success or failure of the ERP.
 // Report the actual classification; no synthetic response or certificate claims.
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{console.error('Diagnostic could not execute');process.exitCode=1;});
