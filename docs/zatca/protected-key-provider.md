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

## Local token-to-Node binding retest (29 December 2026)

After restoring the same pinned free dependencies from official sources, the original provider and CSR tests ran successfully again. The exact Debian 13 package version is SoftHSM2 2.6.1-3: archive InRelease signer fingerprint B8E5F13176D2A7A75220028078DBA3BC47EF2265 was independently reverified with the system Debian archive keyring; signed Packages.xz SHA-256 `be3d7d96a040eda0505c1808cccc67f183bbc05dff0842c50f88e6c396557412`. Downloaded official package digests matched that signed index:

| Debian package | SHA-256 |
|---|---|
| libsofthsm2_2.6.1-3_amd64.deb | 4931f3edf4d41da0938d24db121a9e4be4be1dbc3cd475b45a86a65c6a9f8af3 |
| softhsm2_2.6.1-3_amd64.deb | a70c3f46f4ab7b4ed7857217c8f429f1665e2f133d113c41d3994ab2662c3d6c |
| softhsm2-common_2.6.1-3_amd64.deb | 39665263117e80b707c71c0adf3b328e6aacbc678199dec168bff03f1ee74b88 |

Downloaded from https://deb.debian.org/debian/pool/main/s/softhsm2/; independently hash-locked CPython 3.12 x86-64 python-pkcs11 0.10.1 and asn1crypto 1.5.1 wheels came from official PyPI and matched `requirements.lock`. Packages were extracted/installed into an isolated local cache, not system-wide. No package or token material is committed.

`test_bound_onboarding.py` and `test_bound_onboarding.cjs` now exercise the actual token-to-Node bridge, using two separately initialized temporary tokens, independently read public SPKIs, actual internal secp256k1 key generation and PKCS#11 nonexportability flag/read denial. The Sandbox token generates a **generic NON-ZATCA CSR** deliberately without any unverified ZATCA fields; the simulation token generates both prior explicitly labeled simulation profile hypotheses. All three actual token signatures pass Node/OpenSSL exact signed-CSR verification; cross-environment SPKI substitution fails before the injected transport. A separate ephemeral synthetic CA key signs the generic Sandbox *public CSR* to build a fixture certificate matching its token public key; the token private subject key does not leave the module. The issuer key is destroyed before Node starts. Only a separate temporary public-evidence directory is passed to Node. The resulting nested-Base64 token is injected into a local fixture, not sent or received remotely. The existing local onboarding probe saves only immutable metadata, idempotently returns the same stopped result after SQLite restart, and saves neither credential bytes nor CSID/fiscal records or ICV. The temporary tokens, fixture issuer and public files are removed. Node deliberately retains `protectedProviderVerified:false`: this controlled test confirms API-level nonexportability and bridge behavior, not an operationally approved key provider or physical hardware certification.

Reproduce using the verified pinned dependencies and module paths described above:

```sh
cd tools/zatca/pkcs11-provider
python test_provider.py
python test_csr.py
python test_bound_onboarding.py
```

Current scope distinction: the user-supplied authenticated Developer Portal `compliance_csid.pdf` Sandbox Release 2.1.0 p.1 public example CSR, independently decoded as 537-byte DER with pinned ASN.1 library, uses exact template OID 1.3.6.1.4.1.311.20.2 encoded UTF8String (0x0c) `ZATCA-Code-Signing`, and legacy SAN directoryName SN/UID/title/registeredAddress/businessCategory. The example uses a production-named template despite the Sandbox document; the historical official simulation manual describes `PREZATCA-Code-Signing` PrintableString. Do not conflate these or re-label a simulation CSR as Sandbox. Exact authoritative environment-specific profile acceptance remains unverified; no live Sandbox request is enabled. No example certificate, key, private ID or credentials are retained.

Operational gates for real Sandbox: approved isolated trusted Linux host/token, verified code and pinned runtime, owner-only token/lock directories and protected PIN handling with secure disk/backups and recovery, independently authenticated and scoped provider connection (Cloudflare Workers cannot run this Python/native provider), secure server-only OTP/CSID credentials, official accepted Sandbox CSR profile and authorized test identity/OTP via the portal. Actual standard-compliance result shape and official authority trust remain separate gates. No operational host or public signing endpoint, credential transmission, official acceptance, simulation or production activation was demonstrated.

## Native concurrent discovery reliability correction (29 December 2026)

The independent retest of the previous native bridge baseline found a genuine intermittent failure: one of eight same-token restart workers raised Python PKCS#11 `NoSuchToken` during constructor discovery despite a prior successful token restart. The specialist separately ran the exact prior source ten times: **9/10 passed**, run 4 failed in the eight-process initial generation group with `UserPinNotInitialized` at C_Login, despite token initialization and prior successful group. Both were failure/uncertain results, not passes. The pinned python-pkcs11 0.10.1 source (`pkcs11/__init__.py`, `_pkcs11.pyx`) establishes that loading the library performs C_Initialize before `get_token` walks C_GetSlotList, C_GetTokenInfo and mechanisms, and the Token object holds a slot used later for C_OpenSession/C_Login. The former provider constructor did all discovery outside the token-operation lock. This is a demonstrated synchronization gap; the exact internal cause of the intermittent SoftHSM slot/PIN observation is not asserted.

The corrected provider acquires a process-shared, owner-only lock for the resolved PKCS#11 module path, followed by the existing token-serial lock in a fixed order, before library initialization and exact-token discovery. The same locks cover the full authenticated token session and key operations. Before each session, the exact unique configured serial is rediscovered and both TOKEN_INITIALIZED and USER_PIN_INITIALIZED flags are checked **before requesting the PIN**. Missing/ambiguous/uninitialized token fails closed, without fallback matching or retrying authentication, generation or signing. Key attribute validations and private-export refusal are unchanged. This is conservative serialization for the shared SoftHSM module, not a substitute for vendor-specific hardware concurrency guarantees. Every cooperating provider process for one module/token store must use the **same trusted owner-only lock directory** and must not bypass the provider for unmanaged token operations. A service owner still needs process supervision and lock-timeout policy, secure disk/credentials, and operational host availability before production.

Measured after the correction on verified SoftHSM2 2.6.1-3 with the same hash-locked Python dependencies:
- 30/30 fresh full `test_provider.py` runs passed; 720 child operations from the eight-process repeated-key, eight-process new-key and eight-process mixed Sandbox/simulation token generation groups. Same requests remained idempotent and distinct environment keys remained distinct. Missing exact token was refused before PIN access each run. No exception in the stress runs. Existing nonexportability, restart, signature verification, scope and insecure PIN-file checks passed.
- Existing `test_csr.py` passed for both protected local profile hypotheses; `test_bound_onboarding.py` passed after restoring isolated pinned Node dependencies (first attempt had missing @xmldom/xmldom, confirmed independently as MODULE_NOT_FOUND; this was not a token failure). Focused CSR/API/HTTP Node regression tests passed. No authority call or production key was used.

Corrected tested source SHA-256:
- provider.py: `05091fd643cec17ae7d17ffa2e9ac8a631e2a74c56c7f8d0950d2e87c3cd97b0`
- test_provider.py: `541da7b25ee55569739abb17337506fa01f2cb1992fe3b66c3c5d99e55e08cb8`
- race_probe.py: `9a423f8272e02b2039860b6f50490d12b95e9a2b34725c1115d5b6a20b623080`

Independent repeat on the identical corrected provider source also passed all 30 fresh full runs (720 additional child operations), the existing CSR tests, the actual token-to-Node bridge and the three focused API/HTTP/CSR test files. In total the two corrected stress series recorded 60/60 full runs and 1,440 child operations. These are finite local stress results supporting the lock correction, not a guarantee for all hardware, host failures, or a production-certified provider.

### Authenticated local provider interface
The subsequent [local mTLS bridge and reference Worker binding client](protected-provider-bridge.md) have been implemented and tested on real local mutual TLS and actual synthetic SoftHSM tokens. They expose only a preapproved scoped generic CSR proof, never an arbitrary signing endpoint. Public proof receipt/replay and absence of a completed token key fail closed. The standalone listener is disabled by default and loopback-only; actual trusted origin, Worker certificate binding, certificate lifecycle, provider operation and authorized ZATCA profile/acceptance remain unverified.
