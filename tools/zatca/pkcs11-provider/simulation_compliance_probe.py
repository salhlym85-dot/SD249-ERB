"""Initial Simulation Compliance CSID one-shot candidate, not live CLI.

This implements the pinned real HTTPS sender and exact archived-intent
dispatch/quarantine mechanics. The operational entry remains hard blocked
until independent host/recovery and authority contract review. No authority
credential is accepted or made available; responses are only quarantined.
"""
import base64
import contextlib
import hashlib
import http.client
import json
import os
import re
import signal
import ssl
import sys
import threading
from dataclasses import dataclass, field
from asn1crypto import pem
from provider import ProtectedKeys, Scope
from simulation_csr_candidate import _business_profile, _verify_local, validated_profile
from simulation_operator_cli import Preparation, OperatorError, require, _read_private
from simulation_host_preflight import unique_object
from mtls_bridge import _uuid
from simulation_operator_journal import _classify
from simulation_dispatch_anchor import DispatchAnchor, AnchorError

HOST='gw-fatoora.zatca.gov.sa'
PATH='/e-invoicing/simulation/compliance'
LIMIT=262144
SHA=lambda b:hashlib.sha256(b).hexdigest()

@dataclass(frozen=True)
class Observation:
    status:int|None
    json_media:bool
    raw:bytes|None=field(repr=False)

@contextlib.contextmanager
def _hard_deadline(seconds):
    # Real Linux operator sender runs in the main thread. A per-read timeout
    # alone does not bound a slow-drip response or DNS/header delay.
    require(threading.current_thread() is threading.main_thread(),'MAIN_THREAD_REQUIRED')
    require(signal.getitimer(signal.ITIMER_REAL)==(0.0,0.0),'EXISTING_PROCESS_DEADLINE')
    old=signal.getsignal(signal.SIGALRM)
    def timeout(_signum,_frame):raise TimeoutError('bounded exchange expired')
    signal.signal(signal.SIGALRM,timeout)
    signal.setitimer(signal.ITIMER_REAL,seconds)
    try:yield
    finally:
        signal.setitimer(signal.ITIMER_REAL,0)
        signal.signal(signal.SIGALRM,old)

def _exchange(der,otp,connection_factory):
    """Fixed request; only caller chooses isolated fixture or reviewed sender."""
    require(type(otp) is str and re.fullmatch(r'[0-9]{6}',otp),'OTP_FORMAT_INVALID')
    require(type(der) is bytes and 0<len(der)<=32768,'CSR_BYTES_INVALID')
    context=ssl.create_default_context()
    context.minimum_version=ssl.TLSVersion.TLSv1_2
    require(context.check_hostname and context.verify_mode==ssl.CERT_REQUIRED,'TLS_VERIFY_REQUIRED')
    payload=json.dumps({'csr':base64.b64encode(pem.armor('CERTIFICATE REQUEST',der)).decode('ascii')},separators=(',',':')).encode('ascii')
    connection=None
    status=None
    try:
        with _hard_deadline(20):
            connection=connection_factory(HOST,443,timeout=10,context=context)
            # http.client does not follow redirects or retry POST calls.
            connection.request('POST',PATH,body=payload,headers={'Content-Type':'application/json','Accept':'application/json','Accept-Version':'V2','Accept-Language':'en','OTP':otp,'Connection':'close','Accept-Encoding':'identity'})
            response=connection.getresponse()
            if type(response.status) is not int or not 100<=response.status<=599:return Observation(None,False,None)
            status=response.status
            media=bool(re.fullmatch(r'application/json(?:\s*;.*)?',response.getheader('Content-Type',''),re.I))
            if status not in (200,400):return Observation(status,False,None)
            # Reject compressed/unbounded responses; no decompression.
            if response.getheader('Content-Encoding','identity').lower()!='identity':return Observation(status,False,None)
            declared=response.getheader('Content-Length')
            if declared is not None and (not re.fullmatch(r'[0-9]+',declared) or len(declared)>8 or int(declared)>LIMIT):
                return Observation(status,False,None)
            chunks=[];total=0
            while True:
                chunk=response.read(min(8192,LIMIT+1-total))
                if not chunk:break
                total+=len(chunk)
                if total>LIMIT:return Observation(status,False,None)
                chunks.append(chunk)
            if declared is not None and total!=int(declared):return Observation(status,False,None)
            return Observation(status,media,b''.join(chunks) if total else None)
    except Exception:
        # No remote body/headers/exception text is surfaced.
        return Observation(status,False,None)
    finally:
        if connection is not None:
            try:connection.close()
            except Exception:pass

def _native_authority_sender(der,otp):
    """Real sender candidate, deliberately NOT wired to the operator entry."""
    _live_review_gate()
    return _exchange(der,otp,http.client.HTTPSConnection)

def _operator_confirmation():
    require(sys.stdin.isatty() and sys.stderr.isatty(),'INTERACTIVE_TTY_REQUIRED')
    entered=input('Type SIMULATION ONLY to confirm this isolated environment: ')
    require(entered=='SIMULATION ONLY','SIMULATION_CONFIRMATION_REQUIRED')
    return entered

def _live_review_gate():
    # No flag or environment override. A future reviewed change must link
    # independent protected host/recovery evidence + current authority
    # contract, then explicitly wire the one-shot path to the native sender.
    raise OperatorError('LIVE_SIMULATION_SCHEMA_TRUST_RECOVERY_REVIEW_REQUIRED')

class InitialProbe(Preparation):
    """Separate operator preparation DB extension, no fiscal posting."""
    def __init__(self,directory,*,anchor):
        super().__init__(directory)
        require(isinstance(anchor,DispatchAnchor) and anchor.vault==self.directory,'EXACT_INDEPENDENT_ANCHOR_REQUIRED')
        self.anchor=anchor
        with self._db() as db:
            db.executescript("""
            CREATE TABLE IF NOT EXISTS initial_anchor_binding(
              binding_id INTEGER PRIMARY KEY CHECK(binding_id=1), anchor_sha TEXT NOT NULL);
            CREATE TRIGGER IF NOT EXISTS initial_anchor_binding_UPDATE BEFORE UPDATE ON initial_anchor_binding BEGIN SELECT RAISE(ABORT,'immutable anchor binding'); END;
            CREATE TRIGGER IF NOT EXISTS initial_anchor_binding_DELETE BEFORE DELETE ON initial_anchor_binding BEGIN SELECT RAISE(ABORT,'immutable anchor binding'); END;
            CREATE TRIGGER IF NOT EXISTS initial_anchor_binding_replace BEFORE INSERT ON initial_anchor_binding WHEN EXISTS(SELECT 1 FROM initial_anchor_binding) BEGIN SELECT RAISE(ABORT,'immutable anchor binding'); END;
            CREATE TABLE IF NOT EXISTS initial_dispatch(
              request_id TEXT PRIMARY KEY REFERENCES prep_csr(request_id),
              csr_sha TEXT NOT NULL, spki_sha TEXT NOT NULL,
              dispatched_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')));
            CREATE TABLE IF NOT EXISTS initial_observation(
              request_id TEXT PRIMARY KEY REFERENCES initial_dispatch(request_id),
              status INTEGER, classification TEXT NOT NULL, raw_sha TEXT,
              certificate_sha TEXT, request_id_sha TEXT,
              observed_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')));
            """)
            for table in ('initial_dispatch','initial_observation'):
                for operation in ('UPDATE','DELETE'):
                    db.execute(f"CREATE TRIGGER IF NOT EXISTS {table}_{operation} BEFORE {operation} ON {table} BEGIN SELECT RAISE(ABORT,'immutable initial probe'); END")
                db.execute(f"CREATE TRIGGER IF NOT EXISTS {table}_replace BEFORE INSERT ON {table} WHEN EXISTS(SELECT 1 FROM {table} WHERE request_id=NEW.request_id) BEGIN SELECT RAISE(ABORT,'immutable initial probe'); END")
        with self._tx() as db:
            binding=db.execute('SELECT anchor_sha FROM initial_anchor_binding').fetchone()
            if binding is None:
                require(not db.execute('SELECT 1 FROM initial_dispatch LIMIT 1').fetchone(),'UNBOUND_OLD_DISPATCH_HOLD')
                db.execute('INSERT INTO initial_anchor_binding VALUES(1,?)',(anchor.identity,))
            else:require(binding[0]==anchor.identity,'INDEPENDENT_ANCHOR_BINDING_DIFFERS')

    def _bound_archive(self,db,provider,scope,request_id,profile):
        p=_business_profile(scope,profile);_uuid(request_id)
        require(isinstance(provider,ProtectedKeys) and provider.environment=='simulation','PROTECTED_SIMULATION_PROVIDER_REQUIRED')
        profile_sha=SHA(json.dumps(p,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode('utf-8'))
        with open(provider.module_path,'rb') as f:module_sha=hashlib.file_digest(f,'sha256').hexdigest()
        intent=(request_id,scope.egs,profile_sha,SHA(provider.token_serial),module_sha)
        old=db.execute('SELECT * FROM prep_intent WHERE request_id=? OR egs=?',(request_id,scope.egs)).fetchall()
        require(old==[intent],'EXACT_ARCHIVED_INTENT_REQUIRED')
        key=db.execute('SELECT spki_sha FROM prep_key WHERE request_id=?',(request_id,)).fetchone()
        saved=db.execute('SELECT csr_sha FROM prep_csr WHERE request_id=?',(request_id,)).fetchone()
        require(key is not None and saved is not None,'COMPLETED_ARCHIVED_CSR_REQUIRED')
        public=provider.public(scope,'p11:'+provider._id(scope,request_id).hex())
        require(SHA(public)==key[0],'ARCHIVED_KEY_MISMATCH')
        der=_read_private(self.directory/(request_id+'.csr.der'),32768)
        proof=_verify_local(der,public,p)
        require(proof['csrSha256']==saved[0],'ARCHIVED_CSR_HASH_MISMATCH')
        binding=db.execute('SELECT anchor_sha FROM initial_anchor_binding').fetchone()
        require(binding and binding[0]==self.anchor.identity,'INDEPENDENT_ANCHOR_BINDING_DIFFERS')
        marker=self.anchor.marker(request_id,egs_sha=SHA(scope.egs.encode('ascii')),csr_sha=SHA(der),spki_sha=SHA(public),module_sha=module_sha,token_sha=SHA(provider.token_serial),profile_sha=profile_sha)
        return der,public,marker
    def _result(self,db,request_id):
        observation=db.execute('SELECT status,classification,raw_sha,certificate_sha,request_id_sha,observed_at FROM initial_observation WHERE request_id=?',(request_id,)).fetchone()
        dispatch=db.execute('SELECT dispatched_at FROM initial_dispatch WHERE request_id=?',(request_id,)).fetchone()
        result={'classification':'INITIAL_OUTCOME_UNKNOWN_HOLD' if dispatch else 'LOCAL_ARCHIVED_CSR_READY','http_status':None,
                'raw_sha':None,'certificate_sha':None,'request_id_sha':None}
        if observation:
            status,classification,raw_sha,cert_sha,id_sha,_=observation
            if raw_sha:
                try:require(SHA(_read_private(self.directory/(request_id+'.response.quarantine'),LIMIT))==raw_sha,'QUARANTINE_HASH_MISMATCH')
                except Exception:classification='QUARANTINE_INTEGRITY_HOLD'
            result={'classification':classification,'http_status':status,'raw_sha':raw_sha,'certificate_sha':cert_sha,'request_id_sha':id_sha}
        return {**result,'environment':'simulation','officialCertificateVerified':False,'officialProfileVerified':False,'usableCredential':False,'transmissionEnabled':False,'productionEnabled':False}
    def _one(self,provider,scope,request_id,profile,confirm,otp_source,sender):
        # Only called from explicit synthetic fixture path. No live caller.
        with self._tx() as db:
            der,public,marker=self._bound_archive(db,provider,scope,request_id,profile)
            prior=self._result(db,request_id)
            try:anchored=self.anchor.inspect(marker)
            except (AnchorError,OSError):anchored='PARTIAL_OR_MISMATCH'
            dispatched=db.execute('SELECT csr_sha,spki_sha FROM initial_dispatch WHERE request_id=?',(request_id,)).fetchone()
            if dispatched:
                if anchored!='MATCHED' or dispatched!=(SHA(der),SHA(public)):
                    return {**prior,'classification':'INDEPENDENT_ANCHOR_INTEGRITY_HOLD'}
                return prior
            if anchored!='ABSENT':
                return {**prior,'classification':'EXTERNAL_DISPATCH_ANCHOR_HOLD'}
            if prior['classification']!='LOCAL_ARCHIVED_CSR_READY':return prior
            path=self.directory/(request_id+'.response.quarantine')
            require(not path.exists() and not path.is_symlink(),'UNEXPECTED_QUARANTINE_HOLD')
            try:confirmed=confirm()
            except Exception:raise OperatorError('LOCAL_CONFIRMATION_UNAVAILABLE') from None
            require(confirmed=='SIMULATION ONLY','SIMULATION_CONFIRMATION_REQUIRED')
            try:otp=otp_source()
            except Exception:raise OperatorError('LOCAL_OTP_UNAVAILABLE') from None
            require(type(otp) is str and re.fullmatch(r'[0-9]{6}',otp),'OTP_FORMAT_INVALID')
            # Independent filesystem marker is durable BEFORE vault dispatch;
            # if vault is restored, it still prevents sending again.
            try:self.anchor.claim(marker)
            except (AnchorError,OSError):
                return {**prior,'classification':'EXTERNAL_DISPATCH_ANCHOR_HOLD'}
            db.execute('INSERT INTO initial_dispatch(request_id,csr_sha,spki_sha) VALUES(?,?,?)',(request_id,SHA(der),SHA(public)))
        # Dispatch is committed; no transaction during external exchange.
        try:obs=sender(der,otp)
        except Exception:obs=Observation(None,False,None)
        finally:del otp
        result={'classification':'INITIAL_OUTCOME_UNKNOWN_HOLD','certificate_sha':None,'request_id_sha':None}
        raw_sha=None
        if not isinstance(obs,Observation):obs=Observation(None,False,None)
        if obs.raw is not None and type(obs.raw) is bytes and 0<len(obs.raw)<=LIMIT:
            # Exact raw response is confined to the private vault quarantine;
            # no usable credentials are constructed or returned.
            fd=os.open(path,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600)
            try:
                with os.fdopen(fd,'wb',closefd=False) as f:f.write(obs.raw);f.flush();os.fsync(f.fileno())
            finally:os.close(fd)
            df=os.open(self.directory,os.O_RDONLY|os.O_DIRECTORY)
            try:os.fsync(df)
            finally:os.close(df)
            raw_sha=SHA(obs.raw)
            if obs.json_media is True:
                try:body=json.loads(obs.raw.decode('utf-8','strict'),object_pairs_hook=unique_object);result=_classify(obs.status,body,public)
                except Exception:pass
        status=obs.status if type(obs.status) is int and 100<=obs.status<=599 else None
        del obs
        with self._tx() as db:
            # A completed observation cannot be changed or adopted blindly.
            db.execute('INSERT INTO initial_observation(request_id,status,classification,raw_sha,certificate_sha,request_id_sha) VALUES(?,?,?,?,?,?)',(request_id,status,result['classification'],raw_sha,result['certificate_sha'],result['request_id_sha']))
            return self._result(db,request_id)
    def fixture_issue(self,provider,scope,request_id,profile,*,isolated_test=False,confirm=None,otp_source=None,sender=None):
        validated_profile(scope,profile,isolated_test=isolated_test)
        require(callable(confirm) and callable(otp_source) and callable(sender),'EXPLICIT_SYNTHETIC_FIXTURE_REQUIRED')
        return self._one(provider,scope,request_id,profile,confirm,otp_source,sender)
    def live_issue(self,*args,**kwargs):
        _live_review_gate()
