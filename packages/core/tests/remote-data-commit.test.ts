import { memory } from "@tinkered/core/testing";
import { afterEach, expect, test } from "vitest";
import { z } from "zod";

import {
  keyedData,
  createScope,
  data,
  operation,
  remoteData,
  withRemoteDataServer,
  resource,
} from "@/main";
import type { Scope } from "@/main";

// On a board with a load, the store is the truth: a set in a session reaches the tabs only once
// the session ends with success, as Rails `after_commit` and Django `transaction.on_commit` (#98,
// ADR 0180). A rollback sends nothing. With no load, the served cell is the truth (ADR 0138 12):
// a set reaches it at once, so two sessions never lose each other's writes.

type Line = { work: string; id: string; text: string };

const lines = keyedData({
  label: "chat.lines",
  mode: "keyed",
  key: (l: Line) => ({ work: l.work, id: l.id }),
});

const topic = data({ label: "chat.topic", initial: "none" });

const board = remoteData({ lines, topic });

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

const until = async (ok: () => boolean) => {
  for (let tries = 0; !ok(); tries++) {
    if (tries > 100) return;
    await new Promise((done) => setTimeout(done, 10));
  }
};

/** A store with one transaction per session: a write waits until the session's end commits it. */
function store() {
  const rows = new Map<string, Line>();
  const tx = resource({
    label: "tx",
    target: "session",
    factory: (_deps, { defer }) => {
      const pending: Line[] = [];
      defer(async (end) => {
        await new Promise((done) => setTimeout(done, 20));
        if (end.status === "success") for (const l of pending) rows.set(l.id, l);
      });
      return { insert: (l: Line) => void pending.push(l) };
    },
  });
  return { rows, tx };
}

async function boot(withLoad: boolean) {
  const db = store();
  const load = operation({
    label: "lines.load",
    input: z.object({ work: z.string() }),
    run: (_, { input }) => [...db.rows.values()].filter((l) => l.work === input.work),
  });
  const seen: Line[][] = [];
  const name = operation({
    label: "topic.set",
    input: z.object({ text: z.string(), fail: z.boolean() }),
    depends: { cell: topic.controller },
    run: ({ cell }, { input }) => {
      cell.set(input.text);
      if (input.fail) throw new Error("rolled back");
    },
  });
  const remove = operation({
    label: "lines.remove",
    input: z.object({ work: z.string(), id: z.string() }),
    depends: { cell: lines.controller },
    run: ({ cell }, { input }) => cell.delete(input),
  });
  const add = operation({
    label: "lines.add",
    input: z.object({ work: z.string(), id: z.string(), fail: z.boolean() }),
    depends: { tx: db.tx, cell: lines.controller, list: lines },
    run: async ({ tx, cell }, { input }) => {
      const row = { work: input.work, id: input.id, text: `row ${input.id}` };
      tx.insert(row);
      cell.set(row);
      await new Promise((done) => setTimeout(done, 30));
      if (input.fail) throw new Error("rolled back");
    },
  });
  const server = await createScope({
    capsules: [
      board(
        withLoad
          ? { serve: withRemoteDataServer(), load: { lines: load } }
          : { serve: withRemoteDataServer() },
      ),
      memory.server({ services: [board] }),
    ],
  }).ready;
  closers.push(() => server.close());
  const tab = await createScope({
    capsules: [memory.client({ peer: server }), board({ read: memory.client })],
  }).ready;
  closers.push(() => tab.close());
  const reader = tab.resolve(board.lines.where({ work: "w" }));
  closers.push(reader.watch(() => void seen.push([...reader.get()])));
  await new Promise((done) => setTimeout(done, 30));

  /** Runs `add` in its own session, which ends as its body does. */
  const write = (id: string, fail = false) =>
    server
      .session((session: Scope.Handle) => session.run(add, { input: { work: "w", id, fail } }))
      .catch(() => undefined);
  const named = (text: string, fail = false) =>
    server
      .session((session: Scope.Handle) => session.run(name, { input: { text, fail } }))
      .catch(() => undefined);
  const removed = (id: string) =>
    server.session((session: Scope.Handle) => session.run(remove, { input: { work: "w", id } }));
  return { db, server, tab, reader, seen, write, named, removed };
}

test("a set in a session reaches the tab after the session commits, with a load (#98)", async () => {
  const app = await boot(true);

  for (const id of ["1", "2", "3", "4"]) await app.write(id);
  await until(() => app.reader.get().length === 4);

  expect(app.db.rows.size).toBe(4);
  expect(app.reader.get().map((l) => l.id)).toEqual(["1", "2", "3", "4"]);
});

test("with no load, a set in a session reaches the tab and the root at once (ADR 0138 12)", async () => {
  const app = await boot(false);

  await app.write("1");
  await until(() => app.reader.get().length === 1);

  expect(app.reader.get().map((l) => l.id)).toEqual(["1"]);
  expect(
    app.server
      .controller(lines)
      .get()
      .map((l) => l.id),
  ).toEqual(["1"]);
});

test("with a load, a set in a session that rolls back never reaches the tab (#98)", async () => {
  const app = await boot(true);

  await app.write("1", true);
  await new Promise((done) => setTimeout(done, 100));

  expect(app.seen.flat()).toEqual([]);
});

test("with no load, a delete in a session reaches the tab at once (ADR 0138 12)", async () => {
  const app = await boot(false);
  await app.write("1");
  await app.write("2");
  await until(() => app.reader.get().length === 2);

  await app.removed("1");
  await until(() => app.reader.get().length === 1);

  expect(app.reader.get().map((l) => l.id)).toEqual(["2"]);
});

test("a plain served cell takes a session's set at once: the cell is the truth (ADR 0138 12)", async () => {
  const app = await boot(false);
  const text = app.tab.resolve(board.topic);
  const stop = text.watch(() => undefined);
  closers.push(stop);

  await app.named("kept");
  await until(() => text.get() === "kept");

  expect([text.get(), app.server.controller(topic).get()]).toEqual(["kept", "kept"]);
});

test("two sessions at once keep both rows: the root takes each member, not the whole list", async () => {
  const app = await boot(false);

  await Promise.all([app.write("1"), app.write("2")]);
  await until(() => app.reader.get().length === 2);

  expect(
    app.server
      .controller(lines)
      .get()
      .map((l) => l.id)
      .toSorted(),
  ).toEqual(["1", "2"]);
});

test("with a load, two sessions at once both reach the tab once both commit (#98)", async () => {
  const app = await boot(true);

  await Promise.all([app.write("1"), app.write("2")]);
  await until(() => app.reader.get().length === 2);

  expect(
    app.reader
      .get()
      .map((l) => l.id)
      .toSorted(),
  ).toEqual(["1", "2"]);
});

test("with a load, a setMany in a session reaches the tab after the session commits (ADR 0211)", async () => {
  const app = await boot(true);
  const page = operation({
    label: "lines.page",
    input: z.array(z.string()),
    depends: { tx: app.db.tx, cell: lines.controller },
    run: ({ tx, cell }, { input }) => {
      const rows = input.map((id) => ({ work: "w", id, text: `row ${id}` }));
      for (const row of rows) tx.insert(row);
      cell.setMany(rows);
    },
  });

  await app.server.session((session) => session.run(page, { input: ["1", "2", "3"] }));
  await until(() => app.reader.get().length === 3);

  expect(app.reader.get().map((l) => l.id)).toEqual(["1", "2", "3"]);
});
