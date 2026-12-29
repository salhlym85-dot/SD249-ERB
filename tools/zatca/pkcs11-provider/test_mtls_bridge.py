"""Actual loopback TLS/PKCS#11 bridge regression, only synthetic credentials."""
import asyncio, hashlib, json, os, pathlib, secrets, ssl, sqlite3, subprocess, tempfile, uuid, sys
from aiohttp import ClientSession, ClientTimeout, TCPConnector, ClientError
from cryptography import x509
from cryptography.hazmat.primitives import serialization
import pkcs11
from provider import ProviderSet, Scope
from test_provider import setup_token, MODULE
import mtls_bridge as bridge

BASE=pathlib.Path(__file__).resolve().parent

def run(*args):
    return subprocess.run([str(x) for x in args],check=True,capture_output=True).stdout

def authority(root,name):
    key=root/(name+'.key');crt=root/(name+'.crt')
    run('openssl','req','-x509','-newkey','rsa:2048','-nodes','-subj','/CN='+name,'-days','1',
        '-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign,cRLSign','-keyout',key,'-out',crt)
    key.chmod(0o600)
    return key,crt

def certificate(root,name,ca,server=False):
    key=root/(name+'.key');req=root/(name+'.csr');crt=root/(name+'.crt');ext=root/(name+'.ext')
    run('openssl','req','-newkey','rsa:2048','-nodes','-subj','/CN='+name,'-keyout',key,'-out',req)
    key.chmod(0o600)
    ext.write_text('basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage='+('serverAuth\nsubjectAltName=IP:127.0.0.1\n' if server else 'clientAuth\n'))
    run('openssl','x509','-req','-in',req,'-CA',ca[1],'-CAkey',ca[0],'-set_serial',str(uuid.uuid4().int>>1),'-days','1','-sha256','-extfile',ext,'-out',crt)
    return key,crt

def fingerprint(cert):
    der=x509.load_pem_x509_certificate(cert[1].read_bytes()).public_bytes(serialization.Encoding.DER)
    return hashlib.sha256(der).hexdigest()

def client_context(ca,client=None):
    ctx=ssl.create_default_context(cafile=str(ca[1]))
    if client:ctx.load_cert_chain(str(client[1]),str(client[0]))
    return ctx

def body(plan):
    return {'environment':plan.environment,'egsId':plan.egs_id,'requestId':plan.request_id}

async def main():
    with tempfile.TemporaryDirectory(prefix='sumou-mtls-bridge-') as tmp:
        root=pathlib.Path(tmp)
        for name in ('tokens','locks','state'): (root/name).mkdir(mode=0o700)
        conf=root/'softhsm2.conf';conf.write_text(f'directories.tokendir = {root/"tokens"}\nobjectstore.backend = file\nlog.level = ERROR\nslots.removable = false\n')
        os.environ['SOFTHSM2_CONF']=str(conf)
        pin=secrets.token_hex(12);sim_pin=secrets.token_hex(12)
        setup_token('SUMOU-MTLS-SANDBOX',pin,secrets.token_hex(12))
        setup_token('SUMOU-MTLS-SIMULATION',sim_pin,secrets.token_hex(12))
        lib=pkcs11.lib(str(MODULE))
        token=lib.get_token(token_label='SUMOU-MTLS-SANDBOX')
        sim=lib.get_token(token_label='SUMOU-MTLS-SIMULATION')
        providers=ProviderSet(MODULE,root/'locks',{'sandbox':{'token_serial':token.serial,'pin_source':lambda:pin},'simulation':{'token_serial':sim.serial,'pin_source':lambda:sim_pin}})
        ca=authority(root,'SYNTHETIC-TRUST-CA');rogue=authority(root,'SYNTHETIC-ROGUE-CA')
        server=certificate(root,'SYNTHETIC-LOCAL-SERVER',ca,True)
        client_a=certificate(root,'SYNTHETIC-CLIENT-A',ca)
        client_b=certificate(root,'SYNTHETIC-CLIENT-B',ca)
        unknown=certificate(root,'SYNTHETIC-UNPINNED',ca)
        foreign=certificate(root,'SYNTHETIC-FOREIGN',rogue)
        plan_a=bridge.Plan('sandbox','SYNTHETIC-A',str(uuid.uuid4()),fingerprint(client_a))
        plan_b=bridge.Plan('simulation','SYNTHETIC-B',str(uuid.uuid4()),fingerprint(client_b))
        plan_c=bridge.Plan('sandbox','SYNTHETIC-C-RECOVERY',str(uuid.uuid4()),fingerprint(client_a))
        plans=[plan_a,plan_b,plan_c]
        tls=bridge.tls_context(ca_certificate=ca[1],server_certificate=server[1],server_key=server[0])
        try:await bridge.start_loopback(providers=providers,plans=plans,state_directory=root/'state',context=tls)
        except bridge.BridgeError:pass
        else:raise AssertionError('default listener enabled')
        assert not (root/'state'/'local-proof.sqlite').exists()
        try:bridge.build_app(enabled=True,providers=providers,plans=[plan_a,plan_a],state_directory=root/'state')
        except bridge.BridgeError:pass
        else:raise AssertionError('duplicate trusted scope accepted')
        try:await bridge.start_loopback(enabled=True,providers=providers,plans=plans,state_directory=root/'state',context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER))
        except bridge.BridgeError:pass
        else:raise AssertionError('non-mTLS listener enabled')
        runner,port=await bridge.start_loopback(enabled=True,providers=providers,plans=plans,state_directory=root/'state',context=tls)
        assert runner.addresses==[('127.0.0.1',port)]
        async def request(client,payload=None,*,path=bridge.ROUTE,method='POST',raw=None,headers=None,trust=ca):
            ctx=client_context(trust,client)
            async with ClientSession(connector=TCPConnector(ssl=ctx),timeout=ClientTimeout(total=10)) as session:
                kwargs={'data':raw,'headers':{'Content-Type':'application/json',**(headers or {})}} if raw is not None else {'json':payload,'headers':headers}
                async with session.request(method,f'https://127.0.0.1:{port}'+path,**kwargs) as resp:
                    return resp.status,await resp.json()
        try:
            for unauthorized,trust in [(None,ca),(foreign,ca),(client_a,rogue)]:
                try:await request(unauthorized,body(plan_a),trust=trust)
                except (ClientError,ConnectionError,ssl.SSLError,asyncio.TimeoutError):pass
                else:raise AssertionError('untrusted TLS unexpectedly succeeded')
            assert (await request(unknown,body(plan_a)))[0]==403
            assert (await request(unknown,body(plan_a),headers={'X-Client-Cert-Fingerprint':plan_a.client_fingerprint}))[0]==403
            assert (await request(client_b,body(plan_a)))[0]==403
            assert (await request(client_a,body(plan_b)))[0]==403
            assert (await request(client_a,{**body(plan_c),'requestId':plan_a.request_id}))[0]==403
            assert (await request(client_a,{**body(plan_a),'requestId':str(uuid.uuid4())}))[0]==403
            assert (await request(client_a,{**body(plan_a),'environment':'production'}))[0]==400
            assert (await request(client_a,{**body(plan_a),'digest':'00'*32}))[0]==400
            assert (await request(client_a,{**body(plan_a),'subject':'REAL TAXPAYER'}))[0]==400
            assert (await request(client_a,body(plan_a),path='/v1/sign'))[0]==404
            assert (await request(client_a,body(plan_a),path=bridge.ROUTE+'?x=1'))[0]==404
            assert (await request(client_a,body(plan_a),method='GET'))[0]==404
            assert (await request(client_a,raw=b'{' + b' '*3000))[0]==400
            assert (await request(client_a,raw=b'{"environment":"sandbox","environment":"simulation"}'))[0]==400
            with sqlite3.connect(root/'state'/'local-proof.sqlite') as db:
                assert db.execute('SELECT COUNT(*) FROM requests').fetchone()[0]==0
            print('PASS real TLS rejects missing/foreign client CA, untrusted server CA, valid but unpinned leaf and spoofed identity, wrong EGS/environment/UUID, arbitrary digest/subject, oversized/duplicate JSON; no token request.')
            results=await asyncio.gather(*(request(client_a,body(plan_a)) for _ in range(8)))
            assert all(code in (200,503) for code,_ in results)
            completed=[v for code,v in results if code==200]
            code,proof=await request(client_a,body(plan_a))
            assert code==200 and all(v==proof for v in completed)
            assert proof['kind']==bridge.KIND and not proof['productionEnabled'] and not proof['officialProfileVerified']
            code,proof_b=await request(client_b,body(plan_b));assert code==200 and proof_b['publicKeyFingerprint']!=proof['publicKeyFingerprint']
            print('PASS actual concurrent mTLS planned key proof idempotent, exact response bytes, two separate token scopes.')
            # Simulate a failure after creating protected key but before receipt.
            original=bridge._der_proof
            def interrupt(*_):raise bridge.BridgeError('synthetic local interruption')
            bridge._der_proof=interrupt
            try:assert (await request(client_a,body(plan_c)))[0]==503
            finally:bridge._der_proof=original
            protected=providers.scoped(Scope(plan_c.environment,plan_c.egs_id))
            prior=protected.generate(Scope(plan_c.environment,plan_c.egs_id),plan_c.request_id)
        finally:await runner.cleanup()
        runner,port=await bridge.start_loopback(enabled=True,providers=providers,plans=plans,state_directory=root/'state',context=tls)
        try:
            assert (await request(client_a,body(plan_a)))==(200,proof)
            code,recovered=await request(client_a,body(plan_c));assert code==200
            assert recovered['publicKeyFingerprint']==hashlib.sha256(prior['spki']).hexdigest()
            with sqlite3.connect(root/'state'/'local-proof.sqlite') as db:
                assert db.execute('SELECT COUNT(*) FROM requests').fetchone()[0]==3
                assert db.execute('SELECT COUNT(*) FROM receipts').fetchone()[0]==3
                for sql in ['UPDATE receipts SET csr_sha="x"','DELETE FROM requests','INSERT OR REPLACE INTO requests SELECT * FROM requests LIMIT 1','INSERT OR REPLACE INTO receipts SELECT * FROM receipts LIMIT 1']:
                    try:db.execute(sql)
                    except sqlite3.IntegrityError:pass
                    else:raise AssertionError('mutable proof')
            bytes_on_disk=(root/'state'/'local-proof.sqlite').read_bytes()
            for secret in (pin,sim_pin):assert secret.encode() not in bytes_on_disk
            assert b'PRIVATE KEY' not in bytes_on_disk
            print('PASS actual restart preserves exact immutable proof; interrupted request reuses deterministic token key; no secret bytes stored.')
            # Run the Worker binding client contract through actual mTLS Node
            # adapter while this real local server is listening.
            child=await asyncio.create_subprocess_exec('node',str(BASE/'test_mtls_client.mjs'),str(port),str(ca[1]),str(client_a[1]),str(client_a[0]),plan_a.egs_id,plan_a.request_id,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.PIPE)
            out,err=await child.communicate()
            if child.returncode:raise AssertionError('Node mTLS client proof failed: '+err.decode()[:400])
            print(out.decode().strip())
        finally:await runner.cleanup()
        # Explicit pin removal operational test: CA-valid former client no
        # longer on any plan is denied at HTTP boundary, without token action.
        runner,port=await bridge.start_loopback(enabled=True,providers=providers,plans=[plan_b],state_directory=root/'state',context=tls)
        try:
            assert (await request(client_a,body(plan_a)))[0]==403
            # Deliberately remove ONLY the synthetic simulation token pair.
            # A finished receipt must not cause automatic regeneration.
            sscope=Scope(plan_b.environment,plan_b.egs_id);simulation=providers.scoped(sscope)
            with simulation._session(sscope) as session:
                pub,priv=simulation._pair(session,sscope,simulation._id(sscope,plan_b.request_id))
                priv.destroy();pub.destroy()
            assert (await request(client_b,body(plan_b)))[0]==503
            with simulation._session(sscope) as session:
                assert simulation._pair(session,sscope,simulation._id(sscope,plan_b.request_id),missing=True) is None
            print('PASS completed receipt with deliberately removed synthetic token key fails closed without regenerating.')
        finally:await runner.cleanup()
        print('PASS removed client pin denies previously authorized client after controlled restart; local listener only.')
        # Actual standalone operator process, owner-only file references,
        # explicit enable flag, no secrets in argv/config or standard output.
        entry=BASE/'run_local_bridge.py'
        disabled=subprocess.run([sys.executable,str(entry),str(root/'missing.json')],capture_output=True)
        assert disabled.returncode==1 and disabled.stderr==b'LOCAL_PROOF_DISABLED\n'
        pin_file=root/'sandbox.pin';pin_file.write_text(pin);pin_file.chmod(0o600)
        config=root/'local-bridge.json'
        config.write_text(json.dumps({'module':str(MODULE),'moduleSha256':hashlib.sha256(MODULE.read_bytes()).hexdigest(),
            'lockDirectory':str(root/'locks'),'stateDirectory':str(root/'state'),'caCertificate':str(ca[1]),
            'serverCertificate':str(server[1]),'serverKey':str(server[0]),'port':0,
            'tokens':{'sandbox':{'tokenSerialHex':token.serial.hex(),'pinFile':str(pin_file)}},
            'plans':[{'environment':plan_a.environment,'egsId':plan_a.egs_id,'requestId':plan_a.request_id,'clientFingerprint':plan_a.client_fingerprint}]}))
        config.chmod(0o644)
        unsafe=subprocess.run([sys.executable,str(entry),'--enable-local-proof',str(config)],capture_output=True)
        assert unsafe.returncode==1 and unsafe.stderr==b'LOCAL_PROOF_START_FAILED\n'
        config.chmod(0o600)
        good_config=config.read_text()
        config.write_text(good_config.replace(hashlib.sha256(MODULE.read_bytes()).hexdigest(),'0'*64))
        wrong_module=subprocess.run([sys.executable,str(entry),'--enable-local-proof',str(config)],capture_output=True)
        assert wrong_module.returncode==1 and wrong_module.stderr==b'LOCAL_PROOF_START_FAILED\n'
        config.write_text(good_config)
        process=await asyncio.create_subprocess_exec(sys.executable,str(entry),'--enable-local-proof',str(config),stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.PIPE)
        try:
            line=await asyncio.wait_for(process.stdout.readline(),timeout=10)
            assert line.startswith(b'LOCAL_PROOF_LISTENING 127.0.0.1:'),line
            port=int(line.decode().strip().split(':')[-1])
            assert (await request(client_a,body(plan_a)))==(200,proof)
            assert (await request(client_b,body(plan_b)))[0]==403
        finally:
            if process.returncode is None:process.terminate()
            stdout,stderr=await asyncio.wait_for(process.communicate(),timeout=10)
        assert process.returncode==0 and stdout==b'' and stderr==b''
        assert pin not in config.read_text()
        print('PASS explicit standalone loopback service with owner-only configuration and PIN reference, disabled-by-default startup and clean restart/replay.')

    print('Synthetic tokens, TLS keys, proof database and certificates removed.')

if __name__=='__main__':asyncio.run(main())
