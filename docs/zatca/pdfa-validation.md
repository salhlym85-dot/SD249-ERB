# PDF/A-3b research verification (not official ZATCA clearance)

28 December 2026, isolated synthetic invoices. Existing Sumou material, rental and credit-note layouts were rendered using Chromium. Labelled NOT CLEARED. No live data, authority response or submission. The following is independent PDF/A validation, not tax compliance.

| Fixture | Pages | SAR net / VAT / total | veraPDF rules passed | Checks passed | Failed | XML raw SHA-256 |
|---|---:|---|---:|---:|---:|---|
| Material 388 | 1 | 85000 / 12750 / 97750 | 146 | 25939 | 0 | 3498b5dd66f981b8896455f13ae5a0b95a4c67a2448e5690193664cc06567bfe |
| Rental 388 | 2 | 51000 / 7650 / 58650 | 146 | 31762 | 0 | 174f99a91d49bdc878b1f6b7bc4bde37bc429c462cc35831b4b5d1d5c2598056 |
| Material 388, synthetic 700-char QR | 1 | 85000 / 12750 / 97750 | 146 | 116434 | 0 | 6e04743404fb73af96d5cdd5280f05022189d208eb02ed3e435329548de1c006 |
| Credit note 381 | 1 | 1000 / 150 / 1150 | 146 | 20585 | 0 | 2c0933c1350d1adf61848474ec180119ff476625ab8bb87e8e4bd1e611754e8c |

All four compliant:true under veraPDF Greenfield 1.30.4 official PDF/A-3b profile. The installer ZIP SHA-256 was 04415ef3f149526a3048b9889723e81320ddf013bd891bcc7f0f297f3eadcc23, detached signature verified with the published key fingerprint 13DD102B4DD69354D12DE5A83184863278B17FE7 ([release](https://software.verapdf.org/), [CLI](https://docs.verapdf.org/cli/)). Java 21.0.13.1. pikepdf 10.19.0 ([PDF/A](https://pikepdf.readthedocs.io/en/latest/topics/pdfa.html)). Actual generated PDF hashes respectively e04a77574655ae9868587e092cb64720996541a149f38edf463356310bb47483, 90a917333759c804524cc72dd74376af7658709bea022930f82edd446ab1dc65, 1722000e0e6df45a492dbb7f07a98c400dad3c667515046501b6dbf8c81da92a, d3ab31d2e05e8e4ac0de6275987607b175a7ac55b22b08cd9d7fdea9154f8b7f. Hashes identify literal output bytes, not canonical invoiceHash.

- Source vs archived page raster identical pixel-for-pixel (Poppler 180 dpi), text extraction byte-identical, NotoSansArabic/Roboto fonts embedded with Unicode maps; approved letterhead image raw bytes unchanged. No design changes. XML embedded byte-for-byte, application/xml, AFRelationship Alternative, AF and Names; independently decoded synthetic QR exact, including 700 characters at 180/300 dpi using zxing-cpp 3.2.3.
- Ghostscript 10.05.1 lossy conversion rejected by veraPDF (649/860 failed checks from .notdef glyphs and lost Unicode). Do not adopt that pipeline.
- The isolated executable `tools/zatca/pdfa_archive_candidate.py --synthetic-only ...` is not invoked by the ERP. It requires the trusted literal XML digest and expected page count, exact XML attachment, structural pikepdf checks and independent veraPDF success of final bytes before atomically replacing output. Wrong digest, wrong page count and an invalid validator were rejected without writing over a previous output. Only pinned, independently signature-verified validator may be deployed; caller-provided executable path is suitable for isolated research only.

Example reproduction on an isolated authorized host with the pinned versions:
```
python -m pip install -r tools/zatca/requirements-pdfa.txt
python tools/zatca/pdfa_archive_candidate.py --synthetic-only --pdf synthetic-renderer.pdf --xml synthetic.xml --sha256 <literal-xml-sha256> --pages 1 --verapdf <verified-install>/verapdf --output synthetic-archive.pdf
<verified-install>/verapdf --format json --flavour 3b synthetic-archive.pdf
```

### Still blocked
The original proof had no verified debit-note layout; now a separately marked 383 internal draft conformance test is documented below. No actual authority-cleared XML/QR, latest official SDK/clearance validation, authenticated final renderer/authorized delivery integration or trusted operational provider. SEC v1.2 Req10–12 identifies PDF/A-3/PAdES; confirm applicability to standard authority-cleared representation before enabling customer delivery, and revalidate exact signed bytes if applicable. Worker Free cannot run Chromium/Python native qpdf/JVM; candidate local protected provider requires a trusted always-available host, authenticated scoped operations, encrypted ephemeral storage and independent verification. No paid service activated. Production remains disabled.


## 29 December 2026 — local durable archive and debit draft proof

Actual independent veraPDF 1.30.4 package re-downloaded, same SHA-256 and published signature/fingerprint verified; pikepdf 10.19.0 and zxing-cpp 3.2.3 wheels verified against PyPI metadata. Chromium 156.0.8078.79 actual local approved layout produced the explicitly marked synthetic rental draft, SAR 85,000 + 12,750 = 97,750. Python archived the exact structurally associated synthetic cleared XML without reserialization; veraPDF checked final bytes; independent QR decode of the archived PDF matched the original synthetic QR, human-readable total and draft warning verified.

| Actual fixture | Pages | Checks passed / failed | Literal PDF SHA-256 | Literal XML SHA-256 |
|---|---:|---:|---|---|
| Rental 388, local archive | 1 | 57383 / 0 | 772b74dbc9854f13022e2f454cd1c393fc39fc2b25fc9272e23c89cc2a62b173 | 58b5ca8f37cd2007c13f09673184a2b498fcfd330ba4a6bf3191cc2f09f89cac |
| Debit 383, INTERNAL DRAFT only | 1 | 9856 / 0 | 46697ecda15e7b5e0a4387946d7d4f8900d7cdee627c24abee59919e5965fc6f | 98484f970b04bb6ee21308e909d3d4cb73498929588a5ff60ababf9bb003c08f |

The 383 draft used the approved bilingual note template, correctly referenced its original, showed SAR 1,150 and the not-cleared warning, and intentionally had no QR or print action. PDF/A-3b conformance and exact XML embedding are proven independently; it is not a final 383 archive.

`tools/zatca/local-pdfa-artifact.mjs` uses the actual isolated archive tool, validates exact fiscal XML association and independent validator output, then persists the local verified evidence in migration 8. The 340,368-byte rental PDF was stored in six immutable 64 KiB SQLite chunks, not a large single DO row. Actual failure on wrong expected page count persisted one failed local attempt, injected SQLite transaction failure rolled back all partial writes, and 100 repeated successful calls reused the same receipt and bytes. The actual encrypted backup was restored into a fresh directory and chunk tampering rejected. Exact fiscal status, sequence, submission count and accounting state remained unchanged. Customer access and official PDF insertion were rejected. This is a local-only receipt, not final artifact_state READY.

Reproduce with verified private local tools and isolated synthetic data:
```sh
export ZATCA_PDFA_PYTHON=/verified/python
export ZATCA_PDFA_PYTHONPATH=/verified/pikepdf-and-zxing-wheels
export ZATCA_PDFA_VERAPDF=/verified/verapdf
export CHROME_PATH=/verified/chromium-headless-shell
export ZATCA_UBL_XSD_DIR=generated/zatca-runtime/schemas
node tools/zatca/test-local-pdfa-artifact.mjs
```

No document was submitted to the authority; official cleared XML/QR, authority trust, exact provider integration and live customer delivery remain disabled. Final artifact creation must be invoked only with authoritative clearance and trusted renderer/validation in the future; no production activation or customer delivery is implied by local storage.
