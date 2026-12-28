# Protected-key provider: tested local candidate

28 December 2026. A concrete Linux local PKCS#11 provider is in `tools/zatca/pkcs11-provider`. It is not a production server endpoint. It uses pinned Python PKCS#11 0.10.1 and asn1crypto 1.5.1 with SoftHSM2 2.6.1-3, tested on Debian 13 amd64. Official package sources: [Python PKCS#11 documentation](https://python-pkcs11.readthedocs.io/en/latest/applied.html), [PyPI package](https://pypi.org/project/python-pkcs11/0.10.1/), [Debian distribution](https://deb.debian.org/debian/dists/trixie/). Debian InRelease verified against trusted archive keyring and package SHA256 from signed index; PyPI wheel hashes are pinned in requirements.lock. No binary package, token, PIN, key, CSR or real certificate is included in Git.

## Implementation and actual checks
- Opaque, domain-separated per-environment/EGS/request UUIDv4 key IDs; private token key internally generated secp256k1. Token serial pinned and separate tokens required by the configuration wrapper, process lock owner-only, credentials from protected FD or trusted in-process source. No key scalar leaves the module. PIN does not pass via argv/logs; private FD refuses unsafe modes and non-file/non-pipe input.
- Actual generated key checked TOKEN, PRIVATE, SENSITIVE, NEVER_EXTRACTABLE, ALWAYS_SENSITIVE, LOCAL and SIGN true; EXTRACTABLE, DERIVE, UNWRAP, MODIFIABLE, COPYABLE false. Public key and signature association validated. Private value read and changing extractable flag denied.
- Actual independent OpenSSL ECDSA verification and altered message rejection; generic PKCS#10 CSR signature proof only. Actual restart, repeated duplicate request and eight concurrent independent processes for existing and initial generation, scope isolation, wrong digest, production-off and insecure PIN-file rejection all passed. The copied repository candidate was retested independently after strengthening descriptor and environment-token controls; same checks passed.
- Official CSR profile conflict remains unresolved; `official_csr` deliberately fails closed. No real ZATCA certificate or live secret is accepted. There is no current production or public signing endpoint.

Reproduce on an isolated trusted Linux test host with verified SoftHSM utility/module and Python package hashes, OpenSSL and pexpect (test only). The test initializes **temporary synthetic tokens**, not an existing live keystore:
```sh
cd tools/zatca/pkcs11-provider
python -m pip install --require-hashes -r requirements.lock
export SUMOU_TEST_PKCS11_MODULE=/verified/path/libsofthsm2.so
export SUMOU_TEST_SOFTHSM_UTIL=/verified/path/softhsm2-util
python test_provider.py
```
Tested exact source digests (SHA-256): provider.py 2c357e3524c82e081806bfce076c4b87eda78ad4e3ade6409b2632a32c61b452; test_provider.py 0d146201f727e6377c8b782cc5cb9838a74685d87af716e0209ddfac1ec72023. Dependency hashes in lock apply to the tested wheel architecture; verify any other wheel independently.

## Operational limitations and trust gates
SoftHSM software API nonexportability is not a hardware/FIPS certification or host root protection; token files, host disk, administrative access, backups and PIN process memory require protection. Configure an approved always-on trusted encrypted host and regular recovery exercise, immutable signing audit, authenticated request authorization, strict allowed operations and verified official CSR/CSID/profile. The Cloudflare Worker cannot execute Python/native PKCS#11. A private authenticated provider connection is required for this architecture, not a public signer. Cloudflare's [Workers VPC guide](https://developers.cloudflare.com/workers-vpc/get-started/) described a free beta on all Workers plans when checked; availability, operational duration and any costs must be confirmed before configuring a host. No external infrastructure, tunnel, billing, or actual credentials have been activated. The local provider refuses production scope. The actual official signing profile, SDK, trust/revocation, secure host and live onboarding remain BLOCKED.


## Current CSR candidate comparison — actual isolated test, 29 December 2026

Official [Security Features v1.2 May 2023 Table 1 pp.15–17](https://www.zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_Security_Features_Implementation_Standards_vF.pdf) defines Organization Identifier OID 2.5.4.97 and functionality OID 2.5.4.15, but does not fully settle Subject/SAN placement or serial OID. The currently linked [Developer Portal Manual v3 Nov 2022 p.92](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/DEVELOPER-PORTAL-MANUAL.pdf) shows legacy SAN directoryName aliases SN (surname 2.5.4.4), UID (0.9.2342.19200300.100.1.1), title (2.5.4.12), registeredAddress and businessCategory. [FATOORA Portal Manual v3 May 2023 p.31](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/Fatoora_Portal_User_Manual_English.pdf) specifies simulation template PREZATCA-Code-Signing encoded as ASN.1 PrintableString (0x13), not older SDK TSTZATCA-Code-Signing UTF8String. Table 1 permits normal legal name and branch text; older CLI 3.0.8 incorrectly requires both numeric for a normal taxpayer.

The implementation specialist and repository retest use `tools/zatca/pkcs11-provider/csr_candidate.py` and `test_csr.py`, fixed synthetic simulation profile only. Candidate A follows the Developer manual SAN placement; Candidate B tests a semantic SEC Table 1 OID hypothesis with VAT/functionality in Subject. Both use the documented simulation template byte tag, one opaque protected secp256k1 key, SHA-256 and ECDSA, with ASN.1 library serialization. No new cryptographic algorithm. The asn1crypto 1.5.1 default for the Microsoft template is BMPString, so the explicit documented PrintableString is represented within the standard ASN.1 Extension OCTET STRING, independently parsed and verified. Neither candidate is designated an accepted official profile.

Reproduce using the already documented pinned modules, test-only paths and Python runtime:
```sh
cd tools/zatca/pkcs11-provider
export SUMOU_TEST_PKCS11_MODULE=/verified/path/libsofthsm2.so
export SUMOU_TEST_SOFTHSM_UTIL=/verified/path/softhsm2-util
python test_csr.py
```
The actual retest returned zero: OpenSSL public-point check; both PKCS#10 self-signatures (558 and 548 bytes; ECDSA sizes vary); exact OID/DER tag and Arabic fields; altered signed common name rejected; wrong EGS, environment, missing synthetic gate and unknown layout refused; official CSR remains disabled. Synthetic token disposed on completion; no credential, certificate key, SDK binary or confidential input committed. An optional private evidence directory may retain only public synthetic CSR and OpenSSL output. Complete independent source document SHA256s are recorded in official-requirements.md.

**Status: PASS local protected encoding/signature proof; BLOCKED official current CSR profile and CSID.** Obtain authoritative accepted exact current profile/official simulation evidence (without guessing or automated trial submissions) before enabling real CSR/CSID. No production or public signing endpoint.
