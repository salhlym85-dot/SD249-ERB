# Local mutual TLS protected-provider bridge (29 December 2026)

**Local operational-interface rehearsal only.** This is not an official signing provider or deployed endpoint, and cannot send invoices or issue actual ZATCA CSIDs. It is disabled without explicit local opt-in; listener is always 127.0.0.1, never 0.0.0.0/public. No production ERP route, Worker config/binding upload, Cloudflare tunnel, external host, OTP or certificate credential has been enabled. No paid infrastructure.

## Fixed proof interface and authorization

`tools/zatca/pkcs11-provider/mtls_bridge.py` runs a maintained aiohttp HTTP stack over Python/OpenSSL mutual TLS (minimum TLS 1.2). The trusted host supplies a client CA, server certificate/key and explicit plans. TLS requires a CA-valid client certificate; the handler independently pins the SHA-256 of the **exact leaf DER**, then requires the planned environment, EGS identifier and UUIDv4 request ID for that pin. No proxy/client identity headers are trusted. Only one unique approved UUID per scope is allowed; the client cannot choose a different request ID, production environment, arbitrary key handle, subject, digest, or algorithm.

`POST /v1/local-csr-proof` accepts exactly JSON `environment`, `egsId`, `requestId`. The body limit is 2 KiB, with an exact Content-Length required, no compressed/chunked input or duplicate fields, bounded header/body handling and one active proof operation. All other paths/methods fail closed. Errors are generic 400/403/404/503 codes; no PIN, certificate credentials, headers, request body, key handles or stack traces in application/access logs. TLS private keys remain owner-only files; PKCS#11 user PIN is referenced by owner-only file and read through the existing protected descriptor helper. No secret is in config, argv, response or receipt.

One predefined generic **SYNTHETIC NON-ZATCA CSR**, with no SAN/template profile, is signed internally by the scoped PKCS#11 token. This is not an arbitrary signing oracle. The exact public CSR (Base64 complete PEM), public DER SPKI, SHA-256 digests, scope and UUID are returned in a strictly defined `LOCAL_GENERIC_CSR_PROOF_ONLY` response. Official profile and production flags are always false. The private subject key never leaves the token. The host validates the exact fixed signed CSR with maintained ASN.1 / cryptography and matches the independently re-read token public key.

The private host state directory has a separate owner-only database and file lock. A unique immutable request is committed **before** key generation, bound to scope, exact client fingerprint, token serial fingerprint and native module SHA-256. One immutable receipt is committed **before** any success response. Recovery of an interrupted start uses the same deterministic protected request key and refuses incomplete token pairs; a completed request re-reads its exact token handle and returns byte-identical public proof only after checking its fixed CSR, signature, SPKI and stored digests. A lost finished key, changed token/module/request/client identity, new request for the same scope, or corrupt proof fails closed; no automatic key regeneration or rollover. The receipt contains public CSR/SPKI and a private-host opaque key reference, not certificate credentials or private key bytes. Disk and token backup/recovery must be coordinated operationally; the immutable SQLite records do not defeat a compromised/root host.

The separate `tools/zatca/protected-provider-client.mjs` reference consumer is itself disabled unless explicitly enabled for an isolated test. The trusted configuration supplies an exact HTTPS origin, fixed plan and injected outbound mTLS `binding.fetch`; no plain fetch fallback, runtime URL override, redirects or retries. It bounds JSON response (32 KiB), validates exact schema, scope and hashes; timeout/disconnect stays unknown and denial/busy stays explicitly unavailable. It deliberately does **not** claim Worker-native secp256k1 signature verification or protected-provider attestation. The actual Node mTLS shim test independently invokes the existing Node/OpenSSL CSR verifier, but no Cloudflare mTLS binding/certificate is configured or verified. No production module imports this reference client.

## Explicit operator startup (local only)

The standalone entrypoint validates exact tested dependency versions, an owner-only configuration file, SHA-256 of the configured native module, separate environment token serials/PIN file references and owner-only TLS private key. It starts only with explicit `--enable-local-proof`. No external bind address option is provided. Example configuration structure (placeholders only, do not use as real credentials):

```json
{
  "module": "/verified/path/libsofthsm2.so",
  "moduleSha256": "<verified module SHA-256>",
  "lockDirectory": "/private/provider/locks",
  "stateDirectory": "/private/provider/local-proof",
  "caCertificate": "/private/tls/client-ca.pem",
  "serverCertificate": "/private/tls/server.pem",
  "serverKey": "/private/tls/server.key",
  "port": 8443,
  "tokens": {
    "sandbox": {"tokenSerialHex": "<actual isolated token serial hex>", "pinFile": "/private/provider/sandbox.pin"}
  },
  "plans": [
    {"environment": "sandbox", "egsId": "<approved isolated EGS>", "requestId": "<approved UUIDv4>", "clientFingerprint": "<approved client leaf DER SHA-256>"}
  ]
}
```

Use an existing verified provider installation, secure owner-only files and directories, and explicitly approved isolated test identity. Start with `python run_local_bridge.py --enable-local-proof /private/local-bridge.json`. Without the flag, it exits before reading config/opening any socket. The launcher prints only the local listening address and sanitized startup failure; SIGINT/SIGTERM shut it down. Port 0 is allowed for isolated tests, not a public listener. No config or actual secrets are committed.

## Measured evidence

- Exact existing verified dependencies: Python 3.12.16, SoftHSM2 2.6.1-3, python-pkcs11 0.10.1 and asn1crypto 1.5.1 hash-locked as previously documented; native libsofthsm2.so SHA-256 `f2c19104e9b4b52681f224e07ff35b02982cde2ddac5c5afc851e37262f753fd`. Existing cloud runtime aiohttp 3.14.5 and cryptography 50.0.0, OpenSSL 3.5.10 and Node 24.24.0. No extra package downloads for this task. The launcher checks exact versions; **operational deployment still requires independently verified dependency hashes/lockfile and maintained security update policy** for full runtime including aiohttp/cryptography and their transitive dependencies.
- `test_mtls_bridge.py` real loopback TLS + SoftHSM2 + SQLite: three final complete runs passed; an independent three-run repeat passed after adding explicit SQL INSERT OR REPLACE guards on both request and receipt tables. The current source therefore also proves three fresh runs deny direct SQL replacement. Missing/foreign client cert, wrong server CA, valid unpinned leaf, spoofed identity header, wrong EGS/environment/request UUID, arbitrary digest/subject, unapproved route, oversized/duplicate JSON denied without token operation. Eight concurrent requests to one plan return exact idempotent proof or bounded busy, separate Sandbox/simulation keys, interrupted generation recovered deterministically, exact completed proof after host restart, immutable receipt including direct INSERT OR REPLACE denial, deliberately removed synthetic finished key fails closed without regeneration, removed cert pin denied after restart. Synthetic token/TLS keys/DB cleaned up.
- `test_mtls_client.mjs` is called by the preceding actual test: Node mutual-TLS adapter implements binding.fetch contract to the local live server; exact proof digests match, existing native signature verifier passes, malformed/wrong-scope/official-success/redirect/timeout and oversized responses fail closed. This is not an actual uploaded Cloudflare certificate or Workerd outbound mTLS proof. Initial adapter test failed because the isolated worktree lacked @xmldom/xmldom; direct dependency check and authorized pinned Node dependency link restored it, final three full runs passed.
- Actual standalone operator subprocess: missing flag exits, unsafe config mode and incorrect module hash fail before listening, authorized local startup uses private PIN file reference and existing deterministic proof, unapproved client denied, clean termination. Existing provider/CSR/bound onboarding native tests and three focused Node CSR/API/HTTP regressions also passed. No application source changed and no authority requests occurred.

Run on a verified isolated Linux host:

```sh
cd tools/zatca/pkcs11-provider
# Environment uses the already verified pinned Python and SoftHSM dependencies.
python test_mtls_bridge.py
python test_provider.py
python test_csr.py
python test_bound_onboarding.py
```

## Remaining operational gates before any actual authority integration

1. A trusted dedicated Linux host with secure persistent storage, protected PIN/token custody, coherent backup/restore and shared lock directory for all cooperating processes. No approved always-on host or operational credential recovery has been demonstrated. SoftHSM API nonexportability is not physical hardware certification. A host may use already available user infrastructure if approved; free Cloudflare plan limits and hosting availability must be verified before any real deployment.
2. [Cloudflare outbound mTLS documentation](https://developers.cloudflare.com/workers/runtime-apis/bindings/mtls/) describes an mTLS certificate binding using its fetch interface, with requests to non-Cloudflare-proxied origins (not a proxied zone). An approved direct DNS TLS origin, server hostname trust, firewall/egress rules, certificate creation/upload through authorized secure workflow, binding scope, and actual end-to-end test are **not configured or verified**. Do not publish this local listener, add a proxy that trusts forwarded identity headers, or upload a certificate/private TLS key to source control. No paid host/service is authorized.
3. Operational certificate validity, revocation and rotation: TLS validates chain/validity and explicit leaf pin; this test proves pin removal after controlled restart only, not automatic CRL/OCSP or live revocation. Approved CA lifecycle, short-lived client certs, trust rotation and revocation propagation, draining/stopping all instances on removal, immutable security auditing and restricted operator role are still required. Changing pinned identity or token intentionally requires a separately reviewed reconciliation/rotation procedure; no silent replacement of an existing proof.
4. Host supervision and rate/connection controls: current local server bounds request body, fields, idle keepalive, public output and shared state-lock wait (2 seconds), permits one active proof and never retries native PIN/login/signing; native call may outlive client timeout and current Worker binding request cancellation semantics were not verified. Use approved process timeout/supervision and firewall/handshake/header-rate controls for an actual origin. A timeout is not authority rejection and never authorizes new request ID/key; repeat only same approved ID in this local proof interface.
5. Official current environment-specific CSR profile and successful standard-compliance schema remain unresolved; the bridge signs only generic non-ZATCA subject bytes. Do not submit its proof to ZATCA. Protected provider key provenance, official API credentials, official Sandbox/simulation acceptance and production activation require separate verified work. No authoritative results are simulated as real.

## Read-only Simulation host prerequisite diagnostic (29 December 2026)

Faisal authorized Simulation only; production remains disabled. The official
[FATOORA user manual, p17–20](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/Fatoora_Portal_User_Manual_English.pdf#page=17)
requires the taxpayer portal and a short-lived OTP, and [p31](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/Fatoora_Portal_User_Manual_English.pdf#page=31)
specifies the five Simulation API URLs and the PrintableString
`PREZATCA-Code-Signing` template. This does not settle the exact SAN wire
profile or current Simulation API response schemas. The existing Developer
Sandbox response evidence does not establish Simulation acceptance.

Before generating an OTP, an authorized administrator may run the separate,
**read-only** Linux/WSL2 diagnostic below on the eventual dedicated host.
It requires an existing owner-only absolute configuration and distinct
private token, lock and state directories. It does not install packages,
create tokens/keys, read any PIN content, send a request or enable a service.
Use the independently verified native module digest, not a digest obtained
from an untrusted module. Paths and values below are placeholders only.

```json
{
  "environment": "simulation",
  "hostRoot": "/home/operator/private-simulation",
  "stateDirectory": "/home/operator/private-simulation/state",
  "lockDirectory": "/home/operator/private-simulation/locks",
  "tokenDirectory": "/home/operator/private-simulation/tokens",
  "module": "/verified/path/libsofthsm2.so",
  "moduleSha256": "<independently verified SHA-256>",
  "tokenSerialHex": "<isolated simulation token reference>",
  "pinFile": "/home/operator/private-simulation/provider.pin"
}
```

Owner-only file modes (0600), distinct owner-only directory modes (0700),
non-aliased paths and native Linux filesystem (ext4/XFS/Btrfs) are prerequisites.
A WSL-mounted Windows filesystem, tmpfs, overlay, symlink, hard link, unsafe
permission, wrong module digest, duplicated JSON field, unknown setting, or
non-Simulation environment is denied. The config should live inside the
private root, outside runtime subdirectories. Do not put it or PINs in Git.
Run `python3 -B tools/zatca/pkcs11-provider/simulation_host_preflight.py
/absolute/private/host.json` from the source checkout.

A `HOST_PREREQUISITES_CHECKED` result is **not** host readiness. The output
explicitly leaves host persistence, disk encryption, backup/recovery,
protected key access, official profile, OTP entry and transmission unverified
or disabled. The diagnostic cannot establish actual storage retention or
the authenticity of a module merely from a matching operator-provided digest.
A trusted operator must subsequently verify these and the actual private
token store configuration. If no approved host is available, this step is
BLOCKED, regardless of synthetic local checks. No company data, certificate,
OTP or credential is required by these checks. Run
`node tests/zatca-simulation-host-preflight.test.cjs` on Linux for regression
coverage; the test explicitly distinguishes simulated mount conditions from
the real host's observed filesystem.
