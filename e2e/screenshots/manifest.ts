import type { Page } from "@playwright/test";

export interface ScreenshotRoute {
  name: string;
  path: string;
  expectedTitle: string;
  /** Optional: UI-Schritte, um einen Zustand (Tab/Dialog) zu erreichen. */
  prepare?: (page: Page) => Promise<void>;
}

async function openTab(page: Page, name: string | RegExp) {
  await page.getByRole("tab", { name }).click();
  await page.waitForTimeout(200);
}

/**
 * Gibt lazy geladenen Covern Zeit, bevor der Screenshot entsteht. Ohne die
 * Wartezeit zeigen Screenshots sonst Platzhalter, obwohl die URLs erreichbar
 * sind.
 */
async function waitForCovers(page: Page) {
  await page.waitForTimeout(1500);
}

export const routes: ScreenshotRoute[] = [
  {
    name: "collection",
    path: "/",
    expectedTitle: "LTB-Sammlung",
  },
  {
    name: "specials",
    path: "/",
    expectedTitle: "LTB-Sammlung",
    prepare: (page) => openTab(page, "Sonderserien"),
  },
  {
    name: "search-multi",
    path: "/",
    expectedTitle: "LTB-Sammlung",
    prepare: async (page) => {
      await page.getByRole("searchbox", { name: "Suche" }).fill("98765, 98766, 219");
      await page.waitForTimeout(300);
    },
  },
  {
    name: "donald-duck",
    path: "/",
    expectedTitle: "LTB-Sammlung",
    prepare: async (page) => {
      await openTab(page, /Donald Duck/);
      await waitForCovers(page);
    },
  },
  {
    name: "panzerknacker",
    path: "/",
    expectedTitle: "LTB-Sammlung",
    prepare: async (page) => {
      await openTab(page, /Panzerknacker/);
      await waitForCovers(page);
    },
  },
  {
    name: "add-volume-dialog",
    path: "/",
    expectedTitle: "LTB-Sammlung",
    prepare: async (page) => {
      await page.getByRole("button", { name: "Bände hinzufügen" }).click();
      await page.waitForTimeout(200);
    },
  },
  {
    name: "add-series-dialog",
    path: "/",
    expectedTitle: "LTB-Sammlung",
    prepare: async (page) => {
      await openTab(page, "Sonderserien");
      await page.getByRole("button", { name: "Reihe hinzufügen" }).click();
      await page.waitForTimeout(200);
    },
  },
];
