# Deployment

Diese Seite beschreibt CI, den Deploy auf `ltb.all-the.rest` und den
UI-Review. Zurück zur [Startseite](../README.md).

## Deployment

`.github/workflows/ci.yml` läuft bei Push und Pull Request: `npm ci`,
`npm run verify`, `ratchet check --no-ratchet`. Es gibt **keinen**
Pages-Deploy; Pages bleibt deaktiviert.

Der Basispfad ist in `vite.config.ts` auf `/ltb-sammlung/` gesetzt und kann per
`BASE_PATH` überschrieben werden. Für die eigene Domain setzt `deploy.sh`
`BASE_PATH=/`.

### Deployment auf ltb.all-the.rest

`./deploy.sh` baut mit `BASE_PATH=/` und spiegelt `dist/` per rsync nach
`/home/webadmin/websites/ltb.all-the.rest/` auf `root@reisinger.pictures`. Im
`proxy-stack` ist dieser Pfad read-only unter `/srv/websites/ltb.all-the.rest`
eingehängt; der Caddy-Block liegt in `reisi007/caddyfile`
(`conf/30-ltb.caddy`) und nutzt das `spa`-Snippet. Die Anmeldung macht
ausschließlich Authentik: Caddy schützt die Seite per `forward_auth` gegen den
Authentik-Outpost und setzt `X-Authentik-Username`; die PHP-API vertraut dem
Header nur von der Caddy-IP (`LTB_SSO_TRUSTED_PROXY`). Es gibt keine
Login-Seite und keine eigenen Sessions mehr; ohne gültige Identität antwortet
`/api/*` mit 401. Mehrere Personen haben getrennte Sammlungen (`owner`).
`./deploy.sh --dry-run` zeigt die Schritte ohne Upload. Der PHP-Stack
(`php:8.3-fpm-alpine`, 128 MB Memory-Limit) läuft als eigenes Compose-Projekt
`ltb`; die Caddy-Konfiguration routet `/api/*` per FastCGI dorthin.

Die App ist eine Progressive Web App (`vite-plugin-pwa`): `manifest.webmanifest`,
Service Worker und Icons unter `public/icons/`. Die Icons sind ein eigenes,
bewusst einfaches Design („LTB" auf einfarbigem Grund) und kopieren kein
offizielles Logo. Cover werden nicht mitgeliefert; der Service Worker cached sie
nur zur Laufzeit (30 Tage, maximal 900 Einträge).

Voraussetzung: GNU-rsync ≥ 3.1 (`brew install rsync`) und ein SSH-Key für den
Host. Das Script legt die Zielverzeichnisse bei Bedarf an (`1002:webgroup`,
Modus `2755`) und prüft vor dem Upload, dass `dist/index.html`, `dist/sw.js`
und `dist/manifest.webmanifest` vorhanden sind, keine `dist/login.html`
existiert, der Build den Root-Basispfad `/assets/` verwendet und keine
Sammlungsdaten enthält. Nach dem rsync vergleicht es `dist/index.html` byteweise
mit der ausgelieferten Hülle, installiert `deploy/ltb-stack/compose.yaml` nach
`/opt/stacks/ltb`, startet den Stack und wartet, bis `ltb-php` gesund ist.
Danach stößt es die Migration an, prüft `LTB_SSO_TRUSTED_PROXY` gegen die
tatsächliche Caddy-IP im `ltb-edge`-Netz, die Zeilenzahl der SQLite-Datenbank,
jeden owner aus `LTB_SSO_OWNER_MAP` und `LTB_ADMIN_USERS`. Zum Schluss testet
es die SSO-Schranke ohne Cookie (`302` nach `auth.all-the.rest`) und dass
`/login.html` nicht mehr ausgeliefert wird. Ein grüner Deploy mit leerer
Datenbank oder falscher Proxy-IP ist damit ausgeschlossen.

### UI-Review (Screenshots)

`npm run test:screenshots` (Playwright, Chromium einmalig mit
`npx playwright install chromium`) erfasst die Live-Seite in Desktop- und
Mobilgröße: Anmeldung, Sammlung, Sonderserien und beide Hinzufügen-Dialoge.
Die Routen und Zustände stehen in `e2e/screenshots/manifest.ts`, die Bilder
landen unter `test-results/ui-screenshots/` (nicht im Repository). Zugang über
`UI_REVIEW_USER`/`UI_REVIEW_PASSWORD`; ein lokales Ziel per
`UI_REVIEW_BASE_URL`. Der Lauf ist bewusst nicht Teil der CI, weil er gegen die
Live-Instanz geht.
