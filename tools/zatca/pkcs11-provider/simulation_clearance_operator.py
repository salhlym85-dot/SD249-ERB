"""One locally authorized standard Simulation clearance *test*. Never approval.
The PCSID is Basic-auth only (SEC v1.2 §5); returned stamp trust remains gated.
No user-supplied endpoint/sender, production route, fallback, or automatic retry.
"""
import datetime as dt
import http.client,json,os,re,ssl,subprocess,sys
from pathlib import Path
from simulation_compliance_probe import HOST,Observation,_hard_deadline,SHA
from simulation_operator_cli import require,_host,_no_core_and_lock_memory,_read_private
from simulation_dispatch_anchor import DispatchAnchor
from simulation_live_operator import _windows_security
from simulation_standard_operator import _system_tls_preflight,_exact_receipt
from simulation_standard_runtime import Runtime,validate_seller,_safe,_digest,_json,SCHEMAS
from simulation_operator_recovery import verify_recovery_image
from simulation_post_pcsid_recovery import verify_post_pcsid_recovery
from simulation_clearance_candidate import _NativeClearanceJournal,PATH,LIMIT,FLAGS,_slot,_document,_wire
from simulation_standard_journal import Request,_canon
from simulation_pcsid_journal import _valid_digest
from simulation_operator_journal import _b64
from simulation_host_preflight import unique_object
SCRIPT='tools/zatca/simulation-clearance-document.mjs'

def _portal(path,digest,scope,expected):
    p=_safe(Path(path),owner=0)
    for parent in p.parents:_safe(parent,directory=True,owner=0)
    require(_valid_digest(digest) and p.stat().st_size<10000,'PINNED_PORTAL_EVIDENCE_REQUIRED')
    raw=p.read_bytes();require(SHA(raw)==digest,'PINNED_PORTAL_EVIDENCE_DIGEST_REQUIRED')
    v=json.loads(raw.decode('ascii'),object_pairs_hook=unique_object)
    require(type(v) is dict and set(v)=={'environment','status','egsSha256','certificateSha256','observedAtUtc','source','evidenceSha256'} and v['environment']=='simulation' and v['status']=='ACTIVE' and v['source']=='FATOORA_SIMULATION_PORTAL' and v['egsSha256']==SHA(scope.egs.encode('ascii')) and v['certificateSha256']==expected['certificateSha256'] and _valid_digest(v['evidenceSha256']),'ACTIVE_MATCHING_SIMULATION_DEVICE_PROOF_REQUIRED')
    require(type(v['observedAtUtc']) is str and re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ',v['observedAtUtc']),'EXACT_PORTAL_UTC_TIME_REQUIRED')
    when=dt.datetime.fromisoformat(v['observedAtUtc'].replace('Z','+00:00'))
    age=(dt.datetime.now(dt.timezone.utc)-when).total_seconds()
    require(0<=age<=3600,'FRESH_PORTAL_ACTIVE_EVIDENCE_REQUIRED')
    return {'credentialUse':'SIMULATION_BASIC_AUTH_ONLY','leafSha256':expected['certificateSha256'],'portalStatus':'ACTIVE','portalEvidenceSha256':digest,'captureSha256':v['evidenceSha256'],'officialAuthoritySourceVerified':False,'independentIssuerTrustVerified':False,'permitsClearance':False}

def _node(runtime,action,value):
    require(action in ('build','verify','associate'),'OFFLINE_CLEARANCE_ACTION_REQUIRED')
    runtime._verify();_safe(runtime.root/SCRIPT,owner=runtime.owner)
    _safe(runtime.root/'server/zatca-returned-artifact.js',owner=runtime.owner)
    env={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8','TZ':'Asia/Riyadh','HOME':'/nonexistent'}
    version=subprocess.run([str(runtime.node),'--version'],env=env,capture_output=True,timeout=10)
    require(version.returncode==0 and not version.stderr and version.stdout.decode('ascii').strip()==runtime.node_version,'NODE_VERSION_MISMATCH')
    raw=_json(value);require(len(raw)<4000000,'CLEARANCE_BUILDER_INPUT_TOO_LARGE')
    proc=subprocess.run([str(runtime.node),str(runtime.root/SCRIPT),str(runtime.root/SCHEMAS),action],input=raw,cwd=runtime.root,env=env,capture_output=True,timeout=30)
    require(proc.returncode==0 and not proc.stderr and 0<len(proc.stdout)<1000000,'CLEARANCE_BUILDER_FAILED')
    return json.loads(proc.stdout.decode('utf-8','strict'),object_pairs_hook=unique_object)

def _exchange(wire,connection_factory):
    require(isinstance(wire,Request) and wire.path==PATH and set(wire.headers)=={'Content-Type','Accept','Accept-Version','Accept-Language','Authorization','Clearance-Status','Connection','Accept-Encoding'} and wire.headers['Content-Type']=='application/json' and wire.headers['Accept']=='application/json' and wire.headers['Accept-Version']=='V2' and wire.headers['Accept-Language']=='en' and wire.headers['Clearance-Status']=='1' and wire.headers['Connection']=='close' and wire.headers['Accept-Encoding']=='identity' and re.fullmatch(r'Basic [A-Za-z0-9+/=]+',wire.headers['Authorization']) and type(wire.body) is bytes and 0<len(wire.body)<500000,'EXACT_SIMULATION_CLEARANCE_WIRE_REQUIRED')
    body=json.loads(wire.body.decode('ascii'),object_pairs_hook=unique_object)
    require(type(body) is dict and set(body)=={'invoiceHash','uuid','invoice'} and len(_b64(body['invoiceHash'],32))==32 and len(_b64(body['invoice'],250000))>0 and type(body['uuid']) is str and re.fullmatch(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}',body['uuid']),'EXACT_SIMULATION_CLEARANCE_BODY_REQUIRED');del body
    ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT);ctx.load_verify_locations(cafile='/etc/ssl/certs/ca-certificates.crt');ctx.minimum_version=ssl.TLSVersion.TLSv1_2
    require(ctx.check_hostname and ctx.verify_mode==ssl.CERT_REQUIRED,'TLS_VERIFY_REQUIRED')
    conn=None;status=None
    try:
        with _hard_deadline(25):
            conn=connection_factory(HOST,443,timeout=10,context=ctx);conn.request('POST',PATH,body=wire.body,headers=wire.headers)
            response=conn.getresponse();status=response.status
            if type(status) is not int or not 100<=status<=599:return Observation(None,False,None)
            json_media=(response.getheader('Content-Encoding','identity').lower()=='identity' and bool(re.fullmatch(r'application/json(?:\s*;.*)?',response.getheader('Content-Type',''),re.I)))
            declared=response.getheader('Content-Length')
            if declared is not None and (not re.fullmatch(r'[0-9]+',declared) or len(declared)>8 or int(declared)>LIMIT):return Observation(status,False,None)
            chunks=[];total=0
            while True:
                chunk=response.read(min(8192,LIMIT+1-total))
                if not chunk:break
                chunks.append(chunk);total+=len(chunk)
                if total>LIMIT:return Observation(status,False,None)
            if declared is not None and total!=int(declared):return Observation(status,False,None)
            return Observation(status,json_media,b''.join(chunks) if total else None)
    except Exception:return Observation(status,False,None)
    finally:
        if conn is not None:
            try:conn.close()
            except Exception:pass

def _operator_confirmation():
    require(sys.stdin.isatty() and sys.stderr.isatty(),'OPERATOR_TTY_REQUIRED')
    require(input('Type SIMULATION CLEARANCE TEST ONLY for one quarantined standard invoice: ' )=='SIMULATION CLEARANCE TEST ONLY','SCOPED_CLEARANCE_TEST_CONFIRMATION_REQUIRED')

def _candidate(host_config,operator_config,anchor_dir,recovery_root,expected_initial,runtime,seller,expected_seller_sha,*,expected_checks,expected_pcsid,expected_post_csid_backup_sha,expected_post_compliance_backup_sha,expected_post_pcsid_backup_sha,portal_file,portal_sha):
    require(type(runtime) is Runtime and runtime.owner==0,'LOCAL_PINNED_ROOT_OWNED_BUILDER_REQUIRED')
    _windows_security();_system_tls_preflight()
    provider,scope,request,profile,directory=_host(host_config,operator_config)
    require(os.getuid()!=0 and os.geteuid()==os.getuid(),'UNPRIVILEGED_LOCAL_OPERATOR_REQUIRED')
    anchor=DispatchAnchor(anchor_dir,directory)
    require(anchor.independent_filesystem and not anchor.isolated_test,'REAL_INDEPENDENT_NATIVE_ANCHOR_REQUIRED')
    journal=_NativeClearanceJournal(directory,anchor=anchor)
    require(not anchor.slot_exists(_slot(scope)),'CLEARANCE_ALREADY_DISPATCHED_OR_UNCERTAIN_HOLD')
    facts=journal.observe(provider,scope,request,profile);_exact_receipt(facts,expected_initial)
    require(len({facts['initialEncryptedBackupSha256'],expected_post_csid_backup_sha,expected_post_compliance_backup_sha,expected_post_pcsid_backup_sha})==4 and all(_valid_digest(x) for x in (expected_post_csid_backup_sha,expected_post_compliance_backup_sha,expected_post_pcsid_backup_sha)),'DISTINCT_VERIFIED_BACKUP_REQUIRED')
    approved=validate_seller(seller,profile,expected_seller_sha)
    def verify_prior(value):return runtime.verify(value,approved,profile,expected_seller_sha)
    binding,leaf=journal.exact_pcsid(provider,scope,request,profile,expected_checks,verify_prior,expected_pcsid,expected_post_compliance_backup_sha)
    evidence=_portal(portal_file,portal_sha,scope,expected_pcsid)
    backup=verify_post_pcsid_recovery(host_config,operator_config,recovery_root,scope,request,binding,expected_post_csid_backup_sha,expected_post_compliance_backup_sha,expected_post_pcsid_backup_sha)
    require(backup=={'status':'LOCAL_POST_PCSID_ENCRYPTED_COPY_VERIFIED','encryptedImageSha256':expected_post_pcsid_backup_sha,'pcsidReceipt':expected_pcsid,'completionSha256':binding['completionSha256'],'productionEnabled':False},'EXACT_POST_PCSID_RECOVERY_REQUIRED')
    prior_raw=_read_private(journal.directory/(request+'.std-suite.quarantine'),1000000);require(SHA(prior_raw)==binding['standardProof']['suiteSha256'],'EXACT_PRIOR_SUITE_REQUIRED')
    prior=json.loads(prior_raw.decode('ascii'),object_pairs_hook=unique_object)
    candidate=_node(runtime,'build',{'seller':approved,'priorSuite':prior});doc=_document(candidate,prior)
    def verify_document(c,p):return _node(runtime,'verify',{'candidate':c,'priorSuite':p,'seller':approved}) is True
    def associate(c,xml,p):return _node(runtime,'associate',{'candidate':c,'returnedXmlBase64':xml,'priorSuite':p,'seller':approved})
    def sender(wire):
        _windows_security();_system_tls_preflight();_no_core_and_lock_memory()
        require(_portal(portal_file,portal_sha,scope,expected_pcsid)==evidence,'PORTAL_PROOF_CHANGED_HOLD')
        _,_,_,receipt=verify_recovery_image(host_config,recovery_root);require(receipt['encryptedImageSha256']==expected_post_pcsid_backup_sha,'POST_PCSID_BACKUP_CHANGED_HOLD')
        current,_=journal.exact_pcsid(provider,scope,request,profile,expected_checks,verify_prior,expected_pcsid,expected_post_compliance_backup_sha);require(current==binding,'PCSID_BINDING_CHANGED_HOLD')
        with journal._db() as db:
            _,_,raw=journal._bound_archive(db,provider,scope,request,profile);initial=json.loads(raw[2].decode('ascii'))
            commitment=SHA(_canon({'document':doc,'bindingSha256':SHA(_canon(binding)),'trustSha256':SHA(_canon(evidence)),'backupSha256':expected_post_pcsid_backup_sha}))
            marker=anchor.marker(doc['uuid'],egs_sha=_slot(scope),csr_sha=initial['csr_sha'],spki_sha=initial['spki_sha'],module_sha=initial['module_sha'],token_sha=initial['token_sha'],profile_sha=commitment)
            intent=db.execute('SELECT document_uuid,document_sha,binding_sha,trust_sha,backup_sha FROM clearance_native_intent WHERE request_id=?',(request,)).fetchone()
            require(intent==(doc['uuid'],SHA(_canon(candidate)),SHA(_canon(binding)),SHA(_canon(evidence)),expected_post_pcsid_backup_sha) and _read_private(journal.directory/(request+'.clearance-native-document.quarantine'),1000000)==_canon(candidate),'NATIVE_CLEARANCE_INTENT_CHANGED_HOLD')
            require(anchor.inspect(marker)=='MATCHED' and db.execute('SELECT document_uuid,commitment_sha FROM clearance_native_dispatch WHERE request_id=?',(request,)).fetchone()==(doc['uuid'],commitment) and not db.execute('SELECT 1 FROM clearance_native_observation WHERE request_id=?',(request,)).fetchone(),'NATIVE_CLEARANCE_DURABLE_DISPATCH_REQUIRED')
        raw=_read_private(journal.directory/(request+'.pcsid.response.quarantine'),262144);require(SHA(raw)==expected_pcsid['responseSha256'],'EXACT_PCSID_RESPONSE_REQUIRED')
        require(wire==_wire(doc,json.loads(raw.decode('utf-8','strict'),object_pairs_hook=unique_object)),'EXACT_NATIVE_WIRE_REQUIRED');del raw
        return _exchange(wire,http.client.HTTPSConnection)
    result=journal._issue(provider,scope,request,profile,expected_checks,verify_prior,expected_pcsid,expected_post_compliance_backup_sha,candidate,verify_document,lambda c:evidence,lambda b:backup,_operator_confirmation,sender,associate)
    return {**result,'environment':'simulation','credentialUse':'SIMULATION_BASIC_AUTH_ONLY','portalActiveEvidenceSha256':portal_sha,'postPcsidBackupSha256':expected_post_pcsid_backup_sha,**FLAGS}
