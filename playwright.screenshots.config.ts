import { defineConfig, devices } from "@playwright/test";
import os from "node:os";

// GitHub-hosted ubuntu-latest hat 4 vCPU (der CI-Schritt `nproc` misst sie).
// Worker-Budget: 4 Cores -> 2 Worker. Lokal mit 18 Cores bleiben 8 Worker.
const workers = process.env.CI
  ? Math.max(1, Math.floor(os.cpus().length / 2))
  : 8;

/**
 * Screenshot-Harness für den UI-Review (getrennt von einem normalen
 * E2E-Suite-Lauf). Aufruf:
 *
 *   npm run test:screenshots
 *
 * Läuft gegen einen lokalen PHP-Server mit Fixture-Daten (scripts/
 * screenshot-server.sh) und einem Test-SSO-Header. Keine Live-Zugänge, kein
 * Passwort-Login.
 */
export default defineConfig({
  testDir: "./e2e/screenshots",
  testMatch: "**/*.spec.ts",
  // Dieser Lauf geht gegen die Live-Instanz und darf nur lesen. Schreibende
  // Ablaufe bekommen einen eigenen Namen (mutation-*.spec.ts) und werden hier
  // bewusst ignoriert.
  testIgnore: "**/mutation-*.spec.ts",
  // Parallellauf gegen die Live-Instanz: 16 Tests, keine gemeinsamen Daten.
  // Gemessen (retries: 0, maxFailures: 0, 18 CPUs): seriell 59,4 s,
  // 4 Worker 16,3 s, 8 Worker 9,6 s, 12 Worker 8,3 s — alle 16/16 grün.
  // Jeder Test schreibt in <project>/<route>, die Suite ist read-only:
  // kein Named Lock nötig. CI nutzt das halbe CPU-Budget (4 Cores -> 2).
  fullyParallel: true,
  workers,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 120_000,
  reporter: [["list"]],
  outputDir: "test-results/ui-screenshots",
  webServer: {
    command: "bash scripts/screenshot-server.sh",
    url: "http://127.0.0.1:4173/api/health",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  use: {
    baseURL: "http://127.0.0.1:4173",
    // Der lokale PHP-Server vertraut diesem Header nur von 127.0.0.1; in
    // Produktion setzt ihn ausschließlich Caddy nach forward_auth.
    extraHTTPHeaders: { "X-Authentik-Username": "admin" },
    // Die Quelle der UI ist Deutsch; ohne feste Locale wuerde der Browser
    // (en-US) die englischen Texte zeigen und die Selektor-Namen wechseln.
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    trace: "off",
    video: "off",
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "mobile",
      use: { ...devices["Galaxy A55"], viewport: { width: 412, height: 915 } },
    },
  ],
});
