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
No existing verified debit-note (383) layout. No authority-cleared XML/QR, official SDK validation, authenticated renderer/authorized delivery integration or trusted signing provider. SEC v1.2 Req10–12 identifies PDF/A-3/PAdES; confirm applicability to standard authority-cleared representation before enabling customer delivery, and revalidate exact signed bytes if applicable. Worker Free cannot run Chromium/Python native qpdf/JVM; candidate local protected provider requires a trusted always-available host, authenticated scoped operations, encrypted ephemeral storage and independent verification. No paid service activated. Production remains disabled.
