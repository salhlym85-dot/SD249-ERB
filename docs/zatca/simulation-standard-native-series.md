# Controlled native Simulation standard compliance series

This is the separate local operator entry for the three isolated standard
capability checks after the initial Simulation CCSID response. It is not ERP
production transmission, customer invoice issuance, independent CA issuer
trust, Production CSID, clearance, or accounting/PDF finalization. No
real requests were made by development tests.

## Operator-only entry

From the already reviewed local Windows/WSL wrapper opening the same native
LUKS2 operational image RW and distinct post-response backup RO,noload:

```python
from simulation_standard_operator import _candidate
result = _candidate(
    host_config, operator_config, anchor_dir, recovery_root,
    expected_initial, runtime, approved_seller, expected_seller_sha,
    expected_post_backup_sha=expected_post_backup_sha,
)
```

The existing local root-owned wrapper must drop to its approved unprivileged
UID/GID before private files/credentials are used, apply the previously
verified per-process memory lock limit and no-new-privileges/no-core
protection, and close both mounts for every outcome. It must pin exact
expected receipt/runtime/seller digest values from independently verified
local evidence, not mutable environment/arguments or user-entered command
values. Do not print exceptions or private values. Runtime is constructed
with root-owned canonical bundle/Node paths and independently verified
manifest, Node binary SHA and exact Node version. Parent directories must
also be root-owned and not group/world writable. No alternate native
transport/URL/sender can be supplied. Host checks repeat after vault open;
the operator must not run as UID 0.

Expected initial receipt is a dictionary with exactly these SHA-256 keys:

- responseSha256
- certificateSha256
- requestIdSha256
- spkiSha256
- csrSha256
- anchorSha256

The expected post-response backup SHA is separately pinned and must match
the exact independently verified copy receipt. Distinct from initial
pre-dispatch backup. Full post-response recovery of protected key and exact
archived response/DB happens once before the series. Every request repeats
the Windows/memory protection and exact post-response ciphertext receipt,
durable EGS slot and UUID anchors, exact dispatch row and exact Basic auth
wire/initial response association immediately before native HTTPS.
Only the system root-owned TLS CA bundle, canonical path and
hostname-verified TLS >=1.2 are used; no environment trust/keylogging,
redirects or retries.

The isolated UBL candidate archive is generated within the local protected
workflow using the pinned Node bundle, approved seller projection (exact
name/VAT/country match signed CSR profile, entire profile independently
committed SHA) and previously used synthetic buyer. Node receives only the
seller projection and synthetic XML through local pipes, not the CCSID
token, secret, PIN, CSR, raw response or inherited auth environment.

Once every preflight and exact three-document archive check succeeds, the
operator types **SIMULATION STANDARD CHECKS ONLY** one time for this series.
The input is never an OTP. Checks are ordered 388 → 383 → 381. Each receives
its separate durable marker, exact DB dispatch, bounded request and immutable
quarantine. No transaction spans HTTP. The native deterministic EGS capability
slot is created **first**, then the UUID marker; if a crash occurs between
the two and the archived suite disappears, the stable slot still holds any
replacement UUID. Existing initial CCSID and explicit synthetic fixture
anchor behavior is unchanged. Missing suite plus any stable native slot
prevents regeneration. Replay verifies raw response integrity and
classification, and never re-dispatches or prompts for completed slots.

The native series stops immediately after any result other than strict
HTTP 200, recognized previous Sandbox-shaped PASS, zero warnings/error.
HTTP 202 warning stays review-held despite being a candidate successful
response; no automatic next check on a resumed invocation. Invalid schema,
rejection, unknown status/timeout, damaged/partial anchor, duplicate
or recovery failure all remain held. No new OTP/EGS/CSR/UUID regeneration
to recover uncertain responses. No automatic rerun by the wrapper.

The returned redacted result contains environment, classification,
checks (documentType, status, classification, response SHA, warning/error
counts if available), initial response hash and post-backup hash.
`SIMULATION_STANDARD_CHECKS_ALL_PASS_CANDIDATE` means all three strict
candidate responses were observed; `SIMULATION_STANDARD_CHECKS_HELD`
means stop/reconcile. No raw message, credentials, seller identity,
document bytes, tax IDs or request IDs. The fields
officialCertificateVerified, officialStandardComplianceVerified,
independentIssuerTrustVerified, usableCredential, pcsidIssued,
clearanceVerified, productionEnabled and transmissionEnabled remain
false; transmissionEnabled refers to ordinary ERP transmission, not
whether the individually authorized Simulation HTTP requests occurred.
Actual local wrapper invocation and response validation are separate
operational evidence, not claimed by code tests.

## Tests

- Native loopback HTTPS uses real TLS peer/hostname and synthetic CA;
  fixed endpoint/Basic auth, statuses 200/202/400, 303 no redirect,
  oversized and untrusted CA and production route denied.
- Native-series entry uses real synthetic PKCS#11 platform-issued
  matching certificate, actual independent anchor files and immutable
  SQLite journal, actual pinned offline Node bundle generate/rebuild,
  and explicitly substituted WSL/OS trust/root ownership/LUKS recovery
  and authority transport fixtures. All three PASS after one
  confirmation, warning stops at second, unknown stops at first,
  replay no network/input, wrong expected post-response backup SHA
  denied, partial stable-slot-first crash prevents missing suite/new
  UUID regeneration, redacted receipt. No external calls.
- Separate actual native protected-key recovery clone, exact raw response,
  CSR and database recovery, tampering rejection tests previously
  executed; LUKS mapping and memory gate stubbed in synthetic fixture.
- Offline Node runtime separate integrity tests verify pinned bundle,
  wrong seller/VAT/address, old Node, wrong manifest/binary digest and
  unexpected files.
