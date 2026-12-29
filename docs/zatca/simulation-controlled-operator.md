# Controlled initial Simulation operator probe

**Simulation only, one initial Compliance CSID schema observation.**
This is the operator-controlled path implementing actual native HTTPS
after programmatically checked prerequisites. It does not enable ERP
transmission, production, clearance, accounting, customer delivery or
usable credentials. The existing old preparation CLI issue action and
unbound sender remain denied. The new command below is the only supported
operator probe. It has not been run against ZATCA in development.

## Official candidate and review

See [FATOORA manual p.31](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/Fatoora_Portal_User_Manual_English.pdf#page=31),
the taxpayer's logged-in Simulation endpoints and
[Developer Portal manual pp.27,57](https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/ComplianceEnablementToolbox/Documents/Developer%20Portal%20User%20Manual.pdf#page=27).
These establish the initial *candidate* fixed Simulation compliance
request (Base64 PEM PKCS10, OTP, V2). The Simulation PrintableString
PREZATCA-Code-Signing CSR mapping follows the FATOORA manual; see
[documented CSR discrepancy](simulation-csr-candidate.md).
Live Simulation response schema and authority certificate trust are not
claimed verified. The signed response is not a usable credential.
No production or Sandbox fallback.

## Secure local operator sequence

The operator must prepare the approved profile/CSR on the actual encrypted
LUKS2 vault using the prior [operator preparation instructions](simulation-operator-cli.md).
No company input, PIN, OTP or credential in the chat, source control,
shell arguments or remote runner. Actual local profile, host config and
PIN remain in owner-only LUKS vault files.

1. On a trusted Windows WSL2 host with the operational LUKS2 vault open,
   create an empty owner-only anchor directory on the separate native
   WSL filesystem outside the vault (different device). If not already
   explicitly provisioned, run:
   ```sh
   python3 simulation_live_operator.py anchor-provision /private/anchor /mounted/vault/state
   ```
   Never replace an existing anchor. Keep it separately from the encrypted
   image and its restoration. The anchor contains only nonsecret hashes
   and opaque UUID markers, not company identity or credentials.
2. Prepare the actual CSR once using the prior preparation CLI. Close and
   detach the operational LUKS image before the backup copy. Use owner-only
   native filesystem files, a new backup file path in a private directory.
   ```sh
   python3 simulation_live_operator.py backup-copy /private/closed.img /private/recovery.img
   ```
   If the official distribution cryptsetup-bin executable was extracted
   from an independently verified signed package rather than installed at
   /usr/sbin/cryptsetup, use a separate owner-only local JSON file:
   ```json
   {"cryptsetupPath":"<absolute canonical extracted usr/sbin/cryptsetup>",
    "cryptsetupSha256":"<independently verified executable SHA-256>"}
   ```
   Run the same backup-copy command with
   `--cryptsetup-config /private/verified-cryptsetup.json`.
   The executable must be a native ELF file, canonical basename cryptsetup,
   safely owner-controlled and its exact SHA-256 checked before each fixed
   isLuks operation. No arbitrary command or argument override. The digest
   must come from the verified official package extraction, not from an
   unverified downloaded executable. No system-wide install is performed.
   Default /usr/sbin/cryptsetup is used only if already installed as a
   root-owned safe native executable.
   The command checks source is not a loop-mounted image, verifies LUKS2,
   exclusive copy/fsyncs encrypted bytes, rehashes source and destination,
   checks source still closed, verifies destination LUKS2, creates a
   nonsecret identity/hash receipt adjacent to the backup. Never replace
   or overwrite existing copy or receipt. A failed partial copy must be
   separately reviewed; no automatic overwrite. Same physical disk does
   not protect against disk loss. Future external storage requires separately
   approved secure handling.
3. Reopen operational image normally and independently open the recovery
   copy under a **distinct** mapper/loop device and native mount, read-only.
   The backup hash must remain unchanged. Mount details depend on actual
   host; use the operator's established LUKS open/close workflow, never
   supply passwords in command arguments. Keep the recovery copy separate.
4. Only when the previous checks are ready, obtain ONE actual Simulation
   OTP from the taxpayer portal (not Sandbox or production). It lasts one
   hour. Execute from the trusted local operator terminal:
   ```sh
   python3 simulation_live_operator.py issue /mounted/vault/host.json /mounted/vault/operator.json /private/anchor /mounted/recovery
   ```
   Actual WSL2 kernel identification, fixed Windows PowerShell read-only
   fsutil EncryptPagingFile=1 (plain or exact observed Enabled suffix), registry HibernateEnabled=0 and no hiberfil.sys
   must all succeed. Only the exact expected security output is accepted.
   Operational LUKS2 path/module/private config/token and non-dumpable
   mlockall/no-swap checks must pass. Independent native anchor must match.
   Exact pre-existing archived CSR/EGS/profile/SPKI required; no key or
   CSR generation in issue. Read-only recovery mapper/loop and encrypted
   backup identity/hash must match the exclusive ciphertext-copy receipt.
   Compare exact private inputs/CSR/preparation rows; independently open
   cloned backup token store inside the operational LUKS vault under a
   separately locked subprocess and confirm actual protected key SPKI.
   No plaintext exported outside LUKS. If proof fails, do not consume OTP.
   A nonsecret immutable recovery proof binds backup SHA and exact CSR/SPKI
   to that request ID.

   Type SIMULATION ONLY when asked. Enter OTP in local no-echo getpass
   prompt, never as argument/env/chat. Only cooperative trusted operator,
   interactive TTY, no override flags. Immediately before native HTTPS,
   require durable external marker plus vault dispatch and immutable recovery
   proof; repeat actual Windows, memory and exact recovery image checks.
   Fixed verified TLS HTTPSConnection to Simulation compliance endpoint,
   no redirects/retries, bounded deadlines and response, no production path.

If a response arrives, the exact bounded bytes remain owner-only in vault
quarantine for independent authority schema/certificate review. It is
always HOLD, even if matching public key and current validity. No returned
credential is accepted or made usable. Audit contains only fingerprints,
status and sanitized classification; no token/secret/OTP/raw response.
An unknown outcome, lost response, damaged quarantine, changed anchor or
restored pre-dispatch DB must not generate a new UUID/key or retry. Operator
will obtain separate authoritative review before further standard checks,
PCSID or any credential use.

## Actual local tests vs operational evidence

python3 test_simulation_live_operator.py passed exact Windows output
validation with command fixture, actual exclusive ciphertext fixture copy/
hash with LUKS/losetup checks mocked, actual independently opened cloned
SoftHSM token and SPKI recovery and changed backup CSR denial (LUKS mapping
and child-memory gates stubbed only for the isolated cloud fixture).
Actual protected CSR, immutable preparation, external anchor, durable
dispatch and replay path tested with explicit Windows/host/recovery and
native transport fixtures; no actual authority traffic. Previous actual
loopback TLS tests, eight independent anchor claim processes, rollback
and abrupt process death tests passed. No company Windows host execution
by this code has occurred; operator must actually pass every gate before
the first OTP. Missing WSL interop, privileges for read-only system tools,
LUKS mount mapping, memory lock or independent encrypted recovery is a
blocker, not a reason to bypass a check.

Authority response profile/trust/revocation, usable protected credentials,
subsequent three compliance checks and final clearance remain separately
unverified. Production remains disabled. No claim of official readiness.

Compatibility regression: exact observed Windows output `EncryptPagingFile = 1  (Enabled)` accepted by the anchored case-sensitive pattern; plain 1 accepted; disabled/extra/malformed rejected. Standard WSL2 kernel release shape required. Verified local extracted native cryptsetup reference tests include wrong digest and unsafe permissions denied. No actual Windows command or installed cryptsetup was run in the cloud test.
