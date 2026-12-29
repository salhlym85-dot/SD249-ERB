"""Offline-only Simulation clearance classifier and immutable fixture journal.
Actual authority dispatch is deliberately unavailable pending independently
verified Simulation CA provenance, revocation and actual signature profile.
"""
import base64,json,re
from simulation_pcsid_trust import PcsidTrustJournal
from simulation_compliance_probe import SHA,Observation
from simulation_pcsid_journal import _valid_digest
from simulation_standard_journal import Request,_canon,_archive_private,_suite
from simulation_operator_cli import require,_read_private,OperatorError
from simulation_operator_journal import _b64,_ascii
from simulation_host_preflight import unique_object
from simulation_csr_candidate import validated_profile,_business_profile
from simulation_dispatch_anchor import AnchorError
PATH='/e-invoicing/simulation/invoices/clearance/single'
DEACTIVATED='Clearance is deactiviated. Please use the /invoices/reporting/single endpoint instead.'
LIMIT=4*1024*1024
FLAGS={'productionEnabled':False,'officialClearanceVerified':False,'authoritySignatureVerified':False,'independentIssuerTrustVerified':False,'customerDeliveryEnabled':False,'accountingPosted':False,'reportingFallbackEnabled':False,'permitsFinalization':False}
def authority_activation_gate():
    raise OperatorError('SIMULATION_CLEARANCE_AUTHORITY_TRUST_AND_SIGNATURE_PROFILE_UNVERIFIED')
def _slot(scope):return SHA(('SIMULATION-CLEARANCE-FIXTURE-v1:'+scope.egs).encode('ascii'))
def _document(candidate,prior):
    require(type(candidate) is dict and set(candidate)=={'environment','purpose','schema','document'} and candidate['environment']=='simulation' and candidate['purpose']=='ISOLATED_STANDARD_CLEARANCE_TEST_ONLY' and candidate['schema']=='OASIS-UBL-2.1-XSD-PASS','EXACT_ISOLATED_CLEARANCE_DOCUMENT_REQUIRED')
    d=candidate['document'];previous=_suite(prior)
    fields={'documentType','uuid','icv','pih','invoiceHash','xmlSha256','invoice','businessNumber','issueDate','issueTime','net','vat','total'}
    require(type(d) is dict and set(d)==fields and d['documentType']=='388' and type(d['icv']) is int and d['icv']==4 and d['pih']==previous[-1]['invoiceHash'] and d['uuid'] not in {v['uuid'] for v in previous}
        and type(d['uuid']) is str and re.fullmatch(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}',d['uuid']) and d['businessNumber']=='SIMULATION-ONLY-CLEARANCE-'+d['uuid']
        and (d['net'],d['vat'],d['total'])==('1000.00','150.00','1150.00') and len(_b64(d['invoiceHash'],32))==32 and SHA(_b64(d['invoice'],250000))==d['xmlSha256'],'EXACT_STANDARD_CLEARANCE_CHAIN_AND_AMOUNTS_REQUIRED')
    return d
def _wire(doc,body):
    require(_ascii(body.get('binarySecurityToken'),12000) and re.fullmatch(r'[A-Za-z0-9+/=]+',body['binarySecurityToken']) and _ascii(body.get('secret'),2000),'EXACT_SCOPED_PCSID_REQUIRED')
    auth=base64.b64encode((body['binarySecurityToken']+':'+body['secret']).encode('ascii')).decode('ascii')
    return Request(PATH,{'Content-Type':'application/json','Accept':'application/json','Accept-Version':'V2','Accept-Language':'en','Authorization':'Basic '+auth,'Clearance-Status':'1','Connection':'close','Accept-Encoding':'identity'},_canon({key:doc[key] for key in ('invoiceHash','uuid','invoice')}))
def classify(obs):
    """Only status, warning counts and exact XML bytes; no approval/retry."""
    status=obs.status if isinstance(obs,Observation) and type(obs.status) is int and 100<=obs.status<=599 else None
    out={'httpStatus':status,'classification':'SIMULATION_CLEARANCE_UNKNOWN_HOLD','warnings':None,'errors':None,**FLAGS}
    if not isinstance(obs,Observation) or not obs.json_media or type(obs.raw) is not bytes or not 0<len(obs.raw)<=LIMIT:return out,None
    try:body=json.loads(obs.raw.decode('utf-8','strict'),object_pairs_hook=unique_object)
    except Exception:return out,None
    if status==303:
        if body=={'message':DEACTIVATED}:out['classification']='SIMULATION_CLEARANCE_DOCUMENTED_DISABLEMENT_HOLD'
        return out,None
    if status not in (200,202,208,400) or type(body) is not dict or set(body)!={'validationResults','clearanceStatus','clearedInvoice'}:return out,None
    v=body['validationResults']
    if type(v) is not dict or set(v)!={'status','infoMessages','warningMessages','errorMessages'}:return out,None
    for k,t,s in [('infoMessages','INFO','PASS'),('warningMessages','WARNING','WARNING'),('errorMessages','ERROR','ERROR')]:
        if type(v[k]) is not list or len(v[k])>1000:return out,None
        for m in v[k]:
            if type(m) is not dict or set(m)!={'code','message','category','type','status'} or m['type']!=t or m['status']!=s or not all(type(m[n]) is str and 0<len(m[n])<=limit for n,limit in [('code',200),('message',4000),('category',200)]):return out,None
    warn,err=len(v['warningMessages']),len(v['errorMessages']);out.update(warnings=warn,errors=err)
    if status==400 and v['status']=='ERROR' and body['clearanceStatus']=='NOT_CLEARED' and body['clearedInvoice'] is None and err and not warn:return {**out,'classification':'SIMULATION_CLEARANCE_REJECTION_CANDIDATE_HOLD'},None
    if body['clearanceStatus']!='CLEARED' or err:return out,None
    if status in (200,208) and (v['status']!='PASS' or warn) or status==202 and (v['status']!='WARNING' or not warn) or status not in (200,202,208):return out,None
    try:xml=_b64(body['clearedInvoice'],2000000)
    except Exception:return out,None
    return {**out,'classification':{200:'SIMULATION_CLEARANCE_RESPONSE_CANDIDATE_HOLD',202:'SIMULATION_CLEARANCE_WARNING_CANDIDATE_HOLD',208:'SIMULATION_CLEARANCE_DUPLICATE_RESPONSE_HOLD'}[status]},xml

class _ClearanceJournal(PcsidTrustJournal):
    """Shared immutable quarantine persistence, with separate fixture/native namespaces."""
    namespace=None
    def __init__(self,directory,*,anchor):
        require(self.namespace in ('fixture','native'),'EXACT_CLEARANCE_JOURNAL_NAMESPACE_REQUIRED')
        super().__init__(directory,anchor=anchor)
        with self._db() as db:
            db.executescript(f"""
CREATE TABLE IF NOT EXISTS clearance_{self.namespace}_intent(request_id TEXT PRIMARY KEY REFERENCES pcsid_observation(request_id),document_uuid TEXT NOT NULL UNIQUE,document_sha TEXT NOT NULL,binding_sha TEXT NOT NULL,trust_sha TEXT NOT NULL,backup_sha TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS clearance_{self.namespace}_dispatch(request_id TEXT PRIMARY KEY REFERENCES clearance_{self.namespace}_intent(request_id),document_uuid TEXT NOT NULL UNIQUE,commitment_sha TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS clearance_{self.namespace}_observation(request_id TEXT PRIMARY KEY REFERENCES clearance_{self.namespace}_dispatch(request_id),http_status INTEGER,response_sha TEXT,xml_sha TEXT,qr_sha TEXT,result_json TEXT NOT NULL,result_sha TEXT NOT NULL);
""")
            for table in (f'clearance_{self.namespace}_intent',f'clearance_{self.namespace}_dispatch',f'clearance_{self.namespace}_observation'):
                for op in ('UPDATE','DELETE'):db.execute(f"CREATE TRIGGER IF NOT EXISTS {table}_{op} BEFORE {op} ON {table} BEGIN SELECT RAISE(ABORT,'immutable clearance fixture journal'); END")
                condition='request_id=NEW.request_id'+(' OR document_uuid=NEW.document_uuid' if table!=f'clearance_{self.namespace}_observation' else '')
                db.execute(f"CREATE TRIGGER IF NOT EXISTS {table}_replace BEFORE INSERT ON {table} WHEN EXISTS(SELECT 1 FROM {table} WHERE {condition}) BEGIN SELECT RAISE(ABORT,'immutable clearance fixture journal'); END")
    def _issue(self,provider,scope,request,profile,expected_checks,verify_prior,expected_pcsid,post_compliance_backup_sha,candidate,verify_document,chain_verifier,backup_verifier,confirm,fixture,associate,*,isolated_test=False):
        require((self.namespace=='fixture')==isolated_test,'CLEARANCE_JOURNAL_SCOPE_MISMATCH')
        if isolated_test:validated_profile(scope,profile,isolated_test=True)
        else:
            _business_profile(scope,profile)
            require(self.anchor.independent_filesystem and not self.anchor.isolated_test,'NATIVE_INDEPENDENT_ANCHOR_REQUIRED')
        require(all(callable(x) for x in (fixture,confirm,chain_verifier,backup_verifier,verify_document,associate)),'EXPLICIT_SYNTHETIC_CLEARANCE_FIXTURE_REQUIRED')
        binding,leaf=self.exact_pcsid(provider,scope,request,profile,expected_checks,verify_prior,expected_pcsid,post_compliance_backup_sha)
        trust=chain_verifier(leaf)
        if isolated_test:
            require(type(trust) is dict and trust.get('certificatePathVerified') is True and trust.get('signedCrlsVerified') is True and trust.get('leafSha256')==expected_pcsid['certificateSha256'] and trust.get('officialAuthoritySourceVerified') is False and trust.get('permitsClearance') is False,'SYNTHETIC_CHAIN_PROOF_REQUIRED')
        else:
            require(type(trust) is dict and trust.get('credentialUse')=='SIMULATION_BASIC_AUTH_ONLY' and trust.get('leafSha256')==expected_pcsid['certificateSha256'] and trust.get('officialAuthoritySourceVerified') is False and trust.get('permitsClearance') is False and trust.get('portalStatus')=='ACTIVE','EXACT_ACTIVE_SIMULATION_AUTH_CREDENTIAL_REQUIRED')
        backup=backup_verifier(binding)
        require(type(backup) is dict and backup.get('status')=='LOCAL_POST_PCSID_ENCRYPTED_COPY_VERIFIED' and backup.get('pcsidReceipt')==expected_pcsid and backup.get('completionSha256')==binding['completionSha256'] and _valid_digest(backup.get('encryptedImageSha256')) and backup['encryptedImageSha256']!=post_compliance_backup_sha,'DISTINCT_POST_PCSID_BACKUP_REQUIRED')
        prior_raw=_read_private(self.directory/(request+'.std-suite.quarantine'),1000000);prior=json.loads(prior_raw.decode('ascii'),object_pairs_hook=unique_object)
        require(SHA(prior_raw)==binding['standardProof']['suiteSha256'],'EXACT_PRIOR_SUITE_REQUIRED')
        doc=_document(candidate,prior);require(verify_document(candidate,prior) is True,'VERIFIED_CLEARANCE_DOCUMENT_REQUIRED')
        raw=_canon(candidate);require(len(raw)<1000000,'CLEARANCE_DOCUMENT_TOO_LARGE')
        binding_sha=SHA(_canon(binding));trust_sha=SHA(_canon(trust));expected=(doc['uuid'],SHA(raw),binding_sha,trust_sha,backup['encryptedImageSha256'])
        archive=self.directory/(request+f'.clearance-{self.namespace}-document.quarantine');response=self.directory/(request+f'.clearance-{self.namespace}-response.quarantine')
        xmlpath=self.directory/(request+f'.clearance-{self.namespace}-xml.quarantine');qrpath=self.directory/(request+f'.clearance-{self.namespace}-qr.quarantine')
        with self._tx() as db:
            _,_,initial_marker=self._bound_archive(db,provider,scope,request,profile);initial=json.loads(initial_marker[2].decode('ascii'))
            commitment=SHA(_canon({'document':doc,'bindingSha256':binding_sha,'trustSha256':trust_sha,'backupSha256':backup['encryptedImageSha256']}))
            marker=self.anchor.marker(doc['uuid'],egs_sha=_slot(scope),csr_sha=initial['csr_sha'],spki_sha=initial['spki_sha'],module_sha=initial['module_sha'],token_sha=initial['token_sha'],profile_sha=commitment)
            existing=db.execute(f'SELECT document_uuid,document_sha,binding_sha,trust_sha,backup_sha FROM clearance_{self.namespace}_intent WHERE request_id=?',(request,)).fetchone()
            if existing is None:
                require(not self.anchor.slot_exists(_slot(scope)) and not archive.exists() and not archive.is_symlink(),'CLEARANCE_EXTERNAL_DISPATCH_HOLD')
                _archive_private(archive,raw);db.execute(f'INSERT INTO clearance_{self.namespace}_intent VALUES(?,?,?,?,?,?)',(request,*expected))
            else:require(existing==expected and _read_private(archive,1000000)==raw,'EXACT_CLEARANCE_INTENT_REQUIRED')
            dispatched=db.execute(f'SELECT document_uuid,commitment_sha FROM clearance_{self.namespace}_dispatch WHERE request_id=?',(request,)).fetchone();anchored=self.anchor.inspect(marker)
            if dispatched is not None:
                require(dispatched==(doc['uuid'],commitment) and anchored=='MATCHED','CLEARANCE_DISPATCH_ANCHOR_INTEGRITY_HOLD')
                observed=db.execute(f'SELECT http_status,response_sha,xml_sha,qr_sha,result_json,result_sha FROM clearance_{self.namespace}_observation WHERE request_id=?',(request,)).fetchone()
                if observed is None:return {'classification':'SIMULATION_CLEARANCE_UNKNOWN_HOLD',**FLAGS}
                require(SHA(observed[4].encode('ascii'))==observed[5],'CLEARANCE_RESULT_INTEGRITY_HOLD')
                for i,p,maxsize in [(1,response,LIMIT),(2,xmlpath,2000000),(3,qrpath,700)]:
                    if observed[i] is not None:require(SHA(_read_private(p,maxsize))==observed[i],'CLEARANCE_ARTIFACT_INTEGRITY_HOLD')
                return json.loads(observed[4],object_pairs_hook=unique_object)
            require(anchored=='ABSENT' and not any(p.exists() or p.is_symlink() for p in (response,xmlpath,qrpath)),'CLEARANCE_EXTERNAL_DISPATCH_HOLD')
            pcsidraw=_read_private(self.directory/(request+'.pcsid.response.quarantine'),262144)
            require(SHA(pcsidraw)==expected_pcsid['responseSha256'],'EXACT_PCSID_RESPONSE_REQUIRED')
            body=json.loads(pcsidraw.decode('utf-8','strict'),object_pairs_hook=unique_object);wire=_wire(doc,body);del pcsidraw,body
            confirm()
            try:self.anchor.claim_slot_first(marker)
            except (AnchorError,OSError):return {'classification':'CLEARANCE_EXTERNAL_DISPATCH_HOLD',**FLAGS}
            db.execute(f'INSERT INTO clearance_{self.namespace}_dispatch VALUES(?,?,?)',(request,doc['uuid'],commitment))
        try:obs=fixture(wire)
        except Exception:obs=Observation(None,False,None)
        finally:del wire
        response_sha=None
        if isinstance(obs,Observation) and type(obs.raw) is bytes and 0<len(obs.raw)<=LIMIT:_archive_private(response,obs.raw);response_sha=SHA(obs.raw)
        else:obs=Observation(obs.status if isinstance(obs,Observation) else None,False,None)
        result,xml=classify(obs);result['responseSha256']=response_sha;xml_sha=None;qr_sha=None
        if xml is not None:
            _archive_private(xmlpath,xml);xml_sha=SHA(xml);result['returnedXmlSha256']=xml_sha
            try:
                evidence=associate(candidate,base64.b64encode(xml).decode('ascii'),prior)
                require(type(evidence) is dict and evidence.get('structuralAssociation')=='PASS' and evidence.get('schema')=='OASIS-UBL-2.1-XSD-PASS' and evidence.get('xmlSha256')==xml_sha and evidence.get('invoiceHash')==doc['invoiceHash'] and evidence.get('signatureVerified') is False and evidence.get('officialClearanceVerified') is False,'RETURNED_ARTIFACT_ASSOCIATION_REQUIRED')
                qr=evidence.get('qrPayload');require(type(qr) is str and 0<len(qr)<=700 and SHA(qr.encode('ascii'))==evidence.get('qrPayloadSha256'),'EXACT_RETURNED_QR_REQUIRED')
                qrbytes=qr.encode('ascii');_archive_private(qrpath,qrbytes);qr_sha=SHA(qrbytes);result.update(structuralAssociation='PASS',returnedQrSha256=qr_sha)
            except Exception:result.update(classification='SIMULATION_CLEARANCE_ARTIFACT_ASSOCIATION_HOLD',structuralAssociation='HOLD')
        encoded=_canon(result)
        with self._tx() as db:db.execute(f'INSERT INTO clearance_{self.namespace}_observation VALUES(?,?,?,?,?,?,?)',(request,result['httpStatus'],response_sha,xml_sha,qr_sha,encoded.decode('ascii'),SHA(encoded)))
        return result

class ClearanceFixtureJournal(_ClearanceJournal):
    namespace='fixture'
    def fixture_issue(self,provider,scope,request,profile,expected_checks,verify_prior,expected_pcsid,post_compliance_backup_sha,candidate,verify_document,chain_verifier,backup_verifier,confirm,fixture,associate,*,isolated_test=False):
        require(isolated_test is True,'EXPLICIT_SYNTHETIC_CLEARANCE_FIXTURE_REQUIRED')
        return self._issue(provider,scope,request,profile,expected_checks,verify_prior,expected_pcsid,post_compliance_backup_sha,candidate,verify_document,chain_verifier,backup_verifier,confirm,fixture,associate,isolated_test=True)

class _NativeClearanceJournal(_ClearanceJournal):
    namespace='native'
