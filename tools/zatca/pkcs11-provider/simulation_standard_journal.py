"""Separate Simulation standard capability journal (fixture or native operator).

Native dispatch is reachable only through the reviewed local operator;
synthetic fixture API remains synthetic. Never production. Durable commitments
prevent automatic replay even if the vault rolls back. Exact response bytes
are quarantined; known Sandbox contract success is not actual Simulation
official clearance.
"""
import base64
import json
import os
import re
from dataclasses import dataclass,field
from simulation_compliance_probe import Observation,SHA,LIMIT
from simulation_csid_evidence import Evidence
from simulation_operator_cli import require,_read_private
from simulation_operator_journal import _b64
from simulation_host_preflight import unique_object
from simulation_dispatch_anchor import AnchorError
from simulation_csr_candidate import validated_profile

TYPES=('388','383','381')
PIH='NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ=='
PATH='/e-invoicing/simulation/compliance/invoices'
HOLD={'officialCertificateVerified':False,'officialStandardComplianceVerified':False,'usableCredential':False,'transmissionEnabled':False,'productionEnabled':False}

@dataclass(frozen=True)
class Request:
    path:str
    headers:dict=field(repr=False)
    body:bytes=field(repr=False)

def _canon(value):return json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=True).encode('ascii')

def _archive_private(location,data):
    fd=os.open(location,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    try:
        with os.fdopen(fd,'wb',closefd=False) as f:f.write(data);f.flush();os.fsync(f.fileno())
    finally:os.close(fd)
    fd=os.open(location.parent,os.O_RDONLY|os.O_DIRECTORY)
    try:os.fsync(fd)
    finally:os.close(fd)

def _suite(candidate):
    require(type(candidate) is dict and set(candidate)=={'environment','purpose','schema','documents'} and
            candidate['environment']=='simulation' and candidate['purpose']=='ISOLATED_STANDARD_CAPABILITY_TEST_ONLY' and
            candidate['schema']=='OASIS-UBL-2.1-XSD-PASS' and type(candidate['documents']) is list and len(candidate['documents'])==3,
            'EXACT_STANDARD_SUITE_REQUIRED')
    docs=candidate['documents'];last=PIH;ids=set()
    fields={'documentType','uuid','icv','pih','invoiceHash','xmlSha256','invoice','businessNumber','issueDate','issueTime','net','vat','total'}
    for i,d in enumerate(docs):
        require(type(d) is dict and set(d)==fields and d['documentType']==TYPES[i] and type(d['icv']) is int and d['icv']==i+1 and d['pih']==last,'STANDARD_DOCUMENT_CHAIN_DIFFERS')
        require(type(d['uuid']) is str and re.fullmatch(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}',d['uuid']) is not None and d['uuid'] not in ids and d['businessNumber']=='SIMULATION-ONLY-'+d['uuid'],'STANDARD_UUID_INVALID')
        ids.add(d['uuid'])
        require(len(_b64(d['invoiceHash'],32))==32 and SHA(_b64(d['invoice'],250000))==d['xmlSha256'],'STANDARD_XML_BYTES_INVALID')
        last=d['invoiceHash']
    return docs

def _wire(doc,body):
    credential=body['binarySecurityToken'];secret=body['secret']
    require(type(credential) is str and re.fullmatch(r'[A-Za-z0-9+/=]+',credential) and type(secret) is str and re.fullmatch(r'[\x21-\x7e]+',secret),'EXACT_COMPLIANCE_CREDENTIAL_REQUIRED')
    auth=base64.b64encode((credential+':'+secret).encode('ascii')).decode('ascii')
    return Request(PATH,{'Content-Type':'application/json','Accept':'application/json','Accept-Version':'V2',
                          'Accept-Language':'en','Authorization':'Basic '+auth,'Connection':'close','Accept-Encoding':'identity'},
                   _canon({key:doc[key] for key in ('invoiceHash','uuid','invoice')}))

def _status(obs):
    if not isinstance(obs,Observation):return 'OUTCOME_UNKNOWN_HOLD',None,0,0
    if obs.status not in (200,202,400) or not obs.json_media or type(obs.raw) is not bytes:return 'OUTCOME_UNKNOWN_HOLD',obs.status,0,0
    try:
        body=json.loads(obs.raw.decode('utf-8','strict'),object_pairs_hook=unique_object)
        keys={'validationResults','reportingStatus','clearanceStatus','qrSellertStatus','qrBuyertStatus'}
        if type(body) is not dict or set(body)!=keys or body['reportingStatus'] is not None or body['qrSellertStatus'] is not None or body['qrBuyertStatus'] is not None:return 'SCHEMA_UNVERIFIED_HOLD',obs.status,0,0
        v=body['validationResults']
        if type(v) is not dict or set(v)!={'status','infoMessages','warningMessages','errorMessages'}:return 'SCHEMA_UNVERIFIED_HOLD',obs.status,0,0
        for k,t,s in [('infoMessages','INFO','PASS'),('warningMessages','WARNING','WARNING'),('errorMessages','ERROR','ERROR')]:
            if type(v[k]) is not list or len(v[k])>1000:return 'SCHEMA_UNVERIFIED_HOLD',obs.status,0,0
            for m in v[k]:
                if type(m) is not dict or set(m)!={'code','message','category','type','status'} or m['type']!=t or m['status']!=s or not all(type(m[n]) is str and 0<len(m[n])<=maxlen for n,maxlen in [('code',200),('message',4000),('category',200)]):
                    return 'SCHEMA_UNVERIFIED_HOLD',obs.status,0,0
        warn,err=len(v['warningMessages']),len(v['errorMessages'])
        if body['clearanceStatus']=='CLEARED' and not err and (obs.status==200 and v['status']=='PASS' and not warn or obs.status==202 and v['status']=='WARNING' and warn):
            return 'STANDARD_CHECK_CANDIDATE_PASSED',obs.status,warn,err
        if obs.status==400 and body['clearanceStatus']=='NOT_CLEARED' and v['status']=='ERROR' and err:
            return 'STANDARD_CHECK_REJECTED_HOLD',obs.status,warn,err
    except Exception:pass
    return 'SCHEMA_UNVERIFIED_HOLD',obs.status,0,0


def _slot(scope,typ,fixture_only=False):
    require(typ in TYPES and scope.environment=='simulation','STANDARD_SIMULATION_SCOPE_REQUIRED')
    return SHA((('SIMULATION-COMPLIANCE-FIXTURE-v1:' if fixture_only else 'SIMULATION-COMPLIANCE-v1:')+scope.egs+':'+typ).encode('ascii'))

def _identity(anchor,scope,doc,suite,initial,fixture_only=False):
    commitment=SHA(_canon({'document':doc,'ccsidEvidenceSha256':suite[1],'scopeSha256':initial['egs_sha']}))
    marker=anchor.marker(doc['uuid'],egs_sha=_slot(scope,doc['documentType'],fixture_only),
        csr_sha=initial['csr_sha'],spki_sha=initial['spki_sha'],module_sha=initial['module_sha'],
        token_sha=initial['token_sha'],profile_sha=commitment)
    return marker,(doc['uuid'],doc['xmlSha256'],commitment)

def _strict_pass(result):
    return (type(result) is dict and result.get('classification')=='STANDARD_CHECK_CANDIDATE_PASSED'
            and result.get('status')==200 and result.get('warnings')==0 and result.get('errors')==0
            and type(result.get('responseSha256')) is str and re.fullmatch(r'[0-9a-f]{64}',result['responseSha256']) is not None)

def _verify_observed(row,response_path):
    status,classification,digest,warn,err=row
    if digest is None:
        require(classification=='OUTCOME_UNKNOWN_HOLD' and not response_path.exists() and not response_path.is_symlink(),
                'STANDARD_RESPONSE_INTEGRITY_HOLD')
        return
    raw=_read_private(response_path,LIMIT)
    require(SHA(raw)==digest,'STANDARD_RESPONSE_INTEGRITY_HOLD')
    # Raw response bodies can only be persisted as JSON by the native
    # transport (the synthetic fixture may supply non-JSON media).
    recomputed=_status(Observation(status,True,raw))
    if classification!='OUTCOME_UNKNOWN_HOLD':
        require(recomputed==(classification,status,warn,err),'STANDARD_RESPONSE_CLASSIFICATION_DIFFERS')

class StandardJournal(Evidence):
    def __init__(self,directory,*,anchor):
        super().__init__(directory,anchor=anchor)
        with self._db() as db:
            db.executescript("""
CREATE TABLE IF NOT EXISTS std_suite(
 request_id TEXT PRIMARY KEY REFERENCES initial_csid_evidence(request_id),
 suite_sha TEXT NOT NULL, evidence_sha TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS std_dispatch(
 request_id TEXT NOT NULL REFERENCES std_suite(request_id),
 document_type TEXT NOT NULL CHECK(document_type IN ('388','381','383')),
 uuid TEXT NOT NULL UNIQUE, invoice_sha TEXT NOT NULL, commitment_sha TEXT NOT NULL,
 PRIMARY KEY(request_id,document_type));
CREATE TABLE IF NOT EXISTS std_observation(
 request_id TEXT NOT NULL, document_type TEXT NOT NULL,
 status INTEGER, classification TEXT NOT NULL, response_sha TEXT, warnings INTEGER NOT NULL, errors INTEGER NOT NULL,
 PRIMARY KEY(request_id,document_type),FOREIGN KEY(request_id,document_type) REFERENCES std_dispatch(request_id,document_type));
""")
            for table in ('std_suite','std_dispatch','std_observation'):
                for operation in ('UPDATE','DELETE'):
                    db.execute(f"CREATE TRIGGER IF NOT EXISTS {table}_{operation} BEFORE {operation} ON {table} BEGIN SELECT RAISE(ABORT,'immutable standard capability journal'); END")
                where='request_id=NEW.request_id' if table=='std_suite' else 'request_id=NEW.request_id AND document_type=NEW.document_type'+(' OR uuid=NEW.uuid' if table=='std_dispatch' else '')
                db.execute(f"CREATE TRIGGER IF NOT EXISTS {table}_replace BEFORE INSERT ON {table} WHEN EXISTS(SELECT 1 FROM {table} WHERE {where}) BEGIN SELECT RAISE(ABORT,'immutable standard capability journal'); END")

    def _prepare(self,provider,scope,request,profile,candidate,verify,*,fixture_only=True):
        facts=self.observe(provider,scope,request,profile)
        require(facts['documentedSelfSignedCandidate'] if fixture_only else facts['scopedSimulationOpaqueCredentialCandidate'],'CCSID_PROFILE_REQUIRES_REVIEW')
        path=self.directory/(request+'.std-suite.quarantine')
        raw=_canon(candidate);docs=_suite(candidate)
        require(len(raw)<1000000 and callable(verify) and verify(candidate) is True,'VERIFIED_BUILDER_REQUIRED')
        digest=SHA(raw)
        with self._tx() as db:
            old=db.execute('SELECT suite_sha,evidence_sha FROM std_suite WHERE request_id=?',(request,)).fetchone()
            expected=(digest,facts['verificationEvidenceSha256'])
            if old:
                require(old==expected and _read_private(path,1000000)==raw,'EXACT_STANDARD_ARCHIVE_REQUIRED')
            else:
                if not fixture_only:self.require_no_native_slots(scope)
                require(not path.exists() and not path.is_symlink(),'UNEXPECTED_SUITE_ARCHIVE_HOLD')
                _archive_private(path,raw)
                db.execute('INSERT INTO std_suite VALUES(?,?,?)',(request,*expected))
        return docs

    def fixture_prepare(self,provider,scope,request,profile,candidate,verify,*,isolated_test=False):
        validated_profile(scope,profile,isolated_test=isolated_test)
        return [dict(documentType=d['documentType'],uuid=d['uuid'],invoiceSha256=d['xmlSha256']) for d in self._prepare(provider,scope,request,profile,candidate,verify)]

    def _step(self,provider,scope,request,profile,document_type,verify,fixture,*,fixture_only=True,confirm=None):
        facts=self.observe(provider,scope,request,profile)
        require(facts['documentedSelfSignedCandidate'] if fixture_only else facts['scopedSimulationOpaqueCredentialCandidate'],'CCSID_PROFILE_REQUIRES_REVIEW')
        with self._tx() as db:
            der,public,initial_marker=self._bound_archive(db,provider,scope,request,profile)
            initial=json.loads(initial_marker[2].decode('ascii'))
            raw=_read_private(self.directory/(request+'.std-suite.quarantine'),1000000)
            suite=db.execute('SELECT suite_sha,evidence_sha FROM std_suite WHERE request_id=?',(request,)).fetchone()
            require(suite==(SHA(raw),facts['verificationEvidenceSha256']),'EXACT_STANDARD_ARCHIVE_REQUIRED')
            candidate=json.loads(raw.decode('ascii'),object_pairs_hook=unique_object)
            docs=_suite(candidate)
            require(callable(verify) and verify(candidate) is True,'VERIFIED_BUILDER_REQUIRED')
            def identity(doc):
                return _identity(self.anchor,scope,doc,suite,initial,fixture_only)
            i=TYPES.index(document_type);doc=docs[i];marker,expected=identity(doc)
            previous=db.execute('SELECT uuid,invoice_sha,commitment_sha FROM std_dispatch WHERE request_id=? AND document_type=?',(request,document_type)).fetchone()
            anchored=self.anchor.inspect(marker)
            response_path=self.directory/(request+'.std-'+document_type+'.response.quarantine')
            if previous:
                require(previous==expected and anchored=='MATCHED','STANDARD_STAGE_ANCHOR_INTEGRITY_HOLD')
                observed=db.execute('SELECT status,classification,response_sha,warnings,errors FROM std_observation WHERE request_id=? AND document_type=?',(request,document_type)).fetchone()
                if observed:
                    _verify_observed(observed,response_path)
                    return {'status':observed[0],'classification':observed[1],'responseSha256':observed[2],'warnings':observed[3],'errors':observed[4],**HOLD}
                return {'classification':'OUTCOME_UNKNOWN_HOLD',**HOLD}
            require(anchored=='ABSENT','STANDARD_EXTERNAL_DISPATCH_HOLD')
            for prior_doc in docs[:i]:
                prior=prior_doc['documentType']
                prior_marker,prior_expected=identity(prior_doc)
                require(self.anchor.inspect(prior_marker)=='MATCHED' and
                    db.execute('SELECT uuid,invoice_sha,commitment_sha FROM std_dispatch WHERE request_id=? AND document_type=?',(request,prior)).fetchone()==prior_expected,
                    'PRIOR_STANDARD_ANCHOR_DIFFERS')
                row=db.execute('SELECT status,classification,response_sha,warnings,errors FROM std_observation WHERE request_id=? AND document_type=?',(request,prior)).fetchone()
                require(row and row[1]=='STANDARD_CHECK_CANDIDATE_PASSED' and row[2],'PRIOR_STANDARD_CHECK_HELD')
                _verify_observed(row,self.directory/(request+'.std-'+prior+'.response.quarantine'))
                require(fixture_only or (row[0],row[3],row[4])==(200,0,0),'PRIOR_STANDARD_CHECK_REVIEW_REQUIRED')
            require(not response_path.exists() and not response_path.is_symlink(),'UNEXPECTED_STANDARD_RESPONSE_HOLD')
            initial_raw=_read_private(self.directory/(request+'.response.quarantine'),LIMIT)
            require(SHA(initial_raw)==facts['responseSha256'],'RESPONSE_INTEGRITY_HOLD')
            cbody=json.loads(initial_raw.decode('utf-8','strict'),object_pairs_hook=unique_object)
            wire=_wire(doc,cbody)
            del cbody,initial_raw
            if not fixture_only:
                require(callable(confirm),'EXPLICIT_LOCAL_OPERATOR_CONFIRMATION_REQUIRED')
                confirm(document_type)
            try:(self.anchor.claim if fixture_only else self.anchor.claim_slot_first)(marker)
            except (AnchorError,OSError):return {'classification':'STANDARD_EXTERNAL_DISPATCH_HOLD',**HOLD}
            db.execute('INSERT INTO std_dispatch VALUES(?,?,?,?,?)',(request,document_type,*expected))
        # No SQLite transaction across even the synthetic fixture.
        try:obs=fixture(wire)
        except Exception:obs=Observation(None,False,None)
        finally:del wire
        response_sha=None
        if isinstance(obs,Observation) and type(obs.raw) is bytes and 0<len(obs.raw)<=LIMIT:
            _archive_private(response_path,obs.raw);response_sha=SHA(obs.raw)
        else:obs=Observation(obs.status if isinstance(obs,Observation) else None,False,None)
        classification,status,warnings,errors=_status(obs)
        del obs
        with self._tx() as db:
            db.execute('INSERT INTO std_observation VALUES(?,?,?,?,?,?,?)',(request,document_type,status,classification,response_sha,warnings,errors))
        return {'status':status,'classification':classification,'responseSha256':response_sha,'warnings':warnings,'errors':errors,**HOLD}

    def require_no_native_slots(self,scope):
        require(not any(self.anchor.slot_exists(_slot(scope,t)) for t in TYPES),'STANDARD_EXTERNAL_DISPATCH_HOLD')
    def require_native_dispatch(self,provider,scope,request,profile,typ,wire):
        facts=self.observe(provider,scope,request,profile)
        require(facts['scopedSimulationOpaqueCredentialCandidate'],'CCSID_PROFILE_REQUIRES_REVIEW')
        with self._db() as db:
            der,public,initial_marker=self._bound_archive(db,provider,scope,request,profile)
            initial=json.loads(initial_marker[2].decode('ascii'))
            raw=_read_private(self.directory/(request+'.std-suite.quarantine'),1000000)
            suite=db.execute('SELECT suite_sha,evidence_sha FROM std_suite WHERE request_id=?',(request,)).fetchone()
            require(suite==(SHA(raw),facts['verificationEvidenceSha256']),'EXACT_STANDARD_ARCHIVE_REQUIRED')
            doc=_suite(json.loads(raw.decode('ascii'),object_pairs_hook=unique_object))[TYPES.index(typ)]
            marker,expected=_identity(self.anchor,scope,doc,suite,initial)
            require(db.execute('SELECT uuid,invoice_sha,commitment_sha FROM std_dispatch WHERE request_id=? AND document_type=?',(request,typ)).fetchone()==expected
                    and self.anchor.inspect(marker)=='MATCHED' and not db.execute('SELECT 1 FROM std_observation WHERE request_id=? AND document_type=?',(request,typ)).fetchone(),
                    'NATIVE_STANDARD_DURABLE_DISPATCH_REQUIRED')
            initial_raw=_read_private(self.directory/(request+'.response.quarantine'),LIMIT)
            require(SHA(initial_raw)==facts['responseSha256'],'RESPONSE_INTEGRITY_HOLD')
            body=json.loads(initial_raw.decode('utf-8','strict'),object_pairs_hook=unique_object)
            require(wire==_wire(doc,body),'NATIVE_STANDARD_WIRE_DIFFERS')
            del initial_raw,body

    def fixture_step(self,provider,scope,request,profile,document_type,verify,fixture,*,isolated_test=False):
        validated_profile(scope,profile,isolated_test=isolated_test)
        require(document_type in TYPES and callable(fixture),'EXPLICIT_STANDARD_FIXTURE_REQUIRED')
        return self._step(provider,scope,request,profile,document_type,verify,fixture)
