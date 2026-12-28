# Inspected direct-material physical return — isolated design and tests

A financial 381 adjustment and the physical receipt of returned material are separate events. Do not automatically restock or reverse cost based on a financial credit. The local test-only zatca-local-stock-return.js requires administrator context, explicit inspection, a previously posted 381 quantity note in the same non-production environment, and its original cleared synthetic 388/fiscal accounting receipts. It refuses a price-only credit, duplicate inspection, damaged/expired material, excessive quantities, original account mismatch, serial tracking and ambiguous linked deliveries. The original sale, issue, tax snapshot/UUID/ICV/PIH, accounting receipt, quantities in the credit note and financial journal are never altered.

## Durable ERP commit

The append-only collection fiscalPhysicalReturns contains the normalized inspection request, exact allocation plan, original and note posting-receipt hashes, original movement/lot hashes, returned movement hashes, linked COGS journal hash, actor and ERP revision. Its identity is derived from the non-production environment and normalized inspection reference. Only a non-serializable isolated test permit can append a record. Ordinary browser/API saves/imports cannot create, edit or remove a record or forge movements/journals with its reserved prefix. An unapproved generic credit-note stock return referencing the fiscal note is also rejected. Independent ordinary inventory entries are unchanged.

For each original source movement, cumulative returned quantity may not exceed the original issued quantity; for each quantity credit and material, cumulative returns across movements may not exceed that note's credited quantity converted to the original stock units. Cost equals the increase in the rounded cumulative original cost, so the final return releases the exact residual cents. The original inventory/COGS account pair must reconcile; a changed account cannot redirect the reversing entry. The physical returned quantity and original cost debit inventory and credit COGS; a zero-cost quantity slice has no artificial zero-value journal. This change does not modify tax, revenue, receivables, retention, settlement, payment or fiscal chain.

The Node JSON pointer and Worker SQLite snapshot atomically persist marker, stock movement, and reversing journal. A retry of the same inspection and exact data returns the committed revision; a changed request using the same inspection fails. The coherent backup checkpoint validates each return and rebinds it to actual local fiscal database posting receipts. The backup hash covers the ERP snapshot and immutable fiscal tables. Encrypted local backup/restore reproduces the exact returned stock, journal and marker and permits only the idempotent retry.

## Verification

Run: ZATCA_UBL_XSD_DIR=generated/zatca-runtime/schemas node tests/zatca-posting-recovery.test.mjs

The test uses three units issued at original SAR 100 cost and two separate quantity credits. Three inspections credit COGS 33.33 + 33.34 + 33.33 = 100.00, restore exactly three goods, and leave VAT/AR/revenue, original invoice, notes and ICV unchanged. It injects a Worker storage failure and a post-commit crash, verifies 100 idempotent retries, bounds the earlier credit and original movement, tests direct forged/deleted marker, tampered cost/stock, legacy credit return, independent stock receipt, real Node SQLite close/reopen and authenticated encrypted SQLite/ERP backup restore. It also denies actual serialized posting while preserving the read-only serialized candidate.

tests/zatca-preflight-access.test.mjs, tests/access.test.cjs and tests/free-engine.test.mjs verify authenticated projection and write controls in both runtimes. No official ZATCA submissions are made.

## Remaining gates

No HTTP route or customer-facing action is enabled. The current nonserialized direct-material scope assumes one unambiguous original COGS/inventory account pair and source lot/warehouse. Serial lifecycle including approved resales, linked delivery return splits, multi-account allocations, damaged/expired disposal, operational warehouse authorization, current official clearance and actual production posting remain blocked. Historical legacy receipts, commercial templates and data are unchanged.
