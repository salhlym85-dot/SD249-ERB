"""Isolated CSR serialization comparison, NOT an official CSR provider.

Two candidate mappings are intentionally distinct due to unresolved conflict.
The underlying protected-key provider's official_csr() remains disabled.
Only hardcoded synthetic inputs and simulation scope, no network.
"""
import hashlib
from asn1crypto import core, csr, keys, x509, algos
from provider import Scope, ProviderError
TEMPLATE_OID='1.3.6.1.4.1.311.20.2'
SAN_OID='2.5.29.17'
LAYOUTS=('developer-manual-2022','sec-table1-2023-inferred')
# Fixed, fictional testing-only profile. Never use these in a live request.
TEST_PROFILE=dict(common_name='SYNTHETIC-SUMOU-TEST',organization_name='شركة تجريبية غير حقيقية',
 organizational_unit='فرع تجريبي',country='SA',organization_identifier='300000000000003',
 serial='1-Synthetic|2-LocalERP|3-TestOnly',functionality='1000',
 location='عنوان تجريبي',industry='معدات تجريبية')

class RawExtension(core.Sequence):
    _fields=[('extn_id',core.ObjectIdentifier),('critical',core.Boolean,{'default':False}),
             ('extn_value',core.OctetString)]

def name(fields):
    # Explicit OIDs and string tags. For registeredAddress, use the UTF8String
    # encoding demonstrated by the historical OpenSSL/SDK profile, not a claim
    # that current Table 1 specifies its ASN.1 encoding.
    rdns=[]
    for oid,value,kind in fields:
        typed=(core.PrintableString if kind=='printable' else core.UTF8String)(value)
        rdns.append(x509.RelativeDistinguishedName([x509.NameTypeAndValue({'type':oid,'value':typed})]))
    return x509.Name(name='',value=x509.RDNSequence(rdns))

def unsigned_info(spki,layout):
    if layout not in LAYOUTS:raise ProviderError('unverified profile disabled')
    p=TEST_PROFILE
    subj=[('2.5.4.6',p['country'],'printable'),('2.5.4.11',p['organizational_unit'],'utf8'),
          ('2.5.4.10',p['organization_name'],'utf8'),('2.5.4.3',p['common_name'],'utf8')]
    # Developer manual p92 uses OpenSSL SN (surname), UID and title. The
    # newer SEC Table 1 identifies orgIdentifier and businessCategory; the
    # guessed Subject placement is for comparison only, not official.
    alt=[('2.5.4.4',p['serial'],'utf8')]
    if layout=='developer-manual-2022':
        alt.extend([('0.9.2342.19200300.100.1.1',p['organization_identifier'],'utf8'),
                    ('2.5.4.12',p['functionality'],'utf8')])
    else:
        subj.extend([('2.5.4.97',p['organization_identifier'],'utf8'),
                     ('2.5.4.15',p['functionality'],'utf8')])
    alt.extend([('2.5.4.26',p['location'],'utf8'),('2.5.4.15',p['industry'],'utf8')])
    san=x509.GeneralNames([x509.GeneralName(name='directory_name',value=name(alt))])
    public=keys.PublicKeyInfo.load(spki,strict=True)
    if public['algorithm']['algorithm'].native!='ec' or public['algorithm']['parameters'].native!='secp256k1':
        raise ProviderError('unexpected key algorithm')
    # asn1crypto 1.5.1 uses BMPString for this Microsoft extension by
    # default. Official ZATCA FATOORA v3 specifies PrintableString instead.
    # Use the ASN.1 library's raw Extension sequence with opaque extnValue;
    # no custom cryptographic or DER encoding.
    template=RawExtension({'extn_id':TEMPLATE_OID,
                           'extn_value':core.PrintableString('PREZATCA-Code-Signing').dump()})
    exts=x509.Extensions([x509.Extension.load(template.dump(),strict=True),
                         x509.Extension({'extn_id':SAN_OID,'extn_value':san})])
    return csr.CertificationRequestInfo({'version':'v1','subject':name(subj),
        'subject_pk_info':public,
        'attributes':[csr.CRIAttribute({'type':'extension_request','values':[exts]})]})

def make_local_candidate(provider,scope,handle,layout,*,isolated_test=False):
    if isolated_test is not True or scope!=Scope('simulation','synthetic-csr'):
        raise ProviderError('synthetic local CSR comparison only')
    info=unsigned_info(provider.public(scope,handle),layout)
    der_sig=provider.sign_digest(scope,handle,hashlib.sha256(info.dump()).digest())
    return csr.CertificationRequest({'certification_request_info':info,
        'signature_algorithm':algos.SignedDigestAlgorithm({'algorithm':'sha256_ecdsa'}),
        'signature':der_sig}).dump()
