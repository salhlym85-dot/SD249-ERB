# Sumou Finance ERP 5.3.6

The repository includes the Node.js application, the Cloudflare Workers runtime, and the offline build. Earlier release notes below document how the system evolved.

## Accounting controls after the 5.3.6 audit

- Enter the registered company details and payment bank account in **Settings → Company & data** before issuing documents. Installations that previously relied on the bundled bank details must save them in Settings. Set quotation sales contacts in the quotation settings.
- Issued tax documents, their journals, and their tax sequence are retained. Correct an issued invoice with a credit note. A backup that would discard an issued fiscal document is rejected.
- The balance sheet includes prior-period earnings that have not been posted to a retained earnings account. The reporting change does not post an accounting entry.
- Cloud period closes use the signed-in preparer, reviewer, and manager. An open close pack created under legacy operator labels can be restarted by an authorized accounting approver.
- Run `node tests/audit-followup.test.cjs` for the fiscal-document, balance sheet, QR, export, and close-approval regression checks. The invoice QR encoder is bundled under its MIT license. The XML and internal hash chain are not a certified ZATCA Phase 2 integration.

## Business cycles: one screen per cycle

Sales, purchasing, expenses, payments and approvals each have one screen. A flow bar at the top lists the cycle's stages. Each stage shows how many documents are waiting for action, and its existing screen opens inside the cycle screen. Each cycle's *Overview* stage follows every document to the end of its cycle and shows the next step:
- a sales order through delivery, invoice and collection;
- a purchase order through receipt, bill and payment.

| Cycle | Opened from | Stages |
|---|---|---|
| Sales cycle | Sales → Sales cycle | Leads, quotations, customer POs, sales orders, deliveries, timesheets, to invoice, invoices, receipts |
| Purchasing cycle | Purchase → Purchasing cycle | Requests, RFQs, purchase orders, receipts, supplier timesheets, to bill, vendor bills, payments |
| Expenses cycle | Accounting → Cycles, or HR | Expense claims, expense bills, payments, vouchers |
| Payments cycle | Accounting → Cycles | Supplier payments, customer receipts, vouchers, bank & reconciliation, plus payment requests (PRF) |
| Approvals | Every cycle and module menu | Quotations, purchase orders, purchase requests, timesheets, expense claims, leave and journal drafts waiting for approval |

- **Approve in place.** *Approve* on the Approvals screen runs the document's own approval action, with the same permission checks and audit entry. Signed requests (PRF and services) are still approved in the Requests panel so each approval keeps the manager's signature.
- **Shorter menus.** Stage screens moved from the top menu into the flow bar.
- **No changes to accounting or permission rules.**
- **Review and recommendations.** See `docs/CYCLES_REVIEW_AR.md` (in Arabic).
- **Test.** Run `node tests/business-cycles.test.cjs` (Playwright, synthetic data).

## Data by year (year archive)

The free deployment keeps at most 12 MiB of live company data. An administrator can archive a closed year
from **Settings › Company & data › Data by year** (lock the period through 31 December first):

- Finished records dated up to 31 December move to a separate archive for that year: paid invoices and bills
  with their payments, credit notes, completed orders and evidence, billed equipment logs, attachments,
  their journal entries and activity-log entries.
- Open items and everything linked to them stay live, as do master data, stock and HR records.
- One summary entry per year (`ARCH-<year>`) keeps every account and partner balance unchanged.
- The archive is written before the live data changes; the usual integrity checks must pass on the result,
  otherwise nothing changes. **Restore to live data** puts the latest archived year back exactly.
- **Open read-only** merges the archives back in memory, so every screen, report and printout works for
  those years, and nothing can be saved.
- The company backup holds the live data only: download each archived year with your backups.

Code: `server/year-archive.js` (shared by the Node server and the Cloudflare engine),
`public/js/app/31c-year-archive.js`. Tests: `npm run test:year-archive`.

## Start on your Windows computer
1. Extract this archive. Install Node.js 22 LTS or compatible newer if it is not installed.
2. Open PowerShell inside the erp-cloud folder.
3. Run: node server/server.js
4. Go to http://127.0.0.1:8080. Create the first administrator, then upload your official existing ERP JSON backup or start empty.
5. Open **Users & permissions** in the bottom-right account badge. Create named accounts and give each user only the necessary module permissions.
6. For the administrator page directly, open http://127.0.0.1:8080/admin.html.

## Access model
- Administrator: all company modules, accounts, backups, security audit.
- Full editor: write access to all listed company modules, but not user administration or server backups.
- Full viewer: read access to all listed modules, no data changes.
- Custom: per-module No access / View only / View & edit. Eight modules: accounting, sales/CRM, purchasing, inventory, rental, HR/payroll, calendar and settings.
- Each API read returns authorized collections only. Saves send authorized changes, preserving hidden collections. Every write is verified again on the server.
- Linked actions (invoice posting, vendor bill posting, payroll posting, stock valuation) need edit permissions for all affected modules; insufficient rights reject the entire change. Accounting ledger entries may include payroll postings. Restricted reports may omit unauthorized linked data; the UI displays a warning.
- Existing admin/editor/viewer accounts remain compatible. Password changes, admin account changes and disabling accounts revoke affected sessions.

The browser app remains usable offline by opening public/index.html directly as a file, but cloud use requires the Node server. Static-only deployment is intentionally blocked rather than silently using local storage.
Use docs/SECURITY.md and docs/DEPLOY.md before public hosting. Tests: node tests/access.test.cjs. Optional browser tests require Playwright and Chromium (see docs/TESTING.md).

## Quotation printing (4.9.2)
For equipment and material quotations, terms and conditions begin on a dedicated final A4 page after the price schedule, VAT totals and optional timesheet. The print layout adjusts spacing and font size for longer conditions without deleting clauses. Very long conditions show a review warning if further scaling is needed. Word files use an explicit page break and keep the clauses together; extremely long conditions should be printed to PDF instead.

## Release 4.9.2
Redesigned standalone bilingual sign-in using the original Sumou logo, responsive layout and local assets. Strict CSP for the login route; strong password KDF with legacy upgrade; account and IP attempt limits; Secure host-only production cookies; atomic company state and updated deployment configuration. See DEPLOY_AR.md for the Arabic deployment guide. Production TLS must be provided by the HTTPS proxy.

## Release 4.9.3 — Accounting integrity and operation permissions
- Server-side accounting checks for balanced journal entries, valid accounts, locked periods, monetary fields and linked financial records; administrator integrity report in Users & permissions.
- Explicit approve/post/cancel grants, separate from ordinary module write access. Existing non-admin editors must receive sensitive grants explicitly. Linked modules still require the corresponding write/action grants.
- Cloud posting no longer requires a local folder. Draft issue, financial record references and HR route access corrected.
- See docs/RELEASE_4.9.3_AR.md for verified results, limitations and the upgrade checklist. No live company data is bundled.

## 5.0.0 — free serverless deployment
Cloudflare Workers + a single SQLite-backed Durable Object, configured without paid bindings. The existing standalone Node server/Docker deployment remains available. Read DEPLOY_FREE_AR.md for preflight and publishing instructions. The free engine shares the existing permission and accounting checks; persistent sessions, atomic compressed revision history, and server-side verification replace the local server file store. The declared application cap is 12 MiB of company data plus 256 MiB compressed history retention; quotas and deployment checks apply.

## 5.0.1 — production authentication compatibility
Cloudflare production rejects PBKDF2 work factors above 100,000 even though the local workerd runtime accepted 600,000. New passwords use scrypt N=32768, r=8, p=3, with a unique random salt. Existing standalone Node server passwords are unchanged. The update preserves the Durable Object and data.

### Reconciliation and attachment storage update

Before upgrading a Worker, export and verify a portable company JSON backup. The new Worker can read older snapshots. New revisions with attachments use separate SQLite blobs referenced by revision. Older Worker code cannot read that format. Keep the updated reader during rollback or recover the portable export in a separate instance. No paid object storage is required. The JSON API and portable exports still include embedded files, so the 12 MiB company limit remains. Node retains its JSON storage.

Administrators can add extra input VAT, output VAT and cash/bank accounts in Company settings. This changes reconciliation and cash reporting only. It does not reclassify historical entries, change default posting codes or create missing payment journals. Review mappings against the chart before using reports.

Authenticated sales approvals are checked against prior saved policy and prices. A reviewer override is recorded in the security log. Administrative archive restores are a separate operation and do not replay individual approvals.

### Owner decisions of 29 Dec 2026

- **Payment requests:** requester → checker → one approver releases the payment → payment officer. A second approver is optional: named when the request is created, or added by the requester before approval.
- **ID / Iqama numbers** are shown to every signed-in colleague in profiles and request forms; only an administrator changes them.
- **Sales** is run by its departments: users with Sales edit access confirm quotations, customer POs, sales orders and customer timesheets and make the sales price and credit approvals. Posting invoices and cancelling still need their own grants. Purchase approval is unchanged, and a purchase order saved with an empty or "sent" status needs the approval right like an approved one.

### Job roles

Each employee has full authority (edit, approve, post, cancel) in their own section. Assign the job on the users page.

| Role | Sections | Linked work |
|---|---|---|
| Manager (`admin`) | Everything, with users, security and backups | |
| Accountant (`accountant`) | Accounting, sales, purchasing, inventory, calendar; views rental and HR | Pays salaries and expense claims |
| Marketing (`marketing`) | Sales, purchasing, inventory, rental, calendar | Issues invoices and bills with their journal entries |
| HR (`hr`) | HR and payroll, calendar | Posts payroll; edits the GOSI cap, annual leave days and HR approver |

Marketing and HR see only the journal entries of their own work. Other entries keep their number and date, so numbering never collides, and show nothing else. `jobs` in `public/js/access-policy.js` defines the roles for the browser, Node and the Worker. Purchasing will later become a role of its own.

### Requests, personal signatures and activity

The cloud workspace bell opens Requests. Active administrators act as managers. Each uploads a personal signature under My signature & assignment. The first independent manager to approve signs the request. Changing the signature creates a new version. An approved form contains a reproducible image, not a certificate-based digital signature. Restrict administrator accounts accordingly.

An administrator may assign an active officer by exact request type. New requests inherit this assignment. The owner, administrators and the officer after approval can access the form. Unassigned requests stay with management. A linked payment records execution evidence by reference only, without posting to the ledger. Audio is opt-in per browser session and visible tabs check for updates every 45 seconds.

Requests and signature versions reside in req_forms, req_routes and req_signatures in the separate Node discussions.sqlite database or the Worker Durable Object. They are outside financial JSON archives and financial revision restores. Include these tables in backup planning. Activity displays request events separately from financial history. A bulk change retains up to 100 detailed records per section and a summary count for the rest. Existing legacy saves retain the information originally available.

### Payment requests (PRF): one manager approval

Any user can create a payment request. The requester picks the payee type (Supplier, Employee, Government or Other) and the person who will pay it. Each request then passes through these steps:

1. **Requester** creates and submits it.
2. **Checker** confirms the data is correct. A manager picks the checker from the non-manager users in *Signature & routing*.
3. **One manager** approves and signs. Any active manager other than the requester and the payment officer can approve. One approval releases the request; a second is no longer needed.
4. **Officer** sees it only after approval, under *Ready to pay*. The officer records the payment date, account and bank or cheque reference.

The requester can cancel a request until the checker or a manager decides on it. The detail view shows the progress, who the request is waiting on and the recorded payment. The register has filters for scope, status, officer, requester, dates and text search, and exports to Excel, CSV and Print/PDF. Requests stored in the old *waiting second approval* state are released by their next manager approval.

### Discussion calls

The bell next to Discuss toggles sound for this tab. One-to-one writable conversations offer voice and video. The recipient must keep the signed-in ERP visible to receive invitations. The app checks for updates approximately every six seconds in Discuss and every 24 seconds elsewhere. It does not wake closed browsers. Media starts for the caller on initiation and for the recipient only after answering. The site needs HTTPS (or localhost) and browser permissions.

Calls use WebRTC. Signaling is restricted to the two participants. The database retains short-lived negotiation data until the call ends or an expired row is cleaned up on subsequent polling. No recording or media server is included. Default connectivity uses direct ICE candidates only. Networks without a direct path require deployment-specific ICE infrastructure. Integrators may set window.SUMOU_ICE_SERVERS with approved RTCIceServer entries before calling. Never bundle permanent TURN credentials in public assets.

For a pre-release test use node tests/discuss-ui.test.cjs with Playwright and Chrome. The test uses synthetic camera and microphone devices in isolated browser contexts. Confirm real hardware and connectivity between office and cellular networks separately.
