"""Reviewed local operator-only native Simulation standard compliance path.

The authority FAQ p76 permits platform-issued Compliance CSID as scoped API
credential; its CA issuer trust remains unverified. Only exact Simulation
compliance invoice endpoint may receive it. No OTP, signing, PCSID, production
or redirect. Requires verified native host/recovery proof and one actual
operator confirmation for the exact three isolated capability checks.
"""
import http.client
import re
import ssl
import json
import sys
import os
import stat
from pathlib import Path
from simulation_compliance_probe import HOST,LIMIT,Observation,_hard_deadline
from simulation_standard_journal import PATH,TYPES,Request,StandardJournal,HOLD,_strict_pass
from simulation_operator_cli import require,_host,_no_core_and_lock_memory,OperatorError,_read_private
from simulation_dispatch_anchor import DispatchAnchor
from simulation_live_operator import _windows_security
from simulation_post_csid_recovery import verify_post_csid_recovery
from simulation_operator_recovery import verify_recovery_image
from simulation_standard_runtime import Runtime,validate_seller
from simulation_host_preflight import unique_object

def _exchange(wire,connection_factory):
    require(isinstance(wire,Request) and wire.path==PATH and set(wire.headers)=={
        'Content-Type','Accept','Accept-Version','Accept-Language','Authorization','Connection','Accept-Encoding'}
        and wire.headers['Content-Type']=='application/json' and wire.headers['Accept']=='application/json'
        and wire.headers['Accept-Version']=='V2' and wire.headers['Accept-Language']=='en' and
        re.fullmatch(r'Basic [A-Za-z0-9+/=]+',wire.headers['Authorization']) and wire.headers['Connection']=='close'
        and wire.headers['Accept-Encoding']=='identity' and type(wire.body) is bytes and 0<len(wire.body)<400000,
        'EXACT_SCOPED_COMPLIANCE_WIRE_REQUIRED')
    # Fixed OS trust bundle prevents env override or SSLKEYLOGFILE side
    # effect; no external CA paths or TLS options supplied by callers.
    ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.load_verify_locations(cafile="/etc/ssl/certs/ca-certificates.crt")
    ctx.minimum_version=ssl.TLSVersion.TLSv1_2
    require(ctx.check_hostname and ctx.verify_mode==ssl.CERT_REQUIRED,'TLS_VERIFY_REQUIRED')
    conn=None;status=None
    try:
        with _hard_deadline(25):
            conn=connection_factory(HOST,443,timeout=10,context=ctx)
            conn.request('POST',PATH,body=wire.body,headers=wire.headers)
            response=conn.getresponse();status=response.status
            if type(status) is not int or not 100<=status<=599:return Observation(None,False,None)
            if status not in (200,202,400):return Observation(status,False,None)
            if response.getheader('Content-Encoding','identity').lower()!='identity':return Observation(status,False,None)
            if not re.fullmatch(r'application/json(?:\s*;.*)?',response.getheader('Content-Type',''),re.I):return Observation(status,False,None)
            declared=response.getheader('Content-Length')
            if declared is not None and (not re.fullmatch(r'[0-9]+',declared) or len(declared)>8 or int(declared)>LIMIT):return Observation(status,False,None)
            chunks=[];total=0
            while True:
                chunk=response.read(min(8192,LIMIT+1-total))
                if not chunk:break
                total+=len(chunk)
                if total>LIMIT:return Observation(status,False,None)
                chunks.append(chunk)
            if declared is not None and total!=int(declared):return Observation(status,False,None)
            return Observation(status,True,b''.join(chunks) if total else None)
    except Exception:return Observation(status,False,None)
    finally:
        if conn is not None:
            try:conn.close()
            except Exception:pass

def _exact_receipt(facts,expected):
    require(type(expected) is dict and set(expected)=={'responseSha256','certificateSha256','requestIdSha256','spkiSha256','csrSha256','anchorSha256'}
            and all(type(v) is str and re.fullmatch(r'[0-9a-f]{64}',v) for v in expected.values())
            and all(facts.get(k)==v for k,v in expected.items())
            and facts['scopedSimulationOpaqueCredentialCandidate'] and not facts['independentIssuerTrustVerified'],
            'REVIEWED_EXACT_SCOPED_INITIAL_RECEIPT_REQUIRED')

def _operator_confirmation():
    require(sys.stdin.isatty() and sys.stderr.isatty(),'OPERATOR_TTY_REQUIRED')
    text='Type SIMULATION STANDARD CHECKS ONLY to confirm the three isolated capability checks (388,383,381): '
    require(input(text)=='SIMULATION STANDARD CHECKS ONLY','SCOPED_OPERATOR_CONFIRMATION_REQUIRED')

def _system_tls_preflight():
    p=Path('/etc/ssl/certs/ca-certificates.crt')
    require(p.resolve(strict=True)==p,'SYSTEM_TLS_TRUST_PATH_MUST_BE_CANONICAL')
    for parent in p.parents:
        info=parent.lstat()
        require(stat.S_ISDIR(info.st_mode) and info.st_uid==0 and not info.st_mode&0o022,'SYSTEM_TLS_TRUST_PATH_UNSAFE')
    info=p.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_uid==0 and not info.st_mode&0o022 and info.st_nlink==1,'SYSTEM_TLS_TRUST_BUNDLE_UNSAFE')
    require(not os.environ.get('SSLKEYLOGFILE'),'TLS_SESSION_LOGGING_FORBIDDEN')

def _redacted(typ,result):
    allowed={'classification','status','responseSha256','warnings','errors'}
    require(type(result) is dict and type(result.get('classification')) is str and re.fullmatch(r'[A-Z0-9_]{1,100}',result['classification']),'UNEXPECTED_STANDARD_RESULT')
    output={k:result[k] for k in allowed if k in result}
    if 'status' in output:require(output['status'] is None or type(output['status']) is int and 100<=output['status']<=599,'UNEXPECTED_STANDARD_RESULT')
    if 'responseSha256' in output:require(output['responseSha256'] is None or type(output['responseSha256']) is str and re.fullmatch(r'[0-9a-f]{64}',output['responseSha256']),'UNEXPECTED_STANDARD_RESULT')
    for field in ('warnings','errors'):
        if field in output:require(type(output[field]) is int and 0<=output[field]<=1000,'UNEXPECTED_STANDARD_RESULT')
    return {'documentType':typ,**output}

def _candidate(host_config,operator_config,anchor_dir,recovery_root,expected_initial,
               runtime,seller,expected_seller_sha,*,expected_post_backup_sha):
    # This is the only reviewed native series entry point. No sender option,
    # no URL, no production, no CLI flags or environment switches.
    require(type(runtime) is Runtime and runtime.owner==0,'LOCAL_PINNED_ROOT_OWNED_BUILDER_REQUIRED')
    require(type(expected_post_backup_sha) is str and re.fullmatch(r'[0-9a-f]{64}',expected_post_backup_sha),'EXPECTED_POST_RESPONSE_BACKUP_SHA_REQUIRED')
    _windows_security();_system_tls_preflight()
    provider,scope,request,profile,directory=_host(host_config,operator_config)
    require(os.getuid()!=0 and os.geteuid()==os.getuid(),'UNPRIVILEGED_LOCAL_OPERATOR_REQUIRED')
    anchor=DispatchAnchor(anchor_dir,directory)
    require(anchor.independent_filesystem and not anchor.isolated_test,'REAL_INDEPENDENT_NATIVE_ANCHOR_REQUIRED')
    journal=StandardJournal(directory,anchor=anchor)
    facts=journal.observe(provider,scope,request,profile)
    _exact_receipt(facts,expected_initial)
    recovery=verify_post_csid_recovery(host_config,operator_config,recovery_root,scope,request,facts['spkiSha256'],
        facts['responseSha256'],facts['certificateSha256'],facts['requestIdSha256'])
    require(recovery['status']=='LOCAL_POST_CSID_ENCRYPTED_COPY_VERIFIED' and recovery['encryptedImageSha256']==expected_post_backup_sha
            and all(recovery.get(k)==facts[v] for k,v in (('rawSha256','responseSha256'),('certificateSha256','certificateSha256'),('requestIdSha256','requestIdSha256'),('spkiSha256','spkiSha256'))),
            'EXACT_POST_CSID_RECOVERY_REQUIRED')
    require(recovery['encryptedImageSha256']!=facts['initialEncryptedBackupSha256'],'DISTINCT_POST_CSID_BACKUP_REQUIRED')
    approved=validate_seller(seller,profile,expected_seller_sha)
    suite_path=directory/(request+'.std-suite.quarantine')
    if suite_path.exists() or suite_path.is_symlink():
        candidate=json.loads(_read_private(suite_path,1000000).decode('ascii'),object_pairs_hook=unique_object)
    else:
        with journal._db() as db:
            require(not db.execute('SELECT 1 FROM std_suite WHERE request_id=?',(request,)).fetchone(),'MISSING_STANDARD_SUITE_ARCHIVE_HOLD')
        journal.require_no_native_slots(scope)
        candidate=runtime.generate(approved,profile,expected_seller_sha)
    def verify_builder(value):
        return runtime.verify(value,approved,profile,expected_seller_sha)
    journal._prepare(provider,scope,request,profile,candidate,verify_builder,fixture_only=False)
    # One TTY confirmation authorizes exactly this pre-reviewed series. A
    # replay never requests input for an already claimed slot. Each step
    # separately commits durable external slot + vault dispatch before HTTP.
    confirmed=False
    def confirm(document_type):
        nonlocal confirmed
        require(document_type in TYPES,'STANDARD_CAPABILITY_ONLY')
        if not confirmed:
            _operator_confirmation()
            confirmed=True
    checks=[]
    for document_type in TYPES:
        def sender(wire):
            _windows_security();_system_tls_preflight();_no_core_and_lock_memory()
            _,_,_,receipt=verify_recovery_image(host_config,recovery_root)
            require(receipt['encryptedImageSha256']==expected_post_backup_sha,'POST_CSID_RECOVERY_CHANGED_HOLD')
            journal.require_native_dispatch(provider,scope,request,profile,document_type,wire)
            return _exchange(wire,http.client.HTTPSConnection)
        try:
            result=journal._step(provider,scope,request,profile,document_type,verify_builder,sender,fixture_only=False,confirm=confirm)
            checks.append(_redacted(document_type,result))
            if not _strict_pass(result):break
        except OperatorError as exc:
            # Only application-generated uppercase hold codes may be shown.
            code=str(exc)
            checks.append({'documentType':document_type,'classification':code if re.fullmatch(r'[A-Z0-9_]{1,100}',code) else 'STANDARD_CHECK_BLOCKED_HOLD'})
            break
        except Exception:
            checks.append({'documentType':document_type,'classification':'STANDARD_CHECK_BLOCKED_HOLD'})
            break
    complete=len(checks)==3 and all(_strict_pass(r) for r in checks)
    return {'environment':'simulation','classification':'SIMULATION_STANDARD_CHECKS_ALL_PASS_CANDIDATE' if complete else 'SIMULATION_STANDARD_CHECKS_HELD',
            'checks':checks,'initialResponseSha256':facts['responseSha256'],'postBackupSha256':expected_post_backup_sha,
            'independentIssuerTrustVerified':False,'pcsidIssued':False,'clearanceVerified':False,**HOLD}
