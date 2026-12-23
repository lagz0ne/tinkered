import { chromium } from "playwright";
import { afterAll, expect, test } from "vite-plus/test";

// The built site in a real browser: `dist/server`, as `bun run build` left it. The server draws
// each first screen, and React must take it over as it is.

const child = Bun.spawn([new URL("../dist/server", import.meta.url).pathname], {
  env: {
    PORT: "0",
    LOG_LEVEL: "40",
    OTEL_SERVICE_NAME: "built-test",
    VICTORIA_TRACES_URL: "http://127.0.0.1:1/traces",
    VICTORIA_LOGS_URL: "http://127.0.0.1:1/logs",
  },
  stdout: "pipe",
  stderr: "inherit",
});

const listening = async () => {
  const lines = child.stdout.pipeThrough(new TextDecoderStream()).getReader();
  let seen = "";
  for (let next = await lines.read(); !next.done; next = await lines.read()) {
    seen += next.value;
    const url = /tinker: listening on (\S+)/.exec(seen)?.[1];
    if (url) return url;
  }

  throw new Error(`no listening line: ${seen}`);
};

const url = await listening();
const browser = await chromium.launch();

afterAll(async () => {
  await browser.close();
  child.kill();
  await child.exited;
});

/** Opens a path in a new page; `errors` has what React or the page threw, `asked` its rpc calls. */
const open = async (path: string) => {
  const page = await browser.newPage();
  const errors: string[] = [];
  const asked: string[] = [];

  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/rpc")) asked.push(request.url());
  });

  await page.goto(new URL(path, url).href);
  return { page, errors, asked };
};

test("React takes the drawn page over as it is, and asks for nothing again", async () => {
  for (const path of ["/", "/guide/rpc", "/live?room=bay"]) {
    const { page, errors, asked } = await open(path);
    const drawn = await page.locator("main").elementHandle();
    // A click that only the router can answer without a new page load.
    await page.evaluate(() => Object.assign(window, { sameLoad: true }));
    const before = [...asked];
    await page.getByRole("link", { name: "Bench", exact: true }).first().click();
    await page.getByRole("heading", { name: "The cost of a change" }).waitFor();

    expect(before).toEqual([]);
    expect(await page.evaluate(() => "sameLoad" in window)).toBe(true);
    expect(await drawn?.evaluate((node) => node.isConnected)).toBe(false);
    expect(errors).toEqual([]);
    await page.close();
  }
});

test("each page names the code of its own route, and no other's", async () => {
  const links = async (path: string) => {
    const html = await (await fetch(new URL(path, url))).text();
    return [...html.matchAll(/modulepreload" href="\/assets\/([a-z.]+)/g)].map((m) => m[1]);
  };

  expect(await links("/play")).toContain("play.lazy");
  expect(await links("/guide/rpc")).not.toContain("play.lazy");
});

test("a page that only a browser can run draws there: Play builds its project", async () => {
  const { page, errors } = await open("/play");
  await expect
    .poll(() => page.locator(".play-status").textContent({ timeout: 5000 }), { timeout: 15_000 })
    .toContain("ready");
  expect(errors).toEqual([]);
  await page.close();
});
