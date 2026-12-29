# Simulation CSR profile candidate (offline, synthetic only)

This isolated **non-network** library does not create or exchange an authority
credential. It is not wired to the application, the provider mTLS bridge, OTP
handling, a live host, or any issuance path. The existing `official_csr()`
continues to refuse all calls. No company data was used. Do not send this
candidate to ZATCA until the authorized protected operational provider and
applicable Simulation profile have been reviewed and the next gate approved.

## Documentary provenance and uncertainty

- [FATOORA Portal User Manual, p.31](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/Fatoora_Portal_User_Manual_English.pdf#page=31)
  explicitly documents the separate Simulation certificate template as
  `ASN1:PRINTABLESTRING:PREZATCA-Code-Signing`. Pages 17–20 document separate
  taxpayer portal authentication and the one-hour Simulation OTP.
- [Developer Portal User Manual, April 2022 release, p.81](https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/ComplianceEnablementToolbox/Documents/Developer%20Portal%20User%20Manual.pdf#page=81)
  and [November 2022 developer manual](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/DEVELOPER-PORTAL-MANUAL.pdf#page=92)
  show the historical OpenSSL directoryName profile with SN, UID, title,
  registeredAddress and businessCategory. The supplied Sandbox 2.1.0
  public CSR example also used those directoryName OIDs, but its template
  and template ASN.1 tag differ from the FATOORA Simulation manual.
- [Security Features v1.2, May 2023, Table 1 pp.15–17](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_Security_Features_Implementation_Standards_vF.pdf#page=16)
  defines the business profile, VAT format and EGS serial composition; group
  VAT (11th digit 1) requires individual group member ten-digit TIN. It
  references organizationIdentifier OID 2.5.4.97 and names businessCategory
  both for functionality and industry; the documented legacy SAN wire uses
  UID and title instead. This is a discrepancy, not proof current Simulation
  accepts the chosen encoding. No official profile acceptance is claimed.

## Candidate implementation

`simulation_csr_candidate.py` accepts the existing bilingual onboarding
validator's exact 11 business fields (camelCase), rejects extra/missing keys,
non-text, controls, padded/empty values, invalid Saudi VAT format, VAT-group
TIN mismatch, serial separators, non-SA or nonstandard capability. It
requires an explicitly opted-in isolated test, a Simulation scope prefixed
`synthetic-`, and exact CN equal to scope EGS. The test flag and prefix are
not proof of real data provenance or operational authorization; callers must
provide fictional local fixtures. There is no external operation to enable.

Subject C has PrintableString; OU, O, CN UTF8String. One extension request,
two non-critical extensions: Microsoft template OID 1.3.6.1.4.1.311.20.2
containing an ASN.1 PrintableString PREZATCA-Code-Signing, and one SAN
directoryName containing UTF8String SN 2.5.4.4, UID
0.9.2342.19200300.100.1.1, title 2.5.4.12, registeredAddress 2.5.4.26,
businessCategory 2.5.4.15. Functionality 1000 only. Serial is built from three
separate validated profile values, not arbitrary assembled SAN text.

The scoped existing nonextractable secp256k1 PKCS#11 key signs exactly SHA-256
of CertificationRequestInfo through the maintained provider. Signature
encoding uses asn1crypto and PKCS#11 bindings; no custom crypto. Exact DER
request info and algorithm bytes are compared to the expected candidate,
then independently verified using cryptography/OpenSSL and the actual
public key re-read from the same scope/handle. The stable evidence hashes
identify that CSR and public SPKI; ECDSA signatures need not have identical
bytes when regenerated. Store the exact approved CSR bytes for any future
retry, not a regenerated signature. No private key or credential material
is returned. Only candidate evidence is returned, with official profile,
transmission and production flags false.

## Actual measured evidence

On the isolated cloud Linux host with previously verified pinned SoftHSM2
2.6.1-3, python-pkcs11 0.10.1, asn1crypto 1.5.1 and cryptography 50.0.0:
`python3 test_simulation_csr_candidate.py` passed an actual token CSR,
independent OpenSSL signature, exact SAN and subject OIDs/tags, Arabic
roundtrip, nonexportability, exact verification replay, and 20 negative
profile/scope/key/signature/official-operation cases. Existing
`python3 test_csr.py` and `python3 test_provider.py` passed, including
three groups of eight actual concurrent child processes. No network
requests, OTP, live company data, production or Simulation submission.
Tests use temporary synthetic tokens and terminate with cleanup.

Actual operational constraints: independently verified protected persistent
host, disk encryption and custody/recovery, authenticated admin and scoped
immutable request receipt, current environment-specific CSR/API evidence,
certificate trust and revocation, explicit authorized Simulation procedure.
Do not infer authority compliance from successful local cryptography.
