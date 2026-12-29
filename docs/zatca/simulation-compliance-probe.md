# Initial Simulation Compliance CSID transport and quarantine candidate

**No live authority dispatch is available in the CLI or native sender.**
The user authorized company Simulation only. This implements actual native
HTTPS request mechanics and durable archived-CSR one-shot observation,
but the live entry remains a hard code hold pending actual operator-host,
recovery and applicable contract/trust review. No real taxpayer input or
live authority request was used. No usable credential or ERP posting.

## Request documentation

- [FATOORA Portal User Manual p.31](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/Fatoora_Portal_User_Manual_English.pdf#page=31)
  and the taxpayer's logged-in Simulation page independently identify the
  host and five paths. Initial operation fixed to POST
  https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation/compliance.
- [Developer Portal User Manual pp.27–28,57](https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/ComplianceEnablementToolbox/Documents/Developer%20Portal%20User%20Manual.pdf#page=27)
  documents CSR/OTP flow and V2 transition. Supplied Sandbox 2.1.0 Swagger
  and actual Sandbox CSID response confirm Base64 complete PEM CSR, OTP
  header, V2, not current Simulation schema acceptance. FATOORA manual
  specifies Simulation PrintableString PREZATCA-Code-Signing template;
  see [documented CSR candidate](simulation-csr-candidate.md) for SEC
  v1.2 Table 1 vs legacy SAN OID discrepancy. These are sufficient to
  implement an initial **candidate** wire request, not waive authority
  certificate association or trust. Sandbox PCSID association failure
  remains a distinct blocker, no fallback.

## Fixed native HTTPS transport

simulation_compliance_probe.py implements native Python HTTPSConnection
with certificate-validating TLS1.2+ context, hostname verification, fixed
DNS hostname/port/path (no URL/IP override), V2 JSON Base64 complete PEM CSR,
six ASCII digit OTP, no Authorization on initial request. No proxy/redirect
handler or automatic retries. 10s socket timeout and Linux main-thread
20s hard signal deadline bound DNS/connect/headers/body; existing alarm
refused. Responses limited to 256 KiB, compressed responses or invalid
declared length rejected. Status bounded, arbitrary remote headers and
exception text not returned/logged. Non-200/400 not interpreted as success.
TLS authenticates the HTTP server, not returned certificate signing trust.

Both native sender and live operator issue hard-deny before reading OTP or
opening a connection. Current CLI issue remains hard-denied. No runtime
flag overrides this. Actual same exchange implementation is tested using
explicit injected loopback connection preserving hostname validation.

## Durable attempt from existing archive

InitialProbe extends the operator preparation DB, separate from ERP state.
It requires committed exact CSR archive, original generation UUID, EGS,
profile hash, provider module/token hashes; re-reads scoped token key,
verifies exact request bytes, signature and expected SPKI digest. Never
creates/replaces key or CSR. Synthetic fixture gate requires exact
SIMULATION ONLY confirmation before OTP; interactive confirmation and
no-echo getpass are not exposed until reviewed activation. One SQLite
immediate transaction checks existing intent and commits immutable dispatch
with exact CSR/SPKI hashes and UTC time before calling exchange. No database
transaction remains open across it. Repeat/restart/uncertain/malformed
response is held without further confirmation, OTP or dispatch. UPDATE,
DELETE, INSERT OR REPLACE on two new tables denied.

Complete bounded raw response preserved byte-for-byte only in new owner-only
quarantine file under private state directory. File and directory fsynced
before observation commit. Response digest/status/allowlisted classification/
certificate fingerprint/hashed numeric requestID only enter immutable
audit. Quarantine may contain credentials: actual operation forbidden outside
independently secured encrypted operator vault. No raw token/OTP/secret/
requestID/CSR/error text in audit/CLI output. No credential returned or
usable. Missing/corrupt quarantine returns integrity hold; missing receipt
returns uncertain hold; no regeneration/replay.

Strict Sandbox-documented nested Base64 candidate X509/SPKI/validity
validation reuses previous journal classifier. Exact match remains
LOCAL_CERTIFICATE_CANDIDATE_KEY_MATCHED_HOLD. Simulation schema, authority
trust and revocation remain unverified. All other outcomes held.

Actual operator host must be independently verified for encrypted disk,
locked/non-dumpable memory, credential quarantine recovery/rollback policy;
test container success does not prove that. Review current Simulation
contract and certificate trust/revocation before using credentials; initial
one-shot observation requires secure custody and rollback-resistant dispatch
anchor. Do not consume one-hour OTP while host offline or before checks.
No real company details in GitHub runner or chat.

## Measured local evidence

- python3 test_simulation_compliance_probe.py passed actual protected CSR
  archive, confirmation/OTP gate, one durable fixture dispatch, synthetic
  matched X509 quarantined exact bytes, SQL immutability, audit excludes
  credential/OTP/CSR/raw requestID, replay, missing quarantine held.
  Actual child process os._exit(99) after committed dispatch and independent
  subprocess restart verified no retry. Native sender and live issue blocked.
  Real TLS over loopback with temporary fictional CA trusted only by injected
  test context, exact official TLS hostname retained, native HTTPS stack
  verified method/body/path/V2; redirect/oversize held, untrusted CA refused.
  No actual authority DNS or outbound requests. Temporary synthetic
  archive/token/quarantine deleted on fixture exit.
- python3 test_simulation_operator_cli.py and
  python3 test_simulation_operator_journal.py passed previous tests including
  actual zero-memory-lock allowance denial, non-LUKS cloud gate denied,
  protected archive, eight concurrent one-shot synthetic attempts.
  Pinned native SoftHSM2 and cryptography deps from verified cache.

No authority submission, live credential, company input or production activation.
