import os, pathlib, secrets, subprocess, tempfile, uuid
from asn1crypto import csr, core
from pkcs11 import Attribute as A
from pkcs11.exceptions import AttributeSensitive
import pkcs11
from provider import ProtectedKeys, Scope, ProviderError
from simulation_csr_candidate import make_candidate, verify_candidate, validated_profile
from csr_candidate import RawExtension, TEMPLATE_OID
from test_provider import setup_token, MODULE

def refused(fn):
    try: fn()
    except ProviderError:return
    raise AssertionError('expected denial')

def main():
    with tempfile.TemporaryDirectory(prefix='sumou-simulation-csr-candidate-') as temp:
        root=pathlib.Path(temp);(root/'tokens').mkdir(mode=0o700);(root/'locks').mkdir(mode=0o700)
        config=root/'softhsm2.conf';config.write_text(f'directories.tokendir = {root/"tokens"}\nobjectstore.backend = file\nlog.level = ERROR\nslots.removable = false\n')
        os.environ['SOFTHSM2_CONF']=str(config)
        pin=secrets.token_hex(12);setup_token('SYNTHETIC-SIM-CSR',pin,secrets.token_hex(12))
        token=pkcs11.lib(str(MODULE)).get_token(token_label='SYNTHETIC-SIM-CSR')
        provider=ProtectedKeys(MODULE,token.serial,'simulation',root/'locks',lambda:pin)
        scope=Scope('simulation','synthetic-simulation-001')
        p={'commonName':scope.egs,'manufacturer':'Synthetic ERP','model':'Synthetic Model','serial':'TEST-001',
           'organizationIdentifier':'300000000000003','organizationalUnit':'فرع تجريبي','organizationName':'شركة تجريبية',
           'country':'SA','functionality':'1000','location':'عنوان تجريبي','industry':'خدمات تجريبية'}
        key=provider.generate(scope,str(uuid.uuid4()))
        der,proof=make_candidate(provider,scope,key['handle'],p,isolated_test=True)
        assert proof['signatureVerified'] and proof['publicKeyMatches'] and not proof['productionEnabled'] and not proof['officialProfileVerified'] and not proof['transmissionEnabled']
        c=csr.CertificationRequest.load(der,strict=True);info=c['certification_request_info']
        assert info['subject_pk_info'].dump()==key['spki']
        exts=info['attributes'][0]['values'][0]
        assert len(info['attributes'])==1 and len(exts)==2 and exts[0]['extn_id'].dotted==TEMPLATE_OID
        assert RawExtension.load(exts[0].dump(),strict=True)['extn_value'].native==core.PrintableString('PREZATCA-Code-Signing').dump()
        def fields(n):return [(v['type'].dotted,v['value'].native,v['value'].dump()[0]) for r in n.chosen for v in r]
        assert fields(info['subject'])==[('2.5.4.6','SA',0x13),('2.5.4.11',p['organizationalUnit'],12),('2.5.4.10',p['organizationName'],12),('2.5.4.3',scope.egs,12)]
        assert fields(exts[1]['extn_value'].parsed[0].chosen)==[('2.5.4.4','1-Synthetic ERP|2-Synthetic Model|3-TEST-001',12),('0.9.2342.19200300.100.1.1','300000000000003',12),('2.5.4.12','1000',12),('2.5.4.26',p['location'],12),('2.5.4.15',p['industry'],12)]
        path=root/'candidate.der';path.write_bytes(der)
        r=subprocess.run(['openssl','req','-inform','DER','-in',str(path),'-verify','-noout'],capture_output=True,check=True)
        assert b'verify OK' in r.stdout+r.stderr
        print('PASS actual protected CSR, OpenSSL signature, exact OIDs, tags, Arabic fields and template')
        with provider._session(scope) as session:
            _,private=provider._pair(session,scope,provider._decode(key['handle']))
            assert private[A.EXTRACTABLE] is False and private[A.NEVER_EXTRACTABLE] is True
            try:private[A.VALUE]
            except AttributeSensitive:pass
            else:raise AssertionError('private key readable')
        print('PASS nonexportable token key')
        for changes in [{'organizationIdentifier':'300000000000004'},{'organizationIdentifier':'٣٠٠٠٠٠٠٠٠٠٠٠٠٠٣'},
                        {'organizationIdentifier':'300000000010003'},{'functionality':'1100'},{'country':'US'},
                        {'serial':'x|3-injection'},{'location':'x\x00y'},{'commonName':'different'},
                        {'industry':3},{'organizationName':' padded '},{'extra':'value'}]:
            refused(lambda:make_candidate(provider,scope,key['handle'],{**p,**changes},isolated_test=True))
        refused(lambda:make_candidate(provider,scope,key['handle'],p))
        refused(lambda:make_candidate(provider,Scope('sandbox',scope.egs),key['handle'],p,isolated_test=True))
        refused(lambda:make_candidate(provider,Scope('simulation','synthetic-other'),key['handle'],{**p,'commonName':'synthetic-other'},isolated_test=True))
        refused(lambda:make_candidate(provider,Scope('simulation','real-egs'),key['handle'],{**p,'commonName':'real-egs'},isolated_test=True))
        other=provider.generate(scope,str(uuid.uuid4()))
        refused(lambda:verify_candidate(der,other['spki'],scope,p,isolated_test=True))
        refused(lambda:verify_candidate(der+b'\x00',key['spki'],scope,p,isolated_test=True))
        refused(lambda:verify_candidate(der[:-1]+bytes([der[-1]^1]),key['spki'],scope,p,isolated_test=True))
        refused(lambda:verify_candidate(der,key['spki'],scope,{**p,'industry':'changed'},isolated_test=True))
        refused(lambda:provider.official_csr())
        assert verify_candidate(der,key['spki'],scope,p,isolated_test=True)==proof
        print('PASS 20 scope, profile, unsigned/tampered/wrong-key, and disabled official operation cases; exact replay proof')
if __name__=='__main__':main()
