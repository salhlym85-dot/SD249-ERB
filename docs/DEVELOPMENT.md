# Developing the ERP

The app is plain HTML, CSS and JavaScript — no framework and no build step. Open `public/index.html` in Chrome/Edge to run it offline, or run the server (`node server/server.js`) to use it with logins.

## Files

| File | What it contains |
|---|---|
| `public/index.html` | Page shell; loads the CSS and the scripts **in this order** |
| `public/css/app.css` | All styles |
| `public/js/cloud.js` | Cloud connector (sign-in, server load/save, conflicts, roles) — does nothing when no server is present |
| `js/app/00-letterhead-constants.js` | Letterhead image, constants, default chart of accounts and journals |
| `js/app/00c-invoice-letterhead.js` | Full A4 letterhead sheet, customer invoices only |
| `js/app/00d-statement-assets.js` | Fonts and logo of the statement of accounts |
| `js/app/01-helpers-sha256.js` | Formatting helpers, dates, SHA-256 for the ZATCA hash chain |
| `js/app/02-storage-company.js` | Offline storage (browser database, PC folder), company profile |
| `js/app/03-ledger-vat-zatca.js` | General ledger core, VAT maths, ZATCA XML / hash / QR |
| `js/app/04-invoices-bills.js` | Sales invoices and supplier bills |
| `js/app/05-sales-purchase-documents.js` | Quotations, customer POs, sales orders, purchase orders |
| `js/app/06-fixed-assets.js` | Fixed assets and depreciation |
| `js/app/07-forms-reports-coa-items.js` | Form plumbing, reports, chart of accounts, products |
| `js/app/08-import.js` | CSV / Excel imports |
| `js/app/09-statements.js` | Customer and supplier statements |
| `js/app/09b-statement-of-accounts.js` | Statement of accounts, receivable and payable (screen, A4 PDF, Excel): calculation, pages, report screen |
| `js/app/10-rental-fleet.js` | Equipment fleet, contracts, usage logs, hourly billing |
| `js/app/11-finance-operations-bank.js` | Finance operations, bank reconciliation, SNB statement import |
| `js/app/12-views.js` | Main screens |
| `js/app/13-calendar.js` | Calendar (month/week/day/agenda, Hijri, reminders, .ics) |
| `js/app/14-print-layouts.js` | Invoice / proforma / draft print layouts |
| `js/app/15-direct-postings-payments.js` | Direct invoices/bills, receipts and payments |
| `js/app/16-journal-editor.js` | Journal entry editor |
| `js/app/17-document-screens-timesheets.js` | Document screens, supplier timesheets, sales dashboard |
| `js/app/18-word-print-email.js` | Word export, quotation print, email |
| `js/app/19-sample-data.js` | Sample data |
| `js/app/20-hr.js` | HR: employees, leave, payroll |
| `js/app/21-apps-menus-router.js` | Apps, menus, command palette, router |
| `js/app/22-crm.js` | CRM pipeline and kanban |
| `js/app/23-inventory.js` | Inventory (warehouses, stock ledger, lots, serials) |
| `js/app/24-delivery-vouchers.js` | Delivery notes, payment requests, receipt/payment vouchers |
| `js/app/25-sales-delivery-purchasing.js` | Partial delivery, backorders, RFQs, back-to-back POs, three-way match, controls |
| `js/app/26-reports.js` | Trial balance and report layouts, general ledger, render() |
| `js/app/27-controls-audit.js` | All-or-nothing saving, revisions, audit log, books check |
| `js/app/28-journals.js` | Journals and sequences |
| `js/app/28b-routes.js` | Route table: screen name → view function |
| `js/app/29-hr-payroll-extensions.js` | HR & payroll extensions, salary receipts |
| `js/app/30-boot.js` | Start-up: cloud or offline |
| `public/js/ui-enhancements.js` | Searchable account / journal drop-downs |
| `public/admin.html` | Users and backups page (cloud edition) |
| `server/server.js` | Web server + API (no external packages) |
| `server/manage.js` | Command-line tools: create admin, reset password, import / export data |
| `tools/build-single.js` | Rebuilds the one-file offline HTML into `dist/` |

## Rules when changing code

- **Script order matters.** The files share one global scope (classic scripts, not modules). A file may only *run* code at load time that uses things defined in earlier files. Functions can be *called* from anywhere once the page has loaded. The route table `28b-routes.js` is loaded after all screen files for this reason.
- **State:** everything lives in the global `S` object (see `docs/DATA_SCHEMA.md`). Change it inside `atomicRun(()=>{ ... })` so a failure rolls everything back, then call `save()` and `render()`.
- **Never post to the ledger directly.** Use the existing posting functions (`post(...)`, `createInvoice`, `createBill`, payments...). They check balance, dates, lock date and VAT.
- **Screens:** a screen is a function returning HTML (`vSomething()`), registered in `28b-routes.js` (`VIEWS.key=vSomething`) and added to a menu in `21-apps-menus-router.js` (`APPS`, `ACC_MENU`).
- After a change, run `node tools/build-single.js` if you also want an updated one-file offline copy.

## Testing

Use the isolated browser fixtures in `tests/` to populate a test company. Run through the screens you changed in that company. The cloud server can be started against a test data folder: `DATA_DIR=./test-data PORT=8090 node server/server.js`.
