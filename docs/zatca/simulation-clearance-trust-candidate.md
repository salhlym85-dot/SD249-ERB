# Simulation clearance trust and offline candidate

**No live clearance endpoint invocation is enabled by this work.** The
actual PCSID result must first be verified against the same EGS/CSR/key
and independently sourced Simulation CA chain and revocation proof.
No production/API activation, actual customer invoice, ERP accounting
posting, printed/customer delivery or credential promotion.

## Official evidence and unresolved source gate

- [FATOORA Portal manual p.31](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/Fatoora_Portal_User_Manual_English.pdf#page=31)
  documents independent Simulation clearance
  https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation/invoices/clearance/single.
- Previously supplied authenticated Sandbox Release 2.1.0 Clearance API
  rendered Swagger pp.1,3–8 documents POST, Basic PCSID auth, V2,
  Clearance-Status 1, exact invoiceHash/UUID/Base64 invoice, 200 PASS,
  202 WARNING, 208 previously submitted, 303 explicit disablement,
  400 NOT_CLEARED. The current actual Simulation response has not yet
  been observed; use as strict candidate contract only. See
  [official requirements](official-requirements.md).
- [Security Features v1.2 (19 May 2023), p.13 Req17](https://www.zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_Security_Features_Implementation_Standards_vF.pdf#page=13)
  requires a chain to the authority trust anchor with path and revocation
  verification as of signing time. The TLS API server certificate, CCSID
  platform-issued authentication, PCSID issuer and returned standard
  authority stamp are separate entities. No inference of trusted CA from
  TLS or matching SPKI. The historical [Technical Guideline p.63](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf#page=63)
  contains example TSZEINVOICE-SubCA-1 CRL/OCSP addresses on
  tstcrl.zatca.gov.sa; these are historical discovery hints, not a root
  trust publication or proof of current Simulation issuer applicability.
- The exact user-supplied SDK package SHA256
  1a7df6d91fd34968ad59a97087f637f56504fdf92c42050916b838be20fc5ae3
  was examined only for public certificate assets. Data/Certificates/
  cert.pem is an expired 2022–2024 test leaf (SHA256
  959530095b3d00057010dca92ef5184ced4c565c9f39ed416b60b47e096ad92a)
  with no CA BasicConstraints. Both SDK 3.0.8 JAR public certificate.cer
  entries are the same expired 2021 self-issued development leaf
  (SHA256 75cf1a66d0c39265344520df34791dc61063eab50d39a3185d4ce6a5a732c5fb),
  no CA BasicConstraints. Neither is an authority root. No P12/private
  key files opened or exported. No current authoritative Simulation
  root or signed CRL found in the inspected public SDK assets or
  authoritative public documentation. Do **not** use those leaves or
  unverified third-party certificates as trust anchors.

## Exact post-PCSID public-only inspection, offline path and recovery

Inside the existing reviewed locked local vault with same protected
provider and independently verified native anchor:

```python
journal = PcsidTrustJournal(state_directory, anchor=verified_native_anchor)
binding, leaf_der = journal.exact_pcsid(
    provider, scope, request_id, profile, expected_checks,
    approved_local_runtime_rebuild, expected_pcsid,
    expected_post_compliance_backup_sha,
)
public = public_discovery(leaf_der)
```

The expected PCSID receipt contains exactly the responseSha256,
certificateSha256, requestIdSha256 and returnedSpkiSha256 values from
the real local redacted result. Checks are the prior exact three
200 PASS response hashes (identical bytes/hashes for different operations
are allowed). It rechecks all exact archive, CSR/SPKI, PCSID raw,
matching profile, immutable intent/dispatch and external native anchor.
Public discovery returns issuer CN/hash, AKI hash, AIA CA issuer/OCSP and
CDP URI hints only (HTTP(S), no auth/query, no fetch), never token/secret
or raw authority credential. No output promotion.

`verify_public_chain` validates exactly independently pinned public root,
intermediates and CRLs, CA certificates/constraints/signatures and
validity, issuer signature and fresh signed CRLs/revocations, then
independent OpenSSL strict path verification with explicit CAfile,
untrusted path, all CRLs and verification time. The verified local
executable hash is required; no default system TLS roots, no network
and no automatic AIA fetch. Temp public leaf/chain data stays under the
verified local private directory. The result always states
officialAuthoritySourceVerified=false, independentIssuerTrustVerified=false,
permitsClearance=false, productionEnabled=false. A future reviewed actual
authority source/policy and returned signing profile gate are required;
there is no setting to turn these into official evidence.

`verify_post_pcsid_recovery` verifies a new closed encrypted backup
opened RO,noload, distinct from both previous copies; exact initial
key clone/CSR/raw, three standard-check suite/rows/raw and PCSID
intent/dispatch/result/raw. The independent external anchor remains
separate and is verified by journal. Never restore a prior snapshot to
resend or regenerate.

## Offline next invoice and returned XML candidate

`simulation-clearance-document.mjs` uses the same existing ERP UBL
builder, exact decimal calculation, approved seller, synthetic buyer,
prior 388/383/381 suite deterministic verification, new unique UUID,
ICV 4 and PIH equal to the archived third hash. Single synthetic
material invoice SAR 1,000 + 150 = 1,150. No ERP data, customer or
posting. Pinned OASIS UBL 2.1 XSD and C14N1.1 hash; deterministic rebuild
on replay. The local Node subprocess receives only the approved seller
projection and synthetic documents, never credentials, and is not
wired to an actual clearance op. The returned XML candidate verifies
the exact prior invoice identity, hash, counter, prior hash, tax and
QR values and pinned XSD through existing artifact inspector.
Returned XML bytes are decoded and preserved without reserialization;
QR payload is extracted verbatim, never independently generated.
Actual authority signature/profile verification is separate, not inferred
from XSD or QR structural association. Existing
[XMLSec synthetic stamp verifier](stamp-verification.md) remains
synthetic-only; no assumptions about actual authority signature policy,
wire transforms, tag encodings or issuer trust are introduced.

`simulation_clearance_candidate.py` exposes **only** explicitly synthetic
fixture journal execution. The actual authority activation gate always
raises. Exact fixed Simulation clearance path, Basic PCSID auth,
Clearance-Status 1, V2, UUID/invoiceHash/invoice. Separate stable EGS
fixture slot-first + UUID anchor, immutable dispatch and exact response
quarantine, no database transaction spans fixture transport. 200 PASS and
202 WARNING only structural candidates; 208 duplicate remains separately
review-held, not new success. Exact 303 deactivation text is held, no
redirect/reporting fallback; ordinary failure/timeout/auth/429/unknown
schema holds, no retry. 400 rejection candidate kept separate. Original
returned raw JSON and exact Base64-decoded XML are stored privately;
QR only when structurally associated. Immutable response/XML/QR digest
checks deny tampering and replay never re-dispatches. All fiscal
finalization/security/production/reporting flags remain false.

## Actual local tests (synthetic only)

- `test_simulation_pcsid_public_chain.py`: independent OpenSSL strict
  test root+intermediate/leaf, signed current CRLs, wrong pin/missing
  issuer/revoked/expired/wrong-signature denials; actual activation gate
  remains hard-blocked.
- `node tests/zatca-simulation-clearance-document.test.mjs`: next 388
  exact totals/UUID/ICV/PIH, deterministic rebuild, pinned XSD/C14N,
  returned XML/QR/hash exact association and tamper tests. Dummy stamp
  is only structural and never accepted as cryptographic evidence.
- `test_simulation_clearance_candidate.py`: actual synthetic local
  protected CCSID/3 checks/PCSID, independent local chain+CRL, distinct
  post-PCSID backup clone with exact PCSID and earlier records/raw,
  altered backup raw rejected (native LUKS/memlock stubs only synthetic);
  actual offline Node document/returned-artifact verification, strict
  200/202/208/303/unknown and rejection candidates; exact quarantined
  XML/QR bytes, immutable slot and no duplicate, tampered XML hold.
  No actual authority request. Root separate PCSID result and authority
  trust remain operational prerequisites.

Current **actual** Simulation PCSID/issuer trust/clearance readiness is
not established by these synthetic tests. PDF/A-3/customer delivery
remains separately held until official artifact and stamp validation;
existing synthetic PDF/A-3 tests are not clearance evidence.
