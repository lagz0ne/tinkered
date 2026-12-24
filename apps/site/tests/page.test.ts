import { http, serve } from "@tinkered/bun";
import { exits } from "@tinkered/cli/test";
import { createScope, transport } from "@tinkered/core";
import { afterAll, expect, test } from "vite-plus/test";

import { routes } from "~/components/requests/index.server";

import { guide } from "@/guide";
import { guideOps } from "@/guide/ops.server";

type Pages = typeof import("../cmds/page.server");

/** The cmd's own page row; the lint bans a static parent import. */
const { pageRows }: Pages = await import(new URL("../cmds/page.server.tsx", import.meta.url).href);

// The first screen as the server draws it: a real port, since a loader calls the server over rpc.
// `tests/built.test.ts` opens the built pages in a browser.

const stop = new AbortController();
const rpc = http.server({ path: "/rpc", services: [guide.api] });
const table = routes({ stop: stop.signal, table: pageRows });

const server = await createScope({
  capsules: [
    exits({ file: process.env.TINKER_EXITS }),
    serve({ port: 0, handlers: [rpc, table], paths: ["/*"] }),
    guide.api({ implement: guideOps }),
    rpc,
    table,
  ],
}).ready;

afterAll(() => server.close());

const url = (path: string) => new URL(path, server.resolve(serve.url).get() ?? undefined);

/** A redirect is an answer here: it would cost the visitor one more round trip. */
const open = async (path: string) => {
  const reply = await fetch(url(path), { redirect: "manual" });
  return { status: reply.status, html: await reply.text(), to: reply.headers.get("location") };
};

/** What the page shows, without the answers the router sends for the tab. */
const drawn = (html: string) => html.replaceAll(/<script[^>]*>.*?<\/script>/gs, "");

test("the home and a guide page are drawn with their text", async () => {
  const [home, page] = [await open("/"), await open("/guide/rpc")];

  expect(home.status).toBe(200);
  expect(home.html.match(/<!doctype/gi)).toHaveLength(1);
  expect(drawn(home.html)).toContain("A TypeScript library for apps.");
  expect(drawn(home.html)).toContain('href="/guide/rpc"');
  expect(drawn(page.html)).toContain("<h2>The contract</h2>");
});

test("a page takes its search from the link: /live names its room, or the lobby", async () => {
  expect(drawn((await open("/live?room=bay")).html)).toContain("/sea.html?room=bay");
  expect(drawn((await open("/live")).html)).toContain("/sea.html?room=lobby");
  expect(await open("/live?room=No%20Room!")).toMatchObject({ to: "/live?room=lobby" });
});

test("/bench is drawn with its text; its frame loads only once the page runs", async () => {
  const { status, html } = await open("/bench");
  expect(status).toBe(200);
  expect(drawn(html)).toContain("The cost of a change");
  expect(drawn(html)).toContain('title="Benchmark"');
  expect(drawn(html)).not.toContain("/bench.html");
});

test("a page that only a browser can run is sent as the shell with Loading", async () => {
  for (const path of ["/play", "/open/welcome"]) {
    const { status, html } = await open(path);
    expect(status).toBe(200);
    expect(drawn(html)).toContain('aria-label="Sections"');
    expect(drawn(html)).toContain("Loading…");
  }
});

test("a path with no page is a 404 that says so", async () => {
  for (const path of ["/nope", "/guide/nope"]) {
    const { status, html } = await open(path);
    expect(status).toBe(404);
    expect(drawn(html)).toContain("Not found");
  }
});

test("a draw that fails sends the empty page, and the tab draws it", async () => {
  const left = new Request(url("/"), { signal: AbortSignal.abort() });
  const reply = await server.run(pageRows["GET /*"], { tags: [transport.request(left)] });

  expect(reply.status).toBe(200);
  expect(await reply.text()).toContain('<div id="app"></div>');
});
