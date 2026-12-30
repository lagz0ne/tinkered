import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, expect, test } from "vitest";

import { pagesOf } from "@/pages";

// `pagesOf` (ADR 0220): a page's files as routes. A hashed file is kept for good; the rest, and
// `index.html` for a deep link, are read fresh.

const dir = mkdtempSync(join(tmpdir(), "tinker-pages-"));
afterAll(() => rmSync(dir, { recursive: true }));

const file = (name: string) => {
  const at = join(dir, name);
  writeFileSync(at, name);
  return at;
};

const seenOf = async (reply: Response | undefined) => [
  reply?.headers.get("cache-control"),
  await reply?.text(),
];

test("a hashed file is kept for good; the page and a deep link are read fresh", async () => {
  const routes = pagesOf({
    "/index.html": file("index.html"),
    "/icon.svg": file("icon.svg"),
    "/assets/main-1.js": file("main-1.js"),
  });

  expect(Object.keys(routes)).toEqual(["/index.html", "/icon.svg", "/assets/main-1.js", "/*"]);
  expect(await seenOf(routes["/assets/main-1.js"])).toEqual([
    "public, max-age=31536000, immutable",
    "main-1.js",
  ]);
  expect(await seenOf(routes["/icon.svg"])).toEqual(["no-cache", "icon.svg"]);
  expect(await seenOf(routes["/index.html"])).toEqual(["no-cache", "index.html"]);
  expect(await seenOf(routes["/*"])).toEqual(["no-cache", "index.html"]);
});

test("with no index.html a deep link has no page", () => {
  expect(Object.keys(pagesOf({ "/icon.svg": file("icon.svg") }))).toEqual(["/icon.svg"]);
});

test("the pages entry gives pagesOf alone: the empty pages is gone", async () => {
  const entry = await import("@/pages");

  expect(Object.keys(entry)).toEqual(["pagesOf"]);
});
