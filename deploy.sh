#!/usr/bin/env bash
# =============================================================================
# deploy.sh — statischen Prototyp und API auf ltb.all-the.rest spiegeln
# =============================================================================
# Das Ziel ist der Host-Pfad /home/webadmin/websites/ltb.all-the.rest, der im
# proxy-stack read-only unter /srv/websites/ltb.all-the.rest gemountet wird.
# Auth macht ausschließlich Authentik: Caddy prüft per forward_auth und setzt
# den SSO-Header; die PHP-API vertraut ihm nur von der Caddy-IP. Es gibt keinen
# Passwort-Login und keine eigenen Sessions mehr.
set -euo pipefail
cd "$(dirname "$0")"

VERSION="$(git describe --tags --always --dirty 2>/dev/null || echo unbekannt)"

REMOTE="root@reisinger.pictures:/home/webadmin/websites/ltb.all-the.rest/"
API_REMOTE="root@reisinger.pictures:/home/webadmin/websites/ltb-api/"
SEED_REMOTE="root@reisinger.pictures:/home/webadmin/websites/ltb-seed/"
STACK_DIR="/opt/stacks/ltb"
SSH_OPTS="-o ControlMaster=auto -o ControlPath=/tmp/ssh-sync-%r@%h:%p -o ControlPersist=60"

DRY_RUN=false
case "${1:-}" in
  "") ;;
  --dry-run) DRY_RUN=true ;;
  *)
    printf 'Usage: %s [--dry-run]\n' "$0" >&2
    exit 2
    ;;
esac

# --- GNU-rsync >= 3.1 (macOS-Default ist openrsync) --------------------------
RSYNC_BIN="${RSYNC_BIN:-$(command -v rsync || true)}"
_rsync_version="$("$RSYNC_BIN" --version 2>/dev/null | head -1 || true)"
_rsync_numbers="$(printf '%s\n' "$_rsync_version" | grep -oE '[0-9]+\.[0-9]+' | head -1 || true)"
_rsync_major="${_rsync_numbers%%.*}"
_rsync_minor="${_rsync_numbers##*.}"
if [[ -z "$_rsync_numbers" ]] ||
  (( _rsync_major < 3 || (_rsync_major == 3 && _rsync_minor < 1) )); then
  echo "FEHLER: GNU-rsync >= 3.1 benoetigt (gefunden: ${_rsync_version:-unbekannt})." >&2
  echo "       Install: brew install rsync" >&2
  echo "       Oder:    RSYNC_BIN=/opt/homebrew/bin/rsync ./deploy.sh" >&2
  exit 1
fi
unset _rsync_version _rsync_numbers _rsync_major _rsync_minor

RSYNC_FLAGS=(
  --archive
  --delete
  --delete-after
  --delay-updates
  --chown=1002:webgroup
  --chmod=D2755,F644
  --info=progress2
)

if [[ "$DRY_RUN" == true ]]; then
  echo "Dry run: kein Upload, kein Remote-Zugriff. Geplante Schritte:"
  echo "  1. node scripts/ensure-data.mjs --check"
  echo "  2. npm run verify, npm run lint:api, npm run test:api"
  echo "  3. BASE_PATH=/ npm run build"
  echo "  4. Pruefung: dist/index.html mit /assets/-Pfaden, kein dist/login.html"
  echo "  5. ssh root@reisinger.pictures 'mkdir -p …/ltb.all-the.rest …/ltb-api …/ltb-seed /opt/stacks/ltb'"
  echo "  6. rsync ${RSYNC_FLAGS[*]} ./dist/ $REMOTE (loescht die alte Login-Seite)"
  echo "  7. rsync ./api/ $API_REMOTE und src/data/{collection,catalog}.json nach $SEED_REMOTE"
  echo "  8. compose.yaml nach $STACK_DIR und 'docker compose up -d'"
  echo "  9. logrotate-Konfiguration installieren und mit logrotate -d validieren"
  echo " 10. Migration ausloesen, DB-Zaehlung, SSO-Schranke (302 nach auth.all-the.rest) pruefen"
  exit 0
fi

echo "Pruefe, dass echte Daten vorhanden sind (keine Platzhalter) ..."
node scripts/ensure-data.mjs --check

echo "Lokale Gates ..."
npm run verify
npm run lint:api
npm run test:api

echo "Baue Prototyp mit BASE_PATH=/ ..."
BASE_PATH=/ npm run build

for required in dist/index.html dist/sw.js dist/manifest.webmanifest; do
  if [[ ! -s "$required" ]]; then
    echo "FEHLER: $required fehlt oder ist leer — kein Deploy." >&2
    echo "        rsync --delete würde die Live-Datei entfernen." >&2
    exit 1
  fi
done

if [[ -e dist/login.html ]]; then
  echo "FEHLER: dist/login.html existiert noch — der Passwort-Login muss entfernt sein." >&2
  exit 1
fi

if grep -q 'src="/ltb-sammlung/' dist/index.html; then
  echo "FEHLER: dist/ wurde mit dem GitHub-Pages-Basispfad gebaut." >&2
  echo "        Erwartet werden Pfade wie src=\"/assets/…\"." >&2
  exit 1
fi

if ! grep -q 'src="/assets/' dist/index.html; then
  echo "FEHLER: dist/index.html referenziert keine /assets/-Datei — kein Deploy." >&2
  exit 1
fi

# Private Sammlungsdaten duerfen nie als oeffentliches Asset im Build landen.
if ! node scripts/assert-no-collection-data.mjs dist; then
  echo "FEHLER: dist/ enthaelt Sammlungsdaten (Snapshot). Kein Deploy." >&2
  exit 1
fi

echo "Deploye $VERSION (BASE_PATH=/):"
echo "Bereite Zielverzeichnisse auf dem Host vor ..."
ssh $SSH_OPTS -T root@reisinger.pictures \
  "mkdir -p /home/webadmin/websites/ltb.all-the.rest /home/webadmin/websites/ltb-api /home/webadmin/websites/ltb-seed $STACK_DIR &&
   chown 1002:webgroup /home/webadmin/websites/ltb.all-the.rest /home/webadmin/websites/ltb-api /home/webadmin/websites/ltb-seed &&
   chmod 2755 /home/webadmin/websites/ltb.all-the.rest /home/webadmin/websites/ltb-api /home/webadmin/websites/ltb-seed"

echo "Spiegle dist/ nach $REMOTE ..."
"$RSYNC_BIN" ./dist/ "$REMOTE" "${RSYNC_FLAGS[@]}" --rsh="ssh $SSH_OPTS"

# rsync kann stumm mehrere Dateien auslassen (Filter, Rechte, abgebrochener
# Lauf). Die ausgelieferte Huelle muss byte-gleich zum lokalen Build sein,
# sonst ist nicht belegbar, dass die aktuelle Version live ist.
echo "Pruefe den ausgelieferten Build ..."
if ! cmp -s <(ssh $SSH_OPTS -T root@reisinger.pictures \
    "cat /home/webadmin/websites/ltb.all-the.rest/index.html") dist/index.html; then
  echo "FEHLER: dist/index.html auf dem Host weicht vom lokalen Build ab." >&2
  exit 1
fi
echo "Ausgelieferter Build entspricht $VERSION"

echo "Spiegle die API nach $API_REMOTE ..."
"$RSYNC_BIN" ./api/ "$API_REMOTE" --archive --delete --delete-after \
  --chown=1002:webgroup --chmod=D2755,F644 --rsh="ssh $SSH_OPTS"

echo "Spiegle den Seed nach $SEED_REMOTE ..."
"$RSYNC_BIN" ./src/data/collection.json "$SEED_REMOTE" --archive \
  --chown=1002:webgroup --chmod=F644 --rsh="ssh $SSH_OPTS"

# Der Katalog ist optional (GET /api/lookup). Fehlt er, bleibt der Lookup auf
# die gelernten ISBN-Zuordnungen beschränkt.
if [[ -f src/data/catalog.json ]]; then
  echo "Spiegle den Katalog für den ISBN-Lookup nach $SEED_REMOTE ..."
  "$RSYNC_BIN" ./src/data/catalog.json "$SEED_REMOTE" --archive \
    --chown=1002:webgroup --chmod=F644 --rsh="ssh $SSH_OPTS"
fi

echo "Installiere den PHP-Stack und starte ihn ..."
"$RSYNC_BIN" ./deploy/ltb-stack/compose.yaml "root@reisinger.pictures:$STACK_DIR/compose.yaml" \
  --archive --chmod=F644 --rsh="ssh $SSH_OPTS"
ssh $SSH_OPTS -T root@reisinger.pictures \
  "cd $STACK_DIR && docker compose up -d --remove-orphans"

# Nach up -d ist der Container noch nicht zwingend bereit; die folgenden
# docker exec-Aufrufe wuerden sonst an einem startenden PHP scheitern.
echo "Warte auf den gesunden PHP-Container ..."
if ! ssh $SSH_OPTS -T root@reisinger.pictures '
    for _ in $(seq 1 45); do
      status="$(docker inspect ltb-php --format "{{.State.Health.Status}}" 2>/dev/null || true)"
      [ "$status" = "healthy" ] && exit 0
      sleep 2
    done
    echo "ltb-php ist nicht gesund: ${status:-unbekannt}" >&2
    exit 1
  '; then
  echo "FEHLER: ltb-php wurde nach dem Start nicht gesund." >&2
  exit 1
fi

# logrotate für /var/log/ltb-vacuum.log. Idempotent: die Datei wird bei jedem
# Deploy neu geschrieben. Fail-closed: fehlt logrotate oder lehnt -d die
# Konfiguration ab, gibt es keinen gruenen Deploy. Erst nach erfolgreicher
# Pruefung wird die Datei an ihren endgueltigen Platz verschoben.
echo "Installiere und validiere die logrotate-Konfiguration ..."
if ! ssh $SSH_OPTS -T root@reisinger.pictures \
    "command -v logrotate >/dev/null 2>&1"; then
  echo "FEHLER: logrotate fehlt auf dem Host — kein Deploy." >&2
  exit 1
fi
if ! "$RSYNC_BIN" ./deploy/ltb-vacuum.logrotate \
    root@reisinger.pictures:/etc/logrotate.d/ltb-vacuum.next \
    --archive --no-owner --no-group --chmod=F644 --rsh="ssh $SSH_OPTS"; then
  echo "FEHLER: logrotate-Konfiguration konnte nicht uebertragen werden." >&2
  exit 1
fi
validation="$(ssh $SSH_OPTS -T root@reisinger.pictures \
    "logrotate -d /etc/logrotate.d/ltb-vacuum.next 2>&1" || true)"
if printf '%s\n' "$validation" | grep -qi 'error:' ||
   ! printf '%s\n' "$validation" | grep -q 'Handling 1 logs'; then
  echo "FEHLER: logrotate -d lehnt die Konfiguration ab — kein Deploy." >&2
  printf '%s\n' "$validation" >&2
  ssh $SSH_OPTS -T root@reisinger.pictures \
    "rm -f /etc/logrotate.d/ltb-vacuum.next" || true
  exit 1
fi
ssh $SSH_OPTS -T root@reisinger.pictures \
  "mv -f /etc/logrotate.d/ltb-vacuum.next /etc/logrotate.d/ltb-vacuum"
echo "logrotate-Konfiguration installiert (root:root 0644) und mit logrotate -d validiert"

echo "Loese die Datenbank-Migration aus und pruefe den Stack ..."
ssh $SSH_OPTS -T root@reisinger.pictures \
  "docker exec -i ltb-php php /srv/api/bin/user.php list >/dev/null"

trusted_proxy="$(ssh $SSH_OPTS -T root@reisinger.pictures \
  "docker inspect ltb-php --format '{{range .Config.Env}}{{println .}}{{end}}' | grep '^LTB_SSO_TRUSTED_PROXY=' || true")"
if [[ -z "$trusted_proxy" ]]; then
  echo "FEHLER: LTB_SSO_TRUSTED_PROXY fehlt im Container — SSO waere aus." >&2
  exit 1
fi

caddy_ip="$(ssh $SSH_OPTS -T root@reisinger.pictures \
  "docker inspect caddy --format '{{with index .NetworkSettings.Networks \"ltb-edge\"}}{{.IPAddress}}{{end}}'" 2>/dev/null || true)"
if [[ -z "$caddy_ip" ]]; then
  echo "FEHLER: Caddy hat keine IP im ltb-edge-Netz." >&2
  exit 1
fi
if [[ "$trusted_proxy" != "LTB_SSO_TRUSTED_PROXY=${caddy_ip}/32" ]]; then
  echo "FEHLER: ${trusted_proxy} passt nicht zur Caddy-IP ${caddy_ip}/32." >&2
  exit 1
fi
echo "Container: $trusted_proxy (Caddy im ltb-edge: $caddy_ip)"

db_rows="$(ssh $SSH_OPTS -T root@reisinger.pictures \
    "docker exec -i ltb-php php -r 'echo (int) (new PDO(\"sqlite:/data/ltb.sqlite\"))->query(\"SELECT COUNT(*) FROM rows\")->fetchColumn();'" \
    2>/dev/null || true)"
if [[ ! "${db_rows:-}" =~ ^[0-9]+$ ]]; then
    echo "FEHLER: Datenbankzaehlung fehlgeschlagen (Ausgabe: ${db_rows:-leer})." >&2
    exit 1
fi
if (( db_rows < 1 )); then
    echo "FEHLER: Die Datenbank enthaelt keine Zeilen (Quelle/Seed pruefen)." >&2
    exit 1
fi
echo "Datenbank: ${db_rows} Zeilen"

# Der SSO-Benutzer muss die bestehende Sammlung sehen. LTB_SSO_OWNER_MAP
# bildet den IdP-Namen auf den lokalen owner ab; jeder Ziel-owner braucht
# Zeilen, sonst meldet der Deploy gruen, waehrend die App leer bleibt.
owner_map="$(ssh $SSH_OPTS -T root@reisinger.pictures \
  "docker inspect ltb-php --format '{{range .Config.Env}}{{println .}}{{end}}' | grep '^LTB_SSO_OWNER_MAP=' || true")"
if [[ -n "$owner_map" ]]; then
  per_owner="$(ssh $SSH_OPTS -T root@reisinger.pictures \
    "docker exec -i ltb-php php -r 'foreach ((new PDO(\"sqlite:/data/ltb.sqlite\"))->query(\"SELECT owner, COUNT(*) FROM rows GROUP BY owner\") as \$r) { echo \$r[0], \"=\", \$r[1], \"\n\"; }'" \
    2>/dev/null || true)"
  targets="${owner_map#LTB_SSO_OWNER_MAP=}"
  IFS=',' read -r -a pairs <<< "$targets"
  for pair in "${pairs[@]}"; do
    owner="${pair#*=}"
    [[ -z "$owner" || "$owner" == "$pair" ]] && continue
    owner_rows="$(printf '%s\n' "$per_owner" | awk -F= -v o="$owner" '$1 == o { print $2; exit }')"
    if [[ ! "${owner_rows:-}" =~ ^[0-9]+$ ]] || (( owner_rows < 1 )); then
      echo "FEHLER: owner '$owner' aus LTB_SSO_OWNER_MAP hat keine Zeilen." >&2
      exit 1
    fi
    echo "owner '$owner' (aus LTB_SSO_OWNER_MAP): ${owner_rows} Zeilen"
  done
fi

# Ohne LTB_ADMIN_USERS haette niemand Admin-Recht in der Oberfläche; dann
# bliebe nur die CLI. Der Wert ist kommagetrennt und muss gesetzt sein.
admin_users="$(ssh $SSH_OPTS -T root@reisinger.pictures \
  "docker inspect ltb-php --format '{{range .Config.Env}}{{println .}}{{end}}' | grep '^LTB_ADMIN_USERS=' || true")"
if [[ -z "${admin_users#LTB_ADMIN_USERS=}" ]]; then
  echo "FEHLER: LTB_ADMIN_USERS fehlt im Container — niemand waere Admin." >&2
  exit 1
fi
echo "Container: $admin_users"

echo "Pruefe die SSO-Schranke ohne Cookie ..."
response="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 https://ltb.all-the.rest/ || true)"
if [[ "$response" != "302" ]]; then
  echo "FEHLER: https://ltb.all-the.rest/ antwortet mit HTTP ${response:-keine Antwort} statt 302 zur Anmeldung." >&2
  exit 1
fi
location="$(curl -sI --max-time 15 https://ltb.all-the.rest/ |
  tr -d '\r' | awk 'tolower($1) == "location:" { $1=""; sub(/^ /, ""); print; exit }' || true)"
if [[ "$location" != *"auth.all-the.rest"* ]]; then
  echo "FEHLER: SSO-Weiterleitung zeigt nicht nach auth.all-the.rest: ${location:-keine Location}" >&2
  exit 1
fi
echo "SSO-Schranke aktiv: HTTP 302 -> $location"

login_status="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 https://ltb.all-the.rest/login.html || true)"
if [[ "$login_status" == "200" ]]; then
  echo "FEHLER: /login.html wird noch oeffentlich ausgeliefert." >&2
  exit 1
fi
echo "/login.html wird nicht mehr oeffentlich ausgeliefert (HTTP $login_status)"

echo "Deploy abgeschlossen: https://ltb.all-the.rest/"
