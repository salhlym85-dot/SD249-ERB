# النسخ الاحتياطي الشهري المشفر / Monthly encrypted backup

## State and activation

The implementation is intentionally **disabled by default**. The production
Wrangler configuration does not set `MONTHLY_BACKUP_V2_ENABLED=1`.
Do not enable this deployment variable until an administrator has chosen a
destination and separate recovery-key storage, reviewed actual company storage
metadata, run the Windows proof on that device, and passed an independently
reviewed staged recovery and operation-specific regression. A local test passing
does not verify the live installation.

The Saudi calendar month's cutoff is the following month's first day at
00:00 Asia/Riyadh (21:00 UTC on the last day). A Durable Object alarm captures
without a browser/Windows device. The first authenticated business mutation
after the cutoff checks/captures before applying the write. A delayed alarm
records the actual capture time and lateness; it never claims historical exact
capture. An outage spanning months is visible as overdue; a later attempt is a
late checkpoint and not a reconstruction of missed history. Recovery of a
failed capture is retried daily; it never silently skips records or prevents an
ordinary business write merely because the backup failed.

## Scope

The package is a consistent, transaction-scoped recovery dataset: authoritative
current ERP revision and schema, all active historical year archives and their
referenced financial records, accounting ledger, invoices, bills, receipts,
customers, suppliers, payments, employee records, approvals and signatures,
request files, discussions and their persisted files, document events, security
audit, and fiscal documents/artifacts/state/sequences/checkpoint-related rows.
All references and active archive dependencies must be present. Persistent
future tables unknown to the allowlist prevent capture instead of being silently
omitted.

Normal superseded edit-revision snapshots are retained by the existing ERP
history mechanism, not replicated monthly. Uncommitted uploads, expired sessions,
temporary login counters, notification private keys/subscriptions, call/presence
exchange state and previous backup artifacts are excluded. User identity and
permissions are present, but passwords/hashes are not. ZATCA certificates
include nonsecret metadata, never protected key or credential handles; actual
private keys, CSID credentials, OTPs and external protected keystore recovery
require a separate authorized vault recovery process.

Stored report collections and configurations are preserved. Trial balance, VAT
reports, receivable/payable statements and invoice totals are derived, not
invented as report PDFs; the isolated test reconstructs primary data and
compares the ledger, VAT, customer/vendor balances and invoice/bill totals.
Automatically generated PDF/CSV archives of each report are not included for
reports that the existing system never persisted.

## Protection and limits

The server groups many small records into bounded 256 KiB NDJSON frames (large rows isolated), compresses and seals them with AES-256-GCM, distinct nonces and
month/index associated data. RSA-OAEP-SHA256 wraps the ephemeral key to the
registered RSA-3072/4096 recipient. Large immutable current inline/external
files are pinned by exact SHA-256 rather than duplicated. Every delivery of a
pinned part has a fresh RSA-OAEP/AES-GCM recipient-bound envelope, including
month, part index, SHA-256, size, and recipient fingerprint. A stolen bearer
alone cannot decrypt it. The local runner seals pinned plaintext immediately
into the monthly encryption format, never writing plaintext to disk.

A package that exceeds the metadata ceiling of 128 MiB, fails another
integrity check, or would violate the conservative 850 MiB database safety
ceiling is **not** marked captured. This is not a truncation policy; referenced
file bytes are represented by immutable pins and independently verified at
delivery. SQL transactions roll back incomplete capture. The local actual Workerd volume scenario verified 10,000 invoices, 10,000 balanced journals, 10,002 security rows and 10,000 document events in 17 encrypted frames; manifest 4,389 bytes, ciphertext 226,902 bytes, live seed 4,215,578 bytes; observed local save 352 ms and capture 242 ms. These local numbers are not production CPU/quota guarantees. Free-tier SQL size, CPU time and memory still impose real limits; review actual storage and a
synthetic worst-case scenario before activation. See official
[Durable Object limits](https://developers.cloudflare.com/durable-objects/platform/limits/),
[alarms](https://developers.cloudflare.com/durable-objects/api/alarms/) and
[SQLite storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).

No automatic deletion of monthly exports. Pinned source parts remain protected
while a temporary server copy is present, even after normal file cleanup.
The current ERP revision is copied rather than pinning old history revisions; exclusively pinned unreferenced bytes are excluded from the ordinary edit-history budget,
so normal revision pruning can continue. Once an independent second external
copy is verified, a separate reviewed administrator action may release the
temporary server ciphertext/pins, retaining the immutable manifest and receipt.
This cannot delete external backups or primary business records. Do not release
server evidence while only one local copy exists. Released packages cannot be
downloaded from the server.

## Windows one-time enrollment (do not start with real data until approved)

Use Node.js supported by this project on the intended Windows user account.
From the reviewed repository folder:

1. Run `node tools/windows-backup/recipient.mjs setup https://YOUR-ERP-HOST`.
   Pick the authorized backup folder, then a separate recovery-key folder.
   Windows DPAPI CurrentUser protects the local recipient token/private-key
   configuration. Enter a strong separate recovery passphrase when prompted;
   a scrypt/AES-GCM protected PKCS#8 recovery key is created in the separate destination,
   independently verified at setup. Keep that passphrase/key separately,
   preferably with an additional offline copy. Never send them to support.
2. The recipient prints only the path to public enrollment JSON. Paste only
   the public key and token hash from that JSON into Settings > Company archive
   > Monthly encrypted backup. This is public registration data, not a private
   key, credential, token, or OTP.
3. Run `node tools/windows-backup/recipient.mjs prove`. This decrypts the
   recipient challenge and proves a real encrypted folder read/write probe.
   An administrator explicitly activates the monthly schedule after inspection.
4. From the same Windows account run the reviewed
   `tools/windows-backup/install-schedule.ps1` to register a daily/logon
   catch-up task. It runs when the approved user session is available. The
   **server** captures independently while the Windows device is off, and
   pending delivery remains visible until the next connection. A permanently
   offline computer cannot receive files.

The runner uses a recipient RSA-PSS signature over the month, key fingerprint,
manifest and receipt hashes, exact counts and status. A bearer alone cannot forge verification. Fresh server challenges are signed for every health event; an old authentic receipt cannot erase a later failure. Server release requires a recent verified health proof and no unresolved failure. It periodically reopens retained local packages at least
monthly and reports missing/corrupt packages through a signed durable failure
record; an unsuccessful check returns a nonzero status.
If the Windows recipient is lost before delivery, the separate encrypted key
can be recovered and the same key identity re-enrolled with a fresh token; old
token revocation is required. Key identity rotation while any monthly evidence
exists is deliberately blocked until a reviewed multi-key migration is implemented.

The runner checks the server manifest anchor and all row counts, authenticates
every encrypted part and pinned byte, writes atomically to a named month/revision
directory, reopens and verifies it before submitting an idempotent receipt.
A recipient receipt means the client reported verified local encrypted content,
not independent live restoration. It does not falsely report a missing or
partially written file as complete. Existing valid packages are never
overwritten; interrupted partial folders retain their evidence for retry.

To recover a package that remains on the server:
`node tools/windows-backup/recipient.mjs recover YYYY-MM`.
To independently verify an existing folder, use the trusted manifest SHA-256
recorded in ERP or separately preserved:
`node tools/windows-backup/recipient.mjs verify PACKAGE_DIRECTORY TRUSTED_MANIFEST_SHA256`.
On a replacement Windows device, independently verify using the separate
encrypted recovery key and its passphrase:
`node tools/windows-backup/recipient.mjs verify-recovery PACKAGE_DIRECTORY KEY_FILE TRUSTED_MANIFEST_SHA256`.
The runner automatically writes a separately signed and encrypted anchor to the separately chosen recovery-key folder and verifies read-back before acknowledging delivery. If the anchor folder is unavailable, delivery remains pending with a signed failure report. The anchor is not a second copy of the entire package. On a replacement device use `read-anchor ANCHOR_FILE RECOVERY_KEY_FILE` to independently recover the manifest SHA. A manifest cannot authorize itself.

The trusted-source utility `node tools/stage-monthly-backup.mjs PACKAGE_FOLDER ENCRYPTED_RECOVERY_KEY TRUSTED_MANIFEST_SHA256` prompts for the offline recovery
passphrase and materializes every allowed captured row into a fresh in-memory
evidence database (never executes backup-supplied SQL). It checks trusted schema
columns, exact row counts, foreign/logical relations, fiscal submitted XML and
artifact hashes and sequence chain, restores the primary checkpoint in a
separate trusted runtime and reports ledger diagnostics based on the ERP VAT
and payable account rules. This is not a runnable restored ERP; credential
reset and an approved fiscal vault restoration remain necessary. The separate `recoverMonthlyRuntime` proof in
`server/monthly-backup-runtime-recovery.mjs` constructs a fresh genuine
application-readable **in-memory** SQLite runtime using only the trusted
application schema. It recreates trusted triggers after importing historical
rows, checks all row counts/digests, foreign keys, allocation sequences,
SQLite integrity and referenced files. It never reuses backed-up user secrets
or manufactures certificate handles: historical accounts are disabled, role
metadata retained, and certificate metadata remains separate pending approved
vault recovery. It mints only one disposable isolated read-only reviewer and
denies mutations and fiscal actions. No listener, deploy, disk output or live
database restore is exposed.

The actual Chromium regression `node tests/monthly-backup-runtime-recovery.test.mjs`
uses independently generated synthetic business data created with the real ERP:
paid archived invoice/bill, current fractional invoice, partial receipt,
credit-note correction, vendor bill, stored attachments and side records.
It compares actual app report models and rendered HTML in both Arabic and
English for trial balance, profit and loss, balance sheet, general ledger,
receivables/payables aging, VAT and archived-year periods, VAT-return print
HTML and customer/vendor statements. Exact results match between original and
isolated recovered data, including output VAT 300 SAR, input VAT 45 SAR, net
VAT 255 SAR and ledger balances; live/archived linked PDF bytes match. This
proves synthetic **application-readable report parity**. The same regression
also creates a second isolated memory-only clone, explicitly enabled only in
test mode for the synthetic fixture company: it replaces one disabled admin's
credential, rejects the old password, authenticates with the new synthetic
password, posts a balanced SAR 25 ordinary journal through the actual ERP API,
rejects a stale retry without duplicate entries, preserves the entire fiscal
row set/sequence and increments the ERP revision once. It then revokes the
temporary session and re-disables the historical account. No general writable
recovery route or production access exists. This is limited synthetic ordinary
posting evidence, not full operational resumption, production company-data verification, actual Windows enrollment,
protected credential re-provisioning, or live fiscal recovery. Those remain
**NOT VERIFIED** and activation remains OFF. Disk
staging is not exposed by the utility; never write plaintext to an unencrypted
Windows C: drive. An explicitly isolated and independently verified encrypted
volume would be required for any separately approved disk materialization.

There is intentionally **no live restore API** for these packages. First stage
and audit a recovery in a separate environment, reconcile all reports and
fiscal anchors, review credential recovery separately, then authorize any
production data migration. Existing JSON restore refuses missing archive or
external file evidence, instead of creating an apparently successful but
unrecoverable revision.

## Local tests

- `node tests/monthly-backup-capture.test.mjs`: real SQLite synthetic capture,
  archive and approval data, exact attachments, row/manifest integrity,
  capacity/unknown-table rollback, reconstruction/accounting comparisons,
  pinned file protection, later saves and normal revision pruning.
- `node tests/monthly-backup-service.test.mjs`: synthetic admin/recipient
  enrollment, protected bearer, proof, idempotent scheduler, capture before
  post-cutoff mutation, encrypted pin envelope, complete receipt, explicit
  reviewed server release, ordinary data unchanged.
- `CHROME_PATH=/path/to/chromium node tests/monthly-backup-runtime-recovery.test.mjs`: actual isolated application recovery and Arabic/English financial/report HTML parity on synthetic records.
- `node tests/monthly-backup-volume-workerd.test.mjs`: actual local Workerd 10k invoice/journal + 20k side-record stress scenario.
- `node tests/monthly-backup-workerd.test.mjs`: actual local pinned Wrangler/
  workerd SQLite Durable Object with synthetic data only.
- Windows native DPAPI, folder dialogs, scheduling, end-to-end enrollment and
  restore on the actual company device remain **NOT VERIFIED** until directly
  tested there. Production transmission and activation remain off.
