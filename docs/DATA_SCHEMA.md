# Data reference

All company data is **one JSON document**. The offline edition keeps it in the browser (IndexedDB) and optionally `finance-erp-data.json` in a PC folder; the cloud edition keeps it on the server in `data/erp-data.json`, with every saved revision in `data/history/`.

The same file is used everywhere: an **Export** from the offline ERP, the PC-folder file and a server backup can be imported into each other.

- `seed/empty-company.json` is the starting document for a new company.
- Collections marked *created when first used* do not exist until that feature is used.
- Amounts are SAR, rounded to 2 decimals; dates are `YYYY-MM-DD`; timestamps are ISO-8601 UTC.

## Company and settings

| Key | Holds | Fields (from sample data) |
|---|---|---|
| `company` | Company name (EN/AR), CR, VAT number, address, phone | `nameEn`, `nameAr`, `crn`, `vatNo`, `street`, `city`, `postal`, `phone` |
| `companyProfile2026` | Company profile and letterhead settings | boolean |
| `settings` | General settings: shift hours, lock date, audit user label, sales controls (g1), calendar, quotation terms | `shiftHours`, `lockDate` |
| `fyStart` | Financial year start date | string |
| `fyEnd` | Financial year end date (when set) | *created when first used* |
| `controlsVersion` | Data upgrade level (internal) | number |
| `rev` | Revision counter (increases on every save) | number |

## Accounting

| Key | Holds | Fields (from sample data) |
|---|---|---|
| `coa` | Chart of accounts | `code`, `name`, `type`, `kind` |
| `journals` | Journals (sales, purchase, bank, cash, misc) with sequence prefixes | `seq`, `code`, `name`, `type`, `account` |
| `journal` | Posted journal entries; every document posts here | `id`, `date`, `memo`, `source`, `journal`, `lines` |
| `jeDrafts` | Journal entry drafts | array |
| `jeDraft` | Journal entry editor draft (internal) | *created when first used* |
| `recurringJournals` | Recurring journal templates | array |
| `periodCloses` | Closed periods | array |
| `accountReviews` | Account review sign-offs | array |
| `lineTags` | Analytic tags on journal lines | object |
| `costCenters` | Cost centres | array |
| `projects` | Projects (analytic) | array |
| `budgets` | Budgets | array |
| `retiredAccounts` | Accounts retired from use | *created when first used* |
| `bankRecons` | Bank reconciliations (incl. SNB statement imports) | array |
| `partyRecons` | Customer/supplier reconciliations | array |
| `partyTxRecons` | Matched customer/supplier transactions | *created when first used* |
| `cashForecastAssumptions` | Cash forecast assumptions | *created when first used* |
| `assets` | Fixed assets and depreciation | `id`, `name`, `date`, `cost`, `salvage`, `life`, `accum`, `runs` |
| `audit` | Audit trail: who did what and when | `at`, `by`, `action`, `ref`, `detail` |

## Customers and sales

| Key | Holds | Fields (from sample data) |
|---|---|---|
| `customers` | Customers | `id`, `name`, `nameAr`, `vatNo`, `city`, `terms`, `address`, `attention`, `creditLimit` |
| `leads` | CRM leads and opportunities (with activity log) | *created when first used* |
| `salesActivities` | Sales activities and follow-ups | `id`, `no` (ACT-00001), `type`, `customerId`, `quotationId`, `soId`, `assignedUser`, `assignedTo`, `subject`, `description`, `date`, `followUp`, `priority`, `status`, `outcome`, `completedOn`, `prevId`, `history` |
| `activityAttachments` | Files of sales activities | `id`, `activityId`, `name`, `mime`, `size`, `data` |
| `quotations` | Quotations (equipment rental and material supply) | array |
| `customerPos` | Customer purchase orders | `id`, `no`, `custPoNo`, `date`, `validFrom`, `validTo`, `customerId`, `quotationId`, `lines`, `net`, `vat`, `total`, `terms`, `termsRef`, `termsAccepted`, `termsAcceptedOn`, `note`, `conditions` |
| `salesOrders` | Sales orders | `id`, `no`, `date`, `customerId`, `cpoId`, `cpoNo`, `note`, `lines`, `net`, `vat`, `total` |
| `invoices` | Tax invoices (ZATCA data, QR, hash chain) | `kind`, `subtype`, `irn`, `uuid`, `icv`, `pih`, `issueDate`, `issueTime`, `seller`, `buyer`, `lines`, `net`, `vat`, `total`, `byCat`, `ret`, `retPct`, `hash`, `qr`, `xml`, `id`, `no`, `date`, `due`, `customerId`, `paidTrade`, `paidRet`, `payments` … |
| `invoiceDrafts` | Invoice drafts | *created when first used* |
| `directInvoiceDrafts` | Direct invoice drafts | *created when first used* |
| `creditNotes` | Credit notes | `kind`, `subtype`, `irn`, `origIrn`, `reason`, `uuid`, `icv`, `pih`, `issueDate`, `issueTime`, `seller`, `buyer`, `lines`, `net`, `vat`, `total`, `byCat`, `ret`, `retPct`, `hash`, `qr`, `xml`, `id`, `no`, `date`, `customerId`, `jeId` |
| `deliveryNotes` | Delivery notes: SO line links, waybill, trip, status, proof of delivery | *created when first used* |
| `custPrices` | Special prices per customer and product | *created when first used* |
| `g1Drivers` | Drivers list | *created when first used* |
| `g1Vehicles` | Vehicles list | *created when first used* |
| `invAttachments` | Invoice attachments | *created when first used* |
| `icv` | ZATCA invoice counter | number |
| `lastHash` | ZATCA previous invoice hash | string |

## Suppliers and purchasing

| Key | Holds | Fields (from sample data) |
|---|---|---|
| `suppliers` | Suppliers | `id`, `name`, `nameAr`, `vatNo`, `city`, `terms`, `address`, `attention`, `creditLimit` |
| `purchaseOrders` | Supplier purchase orders (lines may link to sales-order lines) | `id`, `no`, `date`, `supplierId`, `note`, `conditions`, `payTerms`, `vatShow`, `wording`, `lines`, `net`, `vat`, `total`, `status` |
| `rfqs` | Purchase requests and RFQs with supplier prices | *created when first used* |
| `poReceipts` | Receipts against purchase orders | *created when first used* |
| `bills` | Vendor bills | `id`, `no`, `date`, `due`, `supplierId`, `supplierInvNo`, `supplierVat`, `lines`, `net`, `vat`, `total`, `byCat`, `paid`, `payments`, `jeId`, `note`, `poId`, `poNo` |
| `billDrafts` | Vendor bill drafts | *created when first used* |
| `billAttachments` | Vendor bill attachments | *created when first used* |
| `supplierTimesheets` | Supplier timesheets (equipment hours / manpower days) | *created when first used* |
| `payRequests` | Payment request forms | *created when first used* |

## Payments

| Key | Holds | Fields (from sample data) |
|---|---|---|
| `payments` | Customer receipts and supplier payments (with links to invoices/bills) | `id`, `no`, `kind`, `date`, `partnerId`, `amount`, `account`, `journal`, `memo`, `jeId`, `allocations`, `advance`, `allocationKind`, `directInvoice`, `directBill` |
| `paymentDrafts` | Payment drafts | *created when first used* |
| `advanceApplications` | Advances applied to invoices/bills | *created when first used* |
| `advanceRefunds` | Advance refunds | *created when first used* |

## Products and stock

| Key | Holds | Fields (from sample data) |
|---|---|---|
| `items` | Products and services (codes SA-EQ-…, SA-MT-…) | array |
| `warehouses` | Warehouses | `id`, `code`, `name`, `active` |
| `invSettings` | Inventory settings (incl. nonStock = buy-and-sell mode) | `costing`, `defaultWh`, `allowNegative`, `expiryDays` |
| `stockMoves` | Stock ledger | array |
| `stockLots` | Lots and expiry | array |
| `stockSerials` | Serial numbers | array |
| `stockDocs` | Stock documents | array |
| `stockSeq` | Stock document numbering | *created when first used* |

## Equipment rental

| Key | Holds | Fields (from sample data) |
|---|---|---|
| `fleet` | Equipment units (meter, rates, service) | array |
| `contracts` | Rental contracts | array |
| `logs` | Usage logs (equipment timesheets) | array |

## HR and payroll

| Key | Holds | Fields (from sample data) |
|---|---|---|
| `employees` | Employees (salary history, Iqama, visas) | array |
| `employeeDocs` | Employee documents | *created when first used* |
| `leaves` | Leave requests (exit/re-entry visa after approval) | array |
| `attendance` | Attendance | array |
| `payrolls` | Payroll runs (each keeps its own salary amounts) | array |
| `salarySlips` | Monthly salary receipts / advance slips | array |
| `employeeLoans` | Employee loans and advances | array |
| `employeeExpenses` | Employee expenses | array |
| `eosSettlements` | End-of-service settlements | array |
| `gosiRules` | GOSI rules | array |
| `hrNotices` | HR expiry notices | array |

## Calendar and other

| Key | Holds | Fields (from sample data) |
|---|---|---|
| `calendarEvents` | Calendar events (repeats, reminders) | array |
| `calendarFired` | Reminders already shown | *created when first used* |
| `seq` | Document number sequences | `FA`, `CPO`, `SO`, `CN`, `POM-2026-03` |
| `importKeys` | Import duplicate checks | *created when first used* |
| `indexedDbVerifiedAt` | Offline edition: browser database check | *created when first used* |
| `taxable` | (internal) | *created when first used* |
| `vat` | (internal) | *created when first used* |

## Rules that keep the books correct

- Every posting goes through the journal and must balance (debits = credits); the app refuses an unbalanced entry.
- A whole action either completes or changes nothing (all-or-nothing). If a save fails, the data goes back to how it was.
- Posted payroll, invoices and bills keep their own copies of amounts, so later edits to employees, products or customers never change history.
- In the cloud edition the server accepts a save only if it was based on the latest revision (no silent overwrites).
