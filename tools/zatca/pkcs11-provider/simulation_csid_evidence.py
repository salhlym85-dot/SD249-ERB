"""Post-response verification on the same protected Simulation archive.

No network, OTP, production route or credential promotion. The DPM p78
describes a self-signed CCSID; API TLS authentication and proof of key
association are separate from an independently trusted CA chain. Unknown
issuer or profile fields remain held for actual authority review.
"""
import collections
import datetime as dt
import json
from asn1crypto import core
from cryptography import x509
from cryptography.hazmat.primitives.serialization import Encoding
from simulation_compliance_probe import InitialProbe, LIMIT, SHA
from simulation_operator_cli import require, _read_private
from simulation_operator_journal import _b64, _classify
from simulation_host_preflight import unique_object
from csr_candidate import TEMPLATE_OID

CLASSIFICATION='LOCAL_CERTIFICATE_CANDIDATE_KEY_MATCHED_HOLD'

def _fields(name):
    return collections.Counter((attribute.oid.dotted_string,attribute.value) for rdn in name.rdns for attribute in rdn)

def _extension(cert,oid):
    try:return cert.extensions.get_extension_for_oid(x509.ObjectIdentifier(oid)).value
    except x509.ExtensionNotFound:return None

def _template(extensions):
    data=_extension(extensions,TEMPLATE_OID)
    if not isinstance(data,x509.UnrecognizedExtension):return None
    # Official FATOORA p31 maps PREZATCA-Code-Signing in the CSR.
    try:
        parsed=core.PrintableString.load(data.value,strict=True)
        if parsed.dump()!=data.value:return None
        return parsed.native
    except Exception:return None

def inspect_certificate(der, archived_csr):
    """Only structured, nonsecret facts. No names, identifiers or URLs."""
    cert=x509.load_der_x509_certificate(der)
    req=x509.load_der_x509_csr(archived_csr)
    require(req.is_signature_valid,'ARCHIVED_CSR_SIGNATURE_INVALID')
    subject_match=_fields(cert.subject)==_fields(req.subject)
    csan=_extension(cert,x509.ExtensionOID.SUBJECT_ALTERNATIVE_NAME.dotted_string)
    rsan=_extension(req,x509.ExtensionOID.SUBJECT_ALTERNATIVE_NAME.dotted_string)
    san_match=bool(csan and rsan and len(csan)==len(rsan)==1
            and isinstance(csan[0],x509.DirectoryName) and isinstance(rsan[0],x509.DirectoryName)
            and _fields(csan[0].value)==_fields(rsan[0].value))
    template=_template(cert)
    template_present=_extension(cert,TEMPLATE_OID) is not None
    req_template=_template(req)
    self_issued=cert.subject==cert.issuer
    self_verified=False
    if self_issued:
        try:
            cert.verify_directly_issued_by(cert)
            self_verified=True
        except Exception:pass
    constraints=_extension(cert,x509.ExtensionOID.BASIC_CONSTRAINTS.dotted_string)
    usage=_extension(cert,x509.ExtensionOID.KEY_USAGE.dotted_string)
    now=dt.datetime.now(dt.timezone.utc)
    # Do not follow untrusted AIA/CDP links; only need existence here.
    return {
        'certificateSha256':SHA(der), 'csrSha256':SHA(archived_csr),
        'validity':'WITHIN_VALIDITY' if cert.not_valid_before_utc<=now<cert.not_valid_after_utc else 'OUTSIDE_VALIDITY',
        'notBefore':cert.not_valid_before_utc.isoformat(),'notAfter':cert.not_valid_after_utc.isoformat(),
        'subjectFieldsMatch':subject_match,'sanFieldsMatch':san_match,'templatePresent':template_present,
        'templateExactMatch':bool(req_template=='PREZATCA-Code-Signing' and template==req_template),
        'templateAssociation':'MATCHED' if req_template=='PREZATCA-Code-Signing' and template==req_template else 'ABSENT_UNVERIFIED' if not template_present else 'PRESENT_DIFFERENT_HOLD',
        'selfIssued':self_issued,'selfSignatureVerified':self_verified,
        'basicConstraintsPresent':constraints is not None,'certificateAuthority':constraints.ca if constraints else False,
        'digitalSignatureUsage':usage.digital_signature if usage else None,
        'authorityInfoAccessPresent':_extension(cert,x509.ExtensionOID.AUTHORITY_INFORMATION_ACCESS.dotted_string) is not None,
        'crlDistributionPointsPresent':_extension(cert,x509.ExtensionOID.CRL_DISTRIBUTION_POINTS.dotted_string) is not None,
        'signatureAlgorithmOid':cert.signature_algorithm_oid.dotted_string,
    }

def inspect_response(raw, der, spki, observation):
    """Bind strict response classification and exact bytes before parsing facts."""
    require(type(raw) is bytes and 0<len(raw)<=LIMIT and SHA(raw)==observation[2],'RESPONSE_INTEGRITY_HOLD')
    body=json.loads(raw.decode('utf-8','strict'),object_pairs_hook=unique_object)
    expected=_classify(observation[0],body,spki)
    require(observation[0]==200 and observation[1]==CLASSIFICATION and expected['classification']==CLASSIFICATION
            and observation[3]==expected['certificate_sha'] and observation[4]==expected['request_id_sha'],'RESPONSE_IDENTITY_HOLD')
    cert_der=_b64(_b64(body['binarySecurityToken'],9000).decode('ascii'),6500)
    facts=inspect_certificate(cert_der,der)
    facts.update({'responseSha256':SHA(raw),'requestIdSha256':expected['request_id_sha'],
        'spkiSha256':SHA(spki),'schemaFields':{k:'null' if v is None else 'number' if type(v) is int else 'string'
                                         for k,v in body.items()},'publicKeyMatches':True})
    # Self-signature proves possession of the matching key, NOT independent
    # ZATCA CA trust. A CA-signed response needs separate chain validation.
    facts['localIdentityProfileMatches']=bool(facts['subjectFieldsMatch'] and facts['sanFieldsMatch']
        and facts['templateAssociation']!='PRESENT_DIFFERENT_HOLD' and facts['validity']=='WITHIN_VALIDITY'
        and facts['basicConstraintsPresent'] and not facts['certificateAuthority'] and facts['digitalSignatureUsage'] is not False
        and facts['signatureAlgorithmOid']=='1.2.840.10045.4.3.2')
    facts['documentedSelfSignedCandidate']=bool(facts['selfSignatureVerified'] and facts['localIdentityProfileMatches'])
    facts['independentIssuerTrustVerified']=False
    facts.update({'officialCertificateVerified':False,'officialProfileVerified':False,
                  'usableCredential':False,'productionEnabled':False,'transmissionEnabled':False})
    return facts

class Evidence(InitialProbe):
    def __init__(self,directory,*,anchor):
        super().__init__(directory,anchor=anchor)
        with self._db() as db:
            db.executescript("""
CREATE TABLE IF NOT EXISTS initial_csid_evidence(
 request_id TEXT PRIMARY KEY REFERENCES initial_observation(request_id),
 evidence_json TEXT NOT NULL,evidence_sha TEXT NOT NULL,
 verified_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TRIGGER IF NOT EXISTS initial_csid_evidence_UPDATE BEFORE UPDATE ON initial_csid_evidence BEGIN SELECT RAISE(ABORT,'immutable CSID evidence'); END;
CREATE TRIGGER IF NOT EXISTS initial_csid_evidence_DELETE BEFORE DELETE ON initial_csid_evidence BEGIN SELECT RAISE(ABORT,'immutable CSID evidence'); END;
CREATE TRIGGER IF NOT EXISTS initial_csid_evidence_replace BEFORE INSERT ON initial_csid_evidence WHEN EXISTS(SELECT 1 FROM initial_csid_evidence WHERE request_id=NEW.request_id) BEGIN SELECT RAISE(ABORT,'immutable CSID evidence'); END;
""")

    def observe(self,provider,scope,request,profile):
        with self._tx() as db:
            der,spki,marker=self._bound_archive(db,provider,scope,request,profile)
            require(self.anchor.inspect(marker)=='MATCHED','EXACT_DISPATCH_ANCHOR_REQUIRED')
            require(db.execute('SELECT csr_sha,spki_sha FROM initial_dispatch WHERE request_id=?',(request,)).fetchone()
                    ==(SHA(der),SHA(spki)),'EXACT_INITIAL_DISPATCH_REQUIRED')
            observation=db.execute('SELECT status,classification,raw_sha,certificate_sha,request_id_sha FROM initial_observation WHERE request_id=?',(request,)).fetchone()
            require(observation is not None,'INITIAL_OBSERVATION_REQUIRED')
            raw=_read_private(self.directory/(request+'.response.quarantine'),LIMIT)
            facts=inspect_response(raw,der,spki,observation)
            del raw
            facts['anchorSha256']=self.anchor.identity
            recovery_table=db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='initial_recovery_proof'").fetchone()
            recovery=db.execute('SELECT csr_sha,spki_sha,backup_sha FROM initial_recovery_proof WHERE request_id=?',(request,)).fetchone() if recovery_table else None
            native=bool(not self.anchor.isolated_test and self.anchor.independent_filesystem and recovery
                        and recovery[:2]==(SHA(der),SHA(spki)) and type(recovery[2]) is str and len(recovery[2])==64
                        and all(c in '0123456789abcdef' for c in recovery[2]))
            # Actual initial operator performs a fixed hostname-verified TLS
            # POST; its immutable recovery/anchor/dispatch/raw records are
            # evidence of that code path under the trusted-host assumption,
            # not a fresh independent cryptographic proof of the handshake.
            facts['nativeInitialRecoveryDispatchPathMatched']=native
            facts['scopedSimulationOpaqueCredentialCandidate']=bool(native and facts['localIdentityProfileMatches']
                  and (not facts['selfIssued'] or facts['selfSignatureVerified']))
            facts['initialEncryptedBackupSha256']=recovery[2] if native else None
            encoded=json.dumps(facts,sort_keys=True,separators=(',',':'))
            digest=SHA(encoded.encode('ascii'))
            prior=db.execute('SELECT evidence_json,evidence_sha FROM initial_csid_evidence WHERE request_id=?',(request,)).fetchone()
            if prior is None:db.execute('INSERT INTO initial_csid_evidence(request_id,evidence_json,evidence_sha) VALUES(?,?,?)',(request,encoded,digest))
            else:require(prior==(encoded,digest),'CSID_EVIDENCE_CHANGED_HOLD')
            return {**facts,'verificationEvidenceSha256':digest}
