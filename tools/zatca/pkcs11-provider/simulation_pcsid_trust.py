"""Offline PCSID public certificate, issuer path and signed CRL evidence.

No external retrieval, no use of PCSID as a trust anchor. Actual authority
source provenance is a separate manual gate; synthetic tests never authorize
a real clearance request. Exact public certificate only, no credentials.
"""
import datetime as dt
import hashlib
import json
import os
import pathlib
import re
import stat
import subprocess
import tempfile
from urllib.parse import urlsplit
from cryptography import x509
from cryptography.hazmat.primitives.serialization import Encoding
from simulation_compliance_probe import SHA,LIMIT
from simulation_operator_cli import require,_read_private
from simulation_operator_journal import _b64
from simulation_host_preflight import unique_object
from simulation_pcsid_journal import PcsidJournal,MATCH,_valid_digest
from simulation_standard_journal import _canon

def _cert(der):
    require(type(der) is bytes and 0<len(der)<=16384,'EXACT_PUBLIC_CERTIFICATE_REQUIRED')
    c=x509.load_der_x509_certificate(der)
    require(c.public_bytes(Encoding.DER)==der,'EXACT_PUBLIC_CERTIFICATE_DER_REQUIRED')
    return c

def _extension(c,cls):
    try:return c.extensions.get_extension_for_class(cls).value
    except x509.ExtensionNotFound:return None

def _safe_url(value):
    # URLs are public discovery hints, not authoritative proof; no fetch.
    try:
        u=urlsplit(value)
        if u.scheme in ('https','http') and u.hostname and not u.username and not u.password and not u.query and not u.fragment and len(value)<=1000:return value
    except ValueError:pass
    return None

def public_discovery(leaf_der):
    c=_cert(leaf_der)
    aia=_extension(c,x509.AuthorityInformationAccess)
    cdp=_extension(c,x509.CRLDistributionPoints)
    issuers=[];ocsp=[];crls=[]
    for ad in aia or []:
        if isinstance(ad.access_location,x509.UniformResourceIdentifier):
            uri=_safe_url(ad.access_location.value)
            if uri:
                if ad.access_method==x509.AuthorityInformationAccessOID.CA_ISSUERS:issuers.append(uri)
                elif ad.access_method==x509.AuthorityInformationAccessOID.OCSP:ocsp.append(uri)
    for point in cdp or []:
        for name in point.full_name or []:
            if isinstance(name,x509.UniformResourceIdentifier):
                uri=_safe_url(name.value)
                if uri:crls.append(uri)
    return {'leafSha256':SHA(leaf_der),'issuerNameSha256':SHA(c.issuer.public_bytes()),
        'issuerCommonNames':[a.value for a in c.issuer.get_attributes_for_oid(x509.NameOID.COMMON_NAME)],
        'authorityKeyIdentifierSha256':SHA(_extension(c,x509.AuthorityKeyIdentifier).key_identifier) if _extension(c,x509.AuthorityKeyIdentifier) and _extension(c,x509.AuthorityKeyIdentifier).key_identifier else None,
        'aiaPresent':aia is not None,'cdpPresent':cdp is not None,'caIssuerUris':issuers,'ocspUris':ocsp,'crlUris':crls,'fetched':False,'authoritySourceVerified':False}

def _check_ca(c,*,root=False):
    bc=_extension(c,x509.BasicConstraints);ku=_extension(c,x509.KeyUsage)
    require(bc is not None and bc.ca and ku is not None and ku.key_cert_sign and ku.crl_sign,'PINNED_CA_CONSTRAINTS_REQUIRED')
    if root:
        require(c.subject==c.issuer,'PINNED_ROOT_SELF_ISSUED_REQUIRED')
        c.verify_directly_issued_by(c)

def _openssl(path,expected_sha,*,isolated_test):
    p=pathlib.Path(path)
    require(p.is_absolute() and p.resolve(strict=True)==p and _valid_digest(expected_sha),'PINNED_OPENSSL_PATH_REQUIRED')
    info=p.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_nlink==1 and info.st_mode&0o111 and not info.st_mode&0o022,'PINNED_OPENSSL_PATH_UNSAFE')
    if not isolated_test:
        require(info.st_uid==0 and all(parent.lstat().st_uid==0 and not parent.lstat().st_mode&0o022 for parent in p.parents),'PINNED_OPENSSL_ROOT_OWNER_REQUIRED')
    with p.open('rb') as f:require(hashlib.file_digest(f,'sha256').hexdigest()==expected_sha,'PINNED_OPENSSL_DIGEST_DIFFERS')
    return p

def verify_public_chain(leaf_der,root_der,intermediate_ders,crl_ders,*,expected_root_sha,expected_intermediate_shas,expected_crl_shas,
                        openssl,openssl_sha,private_directory,verification_time=None,isolated_test=False):
    """Verified explicit offline path and CRLs; never establishes official
    provenance by itself. No network calls. Actual operator still disabled."""
    require(type(intermediate_ders) in (tuple,list) and len(intermediate_ders)<=4 and type(crl_ders) in (tuple,list),'EXACT_CA_CHAIN_REQUIRED')
    require(_valid_digest(expected_root_sha) and SHA(root_der)==expected_root_sha and list(expected_intermediate_shas)==[SHA(v) for v in intermediate_ders]
        and list(expected_crl_shas)==[SHA(v) for v in crl_ders],'PINNED_PUBLIC_TRUST_FINGERPRINTS_REQUIRED')
    require(len(set([SHA(leaf_der),SHA(root_der),*[SHA(v) for v in intermediate_ders]]))==len(intermediate_ders)+2,'DUPLICATE_CERTIFICATE_PATH_NOT_ALLOWED')
    leaf=_cert(leaf_der);root=_cert(root_der);intermediates=[_cert(v) for v in intermediate_ders];chain=[leaf,*intermediates,root]
    _check_ca(root,root=True)
    for ca in intermediates:_check_ca(ca)
    leaf_bc=_extension(leaf,x509.BasicConstraints)
    require(not (leaf_bc and leaf_bc.ca) and leaf.subject!=leaf.issuer,'NON_CA_ISSUED_LEAF_REQUIRED')
    when=verification_time or dt.datetime.now(dt.timezone.utc)
    require(isinstance(when,dt.datetime) and when.tzinfo is not None and when.utcoffset() is not None,'TRUST_VERIFICATION_CLOCK_REQUIRED')
    now=dt.datetime.now(dt.timezone.utc)
    require(when<=now+dt.timedelta(seconds=5),'TRUST_VERIFICATION_TIME_IN_FUTURE')
    for c in chain:require(c.not_valid_before_utc<=when<c.not_valid_after_utc,'CERTIFICATE_PATH_NOT_CURRENT_AT_VERIFICATION')
    for child,parent in zip(chain,chain[1:]):child.verify_directly_issued_by(parent)
    require(len(crl_ders)==len(chain)-1 and len(set(expected_crl_shas))==len(crl_ders),'EXACT_ALL_ISSUER_CRLS_REQUIRED')
    crls=[]
    for der in crl_ders:
        require(type(der) is bytes and 0<len(der)<=4*1024*1024,'BOUNDED_PUBLIC_CRL_REQUIRED')
        crl=x509.load_der_x509_crl(der)
        require(crl.public_bytes(Encoding.DER)==der,'EXACT_CRL_DER_REQUIRED')
        crls.append(crl)
    for child,issuer in zip(chain,chain[1:]):
        matching=[crl for crl in crls if crl.issuer==issuer.subject]
        require(len(matching)==1,'UNIQUE_ISSUER_CRL_REQUIRED')
        crl=matching[0]
        require(crl.next_update_utc is not None and crl.last_update_utc<=when<crl.next_update_utc and crl.is_signature_valid(issuer.public_key()),'CURRENT_SIGNED_ISSUER_CRL_REQUIRED')
        revoked=crl.get_revoked_certificate_by_serial_number(child.serial_number)
        require(revoked is None or revoked.revocation_date_utc>when,'CERTIFICATE_REVOKED_AT_VERIFICATION')
    binary=_openssl(openssl,openssl_sha,isolated_test=isolated_test)
    directory=pathlib.Path(private_directory)
    require(directory.is_absolute() and directory.resolve(strict=True)==directory and directory.stat().st_uid==os.getuid() and not directory.stat().st_mode&0o077,'PRIVATE_CHAIN_VERIFY_DIRECTORY_REQUIRED')
    with tempfile.TemporaryDirectory(prefix='sumou-public-chain-',dir=directory) as tmp:
        d=pathlib.Path(tmp)
        def put(name,data):
            p=d/name;p.write_bytes(data);p.chmod(0o600);return str(p)
        anchor=put('anchor.pem',root.public_bytes(Encoding.PEM));cert=put('leaf.pem',leaf.public_bytes(Encoding.PEM))
        crl=put('crls.pem',b''.join(c.public_bytes(Encoding.PEM) for c in crls))
        untrusted=put('untrusted.pem',b''.join(c.public_bytes(Encoding.PEM) for c in intermediates)) if intermediates else None
        args=[str(binary),'verify','-no-CApath','-no-CAstore','-CAfile',anchor,'-CRLfile',crl,'-crl_check_all','-x509_strict','-purpose','any','-attime',str(int(when.timestamp())),*(['-untrusted',untrusted] if untrusted else []),cert]
        r=subprocess.run(args,cwd=d,env={'PATH':'/usr/bin:/bin','HOME':str(d),'LANG':'C.UTF-8'},capture_output=True,timeout=30)
        require(r.returncode==0,'INDEPENDENT_OPENSSL_PATH_OR_CRL_REJECTED')
    return {'certificatePathVerified':True,'signedCrlsVerified':True,'leafSha256':SHA(leaf_der),'rootSha256':expected_root_sha,
        'intermediateSha256':list(expected_intermediate_shas),'crlSha256':list(expected_crl_shas),'verifiedAt':when.isoformat(),
        'officialAuthoritySourceVerified':False,'independentIssuerTrustVerified':False,'permitsClearance':False,'productionEnabled':False}

class PcsidTrustJournal(PcsidJournal):
    def exact_pcsid(self,provider,scope,request,profile,expected_checks,verify,expected_pcsid,expected_post_compliance_backup_sha):
        require(type(expected_pcsid) is dict and set(expected_pcsid)=={'responseSha256','certificateSha256','requestIdSha256','returnedSpkiSha256'} and all(_valid_digest(v) for v in expected_pcsid.values()),'EXACT_REVIEWED_PCSID_RECEIPT_REQUIRED')
        proof,wire,der,spki,initial=self._completed(provider,scope,request,profile,expected_checks,verify)
        path=self.directory/(request+'.pcsid.response.quarantine')
        with self._db() as db:
            intent=db.execute('SELECT dispatch_uuid,completion_sha,request_sha,post_compliance_backup_sha FROM pcsid_intent WHERE request_id=?',(request,)).fetchone()
            completed=SHA(_canon(proof))
            require(intent and intent[1:]==(completed,SHA(wire.body),expected_post_compliance_backup_sha),'EXACT_PCSID_INTENT_REQUIRED')
            marker,commitment=self._marker(scope,intent,initial)
            require(self.anchor.inspect(marker)=='MATCHED' and db.execute('SELECT dispatch_uuid,commitment_sha FROM pcsid_dispatch WHERE request_id=?',(request,)).fetchone()==(intent[0],commitment),'EXACT_PCSID_ANCHOR_REQUIRED')
            result=self._pcsid_result(db,request,der,spki,proof['certificateSha256'],path)
            require(result['classification']==MATCH and result['http_status']==200 and result['publicKeyMatches'] and result['profileMatches']
                and all(result.get(k)==v for k,v in expected_pcsid.items()),'EXACT_MATCHING_PCSID_REQUIRED')
            raw=_read_private(path,LIMIT);require(SHA(raw)==expected_pcsid['responseSha256'],'EXACT_PCSID_RESPONSE_BYTES_REQUIRED')
            body=json.loads(raw.decode('utf-8','strict'),object_pairs_hook=unique_object)
            leaf=_b64(_b64(body['binarySecurityToken'],9000).decode('ascii'),6500)
            require(SHA(leaf)==expected_pcsid['certificateSha256'],'EXACT_PCSID_CERTIFICATE_REQUIRED')
            del raw,body,wire
            binding={'pcsidReceipt':expected_pcsid,'completionSha256':completed,'pcsidCommitmentSha256':commitment,'postComplianceBackupSha256':expected_post_compliance_backup_sha,
                'standardProof':{**proof,'completionSha256':completed}}
            return binding,leaf
