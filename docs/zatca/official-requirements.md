# ZATCA Phase 2 requirements traceability — 28 December 2026

The official current listings and linked files were retrieved and read on 28 December 2026. This is a technical foundation, **not** a declaration of ZATCA compliance. The exact reviewed files are identified below; official SDK/portal API acceptance remains an independent gate.

| Source (document version/date) | Official URL | SHA-256 of retrieved document |
|---|---|---|
| XML implementation standard v1.2, 19 May 2023 | [XML](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_XML_Implementation_Standard_%20vF.pdf) | 5aa15ff95efb98d3696083c309470d116d7e93ea7e134cca63f9680bc112685e |
| Electronic invoice data dictionary, 19 May 2023 | [Dictionary](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_EInvoice_Data_Dictionary%20vF.xlsx) | 61148ff46d174e5b1f04471418c2c209192de668198b7ae1de781f7032e9f038 |
| Security features implementation standards v1.2, 19 May 2023 | [SEC](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_Security_Features_Implementation_Standards_vF.pdf) | 9049935ee34f9d491c592151506984944d036b5f946f77b443321bf580e704d4 |
| Implementation resolution, 19 May 2023 | [RES](https://zatca.gov.sa/en/E-Invoicing/Introduction/LawsAndRegulations/Documents/20230519_E-Invoicing%20Implementation%20Resolution%20English.pdf) | 06a7ce0a3e113a142554b9293e148fd99eb058e6075f1c4c75c7d99354d16066 |
| Detailed guidelines v2, May 2023 | [DG](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf) | 55b7dfb481b8732078ee8fa6264a42a7293ac555b0682a8458a75f634e4ff2e4 |
| Detailed technical guidelines v2, November 2022 | [TG](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf) | 313393cc506191449fab44e2db1a930801676d172f214533e1995ca91e2487ab |
| Developer portal manual v3, November 2022 | [DPM](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/DEVELOPER-PORTAL-MANUAL.pdf) | f74c94302e33b68568545e2e320f73691f47800b6a4374bf784fb663d2743104 |
| FATOORA portal user manual, current linked edition | [FPM](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/Fatoora_Portal_User_Manual_English.pdf) | 6fec08254aac8f3aab2247f96bd7b4ac2dc3558fb48c2a4b598dde564ad14c52 |
| SDK User Manual, current official page-linked edition (Download SDK page updated 28 May 2025) | [ZATCA-linked SDK manual](https://mcusercontent.com/a90cefeb037ed376188308d34/files/2ca406b2-8627-66d9-45a4-94d186a4f3a5/User_Manual_Software_Development_Kit_SDK_.01.pdf) | 833651628dbed306c15f5b0da0b6947778e3699b53baca825258f21982587135 |
| UBL 2.1 OASIS Standard, 4 November 2013 | [XSD release](https://docs.oasis-open.org/ubl/os-UBL-2.1/) | per-file checksums in `server/zatca-ubl-xsd-manifest.json` |

Official current listing: [ZATCA E-Invoice specifications](https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/Pages/E-Invoice-specifications.aspx). Country references: [UN M49](https://unstats.un.org/unsd/methodology/m49/overview/) and ISO 3166-1 alpha-2. Official SDK access starts at [Download SDK](https://www.zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/ComplianceEnablementToolbox/Pages/DownloadSDK.aspx). The SDK manual p7 explicitly confirms secp256k1; p6 distinguishes the OASIS XSD, EN16931 and KSA Schematron, cryptographic/QR checks. The SDK binary linked by ZATCA returned HTTP 403 after a redirect, and current developer API schemas have not been obtained. Local schema validation is not the official SDK check. Do not treat older manuals as complete current API specifications.

| Requirement | Source / rule | Implementation | Test | Status |
|---|---|---|---|---|
| UBL Invoice root and type 388/381/383, VAT code independent of language, profile reporting:1.0 | XML §11.2.1, BR-KSA-05, EN16931-01 | legacy `buildXml` correction from #27; separate `zatca-ubl.js` | zatca-xml; zatca-ubl-local | PASS local / OASIS XSD; SDK NOT VERIFIED |
| Standard subtype and explicit transaction flags | XML BR-KSA-06/07 | zatca-ubl.js; special types fail closed until mapped | zatca-ubl-local | PASS local subset |
| VAT number format, not verification | XML BR-KSA-39/40/44/46 | zatca-validation.js | zatca-validation | PASS local |
| Seller identification, name, address including building/district | BR-06, BR-KSA-08/09/37/66 | zatca-validation.js, zatca-ubl.js | zatca-validation; zatca-ubl-local | PASS local format and persisted ERP draft profile mapping; fiscal issuance BLOCKED |
| Buyer name/address, Saudi postal code, foreign/export identification | BR-KSA-10/14/42/44/46/49/63/67 | zatca-validation.js, zatca-ubl.js | zatca-validation; zatca-ubl-local | PASS local draft format; no VAT registration verification |
| Supply date; correction reason and invoice reference | BR-KSA-15/17/56 | zatca-ubl.js | zatca-ubl-local | PASS local XSD; note lifecycle not live |
| Exact financial totals, category rounding, line totals | XML §§9–10, BR-CO-10–18, BR-S-08/09, BR-KSA-51/52/53 | zatca-money.js; zatca-ubl.js rejects ERP total differences | zatca-money; zatca-ubl-local | PASS exact draft preflight, flags discrepancies; ERP posting mapping BLOCKED |
| Tax categories/exemptions | BR-KSA-18/23/24/69, BR-O-08/09/13 | zatca-money.js | zatca-money | PASS local subset; SDK NOT VERIFIED |
| First PIH; unique UUID/ICV and one EGS chain per environment | dictionary KSA-13, XML BR-KSA-03/26 | zatca-store.js, zatca-local-issue.mjs | zatca-store; zatca-ubl-local | PASS isolated SQLite |
| Hash exclusions + C14N 1.1 + binary SHA256 base64 | XML BR-KSA-26, SEC §2.3 | zatca-hash-node.mjs, worker/zatca-runtime-provider.mjs | zatca-ubl-local and zatca-workerd-preflight; deterministic local vector, NOT official vector | PASS local Node + actual Worker/DO via pinned static WASM; official vector NOT VERIFIED |
| XSD validation | OASIS UBL 2.1 XSD (not ZATCA Schematron) | zatca-xsd-node.mjs, worker/zatca-runtime-provider.mjs, pinned manifest | zatca-ubl-local with ZATCA_UBL_XSD_DIR; zatca-workerd-preflight | PASS local 388/381/383; SDK NOT VERIFIED |
| Secure ECDSA key and CSR | SEC Requirement 6, 8 and Table 1; SDK manual p7 confirms secp256k1 | no active production provider | isolated synthetic technical probes, not official validation | BLOCKED: Worker native secp256k1 unsupported; independently tested local PKCS#11 nonextractable candidate, official CSR/profile/operational security not verified |
| Onboarding, actual CSID/OTP, renewal/revocation | DPM, FPM | tables and disabled environment only | none official | BLOCKED |
| Authoritative API schema/status/headers, 303 exception | DG §4.1.2, TG, DPM, FPM | local lifecycle constraints only; no network client | zatca-store | BLOCKED |
| Clearance stamp/QR, final XML exact bytes, PDF/A-3 | DG §4.1.2, SEC, RES | immutable artifact tables only | none official | BLOCKED |
| Customer delivery and posting after coordinated clearance | RES, DG; ERP approved policy | not wired to legacy invoice creation | none end-to-end | BLOCKED |
| Fiscal backup/recovery without sequence rollback | SEC/RES | guards for full replacement/restoration after fiscal documents exist | zatca-store; access/free-engine; year-archive | PARTIAL, full recovery BLOCKED |

The legacy Phase 1 documents and hashes remain intact. Do not reinterpret them as Phase 2 documents or submit them retrospectively. A locally computed UUID, XML, valid OASIS schema, or local status is not a clearance result.
