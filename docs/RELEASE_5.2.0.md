# Sumou ERP v5.2.0 — Commercial workflow

This is an in-place application update for the existing Cloudflare Worker and Node server. It does not import, replace, renumber or migrate the live company ledger or operational documents.

## Sales
- Quotations: approved/accepted quotation conversion, customer-acceptance confirmation, expiry checks, copy quotation lines and charges into a customer PO.
- Customer POs: create, edit, review, confirm, cancel unused orders, original PDF/image attachment (512 KB limit), related documents, convert directly into one or more sales orders. Company terms are managed in Settings.
- Sales orders: create from customer PO, quotation or direct authorized agreement. Document date and planned execution date are separate. Draft/review/confirm and protected revisions preserve source line IDs and already committed quantities.
- Delivery: separate planned/reserved quantities from delivered/POD quantities. Prevent invoices before actual delivery or approved service evidence (default control). Preserve evidence links in draft invoices. Per-line allocations support partial invoicing, with server-side duplicate and overbilling protection.
- Customer Timesheets: daily service acceptance by order line, contractual units and separate regular/overtime lines; approve only after an acceptance reference, then invoice approved quantities. Print/PDF available.
- To Invoice and Sales dashboard display ready quantities/value instead of treating every unbilled order as ready.

## Purchases
- Purchase requests: create from sales order, retain project/order references; partial direct PO conversion leaves residual request available.
- RFQ: preserve unquoted/unordered lines, allow partial conversion, prevent over-ordering.
- Purchase orders: full data editor with safe line-level revisions and existing approval flow; related documents and cancellation only when unused.
- Receipts and supplier timesheets: require approved purchase order; linked timesheet allocates actual regular/overtime hours and accepted service units, matches supplier bill to contractual rates and quantities. Existing standalone timesheets remain available.
- To Bill and Purchase dashboard show remaining/matched amounts. Non-stock and existing tracked inventory policies are preserved.
- Company controls can disable direct sales orders, direct customer invoices, or direct vendor bills. Direct order requires reference. Existing permitted direct invoice/bill paths remain available by default.

## Controls
The shared Node/Worker integrity layer verifies new source links, order quantities, receipt/service evidence, invoice quantities, and immutable invoiced evidence. Legacy issues are reported rather than silently rewriting data. Existing journal and permission rules remain active. No posted historical record is automatically changed.

## Deployment
Update public/, server/, worker/ and package.json together while retaining your deployed wrangler.toml and existing Worker/Durable Object, runtime secrets and datasets. Do not run first-time setup or restore/import a seed. Back up your company data through the existing administrator backup interface before deploying.

## Use
1. Sales > Quotations or Customer POs > New/Edit > Save draft > Confirm (or submit for review and authorize). Select Create sales order; order may be planned before CPO validity, but execution must be within the agreed dates.
2. Sales orders > Confirm > Delivery note for materials, or Timesheet for services. Mark actual delivery/approve service acceptance, then use To Invoice.
3. Purchase > Purchase requests > approve > RFQ or purchase order. Approve the PO > Goods receipts, or Supplier timesheets > Link PO. Select To Bill or Vendor Bills; match quantities and choose the approved timesheet where applicable.
4. Finance continues to use the same invoices, bills, payments and ledger. A posted invoice is corrected through existing credit/reversal workflows, not an order edit.

## Validation
Run `node tests/commercial-workflow.test.cjs` (requires Playwright and local Chromium/Chrome; network blocked by test routes), plus `node tests/access.test.cjs`, `node tests/integrity.test.cjs`, `node tests/free-engine.test.mjs` and `node tests/workflow-permissions.test.mjs`. Test data uses a temporary isolated database.
