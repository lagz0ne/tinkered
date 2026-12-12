import { createScope, data, isError, operation, tag, transport } from "@tinkered/core";
import type { Scope } from "@tinkered/core";
import { memory } from "@tinkered/core/testing";
import { afterEach, expect, expectTypeOf, test } from "vite-plus/test";
import { z } from "zod/mini";

import { notes } from "@/notes";
import type { Guards } from "@/notes";
import { notesServer } from "@/notes.server";

// The notes component as two cmds install it: one line on the server, one in each tab (ADR 0200 3).
// Over `memory`, the same protocol as the socket. The guard is the app's: here, a sign-in by name.

/** Who this tab is; empty until it signs in. */
const me = data({ label: "app.me", initial: "" });

const signIn = operation({
  label: "app.signIn",
  input: z.object({ name: z.string() }),
  depends: { who: me.controller },
  run: ({ who }, { input }) => who.set(input.name),
});

/** The transport's `meta`: each call and each ask carries `who`. */
const whoMeta = operation({
  label: "app.whoMeta",
  depends: { who: me },
  run: async ({ who }): Promise<Record<string, string>> => (who ? { who } : {}),
});

const viewer = tag<string>({ label: "app.viewer" });

/** The app's guard: a message with no `who` is refused. */
const signedIn = operation({
  label: "app.signedIn",
  input: transport.hook.start,
  run: (_, { input }) => {
    const who = input.meta.who;
    return who ? { tags: [viewer(who)] } : input.refuse({ signIn: true });
  },
});

const closers: Array<() => Promise<unknown>> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

async function boot() {
  const server = await createScope({
    capsules: [notesServer({ guard: [signedIn] }), memory.server({ services: notes.services })],
  }).ready;
  closers.push(() => server.close());

  const tab = async (who: string) => {
    const scope = await createScope({
      capsules: [
        memory.client({ peer: server, meta: whoMeta }),
        notes.browser({ via: memory.client }),
      ],
    }).ready;
    if (who) scope.run(signIn, { input: { name: who } });
    closers.push(() => scope.close());
    return scope;
  };

  return { server, tab };
}

const thread = "t1";

/** A tab's reader of one thread, kept in use: a keyed board serves only the parts a tab reads. */
const reading = (scope: Scope.Handle) => {
  const reader = scope.resolve(notes.board.list.where({ thread }));
  reader.watch(() => undefined);
  return reader;
};

test("one line per side: a tab adds a note, another tab sees it and removes it", async () => {
  const { server, tab } = await boot();
  const [ana, bo] = [await tab("ana"), await tab("bo")];
  const seen = reading(bo);

  const { id } = await ana.run(notes.api["notes.add"], { input: { thread, text: " hello " } });
  await expect.poll(() => seen.get()).toEqual([{ id, thread, text: "hello" }]);
  expect(server.resolve(notes.board.list).get()).toEqual([{ id, thread, text: "hello" }]);

  expect(await bo.run(notes.api["notes.remove"], { input: { thread, id } })).toEqual({
    kind: "removed",
  });
  await expect.poll(() => seen.get()).toEqual([]);
  expect(await ana.run(notes.api["notes.remove"], { input: { thread, id } })).toEqual({
    kind: "gone",
    id,
  });
});

test("the guard in the server line refuses a tab that has not signed in", async () => {
  const { server, tab } = await boot();
  const nobody = await tab("");

  const fault = await nobody
    .run(notes.api["notes.add"], { input: { thread, text: "hello" } })
    .catch((error: unknown) => (notes.api.fault.is(error) ? error.fault : error));

  expect(fault).toBe("refused");
  expect(server.resolve(notes.board.list).get()).toEqual([]);
});

test("a tab reading one thread sees every note of that thread and none of another", async () => {
  const { tab } = await boot();
  const [ana, bo] = [await tab("ana"), await tab("bo")];
  const seen = reading(bo);

  const a = await ana.run(notes.api["notes.add"], { input: { thread, text: "a" } });
  const b = await ana.run(notes.api["notes.add"], { input: { thread, text: "b" } });
  await ana.run(notes.api["notes.add"], { input: { thread: "t2", text: "c" } });

  await expect
    .poll(() => seen.get())
    .toEqual([
      { id: a.id, thread, text: "a" },
      { id: b.id, thread, text: "b" },
    ]);
});

test("a blank note fails its input check in the tab and never reaches the server", async () => {
  const { server, tab } = await boot();
  const ana = await tab("ana");

  const failed = await ana
    .run(notes.api["notes.add"], { input: { thread, text: "   " } })
    .catch((error: unknown) => error);

  if (!isError(failed, "DataValidationFailed")) throw failed;
  expect(server.resolve(notes.board.list).get()).toEqual([]);
});

test("the server line requires a guard: it has no default, so no line serves anyone", () => {
  expectTypeOf(notesServer).parameter(0).toEqualTypeOf<{ guard: Guards }>();
});
