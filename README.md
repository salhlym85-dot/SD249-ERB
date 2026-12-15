# Sumou Finance ERP 4.9.2 — Users & Access Management

This version upgrades the 4.8 cloud project without changing the offline accounting source files or importing live company records.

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
