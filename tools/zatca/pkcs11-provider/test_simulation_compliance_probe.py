import base64, datetime as dt, hashlib, http.client, http.server, json, os, pathlib, secrets, socket, sqlite3, ssl, subprocess, sys, tempfile, threading, uuid
from asn1crypto import pem
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
import pkcs11
from provider import ProtectedKeys, Scope, ProviderError, read_pin_fd
from simulation_compliance_probe import InitialProbe, Observation, HOST, PATH, LIMIT, _exchange, _native_authority_sender
from simulation_operator_cli import OperatorError
from simulation_dispatch_anchor import DispatchAnchor, AnchorError
from test_provider import setup_token, MODULE

def refused(fn):
    try:fn()
    except (OperatorError,ProviderError,sqlite3.IntegrityError,AnchorError):return
    raise AssertionError('expected hold')

def main():
    with tempfile.TemporaryDirectory(prefix='sumou-initial-probe-') as tmp:
        root=pathlib.Path(tmp);(root/'tokens').mkdir(mode=0o700);(root/'locks').mkdir(mode=0o700)
        cfg=root/'softhsm2.conf';cfg.write_text(f'directories.tokendir = {root/"tokens"}\nobjectstore.backend = file\nlog.level = ERROR\nslots.removable = false\n')
        os.environ['SOFTHSM2_CONF']=str(cfg);pin=secrets.token_hex(12);setup_token('SYNTHETIC-INITIAL-PROBE',pin,secrets.token_hex(12))
        token=pkcs11.lib(str(MODULE)).get_token(token_label='SYNTHETIC-INITIAL-PROBE')
        provider=ProtectedKeys(MODULE,token.serial,'simulation',root/'locks',lambda:pin)
        (root/'state').mkdir(mode=0o700);(root/'anchor').mkdir(mode=0o700)
        anchor=DispatchAnchor.provision(root/'anchor',root/'state',isolated_test=True)
        probe=InitialProbe(root/'state',anchor=anchor)
        def case(n):
            scope=Scope('simulation','synthetic-initial-'+str(n));request=str(uuid.uuid4())
            profile={'commonName':scope.egs,'manufacturer':'Synthetic ERP','model':'Model','serial':str(n),'organizationIdentifier':'300000000000003','organizationalUnit':'Test branch','organizationName':'Synthetic Company','country':'SA','functionality':'1000','location':'Imaginary place','industry':'Test services'}
            return (provider,scope,request,profile)
        args=case(1);calls=[];otp='012345';secret='SYNTHETIC_RESPONSE_SECRET'
        def invoke(a,sender,confirm=lambda:'SIMULATION ONLY',otp_source=lambda:otp):
            return probe.fixture_issue(*a,isolated_test=True,confirm=confirm,otp_source=otp_source,sender=sender)
        refused(lambda:invoke(args,lambda *_:None))
        proof=probe.prepare(*args);der=(probe.directory/(args[2]+'.csr.der')).read_bytes()
        pub=provider.public(args[1],'p11:'+provider._id(args[1],args[2]).hex())
        signer=ec.generate_private_key(ec.SECP256K1());name=x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,'SYNTHETIC CA')]);now=dt.datetime.now(dt.timezone.utc)
        cert=x509.CertificateBuilder().issuer_name(name).subject_name(name).public_key(serialization.load_der_public_key(pub)).serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(days=1)).not_valid_after(now+dt.timedelta(days=1)).sign(signer,hashes.SHA256())
        cert_token=base64.b64encode(base64.b64encode(cert.public_bytes(serialization.Encoding.DER))).decode()
        raw=json.dumps({'requestID':1122334455,'dispositionMessage':'ISSUED','binarySecurityToken':cert_token,'secret':secret}).encode()
        def sender(d,o):assert d==der and o==otp;calls.append(1);return Observation(200,True,raw)
        refused(lambda:invoke(args,sender,confirm=lambda:'production'))
        refused(lambda:invoke(args,sender,otp_source=lambda:'bad'))
        assert calls==[]
        backup=probe.path.read_bytes()
        result=invoke(args,sender)
        assert result['classification']=='LOCAL_CERTIFICATE_CANDIDATE_KEY_MATCHED_HOLD' and not result['usableCredential'] and not result['officialCertificateVerified']
        assert calls==[1]
        quarantine=probe.directory/(args[2]+'.response.quarantine')
        assert quarantine.read_bytes()==raw and quarantine.stat().st_mode&0o077==0
        assert result['raw_sha']==hashlib.sha256(raw).hexdigest()
        restart=InitialProbe(root/'state',anchor=DispatchAnchor(root/'anchor',root/'state',isolated_test=True))
        def never(*_):raise AssertionError('replay invoked input/transport')
        assert restart.fixture_issue(*args,isolated_test=True,confirm=never,otp_source=never,sender=never)==result
        refused(lambda:invoke((*args[:3],{**args[3],'industry':'changed'}),sender))
        with sqlite3.connect(probe.path) as db:
            for table in ('initial_dispatch','initial_observation'):
                for sql in (f'UPDATE {table} SET request_id=request_id',f'DELETE FROM {table}',f'INSERT OR REPLACE INTO {table} SELECT * FROM {table}'):
                    refused(lambda:db.execute(sql));db.rollback()
        audit=probe.path.read_bytes()
        for sensitive in (raw,secret.encode(),otp.encode(),cert_token.encode(),b'1122334455',der):assert sensitive not in audit
        quarantine.unlink()
        assert restart.fixture_issue(*args,isolated_test=True,confirm=never,otp_source=never,sender=never)['classification']=='QUARANTINE_INTEGRITY_HOLD'
        print('PASS exact archived CSR, confirmation/OTP gate, one durable fixture dispatch, matching cert quarantined, audit redaction, replay, missing quarantine hold')
        # Actual vault pre-dispatch SQLite backup restore, independent anchor retained.
        probe.path.write_bytes(backup)
        (root/'alternate-anchor').mkdir(mode=0o700)
        another=DispatchAnchor.provision(root/'alternate-anchor',root/'state',isolated_test=True)
        refused(lambda:InitialProbe(root/'state',anchor=another))
        restored=InitialProbe(root/'state',anchor=DispatchAnchor(root/'anchor',root/'state',isolated_test=True))
        assert restored.fixture_issue(*args,isolated_test=True,confirm=never,otp_source=never,sender=never)['classification']=='EXTERNAL_DISPATCH_ANCHOR_HOLD'
        assert calls==[1]
        # Anchor bytes must not contain any clear company fields, secrets, CSR, token.
        for f in (root/'anchor').iterdir():
            b=f.read_bytes()
            for rawval in (secret.encode(),otp.encode(),cert_token.encode(),der,b'Synthetic Company',args[1].egs.encode()):assert rawval not in b
        print('PASS restored pre-dispatch vault prevented by independent anchor; hash-only marker bytes')

        a2=case(2);probe.prepare(*a2)
        public_input=root/'synthetic-crash-input.json'
        public_input.write_text(json.dumps({'scope':a2[1].egs,'request':a2[2],'profile':a2[3]}))
        def child(mode):
            r,w=os.pipe();os.write(w,pin.encode());os.close(w)
            try:return subprocess.run([sys.executable,__file__,mode,str(root),token.serial.hex(),str(r),str(public_input)],pass_fds=(r,),capture_output=True)
            finally:os.close(r)
        assert child('crash').returncode==99
        replay=child('replay')
        assert replay.returncode==0 and b'INITIAL_OUTCOME_UNKNOWN_HOLD' in replay.stdout
        assert restart.fixture_issue(*a2,isolated_test=True,confirm=never,otp_source=never,sender=never)['classification']=='INITIAL_OUTCOME_UNKNOWN_HOLD'
        refused(lambda:restart.live_issue(*a2))
        refused(lambda:_native_authority_sender(der,otp))
        print('PASS abrupt child exit and independent process restart remain held; native live entry blocked')
        a3=case(3);probe.prepare(*a3)
        public_input.write_text(json.dumps({'scope':a3[1].egs,'request':a3[2],'profile':a3[3]}))
        assert child('anchor-crash').returncode==98
        replay=child('replay')
        assert replay.returncode==0 and b'EXTERNAL_DISPATCH_ANCHOR_HOLD' in replay.stdout
        print('PASS actual crash between external marker and vault dispatch is permanently held')

        # Actual loopback TLS transport, no authority DNS or network. A
        # fictional private CA is installed ONLY in the injected test context.
        ca=ec.generate_private_key(ec.SECP256R1())
        ca_name=x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,'SYNTHETIC LOCAL TLS CA')])
        ca_cert=x509.CertificateBuilder().subject_name(ca_name).issuer_name(ca_name).public_key(ca.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(days=1)).not_valid_after(now+dt.timedelta(days=1)).add_extension(x509.BasicConstraints(ca=True,path_length=0),critical=True).sign(ca,hashes.SHA256())
        leaf=ec.generate_private_key(ec.SECP256R1())
        leaf_cert=x509.CertificateBuilder().subject_name(x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,HOST)])).issuer_name(ca_name).public_key(leaf.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(days=1)).not_valid_after(now+dt.timedelta(days=1)).add_extension(x509.SubjectAlternativeName([x509.DNSName(HOST)]),critical=False).sign(ca,hashes.SHA256())
        keypath=root/'tls.key';keypath.write_bytes(leaf.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()));keypath.chmod(0o600)
        certpath=root/'tls.pem';certpath.write_bytes(leaf_cert.public_bytes(serialization.Encoding.PEM))
        selected={'status':200,'body':raw};received=[]
        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self,*_):pass
            def do_POST(self):
                data=self.rfile.read(int(self.headers['Content-Length']))
                received.append((self.path,self.headers['OTP'],self.headers['Accept-Version'],pem.unarmor(base64.b64decode(json.loads(data)['csr']))[2]))
                self.send_response(selected['status']);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(selected['body'])));self.end_headers()
                try:self.wfile.write(selected['body'])
                except (OSError,ssl.SSLError):pass
        server=http.server.HTTPServer(('127.0.0.1',0),Handler)
        tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.minimum_version=ssl.TLSVersion.TLSv1_2;tls.load_cert_chain(certpath,keypath)
        server.socket=tls.wrap_socket(server.socket,server_side=True)
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            class LocalConnection(http.client.HTTPSConnection):
                def connect(self):
                    # Test only: loopback TCP, preserve exact hostname verification.
                    s=socket.create_connection(('127.0.0.1',server.server_port),self.timeout)
                    self.sock=self._context.wrap_socket(s,server_hostname=self.host)
            def factory(host,port,timeout,context):
                assert host==HOST and port==443 and context.check_hostname and context.verify_mode==ssl.CERT_REQUIRED
                context.load_verify_locations(cadata=ca_cert.public_bytes(serialization.Encoding.PEM).decode())
                return LocalConnection(host,port,timeout=timeout,context=context)
            good=_exchange(der,otp,factory)
            assert good==Observation(200,True,raw) and received[-1]==(PATH,otp,'V2',der)
            selected['status']=303;assert _exchange(der,otp,factory)==Observation(303,False,None)
            selected.update(status=200,body=b'x'*(LIMIT+1));assert _exchange(der,otp,factory)==Observation(200,False,None)
            def untrusted(host,port,timeout,context):return LocalConnection(host,port,timeout=timeout,context=context)
            assert _exchange(der,otp,untrusted)==Observation(None,False,None)
            assert len(received)==3
        finally:server.shutdown();server.server_close();thread.join(timeout=5)
        print('PASS real loopback TLS with hostname validation, exact HTTPS request, redirect and oversize hold, untrusted CA refused; no authority traffic')
def child_main():
    mode,root,serial,fd,public_input=sys.argv[1:]
    root=pathlib.Path(root);pin=read_pin_fd(int(fd))
    provider=ProtectedKeys(MODULE,bytes.fromhex(serial),'simulation',root/'locks',lambda:pin)
    q=json.loads(pathlib.Path(public_input).read_text())
    def never(*_):raise AssertionError('restart must not invoke input/transport')
    if mode=='anchor-crash':
        import simulation_dispatch_anchor as anchor_module
        original=anchor_module._write_new
        def cut(fd,name,data):
            original(fd,name,data)
            os._exit(98)
        anchor_module._write_new=cut
    result=InitialProbe(root/'state',anchor=DispatchAnchor(root/'anchor',root/'state',isolated_test=True)).fixture_issue(provider,Scope('simulation',q['scope']),q['request'],q['profile'],isolated_test=True,
        confirm=(lambda:'SIMULATION ONLY') if mode in ('crash','anchor-crash') else never,
        otp_source=(lambda:'012345') if mode in ('crash','anchor-crash') else never,
        sender=(lambda *_:os._exit(99)) if mode in ('crash','anchor-crash') else never)
    print(result['classification'])
if __name__=='__main__':
    if len(sys.argv)>1:child_main()
    else:main()
