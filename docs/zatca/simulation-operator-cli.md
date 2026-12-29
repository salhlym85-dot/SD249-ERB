# Protected local Simulation operator preparation (candidate)

**No live authority dispatch is reachable.** The local CLI below prepares
and archives an independently verified CSR on an encrypted operator vault.
It does not consume an OTP or accept/store ZATCA credentials. `issue`
is a hard-coded hold before host/profile/PIN/OTP access. No runtime flag
can lift that hold. Actual Simulation authority profile/schema, trust,
revocation and durable credential recovery must be reviewed first.
Production is always disabled. No actual company input has been used in tests.

## Operator-controlled private input

See [Simulation CSR candidate](simulation-csr-candidate.md) and the official
[FATOORA manual p.31](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/Fatoora_Portal_User_Manual_English.pdf#page=31)
for separate Simulation template `ASN1:PRINTABLESTRING:PREZATCA-Code-Signing`
and endpoints. The legacy directoryName OIDs (DPM p.81/92) remain a
documentary candidate; SEC v1.2 Table 1 contains the documented OID
discrepancy. No current authority acceptance claim.

Use the existing exact owner-only `simulation_host_preflight.py` config
schema. A separate local owner-only JSON config in the same LUKS2 vault
contains exactly these fields (placeholders only):
```json
{
  "environment": "simulation",
  "egsId": "<approved unique EGS name>",
  "requestId": "<UUIDv4, fixed forever for this generation>",
  "softhsmConfig": "<absolute local private SoftHSM configuration path>",
  "profile": {
    "commonName": "<exact EGS name>",
    "manufacturer": "<solution manufacturer>",
    "model": "<solution version>",
    "serial": "<unique serial>",
    "organizationIdentifier": "<Saudi VAT number>",
    "organizationalUnit": "<registered branch or group member TIN>",
    "organizationName": "<official company name>",
    "country": "SA",
    "functionality": "1000",
    "location": "<EGS location>",
    "industry": "<activity>"
  }
}
```

The exact parsed SoftHSM config must bind `directories.tokendir` to the
validated private token directory, `objectstore.backend = file`,
`log.level = ERROR`, `slots.removable = false`. No repeated/extra directives
or alternatives. Existing host config verifies distinct private directories,
owner-only files, no symlink/hardlink, native module hash and native filesystem.
The new CLI additionally requires ALL vault inputs/runtime locations on the
same observed native mount and the actual dm device's
`/sys/dev/block/<major:minor>/dm/uuid` beginning with CRYPT-LUKS2 and a
32-hex device UUID. Unknown/unavailable metadata fails closed; no claim that
this verifies the underlying Windows OS pagefile/hibernation settings,
root-host trust, physical hardware certification or independent backups.
Core dumps are disabled, Linux PR_SET_DUMPABLE=0 is enforced,
and `mlockall(MCL_CURRENT|MCL_FUTURE)` must succeed with observed positive
VmLck and zero VmSwap before PIN/token access. A failed memory lock is a
blocker, not a reason to fall back to unprotected operation. Local operator
must ensure the underlying host is secured; actual memory and LUKS gate
have not been demonstrated on the company computer by this code.

Only run under approved local operator custody, with verified pinned
dependencies and encrypted persistent vault; no real values entered into
chat, Git, shell arguments or remote runners. The CLI receives only local
private config **paths**, never PIN/OTP/credentials:
```sh
python3 simulation_operator_cli.py prepare /private/host.json /private/operator.json
```

The preparation is additive and separate from ERP/fiscal sequencing. It
commits one immutable profile hash, request UUID, EGS, token hash and module
hash before key generation; existing protected provider generation is
deterministically scoped. Commits exact SPKI digest before CSR signing.
Stores the exact DER CSR in a new owner-only vault file named by the
generation UUID, fsyncs file and directory before immutable CSR digest
receipt. A restart re-reads the exact key and validates CSR signature and
profile. An interrupted final receipt may adopt an existing verified CSR
without resigning. Missing previously archived CSR, changed profile,
new request for same EGS, mismatched key or corrupt bytes refuses;
no automatic replacement. No CSR/profile bytes in audit DB; archive is
private because it contains company identity. No key bytes or credentials
are exposed; no CSR printed. Local SQL protections are for cooperating
processes, not immutable against a compromised host or database rollback.

## Future initial Compliance CSID step

The existing isolated [operator journal](simulation-operator-journal.md)
proves single dispatch, crash/unknown hold, strict candidate certificate
association and expiry using synthetic fixtures only. No actual certificate
custody is implemented. This CLI deliberately does **not** wire a live
initial CSID request to that journal or fabricate an official result.
It has a no-echo local TTY OTP reader (unreachable from CLI) as a future
component; rejects non-TTY or getpass fallback and accepts six ASCII digits
only. No shell/environment/argument/remote runner entry.

The separate bounded POST candidate has no default/live network factory:
explicit injected connection fixture only. It supplies a certificate-verifying
TLS 1.2+ context, exact official Simulation host/port and path
`/e-invoicing/simulation/compliance`, V2, no redirects, exact Base64 PEM CSR,
20s response deadline / 10s connection timeout, 256 KiB bound, JSON duplicate
field rejection, no automatic retries. It is not connected to CLI. Do not
substitute a real network connection. Before actual approved initial
registration, independently verify Simulation response contract,
protected on-host credential custody/retention and official trust root/
revocation; wire reviewed live transport to exact durable dispatch and
explicit authorized operator entry. If any gate is unverified: hold.
Never submit a real OTP to Sandbox or production.

## Measured isolated tests

Pinned actual SoftHSM2 and Python PKCS#11, asn1crypto and OpenSSL-backed
cryptography dependencies from earlier verified cache. Commands:

- `python3 test_simulation_operator_cli.py`: actual private host and profile
  path/config validation, exact module hash, real synthetic token; LUKS/
  memory gates explicitly stubbed only for this config subtest. Actual
  non-LUKS cloud rejected. Actual token protected CSR archive/replay,
  SQL protections, changed/replaced/missing archive denied; interrupted
  final receipt recovers exact archived bytes. CLI `issue` refused before
  host or OTP read. Injected HTTPS connection verifies fixed host/path,
  TLS context, exact Base64 PEM body, duplicate JSON, oversize and redirect
  held. No actual network.
- `python3 test_simulation_csr_candidate.py`: passed 20 prior negative
  cases, Arabic, exact OIDs, independent verification, nonexportability.
- `python3 test_simulation_operator_journal.py`: passed one fixture
  dispatch, actual abrupt subprocess exit/restart, eight attempts with
  one dispatch, certificate key/validity and unknown statuses held, no
  persisted credential/OTP/CSR bytes/raw requestID in journal.

No actual company host gate claim; no actual onboarding or OTP used; no
official readiness or live Simulation/production activation.
