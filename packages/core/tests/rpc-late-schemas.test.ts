/**
 * A contract of keys whose schemas load later (#120): each schema is a stand-in until a resource
 * imports the file that fills it. Tests run in file order: the first two run before any test loads
 * that file, and the third is the first to load it.
 */
import { memory } from "@tinkered/core/testing";
import { afterEach, expect, test } from "vitest";

import { withTrace, withCapsules, createScope, withRemoteDataServer, data, isError, operation } from "@/main";
import type { Data } from "@/main";

import { notesApi, notesBoard, notesSchemas, rows } from "./kit/late-contract";
import type { Row } from "./kit/late-contract";

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

const heard = data({ label: "notes.heard", initial: 0 });

const echo = operation({
  label: "notes.echo.do",
  input: notesApi["notes.echo"].input,
  depends: { heard: heard.controller },
  run: ({ heard }, { input }) => {
    heard.update((n) => n + 1);
    return input;
  },
});

const attach = operation({
  label: "notes.attach.do",
  input: notesApi["notes.attach"].input,
  run: async (_, { input }) => ({ name: input.name, text: await input.file.text() }),
});

/** Calls the contract with no load of its own: its dependency on the schemas loads them first. */
const send = operation({
  label: "notes.send",
  depends: { schemas: notesSchemas, echo: notesApi["notes.echo"] },
  run: ({ echo }) => echo.run({ input: { n: 2 } }),
});

/** A server and a page, each with every capsule at `createScope`. */
async function pair() {
  const implement = { "notes.echo": echo, "notes.attach": attach };
  const server = await createScope({
    capsules: withCapsules([
      notesBoard({ serve: withRemoteDataServer() }),
      notesApi({ implement }),
      memory.server({ services: [notesBoard, notesApi] }),
    ]),
  }).ready;
  closers.push(() => server.close());
  const page = await createScope({
    observe: withTrace({ history: 100 }),
    capsules: withCapsules([
      memory.client({ peer: server }),
      notesApi({ remote: memory.client }),
      notesBoard({ read: memory.client }),
    ]),
  }).ready;
  closers.push(() => page.close());

  return { server, page };
}

/** The reader's rows once they pass `ok`: now, or at the first change it tells that does. */
const rowsWhen = async (
  part: Data.Reader<readonly Row[]>,
  ok: (rows: readonly Row[]) => boolean,
) => {
  let stop = () => {};
  const rows = await new Promise<readonly Row[]>((done) => {
    stop = part.watch((next) => ok(next) && done(next));
    if (ok(part.get())) done(part.get());
  });
  stop();

  return rows;
};

test("a call before the schemas load fails as data, names the stand-in, and sends nothing", async () => {
  const { server, page } = await pair();

  const early = await page.settle(notesApi["notes.echo"], { input: { n: 2 } });

  if (early.status !== "failed" || !isError(early.error, "DataValidationFailed")) throw early;
  expect(early.error.payload).toEqual({
    address: "notes.echo",
    issues: [{ message: "notes.echo.in: not loaded" }],
  });
  expect(server.resolve(heard)).toBe(0);
});

test("an upload's limits are known at define, before any load", () => {
  expect(notesApi.uploads).toEqual({ "notes.attach": { max: 64, types: ["text/plain"] } });
});

test("an operation that depends on the schemas resource loads them once, in one span, then calls", async () => {
  const { page } = await pair();

  const answers = [await page.run(send), await page.run(send)];

  expect(answers).toEqual([{ n: 2 }, { n: 2 }]);
  expect(page.spans().filter((span) => span.name === "notes.schemas")).toMatchObject([
    { status: "ok" },
  ]);
});

test("after the load, a call answers", async () => {
  const { page } = await pair();
  await page.resolve(notesSchemas);

  const answer = await page.run(notesApi["notes.echo"], { input: { n: 2 } });

  expect(answer).toEqual({ n: 2 });
});

test("after the load, a bad input gets the real schema's issue", async () => {
  const { server, page } = await pair();
  await page.resolve(notesSchemas);

  const bad = await page.settle(notesApi["notes.echo"], { input: { n: 1.5 } });

  if (bad.status !== "failed" || !isError(bad.error, "DataValidationFailed")) throw bad;
  expect(bad.error.payload).toMatchObject({
    address: "notes.echo",
    issues: [{ path: ["n"] }],
  });
  expect(server.resolve(heard)).toBe(0);
});

test("after the load, a keyed remote read parses its first rows and a live change", async () => {
  const { server, page } = await pair();
  await page.resolve(notesSchemas);
  const items = server.controller(rows);
  items.set({ book: "b1", id: "r1", amount: 1 });

  const part = page.resolve(notesBoard.rows.where({ book: "b1" }));
  closers.push(part.watch(() => undefined));
  const first = await rowsWhen(part, (now) => now.length === 1);
  items.set({ book: "b1", id: "r1", amount: 100 });
  const changed = await rowsWhen(part, (now) => now[0]?.amount === 100);

  expect(first).toEqual([{ book: "b1", id: "r1", amount: 1 }]);
  expect(changed).toEqual([{ book: "b1", id: "r1", amount: 100 }]);
});

test("after the load, an upload's Blob goes through", async () => {
  const { page } = await pair();
  await page.resolve(notesSchemas);
  const file = new Blob(["hi"], { type: "text/plain" });

  const sent = await page.run(notesApi["notes.attach"], { input: { name: "a", file } });

  expect(sent).toEqual({ name: "a", text: "hi" });
});
