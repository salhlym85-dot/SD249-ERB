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
from simulation_standard_journal import PATH,TYPES,_slot
from simulation_standard_runtime import Runtime,_json
from simulation_operator_cli import OperatorError
from test_provider import setup_token,MODULE

SHA=lambda b:hashlib.sha256(b).hexdigest()
def refused(fn):
    try:fn()
    except OperatorError:return
    raise AssertionError('expected hold')

def main():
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
        for scenario in ('all-pass','warning','unknown','partial-slot'):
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
            name=x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,'Synthetic issuer')])
            b=x509.CertificateBuilder().subject_name(req.subject).issuer_name(name).public_key(req.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(days=1)).not_valid_after(now+dt.timedelta(days=1))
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
                expected_n={'all-pass':3,'warning':2,'unknown':1}[scenario]
                assert len(calls)==len(report['checks'])==expected_n and confirmations==[1]
                assert [r['documentType'] for r in report['checks']]==list(TYPES[:expected_n])
                assert report['classification']==('SIMULATION_STANDARD_CHECKS_ALL_PASS_CANDIDATE' if scenario=='all-pass' else 'SIMULATION_STANDARD_CHECKS_HELD')
                assert not report['productionEnabled'] and not report['officialStandardComplianceVerified']
                safe=json.dumps(report);assert token_text not in safe and secret not in safe and profile['organizationName'] not in safe
                replay=run();assert replay==report and len(calls)==expected_n and confirmations==[1]
        print('PASS actual native series entry with protected synthetic platform certificate, token, immutable journal, real offline Node, slot-first anchor and explicit scoped confirmation; 3/3, warning stop, unknown stop, stale missing-suite partial slot hold, replay no resend, wrong backup hash denial, redaction; actual WSL/LUKS/host recovery and authority calls mocked only')
if __name__=='__main__':main()
