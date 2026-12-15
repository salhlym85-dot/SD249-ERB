#!/usr/bin/env bash
# Local Cloudflare workerd preflight. Creates only a disposable local test database.
set -euo pipefail
export WRANGLER_SEND_METRICS=false
cd "$(dirname "$0")/.."
node --version
node tests/free-engine.test.mjs
TESTDIR="$(mktemp -d -t sumou-free-preflight.XXXXXXXX)"
PORT=18787
TEST_TOKEN="$(openssl rand -hex 32)"
PID=""
cleanup() {
  if [[ -n "$PID" ]]; then
    kill -- "-$PID" 2>/dev/null || true
    wait "$PID" 2>/dev/null || true
  fi
  if [[ "$TESTDIR" == /tmp/sumou-free-preflight.* ]]; then
    # Logs are kept in this private temporary directory for error diagnosis.
    printf 'Local test files/log: %s\n' "$TESTDIR"
  fi
}
trap cleanup EXIT
npx --yes wrangler@4 deploy --dry-run --outdir "$TESTDIR/bundle"
if curl -s --max-time 1 "http://127.0.0.1:$PORT/api/status" >/dev/null 2>&1; then
  echo "Port $PORT is already in use; stop that process or change PORT in the script." >&2
  exit 1
fi
setsid npx --yes wrangler@4 dev --local --ip 127.0.0.1 --port "$PORT" \
  --persist-to "$TESTDIR/state" --var "ERP_SETUP_TOKEN:$TEST_TOKEN" >"$TESTDIR/wrangler.log" 2>&1 &
PID=$!
ready=0
for i in $(seq 1 90); do
  if curl -fsS --max-time 2 "http://127.0.0.1:$PORT/api/status" >/dev/null 2>&1; then ready=1; break; fi
  if ! kill -0 "$PID" 2>/dev/null; then break; fi
  sleep 1
done
if [[ "$ready" != 1 ]]; then tail -80 "$TESTDIR/wrangler.log" >&2; exit 1; fi
ERP_TEST_SETUP_TOKEN="$TEST_TOKEN" node tools/free-runtime-smoke.mjs "http://127.0.0.1:$PORT" --local-test
echo "PRE-FLIGHT PASSED: no production resource or paid plan was created."
