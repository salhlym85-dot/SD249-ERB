# Readiness matrix — incremental foundation
| Gate | Status |
|---|---|
| Repository/branch and nine official linked documents reviewed | PASS |
| Additive fiscal schema, local sequence/immutability tests | PASS local |
| Seller/buyer format and exact decimal computation | PASS local |
| UBL 2.1 standard 388/381/383 local XSD | PASS local and four baseline cases in supplied SDK 3.0.8; not latest Schematron or official clearance |
| Canonicalization / hash | PASS Node + actual local Worker; actual SDK 3.0.8 Arabic digest matched; current official transmission NOT VERIFIED |
| Saved rental/material draft and party-data preflight (no issuance) | PASS local |
| Live ERP invoice posting mapping, delivery guards and journal posting | Isolated direct service/material, linked rental and previously delivered material recovery PASS; partial correction accounting reservation and isolated posting recovery PASS; read-only correction AR, statements, VAT and profit reconciliation PASS in isolated authenticated browser; verified mutable receipt and advance allocation plus paid-original note recovery PASS in isolated authenticated browser; isolated paid-credit refund and report reconciliation PASS; actual official execution, coordinated archival/recovery and tax-point workflow BLOCKED |
| Officially linked SDK/Schematron/hash vectors | Actual SDK 3.0.8 received and executed; 10/14 global PASS, 4/14 legacy failures, 3/3 negative rejected, 14/14 Node/workerd digests match; August 2021 rule set rejects some current 2023 cases, latest rules and official API BLOCKED |
| Current FATOORA API schemas, auth/clearance/303/reconciliation | Offline published examples and separate durable 303 reporting/recovery verified locally; current Swagger and live operation BLOCKED |
| Secured key/CSR, OTP workflow, compliance & production CSID | Local seller/EGS data validation and immutable local sandbox/simulation profile PASS; official CSR/OTP/CSID BLOCKED; free local SoftHSM2 candidate demonstrated nonexportability at API level in isolated tests, two actual protected simulation CSR candidates pass local OpenSSL and byte-encoding checks, but conflicting official OID placement, no actual CSID acceptance/operational provider |
| Actual official sandbox and simulation | NOT VERIFIED |
| Exact cleared XML/QR & validated PDF/A-3 artifacts | Synthetic structural association and actual independent veraPDF 3b, immutable chunked local artifact/recovery, 383 internal draft conformance PASS; actual isolated XMLSec/chain/CRL/QR candidate and byte-preserving wrapped signature parsing PASS; official response/trust/current QR profile/PAdES and final 383 archive BLOCKED |
| Coordinated recovery after official submission | Isolated durable lifecycle, pointer/Worker SQLite accounting recovery, exact coherent checkpoint and authenticated encrypted Node restore PASS; operational independent anchor/key, attachments/Cloudflare and live reconciliation BLOCKED |
| Production onboarded | NOT VERIFIED |
| Production activated | NOT APPLICABLE — hard disabled |
No operation may claim official ZATCA approval or compliance until the authoritative gates pass. The administrator card is read-only; legacy ERP workflows are not converted to Phase 2 by this increment.

Additional local stock-evidence regression: an ordinary ERP write previously accepted a second movement referencing a posted fiscal invoice. The server now checks exact issue references, rejects unverified reversals and sold-serial reactivation, and preserves the physical delivery evidence used in the cost-of-sales calculation. An unrelated inventory receipt remains permitted. New isolated receipts persist the evidence hash; older markers retain their original encoding and receive transition checks. Physical returns and live fiscal fulfillment remain blocked pending an explicit verified return workflow.

Physical-return eligibility is now exercised against an actual isolated posted material invoice and quantity credit note. An explicit inspection of the originally issued serial, resalable condition, original active warehouse, valid return date and exact historical single-pair cost accounts produces a read-only 80 SAR inventory/COGS reversal candidate. The credit itself leaves inventory unchanged; wrong serial, excess quantity, damaged stock, or missing inspection are rejected. This is not a posted return; durable return consumption, cumulative cost rounding across partial physical receipts, multi-account/multi-line allocation, linked delivery returns and official execution remain gated.
