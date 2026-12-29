"""Guarded native Simulation PCSID candidate only; no production or clearance.
The production/csids path is the documented certificate type, under Simulation.
No user-supplied sender/URL, no OTP or retry.
"""
import http.client,json,os,re,ssl,sys
from simulation_compliance_probe import HOST,LIMIT,Observation,_hard_deadline
from simulation_operator_cli import require,_host,_no_core_and_lock_memory
from simulation_dispatch_anchor import DispatchAnchor
from simulation_live_operator import _windows_security
from simulation_standard_operator import _system_tls_preflight,_exact_receipt
from simulation_standard_runtime import Runtime,validate_seller
from simulation_operator_recovery import verify_recovery_image
from simulation_post_compliance_recovery import verify_post_compliance_recovery
from simulation_pcsid_journal import PcsidJournal,Request,PATH,_valid_digest,_check_map,HOLD
from simulation_host_preflight import unique_object

def _exchange(wire,connection_factory):
    require(isinstance(wire,Request) and wire.path==PATH and set(wire.headers)=={
        'Content-Type','Accept','Accept-Version','Accept-Language','Authorization','Connection','Accept-Encoding'}
        and wire.headers['Content-Type']=='application/json' and wire.headers['Accept']=='application/json'
        and wire.headers['Accept-Version']=='V2' and wire.headers['Accept-Language']=='en' and
        re.fullmatch(r'Basic [A-Za-z0-9+/=]+',wire.headers['Authorization']) and wire.headers['Connection']=='close'
        and wire.headers['Accept-Encoding']=='identity' and type(wire.body) is bytes and 0<len(wire.body)<100,
        'EXACT_SIMULATION_PCSID_WIRE_REQUIRED')
    body=json.loads(wire.body.decode('ascii'),object_pairs_hook=unique_object)
    require(type(body) is dict and set(body)=={'compliance_request_id'} and type(body['compliance_request_id']) is str and re.fullmatch(r'[1-9][0-9]{0,15}',body['compliance_request_id']) and int(body['compliance_request_id'])<=9007199254740991,'EXACT_SIMULATION_PCSID_REQUEST_BODY_REQUIRED')
    del body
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
            if status not in (200,400,401,406,500):return Observation(status,False,None)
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


def _operator_confirmation():
    require(sys.stdin.isatty() and sys.stderr.isatty(),'OPERATOR_TTY_REQUIRED')
    require(input('Type SIMULATION PCSID ONLY for the single Simulation credential request: ')=='SIMULATION PCSID ONLY','SCOPED_PCSID_CONFIRMATION_REQUIRED')

def _candidate(host_config,operator_config,anchor_dir,recovery_root,expected_initial,
    runtime,seller,expected_seller_sha,*,expected_checks,expected_post_csid_backup_sha,expected_post_compliance_backup_sha):
    require(type(runtime) is Runtime and runtime.owner==0,'LOCAL_PINNED_ROOT_OWNED_BUILDER_REQUIRED')
    _check_map(expected_checks)
    require(_valid_digest(expected_post_csid_backup_sha) and _valid_digest(expected_post_compliance_backup_sha) and expected_post_csid_backup_sha!=expected_post_compliance_backup_sha,'DISTINCT_EXPECTED_POST_COMPLIANCE_BACKUP_REQUIRED')
    _windows_security();_system_tls_preflight()
    provider,scope,request,profile,directory=_host(host_config,operator_config)
    require(os.getuid()!=0 and os.geteuid()==os.getuid(),'UNPRIVILEGED_LOCAL_OPERATOR_REQUIRED')
    anchor=DispatchAnchor(anchor_dir,directory)
    require(anchor.independent_filesystem and not anchor.isolated_test,'REAL_INDEPENDENT_NATIVE_ANCHOR_REQUIRED')
    journal=PcsidJournal(directory,anchor=anchor)
    facts=journal.observe(provider,scope,request,profile);_exact_receipt(facts,expected_initial)
    require(expected_post_compliance_backup_sha!=facts['initialEncryptedBackupSha256'],'DISTINCT_POST_COMPLIANCE_BACKUP_REQUIRED')
    approved=validate_seller(seller,profile,expected_seller_sha)
    def verify_builder(value):return runtime.verify(value,approved,profile,expected_seller_sha)
    proof=journal.completed_evidence(provider,scope,request,profile,expected_checks,verify_builder)
    recovery=verify_post_compliance_recovery(host_config,operator_config,recovery_root,scope,request,proof,expected_post_csid_backup_sha,expected_post_compliance_backup_sha)
    require(recovery=={'status':'LOCAL_POST_COMPLIANCE_ENCRYPTED_COPY_VERIFIED','encryptedImageSha256':expected_post_compliance_backup_sha,'suiteSha256':proof['suiteSha256'],'checks':proof['checks'],'completionSha256':proof['completionSha256'],'productionEnabled':False},'EXACT_POST_COMPLIANCE_RECOVERY_REQUIRED')
    def sender(wire):
        _windows_security();_system_tls_preflight();_no_core_and_lock_memory()
        _,_,_,receipt=verify_recovery_image(host_config,recovery_root)
        require(receipt['encryptedImageSha256']==expected_post_compliance_backup_sha,'POST_COMPLIANCE_BACKUP_CHANGED_HOLD')
        journal.require_native_dispatch(provider,scope,request,profile,expected_checks,verify_builder,proof['completionSha256'],expected_post_compliance_backup_sha,wire)
        return _exchange(wire,http.client.HTTPSConnection)
    result=journal._one(provider,scope,request,profile,expected_checks,verify_builder,proof['completionSha256'],expected_post_compliance_backup_sha,_operator_confirmation,sender)
    return {**result,'environment':'simulation','completionSha256':proof['completionSha256'],'postComplianceBackupSha256':expected_post_compliance_backup_sha,'pcsidIssuerChainVerified':False,**HOLD}
