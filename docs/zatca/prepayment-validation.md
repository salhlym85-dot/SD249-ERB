# Advance payment XML feasibility (isolated test only)

Official source: ZATCA Electronic Invoice XML Implementation Standard v1.2, 19 May 2023, [§9.5 pp.20–25 and BR-KSA-73–80/82 pp.59–62](https://www.zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_XML_Implementation_Standard_%20vF.pdf).

A fiscal advance invoice is a **386** document, not a 388 document, ordinary receipt, or a prepayment voucher. A later adjusted invoice references the advance number and issue date/time in additional zero-value invoice lines. The advance VAT breakdown does not change the full supply VAT or the original supply line totals; the adjusted gross prepayment reduces the payable amount. Each adjustment's source taxable amount and VAT must reconcile exactly.

## Implemented / tested offline

- `tools/zatca/local-prepayment-xml.mjs`: isolated in-memory test session using the existing exact calculation and party-validation services, actual OASIS UBL XSD, existing canonical digest, and a DOM-based 386/388 mapping. Scope refuses production and non-test callers.
- 386 candidates are generated in the session, never accepted from arbitrary XML or a mutable receipt. The 388 test candidate derives references from the original test source, checks identity and parties, category/rate and exemption agreement, allocation limits and exact VAT, and retains the full supply amounts; cross-session and duplicate source allocations are rejected.
- Example: two advances of SAR 115 each; one used partially (57.50), other fully (115). Final net 1,000, VAT 150, total 1,150, prepaid 172.50, payable 977.50. Both 386 XML candidates and the final 388 validate against pinned OASIS UBL 2.1 schemas.
- Mixed standard/zero-rated example: prepayment SAR 53.75 against final SAR 107.50; remaining payable SAR 53.75, exact VAT. Unsupported mixed old/new rates, O and output-category mismatches remain blocked. Actual official rule evaluation is not proven.
- Negative and regression tests: duplicate identity, false 388 advance reference, invalid prepayment tax/rate, excessive or duplicate allocations, different buyer, prior sequence or issuance time violation, missing/cross-environment source, returned snapshot tampering and production guard.

Run `ZATCA_UBL_XSD_DIR=generated/zatca-runtime/schemas node tests/zatca-prepayment-candidate.test.mjs` after preparing schemas. Local tests also ran `tests/zatca-money.test.cjs`, `tests/zatca-ubl-local.test.mjs` (100 simultaneous isolated issuance requests) and `tests/zatca-local-lifecycle.test.mjs` successfully.

## Release restrictions

This is **not** a clearance, an actual advance posting, an allocation reservation, or permission to issue invoice type 386. No fiscal IDs are consumed. Repeated previews are permitted and have no ledger effect. Existing production/local issuance routes still refuse 386 and nonzero prepayments. The historical customer advance ledger is unchanged. Before actual enablement:

1. Review the current API/SDK acceptance and current authority rules for 386, including clearance capability and issuance-time/supply-time requirements.
2. Approve a precise advance VAT-tax-point and revenue/receivable/customer-advance-recognition workflow. Ordinary ERP advance receipts cannot automatically become 386 tax invoices.
3. Implement a tested forward migration of the immutable fiscal store to include 386 in the same EGS counter/hash chain, retaining all existing data. Add atomic cumulative source/category allocation reservations, durable consumption after the approved fiscal/accounting event, release only after explicit rejection, and correction/recovery controls.
4. Establish live authoritative cleared source evidence, current SDK validation, accounting posting, official returned XML/QR and delivery readiness. Until then the isolated candidate is not selectable in the product or sent to ZATCA.
