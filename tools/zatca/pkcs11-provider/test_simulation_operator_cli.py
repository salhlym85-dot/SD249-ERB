import contextlib, hashlib, io, json, os, pathlib, secrets, sqlite3, ssl, subprocess, sys, tempfile, uuid
from unittest.mock import patch
from asn1crypto import pem
import base64
import pkcs11
from provider import ProtectedKeys, Scope, ProviderError
from simulation_operator_cli import Preparation, OperatorError, _bounded_post_candidate, _luks2, _host, main
from test_provider import setup_token, MODULE

def refuse(fn):
    try:fn()
    except (OperatorError,ProviderError,sqlite3.IntegrityError):return
    raise AssertionError('expected hold')

def main_test():
    with tempfile.TemporaryDirectory(prefix='sumou-sim-cli-') as tmp:
        root=pathlib.Path(tmp);(root/'tokens').mkdir(mode=0o700);(root/'locks').mkdir(mode=0o700)
        cfg=root/'softhsm2.conf';cfg.write_text(f'directories.tokendir = {root/"tokens"}\nobjectstore.backend = file\nlog.level = ERROR\nslots.removable = false\n')
        os.environ['SOFTHSM2_CONF']=str(cfg)
        pin=secrets.token_hex(12);setup_token('SYNTHETIC-SIM-CLI',pin,secrets.token_hex(12))
        token=pkcs11.lib(str(MODULE)).get_token(token_label='SYNTHETIC-SIM-CLI')
        provider=ProtectedKeys(MODULE,token.serial,'simulation',root/'locks',lambda:pin)
        scope=Scope('simulation','operator-fictional-only');request=str(uuid.uuid4())
        profile={'commonName':scope.egs,'manufacturer':'Synthetic ERP','model':'Synthetic Model','serial':'TEST-01','organizationIdentifier':'300000000000003','organizationalUnit':'فرع تجريبي','organizationName':'شركة تجريبية','country':'SA','functionality':'1000','location':'عنوان تجريبي','industry':'خدمات تجريبية'}
        (root/'state').mkdir(mode=0o700)
        pin_file=root/'pin';pin_file.write_text(pin);pin_file.chmod(0o600);cfg.chmod(0o600)
        host_config=root/'host.json';host_config.write_text(json.dumps({'environment':'simulation','hostRoot':str(root),'stateDirectory':str(root/'state'),'lockDirectory':str(root/'locks'),'tokenDirectory':str(root/'tokens'),'module':str(MODULE),'moduleSha256':hashlib.sha256(MODULE.read_bytes()).hexdigest(),'tokenSerialHex':token.serial.hex(),'pinFile':str(pin_file)}));host_config.chmod(0o600)
        operator_config=root/'operator.json'
        inp={'environment':'simulation','egsId':scope.egs,'requestId':request,'softhsmConfig':str(cfg),'profile':profile}
        operator_config.write_text(json.dumps(inp));operator_config.chmod(0o600)
        # Actual private inputs/module/token, only mount and memory gates stubbed.
        with patch('simulation_host_preflight.filesystem',return_value='ext4'),patch('simulation_operator_cli._luks2'),patch('simulation_operator_cli._no_core_and_lock_memory'):
            checked=_host(host_config,operator_config)
            assert checked[1:]==(scope,request,profile,root/'state')
            operator_config.write_text(json.dumps({**inp,'otp':'synthetic'}))
            refuse(lambda:_host(host_config,operator_config))
            operator_config.write_text(json.dumps(inp))
            good_config=cfg.read_text();cfg.write_text(good_config+'objectstore.backend = db\n')
            refuse(lambda:_host(host_config,operator_config));cfg.write_text(good_config)
        print('PASS actual private config/module/token validation and malformed config denial; LUKS/memory check stubbed only here')
        prep=Preparation(root/'state');proof=prep.prepare(provider,scope,request,profile)
        arch=prep.directory/(request+'.csr.der');der=arch.read_bytes()
        assert not proof['otpEntryReady'] and not proof['productionEnabled'] and not proof['transmissionEnabled'] and arch.stat().st_mode&0o077==0
        assert Preparation(root/'state').prepare(provider,scope,request,profile)==proof and arch.read_bytes()==der
        refuse(lambda:prep.prepare(provider,scope,request,{**profile,'industry':'changed'}))
        refuse(lambda:prep.prepare(provider,scope,str(uuid.uuid4()),profile))
        refuse(lambda:prep.prepare(provider,Scope('sandbox',scope.egs),request,profile))
        with sqlite3.connect(prep.path) as db:
            for table in ('prep_intent','prep_key','prep_csr'):
                for statement in (f'UPDATE {table} SET request_id=request_id',f'DELETE FROM {table}',f'INSERT OR REPLACE INTO {table} SELECT * FROM {table}'):
                    refuse(lambda:db.execute(statement));db.rollback()
        arch.unlink()
        refuse(lambda:prep.prepare(provider,scope,request,profile))
        assert not arch.exists()
        print('PASS real protected token, exact archived CSR replay, changed/replacement/missing archive denied, immutable SQL')
        # Crash after archive fsync but before proof insertion: manually reproduce
        # independently with a private fixture journal, not on any real disk.
        s2=Scope('simulation','operator-fictional-crash');r2=str(uuid.uuid4());p2={**profile,'commonName':s2.egs}
        prep2=Preparation(root/'crash-state')
        original=prep2._tx
        n=[0]
        @contextlib.contextmanager
        def crash_before_commit():
            n[0]+=1
            with original() as db:
                yield db
                if n[0]==3:raise OperatorError('synthetic crash')
        with patch.object(prep2,'_tx',crash_before_commit):
            refuse(lambda:prep2.prepare(provider,s2,r2,p2))
        a2=prep2.directory/(r2+'.csr.der');original_bytes=a2.read_bytes()
        assert Preparation(root/'crash-state').prepare(provider,s2,r2,p2)['signatureVerified']
        assert a2.read_bytes()==original_bytes
        print('PASS interrupted final receipt recovers existing exact archive, no resign')
        # Real CLI live issue gate refuses before reading any input or OTP.
        out=io.StringIO()
        with contextlib.redirect_stdout(out),patch('simulation_operator_cli._local_noecho_otp',side_effect=AssertionError('OTP touched')),patch('simulation_operator_cli._host',side_effect=AssertionError('host touched')):
            assert main(['issue','/nonexistent','/nonexistent'])==1
        assert json.loads(out.getvalue())['code']=='LIVE_SIMULATION_SCHEMA_TRUST_RECOVERY_REVIEW_REQUIRED'
        try:_luks2([root])
        except OperatorError:pass
        else:raise AssertionError('test fixture unexpectedly on LUKS2; test requires isolated non-LUKS mount')
        print('PASS actual non-LUKS cloud rejected; live option denied before host/OTP')
        # Verify the real guard in a separate process. A deliberately reduced
        # memlock limit must refuse before any provider/PIN access.
        code=("import resource; from simulation_operator_cli import _no_core_and_lock_memory, OperatorError; "
              "resource.setrlimit(resource.RLIMIT_MEMLOCK,(0,0)); "
              "\ntry: _no_core_and_lock_memory()\nexcept OperatorError as e: assert str(e)=='PROCESS_MEMORY_LOCK_FAILED'\nelse: raise AssertionError('guard failed open')")
        r=subprocess.run([sys.executable,'-B','-c',code],cwd=pathlib.Path(__file__).parent,capture_output=True,timeout=20)
        assert r.returncode==0, r.stderr.decode()
        print('PASS actual process rejects zero memory-lock allowance before token access')
        class Response:
            def __init__(self,status,content):self.status=status;self.content=io.BytesIO(content)
            def getheader(self,key,default):return 'application/json'
            def read(self,n):return self.content.read(n)
        class Connection:
            sock=None
            def __init__(self,status,content):self.status=status;self.content=content;self.calls=0;self.closed=False
            def request(self,method,path,body,headers):
                self.calls+=1;assert method=='POST' and path=='/e-invoicing/simulation/compliance'
                assert headers['Accept-Version']=='V2' and headers['OTP']=='012345' and 'Authorization' not in headers
                assert pem.unarmor(base64.b64decode(json.loads(body)['csr']))[2]==der
            def getresponse(self):return Response(self.status,self.content)
            def close(self):self.closed=True
        for status,content,expected in [(200,b'{"fixture":true}',(200,{'fixture':True})),(303,b'{}',(None,None)),(200,b'x'*262145,(None,None)),(200,b'{"a":1,"a":2}',(None,None))]:
            c=Connection(status,content)
            def factory(host,port,timeout,context):
                assert host=='gw-fatoora.zatca.gov.sa' and port==443 and timeout==10
                assert context.check_hostname and context.verify_mode==ssl.CERT_REQUIRED and context.minimum_version>=ssl.TLSVersion.TLSv1_2
                return c
            assert _bounded_post_candidate(der,'012345',factory)==expected and c.calls==1 and c.closed
        print('PASS fixed endpoint, TLS verification context, bounded response, duplicate JSON and redirect blocked; explicit connection fixture only')
if __name__=='__main__':main_test()
