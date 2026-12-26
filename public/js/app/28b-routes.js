/* ---------- routes: screen name → view function (loaded after every screen module) ---------- */
const VIEWS={sdash:vSDash,dnote:vDN,payreq:vPR,vouch:vVouch,invstk:vStockOnHand,invdoc:vStockDocs,invrcv:vReceiveBills,invlot:vLots,invled:vStockLedger,invwh:vWarehouses,financeops:vFinanceOps,payin:()=>vPay('in'),payout:()=>vPay('out'),tbw:vTB,pl:vIS,bsh:vBS,arg:vAR,apg:vAP,vatr:vVAT,utl:vUTL,jrn:vJRN,vrev:vReview,fup:vFollowUps,hrdash:vHRDash,sts:vSTS,sper:vSalesPersons,dash:vDash,calendar:vCalendar,qt:vQT,cpo:vCPO,so:vSO,toinv:vToInv,inv:vInv,emp:vEmp,sal:vSalary,leave:vLeave,edocs:vEmpDocs,hrrep:vHRReports,payroll:vPayroll,po:vPO,bill:vBill,items:vItems,fleet:vFleet,contracts:vContracts,logs:vLogs,hbill:vBilling,mods:vModules,je:vJE,fa:vFA,parties:vParties,stm:vStm,rep:vRep,coa:vCOA2,imp:vImp,set:vSet};
VIEWS.fincompare=vFinCompare; VIEWS.rfq=vRFQ; VIEWS.grn=vGRN; VIEWS.sctl=vSalesCtl; VIEWS.cashforecast=finCashForecast; VIEWS.crm=vCRM;
const _safeTagVFinanceOps=vFinanceOps; vFinanceOps=function(){return _safeTagVFinanceOps()+finReviewPanel();};
const _safeTagVFA=vFA; vFA=function(){return _safeTagVFA()+finAssetControl();};
VIEWS.financeops=vFinanceOps; VIEWS.fa=vFA;
