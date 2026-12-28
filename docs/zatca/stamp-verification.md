# Independent returned stamp proof — 29 December 2026

**PASS isolated local XMLDSig, certificate chain/CRL, and QR candidate. BLOCKED actual ZATCA authority trust, current returned XML profile and official clearance.** The standard B2B invoice is not required to be client-signed merely because this test generates a local synthetic signature for independent verification. No real clearance result, official CSID, OTP, production credential or actual company invoice is used.

## Current official references

[Security Features v1.2 (19 May 2023)](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_Security_Features_Implementation_Standards_vF.pdf), §§2.2.1 (requirements 14–17), 2.3.3, 4.1: SHA-256 and ECDSA-256; signed properties reference and certificate chain with validation/revocation as of signature time; QR tag 6 raw 32-byte hash, tag 9 reserved for simplified documents. [XML standard v1.2](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_XML_Implementation_Standard_%20vF.pdf), BR-KSA-26 explicitly describes removing the three elements and then C14N 1.1.

### Independently observed discrepancies

- The administrator-supplied SDK 3.0.8 successfully signed a synthetic standard invoice using its sample test credentials. Its QR contained 44-byte Base64 text for tag 6, tag 9 even for standard, and used UTC suffix without converting the source local Saudi issue time. The invoice digest itself matched the independently validated Node hash. These older QR encodings are not current authority evidence. The current standard parser rejected that actual legacy QR; it was not relaxed.
- The SDK's synthetic signed output was independently tested with XMLSec and rejected for untrusted certificate issuer and reference digest mismatch. No actual authority chain was supplied.
- In a separate, correctly issued local synthetic CA/leaf and standard XMLSec test, the literal leading-double-slash XPath expression printed in the official SEC worked as an XML signature but selected the empty node-set, producing the SHA-256 digest of an empty string while XMLSec still reported both references OK. The equivalent node-relative ancestor-or-self exclusion calculated the genuine independently verified invoice digest. The local verifier checks that the declared signed invoice digest exactly matches the previously submitted fiscal hash, even if the general XML signature library reports success. Do not infer the exact syntax of ZATCA's actual returned signed XML until an official clearance artifact is available. No alternate transformation is enabled for real issuance.
- Independent local XMLSec emitted a line-wrapped Base64 SignatureValue, which the structural parser had rejected. XML Schema base64Binary allows XML whitespace. Only that XML textual field is whitespace-normalized for parsing; original bytes are still preserved and the separate Base64 API decoder remains strict. Exact artifact preservation is regression-tested.

## Actual local test implementation

`tools/zatca/xmlsec-local-verifier.mjs` is opt-in and requires `NODE_ENV=test`, an explicit isolated test scope, verified executable paths, an externally pinned synthetic trust anchor and signed CRL. It restricts reference URIs, rejects duplicate IDs, untrusted retrieval/manifest/key structures and unsupported transforms; verifies XAdES signed certificate digest association, trusted path and signed-time CRL using OpenSSL; and verifies the XML signature and both references using XMLSec. A separate **local candidate only** verifies QR tag 7 as DER ECDSA signature of the raw invoice hash and tag 8 as DER SPKI using the leaf public key. Real tag 7/8 wire encoding and authority stamp trust remain unverified; no default/fallback production validation is provided.

### Reproduction

Dependencies: official Debian trixie signed distribution verified (two valid signatures); `xmlsec1 1.2.41 (openssl)`, package SHA-256 c113bdabd6bb6d6c9e0e0a4a820f990b929dfc37c28e980e24a4b6320729320a, `libxmlsec1t64` bb5fdbea42a51b86b9105dff2d3ee656ee59cbb6d09f411c0b064659e429db21, `libxmlsec1t64-openssl` 6ebca68cde4f3ea99b9f12fc1ac6ba32a0bcb04d15c3e9200346e94da70dbffd. OpenSSL and XMLSec are established cryptographic/signature implementations; no custom crypto.

```sh
export XMLSEC_TEST_EXECUTABLE=/verified/path/xmlsec1
# Only necessary for a separately extracted, verified package:
export XMLSEC_TEST_LIBRARY_PATH=/verified/path/lib
node tools/zatca/test-xmlsec-local.mjs
# Optional: supply the actual SDK legacy synthetic signed/original XML privately:
# ZATCA_LEGACY_SIGNED_XML=/private/synthetic-signed.xml ZATCA_LEGACY_ORIGINAL_XML=/private/synthetic-original.xml node tools/zatca/test-xmlsec-local.mjs
```

Actual exit 0. A synthetic test CA and signing leaf were generated in a temporary directory, signed a standard invoice using XMLSec, generated the candidate QR signature using OpenSSL, and verified both signature references (2/2), trusted path, CRL, and local QR key/signature association. Changed signature, changed invoice, changed QR signature/key, wrong root fingerprint, missing CRL, external reference and a newly signed artifact under a revoked leaf were rejected. Literal XPath empty hash was rejected independently even though XMLSec returned OK. Older SDK QR was rejected. Temporary synthetic keys and CRLs were removed. Every result remains explicitly non-production.

No authority trust anchor or CA trust-policy source, CRL/OCSP operational deployment, authentic returned artifact, exact signature/QR byte profile, or acceptance from current ZATCA API has yet been verified. The local test is not proof of official XAdES, signed PDF or production compliance. Final customer delivery and production activation remain disabled.
