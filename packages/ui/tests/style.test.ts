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

/** Proof 1's 15 checks, then the two shadows: each is one computed property of one element. */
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
};

/** Tailwind's `shadow-sm` and `shadow-lg`: the look when no theme sets a shadow. */
const shadows = {
  cardShadow: "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)",
  popupShadow: "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
};

/** What each ui part shows in each host. The plain host sets no token: it shows ui's defaults. */
const looks: Record<Host, Look> = {
  plain: {
    buttonBackground: "oklch(0.205 0 0)",
    buttonPadding: "8px 16px",
    buttonRadius: "calc(0.625rem - 2px)",
    buttonBorder: "0px",
    buttonFont: "inherit",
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
    buttonPadding: "calc(0.3rem * 2) calc(0.3rem * 4)",
    buttonRadius: "calc(1rem - 2px)",
    buttonBorder: "0px",
    buttonFont: "inherit",
    inputPadding: "0.3rem calc(0.3rem * 3)",
    cardBackground: "oklch(0.97 0.014 254.604)",
    popupBackground: "oklch(0.932 0.032 255.585)",
    popupPosition: "fixed",
    darkCard: "oklch(0.21 0.006 285.885)",
    darkPopup: "oklch(0.274 0.006 286.033)",
    nestedButton: "oklch(0.586 0.253 17.585)",
    ...shadows,
  },
};

/** Two customers' themes: each one CSS file of tokens, and the look it gives. */
const themes = [
  {
    css: `:root { --primary: oklch(0.627 0.194 149.214); --radius: 0.25rem;
      --font-sans: "Courier New", monospace; --shadow-sm: 0 0 0 1px rgb(255 0 0);
      --shadow-lg: 0 0 0 2px rgb(0 0 255); }`,
    look: {
      buttonBackground: "oklch(0.627 0.194 149.214)",
      buttonRadius: "calc(0.25rem - 2px)",
      buttonFont: '"Courier New", monospace',
      cardShadow: "0 0 0 1px rgb(255 0 0)",
      popupShadow: "0 0 0 2px rgb(0 0 255)",
    },
  },
  {
    css: `:root { --primary: oklch(0.558 0.288 302.321); --radius: 1.5rem;
      --font-sans: Georgia, serif; --shadow-sm: 0 2px 4px 0 rgb(0 128 0);
      --shadow-lg: 0 8px 16px 0 rgb(128 0 128); }`,
    look: {
      buttonBackground: "oklch(0.558 0.288 302.321)",
      buttonRadius: "calc(1.5rem - 2px)",
      buttonFont: "Georgia, serif",
      cardShadow: "0 2px 4px 0 rgb(0 128 0)",
      popupShadow: "0 8px 16px 0 rgb(128 0 128)",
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

/** Builds the host with Vite, its entry importing the sheets in `order`, and opens the page. */
async function open(host: Host, order: Order): Promise<Page> {
  const sheets = {
    first: [ui, `/${host}.css`],
    last: [`/${host}.css`, ui],
    absent: [`/${host}.css`],
  };
  const outDir = await mkdtemp(join(tmpdir(), "tk-style-"));
  closers.push(() => rm(outDir, { recursive: true, force: true }));
  const entry = {
    name: "host-entry",
    resolveId: (id: string) => (id === "/app.ts" ? "\0app.ts" : undefined),
    load: (id: string) =>
      id === "\0app.ts" ? sheets[order].map((sheet) => `import "${sheet}";`).join("\n") : undefined,
  };
  await build({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [tailwind(), entry],
    build: { outDir },
  });

  const page = await browser.newPage();
  closers.push(() => page.close());
  await page.route("http://host.test/**", (route) =>
    route.fulfill({ path: join(outDir, new URL(route.request().url()).pathname) }),
  );
  await page.goto("http://host.test/index.html");
  return page;
}

/** Each fact's computed value, and what each `look` entry computes to on a probe in the page. */
async function read(page: Page, look: Look) {
  return page.evaluate(
    ({ facts, look }) => {
      const computed = (element: Element, prop: string) =>
        getComputedStyle(element).getPropertyValue(prop);
      const probe = (prop: string, value: string) => {
        const element = document.createElement("i");
        element.style.setProperty(prop, value);
        document.body.append(element);

        const shown = computed(element, prop);
        element.remove();
        return shown;
      };

      return {
        seen: Object.fromEntries(
          Object.entries(facts).map(([name, fact]) => [
            name,
            computed(document.querySelector(fact.at) ?? document.body, fact.prop),
          ]),
        ),
        expected: Object.fromEntries(
          Object.entries(look).map(([name, value]) => [name, probe(facts[name].prop, value)]),
        ),
      };
    },
    { facts, look },
  );
}

const cases = (["plain", "shadcn"] as const).flatMap((host) =>
  (["first", "last"] as const).map((order) => ({ host, order })),
);

test.for(cases)(
  "a $host host, ui's sheet imported $order: each part shows the theme, the host keeps its look",
  { timeout: 30_000 },
  async ({ host, order }) => {
    const before = await read(await open(host, "absent"), {});
    const page = await open(host, order);

    const { seen, expected } = await read(page, looks[host]);

    expect(seen).toEqual({
      ...expected,
      hostHeading: before.seen.hostHeading,
      hostButton: before.seen.hostButton,
      hostInput: before.seen.hostInput,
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
      const { seen, expected } = await read(page, theme.look);
      expect(seen).toMatchObject(expected);
    }
  },
);
