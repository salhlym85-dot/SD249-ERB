"""Actual local OpenSSL chain/CRL verification; no official trust claims."""
import datetime as dt
import hashlib
import pathlib
import tempfile
from cryptography import x509
from cryptography.hazmat.primitives import hashes,serialization
from cryptography.hazmat.primitives.asymmetric import ec
from simulation_pcsid_trust import verify_public_chain,public_discovery
from simulation_operator_cli import OperatorError
from simulation_clearance_candidate import authority_activation_gate
SHA=lambda b:hashlib.sha256(b).hexdigest()
der=lambda c:c.public_bytes(serialization.Encoding.DER)
def refused(f):
    try:f()
    except (OperatorError,ValueError):return
    raise AssertionError('expected hold')
def main():
    now=dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
    rootkey=ec.generate_private_key(ec.SECP256R1());ikey=ec.generate_private_key(ec.SECP256R1());lkey=ec.generate_private_key(ec.SECP256K1())
    def name(v):return x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,v)])
    rootname=name('SYNTHETIC ROOT');iname=name('SYNTHETIC INTERMEDIATE');lname=name('SYNTHETIC SIMULATION PCSID')
    def cert(subject,issuer,key,signer,ca,pathlength):
        b=x509.CertificateBuilder().subject_name(subject).issuer_name(issuer).serial_number(x509.random_serial_number()).public_key(key.public_key()).not_valid_before(now-dt.timedelta(days=1)).not_valid_after(now+dt.timedelta(days=1))
        b=b.add_extension(x509.BasicConstraints(ca=ca,path_length=pathlength),critical=True).add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()),critical=False).add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(signer.public_key()),critical=False)
        b=b.add_extension(x509.KeyUsage(not ca,False,False,False,False,ca,ca,False,False),critical=True)
        return b.sign(signer,hashes.SHA256())
    root=cert(rootname,rootname,rootkey,rootkey,True,1);inter=cert(iname,rootname,ikey,rootkey,True,0);leaf=cert(lname,iname,lkey,ikey,False,None)
    def crl(issuer,key,*,revoke=None,expired=False):
        b=x509.CertificateRevocationListBuilder().issuer_name(issuer).last_update(now-dt.timedelta(hours=2)).next_update(now-dt.timedelta(hours=1) if expired else now+dt.timedelta(hours=1)).add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(key.public_key()),critical=False).add_extension(x509.CRLNumber(1),critical=False)
        if revoke:b=b.add_revoked_certificate(x509.RevokedCertificateBuilder().serial_number(revoke).revocation_date(now-dt.timedelta(minutes=1)).build())
        return b.sign(key,hashes.SHA256())
    rootcrl=crl(rootname,rootkey);intercrl=crl(iname,ikey)
    openssl=pathlib.Path('/usr/bin/openssl').resolve();binary_sha=SHA(openssl.read_bytes())
    with tempfile.TemporaryDirectory(prefix='sumou-local-public-chain-') as temp:
        d=pathlib.Path(temp)
        def verify(crls=(rootcrl,intercrl),rootsha=SHA(der(root)),intermediates=(inter,)):
            return verify_public_chain(der(leaf),der(root),[der(c) for c in intermediates],[der(c) for c in crls],
                expected_root_sha=rootsha,expected_intermediate_shas=[SHA(der(c)) for c in intermediates],expected_crl_shas=[SHA(der(c)) for c in crls],
                openssl=openssl,openssl_sha=binary_sha,private_directory=d,verification_time=now,isolated_test=True)
        result=verify()
        assert result['certificatePathVerified'] and result['signedCrlsVerified'] and not result['officialAuthoritySourceVerified'] and not result['permitsClearance']
        refused(lambda:verify(rootsha='a'*64));refused(lambda:verify(crls=(rootcrl,)))
        refused(lambda:verify(crls=(rootcrl,crl(iname,ikey,revoke=leaf.serial_number))))
        refused(lambda:verify(crls=(rootcrl,crl(iname,ikey,expired=True))))
        refused(lambda:verify(crls=(rootcrl,crl(iname,rootkey))))
        refused(lambda:verify(intermediates=()))
        discovery=public_discovery(der(leaf));assert not discovery['fetched'] and not discovery['authoritySourceVerified']
        refused(authority_activation_gate)
    print('PASS independent OpenSSL strict synthetic chain and fresh signed CRLs; wrong pin, missing/wrong issuer, revoked and expired CRLs denied, real authority source/clearance remain blocked')
if __name__=='__main__':main()
