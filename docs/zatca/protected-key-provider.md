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
