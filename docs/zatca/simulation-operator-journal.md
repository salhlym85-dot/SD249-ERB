# Simulation initial Compliance CSID — offline operator journal

This is an isolated **synthetic fixture only** initial onboarding adapter, not
a live service. No network client, production route, OTP terminal prompt,
company input, authority credential storage or actual Simulation operation is
included. The subsequent three standard-document checks and PCSID are not
enabled or faked. The user has approved Simulation only; that approval does
not remove technical security gates.

## Documented candidate envelope

The [FATOORA Portal User Manual p.31](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/Fatoora_Portal_User_Manual_English.pdf#page=31)
lists the separate Simulation API paths (also observed in the taxpayer's
logged-in Simulation portal). Initial operation is fixed to
`POST https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation/compliance`.
The [Developer Portal manual pp.27,57](https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/ComplianceEnablementToolbox/Documents/Developer%20Portal%20User%20Manual.pdf#page=27)
and supplied Sandbox 2.1.0 compliance_csid.pdf document OTP, V2, and Base64
of complete PEM CSR. Actual current **Simulation** request/response
schema remains independently unverified. The prior actual Sandbox success
returned an X509 nested Base64 token and errors:null; the later Sandbox
PCSID public-key association failed. Neither is evidence of Simulation
acceptance. A response candidate with the documented narrow nested Base64
shape is inspected; everything else is held, never treated as authority
success. No fallback, redirect, automatic retry or replacement.

## Scope and journal

- `SimulationJournal(directory, isolated_test=True, fixture=...)` only;
  no default transport. The trusted synthetic fixture receives the fixed
  URL/method/headers and exact CSR body. The request repr excludes headers
  and body; the callback must not log them. OTP callback is intentionally a
  synthetic fixture, not the future secure no-echo operator prompt.
- First reserve a matching protected token-generated and independently
  verified signed CSR. The generation UUID and key handle must correspond
  in the same Simulation EGS scope. The prior strict synthetic CSR profile
  validator is mandatory. The journal stores EGS/request UUID, exact DER
  CSR and SPKI SHA-256, token serial hash, native provider module hash, UTC
  reservation/dispatch/observation timestamps. It never stores CSR bytes,
  profile, OTP, binarySecurityToken, secret, raw remote requestID, remote
  message, private key or PIN. Preserve exact approved public CSR bytes
  separately in protected operator storage for any later authorized work.
- One immutable intent per EGS, with unique generation UUID. Reserve/reopen
  same verified intent is safe; changed profile, newly signed bytes, changed
  token/module/key or another request for same scope is refused. The
  existing key must still be accessible for verification; no regenerate.
- Dispatch marker is committed in a single SQLite immediate transaction
  after checking exact intent and synthetic OTP format, **before** calling
  the fixture. No DB transaction remains open across that fixture. Other
  attempts read the durable marker and do not read OTP or dispatch again.
  If process exits or response is lost, state is permanently held as
  uncertain in this component. No automatic reconciliation or deletion.
- Owner-only state directory and DB, SQLite foreign keys and synchronous
  FULL, immutable triggers for UPDATE/DELETE and INSERT OR REPLACE on all
  three tables. This protects cooperating application processes, not an
  administrator with unrestricted disk/root access or copied/stale database.
  Operational independent recovery anchors and encrypted persistent disk
  remain required.
- Strict response candidate only: HTTP200, numeric positive request ID <=
  JS safe integer, ISSUED, nonempty ASCII secret, documented nested canonical
  Base64 certificate, optional observed errors:null with no unexpected
  fields, exact DER X509, secp256k1 and matching independent public SPKI,
  current validity. Store only public cert SHA-256, validity dates, remote
  requestID SHA-256 and status. Even exact matching candidate is permanently
  `LOCAL_CERTIFICATE_CANDIDATE_KEY_MATCHED_HOLD`, no usable credential
  returned or official trust claim. Wrong key, expired, malformed, unknown
  schema, non-200 and transport exception all remain explicit hold. A real
  CA trust/revocation procedure has not been implemented by this fixture.

## Measured local tests

On pinned SoftHSM2 2.6.1-3, python-pkcs11 0.10.1, asn1crypto 1.5.1 and
cryptography 50.0.0 using the verified cached packages:

- `python3 test_simulation_operator_journal.py`: actual scoped protected
  key/CSR, actual synthetic X509 response matching SPKI, exact reserved
  bytes, one dispatch, reopen/replay, denial of changed or replaced intent,
  wrong key/expired/malformed/unknown fields/timeout/400 hold; real child
  `os._exit(99)` after committed dispatch and independent subprocess restart
  hold; eight concurrent attempts with seven denied further dispatch and
  only one fixture invocation. SQL UPDATE/DELETE/INSERT OR REPLACE rejected
  for each table. Tested persisted DB bytes exclude OTP/secret/token/CSR/
  raw remote requestID.
- `python3 test_simulation_csr_candidate.py` and
  `python3 test_provider.py` pass, including 20 CSR negative cases,
  nonexportability, restart, and 24 native concurrent child operations.

No official request, no real credential or company input. No current
Simulation response-schema claim, no official certificate acceptance,
no production activation. Future operational integration must enforce the
actual encrypted host and secure no-echo OTP input, strict current
environment-specific contract, persistent protected credential custody,
trust/CRL/OCSP evidence and recovery policy before consuming real OTP.
