# Independent nonsecret initial Simulation dispatch anchor

This is an isolated operator-fixture control, not live ZATCA onboarding.
Native HTTPS sender and operator live issue remain inaccessible. It detects
rollback of the encrypted vault **while the separate anchor is retained**.

## Setup/ownership

Create a new empty owner-only directory (0700) on a **separate native Linux
filesystem** outside the encrypted vault and all vault backups. The
directory must already exist, be canonical, and not be inside or contain the
vault state directory. Production-like opening/provisioning verifies a
different device and native ext4/xfs/btrfs filesystem. Same-device is allowed
only for explicit synthetic isolated tests; no live dispatch entry. The
host operator must retain this directory separately from any vault restore
or replacement. Do not use volatile/tmp storage, a generic reversible backup
snapshot, or a synchronized directory with unpredictable fsync semantics.
No actual company host directory has been created or tested here.

The private Python DispatchAnchor.provision operation explicitly initializes
an empty anchor directory with a random opaque UUID, owner-only file,
fsync file and directory. Opening never provisions or repairs. Exact anchor
identity hash binds in an immutable separate row of the vault preparation DB.
An existing unbound dispatch is held; a changed/replaced identity fails
closed. Only explicit trusted operator provisioning is intended, not a
per-request or automatic operation. No company identity or secret is needed.

## Commitment and dispatch order

Before the existing exact archived-CSR verification dispatch, candidate
commitment holds only opaque generation UUID and SHA-256 fingerprints:
hashed EGS identifier, exact CSR and SPKI, module, token serial, profile and
anchor identity. No raw company fields, VAT, PIN, OTP, raw CSR, certificate,
token, secret or response. A canonical marker is stored in two owner-only
files, one keyed by UUID and one by EGS hash. Both are created using
O_EXCL/O_NOFOLLOW relative to a verified owner-only directory descriptor,
then fsync each file and directory before the vault dispatch marker is
committed or the sender can be invoked. Marker input names and bytes are
verified against canonical commitment, not arbitrary paths.

Two exclusive creations are deliberately not an all-or-nothing filesystem
operation. Any crash between them leaves a partial marker which is a
permanent HOLD; no marker deletion, replacement, repair or resend by this
component. A concurrent claimant cannot pass both exclusive creations.
Same EGS with new UUID or same UUID with changed scope/CSR/fingerprint
fails closed. If vault dispatch already exists, both exact markers must
match, otherwise integrity HOLD. If vault dispatch is absent but either
marker exists, external dispatch HOLD before requesting confirmation or
OTP. A lost or corrupted anchor sentinel, symlink, hardlink, wrong owner/
permissions or noncanonical marker also holds. A new anchor identity must
not replace the bound one.

The anchor does not prove the remote result; keep the existing private
response quarantine and candidate trust gate. Never infer authority
clearance from a local marker. Local software cannot guard against a
compromised root/host owner, deleting/restoring both independent stores,
or operator intentionally bypassing the code. This is not a third-party
trusted timestamp or hardware counter. Actual backup/recovery policy must
retain the current independent anchor and never silently replace it.
A filesystem root compromise or simultaneous rollback of both stores
remains a blocker. Live company Simulation dispatch remains disabled
pending actual operator-host review and authority contract/trust evidence.

## Actual measured isolated evidence

- python3 test_simulation_dispatch_anchor.py: eight independent child
  processes contend for the exact marker, one CLAIMED and seven HELD.
  Same EGS new UUID held, unsafe arbitrary path rejected, partial/missing
  marker and missing identity denied. Same device outside explicit fixture
  mode rejected; no company host mount claim.
- python3 test_simulation_compliance_probe.py: actual protected token and
  archived CSR fixture; copy pre-dispatch vault SQLite bytes, dispatch,
  restore that pre-dispatch backup while retaining independent anchor.
  Restored DB cannot invoke sender/OTP again; alternate anchor identity
  refused. Anchor files scanned for synthetic EGS/organization/OTP/
  certificate token/raw CSR/secret; absent. Actual abrupt child crash after
  first fsynced external marker and before vault dispatch, independent
  restart holds. Real child crash after committed dispatch similarly held.
  Existing exact replay, raw quarantine integrity/sensitive audit tests,
  actual loopback TLS and native live denial PASS.
- python3 test_simulation_operator_cli.py: existing protected archive,
  immutable SQL, configuration, non-LUKS and memory-lock refusal,
  bounded fixture tests PASS.

No actual authority traffic, company data, OTP or production activation.
