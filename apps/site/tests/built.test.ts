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

/** Play's compiler: `.bin`, a name that the CDN keeps (`scripts/vendor.ts`). */
const isCompiler = (path: string) => path.endsWith(".bin");

/**
 * Opens a path in a new page; `errors` has what React or the page threw, `asked` its rpc calls, and
 * `files` each path it loaded.
 */
const open = async (path: string) => {
  const page = await browser.newPage();
  const errors: string[] = [];
  const asked: string[] = [];
  const files: string[] = [];

  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/rpc")) asked.push(request.url());
    files.push(pathname);
  });

  await page.goto(new URL(path, url).href);
  return { page, errors, asked, files };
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
  const html = await (await fetch(new URL("/play", url))).text();
  const { page, errors, files } = await open("/play");
  await expect
    .poll(() => page.locator(".play-status").textContent({ timeout: 5000 }), { timeout: 15_000 })
    .toContain("ready");
  // The HTML names each file of the first result, so all of them load at the same time.
  const vendor = files.filter((path) => path.startsWith("/assets/vendor/") && !isCompiler(path));
  expect(vendor.length).toBeGreaterThan(0);
  expect(vendor.filter((path) => !html.includes(path))).toEqual([]);

  // The compiler loads after that. An edit runs it.
  await expect.poll(() => files.filter(isCompiler), { timeout: 15_000 }).toHaveLength(1);
  await page.getByRole("button", { name: "Code", exact: true }).click();
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+Home");
  await page.keyboard.insertText('document.title = "edited";');
  await expect
    .poll(() => page.locator("iframe.preview").getAttribute("srcdoc"), { timeout: 15_000 })
    .toContain('document.title = "edited"');
  await expect.poll(() => page.locator(".play-status").textContent()).toContain("ready");
  expect(errors).toEqual([]);
  await page.close();
});

// The route's wait can end before the next frame: here each frame is late, and a reload has the files
// in the browser's cache. On Preact that froze the tab, until `cmds/browser.tsx` drew in a task.
test("Play comes back after a reload, also when the browser's frames are late", async () => {
  const { page, errors } = await open("/play");
  const project = page.getByLabel("Project");
  await project.waitFor();
  await page.addInitScript(() => {
    const { setTimeout: wait } = window;
    window.requestAnimationFrame = (draw) => wait(() => draw(performance.now()), 300);
    // Preact's own spare timer for a frame that does not come.
    Object.assign(window, {
      setTimeout: (run: () => void, ms?: number) => wait(run, ms === 35 ? 300 : ms),
    });
  });

  for (let reload = 0; reload < 5; reload += 1) {
    await page.reload({ waitUntil: "commit" });
    await project.waitFor({ timeout: 5000 });
  }

  expect(errors).toEqual([]);
  await page.close();
}, 60_000);

test("the benchmark runs on React in its frame, and the frame grows with the results", async () => {
  const { page, errors } = await open("/bench");
  const frame = page.locator("main.bench iframe");
  const bench = frame.contentFrame();
  await bench.getByRole("button", { name: "Run benchmark" }).waitFor();
  const before = await frame.evaluate((el) => el.clientHeight);

  await bench.getByRole("button", { name: "Run benchmark" }).click();
  await bench.getByRole("button", { name: "Run again" }).waitFor({ timeout: 60_000 });
  expect(await bench.locator(".result").count()).toBe(8);
  await expect.poll(() => frame.evaluate((el) => el.clientHeight)).toBeGreaterThan(before + 300);
  expect(
    await frame.evaluate((el: HTMLIFrameElement) => {
      const root = el.contentDocument?.documentElement;
      return root ? root.scrollHeight - el.clientHeight : null;
    }),
  ).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
}, 90_000);

test("the browser and the CDN may keep the preview's modules and the compiler", async () => {
  const { page, files } = await open("/play");
  await expect.poll(() => files.filter(isCompiler), { timeout: 15_000 }).toHaveLength(1);
  await page.close();

  for (const path of files.filter((name) => name.startsWith("/assets/vendor/"))) {
    const { headers } = await fetch(new URL(path, url), { method: "HEAD" });
    expect(headers.get("cache-control")).toContain("immutable");
    if (isCompiler(path)) expect(headers.get("content-type")).toBe("application/wasm");
  }
});
