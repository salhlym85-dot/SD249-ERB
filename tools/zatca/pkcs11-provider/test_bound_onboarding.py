"""Actual isolated SoftHSM -> native Node CSR gate and local stopped observation.

Only freshly initialized synthetic tokens. The Sandbox CSR is deliberately a
GENERIC NON-ZATCA CSR; simulation profile candidates are never re-labeled.
The synthetic CA's ephemeral software key signs the fixture certificate, not
the token's private key. No network, no official CSR/profile claim.
"""
import hashlib, os, pathlib, secrets, subprocess, tempfile, uuid
from asn1crypto import algos, csr, keys, pem, x509
from test_provider import setup_token, MODULE
from provider import ProtectedKeys, Scope, ProviderError
from csr_candidate import make_local_candidate, LAYOUTS
from pkcs11 import Attribute as A
from pkcs11.exceptions import AttributeSensitive
import pkcs11

BASE=pathlib.Path(__file__).resolve().parent
def run(args, **kwargs):
    return subprocess.run([str(v) for v in args],check=True,capture_output=True,**kwargs)

def main():
    with tempfile.TemporaryDirectory(prefix='sumou-protected-csr-binding-') as tmp:
        root=pathlib.Path(tmp)
        (root/'tokens').mkdir(mode=0o700); (root/'locks').mkdir(mode=0o700)
        public=root/'public';public.mkdir(mode=0o700)
        conf=root/'softhsm2.conf'
        conf.write_text(f'directories.tokendir = {root/"tokens"}\nobjectstore.backend = file\nlog.level = ERROR\nslots.removable = false\n')
        os.environ['SOFTHSM2_CONF']=str(conf)
        pin=secrets.token_hex(12); simpin=secrets.token_hex(12)
        setup_token('SUMOU-BINDING-SANDBOX',pin,secrets.token_hex(12))
        setup_token('SUMOU-BINDING-SIMULATION',simpin,secrets.token_hex(12))
        lib=pkcs11.lib(str(MODULE))
        token=lib.get_token(token_label='SUMOU-BINDING-SANDBOX')
        simtoken=lib.get_token(token_label='SUMOU-BINDING-SIMULATION')
        assert token.serial!=simtoken.serial
        scope=Scope('sandbox','synthetic-bound-csr')
        simscope=Scope('simulation','synthetic-csr')
        provider=ProtectedKeys(MODULE,token.serial,'sandbox',root/'locks',lambda:pin)
        simulation=ProtectedKeys(MODULE,simtoken.serial,'simulation',root/'locks',lambda:simpin)
        sandbox_key=provider.generate(scope,str(uuid.uuid4()))
        sim_key=simulation.generate(simscope,str(uuid.uuid4()))
        assert sandbox_key['spki']!=sim_key['spki']
        for key in [sandbox_key,sim_key]:
            assert key['attributes']['LOCAL'] and key['attributes']['SENSITIVE']
            assert key['attributes']['NEVER_EXTRACTABLE'] and not key['attributes']['EXTRACTABLE']
        # Extract only the public SPKI through the actual provider on a
        # separate session. No private subject key is ever written/exported.
        independent_spki=provider.public(scope,sandbox_key['handle'])
        assert independent_spki==sandbox_key['spki']
        with provider._session(scope) as session:
            _, private=provider._pair(session,scope,provider._decode(sandbox_key['handle']))
            try: private[A.VALUE]
            except AttributeSensitive: pass
            else: raise AssertionError('token private key readable')
        for other,env,key in [(provider,simscope,sandbox_key),(simulation,simscope,sandbox_key)]:
            try:other.public(env,key['handle'])
            except ProviderError:pass
            else:raise AssertionError('wrong token scope accepted')
        print('PASS actual separate SoftHSM tokens, private export denied, secp256k1 public read and immutable key flags checked.')

        # Generic Sandbox signing proof only. Never infer an accepted
        # environment-specific Microsoft template or SAN profile.
        info=csr.CertificationRequestInfo({'version':'v1','subject':x509.Name.build({'common_name':'SYNTHETIC NON-ZATCA CSR'}),'subject_pk_info':keys.PublicKeyInfo.load(independent_spki,strict=True),'attributes':[]})
        signature=provider.sign_digest(scope,sandbox_key['handle'],hashlib.sha256(info.dump()).digest())
        signed=csr.CertificationRequest({'certification_request_info':info,'signature_algorithm':algos.SignedDigestAlgorithm({'algorithm':'sha256_ecdsa'}),'signature':signature}).dump()
        public_csr=public/'sandbox-generic.csr.pem'; public_csr.write_bytes(pem.armor('CERTIFICATE REQUEST',signed))
        public_spki=public/'sandbox-spki.der';public_spki.write_bytes(independent_spki)
        independent_sim=simulation.public(simscope,sim_key['handle'])
        sim_spki=public/'simulation-spki.der';sim_spki.write_bytes(independent_sim)
        for i,layout in enumerate(LAYOUTS):
            der=make_local_candidate(simulation,simscope,sim_key['handle'],layout,isolated_test=True)
            (public/f'simulation-{i}.csr.der').write_bytes(der)
        check=run(['openssl','req','-in',public_csr,'-verify','-noout'])
        assert b'verify OK' in check.stdout+check.stderr
        # Independent synthetic issuer signs only the CSR public key; issuer
        # key is ephemeral software fixture material, NEVER the subject key.
        ca_key=root/'synthetic-issuer.key';ca_cert=root/'synthetic-issuer.crt'
        certificate=public/'synthetic-subject.crt'
        run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-subj','/CN=SYNTHETIC LOCAL ISSUER','-days','1','-keyout',ca_key,'-out',ca_cert])
        run(['openssl','x509','-req','-in',public_csr,'-CA',ca_cert,'-CAkey',ca_key,'-set_serial','1','-days','1','-sha256','-out',certificate])
        run(['openssl','verify','-CAfile',ca_cert,certificate])
        actual=run(['openssl','x509','-in',certificate,'-pubkey','-noout']).stdout
        cert_spki=run(['openssl','pkey','-pubin','-outform','DER'],input=actual).stdout
        assert cert_spki==independent_spki
        ca_key.unlink()
        # Node receives only public CSR/certificate/SPKI bytes in temp files;
        # never pass token private key, PIN, token serial or handle.
        node=run(['node',BASE/'test_bound_onboarding.cjs',public])
        print(node.stdout.decode().strip())
        try:provider.official_csr()
        except ProviderError:pass
        else:raise AssertionError('official CSR unexpectedly enabled')
        print('PASS actual token-to-Node binding complete; approved operational provider and official environment-specific CSR profile remain blocked.')
    print('Synthetic tokens, fixture CA and temporary public files removed.')

if __name__=='__main__':main()
