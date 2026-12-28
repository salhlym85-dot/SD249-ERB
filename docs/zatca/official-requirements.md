# ZATCA Phase 2: requirements traceability

Checked 28 Dec 2026. Text was read through an automated page reader, partly from stored copies: confirm each row against the PDF before production.

Sources:
- XML = Electronic Invoice XML Implementation Standard v1.2 (19 May 2023): https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_XML_Implementation_Standard_%20vTrack.pdf
- SEC = Security Features Implementation Standards v1.2 (19 May 2023): https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_Security_Features_Implementation_Standards_vF.pdf
- DPM = Developer Portal Manual v3 (Nov 2022): https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/DEVELOPER-PORTAL-MANUAL.pdf

Not yet checked: whether newer editions exist; Data Dictionary; Detailed Technical Guidelines; SDK.

| Requirement | Source / rule | Where in the ERP | Test | Status |
|---|---|---|---|---|
| Credit note uses the UBL Invoice element, type 381 | XML, all rule paths | 03-ledger-vat-zatca.js `buildXml` | zatca-xml | Done, not SDK validated |
| Tax scheme code is VAT in any screen language | XML | `buildXml` | zatca-xml | Done |
| ProfileID `reporting:1.0` | BR-KSA-EN16931-01 | `buildXml` | none | Present |
| First previous-invoice hash (base64 of hex SHA-256 of "0") | BR-KSA-26 | `INITIAL_PIH` | none | Present |
| Invoice hash: remove UBLExtensions, Signature, QR; C14N 1.1; base64 of the binary SHA-256 | BR-KSA-26 | `docHash` hashes uncanonicalised text and encodes hex | none | GAP: to be built in the server chain; existing documents must keep their old hash |
| Credit/debit note billing reference | BR-KSA-56 | `buildXml` (credit only) | zatca-xml | Debit note missing |
| Seller name, VAT, identification, full address | BR-06, BR-KSA-08, BR-KSA-09 | server/zatca-validation.js | zatca-validation | Rules written, not connected; ERP has no building number or district field |
| Buyer address and identification | BR-KSA-10, BR-KSA-14 | server/zatca-validation.js | zatca-validation | Rules written, not connected; XML carries city and country only |
| VAT per category = category taxable × rate, rounded once | BR-CO-17, BR-S-09 | `calcLines` adds rounded line VAT | none | GAP: needs decision with accountant |
| Signing curve | DPM says secp256k1; reader's summary of SEC said P-256 | not built | none | UNRESOLVED: confirm in SEC and SDK |
| CSID onboarding, clearance API, XAdES, QR tags 6 onward, PDF/A-3 | SEC, DPM | not built | none | Not built. Nothing is sent to ZATCA |
