"""Disabled-by-default, loopback-only authenticated LOCAL CSR proof bridge.

Trusted host code supplies fixed plans, a real ProviderSet, private state
directory, and TLS files. No arbitrary signing/subject/handle input, no
production scope, no real ZATCA CSR or credentials. No public listener.
"""
import asyncio
import base64
import contextlib
import fcntl
import hashlib
import json
import logging
import os
import re
import sqlite3
import ssl
import stat
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from aiohttp import web
from asn1crypto import algos, csr, keys, pem, x509
from cryptography import x509 as crypto_x509
from cryptography.hazmat.primitives import serialization
from provider import Scope, ProviderSet

MAX_BODY=2048
MAX_PUBLIC_DER=16384
GENERIC_NAME='SYNTHETIC NON-ZATCA CSR'
KIND='LOCAL_GENERIC_CSR_PROOF_ONLY'
ROUTE='/v1/local-csr-proof'
class BridgeError(RuntimeError): pass

def sha(value):
    return hashlib.sha256(value).hexdigest()

def _uuid(value):
    if not isinstance(value,str):raise BridgeError('invalid request ID')
    try: parsed=uuid.UUID(value)
    except ValueError:raise BridgeError('invalid request ID') from None
    if parsed.version!=4 or str(parsed)!=value:raise BridgeError('invalid request ID')
    return value

@dataclass(frozen=True)
class Plan:
    environment: str
    egs_id: str
    request_id: str
    client_fingerprint: str
    def __post_init__(self):
        Scope(self.environment,self.egs_id)
        _uuid(self.request_id)
        if not isinstance(self.client_fingerprint,str) or not re.fullmatch(r'[0-9a-f]{64}',self.client_fingerprint):
            raise BridgeError('exact client certificate fingerprint required')

def _owner_directory(path):
    path=Path(path)
    path.mkdir(mode=0o700,exist_ok=True)
    st=path.lstat()
    if not stat.S_ISDIR(st.st_mode) or st.st_uid!=os.getuid() or st.st_mode&0o077:
        raise BridgeError('private state directory required')
    return path.resolve(strict=True)

def _private_file(path):
    st=Path(path).lstat()
    if not stat.S_ISREG(st.st_mode) or st.st_uid!=os.getuid() or st.st_mode&0o077:
        raise BridgeError('owner-only regular file required')

def _create_private_file(path):
    try:
        fd=os.open(path,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600)
    except FileExistsError:
        _private_file(path)
    else:
        os.close(fd)
        _private_file(path)

def tls_context(*,ca_certificate,server_certificate,server_key):
    _private_file(server_key)
    ctx=ssl.create_default_context(ssl.Purpose.CLIENT_AUTH,cafile=str(ca_certificate))
    ctx.minimum_version=ssl.TLSVersion.TLSv1_2
    ctx.verify_mode=ssl.CERT_REQUIRED
    ctx.load_cert_chain(str(server_certificate),str(server_key))
    return ctx

def _der_proof(provider,scope,key):
    spki=key['spki']
    info=csr.CertificationRequestInfo({
        'version':'v1','subject':x509.Name.build({'common_name':GENERIC_NAME}),
        'subject_pk_info':keys.PublicKeyInfo.load(spki,strict=True),'attributes':[]})
    signature=provider.sign_digest(scope,key['handle'],hashlib.sha256(info.dump()).digest())
    return csr.CertificationRequest({
        'certification_request_info':info,
        'signature_algorithm':algos.SignedDigestAlgorithm({'algorithm':'sha256_ecdsa'}),
        'signature':signature}).dump()

def _verify_proof(der,spki):
    if not isinstance(der,bytes) or not isinstance(spki,bytes) or not 0<len(der)<=MAX_PUBLIC_DER or not 0<len(spki)<=1024:
        raise BridgeError('invalid public proof size')
    signed=csr.CertificationRequest.load(der,strict=True)
    info=signed['certification_request_info']
    if (signed.dump()!=der or info['version'].native!='v1' or
        info['subject'].dump()!=x509.Name.build({'common_name':GENERIC_NAME}).dump() or
        len(info['attributes'])!=0 or signed['signature_algorithm']['algorithm'].native!='sha256_ecdsa' or
        info['subject_pk_info'].dump()!=spki or
        info['subject_pk_info']['algorithm']['algorithm'].native!='ec' or
        info['subject_pk_info']['algorithm']['parameters'].native!='secp256k1'):
        raise BridgeError('proof is not the fixed local candidate')
    verified=crypto_x509.load_der_x509_csr(der)
    if not verified.is_signature_valid or verified.public_key().public_bytes(serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo)!=spki:
        raise BridgeError('invalid public proof signature')

class ProofStore:
    """Public-only immutable start/receipt on trusted disk; no secret or PIN."""
    def __init__(self,directory):
        self.directory=_owner_directory(directory)
        self.path=self.directory/'local-proof.sqlite'
        self.lock=self.directory/'local-proof.lock'
        _create_private_file(self.path)
        _create_private_file(self.lock)
        with self._locked(),self._db() as db:
            db.executescript("""
            CREATE TABLE IF NOT EXISTS requests(
              request_id TEXT PRIMARY KEY, environment TEXT NOT NULL
              CHECK(environment IN ('sandbox','simulation')), egs_id TEXT NOT NULL,
              client_fingerprint TEXT NOT NULL, token_fingerprint TEXT NOT NULL, module_fingerprint TEXT NOT NULL,
              UNIQUE(environment,egs_id));
            CREATE TABLE IF NOT EXISTS receipts(
              request_id TEXT PRIMARY KEY REFERENCES requests(request_id),
              key_handle TEXT NOT NULL, spki BLOB NOT NULL, csr BLOB NOT NULL,
              spki_sha TEXT NOT NULL, csr_sha TEXT NOT NULL);
            """)
            for table in ('requests','receipts'):
                for op in ('UPDATE','DELETE'):
                    db.execute(f"CREATE TRIGGER IF NOT EXISTS {table}_no_{op.lower()} BEFORE {op} ON {table} BEGIN SELECT RAISE(ABORT,'immutable local proof'); END")
            db.execute("""CREATE TRIGGER IF NOT EXISTS requests_no_replace BEFORE INSERT ON requests
                WHEN EXISTS(SELECT 1 FROM requests r WHERE r.request_id=NEW.request_id OR
                    (r.environment=NEW.environment AND r.egs_id=NEW.egs_id))
                BEGIN SELECT RAISE(ABORT,'immutable local proof request'); END""")
            db.execute("""CREATE TRIGGER IF NOT EXISTS receipts_no_replace BEFORE INSERT ON receipts
                WHEN EXISTS(SELECT 1 FROM receipts r WHERE r.request_id=NEW.request_id)
                BEGIN SELECT RAISE(ABORT,'immutable local proof receipt'); END""")
    @contextlib.contextmanager
    def _locked(self):
        fd=os.open(self.lock,os.O_RDWR|os.O_NOFOLLOW)
        try:
            st=os.fstat(fd)
            if not stat.S_ISREG(st.st_mode) or st.st_uid!=os.getuid() or st.st_mode&0o077:
                raise BridgeError('private state lock required')
            deadline=time.monotonic()+2
            while True:
                try:fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB);break
                except BlockingIOError:
                    if time.monotonic()>=deadline:raise BridgeError('provider busy') from None
                    time.sleep(0.02)
            yield
        finally:
            os.close(fd)
    @contextlib.contextmanager
    def _db(self):
        _private_file(self.path)
        db=sqlite3.connect(self.path,timeout=2,isolation_level=None)
        db.row_factory=sqlite3.Row
        try:
            db.execute('PRAGMA foreign_keys=ON')
            db.execute('PRAGMA synchronous=FULL')
            yield db
        finally:
            db.close()
    def prove(self,plan,provider):
        scope=Scope(plan.environment,plan.egs_id)
        with open(provider.module_path,'rb') as module:
            module_fingerprint=hashlib.file_digest(module,'sha256').hexdigest()
        identity=(plan.request_id,plan.environment,plan.egs_id,plan.client_fingerprint,sha(provider.token_serial),module_fingerprint)
        expected_handle='p11:'+provider._id(scope,plan.request_id).hex()
        # Private file lock covers startup, key operation and receipt. A
        # crashed process releases it; the immutable request was autocommitted
        # BEFORE native token generation. No response until receipt commits.
        with self._locked(),self._db() as db:
            old=db.execute('SELECT * FROM requests WHERE request_id=?',(plan.request_id,)).fetchone()
            if old is None:
                if db.execute('SELECT request_id FROM requests WHERE environment=? AND egs_id=?',(plan.environment,plan.egs_id)).fetchone():
                    raise BridgeError('existing scope requires reconciliation')
                db.execute('INSERT INTO requests VALUES(?,?,?,?,?,?)',identity)
            elif tuple(old)!=identity:
                raise BridgeError('request identity differs')
            receipt=db.execute('SELECT * FROM receipts WHERE request_id=?',(plan.request_id,)).fetchone()
            if receipt is None:
                key=provider.generate(scope,plan.request_id)
                if key['handle']!=expected_handle:raise BridgeError('token key request differs')
                spki=provider.public(scope,key['handle'])
                if spki!=key['spki']:raise BridgeError('token public association differs')
                der=_der_proof(provider,scope,key)
                _verify_proof(der,spki)
                db.execute('INSERT INTO receipts VALUES(?,?,?,?,?,?)',(plan.request_id,key['handle'],spki,der,sha(spki),sha(der)))
            else:
                spki=receipt['spki'];der=receipt['csr']
                if receipt['key_handle']!=expected_handle or sha(spki)!=receipt['spki_sha'] or sha(der)!=receipt['csr_sha']:
                    raise BridgeError('stored proof integrity differs')
                # A finished request NEVER regenerates a missing token key.
                if provider.public(scope,receipt['key_handle'])!=spki:
                    raise BridgeError('stored token key differs')
                _verify_proof(der,spki)
            return {'version':1,'kind':KIND,'environment':plan.environment,'egsId':plan.egs_id,'requestId':plan.request_id,
                    'spkiDer':base64.b64encode(spki).decode('ascii'),'csr':base64.b64encode(pem.armor('CERTIFICATE REQUEST',der)).decode('ascii'),
                    'publicKeyFingerprint':sha(spki),'csrDerSha256':sha(der),'officialProfileVerified':False,'productionEnabled':False}

def _json_object(pairs):
    obj={}
    for key,value in pairs:
        if key in obj:raise ValueError('duplicate field')
        obj[key]=value
    return obj

def build_app(*,enabled=False,providers=None,plans=(),state_directory=None):
    if enabled is not True:raise BridgeError('local proof bridge disabled')
    if not isinstance(providers,ProviderSet):raise BridgeError('trusted token provider set required')
    if not isinstance(plans,(list,tuple)) or not plans or len(plans)>1000 or not all(isinstance(p,Plan) for p in plans):
        raise BridgeError('explicit approved proof plans required')
    plans=tuple(plans)
    by_scope={(p.environment,p.egs_id):p for p in plans}
    if len(by_scope)!=len(plans) or len({p.request_id for p in plans})!=len(plans):
        raise BridgeError('one unique approved request per scope required')
    for p in plans:providers.scoped(Scope(p.environment,p.egs_id))
    store=ProofStore(state_directory)
    logger=logging.Logger('sumou-local-proof-redacted');logger.addHandler(logging.NullHandler());logger.propagate=False
    app=web.Application(logger=logger,client_max_size=MAX_BODY,client_max_fields=32)
    active=asyncio.Lock()
    def reply(status,message):
        return web.json_response({'error':message},status=status,headers={'Cache-Control':'no-store'})
    async def handler(request):
        # TLS handshake must validate CA trust AND exact leaf cert pin. No
        # header-supplied identity is consulted, even from a proxy.
        transport=request.transport
        peer=transport.get_extra_info('ssl_object') if transport else None
        cert=peer.getpeercert(binary_form=True) if peer else None
        fingerprint=sha(cert) if cert else None
        if not fingerprint or not any(p.client_fingerprint==fingerprint for p in plans):return reply(403,'DENIED')
        if request.method!='POST' or request.raw_path!=ROUTE:return reply(404,'NOT_FOUND')
        if request.content_type!='application/json' or request.content_length is None or not 0<request.content_length<=MAX_BODY or 'Transfer-Encoding' in request.headers or 'Content-Encoding' in request.headers:
            return reply(400,'INVALID_REQUEST')
        try:
            raw=await asyncio.wait_for(request.read(),timeout=2)
            data=json.loads(raw.decode('utf-8','strict'),object_pairs_hook=_json_object)
            if not isinstance(data,dict) or set(data)!= {'environment','egsId','requestId'} or not all(isinstance(v,str) for v in data.values()):raise ValueError()
            scope=Scope(data['environment'],data['egsId']);request_id=_uuid(data['requestId'])
        except Exception:return reply(400,'INVALID_REQUEST')
        plan=by_scope.get((scope.environment,scope.egs))
        if not plan or plan.client_fingerprint!=fingerprint or plan.request_id!=request_id:return reply(403,'DENIED')
        if active.locked():return reply(503,'PROVIDER_BUSY')
        async with active:
            try:
                # Native operation may outlive client timeout. Never start
                # another request while it runs; receipt commits before any
                # success response. Host supervision remains required.
                result=await asyncio.to_thread(store.prove,plan,providers.scoped(scope))
                return web.json_response(result,headers={'Cache-Control':'no-store'})
            except Exception:return reply(503,'PROOF_UNAVAILABLE')
    app.router.add_route('*','/{tail:.*}',handler)
    return app

async def start_loopback(*,enabled=False,providers=None,plans=(),state_directory=None,context=None,port=0):
    # No public bind option, no CLI auto-start. A deployed interface requires
    # explicit reviewed host/network configuration beyond this local proof.
    if enabled is not True:raise BridgeError('local proof bridge disabled')
    if not isinstance(context,ssl.SSLContext) or context.verify_mode!=ssl.CERT_REQUIRED or context.minimum_version<ssl.TLSVersion.TLSv1_2:
        raise BridgeError('validated mTLS context required')
    app=build_app(enabled=enabled,providers=providers,plans=plans,state_directory=state_directory)
    runner=web.AppRunner(app,access_log=None,logger=app.logger,handler_cancellation=False,keepalive_timeout=3,max_line_size=4096,max_field_size=4096)
    await runner.setup()
    try:
        site=web.TCPSite(runner,'127.0.0.1',port,ssl_context=context,backlog=16)
        await site.start()
    except BaseException:
        await runner.cleanup();raise
    return runner,runner.addresses[0][1]
