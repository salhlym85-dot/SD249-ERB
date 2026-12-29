"""Reviewed-candidate native standard compliance path; hard-disabled for live.

The authority FAQ p76 permits platform-issued Compliance CSID as scoped API
credential; its CA issuer trust remains unverified. Only exact Simulation
compliance invoice endpoint may receive it. No OTP, signing, PCSID, production
or redirect. Actual authorization requires separately reviewed operator
activation, with a local confirmation and native host/recovery proof.
"""
import http.client
import re
import ssl
import json
import sys
from simulation_compliance_probe import HOST,LIMIT,Observation,_hard_deadline
from simulation_standard_journal import PATH,TYPES,Request,StandardJournal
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
    ctx=ssl.create_default_context()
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

def _operator_confirmation(document_type):
    require(sys.stdin.isatty() and sys.stderr.isatty(),'OPERATOR_TTY_REQUIRED')
    require(input('Type SIMULATION '+document_type+' ONLY to confirm this single capability check: ')=='SIMULATION '+document_type+' ONLY',
            'SCOPED_OPERATOR_CONFIRMATION_REQUIRED')

def _activation_gate():
    # Future review must wire tested, protected operator entry with actual
    # independently checked local runtime/document generator and approved
    # post-response backup. No flag, env var or user argument overrides it.
    raise OperatorError('SCOPED_STANDARD_OPERATOR_ACTIVATION_REVIEW_REQUIRED')

def _candidate(host_config,operator_config,anchor_dir,recovery_root,expected_initial,document_type,
               runtime,seller,expected_seller_sha):
    _activation_gate()
    require(document_type in TYPES,'STANDARD_CAPABILITY_ONLY')
    require(type(runtime) is Runtime and runtime.owner==0,'LOCAL_PINNED_ROOT_OWNED_BUILDER_REQUIRED')
    _windows_security()
    provider,scope,request,profile,directory=_host(host_config,operator_config)
    anchor=DispatchAnchor(anchor_dir,directory)
    journal=StandardJournal(directory,anchor=anchor)
    facts=journal.observe(provider,scope,request,profile)
    _exact_receipt(facts,expected_initial)
    recovery=verify_post_csid_recovery(host_config,operator_config,recovery_root,scope,request,facts['spkiSha256'],
        facts['responseSha256'],facts['certificateSha256'],facts['requestIdSha256'])
    require(recovery['status']=='LOCAL_POST_CSID_ENCRYPTED_COPY_VERIFIED','POST_CSID_RECOVERY_REQUIRED')
    require(recovery['encryptedImageSha256']!=facts['initialEncryptedBackupSha256'],'DISTINCT_POST_CSID_BACKUP_REQUIRED')
    approved=validate_seller(seller,profile,expected_seller_sha)
    suite_path=directory/(request+'.std-suite.quarantine')
    if suite_path.exists() or suite_path.is_symlink():
        candidate=json.loads(_read_private(suite_path,1000000).decode('ascii'),object_pairs_hook=unique_object)
    else:
        with journal._db() as db:
            require(not db.execute('SELECT 1 FROM std_suite WHERE request_id=?',(request,)).fetchone(),'MISSING_STANDARD_SUITE_ARCHIVE_HOLD')
        candidate=runtime.generate(approved,profile,expected_seller_sha)
    def verify_builder(value):
        return runtime.verify(value,approved,profile,expected_seller_sha)
    journal._prepare(provider,scope,request,profile,candidate,verify_builder,fixture_only=False)
    # Do not prompt for OTP or regenerate credentials. Prompt one narrow
    # capability check only, then durable anchor/dispatch is committed before
    # the fixed native transport callback. No automatic retry.
    def sender(wire):
        _windows_security();_no_core_and_lock_memory()
        _,_,_,receipt=verify_recovery_image(host_config,recovery_root)
        require(receipt['encryptedImageSha256']==recovery['encryptedImageSha256'],'POST_CSID_RECOVERY_CHANGED_HOLD')
        # Journal already has exact immutable capability dispatch and anchor.
        return _exchange(wire,http.client.HTTPSConnection)
    return journal._step(provider,scope,request,profile,document_type,verify_builder,sender,fixture_only=False,confirm=_operator_confirmation)
