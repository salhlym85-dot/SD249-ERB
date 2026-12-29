# Simulation-only Production CSID candidate (PCSID certificate type)

This is a separate controlled PCSID operation after the three standard
capability checks. The path contains "production/csids" because that is
the documented certificate type; all native requests are strictly scoped
to **Simulation**, never FATOORA production/core. No PCSID clearance,
signing, delivery, production activation or ERP fiscal transactions are
implemented in this stage.

## Authoritative evidence

- [FATOORA Portal User Manual, May 2023 p.31](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/Fatoora_Portal_User_Manual_English.pdf#page=31)
  defines the Simulation endpoint
  https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation/production/csids.
- [Detailed Technical Guideline, pp.30–31 and FAQ p.76](https://www.zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf#page=30)
  distinguishes the three standard-only (1000) compliance validations before
  Production CSID and the authority-issued production credential.
- [Developer Portal manual, November 2022 p.34](https://www.zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/ComplianceEnablementToolbox/Documents/Developer%20Portal%20User%20Manual.pdf#page=34)
  documents the POST and string compliance request ID. Current rendered
  taxpayer-supplied Sandbox Onboarding Swagger release 2.1.0 pp.1–2 (see
  [official requirements traceability](official-requirements.md)) documents
  Basic CCSID token/secret, V2, exact JSON string field
  `compliance_request_id`. Do not add OTP, undocumented headers, or a
  fresh CSR to this onboarding request.
- [Actual prior Sandbox run 52487442095](https://github.com/salhlym85-dot/SD249-ERB/actions/runs/52487442095)
  returned HTTP 200 ISSUED and exact X509v3 tokenType, but the returned
  secp256k1 SPKI did not match the protected onboarding key. It was held
  (PR #86). This remains a mandatory regression; receipt of HTTP 200 is
  never sufficient to activate a PCSID.

## Local operator entry and immutable evidence

Only a reviewed root-owned Windows/WSL wrapper opening the operational
native LUKS2 vault RW and the **distinct post-compliance** backup RO,noload,
with operator UID/GID dropped to the already reviewed unprivileged account
and verified memory/no-dump protection, may invoke:

```python
from simulation_pcsid_operator import _candidate
result = _candidate(
    host_config, operator_config, anchor_dir, recovery_root,
    expected_initial, runtime, approved_seller, expected_seller_sha,
    expected_checks=expected_checks,
    expected_post_csid_backup_sha=expected_post_csid_backup_sha,
    expected_post_compliance_backup_sha=expected_post_compliance_backup_sha,
)
```

The local wrapper pins previously independently verified values; no mutable
flags, environment, URL, sender, clear credentials or OTP may be supplied.
`expected_initial` is the exact six hashes from the original native receipt.
`expected_checks` has exactly the 388/383/381 response SHA-256 values.
Identical response bytes/hashes are allowed for separate checks; distinct
UUID/ICV/PIH, exact immutable dispatch commitments and separate deterministic
EGS slots prove individual operations. Every check must independently
match raw quarantine, exact 200/PASS/CLEARED/no warnings/errors, and complete
previous response classifier. The pinned offline runtime independently
rebuilds the exact archived synthetic document suite using only approved
seller projection. No token/secret/PIN or raw response enters Node.

`simulation_post_compliance_recovery.py` verifies the new closed ciphertext
copy receipt/hash, same exact initial CSR/CCSID raw and protected key clone,
all three compliance raw files, suite bytes and selected immutable DB rows.
The new backup must be distinct from both initial pre-dispatch and
post-CCSID encrypted copies. No use of a previous pre-compliance snapshot.
The external native anchor is retained separately; its actual markers
are rechecked in the live protected journal before dispatch.

After all gates pass, the operator types **SIMULATION PCSID ONLY** exactly
once. The journal binds the exact completion evidence hash, request body
hash, previously reviewed backup digest, and local dispatch UUID. It
commits the stable per-EGS PCSID slot **first**, then the UUID marker,
then SQLite dispatch before HTTP (never hold a transaction over HTTP).
Missing/partial anchor, stale restored intent, unknown result, malformed
response and any certificate mismatch permanently hold that operation,
never create replacement identifiers or retry automatically.

The native HTTPS method is fixed at the exact Simulation endpoint with
system root-owned canonical CA bundle, hostname validation and TLS >=1.2,
bounded request/response, no redirect, decompression or retry. Immediately
before dispatch it revalidates host/memory, exact encrypted backup,
three-check evidence, native anchor and immutable PCSID dispatch, exact
request ID/body and CCSID auth wire. Credentials exist only in the
approved local protected process; the exact bounded JSON response is
quarantined within the vault.

PCSID success is only a **candidate hold** if the response matches the
observed strict envelope (optional documented X509v3 tokenType), safe
numeric ID, current exact DER nested Base64 certificate, exact protected
secp256k1 SPKI, same CSR subject/SAN, non-CA, different issuer from subject,
no contradictory template/key-usage and not the same CCSID certificate.
Absence of optional extensions is an observation, not CA verification.
No AIA/CRL fetch or certification claim. The result reports only response,
certificate, returned SPKI, request-ID and completion hashes and public
boolean/validity facts, no raw token, secret, names or IDs.
`SIMULATION_PCSID_KEY_PROFILE_MATCHED_CANDIDATE_HOLD` means only matching
candidate; `PCSID_PUBLIC_KEY_MISMATCH_HOLD`, other classifications or
unknown outcome require reconciliation. All production/credential use/
issuer trust/clearance flags remain false. A later separate independently
verified issuer/PCSID gate and explicit local approval are required
before Simulation clearance; no clearance API is available here.

## Test commands

`python3 tools/zatca/pkcs11-provider/test_simulation_pcsid_transport.py`
when native Python dependencies are available: actual isolated loopback
hostname-verified TLS, strict request path/body/auth, 200/400/401,
303 no redirect, oversized/untrusted CA/production path/wrong ID denial.

`python3 tools/zatca/pkcs11-provider/test_simulation_pcsid_candidate.py`
uses exact synthetic PKCS#11/SoftHSM fixture module and verified offline
Node runtime environment variables from prior native tests. It creates
no real invoices and sends no authority requests: three strict synthetic
standard checks, same response hash/different anchors, exact completion
and post-compliance encrypted backup clone, matched and mismatched
PCSID key (prior #86), wrong curve/profile/time/issuer/CA/same certificate,
unknown/replay, warning/incomplete checks, wrong expected hash and
partial stable slot hold. Actual authority/host/LUKS mapping are
substituted only in synthetic tests; actual cloned token/SQLite/raw/Node
and exact loopback TLS are exercised. Official PCSID issuance and
independent authority issuer chain remain NOT VERIFIED by local tests.
