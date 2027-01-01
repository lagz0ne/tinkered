import { createScope, operation, tag, transport, withTrace } from "@tinkered/core";
import type { Observe } from "@tinkered/core";
import { memory } from "@tinkered/core/testing";
import { afterEach, expect, test } from "vitest";

import { notes } from "@/notes";
import { notesServer } from "@/notes.server";

/** Each call this tab sends carries `who: "ana"`. */
const asAna = operation({
  label: "app.asAna",
  run: async (): Promise<Record<string, string>> => ({ who: "ana" }),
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

/** The span tree as indented `name` lines, in start order (ADR 0058). */
function shape(spans: readonly Observe.Span[]): string[] {
  const byId = new Map(spans.map((span) => [span.id, span]));
  const depth = (span: Observe.Span): number => {
    let n = 0;
    for (let at = span.parentId; at !== undefined; at = byId.get(at)?.parentId) n += 1;
    return n;
  };
  return [...spans]
    .sort((a, b) => a.id - b.id)
    .map((span) => `${"  ".repeat(depth(span))}${span.name}`);
}

/** The names in one call's trace, found by the span the tab opened for that call. */
function trace(spans: Observe.Span[], sent: Observe.Span[], name: string): string[] {
  const traceId = sent.find((span) => span.name === name)?.traceId;
  return shape(spans.filter((span) => span.traceId === traceId));
}

const closers: Array<() => Promise<unknown>> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

/** The server and one tab, each exporting its spans. With no `meta`, the tab never signed in. */
async function boot(meta?: typeof asAna) {
  const served: Observe.Span[] = [];
  const server = await createScope({
    observe: withTrace({ export: (span) => void served.push(span) }),
    capsules: [notesServer({ guard: [signedIn] }), memory.server({ services: notes.services })],
  }).ready;
  closers.push(() => server.close());

  const sent: Observe.Span[] = [];
  const tab = await createScope({
    observe: withTrace({ export: (span) => void sent.push(span) }),
    capsules: [memory.client({ peer: server, meta }), notes.browser({ via: memory.client })],
  }).ready;
  closers.push(() => tab.close());

  return { server, served, tab, sent };
}

test("an add's trace: the tab's call, then the guard, the op, the board's push", async () => {
  const { server, served, tab, sent } = await boot(asAna);

  await tab.run(notes.api["notes.add"], { input: { thread: "t1", text: "hello" } });
  await tab.close();
  await server.close();

  expect(trace(sent, sent, "notes.add")).toEqual([
    "notes.add",
    "  memory.call",
    "    app.asAna",
    "    memory.send",
  ]);
  expect(trace(served, sent, "notes.add")).toEqual([
    "memory.serve",
    "  rpc.answer",
    "    app.signedIn",
    "    notes.add.do",
    "remoteData.send",
  ]);
});

test("a note's remove: the server's guard, then the op, then the board's push", async () => {
  const { server, served, tab, sent } = await boot(asAna);
  const { id } = await tab.run(notes.api["notes.add"], { input: { thread: "t1", text: "hello" } });

  await tab.run(notes.api["notes.remove"], { input: { thread: "t1", id } });
  await tab.close();
  await server.close();

  expect(trace(served, sent, "notes.remove")).toEqual([
    "memory.serve",
    "  rpc.answer",
    "    app.signedIn",
    "    notes.remove.do",
    "remoteData.send",
  ]);
});

test("a refused call's trace ends at the guard: the notes op never runs", async () => {
  const { server, served, tab, sent } = await boot();

  const refused = await tab
    .run(notes.api["notes.add"], { input: { thread: "t1", text: "hello" } })
    .catch((error: unknown) => (notes.api.fault.is(error) ? error.fault : error));
  await tab.close();
  await server.close();

  expect(refused).toBe("refused");
  expect(trace(sent, sent, "notes.add")).toEqual(["notes.add", "  memory.call", "    memory.send"]);
  expect(trace(served, sent, "notes.add")).toEqual([
    "memory.serve",
    "  rpc.answer",
    "    app.signedIn",
  ]);
});
