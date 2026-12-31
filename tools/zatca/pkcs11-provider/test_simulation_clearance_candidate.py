"""Real protected token, journal, anchor, offline Node; authority/host mocked only."""
import base64
import datetime as dt
import hashlib
import json
import os
import pathlib
import secrets
import tempfile
import uuid
import sqlite3,shutil,subprocess,sys
from contextlib import ExitStack
from unittest.mock import patch
import pkcs11
from cryptography import x509
from cryptography.hazmat.primitives import hashes,serialization
from cryptography.hazmat.primitives.asymmetric import ec
from provider import ProtectedKeys,Scope
from simulation_csid_evidence import Evidence
from simulation_dispatch_anchor import DispatchAnchor
from simulation_compliance_probe import Observation
from simulation_standard_operator import _candidate
from simulation_pcsid_operator import _candidate as pc_candidate
from simulation_pcsid_journal import PcsidJournal,PATH as PC_PATH,X509_TOKEN,MATCH,classify,_slot as pc_slot
from simulation_post_compliance_recovery import verify_post_compliance_recovery
from simulation_pcsid_trust import PcsidTrustJournal,verify_public_chain
from simulation_post_pcsid_recovery import verify_post_pcsid_recovery
from simulation_clearance_candidate import ClearanceFixtureJournal,classify as classify_clearance,PATH as CLEARANCE_PATH,DEACTIVATED
from simulation_standard_journal import PATH,TYPES,_slot
from simulation_standard_runtime import Runtime,_json
from simulation_operator_cli import OperatorError
from test_provider import setup_token,MODULE

SHA=lambda b:hashlib.sha256(b).hexdigest()
def refused(fn):
    try:fn()
    except (OperatorError,sqlite3.IntegrityError):return
    raise AssertionError('expected hold')

def main(native_outcome=None):
    runtime=Runtime(pathlib.Path(os.environ['SUMOU_STANDARD_TEST_RUNTIME']),os.environ['SUMOU_STANDARD_TEST_MANIFEST_SHA'],
        pathlib.Path(os.environ['SUMOU_STANDARD_TEST_NODE']),os.environ['SUMOU_STANDARD_TEST_NODE_SHA'],
        os.environ['SUMOU_STANDARD_TEST_NODE_VERSION'],isolated_test=True)
    # Cloud fixture cannot provide root ownership, native WSL or distinct
    # devices. Reverify actual bundle under fixture owner; never bypass
    # actual operator implementation with any runtime option.
    actual_verify=runtime._verify
    uid=runtime.owner
    def verify_test_owner():
        runtime.owner=uid
        try:actual_verify()
        finally:runtime.owner=0
    runtime.owner=0
    with tempfile.TemporaryDirectory(prefix='sumou-native-series-fixture-') as tmp:
        root=pathlib.Path(tmp)
        for n in ('tokens','locks'):(root/n).mkdir(mode=0o700)
        conf=root/'softhsm.conf'
        conf.write_text(f'directories.tokendir = {root/"tokens"}\nobjectstore.backend = file\nlog.level = ERROR\nslots.removable = false\n')
        os.environ['SOFTHSM2_CONF']=str(conf);pin=secrets.token_hex(12)
        setup_token('SYNTHETIC-NATIVE-SERIES',pin,secrets.token_hex(12))
        token=pkcs11.lib(str(MODULE)).get_token(token_label='SYNTHETIC-NATIVE-SERIES')
        provider=ProtectedKeys(MODULE,token.serial,'simulation',root/'locks',lambda:pin)
        for scenario in ('matched',):
            state=root/(scenario+'-state');state.mkdir(mode=0o700)
            anc=root/(scenario+'-anchor');anc.mkdir(mode=0o700)
            scope=Scope('simulation','synthetic-native-series-'+scenario)
            request=str(uuid.uuid4())
            profile={'commonName':scope.egs,'manufacturer':'Synthetic','model':'Model','serial':scenario,
                'organizationIdentifier':'300000000000003','organizationalUnit':'Synthetic unit','organizationName':'Synthetic organization',
                'country':'SA','functionality':'1000','location':'Imaginary place','industry':'Synthetic activity'}
            anchor=DispatchAnchor.provision(anc,state,isolated_test=True)
            evidence=Evidence(state,anchor=anchor);args=(provider,scope,request,profile)
            evidence.prepare(*args)
            der=(state/(request+'.csr.der')).read_bytes();req=x509.load_der_x509_csr(der)
            handle='p11:'+provider._id(scope,request).hex();spki=provider.public(scope,handle)
            now=dt.datetime.now(dt.timezone.utc)
            issuer=ec.generate_private_key(ec.SECP256K1())
            issuer_name=x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,'Synthetic issuer')])
            b=x509.CertificateBuilder().subject_name(req.subject).issuer_name(issuer_name).public_key(req.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(days=1)).not_valid_after(now+dt.timedelta(days=1))
            for ext in req.extensions:
                if ext.oid==x509.ExtensionOID.SUBJECT_ALTERNATIVE_NAME:b=b.add_extension(ext.value,ext.critical)
            b=b.add_extension(x509.BasicConstraints(ca=False,path_length=None),critical=True)
            cert=b.sign(issuer,hashes.SHA256()).public_bytes(serialization.Encoding.DER)
            token_text=base64.b64encode(base64.b64encode(cert)).decode();secret='SYNTHETIC_CSID_SECRET'
            raw=json.dumps({'requestID':7788991122,'dispositionMessage':'ISSUED','binarySecurityToken':token_text,'secret':secret,'errors':None}).encode()
            result=evidence.fixture_issue(*args,isolated_test=True,confirm=lambda:'SIMULATION ONLY',otp_source=lambda:'012345',sender=lambda *_:Observation(200,True,raw))
            assert result['classification']=='LOCAL_CERTIFICATE_CANDIDATE_KEY_MATCHED_HOLD'
            with evidence._tx() as db:
                db.execute('CREATE TABLE initial_recovery_proof(request_id TEXT PRIMARY KEY,csr_sha TEXT,spki_sha TEXT,backup_sha TEXT,verified_at TEXT)')
                db.execute('INSERT INTO initial_recovery_proof VALUES(?,?,?,?,?)',(request,SHA(der),SHA(spki),'a'*64,'synthetic'))
            anchor.independent_filesystem=True;anchor.isolated_test=False
            initial={'responseSha256':SHA(raw),'certificateSha256':SHA(cert),'requestIdSha256':SHA(b'7788991122'),
                'spkiSha256':SHA(spki),'csrSha256':SHA(der),'anchorSha256':anchor.identity}
            proof={'status':'LOCAL_POST_CSID_ENCRYPTED_COPY_VERIFIED','encryptedImageSha256':'b'*64,
                'rawSha256':initial['responseSha256'],'certificateSha256':initial['certificateSha256'],
                'requestIdSha256':initial['requestIdSha256'],'spkiSha256':initial['spkiSha256']}
            seller={'name':profile['organizationName'],'vatNo':profile['organizationIdentifier'],
                    'idScheme':'700','idNumber':'7000000001','street':'Imaginary Street','building':'1234','additional':'1234',
                    'district':'Imaginary District','city':'Riyadh','postal':'12345','region':'Riyadh','country':'SA'}
            calls=[];confirmations=[]
            def exchange(wire,_):
                assert wire.path==PATH and wire.headers['Authorization']=='Basic '+base64.b64encode((token_text+':'+secret).encode()).decode()
                wire_body=json.loads(wire.body);assert set(wire_body)=={'invoice','invoiceHash','uuid'}
                calls.append(wire_body['uuid'])
                if scenario=='unknown':return Observation(None,False,None)
                warning=scenario=='warning' and len(calls)==2
                response={'validationResults':{'status':'WARNING' if warning else 'PASS','infoMessages':[],
                  'warningMessages':[{'status':'WARNING','type':'WARNING','code':'BR-KSA-TEST','message':'Synthetic warning','category':'test'}] if warning else [],'errorMessages':[]},
                  'clearanceStatus':'CLEARED','reportingStatus':None,'qrSellertStatus':None,'qrBuyertStatus':None}
                return Observation(202 if warning else 200,True,json.dumps(response).encode())
            def run(expected='b'*64):
                return _candidate(None,None,anc,None,initial,runtime,seller,SHA(_json(seller)),expected_post_backup_sha=expected)
            with ExitStack() as stack:
                for name,value in [
                    ('_windows_security',None),('_system_tls_preflight',None),('_no_core_and_lock_memory',None),
                    ('_host',(provider,scope,request,profile,state)),('DispatchAnchor',anchor),
                    ('verify_post_csid_recovery',proof),('verify_recovery_image',(None,None,None,{'encryptedImageSha256':'b'*64}))]:
                    stack.enter_context(patch('simulation_standard_operator.'+name,return_value=value))
                stack.enter_context(patch.object(runtime,'_verify',side_effect=verify_test_owner))
                stack.enter_context(patch('simulation_standard_operator._operator_confirmation',side_effect=lambda:confirmations.append(1)))
                stack.enter_context(patch('simulation_standard_operator._exchange',side_effect=exchange))
                refused(lambda:run('c'*64));assert not calls and not confirmations
                if scenario=='partial-slot':
                    # Simulate a crash exactly after writing the stable slot,
                    # before UUID anchor. A missing suite/new UUID must not
                    # make this EGS slot dispatchable again.
                    marker=anchor.marker(str(uuid.uuid4()),egs_sha=_slot(scope,'388'),csr_sha='1'*64,spki_sha='2'*64,
                        module_sha='3'*64,token_sha='4'*64,profile_sha='5'*64)
                    import simulation_dispatch_anchor as mod
                    actual_write=mod._write_new
                    def crash_after_first(fd,n,data):
                        actual_write(fd,n,data);raise OSError('synthetic crash')
                    try:
                        with patch.object(mod,'_write_new',side_effect=crash_after_first):anchor.claim_slot_first(marker)
                    except OSError:pass
                    else:raise AssertionError('expected simulated partial')
                    assert anchor.slot_exists(_slot(scope,'388')) and anchor.inspect(marker)=='PARTIAL_OR_MISMATCH'
                    refused(run);assert not calls and not confirmations
                    continue
                report=run()
                expected_n=2 if scenario=='warning' else 3
                assert len(calls)==len(report['checks'])==expected_n and confirmations==[1]
                assert [r['documentType'] for r in report['checks']]==list(TYPES[:expected_n])
                assert report['classification']==('SIMULATION_STANDARD_CHECKS_ALL_PASS_CANDIDATE' if scenario!='warning' else 'SIMULATION_STANDARD_CHECKS_HELD')
                assert not report['productionEnabled'] and not report['officialStandardComplianceVerified']
                safe=json.dumps(report);assert token_text not in safe and secret not in safe and profile['organizationName'] not in safe
                replay=run();assert replay==report and len(calls)==expected_n and confirmations==[1]
            checks={r['documentType']:r['responseSha256'] for r in report['checks']}
            pcs=PcsidJournal(state,anchor=anchor)
            def verify(v):
                with patch.object(runtime,'_verify',side_effect=verify_test_owner):return runtime.verify(v,seller,profile,SHA(_json(seller)))
            if scenario=='warning':
                checks['381']='d'*64
                refused(lambda:pcs.completed_evidence(*args,checks,verify));continue
            assert len(set(checks.values()))==1,'identical response hashes allowed for distinct slots'
            completed=pcs.completed_evidence(*args,checks,verify)
            def new_cert(*,public=None,subject=None,san=True,expired=False,self_issued=False,ca=False):
                subject=subject or req.subject
                b=x509.CertificateBuilder().subject_name(subject).issuer_name(subject if self_issued else issuer_name).public_key(public or req.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(days=5)).not_valid_after(now-dt.timedelta(days=1) if expired else now+dt.timedelta(days=1))
                for ext in req.extensions:
                    if san and ext.oid==x509.ExtensionOID.SUBJECT_ALTERNATIVE_NAME:b=b.add_extension(ext.value,ext.critical)
                return b.add_extension(x509.BasicConstraints(ca=ca,path_length=None),critical=True).add_extension(x509.SubjectKeyIdentifier.from_public_key(public or req.public_key()),critical=False).add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(issuer.public_key()),critical=False).sign(issuer,hashes.SHA256()).public_bytes(serialization.Encoding.DER)
            issued=new_cert();wrong=new_cert(public=ec.generate_private_key(ec.SECP256K1()).public_key())
            def envelope(c,**extra):
                return Observation(200,True,json.dumps({'requestID':7788991133,'dispositionMessage':'ISSUED','binarySecurityToken':base64.b64encode(base64.b64encode(c)).decode(),'secret':'SYNTHETIC_PCSID_SECRET','errors':None,'tokenType':X509_TOKEN,**extra}).encode())
            if scenario=='matched':
                assert classify(envelope(issued),der,spki,SHA(cert))['classification']==MATCH
                for bad,expected_class in [(wrong,'PCSID_PUBLIC_KEY_MISMATCH_HOLD'),
                    (new_cert(public=ec.generate_private_key(ec.SECP256R1()).public_key()),'PCSID_PUBLIC_KEY_MISMATCH_HOLD'),
                    (cert,'PCSID_CCSID_CERTIFICATE_REUSE_HOLD'),(new_cert(san=False),'PCSID_CERTIFICATE_PROFILE_MISMATCH_HOLD'),
                    (new_cert(subject=x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,'Different')])),'PCSID_CERTIFICATE_PROFILE_MISMATCH_HOLD'),
                    (new_cert(expired=True),'PCSID_CERTIFICATE_NOT_CURRENT_HOLD'),(new_cert(self_issued=True),'PCSID_ISSUER_PROFILE_UNVERIFIED_HOLD'),
                    (new_cert(ca=True),'PCSID_CERTIFICATE_PROFILE_MISMATCH_HOLD')]:
                    result=classify(envelope(bad),der,spki,SHA(cert));assert result['classification']==expected_class and not result['usableCredential']
                assert classify(envelope(issued,tokenType='wrong'),der,spki,SHA(cert))['classification']=='PCSID_RESPONSE_SCHEMA_UNVERIFIED_HOLD'
                assert classify(Observation(200,True,b'{"requestID":1,"requestID":2}'),der,spki,SHA(cert))['classification']=='PCSID_RESPONSE_SCHEMA_UNVERIFIED_HOLD'
                print('PASS #86 mismatched-key and wrong curve/identity/SAN/date/issuer/CA/same certificate/envelope holds')
                host=root/'host.json';operator=root/'operator.json';pinfile=root/'pin';pinfile.write_text(pin);pinfile.chmod(0o600);conf.chmod(0o600)
                host.write_text(json.dumps({'hostRoot':str(root),'stateDirectory':str(state),'tokenDirectory':str(root/'tokens'),'lockDirectory':str(root/'locks'),'pinFile':str(pinfile),'module':str(MODULE),'moduleSha256':SHA(MODULE.read_bytes()),'tokenSerialHex':token.serial.hex()}));host.chmod(0o600)
                operator.write_text(json.dumps({'softhsmConfig':str(conf)}));operator.chmod(0o600)
                with tempfile.TemporaryDirectory(prefix='sumou-post-compliance-recovery-fixture-') as temp:
                    backup=pathlib.Path(temp)
                    for f in (host,operator,pinfile,conf):shutil.copy2(f,backup/f.name)
                    shutil.copytree(state,backup/state.name);shutil.copytree(root/'tokens',backup/'tokens');(backup/'locks').mkdir(mode=0o700)
                    for tree in (root/'tokens',backup/'tokens'):
                        for f in tree.rglob('*'):f.chmod(0o700 if f.is_dir() else 0o600)
                    img=backup/'synthetic-ciphertext.img';img.write_bytes(b'SYNTHETIC POST COMPLIANCE CIPHERTEXT');digest=SHA(img.read_bytes());receipt={'encryptedImageSha256':digest}
                    actual_subprocess=subprocess.run
                    def child(cmd,**kwargs):
                        assert cmd[2]=='verify-copy'
                        code="import sys;from pathlib import Path;from unittest.mock import patch;from simulation_operator_recovery import _verify_child;p=patch('simulation_operator_recovery._no_core_and_lock_memory');p.start();_verify_child(Path(sys.argv[1]))"
                        return actual_subprocess([sys.executable,'-c',code,cmd[3]],cwd=pathlib.Path(__file__).resolve().parent,**kwargs)
                    with ExitStack() as ss:
                        for module in ('simulation_post_csid_recovery','simulation_post_compliance_recovery'):
                            ss.enter_context(patch(module+'._luks2'))
                            ss.enter_context(patch(module+'.verify_recovery_image',return_value=(root,backup,img,receipt)))
                        ss.enter_context(patch('simulation_post_csid_recovery.subprocess.run',side_effect=child))
                        def recover():return verify_post_compliance_recovery(host,operator,backup,scope,request,completed,'b'*64,digest)
                        assert recover()['status']=='LOCAL_POST_COMPLIANCE_ENCRYPTED_COPY_VERIFIED'
                        q=backup/state.name/(request+'.std-383.response.quarantine');saved=q.read_bytes();q.write_bytes(saved+b' ');refused(recover);q.write_bytes(saved)
                    print('PASS new post-compliance backup, actual independent protected cloned token, 3 exact raw/DB/suite matches and tampered backup denial; LUKS/memlock fixture only')
            recovery={'status':'LOCAL_POST_COMPLIANCE_ENCRYPTED_COPY_VERIFIED','encryptedImageSha256':'c'*64,'suiteSha256':completed['suiteSha256'],'checks':completed['checks'],'completionSha256':completed['completionSha256'],'productionEnabled':False}
            pc_calls=[];pc_confirms=[]
            def pc_exchange(wire,_):
                assert wire.path==PC_PATH and wire.headers['Authorization']=='Basic '+base64.b64encode((token_text+':'+secret).encode()).decode()
                assert 'OTP' not in wire.headers and 'Clearance-Status' not in wire.headers
                assert json.loads(wire.body)=={'compliance_request_id':'7788991122'}
                pc_calls.append(1)
                if scenario=='pc-unknown':return Observation(None,False,None)
                return envelope(wrong if scenario=='mismatch' else issued)
            def pc_run(*,expected=checks,backup='c'*64):
                return pc_candidate(None,None,anc,None,initial,runtime,seller,SHA(_json(seller)),expected_checks=expected,expected_post_csid_backup_sha='b'*64,expected_post_compliance_backup_sha=backup)
            with ExitStack() as stack:
                for key,value in [('_windows_security',None),('_system_tls_preflight',None),('_no_core_and_lock_memory',None),('_host',(provider,scope,request,profile,state)),('DispatchAnchor',anchor),('verify_post_compliance_recovery',recovery),('verify_recovery_image',(None,None,None,{'encryptedImageSha256':'c'*64}))]:
                    stack.enter_context(patch('simulation_pcsid_operator.'+key,return_value=value))
                stack.enter_context(patch.object(runtime,'_verify',side_effect=verify_test_owner))
                stack.enter_context(patch('simulation_pcsid_operator._operator_confirmation',side_effect=lambda:pc_confirms.append(1)))
                stack.enter_context(patch('simulation_pcsid_operator._exchange',side_effect=pc_exchange))
                refused(lambda:pc_run(expected={**checks,'383':'f'*64}));refused(lambda:pc_run(backup='d'*64));assert not pc_calls and not pc_confirms
                if scenario=='pc-partial':
                    marker=anchor.marker(str(uuid.uuid4()),egs_sha=pc_slot(scope),csr_sha='1'*64,spki_sha='2'*64,module_sha='3'*64,token_sha='4'*64,profile_sha='5'*64)
                    import simulation_dispatch_anchor as mod
                    actual_write=mod._write_new
                    def cut(fd,n,data):actual_write(fd,n,data);raise OSError('synthetic crash')
                    try:
                        with patch.object(mod,'_write_new',side_effect=cut):anchor.claim_slot_first(marker)
                    except OSError:pass
                    else:raise AssertionError('expected partial')
                    assert anchor.slot_exists(pc_slot(scope));refused(pc_run);assert not pc_calls and not pc_confirms;continue
                result=pc_run();assert pc_calls==[1] and pc_confirms==[1]
                assert result['classification']=={'matched':MATCH,'mismatch':'PCSID_PUBLIC_KEY_MISMATCH_HOLD','pc-unknown':'PCSID_OUTCOME_UNKNOWN_HOLD'}[scenario]
                assert not result['usableCredential'] and not result['independentIssuerTrustVerified'] and not result['productionEnabled']
                safe=json.dumps(result);assert token_text not in safe and secret not in safe and 'SYNTHETIC_PCSID_SECRET' not in safe
                assert pc_run()==result and pc_calls==[1] and pc_confirms==[1]
                with sqlite3.connect(pcs.path) as db:
                    for table in ('pcsid_intent','pcsid_dispatch','pcsid_observation'):
                        for stmt in (f'UPDATE {table} SET request_id=request_id',f'DELETE FROM {table}',f'INSERT OR REPLACE INTO {table} SELECT * FROM {table}'):
                            refused(lambda:db.execute(stmt));db.rollback()
            expected_pcsid={k:result[k] for k in ('responseSha256','certificateSha256','requestIdSha256','returnedSpkiSha256')}
            journal=ClearanceFixtureJournal(state,anchor=anchor)
            binding,leaf=journal.exact_pcsid(*args,checks,verify,expected_pcsid,'c'*64)
            assert leaf==issued
            root_cert=x509.CertificateBuilder().subject_name(issuer_name).issuer_name(issuer_name).public_key(issuer.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(days=6)).not_valid_after(now+dt.timedelta(days=2)).add_extension(x509.BasicConstraints(ca=True,path_length=0),critical=True).add_extension(x509.KeyUsage(False,False,False,False,False,True,True,False,False),critical=True).add_extension(x509.SubjectKeyIdentifier.from_public_key(issuer.public_key()),critical=False).add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(issuer.public_key()),critical=False).sign(issuer,hashes.SHA256()).public_bytes(serialization.Encoding.DER)
            crl=x509.CertificateRevocationListBuilder().issuer_name(issuer_name).last_update(now-dt.timedelta(minutes=5)).next_update(now+dt.timedelta(hours=1)).add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(issuer.public_key()),critical=False).add_extension(x509.CRLNumber(1),critical=False).sign(issuer,hashes.SHA256()).public_bytes(serialization.Encoding.DER)
            openssl=pathlib.Path('/usr/bin/openssl').resolve()
            trust=verify_public_chain(leaf,root_cert,[],[crl],expected_root_sha=SHA(root_cert),expected_intermediate_shas=[],expected_crl_shas=[SHA(crl)],openssl=openssl,openssl_sha=SHA(openssl.read_bytes()),private_directory=state,isolated_test=True)
            assert trust['certificatePathVerified'] and not trust['permitsClearance']
            with tempfile.TemporaryDirectory(prefix='sumou-post-pcsid-recovery-fixture-') as temp:
                backup=pathlib.Path(temp)
                for f in (host,operator,pinfile,conf):shutil.copy2(f,backup/f.name)
                shutil.copytree(state,backup/state.name);shutil.copytree(root/'tokens',backup/'tokens');(backup/'locks').mkdir(mode=0o700)
                for tree in (root/'tokens',backup/'tokens'):
                    for f in tree.rglob('*'):f.chmod(0o700 if f.is_dir() else 0o600)
                img=backup/'synthetic-ciphertext.img';img.write_bytes(b'SYNTHETIC POST PCSID CIPHERTEXT');digest=SHA(img.read_bytes());receipt={'encryptedImageSha256':digest}
                actual_subprocess=subprocess.run
                def child(cmd,**kwargs):
                    assert cmd[2]=='verify-copy'
                    code="import sys;from pathlib import Path;from unittest.mock import patch;from simulation_operator_recovery import _verify_child;p=patch('simulation_operator_recovery._no_core_and_lock_memory');p.start();_verify_child(Path(sys.argv[1]))"
                    return actual_subprocess([sys.executable,'-c',code,cmd[3]],cwd=pathlib.Path(__file__).resolve().parent,**kwargs)
                with ExitStack() as ss:
                    for module in ('simulation_post_csid_recovery','simulation_post_compliance_recovery','simulation_post_pcsid_recovery'):
                        ss.enter_context(patch(module+'._luks2'))
                        ss.enter_context(patch(module+'.verify_recovery_image',return_value=(root,backup,img,receipt)))
                    ss.enter_context(patch('simulation_post_csid_recovery.subprocess.run',side_effect=child))
                    def recover():return verify_post_pcsid_recovery(host,operator,backup,scope,request,binding,'b'*64,'c'*64,digest)
                    post_backup=recover();assert post_backup['status']=='LOCAL_POST_PCSID_ENCRYPTED_COPY_VERIFIED'
                    q=backup/state.name/(request+'.pcsid.response.quarantine');saved=q.read_bytes();q.write_bytes(saved+b' ');refused(recover);q.write_bytes(saved)
                print('PASS distinct post-PCSID backup protected cloned token and exact PCSID/three-check evidence; altered PCSID raw held, LUKS/memlock mocked only')
            # Offline Node CLI/verified native bridge: same protected seller and exact prior suite.
            prior=json.loads((state/(request+'.std-suite.quarantine')).read_text())
            script=pathlib.Path(__file__).resolve().parent.parent/'simulation-clearance-document.mjs'
            schema=pathlib.Path(os.environ['SUMOU_STANDARD_TEST_RUNTIME'])/'schemas'
            node=pathlib.Path(os.environ['SUMOU_STANDARD_TEST_NODE'])
            def js(action,value):
                proc=subprocess.run([str(node),str(script),str(schema),action],input=json.dumps(value).encode(),capture_output=True,timeout=30)
                assert proc.returncode==0, 'offline Node clearance fixture failed'
                return json.loads(proc.stdout)
            if native_outcome is None:candidate=js('build',{'seller':seller,'priorSuite':prior})
            else:
                import simulation_clearance_operator as op
                # Verify actual pinned native bridge build with fixture owner.
                with patch.object(runtime,'_verify',side_effect=verify_test_owner), patch.object(op,'_safe',side_effect=lambda p,**kw: __import__('simulation_standard_runtime')._safe(p,owner=uid,directory=kw.get('directory',False))):
                    candidate=op._node(runtime,'build',{'seller':seller,'priorSuite':prior})
            d=candidate['document'];assert d['icv']==4 and d['pih']==prior['documents'][-1]['invoiceHash']
            original=base64.b64decode(d['invoice']).decode('utf-8')
            issue=dt.datetime.fromisoformat(d['issueDate']+'T'+d['issueTime']+'+03:00').astimezone(dt.timezone.utc).isoformat().replace('+00:00','Z')
            values=[seller['name'].encode(),seller['vatNo'].encode(),issue.encode(),b'1150.00',b'150.00',base64.b64decode(d['invoiceHash']),b'dummy signature',b'dummy public key']
            qr=base64.b64encode(b''.join(bytes([i+1,len(v)])+v for i,v in enumerate(values))).decode()
            stamp='<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignedInfo><ds:CanonicalizationMethod Algorithm="http://www.w3.org/2006/12/xml-c14n11"/><ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"/><ds:Reference URI=""><ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/><ds:DigestValue>AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=</ds:DigestValue></ds:Reference></ds:SignedInfo><ds:SignatureValue>c3ludGhldGlj</ds:SignatureValue></ds:Signature></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>'
            ref='<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">'+qr+'</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>'
            xml=original.replace('<cbc:ProfileID>',stamp+'<cbc:ProfileID>').replace('<cac:AccountingSupplierParty>',ref+'<cac:AccountingSupplierParty>').encode()
            def response(status=200):
                warning=status==202
                body={'validationResults':{'status':'WARNING' if warning else 'PASS','infoMessages':[],'warningMessages':[{'code':'SYNTHETIC','category':'test','message':'warning','type':'WARNING','status':'WARNING'}] if warning else [],'errorMessages':[]},
                      'clearanceStatus':'CLEARED','clearedInvoice':base64.b64encode(xml).decode()}
                return Observation(status,True,json.dumps(body).encode())
            for status,label in ((200,'SIMULATION_CLEARANCE_RESPONSE_CANDIDATE_HOLD'),(202,'SIMULATION_CLEARANCE_WARNING_CANDIDATE_HOLD'),(208,'SIMULATION_CLEARANCE_DUPLICATE_RESPONSE_HOLD')):
                r,bytes_=classify_clearance(response(status));assert r['classification']==label and bytes_==xml and not r['permitsFinalization']
            r,bytes_=classify_clearance(Observation(303,True,json.dumps({'message':DEACTIVATED}).encode()));assert r['classification']=='SIMULATION_CLEARANCE_DOCUMENTED_DISABLEMENT_HOLD' and bytes_ is None and not r['reportingFallbackEnabled']
            assert classify_clearance(Observation(303,True,b'{"message":"unexpected"}'))[0]['classification']=='SIMULATION_CLEARANCE_UNKNOWN_HOLD'
            assert classify_clearance(Observation(None,False,None))[0]['classification']=='SIMULATION_CLEARANCE_UNKNOWN_HOLD'
            rejected={'validationResults':{'status':'ERROR','infoMessages':[],'warningMessages':[],
                'errorMessages':[{'code':'SYNTHETIC','category':'test','message':'rejected','type':'ERROR','status':'ERROR'}]},'clearanceStatus':'NOT_CLEARED','clearedInvoice':None}
            assert classify_clearance(Observation(400,True,json.dumps(rejected).encode()))[0]['classification']=='SIMULATION_CLEARANCE_REJECTION_CANDIDATE_HOLD'
            assert classify_clearance(Observation(401,True,json.dumps(rejected).encode()))[0]['classification']=='SIMULATION_CLEARANCE_UNKNOWN_HOLD'
            assert classify_clearance(Observation(429,True,b'{}'))[0]['classification']=='SIMULATION_CLEARANCE_UNKNOWN_HOLD'
            assert classify_clearance(Observation(208,True,response(202).raw))[0]['classification']=='SIMULATION_CLEARANCE_UNKNOWN_HOLD'
            assert classify_clearance(Observation(200,True,b'{"clearedInvoice":"x","clearedInvoice":"y"}'))[0]['classification']=='SIMULATION_CLEARANCE_UNKNOWN_HOLD'
            if native_outcome is not None:
                import simulation_clearance_operator as op
                portal=root/'portal.json';portal.write_bytes(_json({'environment':'simulation','status':'ACTIVE','egsSha256':SHA(scope.egs.encode('ascii')),'certificateSha256':expected_pcsid['certificateSha256'],'observedAtUtc':dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),'source':'FATOORA_SIMULATION_PORTAL','evidenceSha256':'f'*64}));portal.chmod(0o600)
                portal_bytes=portal.read_bytes();portal_sha=SHA(portal_bytes);native_calls=[];native_confirms=[]
                actual_safe=op._safe
                def local_safe(p,*,directory=False,owner=0):
                    if p==portal:return actual_safe(p,owner=uid)
                    if directory and p in portal.parents:return p # fixture ownership only
                    return actual_safe(p,directory=directory,owner=uid)
                anchor.isolated_test=False
                # Native preflight uses real protected state and exact native
                # journal; only native host ownership/mount evidence mocked.
                def native_exchange(wire,_):
                    assert wire.path==CLEARANCE_PATH and wire.headers['Clearance-Status']=='1' and 'OTP' not in wire.headers
                    expected_token=base64.b64encode(base64.b64encode(issued)).decode()
                    assert wire.headers['Authorization']=='Basic '+base64.b64encode((expected_token+':SYNTHETIC_PCSID_SECRET').encode()).decode()
                    assert json.loads(wire.body)=={k:d[k] for k in ('invoice','invoiceHash','uuid')}
                    native_calls.append(1)
                    if native_outcome=='unknown':raise TimeoutError('synthetic network timeout')
                    if native_outcome=='reject':return Observation(400,True,json.dumps(rejected).encode())
                    return response(202 if native_outcome=='warning' else 200)
                actual_node=op._node
                def fixed_candidate(r,action,value):
                    # Actual pinned builder already used immediately above for
                    # this fixture; verify/associate run native bridge itself.
                    if action=='build':return candidate
                    return actual_node(r,action,value)
                def run(*,expected=expected_pcsid,backup_sha=digest,proof_sha=portal_sha):
                    return op._candidate(host,operator,anc,backup,initial,runtime,seller,SHA(_json(seller)),expected_checks=checks,expected_pcsid=expected,expected_post_csid_backup_sha='b'*64,expected_post_compliance_backup_sha='c'*64,expected_post_pcsid_backup_sha=backup_sha,portal_file=portal,portal_sha=proof_sha)
                with ExitStack() as stack:
                    for key,value in [('_windows_security',None),('_system_tls_preflight',None),('_no_core_and_lock_memory',None),('_host',(provider,scope,request,profile,state)),('DispatchAnchor',anchor),('verify_post_pcsid_recovery',post_backup),('verify_recovery_image',(None,None,None,receipt))]:stack.enter_context(patch('simulation_clearance_operator.'+key,return_value=value))
                    stack.enter_context(patch.object(runtime,'_verify',side_effect=verify_test_owner))
                    stack.enter_context(patch.object(op,'_safe',side_effect=local_safe))
                    stack.enter_context(patch.object(op,'_node',side_effect=fixed_candidate))
                    stack.enter_context(patch.object(op,'_operator_confirmation',side_effect=lambda:native_confirms.append(1)))
                    stack.enter_context(patch.object(op,'_exchange',side_effect=native_exchange))
                    refused(lambda:run(expected={**expected_pcsid,'certificateSha256':'d'*64}));refused(lambda:run(backup_sha='e'*64));refused(lambda:run(proof_sha='1'*64))
                    for changed in ({'status':'REVOKED'},{'egsSha256':'2'*64},{'observedAtUtc':'2000-01-01T00:00:00Z'},{'environment':'production'}):
                        bad={**json.loads(portal_bytes),**changed};portal.write_bytes(_json(bad));refused(lambda:run(proof_sha=SHA(portal.read_bytes())))
                    portal.write_bytes(portal_bytes);assert not native_calls and not native_confirms
                    got=run();assert native_calls==[1] and native_confirms==[1]
                    labels={'success':'SIMULATION_CLEARANCE_RESPONSE_CANDIDATE_HOLD','warning':'SIMULATION_CLEARANCE_WARNING_CANDIDATE_HOLD','reject':'SIMULATION_CLEARANCE_REJECTION_CANDIDATE_HOLD','unknown':'SIMULATION_CLEARANCE_UNKNOWN_HOLD'}
                    assert got['classification']==labels[native_outcome],got
                    assert all(got[k] is False for k in ('officialClearanceVerified','authoritySignatureVerified','independentIssuerTrustVerified','productionEnabled','permitsFinalization','customerDeliveryEnabled','reportingFallbackEnabled','accountingPosted'))
                    refused(run);assert native_calls==[1] and native_confirms==[1]
                    with sqlite3.connect(journal.path) as db:
                        for table in ('clearance_native_intent','clearance_native_dispatch','clearance_native_observation'):
                            assert db.execute(f'SELECT COUNT(*) FROM {table}').fetchone()==(1,)
                            for stmt in (f'UPDATE {table} SET request_id=request_id',f'DELETE FROM {table}',f'INSERT OR REPLACE INTO {table} SELECT * FROM {table}'):
                                refused(lambda:db.execute(stmt));db.rollback()
                    if native_outcome in ('success','warning'):
                        assert (state/(request+'.clearance-native-xml.quarantine')).read_bytes()==xml
                        assert (state/(request+'.clearance-native-qr.quarantine')).read_bytes()==qr.encode()
                    assert 'SYNTHETIC_PCSID_SECRET' not in json.dumps(got)
                print('PASS native single-shot '+native_outcome+'; exact protected PCSID/backup, active portal digest/freshness/binding, immutable quarantine and no repeat, all trust/finalization flags false')
                continue
            calls=[];confirms=[]
            def sender(wire):
                assert wire.path==CLEARANCE_PATH and wire.headers['Clearance-Status']=='1' and 'OTP' not in wire.headers
                expected_token=base64.b64encode(base64.b64encode(issued)).decode()
                assert wire.headers['Authorization']=='Basic '+base64.b64encode((expected_token+':SYNTHETIC_PCSID_SECRET').encode()).decode()
                assert json.loads(wire.body)=={k:d[k] for k in ('invoice','invoiceHash','uuid')}
                calls.append(1);return response()
            def run():
                return journal.fixture_issue(*args,checks,verify,expected_pcsid,'c'*64,candidate,
                    lambda v,p:js('verify',{'candidate':v,'priorSuite':p,'seller':seller}),
                    lambda c:trust,lambda b:post_backup,lambda:confirms.append(1),sender,
                    lambda v,xml64,p:js('associate',{'candidate':v,'returnedXmlBase64':xml64,'priorSuite':p,'seller':seller}),isolated_test=True)
            got=run();assert got['classification']=='SIMULATION_CLEARANCE_RESPONSE_CANDIDATE_HOLD' and got['structuralAssociation']=='PASS' and not got['officialClearanceVerified'] and not got['authoritySignatureVerified']
            assert calls==[1] and confirms==[1] and run()==got and calls==[1] and confirms==[1]
            x=state/(request+'.clearance-fixture-xml.quarantine');q=state/(request+'.clearance-fixture-qr.quarantine')
            assert x.read_bytes()==xml and q.read_bytes()==qr.encode()
            assert got['returnedXmlSha256']==SHA(xml) and got['returnedQrSha256']==SHA(qr.encode())
            x.write_bytes(xml+b' ');refused(run)
            print('PASS protected synthetic PCSID binding, actual local chain/CRL, exact new backup, clearance ICV4 and strict 200/202/208/303/unknown, exact XML/QR quarantine, no duplicate and tamper hold; no actual authority or clearance approval')
if __name__=='__main__':main()
