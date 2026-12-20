# Entscheidungen und Zielarchitektur

**Status:** Version 1.0 umgesetzt (2026-11-21). Der eigene Multi-User-Auth-
Dienst ist mit #10 umgesetzt. Bei #11 (ISBN → LTB-Nummer) sind Lookup und
gelernte Zuordnungen umgesetzt; für die Hauptreihe fehlt weiterhin eine
belastbare ISBN-Quelle. Die Benutzerverwaltung in der Oberfläche (#14) ist
umgesetzt (siehe §2).

Dieses Dokument hält die dauerhaften Entscheidungen fest. Offene Arbeit steht
als GitHub-Issue im Repository, nicht hier.

## 1. Sichtbarkeit: Code öffentlich, Daten nicht im Repository

- Das Repository `reisi007/ltb-sammlung` bleibt **public** (Code, Doku, Tests).
- Sammlung und Katalog gehören **nicht ins Repository** und nicht auf eine
  öffentliche GitHub-Pages-Seite. „Nicht im Repository“ ist die eigentliche
  Zusage; die Sheet-Quelle ist öffentlich per Link lesbar (siehe unten).
- Daraus folgt:
  - `src/data/collection.json` und `src/data/catalog.json` werden **nicht
    eingecheckt**. Sie entstehen lokal bzw. beim Deployment über
    `npm run sync:data` und `npm run sync:catalog`.
  - Die Datendateien wurden nie gepusht und dürfen nicht in die
    Git-Historie gelangen.
  - GitHub Pages bleibt **deaktiviert**. Der Pages-Workflow ist kein
    Auslieferungsweg für echte Daten.
- Die Auth auf `ltb.all-the.rest` ist damit **kein Vertraulichkeitsschutz für
  die Daten**, sondern nur eine Zugangsschranke für die Oberfläche und die
  JSON-API. Diese Formulierung ist bewusst: Das Google Sheet ist weiterhin per
  Link lesbar (die ID steht u. a. in dieser Doku und im README), wer die Daten
  hat, braucht die Seite nicht. Wer Vertraulichkeit will, muss die
  Sheet-Freigabe ändern und die ID aus Doku/Skripten entfernen — der Login
  allein genügt nicht.

## 2. Authentifizierung: eigene Login-Seite, Ziel Multi-User

> **Nachtrag (Issue #43):** Es gibt keinen Passwort-Login mehr. `login.html`,
> Sessions, Passwort-Hashes und Login-Fehlversuche sind entfernt; die
> Identität kommt ausschließlich aus dem `X-Authentik-Username`-Header, den
> Caddy nach `forward_auth` setzt. Die folgenden Absätze beschreiben den
> früheren Stand.

### Umgesetzt (Issue #10)

- Eigene Login-Seite `login.html` (Teil des Vite-Builds, daisyUI-Komponenten:
  `card`, `fieldset`, `input`, `btn`, `alert`). Kein Browser-Basic-Dialog.
- Die PHP-API ist der Auth-Dienst: `users`, `sessions` und `owner` liegen in
  derselben SQLite-Datenbank wie die Sammlung. `code-auth`/`forward_auth` sind
  für `ltb.all-the.rest` nicht mehr beteiligt.
- Weil PHP-FPM kein HTTP spricht, kann Caddy `forward_auth` nicht direkt
  gegen die API richten. Die App-Hülle ist deshalb ohne Cookie erreichbar;
  die App-Daten kommen aus `/api/*` und sind dort ohne gültige Session 401.
  Die App leitet bei 401 selbst nach `/login.html`. Das schützt die API, nicht
  die per Link lesbare Sheet-Quelle (siehe Abschnitt 1).
- Session-Cookie: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`; in der
  Datenbank liegt nur der SHA-256-Hash des Tokens. Login ist pro IP limitiert
  (10 Fehlversuche / 15 Minuten).
- Benutzerverwaltung per CLI (`api/bin/user.php`: `list`, `add`, `passwd`,
  `delete`); Self-Registration ist **nicht** vorgesehen.
- `owner` gilt für Zeilen, Sonderserien und ISBN-Zuordnungen. Bestehende
  Daten gehören `admin`, weitere Nutzer starten leer.

### Datenmodell

```text
users(username PK, password_hash, created_at)
sessions(token_hash PK, username, expires_at, created_at)
login_failures(address, attempted_at)
rows(owner, kind, number, contained_in, created_at)
series(owner, name, position)
series_numbers(owner, series, number)
isbn_map(owner, isbn, number, created_at)
```

- Passwörter als `password_hash()` (bcrypt/Argon2id je nach PHP-Default),
  niemals im Klartext.
- Die Datenregeln bleiben: `containedIn` ist eine freie Notiz, Zeilen werden
  nicht dedupliziert, Sonderserien bleiben getrennt.

### SSO über Authentik (Issue #41)

- Caddy schützt `ltb.all-the.rest` per `forward_auth` gegen den
  Authentik-Outpost (Brand `all-the.rest`, wie das Remote-Gate). Der
  Outpost setzt `X-Authentik-Username`; Caddy strippt Client-Werte dieses
  Headers vorher.
- Die API vertraut dem Header **nur** von der konfigurierten Proxy-IP:
  `LTB_SSO_TRUSTED_PROXY` (exakte IP oder IPv4-CIDR, kommagetrennt). Ohne
  diese Variable ist SSO aus und jede Anfrage ohne Identität ist 401.
- Beim ersten SSO-Login wird der lokale Benutzer ohne Passwort angelegt
  (die `users`-Zeile hält nur den Namen für die Autorisierung). Die
  Autorisierung bleibt lokal über `owner`.
- Der Authentik-Benutzername muss zu `[a-z0-9._-]{1,40}` passen; andere
  Namen werden abgelehnt (401, Log-Eintrag) statt still umgeschrieben.
- Die stabile Authentik-UID (`X-Authentik-Uid`) wird am lokalen Benutzer
  gespeichert: benennt sich jemand im IdP um, bleibt der `owner` und damit
  die Sammlung erhalten. Eine explizite `LTB_SSO_OWNER_MAP`-Zuordnung hat
  Vorrang (Notausgang für Umzüge).
- Login-Seite und Sessions sind mit #43 entfernt. Ein Rollback heißt:
  vorherigen Stand erneut deployen und ggf. das Caddy-Fragment zurücknehmen.

### Benutzerverwaltung in der Oberfläche (Issue #14)

- Admin-Recht kommt aus `LTB_ADMIN_USERS` (kommagetrennte owner-Namen,
  exakter Vergleich). Ohne Variable ist niemand Admin; die CLI
  `api/bin/user.php` bleibt der Notausgang. Das Deploy setzt
  `LTB_ADMIN_USERS: admin`.
- Admins sehen unter „Benutzer“ die lokalen owner mit Bestand (LTB-Zeilen,
  Sonderserien, ISBN-Zuordnungen) und können owner anlegen und löschen.
- Der eigene Account und der letzte konfigurierte Admin sind nicht löschbar
  (409). Löschen entfernt nur die users-Zeile: Sammlungsdaten bleiben und
  werden beim nächsten SSO-Login desselben owners wieder sichtbar.

## 3. Cover

- **Hauptreihe:** Duckipedia-Thumbnails (240 px) primär; die offizielle
  LTB-Website als Fallback. Die offiziellen URLs werden beim Sync per `HEAD`
  geprüft und folgen den echten Schemata (`LTB-<n>.jpg`,
  `ltb_Aktuell_<3-stellig>.jpg`, `ltb_<n>.jpg`, `ltb_1.NA_<n>.jpg`,
  `ltb_EA_<n>.jpg`).
- **Sonderserien:** Cover von `lustiges-taschenbuch.de/ausgaben/nebenreihen/<slug>`
  (Issue #5). Mapping:

  | Sheet | Slug |
  | --- | --- |
  | `LTB Spezial` | `spezial` |
  | `Enten Edition` | `enten-edition` |
  | `LTB-Premium` | `premium` |
  | `Premium+` | `ltb-premium-plus` |
  | `Ultimativer Phantomias` | `ultimate-phantomias` |
  | `Young` | `ltb-young-comics` |
  | `Halloween` | `halloween` |
  | `LTB-History` | `history` |
  | `Entenhausens Unterwelt` | keine Entsprechung — ohne Cover |

- **Rechte:** Cover werden ausschließlich verlinkt, nie heruntergeladen oder
  ins Repository gelegt. Der Service Worker darf sie zur Laufzeit cachen
  (30 Tage, max. 900 Einträge); das ist kein Hosting.
- **Optimierung (WebP/Resize): zurückgestellt.** Der VPS ist RAM-limitiert;
  ein eigener Bild-Proxy (`imgproxy`, PHP-Proxy) kostet Speicher und CPU.
  Bis auf Weiteres: direkte Thumbnails plus `loading="lazy"` und
  `decoding="async"`. Wenn später nötig, zuerst einen externen Image-CDN
  prüfen; ein self-hosted Proxy nur mit belegtem RAM-Budget.

## 4. Auslieferung und Datenhaltung

- Statischer React-Build (`dist/`) auf dem VPS, ausgeliefert von Caddy aus
  `/srv/websites/ltb.all-the.rest`.
- Login-Seite und PWA-Assets liegen im selben Build.
- Ein PHP-FPM-Container (`ltb-php`, Compose-Projekt `ltb`, 128 MB Limit)
  liefert die JSON-API; Caddy routet `/api/*` per FastCGI dorthin. Der
  Container hängt nur im dedizierten Docker-Netz `ltb-edge`, an dem neben
  Caddy keine weiteren Container teilnehmen.
- **SQLite ist die Quelle.** Sie liegt im Volume `ltb_ltb_data`; beim ersten
  Start wird sie aus `src/data/collection.json` geseedet. Danach schreibt nur
  noch die API. Das Google Sheet bleibt Seed, keine Rücksynchronisation.
- **Schreibmodell:** `GET /api/collection`, `POST /api/ltb` (bis zu 200
  Zeilen), `PATCH /api/ltb`, `DELETE /api/ltb`. Duplikate sind erlaubt und
  werden über `{ number, occurrence }` adressiert. Jede Zeile behält ihre
  freie Notiz. Die Obergrenze ist `MAX_ADD_ITEMS` in
  `api/src/Validation.php`.
- **ISBN-Lookup:** `GET /api/lookup?isbn=…` prüft zuerst die gelernte
  Zuordnung des Benutzers (`isbn_map`), dann `catalog.entries[].isbn`. Der
  Client (`src/lib/isbn.ts`) löst Scans in derselben Reihenfolge auf:
  **gelernt vor Katalog** — Client und API verhalten sich identisch. Der
  Katalog ist optional (`LTB_CATALOG`, Deploy: `/srv/seed/catalog.json`);
  ohne Datei bleibt nur `isbn_map`. Ungültige ISBN ist 400, unbekannt 404.
- **Auth der API:** Authentik-SSO über den Header von Caddy; ohne gültige
  Identität antwortet die API mit 401. Schreibende Requests prüfen
  zusätzlich den `Origin` gegen den Host.
- **Backup:** `deploy/ltb-vacuum.sh` läuft täglich um 02:45 per Cron (vor dem
  zentralen Server-Backup um 03:00, das die Tagesdatei mitprüft), schreibt
  `/var/backups/ltb/ltb-<Datum>.sqlite.gz` (`VACUUM INTO` plus
  `integrity_check`) und lädt sie per `rclone` hoch. Ein Deploy überschreibt
  die Datenbank nicht, weil `rsync --delete` nur `dist/` und `api/` betrifft.
- GitHub Pages bleibt deaktiviert; der vorhandene Workflow ist kein
  Datenauslieferungsweg.

## 5. Offene Punkte (als Issues)

- ISBN/EAN vom Cover auf die LTB-Nummer abbilden (Scanner) — Issue #11;
  Mechanismus, `isbn_map` und `GET /api/lookup` sind umgesetzt. Eine
  belastbare ISBN-Quelle für die Hauptreihe fehlt weiterhin: Der Egmont-Shop
  liefert auf den geprüften Produktseiten der Hauptreihe keine ISBN,
  Duckipedia/lustiges-taschenbuch.de ebenfalls nicht, die DNB antwortet mit
  HTTP 403. Der optionale Sync-Hook (`LTB_CATALOG_ISBN=1`) übernimmt nur
  belegte ISBNs und bleibt standardmäßig aus; `catalog.entries[].isbn` ist
  daher derzeit überwiegend `null`.
- Optional: Bearbeiten/Löschen in der Oberfläche (die API kann beides schon)
  und die Rücksynchronisation ins Google Sheet (bewusst nicht vorgesehen).

Erledigt: Benutzerverwaltung in der Oberfläche (#14, siehe §2).
