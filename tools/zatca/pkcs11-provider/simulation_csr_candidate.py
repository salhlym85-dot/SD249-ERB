"""Offline Simulation-only documented CSR candidate; NOT an authority provider.

Caller must supply an isolated synthetic profile and independently scoped key.
This module has no transport, OTP, credential handling, or production route.
"""
import hashlib
import re
import unicodedata
from asn1crypto import core, csr, keys, x509, algos
from cryptography import x509 as crypto_x509
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from csr_candidate import name, RawExtension, TEMPLATE_OID, SAN_OID
from provider import ProtectedKeys, Scope, ProviderError

FIELDS = ('commonName','manufacturer','model','serial','organizationIdentifier',
          'organizationalUnit','organizationName','country','functionality','location','industry')
TEMPLATE = 'PREZATCA-Code-Signing'

def validated_profile(scope, profile, *, isolated_test=False):
    if isolated_test is not True or not isinstance(scope,Scope) or scope.environment != 'simulation' or not scope.egs.startswith('synthetic-'):
        raise ProviderError('isolated synthetic Simulation scope required')
    return _business_profile(scope,profile)

def _business_profile(scope, profile):
    # Shared local serialization validation. This does not authorize any use.
    if not isinstance(scope,Scope) or scope.environment!='simulation':
        raise ProviderError('Simulation scope required')
    if type(profile) is not dict or set(profile) != set(FIELDS):
        raise ProviderError('exact documented profile fields required')
    p=profile.copy()
    for value in p.values():
        if type(value) is not str or not value or value != value.strip() or len(value)>1000 or any(unicodedata.category(c).startswith('C') for c in value):
            raise ProviderError('invalid profile text')
    if p['commonName'] != scope.egs or p['country'] != 'SA' or p['functionality'] != '1000':
        raise ProviderError('Simulation scope, country or standard-only capability differs')
    if not re.fullmatch(r'3[0-9]{13}3',p['organizationIdentifier']):
        raise ProviderError('invalid Saudi VAT format')
    if p['organizationIdentifier'][10]=='1' and not re.fullmatch(r'[0-9]{10}',p['organizationalUnit']):
        raise ProviderError('VAT group member TIN format required')
    if any('|' in p[k] for k in ('manufacturer','model','serial')):
        raise ProviderError('invalid EGS serial component')
    return p

def _info(spki, p):
    public=keys.PublicKeyInfo.load(spki,strict=True)
    if public.dump()!=spki or public['algorithm']['algorithm'].native!='ec' or public['algorithm']['parameters'].native!='secp256k1':
        raise ProviderError('invalid secp256k1 SPKI')
    subj=[('2.5.4.6',p['country'],'printable'),('2.5.4.11',p['organizationalUnit'],'utf8'),
          ('2.5.4.10',p['organizationName'],'utf8'),('2.5.4.3',p['commonName'],'utf8')]
    alt=[('2.5.4.4','1-'+p['manufacturer']+'|2-'+p['model']+'|3-'+p['serial'],'utf8'),
         ('0.9.2342.19200300.100.1.1',p['organizationIdentifier'],'utf8'),
         ('2.5.4.12',p['functionality'],'utf8'),('2.5.4.26',p['location'],'utf8'),
         ('2.5.4.15',p['industry'],'utf8')]
    san=x509.GeneralNames([x509.GeneralName(name='directory_name',value=name(alt))])
    template=RawExtension({'extn_id':TEMPLATE_OID,'extn_value':core.PrintableString(TEMPLATE).dump()})
    extensions=x509.Extensions([x509.Extension.load(template.dump(),strict=True),
                               x509.Extension({'extn_id':SAN_OID,'extn_value':san})])
    return csr.CertificationRequestInfo({'version':'v1','subject':name(subj),'subject_pk_info':public,
        'attributes':[csr.CRIAttribute({'type':'extension_request','values':[extensions]})]})

def verify_candidate(der, expected_spki, scope, profile, *, isolated_test=False):
    p=validated_profile(scope,profile,isolated_test=isolated_test)
    return _verify_local(der,expected_spki,p)

def _verify_local(der, expected_spki, p):
    if not isinstance(der,bytes) or not 0<len(der)<=32768 or not isinstance(expected_spki,bytes) or not 0<len(expected_spki)<=1024:
        raise ProviderError('invalid public CSR or SPKI bytes')
    try:
        expected=_info(expected_spki,p).dump()
        parsed=csr.CertificationRequest.load(der,strict=True)
        if parsed.dump()!=der or parsed['certification_request_info'].dump()!=expected or parsed['signature_algorithm'].dump()!=algos.SignedDigestAlgorithm({'algorithm':'sha256_ecdsa'}).dump():
            raise ProviderError('signed CSR profile differs')
        # Independent OpenSSL-backed verifier; no signature algorithm or DER implementation here.
        checked=crypto_x509.load_der_x509_csr(der)
        if not checked.is_signature_valid or checked.public_key().public_bytes(Encoding.DER,PublicFormat.SubjectPublicKeyInfo)!=expected_spki:
            raise ProviderError('CSR signature or public key differs')
    except ProviderError:
        raise
    except Exception:
        raise ProviderError('invalid signed CSR candidate') from None
    return {'status':'LOCAL_SIMULATION_CSR_CANDIDATE_ONLY','signatureVerified':True,
            'publicKeyMatches':True,'officialProfileVerified':False,'transmissionEnabled':False,
            'productionEnabled':False,'csrSha256':hashlib.sha256(der).hexdigest(),
            'publicKeySha256':hashlib.sha256(expected_spki).hexdigest()}

def make_candidate(provider, scope, handle, profile, *, isolated_test=False):
    p=validated_profile(scope,profile,isolated_test=isolated_test)
    if not isinstance(provider,ProtectedKeys) or provider.environment!='simulation':
        raise ProviderError('Simulation protected token required')
    public=provider.public(scope,handle)
    info=_info(public,p)
    sig=provider.sign_digest(scope,handle,hashlib.sha256(info.dump()).digest())
    der=csr.CertificationRequest({'certification_request_info':info,
        'signature_algorithm':algos.SignedDigestAlgorithm({'algorithm':'sha256_ecdsa'}),'signature':sig}).dump()
    receipt=verify_candidate(der,provider.public(scope,handle),scope,p,isolated_test=isolated_test)
    return der,receipt
