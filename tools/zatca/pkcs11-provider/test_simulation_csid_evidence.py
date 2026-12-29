"""Synthetic test; real PKCS#11 key and fixture transport, no authority request."""
import base64
import datetime as dt
import hashlib
import json
import os
import pathlib
import secrets
import sqlite3
import shutil
import sys
from unittest.mock import patch
import subprocess
import tempfile
import uuid
import pkcs11
from asn1crypto import x509 as ax509
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from provider import ProtectedKeys,Scope,ProviderError
from simulation_csid_evidence import Evidence, inspect_certificate, inspect_response
from simulation_standard_journal import StandardJournal, _status
from simulation_post_csid_recovery import verify_post_csid_recovery
from simulation_compliance_probe import Observation
from simulation_dispatch_anchor import DispatchAnchor
from simulation_operator_cli import OperatorError
from test_provider import setup_token,MODULE

def refuse(fn):
    try:fn()
    except (OperatorError,sqlite3.IntegrityError,OSError,ProviderError):return
    raise AssertionError('expected hold')

def main():
    with tempfile.TemporaryDirectory(prefix='sumou-csid-evidence-synthetic-') as tmp:
        root=pathlib.Path(tmp)
        for n in ('tokens','locks','state','anchor'):(root/n).mkdir(mode=0o700)
        conf=root/'softhsm.conf'
        conf.write_text(f'directories.tokendir = {root/"tokens"}\nobjectstore.backend = file\nlog.level = ERROR\nslots.removable = false\n')
        os.environ['SOFTHSM2_CONF']=str(conf)
        pin=secrets.token_hex(12)
        setup_token('SYNTHETIC-CSID-EVIDENCE',pin,secrets.token_hex(12))
        token=pkcs11.lib(str(MODULE)).get_token(token_label='SYNTHETIC-CSID-EVIDENCE')
        provider=ProtectedKeys(MODULE,token.serial,'simulation',root/'locks',lambda:pin)
        scope=Scope('simulation','synthetic-csid-validation')
        request=str(uuid.uuid4())
        profile={'commonName':scope.egs,'manufacturer':'Test manufacturer','model':'Test model','serial':'TEST',
                 'organizationIdentifier':'300000000000003','organizationalUnit':'Synthetic unit',
                 'organizationName':'Synthetic organization','country':'SA','functionality':'1000','location':'Imaginary place','industry':'Synthetic activity'}
        anchor=DispatchAnchor.provision(root/'anchor',root/'state',isolated_test=True)
        evidence=Evidence(root/'state',anchor=anchor);args=(provider,scope,request,profile)
        evidence.prepare(*args)
        refuse(lambda:evidence.observe(*args))
        der=(root/'state'/(request+'.csr.der')).read_bytes()
        req=x509.load_der_x509_csr(der)
        handle='p11:'+provider._id(scope,request).hex()
        now=dt.datetime.now(dt.timezone.utc)
        unrelated=ec.generate_private_key(ec.SECP256K1())
        def cert(*,selfsign=True,subject_match=True,san=True,template=True,ca=False,sign_usage=True,usage_present=True):
            subject=req.subject if subject_match else x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,'unrelated')])
            issuer=subject if selfsign else x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,'synthetic-issuer')])
            b=x509.CertificateBuilder().subject_name(subject).issuer_name(issuer).public_key(req.public_key())
            b=b.serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(days=1)).not_valid_after(now+dt.timedelta(days=1))
            for ext in req.extensions:
                if ext.oid==x509.ExtensionOID.SUBJECT_ALTERNATIVE_NAME and not san:continue
                if ext.oid.dotted_string=='1.3.6.1.4.1.311.20.2' and not template:continue
                b=b.add_extension(ext.value,ext.critical)
            b=b.add_extension(x509.BasicConstraints(ca=ca,path_length=None),critical=True)
            if usage_present:b=b.add_extension(x509.KeyUsage(sign_usage,False,False,False,False,False,False,False,False),critical=True)
            data=b.sign(unrelated,hashes.SHA256()).public_bytes(serialization.Encoding.DER)
            if selfsign:
                obj=ax509.Certificate.load(data,strict=True)
                obj['signature_value']=provider.sign_digest(scope,handle,hashlib.sha256(obj['tbs_certificate'].dump()).digest())
                data=obj.dump()
            return data
        good=cert()
        assert inspect_certificate(good,der)['selfSignatureVerified']
        for option,field,expect in [({'selfsign':False},'selfSignatureVerified',False),({'subject_match':False},'subjectFieldsMatch',False),
                                  ({'san':False},'sanFieldsMatch',False),({'template':False},'templateExactMatch',False),
                                  ({'ca':True},'certificateAuthority',True),({'sign_usage':False},'digitalSignatureUsage',False)]:
            assert inspect_certificate(cert(**option),der)[field] is expect
        # Actual observed platform-issued profile may lack both optional
        # extensions and have a distinct issuer. That's a local identity
        # match, not a self-signature or independent CA chain.
        platform=cert(selfsign=False,template=False,usage_present=False)
        platform_raw=json.dumps({'requestID':7788991122,'dispositionMessage':'ISSUED',
            'binarySecurityToken':base64.b64encode(base64.b64encode(platform)).decode(),'secret':'SYNTHETIC_SECRET','errors':None}).encode()
        sha=lambda b:hashlib.sha256(b).hexdigest()
        platform_facts=inspect_response(platform_raw,der,provider.public(scope,handle),
            (200,'LOCAL_CERTIFICATE_CANDIDATE_KEY_MATCHED_HOLD',sha(platform_raw),sha(platform),sha(b'7788991122')))
        assert platform_facts['localIdentityProfileMatches'] and platform_facts['templateAssociation']=='ABSENT_UNVERIFIED' and platform_facts['digitalSignatureUsage'] is None
        assert not platform_facts['selfIssued'] and not platform_facts['selfSignatureVerified'] and not platform_facts['documentedSelfSignedCandidate'] and not platform_facts['independentIssuerTrustVerified']
        print('PASS platform-issued profile matching exact CSR subject/SAN, template and key usage absent; no issuer trust claim')
        token_text=base64.b64encode(base64.b64encode(good)).decode()
        secret='SYNTHETIC RESPONSE SECRET'.replace(' ','_')
        raw=json.dumps({'requestID':7788991122,'dispositionMessage':'ISSUED','binarySecurityToken':token_text,'secret':secret}).encode()
        result=evidence.fixture_issue(*args,isolated_test=True,confirm=lambda:'SIMULATION ONLY',otp_source=lambda:'012345',sender=lambda *_:Observation(200,True,raw))
        assert result['classification']=='LOCAL_CERTIFICATE_CANDIDATE_KEY_MATCHED_HOLD'
        # Actual protected post-response backup clone verification with
        # synthetic encrypted image/mapper evidence only. Keys, CSR, SQLite
        # rows, raw quarantine and clone-token subprocess are real fixtures.
        with evidence._tx() as db:
            db.execute('CREATE TABLE initial_recovery_proof(request_id TEXT PRIMARY KEY,csr_sha TEXT,spki_sha TEXT,backup_sha TEXT,verified_at TEXT)')
            db.execute('INSERT INTO initial_recovery_proof VALUES(?,?,?,?,?)',
                       (request,hashlib.sha256(der).hexdigest(),hashlib.sha256(provider.public(scope,handle)).hexdigest(),'a'*64,'synthetic'))
        checked=evidence.observe(*args)
        assert checked['documentedSelfSignedCandidate'] and not checked['officialCertificateVerified'] and not checked['usableCredential']
        assert checked==evidence.observe(*args)
        saved=json.dumps(checked).encode()
        for secret_value in (secret,token_text,profile['organizationName'],profile['organizationIdentifier'],str(7788991122)):
            assert secret_value.encode() not in saved
        with sqlite3.connect(evidence.path) as db:
            for stmt in ('UPDATE initial_csid_evidence SET evidence_sha=evidence_sha','DELETE FROM initial_csid_evidence','INSERT OR REPLACE INTO initial_csid_evidence SELECT * FROM initial_csid_evidence'):
                refuse(lambda:db.execute(stmt));db.rollback()
        for secret_value in (secret,token_text,str(7788991122)):
            assert secret_value.encode() not in evidence.path.read_bytes()
        host=root/'host.json';operator=root/'operator.json';pinfile=root/'pin'
        pinfile.write_text(pin);pinfile.chmod(0o600);conf.chmod(0o600)
        host.write_text(json.dumps({'hostRoot':str(root),'stateDirectory':str(root/'state'),'tokenDirectory':str(root/'tokens'),'lockDirectory':str(root/'locks'),'pinFile':str(pinfile),'module':str(MODULE),'moduleSha256':hashlib.sha256(MODULE.read_bytes()).hexdigest(),'tokenSerialHex':token.serial.hex()}));host.chmod(0o600)
        operator.write_text(json.dumps({'softhsmConfig':str(conf)}));operator.chmod(0o600)
        with tempfile.TemporaryDirectory(prefix='sumou-post-csid-recovery-fixture-') as restored:
            backup=pathlib.Path(restored)
            for f in (host,operator,pinfile,conf):shutil.copy2(f,backup/f.name)
            shutil.copytree(root/'state',backup/'state');shutil.copytree(root/'tokens',backup/'tokens');(backup/'locks').mkdir(mode=0o700)
            for tree in (root/'tokens',backup/'tokens'):
                for f in tree.rglob('*'):f.chmod(0o700 if f.is_dir() else 0o600)
            backup_img=backup/'synthetic-ciphertext.img';backup_img.write_bytes(b'SYNTHETIC ENC IMAGE')
            receipt={'encryptedImageSha256':hashlib.sha256(backup_img.read_bytes()).hexdigest()}
            real_run=subprocess.run
            def child(cmd,**kwargs):
                assert cmd[2]=='verify-copy'
                s="import sys;from pathlib import Path;from unittest.mock import patch;from simulation_operator_recovery import _verify_child;p=patch('simulation_operator_recovery._no_core_and_lock_memory');p.start();_verify_child(Path(sys.argv[1]))"
                return real_run([sys.executable,'-c',s,cmd[3]],cwd=pathlib.Path(__file__).resolve().parent,**kwargs)
            def actual():
                return verify_post_csid_recovery(host,operator,backup,scope,request,checked['spkiSha256'],checked['responseSha256'],checked['certificateSha256'],checked['requestIdSha256'])
            with patch('simulation_post_csid_recovery._luks2'),patch('simulation_post_csid_recovery.verify_recovery_image',return_value=(root,backup,backup_img,receipt)),patch('simulation_post_csid_recovery.subprocess.run',side_effect=child):
                assert actual()['status']=='LOCAL_POST_CSID_ENCRYPTED_COPY_VERIFIED'
                q=backup/'state'/(request+'.response.quarantine');q.write_bytes(raw+b' ')
                refuse(actual);q.write_bytes(raw)
                with sqlite3.connect(backup/'state'/'operator-preparation.sqlite') as db:
                    db.execute('DROP TRIGGER initial_observation_UPDATE');db.execute('UPDATE initial_observation SET raw_sha=?',('b'*64,));db.commit()
                refuse(actual)
            print('PASS exact post-response backup journal/CSR/raw, independently opened actual protected cloned token; changed backup raw and rows denied; LUKS mapping and memlock stubbed only for synthetic fixture')
        # Explicit real UBL builder through a fixture-only pipe. No actual HTTP.
        schema=os.environ.get('ZATCA_UBL_XSD_DIR')
        assert schema,'Pinned UBL XSD test directory required'
        script=pathlib.Path(__file__).resolve().parent.parent/'simulation-standard-documents.mjs'
        seller={'name':profile['organizationName'],'vatNo':profile['organizationIdentifier'],
                'idScheme':'700','idNumber':'7000000001','street':'Imaginary Street','building':'1234',
                'additional':'1234','district':'Imaginary District','city':'Riyadh','postal':'12345','region':'Riyadh','country':'SA'}
        def run_node(value,verify=False):
            p=subprocess.run(['node',str(script),schema,*(['verify'] if verify else [])],
                             input=json.dumps(value).encode(),capture_output=True,timeout=20)
            return p.returncode==0 and json.loads(p.stdout)
        suite=run_node(seller)
        assert suite
        def verify(candidate):return run_node({'candidate':candidate,'seller':seller},True)
        std=StandardJournal(root/'state',anchor=anchor)
        refuse(lambda:std.fixture_prepare(*args,suite,verify))
        altered=json.loads(json.dumps(suite));altered['documents'][0]['invoiceHash']=altered['documents'][1]['invoiceHash']
        refuse(lambda:std.fixture_prepare(*args,altered,verify,isolated_test=True))
        prepared=std.fixture_prepare(*args,suite,verify,isolated_test=True)
        assert prepared==std.fixture_prepare(*args,suite,verify,isolated_test=True)
        calls=[]
        def pass_fixture(req):
            assert req.path=='/e-invoicing/simulation/compliance/invoices'
            assert req.headers['Authorization']=='Basic '+base64.b64encode((token_text+':'+secret).encode()).decode()
            assert 'OTP' not in req.headers and 'Clearance-Status' not in req.headers
            wire=json.loads(req.body)
            d=suite['documents'][len(calls)]
            assert wire=={k:d[k] for k in ('uuid','invoiceHash','invoice')}
            calls.append(wire['uuid'])
            warning=len(calls)==2
            result={'validationResults':{'status':'WARNING' if warning else 'PASS','infoMessages':[],
                                         'warningMessages':[{'status':'WARNING','type':'WARNING','code':'BR-KSA-TEST','message':'Synthetic warning','category':'test'}] if warning else [],'errorMessages':[]},
                    'clearanceStatus':'CLEARED','reportingStatus':None,'qrSellertStatus':None,'qrBuyertStatus':None}
            return Observation(202 if warning else 200,True,json.dumps(result).encode())
        refuse(lambda:std.fixture_step(*args,'381',verify,pass_fixture,isolated_test=True))
        refuse(lambda:std.fixture_step(*args,'388',verify,pass_fixture))
        saved_before=std.path.read_bytes()
        first=std.fixture_step(*args,'388',verify,pass_fixture,isolated_test=True)
        assert first['classification']=='STANDARD_CHECK_CANDIDATE_PASSED'
        assert first==std.fixture_step(*args,'388',verify,lambda _ : (_ for _ in ()).throw(AssertionError('must not send again')),isolated_test=True)
        second=std.fixture_step(*args,'383',verify,pass_fixture,isolated_test=True)
        assert second['classification']=='STANDARD_CHECK_CANDIDATE_PASSED' and second['warnings']==1
        # Unknown response on the third stage, never a retry.
        third=std.fixture_step(*args,'381',verify,lambda _:Observation(None,False,None),isolated_test=True)
        assert third['classification']=='OUTCOME_UNKNOWN_HOLD'
        assert third==std.fixture_step(*args,'381',verify,lambda _ : (_ for _ in ()).throw(AssertionError('must not send again')),isolated_test=True)
        assert len(calls)==2
        assert _status(Observation(303,False,None))[0]=='OUTCOME_UNKNOWN_HOLD'
        assert _status(Observation(200,True,b'{"validationResults":{},"validationResults":{}}'))[0]=='SCHEMA_UNVERIFIED_HOLD'
        with sqlite3.connect(std.path) as db:
            for table in ('std_suite','std_dispatch','std_observation'):
                for op in (f'UPDATE {table} SET request_id=request_id',f'DELETE FROM {table}',f'INSERT OR REPLACE INTO {table} SELECT * FROM {table}'):
                    refuse(lambda:db.execute(op));db.rollback()
        audit=std.path.read_bytes()
        assert token_text.encode() not in audit and secret.encode() not in audit
        std.path.write_bytes(saved_before)
        restored=StandardJournal(root/'state',anchor=anchor)
        refuse(lambda:restored.fixture_step(*args,'388',verify,pass_fixture,isolated_test=True))
        assert len(calls)==2
        print('PASS actual ERP UBL/XSD/C14N fixture document suite; exact Basic-auth wire, 200/202, out-of-order, unknown and duplicate replay denial, stale DB external anchor, immutable history and secret redaction')
        quarantine=evidence.directory/(request+'.response.quarantine')
        quarantine.write_bytes(raw+b' ')
        refuse(lambda:evidence.observe(*args))
        quarantine.write_bytes(raw)
        marker=root/'anchor'/('request-'+request)
        marker.write_bytes(b'wrong')
        refuse(lambda:evidence.observe(*args))
        print('PASS actual protected synthetic self-signature, subject/SAN/template/certificate constraints, issuer separation, immutable evidence, exact quarantine and anchor, replay, secret redaction; no authority traffic')

if __name__=='__main__':main()
