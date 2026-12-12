import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import tailwind from "@tailwindcss/vite";
import { chromium } from "playwright";
import type { Browser, Page } from "playwright";
import { build } from "vite-plus";
import { afterAll, afterEach, beforeAll, expect, test } from "vite-plus/test";

/** A host app: one page, its own stylesheet, and an entry that imports the sheets in an order. */
const root = fileURLToPath(new URL("./fixtures/style", import.meta.url));

/** The one line an app writes (ADR 0200 8). It resolves through the package's exports to `dist`. */
const ui = "@tinkered/ui/style.css";

type Host = "plain" | "shadcn";
type Order = "first" | "last" | "absent";
type Look = Record<string, string>;

/** Proof 1's 15 checks, the two shadows, and the page's font: each one property of one element. */
const facts: Record<string, { at: string; prop: string }> = {
  buttonBackground: { at: "#ui-button", prop: "background-color" },
  buttonPadding: { at: "#ui-button", prop: "padding" },
  buttonRadius: { at: "#ui-button", prop: "border-top-left-radius" },
  buttonBorder: { at: "#ui-button", prop: "border-top-width" },
  buttonFont: { at: "#ui-button", prop: "font-family" },
  inputPadding: { at: "#ui-input", prop: "padding" },
  cardBackground: { at: "#ui-card", prop: "background-color" },
  popupBackground: { at: "#ui-popup", prop: "background-color" },
  popupPosition: { at: "#ui-popup", prop: "position" },
  darkCard: { at: "#ui-dark-card", prop: "background-color" },
  darkPopup: { at: "#ui-dark-popup", prop: "background-color" },
  nestedButton: { at: "#ui-nested-button", prop: "background-color" },
  hostHeading: { at: "#host-heading", prop: "margin" },
  hostButton: { at: "#host-button", prop: "background-color" },
  hostInput: { at: "#host-input", prop: "padding" },
  cardShadow: { at: "#ui-card", prop: "box-shadow" },
  popupShadow: { at: "#ui-popup", prop: "box-shadow" },
  pageFont: { at: "body", prop: "font-family" },
};

/** Tailwind's `shadow-sm` and `shadow-lg`, as computed: the look when no theme sets a shadow. */
const shadows = {
  cardShadow: "rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px",
  popupShadow: "rgba(0, 0, 0, 0.1) 0px 10px 15px -3px, rgba(0, 0, 0, 0.1) 0px 4px 6px -4px",
};

/**
 * What each ui part computes to in each host. The plain host sets no token: it shows ui's
 * defaults, at a spacing of 0.25rem and a radius of 0.625rem. The shadcn host's spacing is 0.3rem
 * and its radius 1rem: a button's padding is 2 and 4 spacings, its radius the radius less 2px.
 */
const looks: Record<Host, Look> = {
  plain: {
    buttonBackground: "oklch(0.205 0 0)",
    buttonPadding: "8px 16px",
    buttonRadius: "8px",
    buttonBorder: "0px",
    inputPadding: "4px 12px",
    cardBackground: "oklch(1 0 0)",
    popupBackground: "oklch(1 0 0)",
    popupPosition: "fixed",
    darkCard: "oklch(0.205 0 0)",
    darkPopup: "oklch(0.205 0 0)",
    nestedButton: "oklch(0.586 0.253 17.585)",
    ...shadows,
  },
  shadcn: {
    buttonBackground: "oklch(0.546 0.245 262.881)",
    buttonPadding: "9.6px 19.2px",
    buttonRadius: "14px",
    buttonBorder: "0px",
    inputPadding: "4.8px 14.4px",
    cardBackground: "oklch(0.97 0.014 254.604)",
    popupBackground: "oklch(0.932 0.032 255.585)",
    popupPosition: "fixed",
    darkCard: "oklch(0.21 0.006 285.885)",
    darkPopup: "oklch(0.274 0.006 286.033)",
    nestedButton: "oklch(0.586 0.253 17.585)",
    ...shadows,
  },
};

/** Two customers' themes: each one CSS file of tokens, and the look it computes to. */
const themes = [
  {
    css: `:root { --primary: oklch(0.627 0.194 149.214); --radius: 0.25rem;
      --font-sans: "Courier New", monospace; --shadow-sm: 0 0 0 1px rgb(255 0 0);
      --shadow-lg: 0 0 0 2px rgb(0 0 255); }`,
    look: {
      buttonBackground: "oklch(0.627 0.194 149.214)",
      buttonRadius: "2px",
      buttonFont: '"Courier New", monospace',
      cardShadow: "rgb(255, 0, 0) 0px 0px 0px 1px",
      popupShadow: "rgb(0, 0, 255) 0px 0px 0px 2px",
    },
  },
  {
    css: `:root { --primary: oklch(0.558 0.288 302.321); --radius: 1.5rem;
      --font-sans: Georgia, serif; --shadow-sm: 0 2px 4px 0 rgb(0 128 0);
      --shadow-lg: 0 8px 16px 0 rgb(128 0 128); }`,
    look: {
      buttonBackground: "oklch(0.558 0.288 302.321)",
      buttonRadius: "22px",
      buttonFont: "Georgia, serif",
      cardShadow: "rgb(0, 128, 0) 0px 2px 4px 0px",
      popupShadow: "rgb(128, 0, 128) 0px 8px 16px 0px",
    },
  },
];

let browser: Browser;
const closers: Array<() => Promise<unknown>> = [];

beforeAll(async () => {
  browser = await chromium.launch();
}, 30_000);

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

afterAll(() => browser.close());

/** Builds the host with Vite, its entry importing the sheets in `order`. Returns the out dir. */
async function buildHost(host: Host, order: Order): Promise<string> {
  const sheet = `/${host}.css`;
  const sheets = { first: [ui, sheet], last: [sheet, ui], absent: [sheet] }[order];
  const app = sheets.map((each) => `import "${each}";`).join("\n");
  const outDir = await mkdtemp(join(tmpdir(), "tk-style-"));
  closers.push(() => rm(outDir, { recursive: true, force: true }));

  const entry = {
    name: "host-entry",
    resolveId: (id: string) => (id === "/app.ts" ? "\0app.ts" : undefined),
    load: (id: string) => (id === "\0app.ts" ? app : undefined),
  };
  const plugins = [tailwind(), entry];
  await build({ root, configFile: false, logLevel: "silent", plugins, build: { outDir } });
  return outDir;
}

/** Opens the built host in Chromium. Each request reads its file from the out dir. */
async function open(host: Host, order: Order): Promise<Page> {
  const outDir = await buildHost(host, order);

  const page = await browser.newPage();
  closers.push(() => page.close());
  await page.route("http://host.test/**", (route) =>
    route.fulfill({ path: join(outDir, new URL(route.request().url()).pathname) }),
  );
  await page.goto("http://host.test/index.html");
  return page;
}

/** Each fact's computed value. A missing element fails the test: the locator times out. */
async function read(page: Page): Promise<Look> {
  const seen: Look = {};
  for (const [name, { at, prop }] of Object.entries(facts)) {
    seen[name] = await page
      .locator(at)
      .evaluate((element, p) => getComputedStyle(element).getPropertyValue(p), prop, {
        timeout: 1_000,
      });
  }
  return seen;
}

const cases = (["plain", "shadcn"] as const).flatMap((host) =>
  (["first", "last"] as const).map((order) => ({ host, order })),
);

test.for(cases)(
  "a $host host, ui's sheet imported $order: each part shows the theme, the host keeps its look",
  { timeout: 30_000 },
  async ({ host, order }) => {
    const { hostHeading, hostButton, hostInput, pageFont } = await read(await open(host, "absent"));
    const page = await open(host, order);

    const seen = await read(page);

    expect(seen).toEqual({
      ...looks[host],
      buttonFont: pageFont,
      hostHeading,
      hostButton,
      hostInput,
      pageFont,
    });
  },
);

test.for(["plain", "shadcn"] as const)(
  "one build of a %s host under two themes: each theme sets colour, radius, font and shadow",
  { timeout: 30_000 },
  async (host) => {
    const page = await open(host, "first");

    for (const theme of themes) {
      await page.reload();
      await page.addStyleTag({ content: theme.css });
      expect(await read(page)).toMatchObject(theme.look);
    }
  },
);
