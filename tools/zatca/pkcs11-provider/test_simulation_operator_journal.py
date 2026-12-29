import base64, datetime as dt, json, os, pathlib, secrets, sqlite3, subprocess, sys, tempfile, uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from asn1crypto import pem
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
import pkcs11
from provider import ProtectedKeys, Scope, ProviderError, read_pin_fd
from simulation_csr_candidate import make_candidate
from simulation_operator_journal import SimulationJournal, JournalError, COMPLIANCE_URL
from test_provider import setup_token, MODULE

def refused(fn):
    try:fn()
    except (JournalError,ProviderError,sqlite3.IntegrityError):return
    raise AssertionError('expected denial')

def main():
    with tempfile.TemporaryDirectory(prefix='sumou-sim-operator-') as tmp:
        root=pathlib.Path(tmp);(root/'tokens').mkdir(mode=0o700);(root/'locks').mkdir(mode=0o700)
        config=root/'softhsm2.conf';config.write_text(f'directories.tokendir = {root/"tokens"}\nobjectstore.backend = file\nlog.level = ERROR\nslots.removable = false\n')
        os.environ['SOFTHSM2_CONF']=str(config)
        pin=secrets.token_hex(12);setup_token('SYNTHETIC-SIM-JOURNAL',pin,secrets.token_hex(12))
        token=pkcs11.lib(str(MODULE)).get_token(token_label='SYNTHETIC-SIM-JOURNAL')
        provider=ProtectedKeys(MODULE,token.serial,'simulation',root/'locks',lambda:pin)
        def new(n):
            scope=Scope('simulation','synthetic-journal-'+str(n));req=str(uuid.uuid4());key=provider.generate(scope,req)
            p={'commonName':scope.egs,'manufacturer':'Synthetic ERP','model':'Model','serial':'TEST-'+str(n),'organizationIdentifier':'300000000000003','organizationalUnit':'Test branch','organizationName':'Synthetic Company','country':'SA','functionality':'1000','location':'Imaginary place','industry':'Test services'}
            der,_=make_candidate(provider,scope,key['handle'],p,isolated_test=True)
            return (provider,scope,req,key['handle'],der,p),key['spki']
        signer=ec.generate_private_key(ec.SECP256K1())
        name=x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,'SYNTHETIC CA ONLY')])
        def certificate(spki,expired=False):
            now=dt.datetime.now(dt.timezone.utc)
            cert=x509.CertificateBuilder().issuer_name(name).subject_name(name).public_key(serialization.load_der_public_key(spki)).serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(days=3)).not_valid_after(now+dt.timedelta(days=-1 if expired else 1)).sign(signer,hashes.SHA256())
            b=cert.public_bytes(serialization.Encoding.DER)
            return base64.b64encode(base64.b64encode(b)).decode()
        calls=[];otp_count=[];otp='012345';secret='SYNTHETIC_SECRET_MUST_NOT_PERSIST'
        args,spki=new(1);cert=certificate(spki)
        def good(r):
            calls.append(1)
            assert r.url==COMPLIANCE_URL and r.method=='POST' and r.headers['OTP']==otp and r.headers['Accept-Version']=='V2'
            assert 'Authorization' not in r.headers and set(r.body)=={'csr'}
            assert pem.unarmor(base64.b64decode(r.body['csr']))[2]==args[4]
            assert otp not in repr(r) and r.body['csr'] not in repr(r)
            return 200,{'requestID':123456789,'dispositionMessage':'ISSUED','binarySecurityToken':cert,'secret':secret,'errors':None}
        def otp_source():otp_count.append(1);return otp
        j=SimulationJournal(root/'journal',isolated_test=True,fixture=good)
        refused(lambda:j.issue(*args,otp_source=otp_source))
        assert j.reserve(*args)['classification']=='LOCAL_INTENT_READY'
        assert j.reserve(*args)['classification']=='LOCAL_INTENT_READY'
        refused(lambda:j.issue(*args,otp_source=lambda:'bad'))
        assert not calls
        proof=j.issue(*args,otp_source=otp_source)
        assert proof['classification']=='LOCAL_CERTIFICATE_CANDIDATE_KEY_MATCHED_HOLD' and not proof['officialCertificateVerified']
        assert len(calls)==len(otp_count)==1
        j2=SimulationJournal(root/'journal',isolated_test=True,fixture=lambda _: (_ for _ in ()).throw(AssertionError('replay invoked fixture')))
        assert j2.issue(*args,otp_source=lambda: (_ for _ in ()).throw(AssertionError('replay read OTP')))==proof
        assert j2.reserve(*args)==proof
        changed=list(args);changed[5]={**args[5],'industry':'different'}
        refused(lambda:j2.reserve(*changed))
        # Re-sign same profile, same key: exact signed bytes must not change.
        der2,_=make_candidate(provider,args[1],args[3],args[5],isolated_test=True)
        if der2!=args[4]:
            changed=list(args);changed[4]=der2;refused(lambda:j2.reserve(*changed))
        # Reissue new key in same EGS: permanent hold, no replacement.
        newreq=str(uuid.uuid4());newkey=provider.generate(args[1],newreq);newder,_=make_candidate(provider,args[1],newkey['handle'],args[5],isolated_test=True)
        refused(lambda:j2.reserve(provider,args[1],newreq,newkey['handle'],newder,args[5]))
        print('PASS exact CSR/key intent, single fixture dispatch, reopen/replay, changed and replacement denied')
        for i,kind in enumerate(['wrongkey','expired','malformed','extra','timeout','error'],2):
            a,s=new(i)
            def mock(_):
                if kind=='timeout':raise TimeoutError(secret)
                b={'requestID':7654321,'dispositionMessage':'ISSUED','binarySecurityToken':certificate(spki if kind=='wrongkey' else s,kind=='expired'),'secret':secret}
                if kind=='malformed':b['binarySecurityToken']='not-base64'
                if kind=='extra':b['unexpected']=secret
                if kind=='error':return 400,{'errors':[{'message':secret}]}
                return 200,b
            jc=SimulationJournal(root/'journal',isolated_test=True,fixture=mock);jc.reserve(*a)
            result=jc.issue(*a,otp_source=lambda:otp)
            expected={'wrongkey':'CERTIFICATE_PUBLIC_KEY_MISMATCH_HOLD','expired':'CERTIFICATE_NOT_CURRENT_HOLD','timeout':'TRANSPORT_OUTCOME_UNKNOWN_HOLD'}.get(kind,'RESPONSE_SCHEMA_UNVERIFIED_HOLD')
            assert result['classification']==expected and result['certificate_sha'] is None
            assert jc.issue(*a,otp_source=lambda: (_ for _ in ()).throw(AssertionError('replay read OTP')))==result
        print('PASS wrong key, expired, malformed, unknown fields, timeout and 400 hold')
        a,_=new(9)
        j.reserve(*a)
        public_input=root/'synthetic-crash-input.json'
        public_input.write_text(json.dumps({'profile':a[5],'der':base64.b64encode(a[4]).decode(),'request':a[2],'handle':a[3],'scope':a[1].egs}))
        def child(mode):
            r,w=os.pipe();os.write(w,pin.encode());os.close(w)
            try:return subprocess.run([sys.executable,__file__,mode,str(root),token.serial.hex(),str(r),str(public_input)],pass_fds=(r,),capture_output=True)
            finally:os.close(r)
        killed=child('crash')
        assert killed.returncode==99
        replay=child('replay')
        assert replay.returncode==0 and b'DISPATCH_OUTCOME_UNKNOWN_HOLD' in replay.stdout
        assert j2.issue(*a,otp_source=lambda: (_ for _ in ()).throw(AssertionError('replay read OTP')))['classification']=='DISPATCH_OUTCOME_UNKNOWN_HOLD'
        print('PASS actual abrupt child-process exit and independent process restart prevents retry')
        a,s=new(10);enter=Event();release=Event();count=[]
        def concurrent_fixture(_):
            count.append(1);enter.set()
            assert release.wait(5)
            return 200,{'requestID':445566,'dispositionMessage':'ISSUED','binarySecurityToken':certificate(s),'secret':secret}
        jc=SimulationJournal(root/'journal',isolated_test=True,fixture=concurrent_fixture);jc.reserve(*a)
        with ThreadPoolExecutor(max_workers=8) as pool:
            first=pool.submit(jc.issue,*a,otp_source=lambda:otp)
            assert enter.wait(5)
            contenders=[pool.submit(j2.issue,*a,otp_source=lambda: (_ for _ in ()).throw(AssertionError('concurrent read OTP'))) for _ in range(7)]
            try:
                assert all(f.result(timeout=5)['classification']=='DISPATCH_OUTCOME_UNKNOWN_HOLD' for f in contenders)
            finally:release.set()
            assert first.result(timeout=5)['classification']=='LOCAL_CERTIFICATE_CANDIDATE_KEY_MATCHED_HOLD'
        assert count==[1]
        print('PASS eight concurrent issuance attempts, exactly one dispatch, seven held')
        with sqlite3.connect(j.path) as db:
            for table in ['intent','dispatch','observation']:
                for sql in [f'UPDATE {table} SET request_id=request_id',f'DELETE FROM {table}',f'INSERT OR REPLACE INTO {table} SELECT * FROM {table} LIMIT 1']:
                    refused(lambda:db.execute(sql));db.rollback()
        raw=j.path.read_bytes()
        for sensitive in [otp.encode(),secret.encode(),cert.encode(),args[4],b'123456789']:
            assert sensitive not in raw
        assert j.path.stat().st_mode&0o077==0
        refused(lambda:SimulationJournal(root/'journal',fixture=good))
        print('PASS append-only SQL protections, no persisted OTP/secret/token/CSR/raw requestID, owner-only DB, no production')
def child_main():
    mode,root,serial,fd,public_input=sys.argv[1:]
    root=pathlib.Path(root)
    pin=read_pin_fd(int(fd))
    provider=ProtectedKeys(MODULE,bytes.fromhex(serial),'simulation',root/'locks',lambda:pin)
    q=json.loads(pathlib.Path(public_input).read_text())
    def fixture(_):
        if mode=='crash':os._exit(99)
        raise AssertionError('restart must not dispatch')
    j=SimulationJournal(root/'journal',isolated_test=True,fixture=fixture)
    result=j.issue(provider,Scope('simulation',q['scope']),q['request'],q['handle'],base64.b64decode(q['der']),q['profile'],otp_source=lambda:'012345' if mode=='crash' else (_ for _ in ()).throw(AssertionError('restart read OTP')))
    print(result['classification'])
if __name__=='__main__':
    if len(sys.argv)>1:child_main()
    else:main()
