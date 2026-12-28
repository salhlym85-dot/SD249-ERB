# Officially linked SDK — independent offline verification (29 December 2026)

The administrator downloaded the archive through the current ZATCA [SDK download page](https://www.zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/ComplianceEnablementToolbox/Pages/DownloadSDK.aspx). The English and Arabic pages currently link to the same SharePoint binary. The archive was supplied privately to the implementation team, not downloaded by circumventing the browser restriction. Do not include it, its test certificate or its sample private key in source control.

| Evidence | Verified value |
|---|---|
| Archive | zatca-envoice-sdk-203.zip, 40,884,034 bytes |
| Archive SHA-256 | 1a7df6d91fd34968ad59a97087f637f56504fdf92c42050916b838be20fc5ae3 (matches supplied Drive hash; not an authority-published checksum) |
| Archive inspection | 54 entries, 53,333,203 uncompressed bytes, CRC verified, no duplicate/traversal/absolute/symlink path |
| CLI version | 3.0.8 |
| CLI JAR SHA-256 | e0a250bf8871d085ef616ad9865dae70a19c2d3a83d40517a8808561bf403bf2 (JAR has no signing metadata) |
| KSA Schematron | 20210819_ZATCA_E-invoice_Validation_Rules.xsl, e911003eba9ad2531789dc96cf15c616316fe8da3b54d16c84a4842cbdd828ff |
| EN Schematron | 50e283515054c95ec5bd03a937e5dd3f5bf09c2a2e9fd1f4b330c6e4856aaec4 |
| UBL Invoice XSD | 40fae8cb436f3a9506d7acce65ba162caef3b0bed4d5cbc0992b2153ded4edf4 |
| Runtime | isolated OpenJDK 11.0.24 (SDK readme supports >=11 and <15), Debian signed distribution verified before extraction; not a recommended production runtime |

## Reproduce
Use a verified private copy of the same SDK and a compatible Java runtime on an isolated test host; do not run an installer against an operating production environment.

```sh
export ZATCA_SDK_HOME=/private/verified/extracted/zatca-envoice-sdk-203
export ZATCA_SDK_JAVA=/private/verified/java11/bin/java
export ZATCA_SDK_EVIDENCE_DIR=/private/existing/test-output
node tools/zatca/verify-official-sdk.mjs
# Exit 0 only if all positive cases pass; 2 denotes recognized legacy SDK
# limitations (still FAIL/BLOCKED for a current compliance claim); 1 unexpected failure.
# Use the exact generated evidence directory shown by the command:
export ZATCA_SDK_EVIDENCE=/private/existing/test-output/sumou-zatca-sdk-...
node tools/zatca/compare-sdk-workerd.mjs
```

The harness pins the SDK JAR, top-level UBL XSD and Schematrons, executes both `-generateHash` and `-validate` on synthetic XML, uses the independently returned SDK hash as the next expected PIH, and parses actual global/stage status. SDK process exit zero alone is not evidence of success. Do not use the SDK test sample key or test certificate for CSIDs or live submissions.

### Actual discovery and result

Under the initial empty POSIX locale, the older SDK read canonicalized Arabic bytes using the JVM default character set, producing three different hashes. With `LANG=C.UTF-8`, `LC_ALL=C.UTF-8`, and `-Dfile.encoding=UTF-8`, all three originally tested standard / credit / debit documents matched the existing Node SHA-256 digest exactly. No algorithm or stored hash was modified to accommodate the defective default locale.

With fully populated synthetic branch/region data and the previous SDK-generated PIH, the equipment-rental case SAR 85,000 + 12,750 = 97,750; materials 1,000 + 150 = 1,150; credit note 8,500 + 1,275; debit note 1,000 + 150 all passed the supplied SDK's XSD, EN, KSA, PIH and global checks. The expanded actual run yielded **10/14 global PASS**, **4/14 FAIL** attributable to the documented legacy rules/errors below, and **3/3 negative cases rejected** (incorrect PIH, missing buyer postal code, incorrect payable amount). All 14 Node digests and all 14 actual local workerd digests exactly matched the independent SDK; the hash-only excluded-elements fixture also matched. The 4 failed documents remain failed, not counted as PASS. Exact synthetic result records are [sdk-verification-evidence.json](sdk-verification-evidence.json) and [sdk-worker-evidence.json](sdk-worker-evidence.json). The former run ended exit 2, not current compliance success.

The old SDK required the buyer's `CountrySubentity` under BR-KSA-10; the current v1.2 BR-KSA-10/63 do not make region universally mandatory. The current specification removed old BR-KSA-DEC-05 (two-decimal item net price), removed EN BR-O-02 (which conflicts with mandatory Saudi seller VAT), and added charges. The four actual failures were decimal-price BR-KSA-DEC-05; out-of-scope BR-O-02; combined allowance/charge Saxon sequence exception; standalone charge old BR-KSA-F-02 (requires false). SDK version 3.0.8 rejects these current provisions. Never round an accurate price, remove seller VAT, omit an actual charge, amend historical documents, or misclassify those as successful current checks.

A genuine defect was separately discovered: the XML had emitted arbitrary abbreviated or missing E/Z VAT exemption text. In accordance with current XML v1.2 §11.2.4 and BR-KSA-83, new generated XML deterministically uses the statutory English text matching the selected exemption code. O remains explicit free text. The business narrative in the immutable snapshot and ledger/financial calculation remain intact. Old fiscal XML is never regenerated.

### CSR comparison

The supplied 3.0.8 CLI was actually exercised with a synthetic non-production profile. It rejected a normal free-text branch name and normal legal company name, requiring both as ten-digit numbers. A purely synthetic numeric profile produced a valid secp256k1, ECDSA-SHA256 PKCS#10 CSR, independently verified with OpenSSL; it used an older `TSTZATCA-Code-Signing` certificate template and SAN SN/UID/title. The current [Security Features v1.2 Table 1](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_Security_Features_Implementation_Standards_vF.pdf#page=16) permits normal branch and taxpayer legal-name text, and the [FATOORA portal manual](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/Fatoora_Portal_User_Manual_English.pdf#page=31) identifies `PREZATCA-Code-Signing` for simulation. Generated synthetic key material was removed. The older SDK is not evidence of official current CSR acceptance; protected key integration and real compliance CSID remain blocked pending authoritative current API/profile and secure host.

No real company record, production credential, OTP, payment, or official network submission was used. None of these local tests proves production compliance, official clearance, certification or activation.

The actual workerd run used a test-only route with the same Worker static WASM provider. The local host disallowed enumerating network interfaces; a restricted local test-only shim reported only its actual loopback when the OS call failed. No server code or validator was bypassed; all 14 XSD validations and SDK hash comparisons were executed via HTTP to real local workerd. CI uses normal host networking and no shim.
