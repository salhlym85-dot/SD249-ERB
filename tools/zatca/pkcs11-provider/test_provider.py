import os,tempfile, pathlib,secrets,subprocess,uuid,hashlib,sys
import pexpect
BASE=pathlib.Path(__file__).resolve().parent
MODULE=pathlib.Path(os.environ.get('SUMOU_TEST_PKCS11_MODULE',BASE/'deps/usr/lib/x86_64-linux-gnu/softhsm/libsofthsm2.so')).resolve()
UTIL=pathlib.Path(os.environ.get('SUMOU_TEST_SOFTHSM_UTIL',BASE/'deps/usr/bin/softhsm2-util')).resolve()
def setup_token(label,pin,sopin):
    child=pexpect.spawn(str(UTIL),['--init-token','--free','--label',label,'--module',str(MODULE)],encoding='utf-8',timeout=15,echo=False)
    # Match only prompt; no transcript/output or PIN in command args.
    for prompt,secret in [('re-enter.*SO PIN',sopin),('re-enter.*user PIN',pin)]:
        child.expect('(?i)(?:enter|provide).*PIN[^\r\n]*:')
        child.sendline(secret)
        child.expect('(?i)(?:re-?enter|again|confirm).*PIN[^\r\n]*:')
        child.sendline(secret)
    child.expect(pexpect.EOF)
    child.close()
    assert child.exitstatus==0, 'synthetic token initialization failed'
def main():
    with tempfile.TemporaryDirectory(prefix='sumou-p11-') as tmp:
        root=pathlib.Path(tmp); (root/'tokens').mkdir(mode=0o700); (root/'locks').mkdir(mode=0o700)
        conf=root/'softhsm2.conf'; conf.write_text(f'directories.tokendir = {root/"tokens"}\nobjectstore.backend = file\nlog.level = ERROR\nslots.removable = false\n')
        os.environ['SOFTHSM2_CONF']=str(conf)
        pin=secrets.token_hex(12); sopin=secrets.token_hex(12)
        setup_token('SUMOU-SYNTHETIC-SANDBOX',pin,sopin)
        pin2=secrets.token_hex(12);sopin2=secrets.token_hex(12)
        setup_token('SUMOU-SYNTHETIC-SIMULATION',pin2,sopin2)
        import pkcs11
        from provider import ProtectedKeys, Scope, ProviderError, read_pin_fd, ProviderSet
        lib=pkcs11.lib(str(MODULE))
        token=lib.get_token(token_label='SUMOU-SYNTHETIC-SANDBOX')
        provider=ProtectedKeys(MODULE,token.serial,'sandbox',root/'locks',lambda:pin)
        scope=Scope('sandbox','egs-test-01')
        request=str(uuid.uuid4()); result=provider.generate(scope,request)
        print('generation PASS',result['attributes'])
        assert provider.generate(scope,request)==result; print('duplicate PASS')
        spki=root/'key.der';spki.write_bytes(result['spki'])
        msg=root/'message'; msg.write_bytes(b'isolated synthetic signing test')
        digest=hashlib.sha256(msg.read_bytes()).digest()
        sig=root/'sig.der';sig.write_bytes(provider.sign_digest(scope,result['handle'],digest))
        pub=root/'key.pem'
        subprocess.run(['openssl','pkey','-pubin','-inform','DER','-in',str(spki),'-out',str(pub)],check=True)
        subprocess.run(['openssl','dgst','-sha256','-verify',str(pub),'-signature',str(sig),str(msg)],check=True)
        msg.write_bytes(b'wrong digest')
        assert subprocess.run(['openssl','dgst','-sha256','-verify',str(pub),'-signature',str(sig),str(msg)],capture_output=True).returncode!=0
        print('signature verification + wrong digest PASS')
        # Generic PKCS#10 proof ONLY; no ZATCA CSR SAN/template assumptions.
        from asn1crypto import csr, x509, keys, algos
        info=csr.CertificationRequestInfo({'version':'v1','subject':x509.Name.build({'common_name':'SYNTHETIC NON-ZATCA CSR'}),'subject_pk_info':keys.PublicKeyInfo.load(result['spki']),'attributes':[]})
        signature=provider.sign_digest(scope,result['handle'],hashlib.sha256(info.dump()).digest())
        request_der=csr.CertificationRequest({'certification_request_info':info,'signature_algorithm':algos.SignedDigestAlgorithm({'algorithm':'sha256_ecdsa'}),'signature':signature}).dump()
        csrfile=root/'generic.csr';csrfile.write_bytes(request_der)
        verify=subprocess.run(['openssl','req','-inform','DER','-in',str(csrfile),'-verify','-noout'],check=True,capture_output=True)
        assert b'verify OK' in (verify.stdout+verify.stderr), (verify.stdout+verify.stderr)
        print('generic PKCS#10 proof PASS (not official ZATCA CSR)')
        for label,fn in [('wrong EGS',lambda:provider.public(Scope('sandbox','other'),result['handle'])),('wrong environment',lambda:provider.public(Scope('simulation','egs-test-01'),result['handle'])),('invalid digest',lambda:provider.sign_digest(scope,result['handle'],b'123')),('production disabled',lambda:Scope('production','x')),('official CSR disabled',lambda:provider.official_csr())]:
            try:fn()
            except ProviderError:print(label,'PASS')
            else:raise AssertionError(label)
        from pkcs11 import Attribute as A,ObjectClass as C
        from pkcs11.exceptions import AttributeSensitive,AttributeReadOnly
        with provider._session(scope) as session:
            _,priv=provider._pair(session, scope, provider._decode(result['handle']))
            try:priv[A.VALUE]
            except AttributeSensitive:print('private export denied PASS')
            else:raise AssertionError('private value readable')
            try:priv[A.EXTRACTABLE]=True
            except pkcs11.exceptions.PKCS11Error as exc:
                assert isinstance(exc,AttributeReadOnly) or str(exc)=='Unmapped error code 0x1b'
                assert priv[A.EXTRACTABLE] is False
                print('extractability mutation denied PASS')
            else:raise AssertionError('extractability mutable')
        # Real subprocess restart, PIN via inherited private pipe only.
        r,w=os.pipe(); os.write(w,pin.encode());os.close(w)
        try:
            p=subprocess.run([sys.executable,str(BASE/'restart_probe.py'),str(MODULE),token.serial.hex(),str(root/'locks'),request,str(r),result['handle'],str(spki)],pass_fds=(r,),check=True)
        finally:os.close(r)
        print('restart PASS')
        # Concurrent separate processes with a single request: both resolve
        # the same scope+request key; the process lock serializes token access.
        procs=[]
        for _ in range(8):
            r,w=os.pipe();os.write(w,pin.encode());os.close(w)
            try:procs.append(subprocess.Popen([sys.executable,str(BASE/'restart_probe.py'),str(MODULE),token.serial.hex(),str(root/'locks'),request,str(r),result['handle'],str(spki)],pass_fds=(r,)))
            finally:os.close(r)
        assert all(p.wait()==0 for p in procs)
        print('8 concurrent processes same generation request PASS')
        request2=str(uuid.uuid4()); procs=[]
        for _ in range(8):
            r,w=os.pipe();os.write(w,pin.encode());os.close(w)
            try:procs.append(subprocess.Popen([sys.executable,str(BASE/'race_probe.py'),str(MODULE),token.serial.hex(),str(root/'locks'),request2,str(r)],pass_fds=(r,),stdout=subprocess.PIPE))
            finally:os.close(r)
        results=[p.communicate()[0] for p in procs]
        assert all(p.returncode==0 for p in procs) and len(set(results))==1
        assert provider.generate(scope,request2)['handle']!=result['handle']
        print('8 concurrent initial generation requests PASS')
        # An actual independent token/credential for simulation.
        token2=lib.get_token(token_label='SUMOU-SYNTHETIC-SIMULATION')
        sim=ProtectedKeys(MODULE,token2.serial,'simulation',root/'locks',lambda:pin2)
        sim_scope=Scope('simulation','egs-test-01')
        sim_result=sim.generate(sim_scope,request)
        assert sim_result['spki']!=result['spki'] and sim_result['handle']!=result['handle']
        try:sim.public(sim_scope,result['handle'])
        except ProviderError:print('independent environment token isolation PASS')
        else:raise AssertionError('wrong token access')
        # Exact absent token is rejected before acquiring any PIN, and no
        # fallback by label or another initialized token is permitted.
        pin_calls=[]
        try:ProtectedKeys(MODULE,b'absent-token', 'sandbox',root/'locks',lambda:pin_calls.append(True))
        except ProviderError as exc:assert 'missing or ambiguous' in str(exc)
        else:raise AssertionError('absent token accepted')
        assert not pin_calls
        print('missing exact token refused before PIN PASS')
        # Mixed concurrent initialization and new key generation across two
        # actual tokens within one module; discovery scans the whole module.
        mixed_request=str(uuid.uuid4());mixed=[]
        for i in range(8):
            environment='sandbox' if i%2==0 else 'simulation'
            serial=token.serial if i%2==0 else token2.serial
            auth=pin if i%2==0 else pin2
            r,w=os.pipe();os.write(w,auth.encode());os.close(w)
            try:mixed.append((environment,subprocess.Popen([sys.executable,str(BASE/'race_probe.py'),str(MODULE),serial.hex(),str(root/'locks'),mixed_request,str(r),environment],pass_fds=(r,),stdout=subprocess.PIPE)))
            finally:os.close(r)
        mixed_results={'sandbox':[],'simulation':[]}
        for environment,process in mixed:
            output=process.communicate()[0];assert process.returncode==0
            mixed_results[environment].append(output)
        assert all(len(values)==4 and len(set(values))==1 for values in mixed_results.values())
        assert mixed_results['sandbox'][0]!=mixed_results['simulation'][0]
        print('8 mixed-environment concurrent initial generation requests PASS')
        # FD rejects non-private regular file; dummy content only.
        badpin=root/'insecure-test-input';badpin.write_text('SYNTHETIC-NOT-A-PIN');badpin.chmod(0o644)
        fd=os.open(badpin,os.O_RDONLY)
        try:
            try:read_pin_fd(fd)
            except ProviderError:print('insecure PIN file refused PASS')
            else:raise AssertionError('insecure file accepted')
        finally:os.close(fd)
        try:ProviderSet(MODULE,root/'locks',{'sandbox':{'token_serial':token.serial,'pin_source':lambda:pin},'simulation':{'token_serial':token.serial,'pin_source':lambda:pin}})
        except ProviderError:print('shared environment token refused PASS')
        else:raise AssertionError('shared token accepted')
        print('Synthetic token removed by private TemporaryDirectory cleanup.')
if __name__=='__main__':main()
