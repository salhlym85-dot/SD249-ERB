"""One fixed documentary Sandbox CSR candidate, not an accepted production profile.
Only an ephemeral synthetic SoftHSM token; no company records or private key export.
The local default never calls the authority. The separately gated one-shot workflow
may submit the public request once to the documented Developer Sandbox.
"""
import hashlib
import os
import pathlib
import secrets
import subprocess
import sys
import tempfile
import uuid
from asn1crypto import algos, core, csr, keys, x509
from csr_candidate import name, RawExtension, TEMPLATE_OID, SAN_OID
from provider import ProtectedKeys, Scope
from test_provider import setup_token, MODULE

SCOPE = Scope('sandbox', 'synthetic-independent-csid-schema-observation')
# ZATCA Developer Portal manual pp.68,78–80: dummy VAT 15 digits starts/ends
# 3; standard-only 1000; serial mask. The supplied Sandbox Swagger 2.1.0
# public CSR example uses UTF8String template+legacy SAN OIDs; this is a
# documentary candidate, not a claim that the current authority accepts it.
SUBJECT = [('2.5.4.6','SA','printable'),('2.5.4.11','Synthetic Branch','utf8'),
           ('2.5.4.10','Synthetic Sandbox Company','utf8'),
           ('2.5.4.3','Sandbox-EGS-Test-0002','utf8')]
SAN = [('2.5.4.4','1-Synthetic|2-SandboxERP|3-TestOnly-0002','utf8'),
       ('0.9.2342.19200300.100.1.1','300000000000003','utf8'),
       ('2.5.4.12','1000','utf8'),('2.5.4.26','Fictional Sandbox Address','utf8'),
       ('2.5.4.15','Synthetic Test Services','utf8')]

def candidate(provider, handle, spki):
    pub = keys.PublicKeyInfo.load(spki, strict=True)
    assert pub['algorithm']['algorithm'].native == 'ec'
    assert pub['algorithm']['parameters'].native == 'secp256k1'
    ext = RawExtension({'extn_id': TEMPLATE_OID,
                        'extn_value': core.UTF8String('ZATCA-Code-Signing').dump()})
    san = x509.GeneralNames([x509.GeneralName(name='directory_name', value=name(SAN))])
    extn = x509.Extensions([x509.Extension.load(ext.dump(),strict=True),
                           x509.Extension({'extn_id':SAN_OID,'extn_value':san})])
    info = csr.CertificationRequestInfo({'version':'v1','subject':name(SUBJECT),
           'subject_pk_info':pub,'attributes':[csr.CRIAttribute({'type':'extension_request','values':[extn]})]})
    sig = provider.sign_digest(SCOPE, handle, hashlib.sha256(info.dump()).digest())
    return csr.CertificationRequest({'certification_request_info':info,
        'signature_algorithm':algos.SignedDigestAlgorithm({'algorithm':'sha256_ecdsa'}),
        'signature':sig}).dump()

def verify_fields(der, spki):
    cert = csr.CertificationRequest.load(der,strict=True)
    info=cert['certification_request_info']
    assert info['subject_pk_info'].dump()==spki
    assert cert['signature_algorithm']['algorithm'].native=='sha256_ecdsa'
    tags={'printable':0x13,'utf8':0x0c}
    def exact(n, fields):
        values=[(v['type'].dotted,v['value'].native,v['value'].dump()[0]) for r in n.chosen for v in r]
        assert values == [(oid,value,tags[tag]) for oid,value,tag in fields]
    exact(info['subject'],SUBJECT)
    extensions=info['attributes'][0]['values'][0]
    assert len(info['attributes'])==1 and len(extensions)==2
    raw=RawExtension.load(extensions[0].dump(),strict=True)
    assert raw['extn_id'].dotted==TEMPLATE_OID
    assert raw['extn_value'].native==core.UTF8String('ZATCA-Code-Signing').dump()
    exact(extensions[1]['extn_value'].parsed[0].chosen,SAN)

def main():
    live = sys.argv[1:] == ['--submit-sandbox-once']
    if sys.argv[1:] and not live:
        raise RuntimeError('Invalid sandbox trial option')
    if live and (os.environ.get('GITHUB_ACTIONS')!='true' or
        os.environ.get('GITHUB_REF')!='refs/heads/dot/zatca-sandbox-csid-schema-observation-20261229' or
        os.environ.get('GITHUB_RUN_ATTEMPT')!='1' or
        os.environ.get('SUMOU_SANDBOX_SINGLE_TRIAL')!='DOCUMENTED_SYNTHETIC_ONLY'):
        raise RuntimeError('Sandbox submission guard denied')
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix='sumou-sandbox-csid-isolated-') as tmp:
        root=pathlib.Path(tmp);(root/'tokens').mkdir(mode=0o700);(root/'locks').mkdir(mode=0o700)
        conf=root/'softhsm2.conf'
        conf.write_text(f'directories.tokendir = {root/"tokens"}\nobjectstore.backend = file\nlog.level = ERROR\nslots.removable = false\n')
        os.environ['SOFTHSM2_CONF']=str(conf)
        pin=secrets.token_hex(12);sopin=secrets.token_hex(12)
        setup_token('SUMOU-ONLY-SYNTHETIC-SANDBOX',pin,sopin)
        import pkcs11
        from pkcs11 import Attribute as A
        from pkcs11.exceptions import AttributeSensitive
        token=pkcs11.lib(str(MODULE)).get_token(token_label='SUMOU-ONLY-SYNTHETIC-SANDBOX')
        provider=ProtectedKeys(MODULE,token.serial,'sandbox',root/'locks',lambda:pin)
        key=provider.generate(SCOPE,str(uuid.uuid4()))
        # Protected provider checks flags; an independent private-value read must fail.
        with provider._session(SCOPE) as session:
            _,priv=provider._pair(session,SCOPE,provider._decode(key['handle']))
            assert priv[A.EXTRACTABLE] is False and priv[A.NEVER_EXTRACTABLE] is True
            try: priv[A.VALUE]
            except AttributeSensitive: pass
            else: raise RuntimeError('Private key export was not denied')
        der=candidate(provider,key['handle'],key['spki'])
        verify_fields(der,key['spki'])
        csrpath=root/'candidate.der';csrpath.write_bytes(der)
        spkipath=root/'public.der';spkipath.write_bytes(key['spki'])
        verified=subprocess.run(['openssl','req','-inform','DER','-in',str(csrpath),'-verify','-noout'],check=True,capture_output=True)
        assert b'verify OK' in verified.stdout+verified.stderr
        print('PASS protected ephemeral token; private export denied; exact documented candidate fields and OpenSSL signature',flush=True)
        runner=pathlib.Path(__file__).resolve().parent.parent/'sandbox-csid-trial.cjs'
        run=subprocess.run(['node',str(runner),str(csrpath),str(spkipath),*(['--submit-sandbox-once'] if live else [])],check=False)
        if run.returncode: raise RuntimeError('Public CSR trial did not complete')
    print('Synthetic token disposed; no credential or key stored in ERP',flush=True)
if __name__=='__main__':
    try:main()
    except Exception:
        print('Sandbox CSR trial blocked or incomplete; no automatic retry',file=sys.stderr)
        sys.exit(1)
