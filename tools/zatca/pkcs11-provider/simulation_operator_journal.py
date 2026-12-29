"""Initial Compliance CSID operator JOURNAL, strictly offline synthetic fixtures.

No real transport or CLI; no OTP, credential, CSR bytes or profile persisted.
A dispatch is durably recorded before invoking the fixture. A missing outcome
is uncertain forever here, not authorization for another request or key.
"""
import base64
import contextlib
import datetime as dt
import hashlib
import re
import sqlite3
from dataclasses import dataclass, field
from cryptography import x509
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from asn1crypto import pem
from provider import ProtectedKeys, Scope, ProviderError
from simulation_csr_candidate import verify_candidate, validated_profile
from mtls_bridge import _owner_directory, _create_private_file, _private_file, _uuid

ROOT='https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation'
COMPLIANCE_URL=ROOT+'/compliance'
sha=lambda b:hashlib.sha256(b).hexdigest()
class JournalError(RuntimeError):pass

@dataclass(frozen=True)
class FixtureRequest:
    # Sensitive values deliberately omitted from repr; fixture only, no sender.
    url:str
    method:str
    headers:dict=field(repr=False)
    body:dict=field(repr=False)

def _ascii(value,maxlen):
    return type(value) is str and 0<len(value)<=maxlen and re.fullmatch(r'[\x21-\x7e]+',value) is not None

def _b64(text,maxbytes):
    if type(text) is not str or not 0<len(text)<=4*((maxbytes+2)//3):
        raise ValueError('invalid envelope')
    value=base64.b64decode(text,validate=True)
    if not 0<len(value)<=maxbytes or base64.b64encode(value).decode('ascii')!=text:raise ValueError('invalid envelope')
    return value

def _classify(status,body,spki):
    # This is the *Sandbox-documented candidate* encoding, not the current
    # Simulation response contract. Unknown fields/encodings stay held.
    out={'classification':'RESPONSE_SCHEMA_UNVERIFIED_HOLD','http_status':status if type(status) is int and 100<=status<=599 else None,
         'certificate_sha':None,'request_id_sha':None,'not_before':None,'not_after':None}
    if type(status) is not int or status!=200 or type(body) is not dict:return out
    mandatory={'requestID','dispositionMessage','binarySecurityToken','secret'}
    if not mandatory<=set(body) or set(body)-mandatory-{'errors'} or 'errors' in body and body['errors'] is not None:return out
    identifier=body['requestID']
    if type(identifier) is not int or not 0<identifier<=9007199254740991 or body['dispositionMessage']!='ISSUED' or not _ascii(body['secret'],2000):return out
    try:
        der=_b64(_b64(body['binarySecurityToken'],9000).decode('ascii'),6500)
        cert=x509.load_der_x509_certificate(der)
        if cert.public_bytes(Encoding.DER)!=der:return out
        pub=cert.public_key()
        if getattr(getattr(pub,'curve',None),'name',None)!='secp256k1' or pub.public_bytes(Encoding.DER,PublicFormat.SubjectPublicKeyInfo)!=spki:
            return {**out,'classification':'CERTIFICATE_PUBLIC_KEY_MISMATCH_HOLD'}
        now=dt.datetime.now(dt.timezone.utc)
        if not cert.not_valid_before_utc<=now<cert.not_valid_after_utc:
            return {**out,'classification':'CERTIFICATE_NOT_CURRENT_HOLD'}
        return {**out,'classification':'LOCAL_CERTIFICATE_CANDIDATE_KEY_MATCHED_HOLD','certificate_sha':sha(der),'request_id_sha':sha(str(identifier).encode('ascii')),
                'not_before':cert.not_valid_before_utc.isoformat(),'not_after':cert.not_valid_after_utc.isoformat()}
    except Exception:return out

class SimulationJournal:
    def __init__(self,directory,*,isolated_test=False,fixture=None):
        if isolated_test is not True or not callable(fixture):raise JournalError('explicit offline fixture mode required')
        self.fixture=fixture
        self.path=_owner_directory(directory)/'simulation-initial-csid.sqlite'
        _create_private_file(self.path)
        with self._db() as db:
            db.executescript("""
            CREATE TABLE IF NOT EXISTS intent(
              request_id TEXT PRIMARY KEY, egs_id TEXT UNIQUE NOT NULL,
              token_sha TEXT NOT NULL, module_sha TEXT NOT NULL,
              csr_sha TEXT NOT NULL, spki_sha TEXT NOT NULL,
              reserved_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
            CREATE TABLE IF NOT EXISTS dispatch(
              request_id TEXT PRIMARY KEY REFERENCES intent(request_id),
              dispatched_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
            CREATE TABLE IF NOT EXISTS observation(
              request_id TEXT PRIMARY KEY REFERENCES dispatch(request_id),
              classification TEXT NOT NULL CHECK(classification IN
                ('RESPONSE_SCHEMA_UNVERIFIED_HOLD','TRANSPORT_OUTCOME_UNKNOWN_HOLD',
                 'CERTIFICATE_PUBLIC_KEY_MISMATCH_HOLD','CERTIFICATE_NOT_CURRENT_HOLD',
                 'LOCAL_CERTIFICATE_CANDIDATE_KEY_MATCHED_HOLD')),
              http_status INTEGER, certificate_sha TEXT, request_id_sha TEXT,
              not_before TEXT, not_after TEXT, observed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
            """)
            for table in ('intent','dispatch','observation'):
                for op in ('UPDATE','DELETE'):
                    db.execute(f"CREATE TRIGGER IF NOT EXISTS {table}_no_{op.lower()} BEFORE {op} ON {table} BEGIN SELECT RAISE(ABORT,'immutable Simulation journal'); END")
                duplicate=' OR egs_id=NEW.egs_id' if table=='intent' else ''
                db.execute(f"CREATE TRIGGER IF NOT EXISTS {table}_no_replace BEFORE INSERT ON {table} WHEN EXISTS(SELECT 1 FROM {table} WHERE request_id=NEW.request_id{duplicate}) BEGIN SELECT RAISE(ABORT,'immutable Simulation journal'); END")
    @contextlib.contextmanager
    def _db(self):
        _private_file(self.path)
        db=sqlite3.connect(self.path,timeout=5,isolation_level=None)
        db.row_factory=sqlite3.Row
        try:
            db.execute('PRAGMA foreign_keys=ON')
            db.execute('PRAGMA synchronous=FULL')
            yield db
        finally:db.close()
    @contextlib.contextmanager
    def _tx(self):
        with self._db() as db:
            db.execute('BEGIN IMMEDIATE')
            try:yield db
            except BaseException:db.rollback();raise
            else:db.commit()
    def _identity(self,provider,scope,request_id,handle,der,profile):
        validated_profile(scope,profile,isolated_test=True)
        try:_uuid(request_id)
        except Exception:raise JournalError('invalid generation request identity') from None
        if not isinstance(provider,ProtectedKeys) or provider.environment!='simulation' or handle!='p11:'+provider._id(scope,request_id).hex():
            raise JournalError('exact protected generation scope required')
        public=provider.public(scope,handle)
        proof=verify_candidate(der,public,scope,profile,isolated_test=True)
        with open(provider.module_path,'rb') as f:module_sha=hashlib.file_digest(f,'sha256').hexdigest()
        return (request_id,scope.egs,sha(provider.token_serial),module_sha,proof['csrSha256'],proof['publicKeySha256']),public
    @staticmethod
    def _check(db,identity):
        old=db.execute('SELECT request_id,egs_id,token_sha,module_sha,csr_sha,spki_sha FROM intent WHERE request_id=? OR egs_id=?',identity[:2]).fetchall()
        if not old:return False
        if len(old)!=1 or tuple(old[0])!=identity:raise JournalError('scope or exact CSR intent differs; reconcile')
        return True
    @staticmethod
    def _result(db,request_id):
        observed=db.execute('SELECT classification,http_status,certificate_sha,request_id_sha,not_before,not_after,observed_at FROM observation WHERE request_id=?',(request_id,)).fetchone()
        result=dict(observed) if observed else {'classification':'DISPATCH_OUTCOME_UNKNOWN_HOLD' if db.execute('SELECT 1 FROM dispatch WHERE request_id=?',(request_id,)).fetchone() else 'LOCAL_INTENT_READY','http_status':None,'certificate_sha':None,'request_id_sha':None,'not_before':None,'not_after':None}
        reserved=db.execute('SELECT reserved_at FROM intent WHERE request_id=?',(request_id,)).fetchone()
        sent=db.execute('SELECT dispatched_at FROM dispatch WHERE request_id=?',(request_id,)).fetchone()
        return {**result,'reserved_at':reserved[0],'dispatched_at':sent[0] if sent else None,'environment':'simulation','fixtureOnly':True,'officialProfileVerified':False,'officialCertificateVerified':False,'transmissionEnabled':False,'productionEnabled':False}
    def reserve(self,provider,scope,request_id,handle,der,profile):
        identity,_=self._identity(provider,scope,request_id,handle,der,profile)
        with self._tx() as db:
            if not self._check(db,identity):db.execute('INSERT INTO intent(request_id,egs_id,token_sha,module_sha,csr_sha,spki_sha) VALUES(?,?,?,?,?,?)',identity)
            return self._result(db,request_id)
    def issue(self,provider,scope,request_id,handle,der,profile,*,otp_source):
        identity,spki=self._identity(provider,scope,request_id,handle,der,profile)
        # No OTP read on replay, invalid intent or ambiguous prior dispatch.
        with self._tx() as db:
            if not self._check(db,identity):raise JournalError('explicit matching intent required')
            prior=self._result(db,request_id)
            if prior['classification']!='LOCAL_INTENT_READY':return prior
            if not callable(otp_source):raise JournalError('isolated OTP fixture callback required')
            try:otp=otp_source()
            except Exception:raise JournalError('synthetic OTP input unavailable') from None
            if type(otp) is not str or not re.fullmatch(r'[0-9]{6}',otp):raise JournalError('invalid synthetic OTP format')
            db.execute('INSERT INTO dispatch(request_id) VALUES(?)',(request_id,))
        # Commit precedes fixture invocation; no DB transaction across it.
        request=FixtureRequest(COMPLIANCE_URL,'POST',{'Accept-Version':'V2','Accept-Language':'en','Accept':'application/json','Content-Type':'application/json','OTP':otp},{'csr':base64.b64encode(pem.armor('CERTIFICATE REQUEST',der)).decode('ascii')})
        del otp
        try:
            status,body=self.fixture(request)
            evidence=_classify(status,body,spki)
            del body
        except Exception:
            evidence={'classification':'TRANSPORT_OUTCOME_UNKNOWN_HOLD','http_status':None,'certificate_sha':None,'request_id_sha':None,'not_before':None,'not_after':None}
        finally:del request
        with self._tx() as db:
            if not self._check(db,identity):raise JournalError('intent missing after dispatch')
            db.execute('INSERT INTO observation(request_id,classification,http_status,certificate_sha,request_id_sha,not_before,not_after) VALUES(?,?,?,?,?,?,?)',(request_id,evidence['classification'],evidence['http_status'],evidence['certificate_sha'],evidence['request_id_sha'],evidence['not_before'],evidence['not_after']))
            return self._result(db,request_id)
