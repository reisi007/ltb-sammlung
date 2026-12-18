#!/usr/bin/env bash
# Lokaler Screenshot-Harness: statisches dist/ + echte PHP-API auf 127.0.0.1.
# Kein Caddy, keine Produktion, keine Zugangsdaten: der Test-Header wird nur
# akzeptiert, weil die Anfrage von 127.0.0.1 kommt (LTB_SSO_TRUSTED_PROXY).
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${SCREENSHOT_PORT:-4173}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

export LTB_DB="$WORK/ltb.sqlite"
export LTB_SEED="$PWD/e2e/screenshots/seed.json"
export LTB_CATALOG="$PWD/src/data/catalog.json"
export LTB_SSO_TRUSTED_PROXY="127.0.0.1/32"

exec php -S "127.0.0.1:$PORT" -t dist e2e/screenshots/router.php
