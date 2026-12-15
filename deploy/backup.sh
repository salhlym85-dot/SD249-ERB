#!/bin/sh
# Run with a private backup destination, preferably mounted off-server.
set -eu
umask 077
DATA=${DATA_DIR:-/var/lib/erp}
DEST=${DEST:-/root/erp-backups}
mkdir -p "$DEST"
stamp=$(date +%Y-%m-%d_%H%M%S)
tmp="$DEST/.erp-$stamp.tar.gz.tmp"
out="$DEST/erp-$stamp.tar.gz"
trap 'rm -f "$tmp"' EXIT
tar -czf "$tmp" -C "$DATA" .
tar -tzf "$tmp" >/dev/null
mv "$tmp" "$out"
echo "Backup created: $out"
