"""Simulation-only PCSID candidate journal; no clearance or production use."""
import base64,json,re,uuid
from cryptography import x509
from cryptography.hazmat.primitives.serialization import Encoding,PublicFormat
from simulation_csid_evidence import inspect_certificate
from simulation_compliance_probe import SHA,LIMIT,Observation
from simulation_standard_journal import StandardJournal,TYPES,Request,_canon,_suite,_identity,_verify_observed,_archive_private
from simulation_operator_cli import require,_read_private
from simulation_operator_journal import _b64,_ascii
from simulation_host_preflight import unique_object
from simulation_dispatch_anchor import AnchorError

PATH='/e-invoicing/simulation/production/csids'
X509_TOKEN='http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-x509-token-profile-1.0#X509v3'
HOLD={'productionEnabled':False,'transmissionEnabled':False,'officialCertificateVerified':False,'independentIssuerTrustVerified':False,'clearanceVerified':False,'usableCredential':False}
MATCH='SIMULATION_PCSID_KEY_PROFILE_MATCHED_CANDIDATE_HOLD'
def _valid_digest(s):return type(s) is str and re.fullmatch(r'[0-9a-f]{64}',s) is not None
def _slot(scope):
    require(scope.environment=='simulation','PCSID_SIMULATION_ONLY')
    return SHA(('SIMULATION-PCSID-v1:'+scope.egs).encode('ascii'))
def _wire(body,request_sha):
    identifier=body.get('requestID')
    require(type(identifier) is int and 0<identifier<=9007199254740991 and SHA(str(identifier).encode('ascii'))==request_sha,'EXACT_CCSID_REQUEST_ID_REQUIRED')
    credential=body.get('binarySecurityToken');secret=body.get('secret')
    require(_ascii(credential,12000) and re.fullmatch(r'[A-Za-z0-9+/=]+',credential) and _ascii(secret,2000),'EXACT_SCOPED_CCSID_REQUIRED')
    auth=base64.b64encode((credential+':'+secret).encode('ascii')).decode('ascii')
    return Request(PATH,{'Content-Type':'application/json','Accept':'application/json','Accept-Version':'V2','Accept-Language':'en','Authorization':'Basic '+auth,'Connection':'close','Accept-Encoding':'identity'},_canon({'compliance_request_id':str(identifier)}))
def classify(obs,archived_csr,expected_spki,initial_certificate_sha):
    """Only facts/hashes; never return token, secret, raw ID or name."""
    status=obs.status if isinstance(obs,Observation) and type(obs.status) is int and 100<=obs.status<=599 else None
    out={'http_status':status,'classification':'PCSID_OUTCOME_UNKNOWN_HOLD','certificateSha256':None,'requestIdSha256':None,'returnedSpkiSha256':None,'publicKeyMatches':False,'profileMatches':False,'certificateFacts':None,**HOLD}
    if not isinstance(obs,Observation) or not obs.json_media or type(obs.raw) is not bytes or not 0<len(obs.raw)<=LIMIT:return out
    try:body=json.loads(obs.raw.decode('utf-8','strict'),object_pairs_hook=unique_object)
    except Exception:return {**out,'classification':'PCSID_RESPONSE_SCHEMA_UNVERIFIED_HOLD'} if status==200 else out
    if status==400 and type(body) is dict and type(body.get('errors')) is list and body['errors']:return {**out,'classification':'PCSID_HTTP_REJECTION_HOLD'}
    if status!=200:return out
    out['classification']='PCSID_RESPONSE_SCHEMA_UNVERIFIED_HOLD'
    mandatory={'requestID','dispositionMessage','binarySecurityToken','secret'}
    if type(body) is not dict or not mandatory<=set(body) or set(body)-mandatory-{'errors','tokenType'} or 'errors' in body and body['errors'] is not None or 'tokenType' in body and body['tokenType']!=X509_TOKEN:return out
    if type(body['requestID']) is not int or not 0<body['requestID']<=9007199254740991 or body['dispositionMessage']!='ISSUED' or not _ascii(body['secret'],2000):return out
    try:
        der=_b64(_b64(body['binarySecurityToken'],9000).decode('ascii'),6500)
        cert=x509.load_der_x509_certificate(der)
        if cert.public_bytes(Encoding.DER)!=der:return out
        pub=cert.public_key();public=pub.public_bytes(Encoding.DER,PublicFormat.SubjectPublicKeyInfo)
        out.update(certificateSha256=SHA(der),requestIdSha256=SHA(str(body['requestID']).encode('ascii')),returnedSpkiSha256=SHA(public))
        if getattr(getattr(pub,'curve',None),'name',None)!='secp256k1' or public!=expected_spki:return {**out,'classification':'PCSID_PUBLIC_KEY_MISMATCH_HOLD'}
        out['publicKeyMatches']=True
        if SHA(der)==initial_certificate_sha:return {**out,'classification':'PCSID_CCSID_CERTIFICATE_REUSE_HOLD'}
        facts=inspect_certificate(der,archived_csr);out['certificateFacts']=facts
        if facts['validity']!='WITHIN_VALIDITY':return {**out,'classification':'PCSID_CERTIFICATE_NOT_CURRENT_HOLD'}
        if facts['selfIssued']:return {**out,'classification':'PCSID_ISSUER_PROFILE_UNVERIFIED_HOLD'}
        if not facts['subjectFieldsMatch'] or not facts['sanFieldsMatch'] or facts['templateAssociation']=='PRESENT_DIFFERENT_HOLD' or facts['certificateAuthority'] or facts['digitalSignatureUsage'] is False:return {**out,'classification':'PCSID_CERTIFICATE_PROFILE_MISMATCH_HOLD'}
        return {**out,'classification':MATCH,'profileMatches':True}
    except Exception:return out
def _check_map(value):
    require(type(value) is dict and set(value)==set(TYPES) and all(_valid_digest(v) for v in value.values()),'EXACT_THREE_REVIEWED_COMPLIANCE_RESPONSE_HASHES_REQUIRED')

class PcsidJournal(StandardJournal):
    def __init__(self,directory,*,anchor):
        super().__init__(directory,anchor=anchor)
        with self._db() as db:
            db.executescript("""
CREATE TABLE IF NOT EXISTS pcsid_intent(request_id TEXT PRIMARY KEY REFERENCES std_suite(request_id), dispatch_uuid TEXT NOT NULL UNIQUE,completion_sha TEXT NOT NULL, request_sha TEXT NOT NULL, post_compliance_backup_sha TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pcsid_dispatch(request_id TEXT PRIMARY KEY REFERENCES pcsid_intent(request_id), dispatch_uuid TEXT NOT NULL UNIQUE,commitment_sha TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pcsid_observation(request_id TEXT PRIMARY KEY REFERENCES pcsid_dispatch(request_id), status INTEGER,response_sha TEXT, json_media INTEGER NOT NULL CHECK(json_media IN (0,1)),result_json TEXT NOT NULL, result_sha TEXT NOT NULL);
""")
            for table in ('pcsid_intent','pcsid_dispatch','pcsid_observation'):
                for operation in ('UPDATE','DELETE'):
                    db.execute(f"CREATE TRIGGER IF NOT EXISTS {table}_{operation} BEFORE {operation} ON {table} BEGIN SELECT RAISE(ABORT,'immutable PCSID journal'); END")
                condition='request_id=NEW.request_id'+(' OR dispatch_uuid=NEW.dispatch_uuid' if table!='pcsid_observation' else '')
                db.execute(f"CREATE TRIGGER IF NOT EXISTS {table}_replace BEFORE INSERT ON {table} WHEN EXISTS(SELECT 1 FROM {table} WHERE {condition}) BEGIN SELECT RAISE(ABORT,'immutable PCSID journal'); END")
    def _completed(self,provider,scope,request,profile,expected_checks,verify):
        _check_map(expected_checks)
        facts=self.observe(provider,scope,request,profile)
        require(facts['scopedSimulationOpaqueCredentialCandidate'],'CCSID_PROFILE_REQUIRES_REVIEW')
        with self._db() as db:
            der,spki,initial_marker=self._bound_archive(db,provider,scope,request,profile)
            initial=json.loads(initial_marker[2].decode('ascii'))
            suite_raw=_read_private(self.directory/(request+'.std-suite.quarantine'),1000000)
            suite=db.execute('SELECT suite_sha,evidence_sha FROM std_suite WHERE request_id=?',(request,)).fetchone()
            require(suite==(SHA(suite_raw),facts['verificationEvidenceSha256']),'EXACT_STANDARD_ARCHIVE_REQUIRED')
            candidate=json.loads(suite_raw.decode('ascii'),object_pairs_hook=unique_object);docs=_suite(candidate)
            require(callable(verify) and verify(candidate) is True,'VERIFIED_BUILDER_REQUIRED')
            require(db.execute('SELECT count(*) FROM std_dispatch WHERE request_id=?',(request,)).fetchone()==(3,) and db.execute('SELECT count(*) FROM std_observation WHERE request_id=?',(request,)).fetchone()==(3,),'THREE_STANDARD_CHECKS_REQUIRED')
            checks={};dispatches={}
            for doc in docs:
                typ=doc['documentType'];marker,expected=_identity(self.anchor,scope,doc,suite,initial)
                require(self.anchor.inspect(marker)=='MATCHED' and db.execute('SELECT uuid,invoice_sha,commitment_sha FROM std_dispatch WHERE request_id=? AND document_type=?',(request,typ)).fetchone()==expected,'STANDARD_ANCHOR_COMMITMENT_REQUIRED')
                row=db.execute('SELECT status,classification,response_sha,warnings,errors FROM std_observation WHERE request_id=? AND document_type=?',(request,typ)).fetchone()
                require(row==(200,'STANDARD_CHECK_CANDIDATE_PASSED',expected_checks[typ],0,0),'STRICT_ALL_STANDARD_CHECKS_REQUIRED')
                _verify_observed(row,self.directory/(request+'.std-'+typ+'.response.quarantine'))
                checks[typ]=row[2];dispatches[typ]=expected[2]
            raw=_read_private(self.directory/(request+'.response.quarantine'),LIMIT)
            require(SHA(raw)==facts['responseSha256'],'EXACT_INITIAL_RESPONSE_REQUIRED')
            body=json.loads(raw.decode('utf-8','strict'),object_pairs_hook=unique_object);wire=_wire(body,facts['requestIdSha256']);del raw,body
            evidence={'suiteSha256':suite[0],'ccsidEvidenceSha256':suite[1],'checks':checks,'dispatchCommitments':dispatches,'initialResponseSha256':facts['responseSha256'],'requestIdSha256':facts['requestIdSha256'],'certificateSha256':facts['certificateSha256'],'spkiSha256':facts['spkiSha256'],'csrSha256':facts['csrSha256'],'anchorSha256':facts['anchorSha256'],'requestBodySha256':SHA(wire.body)}
            return evidence,wire,der,spki,initial
    def completed_evidence(self,provider,scope,request,profile,expected_checks,verify):
        proof,wire,der,spki,initial=self._completed(provider,scope,request,profile,expected_checks,verify)
        del wire,der,spki,initial
        return {**proof,'completionSha256':SHA(_canon(proof))}
    def _marker(self,scope,intent,initial):
        commitment=SHA(_canon({'dispatchUuid':intent[0],'completionSha256':intent[1],'requestBodySha256':intent[2],'postComplianceBackupSha256':intent[3]}))
        marker=self.anchor.marker(intent[0],egs_sha=_slot(scope),csr_sha=initial['csr_sha'],spki_sha=initial['spki_sha'],module_sha=initial['module_sha'],token_sha=initial['token_sha'],profile_sha=commitment)
        return marker,commitment
    def _pcsid_result(self,db,request,der,spki,initial_cert,path):
        row=db.execute('SELECT status,response_sha,json_media,result_json,result_sha FROM pcsid_observation WHERE request_id=?',(request,)).fetchone()
        if row is None:return {'classification':'PCSID_OUTCOME_UNKNOWN_HOLD',**HOLD}
        status,digest,json_media,json_result,result_sha=row
        require(SHA(json_result.encode('ascii'))==result_sha,'PCSID_RESULT_INTEGRITY_HOLD')
        if digest is None:
            require(not path.exists() and not path.is_symlink(),'PCSID_RESPONSE_INTEGRITY_HOLD');obs=Observation(status,False,None)
        else:
            raw=_read_private(path,LIMIT);require(SHA(raw)==digest,'PCSID_RESPONSE_INTEGRITY_HOLD');obs=Observation(status,bool(json_media),raw)
        result=classify(obs,der,spki,initial_cert);result['responseSha256']=digest
        require(_canon(result).decode('ascii')==json_result,'PCSID_RESULT_CHANGED_HOLD')
        return result
    def _one(self,provider,scope,request,profile,expected_checks,verify,completion_sha,backup_sha,confirm,sender):
        proof,wire,der,spki,initial=self._completed(provider,scope,request,profile,expected_checks,verify)
        require(SHA(_canon(proof))==completion_sha and _valid_digest(backup_sha),'EXACT_POST_COMPLIANCE_PROOF_REQUIRED')
        path=self.directory/(request+'.pcsid.response.quarantine')
        with self._tx() as db:
            intent=db.execute('SELECT dispatch_uuid,completion_sha,request_sha,post_compliance_backup_sha FROM pcsid_intent WHERE request_id=?',(request,)).fetchone()
            expected=(completion_sha,SHA(wire.body),backup_sha)
            if intent is None:
                require(not self.anchor.slot_exists(_slot(scope)) and not path.exists() and not path.is_symlink(),'PCSID_EXTERNAL_DISPATCH_HOLD')
                intent=(str(uuid.uuid4()),*expected);db.execute('INSERT INTO pcsid_intent VALUES(?,?,?,?,?)',(request,*intent))
            else:require(intent[1:]==expected,'PCSID_IMMUTABLE_INTENT_DIFFERS')
            marker,commitment=self._marker(scope,intent,initial)
            saved=db.execute('SELECT dispatch_uuid,commitment_sha FROM pcsid_dispatch WHERE request_id=?',(request,)).fetchone();anchored=self.anchor.inspect(marker)
            if saved is not None:
                require(saved==(intent[0],commitment) and anchored=='MATCHED','PCSID_DISPATCH_ANCHOR_INTEGRITY_HOLD')
                return self._pcsid_result(db,request,der,spki,proof['certificateSha256'],path)
            require(anchored=='ABSENT' and not path.exists() and not path.is_symlink(),'PCSID_EXTERNAL_DISPATCH_HOLD')
            require(callable(confirm),'EXPLICIT_PCSID_CONFIRMATION_REQUIRED');confirm()
            try:self.anchor.claim_slot_first(marker)
            except (AnchorError,OSError):return {'classification':'PCSID_EXTERNAL_DISPATCH_HOLD',**HOLD}
            db.execute('INSERT INTO pcsid_dispatch VALUES(?,?,?)',(request,intent[0],commitment))
        try:obs=sender(wire)
        except Exception:obs=Observation(None,False,None)
        finally:del wire
        digest=None
        if isinstance(obs,Observation) and type(obs.raw) is bytes and 0<len(obs.raw)<=LIMIT:
            _archive_private(path,obs.raw);digest=SHA(obs.raw)
        else:obs=Observation(obs.status if isinstance(obs,Observation) else None,False,None)
        result=classify(obs,der,spki,proof['certificateSha256']);result['responseSha256']=digest;encoded=_canon(result)
        with self._tx() as db:db.execute('INSERT INTO pcsid_observation VALUES(?,?,?,?,?,?)',(request,result['http_status'],digest,1 if obs.json_media else 0,encoded.decode('ascii'),SHA(encoded)))
        return result
    def require_native_dispatch(self,provider,scope,request,profile,expected_checks,verify,completion_sha,backup_sha,wire):
        proof,expected_wire,_,_,initial=self._completed(provider,scope,request,profile,expected_checks,verify)
        require(wire==expected_wire and SHA(_canon(proof))==completion_sha,'PCSID_NATIVE_WIRE_DIFFERS')
        with self._db() as db:
            intent=db.execute('SELECT dispatch_uuid,completion_sha,request_sha,post_compliance_backup_sha FROM pcsid_intent WHERE request_id=?',(request,)).fetchone()
            require(intent and intent[1:]==(completion_sha,SHA(wire.body),backup_sha),'PCSID_NATIVE_INTENT_REQUIRED')
            marker,commitment=self._marker(scope,intent,initial)
            require(self.anchor.inspect(marker)=='MATCHED' and db.execute('SELECT dispatch_uuid,commitment_sha FROM pcsid_dispatch WHERE request_id=?',(request,)).fetchone()==(intent[0],commitment) and not db.execute('SELECT 1 FROM pcsid_observation WHERE request_id=?',(request,)).fetchone(),'PCSID_NATIVE_DURABLE_DISPATCH_REQUIRED')
