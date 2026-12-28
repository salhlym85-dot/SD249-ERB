import os, tempfile, pathlib, secrets, subprocess, uuid,sys
BASE=pathlib.Path(__file__).resolve().parent
from test_provider import setup_token, MODULE
from provider import ProtectedKeys,Scope,ProviderError
from csr_candidate import make_local_candidate, LAYOUTS, TEST_PROFILE,TEMPLATE_OID,RawExtension

def openssl(*args):
    r=subprocess.run(['openssl',*map(str,args)],check=True,capture_output=True)
    return (r.stdout+r.stderr).decode(errors='replace')

def inspect(der,layout,spki):
    from asn1crypto import csr,core,x509
    c=csr.CertificationRequest.load(der,strict=True)
    i=c['certification_request_info']
    assert i['subject_pk_info'].dump()==spki
    def parse_name(n):
        return {x['type'].dotted: x['value'].native for r in n.chosen for x in r}
    subj=parse_name(i['subject'])
    exts=i['attributes'][0]['values'][0]
    assert len(exts)==2 and exts[0]['extn_id'].dotted==TEMPLATE_OID
    raw=RawExtension.load(exts[0].dump(),strict=True)['extn_value'].native
    assert raw[0]==0x13 and core.PrintableString.load(raw,strict=True).native=='PREZATCA-Code-Signing'
    alt=parse_name(exts[1]['extn_value'].parsed[0].chosen)
    assert alt['2.5.4.4']==TEST_PROFILE['serial'] and alt['2.5.4.26']==TEST_PROFILE['location']
    assert alt['2.5.4.15']==TEST_PROFILE['industry']
    assert subj['2.5.4.10']==TEST_PROFILE['organization_name']
    assert subj['2.5.4.11']==TEST_PROFILE['organizational_unit']
    if layout=='developer-manual-2022':
        assert alt['0.9.2342.19200300.100.1.1']==TEST_PROFILE['organization_identifier']
        assert alt['2.5.4.12']=='1000' and '2.5.4.97' not in subj
    else:
        assert subj['2.5.4.97']==TEST_PROFILE['organization_identifier']
        assert subj['2.5.4.15']=='1000' and '2.5.4.12' not in alt
    return subj,alt

def main():
    with tempfile.TemporaryDirectory(prefix='sumou-csr-local-') as tmp:
        root=pathlib.Path(tmp); (root/'tokens').mkdir(mode=0o700); (root/'locks').mkdir(mode=0o700)
        conf=root/'softhsm2.conf'; conf.write_text(f'directories.tokendir = {root/"tokens"}\nobjectstore.backend = file\nlog.level = ERROR\nslots.removable = false\n')
        os.environ['SOFTHSM2_CONF']=str(conf)
        pin=secrets.token_hex(12); sopin=secrets.token_hex(12)
        setup_token('SUMOU-SYNTHETIC-SIMULATION',pin,sopin)
        import pkcs11
        module=MODULE
        token=pkcs11.lib(str(module)).get_token(token_label='SUMOU-SYNTHETIC-SIMULATION')
        provider=ProtectedKeys(module,token.serial,'simulation',root/'locks',lambda:pin)
        scope=Scope('simulation','synthetic-csr')
        key=provider.generate(scope,str(uuid.uuid4()))
        spkifile=root/'key.der';spkifile.write_bytes(key['spki'])
        output=openssl('pkey','-pubin','-inform','DER','-in',spkifile,'-pubcheck','-noout')
        assert 'valid' in output.lower()
        print('OpenSSL public point check PASS:',output.strip())
        for layout in LAYOUTS:
            der=make_local_candidate(provider,scope,key['handle'],layout,isolated_test=True)
            subj,alt=inspect(der,layout,key['spki'])
            file=root/(layout+'.der');file.write_bytes(der)
            out=openssl('req','-inform','DER','-in',file,'-verify','-noout','-text','-nameopt','utf8,oid')
            assert 'self-signature verify OK' in out
            assert 'secp256k1' in out and 'PREZATCA-Code-Signing' in out
            print(layout,'PASS OpenSSL + exact OID/string tags + Arabic roundtrip; bytes',len(der))
            # Store only optional public synthetic evidence outside repository.
            evidence=os.environ.get('SUMOU_TEST_CSR_EVIDENCE')
            if evidence:
                dest=pathlib.Path(evidence).resolve();dest.mkdir(mode=0o700,parents=True,exist_ok=True)
                (dest/(layout+'.csr.der')).write_bytes(der)
                (dest/(layout+'.openssl.txt')).write_text(out)
                (dest/(layout+'.asn1.txt')).write_text(openssl('asn1parse','-inform','DER','-in',file))
        # Independent negative: retain original signature, edit signed CN data.
        # Request is structurally decodable but must fail signature verification.
        bad=der.replace(b'SYNTHETIC-SUMOU-TEST',b'SYNTHETIC-SUMOU-FAIL',1)
        assert bad!=der and len(bad)==len(der)
        badfile=root/'altered.der';badfile.write_bytes(bad)
        bad_verify=subprocess.run(['openssl','req','-inform','DER','-in',str(badfile),'-verify','-noout'],capture_output=True)
        assert b'verify failure' in bad_verify.stdout+bad_verify.stderr
        print('altered signed CSR rejected by OpenSSL PASS')
        for label,args in [('missing synthetic gate',(scope,key['handle'],LAYOUTS[0],False)),
                           ('wrong EGS',(Scope('simulation','wrong'),key['handle'],LAYOUTS[0],True)),
                           ('wrong environment',(Scope('sandbox','synthetic-csr'),key['handle'],LAYOUTS[0],True)),
                           ('unknown mapping',(scope,key['handle'],'official',True))]:
            try:make_local_candidate(provider,*args[:3],isolated_test=args[3])
            except ProviderError:print(label,'PASS refused')
            else:raise AssertionError(label)
        try:provider.official_csr()
        except ProviderError:print('official CSR remains disabled PASS')
        else:raise AssertionError('official CSR unexpectedly enabled')
        print('Synthetic token cleanup; no production transmission.')
if __name__=='__main__':main()
