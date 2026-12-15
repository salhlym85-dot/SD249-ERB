# Publishing the Sumou cloud ERP

Use a dedicated HTTPS domain, a single Node.js process and durable private storage. Do not upload only public/ to static hosting. For Arabic instructions see DEPLOY_AR.md.

## Docker Compose (recommended)
1. Install Docker Engine and Compose on the Linux server.
2. Copy .env.example to .env and set DOMAIN to the real DNS hostname (no scheme). Set its DNS A/AAAA record to the host, allow 80/443, and do not expose 8080.
3. Validate and build:
   docker compose config --quiet
   docker compose build erp
4. Before opening the public proxy, create the initial administrator from a private terminal:
   docker compose run --rm --no-deps erp node server/manage.js create-admin admin "ERP Administrator"
5. Start ERP and Caddy:
   docker compose up -d
   docker compose ps
6. Wait for a valid HTTPS certificate, sign in at the real domain, and upload an existing ERP JSON export or initialize an empty company. Verify balances and permissions before onboarding staff.

The persistent named erp-data volume contains erp-state.json (authoritative company database + revision), users.json, history, daily and audit logs. The old separate ERP data and revision files are compatibility snapshots. Never put these under public/. Never run docker compose down -v as part of an update. Use docker compose up -d --build to upgrade application code while keeping the volume.

## Node.js without Docker
Use a supported Node.js LTS release (22 or compatible newer), dedicated service account, persistent private DATA_DIR, SECURE_COOKIES=1, NODE_ENV=production, HOST=127.0.0.1 and PUBLIC_ORIGIN=https://your-real-domain. Run behind a trusted HTTPS reverse proxy; only enable TRUST_PROXY if direct access to the internal port is blocked. See deploy/erp.service.

For first-run setup, either create-admin through the CLI before starting the service or set a high-entropy ERP_SETUP_TOKEN. Do not use default or sample secrets. For CLI create-admin, reset-password, or import, stop the running server first, then start it again. For check, use node server/manage.js check; export writes to a new output path and refuses to overwrite a file.

## Backup and production acceptance
Keep an encrypted, access-controlled off-server backup of the entire private data directory, including erp-state.json and users.json. Test restoring it in an isolated environment. The application uses one JSON-backed, single-instance service; it is not designed for multiple concurrent service replicas or autoscaling with ephemeral storage.

Verify the real HTTPS certificate, domain, firewall, persistent storage, backup restore, session behavior and permissions using actual infrastructure. Local tests do not certify the target host or substitute for independent penetration testing.
