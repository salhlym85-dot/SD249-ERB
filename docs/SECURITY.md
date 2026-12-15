# Security and access management — 4.9.2

## Implemented
- Scrypt password hashes, HttpOnly SameSite=Strict random session cookies, login throttling, session revocation on account changes.
- Production bootstrap is gated by ERP_SETUP_TOKEN (minimum 24 characters), or create an administrator with server/manage.js before exposing the service.
- An unauthenticated browser receives only the login page; protected application assets and company API require an active session.
- Module-level authorization denies unlisted collections by default for non-admins. The server filters GET responses and validates every PATCH; user management, whole-company PUT, restore, backup history, and server security audit are administrator-only.
- A change that touches an unauthorized collection is rejected in full; permitted patch saves merge into the authoritative company document without deleting unseen data.
- Revision conflict checks prevent stale saves. The server generates record of modified collections and actor, plus a separate security log of login, password changes, account changes, denied attempted writes, restore and full data replacement.
- No default password, and the last active administrator is protected. The administrator cannot disable or demote their own account in the web panel.

## Boundaries
This is a collection-level access model for the existing single-document ERP, not a field-level or record-level authorization system or a maker/checker approval workflow. Accounting access includes ledger entries, which may contain salary-related financial postings. Users with HR access see HR records and salaries. Linked transactions require additional relevant module permissions, and reports restricted to partial data can be incomplete. Existing static program templates include company/account labels, not live company data; authenticated users can inspect those templates. The system does not implement MFA or an email password-reset service. Existing client-side document accounting validation is not replaced with a new transaction engine. A full security/penetration assessment and company-specific permission review are still required before internet production use.

## Production checklist
1. Make an administrator before public exposure or configure a private high-entropy setup token.
2. HTTPS, SECURE_COOKIES=1, trust only your own reverse proxy, expose only 80/443.
3. Mount a persistent private volume at /data; never put ERP backups or JSON data in public/.
4. Use strong individual passwords; disable departed users and periodically inspect security logs.
5. Back up off-server and test restore. Session storage is in memory; restart signs users out.
6. Check account scopes against real workflows and check financial balances after migrating.
7. Use a single server instance for JSON storage; do not scale horizontally without a shared transactional database/session design.
8. ZATCA Phase 2 portal integration is not added by this release.

## Release 4.9.2 hardening
New passwords use asynchronous scrypt with N=131072, r=8, p=1; previous hashes upgrade after successful verification. The KDF is concurrency bounded. The login page has a strict self-only CSP and only its three explicitly allowlisted assets are public. Production uses __Host-erp_sid Secure cookies, absolute server expiry, and origin checks. Account and source IP login throttles are enforced. Company data and revision are committed together in erp-state.json; old files migrate on startup and remain compatibility mirrors. Backups must include erp-state.json, users.json and history. No independent penetration test, MFA, or field-level security is included.
